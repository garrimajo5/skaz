import {createHash} from 'node:crypto';
import {writeFileSync,mkdirSync} from 'node:fs';
import {createRequire} from 'node:module';
import {join,resolve} from 'node:path';
import {decodeSource} from './art-derivatives.mjs';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';
import assert from 'node:assert/strict';

const [playwrightPackage,out,option] = process.argv.slice(2);
if (!playwrightPackage || !out || (option && option !== '--campaign') || process.argv.length > 5) {
  throw new Error('Usage: node scripts/workspace-selected-navigation-review.mjs ABSOLUTE_PLAYWRIGHT_PACKAGE_JSON REPORT_DIR [--campaign]');
}
const {chromium} = createRequire(resolve(playwrightPackage))('playwright');
const campaign = option === '--campaign';
const fixture=createQuickAccessFixture({campaignPeople:campaign});
const origin='http://127.0.0.1:4337';
const profiles=[
  {width:320,height:568,nav:'.bottomnav'},
  {width:820,height:1180,nav:'.bottomnav'},
  {width:1180,height:820,nav:'.sidebar nav'},
  {width:1512,height:982,nav:'.sidebar nav'},
];
const themes=['polar','coal','atlas'];
const colorModes=['none','active'];

async function unfocus(page) {
  await page.evaluate(()=>{
    const main=document.querySelector('main');
    main.tabIndex=-1;
    main.focus({preventScroll:true});
  });
  await page.mouse.move(2,2);
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
}

async function sample(button,writeTo) {
  const spec=await button.evaluate(el=>{
    const rect=el.getBoundingClientRect();
    const css=getComputedStyle(el);
    const icon=el.querySelector('[data-ui-icon]');
    return {rect:[rect.x,rect.y,rect.width,rect.height],
      current:el.getAttribute('aria-current'),
      focusVisible:el.matches(':focus-visible'), hovered:el.matches(':hover'),
      color:css.color,background:css.backgroundColor,border:css.borderTopColor,decoration:css.textDecorationLine,
      icon:icon&&getComputedStyle(icon).color};
  });
  assert.equal(spec.focusVisible,false);
  assert.equal(spec.hovered,false);
  const buffer=await button.screenshot({path:writeTo,scale:'css'});
  return {spec,bitmap:decodeSource(buffer)};
}

function compare(before,after) {
  assert.deepEqual(after.spec.rect,before.spec.rect,'Changing routes must keep the navigation button rect');
  assert.deepEqual([after.bitmap.width,after.bitmap.height,after.bitmap.channels],
    [before.bitmap.width,before.bitmap.height,before.bitmap.channels]);
  let changed=0;
  for(let offset=0;offset<after.bitmap.pixels.length;offset+=after.bitmap.channels){
    if(!after.bitmap.pixels.subarray(offset,offset+3).equals(before.bitmap.pixels.subarray(offset,offset+3)))changed++;
  }
  return {changed, hashes:[before,after].map(state=>createHash('sha256').update(state.bitmap.pixels).digest('hex'))};
}

let browser;
try {
  await new Promise((ok,fail)=>{
    fixture.server.once('error',fail);
    fixture.server.listen(4337,'127.0.0.1',ok);
  });
  mkdirSync(out,{recursive:true});
  browser=await chromium.launch({channel:'msedge'});
  const revision=(await (await fetch(origin+'/api/workspace')).json()).revision;
  const results=[];
  for(const {width,height,nav} of profiles) for(const theme of themes) for(const forcedColors of colorModes){
    const viewport={width,height};
    const page=await browser.newPage({viewport,forcedColors,hasTouch:campaign && width<900});
    page.setDefaultTimeout(7500);
    try{
      await page.addInitScript(theme=>localStorage.setItem('skaz-theme',theme),theme);
      const routes = campaign ? [
        {scope:'campaign', start:'#campaign', end:'#campaign', current:'.campaign-sections button[data-target=people]',
          previous:'.campaign-sections button[data-target=overview]', inactive:'false'},
      ] : [
        {scope:'workspace', start:'#play', end:'#hero', current:nav+' button[data-page=hero]',
          previous:nav+' button[data-page=play]', inactive:'false'},
        {scope:'profile', start:'#hero', end:'#spells', current:nav+' button[data-page=spells]',
          previous:nav+' button[data-page=hero]', inactive:'false'},
      ];
      for (const route of routes) {
        await page.goto(origin+'/'+route.start);
        const current=page.locator(route.current);
        const previous=page.locator(route.previous);
        await current.waitFor();
        await current.scrollIntoViewIfNeeded();
        await unfocus(page);
        const basename=theme==='atlas'&&[320,1512].includes(width)?route.scope+'-'+width+'-'+forcedColors:null;
        const before=await sample(current,basename?join(out,basename+'-inactive.png'):undefined);
        assert.equal(before.spec.current,route.inactive);
        await current.press('Enter');
        await page.waitForURL(origin+'/'+route.end);
        await page.waitForFunction(selector => document.querySelector(selector)?.getAttribute('aria-current') === 'page',route.current);
        assert.equal(await previous.getAttribute('aria-current'),route.inactive);
        const peopleShortcut=page.locator(nav+' [data-campaign-people-shortcut]');
        const separatePeople=campaign&&await peopleShortcut.isVisible();
        const parentRoute=campaign?'campaign':route.end.slice(1);
        const parent=page.locator(nav+' button[data-page='+parentRoute+']');
        assert.equal(await parent.getAttribute('aria-current'),separatePeople?'false':'page');
        if(separatePeople)assert.equal(await peopleShortcut.getAttribute('aria-current'),'page');
        await unfocus(page);
        const after=await sample(current,basename?join(out,basename+'-selected.png'):undefined);
        assert.equal(after.spec.current,'page');
        const comparison=compare(before,after);
        assert.ok(comparison.changed>0,JSON.stringify({route:route.scope,viewport,theme,forcedColors}));
        if (forcedColors==='active') {
          assert.equal(before.spec.decoration,'none');
          assert.equal(after.spec.decoration,'underline');
          assert.equal(await previous.evaluate(el=>getComputedStyle(el).textDecorationLine),'none');
        }
        let tappedReturn = false;
        if (campaign && width<900) {
          await previous.tap();
          await page.waitForFunction(selector => document.querySelector(selector)?.getAttribute('aria-current') === 'page',route.previous);
          assert.equal(await current.getAttribute('aria-current'),route.inactive);
          tappedReturn = true;
        }
        results.push({scope:route.scope,viewport,nav,theme,forcedColors,...comparison,...(campaign ? {tappedReturn} : {})});
      }
    }finally{await page.close();}
  }
  assert.equal((await (await fetch(origin+'/api/workspace')).json()).revision,revision);
  writeFileSync(join(out,'edge.json'),JSON.stringify({browser:browser.version(),results},null,2)+'\n');
}finally{
  await browser?.close();
  await fixture.stop();
}
