import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';
import { templateStats } from '../server/character-stats.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('srd51-ordinary-armor.json');
const cards = validateCatalog(pack);
const get = id => cards.find(card => card.id === 'srd51:2014:item:' + id);
const query = values => new URLSearchParams(values);

test('the 13 eligible SRD entries are reviewed and preserve all numeric table facts', () => {
  const identities = read('armor-canonical-proposal-2014.json').records;
  const expectations = read('srd51-armor-parameters-2014.json').records;
  assert.equal(cards.length, 13);
  assert.deepEqual(cards.map(({id}) => id), identities.map(({proposedCanonicalId}) => proposedCanonicalId));
  for (const [index, card] of cards.entries()) {
    const {negativeDexterityApplies, ...armorClass} = expectations[index].armorClass;
    const {category, strengthForUnreducedSpeed, stealthDisadvantage, sourcePage, weightLb} = expectations[index];
    assert.deepEqual(card.item, {
      type: 'armor', attunement: false,
      ordinaryArmor: {category, priceCp: identities[index].costGp * 100, weightLb,
        armorClass, strengthForUnreducedSpeed, stealthDisadvantage},
    });
    assert.equal(negativeDexterityApplies, ['full','capped'].includes(armorClass.dexterityMode));
    assert.equal(card.source.url.split('#').at(-1), 'page=' + sourcePage);
    assert.ok(isReviewedCatalogEntry(card), card.id);
  }
  const personal = structuredClone(get('chain-mail'));
  personal.item.ordinaryArmor.armorClass.value = 19;
  assert.equal(isReviewedCatalogEntry(personal), false);
});

test('rejects mixed magic and ordinary armor, inconsistent categories and invalid measurements', () => {
  for (const edit of [
    item => { item.rarity = 'common'; },
    item => { item.type = 'weapon'; },
    item => { item.attunement = true; },
    item => { item.charges = {max: 3, recharge: 'Рассвет'}; },
    item => { item.ordinaryArmor.armorClass.dexterityCap = 2; },
    item => { item.ordinaryArmor.armorClass.kind = 'bonus'; },
    item => { item.ordinaryArmor.priceCp = 1.5; },
    item => { item.ordinaryArmor.weightLb = -1; },
  ]) {
    const card = structuredClone(get('chain-mail'));
    edit(card.item);
    assert.throws(() => validateCatalog({schemaVersion: 1, entries: [card]}), {status: 422});
  }
});

test('ordinary gear is discoverable in normal armor searches without a magic rarity', t => {
  const store = openStore(':memory:');
  t.after(() => store.close());
  store.catalog.installBundled({version: store.catalog.previewBundled().version});
  assert.equal(store.catalog.importEntries(pack, {apply: true}).added, 13);
  assert.equal(store.catalog.importEntries(pack, {apply: true}).unchanged, 13);
  for (const card of cards) {
    for (const q of [card.name.ru, card.name.en]) {
      const results = store.catalog.search(query({q, kind: 'item', itemType: 'armor'}));
      assert.ok(results.entries.some(({id}) => id === card.id), q);
      const rare = store.catalog.search(query({q, kind: 'item', itemType: 'armor', rarity: 'rare'}));
      assert.ok(rare.entries.every(({id}) => id !== card.id), q);
    }
    assert.deepEqual(store.catalog.lookup(query({id: card.id})).entry, card);
  }
});

test('the common formatter distinguishes a modifier, a capped modifier, base AC and a shield bonus', () => {
  const source = readFileSync(new URL('../client/ui.js', import.meta.url), 'utf8');
  const present = vm.runInNewContext(source + '\nSkazUI.ordinaryArmorFacts');
  const facts = id => Object.fromEntries(present(get(id).item.ordinaryArmor).facts);
  assert.deepEqual(facts('padded-armor'), {'КД':'11 + мод. ЛОВ','Цена':'5 зм','Вес':'8 фнт','Скрытность':'С помехой'});
  assert.equal(facts('hide-armor').КД, '12 + мод. ЛОВ (макс. +2)');
  assert.equal(facts('chain-mail').КД, '16');
  assert.equal(facts('chain-mail').Скорость, '−10 фт при СИЛ ниже 13');
  assert.equal(facts('shield').КД, '+2');
});

test('regular armor and a previous magic item survive available game round trips and exact retries', t => {
  const source = openStore(':memory:');
  t.after(() => source.close());
  source.catalog.installBundled({version: source.catalog.previewBundled().version});
  source.catalog.importEntries(pack, {apply: true});
  const initial = source.saveCharacterStats({mutationId: randomUUID(), expectedRevision: source.read().revision,
    characterId: source.read().context.characterId, stats: {...templateStats, armorClass: 17}});
  assert.equal(initial.characterStats.armorClass, 17);
  const magic = source.catalog.lookup(query({id:'srd51:2014:item:potion-of-healing'})).entry;
  const shield = get('shield');
  for (const card of [magic, shield]) {
    const request = {mutationId: randomUUID(), expectedRevision: source.read().revision,
      characterId: initial.context.characterId, catalogId: card.id, quantity: 2};
    source.addInventory(request);
    assert.equal(source.addInventory(request).replayed, true);
  }
  assert.deepEqual(source.read().state, initial.state);
  assert.deepEqual(source.read().characterStats, initial.characterStats);
  for (const version of [15,16]) {
    const file = source.exportActive(version);
    const target = openStore(':memory:');
    try {
      const request = {mutationId: randomUUID(), expectedRevision: target.read().revision,
        destination: 'new-campaign', file};
      target.importActive(request);
      assert.equal(target.importActive(request).replayed, true);
      assert.deepEqual(target.inventory().entries.map(({entry,quantity}) => ({entry,quantity})),
        source.inventory().entries.map(({entry,quantity}) => ({entry,quantity})));
      assert.deepEqual(target.read().characterStats, initial.characterStats);
      assert.deepEqual(target.exportActive(version).catalog, file.catalog);
    } finally { target.close(); }
  }
});
