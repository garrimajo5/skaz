import {createFieldFixture} from './field-fixture.mjs';
import {createApp} from '../server/app.mjs';
import {randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';

if(!process.argv[2])throw Error('Usage: node scripts/verify-journal-badge-252.mjs PLAYWRIGHT_PACKAGE_JSON');
const {chromium}=createRequire(resolve(process.argv[2]))('playwright');
const {expect}=createRequire(resolve(process.argv[2]))('playwright/test');
const origin='http://127.0.0.1:4337';
const profiles=[[1512,982],[1000,600],[1366,600],[1366,800],[1280,920],[1180,820],[1150,820],[1024,768],[820,1180],[320,568]];
const settle=page=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
const store=createFieldFixture({campaignPeople:true});
const server=createApp(store);

function addEvent(i){
 const seed=store.read();
 store.createProposal({...seed.context,mutationId:randomUUID(),expectedRevision:seed.revision,proposalId:randomUUID(),
  source:{kind:'manual-text',speaker:'Проводник',text:'Вымышленный дым над перевалом',offsetMs:60000},
  suggestion:{kind:'journal',title:'Учебный костёр '+i,text:'Вымышленная запись для проверки'}});
}

function measure(nodes){
 return nodes.map(el=>{
  const b=el.getBoundingClientRect(),nav=el.closest('nav'),icon=el.querySelector('svg').getBoundingClientRect();
  return {key:el.dataset.page??'people',overflow:el.scrollWidth-el.clientWidth,
   rect:[b.left+nav.scrollLeft,b.top+nav.scrollTop,b.width,b.height,icon.x+nav.scrollLeft,icon.y+nav.scrollTop]};
 });
}

async function sample(browser,theme,width,height,count){
 const page=await browser.newPage({viewport:{width,height}});
 page.setDefaultTimeout(7500);
 let release;
 const gate=new Promise(done=>{release=done;});
 try{
  await page.addInitScript(value=>localStorage.setItem('skaz-theme',value),theme);
  await page.route('**/api/proposals',async route=>{await gate;await route.continue();});
  await page.goto(origin+'/#play');
  const rail=page.locator('.sidebar nav:visible,.bottomnav:visible');
  const journal=rail.locator('[data-page=journal]');
  const badge=page.locator('#pending-count');
  const snapshot=()=>rail.locator('button:visible').evaluateAll(measure);
  await page.locator('nav [data-page=play][aria-current=page]:visible').waitFor();
  await Promise.all([page.waitForRequest('**/api/proposals'),journal.click()]);
  await settle(page);
  assert.ok(await badge.isHidden());
  await expect(journal).toHaveAccessibleName('Журнал');
  await expect(journal).toHaveAccessibleDescription('');
  const before=await snapshot();
  release();
  await page.locator('#proposal-results[aria-busy=false]').waitFor();await settle(page);
  assert.equal(await badge.textContent(),String(count));
  await expect(journal).toHaveAccessibleName('Журнал');
  await expect(journal).toHaveAccessibleDescription('События на проверку: '+count);
  const sidebar=await page.locator('.sidebar nav').isVisible();
  assert.equal(await badge.isVisible(),sidebar);
  if(sidebar)assert.ok(await badge.evaluate(el=>{
   const range=document.createRange();range.selectNodeContents(el);
   const b=el.closest('button').getBoundingClientRect(),r=el.getBoundingClientRect();
   return range.getClientRects().length===1&&r.left>=b.left&&r.right<=b.right&&r.top>=b.top&&r.bottom<=b.bottom;
  }));
  const after=await snapshot();
  assert.deepEqual(after.map(row=>row.key),before.map(row=>row.key));
  for(const [j,row] of after.entries()){
   assert.ok(row.rect[3]>=44&&row.overflow<=1&&row.rect.every((v,k)=>Math.abs(v-before[j].rect[k])<1),
    JSON.stringify({theme,width,height,count,before:before[j],after:row}));
  }
 }finally{release();await page.close();}
}

try{
 await new Promise((ok,fail)=>server.once('error',fail).listen(4337,'127.0.0.1',ok));
 let total=0;
 for(const count of [1,12,100,1000]){
  while(total<count)addEvent(++total);
  const revision=store.read().revision;
  for(const size of [0,24]){
   const browser=await chromium.launch({channel:'msedge',ignoreDefaultArgs:['--hide-scrollbars'],args:size?['--blink-settings=minimumFontSize=24']:[]});
   try{
    for(const theme of ['polar','coal','atlas']){
     for(const [width,height] of profiles)await sample(browser,theme,width,height,count);
     assert.equal(store.read().revision,revision);
     console.log(count,size,theme,profiles.length);
    }
   }finally{await browser.close();}
  }
 }
}finally{server.closeAllConnections();server.close();store.close();}
