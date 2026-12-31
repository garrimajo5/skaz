import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createApp} from '../server/app.mjs';
import {createFieldFixture} from './field-fixture.mjs';
import {frame} from './summon-viewport-252.mjs';

const [pkg,mode,...extra]=process.argv.slice(2);
if(!pkg||extra.length||mode&&mode!=='--large-type')throw Error('Usage: node scripts/verify-biography-notice-252.mjs PLAYWRIGHT_PACKAGE [--large-type]');
const {chromium}=createRequire(resolve(pkg))('playwright');
const origin='http://127.0.0.1:4337';
const endpoint=origin+'/api/character-biography';

async function verify(page,id,unsent){
 await frame(page);
 const info=await page.evaluate(()=>{
  const n=document.querySelector('#toast.show'),a=document.activeElement;
  const r=n.getBoundingClientRect(),t=a.getBoundingClientRect(),label=n.firstElementChild;
  const mark=n.matches('.book-saved-check,.biography-draft-mark');
  const crest=document.querySelector('#session-menu-trigger').getBoundingClientRect();
  return {focus:a.id,outline:getComputedStyle(a).outlineWidth,text:n.querySelector('.biography-detail')?.textContent,
   visible:a.contains(document.elementFromPoint(t.x+t.width/2,t.y+t.height/2)),
   overlaps:r.left<t.right&&r.right>t.left&&r.top<t.bottom&&r.bottom>t.top,
   readable:label.scrollHeight<=label.clientHeight+1&&label.scrollWidth<=label.clientWidth+1,
   onCrest:r.left>=crest.left-1&&r.top>=crest.top-1&&r.right<=crest.right+1&&r.bottom<=crest.bottom+1,
   mark:mark?n.matches('.book-saved-check')?'saved':'draft':null,
   short:n.matches('.biography-compact')?n.querySelector('.biography-short').innerText:null};
 });
 const why=JSON.stringify({size:page.viewportSize(),info});
 assert.equal(info.focus,id,why);
 if(id.endsWith('-heading'))assert.equal(info.outline,'2px',why);
 assert.ok(info.visible&&!info.overlaps,why);
 assert.match(info.text,unsent?/Есть новые правки/:/Изменения сохранены/);
 if(info.mark){
  assert.ok(info.onCrest,why);
  assert.equal(info.mark,unsent?'draft':'saved',why);
 }else{
  assert.ok(info.readable,why);
  if(info.short!==null)assert.equal(info.short,unsent?'Черновик':'Сохранено',why);
 }
 return info;
}

async function scenario(browser,theme,unsent,width,height){
 const store=createFieldFixture({campaignPeople:true});
 const server=createApp(store);
 let page,release;
 try{
  await new Promise((ok,fail)=>server.once('error',fail).listen(4337,'127.0.0.1',ok));
  page=await browser.newPage({viewport:{width:320,height:568},hasTouch:true});
  page.setDefaultTimeout(5000);
  await page.addInitScript(t=>localStorage.setItem('skaz-theme',t),theme);
  await page.goto(origin+'/#hero');
  await page.locator('#sync-status[data-state=ready]').waitFor();
  await page.evaluate(()=>document.fonts.ready);
  const jump=k=>page.locator('#hero-jump-'+k).press('Enter');
  const story=page.locator('#hero-bio-input-backstory');
  const snapshot=()=>story.evaluate(n=>[n.value,n.selectionStart,n.selectionEnd,n.selectionDirection]);
  await jump('backstory');
  await page.locator('#sheet-edit').press('Enter');
  await story.fill('Путешествие к маяку\n'.repeat(24));
  await story.press('Control+Home');
  for(let i=0;i<12;i++)await story.press('ArrowDown');
  await story.press('Shift+End');
  const before=await snapshot();
  assert.ok(before[2]>before[1]);
  await jump('allies');

  const field=page.locator('#hero-bio-input-allies');
  await field.fill('Дозорные у маяка');
  await page.setViewportSize({width,height});await frame(page);
  const start=store.read().revision;
  const pending=new Promise(done=>release=done);
  await page.route(endpoint,async route=>{await pending;await route.continue()});
  const request=page.waitForRequest(endpoint);
  await page.locator('#sheet-save').press('Enter');
  await request;
  if(unsent)await field.fill('Другие дозорные');
  await jump('allies');
  release();
  await page.locator('#toast.show').waitFor();
  await verify(page,unsent?'hero-allies-heading':'sheet-edit',unsent);
  if(!unsent){
   await page.locator('#sheet-edit').press('Enter');
   assert.equal(await story.inputValue(),before[0].trim());
   await story.evaluate((el,args)=>el.setSelectionRange(...args),before.slice(1));
   before[0]=before[0].trim();
  }
  assert.equal(store.read().characterBiography.allies,'Дозорные у маяка');
  if(unsent)assert.equal(await field.inputValue(),'Другие дозорные');
  await jump('backstory');
  await page.keyboard.press('Tab');
  const result=await verify(page,'hero-bio-input-backstory',unsent);
  assert.deepEqual(await snapshot(),before);
  if(result.mark){
   const box=await page.locator('#toast').boundingBox();
   await page.touchscreen.tap(box.x+box.width/2,box.y+box.height/2);
   await page.locator('#session-menu[open]').waitFor();
   await frame(page);
   assert.equal(await page.locator('#toast:is(.book-saved-check,.biography-draft-mark)').count(),0);
   await page.keyboard.press('Escape');
   await page.locator('#session-menu[open]').waitFor({state:'hidden'});
   assert.equal(await page.evaluate(()=>document.activeElement.id),'session-menu-trigger');
   await jump('backstory');
   await page.keyboard.press('Tab');
   assert.deepEqual(await snapshot(),before);
  }
  await page.setViewportSize({width:1180,height:820});
  await frame(page);
  const wide=await verify(page,'hero-bio-input-backstory',unsent);
  assert.equal(wide.mark,null);assert.equal(wide.short,null);
  assert.equal(store.read().revision,start+1);
  console.log(theme,width,height,unsent?'draft':'saved',result.mark?'crest':result.short||'full');
 }finally{
  release?.();await page?.close();
  if(server.listening){server.closeAllConnections();await new Promise(ok=>server.close(ok))}
  store.close();
 }
}

const engine=process.env.SKAZ_QA_ENGINE?{executablePath:resolve(process.env.SKAZ_QA_ENGINE)}:{channel:'msedge'};
const browser=await chromium.launch({...engine,args:mode?['--blink-settings=minimumFontSize=24']:[]});
try{
 for(const theme of ['polar','coal','atlas'])for(const unsent of [false,true]){
  for(const [w,h] of [[320,212],[568,320],[744,1133]])await scenario(browser,theme,unsent,w,h);
 }
}finally{await browser.close()}
