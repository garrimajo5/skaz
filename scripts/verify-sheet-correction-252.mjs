import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {openStore} from '../server/store.mjs';
import {createApp} from '../server/app.mjs';
import {frame,resizeVisibleArea} from './summon-viewport-252.mjs';

async function visibleFocus(control){
 await frame(control.page());
 const status=await control.evaluate(el=>{
  const box=el.getBoundingClientRect(),v=visualViewport;
  const close=document.querySelector('#dialog .dialog-close').getBoundingClientRect();
  const clear=box.right<=close.left||box.left>=close.right||box.bottom<=close.top||box.top>=close.bottom;
  const hit=[box.left+8,box.right-8].every(x=>[box.top+3,box.bottom-3].every(y=>el.contains(document.elementFromPoint(x,y))));
  return {focus:document.activeElement===el,clear,hit,aboveKeyboard:box.top>=v.offsetTop-1&&box.bottom<=v.offsetTop+v.height+1};
 });
 assert.deepEqual(status,{focus:true,clear:true,hit:true,aboveKeyboard:true},control.toString()+' '+JSON.stringify(status));
}

async function checkReviewKeyboard(page,field,width,height){
 const confirm=page.locator('#sheet-confirm'),correct=page.locator('#sheet-correct');
 await field.focus();
 await page.setViewportSize({width:320,height:212});
 await visibleFocus(field);
 await confirm.focus();
 await visibleFocus(confirm);
 await page.setViewportSize({width,height:Math.max(height,640)});
 await resizeVisibleArea(page,212,42);
 await visibleFocus(confirm);
 await page.keyboard.press('Tab');
 await visibleFocus(correct);
 await resizeVisibleArea(page,212,0,'scroll');
 await visibleFocus(correct);
 await field.focus();
 await visibleFocus(field);
 // Scrolling away to read the warning must not snap back to the focused note.
 const content=page.locator('#dialog-content');
 await content.evaluate(el=>{el.scrollTop=0});
 await frame(page);
 assert.ok(await field.evaluate(el=>el.getBoundingClientRect().top>visualViewport.height));
 await resizeVisibleArea(page,224,0);
 assert.equal(await content.evaluate(el=>el.scrollTop),0);
 await resizeVisibleArea(page,null,null);
 await page.setViewportSize({width,height});
}

