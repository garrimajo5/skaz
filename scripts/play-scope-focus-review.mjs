import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdirSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';

const [playwrightPackage, out, option] = process.argv.slice(2);
const largeType = option === '--large-type';
if (!playwrightPackage || !out || process.argv.length !== (largeType ? 5 : 4)) {
  throw new Error('Usage: node scripts/play-scope-focus-review.mjs ABSOLUTE_PLAYWRIGHT_PACKAGE_JSON REPORT_DIR [--large-type]');
}
const {chromium} = createRequire(resolve(playwrightPackage))('playwright');
const fixture = createQuickAccessFixture();
const origin = 'http://127.0.0.1:4337';
const scenarios = [
  {width:320,height:568},
  {width:390,height:640},
  {width:430,height:680},
  {width:431,height:680},
  {width:430,height:681},
  {width:1512,height:982},
];
const themes = ['polar','coal','atlas'];
const waitPaint = page => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));

async function geometry(button) {
  return button.evaluate(el => {
    const strip = el.closest('[data-play-list="scopes"]');
    const group = strip && strip.getClientRects().length ? strip : el.closest('.play-spell-scopes');
    const r = el.getBoundingClientRect();
    const g = group.getBoundingClientRect();
    const css = getComputedStyle(el);
    const groupCss = getComputedStyle(group);
    const outward = Math.max(0,parseFloat(css.outlineWidth)+parseFloat(css.outlineOffset));
    const clipped = groupCss.overflowX === 'auto' ? [
      Math.max(0,g.top-r.top+outward),
      Math.max(0,g.left-r.left+outward),
      Math.max(0,r.bottom+outward-g.bottom),
      Math.max(0,r.right+outward-g.right),
    ] : [0,0,0,0];
    const hit = el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
    return {
      scope:el.dataset.playSpellScope,focused:el===document.activeElement && el.matches(':focus-visible'),
      hit,pressed:el.getAttribute('aria-pressed'),rect:[r.x,r.y,r.width,r.height],
      group:[g.x,g.y,g.width,g.height],scroll:[group.scrollLeft,window.scrollY],
      overflow:groupCss.overflowX,outline:[css.outlineWidth,css.outlineOffset,css.outlineColor],clipped,
    };
  });
}

// The combat controls and sticky navigation can leave the row below the
// usable viewport even at the default font size. Scroll only the document.
async function returnedFilter(page, button) {
  const initial = await geometry(button);
  const [,y,,height] = initial.rect;
  const bottom=await page.locator('.bottomnav').evaluate(nav=>
    nav.getClientRects().length?nav.getBoundingClientRect().top:innerHeight);
  if (y < 0 || y+height > bottom) {
    await page.evaluate(top=>window.scrollBy(0,top),y+height/2-bottom/2);
    await waitPaint(page);
  }
  const visible = await geometry(button);
  assert.equal(visible.scroll[0],initial.scroll[0]);
  assert.ok(visible.rect[1]>=0 && visible.rect[1]+visible.rect[3]<=bottom+1,JSON.stringify(visible));
  return visible;
}

