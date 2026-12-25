import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';

const [pkg]=process.argv.slice(2);
if(!pkg)throw Error('Usage: node scripts/verify-resource-enter-252.mjs PLAYWRIGHT_PACKAGE_JSON [--large-type]');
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

async function check(theme,width,height){
 const f=createQuickAccessFixture({chargedItem:true});
 const page=await browser.newPage({viewport:{width,height},hasTouch:true});
 page.setDefaultTimeout(5000);
 const frame=()=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
 const ready=async()=>{await page.locator('#sync-status[data-state=ready]').waitFor();await frame();};
 const go=async route=>{
  await page.locator('nav:visible [data-page='+route+']:visible').first().tap();
  await page.locator('body[data-page='+route+']').waitFor();
  await ready();
 };
 const posts=[];
 page.on('request',req=>{if(req.method()==='POST')posts.push(new URL(req.url()).pathname);});
 const once=async(target,expected=1)=>{
  const before=await workspace(),start=posts.length;
  await target.focus();
  const response=expected?page.waitForResponse(r=>r.request().method()==='POST'):null;
  await page.keyboard.down('Enter');
  try{
   if(response)assert.ok((await response).ok());
   await ready();
   // Repeat only after the pending state clears and focus may have moved.
   for(let i=0;i<3;i++){await page.keyboard.down('Enter');await frame();}
  }finally{await page.keyboard.up('Enter');}
  assert.equal(posts.length-start,expected,JSON.stringify(posts.slice(start)));
  const after=await workspace();
  assert.equal(after.revision,before.revision+expected);
  assert.equal(after.state.hp,before.state.hp);
  return after.state;
 };
 try{
  await new Promise((ok,fail)=>f.server.once('error',fail).listen(4337,'127.0.0.1',ok));
  await page.addInitScript(value=>localStorage.setItem('skaz-theme',value),theme);
  await page.goto(origin+'/#play');await ready();
  assert.equal(await page.locator('body').getAttribute('data-theme'),theme);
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
