import {measure} from './measure-navigation-252.mjs';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve,join} from 'node:path';
import {mkdirSync} from 'node:fs';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';

const [pkg,out,mode,scenario]=process.argv.slice(2);
const {chromium}=createRequire(resolve(pkg))('playwright');
const origin='http://127.0.0.1:4337';
const settle=page=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
mkdirSync(out,{recursive:true});
async function checkCrest(button,phase,width,font){
 const state=await button.evaluate(el=>{
  const crest=document.querySelector('#session-menu-trigger').getBoundingClientRect();
  const free=node=>{
   const r=node.getBoundingClientRect();
   return r.width>0&&r.height>0&&(r.left>=crest.right||r.right<=crest.left||r.top>=crest.bottom||r.bottom<=crest.top);
  };
  return {title:free(el.querySelector('strong')),art:free(el.querySelector('[data-skaz-art]'))};
 });
 if(!state.title||!state.art){
  console.log('covered',phase,width,font,state);
  await button.page().screenshot({path:join(out,[phase,width,font].join('-')+'.png')});
 }
 if(mode!=='observe')assert.ok(state.title&&state.art);
}
async function saveAfterLostResponse(page){
 const writes=[];
 let committed;
 await page.route('**/api/spellbook',async route=>{
  if(route.request().method()!=='POST')return route.continue();
  writes.push(route.request().postData());
  const response=await route.fetch();
  const revision=(await response.json()).revision;
  if(writes.length===1){
   // The server already applied the command. Lose only the response.
   committed=revision;
   return route.abort('failed');
  }
  assert.equal(revision,committed);
  await route.fulfill({response});
 });
 const save=page.locator('#spellbook-save');
 await save.press('Enter');
 await page.locator('#spellbook-save[data-catalog-save=retry]').waitFor();
 await settle(page);
 assert.equal(await page.locator('#toast.show[data-book-saved=true]').count(),0);
 assert.ok(await save.evaluate(el=>{
  const r=el.getBoundingClientRect();
  const feedback=document.getElementById('spellbook-save-feedback'),msg=feedback.getBoundingClientRect();
  const bounds=document.getElementById('dialog-content').getBoundingClientRect();
  return document.activeElement===el&&el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2))&&
   feedback.innerText.trim().length>0&&msg.height>0&&
   msg.top>=Math.max(0,bounds.top)&&msg.bottom<=Math.min(innerHeight,bounds.bottom);
 }));
 await save.press('Enter');
 await page.locator('#dialog').waitFor({state:'hidden'});
 assert.ok(Number.isInteger(committed));
 assert.equal(writes.length,2);
 assert.ok(writes[0]&&writes[0]===writes[1]);
}
async function checkSaveMenu(page,width,font){
 const trigger=page.locator('#session-menu-trigger');
 const check=page.locator('#toast.show.book-saved-check');
 if(width===320&&font===24)assert.equal(await check.count(),1);
 if(await check.count()){
  const box=await check.boundingBox();
  await page.touchscreen.tap(box.x+box.width/2,box.y+box.height/2);
 }else await trigger.tap();
 const menu=page.locator('#session-menu[open] .session-menu-panel');
 await menu.waitFor();
 await settle(page);
 assert.equal(await check.count(),0);
 await page.keyboard.press('Escape');
 await menu.waitFor({state:'hidden'});
 await settle(page);
 assert.ok(await trigger.evaluate(el=>document.activeElement===el));
}
async function checkReturn(page,width,font,requests,results,cards){
 const replay=scenario==='replay';
 const empty=scenario==='empty'||replay;
 const input=page.locator('#personal-spell-search input[name=q]');
 const filters=page.locator('.personal-book .book-filters');
 await cards.first().waitFor();
 if(!empty)await page.locator('[data-book-scope=all]').press('Enter');
 if(!await input.isVisible())await filters.locator('summary').press('Enter');
 await input.fill('Fly');
 await input.press('Enter');
 assert.equal(await cards.count(),1);
 const id=await cards.getAttribute('data-personal-spell');
 await cards.press('Enter');
 const status=page.locator('#spellbook-status');
 assert.equal(await status.inputValue(),'prepared');
 await status.selectOption('known');
 if(replay)await saveAfterLostResponse(page);
 else await page.locator('#spellbook-save').press('Enter');
 await page.locator('#dialog').waitFor({state:'hidden'});
 await page.locator('#sync-status[data-status=ready]').waitFor();
 const target=empty?results.locator('[data-book-empty]'):cards;
 const name=empty?results.getByRole('heading',{name:'Заклинания не найдены'}):cards.locator('strong');
 await name.waitFor();
 const checkNotice=async phase=>{
  await settle(page);
  const covered=await page.evaluate(()=>{
   const message=document.querySelector('#toast.show');
   if(!message)return ['missing'];
   const t=message.getBoundingClientRect();
   if(message.classList.contains('book-saved-check')){
    const trigger=document.querySelector('#session-menu-trigger'),c=trigger.getBoundingClientRect();
    const contained=t.left>=c.left-1&&t.top>=c.top-1&&t.right<=c.right+1&&t.bottom<=c.bottom+1;
    const pass=trigger.contains(document.elementFromPoint(t.left+t.width/2,t.top+t.height/2));
    const announced=message.matches('[role=status][aria-live=polite]')&&message.textContent==='Список заклинаний сохранён';
    const above=Number(getComputedStyle(message).zIndex)>Number(getComputedStyle(document.querySelector('#sync-status')).zIndex);
    return contained&&pass&&announced&&above&&t.width>0&&t.height>0?[]:['check',contained,pass,announced,above];
   }
   const overlaps=box=>t.left<box.right&&t.right>box.left&&t.top<box.bottom&&t.bottom>box.top;
   return [...document.querySelectorAll('.book-toolbar :is(input,select,button,a,summary), [data-book-empty], [data-book-empty] + p, [data-personal-spell] strong')]
    .filter(el=>el.getClientRects().length&&overlaps(el.getBoundingClientRect()))
    .map(el=>(el===document.activeElement?'*':'')+(el.name||el.id||el.tagName));
  });
  if(covered.length){
   console.log(width,font,phase,covered);
   await page.screenshot({path:join(out,[phase,width,font].join('-')+'.png')});
  }
  if(mode!=='observe')assert.deepEqual(covered,[]);
 };
 const inspect=async phase=>{
  await checkNotice(phase);
  await settle(page);
  const info=await name.evaluate(el=>{
   const r=el.getBoundingClientRect();
   const bar=document.querySelector('.bottomnav');
   const limit=bar?.getClientRects().length?bar.getBoundingClientRect().top:innerHeight;
   const hit=el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
   const toast=document.querySelector('#toast').getBoundingClientRect();
   const overlap=el.hasAttribute('data-book-empty')&&[r,el.nextElementSibling.getBoundingClientRect()].some(box=>
    toast.width&&toast.height&&toast.left<box.right&&toast.right>box.left&&toast.top<box.bottom&&toast.bottom>box.top);
   const bottom=el.hasAttribute('data-book-empty')?el.nextElementSibling.getBoundingClientRect().bottom:r.bottom;
   return {visible:hit&&!overlap&&r.top>=-1&&bottom<=limit+1,overlap,top:r.top,bottom,limit};
  });
  if(!empty)await checkCrest(target,phase,width,font);
  const focus=await target.evaluate(el=>document.activeElement===el);
  if(!info.visible||!focus||width===320||width===390)await page.screenshot({path:join(out,[phase,width,font].join('-')+'.png')});
  if(!info.visible||!focus)console.log(width,font,phase,focus,info);
  if(mode!=='observe')assert.ok(info.visible&&focus);
 };
 await inspect('saved');
 if(replay){
  await checkSaveMenu(page,width,font);
  assert.equal(await input.inputValue(),'Fly');
  assert.deepEqual(requests,['/api/spellbook','/api/spellbook']);
  return;
 }
 await page.setViewportSize({width:page.viewportSize().height,height:width});
 await inspect('turned');
 assert.equal(await input.inputValue(),'Fly');
 if(empty){
  await page.keyboard.press('Shift+Tab');
  await settle(page);
  await checkNotice('link');
  assert.ok(await page.locator('.book-cast-link').evaluate(el=>document.activeElement===el));
  await page.keyboard.press('Shift+Tab');
  await settle(page);
  const back=await page.evaluate(()=>{
   const el=document.activeElement,r=el.getBoundingClientRect();
   const limit=document.querySelector('.bottomnav')?.getBoundingClientRect().top||innerHeight;
   return {id:el.id,visible:r.top>=-1&&r.bottom<=limit+1&&el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)),top:r.top,bottom:r.bottom,limit};
  });
  await checkNotice('reset');
  for(const field of ['find','concentration','ritual','level','scope','q']){
   await page.keyboard.press('Shift+Tab');
   await checkNotice(field);
  }
  if(!back.visible||back.id!=='personal-spell-reset')console.log('back',width,font,back);
  if(!back.visible)await page.screenshot({path:join(out,['back',width,font].join('-')+'.png')});
  if(mode!=='observe')assert.ok(back.visible&&back.id==='personal-spell-reset');
  await page.locator('[data-book-scope=known]').press('Enter');
 }
 assert.equal(await cards.getAttribute('data-personal-spell'),id);
 await cards.press('Enter');
 assert.equal(await status.inputValue(),'known');
 assert.deepEqual(requests,['/api/spellbook']);
}
async function checkSearch(page,width,font,cards,requests){
 await cards.first().waitFor();
 const input=page.locator('#personal-spell-search input[name=q]');
 const initial=page.viewportSize();
 const turned={width:initial.height,height:initial.width};
 const summary=page.locator('.personal-book .book-filters summary');
 const touch=scenario==='supplies-touch';
 if(touch){
  if(!await input.isVisible())await summary.tap();
  await input.tap();
 }else{
  if(!await input.isVisible())await summary.press('Enter');
  await summary.press('Tab');
 }
 await page.keyboard.type('Fl');
 const verify=async (control,phase,focused=control)=>{
  await settle(page);
  const info=await control.evaluate(el=>{
   const r=el.getBoundingClientRect();
   const bar=document.querySelector('.bottomnav');
   const limit=bar?.getClientRects().length?bar.getBoundingClientRect().top:innerHeight;
   const hit=el.contains(document.elementFromPoint(r.left+12,r.top+r.height/2));
   return {visible:hit&&r.top>=-1&&r.bottom<=limit+1,focus:document.activeElement===el,top:r.top,limit};
  });
  if(focused!==control)info.focus=await focused.evaluate(el=>document.activeElement===el);
  if(!info.visible||!info.focus||width===390&&phase==='rotated')await page.screenshot({path:join(out,[phase,width,font].join('-')+'.png')});
  if(!info.visible||!info.focus)console.log(width,font,phase,info);
  if(mode!=='observe')assert.ok(info.visible&&info.focus);
 };
 await verify(input,'typing');
 if(scenario.startsWith('supplies')){
  const retry=suppliesRetries.includes(scenario);
  let calls=0,release;
  const gate=new Promise(resolve=>{release=resolve});
  if(retry)await page.route('**/api/inventory',async route=>{
   calls++;
   if(calls===1)return route.fulfill({status:503,json:{error:'Временная ошибка'}});
   await gate;
   if(scenario.endsWith('-fail'))return route.fulfill({status:503,json:{error:'Временная ошибка'}});
   if(scenario==='supplies-empty'){
    const response=await route.fetch();
    const json=await response.json();
    json.entries=[];
    return route.fulfill({response,json});
   }
   await route.continue();
  });
  const cast=page.locator('.book-cast-link');
  if(touch)await cast.tap();
  else await cast.press('Enter');
  const shortcut=page.locator('#play-show-consumables');
  await shortcut.waitFor();
  if(touch){
   if(width===320||width===568||width===412&&initial.height===680){
    await settle(page);
    await page.screenshot({path:join(out,'touch-'+width+'-'+font+'.png')});
   }
   await tapVisible(shortcut);
  }
  else{
   const count=await page.locator('[data-play-spell-scope]').count();
   for(let i=0;i<count+1;i++)await page.keyboard.press('Tab');
   await verify(shortcut,'shortcut');
   await page.keyboard.press('Enter');
  }
  const title=page.locator('#play-consumables-title');
  await verify(title,'supplies');
  await page.setViewportSize(turned);
  await verify(title,'supplies-turned');
  if(retry){
   await page.keyboard.press('Tab');
   const button=page.locator('#play-retry');
   await verify(button,'retry');
   const response=page.waitForRequest('**/api/inventory',{timeout:5000});
   await page.keyboard.press('Enter');
   try{
    await response;
    const root=page.locator('#play-content:focus');
    await root.waitFor();
    if(scenario.startsWith('supplies-scroll')){
     assert.ok(await page.evaluate(()=>scrollY>0));
     await page.evaluate(()=>window.scrollTo(0,0));
     await settle(page);
    }
    if(scenario==='supplies-leave'){
     await page.keyboard.press('Tab');
     await settle(page);
    }
    const previous=await page.locator(':focus').elementHandle();
    if(scenario.endsWith('-fail'))assert.ok(await button.isDisabled());
    release();
    const empty=page.locator('#play-prepare-inventory');
    const result=scenario.endsWith('-fail')?page.locator('#play-retry:enabled'):scenario==='supplies-empty'?empty:page.locator('[data-play-read="item"]').first();
    await result.waitFor();
    await settle(page);
    assert.equal(calls,2);
    assert.deepEqual(requests,[]);
    if(scenario==='supplies-leave'){
     assert.ok(await previous.evaluate(el=>el.id!=='play-content'&&el===document.activeElement));
     return;
    }
    if(scenario.startsWith('supplies-scroll')){
     assert.equal(await root.count(),1);
     assert.equal(await page.evaluate(()=>scrollY),0);
     return;
    }
    if(scenario.endsWith('-fail')||scenario==='supplies-empty')return await verify(result,scenario);
    await verify(title,'recovered');
   }finally{release()}
  }
  const firstRow=page.locator('[data-play-list="items"] .play-item').first();
  await verify(firstRow,'supplies-preview',title);
  if(touch){
   const item=firstRow.locator('[data-play-read="item"]');
   const dialog=page.locator('#dialog[open]');
   await tapVisible(item);
   await dialog.waitFor({timeout:3500});
   await page.setViewportSize(initial);
   await tapVisible(dialog.locator('.dialog-close'));
   await dialog.waitFor({state:'hidden'});
   await verify(item,'touch-return');
   assert.deepEqual(requests,[]);
   return;
  }
  if(!retry&&width===430&&initial.height===750&&!font)await page.screenshot({path:join(out,'supplies-turned.png')});
  await page.keyboard.press('Tab');
  const list=page.locator('[data-play-list="items"]');
  await verify(list,'supplies-list');
  await page.keyboard.press('Tab');
  const item=list.locator('[data-play-read="item"]').first();
  await verify(item,'supplies-item');
  await page.setViewportSize(initial);
  await verify(item,'supplies-back');
  await page.keyboard.press('Tab');
  const spend=list.locator('[data-play-spend]').first();
  await verify(spend,'supplies-spend');
  await page.setViewportSize(turned);
  await verify(spend,'supplies-spend-turned');
  await page.evaluate(()=>window.scrollTo(0,0));
  await settle(page);
  const left=()=>spend.evaluate(el=>document.activeElement===el&&el.getBoundingClientRect().top>innerHeight);
  assert.ok(await left(),'reader did not leave the spend button');
  await page.setViewportSize(initial);
  await settle(page);
  assert.ok(await left(),'rotation returned to the spend button');
  assert.deepEqual(requests,[]);
  return;
 }
 if(scenario==='toolbar'){
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Enter');
  await settle(page);
  await page.keyboard.press('Tab');
  const cast=page.locator('.book-cast-link');
  await verify(cast,'cast');
  await page.setViewportSize(turned);
  await verify(cast,'cast-turned');
  await page.keyboard.press('Shift+Tab');
  await verify(summary,'summary');
  const scopes=page.locator('[data-book-scope]');
  const count=await scopes.count();
  assert.ok(count>0);
  for(let i=count-1;i>=0;i--){
   await page.keyboard.press('Shift+Tab');
   await verify(scopes.nth(i),'scope-'+i);
  }
  await page.setViewportSize(initial);
  await verify(scopes.first(),'scope-restored');
  for(let i=0;i<count+1;i++)await page.keyboard.press('Tab');
  await verify(cast,'cast-return');
  await page.keyboard.press('Enter');
  const entry=page.locator('#play-actions-title:focus, #play-content:focus');
  await entry.waitFor();
  const checkEntry=async phase=>{
   await settle(page);
   assert.equal(await entry.count(),1);
   const target=await entry.getAttribute('id')==='play-content'?page.locator('.play-spell-scopes'):entry;
   await target.waitFor();
   await verify(target,phase,entry);
  };
  await checkEntry('heading');
  if(width===320)await page.screenshot({path:join(out,'casting-entry-'+width+'-'+font+'.png')});
  await page.setViewportSize(turned);
  await checkEntry('heading-turned');
  await page.keyboard.press('Tab');
  const first=page.locator('[data-play-spell-scope]').first();
  await verify(first,'first-control');
  await page.setViewportSize(initial);
  await verify(first,'first-restored');
  if(width===320||width===390){
   await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));
   await settle(page);
   const reading=()=>first.evaluate(el=>document.activeElement===el&&el.getBoundingClientRect().bottom<0);
   assert.ok(await reading(),'reader did not pass the filters');
   await page.setViewportSize(turned);
   await settle(page);
   assert.ok(await reading(),'rotation pulled the reader back to the action filters');
  }
  assert.deepEqual(requests,[]);
  return;
 }
 if(scenario==='toggle'){
  await page.keyboard.press('Shift+Tab');
  await verify(summary,'before-close');
  await page.keyboard.press('Enter');
  assert.equal(await input.isVisible(),false);
  await page.setViewportSize(turned);
  await verify(summary,'closed');
  assert.ok(await summary.evaluate(el=>el.matches(':focus-visible')&&getComputedStyle(el).outlineStyle==='solid'));
  if(width===390&&!font)await page.screenshot({path:join(out,'closed-390-0.png')});
  await page.keyboard.press('Enter');
  await verify(summary,'reopened');
  await page.keyboard.press('Tab');
  await verify(input,'restored-input');
  await input.evaluate(el=>{
   const label=el.closest('label').getBoundingClientRect();
   const bar=document.querySelector('.bottomnav');
   const limit=bar?.getClientRects().length?bar.getBoundingClientRect().top:innerHeight;
   if(label.top < -1||label.bottom>limit+1)throw Error('Search label clipped');
  });
  assert.equal(await input.inputValue(),'Fl');
  // Tab may select the full query. Move to its end before continuing.
  await page.keyboard.press('End');
  await page.keyboard.type('y');
  assert.equal(await input.inputValue(),'Fly');
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Space');
  await settle(page);
  assert.equal(await input.isVisible(),false);
  await cards.last().evaluate(el=>el.scrollIntoView({block:'center'}));
  await settle(page);
  const leftBehind=()=>summary.evaluate(el=>document.activeElement===el&&el.getBoundingClientRect().bottom<0);
  assert.ok(await leftBehind(),'fixture needs a scrollable list');
  await page.setViewportSize(initial);
  await settle(page);
  assert.ok(await leftBehind(),'rotation pulled the reader back to the filters');
  assert.deepEqual(requests,[]);
  return;
 }
 await page.setViewportSize(turned);
 await verify(input,'rotated');
 assert.equal(await input.evaluate(el=>el.selectionStart),2);
 await page.keyboard.type('y');
 assert.equal(await input.inputValue(),'Fly');
 await page.keyboard.press('Tab');
 const scope=page.locator('#personal-spell-search select[name=scope]');
 await verify(scope,'scope');
 await page.setViewportSize(initial);
 await verify(scope,'restored');
 await page.keyboard.press('Shift+Tab');
 await verify(input,'back');
 const fields=page.locator('#personal-spell-search :is(select,button)');
 assert.equal(await fields.count(),6);
 for(let i=0;i<6;i++){
  await page.keyboard.press('Tab');
  await verify(fields.nth(i),'tab-'+i);
 }
 await page.setViewportSize(turned);
 await verify(fields.last(),'reset');
 await page.keyboard.press('Shift+Tab');
 await verify(fields.nth(4),'find');
 await page.keyboard.press('Enter');
 assert.equal(await cards.count(),1);
 assert.deepEqual(requests,[]);
}
async function checkReset(page,width,font,cards,requests){
 await cards.first().waitFor();
 const input=page.locator('#personal-spell-search input[name=q]');
 if(!await input.isVisible())await page.locator('.personal-book .book-filters summary').press('Enter');
 await input.fill('Fly');
 await page.locator('#personal-spell-search select[name=level]').selectOption('9');
 await page.locator('#personal-spell-search button[type=submit]').press('Enter');
 await page.locator('[data-book-empty]').waitFor();
 const reset=page.locator('#personal-spell-reset');
 await reset.press('Enter');
 await settle(page);
 assert.equal(await input.inputValue(),'');
 assert.equal(await page.locator('#personal-spell-search select[name=level]').inputValue(),'');
 assert.equal(await cards.count(),12);
 assert.ok(await reset.evaluate(el=>document.activeElement===el));
 const nav=page.locator('.bottomnav:visible,.sidebar nav:visible');
 const verify=async key=>{
  await settle(page);
  const el=nav.locator('[data-page='+key+'][aria-current=page]');
  await el.waitFor();
  const [info]=await el.evaluateAll(measure);
  const readable=info.visible&&info.named&&info.centered&&info.inside;
  if(width===320&&font===24)await page.screenshot({path:join(out,'selected-'+key+'.png')});
  if(!readable){
   console.log(width,font,key,info);
   await page.screenshot({path:join(out,[key,width,font].join('-')+'.png')});
  }
  if(mode!=='observe')assert.ok(readable);
 };
 await verify('spells');
 await nav.locator('[data-page=library]').tap();
 await verify('library');
 const initial=page.viewportSize();
 await page.setViewportSize({width:initial.height,height:initial.width});
 await verify('library');
 await nav.locator('[data-page=spells]').tap();
 await verify('spells');
 await page.setViewportSize(initial);
 await verify('spells');
 await cards.first().waitFor();
 assert.equal(await cards.count(),12);
 assert.deepEqual(requests,[]);
}
async function tapVisible(control){
 const page=control.page();
 await settle(page);
 const center=await control.evaluate(el=>{
  const r=el.getBoundingClientRect();
  const x=r.left+r.width/2,y=r.top+r.height/2;
  return {x,y,hit:el.contains(document.elementFromPoint(x,y))};
 });
 assert.ok(center.hit,`covered tap target ${control} at ${JSON.stringify(center)} in ${JSON.stringify(page.viewportSize())}`);
 await page.touchscreen.tap(center.x,center.y);
}
async function checkCastingLoad(page,requests){
 const touch=scenario==='casting-items-touch';
 const inventory=scenario.startsWith('casting-items');
 const endpoint=inventory?'**/api/inventory':'**/api/spellbook';
 let release;
 const pending=new Promise(resolve=>{release=resolve});
 await page.route('**/api/workspace',async route=>{
  const response=await route.fetch();
  const json=await response.json();
  if(inventory)delete json.inventory;
  else delete json.spellbook;
  await route.fulfill({response,json});
 });
 await page.goto(origin+'/#spells');
 await page.locator('[data-personal-spell]').first().waitFor();
 let calls=0;
 const retry=scenario==='casting-retry';
 await page.route(endpoint,async route=>{
  calls++;
  if(retry&&calls===1)return route.fulfill({status:503,json:{error:'Временная ошибка'}});
  await pending;
  await route.continue();
 });
 const reading=page.waitForRequest(endpoint,{timeout:5000});
 const cast=page.locator('.book-cast-link');
 if(touch)await cast.tap();
 else await cast.press('Enter');
 await reading;
 try{
  const entry=page.locator('#play-actions-title:focus, #play-content:focus');
  await entry.waitFor();
  if(retry){
   await page.locator('#play-retry:enabled').waitFor();
   // Consumables may still be available before the failed book.
   for(let i=0;i<8&&!await page.locator('#play-retry:focus').count();i++){
    await page.keyboard.press('Tab');
    await settle(page);
   }
   const button=page.locator('#play-retry:focus');
   assert.equal(await button.count(),1);
   assert.ok(await button.evaluate(el=>{
    const r=el.getBoundingClientRect();
    const bar=document.querySelector('.bottomnav');
    const limit=bar?.getClientRects().length?bar.getBoundingClientRect().top:innerHeight;
    return r.top>=0&&r.bottom<=limit+1&&el.contains(document.elementFromPoint(r.left+10,r.top+r.height/2));
   }));
   release();
   await page.keyboard.press('Enter');
   await page.locator('.play-spell-scopes').waitFor();
   assert.equal(calls,2);
   assert.deepEqual(requests,[]);
   return;
  }
  if(inventory){
   await page.locator('.play-spell-scopes').waitFor();
   assert.equal(await page.locator('#play-show-consumables').count(),0);
  }else{
   await page.locator('[data-play-section="items"] [data-play-read="item"]').first().waitFor();
   assert.equal(await page.locator('.play-spell-scopes').count(),0);
  }
  const scrolled=scenario.endsWith('-scroll');
  let scrollY;
  if(scrolled){
   await settle(page);
   const start=await page.evaluate(()=>window.scrollY);
   await page.evaluate(()=>window.scrollBy(0,window.scrollY>=24?-24:24));
   await settle(page);
   scrollY=await page.evaluate(()=>window.scrollY);
   assert.ok(Math.abs(start-scrollY)>=20,'test requires a manual scroll before the response');
  }
  if(scenario==='casting-items-pan'){
   const strip=page.locator('[data-play-list="scopes"]');
   await strip.evaluate(el=>{el.scrollLeft=el.scrollWidth});
   await settle(page);
   const before=await strip.evaluate(el=>({left:el.scrollLeft,width:el.clientWidth}));
   assert.ok(before.left>20);
   release();
   await page.locator('#play-show-consumables').waitFor();
   await settle(page);
   assert.deepEqual(await strip.evaluate(el=>({left:el.scrollLeft,width:el.clientWidth})),before);
   assert.equal(await entry.count(),1);
   assert.equal(calls,1);
   assert.deepEqual(requests,[]);
   return;
  }
  if(scenario==='casting-items-focus'){
   const last=page.locator('[data-play-spell-scope]').last();
   for(let i=0;i<8&&!await last.evaluate(el=>document.activeElement===el);i++)await page.keyboard.press('Tab');
   await settle(page);
   assert.ok(await last.evaluate(el=>document.activeElement===el));
   release();
   await page.locator('#play-show-consumables').waitFor();
   await settle(page);
   const edges=await last.evaluate(el=>{
    const row=el.parentElement.getBoundingClientRect(),r=el.getBoundingClientRect();
    return {focus:document.activeElement===el,left:r.left-row.left,right:row.right-r.right};
   });
   assert.ok(edges.focus&&edges.left>=-1&&edges.right>=-1,JSON.stringify(edges));
   assert.equal(calls,1);
   assert.deepEqual(requests,[]);
   return;
  }
  const leave=scenario==='casting-load';
  if(leave)await page.keyboard.press('Shift+Tab');
  const previous=await page.locator(':focus').elementHandle();
  if(leave)assert.ok(await previous.evaluate(el=>!el.matches('#play-actions-title,#play-content,body')));
  release();
  await page.locator('#play-show-consumables').waitFor();
  await settle(page);
  assert.ok(await previous.evaluate(el=>document.activeElement===el),'late book response moved focus');
  if(scenario==='casting-wrap'&&page.viewportSize().width===430)await page.screenshot({path:join(out,'wrap-'+page.viewportSize().height+'.png')});
  if(scrolled)assert.equal(await page.evaluate(()=>window.scrollY),scrollY,'book response undid a manual scroll');
  else if(!leave)assert.ok(await entry.evaluate(el=>{
   const target=document.querySelector('#play-content .play-spell-scopes');
   const r=target.getBoundingClientRect();
   const heading=el.getBoundingClientRect();
   const bar=document.querySelector('.bottomnav');
   const limit=bar?.getClientRects().length?bar.getBoundingClientRect().top:innerHeight;
   return heading.top>=-1&&r.height>1&&r.top>=-1&&r.bottom<=limit+1;
  }));
  if(touch){
   await tapVisible(page.locator('#play-show-consumables'));
   await page.locator('#play-consumables-title:focus').waitFor({timeout:3000});
  }
  assert.equal(calls,1);
  assert.deepEqual(requests,[]);
 }finally{release()}
}
async function checkRetry(page,width,font,requests){
 // Use the supported workspace response without an embedded spellbook.
 let calls=0,release;
 const pending=new Promise(resolve=>{release=resolve});
 await page.route('**/api/workspace',async route=>{
  const response=await route.fetch();
  const json=await response.json();
  delete json.spellbook;
  await route.fulfill({response,json});
 });
 await page.route('**/api/spellbook',async route=>{
  if(++calls===1)return route.fulfill({status:503,json:{error:'Временная ошибка'}});
  await pending;
  await route.continue();
 });
 await page.goto(origin+'/#spells');
 const retry=page.locator('#personal-spell-retry');
 try{
  await retry.press('Enter');
  await page.keyboard.press('Enter');
  await page.setViewportSize({width:page.viewportSize().height,height:width});
  await settle(page);
 }finally{release()}
 const first=page.locator('#personal-spell-results [data-personal-spell]').first();
 await first.waitFor();
 await settle(page);
 const visible=await first.evaluate(button=>{
  const el=button.querySelector('strong'),r=el.getBoundingClientRect();
  const nav=document.querySelector('.bottomnav');
  const limit=nav?.getClientRects().length?nav.getBoundingClientRect().top:innerHeight;
  return document.activeElement===button&&r.top>=0&&r.bottom<=limit&&el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
 });
 if(!visible||width===390)await page.screenshot({path:join(out,width+'-'+font+'.png')});
 await checkCrest(first,'retry',width,font);
 assert.ok(visible);
 assert.equal(calls,2);
 assert.deepEqual(requests,[]);
}
async function checkWandUndo(page,{requests,counts,revision,before,mutationId,width,height,font}){
 await page.locator('#dialog .dialog-close').tap();
 await page.locator('#session-menu-trigger').tap();
 await page.locator('#sync-history-chip').tap();
 const row=page.locator('[data-history-entry="saved:'+mutationId+'"]');
 const undo=row.locator('[data-resource-undo]');
 await undo.waitFor();
 assert.match(await row.innerText(),/экземпляр №\u00a02/);
 await undo.focus();
 for(const size of [{width,height},{width:height,height:width}]){
  await page.setViewportSize(size);
  await settle(page);
  if(width===320&&font)await page.screenshot({path:join(out,'after-'+size.width+'.png')});
  assert.equal((await undo.innerText()).replace(/\s+/g,' '),'Отменить · Палочка секретов № 2');
  assert.ok(await undo.evaluate(el=>{
   const r=el.getBoundingClientRect();
   return document.activeElement===el&&el.scrollWidth<=el.clientWidth+1&&el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
  }),JSON.stringify({size,font}));
 }
 await page.setViewportSize({width,height});
 await settle(page);
 const path='/api/resources/undo';
 const lost=scenario==='prepare-wands-undo-twice'?2:1;
 const writes=[];
 await page.route(origin+path,async route=>{
  writes.push(route.request().postDataJSON());
  if(writes.length>lost)return route.continue();
  const saved=await route.fetch();
  assert.ok(saved.ok());
  await route.abort('failed');
 });
 await undo.press('Enter');
 await row.getByRole('button',{name:'Повторить отмену · Палочка секретов № 2',exact:true}).waitFor();
 assert.equal((await undo.innerText()).replace(/\s+/g,' '),'Повторить отмену · Палочка секретов № 2');
 assert.equal(writes.length,1);
 assert.equal(writes[0].targetMutationId,mutationId);
 assert.deepEqual(await counts(),[0,2]);
 assert.equal(await revision(),before+2);
 for(const phase of ['open','rotate']){
  if(phase==='rotate')await page.setViewportSize({width:height,height:width});
  await settle(page);
  if(width===320&&font)await page.screenshot({path:join(out,'wand-retry-'+phase+'.png')});
  const visible=await undo.evaluate(el=>{
   const r=el.getBoundingClientRect(),panel=el.closest('dialog').getBoundingClientRect();
   return {focus:document.activeElement===el,hit:el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)),
    top:r.top-panel.top,bottom:panel.bottom-r.bottom,left:r.left-panel.left,right:panel.right-r.right};
  });
  assert.ok(visible.focus&&visible.hit&&Math.min(visible.top,visible.bottom,visible.left,visible.right)>=-1,
   JSON.stringify({phase,width,height,font,visible}));
 }
 if(lost===2){
  await Promise.all([
   page.waitForEvent('requestfailed',{predicate:r=>r.url()===origin+path}),
   page.keyboard.press('Enter')
  ]);
  await page.locator('#sync-status[data-status=pending]').waitFor();
  await settle(page);
  assert.equal(writes.length,2);
  assert.equal(await revision(),before+2);
  assert.deepEqual(await counts(),[0,2]);
  assert.equal((await undo.innerText()).replace(/\s+/g,' '),'Повторить отмену · Палочка секретов № 2');
  assert.ok(await undo.isEnabled());
  assert.ok(await undo.evaluate(el=>{
   const r=el.getBoundingClientRect();
   return document.activeElement===el&&el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
  }),'second retry visible');
 }
 const [response]=await Promise.all([page.waitForResponse(origin+path),page.keyboard.press('Enter')]);
 assert.ok(response.ok());
 await page.locator('#sync-status[data-state=ready]').waitFor();
 await undo.waitFor({state:'detached'});
 assert.deepEqual(writes,Array(lost+1).fill(writes[0]));
 assert.deepEqual(requests.slice(5),Array(lost+1).fill(path));
 await page.reload();
 await page.locator('#sync-status[data-state=ready]').waitFor();
 assert.deepEqual(await counts(),[0,2]);
 assert.equal(await revision(),before+2);
}

