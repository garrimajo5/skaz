import {createRequire} from 'node:module';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {join,resolve} from 'node:path';
import assert from 'node:assert/strict';

import {visibleArt,waitForVisibleArt} from './visible-art-252.mjs';
import {createFieldFixture} from './field-fixture.mjs';
import {openStore} from '../server/store.mjs';
import {createApp} from '../server/app.mjs';
import {createArtLibrary} from '../server/art-library.mjs';

const [playwrightPackage,out,chromiumPath] = process.argv.slice(2);
if (!playwrightPackage || !out || process.argv.length > 5) {
  throw new Error('Usage: node scripts/review-owner-acceptance-252.mjs ABSOLUTE_PLAYWRIGHT_PACKAGE_JSON REPORT_DIR [CHROMIUM_EXECUTABLE]');
}
const {chromium}=createRequire(resolve(playwrightPackage))('playwright');
const repo=fileURLToPath(new URL('../',import.meta.url));
const manifest=JSON.parse(readFileSync(join(repo,'catalog','art-manifest.json')));
const artLibrary=createArtLibrary(manifest,{base:repo});
const source=createFieldFixture();
const exported=source.exportActive(15);
source.close();
const origin='http://127.0.0.1:4337';
const profiles=[
 {width:1512,height:982,theme:'polar',capture:['play','hero','hero-sticky','inventory','spells','quests','journal','people','library','campaign']},
 {width:1180,height:820,theme:'coal',capture:['play','spells','hero-sticky']},
 {width:820,height:1180,theme:'atlas',capture:['play','spells','hero-sticky']},
 {width:390,height:844,theme:'polar',capture:['play','spells','health','hero-sticky']},
];
const routes=['hero','spells','inventory','quests','journal','people','library','campaign'];
const viewportSizes=profiles.map(({width,height})=>({width,height}));

const ready=page=>page.locator('#sync-status[data-status=ready]').waitFor();
const go=(page,dest)=>page.locator(':is(.sidebar nav,.bottomnav) button[data-page="'+dest+'"]:visible').click();
const frame=page=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
const round=(box)=>box && {
 x:+box.x.toFixed(2),y:+box.y.toFixed(2),width:+box.width.toFixed(2),height:+box.height.toFixed(2),
};

async function checkSessionMenu(page,profile,route){
 const menu=page.locator('#session-menu'),trigger=page.locator('#session-menu-trigger');
 const box=async()=>round(await trigger.boundingBox());
 const initial=await box();
 const sidebar=page.locator('.sidebar');
 const rail=await sidebar.boundingBox();
 if(rail){
  const main=await page.locator('#main').boundingBox();
  assert.equal(rail.x,0,route+' rail left');
  assert.equal(rail.y,0,route+' rail top');
  assert.equal(rail.width,main.x,route+' rail meets main');
  assert.ok(main.height>=rail.height,route+' main fills viewport');
  assert.equal(rail.height,page.viewportSize().height,route+' full rail height');
 }
 const activeRoute=page.url();
 const height=profile.width===390?215:300;
 const keyboard=value=>page.evaluate(async value=>{
  if(value)Object.defineProperty(visualViewport,'height',{configurable:true,value});
  else delete visualViewport.height;
  visualViewport.dispatchEvent(new Event('resize'));
  await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
 },value);
 await keyboard(height);
 await trigger.press('Enter');
 await frame(page);
 const buttons=await menu.locator('button:visible:enabled').evaluateAll(nodes=>nodes.map(el=>el.id));
 assert.deepEqual(buttons,['sync-check','session-settings','campaign-settings','data-settings','sync-history-chip'],route);
 for(const id of buttons){
  await page.keyboard.press('Tab');
  await frame(page);
  const observed=await page.evaluate(()=>{
   const el=document.activeElement,r=el.getBoundingClientRect();
   const panel=document.querySelector('.session-menu-panel'),b=panel.getBoundingClientRect();
   const style=getComputedStyle(el),pad=parseFloat(style.outlineWidth)+parseFloat(style.outlineOffset);
   const ring=el.matches(':focus-visible')&&parseFloat(style.outlineWidth)>0&&
    !['none','hidden'].includes(style.outlineStyle)&&style.outlineColor!=='rgba(0, 0, 0, 0)';
   return [el.id,ring,r.top-pad>=b.top-1,r.bottom+pad<=Math.min(b.bottom,visualViewport.height)+1,
    el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)),r.height>=44,panel.scrollWidth<=panel.clientWidth+1];
  });
  assert.deepEqual(observed,[id,true,true,true,true,true,true],route+' '+id+' '+JSON.stringify(observed));
 }
 await keyboard(null);
 if(profile.capture.includes(route)&&['play','spells'].includes(route))
  await page.screenshot({path:join(out,(profile.captureKey??profile.width)+'-'+route+'-menu.png'),scale:'css'});
 await page.keyboard.press('Escape');
 await frame(page);
 assert.equal(page.url(),activeRoute);
 assert.ok(await trigger.evaluate(el=>document.activeElement===el));
 assert.ok(await menu.evaluate(el=>!el.open&&!el.querySelector('.session-menu-panel').style.getPropertyValue('--menu-visible-bottom')));
 assert.deepEqual(await box(),initial);
 assert.deepEqual(await sidebar.boundingBox(),rail,route+' stable rail after menu');
 return {initial,count:buttons.length};
}

// Sample the shared shell before screen() resets scroll for the reference shot.
// A focused campaign toolbar can legitimately scroll above the bottom dock.
function watchShell(){
 const selectors=['.play-heading','.play-actor-strip','.play-hero-name','#workspace-health',
  '.play-armor-summary','.play-effects','#workspace-wallet'];
 const box=selector=>{
  const element=document.querySelector(selector);
  if(!element?.getClientRects().length)return null;
  const r=element.getBoundingClientRect();
  // Wide screens pin the title to the viewport while the actor still scrolls.
  const pinned=selector==='.play-heading'&&getComputedStyle(element).position==='sticky';
  return [r.left,pinned?r.top:r.top+scrollY,r.width,r.height];
 };
 const baseline=selectors.map(box);
 let request,firstChange=null,frames=0;
 const sample=()=>{
  frames++;
  for(const [i,selector] of selectors.entries()){
   const before=baseline[i],after=box(selector);
   if(!before||!after||before.some((n,k)=>Math.abs(n-after[k])>0.5)){
    firstChange={selector,before,after,frame:frames,scrollY};
    return;
   }
  }
  request=requestAnimationFrame(sample);
 };
 request=requestAnimationFrame(sample);
 window.finishShellCheck=()=>{
  cancelAnimationFrame(request);
  delete window.finishShellCheck;
  return {frames,firstChange};
 };
}

async function checkTransition(page,route){
 await frame(page);
 const {frames,firstChange}=await page.evaluate(()=>window.finishShellCheck());
 assert.equal(firstChange,null,route+' shell shifted '+JSON.stringify(firstChange));
 assert.ok(frames>=2,route+' transition was not sampled');
}

async function geometry(page) {
 const result=await page.evaluate(()=>{
  const rect=selector=>{
    const el=document.querySelector(selector);
    if(!el||!el.getClientRects().length)return null;
    const r=el.getBoundingClientRect();
    return {x:r.x,y:r.y,width:r.width,height:r.height};
  };
  return {sidebar:rect('.sidebar'),heading:rect('.play-heading'),strip:rect('.play-actor-strip'),
    actor:rect('.play-hero-name'),health:rect('#workspace-health'),actions:rect('.play-actions'),
    armor:rect('.play-armor-summary'),effects:rect('.play-effects'),wallet:rect('#workspace-wallet'),
    // Compact grid wrappers use display:contents. Measure their visible rows.
    resources:rect('.play-resources')??rect('#quick-resource-list'),
    economy:rect('.play-turn-card')??rect('.play-turn-counts'),
    dock:rect('.bottomnav'),docWidth:document.documentElement.scrollWidth,
    layoutWidth:document.documentElement.clientWidth};
 });
 for(const key of ['sidebar','heading','strip','actor','health','armor','effects','wallet','actions','resources','economy','dock'])result[key]=round(result[key]);
 return result;
}

