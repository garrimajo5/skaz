import {createRequire} from 'node:module';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {join,resolve} from 'node:path';
import {mkdirSync,writeFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import assert from 'node:assert/strict';

const [playwright,output,mode,...extra]=process.argv.slice(2);
if(!playwright||!output||(mode&&!['--large-type','--observe'].includes(mode))||extra.length){
 throw new Error('Usage: node scripts/verify-campaign-people-resource-252.mjs ABSOLUTE_PLAYWRIGHT_PACKAGE_JSON REPORT_DIR [--large-type|--observe]');
}
const largeType=mode==='--large-type';
const verify=mode!=='--observe';
const repo=fileURLToPath(new URL('../',import.meta.url));
const {chromium}=createRequire(resolve(playwright))('playwright');
const get=path=>import(pathToFileURL(join(repo,path)).href);
const {createFieldFixture}=await get('scripts/field-fixture.mjs');
const {openStore}=await get('server/store.mjs');
const {createApp}=await get('server/app.mjs');
const source=createFieldFixture();
const exported=source.exportActive(15);
source.close();
const sizes=largeType?[
 {width:700,height:212,theme:'coal',focus:'edit'},
 {width:320,height:568,theme:'atlas',focus:'back'}
]:[
 {width:1512,height:982,theme:'polar',focus:'edit'},
 {width:1180,height:820,theme:'coal',focus:'back'},
 {width:820,height:1180,theme:'atlas',focus:'back'},
 {width:390,height:844,theme:'polar',focus:'edit'}
];
const origin='http://127.0.0.1:4337';
const selectors={screen:'#campaign-screen',content:'#campaign-content',title:'#campaign-section-heading',
 back:'[data-campaign-action=people-back]',record:'.campaign-record',edit:'[data-campaign-action=edit]'};
const isCommand=r=>r.method()==='POST'&&r.url().endsWith('/api/resources/change');
const frames=page=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));

async function state(page,remember=false){
 return page.evaluate(({selectors,remember})=>{
  const nodes=Object.fromEntries(Object.entries(selectors).map(([name,value])=>[name,document.querySelector(value)]));
  if(remember)window.markedCampaign=nodes;
  const revision=document.querySelector('#sync-status')?.dataset.status;
  return {same:Object.fromEntries(Object.keys(nodes).map(name=>[name,window.markedCampaign[name]===nodes[name]])),
   name:nodes.title?.textContent,know:nodes.record?.textContent.trim(),status:revision,
   focus:document.activeElement?.dataset.campaignAction||document.activeElement?.tagName,
   editState:nodes.edit?.getAttribute('aria-disabled'),editMessage:nodes.edit?.title};
 },{selectors,remember});
}