const wandUndoRetries=['prepare-wands-undo','prepare-wands-undo-twice'];
const wandRetries=['prepare-wands-leave','prepare-wands-queued-undo','prepare-wands-reload','prepare-wands-manual',...wandUndoRetries];
async function checkRestoredHistory(page,{writes,width,height,font}){
 assert.equal(await page.locator('body').getAttribute('data-page'),'hero');
  await page.locator('#session-menu-trigger').press('Enter');
 await page.locator('#sync-history-chip').press('Enter');
 await page.locator('#history-view').waitFor();
 await settle(page);
 const [inverse,original]=[2,0].map(i=>page.locator('[data-history-entry="saved:'+writes[i].mutationId+'"]'));
 assert.equal(await page.locator('[data-history-entry^="queued:"]').count(),0);
 for(const [row,delta] of [[inverse,'1 → 2'],[original,'2 → 1']]){
  assert.equal(await row.count(),1);
  assert.ok((await row.innerText()).includes('экземпляр №\u00a02: '+delta));
  assert.equal(await row.locator('button').count(),0);
 }
 const focused=async row=>{
  await settle(page);
  assert.ok(await row.evaluate(el=>{
   const title=el.querySelector('strong').getBoundingClientRect();
   const panel=el.closest('dialog').getBoundingClientRect();
   return document.activeElement===el&&title.top>=panel.top-1&&title.bottom<=panel.bottom+1;
  }),JSON.stringify({width,height,font}));
 };
 for(const key of ['Tab','Tab','Tab'])await page.keyboard.press(key);
 await focused(inverse);
 if(width===320&&font)await page.screenshot({path:join(out,'latest.png')});
 await page.keyboard.press('ArrowDown');
 await focused(original);
 await page.keyboard.press('ArrowUp');
 await focused(inverse);
 await page.keyboard.press('Tab');
 assert.ok(await page.locator('[data-resource-undo]:focus').count(),'next available undo');
 await page.keyboard.press('Shift+Tab');
 await focused(inverse);
 await page.keyboard.press('Shift+Tab');
 await page.keyboard.press('Shift+Tab');
 const scope=page.locator('#history-scope');
 assert.ok(await scope.evaluate(el=>document.activeElement===el),'scope focus');
 await page.keyboard.press('Enter');
 await page.getByRole('button',{name:'Только текущая сессия'}).waitFor();
 assert.ok(await scope.evaluate(el=>document.activeElement===el),'scope restored');
 await page.keyboard.press('Tab');
 await page.keyboard.press('Tab');
 await focused(inverse);
 await page.keyboard.press('Escape');
 await page.locator('#dialog').waitFor({state:'hidden'});
}

