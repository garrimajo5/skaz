import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {openStore} from '../server/store.mjs';
import {createApp} from '../server/app.mjs';
import {reviewedFeatReferences} from '../server/catalog.mjs';
import {templateStats} from '../server/character-stats.mjs';
async function fixture(t,{enabled=true,write=true,featWrites=false}={}){
 const store=openStore(':memory:',{classAdvancement:enabled,featWrites}),ctx=store.read().context,user='advance-http-user';
 const command=extra=>({mutationId:randomUUID(),expectedRevision:store.read().revision,characterId:ctx.characterId,...extra});
 store.saveCharacterStats(command({stats:structuredClone(templateStats)}));store.saveCharacterSheet(command({sheet:{ruleset:'5e-2014',ancestry:'',className:'fighter',subclass:'',level:1,counters:[]}}));
 store.access.apply({action:'bootstrap-owner',userId:user,displayName:'Test',campaignId:ctx.campaignId,characterId:ctx.characterId});
 let live=true;const token='a'.repeat(64),sessions={login(){},logout(){},authenticate:value=>live&&value===token?user:null,check:value=>live&&value===token?user:null};
 const app=createApp(store,{classAdvancement:enabled,sessions,publicOrigin:'https://fixture.invalid',individualWrites:write});await new Promise(r=>app.listen(0,'127.0.0.1',r));
 t.after(async()=>{app.closeAllConnections();await new Promise(r=>app.close(r));store.close();});
 const request=(path,body,headers={})=>fetch('http://127.0.0.1:'+app.address().port+path,{method:body?'POST':'GET',headers:{Origin:'https://fixture.invalid',cookie:'__Host-skaz-session='+token,'X-Skaz-Identity':user,'X-Skaz-View':'advance-http-window','X-Skaz-Client':'local-v1','Content-Type':'application/json',...headers},...(body?{body:JSON.stringify(body)}:{})});
 return {store,request,command,revoke:()=>live=false};
}
const prefix='/api/class-advancement/';
test('class picker and plan both report an exact sheet class without attaching history',async t=>{
 const f=await fixture(t);
 f.store.catalog.installBundled({version:f.store.catalog.previewBundled().version});
 const fighter={slug:'fighter',name:'Воин'};
 for(const [className,sheetClass] of [['  ВОИН  ',fighter],['Fighter',fighter],['Воин 4',null],['Ветеран',null],['Изобретатель',{slug:'artificer',name:'Изобретатель'}],['Artificer',{slug:'artificer',name:'Изобретатель'}]]){
  f.store.saveCharacterSheet(f.command({sheet:{ruleset:'5e-2014',ancestry:'',className,subclass:'',level:4,counters:[]}}));
  const before=f.store.read();
  const picker=await (await f.request(prefix+'classes')).json();
  assert.equal(picker.classId,null,className);
  assert.equal(picker.classes.some(entry=>entry.slug==='artificer'),false);
  assert.deepEqual(picker.sheetClass,sheetClass,className);
  const response=await f.request(prefix+'plan?classId=wizard');
  assert.equal(response.status,200,className);
  const plan=await response.json();
  assert.equal(plan.classId,'wizard');
  assert.deepEqual(plan.sheetClass,sheetClass,className);
  assert.equal(plan.manualAdvancementAvailable,true);
  assert.deepEqual(f.store.read(),before);
 }
});
test('the class list identifies the exact missing profile parts without allowing an incomplete plan',async t=>{
 const f=await fixture(t),{characterSheet,characterStats}=f.store.read();
 for(const [sheet,stats,missingProfileParts] of [
  [null,null,['sheet','stats']],
  [characterSheet,null,['stats']],
  [null,characterStats,['sheet']],
  [characterSheet,characterStats,[]]
 ]){
  f.store.saveCharacterSheet(f.command({sheet}));
  f.store.saveCharacterStats(f.command({stats}));
  const before=f.store.read();
  const info=await (await f.request(prefix+'classes')).json();
  assert.deepEqual(info.missingProfileParts,missingProfileParts);
  assert.equal(info.ready,missingProfileParts.length===0);
  assert.equal((await f.request(prefix+'plan?classId=fighter')).status,info.ready?200:409);
  assert.deepEqual(f.store.read(),before);
 }
});
test('protected advancement plans offer the full feat catalog only at each class’s ASI levels', async t => {
 const f=await fixture(t,{featWrites:true});
 f.store.catalog.installBundled({version:f.store.catalog.previewBundled().version});
 f.store.catalog.importEntries({schemaVersion:1,entries:reviewedFeatReferences()},{apply:true,withBundledLinks:true});

 const catalogIds=[];
 for(const offset of [0,100]){
  const response=await f.request('/api/catalog?kind=mechanic&mechanicCategory=feat&limit=100&offset='+offset);
  assert.equal(response.status,200);
  const page=await response.json();
  assert.equal(page.total,105);
  catalogIds.push(...page.entries.map(entry=>entry.id));
 }
 assert.equal(new Set(catalogIds).size,105);
 catalogIds.sort();

 // SRD 5.1 class tables are the expected schedule, independent of the planner.
 const ordinary=[4,8,12,16,19];
 const levelsByClass={barbarian:ordinary,bard:ordinary,cleric:ordinary,druid:ordinary,
  fighter:[4,6,8,12,14,16,19],monk:ordinary,paladin:ordinary,ranger:ordinary,
  rogue:[4,8,10,12,16,19],sorcerer:ordinary,warlock:ordinary,wizard:ordinary};
 const classResponse=await f.request(prefix+'classes');
 assert.equal(classResponse.status,200);
 const {classes}=await classResponse.json();
 assert.deepEqual(classes.map(({slug})=>slug).sort(),Object.keys(levelsByClass).sort());
 const kind='ability-score-improvement-or-feat';
 for(const [classId,levels] of Object.entries(levelsByClass)){
  for(let fromLevel=1;fromLevel<=20;fromLevel++){
   const context=classId+' from '+fromLevel;
   f.store.saveCharacterSheet(f.command({sheet:{ruleset:'5e-2014',ancestry:'',className:classId,subclass:'',level:fromLevel,counters:[]}}));
   const before=f.store.read();
   const response=await f.request(prefix+'plan?classId='+classId);
   const view=await response.json();
   assert.equal(response.status,200,context+' '+(view.error??''));
   assert.equal(view.fromLevel,fromLevel,context);
   assert.equal(view.atMaximum,fromLevel===20,context);
   const choice=view.plan.choices.filter(item=>item.kind===kind);
   if(levels.includes(fromLevel+1)){
    assert.deepEqual(choice,[{id:classId+':'+(fromLevel+1)+':'+kind,kind,count:1,required:true}],context);
    assert.deepEqual(view.featOptions.map(({id})=>id).sort(),catalogIds,context);
   }else{
    assert.deepEqual(choice,[],context);
    assert.ok(!Object.hasOwn(view,'featOptions'),context);
   }
   assert.equal(f.store.read().revision,before.revision,context);
  }
 }
});

