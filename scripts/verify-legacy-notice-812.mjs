import {createRequire} from 'node:module';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {join,resolve} from 'node:path';
import {mkdirSync,writeFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import assert from 'node:assert/strict';

const [playwright,output,observation,...extra]=process.argv.slice(2);
if(!playwright||!output||(observation&&observation!=='--observe')||extra.length){
 throw new Error('Usage: node scripts/verify-legacy-notice-812.mjs ABSOLUTE_PLAYWRIGHT_PACKAGE_JSON REPORT_DIR [--observe]');
}
const mode=observation==='--observe'?'observe':'verify';
const repo=fileURLToPath(new URL('../',import.meta.url));
const {chromium}=createRequire(resolve(playwright))('playwright');
const get=path=>import(pathToFileURL(join(repo,path)).href);
const {createFieldFixture}=await get('scripts/field-fixture.mjs');
const {openStore}=await get('server/store.mjs');
const {createApp}=await get('server/app.mjs');
const source=createFieldFixture();
const exported=source.exportActive(15);
source.close();
const origin='http://127.0.0.1:4337';
const profiles=[
 {width:1512,height:982,theme:'polar',route:'play'},
 {width:700,height:212,theme:'polar',route:'play'},
 {width:390,height:844,theme:'atlas',route:'spells'},
 {width:820,height:1180,theme:'coal',route:'inventory'},
 {width:390,height:844,theme:'atlas',route:'campaign'},
 {width:520,height:240,theme:'coal',route:'campaign'},
 {width:820,height:1180,theme:'coal',route:'library'},
];
const resource=request=>request.method()==='POST'&&request.url().endsWith('/api/resources/change');

async function scenario(browser,profile,legacy){
 const store=openStore(':memory:',{campaignPeople:true,coinWalletWrites:true});
 store.importActive({mutationId:randomUUID(),expectedRevision:store.read().revision,destination:'new-campaign',file:exported});
 const server=createApp(store);
 let context;
 try{
  await new Promise((ok,fail)=>{server.once('error',fail);server.listen(4337,'127.0.0.1',ok)});
  context=await browser.newContext({viewport:{width:profile.width,height:profile.height},hasTouch:profile.width<1000});
  const page=await context.newPage();
  page.setDefaultTimeout(7500);
  await page.addInitScript(({theme,legacy})=>{
   localStorage.setItem('skaz-theme',theme);
   if(legacy){
    const original=Element.prototype.matches;
    Element.prototype.matches=function(selector){
     if(typeof selector==='string'&&selector.includes(':has(')){
      window.qaRejectedMatches=(window.qaRejectedMatches||0)+1;
      throw new DOMException('Unsupported :has() in Element.matches','SyntaxError');
     }
     return original.call(this,selector);
    };
   }
  },{theme:profile.theme,legacy});
  const errors=[],commands=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('request',req=>{if(resource(req))commands.push(req.postDataJSON());});
  // Remove modern viewport declarations before parsing so the preceding fallbacks survive.
  if(legacy)await page.route('**/*.css',async route=>{
   const response=await route.fetch();
   const body=(await response.text()).replace(/(^|[;{]\s*)[\w-]+\s*:[^;{}]*\d+dvh\b[^;{}]*;?/gm,'$1');
   await route.fulfill({response,body});
  });
  await page.goto(origin+'/#'+profile.route);
  try{await page.locator('#sync-status[data-status=ready]').waitFor({timeout:legacy&&mode!=='verify'?2800:7500});}
  catch(error){
   const rejectedMatches=await page.evaluate(()=>window.qaRejectedMatches||0);
   if(mode==='verify'||!legacy||rejectedMatches===0)throw error;
   const status=await page.locator('#sync-status').getAttribute('data-status');
   await page.screenshot({path:join(output,profile.route+'-limited-unavailable.png'),scale:'css'});
   return {profile,legacy,errors,rejectedMatches,status,commands:commands.length,hp:store.read().state.hp,revisions:0};
  }
   if(legacy){
    await page.evaluate(()=>{
     const strip=group=>{
      for(let index=group.cssRules.length-1;index>=0;index--){
       const rule=group.cssRules[index];
       if(rule.cssText.startsWith('@container ')||rule.selectorText?.includes(':has('))group.deleteRule(index);
       else if(rule.cssRules&&typeof rule.deleteRule==='function')strip(rule);
       else rule.style?.removeProperty('translate');
      }
     };
     for(const sheet of document.styleSheets)strip(sheet);
    });
   }
   const stable=page=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
   const observe=page=>page.evaluate(()=>{
    const selectors=['#session-menu-trigger','#workspace-health','#workspace-wallet','#play-battle-toggle','#play-next-round',':is(.sidebar nav,.bottomnav) button[data-page="spells"][aria-current="page"]','.book-filters summary','#inventory-add-item'];
    const targets=selectors.flatMap(selector=>[...document.querySelectorAll(selector)]).filter(el=>el.getClientRects().length);
    const hit=el=>{
     const {x,y,width,height}=el.getBoundingClientRect();
     const center=document.elementFromPoint(x+width/2,y+height/2);
     return width>0&&height>0&&Boolean(center&&el.contains(center));
    };
    const toast=document.getElementById('toast'),undo=document.getElementById('undo');
    const box=toast.getBoundingClientRect(),control=undo?.getBoundingClientRect();
    const spill=control?control.top<0||control.bottom>innerHeight||control.left<0||control.right>innerWidth:null;
    return {hits:targets.map(el=>[el.id||el.dataset.page||el.className,hit(el)]),pointer:getComputedStyle(toast).pointerEvents,
     floating:Math.round(box.top),transform:getComputedStyle(toast).transform,
     toastWidth:Math.round(box.width),undoAccessible:Boolean(undo&&hit(undo)&&!spill),undoWidth:control?Math.round(control.width):null};
   });
   await stable(page);
   const before=await observe(page);

  const original=store.read();
  await page.locator('#workspace-health').press('Enter');
  await page.locator('#hp-value').fill('3');
  const first=page.waitForResponse(r=>resource(r.request()));
  await page.locator('#apply-hp').press('Enter');
  assert.equal((await first).status(),200);
  await page.locator('#sync-status[data-status=ready]').waitFor();
  const mid=store.read();
  assert.equal(mid.state.hp,37);
  const action=page.locator('#toast #undo');
  await action.waitFor();
  await stable(page);
  const during=await observe(page);
  const blocked=before.hits.filter(([id,hit])=>hit&&during.hits.some(([afterId,now])=>afterId===id&&!now)).map(([id])=>id);
  await page.screenshot({path:join(output,profile.route+'-'+profile.width+'x'+profile.height+'-'+(legacy?'limited':'normal')+'.png'),scale:'css'});
  if(mode==='verify'){
   if(profile.route==='spells'){
    for(const sample of [before,during])assert.ok(sample.hits.some(([id,hit])=>id==='spells'&&hit),'Magic must be reachable');
   }
   assert.equal(during.pointer,'none');
   assert.equal(during.undoAccessible,true);
   if(profile.route!=='campaign')assert.ok(during.floating<profile.height/2);
   assert.ok(during.undoWidth>=44);
   assert.deepEqual(blocked,[]);
   const second=page.waitForResponse(item=>resource(item.request()));
   if(profile.width<1000)await action.tap();else await action.press('Enter');
   assert.equal((await second).status(),200);
   await page.locator('#sync-status[data-status=ready]').waitFor();
   assert.equal(store.read().state.hp,original.state.hp);
   assert.equal(store.read().revision,original.revision+2);
   assert.deepEqual(store.read().context,original.context);
   assert.equal(commands.length,2);
   assert.deepEqual(errors,[]);
  }
  return {profile,legacy,during,blocked};
 }finally{
  await context?.close();
  if(server.listening){server.closeAllConnections();await new Promise(ok=>server.close(ok));}
  store.close();
 }
}

mkdirSync(output,{recursive:true});
const browser=await chromium.launch({channel:'msedge'});
try{
 const results=[];
 for(const profile of profiles)for(const legacy of [false,true]){
  const result=await scenario(browser,profile,legacy);
  results.push(result);console.log(JSON.stringify(result));
 }
 writeFileSync(join(output,'edge.json'),JSON.stringify({browser:browser.version(),results},null,2)+String.fromCharCode(10));
}finally{await browser.close();}
