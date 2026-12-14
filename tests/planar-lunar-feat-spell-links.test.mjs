
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { createCatalog, isReviewedCatalogEntry } from '../server/catalog.mjs';
import { updateReviewedSpellClarifications } from '../scripts/update-reviewed-spell-clarifications.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const ref = (slug, publisher = 'srd51') => publisher + ':2014:spell:' + slug;
const moduleFiles = ['legacy-2014-planar-feats.json', 'legacy-2014-dragonlance-feats.json'];

test('the published plan and moon tables open 17 exact spell choices without changing prerequisite paths', t => {
  const prior = read('history/2026-12-15/planar-lunar-feat-spell-links-prior.json');
  const ids = prior.entries.map(entry => entry.id);
  const pathways = moduleFiles.flatMap(file => read(file).entries)
    .filter(entry => !ids.includes(entry.id) && entry.links.some(id => ids.includes(id)));
  const expected = [
    { level: 0, ids: ['minor-illusion', 'chill-touch', 'sacred-flame', 'guidance', 'mage-hand'].map(slug => ref(slug)) },
    { level: 1, ids: [...['dissonant-whispers', 'hex', 'ray-of-sickness'].map(slug => ref(slug, 'phb')),
      ...['false-life', 'color-spray', 'disguise-self', 'feather-fall', 'longstrider', 'comprehend-languages',
        'detect-evil-and-good', 'protection-from-evil-and-good', 'shield'].map(slug => ref(slug))] },
  ];
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const writer = createCatalog(db);
  const reader = createCatalog(db, { visible: isReviewedCatalogEntry });
  writer.installBundled({ version: writer.previewBundled().version });
  writer.importEntries({ schemaVersion: 1, entries: [...prior.entries, ...pathways] }, { apply: true });
  const lookup = id => reader.lookup(new URLSearchParams({ id }));
  const readFeats = () => ids.map(id => lookup(id).entry);
  const run = mode => updateReviewedSpellClarifications(db, mode, 'planar-lunar-feat-spell-links');
  const before = readFeats();
  const linkedBefore = pathways.map(entry => lookup(entry.id).entry);
  const phbTargets = expected[1].ids.filter(id => id.startsWith('phb:'));
  assert.throws(() => run('--apply'), /Missing linked catalog card/);
  assert.deepEqual(readFeats(), before);
  const phbCards = read('phb-2014-low-circle-summaries.json').entries.filter(entry => phbTargets.includes(entry.id));
  writer.importEntries({ schemaVersion: 1, entries: phbCards }, { apply: true, withBundledLinks: true });
  assert.deepEqual(run('--preview').pending, ids);
  assert.deepEqual(readFeats(), before);
  assert.equal(run('--apply').changed, ids.length);
  assert.equal(run('--apply').changed, 0);
  assert.deepEqual(pathways.map(entry => lookup(entry.id).entry), linkedBefore);
  for (const [index, id] of ids.entries()) {
    const card = lookup(id);
    assert.deepEqual(card.related.map(link => link.id), [...expected[index].ids].sort());
    assert.ok(card.related.every(({ id }) => {
      const entry = lookup(id).entry;
      return entry.ruleset === '5e-2014' && entry.kind === 'spell' && entry.spell.level === expected[index].level;
    }));
  }
  assert.deepEqual(readFeats().map(entry => ({ ...entry, links: [] })), before);
  assert.equal(run('--rollback').changed, ids.length);
  assert.equal(run('--rollback').changed, 0);
  assert.deepEqual(readFeats(), before);
});
