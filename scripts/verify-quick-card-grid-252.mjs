import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve,join} from 'node:path';
import {mkdirSync} from 'node:fs';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';

const [pkg,out,mode]=process.argv.slice(2);
if(!pkg||!out||mode&&mode!=='--large-type')throw Error('Usage: node scripts/verify-quick-card-grid-252.mjs PLAYWRIGHT_PACKAGE DIR [--large-type]');
const {chromium}=createRequire(resolve(pkg))('playwright');
const origin='http://127.0.0.1:4337';
const frame=p=>p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
const profiles=[[320,568],[390,844],[430,882],[568,320],[744,1133],[820,1180],[1000,568],[1180,820],[1512,982]];
mkdirSync(out,{recursive:true});

function geometry(){
 const edges=el=>{
  const r=el.getBoundingClientRect();
  return [r.left,r.right,r.top+scrollY,r.height].map(Math.round);
 };
 return [...document.querySelectorAll('.play-spell-action,.play-consumables .play-item')].map(row=>{
  const button=row.querySelector('.play-action-command');
  const read=row.querySelector('[data-play-read]');
  const css=getComputedStyle(row);
  return {item:row.matches('.play-item'),row:edges(row),button:edges(button),read:edges(read),
   background:css.backgroundColor,stripe:css.borderInlineStartWidth,overflow:button.scrollWidth-button.clientWidth};
 });
}
async function run(browser,width,height,theme){
 const game=createQuickAccessFixture({lastSlot:true,chargedItem:true,campaignPeople:true});
 const page=await browser.newPage({viewport:{width,height},hasTouch:true});
 page.setDefaultTimeout(6000);
 const l=s=>page.locator(s);
 const workspace=async()=>await (await fetch(origin+'/api/workspace')).json();
 try{
  await new Promise((ok,fail)=>game.server.once('error',fail).listen(4337,'127.0.0.1',ok));
  await page.addInitScript(t=>localStorage.setItem('skaz-theme',t),theme);
  await page.goto(origin+'/#play');
  await l('#sync-status[data-state=ready]').waitFor();
  const spend=l('.play-item [data-play-spend]').first();
  await spend.waitFor();await page.evaluate(()=>document.fonts.ready);await frame(page);
  const rows=await page.evaluate(geometry);
  const items=rows.filter(r=>r.item);
  assert.ok(items.length>=2&&!rows[0].item);
  for(const entry of rows){
   const context=JSON.stringify({width,theme,entry});
   assert.deepEqual(entry.row.slice(0,2),rows[0].row.slice(0,2),context);
   assert.equal(entry.background,rows[0].background,context);
   assert.equal(entry.stripe,'3px',context);
   assert.ok(entry.button[0]>=entry.row[0]&&entry.button[1]<=entry.row[1]&&entry.overflow<=1,context);
   assert.ok(entry.button[3]>=44&&entry.read[3]>=44,context);
   if(!mode&&width>=568)assert.deepEqual(entry.button.slice(0,2),rows[0].button.slice(0,2),context);
  }
  if(width===1512){
   const gap=await l('.play-spell-action').first().evaluate(el=>getComputedStyle(el).marginBlockEnd);
   assert.equal(gap,'9px','Desktop spell spacing in the 1512×982 reference');
  }
  const before=await workspace();
  await l('#quick-resource-list button[data-resource=slot1]').first().tap();
  const ready=async()=>{
   await l('#toast.show #undo').waitFor();
   await l('#sync-status[data-state=ready]').waitFor();await frame(page);
  };
  await ready();
  const after=await workspace();
  assert.equal(after.state.slots[1],0);
  assert.equal(after.revision,before.revision+1);
  assert.deepEqual((await page.evaluate(geometry)).filter(r=>r.item),items);
  await l('#toast.show #undo').tap();
  await page.waitForFunction(()=>document.querySelector('#sync-status').dataset.state==='ready');
  await frame(page);
  assert.equal((await workspace()).state.slots[1],1);
  assert.deepEqual((await page.evaluate(geometry)).filter(r=>r.item),items);
  await spend.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));await frame(page);
  if([390,820,1000,1512].includes(width))await page.screenshot({path:join(out,width+'.png')});
  const potion=l('.play-item [data-play-read=item]').first();
  assert.match(await potion.innerText(),/×\s*2/);
  await spend.tap();await ready();
  assert.match(await potion.innerText(),/×\s*1/);
  assert.equal((await workspace()).revision,before.revision+3);
  assert.deepEqual((await page.evaluate(geometry)).filter(r=>r.item),items);
  console.log(theme,width,height,'OK');
 }finally{
  await page.close();
  if(game.server.listening)await game.stop();
 }
}

const browser=await chromium.launch({
 ...(process.env.SKAZ_QA_ENGINE?{executablePath:process.env.SKAZ_QA_ENGINE}:{channel:'msedge'}),
 ignoreDefaultArgs:['--hide-scrollbars'],args:mode?['--blink-settings=minimumFontSize=24']:[]
});
try{
 for(const [index,[width,height]] of profiles.entries())await run(browser,width,height,['polar','coal','atlas'][index%3]);
}finally{await browser.close()}
