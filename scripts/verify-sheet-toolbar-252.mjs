import {frame,resizeVisibleArea} from './summon-viewport-252.mjs';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {openStore} from '../server/store.mjs';
import {createApp} from '../server/app.mjs';

const {chromium}=createRequire(resolve(process.argv[2]))('playwright');
const large=process.argv.includes('--large-type');
const browser=await chromium.launch({
 ...(process.env.SKAZ_QA_ENGINE?{executablePath:process.env.SKAZ_QA_ENGINE}:{channel:'msedge'}),
 ignoreDefaultArgs:['--hide-scrollbars'],args:large?['--blink-settings=minimumFontSize=24']:[]
});
async function checkPannedMenu(page){
 const trigger=page.locator('#session-menu-trigger');
 const initial=await trigger.boundingBox();
 await resizeVisibleArea(page,180,24);
 const button=await trigger.boundingBox();
 assert.ok(button.y>=24&&button.height>=44&&button.width>=44,JSON.stringify(button));
 await trigger.tap();
 const panel=page.locator('#session-menu[open] .session-menu-panel');
 await panel.waitFor();
 for(const offset of [24,28]){
  await resizeVisibleArea(page,180,offset,'scroll');
  const box=await panel.boundingBox(),crest=await trigger.boundingBox();
  assert.ok(box.y>=crest.y+crest.height&&box.height>=44&&box.y+box.height<=offset+180,
   JSON.stringify({offset,box,crest}));
 }
 await page.keyboard.press('Escape');
 await panel.waitFor({state:'hidden'});
 await resizeVisibleArea(page,null,null);
 assert.deepEqual(await trigger.boundingBox(),initial);
 // When the menu is already open a single resize must use the new crest position.
 await trigger.tap();
 await panel.waitFor();
 await resizeVisibleArea(page,180,0);
 const overflow=await panel.evaluate(el=>{
  Object.defineProperty(visualViewport,'offsetTop',{value:24,configurable:true});
  visualViewport.dispatchEvent(new Event('resize'));
  return el.getBoundingClientRect().bottom-(visualViewport.offsetTop+visualViewport.height);
 });
 assert.ok(overflow<=0,'open menu overflows after resize by '+overflow);
 await page.keyboard.press('Escape');
 await panel.waitFor({state:'hidden'});
 await resizeVisibleArea(page,null,null);
}
async function checkPannedField(page,id,height){
 const numeric=id==='initiative';
 const field=page.locator(numeric?'[data-sheet-number=initiative]':'#hero-bio-input-'+id);
 if(numeric)await field.tap();
 else await page.locator('#hero-jump-'+id).press('Enter');
 const draft=numeric?'13':'Север';
 await field.fill(draft);
 await frame(page);
 const size=()=>field.evaluate(el=>el.clientHeight);
 const initial=await size();
 await resizeVisibleArea(page,180,0);
 await resizeVisibleArea(page,180,24,'scroll');
 await frame(page);
 const state=await field.evaluate(el=>{
  const r=el.getBoundingClientRect(),v=visualViewport;
  const top=document.querySelector('.hero-toolbar').getBoundingClientRect().bottom;
  const bottom=Math.min(v.offsetTop+v.height,document.querySelector('.bottomnav').getBoundingClientRect().top);
  return {focus:el===document.activeElement,above:r.top-top,below:bottom-r.bottom};
 });
 // Scroll positions round to CSS pixels while DOMRects can be fractional.
 assert.ok(state.focus&&state.above>-1&&state.below>-1,JSON.stringify({id,state,size:page.viewportSize()}));
 assert.equal(await field.inputValue(),draft);
 if(!numeric){
  await page.keyboard.type('!');
  assert.equal(await field.inputValue(),draft+'!');
 }
 await page.locator('#sheet-save').focus();
 await resizeVisibleArea(page,180,0,'scroll');
 if(!numeric&&height<=228)assert.equal(await size(),initial,'release on scroll '+id);
 await resizeVisibleArea(page,null,null);
 if(!numeric)assert.equal(await size(),initial,'release on resize '+id);
}
async function check(classAdvancement){
 const store=openStore(':memory:',{campaignPeople:true,classAdvancement,coinWalletWrites:true});
 const server=createApp(store,{classAdvancement});
 const page=await browser.newPage({hasTouch:true});
 page.setDefaultTimeout(5000);
 try{
  await new Promise((ok,fail)=>server.once('error',fail).listen(4337,'127.0.0.1',ok));
  await page.goto('http://127.0.0.1:4337/#hero');
  const edit=page.locator('#sheet-edit'),save=page.locator('#sheet-save');
  await edit.waitFor();
  await page.evaluate(()=>document.fonts.ready);
  assert.equal(await page.locator('#advance-class').count(),Number(classAdvancement));
  const position=()=>page.evaluate(async()=>{
   await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
   const rect=selector=>{
    const el=document.querySelector(selector);
    if(!el)return null;
    const {x,y,width,height}=el.getBoundingClientRect();
    return [x,y,width,height].map(Math.round);
   };
   return [rect('#sheet-edit,#sheet-save'),rect('#advance-class'),rect('.hero-toolbar .profile-sections')];
  });
  for(const [w,h] of [[320,568],[320,212],[390,844],[540,300],[568,320],[699,390],[700,390],[744,1133],[820,1180],[1000,566],[1180,820],[1512,982]]){
   await page.setViewportSize({width:w,height:h});
   // Compare the pinned toolbar, independently of page length and initial scroll.
   await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));
   const before=await position();
   await edit.tap();
   await save.waitFor();
   const after=await position();
   const context=JSON.stringify({w,h,classAdvancement,before,after});
   if(classAdvancement&&w===320&&h===568){
    const advance=page.getByRole('button',{name:'Повысить уровень',exact:true});
    const lines=await advance.locator('.heading-action-label').evaluate(label=>{
     const range=document.createRange();
     range.selectNodeContents(label);
     return range.getClientRects().length;
    });
    assert.ok(lines>=1&&lines<=2,'level action must fit in two lines '+context);
   }
   // On wide screens the two text labels have different widths.
   assert.equal(before[0][0],after[0][0],context);
   assert.deepEqual(before[1],after[1],context);
   assert.deepEqual(before[2],after[2],context);
   assert.equal(before[0][1],after[0][1],context);
   const target=await page.evaluate(([x,y,width,height])=>
    document.elementFromPoint(x+width/2,y+height/2)?.closest('button')?.id,before[0]);
   assert.equal(target,'sheet-save',context);
   await page.locator('#sheet-cancel').tap();
   await edit.waitFor();
   assert.deepEqual(await position(),before,context);
  }
  if(classAdvancement){
   for(const [width,height] of [[320,212],[320,228],[568,228],[320,229]]){
    await page.setViewportSize({width,height});
    await edit.tap();
    await save.waitFor();
    await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));
    await resizeVisibleArea(page,180,0);
    await resizeVisibleArea(page,180,24,'scroll');
    for(const id of ['advance-class','sheet-save','sheet-cancel']){
     const state=await page.locator('#'+id).evaluate(el=>{
      const r=el.getBoundingClientRect(),v=visualViewport;
      return {top:r.top-v.offsetTop,bottom:r.bottom-v.offsetTop,
       hit:el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2))};
     });
     assert.ok(state.top>=0&&state.bottom<=180&&state.hit,JSON.stringify({width,height,id,state}));
    }
    await resizeVisibleArea(page,null,null);
    await checkPannedMenu(page);
    for(const id of ['goals','backstory','initiative'])await checkPannedField(page,id,height);
    await page.locator('#sheet-cancel').tap();
    await edit.waitFor();
   }
  }
  console.log('Toolbar geometry and hit targets OK',{classAdvancement,large});
 }finally{
  await page.close();
  server.closeAllConnections();server.close();store.close();
 }
}
try{await check(true);await check(false)}finally{await browser.close()}
