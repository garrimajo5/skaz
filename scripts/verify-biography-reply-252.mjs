import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createFieldFixture} from './field-fixture.mjs';
import {createApp} from '../server/app.mjs';

const reload=process.argv[2]==='--reload',denied=process.argv[2]==='--denied',large=process.argv[2]==='--large-type';
const [playwright,executable,...extra]=process.argv.slice(reload||denied||large?3:2);
if(!playwright||extra.length)throw Error('Usage: node scripts/verify-biography-reply-252.mjs [--reload|--denied|--large-type] ABSOLUTE_PLAYWRIGHT_PACKAGE_JSON [CHROMIUM_EXECUTABLE]');
const {chromium}=createRequire(resolve(playwright))('playwright');
const origin='http://127.0.0.1:4337';
const endpoint=origin+'/api/character-biography';
const profiles=[
 [1512,982,'polar','edit-profile','profile-name'],
 [1180,820,'coal','edit-sheet','sheet-form'],
 [820,1180,'atlas','edit-hero-health','resource-hp'],
 [320,568,'coal','edit-profile','profile-name'],
];

async function downloadPending(page,control,command){
 const [download]=await Promise.all([page.waitForEvent('download'),control.press('Enter')]);
 try{
  assert.equal(download.suggestedFilename(),'skaz-pending-command.json');
  const copy=JSON.parse(await (await import('node:fs/promises')).readFile(await download.path(),'utf8'));
  assert.equal(copy.app,'skaz-command');
  assert.ok(command.changes?.goals);
  assert.deepEqual(copy.command.changes,command.changes);
  assert.equal(copy.command.mutationId,command.mutationId);
 }finally{await download.delete();}
}

// A soft keyboard can cover the bottom of an otherwise full-height menu.
// Tab through the real controls, without Playwright scrolling them into view.
async function checkRecoveryMenu(page,command){
 const original=page.viewportSize();
 const trigger=page.locator('#session-menu-trigger');
 const panel=page.locator('.session-menu-panel');
 const check=async expected=>{
  const result=await page.evaluate(async()=>{
   await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
   const el=document.activeElement,box=el.getBoundingClientRect();
   const panel=document.querySelector('.session-menu-panel');
   const bounds=panel.getBoundingClientRect(),view=window.visualViewport;
   const style=getComputedStyle(el);
   const outline=(parseFloat(style.outlineWidth)||0)+(parseFloat(style.outlineOffset)||0);
   const top=Math.max(view.offsetTop,bounds.top+panel.clientTop);
   const bottom=Math.min(view.offsetTop+view.height,bounds.top+panel.clientTop+panel.clientHeight);
   return {
    id:el.id,visible:box.top-outline>=top-1&&box.bottom+outline<=bottom+1,
    reachable:[.05,.5,.95].every(y=>el.contains(document.elementFromPoint(box.x+box.width/2,box.y+box.height*y))),
    fits:panel.scrollWidth<=panel.clientWidth+1&&box.height>=44,
   };
  });
  assert.deepEqual(result,{id:expected,visible:true,reachable:true,fits:true});
 };
 const actions=['sync-retry','sync-draft','sync-current','session-settings','campaign-settings','data-settings','sync-history-chip'];
 await setKeyboardHeight(page,215);
 for(const id of actions){
  await page.keyboard.press('Tab');
  await check(id);
 }
 await page.evaluate(()=>{
  Object.defineProperty(visualViewport,'offsetTop',{configurable:true,value:84.2});
  visualViewport.dispatchEvent(new Event('scroll'));
 });
 await check('sync-history-chip');
 await page.evaluate(()=>{
  delete visualViewport.offsetTop;
  visualViewport.dispatchEvent(new Event('scroll'));
 });
 await setKeyboardHeight(page,null);
 await check('sync-history-chip');
 assert.equal(await panel.evaluate(el=>el.style.getPropertyValue('--menu-visible-bottom')),'');
 await trigger.focus();
 await page.keyboard.press('Tab');
 await page.keyboard.press('Tab');
 await check('sync-draft');
 await page.setViewportSize({width:original.height,height:original.width});
 await check('sync-draft');
 await downloadPending(page,page.locator('#sync-draft'),command);
 await page.setViewportSize(original);
 await check('sync-draft');
}

