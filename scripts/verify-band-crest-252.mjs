import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';
import {createConditionsFixture} from './conditions-fixture.mjs';

if(!process.argv[2])throw Error('Usage: node scripts/verify-band-crest-252.mjs PLAYWRIGHT_PACKAGE_JSON [OUTPUT_DIR]');
const {chromium}=createRequire(resolve(process.argv[2]))('playwright');
const origin='http://127.0.0.1:4337';
const output=process.argv[3];
const frame=page=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
const sizes=[[390,844],[320,568],[568,320],[650,450],[744,1133],[844,390],[851,600],[901,620],[999,610],
 [1000,599],[1000,600],[1024,1366],[1180,820],[1512,982]];

async function measure(page){
 await frame(page);
 return page.evaluate(()=>{
  const menu=document.querySelector('#session-menu-trigger').getBoundingClientRect();
  const band=document.querySelector('.play-hero-band');
  const filters=[...document.querySelectorAll('.catalog-specific label')].filter(n=>n.offsetWidth);
  const nodes=[...band.querySelectorAll(':scope > *, .play-effects > div > span, .play-hero-link')];
  const visible=nodes.filter(n=>n.getBoundingClientRect().width);
  const boxes=visible.map(n=>n.getBoundingClientRect());
  return {
   menu:menu.left,gap:Math.min(...boxes.map(b=>b.left))-menu.right,
   end:innerWidth-Math.max(...boxes.map(b=>b.right)),
   filterClip:filters.some(n=>n.scrollWidth>n.clientWidth+1),
   overflow:document.documentElement.scrollWidth>innerWidth,
   clipped:visible.filter(n=>n.scrollWidth>n.clientWidth+1).map(n=>n.className),
   height:band.offsetHeight,
   effects:band.querySelectorAll('.play-effects > div > span').length
  };
 });
}

async function checkTabs(page,options){
 let transitions=0;
 for(const [width,height] of [[320,568],[390,844],[844,390],[744,1133],[1180,820],[1512,982]]){
  await page.setViewportSize({width,height});
  let reference;
  for(const key of ['play','hero','spells','inventory',...(width>=1000&&width>height?['map']:[]),'journal','quests','library']){
   const tab=page.locator('nav button[data-page="'+key+'"]:visible').first();
   if(key==='hero')await page.locator('#workspace-hero-link').press('Enter');
   else await tab.tap();
   await page.locator('body[data-page="'+key+'"] .play-hero-band').waitFor();
   await frame(page);
   const coords=await page.evaluate(()=>{
    const band=document.querySelector('.play-hero-band');
    const top=band.getBoundingClientRect().top;
    return [...band.children].map(node=>{
     const box=node.getBoundingClientRect();
     return [box.left,box.top-top,box.width,box.height].map(Math.round);
    });
   });
   const info=JSON.stringify({...options,width,height,key});
   assert.equal(coords.length,5,info);
   transitions++;
   if(reference)assert.deepEqual(coords,reference,info);
   else reference=coords;
  }
 }
 return transitions;
}

async function verify(page,options){
 const session=await page.context().newCDPSession(page);
 const inset=(left,right)=>session.send('Emulation.setSafeAreaInsetsOverride',{insets:{left,right,bottom:0,top:0}});
 const {active,large,theme}=options;
 await page.addInitScript(t=>localStorage.setItem('skaz-theme',t),theme);
 await page.goto(origin+'/#library');
 await page.locator('[data-catalog-kind=spell]').waitFor();
 assert.equal(await page.locator('body').getAttribute('data-theme'),theme);
 await page.locator('[data-catalog-kind=spell]').press('Enter');
 await page.locator('#catalog-filter-toggle').press('Enter');
 await page.locator('#catalog-filter-panel').waitFor();
 // Reproduce the intermediate scroll position, not just the initial layout.
 await page.locator('.play-effects > div').evaluate(el=>scrollBy({top:el.getBoundingClientRect().top-10,behavior:'instant'}));
 await frame(page);
 if(output&&theme==='polar')await page.screenshot({path:resolve(output,'band-'+active+'-'+large+'.png')});
 for(const [width,height] of sizes){
  await page.setViewportSize({width,height});
  for(const [left,right] of [[0,0],[44,0],[0,44]]){
   await inset(left,right);
   const state=await measure(page);
   const note=JSON.stringify({...options,width,height,left,right,state});
   assert.ok(active?state.effects>1:state.effects===1,note);
   assert.ok(state.menu>=left&&state.gap>=4&&state.end>=right&&!state.filterClip&&!state.overflow&&!state.clipped.length,note);
  }
  await inset(0,0);
 }
 const transitions=await checkTabs(page,options);
 console.log(theme,{large,active,layouts:sizes.length*3,transitions});
}

for(const active of [false,true]){
 const {server,stop}=active?createConditionsFixture():createQuickAccessFixture({campaignPeople:true});
 await new Promise((ok,fail)=>server.once('error',fail).listen(4337,'127.0.0.1',ok));
 try{
  const revision=async()=>(await (await fetch(origin+'/api/workspace')).json()).revision;
  const before=await revision();
  for(const large of [false,true]){
   const browser=await chromium.launch({channel:'msedge',ignoreDefaultArgs:['--hide-scrollbars'],
    args:large?['--blink-settings=minimumFontSize=24']:[]});
   try{
    for(const theme of ['polar','coal','atlas']){
     const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true});
     page.setDefaultTimeout(5000);
     try{await verify(page,{active,large,theme});}finally{await page.close();}
    }
   }finally{await browser.close();}
  }
  assert.equal(await revision(),before);
 }finally{
  if(stop)await stop();
  else await new Promise(ok=>server.close(ok));
 }
}
