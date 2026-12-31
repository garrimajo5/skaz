import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';

const [pkg,mode,...extra]=process.argv.slice(2);
if(!pkg||(mode&&mode!=='--large-type')||extra.length)throw Error('Provide Playwright package.json [--large-type]');
const {chromium}=createRequire(resolve(pkg))('playwright');
const browser=await chromium.launch({
 ...(process.env.SKAZ_QA_ENGINE?{executablePath:process.env.SKAZ_QA_ENGINE}:{channel:'msedge'}),
 ignoreDefaultArgs:['--hide-scrollbars'],args:mode?['--blink-settings=minimumFontSize=24']:[]
});
const fixture=createQuickAccessFixture({campaignPeople:true});
const sizes=[[320,568],[360,740],[390,844],[391,844],[412,915],[540,320],[568,320],[640,400],
 [641,400],[641,401],[700,212],[844,390],[744,1133],[1133,744],[820,1180],[1180,820],[1512,982]];
const frames=page=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))));

async function checkCrest(page,nav){
 const cdp=await page.context().newCDPSession(page);
 const overview=nav.locator('[data-target=overview]');
 const people=nav.locator('[data-target=people]');
 const add=page.getByRole('button',{name:'Добавить персонажа',exact:true});
 const query=page.locator('#campaign-query');
 for(const [width,height,left,right] of [[320,270,0,0],[320,270,26,0],[390,270,0,0],[568,270,0,36]]){
  await page.setViewportSize({width,height});
  await cdp.send('Emulation.setSafeAreaInsetsOverride',{insets:{left,right,top:0,bottom:0}});
  await frames(page);
  const state=await nav.evaluate(el=>{
   const crest=document.querySelector('#session-menu-trigger').getBoundingClientRect();
   const buttons=[...el.querySelectorAll('button')].map(b=>b.getBoundingClientRect());
   const controls=[...buttons,...['#campaign-query','#campaign-search-submit','#campaign-people-actions button']
    .map(selector=>document.querySelector(selector).getBoundingClientRect())];
   return {gap:Math.min(...controls.map(r=>r.left))-crest.right,
    end:document.documentElement.clientWidth-Math.max(...controls.map(r=>r.right)),
    rows:new Set(buttons.map(b=>b.top)).size};
  });
  const why=JSON.stringify({width,left,right,state});
  assert.ok(state.gap>=4&&state.end>=right,why);
  if(!mode&&width===320&&!left)assert.equal(state.rows,2,why);
  // A locator tap could scroll the control out from under the fixed menu.
  for(const control of [overview,add]){
   await control.evaluate(el=>scrollBy(0,el.getBoundingClientRect().top-9));
   await frames(page);
   const point=await control.evaluate(el=>{
    const r=el.getBoundingClientRect(),m=document.querySelector('#session-menu-trigger').getBoundingClientRect();
    const x=r.left+3,y=m.top+m.height/2;
    const hit=document.elementFromPoint(x,y);
    return {x,y,top:r.top,scrollY,control:el.textContent,hit:el.contains(hit),target:hit?.tagName};
   });
   assert.ok(point.hit,JSON.stringify({width,point}));
   await page.touchscreen.tap(point.x,point.y);
   await frames(page);
   assert.equal(await page.locator('#session-menu[open]').count(),0);
   if(control===overview){
    await nav.locator('[data-target=overview][aria-current=page]').waitFor();
    await people.tap();
    await query.waitFor();
    await frames(page);await frames(page);
   }else{
    await page.locator('#dialog .campaign-form input[name=name]').waitFor();
    await page.keyboard.press('Escape');
    await page.locator('#dialog').waitFor({state:'hidden'});
    assert.ok(await add.evaluate(el=>document.activeElement===el));
   }
  }
 }
}

function measure(buttons){
 const crest=document.querySelector('#session-menu-trigger').getBoundingClientRect();
 const dock=document.querySelector('.bottomnav').getBoundingClientRect();
 const active=document.activeElement.getBoundingClientRect();
 return buttons.map(button=>{
  const box=button.getBoundingClientRect();
  const icon=button.querySelector('svg').getBoundingClientRect();
  const range=document.createRange();
  range.selectNodeContents(button.lastChild);
  const text=range.getBoundingClientRect();
  const gap=parseFloat(getComputedStyle(button).columnGap);
  const sameRow=Math.abs(box.bottom-active.bottom)<1;
  return {
   name:button.dataset.target,
   centered:Math.abs(icon.left+text.right-box.left-box.right)<=2&&Math.abs(text.left-icon.right-gap)<=1,
   fits:box.height>=44&&box.width>=44&&button.scrollWidth<=button.clientWidth+1&&button.scrollHeight<=button.clientHeight+1,
   clear:!sameRow||(box.top>=0&&box.bottom<=(dock.height?dock.top:innerHeight)+1&&
    (box.left>=crest.right||box.top>=crest.bottom||box.bottom<=crest.top))
  };
 });
}

try{
 await new Promise((ok,no)=>fixture.server.once('error',no).listen(4337,'127.0.0.1',ok));
 for(const theme of ['polar','coal','atlas']){
  const page=await browser.newPage({viewport:{width:1512,height:982},hasTouch:true});
  page.setDefaultTimeout(5000);
  await page.addInitScript(color=>localStorage.setItem('skaz-theme',color),theme);
  await page.goto('http://127.0.0.1:4337/#play');
  await page.locator('#sync-status[data-state=ready]').waitFor();
  assert.equal(await page.locator('body').getAttribute('data-theme'),theme);
  const shortcut=page.locator('[data-campaign-people-shortcut]:visible');
  const glyph=selector=>page.locator(selector+' svg').evaluate(svg=>svg.innerHTML);
  const people=await glyph('[data-campaign-people-shortcut]:visible');
  assert.equal(new Set([people,...await Promise.all(['hero','spells','campaign'].map(id=>glyph('.sidebar nav [data-page='+id+']')))]).size,4);
  await shortcut.tap();
  const nav=page.locator('.campaign-sections');
  const current=nav.locator('[data-target=people]');
  assert.equal(await glyph('.campaign-sections [data-target=people]'),people);
  for(const [width,height] of sizes){
   await current.focus();
   await page.keyboard.press('Tab');
   await page.keyboard.press('Shift+Tab');
   await page.setViewportSize({width,height});
   await frames(page);
   await frames(page);
   const context=theme+' '+width+'×'+height;
   assert.ok(await current.evaluate(el=>el===document.activeElement&&el.getAttribute('aria-current')==='page'),context);
   const rows=await nav.locator('button').evaluateAll(measure);
   assert.equal(rows.length,4);
   for(const row of rows)assert.ok(row.centered&&row.fits&&row.clear,context+' '+JSON.stringify(row));
  }
  await nav.locator('[data-target=actions]').tap();
  await nav.locator('[data-target=actions][aria-current=page]').waitFor();
  await current.tap();
  await nav.locator('[data-target=people][aria-current=page]').waitFor();
  await checkCrest(page,nav);
  await page.close();
  console.log(theme,mode||'standard',sizes.length,'sizes OK');
 }
}finally{
 await browser.close();
 if(fixture.server.listening)await fixture.stop();
}
