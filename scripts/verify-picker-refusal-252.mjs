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
const fixture=createQuickAccessFixture({campaignPeople:true,wizardBook:true});
const message='Изменение не разрешено.';

async function read(path){
 const response=await fetch(origin+'/api/'+path);
 assert.ok(response.ok);
 return response.json();
}

async function snapshot(path){
 const [sheet,list]=await Promise.all([read('workspace'),read(path)]);
 const {revision,context,characterSheet}=sheet;
 assert.ok(characterSheet&&context?.characterId&&Number.isInteger(revision));
 assert.ok(list.entries.length>0);
 assert.equal(list.revision,revision);
 assert.equal(list.context.characterId,context.characterId);
 return {revision,context,characterSheet,entries:list.entries};
}
async function deliverAfterNavigation(page,inset,step,release){
 const close=page.locator('#dialog .dialog-close');
 const hero=page.locator('nav:visible [data-page=hero]').first();
 try{
  await page.locator('[data-catalog-save=busy]').waitFor();
  if(step==='leave'){
   await page.keyboard.press('Escape');
   await page.locator('#dialog').waitFor({state:'hidden'});
   await resizeVisibleArea(page,null,null);await inset({});
   await hero.press('Enter');
   await page.locator('body[data-page=hero]').waitFor();
   await frame(page);
  }else{
   await close.focus();
  }
  const target=step==='leave'?hero:close;
  assert.ok(await target.evaluate(el=>document.activeElement===el),'Precondition: new focus');
  const current=await target.elementHandle();
  return async()=>{
   await frame(page);
   assert.ok(await current.evaluate(el=>el.isConnected&&document.activeElement===el),'Late refusal stole focus');
   if(step==='leave'){
    assert.equal(await page.locator('dialog[open]').count(),0);
    assert.equal(await page.locator('body').getAttribute('data-page'),'hero');
   }else{
    assert.equal(await page.locator('.catalog-save-feedback').innerText(),message);
   }
  };
 }finally{release();}
}

async function visibleRows(page,spell){
 if(!spell){
  const row=page.locator('[data-inventory-index]').filter({hasText:'Potion of Healing'});
  await row.waitFor();
  assert.equal(await page.locator('[data-inventory-index]').count(),1);
  return [await row.locator('.inventory-item-quantity').innerText()];
 }
 await page.locator('#personal-spell-results[aria-busy=false] [data-personal-spell]').first().waitFor();
 const all=page.locator('[data-book-scope=all]');
 if(await all.getAttribute('aria-pressed')!=='true')await all.tap();
 const cards=page.locator('[data-personal-spell]:visible');
 const ids=()=>cards.evaluateAll(nodes=>nodes.map(el=>el.dataset.personalSpell));
 const first=await ids();
 await page.locator('#personal-spell-next').tap();
 const second=await ids();
 assert.ok(await page.locator('#personal-spell-next').isDisabled());
 await page.locator('#personal-spell-prev').tap();
 return [...first,...second];
}

