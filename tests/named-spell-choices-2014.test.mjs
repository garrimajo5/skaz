import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { bundledCatalog } from '../server/bundled-catalog.mjs';
import { createCatalog, isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { spellMaterialReferences } from '../server/spell-material-references.mjs';
import { updateReviewedSpellClarifications } from '../scripts/update-reviewed-spell-clarifications.mjs';

const prior = validateCatalog(JSON.parse(readFileSync(new URL('../catalog/history/2026-12-10/named-spell-choices-prior.json', import.meta.url), 'utf8')));
const { bundle } = bundledCatalog();
const nextBatchPrior = validateCatalog(JSON.parse(readFileSync(new URL('../catalog/history/2026-12-10/named-spell-limits-prior.json', import.meta.url), 'utf8')));
const mansion = nextBatchPrior.find(card => card.id === 'srd51:2014:spell:magnificent-mansion');
const current = validateCatalog(bundle).filter(entry => prior.some(card => card.id === entry.id))
  .map(entry => entry.id === mansion.id ? mansion : entry);
const spell = (cards, slug) => cards.find(entry => entry.id === 'srd51:2014:spell:' + slug);
const batch = 'named-spell-choices';

test('named PHB choices are readable inside the ordinary cards while all other fields and materials match', () => {
  const cases = [
    ['arcanists-magic-aura', /распознают тип.*соответствующего мировоззрения/],
    ['arcane-hand', /в выбранном направлении.*остаётся в пределах 5 футов от неё/],
    ['instant-summons', /какое существо держит или несёт его.*схожий эффект на сапфире/],
    ['magnificent-mansion', /где в пределах дистанции появится его единственный мерцающий вход/],
  ];
  for (const [slug, description] of cases) {
    const next = spell(current, slug);
    const old = spell(prior, slug);
    assert.match(next.text, description);
    assert.deepEqual({ ...next, text: old.text }, old);
    assert.ok(isReviewedCatalogEntry(old));
  }
  assert.match(spell(current, 'magnificent-mansion').text, /выбираешь внешность и одежду ста полупрозрачных слуг/);
  const materials = cards => spellMaterialReferences(cards).map(({ catalogId, materials }) => ({ catalogId, materials })).sort((a,b) => a.catalogId.localeCompare(b.catalogId));
  assert.equal(materials(current).length, cases.length);
  assert.deepEqual(materials(current), materials(prior));
});

test('one personal card blocks the exact update and the deployed four-card version can roll back', t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const writer = createCatalog(db);
  const reader = createCatalog(db, { visible: isReviewedCatalogEntry });
  assert.equal(writer.previewBundled().added, bundle.entries.length);
  const previous = new Map(prior.map(entry => [entry.id, entry]));
  writer.importEntries({ schemaVersion: 1, entries: bundle.entries.map(card => previous.get(card.id) ?? card) }, { apply: true });
  const read = db.prepare('SELECT entry_json FROM catalog_entries WHERE id = ?');
  const write = db.prepare('UPDATE catalog_entries SET entry_json = ? WHERE id = ?');
  const snapshot = () => prior.map(({ id }) => read.get(id).entry_json);
  const update = mode => updateReviewedSpellClarifications(db, mode, batch);
  const before = snapshot();
  const holder = spell(prior, 'instant-summons');
  write.run(JSON.stringify({ ...holder,text: 'Личное правило кампании.' }), holder.id);
  const custom = snapshot();
  assert.throws(() => update('--apply'), /Unreviewed version.*instant-summons/);
  assert.deepEqual(snapshot(), custom);
  write.run(JSON.stringify(holder), holder.id);
  assert.equal(update('--preview').pending.length, 4);
  assert.deepEqual(snapshot(), before);
  assert.equal(update('--apply').changed, 4);
  assert.equal(update('--apply').changed, 0);
  for (const card of current) assert.deepEqual(reader.lookup(new URLSearchParams({ id: card.id })).entry, card);
  for (const [query, slug] of [
    ['Nystul’s Magic Aura', 'arcanists-magic-aura'],
    ['Bigby’s Hand', 'arcane-hand'],
    ['Drawmij’s Instant Summons', 'instant-summons'],
    ['Mordenkainen’s Magnificent Mansion', 'magnificent-mansion'],
  ]) {
    assert.equal(reader.search(new URLSearchParams({ q: query, kind: 'spell' })).entries[0].id, spell(current, slug).id);
  }
  assert.equal(update('--rollback').changed, 4);
  assert.equal(update('--rollback').changed, 0);
  assert.deepEqual(snapshot(), before);
});
