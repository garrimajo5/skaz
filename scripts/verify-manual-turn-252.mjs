import assert from 'node:assert/strict';
import {frame,resizeVisibleArea} from './summon-viewport-252.mjs';
import {holdEnter} from './hold-enter-252.mjs';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';

const [pkg,mode,...extra]=process.argv.slice(2);
if(!pkg||extra.length||mode&&mode!=='--large-type')throw Error('Usage: node scripts/verify-manual-turn-252.mjs PLAYWRIGHT_PACKAGE [--large-type]');
const {chromium}=createRequire(resolve(pkg))('playwright');
const origin='http://127.0.0.1:4337';
const browser=await chromium.launch({
 ...(process.env.SKAZ_QA_ENGINE?{executablePath:process.env.SKAZ_QA_ENGINE}:{channel:'msedge'}),
 ignoreDefaultArgs:['--hide-scrollbars'],
 args:mode?['--blink-settings=minimumFontSize=24']:[]});

async function verifyCounterLabels(page){
 const reaction=page.locator('#play-turn-reaction');
 await reaction.tap();
 const form=page.locator('#play-turn-form');
 const remaining=form.locator('[name=remaining]');
 await remaining.fill('2');
 for(const [width,height,visible,offset] of [[320,568,220,4],[568,320,165,25],[820,1180,335,0],[1180,820,245,30],[320,568,220,0]]){
  await page.setViewportSize({width,height});
  await resizeVisibleArea(page,visible,offset);
  for(const [key,name] of [['','remaining'],['Tab','maximum'],['Tab',''],['Shift+Tab','maximum'],['Shift+Tab','remaining']]){
   if(key)await page.keyboard.press(key);
   await frame(page);
   const target=form.locator(name?'[name='+name+']':'button[type=submit]');
   const state=await target.evaluate(el=>{
    const v=visualViewport,box=el.getBoundingClientRect();
    const label=el.closest('label')?.getBoundingClientRect();
    const top=label?.top??box.top;
    return {focus:el===document.activeElement,top:top-v.offsetTop,bottom:v.offsetTop+v.height-box.bottom,
     hit:el.contains(document.elementFromPoint(box.x+box.width/2,box.y+box.height/2))};
   });
   assert.ok(state.focus&&state.hit&&state.top>=0&&state.bottom>=0,JSON.stringify({width,key,name,state}));
  }
  assert.equal(await remaining.inputValue(),'2');
 }
 await resizeVisibleArea(page,null,null);
 await page.keyboard.press('Escape');
 await form.waitFor({state:'hidden'});
 assert.ok(await reaction.evaluate(el=>el===document.activeElement));
}


async function play(width,height,theme){
 const fixture=createQuickAccessFixture();
 const page=await browser.newPage({viewport:{width,height},hasTouch:true});
 page.setDefaultTimeout(5000);
 const l=selector=>page.locator(selector);
 const read=async()=> (await fetch(origin+'/api/workspace')).json();
 const ready=()=>l('#sync-status[data-state=ready]').waitFor();
 const tap=async button=>{
  await button.evaluate(b=>b.scrollIntoView({block:'center',behavior:'instant'}));
  await button.tap();
 };
 const counts=async(action,reaction)=>{
  assert.deepEqual(await l('[data-turn-remaining]').allTextContents(),['1',String(action),'1',String(reaction)]);
  const marks=await l('[data-play-turn-counter]').evaluateAll(buttons=>buttons.map(button=>{
   const icon=button.querySelector('[data-ui-icon]');
   return !button.disabled && getComputedStyle(icon,'::after').content!=='none';
  }));
  assert.deepEqual(marks,[false,action===0,false,reaction===0]);
 };
 const mark=async kind=>{
  await tap(l('#play-turn-'+kind));
  await l('#play-turn-form [name=remaining]').fill('0');
  await tap(l('#play-turn-form button[type=submit]'));
 };
 const cast=async id=>{
  await tap(l('[data-play-cast$=":'+id+'"]'));
  await ready();
 };
 try{
  await new Promise((ok,fail)=>fixture.server.once('error',fail).listen(4337,'127.0.0.1',ok));
  const before=await read();
  await page.addInitScript(value=>localStorage.setItem('skaz-theme',value),theme);
  await page.goto(origin+'/#play');
  await ready();
  await l('[data-play-cast]').first().waitFor();
  assert.equal(await l('body').getAttribute('data-theme'),theme);
  const measure=()=>l('.play-turn-counts').evaluate(group=>{
   const note=document.getElementById(group.getAttribute('aria-describedby'));
   const r=note.getBoundingClientRect();
   const buttons=[...group.querySelectorAll('button')].map(b=>{
    const rect=b.getBoundingClientRect(),range=document.createRange();
    range.selectNodeContents(b.querySelector('.play-turn-caption'));
    const text=range.getBoundingClientRect();
    if(Math.min(text.left-rect.left,rect.right-text.right)<3.9)throw Error('caption too close: '+b.id);
    if(!(rect.bottom<=r.top||rect.top>=r.bottom))throw Error('overlap: '+b.id);
    return [rect.left,rect.top+scrollY,rect.width,rect.height];
   });
   if(!note.innerText.includes('вручную')||!r.height||r.left<0||r.right>document.documentElement.clientWidth+1||
    note.scrollWidth>note.clientWidth+1)throw Error('manual guidance clipped');
   return buttons;
  });
  const start=await measure();
  await tap(l('#play-battle-toggle'));
  assert.deepEqual(await measure(),start,'entering combat moved counters');
  if(width===320){await verifyCounterLabels(page);await counts(1,1)}
  await cast('magic-missile');
  await counts(1,1);
  assert.equal((await read()).state.slots[1],2);
  const counter=l('#play-turn-action');
  const form=l('#play-turn-form');
  for(const [selector,value] of [['[name=remaining]',2],['[name=maximum]',3],['button[type=submit]',1]]){
   await holdEnter(page,counter,async()=>assert.ok(await form.isVisible(),'held opener must not submit'));
   await form.locator('[name=remaining]').fill(String(value));
   await holdEnter(page,form.locator(selector),async()=>assert.ok(!(await form.isVisible()),'held save must not reopen'));
   assert.ok(await counter.evaluate(b=>document.activeElement===b),'focus returns to counter');
   await counts(value,1);
  }
  await mark('action');
  await counts(0,1);
  await tap(page.getByRole('button',{name:'Реакция',exact:true}));
  await cast('shield');
  await counts(0,1);
  assert.equal((await read()).state.slots[1],1);
  await mark('reaction');
  await counts(0,0);
  await l('#toast.show #undo').tap();
  await ready();
  await counts(0,0);
  await page.reload();
  await ready();
  await l('#play-next-round').waitFor();
  await counts(0,0);
  await tap(l('#play-next-round'));
  await counts(1,1);
  assert.equal(await l('#play-round-label').textContent(),'2');
  const end=await read();
  assert.deepEqual(end.state.slots,{...before.state.slots,1:2});
  assert.equal(end.revision,before.revision+3);
  assert.deepEqual(end.context,before.context);
  console.log(width,height,theme,'OK');
 }finally{
  await page.close();
  if(fixture.server.listening)await fixture.stop();
 }
}

try{
 for(const [w,h] of [[320,568],[390,844],[740,320],[820,1180],[1180,820],[1512,982]]){
  for(const theme of ['polar','coal','atlas'])await play(w,h,theme);
 }
}finally{await browser.close()}
