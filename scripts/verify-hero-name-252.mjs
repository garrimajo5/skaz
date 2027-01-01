import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';
import {frame} from './summon-viewport-252.mjs';

const [pkg,mode]=process.argv.slice(2);
if(!pkg||mode&&mode!=='--large-type')throw Error('Usage: node scripts/verify-hero-name-252.mjs PLAYWRIGHT_PACKAGE [--large-type]');
const {chromium}=createRequire(resolve(pkg))('playwright');
async function checkNarrowName(page,theme){
 const line='Освальд Серебряный Хранитель Четырёх Ветров';
 await page.route('**/api/workspace*',async route=>{
  const response=await route.fetch();
  const json=await response.json();
  json.state.profile.name=line;
  await route.fulfill({response,json});
 });
 await page.setViewportSize({width:320,height:568});
 await page.reload();
 await page.locator('#sync-status[data-state=ready]').waitFor();
 await page.evaluate(()=>document.fonts.ready);
 const name=page.locator('#workspace-hero-link strong');
 assert.equal(await name.textContent(),line);
 for(const width of [320,340,350,360,375,389]){
  await page.setViewportSize({width,height:568});
  await frame(page);
  const state=await name.evaluate(el=>{
   const range=document.createRange(),word='Серебряный';
   const start=el.textContent.indexOf(word);
   range.setStart(el.firstChild,start);
   range.setEnd(el.firstChild,start+word.length);
   const button=document.querySelector('#workspace-health').getBoundingClientRect();
   const box=el.getBoundingClientRect();
   return {lines:range.getClientRects().length,overflow:el.scrollWidth-el.clientWidth,
    gap:button.top>=box.bottom?null:button.left-box.right};
  });
  assert.ok(state.lines===1&&state.overflow<=1&&(state.gap===null||state.gap>=4),JSON.stringify({theme,width,state}));
 }
 // Return from HP after the bottom dock and the fixed crest have taken their space.
 await page.locator('#sheet-edit').tap();
 const goals=page.locator('#hero-bio-input-goals');
 const draft='Вернуть потерянное письмо';
 await goals.fill(draft);
 for(const width of [320,412]){
  await page.setViewportSize({width,height:212});
  await frame(page);
  await page.locator('#workspace-health').focus();
  await page.keyboard.press('Shift+Tab');
  for(const height of [212,568,300,212]){
   await page.setViewportSize({width,height});
   await frame(page);
   await frame(page);
   const visible=await name.evaluate(el=>{
    const link=el.closest('a'),box=link.getBoundingClientRect();
    const x=box.left+box.width/2;
    return document.activeElement===link&&el.scrollWidth<=el.clientWidth+1&&
     [box.top+2,box.bottom-2].every(y=>link.contains(document.elementFromPoint(x,y)));
   });
   assert.ok(visible,JSON.stringify({theme,mode,width,height,line}));
   assert.equal(await name.textContent(),line);
  }
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(()=>document.activeElement.id),'workspace-health');
  assert.equal(await goals.inputValue(),draft);
 }
 // A safe-area inset and the logo leave less room beside HP. Exercise the
 // link at its left edge and make sure neither the menu nor the dock wins.
 const session=await page.context().newCDPSession(page);
 try{
  await page.setViewportSize({width:320,height:300});
  for(const [left,right] of [[44,0],[0,44]]){
   await session.send('Emulation.setSafeAreaInsetsOverride',{insets:{left,right,top:0,bottom:0}});
   for(const key of ['play','spells']){
    await page.locator('nav:visible button[data-page="'+key+'"]').tap();
    await page.locator('body[data-page="'+key+'"] #workspace-health').focus();
    await page.keyboard.press('Shift+Tab');
    await frame(page);
    await page.keyboard.press('Tab');
    await frame(page);
    const hp=page.locator('#workspace-health');
    assert.ok(await hp.evaluate(el=>{
     const r=el.getBoundingClientRect();
     return el===document.activeElement&&el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
    }),theme+' HP after name');
    await hp.tap();
    await page.locator('#hp-value').waitFor();
    await page.keyboard.press('Escape');
    await page.locator('#dialog').waitFor({state:'hidden'});
    await hp.focus();
    await page.keyboard.press('Shift+Tab');
    await frame(page);
    const link=page.locator('#workspace-hero-link');
    const point=await link.evaluate(el=>{
     const box=el.getBoundingClientRect(),x=box.left+2;
     const visible=[box.top+2,box.bottom-2].every(y=>el.contains(document.elementFromPoint(x,y)));
     return {x,y:box.top+6,visible,focused:document.activeElement===el};
    });
    assert.ok(point.visible&&point.focused,JSON.stringify({theme,mode,key,left,right,point}));
    await page.touchscreen.tap(point.x,point.y);
    await page.locator('body[data-page=hero]').waitFor();
    assert.equal(await goals.inputValue(),draft);
   }
  }
 }finally{
  await session.detach();
 }
}

