import {createRequire} from 'node:module';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {join,resolve} from 'node:path';
import {mkdirSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';

const [playwright,output,mode,...extra]=process.argv.slice(2);
if(!playwright||!output||(mode&&!['--observe','--large-type','--play'].includes(mode))||extra.length){
 throw new Error('Usage: node scripts/verify-personal-screens-replay-252.mjs ABSOLUTE_PLAYWRIGHT_PACKAGE_JSON REPORT_DIR [--observe|--large-type|--play]');
}
const verify=mode!=='--observe',largeType=mode==='--large-type',playOnly=mode==='--play';
const repo=fileURLToPath(new URL('../',import.meta.url));
const {chromium}=createRequire(resolve(playwright))('playwright');
const get=path=>import(pathToFileURL(join(repo,path)).href);
const {createFieldFixture}=await get('scripts/field-fixture.mjs');
const {createApp}=await get('server/app.mjs');
const origin='http://127.0.0.1:4337';
const profiles=playOnly?[
 {width:1512,height:982,theme:'polar',route:'play',root:'#play-content',card:'[data-play-read="spell"]'},
 {width:390,height:844,theme:'atlas',route:'play',root:'#play-content',card:'[data-play-read="spell"]'},
 {width:820,height:1180,theme:'coal',route:'play',root:'#play-content',card:'[data-play-read="spell"]'},
]:largeType?[
 {width:700,height:212,theme:'coal',route:'spells',root:'#personal-spell-results',card:'[data-personal-spell]'},
 {width:320,height:568,theme:'atlas',route:'inventory',root:'#inventory-page',card:'[data-inventory-read]'},
]:[
 {width:1512,height:982,theme:'polar',route:'spells',root:'#personal-spell-results',card:'[data-personal-spell]'},
 {width:390,height:844,theme:'atlas',route:'spells',root:'#personal-spell-results',card:'[data-personal-spell]'},
 {width:820,height:1180,theme:'coal',route:'inventory',root:'#inventory-page',card:'[data-inventory-read]'},
];
const resource=request=>request.method()==='POST'&&request.url().endsWith('/api/resources/change');

async function inspect(page,profile){
 return page.evaluate(({root,card})=>{
  const region=document.querySelector(root);
  return {status:document.querySelector('#sync-status')?.dataset.status,
   rows:region?.querySelectorAll(card).length,
   heading:document.querySelector('.play-heading h1')?.textContent,
   info:region?.querySelector('[role=status],.notice,.empty')?.textContent.trim(),
   retry:!!region?.querySelector('#personal-spell-retry,#play-retry'),
   round:document.querySelector('#play-round-label')?.textContent,
   items:region?.querySelectorAll('[data-play-read="item"]').length,
   cardLabel:region?.querySelector(card)?.getAttribute('aria-label')};
 },profile);
}

async function scenario(browser,profile){
 const store=createFieldFixture();
 const server=createApp(store);
 let context,finishFirst,finishSecond;
 const mutationIds=[];
 try{
  await new Promise((ok,fail)=>{server.once('error',fail);server.listen(4337,'127.0.0.1',ok)});
  context=await browser.newContext({viewport:{width:profile.width,height:profile.height},hasTouch:!largeType&&profile.width<1000,forcedColors:largeType?'active':'none'});
  const page=await context.newPage();
  page.setDefaultTimeout(7500);
  await page.addInitScript(theme=>localStorage.setItem('skaz-theme',theme),profile.theme);
  await page.goto(origin+'/#'+profile.route);
  await page.locator('#sync-status[data-status=ready]').waitFor();
  if(playOnly){
   await page.locator('#play-battle-toggle').press('Enter');
   await page.locator('#play-next-round').press('Enter');
   await page.locator('#play-content [data-play-read="item"]').first().waitFor();
  }
  await page.locator(profile.root+' '+profile.card).first().waitFor();
  const old=store.read(),initial=await inspect(page,profile);
  const first=new Promise(resolve=>{finishFirst=resolve;});
  const second=new Promise(resolve=>{finishSecond=resolve;});
  let receipt;
  await page.route('**/api/resources/change',async route=>{
   mutationIds.push(route.request().postDataJSON().mutationId);
   if(mutationIds.length===1){
    const recorded=await route.fetch();
    receipt=recorded.status();
    await recorded.dispose();
    await first;
    await route.abort('failed');
   }else{
    await second;
    await route.continue();
   }
  });
  await page.locator('#workspace-health').press('Enter');
  await page.locator('#hp-value').fill('3');
  await page.locator('#apply-hp').press('Enter');
  await page.locator('#sync-status[data-status=resource-pending]').waitFor();
  await page.waitForFunction(()=>document.getElementById('resource-send')?.getAttribute('aria-disabled')==='true');
  finishFirst();
  await page.waitForFunction(()=>document.getElementById('resource-send')?.getAttribute('aria-disabled')!=='true');
  assert.equal(receipt,200);
  assert.equal(store.read().state.hp,37);
  assert.equal(store.read().revision,old.revision+1);
  const lost=await inspect(page,profile);

  const repeated=page.waitForRequest(resource);
  await page.reload();
  await repeated;
  await page.locator('#sync-status[data-status=resource-pending]').waitFor();
  if(playOnly)await page.locator('#play-content [role=status]').filter({hasText:'Заклинания и расходники появятся'}).waitFor();
  let bookInput;
  if(verify&&profile.route==='spells'){
   await page.locator('.book-filters summary').press('Enter');
   bookInput=page.locator('#personal-spell-search input[name=q]');
   await bookInput.fill('Щит');
   await bookInput.evaluate(input=>input.setSelectionRange(1,3));
  }
  const inReplay=await inspect(page,profile);
  await page.screenshot({path:join(output,profile.route+'-'+profile.width+'-retry.png'),scale:'css'});
  const response=page.waitForResponse(r=>resource(r.request()));
  finishSecond();
  assert.equal((await response).status(),200);
  await page.locator('#sync-status[data-status=ready]').waitFor();
  let recovered=true;
  try{await page.locator(profile.root+' '+profile.card).first().waitFor({timeout:3000});}
  catch(error){if(verify)throw error;recovered=false;}
  if(playOnly){
   await page.locator('#play-content [data-play-read="item"]').first().waitFor();
   await page.locator('#play-content [data-play-cast]:not([disabled])').first().waitFor();
  }
  const ready=await inspect(page,profile);
  await page.screenshot({path:join(output,profile.route+'-'+profile.width+'-ready.png'),scale:'css'});
  assert.equal(mutationIds.length,2);
  assert.equal(mutationIds[0],mutationIds[1]);
  assert.equal(store.read().revision,old.revision+1);
  assert.deepEqual(store.read().context,old.context);
  let field=null;
  if(verify){
   assert.equal(ready.rows,initial.rows);
   assert.equal(inReplay.rows,0);
   assert.equal(inReplay.retry,false);
   assert.match(inReplay.info,/после подтверждения или сверки очереди/);
   assert.equal(ready.retry,false);
   if(playOnly){
    assert.equal(initial.round,'2');
    assert.equal(inReplay.round,initial.round);
    assert.equal(ready.round,initial.round);
    assert.equal(inReplay.items,0);
    assert.equal(ready.items,initial.items);
   }
   if(bookInput){
    field=await bookInput.evaluate(input=>({hasFocus:document.activeElement===input,value:input.value,selection:[input.selectionStart,input.selectionEnd]}));
    assert.deepEqual(field,{hasFocus:true,value:'Щит',selection:[1,3]});
   }
  }
  return {profile,initial,lost,inReplay,ready,recovered,field,serverWrites:store.read().revision-old.revision};
 }finally{
  finishFirst?.();finishSecond?.();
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
  const result=await scenario(browser,profile);
  results.push(result);console.log(JSON.stringify(result));
 }
 writeFileSync(join(output,'edge.json'),JSON.stringify({browser:browser.version(),results},null,2)+String.fromCharCode(10));
}finally{await browser.close();}
