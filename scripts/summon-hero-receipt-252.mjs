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

// A delayed spend must not move the caret or hide the book filter behind the hero's check.
export async function checkBookSearch({page,l,tap},theme,width,height){
 const origin=new URL(page.url()).origin;
 const read=async()=>await (await fetch(origin+'/api/workspace?include=inventory')).json();
 const gate=Promise.withResolvers(),remove=origin+'/api/inventory/remove';
 const field=l('#personal-spell-search input[name=q]');
 const ready=async()=>{await l('#sync-status[data-state=ready]').waitFor();await frame(page)};
 const visible=async()=>{
  await frame(page);
  assert.ok(await field.evaluate(el=>{
   const r=el.getBoundingClientRect();
   return el===document.activeElement&&[r.top+5,r.bottom-5].every(y=>
    document.elementFromPoint(r.left+32,y)===el);
  }),theme+' '+width+' book search hidden or blurred');
 };
 try{
  await page.setViewportSize({width,height});await frame(page);
  const before=await read();
  const fold=l('.concentration-fold[aria-expanded=true]');
  if(await fold.isVisible())await tap(fold);
  await page.route(remove,async route=>{
   const response=await route.fetch();
   await gate.promise;
   await route.fulfill({response});await response.dispose();
  },{times:1});
  await Promise.all([page.waitForRequest(remove),tap(l('[data-play-spend$=":potion-of-cloud-giant-strength"]'))]);
  await tap(l('nav:visible [data-page=spells]:visible').first());
  const summary=l('.book-filters summary');
  if(!await field.isVisible())await summary.press('Enter');
  await summary.focus();await page.keyboard.press('Tab');
  await visible();
  await page.keyboard.insertText('Луч ода');
  await field.evaluate(el=>el.setSelectionRange(4,4));
  const original=await field.elementHandle();
  gate.resolve();
  const undo=l('#toast.show #undo');
  await undo.waitFor();await ready();await visible();
  assert.ok(await original.evaluate(el=>el===document.activeElement&&el.selectionStart===4));
  await page.keyboard.insertText('хол');
  for(const size of [{width:height,height:width},{width,height}]){
   await page.setViewportSize(size);await frame(page);await visible();
  }
  await tap(undo);await ready();
  assert.equal(await field.inputValue(),'Луч холода');
  const end=await read();
  assert.equal(end.revision,before.revision+2);
  assert.deepEqual(end.inventory,before.inventory);
  assert.deepEqual(end.state,before.state);
  console.log(theme,width,height,'book search and pending check OK');
 }finally{
  gate.resolve();
  await page.unrouteAll({behavior:'wait'});
  await page.close();
 }
}

