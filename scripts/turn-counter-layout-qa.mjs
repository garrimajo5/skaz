import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {writeFile} from 'node:fs/promises';
import {dirname, join, resolve} from 'node:path';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';

const [playwrightPackage, reportPath, previousCss] = process.argv.slice(2);
if (!playwrightPackage || !reportPath) {
  throw new Error('Usage: node scripts/turn-counter-layout-qa.mjs PLAYWRIGHT_PACKAGE REPORT_JSON [PREVIOUS_PLAY_LAYOUT_CSS]');
}

const {chromium} = createRequire(resolve(playwrightPackage))('playwright');
const origin = 'http://127.0.0.1:4337';
const sizes = [[320, 568], [390, 844], [700, 212], [820, 1180], [1000, 600], [1180, 820], [1512, 982]];
const themes = ['polar', 'coal', 'atlas'];
const fixture = createQuickAccessFixture();
const turnIds = ['attack', 'action', 'bonus', 'reaction'].map(kind => 'play-turn-' + kind);

async function verifyCrestClearance(page, label) {
  const edge = await page.locator('#session-menu-trigger').evaluate(el => el.getBoundingClientRect().right);
  for (const selector of ['#play-turn-attack', '#play-summons', '[data-play-spell-scope]']) {
    const target = page.locator(selector).first();
    await target.waitFor();
    const rect = await target.boundingBox();
    assert.ok(rect.x >= edge && rect.width >= 44 && rect.height >= 44,
      label + ' crest clearance ' + selector + ' ' + JSON.stringify(rect));
  }
}

async function measureTurnGaps(page) {
  return page.locator('.play-turn-counts button').evaluateAll(buttons => buttons.map(button => {
    const range = document.createRange();
    range.selectNodeContents(button.querySelector('strong'));
    return range.getBoundingClientRect().left - button.querySelector('svg').getBoundingClientRect().right;
  }));
}

async function measure(page) {
  return page.locator('.play-turn-counts button').evaluateAll(buttons => buttons.map(button => {
    const box = button.getBoundingClientRect();
    const textBox = node => {
      const range = document.createRange();
      range.selectNodeContents(node);
      return range.getBoundingClientRect();
    };
    const caption = textBox(button.querySelector('.play-turn-caption'));
    const count = textBox(button.querySelector('strong'));
    const icon = button.querySelector('[data-ui-icon] svg').getBoundingClientRect();
    const fits = item => item.left >= box.left - 0.1 && item.right <= box.right + 0.1;
    const valueCentered = Math.abs((icon.left + count.right - box.left - box.right) / 2) <= 1;
    return {id: button.id, x: box.x, y: box.y + scrollY, width: box.width, height: box.height,
      captionFits: fits(caption), countFits: fits(count), iconFits: fits(icon), valueCentered};
  }));
}

async function openGame(page, theme) {
  await page.addInitScript(value => localStorage.setItem('skaz-theme', value), theme);
  await page.goto(origin + '/?qa=turn-counter-layout-252#play');
  await page.getByRole('button', {name: 'Начать бой', exact: true}).waitFor();
  await page.locator('#sync-status[data-state=ready]').waitFor();
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
}

async function battleBox(button) {
  return button.evaluate(node => {
    const box = node.getBoundingClientRect();
    const heading = node.closest('.play-heading').getBoundingClientRect();
    const range = document.createRange();
    range.selectNodeContents(node);
    const fits = [...range.getClientRects()].every(part =>
      part.left >= box.left - 0.1 && part.right <= box.right + 0.1);
    return {x: box.x - heading.x, y: box.y - heading.y, width: box.width, height: box.height, headingHeight: heading.height, fits};
  });
}

async function verifyRoundTransitions(page, startBox, label) {
  const next = page.locator('#play-next-round');
  for (const previous of [9, 99, 9998]) {
    await page.evaluate(round => {
      const key = Object.keys(sessionStorage).find(key => key.startsWith('skaz-play-battle-v1:'));
      const battle = JSON.parse(sessionStorage.getItem(key));
      battle.round = round;
      sessionStorage.setItem(key, JSON.stringify(battle));
    }, previous);
    await page.reload();
    await next.waitFor();
    await page.locator('#sync-status[data-state=ready]').waitFor();
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    assert.equal(await next.locator('#play-round-label').textContent(), String(previous), label);
    assert.deepEqual(await battleBox(next), startBox, label);
    await next.press('Enter');
    assert.equal(await next.locator('#play-round-label').textContent(), String(previous + 1), label);
    assert.equal(await page.evaluate(() => document.activeElement.id), 'play-next-round', label);
    assert.deepEqual(await battleBox(next), startBox, label);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, label);
  }
}

