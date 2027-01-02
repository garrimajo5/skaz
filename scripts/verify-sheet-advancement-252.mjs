import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {openStore} from '../server/store.mjs';
import {reviewedFeatReferences} from '../server/catalog.mjs';
import {createApp} from '../server/app.mjs';
import {templateStats} from '../server/character-stats.mjs';

const {chromium}=createRequire(resolve(process.argv[2]))('playwright');
const large=process.argv.includes('--large-type');
const browser=await chromium.launch({
 ...(process.env.SKAZ_QA_ENGINE?{executablePath:process.env.SKAZ_QA_ENGINE}:{channel:'msedge'}),
 ignoreDefaultArgs:['--hide-scrollbars'],args:large?['--blink-settings=minimumFontSize=24']:[]
});
async function check(width,height,theme,defaults){
 const classAdvancement=true;
 const store=openStore(':memory:',{campaignPeople:true,classAdvancement,coinWalletWrites:true});
 const server=createApp(store,{classAdvancement});
 const page=await browser.newPage({hasTouch:true,viewport:{width,height}});
 page.setDefaultTimeout(5000);
 try{
  await new Promise((ok,fail)=>server.once('error',fail).listen(4337,'127.0.0.1',ok));
  const writes=[],errors=[];
  page.on('request',req=>{if(['POST','PUT'].includes(req.method()))writes.push(new URL(req.url()).pathname)});
  page.on('pageerror',err=>errors.push(err.message));
  await page.addInitScript(t=>localStorage.setItem('skaz-theme',t),theme);
  await page.goto('http://127.0.0.1:4337/#hero');
  const edit=page.locator('#sheet-edit'),save=page.locator('#sheet-save');
  await edit.waitFor();
  await page.evaluate(()=>document.fonts.ready);
  let start=store.read().revision,originalName;
  const undoProfile=process.argv.includes('--undo-profile');
  const advance=page.locator('#advance-class');
  const fill=page.getByRole('button',{name:'Заполнить характеристики',exact:true});
  const first=page.locator('#hero-number-str');
  const initiative=page.locator('#hero-number-initiative');
  const goals=page.locator('#hero-bio-input-goals');
  const dialog=page.locator('#dialog');
  const returnToSheet=async()=>{
   await advance.tap();
   await fill.press('Enter');
   await dialog.waitFor({state:'hidden'});
   await page.locator('#hero-number-str:focus').waitFor();
   await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
   assert.ok(await first.evaluate(el=>{
    const b=el.getBoundingClientRect();
    return el.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2));
   }),'Strength visible');
   assert.match(await first.getAttribute('aria-describedby'),/sheet-stats-hint/);
   assert.match(await page.locator('#sheet-stats-hint').innerText(),/перед повышением/);
   assert.ok(await save.getAttribute('aria-description'));
   assert.equal(store.read().revision,start);
  };

  // With no open sheet, preserve the standalone editor and its recovery path.
  await advance.tap();
  await fill.tap();
  await page.locator('#stats-str:focus').waitFor();
  await page.keyboard.press('Escape');
  await dialog.waitFor({state:'hidden'});
  await edit.tap();
  await returnToSheet();
  await page.locator('#sheet-cancel').tap();
  await edit.waitFor();
  assert.equal(store.read().revision,start);
  await edit.tap();
  assert.equal(await save.getAttribute('aria-description'),null);
  const number=defaults?await initiative.inputValue():'13';
  if(!defaults){
   await initiative.fill(number);
   await goals.fill('Путь на север');
   for(const id of ['edit-hero-health','edit-sheet','edit-profile']){
    await page.locator('#'+id).tap();
    if(id==='edit-profile'){
     originalName=await page.locator('#profile-name').inputValue();
     await page.locator('#profile-name').fill('Лис');
     await page.locator('#save-profile').tap();
    }else if(id==='edit-hero-health'){
     await page.locator('#resource-hp').fill('20');
     await page.locator('#resource-check').tap();
     await page.locator('#resource-confirm').tap();
    }else{
     await page.locator('#sheet-ancestry').fill('Эльф');
     await page.locator('#sheet-class').fill('Бард');
     await page.getByText('Проверить лист',{exact:true}).tap();
     await page.locator('#sheet-confirm').tap();
    }
    await dialog.waitFor({state:'hidden'});
    await page.locator('#'+id+':focus').waitFor();
    start++;
    assert.equal(store.read().revision,start);
    assert.equal(await initiative.inputValue(),number);
    assert.equal(await goals.inputValue(),'Путь на север');
   }
   assert.deepEqual(writes,['/api/workspace','/api/character-sheet','/api/workspace']);
   writes.length=0;
  }
  const story=page.locator('#hero-bio-input-backstory');
  const long=undoProfile||process.argv.includes('--long');
  const extra=id=>id.padEnd(3998,'я')+'🔥Север';
  if(long){
   await goals.fill(extra('Цели'));
   await story.fill(extra('История'));
   await page.setViewportSize({width:height,height:width});
  }
  await returnToSheet();
  if(long){
   assert.equal(await initiative.inputValue(),number);
   assert.equal(await goals.inputValue(),extra('Цели'));
   assert.equal(await story.inputValue(),extra('История'));
   assert.equal(await page.locator('textarea[aria-invalid=true]').count(),2);
   await page.setViewportSize({width,height});
   for(const [id,field,text] of [['goals',goals,defaults?'':'Путь на север'],['backstory',story,'Остров']]){
    await save.tap();
    await page.locator('#hero-bio-input-'+id+':focus').waitFor();
    await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
    const targets=['#hero-jump-'+id,'#sheet-save','#sheet-cancel','#hero-bio-input-'+id];
    if(!defaults&&id==='goals')targets.push('#undo');
    for(const target of targets)assert.ok(await page.locator(target).evaluate(el=>{
     const b=el.getBoundingClientRect();
     return el.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2));
    }),target+' after '+id);
    if(!defaults&&id==='goals'){
     const hint=await page.locator('#hero-bio-input-'+id+'-error').boundingBox();
     const undo=await page.locator('#undo').boundingBox();
     assert.ok(hint&&undo&&(hint.y+hint.height<=undo.y||undo.y+undo.height<=hint.y||
      hint.x+hint.width<=undo.x||undo.x+undo.width<=hint.x),'Undo overlaps the character count');
    }
    assert.deepEqual(writes,[]);
    assert.equal(store.read().revision,start);
    if(undoProfile&&!defaults&&id==='goals'){
     const changed=page.waitForResponse(r=>r.request().method()==='PUT'&&new URL(r.url()).pathname==='/api/workspace');
     await page.locator('#undo').tap();
     assert.ok((await changed).ok());
     await page.locator('#toast.show #undo').waitFor({state:'hidden'});
     assert.deepEqual(writes,['/api/workspace']);
     writes.length=0;
     start++;
     assert.equal(store.read().revision,start);
     assert.equal(await initiative.inputValue(),number);
     assert.equal(await goals.inputValue(),extra('Цели'));
     assert.equal(await story.inputValue(),extra('История'));
    }
    await field.fill(text);
    assert.equal(await field.getAttribute('aria-invalid'),null);
   }
  }
  assert.equal(await initiative.inputValue(),number);
  assert.equal(await goals.inputValue(),defaults?'':'Путь на север');
  assert.deepEqual(writes,[]);
  await save.tap();
  await edit.waitFor();
  assert.deepEqual(writes,['/api/character-biography']);
  assert.equal(store.read().revision,start+1);
  assert.equal(store.read().characterStats.initiative,Number(number));
  await page.reload();
  await advance.tap();
  if(defaults)await page.getByText('Заполнить класс и уровень',{exact:true}).waitFor();
  else{
   await page.locator('#dialog').waitFor();
   await dialog.getByText('Следующая глава твоей истории',{exact:true}).waitFor();
   const title=await dialog.innerText();
   const expected=undoProfile?originalName:'Лис';
   assert.ok(expected.trim());
   assert.ok(title.replace(/\s+/g,' ').includes(expected+' Уровень 1 → 2'));
  }
  assert.equal(await fill.count(),0);
  await page.keyboard.press('Escape');
  await edit.tap();
  assert.equal(await goals.inputValue(),defaults?'':'Путь на север');
  assert.equal(await initiative.inputValue(),number);
  if(long)assert.equal(await story.inputValue(),'Остров');
  assert.deepEqual(errors,[]);
  console.log(width,height,theme,{defaults,long,undoProfile},'standalone, cancel, focus, save and reload OK');
 }finally{
  await page.close();
  server.closeAllConnections();server.close();store.close();
 }
}
async function routeSpellbookWrites(page){
 await page.route('http://127.0.0.1:4337/api/spellbook',async route=>{
  const response=await route.fetch({headers:{...route.request().headers(),origin:'https://fixture.invalid'}});
  await route.fulfill({response});
 });
}
async function checkFourthCast(page,dialog,store){
 const before=store.read(),path='**/api/resources/change';
 const id='srd51:2014:spell:banishment';
 await page.keyboard.press('Escape');
 await dialog.waitFor({state:'hidden'});
 await page.route(path,async route=>{
  const response=await route.fetch({headers:{...route.request().headers(),origin:'https://fixture.invalid'}});
  await route.fulfill({response});
 });
 await page.locator('[data-page="play"]:visible').first().tap();
 const cast=page.locator('[data-play-cast="'+id+'"]:visible').first();
 await cast.waitFor();
 const form=dialog.locator('#play-cast-form');
 // A preview for a stale revision must never authorise the proposed spend.
 await page.route('**/api/resources/multiclass-cast?*',async route=>{
  const response=await route.fetch();
  await route.fulfill({response,json:{...await response.json(),revision:before.revision-1}});
 },{times:1});
 await cast.tap();
 await form.getByText(/Игра изменилась/).waitFor();
 assert.equal(await form.getByRole('button',{name:'Сотворить'}).isDisabled(),true);
 await form.getByRole('button',{name:'Выбрать вручную'}).tap();
 assert.match(await form.locator('#cast-counter-price').textContent(),/Ячейки 4 круга\s+−1 · 4\s+круг/);
 await page.keyboard.press('Escape');
 await dialog.waitFor({state:'hidden'});
 assert.equal(store.read().revision,before.revision);
 await cast.tap();
 await form.waitFor();
 await form.getByRole('button',{name:'Общая · 4 круг',pressed:true}).waitFor();
 assert.equal(await form.getByRole('button',{name:'Волшебник',pressed:true}).count(),1);
 assert.match(await form.locator('#source-preview').innerText(),/−1 ячейка · 4 круг$/);
 assert.equal(store.read().revision,before.revision);
 const [reply]=await Promise.all([page.waitForResponse(path,{timeout:5000}),form.getByRole('button',{name:'Сотворить'}).tap()]);
 assert.equal(reply.status(),200);
 const receipt=(await reply.json()).resourceReceipt;
 assert.equal(receipt.castingOrigin?.pool,'shared');
 assert.equal(receipt.castingOrigin.circle,4);
 const {classKey,sourceKey}=receipt.castingOrigin.source;
 assert.equal(before.multiclassProfile.classes.find(row=>row.key===classKey)?.classId,'wizard');
 assert.ok(before.multiclassProfile.spellSources.some(row=>row.sourceKey===sourceKey&&row.classKey===classKey&&row.catalogId===id));
 const after=store.read();
 assert.equal(after.revision,before.revision+1);
 assert.deepEqual(after.characterSheet.counters,[{id:'slot-four',name:'Ячейки 4 круга',current:0,max:3}]);
 assert.equal(after.state.concentration,'Изгнание');
 assert.deepEqual(after.spellbook,before.spellbook);
 await Promise.all([page.waitForResponse(path),page.locator('#undo:visible').tap()]);
 const undone=store.read();
 assert.equal(undone.revision,before.revision+2);
 assert.deepEqual(undone.characterSheet.counters,before.characterSheet.counters);
 assert.equal(undone.state.concentration,before.state.concentration);
}
async function checkFourthTransfer(page,dialog,view,original,store){
 const count=store.campaigns().length,attempts=[];
 const loseAnswer=process.argv.includes('--retry-import');
 let applied=null;
 const before=view.read(),rest='**/api/resources/multiclass-rest',upload='**/api/import/game-multiclass';
 for(const path of [rest,upload])await page.route(path,async route=>{
  const response=await route.fetch({headers:{...route.request().headers(),origin:'https://fixture.invalid'}});
  if(path===upload){
   attempts.push(route.request().postDataBuffer());
   if(loseAnswer&&attempts.length===1&&response.ok()){
    applied=await response.json();
    return route.abort('connectionreset');
   }
  }
  await route.fulfill({response});
 });
 await page.locator('#rest:visible').tap();
 await page.locator('#short-rest').tap();
 await dialog.getByLabel('Игровой день').fill('12');
 await dialog.getByRole('button',{name:'Проверить день'}).press('Enter');
 await dialog.getByLabel(/4 круг · потрачено 2/).selectOption('1');
 await dialog.getByText(/сумма кругов 4 из 4/).waitFor();
 const [reply]=await Promise.all([page.waitForResponse(rest),dialog.getByRole('button',{name:'Завершить короткий отдых'}).tap()]);
 assert.equal(reply.status(),200);
 const record=(await reply.json()).multiclassRest.arcaneRecovery;
 assert.deepEqual(record.warnings,[]);
 assert.equal(record.classLevel,7);
 assert.deepEqual(record.slots,[{counterId:'slot-four',circle:4,before:1,after:2,maximum:3}]);
 await dialog.waitFor({state:'hidden'});
 const saved=view.read();
 const untouched=original.read();
 assert.deepEqual(untouched.context,saved.context);
 assert.equal(saved.revision,before.revision+1);
 assert.deepEqual(saved.spellbook,before.spellbook);
 await page.locator('#session-menu-trigger:visible').tap();
 await page.locator('#data-settings:visible').tap();
 const [download]=await Promise.all([page.waitForEvent('download',{timeout:5000}),page.locator('#export-active').tap()]);
 assert.equal(download.suggestedFilename(),'skaz-game-multiclass.json');
 const bytes=[];
 for await(const part of await download.createReadStream())bytes.push(part);
 await download.delete();
 const buffer=Buffer.concat(bytes),file=JSON.parse(buffer.toString('utf8'));
 const withText=page.viewportSize().width===820;
 assert.equal(file.game.schemaVersion,withText?17:16);
 if(withText)assert.equal(file.game.characterBiography.goals,'Найти белую башню');
 assert.deepEqual(file.arcaneRecoveries,[record]);
 const submit=page.locator('#confirm-active-import');
 async function preview(){
  await page.locator('#import-state').setInputFiles({name:'synthetic.json',mimeType:'application/json',buffer});
  await submit.waitFor();
  assert.equal(view.read().revision,saved.revision);
 }
 await preview();
 await page.keyboard.press('Escape');
 await dialog.waitFor({state:'hidden'});
 assert.deepEqual(view.read().context,saved.context);
 await page.locator('#session-menu-trigger:visible').tap();
 await page.locator('#data-settings:visible').tap();
 await preview();
 assert.equal(store.campaigns().length,count);
 let send=submit;
 if(loseAnswer){
  await submit.press('Enter');
  await dialog.waitFor({state:'hidden'});
  await page.locator('#session-menu-trigger:visible').press('Enter');
  send=page.locator('#sync-retry:visible');
  await send.waitFor();
  assert.ok(applied);
  assert.equal(store.campaigns().length,count+1);
  assert.deepEqual(view.read().context,applied.context);
 }
 const [answer]=await Promise.all([page.waitForResponse(upload),send.press('Enter')]);
 assert.equal(answer.status(),200);
 await dialog.waitFor({state:'hidden'});
 const restored=view.read();
 const result=await answer.json();
 assert.equal(store.campaigns().length,count+1);
 assert.equal(attempts.length,loseAnswer?2:1);
 assert.equal(Boolean(result.replayed),loseAnswer);
 if(loseAnswer){
  assert.deepEqual(attempts[1],attempts[0]);
  assert.deepEqual(result.context,applied.context);
  assert.equal(result.revision,applied.revision);
  await send.waitFor({state:'hidden'});
 }
 assert.deepEqual(restored.context,result.context);
 assert.notEqual(restored.context.characterId,saved.context.characterId);
 assert.notEqual(restored.context.campaignId,saved.context.campaignId);
 assert.equal(restored.characterSheet.level,10);
 assert.deepEqual(restored.characterSheet.counters,saved.characterSheet.counters);
 assert.deepEqual(restored.spellbook,saved.spellbook);
 assert.deepEqual(restored.characterBiography,saved.characterBiography);
 for(const key of ['classes','spellSources','slotBindings'])assert.deepEqual(restored.multiclassProfile[key],saved.multiclassProfile[key],key);
 const copy=view.exportActive('with-multiclass');
 assert.deepEqual(copy.arcaneRecoveries,[record]);
 assert.equal(file.classGraph.events.length,1);
 assert.deepEqual(copy.classGraph.events,file.classGraph.events);
 await page.reload();
 await page.locator('[data-page="play"]:visible').first().tap();
 await page.locator('#rest:visible').tap();
 await page.locator('#short-rest').tap();
 await dialog.getByLabel('Игровой день').fill('12');
 await dialog.getByRole('button',{name:'Проверить день'}).tap();
 await dialog.getByText(/В этот день уже использовано: 1/).waitFor();
 await dialog.getByLabel(/4 круг · потрачено 1/).waitFor();
 assert.equal(view.read().revision,restored.revision);
 const other=original.read();
 for(const key of ['context','characterSheet','characterStats','characterBiography','spellbook','multiclassProfile']){
  assert.deepEqual(other[key],untouched[key],key);
 }
 console.log('M02 · IV 1/3 → 2/3, перенос через меню, история и день 12 OK · запросов',attempts.length,'· новых кампаний',store.campaigns().length-count);
}
async function checkReady(page,dialog,store){
 const before=store.read();
 const book=page.locator('.personal-book');
 await routeSpellbookWrites(page);
 await book.locator('[data-personal-spell]').filter({hasText:'Изгнание'}).press('Enter');
 const statusField=page.locator('#spellbook-status');
 assert.match(await statusField.innerText(),/Подготовлено · Волшебник/);
 await statusField.selectOption('prepared');
 await page.locator('#spellbook-save').tap();
 await dialog.waitFor({state:'hidden'});
 await book.getByText('Магический глаз',{exact:true}).waitFor();
 const after=store.read();
 assert.equal(after.revision,before.revision+1);
 assert.deepEqual(after.state.slots,before.state.slots);
 assert.deepEqual(after.characterSheet.counters,before.characterSheet.counters);
 const status=id=>after.spellbook.find(row=>row.catalogId==='srd51:2014:spell:'+id)?.status;
 assert.equal(status('arcane-eye'),'known');
 assert.equal(status('banishment'),'prepared');
 await book.locator('[data-book-scope="prepared"]').tap();
 await book.getByText('Изгнание',{exact:true}).waitFor();
 await book.locator('.book-cast-link').tap();
 for(const reload of [false,true]){
  if(reload)await page.reload();
  const spells=page.locator('[data-play-read="spell"]');
  await spells.filter({hasText:'Изгнание'}).waitFor();
  assert.equal(await spells.count(),1);
  assert.equal(await spells.first().getAttribute('data-id'),'srd51:2014:spell:banishment');
  assert.match(await spells.first().locator('..').innerText(),/Записать вручную/);
  assert.equal(store.read().revision,after.revision);
 }
}
async function checkPreparationCycle(page,dialog,store){
 const book=page.locator('.personal-book');
 const cards=book.locator('[data-personal-spell]');
 const empty=book.locator('[data-book-empty]');
 const before=store.read();
 await routeSpellbookWrites(page);
 async function markBoth(status,label){
  for(let i=0;i<2;i++){
   await cards.first().press('Enter');
   await page.locator('#spellbook-status').selectOption(status);
   await page.locator('#spellbook-save').tap();
   await dialog.waitFor({state:'hidden'});
   if(i===0)await cards.nth(1).waitFor({state:'detached'});
   else await empty.waitFor();
   const target=i===0?cards.first():empty;
   await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
   assert.ok(await target.evaluate(node=>{
    const rect=node.getBoundingClientRect();
    return document.activeElement===node&&node.contains(document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2));
   }),'visible focus after marking '+status);
  }
  assert.ok((await book.innerText()).includes('«'+label+'» (2)'));
  assert.deepEqual(store.read().spellbook.map(row=>row.status),[status,status]);
 }
 await markBoth('prepared','Подготовлено');
 await book.getByRole('button',{name:'Открыть «Подготовлено» (2)'}).press('Enter');
 assert.ok(await cards.first().evaluate(node=>node===document.activeElement));
 await markBoth('known','Изучено');
 const after=store.read();
 assert.equal(after.revision,before.revision+4);
 assert.deepEqual(after.state.slots,before.state.slots);
 assert.deepEqual(after.characterSheet.counters,before.characterSheet.counters);
 assert.deepEqual(after.spellbook,before.spellbook);
}
// A confirmed multiclass label can take three lines. A summon has no wallet.
// The same HP tap must still reach the selected actor after switching.
async function checkRaisedHeroAndSummon(page,{name,hits,max}){
 const tap=selector=>page.locator(selector).first().tap();
 const box=async selector=>{
  const rect=await page.locator(selector).boundingBox();
  assert.ok(rect,selector);
  return rect;
 };
 await tap('[data-page=play]:visible');
 const health='#workspace-health',manager='#play-summons';
 const landscape=async(previous)=>{
  if(page.viewportSize().width!==820)return null;
  await page.setViewportSize({width:1180,height:820});
  try{
   await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))));
   const rect=await box(health);
   const target=await page.locator(health).evaluate((el,r)=>{
    return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
   },previous??rect);
   assert.ok(target,'HP not tappable after rotation');
   if(previous){
    assert.ok(Math.abs(rect.x-previous.x)<=2,'landscape HP moved horizontally');
    assert.ok(Math.abs(rect.y-previous.y)<=2,'landscape HP moved vertically');
   }
   return rect;
  }finally{
   await page.setViewportSize({width:820,height:1180});
   await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))));
  }
 };
 const wide=await landscape();
 const initial=await box(health),roster=await box(manager),turn=await box('#play-turn-attack');
 const label=await page.locator(health).getAttribute('aria-label');
 await tap(manager);
 const form=page.locator('#play-summon-form');
 await form.locator('[name=name]').fill(name);
 await form.locator('[name=hp]').fill(String(hits));
 await form.locator('[name=maximum]').fill(String(max));
 await form.locator('[type=submit]').tap();
 const actor=page.locator('.play-screen[data-play-summon-id]');
 await actor.waitFor();
 const id=await actor.getAttribute('data-play-summon-id');
 await landscape(wide);
 const hp=await box(health);
 // The longer value may need to grow to the left on a phone.
 if(max<100)assert.ok(Math.abs(initial.x-hp.x)<=2,'ordinary HP moved horizontally');
 assert.ok(Math.abs(initial.y-hp.y)<=2,'HP moved vertically');
 assert.ok(await page.locator(health).evaluate(button=>button.scrollWidth<=button.clientWidth+1),'clipped HP');
 assert.deepEqual(await box(manager),roster);
 assert.deepEqual(await box('#play-turn-attack'),turn);
 await page.touchscreen.tap(initial.x+initial.width/2,initial.y+initial.height/2);
 const current=form.locator('[name=hp]');
 await current.waitFor();
 assert.equal(await current.inputValue(),String(hits));
 assert.equal(await form.locator('[name=maximum]').inputValue(),String(max));
 assert.equal(await form.locator('[name=name]').count(),0);
 await current.fill('0');
 await current.press('Enter');
 await form.waitFor({state:'hidden'});
 assert.equal(await actor.getAttribute('data-play-summon-id'),id);
 assert.ok((await page.locator(health).getAttribute('aria-label')).startsWith('Хиты: 0 из '+max+'.'));
 await tap('#play-actor-next');
 assert.equal(await page.locator(health).getAttribute('aria-label'),label);
 assert.deepEqual(await box(health),initial);
 await tap('#play-actor-next');
 assert.equal(await actor.getAttribute('data-play-summon-id'),id);
 await tap('#play-remove-active-summon');
 await tap('#play-confirm-remove-summon');
 assert.equal(await page.locator('#play-actor-next').count(),0);
 await landscape(wide);
 assert.deepEqual(await box(health),initial);
 await tap('#workspace-hero-link');
 await page.locator('#advance-class').waitFor();
}

