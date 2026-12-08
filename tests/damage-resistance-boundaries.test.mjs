import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { bundledCatalog } from '../server/bundled-catalog.mjs';
import { createCatalog, validateCatalog } from '../server/catalog.mjs';
import { spellMaterialReferences } from '../server/spell-material-references.mjs';
import { updateReviewedSpellClarifications } from '../scripts/update-reviewed-spell-clarifications.mjs';

const ids = ['protection-from-energy', 'stoneskin', 'warding-bond'].map(slug => 'srd51:2014:spell:' + slug);
const [energy, stone, bond] = ids;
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
  const update = mode => updateReviewedSpellClarifications(database, mode, 'damage-resistance-boundaries');
  return { database, read, rows, update };
}

test('protection spells distinguish damage type, nonmagical source, and damage dealt through the bond', () => {
  assert.match(stock.get(energy).text, /выбери один тип для согласной цели.*13 огненного урона до 6.*делится пополам один раз/);
  assert.match(stock.get(energy).text, /«Поглощение стихий» расходует реакцию заклинателя.*до начала следующего хода и охватывает урон того же типа, вызвавший реакцию/);
  assert.match(stock.get(stone).text, /немагическому дробящему, колющему и рубящему урону/);
  assert.match(stock.get(stone).text, /немагический рубящий урон делится пополам.*магического источника/);
  assert.match(stock.get(bond).text, /\+1 к КД и спасброскам и сопротивление всему урону/);
  assert.match(stock.get(bond).text, /из 11 исходных единиц она получает 5.*5 единиц становятся входящим уроном для заклинателя.*нет других модификаторов урона/);
  assert.match(stock.get(bond).text, /При расстоянии ровно 60 футов связь действует/);
  for (const id of ids) assert.deepEqual(stock.get(id).spell, previous.get(id).spell);
  const checked = new Map(spellMaterialReferences(ids.map(id => stock.get(id))).map(row => [row.catalogId, row.materials]));
  assert.equal(checked.size, 2);
  assert.match(checked.get(stone).price.text, /100 зм/);
  assert.equal(checked.get(stone).consumption.kind, 'consumed');
  assert.match(checked.get(bond).price.text, /Каждое из двух колец — не менее 50 зм/);
  assert.equal(checked.get(bond).consumption.kind, 'retained');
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
    .run(JSON.stringify({ ...previous.get(bond), text: 'Условие мастера о связи.' }), bond);
  const before = rows();
  assert.throws(() => update('--apply'), /Unreviewed version.*warding-bond/);
  assert.deepEqual(rows(), before);
});
