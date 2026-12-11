import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';
import { reviewedSupplementalReferences } from '../server/bundled-catalog.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('srd51-passive-and-group-checks.json');
const cards = validateCatalog(pack);
const get = slug => cards.find(({ id }) => id === 'srd51:2014:mechanic:' + slug);
const query = values => new URLSearchParams(values);

test('passive checks, help, group success and saves preserve their separate rules', () => {
 assert.match(get('passive-checks').text, /не требует броска/);
 assert.match(get('passive-checks').text, /10 плюс все модификаторы.*\+5, помеха — −5/s);
 assert.match(get('passive-checks').text, /равна 14.*равна 19.*— 9/s);
 assert.match(get('working-together').text, /наибольшим подходящим модификатором.*с преимуществом.*«Помощь»/s);
 assert.match(get('working-together').text, /мог бы взяться за задачу сам.*действительно упрощать/s);
 assert.match(get('group-checks').text, /Каждый участник.*хотя бы половина.*пяти нужно не менее трёх/s);
 assert.match(get('saving-throws').text, /к20.*При владении.*сложность спасброска.*задаёт вызвавший его эффект/is);
 assert.deepEqual(cards.map(card => new URL(card.source.url).hash),
  ["#page=78","#page=79","#page=79","#page=83"]);
});

test('passive and group checks and saving throws are readable with exact internal links', t => {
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
 store.catalog.importEntries(read('srd51-attack-rules.json'), { apply: true });
 store.catalog.importEntries(read('srd51-combat-action-choices.json'), { apply: true });
 store.catalog.importEntries(read('srd51-contests-and-hit-points.json'), { apply: true });
 store.catalog.importEntries(read('srd51-ability-rolls.json'), { apply: true });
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
