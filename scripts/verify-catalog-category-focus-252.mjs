import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';

if(!process.argv[2])throw Error('Usage: node scripts/verify-catalog-category-focus-252.mjs PLAYWRIGHT_PACKAGE_JSON');
const {chromium}=createRequire(resolve(process.argv[2]))('playwright');
const origin='http://127.0.0.1:4337';
const frame=page=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
const sizes=[[390,844],[600,1000],[744,1133],[1000,600]];
const order=['list','cards','artifact','item','monster','feat','spell','mechanic'];

async function checkControls(page,large){
 // On returning from a card, a non-focused control can scroll under the fixed menu.
 // Horizontal separation covers every scroll offset, including intermediate frames.
 for(const [width,height] of [[320,568],[360,800],[390,844],[568,320],[700,212],[744,1133],
   [820,1180],[999,610],[1000,599],[1000,600],[1024,1366],[1180,820],[1512,982]]){
  await page.setViewportSize({width,height});
  await frame(page);
  const layout=await page.evaluate(()=>{
   const menu=document.querySelector('#session-menu-trigger').getBoundingClientRect();
   const categories=[...document.querySelectorAll('.catalog-kinds button')];
   const controls=[...categories,...document.querySelectorAll('.catalog-layout button,#catalog-sort')];
   const boxes=controls.map(n=>n.getBoundingClientRect());
   return {count:boxes.length,gap:Math.min(...boxes.map(b=>b.left))-menu.right,
    touch:boxes.every(b=>b.width>=44&&b.height>=44&&b.right<=innerWidth),
    rows:new Set(categories.map(n=>n.getBoundingClientRect().top)).size,
    overflow:document.documentElement.scrollWidth>innerWidth};
  });
  const note=JSON.stringify({width,height,large,...layout});
  assert.equal(layout.count,order.length+1,note);
  assert.ok(layout.touch&&!layout.overflow&&layout.gap>=4,note);
  if(!large&&width===390)assert.equal(layout.rows,2,note);
 }
}

async function checkCutout(page){
 const session=await page.context().newCDPSession(page);
 const inset=(left,right)=>session.send('Emulation.setSafeAreaInsetsOverride',{insets:{left,right,bottom:0,top:0}});
 try{
  await page.locator('[data-catalog-kind=spell]').press('Enter');
  await settle(page);
  await page.locator('#catalog-filter-toggle').press('Enter');
  await page.locator('#catalog-filter-panel').waitFor();
  for(const [width,height] of [[320,568],[844,390],[1024,1366]]){
   await page.setViewportSize({width,height});
   for(const [left,right] of [[44,0],[0,44]]){
    await inset(left,right);
    await frame(page);
    const state=await page.evaluate(()=>{
     const menu=document.querySelector('#session-menu-trigger').getBoundingClientRect();
     const controls=document.querySelectorAll('#catalog-search :is(input,button,select),.catalog-kinds button,.catalog-display-controls :is(button,select),.catalog-tile-open>*,.catalog-tile-spell-action button');
     const boxes=[...controls].map(n=>n.getBoundingClientRect()).filter(b=>b.width);
     const labels=document.querySelectorAll('.catalog-specific label,#catalog-search button,.catalog-search-actions');
     return {menu:menu.left,gap:Math.min(...boxes.map(b=>b.left))-menu.right,
      end:innerWidth-Math.max(...boxes.map(b=>b.right)),
      clipped:[...labels].some(n=>n.scrollWidth>n.clientWidth+1),overflow:document.documentElement.scrollWidth>innerWidth};
    });
    assert.ok(state.menu>=left&&state.gap>=3&&state.end>=right&&!state.clipped&&!state.overflow,
      JSON.stringify({width,height,left,right,state}));
   }
  }
  await page.locator('#catalog-filter-toggle').press('Enter');
 }finally{
  await inset(0,0);
  await session.detach();
 }
}

async function checkFocus(page,key,selected=false){
 const result=await page.evaluate(()=>{
  const e=document.activeElement;
  const r=e.getBoundingClientRect();
  const hit=(x,y)=>e.contains(document.elementFromPoint(x,y));
  const body=[r.left+8,r.right-8].every(x=>[r.top+5,r.bottom-5].every(y=>hit(x,y)));
  const range=document.createRange();
  range.selectNodeContents(e);
  const t=range.getBoundingClientRect();
  return {key:e.dataset.catalogKind??e.dataset.catalogLayout,pressed:e.getAttribute('aria-pressed'),
   body,text:[t.left+1,t.right-1].every(x=>hit(x,t.top+t.height/2)),top:r.top,bottom:r.bottom};
 });
 assert.ok(result.key===key&&result.body&&result.text&&(!selected||result.pressed==='true'),
  JSON.stringify({key,selected,...page.viewportSize(),result}));
}

