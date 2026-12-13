import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {openStore} from '../server/store.mjs';
import {createCatalog,isReviewedCatalogEntry,validateCatalog} from '../server/catalog.mjs';
import {updateReviewedSpellClarifications} from '../scripts/update-reviewed-spell-clarifications.mjs';
const read=name=>JSON.parse(readFileSync(new URL('../catalog/'+name,import.meta.url),'utf8'));
const pack=read('srd51-exploration.json'),coverage=read('srd51-exploration.coverage.json');
test('exploration subset preserves 2014 limits, source pages and explicit scope',()=>{
 const entries=validateCatalog(pack);assert.equal(entries.length,13);assert.equal(coverage.expectedSubsetCount,13);assert.equal(coverage.completeGameCatalog,false);
 for(const e of entries){assert.equal(e.mechanic.category,'exploration');assert.equal(e.source.url,coverage.sourceUrl+'#page='+coverage.entries.find(x=>x.id===e.id).pages[0]);assert.equal(e.source.usage,'cc-by-4.0');assert.match(e.text,/не применяются.*автоматически/);}
 const text=name=>entries.find(e=>e.name.en===name).text;
 assert.match(text('Falling'),/1d6.*10 футов.*20d6/);
 assert.match(text('Suffocating'),/минимум 30 секунд/);assert.match(text('Suffocating'),/минимум 1 раунд/);assert.match(text('Suffocating'),/не может восстановить хиты или стабилизироваться/);
 assert.match(text('Darkvision'),/не превращает темноту в яркий свет/);
 assert.match(text('Travel Pace'),/400 футов в минуту, 4 мили в час, 30 миль в день/);assert.match(text('Travel Pace'),/200 футов в минуту, 2 мили в час, 18 миль в день/);assert.match(text('Forced March'),/девятом часу Сл 11/);assert.match(text('Mounts and Vehicles'),/до 24 часов/);
 assert.match(text('Food and Water'),/Сл 15/);assert.match(text('Food and Water'),/два уровня/);
});
test('exploration search excludes unstructured references and install does not apply survival effects',()=>{
 const s=openStore(':memory:');try{
  const before=s.read();s.catalog.installBundled({version:s.catalog.previewBundled().version});
  const result=s.catalog.search(new URLSearchParams({kind:'mechanic',mechanicCategory:'exploration'}));assert.equal(result.total,13);assert.ok(result.entries.every(e=>e.mechanic.category==='exploration'));
  assert.equal(s.catalog.importEntries(pack,{apply:true}).unchanged,13);assert.deepEqual(s.read(),before);assert.deepEqual(s.history(),[]);
  assert.throws(()=>s.catalog.search(new URLSearchParams({kind:'item',mechanicCategory:'exploration'})),{status:400});
 }finally{s.close();}
});


test('suffocation enters the dying state and the exact installed correction is reversible', t=>{
 const db=new DatabaseSync(':memory:');
 t.after(()=>db.close());
 const catalog=createCatalog(db);
 const id='srd51:2014:mechanic:suffocating';
 const prior=read('history/2026-12-13/suffocation-dying-prior.json');
 const previous=validateCatalog(prior)[0];
 const current=validateCatalog(pack).find(entry=>entry.id===id);
 const update=mode=>updateReviewedSpellClarifications(db,mode,'suffocation-dying');
 const lookup=()=>catalog.lookup(new URLSearchParams({id})).entry;
 const assertRule=text=>{
  assert.match(text,/минимум 1 раунд.*следующего своего хода хиты падают до 0, и существо начинает умирать/);
  assert.match(text,/Пока оно снова не сможет дышать, оно не может восстановить хиты или стабилизироваться/);
  assert.doesNotMatch(text,/существо умирает(?:[,.]|$)/);
 };

 assert.ok(isReviewedCatalogEntry(previous));
 assert.ok(isReviewedCatalogEntry(current));
 assert.deepEqual(current.links,previous.links);
 assert.equal(current.source.url,previous.source.url);
 assertRule(current.text);
 assertRule(current.mechanic.effects[1]);
 catalog.installBundled({version:catalog.previewBundled().version});
 const set=db.prepare('UPDATE catalog_entries SET entry_json=? WHERE id=?');
 assert.equal(set.run(JSON.stringify(previous),id).changes,1);
 assert.deepEqual(update('--preview').pending,[id]);
 assert.deepEqual(lookup(),previous);
 assert.equal(update('--apply').changed,1);
 assert.equal(update('--apply').changed,0);
 assert.deepEqual(lookup(),current);
 assert.equal(update('--rollback').changed,1);
 assert.equal(update('--rollback').changed,0);
 assert.deepEqual(lookup(),previous);

 const edited={...previous,text:'Личное правило кампании об удушье.'};
 set.run(JSON.stringify(edited),id);
 assert.throws(()=>update('--apply'),/Unreviewed version/);
 assert.equal(db.prepare('SELECT entry_json FROM catalog_entries WHERE id=?').get(id).entry_json,JSON.stringify(edited));
});
