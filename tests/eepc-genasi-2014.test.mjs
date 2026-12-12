import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bundledCatalog } from '../server/bundled-catalog.mjs';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('legacy-2014-eepc-genasi.json');
const [genasi, air, earth, fire, water] = validateCatalog(pack);
const subraces = [air, earth, fire, water];
const spells = card => card.links.filter(id => id.includes(':spell:'));

test('EEPC keeps one family and four additive versions with separate stable spell links', () => {
  assert.deepEqual([genasi, ...subraces].map(({name, source}) => [name.en, new URL(source.url).hash]), [
    ['Genasi', '#page=9'], ['Air Genasi', '#page=9'], ['Earth Genasi', '#page=9'],
    ['Fire Genasi', '#page=10'], ['Water Genasi', '#page=10']
  ]);
  assert.deepEqual(genasi.links.filter(id => id.startsWith('legacy:2014:mechanic:eepc-')), subraces.map(({id}) => id));
  for (const card of [genasi, ...subraces]) {
    assert.ok(isReviewedCatalogEntry(card));
    assert.equal(card.ruleset, '5e-2014');
    assert.equal(card.source.usage, 'original-summary');
    assert.equal(card.source.title, 'Elemental Evil Player’s Companion');
    assert.equal(card.mechanic.category, 'exploration');
  }
  for (const card of subraces) assert.ok(card.links.includes(genasi.id));
  assert.deepEqual(spells(air), ['srd51:2014:spell:levitate']);
  assert.deepEqual(spells(earth), ['srd51:2014:spell:pass-without-trace']);
  assert.deepEqual(spells(fire), ['srd51:2014:spell:burning-hands','srd51:2014:spell:produce-flame']);
  assert.deepEqual(spells(water), ['eepc:2014:spell:shape-water','srd51:2014:spell:create-or-destroy-water']);
});

test('racial spell exceptions remain scoped to the 2014 traits', () => {
  assert.match(genasi.text, /Телосложение \+2.*Выбери одну подрасу/);
  assert.match(genasi.text, /Средний.*30 футов.*120 лет/);
  assert.match(genasi.text, /Общий и Первичный/);
  assert.match(air.text, /задерживать дыхание сколько угодно.*Недееспособность/);
  assert.match(earth.text, /труднопроходимой местности из земли или камня без дополнительного расхода/);
  for (const card of [air, earth]) {
    assert.match(card.text, /один раз.*без материальных компонентов.*продолжительного отдыха.*Телосложение/);
  }
  assert.match(fire.text, /60 футов.*оттенки красного.*сопротивление урону огнём/);
  assert.match(fire.text, /«Сотворение пламени».*С 3-го уровня.*один раз.*«Огненные ладони».*1-го круга/);
  assert.match(water.text, /сопротивление урону кислотой.*дышать воздухом и водой.*плавания 30 футов/);
  assert.match(water.text, /«Формование воды».*С 3-го уровня.*один раз.*«Сотворение или уничтожение воды».*2-го круга/);
  for (const card of [fire, water]) {
    assert.match(card.text, /продолжительного отдыха.*Характеристика обоих заклинаний — Телосложение/);
    assert.doesNotMatch(card.text, /без материальных компонентов/);
  }
});

test('catalog installation and six spell links retain the existing profiles and generic spell circles', t => {
  const store = openStore(':memory:');
  t.after(() => store.close());
  store.catalog.installBundled({ version: bundledCatalog().version });
  const shapeWater = read('eepc-2014-spell-summaries.json').entries.find(({id}) => id === 'eepc:2014:spell:shape-water');
  store.catalog.importEntries({ schemaVersion: 1, entries: [shapeWater] }, { apply: true });
  const before = store.read();
  const installed = store.catalog.importEntries(pack, { apply: true, withBundledLinks: true });
  assert.equal(installed.added - installed.bundledLinks.length, 5);
  assert.equal(store.catalog.importEntries(pack, { apply: true }).unchanged, 5);
  const lookup = id => store.catalog.lookup(new URLSearchParams({ id }));
  for (const card of [genasi, ...subraces]) {
    for (const q of Object.values(card.name)) {
      const result = store.catalog.search(new URLSearchParams({kind:'mechanic',mechanicCategory:'exploration', q}));
      assert.deepEqual(result.entries.find(({id}) => id === card.id), card);
    }
    const { entry, related } = lookup(card.id);
    assert.deepEqual(entry, card);
    assert.deepEqual(related.map(({id}) => id), card.links);
  }
  assert.equal(lookup('srd51:2014:spell:create-or-destroy-water').entry.spell.level, 1);
  assert.equal(lookup('srd51:2014:spell:burning-hands').entry.spell.level, 1);
  assert.deepEqual(store.read(), before);
  assert.deepEqual(store.history(), []);
});
