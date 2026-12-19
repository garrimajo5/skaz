import test from 'node:test';import assert from 'node:assert/strict';import vm from 'node:vm';import {readFileSync} from 'node:fs';
const q={mutationId:'test-mutation',expectedRevision:2,characterId:'test-character',classId:'fighter',fromLevel:3},body=JSON.stringify(q);
const saved=()=>({context:{characterId:q.characterId},affectedContext:{characterId:q.characterId},revision:3,characterSheet:{level:4},state:{maxHp:42},advancement:{classId:'fighter',events:[{mutationId:q.mutationId,level:4}]}});
function fixture(request){let current=true;const c=vm.createContext({AbortController,AbortSignal,URLSearchParams,fetch:request});vm.runInContext(readFileSync(new URL('../client/class-advancement-transport.js',import.meta.url),'utf8'),c);const api=vm.runInContext('SkazClassAdvancementTransport',c).create({scope:{identity:'test-user',viewId:'test-window',characterId:q.characterId},isCurrent:()=>current,request});return {api,change:()=>current=false};}
test('transport validates mutation provenance before acknowledging any successful response',async()=>{
 for(const mutate of [v=>delete v.advancement,v=>v.advancement.events=[],v=>v.context.characterId='other',v=>v.affectedContext.characterId='other',v=>v.revision=2,v=>v.advancement.classId='wizard']){const v=saved();mutate(v);const f=fixture(async()=>Response.json(v));await assert.rejects(f.api.send(body,'advance'),/происхождение/);f.api.destroy();}
 const calls=[],f=fixture(async(path,o)=>{calls.push({path,o});return Response.json(saved());});await f.api.send(body,'advance');assert.equal(calls[0].o.body,body);assert.equal(calls[0].o.headers['X-Skaz-Identity'],'test-user');assert.equal(calls[0].o.headers['X-Skaz-View'],'test-window');assert.equal(calls[0].o.redirect,'error');f.api.destroy();
});
test('network errors explain the read failure without ruling out a committed write',async()=>{
 for(const [failure,message] of [[new TypeError('Failed to fetch'),'Не удалось связаться с сервером.'],
  [new DOMException('timed out','TimeoutError'),'Сервер не ответил вовремя.']]){
  const f=fixture(async()=>{throw failure;});
  for(const read of [()=>f.api.classes(),()=>f.api.preview(q)]){
   await assert.rejects(read(),e=>e.message===message&&!e.status);
  }
  for(const write of [()=>f.api.send(body,'advance'),()=>f.api.sendMulticlass(JSON.stringify({...q,version:1}),'raise')]){
   await assert.rejects(write(),e=>e.message===message+' Изменение могло сохраниться.'&&!e.notApplied&&!e.status);
  }
  f.api.destroy();
 }
});
test('a stale scope or explicit cancellation takes priority over a network hint',async()=>{
 for(const cancel of [f=>f.change(),f=>f.api.destroy()]){
  let reject;
  const f=fixture(()=>new Promise((_,no)=>{reject=no;}));
  const read=f.api.classes();
  cancel(f);reject(new TypeError('Failed to fetch'));
  await assert.rejects(read,/Герой, сеанс или права изменились/);
 }
 const failure=Error('local precondition');
 const f=fixture(async()=>{throw failure;});
 await assert.rejects(f.api.classes(),e=>e===failure);
 f.api.destroy();
});
test('uncertain server response retains retry semantics while definitive rejection can reconcile',async()=>{
 for(const status of [401,403,409,422,500,503]){const f=fixture(async()=>Response.json({error:'failed'},{status}));await assert.rejects(f.api.send(body,'advance'),e=>e.status===status&&e.notApplied===(status<500));f.api.destroy();}
 const f=fixture(async()=>new Response('{'));await assert.rejects(f.api.send(body,'advance'),e=>!e.notApplied);f.api.destroy();
});
test('an incomplete class list cannot imply a missing character profile',async()=>{
 const payload={classes:[{slug:'fighter',name:{ru:'Воин'}}],classId:null,sheetClass:null,level:4,ready:true,missingProfileParts:[],automaticRestriction:null};
 for(const value of [
  {},{...payload,classes:[null]}, {...payload,ready:false}, {...payload,classId:'unknown'},
  {...payload,classId:undefined}, {...payload,sheetClass:undefined}, {...payload,automaticRestriction:undefined},
  {...payload,sheetClass:{slug:'fighter'}}, {...payload,missingProfileParts:['unknown']},
  {...payload,ready:false,missingProfileParts:['sheet'],level:4}
 ]){
  const f=fixture(async()=>Response.json(value));
  await assert.rejects(f.api.classes(),/Не удалось получить список классов/);
  f.api.destroy();
 }
 for(const value of [
  payload,
  {...payload,ready:false,level:null,missingProfileParts:['sheet']},
  {...payload,ready:false,missingProfileParts:['stats']},
  {...payload,sheetClass:{slug:'artificer',name:'Изобретатель'},level:21}
 ]){
  const f=fixture(async()=>Response.json(value));
  assert.deepEqual(await f.api.classes(),value);
  f.api.destroy();
 }
});

