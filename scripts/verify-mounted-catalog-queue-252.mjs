import {createRequire} from 'node:module';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {join,resolve} from 'node:path';
import {readFileSync,mkdirSync,writeFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import assert from 'node:assert/strict';

const [playwright,output,mode,...extra]=process.argv.slice(2);
if(!playwright||!output||(mode&&mode!=='--observe')||extra.length){
 throw new Error('Usage: node scripts/verify-mounted-catalog-queue-252.mjs ABSOLUTE_PLAYWRIGHT_PACKAGE_JSON REPORT_DIR [--observe]');
}
const repo=fileURLToPath(new URL('../',import.meta.url));
const {chromium}=createRequire(resolve(playwright))('playwright');
const get=path=>import(pathToFileURL(join(repo,path)).href);
const {createFieldFixture}=await get('scripts/field-fixture.mjs');
const {createApp}=await get('server/app.mjs');
const {createArtLibrary}=await get('server/art-library.mjs');
const artLibrary=createArtLibrary(JSON.parse(readFileSync(join(repo,'catalog/art-manifest.json'))),{base:repo});
const origin='http://127.0.0.1:4337';
const selectors={form:'#catalog-search',input:'#catalog-search input[name=q]',results:'#catalog-results',card:'#catalog-results article.catalog-tile',image:'#catalog-results article.catalog-tile img',book:'#catalog-results article.catalog-tile [data-catalog-book]',action:'#catalog-results article.catalog-tile [data-catalog-entry]',status:'#sync-status'};
const turn=page=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
const resourceRequest=r=>r.request().method()==='POST'&&r.url().endsWith('/api/resources/change');

async function inspect(page,remember=false){
 return page.evaluate(({selectors,remember})=>{
  const nodes=Object.fromEntries(Object.entries(selectors).map(([name,value])=>[name,document.querySelector(value)]));
  if(remember)window.catalogProbeNodes=nodes;
  const old=window.catalogProbeNodes;
  const input=nodes.input,dialog=document.querySelector('dialog[open]');
  return {same:Object.fromEntries(Object.keys(nodes).map(name=>[name,old[name]===nodes[name]])),
   draft:input?.value,selection:input?[input.selectionStart,input.selectionEnd]:null,
   focus:document.activeElement?.id||document.activeElement?.outerHTML.split('>').at(0)?.slice(0,125),
   count:document.querySelectorAll(selectors.card).length,ready: nodes.results?.getAttribute('aria-busy'),
   pending: nodes.results?.getAttribute('data-catalog-previous'),
   bookLocked:nodes.book?.getAttribute('aria-disabled')==='true',
   title:nodes.card?.querySelector('.catalog-tile-heading strong')?.textContent,
   picture:nodes.image?.getAttribute('src'),
   detail:dialog?.querySelector('#catalog-detail-title')?.textContent,
   detailButton:dialog?.querySelector('#catalog-add-spell,#catalog-add-inventory')?.disabled,spellNotice:dialog?.querySelector('#catalog-book-status')?.textContent,
   liveStatus:document.querySelector('#sync-status')?.dataset.status
  };
 },{selectors,remember});
}

async function scenario(browser,{outcome,entryMode,width,height,theme}){
 const item=entryMode==='item';
 const detail=entryMode==='detail'||item;
 const detailControl=item?'#catalog-add-inventory':'#catalog-add-spell';
 const store=createFieldFixture();
 const server=createApp(store,{artLibrary});
 let context,releaseResult;
 try{
  await new Promise((ok,fail)=>{server.once('error',fail);server.listen(4337,'127.0.0.1',ok)});
  context=await browser.newContext({viewport:{width,height},hasTouch:width<1000});
  const page=await context.newPage();
  page.setDefaultTimeout(7500);
  await page.addInitScript(theme=>localStorage.setItem('skaz-theme',theme),theme);
  await page.goto(origin+'/#library');
  await page.locator('#sync-status[data-status=ready]').waitFor();
  await page.locator(selectors.card).first().waitFor();
  if(entryMode!=='home'){
   await page.locator(item?'[data-catalog-kind="item"]':'[data-catalog-kind="spell"]').press('Enter');
   const query=item?'Potion of Healing':'Shield';
   await page.locator(selectors.input).fill(query);
   const search=page.waitForResponse(r=>r.url().includes('/api/catalog?')&&new URL(r.url()).searchParams.get('q')===query);
   await page.locator(selectors.input).press('Enter');await search;
   await page.getByText(item?'Зелье лечения':'Щит',{exact:true}).first().waitFor();
  }
  await page.waitForFunction(()=>document.querySelector('#catalog-results')?.getAttribute('aria-busy')==='false');
  await page.waitForFunction(()=>{const img=document.querySelector('#catalog-results .catalog-tile img');return img?.complete&&img.naturalWidth>0;});
  const first=await inspect(page,true);
  assert.ok(first.count>0);
  const old=store.read();
  const barrier=new Promise(resolve=>{releaseResult=resolve;});
  let resourcePosts=0;
  page.on('request',request=>{if(request.method()==='POST'&&request.url().endsWith('/api/resources/change'))resourcePosts++;});
  await page.route('**/api/resources/change',async route=>{
   await barrier;
   if(outcome==='denied')await route.fulfill({status:403,json:{error:'Вымышленный отказ доступа'}});
   else await route.continue();
  },{times:1});
  await page.locator('#workspace-health').click();
  await page.locator('#hp-value').fill('3');
  if(outcome==='conflict')store.update({state:{...old.state,hp:39},label:'Внешнее сохранение вымышленного героя',mutationId:randomUUID(),expectedRevision:old.revision});
  const response=page.waitForResponse(resourceRequest);
  await Promise.all([
   page.waitForRequest(request=>request.method()==='POST'&&request.url().endsWith('/api/resources/change')),
   page.locator('#apply-hp').press('Enter')
  ]);
  await page.locator('dialog[open]').waitFor({state:'hidden'});
  if(detail){
   await page.waitForFunction(()=>document.querySelector('#catalog-results')?.getAttribute('aria-busy')==='false');
   await page.locator(selectors.action).first().press('Enter');
   await page.locator('dialog[open] #catalog-detail-title').waitFor();
   await page.locator('dialog[open] [data-catalog-section="catalog-body-title"]').focus();
  }else if(entryMode==='card'){
   await page.locator(selectors.action).first().focus();
  }else{
   await page.locator(selectors.input).evaluate(input=>{
    input.focus({preventScroll:true});
    if(input.value)input.setSelectionRange(1,4);
   });
  }
  await turn(page);
  const pending=await inspect(page);
  releaseResult();
  assert.equal((await response).status(),outcome==='conflict'?409:outcome==='denied'?403:200);
  const state=outcome==='conflict'?'resource-conflict':outcome==='denied'?'denied':'ready';
  await page.locator('#sync-status[data-status='+state+']').waitFor();
  await page.waitForFunction(()=>document.querySelector('#catalog-results')?.getAttribute('aria-busy')==='false');
  await turn(page);
  const settled=await inspect(page);
  await page.screenshot({path:join(output,entryMode+'-'+outcome+'-'+width+'.png'),scale:'css'});
  const trace={outcome,entryMode,width,height,theme,first,pending,settled};
  if(mode!=='--observe'&&outcome==='denied'){
   assert.equal(settled.same.results,false);
   assert.equal(settled.detailButton,true);
  }
  if(mode!=='--observe'&&outcome!=='denied'){
   for(const stage of [pending,settled]){
    for(const node of ['form','input','results','card','image','book','action'])assert.equal(stage.same[node],true,JSON.stringify(trace));
    assert.equal(stage.count,first.count);
    assert.equal(stage.picture,first.picture);
    assert.equal(stage.draft,first.draft);
    if(!item)assert.equal(stage.bookLocked,stage===pending||outcome==='conflict');
    if(detail){
     assert.equal(stage.detail,pending.detail);
     assert.equal(stage.detailButton,stage===pending||outcome==='conflict');
     assert.match(stage.focus,/data-catalog-section="catalog-body-title"/);
    }else if(entryMode==='card'){
     assert.match(stage.focus,/class="catalog-tile-open"/);
    }else{
     assert.match(stage.focus,/<input name=.q./);
     if(entryMode==='search')assert.deepEqual(stage.selection,[1,4]);
    }
   }
   if(outcome==='success'&&detail){
    const button=page.locator(detailControl);
    if(width<1000)await button.tap();
    else await button.click();
    await page.locator(item?'dialog[open] #inventory-add-form':'dialog[open] #spellbook-form').waitFor();
    await page.keyboard.press('Escape');
   }
   if(outcome==='conflict'){
    if(detail){
     if(!item)assert.match(settled.spellNotice,/сверь очередь/);
     await page.keyboard.press('Escape');
    }
    await page.locator(selectors.action).first().press('Enter');
    await page.locator('dialog[open] #catalog-detail-title').waitFor();
    assert.equal(await page.locator(detailControl).isDisabled(),true);
    await page.keyboard.press('Escape');
    await page.locator('#sync-status').click();
    await page.locator('#resource-review').click();
    await page.locator('#resource-review-accept').click();
    await page.locator('#sync-status[data-status=ready]').waitFor();
    if(!item)await page.waitForFunction(()=>document.querySelector('#catalog-results [data-catalog-book]')?.getAttribute('aria-disabled')!== 'true');
    assert.equal(store.read().revision,old.revision+1);
   }
  }
  assert.equal(resourcePosts,1);
  assert.equal(store.read().state.hp,outcome==='conflict'?39:outcome==='denied'?40:37);
  return trace;
 }finally{
  releaseResult?.();
  await context?.close();
  if(server.listening){server.closeAllConnections();await new Promise(ok=>server.close(ok));}
  store.close();
 }
}

mkdirSync(output,{recursive:true});
const browser=await chromium.launch({channel:'msedge'});
try{
 const results=[];
 for(const [width,height,theme,entryMode] of [[1512,982,'polar','home'],[1180,820,'coal','card'],[820,1180,'coal','search'],[390,844,'atlas','detail'],[390,844,'polar','item']]){
  for(const outcome of entryMode==='item'?['conflict','success','denied']:['conflict','success']){
   const trace=await scenario(browser,{width,height,theme,entryMode,outcome});
   results.push(trace);console.log(JSON.stringify(trace));
  }
 }
 writeFileSync(join(output,'edge.json'),JSON.stringify({browser:browser.version(),results},null,2)+String.fromCharCode(10));
}finally{await browser.close();}
