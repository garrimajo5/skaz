import assert from 'node:assert/strict';
import {join} from 'node:path';
import {frame} from './summon-viewport-252.mjs';

export async function checkHeroReceipt({page,l,id,tap,add},dir,theme,width,height){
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
  assert.equal((await read()).state.slots[1],2);
  const first=await add(1,'Ворон');
  assert.ok(first);
  await mark('reaction');await counts('1110');
  await tap(nav.locator('[data-page=spells]'));await l('#magic-slot-balances').waitFor();
  const endpoint=origin+'/api/resources/change';
  await page.route(endpoint,async route=>{
   const response=await route.fetch();
   await gate.promise;
   await route.fulfill({response});
  },{times:1});
  await Promise.all([page.waitForRequest(endpoint),tap(l('#magic-slot-balances button[data-resource=slot1]').first())]);
  await tap(nav.locator('[data-page=play]'));
  await l('#toast[data-resource-notice=pending]').waitFor();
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
  const end=await read();
  assert.equal(end.state.slots[1],2);
  assert.equal(end.revision,before.revision+3);
  assert.equal(await id(),first);await counts('1110');
  await tap(l('#play-next-round'));await counts('1111');
  await tap(l('#play-actor-prev'));await counts('1111');
  console.log(theme,width,height,'OK');
 }finally{gate.resolve();await page.close()}
}
