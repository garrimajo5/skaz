import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { createCatalog, isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { updateReviewedSpellClarifications } from '../scripts/update-reviewed-spell-clarifications.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const packageData = read('legacy-2014-tasha-feats.json');

test('all fifteen Tasha feats are distinct, reviewed and searchable together with the PHB feats', t => {
  const discovered = read('dndsu-additional-discovery.json').sections.feats.rows.filter(row => row.sources.includes('117'));
  const ids = discovered.map(row => 'legacy:2014:mechanic:feat-' + row.url.split('/').at(-2).replace(/^\d+-/, '')).sort();
  const cards = validateCatalog(packageData);
  assert.equal(cards.length, 15);
  assert.deepEqual(cards.map(card => card.id).sort(), ids);
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const writer = createCatalog(db);
  const reader = createCatalog(db, { visible: isReviewedCatalogEntry });
  writer.installBundled({ version: writer.previewBundled().version });
  for (const name of ['legacy-2014-phb-feats-first.json','legacy-2014-phb-feats-remaining.json']) {
    writer.importEntries(read(name), { apply: true, withBundledLinks: true });
  }
  assert.equal(writer.importEntries(packageData, { apply:true }).added, 15);
  assert.equal(writer.importEntries(packageData, { apply:true }).unchanged, 15);
  const query = q => new URLSearchParams({ kind: 'mechanic', mechanicCategory: 'feat', q });
  assert.equal(reader.search(query('')).total,57);
  for (const card of cards) {
    assert.equal(card.ruleset, '5e-2014');
    assert.equal(card.source.title, 'Tasha’s Cauldron of Everything');
    assert.equal(isReviewedCatalogEntry(card),true);
    for(const q of [card.name.ru,card.name.en]){
      assert.ok(reader.search(query(q)).entries.some(row=>row.id===card.id));
    }
  }
  const eldritch = cards.find(card => card.id.endsWith('-eldritch-adept'));
  assert.match(eldritch.source.url, /\bsae\b/);
  assert.match(eldritch.text, /При выборе черты.*Интеллект, Мудрость или Харизма/);
  assert.match(eldritch.text, /только колдуну/);
  assert.match(cards.find(card => card.id.endsWith('-poisoner')).text, /СЛ 14[\s\S]*2к8/);
});


test('Tasha feat links open the four named 2014 spells and update together', t => {
  const prior = read('history/2026-12-14/tasha-feat-spell-links-prior.json');
  const current = validateCatalog(packageData);
  const names = new Map([
    ['Fey Touched', ['Misty Step', 2]],
    ['Shadow Touched', ['Invisibility', 2]],
    ['Telekinetic', ['Mage Hand', 0]],
    ['Telepathic', ['Detect Thoughts', 2]],
  ]);
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const writer = createCatalog(db);
  const reader = createCatalog(db, { visible: isReviewedCatalogEntry });
  writer.installBundled({ version: writer.previewBundled().version });
  writer.importEntries(prior, { apply: true });
  const ids = prior.entries.map(entry => entry.id);
  const lookup = id => reader.lookup(new URLSearchParams({ id }));
  const run = mode => updateReviewedSpellClarifications(db, mode, 'tasha-feat-spell-links');
  const snapshot = () => ids.map(id => lookup(id).entry);
  const before = snapshot();
  assert.deepEqual(run('--preview').pending, ids);
  assert.deepEqual(snapshot(), before);

  const linkedId = 'srd51:2014:spell:detect-thoughts';
  const original = lookup(linkedId).entry;
  const replace = db.prepare('UPDATE catalog_entries SET entry_json=? WHERE id=?');
  replace.run(JSON.stringify({ ...original, text: 'Вымышленная локальная карточка.' }), linkedId);
  assert.throws(() => run('--apply'), /Unreviewed linked catalog card/);
  assert.deepEqual(snapshot(), before);
  replace.run(JSON.stringify(original), linkedId);

  assert.equal(run('--apply').changed, 4);
  assert.equal(run('--apply').changed, 0);
  for (const [name, [spell, level]] of names) {
    const feat = current.find(entry => entry.name.en === name);
    const result = lookup(feat.id);
    assert.deepEqual(result.entry.links, feat.links);
    assert.equal(result.related.length, 1);
    const chosen = lookup(result.related[0].id).entry;
    assert.equal(chosen.name.en, spell);
    assert.equal(chosen.ruleset, '5e-2014');
    assert.equal(chosen.spell.level, level);
  }
  assert.deepEqual(snapshot().map(entry => ({ ...entry, links: [] })), before);
  assert.equal(run('--rollback').changed, 4);
  assert.equal(run('--rollback').changed, 0);
  assert.deepEqual(snapshot(), before);
});
