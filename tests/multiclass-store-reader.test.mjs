import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createApp } from '../server/app.mjs';
import { openStore } from '../server/store.mjs';
import { templateStats } from '../server/character-stats.mjs';
import { multiclassTransferPackage } from '../server/multiclass-transfer.mjs';
import { classLearningRules } from '../server/multiclass-class-learning.mjs';

const options = {classAdvancement: true, multiclassRead: true};
const windowName = 'multiclass-verified-window';
const sheet = level => ({ruleset: '5e-2014', ancestry: '', className: 'Волшебник / Колдун', subclass: '', level, counters: []});
const change = (view, fields) => ({mutationId: randomUUID(), expectedRevision: view.read().revision, ...fields});

function configure(store) {
  const view = store.forView('multiclass-second-game');
  const first = store.read().context;
  view.createCharacter(change(view, {campaignId: first.campaignId, characterId: randomUUID(),
    profile:{name:'Synthetic second hero',tagline:''}, template:'bard5-demo'}));
  const other = view.read().context;
  store.saveCharacterSheet(change(store, {characterId: first.characterId, sheet: sheet(6)}));
  store.saveCharacterStats(change(store, {characterId: first.characterId, stats: templateStats}));
  store.access.apply({action:'bootstrap-owner',userId:'synthetic-reader-owner',displayName:'Synthetic owner',
    campaignId:first.campaignId,characterId:first.characterId});
  store.access.apply({action:'create-user',userId:'synthetic-reader-other',displayName:'Synthetic other'});
  store.access.apply({action:'set-member',userId:'synthetic-reader-other',campaignId:first.campaignId,role:'player'});
  store.access.apply({action:'grant-character',userId:'synthetic-reader-other',
    campaignId:other.campaignId,characterId:other.characterId});
  return {first,other};
}

function seedGraph(db, id) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const insert = db.prepare('INSERT INTO multiclass_classes VALUES (?,?,?,?,?,?)');
    insert.run(id,'owner-wizard','wizard',null,3,1);
    insert.run(id,'owner-warlock','warlock',null,3,1);
    db.prepare('UPDATE workspace SET revision=revision+1 WHERE id=1').run();
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

function temporaryStore(t, flags=options) {
  const folder = mkdtempSync(join(tmpdir(), 'skaz-multiclass-reader-'));
  const filename = join(folder, 'synthetic.sqlite');
  const store = openStore(filename, flags);
  const writer = new DatabaseSync(filename);
  writer.exec('PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL');
  const extraClosers=[];
  t.after(() => {
    for(const close of extraClosers.reverse())close();
    writer.close();
    store.close();
    rmSync(filename, {force:true});
    for (const suffix of ['-shm','-wal','-journal']) rmSync(filename+suffix, {force:true});
    rmdirSync(folder);
  });
  return {store,writer,filename,extraClosers};
}

function planRequest(snapshot, selection = {kind:'raise',classKey:'owner-wizard'}) {
  return {characterId:snapshot.context.characterId,expectedRevision:snapshot.revision,selection};
}

test('multiclass reader is opt-in and does not create schema for old databases', t => {
  for (const configuration of [
    {multiclassRead:true}, {...options,profileWriteFormat:14}, {classAdvancement:true,multiclassRead:'yes'},
  ]) assert.throws(() => openStore(':memory:', configuration), {status:422});

  const {store,writer} = temporaryStore(t,{classAdvancement:true});
  const context = store.read().context;
  store.access.apply({action:'bootstrap-owner',userId:'synthetic-reader-off',displayName:'Synthetic owner',
    campaignId:context.campaignId,characterId:context.characterId});
  assert.equal(store.forUser('synthetic-reader-off',windowName).multiclassPlan,undefined);
  assert.equal(store.multiclassPlan,undefined);
  assert.equal(store.exportActive(16).schemaVersion,16);
  assert.deepEqual(writer.prepare("SELECT name FROM sqlite_master WHERE name LIKE 'multiclass_%'").all(),[]);
});

test('the real protected reader serves only the bound profile and old ordinary exports remain guarded', async t => {
  const {store,writer} = temporaryStore(t);
  const {first,other} = configure(store);
  const ownerId = 'synthetic-reader-owner', otherId = 'synthetic-reader-other';
  const owner = store.forUser(ownerId,windowName,{write:true});
  const otherView = store.forUser(otherId,windowName);
  assert.equal(owner.read().context.characterId,first.characterId);
  assert.equal(otherView.read().context.characterId,other.characterId);
  assert.equal(store.multiclassPlan,undefined);
  assert.equal(store.forView('unscoped-window').multiclassPlan,undefined);
  assert.equal(owner.exportActive(16).characterSheet.className,'Волшебник / Колдун');
  assert.equal(owner.multiclassPlan(planRequest(owner.read())).plan.reason,'class-levels-unconfirmed');
  assert.equal(owner.multiclassPlan(planRequest(owner.read(),{kind:'manual'})).plan.reason,'player-selected-manual');

  seedGraph(writer,first.characterId);
  const snapshot = owner.read();
  assert.throws(() => owner.exportActive(16), {status:409});
  assert.equal(otherView.exportActive(16).schemaVersion,16);
  const origin = 'https://multiclass-reader.invalid';
  const tokens = new Map([[randomUUID().replaceAll('-','').repeat(2),ownerId],[randomUUID().replaceAll('-','').repeat(2),otherId]]);
  const authenticate = token => tokens.get(token)??null;
  const app = createApp(store, {publicOrigin:origin,individualWrites:true,classAdvancement:true,
    sessions:{authenticate,check:authenticate,login(){},logout(){}}});
  await new Promise((resolve,reject) => {
    app.once('error',reject);
    app.listen(0,'127.0.0.1',resolve);
  });
  t.after(async () => {
    app.closeAllConnections();
    await new Promise(resolve => app.close(resolve));
  });
  const request = (user, fields = {}, method = 'GET') => {
    const query = new URLSearchParams({version:'1',characterId:first.characterId,
      expectedRevision:String(snapshot.revision),kind:'raise',classKey:'owner-wizard',...fields});
    const token = [...tokens.entries()].find(([,id])=>id===user)?.[0];
    return fetch('http://127.0.0.1:'+app.address().port+'/api/class-advancement/multiclass-plan?'+query,
      {method,headers:{Origin:origin,'X-Skaz-View':windowName,'X-Skaz-Identity':user,'X-Skaz-Client':'local-v1',
        ...(token?{Cookie:'__Host-skaz-session='+token}:{})}});
  };
  const okay = await request(ownerId);
  assert.equal(okay.status,200,await okay.clone().text());
  assert.equal(okay.headers.get('cache-control'),'no-store');
  const {plan,selection} = await okay.json();
  assert.deepEqual(selection,{kind:'raise',classKey:'owner-wizard'});
  assert.deepEqual(plan.characterLevel,{before:6,after:7});
  assert.deepEqual(plan.classLevel,{before:3,after:4});
  assert.equal(plan.spellcasting.before.pact.count,2);
  const rolled=await request(ownerId,{hpRoll:'5'});
  assert.equal(rolled.status,200,await rolled.clone().text());
  const rolledPlan=await rolled.json();
  assert.equal(rolledPlan.hpRoll,5);
  assert.equal(rolledPlan.plan.hitPoints.method,'roll');
  assert.equal(rolledPlan.plan.hitPoints.base,5);
  assert.equal((await request(ownerId,{hpRoll:'12'})).status,422);
  assert.equal((await request(ownerId,{hpRoll:'0'})).status,422);
  assert.equal(owner.read().revision,snapshot.revision);
  assert.equal((await request(otherId)).status,409);
  assert.equal((await request(ownerId,{characterId:other.characterId})).status,409);
  assert.equal((await request(ownerId,{expectedRevision:String(snapshot.revision-1)})).status,409);
  assert.equal((await request(ownerId,{},'POST')).status,405);
  assert.equal((await request('anonymous')).status,401);
  assert.deepEqual(owner.read(),snapshot);
  store.access.apply({action:'revoke-character',userId:otherId,campaignId:other.campaignId,characterId:other.characterId});
  assert.equal((await request(otherId,{characterId:other.characterId})).status,404);
});


