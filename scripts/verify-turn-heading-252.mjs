import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdirSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {createFieldFixture} from './field-fixture.mjs';
import {createApp} from '../server/app.mjs';

const [pkg,out,executablePath]=process.argv.slice(2);
if(!pkg||!out)throw Error('Usage: node scripts/verify-turn-heading-252.mjs PLAYWRIGHT_PACKAGE REPORT_DIR [CHROMIUM_EXECUTABLE]');
const {chromium}=createRequire(resolve(pkg))('playwright');
const store=createFieldFixture(),server=createApp(store),before=store.read();
const origin='http://127.0.0.1:4337';
mkdirSync(out,{recursive:true});

async function measure(page,battle){
 const result=await page.locator('.play-turn-card').evaluate(card=>{
  const heading=card.querySelector('h2'),text=heading.firstChild;
  const words=[...text.data.matchAll(/\S+/gu)].map(match=>{
   const range=document.createRange();
   range.setStart(text,match.index);
   range.setEnd(text,match.index+match[0].length);
   return range.getClientRects().length;
  });
  const mode=card.querySelector('.play-turn-mode');
  const labels=[...mode.children].filter(el=>getComputedStyle(el).visibility==='visible').map(el=>el.textContent);
  const counters=[...card.querySelectorAll('.play-turn-counts button')].map(button=>{
   const {x,y,width,height}=button.getBoundingClientRect();
   return [x,y,width,height];
  });
  return {words,labels,counters,overflow:card.scrollWidth-card.clientWidth};
 });
 assert.deepEqual(result.words,[1,1],'Keep each word in Экономика хода intact');
 assert.deepEqual(result.labels,[battle?'В бою':'Вне боя']);
 assert.equal(result.counters.length,4);
 assert.ok(result.overflow<=1);
 return result.counters;
}

async function check(browser,width,height,theme,large){
 const page=await browser.newPage({viewport:{width,height},hasTouch:true});
 try{
  await page.addInitScript(value=>localStorage.setItem('skaz-theme',value),theme);
  await page.goto(origin+'/#play');
  await page.locator('#sync-status[data-status=ready]').waitFor();
  await page.evaluate(()=>document.fonts.ready);
  const shot=async label=>{
   if(width!==1000&&width!==1512)return;
   // Element screenshots implicitly scroll a tall card into view.
   const clip=await page.locator('.play-turn-heading').boundingBox();
   await page.screenshot({clip,path:join(out,[width,large?'large':'normal',label].join('-')+'.png')});
  };
  await shot('outside');
  const positions=await measure(page,false);
  await page.locator('#play-battle-toggle').press('Enter');
  await page.locator('#play-next-round').waitFor();
  await shot('active');
  assert.deepEqual(await measure(page,true),positions,'Start');
  await page.locator('#play-next-round').press('Enter');
  assert.equal(await page.locator('#play-round-label').textContent(),'2');
  assert.deepEqual(await measure(page,true),positions,'Round');
  await page.locator('#play-battle-end').press('Enter');
  await page.locator('#play-battle-toggle').waitFor();
  assert.deepEqual(await measure(page,false),positions,'End');
  console.log(width,height,theme,large?'large':'normal','OK');
 }finally{await page.close()}
}

try{
 await new Promise((ok,fail)=>{server.once('error',fail);server.listen(4337,'127.0.0.1',ok)});
 for(const large of [true,false]){
  const browser=await chromium.launch({...(executablePath?{executablePath}:{channel:'msedge'}),
   ignoreDefaultArgs:['--hide-scrollbars'],
   args:large?['--blink-settings=minimumFontSize=24']:[]});
  try{
   for(const profile of [[1000,600,'polar'],[1024,768,'atlas'],[1133,744,'coal'],[1180,820,'coal'],
    [1280,720,'polar'],[1366,768,'atlas'],[1512,982,'polar']]){
    await check(browser,...profile,large);
   }
  }finally{await browser.close()}
 }
 assert.deepEqual(store.read().context,before.context);
 assert.equal(store.read().revision,before.revision);
}finally{
 if(server.listening){server.closeAllConnections();await new Promise(ok=>server.close(ok))}
 store.close();
}
