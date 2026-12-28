import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {randomUUID} from 'node:crypto';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
const [playwright,output,...flags]=process.argv.slice(2);
if(!playwright||!output||flags.some(flag=>!['--large-type','--retry','--rotate','--deny-first'].includes(flag))){
 throw new Error('Usage: node scripts/verify-mounted-inventory-conflict-252.mjs ABSOLUTE_PLAYWRIGHT_PACKAGE_JSON REPORT_DIR [--large-type] [--retry] [--rotate] [--deny-first]');
}
const largeType=flags.includes('--large-type');
const rotate=flags.includes('--rotate');
const denyFirst=flags.includes('--deny-first');
const retryMode=denyFirst||rotate||flags.includes('--retry');
const repo=fileURLToPath(new URL('../',import.meta.url));
const require=createRequire(resolve(playwright));
const {chromium}=require('playwright');
const imported=async path=>import(pathToFileURL(join(repo,path)).href);
const {createFieldFixture}=await imported('scripts/field-fixture.mjs');
const {createApp}=await imported('server/app.mjs');
const {createArtLibrary}=await imported('server/art-library.mjs');
const artLibrary=createArtLibrary(JSON.parse(readFileSync(join(repo,'catalog/art-manifest.json'))),{base:repo});
const origin='http://127.0.0.1:4337';
const sizes=largeType?[
 {width:320,height:568,focus:'search'},
 {width:700,height:212,focus:'charge'},
]:[
 {width:390,height:844,focus:'search'},
 {width:820,height:1180,focus:'card'},
 {width:1180,height:820,focus:'quantity'},
 {width:1512,height:982,focus:'charge'},
];
const profiles=['polar','coal','atlas'].flatMap(theme=>sizes.map(size=>({...size,theme})));
const selectors={
 root:'#inventory-page', title:'#inventory-view', header:'.play-heading h1', toolbar:'.inventory-quick-filters',
 form:'#inventory-search', search:'#inventory-query', list:'.inventory-grid',
 card:'#inventory-page button[data-inventory-read]', quantity:'#inventory-page [data-inventory-delta="1"]',
 charge:'#inventory-page [data-inventory-charges]', add:'#inventory-add-item'
};
const ready=page=>page.locator('#sync-status[data-status=ready]').waitFor();
const go=(page,dest)=>page.locator(':is(.sidebar nav,.bottomnav) button[data-page="'+dest+'"]:visible').click();
const turn=page=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));

async function state(page,initial,focus){
 return page.evaluate(({selectors,initial,focus})=>{
  const nodes=Object.fromEntries(Object.entries(selectors).map(([name,selector])=>[name,document.querySelector(selector)]));
  nodes.art=nodes.card?.querySelector('img')??null;
  nodes.chargeRead=nodes.charge?.closest('.inventory-item')?.querySelector('[data-inventory-read]')??null;
  if(initial)window.openInventoryProbe=nodes;
  const boxes=Object.fromEntries(Object.entries(nodes).map(([name,element])=>{
   const box=element?.getBoundingClientRect();
   return [name,box?[box.x,box.y,box.width,box.height]:null];
  }));
  const {search,quantity,charge,add}=nodes;
  return {
   boxes,identities:Object.fromEntries(Object.entries(nodes).map(([key,node])=>[key,node!==null&&window.openInventoryProbe[key]===node])),
   focus:document.activeElement===nodes[focus],
   focusChargeRow:document.activeElement===nodes.chargeRead,
   active:{id:document.activeElement?.id,tag:document.activeElement?.tagName,aria:document.activeElement?.getAttribute('aria-label')},
   query:search?.value,selection:search?[search.selectionStart,search.selectionEnd]:null,
   quantityDisabled:quantity?.getAttribute('aria-disabled'),chargeDisabled:charge?.disabled,addDisabled:add?.disabled,
   scrollY,artLoaded:Boolean(nodes.art?.naturalWidth)
  };
 },{selectors,initial,focus});
}

