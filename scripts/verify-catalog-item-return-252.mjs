import {createQuickAccessFixture} from './quick-access-fixture.mjs';
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import {resolve} from 'node:path';

const [pkg,font,...extra]=process.argv.slice(2);
if(!pkg||extra.length||font&&font!=='--large-type')throw Error('Usage: node scripts/verify-catalog-item-return-252.mjs PLAYWRIGHT_PACKAGE [--large-type]');
const {chromium}=createRequire(resolve(pkg))('playwright');
const origin='http://127.0.0.1:4337';
const browser=await chromium.launch({channel:'msedge',args:font?['--blink-settings=minimumFontSize=24']:[]});
try{
 for(const [width,height,theme,mode] of [
  [390,844,'polar','lost'],[744,1133,'atlas','lost'],[1180,820,'coal','503'],
  [1512,982,'polar','lost'],[320,568,'coal','lost'],[568,320,'atlas','ok']
 ]){
  const f=createQuickAccessFixture({campaignPeople:true});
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
   const potion='srd51:2014:item:potion-of-healing';
   const count=async()=>{
    const rows=(await get('inventory')).entries.filter(item=>item.catalogId===potion);
    assert.equal(rows.length,1);
    return rows[0].quantity;
   };
   const revision=async()=> (await get('workspace')).revision;
   const start=await count(),version=await revision(),writes=[];
   await l('[data-catalog-kind=item]').press('Enter');
   assert.equal(start,2);
   const search=l('#catalog-search input[name=q]');
   await search.fill('Potion of Healing');
   await search.press('Enter');
   const opener=l('#catalog-results [data-catalog-entry]').filter({hasText:'Potion of Healing'}).first();
   await opener.waitFor();
   const title=await opener.getAttribute('aria-label');
   assert.ok(title?.trim());
   await opener.press('Enter');
   await l('#catalog-add-inventory').press('Enter');
   await l('#inventory-quantity').fill('2');
   await p.route('**/api/inventory',async route=>{
    if(route.request().method()!=='POST')return route.continue();
    writes.push(route.request().postDataJSON());
    // Commit on the real fixture server, then drop only its response.
    if(writes.length===1&&mode==='lost'){
     const response=await route.fetch();
     assert.ok(response.ok());
     await response.dispose();
     return route.abort('failed');
    }
    if(writes.length===1&&mode==='503')return route.fulfill({status:503,json:{error:'Временный сбой'}});
    return route.continue();
   });
   const button=l('#inventory-add-save');
   await button.press('Enter');
   if(mode!=='ok'){
    await l('#inventory-add-save[data-catalog-save=retry]').waitFor();
    assert.equal(await revision(),version+(mode==='lost'?1:0));
    assert.equal(await count(),start+(mode==='lost'?2:0));
    assert.equal(writes.length,1);
    await button.tap();
   }
   await l('#inventory-view').waitFor();
   assert.equal(writes.length,mode==='ok'?1:2);
   assert.equal(writes[0].catalogId,potion);
   assert.equal(writes[0].quantity,2);
   if(writes.length===2)assert.deepEqual(writes[0],writes[1]);
   assert.equal(await count(),start+2);
   assert.equal(await revision(),version+1);
   await p.keyboard.press('Escape');
   await p.waitForFunction(title=>document.activeElement?.getAttribute('aria-label')===title,title);
   // A catalog refresh can replace the opener. Re-resolve the locator after Escape.
   assert.ok(await opener.evaluate(button=>button===document.activeElement));
   await p.reload();
   await l('#sync-status[data-state=ready]').waitFor();
   assert.equal(await count(),4);
   assert.equal(await revision(),version+1);
   assert.equal(writes.length,mode==='ok'?1:2);
   assert.deepEqual(errors,[]);
   console.log(width,height,theme,mode,'potion 2 → 4, one revision, focus and reload OK');
  }finally{await p.close();await f.stop()}
 }
}finally{await browser.close()}