import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createFieldFixture} from './field-fixture.mjs';
import {createApp} from '../server/app.mjs';

const [pkg,mode,...extra]=process.argv.slice(2);
if(!pkg||extra.length||mode&&mode!=='--large-type')throw Error('Usage: node scripts/verify-slot-undo-252.mjs PLAYWRIGHT_PACKAGE [--large-type]');
const {chromium}=createRequire(resolve(pkg))('playwright');
const origin='http://127.0.0.1:4337';
const change=origin+'/api/resources/change';
const store=createFieldFixture();
const server=createApp(store);
const browser=await chromium.launch({channel:'msedge',args:mode?['--blink-settings=minimumFontSize=24']:[]});
const frame=page=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
const hit=el=>{
 const r=el.getBoundingClientRect();
 return el===document.activeElement&&el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
};
const ready=page=>page.locator('#sync-status[data-state=ready]').waitFor();
const slot=(page,route)=>page.locator((route==='play'?'#quick-resource-list':'#magic-slot-balances')+' [data-resource-key="qa-slot-one"]');

function setSlot(current,max){
 const {context,revision}=store.read();
 store.saveCharacterSheet({mutationId:randomUUID(),expectedRevision:revision,characterId:context.characterId,
  sheet:{ruleset:'5e-2014',ancestry:'',className:'Тестовый волшебник',subclass:'',level:5,
   counters:[{id:'qa-slot-one',name:'Ячейки 1 круга',current,max}]}});
}
async function check(profile,route,{empty=false,switchRoute=false,menuOpen=false}={}){
 const [width,height,theme]=profile;
 const page=await browser.newPage({viewport:{width,height},hasTouch:true});
 page.setDefaultTimeout(5000);
 const before=store.read();
 let release;
 try{
  await page.addInitScript(value=>localStorage.setItem('skaz-theme',value),theme);
  await page.goto(origin+'/#'+route);
  await ready(page);
  const group=slot(page,route);
  const button=group.locator('button').nth(empty?0:2);
  await button.focus();
  await frame(page);
  assert.ok(await button.evaluate(hit),'initial focus');
  const gate=new Promise(done=>{release=done});
  await page.route(change,async request=>{await gate;await request.continue()},{times:1});
  const sent=page.waitForRequest(change);
  await page.keyboard.press('Enter');
  await sent;
  const undo=page.locator('#toast.show #undo');
  await undo.waitFor();
  const next=route==='play'?'spells':'play';
  if(switchRoute){
   await page.locator('[data-page='+next+']:visible').first().tap();
   const target=slot(page,next).locator('button').nth(2);
   await target.focus();
   assert.equal(await target.getAttribute('data-counter-delta'),'1');
  }else{
   await page.keyboard.press('Tab');
   assert.ok(await undo.evaluate(hit),'undo during pending write');
  }
  const focused=await page.locator(':focus').elementHandle();
  release();
  await ready(page);
  await frame(page);
  assert.ok(await focused.evaluate(hit),'reply kept focus');
  if(switchRoute){
   await page.keyboard.press('Tab');
   assert.ok(await slot(page,next).locator('button').nth(3).evaluate(hit),'old shortcut retired');
  }else{
   await page.keyboard.press('Shift+Tab');
   const source=empty?group.locator('.tracker-empty'):button;
   assert.ok(await source.evaluate(hit),'return to same slot');
   if(empty)assert.ok(await source.evaluate(el=>el.scrollWidth<=el.clientWidth&&el.scrollHeight<=el.clientHeight));
   await page.keyboard.press('Tab');
   assert.ok(await undo.evaluate(hit));
  }
  if(menuOpen){
   await page.locator('#session-menu-trigger').press('Enter');
   await frame(page);
   assert.ok(await page.locator('#session-menu').evaluate(menu=>menu.open));
   assert.ok(await undo.evaluate(n=>{
    const r=n.getBoundingClientRect();
    return n.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
   }),'open menu covers Undo');
  }
  const reply=page.waitForResponse(change);
  if(switchRoute||menuOpen)await undo.tap();
  else await page.keyboard.press('Enter');
  assert.equal((await reply).status(),200);
  await ready(page);
  await frame(page);
  if(menuOpen)assert.equal(await page.locator('#session-menu').evaluate(menu=>menu.open),false);
  else if(!switchRoute)assert.ok(await button.evaluate(hit),'returned after undo');
  const notice=page.locator('#toast.show > span');
  assert.ok(await notice.evaluate(el=>el.innerText.includes('очеред')&&el.scrollHeight<=el.clientHeight+1&&el.scrollWidth<=el.clientWidth+1),'readable undo status');
  if(empty&&height===212){
   assert.equal(await notice.locator('.undo-short').innerText(),'Отмена в очереди');
   const box=await notice.locator('.undo-short').boundingBox();
   assert.ok(box.height<=54,'at most two lines with 24px text');
   const plus=await group.locator('button').last().boundingBox();
   assert.ok(plus.x+plus.width<=box.x||plus.y+plus.height<=box.y||box.y+box.height<=plus.y);
  }
  const end=store.read();
  assert.equal(end.revision,before.revision+2);
  assert.deepEqual(end.context,before.context);
  assert.deepEqual(end.characterSheet.counters,before.characterSheet.counters);
  console.log(width,height,theme,route,empty?'manual 1/0':switchRoute?'switch':menuOpen?'menu':'keyboard','OK');
 }finally{release?.();await page.close()}
}

