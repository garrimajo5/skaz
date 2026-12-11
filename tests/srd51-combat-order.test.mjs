import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('srd51-combat-order.json');
const cards = validateCatalog(pack);
const get = slug => cards.find(({ id }) => id === 'srd51:2014:mechanic:' + slug);
const query = values => new URLSearchParams(values);

test('combat order preserves the start sequence, individual surprise and initiative ties', () => {
 const order = get('order-of-combat');
 assert.match(order.text, /мастер определяет, кого застали врасплох, и уточняет положение участников\. Затем участники бросают инициативу/);
 assert.match(order.text, /около 6 секунд.*Каждый участник совершает один ход/);
 assert.match(order.text, /После последнего хода начинается следующий раунд, если бой продолжается/);

 const surprise = get('surprise');
 assert.match(surprise.text, /проверки Ловкости \(Скрытность\) с пассивным Восприятием каждого существа/);
 assert.match(surprise.text, /Инициативу бросают в обычном порядке/);
 assert.match(surprise.text, /первый ход не может двигаться, совершать действие или бонусное действие/);
 assert.match(surprise.text, /Реакции становятся доступны после окончания этого хода/);

 const initiative = get('initiative');
 assert.match(initiative.text, /каждый участник совершает проверку Ловкости/);
 assert.match(initiative.text, /группы одинаковых существ мастер делает один бросок, и они действуют одновременно/);
 assert.match(initiative.text, /от большего результата к меньшему.*сохраняется в следующих раундах/);
 assert.match(initiative.text, /порядок между персонажами игроков выбирают игроки, между существами мастера — мастер/);
 assert.match(initiative.text, /между персонажем игрока и чудовищем порядок может выбрать мастер/);
 assert.match(initiative.text, /участники с равными результатами бросают к20/);
 assert.deepEqual(cards.map(card => new URL(card.source.url).hash),
  ["#page=90","#page=90","#page=90"]);
});

test('combat order references are unique, open related entries and preserve game state', t => {
 const store = openStore(':memory:');
 t.after(() => store.close());
 store.catalog.installBundled({ version: store.catalog.previewBundled().version });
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
