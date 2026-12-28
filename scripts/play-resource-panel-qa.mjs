import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {dirname, join, resolve} from 'node:path';
import {writeFile} from 'node:fs/promises';
import {setTimeout as delay} from 'node:timers/promises';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';

const [playwrightPackage, resultPath, mode, ...extra] = process.argv.slice(2);
const largeType = mode === '--large-type';
if (!playwrightPackage || !resultPath || (mode && !largeType) || extra.length) {
  throw new Error('Usage: node scripts/play-resource-panel-qa.mjs PLAYWRIGHT_PACKAGE REPORT_JSON [--large-type]');
}

const {chromium} = createRequire(resolve(playwrightPackage))('playwright');
const origin = 'http://127.0.0.1:4337';
const profiles = [
  {width: 1512, height: 982, theme: 'polar'},
  {width: 1180, height: 820, theme: 'coal'},
  {width: 1184, height: 982, theme: 'polar'},
  {width: 1000, height: 600, theme: 'atlas'},
  {width: 820, height: 1180, theme: 'atlas'},
  {width: 700, height: 212, theme: 'coal'},
  {width: 390, height: 844, theme: 'polar'},
];
const workspace = async () => (await fetch(origin + '/api/workspace')).json();
const saveResponse = response => new URL(response.url()).pathname === '/api/resources/change' &&
  response.request().method() === 'POST';

async function apply(page, action) {
  const [response] = await Promise.all([page.waitForResponse(saveResponse), action()]);
  assert.equal(response.status(), 200);
  await page.locator('#sync-status[data-state=ready]').waitFor();
}

async function start(fixture) {
  await new Promise((resolve, reject) => {
    fixture.server.once('error', reject);
    fixture.server.listen(4337, '127.0.0.1', resolve);
  });
}

async function useRest(page, wide) {
  const before = await workspace();
  const rest = page.getByRole('button', {name: 'Отдых', exact: true});
  assert.equal(await rest.count(), 1);
  if (wide) await rest.press('Enter');
  else await rest.tap();
  await page.locator('#rest-title').waitFor();
  await page.keyboard.press('Escape');
  await page.locator('dialog').waitFor({state: 'hidden'});
  assert.equal(await rest.evaluate(node => node === document.activeElement), true);
  assert.equal((await workspace()).revision, before.revision);
  if (!wide) return;

  await rest.press('Enter');
  await page.locator('#short-rest').waitFor();
  const [response] = await Promise.all([
    page.waitForResponse(response => new URL(response.url()).pathname === '/api/workspace' &&
      response.request().method() === 'PUT'),
    page.locator('#short-rest').press('Enter'),
  ]);
  assert.equal(response.status(), 200);
  const after = await workspace();
  assert.equal(after.revision, before.revision + 1);
  assert.deepEqual(after.state.slots, before.state.slots);
  assert.equal(after.state.inspiration, 4);
  await page.locator('#sync-status[data-state=ready]').waitFor();
  assert.equal(await rest.evaluate(node => node === document.activeElement), true);
}

