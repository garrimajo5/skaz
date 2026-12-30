import assert from 'node:assert/strict';
import {holdEnter} from './hold-enter-252.mjs';
import {createRequire} from 'node:module';
import {resolve,join} from 'node:path';
import {mkdirSync} from 'node:fs';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';

const [pkg,dir,mode]=process.argv.slice(2);
if(!pkg||!dir||mode&&mode!=='--large-type')throw new Error('Usage: node scripts/verify-play-rail-focus-252.mjs PLAYWRIGHT_PACKAGE REPORT_DIR [--large-type]');
const {chromium}=createRequire(resolve(pkg))('playwright');
const origin='http://127.0.0.1:4337';
const fixture=createQuickAccessFixture({chargedItem:true});
const frame=page=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));

async function verifyFocusedListRotation(page){
 const list=page.locator('#quick-resource-list');
 const resize=async(width,height)=>{
  await page.setViewportSize({width,height});
  await frame(page);await frame(page);
 };
 const check=async visible=>{
  const state=await list.evaluate(el=>{
   const box=el.getBoundingClientRect();
   const hit=y=>el.contains(document.elementFromPoint(box.left+box.width/2,y));
   return {focused:el.matches(':focus-visible'),visible:hit(box.top+4)&&hit(box.bottom-4),above:box.bottom<0};
  });
  assert.deepEqual(state,{focused:true,visible,above:!visible},JSON.stringify(page.viewportSize()));
 };
 await resize(320,568);
 await list.focus();
 await page.keyboard.press('Shift+Tab');
 await page.keyboard.press('Tab');
 await frame(page);
 await check(true);
 await list.evaluate(el=>{el.scrollLeft=el.scrollWidth;});
 await frame(page);
 await resize(740,320);
 await check(true);
 assert.ok(await list.evaluate(el=>el.scrollWidth<=el.clientWidth||el.scrollLeft>0));
 await page.screenshot({path:join(dir,'focused-list-740.png')});
 // A browser can report the top cutout after finishing the rotation.
 const session=await page.context().newCDPSession(page);
 const inset=top=>session.send('Emulation.setSafeAreaInsetsOverride',{insets:{left:0,right:0,top,bottom:0}});
 try{
  await list.evaluate(el=>window.scrollBy({top:el.getBoundingClientRect().top-10,behavior:'instant'}));
  await frame(page);
  assert.ok(await list.evaluate(el=>Math.abs(el.getBoundingClientRect().top-10)<=1));
  await inset(32);
  await frame(page);await frame(page);
  await check(true);
  assert.ok(await list.evaluate(el=>el.getBoundingClientRect().top>=32));
 }finally{
  await inset(0);
  await session.detach();
 }
 await resize(320,568);
 await check(true);
 // The compact layout removes the desktop filter. Follow its focus through
 // a second rotation before the player reaches the first slot.
 await resize(1512,982);
 const filter=page.locator('#quick-filter-exhausted');
 await filter.focus();
 await page.keyboard.press('Shift+Tab');
 await page.keyboard.press('Tab');
 await frame(page);
 assert.ok(await filter.evaluate(el=>el.matches(':focus-visible')));
 await resize(320,568);
 await check(true);
 await resize(740,320);
 await check(true);
 await page.keyboard.press('Tab');
 await frame(page);
 assert.ok(await list.locator('button:visible').first().evaluate(el=>{
  const box=el.getBoundingClientRect();
  return el.matches(':focus-visible')&&el.contains(document.elementFromPoint(box.left+box.width/2,box.top+box.height/2));
 }));
 await page.keyboard.press('Shift+Tab');
 await frame(page);
 await check(true);
 await resize(320,568);
 await check(true);
 // Scrolling to read the actions must not pull the player back to the list.
 await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));
 await frame(page);
 await check(false);
 await resize(740,320);
 await check(false);
}

