import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';

const {chromium}=createRequire(resolve(process.argv[2]))('playwright');
const origin='http://127.0.0.1:4337';
const url=origin+'/api/resources/change';
const fixture=createQuickAccessFixture({chargedItem:true});
const settle=page=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));

async function check(page,route,touch){
 const magic=route==='spells';
 const slot=page.locator((magic?'#magic-slot-balances':'#quick-resource-list')+' button[data-resource=slot1]').nth(2);
 const cards=magic?'#personal-spell-results .book-spell-card':'[data-play-read=spell], [data-play-read=item]';
 const ready=()=>page.locator('#sync-status[data-status=ready]').waitFor();
 await page.goto(origin+'/#'+route);
 await ready();
 const first=page.locator(cards).first();
 await first.scrollIntoViewIfNeeded();
 await page.waitForFunction(selector=>Array.from(document.querySelectorAll(selector)).some(el=>{
  const img=el.querySelector('img');
  return img?.complete&&img.naturalWidth>0;
 }),cards);
 await slot.evaluate(el=>el.scrollIntoView({block:'center',inline:'center'}));
 await slot.focus();
 await settle(page);
 if(!magic)assert.ok(await page.locator('[data-play-read=item]').count()>=2);
 const count=await page.evaluate(({cards,magic})=>{
  const rows=Array.from(document.querySelectorAll(cards));
  const images=rows.flatMap(row=>Array.from(row.querySelectorAll('img'))).filter(img=>img.complete&&img.naturalWidth>0);
  const controls=magic?['#personal-spell-search input[name=q]','#book-add-spell']:['[data-play-read=item]'];
  const nodes=[document.activeElement,...controls.map(s=>document.querySelector(s)),...rows,...images];
  const geometry=()=>[scrollX,scrollY,...nodes.flatMap(node=>{
   const r=node.getBoundingClientRect();
   return [r.left,r.top,r.width,r.height];
  })];
  const before=JSON.stringify(geometry());
  const failures=new Set();
  const sources=images.map(img=>img.currentSrc);
  document.addEventListener('focusin',event=>{if(event.target!==nodes[0])failures.add('focusin')});
  new MutationObserver(records=>{
   for(const record of records)for(const removed of record.removedNodes){
    if(nodes.some(node=>removed===node||removed.contains(node)))failures.add('removed');
   }
  }).observe(document.body,{subtree:true,childList:true});
  for(const image of images)image.addEventListener('load',()=>failures.add('reload'));
  const checkFrame=()=>{
   if(nodes.some(node=>!node.isConnected))failures.add('detached');
   if(images.some((img,i)=>!img.complete||!img.naturalWidth||img.currentSrc!==sources[i]))failures.add('image');
   if(document.activeElement!==nodes[0])failures.add('focus');
   if(JSON.stringify(geometry())!==before)failures.add('geometry');
   requestAnimationFrame(checkFrame);
  };
  checkFrame();
  window.artChecks=()=>[...failures];
  return images.length;
 },{cards,magic});
 assert.ok(count>0);
 const commands=[];
 page.on('request',req=>{if(req.url()===url)commands.push(req.method())});
 for(const remaining of [2,3]){
  let release,committed;
  const gate=new Promise(resolve=>{release=resolve});
  const saved=new Promise(resolve=>{committed=resolve});
  await page.route(url,async intercepted=>{
   try{
    const response=await intercepted.fetch({timeout:5000});
    committed(response.status());
    await gate;
    await intercepted.fulfill({response});
   }catch{
    committed(0);
    await intercepted.abort().catch(()=>{});
   }
  },{times:1});
  const sent=page.waitForRequest(url),reply=page.waitForResponse(url).catch(()=>null);
  try{
   if(touch)await slot.tap();
   else await slot.press('Enter');
   await sent;
   assert.equal(await saved,200);
   await settle(page);
   assert.deepEqual(await page.evaluate(()=>window.artChecks()),[],route+' pending '+remaining);
  }finally{release()}
  assert.equal((await reply)?.status(),200);
  await ready();
  await settle(page);
  assert.deepEqual(await page.evaluate(()=>window.artChecks()),[],route+' saved '+remaining);
  assert.equal((await (await fetch(origin+'/api/workspace')).json()).state.slots[1],remaining);
 }
 assert.deepEqual(commands,['POST','POST']);
 return count;
}

try{
 await new Promise((ok,fail)=>{fixture.server.once('error',fail);fixture.server.listen(4337,'127.0.0.1',ok)});
 for(const font of [0,24]){
  const browser=await chromium.launch({channel:'msedge',args:font?['--blink-settings=minimumFontSize=24']:[]});
  try{
   for(const [width,height,theme] of [[1512,982,'polar'],[820,1180,'coal'],[1180,820,'atlas'],[390,844,'polar'],[320,568,'coal'],[568,320,'atlas']]){
    for(const route of ['spells','play'])for(const touch of [false,true]){
     const page=await browser.newPage({viewport:{width,height},hasTouch:true});
     try{
      page.setDefaultTimeout(6000);
      await page.addInitScript(t=>localStorage.setItem('skaz-theme',t),theme);
      console.log(width,height,font,route,touch?'tap':'Enter',await check(page,route,touch));
     }finally{await page.close()}
    }
   }
  }finally{await browser.close()}
 }
}finally{if(fixture.server.listening)await fixture.stop()}
