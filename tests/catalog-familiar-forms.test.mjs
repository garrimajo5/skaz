import {withoutCatalogRecords} from './catalog-import-fixture.mjs';
import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import {bundledCatalog} from '../server/bundled-catalog.mjs';import {openStore} from '../server/store.mjs';
const read=name=>JSON.parse(readFileSync(new URL('../catalog/'+name,import.meta.url),'utf8'));
const manifest=read('srd51-familiar-forms.coverage.json'),pack=read('srd51-familiar-forms.json'),prefix='srd51:2014:monster:';
const names=['Bat','Cat','Crab','Frog','Hawk','Lizard','Octopus','Owl','Poisonous Snake','Quipper','Rat','Raven','Sea Horse','Spider','Weasel'];
test('all 15 named 2014 familiar forms have distinct attributable base beasts and source pages',()=>{
 const entries=bundledCatalog().bundle.entries,spell=entries.find(e=>e.id==='srd51:2014:spell:find-familiar');assert.equal(pack.entries.length,14);assert.equal(manifest.expectedSubsetCount,15);assert.equal(manifest.completeGameCatalog,false);assert.deepEqual(manifest.entries.map(e=>e.nameEn).sort(),[...names].sort());assert.equal(new Set(manifest.entries.map(e=>e.id)).size,15);
 for(const row of manifest.entries){const matches=entries.filter(e=>e.id===row.id);assert.equal(matches.length,1);const e=matches[0];assert.equal(e.name.en,row.nameEn);assert.equal(e.ruleset,'5e-2014');assert.equal(e.monster.type,'beast');assert.equal(e.source.usage,'cc-by-4.0');assert.equal(e.source.url,manifest.sourceUrl+'#page='+row.pages[0]);assert.ok(spell.links.includes(e.id));}
 for(const e of pack.entries){assert.match(e.text,/фамильяр не может атаковать/);assert.ok(e.links.includes(spell.id));}
 const get=name=>entries.find(e=>e.name.en===name);assert.equal(get('Frog').monster.xp,0);assert.equal(get('Sea Horse').monster.xp,0);assert.equal(get('Octopus').monster.size,'small');assert.equal(get('Quipper').monster.speed.walk,0);assert.match(get('Octopus').text,/30 минут/);assert.match(get('Octopus').text,/Рывок бонусным/);assert.match(get('Poisonous Snake').text,/половина при успехе/);assert.match(get('Spider').text,/иначе получает 2/);assert.match(get('Bat').text,/пока мышь оглохла/);assert.match(get('Raven').text,/Проницательность.*10/);
});
const familiarSpellId='srd51:2014:spell:find-familiar';
const laterCloakId='srd51:2014:item:cloak-of-the-bat';
const laterGiantOwlId=prefix+'giant-owl';
function previousBundle(){
 const bundle=structuredClone(bundledCatalog().bundle);
 const spell=bundle.entries.find(e=>e.id===familiarSpellId);
 spell.links=spell.links.filter(id=>!id.startsWith(prefix)&&id!=='srd51:2014:mechanic:pact-of-the-chain');
 const original=read('history/2026-11-28/bundled-catalog.json').entries.find(e=>e.id===familiarSpellId);
 spell.text=original.text.replace(
  'Краткие исходные карточки всех 15 названных форм доступны по связанным материалам. Это справочные формы, отдельный лист фамильяра и его действия не создаются автоматически.',
  'Характеристики всех форм пока не включены в каталог.'
 );
 spell.source.version='5.1; checked 2026-10-19; skaz level-one exploration subset v1';
 return withoutCatalogRecords(bundle,pack.entries);
}
test('verified familiar upgrade adds 14 forms, 15 spell links and later dependent cards once without changing progress or saved snapshots',()=>{
 const s=openStore(':memory:');
 try{
  const before=s.read();
  const {baseline,dependents}=previousBundle();
  for(const id of [laterCloakId,laterGiantOwlId])assert.ok(dependents.includes(id),id);
  s.catalog.importEntries(baseline,{apply:true});
  const preview=s.catalog.previewBundled();
  assert.equal(preview.added,pack.entries.length+dependents.length);
  assert.equal(preview.updated,1);
  s.catalog.installBundled({version:preview.version});
  const detail=s.catalog.lookup(new URLSearchParams({id:familiarSpellId}));
  assert.equal(detail.related.filter(e=>e.kind==='monster').length,15);
  const cloak=s.catalog.lookup(new URLSearchParams({id:laterCloakId}));
  assert.ok(cloak.related.some(e=>e.id===prefix+'bat'));
  const giantOwl=s.catalog.lookup(new URLSearchParams({id:laterGiantOwlId}));
  assert.ok(giantOwl.related.some(e=>e.id===prefix+'owl'));
  assert.ok(!detail.related.some(e=>e.id===laterGiantOwlId));
  assert.equal(s.catalog.previewBundled().updated,0);
  assert.equal(s.catalog.previewBundled().added,0);
  assert.deepEqual(s.read(),before);
  assert.deepEqual(s.history(),[]);
 }finally{
  s.close();
 }
});
test('a personally edited familiar spell blocks the entire automatic update',()=>{
 const s=openStore(':memory:');try{const {baseline:old}=previousBundle();old.entries.find(e=>e.id===familiarSpellId).text+=' Personal content';s.catalog.importEntries(old,{apply:true});assert.throws(()=>s.catalog.previewBundled(),{status:409});assert.throws(()=>s.catalog.installBundled({version:bundledCatalog().version}),{status:409});assert.equal(s.catalog.coverage().total,old.entries.length);}finally{s.close();}
});
