import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';
import {frame} from './summon-viewport-252.mjs';

const [pkg,mode]=process.argv.slice(2);
if(!pkg||mode&&mode!=='--large-type')throw Error('Usage: node scripts/verify-dialog-history-252.mjs PLAYWRIGHT_PACKAGE [--large-type]');
const {chromium}=createRequire(resolve(pkg))('playwright');
const origin='http://127.0.0.1:4337';
const change=origin+'/api/resources/change';
const read=async()=>await (await fetch(origin+'/api/workspace')).json();
const browser=await chromium.launch({channel:'msedge',args:mode?['--blink-settings=minimumFontSize=24']:[]});

async function check(width,height,theme){
 const game=createQuickAccessFixture({campaignPeople:true,chargedItem:true});
 const page=await browser.newPage({viewport:{width,height},isMobile:true,hasTouch:true,deviceScaleFactor:2});
 try{
  await new Promise((ok,fail)=>game.server.once('error',fail).listen(4337,'127.0.0.1',ok));
  page.setDefaultTimeout(5000);
  await page.addInitScript(t=>localStorage.setItem('skaz-theme',t),theme);
  const session=await page.context().newCDPSession(page);
  const writes=[];
  page.on('request',req=>{if(req.method()==='POST')writes.push(req.url())});
  const ready=async()=>{
   await page.locator('#sync-status[data-state=ready]').waitFor();
   await frame(page);
  };
  const dialog=page.locator('#dialog[open]');
  const hp=page.locator('#hp-value');
  const apply=page.locator('#apply-hp');
  const startTouch=async button=>{
   await button.scrollIntoViewIfNeeded();
   await frame(page);
   const p=await button.evaluate(el=>{
    const r=el.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;
    return el.contains(document.elementFromPoint(x,y))?{x,y}:null;
   });
   assert.ok(p,'initial control is visible');
   await session.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[p]});
   return p;
  };
  const release=async()=>{
   await session.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
   await frame(page);
  };
  await page.goto(origin+'/#inventory');await ready();
  await page.goto(origin+'/#play');await ready();
  const before=await read();
  await page.locator('#workspace-health').tap();
  await hp.fill('6');
  await startTouch(apply);
  await page.goBack();await page.waitForURL('**/#inventory');await frame(page);
  assert.ok(await dialog.isVisible());
  await release();await ready();
  assert.deepEqual(writes,[],'release after Back applied damage');
  assert.equal((await read()).revision,before.revision);
  assert.equal(await hp.inputValue(),'6');
  const saved=page.waitForResponse(change);
  if(width===820)await hp.press('Enter');else await apply.tap();
  assert.ok((await saved).ok());await ready();
  assert.deepEqual(writes,[change]);
  const after=await read();
  assert.equal(after.state.hp,before.state.hp-6);
  assert.equal(after.revision,before.revision+1);
  console.log(theme,width,'interrupted damage, then explicit confirmation OK');
  if(width===390&&!mode){
   await page.goForward();await page.waitForURL('**/#play');await ready();
   for(const action of ['Escape','Back']){
    await page.locator('#session-menu-trigger').tap();
    const p=await startTouch(page.locator('#session-settings'));
    if(action==='Escape')await page.keyboard.press('Escape');
    else {await page.goBack();await page.waitForURL('**/#inventory')}
    await frame(page);
    assert.ok(await page.evaluate(({x,y})=>document.elementFromPoint(x,y)?.closest('#workspace-health')!=null,p));
    await release();
    assert.equal(await dialog.count(),0,'release after '+action+' opened HP');
    await page.touchscreen.tap(p.x,p.y);
    await hp.waitFor();
    await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});
    assert.deepEqual(writes,[change]);
    console.log(action,'menu release and next HP tap OK');
   }
  }
 }finally{
  await page.close();
  if(game.server.listening)await game.stop();
 }
}

try{
 for(const [w,h,t] of [[390,844,'polar'],[820,1180,'coal'],[1180,820,'atlas']])await check(w,h,t);
}finally{await browser.close()}
