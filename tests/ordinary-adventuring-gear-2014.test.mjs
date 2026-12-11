import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('srd51-ordinary-adventuring-gear.json');
const cards = validateCatalog(pack);
const potionId = 'srd51:2014:item:potion-of-healing';
const get = id => cards.find(card => card.id === 'srd51:2014:item:' + id);
const query = values => new URLSearchParams(values);

test('the 98 SRD gear cards match reviewed identity, price, weight, text and capacity evidence', () => {
  const identities = read('gear-canonical-proposal-2014.json').records.filter(row => row.proposedCanonicalId !== potionId);
  const weights = new Map(read('srd51-gear-tool-weights-2014.json').records
    .filter(row => row.table === 'gear').map(row => [row.candidateItemId, row]));
  const capacities = new Map(read('srd51-container-capacities-2014.json').records.map(row => [row.candidateItemId, row]));
  const rules = new Map(read('srd51-adventuring-gear-conditions-2014.json').records
    .flatMap(row => row.candidateItemIds.map(id => [id, row])));
  assert.equal(cards.length, 98);
  assert.deepEqual(cards.map(({id}) => id), identities.map(({proposedCanonicalId}) => proposedCanonicalId));
  for (const [index, card] of cards.entries()) {
    const row = identities[index], weight = weights.get(card.id), capacity = capacities.get(card.id), rule = rules.get(card.id);
    assert.deepEqual(card.name, {ru: row.observedName, en: row.nameEn});
    assert.equal(card.source.url.split('#').at(-1), 'page=' + (rule?.sourcePage ?? row.sourcePage));
    assert.deepEqual(card.item, {
      type: 'gear', attunement: false,
      ordinaryGear: {
        priceCp: row.costCp, weightLb: weight.weightLb, fillState: weight.fillState,
        ...(capacity ? {capacity:{relationship:capacity.relationship, dimensions:capacity.dimensions}} : {}),
      },
    });
    if (rule) assert.equal(card.text.replace(/(\d)к(?=\d)/g, '$1d'), rule.summaryRu);
    assert.ok(isReviewedCatalogEntry(card));
  }
  assert.equal(cards.filter(card => card.item.ordinaryGear.weightLb === null).length, 19);
  assert.equal(cards.filter(card => card.item.ordinaryGear.capacity).length, 13);
  assert.deepEqual(cards.filter(card => card.item.ordinaryGear.fillState === 'full').map(card => card.name.en), ['Waterskin']);
  assert.equal(get('waterskin').item.ordinaryGear.weightLb, 5);
});

test('gear validation preserves unknown and zero weights and rejects invalid or mixed metadata', () => {
  const paper = structuredClone(get('paper-sheet'));
  paper.item.ordinaryGear.weightLb = 0;
  assert.equal(validateCatalog({schemaVersion: 1, entries:[paper]})[0].item.ordinaryGear.weightLb, 0);
  assert.equal(get('paper-sheet').item.ordinaryGear.weightLb, null);
  for (const edit of [
    item => { item.rarity = 'common'; },
    item => { item.attunement = true; },
    item => { item.ordinaryTool = {}; },
    item => { item.ordinaryGear.priceCp = -1; },
    item => { delete item.ordinaryGear.weightLb; },
    item => { item.ordinaryGear.weightLb = null; },
    item => { item.ordinaryGear.fillState = 'empty'; },
    item => { item.ordinaryGear.capacity.relationship = 'paired-volume-and-weight'; },
    item => { item.ordinaryGear.capacity.relationship = ['single']; },
    item => { item.ordinaryGear.capacity.relationship = {toString:null}; },
    item => { item.ordinaryGear.capacity.dimensions[0].unit = 'litre'; },
    item => { item.ordinaryGear.capacity.dimensions[0].amount = 0; },
    item => { item.ordinaryGear.capacity.dimensions[0].content = {}; },
  ]) {
    const card = structuredClone(get('waterskin'));
    edit(card.item);
    assert.throws(() => validateCatalog({schemaVersion: 1, entries: [card]}), {status: 422});
  }
});

test('gear search, inventory replay and protected v15/v16 transfer preserve exact item facts', t => {
  const store = openStore(':memory:');
  t.after(() => store.close());
  store.catalog.installBundled({version: store.catalog.previewBundled().version});
  const lookup = id => store.catalog.lookup(query({id})).entry;
  const potion = lookup(potionId);
  assert.ok(potion.item.healing);
  assert.equal(store.catalog.importEntries(pack, {apply:true}).added, 98);
  assert.equal(store.catalog.importEntries(pack, {apply:true}).unchanged, 98);
  assert.deepEqual(lookup(potionId), potion);
  for (const card of cards) {
    for (const q of [card.name.ru, card.name.en.replaceAll('’',"'")]) {
      const result = store.catalog.search(query({q,kind:'item',itemType:'gear'}));
      assert.ok(result.entries.some(({id}) => id === card.id), q);
    }
    assert.deepEqual(lookup(card.id), card);
  }
  const initial = store.read();
  const userId = 'gear-transfer-fixture';
  store.access.apply({
    action: 'bootstrap-owner', userId, displayName: 'Gear transfer fixture',
    campaignId: initial.context.campaignId, characterId: initial.context.characterId,
  });
  const reader = store.forUser(userId, 'gear-transfer-view');
  const writer = store.forUser(userId, 'gear-transfer-view', {write:true});
  assert.equal(reader.catalog.search(query({kind:'item',itemType:'gear',q:'редкая'})).entries.length,0);
  const chosen = ['paper-sheet','waterskin'].map(get);
  for (const card of chosen) {
    const add = {mutationId:randomUUID(), expectedRevision:writer.read().revision,
      characterId:initial.context.characterId, catalogId:card.id, quantity:1};
    writer.addInventory(add);
    assert.equal(writer.addInventory(add).replayed,true);
  }
  assert.deepEqual(reader.read().state,initial.state);
  assert.deepEqual(reader.read().characterStats,initial.characterStats);
  for (const version of [15,16]) {
    const file = reader.exportActive(version);
    assert.deepEqual(file.catalog.entries,chosen);
    const request = {mutationId:randomUUID(),expectedRevision:writer.read().revision,destination:'new-campaign',file};
    const forged = structuredClone(request);
    forged.file.catalog.entries[0].item.ordinaryGear.weightLb = 0;
    assert.throws(() => writer.importActive(forged),{status:403});
    writer.importActive(request);
    assert.equal(writer.importActive(request).replayed,true);
    assert.deepEqual(reader.exportActive(version).catalog,file.catalog);
    assert.deepEqual(reader.read().characterStats,initial.characterStats);
  }
});