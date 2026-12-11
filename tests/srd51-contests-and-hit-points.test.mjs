import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';
import { reviewedSupplementalReferences } from '../server/bundled-catalog.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('srd51-contests-and-hit-points.json');
const cards = validateCatalog(pack);
const get = slug => cards.find(({ id }) => id === 'srd51:2014:mechanic:' + slug);
const query = values => new URLSearchParams(values);

test('contests compare checks and hit points retain their zero and maximum boundaries', () => {
 const contests = get('contests');
 assert.match(contests.text, /Каждый делает подходящую проверку характеристики со своими бонусами и штрафами/);
 assert.match(contests.text, /Сравнивают результаты двух проверок между собой/);
 assert.match(contests.text, /участник с более высоким результатом/);
 assert.match(contests.text, /При равных результатах положение остаётся таким, каким было/);

 const hitPoints = get('hit-points');
 assert.match(hitPoints.text, /между 0 и максимумом хитов/);
 assert.match(hitPoints.text, /само по себе снижение хитов не ограничивает возможности существа.*выше 0/i);
 assert.match(hitPoints.text, /временные хиты, урон сначала поглощается ими/);
 assert.deepEqual(cards.map(card => new URL(card.source.url).hash),
  ["#page=96","#page=96"]);
});

test('contests and hit points resolve related combat rules without changing the game', t => {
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
 store.catalog.importEntries(read('srd51-damage-healing.json'), { apply: true });
 const before = store.read();
 assert.equal(store.catalog.importEntries(pack, { apply: true }).added, 2);
 assert.equal(store.catalog.importEntries(pack, { apply: true }).unchanged, 2);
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
