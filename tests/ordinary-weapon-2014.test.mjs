import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('srd51-ordinary-weapons.json');
const cards = validateCatalog(pack);
const get = id => cards.find(card => card.id === 'srd51:2014:item:' + id);
const query = values => new URLSearchParams(values);

test('the 37 reviewed weapons preserve the SRD identities, measurements, and properties', () => {
  const identities = new Map(read('weapon-canonical-proposal-2014.json').records.map(row => [row.proposedCanonicalId, row]));
  const source = read('srd51-weapon-parameters-2014.json').records;
  assert.equal(cards.length, 37);
  assert.deepEqual(new Set(cards.map(({id}) => id)), new Set(identities.keys()));
  for (const [index, card] of cards.entries()) {
    const {candidateItemId, nameEn, category, weightLb, sourcePage, damage, properties} = source[index];
    assert.equal(card.id, candidateItemId);
    assert.deepEqual(card.name, {ru: identities.get(card.id).observedName, en: nameEn});
    assert.equal(card.source.url.split('#').at(-1), 'page=' + sourcePage);
    assert.deepEqual(card.item, {type: 'weapon', attunement: false,
      ordinaryWeapon: {category, priceCp: identities.get(card.id).costCp, weightLb, damage, properties}});
    assert.ok(isReviewedCatalogEntry(card), card.id);
  }
  assert.equal(get('net').item.ordinaryWeapon.damage, null);
  assert.match(get('net').text, /проверку Силы Сл 10/);
  assert.equal(get('sling').item.ordinaryWeapon.weightLb, null);
  assert.deepEqual(get('blowgun').item.ordinaryWeapon.damage, {kind: 'fixed', value: 1, type: 'piercing'});
  assert.match(get('lance').text, /В пределах 5 футов/);
});

test('rejects invalid ordinary weapon fields and mixtures with magic or armor', () => {
  const sample = get('light-crossbow');
  for (const edit of [
    item => { item.rarity = 'common'; },
    item => { item.type = 'armor'; },
    item => { item.attunement = true; },
    item => { item.ordinaryArmor = {}; },
    item => { item.charges = {max: 1, recharge: 'Рассвет'}; },
    item => { delete item.ordinaryWeapon.damage; },
    item => { item.ordinaryWeapon.damage.value = 'не кость'; },
    item => { item.ordinaryWeapon.priceCp = 1.5; },
    item => { item.ordinaryWeapon.weightLb = -1; },
    item => { item.ordinaryWeapon.properties[0].rangeFeet.long = 1; },
    item => { item.ordinaryWeapon.properties.push({key: 'versatile'}); },
    item => { item.ordinaryWeapon.properties.push(item.ordinaryWeapon.properties[0]); },
  ]) {
    const card = structuredClone(sample);
    edit(card.item);
    assert.throws(() => validateCatalog({schemaVersion: 1, entries: [card]}), {status: 422});
  }
});

test('ordinary weapons are discoverable alongside magic weapons without acquiring a magic rarity', t => {
  const store = openStore(':memory:');
  t.after(() => store.close());
  store.catalog.installBundled({version: store.catalog.previewBundled().version});
  assert.equal(store.catalog.importEntries(pack, {apply: true}).added, 37);
  assert.equal(store.catalog.importEntries(pack, {apply: true}).unchanged, 37);
  for (const card of cards) {
    for (const q of [card.name.ru, card.name.en]) {
      const result = store.catalog.search(query({q, kind: 'item', itemType: 'weapon'}));
      assert.ok(result.entries.some(({id}) => id === card.id), q);
    }
    assert.deepEqual(store.catalog.lookup(query({id: card.id})).entry, card);
  }
  const ordinary = new Set(cards.map(({id}) => id));
  const result = store.catalog.search(query({kind: 'item', itemType: 'weapon', rarity: 'rare'}));
  assert.ok(result.entries.length > 0);
  assert.ok(result.entries.every(({id}) => !ordinary.has(id)));
});

test('protected v15 and v16 transfers preserve ordinary weapons, reject a forged card, and replay exactly', t => {
  const store = openStore(':memory:');
  t.after(() => store.close());
  store.catalog.importEntries(pack, {apply: true});
  const initial = store.read();
  const userId = 'weapon-transfer-fixture';
  store.access.apply({
    action: 'bootstrap-owner', userId, displayName: 'Weapon transfer fixture',
    campaignId: initial.context.campaignId, characterId: initial.context.characterId,
  });
  const reader = store.forUser(userId, 'weapon-transfer-view');
  const writer = store.forUser(userId, 'weapon-transfer-view', {write: true});
  const selected = ['blowgun', 'net', 'sling'].map(get);
  for (const card of selected) {
    const request = {mutationId: randomUUID(), expectedRevision: writer.read().revision,
      characterId: initial.context.characterId, catalogId: card.id, quantity: 1};
    writer.addInventory(request);
    assert.equal(writer.addInventory(request).replayed, true);
  }
  assert.deepEqual(reader.read().state, initial.state);
  assert.deepEqual(reader.read().characterStats, initial.characterStats);
  for (const version of [15, 16]) {
    const file = reader.exportActive(version);
    assert.deepEqual(file.catalog.entries, selected);
    const request = {mutationId: randomUUID(), expectedRevision: writer.read().revision, destination: 'new-campaign', file};
    const forged = structuredClone(request);
    forged.file.catalog.entries[0].item.ordinaryWeapon.damage.value = 2;
    assert.throws(() => writer.importActive(forged), {status: 403});
    const result = writer.importActive(request);
    assert.equal(writer.importActive(request).replayed, true);
    assert.notEqual(result.context.characterId, initial.context.characterId);
    assert.deepEqual(reader.exportActive(version).catalog, file.catalog);
    assert.deepEqual(reader.read().characterStats, initial.characterStats);
  }
});
