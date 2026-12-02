import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {bundledCatalog} from '../server/bundled-catalog.mjs';
import {openStore} from '../server/store.mjs';
import {withoutCatalogRecords} from './catalog-import-fixture.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file + '.json', import.meta.url), 'utf8'));
const registry = read('srd51-wondrous-variants');
const grouped = name => registry.groups.find(group => group.heading === name);
const item = variant => read('srd51-' + variant.id.split(':').at(-1)).entries[0];
const beastRows = [
  ['weasel', 'giant-rat', 'badger', 'boar', 'panther', 'giant-badger', 'dire-wolf', 'giant-elk'],
  ['rat', 'owl', 'mastiff', 'goat', 'giant-goat', 'giant-boar', 'lion', 'brown-bear'],
  ['jackal', 'ape', 'baboon', 'axe-beak', 'black-bear', 'giant-weasel', 'giant-hyena', 'tiger']
];
const monsters = id => 'srd51:2014:monster:' + id;
const bag = grouped('Bag of Tricks');
const gems = grouped('Elemental Gem');

test('each 2014 Bag of Tricks has its own eight outcomes and three uses before the next dawn', () => {
  const bundle = new Map(bundledCatalog().bundle.entries.map(entry => [entry.id, entry]));
  assert.equal(bag.variants.length, 3);
  for (const [index, variant] of bag.variants.entries()) {
    const card = item(variant);
    const links = beastRows[index].map(monsters);
    const outcomes = [...card.text.matchAll(/^(\d)\. (.*)$/gmu)].map(([, roll, ru]) => [Number(roll), ru]);
    assert.deepEqual(outcomes, links.map((id, i) => [i+1, bundle.get(id).name.ru]));
    assert.deepEqual(card.links, links);
    assert.equal(card.item.charges.max, 3);
    assert.match(card.text, /Действием достань один.*на расстояние до 20 футов.*на следующем рассвете или при 0 хитов/u);
    assert.match(card.text, /действует в твой ход.*бонусным действием.*следующий ход.*Без приказа/u);
    assert.match(card.text, /из сумки достали три пушистых предмета.*до следующего рассвета/u);
    assert.match(card.item.charges.recharge, /следующем рассвете/u);
  }
});

test('each 2014 elemental gem resolves its own elemental and loses magic after one use', () => {
  assert.deepEqual(gems.variants.map(row => row.element), ['air', 'earth', 'fire', 'water']);
  for (const variant of gems.variants) {
    const card = item(variant);
    assert.deepEqual(card.links, [monsters(variant.element + '-elemental'), 'srd51:2014:spell:conjure-elemental']);
    assert.match(card.text, /Действием разбей самоцвет\..*как если бы ты наложил «Призыв элементаля».*теряет магию/u);
    assert.equal(card.item.charges, undefined);
  }
});

test('seven variants import separately, keep source identities and survive v15 without summoning', () => {
  const store = openStore(':memory:');
  const restore = openStore(':memory:');
  try {
    const cards = [...bag.variants, ...gems.variants].map(item);
    const {bundle} = bundledCatalog();
    const {baseline, dependents} = withoutCatalogRecords(bundle, cards);
    store.catalog.importEntries(baseline, {apply:true});
    const preview = store.catalog.previewBundled();
    assert.equal(preview.added, cards.length + dependents.length);
    const before = store.read();
    for (const family of [bag,gems]) {
      for (const variant of family.variants) {
        const slug = variant.id.split(':').at(-1);
        const pack = read('srd51-' + slug);
        const [card] = pack.entries;
        const [page] = family.pages;
        assert.deepEqual(read('srd51-' + slug + '.coverage').entries,
          [{id:variant.id,nameEn:variant.nameEn,pages:family.pages}]);
        assert.equal(card.source.url.split('#').at(-1), 'page=' + page);
        assert.equal(card.name.en, variant.nameEn);
        assert.equal(card.item.rarity, variant.rarity);
        assert.equal(card.item.attunement, false);
        assert.equal(store.catalog.importEntries(pack, {apply:true}).added, 1);
        assert.equal(store.catalog.importEntries(pack, {apply:true}).unchanged, 1);
        assert.deepEqual(store.catalog.lookup(new URLSearchParams({id:card.id})).related.map(row => row.id).sort(),
          card.links.toSorted());

        const add = {mutationId:randomUUID(), expectedRevision:store.read().revision,
          characterId:before.context.characterId, catalogId:card.id, quantity:1};
        store.addInventory(add);
        assert.equal(store.addInventory(add).replayed, true);
      }
    }
    assert.equal(store.catalog.installBundled({version:preview.version}).added, dependents.length);
    assert.deepEqual(store.read().state, before.state);
    assert.equal(store.inventory().entries.length, 7);
    assert.ok(store.inventory().entries.every(row=>row.chargeCounts === undefined));
    restore.importActive({mutationId:randomUUID(), expectedRevision:restore.read().revision,
      destination:'new-campaign', file:store.exportActive(15)});
    assert.deepEqual(restore.inventory().entries,store.inventory().entries);
  } finally {
    store.close();
    restore.close();
  }
});
