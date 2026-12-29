import {holdEnter,holdCatalogSearch} from './hold-enter-252.mjs';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {withPickerInsets,checkEditorRotation} from './picker-insets-252.mjs';
import {resizeVisibleArea} from './summon-viewport-252.mjs';
import {createFieldFixture} from './field-fixture.mjs';
import {createApp} from '../server/app.mjs';

const [pkg,...args]=process.argv.slice(2);
const narrow=args.includes('--narrow');
const [mode,...extra]=args.filter(flag=>flag!=='--narrow');
const width=narrow?320:700;
if(!pkg||extra.length||mode&&mode!=='--large-type')throw Error('Usage: node scripts/verify-add-spell-focus-252.mjs PLAYWRIGHT_PACKAGE [--large-type] [--narrow]');
const {chromium}=createRequire(resolve(pkg))('playwright');
const origin='http://127.0.0.1:4337';
const store=createFieldFixture();
const server=createApp(store);
const browser=await chromium.launch({ignoreDefaultArgs:['--hide-scrollbars'],...(process.env.SKAZ_QA_ENGINE?{executablePath:process.env.SKAZ_QA_ENGINE}:{channel:'msedge'}),args:mode?['--blink-settings=minimumFontSize=24']:[]});
const frame=page=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
const hit=el=>{
 const r=el.getBoundingClientRect();
 return el===document.activeElement&&el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
};
async function checkPickerInsets(page,search){
 await withPickerInsets(page,async inset=>{
  await search.press('Shift+ArrowLeft');
  await page.setViewportSize({width:568,height:320});
  // The keyboard may close and reopen without a new focus event.
  for(const [height,offset,cut] of [
   [190,0,{left:44}],[190,0,{right:44,top:32}],
   [null,null,{top:32,bottom:28}],[190,48,{left:44,top:32}],
   [null,null,{right:44,bottom:28,top:32}]
  ]){
   await resizeVisibleArea(page,height,offset);
   await inset(cut);
   const state=await search.evaluate((e,cut)=>{
    const dialog=e.closest('dialog'),r=dialog.getBoundingClientRect(),v=visualViewport;
    return [document.activeElement===e,e.value,e.selectionStart,e.selectionEnd,e.selectionDirection,
     r.left>=(cut.left||0)-1,r.right<=innerWidth-(cut.right||0)+1,
     r.top>=Math.max(v.offsetTop,cut.top||0)-1,
     r.bottom<=Math.min(v.offsetTop+v.height,innerHeight-(cut.bottom||0))+1,
     dialog.scrollWidth<=dialog.clientWidth];
   },cut);
   assert.deepEqual(state,[true,'Тишина',5,6,'backward',true,true,true,true,true],JSON.stringify(cut));
   assert.ok(await search.evaluate(hit));
  }
 });
}
const ready=page=>page.locator('#sync-status[data-state=ready]').waitFor();
try{
 await new Promise((ok,fail)=>{server.once('error',fail);server.listen(4337,'127.0.0.1',ok)});
 const context=await browser.newContext({viewport:{width:1512,height:982},hasTouch:true});
 const page=await context.newPage();
 page.setDefaultTimeout(5000);
 const l=sel=>page.locator(sel);
 const go=dest=>l(':is(.sidebar nav,.bottomnav) button[data-page='+dest+']:visible').first().tap();
 await page.goto(origin+'/#play');await ready(page);
 await l('#play-battle-toggle').tap();await l('#play-next-round').tap();
 const slot=l('#quick-resource-list [data-resource-key]').filter({hasText:'Ячейки 1 круга'});
 const change=origin+'/api/resources/change';
 await Promise.all([page.waitForResponse(change),slot.locator('button').first().tap()]);await ready(page);
 assert.equal(store.read().state.slots[1],3);
 await Promise.all([page.waitForResponse(change),l('#toast.show #undo').tap()]);await ready(page);
 assert.equal(store.read().state.slots[1],4);
 await go('map');await l('#workspace-health').tap();await l('#hp-value').fill('7');
 await page.setViewportSize({width:700,height:212});await frame(page);
 await Promise.all([page.waitForResponse(change),l('#hp-value').press('Enter')]);await ready(page);await frame(page);
 assert.equal(store.read().state.hp,33);
 assert.ok(await l('#workspace-health').evaluate(hit));
 assert.ok(await l('#workspace-health').evaluate(n=>{
  const r=n.getBoundingClientRect();
  return r.top>=0&&r.bottom<=document.querySelector('.bottomnav').getBoundingClientRect().top+1;
 }));
 await go('spells');
 const add=l('#book-add-spell'),search=l('#play-search-query');
 const silence=l('[data-personal-spell]').filter({hasText:'Тишина'});
 // Keep a second reader in an active battle while the first player edits the book.
 const reader=await context.newPage();
 reader.setDefaultTimeout(7500);
 await reader.goto(origin+'/#play');await ready(reader);
 await reader.locator('#play-battle-toggle').tap();
 await reader.locator('#play-next-round').tap();
 const readerNav=reader.locator('.sidebar nav:visible,.bottomnav:visible');
 await readerNav.locator('[data-page=spells]').tap();
 await reader.setViewportSize({width:820,height:1180});
 const updated=reader.locator('[data-personal-spell]').filter({hasText:'Тишина'});
 await reader.locator('#book-add-spell').tap();
 const draft=reader.locator('#play-search-query');
 await draft.fill('Тишина');await draft.press('Shift+ArrowLeft');
 const initial=store.read().revision;
 await page.bringToFront();
 for(const cancel of [true,false]){
  await page.setViewportSize({width:820,height:1180});await frame(page);
  await add.tap();await search.fill('Тишина');
  if(narrow&&cancel){
   await checkPickerInsets(page,search);
   for(const testWidth of [479,480,481,559,560,561]){
    await page.setViewportSize({width:testWidth,height:212});await frame(page);
    const field=await page.getByRole('searchbox',{name:'Название RU / EN'}).boundingBox();
    assert.ok(field.width>=100&&field.height>=44,'Search field too small at '+testWidth);
    assert.ok(await search.evaluate(hit));
   }
  }
  await page.setViewportSize({width,height:212});await frame(page);
  assert.ok(await search.evaluate(hit));
  if(cancel){
   await page.keyboard.press('Escape');
  }else{
   const choice=l('[data-play-search-result]').filter({hasText:'Тишина'}).first();
   await holdCatalogSearch(page,search,choice,()=>frame(page));
   await choice.waitFor();await frame(page);
   assert.ok(await choice.evaluate(el=>{
    const row=el.getBoundingClientRect(),list=el.closest('.catalog-picker-results').getBoundingClientRect();
    return row.top>=list.top&&row.bottom<=list.bottom&&el.contains(document.elementFromPoint(row.left+row.width/2,row.top+row.height/2));
   }),'First result must be readable and tappable without scrolling');
   await choice.press('Enter');
   await holdEnter(page,l('#spellbook-search-back'),async()=>{
    await frame(page);
    assert.ok(await choice.isVisible(),'Return must not immediately reopen the editor');
    assert.ok(await choice.evaluate(hit),'Return to the same visible result');
    assert.equal(await search.inputValue(),'Тишина');
    assert.equal(store.read().revision,initial);
   });
   await choice.tap();
   if(narrow){
    const geometry=await l('#spellbook-form').evaluate(form=>{
     const root=form.closest('#dialog-content');
     const art=root.querySelector('.skaz-art-card');
     const hint=form.previousElementSibling;
     const back=root.querySelector('#spellbook-search-back');
     return [!!art,art&&art.getBoundingClientRect().bottom<=hint.getBoundingClientRect().top+1,
      back.getBoundingClientRect().height>=44,root.scrollWidth<=root.clientWidth];
    });
    assert.deepEqual(geometry,[true,true,true,true],'thumbnail clear of guidance, reachable back action');
   }
   const status=l('#spellbook-status'),save=l('#spellbook-save');
   if(narrow){
    await page.setViewportSize({width:320,height:568});await frame(page);
    const checkEnd=()=>l('#dialog-content').evaluate(root=>{
     const dialog=root.closest('dialog').getBoundingClientRect();
     root.scrollTop=root.scrollHeight;
     return root.getBoundingClientRect().bottom<=dialog.bottom&&
      root.lastElementChild.getBoundingClientRect().bottom<=dialog.bottom;
    });
    assert.ok(await checkEnd(),'last line reachable in portrait');
    await page.setViewportSize({width,height:212});await frame(page);
    assert.ok(await checkEnd(),'last line reachable after rotation');
   }
   await status.focus();await status.selectOption('known');await frame(page);
   if(narrow)await checkEditorRotation(page,status,save);
   assert.ok(await status.evaluate(hit),'spell status');
   await page.keyboard.press('Tab');await frame(page);
   assert.ok(await save.evaluate(hit),'save after status');
   assert.ok(await save.evaluate(el=>{
    const group=el.closest('.catalog-write-controls').getBoundingClientRect();
    const region=document.querySelector('#dialog-content').getBoundingClientRect();
    return group.top>=region.top+3&&group.bottom<=region.bottom-3;
   }),'Spell status and save must fit together');
   await save.tap();await ready(page);
  }
  await l('dialog[open]').waitFor({state:'hidden'});await frame(page);
  assert.ok(await add.evaluate(hit),cancel?'cancel':'save');
  if(cancel)assert.equal(await silence.count(),0);
  else await silence.waitFor();
 }
 await reader.bringToFront();
 await reader.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
 await reader.locator('#sync-status[data-status=stale]').waitFor({state:'attached'});
 await reader.setViewportSize({width:1180,height:820});await frame(reader);
 assert.deepEqual(await draft.evaluate(el=>[el.value,el.selectionStart,el.selectionEnd,el===document.activeElement]),['Тишина',5,6,true]);
 await reader.keyboard.press('Escape');
 await reader.locator('#session-menu-trigger').tap();
 await reader.locator('#sync-refresh').waitFor();
 assert.equal(await updated.count(),0,'The stale book must wait for explicit refresh');
 await reader.locator('#sync-refresh').tap();await ready(reader);
 assert.equal(await reader.locator('#session-menu').getAttribute('open'),null);
 await updated.waitFor();
 assert.equal(await updated.count(),1);
 assert.equal(await readerNav.locator('[data-page=spells]').getAttribute('aria-current'),'page');
 await readerNav.locator('[data-page=play]').tap();
 assert.equal(await reader.locator('#play-round-label').innerText(),'2');
 assert.equal(store.read().revision,initial+1);
 await reader.close();
 await page.bringToFront();
 await go('play');await frame(page);
 assert.equal(await l('#play-round-label').innerText(),'2');
 await l('#play-battle-end').tap();await frame(page);
 assert.ok(await l('#play-battle-toggle').isVisible());
 await page.reload();await ready(page);
 await go('spells');await l('[data-personal-spell]').first().waitFor();
 await silence.waitFor();
 assert.equal(await silence.count(),1);
 if(narrow){await page.setViewportSize({width,height:568});await frame(page);}
 await silence.tap();
 const status=l('#spellbook-status'),confirm=l('#spellbook-save');
 await status.waitFor();await status.focus();await frame(page);
 const previous=await status.inputValue(),position=await confirm.boundingBox();
 const choose=async value=>{
  await status.selectOption(value);await frame(page);
  assert.equal(await confirm.innerText(),value==='remove'?'Убрать из книги':'Сохранить отметку');
  assert.deepEqual(await confirm.boundingBox(),position);
  assert.equal(store.read().revision,initial+1);
 };
 await choose('remove');await choose(previous);await choose('remove');
 if(narrow){
  const limit=route=>route.request().method()==='POST'
   ?route.fulfill({status:429,json:{error:'Лимит'}}):route.continue();
  await page.route('**/*',limit);
  await confirm.tap();
  await l('#spellbook-save[data-catalog-save=retry]').waitFor();await frame(page);
  await page.unroute('**/*',limit);
  assert.equal(await page.getByRole('button',{name:'Лимит Повторить',exact:true}).count(),1);
  assert.deepEqual(await confirm.boundingBox(),position);
  assert.equal(store.read().revision,initial+1);
 }
 await confirm.tap();await l('dialog[open]').waitFor({state:'hidden'});await ready(page);
 await page.reload();await ready(page);await go('spells');await l('[data-personal-spell]').first().waitFor();
 assert.equal(await silence.count(),0);assert.equal(store.read().revision,initial+2);
 assert.equal(store.read().state.hp,33);assert.equal(store.read().state.slots[1],4);
 console.log(width,mode||'normal','cancel/save focus OK, round 2 ended, Тишина ×1 → 0, HP 33 slots 4');
}finally{
 await browser.close();
 if(server.listening){server.closeAllConnections();await new Promise(ok=>server.close(ok))}
 store.close();
}
