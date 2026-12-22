import {createRequire} from 'node:module';
import {resolve,join} from 'node:path';
import {mkdirSync,writeFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import assert from 'node:assert/strict';
import {createFieldFixture} from './field-fixture.mjs';
import {openStore} from '../server/store.mjs';
import {createApp} from '../server/app.mjs';

const [playwright,output,mode]=process.argv.slice(2);
if(!playwright||!output||(mode&&!['observe','filters','filters-observe','reader','reader-observe','quantity','quantity-observe','last','last-observe','single','single-observe','empty','collapse'].includes(mode)))throw Error('Usage: node scripts/verify-page-controls-252.mjs ABSOLUTE_PLAYWRIGHT_PACKAGE_JSON REPORT_DIR [observe|filters|filters-observe|reader|reader-observe|quantity|quantity-observe|last|last-observe|single|single-observe|empty|collapse]');
const {chromium}=createRequire(resolve(playwright))('playwright');
const source=createFieldFixture();
const {campaignId}=source.read().context;
for(let i=11;i<=25;i++)source.saveQuest({campaignId,questId:randomUUID(),operation:'create',
 quest:{title:'Задание '+i,description:'Проверка страниц',status:'active',steps:[]},
 mutationId:randomUUID(),expectedRevision:source.read().revision});
for(let i=1;i<=23;i++){
 const seed=source.read();
 source.createProposal({...seed.context,mutationId:randomUUID(),expectedRevision:seed.revision,proposalId:randomUUID(),
  source:{kind:'manual-text',speaker:'Проводник',text:'Вымышленный дым над перевалом',offsetMs:60000},
  suggestion:{kind:'journal',title:'Учебный костёр '+i,text:'Вымышленная запись для проверки'}});
}
const exported=source.exportActive(15);
source.close();
const routes=[
 ['journal','proposals',10,23],
 ['quests','quests',12,25],
 ['inventory','inventory',10,30],
 ['inventory','inventory',10,30,'-bottom'],
 ['spells','personal-spell',12,20]
];
const profiles=[
 [1512,982,'polar'],[820,1180,'coal'],[1180,820,'atlas'],[390,844,'polar'],[320,568,'coal'],[568,320,'atlas']
];
const settle=page=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
// Browser layout can change before the resize event reaches the application.
async function resize(page,size){
 await page.evaluate(()=>{
  window.pageControlsResized=new Promise(done=>window.addEventListener('resize',()=>done(true),{once:true}));
 });
 await page.setViewportSize(size);
 await page.waitForFunction(()=>window.pageControlsResized);
}
async function measure(page){
 return page.evaluate(()=>{
  const el=document.activeElement,r=el.getBoundingClientRect();
  const nav=document.querySelector('.bottomnav');
  const limit=nav?.getClientRects().length?nav.getBoundingClientRect().top:innerHeight;
  return {outside:r.top>=limit||r.bottom<=0,top:r.top,bottom:r.bottom,limit,focus:el.id||el.tagName,visible:r.top>=-1&&r.bottom<=limit+1&&el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)),
   clipped:el.scrollWidth-el.clientWidth,overflow:document.documentElement.scrollWidth-document.documentElement.clientWidth};
 });
}
async function inspect(page,route,profile){
 const [target,prefix,size,count,suffix='']=route;
 let [width,height,theme]=profile;
 const id=direction=>prefix+'-'+direction+suffix;
 await page.goto('http://127.0.0.1:4337/#'+target);
 await page.locator('#sync-status[data-status=ready]').waitFor();
 const rows=[];
 const last=Math.ceil(count/size)-1;
 let index=0;
 for(const direction of [...Array(last).fill('next'),...Array(last).fill('prev')]){
  const control=page.locator('#'+id(direction));
  await control.waitFor();
  if(index===0||mode==='observe')await control.press('Enter');
  else if(direction==='prev'&&index===last)await control.tap();
  else await page.keyboard.press('Enter');
  index+=direction==='next'?1:-1;
  const expected=id(index===last?'prev':index===0?'next':direction);
  const range=(index*size+1)+'–'+Math.min(count,(index+1)*size)+' из '+count;
  await page.locator('#'+expected).locator('..').getByText(range,{exact:true}).waitFor();
  await settle(page);
  const state=await measure(page);
  const original={width,height};
  if(index===last&&width!==1512){
   await resize(page,{width:height,height:width});
   [width,height]=[height,width];
   await settle(page);
   const rotated=await measure(page);
   if(mode!=='observe')assert.ok(rotated.focus===expected&&rotated.visible&&rotated.clipped<=1&&rotated.overflow<=1,JSON.stringify({target,width,height,rotated}));
   state.rotated={width,height,...rotated};
   if(!rotated.visible)await page.screenshot({path:join(output,target+suffix+'-'+width+'.png')});
  }
  const row={target,...original,theme,suffix,direction,range,expected,...state};
  rows.push(row);
  if(mode!=='observe')assert.ok(state.focus===expected&&state.visible&&state.clipped<=1&&state.overflow<=1,JSON.stringify(row));
 }
 if(profile[0]!==1512){
  await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));
  await settle(page);
  const scrolled=await measure(page);
  if(scrolled.outside){
   await resize(page,{width:height,height:width});
   await settle(page);
   const top=await page.evaluate(()=>scrollY);
   rows.at(-1).readingTop=top;
   rows.at(-1).scrolled=scrolled;
   if(mode!=='observe')assert.ok(top<=1,JSON.stringify({target,width,height,top}));
  }
 }
 return rows;
}
async function inspectFilters(page,profile){
 const [width,height,theme]=profile;
 await page.goto('http://127.0.0.1:4337/#inventory');
 await page.locator('#sync-status[data-status=ready]').waitFor();
 const query=page.locator('#inventory-query'),attunement=page.locator('#inventory-attunement');
 const rows=[];
 async function record(step,expected,q,filter){
  await settle(page);
  const state=await measure(page);
  const row={...page.viewportSize(),theme,step,...state,q:await query.inputValue(),filter:await attunement.inputValue()};
  rows.push(row);
  const ok=state.focus===expected&&state.visible&&state.overflow<=1&&row.q===q&&row.filter===filter;
  if(!ok||step==='draft'&&width===390)await page.screenshot({path:join(output,step+'-'+width+'.png')});
  if(mode==='filters')assert.ok(ok,JSON.stringify(row));
 }
 await query.fill('Зелье');
 await attunement.selectOption('none');
 await page.locator('#inventory-next').press('Enter');
 await page.locator('.inventory-pages').first().getByText('11–20 из 30',{exact:true}).waitFor();
 await record('draft','inventory-next','Зелье','none');
 await page.locator('#inventory-prev-bottom').tap();
 await record('return','inventory-next-bottom','Зелье','none');
 if(mode==='filters-observe'){
  await query.fill('Зелье');
  await attunement.selectOption('none');
 }
 await page.locator('#inventory-search button[type=submit]').tap();
 await record('search','inventory-query','Зелье','none');
 await page.locator('.inventory-grid [data-inventory-index]').first().waitFor();
 assert.match(await page.locator('.inventory-grid').innerText(),/Зелье лечения/i);
 await page.locator('#inventory-reset').tap();
 await record('reset','inventory-query','','');
 await page.locator('.inventory-pages').first().getByText('1–10 из 30',{exact:true}).waitFor();
 await resize(page,{width:height,height:width});
 await record('rotate','inventory-query','','');
 await attunement.focus();
 await settle(page);
 await resize(page,{width,height});
 await record('attunement','inventory-attunement','','');
 const group=page.locator('[data-inventory-group="quick"]');
 await group.press('Enter');
 await group.and(page.locator('[aria-pressed=true]')).waitFor();
 await settle(page);
 const before=await measure(page);
 await resize(page,{width:height,height:width});
 const category=await measure(page);
 const active=await group.evaluate(el=>el===document.activeElement);
 rows.push({...page.viewportSize(),theme,step:'category',...category,active,before});
 if(mode==='filters')assert.ok(before.visible&&active&&category.visible&&category.overflow<=1,JSON.stringify(rows.at(-1)));
 await page.locator('#inventory-reset').press('Enter');
 await page.locator('[data-inventory-group="all"][aria-pressed=true]').waitFor();
 await record('clear-category','inventory-query','','');
 return rows;
}