async function checkConflict(profile,route){
 const [width,height,theme]=profile;
 const page=await browser.newPage({viewport:{width,height},hasTouch:true});
 page.setDefaultTimeout(5000);
 const before=store.read();
 const remote=route==='play'?'spells':'play';
 try{
  await page.addInitScript(value=>localStorage.setItem('skaz-theme',value),theme);
  await page.goto(origin+'/#'+route);
  await ready(page);
  const group=slot(page,route);
  const button=group.locator('button').nth(2);
  await button.focus();
  await frame(page);
  assert.ok(await button.evaluate(hit),'initial focus');
  const changeByKey=async (p,key='Enter')=>{
   const reply=p.waitForResponse(change);
   await p.keyboard.press(key);
   return (await reply).status();
  };
  assert.equal(await changeByKey(page),200);
  await ready(page);
  const undo=page.locator('#toast.show #undo');
  await undo.waitFor();
  await page.keyboard.press('Tab');
  assert.ok(await undo.evaluate(hit),'first undo');
  const other=await browser.newPage({viewport:{width,height},hasTouch:true});
  try{
    await other.goto(origin+'/#'+remote);
    await ready(other);
    const target=slot(other,remote).locator('button').nth(1);
    await target.focus();assert.equal(await target.getAttribute('data-counter-delta'),'-1');
    assert.equal(await changeByKey(other),200);
    await ready(other);
  }finally{await other.close()}
  await page.bringToFront();
  assert.ok(await undo.evaluate(hit),'undo after second write');
  assert.equal(await changeByKey(page),409);
  await page.locator('#sync-status[data-state=problem]').waitFor();
  await frame(page);
  assert.equal(await undo.count(),0);
  const notice=page.locator('#toast.show');
  assert.match(await notice.innerText(),/Сверить очередь/);
  const readable=await notice.locator('span').evaluate(el=>el.scrollHeight<=el.clientHeight+1);
  assert.ok(readable);
  const menu=page.locator('#session-menu-trigger');
  const a=await menu.boundingBox(),b=await notice.boundingBox();
  assert.ok(a.x+a.width<=b.x||a.y+a.height<=b.y||a.y>=b.y+b.height,'notice clears menu');
  assert.equal(store.read().characterSheet.counters[0].current,1);
  if(route==='spells'){
   assert.ok(await menu.evaluate(hit),'focus on reconciliation menu');
   await page.keyboard.press('Enter');
  }
  else await page.locator('#sync-status').click();
  await page.locator('#resource-review').click();
  await page.locator('#resource-review-accept').click();
  await ready(page);await frame(page);
  assert.equal(store.read().revision,before.revision+2);
  assert.equal(store.read().characterSheet.counters[0].current,1);
  assert.equal(await group.locator('button').nth(1).getAttribute('data-counter-delta'),'1');
  console.log(width,height,route,'stale undo reconciled OK');
 }finally{await page.close()}
}

try{
 await new Promise((ok,fail)=>{server.once('error',fail);server.listen(4337,'127.0.0.1',ok)});
 const profiles=[[320,568,'polar'],[820,1180,'atlas'],[1180,820,'coal'],[1512,982,'polar']];
 setSlot(3,4);
 for(const profile of profiles)for(const route of ['play','spells']){
  await check(profile,route);
  await check(profile,route,{switchRoute:true});
 }
 for(const profile of [...profiles,[540,300,'atlas'],[320,212,'coal']])for(const route of ['spells','play']){
  setSlot(3,4);
  await checkConflict(profile,route);
 }
 for(const profile of [profiles[0],[320,212,'coal']]){
  setSlot(3,4);
  for(const route of ['play','spells'])await check(profile,route,{menuOpen:true});
 }
 setSlot(1,0);
 for(const profile of [...profiles,[320,212,'coal']])await check(profile,'spells',{empty:true});
}finally{
 await browser.close();
 if(server.listening){server.closeAllConnections();await new Promise(ok=>server.close(ok))}
 store.close();
}
