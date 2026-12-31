import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdirSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {createFieldFixture} from './field-fixture.mjs';
import {createApp} from '../server/app.mjs';

import {measure as measureNav} from './measure-navigation-252.mjs';

async function checkFocusTransfer(page,switchWhile){
 const wide={width:1512,height:982},short={width:1133,height:599},portrait={width:820,height:1180};
 const rail='.sidebar nav',dock='.bottomnav';
 const focused=async(nav,key)=>{
  await frame(page);
  const items=await page.locator(nav+' button:visible').evaluateAll(measureNav);
  const item=items.find(i=>i.key===key);
  assert.ok(item?.focused&&item.visible&&item.drawn&&item.named&&item.inside,JSON.stringify({nav,key,item}));
  assert.equal(item.icon,'#skaz-icon-'+(key==='spells'?'magic':key));
  assert.deepEqual(items.filter(i=>i.selected).map(i=>i.key),['inventory']);
  assert.equal(new URL(page.url()).hash,'#inventory');
 };
 for(const key of ['spells','people']){
  await page.setViewportSize(wide);
  const proxy=key==='people'?'campaign':key;
  await switchWhile(async()=>{
   await page.locator(rail+' [data-page='+(key==='people'?'campaign':'hero')+']').focus();
   await page.keyboard.press('Tab');
   await focused(rail,key);
   await page.setViewportSize(portrait);
   await focused(dock,proxy);
  });
  await focused(dock,proxy);
  await page.setViewportSize(short);
  await focused(dock,proxy);
  await page.setViewportSize({...short,height:600});
  await focused(rail,proxy);
  // The separate People shortcut needs both 1320px width and 900px height.
  for(const [width,height] of [[1319,900],[1320,900],[1320,899],[1512,982]]){
   await page.setViewportSize({width,height});
   await focused(rail,width>=1320&&height>=900?key:proxy);
  }
 }
}

