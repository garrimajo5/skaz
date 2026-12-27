import assert from 'node:assert/strict';
import {holdEnter} from './hold-enter-252.mjs';
import {randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';

const [pkg]=process.argv.slice(2);
if(!pkg)throw Error('Usage: node scripts/verify-resource-enter-252.mjs PLAYWRIGHT_PACKAGE_JSON [--large-type] [--status-strip]');
const {chromium}=createRequire(resolve(pkg))('playwright');
const origin='http://127.0.0.1:4337';
const browser=await chromium.launch({
 ...(process.env.SKAZ_QA_ENGINE?{executablePath:process.env.SKAZ_QA_ENGINE}:{channel:'msedge'}),
 ignoreDefaultArgs:['--hide-scrollbars'],args:process.argv.includes('--large-type')?['--blink-settings=minimumFontSize=24']:[]
});
const read=async path=>(await fetch(origin+'/api/'+path)).json();
const workspace=()=>read('workspace');
const inventory=async id=>(await read('inventory')).entries.find(item=>item.catalogId.endsWith(':'+id));
const potion=async()=>(await inventory('potion-of-healing'))?.quantity??0;

async function checkToggles(page,wide){
 const selectors=['#session-menu-trigger','#quick-tools-toggle'];
 if(wide)selectors.push('#play-resource-toggle','#quick-filter-exhausted');
 for(const selector of selectors){
  const button=page.locator(selector);
  const state=()=>button.evaluate(el=>el.matches('summary')?el.parentElement.open:
   (el.getAttribute('aria-expanded')??el.getAttribute('aria-pressed'))==='true');
  await button.waitFor();
  const original=await state();
  await holdEnter(page,button,async()=>{
   assert.equal(await state(),!original,selector);
   assert.ok(await button.evaluate(el=>document.activeElement===el),selector);
  });
  await page.keyboard.press('Enter');
  assert.equal(await state(),original,selector+' fresh Enter');
  await button.tap();
  assert.equal(await state(),!original,selector+' touch');
  await button.press('Space');
  assert.equal(await state(),original,selector+' Space');
 }
}

async function checkStrip(page,once){
 const find=selector=>page.locator(selector);
 const health=find('#workspace-health'),value=find('#hp-value');
 const before=(await workspace()).state;
 const closed=async()=>assert.equal(await find('#dialog[open]').count(),0,'dialog reopened after confirmation');
 await health.tap();
 const digit=find('[data-hp-key="3"]');
 await once(digit,0);
 assert.equal(await value.inputValue(),'3');
 await digit.press('Enter');
 assert.equal(await value.inputValue(),'33','two distinct presses');
 await once(find('[data-hp-key="⌫"]'),0);
 assert.equal(await value.inputValue(),'3');
 await value.fill('6');
 const half=find('#hp-half');
 await once(half,0);
 assert.equal(await half.getAttribute('aria-pressed'),'true');
 const damage=await once(value,1,-3);
 await closed();
 assert.equal(damage.hp,before.hp-3);
 await once(health,0);
 await find('#hp-heal').tap();
 await value.fill('3');
 await once(find('#apply-hp'),1,3);
 await closed();
 await health.press('Enter');
 await value.fill('999');
 await once(value,0);
 await find('#cancel-death').press('Enter');
 await closed();

 await health.press('Enter');
 await value.fill(String(before.hp));
 const zero=await once(value,1,-before.hp);
 assert.equal(zero.deathSaves.status,'dying');
 await closed();
 await health.tap();
 const failed=await once(find('[data-death-operation=death-1]'));
 assert.equal(failed.deathSaves.failures,2);
 await closed();
 await health.tap();
 await once(find('[data-death-operation=death-failure]'),0);
 await once(find('#cancel-death'),0);
 await closed();
 await health.tap();
 const recovered=await once(find('[data-death-operation=death-20]'),1,1);
 assert.equal(recovered.deathSaves.status,'alive');
 await closed();

 await find('#workspace-wallet').tap();
 await once(find('#inventory-wallet'),0);
 await find('[data-wallet-coin=gp]').tap();
 const amount=find('#wallet-operation-amount');
 await amount.fill('2');
 const received=await once(amount);
 assert.equal(received.gold,before.gold+2);
 await find('[data-wallet-kind=spend]').tap();
 await amount.fill('2');
 const spent=await once(find('#wallet-operation-submit'));
 assert.equal(spent.gold,before.gold);
 assert.deepEqual(spent.coins,received.coins);
 assert.deepEqual(received.coins,before.coins);
 await page.keyboard.press('Escape');
 await closed();
}

async function check(theme,width,height){
 const strip=process.argv.includes('--status-strip');
 const f=createQuickAccessFixture({chargedItem:true,coinWalletWrites:strip});
 const page=await browser.newPage({viewport:{width,height},hasTouch:true});
 page.setDefaultTimeout(5000);
 const frame=()=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
 const ready=async()=>{await page.locator('#sync-status[data-state=ready]').waitFor();await frame();};
 const go=async route=>{
  await page.locator('nav:visible [data-page='+route+']:visible').first().tap();
  await page.locator('body[data-page='+route+']').waitFor();
  await ready();
 };
 const writes=[];
 const isWrite=req=>['POST','PUT','PATCH','DELETE'].includes(req.method());
 page.on('request',req=>{if(isWrite(req))writes.push(req.method()+' '+new URL(req.url()).pathname);});
 const once=async(target,expected=1,hpDelta=0)=>{
  const before=await workspace(),start=writes.length;
  await target.focus();
  const response=expected?page.waitForResponse(r=>isWrite(r.request())):null;
  await page.keyboard.down('Enter');
  try{
   if(response)assert.ok((await response).ok());
   await ready();
   // Repeat only after the pending state clears and focus may have moved.
   for(let i=0;i<3;i++){await page.keyboard.down('Enter');await frame();}
  }finally{await page.keyboard.up('Enter');}
  assert.equal(writes.length-start,expected,JSON.stringify(writes.slice(start)));
  const after=await workspace();
  assert.equal(after.revision,before.revision+expected);
  assert.equal(after.state.hp,before.state.hp+hpDelta);
  return after.state;
 };
 try{
  await new Promise((ok,fail)=>f.server.once('error',fail).listen(4337,'127.0.0.1',ok));
  await page.addInitScript(value=>localStorage.setItem('skaz-theme',value),theme);
  await page.goto(origin+'/#play');await ready();
  assert.equal(await page.locator('body').getAttribute('data-theme'),theme);
  if(strip){
   await checkStrip(page,once);
   console.log(theme,width,height,'health and wallet OK');
   return;
  }
  const preceding=writes.length;
  await checkToggles(page,width>=1180);
  assert.equal(writes.length,preceding,'opening controls must not change the game');
  const missile=page.locator('[data-play-cast$=":magic-missile"]').first();
  const initial=(await workspace()).state.slots;
  const cast=await once(missile);
  assert.deepEqual(cast.slots,{...initial,1:initial[1]-1});
  const tracker=prefix=>page.locator(prefix+' [data-resource="slot1"][data-tracker]');
  const spend=await once(tracker('#quick-resource-list').first());
  assert.equal(spend.slots[1],initial[1]-2);
  await go('spells');
  const restore=await once(tracker('#magic-slot-balances').last());
  assert.equal(restore.slots[1],initial[1]-1);
  await go('play');
  await once(page.locator('[data-play-spend]').first());
  assert.equal(await potion(),1);
  await once(page.locator('[data-play-charges]').first(),0);
  const amount=page.locator('#charges-amount');
  await amount.fill('3');
  await once(amount);
  assert.equal(await page.locator('#dialog[open]').count(),0,'initial charge save reopened a dialog');
  assert.equal((await inventory('wand-of-secrets')).chargeCounts[0],3);
  if(await page.locator('body').getAttribute('data-page')!=='inventory')await go('inventory');
  await once(page.locator('[data-inventory-charges]').first(),0);
  await page.locator('#charges-operation').selectOption('spend');
  await amount.fill('1');
  await once(page.locator('#charges-form button[type=submit]'));
  assert.equal(await page.locator('#dialog[open]').count(),0,'spending a charge reopened a dialog');
  assert.equal((await inventory('wand-of-secrets')).chargeCounts[0],2);
  const remove=page.getByRole('button',{name:/Списать: Зелье лечения/}).first();
  await once(remove,0);
  await once(page.locator('#inventory-remove-quantity'));
  assert.equal(await potion(),0);
  assert.equal(await page.locator('#dialog[open]').count(),0);
  // A large manual pool has a separate "+" button without the long-press tracker.
  const snapshot=await workspace();
  const setup=await fetch(origin+'/api/character-sheet',{
   method:'POST',headers:{'Content-Type':'application/json','X-Skaz-Client':'local-v1',Origin:origin},
   body:JSON.stringify({mutationId:randomUUID(),expectedRevision:snapshot.revision,characterId:snapshot.context.characterId,
    sheet:{ruleset:'5e-2014',ancestry:'',className:'Тестовый волшебник',subclass:'',level:5,
     counters:[{id:'qa-slot-one',name:'Ячейки 1 круга',current:3,max:4},
      {id:'qa-manual-pool',name:'Ручной запас',current:2,max:15}]}})
  });
  assert.equal(setup.status,200);
  await page.reload();await ready();await go('play');
  const current=async id=>(await workspace()).characterSheet.counters.find(c=>c.id===id).current;
  const manual=(id,delta)=>page.locator('button[data-counter-id="'+id+'"][data-counter-delta="'+delta+'"]:visible').first();
  await once(manual('qa-manual-pool',1));
  assert.equal(await current('qa-manual-pool'),3);
  await once(manual('qa-manual-pool',-1));
  assert.equal(await current('qa-manual-pool'),2);
  await once(manual('qa-slot-one',-1));
  assert.equal(await current('qa-slot-one'),2);
  await go('spells');
  await once(manual('qa-slot-one',1));
  assert.equal(await current('qa-slot-one'),3);
  console.log(theme,width,height,'cast, slots, potion, charges and inventory OK');
 }finally{
  await page.close();
  if(f.server.listening)await f.stop();
 }
}

try{
 for(const [w,h] of [[320,568],[820,1180],[1180,820],[1512,982]]){
  for(const theme of ['polar','coal','atlas'])await check(theme,w,h);
 }
}finally{await browser.close();}
