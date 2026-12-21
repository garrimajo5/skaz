import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {join} from 'node:path';
import {mkdirSync} from 'node:fs';
import {createFieldFixture} from './field-fixture.mjs';
import {createApp} from '../server/app.mjs';

const [pkg,out,mode]=process.argv.slice(2);
const rotate=mode==='--rotate';
if(!pkg||!out)throw Error('Usage: node scripts/verify-book-retry-focus-252.mjs PLAYWRIGHT_PACKAGE REPORT_DIR [--rotate]');
const {chromium}=createRequire(pkg)('playwright');
const origin='http://127.0.0.1:4337';
const frame=page=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
mkdirSync(out,{recursive:true});
async function check(browser,width,height,theme,leave=false){
 const store=createFieldFixture(),server=createApp(store),before=store.read();
 let page,release;
 try{
  await new Promise((ok,fail)=>{server.once('error',fail);server.listen(4337,'127.0.0.1',ok)});
  page=await browser.newPage({viewport:{width,height},hasTouch:!rotate,forcedColors:rotate?'active':'none'});
  page.setDefaultTimeout(5000);
  await page.addInitScript(t=>localStorage.setItem('skaz-theme',t),theme);
  await page.goto(origin+'/#library');
  const tile=page.locator('#catalog-results .catalog-tile-open').first();
  await tile.press('Enter');
  await page.locator('#catalog-detail-title').waitFor();
  await page.keyboard.press('Escape');
  // Exercise the standalone read when the optional projected book is absent.
  await page.route(origin+'/api/workspace',async route=>{
   const response=await route.fetch();
   const payload=await response.json();
   delete payload.spellbook;
   await route.fulfill({response,json:payload});
  });
  let calls=0;
  const gate=new Promise(resolve=>{release=resolve});
  await page.route(origin+'/api/spellbook',async route=>{
   calls++;
   if(calls===2)await gate;
   if(calls===1||calls===2&&!leave)await route.fulfill({status:503,json:{error:'QA'}});
   else await route.continue();
  });
  await page.reload();
  const retry=page.locator('#catalog-retry');
  await retry.waitFor();
  const capture=async name=>{
   await frame(page);
   console.log(width,name,calls,await page.evaluate(()=>{
    const a=document.activeElement,r=a.getBoundingClientRect();
    return [a.id||a.className,a.tagName,scrollY,r.y,r.bottom,document.querySelector('#catalog-retry')?.getAttribute('aria-disabled')];
   }));
   if((theme==='polar'||rotate)&&!leave)await page.screenshot({path:join(out,width+'-'+name+'.png')});
  };
  await retry.evaluate(el=>el.scrollIntoView({block:'center'}));
  const focused=async locator=>assert.ok(await locator.evaluate(el=>{
   const r=el.getBoundingClientRect();
   const dock=document.querySelector('.bottomnav')?.getBoundingClientRect();
   const bottom=dock?.height?Math.min(innerHeight,dock.top):innerHeight;
   return r.top>=0&&r.bottom<=bottom&&document.activeElement===el&&el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
  }), 'focus must be visible on '+locator);
  await retry.focus();await capture('before');
  await page.keyboard.press('Enter');
  await page.waitForFunction(()=>document.querySelector('#catalog-results').getAttribute('aria-busy')==='true');
  await capture('loading');
  await focused(retry);
  assert.equal(await retry.getAttribute('aria-disabled'),'true');
  await page.keyboard.press('Enter');
  const search=page.locator('#catalog-search input[name=q]');
  if(leave){await search.scrollIntoViewIfNeeded();await search.focus();}
  if(rotate){
   await page.setViewportSize({width:height,height:width});
   await capture('turned');
   await focused(leave?search:retry);
  }
  release();
  await page.waitForFunction(()=>document.querySelector('#catalog-results').getAttribute('aria-busy')==='false');
  assert.equal(calls,2);
  if(leave){
   await page.locator('[data-catalog-book]').first().waitFor();
   await capture('search');
   await focused(search);
  }else{
   await capture('error');
   assert.notEqual(await retry.getAttribute('aria-disabled'),'true');
   await focused(retry);
   await page.keyboard.press('Enter');
   await page.locator('[data-catalog-book]').first().waitFor();
   await capture('ready');
   assert.equal(calls,3);
   const heading=page.locator('#catalog-book-heading');
   await focused(heading);
   assert.equal(await heading.evaluate(el=>getComputedStyle(el).outlineWidth),'2px');
  }
  assert.equal(store.read().revision,before.revision);
  assert.deepEqual(store.read().context,before.context);
 }finally{
  release?.();await page?.close();
  if(server.listening){server.closeAllConnections();await new Promise(ok=>server.close(ok))}
  store.close();
 }
}
const browser=await chromium.launch({channel:'msedge',ignoreDefaultArgs:rotate?['--hide-scrollbars']:undefined,
 args:rotate?['--blink-settings=minimumFontSize=24']:[]});
try{
 for(const profile of [[390,844,'polar'],[820,1180,'atlas'],[1180,820,'coal'],rotate?[844,390,'polar']:[1512,982,'polar']]){
  await check(browser,...profile);
  await check(browser,...profile,true);
 }
}finally{await browser.close()}
