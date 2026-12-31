import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import {mkdirSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {decodeSource} from './art-derivatives.mjs';
import {createFieldFixture} from './field-fixture.mjs';
import {createApp} from '../server/app.mjs';

const [pkg,out,executablePath]=process.argv.slice(2);
if(!pkg||!out)throw Error('Usage: node scripts/verify-turn-heading-252.mjs PLAYWRIGHT_PACKAGE REPORT_DIR [CHROMIUM_EXECUTABLE]');
const {chromium}=createRequire(resolve(pkg))('playwright');
const store=createFieldFixture(),server=createApp(store),before=store.read();
const origin='http://127.0.0.1:4337';
mkdirSync(out,{recursive:true});

async function checkRoundAlignment(page){
 const layout=await page.locator('#play-next-round').evaluate(button=>{
  const mid=rect=>(rect.top+rect.bottom)/2;
  const textMid=selector=>{
   const range=document.createRange();
   range.selectNodeContents(button.querySelector(selector));
   return mid(range.getBoundingClientRect());
  };
  return {
   stacked:matchMedia('(max-width: 440px)').matches,
   center:mid(button.getBoundingClientRect()),
   plus:mid(button.querySelector('svg').getBoundingClientRect()),
   title:textMid('.heading-action-label'), number:textMid('#play-round-label')
  };
 });
 const {stacked,center,plus,title,number}=layout;
 const info=JSON.stringify(layout);
 assert.ok(Math.abs(plus-center)<=1,info);
 assert.ok(Math.abs((title+number)/2-center)<=1,info);
 assert.ok(stacked?title<center&&number>center:Math.abs(title-number)<=1,info);
}

async function checkRoundTouch(browser,width,height,colorScheme,large){
 const page=await browser.newPage({viewport:{width,height},hasTouch:true,forcedColors:'active',colorScheme});
 try{
  await page.goto(origin+'/#play');
  await page.locator('#sync-status[data-status=ready]').waitFor();
  await page.locator('#play-battle-toggle').tap();
  const next=page.locator('#play-next-round');
  await next.tap();
  assert.equal(await page.locator('#play-round-label').textContent(),'2');
  // Compare the number itself, excluding the button border and the plus icon.
  const clip=await page.locator('#play-round-label').boundingBox();
  const ink=async state=>{
   const path=join(out,`round-${width}-${colorScheme}-${large}-${state}.png`);
   const {pixels,channels}=decodeSource(await page.screenshot({clip,path}));
   let dark=0,light=0;
   for(let i=0;i<pixels.length;i+=channels){
    if(pixels[i]<64)dark++;
    if(pixels[i]>191)light++;
   }
   return Math.min(dark,light);
  };
  const first=await ink('tap');
  await page.waitForTimeout(500);
  const last=await ink('settled');
  assert.ok(last>0&&first>=last*.8,`round label ${width} ${colorScheme}: ${first}/${last}`);
  await checkRoundAlignment(page);
  // Restore a synthetic battle immediately before the fourth digit appears.
  await page.evaluate(()=>{
   const key=Object.keys(sessionStorage).find(name=>name.startsWith('skaz-play-battle-v1:'));
   const state=JSON.parse(sessionStorage.getItem(key));
   sessionStorage.setItem(key,JSON.stringify({...state,round:999}));
  });
  await page.reload();
  await next.waitFor();
  assert.equal(await page.locator('#play-round-label').textContent(),'999');
  const before=await next.boundingBox();
  await next.tap();
  assert.equal(await page.locator('#play-round-label').textContent(),'1000');
  assert.deepEqual(await next.boundingBox(),before);
  await checkRoundAlignment(page);
  if(width===320){
   for(const edge of [440,441,width]){
    await page.setViewportSize({width:edge,height});
    await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))));
    await checkRoundAlignment(page);
   }
  }
  await page.locator('#play-battle-end').tap();
  await page.locator('#play-battle-toggle').waitFor();
 }finally{await page.close()}
}

