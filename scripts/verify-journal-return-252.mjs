import {createFieldFixture} from './field-fixture.mjs';
import {createApp} from '../server/app.mjs';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';

if(!process.argv[2])throw Error('Usage: node scripts/verify-journal-return-252.mjs PLAYWRIGHT_PACKAGE_JSON [--note]');
const {chromium}=createRequire(resolve(process.argv[2]))('playwright');
const directNote=process.argv[3]==='--note';
const origin='http://127.0.0.1:4337';
const settle=page=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
const profiles=[[390,844,'polar'],[820,1180,'coal'],[1180,820,'atlas'],[320,568,'coal'],[1512,982,'polar'],[568,320,'atlas']];

// Rotating this short window tests Undo when even the saved message cannot fit.
if(directNote)profiles.push([320,240,'coal']);

async function verify(browser,width,height,theme){
 const store=createFieldFixture({campaignPeople:true});
 const server=createApp(store);
 const page=await browser.newPage({viewport:{width,height},hasTouch:true,forcedColors:theme==='atlas'?'active':'none'});
 page.setDefaultTimeout(7500);
 try{
  await new Promise((ok,fail)=>server.once('error',fail).listen(4337,'127.0.0.1',ok));
  const before=store.read(),failures=[];
  page.on('pageerror',error=>failures.push(error.message));
  await page.addInitScript(value=>localStorage.setItem('skaz-theme',value),theme);
  await page.goto(origin+'/#journal');
  const list=page.locator('#proposal-results'),buttons=list.locator('[data-review-proposal]');
  const filter=page.locator('#proposal-filter');
  const visible=async(control,where)=>{
   await settle(page);
   const p=await control.evaluate(el=>{
    const rect=el.getBoundingClientRect();
    const nav=document.querySelector('.bottomnav');
    const limit=!el.closest('dialog')&&nav?.getClientRects().length?nav.getBoundingClientRect().top:visualViewport.height;
    return {focused:el===document.activeElement,active:document.activeElement?.id||document.activeElement?.tagName,
     top:rect.top,bottom:rect.bottom,limit,hit:el.contains(document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2))};
   });
   if(process.env.SKAZ_QA_SCREENSHOTS&&width===390&&where!=='empty'&&await page.evaluate(()=>parseFloat(getComputedStyle(document.body).fontSize)>=24)){
    await page.screenshot({path:resolve(process.env.SKAZ_QA_SCREENSHOTS,where.replace(' ','-')+'.png')});
   }
   assert.ok(p.focused&&p.hit&&p.top>=-1&&p.bottom<=p.limit+1,where+' '+width+' '+JSON.stringify(p));
  };
  const create=page.locator('#new-proposal');
  const source=page.locator('#proposal-source');
  const title=page.locator('#proposal-title');
  const text='Смотритель нашёл следы у западных ворот';
  const heading='Следы у ворот';
  const rotate=async(w,h)=>{await page.setViewportSize({width:w,height:h});await settle(page)};
  if(directNote&&width===390)await checkShortNoteFocus(page,width,height,rotate);
  if(directNote){
   await verifyNote(page,store,before,width,height,theme,rotate,visible);
   assert.deepEqual(failures,[]);
   console.log('note',width,height,theme,'OK');
   return;
  }
  await create.press('Enter');
  await source.fill(text);
  await page.locator('#proposal-speaker').fill('Смотритель');
  await page.locator('#proposal-minute').fill('17');
  await title.fill(heading);
  await page.keyboard.press('Home');
  await page.keyboard.press('ArrowRight');
  await rotate(height,width);
  assert.deepEqual(await title.evaluate(el=>[document.activeElement===el,el.selectionStart]),[true,1]);
  await page.keyboard.press('Escape');
  await title.waitFor({state:'hidden'});
  await visible(create,'close create');
  assert.equal(store.read().revision,before.revision);
  await create.tap();
  assert.equal(await title.inputValue(),heading);
  assert.equal(await source.inputValue(),text);
  const submit=page.locator('#proposal-form button[type=submit]');
  await submit.focus();
  await rotate(width,height);
  await page.keyboard.press('Enter');
  await title.waitFor({state:'hidden'});
  await buttons.first().waitFor();
  await visible(create,'created');
  const proposal=store.proposals().proposals.find(p=>p.suggestion.title===heading);
  assert.equal(proposal.status,'pending');
  assert.equal(proposal.source.offsetMs,1020000);
  assert.equal(proposal.source.speaker,'Смотритель');
  assert.equal(store.read().revision,before.revision+1);
  assert.deepEqual(store.read().state.journal,before.state.journal);
  const review=list.locator('[data-review-proposal="'+proposal.id+'"]');
  await review.press('Enter');
  const body=page.locator('#review-text');
  await body.waitFor();
  assert.equal(await body.inputValue(),text);
  await body.fill('Другая запись');
  await rotate(height,width);
  await page.keyboard.press('Escape');
  await body.waitFor({state:'hidden'});
  await visible(review,'close review');
  assert.equal(store.read().revision,before.revision+1);
  await review.tap();
  assert.equal(await body.inputValue(),text);
  await body.fill('Свежие следы');
  await page.locator('#proposal-review button[type=submit]').focus();
  await rotate(width,height);
  await page.keyboard.press('Enter');
  await body.waitFor({state:'hidden'});
  await review.waitFor({state:'detached'});
  await visible(filter,'empty');
  const after=store.read();
  assert.equal(after.revision,before.revision+2);
  assert.deepEqual(after.context,before.context);
  assert.equal(after.state.hp,before.state.hp);
  assert.deepEqual(after.state.slots,before.state.slots);
  assert.equal(after.state.journal.length,before.state.journal.length+1);
  assert.equal(after.state.journal[0].text,'Свежие следы');
  assert.equal(store.proposals().proposals.find(p=>p.id===proposal.id).status,'accepted');
  assert.deepEqual(after.state.journal.slice(1),before.state.journal);
  assert.equal(after.state.journal[0].time,'00:17');
  assert.deepEqual(after.state.notes,before.state.notes);
  assert.deepEqual(failures,[]);
  console.log(width,height,theme,'OK');
 }finally{
  await page.close();
  server.closeAllConnections();server.close();store.close();
 }
}

