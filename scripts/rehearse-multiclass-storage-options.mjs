import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {readFile,mkdtemp,rm,rmdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {isDeepStrictEqual} from 'node:util';
import {createContext,runInContext} from 'node:vm';

import {openStore} from '../server/store.mjs';
import {createApp} from '../server/app.mjs';
import {createAccess,createUserReader} from '../server/access.mjs';
import {readAdvancement} from '../server/class-advancement-store.mjs';
import {AppError} from '../server/state.mjs';
import {readCharacterStats,templateStats,writeCharacterStats} from '../server/character-stats.mjs';
import {readCharacterSheet,writeCharacterSheet} from '../server/character-sheet.mjs';
import {readInventory} from '../server/inventory.mjs';
import {readSpellbook} from '../server/spellbook.mjs';
import {classList,classProgression,previewClassLevel,recognizedSheetClass} from '../server/class-progression.mjs';
import {ASI_CHOICE,advancementFeats,validateFeatOrigin} from '../server/class-feats.mjs';
import {isReviewedCatalogEntry} from '../server/catalog.mjs';
import {importTransfer,validateTransfer} from '../server/transfer.mjs';
import {activeSelection,ensureView} from '../server/views.mjs';
import {contextIds,joinState,readEntities} from '../server/entities.mjs';
import {privateDatabaseBackup} from './private-backup.mjs';
import {previewMulticlassAdvancement} from './rehearse-multiclass-plan-2014.mjs';
import {classSpellcastingFacts} from './rehearse-multiclass-spellcasting-2014.mjs';
import {previewClassSpellCastCosts,previewMulticlassSlotRecovery} from './rehearse-multiclass-cast-slots-2014.mjs';

// This rehearsal always generates its own source and restored copy.
if(process.argv.length!==2)throw new Error('No database arguments are accepted');
const feats=JSON.parse(await readFile(new URL('../catalog/legacy-2014-phb-feats-first.json',import.meta.url),'utf8'));
const directory=await mkdtemp(join(tmpdir(),'skaz-multiclass-rehearsal-'));
const original=join(directory,'source.sqlite');
const copy=join(directory,'rehearsal.sqlite');
const snapshotCopy=join(directory,'concurrent-reader.sqlite');
const options={classAdvancement:true, featWrites:true};
const feat='legacy:2014:mechanic:feat-grappler';
const shield='srd51:2014:spell:shield';
const catalogOrigin={catalogId:feat,agreedWithGm:false};
const game=(store)=>({mutationId:randomUUID(),expectedRevision:store.read().revision,characterId:store.read().context.characterId});
const comparable=({exportedAt,...record})=>record;
function classGraph(db,characterId) {
 const all=sql=>db.prepare(sql).all(characterId).map(row=>({...row}));
 const subclasses=all('SELECT class_key AS classKey,subclass_id AS subclassId,origin FROM rehearsal_subclasses WHERE character_id=? ORDER BY class_key');
 const slotBindings=all('SELECT pool,circle,counter_id AS counterId FROM rehearsal_slot_bindings WHERE character_id=? ORDER BY pool,circle');
 const [origin]=all('SELECT first_class_key AS classKey FROM rehearsal_origin WHERE character_id=?');
 return {
  ...(subclasses.length?{subclasses}:{}),
  ...(slotBindings.length?{slotBindings}:{}),
  classes:all(`SELECT class_key AS key, class_id AS classId, manual_name AS manualName,
   class_level AS level, confirmed FROM rehearsal_classes WHERE character_id=? ORDER BY class_key`),
  firstClassKey:origin?.classKey??null,
  events:all(`SELECT event_key AS key,class_key AS classKey,class_before AS classBefore,class_after AS classAfter,
   hero_before AS heroBefore,hero_after AS heroAfter FROM rehearsal_events WHERE character_id=? ORDER BY event_key`),
  feats:all(`SELECT event_key AS eventKey,origin_json AS origin
   FROM rehearsal_feats WHERE character_id=? ORDER BY event_key`).map(row=>({...row,origin:JSON.parse(row.origin)})),
  spells:all(`SELECT catalog_id AS catalogId,source_key AS sourceKey,class_key AS classKey,state
   FROM rehearsal_spell_sources WHERE character_id=? ORDER BY catalog_id,source_key`),
 };
}

// Use the reader's authorized active character and transaction for both formats.
function createDraftReader(db,access,userId,clientViewId,afterCabinetRead=()=>{},guard) {
 return createUserReader(db,access,userId,clientViewId,(viewId,active)=>({
  read(){
   const context=active();
   const entities=readEntities(db,viewId);
   const id=context.characterId;
   const cabinet={
    state:joinState({campaign:entities.campaign.data,character:entities.character.data,session:entities.session.data}),
    characterStats:readCharacterStats(db,id),
    characterSheet:readCharacterSheet(db,id),
    spellbook:readSpellbook(db,id),
    inventory:readInventory(db,id),
   };
   // The synthetic second connection may commit here while this reader holds its snapshot.
   afterCabinetRead();
   const graph=validateDraftGraph(classGraph(db,id));
   return {
    context:{...context},
    revision:entities.revision,
    cabinet,
    draftGraph:graph.classes.length?graph:null,
    legacyFeats:advancementFeats(readAdvancement(db,id)),
   };
  },
 }),guard);
}

function inWriteTransaction(db,work) {
 db.exec('BEGIN IMMEDIATE');
 try{
  const value=work();
  db.exec('COMMIT');
  return value;
 }catch(error){db.exec('ROLLBACK');throw error;}
}

function checkConcurrentCabinetRead(path,userId,clientViewId,old) {
 const writer=new DatabaseSync(path);
 const readerDb=new DatabaseSync(path);
 try{
  writer.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON');
  assert.equal(writer.prepare('PRAGMA journal_mode').get().journal_mode,'wal');
  readerDb.exec('PRAGMA foreign_keys=ON');
  const characterId=old.context.characterId;
  const hp=old.cabinet.state.hp>0?old.cabinet.state.hp-1:old.cabinet.state.hp+1;
  let committed=false;
  const reader=createDraftReader(readerDb,createAccess(readerDb),userId,clientViewId,()=>{
   if(committed)return;
   inWriteTransaction(writer,()=>{
    const character=JSON.parse(writer.prepare('SELECT data_json FROM characters WHERE id=?').get(characterId).data_json);
    assert.equal(character.hp,old.cabinet.state.hp);
    character.hp=hp;
    assert.equal(writer.prepare('UPDATE characters SET data_json=? WHERE id=?').run(JSON.stringify(character),characterId).changes,1);
    assert.equal(writer.prepare("UPDATE rehearsal_spell_sources SET state='prepared' WHERE character_id=? AND source_key='wizard-book' AND state='book'").run(characterId).changes,1);
    assert.equal(writer.prepare('UPDATE workspace SET revision=revision+1 WHERE id=1').run().changes,1);
   });
   committed=true;
  });
  const held=reader.read();
  assert.equal(committed,true);
  assert.deepEqual(held,old);
  const expected=structuredClone(old);
  expected.revision++;
  expected.cabinet.state.hp=hp;
  expected.draftGraph.spells.find(row=>row.sourceKey==='wizard-book').state='prepared';
  assert.deepEqual(reader.read(),expected);
  assert.equal(expected.draftGraph.spells.find(row=>row.sourceKey==='artillerist').state,'always-prepared');
  assert.equal(reader.permissions().character,false);
  assert.deepEqual(writer.prepare('PRAGMA integrity_check').all().map(row=>Object.values(row)[0]),['ok']);
  assert.deepEqual(writer.prepare('PRAGMA foreign_key_check').all(),[]);
 }finally{
  readerDb.close();
  writer.close();
 }
}

function readDraftPlan(reader,{characterId,expectedRevision,selection}) {
 const view=reader.read();
 if(view.context.characterId!==characterId||view.revision!==expectedRevision){
  throw new AppError(409,'Draft plan context changed');
 }
 const {cabinet,draftGraph}=view;
 if(!draftGraph)return {characterId:view.context.characterId,revision:view.revision,plan:{mode:'manual',reason:'class-levels-unconfirmed'}};
 const levels=new Map(cabinet.spellbook
  .filter(row=>row.entry?.id===row.catalogId&&row.entry.kind==='spell'&&row.entry.ruleset==='5e-2014'&&
   Number.isSafeInteger(row.entry.spell?.level)&&row.entry.spell.level>=0&&row.entry.spell.level<=9&&isReviewedCatalogEntry(row.entry))
  .map(row=>[row.catalogId,row.entry.spell.level]));
 const spellSources=draftGraph.spells.every(row=>levels.has(row.catalogId))?
  draftGraph.spells.map(row=>({...row,spellLevel:levels.get(row.catalogId)})):null;
 const subclasses=new Map((draftGraph.subclasses??[]).map(row=>[row.classKey,row.subclassId]));
 const plan=previewMulticlassAdvancement({
  classes:draftGraph.classes.map(row=>({...row,subclassId:subclasses.get(row.key)??null})),characterLevel:cabinet.characterSheet?.level??null,
  baseAbilityScores:cabinet.characterStats?.abilities,selection,spellSources,
 });
 const notices=draftGraph.classes.filter(row=>subclasses.has(row.key)&&
  Number.isSafeInteger(row.level)&&row.level<classProgression(row.classId,1).subclassLevel)
  .map(row=>({classKey:row.key,code:'subclass-before-class-milestone'}));
 return {characterId:view.context.characterId,revision:view.revision,plan,...(notices.length?{notices}:{})};
}

function checkCoherentAdvancementPlan(path,userId,clientViewId,characterId) {
 const writer=new DatabaseSync(path),readerDb=new DatabaseSync(path);
 try{
  writer.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON');
  readerDb.exec('PRAGMA foreign_keys=ON');
  const access=createAccess(readerDb);
  const everyday=createDraftReader(readerDb,access,userId,clientViewId);
  const incomplete=everyday.read();
  const character={characterId,selection:{kind:'raise',classKey:'origin-wizard'}};
  assert.equal(readDraftPlan(everyday,{...character,expectedRevision:incomplete.revision}).plan.mode,'manual');
  const fixtureSheet={ruleset:'5e-2014',ancestry:'',className:'Synthetic Artificer / Wizard',
   subclass:'',level:10,counters:[]};
  // This is a separate backup of a synthetic fixture. Provide confirmed inputs
  // without changing the incomplete graph proven in the original file above.
  inWriteTransaction(writer,()=>{
   assert.equal(writer.prepare("DELETE FROM rehearsal_classes WHERE character_id=? AND class_key IN ('personal-class','unknown-ranger') AND confirmed=0").run(characterId).changes,2);
   writeCharacterSheet(writer,characterId,fixtureSheet);
   writeCharacterStats(writer,characterId,{...templateStats,abilities:{...templateStats.abilities,int:16}});
   assert.equal(writer.prepare(
    "INSERT OR REPLACE INTO character_spells SELECT ?,id,'known',entry_json FROM catalog_entries WHERE id=?",
   ).run(characterId,shield).changes,1);
   assert.equal(writer.prepare("UPDATE rehearsal_spell_sources SET state='book' WHERE character_id=? AND source_key='wizard-book'").run(characterId).changes,1);
   writer.prepare('UPDATE workspace SET revision=revision+1 WHERE id=1').run();
  });
  const expectedRevision=everyday.read().revision;
  const acceptedBefore=readDraftPlan(everyday,{...character,expectedRevision});
  assert.equal(acceptedBefore.plan.mode,'review');
  assert.deepEqual(acceptedBefore.plan.classLevel,{before:6,after:7});
  assert.deepEqual(acceptedBefore.plan.characterLevel,{before:10,after:11});
  assert.equal(acceptedBefore.plan.featChoice,null);
  assert.equal(acceptedBefore.plan.spellChoices.preparation.before.wizard.ordinaryPrepared,0);
  assert.equal(acceptedBefore.plan.spellChoices.preparation.before.artificer.alwaysPrepared,1);

  let committed=false;
  const racing=createDraftReader(readerDb,access,userId,clientViewId,()=>{
   if(committed)return;
   inWriteTransaction(writer,()=>{
    writeCharacterSheet(writer,characterId,{...fixtureSheet,level:11});
    assert.equal(writer.prepare("UPDATE rehearsal_classes SET class_level=7 WHERE character_id=? AND class_key='origin-wizard' AND class_level=6").run(characterId).changes,1);
    writer.prepare('INSERT INTO rehearsal_events VALUES (?,?,?,?,?,?,?)').run(
     characterId,'synthetic-wizard-step','origin-wizard',6,7,10,11,
    );
    assert.equal(writer.prepare("UPDATE rehearsal_spell_sources SET state='prepared' WHERE character_id=? AND source_key='wizard-book'").run(characterId).changes,1);
    writer.prepare('UPDATE workspace SET revision=revision+1 WHERE id=1').run();
   });
   committed=true;
  });
  assert.deepEqual(readDraftPlan(racing,{...character,expectedRevision}),acceptedBefore);
  assert.equal(committed,true);
  assert.throws(()=>readDraftPlan(racing,{...character,expectedRevision}),{status:409});
  assert.throws(()=>readDraftPlan(racing,{...character,characterId:'synthetic-foreign',expectedRevision:expectedRevision+1}),{status:409});

  const after=readDraftPlan(racing,{...character,expectedRevision:expectedRevision+1});
  assert.deepEqual(after.plan.classLevel,{before:7,after:8});
  assert.deepEqual(after.plan.characterLevel,{before:11,after:12});
  assert.equal(after.plan.featChoice.id,'wizard:8:ability-score-improvement-or-feat');
  assert.equal(after.plan.spellChoices.preparation.before.wizard.ordinaryPrepared,1);
  assert.equal(after.plan.spellChoices.preparation.before.artificer.alwaysPrepared,1);
  assert.equal(racing.permissions().character,false);
  assert.equal(writer.prepare('SELECT revision FROM workspace WHERE id=1').get().revision,after.revision);
  assert.deepEqual(writer.prepare('PRAGMA foreign_key_check').all(),[]);
 }finally{
  readerDb.close();
  writer.close();
 }
}


async function checkHttpPlan(store,db,{userId,clientViewId,characterId,arcane}) {
 const access=createAccess(db);
 let live=true;
 const token=randomUUID().replaceAll('-','').repeat(2);
 const authenticate=value=>live&&value===token?userId:null;
 const publicOrigin='https://multiclass-fixture.invalid';
 const sessions={login(){},logout(){live=false;},authenticate,check:authenticate};
 const rehearsal={
  ...store,
  forUser(id,viewId,options){
   const view=store.forUser(id,viewId,options);
   const scoped=createDraftReader(db,access,id,viewId,undefined,options.guard);
   return {...view,multiclassPlan:selection=>readDraftPlan(scoped,selection)};
  },
 };
 const app=createApp(rehearsal,{classAdvancement:true,publicOrigin,sessions});
 try{
  await new Promise((resolve,reject)=>{
   app.once('error',reject); app.listen(0,'127.0.0.1',resolve);
  });
  const url='http://127.0.0.1:'+app.address().port+'/api/class-advancement/multiclass-plan';
  const query=new URLSearchParams({version:'1',characterId,expectedRevision:String(arcane.revision),
   kind:'raise',classKey:'multiclass-fighter'});
  const request=(params=query,options={})=>fetch(url+'?'+params,{
   method:options.method??'GET',
   headers:{Origin:publicOrigin,'X-Skaz-View':clientViewId,'X-Skaz-Identity':userId,'X-Skaz-Client':'local-v1',
    Cookie:'__Host-skaz-session='+token,...options.headers},
  });
  const mutate=(key,value)=>{const copy=new URLSearchParams(query);copy.set(key,value);return copy;};
  const source=createDraftReader(db,access,userId,clientViewId);
  const initial=source.read();
  const response=await request();
  assert.equal(response.status,200);
  assert.equal(response.headers.get('cache-control'),'no-store');
  const raise={kind:'raise',classKey:'multiclass-fighter'};
  const envelope={...arcane,version:1,selection:raise};
  assert.deepEqual(await response.json(),envelope);
  const browser=createContext({AbortController,AbortSignal,URLSearchParams});
  const transportJs=await readFile(new URL('../client/class-advancement-transport.js',import.meta.url),'utf8');
  runInContext(transportJs,browser);
  const transport=runInContext('SkazClassAdvancementTransport',browser).create({
   scope:{characterId,viewId:clientViewId,identity:userId},isCurrent:()=>true,
   request:(path,opts)=>fetch(new URL(path,url),{...opts,
    headers:{...opts.headers,Origin:publicOrigin,Cookie:'__Host-skaz-session='+token}}),
  });
  assert.deepEqual(await transport.multiclassPlan(arcane.revision,raise),envelope);
  const entering=await transport.multiclassPlan(arcane.revision,{kind:'enter',classId:'monk'});
  assert.equal(entering.plan.classId,'monk');
  assert.equal(entering.plan.classKey,null);
  assert.deepEqual(entering.plan.characterLevel,{before:19,after:20});
  const manualTransport=await transport.multiclassPlan(arcane.revision,{kind:'manual'});
  assert.deepEqual(manualTransport.plan,{mode:'manual',reason:'player-selected-manual'});
  await assert.rejects(transport.multiclassPlan(arcane.revision-1,raise),{status:409});
  assert.equal((await request(mutate('expectedRevision',String(arcane.revision-1)))).status,409);
  assert.equal((await request(mutate('characterId','synthetic-unrelated-hero'))).status,409);
  assert.equal((await request(mutate('version','2'))).status,422);
  assert.equal((await request(mutate('expectedRevision','01'))).status,422);
  assert.equal((await request(query+'&classKey=origin-wizard')).status,422);
  assert.equal((await request(query+'&abilities=unknown')).status,422);
  assert.equal((await request(query,{headers:{Cookie:''}})).status,401);
  assert.equal((await request(query,{headers:{'X-Skaz-Identity':'someone-else'}})).status,401);
  assert.equal((await request(query,{headers:{Origin:'https://unrelated.invalid'}})).status,403);
  const unauthorizedMethod=await request(query,{method:'POST'});
  assert.equal(unauthorizedMethod.status,405);
  assert.equal(unauthorizedMethod.headers.get('allow'),'GET');
  const manual=new URLSearchParams(query);
  manual.set('kind','manual'); manual.delete('classKey');
  const manualReply=await request(manual);
  assert.equal(manualReply.status,200);
  assert.deepEqual((await manualReply.json()).plan,{mode:'manual',reason:'player-selected-manual'});
  assert.deepEqual(source.read(),initial);
  live=false;
  assert.equal((await request()).status,401);
  await assert.rejects(transport.multiclassPlan(arcane.revision,raise),{status:401});
  transport.destroy();
 }finally{
  app.closeAllConnections();
  if(app.listening)await new Promise(resolve=>app.close(resolve));
 }
}


async function checkSubclassOrigins(path,userId,clientViewId,characterId) {
 const db=new DatabaseSync(path);
 let synthetic,reopened;
 try{
  db.exec('PRAGMA foreign_keys=ON');
  const reader=createDraftReader(db,createAccess(db),userId,clientViewId);
  const old=reader.read();
  const qualified={...old.cabinet.characterSheet,level:19,subclass:'Мистический рыцарь / Мистический ловкач'};
  const choose={characterId,selection:{kind:'raise',classKey:'multiclass-fighter'}};
  const readPlan=()=>readDraftPlan(reader,{...choose,expectedRevision:reader.read().revision});
  const advanceRevision=()=>db.prepare('UPDATE workspace SET revision=revision+1 WHERE id=1').run();
  const addClass=db.prepare('INSERT INTO rehearsal_classes VALUES (?,?,?,?,?,?)');
  const addOrigin=db.prepare('INSERT INTO rehearsal_subclasses VALUES (?,?,?,?)');
  const setOrigin=db.prepare('UPDATE rehearsal_subclasses SET subclass_id=? WHERE character_id=? AND class_key=?');
  inWriteTransaction(db,()=>{
   addClass.run(characterId,'multiclass-fighter','fighter',null,5,1);
   addClass.run(characterId,'multiclass-rogue','rogue',null,3,1);
   writeCharacterSheet(db,characterId,qualified);
   advanceRevision();
  });

  // Human-readable text does not confirm either origin in older profiles.
  const unconfirmed=readPlan();
  assert.equal(unconfirmed.plan.mode,'review');
  assert.equal(unconfirmed.plan.spellcasting.before,null);
  assert.equal(unconfirmed.plan.featChoice.id,'fighter:6:'+ASI_CHOICE);
  assert.throws(()=>addOrigin.run(characterId,'legacy-warrior','fighter-champion','confirmed'),/FOREIGN KEY/);

  inWriteTransaction(db,()=>{
   addOrigin.run(characterId,'multiclass-fighter','fighter-champion','confirmed');
   addOrigin.run(characterId,'multiclass-rogue','rogue-thief','confirmed');
   advanceRevision();
  });
  const martial=readPlan();
  assert.equal(martial.plan.spellcasting.before.shared.effectiveCasterLevel,9);
  assert.deepEqual(martial.plan.spellcasting.before.classCircles,{artificer:1,wizard:4});
  inWriteTransaction(db,()=>{
   setOrigin.run('fighter-eldritch-knight',characterId,'multiclass-fighter');
   setOrigin.run('rogue-arcane-trickster',characterId,'multiclass-rogue');
   advanceRevision();
  });
  const arcane=readPlan();
  assert.equal(arcane.plan.spellcasting.before.shared.effectiveCasterLevel,11);
  assert.equal(arcane.plan.spellcasting.after.shared.effectiveCasterLevel,12);
  assert.deepEqual(arcane.plan.spellcasting.before.classCircles,{artificer:1,wizard:4,fighter:1,rogue:1});
  assert.equal(arcane.plan.featChoice.id,martial.plan.featChoice.id);

  const snapshot=reader.read();
  synthetic=openStore(path,options);
  await checkHttpPlan(synthetic,db,{userId,clientViewId,characterId,arcane});
  const source=synthetic.forUser(userId,clientViewId);
  const base=source.exportActive(16);
  const envelope=exportDraftView(snapshot,base,'draft',id=>source.catalog.lookup(new URLSearchParams({id})).entry);
  synthetic.close();synthetic=null;
  assert.equal(envelope.schemaVersion,2);
  assert.throws(()=>exportDraftView(snapshot,base,16),{status:409});
  assert.throws(()=>validateTransfer(envelope),{status:422});
  assert.throws(()=>parseDraftEnvelope({...envelope,schemaVersion:1}),/Invalid class graph shape/);
  const {game,graph}=parseDraftEnvelope(JSON.parse(JSON.stringify(envelope)));
  const withOrigin=row=>({...graph,subclasses:[row,graph.subclasses[1]]});
  const readEnvelope=classGraph=>parseDraftEnvelope({...envelope,classGraph});
  const fighter=graph.subclasses[0];
  assert.throws(()=>readEnvelope(withOrigin({...fighter,subclassId:'rogue-arcane-trickster'})),/Invalid confirmed subclass/);
  assert.throws(()=>readEnvelope(withOrigin({...fighter,classKey:'legacy-warrior'})),/Invalid confirmed subclass/);
  assert.throws(()=>readEnvelope(withOrigin({...fighter,origin:'guessed'})),/Invalid confirmed subclass/);
  assert.throws(()=>readEnvelope({...graph,subclasses:[...graph.subclasses,fighter]}),/Duplicate subclass origin/);
  const early={...graph,classes:graph.classes.map(row=>row.key===fighter.classKey?{...row,level:2}:row)};
  assert.deepEqual(readEnvelope(early).graph.subclasses,graph.subclasses);
  assert.deepEqual(draftGraphDigest(readEnvelope({...graph,subclasses:graph.subclasses.toReversed()}).graph),draftGraphDigest(graph));

  const counts=importRowCounts(db);
  const newView='synthetic-rehearsal-subclass-transfer';
  const mutationId=randomUUID();
  assert.throws(()=>rehearseComposedImport(db,game,withOrigin({...fighter,classKey:'legacy-warrior'}),newView,mutationId),
   /FOREIGN KEY/);
  assert.deepEqual(importRowCounts(db),counts);
  assert.equal(activeSelection(db,newView),undefined);
  const result=rehearseComposedImport(db,game,graph,newView,mutationId);
  assert.notEqual(result.characterId,characterId);
  reopened=new DatabaseSync(path,{readOnly:true});
  assert.deepEqual(normalizeDraftGraph(classGraph(reopened,result.characterId)),graph);
  assert.deepEqual(readCharacterSheet(reopened,result.characterId),qualified);
  assert.deepEqual(normalizeDraftGraph(classGraph(reopened,characterId)),graph);

  reopened.close();reopened=null;
  inWriteTransaction(db,()=>{
   writeCharacterSheet(db,characterId,{...qualified,level:16});
   assert.equal(db.prepare("UPDATE rehearsal_classes SET class_level=2 WHERE character_id=? AND class_key='multiclass-fighter'")
    .run(characterId).changes,1);
   advanceRevision();
  });
  const earlyPlan=readPlan();
  assert.equal(earlyPlan.plan.mode,'review');
  assert.equal(earlyPlan.plan.spellcasting.before,null);
  assert.equal(earlyPlan.plan.spellcasting.after.shared.effectiveCasterLevel,11);
  assert.deepEqual(earlyPlan.notices,[{classKey:'multiclass-fighter',code:'subclass-before-class-milestone'}]);
  assert.deepEqual(reader.read().draftGraph.subclasses,graph.subclasses);
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[]);
 }finally{
  reopened?.close();
  synthetic?.close();
  db.close();
 }
}


