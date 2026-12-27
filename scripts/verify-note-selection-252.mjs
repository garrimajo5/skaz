import assert from 'node:assert/strict';
import {holdEnter} from './hold-enter-252.mjs';
import {frame,resizeVisibleArea} from './summon-viewport-252.mjs';
import {assertDraftSelection,checkDraftSelection} from './draft-selection-252.mjs';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';

const [pkg,mode]=process.argv.slice(2);
if(!pkg||mode&&mode!=='--large-type')throw Error('Usage: node scripts/verify-note-selection-252.mjs PLAYWRIGHT_PACKAGE [--large-type]');
const {chromium}=createRequire(resolve(pkg))('playwright');
const origin='http://127.0.0.1:4337';
const read=async()=>await (await fetch(origin+'/api/workspace')).json();

async function checkReadingZoom(page,field){
 const capture=()=>field.evaluate(e=>({
  value:e.value,start:e.selectionStart,end:e.selectionEnd,direction:e.selectionDirection,
  focus:document.activeElement===e,scroll:e.scrollTop,
 }));
 const before=await capture();
 assert.ok(before.focus&&before.scroll===0&&before.start<before.end);
 const inspect=async scale=>{
  await frame(page);
  const actual=await page.evaluate(()=>visualViewport.scale);
  assert.ok(Math.abs(actual-scale)<0.01,'Expected page zoom '+scale+', got '+actual);
  assert.deepEqual(await capture(),before,'Reading at '+scale);
 };
 const session=await page.context().newCDPSession(page);
 try{
  for(const scale of [1.5,2,1.25,1]){
   await session.send('Emulation.setPageScaleFactor',{pageScaleFactor:scale});
   await inspect(scale);
   if(scale===2){
    for(const size of [{width:568,height:320},{width:320,height:568}]){
     await page.setViewportSize(size);
     await inspect(scale);
    }
   }
  }
 }finally{
  await session.detach();
 }
 return before;
}

async function verifyNoteEnter(browser,theme,width,height){
 const page=await browser.newPage({viewport:{width,height}});
 page.setDefaultTimeout(6500);
 try{
  await page.addInitScript(value=>localStorage.setItem('skaz-theme',value),theme);
  for(const [route,button,fieldId,save] of [
   ['play','#play-note','#quick-note-body',null],
   ['play','#quick-note','#quick-note-body','#quick-note-save'],
   ['journal','#add-note','#note-body','#save-note'],
  ]){
   await page.goto(origin+'/#'+route);
   const ready=()=>page.locator('#sync-status[data-state=ready]').waitFor();
   await ready();
   assert.equal(await page.locator('body').getAttribute('data-theme'),theme);
   if(button==='#quick-note')await page.locator('#quick-tools-toggle').press('Enter');
   const trigger=page.locator(button),field=page.locator(fieldId);
   const before=await read();
   await holdEnter(page,trigger,async()=>{
    await field.waitFor();
    assert.equal(await field.inputValue(),'');
    assert.equal(await page.locator('#toast.show').filter({hasText:'Напиши текст заметки'}).count(),0);
   });
   await field.fill('У моста');
   await field.press('End');
   await field.press('Shift+Enter');
   await page.keyboard.insertText('Встретить стража');
   const text='У моста\nВстретить стража';
   assert.equal(await field.inputValue(),text);
   await holdEnter(page,save?page.locator(save):field,async()=>{
    await frame(page);
    assert.equal(await page.locator('#dialog[open]').count(),0);
    await ready();
    assert.ok(await trigger.evaluate(el=>document.activeElement===el),button);
   });
   const after=await read();
   assert.equal(after.revision,before.revision+1);
   assert.deepEqual(after.state.notes.slice(before.state.notes.length).map(n=>n.text),[text]);
   await page.keyboard.press('Enter');
   await field.waitFor();
   assert.equal(await field.inputValue(),'');
   await page.keyboard.press('Escape');
   await field.waitFor({state:'hidden'});
   assert.equal((await read()).revision,after.revision);
  }
  console.log(theme,width,height,'held Enter and fresh press OK');
 }finally{await page.close();}
}

