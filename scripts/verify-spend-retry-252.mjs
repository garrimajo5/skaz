import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';

const [pkg,flag]=process.argv.slice(2);
const art=flag==='--art';
const large=flag==='--large-type';
if(!pkg||flag&&!art&&!large||process.argv.length>4)throw Error('Usage: node scripts/verify-spend-retry-252.mjs PLAYWRIGHT_PACKAGE [--art|--large-type]');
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
  const png=[];
  if(art)page.on('request',req=>{
   const url=new URL(req.url());
   if(url.pathname.startsWith('/art/common/')&&url.pathname.endsWith('.png'))png.push(url.pathname);
  });
  await page.goto(origin+'/#play');
  const ready=()=>page.locator('#sync-status[data-state=ready]').waitFor();
  await ready();
  const before=await snapshot();
  const commands=[];
  page.on('request',req=>{if([remove,undo].includes(req.url()))commands.push(req.postDataJSON())});
  const spend=page.locator('[data-play-spend="'+potion+'"]');
  const last=mode==='last'||mode==='last-retry';
  const loseUndo=mode==='undo-retry'||mode==='last-retry'||mode==='moved';
  if(last){
   await spend.tap();
   await page.locator('#toast.show #undo').waitFor();
   await ready();
   commands.length=0;
  }
  const potionRow=page.locator('[data-play-read="item"][data-id$=":potion-of-healing"]');
  const loaded=async row=>{
   await row.scrollIntoViewIfNeeded();
   const icon=await row.locator('.skaz-art-loaded img').elementHandle({timeout:20000});
   assert.ok(await icon.evaluate(i=>i.complete&&i.naturalWidth>0));
   return icon;
  };
  const icons=[];
  if(art){
   await loaded(potionRow);
   icons.push(await loaded(page.locator('[data-play-read="spell"]').first()));
   icons.push(await loaded(page.locator('[data-play-read="item"][data-id$=":wand-of-secrets"]')));
  }
  const loseReply=url=>page.route(url,async route=>{
   const response=await route.fetch();
   assert.equal(response.status(),200);
   await response.dispose();
   await route.abort('failed');
  },{times:1});
  await loseReply(remove);
  await spend.tap();
  await page.locator('#sync-status[data-state=problem]').waitFor();
  const saved=await snapshot();
  assert.equal(amount(saved),last?0:1);
  assert.equal(saved.revision,before.revision+(last?2:1));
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
   if(last)assert.equal(await spend.count(),0);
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
  if(loseUndo){
   await loseReply(undo);
   await button.tap();
   await page.locator('#sync-status[data-state=problem]').waitFor();
   await page.locator('#toast.show[data-kind=error]').waitFor();
   assert.equal(amount(await snapshot()),amount(saved)+1);
   await page.locator('#session-menu-trigger').tap();
   if(mode==='moved')await page.route(undo,async route=>{
    const response=await route.fetch();
    await page.locator('#session-settings').focus();
    await route.fulfill({response});
    await response.dispose();
   },{times:1});
  }
  const [restored]=await Promise.all([
   page.waitForResponse(undo),loseUndo?retry.tap():keyboard?page.keyboard.press('Enter'):button.tap()
  ]);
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
  assert.equal(commands.length,loseUndo?4:3);
  if(loseUndo){
   assert.deepEqual(commands[3],commands[2]);
   await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
   const menu=await page.evaluate(()=>{
    const r=document.querySelector('#toast').getBoundingClientRect();
    const m=document.querySelector('#session-menu-trigger').getBoundingClientRect();
    const nav=document.querySelector('.bottomnav').getBoundingClientRect();
    return {open:document.querySelector('#session-menu').open,focus:document.activeElement.id,
     clear:r.left>=m.right||r.top>=m.bottom||r.bottom<=m.top||r.right<=m.left,
     fits:r.top>=0&&r.bottom<=(nav.height?nav.top:innerHeight)+1};
   });
   if(mode==='moved'){
    assert.equal(menu.open,true);
    assert.equal(menu.focus,'session-settings');
   }else{
    assert.equal(menu.open,false);
    assert.equal(menu.focus,'session-menu-trigger');
    assert.ok(menu.clear&&menu.fits,JSON.stringify({width,mode,menu}));
   }
   assert.equal(await page.locator('#toast.show[data-kind=error]').count(),0);
   assert.equal(await page.locator('#toast.show .undo-detail').textContent(),'Возвращено: Зелье лечения');
  }
  assert.equal(commands[2].targetMutationId,commands[0].mutationId);
  assert.equal(end.revision,saved.revision+1);
  assert.equal(amount(end),amount(saved)+1);
  assert.deepEqual(end.state.hp,before.state.hp);
  assert.deepEqual(end.context,before.context);
  if(art){
   await loaded(potionRow);
   for(const icon of icons)assert.ok(await icon.evaluate(i=>i.isConnected&&i.complete&&i.naturalWidth>0));
   assert.ok(png.length>=3);
   assert.equal(new Set(png).size,png.length,'a common thumbnail was requested twice');
   console.log(width,mode,png.length,'distinct PNGs');
  }
  console.log(theme,width,mode,'undo OK');
 }finally{
  await page.close();
  if(fixture.server.listening)await fixture.stop();
 }
}
const browser=await chromium.launch({channel:'msedge',...(large?{args:['--blink-settings=minimumFontSize=24'],ignoreDefaultArgs:['--hide-scrollbars']}:{})});
try{
 const modes=art?['undo-retry','last-retry']:large?['last-retry','moved']:
  ['undo-retry','last-retry','moved','reload','last','keyboard','touch','later'];
 const sizes=large?[[320,568,'polar'],[568,320,'coal'],[360,740,'atlas'],[744,1133,'atlas']]:
  [[390,844,'polar'],[820,1180,'coal'],[1180,820,'atlas']];
 for(const mode of modes)for(const args of sizes)await check(browser,...args,mode);
}finally{await browser.close()}
