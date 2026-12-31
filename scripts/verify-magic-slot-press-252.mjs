import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {decodeSource} from './art-derivatives.mjs';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';

const [pkg,mode,...extra]=process.argv.slice(2);
if(!pkg||extra.length||mode&&mode!=='--large-type')throw Error('Usage: node scripts/verify-magic-slot-press-252.mjs PLAYWRIGHT_PACKAGE [--large-type]');
const {chromium}=createRequire(resolve(pkg))('playwright');
const origin='http://127.0.0.1:4337';
const url=origin+'/api/resources/change';
const workspace=async()=> (await (await fetch(origin+'/api/workspace')).json());

// Keep the server write. Corrupt only its reply, optionally after a second press.
async function loseNextReply(page,gate){
 await page.route(url,async route=>{
  const response=await route.fetch();
  await gate;
  await route.fulfill({response,body:'{'});
 },{times:1});
}

async function checkLastSlot(page,group,buttons,ready){
 const before=await workspace();
 assert.equal(before.state.slots[1],1);
 const dot=buttons.first();
 const original=await dot.elementHandle();
 const frame=()=>page.evaluate(()=>new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(ok))));
 const read=async()=>{
  await frame();
  return original.evaluate(el=>{
   const box=el.getBoundingClientRect();
   return [el.isConnected,document.activeElement===el,el.contains(document.elementFromPoint(box.x+box.width/2,box.y+box.height/2)),box.x,box.y,scrollY];
  });
 };
 const start=await read();
 assert.deepEqual(start.slice(0,3),[true,false,true]);
 const expected=[true,true,true,...start.slice(3)];
 const gate=Promise.withResolvers();
 await page.route(url,async route=>{await gate.promise;await route.continue()},{times:1});
 try{
  await Promise.all([page.waitForRequest(url),dot.tap()]);
  assert.equal(await group.locator('.tracker-current').textContent(),'0');
  assert.deepEqual(await read(),expected,'last slot moved before acknowledgement');
 }finally{gate.resolve();}
 await ready();
 assert.deepEqual(await read(),expected,'last slot moved after acknowledgement');
 const saved=await workspace();
 assert.equal(saved.revision,before.revision+1);
 assert.deepEqual(saved.state.slots,{...before.state.slots,1:0});
 await Promise.all([page.waitForResponse(url),dot.press('Enter')]);
 await ready();
 assert.deepEqual(await read(),expected,'last slot moved after return');
 const after=await workspace();
 assert.equal(after.revision,before.revision+2);
 assert.deepEqual(after.state,before.state);
 assert.deepEqual(after.context,before.context);
}

async function checkAdjacentCircle(page,ready,{loseReply}){
 const before=await workspace();
 const slots=level=>page.locator('#quick-resource-list button[data-resource=slot'+level+']');
 const first=slots(1).first(),second=slots(2).first();
 const spend=async action=>{
  const [response]=await Promise.all([page.waitForResponse(url),action()]);
  assert.equal(response.status(),200);
  await ready();
 };
 // Start with just one slot left. Keep the same screen point for both
 // presses. A locator would silently follow a moving button.
 assert.equal(before.state.slots[1],1);
 await spend(()=>first.tap());
 await second.scrollIntoViewIfNeeded();
 const point=await second.boundingBox();
 const tap=()=>page.touchscreen.tap(point.x+point.width/2,point.y+point.height/2);
 for(const left of [2,1]){
  if(loseReply&&left===2){
   await loseNextReply(page);
   const [original]=await Promise.all([page.waitForRequest(url),tap()]);
   await page.locator('#sync-status[data-state=problem]').waitFor();
   assert.deepEqual(await second.boundingBox(),point,'error displaced next circle');
   assert.ok(await second.evaluate(el=>el===document.activeElement));
   const saved=await workspace();
   assert.equal(saved.revision,before.revision+2);
   assert.deepEqual(saved.state.slots,{...before.state.slots,1:0,2:2});
   const [retry]=await Promise.all([
    page.waitForRequest(url),
    page.evaluate(()=>window.dispatchEvent(new Event('online')))
   ]);
   assert.ok(original.postDataJSON().mutationId);
   assert.deepEqual(retry.postDataJSON(),original.postDataJSON());
   await ready();
   assert.equal((await workspace()).revision,saved.revision);
  }else await spend(tap);
  const current=await workspace();
  assert.deepEqual(current.state.slots,{...before.state.slots,1:0,2:left});
  assert.deepEqual(await second.boundingBox(),point);
  assert.ok(await second.evaluate(el=>el===document.activeElement));
 }
 assert.equal((await workspace()).revision,before.revision+3);
 await page.keyboard.press('Tab');
 await page.locator('#undo:focus').waitFor();
 await page.keyboard.press('Shift+Tab');
 assert.deepEqual(await second.boundingBox(),point);
 await page.locator('#quick-filter-exhausted').focus();
 await first.waitFor({state:'hidden'});
 await page.locator('#quick-filter-exhausted').press('Enter');
 await first.waitFor();
 for(const button of [first,slots(2).nth(1),slots(2).nth(2)])await spend(()=>button.tap());
 await page.locator('#quick-filter-exhausted').press('Enter');
 const after=await workspace();
 assert.deepEqual(after.state,before.state);
 assert.deepEqual(after.context,before.context);
 assert.equal(after.revision,before.revision+6);
}

