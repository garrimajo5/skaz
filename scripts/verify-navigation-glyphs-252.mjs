import assert from 'node:assert/strict';
import {holdEnter} from './hold-enter-252.mjs';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {decodeSource} from './art-derivatives.mjs';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';

if(!process.argv[2])throw Error('Usage: node scripts/verify-navigation-glyphs-252.mjs PLAYWRIGHT_PACKAGE_JSON [--no-fonts] [--dialogs|--taps|--phone|--tablet] [--large-type]');
const {chromium}=createRequire(resolve(process.argv[2]))('playwright');
const fixture=createQuickAccessFixture({campaignPeople:true});
const settle=page=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
const themes=['polar','coal','atlas'];
const targets=[['hero','helmet'],['spells','magic'],['inventory','bag'],['journal','journal'],
 ['quests','flag'],['library','library'],['play','quick'],['map','map'],['campaign','campaign'],['people','people']];

function luminance(rgb){
 const [r,g,b]=rgb.split(',').map(channel=>{
  const value=Number(channel)/255;
  return value<=.04045?value/12.92:((value+.055)/1.055)**2.4;
 });
 return .2126*r+.7152*g+.0722*b;
}

function ink(bytes){
 // Most pixels inside an isolated line icon are its actual painted background.
 const {pixels,channels}=decodeSource(bytes);
 const colors=new Map(),values=[];
 for(let i=0;i<pixels.length;i+=channels){
  const rgb=pixels.subarray(i,i+3).join(',');
  colors.set(rgb,(colors.get(rgb)||0)+1);
  values.push(rgb);
 }
 const bg=luminance([...colors].sort((a,b)=>b[1]-a[1])[0][0]);
 const ratios=values.map(rgb=>{
  const light=luminance(rgb);
  return (Math.max(light,bg)+.05)/(Math.min(light,bg)+.05);
 });
 const mask=ratios.map(r=>Number(r>=3)).join('');
 return {peak:Math.max(...ratios),area:mask.split('1').length-1,mask};
}

const phone=process.argv.includes('--phone');
const tablet=process.argv.includes('--tablet');
assert.ok(['--dialogs','--taps','--phone','--tablet'].filter(mode=>process.argv.includes(mode)).length<=1,'Choose one navigation profile');
const blockFonts=process.argv.includes('--no-fonts');
// The SVG sprite must remain self-contained even when font downloads fail.
function inspectControls(){
 const problems=[];
 const oldGlyph=/[♙✧▣≋⚑◇▤⌕↶☾✎✓✔✕✖✗☑↻⟳⌫]|\p{Extended_Pictographic}/u;
 for(const el of document.querySelectorAll('button, [role=button], nav a')){
  if(!el.getClientRects().length)continue;
  if(oldGlyph.test(el.innerText))problems.push('text '+el.innerText.slice(0,60));
  for(const node of [el,...el.querySelectorAll('span,i')]){
   for(const pseudo of ['::before','::after']){
    const value=getComputedStyle(node,pseudo).content;
    if(oldGlyph.test(value))problems.push(pseudo+' '+value);
   }
  }
 }
 for(const slot of document.querySelectorAll('[data-ui-icon]')){
  const id='skaz-icon-'+slot.dataset.uiIcon;
  const svg=slot.querySelector('svg.ui-icon');
  if(!svg||svg.getAttribute('aria-hidden')!=='true'||svg.getAttribute('focusable')!=='false'
   ||svg.querySelector('use')?.getAttribute('href')!=='#'+id
   ||document.getElementById(id)?.localName!=='symbol')problems.push(id);
 }
 return problems;
}

async function prepare(page,theme){
 const blocked=new Set();
 if(blockFonts)await page.route('**/*',route=>{
  if(route.request().resourceType()!=='font')return route.continue();
  blocked.add(route.request().url());
  return route.abort('failed');
 });
 await page.addInitScript(value=>localStorage.setItem('skaz-theme',value),theme);
 await page.goto('http://127.0.0.1:4337/#play');
 await page.locator('nav [data-page=play][aria-current=page]:visible').waitFor();
 assert.equal(await page.locator('body').getAttribute('data-theme'),theme);
 return blocked;
}

