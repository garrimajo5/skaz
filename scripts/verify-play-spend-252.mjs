import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve,join} from 'node:path';
import {mkdirSync} from 'node:fs';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';

const [pkg,dir,mode='']=process.argv.slice(2);
if(!pkg||!dir||mode&&mode!=='--large-type')throw new Error('Usage: node scripts/verify-play-spend-252.mjs PLAYWRIGHT_PACKAGE REPORT_DIR [--large-type]');
const {chromium}=createRequire(resolve(pkg))('playwright');
const origin='http://127.0.0.1:4337';
const fixture=createQuickAccessFixture({chargedItem:Boolean(mode)});
const frame=page=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
const state=async()=> (await (await fetch(origin+'/api/workspace')).json()).state;
const browser=await chromium.launch({channel:'msedge',ignoreDefaultArgs:['--hide-scrollbars'],args:mode?['--blink-settings=minimumFontSize=24']:[]});
try{
 await new Promise((ok,fail)=>{fixture.server.once('error',fail);fixture.server.listen(4337,'127.0.0.1',ok)});
 mkdirSync(dir,{recursive:true});
 const page=await browser.newPage({hasTouch:true,viewport:{width:390,height:844}});
 page.setDefaultTimeout(5000);
 await page.goto(origin+'/#play');
 await page.locator('#sync-status[data-state=ready]').waitFor();

 const spend=page.locator('[data-play-spend]').first();
 const undo=page.locator('#toast.show #undo');
 const quantity=async()=> (await (await fetch(origin+'/api/inventory')).json()).entries.find(x=>x.catalogId.endsWith(':potion-of-healing'))?.quantity??0;
 const hp=(await state()).hp;
 const spell=await page.locator('[data-play-read="spell"]').first().elementHandle();
 const focused=()=>page.evaluate(()=>document.activeElement.id||document.activeElement.dataset.playSpend);
 const save=async(kind,fn)=>{
  const response=page.waitForResponse(r=>r.url()===origin+'/api/inventory/'+kind);
  await fn();
  assert.ok((await response).ok());
  await page.locator('#sync-status[data-state=ready]').waitFor();
  await frame(page);
 };
 const press=()=>page.keyboard.press('Enter');
 const potion='srd51:2014:item:potion-of-healing';
 const shown=locator=>locator.evaluate(el=>{
  const box=el.getBoundingClientRect(),x=box.left+box.width/2,y=box.top+box.height/2;
  return el.contains(document.elementFromPoint(x,y));
 });
 for(const [width,height] of [[390,844],[320,240],[844,390],[820,1180],[1180,820],[1512,982]]){
  await page.setViewportSize({width,height});
  await spend.focus();await spend.evaluate(b=>b.scrollIntoView({block:'center'}));await frame(page);
  await save('remove',press);
  assert.equal(await quantity(),1);
  assert.equal(await focused(),potion);
  await page.keyboard.press('Tab');
  assert.equal(await focused(),'undo');
  await page.setViewportSize({width:height===240?390:height,height:width});
  await frame(page);
  assert.ok(await shown(undo),'hit '+width);
  await page.screenshot({path:join(dir,'undo-'+width+'.png')});
  await save('undo',press);
  assert.equal(await quantity(),2);
  assert.ok(await shown(spend),'focus after undo '+width);
  assert.equal(await focused(),potion);
 }
 await save('remove',press);
 await save('remove',press);
 assert.equal(await quantity(),0);
 await page.keyboard.press('Tab');
 assert.equal(await focused(),'undo');
 await save('undo',()=>undo.tap());
 assert.equal(await quantity(),1);
 assert.equal(await focused(),'play-consumables-title');
 assert.ok(await spell.evaluate(el=>el.isConnected),'restoring the only potion replaced spells');
 assert.equal(await spend.count(),1);
 await page.reload();await spend.waitFor();
 assert.equal(await quantity(),1);
 assert.equal((await state()).hp,hp);
 console.log('6 rotations, last potion restored, reload, HP unchanged',mode,Boolean(mode));

 // Once the last potion is gone the focus destination depends on what remains.
 await page.setViewportSize({width:320,height:700});
 await spend.focus();await spend.evaluate(b=>b.scrollIntoView({block:'center'}));await frame(page);
 await save('remove',press);
 assert.equal(await quantity(),0);
 const destination=mode?'play-consumables-title':'play-prepare-inventory';
 assert.equal(await focused(),destination);
 await page.keyboard.press('Tab');
 assert.equal(await focused(),'undo');
 await page.setViewportSize({width:700,height:240});await frame(page);await frame(page);
 assert.ok(await shown(undo),'visible Undo after rotation');
 await undo.waitFor({state:'hidden',timeout:16000});
 await frame(page);await frame(page);
 assert.equal(await focused(),destination);
 const target=page.locator('#'+destination);
 assert.ok(await shown(target),'visible destination after expiry');
 assert.ok(await target.evaluate(el=>{
  const r=el.getBoundingClientRect();
  return [r.top+2,r.bottom-2].every(y=>el.contains(document.elementFromPoint(r.left+r.width/2,y)));
 }),'both edges of the destination are visible');
 assert.equal(await quantity(),0);
 assert.equal((await state()).hp,hp);
 await page.screenshot({path:join(dir,'last-potion-expiry.png')});
 console.log('Last potion expiry OK',destination);
}finally{
 await browser.close();
 if(fixture.server.listening)await fixture.stop();
}
