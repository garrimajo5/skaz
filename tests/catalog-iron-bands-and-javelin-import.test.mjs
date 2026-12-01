import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {openStore} from '../server/store.mjs';
import {bundledCatalog} from '../server/bundled-catalog.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file + '.json', import.meta.url), 'utf8'));
const records = [
  {slug: 'iron-bands-of-binding', pages: [228], type: 'wondrous', rarity: 'rare', links: ['srd51:2014:mechanic:restrained']},
  {slug: 'javelin-of-lightning', pages: [228], type: 'weapon', rarity: 'uncommon', links: []}
].map(record => {
  const bundle = read('srd51-' + record.slug);
  return {...record, bundle, entry: bundle.entries[0]};
});
const [bands, javelin] = records.map(({entry}) => entry);

test('the 2014 bands and javelin distinguish the attack, check and save', () => {
  for (const {slug, bundle, entry, pages, type, rarity, links} of records) {
    const coverage = read('srd51-' + slug + '.coverage');
    assert.equal(bundle.entries.length, 1);
    assert.deepEqual(coverage.entries, [{id: entry.id, nameEn: entry.name.en, pages}]);
    assert.deepEqual(entry.links, links);
    assert.equal(entry.source.url, coverage.sourceUrl + '#page=228');
    assert.equal(entry.source.usage, 'cc-by-4.0');
    assert.equal(entry.ruleset, '5e-2014');
    assert.deepEqual(entry.item, {type, rarity, attunement: false});
  }
  assert.match(bands.text, /3 дюйма весит 1 фунт/u);
  assert.match(bands.text, /Действием произнеси командное слово.*видимое существо Огромного размера или меньше.*60 футов/u);
  assert.match(bands.text, /дальнобойной атаки.*модификатору Ловкости плюс бонус мастерства.*цель опутана.*бонусным действием.*освобождения или при промахе.*шар/u);
  assert.match(bands.text, /действием совершить проверку Силы СЛ 20.*успехе предмет уничтожен и цель свободна.*провале.*попытки этого существа.*24 часов/u);
  assert.match(bands.text, /После применения лент их нельзя использовать снова до следующего рассвета/u);

  assert.match(javelin.text, /бросаешь его и произносишь командное слово.*120 футов.*лини[яю] шириной 5 футов/u);
  assert.match(javelin.text, /кроме тебя и цели.*спасбросок Ловкости СЛ 13.*провале.*4к6 урона электричеством.*успехе — половину/u);
  assert.match(javelin.text, /снова становится копьём.*дальнобойную атаку оружием по цели.*попадании.*дополнительно 4к6/u);
  assert.match(javelin.text, /на следующем рассвете.*остаётся магическим оружием/u);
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
