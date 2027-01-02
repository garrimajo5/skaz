import assert from 'node:assert/strict';
import {frame,resizeVisibleArea} from './summon-viewport-252.mjs';
import {assertLabelClearance,checkRoster,checkTurnIdentity} from './summon-turn-identity-252.mjs';
import {createRequire} from 'node:module';
import {resolve,join} from 'node:path';
import {mkdirSync,readFileSync} from 'node:fs';
import {checkUndoNavigation} from './summon-undo-navigation-252.mjs';
import {checkEditorRotation} from './summon-editor-rotation-252.mjs';
import {checkHeroReceipt,checkItemReceipt,checkBookSearch} from './summon-hero-receipt-252.mjs';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';

const retry=process.argv[4]==='--hero-retry';
const keyboard=process.argv[4]==='--undo-navigation';
const itemCheck=process.argv[4]==='--item-check';
const itemReceipt=itemCheck||process.argv[4]==='--item-receipt';
const sheetNumber=process.argv[4]==='--sheet-number';
const sheetRetry=sheetNumber||process.argv[4]==='--sheet-retry';
const sheetMode=sheetRetry||process.argv[4]==='--sheet-draft';
const onlyReceipt=sheetMode||itemReceipt||keyboard||retry||process.argv[4]==='--hero-receipt';
const [pkg,dir]=process.argv.slice(2);
const rotation=process.argv[4]==='--editor-rotation';
const onlyRoster=process.argv[4]==='--roster';
const onlyTurn=process.argv[4]==='--turn-identity';
const mode=process.argv[onlyReceipt||onlyTurn||onlyRoster||rotation?5:4];
if(!pkg||!dir||mode&&mode!=='--large-type')throw new Error('Usage: node scripts/verify-summon-list-252.mjs PLAYWRIGHT_PACKAGE REPORT_DIR [--sheet-draft|--sheet-retry|--sheet-number|--item-check|--item-receipt|--hero-receipt|--hero-retry|--undo-navigation|--roster|--turn-identity|--editor-rotation] [--large-type]');
const {chromium}=createRequire(resolve(pkg))('playwright');
const themeAudit=readFileSync(new URL('./browser-theme-audit.js',import.meta.url),'utf8');
const origin='http://127.0.0.1:4337';

const engine=process.env.SKAZ_QA_ENGINE?{executablePath:process.env.SKAZ_QA_ENGINE}:{channel:'msedge'};
const browser=await chromium.launch({...engine,ignoreDefaultArgs:['--hide-scrollbars'],args:mode?['--blink-settings=minimumFontSize=24']:[]});
try{
 const sizes=rotation?[['polar'],['coal'],['atlas']]:keyboard?[['coal',744,1133,false],['atlas',820,1180,true],['polar',982,1512,false]]:
  onlyReceipt?[['coal',390,844],['polar',1180,820],['atlas',820,1180],['polar',320,568],['coal',568,320]]:[null];
 if(sheetNumber)sizes.push(['coal',1133,744],['atlas',520,300],['polar',982,1512]);
 if(itemCheck)sizes.push(['coal',360,640,true]);
 if(retry)sizes.push(['coal',360,800]);
 for(const size of sizes)await run(size);
}finally{await browser.close()}

async function run(size){
 const extraItems=itemReceipt?['cloud','storm'].map(kind=>'srd51:2014:item:potion-of-'+kind+'-giant-strength'):[];
 const fixture=createQuickAccessFixture({campaignPeople:true,extraItems});
 try{
  await new Promise((ok,fail)=>{fixture.server.once('error',fail);fixture.server.listen(4337,'127.0.0.1',ok)});
  mkdirSync(dir,{recursive:true});
  if(itemCheck){
   const {revision,state}=await (await fetch(origin+'/api/workspace')).json();
   const response=await fetch(origin+'/api/workspace',{method:'PUT',
   headers:{'Content-Type':'application/json','X-Skaz-Client':'local-v1',Origin:origin},
   body:JSON.stringify({mutationId:crypto.randomUUID(),expectedRevision:revision,label:'Проверка',state:{
    ...state,tempHp:18,concentration:'Невидимость',concentrationChecks:[{id:'hero-only',spell:'Невидимость',damage:22,dc:11}]}})});
   assert.ok(response.ok);
   await checkBookSearch(await openGame(size[0]),...size);
  }
  if(rotation)return await checkEditorRotation(openGame,size[0]);
  if(keyboard)return await checkUndoNavigation(await openGame(size[0]),dir,...size);
  if(itemReceipt)return await checkItemReceipt(await openGame(size[0]),dir,...size);
  if(sheetMode)return await checkOpenSheet(await openGame(size[0]),...size);
  if(size)return await checkHeroReceipt(await openGame(size[0]),dir,...size,retry);
  if(onlyRoster)return await checkRoster(await openGame('polar'),frame);
  if(onlyTurn)return await checkTurnIdentity(await openGame(),dir,frame);
  await checkList();
  await checkHealthReturn();
  await checkLongRosterReturn(11);
  await checkLongRosterReturn(2);
  await checkCampaignReturn();
  await checkRoundReturn(await openGame('atlas'));
  await checkTurnIdentity(await openGame(),dir,frame);
  for(const theme of ['polar','coal','atlas'])await checkSwitchConfirmation(theme);
  for(const [theme,width,height] of [['polar',320,568],['coal',568,320],['atlas',1180,820]]){
   for(const scenario of ['error','retry','late','switch'])await checkBestiaryRetry(theme,width,height,scenario);
  }
 }finally{
  if(fixture.server.listening)await fixture.stop();
 }
}

async function openGame(theme){
 const page=await browser.newPage({hasTouch:true,viewport:{width:820,height:1180}});
 page.setDefaultTimeout(5000);
 if(theme)await page.addInitScript(value=>localStorage.setItem('skaz-theme',value),theme);
 await page.goto(origin+'/#play');
 await page.locator('#sync-status[data-state=ready]').waitFor();

 const l=selector=>page.locator(selector);
 const manager=l('#play-summons'), form=l('#play-summon-form');
 const list=l('[data-play-select-summon]');
 const active=l('[data-play-select-summon][aria-pressed=true]');
 const id=()=>l('.play-screen').getAttribute('data-play-summon-id');
 const hp=l('#play-summon-hp');
 const tap=async control=>{await control.tap();await frame(page)};
 const add=async(n,name,hits=n,max=12)=>{
  await tap(manager);
  if(n>1)await tap(l('#play-summon-new'));
  await form.locator('[name=name]').fill(name);
  await hp.fill(String(hits));
  await form.locator('[name=maximum]').fill(String(max));
  await tap(form.locator('[type=submit]'));
  return id();
 };
 return {page,l,manager,form,list,active,id,hp,tap,add};
}

