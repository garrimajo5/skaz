import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';
import {overlayKeyboard} from './hero-keyboard-252.mjs';

const [pkg,mode,...extra]=process.argv.slice(2);
if(!pkg||extra.length||mode&&mode!=='--large-type')throw Error('Usage: node scripts/verify-hero-jumps-252.mjs PLAYWRIGHT_PACKAGE_JSON [--large-type]');
const {chromium}=createRequire(resolve(pkg))('playwright');
const origin='http://127.0.0.1:4337';
const settle=p=>p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(r)))));

async function check(browser,width,height,theme){
 const p=await browser.newPage({viewport:{width,height},hasTouch:true});
 p.setDefaultTimeout(5000);
 const writes=[],errors=[];
 p.on('request',req=>{if(req.method()==='POST')writes.push(req.url())});
 p.on('pageerror',err=>errors.push(err.message));
 try{
  await p.addInitScript(t=>localStorage.setItem('skaz-theme',t),theme);
  await p.goto(origin+'/#hero');
  await p.locator('#hero-jump-stats').waitFor();
  await p.evaluate(()=>document.fonts.ready);
  const rotate=async landscape=>{
   await p.setViewportSize(landscape?{width:height,height:width}:{width,height});
   await settle(p);
  };
  const ids=await p.locator('[data-hero-section]').evaluateAll(els=>els.map(e=>e.dataset.heroSection));
  assert.equal(new Set(ids).size,9);
  for(const id of ids){
   const jump=p.locator('#hero-jump-'+id);
   await jump.press('Enter');await settle(p);
   for(const step of ['jump','landscape','return']){
    if(step!=='jump')await rotate(step==='landscape');
    const result=await p.locator('#hero-'+id+'-heading').evaluate(head=>{
     const edit=document.getElementById('sheet-edit');
     const hit=el=>{
      const r=el.getBoundingClientRect();
      return [r.top+1,r.y+r.height/2,r.bottom-1].every(y=>
       el.contains(document.elementFromPoint(r.x+r.width/2,y)));
     };
     return {focus:head===document.activeElement,heading:hit(head),edit:hit(edit)};
    });
    assert.deepEqual(result,{focus:true,heading:true,edit:true},JSON.stringify({width,height,id,step,result}));
   }
  }
  await p.locator('#hero-jump-allies').press('Enter');await settle(p);
  await rotate(true);await rotate(false);
  await p.locator('#sheet-edit').press('Enter');
  assert.equal(await p.locator('.hero-biography textarea').count(),8);
  await p.locator('#hero-jump-allies').press('Enter');
  await p.keyboard.press('Tab');
  const input=p.locator('#hero-bio-input-allies');
  assert.ok(await input.evaluate(b=>b===document.activeElement));
  const draft='Орден Серого моста';
  await input.fill(draft);
  await input.evaluate(el=>el.setSelectionRange(6,12));
  await rotate(true);await rotate(false);
  assert.deepEqual(await input.evaluate(el=>[document.activeElement===el,el.value,el.selectionStart,el.selectionEnd]),[true,draft,6,12]);
  await p.locator('#sheet-cancel').tap();
  await input.waitFor({state:'detached'});
  // A reader who scrolled away should not be pulled back on resize.
  const stats=p.locator('#hero-stats-heading');
  await p.locator('#hero-jump-stats').press('Enter');await settle(p);
  await p.evaluate(()=>scrollTo(0,document.documentElement.scrollHeight));await settle(p);
  // The wide header moves down on rotation. Content starts below the sticky toolbar.
  const away=()=>stats.evaluate(h=>[h===document.activeElement,
   scrollY>0&&h.getBoundingClientRect().bottom<=document.querySelector('.hero-toolbar').getBoundingClientRect().bottom]);
  assert.deepEqual(await away(),[true,true]);
  await rotate(true);
  assert.deepEqual(await away(),[true,true]);
  assert.deepEqual(writes,[]);
  assert.deepEqual(errors,[]);
  console.log(width,height,theme,mode||'normal','9 jumps, selection and cancel OK');
 }finally{await p.close()}
}