async function battleBookReturn(page,profile){
 const positions=()=>page.locator(':is(.sidebar nav,.bottomnav) button:visible [data-ui-icon] svg').evaluateAll(nodes=>
  nodes.map(node=>{
   const {x,y,width,height}=node.getBoundingClientRect();
   return [node.closest('[data-ui-icon]').dataset.uiIcon,x,y,width,height];
  }));
 const initial=await positions();
 const press=async(route,icon)=>{
  const svg=page.locator(':is(.sidebar nav,.bottomnav) button[data-page='+route+']:visible [data-ui-icon='+icon+'] svg');
  const box=await svg.boundingBox();
  assert.ok(box&&box.width&&box.height,route+' icon');
  const x=box.x+box.width/2,y=box.y+box.height/2;
  if(profile.width<1000)await page.touchscreen.tap(x,y);
  else await page.mouse.click(x,y);
  await page.waitForURL(new RegExp('#'+route+'$'));
  await selectedTab(page,route);
 };
 await press('spells','magic');
 await page.getByRole('region',{name:'Результаты книги заклинаний'}).waitFor();
 await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));
 await page.waitForFunction(()=>{
  const root=document.scrollingElement;
  return root.scrollTop>0&&root.scrollHeight-root.clientHeight-root.scrollTop<=1;
 });
 assert.deepEqual(await positions(),initial,'Navigation moved at end of spellbook');
 await press('play','quick');
 await page.locator('.play-spell-action').first().waitFor();
 assert.equal(await page.locator('#play-round-label').textContent(),'1');
 assert.deepEqual(await positions(),initial,'Navigation moved on return to battle');
}

async function selectedTab(page,route){
 const active=page.locator(':is(.sidebar nav,.bottomnav) button[aria-current="page"]:visible');
 assert.equal(await active.count(),1,route+' selected once');
 if(route==='people'){
  assert.equal(await page.locator('.campaign-sections button[data-target=people]').getAttribute('aria-current'),'page');
  if(await page.locator('.sidebar nav [data-campaign-people-shortcut]').isVisible())
   assert.ok(await active.evaluate(el=>el.hasAttribute('data-campaign-people-shortcut')));
  else assert.equal(await active.getAttribute('data-page'),'campaign');
 }else assert.equal(await active.getAttribute('data-page'),route);
 const icon=active.locator('[data-ui-icon] svg');
 assert.ok(await icon.isVisible(),route+' icon');
 assert.ok(await icon.evaluate(el=>{
  const r=el.getBoundingClientRect();
  return el.closest('button').contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
 }),route+' active icon reachable');
}

const illustratedIds=artLibrary.index().entries.map(entry=>entry.id);

async function checkSlotBelowCrest(page,profile){
 const button=page.locator('#magic-slot-balances [data-resource-key]').nth(1).locator('button');
 const first=button.first();
 await button.nth(1).focus();
 await first.evaluate(el=>window.scrollBy({top:el.getBoundingClientRect().top-18,behavior:'instant'}));
 await frame(page);
 const state=()=>first.evaluate(el=>{
  const r=el.getBoundingClientRect(),c=document.querySelector('#session-menu-trigger').getBoundingClientRect();
  const hit=el.contains(document.elementFromPoint(r.left+2,r.top+2));
  const title=el.closest('.resource-group').querySelector('.tracker-heading');
  const heading=title.getBoundingClientRect();
  const titleHit=title.contains(document.elementFromPoint(heading.left+2,heading.top+2));
  return {focus:document.activeElement===el,hit,top:r.top,crest:c.bottom,gap:r.left-c.right,
   heading:heading.top,titleGap:heading.left-c.right,titleHit};
 });
 const before=await state();
 await page.keyboard.press('Shift+Tab');
 await frame(page);
 const after=await state();
 const why=JSON.stringify({profile,before,after});
 // Scrolling puts the slot alongside the crest. Shift+Tab must reveal
 // its clipped heading, even when the button itself was already visible.
 assert.ok(!before.focus&&before.hit&&before.gap>=4&&before.top<before.crest&&before.heading<0,why);
 assert.ok(after.focus&&after.hit&&after.gap>=4&&after.top>=after.crest,why);
 assert.ok(after.heading>=0&&after.titleGap>=4&&after.titleHit,why);
 await page.screenshot({path:join(out,profile.captureKey+'-slot-focus.png'),scale:'css'});
}

async function screen(page, profile, route) {
 await ready(page);
 await page.evaluate(()=>window.scrollTo(0,0));
 await frame(page);
 const info=await geometry(page);
 assert.ok(info.docWidth<=info.layoutWidth+1,JSON.stringify({profile,route,info}));
 assert.ok(info.strip && info.health && info.actor && info.armor && info.effects && info.wallet,JSON.stringify({route,info}));
 if(route==='play'){
  for(const key of ['resources','economy']){
   assert.ok(info[key]?.width>0&&info[key].height>0,JSON.stringify({profile,key,info}));
  }
 }
 await selectedTab(page,route);
 if(profile.width===1512){
  const button=await page.locator('.sidebar nav button[aria-current=page]').boundingBox();
  const card=await page.locator('.workspace-session-card').boundingBox();
  assert.ok(button&&card&&Math.abs(button.x-card.x)<=1&&Math.abs(button.width-card.width)<=1,
   JSON.stringify({route,button,card}));
  const quick=await page.locator('.sidebar nav .nav-play-label').evaluate(el=>{
   const range=document.createRange();
   range.selectNodeContents(el);
   const rects=[...range.getClientRects()];
   const bounds=el.closest('button').getBoundingClientRect();
   return {lines:rects.length,inside:rects.every(r=>r.left>=bounds.left&&r.right<=bounds.right)};
  });
  assert.deepEqual(quick,{lines:1,inside:true},route+' quick access label');
 }
 const name=await page.locator('.play-hero-name strong').first().textContent();
 assert.equal(name,'Тестовый странник');
 const health=await page.locator('#workspace-health').getAttribute('aria-label');
 assert.match(health,/40 из 40/);
 if(route==='play'&&profile.width===820){
  info.tabletResources=await verifyTabletResources(page);
  // A wider portrait viewport used to put the counters beside the slots too early.
  for(const width of [819,899,912,1024,1180,1199,1200,1280]){
   await page.setViewportSize({width,height:1440});
   await verifyTabletResources(page);
  }
  await page.setViewportSize({width:profile.width,height:profile.height});
  await frame(page);
 }
 if(profile.capture.includes(route)){
  info.visibleIllustrations=(await waitForVisibleArt(page,illustratedIds)).length;
  await page.screenshot({path:join(out,(profile.captureKey??profile.width)+'-'+route+'.png'),scale:'css'});
  // The hero strip can fill a small phone. Exercise deferred rendering below
  // the fold separately, preserving the unscrolled owner screenshot.
  if(!info.visibleIllustrations&&['play','spells','inventory','library'].includes(route)){
   const first=page.locator('[data-skaz-art]:visible').first();
   await first.waitFor();
   await first.evaluate(node=>node.scrollIntoView({block:'center',behavior:'instant'}));
   await frame(page);
   const revealed=await waitForVisibleArt(page,illustratedIds);
   assert.ok(revealed.some(icon=>icon.ready),route+' expected art after scrolling');
   info.revealedIllustrations=revealed.length;
   await page.screenshot({path:join(out,(profile.captureKey??profile.width)+'-'+route+'-scroll.png'),scale:'css'});
   await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));
   await frame(page);
  }
 }
 if(route==='spells'&&largePhone){
  await checkSlotBelowCrest(page,profile);
  await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));
  await frame(page);
 }
 return {route,...info,menu:await checkSessionMenu(page,profile,route)};
}