// Reload between a failed overwrite and its retry. Cover delivery lost in
// either direction, including a newer server edit and an interrupted read.
async function checkReload(page,other,store,send){
 const width=page.viewportSize().width;
 const delivered=width===820||width===1512;
 const concurrent=width===320||width===820;
 const revision=store.read().revision;
 const attempts=[];
 let receipt;
 const interrupt=async route=>{
  attempts.push(route.request().postData());
  if(attempts.length>1)return route.continue();
  if(delivered)receipt=(await route.fetch()).status();
  await route.abort('failed');
 };
 const status=value=>page.locator('#sync-status[data-status="'+value+'"]').waitFor();
 const menu=()=>page.locator('#session-menu-trigger').click();
 await page.route(endpoint,interrupt);
 try{
  await Promise.all([page.waitForEvent('requestfailed',r=>r.url()===endpoint),
   page.locator('#hero-bio-overwrite-goals').click().then(()=>page.locator('#sheet-save').click())]);
  await status('pending');
  assert.equal(receipt,delivered?200:undefined);
  await page.reload();await status('pending');
  assert.equal(attempts.length,1);
  assert.equal(store.read().revision,revision+Number(delivered));
  assert.equal(await page.locator('#sync-status-caption').textContent(),'Нет ответа · 1');
  const later='Найти порт после шторма';
  if(concurrent){
   await other.reload();await other.locator('#sync-status[data-state=ready]').waitFor();
   await other.locator('#sheet-edit').click();
   await other.locator('#hero-bio-input-goals').fill(later);
   await send(other,'save',200);
  }
  await menu();
  assert.match(await page.locator('#session-menu-state').innerText(),/Блоки персонажа/);
  const [retry]=await Promise.all([page.waitForResponse(endpoint),page.locator('#sync-retry').click()]);
  const conflict=concurrent&&!delivered;
  assert.equal(retry.status(),conflict?409:200);
  await status(conflict?'conflict':'ready');
  assert.ok(JSON.parse(attempts[0]).mutationId);
  assert.deepEqual(attempts,[attempts[0],attempts[0]]);
  await page.keyboard.press('Escape');
  if(conflict){
   for(const fail of [true,false]){
    await menu();await page.locator('#sync-current').click();
    if(fail)await page.route(origin+'/api/workspace',route=>route.abort('failed'),{times:1});
    const keep=page.locator('#keep-draft');
    await keep.focus();
    await downloadPending(page,keep,JSON.parse(attempts[0]));
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(()=>document.activeElement.id),'discard-draft');
    await page.keyboard.press('Enter');
    await status(fail?'error':'ready');
    assert.equal(await page.evaluate(()=>document.activeElement.id),'session-menu-trigger');
    if(fail){
     const notice=page.locator('#toast.show[data-position=top]');
     await notice.waitFor();
     assert.match(await notice.innerText(),/Черновик в меню СКАЗ/);
     await page.keyboard.press('Enter');
     await notice.waitFor({state:'hidden'});
     await page.locator('#sync-draft').waitFor();
     await checkRecoveryMenu(page,JSON.parse(attempts[0]));
    }
    await page.reload();await status(fail?'pending':'ready');
    assert.equal(await page.locator('#sync-draft').count(),Number(fail));
   }
  }
  assert.equal(store.read().revision,revision+Number(concurrent)+Number(!conflict));
  const expected=concurrent?later:JSON.parse(attempts[0]).changes.goals;
  assert.equal(store.read().characterBiography.goals,expected);
  assert.equal(await page.locator('#hero-block-goals .hero-biography-value').textContent(),expected);
  console.log(width,'reload',{delivered,concurrent,conflict},'OK');
 }finally{await page.unroute(endpoint,interrupt);}
}

// A failed refresh must keep a separate unsent field in this tab intact.
async function checkSiblingDraft(page,store){
 const other=await page.context().newPage();
 try{
  const ready=tab=>tab.locator('#sync-status[data-state=ready]').waitFor();
  const status=value=>page.locator('#sync-status[data-status="'+value+'"]').waitFor();
  await other.goto(origin+'/#hero');
  await ready(other);
  const draft='Первая строка.\n'+'Рассказ.\n'.repeat(48);
  const field=page.locator('#hero-bio-input-backstory');
  await page.locator('#sheet-edit').click();
  await field.fill(draft);
  await field.press('Control+End');
  await field.press('Shift+ArrowLeft');
  await page.waitForFunction(()=>document.querySelector('#hero-bio-input-backstory').scrollTop>0);
  const snapshot=()=>field.evaluate(e=>[e.value,e.selectionStart,e.selectionEnd,e.selectionDirection,e.scrollTop]);
  const start=await snapshot();
  assert.deepEqual(start.slice(0,4),[draft,draft.length-1,draft.length,'backward']);
  const writeGoals=async(tab,value)=>{
   if(tab===other)await tab.locator('#sheet-edit').click();
   await tab.locator('#hero-bio-input-goals').fill(value);
   await tab.locator('#sheet-save').click();
  };
  const revision=store.read().revision;
  await page.route(endpoint,route=>route.abort('failed'),{times:1});
  await writeGoals(page,'Отправиться в путь');
  await status('pending');
  await writeGoals(other,'Новый путь');
  await ready(other);
  await page.locator('#session-menu-trigger').click();
  await page.locator('#sync-retry').click();
  await status('conflict');
  for(const fail of [true,false]){
   if(fail)await page.route(origin+'/api/workspace',route=>route.abort('failed'),{times:1});
   const current=page.locator('#sync-current');
   if(!await current.isVisible())await page.locator('#session-menu-trigger').click();
   await current.click();
   await page.locator('#discard-draft').click();
   await status(fail?'error':'ready');
   assert.deepEqual(await snapshot(),start);
   assert.equal(store.read().revision,revision+1);
  }
  await page.locator('#sheet-save').click();
  await page.locator('#hero-bio-keep-goals').click();
  await Promise.all([page.waitForResponse(endpoint),page.locator('#sheet-save').click()]);
  await ready(page);
  assert.equal(store.read().revision,revision+2);
  assert.equal(store.read().characterBiography.backstory,draft.trim());
  assert.equal(store.read().characterBiography.goals,'Новый путь');
  console.log(page.viewportSize().width,'sibling draft OK');
 }finally{await other.close();}
}

