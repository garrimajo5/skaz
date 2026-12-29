import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve,join} from 'node:path';
import {mkdirSync} from 'node:fs';
import {frame,resizeVisibleArea,assertEditorFocus} from './summon-viewport-252.mjs';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';

const [pkg,dir,mode='']=process.argv.slice(2);
if(!pkg||!dir||mode&&mode!=='--large-type')throw new Error('Usage: node scripts/verify-charge-return-252.mjs PLAYWRIGHT_PACKAGE REPORT_DIR [--large-type]');
const {chromium}=createRequire(resolve(pkg))('playwright');
const origin='http://127.0.0.1:4337';
const extraItems=['adamantine-armor','amulet-of-health','animated-shield','armor-of-invulnerability',
 'arrow-catching-shield','bag-of-holding','belt-of-dwarvenkind','belt-of-fire-giant-strength',
 'belt-of-frost-giant-strength'].map(id=>'srd51:2014:item:'+id);
const fixture=createQuickAccessFixture({chargedItem:true,extraItems});
const browser=await chromium.launch({
 ...(process.env.SKAZ_QA_ENGINE?{executablePath:process.env.SKAZ_QA_ENGINE}:{channel:'msedge'}),
 ignoreDefaultArgs:['--hide-scrollbars'],args:mode?['--blink-settings=minimumFontSize=24']:[]
});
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
 await action.click();await amount.fill('2');
 for(const [width,height,visible,offset] of [[320,568,220,4],[568,320,165,25],[820,1180,335,0],[1180,820,245,30]]){
  await page.setViewportSize({width,height});await frame(page);
  await resizeVisibleArea(page,visible,offset);
  await assertEditorFocus(amount);
  for(const [key,id] of [['Shift+Tab','operation'],['Shift+Tab','unit'],['Tab','operation'],['Tab','amount']]){
   await page.keyboard.press(key);await frame(page);
   await assertEditorFocus(page.locator('#charges-'+id));
  }
  assert.equal(await amount.inputValue(),'2');
 }
 await resizeVisibleArea(page,null,null);
 await edit.waitFor();
 await page.keyboard.press('Escape');await check('keyboard');
 assert.equal(await balance(),null);
 await goPlay();
 for(const [w,h] of [[390,844],[820,1180],[1180,820],[844,390],[320,240]]){
  await action.click();await amount.fill('2');
  await page.setViewportSize({width:w,height:h});await frame(page);
  assert.equal(await amount.inputValue(),'2');
  assert.ok(await focused(amount));
  await edit.waitFor();
  await page.keyboard.press('Escape');await check(w);
  assert.equal(await balance(),null);
  await page.screenshot({path:join(dir,'return-'+w+'.png')});
  await goPlay();
 }
 await page.setViewportSize({width:390,height:844});
 for(const move of [false,true]){
  let release;
  const held=new Promise(r=>release=r);
  await page.route('**/api/inventory',async route=>{
   const response=await route.fetch();
   await held;
   await route.fulfill({response});
  },{times:1});
  const request=page.waitForRequest(origin+'/api/inventory');
  await action.click();await request;await amount.waitFor();
  await page.keyboard.press('Escape');await frame(page);
  assert.ok(await focused(page.locator('#inventory-page')));
  if(move)await page.keyboard.press('Tab');
  const before=await page.evaluateHandle(()=>document.activeElement);
  release();await edit.waitFor();await frame(page);
  if(move)assert.ok(await before.evaluate(el=>el===document.activeElement&&el.id!=='inventory-page'));
  else await check('slow');
  await before.dispose();
  await goPlay();
 }
 // Keep an explicit filter even if it hides this wand.
 await page.locator('.bottomnav [data-page=inventory]').click();
 const search=page.locator('#inventory-query');
 await search.fill('зелье');await search.press('Enter');
 await edit.waitFor({state:'hidden'});await goPlay();
 await action.click();await amount.waitFor();await search.waitFor({state:'attached'});
 await page.keyboard.press('Escape');await frame(page);
 assert.ok(await focused(page.locator('#inventory-reset')));
 assert.equal(await search.inputValue(),'зелье');
 await page.locator('#inventory-reset').click();await edit.waitFor();await goPlay();
 // Only pad GET responses. All commands still address the real fixture wand.
 const padInventory=async route=>{
  const response=await route.fetch(),json=await response.json();
  const potion=json.entries.find(item=>item.catalogId.endsWith(':potion-of-healing'));
  for(let i=0;i<10;i++){
   const item=JSON.parse(JSON.stringify(potion));
   item.catalogId=item.entry.id='qa:potion:'+i;
   item.entry.name.ru='Алая склянка '+i;
   json.entries.push(item);
  }
  await route.fulfill({response,json});
 };
 await page.route('**/api/inventory',padInventory,{times:1});
 await action.click();await amount.waitFor();
 await page.locator('#inventory-next').waitFor({state:'visible'});
 assert.equal(await edit.count(),0);
 await page.keyboard.press('Escape');await check('second page');
 assert.ok(await page.locator('#inventory-prev').isEnabled());
 await page.locator('#inventory-prev').click();
 await goPlay();
 const getWand=async()=> (await (await fetch(origin+'/api/inventory')).json()).entries.find(x=>x.catalogId.endsWith(':wand-of-secrets'));
 const operation=page.locator('#charges-operation');
 const undo=page.locator('#toast.show #undo');
 const send=async(op,n,agreement)=>{
  await action.click();
  await operation.selectOption(op);
  await amount.fill(String(n));
  if(agreement){
   await page.locator('#charges-agreed').check();
   await page.locator('#charges-agreement-note').fill(agreement);
  }
  const ack=page.waitForResponse(origin+(op==='set'?'/api/inventory/charges':'/api/resources/change'));
  await submit.tap();const response=await ack;
  assert.ok(response.ok(),String(response.status()));
  await page.locator('#sync-status[data-state=ready]').waitFor();
  await check(op);
 };
 await send('set',2);
 const withPendingCharge=async run=>{
  let release,request;
  const held=new Promise(resolve=>release=resolve);
  const endpoint=origin+'/api/resources/change';
  const handler=route=>{
   request=held.then(()=>route.continue());
   return request;
  };
  await page.route(endpoint,handler);
  try{
   await edit.click();await operation.selectOption('spend');await amount.fill('1');
   const sent=page.waitForRequest(endpoint);
   await submit.tap();await sent;
   await run(release);
  }finally{
   release();await request;await page.unroute(endpoint,handler);
  }
 };
 // Follow a delayed inventory receipt into the catalogue with the keyboard open.
 await page.setViewportSize({width:320,height:700});await frame(page);
 const queryField=page.locator('#catalog-search input[name=q]');
 await withPendingCharge(async release=>{
  await page.locator('nav:visible [data-page=library]:visible').first().tap();
  await queryField.tap();await queryField.fill('щит');await queryField.press('Shift+ArrowLeft');
  await resizeVisibleArea(page,364,48);
  release();await page.locator('#sync-status[data-state=ready]').waitFor();await frame(page);
  assert.equal(await balance(),1);
  await page.setViewportSize({width:700,height:320});await frame(page);
  await resizeVisibleArea(page,186,48);
  await page.screenshot({path:join(dir,'catalog-charge-rotation.png'),clip:{x:0,y:48,width:685,height:186}});
  await assertEditorFocus(queryField);
  assert.deepEqual(await queryField.evaluate(el=>[el.selectionStart,el.selectionEnd]),[2,3]);
  await page.keyboard.insertText('п');
 });
 const restoredCharge=page.waitForResponse(origin+'/api/resources/change');
 await undo.tap();assert.ok((await restoredCharge).ok());
 await page.locator('#sync-status[data-state=ready]').waitFor();
 assert.equal(await balance(),2);assert.equal(await queryField.inputValue(),'щип');
 await resizeVisibleArea(page,null,null);
 await page.locator('nav:visible [data-page=inventory]:visible').first().tap();
 await edit.waitFor();
 console.log('catalogue query and undo after rotation OK');
 // The user can filter inventory while a resource receipt is still on the way.
 const pendingFilter=async(width,height)=>{
  await page.setViewportSize({width,height});await frame(page);
  const endpoint=origin+'/api/resources/change';
  await withPendingCharge(async release=>{
   const field=await search.elementHandle();
   await search.fill('зел');
   await search.evaluate(el=>el.scrollIntoView({block:'center'}));await frame(page);
   const top=await search.evaluate(el=>el.getBoundingClientRect().top);
   await search.press('Enter');await frame(page);
   assert.ok(await field.evaluate(el=>el.isConnected&&el===document.activeElement),'native field replaced');
   assert.equal(await search.evaluate(el=>el.selectionStart),3);
   const delta=(await search.evaluate(el=>el.getBoundingClientRect().top))-top;
   assert.ok(Math.abs(delta)<=1,'search moved '+delta);
   await page.keyboard.insertText('ь');
   assert.equal(await search.inputValue(),'зель');
   await search.press('Shift+ArrowLeft');
   const selection=()=>search.evaluate(el=>[el.selectionStart,el.selectionEnd,el.selectionDirection]);
   const selected=await selection();
   assert.deepEqual(selected.slice(0,2),[3,4]);
   await search.press('Enter');await frame(page);
   assert.deepEqual(await selection(),selected);
   await edit.waitFor({state:'hidden'});
   release();await page.locator('#sync-status[data-state=ready]').waitFor();await frame(page);
   assert.deepEqual(await selection(),selected);
   assert.ok(await focused(search));assert.equal(await balance(),1);
   await page.keyboard.insertText('ье');
   assert.equal(await search.inputValue(),'зелье');
   await page.screenshot({path:join(dir,'query-'+width+'.png')});
   if(width===320){
    for(const [w,h] of [[390,844],[320,700],[412,915],[844,390]]){
     await page.setViewportSize({width:w,height:h});await frame(page);
     // Start each orientation with enough rows to scroll to the same field.
     await search.fill('');await search.press('Enter');await frame(page);
     await search.evaluate(el=>window.scrollBy(0,el.getBoundingClientRect().top-64));await frame(page);
     let previous;
     for(const [query,empty] of [['зелье',false],['ледник',true]]){
      await search.fill(query);await search.press('Enter');await frame(page);
      assert.equal(await page.locator('.inventory-grid [role="status"]').isVisible(),empty);
      assert.ok(await focused(search));
      const box=await undo.boundingBox();
      assert.ok(box&&box.width>=44&&box.height>=44,'Undo touch target at '+w);
      if(previous)for(const key of ['x','y','width','height']){
       assert.ok(Math.abs(box[key]-previous[key])<=1,'Undo moved at '+w+' on '+key);
      }
      previous=box;
      const blocked=await undo.evaluate((button,isEmpty)=>{
       const toast=button.closest('#toast').getBoundingClientRect(),b=button.getBoundingClientRect();
       if(!button.contains(document.elementFromPoint(b.left+b.width/2,b.top+b.height/2)))return 'undo';
       const label=document.querySelector('label[for="inventory-query"]').getBoundingClientRect();
       // The input can be clear while Undo hides part of the text above it.
       for(const field of document.querySelectorAll('.inventory-search label')){
        const range=document.createRange();
        range.selectNodeContents(field.firstChild);
        for(const line of range.getClientRects()){
         if(line.top<toast.bottom&&toast.top<line.bottom&&line.left<toast.right&&toast.left<line.right)return field.textContent.trim().slice(0,20);
        }
       }
       const crest=document.querySelector('#session-menu-trigger').getBoundingClientRect();
       if(label.left<crest.right&&label.top<crest.bottom)return 'crest';
       const targets=['#inventory-query','#inventory-attunement','#inventory-reset','.inventory-search + p','#inventory-results > p'];
       if(isEmpty)targets.push('.inventory-grid [role="status"]');
       return targets.find(selector=>{
        const node=document.querySelector(selector);
        const r=node.getBoundingClientRect();
        return r.top<toast.bottom&&toast.top<r.bottom&&r.left<toast.right&&toast.left<r.right;
       });
      },empty);
      assert.equal(blocked,undefined,query+' covered by Undo at '+w+': '+blocked);
      if(w===390&&mode)assert.ok(await undo.evaluate(el=>el.getBoundingClientRect().bottom<=innerHeight/2),'prefer space above results');
      await page.screenshot({path:join(dir,(empty?'empty-':'found-')+w+'.png')});
     }
    }
    await search.fill('зелье');await search.press('Enter');await frame(page);
   }else{
    // Do not scroll the active field into view here. The workspace must
    // preserve selection and leave room for the keyboard after rotation.
    const query=width===1180?'ледник':'зелье';
    await search.fill(query);await search.press('Enter');await frame(page);
    await search.press('Shift+ArrowLeft');
    const beforeTurn=await selection();
    assert.equal(beforeTurn[1]-beforeTurn[0],1);
    for(const [w,h] of [[height,width],[width,height]]){
     await page.setViewportSize({width:w,height:h});await frame(page);
     await resizeVisibleArea(page,w>h?476:614,0);
     await assertEditorFocus(search);
     const receipt=await undo.evaluate(button=>{
      const toast=button.closest('#toast'),text=toast.firstElementChild;
      const compact=toast.classList.contains('slot-notice-short');
      const shown=compact?text.querySelector('.slot-notice-balance'):text;
      const box=shown.getBoundingClientRect();
      return {
       clipped:text.scrollHeight>text.clientHeight+1||text.scrollWidth>text.clientWidth+1,
       visible:box.width>1&&box.height>1&&box.top>=0&&box.bottom<=visualViewport.height,
       value:shown.textContent,
      };
     });
     assert.ok(!receipt.clipped&&receipt.visible,JSON.stringify(receipt));
     assert.match(receipt.value,/2 → 1/);
     const spoken=await page.locator('#toast').ariaSnapshot();
     assert.match(spoken,/Палочка секретов № 1 · заряды 2 → 1 · сохранено/);
     assert.equal(spoken.split('2 → 1').length,2,'announce the transition once');
     assert.match(spoken,/button "Отменить"/);
     assert.deepEqual(await selection(),beforeTurn);
     assert.equal(await search.inputValue(),query);
    }
    await resizeVisibleArea(page,null,null);
    assert.ok(await search.evaluate(el=>!el.closest('#inventory-page').style.paddingBlockEnd));
    await search.fill('зелье');await search.press('Enter');await frame(page);
   }
  });
  const resetFilter=page.locator('#inventory-reset');
  if(width!==320){
   await search.press('Tab');await page.keyboard.press('Tab');await page.keyboard.press('Tab');
   assert.ok(await focused(resetFilter));
   await page.keyboard.press('Tab');assert.ok(await focused(undo));
   await page.keyboard.press('Shift+Tab');assert.ok(await focused(resetFilter));
   await page.keyboard.press('Tab');assert.ok(await focused(undo));
  }
  const restored=page.waitForResponse(endpoint);
  if(width===320)await undo.tap();else await page.keyboard.press('Enter');
  assert.ok((await restored).ok());
  await page.locator('#sync-status[data-state=ready]').waitFor();await frame(page);
  if(width!==320)assert.ok(await focused(resetFilter));
  assert.equal(await balance(),2);assert.equal(await search.inputValue(),'зелье');
  await page.locator('#inventory-reset').click();await edit.waitFor();
  assert.equal(await search.inputValue(),'');
  console.log('pending charge + query, selection and undo OK',width,height);
 };
 for(const [w,h] of [[320,700],[820,1180],[1180,820]])await pendingFilter(w,h);
 await page.setViewportSize({width:390,height:844});await frame(page);
 await search.fill('зелье');await search.press('Enter');
 await edit.waitFor({state:'hidden'});await goPlay();
 await action.click();await operation.selectOption('spend');await amount.fill('1');
 const endpoint=origin+'/api/resources/change';
 const spending=page.waitForResponse(endpoint);
 await submit.tap();assert.ok((await spending).ok());
 await page.locator('#sync-status[data-state=ready]').waitFor();await frame(page);
 const reset=page.locator('#inventory-reset');
 assert.ok(await focused(reset));assert.equal(await balance(),1);
 const checkFilterButton=async(control=reset)=>{
  await frame(page);
  assert.ok(await focused(control));
  assert.ok(await control.evaluate(button=>{
   const rect=button.getBoundingClientRect();
   const toast=document.querySelector('#toast.show')?.getBoundingClientRect();
   const covered=toast&&toast.left<rect.right&&toast.right>rect.left&&toast.top<rect.bottom&&toast.bottom>rect.top;
   return !covered&&button.scrollWidth<=button.clientWidth+1&&[rect.top+2,rect.bottom-2].every(y=>
    button.contains(document.elementFromPoint(rect.left+rect.width/2,y)));
  }),'filter reset hidden');
 };
 await page.setViewportSize({width:320,height:240});await checkFilterButton();
 await page.keyboard.press('Tab');assert.ok(await focused(undo));
 await page.keyboard.press('Shift+Tab');assert.ok(await focused(reset));
 await page.keyboard.press('Tab');assert.ok(await focused(undo));
 const restoring=page.waitForResponse(endpoint);
 await page.keyboard.press('Enter');assert.ok((await restoring).ok());
 await page.locator('#sync-status[data-state=ready]').waitFor();await frame(page);
 assert.ok(await focused(reset));assert.equal(await search.inputValue(),'зелье');
 assert.equal(await balance(),2);assert.equal(await edit.count(),0);
 await checkFilterButton();
 await page.screenshot({path:join(dir,'reset-after-undo.png')});
 await page.keyboard.press('Shift+Tab');
 await checkFilterButton(page.locator('#inventory-search button[type=submit]'));
 await page.keyboard.press('Tab');
 await checkFilterButton();
 // Scrolling away intentionally must not pull the reader back on the next resize.
 await page.evaluate(()=>window.scrollTo(0,0));await frame(page);
 assert.ok((await reset.boundingBox()).y>240);
 await page.setViewportSize({width:390,height:320});await frame(page);
 assert.equal(await page.evaluate(()=>window.scrollY),0);
 await page.setViewportSize({width:390,height:844});await frame(page);
 await reset.click();await edit.waitFor();await goPlay();
 await send('spend',1);
 await page.locator('#inventory-next').click();
 await edit.waitFor({state:'hidden'});
 await reset.focus();await page.keyboard.press('Tab');
 assert.ok(await undo.isVisible());assert.ok(!await focused(undo),'pagination is not a filter');
 const undoPage=page.waitForResponse(endpoint);
 await undo.tap();assert.ok((await undoPage).ok());
 await page.locator('#sync-status[data-state=ready]').waitFor();
 assert.equal(await balance(),2);
 await page.locator('#inventory-prev').click();
 await goPlay();
 await send('spend',1);
 await page.reload();await edit.waitFor();
 assert.equal(await balance(),1);
 await goPlay();
 for(const [initial,op,n,width,height] of [[2,'spend',2,844,390],[0,'recover',2,820,1180],[4,'spend',1,320,240]]){
  const note=initial>3?'Дар башни':undefined;
  if(await balance()!==initial){await send('set',initial,note);await goPlay()}
  const before=await getWand();
  if(note)assert.equal(before.chargeAgreements[0].note,note);
  await send(op,n);
  assert.equal(await balance(),op==='spend'?initial-n:initial+n);
  await page.keyboard.press('Tab');
  assert.ok(await focused(undo));
  await page.setViewportSize({width,height});await frame(page);
  await page.screenshot({path:join(dir,'undo-'+width+'.png')});
  assert.ok(await undo.evaluate(el=>{const r=el.getBoundingClientRect();return el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2))}));
  const ack=page.waitForResponse(origin+'/api/resources/change');
  if(note)await undo.tap();else await page.keyboard.press('Enter');
  const response=await ack;assert.ok(response.ok(),String(response.status()));
  await page.locator('#sync-status[data-state=ready]').waitFor();
  await check('undo '+width);
  await page.reload();await edit.waitFor();
  const after=await getWand();
  assert.deepEqual(after.chargeCounts,before.chargeCounts);
  assert.deepEqual(after.chargeAgreements,before.chargeAgreements);
  console.log(initial,op,width,'restored');
  await page.setViewportSize({width:390,height:844});await goPlay();
 }
 await send('set',2);
 const more=page.locator('.inventory-item').filter({has:page.locator('[data-inventory-charges]')}).locator('[data-inventory-delta="1"]');
 const added=page.waitForResponse(origin+'/api/inventory');
 await more.click();await added;await page.locator('#sync-status[data-state=ready]').waitFor();await frame(page);
 await goPlay();
 const unit=page.locator('#charges-unit');
 await action.click();await unit.selectOption('1');await amount.fill('3');
 const ack=page.waitForResponse(origin+'/api/inventory/charges');
 await submit.tap();assert.ok((await ack).ok());await page.locator('#sync-status[data-state=ready]').waitFor();
 await goPlay();
 const before=await getWand();assert.deepEqual(before.chargeCounts,[2,3]);
 const balances=action.locator('..').locator('.play-item-balance');
 for(const size of ['full','short'])assert.ok((await balances.locator('.play-balance-'+size).textContent()).includes('№1 2/3 · №2 3/3'));
 await action.click();await unit.selectOption('1');await operation.selectOption('spend');await amount.fill('2');
 const writes=[];
 let release;
 const held=new Promise(r=>release=r);
 await page.route('**/api/resources/change',async route=>{
  writes.push(route.request().postDataJSON());
  const response=await route.fetch();
  if(writes.length===1)await held;
  await route.fulfill({response});
 });
 await submit.tap();await undo.waitFor();await frame(page);
 await page.keyboard.press('Tab');
 assert.ok(await focused(undo),'queued Tab');
 await page.keyboard.press('Enter');
 await frame(page);
 release();
 await page.locator('#sync-status[data-state=ready]').waitFor();
 assert.equal(writes.length,2);
 assert.equal(writes[0].resource.unit,1);
 assert.equal(writes[1].resource.unit,1);
 assert.equal(writes[1].targetMutationId,writes[0].mutationId);
 await page.reload();await edit.waitFor();
 assert.deepEqual((await getWand()).chargeCounts,[2,3]);
 console.log('two units + immediate undo preserved');

 // A single row can represent two wands. Expiry must not spend from the other unit.
 await page.setViewportSize({width:320,height:700});
 await edit.click();await unit.selectOption('1');await operation.selectOption('spend');await amount.fill('2');
 const saved=page.waitForResponse(origin+'/api/resources/change');
 await submit.tap();assert.ok((await saved).ok());await page.locator('#sync-status[data-state=ready]').waitFor();
 await check('spend second unit');
 await page.keyboard.press('Tab');await frame(page);
 assert.ok(await focused(undo));
 await page.setViewportSize({width:700,height:240});await frame(page);await frame(page);
 assert.ok(await focused(undo));
 await undo.waitFor({state:'hidden',timeout:16000});
 await frame(page);await frame(page);
 await page.screenshot({path:join(dir,'after-timer.png')});
 await check('expired second unit');
 assert.ok((await edit.evaluate(el=>el.closest('.inventory-item').textContent)).includes('№1 2/3 · №2 1/3'));
 assert.deepEqual((await getWand()).chargeCounts,[2,1]);
 assert.equal(writes.length,3);
 assert.equal(writes[2].resource.unit,1);
 await page.keyboard.press('Enter');await unit.waitFor();
 await unit.focus();await frame(page);
 await page.screenshot({path:join(dir,'reopen.png')});
 assert.equal(await unit.inputValue(),'1','reopen the second wand after expiry');
 assert.equal(await amount.inputValue(),'1');
 await unit.selectOption('0');await amount.fill('3');
 await page.keyboard.press('Escape');await check('cancel unsaved change of unit');
 await page.keyboard.press('Enter');await unit.waitFor();
 assert.equal(await unit.inputValue(),'1','cancelled draft must not change the selection');
 assert.equal(await amount.inputValue(),'1');
 await page.keyboard.press('Escape');
 await page.reload();await edit.waitFor();
 assert.deepEqual((await getWand()).chargeCounts,[2,1]);
 await edit.click();await unit.waitFor();
 assert.equal(await unit.inputValue(),'0','a new page has no previous selection');
 await unit.selectOption('1');await operation.selectOption('recover');await amount.fill('1');
 const recovered=page.waitForResponse(origin+'/api/resources/change');
 await submit.tap();assert.ok((await recovered).ok());await page.locator('#sync-status[data-state=ready]').waitFor();
 await check('recover second unit');
 await page.keyboard.press('Enter');await unit.waitFor();
 assert.equal(await unit.inputValue(),'1');
 assert.equal(await amount.inputValue(),'2');
 await page.keyboard.press('Escape');
 const increment=page.waitForResponse(origin+'/api/inventory');
 await more.click();assert.ok((await increment).ok());await page.locator('#sync-status[data-state=ready]').waitFor();
 await edit.click();await unit.waitFor();
 assert.equal(await unit.inputValue(),'0','quantity change clears saved position');
 assert.deepEqual((await getWand()).chargeCounts,[2,2,null]);
 for(const [index,op,value,expected] of [
  ['2','set','0',[2,2,0]],['2','unknown','',[2,2,null]],['0','set','3',[3,2,null]]
 ]){
  await unit.selectOption(index);await operation.selectOption(op);
  if(op==='set')await amount.fill(value);
  const updated=page.waitForResponse(origin+'/api/inventory/charges');
  await submit.tap();assert.ok((await updated).ok());await page.locator('#sync-status[data-state=ready]').waitFor();
  await edit.click();await unit.waitFor();
  assert.equal(await unit.inputValue(),index,'reopen after '+op);
  assert.equal(await amount.inputValue(),value,'balance after '+op);
  assert.deepEqual((await getWand()).chargeCounts,expected);
 }
 console.log('second unit expiry, cancellation, reset, zero and unknown OK');
 await page.keyboard.press('Escape');await check('manual balance');
 // A tap on the visible part must not be displaced by keyboard-only scrolling.
 const point=await edit.evaluate(el=>{
  const nav=document.querySelector('.bottomnav').getBoundingClientRect();
  const r=el.getBoundingClientRect();
  scrollBy({top:Math.floor(r.bottom-nav.top-10),behavior:'instant'});
  const rect=el.getBoundingClientRect();
  const x=rect.left+rect.width/2,y=rect.top+rect.height/2;
  if(rect.bottom<=nav.top||!el.contains(document.elementFromPoint(x,y)))throw Error('partially visible edit button required');
  return {x,y};
 });
 await frame(page);
 await page.touchscreen.tap(point.x,point.y);
 await unit.waitFor();
 assert.equal(await unit.inputValue(),'0');
 await page.keyboard.press('Escape');await check('touch cancel');
 assert.deepEqual((await getWand()).chargeCounts,[3,2,null]);
 console.log('partial button touch and Escape OK');
 // Hit testing alone misses the passive message because it has pointer-events:none.
 await page.setViewportSize({width:320,height:700});await frame(page);
 await edit.click();await unit.selectOption('1');await operation.selectOption('set');await amount.fill('1');
 const manual=page.waitForResponse(origin+'/api/inventory/charges');
 await submit.tap();assert.ok((await manual).ok());
 await page.locator('#toast.show[data-kind=success]').waitFor();
 await check('manual feedback');await frame(page);
 const boxes=await edit.evaluate(el=>{
  const box=node=>{const {top,bottom,left,right}=node.getBoundingClientRect();return {top,bottom,left,right}};
  return {button:box(el),facts:box(el.closest('.inventory-item').querySelector('.inventory-item-facts')),
    toast:box(document.querySelector('#toast.show')),dock:box(document.querySelector('.bottomnav'))};
 });
 const {button:b,toast:t,dock:d}=boxes;
 for(const rect of [b,boxes.facts]){
  assert.ok(t.bottom<=rect.top||rect.bottom<=t.top||t.right<=rect.left||rect.right<=t.left,JSON.stringify(boxes));
 }
 assert.ok(t.top>=0&&t.bottom<=d.top&&t.left>=0&&t.right<=320,JSON.stringify(boxes));
 await page.screenshot({path:join(dir,'manual-feedback.png')});
 console.log('visible charge focus under passive feedback OK');
}finally{
 await browser.close();
 if(fixture.server.listening)await fixture.stop();
}
