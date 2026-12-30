import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdirSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';

const [pkg,out,mode]=process.argv.slice(2);
if(!pkg||!out||(mode&&mode!=='--large-type'))throw Error('Usage: node scripts/verify-quick-price-252.mjs PLAYWRIGHT_PACKAGE REPORT_DIR [--large-type]');
mkdirSync(out,{recursive:true});
const {chromium}=createRequire(resolve(pkg))('playwright');
const fixture=createQuickAccessFixture({chargedItem:true});
const browser=await chromium.launch({
 ...(process.env.SKAZ_QA_ENGINE?{executablePath:process.env.SKAZ_QA_ENGINE}:{channel:'msedge'}),
 ignoreDefaultArgs:['--hide-scrollbars'],args:mode?['--blink-settings=minimumFontSize=24']:[]
});
const frame=page=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
const rows='.play-spell-action, .play-item';

async function measure(page){
 return page.evaluate(selector=>{
  const el=document.activeElement,row=el.closest(selector);
  if(!row)return null;
  const r=el.getBoundingClientRect(),a=row.getBoundingClientRect();
  const dock=document.querySelector('.bottomnav').getBoundingClientRect();
  const end=dock.height?dock.top:innerHeight;
  const hit=el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
  return {hit,focused:el.matches(':focus-visible'),visible:r.top>=0&&r.bottom<=end+1,
   complete:a.height+8>end||a.top>=-1&&a.bottom<=end+1,
   spell:el.dataset.playRead==='spell'?el.dataset.id:null,item:el.dataset.playRead==='item',label:el.className};
 },rows);
}

async function traverse(page,key,width){
 let count=0,items=0;
 for(;count<90;count++){
  await page.keyboard.press(key);await frame(page);
  const state=await measure(page);
  if(!state)break;
  if(state.item)items++;
  if(key==='Tab'&&((!mode&&width===320&&state.spell?.endsWith(':detect-magic'))||
    (mode&&width===568&&state.spell?.endsWith(':magic-missile')))){
   await page.screenshot({path:join(out,'price-'+width+'.png')});
  }
  assert.ok(state.hit&&state.focused&&state.visible&&state.complete,JSON.stringify({key,width,count,state}));
 }
 assert.ok(count>=20&&count<90&&items===2,JSON.stringify({key,width,count,items}));
 return count;
}

// Place a visible title just above the dock, with its price still below.
// A touch must open the description before any automatic scroll.
async function touchTitle(page){
 const title=page.locator('[data-play-read="spell"][data-id$=":detect-magic"]');
 const point=await title.evaluate(el=>{
  const end=document.querySelector('.bottomnav').getBoundingClientRect().top;
  window.scrollBy({top:Math.ceil(el.getBoundingClientRect().bottom-end+6),behavior:'instant'});
  const r=el.getBoundingClientRect();
  const price=el.closest('.play-spell-action').querySelector('.play-action-command').getBoundingClientRect();
  return {x:r.x+r.width/2,y:r.y+r.height/2,covered:price.bottom>end,scroll:scrollY};
 });
 assert.ok(point.covered);
 await page.evaluate(()=>{
  document.addEventListener('click',event=>{
   document.body.dataset.qaTouch=JSON.stringify([event.target.closest('[data-play-read]')?.dataset.id,scrollY]);
  },{once:true,capture:true});
 });
 await page.touchscreen.tap(point.x,point.y);
 await page.locator('#dialog[open]').waitFor();
 const click=await page.evaluate(()=>JSON.parse(document.body.dataset.qaTouch));
 assert.deepEqual(click,['srd51:2014:spell:detect-magic',point.scroll]);
}

try{
 await new Promise((ok,fail)=>{fixture.server.once('error',fail);fixture.server.listen(4337,'127.0.0.1',ok)});
 for(const [theme,width,height] of [
  ['polar',320,568],['polar',568,320],['coal',390,844],['coal',844,390],
  ['atlas',744,1133],['atlas',1133,744],['polar',820,1180],['coal',1180,820],['atlas',1512,982]
 ]){
  const page=await browser.newPage({hasTouch:true,viewport:{width,height}});
  page.setDefaultTimeout(5000);
  await page.addInitScript(value=>localStorage.setItem('skaz-theme',value),theme);
  await page.goto('http://127.0.0.1:4337/#play');
  await page.locator('[data-play-spell-scope=all]').tap();
  await page.locator('.play-consumables .play-action-command').first().waitFor();
  await page.locator('.play-spell-row').first().focus();await frame(page);
  const forward=await traverse(page,'Tab',width);
  const backward=await traverse(page,'Shift+Tab',width);
  assert.equal(backward,forward+1);
  if(width===320)await touchTitle(page);
  console.log(theme,width,forward,backward);
  await page.close();
 }
}finally{
 await browser.close();
 if(fixture.server.listening)await fixture.stop();
}
