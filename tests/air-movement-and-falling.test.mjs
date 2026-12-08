import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { bundledCatalog } from '../server/bundled-catalog.mjs';
import { createCatalog, validateCatalog } from '../server/catalog.mjs';
import { spellMaterialReferences } from '../server/spell-material-references.mjs';
import { updateReviewedSpellClarifications } from '../scripts/update-reviewed-spell-clarifications.mjs';

const ids = ['fly', 'feather-fall', 'spider-climb', 'gaseous-form'].map(slug => 'srd51:2014:spell:' + slug);
const [fly, feather, climb, gas] = ids;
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
  const update = mode => updateReviewedSpellClarifications(database, mode, 'air-movement-and-falling');
  return { database, read, rows, update };
}

test('2014 movement spells separate flight, a fall reaction, climbing and gaseous hovering', () => {
  assert.match(stock.get(fly).text, /ячейке 4-го круга можно дать скорость полёта 60 футов двум согласным целям/);
  assert.match(stock.get(fly).text, /Если концентрация прекращается и цель ещё в воздухе, она падает/);
  assert.match(stock.get(feather).text, /выбрать до пяти уже падающих существ в пределах дальности/);
  assert.match(stock.get(feather).text, /не получает урон от падения.*Остальные продолжают снижаться по правилу 60 футов за раунд/);
  assert.match(stock.get(climb).text, /скорость ходьбы цели 30 футов, её скорость лазания тоже 30 футов.*оставляя руки свободными/);
  assert.match(stock.get(gas).text, /продолжает зависать даже при ошеломлении или недееспособности.*Полёт 10 футов/);
  assert.match(stock.get(gas).text, /жидкости непроходимы.*нельзя уронить или использовать/);
  for (const id of ids) assert.deepEqual(stock.get(id).spell, previous.get(id).spell);
  const items = new Map(spellMaterialReferences(ids.map(id => stock.get(id))).map(row => [row.catalogId, row.materials]));
  assert.equal(items.size, 4);
  assert.match(items.get(fly).description, /перо из крыла любой птицы/i);
  assert.match(items.get(feather).description, /перо.*пух/i);
  assert.match(items.get(climb).description, /битума.*паук/i);
  assert.match(items.get(gas).description, /марли.*дыма/i);
  for (const { consumption } of items.values()) assert.equal(consumption.kind, 'retained');
});

test('four cards update together, expose in-app comparisons and restore exact previous rows', t => {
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

test('a same-ID house rule stops the four-card update without record changes', t => {
  const { database, rows, update } = fixture(t);
  database.prepare('UPDATE catalog_entries SET entry_json = ? WHERE id = ?')
    .run(JSON.stringify({ ...previous.get(fly), text: 'Условие мастера о полёте.' }), fly);
  const before = rows();
  assert.throws(() => update('--apply'), /Unreviewed version.*fly/);
  assert.deepEqual(rows(), before);
});
