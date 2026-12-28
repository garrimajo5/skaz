import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';

const [pkg,...flags]=process.argv.slice(2);
if(!pkg||flags.some(flag=>!['--large-type','--retry'].includes(flag)))throw Error('Usage: node scripts/verify-charge-conflict-252.mjs PLAYWRIGHT_PACKAGE [--large-type] [--retry]');
const retryMode=flags.includes('--retry');
const {chromium}=createRequire(resolve(pkg))('playwright');
const origin='http://127.0.0.1:4337';
const readURL=origin+'/api/workspace?include=inventory';
const change=origin+'/api/resources/change';
const wand='srd51:2014:item:wand-of-secrets';
const snapshot=async()=>await (await fetch(readURL)).json();
const counts=data=>data.inventory.find(item=>item.catalogId===wand).chargeCounts;

async function check(browser,width,height,theme){
 const fixture=createQuickAccessFixture({chargedItem:true,extraItems:[wand]});
 const page=await browser.newPage({viewport:{width,height},hasTouch:true});
 const other=await browser.newPage();
 const ready=()=>page.locator('#sync-status[data-state=ready]').waitFor();
 const action=page.locator('[data-play-charges]').first();
 const edit='#inventory-page [data-inventory-charges]';
 const submit='#charges-form [type=submit]';
 const prepare=async(p,operation,amount)=>{
  await p.locator('#charges-unit').selectOption('1');
  await p.locator('#charges-operation').selectOption(operation);
  await p.locator('#charges-amount').fill(String(amount));
 };
 const send=async(p,url,status)=>{
  const [response]=await Promise.all([p.waitForResponse(url),p.locator(submit).click()]);
  assert.equal(response.status(),status);
 };
 try{
  for(const p of [page,other])p.setDefaultTimeout(6000);
  await new Promise((ok,fail)=>fixture.server.once('error',fail).listen(4337,'127.0.0.1',ok));
  await page.addInitScript(t=>localStorage.setItem('skaz-theme',t),theme);
  await page.goto(origin+'/#play');await ready();
  assert.equal(await page.locator('body').getAttribute('data-theme'),theme);
  await action.tap();await prepare(page,'set',2);
  await send(page,origin+'/api/inventory/charges',200);
  await ready();
  await page.locator('nav:visible [data-page=play]:visible').first().click();
  await action.tap();await prepare(page,'spend',1);
  await other.goto(origin+'/#inventory');
  await other.locator(edit).first().click();await prepare(other,'spend',2);
  await send(other,change,200);
  const remote=await snapshot();
  assert.deepEqual(counts(remote),[null,0]);
  let writes=0;
  page.on('request',req=>{if(req.method()==='POST'&&[change,origin+'/api/inventory/charges'].includes(req.url()))writes++});
  await send(page,change,409);
  await page.locator('#sync-status[data-state=problem]').waitFor();
  const localQueue=()=>page.evaluate(()=>{
   const key=Object.keys(localStorage).find(k=>k.startsWith('skaz-resource-v1:')&&!k.includes(':archive:'));
   return {key,value:localStorage.getItem(key)};
  });
  const queued=await localQueue();
  assert.ok(queued.value);
  const review=async(failFirst=false)=>{
   await page.locator('#sync-status').click();
   if(failFirst)await page.route(readURL,r=>r.abort('connectionreset'),{times:1});
   await page.locator('#resource-review').click();
   if(failFirst){
    const retry=page.locator('#dialog:modal #resource-review-retry');
    await retry.waitFor();
    assert.match(await page.locator('#resource-review-error').innerText(),/Не удалось связаться/);
    assert.equal(await page.locator('#resource-review-accept').count(),0);
    assert.deepEqual(await localQueue(),queued);
    await retry.press('Enter');
   }
   const row=page.locator('.queue-balances');
   await row.waitFor();
   assert.match(await row.locator('strong').innerText(),/Палочка секретов.*№2/);
   assert.deepEqual(await row.locator('dd').allTextContents(),['1','0']);
   assert.ok(await row.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  };
  await review(retryMode);
  const accept=page.locator('#resource-review-accept');
  if(!retryMode){
   // Simulate inconsistent snapshots even with the same revision. An archive
   // must never replace a newer inventory the player has not reviewed.
   await page.route(readURL,async route=>{
    const response=await route.fetch(),data=await response.json();
    counts(data)[1]=3;
    await route.fulfill({response,json:data});
   },{times:1});
   await accept.tap();
   await page.getByText('Игра изменилась. Открой сверку заново',{exact:false}).first().waitFor();
   assert.ok(await accept.isVisible());
   await page.keyboard.press('Escape');
   await page.setViewportSize({width:height,height:width});
   await review();await accept.click();await ready();
  }else{
   await page.route(readURL,r=>r.abort('connectionreset'),{times:1});
   await accept.tap();
   await page.locator('#dialog:modal > #toast.show').filter({hasText:'Не удалось связаться'}).waitFor();
   assert.deepEqual(await localQueue(),queued);
   const before=await accept.boundingBox();
   await other.locator('#sync-status[data-state=ready]').waitFor();
   await other.locator(edit).first().click();await prepare(other,'set',3);
   await send(other,origin+'/api/inventory/charges',200);
   assert.deepEqual(counts(await snapshot()),[null,3]);
   await accept.tap();
   const reload=page.getByRole('button',{name:'Сверить заново',exact:true});
   await reload.waitFor();
   const warning=page.locator('#dialog:modal > #toast.show').filter({hasText:'Игра изменилась.'});
   await warning.waitFor();
   assert.deepEqual(await reload.boundingBox(),before,'stable after revision change');
   assert.ok(await warning.evaluate(el=>el.scrollHeight<=el.clientHeight+1&&el.scrollWidth<=el.clientWidth+1),'whole warning visible');
   assert.deepEqual(await localQueue(),queued);
   await page.route(readURL,r=>r.abort('connectionreset'),{times:1});
   await reload.tap();
   await page.locator('#dialog:modal > #toast.show').filter({hasText:'Не удалось связаться'}).waitFor();
   await page.setViewportSize({width:height,height:width});
   await reload.press('Enter');
   await page.locator('.queue-balances dd').last().filter({hasText:'3'}).waitFor();
   assert.match(await page.locator('.queue-balances strong').innerText(),/Палочка секретов.*№2/);
   assert.deepEqual(await page.locator('.queue-balances dd').allTextContents(),['1','3']);
   assert.deepEqual(await localQueue(),queued);
   await page.getByRole('button',{name:'Принять сервер и архивировать очередь'}).click();await ready();
   assert.ok(await page.locator('#session-menu-trigger').evaluate(el=>document.activeElement===el),'menu focus');
  }
  const final=await snapshot();
  assert.equal(final.revision,remote.revision+(retryMode?1:0));
  assert.deepEqual(counts(final),[null,retryMode?3:0]);
  await page.locator(edit).first().click();
  assert.deepEqual(await page.locator('#charges-unit option').allTextContents(),['№ 1 · ? / 3','№ 2 · '+(retryMode?3:0)+' / 3']);
  const archived=await page.evaluate(key=>Object.keys(localStorage).filter(k=>k.startsWith(key+':archive:')).map(k=>localStorage.getItem(k)),queued.key);
  assert.deepEqual(archived,[queued.value]);
  assert.equal(writes,1);
  console.log(width,height,theme,'charge conflict, stale inventory and acceptance OK');
 }finally{
  await other.close();await page.close();
  if(fixture.server.listening)await fixture.stop();
 }
}

const browser=await chromium.launch({channel:'msedge',args:flags.includes('--large-type')?['--blink-settings=minimumFontSize=24']:[]});
try{
 for(const [w,h,t] of [[320,568,'polar'],[390,844,'coal'],[568,320,'atlas'],[700,320,'coal'],[744,1133,'atlas'],[820,1180,'atlas'],[1180,820,'polar'],[1512,982,'polar']])await check(browser,w,h,t);
}finally{await browser.close()}
