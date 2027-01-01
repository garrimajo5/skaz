import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';
import {frame,resizeVisibleArea} from './summon-viewport-252.mjs';

const [pkg,...flags]=process.argv.slice(2);
const large=flags.includes('--large-type'),sheet=flags.includes('--last-counter');
const onSheet=flags.includes('--sheet-undo');
const hero=onSheet||flags.includes('--hero-link');
if(!pkg||flags.length!==Number(large)+Number(sheet)+Number(hero))throw Error('Usage: node scripts/verify-slot-navigation-252.mjs PLAYWRIGHT_PACKAGE [--large-type] [--last-counter] [--hero-link|--sheet-undo]');
const key=sheet?'slot-first-111':'slot1';
const {chromium}=createRequire(resolve(pkg))('playwright');
const origin='http://127.0.0.1:4337';
const endpoint=origin+'/api/resources/change';
const workspace=async()=>await (await fetch(origin+'/api/workspace')).json();
const fixture=createQuickAccessFixture({campaignPeople:true,lastSlot:!sheet,
 wizardBook:sheet,wizardCounters:sheet?[{id:key,name:'Ячейки 1 круга',current:1,max:4}]:[]});

async function checkUndoReceipt(page,saved){
 const receipt=page.locator('#toast.show[data-resource-notice='+(saved?'saved':'pending')+'] .undo-status');
 await receipt.waitFor();await frame(page);
 const detail=await receipt.locator('.undo-detail').textContent();
 assert.ok(detail.includes('0 → 1')&&detail.endsWith(saved?'сохранено':'в очереди'),detail);
 const short=await receipt.locator('.undo-short').isVisible();
 if(page.viewportSize().height<=320)assert.ok(short);
 const layout=await receipt.evaluate(el=>{
  const r=el.getBoundingClientRect(),box=el.closest('#toast').getBoundingClientRect();
  const blocked=[...document.querySelectorAll('.play-heading h1,.play-heading button,#session-menu-trigger,#workspace-hero-link')].filter(e=>{
   // A heading can span the whole row. Its unused inline space is valid.
   const target=e.matches('h1')?document.createRange():e;
   if(target!==e)target.selectNodeContents(e);
   const b=target.getBoundingClientRect(),line=e.getBoundingClientRect();
   return b.width&&b.height&&getComputedStyle(e).visibility==='visible'&&
    b.left<box.right-1&&b.right>box.left+1&&Math.max(b.top,line.top)<box.bottom-1&&Math.min(b.bottom,line.bottom)>box.top+1;
  }).map(e=>e.id||e.tagName);
  const icon=el.querySelector('[data-ui-icon=pending] svg');
  return {gutter:el.offsetWidth-el.clientWidth,blocked,clock:Boolean(icon?.getBBox().width),
   text:el.querySelector('.undo-short').innerText.trim(),
   visible:r.left>=0&&r.right<=document.documentElement.clientWidth+1&&r.top>=0&&r.bottom<=innerHeight+1};
 });
 if(!short){
  assert.deepEqual(layout.blocked,[]);
  assert.ok(layout.visible&&!layout.gutter);
  return;
 }
 assert.deepEqual(layout,{gutter:0,blocked:[],clock:!saved,text:saved?'Отменено':'Отмена',visible:true});
}

async function retryDuringEdit(page,{to,width,height,from,theme,gate,problem,retry}){
 const field=page.locator(to==='spells'?'#personal-spell-search input[name=q]':'#quick-note-body');
 await page.locator(to==='spells'?'.book-filters summary':'#play-note').tap();
 await field.fill('Луч ода');
 await field.evaluate(el=>el.setSelectionRange(4,4));
 const original=await field.elementHandle();
 const draft=async(text,index)=>{
  await frame(page);
  const state=await original.evaluate(el=>{
   const r=el.getBoundingClientRect(),v=visualViewport;
   // A notice behind a modal cannot obscure its text field.
   const layer=el.closest('dialog[open]')||document.body;
   const toast=layer.querySelector(':scope > #toast.show')?.getBoundingClientRect();
   const covered=toast&&toast.left<r.right&&toast.right>r.left&&toast.top<r.bottom&&toast.bottom>r.top;
   return [document.activeElement===el,el.value,el.selectionStart,el.selectionEnd,
    !covered,
    r.top>=v.offsetTop-1&&r.bottom<=v.offsetTop+v.height+1,
    document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)===el];
  });
  assert.deepEqual(state,[true,text,index,index,true,true,true],JSON.stringify({from,width,height,theme,state}));
 };
 await page.setViewportSize({width:height,height:width});
 await resizeVisibleArea(page,Math.floor(width*.515),0);
 gate.resolve();await problem();
 await draft('Луч ода',4);
 await page.keyboard.insertText('хо');
 await retry();
 await draft('Луч хоода',6);
 await page.keyboard.insertText('л');
 await draft('Луч холода',7);
 await resizeVisibleArea(page,null,null);
 if(to==='play'){
  await page.keyboard.press('Escape');
  await page.locator('#dialog').waitFor({state:'hidden'});
 }
}