test('verified catalog lookup keeps an installed feat readable and rejects altered same-ID text', async t=>{
 const f=await fixture(t,{featWrites:true});
 const candidate=reviewedFeatReferences().find(entry=>entry.id==='legacy:2014:mechanic:feat-grappler');
 const id=new URLSearchParams({id:candidate.id});
 const route='/api/catalog/entry?'+id;
 const before=f.store.read();
 assert.equal((await f.request(route+'&reviewed=1')).status,404);
 f.store.catalog.installBundled({version:f.store.catalog.previewBundled().version});
 f.store.catalog.importEntries({schemaVersion:1,entries:[candidate]},{apply:true,withBundledLinks:true});
 const checked=await f.request(route+'&includeMaterials=1&reviewed=1');
 assert.equal(checked.status,200);
 assert.equal((await checked.json()).entry.text,candidate.text);
 assert.equal((await f.request(route+'&reviewed=0')).status,400);
 assert.equal((await f.request(route+'&reviewed=1&reviewed=1')).status,400);
 assert.deepEqual(f.store.read(),before);

 const unprotected=openStore(':memory:');
 t.after(()=>unprotected.close());
 const edited={...candidate,text:'Личное толкование',links:[]};
 unprotected.catalog.importEntries({schemaVersion:1,entries:[edited]},{apply:true});
 assert.equal(unprotected.catalog.lookup(id).entry.text,edited.text);
 assert.throws(()=>unprotected.catalog.lookup(new URLSearchParams({id:candidate.id,reviewed:'1'})),{status:404});
});

