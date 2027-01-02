import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Casting from '../client/casting.js';
import { createApp } from '../server/app.mjs';
import { isReviewedCatalogEntry } from '../server/catalog.mjs';
import { previewClassSpellSourceStats } from '../server/multiclass-spell-origin.mjs';
import { applyArcaneRecovery, previewArcaneRecovery } from '../server/multiclass-arcane-recovery.mjs';
import { openStore } from '../server/store.mjs';
import { templateStats } from '../server/character-stats.mjs';
import { multiclassTransferPackage } from '../server/multiclass-transfer.mjs';
import { previewBoundMulticlassCastSlots, previewClassSpellCastCosts } from '../server/multiclass-cast-slots.mjs';

const classes = [{key: 'class-wizard', classId: 'wizard', level: 3, confirmed: 1}, {key: 'class-warlock', classId: 'warlock', level: 3, confirmed: 1}];
const bindings = [{pool: 'shared', circle: 2, counterId: 'shared-second'}, {pool: 'pact', circle: 2, counterId: 'pact-second'}];
const counters = [
  {id: 'shared-second', name: 'Обычные 2', current: 1, max: 2},
  {id: 'pact-second', name: 'Договор 2', current: 2, max: 2},
  {id: 'other-feature', name: 'Ручной ресурс', current: 4, max: 4},
];
const wizard = {id: 'srd51:2014:spell:web', classId: 'wizard', state: 'prepared'};
const warlock = {id: 'srd51:2014:spell:darkness', classId: 'warlock', state: 'known'};
const quote = (spell, current = counters, confirmedBindings = bindings) =>
  previewBoundMulticlassCastSlots({classes, spell: {...spell, circle: 2}, counters: current, confirmedBindings});

test('bindings use IDs, preserve zero and unknown, and never debit an unrelated manual counter', () => {
  const initial = quote(wizard);
  assert.deepEqual(initial.options.map(({pool, remaining, cost}) => [pool, remaining, cost?.counterId]), [
    ['shared', 1, 'shared-second'], ['pact', 2, 'pact-second'],
  ]);
  const zeroAndUnknown = quote(warlock, counters.map(counter => {
    if (counter.id === 'shared-second') return {...counter, current: 0};
    if (counter.id === 'pact-second') return {...counter, max: 3};
    return counter;
  }));
  assert.deepEqual(zeroAndUnknown.options.map(({availability, cost}) => [availability, cost]), [['spent', null], ['unknown', null]]);
  const oldCircle = quote(wizard, counters, [{...bindings[1], circle: 1}]);
  assert.equal(oldCircle.options.find(({pool}) => pool === 'pact').cost, null);
  const copiedName = quote(wizard, [{...counters[1], id: 'foreign-pact-id'}]);
  assert.equal(copiedName.options.find(({pool}) => pool === 'pact').cost, null);
  for (const ambiguous of [[bindings[0], {...bindings[1], counterId: 'shared-second'}], [bindings[0], bindings[0]]]) {
    const preview = quote(warlock, counters, ambiguous);
    assert.equal(preview.bindingNotice, 'counter-bindings-unconfirmed');
    assert.ok(preview.options.every(({cost}) => cost === null));
  }
  assert.equal(quote(wizard, [counters[0], counters[0]]).bindingNotice, 'counter-bindings-unconfirmed');
});

test('Arcane Recovery above the fifth circle is an explicit exception even within the Wizard budget',()=>{
  const arcane={id:'shared-sixth',name:'Обычные 6',current:0,max:1};
  const plan=previewArcaneRecovery({
    classes:[{...classes[0],level:17},classes[1]],counters:[arcane,counters[1]],
    confirmedBindings:[{pool:'shared',circle:6,counterId:arcane.id},bindings[1]],day:1,
  });
  assert.equal(plan.budget,9);
  assert.deepEqual(plan.options,[{circle:6,counterId:arcane.id,remaining:0,recoverable:1,standard:false}]);
  const except=applyArcaneRecovery(plan,{day:1,slots:[{counterId:arcane.id,count:1}],agreedWithGm:false},'synthetic-recovery');
  assert.deepEqual(except.warnings,['circle-above-five']);
  assert.deepEqual(except.slots,[{counterId:arcane.id,circle:6,before:0,after:1,maximum:1}]);
});

