import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {openStore} from '../server/store.mjs';
import {bundledCatalog} from '../server/bundled-catalog.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file + '.json', import.meta.url), 'utf8'));
const records = [
  {slug: 'holy-avenger', pages: [225, 226], link: 'srd51:2014:mechanic:attunement'},
  {slug: 'horn-of-blasting', pages: [226], link: 'srd51:2014:mechanic:deafened'}
].map(record => {
  const bundle = read('srd51-' + record.slug);
  return {...record, bundle, entry: bundle.entries[0]};
});
const [sword, horn] = records.map(({entry}) => entry);

test('Holy Avenger and Horn of Blasting retain the 2014 limits and exceptions', () => {
  for (const {slug, bundle, entry, pages, link} of records) {
    const coverage = read('srd51-' + slug + '.coverage');
    assert.equal(bundle.entries.length, 1);
    assert.deepEqual(coverage.entries, [{id: entry.id, nameEn: entry.name.en, pages}]);
    assert.deepEqual(entry.links, [link]);
    assert.equal(entry.source.url, coverage.sourceUrl + '#page=' + pages[0]);
    assert.equal(entry.ruleset, '5e-2014');
    assert.equal(entry.source.usage, 'cc-by-4.0');
  }
  assert.deepEqual(sword.item, {type: 'weapon', rarity: 'legendary', attunement: true, attunementRequirement: 'Паладин.'});
  assert.match(sword.text, /любой меч.*настройки нужно быть паладином.*\+3 к броскам атаки и урона/u);
  assert.match(sword.text, /попадании по исчадию или нежити.*2к10 урона излучением/u);
  assert.match(sword.text, /держишь обнажённый меч.*10 футов.*дружественные.*с преимуществом спасброски от заклинаний и других магических эффектов/u);
  assert.match(sword.text, /17 уровней именно в классе паладина.*до 30 футов/u);

  assert.deepEqual(horn.item, {type: 'wondrous', rarity: 'rare', attunement: false});
  assert.match(horn.text, /Действием произнеси командное слово.*30-футовым конусом.*600 футов/u);
  assert.match(horn.text, /спасбросок Телосложения СЛ 15.*провале.*5к6 урона громом.*состояние «Глухота» на 1 минуту.*успехе.*половину урона без глухоты/u);
  assert.match(horn.text, /Существа и предметы из стекла или кристалла.*с помехой.*10к6 вместо 5к6/u);
  assert.match(horn.text, /При каждом применении.*20 %.*взорвётся.*10к6 урона огнём тому, кто протрубил.*уничтожает рог/u);
});

test('both entries add and replay separately, with linked rules and no changes to hero and charges on v15', () => {
  const store = openStore(':memory:');
  const restored = openStore(':memory:');
  try {
    const {bundle} = bundledCatalog();
    const forceCube = 'srd51:2014:item:cube-of-force';
    const ids = new Set([sword.id, horn.id, forceCube]);
    store.catalog.importEntries({...bundle, entries: bundle.entries.filter(entry => !ids.has(entry.id))}, {apply: true});
    const before = store.read();
    const update = store.catalog.previewBundled();
    assert.equal(update.added, 3);

    for (const {bundle: single, entry, link} of records) {
      assert.equal(store.catalog.importEntries(single).added, 1);
      assert.equal(store.catalog.importEntries(single, {apply: true}).added, 1);
      assert.equal(store.catalog.importEntries(single, {apply: true}).unchanged, 1);
      assert.deepEqual(store.catalog.lookup(new URLSearchParams({id: entry.id})).related.map(row => row.id), [link]);
      const request = {mutationId: randomUUID(), expectedRevision: store.read().revision,
        characterId: before.context.characterId, catalogId: entry.id, quantity: 1};
      store.addInventory(request);
      assert.equal(store.addInventory(request).replayed, true);
    }
    assert.equal(store.catalog.installBundled({version: update.version}).added, 1);
    assert.ok(store.catalog.lookup(new URLSearchParams({id: forceCube})).related.some(entry => entry.id === horn.id));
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