async function scenario(browser,profile,outcome){
 const store=openStore(':memory:',{campaignPeople:true,coinWalletWrites:true});
 const command=fields=>({mutationId:randomUUID(),expectedRevision:store.read().revision,...fields});
 store.importActive(command({destination:'new-campaign',file:exported}));
 const {campaignId,sessionId}=store.read().context;
 const personId=randomUUID();
 store.saveCampaignPerson(command({campaignId,personId,operation:'create',data:{
  details:{name:'Вымышленный проводник',description:'Ждёт на учебной переправе.',relation:null},
  knowledge:{id:randomUUID(),kind:'known',text:'Знает безопасный путь к мосту.',sessionId}
 }}));
 const server=createApp(store);
 let context,releaseResult;
 try{
  await new Promise((ok,fail)=>{server.once('error',fail);server.listen(4337,'127.0.0.1',ok)});
  context=await browser.newContext({viewport:{width:profile.width,height:profile.height},hasTouch:!largeType&&profile.width<1000,forcedColors:largeType?'active':'none'});
  const page=await context.newPage();
  page.setDefaultTimeout(7500);
  await page.addInitScript(theme=>localStorage.setItem('skaz-theme',theme),profile.theme);
  await page.goto(origin+'/#campaign');
  await page.locator('#sync-status[data-status=ready]').waitFor();
  await page.locator('.campaign-sections [data-target=people]').press('Enter');
  const person=page.getByRole('button',{name:'Открыть карточку Вымышленный проводник'});
  await person.press('Enter');
  await page.locator(selectors.edit).waitFor();
  const original=store.read();
  const before=await state(page,true);

  const barrier=new Promise(resolve=>{releaseResult=resolve;});
  let posts=0;
  page.on('request',r=>{if(isCommand(r))posts++;});
  await page.route('**/api/resources/change',async route=>{
   await barrier;
   if(outcome==='denied')await route.fulfill({status:403,json:{error:'Вымышленный отказ по правам'}});
   else await route.continue();
  },{times:1});
  await page.locator('#workspace-health').press('Enter');
  await page.locator('#hp-value').fill('3');
  if(outcome==='conflict')store.update(command({state:{...original.state,hp:39},label:'Внешнее сохранение вымышленного героя'}));
  await Promise.all([page.waitForRequest(isCommand),page.locator('#apply-hp').press('Enter')]);
  await page.locator('dialog[open]').waitFor({state:'hidden'});
  await page.locator(selectors[profile.focus]).focus();
  await frames(page);
  const pending=await state(page);
  const answer=page.waitForResponse(r=>isCommand(r.request()));
  releaseResult();
  assert.equal((await answer).status(),outcome==='conflict'?409:outcome==='denied'?403:200);
  const status=outcome==='conflict'?'resource-conflict':outcome==='denied'?'denied':'ready';
  await page.locator('#sync-status[data-status='+status+']').waitFor();
  await frames(page);
  const settled=await state(page);
  await page.screenshot({path:join(output,String(profile.width)+'-'+outcome+'-settled.png'),scale:'css'});
  let afterLocalNavigation=null,afterReview=null;
  if(outcome!=='denied'){
   await page.locator(selectors.back).press('Enter');
   const search=page.locator('#campaign-query');
   await search.fill('проводник');
   await search.press('Enter');
   await person.press('Enter');
   await page.getByRole('heading',{name:'Вымышленный проводник',exact:true}).waitFor();
   afterLocalNavigation=await state(page);
   await page.screenshot({path:join(output,String(profile.width)+'-'+outcome+'-reopened.png'),scale:'css'});
  }
  if(verify){
   assert.equal(pending.focus,profile.focus==='back'?'people-back':'edit');
   assert.equal(pending.editState,'true');
   assert.match(pending.editMessage,/Дождись сохранения/);
   assert.ok(pending.same.title&&pending.same.record&&pending.same.edit);
   if(outcome==='denied'){
    assert.equal(settled.name,undefined);
    assert.equal(settled.know,undefined);
    assert.equal(settled.editState,undefined);
   }else{
    assert.equal(settled.focus,pending.focus);
    assert.ok(settled.same.title&&settled.same.record&&settled.same.edit);
    assert.match(afterLocalNavigation.know,/Знает безопасный путь/);
    const editor=page.locator(selectors.edit);
    if(outcome==='conflict'){
     assert.equal(settled.editState,'true');
     assert.equal(afterLocalNavigation.editState,'true');
     assert.match(settled.editMessage,/Сверить очередь/);
     assert.match(afterLocalNavigation.editMessage,/Сверить очередь/);
     await editor.press('Enter');
     assert.equal(await page.locator('dialog[open]').count(),0);
     await page.locator('#toast').filter({hasText:'Сверить очередь'}).waitFor();
     assert.equal(await editor.evaluate(button=>button===document.activeElement),true);
     await page.locator('#sync-status').click();
     await page.locator('#resource-review').click();
     await page.locator('#resource-review-accept').click();
     await page.locator('#sync-status[data-status=ready]').waitFor();
     await page.waitForFunction(()=>document.querySelector('[data-campaign-action=edit]')?.getAttribute('aria-disabled')==='false');
     afterReview=await state(page);
     assert.equal(afterReview.editState,'false');
     assert.equal(afterReview.editMessage,'');
    }else{
     assert.equal(settled.editState,'false');
     assert.equal(afterLocalNavigation.editState,'false');
    }
    await editor.press('Enter');
    await page.locator('dialog[open] #campaign-editor-title').waitFor();
    await page.keyboard.press('Escape');
   }
  }
  assert.equal(posts,1);
  assert.equal(store.read().state.hp,outcome==='conflict'?39:outcome==='denied'?40:37);
  return {profile,outcome,before,pending,settled,afterLocalNavigation,afterReview};
 }finally{
  releaseResult?.();
  await context?.close();
  if(server.listening){server.closeAllConnections();await new Promise(ok=>server.close(ok));}
  store.close();
 }
}

mkdirSync(output,{recursive:true});
const browser=await chromium.launch({channel:'msedge',args:largeType?['--blink-settings=minimumFontSize=24']:[]});
try{
 const results=[];
 for(const profile of sizes)for(const outcome of ['conflict','success','denied']){
  const result=await scenario(browser,profile,outcome);
  results.push(result);console.log(JSON.stringify(result));
 }
 writeFileSync(join(output,'edge.json'),JSON.stringify({browser:browser.version(),results},null,2)+String.fromCharCode(10));
}finally{await browser.close();}
