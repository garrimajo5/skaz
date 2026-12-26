import assert from 'node:assert/strict';
import {frame,resizeVisibleArea} from './summon-viewport-252.mjs';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';

const [pkg,mode]=process.argv.slice(2);
if(!pkg||mode&&mode!=='--large-type')throw Error('Usage: node scripts/verify-manual-agreement-252.mjs PLAYWRIGHT_PACKAGE [--large-type]');
const {chromium}=createRequire(resolve(pkg))('playwright');
const origin='http://127.0.0.1:4337';
const read=async()=>await (await fetch(origin+'/api/workspace')).json();

const browser=await chromium.launch({...(process.env.SKAZ_QA_ENGINE?{executablePath:process.env.SKAZ_QA_ENGINE}:{channel:'msedge'}),ignoreDefaultArgs:['--hide-scrollbars'],args:mode?['--blink-settings=minimumFontSize=24']:[]});
const change=origin+'/api/resources/change';
async function checkDraftEdge(field,size,position){
 const state=await field.evaluate(e=>{
  const css=getComputedStyle(e);
  const leading=(parseFloat(css.lineHeight)-parseFloat(css.fontSize))/2;
  return {start:e.selectionStart,end:e.selectionEnd,top:e.scrollTop,max:e.scrollHeight-e.clientHeight,
   first:parseFloat(css.paddingTop)+leading,last:parseFloat(css.paddingBottom)+leading,
   focused:document.activeElement===e};
 });
 assert.ok(state.focused&&state.start===position&&state.end===position,JSON.stringify({size,state,position}));
 assert.ok(state.max>0,'Expected multiline overflow at '+JSON.stringify(size));
 // Chromium can scroll away the padding and part of the leading to reveal the caret.
 const visible=position===0?state.top<=state.first+1:state.max-state.top<=state.last+1;
 assert.ok(visible,JSON.stringify({size,state,position}));
}
async function assertDraftSelection(field,size,direction,selection,value){
 const state=await field.evaluate(e=>{
  const css=getComputedStyle(e),box=e.getBoundingClientRect(),v=visualViewport;
  const close=e.closest('dialog').querySelector('.dialog-close').getBoundingClientRect();
  const clear=box.right<=close.left||box.left>=close.right||box.bottom<=close.top||box.top>=close.bottom;
  const caret=e.selectionDirection==='backward'?e.selectionStart:e.selectionEnd;
  const probe=e.cloneNode(false);
  probe.removeAttribute('id');
  probe.style.cssText='position:fixed;visibility:hidden;min-height:0;height:0;padding-block:0;width:'+e.getBoundingClientRect().width+'px';
  probe.value=e.value.slice(0,caret);
  e.after(probe);
  const bottom=probe.scrollHeight+parseFloat(css.paddingTop)-e.scrollTop;
  probe.remove();
  return {selection:[e.selectionStart,e.selectionEnd,e.selectionDirection],focus:document.activeElement===e,
   clear,hit:e.contains(document.elementFromPoint(box.x+box.width/2,box.y+box.height/2)),
   visible:box.top>=v.offsetTop-1&&box.bottom<=v.offsetTop+v.height+1,visibleHeight:v.height,offset:v.offsetTop,
   bottom,height:e.clientHeight,line:parseFloat(css.lineHeight),scroll:e.scrollTop};
 });
 const label=JSON.stringify({direction,size,state});
 assert.deepEqual(state.selection,selection,label);
 assert.ok(state.focus&&state.visible&&state.clear&&state.hit,label);
 if(direction==='reading')assert.equal(state.scroll,0,label);
 else assert.ok(state.bottom>=state.line*0.75&&state.bottom<=state.height+state.line/4,label);
 assert.equal(await field.inputValue(),value);
}