async function checkFonts(page,blocked){
 if(blockFonts){
  await page.evaluate(()=>document.fonts.ready.then(()=>true));
  assert.ok(blocked.size>0,'Expected at least one blocked font');
  assert.equal(await page.evaluate(()=>[...document.fonts].some(font=>font.status==='loaded')),false);
 }
}

function reachable(el){
 const {left,top,width,height}=el.getBoundingClientRect();
 return width>=44&&height>=44&&left>=-1&&top>=-1&&left+width<=document.documentElement.clientWidth+1
  &&top+height<=innerHeight+1&&el.contains(document.elementFromPoint(left+width/2,top+height/2));
}

async function verifyShortReturn(page,trigger,field,close,section){
 for(const [width,height] of [[320,212],[320,240],[340,212],[360,212],[361,212],[390,270],[539,212],[540,212],[541,212],[568,320]]){
  await page.setViewportSize({width,height});
  await settle(page);
  await trigger.press('Enter');
  await field.waitFor();
  await close.press('Enter');
  await field.waitFor({state:'hidden'});
  await settle(page);
  const state=await trigger.evaluate((button,people)=>{
   const r=button.getBoundingClientRect(),style=getComputedStyle(button);
   const ring=parseFloat(style.outlineOffset)+parseFloat(style.outlineWidth);
   const crest=document.getElementById('session-menu-trigger').getBoundingClientRect();
   const dock=document.querySelector('.bottomnav').getBoundingClientRect();
   const heading=button.closest('#campaign-people-toolbar')?.querySelector('h2')?.getBoundingClientRect();
   return {
    titleClear:!people||Boolean(heading&&heading.height>0&&heading.top>=0&&heading.bottom<=dock.top&&
     (heading.top>=crest.bottom||heading.bottom<=crest.top||heading.left>=crest.right)),
    focused:button===document.activeElement&&button.matches(':focus-visible'),
    ring,crestGap:Math.max(r.top-crest.bottom,r.left-crest.right)-ring,
    bottom:dock.top-r.bottom-ring,
    fits:button.scrollWidth<=button.clientWidth&&button.scrollHeight<=button.clientHeight
   };
  },section==='people');
  const label=JSON.stringify({section,width,height,state});
  assert.ok(state.titleClear&&state.focused&&state.ring>0&&state.crestGap>=0&&state.bottom>=0&&state.fits,label);
  assert.ok(await trigger.evaluate(reachable),label);
 }
}

// Model a keyboard followed by a pan without another layout resize.
// Keep a real selection so a replacement input with the same value fails.
async function panInput(page,field,height,label){
 const available=215;
 for(const offset of [0,(height-available)/2,null]){
  await page.evaluate(({available,offset})=>{
   const view=visualViewport;
   for(const [key,value] of Object.entries({height:available,offsetTop:offset})){
    if(offset===null)delete view[key];
    else Object.defineProperty(view,key,{configurable:true,value});
   }
   view.dispatchEvent(new Event(offset?'scroll':'resize'));
  },{available,offset});
  await settle(page);
  await settle(page);
  const state=await field.evaluate(el=>{
   const r=el.getBoundingClientRect(),v=visualViewport;
   const top=v.offsetTop,bottom=top+v.height;
   return {
    selection:[el.value,el.selectionStart,el.selectionEnd,el.selectionDirection],
    focused:document.activeElement===el,space:[r.top-top,bottom-r.bottom],
    exposed:[r.top+2,r.bottom-2].every(y=>document.elementFromPoint(r.left+r.width/2,y)===el)
   };
  });
  assert.deepEqual(state.selection,['Тест',3,4,'backward'],label);
  assert.ok(state.focused&&state.exposed&&Math.min(...state.space)>=-1,
   label+' offset '+offset+' '+JSON.stringify(state));
 }
}