async function checkStatsReview(page,profile){
 await page.locator('#hero-jump-stats').press('Enter');
 const tabTo=async selector=>{
  const target=page.locator(selector);
  for(let i=0;i<12;i++){
   await page.keyboard.press('Tab');
   if(await target.evaluate(el=>el===document.activeElement))return;
  }
  assert.fail('Keyboard cannot reach '+selector);
 };
 const pencil=page.locator('#edit-stats');
 await page.keyboard.press('Tab');
 assert.ok(await pencil.evaluate(el=>el===document.activeElement));
 await page.keyboard.press('Enter');
 const score=page.locator('#stats-dex');
 await tabTo('#stats-dex');
 await page.keyboard.press('Control+A');
 await page.keyboard.type('31');
 await tabTo('#stats-form button[type=submit]');
 await page.keyboard.press('Enter');
 const agree=page.locator('[data-rule-agree]').first();
 const note=page.locator('[data-rule-note]').first();
 await agree.waitFor();
 assert.equal(await note.isDisabled(),true);
 await tabTo('[data-rule-agree="0"]');
 await page.keyboard.press('Space');
 await page.keyboard.press('Tab');
 await frame(page);
 const checkNote=async()=>{
  const visible=await note.evaluate(field=>{
   const r=field.getBoundingClientRect();
   return document.activeElement===field&&[r.top+2,r.bottom-2].every(y=>document.elementFromPoint(r.left+10,y)===field);
  });
  assert.ok(visible,'The entire focused agreement note must be reachable');
 };
 await checkNote();
 if(profile.width===390){
  await page.keyboard.insertText('Проверка возврата');
  await page.keyboard.press('ArrowLeft');
  const cursor=await note.evaluate(el=>el.selectionStart);
  const original=page.viewportSize();
  for(const size of [{width:700,height:212},original]){
   await page.setViewportSize(size);
   await frame(page);
   await checkNote();
   assert.equal(await note.evaluate(el=>el.selectionStart),cursor);
  }
 }
 await tabTo('#stats-warning-back');
 await page.keyboard.press('Enter');
 assert.equal(await score.evaluate(el=>document.activeElement===el&&el.value==='31'),true);
 await page.keyboard.press('Escape');
 await page.locator('#dialog').waitFor({state:'hidden'});
 await frame(page);
 assert.ok(await pencil.evaluate(el=>{
  const r=el.getBoundingClientRect();
  return document.activeElement===el&&r.top>=document.querySelector('.hero-toolbar').getBoundingClientRect().bottom
   &&el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
 }),'Closing the editor should return to the pencil below the toolbar');
}

async function assertLevelVisible(level,section) {
 assert.ok(await level.evaluate(button=>{
  const {top,left,width,height}=button.getBoundingClientRect();
  return !button.disabled&&button.contains(document.elementFromPoint(left+width/2,top+height/2));
 }),'Level action must stay available at '+section);
}

async function checkPannedKeyboard(page,field,profile){
 const level=page.locator('#advance-class');
 const saved=await field.evaluate(el=>[el.value,el.selectionStart,el.selectionEnd,el.selectionDirection]);
 const viewport=async(height,offsetTop)=>{
  await page.evaluate(([height,offsetTop])=>{
   const v=visualViewport,resize=height!==v.height;
   for(const [key,value] of Object.entries({height,offsetTop})){
    if(value==null)delete v[key];
    else Object.defineProperty(v,key,{configurable:true,value});
   }
   v.dispatchEvent(new Event(resize?'resize':'scroll'));
  },[height,offsetTop]);
  await frame(page);
 };
 const check=async(atEnd=true)=>{
  const state=await field.evaluate(el=>{
   const r=el.getBoundingClientRect(),s=getComputedStyle(el),v=visualViewport;
   const top=Math.max(v.offsetTop,document.querySelector('.hero-toolbar').getBoundingClientRect().bottom);
   const bottom=Math.min(v.offsetTop+v.height,document.querySelector('.bottomnav').getBoundingClientRect().top);
   return {
    visible:r.top>=top&&r.bottom<=bottom,
    wholeLine:el.clientHeight-parseFloat(s.paddingTop)-parseFloat(s.paddingBottom)>=Math.floor(parseFloat(s.lineHeight)),
    focused:document.activeElement===el,atEnd:el.scrollHeight-el.scrollTop-el.clientHeight<parseFloat(s.lineHeight),
    cursor:el.selectionStart
   };
  });
  const {cursor,atEnd:nearEnd,...box}=state;
  assert.deepEqual(box,{visible:true,wholeLine:true,focused:true});
  if(atEnd){
   assert.ok(nearEnd);
   assert.equal(cursor,(await field.inputValue()).length);
  }
 };
 try{
  await field.press('Control+End');
  await frame(page);
  await viewport(215,0);
  await check();
  await assertLevelVisible(level,'visual keyboard');
  await page.screenshot({path:join(out,profile.width+'-keyboard.png'),scale:'css'});
  for(const offset of [95.5,184,0]){
   await viewport(215,offset);
   await check();
  }
  // Pan the keyboard while reading the first line with the caret still at the end.
  await field.evaluate(el=>{el.scrollTop=0;});
  await frame(page);
  await viewport(215,184);
  assert.equal(await field.evaluate(el=>el.scrollTop),0,'Do not jump back to the caret while reading');
  assert.equal(await field.inputValue(),saved[0]);
  // Backward selection halfway through a draft with short, unwrapped lines.
  const text=Array.from({length:31},(_,i)=>'Шаг '+i).join('\n');
  await field.fill(text);
  const mid=text.indexOf('Шаг 15');
  await field.evaluate((el,start)=>{
   el.setSelectionRange(start,start+3,'backward');
   el.scrollTop=14*parseFloat(getComputedStyle(el).lineHeight);
  },mid);
  await frame(page);
  for(const offset of [0,184,0]){
   await viewport(215,offset);
   await check(false);
   const reading=await field.evaluate(el=>{
    const style=getComputedStyle(el),line=parseFloat(style.lineHeight);
    const y=parseFloat(style.paddingTop)+15*line-el.scrollTop;
    return [el.selectionStart,el.selectionEnd,el.selectionDirection,
     y>=-1&&y+line<=el.clientHeight+1,el===document.activeElement];
   });
   assert.deepEqual(reading,[mid,mid+3,'backward',true,true]);
  }
  await page.keyboard.insertText('Ход');
  await frame(page);
  assert.equal(await field.inputValue(),text.replace('Шаг 15','Ход 15'));
  await field.fill(saved[0]);
  // A full-width shortcut has no room for an external focus outline.
  const allies=page.locator('#hero-jump-allies');
  await allies.evaluate(el=>{
   const rail=el.parentElement;
   rail.scrollLeft+=el.getBoundingClientRect().left-rail.getBoundingClientRect().left;
  });
  await frame(page);
  const point=await allies.boundingBox();
  await page.touchscreen.tap(point.x+point.width/2,point.y+point.height/2);
  await frame(page);
  const visibleShortcut=()=>allies.evaluate(el=>{
   const r=el.getBoundingClientRect(),rail=el.parentElement.getBoundingClientRect();
   return r.left>=rail.left-1&&r.right<=rail.right+1&&el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
  });
  assert.ok(await visibleShortcut(),'The outline must not displace a full-width shortcut on tap');
  await viewport(null,null);
  await page.locator('#hero-allies-heading:focus').waitFor();
  assert.ok(await visibleShortcut(),'Keep the selected shortcut visible when the keyboard closes');
  await page.screenshot({path:join(out,profile.width+'-allies.png'),scale:'css'});
  assert.equal(await field.inputValue(),saved[0]);
 }finally{
  await viewport(null,null);
  await field.evaluate((el,[,start,end,direction])=>el.setSelectionRange(start,end,direction),saved);
  await frame(page);
 }
 assert.equal(await level.getAttribute('aria-label'),'Повысить уровень');
 const levelLabel=level.locator('.heading-action-label');
 assert.notEqual(await level.locator('.heading-action-icon').isVisible(),await levelLabel.isVisible(),
  'Exactly one level affordance must be visible after closing the keyboard');
 if(await levelLabel.isVisible())assert.equal(await levelLabel.innerText(),'Повысить уровень');
 for(const button of [level,page.locator('#sheet-save'),page.locator('#sheet-cancel')]){
  assert.ok(await button.evaluate(el=>{
   const b=el.getBoundingClientRect();
   return b.width>=44&&b.height>=44&&[b.left+7,b.right-7].every(x=>
    [b.top+2,b.bottom-2].every(y=>el.contains(document.elementFromPoint(x,y))));
  }),'Level, save and cancel must remain reachable after closing the keyboard');
 }
}

