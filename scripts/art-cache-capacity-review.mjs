import assert from 'node:assert/strict';
import {readFileSync, writeFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createArtLibrary} from '../server/art-library.mjs';
import {createArtLoadFixture} from './art-load-fixture.mjs';

const [playwrightPackage, output, chromiumExecutable] = process.argv.slice(2);
if (!playwrightPackage || !output || process.argv.length > 5) {
  throw new Error('Usage: node scripts/art-cache-capacity-review.mjs ABSOLUTE_PLAYWRIGHT_PACKAGE_JSON REPORT_JSON [CHROMIUM_EXECUTABLE]');
}

const {chromium} = createRequire(resolve(playwrightPackage))('playwright');
const origin = 'http://127.0.0.1:4337';
const pageUrl = origin + '/qa-thumbnail-cache';
const cacheName = 'skaz-art-thumbnails-v1:local';
const byteLimit = 2 * 1024 * 1024;
const fileLimit = 128;
const base = fileURLToPath(new URL('../', import.meta.url));
const manifest = JSON.parse(readFileSync(new URL('../catalog/art-manifest.json', import.meta.url)));
const library = createArtLibrary(manifest, {base});
const entries = library.index().entries;
const thumbnails = new Map();
for (const {id, files: {thumbnail: {url, width, height}}} of entries) {
  if (thumbnails.has(url)) continue;
  const bytes = library.read(url)?.bytes.length;
  assert.ok(bytes > 0 && bytes <= 32768, 'Expected a valid delivered thumbnail for ' + id);
  thumbnails.set(url, {id, kind:id.split(':')[2], url, width, height, bytes});
}

const sizeOrder = [...thumbnails.values()].sort((a,b) => a.bytes - b.bytes || a.id.localeCompare(b.id,'en'));
const small = sizeOrder.slice(0, fileLimit + 1);
const large = sizeOrder.slice().reverse();
const sizeOf = rows => rows.reduce((sum,row) => sum + row.bytes, 0);
assert.equal(small.length, fileLimit + 1);
assert.ok(sizeOf(small) < byteLimit, 'The file-count case must fit below the byte limit even with its newest image');
let firstOverByteLimit = 0;
while (firstOverByteLimit < large.length && sizeOf(large.slice(0, firstOverByteLimit + 1)) <= byteLimit) {
  firstOverByteLimit++;
}
assert.ok(firstOverByteLimit >= 3 && firstOverByteLimit + 1 < fileLimit,
  'The byte-limit case must run out of bytes before the file limit');

const {server} = createArtLoadFixture({artLibrary:library});
const html = '<!doctype html><meta charset="utf-8"><title>Измерение миниатюр</title>' +
  '<link rel="stylesheet" href="/quick.css"><main id="qa-thumbnail"></main>' +
  '<script src="/browser-compat.js"></script><script src="/art-cache.js"></script><script src="/art.js"></script>';

async function cacheState(page) {
  const stats = await page.evaluate(() => SkazArt.cacheStats());
  const keys = await page.evaluate(name => navigator.locks.request(name, async () =>
    (await (await caches.open(name)).keys()).map(key => new URL(key.url).pathname)
      .filter(path => path !== '/art/common/.cache-generation')), cacheName);
  return {...stats, keys};
}

function expectCache(state, rows, label) {
  assert.deepEqual(state, {
    files:rows.length, bytes:sizeOf(rows), limit:byteLimit, maxFiles:fileLimit, keys:rows.map(row => row.url),
  }, label);
}

async function render(page, art) {
  await page.bringToFront();
  await page.evaluate(({id, kind}) => {
    document.getElementById('qa-thumbnail').innerHTML = SkazArt.markup({id, kind});
  }, art);
  const image = page.locator('#qa-thumbnail .skaz-art-loaded img');
  await image.waitFor({state:'attached'});
  assert.deepEqual(await image.evaluate(async element => {
    await element.decode();
    return {width:element.naturalWidth, height:element.naturalHeight, alt:element.alt, blob:element.src.startsWith('blob:')};
  }), {width:art.width, height:art.height, alt:'', blob:true}, art.id);
}

