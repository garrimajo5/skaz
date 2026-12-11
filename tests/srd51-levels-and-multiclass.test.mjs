import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bundledCatalog, reviewedSupplementalReferences } from '../server/bundled-catalog.mjs';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { classProgression } from '../server/class-progression.mjs';
import { openStore } from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('srd51-levels-and-multiclass.json');
const cards = validateCatalog(pack);
const get = slug => cards.find(({ id }) => id === 'srd51:2014:mechanic:' + slug);
const tableRows = text => text.split('\n').filter(line => /^\d+ \/ /.test(line));
const query = values => new URLSearchParams(values);

test('SRD 5.1 advancement and multiclass references distinguish character level, class level and caster level', () => {
 assert.equal(cards.length, 7);
 const advancement = tableRows(get('character-advancement').text);
 assert.equal(advancement.length, 20);
 assert.deepEqual(advancement.map((line, index) => {
  const [level, xp, proficiency] = line.split(' / ').map(Number);
  assert.equal(level, index + 1);
  assert.equal(proficiency, classProgression('wizard', level).progression.proficiency);
  return xp;
 }), [0, 300, 900, 2700, 6500, 14000, 23000, 34000, 48000, 64000, 85000, 100000, 120000, 140000, 165000, 195000, 225000, 265000, 305000, 355000]);
 const slots = tableRows(get('multiclass-spell-slot-table').text).map(line => {
  const [effectiveCasterLevel, ...spellSlots] = line.split(' / ').map(cell => cell === '—' ? 0 : Number(cell));
  return { effectiveCasterLevel, spellSlots };
 });
 assert.deepEqual(slots, read('wizard-multiclass-2014.json').slotTableWitness.rows);
 assert.match(get('multiclass-prerequisites').text, /Воин — Сила 13 или Ловкость 13/);
 assert.match(get('multiclass-prerequisites').text, /Паладин — Сила 13 и Харизма 13/);
 assert.match(get('multiclass-proficiencies').text, /класса, отличного от начального класса персонажа.*вступает в кампанию уже с уровнями нескольких классов/);
 assert.match(get('multiclass-proficiencies').text, /Чародей — дополнительных владений нет/);
 assert.match(get('multiclassing').text, /пять к10 и пять к8/);
 assert.match(get('multiclass-spellcasting').text, /заклинателя 5 и ячейки 4\/3\/2.+не выше 2-го круга/);
 assert.match(get('multiclass-spellcasting').text, /Два набора ячеек считаются и восстанавливаются по своим правилам/);
});

test('Reviewed advancement and multiclass references resolve in-app without modifying a game', t => {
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
 assert.equal(store.catalog.importEntries(pack, { apply: true }).added, 7);
 assert.equal(store.catalog.importEntries(pack, { apply: true }).unchanged, 7);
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
