import assert from 'node:assert/strict';
import {measure} from './measure-navigation-252.mjs';
import {randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createFieldFixture} from './field-fixture.mjs';
import {createApp} from '../server/app.mjs';

const [pkg,mode,...extra]=process.argv.slice(2);
const labelMode=['--labels','--labels-large'].includes(mode);
const shortcutMode=['--shortcut','--shortcut-large'].includes(mode);
const historyMode=['--history','--history-large'].includes(mode);
const keyboardLoss=['--keyboard-loss','--keyboard-loss-large'].includes(mode);
const switchLoss=keyboardLoss||['--switch-loss','--switch-loss-large'].includes(mode);
const dockLoss=['--nav-cutout','--nav-cutout-large'].includes(mode);
const navOnly=dockLoss||['--nav','--nav-large','--nav-loss','--nav-loss-large'].includes(mode);
const lose=dockLoss||switchLoss||mode==='--nav-loss'||mode==='--nav-loss-large';
if(!pkg||extra.length||mode&&!labelMode&&!shortcutMode&&!switchLoss&&!navOnly&&!historyMode&&mode!=='--large-type')throw Error('Usage: node scripts/verify-slot-undo-252.mjs PLAYWRIGHT_PACKAGE [--labels|--labels-large|--history|--history-large|--large-type|--nav|--nav-large|--nav-loss|--nav-loss-large|--nav-cutout|--nav-cutout-large|--switch-loss|--switch-loss-large|--keyboard-loss|--keyboard-loss-large|--shortcut|--shortcut-large]');
const {chromium}=createRequire(resolve(pkg))('playwright');
const origin='http://127.0.0.1:4337';
const change=origin+'/api/resources/change';
const store=createFieldFixture();
const server=createApp(store);
const browser=await chromium.launch({ignoreDefaultArgs:dockLoss||labelMode||keyboardLoss||shortcutMode?['--hide-scrollbars']:[],...(process.env.SKAZ_QA_ENGINE?{executablePath:process.env.SKAZ_QA_ENGINE}:{channel:'msedge'}),args:mode==='--large-type'||mode?.endsWith('-large')?['--blink-settings=minimumFontSize=24']:[]});
const frame=page=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
const hit=el=>{
 const r=el.getBoundingClientRect();
 return el===document.activeElement&&el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
};
const ready=page=>page.locator('#sync-status[data-state=ready]').waitFor();
const slot=(page,route)=>page.locator((route==='play'?'#quick-resource-list':'#magic-slot-balances')+' [data-resource-key="qa-slot-one"]');