async function filterAndRestore(page) {
  const slot = page.locator('[data-resource-key=slot3]');
  const spend = slot.locator('button[data-delta="-1"]').last();
  await apply(page, () => spend.press('Enter'));

  const seen = Promise.withResolvers();
  const gate = Promise.withResolvers();
  await page.route('**/api/resources/change', async route => {
    seen.resolve(true);
    await gate.promise;
    await route.continue();
  }, {times: 1});
  const response = page.waitForResponse(saveResponse);
  try {
    await spend.press('Enter');
    assert.equal(await Promise.race([seen.promise, delay(5500, false, {ref: false})]), true);
    await slot.locator('.tracker-pending').waitFor();
    assert.equal(await slot.getAttribute('data-resource-exhausted'), '');
    assert.equal(await slot.isVisible(), true);
  } finally {
    gate.resolve();
  }
  assert.equal((await response).status(), 200);
  await page.locator('#sync-status[data-state=ready]').waitFor();
  assert.equal((await workspace()).state.slots[3], 0);
  assert.equal(await slot.evaluate(node => node.contains(document.activeElement)), true);
  const filter = page.getByRole('button', {name: 'Показывать исчерпанные ресурсы'});
  const count = filter.locator('#quick-filter-exhausted-count');
  assert.equal(await count.textContent(), '1');
  await filter.focus();
  await slot.waitFor({state: 'hidden'});
  assert.equal(await filter.getAttribute('aria-pressed'), 'false');
  const controls = [filter, page.locator('#rest'), page.locator('#quick-tools-toggle')];
  const measure = () => Promise.all(controls.map(control => control.boundingBox()));
  const beforeToggle = await measure();
  assert.ok(beforeToggle.every(Boolean));
  const centers = beforeToggle.map(bounds => bounds.y + bounds.height / 2);
  if (!largeType) assert.ok(Math.max(...centers) - Math.min(...centers) <= 1);
  assert.ok(await filter.evaluate(button => {
    const label = button.firstElementChild;
    const lines = label.getBoundingClientRect().height / parseFloat(getComputedStyle(label).lineHeight);
    const box = button.getBoundingClientRect();
    const count = button.lastElementChild.getBoundingClientRect();
    return lines <= 2.1 && count.right <= box.right && count.left >= box.left &&
      button.scrollWidth <= button.clientWidth + 1;
  }), 'Filter should fit both words in two lines and keep the count inside');
  const [filterBox, restBox, menuBox] = beforeToggle;
  assert.ok(filterBox.x + filterBox.width <= restBox.x || filterBox.y + filterBox.height <= restBox.y);
  assert.ok(Math.max(filterBox.x + filterBox.width, restBox.x + restBox.width) <= menuBox.x);
  await filter.press('Enter');
  assert.equal(await filter.getAttribute('aria-pressed'), 'true');
  assert.equal(await filter.evaluate(button => {
    const color = getComputedStyle(button).color;
    return [...button.children].every(label => getComputedStyle(label).color === color);
  }), true);
  assert.deepEqual(await measure(), beforeToggle);
  assert.equal(await filter.evaluate(node => node === document.activeElement), true);
  await slot.waitFor();
  await apply(page, () => slot.locator('button[data-delta="1"]').first().press('Enter'));
  assert.equal((await workspace()).state.slots[3], 1);
  assert.equal(await count.textContent(), '0');
  await page.locator('#toast.show #undo').waitFor();
  await apply(page, () => page.locator('#undo').press('Enter'));
  assert.equal((await workspace()).state.slots[3], 0);
  assert.equal(await count.textContent(), '1');
  assert.equal(await slot.isVisible(), true);
}

async function checkCollapsedRotation(page, toggle, list, answer) {
  const initial = page.viewportSize();
  for (const width of [719, 720, 744, 768, 810, 819, 820]) {
    await page.setViewportSize({width, height: 1133});
    await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
    assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
    assert.equal(await list.isVisible(), false);
    await answer.scrollIntoViewIfNeeded();
    const reachable = await answer.evaluate(button => {
      const box = button.getBoundingClientRect();
      return box.width >= 44 && box.height >= 44 && document.documentElement.scrollWidth <= innerWidth &&
        button.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
    });
    assert.ok(reachable, 'Confirmation covered at ' + width);
  }
  await page.setViewportSize(initial);
  assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
  assert.equal(await list.isVisible(), false);
}

async function collapseWithConcentration(page) {
  const toggle = page.getByRole('button', {name: 'Ресурсы персонажа'});
  const list = page.locator('#quick-resource-list');
  const before = await workspace();
  await toggle.press('Enter');
  assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
  assert.equal(await toggle.evaluate(node => node === document.activeElement), true);
  await list.waitFor({state: 'hidden'});
  assert.equal((await workspace()).revision, before.revision);
  await page.evaluate(() => location.hash = 'map');
  await page.locator('body[data-page="map"]').waitFor();
  await page.evaluate(() => location.hash = 'play');
  await toggle.waitFor();
  assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
  await toggle.press('Enter');
  await list.waitFor();
  assert.equal(await toggle.getAttribute('aria-expanded'), 'true');

  const cast = page.locator('[data-play-cast="srd51:2014:spell:invisibility"]');
  await apply(page, () => cast.press('Enter'));
  assert.ok((await workspace()).state.concentration);
  await toggle.press('Enter');
  await list.waitFor({state: 'hidden'});
  await page.locator('#workspace-health').press('Enter');
  await page.locator('#hp-value').fill('4');
  await apply(page, () => page.locator('#apply-hp').press('Enter'));
  const check = page.locator('.concentration-pending');
  await check.waitFor();
  assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
  assert.equal(await list.isVisible(), false);
  const answer = check.getByRole('button', {name: 'Прошёл', exact: true});
  assert.equal(await answer.isVisible(), true);
  if (page.viewportSize().width === 1180) await checkCollapsedRotation(page, toggle, list, answer);
  await apply(page, () => answer.press('Enter'));
  await check.waitFor({state: 'hidden'});
  assert.ok((await workspace()).state.concentration);
  await toggle.press('Enter');
  await list.waitFor();
}

