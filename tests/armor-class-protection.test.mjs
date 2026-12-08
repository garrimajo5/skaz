import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { bundledCatalog } from '../server/bundled-catalog.mjs';
import { createCatalog, validateCatalog } from '../server/catalog.mjs';
import { spellMaterialReferences } from '../server/spell-material-references.mjs';
import { updateReviewedSpellClarifications } from '../scripts/update-reviewed-spell-clarifications.mjs';

const ids = ['shield', 'shield-of-faith', 'barkskin'].map(slug => 'srd51:2014:spell:' + slug);
const [shield, faith, bark] = ids;
const prior = JSON.parse(readFileSync(new URL('../catalog/history/2026-11-28/bundled-catalog.json', import.meta.url), 'utf8'));
const previous = new Map(validateCatalog(prior).filter(card => ids.includes(card.id)).map(card => [card.id, card]));
const { bundle } = bundledCatalog();
const stock = new Map(validateCatalog(bundle).map(card => [card.id, card]));

function fixture(t) {
  const database = new DatabaseSync(':memory:');
  t.after(() => database.close());
  const catalog = createCatalog(database);
  const entries = bundle.entries.map(card => previous.get(card.id) ?? card);
  catalog.importEntries({ schemaVersion: 1, entries }, { apply: true });
  const read = id => catalog.lookup(new URLSearchParams({ id }));
  const rows = () => database.prepare('SELECT * FROM catalog_entries ORDER BY id').all();
  const update = mode => updateReviewedSpellClarifications(database, mode, 'armor-class-protection');
  return { database, read, rows, update };
}

test('2014 armor spells distinguish a reaction, a bonus on a chosen creature, and the armor-class floor', () => {
  assert.match(stock.get(shield).text, /КД 16 реакция поднимает его до 21.*атака с итогом 19.*становится промахом/);
  assert.match(stock.get(shield).text, /Натуральная 20 попадает/);
  assert.match(stock.get(shield).text, /«Волшебной стрелы» действует отдельное правило.*не получаешь от неё урон/);
  assert.match(stock.get(faith).text, /КД 15 становится 17.*в пределах 60 футов при накладывании.*продолжающейся концентрации/);
  assert.match(stock.get(bark).text, /со щитом, укрытием и другими модификаторами.*результате 15 действует нижняя граница 16.*результате 18 остаётся 18/);
  assert.match(stock.get(bark).text, /«Щит веры» добавляет \+2 в обычный расчёт/);
  for (const id of ids) assert.deepEqual(stock.get(id).spell, previous.get(id).spell);
  const items = new Map(spellMaterialReferences(ids.map(id => stock.get(id))).map(row => [row.catalogId, row.materials]));
  assert.equal(items.size, 2);
  assert.match(items.get(faith).description, /пергамент/);
  assert.match(items.get(bark).description, /дубовой коры/);
  for (const { consumption } of items.values()) assert.equal(consumption.kind, 'retained');
});

test('three cards update together, expose in-app comparisons and restore exact previous rows', t => {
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

test('a same-ID house rule stops the three-card update without record changes', t => {
  const { database, rows, update } = fixture(t);
  database.prepare('UPDATE catalog_entries SET entry_json = ? WHERE id = ?')
    .run(JSON.stringify({ ...previous.get(bark), text: 'Условие мастера о КД.' }), bark);
  const before = rows();
  assert.throws(() => update('--apply'), /Unreviewed version.*barkskin/);
  assert.deepEqual(rows(), before);
});
