import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createArtLibrary} from '../server/art-library.mjs';
import {createArtLoadFixture} from './art-load-fixture.mjs';

const [playwrightPackage,output,...modes] = process.argv.slice(2);
const executablePrefix = '--chromium-executable=';
const executableArgument = modes.find(mode => mode.startsWith(executablePrefix));
const chromiumExecutable = executableArgument?.slice(executablePrefix.length);
const flags = modes.filter(mode => mode !== executableArgument);
if (!playwrightPackage || !output || (executableArgument && !chromiumExecutable)
  || flags.some(mode => !['--constrained','--static-gzip','--startup-only'].includes(mode))
  || new Set(modes).size !== modes.length) {
  throw new Error('Usage: node scripts/art-delivery-review.mjs ABSOLUTE_PLAYWRIGHT_PACKAGE_JSON REPORT_JSON [--constrained] [--static-gzip] [--startup-only] [--chromium-executable=PATH]');
}
const startupOnly = flags.includes('--startup-only');
const staticGzip=modes.includes('--static-gzip');
const network = modes.includes('--constrained') ? {
  offline:false,latency:150,downloadThroughput:112500,uploadThroughput:50000,
} : null;
const timeoutMs = network ? 45000 : 7500;
const artQuietMs = network ? 450 : 150;
const repeats = network ? 2 : 3;
const {chromium} = createRequire(resolve(playwrightPackage))('playwright');
const base = fileURLToPath(new URL('../', import.meta.url));
const origin = 'http://127.0.0.1:4337';
const manifest = JSON.parse(readFileSync(new URL('../catalog/art-manifest.json', import.meta.url)));
const library = createArtLibrary(manifest, {base});
const index = library.index();
const artByUrl = new Map(index.entries.flatMap(entry => Object.entries(entry.files)
  .map(([role, file]) => [file.url, {id:entry.id,role}])));
const {server,snapshot} = createArtLoadFixture({artLibrary:library,staticGzip});
const artResponses = [];
server.on('request', (request,response) => {
  const path = new URL(request.url,origin).pathname;
  if (artByUrl.has(path)) response.once('finish',()=>artResponses.push({path,status:response.statusCode}));
});
const environments = [[1180,820,'polar'],[820,1180,'atlas'],[390,844,'coal']];
const targets = ['merfolk','werewolf','half-red-dragon-veteran'].map(slug => 'srd51:2014:monster:' + slug);
const targetNames = {
  'srd51:2014:monster:merfolk':'Мерфолк',
  'srd51:2014:monster:werewolf':'Вервольф',
  'srd51:2014:monster:half-red-dragon-veteran':'Красный полудракон-ветеран',
};
const results = [];

function delta(before,after,group) {
  const prior = group ? before.groups[group] : before;
  const next = group ? after.groups[group] : after;
  return {requests:next.requests-prior.requests,bytes:next.bodyBytes-prior.bodyBytes};
}

function artSlot(page,id,role='thumbnail') {
  return page.locator('[data-skaz-art="'+id+'"][data-art-role="'+role+'"]').first();
}

async function decoded(slot) {
  await slot.scrollIntoViewIfNeeded();
  const image = slot.locator('img');
  await image.waitFor();
  return image.evaluate(async el => {
    await el.decode();
    return {width:el.naturalWidth,height:el.naturalHeight,alt:el.alt};
  });
}

async function search(page,id,{chooseCategory=false}={}) {
  const form = page.locator('#catalog-search');
  const query = form.locator('input[name=q]');
  await query.fill(targetNames[id]);
  const start = performance.now();
  if (chooseCategory) await page.locator('[data-catalog-kind=monster]').click();
  else await form.getByRole('button',{name:'Найти',exact:true}).click();
  const tile = page.getByRole('button',{name:'Открыть: '+targetNames[id],exact:true});
  await tile.waitFor();
  assert.ok(await tile.isEnabled());
  const readyMs = Math.round(performance.now()-start);
  const placeholder = await tile.boundingBox();
  const image = await decoded(tile.locator('[data-art-role=thumbnail]'));
  const painted = await tile.boundingBox();
  const sizeChange = Math.max(Math.abs(placeholder.width-painted.width),Math.abs(placeholder.height-painted.height));
  if (network) assert.ok(sizeChange<=1,'Decoded art should keep the card size');
  return {tile,image,readyMs,sizeChange,visibleDecodedMs:Math.round(performance.now()-start)};
}

async function inspectCard(page,id,tile) {
  const start = performance.now();
  await tile.click();
  const dialog = page.locator('dialog[open]');
  const slot = dialog.locator('[data-skaz-art="'+id+'"][data-art-role=card]');
  const image = await decoded(slot);
  const visibleDecodedMs = Math.round(performance.now()-start);
  await page.keyboard.press('Escape');
  assert.equal(await tile.evaluate(el => document.activeElement===el),true);
  return {image,visibleDecodedMs};
}

