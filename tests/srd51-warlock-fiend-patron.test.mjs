import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bundledCatalog, reviewedSupplementalReferences } from '../server/bundled-catalog.mjs';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('srd51-warlock-fiend-patron.json');
const cards = validateCatalog(pack);
const get = slug => cards.find(({ id }) => id === 'srd51:2014:mechanic:warlock-' + slug);
const text = slug => get(slug).text;
const query = values => new URLSearchParams(values);

test('SRD 5.1 Fiend patron references keep expanded options separate from learned spells', () => {
 assert.equal(cards.length, 6);
 const patron = get('fiend-patron');
 for (const id of ['fiend-expanded-spells','dark-ones-blessing','dark-ones-own-luck','fiendish-resilience','hurl-through-hell']) {
  assert.ok(patron.links.includes(get(id).id));
  assert.ok(get(id).links.includes(patron.id));
 }
 const expanded = get('fiend-expanded-spells');
 const spell = slug => 'srd51:2014:spell:' + slug;
 assert.deepEqual(expanded.links.filter(id => id.includes(':spell:')), [
  'blindness-deafness','burning-hands','command','fire-shield','fireball','flame-strike','hallow','scorching-ray','stinking-cloud','wall-of-fire'
 ].map(spell).sort());
 assert.match(expanded.text, /не становятся известными автоматически/);
 assert.equal(expanded.text.split('\n').filter(line => /^[1-5]-й круг/.test(line)).length, 5);
 assert.match(expanded.text, /5-й круг.*Святилище \(Hallow\)/);
});

test('Fiend references preserve the trigger, timing, damage exceptions and rest scope', () => {
 assert.match(text('dark-ones-blessing'), /снижаешь хиты враждебного существа до 0.*временные хиты/);
 assert.match(text('dark-ones-blessing'), /Харизмы \+ уровню колдуна, минимум 1/);
 assert.match(text('dark-ones-own-luck'), /к10 к своей проверке характеристики или спасброску.*после того, как увидишь исходный бросок.*последствия ещё не наступили/);
 assert.match(text('dark-ones-own-luck'), /короткого или продолжительного отдыха/);
 assert.match(text('fiendish-resilience'), /типу до тех пор, пока не выберешь другой.*магического или посеребрённого оружия/);
 assert.match(text('hurl-through-hell'), /В конце твоего следующего хода.*в ближайшее свободное место/);
 assert.match(text('hurl-through-hell'), /10к10 психического урона, если оно не исчадие.*продолжительный отдых/);
});

test('Reviewed Fiend patron references open their related entries without changing a game', t => {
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
