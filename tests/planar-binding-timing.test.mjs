import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { bundledCatalog } from '../server/bundled-catalog.mjs';
import { createCatalog, validateCatalog } from '../server/catalog.mjs';
import { spellMaterialReferences } from '../server/spell-material-references.mjs';
import { updateReviewedSpellClarifications } from '../scripts/update-reviewed-spell-clarifications.mjs';

const elemental = 'srd51:2014:spell:conjure-elemental';
const binding = 'srd51:2014:spell:planar-binding';
const circle = 'srd51:2014:spell:magic-circle';
const longer = 'srd51:2014:mechanic:longer-casting';
const concentration = 'srd51:2014:mechanic:concentration';
const prior = JSON.parse(readFileSync(new URL('../catalog/history/2026-12-08/planar-binding-timing-prior.json', import.meta.url), 'utf8'));
const previous = new Map(validateCatalog(prior).map(card => [card.id, card]));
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
  const update = mode => updateReviewedSpellClarifications(database, mode, 'planar-binding-timing');
  return { database, read, rows, update };
}

test('elemental survival and hourly binding keep distinct timers and costs', () => {
  const summon = stock.get(elemental);
  const bind = stock.get(binding);
  assert.match(summon.text, /Потеря концентрации не убирает элементаля/);
  assert.match(summon.text, /враждебен к тебе и твоим спутникам и может напасть.*Час отсчитывается от появления/);
  assert.match(bind.text, /пределах дистанции всё время накладывания/);
  assert.match(bind.text, /спасбросок Харизмы; провал обязывает служить/);
  assert.match(bind.text, /Во время часового накладывания трать действие каждый свой ход и поддерживай концентрацию/);
  assert.match(bind.text, /длительность самих уз — 24 часа без концентрации при базовой ячейке/);
  assert.match(bind.text, /Ячейка 4-го круга продлевает такой круг до двух часов/);
  assert.match(bind.text, /Обычный «Призыв элементаля» длится до часа, столько же занимает накладывание уз.*срок самого призыва остаётся прежним/);
  for (const id of [elemental, binding]) assert.deepEqual(stock.get(id).spell, previous.get(id).spell);
  const refs = new Map(spellMaterialReferences([summon, bind]).map(ref => [ref.catalogId, ref.materials]));
  assert.match(refs.get(elemental).description, /благовония/i);
  assert.match(refs.get(binding).price.text, /не менее 1000 зм/);
  assert.equal(refs.get(binding).consumption.kind, 'consumed');
  assert.equal(spellMaterialReferences([{ ...bind, text: 'Другой материал игрока' }]).length, 0);
});

test('both published cards cross-reference the rules and roll back exactly', t => {
  const { read, rows, update } = fixture(t);
  const before = rows();
  assert.deepEqual(new Set(update('--preview').pending), new Set([elemental, binding]));
  assert.deepEqual(rows(), before);
  assert.equal(update('--apply').changed, 2);
  assert.equal(update('--apply').changed, 0);
  assert.ok(read(elemental).related.some(card => card.id === binding));
  assert.ok([elemental, circle, longer, concentration].every(id => read(binding).related.some(card => card.id === id)));
  assert.equal(update('--rollback').changed, 2);
  assert.equal(update('--rollback').changed, 0);
  assert.deepEqual(rows(), before);
});

test('a different published Magic Circle prevents both updates atomically', t => {
  const { database, rows, update } = fixture(t);
  const manual = { ...stock.get(circle), text: 'Особое правило о круге.' };
  database.prepare('UPDATE catalog_entries SET entry_json = ? WHERE id = ?').run(JSON.stringify(manual), circle);
  const before = rows();
  assert.throws(() => update('--apply'), /Unreviewed linked catalog card.*magic-circle/);
  assert.deepEqual(rows(), before);
});