const {chromium}=createRequire(resolve(process.argv[2]))('playwright');
const large=process.argv.includes('--large-type');
const browser=await chromium.launch({
 ...(process.env.SKAZ_QA_ENGINE?{executablePath:process.env.SKAZ_QA_ENGINE}:{channel:'msedge'}),
 ignoreDefaultArgs:['--hide-scrollbars'],args:large?['--blink-settings=minimumFontSize=24']:[]
});
async function check(width,height,theme,changeValue){
 const classAdvancement=true;
 const store=openStore(':memory:',{campaignPeople:true,classAdvancement,coinWalletWrites:true});
 const server=createApp(store,{classAdvancement});
 const page=await browser.newPage({hasTouch:true,viewport:{width,height}});
 page.setDefaultTimeout(5000);
 try{
  await new Promise((ok,fail)=>server.once('error',fail).listen(4337,'127.0.0.1',ok));
  const writes=[],errors=[];
  page.on('request',req=>{if(req.method()==='POST')writes.push(new URL(req.url()).pathname)});
  page.on('pageerror',err=>errors.push(err.message));
  await page.addInitScript(t=>localStorage.setItem('skaz-theme',t),theme);
  await page.goto('http://127.0.0.1:4337/#hero');
  const edit=page.locator('#sheet-edit'),save=page.locator('#sheet-save');
  await edit.waitFor();
  await page.evaluate(()=>document.fonts.ready);
  const start=store.read().revision;
  const str=page.locator('#hero-number-str'),cha=page.locator('#hero-number-cha');
  const review=page.locator('#dialog .stats-review');
  const agree=review.locator('[data-rule-agree]');
  const note=review.locator('[data-rule-note]');
  const correct=async key=>{
   await review.locator('#sheet-correct').tap();
   await page.locator('#hero-number-'+key+':focus').waitFor();
   await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
   assert.ok(await page.evaluate(()=>{
    const el=document.activeElement,b=el.getBoundingClientRect();
    return el.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2));
   }),'Corrected number is reachable');
  };
  const goals=page.locator('#hero-bio-input-goals');
  await edit.tap();
  const initialGoal=await goals.inputValue();
  await goals.fill('Найти маяк');
  await str.fill('31');
  await cha.fill('32');
  await save.tap();
  await review.waitFor();
  // Change which warning comes first and keep only the matching choice.
  const index=changeValue?1:0;
  await agree.nth(index).check();
  await note.nth(index).fill('Благословение');
  // Closing a review is not the sheet's Cancel button.
  if(changeValue)await page.locator('#dialog .dialog-close').tap();
  else await page.keyboard.press('Escape');
  await review.waitFor({state:'hidden'});
  assert.equal(store.read().revision,start);
  assert.deepEqual(writes,[]);
  assert.equal(await goals.inputValue(),'Найти маяк');
  await save.tap();
  await review.waitFor();
  assert.equal(await note.nth(index).inputValue(),'Благословение');
  assert.equal(await agree.nth(index).isChecked(),true);
  await correct(changeValue?'str':'cha');
  const fixed=changeValue?str:cha,kept=changeValue?cha:str;
  const resetLastNote=width===1180&&process.argv.includes('--agreements')&&process.argv.includes('--concurrent');
  if(resetLastNote)await goals.fill(initialGoal);
  await fixed.fill('16');
  await save.tap();
  await review.waitFor();
  assert.equal(await agree.count(),1);
  assert.ok(await agree.isChecked());
  assert.equal(await note.inputValue(),'Благословение');
  await checkReviewKeyboard(page,note,width,height);
  assert.equal(await note.inputValue(),'Благословение');
  assert.equal(store.read().revision,start);
  assert.deepEqual(writes,[]);
  if(process.argv.includes('--concurrent')){
   const compare=process.argv.includes('--agreements');
   const different=compare&&width===568;
   const keep=compare&&!different&&changeValue;
   const remoteNote='Амулет <солнца> & кольцо';
   const other=await browser.newPage();
   try{
    await other.goto('http://127.0.0.1:4337/#hero');
    await other.locator('#sheet-edit').click();
    await other.locator('#hero-number-str').fill(await str.inputValue());
    await other.locator('#hero-number-cha').fill(await cha.inputValue());
    if(different)await other.locator('#hero-number-str').fill('35');
    if(changeValue)await other.locator('#hero-number-speed').fill('40');
    await other.locator('#sheet-save').click();
    if(compare){
     await other.locator('[data-rule-agree]').check();
     await other.locator('[data-rule-note]').fill(remoteNote);
    }
    await other.locator('#sheet-confirm').click();
    await other.locator('#sheet-edit').waitFor();
   }finally{await other.close()}
   await review.locator('#sheet-confirm').tap();
   await page.locator('#sync-status[data-state=problem]').waitFor();
   await page.locator('#session-menu-trigger').tap();
   await page.locator('#sync-current').tap();
   await page.locator('#discard-draft').tap();
   await page.locator('#sync-status[data-state=ready]').waitFor();
   await page.keyboard.press('Escape');
   assert.equal(store.read().revision,start+1);
   await save.tap();
   await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
   if(compare){
    const comparison=page.locator('.sheet-agreement-changes');
    await comparison.waitFor();
    assert.ok((await comparison.innerText()).includes(remoteNote));
    assert.ok((await comparison.innerText()).includes('Благословение'));
    const choice=comparison.getByRole('checkbox');
    assert.equal(await choice.count(),different?0:1);
    if(keep)await choice.check();
    await page.locator('#sheet-keep-draft').tap();
    assert.equal(store.read().revision,start+1);
    await save.tap();
    await comparison.waitFor();
    if(!different)assert.equal(await choice.isChecked(),false);
    if(keep)await choice.check();
   }
   if(changeValue||compare){
    await page.locator('#sheet-refresh-stats').tap();
    if(different)assert.equal(await str.inputValue(),'35');
    await save.tap();
   }
   if(!compare||keep){
    await review.waitFor();
    assert.equal(store.read().revision,start+1);
    assert.ok(await agree.isChecked());
    assert.equal(await note.inputValue(),'Благословение');
    if(resetLastNote){
     assert.ok(await save.getAttribute('aria-description'));
     await note.fill(remoteNote);
     await page.keyboard.press('Escape');
     await review.waitFor({state:'hidden'});
     assert.equal(await save.getAttribute('aria-description'),null);
     assert.equal(store.read().revision,start+1);
     assert.equal(store.read().characterStats.ruleAcknowledgements[0].note,remoteNote);
     assert.deepEqual(errors,[]);
     console.log(width,height,'last note reset, no draft marker or extra write');
     return;
    }
    await review.locator('#sheet-confirm').tap();
   }
   await edit.waitFor();
   await page.reload();
   await edit.waitFor();
   assert.equal(store.read().revision,start+2);
   assert.equal(store.read().characterStats.ruleAcknowledgements[0].note,compare&&!keep?remoteNote:'Благословение');
   if(changeValue)assert.equal(store.read().characterStats.speed,40);
   assert.deepEqual(errors,[]);
   console.log(width,height,theme,'rival, confirm note and preserve speed OK');
   return;
  }
  if(changeValue){
   await correct('cha');
   await kept.fill('33');
   await save.tap();
   await review.waitFor();
   assert.equal(await agree.isChecked(),false);
   assert.equal(await note.inputValue(),'');
  }
  await review.locator('#sheet-confirm').tap();
  await edit.waitFor();
  assert.equal(store.read().revision,start+1);
  assert.deepEqual(writes,['/api/character-biography']);
  const rows=store.read().characterStats.ruleAcknowledgements??[];
  assert.deepEqual(rows.map(row=>[row.key,row.note]),changeValue?[]:[['ability:str','Благословение']]);
  assert.equal(store.read().characterBiography.goals,'Найти маяк');
  await page.reload();
  await edit.tap();
  assert.equal(await kept.inputValue(),changeValue?'33':'31');
  assert.equal(await fixed.inputValue(),'16');
  assert.equal(await goals.inputValue(),'Найти маяк');
  if(!changeValue){
   // Correct the second number back to its saved value. A changed note is still a draft.
   await cha.fill('32');
   await save.tap();
   await review.waitFor();
   assert.ok(await agree.first().isChecked());
   await note.first().fill('Условие изменилось');
   await correct('cha');
   await cha.fill('16');
   await save.tap();
   await review.waitFor();
   assert.equal(await note.inputValue(),'Условие изменилось');
   await review.locator('#sheet-confirm').tap();
   await edit.waitFor();
   assert.equal(store.read().characterStats.ruleAcknowledgements[0].note,'Условие изменилось');
   assert.equal(store.read().revision,start+2);
   await edit.tap();
  }
  await cha.fill('34');
  await save.tap();
  await review.waitFor();
  await agree.last().check();
  await note.last().fill('Только черновик');
  await correct('cha');
  const revision=store.read().revision;
  await page.locator('#sheet-cancel').tap();
  await edit.tap();
  await cha.fill('34');
  await save.tap();
  await review.waitFor();
  assert.equal(await agree.last().isChecked(),false);
  assert.equal(await note.last().inputValue(),'');
  assert.equal(store.read().revision,revision);
  assert.deepEqual(errors,[]);
  console.log(width,height,theme,'correction, note, reload OK');
 }finally{
  await page.close();
  server.closeAllConnections();server.close();store.close();
 }
}
// A new agreement at the old score is independent of the draft at the new score.
async function independentScore(){
 const store=openStore(':memory:');
 const server=createApp(store);
 const origin='http://127.0.0.1:4337';
 const a=await browser.newPage({viewport:{width:390,height:844}}),b=await browser.newPage();
 for(const page of [a,b])page.setDefaultTimeout(5000);
 try{
  await new Promise((ok,fail)=>server.once('error',fail).listen(4337,'127.0.0.1',ok));
  await a.goto(origin+'/#hero');
  await a.locator('#sheet-edit').click();
  const str=a.locator('#hero-number-str');
  await str.fill('31');
  await a.locator('#sheet-save').click();
  await a.locator('#sheet-confirm').click();
  await a.locator('#sheet-edit').click();
  const start=store.read().revision;
  await str.fill('32');
  await a.locator('#sheet-save').click();
  await a.locator('[data-rule-agree]').check();
  await a.locator('[data-rule-note]').fill('Мой пояс для 32');
  await b.goto(origin+'/#hero');
  await b.locator('#sheet-edit').click();
  await b.locator('#hero-number-speed').fill('40');
  await b.locator('#sheet-save').click();
  await b.locator('[data-rule-agree]').check();
  await b.locator('[data-rule-note]').fill('Амулет для 31');
  await b.locator('#sheet-confirm').click();
  await b.locator('#sheet-edit').waitFor();
  await a.locator('#sheet-confirm').click();
  await a.locator('#sync-status[data-state=problem]').waitFor();
  await a.locator('#session-menu-trigger').click();
  await a.locator('#sync-current').click();
  await a.locator('#discard-draft').click();
  await a.locator('#sync-status[data-state=ready]').waitFor();
  await a.keyboard.press('Escape');
  await a.locator('#sheet-save').click();
  await a.locator('#sheet-refresh-stats').waitFor();
  assert.equal(await a.locator('[data-keep-agreement]').count(),0);
  await a.locator('#sheet-refresh-stats').click();
  assert.equal(await str.inputValue(),'32');
  await a.locator('#sheet-save').click();
  assert.equal(await a.locator('[data-rule-note]').inputValue(),'Мой пояс для 32');
  assert.equal(store.read().revision,start+1);
  await a.locator('#sheet-confirm').click();
  await a.locator('#sheet-edit').waitFor();
  const {characterStats,revision}=store.read();
  assert.equal(revision,start+2);
  assert.equal(characterStats.abilities.str,32);
  assert.equal(characterStats.speed,40);
  assert.equal(characterStats.ruleAcknowledgements[0].note,'Мой пояс для 32');
  console.log('Independent note at a different score OK');
 }finally{
  await a.close();await b.close();
  server.closeAllConnections();server.close();store.close();
 }
}
try{
 if(process.argv.includes('--agreements'))await independentScore();
 await check(390,844,'polar',false);
 await check(320,568,'coal',true);
 await check(568,320,'atlas',false);
 await check(820,1180,'coal',false);
 await check(1180,820,'atlas',true);
 await check(1512,982,'polar',false);
}finally{await browser.close()}
