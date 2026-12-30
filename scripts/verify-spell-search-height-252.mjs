import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createFieldFixture} from './field-fixture.mjs';
import {frame,resizeVisibleArea} from './summon-viewport-252.mjs';
import {createApp} from '../server/app.mjs';

const [pkg,...args]=process.argv.slice(2);
const rotate=args.includes('--rotate');
const supersede=args.includes('--supersede');
const feedback=args.includes('--feedback');
const [mode,...extra]=args.filter(arg=>arg!=='--rotate'&&arg!=='--supersede'&&arg!=='--feedback');
if(!pkg||feedback&&supersede||extra.length||mode&&mode!=='--large-type'){
 throw Error('Usage: node scripts/verify-spell-search-height-252.mjs PLAYWRIGHT_PACKAGE_JSON [--large-type] [--rotate] [--supersede|--feedback]');
}
const {chromium}=createRequire(resolve(pkg))('playwright');
const origin='http://127.0.0.1:4337';
const profiles=[
 // Width, height, visible height with keyboard, theme
 [744,1133,585,'atlas'],[1133,744,350,'atlas'],[820,1180,590,'polar'],[1180,820,378,'coal'],
 [320,568,255,'coal'],[568,320,172,'polar'],[390,844,420,'atlas']
];

function readable(el){
 const r=el.getBoundingClientRect();
 return r.width>0&&r.height>0&&r.left>=0&&r.right<=innerWidth&&
  [2,r.height/2,r.height-2].every(y=>el.contains(document.elementFromPoint(r.left+r.width/2,r.top+y)));
}

async function checkFeedback(page,field,matches,query,visibleHeight,label){
 const unavailable=query==='огн';
 await page.route(matches,route=>route.fulfill(unavailable
  ?{status:503,body:''}:{status:200,json:{entries:[]}}),{times:1});
 await field.fill(query);
 await resizeVisibleArea(page,visibleHeight,12);
 await field.press('Enter');
 const status=page.locator('#play-search-status');
 await status.filter({hasText:unavailable?'Поиск недоступен':'Ничего не найдено'}).waitFor();
 assert.equal(await status.innerText(),unavailable?'Поиск недоступен. Повтори запрос.':'Ничего не найдено. Измени название.',label);
 const submit=page.locator('#play-search-form button');
 // Cover the transition between compact and full layout without closing the keyboard.
 for(const h of new Set([visibleHeight,140,155,240,270])){
  await resizeVisibleArea(page,h,12);
  for(const node of [field,submit,status]){
   const box=await node.boundingBox();
   const why=JSON.stringify({label,h,box});
   assert.ok(box&&box.y>=11&&box.y+box.height<=h+13,why);
   assert.ok(await node.evaluate(readable),why);
   if(node!==status)assert.ok(box.height>=44&&box.width>=44,why);
  }
  assert.equal(await field.inputValue(),query,label);
 }
 await field.focus();
}

