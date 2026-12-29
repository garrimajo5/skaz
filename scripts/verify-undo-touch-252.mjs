import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';

const [pkg,mode,...extra]=process.argv.slice(2);
if(!pkg||extra.length||mode&&mode!=='--mobile')throw Error('Usage: node scripts/verify-undo-touch-252.mjs PLAYWRIGHT_PACKAGE_JSON [--mobile]');
const mobile=mode==='--mobile';
const {chromium}=createRequire(resolve(pkg))('playwright');
const origin='http://127.0.0.1:4337';
const read=async()=>await (await fetch(origin+'/api/workspace')).json();
const change=origin+'/api/resources/change';
const fixture=createQuickAccessFixture({campaignPeople:true});

async function verify(size,theme,expire=false){
 const browser=await chromium.launch({...(process.env.SKAZ_QA_ENGINE?{executablePath:process.env.SKAZ_QA_ENGINE}:{channel:'msedge'}),ignoreDefaultArgs:['--hide-scrollbars'],
  args:size?['--blink-settings=minimumFontSize='+size]:[]});
 try{
  const page=await browser.newPage({hasTouch:true,isMobile:mobile,deviceScaleFactor:mobile?2:1,viewport:{width:744,height:930}});
  page.setDefaultTimeout(5000);
  await page.addInitScript(value=>localStorage.setItem('skaz-theme',value),theme);
  if(expire)await page.clock.install();
  const session=await page.context().newCDPSession(page);
  const touch=(type,p)=>session.send('Input.dispatchTouchEvent',{type,touchPoints:p?[p]:[]});
  const resize=async width=>{
   await page.setViewportSize({width,height:930});
   await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(done)))));
  };
  const writes=[];
  page.on('request',req=>{if(req.method()==='POST')writes.push(new URL(req.url()).pathname);});
  const before=await read();
  await page.goto(origin+'/#play');
  const ready=()=>page.locator('#sync-status[data-state=ready]').waitFor();
  await ready();await page.evaluate(()=>document.fonts.ready);
  const undo=page.locator('#toast.show #undo');
  const spend=page.locator('[data-resource=slot1][data-tracker]').first();
  await Promise.all([page.waitForResponse(change),spend.tap()]);
  await ready();await undo.waitFor();
  const after=await read();
  assert.equal(after.revision,before.revision+1);
  assert.notDeepEqual(after.state.slots,before.state.slots);
  const largePhone=mobile&&size===24;
  const [from,to]=size?(mobile?[360,450]:[440,390]):[744,mobile?585:600];
  for(const end of expire?['touchEnd']:['touchCancel','touchEnd']){
   // Start with the narrow, scrolled layout. Only the upper part of Undo
   // overlaps Start combat when the mobile header comes back into view.
   if(largePhone)await resize(320);
   await resize(from);
   const b=await undo.boundingBox(),p={x:b.x+b.width/2,y:b.y+(largePhone?6:b.height/2)};
   const hit=el=>el.evaluate((b,{x,y})=>b.contains(document.elementFromPoint(x,y)),p);
   assert.ok(await hit(undo));
   await touch('touchStart',p);
   if(largePhone)await page.evaluate(()=>window.scrollTo(0,0));
   await resize(to);
   const replacement=await page.evaluate(({x,y})=>{
    const button=document.elementFromPoint(x,y)?.closest('button');
    return button?.id||button?.dataset.resource;
   },p);
   assert.equal(replacement,size?'play-battle-toggle':'slot2');
   if(expire)await page.clock.fastForward(12500);
   await touch(end);
   await resize(to);
   assert.equal(await undo.isVisible(),!expire);
   assert.ok(await page.locator('#play-battle-toggle').isVisible());
   assert.deepEqual(writes,['/api/resources/change']);
   assert.equal((await read()).revision,after.revision);
  }
  if(expire){console.log(theme,'expiry OK');return;}
  await Promise.all([page.waitForResponse(change),undo.tap()]);
  await ready();
  const restored=await read();
  assert.equal(restored.revision,before.revision+2);
  assert.deepEqual(restored.state.slots,before.state.slots);
  assert.equal(writes.length,2);
  console.log(theme,'undo OK');
  // A second command from the keyboard replaces Undo without changing its id.
  // The pending touch still belongs to the old notice.
  if(!size){
   await resize(744);
   await Promise.all([page.waitForResponse(change),spend.tap()]);
   await ready();await undo.waitFor();await resize(744);
   const original=await undo.elementHandle();
   const b=await original.boundingBox(),p={x:b.x+b.width/2,y:b.y+b.height/2};
   const hit=button=>button.evaluate((el,{x,y})=>el.contains(document.elementFromPoint(x,y)),p);
   assert.ok(await hit(original));
   await touch('touchStart',p);
   const second=page.locator('[data-resource=slot2][data-tracker]').first();
   await Promise.all([page.waitForResponse(change),second.press('Enter')]);
   await ready();await resize(744);
   assert.equal(await original.evaluate(el=>el.isConnected),false);
   assert.ok(await hit(undo));
   const replacement=await read();
   assert.equal(replacement.revision,restored.revision+2);
   await touch('touchEnd');await resize(744);
   assert.equal(writes.length,4);
   assert.equal((await read()).revision,replacement.revision);
   await Promise.all([page.waitForResponse(change),undo.tap()]);
   await ready();
   assert.deepEqual((await read()).state.slots,after.state.slots);
   assert.equal(writes.length,5);
   console.log(theme,'replacement OK');
  }
 }finally{await browser.close();}
}

try{
 await new Promise((ok,fail)=>fixture.server.once('error',fail).listen(4337,'127.0.0.1',ok));
 await verify(0,'polar');
 await verify(24,'coal');
 await verify(0,'atlas',true);
}finally{fixture.server.close();}
