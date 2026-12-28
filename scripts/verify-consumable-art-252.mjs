import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';

const pkg=process.argv[2];
if(!pkg)throw Error('Usage: node scripts/verify-consumable-art-252.mjs PLAYWRIGHT_PACKAGE_JSON');
const {chromium}=createRequire(resolve(pkg))('playwright');
const origin='http://127.0.0.1:4337';
const fixture=createQuickAccessFixture({
 chargedItem:true,extraItems:['srd51:2014:item:staff-of-fire'],
 extraSpells:['light','fly','resistance','fire-bolt','ray-of-frost','mage-hand']
});
const revision=async()=> (await (await fetch(origin+'/api/workspace')).json()).revision;
const browser=await chromium.launch(process.env.SKAZ_QA_ENGINE?{executablePath:process.env.SKAZ_QA_ENGINE}:{channel:'msedge'});
try{
 await new Promise((ok,no)=>fixture.server.once('error',no).listen(4337,'127.0.0.1',ok));
 const before=await revision();
 const index=await (await fetch(origin+'/api/art')).json();
 const files=new Map(index.entries.map(row=>[row.id,row.files.thumbnail?.url]));
 const settle=page=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
 for(const [width,height,theme,mode] of [[1180,820,'polar','hover'],[1000,600,'coal','focus'],[390,844,'atlas','touch'],
  [1180,820,'polar','save-data'],[1000,600,'coal','delayed']]){
  const page=await browser.newPage({viewport:{width,height},hasTouch:mode==='touch'});
  let release;
  const gate=new Promise(done=>{release=done;});
  try{
   const requests=[];
   page.on('request',request=>requests.push(new URL(request.url()).pathname));
   if(mode==='save-data')await page.addInitScript(()=>Object.defineProperty(navigator,'connection',{value:{saveData:true}}));
   if(mode==='delayed')await page.route('**/api/art',async route=>{await gate;await route.continue()});
   page.setDefaultTimeout(4500);
   await page.addInitScript(t=>localStorage.setItem('skaz-theme',t),theme);
   await page.goto(origin+'/?qa=skaz-252-consumable-art#play');
   const jump=page.locator('#play-show-consumables');
   await jump.waitFor();
   const tiles=page.locator('.play-consumables [data-skaz-art]');
   await tiles.nth(2).waitFor({state:'attached'});
   await settle(page);
   assert.ok(await tiles.first().evaluate(n=>n.getBoundingClientRect().top>innerHeight+80));
   const loaded=()=>tiles.evaluateAll(nodes=>nodes.map(n=>!!n.querySelector('img')?.naturalWidth));
   assert.deepEqual(await loaded(),[false,false,false]);
   const urls=(await tiles.evaluateAll(nodes=>nodes.map(node=>node.dataset.skazArt))).map(id=>files.get(id));
   assert.ok(urls.every(Boolean));
   const counts=()=>urls.map(url=>requests.filter(path=>path===url).length);
   assert.deepEqual(counts(),[0,0,0]);
   if(mode==='save-data'||mode==='delayed'){
    await jump.focus();
    await settle(page);
    if(mode==='save-data')await page.locator('.play-spell-row .skaz-art-loaded').first().waitFor();
    assert.deepEqual(counts(),[0,0,0]);
    await jump.press('Enter');
    await page.locator('#play-consumables-title:focus').waitFor();
    const first=page.locator('.play-item .play-action-command').first();
    const rect=await first.boundingBox();
    release();
    await tiles.nth(1).locator('img').waitFor({state:'attached'});
    await tiles.first().locator('img').waitFor({state:'attached'});
    await settle(page);
    assert.deepEqual(await first.boundingBox(),rect);
    assert.deepEqual(counts().slice(0,2),[1,1]);
    assert.equal(await revision(),before);
    console.log(width,theme,mode,'jump before images, position unchanged');
    continue;
   }
   if(mode==='hover')await jump.hover();
   else if(mode==='focus')await jump.focus();
   else {
    const rect=await jump.boundingBox();
    const cdp=await page.context().newCDPSession(page);
    const point={x:rect.x+rect.width/2,y:rect.y+rect.height/2};
    await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});
    await cdp.send('Input.dispatchTouchEvent',{type:'touchCancel',touchPoints:[]});
    await cdp.detach();
   }
   await tiles.nth(1).locator('img').waitFor({state:'attached'});
   await tiles.first().locator('img').waitFor({state:'attached'});
   await tiles.evaluateAll(nodes=>Promise.all(nodes.slice(0,2).map(n=>n.querySelector('img').decode())));
   assert.deepEqual(await loaded(),[true,true,false]);
   assert.deepEqual(counts(),[1,1,0]);
   await jump.focus();
   assert.ok(await jump.evaluate(n=>document.activeElement===n));
   await tiles.evaluateAll(nodes=>nodes.slice(0,2).forEach(n=>n.firstPreview=n.querySelector('img')));
   if(mode==='touch')await jump.tap();else await jump.press('Enter');
   await page.locator('#play-consumables-title:focus').waitFor();
   await settle(page);
   assert.ok(await tiles.evaluateAll(nodes=>nodes.slice(0,2).every(n=>n.querySelectorAll('img').length===1&&n.firstPreview===n.querySelector('img'))));
   assert.equal(await revision(),before);
   assert.deepEqual(counts().slice(0,2),[1,1]);
   console.log(width,theme,mode,'two previews, same nodes, no writes');
  }finally{release();await page.close()}
 }
}finally{await browser.close();if(fixture.server.listening)await fixture.stop()}
