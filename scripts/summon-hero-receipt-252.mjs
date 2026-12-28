import assert from 'node:assert/strict';
import {join} from 'node:path';
import {frame} from './summon-viewport-252.mjs';

export async function checkHeroReceipt({page,l,id,tap,add},dir,theme,width,height,retry=false){
 const origin=new URL(page.url()).origin;
 const read=async()=>await (await fetch(origin+'/api/workspace')).json();
 const ready=async()=>{await l('#sync-status[data-state=ready]').waitFor();await frame(page)};
 const nav=l('.sidebar nav:visible,.bottomnav:visible');
 const counts=async expected=>assert.deepEqual(await l('[data-turn-remaining]').allTextContents(),expected.split(''));
 const mark=async kind=>{
  await tap(l('#play-turn-'+kind));
  await l('#play-turn-form [name=remaining]').fill('0');
  await tap(l('#play-turn-form button[type=submit]'));
 };
 const undo=l('#toast.show #undo');
 const receipt=async summon=>{
  assert.equal(await id(),summon);
  assert.equal(await l('#toast.show [data-resource-owner]').textContent(),summon?'Герой':'');
  assert.equal(await undo.getAttribute('aria-label'),summon?'Отменить изменение героя':'Отменить');
  if(summon){
   assert.ok(await undo.evaluate(el=>{
    const box=el.closest('#toast').getBoundingClientRect();
    return [...document.querySelectorAll('.play-hero-band,#play-actions-title,#play-content > p')].every(node=>{
     const r=node.getBoundingClientRect();
     return box.bottom<=r.top||box.top>=r.bottom||box.left>=r.right||box.right<=r.left;
    });
   }),'hero receipt covers summon');
  }
  await undo.tap({trial:true,timeout:1500});
  return undo.boundingBox();
 };
 const before=await read();
 const gate=Promise.withResolvers();
 try{
  await page.setViewportSize({width,height});await frame(page);
  await tap(l('#play-battle-toggle'));
  await tap(l('[data-play-cast$=":magic-missile"]'));await ready();
  await mark('action');await counts('1011');
  const cast=await read();
  assert.equal(cast.state.slots[1],2);
  const first=await add(1,retry&&width!==320?'Ворон сумеречной долины':'Ворон');
  assert.ok(first);
  await mark('reaction');await counts('1110');
  await tap(nav.locator('[data-page=spells]'));await l('#magic-slot-balances').waitFor();
  const endpoint=origin+'/api/resources/change';
  const commands=[];
  await page.route(endpoint,async route=>{
   commands.push(route.request().postDataJSON());
   const attempt=commands.length;
   const response=await route.fetch();
   await gate.promise;
   await route.fulfill(retry&&(attempt===1||attempt===3)?{response,body:'{'}:{response});
  });
  await Promise.all([page.waitForRequest(endpoint),tap(l('#magic-slot-balances button[data-resource=slot1]').first())]);
  await tap(nav.locator('[data-page=play]'));
  await l('#toast[data-resource-notice=pending]').waitFor();
  if(retry){
   await receipt(first);
   await page.setViewportSize({width:height,height:width});await frame(page);
   await receipt(first);
   gate.resolve();
   await l('#sync-status[data-state=problem]').waitFor();
   await receipt(first);
   const spent=await read();
   assert.equal(spent.state.slots[1],1);
   assert.equal(spent.revision,cast.revision+1);
   // Undo the optimistic change before confirming the original write.
   const undoReply=page.waitForResponse(response=>response.url()===endpoint&&response.request().postDataJSON().targetMutationId===commands[0].mutationId);
   await Promise.all([undoReply,tap(undo)]);
   await l('#sync-status[data-state=problem]').waitFor();
   assert.equal(commands.length,3);
   const checkUndo=async status=>{
    const notice=l('#toast.show[data-resource-notice='+status+']');
    await notice.waitFor();await frame(page);
    assert.equal(await notice.locator('[data-resource-owner]').textContent(),'Герой');
    assert.match(await notice.locator('.undo-detail').textContent(),/1 → 2/);
    assert.equal(await notice.locator('#undo').count(),0);
    if(await notice.locator('.undo-short').isVisible()){
     const short=notice.locator('.undo-short');
     assert.equal((await short.innerText()).replaceAll('\u00ad',''),status==='saved'?'Отменено':'Отмена');
     assert.ok(await short.evaluate(n=>{
      const r=n.getBoundingClientRect(),box=n.closest('#toast').getBoundingClientRect();
      return n.scrollWidth<=n.clientWidth+1&&r.top>=box.top-1&&r.bottom<=box.bottom+1;
     }),'The short confirmation must fit inside the receipt');
    }
    const covered=await notice.evaluate(el=>{
     const box=el.getBoundingClientRect();
     const targets=document.querySelectorAll('.play-hero-band > *, .play-heading button,.bottomnav,#play-actions-title,#play-content > p');
     return [...targets].filter(node=>{
      const r=node.getBoundingClientRect();
      // A translated edge at 360×800 differs by 0.000015 CSS px in Edge.
      const dx=Math.min(box.right,r.right)-Math.max(box.left,r.left);
      const dy=Math.min(box.bottom,r.bottom)-Math.max(box.top,r.top);
      return dx>0.001&&dy>0.001;
     }).map(node=>node.id||node.className);
    });
    assert.deepEqual(covered,[],status+' receipt overlaps '+covered);
    await l('#play-battle-end').tap({trial:true,timeout:1500});
   };
   await checkUndo('pending');
   const restored=await read();
   assert.deepEqual(restored.state,cast.state);
   assert.equal(restored.revision,spent.revision+1);
   await page.setViewportSize({width,height});await frame(page);
   assert.equal(await id(),first);await counts('1110');
   if(width>height){
    await tap(l('#session-menu-trigger'));
    await tap(l('#resource-send'));
    await page.keyboard.press('Escape');
   }else{
    await Promise.all([page.waitForRequest(endpoint),page.evaluate(()=>window.dispatchEvent(new Event('online')))]);
   }
   await ready();
   await checkUndo('saved');
   await page.screenshot({path:join(dir,theme+'-'+width+'-retry.png')});
   assert.equal(commands.length,4);
   assert.deepEqual(commands[2],commands[3]);
   assert.deepEqual(commands[0],commands[1]);
   assert.ok(commands[0].mutationId);
   assert.equal(commands[2].targetMutationId,commands[0].mutationId);
   assert.ok(commands[2].mutationId);
   assert.notEqual(commands[2].mutationId,commands[0].mutationId);
  }else{
   const pending=await receipt(first);
   const button=await undo.elementHandle();
   gate.resolve();await ready();await l('#toast[data-resource-notice=saved]').waitFor();
   const saved=await receipt(first);
   assert.deepEqual(saved,pending);
   assert.equal((await read()).state.slots[1],1);
   await page.screenshot({path:join(dir,theme+'-'+width+'-return.png')});
   await tap(l('#play-actor-prev'));await receipt(null);await counts('1011');
   await tap(l('#play-actor-next'));await receipt(first);await counts('1110');
   assert.ok(await button.evaluate(el=>el===document.querySelector('#undo')));
   await tap(undo);await ready();
  }
  const end=await read();
  assert.deepEqual(end.state,cast.state);
  assert.deepEqual(end.context,cast.context);
  assert.equal(end.revision,before.revision+3);
  assert.equal(await id(),first);await counts('1110');
  await tap(l('#play-next-round'));await counts('1111');
  await tap(l('#play-actor-prev'));await counts('1111');
  console.log(theme,width,height,'OK');
 }finally{gate.resolve();await page.close()}
}
