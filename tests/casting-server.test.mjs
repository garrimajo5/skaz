import test from 'node:test';import assert from 'node:assert/strict';import{randomUUID}from'node:crypto';import{mkdtempSync}from'node:fs';import{join}from'node:path';import{tmpdir}from'node:os';import{DatabaseSync}from'node:sqlite';
import{openStore}from'../server/store.mjs';import{bundledCatalog}from'../server/bundled-catalog.mjs';import Casting from'../client/casting.js';
import vm from 'node:vm';import{readFileSync}from'node:fs';
const bundle=bundledCatalog().bundle;
const focus=bundle.entries.find(e=>e.kind==='spell'&&e.spell.level===2&&e.spell.concentration);
const cantrip=bundle.entries.find(e=>e.kind==='spell'&&e.spell.level===0&&!e.spell.concentration);
const cmd=(s,fields)=>({mutationId:randomUUID(),expectedRevision:s.read().revision,...fields});
function setup(file=':memory:'){const s=openStore(file);s.catalog.importEntries(bundle,{apply:true});for(const e of[focus,cantrip])s.setSpell(cmd(s,{characterId:s.read().context.characterId,catalogId:e.id,status:'prepared'}));s.update(cmd(s,{label:'Fixture',state:{...s.read().state,concentration:'Previous',concentrationChecks:[{id:'damage-before',spell:'Previous',damage:2,dc:10}]}}));return s;}
function cast(s,id=focus.id,cost={kind:'slot',level:2}){const snapshot={...s.read(),spellbook:s.spellbook().entries},command=Casting.prepare(snapshot,id,cost);return cmd(s,{context:snapshot.context,resource:{kind:'cast',operation:'cast',command},delta:1,before:command.before,maximum:command.maximum});}
const undo=(s,target)=>s.undoResource(cmd(s,{characterId:s.read().context.characterId,targetMutationId:target}));

function queuedCast(t,changesFocus,undo=true,legacy=false){
 const s=setup();
 t.after(()=>s.close());
 const ctx=vm.createContext({});
 for(const name of ['health','casting','resource-queue'])vm.runInContext(readFileSync(new URL('../client/'+name+'.js',import.meta.url),'utf8'),ctx);
 const Queue=vm.runInContext('SkazResourceQueue',ctx);
 const plain=x=>JSON.parse(JSON.stringify(x));
 const storage={getItem(){return this.raw},setItem(key,value){this.raw=value}};
 const q=new Queue(storage,'cast');
 const missile=bundle.entries.find(e=>e.id.endsWith(':magic-missile'));
 s.setSpell(cmd(s,{characterId:s.read().context.characterId,catalogId:missile.id,status:'prepared'}));
 if(!changesFocus)s.update(cmd(s,{label:'Clear',state:{...s.read().state,concentration:null,concentrationChecks:[]}}));
 // Model legacy wire snapshots without deleting a field from an upgraded sheet.
 const wire=snapshot=>{
  if(legacy)delete snapshot.state.concentrationChecks;
  return snapshot;
 };
 q.resetBaseline(wire(s.read()));
 const first=q.enqueue({kind:'cast',catalogId:changesFocus?focus.id:missile.id,cost:{kind:'slot',level:2}},1,randomUUID());
 if(undo){
  q.enqueueUndo(first.mutationId,randomUUID());
  const castHead=plain(q.head);
  q.acknowledge(castHead,wire(s.changeResource(castHead)));
 }
 const head=plain(q.head),saved=s.changeResource(head);
 const change=(name,checks=[])=>s.update(cmd(s,{label:'New focus',state:{...s.read().state,concentration:name,concentrationChecks:checks}}));
 return {s,q,head,saved,storage,change,plain,wire};
}

test('cast replay requires review when a later focus replaces the restored focus or its checks',t=>{
 const {s,q,head,saved,storage,change,plain}=queuedCast(t,true);
 const raw=storage.raw;
 for(const name of ['Previous','New']){
  change(name);
  const response=s.changeResource(head);
  assert.equal(response.replayed,true);
  assert.equal(response.resourceReceipt.revision,saved.revision);
  assert.throws(()=>q.acknowledge(head,response),{code:'BALANCE_CHANGED'});
  assert.equal(storage.raw,raw);
  assert.deepEqual(plain(q.reviewBalances(response)).at(-1),{
   kind:'concentration',local:{name:'Previous',checks:1},server:{name,checks:0}
  });
 }
});