// The standalone fixture does not expose the individual multiclass route.
// Use one synthetic owner in memory. Opening the wizard must never save a draft.
async function checkDraftSource(composition=null,scenario=''){
 const retry=scenario==='--composition-retry'||process.argv.includes('--retry-manual'),conflict=scenario==='--composition-conflict',cancel=scenario==='--composition-cancel';
 const ready=scenario==='--composition-ready',unknown=scenario==='--composition-unknown';
 const otherWindow=scenario==='--composition-other-window';
 const saveFeat=scenario==='--composition-feat',readback=otherWindow||scenario==='--composition-readback';
 const wizardFirst=scenario==='--composition-first',reversed=scenario==='--composition-reversed';
 const checkNextLevel=scenario==='--composition'||reversed||wizardFirst||saveFeat;
 const boundFourth=ready&&process.argv.includes('--bound-fourth');
 const options={classAdvancement:true,multiclassRead:true,multiclassWrites:true,featWrites:checkNextLevel||boundFourth};
 const store=openStore(':memory:',options);
 const userId='sheet-level-test';
 const sessions={authenticate:()=>userId,check:()=>userId,login(){throw Error('No login in fixture');},logout(){}};
 const server=createApp(store,{classAdvancement:true,sessions,individualWrites:true,publicOrigin:'https://fixture.invalid'});
 try{
  store.catalog.installBundled({version:store.catalog.previewBundled().version});
  // The baseline bundle does not install the separately reviewed feat catalog.
  const feats=options.featWrites?reviewedFeatReferences():[];
  if(options.featWrites)store.catalog.importEntries({schemaVersion:1,entries:feats},{apply:true,withBundledLinks:true});
  const {campaignId,characterId}=store.read().context;
  const command=data=>({characterId,expectedRevision:store.read().revision,mutationId:crypto.randomUUID(),...data});
  const stats=structuredClone(templateStats);
  // M02 uses Intelligence 16, unlike the default example sheet.
  if(boundFourth)stats.abilities.int=16;
  store.saveCharacterStats(command({stats}));
  if(process.argv.includes('--transfer-fourth')&&composition?.[0]===820){
   store.saveCharacterBiography(command({changes:{goals:'Найти белую башню'}}));
  }
  const manualSlots=composition?[{id:'slot-four',name:'Ячейки 4 круга',current:0,max:2}]:[];
  store.saveCharacterSheet(command({sheet:{ruleset:'5e-2014',ancestry:'',className:unknown?'Изобретатель / Волшебник':reversed?'Волшебник 6 / Изобретатель 3':'Изобретатель 3 / Волшебник 6',subclass:'',level:9,counters:manualSlots}}));
  store.access.apply({action:'bootstrap-owner',userId,displayName:'Тестовый герой',campaignId,characterId});
  if(!composition)store.forUser(userId,'sheet-level-view',{write:true}).confirmMulticlass(command({
   version:1,classes:[{classId:'artificer',level:3},{classId:'wizard',level:6}],firstClassId:'artificer'
  }));
  const start=store.read().revision;
  await new Promise((ok,fail)=>server.once('error',fail).listen(4337,'127.0.0.1',ok));
  for(const [width,height,theme] of composition?[composition]:[[320,568,'coal'],[568,320,'atlas'],[820,1180,'polar'],[1180,820,'coal'],[1512,982,'polar']]){
   const page=await browser.newPage({hasTouch:true,viewport:{width,height}});
   page.setDefaultTimeout(5000);
   try{
    const writes=[],errors=[];
    page.on('request',req=>{if(!['GET','HEAD'].includes(req.method()))writes.push(new URL(req.url()).pathname);});
    page.on('pageerror',err=>errors.push(err.message));
    await page.addInitScript(t=>localStorage.setItem('skaz-theme',t),theme);
    if(process.argv.includes('--transfer-fourth'))await page.addInitScript(()=>sessionStorage.setItem('skaz-tab-id','sheet-level-view'));
    await page.goto('http://127.0.0.1:4337/#hero');
    if(composition){
     const go=key=>page.locator('[data-page="'+key+'"]:visible').first().tap();
     if(ready){
      await go('spells');
      await page.locator('.personal-book [data-book-empty]').waitFor();
      await go('hero');
     }
     // Model the HTTPS reverse proxy only for this in-memory fixture.
     const attempts=new Map();
     // Hold the first reply until the second physical tap, independent of server speed.
     const doubleTap=scenario==='--composition'||reversed?Promise.withResolvers():null;
     const confirm='/api/class-advancement/multiclass-confirm',raise='/api/class-advancement/multiclass-raise';
     let reads=0;
     const reread=readback?Promise.withResolvers():null;
     if(readback)await page.route('http://127.0.0.1:4337/api/class-advancement/classes*',async route=>{
      if(!writes.includes(confirm))return route.continue();
      reads++;
      if(reads===2)await reread.promise;
      if(reads<=2)return route.abort('connectionreset');
      return route.continue();
     });
     const laterHp=process.argv.includes('--later-hp');
     if(laterHp)assert.ok(process.argv.includes('--manual-first'));
     const dropResponses=new Set(retry?[confirm,raise]:[]);
     await page.route('http://127.0.0.1:4337/api/class-advancement/multiclass-*',async route=>{
      const req=route.request(),path=new URL(req.url()).pathname;
      const response=await route.fetch({headers:{...req.headers(),origin:'https://fixture.invalid'}});
      if(response.ok()&&dropResponses.has(path)){
       const bodies=attempts.get(path)??[];
       bodies.push(req.postDataBuffer());
       attempts.set(path,bodies);
       if(bodies.length===1)return route.abort('connectionreset');
      }
      if(laterHp&&path===confirm&&response.ok()){
       store.update(command({state:{...store.read().state,hp:21},label:'Внешнее сохранение после подтверждения'}));
      }
      if(doubleTap&&path===confirm)await doubleTap.promise;
      await route.fulfill({response});
     });
     const expected=path=>retry?[path,path]:[path];
     function assertRetries(){
      for(const path of dropResponses){
       const bodies=attempts.get(path);
       assert.equal(bodies.length,2);
       assert.ok(bodies[0]?.length&&bodies[0].equals(bodies[1]),'retry changed request: '+path);
      }
     }
     async function repeat(path,revision){
      const button=dialog.getByRole('button',{name:'Повторить сохранение'});
      await button.waitFor();
      assert.equal(store.read().revision,revision);
      if(width>600&&!unknown)await page.setViewportSize(path===confirm?{width:height,height:width}:{width,height});
      await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
      assert.ok(await button.evaluate(el=>{
       const r=el.getBoundingClientRect();
       return el===document.activeElement&&el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
      }),'retry reachable with focus: '+path);
      if(path===confirm)await page.keyboard.press('Enter');
      else await button.tap();
     }
     const dialog=page.locator('#dialog');
     await page.locator('#advance-class').tap();
     const save=dialog.getByRole('button',{name:'Подтвердить состав',exact:true});
     await save.waitFor();
     const levels=dialog.locator('input[type=number]');
     assert.equal(await dialog.locator('button.primary:visible').count(),1);
     for(const row of await dialog.locator('.advancement-composition-row').all()){
      const [picker,level]=await Promise.all([row.locator('select').boundingBox(),row.locator('input').boundingBox()]);
      const remove=await row.locator('button').boundingBox();
      assert.ok(remove.width>=44&&remove.height>=44&&remove.x>=level.x+level.width&&remove.x+remove.width<=width);
      assert.ok(picker.height>=44&&level.height>=44);
      if(large&&picker.y!==level.y){
       assert.ok(picker.y+picker.height<level.y&&picker.width>=level.width+remove.width);
       assert.equal(level.y,remove.y);
      }else{
       assert.equal(picker.y,level.y);
       assert.ok(picker.x+picker.width<level.x);
      }
     }
     const recover=dialog.getByRole('button',{name:/Волшебник 6 → 7 — подтвердить текущий состав/});
     const keyboard=process.argv.includes('--keyboard');
     if(unknown){
      const picks=dialog.locator('.advancement-composition-row select');
      await picks.first().selectOption('artificer');
      await levels.first().fill('3');
      await levels.first().press('Enter');
      assert.ok(await picks.nth(1).evaluate(el=>el===document.activeElement));
      await picks.nth(1).selectOption('wizard');
      await levels.nth(1).fill('7');
      await save.tap();
      const error=dialog.getByText(/Сумма уровней: 10 из 9.*до повышения/);
      await error.waitFor();
      assert.ok(await error.evaluate(el=>{
       const r=el.getBoundingClientRect();
       return el===document.activeElement&&el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
      }));
      assert.deepEqual(writes,[]);
      assert.equal(await levels.nth(1).inputValue(),'7');
      if(process.env.SKAZ_COMPOSITION_SHOTS)await page.screenshot({path:resolve(process.env.SKAZ_COMPOSITION_SHOTS,'manual-'+width+'.png')});
      const correct=dialog.getByRole('button',{name:'Волшебник 6 → 7',exact:true});
      const typed=process.argv.includes('--typed-correction');
      if(typed){
       await levels.nth(1).fill('6');
       await levels.nth(1).press('Enter');
      }else if(keyboard){
       await page.keyboard.press('Tab');
       await page.keyboard.press('Tab');
       assert.ok(await correct.evaluate(el=>el===document.activeElement));
       await page.keyboard.press('Enter');
      }else await correct.tap();
      assert.equal(await levels.nth(1).inputValue(),'6');
      assert.ok(await save.evaluate(el=>el===document.activeElement));
      assert.equal(await error.isVisible(),false);
      assert.deepEqual(writes,[]);
      if(process.argv.includes('--first-conflict')){
       await dialog.getByLabel('Первый класс, если известен').selectOption('artificer');
       const other=store.forUser(userId,'other-window',{write:true});
       other.confirmMulticlass(command({version:1,classes:[{classId:'artificer',level:3},{classId:'wizard',level:6}],firstClassId:'wizard'}));
       await save.tap();
       await dialog.getByRole('button',{name:'Обновить план'}).tap();
       await dialog.locator('.advancement-class-card').first().waitFor();
       if(process.env.SKAZ_COMPOSITION_SHOTS)await page.screenshot({path:resolve(process.env.SKAZ_COMPOSITION_SHOTS,'origin-'+width+'.png')});
       const warning=dialog.getByRole('alert').filter({hasText:'Первый класс'});
       assert.equal(await warning.count(),1);
       assert.match(await warning.innerText(),/Первый класс в листе — Волшебник.*Изобретатель/);
       const next=dialog.getByRole('button',{name:/^Далее/});
       assert.ok(await next.isDisabled());
       assert.equal(await dialog.getByRole('radio',{checked:true}).count(),0);
       await dialog.locator('.advancement-class-choice').filter({hasText:'Волшебник'}).tap();
       await next.tap();
       await dialog.getByText(/Волшебник · 6\s*→\s*7/).first().waitFor();
       assert.deepEqual(writes,[confirm]);
       assert.equal(store.read().revision,start+1);
       assert.equal(store.read().characterSheet.level,9);
       assert.deepEqual(errors,[]);
       console.log(width,'origin conflict: saved first class shown, explicit selection, no extra write');
       continue;
      }
      const manualFirst=process.argv.includes('--manual-first');
      if(manualFirst){
       const first=dialog.getByLabel('Первый класс, если известен');
       await first.selectOption('artificer');
       await save.tap();
      }
      if(process.argv.includes('--manual-conflict')||process.argv.includes('--manual-raised')){
       const raised=process.argv.includes('--manual-raised');
       const other=store.forUser(userId,'other-window',{write:true});
       if(raised){
        other.confirmMulticlass(command({version:1,classes:[{classId:'artificer',level:3},{classId:'wizard',level:6}],firstClassId:null}));
        const key=other.read().multiclassProfile.classes.find(row=>row.classId==='wizard').key;
        other.raiseMulticlass(command({version:1,classKey:key,hitPoints:{kind:'fixed'},choice:{kind:'manual'},reviewedManually:true}));
       }else store.saveCharacterBiography(command({changes:{goals:'Найти белую башню'}}));
       await page.keyboard.press('Enter');
       await dialog.getByRole('button',{name:'Обновить план'}).tap();
       if(!raised){
        await save.waitFor();
        assert.deepEqual(await levels.evaluateAll(inputs=>inputs.map(input=>input.value)),['3','6']);
        assert.deepEqual(writes,[confirm]);
        await save.tap();
       }
       await dialog.locator('.advancement-class-card').first().waitFor();
       if(process.env.SKAZ_COMPOSITION_SHOTS)await page.screenshot({path:resolve(process.env.SKAZ_COMPOSITION_SHOTS,(raised?'raised':'note')+'-'+width+'.png')});
       assert.equal(store.read().revision,start+2);
       assert.equal(store.read().characterSheet.level,raised?10:9);
       assert.deepEqual(writes,raised?[confirm]:[confirm,confirm]);
       const next=dialog.getByRole('button',{name:/^Далее/});
       assert.equal(await next.isDisabled(),raised);
       if(raised){
        assert.equal(await dialog.getByRole('radio',{checked:true}).count(),0);
        const warning=dialog.getByText(/Волшебник · текущий уровень 7/);
        assert.ok(await warning.evaluate(node=>{
         const r=node.getBoundingClientRect();
         return node.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
        }));
        await page.keyboard.press('Escape');
        await dialog.waitFor({state:'hidden'});
        await page.locator('.play-hero-name').filter({hasText:'Волшебник 7 · 10 уровень'}).first().waitFor();
        assert.deepEqual(writes,[confirm]);
       }else{
        assert.ok(await dialog.getByRole('radio',{name:/^Волшебник/}).isChecked());
        await next.tap();
        await dialog.getByText(/Волшебник · 6\s*→\s*7/).first().waitFor();
       }
       assert.deepEqual(errors,[]);
       console.log(width,raised?'prior promotion requires a new selection':'unrelated revision keeps wizard');
       continue;
      }
      if(!manualFirst)await page.keyboard.press('Enter');
      if(retry)await repeat(confirm,start+1);
      await dialog.locator('.advancement-class-card').first().waitFor();
      assert.deepEqual(writes,expected(confirm));
      assert.equal(store.read().revision,start+(laterHp?2:1));
      assert.equal(store.read().characterSheet.level,9);
      assert.deepEqual(errors,[]);
      if(manualFirst){
       const profile=store.forUser(userId,'sheet-level-view').read().multiclassProfile;
       assert.equal(profile.classes.find(row=>row.key===profile.firstClassKey)?.classId,'artificer');
       if(process.env.SKAZ_COMPOSITION_SHOTS)await page.screenshot({path:resolve(process.env.SKAZ_COMPOSITION_SHOTS,'manual-first-'+width+'.png')});
      }
      if(!typed){
       const selected=dialog.getByRole('radio',{name:/^Волшебник/});
       assert.ok(await selected.isChecked());
       assert.ok(await selected.evaluate(el=>el===document.activeElement));
       await dialog.getByRole('button',{name:/^Далее/}).tap();
       await dialog.getByText(/Волшебник · 6\s*→\s*7/).first().waitFor();
      }
      await page.keyboard.press('Escape');
      await dialog.waitFor({state:'hidden'});
      if(laterHp){
       const strip=page.locator('.play-hp-summary:visible').first();
       try{await strip.filter({hasText:/21\s*\/\s*38/}).waitFor({timeout:3000});}
       finally{
        if(process.env.SKAZ_COMPOSITION_SHOTS)await page.screenshot({path:resolve(process.env.SKAZ_COMPOSITION_SHOTS,'later-hp-'+width+'.png')});
       }
       assert.deepEqual(writes,[confirm]);
       assert.deepEqual(errors,[]);
       console.log(width,'after confirmation: Wizard selected, fresh HP on close');
       continue;
      }
      await page.reload();
      await page.locator('#advance-class').tap();
      await dialog.locator('.advancement-class-card').first().waitFor();
      assert.equal(await dialog.getByRole('radio',{name:/^Волшебник.*6\s*→\s*7/}).count(),1);
      assert.deepEqual(writes,expected(confirm));
      assert.equal(store.read().characterSheet.level,9);
      assert.deepEqual(errors,[]);
      const assertHealth=async maximum=>{
       const {state}=store.read();
       assert.deepEqual([state.hp,state.maxHp],[28,maximum]);
       const hits=page.locator('#hero-hp-value');
       await hits.waitFor({state:'attached'});
       assert.equal((await hits.textContent()).replace(/\s/g,''),'28/'+maximum);
      };
      await assertHealth(38);
      if(!typed){
       // Resume after cancellation. Explicitly choose Wizard again and commit once.
       await dialog.locator('label.advancement-class-choice').filter({hasText:'Волшебник'}).tap();
       const next=dialog.getByRole('button',{name:/^Далее/});
       await next.tap();
       const method=dialog.getByLabel('Способ',{exact:true});
       if(keyboard){
        await method.selectOption('manual');
        await dialog.getByLabel('Новый максимум',{exact:true}).fill('45');
       }
       const maximum=keyboard?45:44;
       const summary='Максимум хитов: 38 → '+maximum+'. Текущие: 28.';
       assert.ok((await dialog.locator('.advancement-hit-preview').innerText()).includes(summary));
       await next.tap();
       await dialog.getByRole('searchbox',{name:'Найти заклинание'}).waitFor();
       await next.tap();
       await dialog.getByRole('checkbox',{name:/Остальные классовые эффекты/}).check();
       await dialog.getByRole('button',{name:'Проверить повышение'}).tap();
       const apply=dialog.getByRole('button',{name:'Подтвердить повышение'});
       await apply.waitFor();
       assert.ok((await dialog.innerText()).includes(summary));
       assert.deepEqual(writes,expected(confirm));
       await assertHealth(38);
       await apply.tap();
       if(retry)await repeat(raise,start+2);
       await dialog.waitFor({state:'hidden'});
       await page.reload();
       await page.locator('#advance-class').waitFor();
       assert.match(await page.locator('.play-hero-name').first().innerText(),/Изобретатель 3 \/ Волшебник 7 · 10 уровень/);
       await assertHealth(maximum);
       assert.equal(store.read().characterSheet.level,10);
       assert.deepEqual(writes,[...expected(confirm),...expected(raise)]);
       assertRetries();
       assert.equal(store.read().revision,start+2);
       assert.deepEqual(store.read().characterSheet.counters,manualSlots);
       assert.deepEqual(errors,[]);
       console.log(width,'resumed 3/7, HP 28/'+maximum+' after reload OK',retry?'both replies lost and replayed':'');
      }
      console.log(width,'unknown class split · 10/9 corrected 3/6, one confirmation, cancel and reload OK');
      continue;
     }
     if(wizardFirst){
      const first=dialog.getByLabel('Первый класс, если известен');
      const available=()=>first.locator('option').evaluateAll(nodes=>nodes.map(option=>option.value));
      assert.deepEqual(await available(),['','artificer','wizard']);
      assert.equal(await first.inputValue(),'');
      await first.selectOption('wizard');
      await dialog.getByRole('button',{name:'Добавить строку'}).tap();
      const extra=dialog.locator('.advancement-composition-row').nth(2).locator('select');
      await extra.selectOption('fighter');
      assert.deepEqual(await available(),['','artificer','wizard','fighter']);
      assert.equal(await first.inputValue(),'wizard');
      await dialog.getByRole('button',{name:'Убрать класс 3'}).tap();
      assert.deepEqual(await available(),['','artificer','wizard']);
      assert.equal(await first.inputValue(),'wizard');
     }
     const wizardLevel=levels.nth(reversed?0:1);
     assert.equal(await wizardLevel.inputValue(),'6');
     async function setKeyboard(open){
      return page.evaluate(async shown=>{
       if(shown)Object.defineProperty(visualViewport,'height',{configurable:true,value:Math.floor(innerHeight*0.56)});
       else delete visualViewport.height;
       visualViewport.dispatchEvent(new Event('resize'));
       await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))));
       return visualViewport.height;
      },open);
     }
     if(keyboard)await wizardLevel.tap();
     else await wizardLevel.focus();
     const limit=keyboard?await setKeyboard(true):height;
     const beforeInput=await wizardLevel.boundingBox(),beforeSave=await save.boundingBox();
     if(large&&reversed&&process.env.SKAZ_COMPOSITION_SHOTS)await page.screenshot({path:resolve(process.env.SKAZ_COMPOSITION_SHOTS,'before-first-'+width+'.png'),clip:{x:0,y:0,width,height:limit}});
     if(doubleTap||keyboard){
      await page.keyboard.press('Control+a');
      await page.keyboard.press('Backspace');
      assert.equal(await wizardLevel.inputValue(),'');
      assert.deepEqual(writes,[]);
      await page.keyboard.press('7');
     }else await wizardLevel.fill('7');
     assert.ok(await wizardLevel.evaluate(el=>el===document.activeElement));
     assert.deepEqual(writes,[]);
     if(process.env.SKAZ_COMPOSITION_SHOTS)await page.screenshot({
      path:resolve(process.env.SKAZ_COMPOSITION_SHOTS,(keyboard?'keyboard-':'direct-')+width+'.png'),
      ...(keyboard?{clip:{x:0,y:0,width,height:limit}}:{})
     });
     assert.equal(await recover.count(),1,'One explicit confirmation directly after typing 7');
     const afterInput=await wizardLevel.boundingBox(),afterSave=await recover.boundingBox();
     assert.deepEqual(afterInput,beforeInput,'the focused level must not move');
     assert.deepEqual(afterSave,beforeSave,'the primary action must stay in place');
     assert.ok(afterSave.y>=0&&afterSave.y+afterSave.height<=limit,'confirmation under keyboard');
     if(keyboard){
      assert.ok(afterInput.y>=0&&afterInput.y+afterInput.height<=limit);
      assert.ok(await wizardLevel.evaluate(el=>{
       const r=el.getBoundingClientRect();
       return document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)===el;
      }));
     }
     assert.equal(await save.count(),0);
     assert.equal(await dialog.locator('button.primary:visible').count(),1);
     assert.ok(await recover.evaluate(el=>{const r=el.getBoundingClientRect();return el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));}),'recovery within reach');
     if(conflict){
      // Another edit changed only the class split, not the overall level.
      store.saveCharacterSheet(command({sheet:{ruleset:'5e-2014',ancestry:'',className:'Изобретатель 4 / Волшебник 5',subclass:'',level:9,counters:manualSlots}}));
      await recover.tap();
      await dialog.getByRole('button',{name:'Обновить план'}).tap();
      await save.waitFor();
      assert.match(await dialog.innerText(),/Изобретатель 4 \/ Волшебник 5/);
      assert.deepEqual(await levels.evaluateAll(inputs=>inputs.map(input=>input.value)),['4','5']);
      assert.equal(store.read().revision,start+1);
      assert.deepEqual(writes,[confirm]);
      assert.deepEqual(errors,[]);
      assert.match(await dialog.innerText(),/До обновления ты ввёл: Изобретатель 3 \/ Волшебник 7/);
      await wizardLevel.fill('6');
      assert.equal(await recover.count(),0);
      await dialog.getByRole('button',{name:/Волшебник 5 → 6 — подтвердить текущий состав/}).tap();
      await dialog.locator('.advancement-class-card').first().waitFor();
      assert.ok(await dialog.getByRole('radio',{name:/^Волшебник/}).isChecked());
      await dialog.getByRole('button',{name:/^Далее/}).tap();
      await dialog.getByText(/Волшебник · 5\s*→\s*6/).first().waitFor();
      assert.equal(store.read().revision,start+2);
      assert.deepEqual(writes,[confirm,confirm]);
      assert.deepEqual(errors,[]);
      console.log(width,'conflict: corrected class split after refresh OK');
      continue;
     }
     if(cancel){
      for(let i=0;i<8;i++){
       await page.keyboard.press('Tab');
       if(await recover.evaluate(el=>el===document.activeElement))break;
      }
      assert.ok(await recover.evaluate(el=>el===document.activeElement));
      await page.keyboard.press('Enter');
     }else if(doubleTap){
      const x=afterSave.x+afterSave.width/2,y=afterSave.y+afterSave.height/2;
      try{
       const sent=page.waitForRequest(req=>new URL(req.url()).pathname===confirm&&req.method()==='POST',{timeout:5000});
       await page.touchscreen.tap(x,y);
       await sent;
       assert.equal(await recover.getAttribute('data-advancement-waiting'),'Сохраняю…');
       assert.deepEqual(await recover.boundingBox(),afterSave,'confirmation moved during save');
       assert.equal(await recover.evaluate(el=>getComputedStyle(el,'::after').content),'"Сохраняю…"');
       await page.touchscreen.tap(x,y);
       assert.deepEqual(writes,[confirm]);
      }finally{doubleTap.resolve();}
     }else if(keyboard&&ready){
      await page.keyboard.down('Enter');
      await page.keyboard.down('Enter');
      assert.ok(await wizardLevel.evaluate(el=>document.activeElement===el));
      await page.keyboard.up('Enter');
      assert.ok(await recover.evaluate(el=>document.activeElement===el));
      assert.deepEqual(writes,[]);
      assert.equal(store.read().revision,start);
      await setKeyboard(false);
      await page.keyboard.press('Enter');
     }else await recover.tap();
     if(keyboard&&!ready)await setKeyboard(false);
     if(retry)await repeat(confirm,start+1);
     if(readback){
      const refresh=dialog.getByRole('button',{name:'Перечитать классы'});
      await refresh.waitFor();
      const reachable=()=>refresh.evaluate(el=>{
       const r=el.getBoundingClientRect();
       return el===document.activeElement&&el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
      });
      const before=await refresh.boundingBox();
      assert.ok(await reachable());
      assert.equal(store.read().revision,start+1);
      assert.deepEqual(writes,[confirm]);
      try{
       const sent=page.waitForRequest(req=>new URL(req.url()).pathname==='/api/class-advancement/classes',{timeout:3000});
       await page.keyboard.press('Enter');
       await sent;
       // Native disabled loses focus on the next painted frame.
       await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))));
       assert.ok(await reachable(),'read retry lost focus');
       assert.deepEqual(await refresh.boundingBox(),before);
       assert.equal(await refresh.getAttribute('data-advancement-waiting'),'Загружаю…');
       await page.keyboard.press('Enter');
       if(width>600){
        await page.keyboard.press('Tab');
        assert.ok(await dialog.locator('.dialog-close').evaluate(el=>document.activeElement===el));
       }
      }finally{reread.resolve();}
      await dialog.getByRole('button',{name:'Перечитать классы',disabled:false}).waitFor();
      assert.equal(reads,2);
      if(width>600){
       assert.ok(await dialog.locator('.dialog-close').evaluate(el=>document.activeElement===el),'retry stole focus');
       await page.keyboard.press('Shift+Tab');
      }
      assert.ok(await reachable());
      assert.deepEqual(await refresh.boundingBox(),before);
      if(otherWindow){
       const other=store.forUser(userId,'other-window',{write:true});
       const key=other.read().multiclassProfile.classes.find(row=>row.classId==='wizard').key;
       other.raiseMulticlass(command({version:1,classKey:key,hitPoints:{kind:'fixed'},choice:{kind:'manual'},reviewedManually:true}));
      }
      await refresh.tap();
     }
     await dialog.locator('.advancement-class-card').first().waitFor();
     const frame=()=>dialog.evaluate(node=>{
      const rect=node.getBoundingClientRect();
      const nav=node.querySelector('.advancement-wizard-nav');
      const action=nav.lastElementChild;
      const button=action.getBoundingClientRect();
      const steps=node.querySelector('.advancement-steps');
      const top=steps.getBoundingClientRect();
      const parts=Array.from(steps.children,item=>item.getBoundingClientRect());
      const widths=parts.map(part=>part.width);
      const aligned=parts.length===5&&parts.every(part=>Math.abs(part.top-parts[0].top)<1)&&
       Math.max(...widths)<=Math.min(...widths)*1.2&&steps.scrollWidth<=steps.clientWidth+1;
      return {x:rect.x,y:rect.y,height:rect.height,width:rect.width,steps:top.top,aligned,
       left:top.left,right:button.right,bottom:button.bottom,
       visible:action.contains(document.elementFromPoint(button.left+button.width/2,button.top+button.height/2))};
     });
     const initial=ready&&!large?await frame():null;
     if(initial){
      assert.ok(initial.visible,'class action visible');
      assert.ok(initial.aligned,'five balanced steps in one row');
     }
     if(process.env.SKAZ_COMPOSITION_SHOTS)await page.screenshot({path:resolve(process.env.SKAZ_COMPOSITION_SHOTS,'class-'+width+'.png')});
     if(readback){
      assert.equal(reads,3);
      if(otherWindow){
       const warning=dialog.getByText(/После сверки уровни изменились.*Волшебник · текущий уровень 7/);
       await warning.waitFor();
       assert.ok(await warning.evaluate(el=>{
        const r=el.getBoundingClientRect();
        return r.top>=0&&r.bottom<=innerHeight&&el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
       }),'changed levels warning is obscured');
       assert.equal(await dialog.getByRole('radio',{checked:true}).count(),0);
       const next=dialog.getByRole('button',{name:/^Далее/});
       assert.ok(await next.isDisabled());
       await dialog.locator('label.advancement-class-choice').filter({hasText:'Волшебник'}).tap();
       assert.ok(await next.isEnabled());
       await page.keyboard.press('Escape');
       await dialog.waitFor({state:'hidden'});
       await page.locator('.play-hero-name').filter({hasText:'Волшебник 7 · 10 уровень'}).first().waitFor();
       assert.equal(store.read().revision,start+2);
       assert.deepEqual(writes,[confirm]);
       assert.deepEqual(errors,[]);
       console.log(width,'other window raised once, updated sheet after close');
       continue;
      }
     }
     const chosen=dialog.getByRole('radio',{name:/^Волшебник/});
     assert.ok(await chosen.isChecked());
     const split=wizardFirst||reversed?'Волшебник 6 / Изобретатель 3':'Изобретатель 3 / Волшебник 6';
     const savedSplit='В листе — '+split+'. Для повышения нажми «Далее».';
     await dialog.getByText(savedSplit,{exact:true}).waitFor();
     assert.ok(await chosen.evaluate(el=>{
      const card=el.nextElementSibling,r=card.getBoundingClientRect();
      return el===document.activeElement&&card.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
     }),'selected Wizard in focus and visible');
     if(process.argv.includes('--switch-choice')){
      const status=dialog.locator('.advancement-wizard-status');
      assert.equal(await status.innerText(),savedSplit);
      const pick=name=>dialog.locator('.advancement-class-choice').filter({hasText:name});
      const next=dialog.getByRole('button',{name:/^Далее/});
      const back=dialog.getByRole('button',{name:'Назад',exact:true});
      await pick('Изобретатель').tap();
      assert.equal(await status.innerText(),savedSplit);
      await next.tap();
      await dialog.getByText(/Изобретатель · 3\s*→\s*4/).first().waitFor();
      await back.tap();
      const art=dialog.getByRole('radio',{name:/^Изобретатель/});
      assert.ok(await art.isChecked());
      assert.ok(await art.evaluate(input=>input===document.activeElement));
      await pick('Волшебник').tap();
      await next.tap();
      await dialog.getByText(/Волшебник · 6\s*→\s*7/).first().waitFor();
      await back.tap();
      assert.ok(await chosen.isChecked());
      assert.ok(await chosen.evaluate(input=>input===document.activeElement));
      assert.deepEqual(writes,[confirm]);
      assert.equal(store.read().characterSheet.level,9);
     }
     if(process.argv.includes('--class-arrows')){
      const radios=dialog.getByRole('radio');
      const count=await radios.count();
      assert.equal(count,13);
      const seen=new Set(),clipped=[];
      for(let i=0;i<count;i++){
       await page.keyboard.press('ArrowDown');
       const selected=dialog.getByRole('radio',{checked:true});
       const result=await selected.evaluate(async input=>{
        await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
        const card=input.nextElementSibling;
        const r=card.getBoundingClientRect();
        const visible=[r.top+1,r.bottom-1].every(y=>card.contains(document.elementFromPoint(r.left+r.width/2,y)));
        return {name:input.getAttribute('aria-label').split(' · ')[0],focused:document.activeElement===input,visible};
       });
       assert.ok(result.focused);
       seen.add(result.name);
       if(!result.visible){
        if(!clipped.length&&process.env.SKAZ_COMPOSITION_SHOTS)await page.screenshot({path:resolve(process.env.SKAZ_COMPOSITION_SHOTS,'clip-'+width+'.png')});
        clipped.push(result.name);
       }
      }
      assert.equal(seen.size,count);
      assert.deepEqual(clipped,[]);
      assert.ok(await chosen.isChecked());
      assert.deepEqual(writes,[confirm]);
      assert.deepEqual(errors,[]);
      console.log(width,'all 13 class choices visible via arrow keys');
     }
     const proceed=dialog.getByRole('button',{name:/^Далее/});
     if(keyboard&&ready){
      await page.keyboard.press('Tab');
      assert.ok(await proceed.evaluate(el=>{
       const r=el.getBoundingClientRect();
       return el===document.activeElement&&el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
      }),'one Tab to the next visible step');
      await page.keyboard.press('Enter');
     }else await proceed.tap();
     await dialog.getByText(/Волшебник · 6\s*→\s*7/).first().waitFor();
     assert.equal(store.read().revision,start+1);
     assert.deepEqual(errors,[]);
     assert.deepEqual(writes,expected(confirm));
     const captureStep=async name=>{
      if(initial){
       const position=await frame();
       assert.ok(position.visible,name+' action visible');
       assert.ok(position.aligned,name+' step alignment');
       for(const key of ['x','y','height','width','steps','left','right','bottom']){
        assert.ok(Math.abs(position[key]-initial[key])<=1,name+' '+key+' moved from '+initial[key]+' to '+position[key]);
       }
      }
      if(process.env.SKAZ_COMPOSITION_SHOTS)await page.screenshot({path:resolve(process.env.SKAZ_COMPOSITION_SHOTS,name+'-'+width+'.png')});
     };
     await captureStep('hp');
     const expectedHp='Максимум хитов: 38 → 44. Текущие: 28.';
     if(ready){
      const preview=dialog.locator('.advancement-hit-preview');
      assert.ok((await preview.innerText()).includes(expectedHp));
      const method=dialog.getByLabel('Способ',{exact:true});
      await method.selectOption('manual');
      const maximum=dialog.getByLabel('Новый максимум',{exact:true});
      await maximum.fill('45');
      assert.ok(await maximum.evaluate(el=>document.activeElement===el));
      assert.ok((await preview.innerText()).includes('38 → 45. Текущие: 28.'));
      if(process.argv.includes('--switch-conflict')||process.argv.includes('--same-conflict')){
       const change=process.argv.includes('--switch-conflict');
       await dialog.getByRole('button',{name:'Назад',exact:true}).tap();
       if(change)await dialog.locator('.advancement-class-choice').filter({hasText:'Изобретатель'}).tap();
       store.update(command({state:{...store.read().state,hp:21},label:'Внешнее сохранение вымышленного героя'}));
       await proceed.tap();
       await dialog.getByRole('button',{name:'Обновить план'}).tap();
       await method.waitFor();
       assert.ok(await dialog.getByText(change?/Изобретатель · 3\s*→\s*4/:/Волшебник · 6\s*→\s*7/).first().isVisible());
       assert.equal(await method.inputValue(),change?'fixed':'manual');
       if(!change)assert.equal(await maximum.inputValue(),'45');
       assert.match(await preview.innerText(),/Текущие: 21\./);
       if(process.env.SKAZ_COMPOSITION_SHOTS)await page.screenshot({path:resolve(process.env.SKAZ_COMPOSITION_SHOTS,(change?'other':'same')+'-preview-'+width+'.png')});
       await page.keyboard.press('Escape');
       await dialog.waitFor({state:'hidden'});
       const strip=page.locator('.play-hp-summary:visible').first();
       await strip.filter({hasText:/21\s*\/\s*38/}).waitFor({timeout:3000});
       if(process.env.SKAZ_COMPOSITION_SHOTS)await page.screenshot({path:resolve(process.env.SKAZ_COMPOSITION_SHOTS,'strip-'+width+'.png')});
       assert.equal(store.read().revision,start+2);
       assert.equal(store.read().characterSheet.level,9);
       assert.deepEqual(writes,[confirm]);
       assert.deepEqual(errors,[]);
       console.log(width,change?'other class':'same class','409 refresh: current HP 21 in preview and on close');
       continue;
      }
      if(process.argv.includes('--failed-switch')){
       const back=dialog.getByRole('button',{name:'Назад',exact:true});
       const pick=name=>dialog.locator('.advancement-class-choice').filter({hasText:name});
       await back.tap();
       await pick('Изобретатель').tap();
       const path='http://127.0.0.1:4337/api/class-advancement/multiclass-plan*';
       await page.route(path,route=>route.fulfill({status:503,json:{error:'Временный сбой'}}),{times:1});
       await proceed.tap();
       await dialog.getByText(/чтобы повторить/).first().waitFor({timeout:4000});
       if(process.env.SKAZ_COMPOSITION_SHOTS)await page.screenshot({path:resolve(process.env.SKAZ_COMPOSITION_SHOTS,'failed-switch-'+width+'.png')});
       await pick('Волшебник').tap();
       await proceed.tap();
       await method.waitFor();
       assert.ok(await dialog.getByText(/Волшебник · 6\s*→\s*7/).first().isVisible());
       assert.equal(await method.inputValue(),'manual');
       assert.equal(await maximum.inputValue(),'45');
       assert.deepEqual(writes,[confirm]);
       if(process.env.SKAZ_COMPOSITION_SHOTS)await page.screenshot({path:resolve(process.env.SKAZ_COMPOSITION_SHOTS,'restored-choice-'+width+'.png')});
      }
      await method.selectOption('roll');
      assert.ok(await preview.isHidden());
      await method.selectOption('fixed');
      assert.ok((await preview.innerText()).includes(expectedHp));
      assert.deepEqual(writes,expected(confirm));
     }
     const preserveFourth=boundFourth&&!process.argv.includes('--manual-fourth');
     const binding='/api/class-advancement/multiclass-slot-binding';
     if(boundFourth){
      await page.keyboard.press('Escape');
      await go('spells');
      await page.locator('#bind-sheet-magic').tap();
      await dialog.locator('[name=slot]').selectOption({label:'Общие · 4 круг'});
      await dialog.locator('[name=counter]').selectOption('slot-four');
      await dialog.getByRole('button',{name:'Связать',exact:true}).tap();
      await dialog.waitFor({state:'hidden'});
      assert.deepEqual(writes,[confirm,binding]);
      await go('hero');
      await page.locator('#advance-class').tap();
      await dialog.locator('label.advancement-class-choice').filter({hasText:'Волшебник'}).tap();
      await dialog.getByRole('button',{name:/^Далее/}).tap();
      await dialog.getByText(/Волшебник · 6\s*→\s*7/).first().waitFor();
     }
     const beforeRaise=start+1+Number(boundFourth);
     assert.equal(store.read().revision,beforeRaise);
     const checkCircles=async()=>{
      const text=await dialog.innerText();
      assert.match(text,/Волшебник · собственный круг: 4/);
      assert.match(text,/выше 4-го круга.*не открывают новые круги/);
      const limits=dialog.getByRole('table',{name:'Общие ячейки · максимум'});
      assert.deepEqual(await limits.getByRole('row').evaluateAll(rows=>rows.map(row=>Array.from(row.cells,cell=>cell.textContent))),[
       ['Круг','Сейчас','После'],['1','4','4'],['2','3','3'],['3','3','3'],['4','2','3'],['5','0','1'],
      ]);
      assert.deepEqual(await limits.locator('strong').allTextContents(),['3','1']);
      if(boundFourth){
       assert.match(text,/Волшебник · предел: 9 → 10\./);
       assert.match(text,/Изобретатель · предел: 4\./);
      }
      assert.match(text,/Ручные счётчики ячеек и их остатки сохранятся/);
     };
     const priorSlots=structuredClone(store.read().state.slots);
     const priorBook=store.read().spellbook.map(row=>row.catalogId);
     const additions=(ready||retry||cancel||saveFeat||wizardFirst||reversed||readback)?['srd51:2014:spell:arcane-eye','srd51:2014:spell:banishment']:[];
     await dialog.getByRole('button',{name:/^Далее/}).tap();
     await captureStep('circles');
     const compare=dialog.getByText('Сравнить ячейки по кругам',{exact:true});
     await compare.tap();
     await checkCircles();
     await compare.tap();
     assert.equal(await dialog.locator('input[aria-label$="· 5 круг"]').count(),0);
     if(additions.length){
      const search=dialog.getByRole('searchbox',{name:'Найти заклинание'});
      const circle=dialog.getByRole('combobox',{name:'Круг',exact:true});
      const levels=await circle.locator('option').evaluateAll(nodes=>nodes.map(node=>node.value));
      assert.deepEqual(levels,['','1','2','3','4']);
      if(!large){
       const box=await search.boundingBox(),filter=await circle.boundingBox();
       assert.ok(box.height>=44&&filter.height>=44&&box.x+box.width<=filter.x);
       assert.equal(box.y,filter.y);
       assert.ok(await search.evaluate(node=>{
        const r=node.getBoundingClientRect();
        return r.bottom<=innerHeight&&node.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
       }),'search reachable without scrolling');
      }
      await circle.selectOption('4');
      const visible=dialog.locator('.advancement-spell-results input[type=checkbox]:visible');
      const labels=await visible.evaluateAll(nodes=>nodes.map(node=>node.getAttribute('aria-label')));
      assert.ok(labels.length>1&&labels.every(text=>text.endsWith('4 круг')));
      if(process.env.SKAZ_COMPOSITION_SHOTS)await page.screenshot({path:resolve(process.env.SKAZ_COMPOSITION_SHOTS,'filtered-'+width+'.png')});
      const spells=['Магический глаз','Изгнание'];
      for(const spell of spells){
       const choice=dialog.getByRole('checkbox',{name:new RegExp(spell+'.*4 круг')});
       if(!keyboard){
        await search.fill(spell);
        await choice.check();
        continue;
       }
       await search.tap();
       const height=await setKeyboard(true);
       const before=await search.boundingBox();
       await search.fill(spell);
       await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
       assert.deepEqual(await search.boundingBox(),before,'filtering keeps the search in place');
       assert.ok(before.y>=0&&before.y+before.height<=height);
       const box=await choice.boundingBox();
       assert.ok(box.y>=0&&box.y+box.height<=height,'matching spell above keyboard');
       if(process.env.SKAZ_COMPOSITION_SHOTS&&spell===spells[1])await page.screenshot({
        path:resolve(process.env.SKAZ_COMPOSITION_SHOTS,'book-keyboard-'+width+'.png'),
        clip:{x:0,y:0,width,height}
       });
       // Locator.check() would auto-scroll, masking a choice hidden under the keyboard.
       await page.touchscreen.tap(box.x+box.width/2,box.y+box.height/2);
       assert.ok(await choice.isChecked());
       await setKeyboard(false);
      }
      await search.fill('');
      await circle.selectOption('1');
      assert.equal(await dialog.getByText('Выбрано · вне поиска',{exact:true}).count(),2);
      assert.match(await dialog.innerText(),/Выбрано 2 · обычно 2/);
      await circle.selectOption('4');
      await dialog.getByRole('button',{name:/Назад/}).tap();
      await dialog.getByRole('button',{name:/^Далее/}).tap();
      assert.equal(await circle.inputValue(),'4');
      for(const spell of spells)assert.ok(await dialog.getByRole('checkbox',{name:new RegExp(spell+'.*4 круг')}).isChecked());
     }
     await dialog.getByRole('button',{name:/^Далее/}).tap();
     await captureStep('abilities');
     if(options.featWrites)assert.equal(await dialog.getByLabel('Что получить',{exact:true}).count(),0);
     await dialog.getByRole('checkbox',{name:/Остальные классовые эффекты/}).check();
     await dialog.getByRole('button',{name:'Проверить повышение'}).tap();
     const final=dialog.getByRole('button',{name:'Подтвердить повышение'});
     await final.waitFor();
     await captureStep('summary');
     if(ready)assert.ok((await dialog.innerText()).includes(expectedHp));
     const checkAction=()=>final.evaluate(button=>{
      const rect=button.getBoundingClientRect();
      const hit=document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2);
      return rect.top>=0&&rect.bottom<=innerHeight&&rect.height>=44&&button.contains(hit);
     });
     assert.ok(await checkAction(),'confirmation hidden when review opens');
     if(retry){
      await dialog.locator('#dialog-content').evaluate(node=>node.scrollTop=node.scrollHeight);
      const top=(await final.locator('..').boundingBox()).y;
      for(const name of ['Магический глаз','Изгнание']){
       const spell=await dialog.getByText(new RegExp(name)).last().boundingBox();
       assert.ok(spell.y>=0&&spell.y+spell.height<=top,'book entry covered by confirmation');
      }
      assert.ok(await checkAction(),'confirmation hidden at end of review');
     }
     await checkCircles();
     assert.match(await dialog.innerText(),/Общий уровень:\s*9\s*→\s*10/);
     assert.equal(store.read().revision,beforeRaise);
     if(cancel){
      const summary=await dialog.innerText();
      assert.match(summary,/Магический глаз/);
      assert.match(summary,/Изгнание/);
      await page.keyboard.press('Escape');
      await dialog.waitFor({state:'hidden'});
      await page.reload();
      await page.locator('#advance-class').tap();
      await dialog.locator('.advancement-class-card').first().waitFor();
      assert.match(await dialog.innerText(),/Волшебник\s+Текущий класс · 6\s*→\s*7/);
      assert.equal(store.read().revision,beforeRaise);
      assert.equal(store.read().characterSheet.level,9);
      assert.deepEqual(store.read().characterSheet.counters,manualSlots);
      assert.deepEqual(store.read().spellbook.map(row=>row.catalogId),priorBook);
      assert.deepEqual(store.read().state.slots,priorSlots);
      assert.deepEqual(writes,[confirm]);
      assert.deepEqual(errors,[]);
      console.log(width,'cancel: composition kept, no level or book changes');
      continue;
     }
     if(process.argv.includes('--final-conflict')){
      const other=store.forUser(userId,'other-window',{write:true});
      const key=other.read().multiclassProfile.classes.find(row=>row.classId==='wizard').key;
      other.raiseMulticlass(command({version:1,classKey:key,hitPoints:{kind:'fixed'},choice:{kind:'manual'},reviewedManually:true}));
      await final.tap();
      await dialog.getByRole('button',{name:'Обновить план'}).tap();
      await dialog.locator('.advancement-class-card').first().waitFor();
      if(process.env.SKAZ_COMPOSITION_SHOTS)await page.screenshot({path:resolve(process.env.SKAZ_COMPOSITION_SHOTS,'final-race-'+width+'.png')});
      assert.equal(await dialog.getByRole('radio',{checked:true}).count(),0);
      assert.ok(await dialog.getByRole('button',{name:/^Далее/}).isDisabled());
      assert.equal(await final.count(),0);
      const reminder=dialog.getByText(/Сверь во вкладке «Магия» выбор из прежнего плана/);
      const prior=await reminder.innerText();
      for(const name of ['Магический глаз','Изгнание'])assert.ok(prior.includes(name));
      assert.ok(await reminder.evaluate(node=>{
       const rect=node.getBoundingClientRect();
       return rect.top>=0&&rect.bottom<=innerHeight&&node.contains(document.elementFromPoint(rect.x+rect.width/2,rect.bottom-4));
      }),'spell reminder remains visible');
      await page.keyboard.press('Escape');
      await dialog.waitFor({state:'hidden'});
      await page.locator('.play-hero-name').filter({hasText:'Волшебник 7 · 10 уровень'}).first().waitFor();
      assert.equal(store.read().revision,beforeRaise+1);
      assert.deepEqual(store.read().spellbook.map(row=>row.catalogId),priorBook);
      assert.deepEqual(writes,[confirm,raise]);
      assert.deepEqual(errors,[]);
      console.log(width,'concurrent final promotion: no stale book or second level');
      continue;
     }
     await final.tap();
     if(retry)await repeat(raise,start+2);
     await dialog.waitFor({state:'hidden'});
     assert.equal(store.read().revision,beforeRaise+1);
     if(boundFourth)assert.match(await page.locator('#toast').innerText(),/Уровень 10 сохранён.*Магия → Сверить ячейки/);
     if(!ready)await page.reload();
     await page.locator('#advance-class').waitFor();
     const heroName=page.locator('.play-hero-name').first();
     assert.match(await heroName.innerText(),wizardFirst||reversed?/Волшебник 7 \/ Изобретатель 3 · 10 уровень/:/Изобретатель 3 \/ Волшебник 7 · 10 уровень/);
     if(wizardFirst){
      const lines=await heroName.locator('.play-hero-link + small').evaluate(node=>{
       const range=document.createRange(),start=node.textContent.indexOf('10 уровень');
       range.setStart(node.firstChild,start);
       range.setEnd(node.firstChild,start+'10 уровень'.length);
       return new Set([...range.getClientRects()].map(r=>r.top)).size;
      });
      assert.equal(lines,1,'10 and its level label should fit together');
      await checkRaisedHeroAndSummon(page,{name:'Страж',hits:7,max:12});
      await checkRaisedHeroAndSummon(page,{name:'Хранитель далёкого северного перевала',hits:1234,max:4534});
      if(process.env.SKAZ_COMPOSITION_SHOTS)await page.screenshot({path:resolve(process.env.SKAZ_COMPOSITION_SHOTS,'order-'+width+'.png')});
     }
     if(checkNextLevel){
      await page.locator('#advance-class').tap();
      if(reversed)assert.equal(store.forUser(userId,'sheet-level-view').read().multiclassProfile.firstClassKey,null);
      if(wizardFirst||reversed)assert.match(await dialog.locator('.advancement-class-card').first().innerText(),/Волшебник/);
      await dialog.locator('.advancement-class-card').first().waitFor();
      const wizard=dialog.locator('label.advancement-class-choice').filter({hasText:'Волшебник'});
      assert.match(await wizard.innerText(),/7\s*→\s*8/);
      await wizard.tap();
      assert.ok(await dialog.getByRole('radio',{name:/^Волшебник/}).isChecked());
      const next=dialog.getByRole('button',{name:/^Далее/});
      await next.tap();
      await dialog.getByText(/Волшебник · 7\s*→\s*8/).first().waitFor();
      await next.tap();
      await next.tap();
      await dialog.getByLabel('Что получить',{exact:true}).selectOption('feat');
      const picker=dialog.getByLabel('Черта',{exact:true});
      const ids=await picker.locator('option').evaluateAll(rows=>rows.map(row=>row.value).filter(Boolean));
      assert.ok(feats.length>0);
      assert.deepEqual(ids.sort(),feats.map(row=>row.id).sort());
      if(saveFeat){
       const featId='legacy:2014:mechanic:feat-alert';
       await picker.selectOption(featId);
       await dialog.getByRole('checkbox',{name:/Остальные классовые эффекты/}).check();
       await dialog.getByRole('button',{name:'Проверить повышение'}).tap();
       await final.waitFor();
       assert.match(await dialog.innerText(),/Бдительный/);
       dropResponses.add(raise);
       await final.tap();
       await repeat(raise,start+3);
       await dialog.waitFor({state:'hidden'});
       await page.reload();
       await page.locator('#advance-class').waitFor();
       assert.match(await page.locator('.play-hero-name').first().innerText(),/Изобретатель 3 \/ Волшебник 8 · 11 уровень/);
       const feat=page.locator('[data-feat-reference="'+featId+'"]');
       await feat.waitFor();
       assert.equal(await feat.count(),1);
       await feat.press('Enter');
       const title=page.locator('dialog[open] #catalog-detail-title');
       await title.waitFor();
       assert.equal(await title.innerText(),'Бдительный');
       await page.keyboard.press('Escape');
       await title.waitFor({state:'hidden'});
       await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
       assert.ok(await feat.evaluate(button=>{
        const r=button.getBoundingClientRect();
        return document.activeElement===button&&button.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
       }),'saved multiclass feat should retain visible focus');
       assert.equal(store.read().revision,start+3);
      }else{
       await picker.selectOption(feats[0].id);
       await page.keyboard.press('Escape');
       await dialog.waitFor({state:'hidden'});
       assert.equal(store.read().revision,start+2);
       assert.equal(store.read().characterSheet.level,10);
       console.log(width,'wizard 7→8 preview, feats',ids.length,'cancelled');
      }
     }
     const saved=store.read().spellbook;
     assert.deepEqual(saved.map(row=>row.catalogId).sort(),[...priorBook,...additions].sort());
     for(const id of additions)assert.equal(saved.find(row=>row.catalogId===id).status,'known');
     if(additions.length){
      if(ready)await go('spells');
      else await page.goto('http://127.0.0.1:4337/#spells');
      const book=page.locator('.personal-book');
      await book.locator('[data-book-empty]').waitFor();
      assert.equal(await book.locator('[data-book-scope="prepared"]').getAttribute('aria-pressed'),'true');
      assert.match(await book.innerText(),/Нет подготовленных заклинаний/);
      assert.match(await book.innerText(),/«Изучено» \(2\)/);
      if(ready){
       const show=book.getByRole('button',{name:'Открыть «Изучено» (2)'});
       if(process.env.SKAZ_COMPOSITION_SHOTS)await book.screenshot({
        path:resolve(process.env.SKAZ_COMPOSITION_SHOTS,'ready-'+width+'.png')
       });
       await show.tap();
       const first=book.locator('[data-personal-spell]').first();
       await first.waitFor();
       await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
       assert.ok(await first.evaluate(el=>{
        const rect=el.getBoundingClientRect();
        return document.activeElement===el&&el.contains(document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2));
       }),'first learned spell must receive visible focus');
      }else await book.locator('[data-book-scope="known"]').tap();
      for(const name of ['Магический глаз','Изгнание']){
       const title=book.getByText(name,{exact:true});
       await title.waitFor();
       assert.equal(await title.count(),1);
      }
     }
     assert.deepEqual(store.read().state.slots,priorSlots);
     assert.deepEqual(store.read().characterSheet.counters,[{id:'slot-four',name:'Ячейки 4 круга',current:0,max:2}]);
     assert.deepEqual(writes,[...expected(confirm),...(boundFourth?[binding]:[]),...expected(raise),...(saveFeat?[raise,raise]:[])]);
     assertRetries();
     assert.deepEqual(errors,[]);
     if(retry){
      const offset=writes.length;
      await checkPreparationCycle(page,dialog,store);
      assert.deepEqual(writes.slice(offset),Array(4).fill('/api/spellbook'));
      assert.deepEqual(errors,[]);
     }
     if(ready){
      const offset=writes.length;
      await checkReady(page,dialog,store);
      await go('hero');
      await page.locator('#advance-class').tap();
      await dialog.locator('label.advancement-class-choice').filter({hasText:'Волшебник'}).tap();
      const next=dialog.getByRole('button',{name:/^Далее/});
      await next.tap();
      await dialog.getByText(/Волшебник · 7\s*→\s*8/).first().waitFor();
      await next.tap();
      await dialog.getByText(boundFourth?/Волшебник · предел: 10 → 11\. Подготовлено: 1\./:/Волшебник · предел: 8 → 9\. Подготовлено: 1\./).waitFor();
      await dialog.getByText(boundFourth?/Изобретатель · предел: 4\. Подготовлено: 0\./:/Изобретатель · предел: 2\. Подготовлено: 0\./).waitFor();
      await page.keyboard.press('Escape');
      await dialog.waitFor({state:'hidden'});
      assert.deepEqual(writes.slice(offset),['/api/spellbook']);
      await go('spells');
      if(preserveFourth){
       const trigger=page.locator('#bind-sheet-magic');
       assert.equal(await trigger.innerText(),'Сверить ячейки · 1');
       await trigger.tap();
       assert.equal(await dialog.locator('[name=slot] option:checked').innerText(),'Общие · 4 круг · сверить');
       assert.equal(await dialog.locator('#magic-binding-preview').innerText(),'Ячейки 0/2 → 1/3. Потрачено: 2. Связь сохранится.');
       await page.keyboard.press('Escape');
       await dialog.waitFor({state:'hidden'});
       assert.deepEqual(writes.slice(offset),['/api/spellbook']);
       assert.deepEqual(store.read().characterSheet.counters,[{id:'slot-four',name:'Ячейки 4 круга',current:0,max:2}]);
       await trigger.press('Enter');
       const beforeUpdate=store.read().revision;
       if(process.argv.includes('--retry-fourth'))dropResponses.add(binding);
       await dialog.getByRole('button',{name:'Обновить максимум',exact:true}).press('Enter');
       if(dropResponses.has(binding)){
        await dialog.getByText(/Закрой окно/).waitFor();
        assert.equal(store.read().revision,beforeUpdate+1);
        await page.keyboard.press('Escape');
        await page.reload();
        await page.locator('#session-menu-trigger:visible').press('Enter');
        const [response]=await Promise.all([page.waitForResponse('**'+binding),page.locator('#sync-retry:visible').press('Enter')]);
        assert.equal((await response.json()).replayed,true);
        const bodies=attempts.get(binding);
        assert.equal(bodies.length,2);
        assert.deepEqual(bodies[1],bodies[0]);
        await page.locator('#sync-retry:visible').waitFor({state:'hidden'});
        await page.keyboard.press('Escape');
       }
       await dialog.waitFor({state:'hidden'});
       assert.equal(store.read().revision,beforeUpdate+1);
       assert.equal(await trigger.innerText(),'Связи ячеек');
      }else{
      if(boundFourth){
       await page.locator('#bind-sheet-magic').tap();
       await dialog.locator('[name=slot]').selectOption({label:'Общие · 4 круг · сверить'});
       assert.match(await dialog.locator('[name=counter] option:checked').innerText(),/0\/2/);
       await dialog.getByRole('button',{name:'Снять связь',exact:true}).tap();
       await dialog.waitFor({state:'hidden'});
       assert.deepEqual(store.read().characterSheet.counters,[{id:'slot-four',name:'Ячейки 4 круга',current:0,max:2}]);
      }
      assert.equal(await page.locator('#bind-sheet-magic').count(),0);
      await page.route('http://127.0.0.1:4337/api/character-sheet',async route=>{
       const response=await route.fetch({headers:{...route.request().headers(),origin:'https://fixture.invalid'}});
       await route.fulfill({response});
      });
      // The old 0/2 counter is manual. Align it explicitly, retaining two spent slots.
      await page.locator('#edit-sheet-magic').tap();
      await dialog.locator('#counter-max-0').fill('3');
      await dialog.locator('#counter-current-0').fill('1');
      await dialog.locator('#sheet-form button[type=submit]').tap();
      await dialog.locator('#sheet-confirm').tap();
      await dialog.waitFor({state:'hidden'});
      await page.locator('#bind-sheet-magic').tap();
      await dialog.locator('[name=slot]').selectOption({label:'Общие · 4 круг'});
      await dialog.locator('[name=counter]').selectOption('slot-four');
      await dialog.getByRole('button',{name:'Связать',exact:true}).tap();
      await dialog.waitFor({state:'hidden'});
      }
      await page.reload();
      await page.locator('#bind-sheet-magic').tap();
      await dialog.locator('[name=slot]').selectOption({label:'Общие · 4 круг · связан'});
      assert.match(await dialog.locator('[name=counter] option:checked').innerText(),/1\/3/);
      assert.deepEqual(store.read().characterSheet.counters,[{id:'slot-four',name:'Ячейки 4 круга',current:1,max:3}]);
      assert.deepEqual(writes.slice(offset),preserveFourth?['/api/spellbook',binding,...(dropResponses.has(binding)?[binding]:[])]:['/api/spellbook',...(boundFourth?[binding]:[]),'/api/character-sheet',binding]);
      assert.deepEqual(errors,[]);
      if(preserveFourth){
       const beforeCast=writes.length;
       await checkFourthCast(page,dialog,store.forUser(userId,'sheet-level-view',{write:true}));
       assert.deepEqual(writes.slice(beforeCast),['/api/resources/change','/api/resources/change']);
       if(process.argv.includes('--transfer-fourth'))await checkFourthTransfer(page,dialog,
        store.forUser(userId,'sheet-level-view',{write:true}),store.forUser(userId,'original-campaign-view'),store);
       assert.deepEqual(errors,[]);
      }
     }
     console.log(width,scenario,preserveFourth?'wizard 6→7, fourth slot 0/2 → 1/3, cast 0/3 and undo 1/3 OK':boundFourth?'wizard 6→7, fourth slot linked at 0/2, unlinked, manually aligned and linked at 1/3 OK':saveFeat?'wizard 6→7→8, total 11, feat and book OK':'wizard 6→7 and total 9→10 after reload OK');
     continue;
    }
    await page.locator('#sheet-edit').tap();
    const dialog=page.locator('#dialog'),advance=page.locator('#advance-class');
    const goals=page.locator('#hero-bio-input-goals'),wis=page.locator('#hero-number-wis');
    const original=await wis.inputValue();
    const cards=dialog.locator('.advancement-class-card'),note=dialog.locator('#advancement-sheet-draft');
    const open=async dirty=>{
     await advance.tap();
     await cards.first().waitFor();
     assert.equal(await cards.count(),13);
     assert.equal(await note.count(),Number(dirty));
     if(dirty){
      assert.match(await note.innerText(),/сохранённым характеристикам/);
      assert.ok(await note.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
      if(!large&&width===568)assert.ok(await note.evaluate(el=>{
       const box=el.getBoundingClientRect();
       return [box.top+2,box.bottom-2].every(y=>el.contains(document.elementFromPoint(box.left+8,y)));
      }),'draft source visible in landscape');
     }
    };
    const close=async()=>{
     await page.keyboard.press('Escape');
     await page.locator('#advance-class:focus').waitFor();
     assert.equal(await goals.inputValue(),'Путь на север');
    };
    await goals.fill('Путь на север');
    await open(false);await close();
    await wis.fill('15');
    await open(true);
    assert.match(await cards.filter({hasText:'Жрец'}).innerText(),/МДР\s*13\s*!/);
    await cards.filter({hasText:'Волшебник'}).tap();
    await dialog.getByRole('button',{name:/^Далее/}).tap();
    await dialog.getByText(/Волшебник · 6\s*→\s*7/).first().waitFor();
    assert.equal(await note.count(),1);
    await dialog.getByRole('button',{name:'Назад',exact:true}).last().tap();
    await cards.first().waitFor();
    assert.equal(await note.count(),1);
    await close();
    assert.equal(await wis.inputValue(),'15');
    await wis.fill(original);
    await open(false);await close();
    assert.deepEqual(errors,[]);
    assert.deepEqual(writes,[]);
    assert.equal(store.read().revision,start);
    console.log(width,height,theme,'multiclass draft source and return OK');
   }finally{await page.close();}
  }
 }finally{server.closeAllConnections();server.close();store.close();}
}
try{
 const scenario=process.argv.find(arg=>arg.startsWith('--composition'));
 const fourthVariants=['--manual-fourth','--retry-fourth'].filter(flag=>process.argv.includes(flag));
 assert.ok(fourthVariants.length<=1,'Choose either manual correction or retry');
 if(process.argv.includes('--retry-import'))assert.ok(process.argv.includes('--transfer-fourth'));
 if(process.argv.includes('--transfer-fourth'))assert.ok(process.argv.includes('--bound-fourth')&&!process.argv.includes('--manual-fourth'));
 if(fourthVariants.length)assert.ok(process.argv.includes('--bound-fourth'),'These variants require --bound-fourth');
 const retryPlan=['--failed-switch','--switch-conflict','--same-conflict'].filter(flag=>process.argv.includes(flag));
 assert.ok(retryPlan.length<=1);
 if(process.argv.includes('--bound-fourth')||retryPlan.length)assert.equal(scenario,'--composition-ready');
 if(process.argv.includes('--class-arrows')||process.argv.includes('--switch-choice'))assert.ok(scenario==='--composition-ready'&&process.argv.includes('--keyboard'));
 if(process.argv.includes('--final-conflict')){
  assert.equal(scenario,'--composition-ready');
  assert.ok(!process.argv.includes('--bound-fourth'));
 }
 if(process.argv.includes('--manual-first')||process.argv.includes('--first-conflict')){
  assert.ok(!process.argv.includes('--first-conflict')||!['--manual-first','--retry-manual'].some(flag=>process.argv.includes(flag)));
  assert.equal(scenario,'--composition-unknown');
  assert.ok(!['--manual-conflict','--manual-raised','--typed-correction'].some(flag=>process.argv.includes(flag)));
 }
 if(process.argv.includes('--manual-conflict')||process.argv.includes('--manual-raised')){
  assert.ok(!(process.argv.includes('--manual-conflict')&&process.argv.includes('--manual-raised')));
  assert.equal(scenario,'--composition-unknown');
  assert.ok(!process.argv.includes('--retry-manual')&&!process.argv.includes('--typed-correction'));
 }
 if(process.argv.includes('--retry-manual')){
  assert.equal(scenario,'--composition-unknown');
  assert.ok(!process.argv.includes('--typed-correction'));
 }
 if(process.argv.includes('--typed-correction'))assert.equal(scenario,'--composition-unknown');
 if(scenario){
  if(process.argv.includes('--keyboard'))assert.ok(['--composition','--composition-reversed','--composition-ready','--composition-unknown'].includes(scenario));
  assert.ok(['--composition','--composition-unknown','--composition-retry','--composition-conflict','--composition-cancel','--composition-feat','--composition-first','--composition-reversed','--composition-readback','--composition-other-window','--composition-ready'].includes(scenario));
  for(const size of [[820,1180,'polar'],[412,915,'polar']])await checkDraftSource(size,scenario);
 }else await checkAll();
}finally{await browser.close()}
async function checkAll(){
 await checkDraftSource();
 if(process.argv.includes('--undo-profile')){
  await check(320,212,'coal',false);
  await check(375,260,'coal',false);
  await check(480,320,'atlas',false);
  await check(600,421,'atlas',false);
  await check(540,300,'polar',false);
 }
 await check(390,844,'polar',false);
 await check(320,568,'coal',true);
 await check(568,320,'atlas',false);
 await check(820,1180,'coal',false);
 await check(1180,820,'atlas',true);
 await check(1512,982,'polar',false);
}
