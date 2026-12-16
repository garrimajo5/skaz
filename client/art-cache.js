// Only common thumbnails. No game data, cookies, personal uploads or API bodies.
function createSkazArtCache({storage,locks,identity,origin,limit=2*1024*1024,maxFiles=128}){
 const name='skaz-art-thumbnails-v1:'+identity,generationKey=origin+'/art/common/.cache-generation';
 let closed=false,epoch=0,unavailable=false;
 const safe=url=>typeof url==='string'&&/^\/art\/common\/[a-f0-9]{64}\.png$/.test(url);
 const enabled=Boolean(storage&&locks?.request&&/^(local|[a-zA-Z0-9-]{8,80})$/.test(identity));
 async function readGeneration(cache){
  return (await cache.match(generationKey))?.headers.get('X-Skaz-Generation')??null;
 }
 async function reserveGeneration(cache,live){
  const current=await readGeneration(cache);
  if(!live())return null;
  if(current)return current;
  const generation=crypto.randomUUID();
  await cache.put(generationKey,new Response(null,{headers:{'X-Skaz-Generation':generation}}));
  return live()?generation:null;
 }
 async function run(fn){
  if(!enabled||closed||unavailable)return null;
  const generation=epoch;
  try{return await locks.request(name,async()=>{
   const live=()=>!closed&&generation===epoch;
   if(!live())return null;
   const cache=await storage.open(name);
   return live()?fn(cache,live):null;
  });}catch{unavailable=true;return null;}
 }
 async function list(cache){
  const rows=[];
  for(const key of await cache.keys()){
   if((key.url??key)===generationKey)continue;
   const response=await cache.match(key),size=Number(response?.headers.get('X-Skaz-Bytes'));
   if(!Number.isSafeInteger(size)||size<1||size>32768){await cache.delete(key);continue;}
   rows.push({key,size});
  }
  return rows;
 }
 return {
  generation:()=>run(reserveGeneration),
  async isCurrent(generation){
   return !!generation&&await run(async(cache,live)=>generation===await readGeneration(cache)&&live());
  },
  async remove(url,failedBlob){
   if(!safe(url))return false;
   return run(async(cache,live)=>{
    const key=origin+url,response=await cache.match(key);
    if(!response)return false;
    const saved=await response.blob();
    if(saved.size!==failedBlob.size)return false;
    // Another tab may already have replaced the bytes for this URL.
    const expected=new Uint8Array(await failedBlob.arrayBuffer());
    const current=new Uint8Array(await saved.arrayBuffer());
    if(!live()||!current.every((byte,index)=>byte===expected[index]))return false;
    return cache.delete(key);
   });
  },
  async get(url){if(!safe(url))return null;return run(async(cache,live)=>{
   const response=await cache.match(origin+url);if(!response)return null;
   const blob=await response.blob();
   if(blob.type!=='image/png'||blob.size>32768||blob.size!==Number(response.headers.get('X-Skaz-Bytes'))){await cache.delete(origin+url);return null;}
   if(!live())return null;

   // Cache insertion order is the LRU order, under the cross-tab lock.
   await cache.delete(origin+url);await cache.put(origin+url,new Response(blob,{headers:{'Content-Type':'image/png','X-Skaz-Bytes':String(blob.size)}}));
   return live()?blob:null;
  });},
  async put(url,blob,generation){if(generation===null||!safe(url)||blob.type!=='image/png'||blob.size<1||blob.size>32768||blob.size>limit)return false;
   return run(async(cache,live)=>{
    const current=generation===undefined?await reserveGeneration(cache,live):await readGeneration(cache);
    if(!current||generation!==undefined&&generation!==current||!live())return false;
    await cache.delete(origin+url);const rows=await list(cache);let bytes=rows.reduce((n,r)=>n+r.size,0);
    while(rows.length&&(bytes+blob.size>limit||rows.length>=maxFiles)){const row=rows.shift();await cache.delete(row.key);bytes-=row.size;}
    if(!live())return false;
    await cache.put(origin+url,new Response(blob,{headers:{'Content-Type':'image/png','X-Skaz-Bytes':String(blob.size)}}));return live();
   });
  },
  async stats(){return await run(async cache=>{const rows=await list(cache);return {files:rows.length,bytes:rows.reduce((n,r)=>n+r.size,0),limit,maxFiles};});},
  async clear({lock=false}={}){
   epoch++;if(lock)closed=true;
   if(!enabled)return false;
   try{
    // Deleting this cache invalidates both its images and its write tokens.
    await locks.request(name,()=>storage.delete(name));
    return true;
   }catch{unavailable=true;return false;}
  }
 };
}