function checkKnownSpellSources(path,userId,clientViewId) {
 const db=new DatabaseSync(path),store=openStore(path,options);
 let reopened;
 try {
  db.exec('PRAGMA foreign_keys=ON');
  const access=createAccess(db);
  const scope=createDraftReader(db,access,userId,clientViewId);
  const source=store.forUser(userId,clientViewId);
  const original=scope.read();
  const base=source.exportActive(16);
  const hold='srd51:2014:spell:hold-person',darkness='srd51:2014:spell:darkness';
  const characterSheet={...base.characterSheet,className:'Волшебник 3 / Колдун 3',subclass:'',level:6,counters:[]};
  const nativeGame={...base,characterSheet,advancement:null,spellbook:[{catalogId:hold,status:'known'},{catalogId:darkness,status:'known'}]};
  const classes=[{key:'origin-wizard',classId:'wizard',manualName:null,level:3,confirmed:1},
   {key:'origin-warlock',classId:'warlock',manualName:null,level:3,confirmed:1}];
  const spells=[{catalogId:hold,sourceKey:'warlock-known',classKey:'origin-warlock',state:'known'},
   {catalogId:hold,sourceKey:'wizard-prepared',classKey:'origin-wizard',state:'prepared'},
   {catalogId:hold,sourceKey:'wizard-book',classKey:'origin-wizard',state:'book'},
   {catalogId:darkness,sourceKey:'warlock-known',classKey:'origin-warlock',state:'known'}];
  const graph={classes,firstClassKey:null,events:[],feats:[],spells};
  const knownEntries=[
   {id:'shared-restore',name:'Обычные 2',current:1,max:2},
   {id:'pact-restore',name:'Договор 2',current:0,max:2},
   {id:'manual-restore',name:'Ручной',current:3,max:2},
  ];
  const boundGraph={...graph,slotBindings:[
   {pool:'shared',circle:2,counterId:'shared-restore'},
   {pool:'pact',circle:2,counterId:'pact-restore'},
  ]};
  const view={...original,draftGraph:graph};
  const lookup=id=>source.catalog.lookup(new URLSearchParams({id})).entry;
  const envelope=exportDraftView(view,nativeGame,'draft',lookup);
  assert.equal(envelope.schemaVersion,3);
  assert.throws(()=>parseDraftEnvelope({...envelope,schemaVersion:1}),/require draft v3/);
  assert.throws(()=>parseDraftEnvelope({...envelope,schemaVersion:2,classGraph:{...graph,subclasses:[]}}),/require draft v3/);
  const parsed=parseDraftEnvelope(JSON.parse(JSON.stringify(envelope)));
  assert.deepEqual(parsed.graph,normalizeDraftGraph(graph));
  assert.deepEqual(parsed.game.spellbook,nativeGame.spellbook.toSorted((left,right)=>compareKey(left.catalogId,right.catalogId)));
  assert.throws(()=>validateTransfer(envelope),{status:422});

  const mutationId=randomUUID(), newView='synthetic-rehearsal-known-transfer';
  const foreign={...graph,spells:spells.map(spell=>spell.state==='known'?{...spell,classKey:'multiclass-fighter'}:spell)};
  const counts=importRowCounts(db);
  assert.throws(()=>parseDraftEnvelope({...envelope,classGraph:foreign}),/Invalid spell source/);
  assert.throws(()=>rehearseComposedImport(db,parsed.game,foreign,newView,mutationId),/FOREIGN KEY/);
  assert.deepEqual(importRowCounts(db),counts);
  assert.equal(activeSelection(db,newView),undefined);

  const ids=rehearseComposedImport(db,parsed.game,parsed.graph,newView,mutationId);
  assert.notEqual(ids.characterId,original.context.characterId);
  const restoredOwner='synthetic-known-restored-owner';
  access.apply({action:'bootstrap-owner',userId:restoredOwner,displayName:'Synthetic restored owner',
   campaignId:ids.campaignId,characterId:ids.characterId});
  reopened=new DatabaseSync(path);
  const restored=createDraftReader(reopened,createAccess(reopened),restoredOwner,clientViewId).read();
  assert.equal(restored.context.characterId,ids.characterId);
  assert.deepEqual(normalizeDraftGraph(restored.draftGraph),parsed.graph);
  assert.equal(restored.cabinet.spellbook.length,2);
  assert.ok(restored.cabinet.spellbook.every(row=>row.status==='known'));
  const forecast=(sourceKey,catalogId=hold)=>previewClassSpellCastCosts({
   classes:restored.draftGraph.classes,characterLevel:restored.cabinet.characterSheet.level,
   sources:restored.draftGraph.spells.map(row=>({...row,key:row.sourceKey,confirmed:1})),
   spellEntry:restored.cabinet.spellbook.find(row=>row.catalogId===catalogId).entry,sourceKey,
  });
  const fromWarlock=forecast('warlock-known'),fromWizard=forecast('wizard-prepared');
  assert.equal(fromWarlock.classKey,'origin-warlock');
  assert.equal(fromWizard.classKey,'origin-wizard');
  for(const plan of [fromWarlock,fromWizard,forecast('warlock-known',darkness)]) {
   assert.equal(plan.mode,'slots');
   assert.deepEqual(plan.options.map(({pool,circle})=>[pool,circle]),[['shared',2],['pact',2]]);
  }
  assert.equal(forecast('wizard-book').mode,'manual');
  const v4=exportDraftView({...view,draftGraph:boundGraph},{...nativeGame,
   characterSheet:{...characterSheet,counters:knownEntries}},'draft',lookup);
  assert.equal(v4.schemaVersion,4);
  assert.throws(()=>parseDraftEnvelope({...v4,schemaVersion:3}),/Invalid class graph shape/);
  const binding=(slotBindings)=>parseDraftEnvelope({...v4,classGraph:{...boundGraph,slotBindings}});
  assert.throws(()=>binding([{...boundGraph.slotBindings[0],counterId:'missing-counter'}]),/Invalid slot binding/);
  assert.throws(()=>binding([boundGraph.slotBindings[0],{...boundGraph.slotBindings[1],counterId:'shared-restore'}]),/Duplicate slot counter/);
  assert.throws(()=>binding([boundGraph.slotBindings[0],{...boundGraph.slotBindings[0],counterId:'pact-restore'}]),/Duplicate slot binding/);
  const bound=parseDraftEnvelope(JSON.parse(JSON.stringify(v4)));
  const late={...bound.graph,slotBindings:[{...bound.graph.slotBindings[0],counterId:'missing-counter'}]};
  const nextView='synthetic-rehearsal-bound-transfer',nextMutation=randomUUID();
  const preBinding=importRowCounts(db);
  assert.throws(()=>rehearseComposedImport(db,bound.game,late,nextView,nextMutation),/Invalid slot binding/);
  assert.deepEqual(importRowCounts(db),preBinding);
  assert.equal(activeSelection(db,nextView),undefined);
  const boundIds=rehearseComposedImport(db,bound.game,bound.graph,nextView,nextMutation);
  assert.deepEqual(classGraph(reopened,boundIds.characterId).slotBindings,bound.graph.slotBindings);
  const restoredSheet=readCharacterSheet(reopened,boundIds.characterId);
  assert.deepEqual(restoredSheet.counters,knownEntries);
  const recovery=previewMulticlassSlotRecovery({classes,counters:restoredSheet.counters,
   confirmedBindings:classGraph(reopened,boundIds.characterId).slotBindings,rest:'short-rest'});
  assert.deepEqual(recovery.changes,[{pool:'pact',circle:2,counterId:'pact-restore',before:0,after:2}]);
  assert.deepEqual(scope.read().draftGraph,original.draftGraph);
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[]);
 } finally {
  reopened?.close();
  store.close();
  db.close();
 }
}

