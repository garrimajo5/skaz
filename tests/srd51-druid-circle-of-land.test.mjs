import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bundledCatalog, reviewedSupplementalReferences } from '../server/bundled-catalog.mjs';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('srd51-druid-circle-of-land.json');
const cards = validateCatalog(pack);
const root = 'srd51:2014:mechanic:druid-land-';
const get = id => cards.find(card => card.id === root + id);
const text = id => get(id).text;
const query = values => new URLSearchParams(values);

const land = read('srd51-subclass-reference.json').subclasses.find(({ id }) => id === 'druid-land');
const areaIds = ['arctic','coast','desert','forest','grassland','mountain','swamp'];

test('the 2014 Land circle preserves seven terrains and all 56 spell assignments', () => {
 const all = new Map([...bundledCatalog().bundle.entries,...reviewedSupplementalReferences()].map(entry => [entry.id, entry]));
 assert.equal(land.spellTables.length, 7);
 assert.deepEqual(areaIds.map(id => get(id).name.ru.split(' · ')[1]), land.spellTables.map(table => table.name));
 for (let index = 0; index < areaIds.length; index += 1) {
  const territory = get(areaIds[index]);
  const { rows, mode, levelKind } = land.spellTables[index];
  assert.equal(mode, 'always-prepared');
  assert.equal(levelKind, 'class');
  assert.deepEqual(rows.map(({ level }) => level), [3,5,7,9]);
  assert.deepEqual(
   territory.links.filter(id => id.startsWith('srd51:2014:spell:')),
   rows.flatMap(row => row.spellIds).sort(),
  );
  assert.deepEqual(territory.text.split('\n').filter(line => /^\d+ \/ /.test(line)), rows.map(({ level, spellIds }) => {
   assert.equal(spellIds.length, 2);
   return [level,...spellIds.map(id => all.get(id).name.ru)].join(' / ');
  }));
  assert.ok(get('circle-spells').links.includes(territory.id));
 }
 assert.match(text('circle-spells'), /всегда подготовлены и не входят в обычный предел подготовки.*вне общего списка друида считается.*заклинанием друида/);
});

test('the Land circle abilities retain their combat, spell and still-existing recovery rules', () => {
 assert.equal(get('circle').name.ru, land.name);
 for (const id of ['lands-stride','natures-ward','natures-sanctuary']) {
  const card = get(id);
  const known = land.features.find(({ key }) => key === card.name.en);
  assert.equal(card.name.ru, known.name);
  assert.match(card.text, new RegExp('^С ' + known.level + '-го уровня'));
 }
 assert.match(text('bonus-cantrip'), /На 2-м уровне.*один дополнительный заговор из списка друида/);
 assert.ok(get('circle').links.includes('legacy:2014:mechanic:druid-natural-recovery'));
 assert.match(text('lands-stride'), /немагическая труднопроходимая местность.*не требует.*Немагические растения не замедляют.*преимущество.*растений, магически созданных или изменённых/);
 assert.match(text('natures-ward'), /элементали и феи не могут очаровать или испугать.*иммунитет к яду и болезням/);
 assert.match(text('natures-sanctuary'), /существо типа «Зверь» или «Растение».*спасбросок Мудрости против СЛ.*При провале.*другую цель.*промахивается.*При успехе.*24 часа.*до атаки/);
 assert.match(text('sacred-plants-and-wood'), /делают друидические фокусировки, например жезл из тиса.*Веточка омелы тоже может служить фокусировкой/);
 assert.match(text('sacred-plants-and-wood'), /ольха, ясень, берёза, бузина, орешник, падуб, можжевельник, омела, дуб, рябина, ива и тис/);
});

test('all reviewed Land circle references open by name and ID while preserving the game', t => {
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
 store.catalog.importEntries({ schemaVersion: 1, entries: dependencies }, { apply: true });
 const before = store.read();
 assert.equal(store.catalog.importEntries(pack, { apply: true }).added, 14);
 assert.equal(store.catalog.importEntries(pack, { apply: true }).unchanged, 14);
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