async function checkVisualKeyboard(page,field){
 // Simulate a keyboard that shrinks the visual viewport only, not an Android device.
 const before=await field.evaluate(el=>[el.value,el.selectionStart,innerHeight]);
 try{
  await page.evaluate(()=>{
   Object.defineProperty(visualViewport,'height',{configurable:true,value:Math.floor(innerHeight*.55)});
   visualViewport.dispatchEvent(new Event('resize'));
  });
  await frame(page);
  const position=await field.evaluate(el=>{
   const box=el.getBoundingClientRect();
   return {visible:box.top>=document.querySelector('.hero-toolbar').getBoundingClientRect().bottom
     &&box.bottom<=visualViewport.height,focused:document.activeElement===el,draft:[el.value,el.selectionStart,innerHeight]};
  });
  assert.deepEqual(position,{visible:true,focused:true,draft:before});
 }finally{
  await page.evaluate(()=>{
   delete visualViewport.height;
   visualViewport.dispatchEvent(new Event('resize'));
  });
  await frame(page);
 }
 assert.equal(await page.locator('.hero-biography').evaluate(el=>el.style.paddingBlockEnd),'');
}

// Locator.tap() scrolls the target into view. Exercise native panning before any focus or tap.
async function checkRailSwipe(page,toolbar,level){
 const rail=toolbar.locator('.profile-sections');
 const start=await rail.evaluate(el=>({y:scrollY,top:el.getBoundingClientRect().top,max:el.scrollWidth-el.clientWidth}));
 assert.ok(start.max>0,'Touch profile must exercise an overflowing rail');
 const session=await page.context().newCDPSession(page);
 try{
  for(const end of [true,false]){
   const target=end?start.max:0;
   const offset=()=>rail.evaluate(el=>el.scrollLeft);
   for(let attempt=0;attempt<10&&Math.abs(await offset()-target)>1;attempt++){
    const box=await rail.boundingBox();
    for(let step=0;step<=10;step++){
     const x=box.x+box.width*(end ? .85-step*.07 : .15+step*.07);
     await session.send('Input.dispatchTouchEvent',{type:step?'touchMove':'touchStart',
      touchPoints:[{x,y:box.y+box.height/2,id:1}]});
    }
    await session.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    await rail.evaluate(el=>new Promise(resolve=>{
     let last=el.scrollLeft,frames=0;
     const settle=()=>{
      if(++frames>=60||frames>2&&last===el.scrollLeft)return resolve();
      last=el.scrollLeft;
      requestAnimationFrame(settle);
     };
     requestAnimationFrame(settle);
    }));
   }
   assert.ok(Math.abs(await offset()-target)<=1,'Swipe must reach both ends of the rail');
   assert.ok(await rail.evaluate((el,{start,end})=>{
    const button=el.querySelectorAll('[data-hero-section]');
    const edge=end?button[button.length-1]:button[0];
    const r=edge.getBoundingClientRect(),bar=el.getBoundingClientRect();
    return Math.abs(scrollY-start.y)<=1&&Math.abs(bar.top-start.top)<=1
     &&r.left>=bar.left-1&&r.right<=bar.right+1&&edge.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
   },{start,end}),'The sheet stays put and the edge button is reachable');
   await assertLevelVisible(level,'swipe');
  }
 }finally{await session.detach();}
}

async function checkPassageReturn(page){
 const size=page.viewportSize();
 const text=page.locator('#hero-block-allies p.hero-biography-value');
 await page.locator('#hero-jump-allies').press('Enter');
 const marker=await text.evaluate(el=>{
  const offset=el.textContent.indexOf('\n',Math.floor(el.textContent.length/2))+1;
  const range=document.createRange();
  range.setStart(el.firstChild,offset);
  range.setEnd(el.firstChild,offset+1);
  const edge=document.querySelector('.hero-toolbar').getBoundingClientRect().bottom;
  window.scrollBy({top:range.getBoundingClientRect().top-edge-4,behavior:'instant'});
  return offset;
 });
 await frame(page);
 const visible=()=>text.evaluate((el,offset)=>{
  const range=document.createRange();
  range.setStart(el.firstChild,offset);
  range.setEnd(el.firstChild,offset+1);
  const rect=range.getBoundingClientRect();
  return el.contains(document.elementFromPoint(rect.left+rect.width/2,rect.top+rect.height/2));
 },marker);
 assert.ok(marker>0&&await visible(),'Start with the marker visible midway through the passage');
 await go(page,'campaign');
 const back=page.locator('.play-heading [data-campaign-action=return-game]');
 await back.waitFor();
 await page.setViewportSize({width:size.height,height:size.width});
 await frame(page);
 await back.click();
 await text.waitFor();
 await frame(page);
 assert.ok(await visible(),'Return to the same character after reflow');
 await page.setViewportSize(size);
 await frame(page);
}

async function checkSheetReturn(page,profile){
 const jump=page.locator('#hero-jump-backstory');
 const field=page.locator('#hero-bio-input-backstory');
 const rail=page.locator('.hero-toolbar .profile-sections');
 const back=page.locator('.play-heading [data-campaign-action=return-game]');
 const size=page.viewportSize();
 const read=()=>field.evaluate(el=>[el.value,el.selectionStart,el.selectionEnd,el.selectionDirection]);
 const position=()=>rail.evaluate(row=>[scrollY,row.scrollLeft]);
 await jump.press('Enter');
 await page.locator('#sheet-edit').press('Enter');
 await field.fill('Встреча на мосту.\n'.repeat(25));
 await field.press('Control+End');
 await field.press('Shift+ArrowLeft');
 // A second open editor must not supersede the following explicit section jump.
 const goals=page.locator('#hero-bio-input-goals');
 await goals.fill('Вернуться к мосту');
 await jump.press('Enter');
 await frame(page);
 const draft=await read(),before=await position();
 for(const rotate of [false,true]){
  await go(page,'campaign');
  await back.waitFor();
  if(rotate){
   await page.setViewportSize({width:size.height,height:size.width});
   await frame(page);
  }
  await back.click();
  await field.waitFor();
  await frame(page);
  assert.deepEqual(await read(),draft,'Keep the unfinished text and selection');
  assert.equal(await goals.inputValue(),'Вернуться к мосту');
  if(!rotate)assert.deepEqual(await position(),before,'Return to both scroll positions');
  if(rotate)await page.screenshot({path:join(out,profile.width+'-sheet-return.png'),scale:'css'});
  assert.ok(await jump.evaluate(button=>{
   const b=button.getBoundingClientRect(),r=button.parentElement.getBoundingClientRect();
   return b.left>=r.left-1&&b.right<=r.right+1&&button.contains(document.elementFromPoint(b.left+b.width/2,b.top+b.height/2));
  }),'Keep the section shortcut visible');
  assert.ok(await field.evaluate(el=>{
   const box=el.getBoundingClientRect(),dock=document.querySelector('.bottomnav').getBoundingClientRect();
   return box.top>=document.querySelector('.hero-toolbar').getBoundingClientRect().bottom-1
    &&box.bottom<=(dock.height?dock.top:innerHeight)+1;
  }),'Return to the draft between both bars at '+profile.width);
 }
 await page.setViewportSize(size);
 await frame(page);
 await page.locator('#sheet-cancel').press('Enter');
}

