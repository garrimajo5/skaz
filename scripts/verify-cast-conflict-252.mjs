import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';

const [pkg,mode,...extra]=process.argv.slice(2);
if(!pkg||extra.length||mode&&mode!=='--large-type')throw Error('Usage: node scripts/verify-cast-conflict-252.mjs PLAYWRIGHT_PACKAGE [--large-type]');
const {chromium}=createRequire(resolve(pkg))('playwright');
const origin='http://127.0.0.1:4337';
const workspace=async()=> (await (await fetch(origin+'/api/workspace')).json());

async function addTwinSummons(page){
 const form=page.locator('#play-summon-form');
 const current=()=>page.locator('.play-screen').getAttribute('data-play-summon-id');
 const ids=[];
 for(const hp of ['8','0']){
  await page.locator('#play-summons').tap();
  if(ids.length)await page.locator('#play-summon-new').tap();
  await form.locator('[name=name]').fill('Страж');
  await form.locator('[name=hp]').fill(hp);
  await form.locator('[name=maximum]').fill('12');
  await form.locator('button[type=submit]').tap();
  await form.waitFor({state:'hidden'});
  ids.push(await current());
 }
 assert.ok(ids[0]&&ids[1]&&ids[0]!==ids[1]);
 await page.locator('#play-actor-next').tap();
 assert.equal(await current(),null);
 return async index=>{
  await page.locator('#play-actor-prev').tap();
  assert.equal(await current(),ids[index]??null);
  if(index>=0)assert.equal(await page.locator('.play-hp-current').innerText(),index?'0':'8');
 };
}

// Hold only the confirmation read. Closing the review must leave the pending
// command intact even if the same dialog now belongs to a summon.
async function interruptConfirmation(page,fail){
 const gate=Promise.withResolvers(),url=origin+'/api/workspace';
 const request=page.waitForRequest(url);
 await page.route(url,async route=>{
  await gate.promise;
  if(fail)await route.abort('failed');
  else await route.continue();
 },{times:1});
 try{
  await page.keyboard.press('Enter');
  await request;
  await page.keyboard.press('Escape');
  await page.locator('dialog[open]').waitFor({state:'hidden'});
  await page.locator('#workspace-health').tap();
  const hp=page.locator('#play-summon-hp');
  await hp.fill('10');await hp.press('ArrowLeft');
  const reply=page.waitForEvent(fail?'requestfailed':'requestfinished',r=>r.url()===url);
  gate.resolve();
  await reply;
  await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))));
  assert.ok(await hp.isVisible());
  assert.deepEqual(await hp.evaluate(el=>[document.activeElement===el,el.value,el.selectionStart]),[true,'10',1]);
  assert.equal(await page.locator('#sync-status').getAttribute('data-state'),'problem');
  await page.keyboard.press('Backspace');
  assert.equal(await hp.inputValue(),'0');
  await page.keyboard.press('Escape');
 }finally{gate.resolve();}
}

