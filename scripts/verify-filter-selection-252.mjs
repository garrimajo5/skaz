import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';

if(!process.argv[2])throw Error('Usage: node scripts/verify-filter-selection-252.mjs PLAYWRIGHT_PACKAGE_JSON [--large-type]');
const {chromium}=createRequire(resolve(process.argv[2]))('playwright');
const origin='http://127.0.0.1:4337';
const fixture=createQuickAccessFixture();
const settle=page=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));

async function checkGroup(page,selector){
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
 await buttons.nth(1).tap();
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

async function check(page,theme){
 page.setDefaultTimeout(5000);
 await page.addInitScript(color=>localStorage.setItem('skaz-theme',color),theme);
 await page.goto(origin+'/#play');
 const nav=page.locator('.sidebar nav:visible,.bottomnav:visible');
 await nav.locator('[data-page=play][aria-current=page]').waitFor();
 await page.evaluate(()=>document.fonts.ready);
 for(const [route,group] of [['spells','.book-scopes'],['library','.catalog-layout'],['inventory','.inventory-quick-filters']]){
  await nav.locator('[data-page='+route+']').tap();
  await checkGroup(page,group);
 }
 await page.getByRole('button',{name:'Добавить предмет',exact:true}).first().tap();
 await checkGroup(page,'.inventory-picker-groups');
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
     await check(page,theme);
     console.log(theme,width,height,forcedColors,'OK');
    }finally{await page.close();}
   }
  }
  assert.equal(await revision(),before);
 }finally{await browser.close();}
}finally{if(fixture.server.listening)await fixture.stop();}
