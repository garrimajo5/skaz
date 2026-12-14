import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';

const read = file=>JSON.parse(readFileSync(new URL('../catalog/'+file+'.json',import.meta.url),'utf8'));
const pack=read('legacy-2014-frozen-sick-croaker-treasure');
const [camp,chest]=validateCatalog(pack);

test('the Croaker Cave treasure keeps values, the fixed receipt and optional rescue clue distinct',()=>{
 assert.match(camp.text,/десять пустых спальников.*обыска всех спальников.*одну запечатанную бутылку.*25 зм/u);
 assert.match(chest.text,/15 зм.*25 зм.*шестью стрелами \+1.*50 зм/u);
 assert.match(chest.text,/415 мм, 234 см, 43 эм и 112 зм.*продала Ирвену Лиэлю.*100 зм/u);
 assert.match(chest.text,/не смогли расспросить ни Хулил, ни Рэйгрина.*может положить.*журнал или записки.*Весёлый дварф/u);
});

test('both treasure references keep the five links, installed arrow and game unchanged',t=>{
 const store=openStore(':memory:');
 t.after(()=>store.close());
 store.catalog.installBundled({version:store.catalog.previewBundled().version});
 store.catalog.importEntries(read('srd51-ordinary-adventuring-gear'),{apply:true});
 const arrow=read('srd51-frozen-sick-linked-weapons').entries.find(entry=>entry.id==='srd51:2014:item:arrows-plus-1');
 store.catalog.importEntries({schemaVersion:1,entries:[arrow]},{apply:true});
 const canonicalArrow=store.catalog.lookup(new URLSearchParams({id:arrow.id})).entry;
 store.catalog.importEntries(pack,{apply:true,withBundledLinks:true});
 assert.equal(store.catalog.importEntries(pack,{apply:true}).unchanged,2);

 const {campaignId,characterId}=store.read().context;
 const userId='synthetic-croaker-treasure';
 store.access.apply({action:'bootstrap-owner',userId,displayName:'Synthetic reader',campaignId,characterId});
 const reader=store.forUser(userId,'synthetic-croaker-treasure-window');
 const before=reader.read();

 assert.equal(pack.entries.reduce((count,row)=>count+row.links.length,0),5);
 for(const card of [camp,chest]){
  const {entry,related}=reader.catalog.lookup(new URLSearchParams({id:card.id}));
  assert.ok(isReviewedCatalogEntry(entry));
  assert.deepEqual(related.map(link=>link.id).sort(),[...card.links].sort());
  for(const q of Object.values(card.name)){
   const {entries}=reader.catalog.search(new URLSearchParams({q,kind:'mechanic',mechanicCategory:'exploration'}));
   assert.ok(entries.some(result=>result.id===card.id));
  }
 }
 assert.deepEqual(reader.catalog.lookup(new URLSearchParams({id:arrow.id})).entry,canonicalArrow);
 assert.deepEqual(reader.read(),before);
});
