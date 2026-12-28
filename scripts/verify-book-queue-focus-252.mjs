import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';
import {frame} from './summon-viewport-252.mjs';

const [pkg,...flags]=process.argv.slice(2);
if(!pkg||flags.some(flag=>!['--large-type','--stale','--retry','--open-error','--contrast'].includes(flag)))throw Error('Usage: node scripts/verify-book-queue-focus-252.mjs PLAYWRIGHT_PACKAGE [--large-type] [--stale] [--retry] [--open-error] [--contrast]');
const large=flags.includes('--large-type'),stale=flags.includes('--stale'),retry=flags.includes('--retry');
async function checkFailure(page,text){
 const warning=page.locator('#dialog:modal > #toast.show').filter({hasText:text});
 await warning.waitFor();
 await frame(page);
 const status=await warning.evaluate(el=>{
  const button=document.querySelector('#resource-review-accept');
  const a=button.getBoundingClientRect(),r=el.getBoundingClientRect();
  const download=document.querySelector('#resource-review-download').getBoundingClientRect();
  return {stacked:innerWidth>560||download.bottom<=a.top,
   readable:el.scrollHeight<=el.clientHeight+1||innerHeight<480||!el.innerText.includes('Не удалось связаться'),
   busy:button.hasAttribute('aria-busy'),visible:r.top>=0&&r.bottom<=innerHeight&&r.height>0,
   clear:r.bottom<=a.top||r.top>=a.bottom,scrollable:el.scrollHeight<=el.clientHeight||getComputedStyle(el).overflowY==='auto'};
 });
 assert.deepEqual(status,{stacked:true,readable:true,busy:false,visible:true,clear:true,scrollable:true});
}
const {chromium}=createRequire(resolve(pkg))('playwright');
const origin='http://127.0.0.1:4337';
const endpoint=origin+'/api/resources/change';
const workspace=async()=>await (await fetch(origin+'/api/workspace')).json();
async function conflict(browser,width,height,theme,editing){
 const fixture=createQuickAccessFixture({campaignPeople:true,lastSlot:true});
 const page=await browser.newPage({viewport:{width,height},hasTouch:true,forcedColors:flags.includes('--contrast')?'active':'none'});
 const other=await browser.newPage({viewport:{width:1180,height:820}});
 const gate=Promise.withResolvers();
 const l=s=>page.locator(s);
 page.setDefaultTimeout(6000);
 try{
  await new Promise((ok,fail)=>fixture.server.once('error',fail).listen(4337,'127.0.0.1',ok));
  await page.addInitScript(v=>localStorage.setItem('skaz-theme',v),theme);
  for(const p of [page,other]){
   await p.goto(origin+'/#play');
   await p.locator('#sync-status[data-state=ready]').waitFor();
  }
  const before=await workspace();
  const slot=k=>'#quick-resource-list button[data-resource=slot'+k+'][data-delta="-1"]';
  let posts=0;
  await page.route(endpoint,async route=>{
   posts++;
   await gate.promise;
   await route.continue();
  });
  await Promise.all([page.waitForRequest(endpoint),l(slot(1)).first().tap()]);
  // A second player view spends the last slot before the original request reaches the server.
  const [changed]=await Promise.all([other.waitForResponse(endpoint,{timeout:5000}),other.locator(slot(1)).last().click()]);
  assert.ok(changed.ok());
  await l('nav:visible [data-page=library]:visible').tap();
  await l('[data-catalog-kind=spell]').press('Enter');
  await l('#catalog-next-bottom').waitFor();
  await l('.catalog-footer button').press('Enter');
  const scope=l('#personal-spell-scopes [aria-pressed=true]');
  const search=l('#personal-spell-search input[name=q]');
  if(editing){
   await l('.book-filters summary').press('Enter');
   await search.fill('Лч холода');
   await search.evaluate(el=>el.setSelectionRange(1,1));
  }
  const check=async stage=>{
   await frame(page);
   const v=await (editing?search:scope).evaluate(el=>{
    const r=el.getBoundingClientRect(), toast=document.querySelector('#toast.show')?.getBoundingClientRect();
    const overlap=toast&&r.left<toast.right&&r.right>toast.left&&r.top<toast.bottom&&r.bottom>toast.top;
    const rect=n=>n&&[n.left,n.top,n.right,n.bottom].map(Math.round);
    return {focus:el===document.activeElement,key:el.dataset.bookScope,overlap,scope:rect(r),toast:rect(toast),
      visible:[r.left+3,r.right-3].every(x=>[r.top+3,r.bottom-3].every(y=>el.contains(document.elementFromPoint(x,y))))};
   });
   assert.ok(v.focus&&v.visible&&!v.overlap,JSON.stringify({width,height,theme,stage,editing,v}));
   if(editing)assert.deepEqual(await search.evaluate(el=>[el.value,el.selectionStart,el.selectionEnd]),['Лч холода',1,1]);
   else assert.equal(v.key,'known');
  };
  await check('pending');
  const response=page.waitForResponse(endpoint);
  gate.resolve();
  assert.equal((await response).status(),409);
  await l('#sync-status[data-status=resource-conflict]').waitFor();
  await check('conflict');
  const notice=l('#toast.show[data-resource-notice=problem]');
  assert.match(await notice.innerText(),/Сверить очередь/);
  assert.equal(await notice.locator('#undo').count(),0);
  assert.ok(await notice.locator('span').evaluate(el=>{
   const rect=el.getBoundingClientRect(),crest=document.querySelector('#session-menu-trigger').getBoundingClientRect();
   return rect.left>=0&&rect.right<=innerWidth&&rect.top>=0&&rect.bottom<=innerHeight&&
    el.scrollHeight<=el.clientHeight+1&&el.scrollWidth<=el.clientWidth+1&&
    (rect.left>=crest.right||rect.right<=crest.left||rect.top>=crest.bottom||rect.bottom<=crest.top);
  }),JSON.stringify({width,height,theme,editing}));
  if(!editing&&width<=460){
   assert.ok(await notice.evaluate(el=>{
    const bar=document.querySelector('.book-toolbar').getBoundingClientRect();
    return el.getBoundingClientRect().bottom<=bar.top;
   }),'Place the instruction above the book toolbar');
  }
  await page.setViewportSize({width:Math.max(height,320),height:width});await frame(page);
  await check('rotate');
  if(editing){
   await page.keyboard.insertText('у');
   assert.equal(await search.inputValue(),'Луч холода');
  }
  const crest=l('#session-menu-trigger');
  await crest.tap();
  if(flags.includes('--open-error')){
   const firstRead=origin+'/api/workspace';
   await page.route(firstRead,route=>route.abort('connectionreset'),{times:2});
   await l('#resource-review').tap();
   const retryRead=l('#dialog:modal #resource-review-retry');
   await retryRead.waitFor();
   await frame(page);
   assert.ok(await retryRead.evaluate(el=>{
    const r=el.getBoundingClientRect();
    return r.width>=44&&r.height>=44&&[r.top+3,r.bottom-3].every(y=>el.contains(document.elementFromPoint(r.left+r.width/2,y)));
   }),JSON.stringify({width,height,editing}));
   const error=l('#resource-review-error');
   assert.match(await error.innerText(),/Не удалось связаться/);
   assert.equal(await l('#dialog #resource-review-accept').count(),0);
   const lost=page.waitForEvent('requestfailed',{predicate:r=>r.url()===firstRead});
   await retryRead.tap();await lost;
   await l('#resource-review-retry:not([aria-busy])').waitFor();
   assert.equal(posts,1);
   assert.equal((await workspace()).revision,before.revision+1);
   await retryRead.tap();
  }else await l('#resource-review').tap();
  await l('#resource-review-accept').waitFor();
  if(retry){
   // Lose the fresh read, not the original write. Retry from the same open dialog.
   await page.route(origin+'/api/workspace',route=>route.abort('connectionreset'),{times:1});
   await l('#resource-review-accept').tap();
   await checkFailure(page,'Не удалось связаться');
   assert.equal(await l('#sync-status').getAttribute('data-status'),'resource-conflict');
   assert.equal((await workspace()).revision,before.revision+1);
   assert.equal(posts,1);
  }
  if(stale){
   // The server changes again while the first review is still open.
   await other.locator('#sync-status[data-state=ready]').waitFor();
   const [later]=await Promise.all([other.waitForResponse(endpoint,{timeout:5000}),other.locator(slot(2)).last().click()]);
   assert.ok(later.ok());
   await l('#resource-review-accept').tap();
   await checkFailure(page,'Игра изменилась');
   assert.ok(await l('#dialog[open] #resource-review-accept').isVisible());
   assert.equal(await l('#sync-status').getAttribute('data-status'),'resource-conflict');
   assert.equal((await workspace()).revision,before.revision+2);
   assert.equal(posts,1);
  }
  if(stale||!retry){
   await page.keyboard.press('Escape');
   await l('#dialog').waitFor({state:'hidden'});
   await frame(page);
   assert.ok(await crest.evaluate(el=>document.activeElement===el),'menu return');
   if(!await l('#session-menu[open]').isVisible())await crest.tap();
   await l('#resource-review').tap();
  }
  await l('#resource-review-accept').tap();
  await l('#sync-status[data-state=ready]').waitFor();
  await frame(page);
  assert.equal(new URL(page.url()).hash,'#spells');
  assert.equal(await search.inputValue(),editing?'Луч холода':'');
  assert.ok(await crest.evaluate(el=>document.activeElement===el),'accepted focus');
  assert.equal(posts,1);
  const after=await workspace();
  assert.equal(after.revision,before.revision+(stale?2:1));
  assert.deepEqual(after.state.slots,{...before.state.slots,1:0,2:stale?2:before.state.slots[2]});
  const bookSlot=l('#magic-slot-balances [data-resource-key=slot2] button[data-resource=slot2][data-delta="-1"]');
  assert.equal(await bookSlot.count(),after.state.slots[2],'book reflects accepted spell slots');
  console.log(width,height,theme,editing?'search':'scope','OK');
 }finally{gate.resolve();await page.close();await other.close();await fixture.stop()}
}
const browser=await chromium.launch({channel:'msedge',args:large?['--blink-settings=minimumFontSize=24']:[],ignoreDefaultArgs:['--hide-scrollbars']});
try{
 const sizes=flags.includes('--contrast')
  ?[[390,320,'atlas'],[412,320,'polar'],[480,390,'coal'],[481,390,'atlas'],[640,559,'polar'],[640,560,'coal'],[640,561,'atlas'],[568,320,'polar'],[1180,820,'coal']]
  :[[320,568,'polar'],[568,320,'atlas'],[700,212,'polar'],[390,844,'atlas'],[459,760,'coal'],[460,760,'atlas'],[744,1133,'coal'],[820,1180,'coal'],[1180,820,'polar'],[1512,982,'polar']];
 for(const [w,h,t] of sizes)for(const editing of [false,true])await conflict(browser,w,h,t,editing);
}finally{await browser.close()}
