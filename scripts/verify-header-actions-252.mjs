import assert from 'node:assert/strict';
import {frame,resizeVisibleArea} from './summon-viewport-252.mjs';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
if(!process.argv[2])throw Error('Usage: node scripts/verify-header-actions-252.mjs PLAYWRIGHT_PACKAGE_JSON [--rotate] [--large-type] [--mobile-no-fonts]');
const mobile=process.argv.includes('--mobile-no-fonts');
const {chromium}=createRequire(resolve(process.argv[2]))('playwright');
const origin='http://127.0.0.1:4337';
const rev=async()=>(await (await fetch(origin+'/api/workspace')).json()).revision;
async function rotateEntry(page,field,trigger,width,height,value){
 const box=page.locator(field);
 await box.fill(value);
 await page.setViewportSize({width,height});
 await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(done)))));
 assert.equal(await box.inputValue(),value);
 const state=await box.evaluate(el=>{
  const label=el.labels[0],r=el.getBoundingClientRect(),l=label.getBoundingClientRect();
  const content=el.closest('#dialog-content').getBoundingClientRect();
  const visible=(node,rect)=>[rect.top+2,rect.bottom-2].every(y=>node.contains(document.elementFromPoint(rect.left+rect.width/2,y)));
  const fits=Math.max(r.bottom,l.bottom)-Math.min(r.top,l.top)+8<=content.height;
  const summary=el.closest('.hp-entry')?.querySelector('.overline');
  return {focus:el===document.activeElement,field:visible(el,r),label:!summary||!fits||visible(label,l),
   summary:!summary||summary.innerText.trim()==='18/22',range:[l.top,l.bottom,r.top,r.bottom,content.height]};
 });
 assert.ok(state.focus&&state.field&&state.label&&state.summary,JSON.stringify({field,width,height,state}));
 await page.keyboard.press('Escape');
 await page.locator('dialog[open]').waitFor({state:'hidden'});
 await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
 assert.ok(await trigger.evaluate(el=>{
  const r=el.getBoundingClientRect();
  return el===document.activeElement&&[r.top+3,r.bottom-3].every(y=>el.contains(document.elementFromPoint(r.left+r.width/2,y)));
 }),field+' return '+width+'x'+height);
}

async function checkDamageKeyboard(page){
 await page.setViewportSize({width:320,height:568});
 await page.locator('#workspace-health').tap();
 const input=page.locator('#hp-value');
 await input.fill('13');
 for(const offset of [0,176.5,353,null]){
  await resizeVisibleArea(page,offset===null?null:215,offset,offset?'scroll':'resize');
  await frame(page);
  assert.ok(await input.evaluate(el=>{
   const v=visualViewport,content=el.closest('#dialog-content').getBoundingClientRect();
   const top=Math.max(content.top,v.offsetTop),bottom=Math.min(content.bottom,v.offsetTop+v.height);
   const visible=node=>{
    const r=node.getBoundingClientRect();
    return r.top>=top-1&&r.bottom<=bottom+1&&[r.top+2,r.bottom-2].every(y=>
     node.contains(document.elementFromPoint(r.left+r.width/2,y)));
   };
   return el===document.activeElement&&el.value==='13'&&visible(el)&&visible(el.labels[0]);
  }),'damage field and caption at '+offset);
 }
 await page.keyboard.press('Escape');
 await page.locator('dialog[open]').waitFor({state:'hidden'});
}

async function checkModeEdge(page){
 const hp=page.locator('#workspace-health');
 for(const height of [321,390,479,480]){
  await page.setViewportSize({width:320,height:568});
  await hp.tap();
  await page.locator('#hp-value').fill('13');
  await page.setViewportSize({width:568,height});
  await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(done)))));
  const mode=page.locator('#hp-temporary');
  const edge=await mode.evaluate(el=>{
   const r=el.getBoundingClientRect(),c=document.querySelector('#dialog > .dialog-close').getBoundingClientRect();
   const x=r.right-9,y=Math.max(r.top+10,Math.min(r.bottom-10,c.top+c.height/2));
   return {x,y,hit:el.contains(document.elementFromPoint(x,y)),overlap:r.right>c.left&&r.top<c.bottom&&r.bottom>c.top};
  });
  const regressionHeight=process.argv.includes('--large-type')?390:321;
  if(height===regressionHeight)assert.ok(edge.hit,JSON.stringify({height,edge}));
  if(height<480)assert.ok(!edge.overlap,JSON.stringify({height,edge}));
  // A sticky heading can cover a scrolled tab. Expose it before the tap.
  if(!edge.hit)await mode.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
  const r=await mode.boundingBox();
  await page.touchscreen.tap(r.x+r.width-9,edge.hit?edge.y:r.y+r.height/2);
  assert.equal(await mode.getAttribute('aria-pressed'),'true','temporary HP at '+height);
  assert.equal(await page.locator('#hp-value').inputValue(),'13');
  await page.keyboard.press('Escape');
  await page.locator('dialog[open]').waitFor({state:'hidden'});
 }
}

