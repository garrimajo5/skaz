import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';

const [pkg]=process.argv.slice(2);
if(!pkg)throw Error('Usage: node scripts/verify-battle-undo-252.mjs PLAYWRIGHT_PACKAGE');
const {chromium}=createRequire(resolve(pkg))('playwright');
const origin='http://127.0.0.1:4337';
const engine=process.env.SKAZ_QA_ENGINE?{executablePath:process.env.SKAZ_QA_ENGINE}:{channel:'msedge'};

// The scrollbar gutter may be included in clientWidth. Test the actual hit area,
// not just the centre, without Playwright scrolling the undo button into view.
async function undoPoint(page){
 const hit=await page.locator('#toast.show #undo').evaluate(async button=>{
  await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  const root=document.documentElement.getBoundingClientRect();
  const notice=button.closest('#toast').getBoundingClientRect();
  const r=button.getBoundingClientRect(),y=r.top+r.height/2;
  const reachable=[r.left+1,r.right-1].every(x=>button.contains(document.elementFromPoint(x,y)));
  return {x:r.right-1,y,reachable,width:r.width,height:r.height,
   left:notice.left-root.left,right:root.right-notice.right};
 });
 assert.ok(hit.reachable&&hit.width>=44&&hit.height>=44&&hit.left>=-1&&hit.right>=-1,JSON.stringify(hit));
 return hit;
}

async function checkPhoneUndo(page,read,ready,width,height){
 const before=await read();
 const tap=async selector=>{
  await page.locator(selector).tap();
  await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
 };
 await tap('#play-battle-toggle');
 await tap('#play-turn-action');
 await page.locator('#play-turn-form [name=remaining]').fill('0');
 await tap('#play-turn-form button[type=submit]');
 await page.locator('[data-play-cast$=":magic-missile"]').tap();
 await ready();
 assert.equal((await read()).state.slots[1],before.state.slots[1]-1);
 let point=await undoPoint(page);
 if(width===375){
  const effects=await page.locator('.play-hero-band .play-effects').boundingBox();
  const toast=await page.locator('#toast').boundingBox();
  assert.ok(toast.y+toast.height<=effects.y||effects.y+effects.height<=toast.y||
   toast.x+toast.width<=effects.x||effects.x+effects.width<=toast.x,'slot notice obscured effects');
  await page.locator('.bottomnav [data-page=spells]').tap();
  await page.locator('body[data-page=spells]').waitFor();
  await page.setViewportSize({width:height,height:width});
  assert.equal(await page.locator('body').getAttribute('data-page'),'spells');
  point=await undoPoint(page);
 }
 await page.touchscreen.tap(point.x,point.y);
 await page.locator('#toast.show #undo').waitFor({state:'hidden'});
 await ready();
 await page.setViewportSize({width,height});
 await page.reload();
 await ready();
 if(width===375)await page.locator('.bottomnav [data-page=play]').tap();
 await page.locator('#play-next-round').waitFor();
 assert.deepEqual(await page.locator('[data-turn-remaining]').allTextContents(),['1','0','1','1']);
 assert.equal(await page.locator('#play-round-label').textContent(),'1');
 await tap('#play-battle-end');
 const end=await read();
 assert.deepEqual(end.state.slots,before.state.slots);
 assert.equal(end.revision,before.revision+2);
 assert.deepEqual(end.context,before.context);
}

async function run(browser,width,height,theme){
 const fixture=createQuickAccessFixture({campaignPeople:true});
 const page=await browser.newPage({viewport:{width,height},hasTouch:true});
 page.setDefaultTimeout(5000);
 const read=async()=> (await fetch(origin+'/api/workspace')).json();
 const ready=()=>page.locator('#sync-status[data-state=ready]').waitFor();
 try{
  await new Promise((ok,fail)=>fixture.server.once('error',fail).listen(4337,'127.0.0.1',ok));
  await page.addInitScript(value=>localStorage.setItem('skaz-theme',value),theme);
  await page.goto(origin+'/#play');
  await ready();
  await page.evaluate(()=>document.fonts.ready);
  assert.equal(await page.locator('body').getAttribute('data-theme'),theme);
  await checkPhoneUndo(page,read,ready,width,height);
 }finally{
  await page.close();
  if(fixture.server.listening)await fixture.stop();
 }
}

// With the thumb hidden Chromium can still reserve a stable CSS gutter.
for(const native of [false,true])for(const size of [0,24]){
 const browser=await chromium.launch({...engine,ignoreDefaultArgs:native?['--hide-scrollbars']:[],
  args:size?['--blink-settings=minimumFontSize=24']:[]});
 try{
  for(const [w,h] of [[320,568],[375,740]]){
   for(const theme of ['polar','coal','atlas'])await run(browser,w,h,theme);
   console.log({native,size,w,h,themes:3});
  }
 }finally{await browser.close()}
}
