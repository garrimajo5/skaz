import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { bundledCatalog } from '../server/bundled-catalog.mjs';
import { createCatalog, isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { updateReviewedSpellClarifications } from '../scripts/update-reviewed-spell-clarifications.mjs';

const file = new URL('../catalog/history/2026-12-10/ritual-and-casting-prior.json', import.meta.url);
const before = validateCatalog(JSON.parse(readFileSync(file, 'utf8')));
const prior = new Map(before.map(card => [card.id, card]));
const { bundle } = bundledCatalog();
const current = new Map(validateCatalog(bundle).map(card => [card.id, card]));
const [ritual, longer] = before.map(({ id }) => current.get(id));
const detect = current.get('srd51:2014:spell:detect-magic');
const prayer = current.get('srd51:2014:spell:prayer-of-healing');

test('2014 ritual classes and a long non-ritual distinguish requirements, cast time and duration', () => {
  assert.match(ritual.text, /на 10 минут больше обычного времени и не расходует ячейку/);
  assert.match(ritual.text, /Бард может накладывать ритуалом известное ему заклинание барда/);
  assert.match(ritual.text, /Жрец и друид могут делать это со своими подготовленными заклинаниями/);
  assert.match(ritual.text, /Волшебнику достаточно записи заклинания волшебника в его книге, даже если на сегодня оно не подготовлено/);
  assert.match(ritual.text, /Во всех четырёх случаях нужна отметка «ритуал»/);
  assert.match(ritual.text, /по-прежнему требует компоненты/);
  assert.match(ritual.text, /при накладывании, а после завершения поддерживает сам эффект/);
  assert.equal(detect.spell.ritual, true);
  assert.equal(detect.spell.concentration, true);
  assert.equal(detect.spell.castingTime, '1 действие');
  assert.match(longer.text, /каждый ход тратится действие и поддерживается концентрация/);
  assert.match(longer.text, /ячейка не расходуется. Для новой попытки нужно начать заново/);
  assert.match(longer.text, /«Молитвы лечения» эффект мгновенный/);
  assert.equal(prayer.spell.ritual, false);
  assert.equal(prayer.spell.concentration, false);
  assert.equal(prayer.spell.castingTime, '10 минут');
});

function fixture(t) {
  const database = new DatabaseSync(':memory:');
  t.after(() => database.close());
  const writer = createCatalog(database);
  const old = bundle.entries.map(card => prior.get(card.id) ?? card);
  writer.importEntries({ schemaVersion: 1, entries: old }, { apply: true });
  const reader = createCatalog(database, { visible: isReviewedCatalogEntry });
  const get = id => database.prepare('SELECT entry_json FROM catalog_entries WHERE id=?').get(id).entry_json;
  const set = (id, value) => database.prepare('UPDATE catalog_entries SET entry_json=? WHERE id=?').run(value, id);
  const sample = () => before.map(({ id }) => get(id));
  const update = mode => updateReviewedSpellClarifications(database, mode, 'ritual-and-casting');
  return { reader, get, set, sample, update };
}

test('the exact ritual and longer-casting upgrades preserve the versions and expose playable examples', t => {
  const { reader, sample, update } = fixture(t);
  const old = sample();
  const ids = before.map(({ id }) => id);
  for (const card of before) {
    assert.ok(isReviewedCatalogEntry(card));
    assert.deepEqual(reader.lookup(new URLSearchParams({ id: card.id })).entry, card);
  }
  assert.deepEqual(update('--preview').pending, ids);
  assert.deepEqual(sample(), old);
  assert.equal(update('--apply').changed, 2);
  assert.equal(update('--apply').changed, 0);
  for (const card of [ritual, longer]) {
    const { entry, related } = reader.lookup(new URLSearchParams({ id: card.id }));
    assert.deepEqual(entry, card);
    assert.deepEqual(related.map(link => link.id).sort(), card.links);
  }
  assert.equal(update('--rollback').changed, 2);
  assert.equal(update('--rollback').changed, 0);
  assert.deepEqual(sample(), old);
});

test('a replaced ritual or example stops the exact catalogue update without changing either rule', t => {
  const { get, set, sample, update } = fixture(t);
  const old = sample();
  const userRule = { ...before[0], text: 'Ритуал по договорённости за столом.' };
  set(userRule.id, JSON.stringify(userRule));
  const withUserRule = sample();
  assert.throws(() => update('--apply'), /Unreviewed version.*ritual-casting/);
  assert.deepEqual(sample(), withUserRule);
  set(userRule.id, old[0]);
  const userExample = { ...JSON.parse(get(detect.id)), text: 'Отличающееся личное заклинание.' };
  set(detect.id, JSON.stringify(userExample));
  assert.throws(() => update('--apply'), /Unreviewed linked catalog card.*detect-magic/);
  assert.deepEqual(sample(), old);
  assert.equal(get(detect.id), JSON.stringify(userExample));
});