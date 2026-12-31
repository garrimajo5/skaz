import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createFieldFixture} from './field-fixture.mjs';
import {createApp} from '../server/app.mjs';

const [pkg,mode,...extra]=process.argv.slice(2);
if(!pkg||extra.length||mode&&mode!=='--large-type')throw Error('Usage: node scripts/verify-hero-compare-252.mjs PLAYWRIGHT_PACKAGE_JSON [--large-type]');
const {chromium}=createRequire(resolve(pkg))('playwright');
const origin='http://127.0.0.1:4337/#hero';
const settle=p=>p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
async function check(browser,width,height,theme){
 const store=createFieldFixture(),server=createApp(store);
 let context;
 try{
  await new Promise((ok,fail)=>server.once('error',fail).listen(4337,'127.0.0.1',ok));
  context=await browser.newContext({viewport:{width,height},hasTouch:true});
  context.setDefaultTimeout(6000);
  const errors=[];
  context.on('weberror',e=>errors.push(e.error().message));
  await context.addInitScript(t=>location.protocol==='http:'&&localStorage.setItem('skaz-theme',t),theme);
  const p=await context.newPage(),other=await context.newPage();
  const ready='#sync-status[data-state=ready]';
  for(const tab of [p,other]){
   await tab.goto(origin);
   await tab.locator(ready).waitFor();
   await tab.locator('#sheet-edit').tap();
   await tab.evaluate(()=>document.fonts.ready);
  }
  const fields=p.locator('.hero-biography textarea');
  assert.equal(await fields.count(),8);
  const initial=store.read().revision;
  for(const el of await other.locator('.hero-biography textarea').all()){
   await el.fill('Северный мост '+await el.getAttribute('id'));
  }
  const draft=p.locator('#hero-bio-input-allies');
  await draft.fill('Свой текст');
  await draft.press('Shift+ArrowLeft');
  await other.locator('#sheet-save').tap();
  await other.locator('#sheet-edit').waitFor();
  await p.bringToFront();
  await p.locator('#hero-jump-allies').press('Enter');
  await settle(p);
  const sizes=()=>fields.evaluateAll(els=>els.map(el=>{
   const section=el.closest('section'),r=el.getBoundingClientRect();
   return {id:section.id,y:r.top,offset:r.top-section.getBoundingClientRect().top};
  }));
  const before=await sizes();
  const allies=before.findIndex(row=>row.id==='hero-block-allies');
  assert.ok(allies>=0);
  await p.locator('#session-menu-trigger').press('Enter');
  await p.locator('#sync-check').press('Enter');
  await p.locator('#sync-refresh').press('Enter');
  await p.locator(ready).waitFor();
  await p.locator('#hero-bio-compare-allies').waitFor();
  await settle(p);
  const after=await sizes();
  assert.equal(await draft.inputValue(),'Свой текст');
  assert.deepEqual(await draft.evaluate(e=>[e.selectionStart,e.selectionEnd]),[9,10]);
  assert.equal(await p.locator('[data-biography-action=compare]').count(),8);
  const shifted=after.filter((a,i)=>Math.abs(a.offset-before[i].offset)>1);
  assert.deepEqual(shifted,[],JSON.stringify({width,height,theme,shifted}));
  assert.ok(Math.abs(after[allies].y-before[allies].y)<=1,'Draft moved on refresh');
  const controls=async()=>p.locator('.hero-block-actions [data-biography-action]').evaluateAll(buttons=>buttons.flatMap(b=>{
   const rect=b.getBoundingClientRect();
   const h=b.closest('section').querySelector('h2'),title=h.getBoundingClientRect();
   return rect.width>=44&&rect.height>=44&&rect.left>=title.right&&rect.right<=document.documentElement.clientWidth
    &&h.scrollWidth<=h.clientWidth+1&&rect.top<title.bottom&&rect.bottom>title.top?[]:[b.id,rect.width,h.scrollWidth,h.clientWidth];
  }));
  assert.deepEqual(await controls(),[]);

  if(process.env.SKAZ_QA_CAPTURE)await p.screenshot({path:resolve(process.env.SKAZ_QA_CAPTURE,width+'-wrap.png')});
  await p.locator('#hero-bio-compare-allies').tap();
  const focused=async field=>field.evaluate(el=>{
   const r=el.getBoundingClientRect();
   const top=document.querySelector('.hero-toolbar').getBoundingClientRect().bottom;
   const nav=document.querySelector('.bottomnav').getBoundingClientRect();
   const bottom=nav.height?nav.top:innerHeight;
   const y=(Math.max(top,r.top)+Math.min(bottom,r.bottom))/2;
   return document.activeElement===el&&r.top>=top-1&&Math.min(r.bottom,bottom)-r.top>=Math.min(r.height,32)-1
    &&el.contains(document.elementFromPoint(r.x+r.width/2,y))?null:[el.id,r.top,r.bottom,top,bottom];
  });
  const heading=p.locator('#hero-compare-allies');
  const saved=store.read().characterBiography.allies;
  for(const size of [{width:height,height:width},{width,height}]){
   await p.setViewportSize(size);await settle(p);
   assert.deepEqual(await controls(),[]);
   assert.equal(await p.locator('#hero-block-allies blockquote').textContent(),saved);
   assert.equal(await draft.inputValue(),'Свой текст');
   assert.equal(await focused(heading),null);
  }
  await p.locator('#hero-bio-keep-allies').press('Enter');
  assert.ok(await draft.evaluate(e=>e.selectionStart===e.selectionEnd),'Do not select server text with the old draft range');
  assert.equal(await draft.inputValue(),saved);
  await settle(p);
  assert.equal(await focused(draft),null);
  await p.locator('#sheet-cancel').tap();
  await p.locator('#sheet-edit').waitFor();
  assert.equal(store.read().revision,initial+1);
  assert.deepEqual(errors,[]);
  console.log(width,height,theme,'8 headers, comparison, rotation and cancel OK');
 }finally{
  await context?.close();
  server.closeAllConnections();server.close();store.close();
 }
}
const browser=await chromium.launch({...(process.env.SKAZ_QA_ENGINE?{executablePath:process.env.SKAZ_QA_ENGINE}:{channel:'msedge'}),
 ignoreDefaultArgs:['--hide-scrollbars'],args:mode?['--blink-settings=minimumFontSize=24']:[]});
try{
 for(const dimensions of [[320,568,'polar'],[360,800,'coal'],[390,844,'atlas'],[420,820,'polar'],[568,320,'coal'],[820,1180,'atlas'],[1180,820,'coal']])await check(browser,...dimensions);
}finally{await browser.close()}