async function checkScopeReturn(page, {touch,viewport,theme,forcedColors}) {
  const all = page.locator('[data-play-spell-scope=all]');
  if (touch) await all.tap();
  else {
    await page.locator('[data-play-spell-scope=exploration]').focus();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
  }
  await waitPaint(page);
  const selected = await geometry(all);
  assert.ok(selected.hit && selected.pressed==='true' && selected.scroll[0]>0);

  const navigate = async name => {
    const button = page.locator('.bottomnav button[data-page="'+name+'"]');
    if (touch) await button.tap();
    else {
      await button.focus();
      await page.keyboard.press('Enter');
    }
    await page.waitForFunction(name=>document.body.dataset.page===name,name);
  };
  const verify = async () => {
    await all.waitFor();
    await waitPaint(page);
    const result = await returnedFilter(page,all);
    assert.ok(result.hit && result.pressed==='true' && !result.focused, JSON.stringify(result));
    assert.equal(result.scroll[0],selected.scroll[0]);
    return result;
  };

  await navigate('hero');
  await navigate('play');
  const fromHero = await verify();
  if (viewport.width===320 && theme==='polar' && forcedColors==='none') {
    await page.screenshot({path:join(out,'return-to-quick-access.png'),scale:'css'});
  }

  await page.locator('#play-summons').click();
  const summon = page.locator('#play-summon-form');
  await summon.locator('[name=name]').fill('Страж для проверки');
  await summon.locator('[name=hp]').fill('8');
  await summon.locator('[name=maximum]').fill('8');
  await summon.locator('button[type=submit]').click();
  assert.equal(await all.count(),0);
  await page.locator('#play-actor-next').click();
  const fromSummon = await verify();

  await all.evaluate(node=>{
    node.closest('[data-play-list="scopes"]').scrollLeft=0;
  });
  await waitPaint(page);
  await navigate('hero');
  await navigate('play');
  await all.waitFor();
  await waitPaint(page);
  const fromManualScroll = await geometry(all);
  assert.ok(fromManualScroll.pressed==='true' && !fromManualScroll.focused);
  assert.equal(fromManualScroll.scroll[0],0);

  await page.setViewportSize({width:1180,height:820});
  await page.reload();
  await all.waitFor();
  if (touch) await all.tap();
  else {
    await all.focus();
    await page.keyboard.press('Enter');
  }
  await waitPaint(page);
  const wide = await geometry(all);
  assert.ok(wide.pressed==='true' && wide.scroll[0]===0);
  await page.locator('.sidebar [data-page="hero"]').click();
  await page.waitForFunction(()=>document.body.dataset.page==='hero');
  await page.setViewportSize(viewport);
  await navigate('play');
  await all.waitFor();
  await waitPaint(page);
  const fromWide = await returnedFilter(page,all);
  assert.ok(fromWide.hit && fromWide.pressed==='true' && !fromWide.focused &&
    fromWide.clipped.every(px=>px<=1) && fromWide.scroll[0]>0,JSON.stringify(fromWide));
  if (viewport.width===320 && theme==='polar' && forcedColors==='none') {
    await page.screenshot({path:join(out,'return-to-quick-access-from-wide.png'),scale:'css'});
  }
  await page.setViewportSize({width:1180,height:820});
  const summons = page.locator('#play-summons');
  await summons.focus();
  const scopeRow = all.locator('..');
  const sameRow = await scopeRow.evaluateHandle(el=>el);
  await page.setViewportSize(viewport);
  await waitPaint(page);
  const resized = await returnedFilter(page,all);
  assert.ok(resized.pressed==='true' && resized.hit &&
    resized.clipped.every(px=>px<=1) && resized.scroll[0]>0,JSON.stringify(resized));
  assert.ok(await scopeRow.evaluate((current,initial)=>current===initial,sameRow));
  assert.ok(await summons.evaluate(el=>document.activeElement===el));

  await scopeRow.evaluate(el=>{el.scrollLeft=0;});
  await waitPaint(page);
  const heightOnly = {...viewport,height:viewport.height-20};
  await page.setViewportSize(heightOnly);
  await waitPaint(page);
  const fromHeightOnly = await geometry(all);
  assert.equal(fromHeightOnly.scroll[0],0);
  assert.ok(await summons.evaluate(el=>document.activeElement===el));

  await page.setViewportSize({width:1180,height:820});
  await all.focus();
  await page.keyboard.press('Tab');
  const consumables = page.locator('#play-show-consumables');
  assert.ok(await consumables.evaluate(el=>el===document.activeElement));
  await page.setViewportSize(viewport);
  await waitPaint(page);
  const resizedFocus = await geometry(consumables);
  assert.ok(resizedFocus.focused && resizedFocus.hit && resizedFocus.clipped.every(px=>px<=1),
    JSON.stringify(resizedFocus));
  return {selected,fromHero,fromSummon,fromManualScroll,wide,fromWide,resized,fromHeightOnly,resizedFocus};
}

