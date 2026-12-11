import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';

const read=file=>JSON.parse(readFileSync(new URL('../catalog/'+file,import.meta.url),'utf8'));
const pack=read('srd51-carrying-and-travel-rules.json');
const cards=validateCatalog(pack);
const get=slug=>cards.find(({id})=>id==='srd51:2014:mechanic:'+slug);
const query=values=>new URLSearchParams(values);

test('the two guides retain the scoped rule conditions and separate the optional encumbrance variant',()=>{
 const carrying=get('carrying-capacity'), variant=get('encumbrance-variant');
 assert.match(carrying.text,/до 15 фунтов за каждый пункт Силы/);
 assert.match(carrying.text,/толкания, волочения или подъёма.*30 фунтов за пункт Силы/);
 assert.match(carrying.text,/При толкании или волочении груза тяжелее переносимого предела скорость снижается до 5 футов/);
 assert.match(carrying.text,/выше Среднего удваивает оба предела.*Крошечного существа оба предела вдвое меньше/);
 assert.match(variant.text,/вариант применяется по договорённости.*колонку «Сила» в таблице доспехов игнорируют/);
 assert.match(variant.text,/в фунтах превышает 5 × Сила, это снижает скорость на 10 футов/);
 assert.match(variant.text,/тяжелее 10 × Сила до предела грузоподъёмности включительно скорость вместо этого уменьшается на 20 футов/);
 assert.match(variant.text,/проверки характеристик, броски атаки и спасброски.*Силы, Ловкости или Телосложения.*с помехой/);
 assert.deepEqual(cards.map(card=>card.source.url.split('#').at(-1)),['page=79','page=80']);
});

test('two carrying guides use the existing travel reference without a duplicate',t=>{
 const store=openStore(':memory:');
 t.after(()=>store.close());
 store.catalog.installBundled({version:store.catalog.previewBundled().version});
 const before=store.read();
 const stockTravel=store.catalog.lookup(query({id:'srd51:2014:mechanic:mounts-vehicles'})).entry;
 store.catalog.importEntries(read('srd51-transport-rules.json'),{apply:true});
 assert.equal(store.catalog.importEntries(pack,{apply:true}).added,2);
 assert.equal(store.catalog.importEntries(pack,{apply:true}).unchanged,2);
 for(const card of cards){
  assert.ok(isReviewedCatalogEntry(card));
  for(const q of Object.values(card.name))
   assert.ok(store.catalog.search(query({kind:'mechanic',q})).entries.some(({id})=>id===card.id));
  const result=store.catalog.lookup(query({id:card.id}));
  assert.deepEqual(result.entry,card);
  assert.deepEqual(result.related.map(({id})=>id).sort(),card.links);
 }
 const travel=store.catalog.search(query({kind:'mechanic',q:'Mounts and Vehicles'})).entries
  .filter(entry=>entry.name.en==='Mounts and Vehicles');
 assert.deepEqual(travel,[stockTravel]);
 assert.deepEqual(store.read(),before);
});