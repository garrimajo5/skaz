import assert from 'node:assert/strict';
import {holdEnter} from './hold-enter-252.mjs';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';

const [pkg,mode]=process.argv.slice(2);
if(!pkg||mode&&!['--fallback','--save','--search'].includes(mode))throw Error('Usage: node scripts/verify-book-dialog-252.mjs PLAYWRIGHT_PACKAGE_JSON [--fallback|--save|--search]');
const {chromium}=createRequire(resolve(pkg))('playwright');
const origin='http://127.0.0.1:4337';
const settle=page=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(done)))));
const sizes=[[820,1180],[390,844],[844,390],[320,568],[568,320],[1512,982],[1000,600],[1320,900]];
const fixture=createQuickAccessFixture({campaignPeople:true,wizardBook:mode==='--save'});
const read=async()=>await (await fetch(origin+'/api/workspace')).json();

async function verifySave(page,theme,size,checkTitle){
 const initial=await read();
 const spell=id=>page.locator('[data-personal-spell="srd51:2014:spell:'+id+'"]');
 const shield=spell('shield');
 const fly=spell('fly');
 const all=page.locator('[data-book-scope="all"]');
 const status=page.locator('#spellbook-status');
 const save=page.locator('#spellbook-save');
 let writes=0;
 const mark=async(card,next,width,height,expected=card)=>{
  await card.press('Enter');
  await status.waitFor();
  assert.equal(await status.inputValue(),next==='known'?'prepared':'known');
  await page.setViewportSize({width,height});
  await status.selectOption(next);
  if(width<height)await save.tap();
  else await save.press('Enter');
  await page.locator('#dialog[open]').waitFor({state:'hidden'});
  await settle(page);
  if(expected!==card)assert.equal(await card.count(),0);
  await checkTitle(expected,theme+' '+next);
  const current=await read();
  writes++;
  assert.equal(current.revision,initial.revision+writes);
  assert.deepEqual(current.context,initial.context);
  assert.deepEqual(current.state.slots,initial.state.slots);
 };
 const cards=page.locator('#personal-spell-results [data-personal-spell]');
 const firstPage=await cards.evaluateAll(nodes=>nodes.map(n=>n.dataset.personalSpell));
 const at=id=>page.locator('[data-personal-spell="'+id+'"]');
 const index=firstPage.indexOf(await shield.getAttribute('data-personal-spell'));
 assert.ok(index>0&&index<firstPage.length-1);
 await page.locator('#personal-spell-next').tap();
 assert.equal(await cards.count(),1);
 await mark(fly,'known',820,1180,at(firstPage.at(-1)));
 await all.tap();
 await page.locator('#personal-spell-next').tap();
 await mark(fly,'prepared',1180,820);
 await page.locator('[data-book-scope="prepared"]').tap();
 await mark(shield,'known',390,844,at(firstPage[index+1]));
 await all.tap();
 await mark(shield,'prepared',844,390);
 await mark(shield,'known',320,568);
 await mark(shield,'prepared',1180,820);
 await page.reload();
 await shield.press('Enter');
 await status.waitFor();
 assert.equal(await status.inputValue(),'prepared');
 assert.equal((await read()).revision,initial.revision+writes);
 console.log(theme,size,'filtered return, full list, six saves and reload OK');
}

