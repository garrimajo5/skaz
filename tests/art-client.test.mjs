import test from 'node:test';import assert from 'node:assert/strict';import vm from 'node:vm';import {readFile} from 'node:fs/promises';
const source=await readFile(new URL('../client/art.js',import.meta.url),'utf8');
const file={url:'/art/common/'+'a'.repeat(64)+'.png',width:96,height:48};
const index={schemaVersion:1,entries:[{id:'spell-a',files:{thumbnail:file,card:{...file,width:384,height:192}}}]};
const settle=()=>new Promise(resolve=>setImmediate(resolve));
function harness(data=index,protocol='http:',cache=null,imageFetch=null,privateRead=null,indexFetch=null){
 const nodes=[],observed=[],requests=[],images=[],events={};let mutation,visibility,networkError=false;
 const fetchArt=async(...args)=>{
  requests.push(args);
  if(args[0].startsWith('/art/')&&imageFetch)return imageFetch();
  if(args[0]==='/api/art'&&indexFetch)return indexFetch();
  if(networkError)throw Error('Network unavailable');
  return {ok:true,json:async()=>data};
 };
 const context=vm.createContext({...(privateRead?{SkazPersonalArtView:{sync(){},read:privateRead}}:{}),location:{protocol},AbortSignal,queueMicrotask,URL:{createObjectURL:()=> 'blob:test',revokeObjectURL(){}},...(cache?{createSkazArtCache:()=>cache}:{}),addEventListener:(type,fn)=>events[type]=fn,fetch:fetchArt,
  MutationObserver:class{constructor(fn){mutation=fn;}observe(){}},IntersectionObserver:class{constructor(fn){visibility=fn;}observe(node){observed.push(node);}unobserve(){}},
  document:{body:{},querySelectorAll:()=>nodes,createElement:()=>{const image={handlers:{},addEventListener(type,fn){this.handlers[type]=fn;},remove(){this.removed=true;}};images.push(image);return image;}}
 });vm.runInContext(source,context);
 const api=vm.runInContext('SkazArt',context);
 return {api,requests,images,observed,offline:value=>networkError=value,online:()=>events.online(),scan:()=>mutation(),visible:node=>{mutation();queueMicrotask(()=>visibility([{target:node,isIntersecting:true}]));},node(id='spell-a',role='thumbnail'){const classes=new Set(),node={dataset:{skazArt:id,artRole:role},isConnected:true,classList:{add:x=>classes.add(x),remove:x=>classes.delete(x)},classes,children:[],append(child){this.children.push(child);}};nodes.push(node);return node;}};
}

test('cached thumbnail avoids image network and decoding errors evict it',async()=>{
 const removed=[],blob=new Blob(['png']),cache={get:async()=>blob,remove:async(...args)=>removed.push(args),clear:async()=>true};
 const h=harness(index,'http:',cache),node=h.node();h.visible(node);await settle();
 assert.equal(node.children[0].src,'blob:test');assert.equal(h.requests.length,1);
 node.children[0].handlers.error();await settle();assert.deepEqual(removed,[[file.url,blob]]);
});
test('manual clear during a fetch cannot silently repopulate the cache',async()=>{
 let deliver,puts=0;const cache={get:async()=>null,put:async()=>puts++,clear:async()=>true};
 const h=harness(index,'http:',cache,()=>new Promise(resolve=>deliver=resolve)),node=h.node();h.visible(node);await settle();
 await h.api.clearCache();deliver({ok:true,status:200,headers:new Headers({'Content-Type':'image/png'}),blob:async()=>new Blob(['png'],{type:'image/png'})});await settle();
 assert.equal(puts,0);assert.equal(node.children[0].src,'blob:test');
});
test('locked page discards pending cached data and clears its cache',async()=>{
 let deliver,cleared=false;const cache={get:()=>new Promise(resolve=>deliver=resolve),clear:async options=>{cleared=options.lock;}};
 const h=harness(index,'http:',cache),node=h.node();h.visible(node);await settle();h.api.lock();deliver(new Blob(['png']));await settle();
 assert.equal(cleared,true);assert.equal(node.children.length,0);
});