test('focus review explains equal counts using the first changed damage and DC without exposing IDs',t=>{
 const {s,q,head,storage,change,plain}=queuedCast(t,true);
 const raw=storage.raw;
 change('Previous',[{id:'damage-later',spell:'Previous',damage:28,dc:14}]);
 const response=s.changeResource(head);
 assert.throws(()=>q.acknowledge(head,response),{code:'BALANCE_CHANGED'});
 const compare=()=>plain(q.reviewBalances(response)).at(-1);
 assert.deepEqual(compare(),{
  kind:'concentration',local:{name:'Previous',checks:1},server:{name:'Previous',checks:1},
  difference:{number:1,local:{damage:2,dc:10},server:{damage:28,dc:14}}
 });
 response.state.concentrationChecks[0].damage='<b>28</b>';
 assert.equal(compare().difference.server,null);
 assert.equal(storage.raw,raw);
});

test('focus review distinguishes a replacement check from an identical snapshot',t=>{
 const {s,q,head,change,plain}=queuedCast(t,true);
 const before=plain(q.snapshot.state.concentrationChecks[0]);
 const original=plain(q.reviewBalances(s.read())).at(-1);
 assert.equal(original.differentEvents,undefined);
 assert.equal(original.difference,undefined);
 change('Previous',[{...before,id:'damage-later'}]);
 const replay=s.changeResource(head);
 const row=plain(q.reviewBalances(replay)).at(-1);
 assert.deepEqual(row,{...original,differentEvents:true});
 assert.throws(()=>q.acknowledge(head,replay),{code:'BALANCE_CHANGED'});
});

test('cast replay accepts omitted legacy checks but rejects malformed lists',t=>{
 const {s,q,head,storage,wire}=queuedCast(t,false,true,true);
 assert.equal(Object.hasOwn(q.snapshot.state,'concentrationChecks'),false);
 s.update(cmd(s,{label:'Focus only',state:{...s.read().state,concentration:'New'}}));
 const response=wire(s.changeResource(head)),raw=storage.raw;
 assert.equal(Object.hasOwn(response.state,'concentrationChecks'),false);
 for(const concentration of [null,'New'])for(const concentrationChecks of [null,false,{},'']){
  assert.throws(()=>q.acknowledge(head,{...response,state:{...response.state,concentration,concentrationChecks}}),/не подтвердил концентрацию/);
  assert.equal(storage.raw,raw);
 }
 q.acknowledge(head,response);
 assert.equal(q.length,0);
 assert.equal(q.snapshot.state.concentration,'New');
});

test('cast replay preserves a newer independent focus only for a verified later receipt',t=>{
 const {s,q,head,saved,storage,change,plain}=queuedCast(t,false);
 change('New');
 const response=s.changeResource(head),raw=storage.raw;
 for(const invalid of [{...response,replayed:false},{...response,revision:saved.revision},
  {...response,resourceReceipt:{...response.resourceReceipt,after:0}},
  {...response,state:{...response.state,concentration:123}}]){
  assert.throws(()=>q.acknowledge(head,invalid),/не подтвердил концентрацию/);
  assert.equal(storage.raw,raw);
 }
 q.acknowledge(head,response);
 assert.equal(q.length,0);
 assert.deepEqual(plain(q.snapshot.state),s.read().state);
 assert.equal(q.snapshot.state.concentration,'New');
});

test('cast replay keeps a queued focus change for manual review instead of rebasing it',t=>{
 const {s,q,head,storage,change,plain}=queuedCast(t,false);
 q.enqueue({kind:'cast',catalogId:focus.id,cost:{kind:'slot',level:2}},1,randomUUID());
 const raw=storage.raw;
 change('New');
 const response=s.changeResource(head);
 assert.throws(()=>q.acknowledge(head,response),{code:'BALANCE_CHANGED'});
 assert.equal(q.length,2);
 assert.equal(storage.raw,raw);
 assert.equal(plain(q.reviewBalances(response)).at(-1).server.name,'New');
});

