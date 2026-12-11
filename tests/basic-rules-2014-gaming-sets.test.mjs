import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';

const read=file=>JSON.parse(readFileSync(new URL('../catalog/'+file,import.meta.url),'utf8'));
const pack=read('basic-rules-2014-gaming-sets.json');
const cards=validateCatalog(pack);
const query=values=>new URLSearchParams(values);

test('the two Basic Rules 2014 sets retain the existing observed identities, prices and source weights',()=>{
 const mapped=read('equipment-identity-reconciliation.json').records.filter(row=>row.primarySource==='Basic Rules (2014)');
 assert.deepEqual(cards.map(({id})=>id).sort(),mapped.map(({proposedCanonicalId})=>proposedCanonicalId).sort());
 assert.deepEqual(cards.map(card=>[card.id,card.source.url,card.item.ordinaryTool]),[
  ['basic-rules:2014:item:dragonchess-set','https://www.dndbeyond.com/equipment/190-dragonchess-set',{category:'gaming',priceCp:100,weightLb:0.5}],
  ['basic-rules:2014:item:three-dragon-ante-set','https://www.dndbeyond.com/equipment/189-three-dragon-ante-set',{category:'gaming',priceCp:100,weightLb:null}],
 ]);
 assert.ok(cards.every(card=>card.source.usage==='original-summary'&&isReviewedCatalogEntry(card)));
 for(const card of cards)assert.match(card.text,/к проверкам характеристик во время игры этим набором/);
});

test('both games can be found and transferred as tools without granting proficiency',t=>{
 const store=openStore(':memory:');
 t.after(()=>store.close());
 store.catalog.installBundled({version:store.catalog.previewBundled().version});
 assert.equal(store.catalog.importEntries(pack,{apply:true}).added,2);
 assert.equal(store.catalog.importEntries(pack,{apply:true}).unchanged,2);
 const initial=store.read(),userId='gaming-sets-review';
 store.access.apply({
  action:'bootstrap-owner',userId,displayName:'Gaming sets fixture',
  campaignId:initial.context.campaignId,characterId:initial.context.characterId,
 });
 const actor=store.forUser(userId,'gaming-sets-review',{write:true});
 for(const card of cards){
  for(const q of Object.values(card.name))
   assert.ok(actor.catalog.search(query({kind:'item',itemType:'tool',q})).entries.some(({id})=>id===card.id));
  const add={mutationId:randomUUID(),expectedRevision:actor.read().revision,characterId:initial.context.characterId,catalogId:card.id,quantity:1};
  actor.addInventory(add);
  assert.equal(actor.addInventory(add).replayed,true);
 }
 const file=actor.exportActive(16);
 assert.deepEqual(file.catalog.entries,cards);
 const request={mutationId:randomUUID(),expectedRevision:actor.read().revision,destination:'new-campaign',file};
 actor.importActive(request);
 assert.equal(actor.importActive(request).replayed,true);
 assert.deepEqual(actor.exportActive(16).catalog,file.catalog);
 assert.deepEqual(actor.read().state,initial.state);
 assert.deepEqual(actor.read().characterStats,initial.characterStats);
});