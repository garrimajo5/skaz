import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';

const mode=process.argv[3];
if(!process.argv[2]||mode&&!['--lost-reply','--last-counter','--last-slot','--delayed-art'].includes(mode)||process.argv.length>4)
 throw Error('Usage: node scripts/verify-slot-art-252.mjs PLAYWRIGHT_PACKAGE_JSON [--lost-reply|--last-counter|--last-slot|--delayed-art]');
const lastSlot=mode==='--last-slot';
const sheet=mode==='--last-counter';
const counterId='slot-first-111';
const lose=sheet||lastSlot||mode==='--lost-reply';
const initial=sheet||lastSlot?1:3;
const {chromium}=createRequire(resolve(process.argv[2]))('playwright');
const origin='http://127.0.0.1:4337';
const url=origin+'/api/resources/change';
const fixture=createQuickAccessFixture({chargedItem:true,campaignPeople:lose,lastSlot,
 wizardBook:sheet,wizardCounters:sheet?[{id:counterId,name:'Ячейки 1 круга',current:initial,max:4}]:[],
 extraSpells:lastSlot?['protection-from-evil-and-good']:[]});
const read=async()=>await (await fetch(origin+'/api/workspace')).json();
const settle=page=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));

async function delayedArt(browser,width,height,theme){
 const page=await browser.newPage({viewport:{width,height},hasTouch:true});
 let release;
 const held=new Promise(resolve=>{release=resolve});
 try{
  page.setDefaultTimeout(10000);
  await page.addInitScript(t=>localStorage.setItem('skaz-theme',t),theme);
  await page.route('**/api/art',async route=>{await held;await route.continue()});
  const revision=(await read()).revision;
  await page.goto(origin+'/#play',{waitUntil:'domcontentloaded'});
  await page.locator('#sync-status[data-status=ready]').waitFor();
  const first=page.locator('.play-spell-row:visible').first();
  await first.scrollIntoViewIfNeeded();
  await page.evaluate(()=>document.fonts.ready);
  await settle(page);
  const measure=()=>first.evaluate(el=>{
   const action=el.closest('.play-spell-action');
   return [el,el.querySelector('.play-art'),el.querySelector('.play-spell-level'),
    el.querySelector('strong'),action.querySelector('[data-play-cast]')].map(node=>{
     const r=node.getBoundingClientRect();
     return [r.left,r.top,r.width,r.height];
    });
  });
  const fallback=first.locator('.skaz-art-fallback .ui-icon');
  await fallback.waitFor();
  const spacing=await first.evaluate(row=>{
   const tile=row.querySelector('.play-art').getBoundingClientRect();
   const icon=row.querySelector('.skaz-art-fallback .ui-icon').getBoundingClientRect();
   const level=row.querySelector('.play-spell-level').getBoundingClientRect();
   return {above:icon.top-tile.top,below:level.top-icon.bottom,
    centered:tile.width>=40 && CSS.supports('grid-template-rows','subgrid')};
  });
  assert.ok(spacing.above>=-0.5 && spacing.below>=-0.5,JSON.stringify(spacing));
  if(spacing.centered)assert.ok(Math.abs(spacing.above-spacing.below)<=1,JSON.stringify(spacing));
  const before=await measure();
  release();
  const image=first.locator('.skaz-art-loaded img');
  await image.waitFor();
  await image.evaluate(img=>img.decode());
  await fallback.waitFor({state:'hidden'});
  await settle(page);
  assert.deepEqual(await measure(),before,'Replacing the school icon moved the spell row');
  assert.equal((await read()).revision,revision);
 }finally{release();await page.close();}
}

