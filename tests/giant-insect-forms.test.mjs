import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { bundledCatalog } from '../server/bundled-catalog.mjs';
import { createCatalog, validateCatalog } from '../server/catalog.mjs';
import { updateReviewedSpellClarifications } from '../scripts/update-reviewed-spell-clarifications.mjs';

const id = 'srd51:2014:spell:giant-insect';
const centipede = 'srd51:2014:monster:giant-centipede';
const wasp = 'srd51:2014:monster:giant-wasp';
const scorpion = 'srd51:2014:monster:giant-scorpion';
const spider = 'srd51:2014:monster:giant-spider';
const oldBundle = JSON.parse(readFileSync(new URL('../catalog/history/2026-11-28/bundled-catalog.json', import.meta.url), 'utf8'));
const previous = oldBundle.entries.find(card => card.id === id);
const { bundle } = bundledCatalog();
const stock = new Map(validateCatalog(bundle).map(card => [card.id, card]));

function fixture(t) {
  const database = new DatabaseSync(':memory:');
  t.after(() => database.close());
  const catalog = createCatalog(database);
  const entries = bundle.entries
    .filter(card => ![centipede, wasp].includes(card.id))
    .map(card => card.id === id ? previous : card);
  catalog.importEntries({ schemaVersion: 1, entries }, { apply: true });
  const read = cardId => catalog.lookup(new URLSearchParams({ id: cardId }));
  const rows = () => database.prepare('SELECT * FROM catalog_entries ORDER BY id').all();
  const update = mode => updateReviewedSpellClarifications(database, mode, 'giant-insect-forms');
  return { database, read, rows, update };
}

test('Giant Insect links each of the four 2014 forms with its published stats', () => {
  const card = stock.get(id);
  assert.match(card.text, /до десяти многоножек, трёх пауков, пяти ос или одного скорпиона/);
  assert.match(card.text, /Другие подходящие формы разрешает мастер/);
  assert.doesNotMatch(card.text, /полный набор форм пока не подготовлен/);
  assert.deepEqual(new Set(card.links), new Set([centipede, wasp, scorpion, spider, 'srd51:2014:mechanic:concentration']));
  for (const [form, hp, attack] of [[centipede, 4, /Укус/], [spider, 26, /Паутина/], [wasp, 13, /Жало/], [scorpion, 52, /Мультиатака/]]) {
    assert.equal(stock.get(form).monster.hitPoints, hp, form);
    assert.ok(stock.get(form).monster.abilities, form);
    assert.match(stock.get(form).text, attack, form);
  }
});

test('missing stock forms are added atomically and remain readable after spell rollback', t => {
  const { read, rows, update } = fixture(t);
  const before = rows();
  assert.deepEqual(new Set(update('--preview').pendingReferences), new Set([centipede, wasp]));
  assert.deepEqual(rows(), before);
  const result = update('--apply');
  assert.equal(result.changed, 1);
  assert.equal(result.addedReferences, 2);
  assert.deepEqual(update('--apply').pending, []);
  assert.ok([centipede, wasp, scorpion, spider].every(form => read(id).related.some(card => card.id === form)));
  for (const form of [centipede, wasp]) assert.deepEqual(read(form).entry, stock.get(form));
  assert.equal(update('--rollback').changed, 1);
  assert.equal(update('--rollback').changed, 0);
  assert.deepEqual(rows().filter(row => ![centipede, wasp].includes(row.id)), before);
  for (const form of [centipede, wasp]) assert.deepEqual(read(form).entry, stock.get(form));
});

test('a different or missing required bestiary record prevents all writes', t => {
  const { database, rows, update } = fixture(t);
  const personal = { ...stock.get(scorpion), text: 'Текст игрока' };
  database.prepare('UPDATE catalog_entries SET entry_json = ? WHERE id = ?').run(JSON.stringify(personal), scorpion);
  const beforeEdit = rows();
  assert.throws(() => update('--apply'), /Unreviewed linked catalog card.*giant-scorpion/);
  assert.deepEqual(rows(), beforeEdit);
  database.prepare('DELETE FROM catalog_entries WHERE id = ?').run(scorpion);
  const before = rows();
  assert.throws(() => update('--apply'), /Missing linked catalog card.*giant-scorpion/);
  assert.deepEqual(rows(), before);
});