// A newer version can arrive even after the first explicit comparison.
async function checkConcurrentDraft(page,store,accept){
 const other=await page.context().newPage();
 try{
  const start=store.read();
  const draft='\n'+'Таинственный остров.\n'.repeat(20)+'Маяк';
  const input=tab=>tab.locator('#hero-bio-input-goals');
  const send=async(tab,action,status)=>{
   if(action==='overwrite')await tab.locator('#hero-bio-overwrite-goals').click();
   const [response]=await Promise.all([tab.waitForResponse(endpoint),
    tab.locator('#sheet-save').click()]);
   assert.equal(response.status(),status);
  };
  const position=()=>input(page).evaluate(el=>[el.value,el.selectionStart,el.selectionEnd,el.selectionDirection,el.scrollTop]);
  await other.goto(origin+'/#hero');
  await other.locator('#sync-status[data-state=ready]').waitFor();
  await page.locator('#sheet-edit').click();
  await input(page).fill(draft);
  await input(page).press('Control+End');
  await input(page).press('Shift+ArrowLeft');
  await page.waitForFunction(()=>document.querySelector('#hero-bio-input-goals').scrollTop>0);
  const original=await position();
  assert.deepEqual(original.slice(0,4),[draft,draft.length-1,draft.length,'backward']);
  const rotate=page.viewportSize().width===320;
  const versions=[rotate?'Новая цель. '.repeat(240).trim():'Новая цель','Третья версия'];
  for(const [i,value] of versions.entries()){
   await other.locator('#sheet-edit').click();
   await input(other).fill(value);
   await send(other,'save',200);
   await send(page,i?'overwrite':'save',409);
   await page.locator('#sync-status[data-state=problem]').waitFor();
   await page.locator('#session-menu-trigger').click();
   await page.locator('#sync-current').click();
   await page.locator('#discard-draft').click();
   await page.locator('#sync-status[data-state=ready]').waitFor();
   assert.equal(await page.locator('#toast.show').count(),0,'resolved conflict must not cover the comparison');
   assert.deepEqual(await position(),original);
   // The earlier confirmation must not be reused for the new text.
   assert.equal(await page.locator('#hero-bio-overwrite-goals').count(),0);
   const save=page.locator('#sheet-save');
   await save.scrollIntoViewIfNeeded();
   const cramped=rotate&&i===1;
   if(cramped){
    // Opening the keyboard collapses the pinned two-row toolbar first.
    await setKeyboardHeight(page,215);
    const limit=await page.locator('.hero-toolbar').evaluate(bar=>
     bar.getBoundingClientRect().height+2*parseFloat(getComputedStyle(bar).lineHeight)+8);
    await setKeyboardHeight(page,limit);
   }
   const originalButton=await save.boundingBox();
   await save.click();
   assert.equal(await page.locator('#hero-block-goals blockquote').textContent(),value);
   const comparison=page.locator('#hero-compare-goals');
   assert.ok(await comparison.evaluate(el=>{
    const box=el.getBoundingClientRect();
    return document.activeElement===el&&el.contains(document.elementFromPoint(box.x+box.width/2,box.y+box.height/2));
   }),'Focus the comparison before offering a destructive action');
   if(cramped){
    assert.ok(await comparison.locator('.hero-compare-short').isVisible());
    assert.ok(await page.locator('#hero-block-goals blockquote').evaluate(el=>{
     const range=document.createRange();
     range.selectNodeContents(el);
     const rect=range.getClientRects()[0];
     return rect.top>=document.querySelector('.hero-toolbar').getBoundingClientRect().bottom&&
      rect.bottom<=visualViewport.height;
    }),'the saved value must be visible before replacement is offered');
   }
   await page.keyboard.press('Enter');
   assert.ok(await page.evaluate(({x,y,width,height})=>
    !document.elementFromPoint(x+width/2,y+height/2)?.closest('[data-biography-action="overwrite"]'),originalButton),
    'a second click at the save coordinates must not replace the remote version');
   const summary=page.locator('#hero-block-goals summary');
   const replace=page.locator('#hero-bio-overwrite-goals');
   assert.equal(await replace.isVisible(),false);
   await page.keyboard.press('Tab');
   assert.ok(await summary.evaluate(el=>el===document.activeElement));
   await page.keyboard.press('Enter');
   for(const target of [summary,replace]){
    if(target===replace)await page.keyboard.press('Tab');
    const previous=await target.elementHandle();
    assert.ok(await target.evaluate(el=>el===document.activeElement));
    await page.evaluate(()=>render());
    assert.equal(await previous.evaluate(el=>el.isConnected),false);
    assert.equal(await replace.isVisible(),true);
    assert.ok(await target.evaluate(el=>el===document.activeElement),'comparison focus survives a full render');
   }
   if(cramped){
    await setKeyboardHeight(page,null);
    assert.ok(await comparison.locator('.hero-compare-short').isHidden());
   }
   assert.deepEqual(await position(),original);
   assert.equal(store.read().revision,start.revision+i+1);
   assert.equal(store.read().characterBiography.goals,value);
   if(rotate&&!i&&!reload){
    await checkReadingRotation(page,store,'#hero-block-goals blockquote');
    assert.deepEqual((await position()).slice(0,4),original.slice(0,4));
   }
  }
  if(reload)return await checkReload(page,other,store,send);
  if(accept&&rotate){
   // The server commits the replacement but the browser loses its receipt.
   const attempts=[];
   let committed;
   const loseReceipt=async route=>{
    attempts.push(route.request().postDataJSON().mutationId);
    if(attempts.length>1)return route.continue();
    const response=await route.fetch();
    committed=response.status();
    await route.abort('failed');
   };
   await page.route(endpoint,loseReceipt);
   try{
    await Promise.all([
     page.waitForEvent('requestfailed',request=>request.url()===endpoint),
     page.locator('#hero-bio-overwrite-goals').click().then(()=>page.locator('#sheet-save').click())
    ]);
    assert.equal(committed,200);
    await page.locator('#session-menu-trigger').click();
    await page.locator('#sync-retry').click();
    await page.locator('#sync-status[data-state=ready]').waitFor();
    await page.keyboard.press('Escape');
    assert.ok(attempts[0]);
    assert.deepEqual(attempts,[attempts[0],attempts[0]]);
    assert.equal(store.read().revision,start.revision+3);
    assert.equal(await page.locator('#hero-bio-overwrite-goals').count(),0);
   }finally{await page.unroute(endpoint,loseReceipt);}
  }else{
   if(accept)await send(page,'overwrite',200);
   else await page.locator('#sheet-cancel').click();
   await page.locator('#sheet-edit').waitFor();
  }
  await page.reload();
  const expected=accept?draft.trim():versions.at(-1);
  assert.equal(await page.locator('#hero-block-goals .hero-biography-value').textContent(),expected);
  assert.equal(store.read().revision,start.revision+2+Number(accept));
  assert.deepEqual(store.read().context,start.context);
 }finally{await other.close();}
}

