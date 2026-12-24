import {createRequire} from 'node:module';
import {resolve,join} from 'node:path';
import {mkdirSync,writeFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import assert from 'node:assert/strict';
import {createFieldFixture} from './field-fixture.mjs';
import {openStore} from '../server/store.mjs';
import {createApp} from '../server/app.mjs';

const [playwright,output,mode]=process.argv.slice(2);
if(!playwright||!output||(mode&&!['observe','return','rows','menu'].includes(mode))){
 throw new Error('Usage: node scripts/verify-campaign-people-search-252.mjs ABSOLUTE_PLAYWRIGHT_PACKAGE_JSON REPORT_DIR [observe | return | rows | menu]');
}
const {chromium}=createRequire(resolve(playwright))('playwright');
const source=createFieldFixture(), exported=source.exportActive(15);
source.close();
const profiles=mode==='menu'?
 [[320,568,'coal'],[568,320,'polar'],[390,844,'atlas'],[820,1180,'coal'],[1180,820,'polar'],[1512,982,'atlas']]
  .flatMap(([width,height,theme])=>[false,true].map(retry=>({width,height,theme,status:503,retry}))):mode==='rows'?
 [[320,568,'coal'],[390,844,'atlas'],[1180,820,'polar']].flatMap(([width,height,theme])=>
  [200,403,503].flatMap(status=>[1,2].map(index=>({width,height,theme,status,index}))))
  .concat([1,2].map(index=>({width:320,height:240,theme:'polar',status:503,index})))
  .concat([200,403].map(status=>({width:390,height:570,theme:'atlas',status,index:1,scroll:true}))):mode==='return'?
 [[320,568,'coal'],[390,844,'atlas'],[820,1180,'polar'],[1180,820,'coal'],[1512,982,'atlas']]
  .flatMap(([width,height,theme])=>[
   {failures:0},{failures:1,missing:true},{failures:2},{failures:2,typing:true},
  ].map(options=>({width,height,theme,...options}))):[
 {width:1512,height:982,theme:'polar',status:200},
 {width:820,height:1180,theme:'coal',status:503},
 {width:390,height:844,theme:'atlas',status:403},
 {width:390,height:844,theme:'atlas',status:200,leave:true},
 {width:390,height:844,theme:'polar',status:200,reset:true},
 {width:820,height:1180,theme:'atlas',status:200,supersede:true}
];
const origin='http://127.0.0.1:4337';
const rows='[data-campaign-action="person-open"]';
const settle=page=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
const snapshot=(page,save=false)=>page.evaluate(({rows,save})=>{
 const results=document.getElementById('campaign-people-results'), footer=document.querySelector('.campaign-transfer');
 const items=[...document.querySelectorAll(rows)];
 if(save)window.qaCampaignPeople=items;
 return {names:items.map(item=>item.getAttribute('aria-label')),identity:items.length===window.qaCampaignPeople.length&&items.every((item,i)=>item===window.qaCampaignPeople[i]),
  footerTop:footer.getBoundingClientRect().top+scrollY,search:document.getElementById('campaign-search-submit')?.getBoundingClientRect().toJSON(),searching:document.getElementById('campaign-search-submit')?.hasAttribute('data-searching'),focus:document.activeElement?.id,
  busy:results?.getAttribute('aria-busy'),current:document.querySelector('.campaign-sections [aria-current=page]')?.dataset.target,
 };
},{rows,save});
const pendingRequest=(request,query)=>{
 const url=new URL(request.url());
 return url.pathname==='/api/campaign-people'&&url.searchParams.get('q')===query;
};

async function verifyReturn(page,profile,input,rename){
 const query='Лоцман';
 await input.fill(query);
 await input.press('Enter');
 await page.locator('#campaign-people-results[aria-busy=false]').waitFor({state:'attached'});
 const list=page.locator(rows);
 assert.equal(await list.count(),3);
 const ids=await list.evaluateAll(items=>items.map(item=>item.dataset.target));
 await input.focus();
 await input.evaluate(el=>el.setSelectionRange(1,4,'backward'));
 await list.nth(1).press('Enter');
 await page.locator('#campaign-section-heading:focus').waitFor();
 const removed=profile.missing?1:0;
 rename(ids[removed]);
 await page.setViewportSize({width:profile.height,height:profile.width});
 await settle(page);
 const match=url=>url.pathname==='/api/campaign-people'&&url.searchParams.get('q')===query;
 const attempts=profile.failures;
 if(attempts)await page.route(match,route=>route.fulfill({status:503,json:{error:'Вымышленная ошибка возврата'}}),{times:attempts});
 await page.locator('[data-campaign-action=people-back]').press('Enter');
 const retry=page.locator('#campaign-notice [data-campaign-action=reload]');
 const check=async(control,phase)=>{
  await settle(page);
  const metrics=await control.evaluate(el=>{
   const rect=el.getBoundingClientRect();
   const center=document.elementFromPoint(rect.left+rect.width/2,rect.top+rect.height/2);
   return {focused:document.activeElement===el,visible:rect.top>=0&&rect.bottom<=innerHeight,hit:el.contains(center)};
  });
  if(!metrics.hit||!metrics.visible)await page.screenshot({path:join(output,'overlap.png')});
  assert.deepEqual(metrics,{focused:true,visible:true,hit:true},JSON.stringify({profile,phase,metrics}));
 };
 for(let i=0;i<attempts;i++){
  await retry.waitFor();
  await settle(page);
  if(profile.width===320&&!profile.missing&&i===0)await page.screenshot({path:join(output,'retry.png')});
  await check(retry,'failure '+i);
  assert.ok(await page.locator('#campaign-notice [role=alert]').evaluate(el=>{
   const rect=el.getBoundingClientRect();
   return rect.top>=0&&el.contains(document.elementFromPoint(rect.left+4,rect.top+4));
  }),'The first line of the retry message must be unobstructed');
  if(attempts===2){
   await page.setViewportSize({width:profile.width,height:profile.height});
   await check(retry,'portrait retry');
   await page.setViewportSize({width:profile.height,height:profile.width});
   await check(retry,'landscape retry');
  }
  if(profile.typing&&i===attempts-1){
   const delayed=Promise.withResolvers();
   await page.route(match,async route=>{await delayed.promise;await route.continue();},{times:1});
   try{
    const received=page.waitForRequest(request=>match(new URL(request.url())));
    await retry.press('Enter');
    await received;
    await input.fill('Новый запрос');
    await check(input,'typing');
    if(profile.width===390)await page.screenshot({path:join(output,'typing.png')});
   }finally{delayed.resolve();}
  }else await retry.press('Enter');
 }
 await page.locator('#campaign-people-results[aria-busy=false]').waitFor({state:'attached'});
 const expected=profile.missing||profile.typing?input:list.first();
 for(const orientation of ['rotated','original']){
  if(orientation==='original')await page.setViewportSize({width:profile.width,height:profile.height});
  await check(expected,orientation);
  assert.deepEqual(await list.evaluateAll(items=>items.map(item=>item.dataset.target)),ids.filter((_,index)=>index!==removed));
  if(profile.typing)assert.equal(await input.inputValue(),'Новый запрос');
  else assert.deepEqual(await input.evaluate(el=>[el.value,el.selectionStart,el.selectionEnd,el.selectionDirection]),[query,1,4,'backward']);
 }
}

async function verifyMenu(page,profile){
 const menu=page.locator('#session-menu');
 const tab=async()=>{
  await page.keyboard.press('Tab');
  await settle(page);
  const state=await page.evaluate(()=>{
   const el=document.activeElement,box=el.getBoundingClientRect();
   const checks=[box.top+2,box.top+box.height/2,box.bottom-2];
   const covered=checks.find(y=>!el.contains(document.elementFromPoint(box.left+box.width/2,y)));
   return {id:el.id||el.dataset.campaignAction,hit:covered===undefined,covered};
  });
  assert.ok(state.hit,JSON.stringify({profile,state}));
  return state.id;
 };
 await page.locator('#session-menu-trigger').press('Enter');
 await settle(page);
 assert.equal(await menu.evaluate(el=>el.open),true);
 await tab();
 if(profile.retry){
  await page.setViewportSize({width:profile.height,height:profile.width});
  await settle(page);
 }
 await page.keyboard.press('Escape');
 await settle(page);
 assert.equal(await page.evaluate(()=>document.activeElement.id),'session-menu-trigger');
 assert.equal(await menu.evaluate(el=>el.open),false);
 await page.keyboard.press('Enter');
 await settle(page);
 const visited=new Set(),goal=profile.retry?'reload':'dismiss-search-error';
 for(let i=0;i<48&&!visited.has(goal);i++){
  const id=await tab();
  visited.add(id);
  if(id==='workspace-hero-link'&&!profile.retry)await page.screenshot({path:join(output,'hero-'+profile.width+'.png')});
 }
 for(const id of ['workspace-hero-link','workspace-health','workspace-wallet','reload',goal]){
  assert.ok(visited.has(id),JSON.stringify({profile,id}));
 }
 assert.equal(await menu.evaluate(el=>el.open),false);
 if(profile.retry){
  await page.setViewportSize({width:profile.width,height:profile.height});
  await settle(page);
  assert.ok(await page.evaluate(()=>{
   const el=document.activeElement,box=el.getBoundingClientRect();
   return el.dataset.campaignAction==='reload'&&el.contains(document.elementFromPoint(box.left+box.width/2,box.top+box.height/2));
  }),JSON.stringify(profile));
 }
 await page.keyboard.press('Enter');
 await page.locator('#campaign-people-results[aria-busy=false]').waitFor({state:'attached'});
 await settle(page);
 assert.equal(await page.locator('#campaign-notice button').count(),0);
 assert.equal(await page.locator(rows).count(),profile.retry?1:4);
 assert.equal(await page.evaluate(()=>document.activeElement.id),profile.retry?'campaign-query':'campaign-content');
}
async function run(browser,profile){
 const store=openStore(':memory:',{campaignPeople:true,coinWalletWrites:true});
 const command=fields=>({mutationId:randomUUID(),expectedRevision:store.read().revision,...fields});
 store.importActive(command({destination:'new-campaign',file:exported}));
 const {campaignId,sessionId}=store.read().context;
 const names=mode==='return'?['Лоцман Альфа','Лоцман Бета','Лоцман Гамма','Смотритель']:['Архивариус Альфа','Картограф Бета','Лоцман Гамма','Наблюдатель Дельта'];
 for(const name of names){
  store.saveCampaignPerson(command({campaignId,personId:randomUUID(),operation:'create',data:{details:{name,description:'Вымышленная запись для сценария поиска.',relation:null},knowledge:{id:randomUUID(),kind:'known',text:'Отметка учебной кампании.',sessionId}}}));
 }
 const server=createApp(store), initial=store.read();
 let release,page;
 try{
  await new Promise((ok,fail)=>{server.once('error',fail);server.listen(4337,'127.0.0.1',ok)});
  page=await browser.newPage({viewport:{width:profile.width,height:profile.height},hasTouch:profile.width<1000});
  page.setDefaultTimeout(7500);
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.addInitScript(theme=>localStorage.setItem('skaz-theme',theme),profile.theme);
  await page.goto(origin+'/#campaign');
  await page.locator('#sync-status[data-status=ready]').waitFor();
  await page.locator('.campaign-sections [data-target="people"]').press('Enter');
  const input=page.locator('#campaign-query');
  await page.locator(rows).last().waitFor();
  const originalCount=await page.locator(rows).count();
  assert.equal(originalCount,4);
  if(mode==='return'){
   // A concurrent edit before the new list request changes membership, not insertion order.
   await verifyReturn(page,profile,input,personId=>store.saveCampaignPerson(command({
    campaignId,personId,operation:'edit',data:{name:'Картограф',description:'Изменённая запись',relation:null},
   })));
   assert.equal(store.read().revision,initial.revision+1);
   assert.deepEqual(store.read().context,initial.context);
   assert.deepEqual(errors,[]);
   return {profile,passed:true};
  }
  const query=profile.reset?'':'Лоцман';
  if(profile.reset){
   await input.fill('Нет такой вымышленной карточки');
   await input.press('Enter');
   await page.getByRole('heading',{name:'Персонажи не найдены'}).waitFor();
  }else await input.fill(query);
  await settle(page);
  const before=await snapshot(page,true);
  const gate=new Promise(resolve=>{release=resolve;});
  let admitted;
  const waiting=new Promise(resolve=>{admitted=resolve;});
  await page.route(url=>url.pathname==='/api/campaign-people'&&url.searchParams.get('q')===query,async route=>{
   admitted();
   if(profile.status===200){
    const upstream=await route.fetch();
    await gate;
    await route.fulfill({response:upstream});
   }else{
    await gate;
    await route.fulfill({status:profile.status,json:{error:'Вымышленный отказ поиска'}});
   }
  });
  const result=page.waitForResponse(item=>pendingRequest(item.request(),query));
  if(profile.reset)await page.getByRole('button',{name:'Очистить поиск'}).press('Enter');
  else await input.press('Enter');
  await waiting;
  await settle(page);
  const during=await snapshot(page);
  if(profile.theme==='polar')await page.screenshot({path:join(output,'wide-pending.png'),scale:'css'});
  if(mode!=='observe'){
   assert.deepEqual(during.names,before.names);
   assert.equal(during.identity,true);
   assert.equal(during.footerTop,before.footerTop);
   assert.deepEqual(during.search,before.search);
   assert.equal(during.searching,true);
   assert.equal(await page.getByRole('button',{name:'Ищем…',exact:true}).isVisible(),true);
   assert.equal(during.focus,'campaign-query');
   assert.equal(during.busy,'true');
  }
  if(mode==='menu'){
   release();
   assert.equal((await result).status(),503);
   await page.locator('#campaign-notice[data-retained]').waitFor();
   await page.unrouteAll();
   await verifyMenu(page,profile);
   assert.equal(store.read().revision,initial.revision);
   assert.deepEqual(errors,[]);
   return {profile,passed:true};
  }
  if(mode==='rows'){
   // Tab can reach a previous result while a new query is still loading.
   const focused=page.locator(rows).nth(profile.index);
   await focused.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
   await focused.focus();
   if(profile.height===240)await focused.evaluate(el=>{
    el.scrollIntoView({block:'end',behavior:'instant'});
    // scrollIntoView may already account for scroll-padding on the document.
    const bottom=document.querySelector('.bottomnav').getBoundingClientRect().top;
    window.scrollBy({top:el.getBoundingClientRect().bottom-bottom+8,behavior:'instant'});
   });
   await settle(page);
   const id=await focused.getAttribute('data-target');
   if(profile.scroll){
    await page.evaluate(()=>window.scrollTo({top:125,behavior:'instant'}));
    await settle(page);
    assert.ok((await focused.boundingBox()).y>=profile.height);
   }
   const previousBox=await focused.boundingBox();
   if(profile.height===240){
    const dock=await page.locator('.bottomnav').boundingBox();
    assert.ok(previousBox.y>=0&&previousBox.y+previousBox.height<=dock.y,JSON.stringify({profile,previousBox,dock}));
   }
   release();
   assert.equal((await result).status(),profile.status);
   await page.locator('#campaign-people-results[aria-busy=false]').waitFor({state:'attached'});
   await settle(page);
   const retained=profile.status===503||(profile.status===200&&profile.index===2);
   const items=page.locator(rows);
   assert.equal(await items.count(),profile.status===503?4:profile.status===200?1:0);
   const active=await page.evaluate(()=>{
    const el=document.activeElement,box=el.getBoundingClientRect();
    const center=document.elementFromPoint(box.left+box.width/2,box.top+box.height/2);
    return [el.dataset.target||el.id,el.contains(center)];
   });
   if(profile.scroll){
    assert.equal(await page.evaluate(()=>window.scrollY),125);
    assert.equal(active[0],'campaign-content');
   }else assert.deepEqual(active,[retained?id:'campaign-query',true],JSON.stringify(profile));
   const notice=page.locator('#campaign-notice[data-retained]');
   assert.equal(await notice.count(),profile.status===503?1:0);
   if(profile.status===503){
    assert.deepEqual(await focused.boundingBox(),previousBox);
    const bounds=await notice.evaluate(el=>{
     const {left,right}=el.getBoundingClientRect();
     // Chromium 94 can reserve a stable gutter even with hidden scrollbars.
     return {left,right,width:document.documentElement.getBoundingClientRect().right};
    });
    assert.ok(bounds.left>=0&&bounds.right<=bounds.width,JSON.stringify({profile,bounds}));
    const small=await notice.evaluate(el=>el.hasAttribute('data-small'));
    const close=notice.getByRole('button',{name:'Закрыть сообщение о поиске'});
    assert.ok(await close.locator('[data-ui-icon=close] svg').isVisible());
    const reload=notice.getByRole('button',{name:'Повторить поиск'});
    assert.equal(await reload.locator('[data-ui-icon=refresh] svg').isVisible(),small);
    assert.equal(await reload.getByText('Повторить',{exact:true}).isVisible(),!small);
    for(const button of await notice.locator('button').elementHandles()){
     assert.ok(await button.evaluate(el=>{
      const box=el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(box.left+box.width/2,box.top+box.height/2));
     }),JSON.stringify(profile));
    }
    if(profile.index===1){
     await page.screenshot({path:join(output,'notice-'+profile.width+'-'+profile.height+'.png'),scale:'css'});
     await notice.locator('[data-campaign-action="dismiss-search-error"]').click();
     await settle(page);
     assert.deepEqual(await focused.boundingBox(),previousBox);
    }else{
     const retry=notice.getByRole('button',{name:'Повторить поиск'});
     const failedAgain=page.waitForResponse(item=>pendingRequest(item.request(),query));
     await retry.click();
     assert.equal((await failedAgain).status(),503);
     await page.locator('#campaign-people-results[aria-busy=false]').waitFor({state:'attached'});
     await settle(page);
     assert.equal(await retry.evaluate(el=>el===document.activeElement),true);
     await page.unrouteAll();
     await retry.press('Enter');
     await page.locator('#campaign-people-results[aria-busy=false]').waitFor({state:'attached'});
     await settle(page);
     assert.equal(await items.count(),1);
    }
    assert.equal(await notice.count(),0);
    assert.equal(await page.evaluate(()=>document.activeElement.dataset.target),id);
   }
   assert.equal(await input.inputValue(),query);
   assert.equal(store.read().revision,initial.revision);
   assert.deepEqual(errors,[]);
   return {profile,passed:true};
  }
  if(profile.leave)await page.locator('.campaign-sections [data-target="actions"]').press('Enter');
  if(profile.supersede){
   await input.fill('Картограф');
   await input.press('Enter');
   await page.getByRole('button',{name:'Открыть карточку Картограф Бета'}).waitFor();
  }
  release();
  assert.equal((await result).status(),profile.status);
  if(profile.leave){
   await page.locator('.campaign-sections [data-target=actions][aria-current=page]').waitFor();
   await settle(page);
   assert.equal(await page.locator(rows).count(),0);
   assert.equal(await page.locator('#campaign-notice [role=alert]').count(),0);
  }else{
   await page.locator('#campaign-people-results[aria-busy=false]').waitFor({state:'attached'});
   const after=await snapshot(page);
   if(mode!=='observe')assert.equal(await page.getByRole('button',{name:'Найти',exact:true}).isVisible(),true);
   assert.equal(await input.inputValue(),profile.supersede?'Картограф':query);
   assert.equal(after.focus,'campaign-query');
   if(profile.reset)assert.equal(after.names.length,originalCount);
   else if(profile.supersede)assert.deepEqual(after.names,['Открыть карточку Картограф Бета']);
   else if(profile.status===200)assert.deepEqual(after.names,['Открыть карточку Лоцман Гамма']);
   else if(profile.status===403)assert.equal(after.names.length,0);
   else if(mode!=='observe')assert.deepEqual(after.names,before.names);
  }
  assert.equal(store.read().revision,initial.revision);
  assert.deepEqual(store.read().context,initial.context);
  assert.deepEqual(errors,[]);
  return {profile,before,during};
 }finally{
  release?.();
  await page?.close();
  if(server.listening){server.closeAllConnections();await new Promise(ok=>server.close(ok));}
  store.close();
 }
}
mkdirSync(output,{recursive:true});
const engine=process.env.SKAZ_QA_ENGINE?{executablePath:process.env.SKAZ_QA_ENGINE}:{channel:'msedge'};
const nativeBars=process.env.SKAZ_QA_NATIVE_SCROLLBARS==='1';
const browser=await chromium.launch({...engine,ignoreDefaultArgs:nativeBars?['--hide-scrollbars']:[],args:process.env.SKAZ_QA_LARGE_TYPE==='1'?['--blink-settings=minimumFontSize=24']:[]});
try{
 const results=[];
 for(const profile of profiles){
  const report=await run(browser,profile);
  results.push(report);console.log(JSON.stringify(report));
 }
 writeFileSync(join(output,process.env.SKAZ_QA_ENGINE?'chromium.json':'edge.json'),JSON.stringify({browser:browser.version(),results},null,2)+String.fromCharCode(10));
}finally{await browser.close();}