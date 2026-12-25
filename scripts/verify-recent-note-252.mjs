import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';

const [pkg,mode]=process.argv.slice(2);
if(!pkg||mode&&mode!=='--large-type')throw Error('Usage: node scripts/verify-recent-note-252.mjs PLAYWRIGHT_PACKAGE [--large-type]');
const {chromium}=createRequire(resolve(pkg))('playwright');
const origin='http://127.0.0.1:4337';
const fixture=createQuickAccessFixture({chargedItem:true});
const browser=await chromium.launch({channel:'msedge',args:mode?['--blink-settings=minimumFontSize=24']:[]});
try{
 await new Promise((ok,fail)=>{fixture.server.once('error',fail);fixture.server.listen(4337,'127.0.0.1',ok)});
 const failures=[];
 for(const [width,height,theme] of [[820,1180,'coal'],[1180,820,'atlas'],[390,844,'polar'],[320,568,'coal'],[568,320,'atlas'],[844,390,'polar']]){
  const page=await browser.newPage({hasTouch:true,viewport:{width,height}});
  page.setDefaultTimeout(5000);
  try{
   await page.addInitScript(value=>localStorage.setItem('skaz-theme',value),theme);
   await page.goto(origin+'/#play');
   const ready=()=>page.locator('#sync-status[data-status=ready]').waitFor();
   const frame=()=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
   await ready();
   const trigger=page.locator('#play-note');
   const draft=page.locator('#quick-note-body');
   for(const key of ['Escape','Enter']){
    await page.setViewportSize({width,height});
    await trigger.evaluate(el=>el.scrollIntoView({block:'center'}));
    await trigger.press('Enter');
    await draft.waitFor();
    const text='Дорога к башне '+width+' '+key;
    const line='Вернуться утром';
    await page.keyboard.insertText(text);
    await page.keyboard.press('Shift+Enter');
    await page.keyboard.insertText(line);
    await page.keyboard.press('ArrowLeft');
    await page.setViewportSize({width:height,height:width});
    await frame();
    const expected=text+'\n'+line;
    assert.equal(await draft.inputValue(),expected);
    assert.deepEqual(await draft.evaluate(el=>[el===document.activeElement,el.selectionStart,el.selectionEnd]),
     [true,expected.length-1,expected.length-1]);
    await page.keyboard.press(key);
    await draft.waitFor({state:'hidden'});
    await ready();
    if(key==='Enter')await page.locator('[data-play-recent]').getByText(expected,{exact:true}).waitFor();
    await frame();
    await frame();
    if(key==='Enter'){
     const notice=page.locator('#toast.show');
     assert.equal(await notice.getAttribute('data-position'),'top');
     assert.equal(await notice.locator('[data-resource-status]').innerText(),'сохранено');
     assert.ok(!(await notice.textContent()).includes(text));
    }
    const result=await trigger.evaluate(el=>{
     const r=el.getBoundingClientRect();
     const hit=el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
     const toast=document.querySelector('#toast.show')?.getBoundingClientRect();
     const overlap=Boolean(toast&&toast.bottom>r.top&&toast.top<r.bottom&&toast.left<r.right&&toast.right>r.left);
     return {focus:document.activeElement.id,hit,overlap,top:r.top,bottom:r.bottom};
    });
    if(width===820&&key==='Enter'&&mode&&process.env.SKAZ_QA_SCREENSHOT)await page.screenshot({path:process.env.SKAZ_QA_SCREENSHOT});
    if(result.overlap||!result.hit||result.focus!=='play-note'||result.top<0||result.bottom>width)failures.push({width,key,...result});
   }
   const scenario={page,width,height,trigger,draft,frame,ready};
   await checkNextDraft(scenario,false);
   await checkNextDraft(scenario,true);
  }finally{await page.close()}
 }
 if(failures.length)console.log(failures);
 assert.equal(failures.length,0);
}finally{
 await browser.close();
 if(fixture.server.listening)await fixture.stop();
}

// The previous save must not close a new draft or move its caret.
async function checkNextDraft({page,width,height,trigger,draft,frame,ready},loseReply){
 const workspace=async()=> (await fetch(origin+'/api/workspace')).json();
 const before=await workspace();
 await page.setViewportSize({width,height});
 const gate=Promise.withResolvers(),saved=Promise.withResolvers();
 const sent=[];
 const url=origin+'/api/resources/change';
 await page.route(url,async route=>{
  const command=route.request().postDataJSON();
  if(command.resource.kind!=='note')return route.continue();
  sent.push(command);
  const response=await route.fetch({maxRedirects:0});
  saved.resolve(response.status());
  await gate.promise;
  if(loseReply&&sent.length===1)return route.abort('failed');
  await route.fulfill({response});
 });
 const first=(loseReply?'Мост ':'Тропа ')+width;
 try{
  await trigger.tap();
  await draft.fill(first);
  await page.locator('#quick-note-save').tap();
  assert.equal(await Promise.race([saved.promise,page.waitForTimeout(4000).then(()=>-1)]),200);
  assert.equal(await page.locator('#toast.show [data-resource-status]').textContent(),'в очереди');
  const committed=await workspace();
  assert.equal(committed.revision,before.revision+1);
  assert.equal(committed.state.notes.at(-1).text,first);
  await page.locator('[data-play-recent]').getByText(first,{exact:true}).waitFor();
  await trigger.tap();
  await draft.waitFor();
  await page.keyboard.insertText('Второй путь');
  await page.keyboard.press('Home');
  await page.keyboard.press('ArrowRight');
  await page.setViewportSize({width:height,height:width});
  await frame();
 }finally{gate.resolve()}
 if(loseReply)await page.locator('#resource-send:not([aria-disabled])').waitFor({state:'attached'});
 else await ready();
 await frame();
 assert.deepEqual(await draft.evaluate(el=>[document.activeElement===el,el.selectionStart,el.selectionEnd]),[true,1,1]);
 await page.keyboard.insertText('!');
 assert.equal(await draft.inputValue(),'В!торой путь');
 await page.keyboard.press(loseReply?'Enter':'Escape');
 await draft.waitFor({state:'hidden'});
 await ready();
 await frame();
 assert.ok(await trigger.evaluate(el=>el===document.activeElement));
 await page.reload();await ready();
 const expected=loseReply?[first,'В!торой путь']:[first];
 await page.locator('[data-play-recent]').getByText(expected.at(-1),{exact:true}).waitFor();
 await page.unroute(url);
 assert.equal(sent.length,loseReply?3:1);
 if(loseReply){
  assert.deepEqual(sent[1],sent[0]);
  assert.notEqual(sent[2].mutationId,sent[0].mutationId);
 }
 const after=await workspace();
 assert.equal(after.revision,before.revision+expected.length);
 assert.deepEqual(after.state.notes.slice(0,before.state.notes.length),before.state.notes);
 assert.deepEqual(after.state.notes.slice(before.state.notes.length).map(note=>note.text),expected);
 assert.ok(Array.isArray(before.state.journal));
 assert.deepEqual(after.state.journal,before.state.journal);
}