async function checkSwitchConfirmation(theme){
 const {page,manager,form,list,hp,tap,add,id}=await openGame(theme);
 const first=await add(1,'Ворон');
 await tap(manager);
 const bestiary=page.locator('#play-summon-bestiary'),manual=page.locator('#play-summon-new');
 for(const [width,height] of [[320,568],[844,390],[820,1180]]){
  await page.setViewportSize({width,height});await frame(page);
  const a=await bestiary.boundingBox(),b=await manual.boundingBox();
  assert.ok(a&&b&&a.height>=44&&b.height>=44,'both sources have touch targets');
  assert.ok(b.x-a.x-a.width>=6||b.y-a.y-a.height>=6,'separate summon sources at '+width);
  for(const control of [bestiary,manual]){
   assert.ok(await control.evaluate(el=>el.scrollWidth<=el.clientWidth&&el.scrollHeight<=el.clientHeight));
  }
 }
 await manual.press('Enter');await frame(page);
 await page.locator('#play-summon-back').press('Enter');await frame(page);
 assert.ok(await manual.evaluate(el=>document.activeElement===el),'manual creation returns to its trigger');
 assert.equal(await id(),first);
 await tap(list.first());
 await tap(manager);
 const name=form.locator('[name=name]'),max=form.locator('[name=maximum]');
 await name.fill('Новый Страж');
 await hp.fill('0');
 await max.fill('12');
 await tap(list.nth(1));
 await page.addScriptTag({content:themeAudit});
 const expected=['play-switch-title','play-switch-description','play-switch-back','play-switch-discard'];
 let minText=Infinity,minFocus=Infinity;
 for(const key of ['play-switch-back','play-switch-discard']){
  await page.keyboard.press('Tab');await frame(page);
  const audit=await page.evaluate(ids=>{
   const {rows,focus,theme}=window.auditSkazTheme();
   return {labels:rows.filter(r=>ids.includes(r.id)),focus,theme};
  },expected);
  assert.equal(audit.theme,theme);
  minText=Math.min(minText,...audit.labels.map(row=>row.ratio));
  minFocus=Math.min(minFocus,audit.focus.ratio);
  assert.equal(audit.focus.id,key);
  assert.ok(audit.focus.visible);
  assert.deepEqual(audit.labels.map(row=>row.id).sort(),[...expected].sort());
  for(const row of [...audit.labels,audit.focus]){
   assert.ok(row.pass&&Number.isFinite(row.ratio)&&!row.manual?.length,theme+' '+row.id);
  }
 }
 await page.keyboard.press('Escape');
 assert.equal(await name.inputValue(),'Новый Страж');
 assert.equal(await hp.inputValue(),'0');
 assert.equal(await max.inputValue(),'12');
 assert.ok(await name.evaluate(el=>document.activeElement===el));
 await tap(form.locator('[type=submit]'));
 const second=await id();
 assert.ok(second&&first!==second);
 await tap(manager);
 assert.equal(await list.count(),3);
 // Cancelling rebuilds the form. The next keystroke must land between 1 and 0.
 await hp.fill('10');await hp.press('ArrowLeft');
 await tap(list.nth(1));
 await page.setViewportSize({width:1180,height:820});await frame(page);
 await tap(page.locator('#play-switch-back'));
 assert.deepEqual(await hp.evaluate(el=>[document.activeElement===el,el.value,el.selectionStart,el.selectionEnd]),[true,'10',1,1]);
 await page.keyboard.type('2');
 assert.equal(await hp.inputValue(),'120');
 assert.equal(await id(),second);
 await hp.fill('0');
 await page.setViewportSize({width:820,height:1180});await frame(page);
 await max.fill('');
 await tap(list.nth(1));
 await tap(page.locator('.dialog-close'));
 assert.equal(await max.inputValue(),'');
 assert.ok(await max.evaluate(el=>document.activeElement===el));
 await max.fill('12');
 await tap(list.nth(1));
 assert.equal(await id(),first);
 await tap(manager);
 assert.equal(await list.count(),3);
 await tap(list.nth(2));
 assert.equal(await id(),second);
 assert.equal(await page.locator('.play-hp-current').innerText(),'0');
 await page.close();
 console.log(theme,{minText,minFocus},'confirmation contrast, focus and unsaved summon OK');
}

async function checkHealthReturn(){
 const {page,l,manager,list,hp,tap,add,id}=await openGame();
 const ids=[];
 for(let n=1;n<=3;n++)ids.push(await add(n,'Страж '+'дальнего северного перевала '.repeat(2)));
 await tap(manager);await tap(list.nth(2));
 const status=l('#workspace-health');
 const geometry=()=>page.evaluate(()=>{
  const rect=selector=>document.querySelector(selector).getBoundingClientRect();
  const hit=selector=>{
   const el=document.querySelector(selector),r=el.getBoundingClientRect();
   return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
  };
  return {
   focus:document.activeElement.id,
   top:rect('#play-actor-prev').top,crest:rect('#session-menu-trigger').bottom,
   previous:hit('#play-actor-prev'),next:hit('#play-actor-next'),
   hp:hit('#workspace-health'),bottom:rect('#workspace-health').bottom,dock:rect('.bottomnav').top
  };
 });
 for(const [width,height] of [[320,568],[568,320],[390,844],[844,390],[700,240],[820,1180]]){
  await page.setViewportSize({width:height,height:width});await frame(page);
  await page.evaluate(()=>window.scrollTo(0,0));await frame(page);
  // Each size must prove a real non-zero to zero write, even if a save is skipped.
  if(await l('.play-hp-current').innerText()==='0'){
   await tap(status);await hp.fill('2');await hp.press('Enter');await frame(page);
  }
  assert.equal(await l('.play-hp-current').innerText(),'2');
  if(width===390){
   // Opening moves focus directly to the numeric field. Repeats must not submit it.
   await status.focus();
   await page.keyboard.down('Enter');
   try{
    await hp.waitFor();
    for(let i=0;i<3;i++){await page.keyboard.down('Enter');await frame(page);}
    assert.ok(await hp.evaluate(el=>document.activeElement===el),'held Enter closed summon health');
   }finally{await page.keyboard.up('Enter');}
  }else await tap(status);
  assert.equal(await hp.inputValue(),'2');
  await hp.fill('10');await hp.press('ArrowLeft');
  await page.setViewportSize({width,height});await frame(page);
  await resizeVisibleArea(page,165,40);
  await page.keyboard.press('Backspace');assert.equal(await hp.inputValue(),'0');
  await page.keyboard.press('Enter');await frame(page);
  await resizeVisibleArea(page,null,null);await frame(page);
  assert.equal(await id(),ids[1]);
  assert.equal(await l('.play-hp-current').innerText(),'0');
  const current=await geometry();
  assert.equal(current.focus,'workspace-health');
  assert.ok(current.hp&&current.bottom<=current.dock,JSON.stringify({width,current}));
  // At 700×240 there may only be space for the focused row.
  if(height>240)assert.ok(current.top>=current.crest&&current.previous&&current.next,JSON.stringify({width,current}));
  await page.keyboard.press('Shift+Tab');await frame(page);
  const back=await geometry();
  assert.equal(back.focus,'play-actor-next');
  assert.ok(back.top>=back.crest&&back.previous&&back.next,JSON.stringify({width,back}));
  // Target the centre directly. Locator.tap() could scroll a covered button into view.
  for(const [selector,expected] of [['#play-actor-prev',ids[0]],['#play-actor-next',ids[1]]]){
   const arrow=l(selector);
   await arrow.evaluate(el=>window.scrollBy(0,el.getBoundingClientRect().top-6));await frame(page);
   const target=await arrow.boundingBox();
   const menu=await l('#session-menu-trigger').boundingBox();
   const x=target.x+target.width/2,y=target.y+target.height/2;
   const details=JSON.stringify({width,height,selector,target,menu});
   assert.ok(target.width>=44&&target.height>=44,details);
   if(target.y<menu.y+menu.height&&target.y+target.height>menu.y)assert.ok(target.x>=menu.x+menu.width,details);
   if(width>height)assert.ok(y>=menu.y&&y<menu.y+menu.height,details);
   const scrolled=await geometry();
   assert.ok(scrolled.previous&&scrolled.next,details);
   await page.touchscreen.tap(x,y);await frame(page);
   assert.equal(await id(),expected,details);
  }
  assert.equal(await l('.play-hp-current').innerText(),'0');
 }
 await tap(manager);assert.equal(await list.count(),4);
 console.log('summon HP after rotation: zero, focus and both arrows OK');
 await page.close();
}

