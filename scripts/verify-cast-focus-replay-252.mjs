import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';
import {frame} from './summon-viewport-252.mjs';
const [pkg,out,mode,...extra]=process.argv.slice(2);
if(!pkg||!out||extra.length||mode&&mode!=='--large-type')throw Error('Usage: node scripts/verify-cast-focus-replay-252.mjs PLAYWRIGHT_PACKAGE_JSON REPORT_DIR [--large-type]');
const {chromium}=createRequire(resolve(pkg))('playwright');
const origin='http://127.0.0.1:4337';
const workspace=async()=>await (await fetch(origin+'/api/workspace')).json();
const endpoint=origin+'/api/resources/change';
mkdirSync(out,{recursive:true});
const browser=await chromium.launch({
 ...(process.env.SKAZ_QA_ENGINE?{executablePath:process.env.SKAZ_QA_ENGINE}:{channel:'msedge'}),
 ignoreDefaultArgs:['--hide-scrollbars'],args:mode?['--blink-settings=minimumFontSize=24']:[]
});
const ready=p=>p.locator('#sync-status[data-state=ready]').waitFor();
async function cast(p,id){
 const button=p.locator('[data-play-cast$=":'+id+'"]');
 await button.scrollIntoViewIfNeeded();
 await Promise.all([p.waitForResponse(endpoint),button.tap()]);
 await ready(p);await frame(p);
}
async function run(width,height,theme,spell,book){
 const game=createQuickAccessFixture({campaignPeople:true,lastSlot:true});
 const p=await browser.newPage({viewport:{width,height},hasTouch:true,isMobile:true});
 p.setDefaultTimeout(5000);
 const l=x=>p.locator(x);
 const shot=key=>p.screenshot({path:resolve(out,[width,height,spell,book,key].join('-')+'.png')});
 const writes=[],errors=[],replies=[];
 p.on('pageerror',e=>errors.push(e.message));
 try{
  await new Promise((ok,fail)=>game.server.once('error',fail).listen(4337,'127.0.0.1',ok));
  await p.addInitScript(t=>localStorage.setItem('skaz-theme',t),theme);
  await p.route(endpoint,async route=>{
   writes.push(route.request().postDataJSON());
   const response=await route.fetch();
   replies.push(await response.json());
   if(writes.length===2)await route.abort();
   else await route.fulfill({response});
  });
  await p.goto(origin+'/#play');await ready(p);
  const initial=await workspace();
  await cast(p,spell);
  assert.equal((await workspace()).state.concentration,spell==='detect-magic'?'Обнаружение магии':null);
  assert.equal((await workspace()).state.slots[1],0);
  if(book)await l('nav:visible [data-page=spells]:visible').tap();
  await l('#toast.show #undo').tap();
  await l('#sync-status[data-state=problem]').waitFor();
  const restored=await workspace();
  assert.equal(restored.revision,initial.revision+2);
  assert.deepEqual(restored.state.slots,initial.state.slots);
  assert.equal(restored.state.concentration,null);
  const other=await browser.newPage({viewport:{width:1180,height:820},hasTouch:true});
  try{
   other.setDefaultTimeout(5000);
   await other.goto(origin+'/#play');await ready(other);
   await cast(other,'invisibility');
  }finally{await other.close()}
  const latest=await workspace();
  assert.equal(latest.state.concentration,'Невидимость');
  assert.equal(latest.revision,restored.revision+1);
  assert.deepEqual(latest.state.slots,{...initial.state.slots,2:initial.state.slots[2]-1});
  await l('#session-menu-trigger').tap();
  await Promise.all([p.waitForResponse(endpoint),l('#resource-send').tap()]);
  await frame(p);
  assert.ok(writes[1].mutationId);
  assert.equal(writes[1].resource.operation,'restore');
  assert.deepEqual(writes[2],writes[1]);
  assert.equal(replies[2].replayed,true);
  assert.equal(replies[2].resourceReceipt.mutationId,writes[1].mutationId);
  assert.equal(replies[2].resourceReceipt.revision,restored.revision);
  assert.equal(replies[2].revision,latest.revision);
  const menu=l('#session-menu-state');
  if(spell==='detect-magic')await menu.filter({hasText:'Очередь требует сверки'}).waitFor({state:'attached'});
  else await ready(p);

  if(spell==='detect-magic'&&await l('#session-menu[open]').isVisible()){
   const prompt=l('#toast.show[data-resource-notice="problem"]');
   await prompt.waitFor({state:'attached',timeout:1500});
   assert.match(await prompt.textContent(),/Сверить очередь/);
   assert.notEqual(await prompt.evaluate(node=>getComputedStyle(node).clipPath),'none');
   assert.ok(await l('#resource-review').isVisible());
  }
  await shot('menu');
  if(spell==='detect-magic'){
   assert.match(await menu.textContent(),/Очередь требует сверки/);
   assert.doesNotMatch(await menu.textContent(),/повторить отправку|Нет подтверждения/);
   await l('#resource-review').tap();
   await l('.queue-balances').waitFor();
   const rows=await l('.queue-balances dd').allTextContents();
   assert.deepEqual(rows.slice(0,2),['1','1']);
   assert.match(rows[2],/Нет концентрации/);
   assert.match(rows[3],/Невидимость/);
   await p.setViewportSize({width:height,height:width});await frame(p);
   await l('.queue-balances').last().evaluate(el=>el.scrollIntoView({block:'center'}));
   await shot('review');
   await l('#resource-review-accept').tap();
  }
  await ready(p);
  if(await l('#session-menu[open]').isVisible())await p.keyboard.press('Escape');
  assert.equal(await l('body').getAttribute('data-page'),book?'spells':'play');
  const verifyFocus=async()=>{
   await l('.play-hero-band:visible .play-effects').filter({hasText:'Невидимость'}).waitFor();
   assert.equal(await l('#toast.show #undo').count(),0);
   assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
  };
  await verifyFocus();
  await shot('ready');
  if(spell==='detect-magic'){
   await frame(p);
   const receipt=l('#toast.show');
   assert.match(await receipt.innerText({timeout:1500}).catch(()=>''),/Принята серверная версия|Сверено/);
   assert.match(await receipt.textContent(),/Очередь сохранена в архиве браузера/);
   const overlaps=await receipt.evaluate(el=>{
    const box=el.getBoundingClientRect();
    const collisions=[];
    if(box.top< -1||box.bottom>innerHeight+1||box.left< -1||box.right>innerWidth+1)collisions.push('viewport');
    const text=el.firstElementChild;
    if(text.scrollHeight>text.clientHeight+1||text.scrollWidth>text.clientWidth+1)collisions.push('clip');
    for(const node of document.querySelectorAll('.play-actions button, .play-actor-tools button, .play-combat-bar button, .magic-resources button, #workspace-health, #workspace-wallet, #session-menu-trigger, .sidebar button, .play-heading button')){
     const r=node.getBoundingClientRect();
     if(!node.checkVisibility({visibilityProperty:true})||!r.width||!r.height)continue;
     if(Math.min(box.right,r.right)-Math.max(box.left,r.left)>1&&Math.min(box.bottom,r.bottom)-Math.max(box.top,r.top)>1)
      collisions.push(node.id||node.className||node.innerText.slice(0,20));
    }
    if(innerWidth===320&&innerHeight===568&&document.body.dataset.page==='spells'){
     for(const node of document.querySelectorAll('.play-heading .play-session > span, .play-hero-band')){
      const r=node.getBoundingClientRect();
      if(r.width>1&&box.right>r.left&&box.left<r.right&&box.bottom>r.top&&box.top<r.bottom)collisions.push('header');
     }
    }
    return collisions;
   });
   assert.deepEqual(overlaps,[]);
  }
  await p.reload();await ready(p);await verifyFocus();
  assert.equal(writes.length,3);
  const after=await workspace();
  assert.equal(after.revision,latest.revision);
  assert.deepEqual(after.state,latest.state);
  assert.deepEqual(errors,[]);
  console.log(width,height,theme,spell,book,'OK');
 }catch(e){await shot('failed');throw e}
 finally{await p.close();await game.stop()}
}
try{
 for(const spell of ['detect-magic','magic-missile'])for(const book of [false,true])for(const [w,h,t] of [[320,568,'coal'],[568,320,'atlas'],[390,844,'polar'],[844,390,'polar'],[820,1180,'atlas'],[1180,820,'coal'],[1512,982,'polar']])await run(w,h,t,spell,book);
}finally{await browser.close()}
