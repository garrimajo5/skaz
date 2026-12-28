import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve,join} from 'node:path';
import {mkdirSync} from 'node:fs';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';
import {frame,resizeVisibleArea} from './summon-viewport-252.mjs';
const [pkg,out]=process.argv.slice(2);
const {chromium}=createRequire(resolve(pkg))('playwright');
const origin='http://127.0.0.1:4337';
const sizes=[[320,568],[568,320],[390,844],[700,212],[744,1133],[820,1180],[1180,820],[1512,982]];
if(out)mkdirSync(out,{recursive:true});

async function visible(page,context){
 await frame(page);
 const info=await page.evaluate(()=>{
  const selected=document.querySelector('#personal-spell-scopes [aria-pressed=true]');
  if(!selected)return {missing:true};
  const r=selected.getBoundingClientRect();
  const dock=document.querySelector('.bottomnav').getBoundingClientRect();
  const viewport=window.visualViewport;
  const end=Math.min(viewport.height+viewport.offsetTop,dock.height?dock.top:innerHeight);
  const hits=[r.left+3,r.right-3].every(x=>[r.top+3,r.bottom-3].every(y=>selected.contains(document.elementFromPoint(x,y))));
  return {key:selected.dataset.bookScope,focused:selected===document.activeElement,hits,
   start:viewport.offsetTop,top:r.top,bottom:r.bottom,end,overflow:document.documentElement.scrollWidth>innerWidth};
 });
 assert.ok(info.focused&&info.hits&&!info.overflow&&info.top>=info.start&&info.bottom<=info.end,
  JSON.stringify({context,info}));
 return info.key;
}

async function check(browser,theme,large,width,height){
 const page=await browser.newPage({viewport:{width,height},hasTouch:true});
 const l=s=>page.locator(s);
 const context={theme,large,width,height};
 page.setDefaultTimeout(5000);
 try{
  await page.addInitScript(t=>localStorage.setItem('skaz-theme',t),theme);
  await page.goto(origin+'/#library');
  await l('[data-catalog-kind=spell]').press('Enter');
  await l('#catalog-next-bottom').waitFor();
  assert.equal(await l('body').getAttribute('data-theme'),theme);
  const link=l('.catalog-footer button');
  await link.press('Enter');
  await l('#personal-spell-results [data-personal-spell]').first().waitFor();
  const key=await visible(page,context);
  if(out&&theme==='polar'&&!large&&[320,1180].includes(width))await page.screenshot({path:join(out,width+'.png')});
  await page.setViewportSize({width:Math.max(height,320),height:width});
  await frame(page);
  assert.equal(await visible(page,{...context,rotated:true}),key);
  await l('[data-book-scope=all]').tap();
  await l('nav button[data-page=library]:visible').first().tap();
  await l('[data-catalog-kind=spell]').press('Enter');
  const query=l('#catalog-search input[name=q]');
  await query.fill('Несуществующий слог Мирена');
  await query.press('Enter');
  await l('#catalog-results[aria-busy=false] .empty').waitFor();
  await query.focus();
  await resizeVisibleArea(page,Math.min(width,240),0);
  await link.evaluate(el=>scrollBy(0,el.getBoundingClientRect().bottom-visualViewport.height+8));
  await frame(page);
  const rect=await link.boundingBox();
  assert.ok(rect.y>=0&&rect.y+rect.height<=Math.min(width,240),JSON.stringify({context,rect}));
  await link.tap();
  assert.equal(await visible(page,{...context,keyboard:true}),'all');
  await resizeVisibleArea(page,null,null);
  await page.setViewportSize({width,height});
  await frame(page);
  assert.equal(await visible(page,{...context,restored:true}),'all');
  console.log(theme,large,width,height,'OK');
 }finally{await page.close()}
}

async function delayedBook(browser,fail){
 const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true});
 page.setDefaultTimeout(5000);
 const l=s=>page.locator(s);
 try{
  await page.goto(origin+'/#library');
  await l('[data-catalog-kind=spell]').press('Enter');
  await l('#catalog-next-bottom').waitFor();
  // A fresh workspace already contains the book. Delay the read at the storage boundary.
  await page.evaluate(fail=>{
   const read=SkazStorage.spellbookData;
   SkazStorage.spellbookData=async()=>{
    SkazStorage.spellbookData=read;
    await new Promise(resolve=>{window.finishRead=resolve});
    if(fail)throw new Error('Временная ошибка');
    return read();
   };
  },fail);
  await l('.catalog-footer button').tap();
  await page.waitForFunction(()=>!!window.finishRead,null,{timeout:3000});
  await visible(page,{pending:true,fail});
  const summary=l('.book-filters summary');
  await summary.press('Enter');
  const input=l('#personal-spell-search input[name=q]');
  await input.fill('луч');
  await page.evaluate(()=>window.finishRead());
  await l(fail?'#personal-spell-retry':'#personal-spell-results [data-personal-spell]').first().waitFor();
  assert.equal(await input.inputValue(),'луч');
  assert.ok(await input.evaluate(el=>document.activeElement===el));
  if(fail){
   await l('#personal-spell-retry').press('Enter');
   await l('#personal-spell-results [data-personal-spell]').first().waitFor();
   assert.equal(await input.inputValue(),'луч');
  }
  console.log('pending',fail?'retry':'success','OK');
 }finally{await page.close()}
}

const fixture=createQuickAccessFixture({campaignPeople:true});
try{
 await new Promise((ok,fail)=>fixture.server.once('error',fail).listen(4337,'127.0.0.1',ok));
 const revision=async()=>(await (await fetch(origin+'/api/workspace')).json()).revision;
 const before=await revision();
 for(const large of [false,true]){
  const browser=await chromium.launch({channel:'msedge',ignoreDefaultArgs:['--hide-scrollbars'],
   args:large?['--blink-settings=minimumFontSize=24']:[]});
  try{
   for(const fail of [false,true])await delayedBook(browser,fail);
   for(const theme of ['polar','coal','atlas']){
    for(const [w,h] of sizes)await check(browser,theme,large,w,h);
   }
  }finally{await browser.close()}
 }
 assert.equal(await revision(),before);
}finally{await fixture.stop()}
