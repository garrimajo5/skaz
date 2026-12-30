import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';

const [pkg,mode,...extra]=process.argv.slice(2);
if(!pkg||extra.length||mode&&mode!=='--large-type')throw Error('Usage: node scripts/verify-counter-conflict-252.mjs PLAYWRIGHT_PACKAGE [--large-type]');
const {chromium}=createRequire(resolve(pkg))('playwright');
const origin='http://127.0.0.1:4337';
const change=origin+'/api/resources/change';
const frame=p=>p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));

async function check(browser,width,height,theme,reload){
 const game=createQuickAccessFixture({wizardBook:true,
  wizardCounters:[{id:'slot-first-111',name:'Ячейки 1 круга',current:1,max:4}]});
 const context=await browser.newContext({viewport:{width,height},hasTouch:true});
 context.setDefaultTimeout(6000);
 const writes=[],commands=[],senders=[],errors=[];
 context.on('weberror',e=>errors.push(e.error().message));
 try{
  await new Promise((ok,fail)=>game.server.once('error',fail).listen(4337,'127.0.0.1',ok));
  await context.addInitScript(([url,t])=>{if(location.origin===url)localStorage.setItem('skaz-theme',t)},[origin,theme]);
  const play=await context.newPage(),magic=await context.newPage();
  const ready=p=>p.locator('#sync-status[data-state=ready]').waitFor();
  const read=async()=>await (await fetch(origin+'/api/workspace')).json();
  context.on('request',req=>{if(req.url()===change){commands.push(req.postDataJSON());senders.push(req.frame().page()===magic?'magic':req.frame().page()===play?'play':'unknown')}});
  context.on('response',res=>{if(res.url()===change)writes.push(res.status())});
  await play.goto(origin+'/#play');await ready(play);
  const action=play.locator('[data-play-cast$=":magic-missile"]');
  await action.tap();
  const submit=play.locator('#play-cast-form button[type=submit]');
  await submit.waitFor();
  const before=await read();
  await magic.bringToFront();
  await magic.goto(origin+'/#spells');await ready(magic);
  const dot=magic.locator('#magic-slot-balances [data-counter-id="slot-first-111"]').nth(reload?1:0);
  await dot.tap();await ready(magic);
  const concurrent=await read();
  assert.equal(concurrent.characterSheet.counters[0].current,reload?2:0);
  assert.equal(concurrent.revision,before.revision+1);
  await play.bringToFront();
  await submit.press('Enter');
  const problem=()=>play.locator('#sync-status[data-status=resource-conflict]').waitFor();
  await problem();
  if(reload){await play.reload();await problem()}
  const dialog=play.locator('dialog[open]');
  const review=async()=>{
   await play.locator('#sync-status').tap();
   await play.locator('#resource-review').tap();
   await dialog.locator('.queue-balances').waitFor();
   assert.deepEqual(await dialog.locator('.queue-balances dd').allTextContents(),['0',reload?'2':'0']);
   assert.match(await dialog.locator('.queue-balances strong').innerText(),/Ячейки 1 круга/);
   assert.ok(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  };
  await review();
  await play.keyboard.press('Escape');
  await dialog.waitFor({state:'hidden'});
  await problem();
  await review();
  const accept=play.locator('#resource-review-accept');
  await accept.focus();
  await play.setViewportSize({width:height,height:width});await frame(play);
  assert.ok(await accept.evaluate(el=>{
   const r=el.getBoundingClientRect();
   return el===document.activeElement&&el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
  }));
  let latest=concurrent;
  // A second change invalidates even the server snapshot shown for review.
  if(reload){
   await magic.bringToFront();
   await dot.tap();await ready(magic);
   latest=await read();
   assert.equal(latest.revision,concurrent.revision+1);
   assert.equal(latest.characterSheet.counters[0].current,1);
   await play.bringToFront();
   await accept.press('Enter');
   await accept.filter({hasText:'Сверить заново'}).waitFor();
   await problem();
   await accept.tap();
   await dialog.locator('.queue-balances dd').last().filter({hasText:/^1$/}).waitFor();
   assert.deepEqual(await dialog.locator('.queue-balances dd').allTextContents(),['0','1']);
   await problem();
  }
  await accept.tap();
  await ready(play);await frame(play);
  const price=reload?/Выбор счётчика/:/нет доступного счётчика/;
  assert.match(await action.getAttribute('aria-label'),price);
  await play.reload();await ready(play);await frame(play);
  assert.deepEqual(writes,reload?[200,409,409,200]:[200,409]);
  assert.deepEqual(senders,reload?['magic','play','play','magic']:['magic','play']);
  if(reload)assert.deepEqual(commands[2],commands[1]);
  assert.ok(commands[1].mutationId);
  assert.notEqual(commands[0].mutationId,commands[1].mutationId);
  assert.match(await action.getAttribute('aria-label'),price);
  const after=await read();
  assert.equal(after.revision,latest.revision);
  assert.deepEqual(after.characterSheet,latest.characterSheet);
  assert.deepEqual(after.state.slots,before.state.slots);
  assert.deepEqual(errors,[]);
  console.log(width,height,theme,reload?'reload':'direct','OK');
 }finally{
  try{await context.close()}finally{if(game.server.listening)await game.stop()}
 }
}

const browser=await chromium.launch({...(process.env.SKAZ_QA_ENGINE?{executablePath:process.env.SKAZ_QA_ENGINE}:{channel:'msedge'}),ignoreDefaultArgs:['--hide-scrollbars'],args:mode?['--blink-settings=minimumFontSize=24']:[]});
try{
 for(const [w,h,t] of [[320,568,'polar'],[568,320,'atlas'],[390,844,'coal'],[744,1133,'atlas'],[1133,744,'coal'],[1512,982,'polar']]){
  for(const reload of [false,true])await check(browser,w,h,t,reload);
 }
}finally{await browser.close()}
