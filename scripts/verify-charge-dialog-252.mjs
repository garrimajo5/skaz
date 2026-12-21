import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve,join} from 'node:path';
import {mkdirSync} from 'node:fs';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';

const [pkg,dir,mode='']=process.argv.slice(2);
if(!pkg||!dir||mode&&mode!=='--large-type')throw new Error('Usage: node scripts/verify-charge-dialog-252.mjs PLAYWRIGHT_PACKAGE REPORT_DIR [--large-type]');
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
 await action.click();const amount=page.locator('#charges-amount');await amount.fill('4');
 const agree=page.locator('#charges-agreed');
 await agree.check();await page.locator('#charges-agreement-note').fill('Разрешено на одну встречу.');
 const info=()=>page.evaluate(()=>{
  const b=document.activeElement,r=b.getBoundingClientRect(),c=document.querySelector('#dialog-content');
  const x=r.left+r.width/2,y=r.top+r.height/2;
  const close=document.querySelector('.dialog-close').getBoundingClientRect(),v=c.getBoundingClientRect();
  return [b.id||b.type,Math.round(Math.max(0,Math.min(r.right,close.right)-Math.max(r.left,close.left))*Math.max(0,Math.min(r.bottom,close.bottom)-Math.max(r.top,close.top))),b.contains(document.elementFromPoint(x,y)),c.scrollWidth-c.clientWidth,Math.round(Math.max(v.top-r.top,r.bottom-v.bottom))]
 });
 for(const [w,h] of [[390,844],[700,212],[844,390],[320,240],[820,1180],[1180,820]]){
  await page.setViewportSize({width:w,height:h});await frame(page);
  await page.locator('#charges-unit').focus();const logs=[];
  for(let i=0;i<6;i++){
   await frame(page);logs.push(await info());if(i!==5)await page.keyboard.press('Tab');
  }
  assert.deepEqual(logs.map(row=>row[0]),['charges-unit','charges-operation','charges-amount','charges-agreed','charges-agreement-note','submit']);
  for(const [field,overlap,accessible,extraWidth,clipping] of logs){
   assert.ok(overlap===0&&accessible&&extraWidth<=1&&clipping<=1,JSON.stringify({w,h,field,overlap,accessible,extraWidth,clipping}));
  }
  assert.equal(await amount.inputValue(),'4');
  assert.ok(await agree.isChecked());
  assert.equal(await page.locator('#charges-agreement-note').inputValue(),'Разрешено на одну встречу.');
  await page.screenshot({path:join(dir,'charges-'+w+'.png')});
 }
 await page.locator('.dialog-close').tap();
 await page.locator('#charges-form').waitFor({state:'hidden'});
 assert.equal((await (await fetch(origin+'/api/inventory')).json()).entries.find(x=>x.catalogId.endsWith(':wand-of-secrets')).chargeCounts?.[0]??null,null);
 console.log('36 field positions and cancel passed',mode);
}finally{
 await browser.close();
 if(fixture.server.listening)await fixture.stop();
}