test('cast replay verifies the original casting receipt before comparing the newer focus',t=>{
 const {s,q,change,plain,head}=queuedCast(t,true,false);
 change('New');
 const response=s.changeResource(head);
 const forged=structuredClone(response);
 forged.resourceReceipt.casting.changesFocus=false;
 assert.throws(()=>q.acknowledge(head,forged),/Неверная квитанция сотворения/);
 assert.throws(()=>q.acknowledge(head,response),{code:'BALANCE_CHANGED'});
 assert.deepEqual(plain(q.head),head);
});

test('cast replay keeps an independent pending slot spend on the updated baseline',t=>{
 const {s,q,head,change,plain}=queuedCast(t,false);
 const tail=q.enqueue({kind:'slot',level:1},-1,randomUUID());
 change('New');
 const response=s.changeResource(head);
 q.acknowledge(head,response);
 assert.equal(q.head.mutationId,tail.mutationId);
 assert.equal(q.head.expectedRevision,response.revision);
 assert.equal(q.snapshot.state.concentration,'New');
 const next=plain(q.head);
 q.acknowledge(next,s.changeResource(next));
 assert.equal(q.length,0);
 assert.deepEqual(plain(q.snapshot.state),s.read().state);
 assert.equal(q.snapshot.state.slots[1],response.state.slots[1]-1);
});

test('focus review uses the surviving undo receipt and skips manual casts and unrelated contexts',()=>{
 const s=setup(),ctx=vm.createContext({});
 try{
  for(const name of ['health','casting','resource-queue'])vm.runInContext(readFileSync(new URL('../client/'+name+'.js',import.meta.url),'utf8'),ctx);
  const Queue=vm.runInContext('SkazResourceQueue',ctx);
  const q=new Queue({getItem:()=>null,setItem(){}},'focus');
  const review=remote=>JSON.parse(JSON.stringify(q.reviewBalances(remote)));
  q.resetBaseline(s.read());
  const first=q.enqueue({kind:'cast',catalogId:focus.id,cost:{kind:'slot',level:2}},1,randomUUID());
  q.enqueueUndo(first.mutationId,randomUUID());
  const head=JSON.parse(JSON.stringify(q.head));
  q.acknowledge(head,s.changeResource(head));
  const remote=s.read();
  assert.equal(q.length,1);
  assert.deepEqual(review(remote).at(-1),{
   kind:'concentration',local:{name:'Previous',checks:1},server:{name:focus.name.ru,checks:0}
  });
  assert.deepEqual(review({...remote,context:{...remote.context,characterId:'another'}}),[]);
  assert.deepEqual(review({...remote,state:{...remote.state,concentration:null}}).at(-1).server,{name:null,checks:0});
  assert.equal(review({...remote,state:{...remote.state,concentration:undefined}}).at(-1).server,null);
  assert.equal(q.length,1);
  const next=new Queue({getItem:()=>null,setItem(){}},'manual');
  next.resetBaseline({...remote,state:{...remote.state,slots:{1:2,2:0,3:0}}});
  next.enqueue({kind:'cast',catalogId:focus.id,cost:{kind:'manual',id:randomUUID(),at:1700000000000,level:2,agreed:false,reason:'Согласовано'}},1,randomUUID());
  assert.equal(next.reviewBalances(remote).length,0);
 }finally{s.close();}
});

test('manual shortage recording is idempotent, transfers as a private note and can be undone',()=>{
 const s=setup(),receiver=openStore(':memory:');
 try{
  s.update(cmd(s,{label:'Exhausted slots',state:{...s.read().state,slots:{1:2,2:0,3:0}}}));
  const before=s.read();
  const cost={kind:'manual',id:randomUUID(),at:1700000000000,level:2,agreed:false,reason:'Внешний источник'};
  const request=cast(s,focus.id,cost),saved=s.changeResource(request);
  assert.deepEqual(saved.state.slots,before.state.slots);
  assert.equal(saved.state.concentration,before.state.concentration);
  assert.deepEqual(saved.state.concentrationChecks,before.state.concentrationChecks);
  assert.equal(saved.state.journal.length,before.state.journal.length);
  assert.equal(saved.state.notes.length,1);
  assert.equal(s.changeResource(request).replayed,true);
  assert.equal(s.read().revision,before.revision+1);
  assert.equal(s.read().state.notes.length,1);
  const change=s.history().find(r=>r.mutationId===request.mutationId);
  assert.equal(change.canUndo,true);
  assert.match(change.label,/Ручное сотворение/);
  assert.equal(change.changes[0].resource.kind,'manualCast');
  assert.equal(Casting.readManualNote(change.changes[0].record).reason,cost.reason);
  const altered=structuredClone(request);altered.resource.command.cost.agreed=true;
  assert.throws(()=>s.changeResource(altered),{status:409});
  const file=s.exportActive(15);
  receiver.importActive(cmd(receiver,{destination:'new-campaign',file}));
  assert.deepEqual(receiver.read().state.notes,saved.state.notes);
  assert.equal(Casting.readManualNote(receiver.read().state.notes[0]).agreed,false);
  undo(s,request.mutationId);
  assert.deepEqual(s.read().state,before.state);
  assert.throws(()=>undo(s,request.mutationId),{status:409});
 }finally{s.close();receiver.close();}
});

