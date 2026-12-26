import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';

const [pkg,mode,...extra]=process.argv.slice(2);
if(!pkg||extra.length||mode&&mode!=='--large-type')throw Error('Usage: node scripts/verify-health-conflict-252.mjs PLAYWRIGHT_PACKAGE [--large-type]');
const {chromium}=createRequire(resolve(pkg))('playwright');
const origin='http://127.0.0.1:4337';
const change=origin+'/api/resources/change';
const read=async()=>await (await fetch(origin+'/api/workspace')).json();
const ready=page=>page.locator('#sync-status[data-state=ready]').waitFor();
async function hit(page,amount,temporary=false,status=200){
 await page.locator('#workspace-health').click();
 await page.locator(temporary?'#hp-temporary':'#hp-damage').click();
 const value=page.locator('#hp-value');
 await value.fill(String(amount));
 const [res]=await Promise.all([page.waitForResponse(change),value.press('Enter')]);
 assert.equal(res.status(),status);
 if(status===200)await ready(page);
}
async function check(browser,width,height,theme){
 const fixture=createQuickAccessFixture();
 const page=await browser.newPage({viewport:{width,height},hasTouch:true});
 const other=await browser.newPage();
 try{
  for(const p of [page,other])p.setDefaultTimeout(5000);
  await new Promise((ok,fail)=>fixture.server.once('error',fail).listen(4337,'127.0.0.1',ok));
  await page.addInitScript(t=>localStorage.setItem('skaz-theme',t),theme);
  await page.goto(origin+'/#play');await ready(page);
  assert.equal(await page.locator('body').getAttribute('data-theme'),theme);
  await hit(page,5,true);
  await other.goto(origin+'/#play');await ready(other);
  const knockedOut=width===320||width===1180;
  await hit(other,knockedOut?23:5);
  const remote=await read();
  assert.equal(remote.state.hp,knockedOut?0:18);
  assert.equal(remote.state.tempHp,0);
  await hit(page,2,false,409);
  await page.locator('#sync-status[data-state=problem]').waitFor();
  await page.locator('#sync-status').click();
  await page.locator('#resource-review').click();
  await page.locator('#resource-review-accept').waitFor();
  const row=page.locator('.queue-health');
  assert.deepEqual(await row.locator('dd').evaluateAll(nodes=>nodes.map(el=>el.firstChild.textContent)),['18/22',knockedOut?'0/22':'18/22']);
  assert.deepEqual(await row.locator('dd small:first-of-type').allTextContents(),['Временные · 3','Временные · 0']);
  assert.equal((await row.innerText()).includes('Без сознания'),knockedOut);
  assert.ok(await row.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  await page.setViewportSize({width:height,height:width});
  await page.locator('#resource-review-accept').tap();
  await ready(page);
  const final=await read();
  assert.equal(final.revision,remote.revision);
  assert.deepEqual(final.state,remote.state);
  assert.equal(await page.locator('.play-hp-current').innerText(),String(remote.state.hp));
  console.log(width,height,theme,knockedOut?'zero HP':'temporary HP','OK');
 }finally{
  await other.close();await page.close();
  if(fixture.server.listening)await fixture.stop();
 }
}
const browser=await chromium.launch({channel:'msedge',args:mode?['--blink-settings=minimumFontSize=24']:[]});
try{
 for(const [w,h,t] of [[320,568,'polar'],[390,844,'coal'],[820,1180,'atlas'],[1180,820,'polar']])await check(browser,w,h,t);
}finally{await browser.close()}
