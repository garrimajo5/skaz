import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';

const pack=JSON.parse(readFileSync(new URL('../catalog/legacy-2014-frozen-sick-frigid-vials.json',import.meta.url),'utf8'));
const [vials]=validateCatalog(pack);
const diseaseId='legacy:2014:mechanic:wildemount-frozen-sick-frigid-woe';
const lookup=(store,id)=>store.catalog.lookup(new URLSearchParams({id}));

test('the two explicit vial triggers keep the throw radius separate from the direct touch',()=>{
 const [throwing,touch]=vials.text.split('\n\n');
 assert.match(throwing,/действием бросить.*до 20 футов.*При ударе он разбивается и выпускает облако спор.*каждое существо в пределах 5 футов.*Телосложения СЛ 11.*При провале/u);
 assert.match(touch,/рассказывают Ирвену правду о флаконе.*завёрнутым в ткань.*Непосредственное касание этого флакона.*Телосложения СЛ 11.*При провале.*дни от заражения/u);
 assert.doesNotMatch(touch,/5 футов/u);
});

test('the reviewed vial reference preserves the original disease and does not change the campaign',t=>{
 const store=openStore(':memory:');
 t.after(()=>store.close());
 store.catalog.installBundled({version:store.catalog.previewBundled().version});
 const before=store.read();
 const disease=JSON.parse(readFileSync(new URL('../catalog/legacy-2014-frozen-sick-frigid-woe.json',import.meta.url),'utf8'));
 store.catalog.importEntries(disease,{apply:true,withBundledLinks:true});
 const diseaseBefore=lookup(store,diseaseId);
 assert.equal(store.catalog.importEntries(pack,{apply:true,withBundledLinks:true}).added,1);
 assert.equal(store.catalog.importEntries(pack,{apply:true}).unchanged,1);
 const {entry,related}=lookup(store,vials.id);
 assert.ok(isReviewedCatalogEntry(entry));
 assert.deepEqual(related.map(link=>link.id).sort(),[diseaseId,'srd51:2014:mechanic:saving-throws'].sort());
 for(const q of Object.values(vials.name)){
  const {entries}=store.catalog.search(new URLSearchParams({q,kind:'mechanic',mechanicCategory:'exploration'}));
  assert.ok(entries.some(result=>result.id===vials.id));
 }
 assert.deepEqual(lookup(store,diseaseId),diseaseBefore);
 assert.deepEqual(store.read(),before);
});
