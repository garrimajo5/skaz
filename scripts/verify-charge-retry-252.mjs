import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve,join} from 'node:path';
import {mkdirSync} from 'node:fs';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';

const [pkg,dir,mode='']=process.argv.slice(2);
if(!pkg||!dir||mode&&mode!=='--large-type')throw new Error('Usage: node scripts/verify-charge-retry-252.mjs PLAYWRIGHT_PACKAGE REPORT_DIR [--large-type]');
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

 const operation=page.locator('#charges-operation');
 const undo=page.locator('#toast.show #undo');
 await action.click();
 await operation.selectOption('set');
 await amount.fill('2');
 const setting=page.waitForResponse(origin+'/api/inventory/charges');
 await submit.tap();
 assert.ok((await setting).ok());
 await page.locator('#sync-status[data-state=ready]').waitFor();
 await check('set');
 await goPlay();
 const commands=[],receipts=[];
 const endpoint=origin+'/api/resources/change';
 await page.route('**/api/resources/change',async route=>{
  const body=route.request().postDataJSON();
  commands.push(body);
  const response=await route.fetch();
  receipts.push(response.status());
  if(commands.length===1)return route.fulfill({response,body:'{'});
  await route.fulfill({response});
 });
 await action.click();await operation.selectOption('spend');await amount.fill('1');
 const first=page.waitForResponse(endpoint);await submit.tap();await first;await frame(page);
 await page.locator('#sync-status[data-state=problem]').waitFor();
 assert.equal(await balance(),1);
 assert.ok(await focused(edit));
 assert.match(await page.locator('#session-menu-trigger').getAttribute('title'),/Ждём ответа · 1/);
 await page.setViewportSize({width:320,height:240});
 await frame(page);
 const trigger=page.locator('#session-menu-trigger');
 await trigger.tap();
 const state=page.locator('#session-menu-state');
 assert.match(await state.textContent(),/В очереди · 1/);
 await page.screenshot({path:join(dir,'before.png')});
 await page.locator('#resource-send').tap();
 await page.locator('#sync-status[data-state=ready]').waitFor();
 await frame(page);
 assert.equal(await balance(),1);
 assert.ok(await focused(trigger));
 assert.ok(await state.evaluate(el=>{
  const r=el.getBoundingClientRect();
  return el.contains(document.elementFromPoint(r.left+8,r.top+12));
 }),'confirmation hidden');
 await page.screenshot({path:join(dir,'after.png')});
 const restoring=page.waitForResponse(endpoint);
 await undo.tap();
 assert.ok((await restoring).ok());
 await page.locator('#sync-status[data-state=ready]').waitFor();
 assert.deepEqual(receipts,[200,200,200]);
 assert.deepEqual(commands[1],commands[0]);
 assert.ok(commands[0].mutationId);
 assert.equal(commands[2].targetMutationId,commands[0].mutationId);
 assert.deepEqual(commands.map(c=>c.delta),[-1,-1,1]);
 assert.match(await page.locator('#toast.show .undo-detail').textContent(),/заряды 1 → 2/);
 await page.reload();
 await page.locator('#sync-status[data-state=ready]').waitFor();
 assert.equal(await balance(),2);
 console.log('Charge retry and undo passed',mode||'normal');
}finally{
 await browser.close();
 if(fixture.server.listening)await fixture.stop();
}
