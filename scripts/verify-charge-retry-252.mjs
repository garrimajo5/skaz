import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve,join} from 'node:path';
import {mkdirSync} from 'node:fs';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';

const [pkg,dir,...flags]=process.argv.slice(2);
const mode=flags.includes('--large-type')?'--large-type':'';
const repeated=flags.includes('--repeat');
if(!pkg||!dir||flags.some(flag=>!['--large-type','--repeat'].includes(flag)))throw new Error('Usage: node scripts/verify-charge-retry-252.mjs PLAYWRIGHT_PACKAGE REPORT_DIR [--large-type] [--repeat]');
const {chromium}=createRequire(resolve(pkg))('playwright');
const origin='http://127.0.0.1:4337';
const fixture=createQuickAccessFixture({chargedItem:true});
const frame=page=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
const engine=process.env.SKAZ_QA_ENGINE?{executablePath:process.env.SKAZ_QA_ENGINE}:{channel:'msedge'};
const browser=await chromium.launch({...engine,ignoreDefaultArgs:['--hide-scrollbars'],args:mode?['--blink-settings=minimumFontSize=24']:[]});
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
 await amount.fill(repeated?'1':'2');
 const setting=page.waitForResponse(origin+'/api/inventory/charges');
 await submit.tap();
 assert.ok((await setting).ok());
 await page.locator('#sync-status[data-state=ready]').waitFor();
 await check('set');
 await goPlay();
 const commands=[],receipts=[];
 const remaining=repeated?0:1;
 const resume=Promise.withResolvers();
 const endpoint=origin+'/api/resources/change';
 await page.route('**/api/resources/change',async route=>{
  const body=route.request().postDataJSON();
  commands.push(body);
  const response=await route.fetch();
  receipts.push(response.status());
  if(repeated&&commands.length===2){
   await resume.promise;
  }
  if(commands.length<=(repeated?2:1))return route.fulfill({response,body:'{'});
  await route.fulfill({response});
 });
 await action.click();await operation.selectOption('spend');await amount.fill('1');
 const first=page.waitForResponse(endpoint);await submit.tap();await first;await frame(page);
 await page.locator('#sync-status[data-state=problem]').waitFor();
 assert.equal(await balance(),remaining);
 assert.ok(await focused(edit));
 assert.match(await page.locator('#session-menu-trigger').getAttribute('title'),/Ждём ответа · 1/);
 if(!repeated)await page.setViewportSize({width:320,height:240});
 else if(mode){
  await page.setViewportSize({width:320,height:568});
  await page.evaluate(()=>{
   Object.defineProperty(visualViewport,'height',{configurable:true,value:215});
   visualViewport.dispatchEvent(new Event('resize'));
  });
 }
 await frame(page);
 const trigger=page.locator('#session-menu-trigger');
 await trigger.tap();
 const state=page.locator('#session-menu-state');
 assert.match(await state.textContent(),/В очереди · 1/);
 await page.screenshot({path:join(dir,'before.png')});
 // A lost response must not make one expenditure look like two in history.
 const checkHistory=async pending=>{
  const id=commands[0].mutationId;
  const entry=kind=>page.locator('[data-history-entry="'+kind+':'+id+'"]');
  const current=entry(pending?'queued':'saved');
  const verify=async()=>{
   await current.waitFor();
   assert.equal(await current.count(),1);
   assert.equal(await entry(pending?'saved':'queued').count(),0);
   assert.match(await current.innerText(),/Палочка секретов/);
   assert.match(await current.innerText(),/1 → 0/);
  };
  await page.locator('#sync-history-chip').press('Enter');
  await verify();
  if(pending){
   const size=page.viewportSize();
   await page.setViewportSize({width:size.height,height:size.width});
   const previous=await page.locator('#history-view').elementHandle();
   await page.locator('#history-refresh').press('Enter');
   await previous.waitForElementState('hidden');
   await previous.dispose();
   await verify();
   await page.setViewportSize(size);
   await frame(page);
  }
  await page.keyboard.press('Escape');
  await page.locator('#dialog').waitFor({state:'hidden'});
  assert.ok(await focused(trigger));
 };
 if(repeated){
  await checkHistory(true);
  await trigger.press('Enter');
  const button=page.locator('#resource-send');
  const top=async()=>{
   await frame(page);
   assert.ok(await focused(button));
   return button.evaluate(el=>{
    const rect=el.getBoundingClientRect();
    if(rect.top<0||rect.bottom>visualViewport.height||!el.contains(document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2)))
     throw Error('Кнопка повтора перекрыта');
    return rect.top;
   });
  };
  await page.keyboard.press('Tab');
  const before=await top();
  const failed=page.waitForResponse(endpoint);
  try{
   await Promise.all([page.waitForRequest(endpoint),page.keyboard.press('Enter')]);
   assert.equal(await button.getAttribute('aria-disabled'),'true');
   assert.ok(Math.abs(await top()-before)<=1,'moved during retry');
   await page.screenshot({path:join(dir,'sending.png')});
  }finally{resume.resolve();}
  await failed;
  await page.locator('#resource-send:not([aria-disabled=true])').waitFor();
  assert.ok(Math.abs(await top()-before)<=1,'moved after retry');
  assert.equal(await balance(),remaining);
  await page.screenshot({path:join(dir,'second-failure.png')});
  await page.keyboard.press('Enter');
 }else await page.locator('#resource-send').tap();
 await page.locator('#sync-status[data-state=ready]').waitFor();
 await frame(page);
 assert.equal(await balance(),remaining);
 assert.ok(await focused(trigger));
 assert.ok(await state.evaluate(el=>{
  const r=el.getBoundingClientRect();
  return el.contains(document.elementFromPoint(r.left+8,r.top+12));
 }),'confirmation hidden');
 await page.screenshot({path:join(dir,'after.png')});
 if(repeated)await checkHistory(false);
 const restoring=page.waitForResponse(endpoint);
 await undo.tap();
 assert.ok((await restoring).ok());
 await page.locator('#sync-status[data-state=ready]').waitFor();
 assert.deepEqual(receipts,repeated?[200,200,200,200]:[200,200,200]);
 for(const retry of commands.slice(1,-1))assert.deepEqual(retry,commands[0]);
 assert.ok(commands[0].mutationId);
 assert.equal(commands.at(-1).targetMutationId,commands[0].mutationId);
 assert.deepEqual(commands.map(c=>c.delta),repeated?[-1,-1,-1,1]:[-1,-1,1]);
 assert.match(await page.locator('#toast.show .undo-detail').textContent(),repeated?/заряды 0 → 1/:/заряды 1 → 2/);
 await page.reload();
 await page.locator('#sync-status[data-state=ready]').waitFor();
 assert.equal(await balance(),remaining+1);
 console.log('Charge retry and undo passed',mode||'normal');
}finally{
 await browser.close();
 if(fixture.server.listening)await fixture.stop();
}