function cabinetFields({state,characterStats,characterSheet,spellbook,inventory}) {
 return {state,characterStats,characterSheet,spellbook,inventory};
}

function writeClassGraph(db,characterId,graph) {
 validateSlotBindings(graph.slotBindings??[],readCharacterSheet(db,characterId));
 const slots=db.prepare('INSERT INTO rehearsal_slot_bindings VALUES (?,?,?,?)');
 for(const {pool,circle,counterId} of graph.slotBindings??[])slots.run(characterId,pool,circle,counterId);
 const classes=db.prepare('INSERT INTO rehearsal_classes VALUES (?,?,?,?,?,?)');
 const events=db.prepare('INSERT INTO rehearsal_events VALUES (?,?,?,?,?,?,?)');
 const feats=db.prepare('INSERT INTO rehearsal_feats VALUES (?,?,?)');
 const spells=db.prepare('INSERT INTO rehearsal_spell_sources VALUES (?,?,?,?,?)');
 for(const row of graph.classes){
  classes.run(characterId,row.key,row.classId,row.manualName,row.level,row.confirmed);
 }
 const subclasses=db.prepare('INSERT INTO rehearsal_subclasses VALUES (?,?,?,?)');
 for(const row of graph.subclasses??[])subclasses.run(characterId,row.classKey,row.subclassId,row.origin);
 db.prepare('INSERT INTO rehearsal_origin VALUES (?,?)').run(characterId,graph.firstClassKey);
 for(const row of graph.events){
  events.run(characterId,row.key,row.classKey,row.classBefore,row.classAfter,row.heroBefore,row.heroAfter);
 }
 for(const row of graph.feats)feats.run(characterId,row.eventKey,JSON.stringify(row.origin));
 for(const row of graph.spells)spells.run(characterId,row.catalogId,row.sourceKey,row.classKey,row.state);
}

