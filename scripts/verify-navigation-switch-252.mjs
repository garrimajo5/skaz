import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdirSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {createFieldFixture} from './field-fixture.mjs';
import {createApp} from '../server/app.mjs';

const [pkg,out,engine]=process.argv.slice(2);
if(!pkg||!out)throw Error('Usage: node scripts/verify-navigation-switch-252.mjs PLAYWRIGHT_PACKAGE REPORT_DIR [CHROMIUM_EXECUTABLE]');
const {chromium}=createRequire(resolve(pkg))('playwright');
const origin='http://127.0.0.1:4337';
const frame=page=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(r)))));
async function run(browser,width,height,theme){
 const store=createFieldFixture({campaignPeople:true});
 const server=createApp(store);
 let page;
 try{
  await new Promise((ok,fail)=>{server.once('error',fail);server.listen(4337,'127.0.0.1',ok)});
  page=await browser.newPage({viewport:{width,height},hasTouch:true});
  page.setDefaultTimeout(7500);
  await page.addInitScript(value=>localStorage.setItem('skaz-theme',value),theme);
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
}finally{await browser.close()}