test('the verified reader leaves a feat readable when an installed dependency is personal',async t=>{
 const f=await fixture(t,{featWrites:true});
 const candidate=reviewedFeatReferences().find(entry=>entry.id==='legacy:2014:mechanic:feat-grappler');
 f.store.catalog.installBundled({version:f.store.catalog.previewBundled().version});
 f.store.catalog.importEntries({schemaVersion:1,entries:[candidate]},{apply:true,withBundledLinks:true});
 const [linkedId]=candidate.links;
 assert.equal(candidate.links.length,1);
 const linked=f.store.catalog.lookup(new URLSearchParams({id:linkedId})).entry;
 const route='/api/catalog/entry?'+new URLSearchParams({id:candidate.id,reviewed:'1'});
 const canonical=await f.request(route);
 assert.equal(canonical.status,200);
 assert.equal((await canonical.json()).related[0].id,linkedId);

 const local=openStore(':memory:');
 t.after(()=>local.close());
 const edited={...linked,text:'Моя заметка о связанном правиле',links:[]};
 local.catalog.importEntries({schemaVersion:1,entries:[candidate,edited]},{apply:true});
 const before=local.read();
 const checked=local.catalog.lookup(new URLSearchParams({id:candidate.id,reviewed:'1'}));
 assert.equal(checked.entry.text,candidate.text);
 assert.deepEqual(checked.related,[]);
 assert.equal(local.catalog.lookup(new URLSearchParams({id:candidate.id})).related[0].id,linkedId);
 assert.equal(local.catalog.lookup(new URLSearchParams({id:linkedId})).entry.text,edited.text);
 assert.throws(()=>local.catalog.lookup(new URLSearchParams({id:linkedId,reviewed:'1'})),{status:404});
 assert.deepEqual(local.read(),before);
});

test('preview and apply reject a different edition of the same installed feat without writing',async t=>{
 const f=await fixture(t,{featWrites:true});
 f.store.catalog.installBundled({version:f.store.catalog.previewBundled().version});
 const id='legacy:2014:mechanic:feat-grappler';
 const reference=reviewedFeatReferences().find(entry=>entry.id===id);
 f.store.catalog.importEntries({schemaVersion:1,entries:[reference]},{apply:true,withBundledLinks:true});
 f.store.saveCharacterSheet(f.command({sheet:{ruleset:'5e-2014',ancestry:'',className:'fighter',subclass:'',level:5,counters:[]}}));
 const before=f.store.read();
 const view=await (await f.request(prefix+'plan?classId=fighter')).json();
 const option=view.featOptions.find(item=>item.id===id);
 const expected=createHash('sha256').update(JSON.stringify(reference)).digest('hex');
 const oldEdition={...reference,text:'Previously viewed synthetic text. '+reference.text};
 const stale=createHash('sha256').update(JSON.stringify(oldEdition)).digest('hex');
 assert.notEqual(stale,expected);
 assert.equal(option.referenceVersion,expected);
 const choiceId=view.plan.choices.find(row=>row.kind==='ability-score-improvement-or-feat').id;
 const make=extras=>f.command({classId:'fighter',fromLevel:5,hpMethod:'fixed',hpRoll:null,
  choices:{[choiceId]:{feat:{catalogId:id,agreedWithGm:true,...extras}}},reviewedFeatures:view.plan.requiresFeatureReview});
 const staleCommand=make({referenceVersion:stale});
 const goodCommand=make({referenceVersion:expected});
 for(const route of ['preview','apply']){
  const staleResponse=await f.request(prefix+route,staleCommand);
  assert.equal(staleResponse.status,409);
  assert.match((await staleResponse.json()).error,/карточка изменилась/i);
  assert.equal((await f.request(prefix+route,make({referenceVersion:null}))).status,422);
  assert.equal((await f.request(prefix+route,make({name:'Другая черта',referenceVersion:expected}))).status,422);
  assert.deepEqual(f.store.read(),before);
 }
 assert.equal((await f.request(prefix+'preview',make({}))).status,200);
 const preview=await (await f.request(prefix+'preview',goodCommand)).json();
 assert.deepEqual(preview.feat,{catalogId:id,agreedWithGm:true});
 assert.deepEqual(f.store.read(),before);

 const applied=await f.request(prefix+'apply',goodCommand);
 assert.equal(applied.status,200);
 const result=await applied.json();
 assert.equal(result.revision,before.revision+1);
 assert.deepEqual(result.advancement.events[0].feat,preview.feat);
 assert.equal(result.classFeats.length,1);
 const replay=await (await f.request(prefix+'apply',goodCommand)).json();
 assert.equal(replay.replayed,true);
 assert.equal(replay.revision,result.revision);
 const changed=structuredClone(goodCommand);
 changed.choices[choiceId].feat.referenceVersion=stale;
 assert.equal((await f.request(prefix+'apply',changed)).status,409);
 assert.equal(f.store.read().revision,result.revision);
});

test('invalid hit rolls identify the field without changing the saved character',async t=>{
 const f=await fixture(t);
 const {plan,hitDie}=await (await f.request(prefix+'plan?classId=fighter')).json();
 const before=f.store.read();
 for(const path of ['preview','apply']){
  for(const hpRoll of [null,1.5,0,hitDie+1]){
   const q=f.command({classId:'fighter',fromLevel:1,hpMethod:'roll',hpRoll,choices:{},reviewedFeatures:plan.requiresFeatureReview});
   const result=await f.request(prefix+path,q);
   assert.equal(result.status,422);
   const payload=await result.json();
   assert.equal(payload.field,'hpRoll');
   assert.match(payload.error,/Введи целый результат броска/);
   if(Number.isInteger(hpRoll))assert.match(payload.error,new RegExp('от 1 до '+hitDie));
   assert.deepEqual(f.store.read(),before);
  }
 }
 const valid=f.command({classId:'fighter',fromLevel:1,hpMethod:'roll',hpRoll:hitDie,choices:{},reviewedFeatures:plan.requiresFeatureReview});
 assert.equal((await f.request(prefix+'preview',valid)).status,200);
 assert.deepEqual(f.store.read(),before);
});