async function measure(page,battle){
 const result=await page.locator('.play-turn-card').evaluate(card=>{
  const heading=card.querySelector('h2'),text=heading.firstChild;
  const words=[...text.data.matchAll(/\S+/gu)].map(match=>{
   const range=document.createRange();
   range.setStart(text,match.index);
   range.setEnd(text,match.index+match[0].length);
   return range.getClientRects().length;
  });
  const mode=card.querySelector('.play-turn-mode');
  const labels=[...mode.children].filter(el=>getComputedStyle(el).visibility==='visible').map(el=>el.textContent);
  const counters=[...card.querySelectorAll('.play-turn-counts button')].map(button=>{
   const {x,y,width,height}=button.getBoundingClientRect();
   const caption=document.createRange();
   caption.selectNodeContents(button.querySelector('.play-turn-caption'));
   const label=caption.getBoundingClientRect();
   const inset=Math.min(label.left-x,x+width-label.right);
   return [x,y,width,height,inset];
  });
  return {words,labels,counters,overflow:card.scrollWidth-card.clientWidth};
 });
 assert.deepEqual(result.words,[1,1],'Keep each word in Экономика хода intact');
 assert.deepEqual(result.labels,[battle?'В бою':'Вне боя']);
 assert.equal(result.counters.length,4);
 assert.ok(result.overflow<=1);
 for(const [x,y,width,height,inset] of result.counters){
  assert.ok(inset>=3.9,JSON.stringify({x,y,width,height,inset,battle}));
 }
 return result.counters;
}

async function checkShortTurn(browser,theme,large){
 const page=await browser.newPage({viewport:{width:320,height:568},hasTouch:true});
 try{
  await page.addInitScript(value=>localStorage.setItem('skaz-theme',value),theme);
  await page.goto(origin+'/#play');
  await page.locator('#sync-status[data-status=ready]').waitFor();
  await page.locator('#play-battle-toggle').tap();
  await page.locator('#play-next-round').waitFor();
  const group=page.locator('.play-turn-counts');
  for(const [width,height] of [[568,320],[568,250],[480,300],[360,300],[320,568]]){
   await page.setViewportSize({width,height});
   await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
   await group.evaluate(el=>el.scrollIntoView({block:'start'}));
   const boxes=await group.evaluate(async el=>{
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    const dock=document.querySelector('.bottomnav').getBoundingClientRect();
    return [...el.querySelectorAll('button')].map(button=>{
     const r=button.getBoundingClientRect();
     const text=document.createRange();
     text.selectNodeContents(button.querySelector('.play-turn-caption'));
     const label=text.getBoundingClientRect();
     return {top:r.top,kind:button.dataset.playTurnCounter,
      visible:r.top>=0&&r.bottom<=dock.top&&r.left>=0&&r.right<=document.documentElement.clientWidth&&
       r.width>=44&&r.height>=44&&label.left>=r.left&&label.right<=r.right&&label.bottom<=r.bottom&&
       button.contains(document.elementFromPoint(label.x+label.width/2,label.y+label.height/2))};
    });
   });
   const info=JSON.stringify({theme,large,width,height,boxes});
   assert.equal(boxes.length,4,info);
   assert.ok(boxes.every(box=>box.visible),info);
   if(width===568)assert.equal(new Set(boxes.map(box=>box.top)).size,1,info);
  }
  await page.locator('#play-battle-end').tap();
  await page.locator('#play-battle-toggle').waitFor();
 }finally{await page.close()}
}


async function checkTabPath(page,expectedCount){
 const start=page.locator('#play-battle-toggle');
 await start.focus();
 // Compare the actual controls, since adjacent slots have identical names.
 const path=[];
 const positions=await page.evaluateHandle(()=>new Map());
 for(const [key,last] of [['Tab','play-summons'],['Shift+Tab','play-battle-toggle']]){
  let count=0;
  for(;;){
   assert.ok(++count<=expectedCount,'Unexpected focus loop before '+last);
   await page.keyboard.press(key);
   const item=await positions.evaluate(async seen=>{
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    const el=document.activeElement,box=el.getBoundingClientRect();
    const nav=document.querySelector('.bottomnav'),rail=el.closest('#quick-resource-list')?.getBoundingClientRect();
    const bottom=nav?.getClientRects().length?nav.getBoundingClientRect().top:innerHeight;
    if(!seen.has(el))seen.set(el,seen.size);
    return {
     id:el.id,position:seen.get(el),
     label:(el.getAttribute('aria-label')||el.innerText||el.title||'').trim(),
     hit:el.contains(document.elementFromPoint(box.x+box.width/2,box.y+box.height/2)),
     visible:box.top>=-1&&box.bottom<=bottom+1&&box.left>=Math.max(0,rail?.left??0)-1&&
      box.right<=Math.min(innerWidth,rail?.right??innerWidth)+1
    };
   });
   assert.ok(item.label&&item.hit&&item.visible,key+' '+JSON.stringify(item));
   if(item.id===last)break;
   if(key==='Tab')path.push(item.position);
   else assert.equal(item.position,path.pop(),'Reverse path differs at '+item.label);
  }
  assert.equal(count,expectedCount,'Missing stop on '+key);
 }
 await positions.dispose();
 assert.equal(path.length,0);
}