async function inspectReader(page,[width,height,theme]){
 await page.goto('http://127.0.0.1:4337/#inventory');
 await page.locator('#sync-status[data-status=ready]').waitFor();
 const query=page.locator('#inventory-query'),filter=page.locator('#inventory-attunement');
 await query.fill('Зелье');
 await filter.selectOption('none');
 await page.locator('#inventory-next').press('Enter');
 const range=page.locator('.inventory-pages').first().getByText('11–20 из 30',{exact:true});
 await range.waitFor();
 const rows=[];
 for(const index of [0,4,9]){
  const button=page.locator('#inventory-page [data-inventory-read]').nth(index);
  const key=await button.getAttribute('data-inventory-read');
  await button.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
  await settle(page);
  if(index===4)await button.tap();
  else await button.press('Enter');
  const back=page.locator('#inventory-read-back');
  await back.waitFor();
  await back.focus();
  await resize(page,{width:height,height:width});
  await settle(page);
  if(index===0)await page.keyboard.press('Escape');
  else if(index===4)await back.tap();
  else await page.keyboard.press('Enter');
  await back.waitFor({state:'hidden'});
  await settle(page);
  const check=async step=>{
   const state=await measure(page);
   const active=await button.evaluate(el=>document.activeElement===el);
   const row={theme,index,step,...page.viewportSize(),...state,active};
   rows.push(row);
   assert.equal(await button.getAttribute('data-inventory-read'),key);
   assert.ok(await range.isVisible());
   assert.equal(await query.inputValue(),'Зелье');
   assert.equal(await filter.inputValue(),'none');
   if(!active||!state.visible||width===390&&index===4)await page.screenshot({path:join(output,'reader-'+width+'-'+index+'-'+step+'.png')});
   if(mode==='reader')assert.ok(active&&state.visible&&state.overflow<=1,JSON.stringify(row));
  };
  await check('close');
  await resize(page,{width,height});await settle(page);
  await check('rotate');
  await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));
  await settle(page);
  if((await measure(page)).outside){
   await resize(page,{width:height,height:width});await settle(page);
   if(mode==='reader')assert.ok(await page.evaluate(()=>scrollY<=1),'manual scroll reset');
   await resize(page,{width,height});await settle(page);
  }
 }
 return rows;
}