test('scoped HTTP preview writes nothing, apply is atomic and exact retry is safe',async t=>{
 const f=await fixture(t),classes=await f.request(prefix+'classes');assert.equal(classes.status,200);assert.equal((await classes.json()).classes.length,12);
 const planResponse=await f.request(prefix+'plan?classId=fighter');assert.equal(planResponse.status,200);const plan=await planResponse.json();assert.equal(plan.fromLevel,1);
 f.store.catalog.installBundled({version:f.store.catalog.previewBundled().version});
 const potion='srd51:2014:item:potion-of-healing';
 f.store.addInventory(f.command({catalogId:potion,quantity:2}));
 const q=f.command({classId:'fighter',fromLevel:1,hpMethod:'fixed',hpRoll:null,choices:{},reviewedFeatures:plan.plan.requiresFeatureReview}),before=f.store.read();
 const preview=await f.request(prefix+'preview',q);assert.equal(preview.status,200);assert.equal((await preview.json()).hitPoints.maximumDelta,8);assert.deepEqual(f.store.read(),before);
 const saved=await f.request(prefix+'apply',q);assert.equal(saved.status,200);
 const receipt=await saved.json();
 assert.equal(receipt.characterSheet.level,2);
 assert.equal(receipt.inventory.find(item=>item.catalogId===potion).quantity,2);
 assert.equal(receipt.revision,before.revision+1);
 const replay=await (await f.request(prefix+'apply',q)).json();
 assert.equal(replay.replayed,true);assert.equal(replay.revision,receipt.revision);
 assert.deepEqual(replay.inventory,receipt.inventory);
 const reconciled=await (await f.request('/api/workspace?include=inventory')).json();
 assert.equal(reconciled.revision,receipt.revision);assert.deepEqual(reconciled.context,receipt.context);
 assert.deepEqual(reconciled.inventory,receipt.inventory);
 assert.equal((await f.request(prefix+'apply',{...q,hpMethod:'roll',hpRoll:10})).status,409);
 const exported=await f.request('/api/export/active-v13');assert.equal(exported.status,200);assert.equal((await exported.json()).advancement.level,2);
 assert.equal((await f.request('/api/export/active-v12')).status,409);
 f.revoke();assert.equal((await f.request(prefix+'apply',q)).status,401);
});
test('the preview reports the exact stored ability and hit totals, including retroactive gain',async t=>{
 const f=await fixture(t);
 f.store.saveCharacterSheet(f.command({sheet:{ruleset:'5e-2014',ancestry:'',className:'Воин',subclass:'',level:3,counters:[]}}));
 f.store.update(f.command({label:'Synthetic health',state:{...f.store.read().state,hp:12,maxHp:30,tempHp:5}}));
 const current=f.store.read();
 const view=await (await f.request(prefix+'plan?classId=fighter')).json();
 const choice=view.plan.choices.find(row=>row.kind==='ability-score-improvement-or-feat');
 const q=f.command({classId:'fighter',fromLevel:3,hpMethod:'fixed',hpRoll:null,choices:{[choice.id]:{increases:{str:0,dex:0,con:2,int:0,wis:0,cha:0}}},reviewedFeatures:view.plan.requiresFeatureReview});
 const response=await f.request(prefix+'preview',q);
 assert.equal(response.status,200);
 const preview=await response.json();
 assert.deepEqual(preview.abilityChanges,[{id:'con',before:14,after:16}]);
 assert.deepEqual(preview.hitPoints,{method:'fixed',base:6,constitutionModifier:3,fromLevel:9,retroactive:3,maximumDelta:12,beforeMaximum:30,afterMaximum:42,current:12});
 assert.deepEqual(f.store.read(),current);
 const applied=await f.request(prefix+'apply',q);
 assert.equal(applied.status,200);
 const saved=await applied.json();
 assert.equal(saved.characterStats.abilities.con,preview.abilityChanges[0].after);
 assert.equal(saved.state.maxHp,preview.hitPoints.afterMaximum);
 assert.equal(saved.state.hp,preview.hitPoints.current);
 assert.equal(saved.state.tempHp,current.state.tempHp);
 assert.equal(saved.revision,current.revision+1);
});
test('a spell choice rejection identifies its server-planned group and writes nothing',async t=>{
 const f=await fixture(t);
 f.store.catalog.installBundled({version:f.store.catalog.previewBundled().version});
 f.store.saveCharacterSheet(f.command({sheet:{ruleset:'5e-2014',ancestry:'',className:'Волшебник',subclass:'',level:4,counters:[]}}));
 const before=f.store.read();
 const view=await (await f.request(prefix+'plan?classId=wizard')).json();
 const choice=view.plan.choices.find(row=>row.kind==='spellbook-spells');
 const spellIds=view.options[choice.id].slice(0,choice.count).map(spell=>spell.spellId);
 const q=f.command({classId:'wizard',fromLevel:4,hpMethod:'fixed',hpRoll:null,choices:{[choice.id]:spellIds.slice(0,1)},reviewedFeatures:view.plan.requiresFeatureReview});
 for(const route of ['preview','apply']){
  const error=await f.request(prefix+route,q);
  assert.equal(error.status,422);
  assert.deepEqual(await error.json(),{error:'Нужно выбрать 2 разных заклинаний',choiceId:choice.id});
  assert.deepEqual(f.store.read(),before);
 }
 q.choices[choice.id]=spellIds;
 assert.equal((await f.request(prefix+'preview',q)).status,200);
 assert.deepEqual(f.store.read(),before);
});
test('HTTP binding and advancement preserve origin, identity, readonly and explicit capability checks',async t=>{
 const f=await fixture(t,{write:false}),plan=await (await f.request(prefix+'plan?classId=fighter')).json();
 const q=f.command({classId:'fighter',fromLevel:1,hpMethod:'fixed',hpRoll:null,choices:{},reviewedFeatures:plan.plan.requiresFeatureReview});
 assert.equal((await f.request(prefix+'apply',q)).status,403);
 const binding=f.command({classId:'fighter',bindings:[],create:['class-fighter-second-wind']});assert.equal((await f.request(prefix+'bind',binding)).status,403);
 assert.equal((await f.request(prefix+'preview',q,{'X-Skaz-Client':''})).status,403);
 assert.equal((await f.request(prefix+'classes',null,{Origin:'https://evil.invalid'})).status,403);
 assert.equal((await f.request(prefix+'classes',null,{'X-Skaz-Identity':'other-user'})).status,401);
 assert.equal((await f.request(prefix+'plan?classId=fighter&classId=wizard')).status,422);
 assert.equal((await f.request(prefix+'plan?classId=unknown')).status,422);
 const disabled=await fixture(t,{enabled:false});assert.equal((await disabled.request(prefix+'classes')).status,404);assert.equal((await disabled.request('/api/export/active-v13')).status,404);
 assert.throws(()=>createApp(disabled.store,{classAdvancement:true}),/совместимого/);
});