async function dialogs(browser,theme){
 const page=await browser.newPage({viewport:{width:1512,height:982},hasTouch:true});
 page.setDefaultTimeout(7500);
 try{
  const blocked=await prepare(page,theme);
  const nav=page.locator('.sidebar nav:visible,.bottomnav:visible');
  const dialog=page.locator('dialog[open]');
  const close=dialog.getByRole('button',{name:'Закрыть',exact:true});
  const sizes=[[1512,982],[1180,820],[820,1180],[744,1133],[390,844],[320,568],[700,320],[390,270],[700,212],[320,212]];
  let checks=0;
  for(const mode of ['touch','compact-touch','keyboard'])for(const section of ['magic','people']){
   const magic=section==='magic';
   await page.setViewportSize({width:1512,height:982});
   await settle(page);
   await nav.locator(magic?'[data-page=spells]':'[data-campaign-people-shortcut]').tap();
   const trigger=magic?page.locator('#book-add-spell'):page.getByRole('button',{name:'Добавить персонажа',exact:true});
   await trigger.tap();
   const field=dialog.locator(magic?'#play-search-query':'.campaign-form input[name=name]');
   await field.waitFor();
   await page.keyboard.insertText('Тест');
   await page.keyboard.press('Shift+ArrowLeft');
   // Collapse the sidebar directly with the form open, then close on the
   // same narrow screen. The other paths also cover intermediate sizes.
   const compact=mode==='compact-touch';
   const screens=compact?[[320,568]]:sizes;
   for(const [width,height] of screens){
    await page.setViewportSize({width,height});
    await settle(page);
    const label=[theme,section,mode,width,height].join(' ');
    if(height>=320)await panInput(page,field,height,label);
    assert.ok(await close.evaluate(reachable),label);
    assert.equal(await close.locator('svg use[href="#skaz-icon-close"]').count(),1,label);
    assert.deepEqual(await page.evaluate(inspectControls),[],label);
    checks++;
   }
   await field.fill('');
   if(!compact)await page.setViewportSize(mode==='touch'?{width:1512,height:982}:{width:390,height:844});
   await settle(page);
   if(mode!=='keyboard')await close.locator('svg').tap();
   else{
    assert.ok(await field.evaluate(el=>el===document.activeElement),section+' field focus');
    for(let i=0;i<20&&!await close.evaluate(el=>el===document.activeElement);i++){
     await page.keyboard.press('Tab');
     assert.ok(await dialog.evaluate(el=>el.contains(document.activeElement)),section+' escaped dialog');
    }
    assert.ok(await close.evaluate(el=>el===document.activeElement),section+' close unreachable');
    if(!magic){
     await field.fill('Страж');
     let prompts=0;
     const cancel=async prompt=>{prompts++;await prompt.dismiss()};
     page.on('dialog',cancel);
     try{
      await holdEnter(page,close,async()=>{
       assert.equal(prompts,1,'one close prompt per press');
       assert.equal(await field.inputValue(),'Страж');
      });
     }finally{page.off('dialog',cancel)}
     await field.fill('');
    }
    await holdEnter(page,close,async()=>{
     assert.equal(await dialog.count(),0,section+' reopened');
    });
    await settle(page);
    assert.ok(await trigger.evaluate(el=>el===document.activeElement),section+' return focus');
    await page.keyboard.press('Enter');
    await field.waitFor();
    await page.keyboard.press('Escape');
   }
   await dialog.waitFor({state:'hidden'});
   await settle(page);
   assert.ok(await trigger.evaluate(el=>el===document.activeElement),section+' focus');
   assert.ok(await trigger.evaluate(reachable),section+' return target');
   const current=nav.locator('[aria-current=page]');
   const symbol=magic?'magic':mode==='touch'?'people':'campaign';
   assert.equal(await current.count(),1,section+' current route');
   assert.equal(await current.locator('[data-ui-icon='+symbol+']').count(),1,symbol);
   assert.ok(await current.evaluate(reachable),symbol+' current route clipped');
   if(!magic)assert.equal(await page.locator('.campaign-sections [data-target=people]').getAttribute('aria-current'),'page');
   if(mode==='keyboard')await verifyShortReturn(page,trigger,field,close,section);
  }
  await checkFonts(page,blocked);
  console.log(theme,'dialogs',checks);
 }finally{await page.close();}
}