async function inspectQuantity(page,[width,height,theme],store){
 await page.goto('http://127.0.0.1:4337/#inventory');
 await page.locator('#sync-status[data-status=ready]').waitFor();
 const query=page.locator('#inventory-query'),filter=page.locator('#inventory-attunement');
 await query.fill('Зелье');await filter.selectOption('none');
 await page.locator('#inventory-next').press('Enter');
 const range=page.locator('.inventory-pages').first().getByText('11–20 из 30',{exact:true});
 await range.waitFor();
 const rows=[],initial=store.inventory().entries;
 const amount=id=>store.inventory().entries.find(entry=>entry.catalogId===id)?.quantity??0;
 const rowAt=index=>page.locator('#inventory-page [data-inventory-index]').nth(index);
 for(const index of [0,4,9]){
  const item=rowAt(index);
  const original=store.inventory().entries[Number(await item.getAttribute('data-inventory-index'))];
  for(const delta of [1,-1]){
   const control=item.locator('[data-inventory-delta="'+delta+'"]');
   const expected=amount(original.catalogId)+delta;
   const version=store.read().revision;
   await control.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
   await settle(page);
   let release,received;
   const held=new Promise(resolve=>{release=resolve;});
   const committed=new Promise(resolve=>{received=resolve;});
   const endpoint='http://127.0.0.1:4337/api/inventory'+(delta===1?'':'/remove');
   const requests=[];
   await page.route(endpoint,async route=>{
    if(route.request().method()==='GET')return route.continue();
    requests.push(route.request().postDataJSON());
    const response=await route.fetch({maxRedirects:0});
    received(response.status());await held;
    await route.fulfill({response});
   });
   try{
    if(delta===1)await control.press('Enter');
    else await control.tap();
    let timeout;
    try{
     const code=await Promise.race([committed,new Promise((_,reject)=>{timeout=setTimeout(()=>reject(Error('missing inventory response')),7500);})]);
     assert.ok(code>=200&&code<300);
    }finally{clearTimeout(timeout);}
    assert.equal(amount(original.catalogId),expected);
    assert.equal(await control.getAttribute('aria-disabled'),'true');
    assert.ok(await control.evaluate(el=>el===document.activeElement),'repeat Enter must reach the pending button');
    await page.keyboard.press('Enter');
    await resize(page,delta===1?{width:height,height:width}:{width,height});
    await settle(page);
   }finally{release();}
   await page.locator('#sync-status[data-status=ready]').waitFor();
   await item.locator('.inventory-item-quantity').getByText(expected+' шт.',{exact:true}).waitFor();
   await settle(page);
   await page.unroute(endpoint);
   assert.equal(store.read().revision,version+1);
   assert.equal(requests.length,1);
   assert.equal(requests[0].catalogId,original.catalogId);
   assert.equal(await query.inputValue(),'Зелье');
   assert.equal(await filter.inputValue(),'none');
   assert.ok(await range.isVisible());
   const row={...page.viewportSize(),theme,index,delta,...await measure(page),active:await control.evaluate(el=>document.activeElement===el)};
   rows.push(row);
   if(!row.visible||!row.active||width===390&&index===4&&delta===1)await page.screenshot({path:join(output,'quantity-'+width+'-'+index+'-'+delta+'.png')});
   if(mode==='quantity')assert.ok(row.active&&row.visible&&row.overflow<=1,JSON.stringify(row));
  }
 }
 assert.deepEqual(store.inventory().entries,initial);
 return rows;
}

