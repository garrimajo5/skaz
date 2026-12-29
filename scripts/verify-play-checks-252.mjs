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
  await page.locator('.play-item').first().waitFor();
  const sizes=[[390,844],[568,320],[744,1133],[820,1180],[999,800],[1024,599],[1000,800],[1180,820],[1512,982],[320,568]];
  for(const [width,height] of sizes){
   await page.setViewportSize({width,height});
   await frame(page);
   const offsets=await page.evaluate(()=>[
    ['#play-actions-title','.play-spell-action'],
    ['#play-consumables-title','.play-item']
   ].map(([selector,row])=>{
    const title=document.querySelector(selector).getBoundingClientRect();
    // Short portrait phones keep a one-pixel heading for screen readers.
    return title.width<=1?0:Math.round(title.left-document.querySelector(row).getBoundingClientRect().left);
   }));
   assert.deepEqual(offsets,[0,0],JSON.stringify({theme,font,width,height,offsets}));
   if(width>=568&&(width<1000||height<600||height>=width)){
    const [title,button,card]=await Promise.all(['#play-actions-title','#play-summons','.play-spell-action'].map(s=>page.locator(s).first().boundingBox()));
    const context=JSON.stringify({width,height,theme,font,title,button,card});
    assert.ok(title.x+title.width+8<=button.x&&button.width>=44&&button.height>=44,context);
    assert.ok(Math.abs(title.y+title.height/2-button.y-button.height/2)<1,context);
    assert.ok(Math.abs(button.x+button.width-card.x-card.width)<1,context);
    if(width===744){
     const summons=page.locator('#play-summons');
     if(font===24)await summons.press('Enter');else await summons.tap();
     await page.locator('#play-summon-dialog').waitFor();
     await page.keyboard.press('Escape');
     await page.locator('#play-summons:focus').waitFor();
     await frame(page);
     assert.deepEqual(await summons.boundingBox(),button,context);
    }
   }
  }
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
  const ability=page.getByRole('button',{name:'Открыть проверки и навыки',exact:true});
  async function checkAbilityFocus(stage,width,height){
   const report=await ability.evaluate(el=>{
    const r=el.getBoundingClientRect();
    const hit=y=>el.contains(document.elementFromPoint(r.left+r.width/2,y));
    return {top:r.top,bottom:r.bottom,focused:document.activeElement===el,visible:hit(r.top+4)&&hit(r.bottom-4)};
   });
   assert.ok(report.focused&&report.visible,JSON.stringify({stage,theme,font,width,height,report}));
  }
  for(const [width,height] of [[320,568],[390,844],[744,1133],[820,1180],[1000,600],[568,320],[844,390],[1133,744],[1180,820],[600,1000]]){
   await page.setViewportSize({width,height});
   await frame(page);
   await control.focus();
   await page.keyboard.press('Tab');
   await frame(page);
   await checkAbilityFocus('Tab',width,height);
   await page.setViewportSize({width:height,height:width});
   await frame(page);
   await frame(page);
   await checkAbilityFocus('rotate',height,width);
   await page.keyboard.press('Enter');
   await page.locator('#dialog').getByRole('heading',{name:'Проверки и навыки',exact:true}).waitFor({timeout:3000});
   await page.keyboard.press('Escape');
   await page.locator('#dialog').waitFor({state:'hidden'});
   await frame(page);
   await checkAbilityFocus('Escape',height,width);
   await ability.tap();
   await page.locator('#dialog').waitFor();
   await page.setViewportSize({width,height});
   await frame(page);
   const close=page.locator('#dialog .dialog-close');
   assert.ok(await close.evaluate(el=>{
    const r=el.getBoundingClientRect();
    return el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
   }),JSON.stringify({theme,font,width,height}));
   await close.tap();
   await page.locator('#dialog').waitFor({state:'hidden'});
   await frame(page);
   await checkAbilityFocus('tap close',width,height);
  }
  await control.tap();
  assert.equal(await page.locator('.play-character-checks').evaluate(d=>d.open),false);
  console.log(theme,font,sizes.length,'alignments, 9 stat views, 20 rotations OK');
 }finally{await page.close()}
}
try{
 await new Promise((ok,fail)=>fixture.server.once('error',fail).listen(4337,'127.0.0.1',ok));
 const revision=async()=>(await (await fetch('http://127.0.0.1:4337/api/workspace')).json()).revision;
 const before=await revision();
 for(const font of [0,24]){
  const browser=await chromium.launch({channel:'msedge',ignoreDefaultArgs:['--hide-scrollbars'],
   args:font?['--blink-settings=minimumFontSize='+font]:[]});
  try{for(const theme of ['polar','coal','atlas'])await check(browser,theme,font)}
  finally{await browser.close()}
 }
 assert.equal(await revision(),before);
}finally{if(fixture.server.listening)await fixture.stop()}
