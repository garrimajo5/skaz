import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';

const [pkg]=process.argv.slice(2);
if(!pkg)throw Error('Usage: node scripts/verify-biography-touch-252.mjs PLAYWRIGHT_PACKAGE_JSON');
const {chromium}=createRequire(resolve(pkg))('playwright');
const origin='http://127.0.0.1:4337';
const read=async()=>await (await fetch(origin+'/api/workspace')).json();
const settle=p=>p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(r)))));

async function check(size,theme){
 const browser=await chromium.launch({channel:'msedge',ignoreDefaultArgs:['--hide-scrollbars'],
  args:size?['--blink-settings=minimumFontSize='+size]:[]});
 const fixture=createQuickAccessFixture();
 try{
  await new Promise((ok,fail)=>fixture.server.once('error',fail).listen(4337,'127.0.0.1',ok));
  const p=await browser.newPage({viewport:{width:1880,height:950},hasTouch:true});
  p.setDefaultTimeout(5000);
  const session=await p.context().newCDPSession(p);
  const touch=(type,pos)=>session.send('Input.dispatchTouchEvent',{type,touchPoints:pos?[pos]:[]});
  const resize=async width=>{await p.setViewportSize({width,height:950});await settle(p)};
  await p.addInitScript(t=>localStorage.setItem('skaz-theme',t),theme);
  await p.goto(origin+'/#hero');
  const edit=p.locator('#hero-bio-edit-goals'),input=p.locator('#hero-bio-input-goals');
  const save=p.locator('#hero-bio-save-goals'),cancel=p.locator('#hero-bio-cancel-goals');
  await edit.waitFor();
  await p.evaluate(()=>document.fonts.ready);
  const initial=await read();
  await edit.tap();
  const draft='Добрый странник';
  await input.fill(draft);
  await input.evaluate(el=>el.setSelectionRange(2,6));
  await save.evaluate(b=>b.scrollIntoView({block:'center'}));
  await settle(p);
  // Pick a real overlap. An untouched point must belong to opposite actions after resize.
  const a=await save.boundingBox();
  await resize(1320);
  const b=await cancel.boundingBox();
  const point={
   x:(Math.max(a.x,b.x)+Math.min(a.x+a.width,b.x+b.width))/2,
   y:(Math.max(a.y,b.y)+Math.min(a.y+a.height,b.y+b.height))/2
  };
  const underFinger=el=>el.evaluate((button,p)=>button.contains(document.elementFromPoint(p.x,p.y)),point);
  await resize(1880);
  for(const [from,to,width] of [[save,cancel,1320],[cancel,save,1880]]){
   const context=JSON.stringify({size,theme,width,point});
   assert.ok(await underFinger(from),context+' start');
   await touch('touchStart',point);
   await resize(width);
   assert.ok(await underFinger(to),context+' end');
   await touch('touchEnd');
   await settle(p);
   assert.equal(await input.count(),1,context);
   assert.equal(await input.inputValue(),draft,context);
   assert.deepEqual(await input.evaluate(el=>[el.selectionStart,el.selectionEnd]),[2,6],context);
   assert.equal((await read()).revision,initial.revision,context);
  }
  await save.tap();
  await edit.waitFor();
  assert.equal((await read()).revision,initial.revision+1);
  await edit.tap();
  await input.fill('Не сохранять');
  await cancel.tap();
  await edit.waitFor();
  assert.equal((await read()).revision,initial.revision+1);
  await p.reload();
  assert.equal(await p.locator('#hero-block-goals .hero-biography-value').textContent(),draft);
  console.log(theme,size,'save → cancel, cancel → save, explicit actions and reload OK');
 }finally{
  await browser.close();
  if(fixture.server.listening)await fixture.stop();
 }
}

for(const [size,theme] of [[0,'polar'],[16,'atlas'],[24,'coal']])await check(size,theme);