test('protected learning uses each class table and preserves cards from another class',async t=>{
  const {store,writer,filename,extraClosers}=temporaryStore(t,{...options,multiclassWrites:true});
  configure(store);
  const user='synthetic-reader-owner';
  const owner=store.forUser(user,windowName,{write:true});
  store.catalog.installBundled({version:store.catalog.previewBundled().version});
  const spell=(name)=>'srd51:2014:spell:'+name;
  const alarm=spell('alarm'),fogCloud=spell('fog-cloud'),higher=spell('pass-without-trace');
  const characterId=owner.read().context.characterId;
  for(const catalogId of [alarm,fogCloud]){
    owner.setSpell(change(owner,{characterId,catalogId,status:'known'}));
  }
  const game=owner.exportActive(16);
  const classes=[['wizard',4],['ranger',2]].map(([classId,level])=>
    ({key:classId+'-origin',classId,manualName:null,level,confirmed:1}));
  const file=multiclassTransferPackage(game,{classes,firstClassKey:null,events:[],feats:[],spells:[
    {catalogId:alarm,classKey:'wizard-origin',sourceKey:'wizard-alarm',state:'book'},
    {catalogId:fogCloud,classKey:'ranger-origin',sourceKey:'ranger-fog',state:'known'},
  ]});
  owner.importActive(change(owner,{destination:'new-campaign',file}));
  const token=randomUUID().replaceAll('-','').repeat(2);
  const authenticate=value=>value===token?user:null,publicOrigin='https://multiclass-learning.invalid';
  const app=createApp(store,{publicOrigin,individualWrites:true,classAdvancement:true,
    sessions:{authenticate,check:authenticate,login(){},logout(){}}});
  await new Promise((resolve,reject)=>{
    app.once('error',reject); app.listen(0,'127.0.0.1',resolve);
  });
  t.after(async()=>{
    app.closeAllConnections();
    await new Promise(resolve=>app.close(resolve));
  });
  const request=(selection,snapshot=owner.read(),authenticated=true)=>{
    const params=new URLSearchParams({version:'1',characterId:snapshot.context.characterId,
      expectedRevision:String(snapshot.revision),...selection});
    return fetch('http://127.0.0.1:'+app.address().port+'/api/class-advancement/multiclass-plan?'+params,{
      headers:{Origin:publicOrigin,'X-Skaz-View':windowName,'X-Skaz-Identity':user,'X-Skaz-Client':'local-v1',
        ...(authenticated?{Cookie:'__Host-skaz-session='+token}:{})},
    });
  };
  const initial=owner.read(),selection={kind:'raise',classKey:'ranger-origin'};
  const response=await request(selection,initial);
  assert.equal(response.status,200,await response.clone().text());
  const {plan}=await response.json();
  assert.equal(plan.spellcasting.after.shared.slots[2],2);
  assert.equal(plan.spellcasting.after.classCircles.ranger,1);
  const [known]=plan.spellChoices.learning;
  assert.equal(known.id,'ranger:3:known-spells');
  assert.equal(known.count,1);
  assert.equal(known.maximumCircle,1);
  assert.equal(known.options.find(row=>row.catalogId===alarm).alreadyInCabinet,true);
  assert.ok(!known.options.some(row=>row.catalogId===fogCloud||row.catalogId===higher));
  assert.ok(known.options.every(row=>row.level===1));
  assert.deepEqual(owner.read(),initial);
  assert.equal((await request(selection,initial,false)).status,401);

  const manualBook=owner.saveMulticlassSpellSource(change(owner,{version:1,characterId:initial.context.characterId,
    catalogId:alarm,classKey:'ranger-origin',sourceKey:null,state:'book'}));
  const manualKey=manualBook.multiclassSpellSource.sourceKey;
  assert.ok(manualBook.multiclassProfile.spellWarnings.some(row=>row.sourceKey===manualKey&&
    row.codes.includes('book-requires-manual-review')));
  const withManualBook=(await (await request(selection)).json()).plan.spellChoices.learning[0];
  assert.equal(withManualBook.options.find(row=>row.catalogId===alarm).alreadyInCabinet,true);
  owner.saveMulticlassSpellSource(change(owner,{version:1,characterId:initial.context.characterId,
    catalogId:alarm,classKey:'ranger-origin',sourceKey:manualKey,state:null}));

  const other=await (await request({kind:'enter',classId:'warlock'})).json();
  assert.deepEqual(other.plan.spellChoices.learning.map(({kind,count,maximumCircle})=>[kind,count,maximumCircle]),
    [['cantrips',2,0],['known-spells',2,1]]);
  assert.ok(other.plan.spellChoices.learning[0].options.every(row=>row.level===0));

  const savedAlarm=initial.spellbook.find(row=>row.catalogId===alarm).entry;
  writer.prepare('UPDATE character_spells SET entry_json=? WHERE character_id=? AND catalog_id=?')
    .run(JSON.stringify({...savedAlarm,text:savedAlarm.text+' Личная правка.'}),initial.context.characterId,alarm);
  const altered=(await (await request(selection)).json()).plan.spellChoices.learning[0];
  assert.ok(!altered.options.some(row=>row.catalogId===alarm));
  assert.equal(altered.missing,known.missing+1);

  owner.saveCharacterStats(change(owner,{characterId:initial.context.characterId,stats:null}));
  const manual=(await (await request({kind:'enter',classId:'bard'})).json()).plan;
  assert.equal(manual.reason,'constitution-unconfirmed');
  assert.ok(manual.entry);
  assert.deepEqual(manual.spellChoices.learning.map(({kind,count})=>[kind,count]),[['cantrips',2],['known-spells',4]]);

  await t.test('learned sources and their review are written once with the level and survive transfer',async()=>{
    writer.prepare('UPDATE character_spells SET entry_json=? WHERE character_id=? AND catalog_id=?')
      .run(JSON.stringify(savedAlarm),initial.context.characterId,alarm);
    owner.saveCharacterStats(change(owner,{characterId:initial.context.characterId,stats:initial.characterStats}));
    const post=(path,input)=>fetch('http://127.0.0.1:'+app.address().port+'/api/'+path,{
      method:'POST',body:JSON.stringify(input),
      headers:{'Content-Type':'application/json',Origin:publicOrigin,'X-Skaz-View':windowName,
        'X-Skaz-Identity':user,'X-Skaz-Client':'local-v1',Cookie:'__Host-skaz-session='+token},
    });
    const path='class-advancement/multiclass-raise',before=owner.read();
    const command=change(owner,{version:1,characterId:before.context.characterId,classKey:'ranger-origin',
      hitPoints:{kind:'fixed'},choice:{kind:'manual'},reviewedManually:true,
      spellSelections:{'known-spells':[higher,alarm]}});
    const repeated={...command,spellSelections:{'known-spells':[alarm,higher]}};
    const invalid={...command,spellSelections:{'known-spells':[higher],'cantrips':[higher]}};
    assert.equal((await post(path,invalid)).status,422);
    assert.equal((await post(path,{...command,spellSelections:{'known-spells':['missing-2014-spell']}})).status,404);
    writer.exec("CREATE TRIGGER stop_class_learning BEFORE INSERT ON user_changes BEGIN SELECT RAISE(ABORT,'synthetic class learning failure'); END");
    assert.equal((await post(path,command)).status,500);
    assert.deepEqual(owner.read(),before);
    writer.exec('DROP TRIGGER stop_class_learning');

    const response=await post(path,command);
    assert.equal(response.status,200,await response.clone().text());
    const learned=await response.json(),sourceKey='class-learned-v11-'+command.mutationId;
    assert.equal(learned.multiclassRaise.classLevel,3);
    const groups=learned.multiclassRaise.review.classLearning;
    assert.deepEqual(groups,[{kind:'known-spells',warnings:['choice-count'],choices:[
      {catalogId:alarm,sourceKey,level:1,reviewed:true,warnings:[]},
      {catalogId:higher,sourceKey,level:2,reviewed:true,warnings:['above-own-class-circle']},
    ]}]);
    assert.deepEqual(learned.spellbook.filter(row=>row.catalogId===alarm),before.spellbook.filter(row=>row.catalogId===alarm));
    assert.deepEqual(learned.multiclassProfile.spellSources.filter(row=>row.catalogId===alarm),[
      {catalogId:alarm,sourceKey,classKey:'ranger-origin',state:'known'},
      {catalogId:alarm,sourceKey:'wizard-alarm',classKey:'wizard-origin',state:'book'},
    ]);
    const replay=await (await post(path,repeated)).json();
    assert.equal(replay.replayed,true);
    assert.deepEqual(replay.multiclassRaise.review.classLearning,groups);
    assert.equal((await post(path,{...command,spellSelections:{'known-spells':[alarm]}})).status,409);

    const artifact=owner.exportActive('with-multiclass');
    assert.equal(artifact.schemaVersion,11);
    assert.equal(artifact.classSchemaVersion,5);
    assert.equal(writer.prepare('SELECT version FROM class_advancement_schema WHERE id=1').get().version,25);
    const older={app:artifact.app,schemaVersion:artifact.classSchemaVersion,game:artifact.game,
      classGraph:structuredClone(artifact.classGraph)};
    delete older.classGraph.eventReviews[0].review.classLearning;
    const downgrade=await post('import/game-multiclass',change(owner,{destination:'new-campaign',file:older}));
    assert.equal(downgrade.status,422);
    assert.match((await downgrade.json()).error,/Missing recorded review for class learning/);
    const malformed=structuredClone(artifact);
    malformed.classGraph.eventReviews[0].review.classLearning[0].choices[1].warnings=[];
    const rejected=await post('import/game-multiclass',change(owner,{destination:'new-campaign',file:malformed}));
    assert.equal(rejected.status,422);
    assert.deepEqual(owner.read().multiclassProfile.spellSources,learned.multiclassProfile.spellSources);

    const restored=owner.importActive(change(owner,{destination:'new-campaign',file:artifact}));
    const hero=restored.context.characterId;
    assert.deepEqual(restored.multiclassProfile.spellSources,learned.multiclassProfile.spellSources);
    const goodberry=spell('goodberry'),raisedSelection={kind:'raise',classKey:'ranger-origin'};
    const offer=(await (await request(raisedSelection)).json()).plan.spellChoices.replacement;
    assert.equal(offer.maximumCircle,1);
    assert.equal(offer.required,false);
    assert.ok(offer.fromOptions.some(row=>row.catalogId===alarm&&row.sourceKey===sourceKey));
    assert.ok(!offer.fromOptions.some(row=>row.sourceKey==='wizard-alarm'));
    assert.ok(offer.options.some(row=>row.catalogId===goodberry));
    const replacement=change(owner,{version:1,characterId:hero,classKey:'ranger-origin',
      hitPoints:{kind:'fixed'},choice:{kind:'manual'},reviewedManually:true,
      spellReplacement:{catalogId:alarm,sourceKey,newCatalogId:goodberry}});
    const wrong={...replacement,spellReplacement:{...replacement.spellReplacement,sourceKey:'wizard-alarm'}};
    assert.equal((await post(path,wrong)).status,409);
    const beforeReplacement=owner.read();
    writer.exec("CREATE TRIGGER stop_replacement BEFORE INSERT ON user_changes BEGIN SELECT RAISE(ABORT,'synthetic replacement failure'); END");
    assert.equal((await post(path,replacement)).status,500);
    assert.deepEqual(owner.read(),beforeReplacement);
    writer.exec('DROP TRIGGER stop_replacement');
    const replaced=await post(path,replacement);
    assert.equal(replaced.status,200,await replaced.clone().text());
    const replacedState=await replaced.json();
    const [receipt]=replacedState.multiclassRaise.review.classLearning;
    assert.equal(receipt.kind,'replace-known-spell');
    assert.deepEqual(receipt.replaces,{catalogId:alarm,sourceKey});
    assert.deepEqual(receipt.choices,[{catalogId:goodberry,sourceKey:'class-learned-v11-'+replacement.mutationId,
      level:1,reviewed:true,warnings:[]}]);
    assert.deepEqual(replacedState.multiclassProfile.spellSources.filter(row=>row.catalogId===alarm),
      [{catalogId:alarm,sourceKey:'wizard-alarm',classKey:'wizard-origin',state:'book'}]);
    const replaceReplay=await (await post(path,replacement)).json();
    assert.equal(replaceReplay.replayed,true);
    assert.deepEqual(replaceReplay.multiclassRaise.review.classLearning,[receipt]);

    owner.saveMulticlassSpellSource(change(owner,{version:1,characterId:hero,catalogId:higher,classKey:'ranger-origin',sourceKey,state:null}));
    owner.setSpell(change(owner,{characterId:hero,catalogId:higher,status:'remove'}));
    const afterRemoval=owner.exportActive('with-multiclass');
    assert.equal(afterRemoval.schemaVersion,11);
    assert.deepEqual(afterRemoval.classGraph.eventReviews.find(row=>row.eventKey===command.mutationId).review.classLearning,groups);
    assert.deepEqual(afterRemoval.classGraph.eventReviews.find(row=>row.eventKey===replacement.mutationId).review.classLearning,[receipt]);
    assert.deepEqual(afterRemoval.classGraph.spells.filter(row=>row.catalogId===alarm),
      [{catalogId:alarm,sourceKey:'wizard-alarm',classKey:'wizard-origin',state:'book'}]);
    assert.ok(!afterRemoval.game.spellbook.some(row=>row.catalogId===higher));
    owner.importActive(change(owner,{destination:'new-campaign',file:afterRemoval}));

    const entryHero=owner.read().context.characterId;
    owner.saveCharacterStats(change(owner,{characterId:entryHero,stats:null}));
    const entered=await post('class-advancement/multiclass-enter',change(owner,{version:1,characterId:entryHero,
      classId:'warlock',hitPoints:{kind:'manual',maximum:60},selections:[],reviewedManually:true,
      spellSelections:{cantrips:[spell('eldritch-blast'),spell('mage-hand')],
        'known-spells':[spell('charm-person'),spell('hellish-rebuke')]}}));
    assert.equal(entered.status,200,await entered.clone().text());
    const warlock=await entered.json();
    assert.equal(warlock.state.maxHp,60);
    assert.equal(warlock.multiclassEntry.classLevel,1);
    assert.deepEqual(warlock.multiclassEntry.review.classLearning.map(({kind,choices,warnings})=>[kind,choices.length,warnings]),
      [['cantrips',2,[]],['known-spells',2,[]]]);
    const incompleteEntry=owner.importActive(change(owner,{destination:'new-campaign',file:afterRemoval}));
    const partial=await post('class-advancement/multiclass-enter',change(owner,{version:1,
      characterId:incompleteEntry.context.characterId,classId:'warlock',hitPoints:{kind:'manual',maximum:60},
      selections:[],reviewedManually:true,spellSelections:{'known-spells':[spell('charm-person'),spell('hellish-rebuke')]}}));
    assert.equal(partial.status,200,await partial.clone().text());
    const partialReview=(await partial.json()).multiclassEntry.review.classLearning;
    assert.deepEqual(partialReview[0],{kind:'cantrips',choices:[],warnings:['choice-count']});
    const final=owner.exportActive('with-multiclass');
    assert.equal(final.schemaVersion,11);
    assert.equal(final.classSchemaVersion,6);
    const backup=filename+'.review.sqlite';
    extraClosers.push(()=>rmSync(backup,{force:true}));
    await store.backup(backup);
    assert.throws(()=>openStore(backup,{classAdvancement:true}),{status:409});
    const readBackup=openStore(backup,options);
    try{
      const restored=readBackup.forUser(user,windowName).exportActive('with-multiclass');
      assert.deepEqual(restored,{...final,game:{...final.game,exportedAt:restored.game.exportedAt}});
    }finally{readBackup.close();}
  });

  await t.test('entering Wizard grants the separate initial book and cantrip choices',async()=>{
    const sourceHero=owner.read().context.characterId;
    const mageBookGame=structuredClone(game);
    mageBookGame.characterSheet.level=6;
    const mageBook=multiclassTransferPackage(mageBookGame,{classes:[
      {key:'ranger-origin',classId:'ranger',manualName:null,level:6,confirmed:1},
    ],firstClassKey:'ranger-origin',events:[],feats:[],spells:[
      {catalogId:alarm,classKey:'ranger-origin',sourceKey:'ranger-alarm',state:'known'},
    ]});
    const newHero=owner.importActive(change(owner,{destination:'new-campaign',file:mageBook}));
    assert.notEqual(newHero.context.characterId,sourceHero);
    const {plan}=await (await request({kind:'enter',classId:'wizard'})).json();
    assert.deepEqual(plan.spellChoices.bookChoice,
      {id:'wizard:1:spellbook-spells',kind:'spellbook-spells',count:6,required:true,maximumCircle:1});
    assert.equal(plan.spellChoices.learning[0].count,3);
    assert.ok(plan.spellChoices.bookOptions.options.every(row=>row.level===1));
    assert.equal(plan.spellChoices.bookOptions.options.find(row=>row.catalogId===alarm).alreadyInCabinet,true);
    const bookSelections=[alarm,...plan.spellChoices.bookOptions.options.filter(row=>row.catalogId!==alarm).slice(0,5).map(row=>row.catalogId)];
    const cantrips=plan.spellChoices.learning[0].options.slice(0,3).map(row=>row.catalogId);
    assert.equal(bookSelections.length,6);
    assert.equal(cantrips.length,3);
    const initialRequest=characterId=>change(owner,{version:1,characterId,classId:'wizard',
      hitPoints:{kind:'fixed'},selections:[],reviewedManually:true,bookSelections});
    const submit=payload=>fetch('http://127.0.0.1:'+app.address().port+'/api/class-advancement/multiclass-enter',{
      method:'POST',body:JSON.stringify(payload),headers:{'Content-Type':'application/json',Origin:publicOrigin,
        'X-Skaz-View':windowName,'X-Skaz-Identity':user,'X-Skaz-Client':'local-v1',Cookie:'__Host-skaz-session='+token},
    });
    const partial=await submit(initialRequest(newHero.context.characterId));
    assert.equal(partial.status,200,await partial.clone().text());
    assert.deepEqual((await partial.json()).multiclassEntry.review.classLearning,
      [{kind:'cantrips',choices:[],warnings:['choice-count']}]);
    const partialExport=owner.exportActive('with-multiclass');
    assert.equal(partialExport.schemaVersion,11);
    const missingChoice=structuredClone(partialExport);
    delete missingChoice.classGraph.eventReviews[0].review.classLearning;
    assert.throws(()=>owner.importActive(change(owner,{destination:'new-campaign',file:missingChoice})),{status:422});
    const fresh=owner.importActive(change(owner,{destination:'new-campaign',file:mageBook}));
    const command={...initialRequest(fresh.context.characterId),spellSelections:{cantrips}};
    assert.equal((await submit({...command,bookSelections:[...bookSelections,cantrips[0]]})).status,422);
    const response=await submit(command);
    assert.equal(response.status,200,await response.clone().text());
    const saved=await response.json(),review=saved.multiclassEntry.review;
    assert.equal(review.book.choices.length,6);
    assert.deepEqual(review.book.warnings,[]);
    assert.equal(review.classLearning[0].choices.length,3);
    assert.equal(saved.multiclassProfile.spellSources.filter(row=>row.catalogId===alarm).length,2);
    const exported=owner.exportActive('with-multiclass');
    assert.equal(exported.schemaVersion,11);
    assert.equal(exported.classSchemaVersion,6);
    assert.deepEqual((await (await submit(command)).json()).multiclassEntry.review,review);
    const downgraded={...exported,schemaVersion:9,classGraph:structuredClone(exported.classGraph)};
    delete downgraded.classGraph.eventReviews[0].review.classLearning;
    downgraded.classGraph.spells=downgraded.classGraph.spells.filter(row=>!row.sourceKey.startsWith('class-learned-v11-'));
    assert.throws(()=>owner.importActive(change(owner,{destination:'new-campaign',file:downgraded})),{status:422});

    mageBookGame.characterSheet.level=20;
    const maximum=multiclassTransferPackage(mageBookGame,{classes:[
      {key:'ranger-origin',classId:'ranger',manualName:null,level:20,confirmed:1},
    ],firstClassKey:'ranger-origin',events:[],feats:[],spells:[]});
    const maximumHero=owner.importActive(change(owner,{destination:'new-campaign',file:maximum}));
    const manualEntry={...initialRequest(maximumHero.context.characterId),hitPoints:{kind:'manual',maximum:60},agreedWithGm:true};
    const manualResponse=await submit(manualEntry);
    assert.equal(manualResponse.status,200,await manualResponse.clone().text());
    const manualSaved=await manualResponse.json();
    assert.equal(manualSaved.multiclassEntry.characterLevel,21);
    assert.equal(manualSaved.multiclassEntry.review.maximumAfter,60);
    assert.ok(manualSaved.multiclassEntry.review.warnings.includes('character-at-maximum'));
    assert.ok(manualSaved.multiclassEntry.review.book.warnings.includes('book-choice-unverified'));
    assert.equal(manualSaved.multiclassEntry.review.classLearning,undefined);
    const manualExport=owner.exportActive('with-multiclass');
    assert.equal(manualExport.schemaVersion,11);
    assert.equal(owner.importActive(change(owner,{destination:'new-campaign',file:manualExport})).characterSheet.level,21);
  });
  await t.test('entering and advancing Artificer uses verified 2014 cantrips and separate class origins',async()=>{
    assert.deepEqual([[0,1],[2,3],[8,9],[9,10],[12,13],[13,14],[14,15]].map(([before,after])=>
      classLearningRules('artificer',{before,after})[0]?.count??0),[2,0,0,1,0,1,0]);
    const oldCantrip=spell('fire-bolt'),unconfirmedForClass=spell('eldritch-blast');
    for(const catalogId of [oldCantrip,unconfirmedForClass]){
      owner.setSpell(change(owner,{characterId:owner.read().context.characterId,catalogId,status:'known'}));
    }
    const base=owner.exportActive('with-multiclass').game;
    base.characterSheet.level=6;
    const file=multiclassTransferPackage(base,{classes:[
      {key:'wizard-origin',classId:'wizard',manualName:null,level:6,confirmed:1},
    ],firstClassKey:'wizard-origin',events:[],feats:[],spells:[
      {catalogId:oldCantrip,classKey:'wizard-origin',sourceKey:'wizard-fire-bolt',state:'known'},
    ]});
    const {context:{characterId}}=owner.importActive(change(owner,{destination:'new-campaign',file}));
    const post=(path,input)=>fetch('http://127.0.0.1:'+app.address().port+'/api/class-advancement/'+path,{
      method:'POST',body:JSON.stringify(input),headers:{'Content-Type':'application/json',Origin:publicOrigin,
        'X-Skaz-View':windowName,'X-Skaz-Identity':user,'X-Skaz-Client':'local-v1',Cookie:'__Host-skaz-session='+token},
    });
    const readPlan=async selection=>{
      const response=await request(selection);
      assert.equal(response.status,200,await response.clone().text());
      return (await response.json()).plan;
    };
    const plan=await readPlan({kind:'enter',classId:'artificer'});
    assert.equal(plan.spellChoices.replacement,undefined);
    assert.equal(plan.spellcasting.after.classCircles.artificer,1);
    const [offer]=plan.spellChoices.learning;
    assert.equal(offer.scope,'artificer-2014');
    assert.equal(offer.count,2);
    assert.equal(offer.maximumCircle,0);
    assert.equal(offer.options.find(row=>row.catalogId===oldCantrip).alreadyInCabinet,true);
    assert.ok(offer.options.length>2&&offer.options.every(row=>row.level===0));
    assert.ok(!offer.options.some(row=>row.catalogId===unconfirmedForClass));
    const second=offer.options.find(row=>row.catalogId!==oldCantrip).catalogId;
    const enter=change(owner,{version:1,characterId,classId:'artificer',hitPoints:{kind:'fixed'},
      selections:[],reviewedManually:true,spellSelections:{cantrips:[oldCantrip,second]}});
    const result=await post('multiclass-enter',enter);
    assert.equal(result.status,200,await result.clone().text());
    const entered=await result.json(),classKey=entered.multiclassEntry.classKey;
    assert.equal(entered.multiclassEntry.review.classLearning[0].choices.length,2);
    assert.deepEqual(entered.multiclassEntry.review.classLearning[0].warnings,[]);
    const later=(await readPlan({kind:'raise',classKey})).spellChoices;
    assert.equal(later.learning,undefined);
    assert.equal(later.replacement.kind,'replace-cantrip');
    assert.ok(later.replacement.options.every(row=>row.level===0));
    assert.equal(later.replacement.fromOptions.length,2);
    const {sourceKey}=later.replacement.fromOptions.find(row=>row.catalogId===oldCantrip);
    const raise=change(owner,{version:1,characterId,classKey,hitPoints:{kind:'fixed'},choice:{kind:'manual'},reviewedManually:true,
      spellReplacement:{catalogId:oldCantrip,sourceKey,newCatalogId:unconfirmedForClass}});
    const rejected=await post('multiclass-raise',{...raise,spellReplacement:{...raise.spellReplacement,sourceKey:'wizard-fire-bolt'}});
    assert.equal(rejected.status,409);
    const replacement=await post('multiclass-raise',raise);
    assert.equal(replacement.status,200,await replacement.clone().text());
    const saved=await replacement.json();
    const [group]=saved.multiclassRaise.review.classLearning;
    assert.equal(group.kind,'replace-cantrip');
    assert.deepEqual(group.replaces,{catalogId:oldCantrip,sourceKey});
    assert.deepEqual(group.choices[0].warnings,['class-list-unconfirmed']);
    assert.deepEqual(saved.multiclassProfile.spellSources.filter(row=>row.catalogId===oldCantrip),[
      {catalogId:oldCantrip,sourceKey:'wizard-fire-bolt',classKey:'wizard-origin',state:'known'},
    ]);
    const replay=await (await post('multiclass-raise',raise)).json();
    assert.equal(replay.replayed,true);
    assert.deepEqual(replay.multiclassRaise.review.classLearning,[group]);
    const exported=owner.exportActive('with-multiclass');
    assert.equal(exported.schemaVersion,11);
    const forged=structuredClone(exported);
    forged.classGraph.eventReviews.find(row=>row.eventKey===raise.mutationId).review.classLearning[0].kind='replace-known-spell';
    assert.throws(()=>owner.importActive(change(owner,{destination:'new-campaign',file:forged})),{status:422});
    const priorEvidence=structuredClone(exported);
    const originalReview=priorEvidence.classGraph.eventReviews.find(row=>row.eventKey===enter.mutationId).review;
    originalReview.classLearning[0].choices.find(choice=>choice.catalogId===second).warnings.push('class-list-unconfirmed');
    const restored=owner.importActive(change(owner,{destination:'new-campaign',file:priorEvidence}));
    assert.deepEqual(restored.multiclassProfile.spellSources,saved.multiclassProfile.spellSources);
    assert.deepEqual(owner.exportActive('with-multiclass').classGraph.eventReviews,priorEvidence.classGraph.eventReviews);
  });
});

