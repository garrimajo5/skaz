import {createQuickAccessFixture} from './quick-access-fixture.mjs';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
if(!process.argv[2])throw Error('Usage: node scripts/verify-campaign-refresh-252.mjs PLAYWRIGHT_PACKAGE_JSON [--large-type] [--reconnect|--routes]');
const {chromium}=createRequire(resolve(process.argv[2]))('playwright');
const fixture=createQuickAccessFixture({campaignPeople:true});
const settle=page=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(r)))));

// A regular workspace update must not change the route or move the active navigation item.
async function checkRoutes(writer,reader,origin,read,theme){
 const sizes={polar:[[1512,982],[320,568]],coal:[[1180,820],[820,1180]],atlas:[[390,844],[568,320]]};
 const firstCircle='.resource-group:visible button[aria-label*="Ячейка 1 круга"]:visible';
 await writer.setViewportSize({width:1512,height:982});

 await reader.goto(origin+'/#play');
 await writer.goto(origin+'/#play');
 const nav=reader.locator('.sidebar nav:visible,.bottomnav:visible');
 const current=nav.locator('[aria-current=page]:visible');
 assert.equal(await reader.locator('body').getAttribute('data-theme'),theme);
 const routes=['hero','spells','inventory','journal','quests','library','play','campaign','people'];
 for(const [width,height] of sizes[theme]){
  await reader.setViewportSize({width,height});
  for(const dest of routes){
   const nested=dest==='people'&&width<1320;
   if(dest==='people')await reader.locator('.campaign-sections button[data-target=people]').tap();
   else await nav.locator('button[data-page='+dest+']:visible').tap();
   await settle(reader);
   const label=[theme,width,height,dest].join(' ');
   const before=await read();
   const bounds=await current.boundingBox();
   assert.ok(bounds,label);
   await writer.bringToFront();
   const slot=writer.locator(firstCircle).last();
   await slot.tap();
   await writer.locator('#sync-status[data-status=ready]').waitFor({state:'attached'});
   const after=await read();
   assert.equal(after.revision,before.revision+1,label);
   assert.equal(after.state.slots[1],before.state.slots[1]===3?4:3,label);

   await reader.bringToFront();
   await reader.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
   await reader.locator('#sync-status[data-status=stale]').waitFor({state:'attached'});
   await reader.locator('#session-menu-trigger').tap();
   await reader.locator('#sync-refresh').tap();
   await reader.locator('#sync-status[data-status=ready]').waitFor({state:'attached'});
   await settle(reader);
   assert.equal(await reader.locator('#session-menu').getAttribute('open'),null,label);
   assert.equal(await reader.evaluate(()=>document.activeElement?.id),'session-menu-trigger',label);
   assert.equal(await reader.locator('body').getAttribute('data-page'),dest==='people'?'campaign':dest,label);
   if(dest==='people')assert.equal(await reader.locator('.campaign-sections [aria-current=page]').getAttribute('data-target'),'people');
   if(dest==='people'&&!nested)assert.ok(await current.evaluate(el=>el.hasAttribute('data-campaign-people-shortcut')),label);
   else assert.equal(await current.getAttribute('data-page'),nested?'campaign':dest,label);
   assert.deepEqual(await current.boundingBox(),bounds,label);
   assert.ok(await current.evaluate(el=>{
    const r=el.getBoundingClientRect();
    return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
   }),label+' obstructed');
   if(dest==='play'){
    const shown=await reader.locator(firstCircle).first().evaluate(el=>el.closest('.resource-group').querySelector('.tracker-current').textContent);
    assert.equal(Number(shown),after.state.slots[1],label+' stale slot count');
   }
   assert.equal((await read()).revision,after.revision,label);
  }
  console.log(theme,width,height,routes.length,'routes OK');
 }
}

