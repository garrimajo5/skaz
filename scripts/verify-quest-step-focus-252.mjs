import {createRequire} from 'node:module';
import {join,resolve} from 'node:path';
import {mkdirSync,writeFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import assert from 'node:assert/strict';
import {createFieldFixture} from './field-fixture.mjs';
import {openStore} from '../server/store.mjs';
import {createApp} from '../server/app.mjs';

const [playwright,output,mode]=process.argv.slice(2);
if(!playwright||!output||(mode&&mode!=='observe')){
 throw new Error('Usage: node scripts/verify-quest-step-focus-252.mjs ABSOLUTE_PLAYWRIGHT_PACKAGE_JSON REPORT_DIR [observe]');
}
const {chromium}=createRequire(resolve(playwright))('playwright');
const source=createFieldFixture(), exported=source.exportActive(15);
source.close();
const profiles=[
 {width:1512,height:982,theme:'polar',status:200,move:'search'},
 {width:820,height:1180,theme:'coal',status:200,move:'stay',background:true},
 {width:390,height:844,theme:'atlas',status:503,move:'search'},
 {width:390,height:844,theme:'coal',status:200,move:'leave'}
];
const search='#personal-quest-search input[name=q]';
const settle=page=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
const posted=req=>req.method()==='POST'&&new URL(req.url()).pathname==='/api/quests';
const focus=page=>page.evaluate(()=>({id:document.activeElement?.id,tag:document.activeElement?.tagName,
 input:document.activeElement===document.querySelector('#personal-quest-search input[name=q]'),
 step:document.activeElement?.hasAttribute('data-personal-step')??false,
 stepChecked:[...document.querySelectorAll('[data-personal-step]')].find(el=>el.dataset.personalStep===window.qaQuestStep)?.checked,
 paneSame:window.qaQuestSearch===document.querySelector('#personal-quest-search input[name=q]'),
 draft:document.querySelector('#personal-quest-search input[name=q]')?.value,
}));

async function scenario(browser,profile){
 const store=openStore(':memory:',{campaignPeople:true,coinWalletWrites:true});
 const command=fields=>({mutationId:randomUUID(),expectedRevision:store.read().revision,...fields});
 store.importActive(command({destination:'new-campaign',file:exported}));
 const questId=randomUUID(),stepId=randomUUID();
 store.saveQuest(command({campaignId:store.read().context.campaignId,questId,operation:'create',quest:{title:'Найти учебную карту',description:'Вымышленное задание для проверки.',status:'active',steps:[{id:stepId,title:'Осмотреть переправу',done:false}]}}));
 const initial=store.read(),server=createApp(store);
 let release,releaseBackground,page;
 try{
  await new Promise((ok,fail)=>{server.once('error',fail);server.listen(4337,'127.0.0.1',ok)});
  page=await browser.newPage({viewport:{width:profile.width,height:profile.height},hasTouch:profile.width<1000});
  page.setDefaultTimeout(7500);
  const errors=[],commands=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.addInitScript(theme=>localStorage.setItem('skaz-theme',theme),profile.theme);
  await page.goto('http://127.0.0.1:4337/#quests');
  await page.locator('#sync-status[data-status=ready]').waitFor();
  const step=page.getByRole('checkbox',{name:'Осмотреть переправу'}),input=page.locator(search);
  await step.waitFor();
  await input.evaluate((node,id)=>{window.qaQuestSearch=node;window.qaQuestStep=id;},stepId);
  const gate=new Promise(resolve=>{release=resolve;});
  let admitted;
  const waiting=new Promise(resolve=>{admitted=resolve;});
  const backgroundGate=new Promise(resolve=>{releaseBackground=resolve;});
  let backgroundReady,firstRead=profile.background;
  const waitingForBackground=new Promise(resolve=>{backgroundReady=resolve;});
  await page.route('**/api/quests',async route=>{
   if(!posted(route.request())){
    if(!firstRead)return route.continue();
    firstRead=false;
    const upstream=await route.fetch();
    backgroundReady();
    await backgroundGate;
    return route.fulfill({response:upstream});
   }
   commands.push(route.request().postDataJSON());admitted();
   if(profile.status===200){
    const upstream=await route.fetch();
    await gate;await route.fulfill({response:upstream});
   }else{
    await gate;await route.fulfill({status:503,json:{error:'Вымышленный отказ'}});
   }
  });
  if(profile.background){
   await page.evaluate(()=>SkazQuests.updateResources(document.querySelector('#main .workspace-content'),true));
   await waitingForBackground;
  }
  const result=page.waitForResponse(item=>posted(item.request()));
  await step.press('Space');await waiting;
  if(profile.background){
   const oldRead=page.waitForResponse(item=>item.request().method()==='GET'&&new URL(item.url()).pathname==='/api/quests');
   releaseBackground();
   assert.equal((await oldRead).status(),200);
  }
  await settle(page);
  const pending=await focus(page);
  if(profile.move==='stay'&&mode!=='observe')await step.press('Space');
  if(profile.move==='search'){
   await input.fill('Учебный черновик');
   await input.press('Home');await page.keyboard.press('Shift+End');
  }else if(profile.move==='leave'){
   await page.locator('nav:visible [data-page=library]:visible').first().press('Enter');
  }
  release();assert.equal((await result).status(),profile.status);
  if(profile.move!=='leave')await step.waitFor({state:'attached'});
  if(profile.status===200)await page.locator('#sync-status[data-status=ready]').waitFor();
  else await page.locator('#sync-status[data-status=pending]').waitFor();
  if(profile.status===200&&profile.move!=='leave'){
   await page.waitForFunction(()=>document.querySelector('#personal-quest-results')?.getAttribute('aria-busy')==='false');
   if(mode!=='observe')await page.waitForFunction(id=>[...document.querySelectorAll('[data-personal-step]')].some(el=>el.dataset.personalStep===id&&el.checked),stepId);
  }
  await settle(page);
  const after=await focus(page);
  if(profile.width===1512)await page.screenshot({path:join(output,'wide-quest-focus.png'),scale:'css'});
  if(mode!=='observe'){
   assert.equal(pending.step,true);
   if(profile.move==='search'){
    assert.equal(after.input,true);
    assert.equal(after.paneSame,true);
    assert.equal(after.draft,'Учебный черновик');
    assert.equal(await input.evaluate(node=>node.selectionEnd-node.selectionStart),after.draft.length);
   }else if(profile.move==='stay')assert.equal(after.step,true);
   else assert.match(page.url(),/#library$/);
  }
  assert.equal(commands.length,1);
  assert.equal(store.read().revision,initial.revision+(profile.status===200?1:0));
  assert.deepEqual(store.read().context,initial.context);
  assert.equal(store.quests().quests.find(quest=>quest.id===questId).steps[0].done,profile.status===200);
  assert.deepEqual(errors,[]);
  return {profile,pending,after,commandDone:commands[0]?.quest?.steps[0]?.done,serverDone:store.quests().quests.find(quest=>quest.id===questId)?.steps[0]?.done};
 }finally{
  release?.();
  releaseBackground?.();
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
  const report=await scenario(browser,profile);
  results.push(report);console.log(JSON.stringify(report));
 }
 writeFileSync(join(output,'edge.json'),JSON.stringify({browser:browser.version(),results},null,2)+String.fromCharCode(10));
}finally{await browser.close();}