let browser;
try {
  await new Promise((ok,fail) => {
    fixture.server.once('error',fail);
    fixture.server.listen(4337,'127.0.0.1',ok);
  });
  const revision = (await (await fetch(origin+'/api/workspace')).json()).revision;
  browser = await chromium.launch({
    channel:'msedge', ignoreDefaultArgs:['--hide-scrollbars'],
    args:largeType ? ['--blink-settings=minimumFontSize=24'] : [],
  });
  mkdirSync(out,{recursive:true});
  const rows = [];
  for (const viewport of scenarios) {
    for (const theme of themes) {
      for (const forcedColors of ['none','active']) {
        const page = await browser.newPage({viewport,forcedColors,hasTouch:true});
        page.setDefaultTimeout(7500);
        page.on('pageerror',error => console.error(error.message));
        try {
          await page.addInitScript(theme => localStorage.setItem('skaz-theme',theme),theme);
          await page.goto(origin+'/#play');
          const filters = page.locator('.play-spell-scopes button[data-play-spell-scope]');
          await filters.last().waitFor();
          assert.equal(await filters.count(),6);
          await filters.first().focus();
          await page.keyboard.press('Tab');
          await page.keyboard.press('Shift+Tab');
          await waitPaint(page);
          const probes = [];
          for (let n=0;n<6;n++) {
            if (n>0) await page.keyboard.press('Tab');
            await waitPaint(page);
            const before = await geometry(filters.nth(n));
            assert.ok(before.focused, JSON.stringify({viewport, theme, forcedColors, before}));
            await page.keyboard.press('Enter');
            await waitPaint(page);
            const after = await geometry(filters.nth(n));
            assert.equal(after.pressed,'true');
            assert.ok(after.focused,JSON.stringify({viewport,theme,forcedColors,after}));
            probes.push({before,after});
            if (viewport.width===320 && theme==='atlas' && (n===0 || n===5)) {
              await page.screenshot({path:join(out,forcedColors+'-'+n+'.png'),scale:'css'});
            }
          }
          const consumables = page.locator('#play-show-consumables');
          await page.keyboard.press('Tab');
          await waitPaint(page);
          const last = await geometry(consumables);
          assert.ok(last.focused && last.hit && last.clipped.every(px => px <= 1),JSON.stringify(last));
          for (let n=5;n>=0;n--) {
            await page.keyboard.press('Shift+Tab');
            await waitPaint(page);
            const reverse = await geometry(filters.nth(n));
            assert.ok(reverse.focused && reverse.hit && reverse.clipped.every(px => px <= 1),JSON.stringify(reverse));
          }
          if (viewport.width <= 430) {
            const touchTarget = page.locator('[data-play-spell-scope=exploration]');
            assert.equal(await touchTarget.getAttribute('aria-pressed'),'false');
            await touchTarget.tap();
            assert.equal(await touchTarget.getAttribute('aria-pressed'),'true');
            const bottom = page.locator('.bottomnav button[data-page]:visible');
            const count = await bottom.count();
            await bottom.first().focus();
            for (let n=1;n<count;n++) {
              await page.keyboard.press('Tab');
              assert.ok(await bottom.nth(n).evaluate(el => {
                const r=el.getBoundingClientRect();
                return document.activeElement===el && el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
              }), 'Bottom navigation keyboard item '+n);
            }
          }
          for (const {before,after} of probes) {
            assert.ok(before.hit && after.hit,JSON.stringify({before,after}));
            assert.ok([...before.clipped,...after.clipped].every(px => px <= 1),JSON.stringify({before,after}));
            assert.deepEqual(after.scroll,before.scroll,'Selecting the focused filter must keep scroll');
          }
          const scopeReturn = viewport.width<=430 && viewport.height<=680
            ? await checkScopeReturn(page,{touch:theme!=='polar',viewport,theme,forcedColors}) : undefined;
          assert.equal((await (await fetch(origin+'/api/workspace')).json()).revision,revision);
          rows.push({viewport,theme,forcedColors,probes,consumables:last,reverse:6,tap:viewport.width <= 430,scopeReturn});
        } finally {
          await page.close();
        }
      }
    }
  }
  writeFileSync(join(out,'edge.json'),JSON.stringify(rows,null,2)+'\n');
} finally {
  await browser?.close();
  await fixture.stop();
}
