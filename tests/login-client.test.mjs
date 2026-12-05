import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../client/login.js',import.meta.url),'utf8');
const compat=readFileSync(new URL('../client/browser-compat.js',import.meta.url),'utf8');
function harness(fetch,{legacy=false}={}){
 const submit={disabled:false},status={},password={value:'synthetic long password',focus(){}},name={value:'sample-user'},events={},stored=[],navigated=[];
 const form={querySelector:()=>submit,addEventListener:(name,fn)=>events[name]=fn};
 const elements={'login-form':form,'login-status':status,'login-password':password,'login-name':name};
 const timers=[];
 const context=vm.createContext({document:{getElementById:id=>elements[id],body:{dataset:{}},addEventListener(){}},localStorage:{getItem:()=>null,setItem:(...args)=>stored.push(args)},crypto:{randomUUID:()=> 'event-id'},location:{replace:url=>navigated.push(url)},fetch,AbortSignal:legacy?{prototype:AbortSignal.prototype}:AbortSignal,AbortController,DOMException,structuredClone:legacy?undefined:structuredClone,setTimeout:(fn,delay)=>timers.push({fn,delay})});
 vm.runInContext(compat,context);
 vm.runInContext(source,context);
 return {submit,status,password,stored,navigated,timers,context,send:()=>events.submit({preventDefault(){}})};
}
test('login submits once, clears password and broadcasts only a nonsensitive change marker',async()=>{
 let deliver,calls=0;const h=harness((url,options)=>{calls++;assert.equal(url,'/api/auth/login');assert.equal(JSON.parse(options.body).password,'synthetic long password');return new Promise(resolve=>deliver=resolve);});
 const pending=h.send();await h.send();assert.equal(calls,1);deliver(new Response(JSON.stringify({signedIn:true})));await pending;
 assert.equal(h.password.value,'');assert.deepEqual(h.navigated,['/']);assert.deepEqual(h.stored,[['skaz-auth-change','event-id']]);
});
test('login failure clears password, permits retry and renders a plain explanatory error',async()=>{
 const h=harness(async()=>new Response('<html>proxy error</html>',{status:502}));await h.send();assert.equal(h.password.value,'');assert.equal(h.submit.disabled,false);assert.match(h.status.textContent,/Сервер временно недоступен/);assert.equal(h.navigated.length,0);assert.equal(h.stored.length,0);
});

test('the legacy browser keeps a real request timeout and can sign in',async()=>{
 const calls=[];
 const h=harness(async(url,options)=>{
   calls.push({url,options});
   return new Response(JSON.stringify({signedIn:true}));
 },{legacy:true});
 await h.send();
 assert.equal(calls.length,1);
 assert.equal(calls[0].url,'/api/auth/login');
 assert.ok(calls[0].options.signal instanceof AbortSignal);
 assert.equal(h.timers[0].delay,15000);
 assert.deepEqual(h.navigated,['/']);
});

test('legacy fetch abort is recoverable and never signals a successful login',async()=>{
 const h=harness((url,{signal})=>new Promise((resolve,reject)=>{
  signal.addEventListener('abort',()=>reject(new DOMException('Aborted','AbortError')),{once:true});
 }),{legacy:true});
 const pending=h.send();
 h.timers[0].fn();
 await pending;
 assert.equal(h.submit.disabled,false);
 assert.equal(h.password.value,'');
 assert.match(h.status.textContent,/Нет связи с сервером/);
 assert.deepEqual(h.navigated,[]);
 assert.deepEqual(h.stored,[]);
});

test('legacy workspace clone preserves plain data and does not share state',()=>{
 const h=harness(async()=>new Response(),{legacy:true});
 assert.equal(vm.runInContext(`
   const state={profile:{name:'Мирен'}, slots:[,1], unspecified:undefined,
     ['__proto__']:{name:'own field'}};
   const result=structuredClone(state);
   result.profile.name='Таль';
   state.profile.name==='Мирен' && result.slots.length===2 && !(0 in result.slots)
     && Object.hasOwn(result,'unspecified') && Object.hasOwn(result,'__proto__')
     && Object.getPrototypeOf(result)===Object.prototype
 `,h.context),true);
 assert.throws(()=>vm.runInContext('structuredClone(new Date())',h.context),{name:'DataCloneError'});
});