function hasExactFields(value,fields) {
 return value&&typeof value==='object'&&!Array.isArray(value)
   &&Object.keys(value).length===fields.length&&fields.every(key=>Object.hasOwn(value,key));
}

const isText=value=>typeof value==='string'&&value.trim().length>0;
const isLevel=(value,minimum)=>Number.isSafeInteger(value)&&value>=minimum;

function uniqueKeys(rows,keyFor,label) {
 const keys=new Set(rows.map(keyFor));
 if(keys.size!==rows.length)throw new Error('Duplicate '+label+' in class graph');
 return keys;
}

function validateDraftGraph(graph) {
 const {classes,firstClassKey,events,feats,spells,subclasses=[]}=graph;
 for(const row of classes){
  const canonical=isText(row.classId)&&recognizedSheetClass(row.classId)?.slug===row.classId;
  const titled=row.classId===null&&isText(row.manualName);
  if(!isText(row.key)||!(canonical&&row.manualName===null||titled)
    ||!(row.level===null||isLevel(row.level,1))||![0,1].includes(row.confirmed))throw new Error('Invalid class row');
 }
 const classKeys=uniqueKeys(classes,row=>row.key,'class key');
 uniqueKeys(classes.filter(row=>row.confirmed===1&&row.classId!==null),row=>row.classId,'confirmed class');
 for(const {classKey,subclassId,origin} of subclasses){
  const row=classes.find(candidate=>candidate.key===classKey);
  if(origin!=='confirmed'||!isText(subclassId)||row?.confirmed!==1||
    !['fighter','rogue'].includes(row.classId)||
    !classSpellcastingFacts({...row,subclassId,level:classProgression(row.classId,1).subclassLevel}))throw new Error('Invalid confirmed subclass origin');
 }
 uniqueKeys(subclasses,row=>row.classKey,'subclass origin class key');
 if(firstClassKey!==null&&!classKeys.has(firstClassKey))throw new Error('Unknown first class key');
 for(const row of events){
  if(!isText(row.key)||!classKeys.has(row.classKey))throw new Error('Invalid class event key');
  if(!isLevel(row.classBefore,0)||!isLevel(row.classAfter,1)||row.classAfter!==row.classBefore+1
    ||!isLevel(row.heroBefore,1)||!isLevel(row.heroAfter,2)||row.heroAfter!==row.heroBefore+1)throw new Error('Invalid class event transition');
 }
 const eventKeys=uniqueKeys(events,row=>row.key,'event key');
 uniqueKeys(events,row=>row.heroAfter,'hero level transition');
 uniqueKeys(events,row=>JSON.stringify([row.classKey,row.classAfter]),'class level transition');
 for(const row of feats){
  if(!eventKeys.has(row.eventKey))throw new Error('Invalid feat event reference');
  validateFeatOrigin(row.origin);
 }
 uniqueKeys(feats,row=>row.eventKey,'feat event');
 for(const row of spells){
  if(!isText(row.catalogId)||!isText(row.sourceKey)||!classKeys.has(row.classKey)
    ||!['known','prepared','always-prepared','book'].includes(row.state))throw new Error('Invalid spell source');
 }
 uniqueKeys(spells,row=>JSON.stringify([row.catalogId,row.sourceKey]),'spell source');
 return graph;
}

function validateSlotBindings(rows,sheet) {
 const counters=new Set(sheet?.counters.map(counter=>counter.id)??[]);
 for(const {pool,circle,counterId} of rows){
  if(!['shared','pact'].includes(pool)||!isLevel(circle,1)||circle>(pool==='pact'?5:9)||!counters.has(counterId))
   throw new Error('Invalid slot binding for imported character');
 }
 uniqueKeys(rows,row=>row.pool+':'+row.circle,'slot binding');
 uniqueKeys(rows,row=>row.counterId,'slot counter');
}

function copyCatalogReferences(game, rootIds, lookup) {
 const entries=new Map(game.catalog.entries.map(entry=>[entry.id,entry]));
 const pending=new Set(rootIds);
 for(const id of pending){
  if(entries.has(id))continue;
  const entry=lookup(id);
  entries.set(id,entry);
  for(const link of entry.links)pending.add(link);
 }
 return {...game,catalog:{...game.catalog,entries:[...entries.values()]}};
}

function validateDraftCatalog(graph, entries) {
 const byId=new Map(entries.map(entry=>[entry.id,entry]));
 for(const {origin:{catalogId}} of graph.feats){
  if(catalogId===undefined)continue;
  const entry=byId.get(catalogId);
  if(entry?.mechanic?.category!=='feat'||!isReviewedCatalogEntry(entry))throw new Error('Missing or changed reviewed feat card');
 }
 for(const {catalogId} of graph.spells){
  if(byId.get(catalogId)?.kind!=='spell')throw new Error('Missing or invalid spell source card');
 }
}

const rowFields={
 classes:['key','classId','manualName','level','confirmed'],
 events:['key','classKey','classBefore','classAfter','heroBefore','heroAfter'],
 feats:['eventKey','origin'],
 spells:['catalogId','sourceKey','classKey','state'],
};
const subclassFields=['classKey','subclassId','origin'];
const slotBindingFields=['pool','circle','counterId'];
const compareKey=(left,right)=>left<right?-1:left>right?1:0;

function normalizeDraftGraph(graph) {
 const ordered=(kind,compare)=>graph[kind]
   .map(row=>Object.fromEntries(rowFields[kind].map(field=>[field,row[field]]))).sort(compare);
 const byKey=(left,right)=>compareKey(left.key,right.key);
 return {
  classes:ordered('classes',byKey),
  ...(graph.subclasses?.length?{subclasses:graph.subclasses.map(({classKey,subclassId,origin})=>({classKey,subclassId,origin}))
   .sort((left,right)=>compareKey(left.classKey,right.classKey))}:{}),
  firstClassKey:graph.firstClassKey,
  events:ordered('events',byKey),
  feats:ordered('feats',(left,right)=>compareKey(left.eventKey,right.eventKey)).map(({eventKey,origin})=>({
   eventKey,
   origin:origin.catalogId===undefined
    ? {name:origin.name,agreedWithGm:origin.agreedWithGm}
    : {catalogId:origin.catalogId,agreedWithGm:origin.agreedWithGm},
  })),
  spells:ordered('spells',(left,right)=>compareKey(left.catalogId,right.catalogId)||compareKey(left.sourceKey,right.sourceKey)),
  ...(graph.slotBindings?.length?{slotBindings:graph.slotBindings.map(({pool,circle,counterId})=>({pool,circle,counterId}))
   .sort((left,right)=>compareKey(left.pool,right.pool)||left.circle-right.circle)}:{}),
 };
}

const draftGraphDigest=graph=>createHash('sha256').update(JSON.stringify(graph)).digest('hex');

function draftLegacyClassGraph(file,{confirmed,classId,classKey},restored) {
 if(confirmed!==true)return null;
 const {advancement,characterSheet}=validateTransfer(file);
 if(file.source.context.characterId!==restored.context.characterId
  ||file.source.revision!==restored.revision
  ||!isDeepStrictEqual(advancement,restored.advancement)
  ||!isDeepStrictEqual(characterSheet,restored.characterSheet))throw new Error('Legacy history differs from the restored character');
 if(!advancement)return null;
 if(advancement.classId!==classId||recognizedSheetClass(characterSheet?.className)?.slug!==classId
  ||characterSheet.level!==advancement.level)throw new Error('Confirmed class does not match the legacy history');
 const events=[],feats=[];
 for(const {level,feat}of advancement.events){
  const key='legacy-level-'+level;
  events.push({key,classKey,classBefore:level-1,classAfter:level,heroBefore:level-1,heroAfter:level});
  if(feat)feats.push({eventKey:key,origin:structuredClone(feat)});
 }
 const graph={
  classes:[{key:classKey,classId,manualName:null,level:advancement.level,confirmed:1}],
  firstClassKey:null,events,feats,spells:[],
 };
 validateDraftGraph(graph);
 return graph;
}

const classTables=new Set(classList().map(({slug})=>slug));

