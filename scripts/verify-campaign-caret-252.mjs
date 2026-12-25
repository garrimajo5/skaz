import {createQuickAccessFixture} from './quick-access-fixture.mjs';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
if(!process.argv[2])throw Error('Usage: node scripts/verify-campaign-caret-252.mjs PLAYWRIGHT_PACKAGE_JSON [--large-type]');
const {chromium}=createRequire(resolve(process.argv[2]))('playwright');
const fixture=createQuickAccessFixture({campaignPeople:true});
const settle=page=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(r)))));

try{
 await new Promise((ok,fail)=>fixture.server.once('error',fail).listen(4337,'127.0.0.1',ok));
 const origin='http://127.0.0.1:4337';
 const browser=await chromium.launch({
  ...(process.env.SKAZ_QA_ENGINE?{executablePath:process.env.SKAZ_QA_ENGINE}:{channel:'msedge'}),
  args:process.argv.includes('--large-type')?['--blink-settings=minimumFontSize=24']:[]
 });
 try{
  for(const theme of ['polar','coal','atlas']){
   const context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true});
   await context.addInitScript(value=>localStorage.setItem('skaz-theme',value),theme);
   const page=await context.newPage();
   page.setDefaultTimeout(7500);
   await page.goto(origin+'/#campaign');
   await page.locator('.campaign-sections button[data-target=people]').tap();
   await page.getByRole('button',{name:'Добавить персонажа',exact:true}).tap();
   for(const name of ['description','relation','knowledge']){
    const field=page.locator('.campaign-form [name='+name+']');
    for(const mode of ['end','middle','manual']){
     const prefix='Страж у ворот.\n'.repeat(12)+'Читает';
     const value=prefix+(mode==='middle'?'\nПродолжение'.repeat(12):'');
     await field.fill(value);
     await field.press('Control+End');
     if(mode==='middle'){
      await field.press('Control+Home');
      for(let i=0;i<12;i++)await field.press('Control+ArrowDown');
      await field.press('End');
     }
     await field.press('Shift+ArrowLeft');
     if(mode==='manual')await field.evaluate(el=>el.scrollTop=0);
     await settle(page);
     for(const [width,height] of [[390,844],[320,568],[568,320],[820,1180],[1180,820],[390,844]]){
      await page.setViewportSize({width,height});await settle(page);
      for(const offset of [0,(height-215)/2,null]){
       await page.evaluate(offset=>{
        const v=visualViewport;
        for(const [key,value] of Object.entries({height:215,offsetTop:offset})){
         if(offset===null)delete v[key];else Object.defineProperty(v,key,{configurable:true,value});
        }
        v.dispatchEvent(new Event(offset?'scroll':'resize'));
       },offset);
       await settle(page);
       const result=await field.evaluate(el=>{
        const r=el.getBoundingClientRect(),v=visualViewport;
        // A native textarea containing only the prefix gives the last line's bottom.
        const probe=el.cloneNode(false);
        probe.removeAttribute('name');probe.removeAttribute('id');
        probe.style.cssText='position:fixed;visibility:hidden;min-height:0;height:0;padding-block:0;width:'+r.width+'px';
        probe.value=el.value.slice(0,el.selectionEnd);
        el.after(probe);
        const style=getComputedStyle(el);
        const bottom=probe.scrollHeight+parseFloat(style.paddingTop)-el.scrollTop;
        probe.remove();
        return {
         visible:r.top>=v.offsetTop-1&&r.bottom<=v.offsetTop+v.height+1,
         focus:document.activeElement===el,range:[el.selectionStart,el.selectionEnd,el.selectionDirection],
         scroll:el.scrollTop,bottom,line:parseFloat(style.lineHeight),height:el.clientHeight,
        };
       });
       const label=JSON.stringify({theme,name,mode,width,offset,result});
       assert.ok(result.visible&&result.focus,label);
       assert.deepEqual(result.range,[prefix.length-1,prefix.length,'backward'],label);
       if(mode==='manual')assert.equal(result.scroll,0,label);
       else assert.ok(result.bottom>=result.line-1&&result.bottom<=result.height+1,label);
      }
     }
     assert.equal(await field.inputValue(),value);
    }
   }
   console.log(browser.version(),theme,'3 fields × 3 selections × 6 sizes × 3 viewport states OK');
   await context.close();
  }
 }finally{await browser.close();}
}finally{await fixture.stop();}