function setSlot(current,max,preceding=[]){
 setCounters([...preceding,{id:'qa-slot-one',name:'Ячейки 1 круга',current,max}]);
}
function setCounters(counters){
 const {context,revision}=store.read();
 store.saveCharacterSheet({mutationId:randomUUID(),expectedRevision:revision,characterId:context.characterId,
  sheet:{ruleset:'5e-2014',ancestry:'',className:'Тестовый волшебник',subclass:'',level:5,
   counters}});
}
async function checkSlotNotice(page,stage){
 const state=await page.locator('#toast.show').evaluate(t=>{
  const label=t.firstElementChild,button=t.querySelector('#undo');
  const r=button.getBoundingClientRect();
  const box=t.getBoundingClientRect();
  const clear=Array.from(document.querySelectorAll('.resource-dots button')).every(el=>{
   const cell=el.getBoundingClientRect();
   const overlapX=Math.min(box.right,cell.right)-Math.max(box.left,cell.left);
   const overlapY=Math.min(box.bottom,cell.bottom)-Math.max(box.top,cell.top);
   return overlapX<=1||overlapY<=1;
  });
  const compact=t.classList.contains('slot-notice-short');
  const visible=compact?t.querySelector('.slot-notice-balance'):label;
  return {
   // After a 700×212 rotation the viewport is only 212px wide.
   // Preserve the established icon-only fallback in that orientation.
   clear,minimal:innerWidth===212&&t.classList.contains('workspace-notice-action-only'),
   value:visible.innerText.includes('3 → 2'),
   full:label.textContent.includes('Ячейки 1 круга: 3 → 2'),
   readable:label.clientWidth>1&&label.clientHeight>1&&
    label.scrollHeight<=label.clientHeight+1&&label.scrollWidth<=label.clientWidth+1,
   undo:button.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2))
  };
 });
 assert.ok(state.clear&&state.undo&&state.full&&(state.minimal||state.value&&state.readable),stage+' '+JSON.stringify(state));
}
async function checkPendingNav(page,route,release,undo,before,rotate,ids){
 // Keep the current route until Enter, even if a navigation rail is replaced.
 const nav=page.locator('.bottomnav:visible,.sidebar nav:visible');
 const buttons=nav.locator('button:visible');
 await buttons.nth((await buttons.count())-2).focus();
 await page.keyboard.press('Tab');
 await frame(page);
 const library=nav.locator('[data-page="library"]');
 const check=async stage=>{
  assert.ok(await library.evaluate(hit),'library focus '+stage);
  if(dockLoss){
   const [tab]=await library.evaluateAll(measure);
   assert.ok(tab.focused&&tab.visible&&tab.named&&tab.inside&&tab.drawn,stage+' '+JSON.stringify(tab));
  }
  assert.equal(await nav.locator('[aria-current=page]').getAttribute('data-page'),route);
  assert.equal(await page.locator('body').getAttribute('data-page'),route);
 };
 await check('before');
 if(rotate){
  const {width,height}=page.viewportSize();
  await page.setViewportSize({width:height,height:width});
  await frame(page);
  await check('rotated');
 }
 const geometry=el=>{
  const r=el.getBoundingClientRect();
  return [r.left,r.top,r.width,r.height,el.closest('nav').scrollLeft,el.closest('nav').scrollTop,scrollY];
 };
 if(dockLoss){
  const session=await page.context().newCDPSession(page);
  // Change only the usable area, after the server commits but before the
  // response reaches the player. Keep the final inset during the retry.
  for(const [left,right] of [[44,0],[0,44]]){
   await session.send('Emulation.setSafeAreaInsetsOverride',{insets:{left,right,bottom:0,top:0}});
   await frame(page);
   await check('insets '+left+'/'+right);
   await checkSlotNotice(page,'pending '+left+'/'+right);
  }
 }
 const initial=await library.evaluate(geometry);
 release();
 if(lose){
  await page.locator('#sync-status[data-state=problem]').waitFor();
  await frame(page);
  await check('lost');
  assert.deepEqual(await library.evaluate(geometry),initial,'lost reply shifted navigation');
  assert.equal(store.read().characterSheet.counters[0].current,2);
  await page.evaluate(()=>window.dispatchEvent(new Event('online')));
 }
 await ready(page);
 await frame(page);
 await check('confirmed');
 assert.deepEqual(await library.evaluate(geometry),initial,'reply shifted the focused tab or the open page');
 await page.keyboard.press('Enter');
 await page.locator('#catalog-search').waitFor();
 await frame(page);
 assert.equal(await page.locator('body').getAttribute('data-page'),'library');
 if(dockLoss){
  const toast=page.locator('#toast.show');
  const snapshot=await toast.ariaSnapshot();
  assert.match(snapshot,/Ячейки 1 круга: 3 → 2/,snapshot);
  assert.match(snapshot,/сохранено/,snapshot);
  assert.equal(await toast.getByRole('button',{name:'Отменить',exact:true}).count(),1);
  // A narrow or short Library may keep the full receipt for assistive
  // technology and show just the action beside the heading.
  const compact=await toast.evaluate(t=>(innerHeight<=320||innerWidth<=390)&&t.classList.contains('workspace-notice-action-only'));
  if(!compact)await checkSlotNotice(page,'library');
  const caption=page.locator('.play-heading .play-session > span:visible').first();
  const rect=await caption.boundingBox();
  assert.ok(rect&&rect.width>0);
  assert.ok(await toast.evaluate((t,c)=>{
   const b=t.getBoundingClientRect();
   return b.left>=c.x+c.width-1||b.right<=c.x+1||b.top>=c.y+c.height-1||b.bottom<=c.y+1;
  },rect),'Undo overlaps the session number');
  const band=await page.locator('.play-hero-band').boundingBox();
  const notice=await toast.boundingBox();
  const search=await page.locator('#catalog-search > label').first().boundingBox();
  assert.ok(notice.y+notice.height<=search.y+1||notice.y>=search.y+search.height-1||
   notice.x+notice.width<=search.x+1||notice.x>=search.x+search.width-1,'Undo overlaps search label');
  assert.ok(notice.y+notice.height<=band.y+1||notice.y>=band.y+band.height-1,'Undo overlaps hero strip');
  assert.ok(await undo.evaluate(button=>{
   const r=button.getBoundingClientRect();
   return button.offsetWidth>=44&&button.offsetHeight>=44&&r.left>=0&&r.right<=document.documentElement.clientWidth-44+1&&
    button.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
  }),'undo reachable before automatic scrolling');
  const box=await undo.boundingBox();
  await page.touchscreen.tap(box.x+box.width/2,box.y+box.height/2);
 }else await undo.tap();
 await ready(page);
 await frame(page);
 assert.equal(ids.length,lose?3:2);
 if(lose)assert.equal(ids[0],ids[1]);
 assert.ok(ids[0]&&ids.at(-1)&&ids.at(-1)!==ids[0]);
 await page.reload();
 await ready(page);
 const after=store.read();
 assert.equal(after.revision,before.revision+2);
 assert.deepEqual(after.context,before.context);
 assert.deepEqual(after.characterSheet.counters,before.characterSheet.counters);
 assert.equal(await page.locator('body').getAttribute('data-page'),'library');
}
async function check(profile,route,{empty=false,switchRoute=false,menuOpen=false,rotation=null,scrollAway=false,recover=false}={}){
 const [width,height,theme]=profile;
 const page=await browser.newPage({viewport:{width,height},hasTouch:true});
 page.setDefaultTimeout(5000);
 const before=store.read();
 let release,intercept;
 try{
  await page.addInitScript(value=>localStorage.setItem('skaz-theme',value),theme);
  // Register before navigation so older Chromium also intercepts the first POST.
  const ids=[];
  // Drop the reply after fetch. Closing a reused socket before headers can
  // cause a transparent browser retry without notifying the application.
  async function dropReply(request){
   const reply=await request.fetch();
   await reply.dispose();
   if(!page.isClosed())await request.abort('failed');
  }
  if(lose)await page.context().route(change,request=>{
   intercept=dropReply(request);
   return intercept;
  },{times:1});
  if(navOnly||switchLoss)page.context().on('request',req=>{
   if(req.url()===change)ids.push(req.postDataJSON().mutationId);
  });
  await page.goto(origin+'/#'+route);
  await ready(page);
  const group=slot(page,route);
  const counter=before.characterSheet.counters.find(c=>c.id==='qa-slot-one');
  const numeric=counter.current>counter.max;
  const index=numeric?0:recover?counter.current:counter.current-1;
  const button=group.locator('button').nth(index);
  await button.focus();
  if(rotation&&!keyboardLoss&&(numeric||switchRoute))await button.evaluate(b=>b.scrollIntoView({block:'center',inline:'center'}));
  await frame(page);
  assert.ok(await button.evaluate(hit),'initial focus');
  const gate=new Promise(done=>{release=done});
  // Hold the response at the fixture so the test sees an accepted spend
  // before rotation, independently of browser request interception.
  const sent=new Promise(start=>{
   function delay(req,res){
    if(req.method!=='POST'||req.url!=='/api/resources/change')return;
    server.off('request',delay);
    const end=res.end;
    res.end=function(...args){start();gate.then(()=>end.apply(res,args));return res};
   }
   server.prependListener('request',delay);
  });
  await page.keyboard.press('Enter');
  await Promise.race([sent,new Promise((_,reject)=>{
   setTimeout(()=>reject(Error('server did not receive spend')),5000).unref();
  })]);
  assert.equal(store.read().revision,before.revision+1);
  const undo=page.locator('#toast.show #undo');
  await undo.waitFor();
  const status=page.locator('#toast.show [data-resource-status]');
  assert.equal(await status.textContent(),'в очереди');
  const clock=page.locator('#toast.show .slot-notice-balance [data-ui-icon]');
  assert.equal(await clock.getAttribute('data-ui-icon'),'pending');
  if(keyboardLoss){await frame(page);await checkSlotNotice(page,'initial');}
  if(navOnly){
   await checkPendingNav(page,route,release,undo,before,rotation,ids);
   console.log(width,height,theme,route,rotation||'stationary','OK');
   return;
  }
  const next=route==='play'?'spells':'play';
  if(switchRoute){
   await page.locator('[data-page='+next+']:visible').first().tap();
   const target=slot(page,next).locator('button').nth(index);
   if(keyboardLoss){
    // Wide layouts put the action list before the counter panel. Stop
    // on a repeated button instead of assuming a fixed number of actions.
    const seen=new Set();
    while(!await target.evaluate(b=>b===document.activeElement)){
     await page.keyboard.press('Tab');
     const index=await page.evaluate(()=>Array.from(document.querySelectorAll('*')).indexOf(document.activeElement));
     assert.ok(!seen.has(index),'keyboard loop before slot');
     seen.add(index);
     if(await page.evaluate(()=>document.activeElement.id==='skip-to-resources')){
      await frame(page);
      assert.ok(await page.locator('#skip-to-resources').evaluate(hit),'shortcut with pending spend');
      await page.keyboard.press('Enter');await frame(page);
      assert.ok(await page.locator('#play-resource-toggle').evaluate(hit),'pending spend kept heading reachable');
     }
    }
    await frame(page);
    assert.ok(await target.evaluate(hit),'keyboard reached destination slot');
   }else await target.focus();
   if(rotation&&!keyboardLoss){
    await target.evaluate(b=>b.scrollIntoView({block:'center',inline:'center'}));
    await frame(page);
    assert.ok(await target.evaluate(hit),'destination slot before rotation');
   }
   assert.equal(await target.getAttribute('data-counter-delta'),numeric?'-1':'1');
  }else{
   await page.keyboard.press('Tab');
   assert.ok(await undo.evaluate(hit),'undo during pending write');
  }
  if(rotation){
   await page.setViewportSize({width:height,height:width});
   await frame(page);await frame(page);
   if(switchRoute)assert.ok(await slot(page,next).locator('button').nth(index).evaluate(hit),'destination slot after rotation');
   else assert.ok(await undo.evaluate(hit),'floating undo is reachable after rotation');
  }
  if(keyboardLoss)await checkSlotNotice(page,'after rotation');
  const focused=await page.locator(':focus').elementHandle();
  if(scrollAway){
   await page.keyboard.press('Shift');
   await page.mouse.move(30,150);
   await page.mouse.wheel(0,-5000);
   await page.waitForFunction(()=>window.scrollY===0);
   await frame(page);
   assert.ok(await focused.evaluate(el=>el.matches(':focus-visible')&&el.getBoundingClientRect().top>innerHeight));
  }
  await frame(page);
  const pendingUndo=switchLoss?null:await undo.boundingBox();
  if(switchLoss)assert.equal(ids.length,1,'expected one intercepted spend before releasing its response');
  release();
  if(switchLoss){
   await page.locator('#sync-status[data-state=problem]').waitFor();
   await frame(page);
   assert.equal(await page.locator('body').getAttribute('data-page'),next);
   assert.ok(await focused.evaluate(hit),'destination lost focus with the response');
   if(keyboardLoss){
    await page.setViewportSize({width,height});await frame(page);await frame(page);
    assert.ok(await focused.evaluate(hit),'destination lost focus returning to original size');
    assert.ok(await page.locator('#sync-status').evaluate(el=>{
     const r=el.getBoundingClientRect();
     return r.width>0&&r.top>=0&&r.left>=0&&r.bottom<=innerHeight+1&&r.right<=innerWidth+1;
    }),'problem status off screen');
   }
   assert.equal(store.read().revision,before.revision+1);
   await page.evaluate(()=>window.dispatchEvent(new Event('online')));
  }
  await ready(page);
  await frame(page);
  assert.equal(await status.textContent(),'сохранено');
  assert.equal(await clock.getAttribute('data-ui-icon'),'saved');
  if(pendingUndo)assert.deepEqual(await undo.boundingBox(),pendingUndo,'acknowledgement moved Undo');
  if(switchLoss){
   assert.deepEqual(ids,[ids[0],ids[0]]);
   assert.equal(store.read().revision,before.revision+1);
   if(keyboardLoss)await checkSlotNotice(page,'after retry');
  }
  if(switchRoute&&numeric){
   const replacement=slot(page,next).locator(empty?'.tracker-empty':'button').first();
   if(scrollAway){
    assert.ok(await replacement.evaluate(el=>document.activeElement===el&&scrollY===0),'reply interrupted reading');
   }else assert.ok(await replacement.evaluate(hit),'destination after numeric spend');
  }else assert.ok(await focused.evaluate(hit),'reply kept focus');
  if(switchRoute&&!rotation){
   await page.keyboard.press('Tab');
   assert.ok(await slot(page,next).locator('button').nth(3).evaluate(hit),'old shortcut retired');
  }else if(rotation!=='direct'){
   await page.keyboard.press('Shift+Tab');
   const source=empty?group.locator('.tracker-empty'):button;
   assert.ok(await source.evaluate(hit),'return to same slot');
   if(empty)assert.ok(await source.evaluate(el=>el.scrollWidth<=el.clientWidth&&el.scrollHeight<=el.clientHeight));
   await page.keyboard.press('Tab');
   assert.ok(await undo.evaluate(hit));
  }
  if(menuOpen){
   await page.locator('#session-menu-trigger').press('Enter');
   await frame(page);
   assert.ok(await page.locator('#session-menu').evaluate(menu=>menu.open));
   assert.ok(await undo.evaluate(n=>{
    const r=n.getBoundingClientRect();
    return n.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
   }),'open menu covers Undo');
  }
  const reply=page.waitForResponse(change);
  if(switchRoute||menuOpen)await undo.tap();
  else await page.keyboard.press('Enter');
  assert.equal((await reply).status(),200);
  await ready(page);
  await frame(page);
  if(scrollAway){
   assert.ok(await slot(page,next).locator('button').first().evaluate(el=>document.activeElement===el&&scrollY===0),'undo interrupted reading');
   await page.keyboard.press('Tab');await frame(page);
   assert.ok(await slot(page,next).locator('button').last().evaluate(hit),'Tab reveals the next button');
  }else if(switchRoute&&rotation)assert.ok(await slot(page,next).locator('button').nth(index).evaluate(hit),'destination slot after undo');
  if(menuOpen)assert.equal(await page.locator('#session-menu').evaluate(menu=>menu.open),false);
  else if(!switchRoute)assert.ok(await button.evaluate(hit),'returned after undo');
  if(rotation&&route==='spells'&&!scrollAway&&!numeric&&!switchRoute){
   const heading=page.locator('#magic-slots-title');
   const rect=await heading.boundingBox(),crest=await page.locator('#session-menu-trigger').boundingBox();
   const nav=await page.locator('.bottomnav').boundingBox(),key=await button.boundingBox();
   if(nav&&crest&&key.y+key.height+Math.ceil(crest.y+crest.height+8-rect.y)<=nav.y-4){
    assert.ok(rect.x>=crest.x+crest.width||rect.y>=crest.y+crest.height||rect.y+rect.height<=crest.y,'slot heading overlaps crest');
   }
  }
  const notice=page.locator('#toast.show > span');
  const undoDetail=await notice.locator('.undo-detail').textContent();
  assert.match(undoDetail,/сохранено$/);
  assert.ok(undoDetail.includes((counter.current+(recover?1:-1))+' → '+counter.current),'undo describes the restored balance: '+undoDetail);
  assert.ok(await notice.evaluate(el=>/сохранено|Отменено/.test(el.innerText)&&el.scrollHeight<=el.clientHeight+1&&el.scrollWidth<=el.clientWidth+1),'readable undo status');
  if(empty&&height===212){
   assert.equal(await notice.locator('.undo-short').innerText(),'Отменено');
   const box=await notice.locator('.undo-short').boundingBox();
   assert.ok(box.height<=54,'at most two lines with 24px text');
   const plus=await group.locator('button').last().boundingBox();
   assert.ok(plus.x+plus.width<=box.x||plus.y+plus.height<=box.y||box.y+box.height<=plus.y);
  }
  if(switchLoss){
   assert.equal(ids.length,3);
   assert.ok(ids[0]&&ids[2]&&ids[2]!==ids[0]);
   await page.reload();
   await ready(page);
   assert.equal(await page.locator('body').getAttribute('data-page'),next);
   const restored=slot(page,next);
   await restored.waitFor();
   assert.equal(await restored.locator('button[data-counter-delta="-1"]').count(),counter.current);
  }
  const end=store.read();
  assert.equal(end.revision,before.revision+2);
  assert.deepEqual(end.context,before.context);
  assert.deepEqual(end.characterSheet.counters,before.characterSheet.counters);
  console.log(width,height,theme,route,counter.current+'/'+counter.max,rotation??(empty?'manual 1/0':switchRoute?'switch':menuOpen?'menu':'keyboard'),'OK');
 }finally{
  release?.();
  // Finish the intercepted request before removing the handler on assertion failure.
  try{await intercept;}finally{await page.close();}
 }
}