test('the plan must describe the requested class and current character',async()=>{
 const plan={characterId:q.characterId,classId:q.classId,className:'Воин',fromLevel:21,revision:3,atMaximum:true,plan:{choices:[],requiresFeatureReview:[]}};
 for(const change of [
  {characterId:'other'}, {classId:'wizard'}, {className:''}, {fromLevel:null},
  {revision:null}, {atMaximum:null}, {atMaximum:false}, {plan:{}},
  {plan:{choices:[],requiresFeatureReview:[null]}},
  {plan:{choices:[{id:'new-spell',kind:'known-spells',count:0,required:true}],requiresFeatureReview:[]}}
 ]){
  const f=fixture(async()=>Response.json({...plan,...change}));
  await assert.rejects(f.api.plan(q.classId),/Не удалось получить полный план повышения/);
  f.api.destroy();
 }
 const f=fixture(async()=>Response.json(plan));
 assert.deepEqual(await f.api.plan(q.classId),plan);
 f.api.destroy();
});

test('a rejected spell choice retains the server group for the form',async()=>{
 const choiceId='wizard:5:spellbook-spells';
 const f=fixture(async()=>Response.json({error:'Нужно выбрать 2 разных заклинаний',choiceId},{status:422}));
 await assert.rejects(f.api.preview(q),error=>error.status===422&&error.notApplied&&error.choiceId===choiceId);
 f.api.destroy();
});
test('the roll error carries the recognized field from an HTTP 422',async()=>{
 const f=fixture(async()=>Response.json({error:'Введи целый результат броска.',field:'hpRoll'},{status:422}));
 await assert.rejects(f.api.preview(q),error=>error.status===422&&error.notApplied&&error.field==='hpRoll');
 f.api.destroy();
});

test('destroy or context switch prevents late acknowledgement and further requests',async()=>{
 for(const reason of ['destroy','context']){let resolve,count=0;const f=fixture(()=>{count++;return new Promise(r=>resolve=r);});const work=f.api.send(body,'advance');reason==='destroy'?f.api.destroy():f.change();resolve(Response.json(saved()));await assert.rejects(work,/изменились/);await assert.rejects(f.api.classes(),/изменились/);assert.equal(count,1);f.api.destroy();}
});
test('a detached response verifies only the write that was already sent',async()=>{
 const receipt=Promise.withResolvers();
 let requests=0;
 const f=fixture(()=>{requests++;return receipt.promise;});
 const work=f.api.send(body,'advance');
 f.api.destroy({keepReceipt:true});
 await assert.rejects(f.api.classes(),/изменились/);
 await assert.rejects(f.api.send(body,'advance'),/изменились/);
 receipt.resolve(Response.json(saved()));
 assert.deepEqual(await work,saved());
 assert.equal(requests,1);
});

test('a detached receipt is rejected after either the context or identity is invalidated',async()=>{
 for(const reason of ['actor','session lock']){
  const receipt=Promise.withResolvers(),f=fixture(()=>receipt.promise);
  const work=f.api.send(body,'advance');
  f.api.destroy({keepReceipt:true});
  if(reason==='actor')f.change();
  else f.api.destroy();
  receipt.resolve(Response.json(saved()));
  await assert.rejects(work,/изменились/);
 }
});

test('binding receipt and later replay revision remain valid without replaying the level',async()=>{
 const value=saved();value.revision=8;value.characterSheet.level=5;value.advancement.binding={mutationId:q.mutationId};const f=fixture(async()=>Response.json(value));await f.api.send(body,'bind');await f.api.send(body,'advance');f.api.destroy();
});

test('context changed while response body is read cannot acknowledge the old hero',async()=>{
 let finish,started;const reading=new Promise(r=>started=r);
 const f=fixture(async()=>({ok:true,json:()=>{started();return new Promise(r=>finish=r);}}));
 const work=f.api.send(body,'advance');await reading;f.change();finish(saved());
 await assert.rejects(work,/изменились/);f.api.destroy();
});

test('unreadable reads ask the player to retry without implying a write',async()=>{
 for(const bad of [()=>new Response('{'),()=>Response.json(null),()=>Response.json([])]){
  const f=fixture(async()=>bad());
  for(const read of [()=>f.api.classes(),()=>f.api.plan('fighter'),()=>f.api.preview(q)]){
   await assert.rejects(read,error=>/Повтори запрос/.test(error.message)&&!/Сохранение/.test(error.message));
  }
  for(const operation of ['advance','bind']){
   await assert.rejects(f.api.send(body,operation),error=>/Сохранение могло завершиться/.test(error.message)&&!error.notApplied);
  }
  f.api.destroy();
 }
});

test('unreadable response from an old character does not become a retry message',async()=>{
 let finish,started;const reading=new Promise(resolve=>started=resolve);
 const f=fixture(async()=>({ok:true,json:()=>{started();return new Promise((resolve,reject)=>finish=reject);}}));
 const work=f.api.preview(q);
 await reading;
 f.change();
 finish(new SyntaxError());
 await assert.rejects(work,/изменились/);
 f.api.destroy();
});