test('enabled authenticated shell serves every advancement module and disabled mode hides capability',async t=>{
 const enabled=await fixture(t),disabled=await fixture(t,{enabled:false});
 const html=await (await enabled.request('/')).text();
 assert.match(html,/data-class-advancement="enabled"/);
 for(const name of ['class-advancement-transport.js','catalog-search.js','class-advancement.js','class-advancement-shell.js']){
  assert.ok(html.includes(name));const response=await enabled.request('/'+name);
  assert.equal(response.status,200,name);assert.match(response.headers.get('content-type'),/javascript/);
 }
 assert.doesNotMatch(await(await disabled.request('/')).text(),/data-class-advancement="enabled"/);
});

test('HTTP class help is read-only and translated labels cannot replace stable receipt keys',async t=>{
 const f=await fixture(t),before=f.store.read();
 const response=await f.request(prefix+'plan?classId=fighter');assert.equal(response.status,200);const {plan}=await response.json();
 assert.deepEqual(f.store.read(),before);
 assert.equal(plan.featureDetails.find(d=>d.key==='Action Surge (one use)').name,'Всплеск действий');
 assert.ok(plan.priorFeatureDetails.some(d=>d.key==='Second Wind'));
 const q=f.command({classId:'fighter',fromLevel:1,hpMethod:'fixed',hpRoll:null,choices:{},reviewedFeatures:['Всплеск действий']});
 assert.equal((await f.request(prefix+'preview',q)).status,422);assert.deepEqual(f.store.read(),before);
 q.reviewedFeatures=['Action Surge (one use)'];assert.equal((await f.request(prefix+'apply',q)).status,200);
 const exported=await (await f.request('/api/export/active-v13')).json();
 assert.deepEqual(exported.advancement.events[0].featuresReviewed,['Action Surge (one use)']);
 assert.ok(!JSON.stringify(exported.advancement).includes('featureDetails'));
});