// Lose the reply after the server accepted the spend. Undo belongs to the
// same character even if the player has returned to an open draft on the sheet.
async function checkSheetUndo([width,height,theme],route){
 const page=await browser.newPage({viewport:{width,height},hasTouch:true});
 page.setDefaultTimeout(7500);
 const before=store.read(),ids=[];
 const draft='На рассвете к реке.';
 let release;
 const gate=new Promise(done=>{release=done});
 try{
  await page.addInitScript(value=>localStorage.setItem('skaz-theme',value),theme);
  const navigate=dest=>page.locator(':is(.sidebar nav,.bottomnav) button[data-page='+dest+']:visible').click();
  await page.goto(origin+'/#hero');
  await ready(page);
  await page.locator('#hero-jump-backstory').press('Enter');
  await page.locator('#hero-bio-edit-backstory').press('Enter');
  const input=page.locator('#hero-bio-input-backstory');
  await input.fill(draft);
  await navigate(route);
  page.on('request',request=>{
   if(request.url()===change)ids.push(request.postDataJSON().mutationId);
  });
  await page.route(change,async request=>{
   const reply=await request.fetch();
   await reply.dispose();
   await gate;
   if(!page.isClosed())await request.abort('failed');
  },{times:1});
  const spend=slot(page,route).locator('button').nth(2);
  await Promise.all([page.waitForRequest(change),spend.press('Enter')]);
  const undo=page.locator('#toast.show #undo');
  await undo.waitFor();
  await navigate('hero');
  await page.locator('#hero-jump-backstory').press('Enter');
  await input.focus();
  await input.press('Control+End');
  await input.press('Shift+ArrowLeft');
  await frame(page);
  const position=()=>input.evaluate(el=>[el.value,el.selectionStart,el.selectionEnd,el.selectionDirection,
   document.activeElement===el,scrollY,document.querySelector('.hero-toolbar .profile-sections').scrollLeft]);
  const original=await position();
  assert.deepEqual(original.slice(0,5),[draft,draft.length-1,draft.length,'backward',true]);
  if(route==='play')await undo.tap();
  else await undo.press('Enter');
  release();
  await page.locator('#sync-status[data-state=problem]').waitFor();
  await frame(page);
  assert.deepEqual(await position(),original);
  assert.equal(store.read().revision,before.revision+1);
  assert.equal(store.read().characterSheet.counters[0].current,2);
  await page.evaluate(()=>window.dispatchEvent(new Event('online')));
  await ready(page);await frame(page);
  assert.deepEqual(await position(),original);
  assert.equal(ids.length,3);
  assert.ok(ids[0]&&ids[2]&&ids[0]===ids[1]&&ids[0]!==ids[2]);
  await page.locator('#hero-bio-cancel-backstory').press('Enter');
  await page.reload();await ready(page);
  const end=store.read();
  assert.equal(end.revision,before.revision+2);
  assert.deepEqual(end.characterSheet.counters,before.characterSheet.counters);
  assert.deepEqual(end.context,before.context);
  assert.deepEqual(end.characterBiography,before.characterBiography);
  console.log(width,height,route,'lost reply and sheet undo OK');
 }finally{release();await page.unrouteAll({behavior:'wait'});await page.close()}
}