test('one durable cast receipt and history restore both slot and previous questions; lost response replay spends once',()=>{const s=setup();try{
 const before=s.read(),request=cast(s),result=s.changeResource(request);assert.equal(result.state.slots[2],before.state.slots[2]-1);assert.equal(result.state.concentration,focus.name.ru);assert.deepEqual(result.state.concentrationChecks,[]);assert.equal(result.resourceReceipt.casting.focusBefore.concentration,'Previous');
 assert.equal(s.changeResource(request).replayed,true);assert.equal(s.read().revision,before.revision+1);const row=s.history().find(r=>r.mutationId===request.mutationId);assert.equal(row.canUndo,true);assert.equal(row.changes.length,3);
 undo(s,request.mutationId);assert.deepEqual(s.read().state,before.state);assert.throws(()=>undo(s,request.mutationId),{status:409});
}finally{s.close();}});
test('cantrip records intent without consuming slots or disturbing concentration; forged restore requires real target',()=>{const s=setup();try{
 const before=s.read(),r=cast(s,cantrip.id,null);s.changeResource(r);assert.deepEqual(s.read().state,before.state);assert.equal(s.history().find(x=>x.mutationId===r.mutationId).canUndo,false);
 const receipt={context:before.context,cost:null,before:0,after:0,maximum:0,focusBefore:{concentration:'Forged',checks:[]},focusAfter:{concentration:'Previous',checks:before.state.concentrationChecks},changesFocus:true};
 assert.throws(()=>s.changeResource(cmd(s,{context:before.context,resource:{kind:'cast',operation:'restore',receipt},delta:1,before:0,maximum:0})),{status:422});
 assert.throws(()=>s.changeResource(cmd(s,{context:before.context,resource:{kind:'cast',operation:'restore',receipt},targetMutationId:r.mutationId,delta:1,before:0,maximum:0})),{status:409});
}finally{s.close();}});
test('changed payload, stale focus/context and removed spell do not partially spend',()=>{const s=setup();try{
 const r=cast(s),before=s.read();const bad=structuredClone(r);bad.resource.command.spell.name='Fake';assert.throws(()=>s.changeResource(bad),{status:409});assert.deepEqual(s.read(),before);
 const foreign=structuredClone(r);foreign.resource.command.context.characterId='foreign';assert.throws(()=>s.changeResource(foreign),{status:409});assert.deepEqual(s.read(),before);
 s.changeResource(r);const changed=structuredClone(r);changed.resource.command.cost.level=3;assert.throws(()=>s.changeResource(changed),{status:409});
 const next=cast(s);s.setSpell(cmd(s,{characterId:s.read().context.characterId,catalogId:focus.id,status:'remove'}));next.expectedRevision=s.read().revision;const removed=s.read();assert.throws(()=>s.changeResource(next),{status:409});assert.deepEqual(s.read(),removed);
}finally{s.close();}});
test('intervening damage or spend/recover blocks cast undo even when final balance matches; unrelated inspiration does not',()=>{const s=setup();try{
 const r=cast(s);s.changeResource(r);s.changeResource(cmd(s,{context:s.read().context,resource:{kind:'inspiration'},delta:-1,before:3,maximum:4}));assert.equal(s.history().find(x=>x.mutationId===r.mutationId).canUndo,true);undo(s,r.mutationId);
 const next=cast(s);s.changeResource(next);for(const delta of[-1,1])s.changeResource(cmd(s,{context:s.read().context,resource:{kind:'slot',level:2},delta,before:s.read().state.slots[2],maximum:3}));assert.throws(()=>undo(s,next.mutationId),{status:409});
}finally{s.close();}});
test('audit failure rolls back manual counter, concentration, history and revision together',()=>{const path=join(mkdtempSync(join(tmpdir(),'skaz-cast-')),'test.sqlite'),s=setup(path),db=new DatabaseSync(path);try{
 s.saveCharacterSheet(cmd(s,{characterId:s.read().context.characterId,sheet:{ruleset:'5e-2014',ancestry:'',className:'Manual',subclass:'',level:5,counters:[{id:'counter-slot',name:'Manual',current:2,max:3}]}}));
 const r=cast(s,focus.id,{kind:'counter',counterId:'counter-slot',level:2}),before=s.read(),history=s.history();db.exec("CREATE TRIGGER fail_cast_receipt BEFORE INSERT ON resource_changes BEGIN SELECT RAISE(ABORT,'receipt failure');END");assert.throws(()=>s.changeResource(r));assert.deepEqual(s.read(),before);assert.deepEqual(s.history(),history);db.exec('DROP TRIGGER fail_cast_receipt');
 s.changeResource(r);assert.equal(s.read().characterSheet.counters[0].current,1);assert.equal(s.read().state.concentration,focus.name.ru);undo(s,r.mutationId);assert.deepEqual(s.read().characterSheet,before.characterSheet);assert.deepEqual(s.read().state,before.state);
}finally{db.close();s.close();}});
test('cast state survives export v12 and restart, receipt remains addressable',()=>{const path=join(mkdtempSync(join(tmpdir(),'skaz-cast-persist-')),'test.sqlite');let s=setup(path);const other=openStore(':memory:');try{
 const r=cast(s);s.changeResource(r);const file=s.exportActive(12);other.importActive(cmd(other,{destination:'new-campaign',file}));assert.deepEqual(other.read().state,s.read().state);s.close();s=openStore(path);assert.equal(s.changeResource(r).replayed,true);undo(s,r.mutationId);assert.equal(s.read().state.concentration,'Previous');
}finally{s.close();other.close();}});

