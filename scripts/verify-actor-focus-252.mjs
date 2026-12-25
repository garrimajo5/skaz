import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createFieldFixture} from './field-fixture.mjs';
import {createApp} from '../server/app.mjs';

const [pkg,mode,...extra]=process.argv.slice(2);
if(!pkg||extra.length||mode&&mode!=='--large-type')throw Error('Usage: node scripts/verify-actor-focus-252.mjs PLAYWRIGHT_PACKAGE [--large-type]');
const {chromium}=createRequire(resolve(pkg))('playwright');
const origin='http://127.0.0.1:4337';
const change=origin+'/api/resources/change';
const store=createFieldFixture({campaignPeople:true});
const server=createApp(store);
const browser=await chromium.launch({...(process.env.SKAZ_QA_ENGINE?{executablePath:process.env.SKAZ_QA_ENGINE}:{channel:'msedge'}),ignoreDefaultArgs:['--hide-scrollbars'],args:mode?['--blink-settings=minimumFontSize=24']:[]});
const frame=page=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
const ready=page=>page.locator('#sync-status[data-state=ready]').waitFor();
async function visible(control,step,focused=true){
 const actual=await control.evaluate(n=>{
  const r=n.getBoundingClientRect();
  const bar=document.querySelector('.bottomnav')?.getBoundingClientRect();
  const end=n.closest('dialog')||!bar?.height?visualViewport.height:bar.top;
  return {top:r.top,bottom:r.bottom,end,focus:n===document.activeElement,
   hit:n.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2))};
 });
 assert.ok(actual.top>=0&&actual.bottom<=actual.end+1&&actual.hit&&(!focused||actual.focus),step+JSON.stringify(actual));
}
async function checkHealthKeys(page,width,height){
 const step=width+'×'+height;
 const content=page.locator('#dialog-content');
 await page.setViewportSize({width,height});
 await page.locator('#workspace-health').press('Enter');
 await frame(page);
 assert.ok(await content.evaluate(el=>el.scrollWidth<=el.clientWidth+1),step+' horizontal scroll');
 const controls=page.locator('.hp-entry :is(button,input):visible');
 const count=await controls.count();
 for(let i=0;i<count;i++){
  const control=controls.nth(i);
  if(i===0)await control.focus();else await page.keyboard.press('Tab');
  await frame(page);
  await visible(control,step+' Tab '+i);
  if(await control.getAttribute('id')==='hp-value')await page.keyboard.press('5');
  else assert.ok(await control.evaluate(el=>el.scrollWidth<=el.clientWidth+1),step+' clipped text '+i);
 }
 assert.equal(await controls.last().getAttribute('id'),'apply-hp');
 for(let i=count-2;i>=0;i--){
  await page.keyboard.press('Shift+Tab');await frame(page);
  await visible(controls.nth(i),step+' Shift+Tab '+i);
 }
 await page.keyboard.press('Escape');
 await frame(page);
}
async function check(route,theme,size){
 const portrait={width:820,height:1180},short={width:700,height:212};
 const page=await browser.newPage({viewport:portrait,hasTouch:true});
 page.setDefaultTimeout(5000);
 const resize=async size=>{await page.setViewportSize(size);await frame(page)};
 const before=store.read();
 const hp=page.locator('#workspace-health'), field=page.locator('#hp-value');
 try{
  await page.addInitScript(value=>localStorage.setItem('skaz-theme',value),theme);
  await page.goto(origin+'/#'+route);await ready(page);
  assert.equal(await page.locator('body').getAttribute('data-page'),route);
  if(['map','journal'].includes(route))assert.equal(await page.locator('#quick-state').isVisible(),false);
  await checkHealthKeys(page,...size);
  await resize(portrait);
  await hp.tap();await field.fill('7');await frame(page);
  assert.match(await page.locator('#hp-preview').innerText(),/40 → 33/);
  for(const size of [{width:1180,height:820},{width:390,height:288}]){
   await resize(size);
   await visible(field,route+' field '+size.width);
   await visible(page.locator('.dialog-close'),route+' close',false);
  }
  // Simulate reduced visible space, not a physical keyboard.
  await page.evaluate(()=>{
   Object.defineProperty(visualViewport,'height',{configurable:true,value:175});
   visualViewport.dispatchEvent(new Event('resize'));
  });
  await frame(page);
  await visible(field,route+' keyboard');
  await visible(page.locator('.dialog-close'),route+' keyboard close',false);
  const apply=page.locator('#apply-hp');
  await apply.scrollIntoViewIfNeeded();await frame(page);
  await visible(apply,route+' keyboard apply',false);
  await page.evaluate(()=>{delete visualViewport.height;visualViewport.dispatchEvent(new Event('resize'))});
  await frame(page);
  await Promise.all([page.waitForResponse(change),route==='journal'?field.press('Enter'):apply.tap()]);await ready(page);await frame(page);
  assert.equal(store.read().state.hp,33);
  await visible(hp,route+' return');
  await resize(short);
  await visible(hp,route+' rotation');
  const undo=page.locator('#toast.show #undo');
  await visible(undo,route+' undo',false);
  await Promise.all([page.waitForResponse(change),undo.tap()]);await ready(page);await frame(page);
  await visible(hp,route+' undo return');
  const after=store.read();
  assert.equal(after.state.hp,40);
  assert.equal(after.revision,before.revision+2);
  assert.deepEqual(after.context,before.context);
  for(const id of ['workspace-hero-link','workspace-wallet']){
   const target=page.locator('#'+id);
   await resize(portrait);
   await target.focus();await frame(page);
   await visible(target,route+' '+id+' portrait');
   await resize(short);
   await visible(target,route+' '+id+' landscape');
  }
  await page.keyboard.press('Shift+Tab');await frame(page);
  await visible(hp,route+' reverse Tab to HP');
  await page.keyboard.press('Shift+Tab');await frame(page);
  await visible(page.locator('#workspace-hero-link'),route+' reverse Tab to name');
  await page.keyboard.press('Tab');await frame(page);
  await visible(hp,route+' Tab to HP');
  await page.keyboard.press('Tab');await frame(page);
  await visible(page.locator('#workspace-wallet'),route+' Tab to wallet');
  await page.keyboard.press('Shift+Tab');await frame(page);
  await hp.press('Enter');await field.fill('9');await frame(page);
  await page.locator('.dialog-close').tap();await frame(page);
  await visible(hp,route+' cancel return');
  assert.equal(await page.locator('dialog[open]').count(),0);
  assert.equal(store.read().revision,after.revision);
  assert.equal(store.read().state.hp,40);
  console.log(route,theme,'40 → 33 → 40, actor strip and cancel OK');
 }finally{await page.close()}
}
try{
 await new Promise((ok,fail)=>{server.once('error',fail);server.listen(4337,'127.0.0.1',ok)});
 const routes=['map','journal','play','hero','spells','inventory','campaign','quests','library'];
 const sizes=[[320,568],[375,740],[390,844],[568,320],[700,212],[820,1180],[1180,820],[1512,982],[360,800]];
 for(const [i,route] of routes.entries())await check(route,['polar','atlas','coal'][i%3],sizes[i]);
}finally{
 await browser.close();
 if(server.listening){server.closeAllConnections();await new Promise(ok=>server.close(ok))}
 store.close();
}
