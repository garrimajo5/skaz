import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve,join} from 'node:path';
import {mkdirSync} from 'node:fs';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';

const [pkg,dir]=process.argv.slice(2);
if(!pkg||!dir)throw new Error('Usage: node scripts/verify-play-charge-layout-252.mjs PLAYWRIGHT_PACKAGE REPORT_DIR');
const {chromium}=createRequire(resolve(pkg))('playwright');
const frame=page=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
const narrow={width:320,height:568};
mkdirSync(dir,{recursive:true});

async function checkPanel(page,tag,amount,geometry){
 const panel=page.locator('#play-quick-item-charges');
 for(const [width,height] of [[1320,900],[1512,982]]){
  await page.setViewportSize({width,height});
  await panel.waitFor();await panel.scrollIntoViewIfNeeded();await frame(page);
  assert.equal(await panel.locator('.play-charge-balance').textContent(),amount===null?'Не указаны':amount+' / 3');
  assert.equal(await panel.locator('.play-charge-marks > span').count(),amount===null?0:3);
  assert.equal(await panel.locator('.play-charge-marks > .filled').count(),amount??0);
  const metrics=await panel.evaluate(el=>{
   const name=el.querySelector('.tracker-name').getBoundingClientRect();
   const balance=el.querySelector('.play-charge-balance');
   const ref=document.querySelector('#quick-resource-list .tracker-balance');
   const box=el.getBoundingClientRect(),value=balance.getBoundingClientRect();
   return {font:getComputedStyle(balance).fontSize,ref:getComputedStyle(ref).fontSize,
    clear:name.bottom<=value.top&&value.right<=box.right&&el.scrollWidth<=el.clientWidth+1,
    size:[box.height,name.height,name.top-box.top,value.bottom-box.top]};
  });
  const context=JSON.stringify({tag,width,amount,metrics});
  assert.equal(metrics.font,metrics.ref,context);
  assert.ok(metrics.clear,context);
  if(amount===null)geometry.set(width,metrics.size);
  else assert.deepEqual(metrics.size,geometry.get(width),context);
  if(width===1512)await panel.screenshot({path:join(dir,tag+'-'+(amount??'unknown')+'-panel.png')});
 }
}

async function check(page,tag){
 const geometry=new Map();
 const edit=page.locator('[data-play-charges]').first();
 const item=page.locator('.play-item').filter({has:page.locator('[data-play-charges]')});
 const balance=item.locator('.play-balance-short');
 await edit.waitFor();
 for(const [amount,next] of [[null,0],[0,2],[2,null]]){
  await checkPanel(page,tag,amount,geometry);
  await page.setViewportSize(narrow);
  await frame(page);
  await balance.waitFor();
  const expected=amount===null?'?':amount+'/3';
  assert.equal(await balance.textContent(),'×1 · '+expected);
  assert.match(await edit.getAttribute('aria-label'),amount===null?/^Указать заряды:/ : /^Заряды:/);
  await edit.evaluate(button=>button.scrollIntoView({block:'center'}));
  await frame(page);
  await page.screenshot({path:join(dir,tag+'-'+(amount??'unknown')+'.png')});
  const layout=await item.evaluate(row=>{
   const name=row.querySelector('.play-item-copy strong');
   const count=row.querySelector('.play-item-balance');
   const css=getComputedStyle(name);
   return {line:parseFloat(css.lineHeight),font:parseFloat(css.fontSize),
    clear:name.getBoundingClientRect().bottom<=count.getBoundingClientRect().top+1,
    fits:row.scrollWidth<=row.clientWidth+1&&document.documentElement.scrollWidth<=innerWidth};
  });
  assert.ok(layout.line>=layout.font*1.1&&layout.clear&&layout.fits,JSON.stringify(layout));
  if(next===null)break;
  await edit.tap();
  const input=page.locator('#charges-amount');
  await input.fill(String(next));
  await page.setViewportSize({width:820,height:1180});
  await frame(page);
  assert.equal(await input.inputValue(),String(next));
  assert.ok(await input.evaluate(el=>document.activeElement===el));
  await page.locator('#charges-form button[type=submit]').click();
  await page.locator('#charges-form').waitFor({state:'hidden'});
  await page.locator('.bottomnav [data-page=play]').tap();
  await edit.waitFor();
  await page.reload();
  await edit.waitFor();
 }
 console.log(tag,'unknown, zero, two, rotation and reload passed');
}

for(const large of [false,true])for(const theme of ['polar','coal','atlas']){
 const fixture=createQuickAccessFixture({chargedItem:true});
 const browser=await chromium.launch({channel:'msedge',args:large?['--blink-settings=minimumFontSize=24']:[]});
 try{
  await new Promise((ok,fail)=>{fixture.server.once('error',fail);fixture.server.listen(4337,'127.0.0.1',ok)});
  const page=await browser.newPage({hasTouch:true,viewport:narrow});
  await page.addInitScript(value=>localStorage.setItem('skaz-theme',value),theme);
  page.setDefaultTimeout(6000);
  await page.goto('http://127.0.0.1:4337/#play');
  await check(page,theme+'-'+(large?'large':'normal'));
 }finally{
  await browser.close();
  if(fixture.server.listening)await fixture.stop();
 }
}
