import {mkdirSync} from 'node:fs';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
const [pkg,out,executablePath]=process.argv.slice(2);
if(!pkg||!out)throw Error('Usage: node scripts/verify-session-index-252.mjs PLAYWRIGHT_PACKAGE_JSON REPORT_DIR [CHROMIUM_EXECUTABLE]');
mkdirSync(out,{recursive:true});
const {chromium}=createRequire(resolve(pkg))('playwright');
const fixture=createQuickAccessFixture({campaignPeople:true});
const settle=page=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(r)))));
const sizes=[[320,568],[340,640],[360,800],[375,812],[389,844],[390,844],[412,915],[440,756],[441,756],[460,756],[479,800],[480,800],[520,768],[521,768],[568,320],[667,375],[700,320],[744,1133],[999,600],[1000,600],[1024,768],[1180,820],[820,1180],[1320,900],[1512,982]];

async function verifyLandscapeHeading(page,session){
 // The named session was reloaded in round one.
 await page.locator('#play-battle-end').tap();
 const height=320;
 for(const left of [44,0]){
  await session.send('Emulation.setSafeAreaInsetsOverride',{insets:{left,right:44-left,top:0,bottom:0}});
  for(const width of [521,568,569]){
   await page.setViewportSize({width,height});await settle(page);
   const heading=async()=>{
    await page.evaluate(()=>window.scrollTo(0,0));await settle(page);
    return page.locator('.play-heading').evaluate(el=>{
     const title=el.querySelector('h1'),range=document.createRange();
     range.selectNodeContents(title);
     return {height:el.offsetHeight,lines:range.getClientRects().length,overflow:el.scrollWidth-el.clientWidth};
    });
   };
   const play=await heading();
   const label=JSON.stringify({width,left,play});
   assert.equal(play.lines,1,label);
   assert.equal(play.overflow,0,label);
   await page.locator('#play-battle-toggle').tap();await settle(page);
   assert.deepEqual(await heading(),play,label);
   await page.locator('#play-battle-end').tap();
   for(const route of ['hero','play']){
    await page.locator('.bottomnav [data-page='+route+']').tap();
    await page.locator('body[data-page='+route+']').waitFor();
    assert.deepEqual(await heading(),play,label+' '+route);
   }
  }
 }
}

