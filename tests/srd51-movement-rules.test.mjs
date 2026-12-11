import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('srd51-movement-rules.json');
const cards = validateCatalog(pack);
const get = slug => cards.find(({ id }) => id === 'srd51:2014:mechanic:' + slug);
const query = values => new URLSearchParams(values);

test('movement rules preserve split movement, shared distances, prone costs and occupied spaces', () => {
 const split = get('breaking-up-your-move');
 assert.match(split.text, /часть скорости до действия, а остаток после него/);
 assert.match(split.text, /одно действие включает несколько атак оружием.*перемещаться между этими атаками/);

 const different = get('using-different-speeds');
 assert.match(different.text, /вычти из новой скорости всё расстояние/);
 assert.match(different.text, /остаток показывает.*равен 0 или меньше/si);
 assert.match(different.text, /ходьбы 30 и полёта 60.*пролететь 20, пройти 10 и пролететь ещё 30/);

 const prone = get('prone-movement');
 assert.match(prone.text, /без расхода перемещения.*половину скорости/);
 assert.match(prone.text, /скорость равна 0 или оставшегося перемещения недостаточно/);
 assert.match(prone.text, /один дополнительный фут.*один фут ползком обходится в три фута/);

 const occupied = get('moving-around-other-creatures');
 assert.match(occupied.text, /пространство невраждебного существа можно пройти/);
 assert.match(occupied.text, /враждебного существа.*две или больше категории размера крупнее либо мельче/);
 assert.match(occupied.text, /труднопроходимой местностью.*Добровольно закончить перемещение в чужом пространстве нельзя/);
 assert.deepEqual(cards.map(card => new URL(card.source.url).hash),
  ["#page=91","#page=91","#page=91","#page=92"]);
});

test('movement references connect to the turn and existing conditions without changing the game', t => {
 const store = openStore(':memory:');
 t.after(() => store.close());
 store.catalog.installBundled({ version: store.catalog.previewBundled().version });
 store.catalog.importEntries(read('srd51-combat-order.json'), { apply: true });
 store.catalog.importEntries(read('srd51-turn-rules.json'), { apply: true });
 const before = store.read();
 assert.equal(store.catalog.importEntries(pack, { apply: true }).added, 4);
 assert.equal(store.catalog.importEntries(pack, { apply: true }).unchanged, 4);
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
