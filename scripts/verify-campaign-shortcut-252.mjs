import {createRequire} from 'node:module';
import {resolve,join} from 'node:path';
import {mkdirSync,writeFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import assert from 'node:assert/strict';
import {createFieldFixture} from './field-fixture.mjs';
import {openStore} from '../server/store.mjs';
import {createApp} from '../server/app.mjs';

const [playwright,output,mode]=process.argv.slice(2);
if(!playwright||!output||(mode&&!['observe','focus','selected','band'].includes(mode))){
 throw new Error('Usage: node scripts/verify-campaign-shortcut-252.mjs ABSOLUTE_PLAYWRIGHT_PACKAGE_JSON REPORT_DIR [observe|focus|selected|band]');
}
const {chromium}=createRequire(resolve(playwright))('playwright');
const source=createFieldFixture(), exported=source.exportActive(15);
source.close();
const sizes={wide:{width:1512,height:982},low:{width:1512,height:899},tablet:{width:1180,height:820},phone:{width:390,height:844}};
const themes=['polar','coal','atlas'];
const origin='http://127.0.0.1:4337';
const active=page=>page.evaluate(()=>{
 const buttons=[...document.querySelectorAll('.sidebar nav button, .bottomnav button')].filter(el=>el.getClientRects().length);
 const id=el=>el.hasAttribute('data-campaign-people-shortcut')?'people':el.dataset.page;
 return {current:buttons.filter(el=>el.getAttribute('aria-current')==='page').map(id),
  visual:buttons.filter(el=>el.classList.contains('active')).map(id),
  section:document.querySelector('.campaign-sections [aria-current="page"]')?.dataset.target,
  focus:document.activeElement?.textContent?.trim().slice(0,30)};
});
const settle=page=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
const selector=section=>'.campaign-sections button[data-target="'+section+'"]';

async function measureBand(page){
 return page.evaluate(()=>{
  const rect=selector=>{
   const el=document.querySelector(selector);
   if(!el?.getClientRects().length)return null;
   const {x,y,width,height}=el.getBoundingClientRect();
   return [x+scrollX,y+scrollY,width,height];
  };
  const buttons=[...document.querySelectorAll('.map-pagination button')].filter(el=>el.getClientRects().length);
  const tops=buttons.map(el=>el.getBoundingClientRect().top);
  const inventory=[...document.querySelectorAll('#inventory-page .inventory-pages')].filter(el=>el.getClientRects().length).map(el=>{
   const range=document.createRange();
   range.selectNodeContents(el.querySelector(':scope > span'));
   const [prev,next]=[...el.querySelectorAll('button')].map(button=>button.getBoundingClientRect());
   return {lines:range.getClientRects().length,above:range.getBoundingClientRect().bottom<=prev.top+1,
    aligned:Math.abs(prev.top-next.top)<=1,overflow:el.scrollWidth-el.clientWidth};
  });
  return {inventory,buttons:buttons.length,aligned:new Set(tops).size<=1,clipped:Math.max(0,...buttons.map(el=>el.scrollWidth-el.clientWidth)),
   strip:rect('.play-actor-strip'),actor:rect('.play-hero-name'),health:rect('#workspace-health'),
   wallet:rect('#workspace-wallet'),overflow:document.documentElement.scrollWidth-document.documentElement.clientWidth};
 });
}

async function verifySelected(page,theme){
 const rows=[];
 for(const target of ['library','spells','inventory','hero','play','journal','quests','campaign','map']){
  await page.setViewportSize(sizes.wide);
  await settle(page);
  await page.locator('.sidebar nav button[data-page="'+target+'"]').press('Enter');
  await page.locator('.sidebar nav [aria-current=page][data-page="'+target+'"]').waitFor();
  if(mode==='band'&&target==='inventory')await page.locator('#inventory-next-bottom').waitFor();
  await page.locator('#main').evaluate(el=>el.focus({preventScroll:true}));
  assert.ok(await page.locator('#main').evaluate(el=>el===document.activeElement));
  for(const [width,height] of [[1512,982],[1180,820],[820,1180],[1000,600],[999,600],[1000,599],[844,390],[390,844],[320,568],[568,320],[700,212],[744,1133],[1133,744],[1512,982]]){
   await page.setViewportSize({width,height});
   await settle(page);
   const item=await page.evaluate(()=>{
    const nav=['.bottomnav','.sidebar nav'].map(s=>document.querySelector(s)).find(el=>el.clientWidth);
    const buttons=[...nav.querySelectorAll('button[aria-current=page]')].filter(el=>el.getClientRects().length);
    const button=buttons[0];
    const rect=button.getBoundingClientRect();
    const icon=button.querySelector('[data-ui-icon]').getBoundingClientRect();
    const clip=nav.getBoundingClientRect();
    const compact=nav.matches('.bottomnav');
    const label=[...button.childNodes].find(el=>el.nodeType===3?el.textContent.trim():el.clientWidth&&!el.querySelector('[data-ui-icon]')&&!el.matches('[data-ui-icon]'));
    const range=document.createRange();
    range.selectNodeContents(label);
    const bounds=range.getBoundingClientRect();
    return {inContent:document.activeElement===document.querySelector('#main'),
     selected:button.dataset.page,count:buttons.length,compact,route:document.body.dataset.page,
     cut:Math.max(0,clip.left+nav.clientLeft-rect.left,rect.right-clip.left-nav.clientLeft-nav.clientWidth,
      clip.top+nav.clientTop-rect.top,rect.bottom-clip.top-nav.clientTop-nav.clientHeight),
     label:label.textContent,overflow:Math.max(button.scrollWidth-button.clientWidth,button.scrollHeight-button.clientHeight),
     outside:Math.max(0,rect.left-bounds.left,bounds.right-rect.right,rect.top-bounds.top,bounds.bottom-rect.bottom),
     offset:compact?Math.abs(icon.left+icon.width/2-bounds.left-bounds.width/2):0,
     hit:button.contains(document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2))};
   });
   const expected=item.compact&&target==='map'?'campaign':target;
   const row={theme,width,height,target,expected,...item};
   if(mode==='band'){
    row.band=await measureBand(page);
    assert.ok(row.band.overflow<=1&&row.band.clipped<=1,JSON.stringify(row));
    if(['map','quests'].includes(target))assert.ok(row.band.buttons===2&&row.band.aligned,JSON.stringify(row));
    if(target==='inventory'){
     assert.equal(row.band.inventory.length,2,JSON.stringify(row));
     for(const pager of row.band.inventory){
      assert.ok(pager.aligned&&pager.overflow<=1&&pager.lines===1&&(width>480||pager.above),JSON.stringify(row));
     }
    }
    for(const key of ['strip','actor','health','wallet']){
     assert.ok(row.band[key],JSON.stringify(row));
     for(const prior of rows){
      if(prior.width!==width||prior.height!==height)continue;
      assert.ok(row.band[key].every((v,i)=>Math.abs(v-prior.band[key][i])<=1),
       JSON.stringify({key,prior,row}));
     }
    }
    if(theme==='polar'&&width===320&&['map','quests'].includes(target)){
     await page.locator('.map-pagination:visible').screenshot({path:join(output,target+'-pager.png')});
    }
   }
   rows.push(row);
   const ok=item.inContent&&item.route===target&&item.selected===expected&&item.outside<=1&&item.count===1&&item.cut<=1&&item.overflow<=1&&item.offset<=1&&item.hit;
   if(!ok||theme==='polar'&&width===320&&['library','play'].includes(target)){
    await page.locator('.bottomnav:visible, .sidebar nav:visible').screenshot({path:join(output,target+'-'+width+'-'+height+'.png')});
   }
   assert.ok(ok,JSON.stringify(row));
  }
 }
 return rows;
}

