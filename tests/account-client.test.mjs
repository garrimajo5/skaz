import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../client/account.js',import.meta.url),'utf8');
function client(fetch){
 const events={},body={dataset:{userId:'alice-user'},replaceChildren(){this.cleared=true;},append(){}};
 const elements=new Map();
 const context={document:{body,createElement:()=>({append(){}}),getElementById:id=>elements.get(id),addEventListener:(name,fn)=>events[name]=fn},location:{href:'https://example.test/',origin:'https://example.test',replace(){}},Headers,Request,URL,AbortSignal,window:{fetch,addEventListener:(name,fn)=>events[name]=fn}};
 vm.createContext(context);vm.runInContext(readFileSync(new URL('../client/personal-art-session.js',import.meta.url),'utf8'),context);vm.runInContext(source,context);return {context,events,body,elements,api:vm.runInContext('SkazAccount',context)};
}
test('account adapter pins every API request to server identity and locks on 401',async()=>{
 const calls=[],c=client(async(input,options)=>{calls.push(options);return new Response('{}',{status:calls.length===1?200:401});});
 await c.context.window.fetch('/api/workspace',{headers:{'X-Skaz-Identity':'other-user'}});assert.equal(calls[0].headers.get('X-Skaz-Identity'),'alice-user');
 await assert.rejects(c.context.window.fetch('/api/me'));assert.equal(c.body.cleared,true);
 await assert.rejects(c.context.window.fetch('/api/workspace'));assert.equal(calls.length,2);
 assert.equal(c.api.prefix('pending'),'skaz-user-v1:alice-user:pending:');assert.equal(c.api.prefix('entity-form'),'skaz-user-v1:alice-user:entity-form:');
});
test('cross-tab sign-in hides old DOM and discards an in-flight response',async()=>{
 let deliver,artLocked=false;const c=client(()=>new Promise(resolve=>deliver=resolve));c.context.SkazArt={lock:()=>{artLocked=true;}};const pending=c.context.window.fetch('/api/workspace');
 c.events.storage({key:'skaz-auth-change'});assert.equal(c.body.cleared,true);assert.equal(artLocked,true);deliver(new Response('{}'));await assert.rejects(pending);
});
test('account lock releases private resources before replacing DOM and forbids new private UI',async()=>{
 const c=client(async()=>new Response('{}',{status:401}));let released=false;c.context.dispose=()=>{assert.notEqual(c.body.cleared,true);released=true;};
 vm.runInContext('SkazPersonalArtSession.register(dispose)',c.context);await assert.rejects(c.context.window.fetch('/api/me'));assert.equal(released,true);assert.throws(()=>vm.runInContext('SkazPersonalArtSession.assertOpen()',c.context),/закрыт/);
});

test('restored history document and withdrawn hero hide the old interface',async()=>{
 const cached=client(async()=>new Response('{}'));cached.events.pageshow({persisted:true});assert.equal(cached.body.cleared,true);await assert.rejects(cached.context.window.fetch('/api/me'));
 const revoked=client(async()=>new Response('{}',{status:404}));await assert.rejects(revoked.context.window.fetch('/api/workspace'));assert.equal(revoked.body.cleared,true);
});

test('participant code is readable without a network call or credential and locked pages cannot reopen it',async()=>{
 let calls=0,html='';const c=client(async()=>{calls++;return new Response('{}');});c.context.modal=value=>html=value;
 const select={},code={textContent:'alice-user'},status={};let selected=null,rangeTarget=null;
 c.elements.set('account-code-select',select);c.elements.set('account-code-value',code);c.elements.set('account-code-status',status);
 c.context.document.createRange=()=>({selectNodeContents(value){rangeTarget=value;}});
 c.context.window.getSelection=()=>({removeAllRanges(){selected=null;},addRange(){selected=rangeTarget;}});

 await c.events.click({target:{closest:()=>({id:'account-code'})}});assert.match(html,/alice-user/);assert.match(html,/не заменяет пароль/);assert.equal(calls,0);
 select.onclick();assert.equal(selected,code);assert.match(status.textContent,/Код выделен/);assert.equal(calls,0);
 c.api.lock();html='';await c.events.click({target:{closest:()=>({id:'account-code'})}});assert.equal(html,'');
});
