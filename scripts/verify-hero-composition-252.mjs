import {overlayKeyboard} from './hero-keyboard-252.mjs';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';

const [pkg,...extra]=process.argv.slice(2);
if(!pkg||extra.length)throw Error('Usage: node scripts/verify-hero-composition-252.mjs PLAYWRIGHT_PACKAGE_JSON');
const {chromium}=createRequire(resolve(pkg))('playwright');
const origin='http://127.0.0.1:4337';
const endpoint=origin+'/api/character-biography';
const read=async()=>{
 const response=await fetch(origin+'/api/workspace');
 assert.equal(response.status,200);
 return response.json();
};

// Chromium emulates a keyboard updating the same uncommitted text range.
// Plain fill() cannot reproduce an interrupted composition.
async function check(browser,width,height,theme,current){
 const fixture=createQuickAccessFixture();
 const page=await browser.newPage({viewport:{width,height},isMobile:true,hasTouch:true});
 page.setDefaultTimeout(6000);
 const committed=Promise.withResolvers(),release=Promise.withResolvers();
 let timer;
 try{
  await new Promise((ok,fail)=>fixture.server.once('error',fail).listen(4337,'127.0.0.1',ok));
  const session=await page.context().newCDPSession(page);
  const errors=[],writes=[];
  page.on('pageerror',err=>errors.push(err.message));
  page.on('request',req=>{if(req.method()==='POST')writes.push(req.url())});
  await page.addInitScript(t=>localStorage.setItem('skaz-theme',t),theme);
  await page.goto(origin+'/#hero');
  await page.locator('#hero-jump-stats').waitFor();
  const start=await read();
  const base='Найти маяк';
  const sent=current==='goals'?base:'Посетить башню';
  const input=page.locator('#hero-bio-input-'+current);
  for(const key of new Set(['goals',current])){
   await page.locator('#hero-bio-edit-'+key).click();
   await page.locator('#hero-bio-input-'+key).fill(key===current?base:sent);
  }
  await page.route(endpoint,async route=>{
   try{
    const response=await route.fetch({timeout:5000});
    committed.resolve(response.status());
    await release.promise;
    await route.fulfill({response});
   }catch(error){committed.reject(error);throw error}
  },{times:1});
  await page.locator('#hero-bio-save-goals').click();
  const timeout=new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('missing save')),6000)});
  assert.equal(await Promise.race([committed.promise,timeout]),200);
  await input.focus();
  await overlayKeyboard(page,true);
  await input.press('End');
  await input.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
  const field=await input.elementHandle();
  const compose=text=>session.send('Input.imeSetComposition',{text,selectionStart:text.length,selectionEnd:text.length});
  await compose(' на ост');
  assert.equal(await input.inputValue(),base+' на ост');
  release.resolve();
  await page.locator(current==='goals'?'#hero-block-goals [role=status]':'#hero-bio-edit-goals').waitFor();
  await compose(' на острове');
  await session.send('Input.insertText',{text:' на острове'});
  const expected=base+' на острове';
  assert.equal(await input.inputValue(),expected);
  assert.ok(await field.evaluate(el=>el===document.activeElement));
  await overlayKeyboard(page,false);
  assert.deepEqual((await read()).characterBiography,{...start.characterBiography,goals:sent});
  assert.deepEqual(writes,[endpoint]);
  await page.locator('#hero-bio-save-'+current).click();
  await page.locator('#hero-bio-edit-'+current).waitFor();
  await page.reload();
  assert.equal(await page.locator('#hero-block-'+current+' .hero-biography-value').textContent(),expected);
  const end=await read();
  assert.deepEqual(end.characterBiography,{...start.characterBiography,goals:sent,[current]:expected});
  assert.equal(end.revision,start.revision+2);
  assert.deepEqual(writes,[endpoint,endpoint]);
  assert.deepEqual(errors,[]);
  console.log(width,height,theme,current,'composition and explicit save OK');
 }finally{
  clearTimeout(timer);
  release.resolve();
  await page.close();
  if(fixture.server.listening)await fixture.stop();
 }
}

const browser=await chromium.launch(process.env.SKAZ_QA_ENGINE?{executablePath:process.env.SKAZ_QA_ENGINE}:{channel:'msedge'});
try{
 for(const [w,h,t] of [[320,568,'coal'],[820,1180,'polar'],[1180,820,'atlas']]){
  for(const field of ['goals','backstory'])await check(browser,w,h,t,field);
 }
}finally{await browser.close()}
