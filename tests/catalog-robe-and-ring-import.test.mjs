import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {openStore} from '../server/store.mjs';
import {bundledCatalog} from '../server/bundled-catalog.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file + '.json', import.meta.url), 'utf8'));
const records = [
  {slug: 'robe-of-useful-items', pages: [239], rarity: 'uncommon', type: 'wondrous', attunement: false},
  {slug: 'ring-of-spell-storing', pages: [237], rarity: 'rare', type: 'ring', attunement: true}
].map(record => {
  const bundle = read('srd51-' + record.slug);
  assert.equal(bundle.entries.length, 1);
  return {...record, bundle, entry: bundle.entries[0]};
});
const [robe, ring] = records.map(record => record.entry);

test('the 2014 robe includes the six paired patches and a complete random table', () => {
  assert.match(robe.text, /Пока мантия надета, действием.*предметом или существом.*последняя нашивка.*обычной одеждой/u);
  assert.match(robe.text, /по две нашивки каждого из шести видов: кинжал, заправленный и горящий.*стальное зеркало.*10 футов.*50 футов.*мешок/u);
  assert.match(robe.text, /4к4 нашивки.*мастер выбирает.*бросает к100/u);
  const patches = [...robe.text.matchAll(/^(\d\d)–(\d\d) — (.+)$/gmu)].map(([, low, high, label]) =>
    [Number(low), Number(high) || 100, label]);
  assert.equal(patches.length, 13);
  assert.deepEqual(patches.flatMap(([low, high]) => Array.from({length: high - low + 1}, (_, n) => low + n)),
    Array.from({length: 100}, (_, n) => n + 1));
  assert.deepEqual(patches.map(([low, high]) => [low, high]), [
    [1, 8], [9, 15], [16, 22], [23, 30], [31, 44], [45, 51], [52, 59],
    [60, 68], [69, 75], [76, 83], [84, 90], [91, 96], [97, 100]
  ]);
  assert.match(robe.text, /16–22 — железная дверь.*до 10 футов.*сторону для засова.*дотягиваешься.*принимает его форму/u);
  assert.match(robe.text, /52–59 — яма в форме куба со стороной 10 футов.*на земле в пределах 10 футов/u);
  assert.match(robe.text, /76–83 — свиток с одним заклинанием 1–3-го круга/u);
  assert.match(robe.text, /91–96 — окно размером 2 × 4 фута и глубиной до 2 футов.*вертикальную поверхность.*дотягиваешься/u);
  assert.deepEqual(robe.links, ['srd51:2014:monster:riding-horse', 'srd51:2014:item:potion-of-healing', 'srd51:2014:monster:mastiff']);
});

test('the 2014 ring preserves slots, original caster statistics and consumed spells', () => {
  assert.match(ring.text, /требующее настройки.*суммарно до 5 кругов.*мастер выбирает.*1к6 − 1 кругов/u);
  assert.match(ring.text, /Любое существо.*заклинание 1–5-го круга.*коснувшись кольца.*сохраняется без обычного эффекта.*круг потраченной ячейки.*не помещается.*расходуется без эффекта/u);
  assert.match(ring.text, /носишь кольцо и настроен на него.*круг ячейки, СЛ спасброска, бонус атаки заклинанием и заклинательную характеристику того, кто поместил его.*сотворил ты/u);
  assert.match(ring.text, /После сотворения запись исчезает, освобождая место/u);
});

test('the two sourced items can be imported individually and carried without applying effects', () => {
  const store = openStore(':memory:');
  const restored = openStore(':memory:');
  try {
    const {bundle} = bundledCatalog();
    const ids = new Set(records.map(({entry}) => entry.id));
    store.catalog.importEntries({...bundle, entries: bundle.entries.filter(entry => !ids.has(entry.id))}, {apply: true});
    const before = store.read();
    const preview = store.catalog.previewBundled();
    assert.equal(preview.added, 2);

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
