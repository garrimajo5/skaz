import assert from 'node:assert/strict';
import {frame,resizeVisibleArea,assertEditorFocus} from './summon-viewport-252.mjs';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
const proof=process.env.SKAZ_ROUND_PROOF;
import {createQuickAccessFixture} from './quick-access-fixture.mjs';

const [pkg,...flags]=process.argv.slice(2);
const large=flags.includes('--large-type'),contrast=flags.includes('--contrast'),campaign=flags.includes('--campaign');
if(!pkg||(campaign&&contrast)||flags.length!==Number(large)+Number(contrast)+Number(campaign))throw Error('Usage: node scripts/verify-round-retry-252.mjs PLAYWRIGHT_PACKAGE_JSON [--large-type] [--contrast | --campaign]');
const {chromium}=createRequire(resolve(pkg))('playwright');
const origin='http://127.0.0.1:4337';
const endpoint=origin+'/api/resources/change';
const read=async()=>{
 const response=await fetch(origin+'/api/workspace');
 assert.equal(response.status,200);
 return response.json();
};

async function checkContrast(undo){
 const style=await undo.evaluate(el=>{
  const button=getComputedStyle(el);
  const label=el.querySelector('.toast-undo-label');
  const icon=el.querySelector('.toast-undo-icon svg');
  const caption=label.getBoundingClientRect().width>0;
  const stroke=icon&&getComputedStyle(icon).stroke;
  return {focus:button.outlineStyle!=='none'&&parseFloat(button.outlineWidth)>0,
   label:caption?button.color!==button.backgroundColor:
    Boolean(icon&&icon.getBoundingClientRect().width>0&&stroke&&stroke!=='none'&&stroke!==button.backgroundColor)};
 });
 assert.deepEqual(style,{focus:true,label:true});
}

async function editDuringRestore({p,tap,l,restore,problem,retry,width,height}){
 await Promise.all([p.waitForRequest(endpoint),tap('#toast #undo')]);
 await tap('#workspace-health');
 const hp=l('#play-summon-hp');
 assert.equal(await hp.inputValue(),'7');
 await hp.fill('10');await p.keyboard.press('ArrowLeft');
 const original=await hp.elementHandle();
 const checkInput=async(value,cursor)=>{
  await frame(p);await assertEditorFocus(hp);
  assert.deepEqual(await original.evaluate(el=>[
   el===document.activeElement,el.value,el.selectionStart,el.selectionEnd
  ]),[true,value,cursor,cursor]);
 };
 await p.setViewportSize({width,height});await checkInput('10',1);
 await resizeVisibleArea(p,165,40);await checkInput('10',1);
 restore.resolve();await problem();await checkInput('10',1);
 await p.keyboard.press('Backspace');await checkInput('0',0);
 await retry();await checkInput('0',0);
 await resizeVisibleArea(p,null,null);await checkInput('0',0);
 await tap('#play-summon-form [type=submit]');
}

