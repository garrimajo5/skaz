import test from 'node:test';
import assert from 'node:assert/strict';
import {withoutCatalogRecords} from './catalog-import-fixture.mjs';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {openStore} from '../server/store.mjs';
import {bundledCatalog} from '../server/bundled-catalog.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file + '.json', import.meta.url), 'utf8'));
const records = [
  {slug: 'handy-haversack', pages: [224, 225], rarity: 'rare', attunement: false},
  {slug: 'helm-of-brilliance', pages: [225], rarity: 'very-rare', attunement: true}
].map(record => {
  const bundle = read('srd51-' + record.slug);
  return {...record, bundle, entry: bundle.entries[0]};
});
const [pack, helm] = records;

test('the 2014 haversack and helm preserve their distinct limits and manual consequences', () => {
  for (const {slug, bundle, entry, pages, rarity, attunement} of records) {
    const coverage = read('srd51-' + slug + '.coverage');
    assert.equal(bundle.entries.length, 1);
    assert.deepEqual(coverage.entries, [{id: entry.id, nameEn: entry.name.en, pages}]);
    assert.equal(entry.source.url, coverage.sourceUrl + '#page=' + pages[0]);
    assert.equal(entry.source.usage, 'cc-by-4.0');
    assert.equal(entry.ruleset, '5e-2014');
    assert.deepEqual(entry.item, {type: 'wondrous', rarity, attunement});
  }

  assert.match(pack.entry.text, /20 фунтов.*2 кубических футов.*80 фунтов.*8 кубических футов.*5 фунтов/u);
  assert.match(pack.entry.text, /Извлечение требует действия.*всегда оказывается сверху/u);
  assert.match(pack.entry.text, /содержимое теряется навсегда.*среди содержимого был артефакт, он позже появится в другом месте.*содержимое выпадет целым/u);
  assert.match(pack.entry.text, /Дышащее существо.*10 минут.*начинает задыхаться/su);
  assert.match(pack.entry.text, /оба предмета сразу уничтожаются.*односторонние врата.*10 футов.*случайную точку.*закрываются навсегда/u);
  assert.deepEqual(pack.entry.links, ['srd51:2014:item:bag-of-holding']);

  assert.match(helm.entry.text, /1к10 алмазов, 2к10 рубинов, 3к10 огненных опалов и 4к10 обычных опалов.*рассыпается.*теряет магию/u);
  assert.match(helm.entry.text, /Следующие свойства действуют, только пока шлем надет\.\s+Можешь действием.*СЛ спасброска — 18.*уничтожается при сотворении.*Дневной свет — обычный опал, Огненный шар — огненный опал, Радужные брызги — алмаз, Огненная стена — рубин/u);
  assert.match(helm.entry.text, /алмаз.*30 футов.*нежить.*1к6 урона излучением.*рубин.*сопротивление урону огнём/u);
  assert.match(helm.entry.text, /огненный опал.*действием.*командное слово.*10 футов.*ещё на 10 футов.*1к6 урона огнём.*бонусным действием/u);
  assert.match(helm.entry.text, /проваленного спасброска от заклинания.*к20.*результате 1.*кроме тебя.*60 футов.*Ловкости СЛ 17.*сколько камней осталось.*уничтожаются/u);
  assert.deepEqual(helm.entry.links, [
    'srd51:2014:spell:daylight', 'srd51:2014:spell:fireball',
    'srd51:2014:spell:prismatic-spray', 'srd51:2014:spell:wall-of-fire'
  ]);
});

test('both 2014 entries install separately, resolve links and survive v15 without automatic effects', () => {
  const store = openStore(':memory:');
  const restored = openStore(':memory:');
  try {
    const {bundle} = bundledCatalog();
    const portableHole = 'srd51:2014:item:portable-hole';
    // The linked card did not exist in this historical fixture.
    const omitted = [...records.map(({entry}) => entry), {id: portableHole}];
    const {baseline, dependents} = withoutCatalogRecords(bundle, omitted);
    store.catalog.importEntries(baseline, {apply: true});
    const before = store.read();
    const preview = store.catalog.previewBundled();
    assert.equal(preview.added, omitted.length + dependents.length);

    for (const {bundle: single, entry, rarity, attunement} of records) {
      assert.equal(store.catalog.importEntries(single).added, 1);
      assert.equal(store.catalog.importEntries(single, {apply: true}).added, 1);
      assert.equal(store.catalog.importEntries(single, {apply: true}).unchanged, 1);
      assert.deepEqual(store.catalog.lookup(new URLSearchParams({id: entry.id})).related.map(row => row.id).sort(), entry.links.toSorted());

      for (const q of [entry.name.ru, entry.name.en]) {
        const params = new URLSearchParams({kind: 'item', q, rarity, attunement: String(attunement)});
        assert.deepEqual(store.catalog.search(params).entries.map(row => row.id), [entry.id]);
      }
      const request = {mutationId: randomUUID(), expectedRevision: store.read().revision,
        characterId: before.context.characterId, catalogId: entry.id, quantity: 1};
      store.addInventory(request);
      assert.equal(store.addInventory(request).replayed, true);
    }
    assert.equal(store.catalog.installBundled({version: preview.version}).added, 1 + dependents.length);
    assert.ok(store.catalog.lookup(new URLSearchParams({id: portableHole})).related.some(entry => entry.id === pack.entry.id));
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