async function check(page,route,touch){
 const magic=route==='spells';
 const panel=page.locator(magic?'#magic-slot-balances':'#quick-resource-list');
 const slot=panel.locator(sheet?'button[data-counter-id="'+counterId+'"]':'button[data-resource=slot1]').nth(initial-1);
 const balance=snapshot=>sheet?snapshot.characterSheet.counters.find(c=>c.id===counterId).current:snapshot.state.slots[1];
 const cards=magic?'#personal-spell-results .book-spell-card':'[data-play-read=spell], [data-play-read=item]';
 const ready=()=>page.locator('#sync-status[data-status=ready]').waitFor();
 // The first request validates the local art registry. Measure that step
 // separately from decoding PNGs and observing a resource update.
 const index=page.waitForResponse(r=>r.url()===origin+'/api/art',{timeout:10000}).catch(()=>null);
 await page.goto(origin+'/#'+route);
 await ready();
 const first=page.locator(cards).first();
 await first.scrollIntoViewIfNeeded();
 assert.equal((await index)?.status(),200,'art index unavailable before slot check');
 await page.waitForFunction(selector=>Array.from(document.querySelectorAll(selector)).some(el=>{
  const img=el.querySelector('img');
  return img?.complete&&img.naturalWidth>0;
 }),cards);
 const protection=page.locator('.play-spell-action').filter({has:page.locator('[data-id$=":protection-from-evil-and-good"]')});
 const checkCircle=async level=>{
  assert.equal(await protection.locator('[data-play-cast-select]').inputValue(),level);
  assert.equal(await protection.locator('[data-play-cast-level][aria-pressed=true]').getAttribute('data-level'),level);
  assert.equal(await protection.locator('[data-play-cast]').getAttribute('aria-label'),'Сотворить: Защита от добра и зла · 1 ячейка · '+level+' круг · Начнёт концентрацию');
 };
 if(lastSlot&&!magic){
  await protection.scrollIntoViewIfNeeded();
  await protection.locator('img').evaluate(img=>img.decode());
  await checkCircle('1');
 }
 await slot.evaluate(el=>el.scrollIntoView({block:'center',inline:'center'}));
 await slot.focus();
 await settle(page);
 if(!magic)assert.ok(await page.locator('[data-play-read=item]').count()>=2);
 const count=await page.evaluate(({cards,magic})=>{
  const rows=Array.from(document.querySelectorAll(cards));
  const images=rows.flatMap(row=>Array.from(row.querySelectorAll('img'))).filter(img=>img.complete&&img.naturalWidth>0);
  const controls=magic?['#personal-spell-search input[name=q]','#book-add-spell']:['[data-play-read=item]'];
  const nodes=[document.activeElement,...controls.map(s=>document.querySelector(s)),...rows,...images,...document.querySelectorAll('.play-action-command')];
  const geometry=()=>[scrollX,scrollY,...nodes.flatMap(node=>{
   const r=node.getBoundingClientRect();
   return [r.left,r.top,r.width,r.height];
  })];
  const before=JSON.stringify(geometry());
  const failures=new Set();
  const sources=images.map(img=>img.currentSrc);
  // An unchanged img can disappear if a parent briefly fades during sync.
  const painted=new Set();
  for(const image of images){
   for(let node=image;node&&!painted.has(node);node=node.parentElement)painted.add(node);
  }
  const appearance=node=>{
   const style=getComputedStyle(node);
   return [style.opacity,style.visibility,style.filter].join('|');
  };
  const expected=new Map([...painted].map(node=>[node,appearance(node)]));
  document.addEventListener('focusin',event=>{if(event.target!==nodes[0])failures.add('focusin')});
  new MutationObserver(records=>{
   for(const record of records)for(const removed of record.removedNodes){
    if(nodes.some(node=>removed===node||removed.contains(node)))failures.add('removed');
   }
  }).observe(document.body,{subtree:true,childList:true});
  for(const image of images)image.addEventListener('load',()=>failures.add('reload'));
  const checkFrame=()=>{
   if(nodes.some(node=>!node.isConnected))failures.add('detached');
   if(images.some((img,i)=>!img.complete||!img.naturalWidth||img.currentSrc!==sources[i]))failures.add('image');
   for(const [node,initial] of expected){
    if(appearance(node)!==initial)failures.add('visibility '+(node.id||node.tagName));
   }
   if(document.activeElement!==nodes[0])failures.add('focus');
   if(JSON.stringify(geometry())!==before)failures.add('geometry');
   requestAnimationFrame(checkFrame);
  };
  checkFrame();
  window.artChecks=()=>[...failures];
  return images.length;
 },{cards,magic});
 assert.ok(count>0);
 const before=await read();
 assert.equal(balance(before),initial);
 const commands=[];
 page.on('request',req=>{if(req.url()===url)commands.push({method:req.method(),body:req.postDataJSON()})});
 for(const remaining of [initial-1,initial]){
  let release,committed;
  const gate=new Promise(resolve=>{release=resolve});
  const saved=new Promise(resolve=>{committed=resolve});
  await page.route(url,async intercepted=>{
   try{
    const response=await intercepted.fetch({timeout:5000});
    committed(response.status());
    await gate;
    if(lose){
     await response.dispose();
     await intercepted.abort('failed');
    }else await intercepted.fulfill({response});
   }catch{
    committed(0);
    await intercepted.abort().catch(()=>{});
   }
  },{times:1});
  const sent=page.waitForRequest(url);
  const received=lose?null:page.waitForResponse(url).catch(()=>null);
  try{
   if(touch)await slot.tap();
   else await slot.press('Enter');
   await sent;
   assert.equal(await saved,200);
   await settle(page);
   assert.deepEqual(await page.evaluate(()=>window.artChecks()),[],route+' pending '+remaining);
  }finally{release()}
  const expectedRevision=before.revision+(remaining===initial?2:1);
  if(lose){
   await page.locator('#sync-status[data-state=problem]').waitFor();
   await settle(page);
   assert.deepEqual(await page.evaluate(()=>window.artChecks()),[],route+' lost '+remaining);
   const savedState=await read();
   assert.equal(balance(savedState),remaining);
   assert.equal(savedState.revision,expectedRevision);
   const [reply]=await Promise.all([page.waitForResponse(url),page.evaluate(()=>window.dispatchEvent(new Event('online')))]);
   assert.equal(reply.status(),200);
  }else assert.equal((await received)?.status(),200);
  await ready();
  await settle(page);
  assert.deepEqual(await page.evaluate(()=>window.artChecks()),[],route+' saved '+remaining);
  const confirmed=await read();
  assert.equal(balance(confirmed),remaining);
  assert.equal(confirmed.revision,expectedRevision);
  if(sheet){
   assert.deepEqual(confirmed.state.slots,before.state.slots);
   assert.deepEqual(confirmed.context,before.context);
   if(!magic){
    const action=page.locator('[data-play-cast$=":magic-missile"]');
    assert.match(await action.getAttribute('aria-label'),remaining?/Выбор счётчика/:/нет доступного счётчика/);
   }
  }
  if(lastSlot&&!magic){
   await checkCircle(remaining===0?'2':'1');
   const circle=page.locator('[data-play-cast-level][data-level="1"]').first();
   assert.equal(await circle.isDisabled(),remaining===0);
   const picker=page.locator('[data-play-cast-select]').first();
   assert.equal(await picker.locator('option[value="1"]').isDisabled(),remaining===0);
   assert.equal(await picker.inputValue(),remaining===0?'2':'1');
  }
 }
 const step=lose?2:1;
 assert.deepEqual(commands.map(c=>c.method),Array(2*step).fill('POST'));
 if(lose){
  assert.deepEqual(commands[0],commands[1]);
  assert.deepEqual(commands[2],commands[3]);
 }
 assert.ok(commands[0].body.mutationId&&commands[step].body.mutationId);
 assert.notEqual(commands[0].body.mutationId,commands[step].body.mutationId);
 return count;
}

