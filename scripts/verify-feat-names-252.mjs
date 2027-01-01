import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createApp} from '../server/app.mjs';
import {reviewedFeatReferences} from '../server/catalog.mjs';
import {createFieldFixture} from './field-fixture.mjs';
import {frame} from './summon-viewport-252.mjs';

const {chromium}=createRequire(resolve(process.argv[2]))('playwright');
const large=process.argv.includes('--large-type');
const refs=reviewedFeatReferences();
assert.ok(refs.length>0);
const expected=new Set(refs.map(e=>e.id));
const store=createFieldFixture(),server=createApp(store);

async function visibleTitle(name,stage){
 const state=await name.evaluate(el=>{
  const r=el.getBoundingClientRect();
  const hit=(x,y)=>el.contains(document.elementFromPoint(x,y));
  // A fixed crest can obscure the start even if the centre is visible.
  return {
   focused:document.activeElement===el.closest('button'),
   first:hit(r.left+3,r.top+8),
   last:hit(r.left+3,r.bottom-8),
   unclipped:[el,el.nextElementSibling].every(t=>t.scrollWidth<=t.clientWidth+1)
  };
 });
 assert.ok(Object.values(state).every(Boolean),stage+' '+await name.innerText()+' '+JSON.stringify(state));
}

async function check(browser,width,height,theme,layout){
 const page=await browser.newPage({viewport:{width,height},hasTouch:true});
 const seen=new Set(),revision=store.read().revision,errors=[];
 page.on('pageerror',err=>errors.push(err.message));
 page.setDefaultTimeout(5000);
 try{
  await page.addInitScript(t=>localStorage.setItem('skaz-theme',t),theme);
  await page.goto('http://127.0.0.1:4337/#library');
  await page.locator('#sync-status[data-state=ready]').waitFor();
  if(layout==='list')await page.locator('[data-catalog-layout=list]').press('Enter');
  await page.locator('[data-catalog-kind=feat]').press('Enter');
  const cards=page.locator('[data-catalog-entry]');
  await cards.first().waitFor();
  const title=page.locator('dialog[open] #catalog-detail-title');
  while(seen.size<expected.size){
   for(const card of await cards.all()){
    for(let i=0;i<35&&!await card.evaluate(el=>document.activeElement===el);i++){
     await page.keyboard.press('Tab');
     await frame(page);
    }
    const name=card.locator('.entry-name strong');
    await visibleTitle(name,'Tab');
    const label=await name.innerText();
    await page.keyboard.press('Enter');
    await title.waitFor();
    assert.equal(await title.innerText(),label);
    assert.equal(await page.locator('.catalog-reader-edition').textContent(),'Черты · D&D 2014');
    const alias=await page.locator('dialog[open] .catalog-reader-alias').innerText();
    const matches=refs.filter(e=>e.name.ru===label&&e.name.en===alias);
    assert.equal(matches.length,1,label);
    const id=matches[0].id;
    assert.ok(!seen.has(id),id);
    seen.add(id);
    await page.keyboard.press('Escape');
    await title.waitFor({state:'hidden'});
    await frame(page);
    await visibleTitle(name,'Escape');
   }
   const next=page.locator('#catalog-next-bottom');
   if(await next.isDisabled())break;
   const previous=await cards.first().getAttribute('aria-label');
   await next.press('Enter');
   await page.waitForFunction(old=>{
    const first=document.querySelector('[data-catalog-entry]');
    return first&&first.getAttribute('aria-label')!==old;
   },previous);
  }
  assert.deepEqual(seen,expected);
  assert.equal(store.read().revision,revision);
  assert.deepEqual(errors,[]);
  console.log(width,height,theme,layout,seen.size,'feat names and focus OK');
 }finally{await page.close()}
}

let browser;
try{
 store.catalog.importEntries({schemaVersion:1,entries:refs},{apply:true,withBundledLinks:true});
 await new Promise((ok,fail)=>server.once('error',fail).listen(4337,'127.0.0.1',ok));
 browser=await chromium.launch({
  ...(process.env.SKAZ_QA_ENGINE?{executablePath:process.env.SKAZ_QA_ENGINE}:{channel:'msedge'}),
  ignoreDefaultArgs:['--hide-scrollbars'],
  args:large?['--blink-settings=minimumFontSize=24']:[]
 });
 for(const args of [[320,212,'atlas','cards'],[568,320,'coal','list'],[820,1180,'polar','cards'],[1180,820,'atlas','list']]){
  await check(browser,...args);
 }
}finally{
 await browser?.close();
 if(server.listening){server.closeAllConnections();await new Promise(ok=>server.close(ok))}
 store.close();
}
