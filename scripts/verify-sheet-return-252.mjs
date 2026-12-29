import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {openStore} from '../server/store.mjs';
import {createApp} from '../server/app.mjs';

const [pkg,mode,...extra]=process.argv.slice(2);
if(!pkg||extra.length||mode&&mode!=='--large-type')throw Error('Usage: node scripts/verify-sheet-return-252.mjs PLAYWRIGHT_PACKAGE [--large-type]');
const {chromium}=createRequire(resolve(pkg))('playwright');
const origin='http://127.0.0.1:4337';
const store=openStore(':memory:',{campaignPeople:true,classAdvancement:true,coinWalletWrites:true});
const server=createApp(store,{classAdvancement:true});
const browser=await chromium.launch({channel:'msedge',args:mode?['--blink-settings=minimumFontSize=24']:[]});
const frame=page=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
const hit=el=>{
 const r=el.getBoundingClientRect();
 return el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
};
const ready=page=>page.locator('#sync-status[data-state=ready]').waitFor();
async function checkSheetInsets(theme,sizes){
 const page=await browser.newPage({hasTouch:true});
 const start=store.read().revision;
 try{
  const session=await page.context().newCDPSession(page);
  await page.addInitScript(value=>localStorage.setItem('skaz-theme',value),theme);
  await page.goto(origin+'/#hero');await ready(page);
  const buttons=page.locator('.hero-toolbar [data-hero-section]');
  await buttons.first().waitFor();
  assert.equal(await buttons.count(),9);
  for(const [width,height] of sizes){
   await page.setViewportSize({width,height});
   await page.evaluate(()=>scrollTo(0,document.documentElement.scrollHeight));await frame(page);
   for(const insets of [{top:32,bottom:28},{left:44},{right:44}]){
    await session.send('Emulation.setSafeAreaInsetsOverride',{insets});await frame(page);
    for(const button of await buttons.all()){
     await button.press('Enter');await frame(page);
     const state=await button.evaluate(b=>{
      const target=document.getElementById(b.getAttribute('aria-controls'));
      const heading=document.activeElement;
      const bounds=el=>{
       const r=el.getBoundingClientRect();
       return {left:r.left,top:r.top,right:innerWidth-r.right,bottom:innerHeight-r.bottom,
        hit:el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2))};
      };
      return {id:b.id,focused:target.contains(heading)&&heading.matches('h2'),
       controls:[bounds(b),bounds(document.getElementById('advance-class')),bounds(heading)]};
     });
     assert.ok(state.focused&&state.controls.every(c=>c.hit&&
      Object.entries(insets).every(([edge,n])=>c[edge]>=n-1)),JSON.stringify({theme,width,height,insets,state}));
    }
   }
  }
  assert.equal(store.read().revision,start);
  console.log(theme,sizes.length*3*9,'sheet insets OK');
 }finally{await page.close()}
}
async function check(theme,wrapped,manual){
 const page=await browser.newPage({viewport:{width:820,height:1180},hasTouch:true});
 page.setDefaultTimeout(5000);
 const start=store.read();
 try{
  await page.addInitScript(value=>localStorage.setItem('skaz-theme',value),theme);
  await page.goto(origin+'/#hero');await ready(page);
  const jump=page.locator('#hero-jump-backstory'),field=page.locator('#hero-bio-input-backstory');
  await jump.press('Enter');
  await page.locator('#hero-bio-edit-backstory').press('Enter');
  const text=wrapped
   ?'Оставив дозорного на холме, путники прошли мимо большой башни, а потом поднялись к воротам. '.repeat(20)
   :Array.from({length:24},(_,i)=>i===9?'Синий маяк':('Строка '+(i+1))).join('\n');
  await field.fill(text);
  await field.press('Control+Home');
  for(let i=0;i<9;i++)await field.press('ArrowDown');
  for(let i=0;i<4;i++)await field.press('ArrowRight');
  if(manual)await field.evaluate(n=>n.scrollTop=0);
  await frame(page);
  const cursor=()=>field.evaluate(n=>[n.value,n.selectionStart,n.selectionEnd,n.selectionDirection]);
  const initial=await cursor();
  if(!wrapped)assert.equal(initial[1],text.indexOf('Синий маяк')+4);
  for(const [width,height] of [[390,288],[320,240],[568,212],[700,212],[1180,820],[820,1180]]){
   await page.locator(':is(.sidebar nav,.bottomnav) button[data-page=campaign]:visible').first().click();
   const back=page.locator('.play-heading [data-campaign-action=return-game]');
   await back.waitFor();
   await page.setViewportSize({width,height});await frame(page);
   await back.click();await field.waitFor();await frame(page);
   assert.deepEqual(await cursor(),initial);
   assert.ok(await jump.evaluate(hit),'backstory '+width);
   assert.ok(await page.locator('#advance-class').evaluate(hit),'level '+width);
   const top=await field.evaluate(n=>n.scrollTop);
   if(manual){
    assert.equal(top,0,'keep manual scroll '+width);
    continue;
   }
   await field.evaluate(n=>n.focus({preventScroll:true}));await frame(page);
   await field.press('ArrowRight');await frame(page);
   const shift=await field.evaluate(n=>n.scrollTop)-top;
   assert.ok(Math.abs(shift)<4,'first key moved text at '+width+' by '+shift);
   await field.press('ArrowLeft');await frame(page);
  }
  assert.equal(store.read().revision,start.revision);
  console.log(theme,wrapped?'wrap':'line',manual?'manual':'caret','OK');
 }finally{await page.close()}
}
try{
 await new Promise((ok,fail)=>{server.once('error',fail);server.listen(4337,'127.0.0.1',ok)});
 await check('polar',false,false);
 await check('atlas',true,false);
 await check('coal',true,true);
 if(process.env.SKAZ_QA_SHEET_INSETS==='1'){
  await checkSheetInsets('polar',[[320,568],[568,320],[1180,820]]);
  await checkSheetInsets('atlas',[[390,844],[844,390],[820,1180]]);
  await checkSheetInsets('coal',[[744,1133],[1133,744]]);
 }
}finally{
 await browser.close();
 if(server.listening){server.closeAllConnections();await new Promise(ok=>server.close(ok))}
 store.close();
}