const multiclassRaise={kind:'raise',classKey:'origin-wizard'};
const multiclassEnter={kind:'enter',classId:'fighter'};
function multiclassReply(selection=multiclassRaise) {
 const plan=selection.kind==='manual'?{mode:'manual',reason:'player-selected-manual'}:
  selection.kind==='enter'?{mode:'review',classId:selection.classId,classKey:null}:
   {mode:'review',classId:'wizard',classKey:selection.classKey};
 if(plan.mode==='review')Object.assign(plan,{
  classLevel:selection.kind==='enter'?{before:0,after:1}:{before:3,after:4},
  characterLevel:{before:5,after:6},
  proficiency:{before:3,after:3},
  hitPoints:{method:'fixed',base:4,constitutionModifier:1,fromLevel:5,retroactive:0,maximumDelta:5},
  featChoice:null,spellcasting:{before:null,after:null},spellChoices:null,
  entry:selection.kind==='enter'?{targetClassId:selection.classId,prerequisites:[],warnings:[],
   training:{fixed:[],choices:[],notices:[]}}:null,
 });
 return {version:1,characterId:q.characterId,revision:q.expectedRevision,selection,plan};
}

test('multiclass transport checks spell knowledge in reviewed and manual hit point plans',async()=>{
 const payload=multiclassReply(),classKey=payload.plan.classKey;
 payload.plan.classId='ranger';
 payload.plan.classLevel={before:4,after:5};
 const row={classKey,cantrips:null,spells:{count:3,limit:4,overLimit:null},unconfirmed:2};
 payload.plan.spellChoices={preparation:null,bookChoice:null,learning:[{
  id:'ranger:5:known-spells',kind:'known-spells',count:1,required:true,maximumCircle:2,scope:'srd51',options:[],missing:0,
 }],knowledge:{before:[row],after:[row]}};
 const {api}=fixture(async()=>Response.json(payload));
 assert.deepEqual(await api.multiclassPlan(q.expectedRevision,multiclassRaise),payload);
 payload.plan.mode='manual';
 payload.plan.reason='constitution-unconfirmed';
 delete payload.plan.hitPoints;
 delete payload.plan.entry;
 assert.deepEqual(await api.multiclassPlan(q.expectedRevision,multiclassRaise),payload);

 for(const invalid of [
  {...row,spells:{...row.spells,count:'3'}},{...row,unconfirmed:-1},{...row,cantrips:{}},null,
 ]){
  payload.plan.spellChoices.knowledge.after=[invalid];
  await assert.rejects(api.multiclassPlan(q.expectedRevision,multiclassRaise),/полный план/);
 }
 payload.plan.spellChoices.knowledge.after=[row,row];
 await assert.rejects(api.multiclassPlan(q.expectedRevision,multiclassRaise),/полный план/);
 delete payload.plan.spellChoices.knowledge;
 assert.deepEqual(await api.multiclassPlan(q.expectedRevision,multiclassRaise),payload);
 api.destroy();
});

test('multiclass transport validates the requirement supplied with reviewed feat choices',async()=>{
 const payload=multiclassReply(),choiceId='wizard:4:ability-score-improvement-or-feat';
 payload.plan.featChoice={id:choiceId,kind:'ability-score-improvement-or-feat',count:1,required:true};
 const warning={code:'feat-ability-prerequisite',abilities:['int','wis'],minimum:13};
 payload.plan.featOptions=[{id:'ritual-caster',name:{ru:'Ритуальный заклинатель'},warnings:[warning]}];
 const {api}=fixture(async()=>Response.json(payload));
 assert.deepEqual(await api.multiclassPlan(q.expectedRevision,multiclassRaise),payload);
 for(const changed of [{...warning,minimum:'high'},{...warning,abilities:123},{...warning,abilities:[]},
   {...warning,abilities:['other']},{...warning,abilities:['int','int']}]){
  payload.plan.featOptions[0].warnings=[changed];
  await assert.rejects(api.multiclassPlan(q.expectedRevision,multiclassRaise),/полный план/);
 }
 api.destroy();
});

test('multiclass transport encodes exactly one versioned selection and preserves technical context',async()=>{
 for(const selection of [multiclassRaise,multiclassEnter,{kind:'manual'}]){
  const calls=[],payload=multiclassReply(selection);
  const f=fixture(async(path,options)=>{calls.push({path,options});return Response.json(payload);});
  assert.deepEqual(await f.api.multiclassPlan(q.expectedRevision,selection),payload);
  const {path,options}=calls[0];
  const url=new URL(path,'http://127.0.0.1');
  assert.equal(url.pathname,'/api/class-advancement/multiclass-plan');
  assert.deepEqual(Object.fromEntries(url.searchParams),{
   version:'1',characterId:q.characterId,expectedRevision:String(q.expectedRevision),...selection,
  });
  assert.equal(options.method,'GET');
  assert.equal(options.credentials,'same-origin');
  assert.equal(options.cache,'no-store');
  assert.equal(options.headers['X-Skaz-Identity'],'test-user');
  assert.equal(options.headers['X-Skaz-View'],'test-window');
  for(const invalid of [{},{kind:'raise',classKey:'origin-wizard',classId:'wizard'},{kind:'manual',classKey:'origin-wizard'}]){
   await assert.rejects(f.api.multiclassPlan(q.expectedRevision,invalid),/Выбери один вариант/);
  }
  assert.equal(calls.length,1);
  f.api.destroy();
 }
});