// A refresh from the crest must not lose the visible draft below a growing block.
async function checkReadingPosition(page,store){
 const other=await page.context().newPage();
 try{
  const ready='#sync-status[data-state=ready]';
  await other.goto(origin+'/#hero');
  await other.locator(ready).waitFor();
  const initial=store.read().revision;
  const jump=()=>page.locator('#hero-jump-backstory').press('Enter');
  await jump();
  await page.locator('#sheet-edit').press('Enter');
  const input=page.locator('#hero-bio-input-backstory');
  await input.fill('Мост через реку');
  await input.press('Shift+ArrowLeft');
  const selection=()=>input.evaluate(el=>[el.selectionStart,el.selectionEnd,el.selectionDirection]);
  const selected=await selection();
  assert.equal(selected[1]-selected[0],1);
  const refresh=async()=>{
   await page.locator('#sync-refresh').press('Enter');
   await page.locator(ready).waitFor();
   assert.equal(await page.locator('#session-menu').getAttribute('open'),null);
   assert.equal(await page.evaluate(()=>document.activeElement?.id),'session-menu-trigger');
   assert.deepEqual(await selection(),selected);
  };
  await jump();
  const position=()=>page.evaluate(()=>[
   document.querySelector('#hero-block-backstory').getBoundingClientRect().top,
   document.querySelector('.hero-toolbar .profile-sections').scrollLeft
  ]);
  const before=await position();
  await page.locator('#session-menu-trigger').press('Enter');
  for(const id of ['allies','backstory']){
   await other.locator('#sheet-edit').press('Enter');
   const allies=page.viewportSize().width===320
    ?Array.from({length:46},(_,n)=>'Метка '+(n+1)+' · Проводник из приморского города нашёл следы.'+' Мы пошли дальше.'.repeat(n%3)).join(' ')
    :'Новый союзник.\n'.repeat(60);
   await other.locator('#hero-bio-input-'+id).fill(id==='allies'?allies:'Другая версия');
   await other.locator('#sheet-save').press('Enter');
   await other.locator('#sheet-edit').waitFor();
  }
  await page.locator('#sync-check').press('Enter');
  await refresh();
  const after=await position();
  assert.ok(Math.abs(after[0]-before[0])<=1,JSON.stringify({before,after}));
  assert.equal(after[1],before[1]);
  assert.equal(await input.inputValue(),'Мост через реку');
  const compare=page.getByRole('button',{name:'Сравнить версии: Предыстория'});
  await compare.locator('[data-ui-icon="compare"] svg').waitFor();
  await compare.press('Enter');
  assert.equal(await page.locator('#hero-block-backstory blockquote').textContent(),'Другая версия');
  assert.equal(store.read().revision,initial+2);
  // Read midway through a section taller than the available space, with no
  // visible heading or editor to anchor the player during another refresh.
  // All sections have drafts. Read the other editor's text in the comparison.
  await page.locator('#hero-bio-compare-allies').press('Enter');
  const allies=page.locator('#hero-block-allies blockquote');
  assert.equal(await allies.textContent(),store.read().characterBiography.allies);
  await page.locator('#hero-jump-allies').press('Enter');
  await allies.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
  const top=()=>allies.evaluate(el=>el.getBoundingClientRect().top);
  const reading=await top();
  assert.ok(reading<0);
  await page.locator('#session-menu-trigger').press('Enter');
  await other.locator('#sheet-edit').press('Enter');
  const appearance='Длинное описание.\n'.repeat(42).trim();
  await other.locator('#hero-bio-input-appearance').fill(appearance);
  await other.locator('#sheet-save').press('Enter');
  await other.locator('#sheet-edit').waitFor();
  await page.locator('#sync-check').press('Enter');
  await refresh();
  await page.locator('#hero-bio-compare-appearance').waitFor({state:'attached'});
  assert.ok(Math.abs(await top()-reading)<=1,'The same paragraph stays visible');
  assert.equal(await input.inputValue(),'Мост через реку');
  await page.locator('#hero-bio-compare-appearance').press('Enter');
  assert.equal(await page.locator('#hero-block-appearance blockquote').textContent(),appearance);
  await page.locator('#sheet-cancel').press('Enter');
  await page.locator('#sheet-edit').waitFor();
  assert.equal(await page.locator('#hero-block-appearance .hero-biography-value').textContent(),appearance);
  assert.equal(store.read().revision,initial+3);
 }finally{await other.close();}
}

