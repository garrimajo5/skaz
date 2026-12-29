import {holdEnter,holdCatalogSearch} from './hold-enter-252.mjs';
import {withPickerInsets,checkEditorRotation} from './picker-insets-252.mjs';
import {resizeVisibleArea} from './summon-viewport-252.mjs';
import {resolve} from 'node:path';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
const [pkg,mode,...extra]=process.argv.slice(2);
if(!pkg||extra.length||mode&&mode!=='--large-type')throw Error('Usage: node scripts/verify-inventory-picker-252.mjs PLAYWRIGHT_PACKAGE [--large-type]');
const {chromium}=createRequire(resolve(pkg))('playwright');
const origin='http://127.0.0.1:4337';
const f=createQuickAccessFixture({campaignPeople:true});
let b;
try{
await new Promise((ok,fail)=>f.server.once('error',fail).listen(4337,'127.0.0.1',ok));
b=await chromium.launch({...(process.env.SKAZ_QA_ENGINE?{executablePath:process.env.SKAZ_QA_ENGINE}:{channel:'msedge'}),ignoreDefaultArgs:['--hide-scrollbars'],args:mode?['--blink-settings=minimumFontSize=24']:[]});
 const p=await b.newPage({viewport:{width:1512,height:982},hasTouch:true});
 p.setDefaultTimeout(4500);
 const frame=()=>p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
 const go=async route=>{await p.locator('.sidebar nav:visible [data-page='+route+'], .bottomnav:visible [data-page='+route+']').tap();await p.locator('body[data-page='+route+']').waitFor();await frame()};
 await p.goto(origin+'/#play');await p.locator('#sync-status[data-state=ready]').waitFor();await p.evaluate(()=>document.fonts.ready);

 const l=s=>p.locator(s),key=p.keyboard;

 await go('inventory');
 const add=l('#inventory-add-item'),field=p.getByRole('searchbox',{name:'Поиск RU / EN'});
 const pick=l('#inventory-picker-results[aria-busy=false] .inventory-picker-row').filter({hasText:'Potion of Healing'}).first();
 const read=pick.locator('[data-pick-entry]'),take=pick.locator('[data-pick-add]');
 const focus=el=>el===document.activeElement;
 const hit=el=>{const r=el.getBoundingClientRect();return el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2))};
 const visibleGroup=el=>{
  const bounds=document.querySelector('#dialog-content').getBoundingClientRect();
  const area=el.closest('.catalog-write-controls').getBoundingClientRect();
  const close=document.querySelector('#dialog .dialog-close').getBoundingClientRect();
  return area.top>=bounds.top+3&&area.bottom<=bounds.bottom-3&&(area.right<=close.left||area.top>=close.bottom);
 };
 const writes=[];
 p.on('request',req=>{if(req.url().endsWith('/api/inventory')&&req.method()==='POST')writes.push(req.url())});
 // Tab before the keyboard finishes opening, then change the cutout without another resize.
 await withPickerInsets(p,async inset=>{
  await p.setViewportSize({width:844,height:390});await frame();
  await add.tap();await field.fill('Potion of Healing');await take.waitFor();
  for(let i=0;i<18&&!await take.evaluate(focus);i++)await key.press('Tab');
  assert.ok(await take.evaluate(focus),'Tab reaches the first add action');
  await frame();await resizeVisibleArea(p,214,0);
  for(const insets of [{left:44},{right:44},{top:32,bottom:28}]){
   await inset(insets);await frame();
   const visible=await take.evaluate((el,cut)=>{
    const r=el.getBoundingClientRect(),list=el.closest('.catalog-picker-results').getBoundingClientRect();
    const box=el.closest('dialog').getBoundingClientRect();
    return box.left>=(cut.left||0)-1&&box.right<=innerWidth-(cut.right||0)+1&&
     r.top>=Math.max(list.top,cut.top||0)-1&&r.bottom<=Math.min(list.bottom,visualViewport.height)+1;
   },insets);
   assert.ok(visible&&await take.evaluate(focus)&&await take.evaluate(hit),'Add clipped '+JSON.stringify(insets));
   assert.equal(await field.inputValue(),'Potion of Healing');
  }
  // A player can scroll on to read another row without moving keyboard focus.
  const list=l('#inventory-picker-scroll');
  const box=await list.boundingBox();
  assert.ok(box,'Scrollable results');
  await p.mouse.move(box.x+box.width/2,box.y+box.height/2);
  await p.mouse.wheel(0,320);
  const hiddenAbove=el=>el.getBoundingClientRect().bottom<=el.closest('.catalog-picker-results').getBoundingClientRect().top;
  await p.waitForFunction(hiddenAbove,await take.elementHandle(),{timeout:2500});
  await p.waitForFunction(async el=>{
   const offset=el.scrollTop;
   await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
   return el.scrollTop===offset;
  },await list.elementHandle(),{timeout:2500});
  const reading=()=>list.evaluate(el=>{
   const area=el.getBoundingClientRect();
   const rows=[...el.querySelectorAll('.inventory-picker-row')];
   const height=row=>{
    const r=row.getBoundingClientRect();
    return Math.min(r.bottom,area.bottom)-Math.max(r.top,area.top);
   };
   return rows.filter(row=>height(row)>0).sort((a,b)=>height(b)-height(a))
    .map(row=>{
     const entry=row.querySelector('[data-pick-entry]');
     return [entry.dataset.pickEntry,entry.getAttribute('aria-label')];
    });
  });
  const [item]=await reading();
  assert.ok(item?.[0]&&item[1]&&await take.evaluate(focus));
  await inset({top:28,left:44});await frame();
  assert.ok(await take.evaluate(focus)&&await take.evaluate(hiddenAbove),'Keep reading after a late inset');
  assert.ok((await reading()).some(([index,name])=>index===item[0]&&name===item[1]),'Keep the same item on screen');
  await key.press('Escape');await frame();
  assert.equal(writes.length,0);
 });
 for(const [width,height] of [[320,568],[568,320],[320,212],[390,212],[431,212],[480,212],[559,212],[560,212],[700,212],[820,1180],[1180,820],[1512,982]]){
  await p.setViewportSize({width,height});await frame();
  await add.tap();await field.waitFor();await frame();
  assert.ok(await field.evaluate(hit),'field '+width);
  await field.fill('Potion of Healing');
  await holdCatalogSearch(p,field,pick,frame);
  assert.ok(await field.evaluate(focus),'query focus '+width);
  const title=read.locator('strong');
  assert.ok(await title.evaluate(hit),'name '+width);
  await title.tap();await l('#inventory-picker').waitFor({state:'detached'});
  await key.press('Escape');await frame();await read.waitFor();
  assert.ok(await read.evaluate(focus),'read return '+width);
  assert.ok(await title.evaluate(hit),'return title '+width);
  await key.press('Tab');await frame();
  assert.ok(await take.evaluate(focus)&&await take.evaluate(hit),'add '+width);
  await holdEnter(p,take,async()=>{
   await frame();
   assert.equal(writes.length,0,'Holding Add must not confirm quantity');
   assert.ok(await l('#inventory-quantity').isVisible(),'Quantity remains open');
  });
  if(width===320&&height===568||width===568&&height===320){
   for(const id of ['inventory-quantity','inventory-add-save','inventory-add-back']){
    assert.ok(await l('#'+id).evaluate(el=>{
     const r=el.getBoundingClientRect(),d=el.closest('dialog').getBoundingClientRect();
     return r.top>=d.top&&r.bottom<=d.bottom&&el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
    }),id+' visible on first open');
   }
   assert.equal(await l('#inventory-quantity').getAttribute('aria-describedby'),'inventory-add-note');
   assert.match(await l('#inventory-add-note').innerText(),/Золото не списывается/);
  }
  await l('#inventory-quantity').fill('2');await frame();
  if(width===320&&height===568)await checkEditorRotation(p,l('#inventory-quantity'),l('#inventory-add-save'));
  assert.ok(await l('#inventory-quantity').evaluate(visibleGroup),'quantity group '+width);
  // Exercise both ways back on repeated visits to the same native dialog.
  let returned=false;
  await holdEnter(p,l('#inventory-add-back'),async()=>{
   if(!returned){await take.waitFor();returned=true;}
   await frame();
   assert.ok(await take.isVisible(),'Back must not reopen quantity');
   assert.ok(await take.evaluate(focus),'Return focus to Add');
  });
  assert.ok(await take.evaluate(focus)&&await take.evaluate(hit),'back button '+width);
  await take.tap();await l('#inventory-quantity').fill('2');
  await l('#inventory-add-back').tap();await take.waitFor();
  await take.tap();await l('#inventory-quantity').fill('2');
  try{
   for(let i=0;i<4;i++){
    await key.down('Escape');await frame();
    assert.ok(await take.isVisible()&&await take.evaluate(focus),'Escape '+width+' repeat '+i);
   }
  }finally{await key.up('Escape');}
  assert.ok(await take.evaluate(focus)&&await take.evaluate(hit),'quantity return '+width);
  assert.equal(await field.inputValue(),'Potion of Healing');
  await key.press('Escape');await frame();
  assert.ok(await add.evaluate(focus)&&await add.evaluate(hit),'close '+width);
  assert.equal(writes.length,0);
  console.log(width,height,'read, quantity and close OK');
 }

 // A short window keeps the filter row scrollable in both directions.
 await p.setViewportSize({width:320,height:212});await frame();await add.tap();await field.waitFor();
 const groups=l('[data-pick-group]');
 assert.ok(await groups.count()>1);
 for(let i=0;i<await groups.count();i++){
  await key.press('Tab');await frame();
  assert.ok(await groups.nth(i).evaluate(focus)&&await groups.nth(i).evaluate(hit),'filter '+i);
 }
 await field.fill('xyzнеизвестно');await field.press('Enter');
 const empty=l('#inventory-picker-status').filter({hasText:'Предметы не найдены'});
 await empty.waitFor();await frame();assert.ok(await empty.evaluate(hit));
 await p.route('**/api/catalog?*',route=>route.fulfill({status:503,body:'{}'}),{times:1});
 await field.fill('Potion of Healing');await field.press('Enter');
 const retry=l('#inventory-picker-retry');await retry.waitFor();await frame();
 assert.ok(await retry.evaluate(hit),'retry');await retry.tap();
 await read.waitFor();await frame();assert.ok(await read.evaluate(focus));
 assert.equal(writes.length,0);
 const commands=[];
 await p.route('**/api/inventory',async route=>{
  if(route.request().method()!=='POST')return route.continue();
  commands.push(route.request().postDataJSON());
  if(commands.length===2)return route.fulfill({status:503,body:'{}'});
  if(commands.length===3)return route.fulfill({status:429,body:'{}'});
  if(commands.length>3)return route.continue();
  const response=await route.fetch();
  assert.ok(response.ok());
  await route.abort('failed');
 });
 await take.tap();
 const qty=l('#inventory-quantity'),save=l('#inventory-add-save'),back=l('#inventory-add-back');
 await qty.fill('2');await frame();await key.press('Tab');await frame();
 assert.ok(await save.evaluate(focus));
 const before=await save.boundingBox();
 const reason=l('#inventory-add-save-reason');
 // Keep the touch path in large type and exercise auto-repeat in normal type.
 const confirm=async check=>{
  if(mode){await save.tap();await check();}
  else await holdEnter(p,save,check);
 };
 for(const expected of ['Нет ответа','Сбой сервера','Лимит']){
  const count=commands.length+1;
  await confirm(async()=>{
   await l('#inventory-add-save[data-catalog-save=retry]').waitFor();await frame();
   assert.equal(commands.length,count,'Retry requires a new key press');
  });
  assert.ok(await qty.isDisabled()&&await back.isDisabled());
  assert.equal(await reason.innerText(),expected);
  assert.ok(await reason.evaluate(el=>{
   const r=el.getBoundingClientRect(),button=el.closest('button').getBoundingClientRect();
   const bounds=document.querySelector('#dialog-content').getBoundingClientRect();
   return r.width>0&&r.height>0&&r.top>=Math.max(bounds.top,button.top)&&
    r.bottom<=Math.min(bounds.bottom,button.bottom)&&r.left>=button.left&&r.right<=button.right;
  }),'A lost response must be explained inside the visible button');
  assert.deepEqual(await save.boundingBox(),before,'Retry must not move the save target');
  assert.ok(await save.evaluate(hit)&&await save.evaluate(focus),'Retry keeps focus and accepts touch');
 }
 await confirm(async()=>{
  await l('#dialog').waitFor({state:'hidden'});await frame();
  assert.ok(!await l('#dialog').isVisible(),'Save must not reopen the picker');
 });
 assert.equal(commands.length,4);
 for(const command of commands.slice(1))assert.deepEqual(commands[0],command);
 await p.setViewportSize({width:820,height:1180});await frame();await go('play');
 const potion=l('[data-play-list="items"] .play-item').filter({hasText:'Зелье лечения'});
 await potion.first().waitFor();
 assert.equal(await potion.count(),1);
 assert.match(await potion.innerText(),/×\s*4\b/);
 await p.reload();await potion.first().waitFor();
 assert.equal(await potion.count(),1);
 assert.match(await potion.innerText(),/×\s*4\b/);
 console.log('lost reply, 503, 429, same button, same command, potion 2 → 4 after reload');
}finally{await b?.close();await f.stop()}