async function checkRosterRemoval({page,l,manager,list,active,hp,tap,add,id},ids){
 // The second actor just reached zero. Fill the roster and distinguish the
 // third actor by both its ID and a non-default reaction count.
 await tap(list.nth(3));
 await tap(l('#play-battle-toggle'));
 await tap(l('#play-turn-reaction'));
 await l('#play-turn-form [name=remaining]').fill('0');
 await tap(l('#play-turn-form button[type=submit]'));
 const last=await add(12,'Страж');
 await tap(manager);await tap(list.nth(2));await tap(manager);
 assert.equal(await list.count(),13);
 assert.equal(await l('#play-summon-new').count(),0);
 await hp.fill('10');await hp.press('ArrowLeft');
 const remove=l('#play-remove-summon'),cancel=l('#play-cancel-remove-summon');
 const focused=button=>button.evaluate(el=>{
  const r=el.getBoundingClientRect();
  return el===document.activeElement&&el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
 });
 for(const [width,height] of [[320,568],[568,320],[700,240],[820,1180],[1180,820]]){
  await remove.press('Enter');await cancel.waitFor();
  await page.setViewportSize({width,height});await frame(page);
  assert.ok(await focused(cancel),'cancel at '+width);
  assert.match(await l('#play-remove-member').textContent(),/№2 · .*хиты 0\/12/);
  await page.keyboard.press('Escape');await frame(page);
  assert.ok(await focused(remove),'return at '+width);
  assert.equal(await id(),ids[1]);assert.equal(await list.count(),13);
  assert.deepEqual(await hp.evaluate(el=>[el.value,el.selectionStart,el.selectionEnd]),['10',1,1]);
 }
 await remove.press('Enter');await tap(l('#play-confirm-remove-summon'));
 await tap(manager);
 const survivors=await list.evaluateAll(rows=>rows.slice(1).map(row=>row.dataset.playSelectSummon));
 assert.deepEqual(survivors,[ids[0],...ids.slice(2),last]);
 await tap(list.nth(2));assert.equal(await id(),ids[2]);
 await tap(manager);assert.equal(await hp.inputValue(),'3');
 await hp.fill('0');await hp.press('Enter');await frame(page);
 await page.reload();await l('#sync-status[data-state=ready]').waitFor();
 assert.equal(await id(),ids[2]);
 assert.equal(await l('#play-turn-reaction [data-turn-remaining]').innerText(),'0');
 await tap(manager);
 assert.equal(await list.count(),12);
 assert.equal(await hp.inputValue(),'0');
 assert.equal(await active.locator('[data-ui-icon=saved][aria-hidden=true] svg').isVisible(),true);
 assert.equal(await page.locator('[data-play-select-summon][aria-pressed=false] [data-ui-icon=saved]').count(),0);
 assert.match(await active.textContent(),/№2 · .*хиты 0\/12/);
 assert.equal(await l('#play-summon-form label').nth(1).textContent(),'Текущие хиты · №2');
 assert.equal(await l('#play-summon-new').count(),1);
 console.log('full roster: cancellation, ordinal change, HP and reaction by ID OK');
}

// Owner rehearsal: two summons with the same name, different reactions in round 2.
async function checkRoundReturn(game){
 const {page,l,tap,add,id}=game;
 const reaction=l('#play-turn-reaction');
 const remaining=l('#play-turn-form [name=remaining]');
 const maximum=l('#play-turn-form [name=maximum]');
 const check=async(actor,count,round=2)=>{
  assert.equal(await id(),actor);
  assert.equal(await reaction.locator('[data-turn-remaining]').innerText(),String(count));
  assert.equal(await l('#play-round-label').innerText(),String(round));
 };
 const edit=async(number,value)=>{
  await tap(reaction);
  assert.equal(await l('#play-turn-actor').innerText(),'Призыв №'+number+' · Страж · ручной счётчик');
  assert.equal(await maximum.inputValue(),'1');
  await remaining.fill(value);
 };
 try{
  await page.setViewportSize({width:744,height:1133});
  await tap(l('#play-battle-toggle'));
  await tap(l('#play-next-round'));
  const first=await add(1,'Страж'),second=await add(2,'Страж');
  assert.ok(first&&second&&first!==second);
  await tap(l('#play-actor-prev'));await check(first,1);
  await tap(l('#play-actor-next'));await check(second,1);
  await tap(l('.bottomnav [data-page=campaign]'));
  await page.setViewportSize({width:1133,height:744});await frame(page);
  await tap(page.getByRole('button',{name:'Вернуться в игру',exact:true}));
  await check(second,1);
  await edit(2,'0');
  await page.setViewportSize({width:744,height:1133});await frame(page);
  assert.equal(await remaining.inputValue(),'0');
  await page.keyboard.press('Escape');await frame(page);
  assert.ok(await reaction.evaluate(el=>{
   const r=el.getBoundingClientRect();
   return el===document.activeElement&&el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
  }),'return to visible reaction after cancel');
  await check(second,1);
  const save=l('#play-turn-form [type=submit]');
  await edit(2,'0');await tap(save);await check(second,0);
  await tap(l('#play-actor-prev'));await check(first,1);
  await edit(1,'2');await tap(save);await check(first,2);
  await page.reload();await l('#sync-status[data-state=ready]').waitFor();await frame(page);
  await check(first,2);
  await tap(l('#play-actor-next'));await check(second,0);
  await tap(l('#play-next-round'));await check(second,1,3);
  await tap(l('#play-actor-prev'));await check(first,1,3);
  await tap(l('#play-actor-prev'));await check(null,1,3);
  console.log('round 2, campaign return, separate reactions, round 3 OK');
 }finally{await page.close()}
}

