import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {frame,resizeVisibleArea} from './summon-viewport-252.mjs';
import {createFieldFixture} from './field-fixture.mjs';
import {createApp} from '../server/app.mjs';

const {chromium}=createRequire(resolve(process.argv[2]))('playwright');
const origin='http://127.0.0.1:4337';
const endpoint=origin+'/api/character-biography';
const large=process.argv.includes('--large-type');
const keyboardRetry=process.argv.includes('--keyboard-retry');
const viaMagic=keyboardRetry||process.argv.includes('--via-magic');

async function bandLayout(page){
 await page.evaluate(()=>document.fonts.ready);
 await frame(page);
 return page.evaluate(()=>{
  // Compare document coordinates for the band and viewport coordinates for the fixed menu.
  const box=(selector,fixed=false)=>{
   const b=document.querySelector(selector).getBoundingClientRect();
   return [b.left,b.top+(fixed?0:scrollY),b.width,b.height].map(Math.round);
  };
  return {band:box('.play-hero-band'),name:box('#workspace-hero-link'),
   hp:box('#workspace-health'),menu:box('#session-menu-trigger',true)};
 });
}

async function checkMenuFocus(page,id,open){
 await frame(page);
 const current=await page.evaluate(()=>{
  const el=document.activeElement,box=el.getBoundingClientRect();
  const hit=document.elementFromPoint(box.left+box.width/2,box.top+box.height/2);
  return {id:el.id,open:document.querySelector('#session-menu').open,visible:el.contains(hit)};
 });
 assert.deepEqual(current,{id,open,visible:true});
}

async function checkChoice(page,id,width,height){
 await page.setViewportSize({width,height});
 await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(r)))));
 const result=await page.locator('#'+id).evaluate(button=>{
  const box=button.getBoundingClientRect(),content=button.closest('#dialog-content')??document.documentElement;
  const bounds=content===document.documentElement?{top:document.querySelector('.hero-toolbar').getBoundingClientRect().bottom,bottom:innerHeight}:content.getBoundingClientRect();
  const style=getComputedStyle(button);
  const ring=Math.max(0,parseFloat(style.outlineWidth)+parseFloat(style.outlineOffset));
  const visible=[box.top+2,box.bottom-2].every(y=>[box.left+8,box.right-8].every(x=>button.contains(document.elementFromPoint(x,y))));
  return {focused:button===document.activeElement,visible,
   fits:box.top-ring>=Math.max(bounds.top,visualViewport.offsetTop)-1&&
    box.bottom+ring<=Math.min(bounds.bottom,visualViewport.offsetTop+visualViewport.height)+1,
   overflow:content.scrollWidth>content.clientWidth+1};
 });
 assert.deepEqual(result,{focused:true,visible:true,fits:true,overflow:false},id+' at '+width+'×'+height+' '+JSON.stringify(result));
}