test('large cards bypass thumbnail storage and keep their direct URL',async()=>{
 let reads=0,writes=0;const cache={get:async()=>{reads++;return null;},put:async()=>writes++};
 const h=harness(index,'http:',cache),node=h.node('spell-a','card');h.visible(node);await settle();
 assert.equal(reads,0);assert.equal(writes,0);assert.equal(h.requests.length,1);
 assert.equal(node.children[0].width,384);assert.equal(node.children[0].src,file.url);
});

test('a late direct image error retries only the affected connected slot after reconnect',async()=>{
 const h=harness(),card=h.node('spell-a','card'),good=h.node('spell-a','card'),gone=h.node('spell-a','card');
 h.scan();await settle();
 for(const node of [card,good,gone])h.visible(node);
 await settle();
 h.online();
 const observations=h.observed.length;
 good.children[0].handlers.load();
 gone.isConnected=false;
 gone.children[0].handlers.error();
 card.children[0].handlers.error();
 assert.deepEqual(h.observed.slice(observations),[card]);
 assert.equal(h.images.length,3);
 h.visible(card);await settle();
 const retry=card.children[1];
 assert.equal(retry.src,file.url);
 retry.handlers.error();
 h.scan();await settle();
 assert.deepEqual(h.observed.slice(observations),[card]);
 assert.equal(h.images.length,4);
 assert.ok(good.classes.has('skaz-art-loaded'));
 assert.equal(card.classes.has('skaz-art-loaded'),false);
 h.online();
 assert.deepEqual(h.observed.slice(observations),[card,card]);
});

test('a direct image error after closing art does not observe the slot again',async()=>{
 const h=harness(),card=h.node('spell-a','card');
 h.scan();await settle();h.visible(card);await settle();
 h.online();h.api.lock();
 card.children[0].handlers.error();
 assert.deepEqual(h.observed,[card]);
 assert.equal(h.images.length,1);
});

test('denied thumbnail locks art, clears storage and never falls back to an unauthenticated image',async()=>{
 for(const status of [401,403]){
  let cleared=false,cancelled=false;const cache={get:async()=>null,clear:async options=>{cleared=options.lock;}};
  const h=harness(index,'http:',cache,async()=>({status,body:{cancel:async()=>{cancelled=true;}}}));
  const node=h.node();h.visible(node);await settle();assert.equal(cleared,true);assert.equal(cancelled,true);assert.equal(node.children.length,0);
  const next=h.node();h.scan();await settle();assert.equal(h.observed.includes(next),false);
 }
});
test('network failure is shared and throttled; reconnect retries failed visible slots without reloading',async()=>{
 const h=harness(),a=h.node(),b=h.node();h.offline(true);h.scan();await settle();h.visible(a);h.visible(b);await settle();assert.equal(h.requests.length,1);assert.equal(h.images.length,0);
 const c=h.node();h.scan();await settle();h.visible(c);await settle();assert.equal(h.requests.length,1);
 h.offline(false);h.online();assert.equal(h.requests.length,1);h.visible(a);h.visible(b);h.visible(c);await settle();assert.equal(h.requests.length,2);assert.equal(h.images.length,3);
 h.scan();await settle();assert.equal(h.requests.length,2);
});
test('a late index failure after reconnect is retried once for all waiting visible slots',async()=>{
 let rejectFirst,calls=0;
 const indexFetch=()=>++calls===1?new Promise((_resolve,reject)=>{rejectFirst=reject;}):new Response(JSON.stringify(index));
 const h=harness(index,'http:',null,null,null,indexFetch),first=h.node(),second=h.node(),gone=h.node(),hidden=h.node();
 h.scan();await settle();h.visible(first);h.visible(second);h.visible(gone);await settle();
 assert.deepEqual(h.requests.map(([url])=>url),['/api/art']);
 h.online();gone.isConnected=false;
 assert.equal(calls,1);
 rejectFirst(Error('Old connection dropped'));await settle();
 assert.deepEqual(h.requests.map(([url])=>url),['/api/art','/api/art']);
 assert.equal(first.children[0].src,file.url);
 assert.equal(second.children[0].src,file.url);
 assert.equal(gone.children.length,0);
 assert.equal(hidden.children.length,0);
});

test('a late successful index after reconnect is reused without another request',async()=>{
 let release;
 const indexFetch=()=>new Promise(resolve=>{release=resolve;});
 const h=harness(index,'http:',null,null,null,indexFetch),first=h.node(),second=h.node();
 h.visible(first);await settle();h.online();h.visible(second);
 release(new Response(JSON.stringify(index)));await settle();
 assert.deepEqual(h.requests.map(([url])=>url),['/api/art']);
 assert.equal(first.children[0].src,file.url);
 assert.equal(second.children[0].src,file.url);
});

