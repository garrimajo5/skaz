import {createRequire} from 'node:module';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {join,resolve} from 'node:path';
import {mkdirSync,writeFileSync,readFileSync} from 'node:fs';
import assert from 'node:assert/strict';

const [playwright,output,mode,...extra]=process.argv.slice(2);
if(!playwright||!output||(mode&&!['--observe','--large-type','--search','--contrast','--contrast-large'].includes(mode))||extra.length){
 throw new Error('Usage: node scripts/verify-catalog-book-recovery-252.mjs ABSOLUTE_PLAYWRIGHT_PACKAGE_JSON REPORT_DIR [--observe|--large-type|--search|--contrast|--contrast-large]');
}
const repo=fileURLToPath(new URL('../',import.meta.url));
const verify=mode!=='--observe';
const contrastLarge=mode==='--contrast-large';
const contrast=mode==='--contrast'||contrastLarge;
const {ratio,composite}=createRequire(import.meta.url)('./theme-contrast.js');
const largeType=mode==='--large-type'||contrastLarge;
const searchRecovery=mode==='--search';
const {chromium}=createRequire(resolve(playwright))('playwright');
const get=path=>import(pathToFileURL(join(repo,path)).href);
const {createFieldFixture}=await get('scripts/field-fixture.mjs');
const {createApp}=await get('server/app.mjs');
const {createArtLibrary}=await get('server/art-library.mjs');
const artLibrary=createArtLibrary(JSON.parse(readFileSync(join(repo,'catalog/art-manifest.json'))),{base:repo});
const origin='http://127.0.0.1:4337';
const isResource=r=>r.request().method()==='POST'&&r.url().endsWith('/api/resources/change');

