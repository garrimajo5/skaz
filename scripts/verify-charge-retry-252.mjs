import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve,join} from 'node:path';
import {mkdirSync} from 'node:fs';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';

const [pkg,dir,...flags]=process.argv.slice(2);
const mode=flags.includes('--large-type')?'--large-type':'';
const scenarios=flags.filter(flag=>flag!=='--large-type');
const [scenario]=scenarios;
const historyUndo=scenario==='--history-undo';
const readNext=scenario==='--read-next';
const searchRoutes={
 '--people-search':{field:'#campaign-query',destination:'[data-campaign-people-shortcut]'},
 '--catalog-search':{field:'#catalog-search input[name=q]',destination:'[data-page=library]'},
 '--quest-search':{field:'#personal-quest-search input[name=q]',destination:'[data-page=quests]'},
};
const searchRoute=searchRoutes[scenario];
const leave=scenario==='--leave'||Boolean(searchRoute);
const nextItem=scenario==='--next-item';
const repeated=Boolean(scenario)&&!nextItem;
if(!pkg||!dir||scenarios.length>1||scenarios.some(flag=>!['--repeat','--history-undo','--read-next','--next-item','--leave',...Object.keys(searchRoutes)].includes(flag)))throw new Error('Usage: node scripts/verify-charge-retry-252.mjs PLAYWRIGHT_PACKAGE REPORT_DIR [--large-type] [--repeat | --history-undo | --read-next | --next-item | --leave | --people-search | --catalog-search | --quest-search]');
const {chromium}=createRequire(resolve(pkg))('playwright');
const origin='http://127.0.0.1:4337';
const fixture=createQuickAccessFixture({chargedItem:true,campaignPeople:leave,extraItems:nextItem?['srd51:2014:item:staff-of-fire']:[]});
const frame=page=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
const engine=process.env.SKAZ_QA_ENGINE?{executablePath:process.env.SKAZ_QA_ENGINE}:{channel:'msedge'};
const browser=await chromium.launch({...engine,ignoreDefaultArgs:['--hide-scrollbars'],args:mode?['--blink-settings=minimumFontSize=24']:[]});
try{
 await new Promise((ok,fail)=>{fixture.server.once('error',fail);fixture.server.listen(4337,'127.0.0.1',ok)});
 mkdirSync(dir,{recursive:true});
 const page=await browser.newPage({hasTouch:true,viewport:{width:390,height:844}});
 page.setDefaultTimeout(5000);
 await page.goto(origin+'/#play');
 await page.locator('#sync-status[data-state=ready]').waitFor();

 const action=page.locator('[data-play-charges]').first();
 const edit=page.locator('#inventory-page [data-inventory-charges]').first();
 const amount=page.locator('#charges-amount');
 const submit=page.locator('#charges-form [type=submit]');
 const focused=locator=>locator.evaluate(el=>el===document.activeElement);
 const balance=async()=> (await (await fetch(origin+'/api/inventory')).json()).entries
  .find(item=>item.catalogId==='srd51:2014:item:wand-of-secrets').chargeCounts?.[0]??null;
 const goPlay=async()=>{
  await page.locator('nav:visible [data-page=play]:visible').first().click();
  await action.waitFor();
  await frame(page);
 };
 const check=async label=>{
  await edit.waitFor();
  await frame(page);
  assert.ok(await focused(edit),'focus '+label);
  assert.ok(await edit.evaluate(b=>{
   const r=b.getBoundingClientRect();
   return [r.top+2,r.bottom-2].every(y=>b.contains(document.elementFromPoint(r.left+r.width/2,y)));
  }),'overlap '+label);
 };

 const operation=page.locator('#charges-operation');
 const undo=page.locator('#toast.show #undo');
 await action.click();
 await operation.selectOption('set');
 await amount.fill(repeated?'1':'2');
 const setting=page.waitForResponse(origin+'/api/inventory/charges');
 await submit.tap();
 assert.ok((await setting).ok());
 await page.locator('#sync-status[data-state=ready]').waitFor();
 await check('set');
 await goPlay();
 const commands=[],receipts=[];
 const remaining=repeated?0:1;
 const resume=Promise.withResolvers();
 // In the navigation case the second lost reply belongs to the undo itself.
 const lostReplies=leave?[1,3]:repeated?[1,2]:[1];
 const pausedRequest=readNext||leave?3:2;
 const endpoint=origin+'/api/resources/change';
 await page.route('**/api/resources/change',async route=>{
  const body=route.request().postDataJSON();
  commands.push(body);
  const response=await route.fetch();
  receipts.push(response.status());
  if(repeated&&commands.length===pausedRequest){
   await resume.promise;
  }
  if(lostReplies.includes(commands.length))return route.fulfill({response,body:'{'});
  await route.fulfill({response});
 });
 await action.click();await operation.selectOption('spend');await amount.fill('1');
 const first=page.waitForResponse(endpoint);await submit.tap();await first;await frame(page);
 await page.locator('#sync-status[data-state=problem]').waitFor();
 assert.equal(await balance(),remaining);
 assert.ok(await focused(edit));
 assert.match(await page.locator('#session-menu-trigger').getAttribute('title'),/Ждём ответа · 1/);
 const trigger=page.locator('#session-menu-trigger');
 const state=page.locator('#session-menu-state');
 if(nextItem)await keepNextItem();
 else {
  if(!repeated)await page.setViewportSize({width:320,height:240});
  else if(mode&&!searchRoute){
   await page.setViewportSize({width:320,height:568});
   await page.evaluate(()=>{
    Object.defineProperty(visualViewport,'height',{configurable:true,value:215});
    visualViewport.dispatchEvent(new Event('resize'));
   });
  }
  await frame(page);
  await trigger.tap();
  assert.match(await state.textContent(),/В очереди · 1/);
  await page.screenshot({path:join(dir,'before.png')});
  if(leave)await leaveDuringUndo();
  else if(readNext)await readDuringUndo();
  else await retryCharge();
 }

 async function keepNextItem(){
  await goPlay();
  const staff=page.locator('[data-play-read="item"][data-id="srd51:2014:item:staff-of-fire"]');
  await staff.focus();await frame(page);
  assert.ok(await focused(staff));
  const reply=page.waitForResponse(endpoint);
  await page.evaluate(()=>window.dispatchEvent(new Event('online')));
  assert.equal((await reply).status(),200);
  await page.locator('#sync-status[data-state=ready]').waitFor();await frame(page);
  assert.equal(await balance(),1);
  assert.equal(commands.length,2);
  assert.ok(commands[0].mutationId);
  assert.equal(commands[0].mutationId,commands[1].mutationId);
  assert.ok(await focused(staff),'wand retry moved focus away from the staff');
  console.log('Focus on next item after wand retry passed',mode);
 }

 async function leaveDuringUndo(){
  await page.locator('#sync-history-chip').press('Enter');
  const cancel=page.locator('[data-queued-undo="'+commands[0].mutationId+'"]');
  const people=page.locator('.sidebar nav [data-campaign-people-shortcut]');
  const resize=async(width,height)=>{
   await page.setViewportSize({width,height});
   await frame(page);
  };
  const campaign=page.locator('.bottomnav [data-page=campaign]');
  const search=page.locator(searchRoute?.field??'#campaign-query');
  const keyboard=async height=>{
   await page.evaluate(height=>{
    if(height)Object.defineProperty(visualViewport,'height',{configurable:true,value:height});
    else delete visualViewport.height;
    visualViewport.dispatchEvent(new Event('resize'));
   },height);
   await frame(page);
  };
  const selection=async visible=>{
   assert.deepEqual(await search.evaluate(el=>[el.value,el.selectionStart,el.selectionEnd,el.selectionDirection]),
    ['Вымышленный архив',12,17,'backward']);
   if(!visible)return;
   assert.ok(await focused(search));
   const metrics=await search.evaluate(el=>{
    const r=el.getBoundingClientRect();
    const hit=y=>el.contains(document.elementFromPoint(r.left+r.width/2,y));
    return {top:r.top,bottom:r.bottom,height:visualViewport.height,hit:hit(r.top+2)&&hit(r.bottom-2)};
   });
   assert.ok(metrics.top>=0&&metrics.bottom<=metrics.height&&metrics.hit,JSON.stringify(metrics));
  };
  try{
   const inverse=page.waitForRequest(request=>request.url()===endpoint&&
    request.postDataJSON().targetMutationId===commands[0].mutationId);
   await Promise.all([inverse,cancel.press('Enter')]);
   await page.keyboard.press('Escape');
   await page.locator('#dialog').waitFor({state:'hidden'});
   await resize(1512,982);
   const destination=searchRoute?page.locator('.sidebar nav '+searchRoute.destination):people;
   await destination.press('Enter');
   await search.waitFor();
   if(searchRoute){
    await resize(1180,820);
    await search.fill('Вымышленный архив');
    await search.press('End');
    await search.press('Control+Shift+ArrowLeft');
    await keyboard(360);
    await selection(true);
    await page.screenshot({path:join(dir,'input.png'),clip:{x:0,y:0,width:1180,height:360}});
    await resize(820,1180);
    await selection(true);
    if(scenario!=='--catalog-search'){
     await resize(320,568);
     await keyboard(215);
     await frame(page);
     await selection(true);
     const compact=await search.evaluate(el=>{
      const field=el.getBoundingClientRect();
      const form=el.form.getBoundingClientRect();
      const notice=document.querySelector('#toast').getBoundingClientRect();
      const undo=document.querySelector('#undo');
      const button=undo.getBoundingClientRect();
      const obstacles=['#session-menu-trigger','#campaign-search label > span','#campaign-people-actions button','#personal-quest-search label:first-child'];
      return {
       fullWidth:field.width>=form.width-2,
       canUndo:button.top>=0&&button.bottom<=visualViewport.height&&undo.contains(document.elementFromPoint(button.left+button.width/2,button.top+button.height/2)),
       overlaps:obstacles.filter(selector=>{
        const node=document.querySelector(selector);
        if(!node)return false;
        let r=node.getBoundingClientRect();
        if(node.matches('label')){
         // The quest label also wraps its input. Measure only its caption.
         const range=document.createRange();
         range.selectNodeContents(node.firstChild);
         r=range.getBoundingClientRect();
        }
        return r?.width&&notice.left<r.right&&notice.right>r.left&&notice.top<r.bottom&&notice.bottom>r.top;
       }),
      };
     });
     await page.screenshot({path:join(dir,'narrow.png'),clip:{x:0,y:0,width:320,height:215}});
     assert.deepEqual(compact,{fullWidth:true,canUndo:true,overlaps:[]});
     for(const width of [320,390]){
      await resize(width,568);
      const hops=scenario==='--quest-search'?2:1;
      for(const key of ['Tab','Shift+Tab']){
       for(let hop=1;hop<=hops;hop++){
        await page.keyboard.press(key);
        await frame(page);
        const expected=hop<hops?'SELECT':key==='Tab'?'BUTTON':'INPUT';
        const control=await search.evaluate(input=>{
         const el=document.activeElement, r=el.getBoundingClientRect();
         return [el.tagName,el.form===input.form,r.top>=0&&r.bottom<=visualViewport.height,
          el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2))];
        });
        assert.deepEqual(control,[expected,true,true,true],scenario+' '+width+' '+key+' '+hop);
       }
      }
      // Keyboard re-entry may select the whole input. Restore the test selection explicitly.
      assert.equal(await search.inputValue(),'Вымышленный архив');
      await search.press('End');
      await search.press('Control+Shift+ArrowLeft');
      await selection(true);
     }
     await keyboard(360);
    }
    await resize(390,844);
   }else{
    await people.focus();
    await resize(1180,820);
    assert.ok(await focused(page.locator('.sidebar nav [data-page=campaign]')));
    await resize(820,1180);
    assert.ok(await focused(campaign));
   }
  }finally{resume.resolve();}
  await page.locator('#sync-status[data-state=problem]').waitFor();
  await frame(page);
  if(searchRoute){
   await selection(true);
   if(mode&&scenario==='--catalog-search'){
    await page.evaluate(()=>window.scrollBy(0,800));
    await frame(page);
    const y=await page.evaluate(()=>window.scrollY);
    assert.ok(await search.evaluate(el=>el.getBoundingClientRect().bottom<0));
    await keyboard(330);
    await page.evaluate(()=>visualViewport.dispatchEvent(new Event('scroll')));
    await frame(page);
    assert.equal(await page.evaluate(()=>window.scrollY),y);
    await selection(false);
   }
   await keyboard(null);
   assert.equal(await search.evaluate(el=>el.closest('section').style.paddingBlockEnd),'');
  }else{
   assert.ok(await focused(campaign));
   await resize(1512,982);
   assert.ok(await focused(people));
  }
  assert.equal(await balance(),1);
  assert.equal(commands[2].targetMutationId,commands[0].mutationId);
  await trigger.press('Enter');
  await page.locator('#sync-history-chip').press('Enter');
  const queued=page.locator('[data-history-entry="queued:'+commands[2].mutationId+'"]');
  await queued.waitFor();
  assert.match(await queued.innerText(),/Отмена · .*0 → 1/);
  assert.match(await queued.innerText(),/Ждёт подтверждения сервера/);
  assert.match(await queued.innerText(),/Повторная отмена недоступна/);
  assert.equal(await queued.locator('button').count(),0);
  await page.screenshot({path:join(dir,'history.png')});
  await page.keyboard.press('Escape');
  await trigger.press('Enter');
  await page.locator('#resource-send').press('Enter');
  await page.locator('#sync-status[data-state=ready]').waitFor();
  assert.deepEqual(commands.map(c=>c.delta),[-1,-1,1,1]);
  assert.deepEqual(commands[0],commands[1]);
  assert.deepEqual(commands[2],commands[3]);
  assert.equal(await balance(),1);
  assert.deepEqual(receipts,[200,200,200,200]);
  if(searchRoute){
   await page.keyboard.press('Escape');
   await resize(568,320);
   await selection(false);
   await search.focus();
   await page.keyboard.type('X');
   assert.equal(await search.inputValue(),'Вымышленный X');
  }else{
   assert.equal(await people.getAttribute('aria-current'),'page');
   assert.equal(await page.locator('.campaign-sections [aria-current=page]').getAttribute('data-target'),'people');
  }
  console.log('Navigation during undo passed',mode);
 }

 async function readDuringUndo(){
  await page.keyboard.press('Escape');
  const size=page.viewportSize();
  await goPlay();
  const slot=page.locator('#quick-resource-list button[data-resource=slot1][data-delta="-1"]').last();
  const second=page.waitForResponse(endpoint);
  await slot.tap();
  await second;
  await page.locator('#sync-status[data-state=problem]').waitFor();
  await trigger.press('Enter');
  await page.locator('#sync-history-chip').press('Enter');
  const cancel=page.locator('[data-queued-undo="'+commands[0].mutationId+'"]');
  await cancel.waitFor();
  await page.setViewportSize({width:size.height,height:size.width});
  await frame(page);
  const rows=page.locator('[data-history-entry^="queued:"]');
  assert.equal(await rows.count(),2);
  const other=(await rows.nth(1).getAttribute('data-history-entry')).slice(7);
  try{
   await Promise.all([page.waitForRequest(endpoint),cancel.press('Enter')]);
   await page.keyboard.press('ArrowDown');
   assert.ok(await focused(rows.nth(1)));
  }finally{resume.resolve();}
  await page.locator('#sync-status[data-state=ready]').waitFor();
  const selected=page.locator('[data-history-entry="saved:'+other+'"]');
  await selected.waitFor();await frame(page);
  assert.ok(await focused(selected));
  await page.screenshot({path:join(dir,'after.png')});
  assert.ok(await selected.evaluate(row=>{
   const heading=row.querySelector('strong').getBoundingClientRect();
   const bounds=row.closest('dialog').getBoundingClientRect();
   return heading.top>=bounds.top-1&&heading.bottom<=Math.min(bounds.bottom,visualViewport.height)+1;
  }),'selected charge history heading clipped');
  assert.deepEqual(commands.map(c=>c.delta),[-1,-1,-1,-1,1]);
  assert.deepEqual(commands[0],commands[1]);
  assert.deepEqual(commands[0],commands[2]);
  assert.equal(commands[3].mutationId,other);
  assert.equal(commands[4].targetMutationId,commands[0].mutationId);
  assert.equal(await balance(),1);
  await page.keyboard.press('Tab');
  assert.ok(await focused(selected.locator('button')),'Tab to selected slot action');
  await frame(page);
  await page.screenshot({path:join(dir,'action.png')});
  assert.ok(await selected.locator('button').evaluate(el=>{
   const rect=el.getBoundingClientRect();
   const panel=el.closest('dialog').getBoundingClientRect();
   return rect.top>=panel.top-1&&rect.bottom<=Math.min(panel.bottom,visualViewport.height)+1&&
    el.contains(document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2));
  }),'selected slot action clipped');
  await page.keyboard.press('Escape');
  await page.locator('#dialog').waitFor({state:'hidden'});
  assert.ok(await focused(trigger));
  console.log('History selection during undo passed',mode);
 }

 async function retryCharge(){
  // A lost response must not make one expenditure look like two in history.
  const checkHistory=async (pending,restore=false)=>{
   const id=commands[0].mutationId;
   const entry=kind=>page.locator('[data-history-entry="'+kind+':'+id+'"]');
   const current=entry(pending?'queued':'saved');
   const verify=async()=>{
    await current.waitFor();
    assert.equal(await current.count(),1);
    assert.equal(await entry(pending?'saved':'queued').count(),0);
    assert.match(await current.innerText(),/Палочка секретов/);
    assert.match(await current.innerText(),/1 → 0/);
   };
   await page.locator('#sync-history-chip').press('Enter');
   await verify();
   if(pending){
    const size=page.viewportSize();
    await page.setViewportSize({width:size.height,height:size.width});
    const previous=await page.locator('#history-view').elementHandle();
    await page.locator('#history-refresh').press('Enter');
    await previous.waitForElementState('hidden');
    await previous.dispose();
    await verify();
    if(restore){
     const cancel=page.locator('[data-queued-undo="'+id+'"]');
     await page.keyboard.press('Tab');
     assert.ok(await focused(cancel),'Tab to pending charge');
     await frame(page);
     await page.screenshot({path:join(dir,'history-before.png')});
     await page.keyboard.press('Enter');
     await page.locator('#sync-status[data-state=ready]').waitFor();
     assert.equal(commands.length,4);
     const inverse=commands.at(-1);
     assert.notEqual(inverse.mutationId,id);
     const saved=page.locator('[data-history-entry="saved:'+inverse.mutationId+'"]');
     await saved.waitFor();
     assert.equal(await saved.count(),1);
     assert.match(await saved.innerText(),/0 → 1/);
     assert.equal(await entry('saved').count(),1);
     assert.equal(await balance(),1);
     assert.equal(await saved.locator('button').count(),0);
     assert.equal(await entry('saved').locator('button').count(),0);
     assert.equal(await current.count(),0);
     await frame(page);
     await page.screenshot({path:join(dir,'history-after.png')});
     assert.ok(await focused(saved),'focus on confirmed reversal');
     assert.ok(await saved.evaluate(row=>{
      const title=row.querySelector('strong').getBoundingClientRect();
      const panel=row.closest('dialog').getBoundingClientRect();
      return title.top>=panel.top-1&&title.bottom<=Math.min(panel.bottom,visualViewport.height)+1;
     }),'reversal heading outside dialog');
     await page.keyboard.press('ArrowDown');
     assert.ok(await focused(entry('saved')));
     await page.keyboard.press('ArrowUp');
     assert.ok(await focused(saved));
    }
    await page.setViewportSize(size);
    await frame(page);
   }
   await page.keyboard.press('Escape');
   await page.locator('#dialog').waitFor({state:'hidden'});
   assert.ok(await focused(trigger));
  };
  if(repeated){
   await checkHistory(true);
   await trigger.press('Enter');
   const button=page.locator('#resource-send');
   const top=async()=>{
    await frame(page);
    assert.ok(await focused(button));
    return button.evaluate(el=>{
     const rect=el.getBoundingClientRect();
     if(rect.top<0||rect.bottom>visualViewport.height||!el.contains(document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2)))
      throw Error('Кнопка повтора перекрыта');
     return rect.top;
    });
   };
   await page.keyboard.press('Tab');
   const before=await top();
   const failed=page.waitForResponse(endpoint);
   try{
    await Promise.all([page.waitForRequest(endpoint),page.keyboard.press('Enter')]);
    assert.equal(await button.getAttribute('aria-disabled'),'true');
    assert.ok(Math.abs(await top()-before)<=1,'moved during retry');
    await page.screenshot({path:join(dir,'sending.png')});
   }finally{resume.resolve();}
   await failed;
   await page.locator('#resource-send:not([aria-disabled=true])').waitFor();
   assert.ok(Math.abs(await top()-before)<=1,'moved after retry');
   assert.equal(await balance(),remaining);
   await page.screenshot({path:join(dir,'second-failure.png')});
   if(historyUndo)await checkHistory(true,true);
   else await page.keyboard.press('Enter');
  }else await page.locator('#resource-send').tap();
  await page.locator('#sync-status[data-state=ready]').waitFor();
  await frame(page);
  if(!historyUndo){
   assert.equal(await balance(),remaining);
   assert.ok(await focused(trigger));
   assert.ok(await state.evaluate(el=>{
    const r=el.getBoundingClientRect();
    return el.contains(document.elementFromPoint(r.left+8,r.top+12));
   }),'confirmation hidden');
   await page.screenshot({path:join(dir,'after.png')});
   if(repeated)await checkHistory(false);
   const restoring=page.waitForResponse(endpoint);
   await undo.tap();
   assert.ok((await restoring).ok());
   await page.locator('#sync-status[data-state=ready]').waitFor();
  }
  assert.deepEqual(receipts,repeated?[200,200,200,200]:[200,200,200]);
  for(const retry of commands.slice(1,-1))assert.deepEqual(retry,commands[0]);
  assert.ok(commands[0].mutationId);
  assert.equal(commands.at(-1).targetMutationId,commands[0].mutationId);
  assert.deepEqual(commands.map(c=>c.delta),repeated?[-1,-1,-1,1]:[-1,-1,1]);
  if(!historyUndo)assert.match(await page.locator('#toast.show .undo-detail').textContent(),repeated?/заряды 0 → 1/:/заряды 1 → 2/);
  await page.reload();
  await page.locator('#sync-status[data-state=ready]').waitFor();
  assert.equal(await balance(),remaining+1);
  if(historyUndo){
   await trigger.press('Enter');
   await page.locator('#sync-history-chip').press('Enter');
   await page.locator('#history-view').waitFor();
   assert.equal(await page.locator('[data-history-entry^="queued:"]').count(),0);
   for(const [command,delta] of [[commands[0],'1 → 0'],[commands.at(-1),'0 → 1']]){
    const row=page.locator('[data-history-entry="saved:'+command.mutationId+'"]');
    assert.equal(await row.count(),1);
    assert.ok((await row.innerText()).includes(delta));
    assert.equal(await row.locator('button').count(),0);
   }
   await page.keyboard.press('Escape');
  }
  console.log('Charge retry and undo passed',...flags);
 }
}finally{
 await browser.close();
 if(fixture.server.listening)await fixture.stop();
}
