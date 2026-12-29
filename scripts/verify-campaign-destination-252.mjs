import assert from 'node:assert/strict';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';
import {createRequire} from 'node:module';
import {resolve,join} from 'node:path';
import {mkdirSync,writeFileSync} from 'node:fs';

const [pkg,out,mode]=process.argv.slice(2);
if(!pkg||!out||(mode&&!['observe','focus','focus-observe'].includes(mode)))throw Error('Usage: node scripts/verify-campaign-destination-252.mjs PLAYWRIGHT_PACKAGE_JSON REPORT_DIR [observe|focus|focus-observe]');
const focusOnly=mode?.startsWith('focus');
const verify=!mode?.endsWith('observe');
const {chromium}=createRequire(resolve(pkg))('playwright');
const origin='http://127.0.0.1:4337';
const profiles=[[1512,982,'polar'],[1180,820,'atlas'],[820,1180,'coal'],[390,844,'polar'],[320,568,'coal'],[568,320,'atlas']];
const settle=page=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
// The viewport can change before the workspace handles the resize event.
async function resize(page,size){
 await page.evaluate(()=>{
  window.campaignResized=new Promise(done=>window.addEventListener('resize',()=>done(true),{once:true}));
 });
 await page.setViewportSize(size);
 await page.waitForFunction(()=>window.campaignResized);
}
const fixture=createQuickAccessFixture({campaignPeople:true});
mkdirSync(out,{recursive:true});
const rows=[];
async function check(page,context){
 await settle(page);
 const row=await page.evaluate(selector=>{
  const el=document.querySelector(selector),b=el.getBoundingClientRect();
  const nav=document.querySelector('.bottomnav'),bottom=nav.getClientRects().length?nav.getBoundingClientRect().top:innerHeight;
  const bar=el.closest('#campaign-people-toolbar')?.getBoundingClientRect();
  const toolbarVisible=!bar||bar.height+8>bottom||bar.top>=-1&&bar.bottom<=bottom+1;
  return {toolbarVisible,active:document.activeElement===el,visible:b.left>=-1&&b.right<=document.documentElement.clientWidth+1&&b.top>=-1&&b.bottom<=bottom+1&&el.contains(document.elementFromPoint(b.left+b.width/2,b.top+b.height/2)),top:b.top,end:b.bottom,bottom};
 },context.add?'#campaign-people-actions button':focusOnly?'.campaign-sections [data-target="'+context.key+'"]':'#campaign-section-heading');
 rows.push({...context,...row});
 if(context.width===320&&context.key==='people'&&context.font===(focusOnly?0:24))await page.screenshot({path:join(out,'people-'+context.phase+'.png')});
 if(verify)assert.ok(row.active&&row.visible&&row.toolbarVisible,JSON.stringify(rows.at(-1)));
}
try{
 await new Promise((ok,fail)=>fixture.server.once('error',fail).listen(4337,'127.0.0.1',ok));
 const revision=async()=>(await (await fetch(origin+'/api/workspace')).json()).revision;
 const before=await revision();
 for(const font of [0,24]){
  const browser=await chromium.launch({channel:'msedge',ignoreDefaultArgs:['--hide-scrollbars'],args:font?['--blink-settings=minimumFontSize=24']:[]});
  try{
   for(const [width,height,theme] of profiles){
    const page=await browser.newPage({viewport:{width,height},hasTouch:true,forcedColors:theme==='atlas'?'active':'none'});
    try{
     page.setDefaultTimeout(5000);
     await page.addInitScript(value=>localStorage.setItem('skaz-theme',value),theme);
     await page.goto(origin+'/#spells');
     const entry=page.locator('.bottomnav [data-page=campaign]:visible');
     await page.locator('nav [data-page=campaign]:visible').first().waitFor();
     const compact=await entry.isVisible();
     if(compact)await entry.tap();
     else await page.goto(origin+'/#campaign');
     const nav=page.locator('.campaign-sections');
     await page.locator('.campaign-overview').waitFor();
     if(compact){
      await settle(page);
      // A locator tap would scroll the target into view and hide a covered first row.
      for(const key of ['overview','people']){
       const visible=await nav.locator('[data-target='+key+']').evaluate(el=>{
        const r=el.getBoundingClientRect();
        return r.top>=0&&r.bottom<=document.querySelector('.bottomnav').getBoundingClientRect().top+1&&
         el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
       });
       if(verify)assert.ok(visible,JSON.stringify({width,height,font,key,phase:'entry'}));
      }
     }
     for(const key of ['people','journal','actions','overview']){
      const button=nav.locator('[data-target='+key+']');
      await button.scrollIntoViewIfNeeded();
      if(focusOnly){
       await button.focus();
       await page.keyboard.press('Tab');await page.keyboard.press('Shift+Tab');
       assert.ok(await button.evaluate(el=>el.matches(':focus-visible')));
      }else{
       if(key==='journal'||key==='overview')await button.press('Enter');
       else await button.locator('svg').tap();
       await nav.locator('[data-target='+key+'][aria-current=page]').waitFor();
       await page.locator('#campaign-section-heading:focus').waitFor();
      }
      await check(page,{width,height,theme,font,key,phase:'open'});
      await resize(page,{width:height,height:width});
      await check(page,{width,height,theme,font,key,phase:'rotate'});
      await resize(page,{width,height});await settle(page);
      if(!focusOnly&&key==='people'){
       const checkAdd=phase=>check(page,{width,height,theme,font,key,phase,add:true});
       await page.keyboard.press('Tab');
       await checkAdd('tab');
       await resize(page,{width:height,height:width});
       await checkAdd('rotate-add');
       await page.keyboard.press('Enter');
       const title=page.locator('#dialog[open] #campaign-editor-title');
       await title.waitFor();
       assert.equal(await title.textContent(),'Добавить персонажа');
       await page.keyboard.press('Escape');
       await page.locator('#dialog').waitFor({state:'hidden'});
       await checkAdd('dismiss');
       await resize(page,{width,height});
       await checkAdd('return');
      }
      if(focusOnly)assert.equal(await nav.locator('[aria-current=page]').getAttribute('data-target'),'overview');
      if(!focusOnly&&key==='people'&&width===320&&font===24){
       await page.locator('#campaign-section-heading').evaluate(el=>el.focus({preventScroll:true}));
       assert.ok(await page.locator('#campaign-section-heading:focus').count());
       await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));await settle(page);
       assert.ok(await page.locator('#campaign-section-heading').evaluate(el=>el.getBoundingClientRect().top>document.querySelector('.bottomnav').getBoundingClientRect().top));
       await resize(page,{width:height,height:width});await settle(page);
       if(verify)assert.ok(await page.evaluate(()=>scrollY<=1),'preserve manual scroll');
       await resize(page,{width,height});await settle(page);
      }
     }
    }finally{await page.close();}
   }
  }finally{await browser.close();}
 }
 assert.equal(await revision(),before);
 console.log(rows.length,'checks',rows.filter(r=>!r.visible||!r.active).length,'hidden');
}finally{
 await fixture.stop();
 writeFileSync(join(out,'report.json'),JSON.stringify(rows,null,2));
}