async function checkLongRosterReturn(index){
 const game=await openGame();
 const {page,l,manager,list,active,hp,tap,add,id}=game;
 const ids=[];
 for(let i=1;i<=11;i++)ids.push(await add(i,'Страж '+'дальнего северного перевала '.repeat(2)));
 const source=l('#play-summon-bestiary'),manual=l('#play-summon-new'),back=l('#catalog-return-to-summons');
 const measure=el=>{
  const r=el.getBoundingClientRect(),clip=document.querySelector('#dialog-content').getBoundingClientRect();
  const start=Math.max(clip.top,visualViewport.offsetTop);
  const end=Math.min(clip.bottom,visualViewport.offsetTop+visualViewport.height);
  const top=Math.max(start,r.top),bottom=Math.min(end,r.bottom);
  return {focused:el===document.activeElement,top:r.top-start,bottom:end-r.bottom,
   reachable:bottom>top&&el.contains(document.elementFromPoint(r.x+r.width/2,(top+bottom)/2))};
 };
 if(index!==ids.length){
  await tap(manager);await tap(list.nth(index));
 }
 const labels=l('#play-summon-form label');
 await tap(manager);await hp.fill('10');await hp.press('ArrowLeft');
 for(const [w,h] of [[820,1180],[1180,820],[390,844],[320,568],[568,320],[844,390],[700,240],[1512,982]]){
  await page.setViewportSize({width:h,height:w});await frame(page);
  await source.press('Enter');await back.waitFor();
  await page.setViewportSize({width:w,height:h});await frame(page);
  await resizeVisibleArea(page,165,40);
  await back.press('Enter');await frame(page);await frame(page);
  const initial=await source.evaluate(measure);
  assert.ok(initial.focused&&initial.reachable&&initial.top>=0&&initial.bottom>=0,'bestiary above keyboard at '+w);
  await resizeVisibleArea(page,null,null);
  const actor=await active.evaluate(measure);
  assert.deepEqual(await labels.allTextContents(),['Имя','Текущие хиты','Максимум хитов'].map(label=>label+' · №'+index));
  if(!actor.reachable){
   assert.equal(index,2,'last selected participant should remain visible');
   const name=await labels.first().evaluate(measure);
   assert.ok(name.top>=0&&name.reachable,'numbered editor at '+w);
  }
  for(const control of [source,manual]){
   const rect=await control.evaluate(measure);
   assert.ok(rect.reachable&&rect.top>=0&&rect.bottom>=0,JSON.stringify({w,rect}));
   assert.equal(rect.focused,control===source);
  }
  await page.screenshot({path:join(dir,'return-'+index+'-'+w+'.png')});
  assert.equal(await id(),ids[index-1]);
  assert.equal(await list.count(),12);
  assert.deepEqual(await hp.evaluate(el=>[el.value,el.selectionStart,el.selectionEnd]),['10',1,1]);
  await page.keyboard.press('Tab');await frame(page);
  assert.ok((await manual.evaluate(measure)).focused);
  await page.keyboard.press('Enter');await frame(page);
  assert.deepEqual(await labels.allTextContents(),['Имя','Текущие хиты','Максимум хитов']);
  await resizeVisibleArea(page,165,40);
  await page.keyboard.press('Escape');await frame(page);
  const current=await manual.evaluate(measure);
  assert.ok(current.focused&&current.reachable&&current.top>=0&&current.bottom>=0,'manual above keyboard at '+w);
  await resizeVisibleArea(page,null,null);
  for(const control of [source,manual]){
   const rect=await control.evaluate(measure);
   assert.ok(rect.reachable&&rect.top>=0&&rect.bottom>=0,'both commands after closing keyboard at '+w);
   assert.equal(rect.focused,control===manual);
  }
 }
 if(index===2){
  const name=l('#play-summon-form [name=name]');
  const original=await name.inputValue();
  for(const [width,height,method] of [[320,568,'escape'],[568,320,'back'],[820,1180,'close'],[1180,820,'escape'],[390,844,'back'],[700,240,'escape']]){
   await page.setViewportSize({width:height,height:width});await frame(page);
   await name.fill('Страж гор');await name.press('End');
   for(let i=0;i<3;i++)await name.press('Shift+ArrowLeft');
   await tap(list.nth(11));await l('#play-switch-title').waitFor();
   await page.setViewportSize({width,height});await frame(page);
   // The keyboard may already be open when the draft returns.
   await resizeVisibleArea(page,165,40);
   if(method==='escape')await page.keyboard.press('Escape');
   else await tap(l(method==='back'?'#play-switch-back':'.dialog-close'));
   await frame(page);
   for(const offset of [40,0]){
    if(!offset)await resizeVisibleArea(page,165,offset,'scroll');
    const rect=await name.evaluate(measure);
    assert.ok(rect.focused&&rect.reachable&&rect.top>=0&&rect.bottom>=0,'name after cancel at '+width);
    assert.ok(await name.evaluate(el=>{
     const clip=document.querySelector('#dialog-content').getBoundingClientRect();
     const bounds=el.labels[0].getBoundingClientRect();
     return bounds.top>=Math.max(clip.top,visualViewport.offsetTop)&&
      bounds.bottom<=Math.min(clip.bottom,visualViewport.offsetTop+visualViewport.height);
    }),'name and summon number above keyboard at '+width);
   }
   assert.deepEqual(await name.evaluate(el=>[el.selectionStart,el.selectionEnd,el.selectionDirection]),[6,9,'backward']);
   await page.keyboard.type('X');
   assert.equal(await name.inputValue(),'Страж X');
   assert.equal(await id(),ids[1]);assert.equal(await hp.inputValue(),'10');
   await resizeVisibleArea(page,null,null);
  }
  await name.fill(original);
  const before=await list.allTextContents();
  await hp.fill('0');await hp.press('Enter');await frame(page);
  assert.equal(await id(),ids[1]);
  await tap(manager);
  before[index]=before[index].replace('хиты 2/12','хиты 0/12');
  assert.match(before[index],/хиты 0\/12/);
  assert.deepEqual(await list.allTextContents(),before);
  await checkRosterRemoval(game,ids);
 }
 await page.close();
}

