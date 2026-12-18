import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';
import { reviewedSupplementalReferences } from '../server/bundled-catalog.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('srd51-damage-and-hits-rules.json');
const cards = validateCatalog(pack);
const get = slug => cards.find(({ id }) => id === 'srd51:2014:mechanic:' + slug);
const query = values => new URLSearchParams(values);

test('damage and hit point references retain damage order and zero-hit boundaries', () => {
 const critical = get('critical-hits');
 assert.match(critical.text, /вдвое больше костей.*дополнительным костям этой атаки/);
 assert.match(critical.text, /1к4 \+ 3.*2к4 \+ 3/);

 const damage = get('damage-resistance-and-vulnerability');
 assert.match(damage.text, /Сопротивление уменьшает урон соответствующего типа вдвое.*Уязвимость удваивает/);
 assert.match(damage.text, /После остальных модификаторов.*сначала сопротивление, затем уязвимость/);
 assert.match(damage.text, /Несколько сопротивлений.*учитываются как одно.*Так же учитываются совпадающие уязвимости/);

 const death = get('instant-death');
 assert.match(death.text, /текущие хиты до 0, сравни оставшийся урон с максимумом хитов/);
 assert.match(death.text, /остаток равен максимуму хитов или больше него/);
 assert.match(death.text, /6 текущих и 12 максимальных.*18 урона.*12 после снижения до 0/);

 const temporary = get('temporary-hit-points');
 assert.match(temporary.text, /поглощают урон первыми.*остаток уменьшает текущие хиты/);
 assert.match(temporary.text, /10 временных хитах и получении 12 можно оставить 10 или взять 12/);
 assert.match(temporary.text, /При 0 обычных хитов.*не стабилизируют и не возвращают сознание/);
 assert.match(temporary.text, /Если источник задаёт длительность.*исчерпания или окончания продолжительного отдыха/);
 assert.deepEqual(cards.map(card => new URL(card.source.url).hash),
  ['#page=96', '#page=97', '#page=98', '#page=98']);
});

test('damage and hit point references preserve existing combat cards and game state', t => {
 const store = openStore(':memory:');
 t.after(() => store.close());
 store.catalog.installBundled({ version: store.catalog.previewBundled().version });
 store.catalog.importEntries(read('srd51-ordinary-weapons.json'), { apply: true });
 const ammoIds = [
  'legacy:2014:mechanic:artificer-tasha-repeating-shot-ammunition',
  'legacy:2014:mechanic:ammunition-one-handed-loading',
 ];
 const ammunition = reviewedSupplementalReferences().filter(({ id }) => ammoIds.includes(id));
 assert.equal(ammunition.length, 2);
 store.catalog.importEntries({ schemaVersion: 1, entries: ammunition }, { apply: true });
 store.catalog.importEntries(read('srd51-ordinary-weapon-rules.json'), { apply: true });
 store.catalog.importEntries(read('srd51-weapon-combat-rules.json'), { apply: true });
 const stableId = 'srd51:2014:mechanic:death-saving-throws';
 const original = store.catalog.lookup(query({ id: stableId })).entry;
 const before = store.read();
 const imported = store.catalog.importEntries(pack, { apply: true });
 assert.equal(imported.added, 2);
 assert.equal(imported.unchanged, 2);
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
 assert.deepEqual(store.catalog.lookup(query({ id: stableId })).entry, original);
 assert.deepEqual(store.read(), before);
});