async function checkCompactConcentration(page) {
  const cast = page.locator('[data-play-cast="srd51:2014:spell:invisibility"]');
  await apply(page, () => cast.press('Enter'));
  await page.locator('#workspace-health').press('Enter');
  await page.locator('#hp-value').fill('4');
  await apply(page, () => page.locator('#apply-hp').press('Enter'));
  const check = page.locator('.concentration-pending');
  await check.waitFor();
  for (const [width, height] of [[320,568], [389,680], [568,320], [744,1133], [819,1080], [390,844]]) {
    await page.setViewportSize({width, height});
    await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
    const row = await check.boundingBox();
    for (const selector of ['#rest', '#quick-tools-toggle', '#quick-resource-list']) {
      const box = await page.locator(selector).boundingBox();
      assert.ok(row.y >= box.y + box.height, JSON.stringify({width, selector, box, row}));
    }
  }
  await apply(page, () => check.getByRole('button', {name: 'Прошёл', exact: true}).press('Enter'));
  await check.waitFor({state: 'hidden'});
  assert.ok((await workspace()).state.concentration);
}

async function checkResourceMarks(page, wide) {
  const circle = page.locator('#quick-resource-list .tracker-mark.circle').first();
  const diamond = page.locator('#quick-resource-list .tracker-mark.diamond').first();
  const circleStyle = await circle.evaluate(node => {
    const style = getComputedStyle(node);
    return {shape:style.borderRadius, color:style.color};
  });
  assert.equal(circleStyle.shape, '50%');
  assert.notEqual(circleStyle.color, await diamond.evaluate(node => getComputedStyle(node).color));
  const angle = await diamond.evaluate(node => {
    const matrix = new DOMMatrixReadOnly(getComputedStyle(node).transform);
    return Math.round(Math.atan2(matrix.b, matrix.a) * 180 / Math.PI);
  });
  assert.equal(angle, 45);
  for (const mark of [circle, diamond]) {
    if (wide) {
      const rail = await mark.evaluate(node => {
        const row = getComputedStyle(node.closest('.resource-group'));
        return {width:row.borderInlineStartWidth, stripe:row.borderInlineStartColor,
          marker:getComputedStyle(node).color, other:row.borderInlineEndWidth,
          size: getComputedStyle(node).inlineSize, circle: node.classList.contains('circle')};
      });
      assert.equal(rail.width, '3px', JSON.stringify(rail));
      assert.equal(rail.stripe, rail.marker);
      assert.equal(rail.other, '0px');
      if (rail.circle) assert.equal(rail.size, '16px');
      const button = mark.locator('xpath=ancestor::button[1]');
      await page.mouse.move(1, 1);
      const idle = await button.evaluate(node => getComputedStyle(node).backgroundColor);
      await button.hover();
      await page.waitForFunction(({node, idle}) => getComputedStyle(node).backgroundColor !== idle,
        {node: await button.elementHandle(), idle}, {timeout: 1500});
      await page.mouse.move(1, 1);
    }
    const box = await mark.evaluate(node => {
      const button = node.closest('button').getBoundingClientRect();
      const shape = node.getBoundingClientRect();
      return {width:button.width, height:button.height,
        x:shape.left + shape.width / 2 - button.left - button.width / 2,
        y:shape.top + shape.height / 2 - button.top - button.height / 2};
    });
    assert.ok(box.width >= 44 && box.height >= 44, JSON.stringify(box));
    assert.ok(Math.abs(box.x) <= 1 && Math.abs(box.y) <= 1, JSON.stringify(box));
  }
}

async function checkActionCaption(page, viewport) {
  try {
    for (const [width, height] of [[1319,982],[1320,899],[1320,900],[1320,982],[1440,960],[1512,982]]) {
      await page.setViewportSize({width, height});
      await page.evaluate(() => document.fonts.ready);
      await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
      const layout = await page.locator('.play-actions > .play-section-caption').evaluate(caption => {
        const lines = node => {
          const range = document.createRange();
          range.selectNodeContents(node);
          return Array.from(range.getClientRects(), rect => ({top: rect.top, bottom: rect.bottom}));
        };
        return {caption: lines(caption), heading: lines(caption.parentElement.querySelector('h2'))};
      });
      const visible = width >= 1320 && height >= 900;
      assert.equal(layout.caption.length > 0, visible);
      if (!visible) continue;
      const rows = [...layout.caption, layout.heading[0]];
      for (let i = 1; i < rows.length; i++) {
        assert.ok(rows[i].top >= rows[i - 1].bottom, JSON.stringify({width, height, rows}));
      }
    }
  } finally {
    await page.setViewportSize(viewport);
  }
}