async function inspectLast(page,[width,height,theme],store){
 await page.goto('http://127.0.0.1:4337/#inventory');
 await page.locator('#sync-status[data-status=ready]').waitFor();
 const query=page.locator('#inventory-query'),filter=page.locator('#inventory-attunement');
 await filter.selectOption('none');
 await page.locator('#inventory-next').press('Enter');
 const range=text=>page.locator('.inventory-pages').first().getByText(text,{exact:true});
 const items=page.locator('#inventory-page [data-inventory-index]');
 const rows=[];
 for(const index of [0,4,9]){
  await range('11–20 из 30').waitFor();
  await query.fill('Зелье');
  const before=store.inventory().entries,version=store.read().revision;
  const id=before[Number(await items.nth(index).getAttribute('data-inventory-index'))].catalogId;
  assert.equal(before.find(entry=>entry.catalogId===id).quantity,1);
  const minus=items.nth(index).locator('[data-inventory-delta="-1"]');
  await minus.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
  await settle(page);
  await minus.press('Enter');
  await range('11–20 из 29').waitFor();
  await page.locator('#sync-status[data-status=ready]').waitFor();
  await settle(page);
  assert.equal(store.read().revision,version+1);
  assert.deepEqual(store.inventory().entries,before.filter(entry=>entry.catalogId!==id));
  const read=items.nth(index).locator('button[data-inventory-read]');
  for(const rotated of [false,true]){
   if(rotated){await resize(page,{width:height,height:width});await settle(page);}
   const row={...page.viewportSize(),theme,index,rotated,...await measure(page),
    active:await read.evaluate(el=>el===document.activeElement),
    delta:await page.evaluate(()=>document.activeElement.dataset.inventoryDelta)};
   rows.push(row);
   if(width===390&&index===9&&!rotated)await page.screenshot({path:join(output,'last.png')});
   if(mode==='last')assert.ok(row.active&&row.visible&&row.overflow<=1,JSON.stringify(row));
  }
  if(mode==='last'){
   await page.keyboard.press('Enter');
   await page.locator('#dialog-content').waitFor();
   await page.keyboard.press('Escape');
   await page.locator('#dialog-content').waitFor({state:'hidden'});
   assert.equal(store.read().revision,version+1);
  }
  await resize(page,{width,height});await settle(page);
  await page.locator('#inventory-undo').click();
  await range('11–20 из 30').waitFor();
  await page.locator('#sync-status[data-status=ready]').waitFor();
  assert.equal(await query.inputValue(),'Зелье');
  assert.equal(await filter.inputValue(),'none');
  assert.equal(store.read().revision,version+2);
  const byId=(a,b)=>a.catalogId.localeCompare(b.catalogId);
  assert.deepEqual(store.inventory().entries.sort(byId),before.sort(byId));
 }
 return rows;
}