async function checkList(){
 const {page,l,manager,form,list,active,id,hp,tap,add}=await openGame();
 const ids=[null];
 for(let i=1;i<=12;i++)ids.push(await add(i,'Страж '+'дальнего северного перевала '.repeat(2)));
 const info=()=>page.evaluate(()=>{
  const a=document.querySelector('[data-play-select-summon][aria-pressed=true]');
  const f=document.activeElement;
  const c=document.querySelector('#dialog-content');
  const r=a.getBoundingClientRect(),clip=c.getBoundingClientRect();
  const top=Math.max(r.top,clip.top),end=Math.min(r.bottom,clip.bottom);
  const hit=end>top&&a.contains(document.elementFromPoint(r.left+r.width/2,(top+end)/2));
  return [f.id,Math.round(r.top),c.scrollTop,c.scrollWidth-c.clientWidth,hit];
 });
 await tap(manager);
 assert.equal(await list.count(),13);
 const visible=async()=>{
  const [focus,top,scroll,overflow,hit]=await info();
  console.log(page.viewportSize(),focus,top,scroll,overflow);
  assert.equal(focus,'play-summon-choice-12');
  assert.equal(overflow,0);
  assert.ok(hit,'active entry can be tapped without scrolling');
  assert.equal(await active.getAttribute('data-play-select-summon'),ids[12]);
 };
 for(const [width,height] of [[820,1180],[1180,820],[390,844],[320,240]]){
  await page.setViewportSize({width,height});await frame(page);
  await page.screenshot({path:join(dir,width+'.png')});
  await visible();
 }
 // Browser centering can hide the only distinguishing number on a tall row.
 const checkChoice=async index=>{
  await frame(page);
  const position=await list.nth(index).evaluate(button=>{
   const clip=button.closest('#dialog-content').getBoundingClientRect();
   const rect=button.getBoundingClientRect();
   const text=button.lastChild;
   const number=document.createRange();
   number.setStart(text,0);
   number.setEnd(text,text.data.indexOf('·'));
   const visible=number.getBoundingClientRect().bottom<=clip.bottom;
   return [document.activeElement===button&&visible,rect.top-clip.top,clip.bottom-rect.bottom,rect.height,clip.height];
  });
  const [focused,start,end,height,available]=position;
  assert.ok(focused&&start>=0&&(height+12>available||end>=0),'visible choice '+index+' '+position);
  assert.equal(await active.getAttribute('data-play-select-summon'),ids[12]);
 };
 await page.keyboard.press('Shift+Tab');
 await checkChoice(11);
 for(const [width,height] of [[568,320],[320,240]]){
  await page.setViewportSize({width,height});
  await checkChoice(11);
 }
 await page.keyboard.press('Tab');
 await checkChoice(12);
 await hp.fill('0');
 await tap(list.nth(12));
 assert.equal(await hp.evaluate(e=>document.activeElement===e),true);
 await tap(list.nth(1));
 await page.screenshot({path:join(dir,'confirm.png')});
 assert.equal(await id(),ids[12]);
 await page.keyboard.press('Tab');
 assert.equal(await page.evaluate(()=>document.activeElement.id),'play-switch-back');
 await page.keyboard.press('Tab');
 await frame(page);
 assert.ok(await l('#play-switch-discard').evaluate(el=>{
  const r=el.getBoundingClientRect();
  return document.activeElement===el&&el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
 }));
 await page.screenshot({path:join(dir,'end.png')});
 await page.keyboard.press('Escape');
 assert.equal(await hp.inputValue(),'0');
 assert.equal(await hp.evaluate(e=>document.activeElement===e),true);
 await tap(list.first());
 await tap(l('#play-switch-back'));
 assert.equal(await hp.inputValue(),'0');
 assert.equal(await id(),ids[12]);
 await tap(list.nth(1));
 await tap(l('#play-switch-discard'));
 assert.equal(await id(),ids[1]);
 await tap(manager);await tap(list.nth(12));await tap(manager);
 assert.equal(await hp.inputValue(),'12');
 await page.setViewportSize({width:390,height:844});
 await hp.fill('0');
 await tap(list.nth(1));
 await page.screenshot({path:join(dir,'switch.png')});
 await tap(l('.dialog-close'));
 await tap(form.locator('[type=submit]'));
 await page.reload();await l('#sync-status[data-state=ready]').waitFor();
 assert.equal(await id(),ids[12]);
 await tap(manager);
 assert.equal(await list.count(),13);
 assert.equal(await hp.inputValue(),'0');
 await tap(list.first());
 await tap(manager);
 assert.equal(await form.count(),0);
 await tap(list.nth(1));
 assert.equal(await id(),ids[1]);
 console.log('12 summons: cancel, discard, zero HP, reload, full roster OK');
 // Keep HP in the same place when only the length of the name varies.
 const rename=async value=>{
  await tap(manager);
  await form.locator('[name=name]').fill(value);
  await tap(form.locator('[type=submit]'));
 };
 const longName='Щ'.repeat(80);
 await rename('Луч');
 await tap(l('#play-actor-next'));
 await rename(longName);
 const measure=()=>page.evaluate(()=>{
  const name=document.querySelector('.play-hero-name strong');
  const hp=document.querySelector('#workspace-health').getBoundingClientRect();
  const band=document.querySelector('.play-hero-band').getBoundingClientRect();
  const lineHeight=parseFloat(getComputedStyle(name).lineHeight);
  return {
   lines:Math.round(name.getBoundingClientRect().height/lineHeight),
   band:Math.round(band.height),left:Math.round(hp.left),top:Math.round(hp.top),
   overflow:document.documentElement.scrollWidth>document.documentElement.clientWidth
  };
 });
 for(const [width,height] of [[320,568],[390,844],[700,320],[820,1180],[1180,820],[1512,982]]){
  await page.setViewportSize({width,height});await frame(page);
  await page.evaluate(()=>window.scrollTo(0,0));await frame(page);
  const long=await measure();
  assert(long.lines>0&&long.lines<=2);
  if(width<=820){
   const lines=await l('.play-hero-name strong').evaluate(el=>
    el.getBoundingClientRect().height/parseFloat(getComputedStyle(el).lineHeight));
   assert.ok(Math.abs(lines-2)<0.01,'two complete lines at '+width+': '+lines);
  }
  assert.equal(long.overflow,false);
  await page.screenshot({path:join(dir,'long-'+width+'.png')});
  await tap(l('#play-actor-prev'));
  assert.equal(await id(),ids[1]);
  assert.deepEqual(await measure(),long,'stable HP at '+width);
  await tap(l('#play-actor-next'));
  assert.equal(await id(),ids[2]);
  assert.deepEqual(await measure(),long);
 }
 await tap(manager);
 assert.ok((await active.innerText()).includes(longName));
 assert.equal(await form.locator('[name=name]').inputValue(),longName);
 console.log('short and 80-character names: stable strip and HP across six sizes');
 await hp.fill('9999');
 await form.locator('[name=maximum]').fill('9999');
 await tap(form.locator('[type=submit]'));
 const checkHP=async value=>{
  const button=l('#workspace-health');
  assert.equal(await button.locator('strong').innerText(),value);
  assert.ok(await button.evaluate(el=>{
   const [now,max]=el.querySelectorAll('strong span');
   const a=now.getBoundingClientRect(),b=max.getBoundingClientRect();
   return el.scrollWidth<=el.clientWidth&&Math.min(a.bottom,b.bottom)>Math.max(a.top,b.top);
  }),'both HP numbers fit on one line');
 };
 for(const [width,height] of [[320,568],[390,844],[700,320],[820,1180],[1180,820],[1320,720],[1512,982]]){
  await page.setViewportSize({width,height});await frame(page);
  await page.evaluate(()=>window.scrollTo(0,0));await frame(page);
  await checkHP('9999 / 9999');
  const big=await measure();
  assert.equal(big.overflow,false);
  await page.screenshot({path:join(dir,'hp-'+width+'.png')});
  await tap(l('#play-actor-prev'));
  await checkHP('1 / 12');
  assert.deepEqual(await measure(),big,'different HP at '+width);
  await tap(l('#play-actor-next'));
  assert.deepEqual(await measure(),big);
 }
 console.log('HP aligned across seven sizes');
 await tap(manager);
 const fields=[form.locator('[name=name]'),hp,form.locator('[name=maximum]'),form.locator('[type=submit]')];
 for(const [width,height] of [[320,240],[390,288],[700,212],[820,580],[1180,360]]){
  await page.setViewportSize({width,height});await frame(page);
  for(const [i,field] of fields.entries()){
   if(i===0)await tap(field);
   else await page.keyboard.press('Tab');
   await frame(page);
   if(i<3)await assertLabelClearance(field);
   assert.ok(await field.evaluate(el=>{
    const r=el.getBoundingClientRect(),close=document.querySelector('.dialog-close');
    const c=close.getBoundingClientRect();
    const overlaps=r.right>c.left&&r.left<c.right&&r.top<c.bottom&&r.bottom>c.top;
    const reachable=el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
    return document.activeElement===el&&reachable&&!overlaps&&close.contains(document.elementFromPoint(c.left+c.width/2,c.top+c.height/2));
   }),'editor focus and close button at '+width+' field '+i);
  }
 }
 console.log('summon editor: Tab, tap and close target across five short viewports');
 // Simulate the smaller visible area separately from resizing the layout.
 await page.setViewportSize({width:390,height:844});await frame(page);
 await hp.fill('1234');
 await page.keyboard.press('ArrowLeft');
 for(const [height,offsetTop] of [[288,0],[180,80],[250,42],[844,0]]){
  await resizeVisibleArea(page,height,offsetTop);
  const position=await hp.evaluate(el=>{
   const r=el.getBoundingClientRect(),c=document.querySelector('.dialog-close').getBoundingClientRect();
   return [el===document.activeElement,el.value,el.selectionStart,el.selectionEnd,r.top,r.bottom,c.top,c.bottom,document.querySelector('#dialog').getAttribute('data-dialog-viewport')];
  });
  assert.deepEqual(position.slice(0,4),[true,'1234',3,3]);
  assert.equal(position[8],height===844?null:'form');
  assert.ok(position[4]>=offsetTop&&position[5]<=offsetTop+height,'visible HP input');
  assert.ok(position[6]>=offsetTop&&position[7]<=offsetTop+height,'visible close button');
 }
 await page.close();
}