test('offline mixed cast/damage/heal/undo survives reload and lost responses; wrong receipt retains head',()=>{const s=setup(),ctx=vm.createContext({});for(const name of['health','casting','resource-queue'])vm.runInContext(readFileSync(new URL('../client/'+name+'.js',import.meta.url),'utf8'),ctx);const Queue=vm.runInContext('SkazResourceQueue',ctx),map=new Map(),storage={getItem:k=>map.get(k)||null,setItem:(k,v)=>map.set(k,v)},plain=x=>JSON.parse(JSON.stringify(x));try{
 let q=new Queue(storage,'test');q.resetBaseline(s.read());const first=q.enqueue({kind:'cast',catalogId:focus.id,cost:{kind:'slot',level:2}},1,randomUUID());
 q.enqueue({kind:'health',operation:'damage',temporaryBefore:0},3,randomUUID());assert.throws(()=>q.enqueueUndo(first.mutationId,randomUUID()));
 q.enqueue({kind:'health',operation:'heal',temporaryBefore:0},1,randomUUID());const second=q.enqueue({kind:'cast',catalogId:focus.id,cost:{kind:'slot',level:3}},1,randomUUID());q.enqueueUndo(second.mutationId,randomUUID());q=new Queue(storage,'test');
 const reviewed=plain(q.reviewBalances(s.read()));
 assert.deepEqual(reviewed.pop(),{kind:'concentration',local:{name:focus.name.ru,checks:1},server:{name:'Previous',checks:1}});
 assert.equal(reviewed.shift().kind,'health');
 assert.deepEqual(reviewed.map(row=>row.level),[2,3]);
 assert.equal(reviewed[0].local,reviewed[0].server-1);
 assert.equal(reviewed[1].local,reviewed[1].server);
 const expected=plain(q.snapshot),head=plain(q.head),response=s.changeResource(head),fake=structuredClone(response);fake.resourceReceipt.casting.focusAfter.concentration='fake';assert.throws(()=>q.acknowledge(head,fake));assert.equal(q.head.mutationId,head.mutationId);
 while(q.length){const command=plain(q.head),result=s.changeResource(command);assert.equal(s.changeResource(command).replayed,true);q.acknowledge(command,result);}assert.deepEqual(s.read().state,expected.state);assert.equal(s.read().state.slots[3],1);assert.equal(s.read().state.concentrationChecks.length,1);
}finally{s.close();}});

