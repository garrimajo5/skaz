import {createQuickAccessFixture} from './quick-access-fixture.mjs';
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import {resolve} from 'node:path';

const [pkg,font,...extra]=process.argv.slice(2);
if(!pkg||extra.length||font&&font!=='--large-type')throw Error('Usage: node scripts/verify-catalog-spell-return-252.mjs PLAYWRIGHT_PACKAGE [--large-type]');
const {chromium}=createRequire(resolve(pkg))('playwright');
const origin='http://127.0.0.1:4337';
const browser=await chromium.launch({channel:'msedge',args:font?['--blink-settings=minimumFontSize=24']:[]});
try{
 for(const [width,height,theme,mode] of [
  [390,844,'polar','lost'],[744,1133,'atlas','lost'],[1180,820,'coal','503'],
  [1512,982,'polar','lost'],[320,568,'coal','lost'],[568,320,'atlas','ok']
 ]){
  const f=createQuickAccessFixture({wizardBook:true});
  const p=await browser.newPage({viewport:{width,height},hasTouch:true});
  const errors=[];p.on('pageerror',e=>errors.push(e.message));
  try{
   await new Promise((ok,fail)=>f.server.once('error',fail).listen(4337,'127.0.0.1',ok));
   p.setDefaultTimeout(7500);
   const l=s=>p.locator(s);
   await p.addInitScript(t=>localStorage.setItem('skaz-theme',t),theme);
   await p.goto(origin+'/#library');
   await l('#sync-status[data-state=ready]').waitFor();
   const get=async path=>(await p.request.get(origin+'/api/'+path)).json();
   await l('[data-catalog-kind=spell]').press('Enter');
   const b=l('[data-catalog-book]').first(), read=l('[data-catalog-entry]').first();
   await b.waitFor();
   const id=await b.getAttribute('data-catalog-book-id');
   assert.equal(id,'srd51:2014:spell:acid-arrow');
   const mark=async()=> (await get('spellbook')).entries.find(e=>e.catalogId===id)?.status;
   const before=(await get('workspace')).revision;
   assert.equal(await mark(),undefined);
   await read.press('Enter');
   const writes=[];
   await p.route('**/api/spellbook',async route=>{
    if(route.request().method()!=='POST')return route.continue();
    writes.push(route.request().postDataJSON());
    if(writes.length===1){
     if(mode==='lost'){
      const res=await route.fetch();
      assert.ok(res.ok());
      await res.dispose();
      return route.abort('failed');
     }
     if(mode==='503')return route.fulfill({status:503,json:{}});
    }
    return route.continue();
   });
   await l('#catalog-prepared').press('Enter');
   if(mode!=='ok'){
    await l('#sync-status[data-state=problem]').waitFor();
    assert.equal(await mark(),mode==='lost'?'prepared':undefined);
    assert.equal(await b.innerText(),'Сверить запись');
    assert.equal(await b.getAttribute('aria-label'),'Сверить запись в меню СКАЗ: Кислотная стрела');
    assert.ok(await b.evaluate(n=>document.activeElement===n));
    assert.equal(await b.locator('[data-ui-icon]').isVisible(),false);
    assert.equal(await l('[data-catalog-book]').nth(1).getAttribute('aria-disabled'),'true');
    await read.tap();
    assert.match(await l('#catalog-book-status').innerText(),/Сохранение отметки не подтверждено/);
    await p.keyboard.press('Escape');
    if(mode==='503'||width===390){
     await l('nav:visible [data-page="play"]:visible').first().press('Enter');
     await l('#catalog-results').waitFor({state:'detached'});
     await l('nav:visible [data-page="library"]:visible').first().press('Enter');
     await b.waitFor();
     assert.equal(await b.innerText(),'Сверить запись');
    }
    if(width===320||mode==='503'){
     await l('#catalog-layout-list').press('Enter');
     await l('#catalog-layout-cards').press('Enter');
    }
    if(width===744||width===1512){
     await p.reload();
     await l('#sync-status[data-state=problem]').waitFor();
     await l('[data-catalog-kind=spell]').press('Enter');
    }
    await b.waitFor();
    assert.equal(await b.innerText(),'Сверить запись');
    assert.equal(await b.getAttribute('data-catalog-book-id'),id);
    if(width===744)await b.tap();
    else await b.press('Enter');
    const retry=l('#sync-retry');
    await retry.waitFor();
    assert.ok(await retry.evaluate(n=>document.activeElement===n));
    assert.equal(writes.length,1);
    await retry.tap();
   }
   await l('#sync-status[data-state=ready]').waitFor();
   await l('[data-catalog-book][aria-label="Изменить отметку: Кислотная стрела"]').waitFor();
   assert.equal(await b.getAttribute('aria-disabled'),null);
   assert.equal(writes.length,mode==='ok'?1:2);
   assert.deepEqual(writes.at(-1),writes[0]);
   assert.equal(await mark(),'prepared');
   await p.reload();
   await l('#sync-status[data-state=ready]').waitFor();
   assert.equal(await mark(),'prepared');
   assert.equal((await get('workspace')).revision,before+1);
   assert.deepEqual(errors,[]);
   console.log(width,height,theme,mode,'prepared once, focus and reload OK');
  }finally{await p.close();await f.stop()}
 }
}finally{await browser.close()}