const browser=await chromium.launch({...(process.env.SKAZ_QA_ENGINE?{executablePath:process.env.SKAZ_QA_ENGINE}:{channel:'msedge'}),ignoreDefaultArgs:['--hide-scrollbars'],args:mode?['--blink-settings=minimumFontSize=24']:[]});
const fixture=createQuickAccessFixture({journalProposal:true,campaignPeople:true});
try{
 await new Promise((ok,fail)=>fixture.server.once('error',fail).listen(4337,'127.0.0.1',ok));
 for(const [route,button,id,action] of [
  ['play','#play-note','#quick-note-body','enter'],
  ['journal','#add-note','#note-body','save'],
  ['quests','#create-personal-quest','#quest-description','draft'],
  ['journal','#new-proposal','#proposal-source','draft'],
  ['journal','[data-review-proposal]','#review-text','discard'],
 ]){
  const page=await browser.newPage({viewport:{width:320,height:568},hasTouch:true});
  page.setDefaultTimeout(6500);
  try{
   const before=await read();
   await page.goto(origin+'/#'+route);
   await page.locator('#sync-status[data-state=ready]').waitFor();
   const trigger=page.locator(button).first(),field=page.locator(id);
   await trigger.press('Enter');
   const original=await field.inputValue();
   await checkDraftSelection(page,field,320,568);
   const selection=await checkReadingZoom(page,field);
   // Typing after reading must resume following the edited line.
   await page.keyboard.insertText('Правка');
   await frame(page);
   const editedValue=await field.inputValue();
   assert.equal(editedValue,selection.value.slice(0,selection.start)+'Правка'+selection.value.slice(selection.end));
   const edited=await field.evaluate(e=>[e.selectionStart,e.selectionEnd,e.selectionDirection]);
   const caret=selection.start+'Правка'.length;
   assert.deepEqual(edited.slice(0,2),[caret,caret]);
   for(const size of [{width:568,height:320},{width:320,height:568}]){
    await page.setViewportSize(size);
    await frame(page);
    await assertDraftSelection(field,size,'editing',edited,editedValue);
   }
   // A scroll can put the first editable line directly beside the fixed close button.
   for(const [width,height] of [[568,320],[390,300],[320,568]]){
    await page.setViewportSize({width,height});
    await frame(page);
    await field.evaluate(e=>e.scrollIntoView({block:'start'}));
    await frame(page);
    const gap=await field.evaluate(e=>{
     const b=e.getBoundingClientRect(),c=e.closest('dialog').querySelector('.dialog-close').getBoundingClientRect();
     return Math.max(c.left-b.right,b.left-c.right,b.top-c.bottom,c.top-b.bottom);
    });
    assert.ok(gap>=0,JSON.stringify({route,width,height,gap}));
   }
   await field.press('Escape');
   await field.waitFor({state:'hidden'});
   await frame(page);
   assert.ok(await trigger.evaluate(e=>document.activeElement===e),route);
   assert.equal((await read()).revision,before.revision);
   await trigger.tap();
   const value='Встретить стража у моста. '.repeat(23)+'\nВернуться к воротам.';
   await field.fill(value);
   await field.press('Control+End');
   await field.press('ArrowLeft');
   await frame(page);
   for(const [width,height] of [[568,320],[390,300],[820,1180],[1180,820],[320,568]]){
    await page.setViewportSize({width,height});
    await frame(page);
    for(const keyboard of [false,true]){
     if(keyboard)await resizeVisibleArea(page,Math.min(215,height-100),0);
     const state=await field.evaluate(e=>({
      focus:e===document.activeElement,start:e.selectionStart,end:e.selectionEnd,
      gap:e.scrollHeight-e.scrollTop-e.clientHeight
     }));
     assert.ok(state.focus&&state.start===value.length-1&&state.end===state.start&&state.gap<=1,
      JSON.stringify({route,width,height,keyboard,state}));
     if(keyboard)await resizeVisibleArea(page,null,null);
    }
   }
   assert.equal(await field.inputValue(),value);
   if(action==='draft'||action==='discard'){
    await field.press('Escape');
    await field.waitFor({state:'hidden'});
    await trigger.press('Enter');
    assert.equal(await field.inputValue(),action==='draft'?value:original,id);
    await field.press('Escape');
    await field.waitFor({state:'hidden'});
    assert.equal((await read()).revision,before.revision);
    console.log(id,mode||'default',action,'OK');
    continue;
   }
   if(action==='enter')await field.press('Enter');
   else await page.locator('#save-note').tap();
   await field.waitFor({state:'hidden'});
   await page.locator('#sync-status[data-state=ready]').waitFor();
   const after=await read();
   assert.equal(after.revision,before.revision+1);
   assert.deepEqual(after.state.notes.slice(before.state.notes.length).map(n=>n.text),[value]);
   console.log(route,mode||'default','OK');
  }finally{await page.close()}
 }
 for(const args of [['polar',390,844],['coal',820,1180],['atlas',1180,820]])await verifyNoteEnter(browser,...args);
}finally{
 await browser.close();
 if(fixture.server.listening)await fixture.stop();
}