async function checkConflict(profile,route){
 const [width,height,theme]=profile;
 const page=await browser.newPage({viewport:{width,height},hasTouch:true});
 page.setDefaultTimeout(5000);
 const before=store.read();
 const remote=route==='play'?'spells':'play';
 try{
  await page.addInitScript(value=>localStorage.setItem('skaz-theme',value),theme);
  await page.goto(origin+'/#'+route);
  await ready(page);
  const group=slot(page,route);
  const button=group.locator('button').nth(2);
  await button.focus();
  await frame(page);
  assert.ok(await button.evaluate(hit),'initial focus');
  const changeByKey=async (p,key='Enter')=>{
   const reply=p.waitForResponse(change);
   await p.keyboard.press(key);
   return (await reply).status();
  };
  assert.equal(await changeByKey(page),200);
  await ready(page);
  const undo=page.locator('#toast.show #undo');
  await undo.waitFor();
  await page.keyboard.press('Tab');
  assert.ok(await undo.evaluate(hit),'first undo');
  const other=await browser.newPage({viewport:{width,height},hasTouch:true});
  try{
    await other.goto(origin+'/#'+remote);
    await ready(other);
    const target=slot(other,remote).locator('button').nth(1);
    await target.focus();assert.equal(await target.getAttribute('data-counter-delta'),'-1');
    assert.equal(await changeByKey(other),200);
    await ready(other);
  }finally{await other.close()}
  await page.bringToFront();
  assert.ok(await undo.evaluate(hit),'undo after second write');
  assert.equal(await changeByKey(page),409);
  await page.locator('#sync-status[data-state=problem]').waitFor();
  await frame(page);
  assert.equal(await undo.count(),0);
  const notice=page.locator('#toast.show');
  assert.match(await notice.innerText(),/Сверить очередь/);
  const readable=await notice.locator('span').evaluate(el=>el.scrollHeight<=el.clientHeight+1);
  assert.ok(readable);
  const menu=page.locator('#session-menu-trigger');
  const a=await menu.boundingBox(),b=await notice.boundingBox();
  assert.ok(a.x+a.width<=b.x||a.y+a.height<=b.y||a.y>=b.y+b.height,'notice clears menu');
  assert.equal(store.read().characterSheet.counters[0].current,1);
  assert.ok(await menu.evaluate(hit),'focus on reconciliation menu');
  await page.keyboard.press('Enter');
  await page.locator('#resource-review').click();
  await page.locator('#resource-review-accept').click();
  await ready(page);await frame(page);
  assert.equal(store.read().revision,before.revision+2);
  assert.equal(store.read().characterSheet.counters[0].current,1);
  assert.equal(await group.locator('button').nth(1).getAttribute('data-counter-delta'),'1');
  console.log(width,height,route,'stale undo reconciled OK');
 }finally{await page.close()}
}

