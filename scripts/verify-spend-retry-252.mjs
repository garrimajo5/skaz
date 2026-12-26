import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';

const [pkg]=process.argv.slice(2);
const {chromium}=createRequire(resolve(pkg))('playwright');
const origin='http://127.0.0.1:4337';
const potion='srd51:2014:item:potion-of-healing';
const remove=origin+'/api/inventory/remove';
const undo=origin+'/api/inventory/undo';
const snapshot=async()=> (await fetch(origin+'/api/workspace?include=inventory')).json();
const amount=data=>data.inventory.find(x=>x.catalogId===potion)?.quantity??0;

async function check(browser,width,height,theme,mode){
 const fixture=createQuickAccessFixture({chargedItem:true});
 const page=await browser.newPage({hasTouch:true,viewport:{width,height}});
 page.setDefaultTimeout(4500);
 try{
  await new Promise((ok,fail)=>fixture.server.once('error',fail).listen(4337,'127.0.0.1',ok));
  await page.addInitScript(t=>localStorage.setItem('skaz-theme',t),theme);
  await page.goto(origin+'/#play');
  const ready=()=>page.locator('#sync-status[data-state=ready]').waitFor();
  await ready();
  const before=await snapshot();
  const commands=[];
  page.on('request',req=>{if([remove,undo].includes(req.url()))commands.push(req.postDataJSON())});
  const spend=page.locator('[data-play-spend="'+potion+'"]');
  if(mode==='last'){
   await spend.tap();
   await page.locator('#toast.show #undo').waitFor();
   await ready();
   commands.length=0;
  }
  await page.route(remove,async route=>{
   const response=await route.fetch();
   assert.equal(response.status(),200);
   await response.dispose();
   await route.abort('failed');
  },{times:1});
  await spend.tap();
  await page.locator('#sync-status[data-state=problem]').waitFor();
  const saved=await snapshot();
  assert.equal(amount(saved),mode==='last'?0:1);
  assert.equal(saved.revision,before.revision+(mode==='last'?2:1));
  if(mode==='reload'){
   await page.reload();
   await page.locator('#sync-status[data-state=problem]').waitFor();
  }
  await page.setViewportSize({width:height,height:width});
  await page.locator('#session-menu-trigger').tap();
  if(mode==='later'){
   const other=await browser.newPage();
   try{
    await other.goto(origin+'/#play');
    await other.locator('#sync-status[data-state=ready]').waitFor();
    await other.locator('[data-play-spend="'+potion+'"]').click();
    await other.locator('#toast.show #undo').waitFor();
    assert.equal(amount(await snapshot()),0);
   }finally{await other.close()}
  }
  const keyboard=mode==='keyboard';
  const retry=page.locator('#sync-retry');
  // Keep the original readers, not just another row with the same label.
  const readers=mode==='reload'?[]:[
   await page.locator('[data-play-read="spell"]').first().elementHandle(),
   await page.locator('[data-id$=":wand-of-secrets"][data-play-read="item"]').elementHandle()
  ];
  const [reply]=await Promise.all([page.waitForResponse(remove),keyboard?retry.press('Enter'):retry.tap()]);
  assert.equal(reply.status(),200);
  await ready();
  const replay=await snapshot();

  assert.equal(commands.length,2);
  assert.deepEqual(commands[0],commands[1]);
  let button=page.locator('#toast.show #undo');
  if(mode==='reload'){
   await page.locator('#session-menu-trigger').press('Escape');
   await page.locator('nav:visible [data-page=inventory]:visible').first().tap();
   button=page.locator('#inventory-undo');
   await button.waitFor();
  }
  if(mode==='later'){
   assert.equal(replay.revision,saved.revision+1);
   assert.equal(amount(replay),0);
   assert.equal(await button.isVisible(),false);
   console.log(theme,width,'later write OK');
   return;
  }
  if(mode!=='reload'){
   for(const reader of readers)assert.ok(await reader.evaluate(el=>el.isConnected),mode+' replaced a reader');
   if(mode==='last')assert.equal(await spend.count(),0);
   else assert.match(await page.locator('[data-id$=":potion-of-healing"] .play-item-balance').innerText(),/×1/);
  }
  assert.equal(replay.revision,saved.revision);
  assert.deepEqual(replay.inventory,saved.inventory);
  assert.ok(await button.isVisible(),'Нет отмены после подтверждённого повтора');
  if(keyboard){
   const focus=()=>page.evaluate(()=>document.activeElement.id);
   await page.keyboard.press('Tab');
   assert.equal(await focus(),'undo');
   await page.keyboard.press('Shift+Tab');
   assert.equal(await focus(),'session-menu-trigger');
   await page.keyboard.press('Tab');
   assert.equal(await focus(),'undo');
  }
  const [restored]=await Promise.all([page.waitForResponse(undo),keyboard?page.keyboard.press('Enter'):button.tap()]);
  assert.equal(restored.status(),200);
  await ready();
  const end=await snapshot();
  if(mode!=='reload'){
   await spend.waitFor();
   for(const reader of readers)assert.ok(await reader.evaluate(el=>el.isConnected),mode+' undo replaced a reader');
   const itemIds=await page.locator('[data-play-read="item"]').evaluateAll(nodes=>nodes.map(el=>el.dataset.id));
   assert.deepEqual(itemIds,[potion,'srd51:2014:item:wand-of-secrets']);
   assert.equal(await spend.count(),1);
  }
  assert.equal(commands.length,3);
  assert.equal(commands[2].targetMutationId,commands[0].mutationId);
  assert.equal(end.revision,saved.revision+1);
  assert.equal(amount(end),amount(saved)+1);
  assert.deepEqual(end.state.hp,before.state.hp);
  assert.deepEqual(end.context,before.context);
  console.log(theme,width,mode,'undo OK');
 }finally{
  await page.close();
  if(fixture.server.listening)await fixture.stop();
 }
}
const browser=await chromium.launch({channel:'msedge'});
try{
 for(const mode of ['reload','last','keyboard','touch','later'])for(const args of [[390,844,'polar'],[820,1180,'coal'],[1180,820,'atlas']])await check(browser,...args,mode);
}finally{await browser.close()}
