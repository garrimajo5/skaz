import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve,join} from 'node:path';
import {mkdirSync} from 'node:fs';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';
import {frame,resizeVisibleArea} from './summon-viewport-252.mjs';
const [pkg,out,...flags]=process.argv.slice(2);
const edgesOnly=flags.includes('--edges');
if(flags.some(flag=>!['--wizard','--resume','--edges'].includes(flag))||(edgesOnly&&flags.includes('--resume')))
 throw Error('Usage: PLAYWRIGHT_PACKAGE OUT [--wizard] [--resume|--edges]');
const wizard=flags.includes('--wizard');
const resume=flags.includes('--resume');
const alternate=wizard?(resume?'prepared':'known'):'all';
const {chromium}=createRequire(resolve(pkg))('playwright');
const origin='http://127.0.0.1:4337';
const sizes=[[320,568],[568,320],[390,844],[700,212],[744,1133],[820,1180],[1180,820],[1512,982]];
if(out)mkdirSync(out,{recursive:true});

async function visible(page,context){
 await frame(page);
 const info=await page.evaluate(()=>{
  const selected=document.querySelector('#personal-spell-scopes [aria-pressed=true]');
  if(!selected)return {missing:true};
  const r=selected.getBoundingClientRect();
  const dock=document.querySelector('.bottomnav').getBoundingClientRect();
  const viewport=window.visualViewport;
  const end=Math.min(viewport.height+viewport.offsetTop,dock.height?dock.top:innerHeight);
  const hits=[r.left+3,r.right-3].every(x=>[r.top+3,r.bottom-3].every(y=>selected.contains(document.elementFromPoint(x,y))));
  return {key:selected.dataset.bookScope,focused:selected===document.activeElement,hits,
   start:viewport.offsetTop,top:r.top,bottom:r.bottom,end,overflow:document.documentElement.scrollWidth>innerWidth};
 });
 assert.ok(info.focused&&info.hits&&!info.overflow&&info.top>=info.start&&info.bottom<=info.end,
  JSON.stringify({context,info}));
 return info.key;
}

// --resume checks a saved page for a wizard and an unsubmitted search for a bard.
async function leaveBook(l){
 if(!resume||!wizard)await l(`[data-book-scope=${alternate}]`).tap();
 if(!resume)return;
 if(wizard){
  await l('#personal-spell-next').press('Enter');
  const row=l('#personal-spell-results [data-personal-spell]');
  assert.equal(await row.count(),1);
  const last=await row.getAttribute('data-personal-spell');
  assert.ok(last);
  assert.ok(await l('#personal-spell-next').isDisabled());
  return last;
 }
 await l('.book-filters summary').press('Enter');
 const field=l('#personal-spell-search input[name=q]');
 await field.fill('Далёкий маяк');
 await field.press('Enter');
 await l('[data-book-empty]').waitFor();
 await field.fill('Щит');
}

async function checkResume(l,last){
 const rows=l('#personal-spell-results [data-personal-spell]');
 if(wizard){
  await rows.first().waitFor();
  assert.equal(await rows.count(),1);
  assert.equal(await rows.getAttribute('data-personal-spell'),last);
  await l('#personal-spell-prev').press('Enter');
  assert.equal(await rows.count(),12);
  assert.ok(await l('#personal-spell-next').evaluate(el=>document.activeElement===el));
  return;
 }
 const field=l('#personal-spell-search input[name=q]');
 if(!await field.isVisible())await l('.book-filters summary').press('Enter');
 assert.equal(await field.inputValue(),'Щит');
 await l('[data-book-empty]').waitFor();
 await field.press('Enter');
 await rows.first().waitFor();
 assert.match(await rows.first().innerText(),/Щит/);
 const reset=l('#personal-spell-reset');
 await reset.press('Enter');
 assert.equal(await field.inputValue(),'');
 assert.ok(await reset.evaluate(el=>document.activeElement===el));
 assert.equal(await rows.count(),11);
}