async function check(browser,store,[width,height,visibleHeight,theme],query,late){
 const page=await browser.newPage({viewport:{width,height},hasTouch:true});
 const gate=Promise.withResolvers();
 const old=Promise.withResolvers();
 const label=[width,height,theme,query,late?'after':'before'].join(' ');
 page.setDefaultTimeout(6000);
 try{
  await page.addInitScript(t=>localStorage.setItem('skaz-theme',t),theme);
  await page.goto(origin+'/#spells');
  await page.locator('#sync-status[data-state=ready]').waitFor();
  const before=store.read().revision;
  await page.locator('#book-add-spell').tap();
  const field=page.locator('#play-search-query');
  const results=page.locator('[data-play-search-result]');
  const matches=url=>url.pathname==='/api/catalog'&&url.searchParams.get('q')===query;
  if(feedback)await checkFeedback(page,field,matches,query,visibleHeight,label);
  // Delay the first response until the replacement row has focus. A reopened
  // dialog can use exactly the same query, so compare row identity as well.
  const reopen=rotate&&late;
  let first;
  if(supersede){
   const initial=late?query:query==='огн'?'Тишина':'огн';
   const previous=url=>url.pathname==='/api/catalog'&&url.searchParams.get('q')===initial;
   await page.route(previous,async route=>{
    await old.promise;
    if(late)await route.fulfill({status:503,body:''});
    else await route.continue();
   },{times:1});
   await field.fill(initial);
   await resizeVisibleArea(page,visibleHeight,12);
   [first]=await Promise.all([page.waitForRequest(req=>previous(new URL(req.url()))),field.press('Enter')]);
   await page.getByText('Ищем…',{exact:true}).waitFor();
   if(reopen){
    await field.press('Escape');
    await page.locator('#play-search-panel').waitFor({state:'hidden'});
    await resizeVisibleArea(page,null,null);
    await page.locator('#book-add-spell').tap();
    assert.equal(await field.inputValue(),'',label);
   }
  }
  let requests=0;
  await page.route(matches,async route=>{
   requests++;
   await gate.promise;
   await route.continue();
  });
  await field.fill(query);
  await resizeVisibleArea(page,visibleHeight,12);
  await Promise.all([page.waitForRequest(req=>matches(new URL(req.url()))),field.press('Enter')]);
  // Explicit ordering avoids depending on network latency or fixed sleeps.
  if(!late){
   gate.resolve();
   await results.first().waitFor();
   await frame(page);
  }
  if(rotate){
   await page.setViewportSize({width:height,height:width});
   const reduced=Math.round(width*.53);
   await resizeVisibleArea(page,reduced,24);
   await resizeVisibleArea(page,reduced,0,'scroll');
  }
  await resizeVisibleArea(page,null,null);
  gate.resolve();
  await results.first().waitFor();
  await frame(page);
  assert.ok(await results.first().evaluate(readable),label+' first result');
  const multiple=query==='огн';
  if(multiple)assert.ok(await results.count()>1,label);
  const choice=multiple?results.last():results.first();
  const title=await choice.innerText();
  assert.match(title,multiple?/огн/iu:/Тишина/u,label);
  if(supersede){
   const row=await choice.elementHandle();
   await choice.focus();
   await frame(page);
   const finished=page.waitForEvent('requestfinished',req=>req===first);
   old.resolve();
   await finished;
   assert.equal((await first.response()).status(),late?503:200,label);
   await frame(page);
   assert.equal(await field.inputValue(),query,label);
   assert.equal(await choice.innerText(),title,label);
   assert.ok(await row.evaluate(el=>el.isConnected&&el===document.activeElement),label+' late response replaced row or moved focus');
   assert.ok(await choice.evaluate(readable),label+' focused row clipped');
  }
  await choice.tap();
  const back=page.locator('#spellbook-search-back');
  await back.waitFor();
  if(multiple)await page.setViewportSize(rotate?{width,height}:{width:height,height:width});
  await frame(page);
  await back.tap();
  await frame(page);
  assert.equal(await choice.innerText(),title,label);
  assert.ok(await choice.evaluate(el=>el===document.activeElement),label+' focus');
  assert.ok(await choice.evaluate(readable),label+' return');
  assert.equal(await field.inputValue(),query,label);
  assert.equal(requests,1,label);
  assert.equal(store.read().revision,before,label);
  console.log(label,'OK');
 }finally{
  gate.resolve();
  old.resolve();
  await page.close();
 }
}

const store=createFieldFixture();
const server=createApp(store);
let browser;
try{
 await new Promise((ok,fail)=>server.once('error',fail).listen(4337,'127.0.0.1',ok));
 browser=await chromium.launch({
  ...(process.env.SKAZ_QA_ENGINE?{executablePath:process.env.SKAZ_QA_ENGINE}:{channel:'msedge'}),
  ignoreDefaultArgs:['--hide-scrollbars'],args:mode?['--blink-settings=minimumFontSize=24']:[]
 });
 for(const profile of profiles){
  for(const query of ['Тишина','огн']){
   for(const late of [false,true])await check(browser,store,profile,query,late);
  }
 }
}finally{
 await browser?.close();
 if(server.listening){server.closeAllConnections();await new Promise(ok=>server.close(ok))}
 store.close();
}