async function checkReplay(page,group,buttons,width,height){
 const original=await workspace();
 const commands=[];
 const record=req=>{if(req.url()===url&&req.method()==='POST')commands.push(req.postDataJSON())};
 page.on('request',record);
 let release;
 const gate=new Promise(resolve=>{release=resolve});
 try{
  await loseNextReply(page,gate);
  const sent=page.waitForRequest(url);
  await buttons.nth(2).tap();
  await sent;
  await buttons.nth(1).tap();
  assert.equal(await group.locator('.tracker-current').textContent(),'1');
  release();
  await page.locator('#sync-status[data-state=problem]').waitFor();
  const intermediate=await workspace();
  assert.equal(intermediate.revision,original.revision+1);
  assert.equal(intermediate.state.slots[1],2);
  await page.setViewportSize({width:height,height:width});
  await page.reload();
  await page.locator('#sync-status[data-state=ready]').waitFor();
  const end=await workspace();
  assert.equal(commands.length,3);
  assert.ok(commands.every(command=>command.mutationId));
  assert.deepEqual(commands[0],commands[1]);
  assert.notEqual(commands[1].mutationId,commands[2].mutationId);
  assert.deepEqual(end.context,original.context);
  assert.equal(end.revision,original.revision+2);
  assert.deepEqual(end.state.slots,{...original.state.slots,1:1});
  assert.equal(await group.locator('.tracker-current').textContent(),'1');
  assert.ok(await group.evaluate(el=>!el.hasAttribute('data-resource-pending')));
 }finally{
  release();
  page.off('request',record);
 }
 for(const index of [1,2]){
  const reply=page.waitForResponse(url);
  await buttons.nth(index).tap();
  assert.equal((await reply).status(),200);
  await page.locator('#sync-status[data-state=ready]').waitFor();
 }
 assert.deepEqual((await workspace()).state.slots,original.state.slots);
}

// In Chromium the native tap overlay can briefly cover the entire marker.
async function checkContrast(colorScheme){
 const page=await browser.newPage({viewport:{width:820,height:1180},hasTouch:true,forcedColors:'active',colorScheme});
 try{
  await page.goto(origin+'/#spells');
  const ready=()=>page.locator('#sync-status[data-state=ready]').waitFor();
  await ready();
  const slot=page.locator('#magic-slot-balances button[data-resource=slot1]').nth(2);
  await slot.scrollIntoViewIfNeeded();
  for(const available of [false,true]){
   const marker=slot.locator('.tracker-mark');
   const box=await marker.boundingBox();
   const response=page.waitForResponse(url);
   await slot.tap();
   // A narrow horizontal slice misses the pending badge in the top right.
   const clip={x:box.x-4,y:box.y+box.height/2-2,width:box.width+8,height:4};
   const {pixels,width,channels}=decodeSource(await page.screenshot({clip}));
   const ink=x=>{
    const red=pixels[(width*2+x)*channels];
    return colorScheme==='dark'?red>191:red<64;
   };
   const label=colorScheme+' available='+available;
   assert.equal(ink(1),false,label+' background');
   assert.ok([4,5,6].some(ink),label+' ring');
   assert.equal(ink(Math.floor(width/2)),available,label+' center');
   assert.equal((await response).status(),200);
   await ready();
   assert.deepEqual(await marker.boundingBox(),box,label+' position');
   assert.equal(await marker.evaluate(el=>el.classList.contains('available')),available);
  }
 }finally{await page.close()}
}