async function checkShortNoteFocus(page,width,height,rotate){
 // A keyboard can open in a shallow viewport without another resize after Tab.
 for(const [w,h] of [[390,260],[568,250]]){
  await rotate(w,h);
  await page.locator('#add-note').press('Enter');
  const field=page.locator('#note-body');
  await field.waitFor();
  await page.keyboard.press('Tab');
  await page.keyboard.type('Test');
  for(const [control,key] of [[field,'Tab'],[page.locator('#save-note'),'Shift+Tab'],[field,null]]){
   await settle(page);
   const info=await control.evaluate(el=>{
    const rect=el.getBoundingClientRect();
    const area=el.closest('#dialog-content').getBoundingClientRect();
    const hit=y=>el.contains(document.elementFromPoint(rect.x+rect.width/2,y));
    return {focus:document.activeElement===el,inside:rect.top>=area.top-1&&rect.bottom<=area.bottom+1,
     first:hit(rect.top+4),last:hit(rect.bottom-4)};
   });
   assert.ok(Object.values(info).every(Boolean),JSON.stringify({w,h,control:String(control),info}));
   if(key)await page.keyboard.press(key);
  }
  assert.equal(await field.inputValue(),'Test');
  await page.keyboard.press('Escape');
  await field.waitFor({state:'hidden'});
 }
 await rotate(width,height);
}

async function verifyNote(page,store,before,width,height,theme,rotate,visible){
 const keyboard=async open=>{
  await page.evaluate(value=>{
   if(value)Object.defineProperty(visualViewport,'height',{configurable:true,value:180});
   else delete visualViewport.height;
   visualViewport.dispatchEvent(new Event('resize'));
  },open);
  await settle(page);
 };
 const note=page.locator('#add-note');
 const field=page.locator('#note-body');
 const save=page.locator('#save-note');
 const reminder='Сверить список припасов перед дорогой';
 for(const commit of [false,true]){
  await rotate(width,height);
  if(commit)await note.tap();
  else await note.press('Enter');
  await field.fill(reminder);
  await page.keyboard.press('Control+Home');
  await page.keyboard.press('ArrowRight');
  await rotate(height,width);
  await visible(field,'note-field');
  assert.deepEqual(await field.evaluate(el=>[document.activeElement===el,el.selectionStart,el.value]),[true,1,reminder]);
  await keyboard(true);
  await visible(field,'keyboard-field');
  await page.keyboard.press('Tab');
  await visible(save,'keyboard-save');
  await keyboard(false);
  await rotate(width,height);
  await visible(save,'save-note');
  await rotate(height,width);
  await visible(save,'rotated-save');
  if(commit)await page.keyboard.press('Enter');
  else await page.keyboard.press('Escape');
  await field.waitFor({state:'hidden'});
  await page.locator('#sync-status[data-state=ready]').waitFor({state:'attached'});
  await visible(note,commit?'saved-note':'cancel-note');
  const updated=store.read();
  assert.equal(updated.revision,before.revision+Number(commit));
  if(commit){
   assert.equal(updated.state.notes.at(-1).text,reminder);
   assert.deepEqual(updated.state.notes.slice(0,-1),before.state.notes);
  }else assert.deepEqual(updated.state.notes,before.state.notes);
  for(const name of ['hp','slots','journal'])assert.deepEqual(updated.state[name],before.state[name]);
  if(commit){
   const undo=page.locator('#toast.show #undo');
   await undo.waitFor();
   assert.equal(await page.locator('#toast').getAttribute('data-position'),'top');
   if(theme==='atlas'){
    await undo.focus();
    await page.keyboard.press('Enter');
   }else await undo.tap();
   await page.waitForFunction(()=>document.querySelector('#toast.show')?.textContent.startsWith('Отмена:'));
   await visible(note,'undo-note');
   const restored=store.read();
   assert.equal(restored.revision,before.revision+2);
   for(const name of ['notes','hp','slots','journal'])assert.deepEqual(restored.state[name],before.state[name]);
  }
 }
}

