import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile, writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {bundledCatalog} from '../server/bundled-catalog.mjs';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';

const [playwrightPackage, reportPath] = process.argv.slice(2);
if (!playwrightPackage || !reportPath) {
  throw new Error('Usage: node scripts/pilot-art-matrix.mjs PLAYWRIGHT_PACKAGE_JSON REPORT_JSON');
}

const pilot = JSON.parse(await readFile(new URL('../docs/design/pilot-v1/candidates.json', import.meta.url), 'utf8'));
const ids = pilot.entries.map(entry => entry.id);
assert.equal(ids.length, 24);
assert.equal(new Set(ids).size, ids.length);
assert.ok(pilot.entries.every(entry => entry.visualApproval?.by === 'User'));
const catalog = new Map(bundledCatalog().bundle.entries.map(entry => [entry.id, entry]));
const entries = ids.map(id => {
  const entry = catalog.get(id);
  assert.ok(entry, id);
  return entry;
});
const kinds = Object.fromEntries(['spell', 'item', 'artifact', 'monster'].map(kind => [
  kind, entries.filter(entry => entry.kind === kind).length
]));
assert.deepEqual(kinds, {spell: 12, item: 5, artifact: 1, monster: 6});

const {chromium} = createRequire(resolve(playwrightPackage))('playwright');
const origin = 'http://127.0.0.1:4337';
const profiles = [
  {width: 390, height: 844, input: 'touch'},
  {width: 820, height: 1180, input: 'touch'},
  {width: 1180, height: 820, input: 'keyboard'},
];
const themes = ['polar', 'coal', 'atlas'];
const fixture = createQuickAccessFixture();
let browser;

async function decode(slot, expected) {
  await slot.scrollIntoViewIfNeeded();
  const image = slot.locator('img');
  await image.waitFor();
  const size = await image.evaluate(async element => {
    await element.decode();
    return [element.naturalWidth, element.naturalHeight];
  });
  assert.deepEqual(size, [expected.width, expected.height]);
}

function artSlot(parent, role, id) {
  return parent.locator('[data-art-role="' + role + '"][data-skaz-art="' + id + '"]');
}

function dimensions(box) {
  assert.ok(box);
  return [box.width, box.height];
}

async function measure(page, profile, theme, index) {
  await page.addInitScript(value => localStorage.setItem('skaz-theme', value), theme);
  await page.goto(origin + '/?qa=pilot-art-matrix-33#library');
  await page.locator('body[data-theme="' + theme + '"]').waitFor();
  const search = page.locator('#catalog-search');
  const result = {...profile, theme, checked: [], focusReturns: 0, stableBeforeDecode: 0};
  let activeKind;
  for (const [position, entry] of entries.entries()) {
    const expected = index.get(entry.id);
    assert.ok(expected, entry.id);
    const title = entry.name.ru;
    const card = page.getByRole('button', {name: 'Открыть: ' + title, exact: true});
    const thumb = artSlot(card, 'thumbnail', entry.id);
    // Pause the first PNG in every fresh profile to compare the fallback and decoded geometry.
    let release;
    let intercepted;
    if (position === 0) {
      const gate = new Promise(resolve => { release = resolve; });
      let markIntercepted;
      intercepted = new Promise(resolve => { markIntercepted = resolve; });
      await page.route(origin + expected.files.thumbnail.url, async route => {
        markIntercepted(true);
        await gate;
        await route.continue();
      }, {times: 1});
    }
    await search.locator('input[name=q]').fill(title);
    if (activeKind !== entry.kind) {
      await page.locator('[data-catalog-kind="' + entry.kind + '"]').click();
      activeKind = entry.kind;
    } else {
      await search.locator('button[type=submit]').click();
    }
    await card.waitFor();
    await thumb.scrollIntoViewIfNeeded();
    const before = dimensions(await thumb.boundingBox());
    const beforeCard = dimensions(await card.boundingBox());
    if (release) {
      try {
        assert.equal(await Promise.race([intercepted, delay(7500, false, {ref: false})]), true, entry.id);
        assert.equal(await thumb.locator('.skaz-art-fallback').isVisible(), true);
      } finally {
        release();
      }
    }
    await decode(thumb, expected.files.thumbnail);
    assert.deepEqual(dimensions(await thumb.boundingBox()), before, entry.id);
    assert.deepEqual(dimensions(await card.boundingBox()), beforeCard, entry.id);
    if (release) result.stableBeforeDecode++;
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, entry.id);

    if (profile.input === 'touch') await card.tap();
    else await card.press('Enter');
    const dialog = page.locator('dialog[open]').filter({has: page.getByRole('heading', {name: title, exact: true})});
    await dialog.waitFor();
    await decode(artSlot(dialog, 'card', entry.id), expected.files.card);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, entry.id);
    await page.keyboard.press('Escape');
    await dialog.waitFor({state: 'hidden'});
    assert.equal(await card.evaluate(element => document.activeElement === element), true, entry.id);
    result.focusReturns++;
    result.checked.push(entry.id);
  }
  return result;
}

try {
  await new Promise((resolve, reject) => {
    fixture.server.once('error', reject);
    fixture.server.listen(4337, '127.0.0.1', resolve);
  });
  const response = await fetch(origin + '/api/art');
  assert.equal(response.status, 200);
  const index = new Map((await response.json()).entries.map(entry => [entry.id, entry]));
  browser = await chromium.launch({channel: 'msedge'});
  const results = [];
  for (const profile of profiles) {
    for (const theme of themes) {
      const context = await browser.newContext({
        viewport: {width: profile.width, height: profile.height},
        hasTouch: profile.input === 'touch',
      });
      try {
        const page = await context.newPage();
        page.setDefaultTimeout(7500);
        const result = await measure(page, profile, theme, index);
        results.push(result);
        console.log(profile.width + '×' + profile.height + ' ' + theme + ' · ' + result.checked.length);
      } finally {
        await context.close();
      }
    }
  }
  await writeFile(reportPath, JSON.stringify({
    browser: 'Edge ' + browser.version(), kinds, artIndex: index.size, profiles: results,
  }, null, 2) + '\n');
} finally {
  try {
    await browser?.close();
  } finally {
    await fixture.stop();
  }
}
