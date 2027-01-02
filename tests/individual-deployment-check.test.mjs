import test from 'node:test';
import {randomUUID} from 'node:crypto';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {openStore} from '../server/store.mjs';
import {createApp} from '../server/app.mjs';
import {deploymentMode,verifyIndividualDeployment} from '../scripts/verify-individual-deployment.mjs';
const origin='https://deployment.example',outerLogin={username:'synthetic-basic',password:'synthetic outer password'},account={login:'owner',password:'synthetic personal password'};
const basic='Basic '+Buffer.from(outerLogin.username+':'+outerLogin.password).toString('base64');
async function fixture(t,transform,{classAdvancement=false,multiclass=false,reviewedCatalog}={}){
 const store=openStore(':memory:',{classAdvancement,multiclassRead:multiclass,multiclassWrites:multiclass}),first=store.read();
 store.catalog.installBundled({version:store.catalog.previewBundled().version});
 if(reviewedCatalog)store.catalog.importEntries(reviewedCatalog,{apply:true,withBundledLinks:true});
 store.access.apply({action:'bootstrap-owner',userId:'deployment-owner',displayName:'Synthetic',campaignId:first.context.campaignId,characterId:first.context.characterId});
 const auth=store.authentication();await auth.setPassword('deployment-owner',account.login,account.password);
 const server=createApp(store,{publicOrigin:origin,sessions:auth,individualWrites:true,classAdvancement});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(()=>new Promise(resolve=>server.close(()=>{store.close();resolve();})));
 const calls=[],base='http://127.0.0.1:'+server.address().port;let token;
 const fetchImpl=async(url,init)=>{
  assert.equal(new URL(url).origin,origin);assert.equal(init.redirect,'manual');calls.push({url,init});
  if(init.headers.Authorization!==basic)return new Response(null,{status:401});
  const headers=new Headers(init.headers);headers.delete('Authorization');const {pathname:route,search}=new URL(url);
  const response=await fetch(base+route+search,{...init,headers});
  if(route==='/api/auth/login'&&response.status===200)token=response.headers.get('set-cookie').split(';')[0].split('=')[1];
  return transform?await transform(route,response,init):response;
 };
 return {store,auth,calls,fetchImpl,token:()=>token};
}

test('individual deployment check uses real scoped sessions, leaves games unchanged and revokes its own cookie',async t=>{
 const f=await fixture(t),game=f.store.read(),history=f.store.history();
 const result=await verifyIndividualDeployment({origin,outerLogin,account,fetchImpl:f.fetchImpl});
 assert.equal(result.checks.length,6);assert.ok(result.catalogTotal>0);assert.deepEqual(f.store.read(),game);assert.deepEqual(f.store.history(),history);assert.equal(f.auth.check(f.token()),null);
 const text=JSON.stringify(result);for(const value of [account.password,outerLogin.password,f.token(),game.state.profile.name])assert.ok(!text.includes(value));
 assert.ok(f.calls.every(call=>!call.url.includes(account.password)&&!call.url.includes(outerLogin.password)));
});

test('credential redirects are rejected without following a different origin',async t=>{
 const f=await fixture(t,async(route,response,init)=>{
  if(route==='/'&&!init.headers.Cookie){await response.body?.cancel();return new Response(null,{status:302,headers:{Location:'https://foreign.example/'}});}return response;
 });
 await assert.rejects(verifyIndividualDeployment({origin,outerLogin,account,fetchImpl:f.fetchImpl}));assert.equal(f.token(),undefined);assert.ok(f.calls.every(call=>new URL(call.url).origin===origin));
});

test('bad cookie flags and mismatched export fail safely and still revoke the temporary session',async t=>{
 for(const fault of ['cookie','export']){
  const f=await fixture(t,async(route,response)=>{
   if(fault==='cookie'&&route==='/api/auth/login'&&response.status===200){const headers=new Headers(response.headers);headers.set('set-cookie',headers.get('set-cookie').replace('; Secure',''));return new Response(await response.text(),{status:200,headers});}
   if(fault==='export'&&route==='/api/export/active-v12'){const value=await response.json();value.state.hp=0;return Response.json(value);}return response;
  });
  const before=f.store.read();await assert.rejects(verifyIndividualDeployment({origin,outerLogin,account,fetchImpl:f.fetchImpl}));assert.equal(f.auth.check(f.token()),null);assert.deepEqual(f.store.read(),before);
 }
});

