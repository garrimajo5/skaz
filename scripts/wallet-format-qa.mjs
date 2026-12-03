import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createApp} from '../server/app.mjs';
import {openStore} from '../server/store.mjs';

const [playwrightPackage] = process.argv.slice(2);
if (!playwrightPackage) throw new Error('Usage: node scripts/wallet-format-qa.mjs PLAYWRIGHT_PACKAGE');
const {chromium} = createRequire(resolve(playwrightPackage))('playwright');
const origin = 'http://127.0.0.1:4337';
const coins = {cp:3,sp:4,ep:1,pp:2};
const store = openStore(':memory:', {coinWalletWrites:true});
const initial = store.read();
const app = createApp(store);
let browser;

async function openSettings(page) {
  await page.locator('#session-menu-trigger').click();
  await page.locator('#data-settings').click();
  await page.getByText('Данные приключения', {exact:true}).waitFor();
}

async function downloadGame(page, version) {
  await openSettings(page);
  const button = page.locator('#export-active');
  assert.match(await button.textContent(), new RegExp('v'+version+'\\b'));
  const [download] = await Promise.all([page.waitForEvent('download'),button.click()]);
  assert.equal(download.suggestedFilename(), `skaz-active-v${version}.json`);
  const file = JSON.parse(await readFile(await download.path(), 'utf8'));
  assert.equal(file.schemaVersion, version);
  return file;
}

async function checkDisabledImport(file) {
  const recovery=openStore(':memory:');
  const fallback=createApp(recovery);
  const page=await browser.newPage({viewport:{width:1180,height:820}});
  page.setDefaultTimeout(7500);
  let imports=0;
  fallback.on('request',request=>{
    if(request.url==='/api/import/active'&&request.method==='POST')imports++;
  });
  try {
    await new Promise((resolve,reject)=>{
      fallback.once('error',reject);
      fallback.listen(4337,'127.0.0.1',resolve);
    });
    const before=recovery.read();
    await page.goto(origin+'/?qa=coin-wallet-compatibility#play');
    await page.locator('#sync-status[data-state=ready]').waitFor();
    await openSettings(page);
    await page.locator('#import-state').setInputFiles({name:'skaz-wallet-qa.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(file))});
    await page.getByText('Импорт остатков по номиналам будет доступен после включения редактора кошелька',{exact:true}).waitFor();
    assert.equal(await page.locator('#confirm-active-import').count(),0);
    assert.equal(await page.locator('#sync-status').getAttribute('data-state'),'ready');
    assert.equal(imports,0);
    assert.deepEqual(recovery.read(),before);
    console.log('Edge: compatible runtime refuses a new wallet import without queuing a write');
  } finally {
    await page.close();
    if(fallback.listening)await new Promise(resolve=>{fallback.close(resolve);fallback.closeAllConnections();});
    recovery.close();
  }
}

try {
  await new Promise((resolve,reject) => {
    app.once('error',reject);
    app.listen(4337,'127.0.0.1',resolve);
  });
  browser = await chromium.launch({channel:'msedge'});
  const page = await browser.newPage({viewport:{width:1512,height:982}});
  page.setDefaultTimeout(7500);
  await page.goto(origin+'/?qa=coin-wallet-transfer#play');
  await page.locator('#sync-status[data-state=ready]').waitFor();
  const legacy = await downloadGame(page,12);
  assert.equal(legacy.state.gold, initial.state.gold);
  assert.ok(!Object.hasOwn(legacy.state,'coins'));

  const seeded = store.update({mutationId:randomUUID(),expectedRevision:store.read().revision,label:'Кошелёк QA',
    state:{...initial.state,gold:7,coins,profile:{name:'Клён QA',tagline:'',campaign:'Переправа QA'}}});
  await page.reload();
  await page.getByRole('button',{name:'Кошелёк: 27,93 зм в пересчёте, 5 видов монет. Изменить остатки',exact:true}).waitFor();
  assert.equal(await page.locator('.play-wallet-types').textContent(),'5 видов монет');
  const exported = await downloadGame(page,16);
  assert.deepEqual(exported.state.coins, coins);
  assert.equal(exported.state.gold, 7);
  await page.setViewportSize({width:390,height:844});
  await page.locator('#import-state').setInputFiles({name:'skaz-wallet-qa.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(exported))});
  await page.getByText(/Электрумовые монеты 1/).waitFor();
  const [response] = await Promise.all([
    page.waitForResponse(response => new URL(response.url()).pathname==='/api/import/active'&&response.request().method()==='POST'),
    page.locator('#confirm-active-import').click(),
  ]);
  assert.equal(response.status(),200);
  await page.locator('#sync-status[data-state=ready]').waitFor();
  const current = await response.json();
  assert.notEqual(current.context.characterId,seeded.context.characterId);
  assert.deepEqual(current.state.coins,coins);
  assert.equal(current.state.gold,7);
  await page.reload();
  await page.getByText('5 видов монет',{exact:true}).waitFor();
  assert.equal(store.campaigns().some(campaign=>campaign.id===current.context.campaignId),true);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  console.log(`Edge ${browser.version()}: v12 for old games, visible v16 export and v16 import into a new character, desktop and narrow phone`);
  await page.close();
  await new Promise(resolve => {app.close(resolve);app.closeAllConnections();});
  await checkDisabledImport(exported);
} finally {
  if (browser) await browser.close();
  if (app.listening) await new Promise(resolve => {app.close(resolve);app.closeAllConnections();});
  store.close();
}
