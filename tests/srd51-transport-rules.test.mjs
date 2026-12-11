import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack=read('srd51-transport-rules.json');
const cards=validateCatalog(pack);
const source=read('srd51-transport-parameters-2014.json');
const query=values=>new URLSearchParams(values);

test('the three transport references keep 28 source prices and measurements and the seven scoped rules',()=>{
 assert.equal(cards.length,3);
 const coins={gp:'зм',sp:'см',cp:'мм'};
 for(const card of cards){
  const records=source.records.filter(row=>row.sourceSection===card.name.en);
  const rows=card.text.split('\n\n')[1].split('\n');
  assert.equal(rows.length,records.length,card.id);
  for(const [index,record] of records.entries()){
   const row=rows[index];
   const {pricing,parameters}=record;
   const facts=row.split(' — ')[1];
   assert.ok(facts,record.nameEn);
   if(pricing.mode==='multiplier'){
    assert.match(facts,/цена ×4, вес ×2/);
    continue;
   }
   assert.ok(facts.startsWith(pricing.amount+' '+coins[pricing.currency]),record.nameEn);
   for(const [key,data] of Object.entries(parameters)){
    if(data.value===null)assert.match(facts,/вес не указан/);
    else{
     const unit={ft:'фт',lb:'фнт',mph:'мили/ч'}[data.unit];
     const value=String(data.value).replace('.',',')+' '+unit;
     assert.ok(facts.includes(value),record.nameEn+' '+key+' '+value);
    }
   }
  }
  assert.ok(isReviewedCatalogEntry(card));
 }
 for(const rule of source.rules){
  if(rule.id==='exotic-saddle'){
   assert.match(cards[1].text,/По обычному правилу для водного или летающего скакуна требуется экзотическое седло/);
   continue;
  }
  assert.ok(cards.some(card=>card.text.includes(rule.summaryRu)),rule.id);
 }
 assert.equal(cards[0].text.match(/Осёл или мул/g)?.length,1);
});

test('transport references resolve locally and keep stock creatures separate from purchase offers', t=>{
 const store=openStore(':memory:');
 t.after(()=>store.close());
 store.catalog.installBundled({version:store.catalog.previewBundled().version});
 assert.equal(store.catalog.importEntries(pack,{apply:true}).added,3);
 assert.equal(store.catalog.importEntries(pack,{apply:true}).unchanged,3);
 for(const card of cards){
  const {entry,related}=store.catalog.lookup(query({id:card.id}));
  assert.deepEqual(entry,card);
  assert.deepEqual(related.map(({id})=>id).sort(),card.links);
  assert.ok(store.catalog.search(query({kind:'mechanic',q:card.name.ru})).entries.some(({id})=>id===card.id));
 }
 const mule=store.catalog.lookup(query({id:'srd51:2014:monster:mule'})).entry;
 assert.equal(mule.kind,'monster');
 assert.equal(mule.monster.speed.walk,40);
 assert.equal(mule.item,undefined);
});