test('protected profile and advancement preview share class-only combat feature facts',async t=>{
  const {store}=temporaryStore(t,{...options,multiclassWrites:true});
  configure(store);
  const user='synthetic-reader-owner';
  const owner=store.forUser(user,windowName,{write:true});
  const base=owner.exportActive(16);
  base.characterStats.armorClass=0;
  base.characterStats.abilities={...base.characterStats.abilities,dex:18,con:14,wis:16};
  const armorPack=JSON.parse(readFileSync(new URL('../catalog/srd51-ordinary-armor.json',import.meta.url),'utf8'));
  store.catalog.importEntries(armorPack,{apply:true});
  const token=randomUUID().replaceAll('-','').repeat(2);
  const authenticate=value=>value===token?user:null,publicOrigin='https://multiclass-combat.invalid';
  const app=createApp(store,{publicOrigin,individualWrites:true,classAdvancement:true,
    sessions:{authenticate,check:authenticate,login(){},logout(){}}});
  await new Promise((resolve,reject)=>{
    app.once('error',reject); app.listen(0,'127.0.0.1',resolve);
  });
  t.after(async()=>{
    app.closeAllConnections();
    await new Promise(resolve=>app.close(resolve));
  });
  const request=(path,authenticated=true)=>fetch('http://127.0.0.1:'+app.address().port+'/api/'+path,{
    headers:{Origin:publicOrigin,'X-Skaz-View':windowName,'X-Skaz-Identity':user,'X-Skaz-Client':'local-v1',
      ...(authenticated?{Cookie:'__Host-skaz-session='+token}:{})},
  });
  const make=(rows,firstClassKey=null)=>{
    const classes=rows.map(([classId,level])=>({key:classId+'-origin',classId,manualName:null,level,confirmed:1}));
    const file=multiclassTransferPackage({...base,characterSheet:{...base.characterSheet,level:classes.reduce((n,row)=>n+row.level,0)}},
      {classes,firstClassKey,events:[],feats:[],spells:[]});
    return owner.importActive(change(owner,{destination:'new-campaign',file}));
  };
  const reviewed=async(snapshot,selection)=>{
    const params=new URLSearchParams({version:'1',characterId:snapshot.context.characterId,
      expectedRevision:String(snapshot.revision),...selection});
    const result=await request('class-advancement/multiclass-plan?'+params);
    assert.equal(result.status,200,await result.clone().text());
    return (await result.json()).plan.features;
  };

  const priest=make([['cleric',5],['paladin',4]]);
  const divinity=await reviewed(priest,{kind:'raise',classKey:'cleric-origin'});
  assert.deepEqual(divinity.before.channelDivinity,{maximum:1,effectClassIds:['cleric','paladin']});
  assert.deepEqual(divinity.after.channelDivinity,{maximum:2,effectClassIds:['cleric','paladin']});

  const soldier=make([['fighter',10],['ranger',5]]);
  const read=await request('workspace');
  assert.equal(read.status,200,await read.clone().text());
  const snapshot=await read.json();
  const attacks=await reviewed(soldier,{kind:'raise',classKey:'fighter-origin'});
  assert.deepEqual(snapshot.multiclassProfile.features,attacks.before);
  assert.equal(snapshot.characterStats.armorClass,0);
  assert.equal(attacks.before.attackAction.standard.extraAttackLimit,2);
  assert.equal(attacks.after.attackAction.standard.extraAttackLimit,3);
  assert.deepEqual(attacks.after.attackAction.standard.options,[{source:'fighter',attacks:3},{source:'ranger',attacks:2}]);
  assert.equal(attacks.after.attackAction.oneWeapon.extraAttackLimit,1);
  assert.equal(owner.read().revision,soldier.revision);

  const warrior=make([['fighter',10],['wizard',6]]);
  const warriorResponse=await request('workspace');
  assert.equal(warriorResponse.status,200,await warriorResponse.clone().text());
  const warriorRecord=await warriorResponse.json();
  const warriorPlan=await reviewed(warrior,{kind:'raise',classKey:'fighter-origin'});
  const unreviewedWizard=[{classId:'wizard',code:'subclass-unverified'}];
  assert.deepEqual(warriorRecord.multiclassProfile.features,warriorPlan.before);
  assert.deepEqual(warriorPlan.before.attackAction.standard,{
    scope:'normal',extraAttackLimit:2,options:[{source:'fighter',attacks:2}],unknown:unreviewedWizard,
  });
  assert.deepEqual(warriorPlan.after.attackAction.standard,{
    scope:'normal',extraAttackLimit:3,options:[{source:'fighter',attacks:3}],unknown:unreviewedWizard,
  });
  assert.equal(warriorPlan.after.attackAction.oneWeapon.extraAttackLimit,1);
  assert.equal(owner.read().revision,warrior.revision);

  const manualOrder=make([['barbarian',3],['monk',2]]);
  assert.deepEqual(manualOrder.multiclassProfile.features.unarmoredDefense,{state:'unknown',classId:null});
  const rookie=make([['rogue',3]]);
  const enter=classId=>owner.enterMulticlass(change(owner,{version:1,characterId:rookie.context.characterId,
    classId,hitPoints:{kind:'fixed'},selections:[],reviewedManually:true}));
  enter('barbarian');
  const both=enter('monk');
  assert.deepEqual(both.multiclassProfile.features.unarmoredDefense,{state:'known',classId:'barbarian'});
  const mixed=owner.exportActive('with-multiclass');
  const monkRow=mixed.classGraph.classes.find(row=>row.classId==='monk');
  const oldEvent=mixed.classGraph.events.find(row=>row.classKey===monkRow.key);
  monkRow.key=oldEvent.classKey='legacy-monk-row';
  delete mixed.classGraph.eventReviews.find(row=>row.eventKey===oldEvent.key).review.entry;
  const mixedHistory=owner.importActive(change(owner,{destination:'new-campaign',file:mixed}));
  assert.deepEqual(mixedHistory.multiclassProfile.features.unarmoredDefense,{state:'unknown',classId:null});

  const knownOrder=make([['barbarian',3],['monk',2]],'monk-origin');
  assert.deepEqual(knownOrder.multiclassProfile.features.unarmoredDefense,{state:'known',classId:'monk'});
  const monk=make([['monk',2],['rogue',1]]);
  const entry=await reviewed(monk,{kind:'enter',classId:'barbarian'});
  assert.deepEqual(entry.after.unarmoredDefense,{state:'known',classId:'monk'});
  const joined=owner.enterMulticlass(change(owner,{version:1,characterId:monk.context.characterId,
    classId:'barbarian',hitPoints:{kind:'fixed'},selections:[],reviewedManually:true}));
  assert.deepEqual(joined.multiclassProfile.features.unarmoredDefense,entry.after.unarmoredDefense);
  const restored=owner.importActive(change(owner,{destination:'new-campaign',file:owner.exportActive('with-multiclass')}));
  assert.deepEqual(restored.multiclassProfile.features,joined.multiclassProfile.features);
  assert.equal(restored.characterStats.armorClass,0);
  assert.equal((await request('workspace',false)).status,401);

  const shield='srd51:2014:item:shield',medium='srd51:2014:item:breastplate',heavy='srd51:2014:item:chain-mail';
  const armorPlan=(fields={},authenticated=true)=>{
    const snapshot=owner.read();
    const params=new URLSearchParams({version:'1',characterId:snapshot.context.characterId,
      expectedRevision:String(snapshot.revision),...fields});
    return request('class-advancement/multiclass-armor-class?'+params,authenticated);
  };
  const armorAdd=catalogId=>owner.addInventory(change(owner,{characterId:owner.read().context.characterId,catalogId,quantity:1}));
  assert.equal((await armorPlan({armorId:'',shieldId:shield})).status,409);
  assert.equal((await armorPlan({method:'custom'})).status,422);
  assert.equal((await armorPlan({armorId:'',shieldId:''},false)).status,401);
  const empty=await armorPlan({armorId:'',shieldId:'',method:'monk'});
  assert.equal(empty.status,200,await empty.clone().text());
  const monkFree=await empty.json();
  assert.deepEqual(monkFree.equipment,{armorId:null,shieldId:null});
  assert.deepEqual(monkFree.plan,{options:[{method:'standard',value:14},{method:'monk',value:17}],
    reason:null,manualValue:0,calculatedValue:17,effectiveValue:0});
  const unknown=await (await armorPlan({shieldId:''})).json();
  assert.deepEqual(unknown.equipment,{shieldId:null});
  assert.equal(unknown.plan.reason,'equipment-unconfirmed');
  armorAdd(shield);
  const monkShield=await (await armorPlan({armorId:'',shieldId:shield,method:'monk'})).json();
  assert.deepEqual(monkShield.plan.options,[{method:'standard',value:16}]);
  assert.equal(monkShield.plan.reason,'armor-method-unavailable');
  assert.equal(monkShield.plan.effectiveValue,0);

  make([['barbarian',3],['monk',2]],'barbarian-origin');
  for(const id of [shield,medium,heavy])armorAdd(id);
  const before=owner.read();
  const barbarianShield=await (await armorPlan({armorId:'',shieldId:shield,method:'barbarian'})).json();
  assert.deepEqual(barbarianShield.plan.options,[{method:'standard',value:16},{method:'barbarian',value:18}]);
  assert.equal(barbarianShield.plan.calculatedValue,18);
  for(const armorId of [medium,heavy]){
    const armored=await (await armorPlan({armorId,shieldId:shield})).json();
    assert.deepEqual(armored.plan.options,[{method:'standard',value:18}]);
    assert.equal(armored.plan.calculatedValue,18);
  }
  const wrongKind=await (await armorPlan({armorId:shield,shieldId:shield})).json();
  assert.equal(wrongKind.plan.reason,'equipment-unconfirmed');
  assert.equal(wrongKind.plan.effectiveValue,0);
  assert.equal((await armorPlan({armorId:medium,shieldId:shield,expectedRevision:String(before.revision-1)})).status,409);
  assert.deepEqual(owner.read(),before);
});

