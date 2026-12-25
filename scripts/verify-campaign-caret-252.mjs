import {createQuickAccessFixture} from './quick-access-fixture.mjs';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
if(!process.argv[2])throw Error('Usage: node scripts/verify-campaign-caret-252.mjs PLAYWRIGHT_PACKAGE_JSON [--large-type] [--escape]');
const {chromium}=createRequire(resolve(process.argv[2]))('playwright');
const fixture=createQuickAccessFixture({campaignPeople:true});
const settle=page=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(r)))));

async function keyboard(page,offset){
 await page.evaluate(offset=>{
  const v=visualViewport;
  for(const [key,value] of Object.entries({height:215,offsetTop:offset})){
   if(offset===null)delete v[key];else Object.defineProperty(v,key,{configurable:true,value});
  }
  v.dispatchEvent(new Event(offset?'scroll':'resize'));
 },offset);
 await settle(page);
}

async function delayedHint(page,theme){
 const field=name=>page.locator('.campaign-form [name='+name+']');
 const name='Маяк Речной '+theme;
 await field('name').fill(name);
 await page.locator('#campaign-editor-submit').tap();
 await page.getByRole('button',{name:'К списку персонажей',exact:true}).tap();
 await page.getByRole('button',{name:'Добавить персонажа',exact:true}).tap();
 let release;
 const pending=new Promise(resolve=>release=resolve);
 await page.route('**/api/campaign-people?q=*',async route=>{
  await pending;await route.continue();
 });
 const description=field('description');
 const position=()=>description.evaluate(el=>el.getBoundingClientRect().top);
 let before;
 try{
  await page.setViewportSize({width:320,height:568});
  await field('name').fill(name);
  await field('name').press('Tab');
  await description.fill('Страж у ворот.\n'.repeat(12)+'Читает');
  await description.press('Shift+ArrowLeft');
  await keyboard(page,0);
  before=await position();
 }finally{release();}
 const hint=page.locator('#campaign-name-hint');
 await hint.waitFor();
 await settle(page);
 assert.ok(Math.abs(await position()-before)<=1,'duplicate hint moved the editor');
 assert.deepEqual(await description.evaluate(el=>[document.activeElement===el,el.selectionStart,el.selectionEnd]),[true,185,186]);

 assert.match(await hint.textContent(),/Такое имя уже есть/);
 assert.equal(await page.locator('#campaign-editor-submit').isEnabled(),true);
 // Correcting the name removes the hint before native Tab scrolling finishes.
 await page.keyboard.press('Shift+Tab');
 await settle(page);
 assert.ok(await field('name').evaluate(el=>el===document.activeElement));
 await field('name').fill(name+' II');
 for(const id of ['field-description','field-relation','field-knowledge','field-kind','editor-submit','editor-cancel']){
  await page.keyboard.press('Tab');
  await settle(page);
  const control=await page.evaluate(()=>{
   const el=document.activeElement,box=el.getBoundingClientRect();
   const bounds=document.querySelector('#dialog-content').getBoundingClientRect();
   return [el.id,box.top>=bounds.top-1&&box.bottom<=bounds.bottom+1];
  });
  assert.deepEqual(control,['campaign-'+id,true]);
 }
 assert.ok(await hint.isHidden());
 await keyboard(page,null);
 page.once('dialog',dialog=>dialog.accept());
 await page.keyboard.press('Escape');
 await page.locator('#dialog').waitFor({state:'hidden'});
}

async function repeatEscape(page,theme){
 await page.setViewportSize({width:1512,height:982});
 let posts=0;page.on('request',req=>{if(req.method()==='POST')posts++});
 await page.goto('http://127.0.0.1:4337/#play');
 assert.equal(await page.locator('body').getAttribute('data-theme'),theme);
 const nav=page.locator('.sidebar nav:visible,.bottomnav:visible');
 await nav.locator('[data-campaign-people-shortcut]').tap();
 assert.equal(await page.locator('body').getAttribute('data-theme'),theme);
 const trigger=page.getByRole('button',{name:'Добавить персонажа',exact:true});
 await trigger.tap();
 const field=page.locator('.campaign-form [name=description]');
 const value='Вымышленная запись.\n'.repeat(10)+'Конец';
 await field.fill(value);await field.press('Shift+ArrowLeft');await settle(page);
 for(const [width,height] of [[820,1180],[1180,820],[320,568]]){
  await page.setViewportSize({width,height});await settle(page);
  await keyboard(page,0);
  const question=page.waitForEvent('dialog');
  const escape=page.keyboard.press('Escape');
  const confirm=await question;
  await confirm.dismiss();
  assert.equal(confirm.type(),'confirm');
  await escape;await settle(page);
  assert.ok(await page.locator('#dialog').evaluate(el=>el.open));
  assert.deepEqual(await field.evaluate(e=>[e.value,e.selectionStart,e.selectionEnd,e===document.activeElement]),[value,value.length-1,value.length,true]);
  await keyboard(page,null);
 }
 const question=page.waitForEvent('dialog');
 const escape=page.keyboard.press('Escape');
 const confirm=await question;
 assert.equal(confirm.type(),'confirm');
 await confirm.accept();
 await escape;
 await page.locator('#dialog').waitFor({state:'hidden'});await settle(page);
 assert.ok(await trigger.evaluate(e=>e===document.activeElement));
 assert.equal(await nav.locator('[aria-current=page] [data-ui-icon]').getAttribute('data-ui-icon'),'campaign');
 await trigger.press('Enter');
 assert.equal(await field.inputValue(),value);
 assert.equal(posts,0);
 // A disabled submit control can leave the document body as the keyboard target.
 await page.locator('.campaign-form [name=name]').fill('Гонец '+theme);
 const endpoint='**/api/campaign-people';
 let release,questions=0;
 const pending=new Promise(resolve=>release=resolve);
 page.on('dialog',async dialog=>{questions++;await dialog.dismiss();});
 await page.route(endpoint,async route=>{await pending;await route.continue();});
 const request=page.waitForRequest(endpoint);
 const response=page.waitForResponse(endpoint);
 try{
  await page.locator('#campaign-editor-submit').tap();
  await request;
  for(let i=0;i<4;i++){
   await page.keyboard.press('Escape');
   await settle(page);
   assert.ok(await page.locator('#dialog').evaluate(el=>el.open));
  }
  assert.equal(questions,0);
 }finally{release();}
 assert.equal((await response).status(),200);
 await page.getByRole('button',{name:'Изменить карточку',exact:true}).tap();
 assert.equal(await field.inputValue(),value);
 assert.equal(posts,1);
 console.log(theme,'draft restored without POST, four pending Escapes, one save OK');
}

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
   if(process.argv.includes('--escape')){
    await repeatEscape(page,theme);
    await context.close();
    continue;
   }
   await page.goto(origin+'/#campaign');
   await page.locator('.campaign-sections button[data-target=people]').tap();
   await page.getByRole('button',{name:'Добавить персонажа',exact:true}).tap();
   assert.equal(await page.locator('body').getAttribute('data-theme'),theme);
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
       await keyboard(page,offset);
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
       // The native editor can clip a few pixels of line leading at the bottom.
       else assert.ok(result.bottom>=result.line-1&&result.bottom<=result.height+result.line/4,label);
      }
     }
     assert.equal(await field.inputValue(),value);
    }
   }
   await delayedHint(page,theme);
   console.log(browser.version(),theme,'3 fields × 3 selections × 6 sizes × 3 viewport states + delayed hint + Tab OK');
   await context.close();
  }
 }finally{await browser.close();}
}finally{await fixture.stop();}
