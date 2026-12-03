import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {dirname,join,resolve} from 'node:path';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';

const [playwrightPackage,screenshot] = process.argv.slice(2);
if (!playwrightPackage) throw new Error('Usage: node scripts/wallet-denominations-qa.mjs PLAYWRIGHT_PACKAGE [SCREENSHOT]');
const {chromium} = createRequire(resolve(playwrightPackage))('playwright');
const address='http://127.0.0.1:4337';
const coins={cp:3,sp:4,ep:1,pp:2};
const initialProfiles=[
  {width:1512,height:982,theme:'polar',route:'play',touch:false},
  {width:390,height:844,theme:'coal',route:'map',touch:true},
  {width:700,height:280,theme:'atlas',route:'inventory',touch:true},
  {width:320,height:630,theme:'atlas',route:'hero',touch:true},
];

async function check(browser,profile) {
  const {width,height,theme,route,touch}=profile;
  const fixture=createQuickAccessFixture({coinWalletWrites:true});
  const page=await browser.newPage({viewport:{width,height},hasTouch:touch});
  page.setDefaultTimeout(7500);
  try {
    await new Promise((resolve,reject)=>{
      fixture.server.once('error',reject);
      fixture.server.listen(4337,'127.0.0.1',resolve);
    });
    const workspace=async()=>await (await fetch(address+'/api/workspace')).json();
    const before=await workspace();
    await page.addInitScript(theme=>localStorage.setItem('skaz-theme',theme),theme);
    await page.goto(address+'/?qa=coin-denominations-252#'+route);
    await page.locator('#sync-status[data-state=ready]').waitFor();
    const wallet=page.locator('#workspace-wallet');
    const open=()=>touch?wallet.tap():wallet.press('Enter');
    if(width===1512){
      await page.evaluate(()=>delete document.body.dataset.coinWallet);
      await open();
      await page.locator('#resource-gold').fill('9');
      await page.locator('#resource-reason').fill('До обновления');
      await page.keyboard.press('Escape');
      await page.reload();
      await page.locator('#sync-status[data-state=ready]').waitFor();
    }
    await open();
    const scope=page.locator('#resource-form');
    await scope.waitFor();
    assert.equal(await scope.locator('input[type=number]:visible').count(),4);
    assert.equal(await page.locator('#resource-gold').inputValue(),width===1512?'9':String(before.state.gold));
    if(width===1512)assert.equal(await page.locator('#resource-reason').inputValue(),'До обновления');
    await page.locator('#resource-gold').fill('7');
    await page.locator('#resource-cp').fill(String(coins.cp));
    await page.locator('#resource-sp').fill(String(coins.sp));
    await page.locator('#resource-pp').fill(String(coins.pp));
    const ep=page.locator('#resource-ep');
    await page.getByText('Электрум',{exact:true}).click();
    await ep.fill(String(coins.ep));
    await page.locator('#wallet-total').getByText('27,93 зм',{exact:true}).waitFor();
    await page.keyboard.press('Escape');
    await page.locator('#dialog').waitFor({state:'hidden'});
    assert.equal(await wallet.evaluate(node=>node===document.activeElement),true);
    assert.equal((await workspace()).revision,before.revision);

    await open();
    assert.equal(await ep.isVisible(),true);
    assert.equal(await ep.inputValue(),'1');
    assert.equal(await page.locator('#resource-sp').inputValue(),'4');
    await ep.fill('');
    await page.getByText('Электрум',{exact:true}).click();
    await scope.getByRole('button',{name:'Проверить изменения'}).click();
    assert.equal(await ep.isVisible(),true);
    assert.equal(await ep.evaluate(input=>input.validity.valid),false);
    await ep.fill('1e2');
    assert.equal(await ep.evaluate(input=>input.validity.valid),true);
    assert.equal(await page.locator('#wallet-total').textContent(),'—');
    await page.getByText('Электрум',{exact:true}).click();
    await scope.getByRole('button',{name:'Проверить изменения'}).click();
    assert.equal(await ep.isVisible(),true);
    assert.equal(await ep.evaluate(node=>node===document.activeElement),true);
    await ep.fill('1');
    if(width===1512&&screenshot) await page.screenshot({path:screenshot});
    await scope.getByRole('button',{name:'Проверить изменения'}).click();
    const table=page.getByRole('region',{name:'Сравнение ресурсов'});
    await table.waitFor();
    assert.equal(await table.locator('tbody tr').count(),5);
    await page.getByText('В пересчёте на золото 27,93 зм',{exact:true}).waitFor();
    assert.equal((await workspace()).revision,before.revision);
    const [response]=await Promise.all([
      page.waitForResponse(response=>new URL(response.url()).pathname==='/api/workspace'&&response.request().method()==='PUT'),
      page.locator('#resource-confirm').click(),
    ]);
    assert.equal(response.status(),200);
    await page.locator('#sync-status[data-state=ready]').waitFor();
    await page.getByRole('button',{name:'Кошелёк: 27,93 зм в пересчёте, 5 видов монет. Изменить остатки',exact:true}).waitFor();
    assert.equal(await wallet.evaluate(node=>node===document.activeElement),true);
    const after=await workspace();
    assert.equal(after.revision,before.revision+1);
    assert.deepEqual(after.state,{...before.state,gold:7,coins});
    await page.reload();
    await page.getByText('5 видов монет',{exact:true}).waitFor();
    if(width===1512&&screenshot)await page.screenshot({path:join(dirname(resolve(screenshot)),'wallet-balance-252.png')});
    if(width===320){
      await open();
      for(const field of ['gold','cp','sp','ep','pp'])await page.locator('#resource-'+field).fill('1000000000');
      await page.locator('#resource-form').getByRole('button',{name:'Проверить изменения'}).click();
      await page.locator('#resource-confirm').click();
      await page.getByRole('button',{name:/11\s610\s000\s000 зм в пересчёте/}).waitFor();
      assert.deepEqual((await workspace()).state.coins,{cp:1e9,sp:1e9,ep:1e9,pp:1e9});
    }
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    console.log(`${width}×${height} ${theme} #${route}: five coins, exact total, draft, one revision and focus`);
  } finally {
    await page.close();
    if(fixture.server.listening)await fixture.stop();
  }
}

const browser=await chromium.launch({channel:'msedge'});
try {for(const profile of initialProfiles) await check(browser,profile);}
finally {await browser.close();}