async function check(browser,width,height,theme,method='touch'){
 const draft=method==='draft';
 const direct=method==='enter',tab=method==='tab';
 const library='.bottomnav:visible [data-page=library],.sidebar nav:visible [data-page=library]';
 const fixture=createQuickAccessFixture({lastSlot:true});
 const p=await browser.newPage({viewport:{width,height},hasTouch:true,isMobile:width<1000});
 p.setDefaultTimeout(5000);
 if(contrast)await p.emulateMedia({forcedColors:'active',reducedMotion:'reduce'});
 const l=s=>p.locator(s);
 const tap=async s=>{await l(s).tap();await frame(p)};
 const controls=async(label,actor,focus)=>{
  await frame(p);
  assert.equal(await id(),actor);
  const queued=label==='pending'||label==='problem';
  assert.equal(await l('#toast.show').getAttribute('data-resource-notice'),queued?'pending':'saved');
  assert.equal(await l('#toast.show [data-resource-status]').textContent(),queued?'в очереди':'сохранено');
  const state=await p.evaluate(()=>{
   const box=document.querySelector('#toast.show');
   const rect=box.getBoundingClientRect();
   const owner=box.querySelector('[data-resource-owner]');
   const undo=box.querySelector('#undo');
   const targets=document.querySelectorAll('.play-heading button,.bottomnav,[data-turn-remaining],#play-summons,#play-actor-prev,#play-actor-next,.play-screen[data-play-summon-id] :is(.play-hero-band > *,#play-actions-title,#play-content > p)');
   const overlap=[...targets].filter(n=>{
    const b=n.getBoundingClientRect();
    return Math.min(b.right,rect.right)-Math.max(b.left,rect.left)>1&&Math.min(b.bottom,rect.bottom)-Math.max(b.top,rect.top)>1;
   }).map(n=>n.id||n.className||n.innerText);
   const visible=el=>{
    const r=el.getBoundingClientRect();
    return r.width>1&&r.height>1&&r.left>=rect.left-1&&r.right<=rect.right+1&&r.top>=rect.top-1&&r.bottom<=rect.bottom+1;
   };
   const r=undo?.getBoundingClientRect();
   // Centre and edge midpoints stay inside the rounded button.
   const hit=r&&r.width>=44&&r.height>=44&&[
    [r.width/2,r.height/2],[2,r.height/2],[r.width-2,r.height/2],[r.width/2,2],[r.width/2,r.height-2]
   ].every(([x,y])=>undo.contains(document.elementFromPoint(r.x+x,r.y+y)));
   return {overlap,owner:owner?.textContent,shown:owner&&!owner.closest('.workspace-notice-action-only')&&visible(owner),action:undo?.getAttribute('aria-label'),hit,
    focus:document.activeElement?.id,point:r&&[r.x+r.width/2,r.y+r.height/2]};
  });
  const note=JSON.stringify({width,label,state});
  assert.deepEqual(state.overlap,[],note);
  assert.equal(state.owner,actor?'Герой':'',note);
  if(actor)assert.ok(state.shown,note);
  if(label==='restored')assert.equal(state.action,undefined,note);
  else{
   assert.equal(state.action,actor?'Отменить изменение героя':'Отменить',note);
   assert.ok(state.hit,note);
  }
  assert.equal(state.focus,focus,note);
  return state.point;
 };
 const ready=()=>l('#sync-status[data-state=ready]').waitFor();
 const problem=()=>l('#sync-status[data-state=problem]').waitFor();
 const id=()=>l('.play-screen').getAttribute('data-play-summon-id');
 const turn=async(max)=>{
  await tap('#play-turn-action');
  await l('#play-turn-form [name=remaining]').fill('0');
  await l('#play-turn-form [name=maximum]').fill(String(max));
  await tap('#play-turn-form button[type=submit]');
 };
 const verify=async(actor,round,actions)=>{
  assert.equal(await id(),actor);
  assert.equal(await l('#play-round-label').textContent(),String(round));
  assert.deepEqual(await l('[data-turn-remaining]').allTextContents(),['1',String(actions),'1','1']);
 };
 const retry=async()=>{
  await Promise.all([p.waitForRequest(endpoint),p.evaluate(()=>window.dispatchEvent(new Event('online')))]);
  await ready();await frame(p);
 };
 const release=Promise.withResolvers(),restore=Promise.withResolvers(),commands=[],errors=[];
 p.on('pageerror',e=>errors.push(e.message));
 try{
  await new Promise((ok,fail)=>fixture.server.once('error',fail).listen(4337,'127.0.0.1',ok));
  await p.addInitScript(t=>localStorage.setItem('skaz-theme',t),theme);
  await p.goto(origin+'/#play');await ready();
  assert.equal(await l('body').getAttribute('data-theme'),theme);
  if(contrast)assert.ok(await p.evaluate(()=>matchMedia('(forced-colors: active) and (prefers-reduced-motion: reduce)').matches));
  const before=await read();
  await tap('#play-battle-toggle');
  await turn(2);
  const addRaven=async hp=>{
   await tap('#play-summons');
   if(await id())await tap('#play-summon-new');
   await l('#play-summon-form [name=name]').fill('Ворон');
   await l('#play-summon-hp').fill(hp);
   await l('#play-summon-form [name=maximum]').fill('12');
   await tap('#play-summon-form [type=submit]');
   return id();
  };
  const raven=await addRaven('7');
  assert.ok(raven);
  await turn(3);await verify(raven,1,0);
  let twin;
  if(draft){
   twin=await addRaven('9');
   assert.ok(twin&&twin!==raven);
   await tap('#play-actor-prev');await verify(raven,1,0);
  }
  await tap('#play-actor-prev');await verify(null,1,0);
  await p.route(endpoint,async route=>{
   commands.push(route.request().postDataJSON());
   const index=commands.length;
   const response=await route.fetch();
   if(index===1)await release.promise;
   if(draft&&index===3)await restore.promise;
   await route.fulfill(index===1||index===3?{response,body:'{'}:{response});
  });
  await Promise.all([p.waitForRequest(endpoint),tap('[data-play-cast$=":magic-missile"]')]);
  await tap('#play-actor-next');await verify(raven,1,0);
  await controls('pending',raven,'play-actor-next');
  await tap('#play-next-round');await verify(raven,2,3);
  await p.setViewportSize({width:height,height:width});await frame(p);
  release.resolve();await problem();
  await controls('problem',raven,'play-next-round');
  const spent=await read();
  assert.equal(spent.state.slots[1],0);
  assert.equal(spent.revision,before.revision+1);
  await retry();await verify(raven,2,3);
  await controls('confirmed',raven,'play-next-round');
  if(draft){
   await editDuringRestore({p,tap,l,restore,problem,retry,width,height});
   await verify(raven,2,3);
  }else if(tab){
   const undo=p.getByRole('button',{name:'Отменить изменение героя',exact:true});
   const focused=node=>node.evaluate(el=>el===document.activeElement&&el.matches(':focus-visible'));
   const last=l(library);
   for(let i=0;i<40&&!await focused(last);i++)await p.keyboard.press('Tab');
   assert.ok(await focused(last));
   await p.keyboard.press('Tab');await frame(p);
   assert.ok(await focused(undo));
   if(contrast)await checkContrast(undo);
   await p.setViewportSize({width,height});await frame(p);
   assert.ok(await focused(undo));
   if(contrast)await checkContrast(undo);
   assert.ok(await l('#toast [data-resource-owner]').evaluate(el=>{
    const rect=el.getBoundingClientRect();
    // The label intentionally passes pointer events through to the page.
    const box=el.closest('#toast').getBoundingClientRect();
    return !el.closest('.workspace-notice-action-only')&&rect.width>1&&rect.height>1&&
     rect.left>=Math.max(0,box.left)-1&&rect.right<=Math.min(innerWidth,box.right)+1&&
     rect.top>=Math.max(0,box.top)-1&&rect.bottom<=Math.min(innerHeight,box.bottom)+1;
   }),'hero label visible after keyboard scroll and rotation');
   if(contrast&&proof)await p.screenshot({path:resolve(proof,'undo-focus-'+width+'.png')});
   await p.keyboard.press('Enter');await problem();
   assert.ok(await focused(last));
  }else if(direct){
   await p.getByRole('button',{name:'Отменить изменение героя',exact:true}).press('Enter');
   await problem();
  }else{
   await tap('#play-actor-prev');await verify(null,2,2);
   const point=await controls('hero',null,'play-actor-prev');
   await p.touchscreen.tap(...point);await problem();
   await tap('#play-actor-next');
  }
  await verify(raven,2,3);
  if(direct)assert.equal(await p.evaluate(()=>document.activeElement?.id),'play-next-round');
  if(!draft){
   assert.equal(await l('#toast.show [data-resource-status]').textContent(),'в очереди');
   if(!tab)await p.setViewportSize({width,height});
   await frame(p);
   await retry();await verify(raven,2,3);
   if(tab)assert.ok(await l(library).evaluate(el=>el===document.activeElement&&el.matches(':focus-visible')));
   await controls('restored',raven,tab?'':direct?'play-next-round':'play-actor-next');
  }
  await p.reload();await ready();await verify(raven,2,3);
  const checkHits=async current=>{
   const summary=l('#workspace-health');
   assert.equal((await summary.locator('strong').innerText()).replace(/\s/g,''),current+'/12');
   assert.deepEqual(await summary.locator('progress').evaluate(el=>[el.value,el.max]),[current,12]);
  };
  await checkHits(draft?0:7);
  if(draft){
   await tap('#play-summons');
   assert.deepEqual(await l('[data-play-select-summon]').evaluateAll(nodes=>nodes.map(el=>el.dataset.playSelectSummon)),['',raven,twin]);
   await p.keyboard.press('Escape');await frame(p);
   await tap('#play-actor-next');assert.equal(await id(),twin);
   await checkHits(9);
   await tap('#play-actor-prev');await verify(raven,2,3);
  }
  await tap('#play-actor-prev');await verify(null,2,2);
  const end=await read();
  assert.equal(commands.length,4);
  assert.deepEqual(commands[0],commands[1]);
  assert.deepEqual(commands[2],commands[3]);
  assert.ok(commands[0].mutationId);
  assert.equal(commands[2].targetMutationId,commands[0].mutationId);
  assert.notEqual(commands[2].mutationId,commands[0].mutationId);
  assert.deepEqual(end.state,before.state);
  assert.deepEqual(end.context,before.context);
  assert.equal(end.revision,before.revision+2);
  assert.deepEqual(errors,[]);
  console.log(width,height,theme,method,'OK');
 }catch(e){
  console.error(errors,width,commands.length,await p.evaluate(()=>[document.activeElement?.id,document.querySelector('#toast')?.innerText,document.querySelector('#sync-status')?.dataset.state]));
  throw e;
 }finally{restore.resolve();release.resolve();await p.close();if(fixture.server.listening)await fixture.stop()}
}
// The server accepts the slot before navigation but the receipt arrives only
// after rotation. A replay must keep the same mutation and the current focus.
async function campaignRound(browser,width,height,theme,lost){
 const page=await browser.newPage({viewport:{width:1512,height:982},hasTouch:true});
 const fixture=createQuickAccessFixture({campaignPeople:true});
 const hold=Promise.withResolvers(),saved=Promise.withResolvers(),commands=[],errors=[];
 const locator=selector=>page.locator(selector);
 const status=state=>locator('#sync-status[data-state='+state+']').waitFor();
 const people=locator('.campaign-sections [data-target=people][aria-current=page]');
 const focused=()=>people.evaluate(el=>{
  const box=el.getBoundingClientRect();
  return el===document.activeElement&&el.contains(document.elementFromPoint(box.x+box.width/2,box.y+box.height/2));
 });
 try{
  await new Promise((ok,no)=>fixture.server.once('error',no).listen(4337,'127.0.0.1',ok));
  page.setDefaultTimeout(7500);
  const initial=await read();
  page.on('pageerror',err=>errors.push(err.message));
  await page.route(endpoint,async route=>{
   commands.push(route.request().postDataJSON());
   const first=commands.length===1;
   const response=await route.fetch().catch(error=>{saved.resolve(error.message);throw error});
   saved.resolve(response.status());
   await hold.promise;
   if(first&&lost)await route.abort('failed');
   else await route.fulfill({response});
  });
  await page.addInitScript(color=>localStorage.setItem('skaz-theme',color),theme);
  await page.goto(origin+'/#play');
  await status('ready');
  await locator('#play-battle-toggle').tap();
  await locator('#play-next-round').tap();
  const round=()=>locator('#play-round-label').textContent();
  assert.equal(await round(),'2');
  await Promise.all([
   page.waitForRequest(endpoint),
   locator('#quick-resource-list button[data-resource=slot1][data-delta="-1"]').last().tap()
  ]);
  assert.equal(await saved.promise,200);
  assert.equal((await read()).revision,initial.revision+1);
  await locator('[data-campaign-people-shortcut]:visible svg').tap();
  await people.focus();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Shift+Tab');
  await page.setViewportSize({width,height});
  await frame(page);
  await frame(page);
  assert.ok(await focused(),'before receipt '+width);
  hold.resolve();
  if(lost){
   await status('problem');
   await frame(page);
   assert.ok(await focused(),'lost receipt '+width);
   await page.evaluate(()=>window.dispatchEvent(new Event('online')));
  }
  await status('ready');
  await frame(page);
  assert.ok(await focused(),'after receipt '+width);
  await locator('nav:visible [data-page=spells]:visible svg').tap();
  await locator('#magic-slot-balances').waitFor();
  await locator('nav:visible [data-page=play]:visible svg').tap();
  assert.equal(await round(),'2');
  await locator('#play-next-round').tap();
  assert.equal(await round(),'3');
  const end=await read();
  assert.equal(commands.length,lost?2:1);
  if(lost)assert.deepEqual(commands[0],commands[1]);
  assert.equal(end.revision,initial.revision+1);
  assert.deepEqual(end.context,initial.context);
  assert.equal(end.state.slots[1],initial.state.slots[1]-1);
  assert.deepEqual(errors,[]);
  console.log(width,height,theme,lost?'replay':'delayed','OK');
 }finally{
  hold.resolve();
  await page.close();
  if(fixture.server.listening)await fixture.stop();
 }
}

const browser=await chromium.launch({...(process.env.SKAZ_QA_ENGINE?{executablePath:process.env.SKAZ_QA_ENGINE}:{channel:'msedge'}),args:large?['--blink-settings=minimumFontSize=24']:[]});
async function run(){
 if(campaign){
  for(const profile of [[568,320,'atlas'],[744,1133,'coal'],[1180,820,'polar'],[390,844,'polar']]){
   for(const lost of [false,true])await campaignRound(browser,...profile,lost);
  }
  return;
 }
 if(!contrast){
  for(const [w,h,t] of [[320,568,'coal'],[568,320,'atlas'],[820,1180,'polar'],[1180,820,'coal'],[1512,982,'atlas']])await check(browser,w,h,t,'draft');
  for(const [w,h,t] of [[1512,982,'polar'],[820,1180,'coal'],[1180,820,'atlas'],[390,844,'polar'],[320,568,'coal']])await check(browser,w,h,t);
  await check(browser,568,320,'atlas','enter');
  await check(browser,744,1133,'polar','enter');
 }
 await check(browser,320,568,'coal','tab');
 await check(browser,1133,744,'atlas','tab');
}
try{await run()}finally{await browser.close()}
