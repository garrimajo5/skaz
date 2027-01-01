import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {createArtLibrary} from '../server/art-library.mjs';
import assert from 'node:assert/strict';
import {undoPoint} from './undo-viewport-252.mjs';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {openStore} from '../server/store.mjs';
import {createApp} from '../server/app.mjs';
import {frame} from './summon-viewport-252.mjs';

const artLibrary=createArtLibrary(JSON.parse(readFileSync(new URL('../catalog/art-manifest.json',import.meta.url),'utf8')),{base:fileURLToPath(new URL('../',import.meta.url))});
const {chromium}=createRequire(resolve(process.argv[2]))('playwright');
const browser=await chromium.launch({
 ...(process.env.SKAZ_QA_ENGINE?{executablePath:process.env.SKAZ_QA_ENGINE}:{channel:'msedge'}),
 ignoreDefaultArgs:['--hide-scrollbars'],
 args:process.argv.includes('--large-type')?['--blink-settings=minimumFontSize=24']:[]
});
const answer=process.argv.includes('--pass')?'pass':process.argv.includes('--fail')?'fail':null;
const numeric=process.argv.includes('--number');
const lost=numeric||Boolean(answer)||process.argv.includes('--lost');
const delayed=lost||process.argv.includes('--delayed');
async function check(width,height,theme){
 const store=openStore(':memory:',{campaignPeople:true,classAdvancement:true,coinWalletWrites:true});
 const server=createApp(store,{classAdvancement:true,artLibrary});
 const page=await browser.newPage({viewport:{width,height},hasTouch:true});
 const l=s=>page.locator(s);
 const tap=async s=>{await l(s).tap();await frame(page)};
 const ready=async()=>{await l('#sync-status[data-state=ready]').waitFor();await frame(page)};
 const nav=async id=>tap('.sidebar nav:visible [data-page='+id+']:visible,.bottomnav:visible [data-page='+id+']:visible');
 const counts=async expected=>assert.deepEqual(await l('[data-turn-remaining]').allTextContents(),expected.split(''));
 const capture=async name=>{
  if(process.env.SKAZ_QA_CAPTURE)await page.screenshot({path:resolve(process.env.SKAZ_QA_CAPTURE,width+'-'+name+'.png')});
 };
 const gate=Promise.withResolvers(),received=Promise.withResolvers();
 const writes=[],errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 page.on('request',req=>{if(req.method()==='POST')writes.push(new URL(req.url()).pathname)});
 page.setDefaultTimeout(4500);
 try{
  store.catalog.installBundled({version:store.catalog.previewBundled().version});
  const command=catalogId=>({characterId:store.read().context.characterId,mutationId:randomUUID(),expectedRevision:store.read().revision,catalogId});
  for(const key of ['magic-missile','ray-of-frost','fire-bolt','resistance','mending']){
   store.setSpell({...command('srd51:2014:spell:'+key),status:'prepared'});
  }
  store.addInventory({...command('srd51:2014:item:potion-of-healing'),quantity:3});
  if(lost){
   const {revision,state}=store.read();
   store.update({mutationId:randomUUID(),expectedRevision:revision,label:'Подготовка',
    state:{...state,concentration:'Сопротивление',concentrationChecks:[],slots:{...state.slots,1:2}}});
  }
  await new Promise((ok,fail)=>server.once('error',fail).listen(4337,'127.0.0.1',ok));
  await page.addInitScript(t=>localStorage.setItem('skaz-theme',t),theme);
  // Deliver every command to the server. Drop only the first successful
  // response for each mutation, including the inverse of the damage.
  const receipts=new Set(),attempts=[];
  const verifiedReplays=count=>{
   assert.equal(receipts.size,count);
   assert.equal(attempts.length,2*count);
   for(let i=0;i<attempts.length;i+=2)assert.equal(attempts[i],attempts[i+1]);
  };
  const pending=()=>l('#sync-status[data-status=resource-pending][data-state=problem]').waitFor();
  const resend=async()=>{
   await tap('#session-menu-trigger');
   await tap('#resource-send');
   await ready();
   await page.keyboard.press('Escape');
   await frame(page);
  };
  if(delayed)await page.route('**/api/resources/change',async route=>{
   const body=route.request().postData();
   const {mutationId}=JSON.parse(body);
   attempts.push(body);
   if(lost&&receipts.has(mutationId))return route.continue();
   const response=await route.fetch();
   received.resolve();
   await gate.promise;
   if(lost&&response.ok()){
    receipts.add(mutationId);
    return route.abort('failed');
   }
   await route.fulfill({response});
  });
  await page.goto('http://127.0.0.1:4337/#hero');
  await ready();
  const start=store.read(),slot=start.state.slots[1];
  await tap('#sheet-edit');
  const number=l('[data-sheet-number=initiative]'),goals=l('#hero-bio-input-goals');
  const next=await number.inputValue()==='14'?'15':'14';
  await number.fill(next);
  await tap('#hero-jump-goals');
  await goals.fill('Защитить мост');
  await goals.evaluate(el=>el.setSelectionRange(9,13,'backward'));
  await nav('play');
  await tap('#play-battle-toggle');
  await counts('1111');
  await capture('turn');
  await tap('[data-play-cast$=":magic-missile"]');
  if(delayed)await Promise.race([received.promise,new Promise((_,reject)=>{
   setTimeout(()=>reject(Error('missing resource response')),5000).unref();
  })]);
  else await ready();
  assert.equal(store.read().state.slots[1],slot-1);
  await tap('#play-turn-action');
  await l('#play-turn-form [name=remaining]').fill('0');
  await tap('#play-turn-form button[type=submit]');
  await counts('1011');
  if(delayed)await page.setViewportSize({width:height,height:width});
  await nav('hero');
  await frame(page);
  if(delayed){
   gate.resolve();
   if(lost){
    await pending();
    await resend();
    verifiedReplays(1);
    assert.equal(store.read().revision,start.revision+1);
   }else await ready();
  }
  await capture('return');
  const visible=await goals.evaluate(el=>{
   const r=el.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;
   return {top:r.top,hit:document.elementFromPoint(x,y)===el};
  });
  assert.ok(visible.hit,JSON.stringify({width,height,visible}));
  assert.equal(await number.inputValue(),next);
  assert.equal(await goals.inputValue(),'Защитить мост');
  assert.deepEqual(await goals.evaluate(el=>[el.selectionStart,el.selectionEnd,el.selectionDirection]),[9,13,'backward']);
  await tap('#hero-jump-goals');
  await page.keyboard.press('Tab');
  await frame(page);
  assert.equal(await page.evaluate(()=>document.activeElement.id),'hero-bio-input-goals');
  await page.keyboard.insertText('замок');
  await tap('#sheet-save');
  await l('#sheet-edit').waitFor();
  await ready();
  assert.equal(store.read().characterBiography.goals,'Защитить замок');
  assert.equal(store.read().state.slots[1],slot-1);
  await nav('play');
  await counts('1011');
  await tap('#play-next-round');
  await counts('1111');
  assert.equal(await l('#play-round-label').textContent(),'2');
  await tap('#play-battle-end');
  await l('#play-battle-toggle').waitFor();
  assert.equal(store.read().state.slots[1],slot-1);
  assert.equal(store.read().revision,start.revision+2);
  const resource='/api/resources/change';
  assert.deepEqual(writes,[resource,...(lost?[resource]:[]),'/api/character-biography']);
  // A visit through a third tab must not resurrect the old scroll position.
  await nav('hero');
  await tap('#sheet-edit');
  assert.equal(await number.inputValue(),next);
  await tap('#hero-jump-goals');
  await goals.fill('Другой черновик');
  await nav('play');
  await nav('inventory');
  await nav('hero');
  const indirectTop=await page.evaluate(()=>window.scrollY);
  await nav('inventory');
  await nav('hero');
  assert.equal(indirectTop,await page.evaluate(()=>window.scrollY));
  assert.equal(await goals.inputValue(),'Другой черновик');
  const charisma=l('[data-sheet-number=cha]');
  for(const via of ['play','spells']){
   await charisma.fill(via==='play'?'17':'16');
   await frame(page);
   const hit=()=>charisma.evaluate(el=>{
    const r=el.getBoundingClientRect();
    return document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)===el;
   });
   assert.ok(await hit(),'before '+via);
   await nav(via);
   if(!process.argv.includes('--fixed-numbers')){
    const view=page.viewportSize();
    await page.setViewportSize({width:view.height,height:view.width});
    await frame(page);
   }
   await nav('hero');
   assert.ok(await hit(),'return from '+via);
   await charisma.tap();
   await frame(page);
   assert.ok(await charisma.evaluate(el=>document.activeElement===el),'touch after '+via);
   assert.equal(await charisma.inputValue(),via==='play'?'17':'16');
  }
  // A manual scroll away from the last number takes precedence.
  await goals.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
  await frame(page);
  await nav('play');
  await nav('hero');
  assert.ok(await goals.evaluate(el=>{
   const r=el.getBoundingClientRect();
   return document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)===el;
  }),'follow manual scroll');
  await tap('#sheet-cancel');
  await l('#sheet-edit').waitFor();
  assert.equal(store.read().revision,start.revision+2);
  assert.equal(store.read().characterBiography.goals,'Защитить замок');
  if(lost){
   // Exhaust the last slot and reload after commit but before the receipt.
   await nav('play');
   await tap('[data-play-cast$=":magic-missile"]');
   await pending();
   assert.equal(store.read().state.slots[1],0);
   await page.reload();
   await ready();
   verifiedReplays(2);
   const end=store.read();
   assert.equal(end.revision,start.revision+3);
   assert.equal(end.state.slots[1],0);
   assert.deepEqual(end.context,start.context);
   await nav('hero');
   await tap('#sheet-edit');
   assert.equal(await number.inputValue(),next);
   assert.equal(await goals.inputValue(),'Защитить замок');
   await tap('#hero-jump-goals');
   await goals.fill('Держать ворота');
   if(numeric){
    await tap('#hero-jump-stats');
    await number.fill('16');
   }
   await nav('play');
   await tap('#workspace-health');
   await tap('#hp-damage');
   await l('#hp-value').fill('3');
   await l('#hp-value').press('Enter');
   await pending();
   assert.equal(store.read().state.hp,start.state.hp-3);
   assert.equal(store.read().state.concentrationChecks.length,1);
   await nav('hero');
   await capture('damage');
   const visibleLine=()=>numeric?number.evaluate(field=>{
    const rect=field.getBoundingClientRect();
    const y=rect.top+rect.height/2;
    return {top:rect.top,visible:[rect.left+2,rect.right-2].every(x=>document.elementFromPoint(x,y)===field)};
   }):goals.evaluate(field=>{
    const rect=field.getBoundingClientRect(),style=getComputedStyle(field);
    const top=rect.top+parseFloat(style.paddingTop)+parseFloat(style.borderTopWidth)-field.scrollTop;
    const bottom=top+parseFloat(style.lineHeight),x=rect.left+30;
    return {top,bottom,visible:[top+1,bottom-1].every(y=>document.elementFromPoint(x,y)===field)};
   });
   const firstLine=await visibleLine();
   assert.ok(firstLine.visible,JSON.stringify({width,height,firstLine}));
   if(answer){
    await tap('[data-concentration-answer='+answer+']');
    assert.equal(await page.evaluate(()=>document.activeElement.id),numeric?'hero-jump-stats':'hero-jump-goals');
   }else{
    const point=await undoPoint(page);
    await page.touchscreen.tap(point.x,point.y);
    await frame(page);
   }
   await pending();
   const expectedHp=answer?start.state.hp-3:start.state.hp;
   assert.equal(store.read().state.hp,expectedHp);
   await resend();
   await capture(answer||'undone');
   const after=await visibleLine();
   assert.ok(after.visible,JSON.stringify({width,height,after}));
   verifiedReplays(4);
   const damage=JSON.parse(attempts[4]),operation=JSON.parse(attempts[6]);
   assert.equal(damage.resource.operation,'damage');
   assert.equal(operation.resource.operation,answer||'restore');
   if(!answer)assert.equal(operation.targetMutationId,damage.mutationId);
   assert.equal(store.read().revision,start.revision+5);
   assert.equal(store.read().state.concentration,answer==='fail'?null:start.state.concentration);
   assert.deepEqual(store.read().state.concentrationChecks,[]);
   assert.equal(await l('[data-concentration-answer]:visible').count(),0);
   assert.equal(store.read().state.slots[1],0);
   assert.equal(await goals.inputValue(),'Держать ворота');
   if(numeric)assert.equal(await number.inputValue(),'16');
   await tap('#sheet-cancel');
   await l('#sheet-edit').waitFor();
   const final=store.read();
   assert.deepEqual(final.context,start.context);
   assert.equal(final.sessionNumber,start.sessionNumber);
   assert.deepEqual(final.session,start.session);
   assert.equal(final.characterBiography.goals,'Защитить замок');
   assert.equal(final.state.hp,expectedHp);
   assert.equal(final.revision,start.revision+5);
   assert.equal(writes.length,9);
  }
  assert.deepEqual(errors,[]);
  console.log(width,height,theme,{delayed,lost,answer,numeric},'turn, draft selection, round and indirect return OK');
 }finally{
  gate.resolve();
  await page.close();
  if(server.listening){server.closeAllConnections();await new Promise(ok=>server.close(ok))}
  store.close();
 }
}
try{
 if(lost)await check(300,520,'coal');
 for(const args of [[320,568,'coal'],[390,844,'polar'],[1512,982,'polar'],[820,1180,'atlas'],[1180,820,'polar']])await check(...args);
}finally{await browser.close()}
