import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createApp } from '../server/app.mjs';
import { openStore } from '../server/store.mjs';
import { templateStats } from '../server/character-stats.mjs';
import { previewClassLevel } from '../server/class-progression.mjs';
import { readMulticlassGraph } from '../server/multiclass-profile-store.mjs';

const options={classAdvancement:true,featWrites:true,multiclassRead:true,multiclassWrites:true};
const player='synthetic-link-owner', other='synthetic-link-other';
const windowName='synthetic-link-window';
const sheet={ruleset:'5e-2014',ancestry:'',className:'fighter',subclass:'',level:5,
 counters:[{id:'manual-reserve',name:'Ручной остаток',current:3,max:2}]};
const feat={name:'Страж мостов',agreedWithGm:true};
const mutation=(view,fields)=>({mutationId:randomUUID(),expectedRevision:view.read().revision,...fields});

function configure(t,{legacy=true}={}) {
 const folder=mkdtempSync(join(tmpdir(),'skaz-multiclass-link-'));
 const filename=join(folder,'legacy.sqlite'), backupFile=join(folder,'restored.sqlite');
 const store=openStore(filename,options),db=new DatabaseSync(filename);
 db.exec('PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL');
 const after=[];
 t.after(async()=>{
  for(const close of after.reverse())await close();
  db.close();
  store.close();
  for(const path of [filename,backupFile])for(const suffix of ['','-shm','-wal','-journal'])rmSync(path+suffix,{force:true});
  rmdirSync(folder);
 });
 const context=store.read().context;
 store.saveCharacterSheet(mutation(store,{characterId:context.characterId,sheet}));
 store.saveCharacterStats(mutation(store,{characterId:context.characterId,stats:{...templateStats,
  armorClass:0}}));
 if(legacy){
  const level=previewClassLevel({classId:'fighter',fromLevel:5,toLevel:6,constitution:templateStats.abilities.con});
  store.advanceCharacter(mutation(store,{characterId:context.characterId,classId:'fighter',fromLevel:5,
   hpMethod:'fixed',hpRoll:null,choices:{[level.choices.find(choice=>choice.kind==='ability-score-improvement-or-feat').id]:{feat}},
   reviewedFeatures:level.requiresFeatureReview}));
 }
 store.access.apply({action:'bootstrap-owner',userId:player,displayName:'Synthetic owner',
  campaignId:context.campaignId,characterId:context.characterId});
 store.access.apply({action:'create-user',userId:other,displayName:'Synthetic other'});
 store.access.apply({action:'set-member',userId:other,campaignId:context.campaignId,role:'player'});
 store.access.apply({action:'grant-character',userId:other,campaignId:context.campaignId,characterId:context.characterId});
 const view=store.forUser(player,windowName,{write:true});
 const request=mutation(view,{version:1,characterId:context.characterId,classId:'fighter',confirmed:true});
 return {store,db,filename,backupFile,after,context,view,request};
}

const marker=db=>db.prepare('SELECT version FROM class_advancement_schema WHERE id=1').get();

test('legacy link requires trusted flags, explicit confirmation and a recorded class',t=>{
 assert.throws(()=>openStore(':memory:',{classAdvancement:true,multiclassWrites:true}),{status:422});
 const {store,view,db,request,context,filename,after}=configure(t,{legacy:false});
 const readStore=openStore(filename,{classAdvancement:true,multiclassRead:true});
 after.push(()=>readStore.close());
 assert.equal(readStore.forUser(player,windowName,{write:true}).linkMulticlass,undefined);
 assert.equal(store.linkMulticlass,undefined);
 assert.throws(()=>store.forUser(player,windowName).linkMulticlass(request),{status:403});
 for(const change of [{confirmed:false},{version:2},{classId:'Воин'},{classKey:'forged'},{characterId:12345678}]){
  assert.throws(()=>view.linkMulticlass({...request,...change}),{status:422});
 }
 const before=view.read(),oldMarker=marker(db);
 assert.throws(()=>view.linkMulticlass(request),{status:409});
 assert.deepEqual(view.read(),before);
 assert.deepEqual(readMulticlassGraph(db,context.characterId).classes,[]);
 assert.deepEqual(marker(db),oldMarker);
});

