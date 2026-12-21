import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createFieldFixture} from './field-fixture.mjs';
import {createApp} from '../server/app.mjs';

const [pkg,mode,...extra]=process.argv.slice(2);
if(!pkg||extra.length||mode&&mode!=='--large-type')throw Error('Usage: node scripts/verify-add-spell-focus-252.mjs PLAYWRIGHT_PACKAGE [--large-type]');
const {chromium}=createRequire(resolve(pkg))('playwright');
const origin='http://127.0.0.1:4337';
const store=createFieldFixture();
const server=createApp(store);
const browser=await chromium.launch({channel:'msedge',args:mode?['--blink-settings=minimumFontSize=24']:[]});
const frame=page=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
const hit=el=>{
 const r=el.getBoundingClientRect();
 return el===document.activeElement&&el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
};
const ready=page=>page.locator('#sync-status[data-state=ready]').waitFor();
try{
 await new Promise((ok,fail)=>{server.once('error',fail);server.listen(4337,'127.0.0.1',ok)});
 const page=await browser.newPage({viewport:{width:820,height:1180},hasTouch:true});
 page.setDefaultTimeout(5000);
 const l=sel=>page.locator(sel);
 const go=dest=>l(':is(.sidebar nav,.bottomnav) button[data-page='+dest+']:visible').first().tap();
 await page.goto(origin+'/#play');await ready(page);
 await l('#play-battle-toggle').tap();await l('#play-next-round').tap();
 await go('spells');
 const add=l('#book-add-spell'),search=l('#play-search-query');
 const silence=l('[data-personal-spell]').filter({hasText:'Тишина'});
 for(const cancel of [true,false]){
  await page.setViewportSize({width:820,height:1180});await frame(page);
  await add.tap();await search.fill('Тишина');
  await page.setViewportSize({width:700,height:212});await frame(page);
  assert.ok(await search.evaluate(hit));
  if(cancel){
   await page.keyboard.press('Escape');
  }else{
   await search.press('Enter');
   const choice=l('[data-play-search-result]').filter({hasText:'Тишина'}).first();
   await choice.tap();
   await l('#spellbook-status').selectOption('known');
   await l('#spellbook-save').tap();await ready(page);
  }
  await l('dialog[open]').waitFor({state:'hidden'});await frame(page);
  assert.ok(await add.evaluate(hit),cancel?'cancel':'save');
  if(cancel)assert.equal(await silence.count(),0);
  else await silence.waitFor();
 }
 await go('play');await frame(page);
 assert.equal(await l('#play-round-label').innerText(),'2');
 await l('#play-battle-end').tap();await frame(page);
 assert.ok(await l('#play-battle-toggle').isVisible());
 await page.reload();await ready(page);
 await go('spells');await l('[data-personal-spell]').first().waitFor();
 await silence.waitFor();
 assert.equal(await silence.count(),1);
 assert.equal(store.read().state.hp,40);
 console.log(mode||'normal','cancel/save focus OK, round 2 ended, Тишина ×1, HP 40');
}finally{
 await browser.close();
 if(server.listening){server.closeAllConnections();await new Promise(ok=>server.close(ok))}
 store.close();
}
