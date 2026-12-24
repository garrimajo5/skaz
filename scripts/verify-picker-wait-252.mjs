import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve,join} from 'node:path';
import {mkdirSync} from 'node:fs';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';

const [pkg,dir,theme='polar',mode='']=process.argv.slice(2);
if(!pkg||!dir||!['polar','coal','atlas'].includes(theme)||mode&&mode!=='--large-type')throw new Error('Usage: node scripts/verify-picker-wait-252.mjs PLAYWRIGHT_PACKAGE REPORT_DIR [polar|coal|atlas] [--large-type]');
const {chromium}=createRequire(resolve(pkg))('playwright');
const origin='http://127.0.0.1:4337';
const fixture=createQuickAccessFixture({chargedItem:true});
const frame=page=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
const browser=await chromium.launch({
 ...(process.env.SKAZ_QA_ENGINE?{executablePath:process.env.SKAZ_QA_ENGINE}:{channel:'msedge'}),
 ignoreDefaultArgs:['--hide-scrollbars'],args:mode?['--blink-settings=minimumFontSize=24']:[]
});
try{
 await new Promise((ok,fail)=>{fixture.server.once('error',fail);fixture.server.listen(4337,'127.0.0.1',ok)});
 mkdirSync(dir,{recursive:true});
 const page=await browser.newPage({hasTouch:true,viewport:{width:390,height:844}});
 page.setDefaultTimeout(5000);
 await page.addInitScript(value=>localStorage.setItem('skaz-theme',value),theme);
 await page.goto(origin+'/#play');
 await page.locator('#sync-status[data-state=ready]').waitFor();


 const action=page.locator('[data-play-charges]').first();
 const edit=page.locator('#inventory-page [data-inventory-charges]').first();
 const amount=page.locator('#charges-amount');
 const submit=page.locator('#charges-form [type=submit]');
 const focused=locator=>locator.evaluate(el=>el===document.activeElement);
 const balance=async()=> (await (await fetch(origin+'/api/inventory')).json()).entries
  .find(item=>item.catalogId==='srd51:2014:item:wand-of-secrets').chargeCounts?.[0]??null;
 const operation=page.locator('#charges-operation');
 await action.click();await operation.selectOption('set');await amount.fill('3');
 const saved=page.waitForResponse(origin+'/api/inventory/charges');
 await submit.tap();assert.ok((await saved).ok());
 const menu=page.locator('#session-menu-trigger');
 const open=async()=>{if(!await page.locator('#campaign-settings').isVisible())await menu.click()};
 const hint=page.locator('#picker-hint');
 let original;
 const endpoint=origin+'/api/resources/change';
 // Shrink the visible area only, without selecting a different CSS breakpoint.
 const keyboard=async height=>{
  await page.evaluate(value=>{
   if(value)Object.defineProperty(visualViewport,'height',{configurable:true,value});
   else delete visualViewport.height;
   visualViewport.dispatchEvent(new Event('resize'));
  },height);
  await frame(page);
 };
 const checkVisible=async control=>{
  const result=await control.evaluate(el=>{
   const panel=el.closest('.session-menu-panel'),bounds=panel.getBoundingClientRect();
   const top=bounds.top+panel.clientTop,bottom=Math.min(visualViewport.height,top+panel.clientHeight);
   const r=el.getBoundingClientRect(),css=getComputedStyle(el);
   const gap=Math.max(0,parseFloat(css.outlineWidth)+parseFloat(css.outlineOffset));
   const reachable=[r.left+10,r.right-10].every(x=>[r.top+8,r.bottom-8].every(y=>el.contains(document.elementFromPoint(x,y))));
   return {id:el.id,top,bottom,y:r.top,end:r.bottom,gap,reachable};
  });
  assert.ok(result.reachable&&result.y-result.gap>=result.top-1&&result.end+result.gap<=result.bottom+1,JSON.stringify(result));
 };
 for(const status of [503,200]){
  const held=Promise.withResolvers();
  await page.route(endpoint,async route=>{
   await held.promise;
   if(status===200)await route.continue();
   else await route.fulfill({status,json:{error:'ошибка'}});
  },{times:1});
  const sent=page.waitForRequest(endpoint);
  try{
   if(status===503){
    await edit.click();await operation.selectOption('spend');await amount.fill('1');await submit.tap();
   }else{await open();await page.locator('#resource-send').click()}
   const command=(await sent).postDataJSON();
   if(status===503)original=command;else assert.deepEqual(command,original);
   const checkMessage=async (id,pattern,keyOnly=false)=>{
    await open();const button=page.locator('#'+id);
    await button.focus();
    assert.ok(await focused(button));
    if(keyOnly||id==='campaign-settings')await button.press('Enter');
    else{
     await button.scrollIntoViewIfNeeded();
     const b=await button.boundingBox();await page.touchscreen.tap(b.x+b.width/2,b.y+b.height/2);
    }
    await frame(page);
    await hint.waitFor();
    assert.match(await hint.innerText(),pattern);
    await checkVisible(hint);
    assert.ok(await focused(hint));assert.equal(await hint.getAttribute("data-return-id"),id);assert.equal(await button.getAttribute('aria-describedby'),'picker-hint');
   };
   if(status===503){
    for(const [width,height] of [[390,844],[844,390],[320,700],[820,1180],[1180,820]]){
     await page.setViewportSize({width,height});await frame(page);
     await checkMessage('campaign-settings',/Дождись подтверждения/);
     await page.screenshot({path:join(dir,'wait-'+width+'.png')});
     await checkMessage('session-settings',/Дождись подтверждения/);
    }
   }
   await page.setViewportSize({width:320,height:700});
   await keyboard(192);
   await checkMessage(status===503?'session-settings':'campaign-settings',/Дождись подтверждения/,true);
   if(status===503)await page.screenshot({path:join(dir,'keyboard.png')});
   const done=page.waitForResponse(endpoint);
   held.resolve();assert.equal((await done).status(),status);await frame(page);
   const returnId=status===503?'session-settings':'campaign-settings';
   await page.waitForFunction(id=>document.activeElement?.id===id,returnId);
   await checkVisible(page.locator('#'+returnId));
   if(status===503)await checkMessage('campaign-settings',/Нет подтверждения.*Отправить очередь/);
   await keyboard(null);
  }finally{held.resolve()}
 }
 await page.locator('#sync-status[data-state=ready]').waitFor();
 assert.equal(await hint.count(),0);
 await page.keyboard.press('Enter');
 await page.locator('#new-character').waitFor();
 assert.equal(await balance(),2);
 console.log('ready OK');
}finally{
 await browser.close();
 if(fixture.server.listening)await fixture.stop();
}
