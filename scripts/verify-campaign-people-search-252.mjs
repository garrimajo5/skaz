import {createRequire} from 'node:module';
import {resolve,join} from 'node:path';
import {mkdirSync,writeFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import assert from 'node:assert/strict';
import {createFieldFixture} from './field-fixture.mjs';
import {openStore} from '../server/store.mjs';
import {createApp} from '../server/app.mjs';

const [playwright,output,mode]=process.argv.slice(2);
if(!playwright||!output||(mode&&mode!=='observe')){
 throw new Error('Usage: node scripts/verify-campaign-people-search-252.mjs ABSOLUTE_PLAYWRIGHT_PACKAGE_JSON REPORT_DIR [observe]');
}
const {chromium}=createRequire(resolve(playwright))('playwright');
const source=createFieldFixture(), exported=source.exportActive(15);
source.close();
const profiles=[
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

async function run(browser,profile){
 const store=openStore(':memory:',{campaignPeople:true,coinWalletWrites:true});
 const command=fields=>({mutationId:randomUUID(),expectedRevision:store.read().revision,...fields});
 store.importActive(command({destination:'new-campaign',file:exported}));
 const {campaignId,sessionId}=store.read().context;
 for(const name of ['Архивариус Альфа','Картограф Бета','Лоцман Гамма','Наблюдатель Дельта']){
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
const browser=await chromium.launch({channel:'msedge'});
try{
 const results=[];
 for(const profile of profiles){
  const report=await run(browser,profile);
  results.push(report);console.log(JSON.stringify(report));
 }
 writeFileSync(join(output,'edge.json'),JSON.stringify({browser:browser.version(),results},null,2)+String.fromCharCode(10));
}finally{await browser.close();}