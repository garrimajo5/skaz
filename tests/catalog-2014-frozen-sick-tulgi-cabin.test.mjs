import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {openStore} from '../server/store.mjs';
import {validateCatalog} from '../server/catalog.mjs';

const read=name=>JSON.parse(readFileSync(new URL('../catalog/'+name+'.json',import.meta.url),'utf8'));
const pack=read('legacy-2014-frozen-sick-tulgi-cabin');
const [tulgi,fire,entry]=validateCatalog(pack);
const lookup=(reader,id)=>reader.catalog.lookup(new URLSearchParams({id}));

test('Tulgi has her source-specific movement and surrender at the named hit threshold',()=>{
 const thug=read('srd51-common-npcs').entries.find(row=>row.id==='srd51:2014:monster:thug');
 assert.match(tulgi.source.url,/#TulgisCabin$/);
 assert.deepEqual(tulgi.monster,{...thug.monster,speed:{walk:10}});
 assert.match(tulgi.text,/Хиты 32 \(5к8 \+ 10\).*скорость ходьбы 10 футов/u);
 assert.match(tulgi.text,/сражается до 10 хитов и тогда сдаётся.*волка, Иро и Джира/u);
 assert.match(tulgi.text,/рукопашные атаки.*\+4.*одно существо, 5 \(1к6 \+ 2\).*\+2.*100\/400 футов, одна цель/u);
 assert.match(tulgi.text,/броску атаки по существу.*5 футов.*дееспособный союзник/u);
 assert.match(tulgi.text,/Услышав стук, Тулги отвечает криком через дверь.*Персонаж, который отвечает криком через дверь.*Харизмы СЛ 12.*При провале она игнорирует дальнейшие слова/u);
});

test('fire, smoke and locks in Tulgi’s cabin retain their separate triggers',()=>{
 assert.match(fire.text,/впервые в свой ход касается жаровни или камина либо уже касается одного из них в начале своего хода.*2 \(1к4\) урона огнём/u);
 assert.match(fire.mechanic.effects[0],/контакт с очагом в начале хода/u);
 assert.match(fire.text,/Дым слабо заслоняет видимость.*яркое освещение/u);
 assert.match(entry.text,/Силы \(Атлетика\) СЛ 10.*КД 15, 18 хитов, иммунитет/u);
 assert.match(entry.text,/Ловкости СЛ 12.*Силы \(Атлетика\) СЛ 15.*ставнями, запертыми на защёлку изнутри.*успешной проверке Ловкости СЛ 12/u);
});

test('protected search follows all cabin references and leaves the saved game untouched',()=>{
 const store=openStore(':memory:');
 try{
  store.catalog.installBundled({version:store.catalog.previewBundled().version});
  const {campaignId,characterId}=store.read().context;
  const userId='synthetic-tulgi-cabin-owner';
  store.access.apply({action:'bootstrap-owner',userId,displayName:'Synthetic fixture',campaignId,characterId});
  const reader=store.forUser(userId,'synthetic-tulgi-cabin-view');
  const before=reader.read();
  const items=read('srd51-frozen-sick-linked-weapons').entries;
  store.catalog.importEntries(read('srd51-ordinary-weapons'),{apply:true});
  store.catalog.importEntries({schemaVersion:1,entries:items.filter(card=>card.id.endsWith(':dagger-plus-1'))},{apply:true});
  store.catalog.importEntries(pack,{apply:true,withBundledLinks:true});
  assert.equal(store.catalog.importEntries(pack,{apply:true}).unchanged,3);
  assert.equal(pack.entries.reduce((count,row)=>count+row.links.length,0),13);
  for(const card of [tulgi,fire,entry]){
   const detail=lookup(reader,card.id);
   assert.deepEqual(detail.entry,card);
   assert.deepEqual(detail.related.map(link=>link.id).sort(),[...card.links].sort());
   for(const q of Object.values(card.name)){
    const results=reader.catalog.search(new URLSearchParams({q,kind:card.kind}));
    assert.ok(results.entries.some(row=>row.id===card.id));
   }
  }
  assert.deepEqual(reader.read(),before);
 } finally{store.close();}
});