async function checkActionLayout(page, wide) {
  const guide = page.locator('.play-action-guide');
  assert.equal(await guide.isVisible(), wide);
  if (!wide) return;
  const row = page.locator('.play-spell-action[data-play-action-kind=action]').first();
  const read = row.locator('.play-spell-row');
  const command = row.locator('.play-action-command');
  const [guideBounds, readBounds, commandBounds] = await Promise.all([
    guide.boundingBox(), read.boundingBox(), command.boundingBox(),
  ]);
  assert.ok(guideBounds.y + guideBounds.height < readBounds.y);
  assert.ok(readBounds.x + readBounds.width <= commandBounds.x);
  assert.ok(commandBounds.height >= 44);
  const columns = await page.evaluate(() => [
    '.play-spell-action[data-play-action-kind=action] .play-spell-row',
    '.play-consumables .play-row',
  ].map(selector => {
    const row = document.querySelector(selector);
    const art = row.querySelector('.skaz-art').getBoundingClientRect();
    const card = row.closest('.play-item, .play-spell-action');
    return {x: art.left, size: art.width, title: row.querySelector('strong').getBoundingClientRect().left,
      stripe: getComputedStyle(card).borderInlineStartColor};
  }));
  const [spell, item] = columns;
  assert.notEqual(spell.stripe, item.stripe, JSON.stringify(columns));
  assert.ok(Math.abs(spell.x - item.x) < 1, JSON.stringify(columns));
  assert.equal(spell.size, item.size);
  if (!largeType) {
    assert.ok(Math.abs(spell.title - item.title) < 1, JSON.stringify(columns));
    if (page.viewportSize().width === 1512) {
      assert.equal(spell.size, 40);
      assert.ok(Math.abs(spell.title - spell.x - 52) < 1);
    }
  }
  // Spell, consumable and charge actions share the same column at normal text size.
  const layout = await page.locator('.play-action-command:visible').evaluateAll(nodes => nodes.map(node => {
    const rect = node.getBoundingClientRect();
    const card = node.closest('.play-item, .play-spell-action').getBoundingClientRect();
    const outside = Math.max(card.left - rect.left, rect.right - card.right, card.top - rect.top, rect.bottom - card.bottom);
    return {outside, item: !!node.closest('.play-item'), left: rect.left, right: rect.right,
      height: rect.height, overflow: node.scrollWidth - node.clientWidth};
  }));
  assert.ok(layout.some(action => action.item));
  assert.ok(layout.some(action => !action.item));
  for (const action of layout) {
    assert.ok(action.height >= 44 && action.overflow <= 1 && action.outside <= 1, JSON.stringify(action));
    if (!largeType) {
      assert.ok(Math.abs(action.left - commandBounds.x) < 1, JSON.stringify({commandBounds, action}));
      assert.ok(Math.abs(action.right - commandBounds.x - commandBounds.width) < 1, JSON.stringify(action));
    }
  }
  if (!largeType && page.viewportSize().width === 1512) assert.equal(commandBounds.width, 124);
  assert.equal(await row.evaluate(node => getComputedStyle(node).borderInlineStartWidth), '3px');
}

async function checkResourceTabOrder(page, wide) {
  const expected = wide ? ['quick-filter-exhausted', 'rest', 'quick-tools-toggle', 'quick-resource-list'] :
    ['rest', 'quick-tools-toggle', 'quick-resource-list'];
  const first = wide ? 'play-resource-toggle' : expected.shift();
  await page.locator('#'+first).focus();
  for (const id of expected) {
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => document.activeElement?.id), id);
  }
}

async function checkCounterEditor(page, wide) {
  const menu = page.locator('#quick-tools-toggle');
  const edit = page.locator('#edit-sheet-resources');
  const before = await workspace();
  await edit.waitFor({state: 'hidden'});
  if (wide) {
    await menu.press('Enter');
    await edit.press('Enter');
  } else {
    await menu.tap();
    await edit.tap();
  }
  await page.locator('#sheet-form').waitFor();
  await page.keyboard.press('Escape');
  await page.locator('dialog').waitFor({state: 'hidden'});
  assert.equal(await edit.evaluate(node => node === document.activeElement), true);
  await page.keyboard.press('Escape');
  await edit.waitFor({state: 'hidden'});
  assert.equal(await menu.evaluate(node => node === document.activeElement), true);
  assert.equal((await workspace()).revision, before.revision);
}