export async function checkItemReceipt({page,l,id,tap,add},dir,theme,width,height,longName=false){
 const origin=new URL(page.url()).origin;
 const read=async()=>await (await fetch(origin+'/api/workspace?include=inventory')).json();
 const ready=async()=>{await l('#sync-status[data-state=ready]').waitFor();await frame(page)};
 const actor=l('#play-actor-next'),hero=l('#play-actor-prev');
 const toast=l('#toast.show'),undo=toast.locator('#undo');
 const item='srd51:2014:item:potion-of-cloud-giant-strength';
 const name='Зелье силы облачного великана';
 try{
  await page.setViewportSize({width,height});await frame(page);
  const fold=l('.concentration-fold');
  if(await fold.isVisible())await tap(fold);
  await tap(l('#play-battle-toggle'));
  const summon=await add(1,longName?'Ворон Северного перевала и Лунного леса':'Ворон');
  assert.ok(summon);
  await tap(hero);
  const before=await read();
  await tap(l('[data-play-spend="'+item+'"]'));
  await undo.waitFor();await ready();
  assert.equal(await undo.getAttribute('aria-label'),'Отменить списание: '+name);
  assert.deepEqual((await read()).inventory,before.inventory.filter(row=>row.catalogId!==item));
  const button=await undo.elementHandle();
  const checkOwner=async()=>{
   assert.equal(await id(),summon);
   assert.ok(await button.evaluate(el=>el===document.querySelector('#undo')));
   assert.equal(await undo.getAttribute('aria-label'),'Отменить списание у героя: '+name);
   assert.ok(await toast.evaluate(el=>{
    const owner=el.querySelector('[data-resource-owner]');
    const r=owner.getBoundingClientRect();
    const b=el.getBoundingClientRect();
    // Passive text deliberately ignores pointer events. Hit-test only the button.
    const action=el.querySelector('#undo'),a=action.getBoundingClientRect();
    const clear=x=>!x.width||!x.height||b.right<=x.left+1||b.left>=x.right-1||b.bottom<=x.top+1||b.top>=x.bottom-1;
    // Inline glyphs can extend beyond line-height. The enclosing toast must contain them.
    // A translated 44px button can measure 43.999985 in Chromium.
    return action.offsetWidth>=44&&action.offsetHeight>=44&&a.width>=43.999&&a.height>=43.999&&
     owner.textContent==='Герой'&&r.width>0&&owner.parentElement.clientWidth>1&&
     r.left>=b.left-1&&r.right<=b.right+1&&r.top>=b.top-1&&r.bottom<=b.bottom+1&&
     r.top>=0&&r.bottom<=innerHeight&&
     action.contains(document.elementFromPoint(a.left+a.width/2,a.top+a.height/2))&&
     [...document.querySelectorAll('.play-hero-band > *, .play-actor-tools button, .concentration-question button, #play-remove-active-summon')].every(node=>{
      if(!node.matches('.play-hero-name'))return clear(node.getBoundingClientRect());
      const text=document.createTreeWalker(node,NodeFilter.SHOW_TEXT);
      const range=document.createRange();
      while(text.nextNode()){
       range.selectNodeContents(text.currentNode);
       const clip=text.currentNode.parentElement.closest('strong')?.getBoundingClientRect();
       if(![...range.getClientRects()].every(r=>(clip&&r.top>=clip.bottom)||clear(r)))return false;
      }
      return clear(node.querySelector('.play-hero-initial').getBoundingClientRect());
     });
   }),theme+' '+width+' visible hero label and unobstructed summon');
  };
  // A clamped name still produces invisible Range rectangles below the second line.
  const checkCompact=async()=>{
   assert.ok(await toast.evaluate(el=>{
    const p=el.firstElementChild,b=el.getBoundingClientRect();
    const clear=node=>{
     const x=node.getBoundingClientRect();
     return !x.width||!x.height||b.right<=x.left+1||b.left>=x.right-1||b.bottom<=x.top+1||b.top>=x.bottom-1;
    };
    return p.clientHeight>1&&p.scrollHeight<=p.clientHeight+1&&p.scrollWidth<=p.clientWidth+1&&
     [...document.querySelectorAll('.play-heading .play-session > span, .play-hp-summary, .play-armor-summary, .concentration-question, .play-hero-name small')].every(clear);
   }),theme+' '+width+' readable amount and clear session, status and check');
  };
  await tap(actor);await checkOwner();
  if(longName)await checkCompact();
  await page.screenshot({path:join(dir,theme+'-'+width+'-item.png')});
  await tap(hero);
  assert.equal(await undo.getAttribute('aria-label'),'Отменить списание: '+name);
  await tap(actor);
  await page.setViewportSize({width:height,height:width});await frame(page);await frame(page);
  await checkOwner();
  if(longName){
   await page.setViewportSize({width,height});
   await frame(page);await frame(page);
   await checkCompact();
  }
  await tap(undo);await ready();
  if(longName){
   await checkCompact();
   await page.screenshot({path:join(dir,theme+'-'+width+'-returned.png')});
   await page.setViewportSize({width:320,height:568});
   await frame(page);await frame(page);
   await checkCompact();
   await page.setViewportSize({width,height});
   await frame(page);
  }
  assert.equal(await id(),summon);
  assert.equal(await toast.locator('[data-resource-owner]').textContent(),'Герой');
  assert.equal(await toast.locator('.undo-detail').textContent(),'Возвращено: '+name);
  const end=await read();
  assert.equal(end.revision,before.revision+2);
  assert.deepEqual(end.inventory,before.inventory);
  assert.deepEqual(end.state,before.state);
  // Rotation can expose the expanded concentration prompt above the actor controls.
  if(await l('.concentration-fold[aria-expanded=true]').isVisible())await tap(fold);
  // A delayed reply may land on the character sheet. Its passive label must not need scrolling.
  await tap(hero);
  const gate=Promise.withResolvers(),remove=origin+'/api/inventory/remove';
  await page.route(remove,async route=>{
   const response=await route.fetch();
   await gate.promise;
   await route.fulfill({response});
   await response.dispose();
  },{times:1});
  try{
   await Promise.all([page.waitForRequest(remove),tap(l('[data-play-spend$=":potion-of-storm-giant-strength"]'))]);
   await tap(l('nav:visible [data-page=hero]:visible').first());
  }finally{gate.resolve()}
  await undo.waitFor();await ready();
  assert.equal(await undo.getAttribute('aria-label'),'Отменить списание: Зелье силы штормового великана');
  assert.ok(await toast.evaluate(el=>{
   const label=el.firstElementChild;
   return label.clientWidth<=1||label.scrollHeight<=label.clientHeight+1&&label.scrollWidth<=label.clientWidth+1;
  }),'passive item label clipped on sheet');
  await tap(undo);await ready();
  assert.equal(await l('body').getAttribute('data-page'),'hero');
  assert.deepEqual((await read()).inventory,before.inventory);
  console.log(theme,width,height,'item receipt OK');
 }finally{await page.close()}
}
