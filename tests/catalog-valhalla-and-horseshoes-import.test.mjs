import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {openStore} from '../server/store.mjs';
import {bundledCatalog} from '../server/bundled-catalog.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file + '.json', import.meta.url), 'utf8'));
const records = [
  {slug: 'horn-of-valhalla', rarity: 'varies', links: ['srd51:2014:monster:berserker']},
  {slug: 'horseshoes-of-a-zephyr', rarity: 'very-rare', links: ['srd51:2014:mechanic:exhaustion']},
  {slug: 'horseshoes-of-speed', rarity: 'rare', links: []}
].map(record => {
  const bundle = read('srd51-' + record.slug);
  return {...record, bundle, entry: bundle.entries[0]};
});
const [horn, zephyr, speed] = records.map(({entry}) => entry);

test('Valhalla variants and the two horseshoe sets retain their separate 2014 rules', () => {
  for (const {slug, bundle, entry, rarity, links} of records) {
    const coverage = read('srd51-' + slug + '.coverage');
    assert.equal(bundle.entries.length, 1);
    assert.deepEqual(coverage.entries, [{id: entry.id, nameEn: entry.name.en, pages: [226]}]);
    assert.deepEqual(entry.links, links);
    assert.equal(entry.source.url, coverage.sourceUrl + '#page=226');
    assert.equal(entry.source.usage, 'cc-by-4.0');
    assert.equal(entry.ruleset, '5e-2014');
    assert.deepEqual(entry.item, {type: 'wondrous', rarity, attunement: false});
  }

  assert.match(horn.text, /серебро и латунь — редкие, бронза — очень редкая, железо — легендарное/u);
  assert.match(horn.text, /Действием протруби.*60 футов.*параметрами берсеркеров.*1 час.*хиты падают до 0.*через 7 дней/u);
  assert.match(horn.text, /01–40. Серебро: 2к4 \+ 2. Требований нет./u);
  assert.match(horn.text, /41–75. Латунь: 3к4 \+ 3. Владение всем простым оружием./u);
  assert.match(horn.text, /76–90. Бронза: 4к4 \+ 4. Владение всеми средними доспехами./u);
  assert.match(horn.text, /91–100. Железо: 5к4 \+ 5. Владение всем воинским оружием./u);
  assert.match(horn.text, /духи дружественны.*выполняют твои команды.*требование не выполнено, рог всё равно призывает духов, но они нападают на тебя/u);

  assert.match(zephyr.text, /четыре железные подковы.*Все четыре.*на копытах лошади или похожего существа/u);
  assert.match(zephyr.text, /обычной скоростью, паря в 4 дюймах.*воду или лаву.*не оставляет следов и игнорирует труднопроходимую местность/u);
  assert.match(zephyr.text, /до 12 часов в сутки без истощения от форсированного марша/u);
  assert.match(speed.text, /все четыре закреплены на копытах лошади или похожего существа, скорость ходьбы.*на 30 футов/u);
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
    assert.equal(preview.added, 3);

    for (const {bundle: single, entry, links, rarity} of records) {
      assert.equal(store.catalog.importEntries(single).added, 1);
      assert.equal(store.catalog.importEntries(single, {apply: true}).added, 1);
      assert.equal(store.catalog.importEntries(single, {apply: true}).unchanged, 1);
      assert.deepEqual(store.catalog.lookup(new URLSearchParams({id: entry.id})).related.map(row => row.id), links);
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