test('protected casts and rests use independent pools through the ordinary resource routes', async t => {
  const folder=mkdtempSync(join(tmpdir(),'skaz-multiclass-cast-rest-'));
  const filename=join(folder,'fixture.sqlite'),backupFile=join(folder,'recovery-copy.sqlite');
  const store=openStore(filename,{classAdvancement:true,multiclassRead:true,multiclassWrites:true});
  const sqlite=new DatabaseSync(filename);
  t.after(()=>{
    sqlite.close();
    store.close();
    for(const path of [filename,backupFile])for(const suffix of ['','-wal','-shm','-journal'])rmSync(path+suffix,{force:true});
    rmdirSync(folder);
  });
  store.catalog.installBundled({version: store.catalog.previewBundled().version});
  const context = store.read().context;
  const command = (view, fields) => ({mutationId: randomUUID(), expectedRevision: view.read().revision, ...fields});
  store.saveCharacterSheet(command(store, {characterId: context.characterId, sheet: {
    ruleset: '5e-2014', ancestry: '', className: 'Волшебник 3 / Колдун 3', subclass: '', level: 6, counters,
  }}));
  store.saveCharacterStats(command(store,{characterId:context.characterId,
    stats:{...templateStats,abilities:{...templateStats.abilities,int:14,cha:18}}}));
  for (const spell of [wizard, warlock]) {
    const entry = store.catalog.lookup(new URLSearchParams({id: spell.id})).entry;
    assert.ok(isReviewedCatalogEntry(entry));
    assert.equal(entry.spell.level, 2);
    store.setSpell(command(store, {characterId: context.characterId, catalogId: spell.id, status: spell.state}));
  }

  const ownerId = 'synthetic-slot-owner', otherId = 'synthetic-slot-observer';
  store.access.apply({action: 'bootstrap-owner', userId: ownerId, displayName: 'Owner', campaignId: context.campaignId, characterId: context.characterId});
  store.access.apply({action: 'create-user', userId: otherId, displayName: 'Observer'});
  store.access.apply({action: 'set-member', userId: otherId, campaignId: context.campaignId, role: 'player'});
  store.access.apply({action: 'grant-character', userId: otherId, campaignId: context.campaignId, characterId: context.characterId});
  const view = store.forUser(ownerId, 'synthetic-slot-window', {write: true});
  const spells = [wizard,warlock].map(row=>({sourceKey:'source-'+row.classId,classKey:'class-'+row.classId,
    catalogId:row.id,state:row.state}));
  const portable=multiclassTransferPackage(view.exportActive(16),{
    classes:classes.map(row=>({...row,manualName:null})),
    firstClassKey:null,events:[],feats:[],spells,
  });
  const active=view.importActive(command(view,{destination:'new-campaign',file:portable})).context;
  const ownerToken = randomUUID().replaceAll('-', '').repeat(2);
  const otherToken = randomUUID().replaceAll('-', '').repeat(2);
  const authenticate = token => token === ownerToken ? ownerId : token === otherToken ? otherId : null;
  const origin = 'https://multiclass-cast.invalid';
  const app = createApp(store, {individualWrites: true, publicOrigin: origin, classAdvancement:true,
    sessions: {login(){}, logout(){}, authenticate, check: authenticate}});
  await new Promise((resolve, reject) => {
    app.once('error', reject);
    app.listen(0, '127.0.0.1', resolve);
  });
  t.after(async () => {
    app.closeAllConnections();
    await new Promise(resolve => app.close(resolve));
  });
  const request=(path,body,user=ownerId)=>fetch('http://127.0.0.1:'+app.address().port+'/api/'+
    (/^(?:class-advancement|export|import)\//u.test(path)?path:'resources/'+path), {
    method: body?'POST':'GET', ...(body?{body:JSON.stringify(body)}:{}),
    headers: {Origin: origin, 'Content-Type': 'application/json',
      'X-Skaz-View': 'synthetic-slot-window', 'X-Skaz-Identity': user, 'X-Skaz-Client': 'local-v1',
      Cookie: '__Host-skaz-session=' + (user === ownerId ? ownerToken : otherToken)},
  });
  await t.test('binds only distinct current counters and writes no balance before confirmation',async()=>{
    const operation='class-advancement/multiclass-slot-binding';
    const bind=fields=>command(view,{version:1,characterId:active.characterId,...fields});
    const before=view.read(),shared=bind(bindings[0]);
    const choices=before.multiclassProfile.slotChoices;
    assert.deepEqual(choices.map(row=>[row.pool,row.circle,row.maximum,row.counterIds.slice().sort()]),[
      ['shared',1,4,['other-feature']],['shared',2,2,['pact-second','shared-second']],['pact',2,2,['pact-second','shared-second']]
    ]);
    assert.deepEqual(before.multiclassProfile.slotBindings,[]);
    assert.equal((await request(operation,shared,otherId)).status,409);
    assert.equal((await request(operation,{...shared,counterId:'foreign-counter'})).status,409);
    sqlite.exec("CREATE TRIGGER stop_slot_binding BEFORE INSERT ON user_changes BEGIN SELECT RAISE(ABORT,'synthetic binding failure'); END");
    assert.equal((await request(operation,shared)).status,500);
    assert.deepEqual(view.read(),before);
    sqlite.exec('DROP TRIGGER stop_slot_binding');
    const changed=await request(operation,shared);
    assert.equal(changed.status,200,await changed.clone().text());
    assert.deepEqual((await changed.json()).multiclassSlotBinding,{version:1,mutationId:shared.mutationId,...bindings[0]});
    assert.equal((await request(operation,{...shared,circle:1})).status,409);
    const linked=view.read().multiclassProfile.slotChoices;
    assert.deepEqual(linked.find(row=>row.pool==='shared'&&row.circle===2),{...bindings[0],maximum:2,counterIds:[]});
    assert.deepEqual(linked.find(row=>row.pool==='pact').counterIds,['pact-second']);
    const duplicate=bind({...bindings[1],counterId:shared.counterId});
    assert.equal((await request(operation,duplicate)).status,409);
    const wrong=bind({pool:'pact',circle:1,counterId:'other-feature'});
    const savedWrong=await (await request(operation,wrong)).json();
    assert.deepEqual(savedWrong.multiclassProfile.slotWarnings,[
      {pool:'pact',circle:1,counterId:'other-feature',code:'slot-not-in-current-pool'},
    ]);
    const unlink=bind({pool:wrong.pool,circle:wrong.circle,counterId:null});
    assert.equal((await request(operation,unlink)).status,200);
    const pact=bind(bindings[1]);
    assert.equal((await request(operation,pact)).status,200);
    const credited=view.read();
    assert.equal((await (await request(operation,shared)).json()).replayed,true);
    assert.equal(view.read().revision,credited.revision);
    assert.deepEqual(credited.characterSheet,before.characterSheet);
    assert.deepEqual(credited.state,before.state);
    assert.equal(view.exportActive('with-multiclass').schemaVersion,4);
    assert.throws(()=>view.saveCharacterSheet(command(view,{characterId:active.characterId,sheet:{
      ...credited.characterSheet,counters:credited.characterSheet.counters.filter(row=>row.id!=='shared-second'),
    }})),{status:409});
    view.saveCharacterSheet(command(view,{characterId:active.characterId,sheet:{...credited.characterSheet,
      counters:credited.characterSheet.counters.map(row=>row.id==='shared-second'?{...row,current:2,max:3}:row)}}));
    const quote=view.read().multiclassProfile.slotChoices.find(row=>row.counterId==='shared-second').adjustment;
    assert.deepEqual(quote,{mode:'preserve-spent',spent:1,before:{current:2,maximum:3},after:{current:1,maximum:2}});
    const reconcile=bind({...bindings[0],preserveSpent:true});
    const oldRevision={...reconcile,expectedRevision:credited.revision,mutationId:randomUUID()};
    assert.equal((await request(operation,oldRevision)).status,409);
    assert.equal(view.read().revision,reconcile.expectedRevision);
    assert.equal((await request(operation,reconcile,otherId)).status,409);
    const repaired=await request(operation,reconcile);
    assert.equal(repaired.status,200,await repaired.clone().text());
    assert.deepEqual((await repaired.json()).multiclassSlotBinding.balance,
      {before:{current:2,maximum:3},after:{current:1,maximum:2}});
    assert.deepEqual(view.read().characterSheet,credited.characterSheet);
    const replay=await (await request(operation,reconcile)).json();
    assert.equal(replay.replayed,true);
    assert.deepEqual(replay.multiclassSlotBinding.balance,{before:quote.before,after:quote.after});
    assert.equal(view.read().revision,reconcile.expectedRevision+1);
    assert.equal(view.read().multiclassProfile.slotChoices.some(row=>row.adjustment),false);
  });
  for (const [spell, wantedPool] of [[wizard, 'pact'], [warlock, 'shared']]) {
    const before = view.read();
    const snapshot = {...before, spellbook: view.spellbook().entries};
    const spellEntry = snapshot.spellbook.find(row => row.catalogId === spell.id).entry;
    const sources = [wizard, warlock].map(row => ({key: 'source-' + row.classId, classKey: 'class-' + row.classId,
      catalogId: row.id, confirmed: 1, state: row.state}));
    const checkedInput = {classes, characterLevel: before.characterSheet.level, sources, sourceKey: 'source-' + spell.classId,
      spellEntry, counters: before.characterSheet.counters, confirmedBindings: bindings};
    const forecast = previewClassSpellCastCosts(checkedInput);
    assert.equal(forecast.classKey, 'class-' + spell.classId);
    const wrongSource = spell === wizard ? 'source-warlock' : 'source-wizard';
    assert.equal(previewClassSpellCastCosts({...checkedInput, sourceKey: wrongSource}).notice, 'castable-class-source-unconfirmed');
    const changedCard = {...spellEntry, text: spellEntry.text + ' Личная версия.'};
    assert.equal(previewClassSpellCastCosts({...checkedInput, spellEntry: changedCard}).notice, 'spell-card-unconfirmed');
    const params=new URLSearchParams({version:'1',characterId:active.characterId,
      expectedRevision:String(before.revision),catalogId:spell.id,sourceKey:checkedInput.sourceKey});
    const quoted=await request('multiclass-cast?'+params);
    assert.equal(quoted.status,200,await quoted.clone().text());
    assert.match(quoted.headers.get('cache-control'),/no-store/);
    const quote=await quoted.json();
    assert.deepEqual(quote.plan,forecast);
    assert.equal(quote.source.ability,spell.classId==='wizard'?'int':'cha');
    assert.equal(quote.source.dc,spell.classId==='wizard'?13:15);
    assert.equal(quote.source.attack,spell.classId==='wizard'?5:7);
    assert.deepEqual(before.multiclassProfile.spellSources,portable.classGraph.spells);
    assert.deepEqual(before.multiclassProfile.slotBindings,[...bindings].reverse());
    const wrongQuote=await request('multiclass-cast?'+new URLSearchParams({...Object.fromEntries(params),sourceKey:wrongSource}));
    assert.equal((await wrongQuote.json()).plan.notice,'castable-class-source-unconfirmed');
    const fremd=await request('multiclass-cast?'+params,undefined,otherId);
    assert.equal(fremd.status,409);
    const options = quote.plan.options;
    const cost = options.find(option => option.pool === wantedPool).cost;
    const cast = Casting.prepare(snapshot, spell.id, cost);
    const input = command(view, {context:active,
      resource:{kind:'cast',operation:'cast',command:cast,classSource:checkedInput.sourceKey},
      delta:1,before:cast.before,maximum:cast.maximum});
    const unrelatedCost={kind:'counter',counterId:'other-feature',level:2};
    const unrelatedCast=Casting.prepare(snapshot,spell.id,unrelatedCost);
    const unrelated={...input,resource:{...input.resource,command:unrelatedCast},
      before:unrelatedCast.before,maximum:unrelatedCast.maximum};
    assert.equal((await request('change',unrelated)).status,409);
    assert.equal((await request('change',{...input,resource:{...input.resource,classSource:wrongSource}})).status,409);
    assert.deepEqual(view.read().characterSheet.counters,before.characterSheet.counters);
    const response = await request('change', input);
    assert.equal(response.status, 200, await response.clone().text());
    const saved = await response.json();
    assert.deepEqual(saved.resourceReceipt.casting.cost,cost);
    assert.deepEqual(saved.resourceReceipt.castingOrigin,{source:quote.source,pool:wantedPool,circle:2});
    const staleQuote=await request('multiclass-cast?'+params);
    assert.equal(staleQuote.status,409);
    assert.equal(saved.revision, before.revision + 1);
    assert.deepEqual(saved.characterSheet.counters, before.characterSheet.counters.map(counter =>
      counter.id === cost.counterId ? {...counter, current: counter.current - 1} : counter));

    const replay = await request('change', input);
    assert.equal(replay.status, 200);
    assert.equal((await replay.json()).replayed, true);
    assert.equal(view.read().revision, saved.revision);
    assert.equal((await request('change', input, otherId)).status, 404);
    assert.equal((await request('change', {...input, mutationId: randomUUID()})).status, 409);

    const otherCounter = options.find(option => option.cost && option.pool !== wantedPool).cost;
    const forged = structuredClone(input);
    forged.resource.command.cost = otherCounter;
    assert.equal((await request('change', forged)).status, 409);
    assert.deepEqual(view.read().characterSheet.counters, saved.characterSheet.counters);

    const undo=await request('undo',command(view,{characterId:active.characterId,targetMutationId:input.mutationId}));
    assert.equal(undo.status, 200);
    assert.deepEqual(view.read().characterSheet.counters, before.characterSheet.counters);
    assert.equal(view.read().state.concentration, before.state.concentration);
  }

  await t.test('a confirmed Wizard ritual from the book uses no shared or Pact slot',async()=>{
    const catalogId='srd51:2014:spell:detect-magic';
    const bind=fields=>view.saveMulticlassSpellSource(command(view,{version:1,characterId:active.characterId,catalogId,
      sourceKey:null,...fields})).multiclassSpellSource.sourceKey;
    const sourceKey=bind({classKey:'class-wizard',state:'book'});
    const wrongSource=bind({classKey:'class-warlock',state:'known'});
    const before=view.read();
    const params=new URLSearchParams({version:'1',characterId:active.characterId,expectedRevision:String(before.revision),
      catalogId,sourceKey});
    const forecast=(query,user)=>request('multiclass-cast?'+query,undefined,user);
    const ordinary=await forecast(params);
    assert.equal((await ordinary.json()).plan.mode,'manual');
    params.set('mode','ritual');
    assert.equal((await forecast(params,otherId)).status,409);
    const wrong=new URLSearchParams(params);
    wrong.set('sourceKey',wrongSource);
    assert.equal((await (await forecast(wrong)).json()).plan.mode,'manual');
    const withoutTag=new URLSearchParams(params);
    withoutTag.set('catalogId',wizard.id);
    withoutTag.set('sourceKey','source-wizard');
    assert.equal((await (await forecast(withoutTag)).json()).plan.notice,'class-ritual-unconfirmed');
    const extra=new URLSearchParams(params);
    extra.append('mode','ritual');
    assert.equal((await forecast(extra)).status,422);
    const quotation=await forecast(params);
    assert.equal(quotation.status,200,await quotation.clone().text());
    const quote=await quotation.json();
    assert.deepEqual(quote.plan,{mode:'ritual',notice:null,options:[],sourceKey,classKey:'class-wizard',
      ritual:{extraMinutes:10,cost:{kind:'ritual',level:1}}});
    assert.equal(quote.source.ability,'int');
    const card=before.spellbook.find(row=>row.catalogId===catalogId).entry;
    const ritualClasses=[
      {key:'class-bard',classId:'bard',level:2,confirmed:1},
      {key:'class-cleric',classId:'cleric',level:3,confirmed:1},
      {key:'class-druid',classId:'druid',level:4,confirmed:1},
      {key:'class-paladin',classId:'paladin',level:2,confirmed:1},
    ];
    const abilityScores={cha:16,wis:18};
    const matrix=[
      ['bard','known','cha',15],
      ['bard','book',null,null],
      ['cleric','known',null,null],
      ['cleric','prepared','wis',16],
      ['cleric','always-prepared','wis',16],
      ['druid','known',null,null],
      ['druid','prepared','wis',16],
      ['druid','book',null,null],
      ['paladin','prepared',null,null],
    ];
    for(const [classId,state,ability,dc] of matrix){
      const selection={classes:ritualClasses,characterLevel:11,catalogId,sourceKey:'source-check',ritual:true,
        sources:[{key:'source-check',classKey:'class-'+classId,catalogId,state,confirmed:1},
          {key:'other-class',classKey:'class-cleric',catalogId,state:'prepared',confirmed:1}]};
      const forecast=previewClassSpellCastCosts({...selection,spellEntry:card});
      const stats=previewClassSpellSourceStats({...selection,abilityScores});
      if(!ability){
        assert.equal(forecast.mode,'manual',classId+' '+state);
        assert.equal(stats,null);
      }else{
        assert.equal(forecast.mode,'ritual',classId+' '+state);
        assert.deepEqual(forecast.ritual,{extraMinutes:10,cost:{kind:'ritual',level:1}});
        assert.equal(stats.ability,ability);
        assert.equal(stats.dc,dc);
      }
    }
    assert.equal(previewClassSpellCastCosts({classes,characterLevel:6,sourceKey,ritual:true,
      sources:[{key:sourceKey,classKey:'class-wizard',catalogId,state:'book',confirmed:1}],
      spellEntry:{...card,text:card.text+' Личная редакция.'}}).notice,'spell-card-unconfirmed');
    const cast=Casting.prepare(before,catalogId,quote.plan.ritual.cost);
    const input=command(view,{context:active,resource:{kind:'cast',operation:'cast',command:cast,classSource:sourceKey},
      delta:1,before:cast.before,maximum:cast.maximum});
    const withoutProof=structuredClone(input);
    delete withoutProof.resource.classSource;
    assert.equal((await request('change',withoutProof)).status,422);
    assert.equal((await request('change',{...input,resource:{...input.resource,classSource:wrongSource}})).status,409);
    const forged=structuredClone(input);
    forged.resource.command.cost.level=2;
    assert.equal((await request('change',forged)).status,409);
    sqlite.exec("CREATE TRIGGER stop_ritual BEFORE INSERT ON user_changes BEGIN SELECT RAISE(ABORT,'synthetic ritual failure'); END");
    assert.equal((await request('change',input)).status,500);
    assert.deepEqual(view.read(),before);
    sqlite.exec('DROP TRIGGER stop_ritual');
    const completed=await request('change',input);
    assert.equal(completed.status,200,await completed.clone().text());
    const saved=await completed.json();
    assert.deepEqual(saved.resourceReceipt.castingOrigin,{source:quote.source,pool:null,circle:1,mode:'ritual'});
    assert.equal(saved.resourceReceipt.casting.cost,null);
    assert.deepEqual(saved.resourceReceipt.resource,input.resource);
    const stored=JSON.parse(sqlite.prepare('SELECT data_json FROM resource_changes WHERE mutation_id=?').get(input.mutationId).data_json);
    assert.equal(stored.resource.command.cost,null);
    assert.deepEqual(stored.castingOrigin,saved.resourceReceipt.castingOrigin);
    assert.deepEqual(saved.characterSheet.counters,before.characterSheet.counters);
    assert.equal(saved.state.concentration,card.name.ru);
    const replay=await (await request('change',input)).json();
    assert.equal(replay.replayed,true);
    assert.deepEqual(replay.resourceReceipt,saved.resourceReceipt);
    const undo=await request('undo',command(view,{characterId:active.characterId,targetMutationId:input.mutationId}));
    assert.equal(undo.status,200,await undo.clone().text());
    assert.deepEqual(view.read().characterSheet.counters,before.characterSheet.counters);
    assert.deepEqual(view.read().state,before.state);
    view.saveMulticlassSpellSource(command(view,{version:1,characterId:active.characterId,catalogId,
      classKey:'class-wizard',sourceKey,state:'known'}));
    params.set('expectedRevision',String(view.read().revision));
    assert.equal((await (await forecast(params)).json()).plan.mode,'ritual');
    params.delete('mode');
    assert.equal((await (await forecast(params)).json()).plan.notice,'class-spell-not-prepared');
  });

  await t.test('short restore touches only pact, long restore touches both, and late failure leaves no trace',async()=>{
    const spendPact=()=>view.changeCharacterCounter(command(view,{characterId:active.characterId,counterId:'pact-second',delta:-1}));
    spendPact();
    const before=view.read(),makeRest=kind=>command(view,{version:1,characterId:active.characterId,rest:kind});
    const short=makeRest('short-rest'),long=makeRest('long-rest');
    const query=value=>{
      const {mutationId,...scope}=value;
      return 'multiclass-rest?'+new URLSearchParams(scope);
    };
    const shortForecast=await request(query(short));
    assert.equal(shortForecast.status,200);
    assert.deepEqual((await shortForecast.json()).plan.changes,[
      {pool:'pact',circle:2,counterId:'pact-second',before:1,after:2},
    ]);
    const longForecast=await request(query(long));
    assert.equal(longForecast.status,200);
    const longPlan=(await longForecast.json()).plan;
    assert.deepEqual(longPlan.changes.map(row=>row.pool),['shared','pact']);
    assert.deepEqual(longPlan.unresolved,[{pool:'shared',circle:1}]);
    assert.equal((await request('multiclass-rest',short,otherId)).status,409);
    sqlite.exec("CREATE TRIGGER stop_multiclass_rest BEFORE INSERT ON user_changes BEGIN SELECT RAISE(ABORT,'synthetic rest failure'); END");
    assert.equal((await request('multiclass-rest',short)).status,500);
    assert.deepEqual(view.read(),before);
    assert.equal(sqlite.prepare('SELECT 1 FROM character_sheet_changes WHERE mutation_id=?').get(short.mutationId),undefined);
    sqlite.exec('DROP TRIGGER stop_multiclass_rest');
    const restoredPact=await request('multiclass-rest',short);
    assert.equal(restoredPact.status,200,await restoredPact.clone().text());
    const pact=(await restoredPact.json()).multiclassRest;
    assert.deepEqual(pact,{mutationId:short.mutationId,rest:'short-rest',changes:[{counterId:'pact-second',before:1,after:2}]});
    assert.equal(view.read().characterSheet.counters.find(row=>row.id==='shared-second').current,1);
    assert.equal((await request('multiclass-rest',long)).status,409);
    spendPact();
    const restoredBoth=await request('multiclass-rest',makeRest('long-rest'));
    assert.equal(restoredBoth.status,200,await restoredBoth.clone().text());
    assert.deepEqual((await restoredBoth.json()).multiclassRest.changes,[
      {counterId:'shared-second',before:1,after:2},{counterId:'pact-second',before:1,after:2},
    ]);
    assert.deepEqual(view.read().state,before.state);
    assert.equal(view.read().characterSheet.counters.find(row=>row.id==='other-feature').current,4);
    const repeat=await request('multiclass-rest',short);
    assert.equal(repeat.status,200);
    const reused=await repeat.json();
    assert.equal(reused.replayed,true);
    assert.deepEqual(reused.multiclassRest,pact);
    const alreadyFull=await request('multiclass-rest',makeRest('short-rest'));
    assert.equal(alreadyFull.status,200);
    assert.deepEqual((await alreadyFull.json()).multiclassRest.changes,[]);
    const file=view.exportActive('with-multiclass');
    file.classGraph.classes.find(row=>row.classId==='wizard').level=null;
    file.classGraph.classes.find(row=>row.classId==='wizard').confirmed=0;
    file.game.characterSheet.counters.find(row=>row.id==='pact-second').current=0;
    const validPartial=view.importActive(command(view,{destination:'new-campaign',file}));
    assert.deepEqual(validPartial.multiclassProfile.slotWarnings,[
      {pool:'shared',circle:2,counterId:'shared-second',code:'slot-rules-unconfirmed'},
    ]);
    const partialRest=command(view,{version:1,characterId:validPartial.context.characterId,rest:'long-rest'});
    const partialForecast=(await (await request(query(partialRest))).json()).plan;
    assert.equal(partialForecast.notice,'shared-pool-unconfirmed');
    assert.deepEqual(partialForecast.changes.map(row=>row.pool),['pact']);
    file.game.characterSheet.level=2;
    const inconsistent=view.importActive(command(view,{destination:'new-campaign',file}));
    const unreliable=command(view,{version:1,characterId:inconsistent.context.characterId,rest:'short-rest'});
    const manual=(await (await request(query(unreliable))).json()).plan;
    assert.deepEqual(manual,{mode:'manual',notice:'class-levels-unconfirmed',changes:[],unresolved:[]});
    const unchanged=await request('multiclass-rest',unreliable);
    assert.equal(unchanged.status,200);
    assert.deepEqual((await unchanged.json()).multiclassRest.changes,[]);
    assert.equal(view.read().characterSheet.counters.find(row=>row.id==='pact-second').current,0);
  });

  await t.test('short rest records daily Arcane Recovery using the Wizard level and restores it from v10',async()=>{
    const first={id:'shared-first',name:'Обычные 1',current:0,max:4};
    const game=structuredClone(portable.game);
    game.characterSheet.counters=[first,...counters.map(row=>({...row,current:row.id==='other-feature'?4:0}))];
    const proposed=[{pool:'shared',circle:1,counterId:first.id},...bindings];
    const setup=multiclassTransferPackage(game,{...portable.classGraph,slotBindings:proposed});
    const made=view.importActive(command(view,{destination:'new-campaign',file:setup}));
    const hero=made.context.characterId;
    const rest=(fields={})=>command(view,{version:1,characterId:hero,rest:'short-rest',...fields});
    const quote=(day=7,rest='short-rest')=>request('multiclass-rest?'+new URLSearchParams({version:'1',
      characterId:hero,expectedRevision:String(view.read().revision),rest,arcaneRecoveryDay:String(day)}));
    const begin=view.read();
    const forecast=await quote();
    assert.equal(forecast.status,200,await forecast.clone().text());
    const advice=await forecast.json();
    assert.deepEqual(advice.arcaneRecovery,{mode:'review',notice:null,day:7,classKey:'class-wizard',
      classLevel:3,budget:2,previousUses:0,options:[
        {circle:1,counterId:first.id,remaining:0,recoverable:4,standard:true},
        {circle:2,counterId:'shared-second',remaining:0,recoverable:2,standard:true},
      ],unresolved:[]});
    assert.deepEqual(advice.plan.changes.map(row=>row.pool),['pact']);
    assert.equal((await quote(7,'long-rest')).status,422);
    assert.equal((await quote('007')).status,422);

    const input=rest({arcaneRecovery:{day:7,slots:[{counterId:first.id,count:2}]}});
    const selection=(counterId,count=1)=>({...input,arcaneRecovery:{day:7,slots:[{counterId,count}]}});
    assert.equal((await request('multiclass-rest',input,otherId)).status,409);
    assert.equal((await request('multiclass-rest',{...input,rest:'long-rest'})).status,422);
    assert.equal((await request('multiclass-rest',selection('pact-second'))).status,409);
    assert.equal((await request('multiclass-rest',selection('other-feature'))).status,409);
    assert.equal((await request('multiclass-rest',selection(first.id,5))).status,422);
    assert.deepEqual(view.read(),begin);

    sqlite.exec("CREATE TRIGGER stop_arcane_use BEFORE INSERT ON user_changes BEGIN SELECT RAISE(ABORT,'synthetic recovery receipt failure'); END");
    assert.equal((await request('multiclass-rest',input)).status,500);
    assert.deepEqual(view.read(),begin);
    assert.equal(sqlite.prepare('SELECT count(*) n FROM multiclass_arcane_recoveries WHERE character_id=?').get(hero).n,0);
    assert.equal(sqlite.prepare('SELECT version FROM class_advancement_schema WHERE id=1').get().version,18);
    sqlite.exec('DROP TRIGGER stop_arcane_use');

    const response=await request('multiclass-rest',input);
    assert.equal(response.status,200,await response.clone().text());
    const saved=await response.json();
    const record=saved.multiclassRest.arcaneRecovery;
    assert.deepEqual(record,{mutationId:input.mutationId,classKey:'class-wizard',day:7,ordinal:1,classLevel:3,
      slots:[{counterId:first.id,circle:1,before:0,after:2,maximum:4}],agreedWithGm:false,warnings:[]});
    assert.deepEqual(saved.multiclassRest.changes,[{counterId:first.id,before:0,after:2},
      {counterId:'pact-second',before:0,after:2}]);
    assert.deepEqual(saved.state,begin.state);
    assert.equal(saved.characterSheet.counters.find(row=>row.id==='other-feature').current,4);
    assert.equal(sqlite.prepare('SELECT version FROM class_advancement_schema WHERE id=1').get().version,24);
    const replay=await (await request('multiclass-rest',input)).json();
    assert.equal(replay.replayed,true);
    assert.deepEqual(replay.multiclassRest,saved.multiclassRest);
    assert.equal((await request('multiclass-rest',{...input,expectedRevision:saved.revision})).status,409);

    const second=rest({arcaneRecovery:{day:7,agreedWithGm:true,slots:[{counterId:'shared-second',count:1},{counterId:first.id,count:1}]}});
    const exceptional=await (await request('multiclass-rest',second)).json();
    const override=exceptional.multiclassRest.arcaneRecovery;
    assert.equal(override.ordinal,2);
    assert.equal(override.agreedWithGm,true);
    assert.deepEqual(override.warnings,['already-used-on-game-day','above-wizard-recovery-budget']);
    assert.equal(exceptional.multiclassRest.changes.some(row=>row.counterId==='pact-second'),false);
    const inDifferentOrder=await (await request('multiclass-rest',{...second,arcaneRecovery:{
      ...second.arcaneRecovery,slots:[...second.arcaneRecovery.slots].reverse()}})).json();
    assert.equal(inDifferentOrder.replayed,true);
    assert.deepEqual(inDifferentOrder.multiclassRest,exceptional.multiclassRest);
    const third=rest({arcaneRecovery:{day:7,slots:[{counterId:first.id,count:1}]}});
    const permitted=(await (await request('multiclass-rest',third)).json()).multiclassRest.arcaneRecovery;
    assert.equal(permitted.ordinal,3);
    assert.equal(permitted.agreedWithGm,false);
    assert.deepEqual(permitted.warnings,['already-used-on-game-day']);
    assert.equal((await (await quote()).json()).arcaneRecovery.previousUses,3);
    assert.equal((await (await quote(8)).json()).arcaneRecovery.previousUses,0);
    assert.equal((await request('multiclass-rest',rest({rest:'long-rest'}))).status,200);
    assert.equal((await (await quote()).json()).arcaneRecovery.previousUses,3);

    const download=await request('export/game-multiclass');
    assert.equal(download.status,200,await download.clone().text());
    const file=await download.json();
    assert.equal(file.schemaVersion,10);
    assert.equal(file.classSchemaVersion,4);
    assert.deepEqual(file.arcaneRecoveries,[record,override,permitted]);
    const bad=structuredClone(file);
    bad.arcaneRecoveries[1].warnings=[];
    const snapshot=view.read();
    const rejected=await request('import/game-multiclass',command(view,{destination:'new-campaign',file:bad}));
    assert.equal(rejected.status,422);
    assert.deepEqual(view.read(),snapshot);
    bad.arcaneRecoveries[1].warnings=override.warnings;
    bad.arcaneRecoveries[0].ordinal=2;
    assert.equal((await request('import/game-multiclass',command(view,{destination:'new-campaign',file:bad}))).status,422);
    const restored=await request('import/game-multiclass',command(view,{destination:'new-campaign',file}));
    assert.equal(restored.status,200,await restored.clone().text());
    const restoredHero=(await restored.json()).context.characterId;
    assert.notEqual(restoredHero,hero);
    assert.deepEqual(view.exportActive('with-multiclass').arcaneRecoveries,file.arcaneRecoveries);
    const restoredPlan=(await (await request('multiclass-rest?'+new URLSearchParams({version:'1',
      characterId:restoredHero,expectedRevision:String(view.read().revision),rest:'short-rest',arcaneRecoveryDay:'7'}))).json()).arcaneRecovery;
    assert.equal(restoredPlan.previousUses,3);
    await store.backup(backupFile);
    assert.throws(()=>openStore(backupFile,{classAdvancement:true}),{status:409});
    const reader=openStore(backupFile,{classAdvancement:true,multiclassRead:true});
    try{
      assert.deepEqual(reader.forUser(ownerId,'synthetic-slot-window').exportActive('with-multiclass').arcaneRecoveries,[record,override,permitted]);
    }finally{reader.close();}
  });

  await t.test('the sheet and advancement share independent preparation for Cleric, Druid and Paladin',async()=>{
    const prepared=[
      {classKey:'class-cleric',sourceKey:'cleric-cure',catalogId:'srd51:2014:spell:cure-wounds',state:'prepared'},
      {classKey:'class-paladin',sourceKey:'paladin-cure',catalogId:'srd51:2014:spell:cure-wounds',state:'always-prepared'},
      {classKey:'class-paladin',sourceKey:'paladin-aid',catalogId:'srd51:2014:spell:aid',state:'prepared'},
      {classKey:'class-druid',sourceKey:'druid-goodberry',catalogId:'srd51:2014:spell:goodberry',state:'prepared'},
    ];
    const catalogIds=[...new Set(prepared.map(row=>row.catalogId))];
    const sourceHero=view.read().context.characterId;
    for(const catalogId of catalogIds)view.setSpell(command(view,{characterId:sourceHero,catalogId,status:'prepared'}));
    const game=view.exportActive('with-multiclass').game;
    game.characterSheet.level=8;
    game.characterStats.abilities={...game.characterStats.abilities,wis:15,cha:17};
    const graph={classes:[['cleric',3],['paladin',3],['druid',2]].map(([classId,level])=>
      ({key:'class-'+classId,classId,level,manualName:null,confirmed:1})),firstClassKey:null,
      events:[],feats:[],spells:prepared};
    const imported=view.importActive(command(view,{destination:'new-campaign',file:multiclassTransferPackage(game,graph)}));
    const hero=imported.context.characterId,start=view.read();
    const planPath=(snapshot=start)=>'class-advancement/multiclass-plan?'+new URLSearchParams({
      version:'1',characterId:snapshot.context.characterId,expectedRevision:String(snapshot.revision),kind:'raise',classKey:'class-cleric',
    });
    const response=await request(planPath());
    assert.equal(response.status,200,await response.clone().text());
    const {plan}=await response.json();
    const counts=snapshot=>Object.fromEntries(snapshot.multiclassProfile.spellPreparation.map(({classKey,...row})=>
      [classKey.slice('class-'.length),row]));
    const totals=(limit,ordinaryPrepared=1,alwaysPrepared=0,aboveOwnCircle=0)=>
      ({limit,ordinaryPrepared,alwaysPrepared,overLimit:0,aboveOwnCircle});
    assert.deepEqual(plan.spellChoices.preparation.before,counts(imported));
    assert.deepEqual(plan.spellChoices.preparation,{before:{
      cleric:totals(5),paladin:totals(4,1,1,1),druid:totals(4),
    },after:{
      cleric:totals(6),paladin:totals(4,1,1,1),druid:totals(4),
    }});
    assert.equal(plan.spellcasting.after.shared.slots[3],1);
    assert.equal(plan.spellcasting.after.classCircles.paladin,1);
    assert.deepEqual(imported.multiclassProfile.spellWarnings,
      [{catalogId:'srd51:2014:spell:aid',sourceKey:'paladin-aid',codes:['above-own-class-circle']}]);
    assert.deepEqual(view.read(),start);

    const increases={wis:1,cha:1};
    const selectedPath=planPath()+'&'+new URLSearchParams({abilityIncreases:JSON.stringify(increases)});
    const selected=await request(selectedPath);
    assert.equal(selected.status,200,await selected.clone().text());
    const selectedPlan=await selected.json();
    assert.deepEqual(selectedPlan.abilityIncreases,increases);
    assert.deepEqual(selectedPlan.plan.spellChoices.preparation.after,{cleric:totals(7),paladin:totals(5,1,1,1),druid:totals(5)});
    assert.equal((await request(planPath()+'&abilityIncreases=%5B%5D')).status,422);
    const invalid=await (await request(planPath()+'&'+new URLSearchParams({
      abilityIncreases:JSON.stringify({...increases,wis:2}),
    }))).json();
    assert.equal(invalid.plan.reason,'ability-improvement-unverified');
    const early=await (await request(selectedPath.replace('classKey=class-cleric','classKey=class-druid'))).json();
    assert.equal(early.plan.reason,'step-has-no-ability-improvement');
    assert.deepEqual(view.read(),start);

    const change=command(view,{version:1,characterId:hero,classKey:'class-cleric',hitPoints:{kind:'fixed'},
      choice:{kind:'abilities',increases},reviewedManually:true});
    const result=await request('class-advancement/multiclass-raise',change);
    assert.equal(result.status,200,await result.clone().text());
    const raised=await result.json();
    assert.deepEqual(counts(raised),selectedPlan.plan.spellChoices.preparation.after);
    assert.equal(raised.state.maxHp-imported.state.maxHp,selectedPlan.plan.hitPoints.maximumDelta);
    assert.equal((await request(planPath())).status,409);
    assert.deepEqual((await (await request(planPath(raised))).json()).plan.spellChoices.preparation.before,counts(raised));
    assert.deepEqual(raised.multiclassProfile.spellSources,imported.multiclassProfile.spellSources);

    const cure='srd51:2014:spell:cure-wounds';
    const original=raised.spellbook.find(row=>row.catalogId===cure).entry;
    sqlite.prepare('UPDATE character_spells SET entry_json=? WHERE character_id=? AND catalog_id=?')
      .run(JSON.stringify({...original,text:original.text+' Личная формулировка.'}),hero,cure);
    const partial=view.read(),partialPlan=(await (await request(planPath(partial))).json()).plan;
    const unknown=limit=>({limit,ordinaryPrepared:null,alwaysPrepared:null,overLimit:null,aboveOwnCircle:null});
    assert.deepEqual(counts(partial),{cleric:unknown(7),paladin:unknown(5),druid:totals(5)});
    assert.deepEqual(partialPlan.spellChoices.preparation.before,counts(partial));
    assert.deepEqual(partial.multiclassProfile.spellWarnings.filter(row=>row.catalogId===cure).map(row=>row.codes),
      [['spell-card-unconfirmed'],['spell-card-unconfirmed']]);

    const empty=view.importActive(command(view,{destination:'new-campaign',file:multiclassTransferPackage(game,{...graph,spells:[]})}));
    const emptyPlan=(await (await request(planPath(empty))).json()).plan;
    assert.deepEqual(counts(empty),{cleric:totals(5,0),paladin:totals(4,0),druid:totals(4,0)});
    assert.deepEqual(emptyPlan.spellChoices.preparation.before,counts(empty));
  });

  await t.test('Warlock 4 to 5 moves one confirmed Pact counter to circle three and preserves spent slots',async()=>{
    const game=structuredClone(portable.game);
    game.characterSheet.level=7;
    game.characterSheet.counters.find(row=>row.id==='pact-second').current=1;
    const graph={...portable.classGraph,classes:portable.classGraph.classes.map(row=>
      row.classId==='warlock'?{...row,level:4}:row),slotBindings:bindings};
    const initial=multiclassTransferPackage(game,graph);
    const imported=view.importActive(command(view,{destination:'new-campaign',file:initial}));
    const hero=imported.context.characterId;
    const operation='class-advancement/multiclass-slot-binding';
    const bind=fields=>command(view,{version:1,characterId:hero,pool:'pact',...fields});
    const migrate=(fields={})=>bind({previousCircle:2,circle:3,counterId:'pact-second',preserveSpent:true,...fields});
    const pending=migrate();
    assert.equal((await request(operation,pending)).status,409);
    const raise=command(view,{version:1,characterId:hero,classKey:'class-warlock',
      hitPoints:{kind:'fixed'},choice:{kind:'manual'},reviewedManually:true});
    const response=await request('class-advancement/multiclass-raise',raise);
    assert.equal(response.status,200,await response.clone().text());
    const raised=await response.json();
    assert.equal(raised.multiclassRaise.classLevel,5);
    assert.equal(raised.characterSheet.level,8);
    const pactChoice=value=>value.multiclassProfile.slotChoices.find(row=>row.counterId==='pact-second');
    assert.deepEqual(pactChoice(raised).adjustment,{mode:'move-pact',targetCircle:3,spent:1,
      before:{current:1,maximum:2},after:{current:1,maximum:2}});
    assert.deepEqual(raised.characterSheet.counters,imported.characterSheet.counters);
    assert.deepEqual(raised.multiclassProfile.slotWarnings,
      [{pool:'pact',circle:2,counterId:'pact-second',code:'slot-not-in-current-pool'}]);
    assert.equal((await request(operation,pending)).status,409);
    assert.equal((await request(operation,migrate({previousCircle:1}))).status,409);
    assert.equal((await request(operation,migrate({previousCircle:3}))).status,422);
    assert.equal((await request(operation,migrate({pool:'shared'}))).status,422);

    assert.equal((await request(operation,bind({circle:3,counterId:'other-feature'}))).status,200);
    const occupied=view.read();
    assert.deepEqual(pactChoice(occupied).adjustment,{mode:'manual'});
    assert.equal((await request(operation,migrate())).status,409);
    assert.deepEqual(view.read(),occupied);
    assert.equal((await request(operation,bind({circle:3,counterId:null}))).status,200);

    const before=view.read(),move=migrate();
    const quote=async()=>{
      const reply=await request('multiclass-cast?'+new URLSearchParams({version:'1',
        characterId:hero,expectedRevision:String(view.read().revision),catalogId:wizard.id,sourceKey:'source-wizard'}));
      assert.equal(reply.status,200,await reply.clone().text());
      return (await reply.json()).plan.options.find(row=>row.pool==='pact');
    };
    assert.deepEqual([(await quote()).circle,(await quote()).cost],[3,null]);
    assert.equal((await request(operation,move,otherId)).status,409);
    sqlite.exec("CREATE TRIGGER stop_pact_move BEFORE INSERT ON user_changes BEGIN SELECT RAISE(ABORT,'synthetic Pact circle move failure'); END");
    assert.equal((await request(operation,move)).status,500);
    assert.deepEqual(view.read(),before);
    sqlite.exec('DROP TRIGGER stop_pact_move');

    const moved=await request(operation,move);
    assert.equal(moved.status,200,await moved.clone().text());
    const saved=await moved.json();
    const balance={current:1,maximum:2};
    assert.equal(pactChoice(saved).circle,3);
    assert.equal(pactChoice(saved).adjustment,undefined);
    assert.deepEqual(saved.multiclassSlotBinding,{version:1,mutationId:move.mutationId,pool:'pact',circle:3,
      previousCircle:2,counterId:'pact-second',balance:{before:balance,after:balance}});
    assert.deepEqual(saved.multiclassProfile.slotBindings,[{...bindings[1],circle:3},bindings[0]]);
    assert.equal(saved.multiclassProfile.slotWarnings,undefined);
    assert.deepEqual(saved.characterSheet.counters,before.characterSheet.counters);
    assert.deepEqual((await quote()).cost,{kind:'counter',counterId:'pact-second',level:3});
    assert.equal((await request(operation,{...move,previousCircle:1})).status,409);

    const rest=command(view,{version:1,characterId:hero,rest:'short-rest'});
    const restored=await request('multiclass-rest',rest);
    assert.equal(restored.status,200,await restored.clone().text());
    const recovery=await restored.json();
    assert.equal(recovery.permissions.character,true);
    assert.deepEqual(recovery.multiclassRest.changes,[{counterId:'pact-second',before:1,after:2}]);
    const recoveredAgain=await (await request('multiclass-rest',rest)).json();
    assert.equal(recoveredAgain.replayed,true);
    assert.deepEqual(recoveredAgain.permissions,recovery.permissions);
    assert.deepEqual(recoveredAgain.multiclassRest,recovery.multiclassRest);
    const replay=await (await request(operation,move)).json();
    assert.equal(replay.replayed,true);
    assert.deepEqual(replay.multiclassSlotBinding,saved.multiclassSlotBinding);
    assert.equal(replay.characterSheet.counters.find(row=>row.id==='pact-second').current,2);
    const file=await (await request('export/game-multiclass')).json();
    const roundTrip=await request('import/game-multiclass',command(view,{destination:'new-campaign',file}));
    assert.equal(roundTrip.status,200,await roundTrip.clone().text());
    assert.deepEqual((await roundTrip.json()).multiclassProfile.slotBindings,saved.multiclassProfile.slotBindings);
  });

  await t.test('an unknown Fighter archetype only hides shared slots, not verified Pact casts',async()=>{
    const game=structuredClone(portable.game);
    game.characterSheet.level=9;
    const fighter={key:'class-fighter',classId:'fighter',level:3,manualName:null,confirmed:1};
    const graph={...portable.classGraph,classes:[...portable.classGraph.classes,fighter],slotBindings:bindings};
    const file=multiclassTransferPackage(game,graph);
    const imported=view.importActive(command(view,{destination:'new-campaign',file}));
    const hero=imported.context.characterId;
    assert.deepEqual(imported.multiclassProfile.slotWarnings,[
      {pool:'shared',circle:2,counterId:'shared-second',code:'slot-rules-unconfirmed'},
    ]);
    const scope=(spell,sourceKey='source-'+spell.classId)=>'multiclass-cast?'+new URLSearchParams({
      version:'1',characterId:hero,expectedRevision:String(view.read().revision),catalogId:spell.id,sourceKey,
    });
    let mutation;
    for(const [spell,ability] of [[wizard,'int'],[warlock,'cha']]){
      const before=view.read(),route=scope(spell);
      assert.equal((await request(route,undefined,otherId)).status,409);
      const response=await request(route);
      assert.equal(response.status,200,await response.clone().text());
      const {plan,source}=await response.json();
      assert.equal(plan.mode,'slots');
      assert.equal(plan.poolNotice,'shared-pool-unconfirmed');
      assert.equal(plan.notice,null);
      assert.equal(source.ability,ability);
      assert.deepEqual(plan.options.map(row=>[row.pool,row.counterId,row.remaining]),[
        ['pact','pact-second',before.characterSheet.counters.find(row=>row.id==='pact-second').current],
      ]);
      const cost=plan.options[0].cost;
      const submit=cost=>{
        const cast=Casting.prepare(before,spell.id,cost);
        return command(view,{context:before.context,resource:{kind:'cast',operation:'cast',command:cast,
          classSource:source.sourceKey},delta:1,before:cast.before,maximum:cast.maximum});
      };
      assert.equal((await request('change',submit({...cost,counterId:'shared-second'}))).status,409);
      assert.deepEqual(view.read(),before);
      mutation=submit(cost);
      const applied=await request('change',mutation);
      assert.equal(applied.status,200,await applied.clone().text());
      const saved=await applied.json();
      assert.deepEqual(saved.resourceReceipt.castingOrigin,{source,pool:'pact',circle:2});
      assert.deepEqual(saved.characterSheet.counters,before.characterSheet.counters.map(row=>
        row.id===cost.counterId?{...row,current:row.current-1}:row));
      assert.equal((await request(route)).status,409);
    }
    const replay=await (await request('change',mutation)).json();
    assert.equal(replay.replayed,true);
    const spent=(await (await request(scope(warlock))).json()).plan;
    assert.equal(spent.options[0].availability,'spent');
    assert.equal(spent.options[0].cost,null);

    const uncertain=multiclassTransferPackage(game,{...graph,classes:graph.classes.map(row=>
      row===fighter?{...fighter,level:null,confirmed:0}:row)});
    const partial=view.importActive(command(view,{destination:'new-campaign',file:uncertain}));
    const response=await request('multiclass-cast?'+new URLSearchParams({
      version:'1',characterId:partial.context.characterId,expectedRevision:String(partial.revision),
      catalogId:warlock.id,sourceKey:'source-warlock',
    }));
    assert.equal(response.status,200,await response.clone().text());
    assert.equal((await response.json()).plan.mode,'manual');
  });
});
