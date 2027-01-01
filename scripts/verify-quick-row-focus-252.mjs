import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';

const [pkg,...flags]=process.argv.slice(2);
const items=flags.includes('--items');
const edges=flags.includes('--edges'),words=flags.includes('--words');
const large=flags.includes('--large-type'),scrollbars=flags.includes('--system-scrollbars');
if(!pkg||flags.length!==Number(large)+Number(scrollbars)+Number(edges||words||items))throw Error('Usage: node scripts/verify-quick-row-focus-252.mjs PLAYWRIGHT_PACKAGE [--large-type] [--system-scrollbars] [--edges|--words|--items]');
const {chromium}=createRequire(resolve(pkg))('playwright');
const origin='http://127.0.0.1:4337';
const frame=page=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
// Keep enough rows below the wand to reach the pinned menu on a tall tablet.
const extraItems=[
 'staff-of-fire','dust-of-dryness','helm-of-teleportation','crystal-ball-of-telepathy','scarab-of-protection',
 'gray-bag-of-tricks','rust-bag-of-tricks','tan-bag-of-tricks','pipes-of-haunting','spell-scroll','nine-lives-stealer',
 'trident-of-fish-command','wand-of-binding','wand-of-fear','wand-of-wonder',
 'staff-of-charming','staff-of-frost','staff-of-healing','staff-of-power','staff-of-striking',
 'staff-of-swarming-insects','staff-of-the-magi','staff-of-the-woodlands','staff-of-withering'
].map(id=>'srd51:2014:item:'+id);
const fixture=createQuickAccessFixture({chargedItem:true,extraItems:items?extraItems:[],extraSpells:[...(words?['protection-from-evil-and-good','hypnotic-pattern']:[]),'light','fly','resistance','fire-bolt','ray-of-frost','mage-hand']});
const browser=await chromium.launch({
 channel:'msedge',
 ignoreDefaultArgs:scrollbars?['--hide-scrollbars']:[],
 args:large?['--blink-settings=minimumFontSize=24']:[]
});

