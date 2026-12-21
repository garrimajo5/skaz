import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve,join} from 'node:path';
import {mkdirSync} from 'node:fs';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';

const [pkg,dir,mode='']=process.argv.slice(2);
if(!pkg||!dir||mode&&mode!=='--large-type')throw new Error('Usage: node scripts/verify-summon-list-252.mjs PLAYWRIGHT_PACKAGE REPORT_DIR [--large-type]');
const {chromium}=createRequire(resolve(pkg))('playwright');
const origin='http://127.0.0.1:4337';
const fixture=createQuickAccessFixture({});
const frame=page=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
const browser=await chromium.launch({channel:'msedge',ignoreDefaultArgs:['--hide-scrollbars'],args:mode?['--blink-settings=minimumFontSize=24']:[]});
try{
 await new Promise((ok,fail)=>{fixture.server.once('error',fail);fixture.server.listen(4337,'127.0.0.1',ok)});
 mkdirSync(dir,{recursive:true});
 const page=await browser.newPage({hasTouch:true,viewport:{width:820,height:1180}});
 page.setDefaultTimeout(5000);
 await page.goto(origin+'/#play');
 await page.locator('#sync-status[data-state=ready]').waitFor();

 const l=selector=>page.locator(selector);
 const manager=l('#play-summons'), form=l('#play-summon-form');
 const list=l('[data-play-select-summon]');
 const active=l('[data-play-select-summon][aria-pressed=true]');
 const id=()=>l('.play-screen').getAttribute('data-play-summon-id');
 const hp=l('#play-summon-hp');
 const tap=async control=>{await control.tap();await frame(page)};
 const add=async(n,name)=>{
  await tap(manager);
  if(n>1)await tap(l('#play-summon-new'));
  await form.locator('[name=name]').fill(name);
  await hp.fill(String(n));
  await form.locator('[name=maximum]').fill('12');
  await tap(form.locator('[type=submit]'));
  return id();
 };
 const ids=[null];
 for(let i=1;i<=12;i++)ids.push(await add(i,'Страж '+'дальнего северного перевала '.repeat(2)));
 const info=()=>page.evaluate(()=>{
  const a=document.querySelector('[data-play-select-summon][aria-pressed=true]');
  const f=document.activeElement;
  const c=document.querySelector('#dialog-content');
  const r=a.getBoundingClientRect(),clip=c.getBoundingClientRect();
  const top=Math.max(r.top,clip.top),end=Math.min(r.bottom,clip.bottom);
  const hit=end>top&&a.contains(document.elementFromPoint(r.left+r.width/2,(top+end)/2));
  return [f.id,Math.round(r.top),c.scrollTop,c.scrollWidth-c.clientWidth,hit];
 });
 await tap(manager);
 assert.equal(await list.count(),13);
 const visible=async()=>{
  const [focus,top,scroll,overflow,hit]=await info();
  console.log(page.viewportSize(),focus,top,scroll,overflow);
  assert.equal(focus,'play-summon-choice-12');
  assert.equal(overflow,0);
  assert.ok(hit,'active entry can be tapped without scrolling');
  assert.equal(await active.getAttribute('data-play-select-summon'),ids[12]);
 };
 for(const [width,height] of [[820,1180],[1180,820],[390,844],[320,240]]){
  await page.setViewportSize({width,height});await frame(page);
  await page.screenshot({path:join(dir,width+'.png')});
  await visible();
 }
 await hp.fill('0');
 await tap(list.nth(12));
 assert.equal(await hp.evaluate(e=>document.activeElement===e),true);
 await tap(list.nth(1));
 await page.screenshot({path:join(dir,'confirm.png')});
 assert.equal(await id(),ids[12]);
 await page.keyboard.press('Tab');
 assert.equal(await page.evaluate(()=>document.activeElement.id),'play-switch-back');
 await page.keyboard.press('Tab');
 await frame(page);
 assert.ok(await l('#play-switch-discard').evaluate(el=>{
  const r=el.getBoundingClientRect();
  return document.activeElement===el&&el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
 }));
 await page.screenshot({path:join(dir,'end.png')});
 await page.keyboard.press('Escape');
 assert.equal(await hp.inputValue(),'0');
 assert.equal(await hp.evaluate(e=>document.activeElement===e),true);
 await tap(list.first());
 await tap(l('#play-switch-back'));
 assert.equal(await hp.inputValue(),'0');
 assert.equal(await id(),ids[12]);
 await tap(list.nth(1));
 await tap(l('#play-switch-discard'));
 assert.equal(await id(),ids[1]);
 await tap(manager);await tap(list.nth(12));await tap(manager);
 assert.equal(await hp.inputValue(),'12');
 await page.setViewportSize({width:390,height:844});
 await hp.fill('0');
 await tap(list.nth(1));
 await page.screenshot({path:join(dir,'switch.png')});
 await tap(l('.dialog-close'));
 await tap(form.locator('[type=submit]'));
 await page.reload();await l('#sync-status[data-state=ready]').waitFor();
 assert.equal(await id(),ids[12]);
 await tap(manager);
 assert.equal(await list.count(),13);
 assert.equal(await hp.inputValue(),'0');
 await tap(list.first());
 await tap(manager);
 assert.equal(await form.count(),0);
 await tap(list.nth(1));
 assert.equal(await id(),ids[1]);
 console.log('12 summons: cancel, discard, zero HP, reload, full roster OK');
 // Keep HP in the same place when only the length of the name varies.
 const rename=async value=>{
  await tap(manager);
  await form.locator('[name=name]').fill(value);
  await tap(form.locator('[type=submit]'));
 };
 const longName='Щ'.repeat(80);
 await rename('Луч');
 await tap(l('#play-actor-next'));
 await rename(longName);
 const measure=()=>page.evaluate(()=>{
  const name=document.querySelector('.play-hero-name strong');
  const hp=document.querySelector('#workspace-health').getBoundingClientRect();
  const band=document.querySelector('.play-hero-band').getBoundingClientRect();
  const lineHeight=parseFloat(getComputedStyle(name).lineHeight);
  return {
   lines:Math.round(name.getBoundingClientRect().height/lineHeight),
   band:Math.round(band.height),left:Math.round(hp.left),top:Math.round(hp.top),
   overflow:document.documentElement.scrollWidth>document.documentElement.clientWidth
  };
 });
 for(const [width,height] of [[320,568],[390,844],[700,320],[820,1180],[1180,820],[1512,982]]){
  await page.setViewportSize({width,height});await frame(page);
  await page.evaluate(()=>window.scrollTo(0,0));await frame(page);
  const long=await measure();
  assert(long.lines>0&&long.lines<=2);
  assert.equal(long.overflow,false);
  await page.screenshot({path:join(dir,'long-'+width+'.png')});
  await tap(l('#play-actor-prev'));
  assert.equal(await id(),ids[1]);
  assert.deepEqual(await measure(),long,'stable HP at '+width);
  await tap(l('#play-actor-next'));
  assert.equal(await id(),ids[2]);
  assert.deepEqual(await measure(),long);
 }
 await tap(manager);
 assert.ok((await active.innerText()).includes(longName));
 assert.equal(await form.locator('[name=name]').inputValue(),longName);
 console.log('short and 80-character names: stable strip and HP across six sizes');
 await hp.fill('9999');
 await form.locator('[name=maximum]').fill('9999');
 await tap(form.locator('[type=submit]'));
 const checkHP=async value=>{
  const button=l('#workspace-health');
  assert.equal(await button.locator('strong').innerText(),value);
  assert.ok(await button.evaluate(el=>{
   const [now,max]=el.querySelectorAll('strong span');
   const a=now.getBoundingClientRect(),b=max.getBoundingClientRect();
   return el.scrollWidth<=el.clientWidth&&Math.min(a.bottom,b.bottom)>Math.max(a.top,b.top);
  }),'both HP numbers fit on one line');
 };
 for(const [width,height] of [[320,568],[390,844],[700,320],[820,1180],[1180,820],[1320,720],[1512,982]]){
  await page.setViewportSize({width,height});await frame(page);
  await page.evaluate(()=>window.scrollTo(0,0));await frame(page);
  await checkHP('9999 / 9999');
  const big=await measure();
  assert.equal(big.overflow,false);
  await page.screenshot({path:join(dir,'hp-'+width+'.png')});
  await tap(l('#play-actor-prev'));
  await checkHP('1 / 12');
  assert.deepEqual(await measure(),big,'different HP at '+width);
  await tap(l('#play-actor-next'));
  assert.deepEqual(await measure(),big);
 }
 console.log('HP aligned across seven sizes');
 }finally{
 await browser.close();
 if(fixture.server.listening)await fixture.stop();
}
