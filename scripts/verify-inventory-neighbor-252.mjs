import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';

const [pkg]=process.argv.slice(2);
if(!pkg)throw Error('Usage: node scripts/verify-inventory-neighbor-252.mjs PLAYWRIGHT_PACKAGE_JSON');
const {chromium}=createRequire(resolve(pkg))('playwright');
const origin='http://127.0.0.1:4337';
const extraItems=[
 'staff-of-fire','dust-of-dryness','helm-of-teleportation','crystal-ball-of-telepathy',
 'scarab-of-protection','gray-bag-of-tricks','rust-bag-of-tricks','tan-bag-of-tricks','pipes-of-haunting'
].map(id=>'srd51:2014:item:'+id);
const read=async()=>await (await fetch(origin+'/api/workspace')).json();
const settle=p=>p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));

async function verify(browser,theme,width,height,mode){
 const fixture=createQuickAccessFixture({chargedItem:true,extraItems});
 const p=await browser.newPage({viewport:{width,height},hasTouch:true});
 p.setDefaultTimeout(6000);
 let release;
 const gate=new Promise(done=>release=done);
 try{
  await new Promise((ok,fail)=>fixture.server.once('error',fail).listen(4337,'127.0.0.1',ok));
  await p.addInitScript(t=>localStorage.setItem('skaz-theme',t),theme);
  await p.goto(origin+'/#inventory');
  const rows=p.locator('#inventory-page [data-inventory-index]');
  await rows.nth(9).waitFor();
  await p.evaluate(()=>document.fonts.ready);
  const initial=await read();
  const names=()=>rows.locator('strong').allTextContents();
  const original=await names();
  const query=p.locator('#inventory-query');
  const dialog=p.locator('#dialog[open]');
  let start=rows.nth(7),expected=original[8],quantity=1;
  if(mode==='last'){
   await p.locator('#inventory-next').tap();
   assert.equal(await rows.count(),1);
   start=rows.first();
   expected=original.at(-1);
  }else if(mode==='empty'){
   await query.fill(original[7]);
   await query.press('Enter');
   assert.equal(await rows.count(),1);
   start=rows.first();
  }else if(mode==='partial'||mode==='pair'){
   start=rows.filter({hasText:'Potion of Healing'});
   quantity=mode==='pair'?2:1;
   const index=original.indexOf(await start.locator('strong').innerText());
   assert.ok(index>=0);
   expected=original[index+1];
  }
  const action=start.locator(mode==='minus'?'[data-inventory-delta="-1"]':'[data-inventory-remove]');
  await action.evaluate(b=>b.scrollIntoView({block:'center',behavior:'instant'}));
  await settle(p);
  const writes=[];
  await p.route('**/api/inventory/remove',async route=>{
   writes.push(route.request().postDataJSON().quantity);
   if(mode==='draft')await gate;
   await route.continue();
  });
  const result=p.waitForResponse(r=>r.url().endsWith('/api/inventory/remove'));
  if(mode==='minus')await action.tap();
  else{
   await action.press('Enter');
   await dialog.waitFor();
   await p.keyboard.press('Escape');
   await dialog.waitFor({state:'hidden'});
   assert.ok(await action.evaluate(b=>b===document.activeElement));
   assert.deepEqual(writes,[]);
   await p.keyboard.press('Enter');
   await dialog.waitFor();
   const amount=p.locator('#inventory-remove-quantity');
   await amount.fill(String(quantity));
   if(mode==='touch')await p.locator('#inventory-remove-form button[type=submit]').tap();
   else if(mode==='keyboard'){await amount.focus();await p.keyboard.down('Enter')}
   else await amount.press('Enter');
   await dialog.waitFor({state:'hidden'});
  }
  if(mode==='draft'){
   await query.fill('новая строка');
   await query.evaluate(q=>q.setSelectionRange(2,7));
   release();
  }
  assert.ok((await result).ok());
  const message=p.locator('#toast.show');
  await message.waitFor();
  await settle(p);
  if(mode==='keyboard'){
   try{
    await p.keyboard.down('Enter');
    await settle(p);
    assert.equal(await dialog.count(),0);
   }finally{await p.keyboard.up('Enter')}
  }
  assert.equal(await message.innerText(),'Списано '+quantity);
  assert.ok(await message.locator('span').evaluate(s=>s.clientWidth>=s.scrollWidth-1&&s.clientHeight>=s.scrollHeight-1));
  if(mode==='draft'||mode==='empty'){
   assert.ok(await query.evaluate(q=>q===document.activeElement));
   if(mode==='draft')assert.deepEqual(await query.evaluate(q=>[q.value,q.selectionStart,q.selectionEnd]),['новая строка',2,7]);
   else{
    assert.equal(await rows.count(),0);
    assert.equal(await query.inputValue(),original[7]);
   }
  }else if(mode==='partial'){
   assert.ok(await action.evaluate(b=>b===document.activeElement));
   assert.deepEqual(await names(),original);
  }else{
   const focus=p.locator('button[data-inventory-read]:focus strong');
   assert.equal(await focus.innerText(),expected);
   assert.ok(await focus.evaluate(el=>{
    const r=el.getBoundingClientRect(),dock=document.querySelector('.bottomnav');
    const hit=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
    return el.contains(hit)&&r.top>=0&&r.bottom<=(dock.offsetHeight?dock.getBoundingClientRect().top:innerHeight)+1;
   }),[theme,width,height,mode,expected].join('/'));
   // Enter on the new neighbour must read its description, never spend it.
   await p.keyboard.press('Enter');
   await dialog.waitFor();
   assert.ok((await dialog.innerText()).includes(expected));
   assert.equal(await p.locator('#inventory-remove-form').count(),0);
   await p.keyboard.press('Escape');
   await dialog.waitFor({state:'hidden'});
   assert.equal(await focus.innerText(),expected);
  }
  assert.deepEqual(writes,[quantity]);
  const after=await read();
  assert.equal(after.revision,initial.revision+1);
  assert.deepEqual(after.context,initial.context);
  assert.deepEqual(after.state.slots,initial.state.slots);
  console.log(theme,width,height,mode,'OK');
 }finally{
  release();
  await p.close();
  if(fixture.server.listening)await fixture.stop();
 }
}

