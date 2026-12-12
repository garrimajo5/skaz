import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bundledCatalog, reviewedSupplementalReferences } from '../server/bundled-catalog.mjs';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('srd51-wizard-level-progression.json');
const cards = validateCatalog(pack);
const root = 'srd51:2014:mechanic:wizard-';
const get = id => cards.find(card => card.id === root + id);
const text = id => get(id).text;
const query = values => new URLSearchParams(values);

test('the 2014 Wizard card preserves all 240 numerical values and the feature column', () => {
 const advancement = read('srd51-class-progression.json').classes.find(({ slug }) => slug === 'wizard');
 const rows = text('level-progression').split('\n').filter(line => /^\d+ \/ /.test(line)).map(row => row.split(' / '));
 assert.equal(rows.length, 20);
 const expected = [
  '3200000000','3300000000','3420000000','4430000000','4432000000',
  '4433000000','4433100000','4433200000','4433310000','5433320000',
  '5433321000','5433321000','5433321100','5433321100','5433321110',
  '5433321110','5433321111','5433331111','5433332111','5433332211',
 ];
 const sourceFeatures = {
  1:'Использование заклинаний, Магическое восстановление',
  2:'Магическая традиция',4:'Увеличение характеристик',6:'Умение магической традиции',
  8:'Увеличение характеристик',10:'Умение магической традиции',12:'Увеличение характеристик',
  14:'Умение магической традиции',16:'Увеличение характеристик',18:'Мастерство заклинаний',
  19:'Увеличение характеристик',20:'Фирменные заклинания',
 };
 for (const [index, [level, proficiency, cantrips, slots, features]] of rows.entries()) {
  const local = advancement.levels[index];
  assert.equal(level, String(index + 1));
  assert.equal(proficiency, '+' + local.proficiency);
  assert.equal(proficiency, '+' + (2 + Math.floor(index / 4)));
  assert.equal(cantrips + slots.split(', ').join(''), expected[index]);
  assert.deepEqual([Number(cantrips), ...slots.split(', ').map(Number)], [local.cantrips, ...local.spellSlots]);
  assert.equal(features, sourceFeatures[index + 1] ?? '—');
 }
});

test('Wizard class level and multiclass effective level remain distinct in player-facing text', () => {
 assert.match(text('level-progression'), /бонус мастерства определяется общим уровнем.*ячейки — общим эффективным уровнем заклинателя/);
 assert.match(text('level-progression'), /Заговоры, выбор новых заклинаний и подготовка .*определяются уровнем волшебника/);
 assert.match(text('level-progression'), /можно потратить на уже доступное заклинание.*Сама ячейка не открывает новые заклинания этого круга/);
 assert.match(text('level-progression'), /Ноль означает, что ячеек этого круга по таблице ещё нет/);
});

test('the reviewed Wizard progression reference opens by name and ID while preserving the game', t => {
 const store = openStore(':memory:');
 t.after(() => store.close());
 const { bundle, version } = bundledCatalog();
 store.catalog.installBundled({ version });
 const supplied = new Set([...bundle.entries, ...cards].map(({ id }) => id));
 const supplements = new Map(reviewedSupplementalReferences().map(entry => [entry.id, entry]));
 const dependencies = [];
 const pending = cards.flatMap(({ links }) => links);
 while (pending.length) {
  const id = pending.pop();
  if (supplied.has(id)) continue;
  const entry = supplements.get(id);
  assert.ok(entry, 'No reviewed dependency ' + id);
  supplied.add(id);
  dependencies.push(entry);
  pending.push(...entry.links);
 }
 store.catalog.importEntries({ schemaVersion: 1, entries: dependencies }, { apply: true });
 const before = store.read();
 assert.equal(store.catalog.importEntries(pack, { apply: true }).added, 1);
 assert.equal(store.catalog.importEntries(pack, { apply: true }).unchanged, 1);
 for (const card of cards) {
  assert.ok(isReviewedCatalogEntry(card));
  for (const q of Object.values(card.name)) {
   const matches = store.catalog.search(query({ kind: card.kind, q })).entries.filter(({ id }) => id === card.id);
   assert.deepEqual(matches, [card]);
  }
  const { entry, related } = store.catalog.lookup(query({ id: card.id }));
  assert.deepEqual(entry, card);
  assert.deepEqual(related.map(({ id }) => id).sort(), card.links);
 }
 assert.deepEqual(store.read(), before);
});
