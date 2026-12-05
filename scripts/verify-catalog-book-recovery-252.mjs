import {createRequire} from 'node:module';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {join,resolve} from 'node:path';
import {mkdirSync,writeFileSync,readFileSync} from 'node:fs';
import assert from 'node:assert/strict';

const [playwright,output,mode,...extra]=process.argv.slice(2);
if(!playwright||!output||(mode&&mode!=='--observe')||extra.length){
 throw new Error('Usage: node scripts/verify-catalog-book-recovery-252.mjs ABSOLUTE_PLAYWRIGHT_PACKAGE_JSON REPORT_DIR [--observe]');
}
const repo=fileURLToPath(new URL('../',import.meta.url));
const verify=mode!=='--observe';
const {chromium}=createRequire(resolve(playwright))('playwright');
const get=path=>import(pathToFileURL(join(repo,path)).href);
const {createFieldFixture}=await get('scripts/field-fixture.mjs');
const {createApp}=await get('server/app.mjs');
const {createArtLibrary}=await get('server/art-library.mjs');
const artLibrary=createArtLibrary(JSON.parse(readFileSync(join(repo,'catalog/art-manifest.json'))),{base:repo});
const origin='http://127.0.0.1:4337';
const isResource=r=>r.request().method()==='POST'&&r.url().endsWith('/api/resources/change');

async function state(page){
 return page.evaluate(()=>{
  const catalog=document.querySelector('#catalog-results');
  return {
   count:catalog?.querySelectorAll('.catalog-tile').length,
   empty:catalog?.querySelector('.empty')?.textContent,
   partial:catalog?.querySelector('.catalog-home-group:last-child p')?.textContent,
   groups:[...catalog?.querySelectorAll('.catalog-home-group h2')||[]].map(n=>n.textContent),
   books:catalog?.querySelectorAll('[data-catalog-book]').length,
   locked:[...catalog?.querySelectorAll('[data-catalog-book]')||[]].every(button=>button.getAttribute('aria-disabled')==='true'),
   sameCard:window.queueCard===catalog?.querySelector('.catalog-tile'),
   sameImage:window.queueImage===catalog?.querySelector('.catalog-tile img'),
   status:document.querySelector('#sync-status')?.dataset.status
  };
 });
}