async function checkRotation(page,coinWalletWrites){
 await checkDamageKeyboard(page);
 await checkModeEdge(page);
 const hp=page.locator('#workspace-health'),wallet=page.locator('#workspace-wallet');
 for(const [width,height] of [[568,320],[568,212],[390,270],[700,240]]){
  const portrait=()=>page.setViewportSize({width:320,height:568});
  for(const mode of ['damage','heal','temporary']){
   await portrait();
   await hp.tap();
   if(mode!=='damage')await page.locator('#hp-'+mode).tap();
   await rotateEntry(page,'#hp-value',hp,width,height,mode==='temporary'?'0':'13');
  }
  await portrait();
  if(await wallet.getAttribute('aria-label').then(label=>label.includes('Перейти'))){
   await wallet.tap();
   await page.locator('#inventory-wallet').waitFor();
  }
  await wallet.tap();
  if(coinWalletWrites)await page.locator('#wallet-operation-manual').tap();
  await rotateEntry(page,'#resource-gold',wallet,width,height,'234');
 }
}

for(const coinWalletWrites of [false,true]){
 const f=createQuickAccessFixture({coinWalletWrites,campaignPeople:true});
 try{
  await new Promise((ok,fail)=>f.server.once('error',fail).listen(4337,'127.0.0.1',ok));
  const before=await rev();
  const b=await chromium.launch({channel:mobile?'chrome':'msedge',args:process.argv.includes('--large-type')?['--blink-settings=minimumFontSize=24']:[],ignoreDefaultArgs:['--hide-scrollbars']});
  try{
   for(const theme of ['polar','coal','atlas']){
    const p=await b.newPage({viewport:{width:1512,height:982},hasTouch:true,
     ...(mobile?{isMobile:true,deviceScaleFactor:2}:{})});
    const blocked=new Set();
    if(mobile)await p.route('**/*',route=>{
     if(route.request().resourceType()!=='font')return route.continue();
     blocked.add(route.request().url());
     return route.abort();
    });
    p.setDefaultTimeout(4500);
    await p.addInitScript(t=>localStorage.setItem('skaz-theme',t),theme);
    await p.goto(origin+'/#play');
    const l=sel=>p.locator(sel);
    const frame=()=>p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
    await l('#sync-status[data-status=ready]').waitFor();
    assert.equal(await l('body').getAttribute('data-theme'),theme);
    if(process.argv.includes('--rotate'))await checkRotation(p,coinWalletWrites);
    else for(const [width,height] of [[1512,982],[1180,820],[820,1180],[390,844]]){
     await p.setViewportSize({width,height});await frame();
     const nav=l('.sidebar nav:visible,.bottomnav:visible');
     const hp=l('#workspace-health'),wallet=l('#workspace-wallet');
     for(const route of ['hero','spells','journal','play']){
      await nav.locator('[data-page='+route+']').tap();await frame();
      assert.equal(await nav.locator('[aria-current=page]:visible').getAttribute('data-page'),route);
      assert.equal(await wallet.locator('small use').getAttribute('href'),'#skaz-icon-arrow-right');
      assert.match(await wallet.getAttribute('aria-label'),/Перейти к кошельку в инвентаре/);
      assert.equal(await hp.locator('small use').getAttribute('href'),'#skaz-icon-edit');
     }
     const activate=async el=>{
      const svg=el.locator('small svg');
      if(await svg.isVisible())await svg.tap();else await el.press('Enter');
     };
     const cancel=async el=>{
      await p.keyboard.press('Escape');
      await l('dialog[open]').waitFor({state:'hidden'});await frame();
      assert.ok(await el.evaluate(e=>document.activeElement===e),el.toString()+' focus');
     };
     assert.ok(await hp.isVisible());
     await activate(hp);await l('#hp-value').waitFor();await cancel(hp);
     assert.ok(await wallet.isVisible());
     await activate(wallet);
     await l('#inventory-wallet').waitFor();await frame();
     assert.ok(await l('#inventory-wallet').evaluate(e=>e===document.activeElement));
     assert.equal(await wallet.locator('small use').getAttribute('href'),'#skaz-icon-edit');
     assert.ok((await wallet.getAttribute('aria-label')).includes(coinWalletWrites?'Изменить остатки':'Изменить золото'));
     await activate(wallet);
     await l(coinWalletWrites?'#wallet-operation-manual':'#resource-gold').waitFor();await cancel(wallet);
    }
    if(mobile){
     await p.evaluate(()=>document.fonts.ready.then(()=>true));
     assert.ok(blocked.size>0,'Expected at least one blocked font');
     assert.ok(await p.evaluate(()=>devicePixelRatio===2&&navigator.maxTouchPoints>0&&
      ![...document.fonts].some(font=>font.status==='loaded')),'touch, DPR 2 and fallback fonts');
    }
    await p.close();console.log(theme,coinWalletWrites,'ok');
   }
   assert.equal(await rev(),before);
  }finally{await b.close()}
 }finally{await f.stop()}
}