async function checkReleaseAfterBack(width,height,from,source,[rx,ry=.5],to,destination,opensDialog=false){
 const page=await browser.newPage({viewport:{width,height},hasTouch:true,isMobile:true,deviceScaleFactor:2});
 page.setDefaultTimeout(5000);
 try{
  const session=await page.context().newCDPSession(page);
  const writes=[];
  page.on('request',req=>{if(req.method()==='POST')writes.push(req.url())});
  await page.goto(origin+'/#'+to);
  await page.locator(destination).first().waitFor();
  await page.evaluate(()=>document.fonts.ready);
  await page.goto(origin+'/#'+from);
  const button=page.locator(source).first();
  await button.waitFor();
  const point=await button.evaluate((el,[rx,ry])=>{
   const r=el.getBoundingClientRect(),x=Math.floor(r.x+r.width*rx),y=Math.floor(r.y+r.height*ry);
   return el.contains(document.elementFromPoint(x,y))?{x,y}:null;
  },[rx,ry]);
  assert.ok(point,'touch starts on '+source);
  const start=await workspace();
  await session.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});
  await page.goBack();
  await page.waitForURL('**/#'+to);
  await page.locator(destination).first().waitFor();
  await page.waitForTimeout(560); // Cross the threshold for restoring a slot.
  assert.ok(await page.evaluate(({x,y,destination})=>document.elementFromPoint(x,y)?.closest(destination)!=null,{...point,destination}),'expected '+destination+' under finger');
  await session.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
  const dialog=page.locator('#dialog[open]');
  assert.equal(await dialog.count(),0,'Back must not activate the new screen on release');
  assert.deepEqual(writes,[],'Back must not spend resources');
  assert.equal((await workspace()).revision,start.revision);
  if(opensDialog){
   await page.touchscreen.tap(point.x,point.y);
   await dialog.waitFor();
  }
  console.log(from,to,width,'release after Back OK');
 }finally{await page.close()}
}

// A resize can put the first circle under a finger held on the second, or vice versa.
async function checkChangingTarget(){
 const page=await browser.newPage({viewport:{width:360,height:950},hasTouch:true});
 page.setDefaultTimeout(5000);
 try{
  const session=await page.context().newCDPSession(page);
  const touch=(type,p)=>session.send('Input.dispatchTouchEvent',{type,touchPoints:p?[p]:[]});
  const settle=()=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(r)))));
  const resize=async width=>{await page.setViewportSize({width,height:950});await settle()};
  const ready=()=>page.locator('#sync-status[data-state=ready]').waitFor();
  let requests=0;
  page.on('request',r=>{if(r.url()===url)requests++});
  await page.goto(origin+'/#play');
  await ready();
  await page.evaluate(()=>document.fonts.ready);
  await settle();
  const start=await workspace();
  const first=page.locator('button[data-tracker][data-resource=slot1]:visible');
  const second=page.locator('button[data-tracker][data-resource=slot2]:visible').first();
  const a=await second.boundingBox();
  const last=await first.last().boundingBox();
  const rightEdge=last.x+last.width;
  await resize(390);
  const b=await first.last().boundingBox();
  const point={
   x:(Math.max(a.x,b.x)+Math.min(a.x+a.width,b.x+b.width))/2,
   y:(Math.max(a.y,b.y)+Math.min(a.y+a.height,b.y+b.height))/2
  };
  const underFinger=(button,p)=>button.evaluate((el,p)=>el.contains(document.elementFromPoint(p.x,p.y)),p);
  const hold=()=>new Promise(resolve=>setTimeout(resolve,560)); // Recovery starts at 500 ms.
  for(const long of [false,true]){
   for(const [from,to,width] of [[first.last(),second,360],[second,first.last(),390]]){
    const context=JSON.stringify({mode,long,width,point});
    assert.ok(await underFinger(from,point),context+' start');
    await touch('touchStart',point);
    await resize(width);
    assert.ok(await underFinger(to,point),context+' replacement');
    if(long)await hold();
    await touch('touchEnd');
    await settle();
    await ready();
    const current=await workspace();
    assert.equal(requests,0,context);
    assert.equal(current.revision,start.revision,context);
    assert.deepEqual(current.state.slots,start.state.slots,context);
   }
  }
  // After reflow, empty space is not permission to restore the original slot.
  // Target the centre of the actual gutter after reflow. A fractional point
  // near its edge can hit the neighbouring circle in Chromium.
  const gap={x:Math.round((rightEdge+a.x)/2),y:point.y};
  assert.ok(gap.x>rightEdge&&gap.x<a.x,'no interior point between circles');
  for(const long of [false,true]){
   assert.ok(await first.evaluateAll((buttons,p)=>{
    const hit=document.elementFromPoint(p.x,p.y);
    return buttons.some(button=>button.contains(hit));
   },gap),'press starts on a first-circle slot');
   await touch('touchStart',gap);
   await resize(360);
   assert.ok(await page.evaluate(p=>!document.elementFromPoint(p.x,p.y)?.closest('button'),gap),'release in a gap');
   if(long)await hold();
   await touch('touchEnd');await settle();await ready();
   assert.equal(requests,0,'unexpected change after release outside a slot, hold='+long);
   assert.equal((await workspace()).revision,start.revision);
   await resize(390);
  }
  // An intentional hold still restores one, and the next tap spends exactly one.
  const box=await first.first().boundingBox();
  const center={x:box.x+box.width/2,y:box.y+box.height/2};
  assert.ok(await underFinger(first.first(),center));
  await touch('touchStart',center);
  await hold();
  const restored=page.waitForResponse(url);
  await touch('touchEnd');
  await restored;
  await ready();
  await settle();
  assert.equal(requests,1);
  assert.deepEqual((await workspace()).state.slots,{...start.state.slots,1:4});
  await Promise.all([page.waitForResponse(url),first.last().tap()]);
  await ready();
  const end=await workspace();
  assert.equal(requests,2);
  assert.equal(end.revision,start.revision+2);
  assert.deepEqual(end.state.slots,start.state.slots);
  console.log('changing target, intentional hold and tap OK');
 }finally{await page.close()}
}

