import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';

const [pkg,mode,...extra]=process.argv.slice(2);
if(!pkg||extra.length||mode&&mode!=='--large-type')throw Error('Usage: node scripts/verify-wallet-rotation-252.mjs PLAYWRIGHT_PACKAGE [--large-type]');
const {chromium}=createRequire(resolve(pkg))('playwright');
const origin='http://127.0.0.1:4337';
const {server,stop}=createQuickAccessFixture({coinWalletWrites:true});
const read=async()=>await (await fetch(origin+'/api/workspace')).json();
const browser=await chromium.launch({channel:'msedge',args:mode?['--blink-settings=minimumFontSize=24']:[]});
const frame=page=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
const hit=el=>{
 const r=el.getBoundingClientRect();
 return el===document.activeElement&&el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
};
const ready=page=>page.locator('#sync-status[data-state=ready]').waitFor();
try{
 await new Promise((ok,fail)=>{server.once('error',fail);server.listen(4337,'127.0.0.1',ok)});
 const page=await browser.newPage({viewport:{width:1512,height:982},hasTouch:true});
 page.setDefaultTimeout(5000);
 const l=sel=>page.locator(sel);
 await page.goto(origin+'/#play');await ready(page);
 const rotate=async(width,height)=>{await page.setViewportSize({width,height});await frame(page)};
 const visible=async sel=>{
  assert.ok(await l(sel).evaluate(hit),sel+' focus and centre');
  if(sel==='#inventory-wallet')assert.ok(await l(sel).evaluate(n=>{
   const r=n.getBoundingClientRect(),dock=document.querySelector('.bottomnav')?.getBoundingClientRect();
   return r.top>=0&&r.bottom<=(dock?.height?dock.top:innerHeight)+1;
  }),'entire wallet above navigation');
 };
 await l('#workspace-wallet').tap();const b='#inventory-wallet';await l(b).waitFor();await frame(page);await visible(b);
 await l(b).tap();await l('#wallet-operation-manual').tap();
 await l('#resource-gold').fill('1');await l('#resource-sp').fill('2');
 await rotate(700,212);await visible('#resource-sp');
 await l('#resource-check').tap();await l('#resource-confirm').tap();await ready(page);await frame(page);
 const manual=await read();
 assert.equal(manual.state.gold,1);
 assert.deepEqual(manual.state.coins,{cp:0,sp:2,ep:0,pp:0});
 assert.equal(await l('dialog[open]').count(),0);
 await visible(b);
 await rotate(820,1180);
 await visible(b);await l(b).tap();
 await l('[data-wallet-coin=sp]').tap();await l('[data-wallet-kind=spend]').tap();
 const amt='#wallet-operation-amount';await l(amt).fill('3');await rotate(700,212);await visible(amt);
 assert.match(await l('#wallet-operation-preview').innerText(),/Сдача: 0,9 зм.*0 → 1 эм.*2 → 4 см/);
 assert.equal((await read()).revision,manual.revision);
 await page.keyboard.press('Enter');await l('#wallet-operation-status:not(:empty)').waitFor();await frame(page);
 await l('#wallet-operation-status').getByText('Кошелёк сохранён').waitFor();
 const paid=await read();
 assert.equal(paid.revision,manual.revision+1);
 assert.equal(paid.state.gold,0);
 assert.deepEqual(paid.state.coins,{cp:0,sp:4,ep:1,pp:0});
 await page.keyboard.press('Escape');await frame(page);await visible(b);
 await rotate(820,1180);await visible(b);
 await rotate(700,212);await visible(b);
 await page.reload();await ready(page);
 await l('#workspace-wallet').tap();
 assert.match(await l('#wallet-operation-total').innerText(),/0,9 зм/);
 assert.equal((await read()).revision,paid.revision);
 console.log(mode||'normal','1 gp + 2 sp → 1 ep + 4 sp, focus and reload OK');
}finally{await browser.close();await stop()}
