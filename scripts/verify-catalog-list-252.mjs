import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {join} from 'node:path';
import {mkdirSync} from 'node:fs';
import {createFieldFixture} from './field-fixture.mjs';
import {createApp} from '../server/app.mjs';

const [pkg,out,mode]=process.argv.slice(2);
const large=mode==='--large';
if(!pkg||!out)throw Error('Usage: node scripts/verify-catalog-list-252.mjs PLAYWRIGHT_PACKAGE REPORT_DIR [--large]');
const {chromium}=createRequire(pkg)('playwright');
const origin='http://127.0.0.1:4337';
const frame=page=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
mkdirSync(out,{recursive:true});
async function scrollRow(page,rows,out,kind){
 const session=await page.context().newCDPSession(page);
 const inset=(left,right)=>session.send('Emulation.setSafeAreaInsetsOverride',{insets:{left,right,bottom:0,top:0}});
 try{
  for(const [width,height,left,right] of [[390,540,0,0],[320,568,44,0],[568,320,0,44],[744,1133,0,0]]){
   await page.setViewportSize({width,height});
   await inset(left,right);
   const target=rows.nth(1);
   await rows.first().focus();
   await page.keyboard.press('Tab');
   await target.evaluate(el=>scrollBy({top:el.getBoundingClientRect().top-10,behavior:'instant'}));
   await frame(page);
   const state=await target.evaluate(el=>{
    const box=el.getBoundingClientRect(),menu=document.querySelector('#session-menu-trigger').getBoundingClientRect();
    const x=box.left+6,y=box.top+18;
    return {x,y,gap:box.left-menu.right,end:innerWidth-box.right,focus:el.matches(':focus-visible'),
     hit:el.contains(document.elementFromPoint(x,y)),title:el.querySelector('strong').innerText,
     name:el.querySelector('.entry-name').clientWidth,clipped:el.scrollWidth>el.clientWidth+1};
   });
   assert.ok(state.gap>=4&&state.focus&&state.hit&&state.end>=right&&state.name>=120&&!state.clipped,
    JSON.stringify({width,height,left,right,kind,state}));
   if(width===390)await page.screenshot({path:join(out,'list-'+kind+'.png')});
   await page.touchscreen.tap(state.x,state.y);
   const title=page.locator('dialog[open] #catalog-detail-title');
   await title.waitFor();
   assert.ok((await title.innerText()).includes(state.title));
   await page.keyboard.press('Escape');
   await title.waitFor({state:'hidden'});
   assert.ok(await target.evaluate(el=>el===document.activeElement));
  }
 }finally{
  await inset(0,0);
  await session.detach();
 }
}
async function check(browser,theme,kind,search){
 const store=createFieldFixture(),server=createApp(store),before=store.read();
 let page;
 try{
  await new Promise((ok,fail)=>{server.once('error',fail);server.listen(4337,'127.0.0.1',ok)});
  page=await browser.newPage({viewport:{width:700,height:540},hasTouch:true});
  page.setDefaultTimeout(5000);
  await page.addInitScript(t=>localStorage.setItem('skaz-theme',t),theme);
  await page.goto(origin+'/#library');
  await page.locator('[data-catalog-layout="list"]').press('Enter');
  await page.locator('[data-catalog-kind="'+kind+'"]').press('Enter');
  if(search){
   await page.locator('#catalog-filter-toggle').press('Enter');
   await page.locator('#catalog-filter-panel input[name=scope]').check();
   await page.locator('#catalog-search input[name=q]').fill('урон');
   await page.locator('#catalog-filter-apply').press('Enter');
   await page.locator('#catalog-results mark').first().waitFor();
  }
  const rows=page.locator('#catalog-results .catalog-row .entry-primary');
  await rows.first().waitFor();
  await page.waitForFunction(()=>document.querySelector('#catalog-results').getAttribute('aria-busy')==='false');
  for(const width of [320,390,568,599,600,601,640,650,651,680,699,700,701,744,820,1000,1180,1512]){
   await page.setViewportSize({width,height:540});
   await frame(page);
   const report=await rows.evaluateAll(items=>{
    const rows=items.map(el=>{
     const title=el.querySelector('.entry-name'),meta=el.querySelector('.entry-metadata');
     const button=el.getBoundingClientRect(),m=meta.getBoundingClientRect(),t=title.getBoundingClientRect();
     const thumb=el.querySelector('.skaz-art')?.getBoundingClientRect();
     const excerpt=el.querySelector('.catalog-excerpt')?.getBoundingClientRect();
     return {gap:button.left-document.querySelector('#session-menu-trigger').getBoundingClientRect().right,hit:!!excerpt,badHit:!!excerpt&&(excerpt.top<Math.max(t.bottom,m.bottom)-1||!el.querySelector('mark')),
      meta:Math.round(m.width),title:Math.round(t.width),height:Math.round(button.height),
      stacked:m.top>=t.bottom,artAlone:!!thumb&&thumb.bottom<=t.top,
      clipped:el.scrollWidth>el.clientWidth+1||meta.scrollWidth>meta.clientWidth+1};
    });
    return {gap:Math.min(...rows.map(r=>r.gap)),hits:rows.filter(r=>r.hit).length,badHits:rows.filter(r=>r.badHit).length,count:rows.length,w:document.documentElement.clientWidth,full:document.documentElement.scrollWidth,
     minMeta:Math.min(...rows.map(r=>r.meta)),minTitle:Math.min(...rows.map(r=>r.title)),
     maxHeight:Math.max(...rows.map(r=>r.height)),stacked:rows.filter(r=>r.stacked).length,
     clipped:rows.filter(r=>r.clipped).length,orphan:rows.filter(r=>r.artAlone).length};
   });
   console.log(JSON.stringify({theme,kind,width,large,search,...report}));
   assert.ok(report.count>0&&report.minTitle>=120,'title collapsed');
   assert.ok(report.gap>=4,'row hidden by menu');
   assert.equal(report.hits>0,search);
   assert.equal(report.badHits,0,'excerpt must follow the title and metadata');
   assert.equal(report.full,report.w,'document overflow');
   assert.equal(report.clipped,0,'row overflow');
   assert.equal(report.orphan,0,'thumbnail separated from name');
   assert.equal(report.stacked,width<=700?report.count:0,'wrong metadata placement at '+width);
   assert.ok(report.minMeta>=Math.min(200,report.w/2),'narrow metadata at '+width);
   if([601,700,701,820].includes(width)){
    await rows.nth(search?0:9).evaluate(el=>el.scrollIntoView({block:'center'}));
    await page.screenshot({path:join(out,width+'-'+kind+(search?'-search':'')+'.png')});
   }
  }
  if(!search)await scrollRow(page,rows,out,kind);
  assert.equal(store.read().revision,before.revision);
  assert.deepEqual(store.read().context,before.context);
 }finally{
  await page?.close();
  if(server.listening){server.closeAllConnections();await new Promise(ok=>server.close(ok))}
  store.close();
 }
}
const browser=await chromium.launch({channel:'msedge',ignoreDefaultArgs:['--hide-scrollbars'],
 args:large?['--blink-settings=minimumFontSize=24']:[]});
try{
 for(const [theme,kind] of [['polar','spell'],['atlas','item'],['coal','monster']]){
  await check(browser,theme,kind,false);
  await check(browser,theme,kind,true);
 }
}finally{await browser.close()}
