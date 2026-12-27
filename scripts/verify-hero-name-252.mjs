import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';
import {frame} from './summon-viewport-252.mjs';

const [pkg,mode]=process.argv.slice(2);
if(!pkg||mode&&mode!=='--large-type')throw Error('Usage: node scripts/verify-hero-name-252.mjs PLAYWRIGHT_PACKAGE [--large-type]');
const {chromium}=createRequire(resolve(pkg))('playwright');
const fixture=createQuickAccessFixture({campaignPeople:true});
let browser;
try{
 await new Promise((ok,fail)=>fixture.server.once('error',fail).listen(4337,'127.0.0.1',ok));
 const engine=process.env.SKAZ_QA_ENGINE?{executablePath:process.env.SKAZ_QA_ENGINE}:{channel:'msedge'};
 browser=await chromium.launch({...engine,ignoreDefaultArgs:['--hide-scrollbars'],args:mode?['--blink-settings=minimumFontSize=24']:[]});
 for(const theme of ['polar','coal','atlas']){
  const page=await browser.newPage({viewport:{width:1320,height:900},hasTouch:true});
  page.setDefaultTimeout(5000);
  await page.addInitScript(value=>localStorage.setItem('skaz-theme',value),theme);
  await page.goto('http://127.0.0.1:4337/#library');
  await page.locator('#sync-status[data-state=ready]').waitFor();
  await page.evaluate(()=>document.fonts.ready);
  const title=page.locator('#workspace-hero-link strong');
  const current=page.locator('nav:visible [aria-current=page][data-page=library]');
  await current.focus();
  for(const [width,height] of [[1320,900],[1000,600],[1024,600],[820,1180],[1180,820],[1512,982]]){
   await page.setViewportSize({width,height});await frame(page);await frame(page);
   const detail=[theme,mode||'normal',width,height].join(' ');
   assert.ok(await current.evaluate(el=>{
    const r=el.getBoundingClientRect();
    return el===document.activeElement&&el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
   }),detail+' navigation');
   assert.equal(await title.innerText(),'Мирен Таль');
   assert.ok(await title.evaluate(el=>el.clientWidth>=el.scrollWidth-1),detail+' clipped name');
   if(width>=1180||(!mode&&width>=1000))assert.ok(await page.locator('.play-hero-initial').isVisible(),detail+' initial');
  }
  await page.setViewportSize({width:1000,height:600});await frame(page);
  const geometry=()=>page.locator('#workspace-health').boundingBox();
  const before=await geometry();
  assert.ok(before&&before.width>=44&&before.height>=44,'HP button must be visible and tappable');
  await title.tap();await page.locator('body[data-page=hero]').waitFor();await frame(page);
  assert.deepEqual(await geometry(),before,'HP shifted after opening character');
  await page.close();
  console.log(theme,mode||'normal','hero name, navigation and health OK');
 }
}finally{
 await browser?.close();
 if(fixture.server.listening)await fixture.stop();
}