async function inspectSingle(page,[width,height,theme],store){
 await page.goto('http://127.0.0.1:4337/#inventory');
 await page.locator('#sync-status[data-status=ready]').waitFor();
 const query=page.locator('#inventory-query');
 const items=page.locator('#inventory-page [data-inventory-index]');
 const before=store.inventory().entries,version=store.read().revision;
 const id='srd51:2014:item:potion-of-healing';
 const name=before.find(entry=>entry.catalogId===id).entry.name.ru;
 await query.fill(name);
 await query.press('Enter');
 assert.equal(await items.count(),1);
 await items.locator('[data-inventory-delta="-1"]').press('Enter');
 await items.waitFor({state:'detached'});
 await page.locator('#sync-status[data-status=ready]').waitFor();
 await settle(page);
 assert.deepEqual(store.inventory().entries,before.filter(entry=>entry.catalogId!==id));
 const rows=[];
 for(const rotated of [false,true]){
  if(rotated){await resize(page,{width:height,height:width});await settle(page);}
  const row={...page.viewportSize(),theme,rotated,...await measure(page)};
  rows.push(row);
  if(mode==='single')assert.ok(row.focus==='inventory-query'&&row.visible&&row.overflow<=1,JSON.stringify(row));
 }
 if(mode==='single'){
  await page.keyboard.press('Enter');
  await settle(page);
  assert.equal(await items.count(),0);
  assert.equal(store.read().revision,version+1);
 }
 await page.locator('#inventory-undo').click();
 await items.waitFor();
 assert.equal(await items.count(),1);
 assert.equal(await query.inputValue(),name);
 assert.equal(store.read().revision,version+2);
 const byId=(a,b)=>a.catalogId.localeCompare(b.catalogId);
 assert.deepEqual(store.inventory().entries.sort(byId),before.sort(byId));
 return rows;
}

async function inspectBoundary(page,[width,height,theme],store){
 const count=store.inventory().entries.length;
 assert.ok(count===1||count===21);
 await page.goto('http://127.0.0.1:4337/#inventory');
 await page.locator('#sync-status[data-status=ready]').waitFor();
 const items=page.locator('#inventory-page [data-inventory-index]');
 if(count===21){
  await page.locator('#inventory-next').press('Enter');
  await page.locator('#inventory-next').press('Enter');
 }
 assert.equal(await items.count(),1);
 const before=store.inventory().entries,version=store.read().revision;
 const id=before[Number(await items.first().getAttribute('data-inventory-index'))].catalogId;
 const minus=items.first().locator('[data-inventory-delta="-1"]');
 await minus.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));await settle(page);
 await minus.focus();
 // The second keydown, without keyup, exercises native key repeat after redraw.
 await page.keyboard.down('Enter');
 try{
  await page.waitForFunction(count=>document.querySelectorAll('#inventory-page [data-inventory-index]').length===(count===1?0:10),count);
  await page.locator('#sync-status[data-status=ready]').waitFor();await settle(page);
  const target=count===1?page.locator('#inventory-query'):items.first().locator('button[data-inventory-read]');
  assert.ok(await target.evaluate(el=>document.activeElement===el));
  const row=await measure(page);
  assert.ok(row.visible,JSON.stringify(row));
  await target.evaluate(el=>el.addEventListener('keydown',event=>{window.inventoryRepeated=event.repeat&&event.key==='Enter';},{once:true}));
  await page.keyboard.down('Enter');
  assert.ok(await page.evaluate(()=>window.inventoryRepeated));
  await settle(page);
 }finally{await page.keyboard.up('Enter');}
 if(count===21){
  await page.locator('#dialog-content').waitFor();
  await page.keyboard.press('Escape');
  await page.locator('#dialog-content').waitFor({state:'hidden'});
 }
 assert.equal(store.read().revision,version+1);
 assert.deepEqual(store.inventory().entries,before.filter(entry=>entry.catalogId!==id));
 await page.locator('#inventory-undo').click();
 await page.locator('#sync-status[data-status=ready]').waitFor();
 await page.waitForFunction(()=>document.querySelector('#inventory-page [data-inventory-index]')&& !document.querySelector('#inventory-undo'));
 const byId=(a,b)=>a.catalogId.localeCompare(b.catalogId);
 assert.deepEqual(store.inventory().entries.sort(byId),before.sort(byId));
 assert.equal(store.read().revision,version+2);
 await settle(page);
 const final=await measure(page);
 if(width===320&&count===1)await page.screenshot({path:join(output,'undo-search.png')});
 assert.ok(final.visible&&final.focus==='inventory-query',JSON.stringify(final));
 return [{width,height,theme,count,...final}];
}