test('multiclass transport keeps the proposed ability increases tied to the correct preview',async()=>{
 const abilityIncreases={wis:1,cha:1};
 let responseIncreases=abilityIncreases;
 const transport=fixture(async path=>{
  const params=new URL(path,'http://127.0.0.1').searchParams;
  assert.deepEqual(JSON.parse(params.get('abilityIncreases')),abilityIncreases);
  return Response.json({...multiclassReply(),abilityIncreases:responseIncreases});
 });
 const result=await transport.api.multiclassPlan(q.expectedRevision,multiclassRaise,abilityIncreases);
 assert.deepEqual(result.abilityIncreases,abilityIncreases);
 responseIncreases={...abilityIncreases,wis:0,cha:2};
 await assert.rejects(transport.api.multiclassPlan(q.expectedRevision,multiclassRaise,abilityIncreases),/полный план/i);
 await assert.rejects(transport.api.multiclassPlan(q.expectedRevision,multiclassEnter,abilityIncreases),/Выбери один вариант/);
 transport.api.destroy();
});

test('multiclass transport validates the learned spells offered by the selected class step',async()=>{
 const payload=multiclassReply();
 const card={catalogId:'srd51:2014:spell:light',level:0,name:{ru:'Свет',en:'Light'},alreadyInCabinet:true};
 const group={id:'wizard:4:cantrips',kind:'cantrips',count:1,required:true,maximumCircle:0,scope:'srd51',
  options:[card],missing:0};
 payload.plan.spellChoices={preparation:null,bookChoice:null,learning:[group]};
 const f=fixture(async()=>Response.json(payload));
 assert.deepEqual((await f.api.multiclassPlan(q.expectedRevision,multiclassRaise)).plan.spellChoices.learning,[group]);
 group.options=[{...card,level:1}];
 await assert.rejects(f.api.multiclassPlan(q.expectedRevision,multiclassRaise),/полный план/i);
 group.options=[card];
 group.id='bard:4:cantrips';
 await assert.rejects(f.api.multiclassPlan(q.expectedRevision,multiclassRaise),/полный план/i);
 f.api.destroy();
});

test('wrong revision, hero, selection or review branch never acknowledges a preview',async()=>{
 for(const edit of [
  value=>value.version=2,
  value=>value.revision++,
  value=>value.characterId='other-hero',
  value=>value.selection={...multiclassRaise,classKey:'other-class'},
  value=>value.selection={...multiclassRaise,classId:'wizard'},
  value=>value.plan.classKey='other-class',
  value=>value.plan={mode:'review',classId:'wizard',classKey:'origin-wizard'},
  value=>value.plan.classLevel={before:2,after:4},
  value=>value.plan.characterLevel={before:2,after:3},
  value=>value.plan.proficiency=null,
  value=>value.plan.hitPoints={...value.plan.hitPoints,maximumDelta:null},
  value=>value.plan.hitDie=7,
  value=>{value.plan.hitDie=8;value.plan.hitPoints={...value.plan.hitPoints,method:'roll',base:9};},
  value=>value.plan.featChoice={id:'wrong'},
  value=>value.plan.spellcasting={before:null},
  value=>value.plan.spellcasting.after={shared:{slots:[2],effectiveCasterLevel:1},classCircles:{wizard:1},pact:null},
  value=>value.plan.spellChoices={},
  value=>value.plan={mode:'manual',reason:''},
  value=>value.plan=null,
 ]){
  const payload=multiclassReply();
  edit(payload);
  const f=fixture(async()=>Response.json(payload));
  await assert.rejects(f.api.multiclassPlan(q.expectedRevision,multiclassRaise),/полный план/);
  f.api.destroy();
 }
 const f=fixture(async()=>Response.json({error:'Версия игры изменилась'},{status:409}));
 await assert.rejects(f.api.multiclassPlan(q.expectedRevision,multiclassRaise),{status:409});
 f.api.destroy();
});

test('changed choice invalidates late successes and failures while leaving the new plan usable',async()=>{
 for(const oldReply of [Response.json(multiclassReply()),Response.json({error:'Старый запрос'},{status:409})]){
  const late=Promise.withResolvers();
  let requests=0;
  const f=fixture(()=>++requests===1?late.promise:Response.json(multiclassReply(multiclassEnter)));
  const old=f.api.multiclassPlan(q.expectedRevision,multiclassRaise);
  const rejection=assert.rejects(old,{superseded:true});
  assert.deepEqual(await f.api.multiclassPlan(q.expectedRevision,multiclassEnter),multiclassReply(multiclassEnter));
  late.resolve(oldReply);
  await rejection;
  f.api.destroy();
 }
 const late=Promise.withResolvers();
 const f=fixture(()=>late.promise);
 const pending=f.api.multiclassPlan(q.expectedRevision,multiclassRaise);
 const rejection=assert.rejects(pending,/изменились/);
 f.change();
 late.resolve(Response.json(multiclassReply()));
 await rejection;
 f.api.destroy();
});

