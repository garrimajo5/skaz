import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {openStore} from '../server/store.mjs';
import {bundledCatalog} from '../server/bundled-catalog.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file + '.json', import.meta.url), 'utf8'));
const records = [
  {slug: 'immovable-rod', pages: [226], type: 'rod', rarity: 'uncommon', links: []},
  {slug: 'instant-fortress', pages: [226, 227], type: 'wondrous', rarity: 'rare',
    links: ['srd51:2014:spell:knock', 'srd51:2014:item:chime-of-opening', 'srd51:2014:spell:wish']}
].map(record => {
  const bundle = read('srd51-' + record.slug);
  return {...record, bundle, entry: bundle.entries[0]};
});
const [rod, fortress] = records.map(({entry}) => entry);

test('the 2014 rod and fortress retain separate actions, damage and limits', () => {
  for (const {slug, bundle, entry, pages, type, rarity, links} of records) {
    const coverage = read('srd51-' + slug + '.coverage');
    assert.equal(bundle.entries.length, 1);
    assert.deepEqual(coverage.entries, [{id: entry.id, nameEn: entry.name.en, pages}]);
    assert.deepEqual(entry.links, links);
    assert.equal(entry.source.url, coverage.sourceUrl + '#page=226');
    assert.equal(entry.source.usage, 'cc-by-4.0');
    assert.equal(entry.ruleset, '5e-2014');
    assert.deepEqual(entry.item, {type, rarity, attunement: false});
  }
  assert.match(rod.text, /Нажми кнопку действием.*даже без опоры.*другое существо можете действием снова нажать кнопку/u);
  assert.match(rod.text, /до 8 000 фунтов.*большей нагрузке.*отключается и падает/u);
  assert.match(rod.text, /действием совершить проверку Силы СЛ 30.*до 10 футов/u);

  assert.match(fortress.text, /куб со стороной 1 дюйм.*командное слово.*только пока крепость пуста/u);
  assert.match(fortress.text, /стороной 20 футов и высотой 30 футов.*два этажа.*люком на крышу/u);
  assert.match(fortress.text, /дверь обращена к тебе.*по твоей команде.*бонусным действием.*На эту дверь не действуют «Стук».*Колокольчик открывания/u);
  assert.match(fortress.text, /спасбросок Ловкости СЛ 15.*провале.*10к10 дробящего урона.*при успехе — половину.*В обоих случаях.*которые никто не носит и не несёт.*автоматически получают этот урон и отталкиваются/u);
  assert.match(fortress.text, /адамантиновая.*не даёт её опрокинуть.*по 100 хитов.*иммунитет.*кроме осадного.*сопротивление/u);
  assert.match(fortress.text, /восстанавливает только «Желание».*8-го круга или ниже.*50 хитов крыше, двери или одной стене/u);
});

test('each item installs once and survives inventory replay and v15 with no effects on the hero', () => {
  const store = openStore(':memory:');
  const restored = openStore(':memory:');
  try {
    const {bundle} = bundledCatalog();
    const ids = new Set(records.map(({entry}) => entry.id));
    store.catalog.importEntries({...bundle, entries: bundle.entries.filter(entry => !ids.has(entry.id))}, {apply: true});
    const before = store.read();
    const preview = store.catalog.previewBundled();
    assert.equal(preview.added, 2);

    for (const {bundle: single, entry, links, rarity} of records) {
      assert.equal(store.catalog.importEntries(single).added, 1);
      assert.equal(store.catalog.importEntries(single, {apply: true}).added, 1);
      assert.equal(store.catalog.importEntries(single, {apply: true}).unchanged, 1);
      assert.deepEqual(store.catalog.lookup(new URLSearchParams({id: entry.id})).related.map(row => row.id).sort(), links.toSorted());
      for (const q of [entry.name.ru, entry.name.en]) {
        const params = new URLSearchParams({kind: 'item', q, rarity});
        assert.deepEqual(store.catalog.search(params).entries.map(row => row.id), [entry.id]);
      }
      const request = {mutationId: randomUUID(), expectedRevision: store.read().revision,
        characterId: before.context.characterId, catalogId: entry.id, quantity: 1};
      store.addInventory(request);
      assert.equal(store.addInventory(request).replayed, true);
    }
    assert.equal(store.catalog.installBundled({version: preview.version}).added, 0);
    assert.deepEqual(store.read().state, before.state);
    assert.ok(store.inventory().entries.every(row => row.chargeCounts === undefined));

    restored.importActive({mutationId: randomUUID(), expectedRevision: restored.read().revision,
      destination: 'new-campaign', file: store.exportActive(15)});
    assert.deepEqual(restored.inventory().entries, store.inventory().entries);
  } finally {
    store.close();
    restored.close();
  }
});
