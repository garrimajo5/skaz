import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bundledCatalog, reviewedSupplementalReferences } from '../server/bundled-catalog.mjs';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('srd51-races-and-subraces.json');
const cards = validateCatalog(pack);
const get = slug => cards.find(({ id }) => id === 'srd51:2014:mechanic:' + slug);
const traits = name => get(name + '-racial-traits');
const query = values => new URLSearchParams(values);

test('SRD 5.1 racial references preserve the nine base entries and four additive subraces', () => {
 assert.deepEqual(cards.map(({ name, source }) => [name.en, new URL(source.url).hash]), [
  ['Racial Traits', '#page=3'], ['Dwarf', '#page=3'], ['Hill Dwarf', '#page=4'], ['Elf', '#page=4'],
  ['High Elf', '#page=4'], ['Halfling', '#page=4'], ['Lightfoot Halfling', '#page=5'], ['Human', '#page=5'],
  ['Dragonborn', '#page=5'], ['Gnome', '#page=6'], ['Rock Gnome', '#page=6'], ['Half-Elf', '#page=6'],
  ['Half-Orc', '#page=7'], ['Tiefling', '#page=7'],
 ]);
 const overview = get('racial-traits');
 for (const name of ['dwarf','elf','halfling','human','dragonborn','gnome','half-elf','half-orc','tiefling']) {
  assert.ok(overview.links.includes(traits(name).id));
  assert.ok(traits(name).links.includes(overview.id));
 }
 for (const [race, subrace] of [['dwarf','hill-dwarf'], ['elf','high-elf'], ['halfling','lightfoot-halfling'], ['gnome','rock-gnome']]) {
  assert.ok(traits(race).links.includes(traits(subrace).id));
  assert.ok(traits(subrace).links.includes(traits(race).id));
 }
 assert.match(traits('dwarf').text, /25 футов.*Ношение тяжёлого доспеха не уменьшает/);
 assert.match(traits('halfling').text, /выпадает 1 при броске атаки, проверке характеристики или спасброске.*новый результат/);
 assert.match(traits('rock-gnome').text, /1 час и материалы на 10 зм.*КД 5 и 1 хитом.*24 часа.*до трёх работающих устройств/);
 assert.match(traits('half-orc').text, /до 0 и ты не погибаешь сразу.*с 1 хитом/);
});

test('2014 racial breath and spell references preserve source conditions and separate recoveries', () => {
 const breath = traits('dragonborn').text;
 const rows = breath.split('\n').filter(line => /^(Чёрный|Синий|Латунный|Бронзовый|Медный|Золотой|Зелёный|Красный|Серебряный|Белый) \//.test(line));
 assert.equal(rows.length, 10);
 assert.deepEqual(rows.map(line => line.split(' / ').slice(1)), [
  ['кислота', 'линия 5 × 30 футов', 'Ловкость'], ['электричество', 'линия 5 × 30 футов', 'Ловкость'],
  ['огонь', 'линия 5 × 30 футов', 'Ловкость'], ['электричество', 'линия 5 × 30 футов', 'Ловкость'],
  ['кислота', 'линия 5 × 30 футов', 'Ловкость'], ['огонь', 'конус 15 футов', 'Ловкость'],
  ['яд', 'конус 15 футов', 'Телосложение'], ['огонь', 'конус 15 футов', 'Ловкость'],
  ['холод', 'конус 15 футов', 'Телосложение'], ['холод', 'конус 15 футов', 'Телосложение'],
 ]);
 assert.match(breath, /8 \+ модификатор твоего Телосложения \+ бонус мастерства/);
 assert.match(breath, /2к6.+половину.+3к6 на 6-м уровне, 4к6 на 11-м и 5к6 на 16-м.+короткого или продолжительного отдыха/);
 assert.match(traits('high-elf').text, /заговор из списка волшебника.*Интеллект/);
 const tiefling = traits('tiefling');
 assert.match(tiefling.text, /3-го уровня.*Адское возмездие.*2-го круга.*5-го уровня.*Тьму.*Каждое из этих двух применений.*продолжительного отдыха/);
 for (const spell of ['thaumaturgy','hellish-rebuke','darkness']) assert.ok(tiefling.links.includes('srd51:2014:spell:' + spell));
});

test('Reviewed racial references join the common catalog without changing a game', t => {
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
