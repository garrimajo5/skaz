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
 for(const [width,height,theme,mode,remove] of [
  [390,844,'polar','lost'],[744,1133,'atlas','lost'],[1180,820,'coal','503'],
  [1512,982,'polar','lost'],[320,568,'coal','lost'],[568,320,'atlas','ok'],
  [390,844,'coal','lost',true],[820,1180,'polar','503',true],[1180,820,'atlas','lost',true],
  [1512,982,'polar','403',true],[744,1133,'atlas','409',true],
  [390,844,'coal','400',true],[1180,820,'atlas','422',true]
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
    if(writes.length===(remove?2:1)){
     if(mode==='lost'){
      const res=await route.fetch();
      assert.ok(res.ok());
      await res.dispose();
      return route.abort('failed');
     }
     if(mode!=='ok')return route.fulfill({status:Number(mode),json:{}});
    }
    return route.continue();
   });
   await l('#catalog-prepared').press('Enter');
   if(remove){
    await l('[data-catalog-book][aria-label="Изменить отметку: Кислотная стрела"]').waitFor();
    const field=l('#spellbook-status'),save=l('#spellbook-save');
    const receipt=l('#toast.show[data-book-saved=true]');
    await receipt.waitFor();
    await b.tap();
    await field.selectOption('remove');
    await p.keyboard.press('Escape');
    assert.equal(writes.length,1);
    assert.ok(await b.evaluate(n=>document.activeElement===n));
    await b.tap();
    assert.equal(await field.inputValue(),'prepared');
    await field.selectOption('remove');
    assert.ok(await receipt.isVisible());
    await save.press('Enter');
    const rejected=mode==='400'||mode==='422';
    const blocked=rejected||mode==='403'||mode==='409';
    await l('#spellbook-save[data-catalog-save='+(blocked?'blocked':'retry')+']').waitFor();
    assert.equal(await receipt.count(),0);
    assert.equal(writes.length,2);
    assert.equal(writes[1].status,'remove');
    assert.equal(await mark(),mode==='lost'?undefined:'prepared');
    if(blocked){
     if(rejected){
      assert.match(await l('#spellbook-save-feedback').innerText(),/отклон/i);
      assert.equal(await l('#sync-retry').count(),0);
     }
     await p.keyboard.press('Escape');
     assert.equal(await b.getAttribute('aria-disabled'),'true');
     await b.press('Enter');
     assert.equal(await l('#dialog[open]').count(),0);
     if(rejected){
      await read.press('Enter');
      await l('#dialog[open]').waitFor();
      assert.match(await l('#dialog').innerText(),/Отметка отклонена/);
      await p.keyboard.press('Escape');
     }
     assert.equal(writes.length,2);
     assert.equal((await get('workspace')).revision,before+1);
    }else{
     assert.ok(await save.evaluate(n=>document.activeElement===n));
     if(width===390){
      await p.keyboard.press('Escape');
      assert.equal(await b.innerText(),'Сверить запись');
      await b.tap();
      await l('#sync-retry').tap();
     }else{
      await save.tap();
      await receipt.waitFor();
     }
     await l('#sync-status[data-state=ready]').waitFor();
     await l('[data-catalog-book][aria-label="В книгу заклинаний: Кислотная стрела"]').waitFor();
     assert.equal(writes.length,3);
     assert.deepEqual(writes[2],writes[1]);
     await p.reload();
     await l('#sync-status[data-state=ready]').waitFor();
     assert.equal(await mark(),undefined);
     assert.equal((await get('workspace')).revision,before+2);
    }
    assert.deepEqual(errors,[]);
    console.log(width,height,theme,mode,'cancel, removal and receipt OK');
    continue;
   }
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