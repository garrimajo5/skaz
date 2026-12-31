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
const extraItems=['potion-of-storm-giant-strength','potion-of-cloud-giant-strength','ring-of-elemental-command','ioun-stone-greater-absorption','tan-bag-of-tricks'].map(v=>'srd51:2014:item:'+v);
const profiles=[[320,568],[340,640],[360,740],[390,844],[430,882],[568,320],[744,1133],[820,1180],[1000,568],[1180,820],[1512,982]];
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
 const game=createQuickAccessFixture({lastSlot:true,chargedItem:true,campaignPeople:true,extraItems});
 const page=await browser.newPage({viewport:{width,height},hasTouch:true});
 page.setDefaultTimeout(6000);
 const l=s=>page.locator(s);
 const workspace=async()=>await (await fetch(origin+'/api/workspace')).json();
 try{
  await new Promise((ok,fail)=>game.server.once('error',fail).listen(4337,'127.0.0.1',ok));
  await page.addInitScript(t=>localStorage.setItem('skaz-theme',t),theme);
  await page.goto(origin+'/#play');
  await l('#sync-status[data-state=ready]').waitFor();
  const healing=l('.play-item').filter({has:l('[data-id$=":potion-of-healing"]')});
  const spend=healing.locator('[data-play-spend]');
  await spend.waitFor();await page.evaluate(()=>document.fonts.ready);await frame(page);
  const rows=await page.evaluate(geometry);
  const items=rows.filter(r=>r.item);
  assert.ok(!rows[0].item);
  assert.equal(items.length,extraItems.length+2);
  const names=await l('.play-item [data-play-read=item]').evaluateAll(nodes=>nodes.map(el=>{
   const name=el.querySelector('strong'),balance=el.querySelector('.play-item-balance');
   const rect=name.getBoundingClientRect();
   const icon=el.querySelector('[data-skaz-art]').getBoundingClientRect();
   return {id:el.dataset.id,clear:rect.bottom<=balance.getBoundingClientRect().top+1,
    beside:icon.right<=rect.left+1,fits:name.scrollWidth<=name.clientWidth+1&&name.scrollHeight<=name.clientHeight+1};
  }));
  names.forEach(({id,clear,beside,fits},i)=>{
   const context=JSON.stringify({id,width,theme,clear,beside,fits,row:items[i].row});
   assert.ok(clear&&beside&&fits,context);
   if(!mode&&width===320&&/:(potion-of-healing|wand-of-secrets)$/.test(id)){
    assert.ok(items[i].row[3]<=60&&items[i].read[1]<=items[i].button[0],context);
   }
  });
  if(width===360){
   const wand=l('.play-item').filter({has:l('[data-id$=":wand-of-secrets"]')});
   const full=wand.locator('.play-balance-full');
   assert.match(await full.innerText(),/заряды не указаны/);
   assert.ok((await full.boundingBox()).height>1&&await wand.locator('.play-balance-short').isHidden());
  }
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
  if([320,360,390,820,1000,1512].includes(width))await page.screenshot({path:join(out,width+'.png')});
  const potion=healing.locator('[data-play-read=item]');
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
