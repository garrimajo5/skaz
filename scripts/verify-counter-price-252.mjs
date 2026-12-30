import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';

const [pkg,mode]=process.argv.slice(2);
if(!pkg||mode&&mode!=='--large-type')throw Error('Usage: node scripts/verify-counter-price-252.mjs PLAYWRIGHT_PACKAGE [--large-type]');
const {chromium}=createRequire(resolve(pkg))('playwright');
const wizardCounters=[
 {id:'slot-first-111',name:'Ячейки первого круга',current:3,max:4},
 {id:'slot-rare-222',name:'Дополнительная магическая энергия зачарованного предмета',current:2,max:3},
 {id:'slot-long-333',name:'ЗарядыВолшебногоПосохаИзобретателяАрхимага',current:1,max:10}
];
const makeFixture=()=>createQuickAccessFixture({wizardBook:true,wizardCounters,extraSpells:['protection-from-evil-and-good']});
const origin='http://127.0.0.1:4337';
const read=async()=>await (await fetch(origin+'/api/workspace')).json();
const frame=p=>p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
const browser=await chromium.launch({channel:'msedge',ignoreDefaultArgs:['--hide-scrollbars'],args:mode?['--blink-settings=minimumFontSize=24']:[]});
async function verifyTabOrder(page,form){
 const controls=await form.locator('button').all();
 assert.equal(controls.length,13);
 const close=page.locator('#dialog .dialog-close');
 async function move(key,expected){
  await page.keyboard.press(key);
  await frame(page);
  const position=await expected.evaluate(el=>{
   const rect=el.getBoundingClientRect();
   const dialog=el.closest('dialog').getBoundingClientRect();
   return {id:el.dataset.castCircle||el.dataset.castCounter||el.className,
    focused:document.activeElement===el,hit:el.contains(document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2)),
    top:rect.top-dialog.top,bottom:dialog.bottom-rect.bottom};
  });
  assert.ok(position.focused&&position.hit&&position.top>=0&&position.bottom>=0,JSON.stringify({size:page.viewportSize(),key,position}));
 }
 for(const target of controls)await move('Tab',target);
 await move('Tab',close);
 for(const target of controls.reverse())await move('Shift+Tab',target);
}
async function check(width,height,theme,touch){
 const page=await browser.newPage({viewport:{width,height},hasTouch:true});
 page.setDefaultTimeout(5000);
 const activate=b=>touch?b.tap():b.press('Enter');
 try{
  await page.addInitScript(t=>localStorage.setItem('skaz-theme',t),theme);
  await page.goto(origin+'/#play');
  const ready=()=>page.locator('#sync-status[data-state=ready]').waitFor();
  await ready();
  assert.equal(await page.locator('body').getAttribute('data-theme'),theme);
  const cast=page.locator('[data-play-cast$=":magic-missile"]');
  const form=page.locator('#play-cast-form');
  const submit=form.locator('button[type=submit]');
  const price=form.locator('#cast-counter-price');
  const before=await read();
  await activate(cast);
  await form.waitFor();
  await page.evaluate(()=>document.fonts.ready);
  if(!touch)await verifyTabOrder(page,form);
  const positions=()=>form.evaluate(f=>[...f.querySelectorAll('button')].map(b=>{
   const r=b.getBoundingClientRect();
   return [r.x,r.y-f.getBoundingClientRect().y,r.width,r.height];
  }));
  const start=await positions();
  for(const [index,circle] of [[2,9],[1,7]]){
   await activate(form.locator('[data-cast-counter]').nth(index));
   await activate(form.locator('[data-cast-circle="'+circle+'"]'));
   await frame(page);
   assert.deepEqual(await positions(),start,'choice moved controls');
   assert.equal(await price.textContent(),wizardCounters[index].name+'\n−1 · '+circle+'\u00a0круг');
  }
  await submit.focus();
  for(const size of [{width,height},{width:height,height:width},{width,height}]){
   await page.setViewportSize(size);await frame(page);
   const geometry=await submit.evaluate(b=>{
    const f=b.form,d=f.closest('dialog'),r=b.getBoundingClientRect();
    const output=f.querySelector('output'),p=output.getBoundingClientRect(),box=d.getBoundingClientRect();
    const close=d.querySelector('.dialog-close').getBoundingClientRect();
    const range=document.createRange();
    range.selectNodeContents(output);
    const covered=[...range.getClientRects()].some(t=>t.width>0&&t.left<close.right&&t.right>close.left&&t.top<close.bottom&&t.bottom>close.top);
    return {covered,focus:b===document.activeElement,hit:b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)),
     overflow:d.scrollWidth-d.clientWidth,price:p.top,top:box.top,end:r.bottom,bottom:box.bottom};
   });
   assert.ok(!geometry.covered&&geometry.hit&&geometry.focus&&geometry.overflow<=1&&geometry.end<=geometry.bottom+1&&geometry.price>=geometry.top-1,JSON.stringify({size,geometry}));
  }
  await page.keyboard.press('Escape');
  await frame(page);
  assert.ok(await cast.evaluate(b=>b===document.activeElement),'return to cast');
  assert.equal((await read()).revision,before.revision);
  await activate(cast);
  assert.equal(await price.textContent(),wizardCounters[0].name+'\n−1 · 1\u00a0круг');
  await activate(form.locator('[data-cast-counter]').nth(1));
  await activate(form.locator('[data-cast-circle="7"]'));
  const saved=page.waitForResponse(r=>r.url()===origin+'/api/resources/change');
  await activate(submit);
  assert.equal((await saved).status(),200);
  await ready();
  const after=await read();
  assert.equal(after.revision,before.revision+1);
  assert.deepEqual(after.characterSheet.counters.map(c=>c.current),[3,1,1]);
  assert.deepEqual(after.state.slots,before.state.slots);
  const restored=page.waitForResponse(r=>r.url()===origin+'/api/resources/change');
  await activate(page.locator('#toast.show #undo'));
  assert.equal((await restored).status(),200);
  await ready();
  assert.deepEqual((await read()).characterSheet.counters,before.characterSheet.counters);
  console.log(width,height,theme,touch?'tap':'Enter','OK');
 }finally{await page.close()}
}
async function checkReplacement(theme){
 const page=await browser.newPage({viewport:{width:568,height:320},hasTouch:true,deviceScaleFactor:2});
 page.setDefaultTimeout(5000);
 try{
  await page.addInitScript(t=>localStorage.setItem('skaz-theme',t),theme);
  await page.goto(origin+'/#play');
  const ready=()=>page.locator('#sync-status[data-state=ready]').waitFor();
  await ready();
  assert.equal(await page.locator('body').getAttribute('data-theme'),theme);
  const cast=id=>page.locator('[data-play-cast$=":'+id+'"]');
  const form=page.locator('#play-cast-form');
  const submit=form.locator('button[type=submit]');
  const write=async control=>{
   const [reply]=await Promise.all([page.waitForResponse(origin+'/api/resources/change'),control.press('Enter')]);
   assert.equal(reply.status(),200);
   await ready();
  };
  await cast('protection-from-evil-and-good').press('Enter');
  await write(submit);
  const before=await read();
  assert.equal(before.state.concentration,'Защита от добра и зла');
  await cast('invisibility').press('Enter');
  await form.locator('[data-cast-counter]').nth(1).press('Enter');
  await form.locator('[data-cast-circle="7"]').press('Enter');
  await submit.focus();
  assert.equal(await submit.getAttribute('aria-describedby'),'cast-replacement cast-counter-price');
  assert.ok((await form.locator('#cast-replacement').innerText()).includes(before.state.concentration));
  assert.equal(await form.locator('output').textContent(),wizardCounters[1].name+'\n−1 · 7\u00a0круг');
  for(const [width,height] of [[320,568],[480,320],[512,320],[540,320],[552,320],[564,320],[568,320],[580,320],[640,320],[740,320],[844,390],[1180,820],[744,1133]]){
   await page.setViewportSize({width,height});
   await frame(page);
   assert.ok(await submit.evaluate(b=>b===document.activeElement));
   // Check rendered lines, not just the parent box. A floating close button
   // may hide the end of one line while the whole box is inside the dialog.
   for(const selector of ['#cast-replacement','output']){
    const visible=await form.locator(selector).evaluate(el=>{
     const range=document.createRange();
     range.selectNodeContents(el);
     const lines=[...range.getClientRects()].filter(r=>r.width>0);
     const dialog=el.closest('dialog');
     const close=dialog.querySelector('.dialog-close').getBoundingClientRect();
     const bounds=dialog.getBoundingClientRect();
     return lines.length>0&&lines.every(r=>{
      if(r.left<bounds.left||r.right>bounds.right||r.top<bounds.top||r.bottom>bounds.bottom)return false;
      if(r.left<close.right+4&&r.right>close.left-4&&r.top<close.bottom+4&&r.bottom>close.top-4)return false;
      return [.05,.5,.95].every(t=>el.contains(document.elementFromPoint(r.left+t*r.width,r.top+r.height/2)));
     });
    });
    assert.ok(visible,selector+' obscured at '+width+'×'+height);
   }
  }
  await write(submit);
  const after=await read();
  assert.equal(after.state.concentration,'Невидимость');
  assert.deepEqual(after.characterSheet.counters.map(c=>c.current),[2,1,1]);
  await write(page.locator('#toast.show #undo'));
  const undo=await read();
  assert.deepEqual(undo.characterSheet.counters,before.characterSheet.counters);
  assert.equal(undo.state.concentration,before.state.concentration);
  console.log(theme,'replacement and counter across rotations OK');
 }finally{await page.close()}
}
async function checkLastCounter(width,height,theme){
 const game=createQuickAccessFixture({wizardBook:true,loseCastResponse:true,
  wizardCounters:[{...wizardCounters[0],current:1}]});
 try{
  await new Promise((ok,fail)=>game.server.once('error',fail).listen(4337,'127.0.0.1',ok));
  const page=await browser.newPage({viewport:{width,height},hasTouch:true});
  try{
   page.setDefaultTimeout(6000);
   const ids=[];
   page.on('request',req=>{
    if(req.url()===origin+'/api/resources/change')ids.push(req.postDataJSON().mutationId);
   });
   await page.addInitScript(t=>localStorage.setItem('skaz-theme',t),theme);
   await page.goto(origin+'/#play');
   const ready=async()=>{await page.locator('#sync-status[data-state=ready]').waitFor();await frame(page)};
   await ready();
   await page.locator('[data-play-spell-scope=all]').tap();
   const action=page.locator('[data-play-cast$=":magic-missile"]');
   const neighbour=page.locator('[data-play-cast$=":detect-magic"]');
   const geometry=()=>page.locator('[data-play-cast]').evaluateAll(buttons=>{
    const row=el=>el.closest('.play-spell-action').getBoundingClientRect();
    const top=row(buttons[0]).top;
    return buttons.map(el=>{
     const b=el.getBoundingClientRect(),r=row(el);
     return [el.dataset.playCast,b.left,b.width,b.height,r.height,r.top-top,b.top-r.top];
    });
   });
   await frame(page);
   const baseline=await geometry(),before=await read();
   const focused=()=>action.evaluate(el=>document.activeElement===el);
   await action.press('Enter');
   await page.keyboard.press('Escape');
   await frame(page);
   assert.ok(await focused(),'focus after cancelling counter selection');
   assert.equal(ids.length,0);
   await action.press('Enter');
   const submit=page.locator('#play-cast-form button[type=submit]');
   await submit.press('Enter');
   await page.locator('#sync-status[data-state=problem]').waitFor();
   await frame(page);
   assert.ok(await focused(),'focus after lost response');
   assert.deepEqual(await geometry(),baseline,'lost counter reply');
   await page.evaluate(()=>window.dispatchEvent(new Event('online')));
   await ready();
   assert.ok(ids.length===2&&ids[0]&&ids[0]===ids[1]);
   const spent=await read();
   assert.equal(spent.revision,before.revision+1);
   assert.equal(spent.characterSheet.counters[0].current,0);
   assert.deepEqual(spent.state.slots,before.state.slots);
   assert.match(await neighbour.getAttribute('aria-label'),/нет доступного счётчика · Концентрация не изменится/);
   assert.deepEqual(await geometry(),baseline,'manual after retry');
   assert.ok(await focused(),'focus after retry');
   await page.locator('#toast.show #undo').press('Enter');
   await ready();
   const restored=await read();
   assert.equal(restored.revision,before.revision+2);
   assert.deepEqual(restored.characterSheet.counters,before.characterSheet.counters);
   assert.deepEqual(await geometry(),baseline,'restored counter');
   assert.ok(await focused(),'focus after undo');
   console.log(width,height,theme,'last counter retry and undo OK');
  }finally{await page.close()}
 }finally{if(game.server.listening)await game.stop()}
}
const fixture=makeFixture();
try{
 await new Promise((ok,fail)=>fixture.server.once('error',fail).listen(4337,'127.0.0.1',ok));
 for(const [w,h,theme] of [[320,568,'polar'],[390,844,'coal'],[430,844,'atlas'],[568,320,'atlas'],[744,1133,'coal'],[1180,820,'polar'],[1512,982,'polar']]){
  for(const touch of [false,true])await check(w,h,theme,touch);
 }
 await fixture.stop();
 for(const args of [[320,568,'polar'],[390,844,'coal'],[568,320,'atlas'],[744,1133,'atlas'],[1133,744,'coal'],[1512,982,'polar']])await checkLastCounter(...args);
 // Undo leaves the first spell active. Start each theme with fresh counters.
 for(const theme of ['polar','coal','atlas']){
  const game=makeFixture();
  try{
   await new Promise((ok,fail)=>game.server.once('error',fail).listen(4337,'127.0.0.1',ok));
   await checkReplacement(theme);
  }finally{if(game.server.listening)await game.stop()}
 }
}finally{await browser.close();if(fixture.server.listening)await fixture.stop()}
