import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';

if(!process.argv[2])throw Error('Usage: node scripts/verify-catalog-page-heading-252.mjs PLAYWRIGHT_PACKAGE_JSON');
const {chromium}=createRequire(resolve(process.argv[2]))('playwright');
const origin='http://127.0.0.1:4337';
const frame=page=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
const sizes=[[320,212],[320,240],[390,212],[568,256],[700,260],[700,261],[390,844],[820,1180],[1180,820],[1512,982]];

function measure(el){
 const r=el.getBoundingClientRect();
 const dock=document.querySelector('.bottomnav').getBoundingClientRect();
 const edge=dock.height?dock.top:innerHeight;
 const style=getComputedStyle(el);
 const ring=el.id!=='catalog-result-heading'||style.outlineStyle==='none'?0:parseFloat(style.outlineOffset)+parseFloat(style.outlineWidth);
 return {top:r.top,bottom:r.bottom,edge,ring,visible:r.top>=ring-1&&r.bottom+ring<=edge+1&&
  (el.id==='catalog-result-heading'?[r.top+1,r.bottom-1]:[(r.top+r.bottom)/2]).every(y=>el.contains(document.elementFromPoint(r.left+r.width/2,y)))};
}

async function check(page,width,height,layout){
 await page.setViewportSize({width,height});
 await page.locator('[data-catalog-layout='+layout+']').press('Enter');
 const entry=page.locator('#catalog-results [data-catalog-entry]').first();
 await entry.waitFor();
 const heading=page.locator('#catalog-result-heading');
 const first=await entry.locator('strong').innerText();
 for(const forward of [true,false]){
  const id=forward?'catalog-next-bottom':'catalog-prev-bottom';
  if(forward&&width===320&&height===212&&layout==='cards'){
   await entry.focus();
   for(let i=0;i<60&&await page.evaluate(()=>document.activeElement.id)!==id;i++){
    await page.keyboard.press('Tab');
    await frame(page);
    const target=page.locator(':focus');
    const title=target.locator('strong');
    const info=await (await title.count()?title:target).evaluate(measure);
    assert.ok(info.visible,JSON.stringify(info));
   }
   assert.equal(await page.evaluate(()=>document.activeElement.id),id);
   await page.keyboard.press('Enter');
  }else await page.locator('#'+id).press('Enter');
  await page.waitForFunction(range=>document.activeElement.id==='catalog-result-heading'&&
   document.activeElement.innerText.includes(range),forward?'21–40':'1–20');
  await frame(page);
  const position=await heading.evaluate(measure);
  assert.ok(position.ring>0&&position.visible,JSON.stringify({width,height,layout,forward,position}));
  assert.equal(await entry.locator('strong').innerText()===first,!forward);
  await page.keyboard.press('Tab');
  await frame(page);
  assert.ok(await entry.evaluate(el=>document.activeElement===el));
  const title=await entry.locator('strong').evaluate(measure);
  assert.ok(title.visible,JSON.stringify({width,height,layout,forward,title}));
 }
}

const fixture=createQuickAccessFixture({campaignPeople:true});
try{
 await new Promise((ok,fail)=>fixture.server.once('error',fail).listen(4337,'127.0.0.1',ok));
 const revision=async()=>(await (await fetch(origin+'/api/workspace')).json()).revision;
 const before=await revision();
 for(const large of [true,false]){
  const browser=await chromium.launch({channel:'msedge',ignoreDefaultArgs:['--hide-scrollbars'],
   args:large?['--blink-settings=minimumFontSize=24']:[]});
  try{
   for(const theme of ['polar','coal','atlas']){
    const page=await browser.newPage({viewport:{width:320,height:212}});
    page.setDefaultTimeout(5000);
    try{
     await page.addInitScript(t=>localStorage.setItem('skaz-theme',t),theme);
     await page.goto(origin+'/#library');
     await page.locator('[data-catalog-kind=spell]').press('Enter');
     assert.equal(await page.locator('body').getAttribute('data-theme'),theme);
     for(const [w,h] of sizes)for(const mode of ['cards','list'])await check(page,w,h,mode);
     console.log(theme,large?'large':'normal',sizes.length*4);
    }finally{await page.close();}
   }
  }finally{await browser.close();}
 }
 assert.equal(await revision(),before);
}finally{await fixture.stop();}