async function retryViaHero(page,{gate,problem,retry}){
 const owner=page.locator('#workspace-hero-link');
 await owner.focus();
 await frame(page);
 const link=await owner.boundingBox();
 assert.ok(link&&link.width>=44);
 await page.touchscreen.tap(link.x+link.width/2,link.y+42);
 await page.locator('body[data-page=hero]').waitFor();
 await page.locator('#hero-jump-backstory').press('Enter');

 const story=page.locator('#hero-bio-input-backstory');
 assert.equal(await story.inputValue(),'Северный маяк');
 await story.focus();
 const field=await story.elementHandle();
 async function draft(){
  await frame(page);
  const state=await field.evaluate(el=>{
   const r=el.getBoundingClientRect();
   return [el===document.activeElement,el.value,el.selectionStart,el.selectionEnd,el.selectionDirection,
    document.elementFromPoint(r.left+r.width/2,r.top+10)===el];
  });
  assert.deepEqual(state,[true,'Северный маяк',9,13,'backward',true]);
 }
 await draft();
 gate.resolve();
 await problem();
 await draft();
 await retry();
 await draft();
 await page.keyboard.insertText('порт');
 assert.equal(await story.inputValue(),'Северный порт');
}

async function fillSheet(page,from,width,height){
 const controls=page.locator('[data-sheet-action],[data-biography-action]');
 assert.deepEqual(await controls.evaluateAll(nodes=>nodes.map(n=>n.getAttribute('aria-label'))),['Сохранить','Отменить']);
 const fields=page.locator('.hero-biography textarea');
 assert.equal(await fields.count(),8);
 const initiative=from==='play'?'10':'11';
 await page.locator('[data-sheet-number=initiative]').fill(initiative);
 const texts=new Map();
 for(const field of await fields.all()){
  const id=await field.getAttribute('id');
  const value='Остров '+width+'×'+height+' '+from+' '+id;
  texts.set(id,value);
  await field.fill(value);
 }
 assert.equal(texts.size,8);
 return {texts,initiative};
}

async function checkReloadAndCancel(page,draft,saved){
 await page.reload();
 const edit=page.locator('#sheet-edit');
 const number=page.locator('[data-sheet-number=initiative]');
 // Reopen without a reload to detect any local draft left behind by Cancel.
 for(const change of [true,false]){
  await edit.tap();
  assert.equal(await number.inputValue(),draft.initiative);
  for(const [id,value] of draft.texts){
   const field=page.locator('#'+id);
   assert.equal(await field.inputValue(),value);
   if(change)await field.fill('Не сохранять');
  }
  if(change)await number.fill('0');
  await page.locator('#sheet-cancel').tap();
  await edit.waitFor();
  assert.equal(await page.locator('[data-sheet-action],[data-biography-action]').count(),1);
 }
 assert.deepEqual(await workspace(),saved);
}