async function scenario(browser,{width,height,theme,reload}){
 const store=createFieldFixture();
 const server=createApp(store,{artLibrary});
 let context,finishFirst,finishSecond;
 const recoveries=[];
 try{
  await new Promise((ok,fail)=>{server.once('error',fail);server.listen(4337,'127.0.0.1',ok)});
  context=await browser.newContext({viewport:{width,height},hasTouch:width<1000});
  const page=await context.newPage();
  page.setDefaultTimeout(7500);
  await page.addInitScript(theme=>localStorage.setItem('skaz-theme',theme),theme);
  await page.goto(origin+'/#library');
  await page.locator('#sync-status[data-status=ready]').waitFor();
  const tile=page.locator('#catalog-results .catalog-tile-open').first();
  await tile.waitFor();
  await tile.press('Enter');
  await page.locator('dialog[open] #catalog-detail-title').waitFor();
  await page.keyboard.press('Escape');
  await page.evaluate(()=>{
   window.queueCard=document.querySelector('#catalog-results .catalog-tile');
   window.queueImage=window.queueCard.querySelector('img');
  });
  const first=new Promise(resolve=>{finishFirst=resolve;});
  const second=new Promise(resolve=>{finishSecond=resolve;});
  let receipt;
  await page.route('**/api/resources/change',async route=>{
   recoveries.push(route.request().postDataJSON().mutationId);
   if(recoveries.length===1){
    const committed=await route.fetch();
    receipt=committed.status();
    await committed.dispose();
    await first;
    await route.abort('failed');
   }else{
    await second;
    await route.continue();
   }
  });
  const initial=store.read();
  await page.locator('#workspace-health').press('Enter');
  await page.locator('#hp-value').fill('3');
  await page.locator('#apply-hp').press('Enter');
  await page.locator('#sync-status[data-status=resource-pending]').waitFor();
  await page.waitForFunction(()=>document.getElementById('resource-send')?.getAttribute('aria-disabled')==='true');
  finishFirst();
  await page.waitForFunction(()=>document.getElementById('resource-send')?.getAttribute('aria-disabled')!== 'true');
  assert.equal(receipt,200);
  assert.equal(store.read().state.hp,37);
  assert.equal(store.read().revision,initial.revision+1);
  const lost=await state(page);
  assert.equal(lost.sameCard,true);
  assert.equal(lost.sameImage,true);
  assert.equal(lost.locked,true);

  const repeated=page.waitForRequest(r=>r.method()==='POST'&&r.url().endsWith('/api/resources/change'));
  const response=page.waitForResponse(isResource);
  if(reload)await page.reload();
  else{
   await page.locator('#sync-status').click();
   await page.locator('#resource-send').press('Enter');
  }
  await repeated;
  await page.locator('#sync-status[data-status=resource-pending]').waitFor();
  await page.waitForFunction(()=>document.querySelector('#catalog-results')?.getAttribute('aria-busy')==='false');
  const retry=await state(page);
  await page.screenshot({path:join(output,String(width)+'-retry.png'),scale:'css'});
  let readTitle,focusAfter;
  if(verify&&reload){
   await tile.press('Enter');
   const title=page.locator('dialog[open] #catalog-detail-title');
   await title.waitFor();
   readTitle=await title.textContent();
   assert.equal(await page.locator('#catalog-add-spell').isDisabled(),true);
   await page.locator('dialog[open] [data-catalog-section="catalog-body-title"]').focus();
  }
  finishSecond();
  assert.equal((await response).status(),200);
  await page.locator('#sync-status[data-status=ready]').waitFor();
  if(verify&&reload){
   const reader=page.locator('dialog[open] #catalog-detail-title');
   assert.equal(await reader.textContent(),readTitle);
   await page.locator('#catalog-add-spell:not([disabled])').waitFor();
   assert.equal(await page.locator('#catalog-add-spell').isDisabled(),false);
   assert.equal(await page.locator('dialog[open] [data-catalog-section="catalog-body-title"]').evaluate(button=>button===document.activeElement),true);
   await page.keyboard.press('Escape');
   await page.locator('dialog[open]').waitFor({state:'hidden'});
   focusAfter=await page.evaluate(()=>document.activeElement?.getAttribute('aria-label'));
   assert.equal(focusAfter,'Открыть: '+readTitle);
  }
  if(verify){
   await page.locator('#catalog-results [data-catalog-book]').first().waitFor();
   await page.waitForFunction(()=>document.querySelector('#catalog-results [data-catalog-book]')?.getAttribute('aria-disabled')!== 'true');
  }else await page.waitForFunction(()=>document.querySelector('#catalog-results')?.getAttribute('aria-busy')==='false');
  const complete=await state(page);
  assert.equal(recoveries.length,2);
  assert.equal(recoveries[0],recoveries[1]);
  assert.equal(store.read().revision,initial.revision+1);
  assert.equal(store.read().state.hp,37);
  assert.deepEqual(store.read().context,initial.context);
  if(verify){
   assert.equal(retry.empty,undefined);
   assert.ok(retry.count>0);
   if(reload)assert.match(retry.partial,/после подтверждения или сверки/);
   assert.equal(retry.locked,true);
   assert.equal(complete.locked,false);
  }
  return {width,height,theme,reload,lost,retry,complete,readTitle,focusAfter,serverWrites:store.read().revision-initial.revision};
 }finally{
  finishFirst?.();finishSecond?.();
  await context?.close();
  if(server.listening){server.closeAllConnections();await new Promise(ok=>server.close(ok));}
  store.close();
 }
}

mkdirSync(output,{recursive:true});
const browser=await chromium.launch({channel:'msedge'});
try{
 const results=[];
 for(const profile of [{width:1512,height:982,theme:'polar',reload:false},{width:820,height:1180,theme:'atlas',reload:true},{width:390,height:844,theme:'coal',reload:true}]){
  const result=await scenario(browser,profile);
  results.push(result);console.log(JSON.stringify(result));
 }
 writeFileSync(join(output,'edge.json'),JSON.stringify({browser:browser.version(),results},null,2)+String.fromCharCode(10));
}finally{await browser.close();}
