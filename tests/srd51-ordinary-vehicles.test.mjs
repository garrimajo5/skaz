import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';

const read=file=>JSON.parse(readFileSync(new URL('../catalog/'+file,import.meta.url),'utf8'));
const pack=read('srd51-ordinary-vehicles.json');
const cards=validateCatalog(pack);
const get=slug=>cards.find(({id})=>id==='srd51:2014:vehicle:'+slug);
const query=values=>new URLSearchParams(values);

test('the eleven vehicles keep canonical IDs, source prices, weights, speeds, and referenced vehicle rules',()=>{
 const rows=read('srd51-transport-parameters-2014.json').records.filter(row=>row.unitKind==='vehicle');
 assert.equal(cards.length,11);
 assert.deepEqual(cards.map(({id})=>id),rows.map(({proposedUnitId})=>proposedUnitId));
 for(const [index,card] of cards.entries()){
  const row=rows[index];
  const water=row.sourceSection==='Waterborne Vehicles';
  assert.equal(card.name.en,row.nameEn);
  assert.ok(card.source.url.endsWith('#page='+row.sourcePage));
  assert.deepEqual(card.links,['srd51:2014:mechanic:'+(water?'waterborne-vehicles':'tack-and-drawn-vehicles')]);
  assert.deepEqual(card.item.ordinaryVehicle,{
   category:water?'water':'land',
   priceCp:row.pricing.amount*100,
   weightLb:row.parameters.weight?.value??null,
   speedMph:row.parameters.speed?.value??null,
  });
  assert.ok(isReviewedCatalogEntry(card));
 }
 assert.equal(cards.filter(card=>card.item.ordinaryVehicle.weightLb===null).length,5);
 assert.equal(cards.filter(card=>card.item.ordinaryVehicle.speedMph===null).length,5);
 assert.equal(get('rowboat').item.ordinaryVehicle.speedMph,1.5);
 assert.equal(get('rowboat').item.ordinaryVehicle.weightLb,100);
});

test('vehicle validation preserves unknown and zero values and rejects mixed or malformed facts',()=>{
 const boat=structuredClone(get('rowboat'));
 boat.item.ordinaryVehicle.speedMph=0;
 boat.item.ordinaryVehicle.weightLb=0;
 const [{item}]=validateCatalog({schemaVersion:1,entries:[boat]});
 assert.equal(item.ordinaryVehicle.speedMph,0);
 assert.equal(item.ordinaryVehicle.weightLb,0);
 for(const edit of [
  item=>{item.type='gear';},
  item=>{item.rarity='common';},
  item=>{item.attunement=true;},
  item=>{item.ordinaryGear={};},
  item=>{item.ordinaryVehicle.category=['water'];},
  item=>{item.ordinaryVehicle.priceCp=-1;},
  item=>{item.ordinaryVehicle.speedMph='1.5';},
  item=>{item.ordinaryVehicle.weightLb=-1;},
  item=>{delete item.ordinaryVehicle.weightLb;},
  item=>{delete item.ordinaryVehicle.speedMph;},
 ]){
  const card=structuredClone(get('rowboat'));
  edit(card.item);
  assert.throws(()=>validateCatalog({schemaVersion:1,entries:[card]}),{status:422});
 }
});

test('search, inventory replay and protected v15 and v16 preserve a vehicle and its guides without changing game state',t=>{
 const store=openStore(':memory:');
 t.after(()=>store.close());
 store.catalog.installBundled({version:store.catalog.previewBundled().version});
 store.catalog.importEntries(read('srd51-transport-rules.json'),{apply:true});
 assert.equal(store.catalog.importEntries(pack,{apply:true}).added,11);
 assert.equal(store.catalog.importEntries(pack,{apply:true}).unchanged,11);
 for(const card of cards){
  for(const q of Object.values(card.name))
   assert.ok(store.catalog.search(query({kind:'item',itemType:'vehicle',q})).entries.some(({id})=>id===card.id));
  const result=store.catalog.lookup(query({id:card.id}));
  assert.deepEqual(result.entry,card);
  assert.deepEqual(result.related.map(({id})=>id),card.links);
 }
 assert.throws(()=>store.catalog.search(query({kind:'artifact',itemType:'vehicle'})),{status:400});
 const initial=store.read(), userId='ordinary-vehicle-qa', card=get('rowboat');
 store.access.apply({
  action:'bootstrap-owner',userId,displayName:'Vehicle fixture',
  campaignId:initial.context.campaignId,characterId:initial.context.characterId,
 });
 const actor=store.forUser(userId,'ordinary-vehicle-qa',{write:true});
 const add={mutationId:randomUUID(),expectedRevision:actor.read().revision,characterId:initial.context.characterId,catalogId:card.id,quantity:1};
 actor.addInventory(add);
 assert.equal(actor.addInventory(add).replayed,true);
 assert.deepEqual(actor.read().state,initial.state);
 assert.deepEqual(actor.read().characterStats,initial.characterStats);
 for(const version of [15,16]) {
  const file=actor.exportActive(version);
  assert.ok(file.catalog.entries.some(({id})=>id===card.links[0]));
  const request={mutationId:randomUUID(),expectedRevision:actor.read().revision,destination:'new-campaign',file};
  const forged=structuredClone(request);
  forged.file.catalog.entries.find(({id})=>id===card.id).item.ordinaryVehicle.speedMph=10;
  assert.throws(()=>actor.importActive(forged),{status:403});
  actor.importActive(request);
  assert.equal(actor.importActive(request).replayed,true);
  assert.deepEqual(actor.inventory().entries.map(({entry})=>entry),[card]);
  assert.deepEqual(actor.read().state,initial.state);
 }
});