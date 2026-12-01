import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {openStore} from '../server/store.mjs';
import {bundledCatalog} from '../server/bundled-catalog.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file + '.json', import.meta.url), 'utf8'));
const records = [
  {slug: 'well-of-many-worlds', pages: [250], rarity: 'legendary', type: 'wondrous', attunement: false},
  {slug: 'wings-of-flying', pages: [251], rarity: 'rare', type: 'wondrous', attunement: true},
  {slug: 'decanter-of-endless-water', pages: [216], rarity: 'uncommon', type: 'wondrous', attunement: false}
].map(record => {
  const bundle = read('srd51-' + record.slug);
  assert.equal(bundle.entries.length, 1);
  return {...record, bundle, entry: bundle.entries[0]};
});
const [well, wings, decanter] = records.map(record => record.entry);

test('the 2014 well creates a two-way portal chosen by the DM and starts its wait on opening', () => {
  assert.match(well.text, /до размера платка.*круг диаметром 6 футов/u);
  assert.match(well.text, /Действием разверни ткань.*твёрдую поверхность.*двусторонний портал в другой мир или на другой план.*При каждом открытии мастер определяет/u);
  assert.match(well.text, /закрыть портал, действием.*за края и сложи.*После открытия новый портал нельзя открыть 1к8 часов/u);
});

test('the 2014 wings last one hour and their reuse timer starts when they disappear', () => {
  assert.match(wings.text, /требующий настройки.*Надень плащ.*Действием произнеси командное слово.*на твоей спине.*крыльев летучей мыши или птицы/u);
  assert.match(wings.text, /скорость полёта 60 футов в течение 1 часа.*повтори командное слово действием.*После исчезновения крыльев.*1к12 часов/u);
});

test('the 2014 decanter separates all three volumes and the two geyser outcomes', () => {
  assert.match(decanter.text, /Он весит 2 фунта/u);
  assert.match(decanter.text, /Действием вынь пробку и произнеси одно из трёх/u);
  assert.match(decanter.text, /пресную или солёную воду.*в начале твоего следующего хода/u);
  assert.match(decanter.text, /«Струя» даёт 1 галлон.*«Фонтан» даёт 5 галлонов.*«Гейзер» даёт 30 галлонов.*длиной 30 футов и шириной 1 фут/su);
  assert.match(decanter.text, /Держа графин, бонусным действием.*видимое существо в пределах 30 футов.*спасброска Силы СЛ 13.*1к4 дробящего урона и падает ничком/u);
  assert.match(decanter.text, /Вместо существа.*не более 200 фунтов.*никто не носит и не несёт.*опрокидывается или отодвигается.*до 15 футов/u);
});

test('the three sourced items can be imported individually and carried without applying effects', () => {
  const store = openStore(':memory:');
  const restored = openStore(':memory:');
  try {
    const {bundle} = bundledCatalog();
    const ids = new Set(records.map(({entry}) => entry.id));
    store.catalog.importEntries({...bundle, entries: bundle.entries.filter(entry => !ids.has(entry.id))}, {apply: true});
    const before = store.read();
    const preview = store.catalog.previewBundled();
    assert.equal(preview.added, 3);

    for (const {slug, bundle: single, entry, pages, rarity, type, attunement} of records) {
      const coverage = read('srd51-' + slug + '.coverage');
      assert.deepEqual(coverage.entries, [{id: entry.id, nameEn: entry.name.en, pages}]);
      assert.equal(entry.source.url, coverage.sourceUrl + '#page=' + pages[0]);
      assert.equal(entry.source.usage, 'cc-by-4.0');
      assert.equal(entry.ruleset, '5e-2014');
      assert.deepEqual(entry.item, {type, rarity, attunement});
      assert.equal(store.catalog.importEntries(single).added, 1);
      assert.equal(store.catalog.importEntries(single, {apply: true}).added, 1);
      assert.equal(store.catalog.importEntries(single, {apply: true}).unchanged, 1);
      assert.deepEqual(store.catalog.lookup(new URLSearchParams({id: entry.id})).related.map(row => row.id).sort(), entry.links.toSorted());

      for (const q of [entry.name.ru, entry.name.en]) {
        assert.deepEqual(store.catalog.search(new URLSearchParams({kind: 'item', q, rarity})).entries.map(row => row.id), [entry.id]);
      }
      const add = {mutationId: randomUUID(), expectedRevision: store.read().revision,
        characterId: before.context.characterId, catalogId: entry.id, quantity: 1};
      store.addInventory(add);
      assert.equal(store.addInventory(add).replayed, true);
    }
    assert.equal(store.catalog.installBundled({version: preview.version}).added, 0);
    assert.deepEqual(store.read().state, before.state);
    assert.ok(store.inventory().entries.every(row => row.chargeCounts === undefined && row.quantity === 1));

    restored.importActive({mutationId: randomUUID(), expectedRevision: restored.read().revision,
      destination: 'new-campaign', file: store.exportActive(15)});
    assert.deepEqual(restored.inventory().entries, store.inventory().entries);
    assert.deepEqual(restored.read().state, before.state);
  } finally {
    store.close();
    restored.close();
  }
});