test('multiclass writes repeat exact input and acknowledge only the requested class, event and hero',async()=>{
 const input=JSON.stringify({...q,version:1,classKey:'profile-fighter'});
 const reply={...saved(),characterSheet:{level:7},multiclassProfile:{classes:[{key:'profile-fighter',level:4}]},
  multiclassRaise:{eventKey:q.mutationId,classKey:'profile-fighter',classLevel:4,characterLevel:7,
   review:{hitPointMethod:'fixed',choice:'manual',maximumBefore:38,maximumAfter:42,agreedWithGm:false,abilityChanges:[],warnings:[]}}};
 const writes=[];
 const f=fixture(async(path,options)=>{
  writes.push({path,body:options.body});
  return Response.json({...reply,replayed:writes.length>1,revision:7+writes.length});
 });
 assert.equal((await f.api.sendMulticlass(input,'raise')).replayed,false);
 assert.equal((await f.api.sendMulticlass(input,'raise')).replayed,true);
 assert.deepEqual(writes,Array(2).fill({path:'/api/class-advancement/multiclass-raise',body:input}));
 await assert.rejects(f.api.sendMulticlass(JSON.stringify({...q,version:1,characterId:'foreign'}),'raise'),/герой/);
 assert.equal(writes.length,2);
 f.api.destroy();

 for(const modify of [
  value=>value.context.characterId='foreign',
  value=>value.affectedContext.characterId='foreign',
  value=>value.multiclassRaise.eventKey='different-mutation',
  value=>value.multiclassRaise.classKey='different-class',
  value=>value.multiclassRaise.classLevel=0,
  value=>value.multiclassRaise.review={},
  value=>delete value.characterSheet,
  value=>delete value.state,
  value=>delete value.multiclassProfile,
  value=>value.revision=2,
 ]){
  const payload=structuredClone(reply);
  modify(payload);
  const bad=fixture(async()=>Response.json(payload));
  await assert.rejects(bad.api.sendMulticlass(input,'raise'),/Повтори ту же команду/);
  bad.api.destroy();
 }
});

test('manual HP can present Wizard book choices even when no automatic spellcasting preview is available',async()=>{
 const selection={kind:'raise',classKey:'profile-wizard'};
 const reply={...multiclassReply(selection),plan:{mode:'manual',reason:'constitution-unconfirmed',classId:'wizard',
  classKey:selection.classKey,classLevel:{before:6,after:7},
  spellChoices:{preparation:null,bookChoice:{id:'wizard:7:spellbook-spells',kind:'spellbook-spells',count:2,
   maximumCircle:4,required:true},bookOptions:{scope:'srd51',options:[],missing:8}}}};
 const readable=fixture(async()=>Response.json(reply));
 assert.deepEqual(await readable.api.multiclassPlan(q.expectedRevision,selection),reply);
 readable.api.destroy();
 const incomplete=structuredClone(reply);
 delete incomplete.plan.spellChoices.bookOptions;
 const rejected=fixture(async()=>Response.json(incomplete));
 await assert.rejects(rejected.api.multiclassPlan(q.expectedRevision,selection),/план/iu);
 rejected.api.destroy();
});

test('Artillerist manual and standard previews validate the shared specialty facts',async()=>{
 const reply=multiclassReply(),scope=multiclassRaise;
 const grant={catalogId:'srd51:2014:spell:shield',sourceKey:'class-specialty-v12-artillerist',level:1,threshold:3};
 const specialtySpells={subclassId:'artificer-artillerist',grants:[grant],unavailable:[
  {catalogId:'srd51:2014:spell:thunderwave',level:1,threshold:3,reason:'spell-card-unconfirmed'},
 ]};
 reply.plan.classId='artificer';
 reply.plan.classLevel={before:2,after:3};
 reply.plan.spellChoices={preparation:null,bookChoice:null,specialtySpells};
 const f=fixture(async()=>Response.json(reply));
 assert.deepEqual(await f.api.multiclassPlan(q.expectedRevision,scope),reply);
 reply.plan.mode='manual';
 reply.plan.reason='constitution-unconfirmed';
 delete reply.plan.entry;
 assert.deepEqual(await f.api.multiclassPlan(q.expectedRevision,scope),reply);
 grant.threshold=5;
 await assert.rejects(f.api.multiclassPlan(q.expectedRevision,scope),/полный план/);
 f.api.destroy();
});