const read=async()=> (await fetch(origin+'/api/workspace')).json();
const change=origin+'/api/resources/change';
async function retryOnTurn(page,control,width,height,rotate){
 const before=await read(),ids=[];
 const gate=Promise.withResolvers();
 page.on('request',req=>{if(req.url()===change)ids.push(req.postDataJSON().mutationId)});
 await page.route(change,async route=>{
  const response=await route.fetch();
  assert.equal(response.status(),200);
  await response.dispose();
  await gate.promise;
  await route.abort('failed');
 },{times:1});
 const undo=page.locator('#toast.show #undo');
 const position=async()=>{
  await frame(page);
  await visible(control);
  return control.evaluate(b=>{
   const r=b.getBoundingClientRect(),t=document.querySelector('#toast').getBoundingClientRect();
   const x=r.left+r.width/2,y=r.top+r.height/2;
   if(t.left<x&&x<t.right&&t.top<y&&y<t.bottom)throw Error('notice covered action');
   return [scrollX,scrollY,r.x,r.y,r.width,r.height];
  });
 };
 let anchor;
 try{
  await page.locator('#quick-resource-list button[data-resource=slot2][data-delta="-1"]').last().press('Enter');
  await undo.waitFor();
  await centre(control);
  await rotate(width,height);
  anchor=await position();
 }finally{gate.resolve()}
 await page.locator('#sync-status[data-state=problem]').waitFor();
 assert.deepEqual(await position(),anchor,'lost response moved the row');
 await page.evaluate(()=>window.dispatchEvent(new Event('online')));
 await page.locator('#sync-status[data-state=ready]').waitFor();
 assert.deepEqual(await position(),anchor,'retry moved the row');
 const saved=await read();
 assert.ok(ids[0]);
 assert.deepEqual(ids,[ids[0],ids[0]]);
 assert.equal(saved.revision,before.revision+1);
 assert.deepEqual(saved.state.slots,{...before.state.slots,2:before.state.slots[2]-1});
 const box=await undo.boundingBox();
 assert.ok(box);
 const [reply]=await Promise.all([
  page.waitForResponse(change),
  page.touchscreen.tap(box.x+box.width/2,box.y+box.height/2)
 ]);
 assert.equal(reply.status(),200);
 await page.locator('#sync-status[data-state=ready]').waitFor();
 const end=await read();
 assert.equal(ids.length,3);
 assert.notEqual(ids[2],ids[0]);
 assert.equal(end.revision,before.revision+2);
 assert.deepEqual(end.state.slots,before.state.slots);
 assert.deepEqual(end.context,before.context);
}
function centre(control){
 return control.evaluate(b=>{
  // A wrapped price may sit below the title. Start with the entire row in view.
  b.closest('.play-spell-action, .play-item').scrollIntoView({block:'center',behavior:'instant'});
  b.focus({preventScroll:true});
 });
}
async function visible(control){
 const geometry=await control.evaluate(b=>{
  const r=b.getBoundingClientRect();
  const nav=document.querySelector('.bottomnav').getBoundingClientRect();
  const bottom=nav.height?nav.top:innerHeight;
  const title=b.querySelector('strong')?.getBoundingClientRect();
  const group=b.closest('.play-spell-action, .play-item').getBoundingClientRect();
  const anchor=r.height+8>bottom&&title?title:r;
  const fullRow=group.height+8>bottom||group.top>=0&&group.bottom<=bottom+1;
  const hit=document.elementFromPoint(anchor.x+anchor.width/2,anchor.y+anchor.height/2);
  return {focus:b===document.activeElement,hit:b.contains(hit),fullRow,top:anchor.top,end:anchor.bottom,bottom};
 });
 assert.ok(geometry.focus&&geometry.hit&&geometry.fullRow&&geometry.top>=0&&geometry.end<=geometry.bottom+1,JSON.stringify(geometry));
}
async function openDrawing(page,control,title,context){
 await control.evaluate(el=>{
  const icon=el.firstElementChild.getBoundingClientRect();
  const menu=document.getElementById('session-menu-trigger').getBoundingClientRect();
  window.scrollBy({top:icon.y+icon.height/2-menu.y-menu.height/2,behavior:'instant'});
 });
 await frame(page);
 const point=await control.evaluate(el=>{
  const art=el.firstElementChild.getBoundingClientRect();
  const menu=document.getElementById('session-menu-trigger').getBoundingClientRect();
  const x=art.left+art.width/2,y=art.top+art.height/2;
  return {x,y,level:y>=menu.top&&y<=menu.bottom,gap:art.left-menu.right,hit:el.contains(document.elementFromPoint(x,y))};
 });
 assert.ok(point.level&&point.gap>=0&&point.hit,JSON.stringify({...context,point}));
 await page.touchscreen.tap(point.x,point.y);
 await page.locator('#dialog[open]').waitFor();
 assert.match(await page.locator('#dialog').innerText(),title);
}
async function checkItems(theme){
 const page=await browser.newPage({hasTouch:true});
 page.setDefaultTimeout(5000);
 try{
  await page.addInitScript(t=>localStorage.setItem('skaz-theme',t),theme);
  await page.goto(origin+'/#play');
  await page.locator('#sync-status[data-state=ready]').waitFor();
  await page.locator('[data-play-read="item"][data-id$=":staff-of-power"]').waitFor();
  await page.evaluate(()=>document.fonts.ready);
  for(const [width,height] of [[320,568],[360,740],[390,844],[540,960],[744,1133],[820,1180],[568,320]]){
   for(const [id,title] of [['potion-of-healing',/Зелье лечения/],['wand-of-secrets',/Палочка секретов/]]){
    const row=page.locator('[data-play-read="item"][data-id$=":'+id+'"]');
    for(const turn of [false,true]){
     await page.setViewportSize({width,height});
     await frame(page);
     assert.equal(await row.locator(":scope > [data-skaz-art]").getAttribute("data-skaz-art"),"srd51:2014:item:"+id);
     await openDrawing(page,row,title,{theme,width,id,turn});
     if(turn){
      await page.setViewportSize({width:height,height:width});
      await frame(page);
      const close=page.locator('#dialog .dialog-close');
      const box=await close.boundingBox();
      assert.ok(box&&box.y>=0&&box.y+box.height<=width,JSON.stringify({theme,width,id,box}));
      await page.touchscreen.tap(box.x+box.width/2,box.y+box.height/2);
     }else await page.keyboard.press('Escape');
     await page.locator('#dialog[open]').waitFor({state:'hidden'});
     await frame(page);
     await visible(row);
    }
   }
   console.log(theme,width,'items OK');
  }
 }finally{await page.close()}
}
async function checkSpellWords(theme){
 const page=await browser.newPage({hasTouch:true});
 page.setDefaultTimeout(5000);
 try{
  await page.addInitScript(t=>localStorage.setItem('skaz-theme',t),theme);
  await page.goto(origin+'/#play');
  await page.locator('#sync-status[data-state=ready]').waitFor();
  await page.locator('[data-play-spell-scope=all]').tap();
  const row=page.locator('.play-spell-action').filter({has:page.locator('[data-id$=":protection-from-evil-and-good"]')});
  await row.waitFor();
  await page.evaluate(()=>document.fonts.ready);
  for(const [width,height] of [[320,568],[360,740],[390,844],[430,844],[480,844],[540,960],[568,320],[744,1133],[820,1180],[1180,820],[1512,982]]){
   await page.setViewportSize({width,height});
   await frame(page);
   if(width<1000){
    // Put the first drawing at the height of the pinned menu by scrolling
    // the real list. A locator click could move it away from the obstruction.
    const acid=page.locator('[data-play-read="spell"][data-id$=":acid-splash"]');
    await openDrawing(page,acid,/Брызги кислоты/,{theme,width});
    await page.keyboard.press('Escape');
    await frame(page);
    assert.ok(await acid.evaluate(el=>document.activeElement===el));
   }
   const longEffect=page.locator('.play-spell-row[data-id$=":hypnotic-pattern"] .play-focus-summary');
   assert.match(await longEffect.innerText(),/недееспособность/);
   assert.ok(await longEffect.evaluate(el=>el.clientWidth>1&&el.scrollWidth<=el.clientWidth+1),
    'Hypnotic Pattern summary clipped at '+width);
   const measure=()=>row.evaluate(el=>{
    const rect=node=>node.getBoundingClientRect();
    const text=el.querySelector('.play-spell-copy strong + small');
    const words=[];
    if(rect(text).width>1){
     // The other concentration label reserves height but isn't painted.
     const visible=text.querySelector('.play-focus-summary > [aria-hidden=false]');
     if(!visible||getComputedStyle(visible).visibility!=='visible')throw Error('Missing visible concentration label');
     const bounds=rect(visible);
     const walker=document.createTreeWalker(visible,NodeFilter.SHOW_TEXT);
     for(let node;node=walker.nextNode();){
      for(const match of node.data.matchAll(/Касание|Концентрация/gu)){
       const range=document.createRange();
       range.setStart(node,match.index);
       range.setEnd(node,match.index+match[0].length);
       const parts=Array.from(range.getClientRects());
       const fits=parts.every(r=>r.left>=bounds.left-1&&r.right<=bounds.right+1);
       words.push(fits?parts.length:0);
      }
     }
    }
    const cast=rect(el.querySelector('[data-play-cast]')),card=rect(el);
    return {right:cast.left>=rect(el.querySelector('.play-spell-row')).right,words,overflow:el.scrollWidth-el.clientWidth,height:card.height,x:cast.x-card.x,y:cast.y-card.y};
   });
   const before=await measure();
   assert.ok(before.overflow<=1,JSON.stringify({width,before}));
   assert.deepEqual(before.words,[1,1],JSON.stringify({width,before}));
   if(width===1512)assert.ok(before.right&&before.y<before.height/2);
   const picker=row.locator('select');
   const level=await picker.inputValue()==='1'?'2':'1';
   if(await picker.isVisible())await picker.selectOption(level);
   else await row.locator('[data-play-cast-level][data-level="'+level+'"]').tap();
   await frame(page);
   assert.equal(await picker.inputValue(),level);
   assert.deepEqual(await measure(),before,'circle moved the action at '+width);
  }
  // After reading a spell taller than the viewport, Tab must expose both
  // the slot price and the concentration note above the fixed navigation.
  const spell=page.locator('.play-spell-row[data-id$=":hypnotic-pattern"]');
  const cast=page.locator('[data-play-cast$=":hypnotic-pattern"]');
  for(const [width,height] of [[320,212],[390,250],[520,250],[568,212],[640,250],[740,250]]){
   await page.setViewportSize({width,height});
   await frame(page);
   await spell.focus();
   await page.keyboard.press('Enter');
   await page.locator('#dialog[open]').waitFor();
   await page.keyboard.press('Escape');
   await frame(page);
   assert.ok(await spell.evaluate(el=>el===document.activeElement));
   await page.keyboard.press('Tab');
   await frame(page);
   const visible=await cast.evaluate(el=>{
    const rect=el.getBoundingClientRect();
    const dock=document.querySelector('.bottomnav').getBoundingClientRect();
    return el===document.activeElement&&rect.top>=0&&rect.bottom<=dock.top&&
     rect.left>=0&&rect.right<=document.documentElement.clientWidth&&
     ['.play-cost','.play-command-label','.play-cast-note'].every(selector=>{
      const part=el.querySelector(selector);
      const b=part.getBoundingClientRect();
      return b.height>0&&part.scrollWidth<=part.clientWidth+1&&
       el.contains(document.elementFromPoint(b.left+b.width/2,b.top+b.height/2));
     });
   });
   if(width>=640)assert.ok(await spell.locator('strong').first().evaluate(title=>{
    const rect=title.getBoundingClientRect();
    return rect.top>=0&&rect.bottom<=document.querySelector('.bottomnav').getBoundingClientRect().top;
   }),'Spell name beside price at '+width);
   assert.ok(visible,'Price and concentration note must fit at '+width+'×'+height);
   await page.keyboard.press('Shift+Tab');
   await frame(page);
   assert.ok(await spell.evaluate(el=>{
    const title=el.querySelector('strong').getBoundingClientRect();
    return el===document.activeElement&&el.contains(document.elementFromPoint(
     title.left+title.width/2,title.top+title.height/2));
   }),'Back to the spell title at '+width+'×'+height);
  }
 }finally{await page.close()}
}