async function check(browser,theme,large,width,height){
 const page=await browser.newPage({viewport:{width,height},hasTouch:true});
 const l=s=>page.locator(s);
 const context={theme,large,width,height};
 page.setDefaultTimeout(5000);
 try{
  await page.addInitScript(t=>localStorage.setItem('skaz-theme',t),theme);
  await page.goto(origin+'/#library');
  await l('[data-catalog-kind=spell]').press('Enter');
  await l('#catalog-next-bottom').waitFor();
  assert.equal(await l('body').getAttribute('data-theme'),theme);
  const link=l('.catalog-footer button');
  await link.press('Enter');
  await l('#personal-spell-results [data-personal-spell]').first().waitFor();
  const key=await visible(page,context);
  assert.equal(key,wizard?'prepared':'known');
  const scope=l('#personal-spell-scopes [aria-pressed=true]');
  const gap=await scope.evaluate(el=>{
   const heading=document.querySelector('#main .play-heading');
   const header=heading&&getComputedStyle(heading).position==='sticky'?heading.getBoundingClientRect().bottom:0;
   const crest=getComputedStyle(document.querySelector('#sync-status')).position==='fixed'
    ?document.querySelector('#session-menu-trigger').getBoundingClientRect().bottom:0;
   return el.getBoundingClientRect().top-Math.max(header,crest);
  });
  assert.ok(gap<=20,JSON.stringify({context,gap}));
  if(out&&theme==='polar'&&!large&&[320,1180].includes(width))await page.screenshot({path:join(out,width+'.png')});
  await page.setViewportSize({width:Math.max(height,320),height:width});
  await frame(page);
  assert.equal(await visible(page,{...context,rotated:true}),key);
  const last=await leaveBook(l);
  await l('nav button[data-page=library]:visible').first().tap();
  await l('[data-catalog-kind=spell]').press('Enter');
  const query=l('#catalog-search input[name=q]');
  await query.fill('Несуществующий слог Мирена');
  await query.press('Enter');
  await l('#catalog-results[aria-busy=false] .empty').waitFor();
  await query.focus();
  await resizeVisibleArea(page,Math.min(width,240),0);
  await link.evaluate(el=>scrollBy(0,el.getBoundingClientRect().bottom-visualViewport.height+8));
  await frame(page);
  const rect=await link.boundingBox();
  assert.ok(rect.y>=0&&rect.y+rect.height<=Math.min(width,240),JSON.stringify({context,rect}));
  await link.tap();
  assert.equal(await visible(page,{...context,keyboard:true}),alternate);
  await resizeVisibleArea(page,null,null);
  await page.setViewportSize({width,height});
  await frame(page);
  assert.equal(await visible(page,{...context,restored:true}),alternate);
  if(resume)await checkResume(l,last);
  await l('nav button[data-page=library]:visible').first().tap();
  await l('nav button[data-page=spells]:visible').first().tap();
  await l('.personal-book').waitFor();
  assert.equal(await l('.book-destination').count(),0);
  assert.equal(await page.evaluate(()=>scrollY),0);
  console.log(theme,large,width,height,'OK');
 }finally{await page.close()}
}

async function checkBookEdges(browser){
 const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true});
 try{
  page.setDefaultTimeout(5000);
  const cdp=await page.context().newCDPSession(page);
  await page.goto(origin+'/#spells');
  await page.locator('#personal-spell-results [data-personal-spell]').first().waitFor();
  const add=page.locator('#book-add-spell');
  const first=page.locator('[data-book-scope]').first();
  const summary=page.locator('.book-filters summary');
  const field=page.locator('#personal-spell-search input[name=q]');
  for(const [width,height,left,right] of [[390,844,0,0],[320,568,26,0],[568,320,0,36],[820,1180,0,0]]){
   await page.setViewportSize({width,height});
   await cdp.send('Emulation.setSafeAreaInsetsOverride',{insets:{left,right,top:0,bottom:0}});
   await frame(page);
   for(const control of [add,first,summary]){
    if(control===first)await page.locator('[data-book-scope=all]').tap();
    // Align the target manually. Locator.tap() could reveal a covered button.
    await control.evaluate(el=>scrollBy(0,el.getBoundingClientRect().top-9));
    await frame(page);
    const point=await control.evaluate(el=>{
     const box=el.getBoundingClientRect(),logo=document.querySelector('#session-menu-trigger').getBoundingClientRect();
     const x=box.left+3,y=logo.top+logo.height/2;
     return {x,y,gap:box.left-logo.right,hit:el.contains(document.elementFromPoint(x,y))};
    });
    assert.ok(point.gap>=4&&point.hit,JSON.stringify({width,height,left,right,point}));
    await page.touchscreen.tap(point.x,point.y);
    await frame(page);
    assert.equal(await page.locator('#session-menu[open]').count(),0);
    if(control===add){
     await page.locator('#play-search-query').waitFor();
     await page.keyboard.press('Escape');
     await page.locator('#dialog').waitFor({state:'hidden'});
     assert.ok(await add.evaluate(el=>document.activeElement===el));
    }
   }
   assert.equal(await first.getAttribute('aria-pressed'),'true');
   await field.waitFor();
   const layout=await page.locator('.book-toolbar').evaluate(el=>{
    const logo=document.querySelector('#session-menu-trigger').getBoundingClientRect();
    const boxes=[...el.querySelectorAll('button,input,select,summary,a')].map(e=>e.getBoundingClientRect());
    return {start:Math.min(...boxes.map(b=>b.left))-logo.right,
     end:document.documentElement.clientWidth-Math.max(...boxes.map(b=>b.right)),
     height:Math.min(...boxes.map(b=>b.height)),overflow:el.scrollWidth-el.clientWidth};
   });
   assert.ok(layout.start>=4&&layout.end>=right&&layout.height>=44&&layout.overflow<=1,JSON.stringify({width,left,right,layout}));
   await summary.press('Enter');
   await field.waitFor({state:'hidden'});
  }
  // Keep the original node: replacing it with an identical field still loses
  // the user's live selection when the toolbar reflows around a cutout.
  await page.setViewportSize({width:390,height:844});
  await frame(page);
  await summary.tap();
  await field.tap();
  await page.keyboard.insertText('Ледяное копьё');
  await page.keyboard.press('End');
  for(let i=0;i<5;i++)await page.keyboard.press('Shift+ArrowLeft');
  const input=await field.elementHandle();
  for(const [width,height,left,right] of [[320,568,0,0],[568,320,36,0],[568,320,0,36],[390,844,0,0],[820,1180,0,0],[1180,820,0,0],[390,844,0,0]]){
   await page.setViewportSize({width,height});
   await cdp.send('Emulation.setSafeAreaInsetsOverride',{insets:{left,right,top:0,bottom:0}});
   await frame(page);await frame(page);
   const state=await input.evaluate(el=>{
    const r=el.getBoundingClientRect(),dock=document.querySelector('.bottomnav').getBoundingClientRect();
    const hit=[r.left+3,r.right-3].every(x=>el===document.elementFromPoint(x,r.top+r.height/2));
    return {start:r.left,end:document.documentElement.clientWidth-r.right,top:r.top,
     bottom:(dock.height?dock.top:innerHeight)-r.bottom,hit,focused:document.activeElement===el,
     selected:el.value.slice(el.selectionStart,el.selectionEnd),direction:el.selectionDirection};
   });
   const why=JSON.stringify({width,height,left,right,state});
   assert.ok(state.focused&&state.hit&&state.top>=0&&state.bottom>=0&&state.start>=left&&state.end>=right,why);
   assert.equal(state.selected,'копьё',why);
   assert.equal(state.direction,'backward',why);
  }
  await page.keyboard.insertText('лезвие');
  assert.equal(await field.inputValue(),'Ледяное лезвие');
 }finally{await page.close()}
}