const scenario={
 empty:{inspect:inspectBoundary,count:1,writes:2,items:1},
 collapse:{inspect:inspectBoundary,count:1,writes:2,items:21},
 single:{inspect:inspectSingle,count:2,writes:2},
 last:{inspect:inspectLast,count:6,writes:6},
 quantity:{inspect:inspectQuantity,count:6,writes:6},
 filters:{inspect:inspectFilters,count:8,writes:0},
 reader:{inspect:inspectReader,count:6,writes:0},
}[mode?.split('-')[0]];
mkdirSync(output,{recursive:true});
const browser=await chromium.launch({...(process.env.SKAZ_QA_ENGINE?{executablePath:process.env.SKAZ_QA_ENGINE}:{channel:'msedge'}),ignoreDefaultArgs:['--hide-scrollbars'],
 args:process.env.SKAZ_QA_LARGE_PHONE==='1'?['--blink-settings=minimumFontSize=24']:[]});
const rows=[];
try{
 for(const profile of profiles){
  const [width,height,theme]=profile;
  const store=openStore(':memory:');
  store.importActive({mutationId:randomUUID(),expectedRevision:store.read().revision,destination:'new-campaign',file:exported});
  if(scenario?.items){
   const {characterId}=store.read().context;
   for(const {catalogId,quantity} of store.inventory().entries.slice(scenario.items)){
    store.removeInventory({catalogId,quantity,characterId,expectedRevision:store.read().revision,mutationId:randomUUID()});
   }
  }
  const base=store.read(),server=createApp(store);
  try{
   await new Promise((ok,fail)=>{server.once('error',fail);server.listen(4337,'127.0.0.1',ok)});
   for(const route of scenario?['inventory']:routes){
    const page=await browser.newPage({viewport:{width,height},hasTouch:true,forcedColors:theme==='atlas'?'active':'none'});
    try{
     page.setDefaultTimeout(7500);
     const failures=[];
     page.on('pageerror',error=>failures.push(error.message));
     await page.addInitScript(color=>localStorage.setItem('skaz-theme',color),theme);
     const result=scenario?await scenario.inspect(page,profile,store):await inspect(page,route,profile);
     rows.push(...result);
     assert.deepEqual(failures,[]);
    }finally{await page.close();}
   }
   assert.equal(store.read().revision,base.revision+(scenario?.writes??0));
   assert.deepEqual(store.read().context,base.context);
  }finally{
   if(server.listening){server.closeAllConnections();await new Promise(ok=>server.close(ok));}
   store.close();
  }
 }
 if(scenario){
  assert.equal(rows.length,profiles.length*scenario.count);
 }else{
  assert.equal(rows.length,profiles.length*18);
  assert.equal(rows.filter(row=>row.rotated).length,25);
  if(mode!=='observe')assert.ok(rows.some(row=>row.readingTop===0&&row.target==='inventory'&&row.width===844&&!row.suffix));
 }
 console.log(rows.length+' transitions');
}finally{
 await browser.close();
 writeFileSync(join(output,'edge.json'),JSON.stringify({browser:browser.version(),rows},null,2)+'\n');
}