async function checkCommands(browser,width,height,theme,large,longList=false){
 const page=await browser.newPage({viewport:{width,height},hasTouch:true});
 page.setDefaultTimeout(7500);
 const settle=()=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
 const errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 async function visible(control){
  await settle();
  const geometry=await control.evaluate(el=>{
   const box=el.getBoundingClientRect(),dock=document.querySelector('.bottomnav');
   const limit=dock?.getClientRects().length?dock.getBoundingClientRect().top:innerHeight;
   return {id:el.id,focus:document.activeElement===el,top:box.top,bottom:box.bottom,limit,
    hit:el.contains(document.elementFromPoint(box.x+box.width/2,box.y+box.height/2))};
  });
  assert.ok(geometry.hit&&geometry.focus&&geometry.top>=-1&&geometry.bottom<=geometry.limit+1,
   JSON.stringify({viewport:page.viewportSize(),large,...geometry}));
 }
 try{
  await page.addInitScript(value=>localStorage.setItem('skaz-theme',value),theme);
  await page.goto(origin+'/#play');
  await page.locator('#sync-status[data-status=ready]').waitFor();
  await page.evaluate(()=>document.fonts.ready);
  const skip=page.locator('#skip-to-summons'),summons=page.locator('#play-summons');
  const compact=width<1000;
  if(!large&&!longList&&[744,768,810,820].includes(width)){
   await settle();
   const panel=await page.locator('#quick-resource-list').evaluate(list=>{
    const buttons=[...list.querySelectorAll('.resource-dots button')];
    const rect=list.getBoundingClientRect();
    return {count:buttons.length,overflow:list.scrollWidth-list.clientWidth,
     reachable:buttons.every(button=>{
      const b=button.getBoundingClientRect();
      return b.width>=44&&b.height>=44&&b.left>=rect.left&&b.right<=rect.right&&
       button.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2));
     })};
   });
   assert.deepEqual(panel,{count:13,overflow:0,reachable:true},JSON.stringify({width,theme,panel}));
   await page.locator('#quick-tools-toggle').tap();
   const menu=await page.locator('.quick-tools-panel').boundingBox();
   assert.ok(menu&&menu.x>=0&&menu.x+menu.width<=width);
   await page.locator('#quick-tools-toggle').tap();
  }
  if(compact){
   assert.equal(await skip.evaluate(el=>getComputedStyle(el).pointerEvents),'none');
   const rects=()=>page.evaluate(()=>['rest','quick-resource-list','play-summons'].map(id=>{
    const el=document.getElementById(id),box=el.getBoundingClientRect();
    return [box.x+scrollX,box.y+scrollY,box.width,box.height];
   }));
   await settle();
   await page.locator('#play-battle-toggle').focus();
   const layout=await rects();
   for(let i=0;i<4;i++)await page.keyboard.press('Tab');
   await visible(skip);
   assert.deepEqual(await rects(),layout);
   const ratio=await skip.evaluate(el=>{
    const lum=color=>color.match(/[\d.]+/g).slice(0,3).reduce((sum,n,i)=>{
     const v=Number(n)/255;
     return sum+[0.2126,0.7152,0.0722][i]*(v<=0.04045?v/12.92:((v+0.055)/1.055)**2.4);
    },0);
    const css=getComputedStyle(el),a=lum(css.color),b=lum(css.backgroundColor);
    return (Math.max(a,b)+0.05)/(Math.min(a,b)+0.05);
   });

   assert.ok(ratio>=4.5);
   if(width===320&&large)await page.screenshot({path:join(out,'summons-shortcut.png')});
   await page.keyboard.press('Enter');
   await visible(summons);
   const dialog=page.locator('#dialog[open]');
   assert.equal(await dialog.count(),0);
   // Rotate once on the trigger and again with the roster open, before dismissing it.
   await page.setViewportSize({width:height,height:width});
   await visible(summons);
   await page.keyboard.press('Enter');
   await dialog.locator('#play-summon-form').waitFor();
   await page.setViewportSize({width,height});await settle();
   assert.ok(await dialog.evaluate(el=>el.contains(document.activeElement)));
   await page.keyboard.press('Escape');
   await dialog.waitFor({state:'hidden'});
   await visible(summons);
   await page.locator('#workspace-wallet').focus();
   await page.keyboard.press('Tab');await visible(skip);
   await page.setViewportSize({width:height,height:width});
   await visible(height>=1000?summons:skip);
   await page.setViewportSize({width,height});await settle();
  }else assert.equal(await skip.isVisible(),false);
  // Fixed fixture: the narrow layout adds the shortcut plus 16 resource stops.
  // Wide screens also have a keyboard shortcut to the resource rail.
  await checkTabPath(page,compact?(longList?68:21):5);
  if(longList){
   assert.equal(await page.locator('#quick-resource-list button:visible').count(),60);
   return;
  }
  if(width===1512){
   const toggle=page.locator('#play-resource-toggle');
   for(const [w,h] of [[744,1133],[820,1180],[390,844],[568,320],[320,568]]){
    await toggle.tap();
    assert.equal(await toggle.getAttribute('aria-expanded'),'false');
    await page.setViewportSize({width:w,height:h});await settle();
    assert.equal(await skip.isVisible(),false,'nothing to skip while collapsed');
    await page.locator('#workspace-wallet').focus();
    await page.keyboard.press('Tab');await visible(toggle);
    await page.keyboard.press('Tab');await visible(summons);
    await page.keyboard.press('Shift+Tab');await visible(toggle);
    await page.keyboard.press('Enter');await visible(page.locator('#quick-resource-list'));
    await page.locator('#workspace-wallet').focus();
    await page.keyboard.press('Tab');await visible(skip);
    await page.keyboard.press('Space');await visible(summons);
    await page.setViewportSize({width,height});await settle();
    assert.equal(await toggle.getAttribute('aria-expanded'),'true');
    await toggle.tap();
    await page.setViewportSize({width:w,height:h});await settle();
    await page.locator('#workspace-wallet').focus();
    await page.keyboard.press('Tab');await visible(toggle);
    const y=await page.evaluate(()=>scrollY);
    await toggle.tap();await settle();
    assert.equal(await toggle.getAttribute('aria-expanded'),'true');
    assert.equal(await page.evaluate(()=>scrollY),y,'tap should not scroll');
    await page.setViewportSize({width,height});await settle();
   }
  }
  for(const id of ['play-battle-toggle','play-next-round','play-battle-end','play-summons']){
   const control=page.locator('#'+id);
   await control.evaluate(el=>{el.scrollIntoView({block:'center',behavior:'instant'});el.focus({preventScroll:true});});
   await visible(control);
   await page.setViewportSize({width:height,height:width});
   await visible(control);
   if(id==='play-next-round')await checkRoundAlignment(page);
   if(id==='play-summons'){
    if(width===320&&large)await page.screenshot({path:join(out,'summons-rotation.png')});
    await page.keyboard.press('Enter');
    await page.locator('#dialog[open]').waitFor();
    await page.keyboard.press('Escape');
    await visible(control);
   }
   await page.setViewportSize({width,height});
   await visible(control);
   if(id!=='play-summons')await page.keyboard.press('Enter');
   if(id==='play-next-round')assert.equal(await page.locator('#play-round-label').textContent(),'2');
   if(id==='play-battle-end')await page.locator('#play-battle-toggle').waitFor();
  }
  if(width===320){
   await page.evaluate(()=>scrollTo({top:document.documentElement.scrollHeight,behavior:'instant'}));await settle();
   assert.ok(await page.evaluate(()=>document.querySelector('#play-summons').getBoundingClientRect().bottom<0),'manual scroll must hide trigger');
   await page.setViewportSize({width:height,height:width});await settle();
   assert.ok(await page.evaluate(()=>document.querySelector('#play-summons').getBoundingClientRect().bottom<0),'rotation undid manual scroll');
  }
  assert.deepEqual(errors,[]);
  console.log('commands',width,height,theme,large?'large':'normal','OK');
 }finally{await page.close();}
}

