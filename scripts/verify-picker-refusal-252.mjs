import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';
import {frame,resizeVisibleArea} from './summon-viewport-252.mjs';
import {withPickerInsets} from './picker-insets-252.mjs';

const [pkg,mode,...extra]=process.argv.slice(2);
if(!pkg||extra.length||mode&&!['--quota','--history'].includes(mode))throw Error('Usage: node scripts/verify-picker-refusal-252.mjs PLAYWRIGHT_PACKAGE_JSON [--quota|--history]');
const quota=mode==='--quota';
const {chromium}=createRequire(resolve(pkg))('playwright');
const origin='http://127.0.0.1:4337';
const fixture=createQuickAccessFixture({campaignPeople:true,wizardBook:true});
const message='Изменение не разрешено.';

async function read(path){
 const response=await fetch(origin+'/api/'+path);
 assert.ok(response.ok);
 return response.json();
}

async function snapshot(path){
 const [sheet,list]=await Promise.all([read('workspace'),read(path)]);
 const {revision,context,characterSheet}=sheet;
 assert.ok(characterSheet&&context?.characterId&&Number.isInteger(revision));
 assert.ok(list.entries.length>0);
 assert.equal(list.revision,revision);
 assert.equal(list.context.characterId,context.characterId);
 return {revision,context,characterSheet,entries:list.entries};
}
async function deliverAfterNavigation(page,inset,step,release){
 const close=page.locator('#dialog .dialog-close');
 const hero=page.locator('nav:visible [data-page=hero]').first();
 try{
  await page.locator('[data-catalog-save=busy]').waitFor();
  if(step==='leave'){
   await page.keyboard.press('Escape');
   await page.locator('#dialog').waitFor({state:'hidden'});
   await resizeVisibleArea(page,null,null);await inset({});
   await hero.press('Enter');
   await page.locator('body[data-page=hero]').waitFor();
   await frame(page);
  }else{
   await close.focus();
  }
  const target=step==='leave'?hero:close;
  assert.ok(await target.evaluate(el=>document.activeElement===el),'Precondition: new focus');
  const current=await target.elementHandle();
  return async()=>{
   await frame(page);
   assert.ok(await current.evaluate(el=>el.isConnected&&document.activeElement===el),'Late refusal stole focus');
   if(step==='leave'){
    assert.equal(await page.locator('dialog[open]').count(),0);
    assert.equal(await page.locator('body').getAttribute('data-page'),'hero');
   }else{
    assert.equal(await page.locator('.catalog-save-feedback').innerText(),message);
   }
  };
 }finally{release();}
}

async function visibleRows(page,spell){
 if(!spell){
  const row=page.locator('[data-inventory-index]').filter({hasText:'Potion of Healing'});
  await row.waitFor();
  assert.equal(await page.locator('[data-inventory-index]').count(),1);
  return [await row.locator('.inventory-item-quantity').innerText()];
 }
 await page.locator('#personal-spell-results[aria-busy=false] [data-personal-spell]').first().waitFor();
 const all=page.locator('[data-book-scope=all]');
 if(await all.getAttribute('aria-pressed')!=='true')await all.tap();
 const cards=page.locator('[data-personal-spell]:visible');
 const ids=()=>cards.evaluateAll(nodes=>nodes.map(el=>el.dataset.personalSpell));
 const first=await ids();
 await page.locator('#personal-spell-next').tap();
 const second=await ids();
 assert.ok(await page.locator('#personal-spell-next').isDisabled());
 await page.locator('#personal-spell-prev').tap();
 return [...first,...second];
}

