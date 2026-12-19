import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';

const [pkg,mode,...extra]=process.argv.slice(2);
if(!pkg||extra.length||mode&&mode!=='--large-type')throw Error('Usage: node scripts/verify-magic-slot-press-252.mjs PLAYWRIGHT_PACKAGE [--large-type]');
const {chromium}=createRequire(resolve(pkg))('playwright');
const origin='http://127.0.0.1:4337';
const url=origin+'/api/resources/change';
async function checkReplay(page,group,buttons,width,height){
 const workspace=async()=> (await (await fetch(origin+'/api/workspace')).json());
 const original=await workspace();
 const commands=[];
 const record=req=>{if(req.url()===url&&req.method()==='POST')commands.push(req.postDataJSON())};
 page.on('request',record);
 let release;
 const gate=new Promise(resolve=>{release=resolve});
 try{
  // Only the response body is lost. The first write has actually reached the server.
  await page.route(url,async route=>{
   const response=await route.fetch();
   await gate;
   await route.fulfill({response,body:'{'});
  },{times:1});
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

const fixture=createQuickAccessFixture();
const browser=await chromium.launch({channel:'msedge',args:mode?['--blink-settings=minimumFontSize=24']:[]});
try{
 await new Promise((ok,fail)=>{fixture.server.once('error',fail);fixture.server.listen(4337,'127.0.0.1',ok)});
 const read=async()=> (await (await fetch(origin+'/api/workspace')).json()).state.slots;
 const baseline=await read();
 assert.equal(baseline[1],3);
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
   for(const button of [second,first]){
    const restore=page.waitForResponse(url);
    await button.press('Enter');
    await settled(restore);
   }
   assert.deepEqual(await read(),baseline);
   assert.deepEqual(writes,['POST','POST','POST','POST']);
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