async function verifyResourceTabOrder(page){
 for(const [width,height] of [[390,844],[320,568],[844,390],[820,1180],[1180,820],[1512,982]]){
  await page.setViewportSize({width,height});await frame(page);
  const controls=page.locator('.play-resources :is(button:enabled,summary):visible');
  // Assert the fixture independently of the visible controls, then walk any extras too.
  const keys=await controls.evaluateAll(nodes=>nodes.map(el=>el.id||el.dataset.resource));
  const count=keys.length;
  const actions=width>=1000?['play-resource-toggle','quick-filter-exhausted']:['skip-to-summons'];
  for(const id of ['rest','quick-tools-toggle',...actions])assert.ok(keys.includes(id),width+' '+id);
  for(const [id,n] of Object.entries({slot1:4,slot2:3,slot3:2,inspiration:4})){
   assert.equal(keys.filter(key=>key===id).length,n,width+' '+id);
  }
  // The keyboard can also stop on a scrollable region between the buttons.
  const regions=await page.locator('.play-resources [tabindex]:visible').count();
  let forward;
  await controls.first().focus();
  for(const key of ['Tab','Shift+Tab']){
   const seen=new Set();
   for(let i=0;i<count+regions;i++){
    await frame(page);
    const active=await controls.evaluateAll(nodes=>{
     const el=document.activeElement,box=el.getBoundingClientRect();
     return {index:nodes.indexOf(el),id:el.id||el.dataset.resource,inside:!!el.closest('.play-resources'),
      hit:el.contains(document.elementFromPoint(box.x+box.width/2,box.y+box.height/2))};
    });
    const context=JSON.stringify({width,height,key,active,seen:seen.size,count});
    assert.ok(active.inside,context);
    if(active.index>=0){
     assert.ok(active.hit&&!seen.has(active.index),context);
     seen.add(active.index);
    }
    if(seen.size===count)break;
    await page.keyboard.press(key);
   }
   assert.equal(seen.size,count);
   if(key==='Tab')forward=[...seen];
   else assert.deepEqual([...seen],forward.reverse());
  }
  console.log(width,height,count,'reachable in both directions');
 }
}

async function verifyLongRail(browser){
 const wizardCounters=Array.from({length:8},(_,i)=>({
  id:'counter-frost-00'+i,name:'Сила ледяной бури '+(i+1),current:i+1,max:10
 }));
 const game=createQuickAccessFixture({wizardBook:true,wizardCounters});
 const page=await browser.newPage({viewport:{width:1180,height:820}});
 page.setDefaultTimeout(6000);
 try{
  await new Promise((ok,fail)=>game.server.once('error',fail).listen(4337,'127.0.0.1',ok));
  await page.goto(origin+'/#play');
  const list=page.locator('#quick-resource-list');
  await list.waitFor();
  await page.evaluate(()=>document.fonts.ready);
  await list.focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await frame(page);
  assert.ok(await list.evaluate(el=>el.getBoundingClientRect().height>innerHeight));
  const position=()=>list.evaluate(el=>el.getBoundingClientRect().top);
  for(const [offset,height] of [[8,819],[240,820],[-120,819]]){
   await list.evaluate((el,y)=>window.scrollBy({top:el.getBoundingClientRect().top-y,behavior:'instant'}),offset);
   await frame(page);
   const before=await position();
   assert.ok(Math.abs(before-offset)<=1);
   await page.setViewportSize({width:1180,height});
   await frame(page);await frame(page);
   assert.ok(await list.evaluate(el=>el.matches(':focus-visible')));
   assert.ok(Math.abs(await position()-before)<=1,'list shifted from '+before);
  }
  await page.setViewportSize({width:568,height:320});
  await frame(page);await frame(page);
  assert.ok(await list.evaluate(el=>{
   const box=el.getBoundingClientRect();
   return el.matches(':focus-visible')&&[box.top+4,box.bottom-4].every(y=>el.contains(document.elementFromPoint(box.left+box.width/2,y)));
  }));
 }finally{
  await page.close();
  if(game.server.listening)await game.stop();
 }
}

