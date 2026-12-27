import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';

if(!process.argv[2])throw Error('Usage: node scripts/verify-filter-selection-252.mjs PLAYWRIGHT_PACKAGE_JSON [--large-type]');
const {chromium}=createRequire(resolve(process.argv[2]))('playwright');
const origin='http://127.0.0.1:4337';
const fixture=createQuickAccessFixture({coinWalletWrites:true});
const settle=page=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));

async function checkGroup(page,selector,forcedColors){
 const group=page.locator(selector+':visible').first();
 const buttons=group.locator('button[aria-pressed]');
 await buttons.first().waitFor();
 const inspect=async index=>{
  await settle(page);
  const rows=await buttons.evaluateAll(nodes=>nodes.map(el=>{
   const style=getComputedStyle(el),r=el.getBoundingClientRect();
   return {pressed:el.getAttribute('aria-pressed')==='true',
    marked:style.textDecorationLine.includes('underline'),
    size:[r.width,r.height]};
  }));
  assert.ok(rows.length>=2,selector);
  for(const [i,row] of rows.entries()){
   assert.equal(row.pressed,i===index,selector+' selection '+i);
   assert.equal(row.marked,row.pressed,selector+' visible selection '+i);
  }
  return rows.map(row=>row.size);
 };
 const sizes=await inspect(0);
 await choose(page,buttons.nth(1),forcedColors);
 assert.deepEqual(await inspect(1),sizes,selector+' touch');
 await buttons.nth(1).press('Shift+Tab');
 await settle(page);
 assert.ok(await buttons.first().evaluate(el=>{
  const style=getComputedStyle(el);
  return el.matches(':focus-visible')&&style.outlineStyle!=='none'&&parseFloat(style.outlineWidth)>0;
 }),selector+' keyboard focus');
 assert.deepEqual(await inspect(1),sizes,selector+' focus must not select');
 await page.keyboard.press('Enter');
 assert.deepEqual(await inspect(0),sizes,selector+' keyboard');
}

async function choose(page,button,forcedColors){
 await button.scrollIntoViewIfNeeded();
 await button.tap();
 await settle(page);
 assert.equal(await button.getAttribute('aria-pressed'),'true');
 if(forcedColors!=='active')return;
 const selected=await button.evaluate(el=>{
  const style=getComputedStyle(el);
  const other=getComputedStyle(el.parentElement.querySelector('[aria-pressed=false]'));
  return style.backgroundColor===other.color&&style.color===other.backgroundColor&&
   style.color!==style.backgroundColor&&style.textDecorationLine.includes('underline')&&
   [...el.children].every(child=>getComputedStyle(child).color===style.color);
 });
 assert.ok(selected,'selection follows system colors');
 await checkTapFrame(page,button);
}

async function checkTapFrame(page,button){
 const first=await button.screenshot();
 await page.waitForTimeout(550); // the native touch highlight fades during this interval
 assert.ok(first.equals(await button.screenshot()),'selection changed after tap');
}

async function checkWallet(page,forcedColors){
 await page.locator('#inventory-wallet').tap();
 const coin=page.locator('[data-wallet-coin=sp]');
 const spend=page.locator('[data-wallet-kind=spend]');
 await coin.waitFor();
 await choose(page,coin,forcedColors);
 await choose(page,spend,forcedColors);
 assert.equal(await coin.getAttribute('aria-pressed'),'true');
 await spend.press('Shift+Tab');
 await settle(page);
 assert.ok(await page.locator('[data-wallet-kind=receive]').evaluate(el=>
  el.matches(':focus-visible')&&getComputedStyle(el).outlineStyle!=='none'));
 assert.equal(await spend.getAttribute('aria-pressed'),'true');
 await page.keyboard.press('Escape');
 await page.locator('dialog[open]').waitFor({state:'hidden'});
}

async function checkSystemButton(button){
 assert.equal(await button.evaluate(el=>getComputedStyle(el).forcedColorAdjust),'none',
  'keep persistent controls in the shared system palette: '+button);
}

