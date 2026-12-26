import assert from 'node:assert/strict';
import {frame,resizeVisibleArea} from './summon-viewport-252.mjs';
export async function assertDraftSelection(field,size,direction,selection,value){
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

export async function checkDraftSelection(page,field,width,height){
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
