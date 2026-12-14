import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';

const loadPack=name=>JSON.parse(readFileSync(new URL('../catalog/'+name+'.json',import.meta.url),'utf8'));
const pack=loadPack('legacy-2014-frozen-sick-croaker-common');
const [terrain]=validateCatalog(pack);
const lookup=(store,id)=>store.catalog.lookup(new URLSearchParams({id}));
const poolId='legacy:2014:mechanic:wildemount-frozen-sick-croaker-pools';

test('Croaker Cave preserves the separate ceiling, climbing and lighting conditions',()=>{
 assert.match(terrain.text,/10 футов.*под сталактитами остаётся 8 футов/u);
 assert.match(terrain.text,/Силы \(Атлетика\) СЛ 12/u);
 assert.match(terrain.text,/нет источников света, кроме пещеры Хулил \(C6\).*тёмного зрения.*C1 бывает тусклый свет днём и ясной лунной ночью/u);
 assert.doesNotMatch(terrain.text,/Телосложения|истощения/u);
});

test('common cave terrain is searchable, with exact rules and no changes elsewhere',t=>{
 const store=openStore(':memory:');
 t.after(()=>store.close());
 store.catalog.installBundled({version:store.catalog.previewBundled().version});
 const pool=loadPack('legacy-2014-frozen-sick-terrain-hazards').entries.find(entry=>entry.id===poolId);
 const fire=loadPack('legacy-2014-frozen-sick-croaker-cave-hazards').entries.find(entry=>entry.id==='legacy:2014:mechanic:wildemount-frozen-sick-hulil-cavern-campfire');
 store.catalog.importEntries({schemaVersion:1,entries:[pool,fire]},{apply:true,withBundledLinks:true});
 const {campaignId,characterId}=store.read().context;
 const userId='synthetic-croaker-common';
 store.access.apply({action:'bootstrap-owner',userId,displayName:'Synthetic fixture',campaignId,characterId});
 const reader=store.forUser(userId,'synthetic-croaker-common-view');
 const before=reader.read();
 const pools=lookup(reader,poolId);
 assert.equal(store.catalog.importEntries(pack,{apply:true,withBundledLinks:true}).added,1);
 assert.equal(store.catalog.importEntries(pack,{apply:true}).unchanged,1);
 const {entry,related}=lookup(reader,terrain.id);
 assert.ok(isReviewedCatalogEntry(entry));
 assert.deepEqual(related.map(link=>link.id).sort(),[...terrain.links].sort());
 for(const q of Object.values(terrain.name)){
  const {entries}=reader.catalog.search(new URLSearchParams({q,kind:'mechanic',mechanicCategory:'exploration'}));
  assert.ok(entries.some(result=>result.id===terrain.id));
 }
 assert.deepEqual(lookup(reader,poolId),pools);
 assert.deepEqual(reader.read(),before);
});