test('HTTP style choices are class-specific, mandatory, persistent and read-only in previews',async t=>{
 const f=await fixture(t);
 f.store.saveCharacterSheet(f.command({sheet:{ruleset:'5e-2014',ancestry:'',className:'paladin',subclass:'',level:1,counters:[]}}));
 const before=f.store.read(),response=await f.request(prefix+'plan?classId=paladin');assert.equal(response.status,200);const view=await response.json();
 assert.deepEqual(view.styleOptions['paladin:2:fighting-style'].map(s=>s.id),['defense','dueling','great-weapon-fighting','protection']);
 assert.equal(view.styleOptions['paladin:2:fighting-style'][0].name,'Оборона');assert.deepEqual(view.selectedStyles,[]);
 const q=f.command({classId:'paladin',fromLevel:1,hpMethod:'fixed',hpRoll:null,choices:{'paladin:2:fighting-style':['defense']},reviewedFeatures:view.plan.requiresFeatureReview});
 for(const invalid of [[],['archery'],['Оборона'],['defense','dueling'],null,'defense']){
  const bad={...q,choices:{'paladin:2:fighting-style':invalid}};
  assert.equal((await f.request(prefix+'preview',bad)).status,422);assert.equal((await f.request(prefix+'apply',bad)).status,422);assert.deepEqual(f.store.read(),before);
 }
 assert.equal((await f.request(prefix+'preview',q)).status,200);assert.deepEqual(f.store.read(),before);
 const saved=await(await f.request(prefix+'apply',q)).json();assert.equal(saved.characterSheet.level,2);assert.equal(saved.advancement.styles[0].id,'defense');assert.deepEqual(saved.characterStats,before.characterStats);
 const next=await(await f.request(prefix+'plan?classId=paladin')).json();assert.equal(next.selectedStyles[0].name,'Оборона');assert.deepEqual(next.styleOptions,{});assert.ok(next.plan.choices.some(c=>c.kind==='subclass'));
 assert.equal((await(await f.request(prefix+'apply',q)).json()).replayed,true);
 assert.equal((await f.request(prefix+'apply',{...q,choices:{'paladin:2:fighting-style':['dueling']}})).status,409);
 const exported=await(await f.request('/api/export/active-v13')).json();assert.equal(exported.advancement.version,2);assert.equal(exported.advancement.styles[0].sourcePage,31);
});


test('HTTP metamagic preview and save preserve chosen IDs while unknown prior choices stay blocked',async t=>{
 const f=await fixture(t);f.store.catalog.installBundled({version:f.store.catalog.previewBundled().version});
 f.store.saveCharacterSheet(f.command({sheet:{ruleset:'5e-2014',ancestry:'',className:'sorcerer',subclass:'',level:2,counters:[]}}));
 const view=await(await f.request(prefix+'plan?classId=sorcerer')).json(),key='sorcerer:3:metamagic';assert.equal(view.metamagicOptions[key].length,8);
 const choices={[key]:['careful-spell','twinned-spell']};for(const c of view.plan.choices)if(c.required&&c.kind!=='metamagic')choices[c.id]=view.options[c.id].slice(0,c.count).map(s=>s.spellId);
 const q=f.command({classId:'sorcerer',fromLevel:2,hpMethod:'fixed',hpRoll:null,choices,reviewedFeatures:view.plan.requiresFeatureReview}),before=f.store.read();
 assert.equal((await f.request(prefix+'preview',q)).status,200);assert.deepEqual(f.store.read(),before);
 assert.equal((await f.request(prefix+'apply',{...q,choices:{...choices,[key]:['careful-spell']}})).status,422);assert.deepEqual(f.store.read(),before);
 const saved=await(await f.request(prefix+'apply',q)).json();assert.equal(saved.advancement.version,3);assert.equal(saved.advancement.metamagic.length,2);assert.equal((await(await f.request(prefix+'apply',q)).json()).replayed,true);
 const next=await(await f.request(prefix+'plan?classId=sorcerer')).json();assert.equal(next.selectedMetamagic.length,2);assert.deepEqual(next.metamagicOptions,{});
 const baseline=await fixture(t);baseline.store.saveCharacterSheet(baseline.command({sheet:{ruleset:'5e-2014',ancestry:'',className:'sorcerer',subclass:'',level:9,counters:[]}}));baseline.store.catalog.installBundled({version:baseline.store.catalog.previewBundled().version});
 const blocked=await(await baseline.request(prefix+'plan?classId=sorcerer')).json();assert.deepEqual(blocked.metamagicOptions,{});assert.match(blocked.choiceNotices['sorcerer:10:metamagic'],/не подтверждены/);
});