// Only probes the class-table choice. Other multiclass calculations are out of scope.
function draftClassFeatChoice(graph,{classKey,characterLevel,constitution}) {
 const selected=graph.classes.find(row=>row.key===classKey);
 if(!selected)throw new Error('Unknown selected class key');
 const known=graph.classes.every(row=>row.confirmed===1&&row.classId!==null&&Number.isSafeInteger(row.level));
 const total=graph.classes.reduce((sum,row)=>sum+(row.level??0),0);
 if(!known||total!==characterLevel||characterLevel>=20||!classTables.has(selected.classId))return {mode:'manual'};
 const classLevel=selected.level+1;
 const {choices}=previewClassLevel({classId:selected.classId,fromLevel:selected.level,toLevel:classLevel,constitution});
 return {
  mode:'class-table',classLevel,characterLevel:characterLevel+1,
  featChoiceId:choices.find(choice=>choice.kind===ASI_CHOICE)?.id??null,
 };
}

// Combine only trusted reader output, never a request-supplied snapshot.
function exportDraftView(view,game,version,lookup) {
 if(!isDeepStrictEqual(game.source.context,view.context)||game.source.revision!==view.revision)
  throw new AppError(409,'Game and class graph came from different views or revisions');
 if(version===16){
  if(view.draftGraph)throw new AppError(409,'Use the export with structured class history');
  return game;
 }
 if(version!=='draft')throw new AppError(422,'Unknown multiclass rehearsal export');
 if(!view.draftGraph)throw new AppError(409,'No structured class history to export');
 const roots=[
  ...view.draftGraph.feats.map(row=>row.origin.catalogId).filter(Boolean),
  ...view.draftGraph.spells.map(row=>row.catalogId),
 ];
 const file={
  app:'skaz-multiclass-transfer-draft',
  schemaVersion:view.draftGraph.slotBindings?.length?4:
   view.draftGraph.spells.some(row=>row.state==='known')?3:view.draftGraph.subclasses?.length?2:1,
  game:copyCatalogReferences(game,roots,lookup),
  classGraph:view.draftGraph,
 };
 return {...file,classGraph:parseDraftEnvelope(file).graph};
}

// A proposed envelope for this rehearsal, outside the application import.
function parseDraftEnvelope(file) {
 if(!hasExactFields(file,['app','schemaVersion','game','classGraph'])
   ||file.app!=='skaz-multiclass-transfer-draft'
   ||![1,2,3,4].includes(file.schemaVersion)||file.game?.schemaVersion!==16)throw new Error('Unsupported multiclass transfer draft');
 const {classGraph}=file;
 const includesSubclasses=file.schemaVersion===2||file.schemaVersion>=3&&Object.hasOwn(classGraph??{},'subclasses');
 const fieldsByKind={...rowFields,...(includesSubclasses?{subclasses:subclassFields}:{}),
  ...(file.schemaVersion===4?{slotBindings:slotBindingFields}:{})};
 if(!hasExactFields(classGraph,['firstClassKey',...Object.keys(fieldsByKind)])
   ||!(classGraph.firstClassKey===null||typeof classGraph.firstClassKey==='string')
   ||Object.entries(fieldsByKind).some(([key,fields])=>
      !Array.isArray(classGraph[key])||classGraph[key].some(row=>!hasExactFields(row,fields))))
   throw new Error('Invalid class graph shape');
 const game=validateTransfer(file.game);
 const graph=validateDraftGraph(classGraph);
 if(file.schemaVersion<3&&graph.spells.some(row=>row.state==='known'))
  throw new Error('Known spell sources require draft v3');
 if(file.schemaVersion===4&&!graph.slotBindings.length)throw new Error('No slot bindings in draft v4');
 validateSlotBindings(graph.slotBindings??[],game.characterSheet);
 validateDraftCatalog(graph,game.entries);
 return {game,graph:normalizeDraftGraph(graph)};
}

// The graph is a rehearsal input, not a new game file version. This uses the
// same write primitive as the live import, with an explicit caller-owned transaction.
function rehearseComposedImport(db,payload,graph,viewId,mutationId) {
 return inWriteTransaction(db,()=>{
  ensureView(db,viewId);
  const before=readEntities(db,viewId);
  const beforeState=joinState({campaign:before.campaign.data,character:before.character.data,session:before.session.data});
  importTransfer(db,payload,mutationId,viewId);
  const ids=contextIds(readEntities(db,viewId));
  // Inventory audit has a deferred FK to changes. Supply a fixture receipt in
  // the same transaction; production still owns authorization and idempotence.
  const {revision}=db.prepare('SELECT revision FROM workspace WHERE id=1').get();
  const now=new Date().toISOString();
  db.prepare('INSERT INTO changes VALUES (?,?,?,?,?,?,?)').run(mutationId,revision+1,
    createHash('sha256').update(mutationId).digest('hex'),'Synthetic composed import',
    JSON.stringify(beforeState),JSON.stringify(payload.state),now);
  db.prepare('INSERT INTO context_changes VALUES (?,?,?,?)').run(mutationId,'import-active',
    JSON.stringify(contextIds(before)),JSON.stringify(ids));
  db.prepare('UPDATE workspace SET revision=?,updated_at=? WHERE id=1').run(revision+1,now);
  writeClassGraph(db,ids.characterId,graph);
  return ids;
 });
}

function importRowCounts(db) {
 const tables=[
  'campaigns','characters','sessions','browser_contexts','session_details',
  'character_sheets','character_stats','inventory','inventory_changes','changes','context_changes',
  'rehearsal_classes','rehearsal_subclasses','rehearsal_origin','rehearsal_events','rehearsal_feats','rehearsal_spell_sources','rehearsal_slot_bindings',
 ];
 return Object.fromEntries(tables.map(table=>[table,db.prepare('SELECT count(*) n FROM '+table).get().n]));
}