async function checkSavedUndo([width,height,theme],retry,destination){
 const inventory=destination==='inventory';
 const potion='srd51:2014:item:potion-of-healing';
 const quantity=()=>store.inventory().entries.find(entry=>entry.catalogId===potion)?.quantity??0;
 const page=await browser.newPage({viewport:{width,height},hasTouch:true});
 page.setDefaultTimeout(5000);
 try{
  await page.addInitScript(value=>localStorage.setItem('skaz-theme',value),theme);
  const before=store.read();
  await page.goto(origin+'/#play');
  await ready(page);
  await page.locator('#play-battle-toggle').tap();
  const mark=inventory?page.locator('[data-play-spend="'+potion+'"]')
   :page.locator('#quick-resource-list button[data-resource=slot1][data-delta="-1"]').last();
  assert.equal(quantity(),1);
  const spendUrl=inventory?origin+'/api/inventory/remove':change;
  const [spend]=await Promise.all([page.waitForResponse(spendUrl),mark.tap()]);
  assert.ok(spend.ok());
  await ready(page);
  assert.equal(store.read().state.slots[1],inventory?4:3);
  assert.equal(quantity(),inventory?0:1);
  await page.locator('nav:visible [data-page='+destination+']:visible').tap();
  await page.waitForURL(url=>url.hash==='#'+destination);
  if(inventory)assert.ok(!store.inventory().entries.some(entry=>entry.catalogId===potion));
  await page.setViewportSize({width:height,height:width});
  const trigger=page.locator('#session-menu-trigger');
  await trigger.press('Enter');
  await page.locator('#sync-history-chip').press('Enter');
  const saved=id=>page.locator('[data-history-entry="saved:'+id+'"]');
  const id=spend.request().postDataJSON().mutationId;
  const original=saved(id);
  const undo=original.locator('[data-resource-undo]');
  await undo.waitFor();
  await page.setViewportSize({width:568,height:320});
  await frame(page);
  const endpoint=origin+(inventory?'/api/inventory/undo':'/api/resources/undo');
  if(retry)await page.route(endpoint,async route=>{
   const response=await route.fetch();
   await route.fulfill({response,body:'{'});
  },{times:1});
  const send=async()=>{
   const [reply]=await Promise.all([page.waitForResponse(endpoint),undo.press('Enter')]);
   assert.ok(reply.ok());
   return reply.request().postDataJSON();
  };
  const request=await send();
  assert.equal(request.targetMutationId,id);
  if(retry){
   await page.locator('[aria-label="Повторить сохранение отмены"]').waitFor();
   assert.deepEqual(await send(),request);
  }
  await ready(page);
  const result=saved(request.mutationId);
  await result.waitFor();
  await frame(page);
  if(process.env.SKAZ_QA_SCREENSHOTS)await page.screenshot({path:resolve(process.env.SKAZ_QA_SCREENSHOTS,destination+'-'+width+'-'+retry+'.png')});
  assert.ok(await result.evaluate(row=>{
   const title=row.querySelector('strong').getBoundingClientRect();
   const panel=row.closest('dialog').getBoundingClientRect();
   return document.activeElement===row&&title.top>=panel.top-1&&title.bottom<=panel.bottom+1;
  }),'focus on confirmed restoration');
  assert.match(await result.innerText(),inventory?/Зелье лечения: 0 → 1/:/3 → 4/);
  assert.equal(quantity(),1);
  assert.equal(await original.locator('button').count(),0);
  assert.equal(store.read().state.slots[1],4);
  assert.equal(store.read().revision,before.revision+2);
  await page.keyboard.press('Escape');
  await page.locator('#dialog').waitFor({state:'hidden'});
  assert.equal(new URL(page.url()).hash,'#'+destination);
  await page.locator('nav:visible [data-page=play]:visible').tap();
  await frame(page);
  assert.equal(await page.locator('#play-round-label').textContent(),'1');
  if(inventory){
   await page.reload();
   await ready(page);
   assert.equal(await page.locator('[data-play-spend="'+potion+'"]:visible').count(),1);
   assert.equal(quantity(),1);
  }
  console.log('saved undo',destination,theme,width,retry);
 }finally{await page.close();}
}
async function checkResourceShortcut([width,height,theme]){
 const page=await browser.newPage({viewport:{width,height},hasTouch:true});
 const before=store.read();
 try{
  page.setDefaultTimeout(5000);
  await page.addInitScript(value=>localStorage.setItem('skaz-theme',value),theme);
  await page.goto(origin+'/#play');
  await ready(page);
  const skip=page.locator('#skip-to-resources'),heading=page.locator('#play-resource-toggle');
  const capture=async name=>{
   if(process.env.SKAZ_QA_SCREENSHOTS)await page.screenshot({path:resolve(process.env.SKAZ_QA_SCREENSHOTS,name+'-'+width+'.png')});
  };
  const list=page.locator('#quick-resource-list');
  const layout=()=>page.evaluate(()=>['.play-actions','#play-actions-title','.play-combat-bar'].map(s=>{
   const r=document.querySelector(s).getBoundingClientRect();
   return [r.left,r.top+scrollY,r.width];
  }));
  const enter=async expanded=>{
   const geometry=await layout();
   await page.locator('#workspace-wallet').focus();
   await page.keyboard.press('Tab');await frame(page);
   assert.ok(await skip.evaluate(hit),'shortcut visible on Tab');
   assert.ok(await skip.evaluate(b=>{
    const r=b.getBoundingClientRect();
    return [...document.querySelectorAll('.play-heading h1,.play-heading button,#session-menu-trigger')].every(node=>{
     const text=document.createRange();
     text.selectNodeContents(node);
     const box=node.matches('h1')?text.getBoundingClientRect():node.getBoundingClientRect();
     return box.width===0||box.left>=r.right||box.right<=r.left||box.top>=r.bottom||box.bottom<=r.top;
    });
   }),'skip button clears heading and battle actions');
   if(expanded)await capture('shortcut');
   assert.deepEqual(await layout(),geometry);
   await page.keyboard.press('Enter');await frame(page);
   assert.ok(await heading.evaluate(hit),'focus on resource heading');
   if(!expanded)await capture('collapsed');
   assert.equal(await heading.getAttribute('aria-expanded'),String(expanded));
   assert.deepEqual(await layout(),geometry);
  };
  await enter(true);
  await page.keyboard.press('Enter');await frame(page);
  await page.locator('#play-battle-toggle').click();await frame(page);
  await enter(false);
  await page.keyboard.press('Enter');await frame(page);
  await skip.focus();await page.keyboard.press('Tab');await frame(page);
  assert.ok(await page.locator('#play-summons').evaluate(hit),'normal Tab continues to summons');
  await skip.focus();await frame(page);
  await page.setViewportSize({width:820,height:1180});await frame(page);await frame(page);
  assert.ok(!await skip.isVisible());
  assert.ok(await list.evaluate(hit),'rotation hands off to compact resources');
  assert.equal(store.read().revision,before.revision);
  console.log(width,height,theme,'resource shortcut OK');
 }finally{await page.close()}
}
async function checkSpellMarkers(page,width){
 const rows=page.locator('.play-spell-row:visible');
 await rows.first().waitFor();
 const active=page.locator('.play-spell-row.is-concentrating');
 await active.waitFor();
 const markers=await rows.evaluateAll(items=>items.map(row=>{
  const level=row.querySelector('.play-spell-level');
  const box=level.getBoundingClientRect();
  const marker=row.querySelector('.play-concentration-marker')?.getBoundingClientRect();
  const title=row.querySelector('strong').getBoundingClientRect();
  const range=document.createRange();
  range.selectNodeContents(level);
  const glyph=range.getBoundingClientRect();
  const icon=row.querySelector('.skaz-art-fallback .ui-icon');
  const school=icon&&getComputedStyle(icon).visibility==='visible'?icon.getBoundingClientRect():null;
  return {text:level.textContent,active:Boolean(marker?.height),
   bounds:[school?.width,school?.height,school?.bottom,box.top,school?.right,marker?.left],
   schoolClear:!!school&&school.width>=18&&school.height>=18&&school.bottom<=box.top+0.5&&
    (!marker?.height||school.right<=marker.left+0.5),
   inside:glyph.left>=box.left-1&&glyph.right<=box.right+1&&glyph.top>=box.top-1&&glyph.bottom<=box.bottom+1,
   clear:box.right<=title.left&&(!marker?.height||marker.bottom<=box.top)};
 }));
 assert.ok(markers.some(m=>m.text==='∅')&&markers.some(m=>m.text==='2'),'cantrip and leveled spell');
 assert.ok(markers.every(m=>m.inside&&m.clear&&m.schoolClear),'badges fit '+width+' '+JSON.stringify(markers.filter(m=>!m.inside||!m.clear||!m.schoolClear).slice(0,2)));
 if(width===320)assert.ok(markers.some(m=>m.active),'compact concentration marker');
 if(process.env.SKAZ_QA_SCREENSHOTS){
  await active.evaluate(el=>el.scrollIntoView({block:'center'}));
  await frame(page);
  await page.screenshot({path:resolve(process.env.SKAZ_QA_SCREENSHOTS,'active-'+width+'.png')});
 }
}
async function checkChargeTap(page,list,width,height,scenario='saved'){
 const scrollAway=scenario==='scroll';
 const group=list.locator('[data-resource-key="qa-reserve"]');
 const dot=group.locator('button').last();
 // Align the group including its title, which can be wider than its dots at 24px.
 await group.evaluate(el=>el.scrollIntoView({block:'center',inline:'end'}));
 await frame(page);
 const position=()=>dot.evaluate(b=>{
  const box=b.getBoundingClientRect(),rail=b.closest('#quick-resource-list');
  const label=b.closest('.resource-group').querySelector('.tracker-name').getBoundingClientRect();
  const bounds=rail.getBoundingClientRect();
  const x=box.left+box.width/2,y=box.top+box.height/2;
  return {x,y,hit:b.contains(document.elementFromPoint(x,y)),scroll:rail.scrollLeft,
   visible:label.left>=bounds.left-1&&label.right<=bounds.right+1};
 });
 const before=store.read(),start=await position();
 assert.ok(start.hit&&start.visible,'last charge and label visible '+JSON.stringify(start));
 // Tap the measured center. Locator auto-scrolling could hide a moving target.
 let release;
 const gate=new Promise(done=>{release=done;});
 await page.route(change,async route=>{
  const response=await route.fetch();
  await gate;
  await route.fulfill({response});
 },{times:1});
 const saved=page.waitForResponse(r=>r.url()===change&&r.status()===200);
 let rotated;
 try{
  await page.touchscreen.tap(start.x,start.y);
  await list.locator('[data-resource-key="qa-reserve"][data-resource-pending]').waitFor();
  await frame(page);
  const pending=await position();
  assert.ok(pending.hit&&pending.visible&&start.scroll===pending.scroll&&Math.abs(start.x-pending.x)<1&&Math.abs(start.y-pending.y)<1);
  if(scenario==='saved'){
   release();
   await saved;await ready(page);await frame(page);
   assert.deepEqual(await position(),pending,'confirmation moved the charge');
  }
  if(scrollAway){
   await list.evaluate(l=>l.scrollLeft=0);
   await frame(page);
   assert.ok(await dot.evaluate(b=>{
    const rail=b.closest('#quick-resource-list');
    return document.activeElement===b&&b.getBoundingClientRect().left>=rail.getBoundingClientRect().right;
   }),'manual scroll hid the focused charge');
  }
  await page.setViewportSize({width:height,height:width});
  await frame(page);
  rotated=await position();
  if(process.env.SKAZ_QA_SCREENSHOTS)await page.screenshot({path:resolve(process.env.SKAZ_QA_SCREENSHOTS,scenario+'-'+width+'.png')});
  if(scrollAway)assert.equal(rotated.scroll,0);
  else assert.ok(rotated.hit&&rotated.visible,'rotation '+width+' '+JSON.stringify(rotated));
 }finally{release();}
 await saved;await ready(page);await frame(page);
 const end=await position();
 assert.equal(store.read().characterSheet.counters.find(c=>c.id==='qa-reserve')?.current,9);
 assert.deepEqual(end,rotated,'response moved the rotated charge');
 await page.locator('#toast.show #undo').tap();
 await ready(page);await frame(page);
 await page.setViewportSize({width,height});
 await page.reload();await ready(page);
 assert.equal(await group.locator('button[data-counter-delta="-1"]').count(),10);
 const restored=store.read();
 assert.equal(restored.revision,before.revision+2);
 assert.deepEqual(restored.characterSheet.counters,before.characterSheet.counters);
}
async function checkRestClearance(page){
 const revision=store.read().revision;
 const menu=await page.locator('#session-menu-trigger').boundingBox();
 for(const selector of ['#rest','#quick-tools-toggle']){
  const control=page.locator(selector);
  await control.evaluate(el=>scrollBy(0,el.getBoundingClientRect().top-6));
  await frame(page);
  const box=await control.boundingBox();
  const x=box.x+box.width/2,y=box.y+box.height/2;
  const detail=JSON.stringify({viewport:page.viewportSize(),selector,box,menu});
  assert.ok(box.width>=44&&box.height>=44&&box.x>=menu.x+menu.width,detail);
  if(page.viewportSize().height<=680)assert.ok(y>=menu.y&&y<menu.y+menu.height,detail);
  await page.touchscreen.tap(x,y);
  await frame(page);
  if(selector==='#rest'){
   await page.locator('#rest-title').waitFor();
   await page.keyboard.press('Escape');
   await frame(page);
   assert.ok(await control.evaluate(hit),detail);
  }else{
   const panel=page.locator('.quick-tools-panel');
   await panel.waitFor();
   assert.ok(await panel.evaluate(el=>{
    const r=el.getBoundingClientRect();
    return r.left>=0&&r.right<=document.documentElement.clientWidth+1&&el.scrollWidth<=el.clientWidth+1;
   }),detail);
   await control.tap();
   await frame(page);
   assert.equal(await panel.isVisible(),false);
  }
 }
 assert.equal(store.read().revision,revision);
}

