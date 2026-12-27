import assert from 'node:assert/strict';
import {join} from 'node:path';
import {frame} from './summon-viewport-252.mjs';

export async function checkUndoNavigation({page,l,id,tap,add},dir,theme,width,height,expire){
 const workspace=async()=>await (await fetch(new URL('/api/workspace',page.url()))).json();
 const focused=target=>target.evaluate(el=>el===document.activeElement&&el.matches(':focus-visible'));
 try{
  await page.setViewportSize({width,height});await frame(page);
  await tap(l('#play-battle-toggle'));
  const actor=await add(1,'Ворон');
  assert.ok(actor);
  const before=await workspace();
  await tap(l('.bottomnav [data-page=spells]'));
  await tap(l('#magic-slot-balances button[data-resource=slot1]').first());
  await l('#sync-status[data-state=ready]').waitFor();
  await tap(l('.bottomnav [data-page=play]'));
  const undo=l('#toast.show #undo');
  const library=l('.bottomnav [data-page=library]');
  for(let n=0;n<40&&!await focused(library);n++)await page.keyboard.press('Tab');
  assert.ok(await focused(library));
  await page.keyboard.press('Tab');await frame(page);
  assert.ok(await focused(undo));
  await page.setViewportSize({width:height,height:width});await frame(page);
  assert.ok(await focused(undo));
  assert.equal(await library.isVisible(),false);
  if(expire)await undo.waitFor({state:'hidden',timeout:14000});
  else await page.keyboard.press('Enter');
  await l('#sync-status[data-state=ready]').waitFor();await frame(page);
  const item=l('.sidebar nav [data-page=library]');
  assert.ok(await focused(item),'focus returns to the visible library shortcut');
  await item.tap({trial:true,timeout:1500});
  assert.equal(await id(),actor);
  assert.equal(await l('.sidebar nav [aria-current=page]').getAttribute('data-page'),'play');
  const after=await workspace();
  assert.equal(after.state.slots[1],before.state.slots[1]-(expire?1:0));
  assert.equal(after.revision,before.revision+(expire?1:2));
  await page.screenshot({path:join(dir,theme+'-'+width+(expire?'-expiry':'-enter')+'.png')});
  // The session card returns at 720px. A scrollbar here can narrow
  // Quick Access enough to wrap it and scroll its first line away.
  if(height===1133){
   for(const h of [719,720,721,744,752,768,775,776,820]){
    await page.setViewportSize({width:height,height:h});await frame(page);
    const layout=await item.evaluate(button=>{
     const nav=button.closest('nav');
     const buttons=[...nav.querySelectorAll('button')].filter(el=>el.offsetHeight);
     return {overflow:nav.scrollHeight-nav.clientHeight,scroll:nav.scrollTop,
      smallest:Math.min(...buttons.map(el=>el.offsetHeight)),count:buttons.length};
    });
    assert.equal(layout.overflow,0,'navigation overflow at '+h);
    assert.equal(layout.scroll,0);
    assert.equal(layout.count,9);
    assert.ok(layout.smallest>=44);
    assert.ok(await focused(item));
   }
  }
  console.log(theme,width,height,expire?'expiry':'Enter','OK');
 }finally{await page.close()}
}
