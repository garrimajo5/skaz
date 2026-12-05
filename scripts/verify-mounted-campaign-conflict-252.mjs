import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {randomUUID} from 'node:crypto';
import {mkdirSync,writeFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
const [playwright,output,mode,...extra]=process.argv.slice(2);
if(!playwright||!output||(mode&&!['--large-type','--success','--denied','--denied-after-conflict'].includes(mode))||extra.length){
 throw new Error('Usage: node scripts/verify-mounted-campaign-conflict-252.mjs ABSOLUTE_PLAYWRIGHT_PACKAGE_JSON REPORT_DIR [--large-type|--success|--denied|--denied-after-conflict]');
}
const largeType=mode==='--large-type';
const success=mode==='--success';
const denied=mode==='--denied';
const denyAfterConflict=mode==='--denied-after-conflict';
const repo=fileURLToPath(new URL('../',import.meta.url));
const require=createRequire(resolve(playwright));
const {chromium}=require('playwright');
const imported=async path=>import(pathToFileURL(join(repo,path)).href);
const {createFieldFixture}=await imported('scripts/field-fixture.mjs');
const {createApp}=await imported('server/app.mjs');
const origin='http://127.0.0.1:4337';
const sizes=largeType?[
 {width:320,height:568,theme:'atlas'},
 {width:700,height:212,theme:'coal'},
]:[
 {width:390,height:844,theme:'polar'},
 {width:820,height:1180,theme:'atlas'},
 {width:1180,height:820,theme:'coal'},
];
const profiles=(denied||denyAfterConflict?['map']:['map','quests','journal']).flatMap(route=>sizes.map(size=>({...size,route})));
const routes={
 map:{data:'/api/places',base:'#campaign-map',view:'#map-results',item:'.map-list-place',draft:'#map-search input[name=q]',selected:'#selected-place-title',picker:'.map-list-place',action:'#new-place',result:'Вымышленное место 2'},
 quests:{data:'/api/quests',base:'.workspace-prepare',view:'#personal-quest-results',item:'.personal-quest-card',draft:'#personal-quest-search input[name=q]',selected:'.personal-quest-card h3',action:'#create-personal-quest',result:'Вымышленное задание 2'},
 journal:{data:'/api/proposals',base:'.session-events',view:'#proposal-results',item:'#proposal-results article',draft:'#proposal-filter',selected:'#proposal-results article summary',picker:'#proposal-results article summary',action:'#new-proposal',result:'Учебный костёр'},
};
const ready=page=>page.locator('#sync-status[data-status=ready]').waitFor();
const turn=page=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));

async function state(page,selectors,initial){
 return page.evaluate(({selectors,initial})=>{
  const nodes=Object.fromEntries(['base','view','item','draft','selected','action'].map(name=>[name,document.querySelector(selectors[name])]));
  if(initial)window.campaignConflictNodes=nodes;
  const boxes=Object.fromEntries(Object.entries(nodes).map(([name,element])=>{
   const box=element?.getBoundingClientRect();
   return [name,box?[box.x,box.y,box.width,box.height]:null];
  }));
  const {draft,selected,action}=nodes;
  return {boxes,same:Object.fromEntries(Object.entries(nodes).map(([name,node])=>[name,Boolean(node&&node===window.campaignConflictNodes[name])])),
   focus:document.activeElement===draft,value:draft?.value,selection:draft?.type==='search'?[draft.selectionStart,draft.selectionEnd]:null,
   selected:selected?.textContent?.trim(),open:Boolean(selected?.closest('details')?.open),scrollY,locked:action?.disabled};
 },{selectors,initial});
}