async function snapshot(page, name) {
  await page.locator('.play-turn-counts').evaluate(element => element.scrollIntoView({block: 'center'}));
  await page.screenshot({path: join(dirname(resolve(reportPath)), name + '.png')});
}

const results = [];
let baseline;
try {
  await new Promise((resolve, reject) => {
    fixture.server.once('error', reject);
    fixture.server.listen(4337, '127.0.0.1', resolve);
  });
  for (const minimumFont of [null, 24]) {
    const browser = await chromium.launch({
      ...(process.env.SKAZ_QA_ENGINE ? {executablePath: process.env.SKAZ_QA_ENGINE} : {channel: 'msedge'}),
      ignoreDefaultArgs: ['--hide-scrollbars'],
      args: minimumFont ? ['--blink-settings=minimumFontSize=' + minimumFont] : [],
    });
    try {
      if (minimumFont && previousCss) {
        const page = await browser.newPage({viewport: {width: 320, height: 568}, hasTouch: true});
        try {
          await page.route('**/play-layout.css', route => route.fulfill({path: previousCss, contentType: 'text/css'}));
          await openGame(page, 'polar');
          await page.locator('#play-battle-toggle').press('Enter');
          baseline = await measure(page);
          assert.equal(baseline.filter(button => !button.captionFits).length, 4);
          await snapshot(page, 'turn-counter-before');
        } finally {
          await page.close();
        }
      }
      for (const [width, height] of sizes) {
        for (const theme of themes) {
          const page = await browser.newPage({viewport: {width, height}, hasTouch: true});
          page.setDefaultTimeout(7500);
          try {
            const label = width + '×' + height + ' ' + theme + ' ' + (minimumFont ?? 'default');
            await openGame(page, theme);
            const start = page.getByRole('button', {name: 'Начать бой', exact: true});
            const next = page.getByRole('button', {name: /^Следующий раунд/});
            const end = page.getByRole('button', {name: 'Завершить бой', exact: true});
            assert.equal(await next.count(), 0, label);
            assert.equal(await end.count(), 0, label);
            const startBox = await battleBox(start);
            if (width === 320) {
              assert.equal(await page.locator('.play-heading h1').evaluate(title => {
                const range = document.createRange();
                range.selectNodeContents(title);
                return range.getClientRects().length;
              }), 1, label);
            }
            assert.ok(startBox.fits && startBox.height >= 44 && startBox.width >= 44, label);
            const clientWidth = await page.evaluate(() => document.documentElement.clientWidth);
            if (width === 320) {
              // An overlay scrollbar can hide the wrap seen at 303 CSS pixels on Windows.
              if (process.env.SKAZ_QA_CLIENT_WIDTH_320) {
                assert.equal(clientWidth, Number(process.env.SKAZ_QA_CLIENT_WIDTH_320), label + ' effective width');
              }
              assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), clientWidth, label + ' page overflow');
            }
            const outsideButtons = await measure(page);
            await start.press('Enter');
            await next.waitFor();
            assert.equal(await start.count(), 0, label);
            assert.equal(await page.evaluate(() => document.activeElement.id), 'play-next-round', label);
            assert.deepEqual(await battleBox(next), startBox, label);
            const buttons = await measure(page);
            const gaps = await measureTurnGaps(page);
            assert.deepEqual(buttons, outsideButtons, label);
            assert.deepEqual(buttons.map(button => button.id), turnIds, label);
            assert.ok(buttons.every(button => button.captionFits && button.countFits && button.iconFits &&
              button.width >= 44 && button.height >= 44), label);
            assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, label);
            const rows = new Set(buttons.map(button => button.y)).size;
            const railIsOnTheRight = width >= 1000 && height >= 600;
            const preferredGap = railIsOnTheRight || width <= 420 ? 6 : 8;
            assert.ok(gaps.every(gap => Math.abs(gap - preferredGap) < 0.1), label + ' icon gaps ' + gaps);
            if (!railIsOnTheRight) await verifyCrestClearance(page, label);
            const walletMark = page.locator('#workspace-wallet [data-ui-icon="coin"]');
            assert.equal(await walletMark.isVisible(), railIsOnTheRight, label);
            if (railIsOnTheRight) {
              assert.ok(await walletMark.evaluate(mark => {
                const icon = mark.getBoundingClientRect();
                const wallet = mark.closest('button').getBoundingClientRect();
                const effects = document.querySelector('.play-effects').getBoundingClientRect();
                return icon.left >= wallet.left - 0.1 && icon.right <= wallet.right + 0.1 &&
                  icon.top >= wallet.top && icon.bottom <= wallet.bottom && icon.left >= effects.right - 0.1;
              }), label + ' wallet mark');
            }
            if (!railIsOnTheRight) assert.equal(rows, minimumFont && width <= 390 ? 2 : 1, label + JSON.stringify(buttons.map(b=>b.width)));
            assert.ok(buttons.every(button => button.valueCentered), label + ' centered icon and count');
            if (railIsOnTheRight) {
              assert.ok(buttons.every(button => button.height >= 60), label + ' turn tile height');
              if (!minimumFont) assert.equal(rows, 1, label);
              if (width === 1512 && !minimumFont) {
                const countSize = await page.locator('#play-turn-attack strong').evaluate(node => parseFloat(getComputedStyle(node).fontSize));
                assert.ok(countSize >= 19.5, label + ' turn count prominence');
                if (theme === 'polar') {
                  await page.screenshot({path: join(dirname(resolve(reportPath)), 'wide-turn-tiles.png')});
                }
              }
            }

            await page.locator('#' + turnIds[0]).focus();
            for (const id of turnIds.slice(1)) {
              await page.keyboard.press('Tab');
              assert.equal(await page.evaluate(() => document.activeElement.id), id, label);
            }
            const attack = page.locator('#' + turnIds[0]);
            if (width === 390 || width === 1180) await attack.tap();
            else await attack.press('Enter');
            const editor = page.locator('#play-turn-form');
            await editor.locator('input[name=remaining]').fill('9999');
            await editor.locator('input[name=maximum]').fill('0');
            await editor.locator('button[type=submit]').click();
            await editor.waitFor({state: 'hidden'});
            assert.equal(await attack.locator('strong').textContent(), '9999', label);
            const [maxCountGap] = await measureTurnGaps(page);
            assert.ok(maxCountGap >= 0.9, label + ' four digit gap ' + maxCountGap);
            assert.equal(await page.evaluate(() => document.activeElement.id), turnIds[0], label);
            assert.deepEqual(await measure(page), buttons, label);
            await page.locator('#play-next-round').press('Enter');
            assert.equal(await attack.locator('strong').textContent(), '0', label);
            assert.equal(await attack.getAttribute('data-spent'), 'true', label);
            assert.ok(await attack.isEnabled(), label + ' zero remains editable');
            assert.deepEqual(await measure(page), buttons, label);
            if (minimumFont && width === 320 && theme === 'polar') await snapshot(page, 'turn-counter-after');

            await verifyRoundTransitions(page, startBox, label);
            if (minimumFont && width === 320 && theme === 'polar') {
              await page.screenshot({path: join(dirname(resolve(reportPath)), 'round-button-after.png')});
            }
            const stopBox = await battleBox(end);
            assert.ok(stopBox.fits && stopBox.width >= 44 && stopBox.height >= 44 &&
              stopBox.x + stopBox.width <= startBox.x, label);
            if (width === 390 || width === 1180) await end.tap();
            else await end.press('Enter');
            assert.equal(await next.count(), 0, label);
            assert.equal(await page.evaluate(() => document.activeElement.id), 'play-battle-toggle', label);
            assert.equal(await attack.getAttribute('data-spent'), 'false', label + ' no spent mark outside combat');
            assert.deepEqual(await battleBox(start), startBox, label);
            assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, label);

            results.push({width, clientWidth, height, theme, minimumFont, rows, buttons, startBox, gaps, maxCountGap, roundTransitions: [10, 100, 9999],
              input: width === 390 || width === 1180 ? 'touch' : 'keyboard'});
            console.log(label + ' · ' + rows + ' row(s)');
          } finally {
            await page.close();
          }
        }
      }
    } finally {
      await browser.close();
    }
  }
  await writeFile(reportPath, JSON.stringify({baseline, results}, null, 2) + '\n');
} finally {
  await fixture.stop();
}
