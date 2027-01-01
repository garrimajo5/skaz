import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';

const [pkg,mode,...extra]=process.argv.slice(2);
if(!pkg||extra.length||mode&&!['--large-type','--draft','--queued','--queued-large','--ime','--ime-large'].includes(mode))throw Error('Usage: node scripts/verify-magic-keys-252.mjs PLAYWRIGHT_PACKAGE [--large-type|--draft|--queued|--queued-large|--ime|--ime-large]');
const ime=mode==='--ime'||mode==='--ime-large';
const {chromium}=createRequire(resolve(pkg))('playwright');
const origin='http://127.0.0.1:4337';
const change=origin+'/api/resources/change';
const frame=p=>p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));

async function check(browser,width,height,theme){
 const wizardCounters=[4,3,3,3,3,2,2,1,1].map((max,i)=>({
  name:'Ячейки '+(i+1)+' круга',id:'manual-level-'+(i+1),current:i===6?0:max,max
 }));
 const game=createQuickAccessFixture({wizardBook:true,wizardCounters});
 const p=await browser.newPage({viewport:{width,height},hasTouch:true});
 const commands=[],errors=[];
 p.setDefaultTimeout(6000);
 try{
  await new Promise((ok,fail)=>game.server.once('error',fail).listen(4337,'127.0.0.1',ok));
  await p.addInitScript(([url,t])=>{if(location.origin===url)localStorage.setItem('skaz-theme',t)},[origin,theme]);
  p.on('pageerror',err=>errors.push(err.message));
  p.on('request',req=>{if(req.url()===change)commands.push(req.postDataJSON())});
  const ready=()=>p.locator('#sync-status[data-state=ready]').waitFor();
  const read=async()=>await (await fetch(origin+'/api/workspace')).json();
  await p.goto(origin+'/#spells');await ready();
  const dots=p.locator('#magic-slot-balances button[data-counter-id]');
  await dots.first().waitFor();
  const ids=await dots.evaluateAll(nodes=>nodes.map(n=>n.dataset.counterId));
  assert.deepEqual(ids,wizardCounters.flatMap(c=>Array(c.max).fill(c.id)));
  const inspect=async(i,step)=>{
   await frame(p);
   const report=await dots.nth(i).evaluate(b=>{
    const r=b.getBoundingClientRect(),at=(x,y)=>document.elementFromPoint(x,y);
    const top=at(r.x+r.width/2,r.y+3),bottom=at(r.x+r.width/2,r.bottom-3);
    const title=b.closest('.resource-group').querySelector('.tracker-heading');
    const t=title.getBoundingClientRect();
    const h=at(t.left+4,t.top+3);
    return {focus:document.activeElement===b,hit:b.contains(top)&&b.contains(bottom),heading:title.contains(h),offset:t.top};
   });
   assert.ok(report.focus&&report.hit&&report.heading,JSON.stringify({width,height,step,i,report}));
  };
  await dots.first().focus();
  for(let i=0;i<ids.length;i++){
   if(i)await p.keyboard.press('Tab');
   await inspect(i,'forward');
  }
  await dots.last().focus();
  for(let i=ids.length-1;i>=0;i--){
   if(i<ids.length-1)await p.keyboard.press('Shift+Tab');
   await inspect(i,'reverse');
  }
  for(let i=0;i<ids.length;i++){
   if(i)await p.keyboard.press('Tab');
   if(i&&ids[i]===ids[i-1])continue;
   await p.setViewportSize({width:height,height:width});
   await frame(p);
   await inspect(i,'rotated');
   await p.setViewportSize({width,height});
   await frame(p);
   await inspect(i,'back');
  }
  assert.deepEqual(commands,[]);
  const before=await read();
  await dots.first().focus();
  await p.keyboard.down('Enter');
  await ready();
  await frame(p);
  for(let i=0;i<4;i++)await p.keyboard.down('Enter');
  await p.keyboard.up('Enter');
  await ready();await frame(p);
  assert.equal(commands.length,1);
  assert.equal((await read()).characterSheet.counters[0].current,3);
  await inspect(0,'enter');
  await p.keyboard.press('Space');await ready();await frame(p);
  assert.equal(commands.length,2);
  const after=await read();
  assert.equal(after.revision,before.revision+2);
  assert.deepEqual(after.characterSheet.counters,wizardCounters.map((c,i)=>i?c:{...c,current:2}));
  assert.deepEqual(after.state.slots,before.state.slots);
  await inspect(0,'space');
  // Reading down the book must not summon the previously focused slot.
  await p.mouse.move(width/2,height/2);
  await p.mouse.wheel(0,12000);await frame(p);await frame(p);
  assert.ok(await dots.first().evaluate(b=>b.getBoundingClientRect().bottom<0));
  await p.setViewportSize({width:height,height:width});await frame(p);await frame(p);
  assert.ok(await dots.first().evaluate(b=>b.getBoundingClientRect().bottom<0),'reader lost position');
  assert.deepEqual(errors,[]);
  console.log(width,height,theme,mode??'standard','OK');
 }finally{
  try{await p.close()}finally{if(game.server.listening)await game.stop()}
 }
}

