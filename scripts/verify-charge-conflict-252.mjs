import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';

const [pkg,mode,...extra]=process.argv.slice(2);
if(!pkg||extra.length||mode&&mode!=='--large-type')throw Error('Usage: node scripts/verify-charge-conflict-252.mjs PLAYWRIGHT_PACKAGE [--large-type]');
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
  await send(page,change,409);
  await page.locator('#sync-status[data-state=problem]').waitFor();
  const review=async()=>{
   await page.locator('#sync-status').click();
   await page.locator('#resource-review').click();
   const row=page.locator('.queue-balances');
   await row.waitFor();
   assert.match(await row.locator('strong').innerText(),/Палочка секретов.*№2/);
   assert.deepEqual(await row.locator('dd').allTextContents(),['1','0']);
   assert.ok(await row.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  };
  await review();
  const accept=page.locator('#resource-review-accept');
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
  const final=await snapshot();
  assert.equal(final.revision,remote.revision);
  assert.deepEqual(counts(final),[null,0]);
  await page.locator(edit).first().click();
  assert.deepEqual(await page.locator('#charges-unit option').allTextContents(),['№ 1 · ? / 3','№ 2 · 0 / 3']);
  console.log(width,height,theme,'charge conflict, stale inventory and acceptance OK');
 }finally{
  await other.close();await page.close();
  if(fixture.server.listening)await fixture.stop();
 }
}

const browser=await chromium.launch({channel:'msedge',args:mode?['--blink-settings=minimumFontSize=24']:[]});
try{
 for(const [w,h,t] of [[320,568,'polar'],[390,844,'coal'],[820,1180,'atlas'],[1180,820,'polar']])await check(browser,w,h,t);
}finally{await browser.close()}