async function checkChargeArrival(page, url) {
  const seen = Promise.withResolvers();
  const gate = Promise.withResolvers();
  await page.route('**/api/inventory', async route => {
    seen.resolve(true);
    await gate.promise;
    await route.continue();
  }, {times: 1});
  const rest = page.locator('#rest');
  const firstSlot = page.locator('[data-resource-key=slot1]');
  const summary = page.locator('#play-quick-item-charges');
  const measure = () => Promise.all([rest.boundingBox(), firstSlot.boundingBox()]);
  try {
    await page.goto(url, {waitUntil: 'domcontentloaded'});
    assert.equal(await Promise.race([seen.promise, delay(5500, false, {ref: false})]), true);
    await firstSlot.waitFor();
    await rest.focus();
    assert.equal(await summary.isVisible(), false);
    const before = await measure();
    assert.ok(before.every(Boolean));
    gate.resolve();
    await summary.getByText('Не указаны', {exact: true}).waitFor();
    assert.deepEqual(await measure(), before);
    assert.ok((await summary.boundingBox()).y > before[1].y);
    assert.equal(await rest.evaluate(node => node === document.activeElement), true);
  } finally {
    gate.resolve();
  }
}

async function resizeWhileCollapsed(page) {
  const toggle = page.getByRole('button', {name: 'Ресурсы персонажа'});
  await toggle.press('Enter');
  await page.setViewportSize({width: 390, height: 844});
  await toggle.waitFor();
  await page.locator('#quick-resource-list').waitFor({state: 'hidden'});
  await toggle.press('Enter');
  await page.locator('#quick-resource-list').waitFor();
  assert.equal(await page.locator('#rest .quick-rest-label').isVisible(), false);
}

const results = [];
const engine = process.env.SKAZ_QA_ENGINE ? {executablePath: process.env.SKAZ_QA_ENGINE} : {channel: 'msedge'};
const browser = await chromium.launch({...engine, args: largeType ? ['--blink-settings=minimumFontSize=24'] : []});
try {
  for (const profile of profiles) {
    const wide = profile.width >= 1000 && profile.height >= 600;
    const chargeArrival = !largeType && profile.width === 1512;
    const fixture = createQuickAccessFixture({chargedItem: chargeArrival});
    const page = await browser.newPage({viewport: {width: profile.width, height: profile.height}, hasTouch: !wide});
    page.setDefaultTimeout(7500);
    try {
      await start(fixture);
      await page.addInitScript(theme => localStorage.setItem('skaz-theme', theme), profile.theme);
      const url = origin + '/?qa=figma-288-resource-controls-252#play';
      if (chargeArrival) await checkChargeArrival(page, url);
      else await page.goto(url);
      await page.locator('#sync-status[data-state=ready]').waitFor();
      await page.locator('.play-spell-action').first().waitFor();
      await checkResourceMarks(page, wide);
      await checkActionLayout(page, wide);
      if (wide) await checkActionCaption(page, page.viewportSize());
      if (largeType) {
        if (wide) await filterAndRestore(page);
        if (profile.width === 1180) await collapseWithConcentration(page);
        if (profile.width === 390) await checkCompactConcentration(page);
        results.push({...profile, wide, largeType, resourceMarks: true, filterAndRestore: wide});
        console.log(profile.width + '×' + profile.height + ' ' + profile.theme + ' enlarged markers passed');
        continue;
      }
      await useRest(page, wide);
      await checkResourceTabOrder(page, wide);
      await checkCounterEditor(page, wide);
      if (profile.width === 390) await checkCompactConcentration(page);
      assert.equal(await page.locator('#play-quick-slot>#quick-state').count(), 1);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      if (wide) {
        await filterAndRestore(page);
        await collapseWithConcentration(page);
        assert.equal(await page.locator('#rest .quick-rest-label').isVisible(), true);
        if (profile.width === 1512) {
          await resizeWhileCollapsed(page);
          await page.setViewportSize({width: profile.width, height: profile.height});
          await page.reload();
          await page.locator('.play-spell-action').first().waitFor();
          await page.locator('#quick-filter-exhausted-count').getByText('1', {exact: true}).waitFor();
          await page.screenshot({path: join(dirname(resolve(resultPath)), 'figma-288-resource-controls.png')});
        }
      } else {
        assert.equal(await page.getByRole('button', {name: 'Показывать исчерпанные ресурсы'}).count(), 0);
      }
      results.push({...profile, wide, directRest: true, counterEditor: true, chargeArrival,
        concentrationWhileCollapsed: wide, filterAndRestore: wide});
      console.log(profile.width + '×' + profile.height + ' ' + profile.theme + ' passed');
    } finally {
      try {
        await page.close();
      } finally {
        if (fixture.server.listening) await fixture.stop();
      }
    }
  }
  await writeFile(resultPath, JSON.stringify({browser: browser.version(), results}, null, 2) + '\n');
} finally {
  await browser.close();
}