test('a failed reconnect attempt keeps its fallback and does not retry without a new signal',async()=>{
 let rejectFirst,calls=0;
 const indexFetch=()=>++calls===1?new Promise((_resolve,reject)=>{rejectFirst=reject;}):Promise.reject(Error('Still unavailable'));
 const h=harness(index,'http:',null,null,null,indexFetch),first=h.node();
 h.visible(first);await settle();h.online();rejectFirst(Error('Old connection dropped'));await settle();
 assert.equal(calls,2);
 assert.equal(first.children.length,0);
 h.visible(h.node());await settle();
 assert.equal(calls,2);
});

test('locking during the old request prevents a reconnect retry or a late image',async()=>{
 let rejectFirst;
 const h=harness(index,'http:',null,null,null,()=>new Promise((_resolve,reject)=>{rejectFirst=reject;}));
 const first=h.node();
 h.visible(first);await settle();h.online();h.api.lock();rejectFirst(Error('Old connection dropped'));await settle();
 assert.deepEqual(h.requests.map(([url])=>url),['/api/art']);
 assert.equal(first.children.length,0);
});

test('a late authorization denial or invalid index is not retried on reconnect',async()=>{
 for(const data of [new Response(null,{status:401}),new Response(null,{status:403}),new Response(JSON.stringify({schemaVersion:2}))]){
  let release;
  const h=harness(index,'http:',null,null,null,()=>new Promise(resolve=>{release=resolve;}));
  const first=h.node();
  h.visible(first);await settle();h.online();release(data);await settle();
  assert.deepEqual(h.requests.map(([url])=>url),['/api/art']);
  assert.equal(first.children.length,0);
 }
});

test('reconnect restores failed images but does not duplicate successful or detached slots',async()=>{
 const h=harness(),good=h.node(),bad=h.node(),gone=h.node();h.scan();await settle();h.visible(good);h.visible(bad);h.visible(gone);await settle();
 good.children[0].handlers.load();bad.children[0].handlers.error();gone.children[0].handlers.error();gone.isConnected=false;
 const count=h.observed.length;h.online();assert.equal(h.observed.length,count+1);assert.equal(h.observed.at(-1),bad);h.visible(bad);await settle();assert.equal(h.images.length,4);assert.equal(good.children.length,1);
});
test('decorative slots escape IDs, preserve roles and omit unsupported mechanics',()=>{
 const h=harness();const html=h.api.markup({id:'"><img onerror=bad>',kind:'spell',name:{ru:'Name'}});
 assert.match(html,/&quot;&gt;&lt;img/);assert.match(html,/aria-hidden="true"/);assert.doesNotMatch(html,/<img|Name|onclick/);assert.equal(h.api.markup({id:'m',kind:'mechanic'}),'');assert.match(h.api.markup({id:'a',kind:'item'},'evil'),/data-art-role="thumbnail"/);
});
test('offscreen slots make no requests; visible slots share one index and reserve intrinsic image size',async()=>{
 const h=harness(),a=h.node(),b=h.node();h.scan();await settle();assert.equal(h.observed.length,2);assert.equal(h.requests.length,0);
 h.visible(a);h.visible(b);await settle();assert.equal(h.requests.length,1);assert.equal(h.images.length,2);
 const image=a.children[0];assert.equal(image.alt,'');assert.equal(image.width,96);assert.equal(image.height,48);assert.equal(image.loading,'eager');assert.equal(image.src,file.url);
 image.handlers.load();assert.ok(a.classes.has('skaz-art-loaded'));image.handlers.error();assert.equal(image.removed,true);assert.equal(a.classes.has('skaz-art-loaded'),false);
});
test('untrusted URLs and duplicate IDs fail closed without inserting external images',async()=>{
 for(const data of [{...index,entries:[...index.entries,...index.entries]},{...index,entries:[{...index.entries[0],files:{thumbnail:{...file,url:'https://tracking.invalid/a.png'},card:file}}]}]){
  const h=harness(data),node=h.node();h.visible(node);await settle();assert.equal(h.images.length,0);assert.equal(node.children.length,0);
 }
});
test('missing artwork, removed nodes and standalone file mode preserve fallback without fetching images',async()=>{
 const h=harness(),missing=h.node('unknown'),removed=h.node();removed.isConnected=false;h.visible(missing);h.visible(removed);await settle();assert.equal(h.images.length,0);
 const offline=harness(index,'file:');offline.node();offline.scan();await settle();assert.equal(offline.requests.length,0);assert.equal(offline.observed.length,0);
});

