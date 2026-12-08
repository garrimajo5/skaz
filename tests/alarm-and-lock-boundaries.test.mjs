import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { bundledCatalog } from '../server/bundled-catalog.mjs';
import { createCatalog, validateCatalog } from '../server/catalog.mjs';
import { spellMaterialReferences } from '../server/spell-material-references.mjs';
import { updateReviewedSpellClarifications } from '../scripts/update-reviewed-spell-clarifications.mjs';

const ids = ['alarm', 'arcane-lock', 'knock'].map(slug => 'srd51:2014:spell:' + slug);
const [alarm, lock, knock] = ids;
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
  const update = mode => updateReviewedSpellClarifications(database, mode, 'alarm-and-lock-boundaries');
  return { database, read, rows, update };
}

test('2014 wards preserve alarm delivery, temporary suppression and the lock count', () => {
  assert.match(stock.get(alarm).text, /Крошечного или большего размера/);
  assert.match(stock.get(alarm).text, /ритуальное сотворение, оно занимает 11 минут.*только заклинатель в пределах мили/);
  assert.match(stock.get(alarm).text, /тех, кто может услышать колокольчик в пределах 60 футов/);
  assert.match(stock.get(lock).text, /пароль подавляет эффект на 1 минуту.*«Стук» подавляет его на 10 минут.*снова действует/);
  assert.match(stock.get(lock).text, /\+10 применяется к СЛ взлома замка или силового разрушения предмета/);
  assert.match(stock.get(knock).text, /тремя обычными замками, за одно накладывание откроется один/);
  assert.match(stock.get(knock).text, /звук исходит от выбранного предмета, его слышно до 300 футов от него/);
  for (const id of ids) assert.deepEqual(stock.get(id).spell, previous.get(id).spell);
  const items = new Map(spellMaterialReferences(ids.map(id => stock.get(id))).map(row => [row.catalogId, row.materials]));
  assert.equal(items.size, 2);
  assert.match(items.get(alarm).description, /серебрян/);
  assert.equal(items.get(alarm).consumption.kind, 'retained');
  assert.match(items.get(lock).price.text, /25 зм/);
  assert.equal(items.get(lock).consumption.kind, 'consumed');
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
    .run(JSON.stringify({ ...previous.get(lock), text: 'Условие мастера о замке.' }), lock);
  const before = rows();
  assert.throws(() => update('--apply'), /Unreviewed version.*arcane-lock/);
  assert.deepEqual(rows(), before);
});
