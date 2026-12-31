import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createFieldFixture} from './field-fixture.mjs';
import {createApp} from '../server/app.mjs';

const {chromium}=createRequire(resolve(process.argv[2]))('playwright');
const origin='http://127.0.0.1:4337';
const endpoint=origin+'/api/character-biography';
const large=process.argv.includes('--large-type');

async function check(browser,width,height,theme,reset,overlap){
 const store=createFieldFixture(),server=createApp(store);
 const page=await browser.newPage({viewport:{width,height},hasTouch:true});
 const other=await browser.newPage();
 const errors=[],attempts=[];
 for(const p of [page,other]){
  p.setDefaultTimeout(5000);
  p.on('pageerror',error=>errors.push(error.message));
 }
 try{
  await new Promise((ok,fail)=>server.once('error',fail).listen(4337,'127.0.0.1',ok));
  await page.addInitScript(t=>localStorage.setItem('skaz-theme',t),theme);
  await page.goto(origin+'/#hero');
  const edit=page.locator('#sheet-edit'),save=page.locator('#sheet-save');
  const number=page.locator('#hero-number-initiative'),armor=page.locator('#hero-number-armorClass');
  const speed=page.locator('#hero-number-speed'),goals=page.locator('#hero-bio-input-goals');
  const revision=store.read().revision;
  await edit.tap();
  const original=await goals.inputValue();
  const localGoal=reset?original:'Вернуться в гавань';
  const remoteGoal=reset?'Обойти рифы':original;
  const localNumber=reset?await number.inputValue():'-2';
  const nextArmor=await armor.inputValue()==='17'?'18':'17';
  const nextSpeed=await speed.inputValue()==='35'?'40':'35';
  let receipt;
  await page.route(endpoint,async route=>{
   attempts.push(route.request().postData());
   if(attempts.length>1)return route.continue();
   receipt=(await route.fetch()).status();
   await route.abort('failed');
  });
  await number.fill('14');
  await goals.fill('Зажечь маяк');
  await save.tap();
  await page.locator('#sync-status[data-status=pending]').waitFor();
  assert.equal(receipt,200);
  await goals.fill(localGoal);
  await number.fill(localNumber);
  await armor.fill(nextArmor);

  // The other profile sees the committed version before the first receives its receipt.
  await other.goto(origin+'/#hero');
  await other.locator('#sheet-edit').click();
  await other.locator('#hero-bio-input-goals').fill(remoteGoal);
  await other.locator('#hero-number-speed').fill(nextSpeed);
  if(overlap)await other.locator('#hero-number-initiative').fill('9');
  await other.locator('#sheet-save').click();
  await other.locator('#sheet-edit').waitFor();
  await page.locator('#session-menu-trigger').tap();
  await page.locator('#sync-retry').tap();
  await page.locator('#sync-status[data-status=ready]').waitFor();
  await page.keyboard.press('Escape');
  assert.deepEqual(attempts,[attempts[0],attempts[0]]);
  assert.equal(store.read().revision,revision+2);

  await save.tap();
  await page.locator('#hero-compare-goals').waitFor();
  assert.equal(await page.locator('#toast.show').filter({hasText:'Нет связи'}).count(),0);
  assert.equal(await goals.inputValue(),localGoal);
  if(overlap){
   await page.locator('#hero-replace-goals').tap();
   await page.locator('#hero-bio-overwrite-goals').tap();
  }else await page.locator('#hero-bio-keep-goals').tap();
  await save.tap();
  const dialog=page.locator('#dialog');
  const accept=page.locator('#sheet-refresh-stats');
  await accept.waitFor();
  const list=await dialog.locator('ul').innerText();
  assert.match(list,/Скорость/);
  assert.equal(list.includes('Инициатива'),overlap);
  if(overlap)assert.ok(list.includes('у тебя '+localNumber));
  await page.locator('#sheet-keep-draft').tap();
  await dialog.waitFor({state:'hidden'});
  assert.equal(await number.inputValue(),localNumber);
  await save.tap();
  await accept.tap();
  const checkDraft=async()=>{
   assert.equal(await goals.inputValue(),overlap?localGoal:remoteGoal);
   assert.equal(await number.inputValue(),overlap?'9':localNumber);
   assert.equal(await speed.inputValue(),nextSpeed);
   assert.equal(await armor.inputValue(),nextArmor);
  };
  await checkDraft();
  assert.equal(attempts.length,2);
  assert.equal(store.read().revision,revision+2);
  await save.tap();
  await edit.waitFor();
  await page.reload();
  await edit.tap();
  await checkDraft();
  assert.equal(attempts.length,3);
  assert.equal(store.read().revision,revision+3);
  assert.deepEqual(errors,[]);
  console.log(width,height,theme,{reset,overlap},'comparison, return, accept and reload OK');
 }finally{
  await page.close();
  await other.close();
  if(server.listening){server.closeAllConnections();await new Promise(ok=>server.close(ok))}
  store.close();
 }
}

const browser=await chromium.launch({
 ...(process.env.SKAZ_QA_ENGINE?{executablePath:process.env.SKAZ_QA_ENGINE}:{channel:'msedge'}),
 args:large?['--blink-settings=minimumFontSize=24']:[]
});
try{
 await check(browser,320,568,'polar',false,false);
 await check(browser,820,1180,'coal',true,false);
 await check(browser,1180,820,'atlas',false,true);
 await check(browser,1512,982,'polar',true,true);
}finally{await browser.close()}