async function measure(browser,width,height,theme,repeat) {
  library.clear();
  const page = await browser.newPage({viewport:{width,height},hasTouch:width<900});
  page.setDefaultTimeout(timeoutMs);
  const cachePaths = new Set();
  const artRequests = [];
  const pending = new Set();
  let lastArtChange = performance.now();
  page.on('request', request => {
    const path = new URL(request.url()).pathname;
    if (!artByUrl.has(path)) return;
    artRequests.push(path);
    pending.add(request);
    lastArtChange = performance.now();
  });
  const settleRequest = request => {
    if (pending.delete(request)) lastArtChange = performance.now();
  };
  page.on('requestfinished', settleRequest);
  page.on('requestfailed', settleRequest);
  const settleArt = async () => {
    const deadline = performance.now() + timeoutMs;
    while (pending.size || performance.now() - lastArtChange < artQuietMs) {
      if (performance.now() > deadline) throw new Error('Art requests did not settle');
      await new Promise(resolve => setTimeout(resolve, 25));
    }
  };
  try {
    if (network) {
      const session = await page.context().newCDPSession(page);
      await session.send('Network.emulateNetworkConditions',network);
    }
    await page.addInitScript(value => localStorage.setItem('skaz-theme',value),theme);
    page.on('response',response => {
      const url = new URL(response.url());
      if (url.pathname.startsWith('/art/')) cachePaths.add(url.pathname);
    });
    const first = snapshot();
    const startupClock = performance.now();
    const indexResponse = page.waitForResponse(response => new URL(response.url()).pathname==='/api/art');
    const navigation=page.goto(origin+'/?qa=skaz-art-delivery-39#play');
    const action=page.locator('[data-play-read="spell"][data-id="srd51:2014:spell:fireball"]:enabled');
    const actionReady=action.waitFor().then(()=>Math.round(performance.now()-startupClock));
    const [firstActionMs]=await Promise.all([actionReady,navigation]);
    await Promise.all(['srd51:2014:spell:fireball','srd51:2014:item:potion-of-healing']
      .map(id => decoded(artSlot(page,id))));
    const startupMs = Math.round(performance.now()-startupClock);
    await page.waitForLoadState('networkidle');
    await settleArt();
    const firstEnd = snapshot();
    const indexHeaders = (await indexResponse).headers();
    const assets=await page.evaluate(()=>performance.getEntriesByType('resource').filter(entry=>
      /^\/[a-z0-9-]+\.(js|css)$/.test(new URL(entry.name).pathname)).reduce((total,entry)=>({
        count:total.count+1,encoded:total.encoded+entry.encodedBodySize,decoded:total.decoded+entry.decodedBodySize,
      }),{count:0,encoded:0,decoded:0}));
    assert.ok(assets.count>0&&assets.encoded>0);
    if(staticGzip)assert.ok(assets.encoded<assets.decoded,'Browser must receive compressed static bytes');
    else assert.equal(assets.encoded,assets.decoded);
    const startup = {firstActionMs,visibleDecodedMs:startupMs,assets,all:delta(first,firstEnd),art:delta(first,firstEnd,'art'),
      index:{encoding:indexHeaders['content-encoding'] ?? 'identity',bytes:Number(indexHeaders['content-length'])}};
    assert.equal(startup.art.requests,2);
    assert.ok(startup.art.bytes<2*32768);
    assert.equal(cachePaths.size,2);

    if (startupOnly) {
      results.push({width,height,theme,repeat,startup});
      console.log(width+'×'+height, theme, repeat, firstActionMs, startupMs, assets.encoded);
      return;
    }

    await page.evaluate(() => {location.hash='library';});
    await page.locator('#catalog-search').waitFor();
    await page.waitForLoadState('networkidle');
    await settleArt();
    const cold = [];
    for (const id of targets) {
      const entry = index.entries.find(row => row.id===id);
      assert.ok(entry);
      const before = snapshot();
      const cursor = artRequests.length;
      const {tile,image,visibleDecodedMs,readyMs,sizeChange} = await search(page,id,{chooseCategory:cold.length===0});
      await settleArt();
      const afterSearch = snapshot();
      const searchPaths = artRequests.slice(cursor);
      assert.deepEqual(searchPaths,[entry.files.thumbnail.url]);
      assert.ok(cachePaths.has(entry.files.thumbnail.url));
      assert.equal(cachePaths.has(entry.files.card.url),false);
      const thumb = delta(before,afterSearch,'art');
      const card = await inspectCard(page,id,tile);
      await settleArt();
      const afterCard = snapshot();
      const large = delta(afterSearch,afterCard,'art');
      assert.deepEqual(image,{width:entry.files.thumbnail.width,height:entry.files.thumbnail.height,alt:''});
      assert.deepEqual(card.image,{width:entry.files.card.width,height:entry.files.card.height,alt:''});
      assert.equal(thumb.requests,searchPaths.length);
      assert.equal(thumb.requests,1);
      assert.ok(thumb.bytes>0&&thumb.bytes<=32768);
      assert.equal(large.requests,1);
      assert.ok(large.bytes>0&&large.bytes<=393216);
      cold.push({id,thumbnail:{...thumb,visibleDecodedMs,readyMs,sizeChange,ids:searchPaths.map(path=>artByUrl.get(path).id)},
        card:{...large,visibleDecodedMs:card.visibleDecodedMs}});
    }

    await page.reload();
    await page.locator('#catalog-search').waitFor();
    await page.waitForLoadState('networkidle');
    await settleArt();
    const warm = [];
    for (const id of targets) {
      const before = snapshot();
      const {tile,visibleDecodedMs} = await search(page,id,{chooseCategory:warm.length===0});
      await settleArt();
      const afterSearch = snapshot(), responseCursor = artResponses.length;
      const {visibleDecodedMs:cardMs} = await inspectCard(page,id,tile);
      await settleArt();
      const afterCard = snapshot();
      const thumb = delta(before,afterSearch,'art');
      const large = delta(afterSearch,afterCard,'art');
      assert.deepEqual(thumb,{requests:0,bytes:0});
      assert.ok(large.requests<=1 && large.bytes===0);
      const statuses = artResponses.slice(responseCursor).map(result=>result.status);
      assert.deepEqual(statuses,large.requests ? [304] : []);
      warm.push({id,thumbnail:{...thumb,visibleDecodedMs},card:{...large,statuses,visibleDecodedMs:cardMs}});
    }
    const browseStart = snapshot(), browseCursor = artRequests.length;
    await page.locator('#catalog-search input[name=q]').fill('');
    const listed = page.waitForResponse(response => {
      const url = new URL(response.url());
      return url.pathname==='/api/catalog' && url.searchParams.get('kind')==='monster' && !url.searchParams.get('q');
    });
    await page.locator('[data-catalog-kind=monster]').click();
    assert.equal((await listed).status(),200);
    await decoded(page.locator('#catalog-results [data-art-role=thumbnail]').first());
    await settleArt();
    const browsePaths = artRequests.slice(browseCursor);
    assert.ok(browsePaths.every(path => artByUrl.get(path).role==='thumbnail'));
    const browse = {...delta(browseStart,snapshot(),'art'),ids:browsePaths.map(path=>artByUrl.get(path).id)};
    assert.ok(browse.requests>0&&browse.requests<=20&&browse.bytes<=browse.requests*32768);

    const cached = await page.evaluate(async () => {
      const cache = await caches.open('skaz-art-thumbnails-v1:local');
      const keys = (await cache.keys()).filter(key => new URL(key.url).pathname !== '/art/common/.cache-generation');
      const bytes = await Promise.all(keys.map(async key => (await (await cache.match(key)).arrayBuffer()).byteLength));
      return {files:keys.length,bytes:bytes.reduce((a,b)=>a+b,0)};
    });
    assert.ok(cached.files>=targets.length+2&&cached.files<=128);
    assert.ok(cached.bytes>0&&cached.bytes<=2*1024*1024);
    assert.ok(library.stats().bytes<=library.stats().limit);
    const result={width,height,theme,repeat,startup,cold,warm,browse,cached,serverCache:library.stats()};
    results.push(result);
    console.log(width+'×'+height,theme,repeat,startup.art.bytes,cold.map(x=>x.card.bytes),cached.files);
  } finally { await page.close(); }
}

let browser;
try {
  await new Promise((resolveListen,reject) => {
    server.once('error',reject);server.listen(4337,'127.0.0.1',resolveListen);
  });
  browser = await chromium.launch(chromiumExecutable ? {
    executablePath:resolve(chromiumExecutable),
    chromiumSandbox:true,
    args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
  } : {channel:'msedge'});
  for (const [width,height,theme] of environments) {
    for (let repeat=1;repeat<=repeats;repeat++) await measure(browser,width,height,theme,repeat);
  }
  writeFileSync(output,JSON.stringify({browser:browser.version(),fixture:'synthetic SQLite :memory:',
    librarySize:index.entries.length,origin,network,staticGzip,...(startupOnly?{startupOnly}:{}),units:{bytes:'HTTP response bodies',time:'ms'},results},null,2)+'\n');
} finally {
  await browser?.close();
  server.closeAllConnections();
  await new Promise(resolveClose=>server.close(resolveClose));
}
