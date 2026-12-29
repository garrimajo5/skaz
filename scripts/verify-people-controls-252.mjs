import {createRequire} from 'node:module';
import {resolve,join} from 'node:path';
import {mkdirSync,writeFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import assert from 'node:assert/strict';
import {createFieldFixture} from './field-fixture.mjs';
import {openStore} from '../server/store.mjs';
import {createApp} from '../server/app.mjs';

const [playwright,output,mode]=process.argv.slice(2);
const questCases=new Map([
 ['quest-page-long',{run:inspectQuestFilterPage,writes:1,empty:true,paged:true,longTitle:true}],
 ['quest-page-retry',{run:inspectQuestFilterPage,writes:1,empty:true,paged:true}],
 ['quest-page',{run:inspectQuestFilterPage,writes:1,empty:true,paged:true}],
 ['quest-magic',{run:inspectQuestNavigation,writes:1,empty:true}],
 ['first-refresh',{run:inspectFirstRefresh,writes:1,empty:true}],
 ['quest-refresh',{run:inspectQuestRefresh,writes:2,empty:true}],
 ['first-recovery',{run:inspectFirstRecovery,writes:1,empty:true}],
 ['first-quest',{run:inspectFirstQuest,writes:2,empty:true}],
 ['links-steps',{run:inspectQuestSteps,writes:0}],
 ['links-route',{run:inspectQuestRoute,writes:0}],
 ['links-reading',{run:inspectQuestReading,writes:0}],
 ['links-save',{run:inspectStepSave,writes:4}],
 ['links-editor',{run:inspectQuestEditor,writes:0}],
 ['links-editor-invalid',{run:inspectQuestEditor,writes:1}],
 ['links-return',{run:inspectQuestReturn,writes:6}],
 ['links-retry',{run:inspectStepRetry,writes:1}],
 ['links-retry-form',{run:inspectStepRetry,writes:1}],
 ['links-retry-read',{run:inspectStepRetry,writes:2}]
]);
const questCase=questCases.get(mode?.replace(/-observe$/,''));
const paired=['card','dialog','save','history','history-touch','history-wait','history-read','links','references','links-read','links-position',...questCases.keys()];
const modes=['observe','late','history-switch',...paired.flatMap(key=>[key,key+'-observe'])];
if(!playwright||!output||(mode&&!modes.includes(mode))){
 throw new Error('Usage: node scripts/verify-people-controls-252.mjs ABSOLUTE_PLAYWRIGHT_PACKAGE_JSON REPORT_DIR ['+modes.join('|')+']');
}
const {chromium}=createRequire(resolve(playwright))('playwright');
const source=createFieldFixture(), exported=source.exportActive(15);
source.close();
const verify=!mode?.endsWith('observe');
const cards=mode?.startsWith('card');
const profiles=[[1512,982,'polar'],[820,1180,'coal'],[1180,820,'atlas'],[390,844,'polar'],[320,568,'coal'],[568,320,'atlas']];
const origin='http://127.0.0.1:4337';
const settle=page=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
const results=[];
async function resize(page,width,height){
 await page.evaluate(()=>{
  window.peopleResize=new Promise(done=>window.addEventListener('resize',()=>done(true),{once:true}));
 });
 await page.setViewportSize({width,height});
 await page.waitForFunction(()=>window.peopleResize);
 await settle(page);
}
async function inspect(page,control,key,phase,profile){
 await settle(page);
 const info=await control.evaluate(el=>{
  const r=el.getBoundingClientRect(),nav=document.querySelector('.bottomnav');
  const limit=nav.getClientRects().length&&!nav.contains(el)?nav.getBoundingClientRect().top:innerHeight;
  const hit=el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
  return {active:document.activeElement===el,visible:hit&&r.top>=-1&&r.bottom<=limit+1,top:r.top,bottom:r.bottom,limit};
 });
 const row={...profile,key,phase,...info};
 results.push(row);
 const historyList=key==='history'&&phase==='first'&&[390,820,1512].includes(profile.width);
 if(historyList||profile.font===24&&(profile.width===320||profile.width===568&&(phase==='before'||key==='wait'||key==='read'))||!info.visible)await page.screenshot({path:join(output,[key,phase,profile.width,profile.font].join('-')+'.png')});
 if(verify)assert.ok(info.active&&info.visible,JSON.stringify(row));
}
async function inspectControls(page,profile){
 const {width,height}=profile;
 const input=page.locator('#campaign-query');
 const items=page.locator('#campaign-people-results [data-campaign-action=person-open]');
 await items.last().waitFor();
 assert.equal(await items.count(),4);
 await input.fill('Лоцман');
 await input.evaluate(el=>el.setSelectionRange(1,4));
 for(const [key,control] of [['create',page.locator('#campaign-people-actions button')],['query',input],
  ['submit',page.locator('#campaign-search-submit')],['first',items.first()],['last',items.last()]]){
  await control.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
  await control.focus();
  await inspect(page,control,key,'before',profile);
  await resize(page,height,width);
  await inspect(page,control,key,'rotate',profile);
  await resize(page,width,height);
  await inspect(page,control,key,'return',profile);
  assert.equal(await input.inputValue(),'Лоцман');
  if(key==='query')assert.deepEqual(await input.evaluate(el=>[el.selectionStart,el.selectionEnd]),[1,4]);
 }
}

async function inspectCards(page,profile){
 const {width,height}=profile;
 const input=page.locator('#campaign-query');
 const items=page.locator('#campaign-people-results [data-campaign-action=person-open]');
 await items.last().waitFor();
 for(const index of [0,3]){
  await input.fill('Лоцман');
  await input.evaluate(el=>el.setSelectionRange(1,4));
  const item=items.nth(index);
  const id=await item.getAttribute('data-target');
  await item.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
  await settle(page);
  if(index)await item.tap();else await item.press('Enter');
  const heading=page.locator('#campaign-section-heading');
  await page.locator('#campaign-section-heading:focus').waitFor();
  await inspect(page,heading,'heading'+index,'open',profile);
  const back=page.locator('[data-campaign-action=people-back]');
  await back.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
  await back.focus();await settle(page);
  await resize(page,height,width);
  await inspect(page,back,'back'+index,'rotate',profile);
  if(index)await back.tap();else await back.press('Enter');
  await page.locator('#campaign-people-results[aria-busy=false]').waitFor({state:'attached'});
  await inspect(page,item,'item'+index,'returned',profile);
  assert.equal(await item.getAttribute('data-target'),id);
  assert.equal(await items.count(),4);
  const draft=await input.evaluate(el=>[el.value,el.selectionStart,el.selectionEnd]);
  results.at(-1).draft=draft;
  if(verify)assert.deepEqual(draft,['Лоцман',1,4]);
  await resize(page,width,height);
  await inspect(page,item,'item'+index,'rotated-back',profile);
 }
}
async function inspectQuestReading(page,profile){
 await page.locator('#campaign-people-results [data-campaign-action=person-open]').first().press('Enter');
 await page.locator('[data-campaign-action=reference][data-link-kind=quest]').press('Enter');
 await page.locator('#campaign-reference-page').press('Enter');
 await page.locator('#personal-quest-results[aria-busy=false]').waitFor();
 const query=page.locator('#personal-quest-search input');
 await query.fill('Ключ под фонтаном');
 await query.press('Enter');
 const card=page.locator('.personal-quest-card');
 for(const [kind,selector] of [['description','.quest-description-full'],['steps','.personal-quest-steps details']]){
  const details=card.locator(selector),summary=details.locator('summary');
  for(const via of ['key','tap']){
   await summary.focus();
   await summary.evaluate(el=>{
    const nav=document.querySelector('.bottomnav');
    const limit=nav.getClientRects().length?nav.getBoundingClientRect().top:innerHeight;
    window.scrollBy({top:el.getBoundingClientRect().bottom-limit+6,behavior:'instant'});
   });
   await settle(page);
   await inspect(page,summary,kind,via+'-before',profile);
   if(via==='tap')await summary.tap();
   else await summary.press('Enter');
   await details.locator(kind==='steps'?'label:first-of-type':'p').waitFor();
   await settle(page);
   const check=async phase=>{
    const row=await details.evaluate(el=>{
     const node=el.querySelector('p, label span').firstChild;
     const range=document.createRange();
     range.selectNodeContents(node);
     const r=range.getClientRects()[0],nav=document.querySelector('.bottomnav');
     const bottom=nav.getClientRects().length?nav.getBoundingClientRect().top:innerHeight;
     const title=el.querySelector('summary');
     const clear=[.05,.5,.95].every(position=>node.parentElement.contains(document.elementFromPoint(r.x+r.width*position,r.y+r.height/2)));
     return {active:document.activeElement===title,visible:title.getBoundingClientRect().top>=-1&&r.bottom<=bottom+1&&clear,end:r.bottom,bottom};
    });
    results.push({...profile,key:kind,phase,...row});
    if(profile.width===320&&via==='key'&&phase==='key-open')await page.screenshot({path:join(output,[kind,phase,profile.font].join('-')+'.png')});
    if(verify)assert.ok(row.active&&row.visible,JSON.stringify(results.at(-1)));
   };
   await check(via+'-open');
   await resize(page,profile.height,profile.width);
   await check(via+'-rotate');
   await resize(page,profile.width,profile.height);
   await check(via+'-return');
   const y=await page.evaluate(()=>scrollY);
   await summary.press('Enter');
   await settle(page);
   assert.equal(await details.evaluate(el=>el.open),false);
   // Collapsing the last step can shorten the page below the old scroll offset.
   const end=await page.evaluate(()=>({y:scrollY,max:document.scrollingElement.scrollHeight-document.scrollingElement.clientHeight}));
   assert.ok(Math.abs(end.y-Math.min(y,end.max))<=1,JSON.stringify({kind,via,y,end,...profile}));
  }
 }
}
async function loseFirstQuestResponse(page){
 const replay={requests:[],saved:false};
 await page.route('**/api/quests',async route=>{
  const request=route.request();
  if(request.method()!=='POST')return route.continue();
  replay.requests.push(request.postDataJSON());
  if(replay.requests.length>1)return route.continue();
  const response=await route.fetch();
  replay.saved=response.ok();
  await response.dispose();
  await route.abort('failed');
 });
 return replay;
}
async function inspectFirstRecovery(page,profile){
 const {width,height}=profile;
 const first=page.locator('#create-personal-quest-empty');
 const top=page.locator('#create-personal-quest');
 const region=page.locator('#personal-quest-results');
 const filter=page.locator('#personal-quest-search select');
 const search=page.locator('#personal-quest-search button');
 await first.waitFor();
 await filter.selectOption('completed');
 await search.press('Enter');
 await first.press('Enter');
 await page.locator('#quest-title').fill('Отвести гонца');
 await page.locator('#add-quest-step').press('Enter');
 await page.locator('#quest-step-0').fill('Перейти мост');
 await page.locator('#quest-done-0').check();
 const replay=await loseFirstQuestResponse(page);
 const {requests}=replay;
 await page.locator('#quest-form button[type=submit]').press('Enter');
 await page.locator('#sync-status[data-status=pending]').waitFor();
 assert.equal(replay.saved,true);
 assert.equal(requests.length,1);
 await resize(page,height,width);
 const menu=page.locator('#session-menu-trigger');
 await menu.press('Enter');
 const retry=page.locator('#sync-retry');
 await retry.waitFor();
 await retry.press('Enter');
 await region.getByText('Задания не найдены').waitFor();
 await inspect(page,menu,'first-replay','filtered',profile);
 assert.equal(await first.count(),0);
 assert.equal(await filter.inputValue(),'completed');
 assert.equal(requests.length,2);
 assert.deepEqual(requests[0],requests[1]);
 assert.equal(requests[0].operation,'create');
 await filter.selectOption('active');
 await search.press('Enter');
 const card=page.locator('.personal-quest-card');
 const edit=card.locator('[data-personal-edit]');
 await card.getByRole('heading',{name:'Отвести гонца'}).waitFor();
 await inspect(page,search,'first-replay','found',profile);
 assert.equal(await edit.getAttribute('data-personal-edit'),requests[0].questId);
 const check=card.locator('[data-personal-step]');
 assert.equal(await check.getAttribute('data-personal-step'),requests[0].quest.steps[0].id);
 assert.equal(await check.isChecked(),true);
 await edit.press('Enter');
 await resize(page,width,height);
 assert.equal(await page.locator('#quest-step-0').inputValue(),'Перейти мост');
 await page.keyboard.press('Escape');
 await page.locator('#quest-form').waitFor({state:'hidden'});
 await inspect(page,edit,'first-replay','closed',profile);
 await page.reload();
 await card.getByRole('heading',{name:'Отвести гонца'}).waitFor();
 assert.equal(await card.count(),1);
 assert.equal(await edit.getAttribute('data-personal-edit'),requests[0].questId);
 await top.press('Enter');
 assert.equal(await page.locator('#quest-title').inputValue(),'');
 assert.equal(await page.locator('.quest-step-editor').count(),0);
 await page.keyboard.press('Escape');
 await page.locator('#quest-form').waitFor({state:'hidden'});
 await inspect(page,top,'first-replay','blank',profile);
 assert.equal(requests.length,2);
}
async function inspectQuestRefresh(page,profile){
 const first=page.locator('#create-personal-quest-empty');
 const title=page.locator('#quest-title');
 const save=page.locator('#quest-form button[type=submit]');
 await first.press('Enter');
 await title.fill('Путь на север');
 await page.locator('#add-quest-step').press('Enter');
 await page.locator('#quest-step-0').fill('Найти перевал');
 await save.press('Enter');
 const card=page.locator('.personal-quest-card');
 const edit=card.locator('[data-personal-edit]');
 await edit.press('Enter');
 await title.fill('Путь на юг');
 const calls=[];
 let release;
 const gate=new Promise(resolve=>{release=resolve;});
 const received=page.waitForRequest(r=>r.method()==='GET'&&new URL(r.url()).pathname==='/api/quests');
 await page.route('**/api/quests',async route=>{
  const method=route.request().method();
  calls.push(method);
  if(method==='GET')await gate;
  await route.continue();
 });
 try{
  await save.press('Enter');
  await received;
  await page.locator('#sync-status[data-status=ready]').waitFor();
  await edit.press('Enter');
  await settle(page);
  const stale=await title.isVisible();
  const row={...profile,key:'refresh',phase:'waiting',visible:!stale,active:!stale,value:stale?await title.inputValue():null};
  results.push(row);
  if(verify)assert.equal(stale,false,JSON.stringify(row));
  if(stale)await page.keyboard.press('Escape');
  if(verify){
   const query=page.locator('#personal-quest-search input');
   await query.fill('юг');
   await query.press('Enter');
   assert.equal(await card.count(),0);
   await query.fill('Путь');
   await query.press('Enter');
   await edit.press('Enter');
   assert.equal(await title.isVisible(),false);
   const step=card.locator('[data-personal-step]');
   assert.equal(await edit.getAttribute('aria-disabled'),'true');
   await step.press('Space');
   assert.equal(await step.isChecked(),false);
  }
 }finally{release();}
 await card.getByRole('heading',{name:'Путь на юг'}).waitFor();
 assert.equal(await edit.getAttribute('aria-disabled'),null);
 await edit.press('Enter');
 assert.equal(await title.inputValue(),'Путь на юг');
 assert.deepEqual(calls,['POST','GET']);
}
async function inspectFirstRefresh(page,profile){
 const first=page.locator('#create-personal-quest-empty');
 const top=page.locator('#create-personal-quest');
 const title=page.locator('#quest-title');
 const card=page.locator('.personal-quest-card');
 const retry=page.locator('#quests-retry');
 await first.press('Enter');
 await title.fill('Найти лагерь');
 const calls=[];
 let release,reads=0;
 const gate=new Promise(resolve=>{release=resolve;});
 const received=page.waitForRequest(r=>r.method()==='GET'&&new URL(r.url()).pathname==='/api/quests');
 await page.route('**/api/quests',async route=>{
  const method=route.request().method();
  calls.push(method);
  if(method==='GET'&&++reads===1){
   await gate;
   return route.abort('failed');
  }
  await route.continue();
 });
 try{
  await page.locator('#quest-form button[type=submit]').press('Enter');
  await received;
  await page.locator('#sync-status[data-status=ready]').waitFor();
  await first.press('Enter');
  await settle(page);
  assert.equal(await title.isVisible(),false);
  assert.equal(await first.getAttribute('aria-disabled'),'true');
 }finally{release();}
 await retry.waitFor();
 await inspect(page,retry,'first-refresh','failed',profile);
 await resize(page,profile.height,profile.width);
 await inspect(page,retry,'first-refresh','turned',profile);
 await retry.press('Enter');
 await card.getByRole('heading',{name:'Найти лагерь'}).waitFor();
 await inspect(page,top,'first-refresh','recovered',profile);
 assert.equal(await first.count(),0);
 assert.equal(await card.count(),1);
 assert.deepEqual(calls,['POST','GET','GET']);
}
async function inspectQuestHeading(page,heading,phase,profile){
 if(!questCase.longTitle)return inspect(page,heading,'filter-page',phase,profile);
 await settle(page);
 const info=await heading.evaluate(el=>{
  const range=document.createRange();
  range.setStart(el.firstChild,0);
  range.setEnd(el.firstChild,6);
  const r=range.getBoundingClientRect();
  const nav=document.querySelector('.bottomnav');
  const limit=nav.getClientRects().length?nav.getBoundingClientRect().top:innerHeight;
  const hit=el.contains(document.elementFromPoint(r.left+2,r.top+r.height/2));
  return {active:document.activeElement===el,visible:hit&&r.top>=-1&&r.bottom<=limit+1,top:r.top,bottom:r.bottom,limit};
 });
 const row={...profile,key:'long-title',phase,...info};
 results.push(row);
 if(!info.visible||profile.width===320)await page.screenshot({path:join(output,['long',phase,profile.width,profile.font].join('-')+'.png')});
 if(verify)assert.ok(info.active&&info.visible,JSON.stringify(row));
}
async function inspectQuestFilterPage(page,profile){
 const retryRead=mode.startsWith('quest-page-retry');
 const region=page.locator('#personal-quest-results');
 const cards=region.locator('.personal-quest-card');
 const query=page.locator('#personal-quest-search input');
 await region.locator('#quests-next:enabled').waitFor();
 await query.fill('Фонарь');
 await query.press('Enter');
 await region.locator('#quests-next').press('Enter');
 await inspect(page,region.locator('#quests-prev'),'filter-page','next',profile);
 assert.equal(await cards.count(),1);
 const edit=cards.locator('[data-personal-edit]');
 const id=await edit.getAttribute('data-personal-edit');
 const calls=[];
 let fail=retryRead;
 await page.route('**/api/quests',async route=>{
  calls.push(route.request().method());
  if(fail&&route.request().method()==='GET'){
   fail=false;
   return route.abort('failed');
  }
  await route.continue();
 });
 await edit.press('Enter');
 await page.locator('#quest-title').fill('Вернуть ключ');
 await page.locator('#quest-form button[type=submit]').press('Enter');
 if(retryRead){
  const retry=region.locator('#quests-retry');
  await retry.waitFor();
  await inspect(page,retry,'filter-page','retry',profile);
  await retry.press('Enter');
 }
 await region.getByText('1–12 из 12',{exact:true}).waitFor();
 const heading=region.locator('h3').first();
 await inspectQuestHeading(page,heading,'saved',profile);
 const statusVisible=()=>cards.first().locator('.tag').evaluate(el=>{
  const r=el.getBoundingClientRect();
  return r.top>=-1&&el.contains(document.elementFromPoint(r.left+8,r.top+r.height/2));
 });
 if(verify)assert.ok(await statusVisible(),JSON.stringify(profile));
 if(!retryRead&&[568,320].includes(profile.width))await page.screenshot({path:join(output,['filter-page',profile.width,profile.font].join('-')+'.png')});
 await resize(page,profile.height,profile.width);
 await inspectQuestHeading(page,heading,'turned',profile);
 if(verify)assert.ok(await statusVisible(),JSON.stringify(profile));
 await page.keyboard.press('Tab');
 await inspect(page,edit.first(),'filter-page','tab',profile);
 assert.equal(await query.inputValue(),'Фонарь');
 await query.fill('Вернуть ключ');
 await query.press('Enter');
 assert.equal(await cards.count(),1);
 assert.equal(await edit.getAttribute('data-personal-edit'),id);
 assert.deepEqual(calls,retryRead?['POST','GET','GET']:['POST','GET']);
}
async function inspectQuestNavigation(page,profile){
 const nav=page.locator('.sidebar nav:visible,.bottomnav:visible');
 const magic=nav.locator('[data-page=spells]');
 const quests=nav.locator('[data-page=quests]');
 const title=page.locator('#quest-title');
 const card=page.locator('.personal-quest-card');
 await page.locator('#create-personal-quest-empty').press('Enter');
 await title.fill('Вернуть гримуар');
 let release;
 const gate=new Promise(resolve=>{release=resolve;});
 const api=r=>r.method()==='GET'&&new URL(r.url()).pathname==='/api/quests';
 const received=page.waitForRequest(api);
 const complete=page.waitForResponse(r=>api(r.request()));
 let posts=0;
 await page.route('**/api/quests',async route=>{
  if(api(route.request()))await gate;
  if(route.request().method()==='POST')posts++;
  await route.continue();
 });
 try{
  await page.locator('#quest-form button[type=submit]').press('Enter');
  await received;
  await magic.locator('[data-ui-icon=magic] svg').tap();
  await nav.locator('[data-page=spells][aria-current=page]').waitFor();
  await magic.focus();
 }finally{release();}
 const response=await complete;
 assert.equal(response.status(),200);
 assert.equal(await response.finished(),null);
 await settle(page);
 await inspect(page,magic,'quest-magic','late',profile);
 assert.equal(await magic.getAttribute('aria-current'),'page');
 await quests.press('Enter');
 await card.getByRole('heading',{name:'Вернуть гримуар'}).waitFor();
 assert.equal(await card.count(),1);
 await card.locator('[data-personal-edit]').press('Enter');
 assert.equal(await title.inputValue(),'Вернуть гримуар');
 assert.equal(posts,1);
}
async function inspectFirstQuest(page,profile){
 const {width,height}=profile;
 const first=page.locator('#create-personal-quest-empty');
 const top=page.locator('#create-personal-quest');
 const title=page.locator('#quest-title');
 const save=page.locator('#quest-form button[type=submit]');
 const query=page.locator('#personal-quest-search input');
 const posts=[];
 page.on('request',request=>{
  if(request.method()==='POST'&&new URL(request.url()).pathname==='/api/quests')posts.push(request.postDataJSON());
 });
 await first.press('Enter');
 await title.fill('Вернуть фонарь');
 await resize(page,height,width);
 await page.keyboard.press('Escape');
 await page.locator('#quest-form').waitFor({state:'hidden'});
 await inspect(page,first,'first','cancel',profile);
 assert.equal(posts.length,0);
 await first.press('Enter');
 assert.equal(await title.inputValue(),'Вернуть фонарь');
 await save.press('Enter');
 const card=page.locator('.personal-quest-card');
 await card.getByRole('heading',{name:'Вернуть фонарь'}).waitFor();
 await inspect(page,top,'first','saved',profile);
 assert.equal(await first.count(),0);
 await resize(page,width,height);
 await inspect(page,top,'first','turn',profile);
 await query.fill('Фонарь');
 await query.press('Enter');
 await top.press('Enter');
 await title.fill('Найти ключ');
 let release;
 const gate=new Promise(resolve=>{release=resolve;});
 const refreshed=page.waitForResponse(r=>r.request().method()==='GET'&&new URL(r.url()).pathname==='/api/quests');
 const received=page.waitForRequest(r=>r.method()==='POST'&&new URL(r.url()).pathname==='/api/quests');
 await page.route('**/api/quests',async route=>{
  await gate;
  await route.continue();
 },{times:1});
 try{
  await save.press('Enter');
  await received;
  await query.fill('Черновик поиска');
  await query.evaluate(el=>el.setSelectionRange(2,7,'backward'));
 }finally{release();}
 assert.equal((await refreshed).status(),200);
 await page.locator('#sync-status[data-status=ready]').waitFor();
 await page.locator('#personal-quest-results[aria-busy=false]').waitFor();
 await inspect(page,query,'first','pending',profile);
 if(verify)assert.deepEqual(await query.evaluate(el=>[el.value,el.selectionStart,el.selectionEnd,el.selectionDirection]),['Черновик поиска',2,7,'backward']);
 assert.equal(await card.count(),1);
 assert.equal(await card.locator('h3').textContent(),'Вернуть фонарь');
 assert.equal(posts.length,2);
 assert.ok(posts.every(post=>post.operation==='create'&&post.questId));
 assert.notEqual(posts[0].questId,posts[1].questId);
 await query.fill('Найти ключ');
 await query.press('Enter');
 await card.getByRole('heading',{name:'Найти ключ'}).waitFor();
 assert.equal(await card.count(),1);
}
async function inspectQuestField(page,control,phase,profile){
 await settle(page);
 const info=await control.evaluate(el=>{
  const r=el.getBoundingClientRect();
  const hit=y=>el.contains(document.elementFromPoint(r.x+r.width/2,y));
  const legend=el.closest('fieldset')?.querySelector('legend');
  const box=legend?.getBoundingClientRect();
  const context=!legend||legend.contains(document.elementFromPoint(box.x+box.width/2,box.top+2));
  return {active:document.activeElement===el,visible:hit(r.top+1)&&hit(r.bottom-1)&&context,top:r.top,bottom:r.bottom,context};
 });
 const row={...profile,key:'editor',phase,...info};
 results.push(row);
 if(!info.visible||profile.width===320&&profile.font===24)await page.screenshot({path:join(output,['editor',phase,profile.width,profile.font].join('-')+'.png')});
 if(verify)assert.ok(info.active&&info.visible,JSON.stringify(row));
}
async function inspectQuestValidation(page,profile){
 const {width,height}=profile;
 const save=page.locator('#quest-form button[type=submit]');
 const step=page.locator('#quest-step-12');
 const last=page.locator('#quest-step-24');
 const writes=[];
 page.on('request',req=>{
  if(req.method()==='POST'&&new URL(req.url()).pathname==='/api/quests')writes.push(req.postDataJSON());
 });
 await step.fill('');
 await last.fill('Поднять мост');
 await save.click();
 await inspectQuestField(page,step,'required',profile);
 assert.equal(await step.evaluate(el=>el.validity.valueMissing),true);
 await step.fill('   ');
 await save.click();
 await inspectQuestField(page,step,'spaces',profile);
 assert.equal(await step.evaluate(el=>el.validationMessage),'Введи название этапа');
 await resize(page,height,width);
 await inspectQuestField(page,step,'invalid-turn',profile);
 assert.equal(writes.length,0);
 assert.equal(await last.inputValue(),'Поднять мост');
 await step.fill('  Сверить печать  ');
 assert.equal(await step.evaluate(el=>el.validity.valid),true);
 await save.press('Enter');
 const card=page.locator('.personal-quest-card');
 await card.getByText('Сверить печать',{exact:true}).waitFor();
 await inspect(page,card.locator('[data-personal-edit]'),'editor','corrected',profile);
 assert.equal(writes.length,1);
 assert.equal(writes[0].quest.steps[12].title,'Сверить печать');
 assert.equal(writes[0].quest.steps[24].title,'Поднять мост');
}
async function inspectQuestEditor(page,profile){
 const {width,height}=profile;
 await page.locator('#campaign-people-results [data-campaign-action=person-open]').first().press('Enter');
 await page.locator('[data-campaign-action=reference][data-link-kind=quest]').press('Enter');
 await page.locator('#campaign-reference-page').press('Enter');
 await page.locator('#personal-quest-results[aria-busy=false]').waitFor();
 const query=page.locator('#personal-quest-search input');
 await query.fill('Найти ключ');
 await query.press('Enter');
 const card=page.locator('.personal-quest-card');
 const more=card.locator('.personal-quest-steps summary');
 await more.press('Enter');
 const edit=card.locator('[data-personal-edit]');
 await edit.press('Enter');
 if(mode.startsWith('links-editor-invalid'))return inspectQuestValidation(page,profile);
 const field=page.locator('#quest-step-12');
 await field.fill('Найти тайный ход');
 await resize(page,height,width);
 await inspectQuestField(page,field,'turn',profile);
 await page.keyboard.press('Escape');
 await page.locator('#quest-form').waitFor({state:'hidden'});
 await inspect(page,edit,'editor','cancel',profile);
 assert.equal(await more.evaluate(el=>el.parentElement.open),true);
 await edit.press('Enter');
 assert.equal(await field.inputValue(),'Найти тайный ход');
 const next=await page.locator('#quest-step-13').inputValue();
 await page.locator('[data-remove-step="12"]').press('Enter');
 assert.equal(await field.inputValue(),next);
 await inspectQuestField(page,field,'remove',profile);
 await resize(page,width,height);
 await inspectQuestField(page,field,'return',profile);
 await page.locator('[data-remove-step="23"]').press('Enter');
 await inspectQuestField(page,page.locator('#quest-step-22'),'last',profile);
 await page.keyboard.press('Escape');
 await page.locator('#quest-form').waitFor({state:'hidden'});
 await inspect(page,edit,'editor','closed',profile);
 assert.equal(await card.locator('[data-personal-step]').count(),25);
 await edit.press('Enter');
 assert.equal(await page.locator('.quest-step-editor').count(),23);
 assert.equal(await field.inputValue(),next);
 if(width===320){
  for(let i=22;i>=0;i--)await page.locator('[data-remove-step="'+i+'"]').press('Enter');
  const add=page.locator('#add-quest-step');
  await inspectQuestField(page,add,'empty',profile);
  await add.press('Enter');
  await inspectQuestField(page,page.locator('#quest-step-0'),'new',profile);
  assert.equal(await page.locator('#quest-step-0').inputValue(),'');
 }
}
async function inspectQuestReturn(page,profile){
 const {width,height}=profile;
 await page.locator('#campaign-people-results [data-campaign-action=person-open]').first().press('Enter');
 await page.locator('[data-campaign-action=reference][data-link-kind=quest]').press('Enter');
 await page.locator('#campaign-reference-page').press('Enter');
 const region=page.locator('#personal-quest-results');
 await page.locator('#personal-quest-results[aria-busy=false]').waitFor();
 const query=page.locator('#personal-quest-search input');
 await query.fill('Найти ключ');
 await query.press('Enter');
 const card=page.locator('.personal-quest-card');
 const more=card.locator('.personal-quest-steps summary');
 const summary=card.locator('.quest-description-full summary');
 const edit=card.locator('[data-personal-edit]');
 await summary.press('Enter');
 await more.press('Enter');
 const field=page.locator('#quest-step-12');
 const save=page.locator('#quest-form button[type=submit]');
 await edit.press('Enter');
 await field.fill('Открыть сундук');
 await resize(page,height,width);
 await save.press('Enter');
 await card.getByText('Открыть сундук',{exact:false}).first().waitFor({state:'attached'});
 await inspect(page,edit,'quest-save','updated',profile);
 if(verify)assert.equal(await card.locator('details[open]').count(),2);
 assert.equal(await query.inputValue(),'Найти ключ');
 await resize(page,width,height);
 await inspect(page,edit,'quest-save','turned',profile);
 async function delayedSave(title,interact){
  await edit.press('Enter');
  await page.locator('#quest-title').fill(title);
  let release;
  const gate=new Promise(resolve=>{release=resolve;});
  const posted=page.waitForRequest(r=>r.method()==='POST'&&new URL(r.url()).pathname==='/api/quests');
  await page.route('**/api/quests',async route=>{
   if(route.request().method()==='POST')await gate;
   await route.continue();
  },{times:1});
  try{
   await save.press('Enter');
   await posted;
   await interact();
  }finally{release();}
  await card.getByRole('heading',{name:title}).waitFor();
 }
 await delayedSave('Найти ключ у стены',()=>summary.press('Enter'));
 await inspect(page,summary,'quest-save','description',profile);
 assert.equal(await summary.evaluate(el=>el.parentElement.open),false);
 await delayedSave('Найти ключ в саду',()=>more.press('Enter'));
 await inspect(page,more,'quest-save','steps',profile);
 assert.equal(await more.evaluate(el=>el.parentElement.open),false);
 await more.press('Enter');
 const check=card.locator('[data-personal-step]').nth(12);
 await delayedSave('Найти ключ в замке',()=>check.focus());
 await inspect(page,check,'quest-save','checkbox',profile);
 await delayedSave('Найти ключ в башне',async()=>{
  await query.fill('Ещё не отправлено');
  await query.evaluate(el=>el.setSelectionRange(2,7,'backward'));
 });
 await inspect(page,query,'quest-save','search',profile);
 assert.deepEqual(await query.evaluate(el=>[el.value,el.selectionStart,el.selectionEnd,el.selectionDirection]),['Ещё не отправлено',2,7,'backward']);
 assert.equal(await summary.evaluate(el=>el.parentElement.open),false);
 assert.equal(await more.evaluate(el=>el.parentElement.open),true);
 await query.fill('Открыть сундук');
 await query.press('Enter');
 await edit.press('Enter');
 await page.locator('[data-remove-step="12"]').press('Enter');
 await save.press('Enter');
 await region.getByText('Задания не найдены').waitFor();
 await inspect(page,region,'quest-save','filtered',profile);
 assert.equal(await query.inputValue(),'Открыть сундук');
 await query.fill('Найти ключ');
 await query.press('Enter');
 assert.equal(await card.locator('[data-personal-step]').count(),24);
}
async function inspectListRetry(page,profile){
 const card=page.locator('.personal-quest-card');
 const edit=card.locator('[data-personal-edit]');
 await edit.press('Enter');
 await page.locator('#quest-title').fill('Найти ключ во дворе');
 const calls=[];
 let reads=0;
 await page.route('**/api/quests',async route=>{
  const method=route.request().method();
  calls.push(method);
  if(method==='GET'&&++reads<=2)return route.abort('failed');
  await route.continue();
 });
 await page.locator('#quest-form button[type=submit]').press('Enter');
 const retry=page.locator('#quests-retry');
 await retry.waitFor();
 await page.locator('#sync-status[data-status=ready]').waitFor();
 await inspect(page,retry,'read-retry','failed',profile);
 await resize(page,profile.height,profile.width);
 await inspect(page,retry,'read-retry','turned',profile);
 const second=page.waitForEvent('requestfailed',{predicate:r=>new URL(r.url()).pathname==='/api/quests'});
 await retry.press('Enter');
 await second;
 await page.locator('#personal-quest-results[aria-busy=false]').waitFor();
 await inspect(page,retry,'read-retry','again',profile);
 await retry.press('Enter');
 await card.getByRole('heading',{name:'Найти ключ во дворе'}).waitFor();
 await inspect(page,edit,'read-retry','recovered',profile);
 if(verify)assert.equal(await card.locator('.personal-quest-steps details').evaluate(el=>el.open),true);
 assert.equal(await page.locator('#personal-quest-search input').inputValue(),'Ключ под фонтаном');
 assert.deepEqual(calls,['POST','GET','GET','GET']);
 // A delayed retry must not take focus back from a new search.
 await edit.press('Enter');
 await page.locator('#quest-title').fill('Найти ключ на мосту');
 reads=0;
 await page.locator('#quest-form button[type=submit]').press('Enter');
 await retry.waitFor();
 let release;
 const gate=new Promise(resolve=>{release=resolve;});
 const received=page.waitForRequest(r=>r.method()==='GET'&&new URL(r.url()).pathname==='/api/quests');
 await page.route('**/api/quests',async route=>{
  calls.push(route.request().method());
  await gate;
  await route.continue();
 },{times:1});
 const query=page.locator('#personal-quest-search input');
 try{
  await retry.press('Enter');
  await received;
  await query.fill('новый запрос');
 }finally{release();}
 await card.getByRole('heading',{name:'Найти ключ на мосту'}).waitFor();
 await inspect(page,query,'read-retry','search',profile);
 assert.equal(await query.inputValue(),'новый запрос');
 assert.deepEqual(calls.slice(4),['POST','GET','GET']);
}
async function inspectStepRetry(page,profile){
 await page.locator('#campaign-people-results [data-campaign-action=person-open]').first().press('Enter');
 await page.locator('[data-campaign-action=reference][data-link-kind=quest]').press('Enter');
 await page.locator('#campaign-reference-page').press('Enter');
 await page.locator('#personal-quest-results[aria-busy=false]').waitFor();
 const query=page.locator('#personal-quest-search input');
 await query.fill('Ключ под фонтаном');
 await query.press('Enter');
 const card=page.locator('.personal-quest-card');
 const more=card.locator('.personal-quest-steps summary');
 await more.press('Enter');
 if(mode.startsWith('links-retry-read'))return inspectListRetry(page,profile);
 const step=card.locator('[data-personal-step]').nth(12);
 const id=await step.getAttribute('data-personal-step');
 const original=await step.elementHandle();
 const replay=await loseFirstQuestResponse(page);
 const {requests}=replay;
 const form=mode.startsWith('links-retry-form');
 if(form){
  await card.locator('[data-personal-edit]').press('Enter');
  await page.locator('#quest-step-12').fill('Ключ под фонтаном у башни');
  await page.locator('#quest-done-12').check();
  await page.locator('[data-remove-step="24"]').press('Enter');
  await page.locator('#quest-form button[type=submit]').press('Enter');
 }else await step.press('Space');
 await page.locator('#sync-status[data-status=pending]').waitFor();
 assert.equal(replay.saved,true);
 assert.equal(await step.isChecked(),false);
 await page.locator('#session-menu-trigger').press('Enter');
 const retry=page.locator('#sync-retry');
 await retry.waitFor();
 await retry.press('Enter');
 await page.locator('#sync-status[data-status=ready]').waitFor();
 await page.waitForFunction(id=>Array.from(document.querySelectorAll('[data-personal-step]')).some(el=>el.dataset.personalStep===id&&el.checked),id);
 assert.equal(requests.length,2);
 assert.deepEqual(requests[0],requests[1]);
 if(form){
  const confirmed=card.getByText('Ключ под фонтаном у башни',{exact:true});
  await confirmed.waitFor({state:'attached'});
  assert.equal(await card.locator('[data-quest-count]').textContent(),'13/24 этапов');
  assert.equal(await query.inputValue(),'Ключ под фонтаном');
  assert.equal(await more.evaluate(el=>el.parentElement.open),true);
  assert.equal(await step.getAttribute('data-personal-step'),id);
  assert.equal(await step.isChecked(),true);
  await inspect(page,page.locator('#session-menu-trigger'),'form-retry','retried',profile);
  await page.reload();
  await page.locator('#sync-status[data-status=ready]').waitFor();
  await page.locator('#personal-quest-results[aria-busy=false]').waitFor();
  await query.fill('Ключ под фонтаном');
  await query.press('Enter');
  await confirmed.waitFor({state:'attached'});
  await card.locator('[data-personal-edit]').press('Enter');
  assert.equal(await page.locator('#quest-step-12').inputValue(),'Ключ под фонтаном у башни');
  assert.equal(await page.locator('#quest-done-12').isChecked(),true);
  assert.equal(await page.locator('.quest-step-editor').count(),24);
  assert.equal(requests.length,2);
  await page.keyboard.press('Escape');
  await inspect(page,card.locator('[data-personal-edit]'),'form-retry','reopened',profile);
  return;
 }
 assert.equal(await card.locator('[data-quest-count]').textContent(),'13/25 этапов');
 assert.equal(await query.inputValue(),'Ключ под фонтаном');
 const row={...profile,key:'retry',phase:'replayed',visible:await step.isVisible(),active:await more.evaluate(el=>el.parentElement.open)};
 results.push(row);
 if(verify){
  assert.ok(row.active&&row.visible,JSON.stringify(row));
  assert.equal(await original.evaluate(el=>el.isConnected&&el.checked),true);
  assert.equal(await step.isEnabled(),true);
  assert.equal(await step.getAttribute('aria-disabled'),null);
 }
}
async function inspectStepSave(page,profile){
 const {width,height}=profile;
 await page.locator('#campaign-people-results [data-campaign-action=person-open]').first().press('Enter');
 await page.locator('[data-campaign-action=reference][data-link-kind=quest]').press('Enter');
 await page.locator('#campaign-reference-page').press('Enter');
 await page.locator('#personal-quest-results[aria-busy=false]').waitFor();
 const query=page.locator('#personal-quest-search input');
 await query.fill('Ключ под фонтаном');
 await query.press('Enter');
 const card=page.locator('.personal-quest-card');
 const more=card.locator('.personal-quest-steps summary');
 await more.press('Enter');
 const step=card.locator('[data-personal-step]').nth(12);
 const id=await step.getAttribute('data-personal-step');
 const original=await step.elementHandle();
 const match=r=>r.method()==='POST'&&new URL(r.url()).pathname==='/api/quests';
 let posts=0;
 page.on('request',req=>{if(match(req))posts++;});
 async function toggle(done,touch,whilePending){
  assert.equal(await step.isChecked(),!done);
  await step.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
  await step.focus();
  const before=posts;
  let release;
  const gate=new Promise(resolve=>{release=resolve;});
  await page.route('**/api/quests',async route=>{
   if(match(route.request()))await gate;
   await route.continue();
  },{times:1});
  const received=page.waitForRequest(match);
  try{
   if(touch)await step.tap();
   else await step.press('Space');
   await received;
   await settle(page);
   assert.equal(await step.isChecked(),!done);
   assert.equal(await step.getAttribute('aria-disabled'),'true');
   await whilePending();
  }finally{release();}
  const response=await (await received).response();
  assert.equal(response?.status(),200);
  await page.locator('#sync-status[data-status=ready]').waitFor();
  await page.waitForFunction(({id,done})=>Array.from(document.querySelectorAll('[data-personal-step]')).some(el=>el.dataset.personalStep===id&&el.checked===done),{id,done});
  await settle(page);
  assert.equal(posts,before+1);
  assert.equal(await original.evaluate(el=>el.isConnected),true);
  assert.equal(await step.getAttribute('data-personal-step'),id);
  assert.equal(await step.getAttribute('aria-disabled'),null);
  assert.equal(await step.isChecked(),done);
  assert.equal(await card.locator('[data-quest-count]').textContent(),(done?13:12)+'/25 этапов');
 }
 for(const via of ['keyboard','touch']){
  const first=via==='keyboard';
  await toggle(first,!first,async()=>{
   await resize(page,first?height:width,first?width:height);
   await inspect(page,step,via,'waiting',profile);
   await page.keyboard.press('Space');
  });
  assert.equal(await query.inputValue(),'Ключ под фонтаном');
  await inspect(page,step,via,'saved',profile);
 }
 await toggle(true,false,async()=>{
  await query.fill('  Новый поиск  ');
  await query.evaluate(el=>el.setSelectionRange(2,7,'backward'));
  await query.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
  await settle(page);
 });
 await inspect(page,query,'query','late-save',profile);
 assert.equal(await query.inputValue(),'  Новый поиск  ');
 assert.deepEqual(await query.evaluate(el=>[el.selectionStart,el.selectionEnd,el.selectionDirection]),[2,7,'backward']);
 assert.equal(await step.isVisible(),true);
 await toggle(false,false,async()=>{
  await more.press('Enter');
  assert.equal(await step.isVisible(),false);
 });
 assert.equal(await step.isVisible(),false);
 await inspect(page,more,'manual','closed',profile);
}
async function inspectQuestRoute(page,profile){
 const {width,height}=profile;
 await page.locator('#campaign-people-results [data-campaign-action=person-open]').first().press('Enter');
 const link=page.locator('[data-campaign-action=reference][data-link-kind=quest]');
 await link.press('Enter');
 await page.locator('#campaign-reference-page').press('Enter');
 await page.locator('#personal-quest-results[aria-busy=false]').waitFor();
 assert.equal(new URL(page.url()).hash,'#quests');
 const query=page.locator('#personal-quest-search input');
 const title=page.locator('#main h1:visible');
 assert.equal((await title.innerText()).trim(),'Задания');
 await inspect(page,title,'quest-route','entered',profile);
 assert.ok(await page.locator('#quests-next').isEnabled());
 await page.locator('#quests-next').press('Enter');
 assert.ok(await page.locator('#quests-prev').isEnabled());
 await page.locator('#personal-quest-search select').selectOption('active');
 await query.fill('Ключ под фонтаном');
 await query.press('Enter');
 const card=page.locator('.personal-quest-card');
 assert.equal(await card.count(),1);
 assert.equal(await card.locator('h3').textContent(),'Найти ключ');
 const step=card.locator('[data-personal-step]').nth(12);
 await card.locator('.personal-quest-steps summary').press('Enter');
 await step.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
 await step.focus();
 assert.equal(await step.isChecked(),false);
 await inspect(page,step,'quest-route','step',profile);
 await resize(page,height,width);
 await inspect(page,step,'quest-route','rotated',profile);
 await resize(page,width,height);
 await inspect(page,step,'quest-route','returned',profile);
 assert.equal(await query.inputValue(),'Ключ под фонтаном');
 for(const [name,field] of [['query',query],['status',page.locator('#personal-quest-search select')],['search',page.locator('#personal-quest-search button')],['toggle',card.locator('.personal-quest-steps summary')],['edit',card.locator('[data-personal-edit]')]]){
  await field.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
  await field.focus();
  await resize(page,height,width);
  await inspect(page,field,name,'rotate',profile);
  await resize(page,width,height);
  await inspect(page,field,name,'return',profile);
 }
 assert.equal(await query.inputValue(),'Ключ под фонтаном');
 assert.equal(await step.isChecked(),false);
 const campaign=page.locator('[data-page=campaign]:visible').first();
 await campaign.tap();
 await page.locator('.campaign-sections [data-target=people]').tap();
 await page.locator('#campaign-people-results [data-campaign-action=person-open]').first().tap();
 await link.tap();
 await page.locator('#campaign-reference-page').tap();
 await page.locator('#personal-quest-results[aria-busy=false]').waitFor();
 await inspect(page,title,'quest-route','touch',profile);
 assert.equal(await query.inputValue(),'Ключ под фонтаном');
 assert.equal(await page.locator('#personal-quest-search select').inputValue(),'active');
 assert.equal(await card.count(),1);
 assert.equal(await card.locator('h3').textContent(),'Найти ключ');
 await campaign.tap();
 await page.locator('.campaign-sections [data-target=people]').tap();
 await page.locator('#campaign-people-results [data-campaign-action=person-open]').first().tap();
 await page.locator('[data-campaign-action=reference][data-link-kind=place]').tap();
 await page.locator('#campaign-reference-page').tap();
 await page.locator('#map-results[aria-busy=false]').waitFor();
 assert.equal(new URL(page.url()).hash,'#map');
 assert.equal((await title.innerText()).trim(),'Карта');
 await inspect(page,title,'place-route','touch',profile);
}
async function inspectQuestSteps(page,profile){
 const {width,height}=profile;
 await page.locator('#campaign-people-results [data-campaign-action=person-open]').first().press('Enter');
 const link=page.locator('[data-campaign-action=reference][data-link-kind=quest]');
 for(const via of ['content','button']){
  await link.press('Enter');
  const content=page.locator('#dialog-content');
  const back=page.locator('#campaign-reference-back');
  const step=content.locator('li').nth(12);
  await step.waitFor();
  assert.equal(await content.locator('li').count(),25);
  assert.match(await step.innerText(),/^13\. Ключ под фонтаном · открыт$/);
  const control=via==='button'?back:content;
  await control.focus();
  await step.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
  await settle(page);
  const visible=()=>step.evaluate(el=>{
   const r=el.getBoundingClientRect(),c=el.closest('#dialog-content').getBoundingClientRect();
   return r.top>=c.top-1&&r.bottom<=c.top+el.closest('#dialog-content').clientHeight+1&&el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
  });
  assert.equal(await visible(),true);
  // Probe the exact top boundary independently of fractional scroll rounding.
  assert.ok(await step.evaluate(el=>{
   const y=el.getBoundingClientRect().top;
   const anchor=referenceReadingAnchor(el.closest('#dialog-content'),y-20,y+20);
   return anchor?.node===el&&anchor.fraction===0;
  }));
  assert.ok(await back.evaluate(el=>el.getBoundingClientRect().top>=el.closest('#dialog-content').getBoundingClientRect().bottom));
  for(const [w,h,phase] of [[height,width,'rotate'],[width,height,'return']]){
   await resize(page,w,h);
   const row={...profile,key:via,phase,visible:await visible(),active:await control.evaluate(el=>document.activeElement===el)};
   results.push(row);
   if(width===320&&via==='content'&&phase==='rotate')await page.screenshot({path:join(output,'steps-'+profile.font+'.png')});
   if(verify)assert.ok(row.active&&row.visible,JSON.stringify(row));
  }
  await page.keyboard.press('Escape');
  await page.locator('#dialog').waitFor({state:'hidden'});
  await inspect(page,link,'step',via,profile);
 }
}
async function inspectReferencePosition(page,profile){
 const {width,height}=profile;
 await page.locator('#campaign-people-results [data-campaign-action=person-open]').first().press('Enter');
 for(const kind of ['quest','place']){
  const link=page.locator('[data-campaign-action=reference][data-link-kind='+kind+']');
  for(const via of ['content','button']){
   await link.press('Enter');
   const content=page.locator('#dialog-content');
   const back=page.locator('#campaign-reference-back');
   if(via==='button')await back.focus();
   else await content.focus();
   const marker=async center=>content.evaluate((el,center)=>{
    const text=el.querySelector('.session-text').firstChild;
    const range=document.createRange(),i=Math.floor(text.length/2);
    range.setStart(text,i);range.setEnd(text,i+1);
    const c=el.getBoundingClientRect();
    if(center)el.scrollTop+=range.getBoundingClientRect().top-c.top-el.clientHeight/2;
    const r=range.getBoundingClientRect();
    return {visible:r.top>=c.top&&r.bottom<=c.top+el.clientHeight,
     hidden:el.querySelector('#campaign-reference-back').getBoundingClientRect().top>=c.top+el.clientHeight};
   },center);
   const start=await marker(true);
   assert.ok(start.visible);
   await settle(page);
   await resize(page,height,width);
   const control=via==='button'?back:content;
   const active=await control.evaluate(el=>document.activeElement===el);
   const {visible}=await marker(false);
   if(via==='content'||start.hidden){
    const row={...profile,key:kind,phase:via,visible,active};
    results.push(row);
    if(width===320&&kind==='quest')await page.screenshot({path:join(output,[kind,via,width,profile.font].join('-')+'.png')});
    if(verify)assert.ok(active&&visible,JSON.stringify(row));
   }
   await page.keyboard.press('Escape');
   await page.locator('#dialog').waitFor({state:'hidden'});
   await resize(page,width,height);
  }
 }
}
async function inspectReferenceReading(page,profile){
 const {width,height}=profile;
 await page.locator('#campaign-people-results [data-campaign-action=person-open]').first().press('Enter');
 for(const kind of ['quest','place']){
  const link=page.locator('[data-campaign-action=reference][data-link-kind='+kind+']');
  await link.press('Enter');
  const content=page.locator('#dialog-content');
  const back=page.locator('#campaign-reference-back');
  await back.focus();
  await settle(page);
  await content.evaluate(el=>el.scrollTo({top:0,behavior:'instant'}));
  await settle(page);
  const hidden=await back.evaluate(el=>el.getBoundingClientRect().top>=el.closest('#dialog-content').getBoundingClientRect().bottom);
  await resize(page,height,width);
  if(hidden){
   const y=await content.evaluate(el=>el.scrollTop);
   results.push({...profile,key:kind,phase:'reading',y,active:await back.evaluate(el=>el===document.activeElement),visible:y===0});
   if(y!==0||profile.width===320)await page.screenshot({path:join(output,[kind,'reading',width,profile.font].join('-')+'.png')});
   if(verify){
    assert.equal(y,0);
    assert.equal(results.at(-1).active,true);
   }
  }
  await back.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
  await settle(page);
  await resize(page,width,height);
  const visible=await back.evaluate(el=>{
   const r=el.getBoundingClientRect(),c=el.closest('#dialog-content').getBoundingClientRect();
   return r.top>=c.top-1&&r.bottom<=c.bottom+1&&el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
  });
  const active=await back.evaluate(el=>el===document.activeElement);
  results.push({...profile,key:kind,phase:'back',visible,active});
  if(verify)assert.ok(active&&visible);
  await back.press('Enter');
  await page.locator('#dialog').waitFor({state:'hidden'});
 }
}
async function inspectReferences(page,profile,sessionId){
 const {width,height}=profile;
 const list=page.locator('#campaign-people-results [data-campaign-action=person-open]');
 const heading=page.locator('#campaign-section-heading');
 const source=list.last();
 await list.first().waitFor();
 const id=await source.getAttribute('data-target');
 await page.locator('#campaign-query').fill('Черновик');
 await source.press('Enter');
 await heading.filter({hasText:'Наблюдатель Дельта'}).waitFor();
 const session=page.locator('.campaign-record [data-link-kind=session]');
 for(const via of ['back','escape']){
  await session.press('Enter');
  await page.locator('#archive-title').waitFor();
  const back=page.locator('#back-sessions');
  assert.equal(await back.textContent(),'К персонажу');
  await back.focus();
  await resize(page,height,width);
  if(via==='back')await back.press('Enter');
  else await page.keyboard.press('Escape');
  await page.locator('#dialog').waitFor({state:'hidden'});
  await inspect(page,session,'session',via,profile);
  await resize(page,width,height);
  await inspect(page,session,'session',via+'-return',profile);
 }
 const match=url=>url.pathname==='/api/sessions/'+sessionId+'/review';
 await page.route(match,req=>req.fulfill({status:503,json:{error:'Временная ошибка проверки'}}),{times:1});
 await session.tap();
 await page.locator('#archive-error-title').waitFor();
 await resize(page,height,width);
 await page.locator('#back-sessions').tap();
 await inspect(page,session,'session','retry',profile);
 await resize(page,width,height);
 let release;
 const gate=new Promise(done=>{release=done;});
 await page.route(match,async req=>{await gate;await req.continue();},{times:1});
 const received=page.waitForRequest(r=>match(new URL(r.url())));
 try{
  await session.press('Enter');
  const delayed=await received;
  assert.equal(delayed.method(),'GET');
  await page.locator('#archive-loading').waitFor();
  await resize(page,height,width);
  await page.keyboard.press('Escape');
  await page.locator('#dialog').waitFor({state:'hidden'});
  await inspect(page,session,'session','pending',profile);
  await session.press('Enter');
  await page.locator('#archive-title').waitFor();
  await page.locator('#archive-search').fill('Новая строка');
 }finally{release();}
 const response=await (await received).response();
 assert.ok(response);
 assert.equal(response.status(),200);
 assert.equal(await response.finished(),null);
 await settle(page);
 const search=page.locator('#archive-search');
 assert.equal(await search.inputValue(),'Новая строка');
 assert.equal(await search.evaluate(el=>document.activeElement===el),true);
 await search.press('Escape');
 assert.equal(await search.inputValue(),'');
 await search.press('Escape');
 await page.locator('#dialog').waitFor({state:'hidden'});
 await inspect(page,session,'session','reopen',profile);
 await resize(page,width,height);
 const other=page.locator('[data-link-kind=person]');
 await other.press('Enter');
 await heading.filter({hasText:'Архивариус Альфа'}).waitFor();
 await inspect(page,heading,'other','open',profile);
 await resize(page,height,width);
 await inspect(page,heading,'other','rotated',profile);
 await page.locator('[data-campaign-action=people-back]').press('Enter');
 await list.first().waitFor();
 assert.equal(await source.getAttribute('data-target'),id);
 assert.equal(await page.locator('#campaign-query').inputValue(),'Черновик');
 await inspect(page,source,'other','list',profile);
 await resize(page,width,height);
 await inspect(page,source,'other','list-return',profile);
}
async function inspectLink(page,link,kind,phase,profile){
 await inspect(page,link,kind,phase,profile);
 const clear=await link.evaluate(el=>{
  const label=el.previousElementSibling.getBoundingClientRect();
  const crest=document.querySelector('#session-menu-trigger').getBoundingClientRect();
  return label.top>=-1&&(label.left>=crest.right||label.top>=crest.bottom||label.bottom<=crest.top);
 });
 if(verify)assert.ok(clear,JSON.stringify({kind,phase,...profile}));
}
async function inspectLinks(page,profile){
 const {width,height}=profile;
 await page.locator('#campaign-people-results [data-campaign-action=person-open]').first().press('Enter');
 for(const kind of ['quest','place']){
  const link=page.locator('[data-campaign-action=reference][data-link-kind='+kind+']');
  await link.waitFor();
  for(const via of ['back','escape','touch']){
   await link.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
   if(via==='touch')await link.tap();
   else await link.press('Enter');
   const title=page.locator('#campaign-reference-title');
   await title.waitFor();
   assert.equal(await title.textContent(),await link.textContent());
   const back=page.locator('#campaign-reference-back');
   await back.focus();
   await resize(page,height,width);
   if(via==='escape')await page.keyboard.press('Escape');
   else if(via==='touch')await back.tap();
   else await back.press('Enter');
   await title.waitFor({state:'hidden'});
   await inspectLink(page,link,kind,via,profile);
   await resize(page,width,height);
   await inspectLink(page,link,kind,via+'-return',profile);
  }
 }
 // Returning to the top by hand should override focus tracking.
 await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));
 await settle(page);
 const place=page.locator('[data-campaign-action=reference][data-link-kind=place]');
 assert.equal(await place.evaluate(el=>document.activeElement===el),true);
 const outside=await place.evaluate(el=>el.getBoundingClientRect().top>=innerHeight);
 await resize(page,height,width);
 if(outside)assert.equal(await page.evaluate(()=>scrollY),0);
 else await inspect(page,place,'place','still-visible',profile);
}
async function inspectCardSwitch(page,profile){
 const items=page.locator('#campaign-people-results [data-campaign-action=person-open]');
 const more=page.locator('[data-campaign-action=person-history]');
 const entries=page.locator('#campaign-card-history-entries details');
 const heading=page.locator('#campaign-section-heading');
 for(const older of [false,true]){
  const firstId=await items.first().getAttribute('data-target');
  await items.first().press('Enter');
  await more.waitFor();
  if(older){
   await more.press('Enter');
   await entries.nth(9).waitFor();
  }
  let release;
  const gate=new Promise(done=>{release=done;});
  const route=url=>url.pathname.endsWith('/history');
  const matches=r=>route(new URL(r.url()))&&r.url().includes(firstId);
  await page.route(route,async req=>{
   await gate;
   await req.continue();
  },{times:1});
  const received=page.waitForRequest(matches),reply=page.waitForResponse(matches);
  try{
   await more.press('Enter');
   const url=new URL((await received).url());
   assert.equal(url.searchParams.get('beforePosition'),older?'4':null);
   await page.locator('[data-campaign-action=people-back]').press('Enter');
   await items.last().press('Enter');
   await heading.filter({hasText:'Наблюдатель Дельта'}).waitFor();
   await more.press('Enter');
   await entries.first().waitFor();
   await entries.first().locator('summary').press('Enter');
   await entries.first().locator('p').last().waitFor();
   await settle(page);
  }finally{release();}
  const response=await reply;
  assert.equal(response.status(),200);
  assert.equal(await response.finished(),null);
  await settle(page);
  assert.equal(await entries.count(),1);
  assert.equal(await heading.textContent(),'Наблюдатель Дельта');
  assert.equal(await entries.first().evaluate(el=>el.open),true);
  assert.match(await entries.first().innerText(),/Наблюдатель Дельта/);
  assert.doesNotMatch(await page.locator('#campaign-content').innerText(),/Архивариус Альфа|Сверка/);
  await inspect(page,entries.first().locator('summary'),'switch',older?'older':'initial',profile);
  await page.locator('[data-campaign-action=people-back]').press('Enter');
  await items.first().waitFor();
 }
}
async function inspectOpenHistory(page,profile){
 const item=page.locator('#campaign-people-results [data-campaign-action=person-open]').first();
 await item.press('Enter');
 const more=page.locator('[data-campaign-action=person-history]');
 await more.press('Enter');
 const row=page.locator('#campaign-card-history-entries details').first();
 const summary=row.locator('summary');
 await summary.waitFor();
 for(const input of ['keyboard','touch']){
  await summary.evaluate(el=>{
   const nav=document.querySelector('.bottomnav');
   const end=nav.getClientRects().length?nav.getBoundingClientRect().top:innerHeight;
   window.scrollBy({top:el.getBoundingClientRect().bottom-end+12,behavior:'instant'});
  });
  await settle(page);
  if(input==='keyboard')await summary.press('Enter');else await summary.tap();
  await row.locator('p').last().waitFor();
  await inspect(page,summary,'read',input,profile);
  assert.ok(await summary.evaluate(el=>el.getBoundingClientRect().height>=44));
  const state=await row.evaluate(el=>{
   const nav=document.querySelector('.bottomnav');
   const end=nav.getClientRects().length?nav.getBoundingClientRect().top:innerHeight;
   const box=el.getBoundingClientRect(), tail=el.querySelector('p:last-child').getBoundingClientRect();
   return {fits:box.height+8<=end,readable:tail.bottom<=end+1,top:box.top,end,last:tail.bottom};
  });
  Object.assign(results.at(-1),state);
  if(verify&&state.fits)assert.ok(state.readable,JSON.stringify(state));
  const top=await page.evaluate(()=>scrollY);
  await summary.press('Enter');
  await settle(page);
  assert.equal(await row.evaluate(el=>el.open),false);
  assert.equal(await page.evaluate(()=>scrollY),top);
  await summary.press('Enter');
  await row.locator('p').last().waitFor();
  await settle(page);
  assert.equal(await page.evaluate(()=>scrollY),top);
  await summary.press('Enter');
  await settle(page);
 }
 const long=page.locator('#campaign-card-history-entries details').nth(5);
 const title=long.locator('summary');
 await title.evaluate(el=>{
  const nav=document.querySelector('.bottomnav');
  const end=nav.getClientRects().length?nav.getBoundingClientRect().top:innerHeight;
  window.scrollBy({top:el.getBoundingClientRect().bottom-end+12,behavior:'instant'});
 });
 await title.press('Enter');
 await long.locator('p').first().waitFor();
 await inspect(page,title,'read','long',profile);
 const visible=await long.locator('p').first().evaluate(el=>{
  const nav=document.querySelector('.bottomnav');
  const end=nav.getClientRects().length?nav.getBoundingClientRect().top:innerHeight;
  return end-el.getBoundingClientRect().top>=parseFloat(getComputedStyle(el).lineHeight);
 });
 results.at(-1).firstLine=visible;
 if(verify)assert.ok(visible,JSON.stringify(profile));
}
async function inspectWaiting(page,profile){
 const item=page.locator('#campaign-people-results [data-campaign-action=person-open]').first();
 const more=page.locator('[data-campaign-action=person-history]');
 const entries=page.locator('#campaign-card-history-entries details');
 const loading=page.locator('#campaign-card-history-actions');
 const route=url=>url.pathname.endsWith('/history')&&url.searchParams.has('beforePosition');
 for(const leave of [false,true]){
  await item.tap();
  await more.tap();
  await entries.nth(9).waitFor();
  await more.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
  let release;
  const gate=new Promise(done=>{release=done;});
  await page.route(route,async req=>{await gate;await req.continue();},{times:1});
  try{
   const request=page.waitForRequest(r=>route(new URL(r.url())));
   await more.tap();
   await request;
   await loading.getByRole('status').waitFor();
   assert.equal(await loading.evaluate(el=>document.activeElement===el),true);
   if(leave)await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));
   await settle(page);
   await resize(page,profile.height,profile.width);
   if(leave){
    assert.equal(await page.evaluate(()=>scrollY),0);
    assert.ok(await loading.evaluate(el=>el.getBoundingClientRect().top>=innerHeight));
   }
   else await inspect(page,loading,'wait','loading',profile);
  }finally{release();}
  await entries.nth(12).waitFor();
  if(leave){
   await settle(page);
   assert.equal(await page.evaluate(()=>scrollY),0);
   assert.equal(await entries.locator('summary:focus').count(),0);
  }else{
   const start=entries.nth(10).locator('summary');
   await inspect(page,start,'wait','result',profile);
   assert.equal(await start.locator('.campaign-change-meta span').first().textContent(),'№ 3');
   await page.locator('[data-campaign-action=people-back]').tap();
   await item.waitFor();
   await resize(page,profile.width,profile.height);
  }
 }
}
async function inspectHistoryTouch(page,profile){
 const item=page.locator('#campaign-people-results [data-campaign-action=person-open]').first();
 await item.tap();
 const more=page.locator('[data-campaign-action=person-history]');
 const entries=page.locator('#campaign-card-history-entries details');
 const first=entries.first().locator('summary');
 await more.tap();
 await entries.nth(9).waitFor();
 await inspect(page,first,'touch','first',profile);
 await first.tap();
 await more.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
 const route=url=>url.pathname.endsWith('/history')&&url.searchParams.has('beforePosition');
 let release;
 const gate=new Promise(done=>{release=done;});
 await page.route(route,async req=>{await gate;await req.continue();},{times:1});
 try{
  const request=page.waitForRequest(r=>route(new URL(r.url())));
  await more.tap();
  await request;
  await first.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
  await first.focus();
  await resize(page,profile.height,profile.width);
  await inspect(page,first,'touch','waiting',profile);
 }finally{release();}
 await entries.nth(12).waitFor();
 assert.equal(await entries.first().evaluate(el=>el.open),true);
 await inspect(page,first,'touch','loaded',profile);
}
async function inspectHistory(page,profile){
 const item=page.locator('#campaign-people-results [data-campaign-action=person-open]').first();
 await item.press('Enter');
 const more=page.locator('[data-campaign-action=person-history]');
 const entries=page.locator('#campaign-card-history-entries details');
 const first=entries.first().locator('summary');
 await more.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
 await more.press('Enter');
 await entries.nth(9).waitFor();
 await inspect(page,first,'history','first',profile);
 await first.press('Enter');
 assert.equal(await entries.first().evaluate(el=>el.open),true);
 await resize(page,profile.height,profile.width);
 await inspect(page,first,'history','rotate',profile);
 await more.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
 await more.focus();await settle(page);
 await resize(page,profile.width,profile.height);
 await inspect(page,more,'history','older',profile);
 const route=url=>url.pathname.endsWith('/history')&&url.searchParams.has('beforePosition');
 const requests=[];
 page.on('request',req=>{
  const url=new URL(req.url());
  if(route(url))requests.push(url.searchParams.get('beforePosition'));
 });
 await page.route(route,req=>req.fulfill({status:503,json:{error:'Временная ошибка проверки'}}),{times:1});
 await more.press('Enter');
 await page.locator('#campaign-card-history-actions [role=alert]').waitFor();
 assert.equal(await entries.count(),10);
 assert.equal(await entries.first().evaluate(el=>el.open),true);
 assert.equal(await more.textContent(),'Повторить');
 await inspect(page,more,'history','retry',profile);
 await more.press('Enter');
 await entries.nth(12).waitFor();
 assert.equal(requests.length,2);
 assert.ok(requests[0]);
 assert.equal(requests[0],requests[1]);
 assert.equal(await entries.count(),13);
 assert.equal(await more.count(),0);
 assert.equal(await entries.first().evaluate(el=>el.open),true);
 const next=entries.nth(10).locator('summary');
 await inspect(page,next,'history','appended',profile);
 await next.press('Enter');
 await resize(page,profile.height,profile.width);
 await inspect(page,next,'history','last',profile);
 const labels=await entries.locator('summary').evaluateAll(nodes=>nodes.map(el=>({
  text:el.innerText,number:el.querySelector('.campaign-change-meta span')?.textContent,
  fits:el.scrollWidth<=el.clientWidth+1
 })));
 for(const [index,label] of labels.entries()){
  assert.equal(label.number,'№ '+(13-index));
  assert.match(label.text,/\d\d\.\d\d\.\d{4}.*\d\d:\d\d:\d\d/s);
  assert.doesNotMatch(label.text,/Сверка|Вымышленная/);
  assert.ok(label.fits,label.text);
 }
 const texts=await entries.evaluateAll(nodes=>nodes.map(el=>el.textContent));
 for(let i=0;i<12;i++)assert.ok(texts[i].trimEnd().endsWith('Стало: Архивариус Альфа · Сверка '+(12-i)),texts[i]);
 assert.ok(texts[12].includes('Вымышленная запись для сценария поиска.'));
}
async function verifySavedHistory(page,profile){
 const changes=page.locator('#campaign-card-history-entries details');
 await page.locator('[data-campaign-action=person-history]').tap();
 await changes.nth(3).waitFor();
 assert.equal(await changes.count(),4);
 const descriptions=['Вымышленная запись для сценария поиска.',...['stay','moved','left'].map(phase=>'Изменённая запись '+phase)];
 for(let i=0;i<3;i++){
  const entry=changes.nth(i);
  const title=entry.locator('summary');
  assert.equal(await title.locator('.campaign-change-meta span').first().textContent(),'№ '+(4-i));
  await title.press('Enter');
  const lines=entry.locator('p');
  await lines.last().waitFor();
  await inspect(page,title,'saved-history','edit'+(3-i),profile);
  assert.deepEqual(await lines.allTextContents(),[
   'Было: Наблюдатель Дельта · '+descriptions[2-i],
   'Стало: Наблюдатель Дельта · '+descriptions[3-i]
  ]);
 }
 assert.equal(await changes.nth(3).locator('.campaign-change-meta span').first().textContent(),'№ 1');
 assert.match(await changes.nth(3).locator('summary').innerText(),/^Карточка создана/);
}
async function inspectSave(page,profile){
 const item=page.locator('#campaign-people-results [data-campaign-action=person-open]').last();
 const personId=await item.getAttribute('data-target');
 await item.press('Enter');
 const edit=page.locator('[data-campaign-action=edit]');
 const nav=page.locator('.campaign-sections [data-target=journal]');
 for(const phase of ['stay','moved','left']){
  const move=phase==='moved';
  await edit.press('Enter');
  const description='Изменённая запись '+phase;
  await page.locator('#campaign-details-form [name=description]').fill(description);
  await resize(page,move?profile.width:profile.height,move?profile.height:profile.width);
  let release;
  const gate=new Promise(done=>{release=done;});
  const match=url=>url.pathname==='/api/campaign-people';
  await page.route(match,async route=>{
   if(route.request().method()!=='GET')return route.continue();
   await gate;
   await route.continue();
  });
  const heading=page.locator('#campaign-section-heading');
  const reply=page.waitForResponse(r=>r.request().method()==='GET'&&match(new URL(r.url())));
  try{
   const request=page.waitForRequest(r=>r.method()==='GET'&&match(new URL(r.url())));
   await page.locator('#campaign-editor-submit').tap();
   await page.locator('#dialog').waitFor({state:'hidden'});
   await request;
   if(move){
    await page.locator('.campaign-sections [data-target=people]').press('Tab');
    await inspect(page,nav,'save','before',profile);
   }
   if(phase==='left'){
    await nav.press('Enter');
    await page.locator('#campaign-section-heading:focus').filter({hasText:'Дневник'}).waitFor();
   }
  }finally{release();}
  assert.equal((await reply).status(),200);
  await page.unroute(match);
  if(phase==='left'){
   await inspect(page,heading,'save',phase,profile);
   assert.equal(await heading.textContent(),'Дневник');
   assert.equal(await nav.getAttribute('aria-current'),'page');
   await page.reload();
   await page.locator('#sync-status[data-status=ready]').waitFor();
   await page.locator('.campaign-sections [data-target=people] svg').tap();
   const same=page.locator('#campaign-people-results [data-campaign-action=person-open][data-target="'+personId+'"]');
   await same.press('Enter');
   await page.locator('#campaign-content .session-text').filter({hasText:description}).first().waitFor();
   assert.equal(await page.locator('#campaign-content .session-text').first().textContent(),description);
   await inspect(page,heading,'save','reload',profile);
   await verifySavedHistory(page,profile);
  }else{
   await page.locator('#campaign-content .session-text').filter({hasText:description}).first().waitFor();
   await inspect(page,move?nav:edit,'save',phase,profile);
  }
 }
}
async function checkLatestEncounter(page,profile){
 const checkbox=page.locator('.campaign-form input[name=latest]');
 const label=checkbox.locator('..');
 await page.locator('#campaign-field-session').press('Tab');
 await settle(page);
 const info=await label.evaluate(el=>{
  const r=el.getBoundingClientRect(),box=el.querySelector('input').getBoundingClientRect();
  const content=el.closest('#dialog-content').getBoundingClientRect();
  const dialog=el.closest('dialog').getBoundingClientRect();
  const top=Math.max(content.top,dialog.top),bottom=Math.min(content.bottom,dialog.bottom);
  return {top:r.top,focused:el.contains(document.activeElement),height:r.height,aligned:box.width<=24,
   visible:r.top>=top-1&&r.bottom<=bottom+1,inside:r.left>=content.left-1&&r.right<=content.right+1};
 });
 assert.ok(info.focused&&info.aligned&&info.visible&&info.inside&&info.height>=44,JSON.stringify({profile,info}));
 assert.equal(await checkbox.isChecked(),false);
 await page.keyboard.press('Space');
 assert.ok(await checkbox.isChecked());
 await settle(page);
 const after=await label.evaluate(el=>el.getBoundingClientRect().top);
 assert.ok(Math.abs(after-info.top)<=1,JSON.stringify({profile,info,after}));
 assert.match(await page.locator('#campaign-encounter-form .campaign-save-note').textContent(),/Черновик сохранён/);
 // Tap text, not the native checkbox. Leave the form clean before cancelling it.
 const point=await label.evaluate(el=>{
  const range=document.createRange();
  range.selectNodeContents(el.lastChild);
  const r=range.getClientRects()[0];
  return {x:r.left+r.width/2,y:r.top+r.height/2};
 });
 await page.touchscreen.tap(point.x,point.y);
 await settle(page);
 assert.equal(await checkbox.isChecked(),false);
}

