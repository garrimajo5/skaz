import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {openStore} from '../server/store.mjs';
import {createApp} from '../server/app.mjs';
import {resizeVisibleArea} from './summon-viewport-252.mjs';

const [pkg,mode,...extra]=process.argv.slice(2);
if(!pkg||extra.length||mode&&mode!=='--large-type')throw Error('Usage: node scripts/verify-sheet-return-252.mjs PLAYWRIGHT_PACKAGE [--large-type]');
const {chromium}=createRequire(resolve(pkg))('playwright');
const origin='http://127.0.0.1:4337';
const store=openStore(':memory:',{campaignPeople:true,classAdvancement:true,coinWalletWrites:true});
const server=createApp(store,{classAdvancement:true});
const contrast=process.env.SKAZ_QA_SHEET_CONTRAST==='1';
const browser=await chromium.launch({
 ...(process.env.SKAZ_QA_ENGINE?{executablePath:resolve(process.env.SKAZ_QA_ENGINE)}:{channel:'msedge'}),
 ...(contrast?{ignoreDefaultArgs:['--hide-scrollbars']}:{}),
 args:mode?['--blink-settings=minimumFontSize=24']:[]
});
async function openSheet(page,theme){
 let blocked=0;
 if(contrast){
  await page.emulateMedia({forcedColors:'active',colorScheme:theme==='atlas'?'light':'dark'});
  await page.route('**/*',route=>{
   if(route.request().resourceType()!=='font')return route.continue();
   blocked++;
   return route.abort('failed');
  });
 }
 await page.addInitScript(value=>localStorage.setItem('skaz-theme',value),theme);
 await page.goto(origin+'/#hero');await ready(page);
 if(contrast){
  await page.evaluate(()=>document.fonts.ready.then(()=>true));
  assert.ok(blocked>0,'Expected at least one blocked web font');
  assert.equal(await page.evaluate(()=>[...document.fonts].some(f=>f.status==='loaded')),false);
  assert.equal(await page.evaluate(()=>matchMedia('(forced-colors:active)').matches),true);
 }
}
const frame=page=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
const hit=el=>{
 const r=el.getBoundingClientRect();
 return el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
};
const ready=page=>page.locator('#sync-status[data-state=ready]').waitFor();
async function checkLateInset(theme,width,height){
 const page=await browser.newPage({viewport:{width,height},hasTouch:true});
 const start=store.read().revision;
 try{
  const session=await page.context().newCDPSession(page);
  await openSheet(page,theme);
  const field=page.locator('#hero-bio-input-backstory');
  const saved=page.locator('#hero-block-backstory .hero-biography-value');
  const original=await saved.textContent();
  const cursor=()=>field.evaluate(e=>[e.value,e.selectionStart,e.selectionEnd,e.selectionDirection,e===document.activeElement]);
  const settle=async()=>{await frame(page);await frame(page)};
  const text='Бакен за каменной грядой. Дозорный ждёт возвращения корабля. '.repeat(11);
  await page.locator('#hero-jump-backstory').press('Enter');
  await page.locator('#sheet-edit').tap();
  await field.fill(text);await field.press('Shift+ArrowLeft');await settle();
  const before=await cursor();
  assert.deepEqual(before,[text,text.length-1,text.length,'backward',true]);
  await resizeVisibleArea(page,Math.floor(height*.55),0);
  await page.setViewportSize({width:height,height:width});
  const keyboardHeight=Math.max(190,Math.floor(width*.55));
  await resizeVisibleArea(page,keyboardHeight,0);
  await settle();
  for(const manual of [false,true]){
   if(manual){await field.evaluate(el=>el.scrollTop=0);await settle()}
   // A delayed keyboard pan must preserve both caret following and manual reading.
   await resizeVisibleArea(page,keyboardHeight,manual?0:44,'scroll');
   await settle();
   for(const insets of [{left:44},{},{right:44},{}]){
    // Only the inset changes. No resize or input event may rescue the caret.
    await session.send('Emulation.setSafeAreaInsetsOverride',{insets});await settle();
    assert.deepEqual(await cursor(),before);
    const state=await field.evaluate(el=>{
     const r=el.getBoundingClientRect(),v=visualViewport;
     const toolbar=document.querySelector('.hero-toolbar').getBoundingClientRect();
     return {bar:toolbar.top-v.offsetTop,top:r.top-Math.max(toolbar.bottom,v.offsetTop),bottom:v.offsetTop+v.height-r.bottom,
      scroll:el.scrollTop,gap:el.scrollHeight-el.clientHeight-el.scrollTop};
    });
    assert.ok(state.bar>=-1&&state.top>=-1&&state.bottom>=-1&&await field.evaluate(hit),JSON.stringify({theme,width,insets,state}));
    assert.ok(manual?state.scroll===0&&state.gap>0:Math.abs(state.gap)<=1,JSON.stringify({theme,width,insets,manual,state}));
   }
  }
  await resizeVisibleArea(page,null,null);await page.setViewportSize({width,height});await settle();
  await page.locator('#sheet-cancel').tap();await settle();
  assert.equal(await field.count(),0);
  assert.equal(await saved.textContent(),original);
  assert.equal(store.read().revision,start);
  console.log(theme,width,height,'keyboard + late inset OK');
 }finally{await page.close()}
}
async function checkToolbarFocus(page,buttons,applyInset){
 const rail=page.locator('.hero-toolbar .profile-sections');
 const level=page.locator('#advance-class');
 const changes=[{left:44},{right:44},{top:32,bottom:28},{bottom:34},{}];
 const {width,height}=page.viewportSize();
 await applyInset({});
 await page.evaluate(()=>scrollTo(0,document.documentElement.scrollHeight));await frame(page);
 // Enter keyboard mode, then follow tab order without re-focusing each button.
 await buttons.first().focus();
 await page.keyboard.press('Tab');await page.keyboard.press('Shift+Tab');
 for(const button of [...await buttons.all(),level]){
  for(const inset of changes){
   await applyInset(inset);
   const state=await button.evaluate((el,cut)=>{
    const r=el.getBoundingClientRect();
    const row=el.closest('.profile-sections')?.getBoundingClientRect();
    const dock=document.querySelector('.bottomnav').getBoundingClientRect();
    const left=Math.max(cut.left||0,row?.left??0);
    const right=Math.min(innerWidth-(cut.right||0),row?.right??innerWidth);
    const bottom=dock.height?dock.top:innerHeight-(cut.bottom||0);
    return {id:el.id,active:document.activeElement.id,focus:el===document.activeElement&&el.matches(':focus-visible'),
     fits:r.left>=left-1&&r.right<=right+1&&r.top>=(cut.top||0)-1&&r.bottom<=bottom+1,
     clear:[r.left+3,r.right-3].every(x=>el.contains(document.elementFromPoint(x,r.top+r.height/2)))};
   },inset);
   assert.ok(state.focus&&state.fits&&state.clear,JSON.stringify({width,height,inset,state}));
  }
  if(button!==level)await page.keyboard.press('Tab');
 }
 // Once the heading owns focus, the player may scroll either axis away.
 const jump=page.locator('#hero-jump-backstory');
 await jump.press('Enter');await frame(page);
 const heading=page.locator('#hero-backstory-heading');
 await rail.evaluate(el=>el.scrollLeft=0);await frame(page);
 const away=await jump.evaluate(el=>el.getBoundingClientRect().right>el.parentElement.getBoundingClientRect().right+1);
 if(away){
  for(const inset of changes){
   await applyInset(inset);
   assert.ok(await rail.evaluate(el=>el.scrollLeft<=1),'preserve manual section scroll '+width);
   assert.ok(await heading.evaluate(hit),'keep heading visible '+width);
  }
 }
 await page.evaluate(()=>scrollTo(0,0));await frame(page);
 assert.ok(await heading.evaluate(el=>el.getBoundingClientRect().top>=innerHeight),'heading must start offscreen');
 for(const inset of changes){
  await applyInset(inset);
  assert.ok(await page.evaluate(()=>scrollY<=1),'preserve manual reading position '+width);
  assert.ok(await heading.evaluate(el=>el===document.activeElement),'no focus theft '+width);
 }
 console.log(width,height,'toolbar focus OK',away?'both axes':'vertical only');
}
async function checkSheetInsets(theme,sizes){
 const page=await browser.newPage({hasTouch:true});
 const start=store.read().revision;
 try{
  const session=await page.context().newCDPSession(page);
  await openSheet(page,theme);
  const buttons=page.locator('.hero-toolbar [data-hero-section]');
  await buttons.first().waitFor();
  assert.equal(await buttons.count(),9);
  const applyInset=async insets=>{
   await session.send('Emulation.setSafeAreaInsetsOverride',{insets});
   // The observer schedules restoration in the following animation frame.
   await frame(page);await frame(page);
  };
  for(const [width,height] of sizes){
   await page.setViewportSize({width,height});
   await checkToolbarFocus(page,buttons,applyInset);
   await page.evaluate(()=>scrollTo(0,document.documentElement.scrollHeight));await frame(page);
   for(const insets of [{top:32,bottom:28},{left:44},{right:44}]){
    await applyInset(insets);
    for(const late of [false,true])for(const button of await buttons.all()){
     if(late)await applyInset({});
     await button.press('Enter');await frame(page);
     if(late)await applyInset(insets);
     const state=await button.evaluate(b=>{
      const target=document.getElementById(b.getAttribute('aria-controls'));
      const heading=document.activeElement;
      const bounds=el=>{
       const r=el.getBoundingClientRect();
       return {left:r.left,top:r.top,right:innerWidth-r.right,bottom:innerHeight-r.bottom,
        hit:el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2))};
      };
      return {id:b.id,focused:target.contains(heading)&&heading.matches('h2'),
       controls:[bounds(b),bounds(document.getElementById('advance-class')),bounds(heading)]};
     });
     assert.ok(state.focused&&state.controls.every(c=>c.hit&&
      Object.entries(insets).every(([edge,n])=>c[edge]>=n-1)),JSON.stringify({theme,width,height,insets,late,state}));
    }
   }
  }
  assert.equal(store.read().revision,start);
  console.log(theme,sizes.length*3*9*2,'sheet insets OK');
 }finally{await page.close()}
}
async function checkReading(theme,route){
 const narrow={width:390,height:844},wide={width:844,height:390};
 const page=await browser.newPage({viewport:narrow,hasTouch:true});
 page.setDefaultTimeout(5000);
 const revision=store.read().revision;
 try{
  await openSheet(page,theme);
  const field=page.locator('#hero-bio-input-backstory');
  await page.locator('#hero-jump-backstory').press('Enter');
  await page.locator('#sheet-edit').press('Enter');
  let text='Маяк над бухтой, путники прошли мимо большой башни, а потом поднялись к воротам. '.repeat(24);
  await field.fill(text);
  await field.press('Control+Home');
  // Move just beyond the narrow editor, but still inside the first wide screen.
  const lines=await field.evaluate(el=>Math.floor(el.clientHeight/parseFloat(getComputedStyle(el).lineHeight))+1);
  for(let i=0;i<lines;i++)await field.press('ArrowDown');
  await frame(page);
  const scroll=()=>field.evaluate(el=>el.scrollTop);
  const caret=await field.evaluate(el=>el.selectionStart);
  assert.ok(await scroll()>0);
  await field.evaluate(el=>el.scrollTop=0);
  await frame(page);
  if(route!=='focused'){
   await page.locator('#hero-jump-goals').press('Enter');
   await page.keyboard.press('Tab');
   assert.ok(await page.locator('#hero-bio-input-goals').evaluate(el=>el===document.activeElement));
  }
  async function roundTrip(offset,position,fits=false){
   for(const size of [wide,narrow]){
    if(route==='magic')await page.locator('nav:visible [data-page=spells]:visible').tap();
    await page.setViewportSize(size);
    await frame(page);
    if(route==='magic')await page.locator('#workspace-hero-link').tap();
    await field.waitFor();
    await frame(page);
    assert.equal(await field.inputValue(),text);
    assert.equal(await field.evaluate(el=>el.selectionStart),position);
    if(size===narrow||!offset)assert.equal(await scroll(),offset,route+' '+size.width);
    else if(fits)assert.ok(await field.evaluate(el=>el.scrollHeight===el.clientHeight));
    else assert.ok(await field.evaluate(el=>el.scrollTop>0&&el.scrollTop<el.scrollHeight-el.clientHeight));
   }
  }
  await roundTrip(0,caret);
  for(const position of [caret,text.length]){
   await field.focus();
   await field.evaluate((el,pos)=>{
    el.setSelectionRange(pos,pos);
    el.scrollTop=Math.round((el.scrollHeight-el.clientHeight)*.62);
   },position);
   await frame(page);
   if(route!=='focused'){
    await page.locator('#hero-jump-goals').press('Enter');
    await page.keyboard.press('Tab');
   }
   const offset=await scroll();
   assert.ok(offset>0);
   await roundTrip(offset,position);
  }
  await field.evaluate((el,pos)=>{el.setSelectionRange(pos,pos);el.scrollTop=0},caret);
  await frame(page);
  if(route==='focused'){
   await page.setViewportSize(wide);
   await frame(page);
   await page.keyboard.insertText('!');
   await page.setViewportSize(narrow);
   await frame(page);
   assert.equal(await field.inputValue(),text.slice(0,caret)+'!'+text.slice(caret));
   assert.ok(await scroll()>0,'resume caret tracking');
  }
  // Fit the whole draft only in landscape. Measure the actual font instead
  // of relying on a fixed number of characters per line.
  await page.setViewportSize(wide);
  await frame(page);
  await field.focus();
  let length=text.length;
  while(await field.evaluate(el=>el.scrollHeight>el.clientHeight)){
   length=Math.floor(length*.8);
   assert.ok(length>0);
   await field.fill(text.slice(0,length));
  }
  text=text.slice(0,length);
  await field.fill(text);
  await field.press('Control+End');
  await page.setViewportSize(narrow);
  await frame(page);
  await field.evaluate(el=>el.scrollTop=Math.round((el.scrollHeight-el.clientHeight)/2));
  await frame(page);
  const middle=await scroll();
  assert.ok(middle>0);
  if(route!=='focused'){
   await page.locator('#hero-jump-goals').press('Enter');
   await page.keyboard.press('Tab');
  }
  await roundTrip(middle,text.length,true);
  assert.equal(store.read().revision,revision);
  console.log(theme,route,'read and rotate OK');
 }finally{await page.close()}
}