async function checkCharacterToolbar(page,profile) {
 const toolbar=page.locator('.hero-toolbar');
 const sectionButton=label=>toolbar.getByRole('button',{name:new RegExp('^([^—]+ — )?'+label+'$')});
 const sections=toolbar.locator('[data-hero-section]');
 const level=toolbar.getByRole('button',{name:'Повысить уровень',exact:true});
 const expected=['Характеристики','Мировоззрение','Внешность','Союзники и организации','Цели','Идеалы','Привязанности','Слабости','Предыстория'];
 assert.deepEqual(await sections.evaluateAll(list=>list.map(el=>el.title)),expected);
 await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));
 await frame(page);
 assert.ok(await page.evaluate(()=>window.scrollY>0),'The character sheet should scroll');
 await assertLevelVisible(level,'end of sheet');
 if(profile.width<1000)await checkRailSwipe(page,toolbar,level);
 async function assertSectionVisible(section,focused=true){
  const position=await section.evaluate(button=>{
   const buttonBounds=button.getBoundingClientRect();
   const railBounds=button.closest('.profile-sections').getBoundingClientRect();
   const hit=document.elementFromPoint(buttonBounds.left+buttonBounds.width/2,buttonBounds.top+buttonBounds.height/2);
   return {focused:button===document.activeElement,visible:button.contains(hit)
    &&buttonBounds.left>=railBounds.left-1&&buttonBounds.right<=railBounds.right+1};
  });
  assert.deepEqual(position,{focused,visible:true},'Keep the visible shortcut for the selected section');
 }
 if(profile.width===1512){
  await sections.last().focus();
  for(const viewport of [viewportSizes[1],viewportSizes[2],viewportSizes[3],viewportSizes[0]]){
   await page.setViewportSize(viewport);
   await frame(page);
   await assertLevelVisible(level,'resize '+viewport.width);
   await assertSectionVisible(sections.last());
  }
 }
 await sections.first().focus();
 for(const section of await sections.all()){
  await assertSectionVisible(section);
  await page.keyboard.press('Tab');
 }
 assert.equal(await level.evaluate(button=>button===document.activeElement),true);
 for(const label of expected){
  const jump=sectionButton(label);
  if(profile.width<1000)await jump.tap();
  else await jump.press('Enter');
  await frame(page);
  await checkTarget(label);
  if(profile.width===820||profile.width===1180){
   if(label==='Внешность'){
    // Isolate a late render with no geometry change. No scroll event renews the anchor.
    const replaced=await page.evaluate(()=>{
     const heading=document.activeElement,top=window.scrollY;
     render();
     return !heading.isConnected&&document.activeElement.id===heading.id&&top===window.scrollY;
    });
    assert.ok(replaced,'Refresh should restore the selected heading without scrolling');
    await frame(page);
   }
   const rotated=profile.width===820?viewportSizes[1]:viewportSizes[2];
   for(const size of [rotated,{width:profile.width,height:profile.height}]){
    await page.setViewportSize(size);
    await frame(page);
    await checkTarget(label);
    await assertSectionVisible(jump,false);
   }
   if(label==='Предыстория'&&profile.width===1180){
    const row=toolbar.locator('.profile-sections');
    await row.evaluate(el=>{el.scrollLeft=0});
    await frame(page);
    await page.setViewportSize(rotated);
    await frame(page);
    assert.equal(await row.evaluate(el=>el.scrollLeft),0,'respect a swipe away from the active section');
    await page.setViewportSize(viewportSizes[1]);
    await frame(page);
    await jump.press('Enter');
    await frame(page);
   }
   const pencil=page.locator('#sheet-edit');
   await pencil.focus();
   await rotateWithAction(pencil,rotated);
   if(label==='Внешность'){
    await pencil.press('Enter');
    const field=page.getByRole('textbox',{name:label,exact:true});
    await field.fill('Пробный черновик');
    await page.locator('#sheet-save').focus();
    await rotateWithAction(page.locator('#sheet-save'),rotated);
    await page.keyboard.press('Tab');
    await rotateWithAction(page.locator('#sheet-cancel'),rotated);
    assert.equal(await field.inputValue(),'Пробный черновик');
    await page.keyboard.press('Enter');
    await field.waitFor({state:'hidden'});
    await jump.press('Enter');
    await frame(page);
    await checkTarget(label);
    await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));
    await frame(page);
    await page.setViewportSize(rotated);
    await frame(page);
    const stillAway=await page.getByRole('heading',{name:label,exact:true}).evaluate(el=>
     el===document.activeElement&&el.getBoundingClientRect().bottom<document.querySelector('.hero-toolbar').getBoundingClientRect().bottom);
    assert.ok(stillAway,'Do not pull the reader back to a heading scrolled away before rotation');
    await page.setViewportSize({width:profile.width,height:profile.height});
    await frame(page);
   }
  }
 }
 async function rotateWithAction(button,rotated){
  for(const size of [rotated,{width:profile.width,height:profile.height}]){
   await page.setViewportSize(size);
   await frame(page);
   const visible=await button.evaluate(el=>{
    const r=el.getBoundingClientRect();
    const bar=document.querySelector('.hero-toolbar').getBoundingClientRect();
    const dock=document.querySelector('.bottomnav').getBoundingClientRect();
    return document.activeElement===el&&r.top>=bar.top-1&&r.bottom<=bar.bottom+1&&r.bottom<=(dock.height?dock.top:innerHeight)+1
     &&el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
   });
   assert.ok(visible,await button.getAttribute('aria-label')+' at '+size.width);
  }
 }
 async function checkTarget(label){
  const position=await page.getByRole('heading',{name:label,exact:true}).evaluate(element=>{
   const heading=element.getBoundingClientRect();
   const bottom=document.querySelector('.hero-toolbar').getBoundingClientRect().bottom;
   const dock=document.querySelector('.bottomnav').getBoundingClientRect();
   return {focused:element===document.activeElement,
    visible:heading.top>=bottom-1&&heading.bottom<=(dock.height?dock.top:innerHeight)+1,
    exposed:element.contains(document.elementFromPoint(heading.left+heading.width/2,heading.top+heading.height/2))};
  });
  assert.deepEqual(position,{focused:true,visible:true,exposed:true},label+' must receive visible focus below the toolbar');
  await assertLevelVisible(level,label);
 }
 if(profile.capture.includes('hero-sticky')){
  await page.screenshot({path:join(out,profile.width+'-hero-sticky.png'),scale:'css'});
 }
 const position=()=>page.evaluate(()=>[window.scrollY,document.querySelector('.profile-sections').scrollLeft]);
 if(profile.width===1512){
  await page.setViewportSize({width:1000,height:570});
  await frame(page);
  await sections.last().evaluate(button=>button.focus({preventScroll:true}));
  await frame(page);
  await assertSectionVisible(sections.last());
  const offset=await page.evaluate(()=>window.scrollY);
  assert.ok(offset>0);
  await page.keyboard.press('Tab');
  await frame(page);
  assert.ok(await level.evaluate(button=>document.activeElement===button));
  await assertLevelVisible(level,'Tab from backstory');
  assert.equal(await page.evaluate(()=>window.scrollY),offset,'Tab must not scroll the sheet behind pinned controls');
  await page.keyboard.press('Shift+Tab');
  await frame(page);
  await assertSectionVisible(sections.last());
  assert.equal(await page.evaluate(()=>window.scrollY),offset,'Shift+Tab must not scroll the sheet');
  await page.setViewportSize(viewportSizes[0]);
  await frame(page);
 }
 const beforeLevel=await position();
 if(profile.width<1000){
  // Tap the visible sticky action without letting the driver scroll its layout box into view.
  const box=await level.boundingBox();
  await page.touchscreen.tap(box.x+box.width/2,box.y+box.height/2);
 }else await level.press('Enter');
 // This load fixture uses template stats. Wait for the server-backed setup actions, not the initial title.
 const wizard=page.locator('#dialog[open] #class-advancement-host');
 await wizard.getByRole('button',{name:'Заполнить класс и уровень',exact:true}).waitFor();
 await wizard.getByRole('button',{name:'Заполнить характеристики',exact:true}).waitFor();
 await page.keyboard.press('Escape');
 await page.locator('#dialog[open]').waitFor({state:'hidden'});
 await frame(page);
 assert.equal(await level.evaluate(button=>button===document.activeElement),true,'Esc must return to level action');
 await assertLevelVisible(level,'return from wizard');
 assert.deepEqual(await position(),beforeLevel,'Opening and cancelling advancement must keep both scroll positions');
 if(profile.width===1180||profile.width===820){
  const portrait=profile.width===1180;
  await level.press('Enter');
  await wizard.getByRole('button',{name:'Заполнить характеристики',exact:true}).waitFor();
  await page.setViewportSize(portrait?viewportSizes[2]:viewportSizes[1]);
  await frame(page);
  await page.keyboard.press('Escape');
  await page.locator('#dialog[open]').waitFor({state:'hidden'});
  await frame(page);
  assert.ok(await level.evaluate(button=>button===document.activeElement),'Focus after rotation');
  await assertLevelVisible(level,'return after rotation');
  await page.setViewportSize(portrait?viewportSizes[1]:viewportSizes[2]);
  await frame(page);
 }
 const edit=page.locator('#sheet-edit');
 await edit.press('Enter');
 if(profile.width===1512){
  // Capture the same pinned editor at both ends of a single unsaved draft.
  assert.equal(await page.locator('.hero-biography textarea').count(),8);
  assert.equal(await page.locator('[data-biography-action]').count(),0);
  await page.evaluate(()=>window.scrollTo(0,0));
  await frame(page);
  await page.screenshot({path:join(out,'sheet-batch-edit.png'),scale:'css'});
  const positions=()=>toolbar.locator('[data-sheet-action]').evaluateAll(list=>list.map(el=>{
   const r=el.getBoundingClientRect();
   return [el.id,Math.round(r.left),Math.round(r.width),el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2))];
  }));
  const scrollStart=await page.evaluate(()=>window.scrollY);
  const before=await positions();
  assert.deepEqual(before.map(([id,,,hit])=>[id,hit]),[['sheet-save',true],['sheet-cancel',true]]);
  await page.locator('#hero-bio-input-appearance').fill('Серый плащ с медной застёжкой. На левой ладони шрам.');
  await page.locator('#hero-bio-input-allies').fill('Смотрительница маяка и братство лодочников.');
  await page.locator('#hero-bio-input-goals').fill('До заката вернуть огонь на северный маяк.');
  await sectionButton('Внешность').press('Enter');
  await frame(page);
  await checkTarget('Внешность');
  assert.ok(await page.evaluate(()=>window.scrollY)>scrollStart,'The draft must scroll before comparing the pinned actions');
  assert.deepEqual(await positions(),before,'Pinned save and cancel must remain aligned and reachable');
  await page.screenshot({path:join(out,'sheet-batch-blocks.png'),scale:'css'});
 }
 const textarea=page.getByRole('textbox',{name:'Предыстория',exact:true});
 await page.locator('#hero-jump-backstory').press('Enter');
 await page.keyboard.press('Tab');await frame(page);
 const editorPosition=await textarea.evaluate(input=>({
  focused:input===document.activeElement,
  belowToolbar:input.getBoundingClientRect().top>=document.querySelector('.hero-toolbar').getBoundingClientRect().bottom,
 }));
 assert.deepEqual(editorPosition,{focused:true,belowToolbar:true},'Editor focus must stay below the toolbar');
 if(profile.width<=1180)await checkVisualKeyboard(page,textarea);
 if(narrowPhone)await checkPannedKeyboard(page,textarea,profile);
 if(profile.width===390){
  const originalSize=page.viewportSize();
  await page.keyboard.press('Control+A');
  await page.keyboard.insertText('Вымышленная заметка с курсором посередине.');
  await page.keyboard.press('ArrowLeft');
  const draft=await textarea.inputValue();
  const caret=await textarea.evaluate(input=>input.selectionStart);
  for(const width of largePhone?[700,480,421,420,390,375,360,320]:[700,320]){
   await page.setViewportSize({width,height:212});
   await frame(page);
   const position=await textarea.evaluate((input,caret)=>{
    const {top,bottom}=input.getBoundingClientRect();
    const header=document.querySelector('.hero-toolbar').getBoundingClientRect();
    const dock=document.querySelector('.bottomnav').getBoundingClientRect();
    const style=getComputedStyle(input);
    const textSpace=input.clientHeight-parseFloat(style.paddingTop)-parseFloat(style.paddingBottom);
    return {
     visible:top>=header.bottom&&bottom<=dock.top&&textSpace>=Math.floor(parseFloat(style.lineHeight)),
     caret:input===document.activeElement&&input.selectionStart===caret,
    };
   },caret);
   assert.deepEqual(position,{visible:true,caret:true});
   assert.equal(await textarea.inputValue(),draft);
   await assertLevelVisible(level,'typing at '+width);
   if(largePhone&&width===320){
    const longJump=sectionButton('Союзники и организации');
    await page.screenshot({path:join(out,profile.theme+'-short-editor.png'),scale:'css'});
    await longJump.press('Enter');
    await frame(page);
    await assertSectionVisible(longJump,false);
    await checkTarget('Союзники и организации');
    await page.locator('#hero-jump-backstory').press('Enter');
    await frame(page);
    await textarea.focus();
    await frame(page);
   }
  }
  for(const action of ['cancel','save']){
   const button=page.locator('#sheet-'+action);
   await button.focus();await frame(page);
   assert.ok(await button.evaluate(el=>{
    const box=el.getBoundingClientRect();
    return el===document.activeElement&&box.top>=0&&el.contains(document.elementFromPoint(box.x+box.width/2,box.y+box.height/2))
     &&box.bottom<=document.querySelector('.bottomnav').getBoundingClientRect().top;
   }),action+' must fit between the pinned controls');
  }
  await textarea.focus();
  await frame(page);
  await page.evaluate(()=>window.scrollTo(0,0));
  await frame(page);
  await page.setViewportSize(originalSize);
  await frame(page);
  assert.ok(await page.evaluate(()=>window.scrollY<2),'Resizing must keep a manually scrolled position at the top');
 }
 await page.locator('#sheet-cancel').press('Enter');
 assert.equal(await edit.evaluate(button=>button===document.activeElement),true);
 if(profile.width===390){
  const originalSize=page.viewportSize();
  const sizes=largePhone?[[320,212],[320,300],[481,300],[600,212],[700,212],[390,844]]:[[320,212]];
  for(const [width,height] of sizes){
   await page.setViewportSize({width,height});
   await frame(page);
   await sectionButton('Союзники и организации').tap();
   await frame(page);
   await checkTarget('Союзники и организации');
   const editAllies=page.locator('#sheet-edit');
   await editAllies.focus();await frame(page);
   assert.ok(await editAllies.evaluate(button=>{
    const box=button.getBoundingClientRect();
    const bar=document.querySelector('.hero-toolbar').getBoundingClientRect();
    const dock=document.querySelector('.bottomnav').getBoundingClientRect();
    return document.activeElement===button&&box.top>=bar.top-1&&box.bottom<=dock.top+1
     &&button.contains(document.elementFromPoint(box.left+box.width/2,box.top+box.height/2));
   }),profile.theme+' pencil at '+width+'×'+height);
   if(width===700||height===844)assert.ok(await level.locator('.heading-action-label').isVisible());
  }
  await page.setViewportSize(originalSize);
  await frame(page);
 }
 await checkStatsReview(page,profile);
 return {sections:expected.length,checkedHeadings:expected,levelReturnRestored:true,statsFocusRestored:true,visibleAtEnd:true,visibleOnTab:true,headingFocused:true,editorFocusRestored:true};
}