async function checkBestiaryRetry(theme,width,height,scenario){
 const {page,l,manager,list,hp,tap,add,id}=await openGame(theme);
 let release;
 try{
  const first=await add(1,'Ворон');
  await tap(manager);
  await hp.fill('10');await hp.press('ArrowLeft');
  const source=l('#play-summon-bestiary');
  await tap(source);
  const search=l('#catalog-search input[name=q]');
  const wolf=url=>url.pathname==='/api/catalog'&&url.searchParams.get('q')==='волк';
  const delayed=scenario==='late'||scenario==='switch';
  const gate=new Promise(resolve=>{release=resolve});
  const sent=page.waitForRequest(request=>wolf(new URL(request.url())));
  await page.route(wolf,async route=>{
   if(!delayed)return route.fulfill({status:503,json:{error:'QA offline'}});
   await gate;
   await route.continue();
  },{times:1});
  await search.fill('волк');await sent;
  const again=l('#catalog-retry');
  if(!delayed)await again.waitFor();
  await page.setViewportSize({width,height});await frame(page);
  if(scenario==='switch'){
   const campaigns=async()=>{
    await tap(l('#session-menu-trigger'));await tap(l('#campaign-settings'));
    await l('#campaigns-list-title').waitFor();
   };
   const play=async()=>{
    await l('#dialog').waitFor({state:'hidden'});await frame(page);
    await tap(l(':is(.sidebar nav,.bottomnav) [data-page="play"]:visible'));
    await manager.waitFor();
   };
   await campaigns();await tap(l('#new-campaign'));
   await l('#new-campaign-name').fill('Лунный берег '+width);
   const name='Риан '+width;
   await l('#new-hero-name').fill(name);await l('#new-hero-name').press('Enter');
   await l('#dialog').waitFor({state:'hidden'});
   await page.waitForFunction(value=>document.body.innerText.includes(value),name);
   const response=page.waitForResponse(r=>wolf(new URL(r.url()))&&r.ok());
   release();await (await response).finished();await frame(page);
   assert.equal(await l('#catalog-return-to-summons').count(),0);
   assert.equal(await l('#play-summon-dialog').count(),0);
   await play();
   assert.equal(await id(),null);
   await tap(manager);
   assert.equal(await list.count(),1);
   assert.equal(await hp.inputValue(),'');
   await page.keyboard.press('Escape');await frame(page);
   await campaigns();
   await tap(l('[data-select-character]').filter({hasText:'Мирен Таль'}));
   await play();
   assert.equal(await id(),first);
   await tap(manager);
   assert.equal(await list.count(),2);
   assert.equal(await hp.inputValue(),'1','restore saved HP, not the abandoned draft');
   console.log(width,height,theme,'campaign switch during search OK');
   return;
  }
  if(scenario==='retry'){
   const response=page.waitForResponse(r=>wolf(new URL(r.url()))&&r.ok());
   await again.press('Enter');await response;
   await l('#catalog-results[aria-busy=false]').waitFor();
   assert.equal(await search.inputValue(),'волк');
   assert.equal(await again.count(),0);
  }
  await l('#catalog-return-to-summons').press('Enter');await frame(page);
  assert.ok(await source.evaluate(el=>{
   const r=el.getBoundingClientRect();
   return el===document.activeElement&&el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
  }),'return to bestiary trigger');
  assert.equal(await id(),first);
  assert.equal(await list.count(),2);
  assert.deepEqual(await hp.evaluate(el=>[el.value,el.selectionStart,el.selectionEnd]),['10',1,1]);
  if(delayed){
   await hp.focus();await hp.press('Home');await hp.press('ArrowRight');
   const original=await hp.elementHandle();
   try{
    const response=page.waitForResponse(r=>wolf(new URL(r.url()))&&r.ok());
    release();await (await response).finished();await frame(page);
    assert.deepEqual(await hp.evaluate((el,node)=>[document.activeElement===el,el===node,el.selectionStart],original),[true,true,1]);
    await page.keyboard.type('2');
    assert.equal(await hp.inputValue(),'120');
    assert.equal(await id(),first);
   }finally{await original.dispose()}
  }
  console.log(width,height,theme,scenario,'draft and selection OK');
 }finally{release?.();await page.unrouteAll({behavior:'wait'});await page.close()}
}