// Sample only pixels where removing the glyphs changes the rendered image.
// The CSS foreground (not anti-aliased edges) is compared with the exposed backdrop.
async function textContrast(locator,label,prefix){
 await locator.evaluate(el=>el.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'}));
 const color=await locator.evaluate(async el=>{
  await document.fonts.ready;
  for(let n=el;n;n=n.parentElement){
   const style=getComputedStyle(n);
   if(style.opacity!=='1'||style.filter!=='none'||style.mixBlendMode!=='normal'){
    throw Error('Review text compositing manually: '+n.tagName);
   }
  }
  const ctx=document.createElement('canvas').getContext('2d');
  ctx.fillStyle=getComputedStyle(el).webkitTextFillColor;
  ctx.fillRect(0,0,1,1);
  return [...ctx.getImageData(0,0,1,1).data];
 });
 const shot={scale:'css',animations:'disabled'};
 const shown=await locator.screenshot({...shot,path:join(output,prefix+'-'+label+'.png')});
 const hidden=await locator.screenshot({...shot,style:'[data-catalog-book],.catalog-home-group p{-webkit-text-fill-color:transparent!important}'});
 const samples=await locator.evaluate(async(el,pngs)=>{
  const [ink,back]=await Promise.all(pngs.map(async data=>{
   const image=await createImageBitmap(new Blob([Uint8Array.from(atob(data),c=>c.charCodeAt(0))],{type:'image/png'}));
   const canvas=document.createElement('canvas');
   canvas.width=image.width;canvas.height=image.height;
   const ctx=canvas.getContext('2d');
   ctx.drawImage(image,0,0);image.close();
   return ctx.getImageData(0,0,canvas.width,canvas.height);
  }));
  if(ink.width!==back.width||ink.height!==back.height)throw Error('Label changed size');
  const tones=new Set();
  for(let i=0;i<ink.data.length;i+=4){
   if([0,1,2].some(j=>ink.data[i+j]!==back.data[i+j]))tones.add(back.data.slice(i,i+3).join(','));
  }
  return [...tones].map(t=>t.split(',').map(Number));
 },[shown,hidden].map(buffer=>buffer.toString('base64')));
 assert.ok(samples.length,label+' visible pixels');
 const foreground=[...color.slice(0,3),color[3]/255];
 const min=Math.min(...samples.map(bg=>ratio(composite(foreground,bg),bg)));
 assert.ok(min>=4.5,prefix+' '+label+' '+min);
 return +min.toFixed(3);
}

async function addNewSpell(page,store,prefix,readings){
 const query=page.locator('#catalog-search input[name=q]');
 await page.locator('[data-catalog-kind="spell"]').press('Enter');
 await query.fill('Луч холода');
 await query.press('Enter');
 const add=page.getByRole('button',{name:'В книгу заклинаний: Луч холода',exact:true});
 await add.waitFor();
 const id=await add.getAttribute('data-catalog-book-id');
 const before=store.read();
 readings.addContrast=await textContrast(add,'add',prefix);
 await add.press('Enter');
 await page.locator('#spellbook-save').press('Enter');
 const edit=page.getByRole('button',{name:'Изменить отметку: Луч холода',exact:true});
 await edit.waitFor();
 await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
 assert.equal(await edit.getAttribute('data-catalog-book-id'),id);
 assert.ok(await edit.evaluate(el=>{
  const r=el.getBoundingClientRect();
  return el===document.activeElement&&el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
 }),prefix+' focus after saving');
 readings.savedContrast=await textContrast(edit,'saved',prefix);
 assert.equal(store.read().revision,before.revision+1);
 await edit.press('Enter');
 assert.equal(await page.locator('#spellbook-status').inputValue(),'known');
 await page.keyboard.press('Escape');
 assert.equal(store.read().revision,before.revision+1);
 assert.deepEqual(store.read().context,before.context);
}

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

async function searchWhileRecovering(page){
 const query=page.locator('#catalog-search input[name=q]');
 await page.locator('[data-catalog-kind="spell"]').press('Enter');
 await query.fill('Shield');
 await query.press('Enter');
 await page.getByText('Щит',{exact:true}).first().waitFor();
 await page.locator('#catalog-sort').selectOption('name-desc');
 await page.locator('#catalog-filter-toggle').press('Enter');
 await page.locator('#catalog-search select[name=level]').selectOption('1');
 const filtered=page.waitForResponse(response=>{
  if(!response.url().includes('/api/catalog?'))return false;
  const params=new URL(response.url()).searchParams;
  return params.get('q')==='Shield'&&params.get('sort')==='name-desc'&&params.get('level')==='1';
 });
 const apply=page.locator('#catalog-filter-apply');
 if(await apply.isVisible())await apply.press('Enter');
 else await page.locator('#catalog-search').getByRole('button',{name:'Найти',exact:true}).press('Enter');
 assert.equal((await filtered).status(),200);
 await page.waitForFunction(()=>document.querySelector('#catalog-results')?.getAttribute('aria-busy')==='false');
 await query.evaluate(input=>{input.focus({preventScroll:true});input.setSelectionRange(1,4);});
}
function captureSearch(page){
 return page.evaluate(()=>{
  const input=document.querySelector('#catalog-search input[name=q]');
  return {
   query:input.value,selection:[input.selectionStart,input.selectionEnd],focused:document.activeElement===input,
   sort:document.querySelector('#catalog-sort').value,level:document.querySelector('#catalog-search select[name=level]').value,
   kind:document.querySelector('[data-catalog-kind][aria-pressed=true]')?.dataset.catalogKind,
   results:[...document.querySelectorAll('#catalog-results .catalog-tile-heading strong')].map(entry=>entry.textContent)
  };
 });
}
async function scenario(browser,{width,height,theme,reload,item=false}){
 const store=createFieldFixture();
 const server=createApp(store,{artLibrary});
 let context,finishFirst,finishSecond;
 const recoveries=[];
 try{
  await new Promise((ok,fail)=>{server.once('error',fail);server.listen(4337,'127.0.0.1',ok)});
  context=await browser.newContext({viewport:{width,height},hasTouch:!largeType&&width<1000,forcedColors:mode==='--large-type'?'active':'none'});
  const page=await context.newPage();
  page.setDefaultTimeout(7500);
  await page.addInitScript(theme=>localStorage.setItem('skaz-theme',theme),theme);
  await page.goto(origin+'/#library');
  await page.locator('#sync-status[data-status=ready]').waitFor();
  const tile=page.locator('#catalog-results .catalog-tile-open').first();
  const detailAction=item?'#catalog-add-inventory':'#catalog-add-spell';
  if(item){
   await page.locator('[data-catalog-kind="item"]').press('Enter');
   const search=page.locator('#catalog-search input[name=q]');
   await search.fill('Potion of Healing');
   await search.press('Enter');
   await page.getByRole('button',{name:'Открыть: Зелье лечения',exact:true}).press('Enter');
   await page.locator('dialog[open] #catalog-detail-title').waitFor();
   await page.keyboard.press('Escape');
   await page.locator('#catalog-reset').press('Enter');
   await page.waitForFunction(()=>document.querySelector('#catalog-results .catalog-home-group .catalog-tile-open')?.getAttribute('aria-label')==='Открыть: Зелье лечения');
  }
  await tile.waitFor();
  await tile.press('Enter');
  await page.locator('dialog[open] #catalog-detail-title').waitFor();
  await page.keyboard.press('Escape');
  // A lazy thumbnail may still be missing when the reader closes on a short screen.
  await tile.scrollIntoViewIfNeeded();
  await page.locator('#catalog-results .catalog-tile').first().locator('.skaz-art-loaded img').waitFor();
  await page.evaluate(()=>{
   window.queueCard=document.querySelector('#catalog-results .catalog-tile');
   window.queueImage=window.queueCard.querySelector('img');
   window.queueImageSource=window.queueImage.currentSrc;
   window.queueImageReloaded=false;
   window.queueImage.addEventListener('load',()=>{window.queueImageReloaded=true});
   if(!window.queueImageSource||!window.queueImage.naturalWidth)throw Error('Missing initial thumbnail');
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
  const book=page.locator('#catalog-results [data-catalog-book]').first();
  const prefix=theme+'-'+width;
  const readings={};
  if(contrast){
   assert.ok(lost.books>0);
   readings.lockedContrast=await textContrast(book,'locked',prefix);
   await book.press('Enter');
   assert.equal(await page.locator('dialog[open]').count(),0);
   assert.equal(store.read().revision,initial.revision+1);
  }
  assert.equal(lost.sameCard,true);
  assert.equal(lost.sameImage,true);
  assert.ok(await page.evaluate(()=>!window.queueImageReloaded&&window.queueImage.isConnected&&
   window.queueImage.currentSrc===window.queueImageSource&&window.queueImage.naturalWidth>0),'Keep loaded art');
  assert.equal(lost.locked,true);

  const repeated=page.waitForRequest(r=>r.method()==='POST'&&r.url().endsWith('/api/resources/change'));
  if(reload)await page.reload();
  else{
   await page.locator('#sync-status').click();
   await page.locator('#resource-send').press('Enter');
  }
  await repeated;
  await page.locator('#sync-status[data-status=resource-pending]').waitFor();
  await page.waitForFunction(()=>document.querySelector('#catalog-results')?.getAttribute('aria-busy')==='false');
  const retry=await state(page);
  if(contrast){
   const notice=page.locator('#catalog-results .catalog-home-group:last-child p').filter({hasText:'Книга появится'});
   readings.noticeContrast=await textContrast(notice,'notice',prefix);
  }
  await page.screenshot({path:join(output,String(width)+'-retry.png'),scale:'css'});
  let readTitle,focusAfter,searchState;
  if(searchRecovery){
   await searchWhileRecovering(page);
   searchState=await captureSearch(page);
   assert.deepEqual(searchState,{
    query:'Shield',selection:[1,4],focused:true,sort:'name-desc',level:'1',kind:'spell',results:['Щит веры','Щит']
   });
  }else if(verify&&reload){
   await tile.press('Enter');
   const title=page.locator('dialog[open] #catalog-detail-title');
   await title.waitFor();
   readTitle=await title.textContent();
   assert.equal(await page.locator(detailAction).isDisabled(),true);
   await page.locator('dialog[open] [data-catalog-section="catalog-body-title"]').focus();
  }
  const response=page.waitForResponse(isResource);
  finishSecond();
  assert.equal((await response).status(),200);
  await page.locator('#sync-status[data-status=ready]').waitFor();
  if(verify&&reload&&!searchRecovery){
   const reader=page.locator('dialog[open] #catalog-detail-title');
   assert.equal(await reader.textContent(),readTitle);
   await page.locator(detailAction+':not([disabled])').waitFor();
   assert.equal(await page.locator(detailAction).isDisabled(),false);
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
  if(contrast)readings.readyContrast=await textContrast(book,'ready',prefix);
  if(searchRecovery)assert.deepEqual(await captureSearch(page),searchState);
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
  const serverWrites=store.read().revision-initial.revision;
  if(contrast){
   await addNewSpell(page,store,prefix,readings);
   readings.spellWrites=store.read().revision-initial.revision-serverWrites;
  }
  return {width,height,theme,reload,item,largeType,...readings,lost,retry,complete,readTitle,focusAfter,searchState,serverWrites};
 }finally{
  finishFirst?.();finishSecond?.();
  await context?.close();
  if(server.listening){server.closeAllConnections();await new Promise(ok=>server.close(ok));}
  store.close();
 }
}

mkdirSync(output,{recursive:true});
const browser=await chromium.launch({channel:'msedge',ignoreDefaultArgs:contrastLarge?['--hide-scrollbars']:undefined,args:largeType?['--blink-settings=minimumFontSize=24']:[]});
try{
 const results=[];
 const profiles=contrast?['polar','coal','atlas'].flatMap(theme=>
  (contrastLarge?[[320,568],[568,320],[700,212]]:[[390,844],[820,1180],[1180,820],[1512,982]]).map(([width,height])=>({width,height,theme,reload:true}))
 ):searchRecovery?[
  {width:1512,height:982,theme:'polar',reload:true},
  {width:820,height:1180,theme:'atlas',reload:true},
  {width:390,height:844,theme:'coal',reload:true},
 ]:largeType?[
  {width:700,height:212,theme:'coal',reload:true},
  {width:320,height:568,theme:'atlas',reload:true,item:true},
 ]:[
  {width:1512,height:982,theme:'polar',reload:false},
  {width:820,height:1180,theme:'atlas',reload:true},
  {width:390,height:844,theme:'coal',reload:true},
  {width:390,height:844,theme:'polar',reload:true,item:true},
 ];
 for(const profile of profiles){
  const result=await scenario(browser,profile);
  results.push(result);console.log(JSON.stringify(result));
 }
 writeFileSync(join(output,'edge.json'),JSON.stringify({browser:browser.version(),results},null,2)+String.fromCharCode(10));
}finally{await browser.close();}