test('unsafe origins never receive credentials and transport diagnostics cannot leak passwords',async()=>{
 let calls=0;const fetchImpl=async()=>{calls++;throw new Error(account.password);};
 await assert.rejects(verifyIndividualDeployment({origin:'http://deployment.example',outerLogin,account,fetchImpl}));assert.equal(calls,0);
 await assert.rejects(verifyIndividualDeployment({origin,outerLogin,account,fetchImpl}),error=>!error.message.includes(account.password));assert.equal(calls,1);
});

test('advancement release check verifies gated v13 provenance and still revokes session on mismatch',async t=>{
 for(const fault of [false,true]){
  const f=await fixture(t,async(route,response)=>{
   if(fault&&route==='/api/export/active-v13'&&response.status===200){const value=await response.json();delete value.advancement;return Response.json(value);}return response;
  },{classAdvancement:true});
  const before=f.store.read();
  const work=verifyIndividualDeployment({origin,outerLogin,account,classAdvancement:true,fetchImpl:f.fetchImpl});
  if(fault)await assert.rejects(work,/происхождения/);else assert.ok((await work).checks.some(x=>x.includes('v13')));
  assert.deepEqual(f.store.read(),before);assert.equal(f.auth.check(f.token()),null);
 }
});

const reviewedCatalog=JSON.parse(readFileSync(new URL('../catalog/legacy-2014-frozen-sick-salsvault-rooms.json',import.meta.url),'utf8'));

test('a protected reviewed package verifies exact cards and direct links alongside other search results',async t=>{
 const f=await fixture(t,async(route,response)=>{
  if(route!=='/api/catalog')return response;
  const value=await response.json();
  return Response.json({...value,entries:[{id:'synthetic-related-result'},...value.entries]});
 },{reviewedCatalog});
 const before=f.store.read();
 const result=await verifyIndividualDeployment({origin,outerLogin,account,reviewedCatalog,fetchImpl:f.fetchImpl});
 assert.deepEqual(result.reviewed,{entries:3,links:12});
 assert.equal(f.calls.filter(call=>new URL(call.url).pathname==='/api/catalog').length,6);
 assert.equal(f.auth.check(f.token()),null);
 assert.deepEqual(f.store.read(),before);
});

test('missing target, missing link, and changed text fail the package check and revoke the session',async t=>{
 for(const fault of ['search','links','text']){
  const f=await fixture(t,async(route,response)=>{
   if(fault==='search'&&route==='/api/catalog')return Response.json({entries:[]});
   if(route!=='/api/catalog/entry'||fault==='search')return response;
   const value=await response.json();
   if(fault==='links')value.related=[];
   else value.entry.text+=' Synthetic mismatch';
   return Response.json(value);
  },{reviewedCatalog});
  const before=f.store.read();
  const work=verifyIndividualDeployment({origin,outerLogin,account,reviewedCatalog,fetchImpl:f.fetchImpl});
  await assert.rejects(work,/карточка|переходы/iu);
  assert.equal(f.auth.check(f.token()),null);
  assert.deepEqual(f.store.read(),before);
 }
});

test('multiclass smoke reads protected v17 and the two distinct class lists without changing the hero',async t=>{
 const f=await fixture(t,null,{classAdvancement:true,multiclass:true});
 const before=f.store.read(),history=f.store.history();
 const result=await verifyIndividualDeployment({origin,outerLogin,account,...deploymentMode('--multiclass'),fetchImpl:f.fetchImpl});
 assert.ok(result.checks.some(x=>x.includes('v17')));
 assert.equal(f.calls.filter(c=>c.url.endsWith('/api/export/active-v17')).length,2);
 assert.ok(!f.calls.some(c=>c.url.endsWith('/api/export/active-v13')));
 assert.deepEqual(f.store.read(),before);
 assert.deepEqual(f.store.history(),history);
 assert.equal(f.auth.check(f.token()),null);
});