test('HTTP warlock choices and pact depend on verified facts, retain ritual-only origins, and replay once',async t=>{
 const f=await fixture(t);f.store.catalog.installBundled({version:f.store.catalog.previewBundled().version});
 f.store.saveCharacterSheet(f.command({sheet:{ruleset:'5e-2014',ancestry:'',className:'warlock',subclass:'',level:1,counters:[]}}));
 let view=await(await f.request(prefix+'plan?classId=warlock')).json();assert.equal(view.invocationOptions['warlock:2:invocations'].filter(o=>o.eligible).length,11);
 let q=f.command({classId:'warlock',fromLevel:1,hpMethod:'fixed',hpRoll:null,choices:{'warlock:2:invocations':['armor-of-shadows','devils-sight'],'warlock:2:known-spells':[view.options['warlock:2:known-spells'][0].spellId]},reviewedFeatures:view.plan.requiresFeatureReview});
 const before=f.store.read();assert.equal((await f.request(prefix+'preview',q)).status,200);assert.deepEqual(f.store.read(),before);
 for(const ids of [['agonizing-blast','devils-sight'],['chains-of-carceri','devils-sight'],['armor-of-shadows','armor-of-shadows']])assert.equal((await f.request(prefix+'apply',{...q,choices:{...q.choices,'warlock:2:invocations':ids}})).status,422);
 assert.deepEqual(f.store.read(),before);assert.equal((await f.request(prefix+'apply',q)).status,200);assert.equal((await(await f.request(prefix+'apply',q)).json()).replayed,true);
 view=await(await f.request(prefix+'plan?classId=warlock')).json();assert.equal(view.selectedInvocations.length,2);assert.equal(view.pactOptions.length,3);assert.ok(view.pactCantrips.length>=20);
 const rituals=view.ritualOptions.slice(0,2).map(o=>o.id),cantrips=view.pactCantrips.slice(0,3).map(o=>o.spellId);
 q=f.command({classId:'warlock',fromLevel:2,hpMethod:'fixed',hpRoll:null,choices:{'warlock:3:pact-boon':{id:'tome',cantrips},'warlock:3:known-spells':[view.options['warlock:3:known-spells'][0].spellId],'warlock:3:replace-invocation':{remove:'armor-of-shadows',add:{id:'book-of-ancient-secrets',rituals}}},reviewedFeatures:view.plan.requiresFeatureReview});
 const prior=f.store.read();const bad=structuredClone(q);bad.choices['warlock:3:replace-invocation'].add.rituals=[rituals[0],rituals[0]];assert.equal((await f.request(prefix+'apply',bad)).status,422);assert.deepEqual(f.store.read(),prior);
 const response=await f.request(prefix+'apply',q);assert.equal(response.status,200);const saved=await response.json();assert.equal(saved.advancement.pact.id,'tome');assert.deepEqual(saved.advancement.invocations[1].replacement.add.rituals,rituals);assert.equal((await(await f.request(prefix+'apply',q)).json()).replayed,true);
 for(const id of cantrips)assert.ok(saved.spellbook.some(o=>o.catalogId===id));for(const id of rituals)assert.equal(saved.spellbook.some(o=>o.catalogId===id),prior.spellbook.some(o=>o.catalogId===id)||q.choices['warlock:3:known-spells'].includes(id));
 view=await(await f.request(prefix+'plan?classId=warlock')).json();assert.equal(view.selectedInvocations.find(o=>o.id==='book-of-ancient-secrets').ritualNames.length,2);
 assert.equal((await(await f.request('/api/export/active-v13')).json()).advancement.version,4);
});

test('HTTP maximum-level reference is read-only while level twenty-one commands remain rejected',async t=>{
 const f=await fixture(t);f.store.saveCharacterSheet(f.command({sheet:{ruleset:'5e-2014',ancestry:'',className:'warlock',subclass:'',level:20,counters:[]}}));const before=f.store.read();
 const response=await f.request(prefix+'plan?classId=warlock');assert.equal(response.status,200);const view=await response.json();assert.equal(view.atMaximum,true);assert.equal(view.plan.choices.length,0);assert.ok(view.plan.priorFeatureDetails.some(f=>f.id==='warlock-eldritch-master'));assert.deepEqual(f.store.read(),before);
 assert.equal((await f.request(prefix+'apply',f.command({classId:'warlock',fromLevel:20,hpMethod:'fixed',hpRoll:null,choices:{},reviewedFeatures:[]}))).status,422);assert.deepEqual(f.store.read(),before);
 f.store.saveCharacterSheet(f.command({sheet:{...before.characterSheet,level:21}}));
 const manual=f.store.read();
 const manualPlan=await f.request(prefix+'plan?classId=warlock');
 assert.equal(manualPlan.status,200);
 const reference=await manualPlan.json();
 assert.equal(reference.fromLevel,21);
 assert.equal(reference.atMaximum,true);
 assert.equal(reference.plan.referenceLevel,20);
 assert.deepEqual(reference.plan,view.plan);
 assert.deepEqual(reference.resourceSetup,[]);
 const aboveLimit=f.command({classId:'warlock',fromLevel:21,hpMethod:'fixed',hpRoll:null,choices:{},reviewedFeatures:[]});
 assert.equal((await f.request(prefix+'preview',aboveLimit)).status,422);
 assert.equal((await f.request(prefix+'apply',aboveLimit)).status,422);
 assert.deepEqual(f.store.read(),manual);
});

