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

test('protected casts and rests use independent pools through the ordinary resource routes', async t => {
  const folder=mkdtempSync(join(tmpdir(),'skaz-multiclass-cast-rest-'));
  const filename=join(folder,'fixture.sqlite');
  const store=openStore(filename,{classAdvancement:true,multiclassRead:true,multiclassWrites:true});
  const sqlite=new DatabaseSync(filename);
  t.after(()=>{
    sqlite.close();
    store.close();
    for(const suffix of ['','-wal','-shm','-journal'])rmSync(filename+suffix,{force:true});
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
    (path.startsWith('class-advancement/')?path:'resources/'+path), {
    method: body?'POST':'GET', ...(body?{body:JSON.stringify(body)}:{}),
    headers: {Origin: origin, 'Content-Type': 'application/json',
      'X-Skaz-View': 'synthetic-slot-window', 'X-Skaz-Identity': user, 'X-Skaz-Client': 'local-v1',
      Cookie: '__Host-skaz-session=' + (user === ownerId ? ownerToken : otherToken)},
  });
  await t.test('binds only distinct current counters and writes no balance before confirmation',async()=>{
    const operation='class-advancement/multiclass-slot-binding';
    const bind=fields=>command(view,{version:1,characterId:active.characterId,...fields});
    const before=view.read(),shared=bind(bindings[0]);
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
});