async function checkCrestClearance(){
 const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true});
 try{
  page.setDefaultTimeout(5000);
  const cdp=await page.context().newCDPSession(page);
  await page.goto(origin+'/#spells');
  const ready=()=>page.locator('#sync-status[data-state=ready]').waitFor();
  await ready();
  const start=await workspace();
  const panel=page.locator('#magic-slot-balances');
  const group=panel.locator('[data-resource-key=slot1]');
  const first=group.locator('button').first();
  const settle=()=>page.evaluate(()=>new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(ok))));
  for(const [width,height,left] of [[390,844,0],[320,568,0],[320,568,26],[568,320,36],[820,1180,0],[1180,820,0],[390,844,0]]){
   await page.setViewportSize({width,height});
   await cdp.send('Emulation.setSafeAreaInsetsOverride',{insets:{left,right:0,top:0,bottom:0}});
   await settle();
   const layout=await panel.evaluate(el=>{
    const rect=node=>node.getBoundingClientRect();
    const logo=rect(document.querySelector('#session-menu-trigger'));
    const controls=[...el.querySelectorAll('.tracker-name,.resource-dots button')].map(rect);
    const dots=[...el.querySelectorAll('[data-resource-key=slot1] button')].map(rect);
    return {gap:Math.min(...controls.map(r=>r.left))-logo.right,
     rows:new Set(dots.map(r=>r.top)).size,targets:dots.length,min:Math.min(...dots.map(r=>Math.min(r.width,r.height))),
     overflow:el.scrollWidth-el.clientWidth};
   });
   assert.ok(layout.gap>=4&&layout.targets===4&&layout.min>=44&&layout.overflow<=1,JSON.stringify({width,height,left,layout}));
   if(!left)assert.equal(layout.rows,1);
  }
  // Manual scroll puts the button level with the fixed logo. Locator.tap()
  // can scroll the target into view and conceal the original obstruction.
  await first.evaluate(el=>window.scrollBy(0,el.getBoundingClientRect().top-8));
  await settle();
  const point=await first.evaluate(el=>{
   const r=el.getBoundingClientRect(),logo=document.querySelector('#session-menu-trigger').getBoundingClientRect();
   const x=r.left+3,y=logo.top+logo.height/2;
   return {x,y,hit:y>r.top&&y<r.bottom&&el.contains(document.elementFromPoint(x,y))};
  });
  assert.ok(point.hit,JSON.stringify(point));
  // Tap the other side of the same boundary. A rotation with the menu
  // open must not spend a slot or move the target on returning.
  const writes=[];
  page.on('request',req=>{if(req.url()===url)writes.push(req.method())});
  const trigger=page.locator('#session-menu-trigger');
  const menuOpen=()=>page.locator('#session-menu[open]').count();
  const edge=()=>trigger.evaluate(el=>{
   const r=el.getBoundingClientRect();
   const x=r.right-3,y=r.top+r.height/2;
   return {x,y,hit:el.contains(document.elementFromPoint(x,y)),focused:document.activeElement===el};
  });
  const slotBox=await first.boundingBox();
  const crest=await edge();
  assert.ok(crest.hit);
  await page.touchscreen.tap(crest.x,crest.y);
  await settle();
  assert.equal(await menuOpen(),1);
  for(const [width,height,left] of [[844,390,36],[390,844,0]]){
   await page.setViewportSize({width,height});
   await cdp.send('Emulation.setSafeAreaInsetsOverride',{insets:{left,right:0,top:0,bottom:0}});
   await settle();
   assert.equal(await menuOpen(),1);
   const logo=await trigger.boundingBox();
   assert.ok(logo.x>=left&&logo.width>=44&&logo.height>=44);
  }
  await page.keyboard.press('Escape');
  await settle();
  assert.equal(await menuOpen(),0);
  assert.deepEqual(await edge(),{...crest,focused:true});
  assert.ok(await first.evaluate((el,{x,y})=>el.contains(document.elementFromPoint(x,y)),point));
  assert.deepEqual(await first.boundingBox(),slotBox);
  assert.deepEqual(writes,[]);
  assert.equal((await workspace()).revision,start.revision);
  await Promise.all([page.waitForResponse(url),page.touchscreen.tap(point.x,point.y)]);
  await ready();
  assert.equal((await workspace()).state.slots[1],start.state.slots[1]-1);
  await Promise.all([page.waitForResponse(url),group.locator('button').last().tap()]);
  await ready();
  const end=await workspace();
  assert.deepEqual(end.state.slots,start.state.slots);
  assert.equal(end.revision,start.revision+2);
  assert.equal(await page.locator('#session-menu[open]').count(),0);
  console.log('crest clearance, menu rotation, left-edge tap and restore OK');
 }finally{await page.close()}
}