async function inspectDialogs(page,profile){
 const {width,height}=profile;
 const items=page.locator('#campaign-people-results [data-campaign-action=person-open]');
 await items.last().waitFor();
 const last=items.last();
 await last.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
 await last.focus();await settle(page);
 await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));
 await settle(page);
 if(await last.evaluate(el=>el.getBoundingClientRect().top>innerHeight)){
  await resize(page,height,width);
  assert.equal(await page.evaluate(()=>scrollY),0);
  await resize(page,width,height);
 }
 for(const action of ['create','edit','add-knowledge','add-encounter']){
  if(action==='edit'){
   await last.press('Enter');
   await page.locator('#campaign-section-heading:focus').waitFor();
  }
  const origin=page.locator('[data-campaign-action="'+action+'"][data-campaign-editor]').first();
  await origin.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
  await settle(page);
  if(action==='create'||action==='add-knowledge')await origin.press('Enter');else await origin.tap();
  await page.locator('#campaign-editor-title').waitFor();
  if(action==='add-encounter')await checkLatestEncounter(page,profile);
  await resize(page,height,width);
  if(action==='edit'){
   const field=page.locator('#campaign-details-form [name=description]');
   await field.fill('Неотправленная правка');
   await field.evaluate(el=>el.setSelectionRange(2,7));
   page.once('dialog',dialog=>dialog.dismiss());
   await page.keyboard.press('Escape');
   assert.equal(await field.inputValue(),'Неотправленная правка');
   assert.deepEqual(await field.evaluate(el=>[document.activeElement===el,el.selectionStart,el.selectionEnd]),[true,2,7]);
   page.once('dialog',dialog=>dialog.accept());
  }
  if(action==='create'||action==='add-knowledge')await page.keyboard.press('Escape');
  else await page.locator('#campaign-editor-cancel').tap();
  await page.locator('#dialog').waitFor({state:'hidden'});
  await inspect(page,origin,action,'closed',profile);
  await resize(page,width,height);
  await inspect(page,origin,action,'back',profile);
 }
}
async function inspectLate(page,profile){
 const input=page.locator('#campaign-query');
 const items=page.locator('#campaign-people-results [data-campaign-action=person-open]');
 await items.last().waitFor();
 await input.fill('Лоцман');
 await input.press('Enter');
 await page.waitForFunction(()=>document.querySelectorAll('#campaign-people-results [data-campaign-action=person-open]').length===1);
 const id=await items.getAttribute('data-target');
 for(const via of ['back','section']){
  await input.fill('  Карта  ');
  await input.evaluate(el=>el.setSelectionRange(2,6,'backward'));
  await items.press('Enter');
  const back=page.locator('[data-campaign-action=people-back]');
  await back.waitFor();
  let release;
  const gate=new Promise(resolve=>{release=resolve;});
  const match=url=>url.pathname==='/api/campaign-people';
  await page.route(match,async route=>{
   const response=await route.fetch({maxRedirects:0});
   await gate;
   await route.fulfill({response});
  },{times:1});
  const request=page.waitForRequest(r=>match(new URL(r.url())));
  const reply=page.waitForResponse(r=>match(new URL(r.url())));
  try{
   if(via==='back')await back.press('Enter');
   else await page.locator('.campaign-sections [data-target=people] svg').tap();
   assert.equal(new URL((await request).url()).searchParams.get('q'),'Лоцман');
   assert.equal(await input.inputValue(),'  Карта  ');
   assert.deepEqual(await input.evaluate(el=>[el.selectionStart,el.selectionEnd,el.selectionDirection]),[2,6,'backward']);
   await input.fill('Новый запрос');
   await input.evaluate(el=>el.setSelectionRange(1,5));
   await input.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
  }finally{release();}
  assert.equal((await reply).status(),200);
  await page.locator('#campaign-people-results[aria-busy=false]').waitFor({state:'attached'});
  assert.equal(await items.count(),1);
  assert.equal(await items.getAttribute('data-target'),id);
  await inspect(page,input,via,'late',profile);
  assert.equal(await input.inputValue(),'Новый запрос');
  assert.deepEqual(await input.evaluate(el=>[el.selectionStart,el.selectionEnd]),[1,5]);
 }
}
async function run(browser,profile){
 const store=openStore(':memory:',{campaignPeople:true,coinWalletWrites:true});
 const command=fields=>({mutationId:randomUUID(),expectedRevision:store.read().revision,...fields});
 if(!questCase?.empty)store.importActive(command({destination:'new-campaign',file:exported}));
 const {campaignId,sessionId}=store.read().context;
 if(questCase?.paged){
  for(let i=1;i<=13;i++)store.saveQuest(command({campaignId,questId:randomUUID(),operation:'create',quest:{title:questCase.longTitle?('Фонарь '+i+' в башне у старой заставы. '+'Найти следы каравана у переправы и передать письмо капитану стражи. '.repeat(3)).slice(0,200):'Фонарь '+i,description:'Пройти через городские ворота',status:'active',steps:[]}}));
 }
 const alphaId=randomUUID();
 for(const name of ['Архивариус Альфа','Картограф Бета','Лоцман Гамма','Наблюдатель Дельта']){
  const personId=name==='Архивариус Альфа'?alphaId:randomUUID();
  store.saveCampaignPerson(command({campaignId,personId,operation:'create',data:{details:{name,description:'Вымышленная запись для сценария поиска.',relation:null},knowledge:{id:randomUUID(),kind:'known',text:'Отметка учебной кампании.',sessionId}}}));
  if(mode?.startsWith('references')&&name==='Наблюдатель Дельта'){
   store.saveCampaignPerson(command({campaignId,personId,operation:'set-links',data:{links:[{kind:'person',id:alphaId}]}}));
  }
  if(mode?.startsWith('links')&&name==='Архивариус Альфа'){
   const questId=randomUUID(),placeId=randomUUID();
   store.saveQuest(command({campaignId,questId,operation:'create',quest:{title:'Найти ключ',description:mode.startsWith('links-position')?'Прочитать заметку. '.repeat(30)+'Ключ спрятан в библиотеке. '+'Прочитать заметку. '.repeat(30):'Прочитать заметку. '.repeat(60),status:'active',steps:questCase?Array.from({length:25},(_,i)=>({
    id:randomUUID(),title:i===12?'13. Ключ под фонтаном':(i+1)+'. Осмотреть старые ворота и записать найденные знаки в путевой журнал.',done:i<12
   })):[]}}));
   if(mode.startsWith('links-route')){
    for(let i=1;i<=5;i++)store.saveQuest(command({campaignId,questId:randomUUID(),operation:'create',quest:{title:'Поручение '+i,description:'Проверка страниц',status:'active',steps:[]}}));
   }
   store.savePlace(command({campaignId,placeId,operation:'create',place:{title:'Зал архива',description:'Следы экспедиции. '.repeat(60),x:10,y:15,visited:true}}));
   store.saveCampaignPerson(command({campaignId,personId,operation:'set-links',data:{links:[{kind:'quest',id:questId},{kind:'place',id:placeId}]}}));
  }
  if(mode?.startsWith('history')&&name==='Архивариус Альфа'){
   for(let i=1;i<=12;i++)store.saveCampaignPerson(command({campaignId,personId,operation:'edit',data:{name,description:mode.startsWith('history-read')&&i===6?'Описание встречи. '.repeat(60):'Сверка '+i,relation:null}}));
  }
 }
 const server=createApp(store), initial=store.read();
 let page;
 try{
  await new Promise((ok,fail)=>{server.once('error',fail);server.listen(4337,'127.0.0.1',ok)});
  page=await browser.newPage({viewport:{width:profile.width,height:profile.height},hasTouch:true,forcedColors:profile.theme==='atlas'?'active':'none'});
  page.setDefaultTimeout(7500);
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.addInitScript(theme=>localStorage.setItem('skaz-theme',theme),profile.theme);
  await page.goto(origin+(questCase?.empty?'/#quests':'/#campaign'));
  await page.locator('#sync-status[data-status=ready]').waitFor();
  if(!questCase?.empty)await page.locator('.campaign-sections [data-target="people"]').press('Enter');
  if(questCase)await questCase.run(page,profile);
  else if(mode?.startsWith('links-position'))await inspectReferencePosition(page,profile);
  else if(mode?.startsWith('links-read'))await inspectReferenceReading(page,profile);
  else if(mode?.startsWith('references'))await inspectReferences(page,profile,sessionId);
  else if(mode?.startsWith('links'))await inspectLinks(page,profile);
  else if(mode==='history-switch')await inspectCardSwitch(page,profile);
  else if(mode?.startsWith('history-read'))await inspectOpenHistory(page,profile);
  else if(mode?.startsWith('history-wait'))await inspectWaiting(page,profile);
  else if(mode?.startsWith('history-touch'))await inspectHistoryTouch(page,profile);
  else if(mode?.startsWith('history'))await inspectHistory(page,profile);
  else if(mode?.startsWith('save'))await inspectSave(page,profile);
  else if(mode?.startsWith('dialog'))await inspectDialogs(page,profile);
  else if(mode==='late')await inspectLate(page,profile);
  else if(cards)await inspectCards(page,profile);
  else await inspectControls(page,profile);
  assert.deepEqual(errors,[]);
  const writes=questCase?.writes??(mode?.startsWith('save')?3:0);
  assert.equal(store.read().revision,initial.revision+writes);
  assert.deepEqual(store.read().context,initial.context);
 }finally{
  await page?.close();
  if(server.listening){server.closeAllConnections();await new Promise(ok=>server.close(ok));}
  store.close();
 }
}
mkdirSync(output,{recursive:true});
try{
 for(const font of [0,24]){
  const browser=await chromium.launch({channel:'msedge',ignoreDefaultArgs:['--hide-scrollbars'],args:font?['--blink-settings=minimumFontSize=24']:[]});
  try{
   for(const [width,height,theme] of profiles)await run(browser,{width,height,theme,font});
  }finally{await browser.close();}
 }
 if(mode==='links-position'){
  for(const kind of ['quest','place']){
   assert.equal(results.filter(r=>r.key===kind&&r.phase==='content').length,profiles.length*2);
   assert.ok(results.some(r=>r.key===kind&&r.phase==='button'&&r.width===320));
  }
 }
 if(mode==='links-read'){
  for(const kind of ['quest','place']){
   assert.equal(results.filter(r=>r.key===kind&&r.phase==='back').length,profiles.length*2);
   assert.ok(results.some(r=>r.key===kind&&r.phase==='reading'&&r.width===320));
  }
 }
 console.log(results.length,'checks',results.filter(x=>!x.visible||!x.active).length,'hidden or inactive');
}finally{writeFileSync(join(output,'results.json'),JSON.stringify(results,null,2));}