async function verifyRefusedDraft(page,body,status){
 let direct;
 const menu=page.locator('#session-menu-trigger');
 for(const [width,height] of [[320,568],[360,740],[375,667],[390,844],[400,820],[412,915],[568,320],[744,1133],[1133,744]]){
  await page.setViewportSize({width,height});
  await frame(page);
  // A wide enough menu can still strand a single letter on a separate line.
  const splitWords=await page.locator('.session-menu-panel button').evaluateAll(buttons=>{
   const split=[];
   for(const button of buttons){
    const walker=document.createTreeWalker(button,NodeFilter.SHOW_TEXT);
    for(let text=walker.nextNode();text;text=walker.nextNode()){
     for(const word of text.data.matchAll(/[А-Яа-яЁё]+/g)){
      const range=document.createRange();
      range.setStart(text,word.index);
      range.setEnd(text,word.index+word[0].length);
      const lines=new Set([...range.getClientRects()].filter(r=>r.width).map(r=>r.y));
      if(lines.size>1)split.push(button.id+' '+word[0]);
     }
    }
   }
   return split;
  });
  assert.deepEqual(splitWords,[],width+'×'+height);
  await menu.focus();
  for(const id of ['sync-draft','sync-current']){
   await page.keyboard.press('Tab');
   await frame(page);
   const state=await page.evaluate(()=>{
    const panel=document.querySelector('.session-menu-panel'),bounds=panel.getBoundingClientRect();
    const focused=document.activeElement,box=focused.getBoundingClientRect();
    return {
     id:focused.id,
     fits:panel.scrollWidth<=panel.clientWidth+1&&box.height>=44,
     visible:box.top>=Math.max(0,bounds.top)-1&&box.bottom<=Math.min(innerHeight,bounds.bottom)+1,
     hit:[.05,.5,.95].every(y=>focused.contains(document.elementFromPoint(box.x+box.width/2,box.y+box.height*y)))
    };
   });
   assert.deepEqual(state,{id,fits:true,visible:true,hit:true},width+'×'+height);
   if(id==='sync-draft'&&width===320){
    const [download]=await Promise.all([page.waitForEvent('download'),page.keyboard.press('Enter')]);
    try{
     const copy=JSON.parse(await readFile(await download.path(),'utf8'));
     direct=copy;
     assert.equal(copy.app,'skaz-command');
     assert.doesNotMatch(copy.note,/Повтор выполняется/);
     assert.equal(status===403?copy.command.permissionDenied:copy.command.catalogRefusal,status===403?true:status);
     for(const key of Object.keys(body))assert.deepEqual(copy.command[key],body[key]);
    }finally{await download.delete();}
   }
  }
 }
 return direct;
}

async function retryFromMenu(page,menu,path,status){
 await menu.press('Enter');
 const [response]=await Promise.all([
  page.waitForResponse(r=>r.url()===origin+'/api/'+path&&r.status()===status),
  page.locator('#sync-retry').press('Enter')
 ]);
 assert.equal(await response.finished(),null);
 await frame(page);
 assert.ok(await menu.evaluate(el=>el===document.activeElement&&el.closest('details').open));
 await page.keyboard.press('Escape');
 await frame(page);
}

async function verifyDraftHistory(page,body,{width,height,keyboard,theme}){
 const activate=button=>keyboard?button.press('Enter'):button.tap();
 const nav=route=>page.locator('nav:visible [data-page='+route+']');
 const trigger=page.locator('#session-menu-trigger');
 const resize=async(w,h)=>{
  await page.setViewportSize({width:w,height:h});
  await frame(page);
 };
 const focused=async target=>{
  await frame(page);
  assert.ok(await target.evaluate(el=>{
   const r=el.getBoundingClientRect();
   return document.activeElement===el&&el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
  }),theme+' '+width+' '+target);
 };
 const openList=async()=>{
  await activate(trigger);
  await activate(page.locator('#data-settings'));
  await activate(page.locator('#saved-drafts'));
  const list=page.locator('#saved-drafts-view');
  assert.equal(await list.locator('[data-draft-index]').count(),2);
  for(const n of [1,2]){
   assert.equal(await list.getByRole('button',{name:new RegExp('^Скачать № '+n+' · Изменение списка заклинаний')}).count(),1);
  }
  const button=list.getByRole('button',{name:/^Скачать .* · Эта вкладка$/});
  assert.equal(await button.count(),1);
  const [file]=await Promise.all([page.waitForEvent('download'),activate(button)]);
  try{
   const {command}=JSON.parse(await readFile(await file.path(),'utf8'));
   assert.equal(command.mutationId,body.mutationId);
   assert.equal(command.catalogRefusal,422);
  }finally{await file.delete();}
 };
 await page.keyboard.press('Escape');
 await resize(width,height);
 // A second tab can hold the same kind of command. Its key must not affect the current download.
 await page.evaluate(()=>{
  const key='skaz-pending-v1:'+sessionStorage.getItem('skaz-tab-id');
  const sibling=JSON.parse(localStorage.getItem(key));
  sibling.mutationId=crypto.randomUUID();
  localStorage.setItem('skaz-pending-v1:fixture-sibling',JSON.stringify(sibling));
 });
 // The book link pushes a new entry. Ordinary navigation replaces that entry.
 const initial=await page.evaluate(()=>history.length);
 await activate(page.locator('.book-cast-link').first());
 await page.locator('body[data-page=play]').waitFor();
 await activate(nav('hero'));
 await page.locator('body[data-page=hero]').waitFor();
 assert.equal(await page.evaluate(()=>history.length),initial+1);
 await openList();
 await resize(height,width);
 await page.keyboard.press('Escape');
 await focused(trigger);
 for(const route of ['spells','hero']){
  await openList();
  if(route==='spells'){
   await resize(width,height);
   await page.goBack();
  }else{
   await resize(height,width);
   await page.goForward();
  }
  await page.locator('body[data-page='+route+']').waitFor();
  await frame(page);
  assert.equal(await page.locator('dialog[open]').count(),0,route);
  await focused(nav(route));
  assert.equal(await nav(route).getAttribute('aria-current'),'page');
  assert.equal(await page.locator('#sync-retry').count(),0);
 }
 await activate(nav('spells'));
 await page.locator('body[data-page=spells]').waitFor();
 assert.equal(await page.locator('body').getAttribute('data-theme'),theme);
 console.log('draft history',theme,width,keyboard?'keyboard':'touch');
}

