import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { bundledCatalog } from '../server/bundled-catalog.mjs';
import { createCatalog, validateCatalog } from '../server/catalog.mjs';
import { spellMaterialReferences } from '../server/spell-material-references.mjs';
import { stabilizationSpellIds, updateReviewedSpellClarifications } from '../scripts/update-reviewed-spell-clarifications.mjs';

const [stabilize, repose, ward] = stabilizationSpellIds;
const deathSaves = 'srd51:2014:mechanic:death-saving-throws';
const raiseDead = 'srd51:2014:spell:raise-dead';
const powerWordKill = 'srd51:2014:spell:power-word-kill';
const prior = JSON.parse(readFileSync(new URL('../catalog/history/2026-11-28/bundled-catalog.json', import.meta.url), 'utf8'));
const previous = new Map(validateCatalog(prior).filter(card => stabilizationSpellIds.includes(card.id)).map(card => [card.id, card]));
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
  const update = mode => updateReviewedSpellClarifications(database, mode, 'stabilization-and-death-ward');
  return { database, read, rows, update };
}

test('stabilization, preserving remains and preventing death use distinct 2014 rules', () => {
  const dying = stock.get(stabilize);
  const remains = stock.get(repose);
  const protection = stock.get(ward);
  const word = stock.get(powerWordKill);
  assert.match(dying.text, /остаётся 0 хитов.*Оба счётчика спасбросков от смерти сбрасываются.*Получение урона прекращает стабильность/);
  assert.match(remains.text, /восемь дней.*ещё шесть дней.*десятидневного срока «Оживления».*восемь дней/);
  assert.match(remains.text, /монеты должны оставаться там всё время действия/);
  assert.match(protection.text, /Цель остаётся с прежними хитами, а защита заканчивается.*от урона применяется правило одного хита/);
  assert.match(word.text, /с текущими хитами 100 или меньше немедленно умирает/);
  assert.deepEqual(spellMaterialReferences([remains]).map(item => item.materials.consumption.kind), ['retained']);
  for (const id of stabilizationSpellIds) assert.deepEqual(stock.get(id).spell, previous.get(id).spell);
});

test('three exact cards update together, expose in-app rules and reverse exactly', t => {
  const { read, rows, update } = fixture(t);
  const before = rows();
  assert.deepEqual(new Set(update('--preview').pending), new Set(stabilizationSpellIds));
  assert.deepEqual(rows(), before);
  assert.equal(update('--apply').changed, 3);
  assert.equal(update('--apply').changed, 0);
  for (const [id, linked] of [[stabilize, deathSaves], [repose, raiseDead], [ward, powerWordKill]]) {
    assert.ok(read(id).related.some(card => card.id === linked), id);
  }
  assert.equal(update('--rollback').changed, 3);
  assert.equal(update('--rollback').changed, 0);
  assert.deepEqual(rows(), before);
});

test('a personalized edition of the newly linked instant death spell prevents changing any shared card', t => {
  const { database, rows, update } = fixture(t);
  const personal = { ...stock.get(powerWordKill), text: 'Правило мастера.' };
  database.prepare('UPDATE catalog_entries SET entry_json = ? WHERE id = ?').run(JSON.stringify(personal), powerWordKill);
  const before = rows();
  assert.throws(() => update('--apply'), /Unreviewed linked catalog card.*power-word-kill/);
  assert.deepEqual(rows(), before);
});