// The book can arrive separately from the rest of the workspace.
async function verifyDelayedSearch(browser,size){
 for(const path of ['match','edit','retry','empty']){
  const page=await browser.newPage({viewport:{width:390,height:390},hasTouch:true});
  const gate=Promise.withResolvers();
  let calls=0;
  try{
   page.setDefaultTimeout(5000);
   await page.route(origin+'/api/workspace',async route=>{
    const response=await route.fetch(),json=await response.json();
    delete json.spellbook;
    await route.fulfill({response,json});
   });
   await page.route(origin+'/api/spellbook',async route=>{
    calls++;
    await gate.promise;
    if(path==='retry'&&calls<=2)return route.fulfill({status:503,json:{error:'QA'}});
    await route.continue();
   });
   await page.goto(origin+'/#spells');
   const field=page.locator('#personal-spell-search input[name=q]');
   const region=page.locator('#personal-spell-results');
   const focused=locator=>locator.evaluate(el=>document.activeElement===el);
   await page.locator('.book-filters summary').press('Enter');
   await field.fill(path==='empty'?'нет-совпадений':'shield');
   const ready=page.locator('#personal-spell-results[aria-busy=false]');
   if(path==='retry'){
    const retry=page.locator('#personal-spell-retry');
    const checkRetry=async expected=>{
     await ready.waitFor();
     await settle(page);
     assert.ok(await focused(retry));
     assert.equal(calls,expected,'Holding Enter must not send another book request');
    };
    await holdEnter(page,field,async()=>{gate.resolve();await checkRetry(1);});
    await holdEnter(page,retry,()=>checkRetry(2));
    await retry.press('Enter');
   }else{
    await field.press('Enter');
    assert.ok(await focused(region));
    if(path==='edit')await field.fill('ещё один запрос');
    gate.resolve();
    await ready.waitFor();
   }
   if(path==='empty'){
    assert.ok(await focused(region.locator('[data-book-empty]')));
   }else{
    const hit=region.locator('[data-personal-spell="srd51:2014:spell:shield"]');
    await hit.waitFor();
    assert.ok(await focused(path==='edit'?field:hit));
    if(path==='edit')assert.equal(await field.inputValue(),'ещё один запрос');
   }
   assert.equal(calls,path==='retry'?3:1);
  }finally{gate.resolve();await page.close();}
 }
 console.log(size,'delayed book search and retry OK');
}

async function verifySearch(page,theme,size,checkTitle){
 const field=page.locator('#personal-spell-search input[name=q]');
 const submit=page.locator('#personal-spell-search [type=submit]');
 const matches=page.locator('#personal-spell-results [data-personal-spell]');
 const empty=page.locator('#personal-spell-results [data-book-empty]');
 const dialog=page.locator('#dialog[open]');
 await page.locator('.book-filters summary').press('Enter');
 // Reduced heights model the space left by a keyboard. No physical IME is involved.
 for(const [width,height,w,h,tap] of [
  [390,390,844,390,false],[744,643,1133,744,true],
  [1133,410,744,1133,false],[320,350,568,320,true]
 ]){
  const id=[width,height,theme,size].join('/');
  await page.setViewportSize({width,height});
  await settle(page);
  await field.fill(tap?'Щит':'shield');
  assert.ok(await field.evaluate(el=>document.activeElement===el),id+' typing');
  const found=async()=>{
   await settle(page);
   assert.equal(await dialog.count(),0,id+' held Enter');
   assert.equal(await matches.count(),1,id);
   assert.equal(await matches.getAttribute('data-personal-spell'),'srd51:2014:spell:shield');
   await checkTitle(matches,id);
  };
  if(tap){await submit.tap();await found();}
  else await holdEnter(page,field,found);
  await page.keyboard.press('Enter');
  await dialog.waitFor();
  await page.setViewportSize({width:w,height:h});
  await settle(page);
  if(tap)await dialog.locator('.dialog-close').tap();
  else await page.keyboard.press('Escape');
  await dialog.waitFor({state:'hidden'});
  await settle(page);
  await checkTitle(matches,id+' return');
  assert.equal(await field.inputValue(),tap?'Щит':'shield');
  await field.fill('xyz-нет-совпадений');
  await field.press('Enter');
  await settle(page);
  assert.ok(await empty.evaluate(el=>{
   const r=el.getBoundingClientRect();
   const limit=document.querySelector('.bottomnav').getBoundingClientRect().top||innerHeight;
   return document.activeElement===el&&r.top>=-1&&r.bottom<=limit+1
    &&el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
  }),id+' empty');
 }
 console.log(theme,size,'search, rotate, return and empty OK');
}