test('private art overrides even missing common art without entering the common cache',async()=>{
 let cacheReads=0;const h=harness(index,'http:',{get:async()=>{cacheReads++;},put:async()=>{throw Error('Private bytes entered shared cache');}},null,async()=>({size:123}));const node=h.node('missing-common');h.scan();h.visible(node);await settle();assert.equal(node.children[0].src,'blob:test');assert.equal(cacheReads,0);assert.equal(h.requests.length,0);
});
test('failed private read cannot show stale common art and scope refresh drops late results',async()=>{
 const denied=harness(index,'http:',null,null,async()=>{throw Error('Denied');});const n=denied.node();denied.scan();denied.visible(n);await settle();assert.equal(n.children.length,0);assert.equal(denied.requests.length,0);
 let finish;const h=harness(index,'http:',null,null,()=>new Promise(r=>finish=r));const node=h.node();h.scan();h.visible(node);await settle();h.api.refreshPrivate();finish({size:12});await settle();assert.equal(node.children.length,0);
});
test('spell fallback uses its school without trusting imported markup, including missing/failed art',()=>{
 const h=harness();const schools=['abjuration','conjuration','divination','enchantment','evocation','illusion','necromancy','transmutation'];
 for(const school of schools){const html=h.api.markup({id:'missing-"<',kind:'spell',spell:{school}});assert.ok(html.includes('data-ui-icon="school-'+school+'"'));assert.ok(html.includes('missing-&quot;&lt;'));assert.match(html,/aria-hidden="true"/);assert.doesNotMatch(html,/<img/);}
 for(const school of [null,'<script>','constructor'])assert.match(h.api.markup({id:'missing',kind:'spell',spell:{school}}),/school-unknown/);
 assert.match(h.api.markup({id:'beast',kind:'monster'}),/data-ui-icon="monster"/);
});

test('visible copies of one thumbnail share the fetch and cache write',async()=>{
 let deliver,puts=0;
 const cache={get:async()=>null,put:async()=>{puts++;}};
 const h=harness(index,'http:',cache,()=>new Promise(resolve=>deliver=resolve));
 const first=h.node(),second=h.node();
 h.visible(first);h.visible(second);await settle();
 assert.deepEqual(h.requests.map(([url])=>url),['/api/art',file.url]);
 deliver(new Response('png',{headers:{'Content-Type':'image/png'}}));await settle();
 assert.equal(puts,1);
 for(const node of [first,second])assert.equal(node.children[0].src,'blob:test');
});

test('a failed thumbnail uses one request, retains its fallback, and can retry online',async()=>{
 let missing=true,puts=0;
 const cache={get:async()=>null,put:async()=>{puts++;}};
 const h=harness(index,'http:',cache,()=>missing
   ? new Response('missing',{status:404})
   : new Response('png',{headers:{'Content-Type':'image/png'}}));
 const node=h.node();h.visible(node);await settle();
 assert.deepEqual(h.requests.map(([url])=>url),['/api/art',file.url]);
 assert.deepEqual(node.children,[]);
 assert.equal(puts,0);
 missing=false;h.online();h.visible(node);await settle();
 assert.deepEqual(h.requests.map(([url])=>url),['/api/art',file.url,'/api/art',file.url]);
 assert.equal(node.children[0].src,'blob:test');
 assert.equal(puts,1);
});

test('a late common thumbnail request after reconnect retries once and still shares the cache write',async()=>{
 let releaseOld,calls=0,writes=0;
 const cache={get:async()=>null,put:async()=>{writes++;}};
 const imageFetch=()=>++calls===1?new Promise(resolve=>{releaseOld=resolve;}):new Response('png',{headers:{'Content-Type':'image/png'}});
 const h=harness(index,'http:',cache,imageFetch),first=h.node(),second=h.node();
 h.visible(first);h.visible(second);await settle();
 assert.deepEqual(h.requests.map(([url])=>url),['/api/art',file.url]);
 h.online();
 assert.equal(calls,1);
 releaseOld(new Response(null,{status:503}));await settle();
 assert.deepEqual(h.requests.map(([url])=>url),['/api/art',file.url,file.url]);
 assert.equal(writes,1);
 assert.equal(first.children[0].src,'blob:test');
 assert.equal(second.children[0].src,'blob:test');
});

