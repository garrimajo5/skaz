import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bundledCatalog, reviewedSupplementalReferences } from '../server/bundled-catalog.mjs';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('srd51-sorcerer-draconic-bloodline.json');
const cards = validateCatalog(pack);
const root = 'srd51:2014:mechanic:sorcerer-';
const get = id => cards.find(card => card.id === root + id);
const text = id => get(id).text;
const query = values => new URLSearchParams(values);

test('the 2014 Draconic Bloodline reference preserves the ten ancestry choices and class features', () => {
 assert.equal(cards.length, 6);
 const ancestry = text('dragon-ancestor').split('\n').filter(line => line.includes(' / '));
 assert.deepEqual(ancestry, [
  'Чёрный / кислота','Синий / электричество','Латунный / огонь','Бронзовый / электричество',
  'Медный / кислота','Золотой / огонь','Зелёный / яд','Красный / огонь','Серебряный / холод','Белый / холод',
 ]);
 assert.match(text('dragon-ancestor'), /при проверке Харизмы.*взаимодействии с драконами.*если он применяется/i);
 const parent = get('draconic-bloodline');
 for (const id of ['dragon-ancestor','draconic-resilience','elemental-affinity','dragon-wings','draconic-presence']) {
  assert.ok(parent.links.includes(get(id).id));
  assert.ok(get(id).links.includes(parent.id));
 }
});

test('the Draconic Bloodline reference preserves armor, action, damage and aura boundaries', () => {
 assert.match(text('draconic-resilience'), /На 1-м уровне чародея.*Каждый последующий уровень чародея.*без доспеха.*13 \+ модификатор Ловкости/);
 assert.match(text('elemental-affinity'), /модификатор Харизмы к одному броску.*1 единицу чародейства.*1 час/);
 assert.match(text('dragon-wings'), /бонусным действием на своём ходу.*текущей скорости.*уберёшь их бонусным действием/);
 assert.match(text('dragon-wings'), /только если он сделан с учётом крыльев/);
 assert.match(text('draconic-presence'), /действием потратить 5 единиц.*60 футов.*1 минуты.*потеряешь концентрацию/);
 assert.match(text('draconic-presence'), /Враждебное существо, начинающее свой ход.*Мудрости.*очаровано.*испугано.*24 часа/);
});

test('Reviewed Draconic Bloodline open their related entries without changing a game', t => {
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
  assert.ok(entry, 'No reviewed dependency '+id);
  supplied.add(id);
  dependencies.push(entry);
  pending.push(...entry.links);
 }
 store.catalog.importEntries({ schemaVersion: 1, entries: dependencies }, { apply: true });
 const before = store.read();
 assert.equal(store.catalog.importEntries(pack, { apply: true }).added, 6);
 assert.equal(store.catalog.importEntries(pack, { apply: true }).unchanged, 6);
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
