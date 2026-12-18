import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { bundledCatalog } from '../server/bundled-catalog.mjs';
import { createCatalog, validateCatalog } from '../server/catalog.mjs';
import { spellMaterialReferences } from '../server/spell-material-references.mjs';
import { updateReviewedSpellClarifications } from '../scripts/update-reviewed-spell-clarifications.mjs';

const ids = ['cure-wounds', 'healing-word', 'mass-healing-word', 'mass-cure-wounds', 'aid']
  .map(slug => 'srd51:2014:spell:' + slug);
const [cure, word, massWord, massCure, aid] = ids;
const prior = JSON.parse(readFileSync(new URL('../catalog/history/2026-11-28/bundled-catalog.json', import.meta.url), 'utf8'));
const previous = new Map(validateCatalog(prior).filter(card => ids.includes(card.id)).map(card => [card.id, card]));
const { bundle } = bundledCatalog();
const stock = new Map(validateCatalog(bundle).map(card => [card.id, card]));
// This historical release still applies and rolls back its original reviewed version.
stock.set(aid, validateCatalog(JSON.parse(readFileSync(new URL('../catalog/history/2026-12-18/hit-point-spell-links-prior.json', import.meta.url), 'utf8'))).find(card => card.id === aid));

function fixture(t) {
  const database = new DatabaseSync(':memory:');
  t.after(() => database.close());
  const catalog = createCatalog(database);
  const entries = bundle.entries.map(card => previous.get(card.id) ?? card);
  catalog.importEntries({ schemaVersion: 1, entries }, { apply: true });
  const read = id => catalog.lookup(new URLSearchParams({ id }));
  const rows = () => database.prepare('SELECT * FROM catalog_entries ORDER BY id').all();
  const update = mode => updateReviewedSpellClarifications(database, mode, 'healing-and-hit-point-limits');
  return { database, read, rows, update };
}

test('2014 healing cards distinguish dice, types of targets, and an increase to both hit point values', () => {
  assert.match(stock.get(cure).text, /2-го круга лечение одной цели равно 2к8.*Нужны касание и действие/);
  assert.match(stock.get(word).text, /видимая цель в пределах 60 футов.*2-го круга даёт 2к4/);
  assert.match(stock.get(massWord).text, /До шести целей должны быть видимы в пределах 60 футов от тебя/);
  for (const id of [word,massWord]) assert.match(stock.get(id).text, /только заговор со временем накладывания «1 действие»/);
  assert.match(stock.get(massCure).text, /точку в пределах 60 футов от тебя.*до шести существ в сфере радиусом 30 футов/);
  assert.match(stock.get(massCure).text, /6-го круга даёт каждому 4к8/);
  for (const id of [cure,word,massWord,massCure]) assert.match(stock.get(id).text, /нежить и конструкт/iu);
  assert.match(stock.get(aid).text, /8 из 18 становятся 13 из 23.*при ячейке 3-го поднимаются на 10 вместе с максимумом/);
  assert.match(stock.get(aid).text, /Это не временные хиты/);
  for (const id of ids) assert.deepEqual(stock.get(id).spell, previous.get(id).spell);
  const [material] = spellMaterialReferences(ids.map(id => stock.get(id)));
  assert.equal(material.catalogId, aid);
  assert.match(material.materials.description, /белой ткани/i);
  assert.equal(material.materials.consumption.kind, 'retained');
});

test('healing package updates five exact versions, exposes internal comparisons and reverts all rows', t => {
  const { read, rows, update } = fixture(t);
  const before = rows();
  assert.deepEqual(new Set(update('--preview').pending), new Set(ids));
  assert.deepEqual(rows(), before);
  assert.equal(update('--apply').changed, ids.length);
  assert.equal(update('--apply').changed, 0);
  for (const id of ids) assert.deepEqual(new Set(read(id).related.map(card => card.id)), new Set(stock.get(id).links));
  assert.equal(update('--rollback').changed, ids.length);
  assert.equal(update('--rollback').changed, 0);
  assert.deepEqual(rows(), before);
});

test('a same-ID house rule stops all five updates before changing the catalog', t => {
  const { database, rows, update } = fixture(t);
  database.prepare('UPDATE catalog_entries SET entry_json = ? WHERE id = ?')
    .run(JSON.stringify({ ...previous.get(aid), text: 'Условие мастера о хитах.' }), aid);
  const before = rows();
  assert.throws(() => update('--apply'), /Unreviewed version.*aid/);
  assert.deepEqual(rows(), before);
});