async function check(browser,width,height,theme,large){
 const page=await browser.newPage({viewport:{width,height},hasTouch:true});
 try{
  await page.addInitScript(value=>localStorage.setItem('skaz-theme',value),theme);
  await page.goto(origin+'/#play');
  await page.locator('#sync-status[data-status=ready]').waitFor();
  await page.evaluate(()=>document.fonts.ready);
  const shot=async label=>{
   if(width!==1000&&width!==1512)return;
   // Element screenshots implicitly scroll a tall card into view.
   const clip=await page.locator('.play-turn-heading').boundingBox();
   await page.screenshot({clip,path:join(out,[width,large?'large':'normal',label].join('-')+'.png')});
  };
  await shot('outside');
  const positions=await measure(page,false);
  await page.locator('#play-battle-toggle').press('Enter');
  await page.locator('#play-next-round').waitFor();
  await shot('active');
  await checkRoundAlignment(page);
  assert.deepEqual(await measure(page,true),positions,'Start');
  await page.locator('#play-next-round').press('Enter');
  assert.equal(await page.locator('#play-round-label').textContent(),'2');
  assert.deepEqual(await measure(page,true),positions,'Round');
  await page.locator('#play-battle-end').press('Enter');
  await page.locator('#play-battle-toggle').waitFor();
  assert.deepEqual(await measure(page,false),positions,'End');
  console.log(width,height,theme,large?'large':'normal','OK');
 }finally{await page.close()}
}

