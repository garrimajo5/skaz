import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve,join} from 'node:path';
import {mkdirSync} from 'node:fs';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';

const [pkg,dir,mode='']=process.argv.slice(2);
if(!pkg||!dir||mode&&mode!=='--large-type')throw new Error('Usage: node scripts/verify-panel-width-252.mjs PLAYWRIGHT_PACKAGE REPORT_DIR [--large-type]');
const {chromium}=createRequire(resolve(pkg))('playwright');
const origin='http://127.0.0.1:4337';
const fixture=createQuickAccessFixture({campaignPeople:true});
const frame=page=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));

const browser=await chromium.launch({channel:'msedge',ignoreDefaultArgs:['--hide-scrollbars'],args:mode?['--blink-settings=minimumFontSize=24']:[]});
try{
 await new Promise((ok,fail)=>{fixture.server.once('error',fail);fixture.server.listen(4337,'127.0.0.1',ok)});
 mkdirSync(dir,{recursive:true});
 const page=await browser.newPage({hasTouch:true,viewport:{width:390,height:844}});
 page.setDefaultTimeout(5000);
 await page.goto(origin+'/#play');
 await page.locator('#sync-status[data-state=ready]').waitFor();

 const side=page.locator('.sidebar nav');
 const resize=async(width,height)=>{await page.setViewportSize({width,height});await frame(page);await frame(page)};

 for(const id of ['spells','inventory']){
  await resize(1512,982);
  await side.locator('[data-page='+id+']').click();
  const row=page.locator(id==='spells'?'.magic-resources .panel-title':'#inventory-page .inventory-count-bar');
  await row.waitFor();
  const lines=[];
  for(const [w,h] of [[1512,982],[1180,820],[820,1180],[390,844],[360,740],[320,568],[320,240]]){
   await resize(w,h);
   const action=row.locator('button').first();
   await action.focus();
   await page.keyboard.press('Shift+Tab');
   await frame(page);
   await page.keyboard.press('Tab');
   await frame(page);
   assert.ok(await action.evaluate(b=>b===document.activeElement),'focus '+id+' '+w);
   lines.push(await row.evaluate(el=>{
    const [first,second]=el.children,box=second.getBoundingClientRect();
    const b=el.querySelector('button'),r=b.getBoundingClientRect();
    return [innerWidth,innerHeight,document.documentElement.scrollWidth-document.documentElement.clientWidth,
     Math.round(box.right-el.getBoundingClientRect().right),box.top>=first.getBoundingClientRect().bottom,[r.top+2,r.bottom-2].every(y=>b.contains(document.elementFromPoint(r.left+r.width/2,y))),Math.round(r.height),b.scrollWidth-b.clientWidth]
   }));
   if(w===320&&h===568)await page.screenshot({path:join(dir,id+'.png')});
  }
  for(const [width,height,overflow,overhang,wrapped,reachable,size,clipped] of lines){
   const label=id+' '+width+'×'+height+' '+mode;
   assert.ok(overflow<=0&&overhang<=1&&clipped<=1,label+' horizontal overflow');
   assert.ok(reachable&&size>=44,label+' inaccessible button');
   if(width>=820)assert.equal(wrapped,false,label+' unexpected row');
  }
  console.log(id,lines.length,'sizes passed',mode);
 }
}finally{
 await browser.close();
 if(fixture.server.listening)await fixture.stop();
}