async function checkDraftSelection(page,field,width,height){
 const prefix='Согласовано с мастером. '.repeat(7)+'\nПервый';
 const value=prefix+'\nВторой\nТретий\nЧетвёртый\nПродолжение'.repeat(5);
 await field.fill(value);
 await field.press('Control+Home');
 await field.press('Control+ArrowDown');
 await field.press('End');
 for(const direction of ['forward','backward','reading']){
  if(direction==='forward'){
   for(let i=0;i<3;i++)await field.press('Control+Shift+ArrowDown');
  }else if(direction==='backward'){
   await field.press('ArrowRight');
   for(let i=0;i<3;i++)await field.press('Control+Shift+ArrowUp');
  }else{
   assert.ok(await field.evaluate(e=>e.scrollTop>0),'Must scroll away from the selection');
   await field.evaluate(e=>{e.scrollTop=0});
  }
  await frame(page);
  const selection=await field.evaluate(e=>[e.selectionStart,e.selectionEnd,e.selectionDirection]);
  if(direction!=='reading'){
   assert.equal(selection[2],direction);
   assert.ok(selection[0]>0&&selection[1]<value.length&&selection[1]-selection[0]>8);
   assert.ok(value.slice(selection[0],selection[1]).includes('\n'),'Selection must cross a paragraph boundary');
  }
  for(const size of [{width:height,height:width},{width:390,height:300},{width,height}]){
   await page.setViewportSize(size);
   await frame(page);
   const inspect=()=>assertDraftSelection(field,size,direction,selection,value);
   await inspect();
   const available=size.width===568&&size.height===320?154:size.width===390&&size.height===300?215:0;
   if(available){
    await resizeVisibleArea(page,available,0);
    await inspect();
    await resizeVisibleArea(page,available,42,'scroll');
    await inspect();
    await resizeVisibleArea(page,null,null);
    await inspect();
   }
  }
 }
}
async function check(width,height,theme,sheet){
 const page=await browser.newPage({viewport:{width,height},hasTouch:true});
 page.setDefaultTimeout(6500);
 const activate=b=>sheet?b.press('Enter'):b.tap();
 try{
  await page.addInitScript(t=>localStorage.setItem('skaz-theme',t),theme);
  await page.goto(origin+'/#play');
  const ready=()=>page.locator('#sync-status[data-state=ready]').waitFor();
  await ready();
  const cast=page.locator('[data-play-cast$=":protection-from-evil-and-good"]');
  const row=page.locator('.play-spell-action').filter({has:cast});
  const rect=async()=>{
   await frame(page);
   return row.evaluate(el=>{
    const a=el.getBoundingClientRect(),b=el.querySelector('[data-play-cast]').getBoundingClientRect();
    for(const part of el.querySelectorAll('.play-cost > span, .play-command-label')){
     const range=document.createRange();
     range.selectNodeContents(part);
     for(const r of range.getClientRects()){
      if(r.left<b.left-1||r.right>b.right+1||r.top<b.top-1||r.bottom>b.bottom+1){
       throw Error('Clipped at '+innerWidth+'px: '+part.innerText);
      }
     }
    }
    return [a.width,a.height,b.x-a.x,b.y-a.y,b.width,b.height];
   });
  };
  await cast.waitFor();
  await page.evaluate(()=>document.fonts.ready);
  const initial=await rect();
  const before=await read();
  const cost=cast.locator('.play-cost');
  const original=await cost.innerText();
  assert.equal(original,sheet?'нет доступного счётчика':'0 ячеек');
  const ids=[];
  page.on('request',r=>{if(r.url()===change)ids.push(r.postDataJSON().mutationId)});
  await page.route(change,async route=>{
   const res=await route.fetch();
   assert.equal(res.status(),200);
   await res.dispose();
   await route.abort('failed');
  },{times:1});
  await activate(cast);
  const reason=page.locator('#play-manual-cast-reason');
  const draft='Разрешение мастера на ритуал. '.repeat(12)+'\nИтог.';
  await reason.fill(draft);
  await page.keyboard.press('ArrowLeft');
  const offset=draft.length-1;
  for(const size of [{width:height,height:width},{width:390,height:300},{width,height}]){
   await page.setViewportSize(size);
   await frame(page);
   await checkDraftEdge(reason,size,offset);
   const agreement=page.locator('#play-manual-cast-agreed');
   const submit=page.locator('#play-manual-cast-form [type=submit]');
   for(const [key,target] of [['Tab',agreement],['Tab',submit],['Shift+Tab',agreement],['Shift+Tab',reason]]){
    await page.keyboard.press(key);
    await frame(page);
    assert.ok(await target.evaluate(el=>{
     const b=el.getBoundingClientRect();
     return document.activeElement===el&&el.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2));
    }),key+' to '+target+' at '+JSON.stringify(size));
   }
   assert.equal(await reason.inputValue(),draft);
   const result=await reason.evaluate(e=>{
    const b=e.getBoundingClientRect(),r=e.closest('dialog').getBoundingClientRect();
    return {start:e.selectionStart,end:e.selectionEnd,focused:document.activeElement===e,
     hit:e.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2)),
     inside:b.top>=r.top&&b.bottom<=r.bottom};
   });
   assert.deepEqual(result,{start:offset,end:offset,focused:true,hit:true,inside:true},JSON.stringify(size));
   await checkDraftEdge(reason,size,offset);
   for(const [key,position] of [['Control+Home',0],['Control+End',draft.length],['ArrowLeft',offset]]){
    await page.keyboard.press(key);
    await frame(page);
    await checkDraftEdge(reason,size,position);
   }
   assert.equal(await reason.inputValue(),draft);
  }
  await checkDraftSelection(page,reason,width,height);
  await reason.fill('Разрешение для проверки');
  await page.locator('#play-manual-cast-agreed').check();
  await activate(page.locator('#play-manual-cast-form [type=submit]'));
  await page.locator('#sync-status[data-state=problem]').waitFor();
  assert.deepEqual(await rect(),initial,'lost reply');
  await page.evaluate(()=>window.dispatchEvent(new Event('online')));
  await ready();
  assert.ok(ids[0]&&ids.length===2&&ids[0]===ids[1]);
  assert.equal(await cost.innerText(),'Согласовано с мастером');
  assert.deepEqual(await rect(),initial,'recorded');
  const after=await read();
  assert.equal(after.revision,before.revision+1);
  assert.deepEqual(after.state.slots,before.state.slots);
  assert.equal(after.state.concentration,before.state.concentration);
  const saved=page.waitForResponse(r=>r.url()===change);
  await activate(page.locator('#toast.show #undo'));
  assert.equal((await saved).status(),200);
  await ready();
  assert.equal((await read()).revision,before.revision+2);
  assert.equal(await cost.innerText(),original);
  assert.deepEqual(await rect(),initial,'undo');
  console.log(width,height,theme,sheet?'sheet':'slots','OK');
 }finally{await page.close()}
}
try{
 for(const sheet of [true,false]){
  const fixture=createQuickAccessFixture({wizardBook:sheet,emptySlots:!sheet,extraSpells:['protection-from-evil-and-good']});
  try{
   await new Promise((ok,fail)=>fixture.server.once('error',fail).listen(4337,'127.0.0.1',ok));
   for(const [w,h,theme] of [[320,568,'polar'],[430,844,'atlas'],[568,320,'atlas'],[744,1133,'coal'],[1180,820,'polar'],[1512,982,'polar']]){
    await check(w,h,theme,sheet);
   }
  }finally{if(fixture.server.listening)await fixture.stop()}
 }
}finally{await browser.close()}