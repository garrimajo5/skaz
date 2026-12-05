import { strict as assert } from 'node:assert';
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const [playwright, destination, mode, ...extra] = process.argv.slice(2);
if (!playwright || !destination || (mode && !['--forced-colors','--large-type'].includes(mode)) || extra.length) {
 throw new Error('Usage: node scripts/verify-play-conflict-31.mjs ABSOLUTE_PLAYWRIGHT_PACKAGE_JSON REPORT_DIR [--forced-colors|--large-type]');
}
const forcedColors=Boolean(mode);
const largeType=mode==='--large-type';
const repo=fileURLToPath(new URL('../',import.meta.url));
const require = createRequire(playwright);
const { chromium } = require('playwright');
const { ratio, composite } = require(join(repo, 'scripts', 'theme-contrast.js'));
const { createFieldFixture } = await import(pathToFileURL(join(repo, 'scripts', 'field-fixture.mjs')));
const { createApp } = await import(pathToFileURL(join(repo, 'server', 'app.mjs')));
const { createArtLibrary } = await import(pathToFileURL(join(repo, 'server', 'art-library.mjs')));
const artLibrary=createArtLibrary(JSON.parse(readFileSync(join(repo,'catalog','art-manifest.json'))),{base:repo});
const themeNames = ['polar', 'coal', 'atlas'];
const sizes = [{width:320,height:568}, {width:390,height:844}, {width:1180,height:820}, {width:1512,height:982}];
const origin = 'http://127.0.0.1:4337';
const compact = lab => lab.replace(/\s+/g,' ').trim();
const cssColor = str => {
 const rgba = str.match(/[\d.]+/g).map(Number);
 return [rgba[0], rgba[1], rgba[2], rgba[3] ?? 1];
};
mkdirSync(destination, {recursive:true});