for(const fault of ['legacy','flat','duplicate','missing','artificer','hero','revision']){
 test('multiclass smoke rejects '+fault+' and revokes its session',async t=>{
  const f=await fixture(t,async(route,response)=>{
   if(response.status!==200)return response;
   if(route==='/api/export/active-v17'&&fault==='legacy'){
    const file=await response.json();file.schemaVersion=13;return Response.json(file);
   }
   if(route!=='/api/class-advancement/classes')return response;
   const data=await response.json();
   if(fault==='flat')data.classes=data.multiclass.classes;
   if(fault==='duplicate')data.classes[0]=data.classes[1];
   if(fault==='missing')delete data.multiclass;
   if(fault==='artificer'){
    const list=data.multiclass.classes;
    list[list.findIndex(c=>c.slug==='artificer')]=data.classes[0];
   }
   if(fault==='hero')data.multiclass.characterId='other';
   if(fault==='revision')data.multiclass.revision++;
   return Response.json(data);
  },{classAdvancement:true,multiclass:true});
  const before=f.store.read();
  const work=verifyIndividualDeployment({origin,outerLogin,account,...deploymentMode('--multiclass'),fetchImpl:f.fetchImpl});
  await assert.rejects(work,fault==='legacy'?/сохранность экспорта/:fault==='flat'?/доступ к повышению/:/для мультикласса/,fault);
  assert.equal(f.auth.check(f.token()),null,fault);
  assert.deepEqual(f.store.read(),before);
 });
}

test('deployment CLI keeps both older modes and rejects misspelled flags',()=>{
 assert.deepEqual(deploymentMode(),{classAdvancement:false,multiclass:false});
 assert.deepEqual(deploymentMode('--advancement'),{classAdvancement:true,multiclass:false});
 assert.throws(()=>deploymentMode('--multiclas'),/Неизвестный режим/);
});

test('ambiguous multiclass settings stop before any credential is sent',async()=>{
 for(const mode of [{multiclass:true},{multiclass:'false',classAdvancement:true}]){
  let sent=false;
  await assert.rejects(verifyIndividualDeployment({origin,outerLogin,account,...mode,fetchImpl:()=>{sent=true;}}),/режим мультикласса/);
  assert.equal(sent,false);
 }
});

for(const mode of ['baseline','biography','damaged','lost-text','wrong-level','wrong-first']){
 test('structured multiclass smoke checks the actual class transfer: '+mode,async t=>{
  const f=await fixture(t,async(route,response)=>{
   if(mode.startsWith('wrong-')&&response.status===200&&route==='/api/class-advancement/classes'){
    const data=await response.json();
    if(mode==='wrong-first')data.multiclass.firstClassKey=null;
    else data.multiclass.rows[0].level++;
    return Response.json(data);
   }
   if(response.status!==200||route!=='/api/export/game-multiclass')return response;
   const file=await response.json();
   if(mode==='damaged')file.classGraph.classes[0].level++;
   if(mode==='lost-text')file.game.characterBiography={};
   return Response.json(file);
  },{classAdvancement:true,multiclass:true});
  const view=f.store.forUser('deployment-owner','synthetic-multiclass-window',{write:true});
  const command=()=>({characterId:view.read().context.characterId,expectedRevision:view.read().revision,mutationId:randomUUID()});
  view.saveCharacterSheet({...command(),sheet:{ruleset:'5e-2014',ancestry:'',className:'Изобретатель 3 / Волшебник 6',subclass:'',level:9,counters:[]}});
  view.confirmMulticlass({...command(),version:1,classes:[{classId:'artificer',level:3},{classId:'wizard',level:6}],firstClassId:'artificer'});
  if(mode==='biography'||mode==='lost-text')view.saveCharacterBiography({...command(),changes:{goals:'Башня'}});
  const before=view.read(),history=view.history();
  const work=verifyIndividualDeployment({origin,outerLogin,account,...deploymentMode('--multiclass'),fetchImpl:f.fetchImpl});
  if(mode==='damaged')await assert.rejects(work,/истории мультикласса|состав классов/);
  else if(mode.startsWith('wrong-'))await assert.rejects(work,/уровни для мультикласса/);
  else if(mode==='lost-text')await assert.rejects(work,/текстовых блоков/);
  else assert.ok((await work).checks.some(x=>x.includes(mode==='baseline'?'v16':'v17')));
  assert.equal(f.calls.filter(c=>c.url.endsWith('/api/export/game-multiclass')).length,2);
  assert.equal(f.calls.filter(c=>c.url.endsWith('/api/export/active-v17')).length,1);
  assert.deepEqual(view.read(),before);
  assert.deepEqual(view.history(),history);
  assert.equal(f.auth.check(f.token()),null);
 });
}