async function verifyHeld(browser,delta){
 const fixture=createQuickAccessFixture();
 const p=await browser.newPage({viewport:{width:390,height:844}});
 p.setDefaultTimeout(5000);
 let release;
 const gate=new Promise(done=>release=done);
 try{
  await new Promise((ok,fail)=>fixture.server.once('error',fail).listen(4337,'127.0.0.1',ok));
  await p.goto(origin+'/#inventory');
  const potion=p.locator('[data-inventory-index]').filter({hasText:'Potion of Healing'});
  const step=potion.locator('[data-inventory-delta="'+delta+'"]');
  await step.waitFor();
  const before=await read();
  let writes=0;
  const endpoint=delta>0?'/api/inventory':'/api/inventory/remove';
  const written=r=>r.url().endsWith(endpoint)&&r.request().method()==='POST';
  await p.route('**'+endpoint,async route=>{
   if(route.request().method()!=='POST')return route.continue();
   writes++;
   await gate;
   await route.continue();
  });
  const done=p.waitForResponse(written);
  await step.focus();
  try{
   await p.keyboard.down('Enter');
   await p.keyboard.down('Enter');
   release();
   assert.ok((await done).ok());
   const amount=potion.locator('.inventory-item-quantity');
   await amount.filter({hasText:(2+delta)+' шт.'}).waitFor();
   await settle(p);
   assert.equal(await amount.innerText(),(2+delta)+' шт.');
   assert.ok(await step.evaluate(b=>b===document.activeElement));
   for(let i=0;i<3;i++){
    await p.keyboard.down('Enter');
    await settle(p);
    assert.equal(writes,1);
    assert.equal(await p.locator('#dialog[open]').count(),0);
   }
  }finally{await p.keyboard.up('Enter')}
  assert.equal((await read()).revision,before.revision+1);
  // A new physical press is a new intent.
  const second=p.waitForResponse(written);
  await p.keyboard.press('Enter');
  assert.ok((await second).ok());
  assert.equal(writes,2);
  assert.equal((await read()).revision,before.revision+2);
  console.log('held and fresh Enter',delta,'OK');
 }finally{
  release();
  await p.close();
  if(fixture.server.listening)await fixture.stop();
 }
}

for(const size of [0,24]){
 const browser=await chromium.launch({channel:'msedge',ignoreDefaultArgs:['--hide-scrollbars'],args:size?['--blink-settings=minimumFontSize='+size]:[]});
 try{
  for(const delta of [-1,1])await verifyHeld(browser,delta);
  for(const args of [
   ['polar',390,844,'keyboard'],['coal',820,1180,'touch'],['atlas',1180,820,'last'],
   ['polar',320,240,'touch'],['atlas',700,212,'keyboard'],['coal',568,320,'minus'],
   ['polar',320,568,'empty'],['atlas',1512,982,'draft'],['coal',390,844,'partial'],['polar',820,1180,'pair']
  ])await verify(browser,...args);
 }finally{await browser.close();}
}
