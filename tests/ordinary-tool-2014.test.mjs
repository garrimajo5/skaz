import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('srd51-ordinary-tools.json');
const cards = validateCatalog(pack);
const get = id => cards.find(card => card.id === 'srd51:2014:item:' + id);
const query = values => new URLSearchParams(values);

test('the 35 SRD tools preserve exact identities, prices, and source weights', () => {
  const identities = read('tools-canonical-proposal-2014.json').records;
  const weights = new Map(read('srd51-gear-tool-weights-2014.json').records
    .filter(row => row.table === 'tools').map(row => [row.candidateItemId, row]));
  assert.equal(cards.length, 35);
  assert.deepEqual(cards.map(({id}) => id), identities.map(({proposedCanonicalId}) => proposedCanonicalId));
  for (const [index, card] of cards.entries()) {
    const row = identities[index], weight = weights.get(card.id);
    assert.deepEqual(card.name, {ru: row.observedName, en: row.nameEn});
    assert.equal(card.source.url.split('#').at(-1), 'page=' + weight.sourcePage);
    assert.equal(card.item.ordinaryTool.priceCp, row.costCp);
    assert.equal(card.item.ordinaryTool.weightLb, weight.weightLb);
    assert.ok(isReviewedCatalogEntry(card));
  }
  assert.deepEqual(cards.filter(r => r.item.ordinaryTool.weightLb === null).map(r => r.name.en).sort(), ['Dice set', 'Playing card set']);
  assert.deepEqual(Object.fromEntries(['artisan','gaming','musical','kit'].map(category =>
    [category, cards.filter(({item}) => item.ordinaryTool.category === category).length])),
  {artisan:17,gaming:2,musical:10,kit:6});
});

test('tool cards preserve the distinction between absent weight and zero and have no magic rarity', () => {
  for (const edit of [
    item => { item.rarity = 'common'; },
    item => { item.type = 'weapon'; },
    item => { item.attunement = true; },
    item => { item.ordinaryWeapon = {}; },
    item => { item.ordinaryTool.priceCp = -1; },
    item => { delete item.ordinaryTool.weightLb; },
    item => { item.ordinaryTool.category = 'wrong'; },
  ]) {
    const card = structuredClone(get('dice-set'));
    edit(card.item);
    assert.throws(() => validateCatalog({schemaVersion: 1, entries: [card]}), {status: 422});
  }
});

test('published tools can be filtered, added, and moved with the hero without granting proficiency', t => {
  const store = openStore(':memory:');
  t.after(() => store.close());
  store.catalog.installBundled({version: store.catalog.previewBundled().version});
  assert.equal(store.catalog.importEntries(pack, {apply:true}).added, 35);
  assert.equal(store.catalog.importEntries(pack, {apply:true}).unchanged, 35);
  for (const card of cards) {
    for (const q of [card.name.ru, card.name.en.replaceAll('’',"'")]) {
      const result = store.catalog.search(query({q,kind:'item',itemType:'tool'}));
      assert.ok(result.entries.some(({id}) => id === card.id), q);
    }
    assert.deepEqual(store.catalog.lookup(query({id: card.id})).entry, card);
  }
  const initial = store.read();
  const userId = 'tool-transfer-fixture';
  store.access.apply({
    action: 'bootstrap-owner', userId, displayName: 'Tool transfer fixture',
    campaignId: initial.context.campaignId, characterId: initial.context.characterId,
  });
  const reader = store.forUser(userId, 'tool-transfer-view');
  const writer = store.forUser(userId, 'tool-transfer-view', {write:true});
  assert.equal(reader.catalog.search(query({kind:'item',itemType:'tool',q:'редкая'})).entries.length,0);
  const card = get('thieves-tools');
  const add = {mutationId:randomUUID(), expectedRevision:writer.read().revision,
    characterId:initial.context.characterId, catalogId:card.id, quantity:1};
  writer.addInventory(add);
  assert.equal(writer.addInventory(add).replayed,true);
  assert.deepEqual(reader.read().state,initial.state);
  assert.deepEqual(reader.read().characterStats,initial.characterStats);
  for (const version of [15,16]) {
    const file = reader.exportActive(version);
    assert.deepEqual(file.catalog.entries,[card]);
    const request = {mutationId:randomUUID(),expectedRevision:writer.read().revision,destination:'new-campaign',file};
    const forged = structuredClone(request);
    forged.file.catalog.entries[0].item.ordinaryTool.weightLb = 123;
    assert.throws(() => writer.importActive(forged),{status:403});
    writer.importActive(request);
    assert.equal(writer.importActive(request).replayed,true);
    assert.deepEqual(reader.exportActive(version).catalog,file.catalog);
    assert.deepEqual(reader.read().characterStats,initial.characterStats);
  }
});