async function checkResourceLabels([width,height,theme],{groupsExpected=3,buttonsExpected=16}={}){
 const page=await browser.newPage({viewport:{width,height},hasTouch:true});
 try{
  // Exercise the visible school icons deterministically. verify-slot-art-252
  // covers the separate transition to a decoded thumbnail.
  await page.route('**/api/art',route=>route.abort('failed'));
  page.setDefaultTimeout(5000);
  await page.addInitScript(value=>localStorage.setItem('skaz-theme',value),theme);
  await page.goto(origin+'/#play');
  await ready(page);
  const list=page.locator('#quick-resource-list');
  const wide=width>=1000&&width>height;
  if(!wide)await checkRestClearance(page);
  if(!wide)await checkChargeTap(page,list,width,height);
  if(!wide)await checkChargeTap(page,list,width,height,'pending');
  if(width===320)await checkChargeTap(page,list,width,height,'scroll');
  const groups=list.locator('.resource-group');
  assert.equal(await groups.count(),groupsExpected);
  if(wide){
   const balances=await list.locator('.tracker-balance').evaluateAll(nodes=>nodes.map(b=>{
    const current=b.querySelector('.tracker-current').getBoundingClientRect();
    const max=b.querySelector('.tracker-maximum').getBoundingClientRect();
    const heading=b.closest('.tracker-heading');
    const label=heading.querySelector('.tracker-name').getBoundingClientRect();
    return current.width>0&&current.top<max.bottom&&max.top<current.bottom&&current.right<max.left&&
     heading.scrollWidth<=heading.clientWidth+1&&(label.right<=current.left||label.bottom<=current.top+1);
   }));
   assert.deepEqual(balances,[true,true,true],'whole balances at '+width);
   await checkSpellMarkers(page,width);
   console.log(width,height,theme,'wide spell markers OK');
   return;
  }
  const buttons=await list.locator('.resource-group button').all();
  assert.equal(buttons.length,buttonsExpected);
  if(groupsExpected===6){
   await list.evaluate(el=>{el.scrollLeft=0;});
   await frame(page);
   const names=await groups.locator('.tracker-name').filter({hasText:/^Ячейки [1-4] круга$/}).evaluateAll(nodes=>nodes.map(n=>{
    const text=document.createRange();
    text.selectNodeContents(n);
    const {left,right}=text.getBoundingClientRect();
    return {left,right,lines:text.getClientRects().length};
   }));
   assert.equal(names.length,4);
   for(const [i,name] of names.entries()){
    assert.equal(name.lines,1,'unexpected wrap at '+width);
    if(i)assert.ok(name.left-names[i-1].right>=(mode==='--labels-large'?10:5),'slot label gap at '+width);
   }
  }
  await buttons[0].focus();
  for(const back of [false,true]){
   const order=back?[...buttons].reverse():buttons;
   for(const [index,target] of order.entries()){
    if(index)await page.keyboard.press(back?'Shift+Tab':'Tab');
    await frame(page);
    const geometry=await target.evaluate(button=>{
     const list=button.closest('#quick-resource-list');
     const rail=list.getBoundingClientRect();
     const label=button.closest('.resource-group').querySelector('.tracker-name');
     const box=button.getBoundingClientRect();
     const lines=Array.from(label.getClientRects());
     return {
      name:label.textContent,scroll:list.scrollLeft,
      inside:lines.every(r=>r.top>=rail.top&&r.bottom<=rail.top+list.clientHeight),
      left:Math.round(Math.min(...lines.map(r=>r.left))-rail.left),
      right:Math.round(rail.right-Math.max(...lines.map(r=>r.right))),
      w:box.width,h:box.height
     };
    });
    if(!back&&[9,11,14].includes(index)&&process.env.SKAZ_QA_SCREENSHOTS){
     await page.screenshot({path:resolve(process.env.SKAZ_QA_SCREENSHOTS,'label-'+width+'-'+index+'.png')});
    }
    const info=width+' '+JSON.stringify(geometry);
    assert.ok(await target.evaluate(hit),'focused dot '+info);
    assert.ok(geometry.w>=44&&geometry.h>=44,'touch size '+info);
    assert.ok(geometry.inside&&geometry.left>=0&&geometry.right>=0,'visible label '+info);
   }
  }
  await checkSpellMarkers(page,width);
  console.log(width,height,theme,'resource labels and spell markers OK');
 }finally{await page.close();}
}
async function suite(){
 if(labelMode){
  const counters=[{id:'qa-reserve',name:'Дополнительные заряды артефакта',current:10,max:10},
   {id:'qa-long-name',name:'СверхъестественноеВосстановление',current:2,max:2}];
  setSlot(3,4,counters);
  const {revision,state,spellbook}=store.read();
  const {entry}=spellbook.find(s=>s.catalogId==='srd51:2014:spell:alter-self');
  store.update({mutationId:randomUUID(),expectedRevision:revision,label:'Концентрация QA',state:{...state,concentration:entry.name.ru}});
  for(const size of [[320,568,'polar'],[370,680,'coal'],[389,680,'polar'],[390,844,'atlas'],[568,320,'coal'],[820,1180,'polar'],[1000,600,'coal'],[1180,820,'atlas'],[1512,982,'polar']])await checkResourceLabels(size);
  // Put the ten-charge counter after several slot groups to exercise scrolling in both directions.
  setCounters([
   {id:'qa-slot-one',name:'Ячейки 1 круга',current:3,max:4},
   {id:'qa-slot-two',name:'Ячейки 2 круга',current:3,max:3},
   {id:'qa-slot-three',name:'Ячейки 3 круга',current:2,max:3},
   {id:'qa-slot-four',name:'Ячейки 4 круга',current:1,max:2},
   ...counters
  ]);
  for(const size of [[390,844,'polar'],[540,760,'coal'],[744,1133,'atlas']]){
   await checkResourceLabels(size,{groupsExpected:6,buttonsExpected:24});
  }
  return;
 }
 if(shortcutMode){
  setSlot(3,4);
  for(const size of [[1000,600,'polar'],[1180,820,'atlas'],[1512,982,'coal']])await checkResourceShortcut(size);
  return;
 }
 if(historyMode){
  for(const profile of [[820,1180,'polar'],[1180,820,'atlas'],[390,844,'coal']])
   for(const destination of ['inventory','spells'])for(const retry of [false,true])await checkSavedUndo(profile,retry,destination);
  return;
 }
 const profiles=[[320,568,'polar'],[820,1180,'atlas'],[1180,820,'coal'],[1512,982,'polar']];
 setSlot(3,4);
 if(switchLoss){
  const sizes=keyboardLoss?[[320,568,'polar'],[568,320,'coal'],[744,1133,'atlas'],[1000,600,'polar'],[820,1180,'coal'],[1180,820,'atlas'],[700,212,'coal']]
   :[...profiles,[390,844,'atlas'],[568,320,'coal']];
  for(const profile of sizes){
   for(const route of ['spells','play'])await check(profile,route,{switchRoute:true,rotation:'direct'});
  }
  return;
 }
 if(dockLoss){
  for(const profile of [[521,320,'coal'],[568,320,'polar'],[744,1133,'atlas'],[320,568,'coal'],[390,844,'atlas'],[844,390,'polar']]){
   for(const route of ['spells','play'])await check(profile,route);
  }
  return;
 }
 if(navOnly){
  for(const profile of [...profiles,[390,844,'atlas'],[844,390,'coal']]){
   for(const route of ['spells','play'])for(const rotation of [null,'rotate'])await check(profile,route,{rotation});
  }
  return;
 }
 for(const profile of [[390,844,'atlas'],[430,932,'polar']])await check(profile,'spells',{rotation:'direct'});
 for(const route of ['spells','play'])await check([390,844,'atlas'],route,{recover:true,rotation:'direct'});
 for(const profile of profiles)for(const route of ['play','spells']){
  await check(profile,route);
  await check(profile,route,{switchRoute:true});
  await checkSheetUndo(profile,route);
  await check(profile,route,{rotation:'shift-tab'});
  await check(profile,route,{rotation:'direct'});
 }
 for(const profile of [...profiles,[540,300,'atlas'],[320,212,'coal']])for(const route of ['spells','play']){
  setSlot(3,4);
  await checkConflict(profile,route);
 }
 for(const profile of [profiles[0],[320,212,'coal']]){
  setSlot(3,4);
  for(const route of ['play','spells'])await check(profile,route,{menuOpen:true});
 }
 // With multiple rows, Magic reflows across the rotated screen while the original spend is pending.
 const otherCircles=Array.from({length:6},(_,i)=>({id:'qa-extra-slot-'+i,name:'Ячейки '+(i+2)+' круга',current:2,max:3}));
 setSlot(4,4,otherCircles);
 for(const profile of [[390,844,'atlas'],[320,740,'coal'],[430,932,'polar'],[568,320,'polar']]){
  for(const route of ['play','spells'])await check(profile,route,{switchRoute:true,rotation:'direct'});
 }
 // Switch before the reply. A 1/0 spend leaves only the maximum label focused on the new page.
 for(const max of [0,7]){
  setSlot(max+1,max,otherCircles);
  await check([568,320,'polar'],'play',{switchRoute:true,empty:max===0,rotation:'direct',scrollAway:true});
  for(const profile of [[390,844,'atlas'],[320,740,'coal'],[820,1180,'polar'],[568,320,'polar']]){
   for(const route of ['spells','play'])await check(profile,route,{switchRoute:true,empty:max===0,rotation:'direct'});
  }
 }
 // A manual excess switches from a numeric control to marks or an empty
 // label after confirmation. Undo must find the rebuilt button by counter ID.
 const preceding=Array.from({length:8},(_,i)=>({id:'qa-flame-'+i,name:'Огни '+(i+1),current:3,max:6}));
 for(const max of [7,0]){
  setSlot(max+1,max,preceding);
  for(const profile of profiles)for(const rotation of ['direct','shift-tab']){
   await check(profile,'play',{empty:max===0,rotation});
  }
 }
 setSlot(1,0);
 for(const profile of [...profiles,[320,212,'coal']])await check(profile,'spells',{empty:true});
}

try{
 await new Promise((ok,fail)=>{server.once('error',fail);server.listen(4337,'127.0.0.1',ok)});
 await suite();
}finally{
 await browser.close();
 if(server.listening){server.closeAllConnections();await new Promise(ok=>server.close(ok))}
 store.close();
}