test('cookie API confirms subclass explicitly, persists it with spells and rejects forged transfer and readonly writes',async t=>{
 const f=await fixture(t);f.store.catalog.installBundled({version:f.store.catalog.previewBundled().version});f.store.saveCharacterSheet(f.command({sheet:{ruleset:'5e-2014',ancestry:'',className:'wizard',subclass:'',level:1,counters:[]}}));
 const v=await(await f.request(prefix+'plan?classId=wizard')).json();assert.deepEqual(v.subclassOptions.map(o=>o.id),['wizard-evocation']);
 const choices={'wizard:2:subclass':{id:'wizard-evocation'}};for(const c of v.plan.choices)if(c.required&&c.kind!=='subclass')choices[c.id]=v.options[c.id].slice(0,c.count).map(o=>o.spellId);
 const q=f.command({classId:'wizard',fromLevel:1,hpMethod:'fixed',hpRoll:null,choices,reviewedFeatures:v.plan.requiresFeatureReview}),before=f.store.read();
 assert.equal((await f.request(prefix+'preview',q)).status,200);assert.deepEqual(f.store.read(),before);
 const bad=structuredClone(q);bad.choices['wizard:2:subclass']={id:'fighter-champion'};assert.equal((await f.request(prefix+'apply',bad)).status,422);assert.deepEqual(f.store.read(),before);
 const response=await f.request(prefix+'apply',q);assert.equal(response.status,200);const saved=await response.json();assert.equal(saved.advancement.version,5);assert.equal(saved.characterSheet.subclass,'Школа воплощения');assert.equal((await(await f.request(prefix+'apply',q)).json()).replayed,true);
 const next=await(await f.request(prefix+'plan?classId=wizard')).json();assert.equal(next.selectedSubclass.id,'wizard-evocation');
 const exported=await(await f.request('/api/export/active-v13')).json();exported.advancement.subclass.sourcePage=1;
 const state=f.store.read();assert.equal((await f.request('/api/import/active',{mutationId:randomUUID(),expectedRevision:state.revision,destination:'new-campaign',file:exported})).status,422);assert.deepEqual(f.store.read(),state);
 const readonly=await fixture(t,{write:false});assert.equal((await readonly.request(prefix+'apply',q)).status,403);f.revoke();assert.equal((await f.request(prefix+'plan?classId=wizard')).status,401);
});


test('explicit multiclass labels keep the manual sheet while every automatic path declines the calculation',async t=>{
 const f=await fixture(t);
 const sheet={...f.store.read().characterSheet,className:'Изобретатель 3 / Волшебник 6',level:9};
 for(const className of [sheet.className,'Изобретатель (Артиллерист) 3 / Волшебник (Воплощение) 6',
  'Изобретатель — 3 / Волшебник — 6','Изобретатель ур. 3 • Волшебник ур. 6']){
  f.store.saveCharacterSheet(f.command({sheet:{...sheet,className}}));
  const before=f.store.read();
  const classes=await (await f.request(prefix+'classes')).json();
  assert.match(classes.automaticRestriction,/несколько классов/,className);
  assert.equal(classes.ready,true);
  const q=f.command({classId:'wizard',fromLevel:9,hpMethod:'fixed',hpRoll:null,choices:{},reviewedFeatures:[]});
  const bind=f.command({classId:'fighter',bindings:[],create:['class-fighter-second-wind']});
  for(const [path,body] of [['plan?classId=wizard',null],['preview',q],['apply',q],['bind',bind]]){
   const response=await f.request(prefix+path,body);
   assert.equal(response.status,409,path);
   assert.match((await response.json()).error,/несколько классов/);
  }
  assert.deepEqual(f.store.read(),before);
 }
 const before=f.store.read();
 f.store.saveCharacterSheet(f.command({sheet:{...sheet,className:'Изобретатель 3 / Волшебник 7',level:10}}));
 const saved=f.store.read();
 assert.equal(saved.characterSheet.level,10);
 assert.equal(saved.characterSheet.className,'Изобретатель 3 / Волшебник 7');
 assert.deepEqual(saved.state,before.state);
 assert.deepEqual(saved.spellbook,before.spellbook);
 assert.equal(saved.advancement,before.advancement);
});
