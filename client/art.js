// Common catalog art is decorative: names, rules and actions never depend on it.
const SkazArt=(()=>{
 const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 let pendingIndex,indexLoading=false,retryAfter=0,connectionVersion=0;
 const failed=new Set();
 let closed=false,cacheGeneration=0,renderGeneration=0;
 const objectUrls=new Map(),thumbnailLoads=new Map();
 const cache=(()=>{try{return typeof createSkazArtCache==='function'?createSkazArtCache({storage:globalThis.caches,locks:globalThis.navigator?.locks,identity:typeof SkazAccount!=='undefined'?SkazAccount.userId||'local':'local',origin:location.origin}):null;}catch{return null;}})();
 function requestArt(url,stillCurrent=()=>true){
  const version=connectionVersion;
  const send=()=>fetch(url,{cache:'no-store',signal:AbortSignal.timeout(10000)});
  const reconnected=async()=>!closed&&version!==connectionVersion&&await stillCurrent()&&!closed;
  // A failure from before a reconnect may arrive after the online handler.
  return send().then(async response=>{
   if(response.status>=500&&await reconnected()){
    void response.body?.cancel().catch(()=>{});
    return send();
   }
   return response;
  },async error=>{
   if(!await reconnected())throw error;
   return send();
  });
 }
 async function readIndex(){
  const response=await requestArt('/api/art');
  if(!response.ok)throw Error('Art unavailable');
  const data=await response.json();
  if(data.schemaVersion!==1||!Array.isArray(data.entries)||data.entries.length>1000)throw Error('Invalid art index');
  const entries=new Map();
  for(const item of data.entries){
   if(typeof item.id!=='string'||entries.has(item.id))throw Error('Invalid art identity');
   for(const role of ['thumbnail','card']){
    const file=item.files?.[role];
    if(!file||!/^\/art\/common\/[a-f0-9]{64}\.png$/.test(file.url)||!['width','height'].every(key=>Number.isInteger(file[key])&&file[key]>0&&file[key]<=384))throw Error('Invalid art file');
   }
   entries.set(item.id,item);
  }
  return entries;
 }
 async function index(){
  if(closed||location.protocol==='file:'||!pendingIndex&&Date.now()<retryAfter)return null;
  if(!pendingIndex){
   indexLoading=true;
   pendingIndex=readIndex().catch(()=>{pendingIndex=null;retryAfter=Date.now()+10000;return null;}).finally(()=>{indexLoading=false;});
  }
  return pendingIndex;
 }
 function markup(entry,role='thumbnail'){
  if(!entry?.id||!['spell','item','artifact','monster'].includes(entry.kind))return '';
  const size=role==='card'?'card':'thumbnail';
  const schools=['abjuration','conjuration','divination','enchantment','evocation','illusion','necromancy','transmutation'];
  const icon=entry.kind==='spell'?'school-'+(schools.includes(entry.spell?.school)?entry.spell.school:'unknown'):entry.kind==='monster'?'monster':'bag';
  return `<span class="skaz-art skaz-art-${size}" data-skaz-art="${escape(entry.id)}" data-art-role="${size}" aria-hidden="true"><span class="skaz-art-fallback"><span data-ui-icon="${icon}"></span></span></span>`;
 }

 async function fetchThumbnail(url,generation){
  try{
   const saved=await cache.get(url);
   if(saved)return {blob:saved};
   if(closed)return null;
   const sharedGeneration=await cache.generation?.();
   if(closed)return null;
   const current=()=>generation===cacheGeneration;
   const canRetry=async()=>current()&&(!sharedGeneration||await cache.isCurrent(sharedGeneration))&&current();
   const response=await requestArt(url,canRetry);
   if(response.status===401||response.status===403){
    if(typeof SkazAccount!=='undefined'&&SkazAccount.userId)SkazAccount.lock();else lock();
    await response.body?.cancel();return null;
   }
   if(!response.ok||response.headers.get('Content-Type')?.split(';')[0]!=='image/png'){
    await response.body?.cancel();return null;
   }
   const blob=await response.blob();
   if(!blob.size||blob.size>32768)return null;
   const caching=!closed&&current()?cache.put(url,blob,sharedGeneration):null;
   return {blob,caching};
  }catch{return null;}
 }
 function loadThumbnail(url,generation){
  // A clear or a scope change detaches old requests. They may finish painting
  // the same public asset, but only the current generation may write its cache.
  if(generation!==cacheGeneration)return fetchThumbnail(url,generation).then(result=>result?.blob??null);
  const pending=thumbnailLoads.get(url);
  if(pending)return pending;
  const request=fetchThumbnail(url,generation).then(result=>{
   const clear=()=>{if(thumbnailLoads.get(url)===request)thumbnailLoads.delete(url);};
   if(result?.caching)void result.caching.then(clear,clear);
   else clear();
   return result?.blob??null;
  });
  thumbnailLoads.set(url,request);
  return request;
 }
 function invalidateThumbnails(){cacheGeneration++;thumbnailLoads.clear();}
 async function hydrate(node){
  const generation=cacheGeneration;let renderVersion=renderGeneration;
  if(typeof SkazPersonalArtView!=='undefined'){
   SkazPersonalArtView.sync();renderVersion=renderGeneration;
   try{
    const privateBlob=await SkazPersonalArtView.read(node.dataset.skazArt,node.dataset.artRole);
    if(closed||!node.isConnected||renderVersion!==renderGeneration)return;
    if(privateBlob){const img=document.createElement('img');img.alt='';img.width=img.height=node.dataset.artRole==='thumbnail'?96:384;img.decoding='async';const url=URL.createObjectURL(privateBlob);objectUrls.set(node,url);img.src=url;img.addEventListener('load',()=>node.classList.add('skaz-art-loaded'),{once:true});img.addEventListener('error',()=>{img.remove();URL.revokeObjectURL(url);objectUrls.delete(node);node.classList.remove('skaz-art-loaded');if(node.isConnected)failed.add(node);},{once:true});node.append(img);return;}
   }catch{if(!closed&&node.isConnected&&renderVersion===renderGeneration)failed.add(node);return;}
  }
  const entries=await index();if(closed||!node.isConnected||renderVersion!==renderGeneration)return;
  if(!entries){failed.add(node);return;}
  const item=entries.get(node.dataset.skazArt),file=item?.files[node.dataset.artRole];if(!file)return;
  const useThumbnailCache=cache&&node.dataset.artRole==='thumbnail';
  const blob=useThumbnailCache?await loadThumbnail(file.url,generation):null;
  if(closed||!node.isConnected||renderVersion!==renderGeneration)return;
  if(useThumbnailCache&&!blob){failed.add(node);return;}
  const img=document.createElement('img');img.alt='';img.width=file.width;img.height=file.height;img.loading='eager';img.decoding='async';
  const imageConnection=connectionVersion;
  img.addEventListener('load',()=>{
   if(!closed&&node.isConnected&&renderVersion===renderGeneration)node.classList.add('skaz-art-loaded');
  },{once:true});
  img.addEventListener('error',()=>{
   if(closed||renderVersion!==renderGeneration)return;
   node.classList.remove('skaz-art-loaded');
   img.remove();
   if(blob){
    const url=objectUrls.get(node);
    if(url){URL.revokeObjectURL(url);objectUrls.delete(node);}
    void cache.remove(file.url,blob);
   }
   if(!node.isConnected)return;
   // Direct images report errors separately from the index and thumbnail fetches.
   if(!blob&&imageConnection!==connectionVersion){
    seen.delete(node);
    scan();
   }else failed.add(node);
  },{once:true});
  if(blob){const url=URL.createObjectURL(blob);objectUrls.set(node,url);img.src=url;}else img.src=file.url;
  node.append(img);
 }
 const seen=new WeakSet(),watching=new Set();
 // A queued intersection may arrive after an explicit preview. Claim each
 // observed node only once, including while its first fetch is still pending.
 function reveal(node){
  if(closed||!watching.delete(node))return;
  visibility.unobserve(node);
  if(node.isConnected)void hydrate(node);
 }
 function previewThumbnail(node){
  if(node?.dataset.artRole==='thumbnail')reveal(node);
 }
 const visibility=typeof IntersectionObserver==='function'?new IntersectionObserver(entries=>{
  for(const entry of entries)if(entry.isIntersecting)reveal(entry.target);
 },{rootMargin:'80px'}):null;
 function scan(){
  for(const [node,url] of objectUrls)if(!node.isConnected){URL.revokeObjectURL(url);objectUrls.delete(node);}
  if(closed||location.protocol==='file:')return;
  for(const node of failed)if(!node.isConnected)failed.delete(node);
  for(const node of watching)if(!node.isConnected){visibility.unobserve(node);watching.delete(node);}
  for(const node of document.querySelectorAll('[data-skaz-art]'))if(node.isConnected&&!seen.has(node)){seen.add(node);if(visibility){watching.add(node);visibility.observe(node);}else hydrate(node);}
 }
 // A transient outage must not poison the page until reload. Retry only failed
 // slots after reconnect, through visibility observation; never replay actions.
 if(typeof addEventListener==='function')addEventListener('online',()=>{
  connectionVersion++;retryAfter=0;if(!indexLoading)pendingIndex=null;
  for(const node of failed)seen.delete(node);failed.clear();scan();
 });
 if(typeof MutationObserver==='function'){
  let queued=false;
  new MutationObserver(()=>{if(!queued){queued=true;queueMicrotask(()=>{queued=false;scan();});}}).observe(document.body,{childList:true,subtree:true});
 }
 function refreshPrivate(){renderGeneration++;invalidateThumbnails();for(const url of objectUrls.values())URL.revokeObjectURL(url);objectUrls.clear();for(const node of document.querySelectorAll('[data-skaz-art]')){for(const img of node.querySelectorAll?.('img')||[])img.remove();node.classList.remove('skaz-art-loaded');seen.delete(node);}failed.clear();scan();}
 async function clearCache(){invalidateThumbnails();return cache?cache.clear():false;}
 function lock(){closed=true;invalidateThumbnails();pendingIndex=null;failed.clear();for(const url of objectUrls.values())URL.revokeObjectURL(url);objectUrls.clear();void cache?.clear({lock:true});}
 return {refreshPrivate,markup,previewThumbnail,preloadIndex:()=>{void index();},clearCache,cacheStats:async()=>cache?cache.stats():null,lock};
})();