async function verifyEmptyRail(browser,exhausted,loss=null){
 const wizardCounters=exhausted?[{id:'slot-first-111',name:'Ячейки первого круга',current:0,max:4}]:[];
 const empty=createQuickAccessFixture({wizardBook:true,wizardCounters});
 const page=await browser.newPage({viewport:{width:1180,height:820}});
 page.setDefaultTimeout(6000);
 try{
  await new Promise((ok,fail)=>empty.server.once('error',fail).listen(4337,'127.0.0.1',ok));
  await page.goto(origin+'/#play');
  const tools=page.locator('#quick-tools-toggle');
  await tools.waitFor();
  const list=page.locator('#quick-resource-list');
  assert.equal(await list.locator('.resource-group').count(),wizardCounters.length);
  if(exhausted){
   const filter=page.locator('#quick-filter-exhausted');
   await filter.focus();
   await frame(page);
   assert.equal(await list.evaluate(e=>e.tabIndex),-1);
   await page.setViewportSize({width:820,height:1180});
   await list.and(page.locator(':focus')).waitFor();
   assert.ok(await list.evaluate(e=>e.tabIndex===0&&e.clientHeight>0));
   await page.setViewportSize({width:1180,height:820});
   await filter.and(page.locator(':focus')).waitFor();
   await frame(page);
   assert.equal(await list.evaluate(e=>e.tabIndex),-1);
   await page.keyboard.press('Enter');
   await list.waitFor();
   assert.ok(await list.evaluate(e=>e.tabIndex===0&&e.clientHeight>0));
   const slot=list.locator('button[data-counter-id="slot-first-111"][data-counter-delta="1"]:focus');
   for(let i=0;i<8&&!await slot.count();i++)await page.keyboard.press('Tab');
   assert.equal(await slot.count(),1,'reachable empty slot');
   const read=async()=>await (await fetch(origin+'/api/workspace')).json();
   const before=await read();
   const endpoint=origin+'/api/resources/change';
   const bodies=[];
   if(loss){
    await page.route(endpoint,async route=>{
     bodies.push(route.request().postData());
     if(bodies.length>1)return route.continue();
     if(loss==='response')await route.fetch();
     await route.abort('failed');
    });
    await page.keyboard.press('Enter');
    await page.locator('#sync-status[data-status=resource-pending]').waitFor();
    await page.waitForFunction(()=>document.getElementById('resource-send')?.getAttribute('aria-disabled')!=='true');
    assert.equal((await read()).revision,before.revision+Number(loss==='response'));
    await page.setViewportSize({width:820,height:1180});
    await frame(page);
    await page.locator('#session-menu-trigger').press('Enter');
    await page.locator('#resource-send').waitFor();
   }
   const ready=()=>page.locator('#sync-status[data-state=ready]').waitFor();
   const [reply]=await Promise.all([
    page.waitForResponse(endpoint),
    loss?holdEnter(page,page.locator('#resource-send'),ready):page.keyboard.press('Enter')
   ]);
   assert.equal(reply.status(),200);
   await ready();
   if(loss){
    assert.ok(JSON.parse(bodies[0]).mutationId);
    assert.deepEqual(bodies,[bodies[0],bodies[0]]);
    await page.reload();
    await ready();
   }
   const after=await read();
   assert.equal(after.revision,before.revision+1);
   assert.deepEqual(after.characterSheet.counters.map(row=>row.current),[1]);
   console.log('exhausted rail focus and recovery OK',loss||'direct');
   return;
  }
  assert.equal(await list.isVisible(),false);
  for(const id of ['quick-filter-exhausted','play-resource-toggle']){
   await page.locator('#'+id).focus();
   await frame(page);
   for(const [width,height] of [[820,1180],[1180,820]]){
    await page.setViewportSize({width,height});
    await frame(page);
    await tools.and(page.locator(':focus')).waitFor();
    assert.ok(await tools.evaluate(el=>{
     const r=el.getBoundingClientRect();
     return r.height>=40&&el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
    }),id+' '+width);
    await page.keyboard.press('Tab');
    assert.notEqual(await page.evaluate(()=>document.activeElement.id),'quick-resource-list');
    await page.keyboard.press('Shift+Tab');
    await tools.and(page.locator(':focus')).waitFor();
   }
  }
  console.log('empty rail focus OK');
 }finally{
  await page.close();
  if(empty.server.listening)await empty.stop();
 }
}