const hash=async path=>createHash('sha256').update(await readFile(path)).digest('hex');
let store,db,reopened;
try{
 store=openStore(original,options);
 store.catalog.installBundled({version:store.catalog.previewBundled().version});
 store.catalog.importEntries(feats,{apply:true,withBundledLinks:true});
 store.saveCharacterStats({...game(store),stats:{...templateStats,abilities:{...templateStats.abilities,str:10}}});
 store.saveCharacterSheet({...game(store),sheet:{ruleset:'5e-2014',ancestry:'',className:'fighter',subclass:'',level:5,counters:[]}});
 const formerManualOrigin={name:'Страж мостов',agreedWithGm:true};
 for(const [fromLevel,origin]of [[5,{catalogId:feat}],[6,null],[7,formerManualOrigin]]){
  const plan=previewClassLevel({classId:'fighter',fromLevel,toLevel:fromLevel+1,
   constitution:store.read().characterStats.abilities.con});
  store.advanceCharacter({...game(store),classId:'fighter',fromLevel,hpMethod:'fixed',hpRoll:null,
   choices:origin?{['fighter:'+(fromLevel+1)+':'+ASI_CHOICE]:{feat:origin}}:{},
   reviewedFeatures:plan.requiresFeatureReview});
 }
 const sourceContext=store.read().context;
 const foe=randomUUID();
 store.createCharacter({...game(store),campaignId:sourceContext.campaignId,characterId:foe,template:'bard5-demo',
   profile:{name:'Synthetic multiclass fixture',tagline:''}});
 const secondContext=store.read().context;
 const secondViewId='synthetic-multiclass-rehearsal';
 const secondView=store.forView(secondViewId);
 secondView.selectContext({mutationId:randomUUID(),expectedRevision:secondView.read().revision,context:secondContext});
 const carriedItem='srd51:2014:item:potion-of-healing';
 secondView.addInventory({...game(secondView),catalogId:carriedItem,quantity:3});
 store.selectContext({mutationId:randomUUID(),expectedRevision:store.read().revision,context:sourceContext});
 const before=store.read();
 const inventory=store.history();
 const exported=store.exportActive(16);
 const secondExported=secondView.exportActive(16);
 assert.equal(secondExported.source.context.characterId,foe);
 assert.ok(secondExported.inventory.some(row=>row.catalogId===carriedItem&&row.quantity===3));
 assert.equal(before.classFeats[0].catalogId,feat);
 store.close();store=null;
 const signature=await hash(original);
 await privateDatabaseBackup(original,copy);
 reopened=openStore(copy,options);
 const restoredLegacy=reopened.read();
 const restoredWithoutLedger=reopened.forView(secondViewId).read();
 assert.deepEqual(restoredLegacy,before);
 reopened.close();reopened=null;
 db=new DatabaseSync(copy);
 db.exec(`
   CREATE TABLE rehearsal_classes (
     character_id TEXT NOT NULL REFERENCES characters(id), class_key TEXT NOT NULL,
     class_id TEXT, manual_name TEXT, class_level INTEGER CHECK(class_level IS NULL OR class_level>0),
     confirmed INTEGER NOT NULL CHECK(confirmed IN (0,1)),
     PRIMARY KEY(character_id,class_key),
     CHECK((class_id IS NULL) != (manual_name IS NULL))
   ) STRICT;
   CREATE UNIQUE INDEX rehearsal_one_confirmed_class ON rehearsal_classes(character_id,class_id)
     WHERE confirmed=1 AND class_id IS NOT NULL;
   CREATE TABLE rehearsal_subclasses (
     character_id TEXT NOT NULL, class_key TEXT NOT NULL, subclass_id TEXT NOT NULL,
     origin TEXT NOT NULL CHECK(origin='confirmed'),
     PRIMARY KEY(character_id,class_key),
     FOREIGN KEY(character_id,class_key) REFERENCES rehearsal_classes(character_id,class_key)
   ) STRICT;
   CREATE TABLE rehearsal_origin (
     character_id TEXT PRIMARY KEY NOT NULL REFERENCES characters(id), first_class_key TEXT,
     FOREIGN KEY(character_id,first_class_key) REFERENCES rehearsal_classes(character_id,class_key)
   ) STRICT;
   CREATE TABLE rehearsal_events (
     character_id TEXT NOT NULL, event_key TEXT NOT NULL, class_key TEXT NOT NULL,
     class_before INTEGER NOT NULL, class_after INTEGER NOT NULL,
     hero_before INTEGER NOT NULL, hero_after INTEGER NOT NULL,
     PRIMARY KEY(character_id,event_key),
     UNIQUE(character_id,hero_after),
     UNIQUE(character_id,class_key,class_after),
     FOREIGN KEY(character_id,class_key) REFERENCES rehearsal_classes(character_id,class_key),
     CHECK(class_before>=0 AND class_after=class_before+1),
     CHECK(hero_before>=1 AND hero_after=hero_before+1)
   ) STRICT;
   CREATE TABLE rehearsal_feats (
     character_id TEXT NOT NULL, event_key TEXT NOT NULL, origin_json TEXT NOT NULL CHECK(json_valid(origin_json)),
     PRIMARY KEY(character_id,event_key),
     FOREIGN KEY(character_id,event_key) REFERENCES rehearsal_events(character_id,event_key)
   ) STRICT;
   CREATE TABLE rehearsal_slot_bindings (
     character_id TEXT NOT NULL REFERENCES characters(id), pool TEXT NOT NULL CHECK(pool IN ('shared','pact')),
     circle INTEGER NOT NULL CHECK(circle>=1 AND circle<=CASE WHEN pool='pact' THEN 5 ELSE 9 END),
     counter_id TEXT NOT NULL,
     PRIMARY KEY(character_id,pool,circle), UNIQUE(character_id,counter_id)
   ) STRICT;
   CREATE TABLE rehearsal_spell_sources (
     character_id TEXT NOT NULL, catalog_id TEXT NOT NULL, source_key TEXT NOT NULL,
     class_key TEXT NOT NULL, state TEXT NOT NULL CHECK(state IN ('known','prepared','always-prepared','book')),
     PRIMARY KEY(character_id,catalog_id,source_key),
     FOREIGN KEY(character_id,class_key) REFERENCES rehearsal_classes(character_id,class_key)
   ) STRICT;
 `);
 const a=sourceContext.characterId,b=foe;
 const add=db.prepare('INSERT INTO rehearsal_classes VALUES (?,?,?,?,?,?)');
 const classChoice={classId:'fighter',classKey:'legacy-warrior'};
 const emptyLegacyGraph=classGraph(db,a);
 const access=createAccess(db);
 const campaignId=sourceContext.campaignId;
 const ownerId='synthetic-rehearsal-owner',playerId='synthetic-rehearsal-player';
 const clientViewId='same-rehearsal-window';
 access.apply({action:'bootstrap-owner',userId:ownerId,displayName:'Synthetic owner',campaignId,characterId:a});
 access.apply({action:'create-user',userId:playerId,displayName:'Synthetic player'});
 access.apply({action:'set-member',userId:playerId,campaignId,role:'player'});
 access.apply({action:'grant-character',userId:playerId,campaignId,characterId:b});
 const ownerReader=createDraftReader(db,access,ownerId,clientViewId);
 const playerReader=createDraftReader(db,access,playerId,clientViewId);
 assert.equal(ownerReader.permissions().character,false);
 assert.equal(playerReader.permissions().character,false);
 reopened=openStore(copy,options);
 const ownerCabinet=cabinetFields(reopened.forUser(ownerId,clientViewId).readWithInventory());
 const playerCabinet=cabinetFields(reopened.forUser(playerId,clientViewId).readWithInventory());
 reopened.close();reopened=null;
 const legacyRead={context:sourceContext,revision:before.revision,cabinet:ownerCabinet,draftGraph:null,legacyFeats:before.classFeats};
 const plainPlayerRead={context:secondContext,revision:before.revision,cabinet:playerCabinet,draftGraph:null,legacyFeats:[]};
 assert.deepEqual(ownerReader.read(),legacyRead);
 assert.deepEqual(playerReader.read(),plainPlayerRead);
 assert.equal(exportDraftView(ownerReader.read(),exported,16),exported);
 assert.throws(()=>exportDraftView(ownerReader.read(),exported,'draft'),{status:409});
 assert.throws(()=>exportDraftView(ownerReader.read(),exported,17),{status:422});
 assert.throws(()=>exportDraftView(playerReader.read(),exported,16),{status:409});
 assert.throws(()=>createDraftReader(db,access,'unknown-reader',clientViewId),{status:404});
 const confirmClass={...classChoice,confirmed:true};
 assert.equal(draftLegacyClassGraph(exported,{...classChoice,confirmed:false},restoredLegacy),null);
 assert.equal(draftLegacyClassGraph(secondExported,confirmClass,restoredWithoutLedger),null);
 assert.throws(()=>draftLegacyClassGraph(exported,{...confirmClass,classId:'rogue'},restoredLegacy),
  /does not match the legacy history/);
 const wrongStep=structuredClone(exported);
 wrongStep.advancement.events.find(event=>event.level===7).feat=catalogOrigin;
 assert.throws(()=>draftLegacyClassGraph(wrongStep,confirmClass,restoredLegacy),{status:422});
 const changedOrigin=structuredClone(exported);
 changedOrigin.advancement.events.find(event=>event.level===6).feat.catalogId='legacy:2014:mechanic:feat-alert';
 assert.doesNotThrow(()=>validateTransfer(changedOrigin));
 assert.throws(()=>draftLegacyClassGraph(changedOrigin,confirmClass,restoredLegacy),/differs from the restored character/);
 const wrongRevision=structuredClone(exported);
 wrongRevision.source.revision++;
 assert.throws(()=>draftLegacyClassGraph(wrongRevision,confirmClass,restoredLegacy),/differs from the restored character/);
 assert.throws(()=>draftLegacyClassGraph(secondExported,confirmClass,restoredLegacy),/differs from the restored character/);
 assert.throws(()=>draftLegacyClassGraph(exported,{...confirmClass,classKey:''},restoredLegacy),/Invalid class row/);
 assert.deepEqual(classGraph(db,a),emptyLegacyGraph);
 const originalLegacyExport=structuredClone(exported);
 const existingGraph=draftLegacyClassGraph(exported,confirmClass,restoredLegacy);
 assert.equal(existingGraph.firstClassKey,null);
 assert.deepEqual(existingGraph.spells,[]);
 assert.deepEqual(existingGraph.classes,[{key:'legacy-warrior',classId:'fighter',manualName:null,level:8,confirmed:1}]);
 assert.deepEqual(existingGraph.events.map(event=>[event.classBefore,event.classAfter,event.heroBefore,event.heroAfter]),
  [[5,6,5,6],[6,7,6,7],[7,8,7,8]]);
 assert.deepEqual(existingGraph.feats,[
  {eventKey:'legacy-level-6',origin:catalogOrigin},
  {eventKey:'legacy-level-8',origin:formerManualOrigin},
 ]);
 assert.deepEqual(exported,originalLegacyExport);
 inWriteTransaction(db,()=>writeClassGraph(db,a,existingGraph));
 assert.throws(()=>inWriteTransaction(db,()=>writeClassGraph(db,a,existingGraph)),/UNIQUE/);
 assert.deepEqual(classGraph(db,a),existingGraph);
 add.run(b,'origin-wizard','wizard',null,6,1);
 add.run(b,'origin-artificer','artificer',null,3,1);
 add.run(b,'unknown-ranger','ranger',null,null,0);
 add.run(b,'personal-class',null,'Ручной класс',null,0);
 assert.equal(db.prepare('SELECT class_level FROM rehearsal_classes WHERE class_key=?').get('unknown-ranger').class_level,null);
 assert.throws(()=>add.run(b,'invalid-zero','rogue',null,0,1),/CHECK/);
 assert.throws(()=>add.run(b,'another-wizard','wizard',null,2,1),/UNIQUE/);
 const first=db.prepare('INSERT INTO rehearsal_origin VALUES (?,?)');
 assert.throws(()=>db.prepare('UPDATE rehearsal_origin SET first_class_key=? WHERE character_id=?').run('origin-wizard',a),/FOREIGN KEY/);
 first.run(b,'origin-wizard');
 const event=db.prepare('INSERT INTO rehearsal_events VALUES (?,?,?,?,?,?,?)');
 const take=db.prepare('INSERT INTO rehearsal_feats VALUES (?,?,?)');
 const link=db.prepare('INSERT INTO rehearsal_spell_sources VALUES (?,?,?,?,?)');
 assert.throws(()=>event.run(a,'cross-hero','origin-wizard',6,7,9,10),/FOREIGN KEY/);
 link.run(b,shield,'wizard-book','origin-wizard','prepared');
 link.run(b,shield,'artillerist','origin-artificer','always-prepared');
 const stop=db.prepare('UPDATE rehearsal_spell_sources SET state=? WHERE character_id=? AND catalog_id=? AND source_key=?');
 stop.run('book',b,shield,'wizard-book');
 assert.equal(db.prepare('SELECT count(*) n FROM rehearsal_spell_sources WHERE state=?').get('always-prepared').n,1);
 db.exec('BEGIN');
 try{
  db.prepare('UPDATE rehearsal_classes SET class_level=4 WHERE character_id=? AND class_key=?').run(b,'origin-artificer');
  event.run(b,'class-step-4','origin-artificer',3,4,9,10);
  take.run(b,'class-step-4',JSON.stringify(catalogOrigin));
  assert.throws(()=>link.run(b,shield,'forged','legacy-warrior','prepared'),/FOREIGN KEY/);
 }finally{db.exec('ROLLBACK');}
 assert.equal(db.prepare('SELECT class_level FROM rehearsal_classes WHERE class_key=?').get('origin-artificer').class_level,3);
 assert.equal(db.prepare('SELECT count(*) n FROM rehearsal_events WHERE character_id=?').get(b).n,0);
 assert.equal(db.prepare('SELECT count(*) n FROM rehearsal_feats WHERE character_id=?').get(b).n,0);
 assert.deepEqual(classGraph(db,a),existingGraph);
 db.exec('BEGIN');
 try{
  db.prepare('UPDATE rehearsal_classes SET class_level=4 WHERE character_id=? AND class_key=?').run(b,'origin-artificer');
  event.run(b,'class-step-4','origin-artificer',3,4,9,10);
  take.run(b,'class-step-4',JSON.stringify(catalogOrigin));
  db.exec('COMMIT');
 }catch(error){db.exec('ROLLBACK');throw error;}
 const transition=db.prepare('SELECT class_before, class_after, hero_before, hero_after FROM rehearsal_events WHERE character_id=? AND event_key=?').get(b,'class-step-4');
 assert.deepEqual(Object.values(transition),[3,4,9,10]);
 assert.deepEqual(classGraph(db,b).feats,[{eventKey:'class-step-4',origin:catalogOrigin}]);
 const graphEvidence=classGraph(db,b);
 const readCounts=importRowCounts(db);
 const readRevision=db.prepare('SELECT revision FROM workspace WHERE id=1').get().revision;
 assert.deepEqual(ownerReader.read(),{...legacyRead,draftGraph:existingGraph});
 const playerDraft=playerReader.read();
 assert.deepEqual(playerDraft,{...plainPlayerRead,draftGraph:graphEvidence});
 assert.deepEqual(graphEvidence.spells.map(({sourceKey,state})=>[sourceKey,state]),[
  ['artillerist','always-prepared'],['wizard-book','book'],
 ]);
 assert.deepEqual(graphEvidence.classes.find(row=>row.key==='personal-class'),{
  key:'personal-class',classId:null,manualName:'Ручной класс',level:null,confirmed:0,
 });
 assert.throws(()=>ownerReader.advanceCharacter({}),{status:403});
 assert.throws(()=>playerReader.importActive({}),{status:403});
 reopened=openStore(copy,{classAdvancement:true,featWrites:false});
 const protectedDraftReader=reopened.forUser(playerId,clientViewId);
 const protectedGame=protectedDraftReader.exportActive(16);
 assert.equal(protectedDraftReader.read().advancementFeatsEnabled,undefined);
 assert.throws(()=>exportDraftView(playerDraft,protectedGame,16),{status:409});
 assert.throws(()=>exportDraftView(playerDraft,{...protectedGame,source:{...protectedGame.source,revision:readRevision+1}},'draft'),{status:409});
 assert.throws(()=>exportDraftView(playerDraft,exported,'draft'),{status:409});
 const protectedEnvelope=exportDraftView(playerDraft,protectedGame,'draft',id=>
  protectedDraftReader.catalog.lookup(new URLSearchParams({id})).entry);
 assert.deepEqual(protectedEnvelope.classGraph,graphEvidence);
 assert.equal(protectedEnvelope.game.catalog.entries.filter(row=>row.id===shield).length,1);
 assert.ok(protectedEnvelope.game.catalog.entries.some(row=>row.id===feat));
 assert.deepEqual(comparable(protectedDraftReader.exportActive(16)),comparable(protectedGame));
 reopened.close();reopened=null;
 await privateDatabaseBackup(copy,snapshotCopy);
 checkConcurrentCabinetRead(snapshotCopy,playerId,clientViewId,playerDraft);
 checkCoherentAdvancementPlan(snapshotCopy,playerId,clientViewId,b);
 await checkSubclassOrigins(snapshotCopy,playerId,clientViewId,b);
 checkKnownSpellSources(snapshotCopy,playerId,clientViewId);
 // Membership in the same campaign does not let a bound window fall back to another hero.
 access.apply({action:'revoke-character',userId:playerId,campaignId,characterId:b});
 assert.throws(()=>playerReader.read(),{status:404});
 assert.throws(()=>createDraftReader(db,access,playerId,clientViewId),{status:404});
 assert.deepEqual(ownerReader.read(),{...legacyRead,draftGraph:existingGraph});
 assert.deepEqual(classGraph(db,b),graphEvidence);
 assert.deepEqual(importRowCounts(db),readCounts);
 assert.equal(db.prepare('SELECT revision FROM workspace WHERE id=1').get().revision,readRevision);
 assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check,'ok');
 assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[]);
 db.close();db=null;
 reopened=openStore(copy,options);
 assert.deepEqual(reopened.read(),before);
 assert.deepEqual(reopened.history(),inventory);
 assert.deepEqual(comparable(reopened.exportActive(16)),comparable(exported));
 const protectedOldReader=reopened.forUser(ownerId,clientViewId);
 assert.deepEqual(protectedOldReader.read().classFeats,before.classFeats);
 assert.deepEqual(comparable(protectedOldReader.exportActive(16)),comparable(exported));
 assert.throws(()=>reopened.forUser(playerId,clientViewId),{status:404});
 const secondReopened=reopened.forView(secondViewId).exportActive(16);
 const graphOnlyCards=[feat,shield];
 for(const id of graphOnlyCards)assert.ok(!secondReopened.catalog.entries.some(entry=>entry.id===id));
 assert.deepEqual(comparable(reopened.forView(secondViewId).exportActive(16)),comparable(secondReopened));
 assert.equal(secondReopened.source.context.characterId,foe);
 assert.deepEqual(comparable(secondReopened),comparable(secondExported));
 const games=reopened.forView('synthetic-multiclass-transfer');
 const request={mutationId:randomUUID(),expectedRevision:games.read().revision,destination:'new-campaign',file:secondReopened};
 const imported=games.importActive(request);
 assert.equal(games.importActive(request).replayed,true);
 assert.notEqual(imported.context.characterId,foe);
 const destination=imported.context.characterId;
 reopened.close();reopened=null;

 db=new DatabaseSync(copy);
 assert.deepEqual(classGraph(db,a),existingGraph);
 const sourceGraph=classGraph(db,foe);
 const portableGraph=JSON.parse(JSON.stringify(sourceGraph));
 assert.equal(portableGraph.firstClassKey,'origin-wizard');
 assert.ok(portableGraph.classes.some(row=>row.key==='unknown-ranger'&&row.level===null));
 assert.deepEqual(portableGraph.feats,[{eventKey:'class-step-4',origin:catalogOrigin}]);
 assert.equal(portableGraph.spells.length,2);
 const emptyGraph={classes:[],firstClassKey:null,events:[],feats:[],spells:[]};
 assert.deepEqual(classGraph(db,destination),emptyGraph);
 const foreignSource=structuredClone(portableGraph);
 foreignSource.spells.at(-1).classKey='legacy-warrior';
 assert.throws(()=>inWriteTransaction(db,()=>writeClassGraph(db,destination,foreignSource)),/FOREIGN KEY/);
 assert.deepEqual(classGraph(db,destination),emptyGraph);
 inWriteTransaction(db,()=>writeClassGraph(db,destination,portableGraph));
 assert.deepEqual(classGraph(db,destination),sourceGraph);
 assert.deepEqual(classGraph(db,foe),sourceGraph);
 assert.throws(()=>validateTransfer({...secondReopened,classGraph:portableGraph}),{status:422});
 const roundTrip=JSON.parse(JSON.stringify(protectedEnvelope));
 assert.throws(()=>validateTransfer(roundTrip),{status:422});
 assert.throws(()=>parseDraftEnvelope({...roundTrip,schemaVersion:5}),/Unsupported/);
 assert.throws(()=>parseDraftEnvelope({...roundTrip,game:{...roundTrip.game,schemaVersion:15}}),/Unsupported/);
 assert.throws(()=>parseDraftEnvelope({...roundTrip,externalCharacter:foe}),/Unsupported/);
 assert.throws(()=>parseDraftEnvelope({...roundTrip,classGraph:{...portableGraph,characterId:foe}}),/Invalid class graph shape/);
 const classRows=portableGraph.classes.map(row=>({...row,characterId:foe}));
 assert.throws(()=>parseDraftEnvelope({...roundTrip,classGraph:{...portableGraph,classes:classRows}}),/Invalid class graph shape/);
 assert.throws(()=>parseDraftEnvelope({...roundTrip,classGraph:{...portableGraph,spells:null}}),/Invalid class graph shape/);
 assert.throws(()=>parseDraftEnvelope({...roundTrip,game:{...roundTrip.game,source:{...roundTrip.game.source,revision:-1}}}),{status:422});
 const rejectGraph=(classGraph,expected)=>assert.throws(()=>parseDraftEnvelope({...roundTrip,classGraph}),expected);
 const withClass=(changes)=>portableGraph.classes.map((row,index)=>index===0?{...row,...changes}:row);
 rejectGraph({...portableGraph,classes:withClass({level:'4'})},/Invalid class row/);
 rejectGraph({...portableGraph,classes:withClass({confirmed:true})},/Invalid class row/);
 rejectGraph({...portableGraph,classes:withClass({classId:'Волшебник'})},/Invalid class row/);
 rejectGraph({...portableGraph,classes:[...portableGraph.classes,portableGraph.classes[0]]},/Duplicate class key/);
 rejectGraph({...portableGraph,classes:[...portableGraph.classes,{...portableGraph.classes[0],key:'repeated-confirmed'}]},/Duplicate confirmed class/);
 rejectGraph({...portableGraph,firstClassKey:'legacy-warrior'},/Unknown first class key/);
 rejectGraph({...portableGraph,events:[...portableGraph.events,portableGraph.events[0]]},/Duplicate event key/);
 const earlierWizardEvent={key:'wizard-class-step-6',classKey:'origin-wizard',classBefore:5,classAfter:6,heroBefore:8,heroAfter:9};
 const twoSteps={...portableGraph,events:[earlierWizardEvent,...portableGraph.events]};
 const competingHero={...twoSteps,
  classes:twoSteps.classes.map(row=>row.key==='origin-wizard'?{...row,level:7}:row),
  events:[...twoSteps.events,{
   key:'competing-hero-step',classKey:'origin-wizard',classBefore:6,classAfter:7,heroBefore:9,heroAfter:10,
  }],
 };
 const competingClass={...twoSteps,events:[...twoSteps.events,{
  ...earlierWizardEvent,key:'competing-class-step',heroBefore:10,heroAfter:11,
 }]};
 rejectGraph(competingHero,/Duplicate hero level transition/);
 rejectGraph(competingClass,/Duplicate class level transition/);
 const reordered=Object.fromEntries(Object.entries(twoSteps).reverse().map(([kind,rows])=>[
  kind,Array.isArray(rows)?rows.toReversed().map(row=>Object.fromEntries(Object.entries(row).reverse())):rows,
 ]));
 const unchangedGraph=JSON.stringify(reordered);
 const normal=parseDraftEnvelope({...roundTrip,classGraph:twoSteps}).graph;
 const confirmedClass=(key,classId,level)=>({key,classId,manualName:null,level,confirmed:1});
 const scoutAndWarrior={firstClassKey:'scout',classes:[
  confirmedClass('scout','rogue',1),confirmedClass('warrior','fighter',13),
 ]};
 const forecast=(graph,classKey,characterLevel)=>draftClassFeatChoice(graph,{classKey,characterLevel,constitution:14});
 const originalRoster=structuredClone(scoutAndWarrior);
 const fighterFourteen={mode:'class-table',classLevel:14,characterLevel:15,featChoiceId:'fighter:14:'+ASI_CHOICE};
 assert.deepEqual(forecast(scoutAndWarrior,'warrior',14),fighterFourteen);
 assert.deepEqual(forecast(scoutAndWarrior,'scout',14),{
  mode:'class-table',classLevel:2,characterLevel:15,featChoiceId:null,
 });
 assert.deepEqual(forecast({firstClassKey:'warrior',classes:scoutAndWarrior.classes.toReversed()},'warrior',14),fighterFourteen);
 assert.deepEqual(scoutAndWarrior,originalRoster);
 assert.throws(()=>forecast(scoutAndWarrior,'missing',14),/Unknown selected class key/);

 const veteranAndScout={classes:[
  confirmedClass('scout','rogue',9),confirmedClass('warrior','fighter',5),
 ]};
 assert.deepEqual(forecast(veteranAndScout,'scout',14),{
  mode:'class-table',classLevel:10,characterLevel:15,featChoiceId:'rogue:10:'+ASI_CHOICE,
 });
 const spellcasters={classes:[confirmedClass('mage','wizard',6),confirmedClass('artisan','artificer',3)]};
 assert.deepEqual(forecast(spellcasters,'mage',9),{
  mode:'class-table',classLevel:7,characterLevel:10,featChoiceId:null,
 });
 const artificerFour=forecast(spellcasters,'artisan',9);
 assert.deepEqual(artificerFour,classTables.has('artificer')
  ? {mode:'class-table',classLevel:4,characterLevel:10,featChoiceId:'artificer:4:'+ASI_CHOICE}
  : {mode:'manual'});
 const unknownLevel={classes:[confirmedClass('mage','wizard',6),confirmedClass('artisan','artificer',null)]};
 assert.deepEqual(forecast(unknownLevel,'mage',9),{mode:'manual'});
 assert.equal(draftGraphDigest(parseDraftEnvelope({...roundTrip,classGraph:reordered}).graph),draftGraphDigest(normal));
 assert.equal(JSON.stringify(reordered),unchangedGraph);
 const changedPreparation={...twoSteps,spells:twoSteps.spells.map(row=>row.sourceKey==='wizard-book'?{...row,state:'prepared'}:row)};
 assert.notEqual(draftGraphDigest(parseDraftEnvelope({...roundTrip,classGraph:changedPreparation}).graph),draftGraphDigest(normal));
 const changedSource={...twoSteps,firstClassKey:'origin-artificer'};
 assert.notEqual(draftGraphDigest(parseDraftEnvelope({...roundTrip,classGraph:changedSource}).graph),draftGraphDigest(normal));
 rejectGraph({...portableGraph,events:[{...portableGraph.events[0],heroAfter:11}]},/Invalid class event transition/);
 rejectGraph({...portableGraph,feats:[{...portableGraph.feats[0],eventKey:'missing'}]},/Invalid feat event reference/);
 rejectGraph({...portableGraph,spells:[...portableGraph.spells,portableGraph.spells[0]]},/Duplicate spell source/);
 rejectGraph(foreignSource,/Invalid spell source/);
 const changeCatalog=entries=>({...roundTrip,game:{...roundTrip.game,catalog:{schemaVersion:1,entries}}});
 const withoutFeat=changeCatalog(roundTrip.game.catalog.entries.filter(entry=>entry.id!==feat));
 const withoutShield=changeCatalog(roundTrip.game.catalog.entries.filter(entry=>entry.id!==shield));
 assert.throws(()=>parseDraftEnvelope(withoutFeat),/Missing or changed reviewed feat card/);
 assert.throws(()=>parseDraftEnvelope(withoutShield),{status:422});
 rejectGraph({...portableGraph,spells:portableGraph.spells.map(row=>({...row,catalogId:carriedItem}))},/Missing or invalid spell source card/);
 const changedFeat=changeCatalog(roundTrip.game.catalog.entries.map(entry=>entry.id===feat?{...entry,text:entry.text+' Проверочная подмена.'}:entry));
 assert.throws(()=>parseDraftEnvelope(changedFeat),/Missing or changed reviewed feat card/);
 const draftSpell=roundTrip.game.catalog.entries.find(entry=>entry.id===shield);
 const personalizedSpell={...draftSpell,text:draftSpell.text+' Проверочная ручная заметка.'};
 const withPersonalSpell=changeCatalog(roundTrip.game.catalog.entries.map(entry=>entry.id===shield?personalizedSpell:entry));
 assert.deepEqual(parseDraftEnvelope(withPersonalSpell).game.entries.find(entry=>entry.id===shield),personalizedSpell);
 const manualRow={key:'personal-class',classId:null,manualName:'Ручной класс',level:null,confirmed:0};
 assert.deepEqual(parseDraftEnvelope(roundTrip).graph.classes.find(row=>row.key==='personal-class'),manualRow);
 const manualOrigin={name:'Ручная проверочная черта',agreedWithGm:true};
 const withOrigin=origin=>({...portableGraph,feats:[{...portableGraph.feats[0],origin}]});
 const manualGraph=withOrigin(manualOrigin);
 const manualDigest=draftGraphDigest(parseDraftEnvelope({...roundTrip,classGraph:manualGraph}).graph);
 const reorderedOrigin=withOrigin({agreedWithGm:true,name:manualOrigin.name});
 assert.equal(draftGraphDigest(parseDraftEnvelope({...roundTrip,classGraph:reorderedOrigin}).graph),manualDigest);
 const changedAgreement=withOrigin({name:manualOrigin.name,agreedWithGm:false});
 assert.notEqual(draftGraphDigest(parseDraftEnvelope({...roundTrip,classGraph:changedAgreement}).graph),manualDigest);
 assert.notEqual(draftGraphDigest(parseDraftEnvelope(roundTrip).graph),manualDigest);
 assert.throws(()=>parseDraftEnvelope({...roundTrip,game:secondReopened,classGraph:manualGraph}),/Missing or invalid spell source card/);
 const unmarked={...manualOrigin,agreedWithGm:false};
 assert.deepEqual(parseDraftEnvelope({...roundTrip,classGraph:withOrigin(unmarked)}).graph.feats[0].origin,unmarked);
 rejectGraph(withOrigin({name:manualOrigin.name}),{status:422});
 rejectGraph(withOrigin({...manualOrigin,catalogId:feat}),{status:422});
 rejectGraph(withOrigin({...catalogOrigin,catalogId:'unknown:feat'}),{status:422});
 for(const origin of [unmarked,manualOrigin]){
  const manual=parseDraftEnvelope({...withoutFeat,classGraph:withOrigin(origin)});
  assert.deepEqual(manual.graph.feats[0].origin,origin);
  assert.ok(!manual.game.entries.some(entry=>entry.id===feat));
 }
 const {game:gamePayload,graph:validatedGraph}=parseDraftEnvelope(roundTrip);
 assert.equal(gamePayload.entries.filter(entry=>entry.id===shield).length,1);
 assert.equal(validatedGraph.spells.filter(row=>row.catalogId===shield).length,2);
 const composedView='synthetic-multiclass-composed';
 const previousCounts=importRowCounts(db);
 const previousSelection=activeSelection(db,secondViewId);
 const workspace=()=>db.prepare('SELECT revision,state_json,updated_at FROM workspace WHERE id=1').get();
 const previousWorkspace=workspace();
 assert.throws(()=>rehearseComposedImport(db,gamePayload,competingHero,composedView,randomUUID()),/rehearsal_events.hero_after/);
 assert.throws(()=>rehearseComposedImport(db,gamePayload,competingClass,composedView,randomUUID()),/rehearsal_events.class_after/);
 assert.deepEqual(importRowCounts(db),previousCounts);
 assert.deepEqual(workspace(),previousWorkspace);
 assert.equal(activeSelection(db,composedView),undefined);
 const failedMutation=randomUUID();
 assert.throws(()=>rehearseComposedImport(db,gamePayload,foreignSource,secondViewId,failedMutation),/FOREIGN KEY/);
 assert.deepEqual(importRowCounts(db),previousCounts);
 assert.deepEqual(activeSelection(db,secondViewId),previousSelection);
 assert.deepEqual(workspace(),previousWorkspace);
 assert.throws(()=>rehearseComposedImport(db,gamePayload,foreignSource,composedView,failedMutation),/FOREIGN KEY/);
 assert.equal(activeSelection(db,composedView),undefined);
 assert.deepEqual(workspace(),previousWorkspace);
 assert.deepEqual(importRowCounts(db),previousCounts);
 const ids=rehearseComposedImport(db,gamePayload,validatedGraph,composedView,failedMutation);
 assert.equal(workspace().revision,previousWorkspace.revision+1);
 const receipt=db.prepare('SELECT after_json FROM context_changes WHERE mutation_id=?').get(failedMutation);
 assert.deepEqual(JSON.parse(receipt.after_json),ids);
 assert.notEqual(ids.characterId,foe);
 assert.notEqual(ids.characterId,destination);
 assert.deepEqual(activeSelection(db,secondViewId),previousSelection);
 assert.deepEqual(classGraph(db,ids.characterId),sourceGraph);
 const importedManual=[manualGraph,withOrigin(unmarked)].map((graph,index)=>{
  const transfer=parseDraftEnvelope({...withoutFeat,classGraph:graph});
  const viewId='synthetic-multiclass-manual-feat-'+index;
  const result=rehearseComposedImport(db,transfer.game,transfer.graph,viewId,randomUUID());
  assert.deepEqual(classGraph(db,result.characterId),graph);
  return {characterId:result.characterId,graph};
 });
 assert.equal(new Set([ids.characterId,...importedManual.map(record=>record.characterId)]).size,3);
 assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[]);
 assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check,'ok');
 db.close();db=null;
 reopened=openStore(copy,options);
 const composed=reopened.forView(composedView);
 assert.deepEqual(composed.read().context,ids);
 assert.deepEqual(composed.exportActive(16).inventory,secondReopened.inventory);
 assert.deepEqual(composed.exportActive(16).characterSheet,secondReopened.characterSheet);
 assert.deepEqual(composed.exportActive(16).state,secondReopened.state);
 reopened.close();reopened=null;
 db=new DatabaseSync(copy);
 assert.deepEqual(classGraph(db,ids.characterId),sourceGraph);
 assert.deepEqual(classGraph(db,ids.characterId).classes.find(row=>row.key==='personal-class'),manualRow);
 for(const record of importedManual)assert.deepEqual(classGraph(db,record.characterId),record.graph);
 assert.deepEqual(classGraph(db,foe),sourceGraph);
 assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[]);
 db.close();db=null;
 assert.equal(await hash(original),signature);
 console.log('Rehearsed seven draft tables on a restored synthetic game; old active view, history and both v16 exports unchanged.');
 console.log('Confirmed separate ASI source and hero-level transition, atomic rollback after a forged source, two sources and old acquired feat preservation.');
 console.log('The game import allocated a new character. A separate experimental graph transfer preserved all local keys, and a cross-character link left the destination graph empty.');
 console.log('Composed import rolls back the new game, item quantities and both existing and new view selections when the last graph link fails.');
 console.log('After one successful transaction the recreated state, inventory and class graph survive reopening. The live v16 rejects a classGraph field and remains unchanged.');
 console.log('Explicitly connecting a legacy class preserved both earlier feats and only the recorded levels; the normal v16 export and game state remained unchanged.');
 console.log('The class-table probe uses the selected class step for feat choices and leaves unverified levels and classes on the manual path.');
 console.log('The production read-only capability scopes the legacy feats and draft graph by the bound hero, blocks mutation, and rejects the same player window after a grant is revoked.');
 console.log('The active cabinet and class graph stay on the same authorized revision across a concurrent WAL commit; the next read sees both changes.');
 console.log('The review plan consumes one authorized revision; a concurrent class step and spell preparation do not produce a hybrid plan.');
 console.log('Confirmed Fighter and Rogue subclass origins update the shared pool, survive draft v2 transfer, and cannot use a class key from another hero.');
 console.log('Draft v3 preserves known Warlock, prepared Wizard and library-only sources for one spell alongside native v16.');
 console.log('Draft v4 keeps explicit slot bindings and real counter values, with atomic rollback on a foreign counter.');
 console.log('A protected GET preview returns the exact actor, revision and class plan. Unsupported versions, invalid queries, foreign contexts, writes and revoked sessions leave the game unchanged.');
 console.log('The draft export with writes off refuses v16 when it would omit the graph; exact scope and revision are required, and older unstructured exports still work.');
 console.log('Graph normalization keeps the same digest after reordering, changes it on authored choices, and rejects duplicate level transitions.');
 console.log('The draft includes the referenced feat and spell snapshots, rejects missing or altered feat cards and missing or wrongly typed spell cards, and preserves both manual choices without a feat snapshot.');
 console.log('The private envelope checks types and local links, and keeps the catalog or manual feat origin, including the optional GM agreement, after reopening. SQLite still rejects a late invalid link if the reader is bypassed.');
}finally{
 reopened?.close();
 db?.close();
 store?.close();
 for(const file of [original,copy,snapshotCopy]){
  for(const suffix of ['', '-wal', '-shm', '-journal'])await rm(file+suffix,{force:true});
 }
 await rmdir(directory);
}