async function verify(browser,spell,step,status,retry=false,historyCase=null){
 const firstStatus=retry?503:status;
 const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true});
 try{
  page.setDefaultTimeout(5000);
  if(historyCase)await page.addInitScript(theme=>localStorage.setItem('skaz-theme',theme),historyCase.theme);
  const path=spell?'spellbook':'inventory';
  const before=await snapshot(path);
  let ran=false;
  const writes=[];
  const {promise:gate,resolve:release}=Promise.withResolvers();
  if(step==='stay')release();
  await page.route(origin+'/api/'+path,async route=>{
   if(route.request().method()==='GET')return route.continue();
   assert.equal(route.request().method(),'POST');
   writes.push(route.request().postDataJSON());
   await gate;
   return route.fulfill({status:writes.length===1?firstStatus:status,json:{error:message}});
  });
  if(quota)await page.addInitScript(()=>{
   const set=Storage.prototype.setItem;
   Storage.prototype.setItem=function(key,value){
    if(this===localStorage&&key.startsWith('skaz-pending-v1:')&&this.getItem(key)){
     const data=JSON.parse(value);
     if(data.catalogRefusal||data.permissionDenied)throw new DOMException('fixture','QuotaExceededError');
    }
    return set.call(this,key,value);
   };
  });
  await page.goto(origin+'/#'+(spell?'spells':'inventory'));
  await page.locator('#sync-status[data-state=ready]').waitFor();
  await page.evaluate(()=>document.fonts.ready);
  const original=await visibleRows(page,spell);
  if(spell){
   assert.equal(new Set(original).size,before.entries.length);
   assert.ok(!original.some(id=>id.endsWith(':silence')));
  }else assert.deepEqual(original,['2 шт.']);
  const opener=page.locator(spell?'#book-add-spell':'#inventory-add-item');
  await opener.tap();
  const search=page.locator(spell?'#play-search-query':'#inventory-picker-query');
  await search.fill(spell?'Тишина':'Potion of Healing');
  if(spell){
   await search.press('Enter');
   await page.locator('[data-play-search-result]').filter({hasText:'Тишина'}).first().tap();
  }else{
   await page.locator('#inventory-picker-results[aria-busy=false] .inventory-picker-row')
    .filter({hasText:'Potion of Healing'}).first().locator('[data-pick-add]').tap();
  }
  const field=page.locator(spell?'#spellbook-status':'#inventory-quantity');
  await field.focus();
  if(spell)await field.selectOption('known');
  else await field.fill('12');
  await withPickerInsets(page,async inset=>{
   ran=true;
   await resizeVisibleArea(page,464,0);
   await page.setViewportSize({width:844,height:390});
   await resizeVisibleArea(page,214,0);
   await inset({right:44,top:32});
   const save=page.locator('[data-catalog-save]');
   await page.keyboard.press('Tab');
   assert.ok(await save.evaluate(el=>document.activeElement===el));
   const [response,verifyTarget]=await Promise.all([
    page.waitForResponse(r=>r.url()===origin+'/api/'+path&&r.status()===firstStatus),
    page.keyboard.press('Enter').then(()=>step==='stay'?null:deliverAfterNavigation(page,inset,step,release))
   ]);
   assert.equal(await response.finished(),null);
   await frame(page);
   if(verifyTarget){await verifyTarget();return;}
   await page.locator('[data-catalog-save=blocked]').waitFor();
   assert.equal(await page.locator('.catalog-save-feedback').innerText(),message);
   const visible=el=>{
    const area=el.closest('#dialog-content').getBoundingClientRect();
    const feedback=el.closest('form').querySelector('.catalog-save-feedback');
    return document.activeElement===el&&[el,feedback].every(node=>{
     const r=node.getBoundingClientRect();
     return r.top>=area.top-1&&r.bottom<=Math.min(area.bottom,visualViewport.height)+1&&
      node.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
    });
   };
   await frame(page);
   assert.ok(await save.evaluate(visible),'Show the refusal and the focused action');
   await inset({top:28,left:44});await frame(page);
   assert.ok(await save.evaluate(visible),'Retain feedback after reflow');
   await page.keyboard.press('Enter');await frame(page);
   await page.keyboard.press('Escape');await frame(page);
   assert.equal(await page.locator('dialog[open]').count(),0);
   assert.ok(await opener.evaluate(el=>{
    const r=el.getBoundingClientRect();
    return document.activeElement===el&&el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
   }),'Escape restores a visible opener');
  });
  if(!ran)return;
  if(step==='close')await page.keyboard.press('Escape');
  await page.locator('#dialog').waitFor({state:'hidden'});
  if(step==='leave'){
   const key=spell?'spells':'inventory';
   await page.locator('nav:visible [data-page='+key+']').tap();
   await page.locator('body[data-page='+key+']').waitFor();
  }
  await frame(page);
  if(status===403)await page.locator('#sync-status[data-status=denied]').waitFor();
  if(step==='leave'&&!spell)assert.equal(await page.locator('[data-inventory-index]').count(),0);
  if(spell)assert.deepEqual(await visibleRows(page,spell),original,'Visible book before reconciliation');
  const menu=page.locator('#session-menu-trigger');
  const checkRefusal=async()=>{
   await menu.tap();
   assert.equal(await page.locator('#sync-retry').count(),0);
   assert.ok(await page.locator('#sync-draft').isVisible());
   if(quota){
    const text=await page.locator('#session-menu-state').innerText();
    assert.match(text,/Отказ сохранён только в этой вкладке/);
    assert.equal((text.match(/Скачай черновик/g)||[]).length,1);
    const original=await page.evaluate(()=>{
     const key='skaz-pending-v1:'+sessionStorage.getItem('skaz-tab-id');
     return JSON.parse(localStorage.getItem(key));
    });
    assert.equal(original.mutationId,writes[0].mutationId);
    assert.equal(original.catalogRefusal,undefined);
    assert.equal(original.permissionDenied,undefined);
   }
   if(status!==403){
    assert.equal(await page.locator('#sync-status-caption').textContent(),'Запись отклонена');
    const text=await page.locator('#session-menu-state').innerText();
    assert.match(text,spell?/отклонил отметку заклинания/:/отклонил добавление предмета/);
    assert.doesNotMatch(text,/Повторить сохранение|Нет ответа/);
   }
  };
  if(retry)await retryFromMenu(page,menu,path,status);
  await checkRefusal();
  if(step==='leave'){
   await page.reload();
   await page.locator('#sync-current').waitFor({state:'attached'});
   await checkRefusal();
   if(historyCase){
    await verifyDraftHistory(page,writes[0],historyCase);
    await checkRefusal();
   }
   if(retry||quota){
    const direct=await verifyRefusedDraft(page,writes[0],status);
    await page.locator('#data-settings').tap();
    await page.locator('#saved-drafts').tap();
    const [download]=await Promise.all([page.waitForEvent('download'),page.locator('[data-draft-index]').tap()]);
    try{
     assert.deepEqual(JSON.parse(await readFile(await download.path(),'utf8')),direct);
    }finally{await download.delete();}
    await page.keyboard.press('Escape');
    await checkRefusal();
   }
  }
  await page.locator('#sync-current').tap();
  await page.locator('#discard-draft').tap();
  await page.locator('#sync-status[data-state=ready]').waitFor();
  if(quota){
   assert.deepEqual(await page.evaluate(()=>{
    const key='skaz-pending-v1:'+sessionStorage.getItem('skaz-tab-id');
    return [localStorage.getItem(key),sessionStorage.getItem(key+':decision')];
   }),[null,null]);
  }
  assert.deepEqual(await visibleRows(page,spell),original,'Visible rows after rejection');
  assert.equal(writes.length,retry?2:1);
  if(retry)assert.deepEqual(writes[1],writes[0]);
  assert.deepEqual(await snapshot(path),before);
  console.log(path,retry?'503 → '+status:status,step,'focus and sheet OK');
 }finally{await page.close();}
}

try{
 await new Promise((ok,fail)=>fixture.server.once('error',fail).listen(4337,'127.0.0.1',ok));
 for(const args of [[],['--blink-settings=minimumFontSize=24']]){
  const browser=await chromium.launch({...(process.env.SKAZ_QA_ENGINE?{executablePath:process.env.SKAZ_QA_ENGINE}:{channel:'msedge'}),args,ignoreDefaultArgs:['--hide-scrollbars']});
  try{
   if(mode==='--history'){
    for(const theme of ['polar','coal','atlas']){
     for(const [width,height] of [[390,844],[744,1133]]){
      for(const keyboard of [false,true])await verify(browser,true,'leave',422,false,{width,height,keyboard,theme});
     }
    }
    continue;
   }
   for(const [spell,status] of [[false,403],[false,400],[false,422],[true,400],[true,422]]){
    if(quota){await verify(browser,spell,'leave',status);continue;}
    for(const step of ['stay','close','leave'])await verify(browser,spell,step,status);
    if(status===422)await verify(browser,spell,'leave',status,true);
   }
  }
  finally{await browser.close();}
 }
}finally{await fixture.stop();}
