import {createQuickAccessFixture} from './quick-access-fixture.mjs';
import {holdEnter} from './hold-enter-252.mjs';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createFieldFixture,createManualFieldFixture} from './field-fixture.mjs';
import {createApp} from '../server/app.mjs';

const [pkg,mode,...extra]=process.argv.slice(2);
if(!pkg||extra.length||mode&&mode!=='--large-type')throw Error('Usage: node scripts/verify-catalog-mark-focus-252.mjs PLAYWRIGHT_PACKAGE [--large-type]');
const {chromium}=createRequire(resolve(pkg))('playwright');
const origin='http://127.0.0.1:4337';
const browser=await chromium.launch({channel:'msedge',args:mode?['--blink-settings=minimumFontSize=24']:[]});
const frame=page=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
const hit=el=>{
 const r=el.getBoundingClientRect();
 return el===document.activeElement&&el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
};
const ready=page=>page.locator('#sync-status[data-state=ready]').waitFor();
async function checkFacts(page,expectedCount=8){
 const facts=page.locator('.catalog-facts dl');
 const layout=await facts.evaluate(dl=>{
  const broken=[];
  const range=document.createRange();
  for(const label of dl.querySelectorAll('dt,dd')){
   const text=label.firstChild;
   for(const match of text.data.matchAll(/[а-яё]+/giu)){
    range.setStart(text,match.index);
    range.setEnd(text,match.index+match[0].length);
    if(range.getClientRects().length>1)broken.push(match[0]);
   }
  }
  const cells=[...dl.children];
  const rows=new Map();
  for(const cell of cells){
   const top=Math.round(cell.getBoundingClientRect().top);
   rows.set(top,(rows.get(top)||0)+1);
  }
  return {broken,labels:cells.length,columns:Math.max(...rows.values()),
   overflow:[dl,...cells].some(el=>el.scrollWidth>el.clientWidth+1)};
 });
 assert.equal(layout.labels,expectedCount);
 assert.ok(!layout.overflow&&!layout.broken.length,JSON.stringify({size:page.viewportSize(),layout}));
 return layout;
}
async function checkOtherCards(page){
 const locator=selector=>page.locator(selector);
 for(const kind of ['play','item','monster']){
  const name=kind==='monster'?'Взрослый красный дракон':'Палочка секретов';
  if(kind!=='play'){
   await page.goto(origin+'/#library');await ready(page);
   await locator('[data-catalog-kind='+kind+']').tap();
   const query=locator('#catalog-search input[name=q]');
   await query.fill(name);await query.press('Enter');
  }
  const opener=locator(kind==='play'?'[data-play-read="item"]':'[data-catalog-entry]').filter({hasText:name}).first();
  await opener.tap();
  await locator('#catalog-detail-title').filter({hasText:name}).waitFor();
  await frame(page);
  await checkFacts(page,kind==='monster'?15:5);
  if(kind==='monster'){
   assert.equal(await locator('.catalog-facts .catalog-fact-primary').count(),3);
  }else{
   const recovery=locator('.catalog-fact-recovery');
   assert.match(await recovery.innerText(),/1d3.*рассвете/);
   assert.ok(await recovery.evaluate(el=>el.offsetWidth>=el.parentElement.clientWidth-1),'Full recovery row');
  }
  await page.keyboard.press('Escape');
  await locator('dialog[open]').waitFor({state:'hidden'});await frame(page);
  // A result taller than the viewport returns to its title, not its midpoint.
  const accessible=await opener.evaluate(el=>{
   const dock=document.querySelector('.bottomnav')?.getBoundingClientRect();
   const limit=dock?.height?dock.top:innerHeight;
   const box=el.getBoundingClientRect();
   const anchor=box.height>limit-12?el.querySelector('strong'):el;
   const r=anchor.getBoundingClientRect();
   const x=r.left+r.width/2,y=r.top+r.height/2;
   return document.activeElement===el&&y>=0&&y<limit&&el.contains(document.elementFromPoint(x,y));
  });
  assert.ok(accessible,'Return to '+name+' from '+kind+' '+page.viewportSize().width);
 }
}
async function checkPlay(){
 const fixture=createQuickAccessFixture({extraSpells:['light'],chargedItem:true});
 try{
  await new Promise((ok,fail)=>fixture.server.once('error',fail).listen(4337,'127.0.0.1',ok));
  const snapshot=async()=>await (await fetch(origin+'/api/workspace')).json();
  const before=await snapshot();
  for(const [width,height,theme] of [[320,568,'polar'],[390,844,'coal'],[568,320,'atlas'],[700,212,'polar'],[820,1180,'coal'],[1180,820,'atlas']]){
   const page=await browser.newPage({viewport:{width,height},hasTouch:true});
   try{
    page.setDefaultTimeout(5000);
    await page.addInitScript(t=>localStorage.setItem('skaz-theme',t),theme);
    await page.goto(origin+'/#play');await ready(page);
    const source=page.locator('[data-play-read="spell"][data-id$=":light"]');
    await source.tap();
    const back=page.locator('#catalog-reference-back');
    await back.waitFor();
    await page.evaluate(()=>document.fonts.ready);
    const {columns}=await checkFacts(page);
    if(!mode)assert.ok(columns>=2,'Preserve compact layout');
    await checkSections(page);
    await back.press('Enter');await frame(page);
    assert.ok(await source.evaluate(hit),'Return to spell at '+width);
    await checkOtherCards(page);
    console.log(mode||'normal',width,height,theme,columns,'play, item and monster OK');
   }finally{await page.close();}
  }
  assert.equal((await snapshot()).revision,before.revision);
 }finally{if(fixture.server.listening)await fixture.stop();}
}
async function checkSections(page){
 const nav=page.locator('.catalog-reader-nav');
 const buttons=nav.locator('button');
 assert.equal(await buttons.count(),5);
 const check=async button=>{
  await frame(page);
  const state=await button.evaluate(el=>{
   const range=document.createRange();range.selectNodeContents(el);
   const area=el.closest('.catalog-reader-nav').getBoundingClientRect();
   const r=el.getBoundingClientRect();
   return {name:el.textContent,lines:range.getClientRects().length,focused:document.activeElement===el,
    height:area.height,hit:[r.left+2,r.right-2].every(x=>el.contains(document.elementFromPoint(x,r.top+r.height/2))),
    size:r.height>=44&&r.width>=44,overflow:el.closest('#dialog-content').scrollWidth-el.closest('#dialog-content').clientWidth};
  });
  assert.ok(state.lines===1&&state.focused&&state.hit&&state.size&&state.overflow<=1&&state.height<=160,JSON.stringify({size:page.viewportSize(),state}));
 };
 const first=buttons.first();
 await first.focus();await check(first);
 for(let i=1;i<5;i++){await page.keyboard.press('Tab');await check(buttons.nth(i));}
 const {width,height}=page.viewportSize();
 await page.setViewportSize({width:height,height:width});await check(buttons.last());
 await page.setViewportSize({width,height});await check(buttons.last());
 for(let i=3;i>=0;i--){await page.keyboard.press('Shift+Tab');await check(buttons.nth(i));}
 for(const i of [1,2,3,4,0]){
  const button=buttons.nth(i);
  const target=page.locator('#'+await button.getAttribute('data-catalog-section'));
  if(i%2)await button.tap();else await button.press('Enter');
  await frame(page);
  const bounds=await target.evaluate(el=>{
   const box=el.getBoundingClientRect();
   const content=el.closest('#dialog-content');
   const region=content.getBoundingClientRect();
   const nav=content.querySelector('.catalog-reader-nav');
   const toolbar=nav.closest('.catalog-reference-navigation');
   const sticky=[toolbar,nav].find(bar=>bar&&getComputedStyle(bar).position==='sticky');
   const top=sticky?sticky.getBoundingClientRect().bottom:region.top;
   return {id:el.id,focus:document.activeElement===el,above:box.top-top,below:region.bottom-box.bottom};
  });
  assert.ok(bounds.focus&&bounds.above>=-1&&bounds.below>=-1,JSON.stringify({width,height,bounds}));
 }
}
async function checkLinked(page,store,query){
 const before=store.read().revision;
 await query.fill('Пляшущие огоньки');await query.press('Enter');
 await page.locator('[data-catalog-entry]').filter({hasText:'Пляшущие огоньки'}).first().tap();
 await page.locator('[data-catalog-related$=":light"]').first().tap();
 await page.locator('#catalog-detail-title').filter({hasText:'Свет'}).waitFor();
 const editor=page.locator('#catalog-add-spell:enabled');
 await editor.waitFor();
 await checkFacts(page);
 await checkSections(page);
 await editor.press('Enter');
 await holdEnter(page,page.locator('#spellbook-reader-back'),async()=>{
  await frame(page);
  assert.ok(await editor.isVisible(),'Return reopened editor');
  assert.ok(await editor.evaluate(hit),'Visible focus on linked spell');
  assert.equal(store.read().revision,before);
 });
 await editor.press('Enter');
 await page.locator('#spellbook-reader-back').waitFor();
 await page.keyboard.press('Escape');
 await editor.waitFor();
 assert.equal(store.read().revision,before);
 console.log(mode||'normal',page.viewportSize(),'linked return OK');
}
async function check(path,theme,width=820,height=1180){
 const store=path==='prepared'?createManualFieldFixture():createFieldFixture();
 const server=createApp(store);
 let page;
 try{
  await new Promise((ok,fail)=>{server.once('error',fail);server.listen(4337,'127.0.0.1',ok)});
  page=await browser.newPage({viewport:{width,height},hasTouch:true});
  page.setDefaultTimeout(5000);
  const l=sel=>page.locator(sel);
  await page.addInitScript(t=>localStorage.setItem('skaz-theme',t),theme);
  await page.goto(origin+'/#library');await ready(page);
  const query=l('#catalog-search input[name=q]');
  await l('[data-catalog-kind=spell]').tap();
  if(path==='linked')return await checkLinked(page,store,query);
  await query.fill('Луч холода');await query.press('Enter');
  await l('#catalog-results').getByText('Луч холода',{exact:true}).first().waitFor();
  const rotate=async(w,h)=>{await page.setViewportSize({width:w,height:h});await frame(page)};
  const b=l('[data-catalog-book]').first();
  const id=await b.getAttribute('data-catalog-book-id');
  const visible=async label=>{
   await frame(page);
   assert.equal(await b.getAttribute('data-catalog-book-id'),id);
   assert.ok(await b.evaluate(hit),label+' focus');
   const box=await b.boundingBox(),notice=await l('#toast').boundingBox();
   const dock=await l('.bottomnav').boundingBox();
   assert.ok(box.y>=0&&box.y+box.height<=dock.y+1,label+' dock');
   if(notice&&await l('#toast.show').count()){
    assert.ok(notice.y+notice.height<=box.y+1||notice.y>=box.y+box.height-1||
     notice.x+notice.width<=box.x+1||notice.x>=box.x+box.width-1,label+' notice');
   }
  };
  await l('[data-catalog-entry]').first().tap();
  await rotate(700,212);
  const before=store.read().revision;
  const mark=async control=>{
   if(mode)return control.tap();
   await holdEnter(page,control,async()=>{
    await ready(page);
    await page.getByRole('button',{name:'Изменить отметку: Луч холода'}).waitFor();
    await frame(page);
    assert.equal(await l('dialog[open]').count(),0,path+' repeated Enter reopened the editor');
    assert.equal(store.read().revision,before+1);
   });
  };
  if(path==='delayed'||path==='scroll'){
   let release;
   const gate=new Promise(resolve=>{release=resolve});
   await page.route(origin+'/api/spellbook',async route=>{
    if(route.request().method()!=='GET')await gate;
    await route.continue();
   });
   try{
    await l('#catalog-known').tap();
    if(path==='delayed')await query.focus();
    else{
     await frame(page);
     assert.ok(await b.evaluate(hit));
     await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));await frame(page);
     assert.ok(await b.evaluate(n=>n===document.activeElement&&n.getBoundingClientRect().top>innerHeight));
    }
   }finally{release()}
  }else if(path==='form'){
   await l('#catalog-add-spell').tap();
   await mark(l('#spellbook-save'));
  }else await mark(l(path==='prepared'?'#catalog-prepared':'#catalog-known'));
  await ready(page);
  await page.getByRole('button',{name:'Изменить отметку: Луч холода'}).waitFor();
  assert.equal(store.read().revision,before+1);
  if(path==='delayed'){
   assert.ok(await query.evaluate(n=>n===document.activeElement));
   assert.equal(await query.inputValue(),'Луч холода');
  }else if(path==='scroll'){
   await frame(page);
   assert.ok(await b.evaluate(n=>n===document.activeElement));
   assert.equal(await page.evaluate(()=>scrollY),0,'manual scroll while saving');
  }else await visible('add');
  for(const cancel of [true,false]){
   await rotate(820,1180);await b.tap();
   await l('#spellbook-status').waitFor();await rotate(700,212);
   assert.equal(await l('#spellbook-status').inputValue(),path==='prepared'?'prepared':'known');
   if(cancel)await page.keyboard.press('Escape');
   else await l('#spellbook-save').tap();
   await l('dialog[open]').waitFor({state:'hidden'});await ready(page);
   await visible(cancel?'cancel':'edit');
  }
  await rotate(820,1180);await query.scrollIntoViewIfNeeded();
  const rects=()=>page.locator('#catalog-search :is(input[name=q],button[type=submit],.catalog-disclosure-toggle):visible').evaluateAll(nodes=>nodes.map(el=>{const r=el.getBoundingClientRect();return [el.id,r.left+scrollX,r.top+scrollY,r.width]}));
  const initial=await rects();assert.equal(initial.length,4);
  for(const key of ['filter','about']){
   const toggle=l('#catalog-'+key+'-toggle');await toggle.tap();await frame(page);assert.deepEqual(await rects(),initial);await toggle.tap();
  }
  console.log(mode||'normal',path,theme,'OK');
 }finally{
  await page?.close();
  if(server.listening){server.closeAllConnections();await new Promise(ok=>server.close(ok))}
  store.close();
 }
}
try{
 await checkPlay();
 await check('scroll','polar');
 await check('direct','polar');
 await check('form','coal');
 await check('prepared','atlas');
 await check('delayed','atlas');
 await check('linked','polar',390,844);
 await check('linked','coal',320,568);
 await check('linked','coal');
 await check('linked','atlas',1180,820);
}finally{await browser.close()}
