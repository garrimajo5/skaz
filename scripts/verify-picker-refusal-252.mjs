import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';
import {frame,resizeVisibleArea} from './summon-viewport-252.mjs';
import {withPickerInsets} from './picker-insets-252.mjs';

const [pkg]=process.argv.slice(2);
if(!pkg)throw Error('Usage: node scripts/verify-picker-refusal-252.mjs PLAYWRIGHT_PACKAGE_JSON');
const {chromium}=createRequire(resolve(pkg))('playwright');
const origin='http://127.0.0.1:4337';
const fixture=createQuickAccessFixture({campaignPeople:true});
const message='Изменение не разрешено.';

async function verify(browser,spell){
 const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true});
 try{
  page.setDefaultTimeout(5000);
  const status=spell?422:403;
  const path=spell?'spellbook':'inventory';
  let writes=0;
  await page.route(origin+'/api/'+path,route=>{
   if(route.request().method()==='GET')return route.continue();
   writes++;
   return route.fulfill({status,json:{error:message}});
  });
  await page.goto(origin+'/#'+(spell?'spells':'inventory'));
  await page.locator('#sync-status[data-state=ready]').waitFor();
  await page.evaluate(()=>document.fonts.ready);
  await page.locator(spell?'#book-add-spell':'#inventory-add-item').tap();
  const search=page.locator(spell?'#play-search-query':'#inventory-picker-query');
  await search.fill(spell?'Тишина':'Potion of Healing');
  if(spell){
   await search.press('Enter');
   await page.locator('[data-play-search-result]').filter({hasText:'Тишина'}).first().tap();
  }else{
   await page.locator('#inventory-picker-results[aria-busy=false] .inventory-picker-row')
    .filter({hasText:'Potion of Healing'}).first().locator('[data-pick-add]').tap();
  }
  const field=page.locator(spell?'#spellbook-status':'#inventory-quantity');
  await field.focus();
  if(spell)await field.selectOption('known');
  else await field.fill('12');
  await withPickerInsets(page,async inset=>{
   await resizeVisibleArea(page,464,0);
   await page.setViewportSize({width:844,height:390});
   await resizeVisibleArea(page,214,0);
   await inset({right:44,top:32});
   const save=page.locator('[data-catalog-save]');
   await page.keyboard.press('Tab');
   assert.ok(await save.evaluate(el=>document.activeElement===el));
   await page.keyboard.press('Enter');
   await page.locator('[data-catalog-save=blocked]').waitFor();
   assert.equal(await page.locator('.catalog-save-feedback').innerText(),message);
   const visible=el=>{
    const area=el.closest('#dialog-content').getBoundingClientRect();
    const feedback=el.closest('form').querySelector('.catalog-save-feedback');
    return document.activeElement===el&&[el,feedback].every(node=>{
     const r=node.getBoundingClientRect();
     return r.top>=area.top-1&&r.bottom<=Math.min(area.bottom,visualViewport.height)+1&&
      node.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
    });
   };
   await frame(page);
   assert.ok(await save.evaluate(visible),'Show the refusal and the focused action');
   await inset({top:28,left:44});await frame(page);
   assert.ok(await save.evaluate(visible),'Retain feedback after reflow');
   await page.keyboard.press('Enter');await frame(page);
   assert.equal(writes,1);
   console.log(path,status,'reason visible, no resubmission');
  });
 }finally{await page.close();}
}

try{
 await new Promise((ok,fail)=>fixture.server.once('error',fail).listen(4337,'127.0.0.1',ok));
 for(const args of [[],['--blink-settings=minimumFontSize=24']]){
  const browser=await chromium.launch({...(process.env.SKAZ_QA_ENGINE?{executablePath:process.env.SKAZ_QA_ENGINE}:{channel:'msedge'}),args,ignoreDefaultArgs:['--hide-scrollbars']});
  try{for(const spell of [false,true])await verify(browser,spell);}
  finally{await browser.close();}
 }
}finally{await fixture.stop();}
