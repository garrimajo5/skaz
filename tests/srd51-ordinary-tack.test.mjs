import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';

const read=file=>JSON.parse(readFileSync(new URL('../catalog/'+file,import.meta.url),'utf8'));
const pack=read('srd51-ordinary-tack.json');
const cards=validateCatalog(pack);
const guide='srd51:2014:mechanic:tack-and-drawn-vehicles';
const query=values=>new URLSearchParams(values);

test('the six independent tack items preserve the table price and weight and the two scoped saddle rules',()=>{
 const rows=read('srd51-transport-parameters-2014.json').records.filter(row=>row.unitKind==='item');
 assert.equal(cards.length,6);
 assert.deepEqual(cards.map(({id})=>id),rows.map(({proposedUnitId})=>proposedUnitId));
 for(const [index,card] of cards.entries()){
  const row=rows[index];
  assert.equal(card.name.en,row.nameEn);
  assert.ok(card.source.url.endsWith('#page='+row.sourcePage));
  assert.deepEqual(card.links,[guide]);
  assert.deepEqual(card.item.ordinaryGear,{priceCp:row.pricing.amount*100,weightLb:row.parameters.weight.value,fillState:'not-specified'});
  assert.ok(isReviewedCatalogEntry(card));
 }
 assert.match(cards.find(x=>x.id.endsWith(':exotic-saddle')).text,/для водного или летающего скакуна требуется экзотическое седло/);
 assert.match(cards.find(x=>x.id.endsWith(':military-saddle')).text,/преимущество на проверку.*остаться в седле/);
});

test('one saddle can be added and moved without applying its effects or adding a mount',t=>{
 const store=openStore(':memory:');
 t.after(()=>store.close());
 store.catalog.installBundled({version:store.catalog.previewBundled().version});
 store.catalog.importEntries(read('srd51-transport-rules.json'),{apply:true});
 assert.equal(store.catalog.importEntries(pack,{apply:true}).added,6);
 assert.equal(store.catalog.importEntries(pack,{apply:true}).unchanged,6);
 for(const card of cards){
  for(const q of Object.values(card.name))
   assert.ok(store.catalog.search(query({kind:'item',itemType:'gear',q})).entries.some(({id})=>id===card.id));
  const result=store.catalog.lookup(query({id:card.id}));
  assert.deepEqual(result.entry,card);
  assert.deepEqual(result.related.map(({id})=>id),[guide]);
 }
 const initial=store.read(), userId='ordinary-tack-qa', card=cards.find(x=>x.id.endsWith(':military-saddle'));
 store.access.apply({
  action:'bootstrap-owner',userId,displayName:'Tack fixture',
  campaignId:initial.context.campaignId,characterId:initial.context.characterId,
 });
 const actor=store.forUser(userId,'ordinary-tack-qa',{write:true});
 const add={mutationId:randomUUID(),expectedRevision:actor.read().revision,characterId:initial.context.characterId,catalogId:card.id,quantity:1};
 actor.addInventory(add);
 assert.equal(actor.addInventory(add).replayed,true);
 assert.deepEqual(actor.read().state,initial.state);
 const file=actor.exportActive(16);
 assert.ok(file.catalog.entries.some(({id})=>id===guide));
 const request={mutationId:randomUUID(),expectedRevision:actor.read().revision,destination:'new-campaign',file};
 actor.importActive(request);
 assert.equal(actor.importActive(request).replayed,true);
 assert.deepEqual(actor.inventory().entries.map(({entry})=>entry),[card]);
 assert.deepEqual(actor.read().state,initial.state);
});