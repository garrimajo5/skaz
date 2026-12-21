import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve,join} from 'node:path';
import {mkdirSync} from 'node:fs';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';

const [pkg,dir,mode='']=process.argv.slice(2);
if(!pkg||!dir||mode&&mode!=='--large-type')throw new Error('Usage: node scripts/verify-charge-caret-252.mjs PLAYWRIGHT_PACKAGE REPORT_DIR [--large-type]');
const {chromium}=createRequire(resolve(pkg))('playwright');
const origin='http://127.0.0.1:4337';
const fixture=createQuickAccessFixture({chargedItem:true});
const frame=page=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
const browser=await chromium.launch({channel:'msedge',ignoreDefaultArgs:['--hide-scrollbars'],args:mode?['--blink-settings=minimumFontSize=24']:[]});
try{
 await new Promise((ok,fail)=>{fixture.server.once('error',fail);fixture.server.listen(4337,'127.0.0.1',ok)});
 mkdirSync(dir,{recursive:true});
 const wand=async()=> (await (await fetch(origin+'/api/inventory')).json()).entries.find(x=>x.catalogId.endsWith(':wand-of-secrets'));
 for(const theme of ['polar','coal','atlas']){
  const page=await browser.newPage({hasTouch:true,viewport:{width:820,height:1180}});
  page.setDefaultTimeout(5000);
  await page.addInitScript(t=>localStorage.setItem('skaz-theme',t),theme);
  await page.goto(origin+'/#play');
  await page.locator('#sync-status[data-state=ready]').waitFor();
  assert.equal(await page.locator('body').getAttribute('data-theme'),theme);
  await page.locator('[data-play-charges]').first().tap();
  const amount=page.locator('#charges-amount');
  await amount.fill('4');
  const agree=page.locator('#charges-agreed');
  await agree.check();
  const note=page.locator('#charges-agreement-note');
  let value='Мастер разрешил дополнительный заряд до конца встречи.';
  let caret=value.indexOf('заряд');
  await note.tap();await page.keyboard.insertText(value);await frame(page);
  await note.evaluate((el,p)=>el.setSelectionRange(p,p),caret);
  let step=0;
  for(const [width,height] of [[820,610],[601,701],[700,700],[701,701],[820,701],[1180,380],[844,240],[390,420],[700,212],[320,240],[1180,820],[820,1180]]){
   if(step===4)caret-=2;
   const end=step===4?caret+2:caret;
   if(end!==caret)await note.evaluate((el,[start,end])=>el.setSelectionRange(start,end),[caret,end]);
   await page.setViewportSize({width,height});
   await frame(page);
   const state=await note.evaluate(el=>{
    const rect=el.getBoundingClientRect();
    const visible=[rect.top+2,rect.bottom-2].every(y=>el.contains(document.elementFromPoint(rect.left+rect.width/2,y)));
    return [document.activeElement===el,el.selectionStart,el.selectionEnd,visible];
   });
   if(height===610)await page.screenshot({path:join(dir,theme+'.png')});
   assert.deepEqual(state,[true,caret,end,true],JSON.stringify({theme,width,height,state}));
   const insert='маXXгический '[step++];
   await page.keyboard.insertText(insert);
   value=value.slice(0,caret)+insert+value.slice(end);
   caret+=insert.length;
   assert.equal(await note.inputValue(),value);
   assert.equal(await amount.inputValue(),'4');
   assert.ok(await agree.isChecked());
  }

  if(theme==='atlas'){
   const response=page.waitForResponse(origin+'/api/inventory/charges');
   await page.locator('#charges-form [type=submit]').tap();
   assert.ok((await response).ok());
   await page.locator('#sync-status[data-state=ready]').waitFor();
   await page.reload();
   await page.locator('#sync-status[data-state=ready]').waitFor();
   assert.equal((await wand()).chargeAgreements[0].note,value.trim());
   assert.equal((await wand()).chargeCounts[0],4);
  }else{
   await page.keyboard.press('Escape');
   await page.locator('#charges-form').waitFor({state:'hidden'});
   assert.equal((await wand()).chargeCounts?.[0]??null,null);
  }
  await page.close();
  console.log(theme,mode,'12 transitions passed');
 }

}finally{
 await browser.close();
 if(fixture.server.listening)await fixture.stop();
}
