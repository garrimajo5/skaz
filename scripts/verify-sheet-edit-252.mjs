import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createFieldFixture} from './field-fixture.mjs';
import {createApp} from '../server/app.mjs';

const {chromium}=createRequire(resolve(process.argv[2]))('playwright');
const store=createFieldFixture();
const server=createApp(store);
const browser=await chromium.launch({...(process.env.SKAZ_QA_ENGINE?{executablePath:process.env.SKAZ_QA_ENGINE}:{channel:'msedge'}),ignoreDefaultArgs:['--hide-scrollbars']});
try{
 await new Promise((ok,fail)=>server.once('error',fail).listen(4337,'127.0.0.1',ok));
 for(const [width,height,theme] of [[320,568,'polar'],[820,1180,'coal'],[1180,820,'atlas'],[1512,982,'polar']]){
  const page=await browser.newPage({viewport:{width,height},hasTouch:true});
  page.setDefaultTimeout(5000);
  const errors=[],writes=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('request',req=>{if(req.method()==='POST')writes.push(req.url())});
  await page.addInitScript(theme=>localStorage.setItem('skaz-theme',theme),theme);
  await page.goto('http://127.0.0.1:4337/#hero');
  const edit=page.locator('#sheet-edit'),save=page.locator('#sheet-save');
  const field=id=>page.locator('#hero-bio-input-'+id);
  await edit.waitFor();
  await page.evaluate(()=>document.fonts.ready);
  const start=store.read();
  await edit.tap();
  assert.equal(await page.locator('.hero-biography textarea').count(),8);
  assert.equal(await page.locator('[data-sheet-number]').count(),9);
  await field('alignment').fill('Нейтральное');
  await field('goals').fill('Мост '+width);
  await field('backstory').fill('Север\nГавань');
  const str=page.locator('[data-sheet-number=str]');
  const next=Number(await str.inputValue())===15?16:15;
  await str.fill('');
  await page.locator('#hero-jump-backstory').press('Enter');
  await save.tap();
  await page.locator('#toast').filter({hasText:'Сила'}).waitFor();
  assert.doesNotMatch(await page.locator('#toast').innerText(),/9007199254740991/);
  assert.equal(writes.length,0);
  assert.equal(store.read().revision,start.revision);
  assert.equal(await field('goals').inputValue(),'Мост '+width);
  assert.ok(await str.evaluate(el=>el===document.activeElement),'Type the correction without refocusing');
  await page.keyboard.type(String(next));
  await save.tap();
  await edit.waitFor();
  assert.equal(store.read().revision,start.revision+1);
  assert.equal(store.read().characterStats.abilities.str,next);
  assert.equal(store.read().characterBiography.goals,'Мост '+width);
  assert.equal(store.read().characterBiography.backstory,'Север\nГавань');
  await page.reload();
  await edit.press('Enter');
  assert.equal(await field('goals').inputValue(),'Мост '+width);
  await field('goals').fill('Сбросить');
  await str.fill('1');
  await page.locator('#sheet-cancel').press('Enter');
  await edit.waitFor();
  assert.equal(writes.length,1);
  assert.equal(store.read().revision,start.revision+1);
  assert.equal(await page.locator('#hero-block-goals p').innerText(),'Мост '+width);
  assert.deepEqual(errors,[]);
  await page.close();
  console.log(width,height,theme,'one save, reload, cancel OK');
 }
}finally{
 await browser.close();server.closeAllConnections();server.close();store.close();
}
