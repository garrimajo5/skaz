import test from 'node:test';import assert from 'node:assert/strict';import vm from 'node:vm';import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../client/art-cache.js',import.meta.url),'utf8');
const factory=vm.runInNewContext(source+';createSkazArtCache',{Response,crypto});
const url=n=>'/art/common/'+String(n).padStart(64,'a')+'.png';
const blob=n=>new Blob([new Uint8Array(n)],{type:'image/png'});
function environment(){
 const stores=new Map();let chain=Promise.resolve();
 const locks={request:(_name,fn)=>{const result=chain.then(fn);chain=result.catch(()=>{});return result;}};
 const storage={open:async name=>{if(!stores.has(name))stores.set(name,new Map());const map=stores.get(name);return {keys:async()=>[...map.keys()],match:async key=>map.get(key)?.clone(),delete:async key=>map.delete(key),put:async(key,response)=>{map.set(key,response.clone());}};},delete:async name=>stores.delete(name)};
 return {storage,locks,origin:'https://skaz.test',identity:'alice-user',limit:30,maxFiles:3};
}
test('byte and file bounds use LRU order shared by two tabs',async()=>{
 const env=environment(),a=factory(env),b=factory(env);
 await Promise.all([a.put(url(1),blob(10)),b.put(url(2),blob(10)),a.put(url(3),blob(10))]);
 await b.get(url(1));await a.put(url(4),blob(10));assert.equal(await b.get(url(2)),null);
 assert.equal((await a.stats()).bytes,30);assert.equal((await a.stats()).files,3);
 await a.put(url(5),blob(25));assert.equal((await b.stats()).bytes,25);assert.equal((await b.stats()).files,1);
});
test('identities are isolated and lock prevents queued or future writes',async()=>{
 const env=environment(),a=factory(env),b=factory({...env,identity:'other-user'});
 await a.put(url(1),blob(10));assert.equal(await b.get(url(1)),null);
 const pending=a.put(url(2),blob(10));await a.clear({lock:true});await pending;
 assert.equal(await a.get(url(1)),null);assert.equal(await a.put(url(3),blob(10)),null);
 const reopened=factory(env);assert.equal((await reopened.stats()).files,0);
});
test('manual clear permits future caching and unavailable storage degrades without throwing',async()=>{
 const env=environment(),a=factory(env);await a.put(url(1),blob(10));await a.clear();assert.equal((await a.stats()).bytes,0);
 await a.put(url(2),blob(10));assert.equal((await a.get(url(2))).size,10);
 const bad=factory({...env,storage:{open:async()=>{throw Error('Quota or private mode');}}});assert.equal(await bad.put(url(1),blob(10)),null);assert.equal(await bad.get(url(1)),null);
 assert.equal(await factory({...env,locks:null}).stats(),null);
});
test('clearing in one tab blocks writes started in another tab before the clear',async()=>{
 const env=environment(),first=factory(env),second=factory(env),other=factory({...env,identity:'other-user'});
 const before=await first.generation(),otherBefore=await other.generation();
 assert.ok(before);
 assert.equal(await first.isCurrent(before),true);
 assert.equal(await second.clear(),true);
 assert.equal(await first.isCurrent(before),false);
 assert.equal(await first.put(url(1),blob(10),before),false);
 assert.equal((await second.stats()).files,0);
 assert.equal(await other.put(url(1),blob(15),otherBefore),true);
 assert.equal(await first.put(url(2),blob(10),await first.generation()),true);
 assert.equal((await second.stats()).files,1);
 assert.equal((await other.stats()).bytes,15);
});

test('locking deletes shared images and prevents an old completion even when localStorage refuses writes',async()=>{
 const denied={getItem:()=>null,setItem:()=>{throw new DOMException('Storage full','QuotaExceededError');}};
 const env={...environment(),generations:denied},openTab=factory(env),signingOut=factory(env);
 const key=url(1),freshKey=url(2);
 assert.equal(await openTab.put(key,blob(10)),true);
 const pending=await openTab.generation();
 assert.ok(pending);
 assert.equal(await signingOut.clear({lock:true}),true);
 assert.equal(await openTab.get(key),null);
 assert.equal(await openTab.isCurrent(pending),false);
 const fresh=factory(env),freshGeneration=await fresh.generation();
 assert.ok(freshGeneration);
 assert.notEqual(freshGeneration,pending);
 assert.equal(await fresh.put(freshKey,blob(12),freshGeneration),true);
 assert.equal(await openTab.put(key,blob(10),pending),false);
 assert.equal((await fresh.stats()).files,1);
});

test('if the generation cannot be created the request can display a PNG without caching it',async()=>{
 const env=environment(),open=env.storage.open;
 env.storage.open=async name=>{
  const cache=await open(name),put=cache.put;
  return {...cache,put:async(key,response)=>{
   if(response.headers.has('X-Skaz-Generation'))throw new DOMException('Storage full','QuotaExceededError');
   return put(key,response);
  }};
 };
 const fromBrowser=factory(env);
 const token=await fromBrowser.generation();
 assert.equal(token,null);
 assert.equal(await fromBrowser.put(url(1),blob(10),token),false);
 assert.equal(await fromBrowser.clear({lock:true}),true);
 assert.equal((await factory(env).stats()).files,0);
});
test('a late decode failure evicts only bytes that are still stored for that URL',async()=>{
 const env=environment(),first=factory(env),second=factory(env);
 const key=url(8);
 const invalid=new Blob(['bad PNG'],{type:'image/png'});
 const replacement=new Blob(['new PNG'],{type:'image/png'});
 await first.put(key,invalid);
 const old=await first.get(key);
 assert.equal(await second.clear(),true);
 assert.equal(await second.put(key,replacement),true);
 assert.equal(await first.remove(key,old),false);
 assert.equal(await (await second.get(key)).text(),'new PNG');
 assert.equal(await second.put(key,invalid),true);
 assert.equal(await first.remove(key,old),true);
 assert.equal(await second.get(key),null);
 assert.equal(await first.remove(key,old),false);
});

test('only common PNG thumbnails within the per-file limit can enter storage',async()=>{
 const a=factory({...environment(),limit:100000});
 for(const path of ['/api/workspace','https://tracking.test/a','/art/private/a.png'])assert.equal(await a.put(path,blob(10)),false);
 assert.equal(await a.put(url(1),new Blob(['svg'],{type:'image/svg+xml'})),false);
 assert.equal(await a.put(url(1),blob(32769)),false);assert.equal((await a.stats()).files,0);
});

test('a new content hash cannot reuse an old version and clearing one user preserves another',async()=>{
 const env=environment(),alice=factory(env),bob=factory({...env,identity:'bob-user'});
 await alice.put(url(1),blob(10));await bob.put(url(1),blob(20));
 assert.equal(await alice.get(url(2)),null);
 await alice.put(url(2),blob(15));assert.equal((await alice.get(url(2))).size,15);
 await alice.clear({lock:true});assert.equal((await bob.get(url(1))).size,20);
 assert.equal((await factory(env).stats()).files,0);
});
