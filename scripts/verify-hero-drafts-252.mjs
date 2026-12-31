import {overlayKeyboard} from './hero-keyboard-252.mjs';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';

const [pkg,mode,...extra]=process.argv.slice(2);
if(!pkg||extra.length||mode&&mode!=='--large-type')throw Error('Usage: node scripts/verify-hero-drafts-252.mjs PLAYWRIGHT_PACKAGE_JSON [--large-type]');
const {chromium}=createRequire(resolve(pkg))('playwright');
const origin='http://127.0.0.1:4337';
const settle=p=>p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(r)))));

const read=async()=>{
 const response=await fetch(origin+'/api/workspace');
 assert.equal(response.status,200);
 return response.json();
};

// A locator tap could silently scroll a covered control back into view.
async function tapVisible(page,button){
 const point=await button.evaluate(el=>{
  const r=el.getBoundingClientRect();
  const x=r.left+r.width/2,y=r.top+r.height/2;
  const hit=[r.top+1,y,r.bottom-1].every(row=>el.contains(document.elementFromPoint(x,row)));
  return {x,y,id:el.id,hit};
 });
 assert.ok(point.hit,JSON.stringify({viewport:page.viewportSize(),point}));
 await page.touchscreen.tap(point.x,point.y);
}

async function saveWhileReading(page,save,other,jump,same=false){
 const release=Promise.withResolvers();
 const committed=Promise.withResolvers();
 await page.route(origin+'/api/character-biography',async route=>{
  try{
   const response=await route.fetch({timeout:5000});
   committed.resolve(response.status());
   await release.promise;
   await route.fulfill({response});
  }catch(e){committed.reject(e);throw e}
 },{times:1});
 let timer,before,original;
 const input=page.locator('#hero-bio-input-'+other);
 const pos=()=>input.evaluate(el=>{
  const r=el.getBoundingClientRect();
  return [document.activeElement===el,el.value,el.selectionStart,el.selectionEnd,el.selectionDirection,el.scrollTop,Math.round(r.top)];
 });
 try{
  await tapVisible(page,save);
  const timeout=new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('missing save')),6000)});
  assert.equal(await Promise.race([committed.promise,timeout]),200);
  await jump(other);
  await input.tap();
  await overlayKeyboard(page,true);
  await input.press('Control+End');
  await input.press('Shift+ArrowLeft');
  await settle(page);
  original=await input.inputValue();
  await page.keyboard.type('X');
  await input.press('Control+z');
  assert.equal(await input.inputValue(),original);
  await input.press('Control+y');
  assert.equal(await input.inputValue(),original.slice(0,-1)+'X');
  await input.press('Shift+ArrowLeft');
  await settle(page);
  before=await pos();
  assert.ok(before[0]);
  const end=before[1].length;
  assert.deepEqual(before.slice(2,5),[end-1,end,'backward']);
  assert.ok(before[5]>0,'reading a scrolled draft');
 }finally{clearTimeout(timer);release.resolve()}
 if(same)await page.locator('#hero-block-'+other+' [role=status]').waitFor();
 else await save.waitFor({state:'detached'});
 await settle(page);
 const after=await pos();
 assert.deepEqual(after,before);
 await input.press('Control+z');
 assert.equal(await input.inputValue(),original,'undo after save');
 await input.press('Control+y');
 assert.equal(await input.inputValue(),before[1],'redo after save');
 await input.press('Control+z');
 assert.equal(await input.inputValue(),original);
 await overlayKeyboard(page,false);
 if(same){
  await jump(other);
  await tapVisible(page,page.locator('#sheet-cancel'));
 }
}

async function check(browser,width,height,theme){
 const p=await browser.newPage({viewport:{width,height},hasTouch:true,isMobile:true,deviceScaleFactor:2});
 p.setDefaultTimeout(5000);
 const writes=[],errors=[];
 p.on('request',req=>{if(req.method()==='POST')writes.push(req.url())});
 p.on('pageerror',err=>errors.push(err.message));
 try{
  await p.addInitScript(t=>localStorage.setItem('skaz-theme',t),theme);
  await p.goto(origin+'/#hero');
  await p.locator('#hero-jump-stats').waitFor();
  await p.evaluate(()=>document.fonts.ready);
  const fields=await p.locator('[data-hero-section]').evaluateAll(els=>els.map(e=>e.dataset.heroSection).filter(id=>id!=='stats'));
  assert.equal(fields.length,8);
  assert.equal(new Set(fields).size,8);
  const jump=async id=>{
   await p.locator('#hero-jump-'+id).tap();await settle(p);
   for(const size of [{width:height,height:width},{width,height}]){
    await p.setViewportSize(size);await settle(p);
    assert.ok(await p.locator('#hero-'+id+'-heading').evaluate(el=>el===document.activeElement),id);
   }
  };
  const order=width===390||width===820?fields:fields.slice().reverse();
  const draft=id=>((id===order.at(-1)||id===order[2+Number(Boolean(mode))])?'По дороге к маяку.\n'.repeat(30):'')+'Запись '+width+' '+id;
  const displayed=id=>p.locator('#hero-block-'+id+' .hero-biography-value').textContent();
  const original=new Map();
  for(const id of fields)original.set(id,await displayed(id));
  const input=id=>p.locator('#hero-bio-input-'+id);
  const before=await read();
  // Large text may push the toolbar below the first fold on a short phone.
  await p.locator('#sheet-edit').scrollIntoViewIfNeeded();
  await settle(p);
  await tapVisible(p,p.locator('#sheet-edit'));
  for(const id of fields){
   await jump(id);
   await input(id).fill(draft(id));
  }
  assert.deepEqual(writes,[]);
  assert.equal((await read()).revision,before.revision);
  const expected={...before.characterBiography};
  let saved=0;
  await tapVisible(p,p.locator('#sheet-cancel'));
  for(const id of fields)assert.equal(await displayed(id),original.get(id));
  for(const [index,id] of order.entries()){
   await tapVisible(p,p.locator('#sheet-edit'));
   await jump(id);await input(id).fill(draft(id));
   const save=index%2===Number(Boolean(mode));
   // The first save already submitted the last field as a sibling.
   const changed=expected[id]!==draft(id).trim();
   const action=p.locator(save?'#sheet-save':'#sheet-cancel');
   if(save&&saved<2){
    const other=saved? id:order.at(-1);
    if(other!==id)await input(other).fill(draft(other));
    await saveWhileReading(p,action,other,jump,true);
    expected[other]=draft(other).trim();
   }else await tapVisible(p,action);
   await input(id).waitFor({state:'detached'});
   if(save&&changed){expected[id]=draft(id).trim();saved++}
   const state=await read();
   assert.equal(state.revision,before.revision+saved);
   assert.deepEqual(state.characterBiography,expected);
   assert.equal(writes.length,saved);
  }
  await p.reload();
  await p.locator('#hero-jump-stats').waitFor();
  for(const id of fields){
   assert.equal(await displayed(id),expected[id]||original.get(id));
  }
  assert.deepEqual(writes,Array(mode?3:4).fill(origin+'/api/character-biography'));
  assert.deepEqual(errors,[]);
  console.log(width,height,theme,mode||'normal','8 drafts, undo/redo across 2 replies, changed saves only, 4 draft cancellations OK');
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
