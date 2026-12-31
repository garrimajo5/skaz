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
   left:notice.left-root.left,right:root.right-notice.right,
   screenLeft:notice.left,screenRight:innerWidth-notice.right,top:notice.top};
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

async function checkCutoutUndo(page,read,ready){
 const session=await page.context().newCDPSession(page);
 const before=await read();
 await page.locator('#play-battle-toggle').tap();
 for(const [width,left,right,top] of [[521,44,0,0],[568,0,44,0],[600,44,0,32]]){
  await page.setViewportSize({width,height:320});
  try{
   await session.send('Emulation.setSafeAreaInsetsOverride',{insets:{left,right,top,bottom:0}});
  }catch(error){
   if(!/Emulation\.setSafeAreaInsetsOverride.*(?:wasn't found|Method not found)/i.test(error.message))throw error;
   console.log('SKIP cutouts only: missing Emulation.setSafeAreaInsetsOverride');
   return;
  }
  await page.locator('[data-play-cast$=":magic-missile"]').tap();
  await ready();
  assert.equal((await read()).state.slots[1],before.state.slots[1]-1);
  let point=await undoPoint(page);
  const check=(start,end)=>assert.ok(point.screenLeft>=start-1&&point.screenRight>=end-1&&point.top>=top-1,
   JSON.stringify({width,start,end,top,point}));
  check(left,right);
  if(width===568){
   // System bars may change after the viewport has settled. Keep this same Undo.
   for(const [start,end] of [[0,0],[44,0],[0,44]]){
    await session.send('Emulation.setSafeAreaInsetsOverride',{insets:{left:start,right:end,top,bottom:0}});
    await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
    point=await undoPoint(page);
    check(start,end);
   }
  }
  await page.touchscreen.tap(point.x,point.y);
  await page.locator('#toast.show #undo').waitFor({state:'hidden'});
  await ready();
  assert.deepEqual((await read()).state.slots,before.state.slots);
 }
 assert.equal((await read()).revision,before.revision+6);
 console.log('Landscape cutouts, both edges and single undo OK');
}

async function checkCampaignReturn(page,read,ready){
 const session=await page.context().newCDPSession(page);
 const campaign=page.locator('.bottomnav [data-page=campaign][aria-current=page]');
 async function checkDock(left,right){
  try{
   await session.send('Emulation.setSafeAreaInsetsOverride',{insets:{left,right,top:0,bottom:0}});
  }catch(error){
   if(!/Emulation\.setSafeAreaInsetsOverride.*(?:wasn't found|Method not found)/i.test(error.message))throw error;
   console.log('SKIP campaign cutouts only: missing Emulation.setSafeAreaInsetsOverride');
   return;
  }
  const bounds=await campaign.evaluate(async button=>{
   await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
   const nav=button.closest('nav'),r=button.getBoundingClientRect();
   const start=nav.getBoundingClientRect().left+nav.clientLeft;
   return {start,end:start+nav.clientWidth,left:r.left,right:r.right};
  });
  assert.ok(bounds.left>=bounds.start-1&&bounds.right<=bounds.end+1,JSON.stringify(bounds));
 }
 const before=await read();
 const tap=async selector=>page.locator(selector).tap();
 await tap('#play-battle-toggle');
 await tap('#play-next-round');
 for(const people of [false,true]){
  await tap('[data-play-cast$=":magic-missile"]');
  await ready();
  await tap('.bottomnav [data-page=campaign]');
  await checkDock(0,0);
  await checkDock(44,0);
  await checkDock(0,44);
  await checkDock(0,0);
  if(people){
   await tap('.campaign-sections [data-target=people]');
   await page.locator('#campaign-query').waitFor();
   await page.locator('#campaign-section-heading:focus').waitFor();
   await undoPoint(page);
  }
  // The section takes focus below the fold. Scroll back as a player would.
  await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));
  await undoPoint(page);
  for(const selector of ['#session-menu-trigger','.workspace-return-action']){
   assert.ok(await page.locator(selector).evaluate(el=>{
    const r=el.getBoundingClientRect();
    return el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
   }),selector+' blocked by incoming receipt');
  }
  await tap('.workspace-return-action');
  await page.locator('#play-next-round').waitFor();
  assert.equal(await page.locator('#play-round-label').innerText(),'2');
  const point=await undoPoint(page);
  await page.touchscreen.tap(point.x,point.y);
  await page.locator('#toast.show #undo').waitFor({state:'hidden'});
  await ready();
  assert.deepEqual((await read()).state.slots,before.state.slots);
 }
 assert.equal((await read()).revision,before.revision+4);
 console.log('Campaign and People return with Undo OK');
}

// Measure before Playwright has a chance to scroll a covered target into view.
async function checkSummonEntry(page,read,ready,large){
 const before=await read();
 const manager=page.locator('#play-summons');
 const target=()=>manager.evaluate(async el=>{
  await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
  const {left,top,width,height,bottom}=el.getBoundingClientRect();
  const limit=document.querySelector('.bottomnav').getBoundingClientRect().top;
  const hit=[3,height/2,height-3].every(y=>el.contains(document.elementFromPoint(left+width/2,top+y)));
  return {hit,top,bottom,limit,width,height,x:left+width/2,y:top+height/2};
 });
 await page.locator('#play-battle-toggle').tap();
 await ready();
 if(large){
  // When the status strip needs more lines, the shortcut must reveal the button.
  await page.locator('#skip-to-summons').press('Enter');
  await page.locator('#play-summons:focus').waitFor();
 }
 const box=await target();
 assert.ok(box.hit&&box.top>=0&&box.bottom<=box.limit&&box.height>=44&&box.width>=44,JSON.stringify(box));
 await page.touchscreen.tap(box.x,box.y);
 await page.locator('#dialog[open] #play-summon-form').waitFor();
 await page.keyboard.press('Escape');
 await page.locator('#play-summons:focus').waitFor();
 assert.ok((await target()).hit);
 assert.equal(await page.locator('#play-round-label').textContent(),'1');
 assert.equal((await read()).revision,before.revision);
}

async function checkBattleLayout(page,read,ready,width){
 const first=await read();
 const start=page.locator('#play-battle-toggle');
 const next=page.locator('#play-next-round');
 const end=page.locator('#play-battle-end');
 const measure=async round=>{
  await ready();
  const control=round?next:start;
  assert.equal(await end.isVisible(),Boolean(round));
  assert.equal(await (round?start:next).isVisible(),false);
  assert.equal(await control.isVisible(),true);
  if(round){
   assert.equal(await page.locator('#play-round-label').innerText(),String(round));
   assert.equal(await next.getAttribute('aria-label'),'Следующий раунд. Текущий раунд '+round);
  }
  assert.equal(await page.locator('#play-turn-attack').isEnabled(),Boolean(round));
  const result=await control.evaluate(async button=>{
   await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
   const rect=node=>node.getBoundingClientRect();
   const center=node=>{
    const r=rect(node);
    return node.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
   };
   const end=document.querySelector('#play-battle-end');
   const targets=['#workspace-health','#play-summons','[data-play-cast]','#play-turn-attack','#quick-resource-list'];
   const coords=[button,...targets.map(s=>document.querySelector(s))].map(node=>{
    const r=rect(node);
    return [r.left,r.top,r.width,r.height];
   });
   return {coords,hit:center(button)&&(!end.offsetWidth||center(end)),
    columns:rect(document.querySelector('#play-summons')).right<=rect(document.querySelector('#quick-resource-list')).left};
  });
  assert.ok(result.hit,'Battle control is covered at '+width+' round '+round);
  assert.ok(result.coords.every(([,,w,h])=>w>0&&h>0));
  if(width===1512)assert.ok(result.columns,'Summons and resources should be in separate columns');
  return result.coords;
 };
 const before=await measure(0);
 await start.tap();
 assert.deepEqual(await measure(1),before);
 // Keep keyboard focus on the same button through the change of digit count.
 for(let round=2;round<=10;round++){
  await page.keyboard.press('Enter');
  if(round===2||round>=9)assert.deepEqual(await measure(round),before);
 }
 assert.equal(await next.evaluate(el=>document.activeElement===el),true);
 await page.reload();
 await ready();
 await page.evaluate(()=>document.fonts.ready);
 assert.deepEqual(await measure(10),before);
 await end.tap();
 assert.deepEqual(await measure(0),before);
 assert.equal(await start.evaluate(el=>document.activeElement===el),true);
 const after=await read();
 assert.equal(after.revision,first.revision);
 assert.deepEqual(after.state,first.state);
}

async function run(browser,width,height,theme,check=checkPhoneUndo){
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
  await check(page,read,ready,width,height);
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
  if(process.env.SKAZ_QA_BATTLE_LAYOUT==='1'){
   for(const theme of ['polar','coal','atlas']){
    await run(browser,320,568,theme,(page,read,ready)=>checkSummonEntry(page,read,ready,size===24));
    console.log('Summons 320×568',theme,native,size,'OK');
   }
   for(const [w,h,theme] of [
    [1512,982,'polar'],[1180,820,'atlas'],[1133,744,'coal'],[744,1133,'atlas'],
    [820,1180,'coal'],[1024,768,'polar'],[568,320,'polar'],[390,844,'coal'],[320,568,'polar']
   ]){
    await run(browser,w,h,theme,checkBattleLayout);
    console.log(w,h,theme,native,size,'battle layout OK');
   }
   continue;
  }
  if(native&&size===24){
   await run(browser,521,320,'polar',checkCutoutUndo);
   await run(browser,521,320,'coal',checkCampaignReturn);
  }
  for(const [w,h] of [[320,568],[375,740]]){
   for(const theme of ['polar','coal','atlas'])await run(browser,w,h,theme);
   console.log({native,size,w,h,themes:3});
  }
 }finally{await browser.close()}
}