async function shortNumbers(browser,width,theme){
 const p=await browser.newPage({viewport:{width,height:568},hasTouch:true});
 p.setDefaultTimeout(5000);
 const writes=[];
 p.on('request',req=>{if(req.method()==='POST')writes.push(req.url())});
 try{
  await p.addInitScript(t=>localStorage.setItem('skaz-theme',t),theme);
  await p.goto(origin+'/#hero');
  await p.locator('#sheet-edit').tap();
  const inputs=p.locator('[data-sheet-number]');
  assert.equal(await inputs.count(),9);
  await inputs.first().focus();
  for(let i=0;i<9;i++){
   if(i)await p.keyboard.press('Tab');
   await settle(p);
   const field=inputs.nth(i);
   assert.ok(await field.evaluate(el=>document.activeElement===el),'Tab must reach number '+i);
   const key=await field.getAttribute('data-sheet-number');
   const value=key==='speed'?'1000':key==='initiative'?'-20':String(10+i);
   await p.keyboard.press('Control+A');
   await p.keyboard.type(value);
   for(const height of [568,212,349,350,420,421,568]){
    await p.setViewportSize({width,height});await settle(p);
    if(height===212){
     await p.keyboard.press('Control+A');
     await p.keyboard.type(value);
     await settle(p);
    }
    const state=await field.evaluate(el=>{
     const r=el.getBoundingClientRect();
     const top=document.querySelector('.hero-toolbar').getBoundingClientRect().bottom;
     const bottom=document.querySelector('.bottomnav').getBoundingClientRect().top;
     const label=el.closest('label').getBoundingClientRect();
     return {label:label.top>=top-1&&label.bottom<=bottom+1,
      fits:document.documentElement.scrollWidth===document.documentElement.clientWidth&&el.scrollWidth<=el.clientWidth+1,
      focus:el===document.activeElement,visible:r.height>=44&&r.top>=top-1&&r.bottom<=bottom+1,
      hit:el===document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)};
    });
    if(height===212&&process.env.SKAZ_QA_CAPTURE&&(i===0||key==='armorClass'||key==='speed')){
     await p.screenshot({path:resolve(process.env.SKAZ_QA_CAPTURE,width+'-'+(i===0?'numbers':key)+'.png'),scale:'css'});
    }
    assert.deepEqual(state,{label:true,fits:true,focus:true,visible:true,hit:true},JSON.stringify({width,height,i,state}));
    assert.equal(await field.inputValue(),value);
    if(height===568&&process.env.SKAZ_QA_KEYBOARD){
     await overlayKeyboard(p,true);
     assert.ok(await field.evaluate(el=>{
      const r=el.closest('label').getBoundingClientRect();
      return el===document.activeElement&&r.top>=document.querySelector('.hero-toolbar').getBoundingClientRect().bottom-1
       &&r.bottom<=visualViewport.height+1;
     }),'Overlay keyboard hides number '+i+' at '+width);
     await overlayKeyboard(p,false);
    }
   }
  }
  await p.locator('#sheet-cancel').tap();
  await p.locator('#sheet-edit').waitFor();
  assert.deepEqual(writes,[]);
  console.log(width,theme,'9 numbers, Tab and keyboard resize OK');
 }finally{await p.close()}
}