async function verify(browser,spell,step,status){
 const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true});
 try{
  page.setDefaultTimeout(5000);
  const path=spell?'spellbook':'inventory';
  const before=await snapshot(path);
  let writes=0,ran=false;
  const {promise:gate,resolve:release}=Promise.withResolvers();
  if(step==='stay')release();
  await page.route(origin+'/api/'+path,async route=>{
   if(route.request().method()==='GET')return route.continue();
   assert.equal(route.request().method(),'POST');
   writes++;
   await gate;
   return route.fulfill({status,json:{error:message}});
  });
  await page.goto(origin+'/#'+(spell?'spells':'inventory'));
  await page.locator('#sync-status[data-state=ready]').waitFor();
  await page.evaluate(()=>document.fonts.ready);
  const original=await visibleRows(page,spell);
  if(spell){
   assert.equal(new Set(original).size,before.entries.length);
   assert.ok(!original.some(id=>id.endsWith(':silence')));
  }else assert.deepEqual(original,['2 шт.']);
  const opener=page.locator(spell?'#book-add-spell':'#inventory-add-item');
  await opener.tap();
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
   ran=true;
   await resizeVisibleArea(page,464,0);
   await page.setViewportSize({width:844,height:390});
   await resizeVisibleArea(page,214,0);
   await inset({right:44,top:32});
   const save=page.locator('[data-catalog-save]');
   await page.keyboard.press('Tab');
   assert.ok(await save.evaluate(el=>document.activeElement===el));
   const [response,verifyTarget]=await Promise.all([
    page.waitForResponse(r=>r.url()===origin+'/api/'+path&&r.status()===status),
    page.keyboard.press('Enter').then(()=>step==='stay'?null:deliverAfterNavigation(page,inset,step,release))
   ]);
   assert.equal(await response.finished(),null);
   await frame(page);
   if(verifyTarget){await verifyTarget();return;}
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
   await page.keyboard.press('Escape');await frame(page);
   assert.equal(await page.locator('dialog[open]').count(),0);
   assert.ok(await opener.evaluate(el=>{
    const r=el.getBoundingClientRect();
    return document.activeElement===el&&el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
   }),'Escape restores a visible opener');
  });
  if(!ran)return;
  if(step==='close')await page.keyboard.press('Escape');
  await page.locator('#dialog').waitFor({state:'hidden'});
  if(step==='leave'){
   const key=spell?'spells':'inventory';
   await page.locator('nav:visible [data-page='+key+']').tap();
   await page.locator('body[data-page='+key+']').waitFor();
  }
  await frame(page);
  if(status===403)await page.locator('#sync-status[data-status=denied]').waitFor();
  if(step==='leave'&&!spell)assert.equal(await page.locator('[data-inventory-index]').count(),0);
  if(spell)assert.deepEqual(await visibleRows(page,spell),original,'Visible book before reconciliation');
  const menu=page.locator('#session-menu-trigger');
  const checkRefusal=async()=>{
   await menu.tap();
   assert.equal(await page.locator('#sync-retry').count(),0);
   assert.ok(await page.locator('#sync-draft').isVisible());
   if(status!==403){
    assert.equal(await page.locator('#sync-status-caption').textContent(),'Запись отклонена');
    const text=await page.locator('#session-menu-state').innerText();
    assert.match(text,spell?/отклонил отметку заклинания/:/отклонил добавление предмета/);
    assert.doesNotMatch(text,/Повторить сохранение|Нет ответа/);
   }
  };
  await checkRefusal();
  if(step==='leave'){
   await page.reload();
   await page.locator('#sync-current').waitFor({state:'attached'});
   await checkRefusal();
  }
  await page.locator('#sync-current').tap();
  await page.locator('#discard-draft').tap();
  await page.locator('#sync-status[data-state=ready]').waitFor();
  assert.deepEqual(await visibleRows(page,spell),original,'Visible rows after rejection');
  assert.equal(writes,1);
  assert.deepEqual(await snapshot(path),before);
  console.log(path,status,step,'focus and sheet OK');
 }finally{await page.close();}
}

try{
 await new Promise((ok,fail)=>fixture.server.once('error',fail).listen(4337,'127.0.0.1',ok));
 for(const args of [[],['--blink-settings=minimumFontSize=24']]){
  const browser=await chromium.launch({...(process.env.SKAZ_QA_ENGINE?{executablePath:process.env.SKAZ_QA_ENGINE}:{channel:'msedge'}),args,ignoreDefaultArgs:['--hide-scrollbars']});
  try{
   for(const [spell,status] of [[false,403],[false,400],[false,422],[true,400],[true,422]]){
    for(const step of ['stay','close','leave'])await verify(browser,spell,step,status);
   }
  }
  finally{await browser.close();}
 }
}finally{await fixture.stop();}
