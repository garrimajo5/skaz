import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('srd51-combat-action-choices.json');
const cards = validateCatalog(pack);
const get = slug => cards.find(({ id }) => id === 'srd51:2014:mechanic:' + slug);
const query = values => new URLSearchParams(values);

test('combat action choices distinguish hiding, active search and spell timing', () => {
 const hide = get('hide-action');
 assert.match(hide.text, /Ловкости \(Скрытность\).*ясно тебя видит, спрятаться нельзя/);
 assert.match(hide.text, /Невидимость позволяет попытаться спрятаться.*следы и звуки/);
 assert.match(hide.text, /сравни результат Скрытности.*Мудрости \(Внимательность\).*активно ищет/);
 assert.match(hide.text, /пассивной Внимательностью.*10 плюс модификаторы.*\+5.*−5/);
 assert.match(hide.text, /Мастер может позволить подобраться скрытно к отвлечённой цели/);
 assert.match(hide.text, /правила атаки по невидимой цели и атаки, когда тебя не видят/);

 const search = get('search-action');
 assert.match(search.text, /Мудрости \(Внимательность\) или Интеллекта \(Анализ\)/);

 const cast = get('cast-a-spell-action');
 assert.match(cast.text, /описание конкретного заклинания.*одному действию.*бонусного действия, реакции или более долгого/);
 assert.ok(cast.mechanic.effects.includes('Время накладывания указано в описании заклинания.'));
 assert.deepEqual(cards.map(card => new URL(card.source.url).hash),
  ["#page=93","#page=94","#page=93"]);
});

test('combat action references resolve sight, search and spell timing without state changes', t => {
 const store = openStore(':memory:');
 t.after(() => store.close());
 store.catalog.installBundled({ version: store.catalog.previewBundled().version });
 store.catalog.importEntries(read('srd51-ordinary-weapons.json'), { apply: true });
 const critical = read('srd51-damage-and-hits-rules.json').entries
  .find(({ id }) => id === 'srd51:2014:mechanic:critical-hits');
 store.catalog.importEntries({ schemaVersion: 1, entries: [critical] }, { apply: true });
 store.catalog.importEntries(read('srd51-attack-rules.json'), { apply: true });
 const before = store.read();
 assert.equal(store.catalog.importEntries(pack, { apply: true }).added, 3);
 assert.equal(store.catalog.importEntries(pack, { apply: true }).unchanged, 3);
 for (const card of cards) {
  assert.ok(isReviewedCatalogEntry(card));
  for (const q of Object.values(card.name)) {
   const matches = store.catalog.search(query({ kind: 'mechanic', q })).entries
    .filter(({ name }) => name.ru === card.name.ru || name.en === card.name.en);
   assert.deepEqual(matches, [card]);
  }
  const lookup = store.catalog.lookup(query({ id: card.id }));
  assert.deepEqual(lookup.entry, card);
  assert.deepEqual(lookup.related.map(({ id }) => id).sort(), card.links);
  for (const { id } of lookup.related) {
   assert.ok(isReviewedCatalogEntry(store.catalog.lookup(query({ id })).entry), id);
  }
 }
 assert.deepEqual(store.read(), before);
});