const browser=await chromium.launch({...(process.env.SKAZ_QA_ENGINE?{executablePath:process.env.SKAZ_QA_ENGINE}:{channel:'msedge'}),args:mode?['--blink-settings=minimumFontSize=24']:[]});
try{
  for(const [width,height,theme] of [[320,568,'polar'],[390,844,'polar'],[820,1180,'atlas'],[1180,820,'coal']]){
  const fixture=createQuickAccessFixture({lastSlot:true});
  const page=await browser.newPage({viewport:{width,height},hasTouch:true});
  try{
   page.setDefaultTimeout(8000);
   await new Promise((ok,fail)=>{fixture.server.once('error',fail);fixture.server.listen(4337,'127.0.0.1',ok)});
   const ready=()=>page.locator('#sync-status[data-state=ready]').waitFor();
   await page.addInitScript(t=>localStorage.setItem('skaz-theme',t),theme);
   const first=page.locator('#quick-resource-list button[data-resource=slot1]').first();
   await page.goto(origin+'/#play');await ready();
   await page.locator('#play-battle-toggle').tap();
   const previous=width===320||width===820?await addTwinSummons(page):null;
   const fire=page.locator('.play-spell-action').filter({hasText:'Волшебная стрела'});
   await first.tap();await ready();
   const cast=fire.locator('.play-cast');
   const label=()=>cast.getAttribute('aria-label');
   assert.match(await label(),/2 круг/);
   const picker=fire.locator('select');
   const choose=async n=>{if(await picker.isVisible())await picker.selectOption(String(n));else await fire.getByRole('button',{name:new RegExp('^'+n+' круг · осталось')}).tap()};
   await choose(3);
   assert.match(await label(),/3 круг/);
   const other=await browser.newPage({viewport:{width,height},hasTouch:true});
   try{
    await other.goto(origin+'/#spells');
    const dots=other.locator('#magic-slot-balances button[data-resource=slot3]');
    const otherReady=()=>other.locator('#sync-status[data-state=ready]').waitFor();
    await otherReady();
    await dots.nth(1).tap();await otherReady();
    await cast.scrollIntoViewIfNeeded();
    const box=await cast.boundingBox();
    await page.mouse.move(box.x+box.width/2,box.y+box.height/2);
    await page.mouse.down();
    await dots.first().tap();await otherReady();
    const posts=[];
    page.on('response',res=>{if(res.request().method()==='POST')posts.push([res.url().split('/').pop(),res.status()]);});
    await page.mouse.up();
    await page.locator('#sync-status[data-state=problem]').waitFor();
    if(previous){
     await previous(1);
     assert.ok(!await cast.isVisible());
    }
    const conflict=await workspace();
    assert.deepEqual(conflict.state.slots,{1:0,2:3,3:0});
    const dialog=page.locator('dialog[open]');
    async function review(){
     await page.locator('#sync-status').click();
     await page.locator('#resource-review').click();
     await dialog.locator('.queue-balances').waitFor();
     assert.equal(await dialog.locator('.queue-balances strong').innerText(),'Ячейки 3-го круга');
     assert.deepEqual(await dialog.locator('.queue-balances dd').allTextContents(),['1','0']);
     assert.ok(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'dialog overflow '+width);
    }
    await review();
    await page.keyboard.press('Escape');
    await dialog.waitFor({state:'hidden'});
    await review();
    await page.locator('#resource-review-download').focus();
    await page.keyboard.press('Tab');
    const accept=page.locator('#resource-review-accept');
    assert.ok(await accept.evaluate(el=>document.activeElement===el));
    await page.setViewportSize({width:height,height:width});
    await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))));
    assert.deepEqual(await dialog.locator('.queue-balances dd').allTextContents(),['1','0']);
    assert.ok(await accept.evaluate(el=>{
     const view=el.closest('#dialog-content').getBoundingClientRect();
     const rect=el.getBoundingClientRect();
     return document.activeElement===el&&rect.top>=Math.max(0,view.top)-1&&rect.bottom<=Math.min(innerHeight,view.bottom)+1;
    }),'accept outside dialog after rotation '+width);
    if(previous){
     await interruptConfirmation(page,width===820);
     await review();
     await accept.click();
    }else await page.keyboard.press('Enter');
    await ready();
    assert.equal(await page.evaluate(()=>document.activeElement.id),'session-menu-trigger');
    assert.deepEqual(posts,[['change',409]]);
    if(previous){
     assert.equal(await page.locator('.play-hp-current').innerText(),'0');
     await previous(0);
     await previous(-1);
    }
    assert.equal((await workspace()).revision,conflict.revision);
    assert.match(await label(),/2 круг/);
    await cast.tap();await ready();
    assert.deepEqual((await workspace()).state.slots,{1:0,2:2,3:0});
    console.log(width,height,theme,'conflict, reopen, rotate, accept, recast OK');
   }finally{await other.close();}
  }finally{await page.close();await fixture.stop();}
  }
}finally{await browser.close()}
