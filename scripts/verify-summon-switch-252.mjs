import {randomUUID} from 'node:crypto';
import assert from 'node:assert/strict';
import {holdEnter} from './hold-enter-252.mjs';
import {frame,resizeVisibleArea} from './summon-viewport-252.mjs';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {mkdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {createFieldFixture} from './field-fixture.mjs';
import {createApp} from '../server/app.mjs';

const [pkg,out,mode,...extra]=process.argv.slice(2);
const rotationMode=mode==='--rotation'||mode==='--rotation-large';
if(!pkg||!out||extra.length||mode&&!rotationMode&&mode!=='--large-type')throw Error('Usage: node scripts/verify-summon-switch-252.mjs PLAYWRIGHT_PACKAGE REPORT_DIR [--large-type|--rotation|--rotation-large]');
mkdirSync(out,{recursive:true});
const {chromium}=createRequire(resolve(pkg))('playwright');
const origin='http://127.0.0.1:4337';
const store=createFieldFixture();
const server=createApp(store);
const browser=await chromium.launch({
 ...(process.env.SKAZ_QA_ENGINE?{executablePath:process.env.SKAZ_QA_ENGINE}:{channel:'msedge'}),
 args:mode==='--large-type'||mode==='--rotation-large'?['--blink-settings=minimumFontSize=24']:[]
});

const hit=el=>{
 const r=el.getBoundingClientRect();
 return el===document.activeElement&&el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
};
const ready=page=>page.locator('#sync-status[data-state=ready]').waitFor();

const themeAudit=readFileSync(new URL('./browser-theme-audit.js',import.meta.url),'utf8');
async function checkRemovalContrast(page,theme,focusId){
 const ids=['play-remove-title','play-remove-member','play-cancel-remove-summon','play-confirm-remove-summon'];
 const {labels,focus,actualTheme}=await page.evaluate(ids=>{
  const audit=window.auditSkazTheme();
  return {labels:audit.rows.filter(row=>ids.includes(row.id)),focus:audit.focus,actualTheme:audit.theme};
 },ids);
 assert.equal(actualTheme,theme,'applied theme');
 assert.deepEqual(labels.map(row=>row.id).sort(),ids.sort());
 assert.equal(focus?.id,focusId);
 assert.ok(focus.visible);
 for(const result of [...labels,focus]){
  assert.ok(result.pass===true&&Number.isFinite(result.ratio)&&!result.manual?.length,
   'Unverified contrast: '+JSON.stringify(result));
 }
}

const before=store.read();
async function check([width,height,theme]){
 const page=await browser.newPage({viewport:{width,height},hasTouch:true});
 const l=s=>page.locator(s);
 const manager=l('#play-summons'),form=l('#play-summon-form'),actor=l('.play-screen');
 const current=()=>actor.getAttribute('data-play-summon-id');
 const actions=()=>l('#play-turn-action [data-turn-remaining]').innerText();
 const keyboard=page.keyboard;
 const click=async selector=>{await l(selector).tap();await frame(page)};
 const next=l('#play-actor-next');
 const edits=async (left,max)=>{
  await click('#play-turn-action');
  await l('#play-turn-form [name=remaining]').fill(String(left));
  await l('#play-turn-form [name=maximum]').fill(String(max));
  await click('#play-turn-form button[type=submit]');
  assert.equal(await actions(),String(left));
 };
 const add=async hp=>{
  await manager.tap();
  if(hp===12)await click('#play-summon-new');
  await form.locator('[name=name]').fill('Страж');
  await form.locator('[name=hp]').fill(String(hp));
  await form.locator('[name=maximum]').fill('12');
  await click('#play-summon-form button[type=submit]');
  await frame(page);
  assert.ok(await manager.evaluate(hit),'switcher focus after creation');
  assert.ok(await manager.evaluate(el=>{
   const tools=el.closest('.play-actor-tools');
   if(!tools.parentElement.matches('.play-screen'))return true;
   const buttons=[...document.querySelectorAll('.play-battle-controls button:not([hidden])')];
   const top=Math.min(...buttons.map(button=>button.getBoundingClientRect().top));
   const bottom=document.querySelector('.bottomnav')?.getBoundingClientRect().top||innerHeight;
   if(tools.getBoundingClientRect().bottom-top+8>bottom)return true;
   return buttons.length===2&&buttons.every(button=>{
    const r=button.getBoundingClientRect();
    return [r.top+2,r.bottom-2].every(y=>button.contains(document.elementFromPoint(r.left+r.width/2,y)));
   });
  }),'battle controls visible above summon selector at '+width+'×'+height);
  return current();
 };
 page.setDefaultTimeout(5000);
 try{
  await page.addInitScript(value=>localStorage.setItem('skaz-theme',value),theme);
  await page.goto(origin+'/#play');
  await ready(page);
  await click('#play-battle-toggle');
  await edits(1,2);
  await page.evaluate(()=>document.fonts.ready);
  if(rotationMode){
   const toggle=l('#play-resource-toggle'),prev=l('#play-actor-prev');
   const resize=async size=>{await page.setViewportSize(size);await frame(page);await frame(page)};
   const wide={width:1512,height:982},compact={width,height};
   const visible=async control=>{
    await frame(page);
    assert.ok(await control.evaluate(el=>{
     const controls=el.closest('.play-actor-tools').querySelectorAll('button');
     return el===document.activeElement&&controls.length===3&&[...controls].every(button=>{
      const r=button.getBoundingClientRect();
      return [3,r.height/2,r.height-3].every(y=>
       button.contains(document.elementFromPoint(r.x+r.width/2,r.y+y)));
     });
    }),width+' '+await control.getAttribute('id')+' should remain visible');
   };
   const summon=await add(8);
   assert.deepEqual(await l('.play-actor-chevron').evaluateAll(nodes=>
    nodes.map(node=>new DOMMatrix(getComputedStyle(node).transform).b)),[1,-1],'previous and next point left and right');
   await edits(0,3);
   await next.press('Enter');await visible(next);
   for(const collapsed of [false,true]){
    await resize(wide);
    if(collapsed){
     await toggle.tap();
     await resize(compact);await resize(wide);
    }
    await manager.focus();await keyboard.press('Tab');await visible(next);
    await resize(compact);
    if(collapsed&&width===844)await page.screenshot({path:out+'/actor-compact.png'});
    await visible(next);
    await keyboard.press('Shift+Tab');await keyboard.press('Shift+Tab');await visible(prev);
    await resize(wide);await visible(prev);
    await keyboard.press('Tab');await keyboard.press('Tab');
    await keyboard.press('Enter');await visible(next);
    assert.equal(await current(),summon);
    assert.equal(await actions(),'0');
    await resize(compact);await visible(next);
    if(!collapsed&&width===1000)await page.screenshot({path:out+'/actor-heading.png'});
    await keyboard.press('Enter');await visible(next);
    assert.equal(await current(),null);
    assert.equal(await actions(),'1');
    assert.equal(await toggle.getAttribute('aria-expanded'),String(!collapsed));
    await resize(wide);await visible(next);
   }
   // The opener moves between the heading and actor strip while the dialog
   // is open. Equal names must not change which actor receives the next turn.
   await next.press('Enter');await visible(next);
   assert.equal(await current(),summon);
   const second=await add(12);
   assert.ok(second&&second!==summon);
   await edits(4,5);
   for(const [id,count] of [[second,'4'],[null,'1'],[summon,'0']]){
    assert.equal(await current(),id);
    for(const [size,key] of [[compact,true],[wide,false]]){
     if(key)await manager.press('Enter');
     else await manager.tap();
     await l('#play-summon-dialog').waitFor();
     await resize(size);
     if(key)await keyboard.press('Escape');
     else await click('#dialog .dialog-close');
     await visible(manager);
     assert.equal(await current(),id);
     assert.equal(await actions(),count);
    }
    await next.press('Enter');await visible(next);
   }
   assert.equal(await current(),second);
   if(width===320){
    for(let i=3;i<=12;i++)await add(12);
    await next.press('Enter');await visible(next);
    assert.equal(await current(),null);
    assert.equal(await manager.getAttribute('aria-label'),'Призывы · 12');
    for(const size of [compact,{width:1000,height:600},{width:1180,height:820},wide]){
     await resize(size);await visible(next);
     assert.ok(await manager.evaluate(el=>{
      const label=el.querySelector('.play-roster-label'),count=el.querySelector('.play-roster-total');
      return label?.textContent==='Призывы'&&count?.textContent==='12'&&
       [label,count].every(part=>part.clientWidth>=part.scrollWidth&&part.clientWidth>0)&&
       count.getBoundingClientRect().right<=el.getBoundingClientRect().right;
     }),'full summon count at '+size.width);
    }
   }
   assert.equal(store.read().revision,before.revision);
   console.log(width,height,theme,'rotation OK');
   return;
  }
  const commandPosition=()=>page.evaluate(()=>{
   const rect=selector=>document.querySelector(selector).getBoundingClientRect();
   const controls=[...document.querySelectorAll('.play-actor-tools button')];
   for(const control of controls){
    const box=control.getBoundingClientRect();
    if(box.width<44||box.height<44)throw Error('Small actor target: '+control.id);
   }
   return ['.play-spell-scopes','.play-spell-action'].map(selector=>{
    const box=rect(selector);
    return [box.x+scrollX,box.y+scrollY,box.width];
   });
  });
  const baseline=await commandPosition();
  // These two tablet profiles put the single button beside the title.
  // The first summon adds a separate switcher. Its row stays put until
  // the last removal restores the original heading (Figma 288:3).
  const inline=width===700||width===820;
  if(inline)assert.equal(await l('.play-actions > .play-actor-tools').evaluate(el=>getComputedStyle(el).gridColumnStart),'2');
  const rosterPosition=baseline.map(([x,y,w])=>[x,y+(inline?32:0),w]);
  const first=await add(8);
  await edits(0,3);
  const second=await add(12);
  assert.ok(first&&second&&first!==second);
  await edits(4,5);
  const checkChoice=async (button,id,count)=>{
   await holdEnter(page,button,async()=>{
    assert.equal(await current(),id,'one change of participant');
    assert.equal(await actions(),count);
    assert.equal(await l('#dialog[open]').count(),0,'selection stays closed');
   });
  };
  await checkChoice(l('#play-actor-prev'),first,'0');
  await checkChoice(next,second,'4');
  await next.scrollIntoViewIfNeeded();await frame(page);
  const r=await next.boundingBox();
  const x=r.x+r.width/2,y=r.y+r.height/2;
  for(const [id,count] of [[null,'1'],[first,'0'],[second,'4']]){
   await page.touchscreen.tap(x,y);await frame(page);
   assert.equal(await current(),id,'same touch position');
   assert.equal(await actions(),count,'independent turn');
   if(id===null)assert.deepEqual(await commandPosition(),rosterPosition,'hero actions with two summons');
   assert.ok(await next.evaluate(hit),'arrow stays focused');
   const box=await next.boundingBox();
   assert.ok(Math.abs(box.y-r.y)<=1&&Math.abs(box.x-r.x)<=1,'stable arrows');
  }
  await page.screenshot({path:out+'/switch-final-'+width+'.png'});
  if(width===820||width===1180){
   await page.setViewportSize({width:height,height:width});
   await frame(page);
   assert.ok(await next.evaluate(hit),'focus after rotation');
   const rotated=await next.boundingBox();
   await keyboard.press('Enter');await frame(page);
   assert.equal(await current(),null);
   const hero=await next.boundingBox();
   assert.ok(Math.abs(hero.y-rotated.y)<=1&&Math.abs(hero.x-rotated.x)<=1,'stable after rotation');
   await l('#play-actor-prev').press('Enter');await frame(page);
   assert.equal(await current(),second);
   await page.setViewportSize({width,height});await frame(page);
   assert.ok(await l('#play-actor-prev').evaluate(hit),'reverse focus after rotation');
  }
  assert.equal(await l('#workspace-health').count(),1);
  assert.equal(await l('.play-actor-measure').count(),0);
  await click('#play-summons');
  const list=l('[data-play-select-summon]');
  assert.equal(await list.count(),3);
  assert.match(await list.nth(1).innerText(),/№1 · «Страж» · хиты 8\/12/);
  assert.match(await list.nth(2).innerText(),/№2 · «Страж» · хиты 12\/12/);
  assert.equal(await list.nth(2).getAttribute('aria-pressed'),'true');
  await page.screenshot({path:out+'/list-final-'+width+'.png'});
  await checkChoice(list.nth(1),first,'0');
  await click('#workspace-health');
  const hp=l('#play-summon-hp');
  await hp.focus();await hp.selectText();
  if(width===820||width===1180){
   // Reduce the visible height for text entry, then change orientation mid-edit.
   await keyboard.type('10');await keyboard.press('ArrowLeft');
   const original=await hp.elementHandle();
   try{
    for(const size of [{width,height:Math.floor(height/2)},{width:height,height:Math.floor(width/2)},{width:height,height:width},{width,height}]){
     await page.setViewportSize(size);await frame(page);
     assert.ok(await hp.evaluate(hit),'focused HP field remains visible '+JSON.stringify(size));
     assert.deepEqual(await hp.evaluate((el,node)=>[el===node,el.value,el.selectionStart,el.selectionEnd],original),[true,'10',1,1]);
    }
   }finally{await original.dispose()}
   await keyboard.press('Backspace');
  }else await keyboard.type('0');
  assert.equal(await hp.inputValue(),'0');
  await click('#play-summon-form button[type=submit]');
  assert.equal(await current(),first);
  assert.equal(await l('.play-hp-current').innerText(),'0');
  await page.reload();await ready(page);await frame(page);
  assert.equal(await current(),first);
  assert.equal(await actions(),'0');
  await click('#play-next-round');
  assert.equal(await actions(),'3');
  for(const [id,count] of [[second,'5'],[null,'2'],[first,'3']]){
   await next.press('Enter');await frame(page);
   assert.equal(await current(),id);
   assert.equal(await actions(),count);
   assert.ok(await next.evaluate(hit));
  }
  if(width===700||width===820){
   await manager.tap();
   const name=form.locator('[name=name]'),hits=form.locator('[name=hp]');
   await name.fill('Черновик');await hits.fill('7');
   await holdEnter(page,list.nth(2),async()=>{
    assert.ok(await l('#play-switch-confirmation').isVisible());
    assert.equal(await current(),first);
   });
   await holdEnter(page,l('#play-switch-back'),async()=>{
    assert.ok(await form.isVisible(),'returning to draft must not submit');
    assert.equal(await name.inputValue(),'Черновик');
    assert.equal(await hits.inputValue(),'7');
    assert.ok(await name.evaluate(el=>document.activeElement===el));
   });
   for(const trigger of ['#play-summon-new','#play-remove-summon']){
    await click(trigger);await click('#dialog .dialog-close');
    assert.equal(await name.inputValue(),'Черновик');
    assert.equal(await hits.inputValue(),'7');
    assert.ok(await l(trigger).evaluate(hit),'nested close restores draft focus');
   }
   await click('#dialog .dialog-close');
   assert.equal(await l('#dialog[open]').count(),0);
   assert.equal(await current(),first);
   assert.equal(await l('.play-hp-current').innerText(),'0');
  }
  // Use the keyboard here so the theme audit checks the visible focus ring.
  await page.addScriptTag({content:themeAudit});
  await holdEnter(page,l('#play-remove-active-summon'),async()=>{
   assert.equal(await page.evaluate(()=>document.activeElement.id),'play-cancel-remove-summon');
   assert.equal(await current(),first);
  });
  await frame(page);
  await checkRemovalContrast(page,theme,'play-cancel-remove-summon');
  assert.match(await l('#play-remove-summon-confirmation').innerText(),/№1 · «Страж» · хиты 0\/12/);
  assert.ok(await l('#play-cancel-remove-summon').evaluate(hit),'cancel visible on open');
  await keyboard.press('Tab');await frame(page);
  assert.ok(await l('#play-confirm-remove-summon').evaluate(hit),'confirmation visible on Tab');
  await checkRemovalContrast(page,theme,'play-confirm-remove-summon');
  await keyboard.press('Escape');await frame(page);
  assert.equal(await current(),first);
  assert.ok(await l('#play-remove-active-summon').evaluate(hit),'return to removal control');
  await click('#play-remove-active-summon');
  await click('#play-confirm-remove-summon');
  assert.equal(await current(),null);
  assert.deepEqual(await commandPosition(),rosterPosition,'one and two summons must place actions identically');
  await manager.tap();
  assert.equal(await list.count(),2,'hero and one survivor');
  assert.equal(await list.nth(1).getAttribute('data-play-select-summon'),second);
  await list.nth(1).tap();await frame(page);
  assert.equal(await actions(),'5');
  assert.equal(await l('.play-hp-current').innerText(),'12');
  if(width===320||height===240){
   // One survivor remains. Fill the remaining places through the actual dialog.
   for(let i=2;i<=12;i++){
    await manager.tap();await click('#play-summon-new');await frame(page);
    const field=form.locator('[name=name]');
    assert.ok(await field.evaluate(hit),'visible name '+i);
    await field.fill('Страж');await form.locator('[name=hp]').fill(String(i));await form.locator('[name=maximum]').fill('12');
    await click('#play-summon-form button[type=submit]');
   }
   await manager.tap();await click('[data-play-select-summon=""]');await manager.tap();
   assert.equal(await form.count(),0);
   assert.match(await l('#play-summon-dialog').innerText(),/до 12 призывов/);
   assert.equal(await list.count(),13);
   const last=await list.last().getAttribute('data-play-select-summon');
   await list.last().tap();await manager.tap();
   await form.locator('[name=hp]').fill('0');
   await click('#play-summon-form button[type=submit]');
   assert.equal(await current(),last);assert.equal(await l('.play-hp-current').innerText(),'0');
   await click('#play-remove-active-summon');await click('#play-confirm-remove-summon');
   await manager.tap();assert.equal(await list.count(),12);
   assert.equal(await l('#play-summon-bestiary').count(),1);
   await form.locator('[name=name]').fill('Сова');await form.locator('[name=hp]').fill('1');await form.locator('[name=maximum]').fill('2');
   await click('#play-summon-form button[type=submit]');
   await page.reload();await ready(page);await manager.tap();
   assert.equal(await list.count(),13);assert.match(await list.last().innerText(),/Сова/);
   assert.notEqual(await current(),last);
  }else{
   await click('#play-remove-active-summon');
   await click('#play-confirm-remove-summon');
   assert.equal(await next.count(),0);
   assert.deepEqual(await commandPosition(),baseline,'restored single control must not move hero actions');
  }
  assert.equal(store.read().revision,before.revision);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  console.log(width,height,theme,'OK');
 }catch(e){
  console.log(width,height,e.message);await page.screenshot({path:out+'/fail-'+width+'.png'});throw e;
 }finally{await page.close()}
}
async function prepareSummon(page){
 const form=page.locator('#play-summon-form');
 await page.locator('#play-summons').tap();
 await form.locator('[name=name]').fill('Страж маяка');
 await form.locator('[name=hp]').fill('8');
 await form.locator('[name=maximum]').fill('12');
 await form.locator('[type=submit]').tap();await frame(page);
 const actor=page.locator('.play-screen');
 const id=await actor.getAttribute('data-play-summon-id');
 assert.ok(id);
 await page.locator('#play-actor-next').tap();await frame(page);
 assert.equal(await actor.getAttribute('data-play-summon-id'),null);
 return id;
}

async function editSummonAcrossRotation(page,id,deliver,keyboard){
 const {width,height}=page.viewportSize();
 await page.locator('#play-actor-next').tap();await frame(page);
 assert.equal(await page.locator('.play-screen').getAttribute('data-play-summon-id'),id);
 await page.locator('#workspace-health').tap();
 const hp=page.locator('#play-summon-hp');
 await hp.selectText();await page.keyboard.type('10');await page.keyboard.press('ArrowLeft');
 await page.setViewportSize({width:height,height:width});await frame(page);
 if(keyboard)await resizeVisibleArea(page,165,40);
 await deliver();
 assert.ok(await hp.evaluate(hit),'visible HP after rotation and lost reply');
 if(keyboard)assert.ok(await hp.evaluate(el=>{
  const bounds=el.labels[0].getBoundingClientRect();
  const clip=document.querySelector('#dialog-content').getBoundingClientRect();
  return bounds.top>=Math.max(clip.top,visualViewport.offsetTop)&&
   bounds.bottom<=Math.min(clip.bottom,visualViewport.offsetTop+visualViewport.height);
 }),'HP and label fit above the keyboard after a lost reply');
 assert.deepEqual(await hp.evaluate(el=>[el.value,el.selectionStart,el.selectionEnd]),['10',1,1]);
 await page.keyboard.press('Backspace');
 assert.equal(await hp.inputValue(),'0');
 await page.keyboard.press('Enter');await frame(page);
 if(keyboard)await resizeVisibleArea(page,null,null);
 await page.setViewportSize({width,height});await frame(page);
 assert.ok(await page.locator('#workspace-health').evaluate(hit),'focus on the saved summon HP');
 await checkSingleSummon(page,id);
}

async function checkSpentSlot(page,pending){
 const group=page.locator('#quick-resource-list [data-resource-key=slot3]');
 assert.deepEqual(await group.evaluate(el=>[
  el.querySelector('.tracker-current').textContent,
  el.hasAttribute('data-resource-exhausted'),
  el.hasAttribute('data-resource-pending'),
  el.querySelectorAll('button[data-delta="-1"]').length
 ]),['0',true,pending,0],'last slot and confirmation on hero');
}

async function cancelBeforeReply(page,id,deliver,method,lost){
 const next=page.locator('#play-actor-next');
 const actor=page.locator('.play-screen');
 const health=page.locator('#workspace-health');
 await next.tap();await frame(page);
 assert.equal(await actor.getAttribute('data-play-summon-id'),id);
 await health.tap();
 const hp=page.locator('#play-summon-hp');
 assert.equal(await hp.inputValue(),'8');
 await hp.selectText();await page.keyboard.type('0');
 await resizeVisibleArea(page,165,40);
 assert.ok(await hp.evaluate(hit),'editing HP before cancel');
 assert.equal(await hp.inputValue(),'0');
 if(method==='escape')await page.keyboard.press('Escape');
 else await page.locator('.dialog-close').tap();
 await frame(page);await resizeVisibleArea(page,null,null);
 assert.ok(await health.evaluate(hit),'cancel returns to summon HP');
 assert.equal(await page.locator('.play-hp-current').innerText(),'8');
 await next.press('Enter');await frame(page);
 for(const phase of ['pending','settled']){
  if(phase==='settled')await deliver();
  assert.equal(await actor.getAttribute('data-play-summon-id'),null,phase);
  assert.ok(await next.evaluate(hit),'hero navigation focus '+phase);
  assert.equal(await page.locator('.play-hp-current').innerText(),'40');
  assert.equal(await hp.isVisible(),false);
  await checkSpentSlot(page,phase==='pending'||lost);
 }
}

async function checkSingleSummon(page,id,expected='0'){
 assert.equal(await page.locator('.play-screen').getAttribute('data-play-summon-id'),id);
 assert.equal(await page.locator('.play-hp-current').innerText(),expected);
 await page.locator('#play-summons').tap();
 const members=await page.locator('[data-play-select-summon]').evaluateAll(buttons=>
  buttons.map(el=>[el.dataset.playSelectSummon,el.getAttribute('aria-pressed')]));
 assert.deepEqual(members,[['','false'],[id,'true']],'hero and original summon only');
 await page.keyboard.press('Escape');await frame(page);
}

async function openDraftAcrossSave(page,deliver){
  await page.locator('#workspace-wallet').focus();
  await page.keyboard.press('Tab');await frame(page);
  assert.ok(await page.locator('#skip-to-summons').evaluate(hit),'shortcut while saving');
  await page.keyboard.press('Enter');await frame(page);
  const summons=page.locator('#play-summons');
  assert.ok(await summons.evaluate(hit),'summons while saving');
  await page.keyboard.press('Enter');
  const hp=page.locator('#play-summon-hp');
  await hp.selectText();
  await page.keyboard.press('1');
  assert.equal(await hp.inputValue(),'1');
  await deliver();
  assert.ok(await hp.evaluate(el=>document.activeElement===el),'focus after save');
  await page.keyboard.type('2');
  assert.equal(await hp.inputValue(),'12');
  await page.keyboard.press('Escape');await frame(page);
  assert.ok(await summons.evaluate(hit),'focus after cancel');
}

async function checkPendingSlot(width,height,theme,scenario,remaining,cancel){
 const keyboard=scenario==='lost above keyboard';
 const rotate=keyboard||scenario==='lost during edit';
 const delayResponse=scenario!=='delayed request',lost=rotate||scenario==='lost response';
 const circle=(keyboard||cancel)?3:rotate?2:1;
 // Keep the intended last-slot and partial spends independent of the run order.
 const {revision,state}=store.read();
 if(state.slots[circle]!==remaining){
  store.update({mutationId:randomUUID(),expectedRevision:revision,label:'QA',state:{...state,slots:{...state.slots,[circle]:remaining}}});
 }
 const page=await browser.newPage({viewport:{width,height},hasTouch:true});
 page.setDefaultTimeout(5000);
 const initial=store.read(),errors=[];
 page.on('pageerror',error=>errors.push(error.message));
 const url=origin+'/api/resources/change';
 const requests=[];
 const gate=Promise.withResolvers();
 const pending=Promise.withResolvers();
 try{
  await page.addInitScript(value=>localStorage.setItem('skaz-theme',value),theme);
  await page.goto(origin+'/#play');
  await ready(page);
  await page.route(url,async route=>{
   requests.push(route.request().postDataJSON());
   if(requests.length>1)return route.continue();
   try{
    const response=delayResponse?await route.fetch():null;
    pending.resolve();
    await gate.promise;
    if(lost)await route.abort('failed');
    else if(response)await route.fulfill({response});
    else await route.continue();
   }catch(error){pending.reject(error);errors.push(error.message)}
  });
  const id=rotate||cancel?await prepareSummon(page):null;
  assert.equal(initial.state.slots[circle],remaining);
  if(cancel)assert.equal(remaining,1);
  const slot=page.locator('#quick-resource-list button[data-resource=slot'+circle+'][data-delta="-1"]').first();
  await slot.focus();
  await page.keyboard.press('Enter');
  const timer=setTimeout(()=>pending.reject(Error('slot request missing')),5000);
  try{await pending.promise}finally{clearTimeout(timer)}
  // Hold either the outgoing request or the acknowledgement of an already committed change.
  assert.equal(store.read().revision,initial.revision+(delayResponse?1:0));
  async function deliver(){
   const reply=lost?page.waitForEvent('requestfailed',request=>request.url()===url):page.waitForResponse(url);
   gate.resolve();
   if(lost){
    await reply;
    await page.locator('#resource-send:not([aria-disabled])').waitFor({state:'attached'});
   }else{
    assert.ok((await reply).ok());
    await ready(page);
   }
   await frame(page);
  }
  if(cancel)await cancelBeforeReply(page,id,deliver,cancel,lost);
  else if(id)await editSummonAcrossRotation(page,id,deliver,keyboard);
  else await openDraftAcrossSave(page,deliver);
  assert.equal(requests.length,1);
  if(lost){
   if(!rotate&&!cancel)assert.equal(initial.state.slots[1],1,'retry must cover the last slot');
   const menu=page.locator('#session-menu-trigger');
   await menu.focus();
   await page.keyboard.press('Enter');
   await page.keyboard.press('Tab');await frame(page);
   if(rotate){await page.setViewportSize({width:height,height:width});await frame(page)}
   assert.ok(await page.locator('#resource-send').evaluate(hit),'send queue with keyboard');
   const retry=page.waitForResponse(url);
   await page.keyboard.press('Enter');
   assert.ok((await retry).ok());
   await ready(page);await frame(page);
   assert.ok(await menu.evaluate(hit),'return to menu after retry');
   assert.equal(requests.length,2);
   assert.deepEqual(requests[1],requests[0],'retry the same mutation');
  }
  if(id){
   if(cancel)await checkSpentSlot(page,false);
   await page.reload();await ready(page);await frame(page);
   if(cancel){
    assert.equal(await page.locator('.play-screen').getAttribute('data-play-summon-id'),null);
    await checkSpentSlot(page,false);
    await page.locator('#play-actor-next').tap();await frame(page);
   }
   await checkSingleSummon(page,id,cancel?'8':'0');
  }
  const saved=store.read();
  assert.equal(saved.revision,initial.revision+1);
  assert.deepEqual(saved.state.slots,{...initial.state.slots,[circle]:initial.state.slots[circle]-1});
  assert.deepEqual(errors,[]);
  console.log(width,height,scenario,cancel??'','OK');
 }finally{gate.resolve();await page.close()}
}
try{
 await new Promise((ok,fail)=>{server.once('error',fail);server.listen(4337,'127.0.0.1',ok)});
 const profiles=[[320,568,'polar'],[390,844,'atlas'],[700,240,'coal'],[820,1180,'atlas'],[1180,820,'coal'],[1000,600,'polar']];
 if(rotationMode)profiles.push([568,320,'coal'],[844,390,'polar']);
 else profiles.push([1512,982,'polar']);
 for(const profile of profiles)await check(profile);
 if(!rotationMode){
  for(const profile of [
   [390,844,'polar','delayed request',4],
   [820,1180,'coal','delayed response',3],
   [568,320,'atlas','delayed response',2],
   [320,568,'polar','lost response',1],
   [820,1180,'coal','lost during edit',3],
   [1180,820,'atlas','lost during edit',2],
   [320,568,'polar','lost above keyboard',2],
   [568,320,'coal','lost above keyboard',1],
   [744,1133,'atlas','lost above keyboard',1],
   [1133,744,'coal','lost during edit',1],
   [320,568,'polar','delayed response',1,'escape'],
   [568,320,'coal','delayed response',1,'close'],
   [820,1180,'atlas','lost response',1,'close'],
   [1180,820,'polar','lost response',1,'escape']
  ])await checkPendingSlot(...profile);
 }
}finally{
 await browser.close();
 if(server.listening){server.closeAllConnections();await new Promise(ok=>server.close(ok))}
 store.close();
}
