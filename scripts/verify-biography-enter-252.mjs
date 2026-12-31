import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';
import {holdEnter} from './hold-enter-252.mjs';
import {frame} from './summon-viewport-252.mjs';

const [pkg,mode]=process.argv.slice(2);
if(!pkg||mode&&mode!=='--large-type')throw Error('Usage: node scripts/verify-biography-enter-252.mjs PLAYWRIGHT_PACKAGE_JSON [--large-type]');
const {chromium}=createRequire(resolve(pkg))('playwright');
const origin='http://127.0.0.1:4337';
const read=async()=>await (await fetch(origin+'/api/workspace')).json();

async function checkJumps(page,width,height,fields){
 const buttons=page.locator('.hero-toolbar [data-hero-section]');
 assert.equal(await buttons.count(),fields.length+1);
 await page.emulateMedia({forcedColors:'active',colorScheme:width===820?'light':'dark'});
 try{
  if(width===390)await page.setViewportSize({width:320,height:568});
  for(const id of ['stats',...fields]){
   const button=page.locator('#hero-jump-'+id);
   await button.tap();
   await frame(page);
   const name=page.viewportSize().width+' '+id;
   const heading=page.locator('#hero-'+id+'-heading');
   assert.ok(await heading.evaluate(el=>{
    const bar=document.querySelector('.hero-toolbar').getBoundingClientRect();
    const dock=document.querySelector('.bottomnav').getBoundingClientRect();
    const rect=el.getBoundingClientRect();
    return el===document.activeElement&&rect.top>=bar.bottom-1&&rect.bottom<=(dock.height?dock.top:innerHeight)+1;
   }),name+' focused heading in the reading area');
   if(id==='allies'){
    // A native touch overlay can hide the entire label while focus moves to the heading.
    const first=await button.screenshot();
    await page.waitForTimeout(500);
    assert.ok(first.equals(await button.screenshot()),name+' visible after touch');
   }
  }
 }finally{
  await page.emulateMedia({forcedColors:'none',colorScheme:null});
  await page.setViewportSize({width,height});
 }
}

async function check(browser,width,height,theme){
 const fixture=createQuickAccessFixture();
 const p=await browser.newPage({viewport:{width,height},hasTouch:true});
 p.setDefaultTimeout(6000);
 try{
  await new Promise((ok,fail)=>fixture.server.once('error',fail).listen(4337,'127.0.0.1',ok));
  await p.addInitScript(t=>localStorage.setItem('skaz-theme',t),theme);
  await p.goto(origin+'/#hero');
  await p.locator('#sheet-edit').waitFor();
  assert.equal(await p.locator('body').getAttribute('data-theme'),theme);
  const fields=await p.locator('[data-hero-section]').evaluateAll(list=>list.map(b=>b.dataset.heroSection).filter(id=>id!=='stats'));
  assert.equal(new Set(fields).size,8);
  const initial=await read();
  await checkJumps(p,width,height,fields);
  assert.equal((await read()).revision,initial.revision);
  for(const id of fields){
   const edit=p.locator('#sheet-edit'),input=p.locator('#hero-bio-input-'+id);
   const save=p.locator('#sheet-save'),cancel=p.locator('#sheet-cancel');
   const closed=async()=>{
    await edit.waitFor();
    await frame(p);
    assert.equal(await input.count(),0,id);
    assert.ok(await edit.evaluate(e=>e===document.activeElement),id);
   };
   await edit.press('Enter');
   await input.fill('Первая строка');
   await input.press('End');
   await input.press('Enter');
   await p.keyboard.insertText('Вторая строка');
   const value='Первая строка\nВторая строка';
   assert.equal(await input.inputValue(),value);
   await holdEnter(p,save,closed);
   let selected=false;
   await holdEnter(p,edit,async()=>{
    await input.waitFor();
    if(!selected){
     assert.ok(await save.evaluate(e=>e===document.activeElement),id);
     await input.focus();
    }
    assert.ok(await input.evaluate(e=>e===document.activeElement),id);
    assert.equal(await input.inputValue(),value,id);
    if(!selected){
     await input.selectText();
     selected=true;
    }
    assert.deepEqual(await input.evaluate(e=>[e.selectionStart,e.selectionEnd]),[0,value.length],id);
   });
   await p.keyboard.insertText('Несохранённая правка');
   await holdEnter(p,cancel,closed);
   assert.equal(await p.locator('#hero-block-'+id+' .hero-biography-value').textContent(),value,id);
  }
  assert.equal((await read()).revision,initial.revision+fields.length);
  await p.reload();
  for(const id of fields)assert.equal(await p.locator('#hero-block-'+id+' .hero-biography-value').textContent(),'Первая строка\nВторая строка',id);
  console.log(width,height,theme,mode||'default',fields.length,'fields OK');
 }finally{
  await p.close();
  if(fixture.server.listening)await fixture.stop();
 }
}

const browser=await chromium.launch({channel:'msedge',ignoreDefaultArgs:['--hide-scrollbars'],args:mode?['--blink-settings=minimumFontSize=24']:[]});
try{
 for(const profile of [[390,844,'polar'],[820,1180,'coal'],[1180,820,'atlas']])await check(browser,...profile);
}finally{await browser.close();}
