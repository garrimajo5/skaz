import assert from 'node:assert/strict';
import {frame,resizeVisibleArea} from './summon-viewport-252.mjs';

// Rotate while the form owns focus. Simulate the keyboard first and the
// display cutout later, without firing a second visualViewport event.
export async function checkEditorRotation(page,field,save){
 const original=page.viewportSize();
 const value=await field.inputValue();
 try{
  await withPickerInsets(page,async inset=>{
   await page.setViewportSize({width:320,height:568});
   await field.focus();
   await resizeVisibleArea(page,312,0);
   await page.setViewportSize({width:568,height:320});
   await resizeVisibleArea(page,190,0);
   const inspect=async active=>{
    await frame(page);
    const state=await active.evaluate(el=>{
     const root=el.closest('#dialog-content').getBoundingClientRect();
     const group=el.closest('.catalog-write-controls');
     const input=group.querySelector('input,select');
     const nodes=[input.labels[0],input,...group.querySelectorAll('button')];
     const visible=nodes.every(node=>{
      const r=node.getBoundingClientRect();
      return r.top>=root.top-1&&r.bottom<=Math.min(root.bottom,visualViewport.height)+1&&
       node.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
     });
     return [el===document.activeElement,input.value,visible,input.getBoundingClientRect().top];
    });
    assert.deepEqual(state.slice(0,3),[true,value,true],await active.getAttribute('id'));
    return state[3];
   };
   for(const cut of [{left:44},{top:32,bottom:28},{right:44,top:32}]){
    await inset(cut);
    await inspect(field);
   }
   const before=await inspect(field);
   await page.keyboard.press('Tab');
   assert.ok(Math.abs(await inspect(save)-before)<=1,'Tab shifted the group');
   await page.keyboard.press('Shift+Tab');
   await inspect(field);

   // A taller layout still needs a reason inside Retry if the keyboard
   // leaves no room for feedback below the actions.
   await page.setViewportSize({width:844,height:390});
   await resizeVisibleArea(page,214,0);
   await inspect(field);
   assert.ok(await save.evaluate(el=>{
    const button=el.getBoundingClientRect();
    const reason=el.querySelector('.catalog-save-retry small').getBoundingClientRect();
    return reason.height>0&&reason.top>=button.top&&reason.bottom<=button.bottom;
   }),'Reserve the retry reason above the keyboard');
  });
 }finally{
  await page.setViewportSize(original);
  await frame(page);
 }
}

// Keep the original search flow runnable on engines without cutout emulation.
export async function withPickerInsets(page,run){
 const session=await page.context().newCDPSession(page);
 const inset=async insets=>{
  await session.send('Emulation.setSafeAreaInsetsOverride',{insets});
  await frame(page);
 };
 try{
  try{
   await inset({});
  }catch(error){
   if(!/Emulation\.setSafeAreaInsetsOverride.*wasn't found/.test(error.message))throw error;
   console.warn('SKIP picker cutouts: Emulation.setSafeAreaInsetsOverride unavailable');
   return;
  }
  try{
   await run(inset);
  }finally{
   await resizeVisibleArea(page,null,null);
   await inset({});
  }
 }finally{
  await session.detach();
 }
}
