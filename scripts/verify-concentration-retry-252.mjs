import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';

const [pkg,option,...extra]=process.argv.slice(2);
if(!pkg||extra.length||option&&option!=='--large-type')throw Error('Usage: node scripts/verify-concentration-retry-252.mjs ABSOLUTE_PLAYWRIGHT_PACKAGE [--large-type]');
const {chromium}=createRequire(resolve(pkg))('playwright');
const origin='http://127.0.0.1:4337';
const change=origin+'/api/resources/change';
const read=async()=> (await fetch(origin+'/api/workspace')).json();
const frame=p=>p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
async function check(browser,width,height,theme,mode,buffer=15){
 const picker=mode==='pickerSlot'||mode==='shared';
 const sharedHealth=mode==='sharedHealth';
 const extraSpells=[];
 if(picker||['cantrip','adjacent','conflict'].includes(mode))extraSpells.push('resistance');
 else if(mode.endsWith('Slot'))extraSpells.push('fly');
 else if(mode==='shortTouch')extraSpells.push('hypnotic-pattern');
 const fixture=createQuickAccessFixture({extraSpells,campaignPeople:sharedHealth,lastSlot:picker,emptyThirdCircle:picker});
 let p;
 try{
  await new Promise((ok,fail)=>fixture.server.once('error',fail).listen(4337,'127.0.0.1',ok));
  p=await browser.newPage({viewport:{width,height},hasTouch:true});
  p.setDefaultTimeout(5000);
  await p.addInitScript(t=>localStorage.setItem('skaz-theme',t),theme);
  if(mode==='temporaryHit'||sharedHealth){
   const {revision,state}=await read();
   const updated=await fetch(origin+'/api/workspace',{
    method:'PUT',headers:{'Content-Type':'application/json','X-Skaz-Client':'local-v1',Origin:origin},
    body:JSON.stringify({mutationId:crypto.randomUUID(),expectedRevision:revision,label:'Проверка хитов',
     state:{...state,hp:102,maxHp:125,tempHp:buffer,profile:{...state.profile,name:sharedHealth?'Мирен Таль':'Мирен Длинное Имя '.repeat(4).trim()}}})
   });
   assert.equal(updated.status,200);
  }
  if((mode==='summary'||mode==='shortTouch')&&process.env.SKAZ_QA_FOCUS_SUMMARY==='fallback')await p.route('**/api/art',route=>route.abort('failed'));
  await p.goto(origin+'/#play');
  const ready=async()=>{await p.locator('#sync-status[data-state=ready]').waitFor();await frame(p)};
  await ready();
  assert.equal(await p.locator('body').getAttribute('data-theme'),theme);
  const cast=id=>p.locator('[data-play-cast="srd51:2014:spell:'+id+'"]');
  const submit=p.locator('#play-cast-form button[type=submit]');
  const spend=p.locator('#quick-resource-list button[data-resource=slot2][data-delta="-1"]').last();
  const write=async control=>{
   const [reply]=await Promise.all([p.waitForResponse(change),control.press('Enter')]);
   assert.equal(reply.status(),200);
   await ready();
  };
  // Deliver the command to the server, then drop only its successful response.
  const lose=()=>p.route(change,async route=>{
   const reply=await route.fetch();
   assert.equal(reply.status(),200);
   await reply.dispose();
   await route.abort('failed');
  },{times:1});
  if(mode==='shortTouch'){
   const before=await read();
   const title=p.locator('.play-spell-row[data-id$=":hypnotic-pattern"]');
   await title.press('Enter');
   await p.locator('#dialog[open]').waitFor();
   await p.keyboard.press('Escape');
   await frame(p);
   await p.keyboard.press('Tab');
   await frame(p);
   assert.equal((await read()).revision,before.revision,'Reading must not spend a slot');
   const button=cast('hypnotic-pattern');
   assert.ok(await button.evaluate(el=>el===document.activeElement));
   // Locator.tap would scroll the target into view and hide a dock overlap.
   const tapVisible=async control=>{
    const point=await control.evaluate(el=>{
     const b=el.getBoundingClientRect();
     const x=b.left+b.width/2,y=b.top+b.height/2;
     return el.contains(document.elementFromPoint(x,y))?[x,y]:null;
    });
    assert.ok(point,'Touch target obscured at '+width+'×'+height);
    const [reply]=await Promise.all([p.waitForResponse(change),p.touchscreen.tap(...point)]);
    assert.equal(reply.status(),200);
    await ready();
   };
   await tapVisible(button.locator('.play-cast-note'));
   const used=await read();
   assert.equal(used.revision,before.revision+1);
   assert.equal(used.state.concentration,'Гипнотический узор');
   assert.deepEqual(used.state.slots,{...before.state.slots,3:before.state.slots[3]-1});
   await tapVisible(p.locator('#toast.show #undo'));
   const restored=await read();
   assert.equal(restored.revision,before.revision+2);
   assert.equal(restored.state.concentration,before.state.concentration);
   assert.deepEqual(restored.state.slots,before.state.slots);
   return;
  }
  if(mode==='summary'){
   const button=cast('detect-magic');
   const row=p.locator('.play-spell-row[data-id$=":detect-magic"]');
   const fallback=process.env.SKAZ_QA_FOCUS_SUMMARY==='fallback';
   await row.scrollIntoViewIfNeeded();
   const picture=row.locator(fallback?'.skaz-art-fallback .ui-icon':'.skaz-art-loaded img');
   await picture.waitFor();
   const original=await picture.elementHandle();
   if(!fallback)await original.evaluate(img=>img.decode());
   const measure=async active=>{
    await p.evaluate(()=>document.fonts.ready);
    await frame(p);
    const label=row.locator('.play-focus-summary > [aria-hidden=false]');
    assert.match(await label.textContent(),/На себя · Концентрация · Ритуал/);
    assert.equal((await label.textContent()).includes('действует'),active);
    const layout=await label.evaluate(el=>{
     const copy=el.closest('small');
     const action=el.closest('.play-spell-action');
     const controls=action.querySelector('[data-play-cast]');
     const box=action.getBoundingClientRect(),button=controls.getBoundingClientRect();
     return {
      visible:copy.clientWidth>1,room:copy.clientWidth,width:el.clientWidth,
      overflow:[el,el.parentElement,copy,copy.parentElement,action].some(n=>
       n.scrollWidth>n.clientWidth+1||n.scrollHeight>n.clientHeight+1),
      geometry:[box.height,button.x-box.x,button.y-box.y,button.width,button.height]
     };
    });
    assert.ok(layout.visible,JSON.stringify({width,height,active,layout}));
    assert.ok(layout.width>=layout.room-1,JSON.stringify(layout));
    assert.equal(layout.overflow,false,JSON.stringify(layout));
    assert.ok(await original.evaluate(node=>node.isConnected&&getComputedStyle(node).visibility==='visible'));
    if(!fallback)return layout.geometry;
    const icon=await row.evaluate(el=>{
     const tile=el.querySelector('.play-art').getBoundingClientRect();
     const glyph=el.querySelector('.skaz-art-fallback .ui-icon').getBoundingClientRect();
     const marker=el.querySelector('.play-concentration-marker')?.getBoundingClientRect();
     const level=el.querySelector('.play-spell-level').getBoundingClientRect();
     return {
      clear:glyph.bottom<=level.top+0.5&&(!marker?.width||glyph.right<=marker.left+0.5),
      geometry:[glyph.x-tile.x,glyph.y-tile.y,glyph.width,glyph.height]
     };
    });
    assert.ok(icon.clear,'School icon overlaps a badge at '+width);
    assert.ok(icon.geometry[2]>=18&&icon.geometry[3]>=18);
    return [...layout.geometry,...icon.geometry];
   };
   const baseline=await measure(false);
   const before=await read();
   await write(button);
   assert.deepEqual(await measure(true),baseline);
   assert.equal((await read()).state.slots[1],before.state.slots[1]-1);
   await write(p.locator('#toast #undo'));
   assert.deepEqual(await measure(false),baseline);
   const after=await read();
   assert.deepEqual(after.state.slots,before.state.slots);
   assert.equal(after.state.concentration,before.state.concentration);
   return;
  }
  if(mode==='sharedHealth'){
   const hp=p.locator('#workspace-health');
   let first;
   const compact=width<=650&&height>=300&&height<=360&&width>height;
   for(const page of ['play','hero','spells','inventory','map','library']){
    await p.goto(origin+'/#'+page);
    await p.waitForFunction(name=>document.body.dataset.page===name,page);
    await ready();
    await p.evaluate(async()=>{
     await document.fonts.ready;
     window.scrollTo({top:0,behavior:'instant'});
    });
    await frame(p);
    const pos=await hp.evaluate(el=>{
     const r=el.getBoundingClientRect();
     const x=r.left+r.width/2,y=r.top+r.height/2;
     const target=document.elementFromPoint(x,y);
     return {hit:el.contains(target),target:target?.className,scroll:window.scrollY,rect:[r.x,r.y,r.width,r.height]};
    });
    const label=width+'×'+height+' '+page;
    assert.ok(pos.hit,'HP inaccessible on '+label+' '+JSON.stringify(pos));
    assert.equal(await hp.locator('.play-temp-shield svg').isVisible(),compact,label);
    assert.equal(await hp.locator('.play-temp-label').isVisible(),!compact,label);
    assert.match(await hp.getAttribute('aria-label'),/временные хиты: 15/);
    first??=pos.rect;
    assert.ok(pos.rect.every((v,i)=>Math.abs(v-first[i])<=1),'HP shifted on '+label);
   }
   assert.equal((await read()).state.tempHp,15);
   return;
  }
  if(mode==='shared'){
   await p.locator('[data-play-spell-scope=all]').tap();
   for(let i=0;i<3;i++)await write(spend);
   const missile=cast('magic-missile'),heal=cast('cure-wounds');
   const layout=()=>p.locator('[data-play-cast]').evaluateAll(buttons=>{
    const top=buttons[0].closest('.play-spell-action').getBoundingClientRect().y;
    return buttons.map(button=>{
     const row=button.closest('.play-spell-action').getBoundingClientRect();
     const b=button.getBoundingClientRect();
     if(b.left<row.left-1||b.right>row.right+1||button.scrollWidth>button.clientWidth+1)
      throw Error('Overflow: '+button.dataset.playCast);
     return [button.dataset.playCast,row.y-top,row.height,b.x,b.y-row.y,b.width,b.height];
    });
   });
   await p.evaluate(()=>document.fonts.ready);await frame(p);
   const start=await read(),initial=await layout();
   assert.equal(start.state.slots[1],1);
   for(const button of [missile,heal])assert.match(await button.getAttribute('aria-label'),/^Сотворить:/);
   // A relative row comparison alone misses jumps of the whole viewport.
   await missile.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));await frame(p);
   const target=()=>missile.evaluate(el=>{
    const b=el.getBoundingClientRect(),x=b.x+b.width/2,y=b.y+b.height/2;
    return {x,y,hit:el.contains(document.elementFromPoint(x,y))};
   });
   const point=await target();
   assert.ok(point.hit,'missile covered before touch');
   const gate=Promise.withResolvers();
   await p.route(change,async route=>{
    const response=await route.fetch();
    try{await gate.promise;await route.fulfill({response})}finally{await response.dispose()}
   },{times:1});
   try{
    await p.touchscreen.tap(point.x,point.y);
    await p.locator('#toast.show[data-resource-notice=pending]').waitFor();await frame(p);
    assert.deepEqual(await target(),point,'pending touch target');
    assert.deepEqual(await layout(),initial,'pending neighbours');
   }finally{gate.resolve()}
   await ready();
   assert.deepEqual(await target(),point,'saved touch target');
   assert.ok(await missile.evaluate(el=>document.activeElement===el),'saved touch focus');
   const spent=await read();
   assert.equal(spent.revision,start.revision+1);
   assert.deepEqual(spent.state.slots,{...start.state.slots,1:0});
   assert.deepEqual(await layout(),initial,'shared slot exhausted');
   for(const button of [missile,heal])assert.match(await button.getAttribute('aria-label'),/^Записать вручную:/);
   await heal.press('Enter');
   const form=p.locator('#play-manual-cast-form');
   await form.waitFor();
   await p.keyboard.press('Escape');await frame(p);
   assert.ok(await heal.evaluate(el=>document.activeElement===el),'manual focus return');
   assert.equal((await read()).revision,spent.revision);
   await write(p.locator('#undo'));
   assert.deepEqual(await layout(),initial,'shared slot restored');
   await p.reload();await ready();
   const restored=await read();
   assert.equal(restored.revision,spent.revision+1);
   assert.deepEqual(restored.state.slots,start.state.slots);
   // Exercise the long price on a neighbour without changing the missile's agreement.
   if(!await missile.isVisible())await p.locator('[data-play-spell-scope=all]').tap();
   await write(missile);
   await heal.press('Enter');await form.waitFor();
   await form.locator('textarea').fill('Свиток без ячейки');
   await form.locator('input[type=checkbox]').check();
   await write(form.locator('button[type=submit]'));
   const price=heal.locator('.play-cost > span');
   assert.equal(await price.innerText(),'Согласовано с мастером');
   assert.equal(await missile.locator('.play-cost').innerText(),'0 ячеек');
   assert.deepEqual(await layout(),initial,'manual agreement');
   assert.ok(await price.evaluate(el=>{
    const range=document.createRange(),b=el.closest('button').getBoundingClientRect();
    range.selectNodeContents(el);
    const lines=[...range.getClientRects()];
    return getComputedStyle(el).visibility==='visible'&&lines.length>0&&lines.every(r=>
     r.width>0&&r.height>0&&r.top>=b.top-1&&r.bottom<=b.bottom+1&&r.left>=b.left-1&&r.right<=b.right+1);
   }),'agreement clipped');
   await write(p.locator('#undo'));
   assert.equal(await price.innerText(),'0 ячеек');
   assert.deepEqual(await layout(),initial,'manual agreement undone');
   return;
  }
  if(mode.endsWith('Slot')){
   const action=cast(picker?'detect-magic':'fly'),replace=mode!=='firstSlot';
   await p.locator('[data-play-spell-scope=all]').tap();
   const circle=picker?1:3;
   if(picker){
    for(let i=0;i<3;i++)await write(spend);
    await write(cast('resistance'));
   }else{
    await write(cast('fireball'));
    if(replace)await write(cast('detect-magic'));
   }
   const before=await read();
   assert.equal(before.state.slots[circle],1);
   assert.equal(Boolean(before.state.concentration),replace);
   const geometry=()=>action.evaluate(el=>{
    const button=el.getBoundingClientRect(),row=el.closest('.play-spell-action').getBoundingClientRect();
    return [button.x,button.y-row.y,button.width,button.height,row.height];
   });
   const baseline=await geometry();
   const ids=[];
   p.on('request',req=>{if(req.url()===change)ids.push(req.postDataJSON().mutationId)});
   if(replace){
    await action.press('Enter');
    assert.ok((await p.locator('#cast-replacement').innerText()).includes(before.state.concentration));
    await p.keyboard.press('Escape');await frame(p);
    assert.deepEqual(ids,[]);
    assert.equal((await read()).revision,before.revision);
    assert.ok(await action.evaluate(el=>document.activeElement===el));
    await action.press('Enter');
   }
   if(mode==='retrySlot'){
    await lose();
    await submit.press('Enter');
    await p.locator('#sync-status[data-state=problem]').waitFor();await frame(p);
    assert.deepEqual(await geometry(),baseline,'lost reply');
    await p.evaluate(()=>window.dispatchEvent(new Event('online')));
    await ready();
    assert.equal(ids.length,2);
    assert.ok(ids[0]&&ids[0]===ids[1]);
   }else await write(replace?submit:action);
   const after=await read();
   assert.equal(after.revision,before.revision+1);
   assert.equal(after.state.slots[circle],0);
   assert.ok(after.state.concentration&&after.state.concentration!==before.state.concentration);
   assert.match(await action.getAttribute('aria-label'),/Концентрация не изменится/);
   assert.deepEqual(await geometry(),baseline,'manual fallback');
   if(picker){
    const name='1 круг Обнаружение магии действует · На себя · Концентрация · Ритуал';
    assert.equal(await p.getByRole('button',{name,exact:true}).count(),1);
   }
   if(mode==='manualSlot'){
    const fly=action;
    // A different spell must be active: setting concentration to Fly again would otherwise go unnoticed.
    await cast('detect-magic').press('Enter');
    await write(submit);
    const active=await read();
    assert.equal(active.state.concentration,before.state.concentration);
    assert.equal(active.state.slots[3],0);
    const form=p.locator('#play-manual-cast-form');
    const reason=form.locator('textarea'),agreed=form.locator('input[type=checkbox]');
    const open=async()=>{await fly.press('Enter');await form.waitFor();await frame(p)};
    const close=async()=>{
     await p.keyboard.press('Escape');
     await form.waitFor({state:'hidden'});await frame(p);
     assert.ok(await fly.evaluate(el=>document.activeElement===el),'manual focus return');
    };
    ids.length=0;
    await open();
    await reason.fill('Отмена');
    await close();
    assert.deepEqual(ids,[]);
    assert.equal((await read()).revision,active.revision);
    await open();
    assert.equal(await reason.inputValue(),'');
    assert.equal(await agreed.isChecked(),false);
    const note='Свиток, проверка согласования';
    await reason.fill(note);
    await p.keyboard.press('Tab');
    assert.ok(await agreed.evaluate(el=>document.activeElement===el),'manual agreement focus');
    await p.keyboard.press('Space');
    assert.equal(await agreed.isChecked(),true);
    const save=form.locator('button[type=submit]');
    await p.keyboard.press('Tab');await frame(p);
    assert.ok(await save.evaluate(el=>{
     const r=el.getBoundingClientRect();
     return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
    }),'manual submit obscured');
    await lose();
    assert.ok(await save.evaluate(el=>document.activeElement===el),'manual focus before Enter');
    await p.keyboard.press('Enter');
    await p.locator('#sync-status[data-state=problem]').waitFor();
    await p.evaluate(()=>window.dispatchEvent(new Event('online')));
    await ready();
    assert.equal(ids.length,2);
    assert.ok(ids[0]&&ids[0]===ids[1]);
    assert.deepEqual(await geometry(),baseline,'agreed manual price');
    await p.reload();await ready();
    const recorded=await read();
    assert.equal(recorded.revision,active.revision+1);
    assert.deepEqual(recorded.state.slots,active.state.slots);
    assert.equal(recorded.state.concentration,active.state.concentration);
    if(!await fly.isVisible())await p.locator('[data-play-spell-scope=all]').tap();
    await open();
    assert.equal(await reason.inputValue(),note);
    assert.equal(await agreed.isChecked(),true);
    await close();
    return;
   }
   await write(p.locator('#undo'));
   await p.reload();await ready();
   const restored=await read();
   assert.equal(restored.revision,after.revision+1);
   assert.deepEqual(restored.state.slots,before.state.slots);
   assert.equal(restored.state.concentration,before.state.concentration);
   return;
  }
  if(mode==='fold'||mode==='foldRetry'||mode==='foldSummon'){
   const summon=mode==='foldSummon';
   if(summon){
    await p.locator('#play-summons').tap();
    const form=p.locator('#play-summon-form');
    await form.locator('[name=name]').fill('Страж');
    await form.locator('[name=hp]').fill('8');
    await form.locator('[name=maximum]').fill('12');
    await form.locator('button[type=submit]').tap();
    await form.waitFor({state:'hidden'});
    await p.locator('#play-actor-next').tap();
   }
   await p.locator('#play-battle-toggle').tap();
   await write(cast('detect-magic'));
   await p.locator('#workspace-health').tap();
   const field=p.locator('#hp-value');
   await field.fill('3');
   const lost=mode==='foldRetry'||summon;
   if(lost){
    await lose();
    await field.press('Enter');
    await p.locator('#sync-status[data-state=problem]').waitFor();
   }else await write(field);
   const before=await read();
   assert.equal(before.state.concentrationChecks.length,1);
   if(summon){
    await p.locator('#play-actor-prev').press('Enter');
    assert.ok(await p.locator('.play-screen').getAttribute('data-play-summon-id'));
    await p.locator('#workspace-concentration-check .concentration-fold').waitFor();
   }
   const fold=p.locator('.concentration-fold');
   const copy=p.locator('.concentration-copy');
   const hit=el=>{
    const b=el.getBoundingClientRect();
    return b.width>=44&&b.height>=44&&el.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2));
   };
   const reachable=async selector=>{
    const button=p.locator(selector);
    assert.ok(await button.evaluate(hit),selector+' at '+width+'×'+height);
   };
   await reachable('.concentration-fold');
   assert.ok(await copy.evaluate(el=>el.scrollWidth<=el.clientWidth+1&&el.scrollHeight<=el.clientHeight+1));
   await fold.tap();await frame(p);
   assert.equal(await fold.getAttribute('aria-expanded'),'false');
   assert.equal(await copy.isVisible(),false);
   for(const selector of ['#session-menu-trigger','#play-next-round','#play-battle-end','#workspace-health','#undo','.concentration-fold']){
    await reachable(selector);
   }
   assert.ok(await p.locator('#toast .slot-notice-balance').evaluate(el=>{
    const host=el.parentElement;
    return el.clientWidth>0&&host.scrollHeight<=host.clientHeight+1&&host.scrollWidth<=host.clientWidth+1;
   }),'HP receipt needs scrolling');
   if(width<=600){
    const number=await p.locator('.play-session [data-session-index]').boundingBox();
    assert.ok(number&&number.x+number.width<=(await fold.boundingBox()).x,'session number covered');
   }
   await p.locator('#play-next-round').tap();
   assert.equal(await p.locator('#play-round-label').textContent(),'2');
   await fold.focus();
   if(lost){
    await p.evaluate(()=>window.dispatchEvent(new Event('online')));
    await ready();
    assert.equal(await fold.getAttribute('aria-expanded'),'false');
    assert.ok(await fold.evaluate(el=>document.activeElement===el));
    assert.equal(await copy.isVisible(),false);
   }
   await p.keyboard.press('Space');
   assert.ok(await copy.isVisible());
   await p.keyboard.press('Enter');
   assert.equal(await copy.isVisible(),false);
   await p.setViewportSize({width:height,height:width});
   await p.waitForFunction(()=>document.activeElement?.matches('.concentration-copy'));
   await frame(p);
   await reachable('#undo');
   for(const answer of ['pass','fail'])await reachable('[data-concentration-answer='+answer+']');
   assert.ok(await p.locator('#toast').evaluate(el=>{
    const r=el.getBoundingClientRect();
    return r.top>=0&&r.bottom<=document.querySelector('.concentration-question').getBoundingClientRect().top;
   }),'receipt overlaps answers');
   assert.match(await p.locator('#toast .slot-notice-balance').innerText(),/Хиты 18 → 15/);
   await p.setViewportSize({width,height});await frame(p);
   assert.equal(await fold.getAttribute('aria-expanded'),'true');
   assert.ok(await copy.evaluate(el=>document.activeElement===el));
   const current=await read();
   assert.equal(current.revision,before.revision);
   assert.equal(current.state.hp,15);
   if(summon)assert.equal(await p.locator('.play-hp-current').innerText(),'8');
   assert.deepEqual(current.state.concentrationChecks,before.state.concentrationChecks);
   await write(p.locator('[data-concentration-answer=pass]'));
   assert.deepEqual((await read()).state.concentrationChecks,[]);
   return;
  }
  if(mode==='secondHit'||mode==='temporaryHit'){
   await p.locator('#play-battle-toggle').tap();
   await write(cast('detect-magic'));
   const hp=p.locator('#workspace-health');
   const shield=mode==='temporaryHit'?await hp.locator('.play-temp-shield svg').elementHandle():null;
   const checkShield=async expected=>{
    if(!shield)return;
    if(!expected){
     assert.equal(await shield.evaluate(el=>el.isConnected),false);
     assert.doesNotMatch(await hp.getAttribute('aria-label'),/временные хиты/);
     return;
    }
    assert.ok(await shield.evaluate(el=>el.isConnected&&el.getBoundingClientRect().width>0),'lost shield at '+width);
    assert.equal(await hp.locator('.play-temp-label').isVisible(),false);
    assert.ok((await hp.getAttribute('aria-label')).includes('временные хиты: '+expected));
    assert.equal(await hp.locator('small:last-child').innerText(),'+'+expected);
   };
   await checkShield(buffer);
   const position=()=>hp.evaluate(el=>{
    const r=el.querySelector('strong').getBoundingClientRect();
    return [r.x,r.y,r.width].map(Math.round);
   });
   let start;
   for(const amount of ['3','4']){
    await p.evaluate(()=>window.scrollTo(0,0));await frame(p);
    assert.ok(await hp.evaluate(el=>{
     const r=el.getBoundingClientRect();
     return el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
    }),'HP covered before '+amount+' damage at '+width);
    if(shield)start??=await position();
    await hp.tap();
    const field=p.locator('#hp-value');
    await field.fill(amount);
    await write(field);
    await frame(p);
    const question=p.locator('.concentration-question');
    await question.waitFor();
    await checkShield(buffer===3?0:amount==='3'?12:8);
    if(shield)assert.deepEqual(await position(),start,'HP moved at '+width);
    if(shield)assert.ok(await hp.evaluate(el=>{
     const r=el.getBoundingClientRect(), x=r.left+r.width/2;
     return r.width>=44&&r.height>=44&&[r.top+2,r.top+r.height/2,r.bottom-2]
      .every(y=>el.contains(document.elementFromPoint(x,y)));
    }),'temporary HP clipped at '+width);
    assert.ok(await question.evaluate(el=>{
     const r=el.getBoundingClientRect(), undo=document.querySelector('#toast.show #undo');
     const answers=[...el.querySelectorAll('[data-concentration-answer]')];
     // The 44px Undo button can also fit beside the check, below the crest.
     const u=undo?.getBoundingClientRect();
     return u&&(r.bottom<=u.top||u.right<=r.left||r.right<=u.left)&&
      answers.map(b=>b.dataset.concentrationAnswer).join(',')==='pass,fail'&&
      [...answers,undo].every(b=>{
       const box=b.getBoundingClientRect();
       // A translated 44px button can measure 43.99997 in Chromium.
       return box.width>=44-0.001&&box.height>=44-0.001&&b.contains(document.elementFromPoint(box.x+box.width/2,box.y+box.height/2));
      });
    }),'concentration choices blocked at '+width);
   }
   assert.ok(await p.locator('.concentration-copy').evaluate(el=>el.scrollWidth<=el.clientWidth+1),'check overflows at '+width);
   const {state}=await read();
   assert.deepEqual(state.concentrationChecks.map(check=>check.damage),[3,4]);
   if(shield){
    assert.equal(state.hp,buffer===3?98:102);
    assert.equal(state.tempHp,buffer===3?0:8);
    await write(p.locator('#toast #undo'));
    await checkShield(buffer-3);
    const restored=await read();
    assert.equal(restored.state.tempHp,buffer-3);
    assert.equal(restored.state.hp,102);
    assert.deepEqual(restored.state.concentrationChecks.map(check=>check.damage),[3]);
   }
   return;
  }
  if(mode==='pendingChecks'){
   await p.locator('#play-battle-toggle').tap();
   await write(cast('detect-magic'));
   for(const amount of ['3','4']){
    await p.locator('#workspace-health').tap();
    const hp=p.locator('#hp-value');
    await hp.fill(amount);
    await write(hp);
   }
   const before=await read();
   assert.equal(before.state.concentrationChecks.length,2);
   assert.equal(before.state.slots[2],3);
   await cast('invisibility').tap();
   await submit.waitFor();
   assert.match(await p.locator('#cast-slot-price').innerText(),/3 → 2/);
   assert.match(await p.locator('#cast-checks').innerText(),/концентрации: 2/);
   assert.equal(await submit.getAttribute('aria-describedby'),'cast-replacement cast-checks cast-slot-price');
   await p.keyboard.press('Escape');
   assert.equal((await read()).revision,before.revision);
   await cast('invisibility').tap();
   await write(submit);
   const after=await read();
   assert.equal(after.state.concentration,'Невидимость');
   assert.equal(after.state.slots[2],2);
   assert.deepEqual(after.state.concentrationChecks,[]);
   await write(p.locator('#toast.show #undo'));
   const restored=await read();
   assert.deepEqual(restored.state.concentrationChecks,before.state.concentrationChecks);
   assert.deepEqual(restored.state.slots,before.state.slots);
   assert.equal(restored.state.concentration,before.state.concentration);
   assert.equal(restored.state.hp,before.state.hp);
   return;
  }
  if(mode==='adjacent'){
   await write(cast('resistance'));
   const current=await read();
   const row=p.locator('[data-play-read="spell"][data-id="srd51:2014:spell:acid-splash"]');
   const point=await row.evaluate(el=>{
    const art=el.firstElementChild.getBoundingClientRect();
    const menu=document.querySelector('#session-menu-trigger').getBoundingClientRect();
    const x=art.left+art.width/2,y=art.top+art.height/2;
    return {x,y,clear:art.left>=menu.right,hit:el.contains(document.elementFromPoint(x,y))};
   });
   assert.ok(point.clear&&point.hit,'adjacent art covered at '+width+'×'+height);
   if(process.env.SKAZ_QA_SCREENSHOTS&&theme==='polar'){
    await p.screenshot({path:resolve(process.env.SKAZ_QA_SCREENSHOTS,'adjacent-'+width+'.png')});
   }
   await p.touchscreen.tap(point.x,point.y);
   await p.locator('#dialog[open]').waitFor();
   assert.match(await p.locator('#dialog').innerText(),/Брызги кислоты/);
   await p.keyboard.press('Escape');await frame(p);
   assert.ok(await row.evaluate(el=>el===document.activeElement));
   assert.equal((await read()).revision,current.revision);
   return;
  }
  if(mode==='cantrip'||mode==='manual'){
   const manual=mode==='manual';
   let control=cast('resistance');
   if(manual){
    const third=p.locator('#quick-resource-list button[data-resource=slot3][data-delta="-1"]').last();
    await write(third);await write(third);
    await cast('fireball').press('Enter');
    control=p.locator('#play-manual-cast-form button[type=submit]');
   }
   const initial=await read();
   if(manual)assert.equal(initial.state.slots[3],0);
   const receipt=p.locator('#toast.show');
   const cancel=receipt.locator('#undo');
   const gate=Promise.withResolvers();
   await p.route(change,async route=>{
    const response=await route.fetch();
    await gate.promise;
    await route.fulfill({response});
    await response.dispose();
   },{times:1});
   const checkReceipt=async state=>{
    await p.locator('#toast.show[data-resource-notice="'+state+'"]').waitFor();
    await frame(p);
    assert.equal(await receipt.locator('.slot-notice-balance').textContent(),manual?'Без расхода':'Концентрация');
    if(!manual&&option&&(width===844||width===820)){
     await receipt.locator('.slot-notice-balance').waitFor({state:'visible'});
     assert.equal(await receipt.locator('.slot-notice-balance [data-ui-icon]').getAttribute('data-ui-icon'),state);
    }
    assert.ok(await receipt.evaluate(n=>{
     const text=n.firstElementChild;
     return n.classList.contains('workspace-notice-action-only')||
      text.scrollWidth<=text.clientWidth+1&&text.scrollHeight<=text.clientHeight+1;
    }),'clipped '+mode+' receipt');
    return cancel.boundingBox();
   };
   let anchor;
   try{
    await control.press('Enter');
    anchor=await checkReceipt('pending');
    assert.ok(anchor);
   }finally{gate.resolve()}
   assert.deepEqual(await checkReceipt('saved'),anchor,mode+' confirmation moved Undo');
   const saved=await read();
   assert.equal(saved.revision,initial.revision+1);
   assert.deepEqual(saved.state.slots,initial.state.slots);
   assert.equal(saved.state.concentration,manual?initial.state.concentration:'Сопротивление');
   await write(cancel);
   const restored=await read();
   assert.equal(restored.revision,initial.revision+2);
   assert.deepEqual(restored.state.slots,initial.state.slots);
   assert.equal(restored.state.concentration,initial.state.concentration);
   return;
  }
  await write(spend);await write(spend);await write(cast('detect-magic'));
  const before=await read();
  assert.equal(before.state.slots[2],1);
  assert.equal(before.state.concentration,'Обнаружение магии');
  const target=cast('invisibility');
  await target.press('Enter');
  await submit.waitFor();
  assert.ok((await p.locator('#dialog .cast-warning').innerText()).includes(before.state.concentration));
  assert.equal(await submit.getAttribute('aria-describedby'),'cast-replacement cast-slot-price');
  assert.equal(await p.locator('#cast-checks').count(),0);
  assert.match(await p.locator('#cast-slot-price').innerText(),/1 → 0/);
  await submit.focus();
  await submit.scrollIntoViewIfNeeded();
  await frame(p);
  assert.ok(await p.locator('#play-cast-form').evaluate(f=>{
   const dialog=f.closest('dialog')||document.getElementById('dialog');
   const bounds=dialog.getBoundingClientRect();
   return ['#cast-replacement','#cast-slot-price','button[type=submit]'].every(selector=>{
    const el=f.querySelector(selector);
    const r=el.getBoundingClientRect();
    return r.top>=Math.max(0,bounds.top)-1&&r.bottom<=Math.min(innerHeight,bounds.bottom)+1&&el.scrollWidth<=el.clientWidth+1;
   });
  }),'old spell and cost visible at confirmation');
  if(mode==='conflict'){
   await p.setViewportSize({width:height,height:width});
   await frame(p);
   assert.ok(await submit.evaluate(el=>document.activeElement===el));
   await p.keyboard.press('Escape');
   await p.locator('dialog[open]').waitFor({state:'hidden'});
   assert.equal((await read()).revision,before.revision);
   const other=await browser.newPage({viewport:{width,height}});
   try{
    await other.goto(origin+'/#play');
    await other.locator('#sync-status[data-state=ready]').waitFor();
    await other.locator('[data-play-cast="srd51:2014:spell:invisibility"]').press('Enter');
    const [saved]=await Promise.all([other.waitForResponse(change),other.locator('#play-cast-form button[type=submit]').click()]);
    assert.equal(saved.status(),200);
    const server=await read();
    assert.equal(server.state.concentration,'Невидимость');
    await cast('resistance').press('Enter');
    const [conflict]=await Promise.all([p.waitForResponse(change),submit.click()]);
    assert.equal(conflict.status(),409);
    await p.locator('#sync-status[data-state=problem]').waitFor();
    await p.locator('#sync-status').click();
    await p.locator('#resource-review').click();
    const row=p.locator('.queue-focus');
    await row.waitFor();
    assert.deepEqual(await row.locator('dd').evaluateAll(nodes=>nodes.map(el=>el.firstChild.textContent)),['Сопротивление','Невидимость']);
    assert.deepEqual(await row.locator('small').allTextContents(),['Ожидающих проверок · 0','Ожидающих проверок · 0']);
    assert.ok(await row.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    const accept=p.locator('#resource-review-accept');
    await accept.click();
    await ready();
    assert.equal((await read()).revision,server.revision);
    assert.ok(await p.locator('[data-play-read="spell"][data-id="srd51:2014:spell:invisibility"]').evaluate(el=>el.classList.contains('is-concentrating')));
   }finally{await other.close();}
   return;
  }
  const ids=[];
  p.on('request',r=>{if(r.url()===change)ids.push(r.postDataJSON().mutationId)});
  const notice=p.locator('#toast.show');
  const undo=notice.locator('#undo');
  const problem=()=>p.locator('#sync-status[data-state=problem]').waitFor();
  const confirm=async()=>{
   await p.evaluate(()=>window.dispatchEvent(new Event('online')));
   await ready();
  };
  const verify=async restored=>{
   const current=await read();
   assert.deepEqual(current.context,before.context);
   assert.equal(current.revision,before.revision+(restored?2:1));
   assert.equal(current.state.concentration,restored?before.state.concentration:'Невидимость');
   assert.deepEqual(current.state.slots,{...before.state.slots,2:restored?1:0});
   assert.equal(current.state.hp,before.state.hp);
  };
  if(mode==='denied'){
   await p.route(change,route=>route.fulfill({status:403,json:{error:'Forbidden'}}),{times:1});
   await submit.press('Enter');
   await problem();
   assert.match(await notice.innerText(),/Нет доступа/);
   assert.doesNotMatch(await notice.textContent(),/сохранено/i);
   assert.equal(await undo.count(),0);
   const unchanged=await read();
   assert.deepEqual(unchanged.context,before.context);
   assert.deepEqual(unchanged.state,before.state);
   assert.equal(unchanged.revision,before.revision);
   return;
  }
  await lose();
  await submit.press('Enter');
  await problem();
  await verify(false);
  assert.match(await notice.textContent(),/очеред/);
  assert.equal(ids.length,1);
  assert.ok(ids[0]);
  if(mode==='reload'){
   await p.reload();await ready();
   await verify(false);
   assert.deepEqual(ids,[ids[0],ids[0]]);
   assert.equal(await undo.count(),0);
   for(const route of ['spells','play']){
    const nav=p.locator('.sidebar nav:visible,.bottomnav:visible');
    await nav.locator('[data-page="'+route+'"]').press('Enter');
    await p.locator('body[data-page="'+route+'"]').waitFor();
    await frame(p);
    await verify(false);
   }
   assert.equal(ids.length,2);
   return;
  }
  if(mode==='queued'){
   // The retry acknowledges the cast, but the newer undo must still say pending.
   await p.route(change,async route=>{
    const reply=await route.fetch();
    assert.equal(reply.status(),200);
    const retry=route.request().postDataJSON().mutationId===ids[0];
    if(retry)await route.fulfill({response:reply});
    await reply.dispose();
    if(!retry)await route.abort('failed');
   },{times:2});
   await Promise.all([p.waitForEvent('requestfailed',r=>r.url()===change&&r.postDataJSON().mutationId!==ids[0]),undo.tap()]);
   await problem();await frame(p);
   assert.equal(ids.length,3);
   assert.equal(ids[0],ids[1]);
   assert.ok(ids[2]&&ids[2]!==ids[0]);
   await verify(true);
   assert.match(await notice.textContent(),/Сотворение отменено · в очереди/);
   assert.doesNotMatch(await notice.textContent(),/сохранено/i);
   await confirm();
   assert.deepEqual(ids,[ids[0],ids[0],ids[2],ids[2]]);
   assert.match(await notice.textContent(),/Сотворение отменено · сохранено/);
   await verify(true);
   return;
  }
  await p.setViewportSize({width:height,height:width});
  await frame(p);
  await undo.focus();
  const original=await undo.elementHandle();
  await frame(p);
  const capture=async stage=>{
   if(process.env.SKAZ_QA_SCREENSHOTS&&theme==='polar'&&!option){
    await p.screenshot({path:resolve(process.env.SKAZ_QA_SCREENSHOTS,'concentration-'+width+'-'+stage+'.png')});
   }
  };
  const checkNotice=async icon=>{
   assert.equal(await notice.locator('.slot-notice-balance [data-ui-icon]').getAttribute('data-ui-icon'),icon);
   assert.match(await notice.locator('.slot-notice-balance').textContent(),/2 круг · 1 → 0/);
   const fit=await notice.evaluate(n=>{
    const text=n.firstElementChild;
    return n.classList.contains('workspace-notice-action-only')?'action':
     text.scrollWidth<=text.clientWidth+1&&text.scrollHeight<=text.clientHeight+1?'fits':'cut';
   });
   assert.notEqual(fit,'cut','clipped confirmation at '+height);
   if(height===1180&&!option)assert.equal(fit,'fits');
  };
  await checkNotice('pending');
  await capture('pending');
  const position=await undo.boundingBox();
  await confirm();
  await frame(p);
  const result=await undo.boundingBox();
  await checkNotice('saved');
  await capture('saved');
  assert.deepEqual(result,position,'confirmation must not move Undo');
  assert.deepEqual(ids,[ids[0],ids[0]]);
  await verify(false);
  assert.match(await notice.textContent(),/сохранено/i);
  assert.doesNotMatch(await notice.textContent(),/очеред/);
  assert.ok(await original.evaluate(el=>{
   const b=el.getBoundingClientRect();
   return el===document.activeElement&&el.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2));
  }),'same focused undo after acknowledgement');
  await lose();
  await p.keyboard.press('Enter');
  await problem();
  await verify(true);
  assert.match(await notice.textContent(),/очеред/);
  assert.notEqual(ids[0],ids[2]);
  await confirm();
  assert.equal(ids.length,4);
  assert.equal(ids[2],ids[3]);
  assert.match(await notice.textContent(),/Сотворение отменено · сохранено/i);
  await p.reload();await ready();
  await verify(true);
  assert.equal(ids.length,4);
 }finally{await p?.close();if(fixture.server.listening)await fixture.stop()}
}
const browser=await chromium.launch({...(process.env.SKAZ_QA_ENGINE?{executablePath:process.env.SKAZ_QA_ENGINE}:{channel:'msedge'}),args:option?['--blink-settings=minimumFontSize=24']:[]});
async function suite(){
 if(['1','fallback'].includes(process.env.SKAZ_QA_FOCUS_SUMMARY)){
  for(const [w,h,theme] of [[320,212,'polar'],[568,212,'coal'],[640,250,'atlas']]){
   await check(browser,w,h,theme,'shortTouch');
   console.log(w,h,theme,'concentration note touch and Undo OK');
  }
  for(const [w,h,theme] of [
   [1512,982,'polar'],[1180,820,'atlas'],[1133,744,'coal'],[744,1133,'atlas'],
   [820,1180,'coal'],[1024,768,'polar'],[568,320,'polar'],[440,800,'atlas'],
   [390,844,'coal'],[320,568,'polar']
  ]){
   await check(browser,w,h,theme,'summary');
   console.log(w,h,theme,'summary and Undo OK');
  }
  return;
 }
 if(process.env.SKAZ_QA_SHARED_HEALTH==='1'){
  for(const [w,h,theme] of [
   [320,300,'polar'],[360,300,'atlas'],[568,320,'coal'],[640,360,'atlas'],
   [650,360,'coal'],[651,360,'polar'],[650,361,'polar'],[744,1133,'coal'],
   [1133,744,'polar'],[1512,982,'polar']
  ]){
   await check(browser,w,h,theme,'sharedHealth');
   console.log(w,h,theme,'six pages OK');
  }
  return;
 }
 const slotMode=process.env.SKAZ_QA_LAST_SLOT;
 if(['1','manual','picker','shared'].includes(slotMode)){
  for(const [w,h,theme] of [[320,212,'polar'],[568,212,'coal'],[320,568,'polar'],[568,320,'atlas'],[390,844,'coal'],[744,1133,'atlas'],[1133,744,'coal'],[1512,982,'polar']]){
   const modes=slotMode==='1'?['firstSlot','replaceSlot','retrySlot']:[slotMode==='shared'?'shared':slotMode+'Slot'];
   for(const mode of modes)await check(browser,w,h,theme,mode);
   console.log(w,h,theme,modes.join(', ')+' OK');
  }
  return;
 }
 for(const [w,h,theme] of [[520,300,'atlas'],[568,320,'polar'],[640,360,'coal'],[740,320,'atlas'],[844,390,'polar'],[915,412,'coal']]){
  await check(browser,w,h,theme,'fold');
  console.log(w,h,theme,'fold, round, rotation and answer OK');
 }
 await check(browser,640,360,'coal','foldRetry');
 await check(browser,844,390,'polar','foldSummon');
 console.log('folded HP retry without duplicate damage or focus loss OK');
 if(process.env.SKAZ_QA_FOLD==='1')return;
 for(const [w,h,theme] of [[320,300,'atlas'],[360,300,'polar'],[380,300,'coal'],[390,300,'polar'],[400,300,'atlas'],[360,320,'polar'],[420,300,'coal'],[519,320,'atlas'],[520,300,'atlas'],[568,320,'polar'],[640,360,'coal'],[740,320,'atlas'],[667,375,'polar'],[812,375,'coal']]){
  await check(browser,w,h,theme,'secondHit');
  console.log(w,h,theme,'second hit OK');
 }
 for(const [w,h,theme] of [[320,300,'polar'],[360,300,'coal'],[390,300,'atlas'],[400,300,'polar'],[440,300,'atlas'],[441,300,'coal'],[519,320,'coal'],[520,300,'atlas'],[650,300,'polar']]){
  await check(browser,w,h,theme,'temporaryHit');
  console.log(w,h,theme,'temporary hit and Undo OK');
 }
 for(const [w,h,theme] of [[320,300,'polar'],[440,300,'atlas'],[568,320,'coal']]){
  await check(browser,w,h,theme,'temporaryHit',3);
  console.log(w,h,theme,'empty shield and Undo OK');
 }
 if(process.env.SKAZ_QA_SECOND_HIT==='1')return;
 for(const [w,h,theme] of [[390,844,'polar'],[820,1180,'atlas'],[1180,820,'coal'],[1512,982,'polar']]){
  await check(browser,w,h,theme,'pendingChecks');
  console.log(w,h,theme,'two pending checks and undo OK');
 }
 if(option)for(const [w,h] of [[568,320],[740,320],[844,390]]){
  for(const theme of ['polar','coal','atlas'])await check(browser,w,h,theme,'adjacent');
  console.log(w,h,'adjacent spell touch OK');
 }
 for(const [w,h,theme] of [[320,568,'polar'],[844,390,'coal'],[820,1180,'atlas'],[1512,982,'polar']]){
  for(const mode of ['cantrip','manual','conflict'])await check(browser,w,h,theme,mode);
  console.log(w,h,theme,'cantrip, manual and conflict OK');
 }
 for(const [w,h] of [[390,844],[820,1180],[1180,820],[320,568],[568,320]]){
  for(const theme of ['polar','coal','atlas']){
   for(const mode of ['retry','reload','queued','denied'])await check(browser,w,h,theme,mode);
   console.log(w,h,theme,'OK');
  }
 }
}
try{await suite()}finally{await browser.close()}
