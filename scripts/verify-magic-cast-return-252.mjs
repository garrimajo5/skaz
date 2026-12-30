import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';
import {frame} from './summon-viewport-252.mjs';
const [pkg,out,mode,...extra]=process.argv.slice(2);
if(!pkg||!out||extra.length||mode&&mode!=='--large-type')throw Error('Usage: node scripts/verify-magic-cast-return-252.mjs PLAYWRIGHT_PACKAGE_JSON REPORT_DIR [--large-type]');
const {chromium}=createRequire(resolve(pkg))('playwright');
const origin='http://127.0.0.1:4337';
const workspace=async()=>await (await fetch(origin+'/api/workspace')).json();
const endpoint=origin+'/api/resources/change';
mkdirSync(out,{recursive:true});
const browser=await chromium.launch({
 ...(process.env.SKAZ_QA_ENGINE?{executablePath:process.env.SKAZ_QA_ENGINE}:{channel:'msedge'}),
 ignoreDefaultArgs:['--hide-scrollbars'],args:mode?['--blink-settings=minimumFontSize=24']:[]
});
async function check(width,height,theme,back){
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
 const shot=name=>p.screenshot({path:resolve(out,[width,height,back,name].join('-')+'.png')});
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
   const response=await route.fetch();
   if(writes.length===1){pending.resolve();await gate.promise}
   if(writes.length===2){restoring.resolve();await confirm.promise}
   await route.fulfill({response});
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
  await ready();await frame(p);await shot('return');
  assert.deepEqual(await pos(),saving,'undo response moved focus or scroll');
  if(!back){
   await checkCast('receipt');
   await p.goBack();await l('body[data-page=spells]').waitFor();await frame(p);
  }
  await card.filter({hasText:'Волшебная стрела'}).waitFor();
  assert.equal(await input.inputValue(),'missile');
  assert.equal(await l('#magic-slot-balances button[data-resource=slot1][data-delta="-1"]').count(),1);
  const health=l('#workspace-health');
  await health.tap();await l('#hp-value').waitFor();
  await press('Escape');assert.ok(await focused(health));
  assert.equal(await input.inputValue(),'missile');
  assert.equal(writes.length,2);
  const latest=await workspace();
  assert.equal(latest.revision,initial.revision+2);
  assert.deepEqual(latest.state.slots,initial.state.slots);
  assert.equal(latest.state.hp,initial.state.hp);
  assert.deepEqual(errors,[]);
  console.log(width,height,back?'book':'play','OK');
 }catch(e){await shot('failed');console.log(width,back,await pos());throw e}
 finally{gate.resolve();confirm.resolve();await p.close();await game.stop()}
}
try{
 const sizes=[[700,212,'coal'],[212,700,'polar'],[212,320,'polar'],[320,212,'atlas'],[568,320,'coal'],[320,568,'atlas'],[390,844,'polar'],
  [844,390,'coal'],[820,1180,'atlas'],[1180,820,'polar'],[1280,800,'coal'],[800,1280,'atlas'],[1512,982,'polar']];
 for(const back of [false,true])for(const [w,h,t] of sizes)await check(w,h,t,back);
}finally{await browser.close()}
