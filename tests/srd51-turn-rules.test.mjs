import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('srd51-turn-rules.json');
const cards = validateCatalog(pack);
const get = slug => cards.find(({ id }) => id === 'srd51:2014:mechanic:' + slug);
const query = values => new URLSearchParams(values);

test('turn rules preserve the action options, bonus limit and object interaction conditions', () => {
 const turn = get('your-turn');
 assert.match(turn.text, /до своей скорости и совершить одно действие/);
 assert.match(turn.text, /часть перемещения до действия, а остаток после.*Любую часть хода можно пропустить/);

 const bonus = get('bonus-actions');
 assert.match(bonus.text, /правило прямо позволяет сделать что-то бонусным действием/);
 assert.match(bonus.text, /только одно бонусное действие/);
 assert.match(bonus.text, /если правило не задаёт точное время/);
 assert.match(bonus.text, /лишён возможности совершать действия, бонусные действия тоже недоступны/);

 const objects = get('interacting-with-objects');
 assert.match(objects.text, /короткими фразами или жестами/);
 assert.match(objects.text, /Во время движения или действия.*с одним предметом или частью окружения/);
 assert.match(objects.text, /со вторым предметом в тот же ход нужно действие «Использование предмета»/);
 assert.match(objects.text, /Если описание предмета требует действия.*Мастер может потребовать действие/);
 assert.ok(objects.mechanic.effects.includes('Для второго предмета нужно действие. При сложном применении действие может потребовать мастер.'));
 assert.deepEqual(cards.map(card => new URL(card.source.url).hash),
  ["#page=90","#page=90","#page=91"]);
});

test('turn rules resolve their own and existing combat references without changing the game', t => {
 const store = openStore(':memory:');
 t.after(() => store.close());
 store.catalog.installBundled({ version: store.catalog.previewBundled().version });
 store.catalog.importEntries(read('srd51-combat-order.json'), { apply: true });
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