// Sample the browser's own system colors. A dark highlight can have light text or vice versa.
function navigationPalette(button){
 const current=button.getAttribute('aria-current')==='page';
 const probe=document.createElement('span');
 probe.style.color=current?'Canvas':'CanvasText';
 probe.style.backgroundColor=current?'CanvasText':'Canvas';
 probe.style.forcedColorAdjust='none';
 document.body.append(probe);
 try{
  const expected=getComputedStyle(probe),style=getComputedStyle(button);
  const icon=getComputedStyle(button.querySelector('[data-ui-icon]'));
  return {
   text:style.color===expected.color,
   icon:icon.color===expected.color,
   background:style.backgroundColor===expected.backgroundColor,
   current:!current||style.textDecorationLine.includes('underline'),
  };
 }finally{probe.remove();}
}

// A mouse move or an auto-scrolling locator screenshot can hide Chromium's tap overlay.
async function checkTap(page,button,label){
 await button.scrollIntoViewIfNeeded();
 await settle(page);
 const clip=await button.boundingBox();
 assert.ok(clip&&await button.evaluate(reachable),label+' unreachable');
 const scroll=await page.evaluate(()=>scrollY);
 const touch=await page.context().newCDPSession(page);
 try{
  await touch.send('Input.dispatchTouchEvent',{type:'touchStart',
   touchPoints:[{x:clip.x+clip.width/2,y:clip.y+clip.height/2}]});
  await settle(page);
  await page.screenshot({clip,scale:'css'}); // force a painted pressed state before release
  await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  await settle(page);
  // Opening a nested section may scroll to reveal its heading and actions.
  const selected=await button.boundingBox();
  assert.ok(selected&&await button.evaluate(reachable),label+' missing after release');
  // Rounded corners can rasterize differently while Chromium recomposites the button.
  const interior={...selected,y:selected.y+8,height:selected.height-16};
  const capture=async()=>decodeSource(await page.screenshot({clip:interior,scale:'css'})).pixels;
  const first=await capture();
  assert.equal(await button.getAttribute('aria-current'),'page',label+' selection');
  assert.deepEqual(await button.evaluate(navigationPalette),
   {text:true,icon:true,background:true,current:true},label+' selected colors');
  await page.waitForTimeout(500); // compare with the same button after the native overlay fades
  const last=await capture();
  const fixed=await button.evaluate(el=>!!el.closest('.bottomnav'));
  const dy=fixed?0:await page.evaluate(()=>scrollY)-scroll;
  assert.deepEqual(selected,{...clip,y:clip.y-dy},label+' layout shifted');
  assert.deepEqual(await button.boundingBox(),selected,label+' moved after release');
  assert.ok(first.equals(last),label+' changed after release');
 }finally{await touch.detach()}
}

async function taps(browser,theme){
 for(const [width,height,colorScheme,nested] of [
  [320,568,'light',true],[568,320,'dark',true],[700,212,'light',true],
  [390,844,'light',true],[744,1133,'dark',true],
  [1133,744,'light',true],[1512,982,'dark',false],
 ]){
  const page=await browser.newPage({viewport:{width,height},hasTouch:true,forcedColors:'active',colorScheme});
  page.setDefaultTimeout(7500);
  try{
   const blocked=await prepare(page,theme);
   await checkFonts(page,blocked);
   assert.ok(await page.evaluate(()=>matchMedia('(forced-colors: active)').matches));
   const nav=page.locator('.sidebar nav:visible,.bottomnav:visible');
   await nav.locator('[data-page=hero]').tap();
   await settle(page);
   await checkTap(page,nav.locator('[data-page=spells]'),theme+' '+width+' magic');
   const shortcut=nav.locator('[data-campaign-people-shortcut]');
   assert.equal(await shortcut.isVisible(),!nested,theme+' '+width+' people shortcut');
   if(nested)await nav.locator('[data-page=campaign]').tap();
   const people=nested?page.locator('.campaign-sections button[data-target=people]'):shortcut;
   await checkTap(page,people,theme+' '+width+' people');
   if(nested){
    const heading=page.locator('#campaign-section-heading');
    const create=page.getByRole('button',{name:'Добавить персонажа',exact:true});
    for(const control of [heading,create]){
     const state=await control.evaluate(el=>{
      const r=el.getBoundingClientRect();
      const dock=document.querySelector('.bottomnav')?.getBoundingClientRect();
      const end=dock?.height?dock.top:document.documentElement.clientHeight;
      return {top:r.top,bottom:end-r.bottom,hit:el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2))};
     });
     assert.ok(state.top>=0&&state.bottom>=0&&state.hit,JSON.stringify({theme,width,state}));
    }
   }
   console.log(theme,width,'stable taps',colorScheme);
  }finally{await page.close()}
 }
}


