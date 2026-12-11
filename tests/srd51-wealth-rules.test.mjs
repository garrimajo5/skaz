import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import Wallet from '../client/coin-wallet.js';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';

const read=file=>JSON.parse(readFileSync(new URL('../catalog/'+file,import.meta.url),'utf8'));
const pack=read('srd51-wealth-rules.json');
const cards=validateCatalog(pack);
const query=values=>new URLSearchParams(values);

test('the 2014 exchange reference agrees with the existing wallet calculation for every denomination',()=>{
 const coins=cards.find(({id})=>id.endsWith(':coinage'));
 const copper=denomination=>Wallet.balance(denomination==='gp'?1:0,
  Object.fromEntries(Wallet.extraKinds.map(coin=>[coin,Number(coin===denomination)]))).totalCopper;
 for(const [from,to,amount,phrase] of [
  ['sp','cp',10,'10 медным'],
  ['ep','sp',5,'5 серебряным'],
  ['gp','sp',10,'10 серебряным'],
  ['gp','ep',2,'2 электрумовым'],
  ['pp','gp',10,'10 золотым'],
 ]){
  assert.equal(copper(from),copper(to)*amount);
  assert.ok(coins.text.includes(phrase),phrase);
 }
 assert.match(coins.text,/50 монет весят 1 фунт/);
});

test('both wealth references keep conditional sale rules and resolve internal materials without a gameplay write',t=>{
 const store=openStore(':memory:');
 t.after(()=>store.close());
 store.catalog.installBundled({version:store.catalog.previewBundled().version});
 const before=store.read();
 for(const file of ['srd51-transport-rules.json','srd51-trade-and-services-rules.json'])
  store.catalog.importEntries(read(file),{apply:true});
 assert.equal(store.catalog.importEntries(pack,{apply:true}).added,2);
 assert.equal(store.catalog.importEntries(pack,{apply:true}).unchanged,2);
 for(const card of cards){
  assert.ok(isReviewedCatalogEntry(card));
  assert.ok(card.source.url.endsWith('#page=62'));
  for(const q of Object.values(card.name))
   assert.ok(store.catalog.search(query({kind:'mechanic',q})).entries.some(({id})=>id===card.id));
  const result=store.catalog.lookup(query({id:card.id}));
  assert.deepEqual(result.entry,card);
  assert.deepEqual(result.related.map(({id})=>id).sort(),card.links);
 }
 const sale=cards.find(({id})=>id.endsWith(':selling-treasure')).text;
 assert.match(sale,/в хорошем состоянии на рынке обычно продают за половину цены/);
 assert.match(sale,/торговые товары сохраняют полную стоимость/);
 assert.match(sale,/если найдётся покупатель/);
 assert.match(sale,/Оружие и доспехи, которыми пользовались чудовища, редко годятся для продажи/);
 assert.match(sale,/магические предметы и заклинания обычно отсутствуют, за исключением нескольких распространённых магических предметов/);
 assert.deepEqual(store.read(),before);
});