async function checkReadingRotation(page,store,selector='#hero-block-allies p.hero-biography-value'){
 // The second editor may still be in front. Scroll the tab the player is reading.
 await page.bringToFront();
 const original=page.viewportSize();
 const revision=store.read().revision;
 const frame=()=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
 const first=()=>page.evaluate(selector=>{
  const text=document.querySelector(selector);
  const top=document.querySelector('.hero-toolbar').getBoundingClientRect().bottom;
  const range=document.caretRangeFromPoint(text.getBoundingClientRect().left+2,top+12);
  return range?.startContainer===text.firstChild?range.startOffset:null;
 },selector);
 await page.setViewportSize({width:390,height:844});await frame();
 await page.locator(selector).evaluate(el=>el.scrollIntoView({block:'center'}));
 await frame();
 let start=await first();
 assert.ok(start>0);
 for(let i=0;i<4;i++){
  if(i===3){
   // The second portrait line fits on the first landscape line.
   await page.locator(selector).evaluate(text=>{
    const top=document.querySelector('.hero-toolbar').getBoundingClientRect().bottom;
    const style=getComputedStyle(text);
    scrollBy(0,text.getBoundingClientRect().top-top+parseFloat(style.paddingTop)+parseFloat(style.lineHeight)-2);
   });
   await frame();
   start=await first();
   assert.ok(start>0);
  }
  if(i===1){
   await page.mouse.move(160,450);
   const y=await page.evaluate(()=>scrollY);
   await page.mouse.wheel(0,512);
   await page.waitForFunction(y=>scrollY>=y+511,y);
   const moved=await first();
   assert.ok(moved>start);
   start=moved;
  }
  for(const [width,height] of [[844,390],[390,844]]){
   await page.locator('#session-menu-trigger').tap();
   await page.locator('#sync-history-chip').tap();
   await page.locator('#history-view').waitFor();
   await page.setViewportSize({width,height});await frame();
   await page.keyboard.press('Escape');await frame();
  }
  assert.equal(await first(),start,'reading position after a round trip');
 }
 assert.equal(store.read().revision,revision);
 await page.setViewportSize(original);
}

// Model only visualViewport shrinking. The document and its media queries
// keep their dimensions, as when a soft keyboard overlays the layout.
async function setKeyboardHeight(page,height){
 return page.evaluate(async height=>{
  if(height)Object.defineProperty(visualViewport,'height',{configurable:true,value:height});
  else delete visualViewport.height;
  visualViewport.dispatchEvent(new Event('resize'));
  await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
 },height);
}
async function checkKeyboardReturn(page,story,snapshot){
 const before=await story.evaluate(snapshot);
 const visible=async restored=>{
  const bounds=await story.evaluate(el=>{
   const box=el.getBoundingClientRect(),dock=document.querySelector('.bottomnav').getBoundingClientRect();
   const top=document.querySelector('.hero-toolbar').getBoundingClientRect().bottom;
   const bottom=Math.min(visualViewport.height,dock.height?dock.top:innerHeight);
   return {top,bottom,start:box.top,end:box.bottom,height:box.height};
  });
  assert.ok(bounds.start>=bounds.top-1&&bounds.end<=bounds.bottom+1,JSON.stringify(bounds));
  if(restored)assert.ok(Math.abs(bounds.height-restored)<1,JSON.stringify({bounds,restored}));
  assert.deepEqual((await story.evaluate(snapshot)).slice(0,4),before.slice(0,4));
 };
 const original=page.viewportSize();
 const turns=original.width===320?[295,215,170]:[295,215];
 for(const height of turns){
  await story.focus();
  if(height===170){
   await page.setViewportSize({width:700,height:230});
   await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
  }
  const prior=await story.evaluate(el=>el.getBoundingClientRect().height);
  await page.locator('#session-menu-trigger').tap();
  await page.locator('#sync-history-chip').tap();
  await page.locator('#history-view').waitFor();
  await setKeyboardHeight(page,height);
  await page.keyboard.press('Escape');
  await page.locator('dialog[open]').waitFor({state:'hidden'});
  await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
  await visible(false);
  await setKeyboardHeight(page,null);
  await visible(prior);
  if(height!==170)assert.deepEqual(await story.evaluate(snapshot),before);
  if(height===170){
   await story.focus();
   await page.setViewportSize(original);
   await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
  }
 }
}