test('the standard reader keeps class and sheet on one WAL revision while another connection commits', t => {
  const {store,writer} = temporaryStore(t);
  const {first} = configure(store);
  seedGraph(writer,first.characterId);

  let armed = false;
  let checks = 0;
  let committed = false;
  const reader = store.forUser('synthetic-reader-owner',windowName,{guard:() => {
    if (!armed || ++checks !== 2) return;
    writer.exec('BEGIN IMMEDIATE');
    try {
      writer.prepare('UPDATE multiclass_classes SET class_level=4 WHERE character_id=? AND class_key=?').run(first.characterId,'owner-wizard');
      writer.prepare('UPDATE character_sheets SET sheet_json=? WHERE character_id=?').run(JSON.stringify(sheet(7)),first.characterId);
      writer.prepare('UPDATE workspace SET revision=revision+1 WHERE id=1').run();
      writer.exec('COMMIT');
      committed=true;
    } catch (error) {
      writer.exec('ROLLBACK');
      throw error;
    }
  }});
  const old = reader.read();
  armed=true;
  const during = reader.multiclassPlan(planRequest(old));
  armed=false;
  assert.equal(committed,true);
  assert.equal(during.revision,old.revision);
  assert.deepEqual(during.plan.characterLevel,{before:6,after:7});
  assert.deepEqual(during.plan.classLevel,{before:3,after:4});
  assert.throws(() => reader.multiclassPlan(planRequest(old)),{status:409});
  const fresh = reader.read();
  const after = reader.multiclassPlan(planRequest(fresh));
  assert.equal(fresh.revision,old.revision+1);
  assert.deepEqual(after.plan.characterLevel,{before:7,after:8});
  assert.deepEqual(after.plan.classLevel,{before:4,after:5});
  assert.deepEqual(writer.prepare('PRAGMA foreign_key_check').all(),[]);
});

