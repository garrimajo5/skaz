import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';

const [pkg]=process.argv.slice(2);
if(!pkg)throw Error('Usage: node scripts/verify-play-checks-252.mjs PLAYWRIGHT_PACKAGE_JSON');
const {chromium}=createRequire(resolve(pkg))('playwright');
const fixture=createQuickAccessFixture();
const frame=page=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
async function check(browser,theme,font){
 const page=await browser.newPage({hasTouch:true,viewport:{width:320,height:568}});
 try{
  await page.addInitScript(t=>localStorage.setItem('skaz-theme',t),theme);
  await page.goto('http://127.0.0.1:4337/#play');
  await page.locator('#sync-status[data-state=ready]').waitFor();
  await page.locator('[data-play-read=spell]').first().waitFor();
  await page.evaluate(()=>document.fonts.ready);
  const control=page.locator('.play-character-checks summary');
  await control.press('Enter');
  await control.evaluate(el=>el.scrollIntoView({block:'start'}));
  await frame(page);
  const crest=await page.locator('#session-menu-trigger').boundingBox();
  assert.ok((await control.boundingBox()).y>=crest.y+crest.height+3);
  for(const [width,height] of [[320,568],[568,320],[360,740],[390,844],[650,412],[651,412],[744,1133],[1133,744],[320,568]]){
   await page.setViewportSize({width,height});
   await frame(page);
   const report=await page.locator('.play-spell-stats .spell-stat').evaluateAll(cards=>{
    const root=document.documentElement;
    const rects=cards.map(c=>c.getBoundingClientRect());
    return {
     overflow:root.scrollWidth-root.clientWidth,
     labels:cards.map(c=>c.querySelector('span').textContent),
     clipped:cards.filter((card,i)=>[...card.children].some(child=>{
      const r=child.getBoundingClientRect();
      return child.scrollWidth>child.clientWidth+1||r.right>rects[i].right+1||r.left<rects[i].left-1;
     })).map(c=>c.textContent),
     stacked:rects[1].top>=rects[0].bottom,
     focus:document.activeElement?.matches('.play-character-checks summary'),
    };
   });
   const context=JSON.stringify({theme,font,width,report});
   assert.deepEqual(report.labels,['СЛ заклинаний','Атака заклинанием'],context);
   assert.equal(report.overflow,0,context);
   assert.deepEqual(report.clipped,[],context);
   if(width===320)assert.equal(report.stacked,font===24,context);
   assert.ok(report.focus,context);
  }
  await control.tap();
  assert.equal(await page.locator('.play-character-checks').evaluate(d=>d.open),false);
  console.log(theme,font,'9 views OK');
 }finally{await page.close()}
}
try{
 await new Promise((ok,fail)=>fixture.server.once('error',fail).listen(4337,'127.0.0.1',ok));
 for(const font of [0,24]){
  const browser=await chromium.launch({channel:'msedge',ignoreDefaultArgs:['--hide-scrollbars'],
   args:font?['--blink-settings=minimumFontSize='+font]:[]});
  try{for(const theme of ['polar','coal','atlas'])await check(browser,theme,font)}
  finally{await browser.close()}
 }
}finally{if(fixture.server.listening)await fixture.stop()}
