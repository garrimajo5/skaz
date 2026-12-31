import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';

const [pkg,mode,...extra]=process.argv.slice(2);
if(!pkg||extra.length||mode&&mode!=='--large-type')throw Error('Usage: node scripts/verify-hero-jumps-252.mjs PLAYWRIGHT_PACKAGE_JSON [--large-type]');
const {chromium}=createRequire(resolve(pkg))('playwright');
const origin='http://127.0.0.1:4337';
const settle=p=>p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(r)))));

async function check(browser,width,height,theme){
 const p=await browser.newPage({viewport:{width,height},hasTouch:true});
 p.setDefaultTimeout(5000);
 const writes=[],errors=[];
 p.on('request',req=>{if(req.method()==='POST')writes.push(req.url())});
 p.on('pageerror',err=>errors.push(err.message));
 try{
  await p.addInitScript(t=>localStorage.setItem('skaz-theme',t),theme);
  await p.goto(origin+'/#hero');
  await p.locator('#hero-jump-stats').waitFor();
  await p.evaluate(()=>document.fonts.ready);
  const rotate=async landscape=>{
   await p.setViewportSize(landscape?{width:height,height:width}:{width,height});
   await settle(p);
  };
  const ids=await p.locator('[data-hero-section]').evaluateAll(els=>els.map(e=>e.dataset.heroSection));
  assert.equal(new Set(ids).size,9);
  for(const id of ids){
   const jump=p.locator('#hero-jump-'+id);
   await jump.press('Enter');await settle(p);
   for(const step of ['jump','landscape','return']){
    if(step!=='jump')await rotate(step==='landscape');
    const result=await p.locator('#hero-'+id+'-heading').evaluate(head=>{
     const edit=document.getElementById('sheet-edit');
     const hit=el=>{
      const r=el.getBoundingClientRect();
      return [r.top+1,r.y+r.height/2,r.bottom-1].every(y=>
       el.contains(document.elementFromPoint(r.x+r.width/2,y)));
     };
     return {focus:head===document.activeElement,heading:hit(head),edit:hit(edit)};
    });
    assert.deepEqual(result,{focus:true,heading:true,edit:true},JSON.stringify({width,height,id,step,result}));
   }
  }
  await p.locator('#hero-jump-allies').press('Enter');await settle(p);
  await rotate(true);await rotate(false);
  await p.locator('#sheet-edit').press('Enter');
  assert.equal(await p.locator('.hero-biography textarea').count(),8);
  await p.locator('#hero-jump-allies').press('Enter');
  await p.keyboard.press('Tab');
  const input=p.locator('#hero-bio-input-allies');
  assert.ok(await input.evaluate(b=>b===document.activeElement));
  const draft='Орден Серого моста';
  await input.fill(draft);
  await input.evaluate(el=>el.setSelectionRange(6,12));
  await rotate(true);await rotate(false);
  assert.deepEqual(await input.evaluate(el=>[document.activeElement===el,el.value,el.selectionStart,el.selectionEnd]),[true,draft,6,12]);
  await p.locator('#sheet-cancel').tap();
  await input.waitFor({state:'detached'});
  // A reader who scrolled away should not be pulled back on resize.
  const stats=p.locator('#hero-stats-heading');
  await p.locator('#hero-jump-stats').press('Enter');await settle(p);
  await p.evaluate(()=>scrollTo(0,document.documentElement.scrollHeight));await settle(p);
  // The wide header moves down on rotation. Content starts below the sticky toolbar.
  const away=()=>stats.evaluate(h=>[h===document.activeElement,
   scrollY>0&&h.getBoundingClientRect().bottom<=document.querySelector('.hero-toolbar').getBoundingClientRect().bottom]);
  assert.deepEqual(await away(),[true,true]);
  await rotate(true);
  assert.deepEqual(await away(),[true,true]);
  assert.deepEqual(writes,[]);
  assert.deepEqual(errors,[]);
  console.log(width,height,theme,mode||'normal','9 jumps, selection and cancel OK');
 }finally{await p.close()}
}

const fixture=createQuickAccessFixture();
const browser=await chromium.launch({...(process.env.SKAZ_QA_ENGINE?{executablePath:process.env.SKAZ_QA_ENGINE}:{channel:'msedge'}),
 ignoreDefaultArgs:['--hide-scrollbars'],args:mode?['--blink-settings=minimumFontSize=24']:[]});
try{
 await new Promise((ok,fail)=>fixture.server.once('error',fail).listen(4337,'127.0.0.1',ok));
 for(const [w,h,t] of [[320,568,'polar'],[390,844,'coal'],[744,1133,'atlas'],[820,1180,'polar'],[982,1512,'coal']]){
  await check(browser,w,h,t);
 }
}finally{
 await browser.close();
 if(fixture.server.listening)await fixture.stop();
}
