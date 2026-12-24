import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';

const [pkg,mode,...extra]=process.argv.slice(2);
if(!pkg||extra.length||mode&&mode!=='--large-type')throw Error('Usage: node scripts/verify-quick-row-focus-252.mjs PLAYWRIGHT_PACKAGE [--large-type]');
const {chromium}=createRequire(resolve(pkg))('playwright');
const origin='http://127.0.0.1:4337';
const frame=page=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
const fixture=createQuickAccessFixture({chargedItem:true,extraSpells:['light','fly','resistance','fire-bolt','ray-of-frost','mage-hand']});
const browser=await chromium.launch({channel:'msedge',args:mode?['--blink-settings=minimumFontSize=24']:[]});

async function visible(control){
 const geometry=await control.evaluate(b=>{
  const r=b.getBoundingClientRect();
  const nav=document.querySelector('.bottomnav').getBoundingClientRect();
  const bottom=nav.height?nav.top:innerHeight;
  const title=b.querySelector('strong')?.getBoundingClientRect();
  const group=b.closest('.play-spell-action, .play-item').getBoundingClientRect();
  const anchor=r.height+8>bottom&&title?title:r;
  const fullRow=group.height+8>bottom||group.top>=0&&group.bottom<=bottom+1;
  const hit=document.elementFromPoint(anchor.x+anchor.width/2,anchor.y+anchor.height/2);
  return {focus:b===document.activeElement,hit:b.contains(hit),fullRow,top:anchor.top,end:anchor.bottom,bottom};
 });
 assert.ok(geometry.focus&&geometry.hit&&geometry.fullRow&&geometry.top>=0&&geometry.end<=geometry.bottom+1,JSON.stringify(geometry));
}
async function check(width,height,theme){
 const page=await browser.newPage({viewport:{width:height,height:width},hasTouch:true});
 page.setDefaultTimeout(5000);
 try{
  await page.addInitScript(t=>localStorage.setItem('skaz-theme',t),theme);
  await page.goto(origin+'/#play');
  await page.locator('#sync-status[data-state=ready]').waitFor();
  assert.equal(await page.locator('body').getAttribute('data-theme'),theme);
  const rotate=async(w,h)=>{await page.setViewportSize({width:w,height:h});await frame(page);await frame(page)};
  const acid=page.locator('[data-play-read][data-id$=":acid-splash"]');
  const cure=page.locator('[data-play-read][data-id$=":cure-wounds"]');
  const cast=page.locator('[data-play-cast$=":magic-missile"]');
  const item=page.locator('[data-play-read="item"]').first();
  // Escape should restore the complete name even when the centre was already visible.
  await acid.press('Enter');
  await page.locator('#dialog[open]').waitFor();
  await rotate(width,height);
  await page.keyboard.press('Escape');
  await frame(page);
  await visible(acid);
  for(const control of [item,cure,cast]){
   await rotate(height,width);
   await control.evaluate(b=>{
    b.scrollIntoView({block:'center',behavior:'instant'});
    b.focus({preventScroll:true});
   });
   await frame(page);
   await visible(control);
   await rotate(width,height);
   await visible(control);
  }
  // Use the last spell so that scrolling to the top also hides it on tablets.
  const away=page.locator('[data-play-cast]').last();
  await away.focus();await frame(page);
  await visible(away);
  await page.mouse.move(width/2,height/2);
  await page.mouse.wheel(0,-10000);
  await page.waitForFunction(()=>scrollY===0);
  await frame(page);
  assert.ok(await away.evaluate(el=>el===document.activeElement&&el.getBoundingClientRect().top>innerHeight));
  await rotate(height,width);
  assert.equal(await page.evaluate(()=>scrollY),0,'rotation interrupted reading');
  assert.ok(await away.evaluate(el=>el===document.activeElement));
  console.log(width,height,theme,'OK');
 }finally{await page.close()}
}
try{
 await new Promise((ok,fail)=>fixture.server.once('error',fail).listen(4337,'127.0.0.1',ok));
 const read=async()=> (await fetch(origin+'/api/workspace')).json();
 const before=await read();
 for(const [w,h] of [[740,320],[568,250],[568,320],[320,568],[820,1180],[1180,820]]){
  for(const theme of ['polar','coal','atlas'])await check(w,h,theme);
 }
 const after=await read();
 assert.equal(after.revision,before.revision);
 assert.deepEqual(after.context,before.context);
}finally{
 await browser.close();
 if(fixture.server.listening)await fixture.stop();
}