async function undoOnSheet(page,{problem,retry,width,height,from,before,draft}){
 const field=page.locator('#hero-bio-input-backstory');
 const save=page.locator('#sheet-save');
 const undo=page.locator('#toast.show #undo');
 await undo.waitFor();
 await frame(page);
 async function usable(current,stage){
  await frame(page);
  for(const control of [current,save,page.locator('#sheet-cancel')]){
   const covered=await control.evaluate(el=>{
    const b=el.getBoundingClientRect(),v=visualViewport;
    const hit=document.elementFromPoint(b.x+b.width/2,b.y+b.height/2);
    return b.top<v.offsetTop-1||b.bottom>v.height+v.offsetTop+1?'keyboard':el.contains(hit)?null:hit?.id||hit?.className||'outside';
   });
   assert.equal(covered,null,[width,from,stage,await control.getAttribute('id')].join(' '));
  }
 }
 await usable(field,'before undo');
 if(height>=599){
  // The keyboard narrows only the visual viewport on mobile.
  for(const h of [210,260,261,300]){
   await resizeVisibleArea(page,h,32);
   await usable(field,'keyboard before undo '+h);
  }
 }
 const goal=from+' '+width+'x'+height;
 const point=await undo.boundingBox();
 await page.touchscreen.tap(point.x+point.width/2,point.y+point.height/2);
 await problem();
 assert.equal(await field.inputValue(),'Северный порт');
 await page.locator('#hero-jump-goals').press('Enter');
 await page.keyboard.press('Tab');
 const input=page.locator('#hero-bio-input-goals');
 await page.keyboard.press('Control+A');
 await page.keyboard.insertText(goal);
 await page.setViewportSize({width:height,height:width});
 await resizeVisibleArea(page,Math.max(180,Math.floor(width*.6)),32);
 await usable(input,'pending');
 await retry();
 await usable(input,'settled');
 assert.equal(await input.inputValue(),goal);
 assert.ok(await input.evaluate(el=>document.activeElement===el));
 await page.keyboard.insertText('!');
 await resizeVisibleArea(page,null,null);
 await page.setViewportSize({width,height});
 await frame(page);
 const restored=await workspace();
 assert.equal(restored.revision,before.revision+2);
 assert.deepEqual(restored.state,before.state);
 assert.deepEqual(restored.characterSheet,before.characterSheet);
 await save.tap();
 await page.locator('#sheet-edit').waitFor();
 const saved=await workspace();
 assert.equal(saved.revision,restored.revision+1);
 assert.equal(saved.characterBiography.goals,goal+'!');
 assert.equal(saved.characterBiography.backstory,'Северный порт');
 assert.deepEqual(saved.state.slots,before.state.slots);
 if(sheet)assert.deepEqual(saved.characterSheet.counters,before.characterSheet.counters);
 draft.texts.set('hero-bio-input-goals',goal+'!');
 draft.texts.set('hero-bio-input-backstory','Северный порт');
 await checkReloadAndCancel(page,draft,saved);
 console.log(width,height,from,'slot undo, full sheet, one save, reload and cancel OK');
}

async function retryViaPeople(page,{width,height,gate,problem,retry}){
 const nav=page.locator('.sidebar nav:visible,.bottomnav:visible');
 const shortcut=nav.locator('[data-campaign-people-shortcut]');
 const nested=page.locator('.campaign-sections button[data-target=people]');
 const campaign=nav.locator('[data-page=campaign]');
 const direct=width>=1320&&height>=900;
 assert.equal(await shortcut.isVisible(),direct);
 if(!direct)await campaign.tap();
 await (direct?shortcut:nested).locator('[data-ui-icon=people] svg').tap();
 const checkSelection=async wide=>{
  await frame(page);
  assert.equal(await shortcut.isVisible(),wide);
  const target=wide?shortcut:nested;
  assert.equal(await target.getAttribute('aria-current'),'page');
  assert.notEqual(await nav.locator('[data-page=spells]').getAttribute('aria-current'),'page');
  if(!wide)assert.equal(await campaign.getAttribute('aria-current'),'page');
  assert.ok(await target.locator('[data-ui-icon=people] svg').isVisible());
  assert.ok(await page.getByRole('button',{name:'Добавить персонажа',exact:true}).isVisible());
 };
 await checkSelection(direct);
 await page.setViewportSize(direct?{width:820,height:1180}:{width:1512,height:982});
 await checkSelection(!direct);
 gate.resolve();
 await problem();
 await checkSelection(!direct);
 await retry();
 await checkSelection(!direct);
 await page.setViewportSize({width,height});
 await checkSelection(direct);
 const magic=nav.locator('[data-page=spells]');
 await magic.locator('[data-ui-icon=magic] svg').tap();
 await frame(page);
 assert.equal(await magic.getAttribute('aria-current'),'page');
}

