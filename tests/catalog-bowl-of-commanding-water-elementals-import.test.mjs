import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {openStore} from '../server/store.mjs';
import {bundledCatalog} from '../server/bundled-catalog.mjs';

const slug = 'bowl-of-commanding-water-elementals';
const read = suffix => JSON.parse(readFileSync(new URL('../catalog/srd51-' + slug + suffix + '.json', import.meta.url), 'utf8'));
const pack = read('');
const source = read('.coverage');
const [stone] = pack.entries;

test('the 2014 water elemental bowl imports as a rare reference with both related cards', () => {
  const store = openStore(':memory:');
  try {
    const bundle = bundledCatalog().bundle;
    const prior = {...bundle, entries:bundle.entries.filter(entry => entry.id !== stone.id)};
    store.catalog.importEntries(prior, {apply:true});
    const update = store.catalog.previewBundled();
    assert.equal(update.added, 1);
    assert.equal(update.unchanged, prior.entries.length);
    const before = store.read();
    const lookup = id => store.catalog.lookup(new URLSearchParams({id})).entry;
    assert.equal(store.catalog.importEntries(pack).added, 1);
    assert.throws(() => lookup(stone.id), {status:404});
    assert.equal(store.catalog.importEntries(pack, {apply:true}).added, 1);
    assert.equal(store.catalog.importEntries(pack, {apply:true}).unchanged, 1);
    assert.equal(store.catalog.installBundled({version:update.version}).added, 0);
    const card = lookup(stone.id);
    assert.deepEqual(card.item, {type:'wondrous', rarity:'rare', attunement:false});
    assert.deepEqual(card.links.map(id => lookup(id).name.en).sort(), ['Conjure Elemental','Water Elemental']);
    assert.equal(card.source.url, source.sourceUrl + '#page=212');
    assert.equal(card.source.usage, 'cc-by-4.0');
    assert.match(card.source.attribution, /Wizards of the Coast LLC.*Creative Commons Attribution 4\.0/u);
    assert.deepEqual(source.entries, [{id:card.id, nameEn:card.name.en, pages:[212]}]);
    assert.match(card.text, /чаша заполнена водой, действием произнеси командное слово/u);
    assert.match(card.text, /следующего рассвета.*около 1 фута, глубина вдвое меньше\. Вес 3 фунта, вместимость около 3 галлонов/u);
    for (const q of [card.name.ru, card.name.en]) {
      const result = store.catalog.search(new URLSearchParams({q, kind:'item', rarity:'rare', attunement:'false'}));
      assert.deepEqual(result.entries.map(row => row.id), [card.id]);
    }
    assert.deepEqual(store.read(), before);
    store.addInventory({
      mutationId:randomUUID(), expectedRevision:before.revision, characterId:before.context.characterId,
      catalogId:card.id, quantity:1
    });
    const item = store.inventory().entries.find(row => row.catalogId === card.id);
    assert.equal(item.quantity, 1);
    assert.equal(item.chargeCounts, undefined);
    assert.deepEqual(store.read().state, before.state);
  } finally {
    store.close();
  }
});
