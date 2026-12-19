import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve,join} from 'node:path';
import {mkdirSync} from 'node:fs';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';

const [pkg,dir,mode]=process.argv.slice(2);
if(!pkg||!dir||mode&&mode!=='--large-type')throw new Error('Usage: node scripts/verify-play-rail-focus-252.mjs PLAYWRIGHT_PACKAGE REPORT_DIR [--large-type]');
const {chromium}=createRequire(resolve(pkg))('playwright');
const origin='http://127.0.0.1:4337';
const fixture=createQuickAccessFixture({chargedItem:true});
const frame=page=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));

const browser=await chromium.launch({channel:'msedge',args:mode?['--blink-settings=minimumFontSize=24']:[]});
try{
 await new Promise((ok,fail)=>{fixture.server.once('error',fail);fixture.server.listen(4337,'127.0.0.1',ok)});
 mkdirSync(dir,{recursive:true});
 const page=await browser.newPage({hasTouch:true,viewport:{width:390,height:844}});
 page.setDefaultTimeout(5000);
 await page.goto(origin+'/#play');
 await page.locator('#sync-status[data-state=ready]').waitFor();
 const ready=page.locator('#quick-resource-list');
 await ready.waitFor();
 await page.locator('#play-battle-toggle').tap();await frame(page);
 for(const [sel,width,height] of [
  ['#quick-filter-exhausted',999,600],
  ['#quick-filter-exhausted',1000,600],
  ['#rest',999,600],
  ['#rest',320,212],
  ['#quick-tools-toggle',820,1180],
  ['#play-turn-reaction',390,844],
  ['#play-turn-attack',320,212],
  ['#rest',1000,600],
  ['#play-turn-action',999,599],
  ['#quick-resource-list button[data-resource=slot3][data-delta="-1"]',320,568],
  ['#quick-resource-list button[data-resource=slot3][data-delta="-1"]',700,212],
 ]){
  await page.setViewportSize({width:1512,height:982});await frame(page);
  const source=page.locator(sel).first();await source.focus();await source.evaluate(el=>el.scrollIntoView({block:'center'}));
  await frame(page);
  assert.ok(await source.evaluate(el=>document.activeElement===el),'focus '+sel);
  await page.setViewportSize({width,height});await frame(page);
  const info=await page.evaluate(()=>{
   const el=document.activeElement,box=el.getBoundingClientRect();
   const pos=document.elementFromPoint(box.left+box.width/2,box.top+box.height/2);
   return {target:el.id||el.dataset.resource,x:Math.round(box.x),y:Math.round(box.y),hit:el.contains(pos)};
  });
  console.log(sel,width,height,info);
  assert.ok(info.hit,sel+' covered');
  assert.ok(await source.evaluate(el=>el===document.activeElement||(!el.getClientRects().length&&document.activeElement.id==='quick-resource-list')),sel);
  if((sel==='#rest'||sel.includes('slot3'))&&width===320)await page.screenshot({path:join(dir,sel.slice(1,10)+'-'+width+'-'+height+'.png')});
 }
 await page.setViewportSize({width:390,height:844});await frame(page);
 const rest=page.locator('#rest');
 await rest.focus();await rest.evaluate(el=>el.scrollIntoView({block:'center'}));await frame(page);
 await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));await frame(page);
 const away=()=>rest.evaluate(el=>[document.activeElement===el,el.getBoundingClientRect().bottom<0]);
 assert.deepEqual(await away(),[true,true]);
 await page.setViewportSize({width:320,height:568});await frame(page);
 assert.deepEqual(await away(),[true,true]);
 await page.setViewportSize({width:1000,height:600});await frame(page);
 const filter=page.locator('#quick-filter-exhausted');
 await filter.focus();await filter.evaluate(el=>el.scrollIntoView({block:'center'}));await frame(page);
 await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));await frame(page);
 assert.ok(await filter.evaluate(el=>el===document.activeElement&&el.getBoundingClientRect().bottom<0));
 await page.setViewportSize({width:999,height:600});await frame(page);
 assert.ok(await ready.evaluate(el=>document.activeElement!==el&&el.getBoundingClientRect().bottom<0));
}finally{
 await browser.close();
 if(fixture.server.listening)await fixture.stop();
}