// The server commits both writes. Only their first responses are lost.
async function retryPersonal(browser,width,height,theme){
 const store=createFieldFixture({campaignPeople:true});
 const server=createApp(store);
 const page=await browser.newPage({viewport:{width,height},hasTouch:true});
 page.setDefaultTimeout(7500);
 try{
  await new Promise((ok,fail)=>server.once('error',fail).listen(4337,'127.0.0.1',ok));
  const before=store.read(),failures=[];
  page.on('pageerror',error=>failures.push(error.message));
  await page.addInitScript(value=>localStorage.setItem('skaz-theme',value),theme);
  await page.goto(origin+'/#journal');
  const create=page.locator('#new-proposal');
  await create.tap();
  await page.locator('#proposal-source').fill('Смотритель упомянул старый тоннель');
  await page.locator('#proposal-title').fill('Тоннель');
  await page.locator('#proposal-target').selectOption('personal-note');
  const retry=async(path,submit,revision)=>{
   const requests=[],statuses=[];
   const endpoint=origin+'/api/proposals'+path;
   await page.route(endpoint,async route=>{
    if(route.request().method()!=='POST')return route.continue();
    requests.push(route.request().postDataJSON());
    const response=await route.fetch({maxRedirects:0});
    statuses.push(response.status());
    if(requests.length===1)return route.abort('failed');
    return route.fulfill({response});
   });
   await submit.tap();
   const repeat=page.locator('#sync-retry');
   await repeat.waitFor({state:'attached'});
   assert.equal(store.read().revision,revision);
   assert.equal(requests.length,1);
   assert.ok(requests[0].mutationId);
   if(!await repeat.isVisible())await page.locator('#session-menu-trigger').tap();
   await repeat.tap();
   await page.locator('#sync-status[data-state=ready]').waitFor({state:'attached'});
   await repeat.waitFor({state:'detached'});
   assert.equal(requests.length,2);
   assert.deepEqual(requests[1],requests[0]);
   assert.ok(statuses.length===2&&statuses.every(code=>code>=200&&code<300));
   assert.equal(store.read().revision,revision);
   await page.unroute(endpoint);
   if(await page.locator('#session-menu[open]').count())await page.keyboard.press('Escape');
  };
  await retry('',page.locator('#proposal-form button[type=submit]'),before.revision+1);
  const items=()=>store.proposals().proposals.filter(item=>item.suggestion.title==='Тоннель');
  assert.equal(items().length,1);
  assert.equal(items()[0].suggestion.kind,'personal-note');
  assert.deepEqual(store.read().state.notes,before.state.notes);
  const review=page.locator('[data-review-proposal="'+items()[0].id+'"]');
  await review.tap();
  await page.locator('#review-text').fill('Проверить тоннель');
  await page.setViewportSize({width:height,height:width});
  await retry('/decide',page.locator('#proposal-review button[type=submit]'),before.revision+2);
  await review.waitFor({state:'detached'});
  await page.reload();
  await create.tap();
  assert.equal(await page.locator('#proposal-source').inputValue(),'');
  assert.equal(items().length,1);
  assert.equal(items()[0].status,'accepted');
  const after=store.read();
  assert.equal(after.revision,before.revision+2);
  assert.deepEqual(after.context,before.context);
  for(const field of ['hp','slots','journal'])assert.deepEqual(after.state[field],before.state[field]);
  assert.equal(after.state.notes[0].text,'Проверить тоннель');
  assert.deepEqual(after.state.notes.slice(1),before.state.notes);
  assert.deepEqual(failures,[]);
  console.log('retry',width,height,theme,'OK');
 }finally{
  await page.close();
  server.closeAllConnections();server.close();store.close();
 }
}

for(const size of [24,0]){
 const browser=await chromium.launch({...(process.env.SKAZ_QA_ENGINE?{executablePath:process.env.SKAZ_QA_ENGINE}:{channel:'msedge'}),ignoreDefaultArgs:['--hide-scrollbars'],args:size?['--blink-settings=minimumFontSize=24']:[]});
 try{
  for(const profile of profiles)await verify(browser,...profile);
  if(!directNote)for(const profile of profiles.slice(0,3))await retryPersonal(browser,...profile);
 }
 finally{await browser.close();}
}