async function checkWandRetry(page,{requests,width,height,font,button,unit,amount,play,counts}){
 const leave=scenario==='prepare-wands-leave';
 const queuedUndo=leave||scenario==='prepare-wands-queued-undo';
 const replay=queuedUndo?Promise.withResolvers():null;
 const manual=scenario==='prepare-wands-manual';
 const path=manual?'/api/inventory/charges':'/api/resources/change';
 const writes=[];
 const revision=async()=>(await (await page.request.get(origin+'/api/workspace')).json()).revision;
 const before=await revision();
 await page.route(origin+path,async route=>{
  writes.push(route.request().postDataJSON());
  if(queuedUndo&&writes.length===2)await replay.promise;
  if(writes.length>1&&!(queuedUndo&&writes.length===3))return route.continue();
  const saved=await route.fetch();
  assert.ok(saved.ok());
  await route.abort('failed');
 });
 await button.tap();
 await unit.selectOption('1');
 await page.locator('#charges-operation').selectOption(manual?'set':'spend');
 await amount.fill('1');
 await page.locator('#charges-form [type=submit]').tap();
 await page.locator(manual?'#sync-status[data-status=pending]':'#sync-status[data-status=resource-pending][data-state=problem]').waitFor();
 assert.deepEqual(await counts(),[0,1]);
 assert.equal(await revision(),before+1);
 assert.ok(writes[0].mutationId);
 if(manual){
  assert.equal(writes[0].unit,1);
  assert.equal(writes[0].operation,'set');
  assert.equal(writes[0].amount,1);
 }else{
  assert.equal(writes[0].resource.unit,1);
  assert.equal(writes[0].delta,-1);
 }
 if(queuedUndo){
  // The server already spent the charge. The browser only knows the local queue.
  await page.locator('#session-menu-trigger').tap();
  await page.locator('#sync-history-chip').tap();
  const undo=page.locator('[data-queued-undo="'+writes[0].mutationId+'"]');
  assert.equal((await undo.innerText()).replace(/\s+/g,' '),'Отменить · Палочка секретов № 2');
  await undo.focus();
  await page.setViewportSize({width,height});
  await settle(page);
  assert.ok(await undo.evaluate(el=>document.activeElement===el),'queued undo focus');
  const failure=page.waitForEvent('requestfailed',{predicate:req=>req.url()===origin+path});
  const retry=page.waitForRequest(origin+path);
  try{
   await page.keyboard.press('Enter');
   await retry;
   assert.ok(await page.locator('#history-scope').isDisabled());
   assert.ok(await page.locator('#history-refresh').isDisabled());
   if(leave){
    await page.keyboard.press('Escape');
    await page.locator('#dialog').waitFor({state:'hidden'});
    await page.locator('nav:visible [data-page="hero"]:visible').first().tap();
    await page.locator('body[data-page="hero"]').waitFor();
   }
  }finally{replay.resolve();}
  await failure;
  await page.locator('#sync-status[data-status=resource-pending][data-state=problem]').waitFor();
  assert.equal(writes.length,3);
  assert.deepEqual(writes[1],writes[0]);
  assert.equal(writes[2].targetMutationId,writes[0].mutationId);
  assert.notEqual(writes[2].mutationId,writes[0].mutationId);
  assert.equal(writes[2].resource.unit,1);
  assert.equal(writes[2].delta,1);
  if(leave){
   await settle(page);
   assert.equal(await page.locator('dialog[open]').count(),0);
   assert.equal(await page.locator('body').getAttribute('data-page'),'hero');
  }else{
   const inverse=page.locator('[data-history-entry="queued:'+writes[2].mutationId+'"]');
   await inverse.waitFor();
   assert.ok(await page.locator('#history-scope').isEnabled());
   assert.ok(await page.locator('#history-refresh').isEnabled());
   await settle(page);
   assert.equal(await page.locator('[data-history-entry^="queued:"]').count(),1);
   assert.match(await inverse.innerText(),/Отмена · Палочка секретов · экземпляр №\u00a02: 1 → 2/);
   assert.equal(await page.locator('[data-queued-undo]').count(),0);
   assert.ok(await inverse.evaluate(el=>{
    const title=el.querySelector('strong').getBoundingClientRect();
    const panel=el.closest('dialog').getBoundingClientRect();
    return document.activeElement===el&&title.top>=panel.top-1&&title.bottom<=panel.bottom+1;
   }),'inverse focus and heading');
  }
  assert.deepEqual(await counts(),[0,2]);
  assert.equal(await revision(),before+2);
  await page.reload();
  await page.locator('#sync-status[data-state=ready]').waitFor();
  assert.deepEqual(writes,[writes[0],writes[0],writes[2],writes[2]]);
  if(leave)await checkRestoredHistory(page,{writes,width,height,font});
  assert.deepEqual(requests.slice(3),Array(4).fill(path));
  assert.deepEqual(await counts(),[0,2]);
  assert.equal(await revision(),before+2);
  return;
 }
 await page.setViewportSize({width,height});
 if(manual){
  await page.reload();
  await page.locator('#sync-status[data-status=pending]').waitFor();
  assert.equal(writes.length,1);
 }
 const menu=page.locator('#session-menu-trigger');
 const focused=el=>{
  const r=el.getBoundingClientRect();
  return document.activeElement===el&&el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
 };
 if(manual){
  await menu.press('Enter');
  await page.keyboard.press('Tab');
  await settle(page);
  await page.setViewportSize({width:height,height:width});
  await settle(page);
  assert.ok(await page.locator('#sync-retry').evaluate(focused),'retry visible from keyboard');
 }
 const [response]=await Promise.all([
  page.waitForResponse(origin+path),
  manual?page.keyboard.press('Enter'):page.reload()
 ]);
 assert.ok(response.ok());
 await page.locator('#sync-status[data-state=ready]').waitFor();
 assert.deepEqual(writes,[writes[0],writes[0]]);
 assert.deepEqual(requests.slice(3),[path,path]);
 assert.deepEqual(await counts(),[0,1]);
 assert.equal(await revision(),before+1);
 if(manual){
  await settle(page);
  assert.ok(await menu.evaluate(focused),'focus returns to menu');
  await page.reload();
  await page.locator('#sync-status[data-state=ready]').waitFor();
 }
 await play.tap();
 await button.tap();
 assert.match(await unit.locator('option').first().innerText(),/0\s*\//);
 assert.match(await unit.locator('option').last().innerText(),/№ 2 · 1 \/ 3/);
 if(wandUndoRetries.includes(scenario))await checkWandUndo(page,{requests,counts,revision,before,mutationId:writes[0].mutationId,width,height,font});
}

async function checkEqualCharges(page,{button,unit,amount,counts,width,height,requests}){
 const ids=[];
 const inventoryCharge=page.locator('#inventory-page [data-inventory-charges]');
 for(const index of [0,1]){
  if(index===0)await button.tap();
  else await page.keyboard.press('Enter');
  await unit.selectOption(String(index));
  await page.locator('#charges-operation').selectOption('spend');
  await amount.fill('1');
  const [response]=await Promise.all([
   page.waitForResponse(origin+'/api/resources/change'),
   page.locator('#charges-form [type=submit]').tap()
  ]);
  assert.ok(response.ok());
  const {mutationId,resource}=response.request().postDataJSON();
  assert.equal(resource.unit,index);
  ids.push(mutationId);
  await page.locator('#sync-status[data-state=ready]').waitFor();
  assert.deepEqual(await counts(),[1,index?1:2]);
  await inventoryCharge.waitFor();
  await settle(page);
  assert.ok(await inventoryCharge.evaluate(el=>document.activeElement===el),'inventory charge focus');
 }
 assert.notEqual(ids[0],ids[1]);
 await page.locator('#session-menu-trigger').tap();
 await page.locator('#sync-history-chip').tap();
 const buttons=ids.map(id=>page.locator('[data-history-entry="saved:'+id+'"] [data-resource-undo]'));
 for(const [index,undo] of buttons.entries()){
  assert.equal((await undo.innerText()).replace(/\s+/g,' '),'Отменить · Палочка секретов № '+(index+1));
 }
 await buttons[1].focus();
 await page.keyboard.press('Tab');
 await page.setViewportSize({width,height});
 await settle(page);
 assert.ok(await buttons[0].evaluate(el=>document.activeElement===el),'older change focused');
 const [undo]=await Promise.all([
  page.waitForResponse(origin+'/api/resources/undo'),page.keyboard.press('Enter')
 ]);
 assert.ok(undo.ok());
 assert.equal(undo.request().postDataJSON().targetMutationId,ids[0]);
 await page.locator('#sync-status[data-state=ready]').waitFor();
 await page.reload();
 await page.locator('#sync-status[data-state=ready]').waitFor();
 assert.deepEqual(await counts(),[2,1]);
 assert.deepEqual(requests.slice(3),['/api/resources/change','/api/resources/change','/api/resources/undo']);
}

async function checkWandPair(page,requests,width,height,font){
 const equal=scenario==='prepare-wands-history',first=equal?2:0;
 const id='srd51:2014:item:wand-of-secrets';
 const counts=async()=>{
  const {entries}=await (await page.request.get(origin+'/api/inventory')).json();
  assert.equal(entries.length,1);
  assert.equal(entries[0].catalogId,id);
  assert.equal(entries[0].quantity,2);
  return entries[0].chargeCounts??[null,null];
 };
 const play=page.locator('nav:visible [data-page="play"]:visible').first();
 const button=page.locator('[data-play-list="items"] [data-play-charges]');
 const unit=page.locator('#charges-unit'),amount=page.locator('#charges-amount');
 await page.locator('#inventory-page [data-inventory-charges]').first().waitFor();
 assert.deepEqual(await counts(),[null,null]);
 for(const index of [0,1]){
  await play.tap();
  await button.waitFor();
  assert.match(await button.getAttribute('aria-label'),/^Указать заряды/);
  await button.tap();
  await unit.waitFor();
  assert.equal(await unit.locator('option').count(),2);
  if(index){
   assert.ok((await unit.locator('option').first().innerText()).includes('№ 1 · '+first+' / 3'));
   assert.match(await unit.locator('option').last().innerText(),/№ 2 · \? \/ 3/);
   assert.match(await page.locator('#charges-help').innerText(),/остаток неизвестен/);
   await unit.selectOption('1');
  }
  for(const field of [unit,page.locator('#charges-operation')]){
   const fits=await field.evaluate(select=>{
    const css=getComputedStyle(select),ctx=document.createElement('canvas').getContext('2d');
    ctx.font=css.fontWeight+' '+css.fontSize+' '+css.fontFamily;
    const available=select.clientWidth-parseFloat(css.paddingLeft)-parseFloat(css.paddingRight)-20;
    return Array.from(select.options,o=>o.text).filter(text=>ctx.measureText(text).width>available);
   });
   assert.deepEqual(fits,[]);
  }
  await page.locator('#charges-operation').selectOption('set');
  const value=index?'2':String(first);
  await amount.fill(value);
  await page.setViewportSize(index?{width:height,height:width}:{width,height});
  await settle(page);
  assert.equal(await unit.inputValue(),String(index));
  assert.equal(await amount.inputValue(),value);
  if(width===320&&font)await page.screenshot({path:join(out,'wand-'+index+'.png')});
  await page.locator('#charges-form [type=submit]').tap();
  await page.locator('#dialog').waitFor({state:'hidden'});
  // The dialog closes before the response clears the saved draft.
  await page.locator('#sync-status[data-state=ready]').waitFor();
  assert.deepEqual(await counts(),[first,index?2:null]);
  await page.reload();
  await page.locator('#sync-status[data-state=ready]').waitFor();
  assert.deepEqual(await counts(),[first,index?2:null]);
 }
 await play.tap();
 await button.waitFor();
 assert.match(await button.getAttribute('aria-label'),/^Заряды/);
 assert.deepEqual(requests,['/api/inventory','/api/inventory/charges','/api/inventory/charges']);
 if(equal)return checkEqualCharges(page,{button,unit,amount,counts,width,height,requests});
 if(wandRetries.includes(scenario)){
  return checkWandRetry(page,{requests,width,height,font,button,unit,amount,play,counts});
 }
 const keyboard=scenario==='prepare-wands-keys';
 if(!keyboard&&scenario!=='prepare-wands-cycle')return;
 const operation=page.locator('#charges-operation');
 for(const [action,expected] of [['spend',1],['recover',2],['unknown',null]]){
  const unknown=expected===null;
  if(keyboard){
   await button.press('Enter');
   await unit.waitFor();
   await settle(page);
   await page.keyboard.press('Tab');
   if(await page.locator('#charges-back:focus').count())await page.keyboard.press('Tab');
   assert.ok(await unit.evaluate(el=>document.activeElement===el),'unit focus');
   await page.keyboard.press('End');
   assert.equal(await unit.inputValue(),'1');
   await page.keyboard.press('Tab');
   assert.ok(await operation.evaluate(el=>document.activeElement===el),'operation focus');
   await page.keyboard.press('Home');
   for(let i=0;i<['set','spend','recover','unknown'].indexOf(action);i++)await page.keyboard.press('ArrowDown');
   assert.equal(await operation.inputValue(),action);
   await page.keyboard.press('Tab');
   if(!unknown){
    assert.ok(await amount.evaluate(el=>document.activeElement===el),'amount focus');
    await page.keyboard.press('Control+a');
    await page.keyboard.press('1');
    await page.keyboard.press('Tab');
   }
   assert.ok(await page.locator('#charges-form [type=submit]:focus').count(),'save focus');
  }else{
   await button.tap();
   await unit.selectOption('1');
   await operation.selectOption(action);
   if(!unknown)await amount.fill('1');
  }
  assert.equal(await amount.isDisabled(),unknown);
  const preview=await page.locator('#charges-preview').innerText();
  assert.ok(preview.includes('№ 2 · '+(unknown?'остаток неизвестен':expected+' / 3')),preview);
  const path=unknown?'/api/inventory/charges':'/api/resources/change';
  const ack=page.waitForResponse(origin+path);
  if(keyboard)await page.keyboard.press('Enter');
  else await page.locator('#charges-form [type=submit]').tap();
  const response=await ack;
  assert.ok(response.ok());
  const body=response.request().postDataJSON();
  assert.equal(unknown?body.unit:body.resource.unit,1);
  await page.locator('#sync-status[data-state=ready]').waitFor();
  assert.deepEqual(await counts(),[0,expected]);
  await page.reload();
  await page.locator('#sync-status[data-state=ready]').waitFor();
  await play.tap();
  await button.waitFor();
  assert.deepEqual(await counts(),[0,expected]);
  assert.match(await button.getAttribute('aria-label'),unknown?/^Указать заряды/:/^Заряды/);
 }
 assert.deepEqual(requests.slice(3),['/api/resources/change','/api/resources/change','/api/inventory/charges']);
 await button.tap();
 await unit.selectOption('1');
 await operation.selectOption('spend');
 await amount.fill('1');
 assert.match(await page.locator('#charges-preview').innerText(),/Сначала укажи текущий остаток/);
 await page.locator('.dialog-close').tap();
 assert.equal(requests.length,6);
 assert.deepEqual(await counts(),[0,null]);
}
async function checkPrepareItems(page,width,font,requests){
 const touch=scenario!=='prepare-keys';
 await page.locator('[data-personal-spell]').first().waitFor();
 const cast=page.locator('.book-cast-link');
 if(touch)await cast.tap();else await cast.press('Enter');
 const shortcut=page.locator('#play-show-consumables');
 await shortcut.waitFor();
 if(touch)await tapVisible(shortcut);else await shortcut.press('Enter');
 const prepare=page.locator('#play-prepare-inventory:focus');
 await prepare.waitFor();
 if(touch)await tapVisible(prepare);else await page.keyboard.press('Enter');
 await page.locator('#inventory-page').waitFor();
 await settle(page);
 const active=await page.evaluate(()=>document.activeElement.id);
 if(width===320||active!=='inventory-add-item')await page.screenshot({path:join(out,'prepare-'+width+'-'+font+'.png')});
 if(scenario==='prepare-read'){
  assert.equal(await page.locator('#inventory-add-item:enabled').count(),0);
  assert.equal(active,'inventory-catalog');
  await tapVisible(page.locator('#inventory-catalog'));
  await page.locator('body[data-page="library"]').waitFor();
  assert.deepEqual(requests,[]);
  return;
 }
 assert.equal(active,'inventory-add-item');
 const add=page.locator('#inventory-add-item');
 if(touch)await tapVisible(add);else await page.keyboard.press('Enter');
 const picker=page.locator('#inventory-picker');
 await picker.waitFor();
 await page.locator('#inventory-picker-results [data-pick-entry]').first().waitFor();
 const {height}=page.viewportSize();
 await page.setViewportSize({width:height,height:width});
 await settle(page);
 if(touch)await tapVisible(page.locator('#dialog .dialog-close'));
 else await page.keyboard.press('Escape');
 await picker.waitFor({state:'hidden'});
 await settle(page);
 assert.ok(await add.evaluate(el=>document.activeElement===el));
 assert.deepEqual(requests,[]);
 const position=await add.evaluate(el=>{
  const r=el.getBoundingClientRect();
  const bar=document.querySelector('.bottomnav');
  const limit=bar?.getClientRects().length?bar.getBoundingClientRect().top:innerHeight;
  return {top:r.top,bottom:r.bottom,limit,hit:el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2))};
 });
 if(width===320&&scenario==='prepare-keys')await page.screenshot({path:join(out,'return-'+width+'-'+font+'.png')});
 if(!position.hit||position.top<0||position.bottom>position.limit+1){
  await page.screenshot({path:join(out,'return-'+width+'-'+font+'.png')});
  assert.fail(JSON.stringify(position));
 }
 const lost=scenario==='prepare-lost';
 const wands=['prepare-wands','prepare-wands-history','prepare-wands-cycle','prepare-wands-keys',...wandRetries].includes(scenario);
 if(!lost&&!wands&&scenario!=='prepare-add')return;
 await tapVisible(add);
 const query=page.locator('#inventory-picker-query');
 const name=wands?'Wand of Secrets':'Potion of Healing';
 await query.fill(name);
 const choice=page.locator('#inventory-picker-results article').filter({hasText:name}).first();
 await choice.locator('[data-pick-add]').tap();
 const quantity=page.locator('#inventory-quantity');
 await quantity.fill('2');
 const writes=[];
 if(lost)await page.route('**/api/inventory',async route=>{
  if(route.request().method()!=='POST')return route.continue();
  writes.push(route.request().postDataJSON());
  if(writes.length>1)return route.continue();
  const response=await route.fetch();
  assert.ok(response.ok());
  await route.abort('failed');
 });
 const save=page.locator('#inventory-add-save');
 await save.tap();
 if(lost){
  await page.locator('#inventory-add-save[data-catalog-save="retry"]').waitFor();
  assert.ok(await quantity.isDisabled());
  await page.setViewportSize({width,height});
  await settle(page);
  await tapVisible(save);
 }
 await page.locator('#dialog').waitFor({state:'hidden'});
 if(wands)return await checkWandPair(page,requests,width,height,font);
 await page.locator('#inventory-page').getByText('Зелье лечения',{exact:true}).first().waitFor();
 await page.locator('nav:visible [data-page="play"]:visible').first().tap();
 const list=page.locator('[data-play-list="items"] .play-item');
 await list.first().waitFor();
 assert.equal(await list.count(),1);
 assert.match(await list.innerText(),/Зелье лечения/);
 assert.match(await list.innerText(),/×\s*2/);
 await page.reload();
 await list.first().waitFor();
 assert.equal(await list.count(),1);
 assert.match(await list.innerText(),/Зелье лечения/);
 assert.match(await list.innerText(),/×\s*2/);
 assert.deepEqual(requests,lost?['/api/inventory','/api/inventory']:['/api/inventory']);
 if(lost){
  assert.equal(writes.length,2);
  assert.deepEqual(writes[1],writes[0]);
 }
}
async function check(page,width,font){
 const preparing=scenario?.startsWith('prepare-');
 const fixture=createQuickAccessFixture({wizardBook:true,healingPotions:!preparing});
 const requests=[];
 try{
  await new Promise((ok,fail)=>{fixture.server.once('error',fail);fixture.server.listen(4337,'127.0.0.1',ok)});
  page.on('request',req=>{if(req.method()==='POST')requests.push(new URL(req.url()).pathname)});
  if(scenario?.startsWith('casting-'))return await checkCastingLoad(page,requests);
  if(scenario==='retry')return await checkRetry(page,width,font,requests);
  if(scenario==='prepare-read')await page.route('**/api/workspace',async route=>{
   const response=await route.fetch();
   const json=await response.json();
   json.permissions={mode:'individual',role:'player',character:false,shared:false,manageCampaign:false,
    catalog:false,newCampaign:false,select:false,import:false,history:false,export:false,members:false};
   await route.fulfill({response,json});
  });
  if(suppliesRetries.includes(scenario))await page.route('**/api/workspace',async route=>{
   const response=await route.fetch();
   const json=await response.json();
   delete json.inventory;
   await route.fulfill({response,json});
  });
  await page.goto(origin+'/#spells');
  if(preparing)return await checkPrepareItems(page,width,font,requests);
  const next=page.locator('#personal-spell-next:enabled');
  const results=page.locator('#personal-spell-results');
  const cards=results.locator('[data-personal-spell]');
  if(scenario==='reset')return await checkReset(page,width,font,cards,requests);
  if(['search','toggle','toolbar','supplies','supplies-touch',...suppliesRetries].includes(scenario))return await checkSearch(page,width,font,cards,requests);
  if(scenario)return await checkReturn(page,width,font,requests,results,cards);
  await next.press('Enter');
  assert.equal(await cards.count(),1);
  const id=await cards.getAttribute('data-personal-spell');
  await cards.press('Enter');
  await page.locator('#spellbook-status').selectOption('known');
  await page.locator('#spellbook-save').press('Enter');
  await page.locator('#dialog').waitFor({state:'hidden'});
  await page.locator('#sync-status[data-status=ready]').waitFor();
  await settle(page);
  assert.equal(await page.locator('[data-book-scope][aria-pressed=true]').getAttribute('data-book-scope'),'prepared');
  await results.getByText('Найдено: 12',{exact:true}).waitFor();
  assert.equal(await cards.count(),12);
  assert.equal(await results.locator('.map-pagination').count(),0);
  await settle(page);
  // Removing the sole card on page two returns to the preceding spell (49613b50).
  const inspect=(card=cards.last())=>card.evaluate(el=>{
   const name=el.querySelector('strong'),r=name.getBoundingClientRect();
   const active=document.activeElement;
   return {active:active.id||active.tagName,focused:active===el,visible:r.top>=-1&&r.bottom<=innerHeight+1&&name.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)),top:r.top};
  });
  const status=await inspect();
  await checkCrest(cards.last(),'saved',width,font);
  console.log(width,font,JSON.stringify(status));
  if(!status.visible||width===320||width===568)await page.screenshot({path:join(out,width+'-'+font+'.png')});
  if(mode!=='observe')assert.ok(status.visible&&status.focused);
  if(mode==='short-book'){
   const reaction=results.locator('[data-personal-spell="srd51:2014:spell:counterspell"]');
   const metrics=await reaction.locator('.book-spell-facts').evaluate(row=>{
    const [time,range,duration]=Array.from(row.children,node=>node.getBoundingClientRect());
    return {width:row.clientWidth,time:time.width,range:range.width,height:row.clientHeight,
     aligned:Math.abs(range.top-duration.top)<1,overflow:row.scrollWidth-row.clientWidth};
   });
   assert.ok(metrics.aligned&&metrics.overflow<=1&&Math.abs(metrics.width-metrics.time)<=1
    &&Math.abs(metrics.width-2*metrics.range)<=1,JSON.stringify(metrics));
   const short=await cards.last().locator('.book-spell-facts').evaluate(row=>
    Array.from(row.children,node=>node.getBoundingClientRect().top));
   assert.equal(short.length,3);
   assert.ok(Math.max(...short)-Math.min(...short)<1);
   console.log(width,metrics);
   const receipt=page.locator('#toast.show[data-book-saved=true]');
   await receipt.waitFor({state:'visible'});
   const covered=await receipt.evaluate(el=>{
    const toast=el.getBoundingClientRect();
    return [...document.querySelectorAll('#personal-spell-results .book-circle > h2')].some(title=>{
     const h=title.getBoundingClientRect();
     return h.top<toast.bottom&&h.bottom>toast.top&&h.left<toast.right&&h.right>toast.left;
    });
   });
   await page.screenshot({path:join(out,'notice-'+width+'.png')});
   assert.equal(covered,false,'Saved notification covers the spell circle');
   return;
  }
  await page.setViewportSize({width:page.viewportSize().height,height:width});
  await settle(page);
  const turned=await inspect();
  await checkCrest(cards.last(),'turned',width,font);
  if(!turned.visible||!turned.focused)console.log('turned',width,font,turned);
  if(mode!=='observe')assert.ok(turned.visible&&turned.focused);
  // An explicit search starts at the first result and leaves room to scroll past it.
  const query=page.locator('#personal-spell-search input[name=q]');
  if(!await query.isVisible())await page.locator('.book-filters summary').press('Enter');
  await query.fill('');
  await query.press('Enter');
  await settle(page);
  const first=await inspect(cards.first());
  assert.ok(first.visible&&first.focused,JSON.stringify(first));
  await checkCrest(cards.first(),'search',width,font);
  // A reader can leave part of the button visible while scrolling past its title.
  await cards.first().evaluate(el=>window.scrollBy(0,el.querySelector('strong').getBoundingClientRect().bottom+12));
  await settle(page);
  const passed=()=>cards.first().evaluate(el=>el.querySelector('strong').getBoundingClientRect().bottom<0&&el.getBoundingClientRect().bottom>0);
  assert.ok(await passed());
  await page.setViewportSize({...page.viewportSize(),height:width-20});
  await settle(page);
  assert.ok(await passed(),'resize returned to a title the reader left');
  // Leave the focused result behind, then rotate back to the original orientation.
  await cards.last().evaluate(el=>el.scrollIntoView({block:'center'}));
  await settle(page);
  const leftBehind=()=>cards.first().evaluate(el=>document.activeElement===el&&el.querySelector('strong').getBoundingClientRect().bottom<0);
  assert.ok(await leftBehind());
  await page.setViewportSize({width,height:page.viewportSize().width});
  await settle(page);
  if(!await leftBehind()){
   console.log('returned',width,font,await inspect(cards.first()));
   await page.screenshot({path:join(out,'return-'+width+'-'+font+'.png')});
  }
  if(mode!=='observe')assert.ok(await leftBehind(),'rotation pulled the reader back to the first result');
  await page.locator('[data-book-scope=known]').press('Enter');
  const changed=results.locator('[data-personal-spell="'+id+'"]');
  if(!await changed.count()&&await next.count())await next.press('Enter');
  await changed.press('Enter');
  assert.equal(await page.locator('#spellbook-status').inputValue(),'known');
  assert.equal(requests.length,1);
 }finally{await page.close();await fixture.stop()}
}
const standardSizes=[[1512,982,'polar'],[820,1180,'coal'],[1180,820,'atlas'],[390,844,'polar'],[320,568,'coal'],[568,320,'atlas']];
const compactSizes=[[430,750,'polar'],[430,751,'coal'],[431,750,'atlas'],[412,680,'polar'],[412,681,'coal'],[360,740,'atlas']];
const scrollSizes=compactSizes.filter(([width,height])=>width<=430&&height>680&&height<=750);
const extraRetries=['supplies-scroll-fail','supplies-scroll','supplies-fail','supplies-empty'];
const suppliesRetries=['supplies-retry','supplies-leave',...extraRetries];
const delayed=['casting-scroll','casting-items','casting-items-scroll','casting-items-touch'].includes(scenario);
const narrowOnly=extraRetries.includes(scenario)||delayed;
const allSizes=[...standardSizes,...compactSizes];
// Near the line-wrap boundary scroll anchoring can adjust scrollY during the handoff.
const anchorSize=[479,750,'coal'];
// Include the phone layouts with a visible heading as well as the clipped-heading range.
const sizes=['casting-items-pan','casting-items-focus'].includes(scenario)?allSizes.filter(([w,h])=>w<=430&&h<=680)
 :scenario==='supplies-touch'?[...allSizes,anchorSize]
 :delayed?[...allSizes.filter(([w,h])=>w===568||w<=431&&h>680),anchorSize]
 :narrowOnly?scrollSizes
 :['casting-wrap','supplies',...suppliesRetries].includes(scenario)?compactSizes:standardSizes;
for(const font of (mode==='short-book'?[0]:narrowOnly?[24]:[0,24])){
 const browser=await chromium.launch({channel:'msedge',
  ignoreDefaultArgs:process.env.SKAZ_QA_SCROLLBARS==='1'?['--hide-scrollbars']:[],
  args:font?['--blink-settings=minimumFontSize=24']:[]});
 try{
  for(const [width,height,theme] of mode==='short-book'?[[412,915,'polar'],[820,1180,'polar']]:sizes){
   const page=await browser.newPage({viewport:{width,height},hasTouch:true});
   page.setDefaultTimeout(6000);
   await page.addInitScript(t=>localStorage.setItem('skaz-theme',t),theme);
   await check(page,width,font);
   if(scenario)console.log('ok',scenario,width,font);
  }
 }finally{await browser.close()}
}
