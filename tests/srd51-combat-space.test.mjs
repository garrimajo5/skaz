import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('srd51-combat-space.json');
const cards = validateCatalog(pack);
const get = slug => cards.find(({ id }) => id === 'srd51:2014:mechanic:' + slug);
const query = values => new URLSearchParams(values);

test('space and flight rules preserve the six sizes, airborne exceptions and squeezing costs', () => {
 const flight = get('flying-movement');
 assert.match(flight.text, /сбили с ног.*скорость стала равна 0.*лишилось возможности двигаться/);
 assert.match(flight.text, /умеет парить на месте или его удерживает в воздухе магия/);

 const size = get('creature-size-and-space');
 assert.match(size.text, /Крошечное — 2½ × 2½ фута.*Маленькое и Среднее — 5 × 5 футов/);
 assert.match(size.text, /Большое — 10 × 10 футов.*Огромное — 15 × 15 футов.*Громадное — 20 × 20 футов или больше/);

 const squeeze = get('squeezing-into-smaller-space');
 assert.match(squeeze.text, /на одну категорию размера меньше/);
 assert.match(squeeze.text, /каждый фут перемещения расходует один дополнительный фут/);
 assert.match(squeeze.text, /Пока существо находится в этом пространстве, его броски атаки и спасброски Ловкости идут с помехой.*атаки по нему — с преимуществом/);
 assert.deepEqual(cards.map(card => new URL(card.source.url).hash),
  ["#page=92","#page=92","#page=92"]);
});

test('space and flight references resolve existing movement and spells without changing the game', t => {
 const store = openStore(':memory:');
 t.after(() => store.close());
 store.catalog.installBundled({ version: store.catalog.previewBundled().version });
 store.catalog.importEntries(read('srd51-transport-rules.json'), { apply: true });
 store.catalog.importEntries(read('srd51-combat-order.json'), { apply: true });
 store.catalog.importEntries(read('srd51-turn-rules.json'), { apply: true });
 store.catalog.importEntries(read('srd51-movement-rules.json'), { apply: true });
 store.catalog.importEntries(read('srd51-carrying-and-travel-rules.json'), { apply: true });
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
