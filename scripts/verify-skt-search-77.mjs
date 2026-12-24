import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { createQuickAccessFixture } from './quick-access-fixture.mjs';

if (!process.argv[2]) throw Error('Usage: node scripts/verify-skt-search-77.mjs PLAYWRIGHT_PACKAGE_JSON');
const { chromium } = createRequire(resolve(process.argv[2]))('playwright');
const origin = 'http://127.0.0.1:4337';
const spells = [
  ['Mordenkainen’s sword', 'Arcane Sword', 'srd51:2014:spell:arcane-sword'],
  ['Otiluke’s resilient sphere', 'Resilient Sphere', 'srd51:2014:spell:resilient-sphere'],
];
const frame = page => page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));

async function openAndReturn(page, title, id, activate, rotate) {
  await activate();
  const dialog = page.locator('dialog[open]');
  await dialog.getByText(title, { exact: true }).first().waitFor();
  // Reopening a cached card need not produce another HTTP request.
  assert.equal(await dialog.locator('[data-art-role="card"]').first().getAttribute('data-skaz-art'), id);
  if (rotate) {
    await page.setViewportSize(rotate);
    await frame(page);
  }
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden' });
  await frame(page);
}

async function verify(page, viewport, layout, rotate, straight) {
  const field = page.locator('#catalog-search input[name=q]');
  await page.setViewportSize(viewport);
  await page.locator('[data-catalog-layout=' + layout + ']').press('Enter');
  for (const [alias, title, id] of spells) {
    const query = straight ? alias.replace('’', "'") : alias;
    await field.fill(query);
    await field.press('Enter');
    const results = page.locator('#catalog-results');
    await results.getByText(title, { exact: true }).first().waitFor();
    const row = results.locator('[data-catalog-entry]');
    assert.equal(await row.count(), 1);
    assert.equal(await row.evaluate(el => Boolean(el.closest('.catalog-row'))), layout === 'list');
    await openAndReturn(page, title, id, () => row.press('Enter'), rotate);
    assert.equal(await field.inputValue(), query);
    // A tall card's geometric center can be under the dock. Tap the visible title
    // directly so Playwright cannot scroll a hidden target into view for us.
    const point = await row.evaluate(el => {
      const title = el.querySelector('strong');
      if (!title || document.activeElement !== el) return null;
      const rect = title.getBoundingClientRect();
      const x = rect.x + rect.width / 2, y = rect.y + rect.height / 2;
      if (!el.contains(document.elementFromPoint(x, y))) return null;
      return { x, y };
    });
    assert.ok(point, JSON.stringify({ viewport, layout, query, rotate }));
    await openAndReturn(page, title, id, () => page.touchscreen.tap(point.x, point.y));
    assert.equal(await field.inputValue(), query);
    if (rotate) await page.setViewportSize(viewport);
  }
}

const fixture = createQuickAccessFixture({ campaignPeople: true });
try {
  await new Promise((ok, fail) => fixture.server.once('error', fail).listen(4337, '127.0.0.1', ok));
  const revision = async () => {
    const response = await fetch(origin + '/api/workspace');
    assert.equal(response.status, 200);
    const { revision } = await response.json();
    assert.ok(Number.isInteger(revision));
    return revision;
  };
  const initial = await revision();
  for (const large of [false, true]) {
    const engine = process.env.SKAZ_QA_ENGINE ? { executablePath: process.env.SKAZ_QA_ENGINE } : { channel: 'msedge' };
    const browser = await chromium.launch({
      ...engine, ignoreDefaultArgs: ['--hide-scrollbars'], args: large ? ['--blink-settings=minimumFontSize=24'] : [],
    });
    try {
      for (const theme of ['polar', 'coal', 'atlas']) {
        const page = await browser.newPage({ hasTouch: true });
        page.setDefaultTimeout(7500);
        try {
          await page.addInitScript(value => localStorage.setItem('skaz-theme', value), theme);
          await page.goto(origin + '/#library');
          await page.locator('[data-catalog-kind=spell]').press('Enter');
          assert.equal(await page.locator('body').getAttribute('data-theme'), theme);
          for (const [width, height] of [[390,844], [820,1180], [1180,820], [320,568]]) {
            for (const layout of ['cards', 'list']) {
              const rotate = large ? { width: height, height: width } : null;
              await verify(page, { width, height }, layout, rotate, (layout === 'list') !== large);
            }
          }
          assert.equal(await page.locator('body').getAttribute('data-theme'), theme);
          assert.equal(await revision(), initial);
          console.log(theme, large ? '24px + rotation' : 'default', '16 queries OK');
        } finally { await page.close(); }
      }
    } finally { await browser.close(); }
  }
} finally { await fixture.stop(); }

