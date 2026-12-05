import {createRequire} from 'node:module';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {join,resolve} from 'node:path';
import assert from 'node:assert/strict';

import {createApp} from '../server/app.mjs';
import {openStore} from '../server/store.mjs';
import {bundledCatalog} from '../server/bundled-catalog.mjs';
import {validateCatalog,isKnownBundledUpgrade} from '../server/catalog.mjs';

const [playwrightPackage,out] = process.argv.slice(2);
if (!playwrightPackage || !out || process.argv.length !== 4) {
  throw new Error('Usage: node scripts/review-published-catalog-install.mjs ABSOLUTE_PLAYWRIGHT_PACKAGE_JSON REPORT_DIR');
}
const {chromium} = createRequire(resolve(playwrightPackage))('playwright');
const proof = JSON.parse(readFileSync(new URL('../docs/design/qa/published-nonspells-77/backup-evidence.json',import.meta.url)));
const repo = fileURLToPath(new URL('../',import.meta.url));
const previousBundle = execFileSync('git',['show','572fc0efee6a58a547ed12f3a6ec632cbd36af6b'],{cwd:repo,encoding:'utf8'});
const older = JSON.parse(previousBundle).entries.find(card => card.id==='srd51:2014:spell:counterspell');
assert.ok(older,'Known previous card is absent');
const {bundle,version,upgrades} = bundledCatalog();
assert.equal(proof.version,version);
const current = validateCatalog(bundle);
const missing = new Set(proof.differences.filter(difference => difference.status === 'missing').map(difference => difference.id));
assert.equal(missing.size,344);
const counterspell = 'srd51:2014:spell:counterspell';
const oldCard = validateCatalog({schemaVersion:1,entries:[older]})[0];
assert.ok(isKnownBundledUpgrade(oldCard,current.find(card => card.id===counterspell),upgrades));
const initial = current.filter(card => !missing.has(card.id)).map(card => card.id===counterspell ? oldCard : card);
assert.equal(initial.length,633);
const origin='http://127.0.0.1:4337';
const profiles=[{width:390,height:844,theme:'coal'},{width:820,height:1180,theme:'atlas'},{width:1512,height:982,theme:'polar'}];

const catalogSearch = (kind,q) => fetch(origin+'/api/catalog?'+new URLSearchParams({kind,q})).then(response => response.json());

async function run(browser,{width,height,theme}){
  const store=openStore(':memory:');
  const prepared=store.catalog.importEntries({schemaVersion:1,entries:initial},{apply:true});
  assert.equal(prepared.total,633);
  const initialGame=store.read();
  store.setSpell({expectedRevision:initialGame.revision,mutationId:randomUUID(),
    characterId:initialGame.context.characterId,catalogId:counterspell,status:'prepared'});
  const before=store.read();
  const spellbookBefore=store.spellbook();
  assert.ok(spellbookBefore.entries.some(entry => entry.catalogId===counterspell && entry.status==='prepared'));
  const server=createApp(store);
  let page;
  try {
    await new Promise((ok,fail)=>{
      server.once('error',fail);
      server.listen(4337,'127.0.0.1',ok);
    });
    page=await browser.newPage({viewport:{width,height},hasTouch:width<900});
    page.setDefaultTimeout(7500);
    await page.addInitScript(theme=>localStorage.setItem('skaz-theme',theme),theme);
    await page.goto(origin+'/#library');
    const panel=page.locator('#catalog-about-panel');
    if(!await panel.isVisible())await page.locator('[data-catalog-disclosure=about]').click();
    const bundled=page.locator('#catalog-bundled');
    await bundled.click();
    const install=page.locator('#install-bundled');
    await install.waitFor();
    const dialog=page.locator('#bundled-catalog');
    assert.match(await dialog.innerText(),/Добавится: 344\. Обновится: 1\. Уже совпадает: 632/);
    assert.match(await dialog.innerText(),/Контрзаклинание/);
    assert.equal((await catalogSearch('monster','Ice Mephit')).total,0);
    if(width===390)await page.screenshot({path:join(out,'phone-preview.png'),scale:'css'});
    const installed=page.waitForResponse(response=>response.url().endsWith('/api/catalog/bundled')&&response.request().method()==='POST');
    await install.click();
    const response=await installed;
    assert.equal(response.status(),200);
    const result=await response.json();
    assert.deepEqual({added:result.added,updated:result.updated,total:result.total},{added:344,updated:1,total:977});
    await page.locator('#bundled-done').waitFor();
    assert.match(await dialog.innerText(),/Добавлено: 344\. Обновлено: 1/);
    if(width===390)await page.screenshot({path:join(out,'phone-installed.png'),scale:'css'});
    await page.locator('#bundled-done').click();
    if(!await panel.isVisible())await page.locator('[data-catalog-disclosure=about]').click();
    await bundled.click();
    await install.waitFor();
    assert.equal(await install.isDisabled(),true);
    assert.match(await dialog.innerText(),/Добавится: 0\. Обновится: 0\. Уже совпадает: 977/);
    const after=store.read();
    assert.equal(after.revision,before.revision);
    assert.deepEqual(after.state,before.state);
    assert.deepEqual(after.context,before.context);
    const spellbookAfter=store.spellbook();
    assert.deepEqual(spellbookAfter.entries,spellbookBefore.entries);
    for(const [kind,q,id] of [
      ['monster','Ice Mephit','srd51:2014:monster:ice-mephit'],
      ['item','Ring of Evasion','srd51:2014:item:ring-of-evasion'],
    ]){
      assert.ok((await catalogSearch(kind,q)).entries.some(item=>item.id===id));
    }
    return {width,height,theme,added:result.added,updated:result.updated,total:result.total,
      revisionUnchanged:true,bookUnchanged:true,repeatDisabled:true};
  }finally{
    await page?.close();
    if(server.listening){server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
    store.close();
  }
}

mkdirSync(out,{recursive:true});
const browser=await chromium.launch({channel:'msedge'});
try{
  const results=[];
  for(const entry of profiles)results.push(await run(browser,entry));
  writeFileSync(join(out,'edge.json'),JSON.stringify({browser:browser.version(),results},null,2)+'\n');
}finally{await browser.close();}
