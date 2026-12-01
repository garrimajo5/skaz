import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {openStore} from '../server/store.mjs';
import {bundledCatalog} from '../server/bundled-catalog.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file + '.json', import.meta.url), 'utf8'));
const records = [
  ['manual-of-bodily-health', 229, 'Телосложения'],
  ['manual-of-gainful-exercise', 229, 'Силы'],
  ['manual-of-quickness-of-action', 230, 'Ловкости'],
  ['tome-of-clear-thought', 247, 'Интеллекта'],
  ['tome-of-leadership-and-influence', 247, 'Харизмы'],
  ['tome-of-understanding', 247, 'Мудрости']
].map(([slug, page, ability]) => {
  const bundle = read('srd51-' + slug);
  return {slug, page, ability, bundle, entry: bundle.entries[0]};
});
const command = (store, fields) => ({
  mutationId: randomUUID(), expectedRevision: store.read().revision, ...fields
});

test('2014 ability books share the study window but improve different abilities and their respective maxima', () => {
  for (const {slug, page, ability, entry, bundle} of records) {
    const coverage = read('srd51-' + slug + '.coverage');
    assert.equal(bundle.entries.length, 1);
    assert.deepEqual(coverage.entries, [{id: entry.id, nameEn: entry.name.en, pages: [page]}]);
    assert.equal(entry.source.url, coverage.sourceUrl + '#page=' + page);
    assert.equal(entry.source.usage, 'cc-by-4.0');
    assert.equal(entry.ruleset, '5e-2014');
    assert.deepEqual(entry.item, {type: 'wondrous', rarity: 'very-rare', attunement: false});
    assert.match(entry.text, /48 часов за 6 дней или меньше чтению и практике/u);
    assert.ok(entry.text.includes('значение ' + ability + ' и его максимум увеличиваются на 2'));
    assert.match(entry.text, /книга теряет магию\. Она возвращается через 100 лет/u);
    assert.match(entry.text, /вручную внеси согласованные изменения в лист персонажа/u);
    for (const other of records) {
      if (other.slug !== slug) {
        assert.ok(!entry.text.includes('значение ' + other.ability));
      }
    }
  }
});

test('installing and saving six ability books does not spend them or apply any bonus to the hero', () => {
  const store = openStore(':memory:');
  const restored = openStore(':memory:');
  try {
    const {bundle} = bundledCatalog();
    const ids = new Set(records.map(({entry}) => entry.id));
    store.catalog.importEntries({...bundle, entries: bundle.entries.filter(entry => !ids.has(entry.id))}, {apply: true});
    const before = store.read();
    const preview = store.catalog.previewBundled();
    assert.equal(preview.added, records.length);

    for (const {bundle: single, entry} of records) {
      assert.equal(store.catalog.importEntries(single).added, 1);
      assert.equal(store.catalog.importEntries(single, {apply: true}).added, 1);
      assert.equal(store.catalog.importEntries(single, {apply: true}).unchanged, 1);
      for (const q of [entry.name.ru, entry.name.en]) {
        const params = new URLSearchParams({kind: 'item', q, rarity: 'very-rare'});
        assert.deepEqual(store.catalog.search(params).entries.map(row => row.id), [entry.id]);
      }
      const add = command(store, {characterId: before.context.characterId, catalogId: entry.id, quantity: 1});
      store.addInventory(add);
      assert.equal(store.addInventory(add).replayed, true);
    }
    assert.equal(store.catalog.installBundled({version: preview.version}).added, 0);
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