const [pkg,out,engine]=process.argv.slice(2);
if(!pkg||!out)throw Error('Usage: node scripts/verify-navigation-switch-252.mjs PLAYWRIGHT_PACKAGE REPORT_DIR [CHROMIUM_EXECUTABLE]');
const {chromium}=createRequire(resolve(pkg))('playwright');
const origin='http://127.0.0.1:4337';
const frame=page=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(r)))));
async function verifyPeople(page,width,height,keyboard){
 const campaign=page.locator('.bottomnav [data-page=campaign]');
 const people=page.locator('.campaign-sections [data-target=people]');
 const add=page.getByRole('button',{name:'Добавить персонажа',exact:true});
 const activate=async(target,maxTabs=20)=>{
  await target.waitFor();
  await frame(page);
  if(keyboard){
   for(let i=0;i<maxTabs&&!await target.evaluate(el=>el===document.activeElement);i++){
    await page.keyboard.press('Tab');
    await frame(page);
   }
  }
  const point=await visibleCenter(target,keyboard);
  if(keyboard)await page.keyboard.press('Enter');
  else await page.touchscreen.tap(point.x,point.y);
 };
 await page.goto(origin+'/#play');
 await page.locator('#sync-status[data-status=ready]').waitFor();
 if(keyboard)await campaign.focus();
 await activate(campaign);
 await activate(people);
 await activate(add,1);
 const dialog=page.locator('dialog[open]');
 await dialog.waitFor();
 const name=dialog.locator('.campaign-form input[name=name]');
 const draft='Тестовый проводник';
 assert.ok(await name.evaluate(el=>el===document.activeElement));
 await page.keyboard.insertText(draft);
 await page.setViewportSize({width:height,height:width});
 await frame(page);
 assert.equal(await name.inputValue(),draft);
 assert.ok(await name.evaluate(el=>el===document.activeElement));
 for(const close of [false,true]){
  let prompt;
  page.once('dialog',async d=>{
   prompt=[d.type(),d.message()];
   if(close)await d.accept();
   else await d.dismiss();
  });
  await page.keyboard.press('Escape');
  await frame(page);
  assert.equal(prompt?.[0],'confirm');
  assert.match(prompt[1],/черновик/);
  if(!close)assert.equal(await name.inputValue(),draft);
 }
 await dialog.waitFor({state:'hidden'});
 await frame(page);
 await visibleCenter(add,true);
 await page.keyboard.press('Enter');
 await dialog.waitFor();
 assert.equal(await name.inputValue(),draft);
}
async function visibleCenter(target,requireFocus){
 const info=await target.evaluate(el=>{
  const r=el.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;
  const dock=document.querySelector('.bottomnav');
  const limit=dock.contains(el)||!dock.getClientRects().length?innerHeight:dock.getBoundingClientRect().top;
  return {x,y,label:el.textContent,focus:el===document.activeElement,
   fits:r.top>=-1&&r.bottom<=limit+1&&r.left>=-1&&r.right<=innerWidth+1,
   reachable:el.contains(document.elementFromPoint(x,y))};
 });
 assert.ok(info.fits&&info.reachable&&(!requireFocus||info.focus),JSON.stringify(info));
 return info;
}
async function run(browser,width,height,theme,peopleMode){
 const store=createFieldFixture({campaignPeople:true});
 const server=createApp(store);
 let page;
 try{
  await new Promise((ok,fail)=>{server.once('error',fail);server.listen(4337,'127.0.0.1',ok)});
  page=await browser.newPage({viewport:{width,height},hasTouch:true});
  page.setDefaultTimeout(7500);
  await page.addInitScript(value=>localStorage.setItem('skaz-theme',value),theme);
  if(peopleMode){
   const revision=store.read().revision;
   await verifyPeople(page,width,height,peopleMode==='keyboard');
   assert.equal(store.read().revision,revision);
   console.log(width,height,theme,peopleMode,'OK');
   return;
  }
  const dock=page.locator('.bottomnav'),menu=page.locator('#session-menu-trigger');
  const picker=async()=>{
   await menu.press('Enter');
   await page.locator('#campaign-settings').press('Enter');
   await page.locator('#new-character').waitFor();
  };
  const measure=async()=>{
   await frame(page);
   return dock.evaluate(d=>{
    const current=d.querySelectorAll('[aria-current=page]');
    const a=current[0],r=a.getBoundingClientRect(),left=d.getBoundingClientRect().left+d.clientLeft;
    return {selected:a.dataset.page,count:current.length,offset:d.scrollLeft,
     visible:r.left>=left-1&&r.right<=left+d.clientWidth+1&&r.height>=44,
     focus:document.activeElement.id,overflow:document.documentElement.scrollWidth>innerWidth};
   });
  };
  const check=async route=>{
   const info=await measure();
   assert.equal(info.count,1);assert.equal(info.selected,route);
   assert.ok(info.visible&&!info.overflow,JSON.stringify(info));
   return info;
  };
  const hideCurrent=async()=>{
   await dock.evaluate(d=>d.scrollLeft=d.scrollWidth);
   const info=await measure();
   assert.equal(info.visible,false);return info.offset;
  };
  await page.goto(origin+'/#inventory');
  await page.locator('#sync-status[data-status=ready]').waitFor();
  const hero=page.locator('.play-hero-name strong').first();
  const firstName=await hero.innerText();
  await check('inventory');
  const manual=await hideCurrent();
  await picker();
  await page.keyboard.press('Escape');
  assert.equal((await measure()).offset,manual);
  await picker();await page.locator('#new-character').click();
  await page.locator('#character-name').fill('Лира');
  // The dialog closes before the server acknowledges either command.
  const created=page.waitForResponse(origin+'/api/characters');
  await page.locator('#character-form [type=submit]').tap();
  assert.ok((await created).ok());
  await page.locator('#sync-status[data-status=ready]').waitFor();
  assert.equal(await hero.innerText(),'Лира');
  assert.equal((await check('inventory')).focus,'session-menu-trigger');
  await page.screenshot({path:join(out,'new-'+width+'.png')});

  const switchWhile=async pending=>{
   await picker();
   const held=Promise.withResolvers(),endpoint=origin+'/api/context/select';
   await page.route(endpoint,async route=>{await held.promise;await route.continue();},{times:1});
   const selected=page.waitForResponse(endpoint);
   try{
    const sent=page.waitForRequest(endpoint);
    await page.locator('[data-select-character]:enabled').first().press('Enter');
    await sent;
    await pending();
   }finally{held.resolve()}
   assert.ok((await selected).ok());
   await page.locator('#sync-status[data-status=ready]').waitFor();
  };
  const library=dock.locator('[data-page=library]');
  for(const moveFocus of [false,true]){
   const offset=await hideCurrent();
   let focusedOffset;
   await switchWhile(async()=>{
    assert.equal((await measure()).offset,offset);
    assert.equal(await hero.innerText(),moveFocus?firstName:'Лира');
    if(moveFocus){
     await library.focus();
     focusedOffset=(await measure()).offset;
    }
   });
   assert.equal(await hero.innerText(),moveFocus?'Лира':firstName);
   if(moveFocus){
    assert.equal((await measure()).offset,focusedOffset);
    assert.ok(await library.evaluate(b=>{
     const r=b.getBoundingClientRect();
     return document.activeElement===b&&r.left>=0&&r.right<=document.documentElement.clientWidth+1;
    }));
   }else assert.equal((await check('inventory')).focus,'session-menu-trigger');
  }
  if(width===320){
   // The next breakpoint replaces the dock with a different set of buttons.
   const expectLibrary=async(nav,viewport)=>{
    await page.setViewportSize(viewport);
    const library=page.locator(nav+' [data-page=library]');
    await library.waitFor();
    await frame(page);
    assert.ok(await library.evaluate(b=>{
     const r=b.getBoundingClientRect();
     return b===document.activeElement&&r.top>=0&&r.bottom<=innerHeight+1&&
      r.left>=0&&r.right<=document.documentElement.clientWidth+1&&location.hash==='#inventory';
    }),nav+' must retain focus without opening the library');
   };
   await expectLibrary('.bottomnav',{width:820,height:1180});
   await expectLibrary('.sidebar nav',{width:1180,height:820});
   await expectLibrary('.bottomnav',{width:820,height:1180});
   await switchWhile(async()=>{
    await library.focus();
    await expectLibrary('.sidebar nav',{width:1180,height:820});
   });
   assert.equal(await hero.innerText(),firstName);
   await expectLibrary('.sidebar nav',{width:1180,height:820});
   const toast=page.locator('#toast');
   await toast.waitFor();
   assert.ok(await toast.evaluate(message=>{
    const t=message.getBoundingClientRect();
    const labels=document.querySelectorAll('#inventory-page .inventory-search label');
    return t.width>0&&t.height>0&&labels.length>=2&&Array.from(labels).every(label=>{
     const r=label.getBoundingClientRect();
     return t.bottom<=r.top+1||r.bottom<=t.top+1||t.right<=r.left+1||r.right<=t.left+1;
    });
   }),'hero confirmation must clear both inventory labels');
   await expectLibrary('.bottomnav',{width,height});
   await checkFocusTransfer(page,switchWhile);
   const wide={width:1512,height:982},portrait={width:820,height:1180};
   const focused=async selector=>{
    const button=page.locator(selector);
    await button.waitFor();
    await frame(page);
    assert.ok(await button.evaluate(b=>b===document.activeElement&&location.hash==='#inventory'),
     'Expected focus on '+selector);
   };
   for(const [selector,change] of [
    ['[data-campaign-people-shortcut]',false],['[data-page=map]',false],['[data-page=map]',true]
   ]){
    const source='.sidebar nav '+selector;
    await page.setViewportSize(wide);
    await switchWhile(async()=>{
     await page.locator(source).focus();
     await focused(source);
     await page.setViewportSize(portrait);
     await focused('.bottomnav [data-page=campaign]');
     if(change)await library.focus();
    });
    await focused('.bottomnav [data-page='+(change?'library':'campaign')+']');
    await page.setViewportSize(wide);
    await focused(change?'.sidebar nav [data-page=library]':source);
   }
   await page.setViewportSize({width,height});
  }
  for(const route of ['library','campaign','hero','play','inventory']){
   await page.locator('.bottomnav button[data-page='+route+']').tap();
   await check(route);
   await page.setViewportSize({width:height,height:width});await check(route);
   await page.setViewportSize({width,height});await check(route);
  }
  console.log(width,height,theme,'OK');
 }finally{
  await page?.close();
  if(server.listening){server.closeAllConnections();await new Promise(ok=>server.close(ok))}
  store.close();
 }
}
mkdirSync(out,{recursive:true});
const browser=await chromium.launch({
 ...(engine?{executablePath:engine}:{channel:'msedge'}),
 args:['--blink-settings=minimumFontSize=24'],ignoreDefaultArgs:['--hide-scrollbars']
});
try{
 for(const profile of [[320,700,'polar'],[390,844,'coal'],[360,800,'atlas']])await run(browser,...profile);
 for(const profile of [[744,1133,'atlas','touch'],[720,1080,'coal','touch'],[744,390,'polar','keyboard'],[320,568,'coal','keyboard']])await run(browser,...profile);
}finally{await browser.close()}
