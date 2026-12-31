import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {randomUUID} from 'node:crypto';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
const [playwright,output,mode,...extra]=process.argv.slice(2);
if(!playwright||!output||(mode&&mode!=='--large-type')||extra.length){
 throw new Error('Usage: node scripts/verify-mounted-book-conflict-252.mjs ABSOLUTE_PLAYWRIGHT_PACKAGE_JSON REPORT_DIR [--large-type]');
}
const largeType=mode==='--large-type';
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
 {width:700,height:212,focus:'add'},
]:[
 {width:390,height:844,focus:'search'},
 {width:820,height:1180,focus:'card'},
 {width:1180,height:820,focus:'add'},
 {width:1512,height:982,focus:'search'},
];
const profiles=['polar','coal','atlas'].flatMap(theme=>sizes.map(size=>({...size,theme})));
const selectors={
 book:'.personal-book',filters:'.personal-book .book-filters',
 input:'#personal-spell-search input[name=q]',results:'#personal-spell-results',
 add:'#book-add-spell',card:'#personal-spell-results [data-personal-spell]',
 title:'.play-heading h1',tab:':is(.sidebar nav,.bottomnav) button[data-page="spells"][aria-current="page"]',
};
const ready=page=>page.locator('#sync-status[data-status=ready]').waitFor();
const go=(page,dest)=>page.locator(':is(.sidebar nav,.bottomnav) button[data-page="'+dest+'"]:visible').click();
const turn=page=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));

async function state(page,initial,focus){
 return page.evaluate(({selectors,initial,focus})=>{
  const nodes=Object.fromEntries(Object.entries(selectors).map(([name,selector])=>[name,document.querySelector(selector)]));
  nodes.tab=[...document.querySelectorAll(selectors.tab)].find(el=>el.getClientRects().length)??null;
  nodes.art=nodes.card?.querySelector('img')??null;
  const {input,filters,add,card}=nodes;
  const targets={search:input,card,add};
  if(initial)window.openBookProbe=nodes;
  const boxes=Object.fromEntries(Object.entries(nodes).map(([name,element])=>{
   const box=element?.getBoundingClientRect();
   return [name,box?[box.x,box.y,box.width,box.height]:null];
  }));
  return {
   boxes,identities:Object.fromEntries(Object.entries(nodes).map(([key,node])=>[key,node!==null&&window.openBookProbe[key]===node])),
   focus:targets[focus]===document.activeElement,
   active:{id:document.activeElement?.id,tag:document.activeElement?.tagName},
   query:input?.value,selection:input?[input.selectionStart,input.selectionEnd]:null,
   open:filters?.open,cardLabel:card?.getAttribute('aria-label'),cardId:card?.dataset.personalSpell,
   addDisabled:add?.getAttribute('aria-disabled'),addLabel:add?.getAttribute('aria-label'),
   scrollY,artLoaded:Boolean(nodes.art?.naturalWidth)
  };
 },{selectors,initial,focus});
}

async function expectFocus(page,id){
 await turn(page);
 const info=await page.evaluate(()=>{
  const el=document.activeElement,r=el.getBoundingClientRect();
  return {id:el.id,focus:el.matches(':focus-visible'),inside:r.top>=-1&&r.bottom<=innerHeight+1&&r.left>=-1&&r.right<=innerWidth+1,
   hit:el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))};
 });
 assert.ok(info.id===id&&info.focus&&info.inside&&info.hit,JSON.stringify({expected:id,...info}));
}
async function tabTo(page,id){
 for(let i=0;i<12&&!await page.evaluate(id=>document.activeElement.id===id,id);i++){
  await page.keyboard.press('Tab');
 }
 await expectFocus(page,id);
}
async function reviewByKeyboard(page,profile,afterCancel){
 await tabTo(page,'resource-review');
 await page.keyboard.press('Enter');
 await page.locator('#resource-review-accept').waitFor();
 await tabTo(page,'resource-review-accept');
 // The low landscape viewport includes a keyboard. Dismiss it on return to portrait.
 const rotated=profile.height===212?{width:390,height:844}:{width:profile.height,height:profile.width};
 await page.setViewportSize(rotated);
 await expectFocus(page,'resource-review-accept');
 await page.keyboard.press('Escape');
 await page.locator('dialog[open]').waitFor({state:'hidden'});
 await expectFocus(page,'session-menu-trigger');
 await afterCancel();
 await page.keyboard.press('Enter');
 await tabTo(page,'resource-review');
 await page.keyboard.press('Enter');
 await page.locator('#resource-review-accept').waitFor();
 await tabTo(page,'resource-review-accept');
 await page.setViewportSize({width:profile.width,height:profile.height});
 await expectFocus(page,'resource-review-accept');
 await page.keyboard.press('Enter');
}

