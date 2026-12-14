
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { createCatalog, isReviewedCatalogEntry } from '../server/catalog.mjs';
import { updateReviewedSpellClarifications } from '../scripts/update-reviewed-spell-clarifications.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const spell = (slug, publisher = 'srd51') => publisher + ':2014:spell:' + slug;
const scionId = 'legacy:2014:mechanic:feat-scion-of-the-outer-planes';
const orb = spell('chromatic-orb', 'phb');

test('three campaign feats open their 17 named spells and preserve the Planescape prerequisite', t => {
  const prior = read('history/2026-12-15/campaign-feat-spell-links-prior.json');
  const runeSpells = [
    spell('comprehend-languages'), spell('fog-cloud'), spell('inflict-wounds'), orb, spell('disguise-self'),
    spell('burning-hands'), spell('speak-with-animals'), spell('armor-of-agathys', 'phb'), spell('goodberry'),
    spell('longstrider'), spell('command'), spell('entangle'), spell('sanctuary'), spell('thunderwave'),
  ];
  const expected = new Map([
    ['Rune Shaper', runeSpells.map(id => [id, 1])],
    ['Divinely Favored', [[spell('augury'), 2]]],
    ['Outlands Envoy', [[spell('misty-step'), 2], [spell('tongues'), 3]]],
  ]);
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const writer = createCatalog(db);
  const reader = createCatalog(db, { visible: isReviewedCatalogEntry });
  writer.installBundled({ version: writer.previewBundled().version });
  const prerequisite = read('legacy-2014-planar-feats.json').entries.find(entry => entry.id === scionId);
  writer.importEntries({ schemaVersion: 1, entries: [prerequisite, ...prior.entries] }, { apply: true, withBundledLinks: true });
  const ids = prior.entries.map(entry => entry.id);
  const lookup = id => reader.lookup(new URLSearchParams({ id }));
  const readFeats = () => ids.map(id => lookup(id).entry);
  const run = mode => updateReviewedSpellClarifications(db, mode, 'campaign-feat-spell-links');
  const before = readFeats();

  assert.throws(() => run('--apply'), /Missing linked catalog card phb:2014:spell:armor-of-agathys/);
  assert.deepEqual(readFeats(), before);
  const phbIds = new Set([orb, spell('armor-of-agathys', 'phb')]);
  const phbSpells = read('phb-2014-low-circle-summaries.json').entries.filter(entry => phbIds.has(entry.id));
  writer.importEntries({ schemaVersion: 1, entries: phbSpells }, { apply: true, withBundledLinks: true });
  assert.deepEqual(run('--preview').pending, ids);
  assert.deepEqual(readFeats(), before);

  const update = db.prepare('UPDATE catalog_entries SET entry_json=? WHERE id=?');
  const original = lookup(orb).entry;
  update.run(JSON.stringify({ ...original, text: 'Правило из вымышленной кампании.' }), orb);
  assert.throws(() => run('--apply'), /Unreviewed linked catalog card phb:2014:spell:chromatic-orb/);
  assert.deepEqual(readFeats(), before);
  update.run(JSON.stringify(original), orb);

  assert.equal(run('--apply').changed, ids.length);
  assert.equal(run('--apply').changed, 0);
  for (const card of readFeats()) {
    const related = lookup(card.id).related;
    const spells = related.filter(({ id }) => id !== scionId).map(({ id }) => lookup(id).entry);
    assert.deepEqual(spells.map(({ id, spell }) => [id, spell.level]), expected.get(card.name.en).toSorted(([first], [second]) => first.localeCompare(second)));
    assert.ok(spells.every(spell => spell.ruleset === '5e-2014' && spell.kind === 'spell'));
  }
  assert.equal(lookup(ids[2]).related[0].id, scionId);
  assert.deepEqual(readFeats().map((entry, index) => ({ ...entry, links: before[index].links })), before);
  assert.equal(run('--rollback').changed, ids.length);
  assert.equal(run('--rollback').changed, 0);
  assert.deepEqual(readFeats(), before);
  assert.deepEqual(lookup(orb).entry, original);
});