async function check(browser,width,height,theme,from,via='direct'){
 const manual=via==='menu',viaPeople=via==='people',viaCatalog=via==='catalog';
 const to=from==='play'?'spells':'play';
 const page=await browser.newPage({viewport:{width,height},hasTouch:true});
 page.setDefaultTimeout(6000);
 let draft;
 const commands=[],writes=[];
 if(onSheet)page.on('request',req=>{
  if(req.method()==='POST'&&req.url()!==endpoint)writes.push(req.url());
 });
 const gate=Promise.withResolvers();
 const ready=()=>page.locator('#sync-status[data-state=ready]').waitFor();
 const problem=()=>page.locator('#sync-status[data-state=problem]').waitFor();
 const group=k=>page.locator((k==='play'?'#quick-resource-list':'#magic-slot-balances')+' [data-resource-key='+key+']');
 const navigate=async k=>{
  await page.locator('nav:visible [data-page='+k+']:visible').tap();
  if(hero&&k==='play'&&k===to){
   // Desktop hides empty groups after the spend has been confirmed.
   await group(k).waitFor({state:'attached'});
   if(!await group(k).isVisible())await page.locator('#quick-filter-exhausted[aria-pressed=false]').tap();
  }
  await group(k).waitFor();
 };
 const retry=async()=>{
  if(manual){
   if(!await page.locator('#session-menu[open]').isVisible())await page.locator('#session-menu-trigger').tap();
   await page.locator('#resource-send').tap();
  }else await Promise.all([page.waitForRequest(endpoint),page.evaluate(()=>window.dispatchEvent(new Event('online')))]);
  await ready();await frame(page);
 };
 try{
  await page.addInitScript(value=>localStorage.setItem('skaz-theme',value),theme);
  if(hero){
   // Open a draft before sending the command. New edits are disabled while sending.
   await page.goto(origin+'/#hero');await ready();
   await page.locator('#hero-jump-backstory').press('Enter');
   await page.locator('#sheet-edit').press('Enter');
   const story=page.locator('#hero-bio-input-backstory');
   if(onSheet)draft=await fillSheet(page,from,width,height);
   await story.fill('Северный маяк');
   await story.press('End');
   for(const letter of 'маяк')await story.press('Shift+ArrowLeft');
   await navigate(from);
  }else{
   await page.goto(origin+'/#'+from);await ready();
  }
  const before=await workspace();
  assert.equal(sheet?before.characterSheet.counters[0].current:before.state.slots[1],1);
  // Keep the writes. Lose the original replies to both the spend and its undo.
  await page.route(endpoint,async route=>{
   commands.push(route.request().postDataJSON());
   const index=commands.length;
   const response=await route.fetch();
   if(index===1)await gate.promise;
   await route.fulfill(index===1||index===3?{response,body:'{'}:{response});
  });
  const first=group(from).locator(sheet?'button[data-counter-id='+key+']':'button[data-resource=slot1]').first();
  await Promise.all([page.waitForRequest(endpoint),first.tap()]);
  if(hero){
   await retryViaHero(page,{gate,problem,retry});
   if(onSheet){
    assert.deepEqual(writes,[]);
    await undoOnSheet(page,{problem,retry,width,height,from,before,draft});
    assert.deepEqual(writes,[origin+'/api/character-biography']);
    assert.equal(commands.length,4);
    assert.ok(commands[0].mutationId);
    assert.equal(commands[2].targetMutationId,commands[0].mutationId);
    assert.notEqual(commands[0].mutationId,commands[2].mutationId);
    assert.deepEqual(commands[0],commands[1]);
    assert.deepEqual(commands[2],commands[3]);
    return;
   }
   await navigate(to);
  }else if(viaPeople){
   await retryViaPeople(page,{width,height,gate,problem,retry});
  }else if(viaCatalog){
   await page.locator('nav:visible [data-page=library]:visible').tap();
   await page.locator('[data-catalog-kind=spell]').press('Enter');
   await page.locator('#catalog-next-bottom').waitFor();
   await page.locator('.catalog-footer button').press('Enter');
   const scope=page.locator('#personal-spell-scopes [aria-pressed=true]');
   await frame(page);
   assert.ok(await scope.evaluate(el=>{
    const r=el.getBoundingClientRect();
    return el===document.activeElement&&el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
   }),JSON.stringify({width,height,theme,viaCatalog}));
  }else await navigate(to);
  if(!hero&&!viaPeople){
   assert.ok(await group(to).evaluate(el=>el.hasAttribute('data-resource-pending')));
   if(manual){
    gate.resolve();await problem();await retry();
   }else await retryDuringEdit(page,{to,width,height,from,theme,gate,problem,retry});
  }
  const spent=await workspace();
  assert.equal(spent.revision,before.revision+1);
  assert.deepEqual(spent.state.slots,sheet?before.state.slots:{...before.state.slots,1:0});
  if(sheet)assert.equal(spent.characterSheet.counters[0].current,0);
  assert.deepEqual(commands[0],commands[1]);
  const undo=page.locator('#toast.show #undo');
  await undo.waitFor();await frame(page);
  const point=await undo.boundingBox();
  await page.touchscreen.tap(point.x+point.width/2,point.y+point.height/2);
  await problem();
  await checkUndoReceipt(page,false);
  if(!manual)await navigate(from);
  await retry();
  await checkUndoReceipt(page,true);
  if(manual){
   // Keep the menu open as the full receipt replaces the short one and back.
   for(const h of [319,321,320]){
    await page.setViewportSize({width,height:h});
    await frame(page);await frame(page);
    await checkUndoReceipt(page,true);
   }
  }
  assert.equal(await group(manual?to:from).evaluate(el=>el.hasAttribute('data-resource-pending')),false);
  if(hero){
   await page.locator('#workspace-hero-link').press('Enter');
   assert.equal(await page.locator('#hero-bio-input-backstory').inputValue(),'Северный порт');
  }
  const after=await workspace();
  assert.equal(commands.length,4);
  assert.deepEqual(commands[2],commands[3]);
  assert.ok(commands[0].mutationId);
  assert.equal(commands[2].targetMutationId,commands[0].mutationId);
  assert.notEqual(commands[0].mutationId,commands[2].mutationId);
  assert.equal(after.revision,before.revision+2);
  assert.deepEqual(after.state,before.state);
  if(sheet)assert.deepEqual(after.characterSheet,before.characterSheet);
  assert.deepEqual(after.context,before.context);
  console.log(theme,width,height,viaPeople||viaCatalog?via:from,hero?'hero':manual?'menu':'online','OK');
 }finally{gate.resolve();await page.close()}
}

