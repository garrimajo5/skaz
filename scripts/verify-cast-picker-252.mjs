import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve,join} from 'node:path';
import {mkdirSync} from 'node:fs';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';

const [pkg,dir,mode]=process.argv.slice(2);
if(!pkg||!dir||mode&&mode!=='--large-type')throw new Error('Usage: node scripts/verify-cast-picker-252.mjs PLAYWRIGHT_PACKAGE REPORT_DIR [--large-type]');
const {chromium}=createRequire(resolve(pkg))('playwright');
const origin='http://127.0.0.1:4337';
const fixture=createQuickAccessFixture();
const frame=page=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
const state=async()=> (await (await fetch(origin+'/api/workspace')).json()).state;
const spell='srd51:2014:spell:magic-missile';
const browser=await chromium.launch({
 ...(process.env.SKAZ_QA_CHROMIUM?{executablePath:process.env.SKAZ_QA_CHROMIUM}:{channel:'msedge'}),
 ignoreDefaultArgs:process.env.SKAZ_QA_NATIVE_SCROLLBARS==='1'?['--hide-scrollbars']:[],
 args:mode?['--blink-settings=minimumFontSize=24']:[],
});
try{
 await new Promise((ok,fail)=>{fixture.server.once('error',fail);fixture.server.listen(4337,'127.0.0.1',ok)});
 mkdirSync(dir,{recursive:true});
 const page=await browser.newPage({hasTouch:true,viewport:{width:390,height:844}});
 page.setDefaultTimeout(5000);
 await page.goto(origin+'/#play');
 await page.locator('#sync-status[data-state=ready]').waitFor();
 const picker=page.locator('[data-play-cast-select="'+spell+'"]');
 const chosen=page.locator('[data-play-cast-level="'+spell+'"][aria-pressed=true]');
 const cast=page.locator('[data-play-cast="'+spell+'"]');
 await picker.waitFor();
 await picker.focus();
 await picker.selectOption('3');
 await frame(page);
 for(const [width,height] of [[390,844],[320,212],[390,844],[820,1180],[700,212],[1180,820],[1000,600],[1180,820],[320,568],[1512,982],[320,212],[700,212],[390,300],[999,599],[412,915]]){
  await page.setViewportSize({width,height});
  await frame(page);
  const narrow=await picker.isVisible();
  assert.notEqual(narrow,await chosen.isVisible(),'Exactly one picker at '+width);
  // A tablet can have a narrow action column alongside the resource panel.
  const compact=await cast.evaluate(el=>el.closest('.play-spells').getBoundingClientRect().width<=410);
  assert.equal(narrow,compact,'Wrong picker at '+width);
  const control=narrow?picker:chosen;
  const check=await control.evaluate(el=>{
   const box=el.getBoundingClientRect();
   const css=getComputedStyle(el);
   const label=el.selectedOptions?.[0]?.textContent??el.textContent;
   const probe=document.createElement('span');
   probe.style.cssText='position:absolute;visibility:hidden;white-space:nowrap';
   for(const key of ['fontSize','fontFamily','fontWeight','fontStyle','fontVariantNumeric','letterSpacing'])probe.style[key]=css[key];
   probe.textContent=label;
   document.body.append(probe);
   const needed=probe.getBoundingClientRect().width+parseFloat(css.paddingLeft)+parseFloat(css.paddingRight);
   probe.remove();
   return {label,space:el.clientWidth,needed,focused:document.activeElement===el,
    hit:el.contains(document.elementFromPoint(box.left+box.width/2,box.top+box.height/2)),
    within:document.documentElement.scrollWidth<=innerWidth};
  });

  assert.ok(check.space>=check.needed-0.5,JSON.stringify(check));
  assert.ok(check.focused&&check.hit&&check.within,JSON.stringify({width,height,...check}));
  const card=await control.evaluate(el=>{
   const row=el.closest('.play-spell-action').getBoundingClientRect();
   const crest=document.querySelector('#session-menu-trigger').getBoundingClientRect();
   const dock=document.querySelector('.bottomnav').getBoundingClientRect();
   const top=crest.width&&crest.right>row.left?crest.bottom:0;
   const bottom=dock.height?Math.min(innerHeight,dock.top):innerHeight;
   return {top,bottom,start:row.top,end:row.bottom,height:row.height};
  });
  if(card.height+8<=card.bottom-card.top){
   assert.ok(card.start>=card.top&&card.end<=card.bottom+1,JSON.stringify({width,height,card}));
  }
  assert.equal(check.label,narrow?'Кр.3':'3');
  if(height===844||width===1000)await page.screenshot({path:join(dir,width+'.png')});
 }
 // Scrolling away from a focused choice is intentional. A resize must not undo it.
 await page.setViewportSize({width:390,height:212});
 await frame(page);
 await page.evaluate(()=>scrollTo(0,0));
 await frame(page);
 assert.ok(await picker.evaluate(el=>el.getBoundingClientRect().top>=innerHeight));
 for(const width of [320,700,390]){
  await page.setViewportSize({width,height:212});
  await frame(page);
  assert.ok(await page.evaluate(()=>scrollY<=1),'Manual scroll was undone at '+width);
 }
 // An explicit blur must not be undone by another change of layout.
 await picker.focus();
 assert.equal(await picker.evaluate(el=>el===document.activeElement),true);
 await picker.evaluate(el=>el.blur());
 await page.setViewportSize({width:1180,height:820});
 await frame(page);
 assert.equal(await chosen.evaluate(el=>el===document.activeElement),false);
 await cast.focus();
 await page.setViewportSize({width:390,height:844});
 await frame(page);
 assert.equal(await cast.evaluate(el=>el===document.activeElement),true);
 assert.equal(await picker.inputValue(),'3');
 const before=await state();
 const nextWrite=()=>page.waitForResponse(r=>r.url().endsWith('/api/resources/change')&&r.request().method()==='POST');
 const spent=nextWrite();
 await cast.tap();
 assert.equal((await spent).status(),200);
 await page.locator('#sync-status[data-state=ready]').waitFor();
 const after=await state();
 assert.deepEqual(after.slots,{...before.slots,3:before.slots[3]-1});
 const restored=nextWrite();
 await page.locator('#toast.show #undo').tap();
 assert.equal((await restored).status(),200);
 await page.locator('#sync-status[data-state=ready]').waitFor();
 assert.deepEqual((await state()).slots,before.slots);
 console.log(mode||'normal','15 viewports, scroll, focus, third circle and undo passed');
 // A different tab can spend the last slot of a preferred circle.
 const navigate=async key=>{
  await page.locator('nav:visible [data-page='+key+']:visible').tap();
  await page.locator('body[data-page='+key+']').waitFor();
  await frame(page);
 };
 const checkPrice=async level=>{
  await cast.waitFor();
  assert.equal(await picker.inputValue(),String(level));
  assert.equal(await chosen.getAttribute('data-level'),String(level));
  assert.ok((await cast.getAttribute('aria-label')).endsWith('1 ячейка · '+level+' круг'));
 };
 const change=async button=>{
  const [reply]=await Promise.all([nextWrite(),button.tap()]);
  assert.equal(reply.status(),200);
  await page.locator('#sync-status[data-state=ready]').waitFor();
  await frame(page);
 };
 for(const remaining of [1,0]){
  await navigate('spells');
  await change(page.locator('#magic-slot-balances button[data-resource=slot3][data-delta="-1"]:visible').first());
  assert.equal((await state()).slots[3],remaining);
  await page.setViewportSize(remaining?{width:1180,height:820}:{width:390,height:844});
  await navigate('play');
  await checkPrice(remaining?3:1);
 }
 const exhausted=await state();
 await change(cast);
 assert.deepEqual((await state()).slots,{...exhausted.slots,1:exhausted.slots[1]-1});
 await change(page.locator('#toast.show #undo'));
 await navigate('spells');
 for(let i=0;i<2;i++)await change(page.locator('#magic-slot-balances button[data-resource=slot3][data-delta="1"]:visible').first());
 await navigate('play');
 await checkPrice(3);
 assert.deepEqual((await state()).slots,before.slots);
 console.log('Magic round trip, fallback and restored price OK');
 // The server accepted a non-minimum price but its reply never arrived.
 const endpoint=origin+'/api/resources/change';
 const workspace=async()=>await (await fetch(origin+'/api/workspace')).json();
 const start=await workspace();
 const attempts=[],statuses=[];
 const loseFirst=async route=>{
  attempts.push(route.request().postDataJSON());
  const response=await route.fetch();
  statuses.push(response.status());
  if(attempts.length===1)await route.abort();
  else await route.fulfill({response});
 };
 await page.route(endpoint,loseFirst);
 try{
  await cast.tap();
  await page.locator('#sync-status[data-state=problem]').waitFor();
  assert.deepEqual(statuses,[200]);
  const accepted=await workspace();
  assert.equal(accepted.revision,start.revision+1);
  assert.deepEqual(accepted.state.slots,{...start.state.slots,3:start.state.slots[3]-1});
  await navigate('spells');
  await page.setViewportSize({width:820,height:1180});
  await Promise.all([nextWrite(),page.evaluate(()=>window.dispatchEvent(new Event('online')))]);
  await page.locator('#sync-status[data-state=ready]').waitFor();
  assert.equal(attempts.length,2);
  assert.ok(attempts[0].mutationId);
  assert.deepEqual(attempts[1],attempts[0]);
  const saved=await workspace();
  assert.deepEqual(statuses,[200,200]);
  assert.equal(saved.revision,accepted.revision);
  assert.deepEqual(saved.state,accepted.state);
 }finally{await page.unroute(endpoint,loseFirst)}
 await change(page.locator('#toast.show #undo'));
 await navigate('play');
 await checkPrice(3);
 assert.deepEqual((await workspace()).state,start.state);
 console.log('Third circle replayed exactly once and undone from Magic');
 // Leave the selected circle just outside the viewport. Only its top edge
 // becomes visible above the dock when the browser toolbar collapses.
 for(const width of [568,744]){
  await page.setViewportSize({width,height:320});
  await frame(page);
  await chosen.focus();
  await chosen.evaluate(el=>scrollBy(0,el.getBoundingClientRect().top-330));
  await frame(page);
  // Native scroll anchoring may adjust scrollY to preserve this screen coordinate.
  const position=await chosen.evaluate(el=>el.getBoundingClientRect().top);
  assert.ok(await chosen.evaluate(el=>el.getBoundingClientRect().top>=innerHeight));
  for(const height of [420,421]){
   await page.setViewportSize({width,height});
   await frame(page);
   const top=await chosen.evaluate(el=>el.getBoundingClientRect().top);
   assert.ok(Math.abs(top-position)<=1,'Partially exposed choice moved at '+width+': '+position+' → '+top);
   assert.ok(await chosen.evaluate(el=>{
    const rect=el.getBoundingClientRect(),dock=document.querySelector('.bottomnav').getBoundingClientRect();
    return el===document.activeElement&&rect.top<dock.top&&rect.bottom>dock.top;
   }));
  }
 }
 const undo=page.locator('#toast.show #undo');
 const hit=el=>{
  const r=el.getBoundingClientRect();
  return el===document.activeElement&&el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
 };
 for(const [width,height] of [[390,844],[820,1180],[1180,820],[1512,982],[568,320]]){
  await page.setViewportSize({width,height});
  await frame(page);
  await cast.focus();
  await cast.evaluate(el=>el.scrollIntoView({block:'center'}));
  const write=nextWrite();
  await page.keyboard.press('Enter');
  assert.equal((await write).status(),200);
  await page.locator('#sync-status[data-state=ready]').waitFor();
  assert.deepEqual((await state()).slots,after.slots);
  await page.keyboard.press('Tab');
  assert.ok(await undo.evaluate(hit),'Tab reaches undo at '+width);
  await page.setViewportSize({width:height,height:width});
  await frame(page);await frame(page);
  assert.ok(await undo.evaluate(hit),'Undo stays accessible at '+height);
  if(width===390||width===1180){
   await page.keyboard.press('Shift+Tab');
   assert.ok(await cast.evaluate(hit),'Back to cast at '+height);
   await page.keyboard.press('Tab');
   assert.ok(await undo.evaluate(hit));
  }
  const revert=nextWrite();
  await page.keyboard.press('Enter');
  assert.equal((await revert).status(),200);
  await page.locator('#sync-status[data-state=ready]').waitFor();
  await frame(page);
  assert.deepEqual((await state()).slots,before.slots);
  assert.ok(await cast.evaluate(hit),'Undo returns to cast at '+height);
  assert.equal(await picker.inputValue(),'3');
 }
 console.log(mode||'normal','5 keyboard casts, rotations and undo passed');

 // A confirmation posts the command before its dialog closes. The undo
 // shortcut must still belong to the visible spell that opened the dialog.
 const detect=page.locator('[data-play-cast="srd51:2014:spell:detect-magic"]');
 const invisibility=page.locator('[data-play-cast="srd51:2014:spell:invisibility"]');
 const submit=page.locator('#play-cast-form button[type=submit]');
 const focusControl=async control=>{
  await control.focus();
  await control.evaluate(el=>el.scrollIntoView({block:'center'}));
  await frame(page);
 };
 const writeFocused=async()=>{
  const reply=nextWrite();
  await page.keyboard.press('Enter');
  assert.equal((await reply).status(),200);
  await page.locator('#sync-status[data-state=ready]').waitFor();
  await frame(page);
 };
 await focusControl(detect);
 await writeFocused();
 const active=await state();
 assert.equal(active.concentration,'Обнаружение магии');
 for(const [width,height] of [[320,568],[350,640],[380,640],[390,844],[412,915],[320,320],[320,212],[540,300],[1000,600],[820,1180],[1180,820],[1512,982]]){
  await page.setViewportSize({width,height});
  await frame(page);
  await focusControl(invisibility);
  await page.keyboard.press('Enter');
  await submit.waitFor();
  assert.ok((await page.locator('#dialog .cast-warning').innerText()).includes(active.concentration));
  await page.keyboard.press('Escape');
  await frame(page);
  assert.ok(await invisibility.evaluate(hit),'Escape returns to the spell at '+width);
  const cancelled=await state();
  assert.equal(cancelled.concentration,active.concentration);
  assert.deepEqual(cancelled.slots,active.slots);

  await page.keyboard.press('Enter');
  await submit.waitFor();
  await focusControl(submit);
  await writeFocused();
  const applied=await state();
  assert.equal(applied.concentration,'Невидимость');
  assert.deepEqual(applied.slots,{...active.slots,2:active.slots[2]-1});
  await frame(page);
  const overlaps=await undo.evaluate(button=>{
   const notice=button.closest('#toast').getBoundingClientRect();
   return Array.from(document.querySelectorAll('.play-actions :is([data-play-cast],[data-play-cast-select],[data-play-cast-level]), #session-menu-trigger'))
    .filter(control=>{
     const box=control.getBoundingClientRect();
     return box.width&&box.left<notice.right&&box.right>notice.left&&box.top<notice.bottom&&box.bottom>notice.top;
    }).map(control=>control.className);
  });
  assert.deepEqual(overlaps,[],'Cast controls under Undo at '+width+'×'+height);
  assert.ok(await invisibility.evaluate(hit),'Confirmed spell at '+width);
  if(width===320){
   const y=await page.evaluate(()=>scrollY);
   await page.keyboard.press('Shift+Tab');
   await page.keyboard.press('Shift+Tab');
   await frame(page);await frame(page);
   const read=page.locator('[data-play-read="spell"][data-id="srd51:2014:spell:invisibility"]');
   assert.ok(await read.evaluate(hit),'Focused description at '+height);
   assert.ok(await read.evaluate(el=>{
    const b=el.getBoundingClientRect(),t=document.getElementById('toast').getBoundingClientRect();
    return t.bottom<=b.top||t.top>=b.bottom||t.right<=b.left||t.left>=b.right;
   }),'Undo clears the whole focused description at '+height);
   if(height===568)assert.equal(await page.evaluate(()=>scrollY),y);
   await page.keyboard.press('Tab');
   await page.keyboard.press('Tab');
   await frame(page);
   assert.ok(await invisibility.evaluate(hit),'Back to cast after reading at '+height);
  }
  await page.keyboard.press('Tab');
  await frame(page);
  assert.ok(await undo.evaluate(hit),'Confirmed cast undo at '+width);
  await page.setViewportSize({width:height,height:width});
  await frame(page);await frame(page);
  assert.ok(await undo.evaluate(hit),'Rotated concentration undo at '+height);
  if(width===820||width===390){
   await page.keyboard.press('Shift+Tab');
   assert.ok(await invisibility.evaluate(hit),'Confirmed spell via Shift+Tab at '+height);
   await page.keyboard.press('Tab');
   assert.ok(await undo.evaluate(hit));
  }
  await writeFocused();
  assert.ok(await invisibility.evaluate(hit),'Confirmed spell after undo at '+height);
  const reverted=await state();
  assert.equal(reverted.concentration,active.concentration);
  assert.deepEqual(reverted.slots,active.slots);
 }
 console.log(mode||'normal','12 concentration cancellations, clearances, switches and undos passed');
 // A small scroll can move a row into the only free area for Undo.
 for(const [width,height] of [[320,212],[320,240],[320,568],[390,844],[700,212]]){
  await page.setViewportSize({width,height});
  await frame(page);
  await focusControl(invisibility);
  await page.keyboard.press('Enter');
  await submit.waitFor();
  await focusControl(submit);
  await writeFocused();
  await undo.waitFor();
  const base=await page.evaluate(()=>scrollY);
  const outcomes=await page.evaluate(async start=>{
   const errors=[];
   const frame=()=>new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(ok)));
   const measure=()=>{
    const button=document.getElementById('undo');
    const bar=document.querySelector('.bottomnav').getBoundingClientRect();
    const bottom=bar.height?bar.top:innerHeight;
    const notice=document.querySelector('#toast').getBoundingClientRect();
    const overlaps=r=>r.left<notice.right&&r.right>notice.left&&r.bottom>notice.top&&r.top<notice.bottom;
    const hit=el=>{
     const r=el.getBoundingClientRect();
     return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
    };
    if(!button||!hit(button))return 'Undo';
    for(const el of document.querySelectorAll('.play-actions :is([data-play-cast],[data-play-cast-select],[data-play-cast-level],.play-spell-copy strong), #session-menu-trigger')){
     const r=el.getBoundingClientRect();
     if(!r.width||!overlaps(r))continue;
     if(el.tagName==='STRONG'){
      if(r.top<0||r.bottom>bottom)continue;
      const range=document.createRange();
      range.selectNodeContents(el);
      if(Array.from(range.getClientRects()).some(overlaps))return 'title';
     }else if(el.tagName==='SELECT'){
      if(r.top+10<notice.bottom&&r.bottom-10>notice.top)return 'picker';
     }else return 'command';
    }
   };
   for(const dy of [-120,-100,-80,-70,-60,-50,-40,-30,-20,-10,0,4,6,8,10,12,14,16,18,20,30,40,50,80,110,140,180]){
    window.scrollTo(0,start+dy);
    await frame();
    const reason=measure();
    if(reason)errors.push([dy,reason]);
   }
   return errors;
  },base);
  assert.deepEqual(outcomes,[],width+'×'+height+' scrolling');
  const reply=nextWrite();
  await undo.tap();
  assert.equal((await reply).status(),200);
  await page.locator('#sync-status[data-state=ready]').waitFor();
  const reverted=await state();
  assert.equal(reverted.concentration,active.concentration);
  assert.deepEqual(reverted.slots,active.slots);
 }
 console.log(mode||'normal','135 scroll positions and 5 touch undos passed');

 // Changing the active participant must not transfer the hero's concentration.
 await page.setViewportSize({width:390,height:844});
 const actor=page.locator('.play-screen');
 const next=page.locator('#play-actor-next');
 const effect=page.locator('.play-concentration-effect');
 const form=page.locator('#play-summon-form');
 await page.locator('#play-summons').tap();
 await form.locator('[name=name]').fill('Сова');
 await form.locator('[name=hp]').fill('8');
 await form.locator('[name=maximum]').fill('12');
 await form.locator('[type=submit]').tap();await frame(page);
 const owl=await actor.getAttribute('data-play-summon-id');
 assert.ok(owl);
 await next.tap();await frame(page);
 for(const [width,height] of [[320,568],[568,320],[820,1180],[1180,820],[1512,982]]){
  await page.setViewportSize({width,height});await frame(page);
  assert.equal(await actor.getAttribute('data-play-summon-id'),null);
  assert.ok((await effect.innerText()).includes(active.concentration));
  await focusControl(invisibility);
  await page.keyboard.press('Enter');await submit.waitFor();
  await focusControl(submit);await writeFocused();
  assert.ok((await effect.innerText()).includes('Невидимость'));
  await next.tap();await frame(page);
  assert.equal(await actor.getAttribute('data-play-summon-id'),owl);
  assert.equal(await effect.count(),0);
  await page.setViewportSize({width:height,height:width});await frame(page);
  assert.ok(await next.evaluate(hit),'actor arrow after rotation '+width);
  assert.deepEqual(await undo.evaluate(el=>{
    const toast=el.closest('#toast').getBoundingClientRect();
    return [...document.querySelectorAll('.play-screen button')].filter(e=>{
      const r=e.getBoundingClientRect();
      return r.width&&r.left<toast.right&&r.right>toast.left&&r.bottom>toast.top&&r.top<toast.bottom;
    }).map(e=>e.id);
  }),[],'undo overlaps summon controls after rotation from '+width);
  const applied=await state();
  assert.equal(applied.concentration,'Невидимость');
  assert.deepEqual(applied.slots,{...active.slots,2:active.slots[2]-1});
  const revert=nextWrite();
  await undo.tap();
  assert.equal((await revert).status(),200);
  await page.locator('#sync-status[data-state=ready]').waitFor();await frame(page);
  assert.ok(await next.evaluate(hit),'undo on summon returns to its arrow '+width);
  assert.equal(await actor.getAttribute('data-play-summon-id'),owl);
  assert.equal(await effect.count(),0);
  assert.equal(await page.locator('.play-hp-current').innerText(),'8');
  await next.tap();await frame(page);
  assert.equal(await actor.getAttribute('data-play-summon-id'),null);
  assert.ok((await effect.innerText()).includes(active.concentration));
  const reverted=await state();
  assert.equal(reverted.concentration,active.concentration);
  assert.deepEqual(reverted.slots,active.slots);
  console.log(width,height,'concentration undo on summon OK');
 }

 // Let Undo expire naturally while it holds keyboard focus in landscape.
 await page.setViewportSize({width:320,height:700});
 for(const command of [invisibility,detect]){
  await focusControl(command);
  await page.keyboard.press('Enter');await submit.waitFor();
  await focusControl(submit);await writeFocused();
 }
 const confirmed=await state();
 assert.equal(confirmed.concentration,active.concentration);
 assert.deepEqual(confirmed.slots,{...active.slots,1:active.slots[1]-1,2:active.slots[2]-1});
 await page.keyboard.press('Tab');await frame(page);
 assert.ok(await undo.evaluate(hit),'Undo focused before expiry');
 await page.setViewportSize({width:700,height:240});await frame(page);await frame(page);
 assert.ok(await undo.evaluate(hit),'Undo visible before expiry');
 await undo.waitFor({state:'hidden',timeout:16000});
 await frame(page);await frame(page);
 assert.ok(await detect.evaluate(el=>{
  const r=el.getBoundingClientRect();
  return el===document.activeElement&&[r.top+2,r.bottom-2].every(y=>
   el.contains(document.elementFromPoint(r.left+r.width/2,y)));
 }),'expiry returns focus to a fully visible cast command');
 const expired=await state();
 assert.deepEqual(expired.slots,confirmed.slots);
 assert.equal(expired.concentration,confirmed.concentration);
 await page.screenshot({path:join(dir,'cast-expiry.png')});
 console.log(mode||'normal','Undo expiry after rotation OK');

 // A player who has moved on must not be pulled back to the original spell.
 await focusControl(invisibility);
 await page.keyboard.press('Enter');await submit.waitFor();
 await focusControl(submit);await writeFocused();
 await page.keyboard.press('Tab');await frame(page);
 assert.ok(await undo.evaluate(hit),'Undo focused before switching actors');
 await next.tap();await frame(page);await frame(page);
 assert.equal(await actor.getAttribute('data-play-summon-id'),owl);
 assert.ok(await next.evaluate(hit),'switcher focused before expiry');
 await undo.waitFor({state:'visible'});
 const position=await page.evaluate(()=>[scrollX,scrollY]);
 await undo.waitFor({state:'hidden',timeout:16000});
 await frame(page);
 assert.deepEqual(await page.evaluate(()=>[scrollX,scrollY]),position,'expiry preserves scroll on summon');
 assert.ok(await next.evaluate(hit),'expiry must not steal focus from the summon');
 assert.equal(await actor.getAttribute('data-play-summon-id'),owl);
 console.log(mode||'normal','Undo expiry after actor change OK');
}finally{
 await browser.close();
 if(fixture.server.listening)await fixture.stop();
}