async function delayedBook(browser,fail,measure=false){
 const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true});
 page.setDefaultTimeout(5000);
 const l=s=>page.locator(s);
 try{
  await page.goto(origin+'/#library');
  await l('[data-catalog-kind=spell]').press('Enter');
  await l('#catalog-next-bottom').waitFor();
  // A fresh workspace already contains the book. Delay the read at the storage boundary.
  await page.evaluate(fail=>{
   const read=SkazStorage.spellbookData;
   SkazStorage.spellbookData=async()=>{
    SkazStorage.spellbookData=read;
    await new Promise(resolve=>{window.finishRead=resolve});
    if(fail)throw new Error('Временная ошибка');
    return read();
   };
  },fail);
  await l('.catalog-footer button').tap();
  await page.waitForFunction(()=>!!window.finishRead,null,{timeout:3000});
  await visible(page,{pending:true,fail});
  if(measure){
   const scope=l('#personal-spell-scopes [aria-pressed=true]');
   const before=await scope.boundingBox();
   await page.evaluate(()=>window.finishRead());
   await l('#personal-spell-results [data-personal-spell]').first().waitFor();
   await visible(page,{loaded:true});
   const after=await scope.boundingBox();
   assert.ok(before.y<80&&Math.abs(after.y-before.y)<1,JSON.stringify({before,after}));
   console.log('pending stable OK');
   return;
  }
  const summary=l('.book-filters summary');
  await summary.press('Enter');
  const input=l('#personal-spell-search input[name=q]');
  await input.fill('луч');
  await page.evaluate(()=>window.finishRead());
  await l(fail?'#personal-spell-retry':'#personal-spell-results [data-personal-spell]').first().waitFor();
  assert.equal(await input.inputValue(),'луч');
  assert.ok(await input.evaluate(el=>document.activeElement===el));
  if(fail){
   await l('#personal-spell-retry').press('Enter');
   await l('#personal-spell-results [data-personal-spell]').first().waitFor();
   assert.equal(await input.inputValue(),'луч');
  }
  console.log('pending',fail?'retry':'success','OK');
 }finally{await page.close()}
}

const fixture=createQuickAccessFixture({campaignPeople:true,wizardBook:wizard});
try{
 await new Promise((ok,fail)=>fixture.server.once('error',fail).listen(4337,'127.0.0.1',ok));
 const revision=async()=>(await (await fetch(origin+'/api/workspace')).json()).revision;
 const before=await revision();
 for(const large of [false,true]){
  const engine=process.env.SKAZ_QA_ENGINE?{executablePath:process.env.SKAZ_QA_ENGINE}:{channel:'msedge'};
  const browser=await chromium.launch({...engine,ignoreDefaultArgs:['--hide-scrollbars'],
   args:large?['--blink-settings=minimumFontSize=24']:[]});
  try{
   if(!resume){
    await checkBookEdges(browser);
    console.log(wizard?'wizard':'bard',large?'large':'normal','edges and selection OK');
    if(edgesOnly)continue;
    await delayedBook(browser,false,true);
    for(const fail of [false,true])await delayedBook(browser,fail);
   }
   for(const theme of ['polar','coal','atlas']){
    for(const [w,h] of sizes)await check(browser,theme,large,w,h);
   }
  }finally{await browser.close()}
 }
 assert.equal(await revision(),before);
}finally{await fixture.stop()}