async function run(browser,profile){
 const store=createFieldFixture();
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
  await page.locator('button[data-resource=slot1][data-delta="-1"]').last().waitFor();
  await page.locator('[data-play-cast]').first().waitFor();
  await page.locator('[data-play-read=item]').first().waitFor();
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
  store.update({state:{...original.state,hp:original.state.hp-1},label:'Внешнее сохранение вымышленного героя',mutationId:randomUUID(),expectedRevision:original.revision});
  const slot=page.locator('button[data-resource=slot1][data-delta="-1"]').last();
  if(!largeType&&profile.width===390)await slot.tap();
  else await slot.press('Enter');
  let timer;
  try{
   const timeout=new Promise((_,reject)=>{
    timer=setTimeout(()=>reject(new Error('Resource request did not reach the barrier')),7500);
   });
   await Promise.race([sent,timeout]);
  }
  finally{clearTimeout(timer);}
  await go(page,'hero');
  await page.locator('.hero-toolbar').waitFor();
  await turn(page);
  if(largeType){
   const gaps=await page.locator('.bottomnav').evaluate(nav=>{
    const labels=[...nav.querySelectorAll('button > span:not([data-ui-icon])')]
     .filter(el=>el.getClientRects().length)
     .map(el=>{
      const range=document.createRange();
      range.selectNodeContents(el);
      return range.getBoundingClientRect();
     });
    return labels.slice(1).map((box,i)=>box.left-labels[i].right);
   });
   assert.ok(gaps.length>=2&&Math.min(...gaps)>=10,'Large navigation label gaps: '+gaps);
  }
  if(largeType)await page.screenshot({path:join(output,profile.width+'-'+profile.theme+'-navigation.png'),scale:'css'});
  await go(page,'spells');
  await page.locator(selectors.tab+':visible').waitFor();
  await page.waitForURL(/#spells$/);
  const card=page.locator(selectors.card).first();
  await card.waitFor();
  await card.scrollIntoViewIfNeeded();
  await page.waitForFunction(select=>document.querySelector(select)?.querySelector('img')?.naturalWidth>0,selectors.card);
  await page.locator(selectors.filters+' summary').click();
  const input=page.locator(selectors.input);
  await input.fill('Shield draft');
  await input.evaluate(el=>el.setSelectionRange(2,7));
  if(profile.focus==='card')await card.focus();
  if(profile.focus==='add')await page.locator(selectors.add).focus();
  await turn(page);
  const pending=await state(page,true,profile.focus);
  assert.equal(pending.focus,true);
  assert.equal(pending.artLoaded,true);
  assert.equal(pending.addDisabled,'true');
  await page.screenshot({path:join(output,profile.width+'-'+profile.theme+'-pending.png'),scale:'css'});
  const artBefore=imageRequests.length;
  const response=page.waitForResponse(r=>r.request().method()==='POST'&&r.url().endsWith('/api/resources/change'));
  finish();
  assert.equal((await response).status(),409);
  await page.locator('#sync-status[data-status=resource-conflict]').waitFor();
  await turn(page);
  const conflict=await state(page,false,profile.focus);
  const notice=page.locator('#toast.show');
  assert.match(await notice.innerText(),/Сверить очередь/);
  assert.equal(await notice.locator('#undo').count(),0);
  assert.ok(await notice.locator('span').evaluate(el=>{
   const rect=el.getBoundingClientRect();
   return el.scrollHeight<=el.clientHeight+1&&el.scrollWidth<=el.clientWidth+1&&
    rect.left>=0&&rect.right<=innerWidth&&rect.top>=0&&rect.bottom<=innerHeight;
  }),'Review instruction must fit without scrolling');
  assert.equal(await notice.evaluate(el=>getComputedStyle(el).pointerEvents),'none');
  assert.ok(Object.values(conflict.identities).every(Boolean),JSON.stringify(conflict));
  assert.equal(conflict.focus,true);
  assert.equal(conflict.query,pending.query);
  assert.deepEqual(conflict.selection,pending.selection);
  assert.equal(conflict.open,true);
  assert.equal(conflict.scrollY,pending.scrollY);
  assert.deepEqual(conflict.boxes,pending.boxes);
  assert.equal(conflict.addDisabled,'true');
  assert.match(conflict.addLabel,/Нужна сверка/);
  assert.match(conflict.cardLabel,/^Описание:/);
  await page.locator(selectors.add).evaluate(el=>el.click());
  assert.equal(await page.locator('dialog[open]').count(),0);
  await page.screenshot({path:join(output,profile.width+'-'+profile.theme+'-conflict.png'),scale:'css'});
  const artRequestsAfter=imageRequests.length-artBefore;
  assert.equal(artRequestsAfter,0,'Conflict should not reload visible art');
  const alwaysOpen=page.locator(selectors.card).first();
  await alwaysOpen.press('Enter');
  await page.locator('dialog[open] #catalog-detail-title').waitFor();
  const dialogReadOnly=await page.locator('dialog[open] :is(#spellbook-form,.catalog-spell-actions)').count()===0;
  assert.equal(dialogReadOnly,true);
  await page.keyboard.press('Escape');
  await page.locator('dialog[open]').waitFor({state:'hidden'});
  assert.equal(await alwaysOpen.evaluate(el=>el===document.activeElement),true);
  const keyboard=largeType||profile.width===820||profile.width===1180;
  if(keyboard)await page.locator('#session-menu-trigger').press('Enter');
  else await page.locator('#sync-status').click();
  const menu=page.locator('.session-menu-panel');
  await menu.waitFor();
  assert.ok(await menu.evaluate(el=>el.getBoundingClientRect().bottom<=innerHeight+1),
   'Session menu must remain inside the viewport with internal scrolling');
  if(keyboard){
   const beforeReview=store.read(),postCount=commands.length;
   await reviewByKeyboard(page,profile,async()=>{
    assert.equal(commands.length,postCount);
    assert.deepEqual(store.read(),beforeReview);
    assert.equal(await page.locator('#sync-status').getAttribute('data-status'),'resource-conflict');
    assert.equal(await page.locator(selectors.input).inputValue(),pending.query);
   });
  }
  else{
   await page.locator('#resource-review').click();
   await page.locator('#resource-review-accept').click();
  }
  await ready(page);
  if(keyboard)await expectFocus(page,'session-menu-trigger');
  assert.equal(await page.locator('.play-hp-current').innerText(),String(original.state.hp-1));
  assert.equal(await page.locator(selectors.input).inputValue(),pending.query);
  await card.waitFor();
  assert.equal(await page.locator(selectors.add).getAttribute('aria-disabled'),null);
  assert.match(await card.getAttribute('aria-label'),/^Описание и отметка:/);
  const final=store.read();
  assert.equal(final.revision,original.revision+1);
  assert.deepEqual(final.context,original.context);
  assert.equal(final.state.slots[1],original.state.slots[1]);
  assert.equal(commands.filter(url=>url.endsWith('/api/resources/change')).length,1);
  return {profile,pending,conflict,artRequestsAfter,dialogReadOnly,revision:final.revision,commands};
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
  console.log(profile.width,profile.theme,profile.focus,JSON.stringify({identities:result.conflict.identities,focus:result.conflict.focus,active:result.conflict.active,selection:result.conflict.selection,addDisabled:result.conflict.addDisabled,cardLabel:result.conflict.cardLabel,images:result.artRequestsAfter,readOnly:result.dialogReadOnly}));
 }
 writeFileSync(join(output,'edge.json'),JSON.stringify({browser:browser.version(),results},null,2)+'\n');
}finally{await browser.close();}
