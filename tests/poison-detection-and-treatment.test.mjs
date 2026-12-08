import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { bundledCatalog } from '../server/bundled-catalog.mjs';
import { createCatalog, validateCatalog } from '../server/catalog.mjs';
import { spellMaterialReferences } from '../server/spell-material-references.mjs';
import { updateReviewedSpellClarifications } from '../scripts/update-reviewed-spell-clarifications.mjs';

const ids = ['detect-poison-and-disease', 'purify-food-and-drink', 'protection-from-poison', 'lesser-restoration']
  .map(slug => 'srd51:2014:spell:' + slug);
const [detect, purify, protection, lesser] = ids;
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
  const update = mode => updateReviewedSpellClarifications(database, mode, 'poison-detection-and-treatment');
  return { database, read, rows, update };
}

test('2014 poison cards separate detection, food purification, removing a condition and poison resistance', () => {
  assert.match(stock.get(detect).text, /местоположение и вид ядов, ядовитых существ и болезней в пределах 30 футов/);
  assert.match(stock.get(detect).text, /1 фут камня, 1 дюйм обычного металла, тонкий лист свинца либо 3 фута дерева или земли/);
  assert.match(stock.get(purify).text, /центр сферы в пределах 10 футов.*немагическое съестное и питьё в радиусе 5 футов.*очистка питья ему не поможет/);
  assert.match(stock.get(lesser).text, /ослепление, глухоту, паралич или отравление/);
  assert.match(stock.get(lesser).text, /выбери одну болезнь или одно из четырёх состояний/);
  assert.match(stock.get(protection).text, /нейтрализуй один на выбор из тех, о которых знаешь.*или определи один случайно/);
  assert.match(stock.get(protection).text, /Даже когда в цели сейчас нет яда, на час.*преимущество спасбросков против отравления и сопротивление урону ядом/);
  assert.ok(stock.get(detect).spell.ritual && stock.get(purify).spell.ritual);
  for (const id of ids) assert.deepEqual(stock.get(id).spell, previous.get(id).spell);
  const [material] = spellMaterialReferences(ids.map(id => stock.get(id)));
  assert.equal(material.catalogId, detect);
  assert.match(material.materials.description, /тиса/i);
});

test('the four-card update adds readable links, replays unchanged and rolls the previous catalog back exactly', t => {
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

test('a same-ID house rule stops the four-card update without writes', t => {
  const { database, rows, update } = fixture(t);
  database.prepare('UPDATE catalog_entries SET entry_json = ? WHERE id = ?')
    .run(JSON.stringify({ ...previous.get(protection), text: 'Условие мастера о яде.' }), protection);
  const before = rows();
  assert.throws(() => update('--apply'), /Unreviewed version.*protection-from-poison/);
  assert.deepEqual(rows(), before);
});