async function verifyTabletResources(page){
 await page.evaluate(()=>document.fonts.ready);
 await frame(page);
 const info=await page.locator('#quick-resource-list').evaluate(list=>{
  const rail=list.getBoundingClientRect();
  const buttons=[...list.querySelectorAll('.resource-dots button')];
  const controls=[document.querySelector('#rest'),document.querySelector('#quick-tools-toggle')];
  if(innerWidth<1200&&!controls.every(control=>{
   const b=control.getBoundingClientRect();
   return b.width>=44&&b.height>=44&&b.bottom<=rail.top+1&&
    control.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2));
  }))throw Error('Rest or tools obstructed above slots at '+innerWidth);
  const visible=buttons.every(button=>{
   const r=button.getBoundingClientRect();
   return r.width>=44&&r.height>=44&&r.left>=rail.left&&r.right<=rail.right&&
    button.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
  });
  return {available:list.clientWidth,content:list.scrollWidth,targets:buttons.length,visible};
 });
 // This fixture has three slot levels and four inspiration dice. Larger
 // rosters must retain horizontal scrolling instead of shrinking targets.
 assert.equal(info.targets,13,JSON.stringify(info));
 assert.ok(info.visible&&info.content<=info.available,JSON.stringify({viewport:page.viewportSize(),info}));
 return info;
}