async function rotateFocus(page,button,width,height,label,id){
 const route=page.url();
 const current=page.locator('.sidebar nav:visible,.bottomnav:visible').locator('[aria-current=page]');
 const active=await current.getAttribute('data-page');
 assert.ok(active,label);
 const selected=await button.getAttribute('aria-current');
 await button.focus();
 await page.keyboard.press('Shift+Tab');
 await page.keyboard.press('Tab');
 for(const size of [{width,height},{width:height,height:width},{width,height}]){
  await page.setViewportSize(size);
  await settle(page);
  await settle(page);
  assert.equal(page.url(),route,label);
  assert.equal(await current.getAttribute('data-page'),active,label+' active section');
  assert.equal(await button.getAttribute('aria-current'),selected,label+' selection');
  // Re-resolve the visible button after the sidebar and dock trade places.
  const state=await button.evaluate(el=>{
   const r=el.getBoundingClientRect();
   const icon=el.querySelector('[data-ui-icon]').getBoundingClientRect();
   const clear=[r.top+3,r.bottom-3,icon.top+2,icon.bottom-2].every(y=>
    el.contains(document.elementFromPoint(icon.left+icon.width/2,y)));
   const painted=[icon.left+2,icon.right-2].every(x=>el.contains(document.elementFromPoint(x,icon.top+icon.height/2)));
   return {painted,focus:el===document.activeElement&&el.matches(':focus-visible'),clear,x:r.left,y:r.top,w:r.width,h:r.height};
  });
  assert.ok(state.focus&&state.clear&&state.painted&&await button.evaluate(reachable),JSON.stringify({label,size,state}));
  if(tablet){
   const clip=await button.locator('[data-ui-icon='+id+'] svg').boundingBox();
   assert.ok(clip&&clip.width>0&&clip.height>0,label);
   const {area}=ink(await page.screenshot({clip,scale:'css'}));
   assert.ok(area>=20,label+' after resize '+size.width+' pixels='+area);
  }
 }
}

