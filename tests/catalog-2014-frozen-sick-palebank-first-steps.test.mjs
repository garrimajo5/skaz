import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';

const loadPack=name=>JSON.parse(readFileSync(new URL('../catalog/'+name+'.json',import.meta.url),'utf8'));
const pack=loadPack('legacy-2014-frozen-sick-palebank-first-steps');
const [request,equipment]=validateCatalog(pack);
const lookup=(reader,id)=>reader.catalog.lookup(new URLSearchParams({id}));

test('Elro offers the first group reward and leaves both investigation leads available',()=>{
 assert.match(request.text,/соглашаются выяснить причину болезни.*предлагает им 100 зм за расследование/u);
 assert.match(request.text,/обыска дома Ургона или разговора с Тулги/u);
 assert.doesNotMatch(request.text,/\b(?:200|1000)\b/u);
 assert.ok(request.links.includes(equipment.id));
});

test('Urgon has the five listed pieces and the size restriction stays scoped',()=>{
 assert.match(equipment.text,/посеребрённый молот, наборный доспех и объёмная одежда на меху, рассчитанные на дварфа\. Там же лежат крюк-кошка и закрытый фонарь/u);
 assert.doesNotMatch(equipment.text,/\b(?:100|200|1000)\b/u);
 assert.deepEqual(equipment.links,[
  'srd51:2014:item:maul','srd51:2014:mechanic:silvered-weapons',
  'srd51:2014:item:splint-armor','srd51:2014:item:grappling-hook','srd51:2014:item:hooded-lantern'
 ].sort());
});

test('Palebank records use checked catalog links without editing the protected game',t=>{
 const store=openStore(':memory:');
 t.after(()=>store.close());
 store.catalog.installBundled({version:store.catalog.previewBundled().version});
 store.catalog.importEntries(loadPack('srd51-ordinary-weapons'),{apply:true});
 const weapons=loadPack('srd51-frozen-sick-linked-weapons');
 const dagger=weapons.entries.find(entry=>entry.id==='srd51:2014:item:dagger-plus-1');
 store.catalog.importEntries({schemaVersion:1,entries:[dagger]},{apply:true});
 const {campaignId,characterId}=store.read().context;
 const userId='synthetic-palebank-first-steps';
 store.access.apply({action:'bootstrap-owner',userId,displayName:'Synthetic fixture',campaignId,characterId});
 const reader=store.forUser(userId,'synthetic-palebank-first-steps-view');
 const before=reader.readWithInventory();
 store.catalog.importEntries(pack,{apply:true,withBundledLinks:true});
 assert.equal(store.catalog.importEntries(pack,{apply:true}).unchanged,2);
 for(const card of [request,equipment]){
  const {entry,related}=lookup(reader,card.id);
  assert.deepEqual(entry,card);
  assert.ok(isReviewedCatalogEntry(entry));
  assert.deepEqual(related.map(link=>link.id).sort(),[...card.links].sort());
  for(const q of Object.values(card.name)){
   const {entries}=reader.catalog.search(new URLSearchParams({q,kind:'mechanic',mechanicCategory:'exploration'}));
   assert.ok(entries.some(result=>result.id===card.id));
  }
 }
 assert.deepEqual(reader.readWithInventory(),before);
});