async function checkBestiaryFocus(page){
 const search=page.locator('#catalog-search input[name=q]');
 const back=page.locator('#catalog-return-to-summons');
 const check=async control=>{
  assert.equal(await control.evaluate(node=>{
   const r=node.getBoundingClientRect();
   const dock=document.querySelector('.bottomnav')?.getBoundingClientRect();
   const end=dock?.height?dock.top:innerHeight;
   return node===document.activeElement&&r.top>=0&&r.bottom<=end&&
    [r.left+5,r.right-5].every(x=>node.contains(document.elementFromPoint(x,r.top+r.height/2)));
  }),true,String(control)+' '+JSON.stringify(page.viewportSize()));
 };
 // Simulate a visual keyboard and hold the response while reading below search.
 await page.setViewportSize({width:390,height:568});await frame(page);
 await page.evaluate(()=>{
  Object.defineProperty(visualViewport,'height',{configurable:true,value:240});
  visualViewport.dispatchEvent(new Event('resize'));
 });
 await frame(page);
 const wolfQuery=url=>url.pathname==='/api/catalog'&&url.searchParams.get('q')==='волк';
 let resume;
 const gate=new Promise(resolve=>{resume=resolve});
 await page.route(wolfQuery,async route=>{await gate;await route.continue()},{times:1});
 const pending=page.waitForRequest(request=>wolfQuery(new URL(request.url())));
 try{
  await search.fill('волк');
  await search.press('ArrowLeft');
  await pending;
  await page.evaluate(()=>window.scrollBy({top:190,behavior:'instant'}));await frame(page);
  assert.ok(await search.evaluate(n=>n.getBoundingClientRect().top<0));
  const position=await page.evaluate(()=>scrollY);
  resume();
  await page.locator('#catalog-results[aria-busy=false]').waitFor();await frame(page);
  assert.equal(await page.evaluate(()=>scrollY),position);
 }finally{
  resume();
  await page.evaluate(()=>{
   delete visualViewport.height;
   visualViewport.dispatchEvent(new Event('resize'));
  });
 }
 await frame(page);
 await check(search);
 for(const [width,height] of [[820,610],[1180,380],[700,212],[320,240],[390,288],[820,1180],[320,240]]){
  await page.setViewportSize({width,height});await frame(page);
  await check(search);
  assert.deepEqual(await search.evaluate(n=>[n.value,n.selectionStart,n.selectionEnd]),['волк',3,3]);
  if(width===700){
   if(!mode)assert.ok(await back.evaluate(n=>{
    const r=n.getBoundingClientRect();
    return n.contains(document.elementFromPoint(r.left+5,r.top+r.height/2));
   }));
   await page.screenshot({path:join(dir,'bestiary-search.png')});
  }
 }
 await page.keyboard.press('Shift+Tab');await frame(page);
 await check(back);
 for(const [width,height] of [[700,212],[390,288],[320,240],[1180,820]]){
  await page.setViewportSize({width,height});await frame(page);
  await check(back);
 }
}

async function checkCampaignReturn(){
 const {page,l,manager,form,list,id,hp,tap,add}=await openGame();
 await tap(l('#play-battle-toggle'));
 await tap(l('#play-next-round'));
 const first=await add(1,'Страж'),second=await add(2,'Страж');
 await tap(l('#play-actor-prev'));
 assert.equal(await id(),first);
 await tap(manager);
 await hp.fill('0');
 await tap(l('#play-summon-bestiary'));
 await checkBestiaryFocus(page);
 await tap(l('#catalog-return-to-summons'));
 assert.equal(await hp.inputValue(),'0');
 await tap(form.locator('[type=submit]'));
 assert.equal(await id(),first);
 assert.equal(await l('.play-hp-current').innerText(),'0');
 await tap(manager);assert.equal(await list.count(),3);
 await tap(l('#play-summon-bestiary'));
 const search=l('#catalog-search input[name=q]');
 await search.fill('Полярный волк');
 await search.press('Enter');
 await tap(l('.catalog-tile').filter({hasText:'Полярный волк'}).getByRole('button').first());
 await tap(l('#catalog-add-summon'));
 const wolf=await id();
 assert.ok(wolf&&wolf!==first&&wolf!==second);
 assert.equal(await l('.play-hp-current').innerText(),'75');
 const stat=l('#play-summon-stat-block');
 const visibleStat=async()=>{
  await frame(page);
  assert.ok(await stat.evaluate(n=>{
   const rect=n.getBoundingClientRect();
   const dock=document.querySelector('.bottomnav').getBoundingClientRect();
   return n===document.activeElement&&rect.top>=0&&rect.bottom<=(dock.height?dock.top:innerHeight)&&
    n.contains(document.elementFromPoint(rect.left+rect.width/2,rect.top+rect.height/2));
  }),JSON.stringify(page.viewportSize()));
 };
 await tap(stat);
 assert.match(await l('#dialog-content').innerText(),/Полярный волк/);
 await page.keyboard.press('Escape');
 await visibleStat();
 await page.screenshot({path:join(dir,'wolf.png')});
 await tap(stat);
 await page.setViewportSize({width:820,height:580});await frame(page);
 await tap(page.getByRole('button',{name:'К призыву',exact:true}).first());
 await visibleStat();
 for(const [width,height] of [[320,240],[700,212],[1180,360],[390,288],[820,1180]]){
  await page.setViewportSize({width,height});
  await visibleStat();
 }
 await page.setViewportSize({width:1180,height:820});await frame(page);
 await tap(l('button[data-page=campaign]:visible').first());
 await page.setViewportSize({width:820,height:1180});await frame(page);
 await tap(page.getByRole('button',{name:'Вернуться в игру'}).first());
 assert.equal(await id(),wolf);
 assert.equal(await l('#play-round-label').innerText(),'2');
 await page.reload();await l('#sync-status[data-state=ready]').waitFor();
 assert.equal(await id(),wolf);
 assert.equal(await l('#play-round-label').innerText(),'2');
 await tap(manager);
 assert.equal(await list.count(),4);
 await tap(list.nth(1));
 assert.equal(await id(),first);
 assert.equal(await l('.play-hp-current').innerText(),'0');
 console.log('OK: 0 HP, wolf, campaign, round 2, two rotations, reload');
}