async function sample(browser,theme,forcedColors,width,height){
 const colorScheme=forcedColors==='active'&&(width===1320||width===820)?'dark':'light';
 const page=await browser.newPage({viewport:{width,height},hasTouch:true,forcedColors,colorScheme});
 page.setDefaultTimeout(7500);
 try{
  const blocked=await prepare(page,theme);
  assert.equal(await page.evaluate(()=>matchMedia('(forced-colors:active)').matches),forcedColors==='active');
  const nav=page.locator('.sidebar nav:visible,.bottomnav:visible');
  const metrics=[];
  const shapes=[new Set(),new Set()];
  for(const [route,id] of targets){
   const shortcut=nav.locator('button[data-campaign-people-shortcut]');
   const nested=route==='people'&&(width<1320||height<900);
   if(nested)assert.equal(await shortcut.isVisible(),false);
   const button=route!=='people'?nav.locator('button[data-page='+route+']'):
    nested?page.locator('.campaign-sections button[data-target=people]'):shortcut;
   if(route==='people')assert.equal((await button.innerText()).trim(),'Персонажи');
   if(route==='map'&&!await button.isVisible())continue;
   const glyph=button.locator('[data-ui-icon='+id+'] svg');
   for(const selected of [0,1]){
    if(selected)await (nested?glyph:button).tap();
    await page.mouse.move(1,1);
    await settle(page);
    const label=[theme,forcedColors,width,route,selected].join(' ');
    if(blockFonts&&selected)assert.deepEqual(await page.evaluate(inspectControls),[],label);
    assert.equal(await button.getAttribute('aria-current')==='page',Boolean(selected),label);
    if(nested)assert.equal(await nav.locator('[data-page=campaign]').getAttribute('aria-current'),'page');
    assert.ok(await button.isVisible(),label+' hidden');
    if(forcedColors==='active'){
     assert.deepEqual(await button.evaluate(navigationPalette),
      {text:true,icon:true,background:true,current:true},label+' '+colorScheme+' system colors');
    }
    if((phone||tablet)&&['hero','spells','people'].includes(route)){
     await rotateFocus(page,button,width,height,label,id);
    }
    await button.scrollIntoViewIfNeeded();
    await settle(page);
    const clip=await glyph.boundingBox();
    assert.ok(clip&&clip.width>0&&clip.height>0,label+' '+JSON.stringify(clip));
    assert.ok(await glyph.evaluate(el=>{
     const r=el.getBoundingClientRect();
     return el.closest('button').contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
    }),label+' obstructed');
    const {peak,area,mask}=ink(await page.screenshot({clip,scale:'css'}));
    assert.ok(area>=20,label+' pixels='+area+' peak='+peak);
    assert.ok(!shapes[selected].has(mask),label+' duplicate painted shape');
    if(process.env.SKAZ_QA_SCREENSHOTS&&selected&&theme==='polar'&&width===1512&&['hero','spells','people'].includes(route)){
     await nav.screenshot({path:resolve(process.env.SKAZ_QA_SCREENSHOTS,id+'-'+forcedColors+'.png')});
    }
    if(forcedColors==='active'&&selected&&route==='spells'){
     await page.keyboard.press('Shift+Tab');
     await page.keyboard.press('Tab');
     await settle(page);
     assert.ok(await button.evaluate(el=>{
      const s=getComputedStyle(el);
      const dock=el.closest('.bottomnav');
      const ring=(style,min)=>style.outlineStyle!=='none'&&parseFloat(style.outlineWidth)>=min&&
       style.outlineColor!==s.backgroundColor&&style.outlineColor===s.color;
      return document.activeElement===el&&el.matches(':focus-visible')&&
       ring(s,dock?1:2)&&(!dock||ring(getComputedStyle(el.querySelector('[data-ui-icon]')),2))&&
       Math.min(parseFloat(s.paddingInlineStart),parseFloat(s.paddingInlineEnd))>=-parseFloat(s.outlineOffset);
     }),label+' keyboard focus ring');
    }
    shapes[selected].add(mask);
    metrics.push({peak,area});
   }
  }
  assert.equal(await page.locator('.campaign-sections button[data-target=people]').getAttribute('aria-current'),'page');
  await checkFonts(page,blocked);
  return metrics;
 }finally{await page.close();}
}

try{
 await new Promise((ok,fail)=>fixture.server.once('error',fail).listen(4337,'127.0.0.1',ok));
 const revision=async()=>(await (await fetch('http://127.0.0.1:4337/api/workspace')).json()).revision;
 const before=await revision();
 const browser=await chromium.launch({...(process.env.SKAZ_QA_ENGINE?{executablePath:process.env.SKAZ_QA_ENGINE}:{channel:'msedge'}),args:process.argv.includes('--large-type')?['--blink-settings=minimumFontSize=24']:[],ignoreDefaultArgs:['--hide-scrollbars']});
 try{
  if(process.argv.includes('--taps')){
   for(const theme of themes)await taps(browser,theme);
  }else if(process.argv.includes('--dialogs')){
   for(const theme of themes)await dialogs(browser,theme);
  }else for(const theme of themes)for(const mode of ['none','active']){
   const rows=[];
   const sizes=tablet?[[820,1180],[1180,820]]:phone?[[320,568],[568,320]]:[[1512,982],[1320,900],[1180,820],[820,1180],[390,844]];
   for(const [w,h] of sizes)rows.push(...await sample(browser,theme,mode,w,h));
   assert.equal(rows.length,tablet?38:phone?36:96);
   console.log(theme,mode,rows.length,'min area',Math.min(...rows.map(r=>r.area)),'min peak',Math.min(...rows.map(r=>r.peak)).toFixed(2));
  }
  assert.equal(await revision(),before);
 }finally{await browser.close();}
}finally{await fixture.stop();}
