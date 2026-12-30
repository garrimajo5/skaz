import assert from 'node:assert/strict';
import {frame,resizeVisibleArea,assertEditorFocus} from './summon-viewport-252.mjs';
import {assertLabelClearance} from './summon-turn-identity-252.mjs';

export async function checkEditorRotation(openGame,theme){
 const {page,form,l,manager,hp,id,tap,add,list}=await openGame(theme);
 try{
  const first=await add(1,'Страж'),second=await add(2,'Страж');
  assert.ok(first&&second&&first!==second);
  await tap(manager);
  const maximum=form.locator('[name=maximum]');
  await hp.fill('10');await hp.press('ArrowLeft');
  for(const field of [hp,maximum]){
   if(field===maximum){
    await page.keyboard.press('Tab');
    assert.ok(await maximum.evaluate(el=>document.activeElement===el),'Tab moves from current to maximum HP');
    await page.keyboard.press('Home');await page.keyboard.press('ArrowRight');
   }
   for(const [width,height,visible,pan] of [
    [390,844,270,0],[844,390,165,40],[320,568,165,20],[568,320,140,0],
    [820,1180,580,0],[1180,820,310,40],[744,1133,390,0],[1133,744,240,40]
   ]){
    await page.setViewportSize({width,height});
    await resizeVisibleArea(page,visible,pan);
    await frame(page);
    const state=await field.evaluate(el=>[el===document.activeElement,el.value,el.selectionStart,el.selectionEnd]);
    assert.deepEqual(state,[true,field===hp?'10':'12',1,1]);
    await assertEditorFocus(field);
    await assertLabelClearance(field);
   }
   if(field===hp){await page.keyboard.press('Backspace');assert.equal(await hp.inputValue(),'0')}
  }
  await resizeVisibleArea(page,null,null);
  await maximum.press('Shift+ArrowLeft');
  const bestiary=l('#play-summon-bestiary');
  const snapshot=()=>form.evaluate(f=>['name','hp','maximum'].map(key=>{
   const el=f.elements[key];
   return [el.value,el.selectionStart,el.selectionEnd,el.selectionDirection];
  }));
  const draft=await snapshot();
  assert.deepEqual(draft[2],['12',0,1,'backward']);
  for(const [width,height] of [[320,568],[568,320],[1180,820],[820,1180]]){
   await tap(bestiary);
   const back=l('#catalog-return-to-summons');
   await back.waitFor();
   await page.setViewportSize({width,height});await frame(page);
   await tap(back);
   await form.waitFor();await frame(page);
   assert.deepEqual(await snapshot(),draft);
   assert.equal(await id(),second);
   await assertEditorFocus(bestiary);
  }
  await tap(form.locator('[type=submit]'));
  assert.equal(await id(),second);
  assert.equal(await l('.play-hp-current').innerText(),'0');
  await tap(l('#play-actor-prev'));
  assert.equal(await id(),first);
  assert.equal(await l('.play-hp-current').innerText(),'1');
  await tap(manager);assert.equal(await list.count(),3);
  console.log(theme,'saved 0 on second, first unchanged');
 }finally{await page.close()}
}