async function checkQuick(page,forcedColors){
 if(forcedColors==='active')await checkSystemButton(page.locator('#play-next-round'));
 const scopes=page.locator('.play-spell-scopes button[aria-pressed]');
 await choose(page,scopes.nth(1),forcedColors);
 await choose(page,scopes.last(),forcedColors);
 const original=page.viewportSize();
 const id='srd51:2014:spell:magic-missile';
 const circle=page.locator('[data-play-cast-level="'+id+'"][data-level="2"]');
 const picker=page.locator('[data-play-cast-select="'+id+'"]');
 const resize=async size=>{await page.setViewportSize(size);await settle(page);};
 await resize({width:1512,height:982});
 const filter=page.locator('#quick-filter-exhausted');
 await filter.scrollIntoViewIfNeeded();
 const position=await filter.boundingBox();
 const palette=()=>filter.evaluate(el=>{
  const style=getComputedStyle(el);
  return [style.color,style.backgroundColor];
 });
 const originalColors=await palette();
 for(const pressed of [true,false]){
  await filter.tap();
  await settle(page);
  assert.equal(await filter.getAttribute('aria-pressed'),String(pressed));
  assert.equal(await page.locator('#quick-resource-list').getAttribute('data-show-exhausted'),String(pressed));
  assert.deepEqual(await filter.boundingBox(),position,'resource filter moved');
  if(forcedColors==='active'){
   await checkTapFrame(page,filter);
   assert.deepEqual(await palette(),pressed?[...originalColors].reverse():originalColors);
  }
 }
 const heading=page.locator('#play-resource-toggle');
 for(const expanded of [false,true]){
  await heading.tap();
  await settle(page);
  assert.equal(await heading.getAttribute('aria-expanded'),String(expanded));
  assert.equal(await filter.isVisible(),expanded);
  if(forcedColors==='active')await checkTapFrame(page,heading);
 }
 const tools=page.locator('#quick-tools-toggle');
 for(const open of [true,false]){
  await tools.tap();
  await settle(page);
  assert.equal(await page.locator('#quick-note').isVisible(),open);
  if(forcedColors==='active')await checkTapFrame(page,tools);
 }
 await choose(page,circle,forcedColors);
 await resize({width:390,height:844});
 await picker.waitFor();
 assert.equal(await picker.inputValue(),'2');
 assert.ok(await circle.isHidden());
 await resize({width:1512,height:982});
 await circle.waitFor();
 assert.equal(await circle.getAttribute('aria-pressed'),'true');
 assert.ok(await picker.isHidden());
 await resize(original);
}

async function check(page,theme,forcedColors){
 page.setDefaultTimeout(5000);
 await page.addInitScript(color=>localStorage.setItem('skaz-theme',color),theme);
 await page.goto(origin+'/#play');
 const nav=page.locator('.sidebar nav:visible,.bottomnav:visible');
 await nav.locator('[data-page=play][aria-current=page]').waitFor();
 await page.evaluate(()=>document.fonts.ready);
 await checkQuick(page,forcedColors);
 for(const [route,group] of [['spells','.book-scopes'],['library','.catalog-layout'],['inventory','.inventory-quick-filters']]){
  await nav.locator('[data-page='+route+']').tap();
  if(route==='spells'&&forcedColors==='active'){
   await checkSystemButton(page.locator('#magic-slot-balances button[data-resource=slot1]').first());
  }
  if(route==='library')await choose(page,page.locator('[data-catalog-kind=spell]'),forcedColors);
  await checkGroup(page,group,forcedColors);
 }
 await checkWallet(page,forcedColors);
 await page.getByRole('button',{name:'Добавить предмет',exact:true}).first().tap();
 await checkGroup(page,'.inventory-picker-groups',forcedColors);
 await page.keyboard.press('Escape');
 await page.locator('dialog[open]').waitFor({state:'hidden'});
}

try{
 await new Promise((ok,fail)=>fixture.server.once('error',fail).listen(4337,'127.0.0.1',ok));
 const revision=async()=>(await (await fetch(origin+'/api/workspace')).json()).revision;
 const before=await revision();
 const browser=await chromium.launch({channel:'msedge',ignoreDefaultArgs:['--hide-scrollbars'],
  args:process.argv.includes('--large-type')?['--blink-settings=minimumFontSize=24']:[]});
 try{
  for(const theme of ['polar','coal','atlas']){
   for(const [width,height,forcedColors,colorScheme] of [[1180,820,'active','dark'],[320,568,'active','light'],[820,1180,'none','light']]){
    const page=await browser.newPage({viewport:{width,height},hasTouch:true,forcedColors,colorScheme});
    try{
     await check(page,theme,forcedColors);
     console.log(theme,width,height,forcedColors,'OK');
    }finally{await page.close();}
   }
  }
  assert.equal(await revision(),before);
 }finally{await browser.close();}
}finally{if(fixture.server.listening)await fixture.stop();}
