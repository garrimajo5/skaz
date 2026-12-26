import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';

const [pkg,mode]=process.argv.slice(2);
if(!pkg||mode&&mode!=='--large-type')throw Error('Usage: node scripts/verify-counter-price-252.mjs PLAYWRIGHT_PACKAGE [--large-type]');
const {chromium}=createRequire(resolve(pkg))('playwright');
const wizardCounters=[
 {id:'slot-first-111',name:'Ячейки первого круга',current:3,max:4},
 {id:'slot-rare-222',name:'Дополнительная магическая энергия зачарованного предмета',current:2,max:3},
 {id:'slot-long-333',name:'ЗарядыВолшебногоПосохаИзобретателяАрхимага',current:1,max:10}
];
const fixture=createQuickAccessFixture({wizardBook:true,wizardCounters});
const origin='http://127.0.0.1:4337';
const read=async()=>await (await fetch(origin+'/api/workspace')).json();
const frame=p=>p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
const browser=await chromium.launch({channel:'msedge',ignoreDefaultArgs:['--hide-scrollbars'],args:mode?['--blink-settings=minimumFontSize=24']:[]});
async function check(width,height,theme,touch){
 const page=await browser.newPage({viewport:{width,height},hasTouch:true});
 page.setDefaultTimeout(5000);
 const activate=b=>touch?b.tap():b.press('Enter');
 try{
  await page.addInitScript(t=>localStorage.setItem('skaz-theme',t),theme);
  await page.goto(origin+'/#play');
  const ready=()=>page.locator('#sync-status[data-state=ready]').waitFor();
  await ready();
  const cast=page.locator('[data-play-cast$=":magic-missile"]');
  const form=page.locator('#play-cast-form');
  const submit=form.locator('button[type=submit]');
  const price=form.locator('#cast-counter-price');
  const before=await read();
  await activate(cast);
  await form.waitFor();
  await page.evaluate(()=>document.fonts.ready);
  const positions=()=>form.evaluate(f=>[...f.querySelectorAll('button')].map(b=>{
   const r=b.getBoundingClientRect();
   return [r.x,r.y-f.getBoundingClientRect().y,r.width,r.height];
  }));
  const start=await positions();
  for(const [index,circle] of [[2,9],[1,7]]){
   await activate(form.locator('[data-cast-counter]').nth(index));
   await activate(form.locator('[data-cast-circle="'+circle+'"]'));
   await frame(page);
   assert.deepEqual(await positions(),start,'choice moved controls');
   assert.equal(await price.textContent(),wizardCounters[index].name+'\n−1 · '+circle+'\u00a0круг');
  }
  await submit.focus();
  for(const size of [{width,height},{width:height,height:width},{width,height}]){
   await page.setViewportSize(size);await frame(page);
   const geometry=await submit.evaluate(b=>{
    const f=b.form,d=f.closest('dialog'),r=b.getBoundingClientRect();
    const output=f.querySelector('output'),p=output.getBoundingClientRect(),box=d.getBoundingClientRect();
    const close=d.querySelector('.dialog-close').getBoundingClientRect();
    const range=document.createRange();
    range.selectNodeContents(output);
    const covered=[...range.getClientRects()].some(t=>t.width>0&&t.left<close.right&&t.right>close.left&&t.top<close.bottom&&t.bottom>close.top);
    return {covered,focus:b===document.activeElement,hit:b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)),
     overflow:d.scrollWidth-d.clientWidth,price:p.top,top:box.top,end:r.bottom,bottom:box.bottom};
   });
   assert.ok(!geometry.covered&&geometry.hit&&geometry.focus&&geometry.overflow<=1&&geometry.end<=geometry.bottom+1&&geometry.price>=geometry.top-1,JSON.stringify({size,geometry}));
  }
  await page.keyboard.press('Escape');
  await frame(page);
  assert.ok(await cast.evaluate(b=>b===document.activeElement),'return to cast');
  assert.equal((await read()).revision,before.revision);
  await activate(cast);
  assert.equal(await price.textContent(),wizardCounters[0].name+'\n−1 · 1\u00a0круг');
  await activate(form.locator('[data-cast-counter]').nth(1));
  await activate(form.locator('[data-cast-circle="7"]'));
  const saved=page.waitForResponse(r=>r.url()===origin+'/api/resources/change');
  await activate(submit);
  assert.equal((await saved).status(),200);
  await ready();
  const after=await read();
  assert.equal(after.revision,before.revision+1);
  assert.deepEqual(after.characterSheet.counters.map(c=>c.current),[3,1,1]);
  assert.deepEqual(after.state.slots,before.state.slots);
  const restored=page.waitForResponse(r=>r.url()===origin+'/api/resources/change');
  await activate(page.locator('#toast.show #undo'));
  assert.equal((await restored).status(),200);
  await ready();
  assert.deepEqual((await read()).characterSheet.counters,before.characterSheet.counters);
  console.log(width,height,theme,touch?'tap':'Enter','OK');
 }finally{await page.close()}
}
try{
 await new Promise((ok,fail)=>fixture.server.once('error',fail).listen(4337,'127.0.0.1',ok));
 for(const [w,h,theme] of [[320,568,'polar'],[390,844,'coal'],[430,844,'atlas'],[568,320,'atlas'],[744,1133,'coal'],[1180,820,'polar'],[1512,982,'polar']]){
  for(const touch of [false,true])await check(w,h,theme,touch);
 }
}finally{await browser.close();if(fixture.server.listening)await fixture.stop()}