async function checkDraft(browser,width,height,theme,{lost,filter,queued=false,manual=false}){
 // Keep the built-in balance different to catch charging the wrong source.
 const counter={name:'Ячейки 1 круга',id:'manual-level-1',current:1,max:4};
 const game=createQuickAccessFixture(manual?{wizardBook:true,wizardCounters:[counter]}:{lastSlot:queued});
 const p=await browser.newPage({viewport:{width,height},hasTouch:true});
 const commands=[],errors=[];
 let release;
 const gate=new Promise(resolve=>{release=resolve});
 p.setDefaultTimeout(6000);
 try{
  await new Promise((ok,fail)=>game.server.once('error',fail).listen(4337,'127.0.0.1',ok));
  await p.addInitScript(t=>localStorage.setItem('skaz-theme',t),theme);
  p.on('pageerror',err=>errors.push(err.message));
  p.on('request',req=>{if(req.url()===change)commands.push(req.postDataJSON())});
  const ready=()=>p.locator('#sync-status[data-state=ready]').waitFor();
  const read=async()=>await (await fetch(origin+'/api/workspace')).json();
  // Lose only the selected reply, after the server has committed the write.
  let sent=0,firstWrite,lostStatus;
  await p.route(change,async route=>{
   const attempt=++sent;
   const write=route.fetch();
   if(attempt===1)firstWrite=write;
   const response=await write;
   if(attempt===1)await gate;
   if(p.isClosed())return;
   if(attempt===lost){
    lostStatus=response.status();
    await route.abort('failed');
   }
   else await route.fulfill({response});
  },{times:lost||1});
  await p.goto(origin+'/#spells');await ready();
  const before=await read();
  const source=manual?'[data-counter-id="'+counter.id+'"]':'[data-resource=slot1]';
  const slot=p.locator('#magic-slot-balances button'+source).nth(queued?0:2);
  await slot.tap();
  const q=p.locator('#personal-spell-search input[name=q]');
  if(!await q.isVisible())await p.locator('.book-filters summary').tap();
  await q.tap();await q.fill('Тишина');await q.press('Shift+ArrowLeft');
  const control=filter?p.locator('#personal-spell-search select[name='+filter+']'):q;
  if(filter){
   await control.scrollIntoViewIfNeeded();
   await control.focus();
   await p.keyboard.press('Home');await p.keyboard.press('ArrowDown');await frame(p);
  }
  const value=await control.inputValue();
  if(filter)assert.notEqual(value,'');
  else assert.equal(value,'Тишина');
  let composing=false;
  const inspect=async stage=>{
   await frame(p);
   const report=await control.evaluate(el=>{
    const r=el.getBoundingClientRect();
    const visible=el===document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
    const edge=el.closest('label').getBoundingClientRect().bottom;
    const first=[...el.form.querySelectorAll('label')].find(l=>Math.abs(l.getBoundingClientRect().bottom-edge)<1);
    const caption=first.getBoundingClientRect();
    const clear=first.contains(document.elementFromPoint(caption.left+4,caption.top+5));
    return {clear,edit:[document.activeElement===el,visible,el.value,el.selectionStart,el.selectionEnd,el.selectionDirection],
     position:[scrollY,r.top,r.bottom]};
   });
   assert.deepEqual(report.edit,[true,true,value,...(filter?[undefined,undefined,undefined]:composing?[6,6,'forward']:[5,6,'backward'])],stage);
   assert.ok(report.clear,stage+' first caption covered');
   return report.position;
  };
  await inspect('pending');
  await p.setViewportSize({width:height,height:width});await frame(p);
  const position=await inspect('rotation');
  const undo=p.locator('#toast #undo');
  if(queued){
   // Read the committed state, not a race between two local connections.
   assert.ok(firstWrite,'slot change was not intercepted');
   assert.ok((await firstWrite).ok());
   const spent=await read();
   if(manual){
    assert.deepEqual(before.characterSheet.counters,[counter]);
    assert.notEqual(before.state.slots[1],counter.current);
    assert.deepEqual(spent.characterSheet.counters,[{...counter,current:0}]);
    assert.deepEqual(spent.state.slots,before.state.slots);
   }else{
    assert.equal(before.state.slots[1],1);
    assert.equal(spent.state.slots[1],0);
   }
   assert.equal(spent.revision,before.revision+1);
   await undo.tap();
   assert.deepEqual(await inspect('queued'),position);
   assert.equal(commands.length,1,'inverse sent before acknowledgement');
  }
  const cdp=ime?await p.context().newCDPSession(p):null;
  if(cdp){
   await cdp.send('Input.imeSetComposition',{text:'а',selectionStart:1,selectionEnd:1});
   composing=true;
   assert.deepEqual(await inspect('candidate'),position,'IME moved the search field');
  }
  release();
  if(lost){
   await p.locator('#sync-status[data-state=problem]').waitFor();
   assert.equal(lostStatus,200,'only drop a successful response');
   assert.deepEqual(await inspect('lost'),position);
   await p.evaluate(()=>window.dispatchEvent(new Event('online')));
  }
  await ready();
  assert.deepEqual(await inspect('confirmed'),position);
  if(!queued){
   assert.equal((await read()).revision,before.revision+1);
   await undo.tap();await ready();
  }
  assert.equal(commands.length,lost?3:2);
  if(lost)assert.deepEqual(commands[lost-1],commands[lost]);
  assert.ok(commands[0].mutationId);
  assert.ok(commands.at(-1).mutationId);
  assert.notEqual(commands.at(-1).mutationId,commands[0].mutationId);
  assert.equal(commands.at(-1).targetMutationId,commands[0].mutationId);
  assert.deepEqual(await inspect('undo'),position);
  if(queued&&width===390&&mode==='--queued'){
   const covered=await p.locator('#toast.show').evaluate(toast=>{
    const r=toast.getBoundingClientRect();
    return [...document.querySelectorAll('#personal-spell-search label')].some(label=>{
     const b=label.getBoundingClientRect();
     return b.left<r.right&&b.right>r.left&&b.top<r.bottom&&b.bottom>r.top;
    });
   });
   assert.equal(covered,false,'slot receipt hides a filter caption');
  }
  if(cdp){
   await cdp.send('Input.insertText',{text:'ы'});
   assert.equal(await q.inputValue(),'Тишины');
   await frame(p);
   assert.deepEqual(await q.evaluate(el=>{
    const rect=el.getBoundingClientRect();
    return [scrollY,rect.top,rect.bottom];
   }),position,'Committing a suggestion moved the search field');
   await cdp.detach();
  }else if(filter){
   await p.keyboard.press('ArrowUp');
   assert.notEqual(await control.inputValue(),value);
   assert.equal(await q.inputValue(),'Тишина');
  }else{
   await p.keyboard.insertText('ы');
   assert.equal(await q.inputValue(),'Тишины');
  }
  const after=await read();
  assert.equal(after.revision,before.revision+2);
  assert.deepEqual(after.state.slots,before.state.slots);
  assert.deepEqual(errors,[]);
  if(queued){
   if(manual)assert.deepEqual(after.characterSheet.counters,[counter]);
   await p.reload();await ready();
   await slot.waitFor();
   assert.match(await slot.getAttribute('aria-label'),manual?/^Ресурс Ячейки 1 круга, доступна\./:/^Ячейка 1 круга, доступна\./);
   assert.equal((await read()).revision,after.revision);
   assert.equal(commands.length,lost?3:2);
   assert.deepEqual(errors,[]);
  }
  console.log(filter||(manual?'manual':queued?'queued':'draft'),width,height,theme,['normal','lost-spend','lost-undo'][lost],'OK');
 }finally{
  release();
  try{await p.close()}finally{if(game.server.listening)await game.stop()}
 }
}

const browser=await chromium.launch({...(process.env.SKAZ_QA_ENGINE?{executablePath:process.env.SKAZ_QA_ENGINE}:{channel:'msedge'}),ignoreDefaultArgs:['--hide-scrollbars'],args:mode==='--large-type'||mode==='--queued-large'||mode==='--ime-large'?['--blink-settings=minimumFontSize=24']:[]});
try{
 for(const [w,h,t] of [[320,568,'polar'],[568,320,'atlas'],[390,844,'coal'],[744,1133,'atlas'],[1133,744,'coal'],[1512,982,'polar']]){
  if(ime){
   for(const lost of [0,1,2])await checkDraft(browser,w,h,t,{queued:true,lost});
  }else if(mode?.startsWith('--queued')){
   for(const manual of [false,true]){
    for(const lost of [0,1,2])await checkDraft(browser,w,h,t,{queued:true,manual,lost});
   }
  }else if(mode==='--draft'){
   for(const lost of [0,1])await checkDraft(browser,w,h,t,{lost});
   for(const filter of ['level','scope','ritual','concentration'])await checkDraft(browser,w,h,t,{lost:1,filter});
  }else await check(browser,w,h,t);
 }
}finally{await browser.close()}
