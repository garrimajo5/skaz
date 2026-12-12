import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bundledCatalog, reviewedSupplementalReferences } from '../server/bundled-catalog.mjs';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('legacy-2014-tasha-artificer-low-level-infusions.json');
const cards = validateCatalog(pack);
const root = 'legacy:2014:mechanic:artificer-tasha-';
const get = id => cards.find(card => card.id === root + id);
const text = id => get(id).text;
const query = values => new URLSearchParams(values);



test('The three Enhanced infusions have distinct item eligibility and the same Artificer level threshold', () => {
 assert.match(text('enhanced-defense'),/доспеху или щиту.*\+1 к КД.*носит доспех или держит щит/);
 assert.match(text('enhanced-arcane-focus'),/жезл, посох или палочка.*требует настройки.*\+1 к броскам атаки заклинаниями.*игнорирует укрытие наполовину/);
 assert.match(text('enhanced-weapon'),/простое или воинское оружие.*\+1 к броскам атаки и урона этим оружием/);
 for(const id of ['enhanced-defense','enhanced-arcane-focus','enhanced-weapon']){
  assert.match(text(id),/достижения изобретателем 10-го уровня класса.*\+2/);
 }
});

test('Returning Weapon and Mind Sharpener preserve use, timing and charge boundaries', () => {
 assert.match(text('returning-weapon'),/простое или воинское оружие со свойством «метательное».*\+1 к броскам атаки и урона.*возвращается в руку.*дальнобойной атаки, в том числе при промахе/);
 assert.match(text('mind-sharpener'),/доспех или ряса.*четыре заряда.*провалил спасбросок Телосложения для поддержания концентрации на заклинании.*реакцией потратить один заряд.*успеха.*На рассвете.*1к4 потраченных зарядов/);
 for(const card of cards){
  assert.match(card.text,/Со 2-го уровня изобретателя/);
  assert.ok(card.links.includes(root+'known-and-active-infusions'));
 }
});
test('all five reviewed low-level Tasha infusions open by name and ID while preserving the game', t => {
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
  assert.ok(entry, 'No reviewed dependency ' + id);
  supplied.add(id);
  dependencies.push(entry);
  pending.push(...entry.links);
 }
 const before = store.read();
 assert.equal(store.catalog.importEntries({schemaVersion: 1, entries:[...dependencies,...cards]}, { apply: true }).added, dependencies.length + 5);
 assert.equal(store.catalog.importEntries(pack, { apply: true }).unchanged, 5);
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