async function shortEditor(browser,width,theme){
 const p=await browser.newPage({viewport:{width,height:568},hasTouch:true});
 const writes=[],errors=[];
 p.setDefaultTimeout(5000);
 p.on('request',req=>{if(req.method()==='POST')writes.push(req.url())});
 p.on('pageerror',err=>errors.push(err.message));
 try{
  await p.addInitScript(t=>localStorage.setItem('skaz-theme',t),theme);
  await p.goto(origin+'/#hero');
  await p.locator('#sheet-edit').tap();
  const ids=await p.locator('.hero-biography textarea').evaluateAll(fields=>fields.map(el=>el.id.slice('hero-bio-input-'.length)));
  assert.equal(new Set(ids).size,8);
  const expected=new Map();
  const resize=async height=>{await p.setViewportSize({width,height});await settle(p)};
  for(const id of ids){
   const jump=p.locator('#hero-jump-'+id);
   const field=p.locator('#hero-bio-input-'+id);
   await jump.press('Enter');
   await p.keyboard.press('Tab');
   assert.ok(await field.evaluate(el=>el===document.activeElement),id);
   const value=width+' · '+id+' · север';
   await field.fill(value);
   await p.keyboard.press('Control+End');
   for(let i=0;i<5;i++)await p.keyboard.press('Shift+ArrowLeft');
   for(const height of [212,261,260,349,350,568,212]){
    await resize(height);
    const state=await field.evaluate(el=>{
     const box=el.getBoundingClientRect();
     const top=document.querySelector('.hero-toolbar').getBoundingClientRect().bottom;
     const bottom=document.querySelector('.bottomnav').getBoundingClientRect().top;
     return {focus:el===document.activeElement,visible:box.top>=top-1&&box.bottom<=bottom+1,
      selection:[el.selectionStart,el.selectionEnd,el.selectionDirection]};
    });
    assert.deepEqual(state,{focus:true,visible:true,selection:[value.length-5,value.length,'backward']},JSON.stringify({id,width,height,theme,state}));
   }
   await p.keyboard.insertText('юг');
   expected.set(id,value.slice(0,-5)+'юг');
   assert.equal(await field.inputValue(),expected.get(id));
   await resize(568);
  }
  assert.deepEqual(writes,[]);
  await resize(212);
  await p.locator('#sheet-save').tap();
  await p.locator('#sheet-edit').waitFor();
  await resize(568);
  await p.reload();
  await p.locator('#sheet-edit').press('Enter');
  for(const [id,value] of expected)assert.equal(await p.locator('#hero-bio-input-'+id).inputValue(),value);
  await p.locator('#hero-bio-input-goals').fill('Отменить');
  await p.locator('#sheet-cancel').tap();
  await p.locator('#sheet-edit').waitFor();
  assert.deepEqual(writes,[origin+'/api/character-biography']);
  assert.equal(await p.locator('#hero-block-goals .hero-biography-value').textContent(),expected.get('goals'));
  assert.deepEqual(errors,[]);
  console.log(width,theme,'8 fields, keyboard resize, backward selection, replace, one save, reload, cancel OK');
 }finally{await p.close()}
}

const fixture=createQuickAccessFixture({classAdvancement:process.env.SKAZ_QA_LEVEL==='1'});
const browser=await chromium.launch({...(process.env.SKAZ_QA_ENGINE?{executablePath:process.env.SKAZ_QA_ENGINE}:{channel:'msedge'}),
 ignoreDefaultArgs:['--hide-scrollbars'],args:mode?['--blink-settings=minimumFontSize=24']:[]});
try{
 await new Promise((ok,fail)=>fixture.server.once('error',fail).listen(4337,'127.0.0.1',ok));
 if(process.env.SKAZ_QA_NUMBERS==='1'){
  for(const [width,theme] of [[320,'polar'],[360,'atlas'],[390,'coal'],[420,'atlas'],[421,'polar']]){
   await shortNumbers(browser,width,theme);
  }
 }else if(process.env.SKAZ_QA_SHORT_EDIT==='1'){
  for(const [width,theme] of [[320,'polar'],[360,'atlas'],[390,'coal'],[420,'atlas'],[421,'polar']]){
   await shortEditor(browser,width,theme);
  }
 }else for(const [w,h,t] of [[320,568,'polar'],[390,844,'coal'],[744,1133,'atlas'],[820,1180,'polar'],[982,1512,'coal']]){
  await check(browser,w,h,t);
 }
}finally{
 await browser.close();
 if(fixture.server.listening)await fixture.stop();
}
