import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';

const [playwrightPackage, screenshot] = process.argv.slice(2);
if (!playwrightPackage) throw new Error('Usage: node scripts/workspace-wallet-qa.mjs PLAYWRIGHT_PACKAGE [SCREENSHOT]');
const {chromium} = createRequire(resolve(playwrightPackage))('playwright');
const fixture = createQuickAccessFixture();
const origin = 'http://127.0.0.1:4337';
const workspace = async () => (await fetch(origin + '/api/workspace')).json();
const isSave = value => new URL(value.url()).pathname === '/api/workspace' &&
  (typeof value.method === 'function' ? value.method() : value.request().method()) === 'PUT';

async function checkWallet(page, startRoute, amount, {touch = false, capture} = {}) {
  const before = await workspace();
  const wallet = page.locator('#workspace-wallet');
  await page.goto(origin + '/?qa=figma-288-wallet-252#' + startRoute);
  await page.locator('#sync-status[data-state=ready]').waitFor();
  await wallet.waitFor();
  const bounds = await wallet.boundingBox();
  assert.ok(bounds.width >= 44 && bounds.height >= 44);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);

  const open = () => touch ? wallet.tap() : wallet.press('Enter');
  await open();
  const gold = page.locator('#resource-gold');
  await gold.waitFor();
  assert.equal(await gold.inputValue(), String(before.state.gold));
  assert.equal(await page.locator('#resource-hp').count(), 0);
  await gold.fill(String(amount));
  await page.keyboard.press('Escape');
  await page.locator('#dialog').waitFor({state: 'hidden'});
  assert.equal(await wallet.evaluate(node => node === document.activeElement), true);
  assert.equal((await workspace()).revision, before.revision);

  await open();
  assert.equal(await gold.inputValue(), String(amount));
  await gold.fill('-1');
  await gold.press('Enter');
  assert.equal(await gold.evaluate(input => input.validity.valid), false);
  await gold.fill(String(amount));
  await gold.press('Enter');
  const review = page.getByRole('region', {name: 'Сравнение ресурсов'});
  await review.waitFor();
  assert.deepEqual(await review.locator('td').allTextContents(), [String(before.state.gold), String(amount)]);
  await page.locator('#resource-back').press('Enter');
  assert.equal(await gold.inputValue(), String(amount));
  await gold.press('Enter');
  assert.equal((await workspace()).revision, before.revision);
  if (capture) await page.screenshot({path: capture});

  const [response] = await Promise.all([
    page.waitForResponse(isSave), page.locator('#resource-confirm').press('Enter'),
  ]);
  assert.equal(response.status(), 200);
  assert.equal(Object.hasOwn(response.request().postDataJSON(), 'walletOnly'), false);
  await page.locator('#sync-status[data-state=ready]').waitFor();
  await page.getByRole('button', {name: `Кошелёк: ${amount} зм. Изменить`, exact: true}).waitFor();
  assert.equal(await wallet.evaluate(node => node === document.activeElement), true);
  const after = await workspace();
  assert.equal(after.revision, before.revision + 1);
  assert.deepEqual(after.state, {...before.state,gold:amount});

  await page.goto(origin + '/?qa=figma-288-wallet-252#' + (startRoute === 'play' ? 'map' : 'hero'));
  await page.getByRole('button', {name: `Кошелёк: ${amount} зм. Изменить`, exact: true}).waitFor();
  assert.equal(await wallet.count(), 1);
}

async function keepCatalogWhileRetrying(page) {
  await page.goto(origin + '/?qa=figma-288-wallet-252#library');
  await page.locator('#sync-status[data-state=ready]').waitFor();
  const search = page.locator('#catalog-search');
  await search.locator('[name=q]').fill('Огненный шар');
  await search.getByRole('button', {name:'Найти',exact:true}).click();
  await page.getByText('Огненный шар', {exact:true}).first().waitFor();
  await search.evaluate(form => form.dataset.qaRetainedSearch = 'true');
  const before = await workspace();
  await page.locator('#workspace-wallet').press('Enter');
  const gold = page.locator('#resource-gold');
  const amount = before.state.gold ? before.state.gold - 1 : 100;
  await gold.fill(String(amount));
  await gold.press('Enter');
  let firstSave;
  await page.route('**/api/workspace', async route => {
    if (!isSave(route.request())) return route.fallback();
    firstSave = route.request().postDataJSON();
    assert.equal((await route.fetch()).status(), 200);
    await route.abort('failed');
  });
  await page.locator('#resource-confirm').press('Enter');
  await page.locator('#sync-status[data-status=pending]').waitFor();
  await page.unroute('**/api/workspace');
  assert.equal((await workspace()).revision, before.revision + 1);
  assert.equal(await search.getAttribute('data-qa-retained-search'), 'true');
  await page.locator('#session-menu-trigger').press('Enter');
  const [response] = await Promise.all([
    page.waitForResponse(isSave), page.locator('#sync-retry').press('Enter'),
  ]);
  assert.equal(response.status(), 200);
  assert.equal(response.request().postDataJSON().mutationId, firstSave.mutationId);
  await page.getByRole('button', {name:`Кошелёк: ${amount} зм. Изменить`,exact:true}).waitFor();
  assert.equal(await search.getAttribute('data-qa-retained-search'), 'true');
  assert.equal(await search.locator('[name=q]').inputValue(), 'Огненный шар');
  assert.equal((await workspace()).revision, before.revision + 1);
  console.log('Catalog lookup and wallet retry retained search and one revision');
}

await new Promise((resolve, reject) => {
  fixture.server.once('error', reject);
  fixture.server.listen(4337, '127.0.0.1', resolve);
});
let browser;
try {
  browser = await chromium.launch({channel: 'msedge'});
  const profiles = [
    {width:1512, height:982, theme:'polar', route:'play', amount:0},
    {width:820, height:1180, theme:'atlas', route:'map', amount:7},
    {width:390, height:844, theme:'coal', route:'inventory', amount:15},
    {width:700, height:280, theme:'polar', route:'hero', amount:125},
    {width:320, height:630, theme:'atlas', route:'map', amount:1000000000},
  ];
  for (const {width,height,theme,route,amount} of profiles) {
    const touch = width < 1000;
    const page = await browser.newPage({viewport:{width,height}, hasTouch:touch});
    try {
      page.setDefaultTimeout(7500);
      await page.addInitScript(theme => localStorage.setItem('skaz-theme', theme), theme);
      await checkWallet(page, route, amount, {touch, capture:width===1512?screenshot:undefined});
      console.log(`${width}×${height} ${theme} #${route} validated against Edge ${browser.version()}`);
    } finally {
      await page.close();
    }
  }
  const catalogPage = await browser.newPage({viewport:{width:1180,height:820}});
  try {
    catalogPage.setDefaultTimeout(7500);
    await keepCatalogWhileRetrying(catalogPage);
  } finally {
    await catalogPage.close();
  }
} finally {
  if (browser) await browser.close();
  await fixture.stop();
}