try{
 await new Promise((ok,fail)=>{server.once('error',fail);server.listen(4337,'127.0.0.1',ok)});
 for(const large of [false,true]){
  const browser=await chromium.launch({...(executablePath?{executablePath}:{channel:'msedge'}),
   ignoreDefaultArgs:['--hide-scrollbars'],
   args:large?['--blink-settings=minimumFontSize=24']:[]});
  try{
   for(const theme of ['polar','coal','atlas'])await checkShortTurn(browser,theme,large);
   await checkRoundTouch(browser,820,1180,'dark',large);
   await checkRoundTouch(browser,320,568,'light',large);
   for(const profile of [[390,844,'polar'],[744,1133,'polar'],[768,1024,'atlas'],[810,1080,'coal'],[820,1180,'coal'],[1180,820,'atlas'],[320,568,'coal'],[1512,982,'polar'],[568,320,'atlas']]){
    await checkCommands(browser,...profile,large);
   }
   for(const profile of [[1000,600,'polar'],[1024,768,'atlas'],[1133,744,'coal'],[1180,820,'coal'],
    [1280,720,'polar'],[1366,768,'atlas'],[1512,982,'polar']]){
    await check(browser,...profile,large);
   }
  }finally{await browser.close()}
 }
 assert.deepEqual(store.read().context,before.context);
 assert.equal(store.read().revision,before.revision);
  const initial=store.read();
  store.saveCharacterSheet({mutationId:randomUUID(),expectedRevision:initial.revision,characterId:initial.context.characterId,
   sheet:{ruleset:'5e-2014',ancestry:'',className:'Тестовый воин',subclass:'',level:5,
    counters:Array.from({length:10},(_,i)=>({id:'qa-counter-'+i,name:'Длинное название ресурса '+i,current:5,max:6}))}});
  const saved=store.read();
  const longBrowser=await chromium.launch(executablePath?{executablePath}:{channel:'msedge'});
  try{
   await checkCommands(longBrowser,390,844,'polar',false,true);
   await checkCommands(longBrowser,744,1133,'atlas',false,true);
   await checkCommands(longBrowser,820,1180,'coal',false,true);
  }finally{await longBrowser.close();}
  assert.deepEqual(store.read().context,saved.context);
  assert.equal(store.read().revision,saved.revision);
}finally{
 if(server.listening){server.closeAllConnections();await new Promise(ok=>server.close(ok))}
 store.close();
}