async function check(browser,width,height,theme,reset,overlap){
 const store=createFieldFixture(),server=createApp(store);
 const page=await browser.newPage({viewport:{width,height},hasTouch:true});
 const other=await browser.newPage();
 const errors=[],attempts=[];
 // Keep the touch run and exercise keyboard repeat while the acknowledgement is delayed.
 const gate=keyboardRetry?Promise.withResolvers():null;
 for(const p of [page,other]){
  p.setDefaultTimeout(5000);
  p.on('pageerror',error=>errors.push(error.message));
 }
 try{
  await new Promise((ok,fail)=>server.once('error',fail).listen(4337,'127.0.0.1',ok));
  await page.addInitScript(t=>localStorage.setItem('skaz-theme',t),theme);
  await page.goto(origin+'/#hero');
  const edit=page.locator('#sheet-edit'),save=page.locator('#sheet-save');
  const number=page.locator('#hero-number-initiative'),armor=page.locator('#hero-number-armorClass');
  const speed=page.locator('#hero-number-speed'),goals=page.locator('#hero-bio-input-goals');
  const revision=store.read().revision;
  const baseline=viaMagic?await bandLayout(page):null;
  await edit.tap();
  const original=await goals.inputValue();
  const localGoal=reset?original:'Вернуться в гавань';
  const remoteGoal=reset?'Обойти рифы':original;
  const localNumber=reset?await number.inputValue():'-2';
  const nextArmor=await armor.inputValue()==='17'?'18':'17';
  const nextSpeed=await speed.inputValue()==='35'?'40':'35';
  let receipt;
  await page.route(endpoint,async route=>{
   attempts.push(route.request().postData());
   if(gate&&attempts.length===2)await gate.promise;
   if(attempts.length>1)return route.continue();
   receipt=(await route.fetch()).status();
   await route.abort('failed');
  });
  await number.fill('14');
  await goals.fill('Зажечь маяк');
  await save.tap();
  await page.locator('#sync-status[data-status=pending]').waitFor();
  assert.equal(receipt,200);
  await goals.fill(localGoal);
  await number.fill(localNumber);
  await armor.fill(nextArmor);

  const search=page.locator('#personal-spell-search input[name=q]');
  if(viaMagic){
   assert.deepEqual(await bandLayout(page),baseline);
   await page.locator('nav:visible [data-page=spells]:visible').tap();
   await page.locator('body[data-page=spells]').waitFor();
   if(!await search.isVisible())await page.locator('.book-filters summary').tap();
   assert.deepEqual(await bandLayout(page),baseline);
   assert.equal(await page.locator('#toast.show').filter({hasText:'Нет связи'}).count(),1);
   await search.fill('Щит');
  }
  // The other profile sees the committed version before the first receives its receipt.
  await other.goto(origin+'/#hero');
  await other.locator('#sheet-edit').click();
  await other.locator('#hero-bio-input-goals').fill(remoteGoal);
  await other.locator('#hero-number-speed').fill(nextSpeed);
  if(overlap)await other.locator('#hero-number-initiative').fill('9');
  await other.locator('#sheet-save').click();
  await other.locator('#sheet-edit').waitFor();
  await page.locator('#session-menu-trigger').tap();
  if(gate){
   const retry=page.locator('#sync-retry');
   for(let i=0;i<10&&!await retry.evaluate(el=>el===document.activeElement);i++)await page.keyboard.press('Tab');
   await checkMenuFocus(page,'sync-retry',true);
   const initial=await retry.boundingBox();
   await page.keyboard.press('Enter');
   await page.locator('#sync-retry[aria-disabled=true]').waitFor();
   await checkMenuFocus(page,'sync-retry',true);
   assert.ok(Math.abs((await retry.boundingBox()).y-initial.y)<=1,'retry moved');
   await page.keyboard.press('Enter');
   await checkMenuFocus(page,'sync-retry',true);
   gate.resolve();
  }else await page.locator('#sync-retry').tap();
  await page.locator('#sync-status[data-status=ready]').waitFor();
  if(gate)await checkMenuFocus(page,'session-menu-trigger',true);
  await page.keyboard.press('Escape');
  if(gate)await checkMenuFocus(page,'session-menu-trigger',false);
  if(viaMagic){
   assert.deepEqual(await bandLayout(page),baseline);
   assert.equal(await page.locator('#toast.show').filter({hasText:'Нет связи'}).count(),0,'stale error in Magic');
   assert.equal(await search.inputValue(),'Щит');
   await page.locator('#workspace-hero-link').tap();
   await save.waitFor();
   assert.deepEqual(await bandLayout(page),baseline);
   assert.equal(await goals.inputValue(),localGoal);
   assert.equal(await number.inputValue(),localNumber);
   assert.equal(await armor.inputValue(),nextArmor);
  }
  assert.deepEqual(attempts,[attempts[0],attempts[0]]);
  assert.equal(store.read().revision,revision+2);

  await save.tap();
  await page.locator('#hero-compare-goals').waitFor();
  assert.equal(await page.locator('#toast.show').filter({hasText:'Нет связи'}).count(),0);
  assert.equal(await goals.inputValue(),localGoal);
  // Changing orientation while comparing text must not hide the focused choice behind the toolbar.
  await page.keyboard.press('Tab');
  await checkChoice(page,'hero-replace-goals',320,212);
  await page.keyboard.press('Tab');
  await checkChoice(page,'hero-bio-keep-goals',320,212);
  await checkChoice(page,'hero-bio-keep-goals',height,width);
  await checkChoice(page,'hero-bio-keep-goals',width,height);
  if(overlap){
   await page.locator('#hero-replace-goals').tap();
   await page.locator('#hero-bio-overwrite-goals').tap();
  }else await page.locator('#hero-bio-keep-goals').tap();
  await save.tap();
  const dialog=page.locator('#dialog');
  const accept=page.locator('#sheet-refresh-stats');
  await accept.waitFor();
  const list=await dialog.locator('ul').innerText();
  assert.match(list,/Скорость/);
  assert.equal(list.includes('Инициатива'),overlap);
  if(overlap)assert.ok(list.includes('у тебя '+localNumber));
  // Tab before rotating. An automated tap would silently scroll a clipped choice back into view.
  await page.keyboard.press('Tab');
  await checkChoice(page,'sheet-refresh-stats',width,height);
  await resizeVisibleArea(page,212,42);
  await checkChoice(page,'sheet-refresh-stats',width,height);
  await resizeVisibleArea(page,null,null);
  await checkChoice(page,'sheet-refresh-stats',568,212);
  await checkChoice(page,'sheet-refresh-stats',320,212);
  await page.keyboard.press('Tab');
  await checkChoice(page,'sheet-keep-draft',320,212);
  await checkChoice(page,'sheet-keep-draft',height,width);
  await checkChoice(page,'sheet-keep-draft',width,height);
  await page.keyboard.press('Enter');
  await dialog.waitFor({state:'hidden'});
  assert.equal(await number.inputValue(),localNumber);
  await save.tap();
  await accept.tap();
  const checkDraft=async()=>{
   assert.equal(await goals.inputValue(),overlap?localGoal:remoteGoal);
   assert.equal(await number.inputValue(),overlap?'9':localNumber);
   assert.equal(await speed.inputValue(),nextSpeed);
   assert.equal(await armor.inputValue(),nextArmor);
  };
  await checkDraft();
  assert.equal(attempts.length,2);
  assert.equal(store.read().revision,revision+2);
  await save.tap();
  await edit.waitFor();
  await page.reload();
  await edit.tap();
  await checkDraft();
  assert.equal(attempts.length,3);
  assert.equal(store.read().revision,revision+3);
  assert.deepEqual(errors,[]);
  console.log(width,height,theme,{reset,overlap,viaMagic,keyboardRetry},'comparison, return, accept and reload OK');
 }finally{
  gate?.resolve();
  await page.close();
  await other.close();
  if(server.listening){server.closeAllConnections();await new Promise(ok=>server.close(ok))}
  store.close();
 }
}

const browser=await chromium.launch({
 ...(process.env.SKAZ_QA_ENGINE?{executablePath:process.env.SKAZ_QA_ENGINE}:{channel:'msedge'}),
 args:large?['--blink-settings=minimumFontSize=24']:[]
});
try{
 await check(browser,320,568,'polar',false,false);
 await check(browser,820,1180,'coal',true,false);
 await check(browser,1180,820,'atlas',false,true);
 await check(browser,1512,982,'polar',true,true);
}finally{await browser.close()}
