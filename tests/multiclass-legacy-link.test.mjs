import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createContext, runInContext } from 'node:vm';
import { createApp } from '../server/app.mjs';
import { reviewedFeatReferences } from '../server/catalog.mjs';
import Casting from '../client/casting.js';
import Rules from '../client/profile-rules.js';
import { FIND_FAMILIAR_ID, pactCantripOptions } from '../server/class-pacts.mjs';
import { initialRitualOptions } from '../server/class-rituals.mjs';
import { openStore } from '../server/store.mjs';
import { templateStats } from '../server/character-stats.mjs';
import { previewClassLevel, spellChoiceOptions } from '../server/class-progression.mjs';
import { readMulticlassGraph, writeMulticlassGraph } from '../server/multiclass-profile-store.mjs';
import { parseMulticlassTransfer, multiclassTransferPackage } from '../server/multiclass-transfer.mjs';
import { prepareDraconic } from '../scripts/fixtures/draconic-commands.mjs';
import { prepareFiend } from '../scripts/fixtures/fiend-commands.mjs';
import { loreCommand, prepareLore } from '../scripts/fixtures/lore-commands.mjs';
import { prepareDivine } from '../scripts/fixtures/divine-commands.mjs';
import { subclassPreparedSource } from '../server/class-subclass-prepared.mjs';
import { displayClassRows, projectMulticlassPreview } from '../server/multiclass-preview.mjs';
import { multiclassSpellSources } from '../server/multiclass-spell-sources.mjs';
import { classLearningRules, projectArchetypeKnowledge, projectSpellKnowledge } from '../server/multiclass-class-learning.mjs';

const options={classAdvancement:true,featWrites:true,featCounterWrites:true,multiclassRead:true,multiclassWrites:true};
const player='synthetic-link-owner', other='synthetic-link-other';
const windowName='synthetic-link-window';
const sheet={ruleset:'5e-2014',ancestry:'',className:'fighter',subclass:'',level:5,
 counters:[{id:'manual-reserve',name:'Ручной остаток',current:3,max:2}]};
const feat={name:'Страж мостов',agreedWithGm:true};
const mutation=(view,fields)=>({mutationId:randomUUID(),expectedRevision:view.read().revision,...fields});

function configure(t,{divinelyFavoredSpellWrites=false,strixhavenSpellWrites=false,initiateSpellWrites=false,touchedSpellWrites=false,cartomancerWrites=false,legacy=true,withSubclass=false,legacyFeat=feat,fadeAwayCounterWrites=false,woodElfCounterWrites=false,telepathicCounterWrites=false,chromaticDragonCounterWrites=false,secondChanceCounterWrites=false,dragonGiftCounterWrites=false,ancestryMagicCounterWrites=false,planarFeatCounterWrites=false,solamniaCounterWrites=false,bigbyCounterWrites=false,planarUtilityCounterWrites=false,dragonlanceMagicCounterWrites=false,spellFeatCounterWrites=false,abilityFeatCounterWrites=false,runeShaperCounterWrites=false,runeLoadoutWrites=false,highSorceryWrites=false,adeptSpellWrites=false}={}) {
 const folder=mkdtempSync(join(tmpdir(),'skaz-multiclass-link-'));
 const filename=join(folder,'legacy.sqlite'), backupFile=join(folder,'restored.sqlite');
 const store=openStore(filename,{...options,divinelyFavoredSpellWrites,strixhavenSpellWrites,initiateSpellWrites,touchedSpellWrites,cartomancerWrites,fadeAwayCounterWrites,woodElfCounterWrites,telepathicCounterWrites,chromaticDragonCounterWrites,secondChanceCounterWrites,dragonGiftCounterWrites,ancestryMagicCounterWrites,planarFeatCounterWrites,solamniaCounterWrites,bigbyCounterWrites,planarUtilityCounterWrites,dragonlanceMagicCounterWrites,spellFeatCounterWrites,abilityFeatCounterWrites,runeShaperCounterWrites,runeLoadoutWrites,highSorceryWrites,adeptSpellWrites}),db=new DatabaseSync(filename);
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
  if(legacyFeat.catalogId){
   const pack=JSON.parse(readFileSync(new URL('../catalog/legacy-2014-phb-feats-first.json',import.meta.url),'utf8'));
   store.catalog.importEntries(pack,{apply:true,withBundledLinks:true});
  }
  const value=withSubclass?{id:'fighter-champion'}:{feat:legacyFeat};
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
 assert.deepEqual(reply.multiclassLink,{version:1,mutationId:request.mutationId,classKey:'legacy-fighter',classId:'fighter'});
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
 assert.throws(()=>store.advanceCharacter(mutation(store,{characterId:context.characterId,classId:'fighter',fromLevel:6,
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

function preparedMulticlass(t,{divinelyFavoredSpellWrites=false,strixhavenSpellWrites=false,initiateSpellWrites=false,touchedSpellWrites=false,cartomancerWrites=false,nearMaximum=false,fadeAwayCounterWrites=false,woodElfCounterWrites=false,telepathicCounterWrites=false,chromaticDragonCounterWrites=false,secondChanceCounterWrites=false,dragonGiftCounterWrites=false,ancestryMagicCounterWrites=false,planarFeatCounterWrites=false,solamniaCounterWrites=false,bigbyCounterWrites=false,planarUtilityCounterWrites=false,dragonlanceMagicCounterWrites=false,spellFeatCounterWrites=false,abilityFeatCounterWrites=false,runeShaperCounterWrites=false,runeLoadoutWrites=false,highSorceryWrites=false,adeptSpellWrites=false}={}) {
 const fixture=configure(t,{legacy:false,divinelyFavoredSpellWrites,strixhavenSpellWrites,initiateSpellWrites,touchedSpellWrites,cartomancerWrites,fadeAwayCounterWrites,woodElfCounterWrites,telepathicCounterWrites,chromaticDragonCounterWrites,secondChanceCounterWrites,dragonGiftCounterWrites,ancestryMagicCounterWrites,planarFeatCounterWrites,solamniaCounterWrites,bigbyCounterWrites,planarUtilityCounterWrites,dragonlanceMagicCounterWrites,spellFeatCounterWrites,abilityFeatCounterWrites,runeShaperCounterWrites,runeLoadoutWrites,highSorceryWrites,adeptSpellWrites});
 const {view,context}=fixture;
 const wizard=nearMaximum?17:6,artificer=3,level=wizard+artificer;
 const stats={...templateStats,abilities:{...templateStats.abilities,str:12,con:15,int:17},armorClass:0};
 view.saveCharacterSheet(mutation(view,{characterId:context.characterId,
  sheet:{...sheet,className:'Волшебник / Изобретатель',level,saveProficiencies:['int','wis']}}));
 view.saveCharacterStats(mutation(view,{characterId:context.characterId,stats}));
 view.update(mutation(view,{label:'Synthetic wounds and temporary HP',
  state:{...view.read().state,hp:12,maxHp:38,tempHp:4,concentration:'Синтетическое сосредоточение'}}));
 const graph={classes:[
  {key:'wizard-class',classId:'wizard',manualName:null,level:wizard,confirmed:1},
  {key:'artificer-class',classId:'artificer',manualName:null,level:artificer,confirmed:1}],
  firstClassKey:null,events:[],feats:[],spells:[]};
 const packageFile=multiclassTransferPackage(view.exportActive(16),graph);
 const imported=view.importActive(mutation(view,{destination:'new-campaign',file:packageFile}));
 return {...fixture,hero:imported.context.characterId,graph};
}

const raiseRequest=(view,fields={})=>mutation(view,{version:1,characterId:view.read().context.characterId,
 classKey:'artificer-class',hitPoints:{kind:'fixed'},choice:{kind:'abilities',increases:{str:1,con:1}},reviewedManually:true,...fields});

test('native Rune Shaper preserves its spent fixed use with the compatible flag-off reader',t=>{
 const {store,view,filename}=preparedMulticlass(t,{runeShaperCounterWrites:true});
 const pack=JSON.parse(readFileSync(new URL('../catalog/legacy-2014-bigby-feats.json',import.meta.url),'utf8'));
 store.catalog.importEntries(pack,{apply:true,withBundledLinks:true});
 const catalogId='legacy:2014:mechanic:feat-rune-shaper';
 const gained=view.raiseMulticlass(raiseRequest(view,{choice:{kind:'feat',feat:{catalogId,agreedWithGm:true}}}));
 const id=gained.classFeats.find(row=>row.catalogId===catalogId).chargeCounterId;
 const balance=target=>target.read().characterSheet.counters.find(row=>row.id===id).current;
 assert.equal(balance(view),1);
 const characterId=view.read().context.characterId;
 view.changeCharacterCounter(mutation(view,{characterId,counterId:id,delta:-1}));
 const file=view.exportActive('with-multiclass');
 assert.equal(file.game.schemaVersion,17);
 const saved=view.importActive(mutation(view,{destination:'new-campaign',file}));
 const reader=openStore(filename,options);
 try{
  const compatible=reader.forUser(player,windowName,{write:true});
  assert.equal(compatible.read().advancementRuneShaperCounterWritesEnabled,undefined);
  const rest=kind=>mutation(compatible,{version:1,characterId:saved.context.characterId,rest:kind});
  compatible.restMulticlass(rest('short-rest'));
  assert.equal(balance(compatible),0);
  compatible.restMulticlass(rest('long-rest'));
  assert.equal(balance(compatible),1);
 }finally{reader.close();}
});

test('native Rune Shaper clears inscriptions on long rest and keeps choices with write flag off',t=>{
 const {store,view,filename}=preparedMulticlass(t,{runeShaperCounterWrites:true,runeLoadoutWrites:true});
 const pack=JSON.parse(readFileSync(new URL('../catalog/legacy-2014-bigby-feats.json',import.meta.url),'utf8'));
 store.catalog.importEntries(pack,{apply:true,withBundledLinks:true});
 const catalogId='legacy:2014:mechanic:feat-rune-shaper';
 view.raiseMulticlass(raiseRequest(view,{choice:{kind:'feat',feat:{catalogId,agreedWithGm:true}}}));
 const command=mutation(view,{characterId:view.read().context.characterId,
  ability:'int',known:['cloud','frost'],inscribed:['frost']});
 const configured=view.configureRuneShaper(command);
 assert.equal(view.configureRuneShaper(command).replayed,true);
 assert.throws(()=>store.forUser(player,windowName).configureRuneShaper(command),{status:403});
 const [counterId]=configured.runeShaper.counterIds;
 view.changeCharacterCounter(mutation(view,{characterId:configured.context.characterId,counterId,delta:-1}));
 const file=view.exportActive('with-multiclass');
 assert.equal(file.game.schemaVersion,17);
 const loaded=view.importActive(mutation(view,{destination:'new-campaign',file}));
 const reader=openStore(filename,{...options,runeShaperCounterWrites:true});
 try{
  const restored=reader.forUser(player,windowName,{write:true});
  const characterId=loaded.context.characterId;
  const rest=kind=>mutation(restored,{version:1,characterId,rest:kind});
  assert.equal(restored.read().runeShaper.writable,false);
  assert.deepEqual(restored.read().runeShaper.inscribed,['frost']);
  assert.throws(()=>restored.configureRuneShaper(mutation(restored,{characterId,
   ability:'int',known:['cloud'],inscribed:[]})),{status:403});
  restored.restMulticlass(rest('short-rest'));
  assert.equal(restored.read().characterSheet.counters.find(row=>row.id===counterId).current,0);
  restored.restMulticlass(rest('long-rest'));
  assert.equal(restored.read().characterSheet.counters.some(row=>row.id===counterId),false);
  assert.deepEqual(restored.read().runeShaper.known,['cloud','frost']);
  assert.equal(restored.read().runeShaper.ability,'int');
  assert.deepEqual(restored.read().runeShaper.inscribed,[]);
 }finally{reader.close();}
});

test('native High Sorcery keeps its two spells during short rest and restores both configurations with writes off',t=>{
 const {store,view,filename}=preparedMulticlass(t,{highSorceryWrites:true});
 store.selectContext(mutation(store,{context:view.read().context}));
 const pack=JSON.parse(readFileSync(new URL('../catalog/legacy-2014-dragonlance-feats.json',import.meta.url),'utf8'));
 store.catalog.importEntries(pack,{apply:true,withBundledLinks:true});
 const catalogId='legacy:2014:mechanic:feat-initiate-of-high-sorcery';
 const raised=view.raiseMulticlass(raiseRequest(view,{choice:{kind:'feat',feat:{catalogId,agreedWithGm:true}}}));
 assert.deepEqual(raised.highSorcery.counterIds,[]);
 const spells=['srd51:2014:spell:comprehend-languages','srd51:2014:spell:shield'];
 const choose=(target,chosen=spells)=>mutation(target,{characterId:target.read().context.characterId,
   moon:'solinari',ability:'int',spells:chosen,agreedWithGm:false});
 const selection=choose(view),configured=view.configureHighSorcery(selection);
 assert.doesNotThrow(()=>createApp(store,{classAdvancement:true}));
 assert.equal(store.read().multiclassProfile,undefined);
 assert.equal(store.read().highSorcery,undefined);
 assert.equal(view.configureHighSorcery(selection).replayed,true);
 assert.throws(()=>store.forUser(player,windowName).configureHighSorcery(selection),{status:403});
 const [first,second]=configured.highSorcery.counterIds;
 const remaining=(target,id)=>target.read().characterSheet.counters.find(row=>row.id===id)?.current;
 for(const counterId of [first,second])view.changeCharacterCounter(mutation(view,{characterId:configured.context.characterId,counterId,delta:-1}));
 view.configureHighSorcery(choose(view,[spells[0],null]));
 const transfer=view.exportActive('with-multiclass');
 assert.equal(transfer.game.schemaVersion,17);
 const imported=view.importActive(mutation(view,{destination:'new-campaign',file:transfer}));
 const reader=openStore(filename,options);
 try{
  const restored=reader.forUser(player,windowName,{write:true});
  const rest=kind=>mutation(restored,{version:1,characterId:imported.context.characterId,rest:kind});
  assert.equal(restored.read().highSorcery.writable,false);
  assert.throws(()=>restored.configureHighSorcery(choose(restored)),{status:403});
  restored.restMulticlass(rest('short-rest'));
  assert.equal(remaining(restored,first),0);
  assert.equal(restored.read().characterSheet.highSorcery.inactive[0].current,0);
  restored.restMulticlass(rest('long-rest'));
  assert.equal(remaining(restored,first),1);
  assert.equal(remaining(restored,second),undefined);
  assert.equal(restored.read().characterSheet.highSorcery.inactive[0].current,1);
  assert.deepEqual(restored.read().highSorcery.spells,[spells[0],null]);
  assert.deepEqual(restored.read().spellbook,raised.spellbook);
 }finally{reader.close();}
});

test('native adept spell choice persists through compatible flag-off startup and a long rest',t=>{
 const {store,view,filename}=preparedMulticlass(t,{dragonlanceMagicCounterWrites:true,adeptSpellWrites:true});
 store.selectContext(mutation(store,{context:view.read().context}));
 store.catalog.installBundled({version:store.catalog.previewBundled().version});
 const pack=JSON.parse(readFileSync(new URL('../catalog/legacy-2014-dragonlance-feats.json',import.meta.url),'utf8'));
 store.catalog.importEntries(pack,{apply:true,withBundledLinks:true});
 const featId='legacy:2014:mechanic:feat-adept-of-the-white-robes';
 const chosen='srd51:2014:spell:see-invisibility';
 const gained=view.raiseMulticlass(raiseRequest(view,{choice:{kind:'feat',feat:{catalogId:featId,agreedWithGm:true}}}));
 const {counterId}=gained.adeptSpells[0];
 const request=target=>mutation(target,{characterId:target.read().context.characterId,featId,spellId:chosen,agreedWithGm:false});
 const configured=view.configureAdeptSpell(request(view));
 assert.deepEqual(configured.adeptSpells[0].choice.warnings,[]);
 assert.throws(()=>store.forUser(player,windowName).configureAdeptSpell(request(view)),{status:403});
 view.changeCharacterCounter(mutation(view,{characterId:configured.context.characterId,counterId,delta:-1}));
 const exported=view.exportActive('with-multiclass');
 assert.equal(exported.game.schemaVersion,17);
 const imported=view.importActive(mutation(view,{destination:'new-campaign',file:exported}));
 const reader=openStore(filename,{...options,dragonlanceMagicCounterWrites:true});
 try{
  assert.doesNotThrow(()=>createApp(reader,{classAdvancement:true}));
  const restored=reader.forUser(player,windowName,{write:true});
  assert.equal(restored.read().adeptSpells[0].writable,false);
  assert.equal(restored.read().adeptSpells[0].choice.spellId,chosen);
  assert.throws(()=>restored.configureAdeptSpell(request(restored)),{status:403});
  restored.restMulticlass(mutation(restored,{version:1,characterId:imported.context.characterId,rest:'long-rest'}));
  assert.equal(restored.read().characterSheet.counters.find(row=>row.id===counterId).current,1);
  assert.equal(restored.read().adeptSpells[0].choice.spellId,chosen);
  assert.deepEqual(restored.read().spellbook,gained.spellbook);
 }finally{reader.close();}
});

test('native Touched spell keeps its source and balance after compatible flag-off startup',t=>{
 const {store,view,filename}=preparedMulticlass(t,{touchedSpellWrites:true,spellFeatCounterWrites:true});
 store.catalog.installBundled({version:store.catalog.previewBundled().version});
 const pack=JSON.parse(readFileSync(new URL('../catalog/legacy-2014-tasha-feats.json',import.meta.url),'utf8'));
 store.catalog.importEntries(pack,{apply:true,withBundledLinks:true});
 const featId='legacy:2014:mechanic:feat-shadow-touched';
 const spellId='srd51:2014:spell:false-life';
 const gained=view.raiseMulticlass(raiseRequest(view,{choice:{kind:'feat',feat:{catalogId:featId,agreedWithGm:false}}}));
 const {counterId}=gained.touchedSpells[0];
 const choose=target=>mutation(target,{characterId:target.read().context.characterId,featId,spellId,ability:'int',agreedWithGm:false});
 const request=choose(view);
 assert.throws(()=>store.forUser(player,windowName).configureTouchedSpell(request),{status:403});
 assert.throws(()=>view.configureTouchedSpell({...request,characterId:randomUUID()}),{status:409});
 assert.deepEqual(view.configureTouchedSpell(request).touchedSpells[0].choice.warnings,[]);
 assert.equal(view.configureTouchedSpell(request).replayed,true);
 view.changeCharacterCounter(mutation(view,{characterId:gained.context.characterId,counterId,delta:-1}));
 const file=view.exportActive('with-multiclass');
 assert.equal(file.game.schemaVersion,17);
 assert.ok(file.game.catalog.entries.some(row=>row.id===spellId));
 const imported=view.importActive(mutation(view,{destination:'new-campaign',file}));
 store.selectContext(mutation(store,{context:imported.context}));
 const reader=openStore(filename,{...options,spellFeatCounterWrites:true});
 try{
  assert.doesNotThrow(()=>createApp(reader,{classAdvancement:true}));
  const restored=reader.forUser(player,windowName,{write:true});
  assert.equal(restored.read().touchedSpells[0].writable,false);
  assert.equal(restored.read().touchedSpells[0].choice.spellId,spellId);
  assert.equal(restored.read().touchedSpells[0].ability,'int');
  assert.equal(restored.read().characterSheet.counters.find(row=>row.id===counterId).current,0);
  restored.restMulticlass(mutation(restored,{version:1,characterId:imported.context.characterId,rest:'short-rest'}));
  assert.equal(restored.read().characterSheet.counters.find(row=>row.id===counterId).current,0);
  assert.throws(()=>restored.configureTouchedSpell(choose(restored)),{status:403});
  restored.restMulticlass(mutation(restored,{version:1,characterId:imported.context.characterId,rest:'long-rest'}));
  assert.equal(restored.read().characterSheet.counters.find(row=>row.id===counterId).current,1);
  assert.equal(restored.read().touchedSpells[0].choice.spellId,spellId);
 }finally{reader.close();}
});

test('native Initiate spell export preserves class choice and an exhausted use on flag-off startup',t=>{
 const {store,view,filename}=preparedMulticlass(t,{initiateSpellWrites:true,spellFeatCounterWrites:true});
 store.catalog.installBundled({version:store.catalog.previewBundled().version});
 const pack=JSON.parse(readFileSync(new URL('../catalog/legacy-2014-tasha-feats.json',import.meta.url),'utf8'));
 store.catalog.importEntries(pack,{apply:true,withBundledLinks:true});
 const featId='legacy:2014:mechanic:feat-artificer-initiate',spellId='srd51:2014:spell:cure-wounds';
 const gained=view.raiseMulticlass(raiseRequest(view,{choice:{kind:'feat',feat:{catalogId:featId,agreedWithGm:false}}}));
 const {counterId}=gained.initiateSpells[0];
 const choose=target=>mutation(target,{characterId:target.read().context.characterId,featId,spellId,
  classId:'artificer',agreedWithGm:false});
 const request=choose(view);
 assert.throws(()=>store.forUser(player,windowName).configureInitiateSpell(request),{status:403});
 assert.deepEqual(view.configureInitiateSpell(request).initiateSpells[0].choice.warnings,[]);
 view.changeCharacterCounter(mutation(view,{characterId:gained.context.characterId,counterId,delta:-1}));
 const file=view.exportActive('with-multiclass');
 assert.equal(file.game.schemaVersion,17);
 assert.ok(file.game.catalog.entries.some(row=>row.id===spellId));
 const imported=view.importActive(mutation(view,{destination:'new-campaign',file}));
 store.selectContext(mutation(store,{context:imported.context}));
 const reader=openStore(filename,{...options,spellFeatCounterWrites:true});
 try{
  assert.doesNotThrow(()=>createApp(reader,{classAdvancement:true}));
  const restored=reader.forUser(player,windowName,{write:true});
  const [row]=restored.read().initiateSpells;
  assert.equal(row.writable,false);
  assert.equal(row.choice.spellId,spellId);
  assert.equal(row.ability,'int');
  restored.restMulticlass(mutation(restored,{version:1,characterId:imported.context.characterId,rest:'short-rest'}));
  assert.equal(restored.read().characterSheet.counters.find(row=>row.id===counterId).current,0);
  assert.throws(()=>restored.configureInitiateSpell(choose(restored)),{status:403});
  restored.restMulticlass(mutation(restored,{version:1,characterId:imported.context.characterId,rest:'long-rest'}));
  assert.equal(restored.read().characterSheet.counters.find(row=>row.id===counterId).current,1);
  assert.deepEqual(restored.read().spellbook,gained.spellbook);
 }finally{reader.close();}
});

test('native Strixhaven keeps the college and chosen ability with writes disabled after v17 import',t=>{
 const {store,view,filename}=preparedMulticlass(t,{strixhavenSpellWrites:true,spellFeatCounterWrites:true});
 store.catalog.installBundled({version:store.catalog.previewBundled().version});
 const pack=JSON.parse(readFileSync(new URL('../catalog/legacy-2014-setting-feats.json',import.meta.url),'utf8'));
 store.catalog.importEntries(pack,{apply:true,withBundledLinks:true});
 const featId='legacy:2014:mechanic:feat-strixhaven-initiate',spellId='srd51:2014:spell:bless';
 const gained=view.raiseMulticlass(raiseRequest(view,{choice:{kind:'feat',feat:{catalogId:featId,agreedWithGm:false}}}));
 const {counterId}=gained.initiateSpells[0];
 const choose=target=>mutation(target,{characterId:target.read().context.characterId,featId,spellId,
  college:'silverquill',ability:'int',agreedWithGm:false});
 assert.throws(()=>store.forUser(player,windowName).configureInitiateSpell(choose(view)),{status:403});
 const confirmed=view.configureInitiateSpell(choose(view));
 assert.deepEqual(confirmed.initiateSpells[0].choice.warnings,[]);
 view.changeCharacterCounter(mutation(view,{characterId:gained.context.characterId,counterId,delta:-1}));
 const file=view.exportActive('with-multiclass');
 assert.equal(file.game.schemaVersion,17);
 assert.ok(file.game.catalog.entries.some(entry=>entry.id===spellId));
 const imported=view.importActive(mutation(view,{destination:'new-campaign',file}));
 store.selectContext(mutation(store,{context:imported.context}));
 const reader=openStore(filename,{...options,spellFeatCounterWrites:true,initiateSpellWrites:true});
 try{
  assert.doesNotThrow(()=>createApp(reader,{classAdvancement:true}));
  const restored=reader.forUser(player,windowName,{write:true});
  const read=()=>restored.read();
  const [saved]=read().initiateSpells;
  assert.equal(saved.writable,false);
  assert.equal(saved.ability,'int');
  assert.equal(saved.initiate.collegeId,'silverquill');
  assert.equal(saved.choice.spellId,spellId);
  restored.restMulticlass(mutation(restored,{version:1,characterId:imported.context.characterId,rest:'short-rest'}));
  assert.equal(read().characterSheet.counters.find(row=>row.id===counterId).current,0);
  assert.throws(()=>restored.configureInitiateSpell(choose(restored)),{status:403});
  restored.restMulticlass(mutation(restored,{version:1,characterId:imported.context.characterId,rest:'long-rest'}));
  assert.equal(read().characterSheet.counters.find(row=>row.id===counterId).current,1);
  assert.deepEqual(read().spellbook,gained.spellbook);
 }finally{reader.close();}
});

test('native Divinely Favored preserves Augury and the chosen spell when only its writing flag is off',t=>{
 const {store,view,filename}=preparedMulticlass(t,{divinelyFavoredSpellWrites:true,dragonlanceMagicCounterWrites:true});
 store.catalog.installBundled({version:store.catalog.previewBundled().version});
 const pack=JSON.parse(readFileSync(new URL('../catalog/legacy-2014-dragonlance-feats.json',import.meta.url),'utf8'));
 store.catalog.importEntries(pack,{apply:true,withBundledLinks:true});
 const featId='legacy:2014:mechanic:feat-divinely-favored',spellId='srd51:2014:spell:hellish-rebuke';
 const gained=view.raiseMulticlass(raiseRequest(view,{choice:{kind:'feat',feat:{catalogId:featId,agreedWithGm:false}}}));
 const [{counterId,fixedSpell}]=gained.initiateSpells;
 const pick=target=>mutation(target,{characterId:target.read().context.characterId,featId,spellId,
  alignment:'evil',ability:'int',agreedWithGm:false});
 assert.throws(()=>store.forUser(player,windowName).configureInitiateSpell(pick(view)),{status:403});
 assert.deepEqual(view.configureInitiateSpell(pick(view)).initiateSpells[0].choice.warnings,[]);
 view.changeCharacterCounter(mutation(view,{characterId:gained.context.characterId,counterId:fixedSpell.counterId,delta:-1}));
 const file=view.exportActive('with-multiclass');
 assert.equal(file.game.schemaVersion,17);
 assert.ok(file.game.catalog.entries.some(entry=>entry.id===fixedSpell.id));
 const imported=view.importActive(mutation(view,{destination:'new-campaign',file}));
 store.selectContext(mutation(store,{context:imported.context}));
 const reader=openStore(filename,{...options,dragonlanceMagicCounterWrites:true});
 try{
  assert.doesNotThrow(()=>createApp(reader,{classAdvancement:true}));
  const restored=reader.forUser(player,windowName,{write:true});
  const read=()=>restored.read();
  const [saved]=read().initiateSpells;
  assert.equal(saved.writable,false);
  assert.equal(saved.ability,'int');
  assert.equal(saved.initiate.alignmentId,'evil');
  assert.equal(saved.choice.spellId,spellId);
  assert.equal(saved.fixedSpell.counterId,fixedSpell.counterId);
  assert.throws(()=>restored.configureInitiateSpell(pick(restored)),{status:403});
  restored.restMulticlass(mutation(restored,{version:1,characterId:imported.context.characterId,rest:'short-rest'}));
  const balance=id=>read().characterSheet.counters.find(row=>row.id===id).current;
  assert.equal(balance(fixedSpell.counterId),0);
  assert.equal(balance(counterId),1);
  restored.restMulticlass(mutation(restored,{version:1,characterId:imported.context.characterId,rest:'long-rest'}));
  assert.equal(balance(fixedSpell.counterId),1);
  assert.equal(balance(counterId),1);
  assert.deepEqual(read().spellbook,gained.spellbook);
 }finally{reader.close();}
});

test('native Cartomancer distinguishes class and shared circles through both trusted long-rest paths',t=>{
 const {store,view,filename}=preparedMulticlass(t,{cartomancerWrites:true});
 store.catalog.installBundled({version:store.catalog.previewBundled().version});
 const feats=JSON.parse(readFileSync(new URL('../catalog/legacy-2014-setting-feats.json',import.meta.url),'utf8'));
 store.catalog.importEntries(feats,{apply:true,withBundledLinks:true});
 const catalogId='legacy:2014:mechanic:feat-cartomancer';
 view.raiseMulticlass(raiseRequest(view,{choice:{kind:'feat',feat:{catalogId,agreedWithGm:false}}}));
 const {characterId}=view.read().context;
 const rest=request=>mutation(view,{version:1,characterId,...request});
 view.restMulticlass(rest({rest:'short-rest'}));
 assert.equal(view.read().cartomancer.canPrepare,false);
 const first=rest({rest:'long-rest'});
 view.restMulticlass(first);
 assert.equal(view.restMulticlass(first).replayed,true);
 assert.equal(view.read().cartomancer.restId,first.mutationId);
 const spellId='srd51:2014:spell:dimension-door';
 const preview=view.cartomancerPreview(new URLSearchParams({classId:'wizard',spellId}));
 assert.deepEqual(preview.warnings,['own-circle']);
 const prepare=mutation(view,{characterId,action:'prepare',restId:first.mutationId,classId:'wizard',spellId,
   agreedWithGm:true,replaceActive:false});
 assert.throws(()=>store.forUser(player,windowName).changeCartomancer(prepare),{status:403});
 assert.throws(()=>view.changeCartomancer({...prepare,characterId:randomUUID()}),{status:409});
 assert.deepEqual(view.changeCartomancer(prepare).cartomancer.card.warnings,preview.warnings);
 const state=view.read().state;
 const after=mutation(view,{characterId,label:'Подтверждённый отдых',state:{...state,hp:state.maxHp,tempHp:0,concentration:null}});
 view.restProfile(after);
 assert.deepEqual(view.read().cartomancer.card.warnings,['own-circle']);
 assert.equal(view.read().cartomancer.card.restId,first.mutationId);
 assert.equal(view.read().cartomancer.restId,after.mutationId);
 const file=view.exportActive('with-multiclass');
 assert.equal(file.game.schemaVersion,17);
 assert.ok(file.game.catalog.entries.some(row=>row.id===spellId));
 view.importActive(mutation(view,{destination:'new-campaign',file}));
 store.selectContext(mutation(store,{context:view.read().context}));
 const reader=openStore(filename,options);
 try{
  assert.doesNotThrow(()=>createApp(reader,{classAdvancement:true}));
  const reopened=reader.forUser(player,windowName,{write:true});
  assert.equal(reopened.read().cartomancer.card.spellId,spellId);
  assert.equal(reopened.read().cartomancer.writable,false);
  assert.throws(()=>reopened.changeCartomancer(mutation(reopened,{characterId:reopened.read().context.characterId,
    action:'use',restId:first.mutationId})),{status:403});
  reopened.restMulticlass(mutation(reopened,{version:1,rest:'long-rest',characterId:reopened.read().context.characterId}));
  assert.equal(reopened.read().cartomancer.restId,after.mutationId);
 }finally{reader.close();}
});

test('native feat ability counters keep short and long rest rules after v17 transfer',t=>{
 const {store,view,filename}=preparedMulticlass(t,{abilityFeatCounterWrites:true});
 for(const pack of ['legacy-2014-tasha-feats.json','legacy-2014-xgte-feats.json','legacy-2014-setting-feats.json']){
  store.catalog.importEntries(JSON.parse(readFileSync(new URL('../catalog/'+pack,import.meta.url),'utf8')),
    {apply:true,withBundledLinks:true});
 }
 const cases=[['orcish-fury','artificer-class'],['metamagic-adept','wizard-class'],['strixhaven-mascot','wizard-class']];
 const ids=cases.map(([slug,classKey])=>{
  const catalogId='legacy:2014:mechanic:feat-'+slug;
  const gained=view.raiseMulticlass(raiseRequest(view,{classKey,choice:{kind:'feat',feat:{catalogId,agreedWithGm:true}}}));
  return gained.classFeats.find(row=>row.catalogId===catalogId).chargeCounterId;
 });
 const balances=target=>ids.map(id=>target.read().characterSheet.counters.find(row=>row.id===id).current);
 assert.deepEqual(balances(view),[1,2,1]);
 const {context:{characterId},state,spellbook}=view.read();
 for(const counterId of ids)view.changeCharacterCounter(mutation(view,{characterId,counterId,delta:-1}));
 assert.deepEqual(view.read().state,state);
 assert.deepEqual(view.read().spellbook,spellbook);
 const file=view.exportActive('with-multiclass');
 assert.equal(file.game.schemaVersion,17);
 const saved=view.importActive(mutation(view,{destination:'new-campaign',file}));
 assert.deepEqual(balances(view),[0,1,0]);
 const reader=openStore(filename,options);
 try{
  const compatible=reader.forUser(player,windowName,{write:true});
  assert.equal(compatible.read().advancementAbilityFeatCounterWritesEnabled,undefined);
  const rest=kind=>mutation(compatible,{version:1,characterId:saved.context.characterId,rest:kind});
  compatible.restMulticlass(rest('short-rest'));
  assert.deepEqual(balances(compatible),[1,1,0]);
  compatible.restMulticlass(rest('long-rest'));
  assert.deepEqual(balances(compatible),[1,2,1]);
 }finally{reader.close();}
});

test('native spell feat sources preserve independent uses and correct rest through v17',t=>{
 const {store,view,filename}=preparedMulticlass(t,{spellFeatCounterWrites:true});
 for(const pack of ['legacy-2014-tasha-feats.json','legacy-2014-setting-feats.json']){
  store.catalog.importEntries(JSON.parse(readFileSync(new URL('../catalog/'+pack,import.meta.url),'utf8')),
    {apply:true,withBundledLinks:true});
 }
 const gains=[['fey-touched','artificer-class'],['shadow-touched','wizard-class'],['aberrant-dragonmark','wizard-class']];
 const ids=[];
 for(const [slug,classKey] of gains){
  const catalogId='legacy:2014:mechanic:feat-'+slug;
  const gained=view.raiseMulticlass(raiseRequest(view,{classKey,choice:{kind:'feat',feat:{catalogId,agreedWithGm:true}}}));
  const origin=gained.classFeats.find(row=>row.catalogId===catalogId);
  ids.push(...(origin.chargeCounterId?[origin.chargeCounterId]:Object.values(origin.chargeCounters)));
 }
 assert.equal(new Set(ids).size,5);
 const balances=target=>ids.map(id=>target.read().characterSheet.counters.find(row=>row.id===id).current);
 assert.deepEqual(balances(view),[1,1,1,1,1]);
 const {context:{characterId},state,spellbook}=view.read();
 for(const counterId of ids)view.changeCharacterCounter(mutation(view,{characterId,counterId,delta:-1}));
 assert.deepEqual(view.read().state,state);
 assert.deepEqual(view.read().spellbook,spellbook);
 const file=view.exportActive('with-multiclass');
 assert.equal(file.game.schemaVersion,17);
 const saved=view.importActive(mutation(view,{destination:'new-campaign',file}));
 assert.deepEqual(balances(view),[0,0,0,0,0]);
 const reader=openStore(filename,options);
 try{
  const compatible=reader.forUser(player,windowName,{write:true});
  assert.equal(compatible.read().advancementSpellFeatCounterWritesEnabled,undefined);
  const rest=kind=>mutation(compatible,{version:1,characterId:saved.context.characterId,rest:kind});
  compatible.restMulticlass(rest('short-rest'));
  assert.deepEqual(balances(compatible),[0,0,0,0,1]);
  compatible.restMulticlass(rest('long-rest'));
  assert.deepEqual(balances(compatible),[1,1,1,1,1]);
 }finally{reader.close();}
});

test('native Dragonlance magic scales Magical Balance without increasing the selected spell uses',t=>{
 const {store,view,filename}=preparedMulticlass(t,{dragonlanceMagicCounterWrites:true});
 const pack=JSON.parse(readFileSync(new URL('../catalog/legacy-2014-dragonlance-feats.json',import.meta.url),'utf8'));
 store.catalog.importEntries(pack,{apply:true,withBundledLinks:true});
 const gain=(slug,classKey)=>{
  const catalogId='legacy:2014:mechanic:feat-'+slug;
  const result=view.raiseMulticlass(raiseRequest(view,{classKey,choice:{kind:'feat',feat:{catalogId,agreedWithGm:true}}}));
  return result.classFeats.find(row=>row.catalogId===catalogId);
 };
 const red=gain('adept-of-the-red-robes','artificer-class').chargeCounters;
 const black=gain('adept-of-the-black-robes','wizard-class').chargeCounterId;
 const white=gain('adept-of-the-white-robes','wizard-class').chargeCounterId;
 const balance=red['red-robes-magical-balance'];
 const ids=[red['red-robes-selected-spell'],balance,black,white];
 const balances=target=>ids.map(id=>{
  const row=target.read().characterSheet.counters.find(counter=>counter.id===id);
  return [row.current,row.max];
 });
 assert.deepEqual(balances(view),[[1,1],[4,4],[1,1],[1,1]]);
 const {context:{characterId},state,spellbook}=view.read();
 for(const counterId of ids)view.changeCharacterCounter(mutation(view,{characterId,counterId,delta:-1}));
 assert.deepEqual(view.read().state,state);
 assert.deepEqual(view.read().spellbook,spellbook);
 const entered=view.enterMulticlass(entryRequest(view,{classId:'fighter',agreedWithGm:true,selections:[]}));
 assert.equal(entered.characterSheet.level,13);
 assert.deepEqual(balances(view),[[0,1],[4,5],[0,1],[0,1]]);
 const file=view.exportActive('with-multiclass');
 assert.equal(file.game.schemaVersion,17);
 const transferred=view.importActive(mutation(view,{destination:'new-campaign',file}));
 const reader=openStore(filename,options);
 try{
  const compatible=reader.forUser(player,windowName,{write:true});
  assert.equal(compatible.read().advancementDragonlanceMagicCounterWritesEnabled,undefined);
  const rest=kind=>mutation(compatible,{version:1,characterId:transferred.context.characterId,rest:kind});
  compatible.restMulticlass(rest('short-rest'));
  assert.deepEqual(balances(compatible),[[0,1],[4,5],[0,1],[0,1]]);
  compatible.restMulticlass(rest('long-rest'));
  assert.deepEqual(balances(compatible),[[1,1],[5,5],[1,1],[1,1]]);
 }finally{reader.close();}
});

test('native Portal Sense and Outlands charges compose with other feats and compatible reads',t=>{
 const {store,view,filename}=preparedMulticlass(t,{ancestryMagicCounterWrites:true,planarUtilityCounterWrites:true});
 for(const pack of ['legacy-2014-planar-feats.json','legacy-2014-xgte-feats.json']){
  const entries=JSON.parse(readFileSync(new URL('../catalog/'+pack,import.meta.url),'utf8'));
  store.catalog.importEntries(entries,{apply:true,withBundledLinks:true});
 }
 const gain=(slug,classKey)=>{
  const catalogId='legacy:2014:mechanic:feat-'+slug;
  const result=view.raiseMulticlass(raiseRequest(view,{classKey,choice:{kind:'feat',feat:{catalogId,agreedWithGm:true}}}));
  return result.classFeats.find(row=>row.catalogId===catalogId);
 };
 const envoy=gain('outlands-envoy','artificer-class');
 const fey=gain('fey-teleportation','wizard-class');
 const wanderer=gain('planar-wanderer','wizard-class');
 const ids=[...Object.values(envoy.chargeCounters),fey.chargeCounterId,wanderer.chargeCounterId];
 const balances=target=>ids.map(id=>target.read().characterSheet.counters.find(counter=>counter.id===id).current);
 assert.deepEqual(balances(view),[1,1,1,1]);
 const characterId=view.read().context.characterId;
 for(const counterId of ids)view.changeCharacterCounter(mutation(view,{characterId,counterId,delta:-1}));
 const file=view.exportActive('with-multiclass');
 assert.equal(file.game.schemaVersion,17);
 const transferred=view.importActive(mutation(view,{destination:'new-campaign',file}));
 assert.deepEqual(balances(view),[0,0,0,0]);
 const reader=openStore(filename,options);
 try{
  const compatible=reader.forUser(player,windowName,{write:true});
  assert.equal(compatible.read().advancementPlanarUtilityCounterWritesEnabled,undefined);
  const rest=kind=>mutation(compatible,{version:1,characterId:transferred.context.characterId,rest:kind});
  compatible.restMulticlass(rest('short-rest'));
  assert.deepEqual(balances(compatible),[0,0,1,0]);
  compatible.restMulticlass(rest('long-rest'));
  assert.deepEqual(balances(compatible),[1,1,1,1]);
 }finally{reader.close();}
});

test('native Bigby feat uses survive class entry, transfer and a compatible flag-off reader',t=>{
 const {store,view,filename}=preparedMulticlass(t,{bigbyCounterWrites:true});
 const pack=JSON.parse(readFileSync(new URL('../catalog/legacy-2014-bigby-feats.json',import.meta.url),'utf8'));
 store.catalog.importEntries(pack,{apply:true,withBundledLinks:true});
 const getFeat=slug=>'legacy:2014:mechanic:feat-'+slug;
 const gains=[
  ['strike-of-the-giants','artificer-class'],
  ['fury-of-the-frost-giant','wizard-class'],
  ['keenness-of-the-stone-giant','wizard-class'],
 ];
 const ids=gains.map(([slug,classKey])=>{
  const catalogId=getFeat(slug);
  const result=view.raiseMulticlass(raiseRequest(view,{classKey,choice:{kind:'feat',feat:{catalogId,agreedWithGm:true}}}));
  return result.classFeats.find(row=>row.catalogId===catalogId).chargeCounterId;
 });
 assert.deepEqual(view.read().proficiencyFeatCounterIds,ids);
 const balances=target=>ids.map(id=>{
  const row=target.read().characterSheet.counters.find(counter=>counter.id===id);
  return [row.current,row.max];
 });
 assert.deepEqual(balances(view),ids.map(()=>[4,4]));
 const {state,context:{characterId}}=view.read();
 for(const counterId of ids)view.changeCharacterCounter(mutation(view,{characterId,counterId,delta:-1}));
 assert.deepEqual(view.read().state,state);
 const entered=view.enterMulticlass(entryRequest(view,{classId:'fighter',agreedWithGm:true,selections:[]}));
 assert.equal(entered.characterSheet.level,13);
 assert.deepEqual(balances(view),ids.map(()=>[4,5]));
 const file=view.exportActive('with-multiclass');
 assert.equal(file.game.schemaVersion,17);
 const transferred=view.importActive(mutation(view,{destination:'new-campaign',file}));
 assert.deepEqual(transferred.classFeats,entered.classFeats);
 const reader=openStore(filename,options);
 try{
  const compatible=reader.forUser(player,windowName,{write:true});
  assert.equal(compatible.read().advancementBigbyCounterWritesEnabled,undefined);
  const rest=kind=>mutation(compatible,{version:1,characterId:transferred.context.characterId,rest:kind});
  compatible.restMulticlass(rest('short-rest'));
  assert.deepEqual(balances(compatible),ids.map(()=>[4,5]));
  compatible.restMulticlass(rest('long-rest'));
  assert.deepEqual(balances(compatible),ids.map(()=>[5,5]));
 }finally{reader.close();}
});

test('native Solamnia feat balances persist on class entry and compatible v17 reads',t=>{
 const {store,view,filename}=preparedMulticlass(t,{solamniaCounterWrites:true});
 const pack=JSON.parse(readFileSync(new URL('../catalog/legacy-2014-dragonlance-feats.json',import.meta.url),'utf8'));
 store.catalog.importEntries(pack,{apply:true,withBundledLinks:true});
 const gain=(name,fields={})=>{
  const catalogId='legacy:2014:mechanic:feat-'+name;
  const result=view.raiseMulticlass(raiseRequest(view,{...fields,choice:{kind:'feat',feat:{catalogId,agreedWithGm:true}}}));
  return result.classFeats.find(row=>row.catalogId===catalogId).chargeCounterId;
 };
 const ids=[gain('squire-of-solamnia'),gain('knight-of-the-crown',{classKey:'wizard-class'}),gain('knight-of-the-rose',{classKey:'wizard-class'})];
 const balances=target=>ids.map(id=>{
  const row=target.read().characterSheet.counters.find(counter=>counter.id===id);
  return [row.current,row.max];
 });
 assert.deepEqual(view.read().proficiencyFeatCounterIds,ids);
 assert.deepEqual(balances(view),[[4,4],[4,4],[4,4]]);
 const {context,state}=view.read();
 for(const counterId of ids)view.changeCharacterCounter(mutation(view,{characterId:context.characterId,counterId,delta:-1}));
 assert.deepEqual(view.read().state,state);
 const entered=view.enterMulticlass(entryRequest(view,{classId:'fighter',agreedWithGm:true,selections:[]}));
 assert.equal(entered.characterSheet.level,13);
 assert.deepEqual(balances(view),[[4,5],[4,5],[4,5]]);
 const file=view.exportActive('with-multiclass');
 assert.equal(file.game.schemaVersion,17);
 const transferred=view.importActive(mutation(view,{destination:'new-campaign',file}));
 assert.deepEqual(transferred.classFeats,entered.classFeats);
 const reader=openStore(filename,options);
 try{
  const compatible=reader.forUser(player,windowName,{write:true});
  assert.equal(compatible.read().advancementSolamniaCounterWritesEnabled,undefined);
  const rest=kind=>mutation(compatible,{version:1,characterId:transferred.context.characterId,rest:kind});
  compatible.restMulticlass(rest('short-rest'));
  assert.deepEqual(balances(compatible),[[4,5],[4,5],[4,5]]);
  compatible.restMulticlass(rest('long-rest'));
  assert.deepEqual(balances(compatible),[[5,5],[5,5],[5,5]]);
 }finally{reader.close();}
});

test('native Planescape feat balances persist on class entry and compatible v17 reads',t=>{
 const {store,view,filename}=preparedMulticlass(t,{planarFeatCounterWrites:true});
 const pack=JSON.parse(readFileSync(new URL('../catalog/legacy-2014-planar-feats.json',import.meta.url),'utf8'));
 store.catalog.importEntries(pack,{apply:true,withBundledLinks:true});
 const gain=(name,fields={})=>{
  const catalogId='legacy:2014:mechanic:feat-'+name;
  const result=view.raiseMulticlass(raiseRequest(view,{...fields,choice:{kind:'feat',feat:{catalogId,agreedWithGm:true}}}));
  return result.classFeats.find(row=>row.catalogId===catalogId).chargeCounterId;
 };
 const ids=[gain('agent-of-order'),gain('baleful-scion',{classKey:'wizard-class'}),gain('righteous-heritor',{classKey:'wizard-class'})];
 const balances=target=>ids.map(id=>{
  const row=target.read().characterSheet.counters.find(counter=>counter.id===id);
  return [row.current,row.max];
 });
 assert.deepEqual(view.read().proficiencyFeatCounterIds,ids);
 assert.deepEqual(balances(view),[[4,4],[4,4],[4,4]]);
 const {context,state}=view.read();
 for(const counterId of ids)view.changeCharacterCounter(mutation(view,{characterId:context.characterId,counterId,delta:-1}));
 assert.deepEqual(view.read().state,state);
 const entered=view.enterMulticlass(entryRequest(view,{classId:'fighter',agreedWithGm:true,selections:[]}));
 assert.equal(entered.characterSheet.level,13);
 assert.deepEqual(balances(view),[[4,5],[4,5],[4,5]]);
 const file=view.exportActive('with-multiclass');
 assert.equal(file.game.schemaVersion,17);
 const transferred=view.importActive(mutation(view,{destination:'new-campaign',file}));
 assert.deepEqual(transferred.classFeats,entered.classFeats);
 const reader=openStore(filename,options);
 try{
  const compatible=reader.forUser(player,windowName,{write:true});
  assert.equal(compatible.read().advancementPlanarFeatCounterWritesEnabled,undefined);
  const rest=kind=>mutation(compatible,{version:1,characterId:transferred.context.characterId,rest:kind});
  compatible.restMulticlass(rest('short-rest'));
  assert.deepEqual(balances(compatible),[[4,5],[4,5],[4,5]]);
  compatible.restMulticlass(rest('long-rest'));
  assert.deepEqual(balances(compatible),[[5,5],[5,5],[5,5]]);
 }finally{reader.close();}
});

test('native ancestry magic transfers three independent uses and does not restore them on a short rest',t=>{
 const {store,view,filename}=preparedMulticlass(t,{ancestryMagicCounterWrites:true});
 const gnomeId='legacy:2014:mechanic:feat-svirfneblin-magic';
 const feyId='legacy:2014:mechanic:feat-fey-teleportation';
 for(const pack of ['legacy-2014-setting-feats.json','legacy-2014-xgte-feats.json']){
  const data=JSON.parse(readFileSync(new URL('../catalog/'+pack,import.meta.url),'utf8'));
  store.catalog.importEntries(data,{apply:true,withBundledLinks:true});
 }
 const gain=(catalogId,fields)=>view.raiseMulticlass(raiseRequest(view,{...fields,choice:{kind:'feat',feat:{catalogId,agreedWithGm:true}}}));
 const gnome=gain(gnomeId).classFeats.find(row=>row.catalogId===gnomeId).chargeCounters;
 const gained=gain(feyId,{classKey:'wizard-class'});
 const fey=gained.classFeats.find(row=>row.catalogId===feyId).chargeCounterId;
 const ids=[...Object.values(gnome),fey],characterId=gained.context.characterId;
 const balances=target=>ids.map(id=>target.read().characterSheet.counters.find(counter=>counter.id===id).current);
 assert.equal(ids.length,4);
 for(const counterId of ids)view.changeCharacterCounter(mutation(view,{characterId,counterId,delta:-1}));
 const file=view.exportActive('with-multiclass');
 assert.equal(file.game.schemaVersion,17);
 const missing=structuredClone(file);
 delete missing.classGraph.feats.find(row=>row.origin.catalogId===gnomeId).origin.chargeCounters['svirfneblin-blur'];
 assert.throws(()=>view.importActive(mutation(view,{destination:'new-campaign',file:missing})),{status:422});
 const transferred=view.importActive(mutation(view,{destination:'new-campaign',file}));
 assert.deepEqual(balances(view),[0,0,0,0]);
 const reader=openStore(filename,options);
 try{
  const compatible=reader.forUser(player,windowName,{write:true});
  assert.equal(compatible.read().advancementAncestryMagicCounterWritesEnabled,undefined);
  const rest=kind=>mutation(compatible,{version:1,characterId:transferred.context.characterId,rest:kind});
  compatible.restMulticlass(rest('short-rest'));
  assert.deepEqual(balances(compatible),[0,0,0,1]);
  compatible.restMulticlass(rest('long-rest'));
  assert.deepEqual(balances(compatible),[1,1,1,1]);
 }finally{reader.close();}
});

test('native Dragon Gifts preserve manual maxima, independent spent counters and both rest rules',t=>{
 const {store,view,filename}=preparedMulticlass(t,{dragonGiftCounterWrites:true});
 const gemId='legacy:2014:mechanic:feat-gift-of-gem-dragon',metallicId='legacy:2014:mechanic:feat-gift-of-metallic-dragon';
 const pack=JSON.parse(readFileSync(new URL('../catalog/legacy-2014-setting-feats.json',import.meta.url),'utf8'));
 store.catalog.importEntries(pack,{apply:true,withBundledLinks:true});
 const gain=(catalogId,fields)=>view.raiseMulticlass(raiseRequest(view,{...fields,choice:{kind:'feat',feat:{catalogId,agreedWithGm:true}}}));
 const gem=gain(gemId).classFeats.find(row=>row.catalogId===gemId).chargeCounterId;
 const acquired=gain(metallicId,{classKey:'wizard-class'});
 const {chargeCounters}=acquired.classFeats.find(row=>row.catalogId===metallicId);
 const heal=chargeCounters['metallic-dragon-healing'],wings=chargeCounters['metallic-dragon-wings'];
 const row=(target,id)=>target.read().characterSheet.counters.find(counter=>counter.id===id);
 const values=target=>[gem,heal,wings].map(id=>[row(target,id).current,row(target,id).max]);
 assert.deepEqual(acquired.proficiencyFeatCounterIds,[gem,wings]);
 assert.deepEqual(values(view),[[4,4],[1,1],[4,4]]);
 const characterId=acquired.context.characterId;
 for(const counterId of [gem,heal,wings]){
  view.changeCharacterCounter(mutation(view,{characterId,counterId,delta:-1}));
 }
 const spent=view.read().characterSheet;
 const manual={...spent,counters:spent.counters.map(counter=>counter.id===gem?{...counter,max:6}:counter)};
 view.saveCharacterSheet(mutation(view,{characterId,sheet:manual}));
 view.raiseMulticlass(raiseRequest(view,{classKey:'wizard-class',choice:{kind:'manual'}}));
 const entered=view.enterMulticlass(entryRequest(view,{classId:'fighter',agreedWithGm:true,selections:[]}));
 assert.equal(entered.characterSheet.level,13);
 assert.deepEqual(values(view),[[3,6],[0,1],[4,5]]);
 const file=view.exportActive('with-multiclass');
 assert.equal(file.game.schemaVersion,17);
 const transferred=view.importActive(mutation(view,{destination:'new-campaign',file}));
 assert.deepEqual(values(view),[[3,6],[0,1],[4,5]]);
 assert.deepEqual(transferred.classFeats,entered.classFeats);
 const reader=openStore(filename,options);
 try{
  const compatible=reader.forUser(player,windowName,{write:true});
  assert.equal(compatible.read().advancementDragonGiftCounterWritesEnabled,undefined);
  const rest=kind=>mutation(compatible,{version:1,characterId:transferred.context.characterId,rest:kind});
  compatible.restMulticlass(rest('short-rest'));
  assert.deepEqual(values(compatible),[[3,6],[0,1],[4,5]]);
  compatible.restMulticlass(rest('long-rest'));
  assert.deepEqual(values(compatible),[[6,6],[1,1],[5,5]]);
  assert.equal(row(compatible,gem).maximumOverridden,true);
 }finally{reader.close();}
});

test('native Chromatic Dragon starts at total-level proficiency and updates the spent balance on entering another class',t=>{
 const {store,view}=preparedMulticlass(t,{chromaticDragonCounterWrites:true});
 const catalogId='legacy:2014:mechanic:feat-gift-of-chromatic-dragon';
 const pack=JSON.parse(readFileSync(new URL('../catalog/legacy-2014-setting-feats.json',import.meta.url),'utf8'));
 store.catalog.importEntries(pack,{apply:true,withBundledLinks:true});
 const request=raiseRequest(view,{choice:{kind:'feat',feat:{catalogId}}});
 const acquired=view.raiseMulticlass(request);
 const {chargeCounters}=acquired.classFeats.find(row=>row.catalogId===catalogId);
 const resistance=chargeCounters['chromatic-dragon-resistance'],infusion=chargeCounters['chromatic-dragon-infusion'];
 const balance=id=>view.read().characterSheet.counters.find(row=>row.id===id);
 const spend=id=>view.changeCharacterCounter(mutation(view,{characterId:view.read().context.characterId,counterId:id,delta:-1}));
 assert.equal(acquired.characterSheet.level,10);
 assert.deepEqual(acquired.proficiencyFeatCounterIds,[resistance]);
 assert.equal(balance(resistance).max,4);
 assert.equal(balance(infusion).max,1);
 spend(resistance);
 spend(infusion);
 const nextWizard=()=>view.raiseMulticlass(raiseRequest(view,{classKey:'wizard-class',choice:{kind:'manual'}}));
 nextWizard();
 nextWizard();
 assert.equal(view.read().characterSheet.level,12);
 assert.equal(balance(resistance).current,3);
 const beforeBoundary=view.exportActive('with-multiclass');
 nextWizard();
 assert.equal(view.read().characterSheet.level,13);
 assert.equal(balance(resistance).max,5);
 assert.equal(balance(resistance).current,4);
 view.importActive(mutation(view,{destination:'new-campaign',file:beforeBoundary}));
 const entry=entryRequest(view,{classId:'fighter',agreedWithGm:true,selections:[]});
 const entered=view.enterMulticlass(entry);
 assert.equal(entered.characterSheet.level,13);
 assert.equal(balance(resistance).max,5);
 assert.equal(balance(resistance).current,4);
 assert.equal(balance(infusion).current,0);
 assert.equal(view.enterMulticlass(entry).replayed,true);
 const file=view.exportActive('with-multiclass');
 assert.equal(file.game.schemaVersion,17);
 assert.deepEqual(view.importActive(mutation(view,{destination:'new-campaign',file})).classFeats,entered.classFeats);
 const identifier=()=>view.read().context.characterId;
 view.restMulticlass(mutation(view,{version:1,characterId:identifier(),rest:'short-rest'}));
 assert.equal(balance(resistance).current,4);
 assert.equal(balance(infusion).current,0);
 view.restMulticlass(mutation(view,{version:1,characterId:identifier(),rest:'long-rest'}));
 assert.equal(balance(resistance).current,5);
 assert.equal(balance(infusion).current,1);
});

test('a native Chromatic Dragon manual maximum coexists with an ordinary history after the first class split',t=>{
 const {store,view,request}=configure(t,{chromaticDragonCounterWrites:true});
 const catalogId='legacy:2014:mechanic:feat-gift-of-chromatic-dragon';
 const pack=JSON.parse(readFileSync(new URL('../catalog/legacy-2014-setting-feats.json',import.meta.url),'utf8'));
 store.catalog.importEntries(pack,{apply:true,withBundledLinks:true});
 view.linkMulticlass(request);
 const {multiclassEntry:{classKey}}=view.enterMulticlass(entryRequest(view,{classId:'wizard',agreedWithGm:true,selections:[]}));
 const acquired=view.raiseMulticlass(raiseRequest(view,{classKey,choice:{kind:'feat',feat:{catalogId,agreedWithGm:true}}}));
 const {chargeCounters}=acquired.classFeats.find(row=>row.catalogId===catalogId);
 const resistance=chargeCounters['chromatic-dragon-resistance'];
 const row=result=>result.characterSheet.counters.find(counter=>counter.id===resistance);
 assert.equal(row(acquired).max,3);
 const manual={...row(acquired),current:1,max:5};
 view.saveCharacterSheet(mutation(view,{characterId:acquired.context.characterId,sheet:{...acquired.characterSheet,
  counters:acquired.characterSheet.counters.map(counter=>counter.id===resistance?manual:counter)}}));
 const transferred=view.importActive(mutation(view,{destination:'new-campaign',file:view.exportActive('with-multiclass')}));
 assert.deepEqual(row(transferred),{...manual,maximumOverridden:true});
 const advanced=view.raiseMulticlass(raiseRequest(view,{classKey,choice:{kind:'manual'}}));
 assert.equal(advanced.characterSheet.level,9);
 assert.deepEqual(row(advanced),row(transferred));
 assert.deepEqual(advanced.classFeats,acquired.classFeats);
 const limits=snapshot=>new Map(snapshot.featCounterMaxima.map(({counterId,maximum})=>[counterId,maximum]));
 assert.equal(limits(transferred).get(resistance),3);
 assert.equal(limits(advanced).get(resistance),4);
 assert.equal(limits(advanced).get(chargeCounters['chromatic-dragon-infusion']),1);
 assert.equal(row(advanced).max,5);
});

test('raising a recorded class uses the class step and retroactive Constitution, then transfers its evidence',t=>{
 const {view,db,hero,context,filename}=preparedMulticlass(t);
 const before=view.read(),command=raiseRequest(view);
 assert.throws(()=>view.raiseMulticlass({...command,reviewedManually:false}),{status:422});
 assert.throws(()=>view.raiseMulticlass({...command,characterId:context.characterId}),{status:409});
 assert.throws(()=>view.raiseMulticlass({...command,expectedRevision:before.revision-1}),{status:409});
 assert.throws(()=>view.raiseMulticlass({...command,hitPoints:{kind:'roll',value:10}}),{status:422});
 assert.throws(()=>view.raiseMulticlass({...command,choice:{kind:'abilities',increases:{str:2,con:2}}}),{status:409});
 assert.deepEqual(view.read(),before);
 const saved=view.raiseMulticlass(command);
 assert.equal(saved.revision,before.revision+1);
 assert.equal(saved.characterSheet.level,10);
 assert.deepEqual(saved.state,{...before.state,maxHp:55});
 assert.deepEqual(saved.characterStats.abilities,{...before.characterStats.abilities,str:13,con:16});
 assert.equal(saved.characterStats.armorClass,0);
 assert.deepEqual(saved.characterSheet.counters,before.characterSheet.counters);
 const afterASI=readMulticlassGraph(db,hero);
 assert.deepEqual(afterASI.classes.map(({classId,level})=>[classId,level]),[['artificer',4],['wizard',6]]);
 assert.deepEqual(afterASI.events,[{key:command.mutationId,classKey:'artificer-class',
  classBefore:3,classAfter:4,heroBefore:9,heroAfter:10}]);
 assert.deepEqual(saved.multiclassRaise.review,{hitPointMethod:'fixed',choice:'abilities',agreedWithGm:false,
  maximumBefore:38,maximumAfter:55,abilityChanges:[{ability:'str',before:12,after:13},{ability:'con',before:15,after:16}],warnings:[]});
 assert.equal(marker(db).version,19);
 assert.equal(view.raiseMulticlass({...command,choice:{kind:'abilities',increases:{con:1,str:1}}}).replayed,true);
 assert.equal(view.read().revision,saved.revision);

 const bonusFeat={name:'Мастерская на колёсах',agreedWithGm:true};
 const second=raiseRequest(view,{classKey:'wizard-class',hitPoints:{kind:'manual',maximum:60},choice:{kind:'feat',feat:bonusFeat}});
 const next=view.raiseMulticlass(second);
 assert.equal(next.characterSheet.level,11);
 assert.equal(next.state.maxHp,60);
 assert.deepEqual(next.multiclassRaise.review.warnings,['feat-outside-class-step']);
 const graph=readMulticlassGraph(db,hero);
 assert.deepEqual(graph.feats,[{eventKey:second.mutationId,origin:bonusFeat}]);
 const file=view.exportActive('with-multiclass');
 assert.equal(file.schemaVersion,5);
 assert.equal(file.classGraph.eventReviews.length,2);
 const inconsistent=structuredClone(file);
 inconsistent.classGraph.eventReviews.find(row=>row.eventKey===second.mutationId).review.agreedWithGm=false;
 assert.throws(()=>parseMulticlassTransfer(inconsistent),/Invalid event review/);
 const lost=structuredClone(file);
 lost.classGraph.eventReviews.find(row=>row.eventKey===command.mutationId).review.abilityChanges[0].after=20;
 assert.throws(()=>parseMulticlassTransfer(lost),/Invalid recorded ability increases/);
 assert.throws(()=>openStore(filename,{classAdvancement:true}),{status:409});
 const restored=view.importActive(mutation(view,{destination:'new-campaign',file}));
 assert.deepEqual(restored.state,next.state);
 assert.deepEqual(restored.characterStats,next.characterStats);
 assert.deepEqual(readMulticlassGraph(db,restored.context.characterId),file.classGraph);
 assert.throws(()=>view.raiseMulticlass(command),{status:409});
});

test('linking an ordinary acquisition preserves one feat counter and its spent balance',t=>{
 const catalogId='legacy:2014:mechanic:feat-lucky';
 const {view,request}=configure(t,{legacyFeat:{catalogId,agreedWithGm:false}});
 const before=view.read();
 const [{chargeCounterId}]=before.classFeats;
 view.changeCharacterCounter(mutation(view,{characterId:before.context.characterId,counterId:chargeCounterId,delta:-1}));
 const linked=view.linkMulticlass({...request,expectedRevision:view.read().revision});
 assert.deepEqual(linked.classFeats,before.classFeats);
 assert.equal(linked.characterSheet.counters.find(row=>row.id===chargeCounterId).current,2);
 const pack=view.exportActive('with-multiclass');
 assert.equal(pack.game.schemaVersion,17);
 assert.equal(pack.classGraph.feats[0].origin.chargeCounterId,chargeCounterId);
 const restored=view.importActive(mutation(view,{destination:'new-campaign',file:pack}));
 assert.deepEqual(restored.classFeats,linked.classFeats);
 assert.deepEqual(restored.characterSheet.counters,linked.characterSheet.counters);
});

test('native Second Chance checks the active session and writer and recovers after v17 transfer',t=>{
 const {store,view,filename}=preparedMulticlass(t,{secondChanceCounterWrites:true});
 const catalogId='legacy:2014:mechanic:feat-second-chance';
 const pack=JSON.parse(readFileSync(new URL('../catalog/legacy-2014-xgte-feats.json',import.meta.url),'utf8'));
 store.catalog.importEntries(pack,{apply:true,withBundledLinks:true});
 const acquired=view.raiseMulticlass(raiseRequest(view,{choice:{kind:'feat',feat:{catalogId,agreedWithGm:true}}}));
 const charge=acquired.classFeats[0].chargeCounterId;
 const spend=()=>view.changeCharacterCounter(mutation(view,{characterId:view.read().context.characterId,counterId:charge,delta:-1}));
 const remaining=target=>target.read().characterSheet.counters.find(row=>row.id===charge).current;
 spend();
 const file=view.exportActive('with-multiclass');
 assert.equal(file.game.schemaVersion,17);
 const imported=view.importActive(mutation(view,{destination:'new-campaign',file}));
 const {characterId,sessionId}=imported.context;
 const ticket=mutation(view,{characterId,sessionId});
 const readOnly=store.forUser(player,windowName);
 assert.throws(()=>readOnly.confirmProfileInitiative(ticket),{status:403});
 assert.throws(()=>view.confirmProfileInitiative({...ticket,sessionId:acquired.context.sessionId}),{status:409});
 assert.throws(()=>view.confirmProfileInitiative({...ticket,characterId:acquired.context.characterId}),{status:409});
 assert.equal(remaining(view),0);
 const reader=openStore(filename,options);
 try{
  const compatible=reader.forUser(player,windowName,{write:true});
  assert.equal(compatible.read().advancementSecondChanceCounterWritesEnabled,undefined);
  assert.deepEqual(compatible.read().initiativeFeatCounterIds,[charge]);
  assert.deepEqual(compatible.confirmProfileInitiative(ticket).state,imported.state);
  assert.equal(remaining(compatible),1);
  assert.equal(view.confirmProfileInitiative(ticket).replayed,true);
  spend();
  const rest=kind=>mutation(view,{version:1,characterId,rest:kind});
  view.restMulticlass(rest('short-rest'));
  assert.equal(remaining(view),1);
  spend();
  view.restMulticlass(rest('long-rest'));
  assert.equal(remaining(view),1);
 }finally{reader.close();}
});

test('native Fade Away preserves an expended balance and both rest paths after transfer',t=>{
 const {store,view,filename}=preparedMulticlass(t,{fadeAwayCounterWrites:true});
 const catalogId='legacy:2014:mechanic:feat-fade-away';
 const featCards=JSON.parse(readFileSync(new URL('../catalog/legacy-2014-xgte-feats.json',import.meta.url),'utf8'));
 store.catalog.importEntries(featCards,{apply:true,withBundledLinks:true});
 const request=raiseRequest(view,{choice:{kind:'feat',feat:{catalogId,agreedWithGm:true}}});
 const acquired=view.raiseMulticlass(request);
 const [{chargeCounterId}]=acquired.classFeats;
 assert.match(chargeCounterId,/^feat-fade-away-[a-f0-9]{32}$/u);
 assert.equal(acquired.featShortRestAvailable,true);
 assert.equal(view.raiseMulticlass(request).replayed,true);
 const spend=()=>view.changeCharacterCounter(mutation(view,{
  characterId:view.read().context.characterId,counterId:chargeCounterId,delta:-1,
 }));
 spend();
 const file=view.exportActive('with-multiclass');
 assert.equal(file.game.schemaVersion,17);
 const imported=view.importActive(mutation(view,{destination:'new-campaign',file}));
 const {characterId}=imported.context;
 assert.notEqual(characterId,acquired.context.characterId);
 assert.deepEqual(imported.classFeats,acquired.classFeats);
 const binding=snapshot=>snapshot.characterSheet.counters.find(row=>row.id===chargeCounterId);
 assert.equal(binding(imported).current,0);
 assert.deepEqual(binding(imported),binding(view.read()));
 const wrong=store.forUser(player,windowName);
 assert.throws(()=>wrong.shortRestProfile(mutation(wrong,{characterId})),{status:403});
 const rest=kind=>mutation(view,{version:1,characterId,rest:kind});
 const preview=view.multiclassRestPlan(rest('short-rest'));
 assert.deepEqual(preview.featCharges,[{counterId:chargeCounterId,before:0,after:1}]);
 assert.equal(binding(view.restMulticlass(rest('short-rest'))).current,1);
 spend();
 const fromPlay=mutation(view,{characterId});
 assert.equal(binding(view.shortRestProfile(fromPlay)).current,1);
 assert.equal(view.shortRestProfile(fromPlay).replayed,true);
 spend();
 const reader=openStore(filename,options);
 try{
  const compatible=reader.forUser(player,windowName,{write:true});
  assert.equal(binding(compatible.read()).current,0);
  assert.equal(compatible.read().advancementFadeAwayCounterWritesEnabled,undefined);
  assert.equal(binding(compatible.restMulticlass(rest('long-rest'))).current,1);
  assert.throws(()=>compatible.importActive(mutation(compatible,{destination:'new-campaign',file})),{status:403});
 }finally{reader.close();}
});

test('native Wood Elf Magic transfers both sources and never treats either as a class spell slot',t=>{
 const {store,view,db,filename}=preparedMulticlass(t,{woodElfCounterWrites:true});
 const catalogId='legacy:2014:mechanic:feat-wood-elf-magic';
 const featCards=JSON.parse(readFileSync(new URL('../catalog/legacy-2014-xgte-feats.json',import.meta.url),'utf8'));
 store.catalog.importEntries(featCards,{apply:true,withBundledLinks:true});
 const request=raiseRequest(view,{choice:{kind:'feat',feat:{catalogId,agreedWithGm:true}}});
 const acquired=view.raiseMulticlass(request);
 const [feat]=acquired.classFeats;
 const [first,second]=Object.values(feat.chargeCounters);
 assert.equal(marker(db).version,43);
 const characterId=acquired.context.characterId;
 for(const counterId of [first,second]){
  const bind=mutation(view,{version:1,characterId,pool:'shared',circle:1,counterId});
  assert.throws(()=>view.bindMulticlassSlot(bind),{status:409});
 }
 view.changeCharacterCounter(mutation(view,{characterId,counterId:first,delta:-1}));
 const before=view.read();
 const file=view.exportActive('with-multiclass');
 assert.deepEqual(file.classGraph.feats[0].origin.chargeCounters,feat.chargeCounters);
 const restored=view.importActive(mutation(view,{destination:'new-campaign',file}));
 assert.deepEqual(restored.classFeats,before.classFeats);
 assert.deepEqual(restored.characterSheet.counters,before.characterSheet.counters);
 const reader=openStore(filename,options);
 try{
  const compat=reader.forUser(player,windowName,{write:true});
  const rest=kind=>mutation(compat,{version:1,characterId:restored.context.characterId,rest:kind});
  const current=counterId=>compat.read().characterSheet.counters.find(row=>row.id===counterId).current;
  assert.deepEqual([current(first),current(second)],[0,1]);
  const short=rest('short-rest');
  assert.equal(compat.multiclassRestPlan(short).featCharges,undefined);
  compat.restMulticlass(short);
  assert.deepEqual([current(first),current(second)],[0,1]);
  const long=rest('long-rest');
  assert.deepEqual(compat.multiclassRestPlan(long).featCharges,[{counterId:first,before:0,after:1}]);
  compat.restMulticlass(long);
  assert.deepEqual([current(first),current(second)],[1,1]);
  assert.throws(()=>compat.importActive(mutation(compat,{destination:'new-campaign',file})),{status:403});
 }finally{reader.close();}
});

test('multiclass Telepathic imports a spent use and restores only that source after long rest',t=>{
 const {store,view,filename}=preparedMulticlass(t,{telepathicCounterWrites:true});
 const catalogId='legacy:2014:mechanic:feat-telepathic';
 const pack=JSON.parse(readFileSync(new URL('../catalog/legacy-2014-tasha-feats.json',import.meta.url),'utf8'));
 store.catalog.importEntries(pack,{apply:true,withBundledLinks:true});
 const acquired=view.raiseMulticlass(raiseRequest(view,{choice:{kind:'feat',feat:{catalogId}}}));
 const [{chargeCounterId:counterId}]=acquired.classFeats;
 assert.match(counterId,/^feat-telepathic-detect-thoughts-[a-f0-9]{32}$/u);
 assert.deepEqual(acquired.spellbook,[]);
 const characterId=acquired.context.characterId;
 assert.throws(()=>view.bindMulticlassSlot(mutation(view,{version:1,characterId,pool:'shared',circle:2,counterId})),{status:409});
 view.changeCharacterCounter(mutation(view,{characterId,counterId,delta:-1}));
 const file=view.exportActive('with-multiclass');
 const imported=view.importActive(mutation(view,{destination:'new-campaign',file}));
 assert.deepEqual(imported.classFeats,acquired.classFeats);
 const reader=openStore(filename,options);
 try{
  const current=reader.forUser(player,windowName,{write:true});
  const rest=kind=>mutation(current,{version:1,characterId:imported.context.characterId,rest:kind});
  const balance=()=>current.read().characterSheet.counters.find(row=>row.id===counterId).current;
  assert.equal(balance(),0);
  current.restMulticlass(rest('short-rest'));
  assert.equal(balance(),0);
  const long=rest('long-rest');
  assert.deepEqual(current.multiclassRestPlan(long).featCharges,[{counterId,before:0,after:1}]);
  assert.equal(current.restMulticlass(long).multiclassRest.changes[0].counterId,counterId);
  assert.equal(balance(),1);
 }finally{reader.close();}
});

test('a reviewed feat owns a separate balance through native v17 transfer and backup restore',async t=>{
 const {store,view,db,backupFile,filename,after}=preparedMulticlass(t);
 const lucky='legacy:2014:mechanic:feat-lucky';
 const manual={id:'manual-luck-points',name:'Очки удачи',current:2,max:3};
 const text='Вымышленный герой описал дорогу через долину.';
 const {characterSheet,context:{characterId}}=view.read();
 view.saveCharacterSheet(mutation(view,{characterId,sheet:{...characterSheet,counters:[...characterSheet.counters,manual]}}));
 view.saveCharacterBiography(mutation(view,{characterId,field:'backstory',value:text}));
 const pack=JSON.parse(readFileSync(new URL('../catalog/legacy-2014-phb-feats-first.json',import.meta.url),'utf8'));
 store.catalog.importEntries(pack,{apply:true,withBundledLinks:true});
 const command=raiseRequest(view,{choice:{kind:'feat',feat:{catalogId:lucky}}});
 const saved=view.raiseMulticlass(command);
 assert.equal(view.raiseMulticlass(command).replayed,true);
 assert.deepEqual(view.read().characterSheet.counters,saved.characterSheet.counters);
 assert.deepEqual(saved.characterSheet.counters.find(counter=>counter.id===manual.id),manual);
 const [{chargeCounterId}]=saved.classFeats;
 assert.match(chargeCounterId,/^feat-lucky-[a-f0-9]{32}$/u);
 assert.deepEqual(saved.classFeats,[{classId:'artificer',classLevel:4,catalogId:lucky,name:'Везунчик',agreedWithGm:false,chargeCounterId}]);
 const granted={id:chargeCounterId,name:'Очки удачи · 2',current:3,max:3};
 assert.deepEqual(saved.characterSheet.counters.find(counter=>counter.id===chargeCounterId),granted);
 assert.equal(marker(db).version,42);
 assert.throws(()=>openStore(filename,{...options,multiclassRead:false,multiclassWrites:false}),{status:409});
 view.changeCharacterCounter(mutation(view,{characterId,counterId:chargeCounterId,delta:-1}));
 const spent=view.read();
 const exported=view.exportActive('with-multiclass');
 assert.equal(exported.game.schemaVersion,17);
 assert.deepEqual(exported.classGraph.feats,[{eventKey:command.mutationId,origin:{catalogId:lucky,agreedWithGm:false,chargeCounterId}}]);
 const forged=structuredClone(exported);
 const forgedId='feat-lucky-'+ '0'.repeat(32);
 forged.classGraph.feats[0].origin.chargeCounterId=forgedId;
 forged.game.characterSheet.counters.find(counter=>counter.id===chargeCounterId).id=forgedId;
 assert.throws(()=>view.importActive(mutation(view,{destination:'new-campaign',file:forged})),{status:422});
 assert.deepEqual(view.read(),spent);
 const restored=view.importActive(mutation(view,{destination:'new-campaign',file:exported}));
 assert.notEqual(restored.context.characterId,characterId);
 assert.deepEqual(restored.characterBiography,{backstory:text});
 assert.deepEqual(restored.classFeats,saved.classFeats);
 assert.deepEqual(restored.characterSheet.counters,spent.characterSheet.counters);
 assert.deepEqual(restored.characterSheet.counters.find(counter=>counter.id===chargeCounterId),{...granted,current:2});
 assert.deepEqual(view.exportActive('with-multiclass').classGraph.feats,exported.classGraph.feats);
 const reopened=openStore(filename,options);
 after.push(()=>reopened.close());
 const loaded=reopened.forUser(player,windowName,{write:true}).read();
 assert.deepEqual(loaded.classFeats,restored.classFeats);
 assert.deepEqual(loaded.characterSheet.counters,restored.characterSheet.counters);
 const rest=kind=>mutation(view,{version:1,characterId:restored.context.characterId,rest:kind});
 const short=rest('short-rest');
 assert.equal(view.multiclassRestPlan(short).featCharges,undefined);
 assert.deepEqual(view.restMulticlass(short).characterSheet.counters,restored.characterSheet.counters);
 const long=rest('long-rest');
 const restoredBalance={counterId:chargeCounterId,before:2,after:3};
 assert.deepEqual(view.multiclassRestPlan(long).featCharges,[restoredBalance]);
 assert.deepEqual(view.read().characterSheet.counters,restored.characterSheet.counters);
 const rested=view.restMulticlass(long);
 assert.deepEqual(rested.multiclassRest.changes,[restoredBalance]);
 assert.deepEqual(rested.characterSheet.counters.find(counter=>counter.id===manual.id),manual);
 assert.deepEqual(rested.characterSheet.counters.find(counter=>counter.id===chargeCounterId),granted);
 assert.equal(view.restMulticlass(long).replayed,true);
 await store.backup(backupFile);
 const backup=openStore(backupFile,{...options,featCounterWrites:false});
 const restoredFromBackup=backup.forUser(player,windowName,{write:true}).read();
 assert.deepEqual(restoredFromBackup.characterSheet.counters,rested.characterSheet.counters);
 assert.deepEqual(restoredFromBackup.classFeats,rested.classFeats);
 backup.close();
 const damaged=new DatabaseSync(backupFile);
 try{
  const invalid={...restoredFromBackup.characterSheet,
    counters:restoredFromBackup.characterSheet.counters.filter(row=>row.id!==chargeCounterId)};
  damaged.prepare('UPDATE character_sheets SET sheet_json=? WHERE character_id=?')
    .run(JSON.stringify(invalid),restoredFromBackup.context.characterId);
 }finally{damaged.close();}
 assert.throws(()=>openStore(backupFile,options),{status:409});
});

test('protected raise rejects unauthorized or stale commands and rolls back a late receipt failure',async t=>{
 const {store,view,db,hero,context,after}=preparedMulticlass(t);
 const tokens=new Map([[player,randomUUID().replaceAll('-','').repeat(2)],[other,randomUUID().replaceAll('-','').repeat(2)]]);
 const auth=token=>[...tokens].find(([,candidate])=>candidate===token)?.[0]??null;
 const origin='https://multiclass-raise.invalid';
 const app=createApp(store,{publicOrigin:origin,individualWrites:true,classAdvancement:true,
  sessions:{authenticate:auth,check:auth,login(){},logout(){}}});
 await new Promise((resolve,reject)=>{
  app.once('error',reject); app.listen(0,'127.0.0.1',resolve);
 });
 after.push(async()=>{
  app.closeAllConnections();
  await new Promise(resolve=>app.close(resolve));
 });
 const call=(body,user=player)=>fetch('http://127.0.0.1:'+app.address().port+'/api/class-advancement/multiclass-raise',
  {method:'POST',body:JSON.stringify(body),headers:{Origin:origin,'Content-Type':'application/json',
   'X-Skaz-View':windowName,'X-Skaz-Identity':user,'X-Skaz-Client':'local-v1',
   ...(tokens.has(user)?{Cookie:'__Host-skaz-session='+tokens.get(user)}:{})}});
 const before=view.read(),command=raiseRequest(view);
 assert.equal((await call(command,'anonymous')).status,401);
 assert.equal((await call(command,other)).status,409);
 assert.equal((await call({...command,expectedRevision:before.revision-1})).status,409);
 assert.equal(marker(db).version,18);
 db.exec("CREATE TRIGGER stop_multiclass_raise BEFORE INSERT ON user_changes BEGIN SELECT RAISE(ABORT,'synthetic raise receipt failure'); END");
 assert.equal((await call(command)).status,500);
 assert.deepEqual(view.read(),before);
 assert.equal(readMulticlassGraph(db,hero).events.length,0);
 assert.equal(Object.hasOwn(readMulticlassGraph(db,hero),'eventReviews'),false);
 assert.equal(marker(db).version,18);
 assert.equal(db.prepare('SELECT 1 FROM character_sheet_changes WHERE mutation_id=?').get(command.mutationId),undefined);
 assert.equal(db.prepare('SELECT 1 FROM character_stats_changes WHERE mutation_id=?').get(command.mutationId),undefined);
 db.exec('DROP TRIGGER stop_multiclass_raise');

 const response=await call(command);
 assert.equal(response.status,200,await response.clone().text());
 const saved=await response.json();
 assert.equal(saved.multiclassRaise.eventKey,command.mutationId);
 assert.equal(saved.revision,before.revision+1);
 assert.equal(saved.state.maxHp,55);
 assert.equal(marker(db).version,19);
 const repeat=await call(command);
 assert.equal(repeat.status,200);
 assert.equal((await repeat.json()).replayed,true);
 assert.equal(view.read().revision,saved.revision);
 const otherView=store.forUser(other,windowName);
 assert.equal(otherView.read().context.characterId,context.characterId);
 assert.deepEqual(readMulticlassGraph(db,context.characterId).events,[]);
});

test('manual agreed step beyond twenty stays available without auto-calculating unsupported rules',t=>{
 const {view,db,hero}=preparedMulticlass(t,{nearMaximum:true});
 const command=raiseRequest(view,{classKey:'wizard-class',hitPoints:{kind:'manual',maximum:40},
  choice:{kind:'manual',agreedWithGm:true}});
 const before=view.read();
 assert.throws(()=>view.raiseMulticlass({...command,hitPoints:{kind:'fixed'}}),{status:409});
 const saved=view.raiseMulticlass(command);
 assert.equal(saved.characterSheet.level,21);
 assert.deepEqual(saved.state,{...before.state,maxHp:40});
 assert.deepEqual(saved.multiclassRaise.review.warnings,['character-at-maximum']);
 assert.equal(saved.multiclassRaise.review.agreedWithGm,true);
 assert.deepEqual(readMulticlassGraph(db,hero).classes.map(({classId,level})=>[classId,level]),[['artificer',3],['wizard',18]]);
 assert.equal(view.exportActive('with-multiclass').schemaVersion,5);
});

test('a linked legacy ledger remains available without applying an incompatible structured raise',t=>{
 const {view,db,request,context}=configure(t);
 view.linkMulticlass(request);
 const before=view.read();
 const manual=raiseRequest(view,{classKey:'legacy-fighter',hitPoints:{kind:'manual',maximum:45},choice:{kind:'manual'}});
 assert.throws(()=>view.raiseMulticlass(manual),{status:409});
 assert.deepEqual(view.read(),before);
 assert.equal(readMulticlassGraph(db,context.characterId).events.length,1);
 assert.equal(marker(db).version,18);
});

test('a known unmet feat ability warns and preserves the confirmed choice',t=>{
 const {store,view,db,hero}=preparedMulticlass(t);
 store.catalog.installBundled({version:store.catalog.previewBundled().version});
 const catalogId='legacy:2014:mechanic:feat-grappler';
 const featPack=JSON.parse(readFileSync(new URL('../catalog/legacy-2014-phb-feats-first.json',import.meta.url),'utf8'));
 store.catalog.importEntries(featPack,{apply:true,withBundledLinks:true});
 const saved=view.raiseMulticlass(raiseRequest(view,{choice:{kind:'feat',feat:{catalogId,agreedWithGm:true}}}));
 assert.deepEqual(saved.multiclassRaise.review.warnings,['feat-ability-prerequisite']);
 assert.equal(saved.multiclassRaise.review.agreedWithGm,true);
 const restored=view.exportActive('with-multiclass');
 assert.deepEqual(restored.classGraph.feats,readMulticlassGraph(db,hero).feats);
 assert.ok(restored.game.catalog.entries.some(entry=>entry.id===catalogId));
});

test('multiclass ASI offers checked feats and the existing profile reports the chosen feat',async t=>{
 const fixture=preparedMulticlass(t);
 const {store,view,hero}=fixture;
 const {transport}=await nativeSubclassTransport(t,{...fixture,characterId:hero});
 const grappler='legacy:2014:mechanic:feat-grappler';
 const featPack={schemaVersion:1,entries:reviewedFeatReferences()};
 const plan=async classKey=>(await transport.multiclassPlan(view.read().revision,{kind:'raise',classKey})).plan;
 const cold=await plan('artificer-class');
 assert.ok(cold.featChoice);
 assert.deepEqual(structuredClone(cold.featOptions),[]);
 store.catalog.importEntries(featPack,{apply:true,withBundledLinks:true});
 const start=view.read();
 const early=await plan('wizard-class');
 assert.equal(early.featChoice,null);
 assert.equal(early.featOptions,undefined);
 const choice=await plan('artificer-class');
 assert.equal(featPack.entries.length,105);
 assert.deepEqual(Array.from(choice.featOptions,row=>row.id).sort(),featPack.entries.map(row=>row.id).sort());
 const option=choice.featOptions.find(row=>row.id===grappler);
 assert.ok(option?.name.ru);
 const lowStrength={code:'feat-ability-prerequisite',abilities:['str'],minimum:13,
  message:'Требование: Сила 13 или выше. У героя '+start.characterStats.abilities.str+'. Выбор доступен.'};
 assert.deepEqual(structuredClone(option.warnings),[lowStrength]);
 assert.equal(view.read().revision,start.revision);
 const request=JSON.stringify(raiseRequest(view,{choice:{kind:'feat',feat:{catalogId:grappler,agreedWithGm:true}}}));
 const saved=await transport.sendMulticlass(request,'raise');
 const projected={classId:'artificer',classLevel:4,catalogId:grappler,name:option.name.ru,agreedWithGm:true};
 assert.deepEqual(saved.classFeats,[projected]);
 assert.deepEqual(saved.multiclassRaise.review.warnings,['feat-ability-prerequisite']);
 assert.deepEqual(view.read().classFeats,[projected]);
 assert.equal((await transport.sendMulticlass(request,'raise')).replayed,true);
 await transport.sendMulticlass(JSON.stringify(raiseRequest(view,{classKey:'wizard-class',choice:{kind:'manual'}})),'raise');
 const next=await plan('wizard-class');
 assert.ok(next.featChoice);
 assert.deepEqual(structuredClone(next.featOptions.find(row=>row.id===grappler).warnings),[
  lowStrength,{code:'feat-already-recorded',message:'Эта черта уже записана. Обычно её берут один раз. Проверь, согласовано ли взять её повторно.'},
 ]);
 const file=view.exportActive('with-multiclass');
 assert.equal(file.classGraph.feats.length,1);
 const restored=view.importActive(mutation(view,{destination:'new-campaign',file}));
 assert.deepEqual(restored.classFeats,[projected]);
});

test('manual HP preserves a confirmed feat choice when Constitution is missing',async t=>{
 const fixture=preparedMulticlass(t);
 const {store,view,hero}=fixture;
 const {transport}=await nativeSubclassTransport(t,{...fixture,characterId:hero});
 const grappler='legacy:2014:mechanic:feat-grappler';
 const card=reviewedFeatReferences().find(row=>row.id===grappler);
 store.catalog.importEntries({schemaVersion:1,entries:[card]},{apply:true,withBundledLinks:true});
 view.saveCharacterStats(mutation(view,{characterId:hero,stats:null}));
 const before=view.read(),plan=classKey=>transport.multiclassPlan(before.revision,{kind:'raise',classKey});
 const {plan:available}=await plan('artificer-class');
 assert.equal(available.reason,'constitution-unconfirmed');
 assert.equal(available.hitPoints,undefined);
 assert.ok(available.featChoice);
 assert.deepEqual(Array.from(available.featOptions,row=>row.id),[grappler]);
 assert.deepEqual(Array.from(available.featOptions[0].warnings),[]);
 const {plan:other}=await plan('wizard-class');
 assert.equal(other.featChoice,undefined);
 assert.equal(other.featOptions,undefined);
 const choice={kind:'feat',feat:{catalogId:grappler}};
 await assert.rejects(transport.sendMulticlass(JSON.stringify(raiseRequest(view,{choice})),'raise'),{status:409});
 assert.deepEqual(view.read(),before);
 const request=JSON.stringify(raiseRequest(view,{hitPoints:{kind:'manual',maximum:46},choice}));
 const saved=await transport.sendMulticlass(request,'raise');
 assert.equal(saved.state.maxHp,46);
 assert.equal(saved.state.hp,before.state.hp);
 assert.equal(saved.characterStats,null);
 assert.equal(saved.multiclassRaise.review.hitPointMethod,'manual');
 assert.deepEqual(saved.multiclassRaise.review.warnings,['constitution-unconfirmed']);
 assert.equal(saved.multiclassRaise.review.agreedWithGm,false);
 assert.equal(saved.classFeats[0].catalogId,grappler);
 assert.equal((await transport.sendMulticlass(request,'raise')).replayed,true);
 const manualException=JSON.stringify(raiseRequest(view,{classKey:'wizard-class',hitPoints:{kind:'manual',maximum:49},
  choice:{kind:'feat',feat:{name:'Страж мостов'}},
 }));
 const exceptional=await transport.sendMulticlass(manualException,'raise');
 assert.equal(exceptional.state.maxHp,49);
 assert.equal(exceptional.state.hp,before.state.hp);
 assert.deepEqual(exceptional.multiclassRaise.review.warnings,['constitution-unconfirmed','feat-outside-class-step']);
 assert.deepEqual(exceptional.classFeats.map(row=>[row.classId,row.classLevel]),[['artificer',4],['wizard',7]]);
 const file=view.exportActive('with-multiclass');
 assert.deepEqual(view.importActive(mutation(view,{destination:'new-campaign',file})).classFeats,exceptional.classFeats);
});

test('the ordinary protected step keeps the bound single-class ledger and graph in lockstep',t=>{
 const {view,db,request,context}=configure(t);
 view.linkMulticlass(request);
 const before=view.read(),preview=previewClassLevel({classId:'fighter',fromLevel:6,toLevel:7,
  constitution:before.characterStats.abilities.con});
 const advance=mutation(view,{characterId:context.characterId,classId:'fighter',fromLevel:6,hpMethod:'fixed',
  hpRoll:null,choices:{},reviewedFeatures:preview.requiresFeatureReview});
 db.exec("CREATE TRIGGER stop_dual_legacy_raise BEFORE INSERT ON user_changes BEGIN SELECT RAISE(ABORT,'synthetic dual receipt failure'); END");
 assert.throws(()=>view.advanceCharacter(advance),/synthetic dual receipt failure/);
 assert.equal(marker(db).version,18);
 assert.deepEqual(view.read(),before);
 assert.equal(readMulticlassGraph(db,context.characterId).events.length,1);
 assert.equal(db.prepare('SELECT 1 FROM advancement_changes WHERE mutation_id=?').get(advance.mutationId),undefined);
 db.exec('DROP TRIGGER stop_dual_legacy_raise');

 const saved=view.advanceCharacter(advance);
 assert.equal(saved.revision,before.revision+1);
 assert.equal(saved.characterSheet.level,7);
 assert.equal(saved.advancement.level,7);
 const graph=readMulticlassGraph(db,context.characterId);
 assert.equal(graph.classes[0].level,7);
 assert.deepEqual(graph.events.find(row=>row.key===advance.mutationId),
  {key:advance.mutationId,classKey:'legacy-fighter',classBefore:6,classAfter:7,heroBefore:6,heroAfter:7});
 assert.equal(graph.eventReviews[0].eventKey,advance.mutationId);
 assert.equal(graph.feats.length,1);
 assert.equal(marker(db).version,19);
 assert.equal(view.advanceCharacter(advance).replayed,true);
 assert.equal(view.read().revision,saved.revision);
 const file=view.exportActive('with-multiclass');
 assert.equal(file.schemaVersion,5);
 assert.equal(file.game.advancement.level,7);
 assert.deepEqual(file.classGraph.events,graph.events);
 const restored=view.importActive(mutation(view,{destination:'new-campaign',file}));
 assert.deepEqual(restored.advancement,saved.advancement);
 assert.deepEqual(readMulticlassGraph(db,restored.context.characterId),file.classGraph);
 const step=previewClassLevel({classId:'fighter',fromLevel:7,toLevel:8,
  constitution:restored.characterStats.abilities.con});
 const next=view.advanceCharacter(mutation(view,{characterId:restored.context.characterId,classId:'fighter',fromLevel:7,
  hpMethod:'fixed',hpRoll:null,choices:{'fighter:8:ability-score-improvement-or-feat':{increases:{str:1,dex:0,con:1,int:0,wis:0,cha:0}}},
  reviewedFeatures:step.requiresFeatureReview}));
 const portable=view.exportActive('with-multiclass');
 assert.equal(next.advancement.level,8);
 assert.equal(portable.game.advancement.level,8);
 assert.equal(portable.classGraph.classes[0].level,8);
 assert.equal(portable.classGraph.eventReviews.length,2);
 assert.ok(portable.classGraph.eventReviews.some(({review})=>review.choice==='abilities'&&review.abilityChanges.length===2));
});

test('the existing advancement transport can confirm a linked legacy step with a real cookie session',async t=>{
 const {store,view,db,request,after,context}=configure(t);
 view.linkMulticlass(request);
 const origin='https://multiclass-linked.invalid';
 const sessions=store.authentication();
 const loginName='legacy-link-fixture',fixturePassword='synthetic local test password';
 await sessions.setPassword(player,loginName,fixturePassword);
 const app=createApp(store,{publicOrigin:origin,individualWrites:true,classAdvancement:true,sessions});
 await new Promise((resolve,reject)=>{
  app.once('error',reject); app.listen(0,'127.0.0.1',resolve);
 });
 after.push(async()=>{
  app.closeAllConnections();
  await new Promise(resolve=>app.close(resolve));
 });
 const local='http://127.0.0.1:'+app.address().port;
 const signIn=await fetch(local+'/api/auth/login',{method:'POST',
  headers:{Origin:origin,'Content-Type':'application/json','X-Skaz-Client':'local-v1'},
  body:JSON.stringify({login:loginName,password:fixturePassword})});
 assert.equal(signIn.status,200);
 await signIn.json();
 const cookie=signIn.headers.get('set-cookie').split(';',1)[0];
 const browser=createContext({AbortController,AbortSignal,URLSearchParams});
 runInContext(readFileSync(new URL('../client/class-advancement-transport.js',import.meta.url),'utf8'),browser);
 const transport=runInContext('SkazClassAdvancementTransport',browser).create({
  scope:{identity:player,viewId:windowName,characterId:context.characterId},isCurrent:()=>true,
  request:(path,opts)=>fetch(local+path,{...opts,headers:{...opts.headers,Origin:origin,Cookie:cookie}}),
 });
 after.push(()=>transport.destroy());
 const classes=await transport.classes();
 assert.equal(classes.classId,'fighter');
 const old=await transport.plan('fighter');
 assert.equal(old.fromLevel,6);
 const body=JSON.stringify({mutationId:randomUUID(),expectedRevision:old.revision,characterId:context.characterId,
  classId:'fighter',fromLevel:6,hpMethod:'fixed',hpRoll:null,choices:{},
  reviewedFeatures:old.plan.requiresFeatureReview});
 const changed=await transport.send(body,'advance');
 assert.equal(changed.characterSheet.level,7);
 assert.equal(changed.advancement.level,7);
 assert.equal((await transport.send(body,'advance')).replayed,true);
 assert.equal(readMulticlassGraph(db,context.characterId).classes[0].level,7);
 assert.equal(marker(db).version,19);
 const signOut=await fetch(local+'/api/auth/logout',{method:'POST',
  headers:{Origin:origin,'Content-Type':'application/json','X-Skaz-Client':'local-v1','X-Skaz-Identity':player,Cookie:cookie},
  body:'{}'});
 assert.equal(signOut.status,200);
 await signOut.json();
 await assert.rejects(transport.send(body,'advance'),{status:401});
 assert.equal(view.read().revision,changed.revision);
});

test('linked advancement preserves an early subclass and rejects incompatible confirmed evidence atomically',t=>{
 const {view,db,context}=configure(t,{legacy:false,withSubclass:true});
 view.bindClassResources(mutation(view,{characterId:context.characterId,
  classId:'fighter',bindings:[],create:['class-fighter-second-wind']}));
 view.linkMulticlass(mutation(view,{version:1,characterId:context.characterId,classId:'fighter',confirmed:true}));
 const file=view.exportActive('with-multiclass');
 file.schemaVersion=2;
 file.classGraph.subclasses=[{classKey:'legacy-fighter',subclassId:'fighter-eldritch-knight',origin:'confirmed'}];
 const source=view.importActive(mutation(view,{destination:'new-campaign',file}));
 const before=view.read(),plan=previewClassLevel({classId:'fighter',fromLevel:2,toLevel:3,
  constitution:before.characterStats.abilities.con});
 const command=mutation(view,{characterId:source.context.characterId,classId:'fighter',fromLevel:2,hpMethod:'fixed',
  hpRoll:null,choices:{'fighter:3:subclass':{id:'fighter-champion'}},reviewedFeatures:plan.requiresFeatureReview});
 assert.throws(()=>view.advanceCharacter(command),{status:409,message:/подкласс расходится/});
 assert.deepEqual(view.read(),before);
 assert.equal(marker(db).version,18);
 assert.deepEqual(readMulticlassGraph(db,source.context.characterId),file.classGraph);
 assert.equal(db.prepare('SELECT 1 FROM changes WHERE mutation_id=?').get(command.mutationId),undefined);
});

const entryRequest=(view,fields={})=>mutation(view,{version:1,characterId:view.read().context.characterId,
 classId:'bard',hitPoints:{kind:'fixed'},selections:[{kind:'skill',id:'arcana'},{kind:'instrument',id:'lute'}],
 reviewedManually:true,...fields});

test('first class levels preserve 2014 choices, warnings and earlier training on portable snapshots',t=>{
 const {view,db,hero}=preparedMulticlass(t);
 const initialStats=view.read().characterStats;
 view.saveCharacterStats(mutation(view,{characterId:hero,
  stats:{...initialStats,abilities:{...initialStats.abilities,cha:12}}}));
 const before=view.read(),command=entryRequest(view);
 const forecast=view.multiclassPlan({characterId:hero,expectedRevision:before.revision,selection:{kind:'enter',classId:'bard'}});
 assert.deepEqual(forecast.plan.entry.choiceOptions.map(({kind,ids})=>[kind,ids.length]),[['skill',18],['instrument',10]]);
 assert.deepEqual(before.multiclassProfile.entryTraining,[]);
 assert.throws(()=>view.enterMulticlass({...command,selections:[{kind:'instrument',id:'lute'},{kind:'instrument',id:'drum'}]}),{status:422});
 assert.throws(()=>view.enterMulticlass({...command,hitPoints:{kind:'roll',value:9}}),{status:422});
 const gear=view.inventory().entries;
 const bard=view.enterMulticlass(command);
 assert.equal(bard.characterSheet.level,10);
 assert.deepEqual(bard.state,{...before.state,maxHp:45});
 assert.deepEqual(bard.characterSheet,{...before.characterSheet,level:10});
 assert.deepEqual(bard.characterStats,before.characterStats);
 assert.deepEqual(view.inventory().entries,gear);
 const evidence=bard.multiclassEntry.review.entry;
 assert.deepEqual(evidence.training,{
  fixed:['light-armor'],selections:[{kind:'instrument',id:'lute'},{kind:'skill',id:'arcana'}],warnings:[],
 });
 assert.deepEqual(evidence.requirements,[{classId:'bard',code:'below-minimum'}]);
 assert.equal(bard.multiclassEntry.review.agreedWithGm,false);
 assert.equal(view.enterMulticlass({...command,selections:[...command.selections].reverse()}).replayed,true);
 assert.throws(()=>view.enterMulticlass({...command,selections:[{kind:'skill',id:'history'}]}),{status:409});
 assert.throws(()=>view.enterMulticlass(entryRequest(view)),{status:409});
 assert.throws(()=>view.saveCharacterSheet(mutation(view,{characterId:hero,sheet:{...bard.characterSheet,level:1}})),{status:409});
 assert.equal(marker(db).version,20);

 const ranger=view.enterMulticlass(entryRequest(view,{classId:'ranger',agreedWithGm:true,
  selections:[{kind:'skill',id:'arcana'}]}));
 assert.equal(ranger.characterSheet.level,11);
 assert.deepEqual(ranger.multiclassEntry.review.entry.training.fixed,
  ['light-armor','medium-armor','shields','simple-weapons','martial-weapons']);
 assert.deepEqual(ranger.multiclassEntry.review.entry.training.warnings,['choice-manual:skill']);
 assert.equal(ranger.multiclassEntry.review.agreedWithGm,true);
 const roguePlan=view.multiclassPlan({characterId:hero,expectedRevision:ranger.revision,selection:{kind:'enter',classId:'rogue'}}).plan;
 assert.ok(roguePlan.entry.choiceOptions[0].ids.includes('sleight-of-hand'));
 assert.ok(!roguePlan.entry.choiceOptions[0].ids.includes('survival'));
 const rogue=view.enterMulticlass(entryRequest(view,{classId:'rogue',selections:[{kind:'skill',id:'sleight-of-hand'}]}));
 assert.equal(rogue.characterSheet.level,12);
 assert.deepEqual(rogue.multiclassEntry.review.entry.training.warnings,[]);
 assert.deepEqual(rogue.multiclassEntry.review.entry.training.fixed,['light-armor','thieves-tools']);
 assert.deepEqual(rogue.multiclassProfile.entryTraining.map(row=>row.heroLevel),[10,11,12]);
 assert.equal(rogue.multiclassProfile.firstClassKey,null);
 assert.deepEqual(rogue.multiclassProfile.classes.map(row=>row.classId).sort(),
  ['artificer','bard','ranger','rogue','wizard']);
 assert.throws(()=>view.exportActive(16),{status:409});

 const file=view.exportActive('with-multiclass');
 assert.equal(file.schemaVersion,6);
 const rejected=structuredClone(file);
 rejected.classGraph.eventReviews[0].review.entry.training.fixed.push('heavy-armor');
 assert.throws(()=>parseMulticlassTransfer(rejected),{status:422});
 assert.throws(()=>parseMulticlassTransfer({...file,schemaVersion:5}),{status:422});
 const incompleteSheet=structuredClone(file);
 incompleteSheet.game.characterSheet=null;
 assert.throws(()=>parseMulticlassTransfer(incompleteSheet),/does not match the character sheet/);
 const missing=structuredClone(file);
 missing.classGraph.eventReviews=missing.classGraph.eventReviews.filter(row=>row.eventKey!==command.mutationId);
 assert.throws(()=>parseMulticlassTransfer(missing),/Missing recorded review/);
 const falseFirst=structuredClone(file);
 falseFirst.classGraph.firstClassKey=file.classGraph.classes.find(row=>row.classId==='rogue').key;
 assert.throws(()=>parseMulticlassTransfer(falseFirst),/Invalid entry review/);
 const premature=structuredClone(file);
 premature.classGraph.eventReviews.find(row=>row.eventKey===command.mutationId).review.entry.requirements
  .push({classId:'rogue',code:'unknown'});
 assert.throws(()=>parseMulticlassTransfer(premature),/Invalid entry review/);
 const restored=view.importActive(mutation(view,{destination:'new-campaign',file}));
 assert.notEqual(restored.context.characterId,hero);
 assert.deepEqual(restored.multiclassProfile.classes,rogue.multiclassProfile.classes);
 assert.deepEqual(restored.multiclassProfile.entryTraining.map(row=>row.training),
  rogue.multiclassProfile.entryTraining.map(row=>row.training));
 assert.deepEqual(view.exportActive('with-multiclass').classGraph,file.classGraph);
});

test('the protected wizard keeps the first class before baseline and later classes in acquisition order',async t=>{
 const fixture=preparedMulticlass(t);
 const {view}=fixture;
 const baseline=view.exportActive('with-multiclass');
 baseline.classGraph.firstClassKey='wizard-class';
 const imported=view.importActive(mutation(view,{destination:'new-campaign',file:baseline}));
 const {transport}=await nativeSubclassTransport(t,{...fixture,characterId:imported.context.characterId});
 const summarize=info=>Array.from(info.multiclass.rows,({classId,level})=>[classId,level]);
 const initial=await transport.classes();
 assert.deepEqual(summarize(initial),[['wizard',6],['artificer',3]]);
 view.enterMulticlass(entryRequest(view,{mutationId:'ffffffff-ffff-4fff-8fff-ffffffffffff'}));
 view.enterMulticlass(entryRequest(view,{classId:'fighter',selections:[],mutationId:'00000000-0000-4000-8000-000000000010'}));
 const before=view.read(),history=view.exportActive('with-multiclass').classGraph;
 assert.deepEqual(summarize(await transport.classes()),[['wizard',6],['artificer',3],['bard',1],['fighter',1]]);
 assert.deepEqual(view.read(),before);
 assert.deepEqual(view.exportActive('with-multiclass').classGraph,history);
});

test('manual HP and unresolved training stay available at the automatic level cap',t=>{
 const {view}=preparedMulticlass(t,{nearMaximum:true});
 const request=entryRequest(view,{classId:'rogue',hitPoints:{kind:'manual',maximum:60},selections:[]});
 assert.throws(()=>view.enterMulticlass({...request,hitPoints:{kind:'fixed'}}),{status:409});
 const saved=view.enterMulticlass(request);
 assert.equal(saved.characterSheet.level,21);
 assert.equal(saved.state.maxHp,60);
 assert.deepEqual(saved.multiclassEntry.review.warnings,['character-at-maximum']);
 assert.deepEqual(saved.multiclassEntry.review.entry.training.warnings,['choice-unrecorded:skill']);
 assert.equal(saved.multiclassEntry.review.agreedWithGm,false);
});

test('the first-class HTTP command rolls back the class, sheet and transfer marker on late failure',async t=>{
 const {store,view,db,hero,after}=preparedMulticlass(t);
 const tokens=new Map([[player,randomUUID().replaceAll('-','').repeat(2)],[other,randomUUID().replaceAll('-','').repeat(2)]]);
 const auth=token=>[...tokens].find(([,candidate])=>candidate===token)?.[0]??null;
 const origin='https://multiclass-enter.invalid';
 const app=createApp(store,{publicOrigin:origin,individualWrites:true,classAdvancement:true,
  sessions:{authenticate:auth,check:auth,login(){},logout(){}}});
 await new Promise((resolve,reject)=>{
  app.once('error',reject); app.listen(0,'127.0.0.1',resolve);
 });
 after.push(async()=>{
  app.closeAllConnections();
  await new Promise(resolve=>app.close(resolve));
 });
 const call=(body,user=player)=>fetch('http://127.0.0.1:'+app.address().port+'/api/class-advancement/multiclass-enter',
  {method:'POST',body:JSON.stringify(body),headers:{Origin:origin,'Content-Type':'application/json',
   'X-Skaz-View':windowName,'X-Skaz-Identity':user,'X-Skaz-Client':'local-v1',
   ...(tokens.has(user)?{Cookie:'__Host-skaz-session='+tokens.get(user)}:{})}});
 const before=view.read(),command=entryRequest(view);
 assert.equal((await call(command,'anonymous')).status,401);
 assert.equal((await call(command,other)).status,409);
 assert.equal((await call({...command,expectedRevision:before.revision-1})).status,409);
 assert.equal(marker(db).version,18);
 db.exec("CREATE TRIGGER stop_multiclass_enter BEFORE INSERT ON user_changes BEGIN SELECT RAISE(ABORT,'synthetic entry receipt failure'); END");
 assert.equal((await call(command)).status,500);
 assert.deepEqual(view.read(),before);
 assert.deepEqual(readMulticlassGraph(db,hero).events,[]);
 assert.equal(marker(db).version,18);
 assert.equal(db.prepare('SELECT 1 FROM character_sheet_changes WHERE mutation_id=?').get(command.mutationId),undefined);
 db.exec('DROP TRIGGER stop_multiclass_enter');
 const response=await call(command);
 assert.equal(response.status,200,await response.clone().text());
 const result=await response.json();
 assert.equal(result.multiclassEntry.eventKey,command.mutationId);
 assert.equal(result.revision,before.revision+1);
 assert.equal(marker(db).version,20);
 const replay=await call(command);
 assert.equal(replay.status,200);
 assert.equal((await replay.json()).replayed,true);
 assert.equal(view.read().revision,result.revision);
});

test('a split legacy ledger keeps acquired feats when the linked rules are absent',t=>{
 const catalogId='legacy:2014:mechanic:feat-grappler';
 const {view,request,db}=configure(t,{legacyFeat:{catalogId,agreedWithGm:true}});
 view.linkMulticlass(request);
 view.enterMulticlass(entryRequest(view));
 const full=view.exportActive('with-multiclass');
 const root=full.game.catalog.entries.find(entry=>entry.id===catalogId);
 assert.ok(root?.links.length);
 const linkedId=root.links[0];
 const linked=full.game.catalog.entries.find(entry=>entry.id===linkedId);
 assert.ok(linked);
 assert.deepEqual(parseMulticlassTransfer(full).graph.legacyLedger,view.read().advancement);

 const altered=structuredClone(full);
 altered.game.catalog.entries.find(entry=>entry.id===linkedId).text='Изменённая справка вымышленного героя.';
 assert.throws(()=>parseMulticlassTransfer(altered),{status:422});

 // Read the file as a game left with no reviewed bundle for its old feat.
 db.prepare('DELETE FROM catalog_entries WHERE id=?').run(linkedId);
 const partial=view.exportActive('with-multiclass');
 assert.ok(!partial.game.catalog.entries.some(entry=>entry.id===catalogId));
 assert.deepEqual(parseMulticlassTransfer(partial).graph.legacyLedger,view.read().advancement);
 const copied=view.importActive(mutation(view,{destination:'new-campaign',file:partial}));
 assert.deepEqual(copied.classFeats,[{classId:'fighter',classLevel:6,name:root.name.ru,catalogId,agreedWithGm:true}]);
 assert.equal(copied.multiclassProfile.classes.find(row=>row.classId==='bard').level,1);
});

test('adding a class to a linked legacy sheet preserves the old ledger and accepts later structured raises',async t=>{
 const {store,view,db,request,context,backupFile}=configure(t);
 view.linkMulticlass(request);
 const before=view.read(),command=entryRequest(view);
 assert.equal(before.advancement.level,6);
 assert.equal(before.advancement.events[0].feat.name,feat.name);
 const saved=view.enterMulticlass(command);
 assert.equal(saved.characterSheet.level,7);
 assert.deepEqual(saved.advancement,before.advancement);
 assert.deepEqual(saved.classFeats,before.classFeats);
 assert.deepEqual(saved.characterSheet.counters,before.characterSheet.counters);
 assert.equal(saved.multiclassProfile.classes.find(row=>row.classId==='fighter').level,6);
 const bard=saved.multiclassProfile.classes.find(row=>row.classId==='bard');
 assert.equal(bard.level,1);
 assert.equal(saved.multiclassProfile.firstClassKey,null);
 assert.equal(marker(db).version,21);
 assert.equal(view.enterMulticlass(command).replayed,true);
 assert.throws(()=>view.exportActive(16),{status:409});
 const file=view.exportActive('with-multiclass');
 assert.equal(file.schemaVersion,7);
 assert.equal(file.game.advancement,null);
 assert.deepEqual(file.classGraph.legacyLedger,before.advancement);
 const downgrade=structuredClone(file);
 downgrade.schemaVersion=6;
 delete downgrade.classGraph.legacyLedger;
 assert.throws(()=>parseMulticlassTransfer(downgrade),/Split legacy history/);
 const falseTotal=structuredClone(file);
 falseTotal.game.characterSheet.level=6;
 assert.throws(()=>parseMulticlassTransfer(falseTotal),/does not match the character sheet/);
 const bogusFeat=structuredClone(file);
 bogusFeat.classGraph.legacyLedger.events[0].feat.name='Новая вымышленная черта';
 assert.throws(()=>parseMulticlassTransfer(bogusFeat),/preserve a recorded legacy step/);
 const truncated=structuredClone(file);
 truncated.classGraph.legacyLedger.baselineLevel=6;
 truncated.classGraph.legacyLedger.events=[];
 assert.throws(()=>parseMulticlassTransfer(truncated),/Legacy history omits a recorded step/);
 const raised=view.raiseMulticlass(raiseRequest(view,{classKey:bard.key,choice:{kind:'manual'}}));
 assert.equal(raised.characterSheet.level,8);
 assert.deepEqual(raised.advancement,before.advancement);
 assert.equal(raised.multiclassProfile.classes.find(row=>row.classId==='bard').level,2);
 const advancedBase=view.raiseMulticlass(raiseRequest(view,{classKey:'legacy-fighter',choice:{kind:'manual'}}));
 assert.equal(advancedBase.characterSheet.level,9);
 assert.equal(advancedBase.multiclassProfile.classes.find(row=>row.classId==='fighter').level,7);
 assert.equal(advancedBase.advancement.level,6);
 const copied=view.exportActive('with-multiclass');
 const reordered=structuredClone(copied);
 const early=reordered.classGraph.events.find(row=>row.classKey===bard.key&&row.classAfter===2);
 Object.assign(early,{heroBefore:1,heroAfter:2});
 assert.throws(()=>parseMulticlassTransfer(reordered),/omits a reviewed character level/);
 const lost=structuredClone(copied);
 lost.classGraph.events=lost.classGraph.events.filter(row=>row.key!==early.key);
 lost.classGraph.eventReviews=lost.classGraph.eventReviews.filter(row=>row.eventKey!==early.key);
 assert.throws(()=>parseMulticlassTransfer(lost),/omits a reviewed character level/);
 const lostLegacy=structuredClone(copied);
 const lostLegacyStep=lostLegacy.classGraph.events.find(row=>row.classKey==='legacy-fighter'&&row.classAfter===7);
 lostLegacy.classGraph.events=lostLegacy.classGraph.events.filter(row=>row.key!==lostLegacyStep.key);
 lostLegacy.classGraph.eventReviews=lostLegacy.classGraph.eventReviews.filter(row=>row.eventKey!==lostLegacyStep.key);
 assert.throws(()=>parseMulticlassTransfer(lostLegacy),/omits a reviewed character level/);
 const lostReview=structuredClone(copied);
 lostReview.classGraph.eventReviews=lostReview.classGraph.eventReviews.filter(row=>row.eventKey!==lostLegacyStep.key);
 assert.throws(()=>parseMulticlassTransfer(lostReview),/omits a reviewed character level/);
 const restored=view.importActive(mutation(view,{destination:'new-campaign',file:copied}));
 assert.notEqual(restored.context.characterId,context.characterId);
 assert.deepEqual(restored.advancement,before.advancement);
 assert.deepEqual(restored.multiclassProfile,advancedBase.multiclassProfile);
 assert.deepEqual(view.exportActive('with-multiclass').classGraph,copied.classGraph);
 await store.backup(backupFile);
 assert.throws(()=>openStore(backupFile,{classAdvancement:true}),{status:409});
 const readStore=openStore(backupFile,{classAdvancement:true,multiclassRead:true});
 try {
  const reopened=readStore.forUser(player,windowName).read();
  assert.deepEqual(reopened.advancement,before.advancement);
  assert.deepEqual(reopened.multiclassProfile,advancedBase.multiclassProfile);
  assert.equal(reopened.characterSheet.level,9);
 } finally {readStore.close();}
});

test('a protected manual sheet confirms class levels, can correct an unrecorded baseline, then advances normally',async t=>{
 const {store,view,db,context,after}=configure(t,{legacy:false});
 const {characterId}=context;
 const raw='Волшебник 6 / Изобретатель 3, запись игрока';
 view.saveCharacterSheet(mutation(view,{characterId,sheet:{...sheet,className:raw,level:9,saveProficiencies:['int','wis']}}));
 const token=randomUUID().replaceAll('-','').repeat(2);
 const authenticate=value=>value===token?player:null;
 const publicOrigin='https://multiclass-baseline.invalid';
 const app=createApp(store,{publicOrigin,individualWrites:true,classAdvancement:true,
  sessions:{authenticate,check:authenticate,login(){},logout(){}}});
 await new Promise((resolve,reject)=>{
  app.once('error',reject); app.listen(0,'127.0.0.1',resolve);
 });
 after.push(async()=>{
  app.closeAllConnections();
  await new Promise(resolve=>app.close(resolve));
 });
 const call=(input,authenticated=true)=>fetch('http://127.0.0.1:'+app.address().port+'/api/class-advancement/multiclass-confirm',
  {method:'POST',body:JSON.stringify(input),headers:{Origin:publicOrigin,'Content-Type':'application/json',
   'X-Skaz-View':windowName,'X-Skaz-Client':'local-v1','X-Skaz-Identity':player,
   ...(authenticated?{Cookie:'__Host-skaz-session='+token}:{})}});
 const before=view.read(),wizard={classId:'wizard',level:6},artificer={classId:'artificer',level:3};
 const confirm=(classes,firstClassId=null)=>mutation(view,{version:1,characterId,classes,firstClassId});
 const unconfirmed=confirm([wizard,{manualName:'Старое название',level:null}]);
 assert.equal((await call(unconfirmed,false)).status,401);
 const initialResponse=await call(unconfirmed);
 assert.equal(initialResponse.status,200,await initialResponse.clone().text());
 const initial=await initialResponse.json();
 assert.deepEqual(initial.characterSheet,before.characterSheet);
 assert.deepEqual(initial.state,before.state);
 assert.equal(initial.multiclassProfile.firstClassKey,null);
 assert.equal(initial.multiclassProfile.requiresLevelReview,undefined);
 assert.equal(initial.multiclassProfile.classes.find(row=>row.classId===null).level,null);
 assert.equal(view.multiclassPlan({characterId,expectedRevision:initial.revision,
  selection:{kind:'raise',classKey:'profile-wizard'}}).plan.reason,'class-levels-unconfirmed');
 assert.equal((await (await call({...unconfirmed,classes:[...unconfirmed.classes].reverse()})).json()).replayed,true);
 assert.equal((await call({...unconfirmed,classes:[wizard,artificer]})).status,409);

 const mismatch=await (await call(confirm([wizard,{...artificer,level:4}]))).json();
 assert.equal(mismatch.multiclassProfile.requiresLevelReview,true);
 assert.equal(mismatch.multiclassProfile.classes.find(row=>row.classId==='artificer').level,4);
 assert.equal(view.multiclassPlan({characterId,expectedRevision:mismatch.revision,
  selection:{kind:'raise',classKey:'profile-wizard'}}).plan.reason,'character-level-unconfirmed');

 const correction=confirm([wizard,artificer],'wizard');
 sqliteFailure(db,true);
 assert.equal((await call(correction)).status,500);
 assert.deepEqual(view.read().multiclassProfile,mismatch.multiclassProfile);
 sqliteFailure(db,false);
 const resolved=await (await call(correction)).json();
 assert.equal(resolved.characterSheet.className,raw);
 assert.equal(resolved.multiclassProfile.requiresLevelReview,undefined);
 assert.deepEqual(resolved.characterSheet.saveProficiencies,['int','wis']);
 assert.equal(resolved.multiclassProfile.firstClassKey,'profile-wizard');
 assert.equal(mismatch.multiclassClassLabel,null);
 assert.equal(resolved.multiclassClassLabel,'Волшебник 6 / Изобретатель 3');
 assert.deepEqual(resolved.multiclassProfile.classes.map(row=>row.classId),['artificer','wizard']);
 const checkOrder=async expected=>{
  const response=await fetch('http://127.0.0.1:'+app.address().port+'/api/class-advancement/classes',{
   headers:{Origin:publicOrigin,'X-Skaz-Identity':player,'X-Skaz-View':windowName,'X-Skaz-Client':'local-v1',Cookie:'__Host-skaz-session='+token}
  });
  assert.equal(response.status,200);
  const {multiclass}=await response.json();
  assert.deepEqual(multiclass.rows.map(row=>row.classId),expected);
 };
 await checkOrder(['wizard','artificer']);
 const plan=view.multiclassPlan({characterId,expectedRevision:resolved.revision,
  selection:{kind:'raise',classKey:'profile-wizard'}}).plan;
 assert.equal(plan.spellcasting.before.shared.effectiveCasterLevel,8);
 assert.deepEqual(plan.spellcasting.before.shared.slots.slice(0,5),[4,3,3,2,0]);
 assert.deepEqual(plan.spellcasting.after.shared.slots.slice(0,5),[4,3,3,3,1]);
 assert.equal(plan.spellcasting.after.classCircles.wizard,4);
 assert.equal(plan.spellcasting.after.classCircles.artificer,1);
 assert.equal(view.exportActive('with-multiclass').schemaVersion,1);
 const raised=view.raiseMulticlass(raiseRequest(view,{classKey:'profile-wizard',choice:{kind:'manual'}}));
 assert.equal(raised.characterSheet.level,10);
 assert.equal((await call(confirm([wizard,artificer]))).status,409);
 assert.equal(view.read().multiclassProfile.classes.find(row=>row.classId==='wizard').level,7);

 const client=createContext({AbortController,AbortSignal,URLSearchParams});
 runInContext(readFileSync(new URL('../client/class-advancement-transport.js',import.meta.url),'utf8'),client);
 const transport=runInContext('SkazClassAdvancementTransport',client).create({
  scope:{identity:player,viewId:windowName,characterId},isCurrent:()=>true,
  request:(path,opts)=>fetch('http://127.0.0.1:'+app.address().port+path,
   {...opts,headers:{...opts.headers,Origin:publicOrigin,Cookie:'__Host-skaz-session='+token}}),
 });
 after.push(()=>transport.destroy());
 const confirmed=await transport.sendMulticlass(JSON.stringify(correction),'confirm');
 assert.equal(confirmed.replayed,true);
 assert.equal(confirmed.multiclassConfirmation.mutationId,correction.mutationId);
 const entry=await transport.multiclassPlan(confirmed.revision,{kind:'enter',classId:'bard'});
 assert.equal(entry.plan.entry.choiceOptions.find(row=>row.kind==='instrument').ids.includes('lute'),true);
 const newBard=JSON.stringify(entryRequest(view));
 const bard=await transport.sendMulticlass(newBard,'enter');
 assert.equal(bard.multiclassEntry.classLevel,1);
 assert.equal(bard.multiclassEntry.characterLevel,11);
 assert.equal((await transport.sendMulticlass(newBard,'enter')).replayed,true);
 const next=JSON.stringify(raiseRequest(view,{classKey:bard.multiclassEntry.classKey,choice:{kind:'manual'}}));
 const advanced=await transport.sendMulticlass(next,'raise');
 assert.equal(advanced.multiclassRaise.classLevel,2);
 assert.equal(advanced.multiclassRaise.characterLevel,12);
 assert.equal(view.read().multiclassClassLabel,'Волшебник 7 / Изобретатель 3 / Бард 2');
 await checkOrder(['wizard','artificer','bard']);
});


test('protected baseline keeps a verified Artificer specialty editable before class history',async t=>{
 const {store,view,db,context,after,backupFile}=configure(t,{legacy:false});
 const {characterId}=context;
 const raw='Волшебник 6 / Изобретатель 2, ручная подпись';
 view.saveCharacterSheet(mutation(view,{characterId,sheet:{...sheet,className:raw,level:8,saveProficiencies:['int','wis']}}));
 const token=randomUUID().replaceAll('-','').repeat(2);
 const authenticate=value=>value===token?player:null,publicOrigin='https://artificer-specialty.invalid';
 const app=createApp(store,{publicOrigin,individualWrites:true,classAdvancement:true,
  sessions:{authenticate,check:authenticate,login(){},logout(){}}});
 await new Promise((resolve,reject)=>{
  app.once('error',reject); app.listen(0,'127.0.0.1',resolve);
 });
 after.push(async()=>{
  app.closeAllConnections();
  await new Promise(resolve=>app.close(resolve));
 });
 const call=(input,authenticated=true)=>fetch('http://127.0.0.1:'+app.address().port+'/api/class-advancement/multiclass-confirm',
  {method:'POST',body:JSON.stringify(input),headers:{Origin:publicOrigin,'Content-Type':'application/json',
   'X-Skaz-View':windowName,'X-Skaz-Client':'local-v1','X-Skaz-Identity':player,
   ...(authenticated?{Cookie:'__Host-skaz-session='+token}:{})}});
 const wizard={classId:'wizard',level:6},artificer={classId:'artificer',level:2};
 const origin={classKey:'profile-artificer',subclassId:'artificer-artillerist',origin:'confirmed'};
 const confirm=(artificerRow=artificer)=>mutation(view,{version:1,characterId,classes:[wizard,artificerRow],firstClassId:'wizard'});
 const command=confirm({...artificer,subclassId:origin.subclassId});
 assert.equal((await call(command,false)).status,401);
 assert.equal((await call(confirm({...artificer,subclassId:'fighter-eldritch-knight'}))).status,422);
 assert.equal((await call(confirm({...artificer,level:null,subclassId:origin.subclassId}))).status,422);
 const response=await call(command);
 assert.equal(response.status,200,await response.clone().text());
 const saved=await response.json();
 assert.deepEqual(saved.multiclassConfirmation.specialtyChoices,[{classKey:origin.classKey,classId:'artificer',subclassId:origin.subclassId}]);
 assert.deepEqual(saved.multiclassProfile.subclassOrigins,[origin]);
 assert.deepEqual(saved.multiclassProfile.subclassNotices,[{classKey:origin.classKey,code:'subclass-before-class-milestone'}]);
 assert.equal(saved.characterSheet.className,raw);
 assert.deepEqual(saved.characterSheet.saveProficiencies,['int','wis']);
 const plan=view.multiclassPlan({characterId,expectedRevision:saved.revision,selection:{kind:'raise',classKey:origin.classKey}});
 assert.equal(plan.plan.spellcasting.after.classCircles.artificer,1);
 assert.deepEqual(plan.notices,saved.multiclassProfile.subclassNotices);
 const replay=await (await call({...command,classes:[...command.classes].reverse()})).json();
 assert.equal(replay.replayed,true);
 assert.deepEqual(replay.multiclassConfirmation,saved.multiclassConfirmation);
 assert.equal((await call({...command,classes:[wizard,{...artificer,subclassId:'artificer-armorer'}]})).status,409);
 assert.equal((await call(confirm({...artificer,level:null}))).status,409);
 const legacyReply=await (await call(confirm())).json();
 assert.deepEqual(legacyReply.multiclassProfile.subclassOrigins,[origin]);
 assert.equal(legacyReply.multiclassConfirmation.specialtyChoices,undefined);
 const clear=confirm({...artificer,subclassId:null});
 sqliteFailure(db,true);
 assert.equal((await call(clear)).status,500);
 assert.deepEqual(view.read().multiclassProfile.subclassOrigins,[origin]);
 sqliteFailure(db,false);
 const removed=await (await call(clear)).json();
 assert.equal(removed.multiclassProfile.subclassOrigins,undefined);
 assert.equal(view.exportActive('with-multiclass').schemaVersion,1);
 const selected=await (await call(confirm({...artificer,subclassId:origin.subclassId}))).json();
 assert.deepEqual(selected.multiclassProfile.subclassOrigins,[origin]);
 const exported=view.exportActive('with-multiclass');
 assert.equal(exported.schemaVersion,12);
 assert.equal(exported.classSchemaVersion,2);
 assert.equal(db.prepare('SELECT version FROM class_advancement_schema WHERE id=1').get().version,26);
 const older={app:exported.app,schemaVersion:2,classGraph:exported.classGraph,game:exported.game};
 assert.throws(()=>parseMulticlassTransfer(older),/Artificer specialties require draft v12/);
 const restored=view.importActive(mutation(view,{destination:'new-campaign',file:exported}));
 assert.deepEqual(restored.multiclassProfile.subclassOrigins,[origin]);
 assert.deepEqual(view.exportActive('with-multiclass').classGraph,exported.classGraph);
 await store.backup(backupFile);
 assert.throws(()=>openStore(backupFile,{classAdvancement:true}),{status:409});
 const reopened=openStore(backupFile,{classAdvancement:true,multiclassRead:true});
 try {
  assert.deepEqual(reopened.forUser(player,windowName).read().multiclassProfile.subclassOrigins,[origin]);
 } finally {reopened.close();}
});

test('Artillerist specialty grants use its own levels and a different Shield origin from Wizard',async t=>{
 const {store,view,db,context,after}=configure(t,{legacy:false});
 const {characterId}=context;
 const raw='Волшебник 6 / Изобретатель 2';
 const shared={id:'shared-first',name:'Общие',current:3,max:4};
 const shield='srd51:2014:spell:shield',wave='srd51:2014:spell:thunderwave',ray='srd51:2014:spell:scorching-ray';
 const artificer={classId:'artificer',level:2,subclassId:'artificer-artillerist'};
 const classKey='profile-artificer',wizardKey='profile-wizard',sourceKey='class-specialty-v12-artillerist';
 const counterKey=shared.id;
 store.catalog.installBundled({version:store.catalog.previewBundled().version});
 view.saveCharacterSheet(mutation(view,{characterId,sheet:{...sheet,className:raw,level:8,counters:[shared]}}));
 view.setSpell(mutation(view,{characterId,catalogId:shield,status:'known'}));
 const initial=view.confirmMulticlass(mutation(view,{version:1,characterId,classes:[{classId:'wizard',level:6},artificer],firstClassId:'wizard'}));
 assert.deepEqual(initial.multiclassProfile.spellSources,[]);
 const wizard=view.saveMulticlassSpellSource(mutation(view,{version:1,characterId,catalogId:shield,
  sourceKey:null,classKey:wizardKey,state:'prepared'}));
 const wizardSource=wizard.multiclassSpellSource.sourceKey;
 view.bindMulticlassSlot(mutation(view,{version:1,characterId,pool:'shared',circle:1,counterId:shared.id}));

 const token=randomUUID().replaceAll('-','').repeat(2);
 const authenticate=value=>value===token?player:null,publicOrigin='https://artillerist-grants.invalid';
 const app=createApp(store,{publicOrigin,individualWrites:true,classAdvancement:true,
  sessions:{authenticate,check:authenticate,login(){},logout(){}}});
 await new Promise((resolve,reject)=>{
  app.once('error',reject); app.listen(0,'127.0.0.1',resolve);
 });
 after.push(async()=>{
  app.closeAllConnections();
  await new Promise(resolve=>app.close(resolve));
 });
 const call=(path,body)=>fetch('http://127.0.0.1:'+app.address().port+'/api/'+path,{
  method:body?'POST':'GET',...(body?{body:JSON.stringify(body)}:{}),
  headers:{Origin:publicOrigin,'Content-Type':'application/json','X-Skaz-View':windowName,'X-Skaz-Identity':player,
   'X-Skaz-Client':'local-v1',Cookie:'__Host-skaz-session='+token},
 });
 const readJSON=async response=>{
  assert.equal(response.status,200,await response.clone().text());
  return response.json();
 };
 const query=fields=>new URLSearchParams({version:'1',characterId,expectedRevision:String(view.read().revision),...fields});
 const prepare=async()=>readJSON(await call('class-advancement/multiclass-plan?'+query({kind:'raise',classKey})));
 const castQuote=async(origin,catalogId)=>readJSON(await call('resources/multiclass-cast?'+query({sourceKey:origin,catalogId})));
 const raiseBody=()=>raiseRequest(view,{classKey,choice:{kind:'manual'}});
 const raise=(body=raiseBody())=>call('class-advancement/multiclass-raise',body);
 const before=view.read(),preview=(await prepare()).plan;
 assert.equal(preview.spellcasting.after.classCircles.artificer,1);
 assert.ok(preview.spellcasting.after.shared.slots[3]>0);
 assert.equal(preview.spellChoices.preparation.before.artificer.alwaysPrepared,0);
 assert.equal(preview.spellChoices.preparation.after.artificer.alwaysPrepared,2);
 assert.equal(preview.spellChoices.preparation.after.artificer.ordinaryPrepared,0);
 assert.equal(preview.spellChoices.preparation.after.wizard.ordinaryPrepared,1);
 assert.deepEqual(preview.spellChoices.specialtySpells.grants.map(row=>row.catalogId),[shield,wave]);
 assert.equal((await castQuote(sourceKey,shield)).plan.mode,'manual');
 assert.deepEqual(view.read(),before);
 const command=raiseBody();
 sqliteFailure(db,true);
 try {
  assert.equal((await raise(command)).status,500);
  assert.deepEqual(view.read(),before);
 } finally {sqliteFailure(db,false);}
 const saved=await readJSON(await raise(command));
 assert.deepEqual(saved.multiclassRaise.review.specialtySpells,preview.spellChoices.specialtySpells);
 assert.equal(saved.multiclassProfile.spellPreparation.find(row=>row.classKey===classKey).alwaysPrepared,2);
 assert.deepEqual(saved.spellbook.find(row=>row.catalogId===shield),before.spellbook.find(row=>row.catalogId===shield));
 assert.ok(saved.spellbook.some(row=>row.catalogId===wave));
 assert.deepEqual(saved.multiclassProfile.spellSources.filter(row=>row.catalogId===shield),[
  {catalogId:shield,sourceKey,classKey,state:'always-prepared'},
  {catalogId:shield,sourceKey:wizardSource,classKey:wizardKey,state:'prepared'},
 ]);
 const replay=await readJSON(await raise(command));
 assert.equal(replay.replayed,true);
 assert.deepEqual(replay.multiclassRaise.review,saved.multiclassRaise.review);

 const artCast=await castQuote(sourceKey,shield),wizCast=await castQuote(wizardSource,shield);
 assert.equal(artCast.source.classKey,classKey);
 assert.equal(wizCast.source.classKey,wizardKey);
 assert.equal(artCast.source.ability,'int');
 assert.equal((await castQuote(sourceKey,ray)).plan.mode,'manual');
 const cost=artCast.plan.options.find(row=>row.counterId===counterKey).cost;
 const cast=Casting.prepare(view.read(),shield,cost);
 const applied=await readJSON(await call('resources/change',mutation(view,{context:saved.context,delta:1,before:cast.before,maximum:cast.maximum,
  resource:{kind:'cast',operation:'cast',command:cast,classSource:sourceKey}})));
 assert.equal(applied.resourceReceipt.castingOrigin.source.classKey,classKey);
 assert.equal(applied.characterSheet.counters.find(row=>row.id===counterKey).current,2);

 const exported=view.exportActive('with-multiclass');
 assert.equal(exported.schemaVersion,12);
 const forged=structuredClone(exported);
 forged.classGraph.spells.push({catalogId:ray,sourceKey,classKey,state:'always-prepared'});
 assert.throws(()=>parseMulticlassTransfer(forged),/Invalid specialty spell source/);
 const forgedReview=structuredClone(exported);
 forgedReview.classGraph.eventReviews.find(row=>row.eventKey===command.mutationId).review.specialtySpells.grants[0].threshold=2;
 assert.throws(()=>parseMulticlassTransfer(forgedReview),/Invalid specialty spell eligibility/);
 const missingReview=structuredClone(exported);
 delete missingReview.classGraph.eventReviews.find(row=>row.eventKey===command.mutationId).review.specialtySpells;
 assert.throws(()=>parseMulticlassTransfer(missingReview),/Missing recorded review for specialty spell/);
 delete missingReview.classGraph.subclasses;
 const downgraded={app:missingReview.app,game:missingReview.game,classGraph:missingReview.classGraph,
  schemaVersion:missingReview.classSchemaVersion};
 assert.throws(()=>parseMulticlassTransfer(downgraded),/Invalid specialty spell source/);
 assert.deepEqual(parseMulticlassTransfer(exported).graph,exported.classGraph);

 const unprepare=state=>mutation(view,{version:1,characterId,catalogId:wave,classKey,sourceKey,state});
 assert.throws(()=>view.saveMulticlassSpellSource(unprepare('prepared')),{status:409});
 view.saveMulticlassSpellSource(unprepare(null));
 const following=await readJSON(await raise());
 assert.equal(following.multiclassRaise.review.specialtySpells,undefined);
 assert.ok(!following.multiclassProfile.spellSources.some(row=>row.catalogId===wave&&row.sourceKey===sourceKey));
 const fifth=(await prepare()).plan;
 assert.deepEqual(fifth.spellChoices.specialtySpells.grants.map(row=>row.catalogId),[ray,'srd51:2014:spell:shatter']);
 const higher=await readJSON(await raise());
 assert.deepEqual(higher.multiclassRaise.review.specialtySpells,fifth.spellChoices.specialtySpells);
 assert.equal(higher.multiclassProfile.spellPreparation.find(row=>row.classKey===classKey).alwaysPrepared,3);
 const final=view.exportActive('with-multiclass');
 const restored=view.importActive(mutation(view,{destination:'new-campaign',file:final}));
 assert.deepEqual(restored.multiclassProfile.spellSources,higher.multiclassProfile.spellSources);
 assert.deepEqual(view.exportActive('with-multiclass').classGraph,final.classGraph);
});

test('the four Artificer schools grant only the reviewed cards from their own Tasha table',async t=>{
 const tables=[
  ['artificer-alchemist','legacy-2014-tasha-alchemist-foundation.json','alchemist-spell-table'],
  ['artificer-armorer','legacy-2014-tasha-armorer.json','armorer-spell-table'],
  ['artificer-artillerist','legacy-2014-tasha-artificer-start-and-progression.json','artillerist-spell-table'],
  ['artificer-battle-smith','legacy-2014-tasha-battle-smith.json','battle-smith-spell-table'],
 ];
 for(const [subclassId,pack,suffix] of tables)await t.test(subclassId,t=>{
  const {store,view,db,context}=configure(t,{legacy:false});
  const {characterId}=context;
  store.catalog.installBundled({version:store.catalog.previewBundled().version});
  view.saveCharacterSheet(mutation(view,{characterId,sheet:{...sheet,level:19}}));
  const result=view.confirmMulticlass(mutation(view,{version:1,characterId,firstClassId:'wizard',classes:[
   {classId:'artificer',level:17,subclassId},{classId:'wizard',level:2},
  ]}));
  const card=JSON.parse(readFileSync(new URL('../catalog/'+pack,import.meta.url),'utf8')).entries
   .find(row=>row.id.endsWith('-'+suffix));
  const catalogIds=card.links.filter(key=>key.includes(':spell:'));
  assert.equal(catalogIds.length,10);
  const installed=catalogIds.filter(id=>{
   try { return store.catalog.lookup(new URLSearchParams({id})).entry.kind==='spell'; }
   catch(error) { if(error.status===404)return false;throw error; }
  });
  assert.deepEqual(result.multiclassProfile.spellSources.map(row=>row.catalogId).sort(),installed.sort());
  assert.ok(result.multiclassProfile.spellSources.every(row=>row.classKey==='profile-artificer'&&row.state==='always-prepared'));
  assert.deepEqual(result.multiclassProfile.spellPreparation.find(row=>row.classKey==='profile-artificer'),{
   classKey:'profile-artificer',limit:8+Math.floor((templateStats.abilities.int-10)/2),ordinaryPrepared:0,
   alwaysPrepared:installed.length,overLimit:0,aboveOwnCircle:0,
  });
  const old=subclassId==='artificer-artillerist';
  const file=view.exportActive('with-multiclass');
  assert.equal(file.schemaVersion,old?12:14);
  assert.equal(db.prepare('SELECT version FROM class_advancement_schema WHERE id=1').get().version,old?26:28);
  assert.deepEqual(parseMulticlassTransfer(file).graph,file.classGraph);
  if(!old)assert.throws(()=>parseMulticlassTransfer({...file,schemaVersion:12}),/Expanded specialty spells require draft v14/);
  const substituted=structuredClone(file);
  substituted.classGraph.spells[0].sourceKey=old?'class-specialty-v14-armorer':'class-specialty-v12-artillerist';
  const rejected=old?/Expanded specialty spells require draft v14/:/Invalid specialty spell source/;
  assert.throws(()=>parseMulticlassTransfer(substituted),rejected);
 });
});

test('Alchemist preparation distinguishes an unavailable spell and preserves the level through protected replay',async t=>{
 const {store,view,db,context,after}=configure(t,{legacy:false});
 const {characterId}=context,classKey='profile-artificer',subclassId='artificer-alchemist';
 const healing='srd51:2014:spell:healing-word',missing='phb:2014:spell:ray-of-sickness';
 store.catalog.installBundled({version:store.catalog.previewBundled().version});
 db.prepare('DELETE FROM catalog_entries WHERE id=?').run(missing);
 view.saveCharacterSheet(mutation(view,{characterId,sheet:{...sheet,level:8}}));
 view.confirmMulticlass(mutation(view,{version:1,characterId,firstClassId:'wizard',classes:[
  {classId:'artificer',level:2},{classId:'wizard',level:6},
 ]}));
 const token=randomUUID().replaceAll('-','').repeat(2);
 const authenticate=value=>value===token?player:null,publicOrigin='https://alchemist-specialty.invalid';
 const app=createApp(store,{publicOrigin,individualWrites:true,classAdvancement:true,
  sessions:{authenticate,check:authenticate,login(){},logout(){}}});
 await new Promise((resolve,reject)=>{
  app.once('error',reject); app.listen(0,'127.0.0.1',resolve);
 });
 after.push(async()=>{
  app.closeAllConnections();
  await new Promise(resolve=>app.close(resolve));
 });
 const call=(path,body)=>fetch('http://127.0.0.1:'+app.address().port+'/api/class-advancement/'+path,{
  method:body?'POST':'GET',...(body?{body:JSON.stringify(body)}:{}),
  headers:{Origin:publicOrigin,'Content-Type':'application/json','X-Skaz-View':windowName,'X-Skaz-Identity':player,
   'X-Skaz-Client':'local-v1',Cookie:'__Host-skaz-session='+token},
 });
 const readJSON=async response=>{
  assert.equal(response.status,200,await response.clone().text());
  return response.json();
 };
 const before=view.read();
 const params=new URLSearchParams({version:'1',characterId,expectedRevision:String(before.revision),kind:'raise',classKey,subclassId});
 const quote=(await readJSON(await call('multiclass-plan?'+params))).plan;
 assert.equal(quote.spellChoices.preparation.after.artificer.alwaysPrepared,1);
 assert.equal(quote.spellChoices.preparation.after.artificer.ordinaryPrepared,0);
 assert.ok(quote.spellcasting.after.shared.slots[3]>0);
 assert.deepEqual(quote.spellChoices.specialtySpells,{subclassId,
  grants:[{catalogId:healing,threshold:3,level:1}],unavailable:[{catalogId:missing,threshold:3,level:1,reason:'spell-card-unconfirmed'}]});
 assert.deepEqual(view.read(),before);
 const command=raiseRequest(view,{classKey,subclassId,choice:{kind:'manual'}});
 sqliteFailure(db,true);
 try {
  assert.equal((await call('multiclass-raise',command)).status,500);
  assert.deepEqual(view.read(),before);
 } finally {sqliteFailure(db,false);}
 const saved=await readJSON(await call('multiclass-raise',command));
 assert.equal(saved.multiclassRaise.classLevel,3);
 assert.deepEqual(saved.multiclassRaise.review.specialtySpells.unavailable,quote.spellChoices.specialtySpells.unavailable);
 assert.deepEqual(saved.multiclassProfile.spellSources,[{
  catalogId:healing,classKey,state:'always-prepared',sourceKey:'class-specialty-v14-alchemist-'+command.mutationId,
 }]);
 const repeated=await readJSON(await call('multiclass-raise',command));
 assert.equal(repeated.replayed,true);
 assert.deepEqual(repeated.multiclassRaise.review,saved.multiclassRaise.review);
 const file=view.exportActive('with-multiclass');
 assert.equal(file.schemaVersion,14);
 const downgraded={...file,schemaVersion:13};
 assert.throws(()=>parseMulticlassTransfer(downgraded),/Expanded specialty spells require draft v14/);
 const falseReview=structuredClone(file);
 delete falseReview.classGraph.eventReviews[0].review.specialtySpells;
 assert.throws(()=>parseMulticlassTransfer(falseReview),/Missing recorded review for specialty spell/);
 const copied=view.importActive(mutation(view,{destination:'new-campaign',file}));
 assert.deepEqual(copied.multiclassProfile.spellSources,saved.multiclassProfile.spellSources);
});

test('an available specialty card can be explicitly reconciled without rewriting the level or manual sources',async t=>{
 const {store,view,db,context,after}=configure(t,{legacy:false});
 const {characterId}=context,classKey='profile-artificer',wizardKey='profile-wizard',subclassId='artificer-artillerist';
 const wave='srd51:2014:spell:thunderwave',shield='srd51:2014:spell:shield',ray='srd51:2014:spell:scorching-ray';
 const bundled=()=>store.catalog.installBundled({version:store.catalog.previewBundled().version});
 bundled();
 db.prepare('DELETE FROM catalog_entries WHERE id=?').run(wave);
 view.saveCharacterSheet(mutation(view,{characterId,sheet:{...sheet,level:8}}));
 view.confirmMulticlass(mutation(view,{version:1,characterId,firstClassId:'wizard',classes:[
  {classId:'artificer',level:2,subclassId},{classId:'wizard',level:6},
 ]}));
 const recorded=view.raiseMulticlass(raiseRequest(view,{classKey,choice:{kind:'manual'}}));
 assert.deepEqual(recorded.multiclassRaise.review.specialtySpells.unavailable,[{
  catalogId:wave,threshold:3,level:1,reason:'spell-card-unconfirmed',
 }]);
 assert.deepEqual(recorded.multiclassProfile.specialtyPreparation,{classKey,subclassId,
  missing:[{catalogId:wave,threshold:3,level:1,available:false}],
 });

 const token=randomUUID().replaceAll('-','').repeat(2);
 const authenticate=value=>value===token?player:null,publicOrigin='https://specialty-reconciliation.invalid';
 const app=createApp(store,{publicOrigin,individualWrites:true,classAdvancement:true,
  sessions:{authenticate,check:authenticate,login(){},logout(){}}});
 await new Promise((resolve,reject)=>{
  app.once('error',reject); app.listen(0,'127.0.0.1',resolve);
 });
 after.push(async()=>{
  app.closeAllConnections();
  await new Promise(resolve=>app.close(resolve));
 });
 const call=(input,authenticated=true)=>fetch('http://127.0.0.1:'+app.address().port+'/api/class-advancement/multiclass-spell-source',{
  method:'POST',body:JSON.stringify(input),headers:{Origin:publicOrigin,'Content-Type':'application/json',
   'X-Skaz-View':windowName,'X-Skaz-Identity':player,'X-Skaz-Client':'local-v1',
   ...(authenticated?{Cookie:'__Host-skaz-session='+token}:{})},
 });
 const selected=(extra={})=>mutation(view,{version:1,characterId,catalogId:wave,classKey,sourceKey:null,
  state:'always-prepared',specialtyId:subclassId,...extra});
 assert.equal((await call(selected())).status,409);
 bundled();
 const other=view.saveMulticlassSpellSource(mutation(view,{version:1,characterId,catalogId:wave,classKey:wizardKey,
  sourceKey:null,state:'prepared'}));
 assert.equal(other.multiclassProfile.specialtyPreparation.missing[0].available,true);
 assert.equal(other.multiclassProfile.specialtyPreparation.missing[0].name.en,'Thunderwave');
 assert.equal((await call(selected(),false)).status,401);
 assert.equal((await call(selected({classKey:wizardKey}))).status,422);
 assert.equal((await call(selected({specialtyId:'artificer-armorer'}))).status,422);
 assert.equal((await call(selected({catalogId:ray}))).status,422);
 assert.equal((await call(selected({catalogId:shield}))).status,409);
 assert.equal((await call(selected({state:'known'}))).status,422);
 const command=selected(),before=view.read();
 sqliteFailure(db,true);
 try {
  assert.equal((await call(command)).status,500);
  assert.deepEqual(view.read(),before);
 } finally {sqliteFailure(db,false);}
 const response=await call(command);
 assert.equal(response.status,200,await response.clone().text());
 const saved=await response.json(),receipt=saved.multiclassSpellSource;
 assert.deepEqual(receipt,{version:1,mutationId:command.mutationId,catalogId:wave,classKey,state:'always-prepared',
  sourceKey:'class-specialty-v14-confirmed-artillerist',specialtyId:subclassId});
 assert.equal(saved.characterSheet.level,recorded.characterSheet.level);
 assert.equal(saved.multiclassProfile.specialtyPreparation,undefined);
 assert.ok(saved.multiclassProfile.spellSources.some(row=>row.catalogId===wave&&row.classKey===wizardKey&&row.state==='prepared'));
 assert.equal(saved.spellbook.filter(row=>row.catalogId===wave).length,1);
 const replay=await (await call(command)).json();
 assert.equal(replay.replayed,true);
 assert.deepEqual(replay.multiclassSpellSource,receipt);
 const file=view.exportActive('with-multiclass');
 assert.equal(file.schemaVersion,14);
 assert.equal(db.prepare('SELECT version FROM class_advancement_schema WHERE id=1').get().version,28);
 assert.deepEqual(file.classGraph.eventReviews[0].review.specialtySpells.unavailable,recorded.multiclassRaise.review.specialtySpells.unavailable);
 assert.throws(()=>parseMulticlassTransfer({...file,schemaVersion:12}),/Expanded specialty spells require draft v14/);
 const forged=structuredClone(file);
 forged.classGraph.spells.find(row=>row.sourceKey===receipt.sourceKey).catalogId=ray;
 assert.throws(()=>parseMulticlassTransfer(forged),/Invalid specialty spell source/);
 const duplicate=structuredClone(file);
 duplicate.classGraph.spells.push({catalogId:shield,classKey,state:'always-prepared',sourceKey:receipt.sourceKey});
 assert.throws(()=>parseMulticlassTransfer(duplicate),/Duplicate specialty spell source/);
 const restored=view.importActive(mutation(view,{destination:'new-campaign',file}));
 assert.deepEqual(restored.multiclassProfile.spellSources,saved.multiclassProfile.spellSources);
});

test('protected Artificer advancement records the selected specialty without retroactive class levels',async t=>{
 const {store,view,db,context,after}=configure(t,{legacy:false});
 const {characterId}=context,classKey='profile-artificer',subclassId='artificer-artillerist';
 const fighter='fighter-eldritch-knight',armor='artificer-armorer';
 store.catalog.installBundled({version:store.catalog.previewBundled().version});
 view.saveCharacterSheet(mutation(view,{characterId,sheet:{...sheet,level:8}}));
 view.confirmMulticlass(mutation(view,{version:1,characterId,firstClassId:'wizard',classes:[
  {classId:'artificer',level:2},{classId:'wizard',level:6},
 ]}));
 const token=randomUUID().replaceAll('-','').repeat(2);
 const authenticate=value=>value===token?player:null,publicOrigin='https://artificer-specialization-step.invalid';
 const app=createApp(store,{publicOrigin,individualWrites:true,classAdvancement:true,
  sessions:{authenticate,check:authenticate,login(){},logout(){}}});
 await new Promise((resolve,reject)=>{
  app.once('error',reject); app.listen(0,'127.0.0.1',resolve);
 });
 after.push(async()=>{
  app.closeAllConnections();
  await new Promise(resolve=>app.close(resolve));
 });
 const call=(path,body)=>fetch('http://127.0.0.1:'+app.address().port+'/api/class-advancement/'+path,{
  method:body?'POST':'GET',...(body?{body:JSON.stringify(body)}:{}),
  headers:{Origin:publicOrigin,'Content-Type':'application/json','X-Skaz-View':windowName,'X-Skaz-Identity':player,
   'X-Skaz-Client':'local-v1',Cookie:'__Host-skaz-session='+token},
 });
 const readJSON=async response=>{
  assert.equal(response.status,200,await response.clone().text());
  return response.json();
 };
 const query=(fields={})=>new URLSearchParams({version:'1',characterId,expectedRevision:String(view.read().revision),
  kind:'raise',classKey,...fields});
 const prepare=fields=>call('multiclass-plan?'+query(fields));
 const raiseBody=fields=>raiseRequest(view,{classKey,choice:{kind:'manual'},...fields});
 const raise=(body=raiseBody())=>call('multiclass-raise',body);
 const before=view.read(),plan=(await readJSON(await prepare())).plan;
 assert.equal(plan.artificerSpecialty.minimumLevel,3);
 assert.deepEqual(plan.artificerSpecialty.options,['artificer-alchemist','artificer-armorer','artificer-artillerist','artificer-battle-smith']);
 assert.deepEqual(plan.artificerSpecialty.warnings,['artificer-specialty-unconfirmed']);
 assert.equal((await prepare({subclassId:fighter})).status,422);
 assert.equal((await prepare({classKey:'profile-wizard',subclassId})).status,422);
 assert.equal((await raise(raiseBody({subclassId:fighter}))).status,422);
 const offer=await readJSON(await prepare({subclassId}));
 assert.equal(offer.selection.subclassId,subclassId);
 assert.equal(offer.plan.artificerSpecialty.selectedId,subclassId);
 assert.equal(offer.plan.spellChoices.specialtySpells.grants.length,2);
 assert.deepEqual(view.read(),before);
 const third=await readJSON(await raise());
 assert.deepEqual(third.multiclassRaise.review.warnings,['artificer-specialty-unconfirmed']);
 assert.equal(third.multiclassProfile.subclassOrigins,undefined);
 const skipped=view.exportActive('with-multiclass');
 assert.equal(skipped.schemaVersion,13);
 assert.equal(db.prepare('SELECT version FROM class_advancement_schema WHERE id=1').get().version,27);
 const premature={app:skipped.app,game:skipped.game,classGraph:skipped.classGraph,schemaVersion:skipped.classSchemaVersion};
 assert.throws(()=>parseMulticlassTransfer(premature),/Artificer specialty steps require draft v13/);
 await readJSON(await raise());

 const late=(await readJSON(await prepare({subclassId}))).plan;
 assert.equal(late.classLevel.after,5);
 assert.equal(late.spellChoices.specialtySpells.grants.length,4);
 assert.equal(late.spellChoices.preparation.after.artificer.alwaysPrepared,4);
 const command=raiseBody({subclassId});
 const unmodified=view.read();
 sqliteFailure(db,true);
 try {
  assert.equal((await raise(command)).status,500);
  assert.deepEqual(view.read(),unmodified);
 } finally {sqliteFailure(db,false);}
 const saved=await readJSON(await raise(command));
 assert.deepEqual(saved.multiclassRaise.review.specialtyChoice,{subclassId,newlyConfirmed:true,warnings:[]});
 const {grants,...specialtyReview}=saved.multiclassRaise.review.specialtySpells;
 assert.deepEqual({...specialtyReview,grants:grants.map(({sourceKey,...grant})=>grant)},late.spellChoices.specialtySpells);
 assert.ok(grants.every(row=>row.sourceKey==='class-specialty-v13-artillerist-'+command.mutationId));
 assert.deepEqual(saved.multiclassProfile.subclassOrigins,[{classKey,subclassId,origin:'confirmed',eventKey:command.mutationId}]);
 assert.equal(saved.multiclassProfile.spellSources.length,4);
 const replay=await readJSON(await raise(command));
 assert.equal(replay.replayed,true);
 assert.deepEqual(replay.multiclassRaise.review,saved.multiclassRaise.review);
 assert.equal((await prepare({subclassId:armor})).status,409);
 assert.equal((await raise(raiseBody({subclassId:armor}))).status,409);
 assert.equal(db.prepare('SELECT version FROM class_advancement_schema WHERE id=1').get().version,27);
 const portable=view.exportActive('with-multiclass');
 assert.equal(portable.schemaVersion,13);
 const thirdRecord=portable.classGraph.eventReviews.find(row=>row.eventKey===third.multiclassRaise.eventKey);
 assert.deepEqual(thirdRecord.review.warnings,['artificer-specialty-unconfirmed']);
 assert.equal(thirdRecord.review.specialtySpells,undefined);
 const incomplete=structuredClone(portable);
 delete incomplete.classGraph.eventReviews.find(row=>row.eventKey===command.mutationId).review.specialtySpells;
 assert.throws(()=>parseMulticlassTransfer(incomplete),/Missing recorded review for specialty spell/);
 const lostChoice=structuredClone(portable);
 delete lostChoice.classGraph.eventReviews.find(row=>row.eventKey===command.mutationId).review.specialtyChoice;
 assert.throws(()=>parseMulticlassTransfer(lostChoice),/Missing recorded choice for Artificer specialty/);
 const restored=view.importActive(mutation(view,{destination:'new-campaign',file:portable}));
 assert.deepEqual(restored.multiclassProfile.subclassOrigins,saved.multiclassProfile.subclassOrigins);
 assert.deepEqual(restored.multiclassProfile.spellSources,saved.multiclassProfile.spellSources);
});

test('early Artificer specialty retains the selection event when spells arrive at a later level',async t=>{
 const {store,view,context,backupFile}=configure(t,{legacy:false});
 const {characterId}=context,classKey='profile-artificer',subclassId='artificer-artillerist';
 store.catalog.installBundled({version:store.catalog.previewBundled().version});
 view.saveCharacterSheet(mutation(view,{characterId,sheet:{...sheet,level:7}}));
 view.confirmMulticlass(mutation(view,{version:1,characterId,firstClassId:'wizard',classes:[
  {classId:'artificer',level:1},{classId:'wizard',level:6},
 ]}));
 const request=raiseRequest(view,{classKey,subclassId,choice:{kind:'manual'}});
 const chosen=view.raiseMulticlass(request);
 assert.deepEqual(chosen.multiclassRaise.review.specialtyChoice,{subclassId,newlyConfirmed:true,
  warnings:['subclass-before-class-milestone']});
 assert.deepEqual(chosen.multiclassProfile.spellSources,[]);
 const later=view.raiseMulticlass(raiseRequest(view,{classKey,choice:{kind:'manual'}}));
 assert.equal(later.multiclassProfile.spellSources.length,2);
 const exported=view.exportActive('with-multiclass');
 assert.equal(exported.schemaVersion,13);
 assert.deepEqual(exported.classGraph.subclasses,[{classKey,subclassId,origin:'confirmed',eventKey:request.mutationId}]);
 const missing=structuredClone(exported);
 delete missing.classGraph.eventReviews.find(row=>row.eventKey===request.mutationId).review.specialtyChoice;
 assert.throws(()=>parseMulticlassTransfer(missing),/Missing recorded choice for Artificer specialty/);
 assert.throws(()=>parseMulticlassTransfer({...missing,schemaVersion:12}),/Invalid class graph shape/);
 const restored=view.importActive(mutation(view,{destination:'new-campaign',file:exported}));
 assert.deepEqual(restored.multiclassProfile.subclassOrigins,exported.classGraph.subclasses);
 await store.backup(backupFile);
 const reopened=openStore(backupFile,{classAdvancement:true,multiclassRead:true});
 try {
  assert.deepEqual(reopened.forUser(player,windowName).read().multiclassProfile.subclassOrigins,exported.classGraph.subclasses);
 } finally {reopened.close();}
});

test('manual Artillerist advancement beyond 20 does not silently grant specialty spells',t=>{
 const {store,view,context}=configure(t,{legacy:false});
 const {characterId}=context,classKey='profile-artificer';
 store.catalog.installBundled({version:store.catalog.previewBundled().version});
 view.saveCharacterSheet(mutation(view,{characterId,sheet:{...sheet,level:20}}));
 const subclassId='artificer-artillerist';
 const baseline=view.confirmMulticlass(mutation(view,{version:1,characterId,firstClassId:'wizard',classes:[
  {classId:'artificer',level:2},{classId:'wizard',level:18},
 ]}));
 const quote=view.multiclassPlan({characterId,expectedRevision:baseline.revision,selection:{kind:'raise',classKey,subclassId}});
 assert.equal(quote.plan.reason,'character-at-maximum');
 assert.equal(quote.plan.artificerSpecialty.selectedId,subclassId);
 assert.equal(quote.plan.spellChoices?.specialtySpells,undefined);
 const result=view.raiseMulticlass(raiseRequest(view,{classKey,subclassId,hitPoints:{kind:'manual',maximum:60},choice:{kind:'manual',agreedWithGm:true}}));
 assert.deepEqual(result.multiclassRaise.review.specialtyChoice,{subclassId,newlyConfirmed:true,warnings:[]});
 assert.equal(result.characterSheet.level,21);
 assert.equal(result.state.maxHp,60);
 assert.deepEqual(result.multiclassRaise.review.warnings,['character-at-maximum']);
 assert.equal(result.multiclassRaise.review.specialtySpells,undefined);
 assert.deepEqual(result.multiclassProfile.spellSources,[]);
 assert.equal(view.exportActive('with-multiclass').schemaVersion,13);
});

test('confirming an experienced Artillerist installs only verified permanent spells and retains exceptions',t=>{
 const {store,view,db,context}=configure(t,{legacy:false});
 const {characterId}=context;
 const skill='artificer-artillerist',classKey='profile-artificer',sourceKey='class-specialty-v12-artillerist';
 const id=name=>'srd51:2014:spell:'+name;
 const ray=id('scorching-ray'),shield=id('shield');
 store.catalog.installBundled({version:store.catalog.previewBundled().version});
 view.saveCharacterSheet(mutation(view,{characterId,sheet:{...sheet,level:19}}));
 view.setSpell(mutation(view,{characterId,catalogId:ray,status:'known'}));
 const initial=JSON.parse(db.prepare('SELECT entry_json FROM character_spells WHERE character_id=? AND catalog_id=?')
  .get(characterId,ray).entry_json);
 db.prepare('UPDATE character_spells SET entry_json=? WHERE character_id=? AND catalog_id=?')
  .run(JSON.stringify({...initial,text:initial.text+' Личная правка.'}),characterId,ray);
 const command=(specialty,wizardLevel=2)=>mutation(view,{version:1,characterId,firstClassId:'wizard',classes:[
  {classId:'artificer',level:17,...(specialty===undefined?{}:{subclassId:specialty})},
  {classId:'wizard',level:wizardLevel},
 ]});
 const partial=view.confirmMulticlass(command(skill,null));
 const partialPlan=view.multiclassPlan({characterId,expectedRevision:partial.revision,selection:{kind:'raise',classKey}});
 assert.equal(partialPlan.plan.reason,'class-levels-unconfirmed');
 assert.equal(partial.multiclassProfile.spellSources.length,9);
 const saved=view.confirmMulticlass(command(undefined));
 assert.deepEqual(saved.multiclassProfile.spellSources,partial.multiclassProfile.spellSources);
 const table=JSON.parse(readFileSync(new URL('../catalog/legacy-2014-tasha-artificer-start-and-progression.json',import.meta.url),'utf8'))
  .entries.find(row=>row.id.endsWith('-artillerist-spell-table'));
 const required=table.links.filter(key=>key.includes(':spell:')).filter(key=>key!==ray).sort();
 assert.deepEqual(saved.multiclassProfile.spellSources.map(row=>row.catalogId).sort(),required);
 assert.equal(saved.multiclassProfile.spellPreparation.find(row=>row.classKey===classKey).alwaysPrepared,9);
 assert.equal(saved.multiclassProfile.spellPreparation.find(row=>row.classKey===classKey).ordinaryPrepared,0);
 assert.equal(saved.spellbook.find(row=>row.catalogId===ray).entry.text,initial.text+' Личная правка.');
 assert.throws(()=>view.exportActive('with-multiclass'),{status:409});
 db.prepare('UPDATE character_spells SET entry_json=? WHERE character_id=? AND catalog_id=?')
  .run(JSON.stringify(initial),characterId,ray);
 const exact=view.exportActive('with-multiclass');
 assert.equal(exact.schemaVersion,12);
 const missingCard=structuredClone(exact);
 missingCard.game.spellbook=missingCard.game.spellbook.filter(row=>row.catalogId!==shield);
 assert.throws(()=>parseMulticlassTransfer(missingCard),/Missing or changed specialty spell card/);
 view.saveMulticlassSpellSource(mutation(view,{version:1,characterId,catalogId:shield,classKey,sourceKey,state:null}));
 const reopenedBaseline=view.confirmMulticlass(command(undefined,null));
 assert.ok(!reopenedBaseline.multiclassProfile.spellSources.some(row=>row.catalogId===shield));
 const reconfirmed=view.confirmMulticlass(command(undefined));
 assert.deepEqual(reconfirmed.multiclassProfile.spellSources,reopenedBaseline.multiclassProfile.spellSources);
 assert.equal(reconfirmed.spellbook.find(row=>row.catalogId===shield).status,'known');
 const cleared=view.confirmMulticlass(command(null));
 assert.deepEqual(cleared.multiclassProfile.spellSources,[]);
 assert.equal(cleared.spellbook.length,saved.spellbook.length);
 assert.equal(view.exportActive('with-multiclass').schemaVersion,1);
});

test('an ordinary prepared spell outside the selected class list warns but still casts and can be acknowledged',async t=>{
 const {store,view,db,context,after,backupFile}=configure(t,{legacy:false});
 const {characterId}=context,classKey='profile-artificer',wizardKey='profile-wizard';
 const subclassId='artificer-artillerist',missiles='srd51:2014:spell:magic-missile',shield='srd51:2014:spell:shield';
 const shared={id:'shared-first',name:'Общие',current:3,max:4};
 store.catalog.installBundled({version:store.catalog.previewBundled().version});
 view.saveCharacterSheet(mutation(view,{characterId,sheet:{...sheet,level:9,counters:[shared]}}));
 view.confirmMulticlass(mutation(view,{version:1,characterId,firstClassId:'wizard',classes:[
  {classId:'artificer',level:3,subclassId},{classId:'wizard',level:6},
 ]}));
 view.bindMulticlassSlot(mutation(view,{version:1,characterId,pool:'shared',circle:1,counterId:shared.id}));
 const source=(catalogId,origin,extra={})=>mutation(view,{version:1,characterId,catalogId,classKey:origin,
  sourceKey:null,state:'prepared',...extra});
 const artificer=view.saveMulticlassSpellSource(source(missiles,classKey));
 const badSourceKey=artificer.multiclassSpellSource.sourceKey;
 assert.ok(artificer.multiclassProfile.spellWarnings.some(warning=>warning.sourceKey===badSourceKey&&
  warning.codes.includes('class-list-unconfirmed')));
 assert.equal(db.prepare('SELECT version FROM class_advancement_schema WHERE id=1').get().version,26);
 const wizard=view.saveMulticlassSpellSource(source(missiles,wizardKey));
 const wizardSource=wizard.multiclassSpellSource.sourceKey;
 const specialty=view.saveMulticlassSpellSource(source(shield,classKey));
 assert.ok(!specialty.multiclassProfile.spellWarnings.some(row=>[wizardSource,specialty.multiclassSpellSource.sourceKey].includes(row.sourceKey)));
 assert.equal(specialty.multiclassProfile.spellPreparation.find(row=>row.classKey===classKey).ordinaryPrepared,1);

 const token=randomUUID().replaceAll('-','').repeat(2);
 const authenticate=value=>value===token?player:null,publicOrigin='https://multiclass-list-advice.invalid';
 const app=createApp(store,{publicOrigin,individualWrites:true,classAdvancement:true,
  sessions:{authenticate,check:authenticate,login(){},logout(){}}});
 await new Promise((resolve,reject)=>{
  app.once('error',reject); app.listen(0,'127.0.0.1',resolve);
 });
 after.push(async()=>{
  app.closeAllConnections();
  await new Promise(resolve=>app.close(resolve));
 });
 const call=(path,input)=>fetch('http://127.0.0.1:'+app.address().port+'/api/'+path,{
  method:input?'POST':'GET',...(input?{body:JSON.stringify(input)}:{}),
  headers:{Origin:publicOrigin,'Content-Type':'application/json','X-Skaz-View':windowName,'X-Skaz-Identity':player,
   'X-Skaz-Client':'local-v1',Cookie:'__Host-skaz-session='+token},
 });
 const readJSON=async response=>{
  assert.equal(response.status,200,await response.clone().text());
  return response.json();
 };
 const quote=async sourceKey=>readJSON(await call('resources/multiclass-cast?'+new URLSearchParams({
  version:'1',characterId,expectedRevision:String(view.read().revision),catalogId:missiles,sourceKey,
 })));
 const warning=await quote(badSourceKey);
 assert.deepEqual(warning.sourceWarnings,['class-list-unconfirmed']);
 assert.equal(warning.sourceWarningAccepted,false);
 assert.equal(warning.source.classKey,classKey);
 assert.equal((await quote(wizardSource)).sourceWarnings,undefined);
 const snapshot=view.read(),cost=warning.plan.options.find(row=>row.counterId===shared.id).cost;
 const cast=Casting.prepare(snapshot,missiles,cost);
 const applied=await readJSON(await call('resources/change',mutation(view,{context:snapshot.context,
  resource:{kind:'cast',operation:'cast',command:cast,classSource:badSourceKey},delta:1,before:cast.before,maximum:cast.maximum})));
 assert.equal(applied.characterSheet.counters.find(row=>row.id===shared.id).current,2);
 assert.equal(applied.resourceReceipt.castingOrigin.source.classKey,classKey);

 const agreement={note:'Согласованное исключение вымышленного героя'};
 const confirmedRequest=()=>source(missiles,classKey,{sourceKey:badSourceKey,agreement});
 const request=confirmedRequest(),before=view.read();
 sqliteFailure(db,true);
 try {
  assert.equal((await call('class-advancement/multiclass-spell-source',request)).status,500);
  assert.deepEqual(view.read(),before);
 } finally {sqliteFailure(db,false);}
 const saved=await readJSON(await call('class-advancement/multiclass-spell-source',request));
 assert.equal(saved.multiclassProfile.spellAgreements[0].applies,true);
 assert.deepEqual(saved.multiclassProfile.spellAgreements[0].scope.codes,['class-list-unconfirmed']);
 assert.equal((await quote(badSourceKey)).sourceWarningAccepted,true);
 const replay=await readJSON(await call('class-advancement/multiclass-spell-source',request));
 assert.equal(replay.replayed,true);
 assert.deepEqual(replay.multiclassSpellSource,saved.multiclassSpellSource);
 const file=view.exportActive('with-multiclass');
 assert.equal(file.schemaVersion,15);
 assert.equal(db.prepare('SELECT version FROM class_advancement_schema WHERE id=1').get().version,29);
 const tampered=structuredClone(file);
 tampered.spellAgreements[0].agreement.scope.state='known';
 assert.throws(()=>parseMulticlassTransfer(tampered),/Invalid spell agreement conditions/);
 assert.throws(()=>parseMulticlassTransfer({...file,schemaVersion:12}),/Prepared class-list agreements require draft v15/);
 const restored=view.importActive(mutation(view,{destination:'new-campaign',file}));
 assert.deepEqual(restored.multiclassProfile.spellAgreements,saved.multiclassProfile.spellAgreements);
 await store.backup(backupFile);
 const reopened=openStore(backupFile,{classAdvancement:true,multiclassRead:true});
 try {
  assert.deepEqual(reopened.forUser(player,windowName).read().multiclassProfile.spellAgreements,saved.multiclassProfile.spellAgreements);
 } finally {reopened.close();}
});

test('a known class-list warning survives a manual cast plan with an incomplete second class',t=>{
 const {store,view,context}=configure(t,{legacy:false});
 const {characterId}=context,classKey='profile-artificer';
 const catalogId='srd51:2014:spell:magic-missile';
 store.catalog.installBundled({version:store.catalog.previewBundled().version});
 view.saveCharacterSheet(mutation(view,{characterId,sheet:{...sheet,level:9}}));
 view.confirmMulticlass(mutation(view,{version:1,characterId,firstClassId:null,classes:[
  {classId:'artificer',level:3},{classId:'wizard',level:null},
 ]}));
 const recorded=view.saveMulticlassSpellSource(mutation(view,{version:1,characterId,classKey,
  catalogId,sourceKey:null,state:'prepared',agreement:{note:'Сверено на вымышленном герое'}}));
 const sourceKey=recorded.multiclassSpellSource.sourceKey;
 assert.ok(recorded.multiclassProfile.spellWarnings.some(row=>row.sourceKey===sourceKey&&row.codes.includes('class-list-unconfirmed')));
 const quote=view.multiclassCastPlan({characterId,expectedRevision:recorded.revision,catalogId,sourceKey});
 assert.equal(quote.plan.mode,'manual');
 assert.deepEqual(quote.sourceWarnings,['class-list-unconfirmed']);
 assert.equal(quote.sourceWarningAccepted,true);
 assert.equal(quote.source,null);
 assert.equal(view.read().revision,recorded.revision);
});

test('Wizard 6 to 7 reconciles a bound fourth-circle counter without losing spent uses',t=>{
 const {view,db,hero}=preparedMulticlass(t);
 const savedCounter={id:'shared-fourth',name:'Обычные 4',current:1,max:2};
 const earlier=view.read();
 view.saveCharacterSheet(mutation(view,{characterId:hero,sheet:{...earlier.characterSheet,
  counters:[savedCounter,...earlier.characterSheet.counters]}}));
 const bind=(extra={})=>mutation(view,{version:1,characterId:hero,pool:'shared',circle:4,counterId:savedCounter.id,...extra});
 assert.throws(()=>view.bindMulticlassSlot(bind({preserveSpent:true})),{status:409});
 const initial=view.bindMulticlassSlot(bind());
 assert.equal(initial.multiclassProfile.slotWarnings,undefined);
 const raised=view.raiseMulticlass(raiseRequest(view,{classKey:'wizard-class',choice:{kind:'manual'}}));
 const before=view.read(),command=bind({preserveSpent:true});
 assert.equal(raised.multiclassRaise.classLevel,7);
 assert.deepEqual(raised.characterSheet.counters.find(row=>row.id===savedCounter.id),savedCounter);
 assert.deepEqual(raised.multiclassProfile.slotWarnings,[
  {pool:'shared',circle:4,counterId:savedCounter.id,code:'slot-balance-requires-review'},
 ]);
 assert.throws(()=>view.bindMulticlassSlot({...command,circle:5}),{status:409});
 assert.throws(()=>view.bindMulticlassSlot({...command,counterId:null}),{status:422});
 sqliteFailure(db,true);
 assert.throws(()=>view.bindMulticlassSlot(command),/synthetic composition failure/);
 assert.deepEqual(view.read(),before);
 sqliteFailure(db,false);
 const updated=view.bindMulticlassSlot(command);
 assert.deepEqual(updated.multiclassSlotBinding.balance,{before:{current:1,maximum:2},after:{current:2,maximum:3}});
 assert.deepEqual(updated.characterSheet.counters,[{...savedCounter,current:2,max:3},...earlier.characterSheet.counters]);
 assert.equal(updated.multiclassProfile.slotWarnings,undefined);
 assert.deepEqual(updated.state,before.state);
 const replay=view.bindMulticlassSlot(command);
 assert.equal(replay.replayed,true);
 assert.deepEqual(replay.multiclassSlotBinding,updated.multiclassSlotBinding);
 const transfer=view.exportActive('with-multiclass');
 assert.deepEqual(transfer.game.characterSheet.counters,updated.characterSheet.counters);
});

test('a recorded class feature cannot become a slot counter by relabelling it',t=>{
 const {view,context}=configure(t,{legacy:false,withSubclass:true});
 view.bindClassResources(mutation(view,{characterId:context.characterId,
  classId:'fighter',bindings:[],create:['class-fighter-second-wind']}));
 view.linkMulticlass(mutation(view,{version:1,characterId:context.characterId,classId:'fighter',confirmed:true}));
 const before=view.read(),counterId=before.advancement.resources[0].counterId;
 assert.throws(()=>view.bindMulticlassSlot(mutation(view,{version:1,characterId:context.characterId,
  pool:'shared',circle:1,counterId})),{status:409});
 assert.deepEqual(view.read(),before);
});

test('class spell changes preserve independent sources, book cards and the reviewed own circle',async t=>{
 const {store,view,db,hero,after,backupFile}=preparedMulticlass(t);
 const offline=view.multiclassPlan({characterId:hero,expectedRevision:view.read().revision,selection:{kind:'raise',classKey:'wizard-class'}});
 assert.equal(offline.plan.spellChoices.bookChoice.maximumCircle,4);
 assert.ok(offline.plan.spellChoices.bookOptions.missing>0);
 assert.deepEqual(offline.plan.spellChoices.bookOptions.options,[]);
 store.catalog.installBundled({version:store.catalog.previewBundled().version});
 const shield='srd51:2014:spell:shield', banishment='srd51:2014:spell:banishment';
 const token=randomUUID().replaceAll('-','').repeat(2);
 const authenticate=value=>value===token?player:null, publicOrigin='https://multiclass-spell.invalid';
 const app=createApp(store,{publicOrigin,individualWrites:true,classAdvancement:true,
  sessions:{authenticate,check:authenticate,login(){},logout(){}}});
 await new Promise((resolve,reject)=>{
  app.once('error',reject); app.listen(0,'127.0.0.1',resolve);
 });
 after.push(async()=>{
  app.closeAllConnections();
  await new Promise(resolve=>app.close(resolve));
 });
 const call=(input,authenticated=true)=>fetch('http://127.0.0.1:'+app.address().port+'/api/class-advancement/multiclass-spell-source',
  {method:'POST',body:JSON.stringify(input),headers:{Origin:publicOrigin,'Content-Type':'application/json',
   'X-Skaz-View':windowName,'X-Skaz-Client':'local-v1','X-Skaz-Identity':player,
   ...(authenticated?{Cookie:'__Host-skaz-session='+token}:{})}});
 const source=(fields={})=>mutation(view,{version:1,characterId:hero,catalogId:shield,classKey:'wizard-class',
  sourceKey:null,state:'prepared',...fields});
 const prepare=source();
 assert.equal((await call(prepare,false)).status,401);
 const before=view.read();
 sqliteFailure(db,true);
 assert.equal((await call(prepare)).status,500);
 assert.deepEqual(view.read(),before);
 assert.equal(db.prepare('SELECT 1 FROM spell_changes WHERE mutation_id=?').get(prepare.mutationId),undefined);
 sqliteFailure(db,false);

 const prepared=await call(prepare);
 assert.equal(prepared.status,200,await prepared.clone().text());
 const saved=await prepared.json(),wizardKey=saved.multiclassSpellSource.sourceKey;
 assert.equal(saved.spellbook[0].catalogId,shield);
 assert.equal(saved.multiclassProfile.spellPreparation.find(row=>row.classKey==='wizard-class').ordinaryPrepared,1);
 assert.equal((await (await call(prepare)).json()).replayed,true);
 assert.equal((await call(source({classKey:'artificer-class',sourceKey:wizardKey}))).status,409);
 const art=await (await call(source({classKey:'artificer-class',state:'always-prepared'}))).json();
 const artKey=art.multiclassSpellSource.sourceKey;
 assert.equal(art.multiclassProfile.spellPreparation.find(row=>row.classKey==='artificer-class').alwaysPrepared,1);
 assert.equal(art.multiclassProfile.spellPreparation.find(row=>row.classKey==='artificer-class').ordinaryPrepared,0);
 const moved=await (await call(source({sourceKey:wizardKey,state:'book'}))).json();
 assert.equal(moved.spellbook[0].status,'prepared');
 assert.equal(moved.multiclassProfile.spellPreparation.find(row=>row.classKey==='wizard-class').ordinaryPrepared,0);
 assert.deepEqual(moved.multiclassProfile.spellSources.map(row=>[row.classKey,row.state]).sort(),
  [['artificer-class','always-prepared'],['wizard-class','book']]);
 assert.equal(view.multiclassCastPlan({version:1,characterId:hero,expectedRevision:moved.revision,
  catalogId:shield,sourceKey:wizardKey}).plan.mode,'manual');
 assert.equal(view.multiclassCastPlan({version:1,characterId:hero,expectedRevision:moved.revision,
  catalogId:shield,sourceKey:artKey}).plan.mode,'slots');
 assert.throws(()=>view.setSpell(mutation(view,{characterId:hero,catalogId:shield,status:'remove'})),{status:409});
 const otherBook=await (await call(source({classKey:'artificer-class',state:'book'}))).json();
 const manualBookKey=otherBook.multiclassSpellSource.sourceKey;
 assert.deepEqual(otherBook.multiclassProfile.spellWarnings.find(row=>row.sourceKey===manualBookKey).codes,
  ['book-requires-manual-review']);
 const wizardPlan=view.multiclassPlan({characterId:hero,expectedRevision:otherBook.revision,selection:{kind:'raise',classKey:'wizard-class'}});
 assert.equal(wizardPlan.plan.spellChoices.bookChoice.count,2);
 assert.equal(wizardPlan.plan.spellChoices.bookChoice.maximumCircle,4);
 const options=wizardPlan.plan.spellChoices.bookOptions.options;
 assert.ok(options.some(row=>row.catalogId===banishment&&row.level===4));
 assert.ok(options.every(row=>row.level<=4));
 assert.ok(!options.some(row=>row.catalogId===shield));
 assert.equal(wizardPlan.plan.spellChoices.preparation.before.artificer.ordinaryPrepared,0);
 assert.equal(wizardPlan.plan.spellChoices.preparation.before.artificer.alwaysPrepared,1);
 const above=await call(source({catalogId:banishment}));
 assert.equal(above.status,200,await above.clone().text());
 const raisedCircle=await above.json();
 assert.deepEqual(raisedCircle.multiclassProfile.spellWarnings.find(row=>row.catalogId===banishment).codes,
  ['above-own-class-circle']);
 assert.equal(raisedCircle.characterSheet.level,9);
 assert.deepEqual(raisedCircle.state,before.state);
 const book=view.exportActive('with-multiclass');
 const restored=view.importActive(mutation(view,{destination:'new-campaign',file:book}));
 assert.deepEqual(restored.multiclassProfile.spellSources,raisedCircle.multiclassProfile.spellSources);
 assert.deepEqual(restored.multiclassProfile.spellPreparation,raisedCircle.multiclassProfile.spellPreparation);
 assert.deepEqual(view.exportActive('with-multiclass').classGraph,book.classGraph);

 const banishmentKey=raisedCircle.multiclassSpellSource.sourceKey;
 const approve=source({catalogId:banishment,characterId:restored.context.characterId,sourceKey:banishmentKey,
  agreement:{note:'Отдельное согласование мастера'}});
 const beforeAgree=view.read(),previousMarker=marker(db).version;
 sqliteFailure(db,true);
 assert.equal((await call(approve)).status,500);
 assert.deepEqual(view.read(),beforeAgree);
 assert.equal(marker(db).version,previousMarker);
 sqliteFailure(db,false);
 const approved=await (await call(approve)).json();
 const choice=approved.multiclassProfile.spellAgreements[0];
 assert.equal(choice.applies,true);
 assert.equal(choice.note,'Отдельное согласование мастера');
 assert.deepEqual(choice.scope.codes,['above-own-class-circle']);
 assert.equal(marker(db).version,22);

 const changed=view.raiseMulticlass(raiseRequest(view,{classKey:'wizard-class',choice:{kind:'manual'}}));
 assert.equal(changed.characterSheet.level,10);
 assert.deepEqual(changed.multiclassProfile.spellAgreements,[{...choice,applies:false}]);
 assert.ok(!changed.multiclassProfile.spellWarnings.some(row=>row.catalogId===banishment));
 const replay=await (await call(approve)).json();
 assert.equal(replay.replayed,true);
 assert.deepEqual(replay.multiclassSpellSource.agreement,approve.agreement);
 assert.deepEqual(replay.multiclassProfile.spellAgreements,[{...choice,applies:false}]);
 const portable=view.exportActive('with-multiclass');
 assert.equal(portable.schemaVersion,8);
 assert.equal(portable.classSchemaVersion,5);
 const orphan=structuredClone(portable);
 orphan.spellAgreements[0].sourceKey='missing-source';
 assert.throws(()=>parseMulticlassTransfer(orphan),{status:422});
 const differentClass=structuredClone(portable);
 differentClass.spellAgreements[0].agreement.scope.classKey='artificer-class';
 assert.throws(()=>parseMulticlassTransfer(differentClass),{status:422});
 const reopenedGame=view.importActive(mutation(view,{destination:'new-campaign',file:portable}));
 assert.deepEqual(reopenedGame.multiclassProfile.spellAgreements,[{...choice,applies:false}]);
 assert.deepEqual(view.exportActive('with-multiclass').spellAgreements,portable.spellAgreements);
 await store.backup(backupFile);
 assert.throws(()=>openStore(backupFile,{classAdvancement:true}),{status:409});
 const safe=openStore(backupFile,{classAdvancement:true,multiclassRead:true});
 try {
  assert.deepEqual(safe.forUser(player,windowName).read().multiclassProfile.spellAgreements,[{...choice,applies:false}]);
 }finally{safe.close();}

 const unlink=source({catalogId:banishment,characterId:reopenedGame.context.characterId,sourceKey:banishmentKey,state:null});
 const cleared=await (await call(unlink)).json();
 assert.equal(cleared.multiclassProfile.spellAgreements,undefined);
 assert.ok(cleared.spellbook.some(row=>row.catalogId===banishment));
 assert.equal(view.exportActive('with-multiclass').schemaVersion,5);

 const missile='srd51:2014:spell:magic-missile';
 const otherOnly=await (await call(source({catalogId:missile,characterId:reopenedGame.context.characterId,
  classKey:'artificer-class',state:'always-prepared'}))).json();
 const viewPlan=view.multiclassPlan({characterId:otherOnly.context.characterId,expectedRevision:otherOnly.revision,
  selection:{kind:'raise',classKey:'wizard-class'}}).plan;
 assert.equal(viewPlan.spellChoices.bookOptions.options.find(row=>row.catalogId===missile).alreadyInCabinet,true);
 const partial=view.exportActive('with-multiclass');
 partial.game.spellbook=partial.game.spellbook.filter(row=>row.catalogId!==shield);
 const partialGame=view.importActive(mutation(view,{destination:'new-campaign',file:partial}));
 const incomplete=view.multiclassPlan({characterId:partialGame.context.characterId,expectedRevision:partialGame.revision,
  selection:{kind:'raise',classKey:'wizard-class'}}).plan;
 assert.equal(incomplete.spellChoices.preparation.before.artificer.ordinaryPrepared,null);
 assert.equal(incomplete.spellChoices.preparation.before.artificer.overLimit,null);
 assert.equal(incomplete.spellChoices.preparation.before.wizard.ordinaryPrepared,0);
 assert.equal(incomplete.spellChoices.bookChoice.count,2);
 assert.ok(incomplete.spellChoices.bookOptions.options.some(row=>row.catalogId===banishment));
});


test('Wizard book preparation updates the earned source atomically and never guesses a second class',t=>{
 const {store,view,db,hero}=preparedMulticlass(t);
 store.catalog.installBundled({version:store.catalog.previewBundled().version});
 const catalogId='srd51:2014:spell:banishment',other='srd51:2014:spell:dimension-door';
 const level=raiseRequest(view,{classKey:'wizard-class',choice:{kind:'manual'},bookSelections:[other,catalogId]});
 view.raiseMulticlass(level);
 const wizardBookSource='level-book-'+level.mutationId;
 const before=view.read(),history=readMulticlassGraph(db,hero).eventReviews;
 const prepared=mutation(view,{characterId:hero,catalogId,status:'prepared',wizardBookSource});
 assert.equal(before.multiclassProfile.wizardBookMarks.length,2);
 assert.throws(()=>view.setSpell({...prepared,wizardBookSource:'not-earned'}),{status:409});
 assert.throws(()=>view.setSpell({...prepared,status:'remove'}),{status:422});
 assert.throws(()=>view.setSpell({...prepared,expectedRevision:before.revision-1}),{status:409});
 sqliteFailure(db,true);
 assert.throws(()=>view.setSpell(prepared),/synthetic composition failure/);
 sqliteFailure(db,false);
 assert.deepEqual(view.read(),before);
 view.setSpell(prepared);
 const saved=view.read();
 assert.equal(saved.revision,before.revision+1);
 assert.equal(saved.spellbook.find(row=>row.catalogId===catalogId).status,'prepared');
 const count=()=>view.read().multiclassProfile.spellPreparation.find(row=>row.classKey==='wizard-class').ordinaryPrepared;
 assert.equal(count(),1);
 assert.deepEqual(saved.characterSheet.counters,before.characterSheet.counters);
 assert.deepEqual(saved.state,before.state);
 view.setSpell(prepared);
 assert.deepEqual(view.read(),saved);
 const file=view.exportActive('with-multiclass');
 assert.equal(file.classGraph.spells.find(row=>row.catalogId===catalogId).state,'prepared');
 const manual={...prepared};
 delete manual.wizardBookSource;
 assert.throws(()=>view.setSpell(manual),{status:409});
 view.setSpell(mutation(view,{characterId:hero,catalogId,status:'known',wizardBookSource}));
 assert.equal(count(),0);
 view.setSpell(mutation(view,{characterId:hero,catalogId,status:'prepared'}));
 assert.equal(count(),0,'manual-only mark stays independent');
 view.saveMulticlassSpellSource(mutation(view,{version:1,characterId:hero,catalogId,
  classKey:'artificer-class',sourceKey:null,state:'prepared'}));
 assert.deepEqual(view.read().multiclassProfile.wizardBookMarks.map(row=>row.catalogId),[other]);
 assert.throws(()=>view.setSpell(mutation(view,{characterId:hero,catalogId,status:'prepared',wizardBookSource})),{status:409});
 assert.deepEqual(readMulticlassGraph(db,hero).eventReviews,history);
 view.importActive(mutation(view,{destination:'new-campaign',file}));
 assert.equal(count(),1);
 assert.equal(view.read().spellbook.find(row=>row.catalogId===catalogId).status,'prepared');
});

test('protected Wizard learning is atomic, keeps other classes and transfers its exact book review',async t=>{
 const {store,view,db,hero,after,backupFile}=preparedMulticlass(t);
 store.catalog.installBundled({version:store.catalog.previewBundled().version});
 const banishment='srd51:2014:spell:banishment',door='srd51:2014:spell:dimension-door',wall='srd51:2014:spell:wall-of-force';
 const art=view.saveMulticlassSpellSource(mutation(view,{version:1,characterId:hero,catalogId:banishment,
  classKey:'artificer-class',sourceKey:null,state:'always-prepared',agreement:{note:'Согласованный пример для теста'}}));
 assert.equal(art.multiclassProfile.spellAgreements[0].applies,true);
 const token=randomUUID().replaceAll('-','').repeat(2);
 const authenticate=value=>value===token?player:null, publicOrigin='https://multiclass-book.invalid';
 const app=createApp(store,{publicOrigin,individualWrites:true,classAdvancement:true,
  sessions:{authenticate,check:authenticate,login(){},logout(){}}});
 await new Promise((resolve,reject)=>{
  app.once('error',reject); app.listen(0,'127.0.0.1',resolve);
 });
 after.push(async()=>{
  app.closeAllConnections();
  await new Promise(resolve=>app.close(resolve));
 });
 const send=(path,body,authenticated=true)=>fetch('http://127.0.0.1:'+app.address().port+path,
  {method:body?'POST':'GET',...(body?{body:JSON.stringify(body)}:{}),
   headers:{Origin:publicOrigin,'Content-Type':'application/json','X-Skaz-View':windowName,
    'X-Skaz-Identity':player,'X-Skaz-Client':'local-v1',...(authenticated?{Cookie:'__Host-skaz-session='+token}:{})}});
 const call=(body,authenticated)=>send('/api/class-advancement/multiclass-raise',body,authenticated);
 const ritualId='srd51:2014:spell:detect-magic';
 const ritualSource=(state,sourceKey=null)=>view.saveMulticlassSpellSource(mutation(view,{version:1,characterId:hero,
  classKey:'artificer-class',catalogId:ritualId,sourceKey,state})).multiclassSpellSource.sourceKey;
 const ritualKey=ritualSource('known');
 const ritual=()=>view.multiclassCastPlan({version:1,characterId:hero,expectedRevision:view.read().revision,
  catalogId:ritualId,sourceKey:ritualKey,ritual:true}).plan;
 assert.equal(ritual().mode,'manual');
 ritualSource('prepared',ritualKey);
 assert.deepEqual(ritual().ritual,{extraMinutes:10,cost:{kind:'ritual',level:1}});

 const before=view.read(),command=raiseRequest(view,{classKey:'wizard-class',choice:{kind:'manual'},bookSelections:[door,banishment]});
 assert.equal((await call(command,false)).status,401);
 assert.equal((await call({...command,expectedRevision:before.revision-1})).status,409);
 assert.equal((await call({...command,classKey:'artificer-class'})).status,409);
 assert.equal((await call({...command,bookSelections:[door,door]})).status,422);
 assert.equal((await call({...command,bookSelections:['missing-2014-spell']})).status,404);
 assert.deepEqual(view.read(),before);
 const oldMarker=marker(db).version;
 sqliteFailure(db,true);
 assert.equal((await call(command)).status,500);
 assert.deepEqual(view.read(),before);
 assert.equal(readMulticlassGraph(db,hero).events.length,0);
 assert.equal(marker(db).version,oldMarker);
 assert.equal(db.prepare('SELECT 1 FROM spell_changes WHERE mutation_id=?').get(command.mutationId),undefined);
 sqliteFailure(db,false);

 const response=await call(command);
 assert.equal(response.status,200,await response.clone().text());
 const saved=await response.json(), sourceKey='level-book-'+command.mutationId;
 const mark=mutation(view,{characterId:hero,catalogId:door,status:'prepared',wizardBookSource:sourceKey});
 assert.equal((await send('/api/spellbook',mark,false)).status,401);
 assert.equal((await send('/api/spellbook',{...mark,catalogId:banishment})).status,409);
 assert.equal(view.read().revision,saved.revision);
 assert.equal(saved.multiclassRaise.classLevel,7);
 assert.deepEqual(saved.multiclassRaise.review.book,{maximumCircle:4,warnings:[],
  choices:[banishment,door].map(catalogId=>({catalogId,sourceKey,warnings:[]}))});
 assert.deepEqual(saved.state,{...before.state,maxHp:44});
 assert.deepEqual(saved.characterSheet.counters,before.characterSheet.counters);
 assert.equal(saved.spellbook.find(row=>row.catalogId===banishment).status,before.spellbook.find(row=>row.catalogId===banishment).status);
 const sources=readMulticlassGraph(db,hero).spells;
 assert.equal(sources.filter(row=>row.catalogId===banishment).length,2);
 assert.ok(sources.some(row=>row.catalogId===door&&row.sourceKey===sourceKey&&row.state==='book'));
 assert.equal(sources.find(row=>row.classKey==='artificer-class'&&row.catalogId===banishment).state,'always-prepared');
 assert.equal(marker(db).version,23);
 assert.equal(db.prepare('SELECT count(*) n FROM spell_changes WHERE mutation_id=?').get(command.mutationId).n,1);
 const repeated=await call({...command,bookSelections:[banishment,door]});
 assert.equal(repeated.status,200);
 assert.equal((await repeated.json()).replayed,true);
 assert.equal((await call({...command,bookSelections:[door]})).status,409);
 assert.equal(view.read().revision,saved.revision);

 const forecast=view.multiclassPlan({characterId:hero,expectedRevision:saved.revision,selection:{kind:'raise',classKey:'wizard-class'}}).plan;
 assert.equal(forecast.spellcasting.before.classCircles.wizard,4);
 assert.deepEqual(forecast.spellcasting.before.shared.slots.slice(0,5),[4,3,3,3,1]);
 assert.ok(!forecast.spellChoices.bookOptions.options.some(row=>row.catalogId===door));
 const cast=()=>view.multiclassCastPlan({version:1,characterId:hero,expectedRevision:view.read().revision,
  catalogId:door,sourceKey}).plan;
 assert.equal(cast().mode,'manual');
 const respec=fields=>mutation(view,{version:1,characterId:hero,catalogId:door,classKey:'wizard-class',sourceKey,...fields});
 assert.throws(()=>view.saveMulticlassSpellSource(respec({state:null})),{status:409});
 view.saveMulticlassSpellSource(respec({state:'prepared'}));
 assert.equal(readMulticlassGraph(db,hero).spells.find(row=>row.catalogId===door).state,'prepared');
 assert.equal(cast().mode,'slots');

 const special=raiseRequest(view,{classKey:'wizard-class',choice:{kind:'manual',agreedWithGm:true},bookSelections:[wall]});
 const allowed=await (await call(special)).json();
 assert.equal(allowed.multiclassRaise.classLevel,8);
 assert.equal(allowed.multiclassRaise.review.agreedWithGm,true);
 assert.deepEqual(allowed.multiclassRaise.review.book.warnings,['book-choice-count']);
 assert.deepEqual(allowed.multiclassRaise.review.book.choices[0].warnings,['above-own-class-circle']);
 const downloaded=await send('/api/export/game-multiclass');
 assert.equal(downloaded.status,200,await downloaded.clone().text());
 const file=await downloaded.json();
 assert.equal(file.schemaVersion,9);
 assert.equal(file.classSchemaVersion,5);
 assert.equal(file.spellAgreements.length,1);
 const tampered=structuredClone(file);
 tampered.classGraph.eventReviews[0].review.book.choices[0].sourceKey='missing';
 assert.throws(()=>parseMulticlassTransfer(tampered),{status:422});
 const downgraded={...file,schemaVersion:8};
 assert.throws(()=>parseMulticlassTransfer(downgraded),{status:422});
 const missing=structuredClone(file);
 missing.game.spellbook=missing.game.spellbook.filter(row=>row.catalogId!==door);
 assert.throws(()=>parseMulticlassTransfer(missing),{status:422});
 const incoherent=structuredClone(file);
 incoherent.game.characterSheet.level=30;
 assert.throws(()=>parseMulticlassTransfer(incoherent),/character sheet level/);
 const erasedWarning=structuredClone(file);
 erasedWarning.classGraph.eventReviews.find(row=>row.eventKey===special.mutationId).review.book.choices[0].warnings=[];
 assert.throws(()=>parseMulticlassTransfer(erasedWarning),/warnings do not match/);
 const withoutAgreements={...file};
 delete withoutAgreements.spellAgreements;
 assert.equal(parseMulticlassTransfer(withoutAgreements).graph.spellAgreements,undefined);
 const day={mutationId:'older-arcane-recovery',classKey:'wizard-class',day:2,ordinal:1,classLevel:7,
  slots:[{counterId:'retired-counter',circle:2,before:0,after:1,maximum:3}],agreedWithGm:false,warnings:[]};
 const comprehensive=multiclassTransferPackage(file.game,{...file.classGraph,spellAgreements:file.spellAgreements,arcaneRecoveries:[day]});
 assert.equal(comprehensive.schemaVersion,10);
 assert.deepEqual(comprehensive.classGraph,file.classGraph);
 assert.deepEqual(comprehensive.spellAgreements,file.spellAgreements);
 assert.deepEqual(parseMulticlassTransfer(comprehensive).graph.arcaneRecoveries,[day]);
 const badImport=await send('/api/import/game-multiclass',mutation(view,{destination:'new-campaign',file:missing}));
 assert.equal(badImport.status,422);
 assert.equal(view.read().revision,allowed.revision);
 const uploaded=await send('/api/import/game-multiclass',mutation(view,{destination:'new-campaign',file}));
 assert.equal(uploaded.status,200,await uploaded.clone().text());
 const restored=await uploaded.json();
 assert.deepEqual(restored.multiclassProfile.spellSources,allowed.multiclassProfile.spellSources);
 assert.deepEqual(view.exportActive('with-multiclass').classGraph,file.classGraph);
 await store.backup(backupFile);
 assert.throws(()=>openStore(backupFile,{classAdvancement:true}),{status:409});
 const safe=openStore(backupFile,{classAdvancement:true,multiclassRead:true});
 try {
  assert.deepEqual(safe.forUser(player,windowName).exportActive('with-multiclass').classGraph,file.classGraph);
 }finally{safe.close();}
});

function legacyWarlock(t,pact,level,{replaceBook=false,knownRitual=null}={}){
 const fixture=configure(t,{legacy:false});
 const {store,view,context}=fixture,characterId=context.characterId;
 store.catalog.installBundled({version:store.catalog.previewBundled().version});
 view.saveCharacterSheet(mutation(view,{characterId,sheet:{...sheet,className:'warlock',level:1}}));
 view.saveCharacterStats(mutation(view,{characterId,stats:{...templateStats,
  abilities:{...templateStats.abilities,int:14,cha:16,con:12}}}));
 const selections={
  2:{'warlock:2:invocations':['armor-of-shadows','eldritch-sight']},
  3:{'warlock:3:pact-boon':{id:pact,cantrips:pact==='tome'?pactCantripOptions().slice(0,3).map(row=>row.spellId):[]},
    ...(pact==='tome'?{'warlock:3:replace-invocation':{remove:'armor-of-shadows',
     add:{id:'book-of-ancient-secrets',rituals:initialRitualOptions().slice(0,2).map(row=>row.id)}}}:{})},
  4:{'warlock:4:cantrips':['srd51:2014:spell:eldritch-blast'],
    ...(replaceBook?{'warlock:4:replace-invocation':{remove:'book-of-ancient-secrets',add:'armor-of-shadows'}}:{}),
    'warlock:4:ability-score-improvement-or-feat':{increases:{str:0,dex:0,con:0,int:0,wis:0,cha:2}}},
 };
 for(let to=2;to<=level;to++){
  const plan=previewClassLevel({classId:'warlock',fromLevel:to-1,toLevel:to,constitution:12});
  const knownIds=view.read().spellbook.map(row=>row.catalogId);
  const known=to===2&&knownRitual?knownRitual:spellChoiceOptions('warlock',to,'known-spells',{knownIds})[0].spellId;
  view.advanceCharacter(mutation(view,{characterId,classId:'warlock',fromLevel:to-1,hpMethod:'fixed',hpRoll:null,
    choices:{...selections[to],['warlock:'+to+':known-spells']:[known]},reviewedFeatures:plan.requiresFeatureReview}));
 }
 view.linkMulticlass(mutation(view,{version:1,characterId,classId:'warlock',confirmed:true}));
 view.enterMulticlass(entryRequest(view,{classId:'wizard',selections:[]}));
 return fixture;
}


test('a verified legacy known spell can be replaced without affecting another class or resurfacing on import',t=>{
 const {view,context}=legacyWarlock(t,'blade',4);
 const {characterId}=context,classKey='legacy-warlock';
 const initial=view.read(),wizard=initial.multiclassProfile.classes.find(row=>row.classId==='wizard');
 const origin=initial.multiclassProfile.spellSources.find(row=>row.classKey===classKey&&row.legacyLearned?.kind==='known-spells');
 const {catalogId,sourceKey}=origin;
 const wizardSource=view.saveMulticlassSpellSource(mutation(view,{version:1,characterId,catalogId,
  classKey:wizard.key,sourceKey:null,state:'prepared'})).multiclassSpellSource.sourceKey;
 const before=view.read(),plan=view.multiclassPlan({characterId,expectedRevision:before.revision,
  selection:{kind:'raise',classKey}}).plan;
 assert.ok(plan.spellChoices.replacement.fromOptions.some(row=>row.catalogId===catalogId&&row.sourceKey===sourceKey));
 assert.ok(!plan.spellChoices.replacement.fromOptions.some(row=>row.sourceKey===wizardSource));
 const newCatalogId=plan.spellChoices.replacement.options.find(row=>!row.alreadyInCabinet).catalogId;
 const newKnown=plan.spellChoices.learning.find(group=>group.kind==='known-spells').options
  .find(row=>!row.alreadyInCabinet&&row.catalogId!==newCatalogId).catalogId;
 const command=raiseRequest(view,{classKey,choice:{kind:'manual'},spellSelections:{'known-spells':[newKnown]},
  spellReplacement:{catalogId,sourceKey,newCatalogId}});
 const saved=view.raiseMulticlass(command);
 const replacement=saved.multiclassRaise.review.classLearning.find(row=>row.kind==='replace-known-spell');
 assert.deepEqual(replacement.replaces,{catalogId,sourceKey});
 assert.equal(replacement.choices[0].catalogId,newCatalogId);
 assert.ok(!saved.multiclassProfile.spellSources.some(row=>row.classKey===classKey&&row.catalogId===catalogId));
 assert.ok(saved.multiclassProfile.spellSources.some(row=>row.sourceKey===wizardSource&&row.classKey===wizard.key));
 assert.ok(saved.spellbook.some(row=>row.catalogId===catalogId));
 assert.equal(view.raiseMulticlass(command).replayed,true);
 assert.equal(view.read().revision,saved.revision);

 const savedFile=view.exportActive('with-multiclass');
 assert.equal(savedFile.schemaVersion,11);
 assert.equal(savedFile.classSchemaVersion,7);
 for(const [wrongId,replacementKey] of [
  ['srd51:2014:spell:eldritch-blast',sourceKey],
  ['srd51:2014:spell:eldritch-blast','source-'+randomUUID()],
  [newKnown,sourceKey],
 ]){
  const altered=structuredClone(savedFile);
  const review=altered.classGraph.eventReviews.find(row=>row.eventKey===command.mutationId).review;
  review.classLearning.find(row=>row.kind==='replace-known-spell').replaces={catalogId:wrongId,sourceKey:replacementKey};
  assert.throws(()=>parseMulticlassTransfer(altered),{status:422});
 }
 const restored=view.importActive(mutation(view,{destination:'new-campaign',file:savedFile}));
 assert.deepEqual(restored.multiclassProfile.spellSources,saved.multiclassProfile.spellSources);
 const forecast=view.multiclassPlan({characterId:restored.context.characterId,expectedRevision:restored.revision,
  selection:{kind:'raise',classKey}}).plan;
 assert.ok(!forecast.spellChoices.replacement.fromOptions.some(row=>row.catalogId===catalogId));
});

test('a linked Pact of the Chain grants only its own verified familiar ritual source',async t=>{
 const {store,view,context,after}=legacyWarlock(t,'chain',3);
 const characterId=context.characterId,catalogId=FIND_FAMILIAR_ID;
 const grant=view.read().multiclassProfile.ritualGrants[0];
 assert.deepEqual(grant,{catalogId,sourceKey:'legacy-pact-of-the-chain',classKey:'legacy-warlock',grant:'pact-of-the-chain'});
 const wizard=view.read().multiclassProfile.classes.find(row=>row.classId==='wizard');
 const source=(classKey,state)=>view.saveMulticlassSpellSource(mutation(view,{version:1,characterId,catalogId,classKey,
  sourceKey:null,state})).multiclassSpellSource.sourceKey;
 const wizardSource=source(wizard.key,'book'),unprovenWarlockSource=source(grant.classKey,'known');

 const token=randomUUID().replaceAll('-','').repeat(2);
 const authenticate=value=>value===token?player:null,publicOrigin='https://multiclass-chain.invalid';
 const app=createApp(store,{publicOrigin,individualWrites:true,classAdvancement:true,
  sessions:{authenticate,check:authenticate,login(){},logout(){}}});
 await new Promise((resolve,reject)=>{
  app.once('error',reject); app.listen(0,'127.0.0.1',resolve);
 });
 after.push(async()=>{
  app.closeAllConnections();
  await new Promise(resolve=>app.close(resolve));
 });
 const call=(path,body,authenticateRequest=true)=>fetch('http://127.0.0.1:'+app.address().port+'/api/resources/'+path,{
  method:body?'POST':'GET',...(body?{body:JSON.stringify(body)}:{}),
  headers:{Origin:publicOrigin,'Content-Type':'application/json','X-Skaz-View':windowName,'X-Skaz-Identity':player,
   'X-Skaz-Client':'local-v1',...(authenticateRequest?{Cookie:'__Host-skaz-session='+token}:{})},
 });
 const before=view.read(),planPath=(sourceKey,ritual=true)=>'multiclass-cast?'+new URLSearchParams({
  version:'1',characterId,expectedRevision:String(before.revision),catalogId,sourceKey,...(ritual?{mode:'ritual'}:{}),
 });
 assert.equal((await call(planPath(grant.sourceKey),undefined,false)).status,401);
 const quotation=await call(planPath(grant.sourceKey));
 assert.equal(quotation.status,200,await quotation.clone().text());
 const {plan,source:proof}=await quotation.json();
 assert.equal(plan.mode,'ritual');
 assert.equal(proof.ability,'cha');
 assert.equal(proof.grant,'pact-of-the-chain');
 assert.deepEqual(plan.ritual,{extraMinutes:10,cost:{kind:'ritual',level:1}});
 assert.equal((await (await call(planPath(unprovenWarlockSource))).json()).plan.mode,'manual');
 assert.equal((await (await call(planPath(grant.sourceKey,false))).json()).plan.mode,'manual');
 const wizardPlan=await (await call(planPath(wizardSource))).json();
 assert.equal(wizardPlan.plan.mode,'ritual');
 assert.equal(wizardPlan.source.ability,'int');
 assert.equal(wizardPlan.source.grant,undefined);

 const prepared=Casting.prepare(before,catalogId,plan.ritual.cost);
 const command=mutation(view,{context:before.context,resource:{kind:'cast',operation:'cast',command:prepared,
  classSource:grant.sourceKey},delta:1,before:prepared.before,maximum:prepared.maximum});
 assert.equal((await call('change',{...command,resource:{...command.resource,classSource:unprovenWarlockSource}})).status,409);
 const completed=await call('change',command);
 assert.equal(completed.status,200,await completed.clone().text());
 const saved=await completed.json();
 assert.deepEqual(saved.resourceReceipt.castingOrigin,{source:proof,pool:null,circle:1,mode:'ritual'});
 assert.deepEqual(saved.characterSheet.counters,before.characterSheet.counters);
 assert.deepEqual(saved.state,before.state);
 const replay=await (await call('change',command)).json();
 assert.equal(replay.replayed,true);
 assert.deepEqual(replay.resourceReceipt,saved.resourceReceipt);

 const file=view.exportActive('with-multiclass');
 assert.equal(file.schemaVersion,7);
 assert.ok(!file.classGraph.spells.some(row=>row.sourceKey===grant.sourceKey));
 const transferred=view.importActive(mutation(view,{destination:'new-campaign',file}));
 assert.deepEqual(transferred.multiclassProfile.ritualGrants,[grant]);
 const conflict=structuredClone(file);
 conflict.classGraph.spells.find(row=>row.sourceKey===wizardSource).sourceKey=grant.sourceKey;
 const mixed=view.importActive(mutation(view,{destination:'new-campaign',file:conflict}));
 assert.deepEqual(mixed.multiclassProfile.ritualGrants,[grant]);
 const fromMixed=await call('multiclass-cast?'+new URLSearchParams({version:'1',
  characterId:mixed.context.characterId,expectedRevision:String(mixed.revision),catalogId,
  sourceKey:grant.sourceKey,mode:'ritual'}));
 assert.equal(fromMixed.status,200,await fromMixed.clone().text());
 assert.deepEqual((await fromMixed.json()).source,proof);
 assert.ok(view.exportActive('with-multiclass').classGraph.spells.some(row=>
  row.sourceKey===grant.sourceKey&&row.classKey===wizard.key));
});

test('a linked Pact of the Tome casts its verified book rituals without learning them or spending slots',async t=>{
 const knownRitual='srd51:2014:spell:illusory-script';
 const {store,view,context,after,db}=legacyWarlock(t,'tome',3,{knownRitual});
 const {characterId}=context;
 const knownSource=view.saveMulticlassSpellSource(mutation(view,{version:1,characterId,catalogId:knownRitual,
  classKey:'legacy-warlock',sourceKey:null,state:'known'})).multiclassSpellSource.sourceKey;
 const before=view.read(),grants=before.multiclassProfile.ritualGrants;
 assert.deepEqual(grants.map(row=>row.catalogId),initialRitualOptions().slice(0,2).map(row=>row.id));
 const {catalogId,sourceKey}=grants[0];
 assert.deepEqual(grants[0],{catalogId,sourceKey:'legacy-book-of-ancient-secrets',
  classKey:'legacy-warlock',grant:'book-of-ancient-secrets',requiresBook:true});
 assert.ok(!before.spellbook.some(row=>row.catalogId===catalogId));

 const token=randomUUID().replaceAll('-','').repeat(2);
 const authenticate=value=>value===token?player:null,publicOrigin='https://multiclass-tome.invalid';
 const app=createApp(store,{publicOrigin,individualWrites:true,classAdvancement:true,
  sessions:{authenticate,check:authenticate,login(){},logout(){}}});
 await new Promise((resolve,reject)=>{
  app.once('error',reject); app.listen(0,'127.0.0.1',resolve);
 });
 after.push(async()=>{
  app.closeAllConnections();
  await new Promise(resolve=>app.close(resolve));
 });
 const call=(path,body,authenticateRequest=true)=>fetch('http://127.0.0.1:'+app.address().port+'/api/resources/'+path,{
  method:body?'POST':'GET',...(body?{body:JSON.stringify(body)}:{}),
  headers:{Origin:publicOrigin,'Content-Type':'application/json','X-Skaz-View':windowName,'X-Skaz-Identity':player,
   'X-Skaz-Client':'local-v1',...(authenticateRequest?{Cookie:'__Host-skaz-session='+token}:{})},
 });
 const planPath=(snapshot=before,extra={})=>'multiclass-cast?'+new URLSearchParams({
  version:'1',characterId:snapshot.context.characterId,expectedRevision:String(snapshot.revision),
  catalogId,sourceKey,...extra,
 });
 const bookSource={mode:'ritual',ritualGrant:'book-of-ancient-secrets'};
 const inHand={...bookSource,bookInHand:'true'};
 assert.equal((await call(planPath(before,inHand),undefined,false)).status,401);
 assert.equal((await call(planPath(before,{...bookSource,bookInHand:'1'}))).status,422);
 assert.equal((await call(planPath(before,{bookInHand:'true'}))).status,422);
 assert.equal((await (await call(planPath())).json()).plan.mode,'manual');
 const known=await (await call(planPath(before,{mode:'ritual',catalogId:knownRitual,sourceKey:knownSource}))).json();
 assert.equal(known.plan.mode,'ritual');
 assert.equal(known.source.ability,'cha');
 assert.equal(known.ritualEntry,undefined);
 for(const extra of [bookSource,{...bookSource,bookInHand:'false'}]){
  const missingBook=await (await call(planPath(before,extra))).json();
  assert.equal(missingBook.plan.notice,'book-in-hand-unconfirmed');
  assert.equal(missingBook.ritualEntry,undefined);
 }
 const anotherRitual=initialRitualOptions()[2].id;
 assert.equal((await (await call(planPath(before,{...inHand,catalogId:anotherRitual}))).json()).plan.mode,'manual');
 const quote=await call(planPath(before,inHand));
 assert.equal(quote.status,200,await quote.clone().text());
 const {plan,source,ritualEntry}=await quote.json();
 assert.equal(plan.mode,'ritual');
 assert.equal(source.ability,'cha');
 assert.equal(source.grant,'book-of-ancient-secrets');
 assert.equal(ritualEntry.id,catalogId);
 assert.deepEqual(plan.ritual,{extraMinutes:10,cost:{kind:'ritual',level:1}});
 assert.throws(()=>Casting.prepare(before,catalogId,{kind:'counter',counterId:'test-counter',level:1},ritualEntry),
  /Нужно сохранённое заклинание/);

 const prepared=Casting.prepare(before,catalogId,plan.ritual.cost,ritualEntry);
 const command=mutation(view,{context:before.context,resource:{kind:'cast',operation:'cast',command:prepared,
  classSource:sourceKey,ritualGrant:bookSource.ritualGrant,bookInHand:true},delta:1,before:prepared.before,maximum:prepared.maximum});
 const noBook=structuredClone(command);
 delete noBook.resource.bookInHand;
 assert.equal((await call('change',noBook)).status,409);
 assert.equal((await call('change',{...command,resource:{...command.resource,bookInHand:false}})).status,409);
 assert.deepEqual(view.read(),before);
 const completed=await call('change',command);
 assert.equal(completed.status,200,await completed.clone().text());
 const saved=await completed.json();
 assert.deepEqual(saved.resourceReceipt.castingOrigin,{source,pool:null,circle:1,mode:'ritual'});
 assert.deepEqual(saved.characterSheet.counters,before.characterSheet.counters);
 assert.deepEqual(saved.spellbook,before.spellbook);
 const replay=await (await call('change',command)).json();
 assert.equal(replay.replayed,true);
 assert.deepEqual(replay.resourceReceipt,saved.resourceReceipt);
 view.undoResource(mutation(view,{characterId,targetMutationId:command.mutationId}));
 assert.deepEqual(view.read().state,{...before.state,concentrationChecks:before.state.concentrationChecks??[]});

 const file=view.exportActive('with-multiclass');
 assert.equal(file.schemaVersion,7);
 const wizard=before.multiclassProfile.classes.find(row=>row.classId==='wizard');
 const collision=structuredClone(file);
 collision.game.catalog.entries.push(ritualEntry);
 collision.game.spellbook.push({catalogId,status:'known'});
 collision.classGraph.spells.push({catalogId,sourceKey,classKey:wizard.key,state:'book'});
 const conflicting=view.importActive(mutation(view,{destination:'new-campaign',file:collision}));
 const wizardQuote=await (await call(planPath(conflicting,{mode:'ritual'}))).json();
 assert.equal(wizardQuote.plan.mode,'ritual');
 assert.equal(wizardQuote.source.ability,'int');
 assert.equal((await (await call(planPath(conflicting,inHand))).json()).source.ability,'cha');
 const restored=view.importActive(mutation(view,{destination:'new-campaign',file}));
 assert.deepEqual(restored.multiclassProfile.ritualGrants,grants);
 assert.equal((await (await call(planPath(restored,inHand))).json()).source.ability,'cha');
 const altered={...ritualEntry,name:{...ritualEntry.name,ru:'Личная версия ритуала'}};
 view.setSpell(mutation(view,{characterId:restored.context.characterId,catalogId,status:'known'}));
 db.prepare('UPDATE character_spells SET entry_json=? WHERE character_id=? AND catalog_id=?')
  .run(JSON.stringify(altered),restored.context.characterId,catalogId);
 const withPersonal=view.read();
 assert.equal((await (await call(planPath(withPersonal,inHand))).json()).plan.notice,'spell-card-unconfirmed');
 assert.ok(withPersonal.spellbook.some(row=>row.entry.name.ru===altered.name.ru));
 view.setSpell(mutation(view,{characterId:restored.context.characterId,catalogId,status:'remove'}));

 const raised=view.raiseMulticlass(raiseRequest(view,{classKey:'legacy-warlock',choice:{kind:'manual'}}));
 assert.equal(raised.advancement.level,3);
 assert.equal(raised.multiclassProfile.ritualGrants,undefined);
 assert.equal((await (await call(planPath(raised,inHand))).json()).plan.mode,'manual');
});

test('replacing the Book of Ancient Secrets removes its former ritual origins',t=>{
 const {view}=legacyWarlock(t,'tome',4,{replaceBook:true});
 assert.equal(view.read().multiclassProfile.ritualGrants,undefined);
});

test('Warlock knowledge counts recorded study while Pact of the Tome grants stay separate',async t=>{
 const fixture=legacyWarlock(t,'tome',3);
 const {view,context}=fixture,characterId=context.characterId;
 const {transport}=await nativeSubclassTransport(t,{...fixture,characterId});
 const before=view.read(),classKey='legacy-warlock';
 const wizard=before.multiclassProfile.classes.find(row=>row.classId==='wizard').key;
 const grants=before.advancement.pact.spells;
 assert.equal(grants.length,3);
 const oldKnown=before.advancement.spells.find(row=>row.choiceId.endsWith(':known-spells')).catalogId;
 const set=(catalogId,owner=classKey,state='known')=>view.saveMulticlassSpellSource(mutation(view,{
  version:1,characterId,catalogId,classKey:owner,sourceKey:null,state,
 }));
 const totals=(count,limit,cantrips,cantripLimit,unconfirmed=0)=>[{classKey,spells:{count,limit,overLimit:0},
  cantrips:{count:cantrips,limit:cantripLimit,overLimit:0},unconfirmed}];
 for(const id of grants)set(id);
 set(oldKnown);
 set(grants[0],wizard);
 const ritual=before.multiclassProfile.ritualGrants[0];
 set(ritual.catalogId);
 assert.deepEqual(view.read().multiclassProfile.spellKnowledge,totals(2,4,0,2));
 const uncertain=set('srd51:2014:spell:mage-armor');
 assert.deepEqual(uncertain.multiclassProfile.spellKnowledge,totals(2,4,0,2,1));
 const plan=(await transport.multiclassPlan(uncertain.revision,{kind:'raise',classKey})).plan;
 assert.deepEqual(structuredClone(plan.spellChoices.knowledge),{
  before:totals(2,4,0,2,1),after:totals(2,5,0,3,2),
 });
 const cantrips=plan.spellChoices.learning.find(group=>group.kind==='cantrips').options;
 const known=plan.spellChoices.learning.find(group=>group.kind==='known-spells').options;
 const command=JSON.stringify(raiseRequest(view,{classKey,choice:{kind:'manual'},spellSelections:{
  cantrips:[cantrips.find(option=>!option.alreadyInCabinet).catalogId],
  'known-spells':[known.find(option=>!option.alreadyInCabinet).catalogId],
 }}));
 const raised=await transport.sendMulticlass(command,'raise');
 assert.deepEqual(raised.multiclassProfile.spellKnowledge,totals(3,5,1,3,2));
 assert.equal((await transport.sendMulticlass(command,'raise')).replayed,true);
 assert.deepEqual(view.importActive(mutation(view,{destination:'new-campaign',file:view.exportActive('with-multiclass')}))
  .multiclassProfile.spellKnowledge,totals(3,5,1,3,2));
});

test('recorded Warlock knowledge counts chosen Fiend spells and separates Mystic Arcanum',t=>{
 const {store,view,context}=configure(t,{legacy:false});
 const {characterId}=context,classKey='legacy-warlock';
 store.catalog.installBundled({version:store.catalog.previewBundled().version});
 prepareFiend(view,11,{installCatalog:false});
 const legacy=view.read().advancement;
 assert.ok(legacy.spells.some(row=>row.expandedSource&&row.choiceId.endsWith(':known-spells')));
 const arcanum=legacy.spells.find(row=>row.choiceId.endsWith(':mystic-arcanum')).catalogId;
 view.linkMulticlass(mutation(view,{version:1,characterId,classId:'warlock',confirmed:true}));
 const entered=view.enterMulticlass(entryRequest(view,{classId:'wizard',selections:[]}));
 const expected=[{classKey,spells:{count:9,limit:11,overLimit:0},cantrips:{count:2,limit:4,overLimit:0},unconfirmed:0}];
 assert.deepEqual(entered.multiclassProfile.spellKnowledge,expected);
 assert.equal(entered.multiclassProfile.arcanumGrants[0].catalogId,arcanum);
 const saved=view.saveMulticlassSpellSource(mutation(view,{version:1,characterId,catalogId:arcanum,classKey,
  sourceKey:null,state:'known'}));
 assert.deepEqual(saved.multiclassProfile.spellKnowledge,expected);
 const forecast=view.multiclassPlan({characterId,expectedRevision:saved.revision,selection:{kind:'raise',classKey}}).plan;
 const after=[{...expected[0],unconfirmed:1}];
 assert.deepEqual(forecast.spellChoices.knowledge,{before:expected,after});
 const raised=view.raiseMulticlass(raiseRequest(view,{classKey,choice:{kind:'manual'}}));
 assert.deepEqual(raised.multiclassProfile.spellKnowledge,after);
 assert.equal(raised.multiclassProfile.arcanumGrants,undefined);
 const file=view.exportActive('with-multiclass');
 assert.deepEqual(view.importActive(mutation(view,{destination:'new-campaign',file})).multiclassProfile.spellKnowledge,after);
});

test('a linked Fiend can learn or replace spells from its own approved expanded list',async t=>{
 const fixture=configure(t,{legacy:false});
 const {store,view,context}=fixture,characterId=context.characterId,classKey='legacy-warlock';
 const {transport}=await nativeSubclassTransport(t,{...fixture,characterId});
 store.catalog.installBundled({version:store.catalog.previewBundled().version});
 prepareFiend(view,2,{installCatalog:false});
 const origin=view.read().advancement.spells.find(row=>row.expandedSource);
 assert.ok(origin);
 view.linkMulticlass(mutation(view,{version:1,characterId,classId:'warlock',confirmed:true}));
 const entered=view.enterMulticlass(entryRequest(view,{classId:'wizard',selections:[]}));
 const wizard=entered.multiclassProfile.classes.find(row=>row.classId==='wizard').key;
 const flame='srd51:2014:spell:scorching-ray',blindness='srd51:2014:spell:blindness-deafness';
 const fireball='srd51:2014:spell:fireball';
 assert.ok(!entered.spellbook.some(card=>card.catalogId===flame));
 const ready=view.saveMulticlassSpellSource(mutation(view,{version:1,characterId,catalogId:flame,
  classKey:wizard,sourceKey:null,state:'book'}));
 const selection={kind:'raise',classKey};
 const forecasts=[view.multiclassPlan({characterId,expectedRevision:ready.revision,selection}).plan,
  (await transport.multiclassPlan(ready.revision,selection)).plan];
 for(const plan of forecasts){
  assert.equal(plan.spellcasting.after.pact.circle,2);
  assert.equal(plan.spellChoices.learning[0].options.find(option=>option.catalogId===flame)?.alreadyInCabinet,true);
  assert.ok(plan.spellChoices.replacement.options.some(option=>option.catalogId===blindness));
  assert.ok(!plan.spellChoices.replacement.options.some(option=>option.catalogId===fireball));
 }
 const chosen=forecasts[0].spellChoices.replacement.fromOptions.find(option=>option.catalogId===origin.catalogId);
 const command=JSON.stringify(raiseRequest(view,{classKey,choice:{kind:'manual'},spellSelections:{'known-spells':[flame]},
  spellReplacement:{catalogId:chosen.catalogId,sourceKey:chosen.sourceKey,newCatalogId:blindness}}));
 const advanced=await transport.sendMulticlass(command,'raise');
 const learned=advanced.multiclassRaise.review.classLearning.flatMap(group=>group.choices);
 assert.equal(learned.length,2);
 assert.ok(learned.every(row=>row.warnings.length===0));
 const chosenFiend=learned.find(row=>row.catalogId===flame);
 assert.ok(!advanced.multiclassProfile.spellWarnings?.some(row=>row.sourceKey===chosenFiend.sourceKey));
 const castPlan=view.multiclassCastPlan({characterId,expectedRevision:advanced.revision,catalogId:flame,sourceKey:chosenFiend.sourceKey});
 assert.equal(castPlan.sourceWarnings,undefined);
 assert.ok(advanced.multiclassProfile.spellSources.some(row=>row.catalogId===flame&&row.classKey===wizard));
 assert.equal(advanced.multiclassProfile.spellKnowledge[0].spells.count,2);
 assert.equal((await transport.sendMulticlass(command,'raise')).replayed,true);
 const next=view.multiclassPlan({characterId,expectedRevision:advanced.revision,selection}).plan;
 assert.ok(!next.spellChoices.learning[0].options.some(option=>option.catalogId===fireball));
 const exception=view.raiseMulticlass(raiseRequest(view,{classKey,choice:{kind:'manual'},
  spellSelections:{'known-spells':[fireball]}}));
 assert.deepEqual(exception.multiclassRaise.review.classLearning.find(group=>group.kind==='known-spells').choices[0].warnings,
  ['above-own-class-circle']);
 assert.equal(exception.multiclassProfile.spellKnowledge[0].spells.count,3);
 const restored=view.importActive(mutation(view,{destination:'new-campaign',file:view.exportActive('with-multiclass')}));
 assert.deepEqual(restored.multiclassProfile.spellKnowledge,exception.multiclassProfile.spellKnowledge);
});

test('a manual patron name does not unlock the Fiend options',t=>{
 const {store,view,context}=configure(t,{legacy:false}),characterId=context.characterId;
 store.catalog.installBundled({version:store.catalog.previewBundled().version});
 view.saveCharacterSheet(mutation(view,{characterId,sheet:{...sheet,className:'warlock',subclass:'Исчадие',level:2}}));
 view.confirmMulticlass(mutation(view,{version:1,characterId,firstClassId:'warlock',classes:[{classId:'warlock',level:2}]}));
 const {plan}=view.multiclassPlan({characterId,expectedRevision:view.read().revision,selection:{kind:'raise',classKey:'profile-warlock'}});
 const flame='srd51:2014:spell:scorching-ray';
 assert.ok(!plan.spellChoices.learning[0].options.some(option=>option.catalogId===flame));
 const saved=view.raiseMulticlass(raiseRequest(view,{classKey:'profile-warlock',choice:{kind:'manual'},
  spellSelections:{'known-spells':[flame]}}));
 assert.deepEqual(saved.multiclassRaise.review.classLearning[0].choices[0].warnings,['class-list-unconfirmed']);
});

test('Warlock class-list advice stays with the spell source through casting, agreement and transfer',async t=>{
 const fixture=configure(t,{legacy:false});
 const {store,view,db,context}=fixture,characterId=context.characterId;
 const {call}=await nativeSubclassTransport(t,{...fixture,characterId});
 const classKey='profile-warlock',wizard='profile-wizard',catalogId='srd51:2014:spell:magic-missile';
 const warning='class-list-unconfirmed',counter={id:'shared-one',name:'Общие 1',current:2,max:2};
 store.catalog.installBundled({version:store.catalog.previewBundled().version});
 view.saveCharacterSheet(mutation(view,{characterId,sheet:{...sheet,className:'warlock/wizard',level:3,counters:[counter]}}));
 view.confirmMulticlass(mutation(view,{version:1,characterId,firstClassId:'warlock',classes:[
  {classId:'warlock',level:2},{classId:'wizard',level:1}
 ]}));
 view.bindMulticlassSlot(mutation(view,{version:1,characterId,pool:'shared',circle:1,counterId:counter.id}));
 const headers={'Content-Type':'application/json','X-Skaz-View':windowName,'X-Skaz-Identity':player,'X-Skaz-Client':'local-v1'};
 const json=async response=>{
  assert.equal(response.status,200,await response.clone().text());
  return response.json();
 };
 const settings=(classKey,state,extra={})=>mutation(view,{version:1,characterId,catalogId,classKey,
  sourceKey:null,state,...extra});
 const write=async body=>json(await call('/api/class-advancement/multiclass-spell-source',{
  method:'POST',headers,body:JSON.stringify(body),
 }));
 const quote=async sourceKey=>json(await call('/api/resources/multiclass-cast?'+new URLSearchParams({
  version:'1',characterId,expectedRevision:String(view.read().revision),catalogId,sourceKey,
 }),{headers}));
 const prepared=await write(settings(wizard,'prepared')),wizardSource=prepared.multiclassSpellSource.sourceKey;
 const known=await write(settings(classKey,'known')),sourceKey=known.multiclassSpellSource.sourceKey;
 assert.deepEqual(known.multiclassProfile.spellWarnings.find(row=>row.sourceKey===sourceKey)?.codes,[warning]);
 const unagreed=await quote(sourceKey);
 assert.deepEqual(unagreed.sourceWarnings,[warning]);
 assert.equal(unagreed.sourceWarningAccepted,false);
 assert.equal((await quote(wizardSource)).sourceWarnings,undefined);
 const snapshot=view.read(),cost=unagreed.plan.options.find(row=>row.counterId===counter.id).cost;
 const cast=Casting.prepare(snapshot,catalogId,cost);
 const applied=await json(await call('/api/resources/change',{method:'POST',headers,body:JSON.stringify(mutation(view,{
  context:snapshot.context,resource:{kind:'cast',operation:'cast',command:cast,classSource:sourceKey},
  delta:1,before:cast.before,maximum:cast.maximum,
 }))}));
 assert.equal(applied.characterSheet.counters.find(row=>row.id===counter.id).current,1);
 assert.equal(applied.resourceReceipt.castingOrigin.source.classKey,classKey);

 const request=settings(classKey,'known',{sourceKey,agreement:{note:'Решение мастера в вымышленной игре'}});
 const before=view.read(),marker=db.prepare('SELECT version FROM class_advancement_schema WHERE id=1');
 const originalVersion=marker.get().version;
 sqliteFailure(db,true);
 try{
  const result=await call('/api/class-advancement/multiclass-spell-source',{method:'POST',headers,body:JSON.stringify(request)});
  assert.equal(result.status,500);
  assert.deepEqual(view.read(),before);
  assert.equal(marker.get().version,originalVersion);
 }finally{sqliteFailure(db,false);}
 const saved=await write(request);
 assert.equal((await write(request)).replayed,true);
 assert.equal((await quote(sourceKey)).sourceWarningAccepted,true);
 assert.equal(marker.get().version,41);
 const file=view.exportActive('with-multiclass');
 assert.equal(file.schemaVersion,27);
 assert.throws(()=>parseMulticlassTransfer({...file,schemaVersion:26}),/Warlock class-list agreements require draft v27/);
 const restored=view.importActive(mutation(view,{destination:'new-campaign',file}));
 assert.deepEqual(restored.multiclassProfile.spellAgreements,saved.multiclassProfile.spellAgreements);
 assert.ok(restored.multiclassProfile.spellSources.some(row=>row.sourceKey===wizardSource&&row.classKey===wizard));
});

test('Magical Secrets give Bard rituals an independent Charisma source and distinguish the Lore choices',async t=>{
 const {store,view,context,after}=configure(t,{legacy:false});
 const {characterId}=context;
 const additional=FIND_FAMILIAR_ID, ordinary='srd51:2014:spell:phantom-steed',unproven='srd51:2014:spell:augury';
 store.catalog.installBundled({version:store.catalog.previewBundled().version});
 prepareLore(view,5,{installCatalog:false});
 const levelSix=loreCommand(view);
 levelSix.choices['bard:6:lore-secrets']={spellIds:[additional,'srd51:2014:spell:water-breathing']};
 view.advanceCharacter(levelSix);
 while(view.read().characterSheet.level<9)view.advanceCharacter(loreCommand(view));
 const levelTen=loreCommand(view);
 levelTen.choices['bard:10:magical-secrets']=[ordinary,'srd51:2014:spell:alarm'];
 const bardTen=view.advanceCharacter(levelTen);
 view.saveCharacterStats(mutation(view,{characterId,stats:{...bardTen.characterStats,
  abilities:{...bardTen.characterStats.abilities,int:14,cha:18}}}));
 view.linkMulticlass(mutation(view,{version:1,characterId,classId:'bard',confirmed:true}));
 const entered=view.enterMulticlass(entryRequest(view,{classId:'wizard',selections:[]}));
 const wizard=entered.multiclassProfile.classes.find(row=>row.classId==='wizard').key;
 const origins=new Map(entered.multiclassProfile.spellSources.filter(row=>row.classKey==='legacy-bard').map(row=>[row.catalogId,row]));
 assert.deepEqual(origins.get(additional).legacyLearned,{kind:'additional-magical-secrets',acquiredLevel:6});
 assert.deepEqual(origins.get(ordinary).legacyLearned,{kind:'magical-secrets',acquiredLevel:10});
 assert.equal(origins.has(unproven),false);
 const source=(catalogId,classKey='legacy-bard',state='known')=>view.saveMulticlassSpellSource(mutation(view,
  {version:1,characterId,catalogId,classKey,sourceKey:null,state})).multiclassSpellSource.sourceKey;
 const keys={additional:source(additional),ordinary:source(ordinary),unproven:source(unproven),wizard:source(additional,wizard,'book')};

 const token=randomUUID().replaceAll('-','').repeat(2);
 const authenticate=value=>value===token?player:null,publicOrigin='https://multiclass-bard-ritual.invalid';
 const app=createApp(store,{publicOrigin,individualWrites:true,classAdvancement:true,
  sessions:{authenticate,check:authenticate,login(){},logout(){}}});
 await new Promise((resolve,reject)=>{
  app.once('error',reject); app.listen(0,'127.0.0.1',resolve);
 });
 after.push(async()=>{
  app.closeAllConnections();
  await new Promise(resolve=>app.close(resolve));
 });
 const call=(path,body)=>fetch('http://127.0.0.1:'+app.address().port+'/api/resources/'+path,{
  method:body?'POST':'GET',...(body?{body:JSON.stringify(body)}:{}),
  headers:{Origin:publicOrigin,'Content-Type':'application/json','X-Skaz-View':windowName,'X-Skaz-Identity':player,
   'X-Skaz-Client':'local-v1',Cookie:'__Host-skaz-session='+token},
 });
 const quote=async(catalogId,sourceKey,snapshot=view.read())=>{
  const response=await call('multiclass-cast?'+new URLSearchParams({version:'1',
   characterId:snapshot.context.characterId,expectedRevision:String(snapshot.revision),mode:'ritual',catalogId,sourceKey}));
  assert.equal(response.status,200,await response.clone().text());
  return response.json();
 };
 const before=view.read();
 const early=await quote(additional,keys.additional),late=await quote(ordinary,keys.ordinary);
 assert.equal(early.plan.mode,'ritual');
 assert.equal(early.source.grant,'additional-magical-secrets');
 assert.equal(early.source.ability,'cha');
 assert.deepEqual(early.source.secret,{acquiredLevel:6,countsAgainstKnown:false});
 assert.equal(late.plan.mode,'ritual');
 assert.equal(late.source.grant,'magical-secrets');
 assert.equal(late.source.ability,'cha');
 assert.deepEqual(late.source.secret,{acquiredLevel:10,countsAgainstKnown:true});
 const sameCard=await quote(additional,keys.wizard);
 assert.equal(sameCard.plan.mode,'ritual');
 assert.equal(sameCard.source.ability,'int');
 assert.equal(sameCard.source.secret,undefined);
 assert.equal((await quote(unproven,keys.unproven)).plan.notice,'class-ritual-unconfirmed');

 const prepared=Casting.prepare(before,ordinary,late.plan.ritual.cost);
 const command=mutation(view,{context:before.context,resource:{kind:'cast',operation:'cast',command:prepared,
  classSource:keys.ordinary},delta:1,before:prepared.before,maximum:prepared.maximum});
 const response=await call('change',command);
 assert.equal(response.status,200,await response.clone().text());
 const saved=await response.json();
 assert.deepEqual(saved.resourceReceipt.castingOrigin.source,late.source);
 assert.deepEqual(saved.characterSheet.counters,before.characterSheet.counters);
 assert.deepEqual((await (await call('change',command)).json()).resourceReceipt,saved.resourceReceipt);

 const file=view.exportActive('with-multiclass');
 const transferred=view.importActive(mutation(view,{destination:'new-campaign',file}));
 assert.deepEqual((await quote(additional,keys.additional,transferred)).source,early.source);
 assert.deepEqual((await quote(ordinary,keys.ordinary,transferred)).source,late.source);
 view.saveMulticlassSpellSource(mutation(view,{version:1,characterId:transferred.context.characterId,
  catalogId:additional,classKey:'legacy-bard',sourceKey:keys.additional,state:null}));
 assert.equal((await quote(additional,keys.additional)).plan.mode,'manual');
 assert.equal((await quote(additional,origins.get(additional).sourceKey)).source.ability,'cha');
 assert.equal((await quote(additional,keys.wizard)).source.ability,'int');

 const hero=transferred.context.characterId,classKey='legacy-bard';
 const plan=view.multiclassPlan({characterId:hero,expectedRevision:view.read().revision,selection:{kind:'raise',classKey}}).plan;
 const newCatalogId=plan.spellChoices.replacement.options.find(row=>!row.alreadyInCabinet).catalogId;
 const newKnown=plan.spellChoices.learning?.find(group=>group.kind==='known-spells')?.options
  .find(row=>!row.alreadyInCabinet&&row.catalogId!==newCatalogId).catalogId;
 view.raiseMulticlass(raiseRequest(view,{classKey,choice:{kind:'manual'},
  ...(newKnown?{spellSelections:{'known-spells':[newKnown]}}:{}),
  spellReplacement:{catalogId:ordinary,sourceKey:keys.ordinary,newCatalogId}}));
 const reacquired=view.saveMulticlassSpellSource(mutation(view,{version:1,characterId:hero,catalogId:ordinary,
  classKey,sourceKey:null,state:'known'})).multiclassSpellSource.sourceKey;
 assert.equal((await quote(ordinary,reacquired)).plan.notice,'class-ritual-unconfirmed');
 assert.equal((await quote(additional,origins.get(additional).sourceKey)).source.grant,'additional-magical-secrets');
 const reacquiredFile=view.exportActive('with-multiclass');
 const recovered=view.importActive(mutation(view,{destination:'new-campaign',file:reacquiredFile}));
 assert.equal((await quote(ordinary,reacquired,recovered)).plan.notice,'class-ritual-unconfirmed');
});

test('Bard knowledge puts a Magical Secrets cantrip in spells and preserves exempt Lore sources',async t=>{
 const fixture=configure(t,{legacy:false});
 const {store,view,context}=fixture,characterId=context.characterId;
 const {transport}=await nativeSubclassTransport(t,{...fixture,characterId});
 store.catalog.installBundled({version:store.catalog.previewBundled().version});
 const bard='legacy-bard',spell=name=>'srd51:2014:spell:'+name;
 const secretCantrip=spell('fire-bolt'),freeCantrip=spell('guidance');
 prepareLore(view,5,{installCatalog:false});
 const six=loreCommand(view);
 six.choices['bard:6:lore-secrets']={spellIds:[freeCantrip,FIND_FAMILIAR_ID]};
 view.advanceCharacter(six);
 while(view.read().characterSheet.level<9)view.advanceCharacter(loreCommand(view));
 const ten=loreCommand(view);
 ten.choices['bard:10:magical-secrets']=[secretCantrip,spell('phantom-steed')];
 const singleClass=view.advanceCharacter(ten);
 view.saveCharacterStats(mutation(view,{characterId,stats:{...singleClass.characterStats,
  abilities:{...singleClass.characterStats.abilities,int:14,cha:18}}}));
 view.linkMulticlass(mutation(view,{version:1,characterId,classId:'bard',confirmed:true}));
 const entered=view.enterMulticlass(entryRequest(view,{classId:'wizard',selections:[]}));
 const wizard=entered.multiclassProfile.classes.find(row=>row.classId==='wizard').key;
 const counts=state=>state.multiclassProfile.spellKnowledge;
 const expected=(spells,limit,unconfirmed=0)=>[{classKey:bard,spells:{count:spells,limit,overLimit:0},
  cantrips:{count:2,limit:4,overLimit:0},unconfirmed}];
 assert.deepEqual(counts(entered),expected(9,14));
 const set=(catalogId,classKey=bard,state='known')=>view.saveMulticlassSpellSource(mutation(view,{
  version:1,characterId,catalogId,classKey,sourceKey:null,state,
 }));
 set(secretCantrip,wizard,'known');
 set(secretCantrip);
 set(freeCantrip);
 set(FIND_FAMILIAR_ID);
 assert.deepEqual(counts(view.read()),expected(9,14));
 const uncertain=set(spell('augury'));
 assert.deepEqual(counts(uncertain),expected(9,14,1));
 const plan=(await transport.multiclassPlan(uncertain.revision,{kind:'raise',classKey:bard})).plan;
 assert.deepEqual(structuredClone(plan.spellChoices.knowledge),{before:expected(9,14,1),after:expected(9,15,1)});
 assert.deepEqual(counts(view.importActive(mutation(view,{destination:'new-campaign',file:view.exportActive('with-multiclass')}))),
  expected(9,14,1));
});

test('manual Bard sources are not assigned a subclass or Magical Secrets without evidence',()=>{
 const classKey='profile-bard',classId='bard';
 const source=catalogId=>({catalogId:'srd51:2014:spell:'+catalogId,classKey,sourceKey:'manual',state:'known',
  spellLevel:catalogId==='light'?0:1});
 const cards=[source('light'),source('cure-wounds')];
 const counts=level=>{
  const classes=[{key:classKey,classId,level,confirmed:1}];
  return projectSpellKnowledge(classes,cards,{classes,events:[]},{advancement:null,spellbook:cards})[0];
 };
 assert.deepEqual(counts(5),{classKey,spells:{count:1,limit:8,overLimit:0},
  cantrips:{count:1,limit:3,overLimit:0},unconfirmed:0});
 assert.deepEqual(counts(10),{classKey,spells:{count:0,limit:14,overLimit:0},
  cantrips:{count:0,limit:4,overLimit:0},unconfirmed:2});
});

const manualNaturalCounter={id:'manual-druid-resource',name:'Естественное восстановление',max:2,current:1};

function nativeSubclassFixture(t,{preserveManualRecovery=false}={}){
 const fixture=configure(t,{legacy:false});
 const {store,view,context}=fixture,characterId=context.characterId;
 store.catalog.installBundled({version:store.catalog.previewBundled().version});
 view.saveCharacterSheet(mutation(view,{characterId,sheet:{...sheet,className:'wizard',level:1,
  counters:preserveManualRecovery?[manualNaturalCounter]:[]}}));
 view.confirmMulticlass(mutation(view,{version:1,characterId,classes:[{classId:'wizard',level:1}],firstClassId:'wizard'}));
 return {...fixture,characterId};
}

function installExpandedWizardExamples(store){
 const examples=[
  ['eepc-2014-spell-summaries.json','eepc:2014:spell:absorb-elements'],
  ['eepc-2014-spell-summaries.json','eepc:2014:spell:shape-water'],
  ['legacy-2014-second-circle-summaries.json','legacy:2014:spell:shadow-blade'],
 ];
 const entries=examples.map(([file,id])=>JSON.parse(readFileSync(new URL('../catalog/'+file,import.meta.url),'utf8')).entries
  .find(row=>row.id===id));
 store.catalog.importEntries({schemaVersion:1,entries},{apply:true,withBundledLinks:true});
}

async function nativeSubclassTransport(t,{store,after,characterId}){
 const token=randomUUID().replaceAll('-','').repeat(2);
 const publicOrigin='https://native-subclass.invalid';
 const authenticate=value=>value===token?player:null;
 const app=createApp(store,{publicOrigin,individualWrites:true,classAdvancement:true,
  sessions:{authenticate,check:authenticate,login(){},logout(){}}});
 await new Promise((resolve,reject)=>{
  app.once('error',reject); app.listen(0,'127.0.0.1',resolve);
 });
 after.push(async()=>{
  app.closeAllConnections();
  await new Promise(resolve=>app.close(resolve));
 });
 const call=(path,options={},session=true)=>fetch('http://127.0.0.1:'+app.address().port+path,{
  ...options,headers:{...options.headers,Origin:publicOrigin,...(session?{Cookie:'__Host-skaz-session='+token}:{})},
 });
 const sandbox=createContext({AbortController,AbortSignal,URLSearchParams});
 runInContext(readFileSync(new URL('../client/class-advancement-transport.js',import.meta.url),'utf8'),sandbox);
 const transport=runInContext('SkazClassAdvancementTransport',sandbox).create({
  scope:{identity:player,viewId:windowName,characterId},isCurrent:()=>true,request:call,
 });
 t.after(()=>transport.destroy());
 return {call,transport};
}

test('multiclass Wizard book offers checked supplements within its own circle and preserves old reviews',async t=>{
 const fixture=preparedMulticlass(t);
 const {store,view,db,hero:characterId}=fixture;
 store.catalog.installBundled({version:store.catalog.previewBundled().version});
 const {call,transport}=await nativeSubclassTransport(t,{...fixture,characterId});
 const spell='eepc:2014:spell:storm-sphere',fifth='srd51:2014:spell:cone-of-cold';
 const classKey='wizard-class',sibling='artificer-class';
 const selection={kind:'raise',classKey};
 const quote=async ()=>(await transport.multiclassPlan(view.read().revision,selection)).plan;
 const before=await quote();
 assert.equal(before.spellChoices.bookChoice.maximumCircle,4);
 assert.equal(before.spellcasting.after.shared.slots[4],1);
 assert.ok(!before.spellChoices.bookOptions.options.some(row=>row.catalogId===spell||row.catalogId===fifth));
 const path=new URL('../catalog/eepc-2014-spell-summaries.json',import.meta.url);
 const {entries}=JSON.parse(readFileSync(path,'utf8'));
 const card=entries.find(row=>row.id===spell);
 store.catalog.importEntries({schemaVersion:1,entries:[card]},{apply:true,withBundledLinks:true});
 const savedArtificer=view.saveMulticlassSpellSource(mutation(view,{version:1,characterId,catalogId:spell,classKey:sibling,
  sourceKey:null,state:'prepared',
 }));
 const artificerSource=savedArtificer.multiclassSpellSource.sourceKey;
 const offered=await quote();
 assert.equal(offered.spellChoices.bookOptions.scope,'wizard-2014');
 assert.deepEqual(offered.spellChoices.bookOptions.options.find(row=>row.catalogId===spell),{
  catalogId:spell,level:4,name:card.name,alreadyInCabinet:true,
 });
 assert.ok(offered.spellChoices.bookOptions.options.every(row=>row.level>=1&&row.level<=4));
 assert.ok(!offered.spellChoices.bookOptions.options.some(row=>row.catalogId===fifth));
 const oldTransport=await call('/api/class-advancement/multiclass-plan?'+new URLSearchParams({
  version:'1',characterId,expectedRevision:String(view.read().revision),kind:'raise',classKey,
 }),{headers:{'X-Skaz-View':windowName,'X-Skaz-Identity':player,'X-Skaz-Client':'local-v1',
  'X-Skaz-Class-Spell-Catalog':'wizard-2014',
 }});
 assert.equal(oldTransport.status,200,await oldTransport.clone().text());
 const oldOptions=(await oldTransport.json()).plan.spellChoices.bookOptions;
 assert.equal(oldOptions.scope,'srd51');
 assert.ok(oldOptions.options.every(row=>row.catalogId.startsWith('srd51:')));

 const savedCard=view.read().spellbook.find(row=>row.catalogId===spell).entry;
 const update=db.prepare('UPDATE character_spells SET entry_json=? WHERE character_id=? AND catalog_id=?');
 update.run(JSON.stringify({...savedCard,text:savedCard.text+' Личная правка.'}),characterId,spell);
 try {
  const personal=(await quote()).spellChoices.bookOptions;
  assert.ok(!personal.options.some(row=>row.catalogId===spell));
  assert.equal(personal.missing,offered.spellChoices.bookOptions.missing+1);
 } finally {
  update.run(JSON.stringify(savedCard),characterId,spell);
 }

 const request=raiseRequest(view,{classKey,choice:{kind:'manual'},bookSelections:[spell,fifth]});
 const saved=await transport.sendMulticlass(JSON.stringify(request),'raise');
 const sourceKey='level-book-'+request.mutationId,review=saved.multiclassRaise.review.book;
 assert.equal(review.scope,'wizard-2014');
 assert.equal(review.maximumCircle,4);
 assert.deepEqual(review.choices.find(row=>row.catalogId===spell).warnings,[]);
 assert.deepEqual(review.choices.find(row=>row.catalogId===fifth).warnings,['above-own-class-circle']);
 assert.equal((await transport.sendMulticlass(JSON.stringify(request),'raise')).replayed,true);
 assert.equal(marker(db).version,40);
 const file=view.exportActive('with-multiclass');
 assert.equal(file.schemaVersion,26);
 assert.throws(()=>parseMulticlassTransfer({...file,schemaVersion:9}),{status:422});
 const old=structuredClone(file);
 old.schemaVersion=9;
 const oldBook=old.classGraph.eventReviews[0].review.book;
 delete oldBook.scope;
 assert.throws(()=>parseMulticlassTransfer(old),/warnings do not match/);
 oldBook.choices.find(row=>row.catalogId===spell).warnings=['class-list-unconfirmed'];
 assert.equal(parseMulticlassTransfer(old).graph.eventReviews[0].review.book.scope,undefined);
 const restored=view.importActive(mutation(view,{destination:'new-campaign',file}));
 const sources=restored.multiclassProfile.spellSources.filter(row=>row.catalogId===spell);
 assert.ok(sources.some(row=>row.classKey===classKey&&row.sourceKey===sourceKey&&row.state==='book'));
 assert.ok(sources.some(row=>row.classKey===sibling&&row.sourceKey===artificerSource&&row.state==='prepared'));
 assert.deepEqual(view.exportActive('with-multiclass').classGraph.eventReviews,file.classGraph.eventReviews);
 assert.throws(()=>parseMulticlassTransfer({...file,schemaVersion:27}),/Warlock class-list agreements require draft v27/);

 const multiclass=view.enterMulticlass(entryRequest(view,{classId:'warlock',selections:[]}));
 const warlock=multiclass.multiclassProfile.classes.find(row=>row.classId==='warlock').key;
 const mixed=view.saveMulticlassSpellSource(mutation(view,{version:1,characterId:multiclass.context.characterId,
  classKey:warlock,catalogId:spell,sourceKey:null,state:'known',agreement:{note:'Вымышленное исключение'}}));
 const mixedFile=view.exportActive('with-multiclass');
 assert.equal(mixedFile.schemaVersion,27);
 assert.equal(marker(db).version,41);
 const parsed=parseMulticlassTransfer(mixedFile);
 assert.deepEqual(parsed.graph.eventReviews.find(row=>row.eventKey===request.mutationId)?.review.book,review);
 assert.deepEqual(parsed.graph.spellAgreements[0].agreement.scope.codes,['above-own-class-circle','class-list-unconfirmed']);
 assert.equal(mixed.multiclassProfile.spellAgreements[0].applies,true);
});

test('entering Wizard records an expanded starting book and its separate cantrips',async t=>{
 const fixture=nativeSubclassFixture(t);
 const {store,view,db,characterId}=fixture;
 const {transport}=await nativeSubclassTransport(t,fixture);
 installExpandedWizardExamples(store);
 view.saveCharacterSheet(mutation(view,{characterId,sheet:{...sheet,className:'cleric',level:3,counters:[]}}));
 view.confirmMulticlass(mutation(view,{version:1,characterId,firstClassId:'cleric',classes:[{classId:'cleric',level:3}]}));
 const preview=(await transport.multiclassPlan(view.read().revision,{kind:'enter',classId:'wizard'})).plan;
 const absorb='eepc:2014:spell:absorb-elements',id=name=>'srd51:2014:spell:'+name;
 assert.equal(preview.spellChoices.bookChoice.count,6);
 assert.equal(preview.spellChoices.bookChoice.maximumCircle,1);
 assert.ok(preview.spellChoices.bookOptions.options.some(row=>row.catalogId===absorb));
 assert.equal(preview.spellChoices.learning[0].count,3);
 const request=entryRequest(view,{classId:'wizard',selections:[],
  bookSelections:[absorb,...['mage-armor','shield','magic-missile','sleep','disguise-self'].map(id)],
  spellSelections:{cantrips:['mage-hand','light','fire-bolt'].map(id)},
 });
 const saved=await transport.sendMulticlass(JSON.stringify(request),'enter');
 assert.equal(saved.multiclassEntry.review.book.scope,'wizard-2014');
 assert.deepEqual(saved.multiclassEntry.review.book.warnings,[]);
 assert.equal(saved.multiclassEntry.review.classLearning[0].choices.length,3);
 assert.equal(marker(db).version,40);
 const file=view.exportActive('with-multiclass');
 assert.equal(file.schemaVersion,26);
 assert.deepEqual(parseMulticlassTransfer(file).graph.eventReviews,file.classGraph.eventReviews);
 assert.throws(()=>parseMulticlassTransfer({...file,schemaVersion:11}),{status:422});
});

test('confirmed base class supplements are available at their own known or cantrip step',async t=>{
 const cases=[
  {classId:'bard',before:3,kind:'known-spells',circle:2,file:'phb-2014-spell-summaries-2-5.json',catalogId:'phb:2014:spell:cloud-of-daggers'},
  {classId:'sorcerer',before:6,kind:'known-spells',circle:4,file:'eepc-2014-spell-summaries.json',catalogId:'eepc:2014:spell:storm-sphere'},
  {classId:'warlock',before:4,kind:'known-spells',circle:3,file:'phb-2014-low-circle-summaries.json',catalogId:'phb:2014:spell:hex'},
  {classId:'cleric',before:3,kind:'cantrips',circle:0,file:'legacy-2014-cantrip-summaries.json',catalogId:'legacy:2014:spell:toll-the-dead'},
  {classId:'druid',before:3,kind:'cantrips',circle:0,file:'legacy-2014-cantrip-summaries.json',catalogId:'legacy:2014:spell:primal-savagery'},
 ];
 for(const {classId,before,kind,circle,file,catalogId} of cases)await t.test(classId,async t=>{
  const fixture=nativeSubclassFixture(t);
  const {store,view,characterId}=fixture;
  const {transport}=await nativeSubclassTransport(t,fixture);
  view.saveCharacterSheet(mutation(view,{characterId,sheet:{...sheet,className:'wizard/'+classId,level:before+3,counters:[]}}));
  view.confirmMulticlass(mutation(view,{version:1,characterId,firstClassId:'wizard',classes:[
   {classId:'wizard',level:3},{classId,level:before},
  ]}));
  const classKey='profile-'+classId;
  const pick=async()=>((await transport.multiclassPlan(view.read().revision,{kind:'raise',classKey})).plan)
   .spellChoices.learning.find(group=>group.kind===kind);
  const unavailable=await pick();
  assert.ok(!unavailable.options.some(row=>row.catalogId===catalogId));
  const card=JSON.parse(readFileSync(new URL('../catalog/'+file,import.meta.url),'utf8')).entries.find(row=>row.id===catalogId);
  store.catalog.importEntries({schemaVersion:1,entries:[card]},{apply:true,withBundledLinks:true});
  const offered=await pick();
  assert.equal(offered.scope,'class-2014');
  assert.equal(offered.maximumCircle,circle);
  assert.equal(offered.missing,unavailable.missing-1);
  assert.equal(offered.options.find(row=>row.catalogId===catalogId).level,card.spell.level);
  const request=raiseRequest(view,{classKey,choice:{kind:'manual'},spellSelections:{[kind]:[catalogId]}});
  const saved=await transport.sendMulticlass(JSON.stringify(request),'raise');
  assert.deepEqual(saved.multiclassRaise.review.classLearning.find(row=>row.kind===kind).choices[0].warnings,[]);
  assert.equal(view.exportActive('with-multiclass').schemaVersion,11);
 });
});

test('Ranger learns and replaces from its checked base class list without suggesting optional spells',async t=>{
 const fixture=nativeSubclassFixture(t);
 const {store,view,characterId}=fixture;
 const {transport,call}=await nativeSubclassTransport(t,fixture);
 installExpandedWizardExamples(store);
 const zephyr='legacy:2014:spell:zephyr-strike',absorb='eepc:2014:spell:absorb-elements',goodberry='srd51:2014:spell:goodberry';
 const card=JSON.parse(readFileSync(new URL('../catalog/legacy-2014-first-circle-summaries.json',import.meta.url),'utf8'))
  .entries.find(row=>row.id===zephyr);
 store.catalog.importEntries({schemaVersion:1,entries:[card]},{apply:true,withBundledLinks:true});
 const ranger='profile-ranger',wizard='profile-wizard';
 view.saveCharacterSheet(mutation(view,{characterId,sheet:{...sheet,className:'wizard/ranger',level:10,counters:[]}}));
 view.confirmMulticlass(mutation(view,{version:1,characterId,firstClassId:'wizard',classes:[
  {classId:'wizard',level:6},{classId:'ranger',level:4},
 ]}));
 const source=(catalogId,classKey,state)=>view.saveMulticlassSpellSource(mutation(view,{
  version:1,characterId,catalogId,classKey,state,sourceKey:null,
 })).multiclassSpellSource.sourceKey;
 const wizardSource=source(absorb,wizard,'prepared');
 const sourceKey=source(goodberry,ranger,'known');
 const plan=(await transport.multiclassPlan(view.read().revision,{kind:'raise',classKey:ranger})).plan;
 const learning=plan.spellChoices.learning[0],replacement=plan.spellChoices.replacement;
 assert.ok(plan.spellcasting.after.shared.slots[3]>0);
 assert.equal(learning.maximumCircle,2);
 assert.equal(replacement.maximumCircle,2);
 assert.equal(learning.scope,'class-2014');
 assert.equal(replacement.scope,'class-2014');
 assert.equal(learning.options.find(row=>row.catalogId===absorb).alreadyInCabinet,true);
 assert.ok(replacement.options.some(row=>row.catalogId===zephyr));
 assert.ok(!learning.options.some(row=>row.catalogId==='srd51:2014:spell:entangle'));
 assert.ok(!replacement.options.some(row=>row.catalogId==='srd51:2014:spell:entangle'));
 assert.deepEqual(replacement.fromOptions.map(row=>[row.catalogId,row.sourceKey]),[[goodberry,sourceKey]]);
 const legacy=await call('/api/class-advancement/multiclass-plan?'+new URLSearchParams({
  version:'1',characterId,expectedRevision:String(view.read().revision),kind:'raise',classKey:ranger,
 }),{headers:{'X-Skaz-View':windowName,'X-Skaz-Identity':player,'X-Skaz-Client':'local-v1',
  'X-Skaz-Class-Spell-Catalog':'wizard-2014','X-Skaz-Wizard-Book-Catalog':'wizard-2014',
 }});
 assert.equal(legacy.status,200,await legacy.clone().text());
 const oldGroups=(await legacy.json()).plan.spellChoices;
 for(const group of [...oldGroups.learning,oldGroups.replacement]){
  assert.equal(group.scope,'srd51');
  assert.ok(!group.options.some(row=>[absorb,zephyr].includes(row.catalogId)));
 }
 const command=raiseRequest(view,{classKey:ranger,choice:{kind:'manual'},spellSelections:{'known-spells':[absorb]},
  spellReplacement:{catalogId:goodberry,sourceKey,newCatalogId:zephyr},
 });
 const saved=await transport.sendMulticlass(JSON.stringify(command),'raise');
 assert.deepEqual(saved.multiclassRaise.review.classLearning.flatMap(row=>row.choices.map(pick=>pick.warnings)),[[],[]]);
 assert.ok(saved.multiclassProfile.spellSources.some(row=>row.catalogId===absorb&&row.sourceKey===wizardSource&&row.classKey===wizard));
 assert.ok(!saved.multiclassProfile.spellSources.some(row=>row.catalogId===goodberry));
 const exported=view.exportActive('with-multiclass');
 assert.equal(exported.schemaVersion,11);
 const restored=view.importActive(mutation(view,{destination:'new-campaign',file:exported}));
 assert.deepEqual(restored.multiclassProfile.spellSources,saved.multiclassProfile.spellSources);
});

test('reviewed Fighter and Rogue archetypes affect only their own spellcasting and the shared pool',async t=>{
 const fixture=nativeSubclassFixture(t);
 const {view,db,characterId}=fixture;
 const {transport}=await nativeSubclassTransport(t,fixture);
 view.saveCharacterSheet(mutation(view,{characterId,sheet:{...sheet,className:'wizard',level:3,counters:[]}}));
 view.confirmMulticlass(mutation(view,{version:1,characterId,classes:[{classId:'wizard',level:3}],firstClassId:'wizard'}));
 const enter=(classId,selections=[])=>view.enterMulticlass(entryRequest(view,{classId,selections})).multiclassEntry.classKey;
 const request=(classKey,fields={})=>raiseRequest(view,{classKey,choice:{kind:'manual'},...fields});
 const raise=(classKey,fields)=>transport.sendMulticlass(JSON.stringify(request(classKey,fields)),'raise');
 const quote=async (classKey,fields)=>(await transport.multiclassPlan(view.read().revision,{kind:'raise',classKey,...fields})).plan;
 const fighter=enter('fighter');
 const knight={subclassId:'fighter-eldritch-knight'};
 const early=await quote(fighter,knight);
 assert.deepEqual(early.nativeSubclass.warnings,['subclass-before-class-milestone']);
 assert.deepEqual(early.spellcasting.after.classCircles,{wizard:2});
 assert.deepEqual(early.spellcasting.after.shared.slots,[4,2,0,0,0,0,0,0,0]);
 const started=await raise(fighter,knight);
 assert.equal(started.multiclassRaise.classLevel,2);
 assert.equal(started.multiclassRaise.review.nativeSubclassChoice.newlyConfirmed,true);
 assert.equal(marker(db).version,35);
 const fighterThird=await quote(fighter,{});
 assert.deepEqual(fighterThird.nativeSubclass.warnings,[]);
 assert.ok(fighterThird.spellChoices.learning.some(group=>group.options.length));
 assert.deepEqual(fighterThird.spellcasting.after.shared,{effectiveCasterLevel:4,slots:[4,3,0,0,0,0,0,0,0]});
 assert.deepEqual(fighterThird.spellcasting.after.classCircles,{fighter:1,wizard:2});
 await raise(fighter,{});

 const rogue=enter('rogue',[{kind:'skill',id:'stealth'}]);
 await raise(rogue,{});
 const trickster={subclassId:'rogue-arcane-trickster'};
 const rogueThird=await quote(rogue,trickster);
 assert.deepEqual(rogueThird.spellcasting.before.classCircles,{fighter:1,wizard:2});
 assert.deepEqual(rogueThird.spellcasting.after.shared,{effectiveCasterLevel:5,slots:[4,3,2,0,0,0,0,0,0]});
 assert.deepEqual(rogueThird.spellcasting.after.classCircles,{fighter:1,rogue:1,wizard:2});
 assert.deepEqual(rogueThird.nativeSubclass.warnings,[]);
 assert.ok(rogueThird.spellChoices.learning.some(group=>group.options.length));
 const command=request(rogue,trickster);
 const learned=await transport.sendMulticlass(JSON.stringify(command),'raise');
 assert.deepEqual(learned.multiclassRaise.review.nativeSubclassChoice.warnings,['subclass-spell-choices-manual']);
 assert.equal(learned.multiclassRaise.review.nativeSubclassSpells,undefined);
 const retry=await transport.sendMulticlass(JSON.stringify(command),'raise');
 assert.equal(retry.replayed,true);
 assert.deepEqual(retry.multiclassRaise,learned.multiclassRaise);
 for(const classKey of [fighter,rogue]){
  await raise(classKey,{});
  await raise(classKey,{});
 }
 const warlock=enter('warlock');
 await raise(warlock,{});
 await raise(warlock,{});
 const final=await quote('profile-wizard',{});
 assert.deepEqual(final.characterLevel,{before:16,after:17});
 assert.deepEqual(final.spellcasting.before.classCircles,{wizard:2,fighter:1,rogue:1});
 assert.deepEqual(final.spellcasting.before.shared,{effectiveCasterLevel:5,slots:[4,3,2,0,0,0,0,0,0]});
 assert.deepEqual(final.spellcasting.before.pact,{circle:2,count:2});
 const file=view.exportActive('with-multiclass');
 assert.equal(file.schemaVersion,21);
 for(const change of [
  data=>data.schemaVersion=17,
  data=>delete data.classGraph.subclasses.find(row=>row.classKey===rogue).eventKey,
  data=>data.classGraph.eventReviews.find(row=>row.eventKey===command.mutationId).review.nativeSubclassChoice.warnings=[],
 ]){
  const modified=structuredClone(file);
  change(modified);
  assert.throws(()=>parseMulticlassTransfer(modified),{status:422});
 }
 const origins=view.read().multiclassProfile.subclassOrigins;
 const restored=view.importActive(mutation(view,{destination:'new-campaign',file}));
 assert.deepEqual(restored.multiclassProfile.subclassOrigins,origins);
 const transferred=view.multiclassPlan({characterId:restored.context.characterId,expectedRevision:restored.revision,
  selection:{kind:'raise',classKey:'profile-wizard'}}).plan;
 assert.deepEqual(transferred.spellcasting.before,final.spellcasting.before);
});

test('archetype preview keeps the manual notice until reviewed options are available',async t=>{
 const fixture=configure(t,{legacy:false});
 const {store,view,context}=fixture,characterId=context.characterId;
 const {transport}=await nativeSubclassTransport(t,{...fixture,characterId});
 const classKey='profile-rogue',subclassId='rogue-arcane-trickster';
 view.saveCharacterSheet(mutation(view,{characterId,sheet:{...sheet,className:'wizard/rogue',level:5,counters:[]}}));
 view.confirmMulticlass(mutation(view,{version:1,characterId,firstClassId:'wizard',classes:[
  {classId:'wizard',level:3},{classId:'rogue',level:2},
 ]}));
 const quote=async fields=>(await transport.multiclassPlan(view.read().revision,{kind:'raise',classKey,...fields})).plan;
 assert.deepEqual((await quote({})).nativeSubclass.warnings,['subclass-unconfirmed']);
 const unloaded=await quote({subclassId});
 assert.deepEqual(unloaded.nativeSubclass.warnings,['subclass-spell-choices-manual']);
 assert.ok(unloaded.spellChoices.learning.every(group=>!group.options.length));

 const revision=view.read().revision;
 store.catalog.installBundled({version:store.catalog.previewBundled().version});
 const loaded=await quote({subclassId});
 assert.equal(view.read().revision,revision);
 assert.deepEqual(loaded.nativeSubclass.warnings,[]);
 assert.ok(loaded.spellChoices.learning.some(group=>group.options.length));
 assert.deepEqual((await quote({})).nativeSubclass.warnings,['subclass-unconfirmed']);
});

test('confirmed baseline archetypes offer their next level choices without inventing acquisition history',async t=>{
 const fixture=nativeSubclassFixture(t);
 const {view,characterId}=fixture;
 const {transport}=await nativeSubclassTransport(t,fixture);
 const knight='profile-fighter',trickster='profile-rogue';
 const knightId='fighter-eldritch-knight',tricksterId='rogue-arcane-trickster';
 const shield='srd51:2014:spell:shield',charm='srd51:2014:spell:charm-person';
 view.saveCharacterSheet(mutation(view,{characterId,sheet:{...sheet,className:'fighter/rogue/wizard',level:9,counters:[]}}));
 view.confirmMulticlass(mutation(view,{version:1,characterId,firstClassId:'fighter',classes:[
  {classId:'fighter',level:3,subclassId:knightId},{classId:'rogue',level:3,subclassId:tricksterId},
  {classId:'wizard',level:3},
 ]}));
 const quote=async classKey=>(await transport.multiclassPlan(view.read().revision,{kind:'raise',classKey})).plan;
 const raise=(classKey,fields)=>raiseRequest(view,{classKey,choice:{kind:'manual'},...fields});
 const starting=view.exportActive('with-multiclass');
 assert.deepEqual(starting.classGraph.events,[]);
 const wizard=await transport.sendMulticlass(JSON.stringify(raise('profile-wizard',{})),'raise');
 assert.equal(wizard.multiclassRaise.review.nativeSubclassChoice,undefined);
 for(const [key,subclassId,catalogId] of [[knight,knightId,shield],[trickster,tricksterId,charm]]){
  const before=view.read(),plan=await quote(key);
  assert.equal(plan.nativeSubclass.selectedId,subclassId);
  const known=plan.spellChoices.learning.find(group=>group.kind==='known-spells');
  assert.equal(known.count,1);
  assert.equal(known.maximumCircle,1);
  assert.ok(known.options.some(row=>row.catalogId===catalogId));
  assert.equal(plan.nativeSubclass.warnings.includes('subclass-spell-choices-manual'),false);
  assert.equal(view.read().revision,before.revision);

  assert.equal(plan.nativeSubclass.learningSubclassId,subclassId);
  const request=JSON.stringify(raise(key,{subclassId:plan.nativeSubclass.learningSubclassId,
   spellSelections:{'known-spells':[catalogId]},
  }));
  const saved=await transport.sendMulticlass(request,'raise');
  assert.equal(saved.multiclassRaise.classLevel,4);
  const review=saved.multiclassRaise.review;
  assert.equal(review.nativeSubclassChoice.subclassId,subclassId);
  assert.equal(review.nativeSubclassChoice.newlyConfirmed,false);
  assert.ok(review.classLearning.some(group=>group.choices.some(row=>row.catalogId===catalogId)));
  assert.equal(saved.multiclassProfile.subclassOrigins.find(row=>row.classKey===key).eventKey,undefined);
  assert.equal((await transport.sendMulticlass(request,'raise')).replayed,true);
  assert.equal((await quote(key)).spellChoices.replacement.maximumCircle,1);
 }
 const file=view.exportActive('with-multiclass');
 assert.equal(file.schemaVersion,23);
 assert.equal(file.classGraph.events.length,3);
 assert.deepEqual(file.classGraph.subclasses,starting.classGraph.subclasses);
 assert.equal(parseMulticlassTransfer(file).graph.eventReviews.length,3);
 const sources=view.read().multiclassProfile.spellSources;
 const imported=view.importActive(mutation(view,{destination:'new-campaign',file}));
 assert.deepEqual(imported.multiclassProfile.spellSources,sources);
});

test('confirmed third-caster cantrip choices follow own class levels and retain addressed sources',async t=>{
 const fixture=nativeSubclassFixture(t);
 const {view,db,characterId}=fixture;
 const {transport}=await nativeSubclassTransport(t,fixture);
 const spell=name=>'srd51:2014:spell:'+name;
 const [mageHand,fireBolt,minorIllusion,light]=['mage-hand','fire-bolt','minor-illusion','light'].map(spell);
 view.saveCharacterSheet(mutation(view,{characterId,sheet:{...sheet,className:'wizard',level:3,counters:[]}}));
 view.confirmMulticlass(mutation(view,{version:1,characterId,classes:[{classId:'wizard',level:3}],firstClassId:'wizard'}));
 const enter=(classId,selections=[])=>view.enterMulticlass(entryRequest(view,{classId,selections})).multiclassEntry.classKey;
 const request=(classKey,fields={})=>raiseRequest(view,{classKey,choice:{kind:'manual'},...fields});
 const raise=(classKey,fields)=>transport.sendMulticlass(JSON.stringify(request(classKey,fields)),'raise');
 const quote=async (classKey,fields)=>(await transport.multiclassPlan(view.read().revision,{kind:'raise',classKey,...fields})).plan;

 const fighter=enter('fighter');
 const knight={subclassId:'fighter-eldritch-knight'};
 assert.equal((await quote(fighter,knight)).spellChoices?.learning,undefined);
 await raise(fighter,knight);
 const olderFile=view.exportActive('with-multiclass');
 assert.equal(olderFile.schemaVersion,21);
 await raise('profile-wizard',{spellSelections:{cantrips:[mageHand]}});
 assert.equal(view.read().multiclassProfile.spellSources.some(row=>row.classKey===fighter),false);
 const [fighterChoices]=(await quote(fighter,{})).spellChoices.learning;
 assert.equal(fighterChoices.count,2);
 assert.equal(fighterChoices.maximumCircle,0);
 assert.equal(fighterChoices.requiredSpellId,undefined);
 assert.ok([fireBolt,minorIllusion].every(id=>fighterChoices.options.some(row=>row.catalogId===id)));
 const knightSaved=await raise(fighter,{spellSelections:{cantrips:[fireBolt,minorIllusion]}});
 assert.deepEqual(knightSaved.multiclassRaise.review.classLearning[0].warnings,[]);
 assert.equal(marker(db).version,36);
 assert.equal(view.exportActive('with-multiclass').schemaVersion,22);

 const rogue=enter('rogue',[{kind:'skill',id:'stealth'}]);
 const trickster={subclassId:'rogue-arcane-trickster'};
 await raise(rogue,{});
 const [rogueChoices]=(await quote(rogue,trickster)).spellChoices.learning;
 assert.equal(rogueChoices.count,3);
 assert.equal(rogueChoices.requiredSpellId,mageHand);
 for(const id of [mageHand,fireBolt,minorIllusion]){
  assert.equal(rogueChoices.options.find(row=>row.catalogId===id).alreadyInCabinet,true);
 }
 const command=request(rogue,{...trickster,spellSelections:{cantrips:[mageHand,fireBolt,light]}});
 const learned=await transport.sendMulticlass(JSON.stringify(command),'raise');
 assert.deepEqual(learned.multiclassRaise.review.classLearning[0].warnings,[]);
 const retry=await transport.sendMulticlass(JSON.stringify(command),'raise');
 assert.equal(retry.replayed,true);
 assert.deepEqual(retry.multiclassRaise,learned.multiclassRaise);

 const origins=(id)=>view.read().multiclassProfile.spellSources.filter(row=>row.catalogId===id).map(row=>row.classKey).sort();
 assert.deepEqual(origins(mageHand),['profile-wizard',rogue].sort());
 assert.deepEqual(origins(fireBolt),[fighter,rogue].sort());
 for(let after=4;after<=9;after++){
  assert.equal((await quote(rogue,{})).spellChoices?.learning?.some(group=>group.kind==='cantrips')??false,false);
  await raise(rogue,{});
 }
 const [tenth]=(await quote(rogue,{})).spellChoices.learning;
 assert.equal(tenth.count,1);
 assert.equal(tenth.requiredSpellId,undefined);
 assert.equal(tenth.options.some(row=>row.catalogId===mageHand),false);
 assert.equal(tenth.options.find(row=>row.catalogId===minorIllusion).alreadyInCabinet,true);
 await raise(rogue,{spellSelections:{cantrips:[minorIllusion]}});

 const file=view.exportActive('with-multiclass');
 assert.equal(file.schemaVersion,22);
 assert.equal(parseMulticlassTransfer(olderFile).graph.subclasses[0].subclassId,knight.subclassId);
 assert.throws(()=>parseMulticlassTransfer({...file,schemaVersion:21}),{status:422});
 const tampered=structuredClone(file);
 tampered.classGraph.eventReviews.find(row=>row.eventKey===command.mutationId).review.classLearning[0].warnings.push('required-cantrip-missing');
 assert.throws(()=>parseMulticlassTransfer(tampered),{status:422});
 const before=view.read().multiclassProfile.spellSources;
 const restored=view.importActive(mutation(view,{destination:'new-campaign',file}));
 assert.deepEqual(restored.multiclassProfile.spellSources,before);
 assert.equal(view.exportActive('with-multiclass').schemaVersion,22);
});

test('reviewed archetypes choose own spell circles and preserve the unrestricted source through replacement',async t=>{
 const fixture=nativeSubclassFixture(t);
 const {view,db,characterId}=fixture;
 installExpandedWizardExamples(fixture.store);
 const {call,transport}=await nativeSubclassTransport(t,fixture);
 const spell=name=>'srd51:2014:spell:'+name;
 const [charm,disguise,image,shield,mageArmor,magicMissile,alarm,fireball,sleep]=
  ['charm-person','disguise-self','silent-image','shield','mage-armor','magic-missile','alarm','fireball','sleep'].map(spell);
 view.saveCharacterSheet(mutation(view,{characterId,sheet:{...sheet,className:'wizard',level:6,counters:[]}}));
 view.confirmMulticlass(mutation(view,{version:1,characterId,classes:[{classId:'wizard',level:6}],firstClassId:'wizard'}));
 const enter=(classId,selections=[])=>view.enterMulticlass(entryRequest(view,{classId,selections})).multiclassEntry.classKey;
 const request=(classKey,fields={})=>raiseRequest(view,{classKey,choice:{kind:'manual'},...fields});
 const raise=(classKey,fields)=>transport.sendMulticlass(JSON.stringify(request(classKey,fields)),'raise');
 const quote=async (classKey,fields)=>(await transport.multiclassPlan(view.read().revision,{kind:'raise',classKey,...fields})).plan;
 const rogue=enter('rogue',[{kind:'skill',id:'stealth'}]);
 const trickster={subclassId:'rogue-arcane-trickster'};
 assert.equal((await quote(rogue,trickster)).spellChoices?.learning,undefined);
 await raise(rogue,{});
 await raise('profile-wizard',{bookSelections:[image,sleep]});
 const start=await quote(rogue,trickster);
 const options=start.spellChoices.learning;
 const restricted=options.find(group=>group.kind==='known-spells');
 const unrestricted=options.find(group=>group.kind==='unrestricted-spells');
 const absorb='eepc:2014:spell:absorb-elements',shadowBlade='legacy:2014:spell:shadow-blade';
 assert.deepEqual(restricted.allowedSchools,['enchantment','illusion']);
 assert.equal(restricted.scope,'wizard-2014');
 assert.ok(options.find(group=>group.kind==='cantrips').options.some(row=>row.catalogId==='eepc:2014:spell:shape-water'));
 assert.ok(restricted.options.length>0&&restricted.options.every(row=>restricted.allowedSchools.includes(row.school)));
 assert.ok(!restricted.options.some(row=>row.catalogId===shield||row.catalogId===absorb));
 assert.equal(unrestricted.options.find(row=>row.catalogId===absorb).school,'abjuration');
 const legacyPreview=await call('/api/class-advancement/multiclass-plan?'+new URLSearchParams({
  version:'1',characterId,expectedRevision:String(view.read().revision),kind:'raise',classKey:rogue,subclassId:trickster.subclassId,
 }),{headers:{'X-Skaz-View':windowName,'X-Skaz-Identity':player,'X-Skaz-Client':'local-v1'}});
 assert.equal(legacyPreview.status,200,await legacyPreview.clone().text());
 const legacyGroups=(await legacyPreview.json()).plan.spellChoices.learning;
 assert.ok(legacyGroups.every(group=>group.scope==='srd51'&&group.options.every(row=>row.catalogId.startsWith('srd51:'))));
 assert.ok(!unrestricted.options.some(row=>row.catalogId===shadowBlade||row.catalogId===spell('augury')));
 assert.deepEqual([restricted.count,unrestricted.count], [2,1]);
 assert.equal(restricted.maximumCircle,1);
 assert.equal(unrestricted.maximumCircle,1);
 assert.ok(start.spellcasting.after.shared.slots[3]>0);
 assert.equal(unrestricted.options.find(row=>row.catalogId===image).alreadyInCabinet,true);
 assert.equal(unrestricted.options.find(row=>row.catalogId===image).school,'illusion');
 const entry=view.read().spellbook.find(row=>row.catalogId===image).entry;
 const update=db.prepare('UPDATE character_spells SET entry_json=? WHERE character_id=? AND catalog_id=?');
 update.run(JSON.stringify({...entry,text:entry.text+' Личная правка.'}),characterId,image);
 try {
  const personal=(await quote(rogue,trickster)).spellChoices.learning.find(group=>group.kind==='unrestricted-spells');
  assert.ok(!personal.options.some(row=>row.catalogId===image));
  assert.equal(personal.missing,unrestricted.missing+1);
 } finally {
  update.run(JSON.stringify(entry),characterId,image);
 }
 assert.equal(restricted.options.some(row=>row.catalogId===fireball),false);
 const both={...trickster,spellSelections:{'known-spells':[charm,disguise],'unrestricted-spells':[image]}};
 const before=view.read().revision;
 assert.throws(()=>view.raiseMulticlass(request(rogue,{...both,spellSelections:{...both.spellSelections,'unrestricted-spells':[charm]}})),{status:422});
 assert.equal(view.read().revision,before);
 const third=await raise(rogue,both);
 assert.equal(marker(db).version,37);
 const free=third.multiclassRaise.review.classLearning.find(group=>group.kind==='unrestricted-spells');
 assert.deepEqual(free.warnings,[]);
 assert.equal(free.choices[0].school,'illusion');
 assert.equal(view.exportActive('with-multiclass').schemaVersion,23);
 assert.equal(view.read().multiclassProfile.spellSources.filter(row=>row.catalogId===image).length,2);

 const source=(catalogId,kind,plan)=>plan.spellChoices.replacement.fromOptions.find(row=>row.catalogId===catalogId&&row.schoolScope===kind);
 const fourthPlan=await quote(rogue,{});
 const imageSource=source(image,'unrestricted',fourthPlan);
 const restrictedSource=source(disguise,'restricted',fourthPlan);
 assert.ok(imageSource&&restrictedSource);
 const fourthCommand=request(rogue,{
  spellSelections:{'known-spells':[magicMissile]},
  spellReplacement:{catalogId:image,sourceKey:imageSource.sourceKey,newCatalogId:shield},
 });
 const fourth=await transport.sendMulticlass(JSON.stringify(fourthCommand),'raise');
 const a=fourth.multiclassRaise.review.classLearning;
 assert.equal(a.find(group=>group.kind==='replace-known-spell').schoolScope,'unrestricted');
 assert.deepEqual(a.find(group=>group.kind==='replace-known-spell').choices[0].warnings,[]);
 assert.deepEqual(a.find(group=>group.kind==='known-spells').choices[0].warnings,['outside-archetype-schools']);
 const schoolWarningRow=fourth.multiclassProfile.spellWarnings.find(row=>row.catalogId===magicMissile&&row.codes.includes('outside-archetype-schools'));
 assert.ok(schoolWarningRow);
 assert.ok(!fourth.multiclassProfile.spellWarnings.some(row=>row.catalogId===shield));
 const retry=await transport.sendMulticlass(JSON.stringify(fourthCommand),'raise');
 assert.equal(retry.replayed,true);
 assert.deepEqual(retry.multiclassRaise,fourth.multiclassRaise);
 assert.deepEqual(view.read().multiclassProfile.spellSources.filter(row=>row.catalogId===image).map(row=>row.classKey),['profile-wizard']);

 const shieldSource=source(shield,'unrestricted',await quote(rogue,{}));
 const fifth=await raise(rogue,{spellReplacement:{catalogId:shield,sourceKey:shieldSource.sourceKey,newCatalogId:mageArmor}});
 const fifthGroup=fifth.multiclassRaise.review.classLearning[0];
 assert.equal(fifthGroup.schoolScope,'unrestricted');
 assert.deepEqual(fifthGroup.choices[0].warnings,[]);
 const sixth=await raise(rogue,{spellReplacement:{catalogId:disguise,sourceKey:restrictedSource.sourceKey,newCatalogId:alarm}});
 const sixthGroup=sixth.multiclassRaise.review.classLearning[0];
 assert.equal(sixthGroup.schoolScope,'restricted');
 assert.deepEqual(sixthGroup.choices[0].warnings,['outside-archetype-schools']);
 const seventhPlan=await quote(rogue,{});
 const seventhChoices=seventhPlan.spellChoices.learning[0];
 assert.equal(seventhChoices.maximumCircle,2);
 assert.equal(seventhChoices.options.find(row=>row.catalogId===shadowBlade).school,'illusion');
 assert.equal(seventhChoices.options.some(row=>row.catalogId===fireball),false);
 assert.ok(seventhPlan.spellChoices.replacement.options.some(row=>row.catalogId===absorb));
 const releaseCharm=source(charm,'restricted',seventhPlan);
 const seventh=await raise(rogue,{spellSelections:{'known-spells':[fireball]},
  spellReplacement:{catalogId:charm,sourceKey:releaseCharm.sourceKey,newCatalogId:shadowBlade}});
 assert.deepEqual(seventh.multiclassRaise.review.classLearning[0].choices[0].warnings,
  ['above-own-class-circle','outside-archetype-schools']);
 const supplemental=seventh.multiclassRaise.review.classLearning.find(group=>group.kind==='replace-known-spell');
 assert.equal(supplemental.choices[0].catalogId,shadowBlade);
 assert.deepEqual(supplemental.choices[0].warnings,[]);

 const file=view.exportActive('with-multiclass');
 assert.equal(file.schemaVersion,23);
 assert.throws(()=>parseMulticlassTransfer({...file,schemaVersion:22}),{status:422});
 const scopes=structuredClone(file);
 scopes.classGraph.eventReviews.find(row=>row.eventKey===fourthCommand.mutationId).review.classLearning
  .find(group=>group.kind==='replace-known-spell').schoolScope='restricted';
 assert.throws(()=>parseMulticlassTransfer(scopes),{status:422});
 const schools=structuredClone(file);
 schools.classGraph.eventReviews.find(row=>row.review.classLearning?.some(group=>group.kind==='unrestricted-spells'))
  .review.classLearning.find(group=>group.kind==='unrestricted-spells').choices[0].school='divination';
 assert.throws(()=>parseMulticlassTransfer(schools),{status:422});
 const sources=view.read().multiclassProfile.spellSources;
 const restored=view.importActive(mutation(view,{destination:'new-campaign',file}));
 assert.deepEqual(restored.multiclassProfile.spellSources,sources);
 const restoredPlan=view.multiclassPlan({
  characterId:restored.context.characterId,expectedRevision:restored.revision,selection:{kind:'raise',classKey:rogue},
 }).plan;
 const approved=view.saveMulticlassSpellSource(mutation(view,{version:1,characterId:restored.context.characterId,
  catalogId:magicMissile,classKey:rogue,sourceKey:schoolWarningRow.sourceKey,state:'known',
  agreement:{note:'Изучено с согласия мастера'},
 }));
 assert.equal(approved.multiclassProfile.spellAgreements[0].scope.school.origin,'restricted');
 assert.equal(approved.multiclassProfile.spellAgreements[0].applies,true);
 const combined=view.exportActive('with-multiclass');
 assert.equal(combined.schemaVersion,24);
 assert.throws(()=>parseMulticlassTransfer({...combined,schemaVersion:23}),{status:422});
 assert.deepEqual(parseMulticlassTransfer(combined).graph.eventReviews,parseMulticlassTransfer(file).graph.eventReviews);
 assert.ok(source(mageArmor,'unrestricted',restoredPlan));
 const eighthChoices=restoredPlan.spellChoices.learning[0];
 assert.equal(eighthChoices.kind,'unrestricted-spells');
 assert.equal(eighthChoices.maximumCircle,2);
});

test('third caster school grants match the 2014 table at every own level',()=>{
 for(const [classId,subclassId,allowedSchools] of [
  ['fighter','fighter-eldritch-knight',['abjuration','evocation']],
  ['rogue','rogue-arcane-trickster',['enchantment','illusion']],
 ]){
  const steps=Array.from({length:20},(_,before)=>{
   const after=before+1,rules=classLearningRules(classId,{before,after},subclassId);
   const restricted=rules.find(rule=>rule.kind==='known-spells');
   const unrestricted=rules.find(rule=>rule.kind==='unrestricted-spells');
   if(restricted)assert.deepEqual(restricted.allowedSchools,allowedSchools);
   if(unrestricted)assert.equal(unrestricted.allowedSchools,undefined);
   return [after,restricted?.count??0,unrestricted?.count??0,restricted?.maximumCircle??unrestricted?.maximumCircle??0];
  }).filter(([,restricted,unrestricted])=>restricted||unrestricted);
  const cumulative=Array.from({length:18},(_,index)=>{
   const [row]=projectArchetypeKnowledge([{key:classId,classId,subclassId,level:index+3,confirmed:1}],[]);
   return [row.spells.limit,row.cantrips.limit];
  });
  assert.deepEqual(cumulative.map(([spells])=>spells),[3,4,4,4,5,6,6,7,8,8,9,10,10,11,11,11,12,13]);
  assert.deepEqual(cumulative.map(([,cantrips])=>cantrips),
   Array.from({length:18},(_,index)=>(classId==='rogue'?3:2)+Number(index>=7)));
  assert.deepEqual(steps,[
   [3,2,1,1],[4,1,0,1],[7,1,0,2],[8,0,1,2],[10,1,0,2],[11,1,0,2],
   [13,1,0,3],[14,0,1,3],[16,1,0,3],[19,1,0,4],[20,0,1,4],
  ]);
 }
});

test('linked Draconic Resilience continues only on Sorcerer levels and respects manual HP',async t=>{
 const fixture=configure(t,{legacy:false});
 const {store,view,context}=fixture,characterId=context.characterId;
 store.catalog.installBundled({version:store.catalog.previewBundled().version});
 const {transport}=await nativeSubclassTransport(t,{...fixture,characterId});
 prepareDraconic(view,2,{installCatalog:false});
 const base=view.read();
 view.linkMulticlass(mutation(view,{version:1,characterId,classId:'sorcerer',confirmed:true}));
 const entered=view.enterMulticlass(entryRequest(view,{classId:'wizard',selections:[]}));
 assert.equal(entered.state.maxHp-base.state.maxHp,6);
 const classKey='legacy-sorcerer';
 const wizard=entered.multiclassProfile.classes.find(row=>row.classId==='wizard').key;
 const request=(key,hitPoints={kind:'fixed'})=>raiseRequest(view,{classKey:key,hitPoints,choice:{kind:'manual'}});
 const forecast=(await transport.multiclassPlan(entered.revision,{kind:'raise',classKey})).plan;
 assert.equal(forecast.hitPoints.maximumDelta,7);
 assert.equal(forecast.hitPoints.draconicResilience,1);
 const command=JSON.stringify(request(classKey));
 const third=await transport.sendMulticlass(command,'raise');
 assert.equal(third.state.maxHp,entered.state.maxHp+7);
 assert.equal(third.state.hp,entered.state.hp);
 assert.deepEqual(third.characterStats,entered.characterStats);
 assert.equal((await transport.sendMulticlass(command,'raise')).replayed,true);
 const wizardPlan=(await transport.multiclassPlan(third.revision,{kind:'raise',classKey:wizard})).plan;
 assert.equal(wizardPlan.hitPoints.maximumDelta,6);
 assert.equal(wizardPlan.hitPoints.draconicResilience,undefined);
 const rolled=view.raiseMulticlass(request(classKey,{kind:'roll',value:2}));
 assert.equal(rolled.state.maxHp,third.state.maxHp+5);
 const file=view.exportActive('with-multiclass');
 const recovered=view.importActive(mutation(view,{destination:'new-campaign',file}));
 assert.equal(recovered.state.maxHp,rolled.state.maxHp);
 const next=view.multiclassPlan({characterId:recovered.context.characterId,expectedRevision:recovered.revision,
  selection:{kind:'raise',classKey}}).plan;
 assert.equal(next.hitPoints.maximumDelta,7);
 const manual=view.raiseMulticlass(request(classKey,{kind:'manual',maximum:73}));
 assert.equal(manual.state.maxHp,73);
 assert.equal(manual.state.hp,entered.state.hp);
});

test('Sorcerer knowledge counts confirmed Draconic study separately from Wizard sources',async t=>{
 const fixture=configure(t,{legacy:false});
 const {store,view,context}=fixture,characterId=context.characterId;
 store.catalog.installBundled({version:store.catalog.previewBundled().version});
 const {transport}=await nativeSubclassTransport(t,{...fixture,characterId});
 prepareDraconic(view,2,{installCatalog:false});
 const original=view.read().advancement.spells[0].catalogId;
 const sorcerer='legacy-sorcerer',spell=name=>'srd51:2014:spell:'+name;
 view.linkMulticlass(mutation(view,{version:1,characterId,classId:'sorcerer',confirmed:true}));
 const entered=view.enterMulticlass(entryRequest(view,{classId:'wizard',selections:[]}));
 const wizard=entered.multiclassProfile.classes.find(row=>row.classId==='wizard').key;
 const counts=state=>state.multiclassProfile.spellKnowledge;
 const expected=(count,limit,overLimit,cantrips,unconfirmed)=>[{classKey:sorcerer,spells:{count,limit,overLimit},
  cantrips:{count:cantrips,limit:4,overLimit:0},unconfirmed}];
 assert.deepEqual(counts(entered),expected(1,3,0,0,0));
 const set=(catalogId,classKey=sorcerer,state='known')=>view.saveMulticlassSpellSource(mutation(view,{
  version:1,characterId,catalogId,classKey,sourceKey:null,state,
 }));
 set(original);
 set(original,wizard,'prepared');
 set(spell('fire-bolt'));
 set(spell('sleep'),sorcerer,'book');
 for(const id of ['shield','magic-missile','mage-armor','burning-hands'].map(spell).filter(id=>id!==original).slice(0,3))set(id);
 const four=set(spell('augury'));
 assert.deepEqual(counts(four),expected(4,3,1,1,1));
 const plan=(await transport.multiclassPlan(four.revision,{kind:'raise',classKey:sorcerer})).plan;
 assert.equal(plan.spellcasting.before.classCircles.sorcerer,1);
 assert.equal(plan.spellcasting.before.shared.slots[1],2);
 assert.equal(plan.spellcasting.after.classCircles.sorcerer,2);
 assert.deepEqual(structuredClone(plan.spellChoices.knowledge),{
  before:expected(4,3,1,1,1),after:expected(4,4,null,1,1),
 });
 const command=JSON.stringify(raiseRequest(view,{classKey:sorcerer,choice:{kind:'manual'},
  spellSelections:{'known-spells':[spell('mirror-image')]}}));
 const advanced=await transport.sendMulticlass(command,'raise');
 assert.deepEqual(counts(advanced),expected(5,4,1,1,1));
 assert.equal((await transport.sendMulticlass(command,'raise')).replayed,true);
 assert.deepEqual(counts(view.importActive(mutation(view,{destination:'new-campaign',file:view.exportActive('with-multiclass')}))),
  expected(5,4,1,1,1));
});

test('Sorcerer subclass uncertainty does not erase explicit ordinary study',()=>{
 const classKey='profile-sorcerer',classId='sorcerer',level=3,eventKey='recorded-sorcerer-step';
 const classes=[{key:classKey,classId,level,confirmed:1}];
 const choose=(catalogId,spellLevel,sourceKey)=>({catalogId:'srd51:2014:spell:'+catalogId,classKey,
  sourceKey,state:'known',spellLevel});
 const known=choose('mirror-image',2,'class-learned-v11-'+eventKey);
 const sources=[known,choose('charm-person',1,'manual'),choose('light',0,'manual')];
 const graph={classes,events:[{classKey,key:eventKey}],eventReviews:[{eventKey,review:{classLearning:[{
  kind:'known-spells',choices:[{catalogId:known.catalogId,sourceKey:known.sourceKey,level:2,reviewed:true,warnings:[]}],
 }]}}]};
 assert.deepEqual(projectSpellKnowledge(classes,sources,graph,{advancement:null,spellbook:sources}),[
  {classKey,spells:{count:1,limit:4,overLimit:0},cantrips:{count:0,limit:4,overLimit:0},unconfirmed:2},
 ]);
});

test('Ranger knowledge retains a linked study receipt when a manual source hides its projection',async t=>{
 const fixture=configure(t,{legacy:false});
 const {store,view,context,db}=fixture,characterId=context.characterId;
 store.catalog.installBundled({version:store.catalog.previewBundled().version});
 const {call,transport}=await nativeSubclassTransport(t,{...fixture,characterId});
 const spell=name=>'srd51:2014:spell:'+name;
 const speak=spell('speak-with-animals'),classKey='legacy-ranger';
 view.saveCharacterSheet(mutation(view,{characterId,sheet:{...sheet,className:'ranger',level:1,counters:[]}}));
 function advance(fromLevel,choices){
  const level=previewClassLevel({classId:'ranger',fromLevel,toLevel:fromLevel+1,
   constitution:templateStats.abilities.con});
  return view.advanceCharacter(mutation(view,{characterId,classId:'ranger',fromLevel,hpMethod:'fixed',hpRoll:null,
   choices,reviewedFeatures:level.requiresFeatureReview}));
 }
 advance(1,{'ranger:2:fighting-style':['archery'],'ranger:2:known-spells':[speak,spell('goodberry')]});
 advance(2,{'ranger:3:subclass':{id:'ranger-hunter',optionId:'colossus-slayer'},
  'ranger:3:known-spells':[spell('cure-wounds')]});
 view.linkMulticlass(mutation(view,{version:1,characterId,classId:'ranger',confirmed:true}));
 const entered=view.enterMulticlass(entryRequest(view,{classId:'wizard',selections:[]}));
 const expected=[{classKey,spells:{count:3,limit:3,overLimit:0},cantrips:null,unconfirmed:0}];
 assert.deepEqual(entered.multiclassProfile.spellKnowledge,expected);
 const card=entered.spellbook.find(row=>row.catalogId===speak).entry;
 const changeCard=db.prepare('UPDATE character_spells SET entry_json=? WHERE character_id=? AND catalog_id=?');
 changeCard.run(JSON.stringify({...card,text:card.text+' Личная формулировка.'}),characterId,speak);
 assert.deepEqual(view.read().multiclassProfile.spellKnowledge,[
  {classKey,spells:{count:2,limit:3,overLimit:0},cantrips:null,unconfirmed:1},
 ]);
 changeCard.run(JSON.stringify(card),characterId,speak);
 const response=await call('/api/class-advancement/multiclass-spell-source',{
  method:'POST',headers:{'Content-Type':'application/json','X-Skaz-View':windowName,'X-Skaz-Identity':player,
   'X-Skaz-Client':'local-v1'},
  body:JSON.stringify(mutation(view,{version:1,characterId,catalogId:speak,classKey,sourceKey:null,state:'known'})),
 });
 assert.equal(response.status,200,await response.clone().text());
 const saved=await response.json();
 assert.deepEqual(saved.multiclassProfile.spellKnowledge,expected);
 const {plan}=await transport.multiclassPlan(saved.revision,{kind:'raise',classKey});
 assert.deepEqual(structuredClone(plan.spellChoices.knowledge),{before:expected,after:expected});
 const file=view.exportActive('with-multiclass');
 assert.deepEqual(view.importActive(mutation(view,{destination:'new-campaign',file})).multiclassProfile.spellKnowledge,
  expected);
});

test('Ranger knowledge uses only active study receipts and bounds a Fey Wanderer grant by its class',()=>{
 const classKey='legacy-ranger',speak='srd51:2014:spell:speak-with-animals',fey='legacy:2014:spell:summon-fey';
 const classes=[{key:classKey,classId:'ranger',level:11,confirmed:1}];
 const sources=[speak,fey].map(catalogId=>({catalogId,classKey,sourceKey:'manual',state:'known',spellLevel:1}));
 sources[1].spellLevel=3;
 const legacy={classId:'ranger',level:11,subclass:{id:'ranger-hunter'},
  spells:[{catalogId:speak,choiceId:'ranger:2:known-spells',acquiredLevel:2}]};
 const graph={classes,events:[{classKey,key:'replacement',heroAfter:11}],eventReviews:[]};
 const counts=(ledger,history=graph)=>projectSpellKnowledge(classes,sources,history,{advancement:ledger,spellbook:sources})
  .map(({spells:{count},unconfirmed})=>[count,unconfirmed]);
 assert.deepEqual(counts(null),[[0,2]]);
 assert.deepEqual(counts({...legacy,level:10}),[[0,2]]);
 assert.deepEqual(counts({...legacy,subclass:null}),[[1,1]]);
 assert.deepEqual(counts(legacy),[[2,0]]);
 const replaced={...graph,eventReviews:[{eventKey:'replacement',review:{
  classLearning:[{kind:'replace-known-spell',choices:[],replaces:{catalogId:speak}}],
 }}]};
 assert.deepEqual(counts(legacy,replaced),[[1,1]]);
});

test('Ranger knowledge separates ordinary study from ambiguous grants through a protected class step',async t=>{
 const fixture=nativeSubclassFixture(t);
 const {store,view,db,characterId}=fixture;
 const {transport}=await nativeSubclassTransport(t,fixture);
 const ranger='profile-ranger',wizard='profile-wizard';
 const spell=name=>'srd51:2014:spell:'+name;
 const beast='phb:2014:spell:beast-sense';
 const beastPack=JSON.parse(readFileSync(new URL('../catalog/phb-2014-spell-summaries-2-5.json',import.meta.url),'utf8'));
 store.catalog.importEntries({schemaVersion:1,entries:beastPack.entries.filter(row=>row.id===beast)},{apply:true,withBundledLinks:true});
 view.saveCharacterSheet(mutation(view,{characterId,sheet:{...sheet,className:'ranger/wizard',level:7,counters:[]}}));
 view.confirmMulticlass(mutation(view,{version:1,characterId,firstClassId:'ranger',classes:[
  {classId:'ranger',level:4},{classId:'wizard',level:3},
 ]}));
 const set=(catalogId,classKey=ranger,state='known')=>view.saveMulticlassSpellSource(mutation(view,{
  version:1,characterId,catalogId,classKey,state,sourceKey:null,
 }));
 const knowledge=snapshot=>snapshot.multiclassProfile.spellKnowledge;
 const totals=(count,limit,overLimit,unconfirmed)=>({classKey:ranger,spells:{count,limit,overLimit},cantrips:null,unconfirmed});
 for(const name of ['animal-friendship','cure-wounds','detect-magic'])set(spell(name));
 set(spell('detect-magic'),wizard,'prepared');
 set(spell('detect-magic'));
 set(spell('speak-with-animals')); // Ordinary Ranger spell, also a possible Primal Awareness grant.
 set(spell('charm-person')); // Possible subclass grant, without confirmed ordinary study.
 set(spell('mage-hand'));
 set(spell('goodberry'),ranger,'book');
 assert.deepEqual(knowledge(view.read()),[totals(3,3,null,2)]);
 const fourth=set(spell('goodberry'));
 assert.deepEqual(knowledge(fourth),[totals(4,3,1,2)]);
 const wizardPlan=(await transport.multiclassPlan(fourth.revision,{kind:'raise',classKey:wizard})).plan;
 assert.deepEqual(structuredClone(wizardPlan.spellChoices.knowledge.after),knowledge(fourth));
 const forecast=(await transport.multiclassPlan(fourth.revision,{kind:'raise',classKey:ranger})).plan;
 assert.equal(forecast.spellcasting.after.classCircles.ranger,2);
 assert.equal(forecast.spellcasting.after.shared.slots[2],2);
 assert.deepEqual(structuredClone(forecast.spellChoices.knowledge),{
  before:[totals(4,3,1,2)],after:[totals(4,4,null,2)],
 });
 assert.ok(forecast.spellChoices.learning[0].options.some(row=>row.catalogId===beast));
 view.saveCharacterStats(mutation(view,{characterId,stats:null}));
 const manual=(await transport.multiclassPlan(view.read().revision,{kind:'raise',classKey:ranger})).plan;
 assert.equal(manual.reason,'constitution-unconfirmed');
 assert.equal(manual.hitPoints,undefined);
 assert.deepEqual(manual.spellChoices.knowledge,forecast.spellChoices.knowledge);
 view.saveCharacterStats(mutation(view,{characterId,stats:fourth.characterStats}));
 const command=JSON.stringify(raiseRequest(view,{classKey:ranger,choice:{kind:'manual'},spellSelections:{'known-spells':[beast]}}));
 const advanced=await transport.sendMulticlass(command,'raise');
 assert.deepEqual(knowledge(advanced),[totals(5,4,1,2)]);
 assert.equal((await transport.sendMulticlass(command,'raise')).replayed,true);
 const file=view.exportActive('with-multiclass');
 assert.deepEqual(view.importActive(mutation(view,{destination:'new-campaign',file})).multiclassProfile.spellKnowledge,
  knowledge(advanced));
 const imported=view.read(),originalCard=imported.spellbook.find(row=>row.catalogId===beast).entry;
 db.prepare('UPDATE character_spells SET entry_json=? WHERE character_id=? AND catalog_id=?')
  .run(JSON.stringify({...originalCard,text:originalCard.text+' Личная формулировка.'}),imported.context.characterId,beast);
 assert.deepEqual(knowledge(view.read()),[totals(4,4,null,3)]);
});

test('protected knowledge counts each archetype by its own level and preserves manual over-limit sources',async t=>{
 const fixture=nativeSubclassFixture(t);
 const {view,db,characterId}=fixture;
 const {call,transport}=await nativeSubclassTransport(t,fixture);
 const knight='profile-fighter',trickster='profile-rogue',wizard='profile-wizard';
 const spell=name=>'srd51:2014:spell:'+name;
 const [shield,hands,missile,armor,light,frost,firebolt]=
  ['shield','burning-hands','magic-missile','mage-armor','light','ray-of-frost','fire-bolt'].map(spell);
 view.saveCharacterSheet(mutation(view,{characterId,sheet:{...sheet,className:'fighter/rogue/wizard',level:9,counters:[]}}));
 view.confirmMulticlass(mutation(view,{version:1,characterId,firstClassId:'fighter',classes:[
  {classId:'fighter',level:3,subclassId:'fighter-eldritch-knight'},
  {classId:'rogue',level:3,subclassId:'rogue-arcane-trickster'},{classId:'wizard',level:3},
 ]}));
 const headers={'Content-Type':'application/json','X-Skaz-View':windowName,'X-Skaz-Identity':player,'X-Skaz-Client':'local-v1'};
 const settings=(catalogId,classKey,extra={})=>mutation(view,{version:1,characterId,catalogId,classKey,
  sourceKey:null,state:'known',...extra});
 const write=async body=>{
  const response=await call('/api/class-advancement/multiclass-spell-source',{
   method:'POST',headers,body:JSON.stringify(body),
  });
  assert.equal(response.status,200,await response.clone().text());
  return response.json();
 };
 const counts=snapshot=>snapshot.multiclassProfile.spellKnowledge;
 const totals=(count,limit,overLimit=0)=>({count,limit,overLimit});
 for(const id of [shield,hands,missile])await write(settings(id,knight));
 await write(settings(shield,knight)); // A separate source for the same card still counts once.
 await write(settings(shield,wizard,{state:'prepared'}));
 await write(settings(shield,trickster));
 await write(settings(armor,knight,{state:'book'}));
 view.setSpell(mutation(view,{characterId,catalogId:spell('levitate'),status:'known'}));
 assert.deepEqual(counts(view.read()),[
  {classKey:knight,spells:totals(3,3),cantrips:totals(0,2),unconfirmed:0},
  {classKey:trickster,spells:totals(1,3),cantrips:totals(0,3),unconfirmed:0},
 ]);
 const fourth=settings(armor,knight);
 const saved=await write(fourth);
 assert.deepEqual(counts(saved)[0].spells,totals(4,3,1));
 const replay=await write(fourth);
 assert.equal(replay.replayed,true);
 assert.deepEqual(counts(replay),counts(saved));
 const sourceKey=saved.multiclassSpellSource.sourceKey;
 assert.deepEqual(counts(await write(settings(armor,knight,{sourceKey,state:'prepared'})))[0].spells,totals(4,3,1));
 assert.deepEqual(counts(await write(settings(armor,knight,{sourceKey,state:'always-prepared'})))[0].spells,totals(4,3,1));
 for(const id of [light,frost,firebolt])await write(settings(id,knight));
 assert.deepEqual(counts(view.read())[0],{classKey:knight,spells:totals(4,3,1),cantrips:totals(3,2,1),unconfirmed:0});
 const before=view.read();
 const {plan}=await transport.multiclassPlan(before.revision,{kind:'raise',classKey:knight});
 assert.equal(plan.mode,'review');
 const {knowledge}=plan.spellChoices;
 assert.deepEqual(structuredClone(knowledge.before),counts(before));
 assert.deepEqual(structuredClone(knowledge.after),[
  {classKey:knight,spells:totals(4,4),cantrips:totals(3,2,1),unconfirmed:0},
  {classKey:trickster,spells:totals(1,3),cantrips:totals(0,3),unconfirmed:0},
 ]);
 assert.equal(view.read().revision,before.revision);

 const file=view.exportActive('with-multiclass');
 assert.equal(Object.hasOwn(file,'spellKnowledge'),false);
 const restored=view.importActive(mutation(view,{destination:'new-campaign',file}));
 assert.deepEqual(counts(restored),counts(before));
 assert.deepEqual(view.exportActive('with-multiclass').classGraph.spells,file.classGraph.spells);

 const liveId=restored.context.characterId;
 const original=restored.spellbook.find(row=>row.catalogId===armor).entry;
 db.prepare('UPDATE character_spells SET entry_json=? WHERE character_id=? AND catalog_id=?')
  .run(JSON.stringify({...original,text:original.text+' Личная формулировка.'}),liveId,armor);
 const partial=view.read();
 assert.deepEqual(counts(partial)[0],{classKey:knight,spells:totals(3,3,null),cantrips:totals(3,2,1),unconfirmed:1});
 assert.deepEqual(counts(partial)[1],counts(before)[1]);
 assert.ok(partial.multiclassProfile.spellWarnings.some(row=>row.sourceKey===sourceKey&&
  row.codes.includes('spell-card-unconfirmed')));
});

test('archetype learning and replacement recognize an ordinary source after changing its status',async t=>{
 const fixture=nativeSubclassFixture(t);
 const {view,characterId}=fixture;
 const {transport}=await nativeSubclassTransport(t,fixture);
 const knight='profile-fighter',wizard='profile-wizard';
 const spell=name=>'srd51:2014:spell:'+name;
 const [shield,missile,hands,armor]=['shield','magic-missile','burning-hands','mage-armor'].map(spell);
 view.saveCharacterSheet(mutation(view,{characterId,sheet:{...sheet,className:'fighter/wizard',level:5,counters:[]}}));
 view.confirmMulticlass(mutation(view,{version:1,characterId,firstClassId:'fighter',classes:[
  {classId:'fighter',level:2},{classId:'wizard',level:3},
 ]}));
 const raise=fields=>raiseRequest(view,{classKey:knight,choice:{kind:'manual'},...fields});
 await transport.sendMulticlass(JSON.stringify(raise({subclassId:'fighter-eldritch-knight'})),'raise');
 const set=(catalogId,classKey,state)=>view.saveMulticlassSpellSource(mutation(view,{
  version:1,characterId,catalogId,classKey,sourceKey:null,state,
 })).multiclassSpellSource.sourceKey;
 const prepared=set(shield,knight,'prepared');
 set(missile,knight,'always-prepared');
 const duplicate=set(missile,knight,'known');
 const otherOrigin=set(hands,wizard,'known');
 set(armor,knight,'book');
 const quote=async ()=>(await transport.multiclassPlan(view.read().revision,{kind:'raise',classKey:knight})).plan.spellChoices;
 const initial=await quote();
 const options=initial.learning.find(group=>group.kind==='known-spells').options;
 assert.ok(!options.some(row=>row.catalogId===shield||row.catalogId===missile));
 assert.ok(options.some(row=>row.catalogId===hands&&row.alreadyInCabinet));
 assert.ok(options.some(row=>row.catalogId===armor&&row.alreadyInCabinet));
 assert.ok(initial.replacement.fromOptions.some(row=>row.catalogId===shield&&row.sourceKey===prepared));
 assert.ok(!initial.replacement.fromOptions.some(row=>row.catalogId===missile||row.catalogId===hands||row.catalogId===armor));
 const request=JSON.stringify(raise({spellSelections:{'known-spells':[shield]}}));
 const fourth=await transport.sendMulticlass(request,'raise');
 const sourceRows=(snapshot,id)=>snapshot.multiclassProfile.spellSources.filter(row=>row.catalogId===id);
 assert.deepEqual(sourceRows(fourth,shield),[{catalogId:shield,classKey:knight,sourceKey:prepared,state:'prepared'}]);
 const recorded=fourth.multiclassRaise.review.classLearning.find(group=>group.kind==='known-spells').choices[0];
 assert.equal(recorded.sourceKey,prepared);
 assert.deepEqual(structuredClone(recorded.warnings),['already-known']);
 assert.equal((await transport.sendMulticlass(request,'raise')).replayed,true);

 const ambiguous=raise({spellReplacement:{catalogId:missile,sourceKey:duplicate,newCatalogId:hands}});
 await assert.rejects(transport.sendMulticlass(JSON.stringify(ambiguous),'raise'),{status:409});
 assert.equal(view.read().revision,fourth.revision);
 const request2=raise({spellReplacement:{catalogId:shield,sourceKey:prepared,newCatalogId:hands}});
 const fifth=await transport.sendMulticlass(JSON.stringify(request2),'raise');
 assert.deepEqual(sourceRows(fifth,shield),[]);
 assert.deepEqual(sourceRows(fifth,hands).map(row=>row.classKey).sort(),[knight,wizard]);
 assert.ok(sourceRows(fifth,hands).some(row=>row.classKey===wizard&&row.sourceKey===otherOrigin));
 const file=view.exportActive('with-multiclass');
 assert.equal(file.schemaVersion,23);
 assert.equal(parseMulticlassTransfer(file).graph.spells.length,fifth.multiclassProfile.spellSources.length);
 const restored=view.importActive(mutation(view,{destination:'new-campaign',file}));
 assert.deepEqual(restored.multiclassProfile.spellSources,fifth.multiclassProfile.spellSources);
});

test('existing third-caster spell sources share school advice with the protected cast preview',async t=>{
 const fixture=nativeSubclassFixture(t);
 const {view,db,characterId}=fixture;
 const {call}=await nativeSubclassTransport(t,fixture);
 const shield='srd51:2014:spell:shield',charm='srd51:2014:spell:charm-person';
 const wizard='profile-wizard',rogue='profile-rogue';
 const shared={id:'shared-first',name:'Общие',current:3,max:4};
 view.saveCharacterSheet(mutation(view,{characterId,sheet:{...sheet,className:'wizard/rogue',level:6,counters:[shared]}}));
 view.confirmMulticlass(mutation(view,{version:1,characterId,firstClassId:'wizard',classes:[
  {classId:'wizard',level:3},{classId:'rogue',level:3,subclassId:'rogue-arcane-trickster'},
 ]}));
 view.bindMulticlassSlot(mutation(view,{version:1,characterId,pool:'shared',circle:1,counterId:shared.id}));
 const headers={'Content-Type':'application/json','X-Skaz-View':windowName,'X-Skaz-Identity':player,'X-Skaz-Client':'local-v1'};
 const responseJson=async response=>{
  assert.equal(response.status,200,await response.clone().text());
  return response.json();
 };
 const settings=(catalogId,classKey,extra={})=>mutation(view,{version:1,characterId,catalogId,classKey,
  sourceKey:null,state:'known',...extra});
 const write=async body=>responseJson(await call('/api/class-advancement/multiclass-spell-source',{
  method:'POST',headers,body:JSON.stringify(body),
 }));
 const quote=async (catalogId,sourceKey)=>responseJson(await call('/api/resources/multiclass-cast?'+new URLSearchParams({
  version:'1',characterId,expectedRevision:String(view.read().revision),catalogId,sourceKey,
 }),{headers}));
 const schoolWarning='archetype-school-origin-unconfirmed';
 const wizardSource=(await write(settings(shield,wizard,{state:'prepared'}))).multiclassSpellSource.sourceKey;
 const charmSource=(await write(settings(charm,rogue))).multiclassSpellSource.sourceKey;
 const saved=await write(settings(shield,rogue));
 const sourceKey=saved.multiclassSpellSource.sourceKey;
 assert.deepEqual(saved.multiclassProfile.spellWarnings,[{catalogId:shield,sourceKey,codes:[schoolWarning]}]);
 assert.equal((await quote(shield,wizardSource)).sourceWarnings,undefined);
 assert.equal((await quote(charm,charmSource)).sourceWarnings,undefined);
 const preview=await quote(shield,sourceKey);
 assert.deepEqual(preview.sourceWarnings,[schoolWarning]);
 assert.equal(preview.sourceWarningAccepted,false);
 assert.equal(preview.source.classKey,rogue);
 assert.notEqual(view.exportActive('with-multiclass').schemaVersion,24);

 const cost=preview.plan.options.find(row=>row.counterId===shared.id).cost;
 const snapshot=view.read(),command=Casting.prepare(snapshot,shield,cost);
 const applied=await responseJson(await call('/api/resources/change',{method:'POST',headers,body:JSON.stringify(
  mutation(view,{context:snapshot.context,resource:{kind:'cast',operation:'cast',command,classSource:sourceKey},
   delta:1,before:command.before,maximum:command.maximum})
 )}));
 assert.equal(applied.characterSheet.counters.find(row=>row.id===shared.id).current,2);
 assert.equal(applied.resourceReceipt.castingOrigin.source.classKey,rogue);

 const agreement={note:'Разрешено мастером вымышленной игры'};
 const request=settings(shield,rogue,{sourceKey,agreement});
 const agreed=await write(request);
 const record=agreed.multiclassProfile.spellAgreements[0];
 assert.equal(record.applies,true);
 assert.deepEqual(record.scope.school,{classId:'rogue',spellSchool:'abjuration',origin:'unconfirmed'});
 assert.equal((await quote(shield,sourceKey)).sourceWarningAccepted,true);
 assert.equal((await write(request)).replayed,true);
 assert.equal(marker(db).version,38);
 const file=view.exportActive('with-multiclass');
 assert.equal(file.schemaVersion,24);
 assert.throws(()=>parseMulticlassTransfer({...file,schemaVersion:22}),{status:422});
 for(const change of [
  edited=>edited.spellAgreements[0].agreement.scope.school.origin='unrestricted',
  edited=>edited.spellAgreements[0].agreement.scope.school.spellSchool='illusion',
  edited=>edited.spellAgreements[0].agreement.scope.codes=['outside-archetype-schools'],
  edited=>{
   edited.spellAgreements[0].sourceKey=wizardSource;
   edited.spellAgreements[0].agreement.scope.classKey=wizard;
  },
  edited=>delete edited.spellAgreements,
 ]){
  const edited=structuredClone(file);
  change(edited);
  assert.throws(()=>parseMulticlassTransfer(edited),{status:422});
 }
 const restored=view.importActive(mutation(view,{destination:'new-campaign',file}));
 assert.deepEqual(restored.multiclassProfile.spellAgreements,[record]);
 assert.deepEqual(restored.multiclassProfile.spellWarnings,saved.multiclassProfile.spellWarnings);
 const changed=view.saveMulticlassSpellSource(mutation(view,{
  ...settings(shield,rogue,{sourceKey,state:'prepared'}),characterId:restored.context.characterId,
 }));
 assert.equal(changed.multiclassProfile.spellAgreements[0].applies,false);
 const withStaleAgreement=view.exportActive('with-multiclass');
 assert.equal(withStaleAgreement.schemaVersion,24);
 const restoredStale=view.importActive(mutation(view,{destination:'new-campaign',file:withStaleAgreement}));
 assert.equal(restoredStale.multiclassProfile.spellAgreements[0].applies,false);
 const renewed=view.saveMulticlassSpellSource(mutation(view,{
  ...settings(shield,rogue,{sourceKey,state:'prepared',agreement}),characterId:restoredStale.context.characterId,
 }));
 const newScope=renewed.multiclassProfile.spellAgreements[0].scope;
 assert.deepEqual(newScope.codes,[schoolWarning]);
 assert.equal(newScope.archetypeClassId,'rogue');
 assert.equal(renewed.multiclassProfile.spellAgreements[0].applies,true);
 const schoolOnly=view.exportActive('with-multiclass');
 assert.equal(schoolOnly.schemaVersion,25);
 assert.throws(()=>parseMulticlassTransfer({...schoolOnly,schemaVersion:24}),/require draft v25/);
});

test('archetype list advice follows the same source through study, editing, casting and transfer',async t=>{
 const fixture=nativeSubclassFixture(t);
 const {view,db,characterId}=fixture;
 const {call,transport}=await nativeSubclassTransport(t,fixture);
 const fighter='profile-fighter',rogue='profile-rogue',cleric='profile-cleric';
 const healing='srd51:2014:spell:healing-word',thaumaturgy='srd51:2014:spell:thaumaturgy';
 const shield='srd51:2014:spell:shield',mageHand='srd51:2014:spell:mage-hand';
 const list='class-list-unconfirmed',school='outside-archetype-schools';
 const shared={id:'shared-first',name:'Общие',current:3,max:4};
 view.saveCharacterSheet(mutation(view,{characterId,sheet:{...sheet,className:'fighter/rogue/cleric',level:8,counters:[shared]}}));
 view.confirmMulticlass(mutation(view,{version:1,characterId,firstClassId:'fighter',classes:[
  {classId:'fighter',level:3,subclassId:'fighter-eldritch-knight'},{classId:'rogue',level:2},{classId:'cleric',level:3},
 ]}));
 view.bindMulticlassSlot(mutation(view,{version:1,characterId,pool:'shared',circle:1,counterId:shared.id}));
 const headers={'Content-Type':'application/json','X-Skaz-View':windowName,'X-Skaz-Identity':player,'X-Skaz-Client':'local-v1'};
 const json=async response=>{
  assert.equal(response.status,200,await response.clone().text());
  return response.json();
 };
 const settings=(catalogId,classKey,extra={})=>mutation(view,{version:1,characterId,catalogId,classKey,
  sourceKey:null,state:'known',...extra});
 const write=async body=>json(await call('/api/class-advancement/multiclass-spell-source',{
  method:'POST',headers,body:JSON.stringify(body),
 }));
 const quote=async (catalogId,sourceKey)=>json(await call('/api/resources/multiclass-cast?'+new URLSearchParams({
  version:'1',characterId,expectedRevision:String(view.read().revision),catalogId,sourceKey,
 }),{headers}));
 const codes=(snapshot,catalogId,sourceKey)=>snapshot.multiclassProfile.spellWarnings
  .find(row=>row.catalogId===catalogId&&row.sourceKey===sourceKey)?.codes;
 const prepared=await write(settings(healing,cleric,{state:'prepared'}));
 const clericSource=prepared.multiclassSpellSource.sourceKey;
 const knightSaved=await write(settings(healing,fighter));
 const fighterSource=knightSaved.multiclassSpellSource.sourceKey;
 assert.deepEqual(codes(knightSaved,healing,fighterSource),[list]);
 assert.deepEqual((await quote(healing,fighterSource)).sourceWarnings,[list]);
 for(const state of ['prepared','always-prepared']){
  const edited=await write(settings(healing,fighter,{sourceKey:fighterSource,state}));
  assert.deepEqual(codes(edited,healing,fighterSource),[list]);
  const cast=await quote(healing,fighterSource);
  assert.equal(cast.plan.mode,'slots');
  assert.deepEqual(cast.sourceWarnings,[list]);
 }
 assert.equal((await quote(healing,clericSource)).sourceWarnings,undefined);

 const level=raiseRequest(view,{classKey:rogue,subclassId:'rogue-arcane-trickster',choice:{kind:'manual'},spellSelections:{
  cantrips:[mageHand,thaumaturgy,'srd51:2014:spell:light'],
  'known-spells':[healing,'srd51:2014:spell:charm-person'],
  'unrestricted-spells':[shield],
 }});
 const advanced=await transport.sendMulticlass(JSON.stringify(level),'raise');
 const chosen=advanced.multiclassRaise.review.classLearning.flatMap(group=>group.choices);
 const rogueHealing=chosen.find(row=>row.catalogId===healing);
 const rogueCantrip=chosen.find(row=>row.catalogId===thaumaturgy);
 const free=chosen.find(row=>row.catalogId===shield);
 assert.deepEqual(rogueHealing.warnings,[list,school]);
 assert.deepEqual(rogueCantrip.warnings,[list]);
 assert.deepEqual(free.warnings,[]);
 assert.deepEqual(codes(advanced,healing,rogueHealing.sourceKey),[list,school]);
 assert.deepEqual(codes(advanced,thaumaturgy,rogueCantrip.sourceKey),[list]);
 assert.equal(codes(advanced,shield,free.sourceKey),undefined);
 assert.equal((await quote(shield,free.sourceKey)).sourceWarnings,undefined);
 const cantrip=await quote(thaumaturgy,rogueCantrip.sourceKey);
 assert.equal(cantrip.plan.mode,'cantrip');
 assert.deepEqual(cantrip.sourceWarnings,[list]);
 const before=await quote(healing,rogueHealing.sourceKey);
 assert.deepEqual(before.sourceWarnings,[list,school]);
 assert.equal(before.sourceWarningAccepted,false);
 assert.equal(before.source.classKey,rogue);
 assert.equal(view.exportActive('with-multiclass').schemaVersion,23);

 const cost=before.plan.options.find(row=>row.counterId===shared.id).cost;
 const snapshot=view.read(),command=Casting.prepare(snapshot,healing,cost);
 const applied=await json(await call('/api/resources/change',{method:'POST',headers,body:JSON.stringify(
  mutation(view,{context:snapshot.context,resource:{kind:'cast',operation:'cast',command,classSource:rogueHealing.sourceKey},
   delta:1,before:command.before,maximum:command.maximum})
 )}));
 assert.equal(applied.characterSheet.counters.find(row=>row.id===shared.id).current,2);
 assert.equal(applied.resourceReceipt.castingOrigin.source.classKey,rogue);

 const agreement={note:'Разрешено мастером вымышленной игры'};
 const request=settings(healing,rogue,{sourceKey:rogueHealing.sourceKey,agreement});
 const agreed=await write(request);
 assert.equal(agreed.multiclassProfile.spellAgreements[0].applies,true);
 assert.deepEqual(agreed.multiclassProfile.spellAgreements[0].scope.codes,[list,school]);
 assert.equal(agreed.multiclassProfile.spellAgreements[0].scope.archetypeClassId,'rogue');
 assert.equal((await quote(healing,rogueHealing.sourceKey)).sourceWarningAccepted,true);
 assert.equal((await write(request)).replayed,true);
 assert.equal(marker(db).version,39);
 const file=view.exportActive('with-multiclass');
 assert.equal(file.schemaVersion,25);
 assert.throws(()=>parseMulticlassTransfer({...file,schemaVersion:24}),/require draft v25/);
 const forged=structuredClone(file);
 forged.spellAgreements[0].sourceKey=clericSource;
 forged.spellAgreements[0].agreement.scope.classKey=cleric;
 delete forged.spellAgreements[0].agreement.scope.school;
 forged.spellAgreements[0].agreement.scope.codes=[list];
 assert.throws(()=>parseMulticlassTransfer(forged),/Invalid spell agreement conditions/);

 const older=structuredClone(file);
 older.schemaVersion=24;
 older.spellAgreements[0].agreement.scope.codes=[school];
 delete older.spellAgreements[0].agreement.scope.archetypeClassId;
 const olderRestored=view.importActive(mutation(view,{destination:'new-campaign',file:older}));
 assert.equal(olderRestored.multiclassProfile.spellAgreements[0].applies,false);
 assert.deepEqual(codes(olderRestored,healing,rogueHealing.sourceKey),[list,school]);
 const restored=view.importActive(mutation(view,{destination:'new-campaign',file}));
 assert.deepEqual(restored.multiclassProfile.spellAgreements,agreed.multiclassProfile.spellAgreements);
 assert.deepEqual(codes(restored,healing,rogueHealing.sourceKey),[list,school]);
 assert.deepEqual(codes(restored,healing,fighterSource),[list]);
});

test('manually known archetype cantrips can transfer a class-list agreement without school or learning history',t=>{
 const {view,db,characterId}=nativeSubclassFixture(t);
 const fighter='profile-fighter',catalogId='srd51:2014:spell:thaumaturgy';
 view.saveCharacterSheet(mutation(view,{characterId,sheet:{...sheet,className:'wizard/fighter',level:6,counters:[]}}));
 view.confirmMulticlass(mutation(view,{version:1,characterId,firstClassId:'wizard',classes:[
  {classId:'wizard',level:3},{classId:'fighter',level:3,subclassId:'fighter-eldritch-knight'},
 ]}));
 const source=view.saveMulticlassSpellSource(mutation(view,{version:1,characterId,catalogId,classKey:fighter,
  sourceKey:null,state:'known',agreement:{note:'Ручной заговор'}}));
 const sourceKey=source.multiclassSpellSource.sourceKey;
 const file=view.exportActive('with-multiclass');
 const scope=file.spellAgreements[0].agreement.scope;
 assert.equal(file.schemaVersion,25);
 assert.equal(marker(db).version,39);
 assert.deepEqual(scope.codes,['class-list-unconfirmed']);
 assert.equal(scope.spellLevel,0);
 assert.equal(scope.school,undefined);
 assert.equal(scope.archetypeClassId,'fighter');
 assert.equal(file.classGraph.eventReviews,undefined);
 const restored=view.importActive(mutation(view,{destination:'new-campaign',file}));
 const preview=view.multiclassCastPlan({version:1,characterId:restored.context.characterId,
  expectedRevision:restored.revision,catalogId,sourceKey});
 assert.equal(preview.plan.mode,'cantrip');
 assert.deepEqual(preview.sourceWarnings,['class-list-unconfirmed']);
 assert.equal(preview.sourceWarningAccepted,true);
});

test('school replacement preserves manual exceptions without inferring an unrestricted origin',async t=>{
 const fixture=nativeSubclassFixture(t);
 const {view,db,characterId}=fixture;
 installExpandedWizardExamples(fixture.store);
 const {transport}=await nativeSubclassTransport(t,fixture);
 const spell=name=>'srd51:2014:spell:'+name;
 const [manual,wizardSpell,charm,free,disguise]=['mirror-image','shield','charm-person','feather-fall','disguise-self'].map(spell);
 const fighter='profile-fighter',wizard='profile-wizard',subclassId='fighter-eldritch-knight';
 view.saveCharacterSheet(mutation(view,{characterId,sheet:{...sheet,className:'wizard/fighter',level:6,counters:[]}}));
 view.confirmMulticlass(mutation(view,{version:1,characterId,classes:[
  {classId:'wizard',level:4},{classId:'fighter',level:2},
 ],firstClassId:'wizard'}));
 const known=(catalogId,classKey)=>{
  view.setSpell(mutation(view,{characterId,catalogId,status:'known'}));
  return view.saveMulticlassSpellSource(mutation(view,{version:1,characterId,catalogId,classKey,sourceKey:null,state:'known'}))
   .multiclassSpellSource.sourceKey;
 };
 const manualSource=known(manual,fighter),wizardSource=known(wizardSpell,wizard);
 const request=fields=>raiseRequest(view,{classKey:fighter,choice:{kind:'manual'},...fields});
 const raise=fields=>transport.sendMulticlass(JSON.stringify(request(fields)),'raise');
 await raise({subclassId,spellSelections:{cantrips:[spell('light'),spell('ray-of-frost')]}});
 const oldFile=view.exportActive('with-multiclass');
 assert.equal(oldFile.schemaVersion,22);
 assert.equal(marker(db).version,36);
 const quote=async ()=>(await transport.multiclassPlan(view.read().revision,{kind:'raise',classKey:fighter})).plan;
 const plan=await quote();
 const knightStudy=plan.spellChoices.learning[0];
 assert.equal(knightStudy.scope,'wizard-2014');
 assert.ok(knightStudy.options.length>0&&knightStudy.options.every(row=>['abjuration','evocation'].includes(row.school)));
 assert.equal(knightStudy.options.find(row=>row.catalogId==='eepc:2014:spell:absorb-elements').school,'abjuration');
 assert.ok(!knightStudy.options.some(row=>row.catalogId===charm));
 assert.deepEqual(plan.spellChoices.replacement.allowedSchools,['abjuration','evocation']);
 assert.equal(plan.spellChoices.replacement.fromOptions.find(row=>row.catalogId===manual).schoolScope,'unconfirmed');
 assert.ok(!plan.spellChoices.replacement.fromOptions.some(row=>row.sourceKey===wizardSource));
 const revision=view.read().revision;
 assert.throws(()=>view.raiseMulticlass(request({spellReplacement:{
   catalogId:wizardSpell,sourceKey:wizardSource,newCatalogId:charm,
 }})),{status:409});
 assert.equal(view.read().revision,revision);
 const replaced=await raise({spellReplacement:{catalogId:manual,sourceKey:manualSource,newCatalogId:charm}});
 const result=replaced.multiclassRaise.review.classLearning[0];
 assert.equal(result.schoolScope,'unconfirmed');
 assert.deepEqual(result.choices[0].warnings,['archetype-school-origin-unconfirmed']);
 assert.equal(marker(db).version,37);
 assert.deepEqual(parseMulticlassTransfer(oldFile).graph.spells.map(row=>row.catalogId).sort(),
  [manual,spell('light'),spell('ray-of-frost'),wizardSpell].sort());

 const fifth=await raise({spellSelections:{'unrestricted-spells':[free]}});
 assert.deepEqual(fifth.multiclassRaise.review.classLearning[0].warnings,['class-choice-unconfirmed']);
 const candidate=(await quote()).spellChoices.replacement.fromOptions.find(row=>row.catalogId===free);
 assert.equal(candidate.schoolScope,'unconfirmed');
 const sixth=await raise({spellReplacement:{catalogId:free,sourceKey:candidate.sourceKey,newCatalogId:disguise}});
 assert.deepEqual(sixth.multiclassRaise.review.classLearning[0].choices[0].warnings,['archetype-school-origin-unconfirmed']);
 const exported=view.exportActive('with-multiclass');
 assert.equal(exported.schemaVersion,23);
 assert.equal(parseMulticlassTransfer(exported).graph.spells.find(row=>row.catalogId===wizardSpell).classKey,wizard);
});

test('archetype cantrip learning recognizes a later review of an existing baseline',async t=>{
 for(const previousStep of [true,false]){
  await t.test(previousStep?'from imported earlier review':'from the same reviewed step',async t=>{
   const fixture=nativeSubclassFixture(t);
   const {view,characterId}=fixture;
   const {transport}=await nativeSubclassTransport(t,fixture);
   const rogueBefore=previousStep?8:9, classKey='profile-rogue', subclassId='rogue-arcane-trickster';
   const light='srd51:2014:spell:light';
   const selected={kind:'raise',classKey};
   const choice={kind:'manual'};
   view.saveCharacterSheet(mutation(view,{characterId,sheet:{...sheet,className:'wizard/rogue',level:rogueBefore+2,counters:[]}}));
   view.confirmMulticlass(mutation(view,{version:1,characterId,firstClassId:'wizard',classes:[
    {classId:'wizard',level:2},{classId:'rogue',level:rogueBefore,subclassId},
   ]}));
   assert.equal(view.exportActive('with-multiclass').schemaVersion,2);
   const initial=(await transport.multiclassPlan(view.read().revision,selected)).plan;
   if(previousStep)assert.equal(initial.spellChoices?.learning,undefined);
   else {
    assert.equal(initial.spellChoices.learning[0].count,1);
    assert.equal(initial.nativeSubclass.learningSubclassId,subclassId);
   }
   let activeCharacter=characterId;
   if(previousStep){
    const command=raiseRequest(view,{classKey,choice,subclassId});
    const result=await transport.sendMulticlass(JSON.stringify(command),'raise');
    assert.equal(result.multiclassRaise.review.nativeSubclassChoice.newlyConfirmed,false);
    const file=view.exportActive('with-multiclass');
    assert.equal(file.schemaVersion,21);
    activeCharacter=view.importActive(mutation(view,{destination:'new-campaign',file})).context.characterId;
   }
   const explicit=previousStep?{}:{subclassId};
   const {plan}=view.multiclassPlan({characterId:activeCharacter,expectedRevision:view.read().revision,selection:{...selected,...explicit}});
   assert.equal(plan.spellChoices.learning[0].count,1);
   const saved=view.raiseMulticlass(raiseRequest(view,{classKey,choice,...explicit,spellSelections:{cantrips:[light]}}));
   assert.deepEqual(saved.multiclassRaise.review.classLearning[0].warnings,[]);
   assert.equal(saved.multiclassRaise.classLevel,10);
   assert.equal(saved.multiclassProfile.spellSources.filter(row=>row.classKey===classKey).length,1);
   const file=view.exportActive('with-multiclass');
   assert.equal(file.schemaVersion,22);
   assert.equal(file.classGraph.subclasses[0].eventKey,undefined);
   assert.equal(parseMulticlassTransfer(file).graph.spells[0].catalogId,light);

   const tampered=structuredClone(file);
   const proof=tampered.classGraph.eventReviews.find(row=>row.review.nativeSubclassChoice);
   delete proof.review.nativeSubclassChoice;
   assert.throws(()=>parseMulticlassTransfer(tampered),{status:422});
  });
 }
});

test('missing Mage Hand is an advisory choice at the Trickster milestone',async t=>{
 const fixture=nativeSubclassFixture(t);
 const {view,characterId}=fixture;
 const {transport}=await nativeSubclassTransport(t,fixture);
 view.saveCharacterSheet(mutation(view,{characterId,sheet:{...sheet,className:'wizard/rogue',level:5,counters:[]}}));
 view.confirmMulticlass(mutation(view,{version:1,characterId,classes:[{classId:'wizard',level:3},{classId:'rogue',level:2}],firstClassId:'wizard'}));
 const classKey='profile-rogue';
 const cantrips=['light','minor-illusion'].map(name=>'srd51:2014:spell:'+name);
 const command=raiseRequest(view,{classKey,subclassId:'rogue-arcane-trickster',choice:{kind:'manual'},spellSelections:{cantrips}});
 const result=await transport.sendMulticlass(JSON.stringify(command),'raise');
 assert.equal(result.multiclassRaise.classLevel,3);
 assert.deepEqual(result.multiclassRaise.review.classLearning[0].warnings,['choice-count','required-cantrip-missing']);
 assert.deepEqual(result.multiclassProfile.spellSources.filter(row=>row.classKey===classKey).map(row=>row.catalogId).sort(),cantrips);
 assert.equal(view.exportActive('with-multiclass').schemaVersion,22);
});

test('a baseline martial archetype remains readable and can be acknowledged at a later step',t=>{
 const {view,characterId}=nativeSubclassFixture(t);
 view.saveCharacterSheet(mutation(view,{characterId,sheet:{...sheet,className:'wizard/rogue',level:5,counters:[]}}));
 const subclassId='rogue-arcane-trickster',classKey='profile-rogue';
 view.confirmMulticlass(mutation(view,{version:1,characterId,firstClassId:'wizard',
  classes:[{classId:'wizard',level:2},{classId:'rogue',level:3,subclassId}]}));
 const initial=view.exportActive('with-multiclass');
 assert.equal(initial.schemaVersion,2);
 assert.equal(initial.classGraph.subclasses[0].eventKey,undefined);
 const saved=view.raiseMulticlass(raiseRequest(view,{classKey,subclassId,choice:{kind:'manual'}}));
 assert.equal(saved.multiclassRaise.review.nativeSubclassChoice.newlyConfirmed,false);
 const confirmed=view.exportActive('with-multiclass');
 assert.equal(confirmed.schemaVersion,21);
 assert.equal(confirmed.classGraph.subclasses[0].eventKey,undefined);
 assert.ok(parseMulticlassTransfer(confirmed).graph.eventReviews.length);
});

test('Life Domain at first Cleric level confirms training and spells through the protected transport',async t=>{
 const fixture=nativeSubclassFixture(t);
 const {view,db,characterId}=fixture;
 const {call,transport}=await nativeSubclassTransport(t,fixture);
 const classId='cleric',subclassId='cleric-life';
 const before=view.read(),selection={kind:'enter',classId};
 const pending=await transport.multiclassPlan(before.revision,selection);
 assert.deepEqual(pending.plan.nativeSubclass.warnings,['subclass-unconfirmed']);
 assert.equal(pending.plan.nativeSubclass.selectedId,null);
 const forecast=await transport.multiclassPlan(before.revision,{...selection,subclassId});
 assert.deepEqual(forecast.plan.nativeSubclass.proficiencies,['heavy-armor']);
 assert.deepEqual(forecast.plan.spellChoices.preparation.after.cleric,{limit:1,ordinaryPrepared:0,alwaysPrepared:2,overLimit:0,aboveOwnCircle:0});
 assert.deepEqual(forecast.plan.entry.training.fixed,['light-armor','medium-armor','shields']);
 assert.equal(view.read().revision,before.revision);

 const request=entryRequest(view,{classId,subclassId,selections:[]});
 const path='/api/class-advancement/multiclass-enter';
 const post=payload=>({method:'POST',headers:{'X-Skaz-View':windowName,'X-Skaz-Identity':player,
  'X-Skaz-Client':'local-v1','Content-Type':'application/json'},body:JSON.stringify(payload)});
 assert.equal((await call(path,post(request),false)).status,401);
 assert.equal((await call(path,post({...request,subclassId:'paladin-devotion'}))).status,422);
 db.exec("CREATE TRIGGER stop_native_subclass_receipt BEFORE INSERT ON user_changes BEGIN SELECT RAISE(ABORT,'synthetic domain receipt failure'); END");
 assert.equal((await call(path,post(request))).status,500);
 assert.deepEqual(view.read(),before);
 db.exec('DROP TRIGGER stop_native_subclass_receipt');

 const recorded=await transport.sendMulticlass(JSON.stringify(request),'enter');
 const {classKey,review}=recorded.multiclassEntry;
 const expected={classKey,subclassId,origin:'confirmed',eventKey:request.mutationId};
 assert.deepEqual(recorded.multiclassProfile.subclassOrigins,[expected]);
 assert.deepEqual(recorded.multiclassProfile.subclassProficiencies,[{classKey,subclassId,proficiencies:['heavy-armor']}]);
 assert.deepEqual(review.nativeSubclassChoice,{subclassId,newlyConfirmed:true,warnings:[]});
 assert.deepEqual(review.nativeSubclassSpells,forecast.plan.spellChoices.nativeSubclassSpells);
 assert.equal(marker(db).version,31);
 for(const {catalogId,sourceKey} of review.nativeSubclassSpells.grants){
  const quote=view.multiclassCastPlan({version:1,characterId,expectedRevision:recorded.revision,catalogId,sourceKey});
  assert.equal(quote.plan.mode,'slots');
  assert.equal(quote.source.ability,'wis');
 }
 const repeat=await transport.sendMulticlass(JSON.stringify(request),'enter');
 assert.equal(repeat.replayed,true);
 assert.deepEqual(repeat.multiclassEntry,recorded.multiclassEntry);
 assert.equal(view.read().revision,recorded.revision);

 const file=view.exportActive('with-multiclass');
 assert.equal(file.schemaVersion,17);
 assert.equal(file.classSchemaVersion,6);
 for(const remove of [
  data=>data.schemaVersion=16,
  data=>delete data.classGraph.subclasses[0].eventKey,
  data=>delete data.classGraph.eventReviews[0].review.nativeSubclassChoice,
  data=>delete data.classGraph.eventReviews[0].review.nativeSubclassSpells,
  data=>data.classGraph.spells[0].state='known',
 ]){
  const changed=structuredClone(file);
  remove(changed);
  assert.throws(()=>parseMulticlassTransfer(changed),{status:422});
 }
 const restored=view.importActive(mutation(view,{destination:'new-campaign',file}));
 assert.deepEqual(restored.multiclassProfile.subclassOrigins,[expected]);
 assert.deepEqual(restored.multiclassProfile.subclassProficiencies,recorded.multiclassProfile.subclassProficiencies);
 assert.deepEqual(restored.multiclassProfile.spellSources,recorded.multiclassProfile.spellSources);
});

test('an incomplete Life Domain spell catalog records the shown warning and keeps Cleric entry available',t=>{
 const {view,db,characterId}=nativeSubclassFixture(t);
 const classId='cleric',subclassId='cleric-life';
 const missing='srd51:2014:spell:cure-wounds';
 db.prepare('DELETE FROM catalog_entries WHERE id=?').run(missing);
 const command=entryRequest(view,{classId,subclassId,selections:[]});
 const preview=view.multiclassPlan({characterId,expectedRevision:command.expectedRevision,
  selection:{kind:'enter',classId,subclassId}}).plan;
 assert.ok(preview.spellChoices.nativeSubclassSpells.unavailable.some(row=>row.catalogId===missing));
 assert.deepEqual(preview.spellChoices.grantedSpellNames,{'srd51:2014:spell:bless':'Благословение'});
 const saved=view.enterMulticlass(command);
 assert.equal(saved.multiclassEntry.classLevel,1);
 assert.deepEqual(saved.multiclassEntry.review.nativeSubclassSpells,preview.spellChoices.nativeSubclassSpells);
 assert.ok(!saved.spellbook.some(row=>row.catalogId===missing));
 const file=view.exportActive('with-multiclass');
 assert.equal(file.schemaVersion,17);
 const incomplete=structuredClone(file);
 delete incomplete.classGraph.eventReviews[0].review.nativeSubclassSpells;
 incomplete.classGraph.spells=[];
 assert.throws(()=>parseMulticlassTransfer(incomplete),/Missing recorded new subclass spell review/);
});

test('native subclass confirmation needs a class event and retains every subsequent reviewed step',t=>{
 const {view,characterId}=nativeSubclassFixture(t);
 const classId='paladin',subclassId='paladin-devotion';
 view.saveCharacterSheet(mutation(view,{characterId,sheet:{...sheet,className:'wizard',level:3,counters:[]}}));
 const baseline=classes=>mutation(view,{version:1,characterId,classes,firstClassId:'wizard'});
 const classes=[{classId:'wizard',level:1},{classId,level:2}];
 const before=view.read();
 assert.throws(()=>view.confirmMulticlass(baseline([classes[0],{...classes[1],subclassId}])),{status:422});
 assert.deepEqual(view.read(),before);
 const base=view.confirmMulticlass(baseline(classes));
 const classKey=base.multiclassProfile.classes.find(row=>row.classId===classId).key;
 const raise=extra=>raiseRequest(view,{classKey,choice:{kind:'manual'},...extra});
 view.raiseMulticlass(raise({subclassId}));
 view.raiseMulticlass(raise({}));
 const fifth=view.raiseMulticlass(raise({}));
 const eventKey=fifth.multiclassRaise.eventKey;
 const file=view.exportActive('with-multiclass');
 assert.equal(file.schemaVersion,17);
 assert.equal(file.classSchemaVersion,5);
 for(const omitEvent of [false,true]){
  const altered=structuredClone(file);
  altered.classGraph.eventReviews=altered.classGraph.eventReviews.filter(row=>row.eventKey!==eventKey);
  const keys=new Set(fifth.multiclassRaise.review.nativeSubclassSpells.grants.map(row=>row.sourceKey));
  altered.classGraph.spells=altered.classGraph.spells.filter(row=>!keys.has(row.sourceKey));
  if(omitEvent)altered.classGraph.events=altered.classGraph.events.filter(row=>row.key!==eventKey);
  assert.throws(()=>parseMulticlassTransfer(altered),/Missing reviewed advancement after subclass confirmation/);
 }
 const restored=view.importActive(mutation(view,{destination:'new-campaign',file}));
 assert.deepEqual(restored.multiclassProfile.spellSources,fifth.multiclassProfile.spellSources);
});

test('Devotion before its milestone warns and grants oath spells at its own third level',t=>{
 const {view,characterId}=nativeSubclassFixture(t);
 const classId='paladin',subclassId='paladin-devotion';
 const entered=view.enterMulticlass(entryRequest(view,{classId,selections:[]}));
 const classKey=entered.multiclassEntry.classKey;
 const after=()=>view.read();
 const raise=extra=>raiseRequest(view,{classKey,choice:{kind:'manual'},...extra});
 const earlyCommand=raise({subclassId});
 const early=view.raiseMulticlass(earlyCommand);
 assert.deepEqual(early.multiclassRaise.review.nativeSubclassChoice,{subclassId,newlyConfirmed:true,warnings:['subclass-before-class-milestone']});
 assert.equal(early.multiclassRaise.review.nativeSubclassSpells,undefined);
 assert.ok(!early.multiclassProfile.spellSources.some(row=>row.classKey===classKey));
 const cleric=view.enterMulticlass(entryRequest(view,{classId:'cleric',selections:[]}));
 assert.equal(cleric.multiclassEntry.review.nativeSubclassSpells,undefined);
 assert.ok(!cleric.multiclassProfile.spellSources.some(row=>row.classKey===classKey));
 const before=after();
 const quote=view.multiclassPlan({characterId,expectedRevision:before.revision,selection:{kind:'raise',classKey}}).plan;
 assert.equal(quote.spellChoices.preparation.after.paladin.alwaysPrepared,2);
 const third=view.raiseMulticlass(raise({}));
 assert.deepEqual(third.multiclassRaise.review.nativeSubclassSpells,quote.spellChoices.nativeSubclassSpells);
 assert.deepEqual(third.multiclassProfile.subclassOrigins,[{classKey,subclassId,origin:'confirmed',eventKey:earlyCommand.mutationId}]);
 const oath=third.multiclassProfile.spellSources.filter(row=>row.classKey===classKey);
 assert.deepEqual(oath.map(row=>row.catalogId),['srd51:2014:spell:protection-from-evil-and-good','srd51:2014:spell:sanctuary']);
 assert.ok(oath.every(row=>row.nativeSubclassPrepared));
 assert.equal(third.multiclassProfile.subclassProficiencies,undefined);
 const quoteSpell=view.multiclassCastPlan({version:1,characterId,expectedRevision:third.revision,
  catalogId:oath[0].catalogId,sourceKey:oath[0].sourceKey});
 assert.equal(quoteSpell.source.ability,'cha');
 const restored=view.importActive(mutation(view,{destination:'new-campaign',file:view.exportActive('with-multiclass')}));
 assert.deepEqual(restored.multiclassProfile.spellSources,third.multiclassProfile.spellSources);
});

test('skipping the oath allows manual advancement, and later confirmation grants the reached thresholds once',t=>{
 const {view,db,characterId}=nativeSubclassFixture(t);
 const classId='paladin',subclassId='paladin-devotion';
 const classKey=view.enterMulticlass(entryRequest(view,{classId,selections:[]})).multiclassEntry.classKey;
 const raise=extra=>raiseRequest(view,{classKey,choice:{kind:'manual'},...extra});
 view.raiseMulticlass(raise({}));
 const forecast=view.multiclassPlan({characterId,expectedRevision:view.read().revision,selection:{kind:'raise',classKey}}).plan;
 assert.deepEqual(forecast.nativeSubclass.warnings,['subclass-unconfirmed']);
 view.raiseMulticlass(raise({}));
 view.raiseMulticlass(raise({}));
 assert.equal(marker(db).version,20);
 assert.equal(view.exportActive('with-multiclass').schemaVersion,6);
 const saved=view.raiseMulticlass(raise({subclassId}));
 assert.equal(saved.multiclassRaise.classLevel,5);
 assert.equal(saved.multiclassRaise.review.nativeSubclassSpells.grants.length,4);
 assert.deepEqual(saved.multiclassRaise.review.nativeSubclassSpells.grants.map(row=>row.threshold).sort(),[3,3,5,5]);
 const next=view.raiseMulticlass(raise({subclassId}));
 assert.equal(next.multiclassRaise.review.nativeSubclassChoice.newlyConfirmed,false);
 assert.equal(next.multiclassRaise.review.nativeSubclassSpells,undefined);
 assert.equal(next.multiclassProfile.spellSources.filter(row=>row.classKey===classKey).length,4);
 const restored=view.importActive(mutation(view,{destination:'new-campaign',file:view.exportActive('with-multiclass')}));
 assert.deepEqual(restored.multiclassProfile.spellSources,next.multiclassProfile.spellSources);
});

test('a new Circle of the Land grants its cantrip at Druid 2 and its chosen terrain spells at Druid 3 or later',async t=>{
 const fixture=nativeSubclassFixture(t,{preserveManualRecovery:true});
 const {view,db,characterId}=fixture;
 const {transport}=await nativeSubclassTransport(t,fixture);
 const classId='druid',subclassId='druid-land';
 const catalogId='srd51:2014:spell:druidcraft',landTerrainId='desert';
 const entered=await transport.sendMulticlass(JSON.stringify(entryRequest(view,{classId,selections:[]})),'enter');
 const classKey=entered.multiclassEntry.classKey;
 const plan=async fields=>(await transport.multiclassPlan(view.read().revision,{kind:'raise',classKey,...fields})).plan;
 const request=fields=>raiseRequest(view,{classKey,choice:{kind:'manual'},...fields});
 const raise=fields=>transport.sendMulticlass(JSON.stringify(request(fields)),'raise');
 const source=(snapshot,id)=>snapshot.multiclassProfile.spellSources.find(row=>row.classKey===classKey&&row.catalogId===id);
 const cast=(snapshot,id,ritual=false)=>view.multiclassCastPlan({version:1,characterId,expectedRevision:snapshot.revision,
  catalogId:id,sourceKey:source(snapshot,id).sourceKey,ritual});
 const pending=await plan({});
 assert.equal(pending.nativeSubclass.minimumLevel,2);
 assert.deepEqual(pending.nativeSubclass.warnings,['subclass-unconfirmed']);
 await assert.rejects(plan({landCantripId:catalogId}),{status:422});
 const second=await plan({subclassId,landCantripId:catalogId});
 assert.equal(second.nativeSubclass.land.landCantripId,catalogId);
 assert.ok(second.nativeSubclass.land.terrains.some(row=>row.id===landTerrainId));
 assert.deepEqual(second.spellChoices.nativeLandCantrip.grants.map(({catalogId,threshold,level})=>({catalogId,threshold,level})),
  [{catalogId,threshold:2,level:0}]);
 assert.equal(second.spellChoices.nativeSubclassSpells,undefined);

 const gained=await raise({subclassId,landCantripId:catalogId});
 assert.equal(gained.multiclassRaise.classLevel,2);
 assert.deepEqual(gained.multiclassRaise.review.nativeLandCantrip,second.spellChoices.nativeLandCantrip);
 assert.equal(marker(db).version,32);
 assert.deepEqual(gained.characterSheet.counters,[manualNaturalCounter]);
 assert.equal(source(gained,catalogId).state,'known');
 assert.equal(source(gained,catalogId).nativeLandCantrip,true);
 assert.equal(cast(gained,catalogId).plan.mode,'cantrip');
 assert.equal(cast(gained,catalogId).source.ability,'wis');
 const wizard=view.raiseMulticlass(raiseRequest(view,{classKey:'profile-wizard',choice:{kind:'manual'}}));
 assert.equal(wizard.multiclassRaise.review.nativeSubclassSpells,undefined);
 assert.ok(source(wizard,catalogId));

 const third=await plan({});
 assert.deepEqual(third.nativeSubclass.land.warnings,['land-terrain-unconfirmed']);
 assert.equal(third.spellChoices.nativeSubclassSpells,undefined);
 await raise({});
 const fourth=await plan({landTerrainId});
 assert.equal(fourth.spellChoices.preparation.after.druid.alwaysPrepared,2);
 assert.equal(fourth.spellChoices.preparation.after.druid.ordinaryPrepared,0);
 assert.equal(fourth.spellChoices.nativeLandCantrip,undefined);
 const command=request({landTerrainId});
 const learned=await transport.sendMulticlass(JSON.stringify(command),'raise');
 assert.deepEqual(learned.multiclassRaise.review.nativeLandChoice,{landTerrainId});
 assert.deepEqual(learned.multiclassRaise.review.nativeSubclassSpells,fourth.spellChoices.nativeSubclassSpells);
 assert.deepEqual(learned.multiclassRaise.review.nativeSubclassSpells.grants.map(row=>[row.catalogId,row.threshold]),
  [['srd51:2014:spell:blur',3],['srd51:2014:spell:silence',3]]);
 assert.equal(cast(learned,'srd51:2014:spell:silence',true).plan.mode,'ritual');
 assert.equal(cast(learned,'srd51:2014:spell:silence',true).source.ability,'wis');
 const repeat=await transport.sendMulticlass(JSON.stringify(command),'raise');
 assert.equal(repeat.replayed,true);
 assert.deepEqual(repeat.multiclassRaise,learned.multiclassRaise);
 await assert.rejects(plan({landTerrainId:'coast'}),{status:409});
 const fifth=await plan({});
 assert.equal(fifth.spellChoices.preparation.after.druid.alwaysPrepared,4);
 assert.deepEqual(fifth.spellChoices.nativeSubclassSpells.grants.map(row=>row.threshold),[5,5]);
 const saved=await raise({});

 const file=view.exportActive('with-multiclass');
 assert.equal(file.schemaVersion,18);
 for(const change of [
  data=>data.schemaVersion=17,
  data=>delete data.classGraph.eventReviews.find(row=>row.review.nativeLandCantrip).review.nativeLandCantrip,
  data=>delete data.classGraph.eventReviews.find(row=>row.review.nativeLandChoice?.landTerrainId).review.nativeLandChoice,
  data=>data.classGraph.spells.find(row=>row.catalogId===catalogId).state='always-prepared',
 ]){
  const modified=structuredClone(file);
  change(modified);
  assert.throws(()=>parseMulticlassTransfer(modified),{status:422});
 }
 const restored=view.importActive(mutation(view,{destination:'new-campaign',file}));
 assert.deepEqual(restored.multiclassProfile.spellSources,saved.multiclassProfile.spellSources);
 assert.equal(view.exportActive('with-multiclass').schemaVersion,18);
});

test('Underdark grants its four published tiers on Druid levels and requires a compatible transfer',async t=>{
 const fixture=nativeSubclassFixture(t,{preserveManualRecovery:true});
 const {view,db,characterId}=fixture;
 const {transport}=await nativeSubclassTransport(t,fixture);
 const {multiclassEntry:{classKey}}=view.enterMulticlass(entryRequest(view,{classId:'druid',selections:[]}));
 const plan=async fields=>(await transport.multiclassPlan(view.read().revision,{kind:'raise',classKey,...fields})).plan;
 const request=fields=>raiseRequest(view,{classKey,choice:{kind:'manual'},...fields});
 const raise=fields=>transport.sendMulticlass(JSON.stringify(request(fields)),'raise');
 const selection={subclassId:'druid-land',landCantripId:'srd51:2014:spell:druidcraft',landTerrainId:'underdark'};
 const early=await plan(selection);
 const option=early.nativeSubclass.land.terrains.find(row=>row.id==='underdark');
 assert.equal(early.nativeSubclass.land.terrains.length,8);
 assert.deepEqual(option.name,{ru:'Подземье',en:'Underdark'});
 assert.equal(option.source.url,'https://www.dndbeyond.com/subclasses/20-circle-of-the-land');
 assert.deepEqual(early.nativeSubclass.land.warnings,['land-terrain-before-class-milestone']);
 assert.equal(early.spellChoices.nativeSubclassSpells,undefined);
 const second=await raise(selection);
 assert.equal(second.multiclassRaise.review.nativeSubclassSpells,undefined);
 assert.equal(marker(db).version,33);
 assert.equal(view.exportActive('with-multiclass').schemaVersion,19);
 const unrelated=view.raiseMulticlass(raiseRequest(view,{classKey:'profile-wizard',choice:{kind:'manual'}}));
 assert.equal(unrelated.multiclassRaise.review.nativeSubclassSpells,undefined);

 const pairs={
  3:['spider-climb','web'],
  5:['gaseous-form','stinking-cloud'],
  7:['greater-invisibility','stone-shape'],
  9:['cloudkill','insect-plague'],
 };
 let current=unrelated;
 for(let level=3;level<=9;level++){
  const forecast=await plan({});
  const command=request({});
  current=await transport.sendMulticlass(JSON.stringify(command),'raise');
  assert.equal(current.multiclassRaise.classLevel,level);
  const review=current.multiclassRaise.review.nativeSubclassSpells;
  if(!pairs[level]){
   assert.equal(review,undefined);
   continue;
  }
  assert.deepEqual(review,forecast.spellChoices.nativeSubclassSpells);
  assert.deepEqual(review.grants.map(({catalogId,threshold,level:circle})=>[catalogId,threshold,circle]),
   pairs[level].map(slug=>['srd51:2014:spell:'+slug,level,(level+1)/2]));
  assert.equal(forecast.spellChoices.preparation.after.druid.alwaysPrepared,level-1);
  if(level===3){
   const repeat=await transport.sendMulticlass(JSON.stringify(command),'raise');
   assert.equal(repeat.replayed,true);
   assert.deepEqual(repeat.multiclassRaise,current.multiclassRaise);
  }
 }
 const sources=current.multiclassProfile.spellSources.filter(row=>row.classKey===classKey&&row.nativeSubclassPrepared);
 assert.equal(sources.length,8);
 const web=sources.find(row=>row.catalogId==='srd51:2014:spell:web');
 const quote=view.multiclassCastPlan({version:1,characterId,expectedRevision:current.revision,
  catalogId:web.catalogId,sourceKey:web.sourceKey});
 assert.equal(quote.plan.mode,'slots');
 assert.equal(quote.source.ability,'wis');
 const file=view.exportActive('with-multiclass');
 assert.equal(file.schemaVersion,19);
 for(const edit of [
  data=>data.schemaVersion=18,
  data=>data.classGraph.eventReviews.find(row=>row.review.nativeLandChoice?.landTerrainId).review.nativeLandChoice.landTerrainId='desert',
  data=>data.classGraph.eventReviews.flatMap(row=>row.review.nativeSubclassSpells?.grants??[])
   .find(grant=>grant.threshold===3).threshold=5,
 ]){
  const modified=structuredClone(file);
  edit(modified);
  assert.throws(()=>parseMulticlassTransfer(modified),{status:422});
 }
 const restored=view.importActive(mutation(view,{destination:'new-campaign',file}));
 assert.deepEqual(restored.multiclassProfile.spellSources,current.multiclassProfile.spellSources);
 assert.equal(view.exportActive('with-multiclass').schemaVersion,19);
});

test('Natural Recovery preserves its class source, shared slots, rest boundary and protected receipts',async t=>{
 const fixture=nativeSubclassFixture(t);
 const {view,db,characterId}=fixture;
 const {call}=await nativeSubclassTransport(t,fixture);
 const first={id:'shared-first-circle',name:'Общие 1',current:1,max:4};
 const sixth={id:'shared-sixth-circle',name:'Общие 6',current:0,max:1};
 const pact={id:'warlock-pact-circle',name:'Договор',current:0,max:2};
 const naturalId='class-druid-natural-recovery';
 view.saveCharacterSheet(mutation(view,{characterId,sheet:{...sheet,className:'wizard',level:9,counters:[first,sixth,pact]}}));
 view.confirmMulticlass(mutation(view,{version:1,characterId,classes:[{classId:'wizard',level:9}],firstClassId:'wizard'}));
 const druidKey=view.enterMulticlass(entryRequest(view,{classId:'druid',selections:[]})).multiclassEntry.classKey;
 const druid=fields=>view.raiseMulticlass(raiseRequest(view,{classKey:druidKey,choice:{kind:'manual'},...fields}));
 const selected=druid({subclassId:'druid-land',landTerrainId:'underdark'});
 assert.equal(selected.multiclassRaise.review.nativeNaturalRecovery.counterId,naturalId);
 assert.equal(marker(db).version,34);
 assert.equal(druid({}).multiclassRaise.review.nativeNaturalRecovery,undefined);
 const pactKey=view.enterMulticlass(entryRequest(view,{classId:'warlock',selections:[]})).multiclassEntry.classKey;
 view.raiseMulticlass(raiseRequest(view,{classKey:pactKey,choice:{kind:'manual'}}));
 for(const [pool,circle,counterId] of [['shared',1,first.id],['shared',6,sixth.id],['pact',1,pact.id]]){
  view.bindMulticlassSlot(mutation(view,{version:1,characterId,pool,circle,counterId}));
 }
 assert.throws(()=>view.bindMulticlassSlot(mutation(view,{version:1,characterId,pool:'shared',circle:6,counterId:naturalId})),
  {status:409});

 const path='/api/resources/multiclass-rest';
 const quote=async(rest='short-rest')=>{
  const response=await call(path+'?'+new URLSearchParams({version:'1',characterId,expectedRevision:String(view.read().revision),rest}),
   {headers:{'X-Skaz-View':windowName,'X-Skaz-Identity':player}});
  assert.equal(response.status,200,await response.clone().text());
  return (await response.json()).naturalRecovery;
 };
 const command=fields=>mutation(view,{version:1,characterId,rest:'short-rest',...fields});
 const post=(payload,session=true)=>call(path,{method:'POST',headers:{'X-Skaz-View':windowName,'X-Skaz-Identity':player,
  'X-Skaz-Client':'local-v1','Content-Type':'application/json'},body:JSON.stringify(payload)},session);
 const run=async payload=>{
  const response=await post(payload);
  assert.equal(response.status,200,await response.clone().text());
  return response.json();
 };
 const current=(snapshot,id)=>snapshot.characterSheet.counters.find(row=>row.id===id).current;
 const preview=await quote();
 assert.deepEqual([preview.classLevel,preview.budget,preview.maximumStandardCircle,preview.remaining],[3,2,5,1]);
 assert.deepEqual(preview.options.map(row=>[row.counterId,row.standard]),[[first.id,true],[sixth.id,false]]);
 const untrusted=command({naturalRecovery:{slots:[{counterId:pact.id,count:1}]}});
 assert.equal((await post(untrusted,false)).status,401);
 assert.equal((await post(untrusted)).status,409);
 assert.equal((await post({...untrusted,rest:'long-rest'})).status,422);
 const together=command({arcaneRecovery:{day:1,slots:[{counterId:first.id,count:1}]},
  naturalRecovery:{slots:[{counterId:first.id,count:1}]}});
 const before=view.read();
 db.exec("CREATE TRIGGER stop_natural_recovery BEFORE INSERT ON multiclass_natural_recoveries BEGIN SELECT RAISE(ABORT,'synthetic recovery receipt failure'); END");
 assert.equal((await post(together)).status,500);
 assert.deepEqual(view.read(),before);
 db.exec('DROP TRIGGER stop_natural_recovery');
 const full=await run(together);
 assert.deepEqual([current(full,first.id),current(full,pact.id),current(full,naturalId)],[3,2,0]);
 const {arcaneRecovery,naturalRecovery}=full.multiclassRest;
 assert.deepEqual([arcaneRecovery.slots[0].before,arcaneRecovery.slots[0].after],[1,2]);
 assert.deepEqual([naturalRecovery.slots[0].before,naturalRecovery.slots[0].after],[2,3]);
 assert.deepEqual(naturalRecovery.warnings,[]);
 assert.equal((await quote()).remaining,0);

 const explicit=await run(command({naturalRecovery:{slots:[{counterId:sixth.id,count:1}],agreedWithGm:true}}));
 assert.equal(current(explicit,sixth.id),1);
 assert.equal(current(explicit,naturalId),0);
 assert.deepEqual(explicit.multiclassRest.naturalRecovery.warnings,
  ['natural-recovery-already-used','above-druid-recovery-budget','circle-above-five']);
 assert.equal(explicit.multiclassRest.naturalRecovery.agreedWithGm,true);
 const file=view.exportActive('with-multiclass');
 assert.equal(file.schemaVersion,20);
 assert.equal(file.naturalRecoveries.length,2);
 for(const edit of [
  data=>data.schemaVersion=19,
  data=>delete data.classGraph.eventReviews.find(row=>row.review.nativeNaturalRecovery).review.nativeNaturalRecovery,
  data=>data.naturalRecoveries.find(row=>row.mutationId===together.mutationId).slots[0].before=1,
  data=>data.naturalRecoveries.find(row=>row.mutationId===together.mutationId).slots[0].counterId=pact.id,
 ]){
  const modified=structuredClone(file);
  edit(modified);
  assert.throws(()=>parseMulticlassTransfer(modified),{status:422});
 }

 assert.deepEqual((await quote('long-rest')).change,{counterId:naturalId,before:0,after:1});
 assert.equal(current(await run(command({rest:'long-rest'})),naturalId),1);
 const repeated=await run(together);
 assert.equal(repeated.replayed,true);
 assert.deepEqual(repeated.multiclassRest,full.multiclassRest);
 assert.equal(current(repeated,naturalId),1);
 const restored=view.importActive(mutation(view,{destination:'new-campaign',file}));
 assert.equal(current(restored,naturalId),0);
 assert.deepEqual(view.exportActive('with-multiclass').naturalRecoveries,file.naturalRecoveries);
});

test('Natural Recovery preserves a legacy Druid counter and mixed reviewed subclass history',t=>{
 const {store,view,db,context:{characterId}}=configure(t,{legacy:false});
 store.catalog.installBundled({version:store.catalog.previewBundled().version});
 prepareDivine(view,'druid',3,{terrain:'desert',installCatalog:false});
 const naturalId='class-druid-natural-recovery',sharedId='review-shared-circle-one';
 const currentSheet=view.read().characterSheet;
 view.saveCharacterSheet(mutation(view,{characterId,sheet:{...currentSheet,
  counters:[...currentSheet.counters,{id:sharedId,name:'Общие 1',current:4,max:4}]}}));
 view.linkMulticlass(mutation(view,{version:1,characterId,classId:'druid',confirmed:true}));
 view.enterMulticlass(entryRequest(view,{classId:'wizard',selections:[]}));
 view.enterMulticlass(entryRequest(view,{classId:'cleric',subclassId:'cleric-life',selections:[]}));
 const raise=()=>view.raiseMulticlass(raiseRequest(view,{classKey:'legacy-druid',choice:{kind:'manual'}}));
 raise();
 const fifth=raise();
 assert.equal(fifth.multiclassRaise.review.legacySubclassSpells.grants.length,2);
 assert.equal(fifth.multiclassRaise.review.nativeNaturalRecovery,undefined);

 view.bindMulticlassSlot(mutation(view,{version:1,characterId,pool:'shared',circle:1,counterId:sharedId}));
 view.changeCharacterCounter(mutation(view,{characterId,counterId:sharedId,delta:-1}));
 const rested=view.restMulticlass(mutation(view,{version:1,characterId,rest:'short-rest',
  naturalRecovery:{slots:[{counterId:sharedId,count:1}]}}));
 assert.equal(rested.multiclassRest.naturalRecovery.classLevel,5);
 assert.equal(rested.multiclassRest.naturalRecovery.counterId,naturalId);
 assert.equal(marker(db).version,34);
 const file=view.exportActive('with-multiclass');
 assert.equal(file.schemaVersion,20);
 assert.equal(file.classSchemaVersion,7);
 assert.ok(file.classGraph.eventReviews.some(row=>row.review.legacySubclassSpells));
 assert.ok(file.classGraph.eventReviews.some(row=>row.review.nativeSubclassSpells));
 assert.ok(file.classGraph.eventReviews.every(row=>!row.review.nativeNaturalRecovery));
 const restored=view.importActive(mutation(view,{destination:'new-campaign',file}));
 assert.deepEqual(restored.multiclassProfile.spellSources,rested.multiclassProfile.spellSources);
 assert.deepEqual(view.exportActive('with-multiclass').naturalRecoveries,file.naturalRecoveries);
});

test('manual advancement above hero level 20 preserves a terrain choice without automatic grants',async t=>{
 const fixture=nativeSubclassFixture(t);
 const {view,characterId}=fixture;
 const {transport}=await nativeSubclassTransport(t,fixture);
 view.saveCharacterSheet(mutation(view,{characterId,sheet:{...sheet,className:'wizard',level:17,counters:[]}}));
 view.confirmMulticlass(mutation(view,{version:1,characterId,classes:[{classId:'wizard',level:17}],firstClassId:'wizard'}));
 const classKey=view.enterMulticlass(entryRequest(view,{classId:'druid',selections:[]})).multiclassEntry.classKey;
 view.raiseMulticlass(raiseRequest(view,{classKey,choice:{kind:'manual'},subclassId:'druid-land'}));
 view.raiseMulticlass(raiseRequest(view,{classKey:'profile-wizard',choice:{kind:'manual'}}));
 const landTerrainId='desert';
 const {plan}=await transport.multiclassPlan(view.read().revision,{kind:'raise',classKey,landTerrainId});
 assert.equal(plan.mode,'manual');
 assert.equal(plan.reason,'character-at-maximum');
 assert.equal(plan.nativeSubclass.land.landTerrainId,landTerrainId);
 assert.equal(plan.spellChoices,undefined);
 const saved=await transport.sendMulticlass(JSON.stringify(raiseRequest(view,{classKey,landTerrainId,
  hitPoints:{kind:'manual',maximum:125},choice:{kind:'manual'}})),'raise');
 assert.equal(saved.multiclassRaise.characterLevel,21);
 assert.deepEqual(saved.multiclassRaise.review.nativeLandChoice,{landTerrainId});
 assert.equal(saved.multiclassRaise.review.nativeSubclassSpells,undefined);
});

test('choosing a cantrip the Druid already knows warns and preserves the explicit decision',async t=>{
 const fixture=nativeSubclassFixture(t);
 const {view}=fixture;
 const {transport}=await nativeSubclassTransport(t,fixture);
 const classId='druid',landCantripId='srd51:2014:spell:druidcraft';
 const {multiclassEntry:{classKey}}=view.enterMulticlass(entryRequest(view,{classId,selections:[],
  spellSelections:{cantrips:[landCantripId,'srd51:2014:spell:guidance']}}));
 const selection={classKey,subclassId:'druid-land',landCantripId};
 const {plan}=await transport.multiclassPlan(view.read().revision,{kind:'raise',...selection});
 assert.deepEqual(plan.nativeSubclass.land.warnings,['land-cantrip-already-known']);
 const saved=await transport.sendMulticlass(JSON.stringify(raiseRequest(view,{...selection,choice:{kind:'manual'}})),'raise');
 assert.deepEqual(saved.multiclassRaise.review.warnings,['land-cantrip-already-known']);
 assert.equal(saved.spellbook.filter(row=>row.catalogId===landCantripId).length,1);
 assert.equal(saved.multiclassProfile.spellSources.filter(row=>row.classKey===classKey&&row.catalogId===landCantripId).length,2);
 const file=view.exportActive('with-multiclass');
 assert.deepEqual(parseMulticlassTransfer(file).graph.eventReviews.find(row=>row.eventKey===saved.multiclassRaise.eventKey).review.warnings,
  ['land-cantrip-already-known']);
});

test('late Circle of the Land confirmation credits both distinct choices once without requiring either',t=>{
 const {view,characterId}=nativeSubclassFixture(t);
 const classKey=view.enterMulticlass(entryRequest(view,{classId:'druid',selections:[]})).multiclassEntry.classKey;
 const raise=fields=>view.raiseMulticlass(raiseRequest(view,{classKey,choice:{kind:'manual'},...fields}));
 raise({});
 raise({});
 assert.equal(view.exportActive('with-multiclass').schemaVersion,6);
 const selection={subclassId:'druid-land',landCantripId:'srd51:2014:spell:guidance',landTerrainId:'grassland'};
 const forecast=view.multiclassPlan({characterId,expectedRevision:view.read().revision,selection:{kind:'raise',classKey,...selection}}).plan;
 assert.equal(forecast.spellChoices.nativeLandCantrip.grants.length,1);
 assert.equal(forecast.spellChoices.nativeSubclassSpells.grants.length,2);
 assert.deepEqual(Object.keys(forecast.spellChoices.grantedSpellNames).sort(),[
  ...forecast.spellChoices.nativeSubclassSpells.grants,
  ...forecast.spellChoices.nativeLandCantrip.grants,
 ].map(row=>row.catalogId).sort());
 assert.equal(forecast.spellChoices.grantedSpellNames['srd51:2014:spell:guidance'],'Указание');
 const saved=raise(selection);
 assert.deepEqual(saved.multiclassRaise.review.nativeLandCantrip,forecast.spellChoices.nativeLandCantrip);
 assert.deepEqual(saved.multiclassRaise.review.nativeSubclassSpells,forecast.spellChoices.nativeSubclassSpells);
 const next=raise(selection);
 assert.equal(next.multiclassRaise.review.nativeLandCantrip,undefined);
 assert.ok(next.multiclassRaise.review.nativeSubclassSpells.grants.every(row=>row.threshold===5));
 assert.equal(next.multiclassProfile.spellSources.filter(row=>row.nativeLandCantrip).length,1);
});

test('the Desert Circle keeps its off-list ritual, own ability and preparation after a class split and transfer',t=>{
 const {store,view,db,context}=configure(t,{legacy:false});
 const {characterId}=context;
 const catalogId='srd51:2014:spell:silence',classKey='legacy-druid';
 store.catalog.installBundled({version:store.catalog.previewBundled().version});
 prepareDivine(view,'druid',3,{terrain:'desert',installCatalog:false});
 view.linkMulticlass(mutation(view,{version:1,characterId,classId:'druid',confirmed:true}));
 const entered=view.enterMulticlass(entryRequest(view,{classId:'wizard',selections:[]}));
 const wizardKey=entered.multiclassProfile.classes.find(row=>row.classId==='wizard').key;
 const source=entered.multiclassProfile.spellSources.find(row=>row.catalogId===catalogId);
 assert.deepEqual(source,{catalogId,sourceKey:'legacy-subclass-prepared',classKey,state:'always-prepared',legacySubclassPrepared:true});
 const bonusCantrip=entered.advancement.subclass.bonusCantrip.catalogId;
 const bonus=entered.multiclassProfile.spellSources.find(row=>row.catalogId===bonusCantrip);
 assert.deepEqual(bonus,{catalogId:bonusCantrip,sourceKey:'legacy-class-learned',classKey,state:'known',
  legacyLearned:{kind:'land-cantrip',acquiredLevel:2}});
 const cantrip=view.multiclassCastPlan({version:1,characterId,expectedRevision:entered.revision,catalogId:bonusCantrip,sourceKey:bonus.sourceKey});
 assert.equal(cantrip.plan.mode,'cantrip');
 assert.equal(cantrip.source.ability,'wis');
 const preparation=snapshot=>snapshot.multiclassProfile.spellPreparation.find(row=>row.classKey===classKey);
 assert.equal(preparation(entered).alwaysPrepared,2);
 assert.equal(preparation(entered).ordinaryPrepared,0);
 const preview=view.multiclassPlan({characterId,expectedRevision:entered.revision,selection:{kind:'raise',classKey}}).plan;
 assert.equal(preview.spellChoices.preparation.before.druid.alwaysPrepared,2);
 assert.equal(preview.spellChoices.preparation.after.druid.alwaysPrepared,2);

 const quote=(snapshot,key=source.sourceKey,ritual=true)=>view.multiclassCastPlan({version:1,
  characterId:snapshot.context.characterId,expectedRevision:snapshot.revision,catalogId,sourceKey:key,ritual});
 const ritual=quote(entered);
 assert.equal(ritual.plan.mode,'ritual');
 assert.equal(ritual.source.ability,'wis');
 assert.deepEqual(ritual.plan.ritual,{extraMinutes:10,cost:{kind:'ritual',level:2}});
 assert.equal(quote(entered,source.sourceKey,false).source.ability,'wis');
 const prepared=Casting.prepare(entered,catalogId,ritual.plan.ritual.cost);
 const command=mutation(view,{context:entered.context,delta:1,before:prepared.before,maximum:prepared.maximum,
  resource:{kind:'cast',operation:'cast',command:prepared,classSource:source.sourceKey}});
 const cast=view.changeResource(command);
 assert.deepEqual(cast.characterSheet.counters,entered.characterSheet.counters);
 assert.deepEqual(cast.resourceReceipt.castingOrigin,{source:ritual.source,pool:null,circle:2,mode:'ritual'});
 assert.equal(view.changeResource(command).replayed,true);

 const saved=view.saveMulticlassSpellSource(mutation(view,{version:1,characterId,catalogId,
  classKey:wizardKey,sourceKey:null,state:'prepared'}));
 const manual=saved.multiclassProfile.spellSources.find(row=>row.catalogId===catalogId&&row.classKey===wizardKey);
 assert.ok(saved.multiclassProfile.spellWarnings.some(row=>row.sourceKey===manual.sourceKey&&row.codes.includes('class-list-unconfirmed')));
 assert.equal(quote(saved,manual.sourceKey).plan.mode,'manual');
 assert.equal(quote(saved).plan.mode,'ritual');
 assert.equal(preparation(saved).alwaysPrepared,2);
 assert.equal(preparation(saved).ordinaryPrepared,0);
 assert.ok(!readMulticlassGraph(db,characterId).spells.some(row=>row.sourceKey===source.sourceKey));
 const raised=view.raiseMulticlass(raiseRequest(view,{classKey,choice:{kind:'manual'}}));
 assert.equal(raised.multiclassRaise.classLevel,4);
 assert.equal(raised.advancement.level,3);
 assert.equal(preparation(raised).alwaysPrepared,2);
 const currentRitual=quote(raised);
 assert.equal(currentRitual.plan.mode,'ritual');
 assert.equal(currentRitual.source.proficiency,3);
 const exported=view.exportActive('with-multiclass');
 assert.equal(exported.schemaVersion,7);
 const restored=view.importActive(mutation(view,{destination:'new-campaign',file:exported}));
 assert.deepEqual(restored.multiclassProfile.spellSources,raised.multiclassProfile.spellSources);
 const fromTransfer=quote(restored);
 assert.deepEqual(fromTransfer.plan,currentRitual.plan);
 assert.deepEqual(fromTransfer.source,currentRitual.source);
 const forged=structuredClone(exported);
 forged.classGraph.spells.find(row=>row.catalogId===catalogId).legacySubclassPrepared=true;
 assert.throws(()=>view.importActive(mutation(view,{destination:'new-campaign',file:forged})),{status:422});
 assert.equal(view.read().revision,restored.revision);

 const collision=structuredClone(exported);
 collision.classGraph.spells.find(row=>row.catalogId===catalogId).sourceKey=source.sourceKey;
 const mixed=view.importActive(mutation(view,{destination:'new-campaign',file:collision}));
 const derived=mixed.multiclassProfile.spellSources.find(row=>row.catalogId===catalogId&&row.classKey===classKey);
 assert.equal(quote(mixed).plan.mode,'manual');
 assert.equal(quote(mixed,derived.sourceKey).source.ability,'wis');
});

test('legacy Wizard book entries keep their own rituals and wait for an explicit preparation',t=>{
 const {store,view,db,context}=configure(t,{legacy:false});
 const {characterId}=context,classId='wizard',classKey='legacy-wizard';
 const catalogId=FIND_FAMILIAR_ID,manual='srd51:2014:spell:mage-hand',fog='srd51:2014:spell:fog-cloud';
 store.catalog.installBundled({version:store.catalog.previewBundled().version});
 view.saveCharacterSheet(mutation(view,{characterId,sheet:{...sheet,className:classId,level:2,counters:[]}}));
 const level=previewClassLevel({classId,fromLevel:2,toLevel:3,constitution:templateStats.abilities.con});
 view.advanceCharacter(mutation(view,{characterId,classId,fromLevel:2,hpMethod:'fixed',hpRoll:null,
  choices:{'wizard:3:spellbook-spells':[catalogId,fog]},reviewedFeatures:level.requiresFeatureReview}));
 view.setSpell(mutation(view,{characterId,catalogId:manual,status:'known'}));
 view.setSpell(mutation(view,{characterId,catalogId,status:'prepared'}));
 view.linkMulticlass(mutation(view,{version:1,characterId,classId,confirmed:true}));
 const entered=view.enterMulticlass(entryRequest(view,{classId:'cleric',selections:[]}));
 const clericKey=entered.multiclassProfile.classes.find(row=>row.classId==='cleric').key;
 const origin=entered.multiclassProfile.spellSources.find(row=>row.catalogId===catalogId);
 assert.deepEqual(origin,{catalogId,sourceKey:'legacy-class-learned',classKey,state:'book',
  legacyLearned:{kind:'spellbook-spells',acquiredLevel:3}});
 assert.ok(!entered.multiclassProfile.spellSources.some(row=>row.catalogId===manual));
 const quote=(snapshot,key=origin.sourceKey,ritual=true)=>view.multiclassCastPlan({version:1,
  characterId:snapshot.context.characterId,expectedRevision:snapshot.revision,catalogId,sourceKey:key,ritual});
 assert.equal(quote(entered,origin.sourceKey,false).plan.mode,'manual');
 assert.equal(quote(entered).plan.mode,'ritual');
 assert.equal(quote(entered).source.ability,'int');
 const untouched=readMulticlassGraph(db,characterId),altered=structuredClone(entered);
 altered.spellbook.find(row=>row.catalogId===catalogId).entry.text+=' changed';
 assert.ok(!multiclassSpellSources(altered,untouched).some(row=>row.catalogId===catalogId));

 const manualCleric=view.saveMulticlassSpellSource(mutation(view,{version:1,characterId,catalogId,classKey:clericKey,
  sourceKey:null,state:'prepared'}));
 assert.equal(quote(manualCleric,manualCleric.multiclassSpellSource.sourceKey,false).source.ability,'wis');
 assert.equal(quote(manualCleric,manualCleric.multiclassSpellSource.sourceKey).plan.mode,'manual');
 const wizardPrepared=view.saveMulticlassSpellSource(mutation(view,{version:1,characterId,catalogId,classKey,
  sourceKey:null,state:'prepared'}));
 assert.equal(quote(wizardPrepared,wizardPrepared.multiclassSpellSource.sourceKey,false).source.ability,'int');
 assert.equal(quote(wizardPrepared).plan.mode,'ritual');
 const file=view.exportActive('with-multiclass');
 assert.equal(file.schemaVersion,7);
 assert.ok(!file.classGraph.spells.some(row=>row.sourceKey===origin.sourceKey));
 const transferred=view.importActive(mutation(view,{destination:'new-campaign',file}));
 assert.deepEqual(transferred.multiclassProfile.spellSources,wizardPrepared.multiclassProfile.spellSources);
});

test('the Life Domain contributes always-prepared spells to its class after entering Wizard',t=>{
 const {store,view,context}=configure(t,{legacy:false});
 const {characterId}=context,classKey='legacy-cleric',catalogId='srd51:2014:spell:bless';
 store.catalog.installBundled({version:store.catalog.previewBundled().version});
 prepareDivine(view,'cleric',2,{installCatalog:false});
 view.linkMulticlass(mutation(view,{version:1,characterId,classId:'cleric',confirmed:true}));
 const entered=view.enterMulticlass(entryRequest(view,{classId:'wizard',selections:[]}));
 const source=entered.multiclassProfile.spellSources.find(row=>row.catalogId===catalogId);
 const counts=entered.multiclassProfile.spellPreparation.find(row=>row.classKey===classKey);
 assert.equal(source.classKey,classKey);
 assert.equal(counts.alwaysPrepared,2);
 assert.equal(counts.ordinaryPrepared,0);
 const cast=view.multiclassCastPlan({version:1,characterId,expectedRevision:entered.revision,
  catalogId,sourceKey:source.sourceKey});
 assert.equal(cast.plan.mode,'slots');
 assert.equal(cast.source.ability,'wis');
 const blocked=view.multiclassCastPlan({version:1,characterId,expectedRevision:entered.revision,
  catalogId,sourceKey:source.sourceKey,ritual:true});
 assert.equal(blocked.plan.mode,'manual');
 assert.equal(blocked.plan.notice,'class-ritual-unconfirmed');
});

function prepareDevotion(view,to){
 const classId='paladin',characterId=view.read().context.characterId;
 view.saveCharacterSheet(mutation(view,{characterId,sheet:{...sheet,className:classId,level:2,counters:[]}}));
 for(let fromLevel=2;fromLevel<to;fromLevel++){
  const toLevel=fromLevel+1;
  const level=previewClassLevel({classId,fromLevel,toLevel,constitution:templateStats.abilities.con});
  const choices={};
  if(toLevel===3)choices['paladin:3:subclass']={id:'paladin-devotion'};
  for(const choice of level.choices.filter(row=>row.kind==='ability-score-improvement-or-feat')){
   choices[choice.id]={increases:{str:2,dex:0,con:0,int:0,wis:0,cha:0}};
  }
  view.advanceCharacter(mutation(view,{characterId,classId,fromLevel,hpMethod:'fixed',hpRoll:null,
   choices,reviewedFeatures:level.requiresFeatureReview}));
 }
}

test('Devotion keeps its oath preparation and Charisma after Paladin enters Wizard',t=>{
 const {store,view,context}=configure(t,{legacy:false});
 const {characterId}=context,classId='paladin',classKey='legacy-paladin';
 store.catalog.installBundled({version:store.catalog.previewBundled().version});
 prepareDevotion(view,17);
 view.linkMulticlass(mutation(view,{version:1,characterId,classId,confirmed:true}));
 const entered=view.enterMulticlass(entryRequest(view,{classId:'wizard',selections:[]}));
 const sources=entered.multiclassProfile.spellSources.filter(row=>row.classKey===classKey);
 const counts=entered.multiclassProfile.spellPreparation.find(row=>row.classKey===classKey);
 assert.equal(sources.length,10);
 assert.equal(counts.alwaysPrepared,10);
 assert.equal(counts.ordinaryPrepared,0);
 const {catalogId,sourceKey}=sources.find(row=>row.catalogId==='srd51:2014:spell:commune');
 assert.equal(entered.spellbook.find(row=>row.catalogId===catalogId).entry.spell.ritual,true);
 const command={version:1,characterId,expectedRevision:entered.revision,catalogId,sourceKey};
 assert.equal(view.multiclassCastPlan(command).source.ability,'cha');
 const restored=view.multiclassCastPlan({...command,ritual:true});
 assert.equal(restored.plan.mode,'manual');
 assert.equal(restored.source,null);
});

function legacySubclassEntry(t,classId,{level=4,terrain='desert'}={}){
 const field=configure(t,{legacy:false});
 const {store,view,context}=field;
 const {characterId}=context;
 store.catalog.installBundled({version:store.catalog.previewBundled().version});
 if(classId==='paladin')prepareDevotion(view,level);
 else prepareDivine(view,classId,level,{terrain,installCatalog:false});
 view.linkMulticlass(mutation(view,{version:1,characterId,classId,confirmed:true}));
 const entered=view.enterMulticlass(entryRequest(view,{classId:'wizard',selections:[]}));
 const wizardKey=entered.multiclassProfile.classes.find(row=>row.classId==='wizard').key;
 return {...field,characterId,classKey:'legacy-'+classId,wizardKey};
}

for(const scenario of [
 {classId:'druid',subclassId:'druid-land',ability:'wis',circle:3,previous:2,
  spells:['create-food-and-water','protection-from-energy']},
 {classId:'cleric',subclassId:'cleric-life',ability:'wis',circle:3,previous:4,
  spells:['beacon-of-hope','revivify']},
 {classId:'paladin',subclassId:'paladin-devotion',ability:'cha',circle:2,previous:2,
  spells:['lesser-restoration','zone-of-truth']},
]){
 const {classId,subclassId,ability,circle,previous}=scenario;
 test(classId+' earns only its own next permanent preparation and preserves it in v16',t=>{
  const {view,db,characterId,classKey,wizardKey}=legacySubclassEntry(t,classId);
  const spellIds=scenario.spells.map(slug=>'srd51:2014:spell:'+slug);
  const keyOfOwn=snapshot=>snapshot.multiclassProfile.spellPreparation.find(row=>row.classKey===classKey);
  const manual=view.saveMulticlassSpellSource(mutation(view,{version:1,characterId,
   catalogId:spellIds[0],classKey:wizardKey,sourceKey:null,state:'prepared',agreement:{note:'Synthetic decision'}}));
  const wizardSource=manual.multiclassSpellSource.sourceKey;
  const wizardStep=view.raiseMulticlass(raiseRequest(view,{classKey:wizardKey,choice:{kind:'manual'}}));
  assert.equal(wizardStep.multiclassRaise.review.legacySubclassSpells,undefined);
  const before=view.read();
  assert.equal(keyOfOwn(before).alwaysPrepared,previous);
  const oldPackage=view.exportActive('with-multiclass');
  assert.equal(oldPackage.schemaVersion,15);
  assert.equal(marker(db).version,29);
  const beforeAgreement=before.multiclassProfile.spellAgreements.find(row=>row.sourceKey===wizardSource);

  const forecast=view.multiclassPlan({characterId,expectedRevision:before.revision,selection:{kind:'raise',classKey}}).plan;
  const sourceKey='class-legacy-subclass-v16-'+classId+'-5';
  const review={subclassId,grants:spellIds.map(catalogId=>({catalogId,threshold:5,level:circle,sourceKey})),unavailable:[]};
  assert.deepEqual(forecast.spellChoices.legacySubclassSpells,review);
  const names=Object.fromEntries(spellIds.map(catalogId=>[catalogId,subclassPreparedSource(catalogId).name.ru]));
  assert.deepEqual(forecast.spellChoices.grantedSpellNames,names);
  assert.equal(forecast.spellChoices.preparation.before[classId].alwaysPrepared,previous);
  assert.equal(forecast.spellChoices.preparation.after[classId].alwaysPrepared,previous+2);

  const command=raiseRequest(view,{classKey,choice:{kind:'manual'}});
  if(classId==='druid'){
   db.exec("CREATE TRIGGER stop_legacy_subclass_step BEFORE INSERT ON user_changes BEGIN SELECT RAISE(ABORT,'synthetic subclass grant failure'); END");
   assert.throws(()=>view.raiseMulticlass(command),/synthetic subclass grant failure/);
   assert.deepEqual(view.read(),before);
   assert.equal(marker(db).version,29);
   db.exec('DROP TRIGGER stop_legacy_subclass_step');
  }
  const saved=view.raiseMulticlass(command);
  assert.equal(saved.multiclassRaise.classLevel,5);
  assert.equal(saved.multiclassRaise.characterLevel,7);
  assert.deepEqual(saved.multiclassRaise.review.legacySubclassSpells,review);
  assert.deepEqual(saved.advancement,before.advancement);
  assert.deepEqual(saved.characterSheet.counters,before.characterSheet.counters);
  assert.equal(keyOfOwn(saved).ordinaryPrepared,0);
  assert.equal(keyOfOwn(saved).alwaysPrepared,previous+2);
  assert.equal(marker(db).version,30);
  assert.deepEqual(saved.multiclassProfile.spellAgreements.find(row=>row.sourceKey===wizardSource),beforeAgreement);
  assert.ok(saved.multiclassProfile.spellSources.some(row=>row.catalogId===spellIds[0]&&row.sourceKey===wizardSource&&row.classKey===wizardKey));
  for(const catalogId of spellIds){
   assert.equal(saved.spellbook.filter(row=>row.catalogId===catalogId).length,1);
   const quoted=view.multiclassCastPlan({version:1,characterId,expectedRevision:saved.revision,catalogId,sourceKey});
   assert.equal(quoted.plan.mode,'slots');
   assert.equal(quoted.source.ability,ability);
  }
  const replay=view.raiseMulticlass(command);
  assert.equal(replay.replayed,true);
  assert.deepEqual(replay.multiclassRaise,saved.multiclassRaise);
  assert.equal(view.read().revision,saved.revision);
  assert.throws(()=>view.saveMulticlassSpellSource(mutation(view,{version:1,characterId,classKey,
   catalogId:spellIds[0],sourceKey,state:'known'})),{status:409});

  const file=view.exportActive('with-multiclass');
  assert.equal(file.schemaVersion,16);
  assert.equal(file.classSchemaVersion,7);
  assert.ok(file.spellAgreements.some(row=>row.sourceKey===wizardSource&&row.agreement.scope.codes.includes('class-list-unconfirmed')));
  const receipt=candidate=>candidate.classGraph.eventReviews.find(row=>row.eventKey===command.mutationId).review;
  const source=candidate=>candidate.classGraph.spells.find(row=>row.catalogId===spellIds[0]&&row.sourceKey===sourceKey);
  for(const edit of [
   candidate=>candidate.schemaVersion=15,
   candidate=>delete receipt(candidate).legacySubclassSpells,
   candidate=>receipt(candidate).legacySubclassSpells.grants[0].threshold=7,
   candidate=>receipt(candidate).legacySubclassSpells.subclassId='wrong-subclass',
   candidate=>source(candidate).classKey=wizardKey,
   candidate=>source(candidate).state='known',
   candidate=>candidate.game.spellbook=candidate.game.spellbook.filter(row=>row.catalogId!==spellIds[1]),
  ]){
   const bad=structuredClone(file);
   edit(bad);
   assert.throws(()=>parseMulticlassTransfer(bad),{status:422});
  }
  const restored=view.importActive(mutation(view,{destination:'new-campaign',file}));
  assert.deepEqual(restored.multiclassProfile.spellSources,saved.multiclassProfile.spellSources);
  assert.deepEqual(restored.multiclassProfile.spellAgreements,saved.multiclassProfile.spellAgreements);
  assert.deepEqual(view.exportActive('with-multiclass').classGraph,file.classGraph);
  assert.equal(view.importActive(mutation(view,{destination:'new-campaign',file:oldPackage}))
   .multiclassProfile.spellPreparation.find(row=>row.classKey===classKey).alwaysPrepared,previous);
 });
}

test('Paladin uses his own oath progression at level 17 and a ritual tag does not grant ritual casting',t=>{
 const {view,classKey,characterId}=legacySubclassEntry(t,'paladin',{level:16});
 const raised=view.raiseMulticlass(raiseRequest(view,{classKey,choice:{kind:'manual'}}));
 const commune=raised.multiclassRaise.review.legacySubclassSpells.grants.find(row=>row.catalogId==='srd51:2014:spell:commune');
 const fields={version:1,characterId,expectedRevision:raised.revision,catalogId:commune.catalogId,sourceKey:commune.sourceKey};
 assert.equal(raised.spellbook.find(row=>row.catalogId===commune.catalogId).entry.spell.ritual,true);
 assert.equal(view.multiclassCastPlan(fields).source.ability,'cha');
 const quote=view.multiclassCastPlan({...fields,ritual:true});
 assert.equal(quote.plan.mode,'manual');
 assert.equal(quote.source,null);
});

test('a confirmed subclass preview remains complete with manually supplied hit points',t=>{
 const {store,view,db,classKey,characterId}=legacySubclassEntry(t,'druid');
 const before=view.read(),request={characterId,expectedRevision:before.revision,selection:{kind:'raise',classKey}};
 const plan=projectMulticlassPreview({...before,characterStats:null},request,()=>readMulticlassGraph(db,characterId),
  {lookupSpell:id=>store.catalog.lookup(new URLSearchParams({id})).entry}).plan;
 assert.equal(plan.mode,'manual');
 assert.equal(plan.reason,'constitution-unconfirmed');
 assert.equal(plan.classId,'druid');
 assert.equal(plan.classKey,classKey);
 assert.deepEqual(plan.classLevel,{before:4,after:5});
 assert.equal(plan.spellChoices.legacySubclassSpells.grants.length,2);

 const raised=view.raiseMulticlass(raiseRequest(view,{classKey,hitPoints:{kind:'manual',maximum:79},choice:{kind:'manual'}}));
 assert.equal(raised.state.maxHp,79);
 assert.deepEqual(raised.multiclassRaise.review.legacySubclassSpells,plan.spellChoices.legacySubclassSpells);
 assert.equal(raised.multiclassRaise.review.hitPointMethod,'manual');
});

test('an installed class card with a missing related spell leaves the subclass step usable',t=>{
 const {view,db,classKey,characterId}=legacySubclassEntry(t,'druid',{terrain:'coast'});
 const missing='srd51:2014:spell:water-breathing',related='srd51:2014:spell:water-walk';
 db.prepare('DELETE FROM catalog_entries WHERE id=?').run(missing);
 const before=view.read();
 const plan=view.multiclassPlan({characterId,expectedRevision:before.revision,selection:{kind:'raise',classKey}}).plan;
 assert.deepEqual(plan.spellChoices.legacySubclassSpells.unavailable,[missing,related].map(catalogId=>({
  catalogId,threshold:5,level:3,reason:'spell-card-unconfirmed',
 })));
 const raised=view.raiseMulticlass(raiseRequest(view,{classKey,choice:{kind:'manual'}}));
 assert.equal(raised.multiclassRaise.classLevel,5);
 assert.deepEqual(raised.multiclassRaise.review.legacySubclassSpells,plan.spellChoices.legacySubclassSpells);
 assert.ok(!raised.spellbook.some(row=>[missing,related].includes(row.catalogId)));
 assert.equal(view.exportActive('with-multiclass').schemaVersion,16);
});

test('a later subclass step preserves a missing card warning and counts the remaining grant',t=>{
 const {view,db,classKey}=legacySubclassEntry(t,'druid');
 const missing='srd51:2014:spell:create-food-and-water';
 db.prepare('DELETE FROM catalog_entries WHERE id=?').run(missing);
 const saved=view.raiseMulticlass(raiseRequest(view,{classKey,choice:{kind:'manual'}}));
 assert.deepEqual(saved.multiclassRaise.review.legacySubclassSpells.unavailable,[
  {catalogId:missing,threshold:5,level:3,reason:'spell-card-unconfirmed'},
 ]);
 assert.equal(saved.multiclassRaise.review.legacySubclassSpells.grants.length,1);
 assert.equal(saved.multiclassProfile.spellPreparation.find(row=>row.classKey===classKey).alwaysPrepared,3);
 assert.equal(saved.spellbook.some(row=>row.catalogId===missing),false);
 const file=view.exportActive('with-multiclass');
 assert.equal(file.schemaVersion,16);
 const restored=view.importActive(mutation(view,{destination:'new-campaign',file}));
 assert.deepEqual(restored.multiclassProfile.spellSources,saved.multiclassProfile.spellSources);
});

test('a restored Circle spell requires a separate protected confirmation and keeps the original level receipt',async t=>{
 const {store,view,db,after,classKey,wizardKey,characterId}=legacySubclassEntry(t,'druid',{terrain:'coast'});
 const catalogId='srd51:2014:spell:water-breathing',related='srd51:2014:spell:water-walk';
 db.prepare('DELETE FROM catalog_entries WHERE id=?').run(catalogId);
 const levelCommand=raiseRequest(view,{classKey,choice:{kind:'manual'}});
 const saved=view.raiseMulticlass(levelCommand),eventKey=levelCommand.mutationId;
 const pending=snapshot=>snapshot.multiclassProfile.legacySubclassPreparation?.missing;
 assert.deepEqual(pending(saved).map(row=>[row.catalogId,row.eventKey,row.available]),[[catalogId,eventKey,false],[related,eventKey,false]]);

 const token=randomUUID().replaceAll('-','').repeat(2);
 const publicOrigin='https://subclass-reconciliation.invalid';
 const authenticate=value=>value===token?player:null;
 const app=createApp(store,{publicOrigin,individualWrites:true,classAdvancement:true,
  sessions:{authenticate,check:authenticate,login(){},logout(){}}});
 await new Promise((resolve,reject)=>{
  app.once('error',reject); app.listen(0,'127.0.0.1',resolve);
 });
 after.push(async()=>{
  app.closeAllConnections();
  await new Promise(resolve=>app.close(resolve));
 });
 const call=(body,cookie=true)=>fetch('http://127.0.0.1:'+app.address().port+'/api/class-advancement/multiclass-spell-source',{
  method:'POST',body:JSON.stringify(body),headers:{Origin:publicOrigin,'Content-Type':'application/json',
   'X-Skaz-View':windowName,'X-Skaz-Identity':player,'X-Skaz-Client':'local-v1',
   ...(cookie?{Cookie:'__Host-skaz-session='+token}:{})},
 });
 const confirm=(extra={})=>mutation(view,{version:1,characterId,catalogId,classKey,sourceKey:null,
  legacySubclassEventKey:eventKey,state:'always-prepared',...extra});
 assert.equal((await call(confirm(),false)).status,401);
 assert.equal((await call(confirm())).status,409);
 assert.equal(view.read().revision,saved.revision);

 store.catalog.installBundled({version:store.catalog.previewBundled().version});
 assert.deepEqual(pending(view.read()).map(row=>row.available),[true,true]);
 assert.equal((await call(confirm({classKey:wizardKey}))).status,409);
 assert.equal((await call(confirm({legacySubclassEventKey:randomUUID()}))).status,409);
 assert.equal((await call(confirm({specialtyId:'artificer-armorer'}))).status,422);
 const wizard=view.saveMulticlassSpellSource(mutation(view,{version:1,characterId,catalogId,classKey:wizardKey,
  sourceKey:null,state:'prepared'}));
 const otherSource=wizard.multiclassSpellSource.sourceKey;
 assert.equal(pending(wizard).length,2);
 const command=confirm();
 const response=await call(command);
 assert.equal(response.status,200,await response.clone().text());
 const reconciled=await response.json(),sourceKey=reconciled.multiclassSpellSource.sourceKey;
 assert.equal(reconciled.multiclassSpellSource.legacySubclassEventKey,eventKey);
 assert.deepEqual(pending(reconciled).map(row=>row.catalogId),[related]);
 assert.equal(reconciled.multiclassProfile.spellPreparation.find(row=>row.classKey===classKey).alwaysPrepared,3);
 assert.deepEqual(reconciled.multiclassProfile.spellSources.filter(row=>row.catalogId===catalogId).map(row=>row.sourceKey).sort(),
  [otherSource,sourceKey].sort());
 assert.equal(reconciled.spellbook.filter(row=>row.catalogId===catalogId).length,1);
 const quote=view.multiclassCastPlan({version:1,characterId,expectedRevision:reconciled.revision,catalogId,sourceKey,ritual:true});
 assert.equal(quote.plan.mode,'ritual');
 assert.equal(quote.source.ability,'wis');
 assert.equal((await (await call(command)).json()).replayed,true);
 assert.equal((await call(confirm())).status,409);
 assert.deepEqual(view.raiseMulticlass(levelCommand).multiclassRaise,saved.multiclassRaise);

 const exported=view.exportActive('with-multiclass');
 assert.equal(exported.schemaVersion,16);
 const forged=structuredClone(exported);
 forged.classGraph.spells.find(row=>row.sourceKey===sourceKey).sourceKey='class-legacy-subclass-v16-reconciled-'+randomUUID();
 assert.throws(()=>parseMulticlassTransfer(forged),/recorded subclass spell source/);
 const restored=view.importActive(mutation(view,{destination:'new-campaign',file:exported}));
 assert.deepEqual(restored.multiclassProfile.spellSources,reconciled.multiclassProfile.spellSources);
 assert.deepEqual(pending(restored),pending(reconciled));
 assert.deepEqual(view.exportActive('with-multiclass').classGraph,exported.classGraph);
});

test('a recorded Mystic Arcanum uses only its own counter and recovers after a long rest',async t=>{
 const {store,view,context,after}=configure(t,{legacy:false});
 const {characterId}=context;
 const pact={id:'pact-fifth',name:'Договор',current:2,max:3};
 const shared={id:'shared-first',name:'Общие',current:1,max:2};
 store.catalog.installBundled({version:store.catalog.previewBundled().version});
 view.saveCharacterSheet(mutation(view,{characterId,sheet:{...sheet,className:'warlock',level:10,counters:[pact,shared]}}));
 view.saveCharacterStats(mutation(view,{characterId,stats:{...templateStats,
  abilities:{...templateStats.abilities,int:14,cha:18}}}));
 const plan=previewClassLevel({classId:'warlock',fromLevel:10,toLevel:11,constitution:14});
 const catalogId=spellChoiceOptions('warlock',11,'mystic-arcanum')[0].spellId;
 view.advanceCharacter(mutation(view,{characterId,classId:'warlock',fromLevel:10,hpMethod:'fixed',hpRoll:null,
  choices:{'warlock:11:mystic-arcanum':[catalogId],
   'warlock:11:known-spells':[spellChoiceOptions('warlock',11,'known-spells')[0].spellId]},
  reviewedFeatures:plan.requiresFeatureReview}));
 view.linkMulticlass(mutation(view,{version:1,characterId,classId:'warlock',confirmed:true}));
 view.enterMulticlass(entryRequest(view,{classId:'wizard',selections:[]}));
 for(const row of [{pool:'shared',circle:1,counterId:shared.id},{pool:'pact',circle:5,counterId:pact.id}]){
  view.bindMulticlassSlot(mutation(view,{version:1,characterId,...row}));
 }
 const before=view.read(),grant=before.multiclassProfile.arcanumGrants[0];
 assert.ok(!before.multiclassProfile.spellSources.some(row=>row.catalogId===catalogId));
 const ordinary=before.advancement.spells.find(row=>row.choiceId.endsWith(':known-spells')).catalogId;
 const known=before.multiclassProfile.spellSources.find(row=>row.catalogId===ordinary);
 assert.deepEqual(known.legacyLearned,{kind:'known-spells',acquiredLevel:11});
 assert.equal(known.state,'known');
 const {sourceKey,counterId}=grant;
 assert.deepEqual(grant,{catalogId,sourceKey:'legacy-warlock-arcanum',classKey:'legacy-warlock',grant:'mystic-arcanum',
  circle:6,counterId:'class-warlock-arcanum-6',remaining:1});

 const token=randomUUID().replaceAll('-','').repeat(2);
 const authenticate=value=>value===token?player:null,publicOrigin='https://multiclass-arcanum.invalid';
 const app=createApp(store,{publicOrigin,individualWrites:true,classAdvancement:true,
  sessions:{authenticate,check:authenticate,login(){},logout(){}}});
 await new Promise((resolve,reject)=>{
  app.once('error',reject); app.listen(0,'127.0.0.1',resolve);
 });
 after.push(async()=>{
  app.closeAllConnections();
  await new Promise(resolve=>app.close(resolve));
 });
 const call=(path,body)=>fetch('http://127.0.0.1:'+app.address().port+'/api/resources/'+path,{
  method:body?'POST':'GET',...(body?{body:JSON.stringify(body)}:{}),
  headers:{Origin:publicOrigin,'Content-Type':'application/json','X-Skaz-View':windowName,'X-Skaz-Identity':player,
   'X-Skaz-Client':'local-v1',Cookie:'__Host-skaz-session='+token},
 });
 const quote=async(extra={mode:'arcanum'})=>{
  const snapshot=view.read();
  const response=await call('multiclass-cast?'+new URLSearchParams({version:'1',
   characterId:snapshot.context.characterId,expectedRevision:String(snapshot.revision),catalogId,sourceKey,...extra}));
  assert.equal(response.status,200,await response.clone().text());
  return response.json();
 };
 const selected=await quote();
 const cost={kind:'counter',counterId,level:6};
 assert.equal(selected.plan.mode,'arcanum');
 assert.equal(selected.source.ability,'cha');
 assert.deepEqual(selected.plan.options,[{pool:'arcanum',circle:6,maximum:1,remaining:1,
  rest:'long-rest',counterId,cost,availability:'available'}]);
 assert.equal((await quote({})).plan.mode,'manual');
 assert.equal((await quote({mode:'arcanum',catalogId:'srd51:2014:spell:hex'})).plan.mode,'manual');

 const cast=(snapshot,castCost,arcanum=true)=>{
  const prepared=Casting.prepare(snapshot,catalogId,castCost);
  return mutation(view,{context:snapshot.context,resource:{kind:'cast',operation:'cast',command:prepared,
   classSource:sourceKey,...(arcanum?{arcanum:true}:{})},delta:1,before:prepared.before,maximum:prepared.maximum});
 };
 assert.equal((await call('change',cast(before,cost,false))).status,409);
 assert.equal((await call('change',cast(before,{...cost,counterId:pact.id}))).status,409);
 assert.equal((await call('change',cast(before,{...cost,level:7}))).status,409);
 const request=cast(before,{...cost,counterId:pact.id},false);
 delete request.resource.classSource;
 const overlooked=await call('change',request);
 assert.equal(overlooked.status,409);
 assert.match((await overlooked.json()).error,/подтверди ручное отклонение/);
 assert.deepEqual(view.read(),before);

 const exception={...request,resource:{...request.resource,arcanumException:true}};
 const manualCast=await call('change',exception);
 assert.equal(manualCast.status,200,await manualCast.clone().text());
 const manualSaved=await manualCast.json();
 assert.equal(manualSaved.resourceReceipt.resource.arcanumException,true);
 assert.equal(manualSaved.multiclassProfile.arcanumGrants[0].remaining,1);
 assert.equal(manualSaved.characterSheet.counters.find(row=>row.id===pact.id).current,1);
 view.undoResource(mutation(view,{characterId,targetMutationId:exception.mutationId}));
 assert.deepEqual(view.read().characterSheet.counters,before.characterSheet.counters);

 const command=cast(view.read(),cost);
 const response=await call('change',command);
 assert.equal(response.status,200,await response.clone().text());
 const saved=await response.json();
 assert.deepEqual(saved.resourceReceipt.castingOrigin,{source:selected.source,pool:'arcanum',circle:6,mode:'arcanum'});
 assert.equal(saved.multiclassProfile.arcanumGrants[0].remaining,0);
 assert.equal((await quote()).plan.options[0].availability,'spent');
 const replay=await (await call('change',command)).json();
 assert.equal(replay.replayed,true);
 assert.deepEqual(replay.resourceReceipt,saved.resourceReceipt);
 view.undoResource(mutation(view,{characterId,targetMutationId:command.mutationId}));
 assert.deepEqual(view.read().characterSheet.counters,before.characterSheet.counters);
 assert.equal((await call('change',cast(view.read(),cost))).status,200);

 const rest=async restKind=>{
  const response=await call('multiclass-rest',mutation(view,{version:1,characterId,rest:restKind}));
  assert.equal(response.status,200,await response.clone().text());
  return response.json();
 };
 const short=await rest('short-rest');
 assert.deepEqual(short.multiclassRest.changes,[{counterId:pact.id,before:2,after:3}]);
 assert.equal(short.multiclassProfile.arcanumGrants[0].remaining,0);
 const long=await rest('long-rest');
 assert.deepEqual(long.multiclassRest.changes,[{counterId:shared.id,before:1,after:2},{counterId,before:0,after:1}]);
 assert.equal((await quote()).plan.options[0].remaining,1);

 view.changeCharacterCounter(mutation(view,{characterId,counterId,delta:1}));
 const exceptional=(await quote()).plan.options[0];
 assert.equal(exceptional.remaining,null);
 assert.equal(exceptional.cost,null);
 const manual=await rest('long-rest');
 assert.deepEqual(manual.multiclassRest.changes,[]);
 assert.equal(manual.characterSheet.counters.find(row=>row.id===counterId).current,2);
 view.changeCharacterCounter(mutation(view,{characterId,counterId,delta:-1}));

 const file=view.exportActive('with-multiclass');
 assert.equal(file.schemaVersion,7);
 const restored=view.importActive(mutation(view,{destination:'new-campaign',file}));
 assert.deepEqual(restored.multiclassProfile.arcanumGrants,[grant]);
 assert.deepEqual((await quote()).source,selected.source);
 const raised=view.raiseMulticlass(raiseRequest(view,{classKey:'legacy-warlock',choice:{kind:'manual'}}));
 assert.equal(raised.multiclassProfile.arcanumGrants,undefined);
 assert.equal((await quote()).plan.mode,'manual');
});

test('a linked Warlock 4 ledger does not prove which invocation will be available at Warlock 5',t=>{
 const {view,context}=legacyWarlock(t,'blade',4);
 const before=view.read(),classKey='legacy-warlock';
 const forecast=view.multiclassPlan({characterId:context.characterId,expectedRevision:before.revision,
  selection:{kind:'raise',classKey}}).plan.features;
 assert.equal(before.multiclassProfile.ritualGrants,undefined);
 assert.equal(forecast.before.attackAction.standard.extraAttackLimit,1);
 assert.equal(forecast.after.attackAction.standard.extraAttackLimit,null);
 assert.deepEqual(forecast.after.attackAction.standard.unknown,[{classId:'warlock',code:'pact-weapon-unverified'}]);
 const after=view.raiseMulticlass(raiseRequest(view,{classKey,choice:{kind:'manual'}}));
 assert.equal(after.advancement.level,4);
 assert.deepEqual(after.multiclassProfile.features.attackAction.standard,forecast.after.attackAction.standard);
});

test('Cleric and Paladin share a recorded Channel Divinity counter across both kinds of rest',async t=>{
 const {store,view,context,after}=configure(t,{legacy:false});
 const {characterId}=context,counterId='class-cleric-channel';
 const manual={id:'manual-paladin-channel',name:'Ручной счётчик паладина',current:0,max:1};
 view.saveCharacterSheet(mutation(view,{characterId,sheet:{...sheet,className:'cleric',level:6,counters:[manual]}}));
 view.saveCharacterStats(mutation(view,{characterId,stats:{...templateStats,
  abilities:{...templateStats.abilities,str:14,wis:16,cha:16}}}));
 view.bindClassResources(mutation(view,{characterId,classId:'cleric',bindings:[],create:[counterId]}));
 view.changeCharacterCounter(mutation(view,{characterId,counterId,delta:-1}));
 view.linkMulticlass(mutation(view,{version:1,characterId,classId:'cleric',confirmed:true}));
 const entered=view.enterMulticlass(entryRequest(view,{classId:'paladin',selections:[]}));
 const paladin=entered.multiclassProfile.classes.find(row=>row.classId==='paladin').key;
 view.raiseMulticlass(raiseRequest(view,{classKey:paladin,choice:{kind:'manual'}}));
 const before=view.raiseMulticlass(raiseRequest(view,{classKey:paladin,choice:{kind:'manual'}}));
 const channel={counterId,remaining:1,maximum:2};
 assert.deepEqual(before.multiclassProfile.features.channelDivinity,
  {maximum:2,effectClassIds:['cleric','paladin'],counter:channel});

 const token=randomUUID().replaceAll('-','').repeat(2);
 const authenticate=value=>value===token?player:null,publicOrigin='https://multiclass-channel.invalid';
 const app=createApp(store,{publicOrigin,individualWrites:true,classAdvancement:true,
  sessions:{authenticate,check:authenticate,login(){},logout(){}}});
 await new Promise((resolve,reject)=>{
  app.once('error',reject); app.listen(0,'127.0.0.1',resolve);
 });
 after.push(async()=>{
  app.closeAllConnections();
  await new Promise(resolve=>app.close(resolve));
 });
 const call=(path,body,user=player)=>fetch('http://127.0.0.1:'+app.address().port+'/api/resources/'+path,{
  method:body?'POST':'GET',...(body?{body:JSON.stringify(body)}:{}),
  headers:{Origin:publicOrigin,'Content-Type':'application/json','X-Skaz-View':windowName,'X-Skaz-Identity':user,
   'X-Skaz-Client':'local-v1',...(user===player?{Cookie:'__Host-skaz-session='+token}:{})},
 });
 const rest=(rest='short-rest')=>mutation(view,{version:1,characterId,rest});
 const quote=async(rest='short-rest')=>{
  const response=await call('multiclass-rest?'+new URLSearchParams({version:'1',
   characterId,expectedRevision:String(view.read().revision),rest}));
  assert.equal(response.status,200,await response.clone().text());
  return (await response.json()).channelDivinity;
 };
 const expected={counterId,before:1,after:2};
 assert.deepEqual(await quote(),{...channel,change:expected});
 assert.deepEqual(await quote('long-rest'),{...channel,change:expected});
 const command=rest();
 assert.equal((await call('multiclass-rest',command,other)).status,401);

 const short=await call('multiclass-rest',command);
 assert.equal(short.status,200,await short.clone().text());
 const rested=await short.json();
 assert.deepEqual(rested.multiclassRest.changes,[expected]);
 assert.deepEqual(rested.characterSheet.counters.find(row=>row.id===manual.id),manual);
 const retry=await (await call('multiclass-rest',command)).json();
 assert.equal(retry.replayed,true);
 assert.deepEqual(retry.multiclassRest,rested.multiclassRest);
 assert.equal((await quote()).change,null);

 for(let spent=0;spent<2;spent++)view.changeCharacterCounter(mutation(view,{characterId,counterId,delta:-1}));
 const long=await (await call('multiclass-rest',rest('long-rest'))).json();
 assert.deepEqual(long.multiclassRest.changes,[{counterId,before:0,after:2}]);
 view.changeCharacterCounter(mutation(view,{characterId,counterId,delta:1}));
 assert.deepEqual(await quote(),{counterId,remaining:null,maximum:2,change:null});
 const exceptional=await (await call('multiclass-rest',rest())).json();
 assert.deepEqual(exceptional.multiclassRest.changes,[]);
 assert.equal(exceptional.characterSheet.counters.find(row=>row.id===counterId).current,3);
 assert.deepEqual(exceptional.characterSheet.counters.find(row=>row.id===manual.id),manual);

 const file=view.exportActive('with-multiclass');
 const transferred=view.importActive(mutation(view,{destination:'new-campaign',file}));
 assert.deepEqual(transferred.multiclassProfile.features.channelDivinity,exceptional.multiclassProfile.features.channelDivinity);
});

test('Arcane Recovery keeps a legacy spent counter as evidence with an unconfirmed game day',t=>{
 const {view,context}=configure(t,{legacy:false});
 const characterId=context.characterId,shared='wizard-fifth',legacy='class-wizard-arcane-recovery';
 view.saveCharacterSheet(mutation(view,{characterId,sheet:{...sheet,className:'wizard',level:9,
  counters:[{id:shared,name:'Общие 5',current:0,max:2}]}}));
 view.saveCharacterStats(mutation(view,{characterId,stats:{...templateStats,
  abilities:{...templateStats.abilities,int:16,con:12}}}));
 view.bindClassResources(mutation(view,{characterId,classId:'wizard',bindings:[],create:[legacy]}));
 view.changeCharacterCounter(mutation(view,{characterId,counterId:legacy,delta:-1}));
 view.linkMulticlass(mutation(view,{version:1,characterId,classId:'wizard',confirmed:true}));
 view.enterMulticlass(entryRequest(view,{classId:'artificer',selections:[]}));
 view.bindMulticlassSlot(mutation(view,{version:1,characterId,pool:'shared',circle:5,counterId:shared}));
 const before=view.read(),command=mutation(view,{version:1,characterId,rest:'short-rest',
  arcaneRecovery:{day:2,slots:[{counterId:shared,count:1}]}});
 const plan=view.multiclassRestPlan({version:1,characterId,expectedRevision:before.revision,rest:'short-rest',arcaneRecoveryDay:2});
 assert.equal(plan.arcaneRecovery.previousUses,0);
 assert.deepEqual(plan.arcaneRecovery.legacyCounter,{counterId:legacy,remaining:0});
 assert.deepEqual(plan.arcaneRecovery.warnings,['legacy-counter-day-unconfirmed']);

 const result=view.restMulticlass(command),record=result.multiclassRest.arcaneRecovery;
 assert.deepEqual(record.legacyCounter,plan.arcaneRecovery.legacyCounter);
 assert.deepEqual(record.warnings,['legacy-counter-day-unconfirmed']);
 assert.equal(result.characterSheet.counters.find(row=>row.id===legacy).current,0);
 assert.equal(result.characterSheet.counters.find(row=>row.id===shared).current,1);
 const portable=view.exportActive('with-multiclass');
 assert.equal(portable.schemaVersion,10);
 assert.equal(portable.classSchemaVersion,7);
 assert.deepEqual(parseMulticlassTransfer(portable).graph.arcaneRecoveries,[record]);
 const tampered=structuredClone(portable);
 tampered.arcaneRecoveries[0].legacyCounter.counterId=shared;
 assert.throws(()=>parseMulticlassTransfer(tampered),{status:422});
 const observationRemoved=structuredClone(portable);
 delete observationRemoved.arcaneRecoveries[0].legacyCounter;
 observationRemoved.arcaneRecoveries[0].warnings=[];
 assert.throws(()=>parseMulticlassTransfer(observationRemoved),{status:422});
});

function sqliteFailure(db,enabled) {
 db.exec(enabled?
  "CREATE TRIGGER stop_multiclass_baseline BEFORE INSERT ON user_changes BEGIN SELECT RAISE(ABORT,'synthetic composition failure'); END":
  'DROP TRIGGER stop_multiclass_baseline');
}

test('multiclass transfer, queued spend and undo preserve only matching feat agreements',t=>{
 const {store,view,request}=configure(t,{chromaticDragonCounterWrites:true});
 const catalogId='legacy:2014:mechanic:feat-gift-of-chromatic-dragon';
 const pack=JSON.parse(readFileSync(new URL('../catalog/legacy-2014-setting-feats.json',import.meta.url),'utf8'));
 store.catalog.importEntries(pack,{apply:true,withBundledLinks:true});
 view.linkMulticlass(request);
 const {multiclassEntry:{classKey}}=view.enterMulticlass(entryRequest(view,{classId:'wizard',agreedWithGm:true,selections:[]}));
 const acquired=view.raiseMulticlass(raiseRequest(view,{classKey,choice:{kind:'feat',feat:{catalogId,agreedWithGm:true}}}));
 const ids=acquired.classFeats.find(row=>row.catalogId===catalogId).chargeCounters;
 const fixed=ids['chromatic-dragon-infusion'],flex=ids['chromatic-dragon-resistance'];
 const sheet=acquired.characterSheet;
 sheet.counters=sheet.counters.map(c=>c.id===flex?{...c,current:6,max:5}:c.id===fixed?{...c,max:2}:c);
 const agreements=Rules.warnings({sheet,featCounterMaxima:acquired.featCounterMaxima})
   .map(item=>Rules.acknowledge(item,'Note '+item.key));
 assert.equal(agreements.length,4);
 sheet.ruleAcknowledgements=agreements;
 view.saveCharacterSheet(mutation(view,{characterId:acquired.context.characterId,sheet}));
 const file=view.exportActive('with-multiclass');
 const receive=file=>mutation(view,{destination:'new-campaign',file});
 const forged=structuredClone(file);
 const manual=sheet.counters.find(c=>c.id==='manual-reserve');
 const fake=Rules.warnings({sheet,featCounterMaxima:[{counterId:manual.id,maximum:1}]})
   .find(item=>item.key==='feat-limit:'+manual.id);
 forged.game.characterSheet.ruleAcknowledgements.push(Rules.acknowledge(fake));
 const before=view.read();
 assert.throws(()=>view.importActive(receive(forged)),{status:422});
 assert.deepEqual(view.read(),before);
 const transfer=receive(file);
 const imported=view.importActive(transfer);
 assert.equal(view.importActive(transfer).replayed,true);
 assert.deepEqual(imported.characterSheet.ruleAcknowledgements,agreements);
 const client=createContext({});
 for(const module of ['health','resource-queue']){
  runInContext(readFileSync(new URL('../client/'+module+'.js',import.meta.url),'utf8'),client);
 }
 const Queue=runInContext('SkazResourceQueue',client);
 const data=new Map();
 const storage={getItem:key=>data.get(key),setItem:(key,value)=>data.set(key,value)};
 const queue=new Queue(storage,'multiclass-feat');
 queue.resetBaseline(view.read());
 const spend=queue.enqueue({kind:'counter',counterId:flex},-1,randomUUID());
 const retained=agreements.filter(row=>row.key!=='counter:'+flex);
 assert.deepEqual(structuredClone(queue.snapshot.characterSheet.ruleAcknowledgements),retained);
 queue.enqueueUndo(spend.mutationId,randomUUID());
 const resumed=new Queue(storage,'multiclass-feat');
 assert.equal(resumed.length,2);
 assert.deepEqual(structuredClone(resumed.snapshot.characterSheet.ruleAcknowledgements),retained);
 for(const remaining of [1,0]){
  const command=structuredClone(resumed.head);
  const applied=view.changeResource(command);
  const retry=view.changeResource(command);
  assert.equal(retry.replayed,true);
  resumed.acknowledge(command,retry);
  assert.equal(resumed.length,remaining);
  assert.deepEqual(applied.characterSheet.ruleAcknowledgements,retained);
 }
 const restored=view.read();
 assert.deepEqual(structuredClone(resumed.snapshot.characterSheet),restored.characterSheet);
 assert.equal(restored.characterSheet.counters.find(c=>c.id===flex).current,6);
 assert.deepEqual(restored.characterSheet.ruleAcknowledgements,retained);
 const advanced=view.raiseMulticlass(raiseRequest(view,{classKey,choice:{kind:'manual'}}));
 assert.equal(advanced.characterSheet.level,9);
 assert.deepEqual(advanced.characterSheet.ruleAcknowledgements,retained);
 const warning=key=>advanced.profileRuleWarnings.find(item=>item.key===key);
 assert.equal(warning('feat-limit:'+fixed).acknowledged,true);
 assert.equal(warning('feat-limit:'+flex).acknowledged,false);
 assert.equal(warning('feat-limit:'+flex).maximum,4);
 assert.equal(warning('counter:'+flex).acknowledged,false);
 assert.equal(warning('counter:'+manual.id).acknowledged,true);
});

test('unknown proficiency never turns a stored feat agreement into a zero limit',t=>{
 const {store,view}=preparedMulticlass(t,{chromaticDragonCounterWrites:true});
 const catalogId='legacy:2014:mechanic:feat-gift-of-chromatic-dragon';
 const pack=JSON.parse(readFileSync(new URL('../catalog/legacy-2014-setting-feats.json',import.meta.url),'utf8'));
 store.catalog.importEntries(pack,{apply:true,withBundledLinks:true});
 const acquired=view.raiseMulticlass(raiseRequest(view,{choice:{kind:'feat',feat:{catalogId}}}));
 const ids=acquired.classFeats.find(row=>row.catalogId===catalogId).chargeCounters;
 const resistance=ids['chromatic-dragon-resistance'];
 const characterId=acquired.context.characterId;
 const raise=extra=>view.raiseMulticlass(raiseRequest(view,{classKey:'wizard-class',choice:{kind:'manual'},...extra}));
 for(let i=0;i<10;i++)raise();
 const baseline=view.read();
 assert.equal(baseline.characterSheet.level,20);
 const sheet=baseline.characterSheet;
 sheet.counters=sheet.counters.map(c=>c.id===resistance?{...c,max:7,current:0}:c);
 const item=Rules.warnings({sheet,featCounterMaxima:baseline.featCounterMaxima}).find(row=>row.key==='feat-limit:'+resistance);
 assert.equal(item.maximum,6);
 sheet.ruleAcknowledgements=[Rules.acknowledge(item,'Особый предел')];
 view.saveCharacterSheet(mutation(view,{characterId,sheet}));
 const advanced=raise({hitPoints:{kind:'manual',maximum:125}});
 assert.equal(advanced.characterSheet.level,21);
 const transfer=view.importActive(mutation(view,{destination:'new-campaign',file:view.exportActive('with-multiclass')}));
 for(const snapshot of [advanced,transfer]){
  assert.equal(snapshot.featCounterMaxima.find(row=>row.counterId===resistance).maximum,null);
  assert.equal(snapshot.featCounterMaxima.find(row=>row.counterId===ids['chromatic-dragon-infusion']).maximum,1);
  assert.equal(snapshot.profileRuleWarnings.some(row=>row.key===item.key),false);
  assert.deepEqual(snapshot.characterSheet.ruleAcknowledgements,sheet.ruleAcknowledgements);
  const row=snapshot.characterSheet.counters.find(c=>c.id===resistance);
  assert.deepEqual([row.current,row.max,row.maximumOverridden],[0,7,true]);
 }
 const rested=view.restMulticlass(mutation(view,{version:1,characterId:transfer.context.characterId,rest:'long-rest'}));
 assert.equal(rested.characterSheet.counters.find(c=>c.id===resistance).current,7);
 assert.deepEqual(rested.characterSheet.ruleAcknowledgements,sheet.ruleAcknowledgements);
});

test('sheet order is only a display hint when the starting class is unknown',()=>{
 const a={key:'a',classId:'artificer',level:3},w={key:'w',classId:'wizard',level:7},b={key:'b',classId:'bard',level:1};
 const profile={classes:Object.freeze([a,b,w]),entryTraining:[{classKey:'b',heroLevel:11}],firstClassKey:null};
 const label='Волшебник 6 / Изобретатель 3';
 assert.deepEqual(displayClassRows(profile,label),[w,a,b]);
 assert.equal(profile.firstClassKey,null);
 assert.deepEqual(displayClassRows({...profile,firstClassKey:'a'},label),[a,w,b]);
 for(const invalid of [null,'Волшебник','Волшебник / Маг','Волшебник 6 / Воин 3',label+' / Бард 1']){
  assert.deepEqual(displayClassRows(profile,invalid),[a,w,b]);
 }
});