async function settle(page){
 await page.locator('#catalog-results[aria-busy=false]').waitFor();
 await frame(page);
 const text=await page.locator('#catalog-results').innerText();
 assert.match(text,/^(Найдено:|Ничего не найдено)/);
 return text.split('\n')[0];
}

async function verify(page,width,height,key){
 await page.setViewportSize({width,height});
 await page.locator('[data-catalog-kind=spell]').press('Enter');
 await settle(page);
 await page.locator('[data-catalog-layout=cards]').press('Enter');
 await page.locator('#catalog-next-bottom').press('Enter');
 await page.waitForFunction(()=>document.activeElement?.id==='catalog-result-heading'&&
  document.activeElement.innerText.includes('21–40'));
 await page.keyboard.press('Shift+Tab');
 await frame(page);
 assert.equal(await page.evaluate(()=>document.activeElement.id),'catalog-sort');
 for(const control of order){
  await page.keyboard.press('Shift+Tab');
  await frame(page);
  await checkFocus(page,control);
  if(control===key)break;
 }
 await page.keyboard.press('Enter');
 const caption=await settle(page);
 await checkFocus(page,key,true);
 await page.setViewportSize({width:height,height:width});
 await frame(page);
 await frame(page);
 await checkFocus(page,key,true);
 assert.equal(await settle(page),caption);
 // A real tap at the visible centre must work without locator auto-scrolling.
 const {x,y}=await page.evaluate(()=>{
  const r=document.activeElement.getBoundingClientRect();
  return {x:r.left+r.width/2,y:r.top+r.height/2};
 });
 // A repeated tap may leave the same selection even if it missed the control.
 const clicked=await page.evaluateHandle(()=>{
  const record={key:null};
  document.addEventListener('click',event=>{
   const button=event.target.closest('button');
   if(event.isTrusted&&button)record.key=button.dataset.catalogKind??button.dataset.catalogLayout;
  },{once:true,capture:true});
  return record;
 });
 try{
  await page.touchscreen.tap(x,y);
  await frame(page);
  assert.equal(await clicked.evaluate(record=>record.key),key);
 }finally{await clicked.dispose();}
 assert.equal(await settle(page),caption);
 await checkFocus(page,key,true);
 // A player may intentionally leave the focused control behind to read the results.
 if(key==='item'||key==='monster'){
  const away=()=>page.evaluate(k=>{
   const e=document.activeElement;
   return e.dataset.catalogKind===k&&e.getBoundingClientRect().bottom<0;
  },key);
  await page.locator('#catalog-results [data-catalog-entry]').nth(12).evaluate(card=>
   card.scrollIntoView({block:'center',behavior:'instant'}));
  await frame(page);
  assert.ok(await away(),'Reading setup');
  await page.setViewportSize({width,height});
  await frame(page);
  await frame(page);
  assert.ok(await away(),'Manual reading position pulled back to the category');
  assert.equal(await settle(page),caption);
 }
}

const fixture=createQuickAccessFixture({campaignPeople:true});
try{
 await new Promise((ok,fail)=>fixture.server.once('error',fail).listen(4337,'127.0.0.1',ok));
 const revision=async()=>(await (await fetch(origin+'/api/workspace')).json()).revision;
 const before=await revision();
 for(const large of [true,false]){
  const browser=await chromium.launch({channel:'msedge',ignoreDefaultArgs:['--hide-scrollbars'],
   args:large?['--blink-settings=minimumFontSize=24']:[]});
  try{
   for(const theme of ['polar','coal','atlas']){
    const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true});
    page.setDefaultTimeout(5000);
    try{
     await page.addInitScript(t=>localStorage.setItem('skaz-theme',t),theme);
     await page.goto(origin+'/#library');
     await page.locator('[data-catalog-kind=spell]').waitFor();
     assert.equal(await page.locator('body').getAttribute('data-theme'),theme);
     await checkControls(page,large);
     await checkCutout(page);
     for(const [w,h] of sizes)for(const key of order)await verify(page,w,h,key);
     console.log(theme,large?'large':'normal',sizes.length*order.length);
    }finally{await page.close();}
   }
  }finally{await browser.close();}
 }
 assert.equal(await revision(),before);
}finally{await fixture.stop();}
