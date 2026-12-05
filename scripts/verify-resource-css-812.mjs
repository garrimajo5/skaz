import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {randomUUID} from 'node:crypto';
import {mkdirSync,writeFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
const [playwright,output,mode,...extra]=process.argv.slice(2);
if(!playwright||!output||(mode&&mode!=='--observe')||extra.length){
 throw new Error('Usage: node scripts/verify-resource-css-812.mjs ABSOLUTE_PLAYWRIGHT_PACKAGE_JSON REPORT_DIR [--observe]');
}
const repo=fileURLToPath(new URL('../',import.meta.url));
const require=createRequire(resolve(playwright));
const {chromium}=require('playwright');
const imported=async path=>import(pathToFileURL(join(repo,path)).href);
const {createFieldFixture}=await imported('scripts/field-fixture.mjs');
const {createApp}=await imported('server/app.mjs');
const origin='http://127.0.0.1:4337';
const size={width:1512,height:982};
const ready=page=>page.locator('#sync-status[data-status=ready]').waitFor();
const turn=page=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));

async function removeUnsupportedStyles(page){
 return page.evaluate(()=>{
  const removed={has:0,container:0};
  const scan=group=>{
   for(let index=group.cssRules.length-1;index>=0;index--){
    const rule=group.cssRules[index];
    if(rule.cssText.startsWith('@container ')){
     group.deleteRule(index);removed.container++;
    }else if(rule.selectorText?.includes(':has(')){
     group.deleteRule(index);removed.has++;
    }else if(rule.cssRules&&typeof rule.deleteRule==='function')scan(rule);
   }
  };
  for(const sheet of document.styleSheets)scan(sheet);
  return removed;
 });
}

async function run(browser,theme,legacy){
 const store=createFieldFixture();
 const seed=store.read();
 store.update({state:{...seed.state,slots:{...seed.state.slots,1:1,2:0},concentration:'Вымышленная концентрация'},
  label:'Состояние синтетического персонажа',expectedRevision:seed.revision,mutationId:randomUUID()});
 const server=createApp(store);
 let context,releaseSpend;
 try{
  await new Promise((ok,fail)=>{server.once('error',fail);server.listen(4337,'127.0.0.1',ok)});
  context=await browser.newContext({viewport:size});
  const page=await context.newPage();
  page.setDefaultTimeout(7500);
  await page.addInitScript(theme=>localStorage.setItem('skaz-theme',theme),theme);
  await page.goto(origin+'/#play');
  await ready(page);
  await page.locator('#play-battle-toggle').click();
  const removed=legacy?await removeUnsupportedStyles(page):null;
  if(legacy){assert.ok(removed.has>0);assert.ok(removed.container>0);}
  const toggle=page.locator('#play-resource-toggle');
  const list=page.locator('#quick-resource-list');
  const exhausted=list.locator('[data-resource-key=slot2]');
  const reveal=page.locator('#quick-filter-exhausted');
  const concentration=page.locator('#play-quick-slot .concentration-question');
  const initial={
   compact:await list.isVisible(),
   emptyVisible:await exhausted.isVisible(),
   expanded:await toggle.getAttribute('aria-expanded')
  };
  await reveal.press('Enter');
  const shown=await exhausted.isVisible();
  await reveal.press('Enter');
  await page.locator('#workspace-health').focus();
  const rehidden=!(await exhausted.isVisible());
  await toggle.press('Enter');
  await turn(page);
  const closed={
   listVisible:await list.isVisible(),
   expanded:await toggle.getAttribute('aria-expanded'),
   focus:await toggle.evaluate(el=>el===document.activeElement)
  };
  await page.screenshot({path:join(output,theme+'-'+(legacy?'limited':'normal')+'-collapsed.png'),scale:'css'});
  await page.setViewportSize({width:820,height:1180});
  await turn(page);
  const responsive={toggleVisible:await toggle.isVisible(),listVisible:await list.isVisible()};
  await page.setViewportSize(size);
  await turn(page);
  await page.locator('#workspace-health').click();
  await page.locator('#hp-value').fill('3');
  await page.locator('#apply-hp').press('Enter');
  await ready(page);
  await concentration.waitFor();
  const duringCheck={concentrationVisible:await concentration.isVisible(),listVisible:await list.isVisible()};
  await concentration.locator('[data-concentration-answer="pass"]').press('Enter');
  await ready(page);
  const closedAfterCheck=!(await list.isVisible());
  await toggle.press('Enter');
  const opened={listVisible:await list.isVisible(),expanded:await toggle.getAttribute('aria-expanded')};
  const lastSlot=list.locator('[data-resource-key=slot1]');
  const spendUrl='**/api/resources/change';
  const spendGate=new Promise(resolve=>{releaseSpend=resolve;});
  await page.route(spendUrl,async route=>{
   await spendGate;
   await route.continue();
  },{times:1});
  await Promise.all([
   page.waitForRequest(request=>request.method()==='POST'&&request.url().endsWith('/api/resources/change')),
   lastSlot.locator('button[data-delta="-1"]').press('Enter')
  ]);
  await page.locator('#workspace-health').focus();
  await turn(page);
  const awaiting={
   visible:await lastSlot.isVisible(),
   marked:await lastSlot.locator('.tracker-pending').count()===1,
   balance:await lastSlot.locator('.tracker-current').textContent()
  };
  assert.equal(store.read().state.slots[1],1);
  releaseSpend();
  await ready(page);
  await turn(page);
  const settledHidden=!(await lastSlot.isVisible());
  if(mode!=='--observe'){
   assert.deepEqual(initial,{compact:true,emptyVisible:false,expanded:'true'});
   assert.equal(shown,true);
   assert.equal(rehidden,true);
   assert.deepEqual(closed,{listVisible:false,expanded:'false',focus:true});
   assert.deepEqual(responsive,{toggleVisible:true,listVisible:false});
   assert.deepEqual(duringCheck,{concentrationVisible:true,listVisible:false});
   assert.equal(closedAfterCheck,true);
   assert.deepEqual(opened,{listVisible:true,expanded:'true'});
   assert.deepEqual(awaiting,{visible:true,marked:true,balance:'0'});
   assert.equal(settledHidden,true);
  }
  assert.equal(store.read().state.hp,37);
  assert.equal(store.read().state.slots[1],0);
  assert.equal(store.read().state.concentration,'Вымышленная концентрация');
  return {theme,legacy,removed,initial,shown,rehidden,closed,responsive,duringCheck,closedAfterCheck,opened,awaiting,settledHidden};
 }finally{
  releaseSpend?.();
  await context?.close();
  if(server.listening){server.closeAllConnections();await new Promise(ok=>server.close(ok));}
  store.close();
 }
}

mkdirSync(output,{recursive:true});
const browser=await chromium.launch({channel:'msedge'});
try{
 const results=[];
 for(const theme of ['polar','coal','atlas'])for(const legacy of [false,true]){
  const result=await run(browser,theme,legacy);
  console.log(JSON.stringify(result));
  results.push(result);
 }
 writeFileSync(join(output,'edge.json'),JSON.stringify({browser:browser.version(),results},null,2)+'\n');
}finally{await browser.close();}
