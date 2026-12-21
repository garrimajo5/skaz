import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {join} from 'node:path';
import {mkdirSync} from 'node:fs';
import {createFieldFixture} from './field-fixture.mjs';
import {createApp} from '../server/app.mjs';

const [pkg,out,mode]=process.argv.slice(2);
const large=mode==='--large',touch=mode==='--touch';
if(!pkg||!out)throw Error('Usage: node scripts/verify-card-return-252.mjs PLAYWRIGHT_PACKAGE REPORT_DIR [--large|--touch]');
const {chromium}=createRequire(pkg)('playwright');
const origin='http://127.0.0.1:4337';
const frame=page=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
mkdirSync(out,{recursive:true});
async function check(browser,width,height,theme,view,kind,index){
 const store=createFieldFixture(),server=createApp(store),before=store.read();
 let page;
 try{
  await new Promise((ok,fail)=>{server.once('error',fail);server.listen(4337,'127.0.0.1',ok)});
  page=await browser.newPage({viewport:{width,height},hasTouch:true});
  page.setDefaultTimeout(5000);
  await page.addInitScript(t=>localStorage.setItem('skaz-theme',t),theme);
  await page.goto(origin+'/#library');
  if(view==='list')await page.locator('[data-catalog-layout="list"]').press('Enter');
  await page.locator('[data-catalog-kind="'+kind+'"]').press('Enter');
  const tile=page.locator('#catalog-results [data-catalog-entry]').nth(index);
  await tile.waitFor();
  await page.waitForFunction(()=>document.querySelector('#catalog-results').getAttribute('aria-busy')==='false');
  if(!touch)await tile.focus();
  await tile.evaluate(el=>(el.querySelector('strong')||el).scrollIntoView({block:'center'}));
  await frame(page);
  const label=await tile.getAttribute('aria-label');
  const read=()=>tile.evaluate(el=>{
   const box=el.getBoundingClientRect(),dock=document.querySelector('.bottomnav')?.getBoundingClientRect();
   const bottom=dock?.height?Math.min(innerHeight,dock.top):innerHeight;
   const name=el.querySelector('strong')||el,r=name.getBoundingClientRect();
   return {active:document.activeElement===el,scroll:scrollY,y:Math.round(box.y),end:Math.round(box.bottom),bottom,
    title:Math.round(r.y),visible:r.top>=0&&r.bottom<=bottom&&el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))};
  });
  const a=await read();
  assert.ok((touch||a.active)&&a.visible,JSON.stringify({width,view,kind,a}));
  if(touch)await tile.locator('strong').first().tap();
  else await page.keyboard.press('Enter');
  const title=page.locator('dialog[open] #catalog-detail-title');
  await title.waitFor();
  const text=await title.innerText();
  let scrolled=0;
  if(touch){
   scrolled=await page.locator('#dialog-content').evaluate(el=>{
    const start=el.scrollTop;
    el.scrollTop=el.scrollHeight;
    return el.scrollTop-start;
   });
   if(scrolled>0)scrolledReaders++;
  }
  await page.setViewportSize({width:height,height:width});
  await frame(page);
  assert.equal(await title.innerText(),text);
  if(!touch&&kind==='spell')await page.keyboard.press('Escape');
  else await page.locator('dialog[open] .dialog-close').tap();
  await title.waitFor({state:'hidden'});
  await frame(page);
  const b=await read();
  console.log(JSON.stringify({width,height,theme,view,kind,index,label,text,scrolled,a,b}));
  await page.screenshot({path:join(out,width+'-'+kind+'-'+view+'.png')});
  assert.equal(label,'Открыть: '+text);
  assert.equal(await tile.getAttribute('aria-label'),label);
  assert.ok(b.active&&b.visible,JSON.stringify({width,view,kind,b}));
  await page.keyboard.press('Enter');
  await title.waitFor();
  assert.equal(await title.innerText(),text);
  await page.keyboard.press('Escape');
  await title.waitFor({state:'hidden'});
  await frame(page);
  const same=await read();
  assert.ok(same.active&&same.visible);
  assert.ok(Math.abs(b.scroll-same.scroll)<=1,'a visible title must not move');
  assert.equal(store.read().revision,before.revision);
  assert.deepEqual(store.read().context,before.context);
 }finally{
  await page?.close();
  if(server.listening){server.closeAllConnections();await new Promise(ok=>server.close(ok))}
  store.close();
 }
}
let scrolledReaders=0;
const browser=await chromium.launch({channel:'msedge',ignoreDefaultArgs:large?['--hide-scrollbars']:undefined,
 args:large?['--blink-settings=minimumFontSize=24']:[]});
try{
 for(const profile of [[820,1180,'atlas'],[1180,820,'coal'],[390,844,'polar'],[844,390,'polar']]){
  for(const view of ['cards','list'])await check(browser,...profile,view,'spell',9);
  for(const kind of ['item','monster'])await check(browser,...profile,'cards',kind,7);
 }
 if(touch)assert.ok(scrolledReaders>0,'expected a scrollable description');
}finally{await browser.close()}