async function verify(browser,theme,large){
 const page=await browser.newPage({viewport:{width:1512,height:982},hasTouch:true});
 try{
  page.setDefaultTimeout(7500);
  await page.addInitScript(theme=>localStorage.setItem('skaz-theme',theme),theme);
  await page.goto('http://127.0.0.1:4337/#play');
  await page.locator('#play-battle-toggle').waitFor();
  await page.evaluate(()=>document.fonts.ready.then(()=>true));
  assert.equal(await page.locator('body').getAttribute('data-theme'),theme);
  const supportsContainers=await page.evaluate(()=>CSS.supports('container-type:inline-size'));
  const start=new Map();
  for(const mode of ['start','next','back']){
   await page.setViewportSize({width:1512,height:982});await settle(page);
   if(mode==='next'){
    await page.locator('#play-battle-toggle').tap();
    await page.locator('#play-round-label').waitFor();
   }
   if(mode==='back'){
    await page.locator('[data-campaign-people-shortcut]').tap();
    await page.locator('.workspace-return-action').waitFor();
   }
   for(const [width,height] of sizes){
    await page.setViewportSize({width,height});await settle(page);
    // Campaign focuses its destination on resize. Return to the heading after that scroll.
    await page.evaluate(()=>window.scrollTo(0,0));await settle(page);
    const info=await page.locator('.play-session').evaluate(el=>{
     const h=el.closest('.play-heading'),box=el.getBoundingClientRect();
     const button=h.querySelector('#play-next-round:not([hidden]), #play-battle-toggle:not([hidden]), .workspace-return-action');
     const action=button.getBoundingClientRect();
     const number=el.querySelector('[data-session-index]');
     const compact=number?.getClientRects().length>0;
     const text=compact?getComputedStyle(number,'::before').content:el.textContent;
     return {compact,text,full:el.textContent,index:number?.dataset.sessionIndex,overflow:el.scrollWidth-el.clientWidth,
      bounds:[h.offsetHeight,action.left,action.top,action.width,action.height],lines:box.height/parseFloat(getComputedStyle(el).lineHeight),
      gap:action.left-box.right,touch:Math.min(action.width,action.height),
      hit:button.contains(document.elementFromPoint(action.left+action.width/2,action.top+action.height/2))};
    });
    const label=[theme,large,mode,width,JSON.stringify(info)].join(' ');
    assert.equal(info.full,'Сессия 01',label);
    assert.equal(info.index,'01',label);
    assert.ok(!info.compact||info.text.includes('№01'),label);
    assert.ok(info.overflow<=1&&info.lines<=1.05&&info.hit&&info.gap>=0&&info.touch>=44,label);
    if(width>(supportsContainers?520:568))assert.equal(info.compact,false,label);
    if(mode==='start')start.set(width,info.bounds);
    if(mode==='next'){
     assert.deepEqual(info.bounds,start.get(width),label);
     assert.ok(await page.locator('#play-next-round .heading-action-label').evaluate(el=>{
      const rect=el.getBoundingClientRect(),box=el.closest('button').getBoundingClientRect();
      return el.innerText==='Раунд'&&rect.width>0&&rect.height>0&&rect.left>=box.left&&rect.right<=box.right&&
       rect.top>=box.top&&rect.bottom<=box.bottom;
     }),label+' missing round caption');
    }
    if(mode==='back'&&width<=440)assert.equal(info.bounds[0],start.get(width)[0],label+' heading moved');
    if(large&&theme==='polar'&&((mode==='next'&&width===320)||(mode==='back'&&width===390))){
     await page.screenshot({path:resolve(out,mode+'-'+width+'.png')});
    }
   }
  }
  await page.locator('.workspace-return-action').tap();
  assert.equal(await page.locator('#play-round-label').textContent(),'1');
  if(large){
   // A named session must leave room for the number before the title ellipsis.
   await page.route('**/api/workspace*',async route=>{
    const response=await route.fetch(),json=await response.json();
    if(json.session){
     json.sessionNumber=108;
     json.session.name='Забытая пристань · Север';
    }
    await route.fulfill({response,json});
   });
   await page.reload();
   await page.locator('.play-session [data-session-index="108"]').waitFor({state:'attached'});
   for(const width of [320,390,480,521]){
    await page.setViewportSize({width,height:800});await settle(page);
    const fits=await page.locator('.play-session').evaluate(el=>{
     const short=el.querySelector('[data-session-index]');
     if(short.getClientRects().length){
      return getComputedStyle(short,'::before').content.includes('№108')&&
       el.scrollWidth<=el.clientWidth+1&&el.offsetHeight<=parseFloat(getComputedStyle(el).lineHeight)+1;
     }
     const range=document.createRange(),text=el.firstElementChild.firstChild;
     range.setStart(text,0);
     range.setEnd(text,'Сессия 108'.length);
     return range.getBoundingClientRect().width+parseFloat(getComputedStyle(el).fontSize)<=el.clientWidth;
    });
    assert.ok(fits,'Named session at '+width);
   }
   const session=await page.context().newCDPSession(page);
   let supportsInsets=true;
   cutouts: for(const width of [320,390]){
    await page.setViewportSize({width,height:800});
    for(const left of [0,44]){
     try{
      await session.send('Emulation.setSafeAreaInsetsOverride',{insets:{left,right:44-left,top:0,bottom:0}});
     }catch(error){
      if(!/Emulation\.setSafeAreaInsetsOverride.*(?:wasn't found|Method not found)/i.test(error.message))throw error;
      console.log(theme,browser.version(),'SKIP cutouts only: missing Emulation.setSafeAreaInsetsOverride');
      supportsInsets=false;
      break cutouts;
     }
     await settle(page);
     const compact=await page.locator('.play-session [data-session-index]').evaluate(el=>{
      const slot=el.parentElement;
      return {text:getComputedStyle(el,'::before').content,wrap:getComputedStyle(el).whiteSpace,
       overflow:slot.scrollWidth-slot.clientWidth,height:slot.offsetHeight,button:document.getElementById('play-next-round').offsetHeight};
     });
     assert.ok(compact.text.includes('108')&&compact.wrap==='pre'&&compact.overflow<=1&&compact.height<=compact.button,
      JSON.stringify({width,left,compact}));
    }
   }
   if(supportsInsets)await verifyLandscapeHeading(page,session);
  }
  console.log(theme,large?'large':'normal',sizes.length*3);
 }finally{await page.close();}
}
try{
 await new Promise((ok,fail)=>fixture.server.once('error',fail).listen(4337,'127.0.0.1',ok));
 const revision=async()=>(await (await fetch('http://127.0.0.1:4337/api/workspace')).json()).revision;
 const before=await revision();
 for(const large of [true,false]){
  const browser=await chromium.launch({...(executablePath?{executablePath}:{channel:'msedge'}),
   args:large?['--blink-settings=minimumFontSize=24']:[],ignoreDefaultArgs:['--hide-scrollbars']});
  try{for(const theme of ['polar','coal','atlas'])await verify(browser,theme,large);}
  finally{await browser.close();}
 }
 assert.equal(await revision(),before);
}finally{await fixture.stop();}