async function verify(browser,theme,size){
 const page=await browser.newPage({viewport:{width:1512,height:982},hasTouch:true});
 page.setDefaultTimeout(5000);
 try{
  let blocked=0;
  if(mode==='--fallback'){
   await page.route('**/*',route=>{
    if(route.request().resourceType()!=='font')return route.continue();
    blocked++;
    return route.abort();
   });
   await page.emulateMedia({forcedColors:'active',colorScheme:theme==='atlas'?'light':'dark'});
  }
  await page.addInitScript(t=>localStorage.setItem('skaz-theme',t),theme);
  await page.goto(origin+'/#spells');
  const cards=page.locator('#personal-spell-results [data-personal-spell]');
  await cards.nth(10).waitFor();
  await page.evaluate(()=>document.fonts.ready);
  assert.equal(await page.locator('body').getAttribute('data-theme'),theme);
  if(mode==='--fallback')assert.ok(blocked&&await page.evaluate(()=>matchMedia('(forced-colors: active)').matches));
  const dialog=page.locator('#dialog[open]');
  const checkTitle=async(button,id)=>{
   const state=await button.evaluate(el=>{
    const title=el.querySelector('strong'),r=title.getBoundingClientRect();
    const hit=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
    return {focus:el===document.activeElement,visible:el.contains(hit),top:r.top,bottom:r.bottom,
     limit:document.querySelector('.bottomnav').offsetHeight?document.querySelector('.bottomnav').getBoundingClientRect().top:innerHeight};
   });
   assert.ok(state.focus&&state.visible&&state.top>=-1&&state.bottom<=state.limit+1,id+' '+JSON.stringify(state));
  };
  if(mode==='--search')return await verifySearch(page,theme,size,checkTitle);
  if(mode==='--save')return await verifySave(page,theme,size,checkTitle);
  for(const [i,[width,height]] of sizes.entries()){
   const index=[10,5,0,0,0,5,10,0][i];
   const button=cards.nth(index),title=button.locator('strong');
   const spell=await button.getAttribute('data-personal-spell');
   const id=[width,height,theme,size,spell].join('/');
   await title.evaluate(t=>t.scrollIntoView({block:'center',behavior:'instant'}));
   await settle(page);
   const touch=i%2===1;
   if(touch)await title.tap();else await button.press('Enter');
   await dialog.waitFor();
   await page.setViewportSize({width,height});
   await settle(page);
   if(touch)await dialog.locator('.dialog-close').tap();else await page.keyboard.press('Escape');
   await dialog.waitFor({state:'hidden'});
   await settle(page);
   assert.equal(await button.getAttribute('data-personal-spell'),spell);
   await checkTitle(button,id);
   // No resize: closing the same card again must leave its visible name in place.
   const y=await page.evaluate(()=>scrollY);
   await page.keyboard.press('Enter');
   await dialog.waitFor();
   await page.keyboard.press('Escape');
   await dialog.waitFor({state:'hidden'});
   await settle(page);
   await checkTitle(button,id);
   assert.ok(Math.abs(await page.evaluate(()=>scrollY)-y)<=1,'moved on close '+id);
   const facts=await page.locator('.book-spell-facts').evaluateAll(nodes=>nodes.map(node=>{
    const labels=Array.from(node.querySelectorAll('small'));
    const unbroken=labels.every(label=>{
     const range=document.createRange();
     range.selectNodeContents(label);
     return range.getClientRects().length===1;
    });
    return {unbroken,longCasting:node.hasAttribute("data-long-casting"),columns:getComputedStyle(node).gridTemplateColumns.split(' ').length,
     fits:node.scrollWidth<=node.clientWidth+1,labels:labels.map(el=>el.textContent)};
   }));
   assert.equal(facts.length,await cards.count());
   for(const fact of facts){
    assert.deepEqual(fact.labels,['Время','Дистанция','Длительность']);
    assert.ok(fact.unbroken&&fact.fits,id+' '+JSON.stringify(fact));
    if(width===1512&&size===0&&!mode)assert.equal(fact.columns,fact.longCasting?2:3);
   }
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1),id);
  }
  console.log(theme,size,mode||'normal',sizes.length,'rotations and reopens OK');
 }finally{await page.close();}
}
try{
 await new Promise((ok,fail)=>fixture.server.once('error',fail).listen(4337,'127.0.0.1',ok));
 const before=await read();
 for(const size of [0,16,24]){
  const engine=process.env.SKAZ_QA_ENGINE?{executablePath:process.env.SKAZ_QA_ENGINE}:{channel:'msedge'};
  const browser=await chromium.launch({...engine,ignoreDefaultArgs:['--hide-scrollbars'],args:size?['--blink-settings=minimumFontSize='+size]:[]});
  try{
   if(mode==='--search')await verifyDelayedSearch(browser,size);
   for(const theme of ['polar','coal','atlas'])await verify(browser,theme,size);
  }
  finally{await browser.close();}
 }
 const after=await read();
 assert.equal(after.revision,before.revision+(mode==='--save'?54:0));
 assert.deepEqual(after.context,before.context);
}finally{if(fixture.server.listening)await fixture.stop();}