async function rotateBeforeSpendReply(page,lost,rotate){
 const saved=Promise.withResolvers();
 const gate=Promise.withResolvers();
 await page.route(origin+'/api/resources/change',async route=>{
  try{
   const response=await route.fetch({timeout:6000});
   saved.resolve(response.status());
   await gate.promise;
   if(lost)await route.abort('failed');
   else await route.fulfill({response});
  }catch(error){saved.reject(error);throw error}
 },{times:1});
 let timer;
 try{
  await page.keyboard.press('Enter');
  const timeout=new Promise((_,reject)=>{
   timer=setTimeout(()=>reject(new Error('Spend did not reach the server')),6500);
  });
  assert.equal(await Promise.race([saved.promise,timeout]),200);
  await rotate();
 }finally{clearTimeout(timer);gate.resolve()}
}

async function verifyFilteredCircle(browser,width,height,theme,lost){
 const wizardCounters=[4,3,3,3,3,2,2,1,1].map((max,i)=>({
  name:'Ячейки '+(i+1)+' круга',id:'manual-level-'+(i+1),current:i===6?0:max,max
 }));
 const game=createQuickAccessFixture({wizardBook:true,wizardCounters});
 const p=await browser.newPage({viewport:{width,height},hasTouch:true});
 const commands=[],errors=[];
 p.setDefaultTimeout(6000);
 try{
  await new Promise((ok,fail)=>game.server.once('error',fail).listen(4337,'127.0.0.1',ok));
  await p.addInitScript(([url,t])=>{if(location.origin===url)localStorage.setItem('skaz-theme',t)},[origin,theme]);
  p.on('pageerror',err=>errors.push(err.message));
  p.on('request',req=>{if(req.url()===origin+'/api/resources/change')commands.push(req.postDataJSON())});
  const ready=()=>p.locator('#sync-status[data-state=ready]').waitFor();
  const read=async()=>await (await fetch(origin+'/api/workspace')).json();
  await p.goto(origin+'/#play');await ready();
  const first=p.locator('.play-spell-row:visible').first().locator('.skaz-art-loaded img');
  await first.waitFor();
  await first.evaluate(img=>img.decode());
  const probe=await p.evaluateHandle(()=>{
   const img=document.querySelector('.play-spell-row .skaz-art-loaded img');
   const items=[...document.querySelectorAll('[data-play-read=item]')];
   const failures=new Set();
   let done=false;
   const source=img.currentSrc;
   img.addEventListener('load',()=>failures.add('reload'));
   const measure=()=>{
    if(done)return;
    if(!img.isConnected||!img.complete||!img.naturalWidth||source!==img.currentSrc)failures.add('image');
    if(!items.length||items.some(item=>!item.isConnected))failures.add('items');
    requestAnimationFrame(measure);
   };
   measure();
   return ()=>{done=true;return [...failures]};
  });
  const dots=p.locator('#quick-resource-list button[data-counter-id]:visible');
  await p.locator('#quick-resource-list').waitFor();
  const list=p.locator('#quick-resource-list');
  const empty=list.locator('button[data-counter-id="manual-level-7"]');
  const readFocus=async index=>{
   await frame(p);await frame(p);
   const report=await empty.nth(index).evaluate(el=>{
    const rect=el.getBoundingClientRect();
    const label=el.closest('.resource-group').querySelector('.tracker-heading');
    const box=label.getBoundingClientRect();
    return {active:el===document.activeElement,visible:el.contains(document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2)),
     label:label.contains(document.elementFromPoint(box.x+4,box.y+4))};
   });
   assert.deepEqual(report,{active:true,visible:true,label:true},JSON.stringify({width,height,index,report}));
   assert.equal(await p.locator('#quick-filter-exhausted').getAttribute('aria-pressed'),'false');
  };
  await dots.first().focus();
  for(let i=0;i<18;i++)await p.keyboard.press('Tab');
  await readFocus(0);
  const rotate=async(w,h,index)=>{
   await p.setViewportSize({width:w,height:h});
   await readFocus(index);
   assert.equal(await p.locator('.play-layout + .play-combat-bar').count(),w>=1000?1:0);
  };
  await rotate(height,width,0);
  await rotate(width,height,0);
  await p.keyboard.press('Tab');await readFocus(1);
  await rotate(height,width,1);
  await p.keyboard.press('Shift+Tab');await readFocus(0);
  await p.keyboard.press('Tab');await readFocus(1);
  await p.keyboard.press('Tab');
  const eighth=list.locator('button[data-counter-id="manual-level-8"]');
  assert.ok(await eighth.evaluate(b=>b===document.activeElement));
  await p.setViewportSize({width,height});await frame(p);
  assert.ok(await eighth.evaluate(b=>b===document.activeElement));
  assert.deepEqual(commands,[]);
  const before=await read();
  await p.keyboard.press('Shift+Tab');await readFocus(1);
  await rotate(height,width,1);
  await p.keyboard.press('Enter');await ready();await frame(p);
  const after=await read();
  assert.equal(commands.length,1);
  assert.equal(after.revision,before.revision+1);
  assert.deepEqual(after.characterSheet.counters,wizardCounters.map((c,i)=>i===6?{...c,current:1}:c));
  assert.deepEqual(after.state.slots,before.state.slots);
  // A restored marker is now the only remaining charge. Commit a spend
  // on the server but deliver its reply only after switching layouts.
  await rotate(width,height,1);
  await p.keyboard.press('Shift+Tab');await readFocus(0);
  await rotateBeforeSpendReply(p,lost,async()=>{
   const spent=await read();
   assert.equal(spent.revision,after.revision+1);
   assert.equal(spent.characterSheet.counters[6].current,0);
   await rotate(height,width,0);
  });
  if(lost){
   await p.locator('#sync-status[data-state=problem]').waitFor();
   await readFocus(0);
   assert.equal(commands.length,2);
   await p.evaluate(()=>window.dispatchEvent(new Event('online')));
  }
  await ready();await readFocus(0);
  assert.equal(commands.length,lost?3:2);
  assert.ok(commands[1].mutationId);
  if(lost)assert.deepEqual(commands[2],commands[1]);
  const undo=p.locator('#toast.show #undo');
  await undo.focus();
  await p.setViewportSize({width,height});await frame(p);await frame(p);
  assert.ok(await undo.evaluate(b=>{
   const r=b.getBoundingClientRect();
   return b===document.activeElement&&b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
  }));
  await p.keyboard.press('Enter');await ready();await frame(p);
  const final=await read();
  assert.equal(commands.length,lost?4:3);
  assert.equal(commands.at(-1).targetMutationId,commands[1].mutationId);
  assert.equal(final.revision,after.revision+2);
  assert.deepEqual(final.characterSheet,after.characterSheet);
  assert.deepEqual(final.state.slots,after.state.slots);
  assert.deepEqual(await probe.evaluate(stop=>stop()),[]);
  assert.deepEqual(errors,[]);
  console.log('filtered circle',width,height,theme,lost?'lost':'delayed','OK');
 }finally{
  try{await p.close()}finally{if(game.server.listening)await game.stop()}
 }
}