test('protected link copies the recorded steps once and guards legacy commands and actor replay',async t=>{
 const {store,db,context,view,request,after}=configure(t);
 const tokens=new Map([[player,randomUUID().replaceAll('-','').repeat(2)],[other,randomUUID().replaceAll('-','').repeat(2)]]);
 const auth=token=>[...tokens].find(([,candidate])=>candidate===token)?.[0]??null;
 const origin='https://multiclass-link.invalid';
 const app=createApp(store,{publicOrigin:origin,individualWrites:true,classAdvancement:true,
  sessions:{authenticate:auth,check:auth,login(){},logout(){}}});
 await new Promise((resolve,reject)=>{
  app.once('error',reject); app.listen(0,'127.0.0.1',resolve);
 });
 after.push(async()=>{
  app.closeAllConnections();
  await new Promise(resolve=>app.close(resolve));
 });
 const call=(payload=request,user=player,{method='POST',client='local-v1'}={})=>fetch(
  'http://127.0.0.1:'+app.address().port+'/api/class-advancement/multiclass-link',
  {method,...(method==='POST'?{body:JSON.stringify(payload)}:{}),headers:{Origin:origin,'Content-Type':'application/json',
   'X-Skaz-View':windowName,'X-Skaz-Identity':user,'X-Skaz-Client':client,
   ...(tokens.has(user)?{Cookie:'__Host-skaz-session='+tokens.get(user)}:{})}});
 const before=view.read();
 assert.equal((await call(request,'anonymous')).status,401);
 const wrongMethod=await call(request,player,{method:'GET'});
 assert.equal(wrongMethod.status,405);
 assert.equal(wrongMethod.headers.get('allow'),'POST');
 assert.equal((await call(request,player,{client:'other'})).status,403);
 assert.equal((await call({...request,expectedRevision:request.expectedRevision-1})).status,409);
 assert.equal((await call({...request,classId:'rogue'})).status,409);
 assert.deepEqual(view.read(),before);
 assert.equal(marker(db).version,17);

 const saved=await call();
 assert.equal(saved.status,200,await saved.clone().text());
 const reply=await saved.json();
 assert.deepEqual(reply.multiclassLink,{version:1,classKey:'legacy-fighter',classId:'fighter'});
 assert.equal(reply.revision,before.revision+1);
 assert.deepEqual(reply.affectedContext,context);
 const retry=await call();
 assert.equal(retry.status,200);
 assert.equal((await retry.json()).replayed,true);
 assert.equal(view.read().revision,reply.revision);
 assert.equal((await call(request,other)).status,404);
 const newWindow=store.forUser(player,'another-synthetic-window',{write:true});
 assert.throws(()=>newWindow.linkMulticlass(request),{status:409});
 assert.equal((await call({...request,classId:'rogue'})).status,409);
 assert.equal((await call({...request,mutationId:randomUUID(),expectedRevision:reply.revision})).status,409);
 assert.equal(marker(db).version,18);
 const graph=readMulticlassGraph(db,context.characterId);
 assert.equal(graph.firstClassKey,null);
 assert.deepEqual(graph.classes,[{key:'legacy-fighter',classId:'fighter',manualName:null,level:6,confirmed:1}]);
 assert.deepEqual(graph.events,[{key:'legacy-level-6',classKey:'legacy-fighter',classBefore:5,classAfter:6,heroBefore:5,heroAfter:6}]);
 assert.deepEqual(graph.feats,[{eventKey:'legacy-level-6',origin:feat}]);
 for(const key of ['state','advancement','characterSheet','characterStats','spellbook','classFeats'])assert.deepEqual(reply[key],before[key]);
 assert.equal(view.multiclassPlan({characterId:context.characterId,expectedRevision:reply.revision,
  selection:{kind:'raise',classKey:'legacy-fighter'}}).plan.classLevel.after,7);
 const preview=previewClassLevel({classId:'fighter',fromLevel:6,toLevel:7,constitution:templateStats.abilities.con});
 assert.throws(()=>view.advanceCharacter(mutation(view,{characterId:context.characterId,classId:'fighter',fromLevel:6,
  hpMethod:'fixed',hpRoll:null,choices:{},reviewedFeatures:preview.requiresFeatureReview})),{status:409});
 assert.throws(()=>view.exportActive(16),{status:409});
 assert.equal(view.read().revision,reply.revision);
});

test('late receipt failure rolls back history, graph and storage marker; backup reopens read-only',async t=>{
 const {store,view,request,db,context,filename,backupFile,after}=configure(t);
 const before=view.read();
 db.exec("CREATE TRIGGER stop_multiclass_receipt BEFORE INSERT ON user_changes BEGIN SELECT RAISE(ABORT,'synthetic receipt failure'); END");
 assert.throws(()=>view.linkMulticlass(request),/synthetic receipt failure/);
 assert.equal(marker(db).version,17);
 assert.deepEqual(readMulticlassGraph(db,context.characterId).classes,[]);
 assert.equal(db.prepare('SELECT 1 FROM changes WHERE mutation_id=?').get(request.mutationId),undefined);
 assert.deepEqual(view.read(),before);
 db.exec('DROP TRIGGER stop_multiclass_receipt');
 const saved=view.linkMulticlass(request);
 assert.equal(saved.revision,before.revision+1);
 assert.equal(marker(db).version,18);
 assert.throws(()=>openStore(filename,{classAdvancement:true}),{status:409});
 await store.backup(backupFile);
 assert.throws(()=>openStore(backupFile,{classAdvancement:true}),{status:409});
 const restored=openStore(backupFile,{classAdvancement:true,multiclassRead:true});
 after.push(()=>restored.close());
 const reader=restored.forUser(player,windowName);
 assert.equal(reader.linkMulticlass,undefined);
 assert.equal(reader.multiclassPlan({characterId:context.characterId,expectedRevision:saved.revision,
  selection:{kind:'raise',classKey:'legacy-fighter'}}).plan.classLevel.before,6);
 assert.equal(reader.read().characterStats.armorClass,0);
 assert.deepEqual(reader.read().characterSheet.counters,saved.characterSheet.counters);
 assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[]);
});