async function reviewResourceFocus(page,store,before,theme) {
 const list=page.locator('#quick-resource-list');
 const buttons=list.locator('.resource-dots button');
 const count=await buttons.count();
 assert.equal(count,13);
 const last=buttons.last();
 assert.equal(await last.getAttribute('data-resource'),'inspiration');
 const visible=async(control,label)=>{
  await frame(page);
  const check=await control.evaluate(el=>{
   const rect=el.getBoundingClientRect();
   const rail=el.closest('#quick-resource-list')?.getBoundingClientRect();
   return {
    focused:document.activeElement===el,
    size:rect.width>=44&&rect.height>=44,
    inside:rect.left>=(rail?.left??0)-1&&rect.right<=(rail?.right??innerWidth)+1,
    hit:el.contains(document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2))
   };
  });
  assert.ok(Object.values(check).every(Boolean),JSON.stringify({theme,label,viewport:page.viewportSize(),check}));
 };
 const resize=async(width,height=1440)=>{
  await page.setViewportSize({width,height});
  await frame(page);
 };
 await resize(820);
 await buttons.first().focus();
 for(let i=1;i<count;i++){
  await page.keyboard.press('Tab');
  await visible(buttons.nth(i),'Tab '+i);
 }
 for(const width of [900,1024,1199]){
  await resize(width);
  await visible(last,'portrait');
 }
 // Hold the real command until the compact rail has become the desktop panel.
 const endpoint='**/api/resources/change';
 const gate=Promise.withResolvers();
 const intercept=async route=>{await gate.promise;await route.continue();};
 await page.route(endpoint,intercept);
 try{
  await Promise.all([page.waitForRequest(endpoint),last.tap()]);
  await resize(1440,820);
  await visible(last,'pending');
  assert.equal(store.read().revision,before.revision);
 }finally{
  gate.resolve();
  await page.unrouteAll({behavior:'wait'});
 }
 await ready(page);
 await visible(last,'saved');
 assert.equal(await last.getAttribute('data-delta'),'-1');
 assert.equal(store.read().revision,before.revision+1);
 assert.deepEqual(store.read().state,{...before.state,inspiration:before.state.inspiration+1});
 await resize(820);
 await visible(last,'after rotation');
 for(let i=count-2;i>=0;i--){
  await page.keyboard.press('Shift+Tab');
  await visible(buttons.nth(i),'Shift+Tab '+i);
 }
 await resize(1440,820);
 const rest=page.locator('#rest');
 await rest.tap();
 await page.locator('#dialog[open]').waitFor();
 await resize(820);
 await page.keyboard.press('Escape');
 await page.locator('#dialog').waitFor({state:'hidden'});
 await visible(rest,'rest return');
 await buttons.first().focus();
 await page.keyboard.press('Tab');
 await visible(buttons.nth(1),'before scroll');
 await list.evaluate(el=>{el.scrollLeft=el.scrollWidth;});
 await frame(page);
 await resize(840);
 const scroll=await list.evaluate(el=>({left:el.scrollLeft,max:el.scrollWidth-el.clientWidth}));
 assert.ok(scroll.max>0&&Math.abs(scroll.left-scroll.max)<=1,JSON.stringify(scroll));
 assert.equal(store.read().revision,before.revision+1);
 assert.deepEqual(store.read().context,before.context);
 return {theme,count,scroll,changes:1};
}

async function reviewDelayedArt(page,profile,release){
 const first=page.locator('.play-spell-action button:visible').first();
 await first.focus();
 await frame(page);
 const buttons=()=>page.locator('.play-spell-action button:visible').evaluateAll(nodes=>nodes.map(node=>{
  const {x,y,width,height}=node.getBoundingClientRect();
  return {x,y,width,height,focused:node===document.activeElement};
 }));
 const before=await buttons();
 assert.ok(before[0].focused);
 const initial=await visibleArt(page,illustratedIds);
 assert.ok(initial.length&&initial.every(icon=>!icon.ready),'Expected delayed visible art');
 release();
 const loaded=await waitForVisibleArt(page,illustratedIds);
 await frame(page);
 assert.deepEqual(loaded,initial.map(icon=>({...icon,ready:true})),'Art moved during loading');
 assert.deepEqual(await buttons(),before,'Action or focus moved during loading');
 console.log(profile.width,profile.theme,loaded.length,'illustrations stable');
 return {width:profile.width,theme:profile.theme,illustrations:loaded.length};
}

