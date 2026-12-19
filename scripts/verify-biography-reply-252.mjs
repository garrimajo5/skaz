import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createFieldFixture} from './field-fixture.mjs';
import {createApp} from '../server/app.mjs';

const [playwright,executable,...extra]=process.argv.slice(2);
if(!playwright||extra.length)throw Error('Usage: node scripts/verify-biography-reply-252.mjs ABSOLUTE_PLAYWRIGHT_PACKAGE_JSON [CHROMIUM_EXECUTABLE]');
const {chromium}=createRequire(resolve(playwright))('playwright');
const origin='http://127.0.0.1:4337';
const endpoint=origin+'/api/character-biography';
const profiles=[
 [1512,982,'polar','edit-stats','stats-form'],
 [1180,820,'coal','edit-sheet','sheet-form'],
 [820,1180,'atlas','edit-hero-health','resource-hp'],
 [320,568,'coal','edit-profile','profile-name'],
];

async function check(browser,[width,height,theme,control,dialogTarget]){
 const store=createFieldFixture();
 const server=createApp(store);
 let page,release;
 try{
  await new Promise((ok,fail)=>{server.once('error',fail);server.listen(4337,'127.0.0.1',ok)});
  page=await browser.newPage({viewport:{width,height}});
  page.setDefaultTimeout(7500);
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.addInitScript(theme=>localStorage.setItem('skaz-theme',theme),theme);
  await page.goto(origin+'/#hero');
  const field=page.locator('#hero-bio-input-goals');
  const edit=page.locator('#hero-bio-edit-goals');
  const save=page.locator('#hero-bio-save-goals');
  const jump=section=>page.locator('#hero-jump-'+section).press('Enter');
  const start=store.read();
  // A long, inactive draft must survive both a delayed reply and leaving the sheet.
  const story=page.locator('#hero-bio-input-backstory');
  const snapshot=input=>[input.value,input.selectionStart,input.selectionEnd,input.selectionDirection,input.scrollTop];
  await jump('backstory');
  await page.locator('#hero-bio-edit-backstory').click();
  const text='\n'+'Дорога к маяку.\n'.repeat(24);
  await story.fill(text);
  await story.press('Control+End');
  await story.press('Shift+ArrowLeft');
  await page.waitForFunction(()=>document.querySelector('#hero-bio-input-backstory').scrollTop>0);
  const original=await story.evaluate(snapshot);
  assert.deepEqual(original.slice(0,4),[text,text.length-1,text.length,'backward']);
  await jump('goals');
  await edit.click();
  await field.fill('Найти маяк');
  // Delay only the first submission. The application still handles a real response.
  const gate=new Promise(open=>{release=open});
  await page.route(endpoint,async route=>{await gate;await route.continue()},{times:1});
  await Promise.all([page.waitForRequest(endpoint),save.press('Enter')]);
  await field.focus();
  await page.keyboard.press('End');
  await page.keyboard.insertText(' на острове');
  assert.equal(await field.inputValue(),'Найти маяк на острове');
  await field.press('Shift+ArrowLeft');
  const goals=await field.evaluate(snapshot);
  await jump('stats');
  for(let n=0;n<4;n++){
   await page.keyboard.press('Tab');
   if(await page.evaluate(()=>document.activeElement.id)===control)break;
  }
  const position=()=>page.evaluate(()=>{
   const el=document.activeElement,box=el.getBoundingClientRect();
   return {id:el.id,top:box.top,visible:el.contains(document.elementFromPoint(box.left+box.width/2,box.top+box.height/2))};
  });
  const before=await position();
  assert.equal(before.id,control);
  assert.ok(before.visible);
  assert.equal(store.read().revision,start.revision);
  release();
  await page.locator('#hero-block-goals [role=status]').waitFor({state:'attached'});
  assert.deepEqual(await position(),before);
  assert.equal(store.read().revision,start.revision+1);
  assert.equal(store.read().characterBiography.goals,'Найти маяк');
  await page.keyboard.press('Enter');
  await page.locator('#dialog[open] #'+dialogTarget).waitFor();
  await page.keyboard.press('Escape');
  await page.locator('#dialog[open]').waitFor({state:'detached'});
  assert.deepEqual(await position(),before);
  for(const route of ['spells','hero']){
   await page.evaluate(route=>{location.hash=route},route);
   await page.locator('body[data-page='+route+']').waitFor();
  }
  assert.deepEqual(await story.evaluate(snapshot),original);
  assert.deepEqual(await field.evaluate(snapshot),goals);
  await jump('backstory');
  await page.locator('#hero-bio-cancel-backstory').click();
  await page.locator('#hero-bio-edit-backstory').click();
  assert.equal(await story.inputValue(),start.characterBiography?.backstory??'');
  await jump('goals');
  assert.equal(await field.inputValue(),'Найти маяк на острове');
  await save.press('Enter');
  await edit.waitFor();
  await page.reload();
  await edit.waitFor();
  assert.equal(await page.locator('#hero-block-goals .hero-biography-value').textContent(),'Найти маяк на острове');
  const end=store.read();
  assert.equal(end.revision,start.revision+2);
  assert.deepEqual(end.context,start.context);
  assert.deepEqual(errors,[]);
  console.log(width,height,theme,control,'OK');
 }finally{
  release?.();
  await page?.close();
  if(server.listening){server.closeAllConnections();await new Promise(ok=>server.close(ok));}
  store.close();
 }
}

const browser=await chromium.launch(executable?{executablePath:resolve(executable)}:{channel:'msedge'});
try{
 console.log(browser.version());
 for(const profile of profiles)await check(browser,profile);
}finally{await browser.close();}
