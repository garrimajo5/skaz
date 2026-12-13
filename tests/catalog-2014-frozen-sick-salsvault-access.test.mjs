import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {openStore} from '../server/store.mjs';
import {validateCatalog} from '../server/catalog.mjs';

const pack=JSON.parse(readFileSync(new URL('../catalog/legacy-2014-frozen-sick-salsvault-access.json',import.meta.url),'utf8'));
const [entrance,stone,robes]=validateCatalog(pack);
const lookup=(reader,id)=>reader.catalog.lookup(new URLSearchParams({id}));

test('Salsvault keeps the frozen entrance, inner locks and their owners separate',()=>{
 assert.match(entrance.source.url,/#SealedEntrance$/);
 assert.match(stone.source.url,/#SalsvaultFeatures$/);
 assert.match(entrance.text,/Силы СЛ 15.*10 дробящего урона или урона огнём.*дробящим уроном, два оживлённых доспеха из S3 переходят в S1/u);
 assert.doesNotMatch(entrance.text,/СЛ 18/u);
 assert.match(stone.text,/КД 17 и 27 хитов.*сопротивляются дробящему, колющему и рубящему урону.*Иммунитет к урону ядом и психическому урону/u);
 assert.match(stone.text,/инструментами вора.*Ловкости СЛ 15.*СЛ 18.*два мастер-ключа.*все двери Салсволта, второй все встроенные в пол сундуки/u);
 assert.ok(entrance.links.includes(stone.id)&&stone.links.includes(entrance.id));
});

test('intact Aeorian robes protect the wearer against the scoped inhabitants, until the wearer attacks',()=>{
 assert.match(robes.text,/Интеллекта \(История\) СЛ 12/u);
 assert.match(robes.text,/Зомби и конструкты Салсволта не нападают на персонажа в целых эйорианских одеяниях, пока этот персонаж не нападает первым/u);
 assert.match(robes.text,/В S7.*В S8.*Мудрости \(Внимательность\) СЛ 14/u);
});

test('protected search keeps all three exploration cards and their ten internal transitions',()=>{
 const store=openStore(':memory:');
 try{
  store.catalog.installBundled({version:store.catalog.previewBundled().version});
  const {campaignId,characterId}=store.read().context;
  const userId='synthetic-salsvault-access-owner';
  store.access.apply({action:'bootstrap-owner',userId,displayName:'Synthetic fixture',campaignId,characterId});
  const reader=store.forUser(userId,'synthetic-salsvault-access-view');
  const before=reader.read();
  store.catalog.importEntries(pack,{apply:true,withBundledLinks:true});
  assert.equal(store.catalog.importEntries(pack,{apply:true}).unchanged,3);
  assert.equal(pack.entries.reduce((count,row)=>count+row.links.length,0),10);
  for(const entry of [entrance,stone,robes]){
   const detail=lookup(reader,entry.id);
   assert.deepEqual(detail.entry,entry);
   assert.deepEqual(detail.related.map(link=>link.id).sort(),[...entry.links].sort());
   for(const q of Object.values(entry.name)){
    const results=reader.catalog.search(new URLSearchParams({q,kind:'mechanic',mechanicCategory:'exploration'}));
    assert.ok(results.entries.some(row=>row.id===entry.id));
   }
  }
  assert.deepEqual(reader.read(),before);
 } finally{store.close();}
});