test('legacy exports preserve every standalone graph anchor even with the reader off', t => {
  const {store,writer,filename,extraClosers}=temporaryStore(t);
  const {first,other}=configure(store);
  const oldMode=openStore(filename,{classAdvancement:true});
  extraClosers.push(()=>oldMode.close());
  const owner=oldMode.forUser('synthetic-reader-owner',windowName);
  const otherReader=oldMode.forUser('synthetic-reader-other',windowName);
  assert.equal(owner.exportActive(16).schemaVersion,16);
  writer.prepare('INSERT INTO multiclass_slot_bindings VALUES (?,?,?,?)').run(first.characterId,'pact',2,'standalone-counter');
  assert.throws(()=>owner.exportActive(16),{status:409});
  assert.throws(()=>store.exportActive(16),{status:409});
  assert.equal(otherReader.read().context.characterId,other.characterId);
  assert.equal(otherReader.exportActive(16).schemaVersion,16);
  writer.prepare('DELETE FROM multiclass_slot_bindings WHERE character_id=?').run(first.characterId);
  writer.prepare('INSERT INTO multiclass_origin VALUES (?,NULL)').run(first.characterId);
  assert.throws(()=>owner.exportActive(16),{status:409});
  writer.prepare('DELETE FROM multiclass_origin WHERE character_id=?').run(first.characterId);
  seedGraph(writer,first.characterId);
  assert.throws(()=>owner.exportActive(16),{status:409});
});

test('unsupported saved class with a subclass keeps the manual path', t => {
  const {store,writer}=temporaryStore(t);
  const {first}=configure(store);
  writer.prepare('INSERT INTO multiclass_classes VALUES (?,?,?,?,?,?)')
    .run(first.characterId,'manual-class',null,'Ручной',6,0);
  writer.prepare('INSERT INTO multiclass_subclasses VALUES (?,?,?,?)')
    .run(first.characterId,'manual-class','fighter-champion','confirmed');
  const view=store.forUser('synthetic-reader-owner',windowName);
  const plan=view.multiclassPlan(planRequest(view.read(),{kind:'raise',classKey:'manual-class'}));
  assert.deepEqual(plan.plan,{mode:'manual',reason:'class-levels-unconfirmed'});
  assert.equal(Object.hasOwn(plan,'notices'),false);
});
