import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';

const [pkg,mode,...extra]=process.argv.slice(2);
if(!pkg||extra.length||mode&&mode!=='--large-type')throw Error('Usage: node scripts/verify-round-retry-252.mjs PLAYWRIGHT_PACKAGE_JSON [--large-type]');
const {chromium}=createRequire(resolve(pkg))('playwright');
const origin='http://127.0.0.1:4337';
const endpoint=origin+'/api/resources/change';
const frame=p=>p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
const read=async()=>{
 const response=await fetch(origin+'/api/workspace');
 assert.equal(response.status,200);
 return response.json();
};

async function check(browser,width,height,theme,method='touch'){
 const direct=method==='enter',tab=method==='tab';
 const library='.bottomnav:visible [data-page=library],.sidebar nav:visible [data-page=library]';
 const fixture=createQuickAccessFixture({lastSlot:true});
 const p=await browser.newPage({viewport:{width,height},hasTouch:true,isMobile:width<1000});
 p.setDefaultTimeout(5000);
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
 const release=Promise.withResolvers(),commands=[],errors=[];
 p.on('pageerror',e=>errors.push(e.message));
 try{
  await new Promise((ok,fail)=>fixture.server.once('error',fail).listen(4337,'127.0.0.1',ok));
  await p.addInitScript(t=>localStorage.setItem('skaz-theme',t),theme);
  await p.goto(origin+'/#play');await ready();
  assert.equal(await l('body').getAttribute('data-theme'),theme);
  const before=await read();
  await tap('#play-battle-toggle');
  await turn(2);
  await tap('#play-summons');
  await l('#play-summon-form [name=name]').fill('Ворон');
  await l('#play-summon-hp').fill('7');
  await l('#play-summon-form [name=maximum]').fill('12');
  await tap('#play-summon-form [type=submit]');
  const raven=await id();
  assert.ok(raven);
  await turn(3);await verify(raven,1,0);
  await tap('#play-actor-prev');await verify(null,1,0);
  await p.route(endpoint,async route=>{
   commands.push(route.request().postDataJSON());
   const index=commands.length;
   const response=await route.fetch();
   if(index===1)await release.promise;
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
  if(tab){
   const undo=p.getByRole('button',{name:'Отменить изменение героя',exact:true});
   const focused=node=>node.evaluate(el=>el===document.activeElement&&el.matches(':focus-visible'));
   const last=l(library);
   for(let i=0;i<40&&!await focused(last);i++)await p.keyboard.press('Tab');
   assert.ok(await focused(last));
   await p.keyboard.press('Tab');await frame(p);
   assert.ok(await focused(undo));
   await p.setViewportSize({width,height});await frame(p);
   assert.ok(await focused(undo));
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
  assert.equal(await l('#toast.show [data-resource-status]').textContent(),'в очереди');
  if(!tab)await p.setViewportSize({width,height});
  await frame(p);
  await retry();await verify(raven,2,3);
  if(tab)assert.ok(await l(library).evaluate(el=>el===document.activeElement&&el.matches(':focus-visible')));
  await controls('restored',raven,tab?'':direct?'play-next-round':'play-actor-next');
  await p.reload();await ready();await verify(raven,2,3);
  assert.equal(await l('.play-hp-current').innerText(),'7');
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
  console.error(width,commands.length,await p.evaluate(()=>[document.activeElement?.id,document.querySelector('#toast')?.innerText,document.querySelector('#sync-status')?.dataset.state]));
  throw e;
 }finally{release.resolve();await p.close();if(fixture.server.listening)await fixture.stop()}
}
const browser=await chromium.launch({...(process.env.SKAZ_QA_ENGINE?{executablePath:process.env.SKAZ_QA_ENGINE}:{channel:'msedge'}),args:mode?['--blink-settings=minimumFontSize=24']:[]});
try{
 for(const [w,h,t] of [[1512,982,'polar'],[820,1180,'coal'],[1180,820,'atlas'],[390,844,'polar'],[320,568,'coal']])await check(browser,w,h,t);
 await check(browser,568,320,'atlas','enter');
 await check(browser,744,1133,'polar','enter');
 await check(browser,320,568,'coal','tab');
 await check(browser,1133,744,'atlas','tab');
}finally{await browser.close()}