async function run(browser,profile){
 const store=createFieldFixture();
 const wand='srd51:2014:item:wand-of-secrets';
 const seed=store.read();
 store.addInventory({catalogId:wand,characterId:seed.context.characterId,quantity:1,expectedRevision:seed.revision,mutationId:randomUUID()});
 const server=createApp(store,{artLibrary});
 let context,finish;
 try{
  await new Promise((ok,fail)=>{server.once('error',fail);server.listen(4337,'127.0.0.1',ok)});
  context=await browser.newContext({viewport:{width:profile.width,height:profile.height},hasTouch:!largeType&&profile.width<1000,forcedColors:largeType?'active':'none'});
  const page=await context.newPage();
  page.setDefaultTimeout(7500);
  await page.addInitScript(theme=>localStorage.setItem('skaz-theme',theme),profile.theme);
  await page.goto(origin+'/#play');
  await ready(page);
  await page.locator('#play-battle-toggle').click();
  const slot=page.locator('button[data-resource=slot1][data-delta="-1"]').last();
  await slot.waitFor();
  await page.locator('[data-play-cast]').first().waitFor();
  await page.locator('[data-play-read=item]').first().waitFor();
  const response=page.waitForResponse(r=>r.request().method()==='POST'&&r.url().endsWith('/api/resources/change'));
  let started;
  const sent=new Promise(resolve=>{started=resolve;});
  const barrier=new Promise(resolve=>{finish=resolve;});
  await page.route('**/api/resources/change',async route=>{
   const result=await route.fetch();
   started();
   await barrier;
   await route.fulfill({response:result});
  });
  const commands=[];
  const imageRequests=[];
  page.on('request',req=>{
   if(req.method()==='POST')commands.push(req.url());
   if(req.resourceType()==='image')imageRequests.push(req.url());
  });
  const original=store.read();
  store.update({state:{...original.state,hp:original.state.hp-1},label:'Изменение из другой вкладки вымышленного героя',mutationId:randomUUID(),expectedRevision:original.revision});
  if(!largeType&&profile.width===390)await slot.tap();
  else await slot.press('Enter');
  await sent;
  await go(page,'inventory');
  await page.waitForURL(/#inventory$/);
  const card=page.locator(selectors.card).first();
  await card.waitFor();
  await card.scrollIntoViewIfNeeded();
  await page.waitForFunction(select=>document.querySelector(select)?.querySelector('img')?.naturalWidth>0,selectors.card);
  const input=page.locator(selectors.search);
  await input.fill('Potion draft');
  await input.evaluate(el=>el.setSelectionRange(2,7));
  if(profile.focus!=='search')await page.locator(selectors[profile.focus]).first().focus();
  await turn(page);
  const pending=await state(page,true,profile.focus);
  assert.equal(pending.focus,true);
  assert.equal(pending.artLoaded,true);
  await page.screenshot({path:join(output,profile.width+'-'+profile.theme+'-pending.png'),scale:'css'});
  const artBefore=imageRequests.length;
  finish();
  assert.equal((await response).status(),409);
  await page.locator('#sync-status[data-status=resource-conflict]').waitFor();
  await turn(page);
  const conflict=await state(page,false,profile.focus);
  assert.ok(Object.values(conflict.identities).every(Boolean),JSON.stringify(conflict));
  assert.equal(profile.focus==='charge'?conflict.focusChargeRow:conflict.focus,true);
  assert.equal(conflict.query,pending.query);
  assert.deepEqual(conflict.selection,pending.selection);
  assert.equal(conflict.scrollY,pending.scrollY);
  assert.deepEqual(conflict.boxes,pending.boxes);
  assert.equal(conflict.quantityDisabled,'true');
  assert.equal(conflict.chargeDisabled,true);
  assert.equal(conflict.addDisabled,true);
  await page.screenshot({path:join(output,profile.width+'-'+profile.theme+'-conflict.png'),scale:'css'});
  const artRequestsAfter=imageRequests.length-artBefore;
  const chargedCard=page.locator('#inventory-page .inventory-item')
   .filter({has:page.locator('[data-inventory-charges]')}).first().locator('[data-inventory-read]');
  await page.locator(selectors.quantity).first().evaluate(button=>button.click());
  assert.equal(await page.locator('dialog[open]').count(),0);
  await chargedCard.press('Enter');
  const chargeInDialog=page.locator('dialog[open] #inventory-charges');
  await chargeInDialog.waitFor();
  const readOnly=await chargeInDialog.isDisabled();
  assert.equal(readOnly,true);
  await page.keyboard.press('Escape');
  await page.locator('dialog[open]').waitFor({state:'hidden'});
  assert.equal(await chargedCard.evaluate(el=>el===document.activeElement),true);
  await input.fill('Potion of Healing');
  await input.press('Enter');
  assert.equal(await page.locator(selectors.card).count(),1);
  assert.match(await card.getAttribute('aria-label'),/Зелье лечения/);
  await input.fill('Поиск черновик');
  await input.focus();
  await input.evaluate(el=>el.setSelectionRange(3,5,'backward'));
  const signature=async()=>page.evaluate(s=>{
   const el=document.querySelector(s.search),card=document.querySelector(s.card);
   return [el?.value,el?.selectionStart,el?.selectionEnd,el?.selectionDirection,card?.getAttribute('aria-label'),document.querySelectorAll(s.card).length,document.activeElement?.id,window.scrollY];
  },selectors);
  await turn(page);
  const old=await signature();
  const oldNode=await input.elementHandle();
  await page.locator('#sync-status').click();
  await page.locator('#resource-review').click();
  const remove=profile.theme==='coal';
  if(remove){
   await page.locator('#resource-review-accept').waitFor();
   const fresh=store.read();
   store.removeInventory({catalogId:wand,characterId:fresh.context.characterId,quantity:1,expectedRevision:fresh.revision,mutationId:randomUUID()});
   await page.locator('#resource-review-accept').click();
   await page.getByRole('button',{name:'Сверить заново'}).click();
  }
  const denied=denyFirst||profile.theme==='atlas';
  let reads=0;
  const overlaps=[];
  if(retryMode)await page.route('**/api/inventory',route=>{
   reads++;
   if(reads===1){
    if(!denyFirst)return route.abort();
    const status={polar:401,coal:404,atlas:403}[profile.theme];
    return route.fulfill({status,json:{error:'No access'}});
   }
   if(reads===2)return route.fulfill({status:denied&&!denyFirst?403:503,json:{error:'Unavailable'}});
   return route.continue();
  });
  await page.getByRole('button',{name:'Принять сервер и архивировать очередь'}).click();
  await ready(page);
  if(retryMode){
   const retry=page.locator('#inventory-retry');
   for(let attempt=1;attempt<=2;attempt++){
    await retry.waitFor();
    assert.equal(reads,attempt);
    assert.match(await page.locator('#inventory-page [data-inventory-receipt]').innerText(),/Версия принята. Очередь в архиве/);
    assert.equal(await page.locator('#toast.show').count(),0);
    assert.equal(await input.count(),0);
    assert.equal(await page.locator(selectors.card).count(),0);
    const alert=page.locator('#inventory-page [role=alert]');
    assert.match(await alert.innerText(),denyFirst||(denied&&attempt===2)?/вход и доступ/:/соединение/);
    if(!rotate){
     await retry.press('Enter');
     continue;
    }
    if(attempt===1){
     await page.setViewportSize({width:profile.height,height:profile.width});
     await turn(page);
    }
    // Move from the menu (first failure) or the failed read (second) using Tab alone.
    for(let i=0;i<32&&!await retry.evaluate(el=>el===document.activeElement);i++)await page.keyboard.press('Tab');
    await turn(page);
    const reachable=await retry.evaluate(el=>{
     const r=el.getBoundingClientRect();
     return el===document.activeElement&&el===document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
    });
    assert.ok(reachable,`Retry after rotation: ${profile.width} ${profile.theme} attempt ${attempt}`);
    // Passive notices may cover text despite a successful hit test on the button.
    overlaps.push(await retry.evaluate(button=>{
     const toast=document.querySelector('#toast.show')?.getBoundingClientRect();
     const overlap=node=>{
      if(!toast)return 0;
      const range=document.createRange();
      range.selectNodeContents(node);
      const text=range.getBoundingClientRect();
      if(text.left>=toast.right||text.right<=toast.left)return 0;
      return Math.max(0,Math.min(text.bottom,toast.bottom)-Math.max(text.top,toast.top));
     };
     return {alertPx:overlap(document.querySelector('#inventory-page [role=alert]')),buttonPx:overlap(button)};
    }));
    assert.deepEqual(overlaps.at(-1),{alertPx:0,buttonPx:0});
    const covered=await retry.evaluate(button=>{
     const block=button.closest('[data-inventory-failure]').getBoundingClientRect();
     const crest=document.querySelector('#session-menu-trigger').getBoundingClientRect();
     const dock=document.querySelector('.bottomnav').getBoundingClientRect();
     const start=getComputedStyle(document.querySelector('#sync-status')).position==='fixed'?crest.bottom:0;
     const end=dock.height?dock.top:innerHeight;
     return block.height<=end-start&&(block.top<start||block.bottom>end);
    });
    assert.equal(covered,false,'The error and retry should fit between crest and dock');
    if(attempt===2)await page.screenshot({path:join(output,profile.width+'-'+profile.theme+'-retry.png'),scale:'css'});
    await page.keyboard.press('Enter');
   }
  }
  await page.locator(selectors.quantity+':not([aria-disabled="true"])').first().waitFor();
  await turn(page);
  if(retryMode){
   assert.equal(reads,3);
   assert.equal(await page.locator('[data-inventory-receipt]').count(),0);
   const restored=await signature();
   assert.deepEqual(restored.slice(4,7),[old[4],1,'inventory-page']);
   if(denied)assert.equal(restored[0],'Potion of Healing');
   else assert.deepEqual(restored.slice(0,4),old.slice(0,4));
   if(rotate){
    await page.keyboard.press('Tab');
    await turn(page);
    assert.ok(await page.evaluate(()=>document.querySelector('#inventory-page').contains(document.activeElement)
      &&document.activeElement.id!=='inventory-page'));
    await page.screenshot({path:join(output,profile.width+'-'+profile.theme+'-restored.png'),scale:'css'});
   }
  }else{
   // Removing the wand can shorten the page below the original scroll offset.
   const limit=await page.evaluate(()=>document.documentElement.scrollHeight-innerHeight);
   const expectedY=remove?Math.min(old[7],limit):old[7];
   assert.deepEqual(await signature(),[...old.slice(0,6),'session-menu-trigger',expectedY]);
   if(!remove)assert.equal(await oldNode.evaluate(e=>e.isConnected),true);
  }
  await input.fill('Wand of Secrets');
  await input.press('Enter');
  assert.equal(await page.locator(selectors.card).count(),remove?0:1);
  const final=store.read();
  assert.equal(final.revision,original.revision+(remove?2:1));
  assert.deepEqual(final.context,original.context);
  assert.equal(final.state.slots[1],original.state.slots[1]);
  assert.equal(commands.filter(url=>url.endsWith('/api/resources/change')).length,1);
  return {profile,retryMode,rotate,denyFirst,overlaps,reads,pending,conflict,artRequestsAfter,readOnly,revision:final.revision,commands};
 }finally{
  finish?.();
  await context?.close();
  if(server.listening){server.closeAllConnections();await new Promise(ok=>server.close(ok));}
  store.close();
 }
}

mkdirSync(output,{recursive:true});
const browser=await chromium.launch({channel:'msedge',args:largeType?['--blink-settings=minimumFontSize=24']:[]});
try{
 const results=[];
 for(const profile of profiles){
  const result=await run(browser,profile);
  results.push(result);
  console.log(profile.width,profile.theme,profile.focus,JSON.stringify({identities:result.conflict.identities,focus:result.conflict.focus,focusChargeRow:result.conflict.focusChargeRow,active:result.conflict.active,selection:result.conflict.selection,images:result.artRequestsAfter,readOnly:result.readOnly}));
 }
 writeFileSync(join(output,'edge.json'),JSON.stringify({browser:browser.version(),results},null,2)+'\n');
}finally{await browser.close();}