test('a late thumbnail does not retry after its cache generation was cleared',async()=>{
 let rejectOld,calls=0,writes=0;
 const cache={get:async()=>null,put:async()=>{writes++;},clear:async()=>true};
 const imageFetch=()=>{calls++;return new Promise((_resolve,reject)=>{rejectOld=reject;});};
 const h=harness(index,'http:',cache,imageFetch),first=h.node();
 h.visible(first);await settle();
 await h.api.clearCache();h.online();
 rejectOld(Error('Old connection dropped'));await settle();
 assert.equal(calls,1);
 assert.equal(writes,0);
 assert.equal(first.children.length,0);
});

test('clearing storage detaches in-flight thumbnails before a new copy is requested',async()=>{
 const deliveries=[],sizes=[];
 const cache={get:async()=>null,put:async(url,blob)=>sizes.push(blob.size),clear:async()=>true};
 const h=harness(index,'http:',cache,()=>new Promise(resolve=>deliveries.push(resolve)));
 const first=h.node();h.visible(first);await settle();
 await h.api.clearCache();
 const second=h.node();h.visible(second);await settle();
 assert.equal(deliveries.length,2);
 deliveries[0](new Response('old',{headers:{'Content-Type':'image/png'}}));await settle();
 assert.equal(sizes.length,0);
 assert.equal(first.children[0].src,'blob:test');
 deliveries[1](new Response('fresh',{headers:{'Content-Type':'image/png'}}));await settle();
 assert.deepEqual(sizes,[5]);
 assert.equal(second.children[0].src,'blob:test');
});

test('catalog art index can start before visible images and a cache write never delays or duplicates display',async()=>{
 let finish;
 const cache={get:async()=>null,put:()=>new Promise(resolve=>{finish=resolve;})};
 const h=harness(index,'http:',cache,()=>new Response('png',{headers:{'Content-Type':'image/png'}}));
 h.api.preloadIndex();await settle();
 assert.deepEqual(h.requests.map(([url])=>url),['/api/art']);
 const first=h.node();h.visible(first);await settle();
 assert.equal(first.children[0].src,'blob:test');
 const next=h.node();h.visible(next);await settle();
 assert.equal(next.children[0].src,'blob:test');
 assert.deepEqual(h.requests.map(([url])=>url),['/api/art',file.url]);
 finish();await settle();
});

test('preview shares one observed thumbnail with repeated focus and a queued intersection',async()=>{
 const h=harness(),thumb=h.node(),card=h.node('spell-a','card'),gone=h.node();
 h.scan();await settle();
 gone.isConnected=false;
 for(const node of [card,gone,thumb,thumb])h.api.previewThumbnail(node);
 h.visible(thumb);await settle();
 assert.equal(thumb.children.length,1);
 assert.equal(card.children.length,0);
 assert.equal(gone.children.length,0);
 assert.equal(h.images.length,1);
 h.visible(card);await settle();
 assert.equal(card.children.length,1);
});
test('locking a page before preview prevents requests even for queued intersections',async()=>{
 const h=harness(),node=h.node();
 h.scan();await settle();h.api.lock();
 h.api.previewThumbnail(node);h.visible(node);await settle();
 assert.equal(h.requests.length,0);
});
test('a late private preview cannot paint over the next hero in a reused thumbnail',async()=>{
 const pending=[];
 const h=harness(index,'http:',null,null,()=>new Promise(resolve=>pending.push(resolve)));
 const node=h.node();
 h.scan();await settle();
 h.api.previewThumbnail(node);
 h.api.refreshPrivate();
 h.api.previewThumbnail(node);
 assert.equal(pending.length,2);
 pending[1](new Blob(['current']));await settle();
 assert.equal(node.children.length,1);
 const current=node.children[0];
 pending[0](new Blob(['previous']));await settle();
 h.visible(node);await settle();
 assert.deepEqual(node.children,[current]);
 assert.equal(h.images.length,1);
 assert.equal(h.requests.length,0);
});
