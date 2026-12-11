import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';

const read=file=>JSON.parse(readFileSync(new URL('../catalog/'+file,import.meta.url),'utf8'));
const pack=read('srd51-trade-and-services-rules.json');
const cards=validateCatalog(pack);
const get=slug=>cards.find(({id})=>id==='srd51:2014:mechanic:'+slug);
const query=values=>new URLSearchParams(values);

test('the five trade and service references keep all source prices and meaningful unknowns',()=>{
 assert.equal(cards.length,5);
 const proposal=read('equipment-unit-proposals-2014.json');
 const services=read('srd51-service-conditions-2014.json');
 const lifestyle=read('srd51-lifestyle-conditions-2014.json');
 const trade=proposal.records.filter(r=>r.unitKind==='barter-row');
 const meals=proposal.records.filter(r=>r.sourceSection==='Food, Drink, and Lodging');
 const groups=[
  [get('trade-goods'),trade,1],
  [get('lifestyle-expenses'),lifestyle.records,3],
  [get('food-drink-and-lodging'),meals,1],
  [get('services'),services.services,1],
 ];
 const coins={gp:'зм',sp:'см',cp:'мм'};
 for(const [card,records,index] of groups){
  const lines=card.text.split('\n\n')[index].split('\n');
  assert.equal(lines.length,records.length,card.id);
  for(const [i,{pricing}] of records.entries()){
   const value=pricing.mode==='not-priced'?'ставка не указана':(pricing.mode==='minimum'?'от ':'')+pricing.amount+' '+coins[pricing.currency];
   assert.ok(lines[i].includes(value),card.id+' '+i+' '+value);
  }
 }
 const tradeRows=get('trade-goods').text.split('\n\n')[1].split('\n');
 for(const [i,row] of trade.entries()){
  const options=tradeRows[i].split(' — ')[1].split(' или ');
  assert.equal(options.length,row.alternatives.length);
  for(const [index,option] of options.entries()){
   const unit={lb:'1 фнт ',animal:'1 ','square-yard':'1 кв. ярд '}[row.alternatives[index].unit];
   assert.ok(option.startsWith(unit),option);
  }
 }
 assert.equal(trade.flatMap(r=>r.alternatives).length,23);
 assert.equal(groups.reduce((sum,[,rows])=>sum+rows.length,0),47);
 assert.match(get('services').text,/Экипаж в городе — 1 мм\./);
 assert.match(get('services').text,/Квалифицированный наёмник — от 2 зм в день\./);
 assert.match(get('lifestyle-expenses').text,/Аристократический — от 10 зм в день\./);
 assert.ok(get('spellcasting-services').text.includes(services.spellcastingServices.summaryRu));
 for(const card of cards)assert.ok(isReviewedCatalogEntry(card));
});

test('the five summaries open their related rules and spell examples without gameplay writes',t=>{
 const store=openStore(':memory:');
 t.after(()=>store.close());
 store.catalog.installBundled({version:store.catalog.previewBundled().version});
 const before=store.read();
 store.catalog.importEntries(read('srd51-transport-rules.json'),{apply:true});
 assert.equal(store.catalog.importEntries(pack,{apply:true}).added,5);
 assert.equal(store.catalog.importEntries(pack,{apply:true}).unchanged,5);
 for(const card of cards){
  for(const q of Object.values(card.name))
   assert.ok(store.catalog.search(query({kind:'mechanic',q})).entries.some(({id})=>id===card.id));
  const result=store.catalog.lookup(query({id:card.id}));
  assert.deepEqual(result.entry,card);
  assert.deepEqual(result.related.map(({id})=>id).sort(),card.links);
 }
 assert.deepEqual(store.read(),before);
});