const fixture=createQuickAccessFixture({campaignPeople:true});
let browser;
try{
 await new Promise((ok,fail)=>fixture.server.once('error',fail).listen(4337,'127.0.0.1',ok));
 const engine=process.env.SKAZ_QA_ENGINE?{executablePath:process.env.SKAZ_QA_ENGINE}:{channel:'msedge'};
 browser=await chromium.launch({...engine,ignoreDefaultArgs:['--hide-scrollbars'],args:mode?['--blink-settings=minimumFontSize=24']:[]});
 for(const theme of ['polar','coal','atlas']){
  const page=await browser.newPage({viewport:{width:1320,height:900},hasTouch:true});
  page.setDefaultTimeout(5000);
  await page.addInitScript(value=>localStorage.setItem('skaz-theme',value),theme);
  await page.goto('http://127.0.0.1:4337/#library');
  await page.locator('#sync-status[data-state=ready]').waitFor();
  await page.evaluate(()=>document.fonts.ready);
  const title=page.locator('#workspace-hero-link strong');
  const current=page.locator('nav:visible [aria-current=page][data-page=library]');
  await current.focus();
  for(const [width,height] of [[1320,900],[1000,600],[1024,600],[820,1180],[1180,820],[1512,982]]){
   await page.setViewportSize({width,height});await frame(page);await frame(page);
   const detail=[theme,mode||'normal',width,height].join(' ');
   assert.ok(await current.evaluate(el=>{
    const r=el.getBoundingClientRect();
    return el===document.activeElement&&el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
   }),detail+' navigation');
   assert.equal(await title.innerText(),'Мирен Таль');
   assert.ok(await title.evaluate(el=>el.clientWidth>=el.scrollWidth-1),detail+' clipped name');
   assert.ok(await title.evaluate(el=>{
    const link=el.closest('a'),box=link.getBoundingClientRect();
    const x=box.left+box.width/2;
    return [-21,21].every(dx=>[1,43].every(dy=>link.contains(document.elementFromPoint(x+dx,box.top+dy))));
   }),detail+' name target 44×44');
   if(width>=1180||(!mode&&width>=1000))assert.ok(await page.locator('.play-hero-initial').isVisible(),detail+' initial');
  }
  const geometry=()=>page.locator('#workspace-health').boundingBox();
  for(const [width,height] of [[1000,600],[320,568]]){
   await page.setViewportSize({width,height});
   if(width===320){
    await page.goto('http://127.0.0.1:4337/#play');
    await page.locator('body[data-page=play] #play-summons').waitFor();
   }
   await frame(page);
   const before=await geometry();
   assert.ok(before&&before.width>=44&&before.height>=44,'HP button must be visible and tappable');
   const link=await page.locator('#workspace-hero-link').boundingBox();
   await page.touchscreen.tap(link.x+link.width/2,link.y+42);
   await page.locator('body[data-page=hero]').waitFor();
   await frame(page);
   assert.deepEqual(await geometry(),before,'HP shifted after opening character at '+width);
  }
  await checkNarrowName(page,theme);
  await page.close();
  console.log(theme,mode||'normal','hero name, navigation and health OK');
 }
}finally{
 await browser?.close();
 if(fixture.server.listening)await fixture.stop();
}
