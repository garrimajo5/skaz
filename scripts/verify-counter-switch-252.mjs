import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';

const [pkg,mode,...extra]=process.argv.slice(2);
if(!pkg||extra.length||mode&&mode!=='--large-type')throw Error('Usage: node scripts/verify-counter-switch-252.mjs PLAYWRIGHT_PACKAGE [--large-type]');
const {chromium}=createRequire(resolve(pkg))('playwright');
const origin='http://127.0.0.1:4337';
const change=origin+'/api/resources/change';
const select=origin+'/api/context/select';
const frame=p=>p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));

async function check(browser,width,height,theme,reload){
 const game=createQuickAccessFixture({wizardBook:true,loseCastResponse:true,
  wizardCounters:[{id:'slot-first-111',name:'Ячейки 1 круга',current:1,max:4}],
  secondBook:{name:'Лира',spells:['magic-missile']}});
 const context=await browser.newContext({viewport:{width,height},hasTouch:true});
 const page=await context.newPage();
 page.setDefaultTimeout(6000);
 const writes=[],senders=[];
 // Each tab has its own selected character. An unscoped read sees the default hero.
 let view;
 page.on('request',req=>{
  if(req.url().startsWith(origin+'/api/workspace'))view=req.headers()['x-skaz-view'];
 });
 const read=async()=>{
  assert.ok(view);
  const response=await fetch(origin+'/api/workspace',{headers:{'X-Skaz-View':view}});
  assert.equal(response.status,200);
  return response.json();
 };
 try{
  await new Promise((ok,fail)=>game.server.once('error',fail).listen(4337,'127.0.0.1',ok));
  await context.addInitScript(t=>localStorage.setItem('skaz-theme',t),theme);
  context.on('request',req=>{if(req.url()===change){
   writes.push(req.postDataJSON());
   senders.push(req.headers()['x-skaz-view']);
  }});
  await page.goto(origin+'/#play');
  const ready=async()=>{await page.locator('#sync-status[data-state=ready]').waitFor();await frame(page)};
  const hero=page.locator('.play-hero-name strong').first();
  const menu=page.locator('#session-menu-trigger');
  const action=page.locator('[data-play-cast$=":magic-missile"]');
  const undo=page.locator('#toast.show #undo');
  const choose=async (name,expected,loseSelection=false)=>{
   await page.evaluate(({name,expected})=>{
    const stale=new Set();
    function inspect(){
     if(document.querySelector('.play-hero-name strong')?.innerText!==name)return;
     const price=document.querySelector('[data-play-cast$=":magic-missile"]');
     if(price&&!price.getAttribute('aria-label')?.includes(expected))stale.add('price');
     if(document.querySelector('#toast.show #undo'))stale.add('undo');
    }
    const observer=new MutationObserver(inspect);
    observer.observe(document.body,{childList:true,subtree:true,attributes:true,characterData:true});
    window.endWatch=()=>{inspect();observer.disconnect();return [...stale]};
   },{name,expected});
   await menu.press('Enter');
   await page.locator('#campaign-settings').press('Enter');
   const option=page.locator('[data-select-character]:enabled').filter({hasText:name});
   if(loseSelection){
    const original=await hero.innerText();
    await page.route(select,async route=>{
     const response=await route.fetch();
     assert.equal(response.status(),200);
     await response.dispose();
     await route.abort('failed');
    },{times:1});
    const [sent]=await Promise.all([page.waitForRequest(select),option.press('Enter')]);
    await page.locator('#sync-status[data-state=problem]').waitFor();
    assert.equal(await hero.innerText(),original);
    assert.equal(await undo.count(),0);
    await menu.press('Enter');
    const retry=page.getByRole('button',{name:'Повторить выбор',exact:true});
    const [reply]=await Promise.all([page.waitForResponse(select),retry.press('Enter')]);
    assert.equal(reply.status(),200);
    assert.deepEqual(reply.request().postDataJSON(),sent.postDataJSON());
   }else{
    const [reply]=await Promise.all([page.waitForResponse(select),option.press('Enter')]);
    assert.equal(reply.status(),200);
   }
   await ready();
   await action.waitFor();
   if(await page.locator('#session-menu[open]').isVisible())await page.keyboard.press('Escape');
   assert.equal(await hero.innerText(),name);
   assert.equal(await undo.count(),0);
   assert.deepEqual(await page.evaluate(()=>window.endWatch()),[]);
  };
  await ready();
  const first=await hero.innerText(),before=await read();
  assert.match(await action.getAttribute('aria-label'),/Выбор счётчика/);
  await action.tap();
  await page.locator('#play-cast-form button[type=submit]').tap();
  await page.locator('#sync-status[data-state=problem]').waitFor();
  // A second tab shares local storage. It must not flush the first tab's pending command.
  const second=await context.newPage();
  second.setDefaultTimeout(6000);
  const loaded=second.waitForRequest(req=>req.url().startsWith(origin+'/api/workspace'));
  await second.goto(origin+'/#play');
  await second.locator('#sync-status[data-state=ready]').waitFor();
  const secondView=(await loaded).headers()['x-skaz-view'];
  assert.ok(secondView&&secondView!==view);
  assert.equal(writes.length,1);
  assert.equal(await second.locator('#toast.show #undo').count(),0);
  await page.bringToFront();
  if(reload)await page.reload();
  else await page.evaluate(()=>window.dispatchEvent(new Event('online')));
  await ready();
  await action.waitFor();
  const spent=await read();
  assert.equal(spent.revision,before.revision+1);
  assert.equal(spent.characterSheet.counters[0].current,0);
  assert.deepEqual(spent.state.slots,before.state.slots);
  assert.equal(writes.length,2);
  assert.ok(writes[0].mutationId);
  assert.deepEqual(writes[1],writes[0]);
  assert.deepEqual(senders,[view,view]);
  assert.match(await action.getAttribute('aria-label'),/нет доступного счётчика/);
  if(!reload)await undo.waitFor();
  await choose('Лира','1 ячейка · 1 круг',reload);
  const other=await read();
  assert.equal(other.context.campaignId,before.context.campaignId);
  assert.notEqual(other.context.characterId,before.context.characterId);
  assert.match(await action.getAttribute('aria-label'),/1 ячейка · 1 круг/);
  const checkOtherTab=async()=>{
   await second.bringToFront();
   await second.reload();
   await second.locator('#sync-status[data-state=ready]').waitFor();
   await second.locator('[data-play-cast$=":magic-missile"]').waitFor();
   assert.equal(await second.locator('.play-hero-name strong').first().innerText(),first);
   assert.match(await second.locator('[data-play-cast$=":magic-missile"]').getAttribute('aria-label'),/нет доступного счётчика/);
   assert.equal(await second.locator('#toast.show #undo').count(),0);
   await page.bringToFront();
  };
  await checkOtherTab();
  assert.equal(await hero.innerText(),'Лира');
  await page.setViewportSize({width:height,height:width});
  await action.press('Enter');
  await undo.waitFor();await ready();
  assert.deepEqual((await read()).state.slots,{...other.state.slots,1:other.state.slots[1]-1});
  // Reopen the other tab after spending a regular slot. Its sheet must remain exhausted.
  await checkOtherTab();
  await choose(first,'нет доступного счётчика');
  assert.match(await action.getAttribute('aria-label'),/нет доступного счётчика/);
  const back=await read();
  assert.deepEqual(back.context,before.context);
  assert.deepEqual(back.characterSheet,spent.characterSheet);
  assert.deepEqual(back.state.slots,before.state.slots);
  assert.equal(writes.length,3);
  assert.notEqual(writes[2].mutationId,writes[0].mutationId);
  await choose('Лира','1 ячейка · 1 круг');
  const final=await read();
  assert.deepEqual(final.context,other.context);
  assert.deepEqual(final.state.slots,{...other.state.slots,1:other.state.slots[1]-1});
  assert.equal(writes.length,3);
  assert.deepEqual(senders,[view,view,view]);
  console.log(width,height,theme,reload?'reload':'retry','OK');
 }finally{
  await context.close();
  if(game.server.listening)await game.stop();
 }
}

const browser=await chromium.launch({...(process.env.SKAZ_QA_ENGINE?{executablePath:process.env.SKAZ_QA_ENGINE}:{channel:'msedge'}),ignoreDefaultArgs:['--hide-scrollbars'],args:mode?['--blink-settings=minimumFontSize=24']:[]});
try{
 for(const [w,h,t] of [[320,568,'polar'],[568,320,'atlas'],[390,844,'coal'],[744,1133,'atlas'],[1133,744,'coal'],[1512,982,'polar']]){
  for(const reload of [false,true])await check(browser,w,h,t,reload);
 }
}finally{await browser.close()}