test('legacy subclass facts survive the reviewed plan, manual HP and historical receipt',async()=>{
 const classKey='legacy-druid',selection={kind:'raise',classKey};
 const reply=multiclassReply(selection);
 const grants=[{catalogId:'srd51:2014:spell:create-food-and-water',level:3,threshold:5,
  sourceKey:'class-legacy-subclass-v16-druid-5'}];
 const legacySubclassSpells={subclassId:'druid-land',grants,unavailable:[
  {catalogId:'srd51:2014:spell:protection-from-energy',level:3,threshold:5,reason:'spell-card-unconfirmed'},
 ]};
 Object.assign(reply.plan,{classId:'druid',classLevel:{before:4,after:5},characterLevel:{before:5,after:6},
  spellChoices:{preparation:null,bookChoice:null,legacySubclassSpells}});
 const f=fixture(async()=>Response.json(reply));
 assert.deepEqual(await f.api.multiclassPlan(q.expectedRevision,selection),reply);
 reply.plan.mode='manual';
 reply.plan.reason='constitution-unconfirmed';
 delete reply.plan.entry;
 assert.deepEqual(await f.api.multiclassPlan(q.expectedRevision,selection),reply);

 const value={...saved(),characterSheet:{level:6},multiclassProfile:{classes:[{key:classKey,classId:'druid',level:5}]},
  multiclassRaise:{eventKey:q.mutationId,classKey,classLevel:5,characterLevel:6,
   review:{hitPointMethod:'manual',choice:'manual',maximumBefore:38,maximumAfter:42,agreedWithGm:false,
    abilityChanges:[],warnings:['constitution-unconfirmed'],legacySubclassSpells}}};
 const g=fixture(async()=>Response.json(value));
 const request=JSON.stringify({...q,version:1,classKey});
 assert.deepEqual((await g.api.sendMulticlass(request,'raise')).multiclassRaise.review.legacySubclassSpells,legacySubclassSpells);

 legacySubclassSpells.subclassId='cleric-life';
 await assert.rejects(f.api.multiclassPlan(q.expectedRevision,selection),/полный план/);
 await assert.rejects(g.api.sendMulticlass(request,'raise'),/Повтори ту же команду/);
 legacySubclassSpells.subclassId='druid-land';
 grants[0].threshold=3;
 await assert.rejects(f.api.multiclassPlan(q.expectedRevision,selection),/полный план/);
 await assert.rejects(g.api.sendMulticlass(request,'raise'),/Повтори ту же команду/);
 f.api.destroy();
 g.api.destroy();
});

test('Artificer specialty selection is part of the preview and write receipt',async()=>{
 const subclassId='artificer-artillerist',selection={...multiclassRaise,subclassId};
 const reply=multiclassReply(selection);
 reply.plan.classId='artificer';
 reply.plan.artificerSpecialty={minimumLevel:3,currentId:null,selectedId:subclassId,options:[subclassId],warnings:[]};
 const f=fixture(async()=>Response.json(reply));
 assert.deepEqual(await f.api.multiclassPlan(q.expectedRevision,selection),reply);
 reply.selection={...selection,subclassId:'artificer-armorer'};
 await assert.rejects(f.api.multiclassPlan(q.expectedRevision,selection),/полный план/);
 f.api.destroy();

 const eventKey=q.mutationId,classKey=multiclassRaise.classKey;
 const confirmation={eventKey,classKey,classLevel:3,characterLevel:8,
  review:{hitPointMethod:'fixed',choice:'manual',maximumBefore:38,maximumAfter:42,agreedWithGm:false,abilityChanges:[],warnings:[],
   specialtyChoice:{subclassId,newlyConfirmed:true,warnings:[]}}};
 const result={...saved(),characterSheet:{level:8},multiclassProfile:{classes:[{key:classKey,classId:'artificer',level:3}]},
  multiclassRaise:confirmation};
 const g=fixture(async()=>Response.json(result));
 const input=JSON.stringify({...q,version:1,classKey,subclassId});
 assert.equal((await g.api.sendMulticlass(input,'raise')).multiclassRaise.review.specialtyChoice.subclassId,subclassId);
 confirmation.review.specialtyChoice.subclassId='artificer-armorer';
 await assert.rejects(g.api.sendMulticlass(input,'raise'),/Повтори ту же команду/);
 g.api.destroy();
});

test('Wizard book receipt must confirm the complete requested selection',async()=>{
 const catalogId='srd51:2014:spell:shield',classKey='profile-wizard';
 const input=JSON.stringify({...q,version:1,classKey,bookSelections:[catalogId]});
 const reply={...saved(),characterSheet:{level:7},multiclassProfile:{classes:[{key:classKey,classId:'wizard',level:4}]},
  multiclassRaise:{eventKey:q.mutationId,classKey,classLevel:4,characterLevel:7,
   review:{hitPointMethod:'fixed',choice:'manual',maximumBefore:38,maximumAfter:42,agreedWithGm:false,abilityChanges:[],warnings:[],
    book:{maximumCircle:2,choices:[{catalogId,sourceKey:'level-book-1',warnings:[]}],warnings:['book-choice-count']}}}};
 const accepted=fixture(async()=>Response.json(reply));
 assert.equal((await accepted.api.sendMulticlass(input,'raise')).multiclassRaise.review.book.choices[0].catalogId,catalogId);
 accepted.api.destroy();
 for(const modify of [
  value=>delete value.multiclassRaise.review.book,
  value=>value.multiclassRaise.review.book.choices[0].catalogId='different-card',
  value=>value.multiclassRaise.review.book.choices[0].sourceKey=null,
  value=>value.multiclassProfile.classes[0].classId='artificer',
 ]){
  const payload=structuredClone(reply);
  modify(payload);
  const rejected=fixture(async()=>Response.json(payload));
  await assert.rejects(rejected.api.sendMulticlass(input,'raise'),/Повтори ту же команду/);
  rejected.api.destroy();
 }
});

