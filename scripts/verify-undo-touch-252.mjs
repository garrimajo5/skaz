import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';

const {chromium}=createRequire(resolve(process.argv[2]))('playwright');
const origin='http://127.0.0.1:4337';
const read=async()=>await (await fetch(origin+'/api/workspace')).json();
const change=origin+'/api/resources/change';
const fixture=createQuickAccessFixture({campaignPeople:true});

async function verify(size,theme,expire=false){
 const browser=await chromium.launch({channel:'msedge',ignoreDefaultArgs:['--hide-scrollbars'],
  args:size?['--blink-settings=minimumFontSize='+size]:[]});
 try{
  const page=await browser.newPage({hasTouch:true,viewport:{width:744,height:930}});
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
  for(const end of expire?['touchEnd']:['touchCancel','touchEnd']){
   await resize(size?440:744);
   const b=await undo.boundingBox(),p={x:b.x+b.width/2,y:b.y+b.height/2};
   const hit=el=>el.evaluate((b,{x,y})=>b.contains(document.elementFromPoint(x,y)),p);
   assert.ok(await hit(undo));
   await touch('touchStart',p);
   await resize(size?390:600);
   const replacement=await page.evaluate(({x,y})=>{
    const button=document.elementFromPoint(x,y)?.closest('button');
    return button?.id||button?.dataset.resource;
   },p);
   assert.equal(replacement,size?'play-battle-toggle':'slot2');
   if(expire)await page.clock.fastForward(12500);
   await touch(end);
   await resize(size?390:600);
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
 }finally{await browser.close();}
}

try{
 await new Promise((ok,fail)=>fixture.server.once('error',fail).listen(4337,'127.0.0.1',ok));
 await verify(0,'polar');
 await verify(24,'coal');
 await verify(0,'atlas',true);
}finally{fixture.server.close();}
