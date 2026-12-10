import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { bundledCatalog } from '../server/bundled-catalog.mjs';
import { createCatalog, isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { updateReviewedSpellClarifications } from '../scripts/update-reviewed-spell-clarifications.mjs';

const file = new URL('../catalog/history/2026-12-10/components-and-concentration-prior.json', import.meta.url);
const before = validateCatalog(JSON.parse(readFileSync(file, 'utf8')));
const prior = new Map(before.map(card => [card.id, card]));
const { bundle } = bundledCatalog();
const current = new Map(validateCatalog(bundle).map(card => [card.id, card]));
const [concentration, components] = before.map(({ id }) => current.get(id));
const shield = current.get('srd51:2014:spell:shield');
const identify = current.get('srd51:2014:spell:identify');
const revivify = current.get('srd51:2014:spell:revivify');

test('2014 components and concentration explain the two hands and the true received damage', () => {
  assert.match(concentration.text, /Округляй половину урона вниз.*23 единиц.*Сл равна 11/);
  assert.match(concentration.text, /урон после применимых сопротивлений и иммунитетов/);
  assert.match(concentration.text, /30 единицах полученного урона и потере 10 временных хитов Сл остаётся 15/);
  assert.match(concentration.text, /магическая преграда со своими хитами.*остаток, который получил герой/);
  assert.match(concentration.text, /потерять цель из виду или уйти дальше исходной дистанции, сохраняя концентрацию/);
  assert.match(concentration.text, /При «Метели» концентрирующаяся цель.*начинает ход в области/);
  assert.match(components.text, /рука.*выполнить жесты, если заклинание требует и S, и M/i);
  assert.match(components.text, /S без M, сама занятая фокусировкой рука не заменяет свободную руку/);
  assert.match(components.text, /только если у компонента нет указанной цены и он не расходуется/);
  assert.match(components.text, /«Опознания» стоит не менее 100 зм и сохраняется/);
  assert.match(components.text, /«Возрождения» на 300 зм расходуются/);
  assert.deepEqual(new Set(shield.spell.components), new Set(['V', 'S']));
  assert.ok(identify.spell.components.includes('M'));
  assert.ok(revivify.spell.components.includes('M'));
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
  const update = mode => updateReviewedSpellClarifications(database, mode, 'components-and-concentration');
  return { reader, get, set, sample, update };
}

test('the exact concentration and components upgrades preserve the versions and expose playable examples', t => {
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
  for (const card of [concentration, components]) {
    const { entry, related } = reader.lookup(new URLSearchParams({ id: card.id }));
    assert.deepEqual(entry, card);
    assert.deepEqual(related.map(link => link.id).sort(), card.links);
  }
  assert.equal(update('--rollback').changed, 2);
  assert.equal(update('--rollback').changed, 0);
  assert.deepEqual(sample(), old);
});

test('a replaced concentration rule or example stops the exact catalogue update without changing either rule', t => {
  const { get, set, sample, update } = fixture(t);
  const old = sample();
  const userRule = { ...before[0], text: 'Ритуал по договорённости за столом.' };
  set(userRule.id, JSON.stringify(userRule));
  const withUserRule = sample();
  assert.throws(() => update('--apply'), /Unreviewed version.*concentration/);
  assert.deepEqual(sample(), withUserRule);
  set(userRule.id, old[0]);
  const userExample = { ...JSON.parse(get(shield.id)), text: 'Отличающееся личное заклинание.' };
  set(shield.id, JSON.stringify(userExample));
  assert.throws(() => update('--apply'), /Unreviewed linked catalog card.*shield/);
  assert.deepEqual(sample(), old);
  assert.equal(get(shield.id), JSON.stringify(userExample));
});