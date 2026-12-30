import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';
import {frame} from './summon-viewport-252.mjs';
const [pkg,out,...args]=process.argv.slice(2);
const suite=['--retry','--denied'].includes(args[0])?args.shift():'direct';
const [mode,...extra]=args;
if(!pkg||!out||extra.length||mode&&mode!=='--large-type')throw Error('Usage: node scripts/verify-magic-cast-return-252.mjs PLAYWRIGHT_PACKAGE_JSON REPORT_DIR [--retry|--denied] [--large-type]');
const {chromium}=createRequire(resolve(pkg))('playwright');
const origin='http://127.0.0.1:4337';
const workspace=async()=>await (await fetch(origin+'/api/workspace')).json();
const endpoint=origin+'/api/resources/change';
mkdirSync(out,{recursive:true});
const browser=await chromium.launch({
 ...(process.env.SKAZ_QA_ENGINE?{executablePath:process.env.SKAZ_QA_ENGINE}:{channel:'msedge'}),
 ignoreDefaultArgs:['--hide-scrollbars'],args:mode?['--blink-settings=minimumFontSize=24']:[]
});
async function spendInAnotherTab(){
 const other=await browser.newPage({viewport:{width:820,height:1180},hasTouch:true});
 try{
  other.setDefaultTimeout(5000);
  await other.goto(origin+'/#spells');
  const sync=other.locator('#sync-status[data-state=ready]');
  await sync.waitFor();
  await other.locator('#magic-slot-balances button[data-resource=slot1][data-delta="-1"]').tap();
  await sync.waitFor();
  assert.equal((await workspace()).state.slots[1],0);
 }finally{await other.close()}
}
async function check(width,height,theme,back,scenario='direct'){
 const denied=typeof scenario==='number';
 const replay=scenario!=='direct',newer=scenario==='newer';
 const game=createQuickAccessFixture({campaignPeople:true,lastSlot:true});
 const p=await browser.newPage({viewport:{width,height},hasTouch:true,isMobile:true});
 p.setDefaultTimeout(4500);
 const l=x=>p.locator(x);
 const ready=async()=>{await l('#sync-status[data-state=ready]').waitFor();await frame(p)};
 const gate=Promise.withResolvers(),pending=Promise.withResolvers();
 const restoring=Promise.withResolvers(),confirm=Promise.withResolvers();
 const errors=[],writes=[];
 const committed=async signal=>{
  let timer;
  try{
   await Promise.race([signal.promise,new Promise((_,reject)=>{
    timer=setTimeout(()=>reject(Error('Resource request did not complete')),6500);
   })]);
  }finally{clearTimeout(timer)}
 };
 p.on('pageerror',e=>errors.push(e.message));
 const shot=name=>p.screenshot({path:resolve(out,[width,height,back,...(replay?[scenario]:[]),name].join('-')+'.png')});
 const press=async key=>{await p.keyboard.press(key);await frame(p)};
 const pos=async()=>p.evaluate(()=>{
  const a=document.activeElement,r=a.getBoundingClientRect();
  const hit=a.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
  return {id:a.id||a.className||a.tagName,hit,top:Math.round(r.top),scroll:Math.round(scrollY),route:location.hash};
 });
 try{
  await new Promise((ok,fail)=>game.server.once('error',fail).listen(4337,'127.0.0.1',ok));
  await p.addInitScript(t=>localStorage.setItem('skaz-theme',t),theme);
  await p.route(endpoint,async route=>{
   writes.push(route.request().postDataJSON());
   const attempt=writes.length;
   if(denied&&attempt===3){
    await route.fulfill({status:scenario,json:{error:'Нет доступа к игре'}});
    return;
   }
   const response=await route.fetch();
   if(attempt===3){
    const data=await response.json();
    if(response.status()!==200||!data.replayed||data.resourceReceipt?.mutationId!==writes[1].mutationId)errors.push('unexpected retry receipt');
   }
   if(attempt===1){pending.resolve();await gate.promise}
   if(attempt===2){restoring.resolve();await confirm.promise}
   if(replay&&attempt===2)await route.abort();
   else await route.fulfill({response});
  });
  await p.goto(origin+'/#spells');await ready();
  const initial=await workspace();
  const input=l('#personal-spell-search input');
  const card=l('#personal-spell-results [data-personal-spell]').first();
  const cast=l('[data-play-cast$=":magic-missile"]').first();
  await card.waitFor();
  await l('.book-filters summary').press('Enter');
  await input.fill('missile');await input.press('Enter');
  await card.filter({hasText:'Волшебная стрела'}).waitFor();
  await l('.book-cast-link').press('Enter');
  await l('body[data-page=play]').waitFor();await frame(p);
  await Promise.all([p.waitForRequest(endpoint),cast.press('Enter')]);
  await committed(pending);
  const undo=l('#toast.show #undo');
  await undo.waitFor();await frame(p);
  const focused=target=>target.evaluate(el=>document.activeElement===el);
  const checkCast=async phase=>{
   const layout=await cast.evaluate(el=>{
    const button=el.getBoundingClientRect();
    const notice=document.querySelector('#toast').getBoundingClientRect();
    const label=el.querySelector('.play-command-label');
    const text=label.getBoundingClientRect();
    return {
     visible:el.contains(document.elementFromPoint(button.left+button.width/2,button.top+button.height/2)),
     labelFits:text.left>=button.left&&text.right<=button.right&&el.scrollWidth<=el.clientWidth+1,
     pageFits:document.documentElement.scrollWidth<=innerWidth+1,
     clear:notice.right<=button.left+1||notice.left>=button.right-1||notice.bottom<=button.top+1||notice.top>=button.bottom-1
    };
   });
   assert.ok(await focused(cast),phase+' lost focus');
   assert.deepEqual(layout,{visible:true,labelFits:true,pageFits:true,clear:true},phase+' '+JSON.stringify(layout));
  };
  assert.ok(await focused(cast));
  await press('Tab');
  assert.ok(await focused(undo));
  await p.setViewportSize({width:height,height:width});await frame(p);await frame(p);
  assert.ok(await focused(undo)&&(await pos()).hit,'rotated undo');
  if(back){
   await p.goBack();await l('body[data-page=spells]').waitFor();await frame(p);
  }
  const before=await pos();
  assert.ok(before.hit);
  assert.equal((await workspace()).state.slots[1],0);
  assert.equal(writes.length,1);
  gate.resolve();await ready();
  assert.deepEqual(await pos(),before,'late response moved focus or scroll');
  if(back)await Promise.all([p.waitForRequest(endpoint),undo.tap()]);
  else{
   await press('Shift+Tab');await checkCast('reverse');
   await press('Tab');assert.ok(await focused(undo));
   await Promise.all([p.waitForRequest(endpoint),press('Enter')]);
  }
  await committed(restoring);
  await frame(p);
  const saving=await pos();
  if(!back)await checkCast('saving');
  confirm.resolve();
  if(replay){
   await l('#sync-status[data-state=problem]').waitFor();await frame(p);
   const accepted=await workspace();
   assert.equal(accepted.revision,initial.revision+2);
   assert.deepEqual(accepted.state.slots,initial.state.slots);
   if(newer)await spendInAnotherTab();
   if(back){
    if(!await l('#session-menu[open]').isVisible())await l('#session-menu-trigger').tap();
    await l('#resource-send:not([aria-disabled])').tap();
   }else{
    await Promise.all([p.waitForRequest(endpoint),p.evaluate(()=>window.dispatchEvent(new Event('online')))]);
   }
   if(denied){
    const reason=l('#session-menu-state');
    await reason.filter({hasText:'Нет доступа'}).waitFor({state:'attached'});
    if(!await l('#session-menu[open]').isVisible())await l('#session-menu-trigger').tap();
    assert.doesNotMatch(await reason.innerText(),/повторить отправку|Очередь требует сверки/);
    const send=l('#resource-send');
    assert.equal(await send.getAttribute('aria-disabled'),'true');
    await send.press('Enter');
    await p.evaluate(()=>window.dispatchEvent(new Event('online')));
    await frame(p);
    assert.equal(await send.getAttribute('aria-disabled'),'true');
    // A denied read must not offer to replace the pending queue.
    let reads=0;
    await p.route(origin+'/api/workspace*',route=>{
     reads++;
     return route.fulfill({status:scenario,json:{error:'Нет доступа к игре'}});
    });
    await l('#resource-review').press('Enter');
    await l('#resource-review-error').waitFor();
    assert.equal(await l('#resource-review-accept').count(),0);
    assert.equal(reads,1);
    await shot('denied');
    // Once read access returns, review the saved queue without another POST.
    await p.unroute(origin+'/api/workspace*');
    await l('#resource-review-retry').press('Enter');
    await l('.queue-balances').waitFor();
    assert.deepEqual(await l('.queue-balances dd').allTextContents(),['1','1']);
    await l('#resource-review-accept').tap();
    await ready();
    assert.equal(await l('#undo').isVisible(),false);
    assert.equal(writes.length,3);
    assert.ok(writes[1].mutationId);
    assert.deepEqual(writes[2],writes[1]);
    assert.equal((await workspace()).revision,accepted.revision);
    assert.deepEqual((await workspace()).state.slots,accepted.state.slots);
    assert.deepEqual(errors,[]);
    console.log(width,height,back?'book':'play',scenario,'OK');
    return;
   }
   if(newer){
    await l('#session-menu-state').filter({hasText:'Очередь требует сверки'}).waitFor({state:'attached'});
    if(!await l('#session-menu[open]').isVisible())await l('#session-menu-trigger').tap();
    const reason=await l('#session-menu-state').innerText();
    assert.match(reason,/Сверить очередь/);
    assert.doesNotMatch(reason,/повторить отправку|Нет подтверждения/);
    await l('#resource-review').tap();
    await l('.queue-balances').waitFor();
    assert.deepEqual(await l('.queue-balances dd').allTextContents(),['1','0']);
    await l('.queue-balances').evaluate(el=>el.scrollIntoView({block:'center'}));
    await frame(p);await shot('review');
    await l('#resource-review-accept').tap();
   }
  }
  await ready();
  if(replay&&await l('#session-menu[open]').isVisible())await press('Escape');
  await frame(p);await shot('return');
  if(!replay||!back&&!newer)assert.deepEqual(await pos(),saving,'undo response moved focus or scroll');
  if(!back){
   if(!newer)await checkCast('receipt');
   await p.goBack();await l('body[data-page=spells]').waitFor();await frame(p);
  }
  await card.filter({hasText:'Волшебная стрела'}).waitFor();
  assert.equal(await input.inputValue(),'missile');
  assert.equal(await l('#magic-slot-balances button[data-resource=slot1][data-delta="-1"]').count(),newer?0:1);
  const health=l('#workspace-health');
  await health.tap();await l('#hp-value').waitFor();
  await press('Escape');assert.ok(await focused(health));
  assert.equal(await input.inputValue(),'missile');
  assert.equal(writes.length,replay?3:2);
  if(replay){
   assert.ok(writes[1].mutationId);
   assert.deepEqual(writes[2],writes[1]);
  }
  const latest=await workspace();
  assert.equal(latest.revision,initial.revision+2+Number(newer));
  assert.deepEqual(latest.state.slots,newer?{...initial.state.slots,1:0}:initial.state.slots);
  assert.equal(latest.state.hp,initial.state.hp);
  assert.deepEqual(errors,[]);
  console.log(width,height,back?'book':'play',scenario,'OK');
 }catch(e){await shot('failed');console.log(width,back,await pos());throw e}
 finally{gate.resolve();confirm.resolve();await p.close();await game.stop()}
}
try{
 const sizes=[[700,212,'coal'],[212,700,'polar'],[212,320,'polar'],[320,212,'atlas'],[568,320,'coal'],[320,568,'atlas'],[390,844,'polar'],
  [844,390,'coal'],[820,1180,'atlas'],[1180,820,'polar'],[1280,800,'coal'],[800,1280,'atlas'],[1512,982,'polar']];
 for(const back of [false,true])for(const [w,h,t] of sizes){
  if(suite==='--denied'){
   if([390,820].includes(w))for(const status of [401,403,404])await check(w,h,t,back,status);
  }else if(suite==='direct')await check(w,h,t,back);
  else if([320,390,820,1180].includes(w)){
   await check(w,h,t,back,'retry');
   await check(w,h,t,back,'newer');
  }
 }
}finally{await browser.close()}