async function checkOpenSheet({page,l,id,tap,add},theme,width,height){
 const read=async()=>await (await fetch(origin+'/api/workspace')).json();
 const ready=async()=>{await l('#sync-status[data-state=ready]').waitFor();await frame(page)};
 const nav=async tab=>{await tap(l('nav:visible [data-page='+tab+']:visible').first());await l('body[data-page='+tab+']').waitFor()};
 const counts=async expected=>assert.deepEqual(await l('[data-turn-remaining]').allTextContents(),expected.split(''));
 const mark=async kind=>{
  await tap(l('#play-turn-'+kind));
  await l('#play-turn-form [name=remaining]').fill('0');
  await tap(l('#play-turn-form button[type=submit]'));
 };
 const goals=l('#hero-bio-input-goals'),wis=l('#hero-number-wis');
 const gate=Promise.withResolvers(),commands=[],endpoint=origin+'/api/resources/change';
 try{
  const start=await read();
  await page.setViewportSize({width,height});await frame(page);
  await nav('hero');await tap(l('#sheet-edit'));
  await wis.fill('15');await tap(l('#hero-jump-goals'));await goals.fill('Найти маяк');
  await goals.evaluate(el=>el.setSelectionRange(6,10,'backward'));
  await nav('play');
  await tap(l('#play-battle-toggle'));
  await mark('action');await counts('1011');
  if(sheetRetry)await page.route(endpoint,async route=>{
   commands.push(route.request().postDataJSON());
   const attempt=commands.length,response=await route.fetch();
   await gate.promise;
   await route.fulfill(attempt===1||attempt===3?{response,body:'{'}:{response});
  });
  await tap(l('[data-play-cast$=":magic-missile"]'));
  if(!sheetRetry)await ready();
  const first=await add(1,'Ворон сумеречной долины');
  assert.ok(first);await mark('reaction');await counts('1110');
  assert.equal(await id(),first);
  if(!sheetRetry){
   await tap(l('#toast.show #undo'));await ready();
   assert.equal((await read()).state.slots[1],start.state.slots[1]);
  }
  await tap(l('#play-next-round'));await counts('1111');
  await mark('bonus');await counts('1101');
  await page.setViewportSize({width:height,height:width});await frame(page);
  await nav('hero');await frame(page);
  if(sheetRetry){
   gate.resolve();
   await l('#sync-status[data-state=problem]').waitFor();
   const spent=await read();
   assert.equal(spent.state.slots[1],start.state.slots[1]-1);
   const reply=page.waitForResponse(r=>r.url()===endpoint&&r.request().postDataJSON().targetMutationId===commands[0].mutationId);
   await Promise.all([reply,tap(l('#toast.show #undo'))]);
   await l('#sync-status[data-state=problem]').waitFor();
   const checkReceipt=async (status,keyboard=false,capture=true)=>{
    const notice=l('#toast.show[data-resource-notice='+status+']');
    await notice.waitFor();await frame(page);
    const covered=await notice.evaluate(el=>{
     const box=el.getBoundingClientRect();
     const {offsetTop,height}=visualViewport;
     if(box.top<offsetTop-0.01||box.bottom>offsetTop+height+0.01)return ['outside viewport'];
     const controls=document.querySelectorAll('#session-menu-trigger,.hero-toolbar button,textarea[id^=hero-bio-input-],input[data-sheet-number]');
     const obstacles=[...controls].map(node=>({id:node.id,r:node.getBoundingClientRect()}));
     for(const label of document.querySelectorAll('.sheet-numbers label')){
      const range=document.createRange();
      range.selectNodeContents(label);range.setEndBefore(label.control);
      for(const r of range.getClientRects())obstacles.push({id:label.control.id+' caption',r});
     }
     return obstacles.filter(({r})=>{
      return Math.min(box.right,r.right)-Math.max(box.left,r.left)>0.01&&Math.min(box.bottom,r.bottom)-Math.max(box.top,r.top)>0.01;
     }).map(node=>node.id);
    });
    assert.deepEqual(covered,[],status+' obscures sheet controls: '+covered);
    assert.equal(await notice.locator('#undo').count(),0);
    if(await notice.locator('.undo-glyph').isVisible()){
     const icons=await notice.locator('.undo-glyph [data-ui-icon]:visible').evaluateAll(nodes=>nodes.map(node=>node.dataset.uiIcon));
     assert.deepEqual(icons,['undo',status==='saved'?'saved':'pending']);
    }
    if(capture)await page.screenshot({path:dir+(keyboard?'/keyboard-':'/sheet-')+status+'-'+width+'.png'});
   };
   await checkReceipt('pending');
   if(sheetNumber)await checkSheetNumbers(page,tap,l,checkReceipt);
   else{
    await tap(l('#hero-jump-goals'));await page.keyboard.press('Tab');await frame(page);
    await resizeVisibleArea(page,212,42);
   }
   await checkReceipt('pending',true);
   await Promise.all([page.waitForRequest(endpoint),page.evaluate(()=>window.dispatchEvent(new Event('online')))]);
   await ready();await checkReceipt('saved',true);
   await resizeVisibleArea(page,null,null);
   if(sheetNumber)await tap(l('#hero-jump-goals'));
   await checkReceipt('saved');
   assert.equal(await l('#toast .undo-glyph:visible').count(),0);
   assert.equal(commands.length,4);
   assert.deepEqual(commands[0],commands[1]);
   assert.deepEqual(commands[2],commands[3]);
   assert.equal(commands[2].targetMutationId,commands[0].mutationId);
   const restored=await read();
   assert.equal(restored.revision,start.revision+2);
   assert.equal(restored.state.slots[1],start.state.slots[1]);
  }
  assert.deepEqual(await goals.evaluate(el=>{
   const r=el.getBoundingClientRect();
   return [el.selectionStart,el.selectionEnd,el.selectionDirection,el===document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)];
  }),[6,10,'backward',true]);
  assert.equal(await goals.inputValue(),'Найти маяк');
  assert.equal(await wis.inputValue(),'15');
  await tap(l('#hero-jump-goals'));await page.keyboard.press('Tab');await frame(page);
  assert.equal(await page.evaluate(()=>document.activeElement.id),'hero-bio-input-goals');
  await page.keyboard.insertText('башню');
  assert.equal(await goals.inputValue(),'Найти башню');
  await tap(l('#sheet-save'));await ready();
  const final=await read();
  assert.equal(final.characterBiography.goals,'Найти башню');
  assert.equal(final.state.hp,start.state.hp);
  assert.equal(final.state.slots[1],start.state.slots[1]);
  await nav('play');
  assert.equal(await id(),first);await counts('1101');
  await tap(l('#play-actor-prev'));await counts('1111');
  await nav('hero');await page.reload();await ready();
  await tap(l('#sheet-edit'));
  assert.equal(await wis.inputValue(),'15');
  assert.equal(await goals.inputValue(),'Найти башню');
  console.log(sheetNumber?'sheet-number':sheetRetry?'sheet-retry':'sheet-draft',theme,width,height,'OK');
 }finally{gate.resolve();await page.close()}
}

// Walk both directions. Calling focus() directly misses native scroll anchoring
// when Shift+Tab crosses a row boundary above the software keyboard.
async function checkSheetNumbers(page,tap,l,checkReceipt){
 await tap(l('#hero-jump-stats'));
 const wis=l('#hero-number-wis');
 await tap(wis);
 await resizeVisibleArea(page,180,24);
 await resizeVisibleArea(page,180,36,'scroll');
 await wis.fill('16');await frame(page);
 const order=await l('input[data-sheet-number]').evaluateAll(nodes=>nodes.map(el=>el.id));
 assert.equal(order.length,9);
 const start=order.indexOf('hero-number-wis');
 assert.ok(start>0);
 for(let i=-start;i<order.length;i++){
  const id=order[Math.abs(i)];
  if(i!==-start)await page.keyboard.press(i<=0?'Shift+Tab':'Tab');
  await frame(page);
  const state=await page.evaluate(()=>{
   const el=document.activeElement,box=el.getBoundingClientRect(),v=visualViewport;
   const top=Math.max(v.offsetTop,document.querySelector('.hero-toolbar').getBoundingClientRect().bottom);
   const range=document.createRange();
   range.selectNodeContents(el.closest('label'));range.setEndBefore(el);
   const caption=range.getBoundingClientRect();
   return {id:el.id,top:Math.min(box.top,caption.top)-top,bottom:v.offsetTop+v.height-Math.max(box.bottom,caption.bottom),
    visible:document.elementFromPoint(box.x+box.width/2,box.y+box.height/2)===el};
  });
  assert.equal(state.id,id);
  assert.ok(state.top>=-0.01&&state.bottom>=-0.01&&state.visible,JSON.stringify(state));
  await checkReceipt('pending',true,i===-start);
 }
 await wis.fill('15');await frame(page);
}