async function checkCampaignEditor(page,story,snapshot){
 const start=page.viewportSize();
 const frame=()=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
 const before=await story.evaluate(snapshot);
 for(const size of [{width:start.height,height:start.width},start]){
  await story.focus();
  const shortcut=page.locator('.sidebar nav [data-campaign-people-shortcut]');
  if(await shortcut.isVisible())await shortcut.tap();
  else{
   await page.locator('nav:visible [data-page=campaign]:visible').tap();
   await page.locator('.campaign-sections [data-target=people]').tap();
  }
  await page.locator('.campaign-sections [data-target=people][aria-current=page]').waitFor();
  await page.setViewportSize(size);await frame();
  await page.locator('[data-campaign-action=return-game]').tap();await frame();
  assert.ok(await story.evaluate(el=>{
   const r=el.getBoundingClientRect();
   const top=document.querySelector('.hero-toolbar').getBoundingClientRect().bottom;
   const nav=document.querySelector('.bottomnav').getBoundingClientRect();
   return r.top>=top-1&&r.bottom<=(nav.height?nav.top:innerHeight)+1&&
    document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)===el;
  }),JSON.stringify({start,size,editor:'backstory'}));
  assert.deepEqual((await story.evaluate(snapshot)).slice(0,4),before.slice(0,4));
 }
}

async function checkMagicReturn(page,story,snapshot,store){
 const move=async route=>{
  await page.locator('nav:visible [data-page='+route+']:visible').first().tap();
  await page.locator('body[data-page='+route+']').waitFor();
  await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
 };
 const before=await story.evaluate(snapshot);
 await story.focus();
 await move('spells');
 await move('spells');
 await move('hero');
 assert.deepEqual(await story.evaluate(snapshot),before);
 const visible=()=>story.evaluate(el=>{
  const r=el.getBoundingClientRect();
  const jump=document.querySelector('#hero-jump-backstory').getBoundingClientRect();
  const rail=document.querySelector('.hero-toolbar .profile-sections').getBoundingClientRect();
  const top=document.querySelector('.hero-toolbar').getBoundingClientRect().bottom;
  const dock=document.querySelector('.bottomnav').getBoundingClientRect();
  return r.top>=top-1&&r.bottom<=(dock.height?dock.top:innerHeight)+1&&
   document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)===el&&
   jump.left>=rail.left-1&&jump.right<=rail.right+1;
 });
 assert.ok(await visible(),'visible draft and jump after magic');
 const revision=store.read().revision;
 for(const save of [false,true]){
  await story.focus();
  await move('spells');
  await page.locator('#book-add-spell').tap();
  const query=page.locator('#play-search-query');
  await query.fill('Тишина');
  const {width,height}=page.viewportSize();
  await page.setViewportSize({width:height,height:width});
  if(save){
   await query.press('Enter');
   await page.locator('[data-play-search-result]').filter({hasText:'Тишина'}).first().tap();
   await page.locator('#spellbook-status').selectOption('known');
   await page.locator('#spellbook-save').tap();
   await page.locator('#sync-status[data-state=ready]').waitFor();
  }else await page.keyboard.press('Escape');
  await page.locator('dialog[open]').waitFor({state:'hidden'});
  await move('hero');
  assert.equal(store.read().revision,revision+Number(save));
  assert.ok(await visible(),'visible draft and jump after rotating in spell search');
  // The number of visible lines may change after rotation.
  assert.deepEqual((await story.evaluate(snapshot)).slice(0,4),before.slice(0,4));
 }
 await move('hero');
 assert.equal(await page.evaluate(()=>scrollY),0,'reselecting the sheet returns to the top');
 await story.focus();
 await story.evaluate(el=>el.scrollIntoView({block:'center'}));
 assert.ok(await visible(),'restore a visible draft before leaving Magic');
 await move('spells');
 await move('library');
 await move('spells');
 await move('hero');
 assert.equal(await page.evaluate(()=>scrollY),0,'leaving Magic clears the return');
 await move('spells');
 await move('hero');
 assert.equal(await page.evaluate(()=>scrollY),0);
}