async function verifyFocus(page,theme){
 const rows=[];
 function button(nav,target){
  return page.locator(target==='people'?'.sidebar nav [data-campaign-people-shortcut]':
    nav+' [data-page="'+target+'"]');
 }
 const focus=()=>page.evaluate(()=>{
  const el=document.activeElement;
  const r=el.getBoundingClientRect(),nav=el.closest('nav')?.getBoundingClientRect();
  const visible=Boolean(nav&&r.left>=nav.left-1&&r.right<=nav.right+1&&r.top>=nav.top-1&&r.bottom<=nav.bottom+1
   &&el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)));
  return {tag:el.tagName,id:el.id,target:el.hasAttribute('data-campaign-people-shortcut')?'people':el.dataset.page??null,
    nav:el.closest('.bottomnav')?'bottom':el.closest('.sidebar nav')?'side':null,visible};
 });
 const change=async(name,size,wanted)=>{
  await page.setViewportSize(size);
  await settle(page);
  const actual=await focus();
  rows.push({name,wanted,actual,selection:await active(page)});
  assert.deepEqual([actual.nav,actual.target,actual.visible],wanted,JSON.stringify({name,actual}));
 };
 // Move to a shortcut without activating it. The campaign group must not
 // replace the pending keyboard destination after a round trip.
 for(const route of ['people','map','spells']){
  await button('.sidebar nav',route).focus();
  const group=route==='spells'?route:'campaign';
  await change(route+'-compact',sizes.phone,['bottom',group,true]);
  await change(route+'-tablet',sizes.tablet,['side',route==='people'?'campaign':route,true]);
  await change(route+'-wide',sizes.wide,['side',route,true]);
  assert.deepEqual((await active(page)).current,['play']);
  if(route==='people'&&theme==='polar')await page.locator('.sidebar nav').screenshot({path:join(output,'shortcut-return.png')});
  await page.keyboard.press('Enter');
  await settle(page);
  assert.deepEqual((await active(page)).current,[route]);
  if(route==='people')assert.equal((await active(page)).section,'people');
  await button('.sidebar nav','play').press('Enter');
  await settle(page);
 }
 await button('.sidebar nav','people').focus();
 await change('people-compact-before-tab',sizes.phone,['bottom','campaign',true]);
 await page.keyboard.press('Tab');
 await change('tab-overrides-shortcut',sizes.wide,['side','library',true]);
 await button('.sidebar nav','map').focus();
 await change('map-compact-before-enter',sizes.phone,['bottom','campaign',true]);
 await page.keyboard.press('Enter');
 await settle(page);
 await change('overview-overrides-shortcut',sizes.wide,['side','campaign',true]);
 assert.equal((await active(page)).section,'overview');
 // An active map and a pending people shortcut both collapse to Campaign.
 // Current-page styling must not replace the pending keyboard destination.
 for(const open of ['map','people','campaign','hero']){
  for(const pending of ['campaign','people','map']){
   await button('.sidebar nav',open).press('Enter');
   await settle(page);
   await button('.sidebar nav',pending).focus();
   const name=open+'-focus-'+pending;
   await change(name+'-compact',sizes.phone,['bottom','campaign',true]);
   await change(name+'-tablet',sizes.tablet,['side',pending==='people'?'campaign':pending,true]);
   await change(name+'-wide',sizes.wide,['side',pending,true]);
   assert.deepEqual((await active(page)).current,[open]);
  }
 }
 await button('.sidebar nav','people').press('Enter');
 await page.locator('#campaign-query').waitFor();
 await page.locator('.campaign-sections [aria-current="page"][data-target="people"]').waitFor();
 await button('.sidebar nav','people').focus();
 await change('people-hide-height',sizes.low,['side','campaign',true]);
 await change('sidebar-to-bottom',sizes.phone,['bottom','campaign',true]);
 await change('bottom-to-people',sizes.wide,['side','people',true]);
 await button('.sidebar nav','library').focus();
 await change('library-to-bottom',sizes.phone,['bottom','library',true]);
 await change('library-to-short-sidebar',{width:1000,height:600},['side','library',true]);
 await change('library-in-wider-sidebar',{width:1320,height:600},['side','library',true]);
 assert.deepEqual((await active(page)).current,['campaign']);
 await change('library-to-sidebar',sizes.wide,['side','library',true]);
 await change('library-after-shortening',{width:1512,height:600},['side','library',true]);
 await change('library-restored',sizes.wide,['side','library',true]);
 const query=page.locator('#campaign-query');
 await query.fill('Вымышленный архив');
 await query.press('Home');
 await page.keyboard.press('Shift+End');
 await page.setViewportSize(sizes.phone);
 await settle(page);
 assert.equal(await query.evaluate(node=>document.activeElement===node&&node.selectionStart===0&&node.selectionEnd===node.value.length),true);
 await page.goto(origin+'/#map');
 await page.locator('#sync-status[data-status=ready]').waitFor();
 await page.setViewportSize(sizes.wide);
 await settle(page);
 await button('.sidebar nav','map').focus();
 await change('map-to-group',sizes.phone,['bottom','campaign',true]);
 await change('group-to-map',sizes.wide,['side','map',true]);
 if(theme==='polar')await page.screenshot({path:join(output,'wide-map-focus.png'),scale:'css'});
 await button('.sidebar nav','library').press('Enter');
 assert.match(page.url(),/#library$/);
 assert.equal((await focus()).target,'library');
 await change('open-library-and-resize',{width:320,height:568},['bottom','library',true]);
 assert.match(page.url(),/#library$/);
 for(const size of [sizes.phone,{width:320,height:568}]){
  await page.setViewportSize(sizes.wide);await settle(page);
  await button('.sidebar nav','spells').press('Enter');
  await button('.sidebar nav','people').press('Enter');
  await page.locator('#campaign-query').waitFor();
  await page.setViewportSize(size);await settle(page);
  await page.locator('[data-campaign-action=return-game]').press('Enter');
  await settle(page);
  const selected=button('.bottomnav','spells');
  assert.equal(await selected.getAttribute('aria-current'),'page');
  assert.ok(await selected.evaluate(el=>{
   const r=el.getBoundingClientRect();
   const bar=el.closest('nav').getBoundingClientRect();
   return r.left>=bar.left-1&&r.right<=bar.right+1&&r.top>=bar.top-1&&r.bottom<=bar.bottom+1
    &&el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
  }),theme+' '+size.width+' selected Magic visible on return');
  const actual=await focus();
  const expected=process.env.SKAZ_QA_LARGE_PHONE==='1'?'spells':'campaign';
  assert.deepEqual([actual.visible,actual.target],[true,expected],JSON.stringify(actual));
  rows.push({name:'return-magic-'+size.width,actual,selection:await active(page)});
 }
 // The player can enter Campaign directly from either rail, without a People shortcut.
 for(const [from,to] of [[320,320],[320,568],[1180,320],[744,744]]){
  const viewport=w=>({width:w,height:w===568?320:w===1180?820:w===744?1133:568});
  const nav=from===1180?'.sidebar nav':'.bottomnav';
  await page.setViewportSize(viewport(from));await settle(page);
  await button(nav,'hero').tap();
  await button(nav,'campaign').tap();
  await page.locator('.campaign-sections [data-target="people"]').tap();
  await page.locator('#campaign-query').waitFor();
  await page.setViewportSize(viewport(to));await settle(page);
  await page.locator('[data-campaign-action=return-game]').tap();await settle(page);
  const selected=button('.bottomnav','hero');
  assert.equal(await selected.getAttribute('aria-current'),'page');
  const expected=await selected.evaluate(el=>{
   const bar=el.closest('nav'),bounds=bar.getBoundingClientRect();
   const r=el.getBoundingClientRect(),campaign=bar.querySelector('[data-page=campaign]').getBoundingClientRect();
   if(r.left<bounds.left-1||r.right>bounds.right+1)return 'clipped';
   return campaign.right-r.left>bar.clientWidth?'hero':'campaign';
  });
  const actual=await focus();
  assert.deepEqual([actual.visible,actual.target],[true,expected],JSON.stringify({from,to,actual}));
  rows.push({name:'return-sheet-'+from+'-'+to,actual,selection:await active(page)});
 }
 return rows;
}

mkdirSync(output,{recursive:true});
const browser=await chromium.launch({channel:'msedge',
 ignoreDefaultArgs:mode==='band'?['--hide-scrollbars']:undefined,
 args:process.env.SKAZ_QA_LARGE_PHONE==='1'?['--blink-settings=minimumFontSize=24']:[]});
const reports=[];
try{
 for(const theme of themes){
  const store=openStore(':memory:',{campaignPeople:true,coinWalletWrites:true});
  store.importActive({mutationId:randomUUID(),expectedRevision:store.read().revision,destination:'new-campaign',file:exported});
  const base=store.read(),server=createApp(store);
  let page;
  try{
   await new Promise((ok,fail)=>{server.once('error',fail);server.listen(4337,'127.0.0.1',ok)});
   page=await browser.newPage({viewport:sizes.wide,hasTouch:true,forcedColors:theme==='atlas'?'active':'none'});
   page.setDefaultTimeout(7500);
   const failures=[];
   page.on('pageerror',error=>failures.push(error.message));
   await page.addInitScript(color=>localStorage.setItem('skaz-theme',color),theme);
   await page.goto(origin+'/#play');
   await page.locator('#sync-status[data-status=ready]').waitFor();
   if(['focus','selected','band'].includes(mode)){
    const rows=await (mode==='focus'?verifyFocus:verifySelected)(page,theme);
    assert.deepEqual(failures,[]);
    assert.equal(store.read().revision,base.revision);
    assert.deepEqual(store.read().context,base.context);
    const result={theme,rows};
    reports.push(result);console.log(JSON.stringify(result));
    continue;
   }
   const setSection=async section=>{
    await page.locator(selector(section)).press('Enter');
    await page.locator(selector(section)+'[aria-current="page"]').waitFor();
    await settle(page);
   };
   const rows=[];
   const check=async(stage,wanted,section)=>{
    await settle(page);
    const info=await active(page);
    rows.push({stage,wanted,...info});
    if(mode!=='observe'){
     assert.deepEqual(info.current,[wanted],JSON.stringify({theme,stage,info}));
     assert.deepEqual(info.visual,[wanted]);
     if(section)assert.equal(info.section,section);
    }
   };
   await page.locator('.sidebar nav [data-campaign-people-shortcut]').press('Enter');
   await page.locator('#campaign-query').waitFor();
   await page.locator(selector('people')+'[aria-current="page"]').waitFor();
   await check('shortcut','people','people');
   if(theme==='polar')await page.screenshot({path:join(output,'wide-people.png'),scale:'css'});
   await setSection('journal');await check('journal','campaign','journal');
   await setSection('actions');await check('actions','campaign','actions');
   await setSection('people');await check('people','people','people');
   for(const name of ['low','tablet','phone','wide']){
    await page.setViewportSize(sizes[name]);
    await check(name,name==='wide'?'people':'campaign','people');
   }
   await page.locator('.sidebar nav [data-page="campaign"]').press('Enter');
   if(mode!=='observe')await page.locator(selector('overview')+'[aria-current="page"]').waitFor();
   await check('campaign-from-people','campaign','overview');
   await page.locator('.sidebar nav [data-campaign-people-shortcut]').press('Enter');
   await page.locator(selector('people')+'[aria-current="page"]').waitFor();
   await check('people-from-overview','people','people');
   await page.locator('.play-heading [data-campaign-action=return-game]').press('Enter');
   await check('back','play');
   assert.match(page.url(),/#play$/);
   await page.goto(origin+'/#map');
   await page.locator('#sync-status[data-status=ready]').waitFor();
   await check('map-wide','map');
   await page.setViewportSize(sizes.phone);await check('map-phone','campaign');
   assert.deepEqual(failures,[]);
   assert.equal(store.read().revision,base.revision);
   assert.deepEqual(store.read().context,base.context);
   const result={theme,rows};
   reports.push(result);console.log(JSON.stringify(result));
  }finally{
   await page?.close();
   if(server.listening){server.closeAllConnections();await new Promise(ok=>server.close(ok));}
   store.close();
  }
 }
 writeFileSync(join(output,'edge.json'),JSON.stringify({browser:browser.version(),reports},null,2)+String.fromCharCode(10));
}finally{await browser.close();}