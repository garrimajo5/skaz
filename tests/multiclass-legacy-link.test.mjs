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
import { readMulticlassGraph, writeMulticlassGraph } from '../server/multiclass-profile-store.mjs';
import { parseMulticlassTransfer } from '../server/multiclass-transfer.mjs';

const options={classAdvancement:true,featWrites:true,multiclassRead:true,multiclassWrites:true};
const player='synthetic-link-owner', other='synthetic-link-other';
const windowName='synthetic-link-window';
const sheet={ruleset:'5e-2014',ancestry:'',className:'fighter',subclass:'',level:5,
 counters:[{id:'manual-reserve',name:'Ручной остаток',current:3,max:2}]};
const feat={name:'Страж мостов',agreedWithGm:true};
const mutation=(view,fields)=>({mutationId:randomUUID(),expectedRevision:view.read().revision,...fields});

function configure(t,{legacy=true,withSubclass=false}={}) {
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
 const from=withSubclass?2:5;
 store.saveCharacterSheet(mutation(store,{characterId:context.characterId,sheet:{...sheet,level:from}}));
 store.saveCharacterStats(mutation(store,{characterId:context.characterId,stats:{...templateStats,
  armorClass:0}}));
 if(legacy){
  const level=previewClassLevel({classId:'fighter',fromLevel:from,toLevel:from+1,constitution:templateStats.abilities.con});
  const kind=withSubclass?'subclass':'ability-score-improvement-or-feat';
  const value=withSubclass?{id:'fighter-champion'}:{feat};
  store.advanceCharacter(mutation(store,{characterId:context.characterId,classId:'fighter',fromLevel:from,
   hpMethod:'fixed',hpRoll:null,choices:{[level.choices.find(choice=>choice.kind===kind).id]:value},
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

test('protected transfer preserves linked history even when native exports reject graph loss',t=>{
 const {store,view,request,db,context}=configure(t);
 view.linkMulticlass(request);
 const before=view.read(),history=readMulticlassGraph(db,context.characterId);
 const exported=view.exportActive('with-multiclass');
 assert.equal(exported.schemaVersion,1);
 assert.equal(exported.game.schemaVersion,16);
 assert.deepEqual(exported.classGraph,history);
 assert.deepEqual(exported.game.advancement,before.advancement);
 assert.throws(()=>view.exportActive(16),{status:409});
 assert.throws(()=>store.exportActive('with-multiclass'),{status:403});
 const omitted=structuredClone(exported);
 omitted.classGraph.events=[];
 omitted.classGraph.feats=[];
 assert.throws(()=>parseMulticlassTransfer(omitted),/preserve a recorded legacy step/);
 const impostor=structuredClone(exported);
 impostor.classGraph.feats[0].origin={name:'Другая черта',agreedWithGm:true};
 assert.throws(()=>parseMulticlassTransfer(impostor),/preserve a recorded legacy step/);
 const wrongLevel=structuredClone(exported);
 wrongLevel.classGraph.classes[0].level=5;
 assert.throws(()=>parseMulticlassTransfer(wrongLevel),/preserve the recorded legacy class/);

 const result=view.importActive(mutation(view,{destination:'new-campaign',file:exported}));
 assert.notEqual(result.context.characterId,context.characterId);
 assert.deepEqual(result.advancement,before.advancement);
 assert.deepEqual(view.exportActive('with-multiclass').classGraph,history);
 assert.deepEqual(readMulticlassGraph(db,context.characterId),history);
});

test('with real protected HTTP a v4 package restores graphs and current counters atomically',async t=>{
 const {store,view,db,context,after}=configure(t,{legacy:false});
 const hold='srd51:2014:spell:hold-person';
 store.catalog.installBundled({version:store.catalog.previewBundled().version});
 const counters=[{id:'pact-synthetic',name:'Договор 2',current:0,max:2},
  {id:'shared-synthetic',name:'Обычные 2',current:1,max:2},...sheet.counters];
 view.saveCharacterSheet(mutation(view,{characterId:context.characterId,sheet:{...sheet,className:'Волшебник / Колдун',level:6,counters}}));
 view.setSpell(mutation(view,{characterId:context.characterId,catalogId:hold,status:'known'}));
 const graph={
  classes:[{key:'wizard-class',classId:'wizard',manualName:null,level:3,confirmed:1},
   {key:'warlock-class',classId:'warlock',manualName:null,level:3,confirmed:1}],
  firstClassKey:null,events:[],feats:[],
  spells:[{catalogId:hold,sourceKey:'known',classKey:'warlock-class',state:'known'},
   {catalogId:hold,sourceKey:'prepared',classKey:'wizard-class',state:'prepared'}],
  slotBindings:[{pool:'shared',circle:2,counterId:'shared-synthetic'},{pool:'pact',circle:2,counterId:'pact-synthetic'}],
 };
 db.exec('BEGIN IMMEDIATE');
 try {
  writeMulticlassGraph(db,context.characterId,graph);
  db.prepare('UPDATE workspace SET revision=revision+1 WHERE id=1').run();
  db.exec('COMMIT');
 } catch(error) {
  db.exec('ROLLBACK');
  throw error;
 }
 const token=randomUUID().replaceAll('-','').repeat(2);
 const auth=value=>value===token?player:null,origin='https://multiclass-transfer.invalid';
 const sessions={authenticate:auth,check:auth,login(){},logout(){}};
 const start=async individualWrites=>{
  const app=createApp(store,{publicOrigin:origin,individualWrites,classAdvancement:true,sessions});
  await new Promise((resolve,reject)=>{
   app.once('error',reject); app.listen(0,'127.0.0.1',resolve);
  });
  after.push(async()=>{
   app.closeAllConnections();
   await new Promise(resolve=>app.close(resolve));
  });
  return (path,body,{authenticated=true,client='local-v1'}={})=>fetch(
   'http://127.0.0.1:'+app.address().port+path,
   {method:body?'POST':'GET',...(body?{body:JSON.stringify(body)}:{}),headers:{Origin:origin,'Content-Type':'application/json',
    'X-Skaz-View':windowName,'X-Skaz-Identity':player,'X-Skaz-Client':client,
    ...(authenticated?{Cookie:'__Host-skaz-session='+token}:{})}});
 };
 const write=await start(true),read=await start(false);
 const exportPath='/api/export/game-multiclass',importPath='/api/import/game-multiclass';
 const before=view.read();
 assert.equal((await read(exportPath,undefined,{authenticated:false})).status,401);
 const exported=await read(exportPath);
 assert.equal(exported.status,200,await exported.clone().text());
 assert.match(exported.headers.get('content-disposition'),/skaz-game-multiclass\.json/);
 assert.equal(exported.headers.get('cache-control'),'no-store');
 const file=await exported.json();
 assert.equal(file.schemaVersion,4);
 assert.deepEqual(file.game.source,{context,revision:before.revision});
 assert.deepEqual(file.game.characterSheet.counters,counters);
 assert.deepEqual(file.classGraph,readMulticlassGraph(db,context.characterId));
 const request=mutation(view,{destination:'new-campaign',file});
 assert.equal((await read(importPath,request)).status,403);
 assert.equal((await write(importPath,request,{client:'other'})).status,403);
 const foreign=structuredClone(request);
 foreign.file.classGraph.slotBindings[0].counterId='foreign-counter';
 assert.equal((await write(importPath,foreign)).status,422);
 const unknown=structuredClone(request);
 unknown.file.classGraph.spells[0].classKey='foreign-class';
 assert.equal((await write(importPath,unknown)).status,422);
 assert.equal((await write('/api/import/active',{...request,file:{...file.game,classGraph:file.classGraph}})).status,422);
 assert.equal((await write('/api/import/active',request)).status,422);

 const campaignCount=store.campaigns().length;
 db.exec("CREATE TRIGGER stop_multiclass_restore BEFORE INSERT ON multiclass_slot_bindings BEGIN SELECT RAISE(ABORT,'synthetic restore failure'); END");
 assert.equal((await write(importPath,request)).status,500);
 assert.equal(store.campaigns().length,campaignCount);
 assert.deepEqual(view.read(),before);
 assert.equal(marker(db).version,1);
 assert.equal(db.prepare('SELECT 1 FROM changes WHERE mutation_id=?').get(request.mutationId),undefined);
 db.exec('DROP TRIGGER stop_multiclass_restore');

 const result=await write(importPath,request);
 assert.equal(result.status,200,await result.clone().text());
 const saved=await result.json();
 assert.notEqual(saved.context.characterId,context.characterId);
 assert.equal(saved.revision,before.revision+1);
 assert.equal(marker(db).version,18);
 assert.deepEqual(saved.characterSheet.counters,counters);
 assert.deepEqual(readMulticlassGraph(db,saved.context.characterId),file.classGraph);
 assert.equal(store.campaigns().length,campaignCount+1);
 const reordered=structuredClone(request);
 reordered.file.classGraph.spells.reverse();
 reordered.file.classGraph.slotBindings.reverse();
 const replay=await write(importPath,reordered);
 assert.equal(replay.status,200);
 assert.equal((await replay.json()).replayed,true);
 assert.equal(store.campaigns().length,campaignCount+1);
 assert.equal(view.read().revision,saved.revision);
 assert.deepEqual((await (await read(exportPath)).json()).classGraph,file.classGraph);
 assert.equal(store.forUser(other,windowName).read().context.characterId,context.characterId);
 assert.deepEqual(readMulticlassGraph(db,context.characterId),file.classGraph);
 assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[]);
});

test('portable graph cannot discard an anchored class or replace a confirmed historical subclass',t=>{
 const {view,request,context}=configure(t,{withSubclass:true});
 view.linkMulticlass(request);
 const original=view.exportActive('with-multiclass');
 assert.equal(original.schemaVersion,2);
 assert.equal(original.classGraph.subclasses[0].subclassId,'fighter-champion');

 const slotsOnly={...original,schemaVersion:4,classGraph:{classes:[],firstClassKey:null,events:[],feats:[],spells:[],
  slotBindings:[{pool:'shared',circle:1,counterId:sheet.counters[0].id}]}};
 assert.throws(()=>parseMulticlassTransfer(slotsOnly),/preserve the recorded legacy class/);
 const substitution=structuredClone(original);
 substitution.classGraph.subclasses[0].subclassId='fighter-eldritch-knight';
 assert.throws(()=>parseMulticlassTransfer(substitution),/conflicts with the confirmed legacy subclass/);

 const older=structuredClone(original);
 older.schemaVersion=1;
 delete older.classGraph.subclasses;
 const saved=view.importActive(mutation(view,{destination:'new-campaign',file:older}));
 assert.notEqual(saved.context.characterId,context.characterId);
 assert.equal(saved.advancement.subclass.id,'fighter-champion');
 const forecast=view.multiclassPlan({characterId:saved.context.characterId,expectedRevision:saved.revision,
  selection:{kind:'raise',classKey:'legacy-fighter'}});
 assert.deepEqual(forecast.plan.spellcasting.before.shared.slots,Array(9).fill(0));
});