async function checkHistoryReturn(page,story,snapshot,width,height){
 const crest=page.locator('#session-menu-trigger');
 const settle=()=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
 const position=()=>page.evaluate(()=>{
  const field=document.querySelector('#hero-bio-input-backstory').getBoundingClientRect();
  const bar=document.querySelector('.hero-toolbar');
  const rail=bar.querySelector('.profile-sections');
  const bounds=rail.getBoundingClientRect();
  const button=document.querySelector('#hero-jump-backstory').getBoundingClientRect();
  return {top:field.top,bottom:field.bottom,edge:bar.getBoundingClientRect().bottom,left:rail.scrollLeft,
   buttonVisible:button.left>=bounds.left-1&&button.right<=bounds.right+1,
   fieldVisible:document.elementFromPoint(field.left+field.width/2,field.top+field.height/2)?.id==='hero-bio-input-backstory'};
 });
 const initial=await story.evaluate(snapshot);
 const sizes=[{width,height},{width:height,height:width},{width,height},{width,height,roundTrip:true}];
 for(const size of sizes){
  const before=await position();
  await crest.press('Enter');
  await page.locator('#sync-history-chip').press('Enter');
  await page.locator('#history-view').waitFor();
  if(size.roundTrip){
   await page.setViewportSize({width:height,height:width});
   await settle();
  }
  await page.setViewportSize({width:size.width,height:size.height});
  await settle();
  const old=await page.locator('#history-view').elementHandle();
  await page.locator('#history-refresh').press('Enter');
  await old.waitForElementState('hidden');
  await old.dispose();
  await page.keyboard.press('Escape');
  await page.locator('#dialog').waitFor({state:'hidden'});
  await settle();
  const after=await position();
  assert.ok(await crest.evaluate(el=>document.activeElement===el),'menu focus');
  assert.deepEqual((await story.evaluate(snapshot)).slice(0,4),initial.slice(0,4));
  assert.ok(after.fieldVisible&&after.top>=after.edge-1&&after.bottom<=size.height+1,JSON.stringify({size,after}));
  if(before.buttonVisible)assert.ok(after.buttonVisible,JSON.stringify({size,before,after}));
  if(size===sizes[0])assert.deepEqual(after,before);
 }
}

async function checkDenied(page){
 let command,writes=0;
 await page.route(endpoint,route=>{
  command=route.request().postDataJSON();writes++;
  return route.fulfill({status:403,json:{error:'Доступ изменился'}});
 });
 await page.locator('#sheet-edit').click();
 await page.locator('#hero-bio-input-goals').fill('Отправиться в путь');
 await page.locator('#sheet-save').click();
 const denied=page.locator('#sync-status[data-status=denied]');
 await denied.waitFor();
 await page.reload();await denied.waitFor();
 await page.locator('#session-menu-trigger').click();
 assert.equal(await page.locator('#sync-retry').count(),0);
 await setKeyboardHeight(page,192);
 const checkFrame=async id=>{
  const result=await page.locator('#'+id).evaluate(async el=>{
   await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
   const r=el.getBoundingClientRect(),panel=el.closest('.session-menu-panel');
   const top=panel.getBoundingClientRect().top+panel.clientTop;
   const bottom=Math.min(visualViewport.height,top+panel.clientHeight);
   const css=getComputedStyle(el),gap=parseFloat(css.outlineWidth)+parseFloat(css.outlineOffset);
   return {focused:document.activeElement===el,top,bottom,start:r.top-gap,end:r.bottom+gap,height:r.height};
  });
  assert.ok(result.focused&&result.start>=result.top-1&&result.end<=result.bottom+1,id+' '+JSON.stringify(result));
  if(id==='sync-draft')assert.ok(result.height>=44);
 };
 await page.locator('#campaign-settings').press('Enter');
 await checkFrame('picker-hint');
 assert.match(await page.locator('#picker-hint').innerText(),/Скачать черновик/);
 assert.doesNotMatch(await page.locator('#session-menu-content').innerText(),/Отправиться в путь/);
 await page.keyboard.press('Tab');
 await checkFrame('sync-draft');
 await downloadPending(page,page.locator('#sync-draft'),command);
 assert.equal(writes,1);
}

