import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve,join} from 'node:path';
import {mkdirSync} from 'node:fs';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';

const [pkg,out]=process.argv.slice(2);
if(!pkg||!out)throw Error('Usage: node scripts/verify-quest-search-252.mjs PLAYWRIGHT_PACKAGE DIR');
const {chromium}=createRequire(resolve(pkg))('playwright');
const engine=process.env.SKAZ_QA_ENGINE?{executablePath:process.env.SKAZ_QA_ENGINE}:{channel:'msedge'};
const settle=page=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
const profiles=[[320,240],[359,260],[360,260],[390,240],[420,260],[421,260],[568,240],[820,440],[1180,560]];

async function check(page,theme,size){
 await page.addInitScript(t=>localStorage.setItem('skaz-theme',t),theme);
 await page.goto('http://127.0.0.1:4337/#quests');
 await page.locator('#sync-status[data-status=ready]').waitFor();
 const form=page.locator('#personal-quest-search');
 const input=form.locator('input');
 const cards=page.locator('#personal-quest-results .personal-quest-card');
 await cards.nth(2).waitFor();
 assert.equal(await cards.count(),3);
 await input.tap();
 await input.fill('маяк');
 await input.press('ArrowLeft');
 for(const [width,height] of profiles){
  await page.setViewportSize({width,height:Math.max(568,height)});
  await settle(page);
  await page.setViewportSize({width,height});
  await settle(page);
  // A centre hit alone misses a select covering the native clear button.
  const info=await input.evaluate(el=>{
   const rect=el.getBoundingClientRect();
   const status=el.form.querySelector('select').getBoundingClientRect();
   return {focus:document.activeElement===el,caret:el.selectionStart,
    visible:[8,rect.width/2,rect.width-8].every(x=>document.elementFromPoint(rect.left+x,rect.top+rect.height/2)===el),
    separate:rect.right<=status.left||rect.bottom<=status.top};
  });
  if(theme==='polar'&&width===320)await page.screenshot({path:join(out,'search-'+size+'.png')});
  assert.equal(await input.inputValue(),'маяк');
  assert.deepEqual(info,{focus:true,caret:3,visible:true,separate:true},JSON.stringify({theme,size,width,height,info}));
 }
 await page.setViewportSize({width:320,height:240});
 await settle(page);
 await input.press('Escape');
 assert.equal(await input.inputValue(),'');
 await input.fill('маяк');
 const status=form.locator('select'),submit=form.locator('button');
 for(const control of [status,submit]){
  await page.keyboard.press('Tab');
  await settle(page);
  const hits=await control.evaluate(el=>{
   const r=el.getBoundingClientRect();
   return [el===document.activeElement,...[.15,.5,.85].map(y=>el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height*y)))];
  });
  assert.deepEqual(hits,[true,true,true,true],theme+' '+size+' '+control);
  if(control===status)await status.selectOption('completed');
 }
 await submit.press('Enter');
 assert.equal(await input.inputValue(),'маяк');
 assert.equal(await status.inputValue(),'completed');
 assert.equal(await cards.count(),1);
 assert.match(await cards.innerText(),/Южный маяк/);
}

mkdirSync(out,{recursive:true});
const fixture=createQuickAccessFixture({quests:[
 {title:'Южный маяк',status:'completed',description:'',steps:[]},
 {title:'Северный маяк',status:'active',description:'',steps:[]},
 {title:'Гавань',status:'completed',description:'',steps:[]},
]});
try{
 await new Promise((ok,fail)=>fixture.server.once('error',fail).listen(4337,'127.0.0.1',ok));
 for(const size of [24,0]){
  const browser=await chromium.launch({...engine,ignoreDefaultArgs:['--hide-scrollbars'],args:size?['--blink-settings=minimumFontSize=24']:[]});
  try{
   for(const theme of ['polar','coal','atlas']){
    const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true});
    try{
     await check(page,theme,size);
     console.log(theme,size,profiles.length);
    }finally{await page.close()}
   }
  }finally{await browser.close()}
 }
}finally{await fixture.stop()}
