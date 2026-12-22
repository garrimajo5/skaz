import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';

const [pkg,mode]=process.argv.slice(2);
if(!pkg||mode&&mode!=='--large-type')throw Error('Usage: node scripts/verify-recent-note-252.mjs PLAYWRIGHT_PACKAGE [--large-type]');
const {chromium}=createRequire(resolve(pkg))('playwright');
const origin='http://127.0.0.1:4337';
const fixture=createQuickAccessFixture({chargedItem:true});
const browser=await chromium.launch({channel:'msedge',args:mode?['--blink-settings=minimumFontSize=24']:[]});
try{
 await new Promise((ok,fail)=>{fixture.server.once('error',fail);fixture.server.listen(4337,'127.0.0.1',ok)});
 const failures=[];
 for(const [width,height,theme] of [[820,1180,'coal'],[1180,820,'atlas'],[390,844,'polar'],[320,568,'coal'],[568,320,'atlas'],[844,390,'polar']]){
  const page=await browser.newPage({hasTouch:true,viewport:{width,height}});
  page.setDefaultTimeout(5000);
  try{
   await page.addInitScript(value=>localStorage.setItem('skaz-theme',value),theme);
   await page.goto(origin+'/#play');
   const ready=()=>page.locator('#sync-status[data-status=ready]').waitFor();
   const frame=()=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
   await ready();
   const trigger=page.locator('#play-note');
   const draft=page.locator('#quick-note-body');
   for(const key of ['Escape','Enter']){
    await page.setViewportSize({width,height});
    await trigger.evaluate(el=>el.scrollIntoView({block:'center'}));
    await trigger.press('Enter');
    await draft.waitFor();
    const text='Дорога к башне '+width+' '+key;
    await page.keyboard.insertText(text);
    await page.setViewportSize({width:height,height:width});
    await frame();
    assert.equal(await draft.inputValue(),text);
    await page.keyboard.press(key);
    await draft.waitFor({state:'hidden'});
    await ready();
    if(key==='Enter')await page.locator('[data-play-recent]').getByText(text,{exact:true}).waitFor();
    await frame();
    await frame();
    if(key==='Enter')assert.equal(await page.locator('#toast.show').getAttribute('data-position'),'top');
    const result=await trigger.evaluate(el=>{
     const r=el.getBoundingClientRect();
     const hit=el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
     const toast=document.querySelector('#toast.show')?.getBoundingClientRect();
     const overlap=Boolean(toast&&toast.bottom>r.top&&toast.top<r.bottom&&toast.left<r.right&&toast.right>r.left);
     return {focus:document.activeElement.id,hit,overlap,top:r.top,bottom:r.bottom};
    });
    if(width===820&&key==='Enter'&&mode&&process.env.SKAZ_QA_SCREENSHOT)await page.screenshot({path:process.env.SKAZ_QA_SCREENSHOT});
    if(result.overlap||!result.hit||result.focus!=='play-note'||result.top<0||result.bottom>width)failures.push({width,key,...result});
   }
  }finally{await page.close()}
 }
 if(failures.length)console.log(failures);
 assert.equal(failures.length,0);
}finally{
 await browser.close();
 if(fixture.server.listening)await fixture.stop();
}
