import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {openStore} from '../server/store.mjs';
import {validateCatalog} from '../server/catalog.mjs';

const name='legacy-2014-frozen-sick-terrain-hazards.json';
const pack=JSON.parse(readFileSync(new URL('../catalog/'+name,import.meta.url),'utf8'));
const [pools,water,floor,storage]=validateCatalog(pack);
const lookup=(reader,id)=>reader.catalog.lookup(new URLSearchParams({id}));

test('Frozen Sick distinguishes both exposure timers and their exemptions',()=>{
 assert.match(pools.source.url,/#CroakerCaveFeatures$/);
 assert.match(water.source.url,/#SalsvaultFeatures$/);
 assert.match(pools.text,/При полном погружении.*Телосложения СЛ 10.*одну степень истощения/u);
 assert.match(pools.text,/каждую минуту под водой.*Сопротивление или иммунитет к урону холодом дают автоматический успех/u);
 assert.ok(pools.mechanic.effects.includes('Сопротивление или иммунитет к урону холодом дают автоматический успех.'));
 assert.match(water.text,/начинает свой ход в ледяной воде.*Телосложения СЛ 10.*одну степень истощения/u);
 assert.match(water.text,/чьи логова находятся в воде комплекса, невосприимчивы к этому эффекту/u);
 assert.doesNotMatch(water.text,/урону холодом дают автоматический успех/u);
 assert.ok(pools.links.includes(water.id)&&water.links.includes(pools.id));
});

test('Frozen Sick distinguishes the floor that knocks a creature down and the floor that hurts a falling creature',()=>{
 assert.match(floor.source.url,/#C3BatCavern$/);
 assert.match(storage.source.url,/#S15AnimatedWeaponStorage$/);
 assert.match(floor.text,/получает урон, стоя.*проверку Ловкости \(Акробатика\) СЛ 10.*падает ничком/u);
 assert.doesNotMatch(floor.text,/спасбросок/u);
 assert.match(storage.text,/труднопроходимой местностью.*падает ничком.*2 \(1к4\) колющего урона/u);
 assert.doesNotMatch(storage.text,/СЛ 10/u);
});

test('the four reviewed environmental rules retain links and do not write game state',()=>{
 const store=openStore(':memory:');
 try{
  store.catalog.installBundled({version:store.catalog.previewBundled().version});
  const {campaignId,characterId}=store.read().context;
  const userId='synthetic-frozen-sick-terrain-owner';
  store.access.apply({action:'bootstrap-owner',userId,displayName:'Synthetic fixture',campaignId,characterId});
  const reader=store.forUser(userId,'synthetic-terrain-view');
  const before=reader.read();
  store.catalog.importEntries(pack,{apply:true,withBundledLinks:true});
  assert.equal(store.catalog.importEntries(pack,{apply:true}).unchanged,4);
  for(const entry of [pools,water,floor,storage]){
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