try{
 await new Promise((ok,fail)=>fixture.server.once('error',fail).listen(4337,'127.0.0.1',ok));
 const origin='http://127.0.0.1:4337';
 const read=async()=>await (await fetch(origin+'/api/workspace')).json();
 const browser=await chromium.launch({
  ...(process.env.SKAZ_QA_ENGINE?{executablePath:process.env.SKAZ_QA_ENGINE}:{channel:'msedge'}),
  args:process.argv.includes('--large-type')?['--blink-settings=minimumFontSize=24']:[]
 });
 try{
  for(const theme of ['polar','coal','atlas']){
   const context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true});
   await context.addInitScript(value=>localStorage.setItem('skaz-theme',value),theme);
   const page=await context.newPage(),other=await context.newPage();
   for(const p of [page,other])p.setDefaultTimeout(7500);
   if(process.argv.includes('--routes')){
    await checkRoutes(page,other,origin,read,theme);
    await context.close();
    continue;
   }
   await page.goto(origin+'/#play');await other.goto(origin+'/#campaign');
   await other.locator('.campaign-sections').waitFor();
   assert.equal(await other.locator('body').getAttribute('data-theme'),theme);
   const before=await read(),number=before.sessionNumber+1;
   const name='Берег <dragon> и старая мельница '+number;
   const index=String(number).padStart(2,'0');
   const check=async(p)=>{
    await p.locator('.play-session [data-session-index="'+index+'"]').waitFor({state:'attached'});
    assert.equal(await p.locator('.play-session').textContent(),'Сессия '+index+' · '+name);
    assert.equal(await p.locator('.play-session dragon').count(),0);
   };
   await other.setViewportSize({width:820,height:1180});
   await other.locator('.campaign-sections button[data-target=people]').tap();
   await other.getByRole('button',{name:'Добавить персонажа',exact:true}).tap();
   await other.locator('.campaign-form input[name=name]').fill('Тест');
   await other.keyboard.press('Shift+ArrowLeft');
   await page.bringToFront();
   await page.locator('#session-menu-trigger').tap();
   await page.locator('#session-settings').tap();
   await page.locator('#new-session').tap();
   await page.locator('#session-name').fill(name);
   await page.locator('#session-date').fill('2026-12-25');
   // Lose the first response after the server commits, then retry from the menu.
   let calls=0;
   await page.route('**/api/sessions',async route=>{
     if(route.request().method()!=='POST'||calls++)return route.continue();
     const res=await route.fetch();assert.ok(res.ok()); await route.abort('failed');
   });
   await page.locator('#new-session-form button').tap();
   await page.locator('#sync-status[data-status=pending]').waitFor({state:'attached'});
   assert.equal((await read()).revision,before.revision+1);
   await page.locator('#session-menu-trigger').tap();
   await page.locator('#sync-retry').tap();
   await check(page);
   const after=await read();
   assert.equal(after.sessionNumber,number);assert.equal(after.revision,before.revision+1);
   assert.equal(after.state.hp,before.state.hp);assert.deepEqual(after.state.slots,before.state.slots);
   await page.reload();await check(page);
   await page.setViewportSize({width:1512,height:982});await settle(page);
   assert.equal(await page.locator('#workspace-session-name').textContent(),name);

   await other.bringToFront();
   await other.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
   await other.locator('#sync-status[data-status=stale]').waitFor({state:'attached'});
   const field=other.locator('.campaign-form input[name=name]');
   assert.equal(await field.inputValue(),'Тест');
   assert.equal(calls,2);
   await other.setViewportSize({width:1180,height:820});await settle(other);
   assert.deepEqual(await field.evaluate(el=>[el===document.activeElement,el.selectionStart,el.selectionEnd]),[true,3,4]);
   let warning;
   other.once('dialog',d=>{warning=d.message();return d.dismiss();});await other.keyboard.press('Escape');await settle(other);
   assert.equal(await field.inputValue(),'Тест');
   assert.match(warning,/скопировать текст/);
   other.once('dialog',d=>d.accept());
   await other.keyboard.press('Escape');await settle(other);
   await other.locator('dialog[open]').waitFor({state:'hidden'});
   const savedDraft=()=>other.evaluate(()=>Object.values(localStorage).some(v=>v.includes('Тест')&&v.includes('entity-form')));
   assert.ok(await savedDraft());
   await other.locator('#session-menu-trigger').tap();
   if(await other.locator('#sync-check').isVisible())await other.locator('#sync-check').tap();
   await other.locator('#sync-status[data-status=stale]').waitFor({state:'attached'});
   if(!await other.locator('#sync-refresh').isVisible())await other.locator('#session-menu-trigger').tap();
   const reconnect=process.argv.includes('--reconnect');
   if(reconnect)await other.route('**/api/workspace',route=>route.abort('failed'),{times:1});
   await other.locator('#sync-refresh').tap();
   if(reconnect){
    await other.locator('#sync-retry').waitFor();
    assert.equal(await other.locator('#session-menu').getAttribute('open'),'');
    await other.locator('#sync-retry').tap();
   }
   await check(other);
   assert.equal(await other.locator('#session-menu').getAttribute('open'),null);
   await other.locator('.campaign-sections [data-target=people][aria-current=page]').waitFor();
   assert.equal((await read()).revision,after.revision);
   for(const [width,height,symbol] of [[1180,820,'campaign'],[1512,982,'people'],[320,568,'campaign'],[568,320,'campaign'],[390,844,'campaign']]){
    await other.setViewportSize({width,height});await settle(other);
    const current=other.locator('.sidebar nav:visible,.bottomnav:visible').locator('[aria-current=page]:visible');
    assert.equal(await current.count(),1);
    assert.ok(await current.evaluate(el=>{
     const r=el.getBoundingClientRect();
     return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
    }),theme+' '+width+'×'+height);
    assert.equal(await current.locator('[data-ui-icon='+symbol+']').count(),1);
   }
   await other.getByRole('button',{name:'Добавить персонажа',exact:true}).tap();
   assert.ok(await savedDraft());
   assert.equal(await field.inputValue(),'');
   console.log(browser.version(),theme,'session',number,'OK');
   await context.close();
  }
 }finally{await browser.close();}
}finally{await fixture.stop();}