async function run(browser,profile) {
 const store=openStore(':memory:',{campaignPeople:true,coinWalletWrites:true,classAdvancement:true});
 const command=fields=>({mutationId:randomUUID(),expectedRevision:store.read().revision,...fields});
 store.importActive(command({destination:'new-campaign',file:exported}));
 store.catalog.installBundled({version:store.catalog.previewBundled().version});
 const {characterId}=store.read().context;
 for(const field of ['allies','backstory']){
  store.saveCharacterBiography(command({characterId,field,value:'Вымышленный странник нашёл мост и записал его историю.\n'.repeat(field==='allies'?60:14)}));
 }
 const before=store.read();
 const server=createApp(store,{artLibrary,classAdvancement:true});
 let page,releaseArt;
 try{
  await new Promise((ok,fail)=>{server.once('error',fail);server.listen(4337,'127.0.0.1',ok)});
  page=await browser.newPage({viewport:{width:profile.width,height:profile.height},hasTouch:profile.width<1000});
  page.setDefaultTimeout(7500);
  await page.addInitScript(theme=>localStorage.setItem('skaz-theme',theme),profile.theme);
  if(process.env.SKAZ_QA_DELAY_ART==='1'){
   const gate=new Promise(resolve=>{releaseArt=resolve;});
   await page.route('**/art/common/*.png',async route=>{
    await gate;
    await route.continue();
   });
  }
  await page.goto(origin+'/#play');
  await ready(page);
  await page.locator('#play-battle-toggle').click();
  assert.equal(await page.locator('#play-round-label').textContent(),'1');
  await page.locator('.play-spell-action').first().waitFor();
  if(releaseArt){
   const delayed=await reviewDelayedArt(page,profile,releaseArt);
   assert.equal(store.read().revision,before.revision);
   assert.deepEqual(store.read().context,before.context);
   return delayed;
  }
  if(resourceFocus)return await reviewResourceFocus(page,store,before,profile.theme);
  const views=[await screen(page,profile,'play')];
  if(profile.width===1512&&!chromiumPath){
   const wide=views[0];
   // Figma 288:3 starts content at 210. Native scrollbars reduce the space
   // available for the proportional sidebar and gutter, not the fixed rail.
   const basis=process.env.SKAZ_QA_NATIVE_SCROLLBARS==='1'?wide.layoutWidth:1512;
   assert.ok(basis>=1492&&basis<=1512,JSON.stringify({wide}));
   const scale=basis/1512;
   assert.ok(Math.abs(wide.sidebar.width-210*scale)<=1&&Math.abs(wide.actions.x-264*scale)<=2,JSON.stringify({wide}));
  }
  let characterToolbar;
  for(const route of routes){
   await page.evaluate(watchShell);
   if(route==='people'){
    const shortcut=page.locator('.sidebar nav [data-campaign-people-shortcut]');
    if(await shortcut.isVisible())await shortcut.click();
    else{
     await go(page,'campaign');
     await page.locator('.campaign-sections button[data-target=people]').click();
    }
    const heading=page.locator('#campaign-section-heading:focus');
    await heading.waitFor();
    await frame(page);
    const visible=await page.locator('#campaign-people-toolbar').evaluate(el=>{
     const r=el.getBoundingClientRect();
     const nav=document.querySelector('.bottomnav');
     const bottom=nav?.getClientRects().length?nav.getBoundingClientRect().top:innerHeight;
     return r.top>=0&&r.bottom<=bottom+1;
    });
    assert.ok(visible,'People heading and add button above navigation');
   }else{
    await go(page,route);
    await page.waitForURL(new RegExp('#'+route+'$'));
   }
   if(route==='spells')await page.getByRole('region',{name:'Результаты книги заклинаний'}).waitFor();
   if(route==='inventory')await page.locator('#inventory-page').waitFor();
   if(route==='library')await page.locator('#catalog-search').waitFor();
   if(route==='campaign')await page.locator('.campaign-sections').waitFor();
   await checkTransition(page,route);
   const view=await screen(page,profile,route);
   for(const key of ['strip','actor','health','armor','effects','wallet']){
    assert.deepEqual(view[key],views[0][key],key+' moved on '+route);
   }
   assert.deepEqual(view.menu,views[0].menu,'Session menu moved on '+route);
   assert.equal(view.resources,null,'Resource panel belongs to Quick Access');
   views.push(view);
   if(route==='hero'){
    characterToolbar=await checkCharacterToolbar(page,profile);
    await checkSheetReturn(page,profile);
    await checkPassageReturn(page);
   }
   else assert.equal(await page.locator('.hero-toolbar').count(),0);
  }
  const returnFromCampaign = page.locator('.play-heading [data-campaign-action=return-game]');
  assert.equal(await returnFromCampaign.getAttribute('aria-label'),'Назад');
  await returnFromCampaign.click();
  await page.waitForURL(/#library$/);
  await go(page,'play');
  await page.waitForURL(/#play$/);
  await go(page,'campaign');
  await page.waitForURL(/#campaign$/);
  assert.equal(await returnFromCampaign.getAttribute('aria-label'),'Вернуться в игру');
  await returnFromCampaign.click();
  await page.waitForURL(/#play$/);
  assert.equal(await page.locator('#play-round-label').textContent(),'1');
  await battleBookReturn(page,profile);
  if(profile.capture.includes('health')){
   await page.locator('#workspace-health').click();
   await page.locator('dialog[open]').waitFor();
   await page.screenshot({path:join(out,profile.width+'-health.png'),scale:'css'});
   await page.keyboard.press('Escape');
   await page.locator('dialog[open]').waitFor({state:'hidden'});
   assert.equal(await page.locator('#workspace-health').evaluate(el=>el===document.activeElement),true);
  }
  if(narrowPhone){
   assert.equal(await page.locator('body').getAttribute('data-theme'),profile.theme);
   const spell=page.locator('.play-spell-row').first();
   const title=await spell.locator('strong').textContent();
   await spell.evaluate(el=>el.scrollIntoView({block:'center'}));
   await frame(page);
   await page.screenshot({path:join(out,profile.width+'-actions.png'),scale:'css'});
   await spell.tap();
   const dialog=page.locator('dialog[open]');
   await dialog.waitFor();
   assert.ok(title&&(await dialog.textContent()).includes(title));
   await page.keyboard.press('Escape');
   await dialog.waitFor({state:'hidden'});
   await frame(page);
   assert.equal(await spell.evaluate(el=>{
    const r=el.getBoundingClientRect();
    return el===document.activeElement&&el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
   }),true,'Spell should regain visible focus');
   assert.equal(await page.locator('#play-round-label').textContent(),'1');
  }
  let resize;
  if(profile.width===1512){
   const wide=views[0];
   const economyInset=wide.strip.x+wide.strip.width-wide.economy.x-wide.economy.width;
   const actionInset=wide.actions.x-wide.sidebar.width;
   assert.equal(wide.economy.width,340);
   assert.ok(Math.abs(economyInset-actionInset)<=1,JSON.stringify({economyInset,actionInset,wide}));
   assert.ok(Math.abs(wide.economy.y-wide.strip.y-wide.strip.height-24)<=1,JSON.stringify({wide}));
   if(!chromiumPath){
    assert.ok(Math.abs(wide.economy.x-1102)<=2&&Math.abs(wide.economy.y-223)<=2,JSON.stringify({wide}));
   }
   await page.evaluate(()=>{window.ownerReviewResources=document.querySelector('#quick-resource-list');});
   resize=[];
   for(const viewport of [viewportSizes[2],viewportSizes[1],viewportSizes[0]]){
    await page.setViewportSize(viewport);
    await frame(page);
    const same=await page.evaluate(()=>window.ownerReviewResources===document.querySelector('#quick-resource-list'));
    assert.equal(same,true);
    assert.equal(await page.locator('#play-round-label').textContent(),'1');
    const info=await geometry(page);
    assert.ok(info.docWidth<=info.layoutWidth+1);
    await selectedTab(page,'play');
    if(viewport.width===profile.width){
     for(const key of ['sidebar','strip','actor','health','armor','effects','wallet','economy','actions']){
      assert.equal(info[key].x,wide[key].x,key+' shifted after rotation');
      assert.equal(info[key].width,wide[key].width,key+' resized after rotation');
     }
    }
    resize.push({viewport,same,visibleLayoutWidth:info.layoutWidth,documentWidth:info.docWidth});
   }
  }
  assert.equal(store.read().revision,before.revision);
  assert.deepEqual(store.read().context,before.context);
  return {width:profile.width,height:profile.height,theme:profile.theme,views,characterToolbar,resize,round:1,contextUnchanged:true};
 } finally {
  releaseArt?.();
  await page?.close();
  if(server.listening){server.closeAllConnections();await new Promise(ok=>server.close(ok));}
  store.close();
 }
}

mkdirSync(out,{recursive:true});
const browserOptions=chromiumPath?{executablePath:resolve(chromiumPath)}:{channel:'msedge'};
const largePhone=process.env.SKAZ_QA_LARGE_PHONE==='1';
const largeTablet=process.env.SKAZ_QA_LARGE_TABLET==='1';
const narrowPhone=process.env.SKAZ_QA_NARROW_PHONE==='1';
if((largePhone||narrowPhone)&&largeTablet)throw Error('Choose phone or tablet profiles');
const resourceFocus=process.env.SKAZ_QA_RESOURCE_FOCUS==='1';
if(resourceFocus&&process.env.SKAZ_QA_DELAY_ART==='1')throw Error('Use delayed art separately');
if(resourceFocus&&(largePhone||narrowPhone||largeTablet))throw Error('Use resource focus separately');
if(resourceFocus||largePhone||largeTablet)browserOptions.args=['--blink-settings=minimumFontSize=24'];
if(process.env.SKAZ_QA_NATIVE_SCROLLBARS==='1')browserOptions.ignoreDefaultArgs=['--hide-scrollbars'];
const browser=await chromium.launch({...browserOptions,headless:true});
try{
 const results=[];
 let reviewProfiles=profiles;
 if(narrowPhone){
  const capture=['play','hero','spells','health','inventory','library','people'];
  reviewProfiles=[
   {width:320,height:568,theme:'polar',capture},
   {width:360,height:740,theme:'atlas',capture},
   {width:375,height:740,theme:'coal',capture}
  ];
 }else if(largePhone){
  reviewProfiles=['polar','coal','atlas'].map(theme=>({...profiles.find(profile=>profile.width===390),theme,capture:['spells'],captureKey:'390-'+theme}));
 }
 if(largeTablet){
  const capture=['play','hero-sticky','people','spells'];
  reviewProfiles=[
   {width:720,height:1080,theme:'polar',capture},
   {width:744,height:1133,theme:'atlas',capture},
   {width:1133,height:744,theme:'coal',capture}
  ];
 }
 if(resourceFocus)reviewProfiles=['polar','coal','atlas'].map(theme=>({width:820,height:1440,theme}));
 for(const profile of reviewProfiles)results.push(await run(browser,profile));
 writeFileSync(join(out,chromiumPath?'chromium.json':'edge.json'),JSON.stringify({browser:browser.version(),results},null,2)+'\n');
}finally{await browser.close();}
