import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve,join} from 'node:path';
import {mkdirSync} from 'node:fs';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';

const [pkg,dir,mode='']=process.argv.slice(2);
if(!pkg||!dir||mode&&mode!=='--large-type')throw new Error('Usage: node scripts/verify-charge-return-252.mjs PLAYWRIGHT_PACKAGE REPORT_DIR [--large-type]');
const {chromium}=createRequire(resolve(pkg))('playwright');
const origin='http://127.0.0.1:4337';
const fixture=createQuickAccessFixture({chargedItem:true});
const frame=page=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
const browser=await chromium.launch({channel:'msedge',ignoreDefaultArgs:['--hide-scrollbars'],args:mode?['--blink-settings=minimumFontSize=24']:[]});
try{
 await new Promise((ok,fail)=>{fixture.server.once('error',fail);fixture.server.listen(4337,'127.0.0.1',ok)});
 mkdirSync(dir,{recursive:true});
 const page=await browser.newPage({hasTouch:true,viewport:{width:390,height:844}});
 page.setDefaultTimeout(5000);
 await page.goto(origin+'/#play');
 await page.locator('#sync-status[data-state=ready]').waitFor();


 const action=page.locator('[data-play-charges]').first();
 const edit=page.locator('#inventory-page [data-inventory-charges]').first();
 const amount=page.locator('#charges-amount');
 const submit=page.locator('#charges-form [type=submit]');
 const focused=locator=>locator.evaluate(el=>el===document.activeElement);
 const balance=async()=> (await (await fetch(origin+'/api/inventory')).json()).entries
  .find(item=>item.catalogId==='srd51:2014:item:wand-of-secrets').chargeCounts?.[0]??null;
 const goPlay=async()=>{
  await page.locator('nav:visible [data-page=play]:visible').first().click();
  await action.waitFor();
  await frame(page);
 };
 const check=async label=>{
  await edit.waitFor();
  await frame(page);
  assert.ok(await focused(edit),'focus '+label);
  assert.ok(await edit.evaluate(b=>{
   const r=b.getBoundingClientRect();
   return [r.top+2,r.bottom-2].every(y=>b.contains(document.elementFromPoint(r.left+r.width/2,y)));
  }),'overlap '+label);
 };
 for(const [w,h] of [[390,844],[820,1180],[1180,820],[844,390],[320,240]]){
  await action.click();await amount.fill('2');
  await page.setViewportSize({width:w,height:h});await frame(page);
  assert.equal(await amount.inputValue(),'2');
  assert.ok(await focused(amount));
  await edit.waitFor();
  await page.keyboard.press('Escape');await check(w);
  assert.equal(await balance(),null);
  await page.screenshot({path:join(dir,'return-'+w+'.png')});
  await goPlay();
 }
 await page.setViewportSize({width:390,height:844});
 for(const move of [false,true]){
  let release;
  const held=new Promise(r=>release=r);
  await page.route('**/api/inventory',async route=>{
   const response=await route.fetch();
   await held;
   await route.fulfill({response});
  },{times:1});
  const request=page.waitForRequest(origin+'/api/inventory');
  await action.click();await request;await amount.waitFor();
  await page.keyboard.press('Escape');await frame(page);
  assert.ok(await focused(page.locator('#inventory-page')));
  if(move)await page.keyboard.press('Tab');
  const before=await page.evaluateHandle(()=>document.activeElement);
  release();await edit.waitFor();await frame(page);
  if(move)assert.ok(await before.evaluate(el=>el===document.activeElement&&el.id!=='inventory-page'));
  else await check('slow');
  await before.dispose();
  await goPlay();
 }
 // Keep an explicit filter even if it hides this wand.
 await page.locator('.bottomnav [data-page=inventory]').click();
 const search=page.locator('#inventory-query');
 await search.fill('зелье');await search.press('Enter');
 await edit.waitFor({state:'hidden'});await goPlay();
 await action.click();await amount.waitFor();await search.waitFor({state:'attached'});
 await page.keyboard.press('Escape');await frame(page);
 assert.ok(await focused(page.locator('#inventory-reset')));
 assert.equal(await search.inputValue(),'зелье');
 await page.locator('#inventory-reset').click();await edit.waitFor();await goPlay();
 // Read-only, synthetic second page. Never send the padded entries to the server.
 await page.route('**/api/inventory',async route=>{
  const response=await route.fetch(),json=await response.json();
  const potion=json.entries.find(item=>item.catalogId.endsWith(':potion-of-healing'));
  for(let i=0;i<10;i++){
   const item=JSON.parse(JSON.stringify(potion));
   item.catalogId=item.entry.id='qa:potion:'+i;
   item.entry.name.ru='Алая склянка '+i;
   json.entries.push(item);
  }
  await route.fulfill({response,json});
 },{times:1});
 await action.click();await amount.waitFor();
 await page.locator('#inventory-next').waitFor({state:'visible'});
 assert.equal(await edit.count(),0);
 await page.keyboard.press('Escape');await check('second page');
 assert.ok(await page.locator('#inventory-prev').isEnabled());
 await goPlay();
 for(const [operation,value,next] of [['set',2,2],['spend',1,1]]){
  await action.click();await page.locator('#charges-operation').selectOption(operation);
  await amount.fill(String(value));
  const ack=page.waitForResponse(origin+(operation==='set'?'/api/inventory/charges':'/api/resources/change'));
  await submit.tap();assert.ok((await ack).ok());
  await page.locator('#sync-status[data-state=ready]').waitFor();
  await check(operation);assert.equal(await balance(),next);
  if(operation==='set')await goPlay();
 }
 await page.reload();await edit.waitFor();
 assert.equal(await balance(),1);
 console.log('5 rotations, 2 delayed responses, set → spend → reload',mode);
}finally{
 await browser.close();
 if(fixture.server.listening)await fixture.stop();
}