test('Wizard starting book alone requires a visible missing cantrip choice',async()=>{
 const catalogId='srd51:2014:spell:shield',classKey='new-wizard';
 const input=JSON.stringify({...q,version:1,classId:'wizard',bookSelections:[catalogId]});
 const reply={...saved(),characterSheet:{level:7},multiclassProfile:{classes:[{key:classKey,classId:'wizard',level:1}]},
  multiclassEntry:{eventKey:q.mutationId,classKey,classLevel:1,characterLevel:7,
   review:{hitPointMethod:'fixed',choice:'manual',maximumBefore:38,maximumAfter:42,agreedWithGm:false,abilityChanges:[],warnings:[],
    entry:{training:{}},book:{maximumCircle:1,choices:[{catalogId,sourceKey:'level-book-1',warnings:[]}],warnings:['book-choice-count']},
    classLearning:[{kind:'cantrips',choices:[],warnings:['choice-count']}]}}};
 const f=fixture(async()=>Response.json(reply));
 assert.deepEqual((await f.api.sendMulticlass(input,'enter')).multiclassEntry.review.classLearning,
  [{kind:'cantrips',choices:[],warnings:['choice-count']}]);
 reply.multiclassEntry.review.classLearning[0].warnings=[];
 await assert.rejects(f.api.sendMulticlass(input,'enter'),/Повтори ту же команду/);
 delete reply.multiclassEntry.review.classLearning;
 await assert.rejects(f.api.sendMulticlass(input,'enter'),/Повтори ту же команду/);
 reply.characterSheet.level=21;
 reply.multiclassEntry.characterLevel=21;
 reply.multiclassEntry.review.hitPointMethod='manual';
 reply.multiclassEntry.review.warnings=['character-at-maximum'];
 assert.equal((await f.api.sendMulticlass(input,'enter')).multiclassEntry.characterLevel,21);
 f.api.destroy();
});

test('level learning receipt confirms the chosen group and card for a new class and later step',async()=>{
 const catalogId='srd51:2014:spell:light',classKey='profile-bard',kind='cantrips';
 for(const operation of ['enter','raise']){
  const input=JSON.stringify({...q,version:1,classKey,classId:'bard',spellSelections:{[kind]:[catalogId]}});
  const groups=[{kind,choices:[{catalogId,level:0,reviewed:true,sourceKey:'class-learned-v11-event',warnings:[]}],
   warnings:['choice-count']}];
  const receipt={eventKey:q.mutationId,classKey,classLevel:operation==='enter'?1:4,characterLevel:7,
   review:{hitPointMethod:'fixed',choice:'manual',maximumBefore:38,maximumAfter:42,agreedWithGm:false,abilityChanges:[],warnings:[],
    ...(operation==='enter'?{entry:{training:{}}}:{}),classLearning:groups}};
  const key=operation==='enter'?'multiclassEntry':'multiclassRaise';
  const reply={...saved(),characterSheet:{level:7},multiclassProfile:{classes:[{key:classKey,classId:'bard',level:4}]},[key]:receipt};
  const accepted=fixture(async()=>Response.json(reply));
  assert.deepEqual((await accepted.api.sendMulticlass(input,operation))[key].review.classLearning,groups);
  accepted.api.destroy();
  for(const modify of [
   review=>delete review.classLearning,
   review=>review.classLearning[0].kind='known-spells',
   review=>review.classLearning[0].choices[0].catalogId='different-card',
  ]){
   const payload=structuredClone(reply);
   modify(payload[key].review);
   const rejected=fixture(async()=>Response.json(payload));
   await assert.rejects(rejected.api.sendMulticlass(input,operation),/Повтори ту же команду/);
   rejected.api.destroy();
  }
 }
});

test('replacement transport confirms both the removed source and the selected new spell',async()=>{
 const catalogId='srd51:2014:spell:alarm',newCatalogId='srd51:2014:spell:goodberry',classKey='profile-ranger';
 const sourceKey='old-ranger-spell';
 const input=JSON.stringify({...q,version:1,classKey,spellReplacement:{catalogId,sourceKey,newCatalogId}});
 const reply={...saved(),characterSheet:{level:7},multiclassProfile:{classes:[{key:classKey,classId:'ranger',level:4}]},
  multiclassRaise:{eventKey:q.mutationId,classKey,classLevel:4,characterLevel:7,
   review:{hitPointMethod:'fixed',choice:'manual',maximumBefore:38,maximumAfter:42,agreedWithGm:false,abilityChanges:[],warnings:[],
    classLearning:[{kind:'replace-known-spell',replaces:{catalogId,sourceKey},warnings:[],
     choices:[{catalogId:newCatalogId,sourceKey:'class-learned-v11-event',level:1,reviewed:true,warnings:[]}]}]}}};
 const f=fixture(async()=>Response.json(reply));
 assert.equal((await f.api.sendMulticlass(input,'raise')).multiclassRaise.review.classLearning[0].replaces.sourceKey,sourceKey);
 reply.multiclassRaise.review.classLearning[0].replaces.sourceKey='wizard-origin';
 await assert.rejects(f.api.sendMulticlass(input,'raise'),/Повтори ту же команду/);
 f.api.destroy();
});

