import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createFieldFixture} from './field-fixture.mjs';
import {frame,resizeVisibleArea} from './summon-viewport-252.mjs';
import {createApp} from '../server/app.mjs';

const [pkg,...args]=process.argv.slice(2);
const overlay=!args.includes('--window-only');
const [mode,...extra]=args.filter(arg=>arg!=='--window-only');
if(!pkg||extra.length||mode&&mode!=='--large-type'){
 throw Error('Usage: node scripts/verify-spell-search-save-252.mjs PLAYWRIGHT_PACKAGE_JSON [--large-type] [--window-only]');
}
const {chromium}=createRequire(resolve(pkg))('playwright');
const origin='http://127.0.0.1:4337';
const profiles=[
 // Width, height, visible height with keyboard, theme
 [744,1133,585,'atlas'],[1133,744,350,'atlas'],[820,1180,590,'polar'],[1180,820,378,'coal'],
 [320,568,255,'coal'],[568,320,172,'polar'],[390,844,420,'atlas']
];

function readable(el){
 const r=el.getBoundingClientRect();
 const v=visualViewport;
 return r.top>=v.offsetTop-1&&r.bottom<=v.offsetTop+v.height+1&&r.width>0&&r.height>0&&r.left>=0&&r.right<=innerWidth&&
  [2,r.height/2,r.height-2].every(y=>el.contains(document.elementFromPoint(r.left+r.width/2,r.top+y)));
}

async function check(browser,[width,height,visibleHeight,theme],outcome){
 const store=createFieldFixture(),server=createApp(store);
 const gate=Promise.withResolvers();
 const label=[width,height,theme,outcome].join(' ');
 let page;
 try{
  await new Promise((ok,fail)=>server.once('error',fail).listen(4337,'127.0.0.1',ok));
  page=await browser.newPage({viewport:{width,height},hasTouch:true});
  page.setDefaultTimeout(5800);
  const el=s=>page.locator(s);
  await page.addInitScript(t=>localStorage.setItem('skaz-theme',t),theme);
  await page.goto(origin+'/#spells');
  const ready=el('#sync-status[data-state=ready]');
  await ready.waitFor();
  const before=store.read(),writes=[];
  const add=el('#book-add-spell'),field=el('#play-search-query');
  const status=el('#spellbook-status'),save=el('#spellbook-save');
  const book=el('[data-personal-spell]').filter({hasText:'Тишина'});
  assert.equal(await book.count(),0);
  await add.tap();
  await field.fill('Тишина');
  await resizeVisibleArea(page,visibleHeight,0);
  await field.press('Enter');
  const choice=el('[data-play-search-result]').filter({hasText:'Тишина'}).first();
  await choice.waitFor();await resizeVisibleArea(page,null,null);
  await choice.tap();
  await status.focus();await status.selectOption('known');await frame(page);
  await page.keyboard.press('Tab');await frame(page);
  const inspect=async phase=>{
   for(const node of [el('label[for=spellbook-status]'),status,save]){
    assert.ok(await node.evaluate(readable),label+' '+phase+' '+await node.evaluate(e=>e.id||e.tagName));
   }
   assert.equal(await status.inputValue(),'known');
   assert.ok(await save.evaluate(e=>document.activeElement===e),label+' '+phase+' focus');
   return save.boundingBox();
  };
  await inspect('edit');
  await page.route(origin+'/api/spellbook',async route=>{
   if(route.request().method()!=='POST')return route.continue();
   writes.push(route.request().postDataJSON());
   if(writes.length>1)return route.continue();

   await gate.promise;
   if(outcome==='lost'){
    const response=await route.fetch();
    assert.equal(response.status(),200);
    await response.dispose();
    return route.abort('failed');
   }
   if(outcome==='limit')return route.fulfill({status:429,json:{error:'Лимит'}});
   return route.continue();
  });
  const touch=outcome==='limit';
  await Promise.all([
   page.waitForRequest(r=>r.method()==='POST'&&r.url()===origin+'/api/spellbook'),
   touch?save.tap():page.keyboard.down('Enter')
  ]);
  await page.setViewportSize({width:height,height:width});await frame(page);
  if(overlay)await resizeVisibleArea(page,Math.max(190,Math.round(width*.53)),12);
  const position=await inspect('busy');
  if(touch)await page.touchscreen.tap(position.x+position.width/2,position.y+position.height/2);
  else{await page.keyboard.down('Enter');await page.keyboard.up('Enter')}
  await frame(page);
  assert.equal(writes.length,1);
  gate.resolve();
  if(outcome!=='success'){
   await el('#spellbook-save[data-catalog-save=retry]').waitFor();await frame(page);
   const next=await inspect('retry');
   for(const key of ['x','y','width','height'])assert.ok(Math.abs(position[key]-next[key])<=1,label+' moved '+key);
   const viewport=page.viewportSize();
   if(overlay||viewport.width<=360||viewport.height<=360)assert.ok(await el('#spellbook-save-reason').evaluate(e=>{
    const button=e.closest('button'),b=button.getBoundingClientRect(),r=e.getBoundingClientRect();
    return getComputedStyle(e).visibility==='visible'&&r.height>0&&r.top>=b.top&&r.bottom<=b.bottom&&
     r.left>=b.left&&r.right<=b.right&&button.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
   }),label+' reason');
   assert.match(await el('#spellbook-save-feedback').innerText(),/Повтори отправку/);
   await resizeVisibleArea(page,null,null);
   await save.tap();
  }
  await el('dialog[open]').waitFor({state:'hidden'});await ready.waitFor();
  await book.waitFor();await frame(page);
  if(outcome==='success')await resizeVisibleArea(page,null,null);
  assert.ok(await add.evaluate(e=>e===document.activeElement)&&await add.evaluate(readable),label+' return');
  assert.equal(writes.length,outcome==='success'?1:2);
  if(writes.length===2)assert.deepEqual(writes[1],writes[0]);
  assert.equal(store.read().revision,before.revision+1);
  assert.deepEqual(store.read().state.slots,before.state.slots);
  await page.reload();await ready.waitFor();await book.waitFor();
  assert.equal(await book.count(),1);
  await book.tap();await status.waitFor();assert.equal(await status.inputValue(),'known');
  console.log(label,'OK');
 }finally{
  gate.resolve();
  await page?.close();
  if(server.listening){server.closeAllConnections();await new Promise(ok=>server.close(ok))}
  store.close();
 }
}
const browser=await chromium.launch({...(process.env.SKAZ_QA_ENGINE?{executablePath:process.env.SKAZ_QA_ENGINE}:{channel:'msedge'}),ignoreDefaultArgs:['--hide-scrollbars'],args:mode?['--blink-settings=minimumFontSize=24']:[]});
try{
 for(const profile of profiles)for(const outcome of ['lost','limit','success'])await check(browser,profile,outcome);
}finally{await browser.close()}