async function measure(browser, {limit, feed, viewport}) {
  const context = await browser.newContext({viewport, hasTouch:true});
  const requests = [];
  context.on('request', request => {
    const path = new URL(request.url()).pathname;
    if (thumbnails.has(path)) requests.push(path);
  });
  const imageRequests = async (label, expected, operation) => {
    const start = requests.length;
    await operation();
    assert.deepEqual(requests.slice(start), expected.map(art => art.url), label);
    return requests.length - start;
  };

  try {
    await context.route(pageUrl, route => route.fulfill({contentType:'text/html; charset=utf-8', body:html}));
    const first = await context.newPage();
    const second = await context.newPage();
    await Promise.all([first.goto(pageUrl), second.goto(pageUrl)]);
    first.setDefaultTimeout(7500);
    second.setDefaultTimeout(7500);

    const full = feed.slice(0,-1);
    const newest = feed.at(-1);
    const recentlyViewed = full[0];
    const coldFillRequests = await imageRequests('Cold population', full, async () => {
      for (const art of full) await render(first, art);
    });
    const before = await cacheState(first);
    expectCache(before, full, 'Initial population');
    const warmOtherTabRequests = await imageRequests('Warm cross-tab read', [], () => render(second, recentlyViewed));
    const promoted = [...full.slice(1), recentlyViewed];
    expectCache(await cacheState(first), promoted, 'Warm read promotes the first thumbnail');

    const expected = [...promoted];
    const evicted = [];
    while (expected.length >= fileLimit || sizeOf(expected) + newest.bytes > byteLimit) evicted.push(expected.shift());
    assert.ok(evicted.length && !evicted.includes(recentlyViewed), 'Oldest rows must be evicted first');
    expected.push(newest);
    const overflowRequests = await imageRequests('Load after capacity is reached', [newest], () => render(first, newest));
    const after = await cacheState(second);
    expectCache(after, expected, 'Capacity and eviction order after inserting a new image');

    // Keep the second tab's loaded index, but replace its DOM node and force
    // the real loader to decode the image again from CacheStorage.
    await context.setOffline(true);
    assert.equal(await second.evaluate(() => navigator.onLine), false);
    const offlineRequests = await imageRequests('Offline warm decoding', [], () => render(second, recentlyViewed));
    await context.setOffline(false);
    const accessed = [...expected.filter(art => art !== recentlyViewed), recentlyViewed];
    expectCache(await cacheState(second), accessed, 'Offline read promotes the same stored image');

    const reloaded = evicted[0];
    const reloadRequests = await imageRequests('Evicted thumbnail must go back to the server', [reloaded], () => render(first, reloaded));
    const expectedAfterReload = [...accessed];
    while (expectedAfterReload.length >= fileLimit || sizeOf(expectedAfterReload) + reloaded.bytes > byteLimit) expectedAfterReload.shift();
    expectedAfterReload.push(reloaded);
    expectCache(await cacheState(first), expectedAfterReload, 'Evicted image was inserted again');

    assert.equal(await second.evaluate(() => SkazArt.clearCache()), true);
    assert.equal(await first.evaluate(async name => (await caches.keys()).includes(name), cacheName), false);
    const afterClearRequests = await imageRequests('Other tab cannot reuse cleared storage', [recentlyViewed],
      () => render(first, recentlyViewed));
    expectCache(await cacheState(first), [recentlyViewed], 'A fresh entry after explicit clear');

    return {
      limit, viewport, coldFillRequests,
      before:{files:before.files, bytes:before.bytes},
      withoutEviction:{files:feed.length, bytes:sizeOf(feed)},
      after:{files:after.files, bytes:after.bytes},
      evicted:evicted.map(art => art.id), retained:recentlyViewed.id,
      requests:{warmOtherTab:warmOtherTabRequests, overflow:overflowRequests, offline:offlineRequests,
        reload:reloadRequests, afterClear:afterClearRequests},
    };
  } finally {
    await context.close();
  }
}

let browser;
try {
  await new Promise((resolveListen,rejectListen) => {
    server.once('error', rejectListen);
    server.listen(4337,'127.0.0.1', resolveListen);
  });
  browser = await chromium.launch(chromiumExecutable ? {
    executablePath:resolve(chromiumExecutable),
    chromiumSandbox:true,
    args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
  } : {channel:'msedge'});
  const results = [];
  for (const scenario of [
    {limit:'files', feed:small, viewport:{width:390,height:844}},
    {limit:'bytes', feed:large.slice(0,firstOverByteLimit + 1), viewport:{width:820,height:1180}},
  ]) {
    results.push(await measure(browser,scenario));
  }
  writeFileSync(output, JSON.stringify({
    browser:browser.version(), node:process.version, zlib:process.versions.zlib, accepted:entries.length, results,
  }, null, 2) + '\n');
} finally {
  try {
    if (browser) await browser.close();
  } finally {
    if (server.listening) {
      server.closeAllConnections();
      await new Promise((resolveClose,rejectClose) => server.close(error => error ? rejectClose(error) : resolveClose()));
    }
  }
}
