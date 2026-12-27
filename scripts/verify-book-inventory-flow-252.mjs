import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';

const [pkg]=process.argv.slice(2);
if(!pkg)throw Error('Usage: node scripts/verify-book-inventory-flow-252.mjs PLAYWRIGHT_PACKAGE_JSON');
const {chromium}=createRequire(resolve(pkg))('playwright');
const origin='http://127.0.0.1:4337';
const read=async()=>await (await fetch(origin+'/api/workspace')).json();
const settle=p=>p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));

async function verifyAcrossPages(browser,theme,width,height,withCounter){
 const wizardCounters=withCounter?[{id:'slot-first-111',name:'Ячейки первого круга',current:3,max:4}]:[];
 const fixture=createQuickAccessFixture({chargedItem:true,wizardBook:true,wizardCounters});
 const p=await browser.newPage({viewport:{width,height},hasTouch:true});
 p.setDefaultTimeout(6000);
 try{
  await new Promise((ok,fail)=>fixture.server.once('error',fail).listen(4337,'127.0.0.1',ok));
  await p.addInitScript(t=>localStorage.setItem('skaz-theme',t),theme);
  await p.goto(origin+'/#spells');
  const missile=p.locator('[data-personal-spell$=":magic-missile"]');
  const cast=p.locator('[data-play-cast$=":magic-missile"]').first();
  const potion=p.locator('[data-play-spend$=":potion-of-healing"]').first();
  const item=p.locator('[data-inventory-index]').filter({hasText:'Potion of Healing'});
  const minus=item.locator('[data-inventory-delta="-1"]');
  const single=item.locator('.inventory-item-quantity').filter({hasText:'1 шт.'});
  const go=async key=>{
   await p.locator('nav [data-page="'+key+'"]:visible').tap();
   await p.locator('body[data-page="'+key+'"]').waitFor();
   await settle(p);
  };
  const mark=async status=>{
   await missile.press('Enter');
   await p.locator('#spellbook-status').selectOption(status);
   await p.locator('#spellbook-save').tap();
   await p.locator('#dialog[open]').waitFor({state:'hidden'});
  };
  await missile.waitFor();
  assert.equal(await p.locator('body').getAttribute('data-theme'),theme);
  const initial=await read();
  await go('play');
  await cast.waitFor();
  await go('spells');
  await mark('known');
  await go('play');
  await potion.waitFor();
  assert.equal(await cast.count(),0);

  await go('inventory');
  await minus.tap();
  await single.waitFor();
  await go('play');
  await potion.tap();
  await potion.waitFor({state:'detached'});
  await go('inventory');
  await p.locator('[data-inventory-read]').first().waitFor();
  assert.equal(await item.count(),0);
  await p.locator('#toast.show #undo').tap();
  await single.waitFor();
  assert.equal((await read()).revision,initial.revision+4);
  await go('play');
  await potion.waitFor();
  assert.equal(await cast.count(),0);

  await go('inventory');
  await minus.focus();
  await p.keyboard.down('Enter');
  await item.waitFor({state:'detached'});
  await p.locator('[data-inventory-read]:focus').filter({hasText:'Палочка секретов'}).waitFor();
  await p.keyboard.down('Enter');
  await p.keyboard.up('Enter');
  await settle(p);
  assert.equal(await p.locator('#dialog[open]').count(),0);
  assert.equal((await read()).revision,initial.revision+5);

  await go('spells');
  await p.locator('[data-book-scope="all"]').tap();
  await mark('prepared');
  await go('play');
  await cast.waitFor();
  assert.equal(await potion.count(),0);
  const prepared=await read();
  assert.equal(prepared.revision,initial.revision+6);
  assert.deepEqual(prepared.characterSheet.counters,initial.characterSheet.counters);
  await cast.tap();
  if(withCounter){
   const [saved]=await Promise.all([
    p.waitForResponse(origin+'/api/resources/change'),
    p.locator('#play-cast-form button[type=submit]').tap()
   ]);
   assert.equal(saved.status(),200);
   assert.equal(await saved.finished(),null);
   await p.locator('#sync-status[data-state=ready]').waitFor();
  }else{
   await p.locator('#play-manual-cast-form').waitFor();
   await p.keyboard.press('Escape');
  }
  await p.locator('#dialog[open]').waitFor({state:'hidden'});
  if(!withCounter)assert.ok(await cast.evaluate(el=>document.activeElement===el));
  await p.reload();
  await cast.waitFor();
  const final=await read();
  assert.equal(final.revision,initial.revision+(withCounter?7:6));
  assert.deepEqual(final.characterSheet.counters.map(c=>c.current),withCounter?[2]:[]);
  assert.deepEqual(final.state.slots,initial.state.slots);
  assert.equal(await potion.count(),0);
  console.log(theme,width,height,withCounter?'counter':'cancel','book, inventory, undo and cast OK');
 }finally{
  await p.close();
  if(fixture.server.listening)await fixture.stop();
 }
}

for(const size of [0,24]){
 const browser=await chromium.launch({channel:'msedge',ignoreDefaultArgs:['--hide-scrollbars'],args:size?['--blink-settings=minimumFontSize='+size]:[]});
 try{
  for(const args of [['polar',390,844],['coal',820,1180],['atlas',1180,820]]){
   for(const withCounter of [true,false])await verifyAcrossPages(browser,...args,withCounter);
  }
 }finally{await browser.close();}
}
