import {createHash} from 'node:crypto';
import {writeFileSync,mkdirSync} from 'node:fs';
import {createRequire} from 'node:module';
import {join,resolve} from 'node:path';
import {decodeSource} from './art-derivatives.mjs';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';
import assert from 'node:assert/strict';

const [playwrightPackage,out] = process.argv.slice(2);
if (!playwrightPackage || !out || process.argv.length !== 4) {
  throw new Error('Usage: node scripts/play-filter-selection-review.mjs ABSOLUTE_PLAYWRIGHT_PACKAGE_JSON REPORT_DIR');
}
const {chromium} = createRequire(resolve(playwrightPackage))('playwright');
const fixture = createQuickAccessFixture();
const origin = 'http://127.0.0.1:4337';
const profiles = [{width:320,height:568},{width:430,height:680},{width:1000,height:768},{width:1024,height:768},{width:1180,height:820},{width:1512,height:982}];
const themes = ['polar','coal','atlas'];
const colorModes = ['none','active'];

async function unfocus(page) {
  await page.locator('.play-actions > h2').evaluate(el=>{
    el.tabIndex=-1;
    el.focus({preventScroll:true});
  });
  await page.mouse.move(2,2);
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

async function stripGeometry(page) {
  return page.locator('.play-spell-scopes button').evaluateAll(buttons=>buttons.map(button=>{
    const {x,y,width,height}=button.getBoundingClientRect();
    return [x,y,width,height];
  }));
}

async function sample(button,writeTo) {
  const spec = await button.evaluate(el => {
    const rect=el.getBoundingClientRect();
    const css=getComputedStyle(el);
    const before=getComputedStyle(el,'::before');
    return {
      rect:[rect.x,rect.y,rect.width,rect.height],
      pressed:el.getAttribute('aria-pressed')==='true',
      focusVisible:el.matches(':focus-visible'), hovered:el.matches(':hover'),
      color:css.color,background:css.backgroundColor,border:css.borderTopColor,decoration:css.textDecorationLine,
      pseudo:[before.content,before.backgroundColor,before.borderTopColor],
    };
  });
  assert.equal(spec.focusVisible,false);
  assert.equal(spec.hovered,false);
  const buffer=await button.screenshot({path:writeTo,scale:'css'});
  const bitmap=decodeSource(buffer);
  return {spec,bitmap};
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
  for(const viewport of profiles) for(const theme of themes) for(const forcedColors of colorModes){
    const page=await browser.newPage({viewport,forcedColors});
    page.setDefaultTimeout(7500);
    try{
      await page.addInitScript(theme=>localStorage.setItem('skaz-theme',theme),theme);
      await page.goto(origin+'/#play');
      const action=page.locator('[data-play-spell-scope=action]');
      const combat=page.locator('[data-play-spell-scope=combat]');
      await action.waitFor();
      await action.scrollIntoViewIfNeeded();
      await unfocus(page);
      const basename=theme==='atlas'&&[320,1512].includes(viewport.width)?viewport.width+'-'+forcedColors:null;
      const strip=await stripGeometry(page);
      if(viewport.width>=1000){
        assert.equal(strip.length,7);
        for(const [x,y,w,h] of strip){
          assert.equal(y,strip[0][1],'The consumables shortcut belongs on the filter row');
          assert.ok(w>=44 && h>=44 && x>=0 && x+w<=viewport.width,JSON.stringify({viewport,strip}));
        }
      }
      const before=await sample(action,basename?join(out,basename+'-inactive.png'):undefined);
      assert.equal(before.spec.pressed,false);
      await action.press('Enter');
      assert.equal(await combat.getAttribute('aria-pressed'),'false');
      await unfocus(page);
      const after=await sample(action,basename?join(out,basename+'-selected.png'):undefined);
      assert.equal(after.spec.pressed,true);
      assert.deepEqual(await stripGeometry(page),strip,'Selection must keep neighbouring buttons in place');
      assert.deepEqual(after.spec.rect,before.spec.rect,'Selection must keep the filter geometry');
      assert.deepEqual([after.bitmap.width,after.bitmap.height,after.bitmap.channels],
        [before.bitmap.width,before.bitmap.height,before.bitmap.channels]);
      let changed=0;
      for(let offset=0;offset<after.bitmap.pixels.length;offset+=after.bitmap.channels){
        if(!after.bitmap.pixels.subarray(offset,offset+3).equals(before.bitmap.pixels.subarray(offset,offset+3)))changed++;
      }
      assert.ok(changed>0,JSON.stringify({viewport,theme,forcedColors}));
      if(forcedColors==='active') {
        assert.equal(before.spec.decoration,'none');
        assert.equal(after.spec.decoration,'underline');
      }
      await combat.press('Enter');
      await unfocus(page);
      const reset=await sample(action);
      assert.equal(reset.spec.pressed,false);
      assert.deepEqual(reset.spec.rect,before.spec.rect);
      assert.ok(reset.bitmap.pixels.equals(before.bitmap.pixels),'Clearing selection restores the original appearance');
      const hashes=[before,after].map(state=>createHash('sha256').update(state.bitmap.pixels).digest('hex'));
      assert.equal((await (await fetch(origin+'/api/workspace')).json()).revision,revision);
      results.push({viewport,theme,forcedColors,changed,hashes,before:before.spec,after:after.spec});
    }finally{await page.close();}
  }
  writeFileSync(join(out,'edge.json'),JSON.stringify({browser:browser.version(),results},null,2)+'\n');
}finally{
  await browser?.close();
  await fixture.stop();
}