test('Artificer transport retains only its own cantrip choice and replacement contract',async()=>{
 const reply=multiclassReply();
 const card={catalogId:'srd51:2014:spell:fire-bolt',name:{ru:'Огненный снаряд',en:'Fire Bolt'},
  level:0,alreadyInCabinet:true};
 const group={kind:'replace-cantrip',id:'artificer:4:replace-cantrip',scope:'artificer-2014',count:1,
  required:false,maximumCircle:0,missing:0,options:[card],
  fromOptions:[{...card,catalogId:'srd51:2014:spell:mending',sourceKey:'artificer-origin'}]};
 reply.plan.classId='artificer';
 reply.plan.spellChoices={preparation:null,bookChoice:null,replacement:group};
 const f=fixture(async()=>Response.json(reply));
 assert.deepEqual(await f.api.multiclassPlan(q.expectedRevision,multiclassRaise),reply);
 group.scope='srd51';
 await assert.rejects(f.api.multiclassPlan(q.expectedRevision,multiclassRaise),/полный план/);
 group.scope='artificer-2014';
 group.fromOptions[0].level=1;
 await assert.rejects(f.api.multiclassPlan(q.expectedRevision,multiclassRaise),/полный план/);
 f.api.destroy();
});

test('confirmation and linking verify immutable class identities even after a later correction',async()=>{
 const payload={...saved(),multiclassProfile:{classes:[{key:'profile-wizard',classId:'wizard',level:4}]}};
 const input=JSON.stringify({...q,version:1,firstClassId:'fighter'});
 const confirm={version:1,mutationId:q.mutationId,firstClassId:'fighter',firstClassKey:'profile-fighter'};
 const link={version:1,mutationId:q.mutationId,classId:'fighter',classKey:'legacy-fighter'};
 for(const [kind,key,receipt] of [['confirm','multiclassConfirmation',confirm],['link','multiclassLink',link]]){
  const success=fixture(async()=>Response.json({...payload,replayed:true,[key]:receipt}));
  assert.equal((await success.api.sendMulticlass(input,kind)).replayed,true);
  success.api.destroy();
  for(const falseKey of [undefined,'profile-wizard','legacy-wizard']){
   const property=kind==='confirm'?'firstClassKey':'classKey';
   const failed=fixture(async()=>Response.json({...payload,[key]:{...receipt,[property]:falseKey}}));
   await assert.rejects(failed.api.sendMulticlass(input,kind),/Повтори ту же команду/);
   failed.api.destroy();
  }
 }
});

test('confirming a specialty verifies the class and explicit selection in the receipt',async()=>{
 const classId='artificer',classKey='profile-artificer',subclassId='artificer-artillerist';
 const input=JSON.stringify({...q,version:1,firstClassId:null,classes:[{classId,level:3,subclassId}]});
 const payload={...saved(),multiclassProfile:{classes:[{classId,key:classKey,level:3}]},
  multiclassConfirmation:{version:1,mutationId:q.mutationId,firstClassId:null,firstClassKey:null,
   specialtyChoices:[{classId,classKey,subclassId}]}};
 const f=fixture(async()=>Response.json(payload));
 assert.deepEqual((await f.api.sendMulticlass(input,'confirm')).multiclassConfirmation.specialtyChoices,
  [{classId,classKey,subclassId}]);
 payload.multiclassConfirmation.specialtyChoices[0].subclassId='artificer-armorer';
 await assert.rejects(f.api.sendMulticlass(input,'confirm'),/Повтори ту же команду/);
 f.api.destroy();
});

test('wizard book options use the class circle and tolerate an explicitly unknown preparation count',async()=>{
 const reply=multiclassReply();
 reply.plan.spellChoices={preparation:null,bookChoice:{id:'wizard:4:spellbook-spells',kind:'spellbook-spells',
  count:2,required:true,maximumCircle:2},bookOptions:{scope:'srd51',missing:0,options:[
   {catalogId:'srd51:2014:spell:web',name:{ru:'Паутина',en:'Web'},level:2,alreadyInCabinet:true},
  ]}};
 const f=fixture(async()=>Response.json(reply));
 assert.deepEqual(await f.api.multiclassPlan(q.expectedRevision,multiclassRaise),reply);
 const options=reply.plan.spellChoices.bookOptions;
 const [card]=options.options;
 delete reply.plan.spellChoices.bookOptions;
 await assert.rejects(f.api.multiclassPlan(q.expectedRevision,multiclassRaise),/полный план/);
 reply.plan.spellChoices.bookOptions={...options,options:[card,card]};
 await assert.rejects(f.api.multiclassPlan(q.expectedRevision,multiclassRaise),/полный план/);
 reply.plan.spellChoices.bookOptions=options;
 card.level=3;
 await assert.rejects(f.api.multiclassPlan(q.expectedRevision,multiclassRaise),/полный план/);
 f.api.destroy();
});

test('manual HP preview retains a validated entry selection and refuses options from a different class',async()=>{
 const reply=multiclassReply(multiclassEnter);
 reply.plan={mode:'manual',reason:'constitution-unconfirmed',entry:reply.plan.entry};
 reply.plan.entry.choiceOptions=[{kind:'skill',scope:'class',ids:['athletics']}];
 const f=fixture(async()=>Response.json(reply));
 assert.deepEqual(await f.api.multiclassPlan(q.expectedRevision,multiclassEnter),reply);
 reply.plan.entry.choiceOptions[0].ids=[null];
 await assert.rejects(f.api.multiclassPlan(q.expectedRevision,multiclassEnter),/полный план/);
 f.api.destroy();
});
