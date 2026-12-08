import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { bundledCatalog } from '../server/bundled-catalog.mjs';
import { createCatalog, validateCatalog } from '../server/catalog.mjs';
import { spellMaterialReferences } from '../server/spell-material-references.mjs';
import { updateReviewedSpellClarifications } from '../scripts/update-reviewed-spell-clarifications.mjs';

const restore = 'srd51:2014:spell:greater-restoration';
const remove = 'srd51:2014:spell:remove-curse';
const bestow = 'srd51:2014:spell:bestow-curse';
const memory = 'srd51:2014:spell:modify-memory';
const lesser = 'srd51:2014:spell:lesser-restoration';
const prior = JSON.parse(readFileSync(new URL('../catalog/history/2026-11-28/bundled-catalog.json', import.meta.url), 'utf8'));
const previous = new Map(validateCatalog(prior).filter(card => [restore, remove].includes(card.id)).map(card => [card.id,card]));
const { bundle } = bundledCatalog();
const stock = new Map(validateCatalog(bundle).map(card => [card.id,card]));

function fixture(t) {
  const database = new DatabaseSync(':memory:');
  t.after(() => database.close());
  const catalog = createCatalog(database);
  const entries = bundle.entries.map(card => previous.get(card.id) ?? card);
  catalog.importEntries({ schemaVersion: 1, entries }, { apply: true });
  const read = id => catalog.lookup(new URLSearchParams({ id }));
  const rows = () => database.prepare('SELECT * FROM catalog_entries ORDER BY id').all();
  const update = mode => updateReviewedSpellClarifications(database, mode, 'restoration-and-curses');
  return { database, read, rows, update };
}

test('2014 restoration selects one result and curse removal distinguishes a cursed item from its owner', () => {
  const gt = stock.get(restore);
  const rc = stock.get(remove);
  assert.match(gt.text, /Коснись существа и выбери один результат/);
  const options = gt.text.split('\n').filter(line => line.startsWith('•'));
  assert.equal(options.length, 5);
  assert.match(options[0], /истощение на одну степень/);
  assert.match(options[1], /один эффект, который очаровывает или окаменяет/);
  assert.match(options[2], /одно проклятие.*разрыв настройки цели/);
  assert.match(options[3], /уменьшение одной характеристики/);
  assert.match(options[4], /одного эффекта, уменьшающего максимум хитов/);
  assert.match(rc.text, /одного существа или предмета.*Все проклятия.*настройка владельца разрывается.*проклятие на нём сохраняется/);
  assert.match(stock.get(memory).text, /«Снятие проклятия» или «Высшее восстановление» возвращает настоящую память/);
  for (const id of [restore,remove]) assert.deepEqual(stock.get(id).spell, previous.get(id).spell);
  const [dust] = spellMaterialReferences([gt,rc]);
  assert.equal(dust.catalogId, restore);
  assert.match(dust.materials.price.text, /не менее 100 зм/);
  assert.equal(dust.materials.consumption.kind, 'consumed');
});

test('both published cards expose only their validated links and restore exact previous editions', t => {
  const { read, rows, update } = fixture(t);
  const before = rows();
  assert.deepEqual(new Set(update('--preview').pending), new Set([restore,remove]));
  assert.deepEqual(rows(), before);
  assert.equal(update('--apply').changed, 2);
  assert.equal(update('--apply').changed, 0);
  assert.ok([lesser,remove,memory].every(id => read(restore).related.some(card => card.id === id)));
  assert.ok([restore,bestow,memory].every(id => read(remove).related.some(card => card.id === id)));
  assert.equal(update('--rollback').changed, 2);
  assert.equal(update('--rollback').changed, 0);
  assert.deepEqual(rows(), before);
});

test('a same-ID personal example blocks both updates without changing the catalog', t => {
  const { database, rows, update } = fixture(t);
  const manual = { ...stock.get(memory), text: 'Условие мастера о памяти.' };
  database.prepare('UPDATE catalog_entries SET entry_json = ? WHERE id = ?').run(JSON.stringify(manual), memory);
  const before = rows();
  assert.throws(() => update('--apply'), /Unreviewed linked catalog card.*modify-memory/);
  assert.deepEqual(rows(), before);
});
