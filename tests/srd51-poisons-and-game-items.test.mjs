import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { bundledCatalog, reviewedSupplementalReferences } from '../server/bundled-catalog.mjs';
import { openStore } from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('srd51-poisons-and-game-items.json');
const cards = validateCatalog(pack);
const get = slug => cards.find(({ id }) => id === 'srd51:2014:mechanic:' + slug);
const query = values => new URLSearchParams(values);

test('SRD 5.1 poison references preserve dose prices, distinct endings and in-game conditions', () => {
 assert.equal(cards.length, 15);
 const rule = get('poisons');
 assert.match(rule.text, /в кубе со стороной 5 футов.*облако сразу рассеивается/);
 const items = cards.filter(({ kind }) => kind === 'item');
 assert.deepEqual(rule.links.filter(id => id.includes(':item:') && !id.endsWith(':basic-poison-vial')), items.map(({ id }) => id).sort());
 assert.deepEqual(items.map(({ item }) => item.ordinaryGear.priceCp), [15000, 50000, 20000, 20000, 30000, 25000, 150000, 40000, 25000, 200000, 20000, 60000, 15000, 120000]);
 for (const { item, text, links } of items) {
  assert.equal(item.type, 'gear');
  assert.equal(item.attunement, false);
  assert.equal(item.ordinaryGear.weightLb, null);
  assert.doesNotMatch(JSON.stringify(item), /rarity|healing|charges/);
  assert.match(text, /Цена за одну дозу/);
  assert.ok(links.includes(rule.id));
 }
 const poison = slug => items.find(({ id }) => id === 'srd51:2014:item:' + slug);
 assert.match(poison('drow-poison').text, /провале на 5.*тратит действие/);
 assert.doesNotMatch(poison('oil-of-taggit').text, /тратит действие/);
 assert.match(poison('burnt-othur-fumes').text, /Независимо от первого результата.*в начале каждого.*трёх успешных/);
 assert.match(poison('pale-tincture').text, /каждые 24 часа.*семи успехов/);
 assert.match(poison('midnight-tears').text, /До полуночи эффекта нет.*31 \(9к6\)/);
 assert.ok(poison('truth-serum').links.includes('srd51:2014:spell:zone-of-truth'));
 assert.deepEqual(cards.map(card => new URL(card.source.url).hash),
  ["#page=204","#page=204","#page=204","#page=204","#page=204","#page=204","#page=204","#page=204","#page=204","#page=205","#page=205","#page=205","#page=205","#page=205","#page=205"]);
});

test('Reviewed SRD 5.1 poisons are searchable items with resolvable in-app rules and safe repeat imports', t => {
 const store = openStore(':memory:');
 t.after(() => store.close());
 const { bundle, version } = bundledCatalog();
 store.catalog.installBundled({ version });
 const installed = new Set([...bundle.entries, ...cards].map(({ id }) => id));
 const supplemental = new Map(reviewedSupplementalReferences().map(entry => [entry.id, entry]));
 const dependencies = [];
 const pending = cards.flatMap(({ links }) => links);
 while (pending.length) {
  const id = pending.pop();
  if (installed.has(id)) continue;
  const entry = supplemental.get(id);
  assert.ok(entry, 'No reviewed dependency '+id);
  installed.add(id);
  dependencies.push(entry);
  pending.push(...entry.links);
 }
 store.catalog.importEntries({ schemaVersion: 1, entries: dependencies }, { apply: true });

 const before = store.read();
 assert.equal(store.catalog.importEntries(pack, { apply: true }).added, 15);
 assert.equal(store.catalog.importEntries(pack, { apply: true }).unchanged, 15);
 for (const card of cards) {
  assert.ok(isReviewedCatalogEntry(card));
  for (const q of Object.values(card.name)) {
   const matches = store.catalog.search(query({ kind: card.kind, q })).entries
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
