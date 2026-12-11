import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';
import { reviewedSupplementalReferences } from '../server/bundled-catalog.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('srd51-damage-healing.json');
const cards = validateCatalog(pack);
const get = slug => cards.find(({ id }) => id === 'srd51:2014:mechanic:' + slug);
const query = values => new URLSearchParams(values);

test('damage and healing rules preserve shared rolls, named types, healing cap and GM exceptions', () => {
 const rolls = get('damage-rolls');
 assert.match(rolls.text, /уменьшить урон до 0.*Отрицательного урона не бывает/);
 assert.match(rolls.text, /к урону обычно прибавляют тот же модификатор характеристики/);
 assert.match(rolls.text, /одновременно наносит урон нескольким целям, урон бросают один раз/);

 const types = get('damage-types');
 for (const label of ['Дробящий','Колющий','Рубящий','Кислота','Холод','Огонь','Силовое поле',
  'Электричество','Некротический','Яд','Психический','Излучение','Звук (гром)']) {
  assert.ok(types.text.includes(label + ' — '), label);
 }

 const healing = get('healing');
 assert.match(healing.text, /14 текущих хитах и максимуме 20 лечение на 8 восстанавливает 6 хитов/);
 assert.match(healing.text, /Погибшее существо снова может восстанавливать хиты после возвращения к жизни/);

 const death = get('monsters-and-death');
 assert.match(death.text, /0 хитов, мастер обычно считает его погибшим сразу/);
 assert.match(death.text, /мастер может использовать тот же порядок.*потерю сознания и спасброски от смерти/);
 assert.deepEqual(cards.map(card => new URL(card.source.url).hash),
  ["#page=96","#page=97","#page=97","#page=98"]);
});

test('damage and healing references are searchable, connect to existing rules and preserve the game', t => {
 const store = openStore(':memory:');
 t.after(() => store.close());
 store.catalog.installBundled({ version: store.catalog.previewBundled().version });
 store.catalog.importEntries(read('srd51-ordinary-weapons.json'), { apply: true });
 const support = new Set([
  'legacy:2014:mechanic:artificer-tasha-repeating-shot-ammunition',
  'legacy:2014:mechanic:ammunition-one-handed-loading',
 ]);
 store.catalog.importEntries({ schemaVersion: 1,
  entries: reviewedSupplementalReferences().filter(({ id }) => support.has(id)) }, { apply: true });
 store.catalog.importEntries(read('srd51-ordinary-weapon-rules.json'), { apply: true });
 store.catalog.importEntries(read('srd51-weapon-combat-rules.json'), { apply: true });
 store.catalog.importEntries(read('srd51-damage-and-hits-rules.json'), { apply: true });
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