async function run(browser,profile){
 const store=createFieldFixture();
 const seed=store.read();
 store.createProposal({...seed.context,mutationId:randomUUID(),expectedRevision:seed.revision,proposalId:randomUUID(),
  source:{kind:'manual-text',speaker:'Проводник',text:'Вымышленный дым над перевалом',offsetMs:60000},
  suggestion:{kind:'journal',title:'Учебный костёр',text:'Вымышленная запись для проверки'}});
 const server=createApp(store);
 const selectors=routes[profile.route];
 let context,finish;
 try{
  await new Promise((ok,fail)=>{server.once('error',fail);server.listen(4337,'127.0.0.1',ok)});
  context=await browser.newContext({viewport:{width:profile.width,height:profile.height},hasTouch:!largeType&&profile.width<1000,forcedColors:largeType?'active':'none'});
  const page=await context.newPage();
  page.setDefaultTimeout(7500);
  await page.addInitScript(theme=>localStorage.setItem('skaz-theme',theme),profile.theme);
  await page.goto(origin+'/#'+profile.route);
  await ready(page);
  await page.locator(selectors.item).first().waitFor();
  if(selectors.picker)await page.locator(selectors.picker).first().press('Enter');
  const response=page.waitForResponse(r=>r.request().method()==='POST'&&r.url().endsWith('/api/resources/change'));
  let started;
  const sent=new Promise(resolve=>{started=resolve;});
  const barrier=new Promise(resolve=>{finish=resolve;});
  let attempts=0;
  await page.route('**/api/resources/change',async route=>{
   attempts++;
   if(denied||(denyAfterConflict&&attempts>1)){
    started();
    await barrier;
    await route.fulfill({status:403,json:{error:'Вымышленный отказ доступа'}});
    return;
   }
   const result=await route.fetch();
   started();
   await barrier;
   await route.fulfill({response:result});
  });
  const commands=[];
  page.on('request',req=>{if(req.method()==='POST')commands.push(req.url());});
  const original=store.read();
  await page.locator('#workspace-health').click();
  await page.locator('#hp-value').fill('3');
  assert.match(await page.locator('#hp-preview').textContent(),/40 → 37/);
  if(!success&&!denied)store.update({state:{...original.state,hp:39},label:'Внешнее сохранение вымышленного героя',mutationId:randomUUID(),expectedRevision:original.revision});
  await page.locator('#apply-hp').press('Enter');
  await sent;
  await page.locator('dialog[open]').waitFor({state:'hidden'});
  const draft=page.locator(selectors.draft);
  if(profile.route==='journal')await draft.focus();
  else{
   await draft.fill('Черновик поля');
   await draft.evaluate(el=>el.setSelectionRange(2,7));
  }
  await turn(page);
  const pending=await state(page,selectors,true);
  assert.equal(pending.focus,true);
  assert.ok(pending.selected);
  await page.screenshot({path:join(output,profile.route+'-'+profile.width+'-pending.png'),scale:'css'});
  const refreshed=success?page.waitForResponse(r=>r.request().method()==='GET'&&r.url().endsWith(selectors.data)):null;
  finish();
  assert.equal((await response).status(),denied?403:success?200:409);
  if(denied){
   await page.locator('#sync-status[data-status=denied]').waitFor();
   await page.locator(selectors.item).first().waitFor({state:'detached'});
   const blocked=await state(page,selectors,false);
   assert.equal(blocked.selected,undefined);
   assert.equal(store.read().revision,original.revision);
   assert.equal(store.read().state.hp,40);
   assert.equal(commands.length,1);
   return {profile,pending,conflict:blocked,revision:original.revision,commands};
  }
  if(success){
   await ready(page);
   assert.equal((await refreshed).status(),200);
  }else await page.locator('#sync-status[data-status=resource-conflict]').waitFor();
  await turn(page);
  const conflict=await state(page,selectors,false);
  assert.deepEqual(conflict.boxes,pending.boxes);
  assert.ok(Object.values(conflict.same).every(Boolean),JSON.stringify(conflict));
  assert.equal(conflict.focus,true);
  assert.equal(conflict.value,pending.value);
  assert.deepEqual(conflict.selection,pending.selection);
  assert.equal(conflict.selected,pending.selected);
  assert.equal(conflict.open,pending.open);
  assert.equal(conflict.scrollY,pending.scrollY);
  assert.equal(conflict.locked,!success);
  await page.screenshot({path:join(output,profile.route+'-'+profile.width+(success?'-ready.png':'-conflict.png')),scale:'css'});
  if(denyAfterConflict){
   await page.locator('#sync-status').click();
   const replay=page.waitForResponse(r=>r.request().method()==='POST'&&r.url().endsWith('/api/resources/change'));
   await page.locator('#resource-send').click();
   assert.equal((await replay).status(),403);
   await page.locator('#sync-status[data-status=denied]').waitFor();
   await page.locator(selectors.item).first().waitFor({state:'detached'});
   const blocked=await state(page,selectors,false);
   assert.equal(blocked.selected,undefined);
   assert.equal(store.read().revision,original.revision+1);
   assert.equal(store.read().state.hp,39);
   assert.equal(commands.length,2);
   return {profile,pending,conflict:blocked,revision:original.revision+1,commands};
  }
  if(!success){
   await page.locator(selectors.action).evaluate(button=>button.click());
   assert.equal(await page.locator('dialog[open]').count(),0);
   if(profile.route!=='journal'){
    await draft.fill(selectors.result);
    await draft.press('Enter');
    assert.match(await page.locator(selectors.view).textContent(),new RegExp(selectors.result));
   }
   await page.locator('#sync-status').click();
   await page.locator('#resource-review').click();
   await page.locator('#resource-review-accept').click();
   await ready(page);
   await page.locator(selectors.item).first().waitFor();
  }
  const final=store.read();
  assert.equal(final.revision,original.revision+1);
  assert.deepEqual(final.context,original.context);
  assert.equal(final.state.hp,success?37:39);
  assert.equal(commands.length,1);
  return {profile,pending,conflict,revision:final.revision,commands};
 }finally{
  finish?.();
  await context?.close();
  if(server.listening){server.closeAllConnections();await new Promise(ok=>server.close(ok));}
  store.close();
 }
}

mkdirSync(output,{recursive:true});
const browser=await chromium.launch({channel:'msedge',args:largeType?['--blink-settings=minimumFontSize=24']:[]});
try{
 const results=[];
 for(const profile of profiles){
  const result=await run(browser,profile);
  results.push(result);
  console.log(profile.route,profile.width,JSON.stringify({same:result.conflict.same,focused:result.conflict.focus,selected:result.conflict.selected,locked:result.conflict.locked}));
 }
 writeFileSync(join(output,'edge.json'),JSON.stringify({browser:browser.version(),results},null,2)+'\n');
}finally{await browser.close();}