try{
 await new Promise((ok,fail)=>fixture.server.once('error',fail).listen(4337,'127.0.0.1',ok));
 const engine=process.env.SKAZ_QA_ENGINE?{executablePath:process.env.SKAZ_QA_ENGINE}:{channel:'msedge'};
 const browser=await chromium.launch({...engine,args:large?['--blink-settings=minimumFontSize=24']:[],ignoreDefaultArgs:['--hide-scrollbars']});
 try{
  if(!hero){
   for(const [w,h,theme] of [[390,844,'polar'],[820,1180,'coal'],[1512,982,'atlas']]){
    await check(browser,w,h,theme,'spells','people');
   }
   for(const [w,h,theme] of [[320,212,'polar'],[568,320,'atlas'],[390,270,'coal'],[700,212,'polar']]){
    for(const from of ['play','spells'])await check(browser,w,h,theme,from,'menu');
   }
  }
  const sizes=[[320,568,'polar'],[568,320,'atlas'],[820,1180,'coal'],[1180,820,'polar']];
  if(onSheet)sizes.push([320,212,'coal'],[540,300,'polar'],[320,599,'atlas'],[320,600,'coal'],[540,960,'polar']);
  if(hero)sizes.push([390,844,'coal']);
  for(const [w,h,theme] of sizes){
   for(const from of ['play','spells'])await check(browser,w,h,theme,from);
   if(!hero)await check(browser,w,h,theme,'play','catalog');
  }
 }finally{await browser.close()}
}finally{await fixture.stop()}
