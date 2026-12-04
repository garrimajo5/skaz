import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFileSync,mkdirSync,writeFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
const [playwrightPackage,report,screenshots,...extra] = process.argv.slice(2);
if(!playwrightPackage||!report||!screenshots||extra.length)throw new Error(
  'Usage: node scripts/art-book-pagination-review.mjs ABSOLUTE_PLAYWRIGHT_PACKAGE_JSON REPORT_JSON SCREENSHOT_DIR');
const repo=fileURLToPath(new URL('../',import.meta.url));
const mod=path=>import(pathToFileURL(join(repo,path)));
const {openStore}=await mod('server/store.mjs');
const {createApp}=await mod('server/app.mjs');
const {createArtLibrary}=await mod('server/art-library.mjs');
const require=createRequire(resolve(playwrightPackage));
const {chromium}=require('playwright');
const origin='http://127.0.0.1:4337';
const library=createArtLibrary(JSON.parse(readFileSync(join(repo,'catalog/art-manifest.json'),'utf8')),{base:repo});
const arts=library.index();
const thumbs=new Map(arts.entries.map(art=>[art.id,art.files.thumbnail.url]));
const roles=new Map(arts.entries.flatMap(art=>Object.entries(art.files).map(([role, file])=>[file.url,{id:art.id,role}])));
const store=openStore(':memory:');
const seeded=store.read();
store.createCampaign({mutationId:randomUUID(),expectedRevision:seeded.revision,state:{...seeded.state,profile:{name:'Мирен Таль',campaign:'Янтарная бухта',tagline:''}}});
const command=fields=>{
  const {revision,context}=store.read();
  return {mutationId:randomUUID(),expectedRevision:revision,characterId:context.characterId,...fields};
};
store.saveCharacterSheet(command({sheet:{ruleset:'5e-2014',ancestry:'Человек',className:'Волшебник',subclass:'Школа Вызова',level:6,counters:[]}}));
store.catalog.installBundled({version:store.catalog.previewBundled().version});
const entries=store.catalog.search(new URLSearchParams({kind:'spell',limit:'29'})).entries;
for(const entry of entries)store.setSpell(command({catalogId:entry.id,status:'prepared'}));
assert.equal(entries.length,29);
assert.ok(entries.every(entry=>thumbs.has(entry.id)));
const ordered=entries.sort((a,b)=>a.spell.level-b.spell.level||a.name.ru.localeCompare(b.name.ru,'ru'));
const firstIds=ordered.slice(0,12).map(entry=>entry.id);
const secondIds=ordered.slice(12,24).map(entry=>entry.id);
const disputed=ordered[12];
const targetPath=thumbs.get(disputed.id);
const revision=store.read().revision;
const server=createApp(store,{artLibrary:library});
const profiles=[[1512,982,'polar',0],[1180,820,'coal',0],[820,1180,'atlas',0],[390,844,'atlas',0],[320,568,'coal',24],[700,212,'polar',24]];
const result=[];
const slot=(page,id)=>page.locator('#personal-spell-results [data-skaz-art="'+id+'"][data-art-role="thumbnail"]');
const size=node=>node.evaluate(el=>{const r=el.getBoundingClientRect();return [Math.round(r.width),Math.round(r.height)];});
async function decode(node){
  const img=node.locator('img');
  await img.waitFor();
  assert.ok(await img.evaluate(img=>img.decode().then(()=>img.naturalWidth>0)));
}
const pager=page=>page.locator('#personal-spell-results .map-pagination span').textContent();
let normal,large;
try{
  mkdirSync(screenshots,{recursive:true});
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(4337,'127.0.0.1',resolve)});
  normal=await chromium.launch({channel:'msedge'});
  large=await chromium.launch({channel:'msedge',args:['--blink-settings=minimumFontSize=24']});
  for(const [width,height,theme,font] of profiles){
    const page=await (font?large:normal).newPage({viewport:{width,height},hasTouch:width<1000});
    page.setDefaultTimeout(7500);
    let failTarget=true,failureCount=0,targetedBytes=0;
    const requests=[],pending=new Set();
    let changed=performance.now();
    const record=request=>{
      const path=new URL(request.url()).pathname;
      if(!roles.has(path))return;
      requests.push(path);pending.add(request);changed=performance.now();
    };
    const settle=request=>{if(pending.delete(request))changed=performance.now();};
    const quiet=async()=>{
      const limit=performance.now()+7500;
      while(pending.size||performance.now()-changed<220){
        assert.ok(performance.now()<limit,'Image requests did not settle');
        await new Promise(resolve=>setTimeout(resolve,20));
      }
    };
    page.on('request',record);page.on('requestfinished',settle);page.on('requestfailed',settle);
    try{
      await page.addInitScript(theme=>localStorage.setItem('skaz-theme',theme),theme);
      await page.route(origin+'/art/common/*.png',async route=>{
        const path=new URL(route.request().url()).pathname;
        if(path===targetPath&&failTarget){
          failureCount++;
          return route.fulfill({status:404,contentType:'text/plain',body:'synthetic missing thumbnail'});
        }
        const response=await route.fetch();
        if(path===targetPath)targetedBytes+=(await response.body()).length;
        return route.fulfill({response});
      });
      await page.goto(origin+'/?qa=skaz-book-pagination-art-34#spells');
      const first=slot(page,firstIds[0]);
      await first.scrollIntoViewIfNeeded();
      await decode(first);
      assert.equal(await pager(page),'1–12 из 29');
      await quiet();
      const cold=Array.from(new Set(requests));
      assert.ok(cold.length>0&&cold.length<12);
      assert.ok(cold.every(path=>roles.get(path).role==='thumbnail'&&firstIds.includes(roles.get(path).id)));
      for(const id of firstIds){const node=slot(page,id);await node.scrollIntoViewIfNeeded();await decode(node);}
      await quiet();
      assert.equal(new Set(requests).size,firstIds.length);
      assert.equal(requests.length,firstIds.length);
      const next=page.locator('#personal-spell-next');
      await next.focus();
      await page.keyboard.press('Enter');
      assert.equal(await pager(page),'13–24 из 29');
      const affected=slot(page,disputed.id);
      await affected.evaluate(node=>node.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'}));
      const deadline=performance.now()+7500;
      while(failureCount===0&&performance.now()<deadline)await new Promise(resolve=>setTimeout(resolve,25));
      if(!failureCount){
        console.log(JSON.stringify({width,height,theme,font,failureCount,lastThumbs:requests.slice(-12).map(path=>roles.get(path)),target:disputed.id,rect:await affected.boundingBox()}));
        await page.screenshot({path:join(screenshots,'target-unavailable.png')});
      }
      await quiet();
      assert.equal(failureCount,1);
      const layout=await size(affected);
      assert.ok(layout[0]>0 && layout[1]>0);
      assert.equal(await affected.locator('img').count(),0);
      assert.equal(await affected.locator('.skaz-art-fallback').isVisible(),true);
      assert.ok(requests.every(path=>roles.get(path).role==='thumbnail'));
      const card=page.locator('button[data-personal-spell="'+disputed.id+'"]');
      await card.focus();
      await page.keyboard.press('Enter');
      const dialog=page.locator('#dialog');
      await dialog.waitFor();
      assert.ok((await dialog.innerText()).includes(disputed.name.ru));
      assert.ok(disputed.text);
      assert.equal(await dialog.locator('.session-text').textContent(),disputed.text);
      await decode(dialog.locator('[data-art-role=card]'));
      await page.keyboard.press('Escape');
      await dialog.waitFor({state:'hidden'});
      assert.equal(await card.evaluate(node=>document.activeElement===node),true);
      if(width===390)await page.screenshot({path:join(screenshots,'thumbnail-404.png')});

      failTarget=false;
      await page.evaluate(()=>window.dispatchEvent(new Event('online')));
      await decode(affected);
      assert.deepEqual(await size(affected),layout);
      if(width===390)await page.screenshot({path:join(screenshots,'thumbnail-restored.png')});
      await quiet();
      const prev=page.locator('#personal-spell-prev');
      await prev.focus();
      await quiet();
      const countsBeforeBack=requests.filter(path=>firstIds.includes(roles.get(path).id)).length;
      const pngBeforeBack=requests.length;
      await page.context().setOffline(true);
      await page.waitForFunction(()=>!navigator.onLine);
      await page.keyboard.press('Enter');
      assert.equal(await pager(page),'1–12 из 29');
      for(const id of firstIds){const node=slot(page,id);await node.scrollIntoViewIfNeeded();await decode(node);}
      await quiet();
      const countsAfterBack=requests.filter(path=>firstIds.includes(roles.get(path).id)).length;
      assert.equal(countsAfterBack,countsBeforeBack);
      assert.equal(requests.length,pngBeforeBack);
      assert.equal(requests.filter(path=>path===targetPath).length,2);
      assert.ok(targetedBytes>0&&targetedBytes<=32768);
      const cardImages=requests.filter(path=>roles.get(path).role==='card');
      assert.deepEqual(cardImages.map(path=>roles.get(path).id),[disputed.id]);
      assert.ok(requests.every(path=>[...firstIds,...secondIds].includes(roles.get(path).id)));
      assert.equal(store.read().revision,revision);
      const cache=await page.evaluate(()=>SkazArt.cacheStats());
      assert.ok(cache.bytes<=2*1024*1024);
      result.push({width,height,theme,font,coldThumbnails:cold.length,firstPageThumbnails:countsBeforeBack,extraPngOffline:requests.length-pngBeforeBack,recoveryRequests:2,recoveredBytes:targetedBytes,imageBounds:layout,cache});
      console.log(JSON.stringify(result.at(-1)));
    }finally{
      await page.context().setOffline(false).catch(()=>{});
      await page.close();
    }
  }
  writeFileSync(report,JSON.stringify({browser:normal.version(),fixture:'synthetic SQLite :memory:',librarySize:arts.entries.length,results:result},null,2)+'\n');
}finally{
  await normal?.close();
  await large?.close();
  server.closeAllConnections();
  if(server.listening)await new Promise(resolve=>server.close(resolve));
  store.close();
}