async function check(theme,wrapped,manual){
 const page=await browser.newPage({viewport:{width:820,height:1180},hasTouch:true});
 page.setDefaultTimeout(5000);
 const start=store.read();
 try{
  await openSheet(page,theme);
  const jump=page.locator('#hero-jump-backstory'),field=page.locator('#hero-bio-input-backstory');
  await jump.press('Enter');
  await page.locator('#sheet-edit').press('Enter');
  const text=wrapped
   ?'Оставив дозорного на холме, путники прошли мимо большой башни, а потом поднялись к воротам. '.repeat(20)
   :Array.from({length:24},(_,i)=>i===9?'Синий маяк':('Строка '+(i+1))).join('\n');
  await field.fill(text);
  await field.press('Control+Home');
  for(let i=0;i<9;i++)await field.press('ArrowDown');
  for(let i=0;i<4;i++)await field.press('ArrowRight');
  if(manual)await field.evaluate(n=>n.scrollTop=0);
  await frame(page);
  const cursor=()=>field.evaluate(n=>[n.value,n.selectionStart,n.selectionEnd,n.selectionDirection]);
  const initial=await cursor();
  if(!wrapped)assert.equal(initial[1],text.indexOf('Синий маяк')+4);
  for(const [width,height] of [[390,288],[320,240],[568,212],[700,212],[1180,820],[820,1180]]){
   await page.locator(':is(.sidebar nav,.bottomnav) button[data-page=campaign]:visible').first().click();
   const back=page.locator('.play-heading [data-campaign-action=return-game]');
   await back.waitFor();
   await page.setViewportSize({width,height});await frame(page);
   await back.click();await field.waitFor();await frame(page);
   assert.deepEqual(await cursor(),initial);
   assert.ok(await jump.evaluate(hit),'backstory '+width);
   assert.ok(await page.locator('#advance-class').evaluate(hit),'level '+width);
   const top=await field.evaluate(n=>n.scrollTop);
   if(manual){
    assert.equal(top,0,'keep manual scroll '+width);
    continue;
   }
   await field.evaluate(n=>n.focus({preventScroll:true}));await frame(page);
   await field.press('ArrowRight');await frame(page);
   const shift=await field.evaluate(n=>n.scrollTop)-top;
   assert.ok(Math.abs(shift)<4,'first key moved text at '+width+' by '+shift);
   await field.press('ArrowLeft');await frame(page);
  }
  assert.equal(store.read().revision,start.revision);
  console.log(theme,wrapped?'wrap':'line',manual?'manual':'caret','OK');
 }finally{await page.close()}
}
try{
 await new Promise((ok,fail)=>{server.once('error',fail);server.listen(4337,'127.0.0.1',ok)});
 await checkReading('polar','focused');
 await checkReading('coal','idle');
 await checkReading('atlas','magic');
 await check('polar',false,false);
 await check('atlas',true,false);
 await check('coal',true,true);
 if(process.env.SKAZ_QA_SHEET_INSETS==='1'){
  for(const [theme,width,height] of [['polar',320,568],['coal',390,844],['atlas',744,1133],['polar',820,1180]]){
   await checkLateInset(theme,width,height);
  }
  await checkSheetInsets('polar',[[320,568],[568,320],[1180,820]]);
  await checkSheetInsets('atlas',[[390,844],[844,390],[820,1180]]);
  await checkSheetInsets('coal',[[744,1133],[1133,744]]);
 }
}finally{
 await browser.close();
 if(server.listening){server.closeAllConnections();await new Promise(ok=>server.close(ok))}
 store.close();
}