async function checkActionEdges(theme,summon=false){
 const page=await browser.newPage({hasTouch:true});
 page.setDefaultTimeout(4000);
 try{
  await page.addInitScript(t=>localStorage.setItem('skaz-theme',t),theme);
  await page.goto(origin+'/#play');
  await page.locator('#sync-status[data-state=ready]').waitFor();
  await page.evaluate(()=>document.fonts.ready);
  const session=await page.context().newCDPSession(page);
  if(summon){
   await page.locator('#play-summons').tap();
   const form=page.locator('#play-summon-form');
   await form.locator('[name=name]').fill('Страж');
   await form.locator('[name=hp]').fill('10');
   await form.locator('[name=maximum]').fill('12');
   await form.locator('button[type=submit]').tap();
   await page.locator('#play-actor-next').waitFor();
  }
  const selectors=summon?['#play-actor-prev','#play-summons','#play-actor-next']:['.play-spell-scopes button[data-play-spell-scope]','[data-play-read="spell"]','[data-play-cast]','[data-play-read="item"]','[data-play-spend]'];
  for(const [width,height] of [[320,568],[390,844],[568,320],[700,320],[744,1133],[820,1180],[1000,568]]){
   await page.setViewportSize({width,height});await frame(page);
   for(const [left,right] of [[44,0],[0,44],[0,0]]){
    await session.send('Emulation.setSafeAreaInsetsOverride',{insets:{left,right,top:0,bottom:0}});
    await frame(page);
    await page.keyboard.press('Tab');
    for(const selector of selectors){
     const rows=page.locator(selector+':visible');
     const control=selector.includes('spell-scope')?rows.last():rows.first();
     await control.focus();await frame(page);
     const state=await control.evaluate(el=>{
      const b=el.getBoundingClientRect(),css=getComputedStyle(el);
      const pad=Math.max(0,parseFloat(css.outlineWidth)+parseFloat(css.outlineOffset));
      return {focused:el.matches(':focus-visible')&&parseFloat(css.outlineWidth)>0,
       hit:el.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2)),left:b.left-pad,right:innerWidth-b.right-pad,
       overflow:document.documentElement.scrollWidth-document.documentElement.clientWidth};
     });
     assert.ok(state.focused&&state.hit&&state.left>=left-1&&state.right>=right-1&&state.overflow<=1,
      JSON.stringify({theme,large,width,height,left,right,selector,state}));
    }
   }
  }
 }finally{await page.close();}
}
async function check(width,height,theme,retry){
 const page=await browser.newPage({viewport:{width:height,height:width},hasTouch:true});
 page.setDefaultTimeout(5000);
 try{
  await page.addInitScript(t=>localStorage.setItem('skaz-theme',t),theme);
  await page.goto(origin+'/#play');
  await page.locator('#sync-status[data-state=ready]').waitFor();
  assert.equal(await page.locator('body').getAttribute('data-theme'),theme);
  const checkScrollbar=async()=>{
   if(scrollbars)assert.ok(await page.evaluate(()=>innerWidth>document.documentElement.clientWidth),'expected a non-overlay scrollbar');
  };
  const rotate=async(w,h)=>{
   await page.setViewportSize({width:w,height:h});
   await frame(page);
   await frame(page);
   // A modal locks page scrolling until Escape.
   if(!await page.locator('#dialog[open]').count())await checkScrollbar();
  };
  const acid=page.locator('[data-play-read][data-id$=":acid-splash"]');
  const cure=page.locator('[data-play-read][data-id$=":cure-wounds"]');
  const cast=page.locator('[data-play-cast$=":magic-missile"]');
  const item=page.locator('[data-play-read="item"]').first();
  await checkScrollbar();
  if(retry){
   await retryOnTurn(page,{polar:cure,coal:cast,atlas:item}[theme],width,height,rotate);
   return;
  }
  const revision=(await read()).revision;
  // Escape should restore the complete name even when the centre was already visible.
  await acid.press('Enter');
  await page.locator('#dialog[open]').waitFor();
  await rotate(width,height);
  await page.keyboard.press('Escape');
  await frame(page);
  await checkScrollbar();
  await visible(acid);
  // One Tab from the final filter should enter the results, not the whole region.
  const all=page.locator('[data-play-spell-scope=all]');
  const feedback=page.locator('.play-spells [role=status]');
  assert.equal(await feedback.innerText(),'');
  for(const scope of ['reaction','all']){
   const choice=page.locator('[data-play-spell-scope='+scope+']');
   await choice.press('Enter');
   assert.ok(await choice.evaluate(b=>b===document.activeElement));
   const count=await page.locator('[data-play-read=spell]').count();
   assert.ok(count>0);
   assert.equal(await feedback.textContent(),(scope==='all'?'Все':'Реакция')+'. Показано заклинаний: '+count);
  }
  const shortcut=page.locator('#play-show-consumables');
  await shortcut.press('Tab');
  await frame(page);
  await visible(page.locator('[data-play-read=spell]').first());
  const last=page.locator('[data-play-read=spell]').last();
  await last.press('Enter');
  await page.locator('#dialog[open]').waitFor();
  await rotate(height,width);
  await page.keyboard.press('Escape');
  await frame(page);
  await visible(last);
  assert.equal(await all.getAttribute('aria-pressed'),'true');
  await shortcut.tap();
  await frame(page);
  await rotate(width,height);
  assert.equal(await page.evaluate(()=>document.activeElement.id),'play-consumables-title');
  await page.keyboard.press('Tab');
  await frame(page);
  await visible(item);
  for(const control of [item,cure,cast]){
   await rotate(height,width);
   await centre(control);
   await frame(page);
   await visible(control);
   await rotate(width,height);
   await visible(control);
  }
  // Use the last spell so that scrolling to the top also hides it on tablets.
  const away=page.locator('[data-play-cast]').last();
  await away.focus();await frame(page);
  await visible(away);
  await page.mouse.move(width/2,height/2);
  await page.mouse.wheel(0,-10000);
  await page.waitForFunction(()=>scrollY===0);
  await frame(page);
  assert.ok(await away.evaluate(el=>el===document.activeElement&&el.getBoundingClientRect().top>innerHeight));
  await rotate(height,width);
  assert.equal(await page.evaluate(()=>scrollY),0,'rotation interrupted reading');
  assert.ok(await away.evaluate(el=>el===document.activeElement));
  assert.equal((await read()).revision,revision,'reading changed the sheet');

 }finally{await page.close()}
}
try{
 await new Promise((ok,fail)=>fixture.server.once('error',fail).listen(4337,'127.0.0.1',ok));
 const before=await read();
 if(items){
  const inventory=async()=> (await (await fetch(origin+'/api/workspace?include=inventory')).json()).inventory;
  const initial=await inventory();
  assert.equal(initial.length,extraItems.length+2);
  for(const theme of ['polar','coal','atlas'])await checkItems(theme);
  assert.deepEqual(await inventory(),initial);
  assert.equal((await read()).revision,before.revision);
 }else if(words){
  for(const theme of ['polar','coal','atlas'])await checkSpellWords(theme);
  assert.equal((await read()).revision,before.revision);
  console.log('spell words OK');
 }else if(edges){
  for(const theme of ['polar','coal','atlas']){
   await checkActionEdges(theme);
   console.log(theme,'action edges OK');
  }
  assert.equal((await read()).revision,before.revision);
  await checkActionEdges(large?'coal':'polar',true);
  console.log('summon edges OK');
 }else for(const [w,h] of [[740,320],[568,250],[568,320],[320,568],[820,1180],[1180,820]]){
  for(const theme of ['polar','coal','atlas']){
   await check(w,h,theme,false);
   // A previous wheel gesture can continue after scrollY reaches zero.
   // Isolate response geometry in a new tab, without relaxing the assertion.
   await check(w,h,theme,true);
   console.log(w,h,theme,'OK');
  }
 }
 const after=await read();
 assert.deepEqual(after.state.slots,before.state.slots);
 assert.deepEqual(after.context,before.context);
}finally{
 await browser.close();
 if(fixture.server.listening)await fixture.stop();
}
