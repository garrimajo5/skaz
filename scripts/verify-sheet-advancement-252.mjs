import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {openStore} from '../server/store.mjs';
import {createApp} from '../server/app.mjs';

const {chromium}=createRequire(resolve(process.argv[2]))('playwright');
const large=process.argv.includes('--large-type');
const browser=await chromium.launch({
 ...(process.env.SKAZ_QA_ENGINE?{executablePath:process.env.SKAZ_QA_ENGINE}:{channel:'msedge'}),
 ignoreDefaultArgs:['--hide-scrollbars'],args:large?['--blink-settings=minimumFontSize=24']:[]
});
async function check(width,height,theme,defaults){
 const classAdvancement=true;
 const store=openStore(':memory:',{campaignPeople:true,classAdvancement,coinWalletWrites:true});
 const server=createApp(store,{classAdvancement});
 const page=await browser.newPage({hasTouch:true,viewport:{width,height}});
 page.setDefaultTimeout(5000);
 try{
  await new Promise((ok,fail)=>server.once('error',fail).listen(4337,'127.0.0.1',ok));
  const writes=[],errors=[];
  page.on('request',req=>{if(['POST','PUT'].includes(req.method()))writes.push(new URL(req.url()).pathname)});
  page.on('pageerror',err=>errors.push(err.message));
  await page.addInitScript(t=>localStorage.setItem('skaz-theme',t),theme);
  await page.goto('http://127.0.0.1:4337/#hero');
  const edit=page.locator('#sheet-edit'),save=page.locator('#sheet-save');
  await edit.waitFor();
  await page.evaluate(()=>document.fonts.ready);
  let start=store.read().revision,originalName;
  const undoProfile=process.argv.includes('--undo-profile');
  const advance=page.locator('#advance-class');
  const fill=page.getByRole('button',{name:'Заполнить характеристики',exact:true});
  const first=page.locator('#hero-number-str');
  const initiative=page.locator('#hero-number-initiative');
  const goals=page.locator('#hero-bio-input-goals');
  const dialog=page.locator('#dialog');
  const returnToSheet=async()=>{
   await advance.tap();
   await fill.press('Enter');
   await dialog.waitFor({state:'hidden'});
   await page.locator('#hero-number-str:focus').waitFor();
   await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
   assert.ok(await first.evaluate(el=>{
    const b=el.getBoundingClientRect();
    return el.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2));
   }),'Strength visible');
   assert.match(await first.getAttribute('aria-describedby'),/sheet-stats-hint/);
   assert.match(await page.locator('#sheet-stats-hint').innerText(),/перед повышением/);
   assert.ok(await save.getAttribute('aria-description'));
   assert.equal(store.read().revision,start);
  };

  // With no open sheet, preserve the standalone editor and its recovery path.
  await advance.tap();
  await fill.tap();
  await page.locator('#stats-str:focus').waitFor();
  await page.keyboard.press('Escape');
  await dialog.waitFor({state:'hidden'});
  await edit.tap();
  await returnToSheet();
  await page.locator('#sheet-cancel').tap();
  await edit.waitFor();
  assert.equal(store.read().revision,start);
  await edit.tap();
  assert.equal(await save.getAttribute('aria-description'),null);
  const number=defaults?await initiative.inputValue():'13';
  if(!defaults){
   await initiative.fill(number);
   await goals.fill('Путь на север');
   for(const id of ['edit-hero-health','edit-sheet','edit-profile']){
    await page.locator('#'+id).tap();
    if(id==='edit-profile'){
     originalName=await page.locator('#profile-name').inputValue();
     await page.locator('#profile-name').fill('Лис');
     await page.locator('#save-profile').tap();
    }else if(id==='edit-hero-health'){
     await page.locator('#resource-hp').fill('20');
     await page.locator('#resource-check').tap();
     await page.locator('#resource-confirm').tap();
    }else{
     await page.locator('#sheet-ancestry').fill('Эльф');
     await page.locator('#sheet-class').fill('Бард');
     await page.getByText('Проверить лист',{exact:true}).tap();
     await page.locator('#sheet-confirm').tap();
    }
    await dialog.waitFor({state:'hidden'});
    await page.locator('#'+id+':focus').waitFor();
    start++;
    assert.equal(store.read().revision,start);
    assert.equal(await initiative.inputValue(),number);
    assert.equal(await goals.inputValue(),'Путь на север');
   }
   assert.deepEqual(writes,['/api/workspace','/api/character-sheet','/api/workspace']);
   writes.length=0;
  }
  const story=page.locator('#hero-bio-input-backstory');
  const long=undoProfile||process.argv.includes('--long');
  const extra=id=>id.padEnd(3998,'я')+'🔥Север';
  if(long){
   await goals.fill(extra('Цели'));
   await story.fill(extra('История'));
   await page.setViewportSize({width:height,height:width});
  }
  await returnToSheet();
  if(long){
   assert.equal(await initiative.inputValue(),number);
   assert.equal(await goals.inputValue(),extra('Цели'));
   assert.equal(await story.inputValue(),extra('История'));
   assert.equal(await page.locator('textarea[aria-invalid=true]').count(),2);
   await page.setViewportSize({width,height});
   for(const [id,field,text] of [['goals',goals,defaults?'':'Путь на север'],['backstory',story,'Остров']]){
    await save.tap();
    await page.locator('#hero-bio-input-'+id+':focus').waitFor();
    await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
    const targets=['#hero-jump-'+id,'#sheet-save','#sheet-cancel','#hero-bio-input-'+id];
    if(!defaults&&id==='goals')targets.push('#undo');
    for(const target of targets)assert.ok(await page.locator(target).evaluate(el=>{
     const b=el.getBoundingClientRect();
     return el.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2));
    }),target+' after '+id);
    if(!defaults&&id==='goals'){
     const hint=await page.locator('#hero-bio-input-'+id+'-error').boundingBox();
     const undo=await page.locator('#undo').boundingBox();
     assert.ok(hint&&undo&&(hint.y+hint.height<=undo.y||undo.y+undo.height<=hint.y||
      hint.x+hint.width<=undo.x||undo.x+undo.width<=hint.x),'Undo overlaps the character count');
    }
    assert.deepEqual(writes,[]);
    assert.equal(store.read().revision,start);
    if(undoProfile&&!defaults&&id==='goals'){
     const changed=page.waitForResponse(r=>r.request().method()==='PUT'&&new URL(r.url()).pathname==='/api/workspace');
     await page.locator('#undo').tap();
     assert.ok((await changed).ok());
     await page.locator('#toast.show #undo').waitFor({state:'hidden'});
     assert.deepEqual(writes,['/api/workspace']);
     writes.length=0;
     start++;
     assert.equal(store.read().revision,start);
     assert.equal(await initiative.inputValue(),number);
     assert.equal(await goals.inputValue(),extra('Цели'));
     assert.equal(await story.inputValue(),extra('История'));
    }
    await field.fill(text);
    assert.equal(await field.getAttribute('aria-invalid'),null);
   }
  }
  assert.equal(await initiative.inputValue(),number);
  assert.equal(await goals.inputValue(),defaults?'':'Путь на север');
  assert.deepEqual(writes,[]);
  await save.tap();
  await edit.waitFor();
  assert.deepEqual(writes,['/api/character-biography']);
  assert.equal(store.read().revision,start+1);
  assert.equal(store.read().characterStats.initiative,Number(number));
  await page.reload();
  await advance.tap();
  if(defaults)await page.getByText('Заполнить класс и уровень',{exact:true}).waitFor();
  else{
   await page.locator('#dialog').waitFor();
   await dialog.getByText('Следующая глава твоей истории',{exact:true}).waitFor();
   const title=await dialog.innerText();
   const expected=undoProfile?originalName:'Лис';
   assert.ok(expected.trim());
   assert.ok(title.replace(/\s+/g,' ').includes(expected+' Уровень 1 → 2'));
  }
  assert.equal(await fill.count(),0);
  await page.keyboard.press('Escape');
  await edit.tap();
  assert.equal(await goals.inputValue(),defaults?'':'Путь на север');
  assert.equal(await initiative.inputValue(),number);
  if(long)assert.equal(await story.inputValue(),'Остров');
  assert.deepEqual(errors,[]);
  console.log(width,height,theme,{defaults,long,undoProfile},'standalone, cancel, focus, save and reload OK');
 }finally{
  await page.close();
  server.closeAllConnections();server.close();store.close();
 }
}
try{
 if(process.argv.includes('--undo-profile')){
  await check(320,212,'coal',false);
  await check(375,260,'coal',false);
  await check(480,320,'atlas',false);
  await check(600,421,'atlas',false);
  await check(540,300,'polar',false);
 }
 await check(390,844,'polar',false);
 await check(320,568,'coal',true);
 await check(568,320,'atlas',false);
 await check(820,1180,'coal',false);
 await check(1180,820,'atlas',true);
 await check(1512,982,'polar',false);
}finally{await browser.close()}