async function observation(button){
 const raw=await button.evaluate(el => {
  const tones = target => {
   const style = getComputedStyle(target);
   const layers = [];
   for(let node=target; node instanceof HTMLElement; node=node.parentElement){
    const computed=getComputedStyle(node);
    layers.push({color:computed.backgroundColor,image:computed.backgroundImage});
    if(computed.backgroundColor.startsWith('rgb('))break;
   }
   return {color:style.color,layers};
  };
  const rect=el.getBoundingClientRect();
  const style=getComputedStyle(el);
  const row=el.closest('.play-spell-action,.play-item').getBoundingClientRect();
  const label=el.querySelector('.play-command-label');
  const cost=el.querySelector('.play-cost');
  return {
   disabled:el.disabled, label:label.textContent, name:el.getAttribute('aria-label'),
   x:rect.x-row.x,y:rect.y-row.y,w:rect.width,h:rect.height,border:style.borderStyle,
   labelTone:tones(label), cost:cost?.textContent ?? '', costTone:cost ? tones(cost) : null,
   hasFocus:el===document.activeElement, overflowing:el.scrollWidth>el.clientWidth+1
  };
 });
 const contrast = tones => {
  if(!tones||tones.layers.some(x=>x.image!=='none'))return null;
  const background=tones.layers.reduceRight((back,front)=>composite(cssColor(front.color),back),[255,255,255,1]);
  return +ratio(composite(cssColor(tones.color),background),background).toFixed(3);
 };
 return {...raw,label:compact(raw.label),labelContrast:contrast(raw.labelTone),costContrast:contrast(raw.costTone)};
}
async function run(browser,theme,viewport){
 const store=createFieldFixture();
 const chargeId='srd51:2014:item:wand-of-secrets';
 const chargeStart=store.read();
 store.addInventory({catalogId:chargeId,characterId:chargeStart.context.characterId,quantity:1,expectedRevision:chargeStart.revision,mutationId:randomUUID()});
 const server=createApp(store,{artLibrary});
 let context,finishRequest;
 try{
  await new Promise((ok,fail)=>{server.once('error',fail);server.listen(4337,'127.0.0.1',ok)});
  context=await browser.newContext({viewport,hasTouch:!forcedColors&&viewport.width<1000,forcedColors:forcedColors?'active':'none'});
  const page=await context.newPage();
  page.setDefaultTimeout(7500);
  await page.addInitScript(theme=>localStorage.setItem('skaz-theme',theme),theme);
  const sync=page.locator('#sync-status');
  const send=page.locator('#resource-send');
  const review=page.locator('#resource-review');
  const ready=()=>page.locator('#sync-status[data-status=ready]').waitFor();
  await page.goto(origin+'/#play');
  await ready();
  await page.locator('#play-battle-toggle').click();
  await page.locator('[data-play-spell-scope=all]').click();
  const cast=page.locator('[data-play-cast="srd51:2014:spell:shield"]');
  const cantrip=page.locator('.play-casting-controls button[data-play-cast]').filter({hasText:'Без ячейки'}).first();
  const slot=page.locator('button[data-resource=slot1][data-delta="-1"]').last();
  await cast.waitFor();
  const start=store.read();
  const initial=await observation(cast);
  const initialCantrip=await observation(cantrip);
  const potion=page.locator('[data-play-spend="srd51:2014:item:potion-of-healing"]');
  const charged=page.locator('[data-play-charges="'+chargeId+'"]');
  await charged.waitFor();
  await potion.waitFor();
  const initialPotion=await observation(potion);
  const initialCharged=await observation(charged);
  const selectors={
   spell:'[data-play-read=spell][data-id="srd51:2014:spell:shield"]',
   item:'[data-play-read=item][data-id="srd51:2014:item:potion-of-healing"]',
   charged:'[data-play-read=item][data-id="'+chargeId+'"]',
   list:'[data-play-list=spells]',
   scope:'[data-play-spell-scope=all]'
  };
  await page.locator(selectors.spell).scrollIntoViewIfNeeded();
  const art=page.locator(selectors.spell+' img');
  await art.waitFor();
  await page.waitForFunction(sel=>document.querySelector(sel)?.naturalWidth>0,selectors.spell+' img');
  selectors.art=selectors.spell+' img';
  await page.evaluate(selectors=>{
   window.conflictOwnerNodes=Object.fromEntries(Object.entries(selectors).map(([key,sel])=>[key,document.querySelector(sel)]));
  },selectors);

  let count=0;
  const barrier=new Promise(resolve=>{finishRequest=resolve;});
  let begin;
  const sent=new Promise(resolve=>{begin=resolve;});
  await page.route('**/api/resources/change',async route=>{
   const upstream=await route.fetch();
   begin();
   await barrier;
   await route.fulfill({response:upstream});
  });
  page.on('request',req=>{if(req.method()==='POST'&&req.url().endsWith('/api/resources/change'))count++;});
  store.update({state:{...start.state,hp:start.state.hp-1},label:'Изменение из другой вкладки вымышленного героя',mutationId:randomUUID(),expectedRevision:start.revision});
  const response=page.waitForResponse(res=>res.request().method()==='POST'&&res.url().endsWith('/api/resources/change'));
  if(forcedColors)await slot.evaluate(el=>{window.originalSlot=el;});
  if(!forcedColors&&viewport.width<1000)await slot.tap();
  else await slot.press('Enter');
  await sent;
  const reader=page.locator(selectors.spell);
  if(forcedColors)assert.equal(await page.evaluate(()=>window.originalSlot===document.activeElement),true);
  else await reader.focus();
  const pendingIdentity=await reader.evaluate(el=>el===window.conflictOwnerNodes.spell);
  assert.equal(pendingIdentity,true);
  finishRequest();
  assert.equal((await response).status(),409);
  await page.locator('#sync-status[data-status=resource-conflict]').waitFor();
  assert.equal(await cast.isDisabled(),true);
  assert.equal(await cantrip.isDisabled(),true);
  const conflict=await observation(cast);
  const conflictCantrip=await observation(cantrip);
  const conflictPotion=await observation(potion);
  const conflictCharged=await observation(charged);
  const signatures=await page.evaluate(selectors=>Object.fromEntries(Object.entries(selectors).map(([key,sel])=>[key,Boolean(document.querySelector(sel)&&document.querySelector(sel)===window.conflictOwnerNodes[key])])),selectors);
  const focusStayed=await page.evaluate(()=>document.activeElement===window.conflictOwnerNodes.spell);
  const toast=page.locator('#toast.show[data-kind=error]');
  await toast.waitFor();
  assert.match(await toast.textContent(),/Сверить очередь/);
  if(largeType)assert.equal(await toast.locator('span').evaluate(el=>el.scrollHeight<=el.clientHeight+1),true,'complete notice fits without scrolling');
  assert.equal(await toast.evaluate(el=>getComputedStyle(el).position),'fixed');
  assert.ok(Object.values(signatures).every(Boolean),JSON.stringify(signatures));
  const resourceFocused=await page.locator('#quick-resource-list').evaluate(el=>el===document.activeElement);
  assert.equal(forcedColors?resourceFocused:focusStayed,true);
  if(forcedColors)await reader.focus();
  for(const [action,original] of [[conflict,initial],[conflictCantrip,initialCantrip],[conflictPotion,initialPotion],[conflictCharged,initialCharged]]){
   assert.equal(action.disabled,true);
   assert.equal(action.label,original.label);
   assert.match(action.name,/Сначала сверь очередь/);
   assert.deepEqual([action.x,action.y,action.w,action.h],[original.x,original.y,original.w,original.h],JSON.stringify({theme,viewport,action,original}));
   assert.ok(action.labelContrast>=(forcedColors?3:4.5),JSON.stringify(action));
   assert.equal(action.overflowing,false);
  }
  await reader.press('Enter');
  await page.locator('dialog[open]').waitFor();
  await page.keyboard.press('Escape');
  await page.locator('dialog[open]').waitFor({state:'hidden'});
  assert.equal(await reader.evaluate(el=>el===document.activeElement),true);
  await cast.evaluate(el=>el.click());
  assert.equal(count,1);
  assert.equal(store.read().state.slots[1],start.state.slots[1]);
  assert.equal(store.read().revision,start.revision+1);
  await cast.scrollIntoViewIfNeeded();
  await page.screenshot({path:join(destination,theme+'-'+viewport.width+'-conflict.png'),scale:'css'});
  await sync.click();
  await send.waitFor();
  const menuText=await page.locator('#session-menu-state').textContent();
  assert.ok(menuText.trim());
  await review.click();
  await page.locator('#resource-review-accept').click();
  await ready();
  await cast.waitFor();
  assert.equal(await cast.isEnabled(),true);
  assert.equal(await cantrip.isEnabled(),true);
  assert.equal(store.read().state.slots[1],start.state.slots[1]);
  assert.equal(count,1);
  const recovered=await observation(cast);
  assert.equal(recovered.label,initial.label);
  return {theme,viewport,initial,initialCantrip,initialPotion,initialCharged,conflict,conflictCantrip,conflictPotion,conflictCharged,signatures,pendingIdentity,focusStayed,resourceFocused,menuText:compact(menuText),recovered,count,recoveryFocus:await page.evaluate(()=>document.activeElement?.id)};
 }finally{
  finishRequest?.();
  await context?.close();
  if(server.listening){server.closeAllConnections();await new Promise(ok=>server.close(ok));}
  store.close();
 }
}

const browser=await chromium.launch({channel:'msedge',args:largeType?['--blink-settings=minimumFontSize=24']:[]});
try{
 const results=[];
 for(const theme of themeNames)for(const viewport of (largeType?[sizes[0],{width:700,height:212}]:forcedColors?[sizes[0],sizes.at(-1)]:sizes)){
  const profile=await run(browser,theme,viewport);
  results.push(profile);
  console.log(profile.theme,profile.viewport.width,profile.initial.label,profile.conflict?.label ?? '<список исчез>',profile.conflict?.labelContrast,profile.conflictCantrip?.labelContrast,profile.recoveryFocus);
 }
 writeFileSync(join(destination,'edge.json'),JSON.stringify({browser:browser.version(),results},null,2)+'\n');
}finally{await browser.close();}