for(const manual of [false,true])test((manual?'Manual':'Ordinary')+' casting and inverse enforce actor, grants, read-only mode and revoked replay',()=>{const s=setup();try{
 if(manual)s.update(cmd(s,{label:'Fixture exhausted',state:{...s.read().state,slots:{1:2,2:0,3:0}}}));
 const own=s.read().context;s.access.apply({action:'bootstrap-owner',userId:'caster-owner',displayName:'Owner',campaignId:own.campaignId,characterId:own.characterId});
 s.access.apply({action:'create-user',userId:'caster-player',displayName:'Player'});s.access.apply({action:'set-member',userId:'caster-player',campaignId:own.campaignId,role:'player'});s.access.apply({action:'grant-character',userId:'caster-player',campaignId:own.campaignId,characterId:own.characterId});
 const player=s.forUser('caster-player','cast-player',{write:true}),owner=s.forUser('caster-owner','cast-owner',{write:true});
 const r=manual?cast(player,focus.id,{kind:'manual',id:randomUUID(),at:1700000000000,level:2,agreed:true,reason:''}):cast(player);
 assert.throws(()=>s.forUser('caster-player','cast-reader').changeResource(r),{status:403});player.changeResource(r);assert.throws(()=>owner.changeResource(r),{status:404});assert.throws(()=>undo(owner,r.mutationId),{status:404});
 s.access.apply({action:'revoke-character',userId:'caster-player',campaignId:own.campaignId,characterId:own.characterId});assert.throws(()=>player.changeResource(r),{status:404});assert.throws(()=>undo(player,r.mutationId),{status:404});
}finally{s.close();}});


test('the queue and server explain the first overlapping operation without changing balances',()=>{
 const context=vm.createContext({});
 for(const name of ['health','casting','resource-queue'])vm.runInContext(readFileSync(new URL('../client/'+name+'.js',import.meta.url),'utf8'),context);
 const Queue=vm.runInContext('SkazResourceQueue',context);
 const firstCast={kind:'cast',catalogId:focus.id,cost:{kind:'slot',level:2}};
 const laterCast={kind:'cast',catalogId:focus.id,cost:{kind:'slot',level:3}};
 const damage={kind:'health',operation:'damage',temporaryBefore:0};
 const spend={kind:'slot',level:2};
 const unrelatedSpend={kind:'slot',level:1};
 const setups=[
  {later:[[laterCast,1]],reason:/появилась другая запись о сотворении/},
  {later:[[damage,1]],reason:/менялось здоровье/},
  {later:[[spend,-1]],reason:/менялся связанный ресурс/},
  {later:[[unrelatedSpend,-1],[damage,1],[laterCast,1]],reason:/менялось здоровье/},
  {later:[[laterCast,1],[damage,1]],reason:/появилась другая запись о сотворении/},
 ];
 for(const {reason,later} of setups){
  const s=setup(),map=new Map(),storage={getItem:key=>map.get(key)||null,setItem:(key,value)=>map.set(key,value)};
  try{
   const queue=new Queue(storage,'cast-undo');
   queue.resetBaseline(s.read());
   const first=queue.enqueue(firstCast,1,randomUUID());
   const commands=[first,...later.map(([resource,delta])=>queue.enqueue(resource,delta,randomUUID()))];
   const beforeQueue=storage.getItem('cast-undo');
   let localMessage;
   assert.throws(()=>queue.enqueueUndo(first.mutationId,randomUUID()),error=>{
    assert.match(error.message,reason);
    localMessage=error.message;
    return true;
   });
   assert.equal(storage.getItem('cast-undo'),beforeQueue);
   assert.equal(queue.length,commands.length);
   for(const command of commands)s.changeResource(JSON.parse(JSON.stringify(command)));
   const beforeUndo=s.read();
   assert.throws(()=>undo(s,first.mutationId),{status:409,message:localMessage});
   assert.deepEqual(s.read(),beforeUndo);
  }finally{s.close();}
 }
});
