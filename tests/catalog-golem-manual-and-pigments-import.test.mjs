import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {openStore} from '../server/store.mjs';
import {bundledCatalog} from '../server/bundled-catalog.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file + '.json', import.meta.url), 'utf8'));
const records = [
  ['manual-of-golems', [229, 230]],
  ['marvelous-pigments', [230]]
].map(([slug, pages]) => {
  const bundle = read('srd51-' + slug);
  return {slug, pages, bundle, entry: bundle.entries[0]};
});
const [manual, pigments] = records.map(({entry}) => entry);
const command = (store, fields) => ({
  mutationId: randomUUID(), expectedRevision: store.read().revision, ...fields
});

test('2014 golem manual and pigments preserve their tables, units and exceptional cases', () => {
  for (const {slug, bundle, entry, pages} of records) {
    const coverage = read('srd51-' + slug + '.coverage');
    assert.equal(bundle.entries.length, 1);
    assert.deepEqual(coverage.entries, [{id: entry.id, nameEn: entry.name.en, pages}]);
    assert.equal(entry.source.url, coverage.sourceUrl + '#page=' + pages[0]);
    assert.equal(entry.source.usage, 'cc-by-4.0');
    assert.equal(entry.ruleset, '5e-2014');
    assert.deepEqual(entry.item, {type: 'wondrous', rarity: 'very-rare', attunement: false});
  }
  assert.match(manual.text, /Мастер выбирает этот вид.*броском к20/u);
  assert.match(manual.text, /как минимум с двумя ячейками 5-го круга.*не может пользоваться книгой.*6к6 урона психической энергией/u);
  const rows = [...manual.text.matchAll(/^(\d+(?:–\d+)?) — (.+?) · (\d+) дней · ([\d ]+) зм\.$/gmu)]
    .map(([, range, name, days, gold]) => [range, name, Number(days), Number(gold.replaceAll(' ', ''))]);
  assert.deepEqual(rows, [
    ['1–5', 'Глиняный голем', 30, 65000],
    ['6–17', 'Мясной голем', 60, 50000],
    ['18', 'Железный голем', 120, 100000],
    ['19–20', 'Каменный голем', 90, 80000]
  ]);
  assert.match(manual.text, /без перерывов.*книгу под рукой.*не более 8 часов в сутки/u);
  assert.match(manual.text, /книга сгорает.*её пеплом.*ожил.*выполняет твои устные команды/u);
  assert.deepEqual(manual.links, ['clay','flesh','iron','stone'].map(kind => 'srd51:2014:monster:' + kind + '-golem'));

  assert.match(pigments.text, /1к4 горшочка.*кисть.*1 фунт/u);
  assert.match(pigments.text, /неодушевлённый предмет или часть местности становится реальной и немагической/u);
  assert.match(pigments.text, /1 000 квадратных футов.*10 000 кубических футов.*100 квадратных футов уходит 10 минут.*Глубина нарисованной ямы учитывается в общей площади/u);
  assert.match(pigments.text, /не превышает 25 зм.*при внимательном осмотре.*дешёвого материала/u);
  assert.match(pigments.text, /Нарисованная энергия.*рассеивается.*не наносит вреда/u);
});

test('separate import and v15 preserve manual-use items without creating their results', () => {
  const store = openStore(':memory:');
  const restored = openStore(':memory:');
  try {
    const {bundle} = bundledCatalog();
    const ids = new Set(records.map(({entry}) => entry.id));
    store.catalog.importEntries({...bundle, entries: bundle.entries.filter(entry => !ids.has(entry.id))}, {apply: true});
    const before = store.read();
    const preview = store.catalog.previewBundled();
    assert.equal(preview.added, 2);

    for (const {bundle: single, entry} of records) {
      assert.equal(store.catalog.importEntries(single).added, 1);
      assert.equal(store.catalog.importEntries(single, {apply: true}).added, 1);
      assert.equal(store.catalog.importEntries(single, {apply: true}).unchanged, 1);
      assert.deepEqual(store.catalog.lookup(new URLSearchParams({id: entry.id})).related.map(row => row.id).sort(), entry.links.toSorted());
      for (const q of [entry.name.ru, entry.name.en]) {
        const params = new URLSearchParams({kind: 'item', q, rarity: 'very-rare'});
        assert.deepEqual(store.catalog.search(params).entries.map(row => row.id), [entry.id]);
      }
      const add = command(store, {characterId: before.context.characterId, catalogId: entry.id, quantity: 1});
      store.addInventory(add);
      assert.equal(store.addInventory(add).replayed, true);
    }
    assert.equal(store.catalog.installBundled({version: preview.version}).added, 0);
    assert.equal(store.inventory().entries.length, 2);
    assert.deepEqual(store.read().state, before.state);
    assert.ok(store.inventory().entries.every(row => row.chargeCounts === undefined && row.quantity === 1));

    restored.importActive(command(restored, {destination: 'new-campaign', file: store.exportActive(15)}));
    assert.deepEqual(restored.inventory().entries, store.inventory().entries);
    assert.deepEqual(restored.read().state, before.state);
  } finally {
    store.close();
    restored.close();
  }
});
