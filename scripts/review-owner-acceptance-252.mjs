import {createRequire} from 'node:module';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {join,resolve} from 'node:path';
import assert from 'node:assert/strict';

import {createFieldFixture} from './field-fixture.mjs';
import {openStore} from '../server/store.mjs';
import {createApp} from '../server/app.mjs';
import {createArtLibrary} from '../server/art-library.mjs';

const [playwrightPackage,out] = process.argv.slice(2);
if (!playwrightPackage || !out || process.argv.length !== 4) {
  throw new Error('Usage: node scripts/review-owner-acceptance-252.mjs ABSOLUTE_PLAYWRIGHT_PACKAGE_JSON REPORT_DIR');
}
const {chromium}=createRequire(resolve(playwrightPackage))('playwright');
const repo=fileURLToPath(new URL('../',import.meta.url));
const manifest=JSON.parse(readFileSync(join(repo,'catalog','art-manifest.json')));
const artLibrary=createArtLibrary(manifest,{base:repo});
const source=createFieldFixture();
const exported=source.exportActive(15);
source.close();
const origin='http://127.0.0.1:4337';
const profiles=[
 {width:1512,height:982,theme:'polar',capture:['play','hero','inventory','library','campaign']},
 {width:1180,height:820,theme:'coal',capture:['play']},
 {width:820,height:1180,theme:'atlas',capture:['spells']},
 {width:390,height:844,theme:'polar',capture:['play','health']},
];
const routes=['hero','spells','inventory','library','campaign'];
const viewportSizes=profiles.map(({width,height})=>({width,height}));

const ready=page=>page.locator('#sync-status[data-status=ready]').waitFor();
const go=(page,dest)=>page.locator(':is(.sidebar nav,.bottomnav) button[data-page="'+dest+'"]:visible').click();
const frame=page=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
const round=(box)=>box && {
 x:+box.x.toFixed(2),y:+box.y.toFixed(2),width:+box.width.toFixed(2),height:+box.height.toFixed(2),
};

async function geometry(page) {
 const result=await page.evaluate(()=>{
  const rect=selector=>{
    const el=document.querySelector(selector);
    if(!el||!el.getClientRects().length)return null;
    const r=el.getBoundingClientRect();
    return {x:r.x,y:r.y,width:r.width,height:r.height};
  };
  return {sidebar:rect('.sidebar'),heading:rect('.play-heading'),strip:rect('.play-actor-strip'),
    actor:rect('.play-hero-name'),health:rect('#workspace-health'),actions:rect('.play-actions'),
    resources:rect('.play-resources'),economy:rect('.play-turn-card'),
    dock:rect('.bottomnav'),docWidth:document.documentElement.scrollWidth,
    layoutWidth:document.documentElement.clientWidth};
 });
 for(const key of ['sidebar','heading','strip','actor','health','actions','resources','economy','dock'])result[key]=round(result[key]);
 return result;
}

async function screen(page, profile, route) {
 await ready(page);
 await page.evaluate(()=>window.scrollTo(0,0));
 await frame(page);
 const info=await geometry(page);
 assert.ok(info.docWidth<=info.layoutWidth+1,JSON.stringify({profile,route,info}));
 assert.ok(info.strip && info.health && info.actor);
 const name=await page.locator('.play-hero-name strong').first().textContent();
 assert.equal(name,'Тестовый странник');
 const health=await page.locator('#workspace-health').getAttribute('aria-label');
 assert.match(health,/40 из 40/);
 if(profile.capture.includes(route)){
  await page.screenshot({path:join(out,profile.width+'-'+route+'.png'),scale:'css'});
 }
 return {route,...info};
}

