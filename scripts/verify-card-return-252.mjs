import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {join} from 'node:path';
import {mkdirSync} from 'node:fs';
import {createFieldFixture} from './field-fixture.mjs';
import {createApp} from '../server/app.mjs';

const [pkg,out,mode]=process.argv.slice(2);
const tab=mode==='--tab',rank=mode==='--rank'||mode==='--rank-large';
const factsOnly=mode==='--facts'||mode==='--facts-large';
const rotate=mode==='--rotate'||mode==='--rotate-large';
const large=mode==='--rotate-large'||mode==='--facts-large'||mode==='--large'||tab||mode==='--rank-large',touch=mode==='--touch';
if(!pkg||!out)throw Error('Usage: node scripts/verify-card-return-252.mjs PLAYWRIGHT_PACKAGE REPORT_DIR [--large|--touch|--tab|--rank|--rank-large|--facts|--facts-large|--rotate|--rotate-large]');
const {chromium}=createRequire(pkg)('playwright');
const origin='http://127.0.0.1:4337';
const frame=page=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
mkdirSync(out,{recursive:true});
async function checkFacts(page,kind){
 const facts=page.locator('#catalog-results .catalog-tile-facts').first();
 await facts.waitFor();
 for(const [width,height] of [[320,568],[360,800],[390,844],[568,320],[650,380],[651,380],[700,212],[820,1180],[844,390],[999,600],[1000,600],[1180,820],[1512,982]]){
  await page.setViewportSize({width,height});
  await frame(page);
  await facts.evaluate(el=>window.scrollBy(0,el.getBoundingClientRect().top-64));
  await frame(page);
  const state=await page.evaluate(()=>{
   const blocks=[...document.querySelectorAll('#catalog-results .catalog-tile-facts')];
   // Stress one field with an unbroken custom value without saving anything.
   const value=blocks[0].querySelector('.catalog-tile-fact>span');
   const original=value.textContent;
   let longFits;
   try{
    value.textContent='ДлинноеЗначение'.repeat(12);
    longFits=value.scrollWidth<=value.clientWidth+1&&blocks[0].scrollWidth<=blocks[0].clientWidth+1;
   }finally{value.textContent=original}
   let pairedCards=0,broken=0,overflow=0,material=0;
   for(const block of blocks){
    const bounds=block.getBoundingClientRect();
    let paired=false;
    for(const fact of block.children){
     const r=fact.getBoundingClientRect();
     if(r.left>bounds.left+1)paired=true;
     if(r.right>bounds.right+1||fact.scrollWidth>fact.clientWidth+1)overflow++;
     if(fact.matches('.catalog-tile-fact-material')&&r.width<bounds.width-1)material++;
     const label=fact.querySelector('small').firstChild;
     for(const match of label.data.matchAll(/[а-яё]+/giu)){
      const range=document.createRange();
      range.setStart(label,match.index);
      range.setEnd(label,match.index+match[0].length);
      if(range.getClientRects().length>1)broken++;
     }
    }
    if(paired)pairedCards++;
   }
   const menu=document.querySelector('#session-menu-trigger').getBoundingClientRect();
   const content=document.querySelectorAll('#catalog-results .catalog-tile-open>*,#catalog-results [data-catalog-book]');
   const covered=[...content].filter(node=>{
    const box=node.getBoundingClientRect();
    return box.width&&box.left<menu.right+3;
   }).length;
   return {count:blocks.length,pairedCards,broken,overflow,material,longFits,covered};
  });
  const result={kind,width,height,...state};
  console.log(JSON.stringify(result));
  if(width===320||width===820)await page.screenshot({path:join(out,width+'-'+kind+'.png')});
  assert.ok(state.count>=(kind==='artifact'?1:20)&&state.longFits&&!state.covered&&!state.broken&&!state.overflow&&!state.material,JSON.stringify(result));
  if(!large&&kind==='spell')assert.ok(state.pairedCards===state.count,'keep two columns at regular text size');
 }
}
async function checkRanks(page){
 const level=page.locator('#catalog-results .catalog-tile-level').first();
 await level.waitFor();
 for(const [width,height] of [[700,212],[320,568],[390,844],[568,320],[600,350],[601,350],[701,280],[820,1180],[844,390],[999,600],[1000,599],[1000,600],[1180,820],[1512,982]]){
  await page.setViewportSize({width,height});
  await frame(page);
  const expected=await level.evaluate(el=>{
   const header=document.querySelector('#main .play-heading');
   const y=getComputedStyle(header).position==='sticky'?header.getBoundingClientRect().height+12:12;
   window.scrollBy(0,el.getBoundingClientRect().top-y);
   return y;
  });
  await frame(page);
  const state=await level.evaluate(el=>{
   const fixed=getComputedStyle(document.querySelector('#sync-status')).position==='fixed';
   const crest=document.querySelector('#session-menu-trigger').getBoundingClientRect();
   const rect=el.getBoundingClientRect();
   const badges=[...document.querySelectorAll('#catalog-results .catalog-tile-top')];
   return {fixed,left:rect.left,top:rect.top,right:crest.right,count:badges.length,
    overflow:badges.some(row=>row.scrollWidth>row.clientWidth+1),
    covered:fixed&&badges.some(row=>row.firstElementChild.getBoundingClientRect().left<crest.right+1),
    hit:el.contains(document.elementFromPoint(rect.left+2,rect.top+rect.height/2))};
  });
  console.log(JSON.stringify({width,height,...state}));
  if(width===700||width===320)await page.screenshot({path:join(out,width+'-rank.png')});
  assert.ok(state.count===20&&state.hit&&!state.overflow&&!state.covered&&Math.abs(state.top-expected)<2,JSON.stringify(state));
 }
}
async function checkLateBook(page){
 let release,calls=0;
 const gate=new Promise(resolve=>{release=resolve});
 try{
  // Exercise the standalone read when the optional projected book is absent.
  await page.route(origin+'/api/workspace',async route=>{
   const response=await route.fetch();
   const payload=await response.json();
   delete payload.spellbook;
   await route.fulfill({response,json:payload});
  });
  await page.route(origin+'/api/spellbook',async route=>{
   calls++;
   if(calls===1)return route.fulfill({status:503,json:{error:'QA'}});
   await gate;
   return route.continue();
  });
  await page.goto(origin+'/#library');
  await page.locator('#catalog-retry').waitFor();
  await page.locator('[data-catalog-kind="spell"]').press('Enter');
  const tile=page.locator('#catalog-results [data-catalog-entry]').nth(9);
  await tile.focus();
  await tile.evaluate(el=>el.scrollIntoView({block:'center'}));
  await frame(page);
  await page.mouse.wheel(0,-30000);
  await page.waitForFunction(()=>scrollY===0);
  await frame(page);
  const stayed=()=>tile.evaluate(el=>document.activeElement===el&&scrollY===0&&el.getBoundingClientRect().top>innerHeight);
  assert.ok(await stayed());
  release();
  await page.locator('#catalog-results [data-catalog-book]').first().waitFor();
  await frame(page);
  assert.ok(await stayed(),'late book must not scroll back to the focused tile');
  assert.equal(calls,2);
 }finally{release()}
}
async function check(browser,width,height,theme,view,kind,index){
 const store=createFieldFixture(),server=createApp(store),before=store.read();
 let page;
 try{
  await new Promise((ok,fail)=>{server.once('error',fail);server.listen(4337,'127.0.0.1',ok)});
  page=await browser.newPage({viewport:{width,height},hasTouch:true});
  page.setDefaultTimeout(5000);
  await page.addInitScript(t=>localStorage.setItem('skaz-theme',t),theme);
  if(view==='late'){
   await checkLateBook(page);
   assert.equal(store.read().revision,before.revision);
   assert.deepEqual(store.read().context,before.context);
   return;
  }
  await page.goto(origin+'/#library');
  if(view==='list')await page.locator('[data-catalog-layout="list"]').press('Enter');
  await page.locator('[data-catalog-kind="'+kind+'"]').press('Enter');
  if(tab){
   await page.locator('#catalog-filter-toggle').press('Enter');
   await page.locator('#catalog-filter-panel input[name=scope]').check();
   await page.locator('#catalog-search input[name=q]').fill('урон');
   await page.locator('#catalog-filter-apply').press('Enter');
   await page.locator('#catalog-results mark').first().waitFor();
  }
  // Stay below the first viewport even with compact list rows at normal font size.
  const selected=rotate&&!large?17:index;
  const tile=page.locator('#catalog-results [data-catalog-entry]').nth(selected);
  await tile.waitFor();
  await page.waitForFunction(()=>document.querySelector('#catalog-results').getAttribute('aria-busy')==='false');
  if(rank||factsOnly){
   if(rank)await checkRanks(page);
   else await checkFacts(page,kind);
   assert.equal(store.read().revision,before.revision);
   assert.deepEqual(store.read().context,before.context);
   return;
  }
  if(!touch)await tile.focus();
  await tile.evaluate(el=>(el.querySelector('strong')||el).scrollIntoView({block:'center'}));
  await frame(page);
  const label=await tile.getAttribute('aria-label');
  const read=(target=tile)=>target.evaluate(el=>{
   const box=el.getBoundingClientRect(),dock=document.querySelector('.bottomnav')?.getBoundingClientRect();
   const bottom=dock?.height?Math.min(innerHeight,dock.top):innerHeight;
   const name=el.querySelector('strong')||el,r=name.getBoundingClientRect();
   return {active:document.activeElement===el,scroll:scrollY,y:Math.round(box.y),end:Math.round(box.bottom),bottom,
    title:Math.round(r.y),visible:r.top>=0&&r.bottom<=bottom&&el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))};
  });
  if(tab){
   const step=async(key,target)=>{
    await page.keyboard.press(key);
    await frame(page);
    const state=await read(target);
    console.log(JSON.stringify({width,height,view,key,...state}));
    assert.ok(state.active&&state.visible,JSON.stringify({width,height,view,key,state}));
   };
   for(const [where,key] of [[1,'Tab'],[2,'Tab'],[1,'Shift+Tab'],[0,'Shift+Tab']]){
    if(view==='cards'){
     const book=page.locator('#catalog-results [data-catalog-book]').nth(key==='Tab'?where-1:where);
     await step(key,book);
    }
    await step(key,page.locator('#catalog-results [data-catalog-entry]').nth(where));
    if(where===1&&key==='Tab')await page.screenshot({path:join(out,width+'-'+view+'-'+key+'.png')});
   }
   assert.equal(store.read().revision,before.revision);
   assert.deepEqual(store.read().context,before.context);
   return;
  }
  if(rotate){
   for(const target of [tile,...(view==='cards'&&kind==='spell'?[page.locator('#catalog-results [data-catalog-book]').nth(selected)]:[])]){
    await target.focus();
    await target.evaluate(el=>(el.querySelector('strong')||el).scrollIntoView({block:'center'}));
    await frame(page);
    const start=await read(target);
    assert.ok(start.active&&start.visible,JSON.stringify(start));
    await page.setViewportSize({width:height,height:width});
    await frame(page);
    const turned=await read(target);
    const book=target!==tile;
    if(book){
     const context=await tile.evaluate(el=>{
      const name=el.querySelector('strong').getBoundingClientRect();
      const action=el.closest('.catalog-tile').querySelector('[data-catalog-book]').getBoundingClientRect();
      const heading=document.querySelector('#main .play-heading');
      const top=getComputedStyle(heading).position==='sticky'?heading.getBoundingClientRect().bottom:0;
      const nav=document.querySelector('.bottomnav').getBoundingClientRect();
      return {fits:action.bottom-name.top+12<=(nav.height?nav.top:innerHeight)-top,visible:name.top>=top};
     });
     if(context.fits)assert.ok(context.visible,'show which spell the focused book action belongs to');
    }
    console.log(JSON.stringify({width,height,view,kind,book,start,turned}));
    if(width===820&&view==='cards'&&kind==='spell')await page.screenshot({path:join(out,book?'book.png':'title.png')});
    assert.ok(turned.active&&turned.visible,JSON.stringify(turned));
    // Wait for the wheel gesture to finish before changing orientation or focusing the next control.
    await page.evaluate(()=>{
     window.finishedCatalogScroll=false;
     document.addEventListener('scrollend',()=>{window.finishedCatalogScroll=true},{once:true});
    });
    if(book)await page.mouse.wheel(0,-30000);
    else await page.keyboard.press('Control+Home');
    await page.waitForFunction(()=>window.finishedCatalogScroll&&scrollY===0);
    await frame(page);
    assert.ok(!(await read(target)).visible,'manual scroll should take the focused result off screen');
    await page.setViewportSize({width,height});
    await frame(page);
    const away=await read(target);
    assert.ok(away.active&&away.scroll===0&&!away.visible,JSON.stringify(away));
   }
   assert.equal(store.read().revision,before.revision);
   assert.deepEqual(store.read().context,before.context);
   return;
  }
  const a=await read();
  assert.ok((touch||a.active)&&a.visible,JSON.stringify({width,view,kind,a}));
  if(touch)await tile.locator('strong').first().tap();
  else await page.keyboard.press('Enter');
  const title=page.locator('dialog[open] #catalog-detail-title');
  await title.waitFor();
  const text=await title.innerText();
  let scrolled=0;
  if(touch){
   scrolled=await page.locator('#dialog-content').evaluate(el=>{
    const start=el.scrollTop;
    el.scrollTop=el.scrollHeight;
    return el.scrollTop-start;
   });
   if(scrolled>0)scrolledReaders++;
  }
  await page.setViewportSize({width:height,height:width});
  await frame(page);
  assert.equal(await title.innerText(),text);
  if(!touch&&kind==='spell')await page.keyboard.press('Escape');
  else await page.locator('dialog[open] .dialog-close').tap();
  await title.waitFor({state:'hidden'});
  await frame(page);
  const b=await read();
  console.log(JSON.stringify({width,height,theme,view,kind,index,label,text,scrolled,a,b}));
  await page.screenshot({path:join(out,width+'-'+kind+'-'+view+'.png')});
  assert.equal(label,'Открыть: '+text);
  assert.equal(await tile.getAttribute('aria-label'),label);
  assert.ok(b.active&&b.visible,JSON.stringify({width,view,kind,b}));
  await page.keyboard.press('Enter');
  await title.waitFor();
  assert.equal(await title.innerText(),text);
  await page.keyboard.press('Escape');
  await title.waitFor({state:'hidden'});
  await frame(page);
  const same=await read();
  assert.ok(same.active&&same.visible);
  assert.ok(Math.abs(b.scroll-same.scroll)<=1,'a visible title must not move');
  assert.equal(store.read().revision,before.revision);
  assert.deepEqual(store.read().context,before.context);
 }finally{
  await page?.close();
  if(server.listening){server.closeAllConnections();await new Promise(ok=>server.close(ok))}
  store.close();
 }
}
let scrolledReaders=0;
const browser=await chromium.launch({channel:'msedge',ignoreDefaultArgs:large?['--hide-scrollbars']:undefined,
 args:large?['--blink-settings=minimumFontSize=24']:[]});
try{
 const profiles=[[820,1180,'atlas'],[1180,820,'coal'],[390,844,'polar'],[844,390,'polar']];
 if(tab)profiles.push([700,212,'atlas'],[320,568,'coal'],[1512,982,'polar']);
 if(factsOnly){
  for(const [kind,theme] of [['spell','atlas'],['monster','coal'],['item','polar'],['artifact','atlas']])await check(browser,320,568,theme,'cards',kind,0);
 }else if(rank)await check(browser,700,212,'atlas','cards','spell',0);
 else for(const profile of profiles){
  for(const view of ['cards','list'])await check(browser,...profile,view,'spell',tab?0:9);
  if(tab&&(profile[0]===390||profile[0]===820))await check(browser,...profile,'late');
  if(!tab)for(const kind of ['item','monster'])await check(browser,...profile,'cards',kind,7);
 }
 if(touch)assert.ok(scrolledReaders>0,'expected a scrollable description');
}finally{await browser.close()}