try{
 await new Promise((ok,fail)=>{fixture.server.once('error',fail);fixture.server.listen(4337,'127.0.0.1',ok)});
 for(const font of [0,24]){
  const browser=await chromium.launch({...(process.env.SKAZ_QA_ENGINE?{executablePath:process.env.SKAZ_QA_ENGINE}:{channel:'msedge'}),ignoreDefaultArgs:lose?['--hide-scrollbars']:[],args:font?['--blink-settings=minimumFontSize=24']:[]});
  try{
   const tablets=lose?[[744,1133,'coal'],[1133,744,'atlas']]:[[820,1180,'coal'],[1180,820,'atlas']];
   for(const [width,height,theme] of [[1512,982,'polar'],...tablets,...(lastSlot?[[430,844,'atlas']]:[]),[390,844,'polar'],[320,568,'coal'],[568,320,'atlas']]){
    if(mode==='--delayed-art'){
     await delayedArt(browser,width,height,theme);
     console.log(width,height,font,'late art stable');
     continue;
    }
    for(const route of ['spells','play'])for(const touch of [false,true]){
     const page=await browser.newPage({viewport:{width,height},hasTouch:true});
     try{
      page.setDefaultTimeout(6000);
      await page.addInitScript(t=>localStorage.setItem('skaz-theme',t),theme);
      console.log(width,height,font,route,touch?'tap':'Enter',await check(page,route,touch));
     }finally{await page.close()}
    }
   }
  }finally{await browser.close()}
 }
}finally{if(fixture.server.listening)await fixture.stop()}