async function run(browser,profile) {
 const store=openStore(':memory:',{campaignPeople:true,coinWalletWrites:true});
 const command=fields=>({mutationId:randomUUID(),expectedRevision:store.read().revision,...fields});
 store.importActive(command({destination:'new-campaign',file:exported}));
 store.catalog.installBundled({version:store.catalog.previewBundled().version});
 const before=store.read();
 const server=createApp(store,{artLibrary});
 let page;
 try{
  await new Promise((ok,fail)=>{server.once('error',fail);server.listen(4337,'127.0.0.1',ok)});
  page=await browser.newPage({viewport:{width:profile.width,height:profile.height},hasTouch:profile.width<1000});
  page.setDefaultTimeout(7500);
  await page.addInitScript(theme=>localStorage.setItem('skaz-theme',theme),profile.theme);
  await page.goto(origin+'/#play');
  await ready(page);
  await page.locator('#play-battle-toggle').click();
  assert.equal(await page.locator('#play-round-label').textContent(),'1');
  await page.locator('.play-spell-action').first().waitFor();
  const views=[await screen(page,profile,'play')];
  for(const route of routes){
   if(route==='spells')await page.locator('.profile-sections a[href="#spells"]').click();
   else await go(page,route);
   await page.waitForURL(new RegExp('#'+route+'$'));
   if(route==='inventory')await page.locator('#inventory-page').waitFor();
   if(route==='library')await page.locator('#catalog-search').waitFor();
   if(route==='campaign')await page.locator('.campaign-sections').waitFor();
   const view=await screen(page,profile,route);
   assert.deepEqual(view.strip,views[0].strip,'Shared actor band moved on '+route);
   assert.deepEqual(view.health,views[0].health,'Health control moved on '+route);
   assert.equal(view.resources,null,'Resource panel belongs to Quick Access');
   views.push(view);
  }
  const returnFromCampaign = page.locator('.play-heading [data-campaign-action=return-game]');
  assert.equal(await returnFromCampaign.getAttribute('aria-label'),'Назад');
  await returnFromCampaign.click();
  await page.waitForURL(/#library$/);
  await go(page,'play');
  await page.waitForURL(/#play$/);
  await go(page,'campaign');
  await page.waitForURL(/#campaign$/);
  assert.equal(await returnFromCampaign.getAttribute('aria-label'),'Вернуться в игру');
  await returnFromCampaign.click();
  await page.waitForURL(/#play$/);
  assert.equal(await page.locator('#play-round-label').textContent(),'1');
  if(profile.capture.includes('health')){
   await page.locator('#workspace-health').click();
   await page.locator('dialog[open]').waitFor();
   await page.screenshot({path:join(out,profile.width+'-health.png'),scale:'css'});
   await page.keyboard.press('Escape');
   await page.locator('dialog[open]').waitFor({state:'hidden'});
   assert.equal(await page.locator('#workspace-health').evaluate(el=>el===document.activeElement),true);
  }
  let resize;
  if(profile.width===1512){
   const wide=views[0];
   assert.ok(Math.abs(wide.economy.x-1102)<=2 && Math.abs(wide.economy.y-223)<=2 && wide.economy.width===340);
  }
  if(profile.width===1512){
   await page.evaluate(()=>{window.ownerReviewResources=document.querySelector('#quick-resource-list');});
   resize=[];
   for(const viewport of [viewportSizes[2],viewportSizes[1],viewportSizes[0]]){
    await page.setViewportSize(viewport);
    await frame(page);
    const same=await page.evaluate(()=>window.ownerReviewResources===document.querySelector('#quick-resource-list'));
    assert.equal(same,true);
    assert.equal(await page.locator('#play-round-label').textContent(),'1');
    const info=await geometry(page);
    assert.ok(info.docWidth<=info.layoutWidth+1);
    resize.push({viewport,same,visibleLayoutWidth:info.layoutWidth,documentWidth:info.docWidth});
   }
  }
  assert.equal(store.read().revision,before.revision);
  assert.deepEqual(store.read().context,before.context);
  return {width:profile.width,height:profile.height,theme:profile.theme,views,resize,round:1,contextUnchanged:true};
 } finally {
  await page?.close();
  if(server.listening){server.closeAllConnections();await new Promise(ok=>server.close(ok));}
  store.close();
 }
}

mkdirSync(out,{recursive:true});
const browser=await chromium.launch({channel:'msedge'});
try{
 const results=[];
 for(const profile of profiles)results.push(await run(browser,profile));
 writeFileSync(join(out,'edge.json'),JSON.stringify({browser:browser.version(),results},null,2)+'\n');
}finally{await browser.close();}