async function check(browser,[width,height,theme,control,dialogTarget]){
 const store=createFieldFixture({campaignPeople:true});
 const server=createApp(store);
 let context,page,release;
 try{
  await new Promise((ok,fail)=>{server.once('error',fail);server.listen(4337,'127.0.0.1',ok)});
  context=await browser.newContext({viewport:{width,height},hasTouch:true});
  context.setDefaultTimeout(7500);
  page=await context.newPage();
  const errors=[];
  context.on('weberror',error=>errors.push(error.error().message));
  await page.addInitScript(theme=>localStorage.setItem('skaz-theme',theme),theme);
  await page.goto(origin+'/#hero');
  if(denied){
   await checkDenied(page);
   assert.deepEqual(errors,[]);
   console.log(width,theme,'denied OK');
   return;
  }
  if(reload){
   await page.locator('#sync-status[data-state=ready]').waitFor();
   await checkConcurrentDraft(page,store,false);
   await checkSiblingDraft(page,store);
   assert.deepEqual(errors,[]);
   return;
  }
  const field=page.locator('#hero-bio-input-goals');
  const edit=page.locator('#sheet-edit');
  const save=page.locator('#sheet-save');
  const jump=section=>page.locator('#hero-jump-'+section).press('Enter');
  const start=store.read();
  // A long, inactive draft must survive both a delayed reply and leaving the sheet.
  // Both drafts can be visible. Return to the one the player was editing.
  await jump('goals');
  await edit.click();
  await field.fill('Найти маяк');
  const story=page.locator('#hero-bio-input-backstory');
  const snapshot=input=>[input.value,input.selectionStart,input.selectionEnd,input.selectionDirection,input.scrollTop];
  await jump('backstory');
  const text='\n'+'Дорога к маяку.\n'.repeat(24);
  await story.fill(text);
  await story.press('Control+End');
  await story.press('Shift+ArrowLeft');
  await page.waitForFunction(()=>document.querySelector('#hero-bio-input-backstory').scrollTop>0);
  const original=await story.evaluate(snapshot);
  assert.deepEqual(original.slice(0,4),[text,text.length-1,text.length,'backward']);
  await checkCampaignEditor(page,story,snapshot);
  assert.deepEqual(await story.evaluate(snapshot),original,'campaign round trip preserves bottom padding');
  assert.equal(await field.inputValue(),'Найти маяк');
  assert.equal(store.read().revision,start.revision);
  await checkHistoryReturn(page,story,snapshot,width,height);
  await checkMagicReturn(page,story,snapshot,store);
  const afterMagic=store.read().revision;
  await jump('goals');
  assert.equal(await field.inputValue(),'Найти маяк');
  // Delay only the first submission. The application still handles a real response.
  const gate=new Promise(open=>{release=open});
  await page.route(endpoint,async route=>{await gate;await route.continue()},{times:1});
  await Promise.all([page.waitForRequest(endpoint),save.press('Enter')]);
  await field.focus();
  await page.keyboard.press('End');
  await page.keyboard.insertText(' на острове');
  assert.equal(await field.inputValue(),'Найти маяк на острове');
  await field.press('Shift+ArrowLeft');
  const goals=await field.evaluate(snapshot);
  await jump('stats');
  for(let n=0;n<4;n++){
   await page.keyboard.press('Tab');
   if(await page.evaluate(()=>document.activeElement.id)===control)break;
  }
  const position=()=>page.evaluate(()=>{
   const el=document.activeElement,box=el.getBoundingClientRect();
   return {id:el.id,top:box.top,visible:el.contains(document.elementFromPoint(box.left+box.width/2,box.top+box.height/2))};
  });
  const before=await position();
  assert.equal(before.id,control);
  assert.ok(before.visible);
  assert.equal(store.read().revision,afterMagic);
  release();
  await page.locator('#hero-block-goals [role=status]').waitFor({state:'attached'});
  assert.deepEqual(await position(),before);
  assert.equal(store.read().revision,afterMagic+1);
  assert.equal(store.read().characterBiography.goals,'Найти маяк');
  await page.keyboard.press('Enter');
  await page.locator('#dialog[open] #'+dialogTarget).waitFor();
  await page.keyboard.press('Escape');
  await page.locator('#dialog[open]').waitFor({state:'detached'});
  assert.deepEqual(await position(),before);
  for(const route of ['spells','hero']){
   await page.evaluate(route=>{location.hash=route},route);
   await page.locator('body[data-page='+route+']').waitFor();
  }
  assert.deepEqual(await story.evaluate(snapshot),original);
  assert.deepEqual(await field.evaluate(snapshot),goals);
  await jump('backstory');
  // A focused rotation can align the caret with the last line. Exercise it
  // only after the independent, pixel-exact idle scroll assertions above.
  await story.focus();
  await checkKeyboardReturn(page,story,snapshot);
  await jump('backstory');
  await page.locator('#sheet-cancel').click();
  await page.locator('#sheet-edit').click();
  assert.equal(await story.inputValue(),text.trim());
  await jump('goals');
  assert.equal(await field.inputValue(),'Найти маяк');
  await field.fill('Найти маяк на острове');
  await save.press('Enter');
  await edit.waitFor();
  await page.reload();
  await edit.waitFor();
  assert.equal(await page.locator('#hero-block-goals .hero-biography-value').textContent(),'Найти маяк на острове');
  const end=store.read();
  assert.equal(end.revision,afterMagic+2);
  assert.deepEqual(end.context,start.context);
  // Exercise both outcomes in the same browser profile, including the narrow phone.
  const accept=width===320||width===1180;
  await checkConcurrentDraft(page,store,accept);
  await checkReadingPosition(page,store);
  if(width===320)await checkReadingRotation(page,store);
  assert.deepEqual(errors,[]);
  console.log(width,height,theme,control,accept?'overwrite':'cancel','OK');
 }finally{
  release?.();
  await context?.close();
  if(server.listening){server.closeAllConnections();await new Promise(ok=>server.close(ok));}
  store.close();
 }
}

const engine=executable?{executablePath:resolve(executable)}:{channel:'msedge'};
const browser=await chromium.launch({...engine,args:large?['--blink-settings=minimumFontSize=24']:[]});
try{
 console.log(browser.version());
 const selected=process.env.SKAZ_QA_WIDTH?profiles.filter(([width])=>String(width)===process.env.SKAZ_QA_WIDTH):profiles;
 assert.ok(selected.length);
 for(const profile of selected)await check(browser,profile);
}finally{await browser.close();}
