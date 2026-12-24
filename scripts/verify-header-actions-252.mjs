import assert from 'node:assert/strict';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
if(!process.argv[2])throw Error('Usage: node scripts/verify-header-actions-252.mjs PLAYWRIGHT_PACKAGE_JSON');
const {chromium}=createRequire(resolve(process.argv[2]))('playwright');
const origin='http://127.0.0.1:4337';
const rev=async()=>(await (await fetch(origin+'/api/workspace')).json()).revision;
for(const coinWalletWrites of [false,true]){
 const f=createQuickAccessFixture({coinWalletWrites,campaignPeople:true});
 try{
  await new Promise((ok,fail)=>f.server.once('error',fail).listen(4337,'127.0.0.1',ok));
  const before=await rev();
  const b=await chromium.launch({channel:'msedge',ignoreDefaultArgs:['--hide-scrollbars']});
  try{
   for(const theme of ['polar','coal','atlas']){
    const p=await b.newPage({viewport:{width:1512,height:982},hasTouch:true});
    p.setDefaultTimeout(4500);
    await p.addInitScript(t=>localStorage.setItem('skaz-theme',t),theme);
    await p.goto(origin+'/#play');
    const l=sel=>p.locator(sel);
    const frame=()=>p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
    await l('#sync-status[data-status=ready]').waitFor();
    assert.equal(await l('body').getAttribute('data-theme'),theme);
    for(const [width,height] of [[1512,982],[1180,820],[820,1180],[390,844]]){
     await p.setViewportSize({width,height});await frame();
     const nav=l('.sidebar nav:visible,.bottomnav:visible');
     const hp=l('#workspace-health'),wallet=l('#workspace-wallet');
     for(const route of ['hero','spells','journal','play']){
      await nav.locator('[data-page='+route+']').tap();await frame();
      assert.equal(await nav.locator('[aria-current=page]:visible').getAttribute('data-page'),route);
      assert.equal(await wallet.locator('small use').getAttribute('href'),'#skaz-icon-arrow-right');
      assert.match(await wallet.getAttribute('aria-label'),/Перейти к кошельку в инвентаре/);
      assert.equal(await hp.locator('small use').getAttribute('href'),'#skaz-icon-edit');
     }
     const activate=async el=>{
      const svg=el.locator('small svg');
      if(await svg.isVisible())await svg.tap();else await el.press('Enter');
     };
     const cancel=async el=>{
      await p.keyboard.press('Escape');
      await l('dialog[open]').waitFor({state:'hidden'});await frame();
      assert.ok(await el.evaluate(e=>document.activeElement===e),el.toString()+' focus');
     };
     assert.ok(await hp.isVisible());
     await activate(hp);await l('#hp-value').waitFor();await cancel(hp);
     assert.ok(await wallet.isVisible());
     await activate(wallet);
     await l('#inventory-wallet').waitFor();await frame();
     assert.ok(await l('#inventory-wallet').evaluate(e=>e===document.activeElement));
     assert.equal(await wallet.locator('small use').getAttribute('href'),'#skaz-icon-edit');
     assert.ok((await wallet.getAttribute('aria-label')).includes(coinWalletWrites?'Изменить остатки':'Изменить золото'));
     await activate(wallet);
     await l(coinWalletWrites?'#wallet-operation-manual':'#resource-gold').waitFor();await cancel(wallet);
    }
    await p.close();console.log(theme,coinWalletWrites,'ok');
   }
   assert.equal(await rev(),before);
  }finally{await b.close()}
 }finally{await f.stop()}
}