const browser=await chromium.launch({...(process.env.SKAZ_QA_ENGINE?{executablePath:process.env.SKAZ_QA_ENGINE}:{channel:'msedge'}),args:mode?['--blink-settings=minimumFontSize=24']:[]});
try{
 for(const [w,h,t] of [[744,1133,'atlas'],[820,1180,'coal'],[982,1512,'polar']]){
  for(const lost of [false,true])await verifyFilteredCircle(browser,w,h,t,lost);
 }
 await verifyLongRail(browser);
 await verifyEmptyRail(browser,false);
 for(const loss of [null,'request','response'])await verifyEmptyRail(browser,true,loss);
 await new Promise((ok,fail)=>{fixture.server.once('error',fail);fixture.server.listen(4337,'127.0.0.1',ok)});
 mkdirSync(dir,{recursive:true});
 const page=await browser.newPage({hasTouch:true,viewport:{width:390,height:844}});
 page.setDefaultTimeout(5000);
 await page.goto(origin+'/#play');
 await page.locator('#sync-status[data-state=ready]').waitFor();
 const ready=page.locator('#quick-resource-list');
 await ready.waitFor();
 await verifyFocusedListRotation(page);
 await verifyResourceTabOrder(page);
 await page.setViewportSize({width:390,height:844});await frame(page);
 await page.locator('#play-battle-toggle').tap();await frame(page);
 for(const [sel,width,height] of [
  ['#quick-filter-exhausted',999,600],
  ['#quick-filter-exhausted',1000,600],
  ['#rest',999,600],
  ['#rest',320,212],
  ['#quick-tools-toggle',820,1180],
  ['#play-turn-reaction',390,844],
  ['#play-turn-attack',320,212],
  ['#rest',1000,600],
  ['#play-turn-action',999,599],
  ['#quick-resource-list button[data-resource=slot3][data-delta="-1"]',320,568],
  ['#quick-resource-list button[data-resource=slot3][data-delta="-1"]',700,212],
 ]){
  await page.setViewportSize({width:1512,height:982});await frame(page);
  const source=page.locator(sel).first();await source.focus();await source.evaluate(el=>el.scrollIntoView({block:'center'}));
  await frame(page);
  assert.ok(await source.evaluate(el=>document.activeElement===el),'focus '+sel);
  await page.setViewportSize({width,height});await frame(page);
  const info=await page.evaluate(()=>{
   const el=document.activeElement,box=el.getBoundingClientRect();
   const pos=document.elementFromPoint(box.left+box.width/2,box.top+box.height/2);
   return {target:el.id||el.dataset.resource,x:Math.round(box.x),y:Math.round(box.y),hit:el.contains(pos)};
  });
  console.log(sel,width,height,info);
  assert.ok(info.hit,sel+' covered');
  assert.ok(await source.evaluate(el=>el===document.activeElement||(!el.getClientRects().length&&document.activeElement.id==='quick-resource-list')),sel);
  if((sel==='#rest'||sel.includes('slot3'))&&width===320)await page.screenshot({path:join(dir,sel.slice(1,10)+'-'+width+'-'+height+'.png')});
 }
 await page.setViewportSize({width:390,height:844});await frame(page);
 const rest=page.locator('#rest');
 await rest.focus();await rest.evaluate(el=>el.scrollIntoView({block:'center'}));await frame(page);
 await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));await frame(page);
 const away=()=>rest.evaluate(el=>[document.activeElement===el,el.getBoundingClientRect().bottom<0]);
 assert.deepEqual(await away(),[true,true]);
 await page.setViewportSize({width:320,height:568});await frame(page);
 assert.deepEqual(await away(),[true,true]);
 await page.setViewportSize({width:1000,height:600});await frame(page);
 const filter=page.locator('#quick-filter-exhausted');
 await filter.focus();await filter.evaluate(el=>el.scrollIntoView({block:'center'}));await frame(page);
 await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));await frame(page);
 assert.ok(await filter.evaluate(el=>el===document.activeElement&&el.getBoundingClientRect().bottom<0));
 await page.setViewportSize({width:999,height:600});await frame(page);
 assert.ok(await ready.evaluate(el=>document.activeElement!==el&&el.getBoundingClientRect().bottom<0));
}finally{
 await browser.close();
 if(fixture.server.listening)await fixture.stop();
}
