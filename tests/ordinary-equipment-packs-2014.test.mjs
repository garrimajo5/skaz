import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('srd51-ordinary-equipment-packs.json');
const cards = validateCatalog(pack);
const query = values => new URLSearchParams(values);

test('the seven SRD starting equipment packs keep prices and exact links without inferred weight or identities', () => {
  const identities = read('srd51-equipment-pack-memberships.json').records;
  assert.equal(cards.length,7);
  assert.deepEqual(cards.map(({id}) => id),identities.map(({proposedCanonicalId}) => proposedCanonicalId));
  for (const [index, card] of cards.entries()) {
    const row = identities[index];
    assert.equal(card.name.en,row.nameEn);
    assert.ok(card.source.url.endsWith('#page=' + row.sourcePage));
    assert.deepEqual(card.item.ordinaryGear,{priceCp:row.listedCostGp * 100,weightLb:null,fillState:'not-specified'});
    assert.deepEqual(card.links,row.contents.flatMap(({candidateCatalogId}) => candidateCatalogId ? [candidateCatalogId] : []).sort());
    assert.ok(isReviewedCatalogEntry(card));
  }
  assert.equal(cards.flatMap(({links}) => links).length,56);
  assert.equal(identities.flatMap(({contents})=>contents.filter(row=>row.candidateCatalogId===null)).length,10);
  assert.match(cards[0].text,/1000 металлических шариков.*10 футов бечёвки.*50 футов пеньковой верёвки/);
  assert.match(cards[1].text,/бутылочка чернил.*5 листов бумаги/);
  assert.match(cards[5].text,/2 бруска благовоний.*облачение.*рацион на 2 дня/);
  assert.match(cards[6].text,/бутылочка чернил.*10 листов пергамента.*небольшой мешочек песка.*маленький нож/);
});

test('pack links resolve in the catalog and inventory stores one pack and copies its reviewed references on transfer', t => {
  const store = openStore(':memory:');
  t.after(() => store.close());
  store.catalog.installBundled({version:store.catalog.previewBundled().version});
  for (const file of ['srd51-ordinary-adventuring-gear.json','srd51-ordinary-tools.json'])
    store.catalog.importEntries(read(file),{apply:true});
  assert.equal(store.catalog.importEntries(pack,{apply:true}).added,7);
  assert.equal(store.catalog.importEntries(pack,{apply:true}).unchanged,7);
  for (const card of cards) {
    for (const q of [card.name.ru,card.name.en.replaceAll('’',"'")]) {
      const result=store.catalog.search(query({q,kind:'item',itemType:'gear'}));
      assert.ok(result.entries.some(({id})=>id===card.id),q);
    }
    const detail=store.catalog.lookup(query({id:card.id}));
    assert.deepEqual(detail.entry,card);
    assert.deepEqual(detail.related.map(({id})=>id).sort(),card.links);
  }
  const initial=store.read(), card=cards[0];
  const userId='equipment-pack-transfer';
  store.access.apply({
    action:'bootstrap-owner',userId,displayName:'Equipment pack transfer',
    campaignId:initial.context.campaignId,characterId:initial.context.characterId,
  });
  const actor=store.forUser(userId,'pack-view',{write:true});
  const add={mutationId:randomUUID(),expectedRevision:actor.read().revision,characterId:initial.context.characterId,catalogId:card.id,quantity:1};
  actor.addInventory(add);
  assert.equal(actor.addInventory(add).replayed,true);
  assert.deepEqual(actor.inventory().entries.map(({catalogId,quantity})=>({catalogId,quantity})),[{catalogId:card.id,quantity:1}]);
  assert.deepEqual(actor.read().state,initial.state);
  for (const version of [15,16]) {
    const file=actor.exportActive(version);
    const exported=new Set(file.catalog.entries.map(({id})=>id));
    for (const id of [card.id,...card.links])assert.ok(exported.has(id),id);
    const request={mutationId:randomUUID(),expectedRevision:actor.read().revision,destination:'new-campaign',file};
    actor.importActive(request);
    assert.equal(actor.importActive(request).replayed,true);
    assert.deepEqual(actor.inventory().entries.map(({entry})=>entry),[card]);
    assert.deepEqual(actor.read().state,initial.state);
  }
});