const fixture=createQuickAccessFixture();
const engine=process.env.SKAZ_QA_ENGINE?{executablePath:process.env.SKAZ_QA_ENGINE}:{channel:'msedge'};
const browser=await chromium.launch({...engine,args:mode?['--blink-settings=minimumFontSize=24']:[]});
try{
 await new Promise((ok,fail)=>{fixture.server.once('error',fail);fixture.server.listen(4337,'127.0.0.1',ok)});
 const read=async()=> (await workspace()).state.slots;
 const baseline=await read();
 assert.equal(baseline[1],3);
 await checkCrestClearance();
 const slots='button[data-tracker][data-resource=slot1]:visible';
 if(mode){
  await checkReleaseAfterBack(1180,820,'spells',slots,[.5],'play','[data-play-read="spell"]',true);
 }else{
  await checkReleaseAfterBack(390,950,'inventory','.inventory-search button[type=submit]',[.2],'spells','[data-resource=slot2][data-tracker]');
  await checkReleaseAfterBack(820,1180,'play','[data-play-cast-level$=":cure-wounds"][data-level="2"]',[.8,.88],'inventory','[data-inventory-delta="-1"]');
  await checkReleaseAfterBack(360,950,'play',slots+' >> nth=-1',[.5],'spells','#edit-sheet-magic',true);
 }
 await checkChangingTarget();
 for(const scheme of ['dark','light']){
  await checkContrast(scheme);
  assert.deepEqual(await read(),baseline);
 }
 for(const [width,height,theme] of [[320,568,'polar'],[820,1180,'atlas'],[1180,820,'coal'],[1512,982,'polar']]){
  const page=await browser.newPage({viewport:{width,height},hasTouch:true});
  page.setDefaultTimeout(5000);
  let release;
  try{
   const gate=new Promise(resolve=>{release=resolve});
   const writes=[];
   page.on('request',req=>{if(req.url()===url)writes.push(req.method())});
   await page.addInitScript(t=>localStorage.setItem('skaz-theme',t),theme);
   await page.goto(origin+'/#spells');
   const ready=()=>page.locator('#sync-status[data-state=ready]').waitFor();
   await ready();
   const panel=page.locator('.magic-resources');
   const hint=panel.locator('.tracker-hint');
   assert.equal(await hint.count(),1);
   assert.ok(await hint.isVisible());
   assert.ok(await panel.locator('.resource-dots button').evaluateAll(nodes=>nodes.length>0&&nodes.every(el=>{
    const {width,height}=el.getBoundingClientRect();
    return width>=44&&height>=44;
   })),'У ячеек остаётся зона касания 44×44');
   assert.ok(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'Панель не выходит за границы');
   assert.equal(await panel.locator('.resource-group .tracker-hint').count(),0);
   const group=page.locator('#magic-slot-balances [data-resource-key="slot1"]');
   const buttons=group.locator('.resource-dots button');
   const first=buttons.nth(2),second=buttons.nth(1);
   await group.evaluate(el=>el.scrollIntoView({block:'center'}));
   const originals=await buttons.elementHandles();
   const position=()=>second.evaluate(el=>{
    const box=el.getBoundingClientRect();
    return [box.left,box.top,scrollY];
   });
   const before=await position();
   await page.route(url,async route=>{await gate;await route.continue()},{times:1});
   const pending=page.waitForRequest(url);
   await first.tap();
   await pending;
   assert.equal(await group.locator('.tracker-current').textContent(),'2');
   assert.ok(await group.evaluate(el=>el.hasAttribute('data-resource-pending')));
   const settled=async response=>{
    assert.equal((await response).status(),200);
    await ready();
   };
   // The first reply arrives while the player holds the next slot down.
   const box=await second.boundingBox();
   await page.mouse.move(box.x+box.width/2,box.y+box.height/2);
   await page.mouse.down();
   const reply=page.waitForResponse(url);
   release();
   await settled(reply);
   assert.ok(await originals[1].evaluate(el=>el.isConnected&&el===document.activeElement));
   assert.deepEqual(await position(),before);
   const spend=page.waitForResponse(url);
   await page.mouse.up();
   await settled(spend);
   assert.deepEqual(await read(),{...baseline,1:1});
   await checkLastSlot(page,group,buttons,ready);
   for(const button of [second,first]){
    const restore=page.waitForResponse(url);
    await button.press('Enter');
    await settled(restore);
   }
   assert.deepEqual(await read(),baseline);
   assert.deepEqual(writes,Array(6).fill('POST'));
   assert.deepEqual(await position(),before);
   assert.ok(await group.evaluate(el=>!el.hasAttribute('data-resource-pending')));
   for(const button of originals)assert.ok(await button.evaluate(el=>el.isConnected));
   await checkReplay(page,group,buttons,width,height);
   console.log(width,height,theme,'spend, restore and replay OK');
  }finally{release?.();await page.close()}
 }
 // A long press restores one. An immediate ordinary press must spend it again,
 // even before the server confirms the restoration.
 for(const [route,selector] of [['spells','#magic-slot-balances'],['play','#quick-resource-list']]){
  const page=await browser.newPage({viewport:{width:1180,height:820},hasTouch:true});
  page.setDefaultTimeout(5000);
  let release;
  try{
   await page.goto(origin+'/#'+route);
   const ready=()=>page.locator('#sync-status[data-state=ready]').waitFor();
   await ready();
   const slots=page.locator(selector+' button[data-resource=slot1]');
   const second=slots.nth(1);
   const tap=async button=>{
    const response=page.waitForResponse(url);
    await button.tap();
    assert.equal((await response).status(),200);
    await ready();
   };
   await tap(slots.nth(2));
   await tap(second);
   assert.equal((await read())[1],1);
   const gate=new Promise(resolve=>{release=resolve});
   await page.route(url,async request=>{await gate;await request.continue()},{times:1});
   const started=page.waitForRequest(url);
   await second.click({delay:600});
   await started;
   assert.equal(await second.getAttribute('data-delta'),'-1',route+' spend after hold');
   await second.tap();
   release();
   await ready();
   assert.equal((await read())[1],1);
   if(route==='play'){
    await checkAdjacentCircle(page,ready,{loseReply:true});
    await checkAdjacentCircle(page,ready,{loseReply:false});
    console.log('adjacent circles: replay and ordinary presses OK');
   }
   await tap(second);
   await tap(slots.nth(2));
   assert.deepEqual(await read(),baseline);
   console.log(route,'hold and spend OK');
  }finally{release?.();await page.close()}
 }
}finally{
 await browser.close();
 if(fixture.server.listening)await fixture.stop();
}
