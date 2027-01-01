import {measure} from './measure-navigation-252.mjs';
import {resizeVisibleArea} from './summon-viewport-252.mjs';
import assert from 'node:assert/strict';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';

const mode=process.argv[3];
const mobileTouch=mode==='--command-touch-mobile'||mode==='--health-touch-mobile';
const checks=new Map([
 ['--command-touch-mobile',verifyCommandTouch],['--health-touch-mobile',verifyHealthTouch],
 ['--short-sidebar',verifyShortSidebar],['--short-sidebar-fallback',verifyShortSidebar],
 ['--tablet-route',verifyTabletRoute],['--dock-pan',verifyDockPan],
 ['--transfer-focus',verifyTransferFocus],['--book-tab',verifyBookTab],
 ['--command-touch',verifyCommandTouch],['--interrupted-touch',verifyInterruptedTouch],['--dock-press',verifyDockPress],['--sidebar-press',verifySidebarPress],['--keyboard-dock',verifyKeyboardDock],['--dock-focus',verifyDockFocus],['--note-route',verifyNoteRoute],
 ['--heading',verifyHeadingInsets],['--resources',verifyResourceInsets],
 ['--sheet',verifySheetInsets],['--health',verifyHealthInsets],['--health-touch',verifyHealthTouch],
 ['--wallet',verifyWalletInsets],['--combat',verifyCombatInsets],
 ['--charges',verifyChargeInsets],['--manual',verifyManualInsets],['--stats',verifyStatsInsets],['--items',verifyItemInsets],['--mark',verifyMarkInsets],
 ['--notes',verifyNoteInsets],['--event',verifyEventInsets],['--quest',verifyQuestInsets],['--session',verifySessionInsets],
 ['--history',verifyHistoryInsets],
 ['--class-edit',verifyClassEditInsets],['--profile',verifyProfileInsets],['--summon-hp',verifySummonHpInsets],
]);
const verifyEdges=checks.get(mode);
const insets=Boolean(verifyEdges)||mode==='--insets';
if(!process.argv[2]||process.argv.length>(insets?4:3))throw Error('Usage: node scripts/verify-navigation-labels-252.mjs PLAYWRIGHT_PACKAGE_JSON [--insets|'+[...checks.keys()].join('|')+']');
const {chromium}=createRequire(resolve(process.argv[2]))('playwright');
const origin='http://127.0.0.1:4337';
const profiles=[[1512,982],[1180,820],[820,1180],[1000,568],[744,1133],[390,844],[320,568],[700,320],[1180,460]];
const common=['play','hero','spells','inventory','quests','journal','campaign','library'];
const settle=page=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
const rail='.sidebar nav:visible,.bottomnav:visible';

async function verifyTabletRoute(page,_session,size){
 const bar=page.locator(rail);
 const tab=key=>bar.locator(key==='people'?'[data-campaign-people-shortcut]':'[data-page='+key+']');
 const people=page.locator('.campaign-sections [data-target=people][aria-current=page]');
 page.setDefaultTimeout(5000);
 await page.setViewportSize({width:1512,height:982});await settle(page);
 for(const [active,focus] of [['people','spells'],['spells','people'],['spells','library'],['people','people']]){
  await tab(active).tap();
  if(active==='people')await people.waitFor();
  await settle(page);
  const url=page.url();
  await tab(focus).focus();await page.keyboard.press('Tab');await page.keyboard.press('Shift+Tab');
  // Cross the threshold for the People shortcut and the separate threshold for the dock.
  for(const [width,height] of [[1512,982],[1280,800],[800,1280],[640,800],[1000,568],[1024,640],[1280,800],[800,1280],[1512,982]]){
   await page.setViewportSize({width,height});await settle(page);
   const rows=await bar.locator('button:visible').evaluateAll(measure);
   const mapped=key=>key==='people'&&width<1320?'campaign':key;
   const focused=rows.filter(b=>b.focused),selected=rows.filter(b=>b.selected);
   const context=JSON.stringify({size,width,height,active,focus,focused,selected});
   assert.equal(page.url(),url,context);
   assert.deepEqual(selected.map(b=>b.key),[mapped(active)],context);
   assert.deepEqual(focused.map(b=>b.key),[mapped(focus)],context);
   assert.ok(focused[0].visible&&focused[0].inside&&focused[0].named&&focused[0].drawn,context);
   if(active==='people')assert.ok(await people.isVisible(),context);
  }
  await page.keyboard.press('Enter');
  await tab(focus).and(page.locator('[aria-current=page]')).waitFor();
  if(focus==='people')await people.waitFor();
  else if(focus==='spells')await page.locator('#personal-spell-scopes').waitFor();
  else await page.locator('#catalog-search input[name=q]').waitFor();
  if(active!==focus)assert.notEqual(page.url(),url);
 }
}

async function verifyKeyboardDock(page,session,size){
 const dock=page.locator('.bottomnav'),buttons=dock.locator('button:visible');
 const input=page.locator('#personal-spell-search input[name=q]');
 const bounds=()=>dock.evaluate(el=>el.getBoundingClientRect().bottom);
 const check=async(index)=>{
  await settle(page);
  const position=await buttons.nth(index).evaluate(b=>{
   const r=b.getBoundingClientRect(),v=visualViewport;
   return {focus:b===document.activeElement,top:r.top,bottom:r.bottom,
    start:v.offsetTop,end:v.offsetTop+v.height,
    hit:b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))};
  });
  assert.ok(position.focus&&position.hit&&position.top>=position.start&&position.bottom<=position.end,
   JSON.stringify({size,index,position}));
 };
 page.setDefaultTimeout(5000);
 await page.setViewportSize({width:390,height:844});await settle(page);
 if(!await input.isVisible())await page.locator('.book-filters summary').tap();
 await input.fill('Северный маяк');
 await resizeVisibleArea(page,270,0);
 await input.press('Enter');await settle(page);
 await page.locator('#personal-spell-results [data-personal-spell]').first().waitFor({state:'hidden'});
 assert.equal(await bounds(),844);
 await resizeVisibleArea(page,796,24);
 assert.equal(await bounds(),844,'typing must not lift the dock');
 await resizeVisibleArea(page,270,0);
 for(let i=0;i<16&&!await buttons.first().evaluate(b=>b===document.activeElement);i++){
  await page.keyboard.press('Tab');await settle(page);
 }
 await check(0);
 await page.keyboard.press('Shift+Tab');await settle(page);
 assert.equal(await bounds(),844);
 assert.ok(await page.locator('.book-cast-link').evaluate(el=>{
  const r=el.getBoundingClientRect();
  return el===document.activeElement&&r.top>=0&&r.bottom<=visualViewport.height;
 }));
 await page.keyboard.press('Tab');await check(0);
 for(let i=1;i<await buttons.count();i++){
  await page.keyboard.press('Tab');await check(i);
 }
 const last=await buttons.count()-1;
 await resizeVisibleArea(page,270,42,'scroll');await check(last);
 assert.equal(await bounds(),312);
 // Closing the keyboard can leave a small, still clipped visual viewport.
 for(const loss of [49,48,32]){
  await resizeVisibleArea(page,844-loss,24);
  await check(last);
  assert.equal(await bounds(),844-loss+24);
 }
 for(const [width,height,available,offset] of [[844,390,180,25],[320,568,235,0],[820,1180,380,30],[390,844,270,0]]){
  await page.setViewportSize({width,height});await settle(page);
  await resizeVisibleArea(page,available,offset);
  await check(last);
 }
 await resizeVisibleArea(page,null,null);await check(last);
 assert.equal(await bounds(),844);
 assert.equal(await input.inputValue(),'Северный маяк');
 await page.keyboard.press('Enter');
 await page.locator('#catalog-search').waitFor();
 console.log(size,'keyboard dock OK');
}

async function verifyDockFocus(page,session,size){
 const dock=page.locator('.bottomnav'),buttons=dock.locator('button:visible');
 const route=page.url();
 const inset=(left,right)=>session.send('Emulation.setSafeAreaInsetsOverride',{insets:{left,right,top:0,bottom:0}});
 for(const [width,height] of [[320,568],[521,320],[568,320],[744,1133]]){
  await page.setViewportSize({width,height});
  await settle(page);
  assert.equal(await buttons.count(),common.length);
  await buttons.first().focus();
  for(const key of ['Tab','Shift+Tab']){
   const targets=key==='Tab'?common.slice(1):common.slice(0,-1).reverse();
   for(const target of targets){
    await page.keyboard.press(key);
    await settle(page);
    for(const [left,right] of [[44,0],[0,44],[0,0]]){
     await inset(left,right);
     await settle(page);
     const rows=await buttons.evaluateAll(measure);
     const focused=rows.filter(b=>b.focused);
     const id=JSON.stringify({width,height,size,key,target,left,right,focused});
     assert.equal(page.url(),route,id);
     assert.deepEqual(rows.filter(b=>b.selected).map(b=>b.key),['play'],id);
     assert.deepEqual(focused.map(b=>b.key),[target],id);
     assert.ok(focused[0].visible&&focused[0].drawn&&focused[0].inside&&focused[0].named,id);
    }
   }
  }
 }
 await page.keyboard.press('Tab');
 await page.keyboard.press('Tab');
 await page.keyboard.press('Enter');
 await page.locator('body[data-page=spells]').waitFor();
 await settle(page);
 assert.equal(await dock.locator('[aria-current=page]').getAttribute('data-page'),'spells');
 console.log(size,'dock focus OK');
}

async function verifyPartialPress(page,target,last,vertical,label){
 // Leave only a partial target. locator.tap() would scroll it into view first.
 await target.evaluate((button,{last,vertical})=>{
  const rail=button.closest('nav');
  const overflow=vertical?rail.scrollHeight-rail.clientHeight:rail.scrollWidth-rail.clientWidth;
  const delta=Math.min((vertical?button.offsetHeight:button.offsetWidth)-24,overflow);
  rail[vertical?'scrollTop':'scrollLeft']=last?overflow-delta:delta;
 },{last,vertical});
 await settle(page);
 const tap=await target.evaluate((button,vertical)=>{
  const rail=button.closest('nav'),box=button.getBoundingClientRect();
  const axis=vertical?'top':'left';
  const start=rail.getBoundingClientRect()[axis]+(vertical?rail.clientTop:rail.clientLeft);
  const end=start+(vertical?rail.clientHeight:rail.clientWidth);
  const min=Math.max(start,box[axis]),max=Math.min(end,vertical?box.bottom:box.right);
  const mid=(min+max)/2;
  const events=[];
  for(const type of ['mousedown','mouseup','click']){
   button.addEventListener(type,()=>events.push([type,button.getBoundingClientRect()[axis]]),{once:true,capture:true});
  }
  button.pressTrace=events;
  return {x:vertical?box.left+box.width/2:mid,y:vertical?mid:box.top+box.height/2,
   position:box[axis],visible:max-min,length:vertical?box.height:box.width};
 },vertical);
 assert.ok(tap.visible>=23&&tap.visible<tap.length-1,label+' expected a partially visible tab');
 await page.touchscreen.tap(tap.x,tap.y);
 await settle(page);
 const events=await target.evaluate(button=>button.pressTrace);
 assert.deepEqual(events,['mousedown','mouseup','click'].map(type=>[type,tap.position]),label);
 const [row]=await target.evaluateAll(measure);
 assert.ok(row.selected&&row.visible&&row.inside,label);
}

async function verifyDockPress(page,session,size){
 const dock=page.locator('.bottomnav'),buttons=dock.locator('button:visible');
 let presses=0;
 for(const [width,height] of [[320,568],[390,844],[568,320],[521,320],[744,1133]]){
  await page.setViewportSize({width,height});
  for(const [left,right] of [[0,0],[44,0],[0,44]]){
   await session.send('Emulation.setSafeAreaInsetsOverride',{insets:{left,right,top:0,bottom:0}});
   await settle(page);
   if(await dock.evaluate(el=>el.scrollWidth-el.clientWidth)<15)continue;
   for(const last of [true,false]){
    const target=last?buttons.last():buttons.first();
    await verifyPartialPress(page,target,last,false,JSON.stringify({size,width,height,left,right,last}));
    presses++;
   }
  }
 }
 assert.ok(presses>=2);
 console.log(size,presses,'dock presses OK');
}

async function verifySidebarPress(page,session,size){
 const sidebar=page.locator('.sidebar nav'),buttons=sidebar.locator('button:visible');
 await session.send('Emulation.setSafeAreaInsetsOverride',{insets:{left:44,right:0,top:32,bottom:24}});
 let presses=0;
 for(const width of [1180,1320,1366,1512]){
  await page.setViewportSize({width,height:600});
  await settle(page);
  if(await sidebar.evaluate(el=>el.scrollHeight-el.clientHeight)<3)continue;
  for(const last of [true,false]){
   const target=last?buttons.last():buttons.first();
   // The second tap starts on an already selected, manually obscured tab.
   for(const repeat of [false,true]){
    await verifyPartialPress(page,target,last,true,JSON.stringify({size,width,last,repeat}));
    presses++;
   }
  }
 }
 assert.ok(presses>=4,'Exercise vertical overflow');
 console.log(size,presses,'sidebar presses OK');
}

async function verifyBookTab(page,session,size){
 page.setDefaultTimeout(5000);
 const query=page.locator('#personal-spell-search input[name=q]');
 const cards=page.locator('#personal-spell-results [data-personal-spell]');
 const visible=async(index,width)=>{
  const geometry=await cards.nth(index).evaluate(button=>{
   const title=button.querySelector('strong').getBoundingClientRect();
   const v=visualViewport,hit=document.elementFromPoint(title.x+title.width/2,title.y+title.height/2);
   return {focus:button===document.activeElement,hit:button.contains(hit),
    top:title.top,bottom:title.bottom,first:v.offsetTop,last:v.offsetTop+v.height};
  });
  assert.ok(geometry.focus&&geometry.hit&&geometry.top>=geometry.first&&geometry.bottom<=geometry.last,
   JSON.stringify({size,width,index,geometry}));
 };
 for(const [width,height,available,offset] of [[390,844,270,0],[844,390,180,25],[320,568,210,25],[568,320,165,18],[820,1180,365,45],[1180,820,245,0]]){
  await page.setViewportSize({width,height});await settle(page);
  if(!await query.isVisible())await page.locator('.book-filters summary').tap();
  await query.fill('огонь');await query.scrollIntoViewIfNeeded();await settle(page);
  await resizeVisibleArea(page,available,offset);await settle(page);
  const count=await cards.count();
  assert.ok(count>2);
  for(let i=0;i<16&&!await cards.first().evaluate(b=>b===document.activeElement);i++){
   await page.keyboard.press('Tab');await settle(page);
  }
  await visible(0,width);
  for(let i=1;i<count;i++){
   await page.keyboard.press('Tab');await settle(page);await visible(i,width);
  }
  for(let i=count-2;i>=0;i--){
   await page.keyboard.press('Shift+Tab');await settle(page);await visible(i,width);
  }
  assert.equal(await query.inputValue(),'огонь');
  await resizeVisibleArea(page,null,null);await settle(page);
  assert.equal(await page.locator('.personal-book').evaluate(el=>el.style.paddingBlockEnd),'');
 }
 console.log(size,'book titles OK');
}

async function verifyTransferFocus(page,session,size){
 const query=page.locator('#campaign-query');
 const block=page.locator('.campaign-transfer');
 page.setDefaultTimeout(5000);
 await page.setViewportSize({width:390,height:844});await settle(page);
 await page.locator('.bottomnav [data-page=campaign]').tap();
 await page.locator('.campaign-sections [data-target=people]').tap();
 await query.fill('Северная башня');await settle(page);
 const visible=async selector=>{
  await settle(page);
  const target=page.locator(selector);
  const result=await target.evaluate(el=>{
   const v=visualViewport,box=el.getBoundingClientRect();
   const label=el.closest('label')?.getBoundingClientRect();
   const r=label&&label.height+10<=v.height-60?label:box;
   const hit=document.elementFromPoint(box.x+box.width/2,box.y+box.height/2);
   return {focus:document.activeElement===el,hit:el.contains(hit),top:r.top,bottom:r.bottom,
    start:v.offsetTop,end:v.offsetTop+v.height};
  });
  assert.ok(result.focus&&result.hit&&result.top>=result.start&&result.bottom<=result.end,
   JSON.stringify({size,selector,result}));
 };
 const step=async(key,selector)=>{await page.keyboard.press(key);await visible(selector);};
 await resizeVisibleArea(page,270,0);
 await visible('#campaign-query');
 await step('Tab','#campaign-search-submit');
 await step('Tab','.campaign-transfer > summary');
 await step('Enter','.campaign-transfer > summary');
 assert.ok(await block.evaluate(el=>el.open));
 await step('Tab','[data-campaign-action=transfer-export]');
 await step('Tab','#campaign-transfer-file');
 // Never activate export or choose a file. Follow focus through rotation.
 for(const [width,height,available,offset] of [[844,390,180,25],[320,568,240,0],[820,1180,380,30],[1180,820,245,0],[390,844,270,0]]){
  await page.setViewportSize({width,height});await settle(page);
  await resizeVisibleArea(page,available,offset);
  await visible('#campaign-transfer-file');
 }
 await step('Shift+Tab','[data-campaign-action=transfer-export]');
 await step('Shift+Tab','.campaign-transfer > summary');
 await step('Enter','.campaign-transfer > summary');
 assert.ok(!await block.evaluate(el=>el.open));
 await step('Shift+Tab','#campaign-search-submit');
 await step('Shift+Tab','#campaign-query');
 assert.equal(await query.inputValue(),'Северная башня');
 await resizeVisibleArea(page,null,null);
 await visible('#campaign-query');
 assert.equal(await page.locator('#campaign-screen').evaluate(el=>el.style.paddingBlockEnd),'');
 console.log(size,'campaign transfer focus OK');
}

async function verifyCommandTouch(page,session,size){
 page.setDefaultTimeout(5000);
 const touch=(type,p)=>session.send('Input.dispatchTouchEvent',{type,touchPoints:p?[p]:[]});
 const resize=async(width,height=930)=>{await page.setViewportSize({width,height});await settle(page);};
 await page.evaluate(()=>{
  window.commandClicks=[];
  document.addEventListener('click',e=>window.commandClicks.push(e.target.closest('button,select')?.outerHTML.slice(0,120)),true);
 });
 const interrupt=async(selector,width,replacement,end='touchEnd',height=930)=>{
  const target=page.locator(selector).first();
  const box=await target.boundingBox();
  // The right edge of the item name moves over Spend when the row shrinks.
  const p={x:box.x+(selector.includes('item')?box.width-10:box.width/2),y:box.y+box.height/2};
  const hit=el=>el.evaluate((b,{x,y})=>b.contains(document.elementFromPoint(x,y)),p);
  const context=JSON.stringify({size,selector,width,replacement,end,p});
  assert.ok(await hit(target),context);
  await page.evaluate(()=>window.commandClicks.length=0);
  await touch('touchStart',p);
  await resize(width,height);
  if(replacement)assert.ok(await hit(page.locator(replacement).first()),context);
  else assert.ok(!await hit(target),context);
  await touch(end);
  await settle(page);
  assert.deepEqual(await page.evaluate(()=>window.commandClicks),[],context);
 };
 if(!size){
  for(const end of ['touchCancel','touchEnd']){
   await resize(900);
   await interrupt('[data-play-cast-level$="magic-missile"]',744,'[data-play-cast$="magic-missile"]',end);
  }
  await resize(900);
  const second=page.locator('[data-play-cast-level$="magic-missile"][data-level="2"]');
  await second.tap();await settle(page);
  assert.equal(await second.getAttribute('aria-pressed'),'true');
  // Mobile Chromium uses overlay scrollbars. Match the available row width.
  const itemWidth=mobileTouch?425:440;
  await resize(itemWidth,800);
  await page.locator('.play-item').first().evaluate(b=>b.scrollIntoView({block:'center'}));await settle(page);
  await interrupt('[data-play-read="item"]',itemWidth-50,'[data-play-spend]','touchEnd',800);
  await page.evaluate(()=>window.scrollTo(0,0));await settle(page);
 }
 await resize(744);
 const start=page.locator('#play-battle-toggle'),round=page.locator('#play-next-round'),finish=page.locator('#play-battle-end');
 await start.tap();await round.waitFor();await settle(page);
 const center=async el=>{const b=await el.boundingBox();return b.x+b.width/2;};
 const shift=Math.round(await center(round)-await center(finish));
 // Edge may snap the release in the gap to End combat.
 if(!size){await interrupt('#play-next-round',810);await resize(744);}
 await interrupt('#play-next-round',744+shift,'#play-battle-end');
 await interrupt('#play-battle-end',744,'#play-next-round');
 assert.match(await round.getAttribute('aria-label'),/раунд 1$/);
 await round.tap();await settle(page);
 assert.match(await round.getAttribute('aria-label'),/раунд 2$/);
 await finish.focus();await page.keyboard.press('Enter');await start.waitFor();
 console.log(size,'command touch OK');
}

async function verifyInterruptedTouch(page,session,size){
 const bar=page.locator(rail);
 const tab=key=>bar.locator(key==='people'?'[data-campaign-people-shortcut]':'[data-page='+key+']');
 const touch=(type,point)=>session.send('Input.dispatchTouchEvent',{type,touchPoints:point?[point]:[]});
 page.setDefaultTimeout(5000);
 let count=0;
 for(const [width,height,key,next,other] of [
  [1366,900,'people',[1366,899],'library'],
  [1366,899,'library',[1366,900],'people'],
  [1320,900,'people',[1319,900],'library'],
  [1319,900,'library',[1320,900],'people'],
  [1366,900,'people',[900,1366]],
  [600,1366,'spells',[1366,600]],
  [844,390,'spells',[390,844]],
  [390,844,'spells',[844,390]]
 ]){
  for(const end of ['touchCancel','touchEnd']){
   const context=JSON.stringify({size,width,height,key,next,end});
   await page.setViewportSize({width,height});
   await settle(page);
   await tab('play').tap();
   await settle(page);
   const url=page.url();
   const target=tab(key);
   await target.scrollIntoViewIfNeeded();
   const box=await target.boundingBox();
   const point={x:box.x+box.width/2,y:box.y+box.height/2};
   // Aim inside the overlap even when large text changes the row height.
   if(other){
    await page.setViewportSize({width:next[0],height:next[1]});
    await settle(page);
    const b=await tab(other).boundingBox();
    point.y=(Math.max(box.y,b.y)+Math.min(box.y+box.height,b.y+b.height))/2;
    await page.setViewportSize({width,height});
    await settle(page);
   }
   const underFinger=el=>el.evaluate((button,p)=>button.contains(document.elementFromPoint(p.x,p.y)),point);
   assert.ok(await underFinger(target),context);
   await touch('touchStart',point);
   await page.setViewportSize({width:next[0],height:next[1]});
   await settle(page);
   if(other)assert.ok(await underFinger(tab(other)),context+' replacement');
   await touch(end);
   await settle(page);
   assert.equal(page.url(),url,context);
   assert.equal(await tab('play').getAttribute('aria-current'),'page',context);
   const choice=other||'spells';
   await tab(choice).tap();
   await tab(choice).and(page.locator('[aria-current=page]')).waitFor();
   await tab('hero').focus();
   await page.keyboard.press('Enter');
   await tab('hero').and(page.locator('[aria-current=page]')).waitFor();
   count++;
  }
 }
 console.log(size,count,'interrupted touches OK');
}

async function verifyDockPan(page,session,size){
 const dock=page.locator('.bottomnav'),buttons=dock.locator('button:visible');
 let pans=0;
 for(const [width,height] of [[320,568],[568,320],[480,800]]){
  await page.setViewportSize({width,height});await settle(page);
  const overflow=await dock.evaluate(n=>n.scrollWidth-n.clientWidth);
  if(!overflow)continue;
  const area=await dock.boundingBox();
  for(const forward of [true,false]){
   const start=forward?buttons.first():buttons.last(),end=forward?buttons.last():buttons.first();
   await start.focus();await settle(page);
   // Fling to the opposite end while focus stays put. Do not reveal it with locator.tap().
   const gesture=(type,x)=>session.send('Input.dispatchTouchEvent',{type,
    touchPoints:x==null?[]:[{x,y:area.y+30,id:1}]});
   const from=forward?area.width-22:22,travel=(area.width-44)*(forward?-1:1);
   const route=page.url(),target=forward?overflow:0;
   let pos=await dock.evaluate(n=>n.scrollLeft);
   assert.ok(Math.abs(pos-target)>1,'Expected a scrollable distance');
   // Stop at the actual edge. An extra swipe there can invoke browser history.
   for(let i=0;i<Math.ceil((overflow+30)/(area.width-76))&&Math.abs(pos-target)>1;i++){
    await gesture('touchStart',from);
    for(let n=1;n<=12;n++){
     await gesture('touchMove',from+travel*n/12);
     await page.evaluate(()=>new Promise(r=>requestAnimationFrame(r)));
    }
    await gesture('touchEnd');await settle(page);
    assert.equal(page.url(),route,'Unexpected navigation during dock pan');
    pos=await dock.evaluate(n=>n.scrollLeft);
   }
   const context=JSON.stringify({width,height,size,forward});
   assert.ok(Math.abs(pos-target)<=1,context+' pan '+pos);
   const box=await end.boundingBox();
   await page.touchscreen.tap(box.x+box.width/2,box.y+box.height/2);
   await settle(page);
   assert.equal(await end.getAttribute('aria-current'),'page',context);
   for(let i=1;i<8;i++){
    await page.keyboard.press(forward?'Shift+Tab':'Tab');await settle(page);
    const [row]=await buttons.nth(forward?7-i:i).evaluateAll(measure);
    assert.ok(row.focused&&row.visible&&row.inside,context+' '+JSON.stringify(row));
   }
   assert.equal(await end.getAttribute('aria-current'),'page',context);
   pans++;
  }
 }
 assert.ok(pans>=2,'Exercise horizontal overflow');
 console.log(size,pans,'dock pans OK');
}

async function verifyNoteRoute(page,session){
 page.setDefaultTimeout(6500);
 const resize=async(width,height)=>{
  await page.setViewportSize({width,height});
  await settle(page);
 };
 const checkIcon=async(button,symbol)=>{
  const [row]=await button.evaluateAll(measure);
  assert.equal(row.icon,'#skaz-icon-'+symbol);
  assert.ok(row.drawn&&row.inside&&row.visible&&row.named,JSON.stringify(row));
  assert.ok(await button.locator('svg').evaluate(svg=>{
   const b=svg.getBoundingClientRect();
   return svg.closest('button').contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2));
  }),symbol);
 };
 await resize(320,568);
 const note=page.locator('#play-note'),field=page.locator('#quick-note-body');
 await note.press('Enter');
 await field.fill('Проверить тропу и ворота. '.repeat(17));
 await field.press('Control+End');
 for(const scale of [2,1]){
  await session.send('Emulation.setPageScaleFactor',{pageScaleFactor:scale});
  if(scale===2)await resize(568,320);
  await settle(page);
  assert.equal(await page.evaluate(()=>visualViewport.scale),scale);
 }
 await field.press('Escape');
 await settle(page);
 assert.ok(await note.evaluate(e=>document.activeElement===e));
 const magic=page.locator('.bottomnav [data-page=spells]');
 await checkIcon(magic,'magic');
 await magic.tap();
 await page.locator('.bottomnav [data-page=spells][aria-current=page]').waitFor();
 await resize(1180,820);
 const sidebar=page.locator('.sidebar nav'),people=sidebar.locator('[data-campaign-people-shortcut]');
 await sidebar.locator('[data-page=spells][aria-current=page]').waitFor();
 await checkIcon(sidebar.locator('[data-page=spells]'),'magic');
 assert.ok(!await people.isVisible());
 await sidebar.locator('[data-page=campaign]').tap();
 const section=page.locator('.campaign-sections [data-target=people][aria-current=page]');
 await page.locator('.campaign-sections [data-target=people]').tap();
 await section.waitFor();
 await resize(1320,900);
 await people.waitFor();
 await sidebar.locator('[data-page=spells]').press('Enter');
 await sidebar.locator('[data-page=spells][aria-current=page]').waitFor();
 await checkIcon(people,'people');
 await people.press('Enter');
 await section.waitFor();
 await people.focus();
 for(const [width,height] of [[1319,900],[1320,899],[820,1180],[320,568]]){
  await resize(width,height);
  assert.ok(!await people.isVisible());
  const campaign=page.locator('nav [data-page=campaign]:visible');
  assert.ok(await campaign.evaluate(e=>document.activeElement===e&&e.getAttribute('aria-current')==='page'));
  await resize(1320,900);
  assert.ok(await people.evaluate(e=>document.activeElement===e&&e.getAttribute('aria-current')==='page'));
 }
 await resize(320,568);
 const dock=page.locator('.bottomnav');
 await dock.locator('[data-page=library]').tap();
 const library=dock.locator('[data-page=library][aria-current=page]');
 await library.waitFor();
 // Tab explores the rail, but only activation may change the selected section.
 for(const key of ['campaign','journal','quests','inventory','spells']){
  await page.keyboard.press('Shift+Tab');
  await settle(page);
  const rows=await dock.locator('button:visible').evaluateAll(measure);
  assert.deepEqual(rows.filter(r=>r.focused&&r.visible&&r.drawn&&r.inside).map(r=>r.key),[key]);
  assert.deepEqual(rows.filter(r=>r.selected).map(r=>r.key),['library']);
 }
 await page.keyboard.press('Enter');
 await dock.locator('[data-page=spells][aria-current=page]').waitFor();
 await dock.locator('[data-page=play]').tap();
 await note.press('Enter');
 assert.equal(await field.inputValue(),'');
 await field.press('Escape');
 await field.waitFor({state:'hidden'});
}

async function verifyTabletDock(page,size){
 const dock=page.locator('.bottomnav');
 const buttons=dock.locator('button:visible');
 for(const width of [744,720,768,820,1000,744]){
  await page.setViewportSize({width,height:1133});await settle(page);
  const area=await dock.evaluate(nav=>[nav.clientWidth,nav.scrollWidth,nav.scrollLeft]);
  assert.ok(area[1]<=area[0]&&area[2]===0,JSON.stringify({width,size,area}));
  const rows=await buttons.evaluateAll(measure);
  assert.equal(rows.length,8);
  assert.ok(rows.every(r=>r.visible&&r.named&&r.inside&&r.centered&&r.rect[0]>=44&&r.rect[1]>=44),JSON.stringify(rows));
  assert.equal(await dock.getByRole('button',{name:/Справочник/}).count(),1);
  const short=size===24&&width<1000;
  if(short){
   const gaps=rows.slice(1).map((row,i)=>row.labelLeft-rows[i].labelRight);
   assert.ok(Math.min(...gaps)>=5,JSON.stringify({width,size,gaps}));
   assert.ok(Math.max(...gaps)-Math.min(...gaps)<1,JSON.stringify({width,size,gaps}));
  }
  assert.equal((await buttons.first().innerText()).trim(),short?'Игра':'Быстрый доступ');
  assert.equal((await buttons.last().innerText()).trim(),short?'Справка':'Справочник');
  for(const [target,key] of [[buttons.last(),'library'],[buttons.first(),'play']]){
   const box=await target.boundingBox();
   await page.touchscreen.tap(box.x+box.width/2,box.y+box.height/2);
   await settle(page);
   assert.equal(await dock.locator('[aria-current=page]').getAttribute('data-page'),key);
   assert.equal(await dock.evaluate(nav=>nav.scrollLeft),0);
   const after=await buttons.evaluateAll(measure);
   assert.deepEqual(after.map(r=>r.rect),rows.map(r=>r.rect),'tab moved at '+width);
  }
 }
}

async function verifyPeopleFocus(page){
 // Keep the selected section separate from the button being explored with Tab.
 const buttons=page.locator(rail).locator('button:visible');
 const people=page.locator('.sidebar nav [data-campaign-people-shortcut]');
 const wide={width:1320,height:900};
 await page.setViewportSize(wide);
 await people.focus();
 await page.keyboard.press('Tab');
 await page.keyboard.press('Shift+Tab');
 await page.setViewportSize({width:320,height:568});
 await settle(page);
 await page.setViewportSize(wide);
 await settle(page);
 await page.keyboard.press('Enter');
 await page.locator('.campaign-sections [data-target=people][aria-current=page]').waitFor();
 const route=page.url();
 let checks=0;
 const check=async(viewport,focus,selected)=>{
  await page.setViewportSize(viewport);
  await settle(page);
  const rows=await buttons.evaluateAll(measure);
  const context=JSON.stringify({viewport,focus,selected,actual:rows.filter(r=>r.focused)});
  assert.equal(page.url(),route,context);
  assert.deepEqual(rows.filter(r=>r.selected).map(r=>r.key),[selected],context);
  assert.deepEqual(rows.filter(r=>r.focused&&r.visible&&r.named&&r.inside).map(r=>r.key),[focus],context);
  checks++;
 };
 for(const [width,height] of [[1319,900],[1320,899],[820,1180],[320,568]]){
  for(const key of ['people','spells']){
   const target=key==='people'?people:page.locator('.sidebar nav [data-page=spells]');
   await target.focus();
   await page.keyboard.press('Tab');
   await page.keyboard.press('Shift+Tab');
   await check(wide,key,'people');
   await check({width,height},key==='people'?'campaign':key,'campaign');
   await check(wide,key,'people');
  }
  await people.focus();
  await check({width,height},'campaign','campaign');
  await page.keyboard.press('Tab');
  await check({width,height},'library','campaign');
  await check(wide,'library','people');
 }
 // Activate the manually chosen tab, then follow the Magic shortcut back from the dock.
 await page.keyboard.press('Enter');
 await page.locator('nav [data-page=library][aria-current=page]:visible').waitFor();
 await page.locator('.sidebar nav [data-page=spells]').focus();
 await page.setViewportSize({width:820,height:1180});
 await settle(page);
 await page.keyboard.press('Enter');
 await page.locator('.bottomnav [data-page=spells][aria-current=page]').waitFor();
 return checks;
}

async function verifyPhoneDock(page){
 const dock=page.locator('.bottomnav');
 const buttons=dock.locator('button:visible');
 await page.setViewportSize({width:360,height:760});await settle(page);
 const gutter=await dock.evaluate(nav=>innerWidth-nav.clientWidth);
 for(const available of [305,320,350]){
  await page.setViewportSize({width:available+gutter,height:760});await settle(page);
  const rows=await buttons.evaluateAll(measure);
  assert.equal(rows.length,8);
  const gaps=rows.slice(1).map((row,i)=>row.labelLeft-rows[i].labelRight);
  assert.ok(Math.min(...gaps)>=7.9,JSON.stringify({available,gaps}));
  assert.ok(rows.every(r=>r.named&&r.inside&&r.centered&&r.rect[0]>=44&&r.rect[1]>=44),JSON.stringify(rows));
 }
 for(const available of [358,360]){
  const width=available+gutter;
  await page.setViewportSize({width,height:760});await settle(page);
  for(const key of ['library','spells','play']){
   const box=await dock.locator('[data-page='+key+']').boundingBox();
   await page.touchscreen.tap(box.x+box.width/2,box.y+box.height/2);
   await settle(page);
   const area=await dock.evaluate(nav=>[nav.clientWidth,nav.scrollWidth,nav.scrollLeft]);
   assert.deepEqual(area,[available,available,0],JSON.stringify({width,key,area}));
   const rows=await buttons.evaluateAll(measure);
   assert.equal(rows.length,8);
   assert.deepEqual(rows.filter(r=>r.selected).map(r=>r.key),[key]);
   for(let i=1;i<rows.length;i++){
    const gap=rows[i].labelLeft-rows[i-1].labelRight;
    assert.ok(gap>=2,JSON.stringify({width,key,gap,at:rows[i].key}));
   }
   assert.ok(rows.every(r=>r.visible&&r.named&&r.inside&&r.centered&&r.rect[0]>=44&&r.rect[1]>=44),JSON.stringify(rows));
  }
 }
}

// Intermediate font sizes can trigger short labels before text alone fills
// a 44px target. Check both ends of the dock after each selection.
async function verifyShortTargets(page,size){
 await page.goto(origin+'/#play');
 const dock=page.locator('.bottomnav');
 await page.locator('nav [data-page=play][aria-current=page]:visible').waitFor();
 await page.evaluate(()=>document.fonts.ready);
 for(const width of [540,480,481,490,541,480]){
  await page.setViewportSize({width,height:760});await settle(page);
  for(const key of ['library','spells','hero','play']){
   const context=JSON.stringify({width,size,key});
   const box=await dock.locator('[data-page='+key+']').boundingBox();
   await page.touchscreen.tap(box.x+box.width/2,box.y+box.height/2);
   await settle(page);
   const rows=await dock.locator('button:visible').evaluateAll(measure);
   assert.ok(await dock.evaluate(nav=>nav.scrollWidth<=nav.clientWidth&&nav.scrollLeft===0),context);
   assert.equal(rows.length,8,context);
   assert.deepEqual(rows.filter(r=>r.selected).map(r=>r.key),[key],context);
   assert.ok(rows.every(r=>r.visible&&r.inside&&r.centered&&r.rect[0]>=44&&r.rect[1]>=44),context);
   assert.ok(rows.slice(1).every((r,i)=>r.labelLeft-rows[i].labelRight>=2),context);
  }
 }
}

async function checkResourceEdge(target,size,width,height,insets){
 const {left,right,top,bottom}=insets;
 const state=await target.evaluate(el=>{
  const b=el.getBoundingClientRect(),css=getComputedStyle(el);
  const pad=Math.max(0,parseFloat(css.outlineWidth)+parseFloat(css.outlineOffset));
  return {id:el.id||el.getAttribute('aria-label'),focused:el.matches(':focus-visible')&&parseFloat(css.outlineWidth)>0,
   left:b.left-pad,right:innerWidth-b.right-pad,top:b.top-pad,bottom:innerHeight-b.bottom-pad,
   hit:el.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2))};
 });
 assert.ok(state.focused&&state.hit&&state.left>=left-1&&state.right>=right-1&&
  state.top>=top-1&&state.bottom>=bottom-1,JSON.stringify({width,height,size,insets,state}));
}

async function verifyHealthTouch(page,session,size){
 const dialog=page.locator('#dialog'),field=dialog.locator('#hp-value');
 const zero=dialog.locator('[data-hp-key="0"]'),apply=dialog.locator('#apply-hp');
 const resize=async height=>{await page.setViewportSize({width:390,height});await settle(page);};
 const touch=(type,p)=>session.send('Input.dispatchTouchEvent',{type,touchPoints:p?[p]:[]});
 const center=async button=>{const b=await button.boundingBox();return {x:b.x+b.width/2,y:b.y+b.height/2};};
 const height=size===24?1200:930;
 await resize(height);
 await page.locator('#workspace-health').tap();
 await field.fill('6');await settle(page);
 for(const [source,destination,end] of [
  [zero,apply,'touchCancel'],[zero,apply,'touchEnd'],[apply,zero,'touchEnd'],[field,apply,'touchEnd']
 ]){
  const p=await center(source);
  const delta=Math.round((await center(destination)).y-p.y);
  const hit=el=>el.evaluate((b,{x,y})=>b.contains(document.elementFromPoint(x,y)),p);
  assert.ok(await hit(source));
  await touch('touchStart',p);
  await resize(height-delta);
  assert.ok(await hit(destination));
  await touch(end);await settle(page);
  assert.ok(await dialog.isVisible(),end+' submitted damage');
  assert.equal(await field.inputValue(),'6');
  await resize(height);
 }
 await field.blur();await field.tap();
 assert.ok(await field.evaluate(el=>document.activeElement===el));
 await zero.tap();
 assert.equal(await field.inputValue(),'60');
 await dialog.locator('[data-hp-key="⌫"]').press('Enter');
 assert.equal(await field.inputValue(),'6');
 await dialog.locator('.dialog-close').tap();
 await dialog.waitFor({state:'hidden'});
 console.log(size,'health touch OK');
}

async function verifyHealthInsets(page,session,size){
 const dialog=page.locator('#dialog'),field=dialog.locator('#hp-value');
 const close=dialog.locator('.dialog-close'),apply=dialog.locator('#apply-hp');
 const trigger=page.locator('#workspace-health');
 await trigger.press('Enter');await field.fill('6');await settle(page);
 await verifyEntryInsets(page,session,size,field,close,apply);
 await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});await settle(page);
 assert.ok(await trigger.evaluate(el=>document.activeElement===el));
}

async function verifyHistoryInsets(page,session,size){
 const dialog=page.locator('#dialog'),menu=page.locator('#session-menu-trigger');
 const scope=dialog.locator('#history-scope'),refresh=dialog.locator('#history-refresh');
 await menu.press('Enter');await page.locator('#sync-history-chip').press('Enter');
 await scope.waitFor();
 const original=await scope.innerText();
 for(const [width,height] of [[320,568],[568,320],[390,844],[844,390],[744,1133],[1133,744],[820,1180],[1180,820]]){
  await page.setViewportSize({width,height});await settle(page);
  for(const [left,right,top,bottom] of [[0,0,0,0],[44,0,0,20],[0,44,0,20],[0,0,32,28]]){
   const insets={left,right,top,bottom};
   await session.send('Emulation.setSafeAreaInsetsOverride',{insets});await settle(page);
   for(const control of [scope,refresh,dialog.locator('.dialog-close')]){
    await control.focus();await settle(page);await checkEntry(size,control,insets);
   }
   if(top){
    for(const control of [scope,refresh,scope]){
     const old=await control.elementHandle();
     await control.press('Enter');
     await page.waitForFunction(button=>!button.isConnected,old,{timeout:4000});
     await old.dispose();await settle(page);
     await checkEntry(size,control,insets);
     if(control===refresh)assert.notEqual(await scope.innerText(),original);
    }
    assert.equal(await scope.innerText(),original);
   }
  }
 }
 await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});await settle(page);
 assert.ok(await menu.evaluate(el=>document.activeElement===el));
}

async function verifyProfileInsets(page,session,size){
 const dialog=page.locator('#dialog'),trigger=page.locator('#edit-profile');
 await trigger.press('Enter');
 const original=new Map();
 for(const [key,value] of [
  ['name','Ариэль из северных земель '.repeat(3).trim()],
  ['tagline','Хранитель дорог между мирами '.repeat(4).trim()],
  ['campaign','Сказание о пропавшем караване '.repeat(3).trim()],
 ]){
  const field=dialog.locator('#profile-'+key);
  original.set(key,await field.inputValue());
  await field.fill(value);await settle(page);
  await verifyEntryInsets(page,session,size,field,dialog.locator('.dialog-close'),dialog.locator('#save-profile'),value,{longText:true});
 }
 await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});await settle(page);
 assert.ok(await trigger.evaluate(el=>document.activeElement===el));
 await trigger.press('Enter');
 for(const [key,value] of original)assert.equal(await dialog.locator('#profile-'+key).inputValue(),value);
 await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});
}

async function verifySummonHpInsets(page,session,size){
 const trigger=page.locator('#play-summons'),dialog=page.locator('#dialog');
 await trigger.tap();
 const form=dialog.locator('#play-summon-form'),hp=form.locator('#play-summon-hp');
 await form.locator('[name=name]').fill('Страж');
 await form.locator('[name=maximum]').fill('12');
 await hp.fill('10');await hp.press('ArrowLeft');await settle(page);
 await verifyEntryInsets(page,session,size,hp,dialog.locator('.dialog-close'),form.locator('[type=submit]'),'10',{cursor:1});
 await hp.press('Backspace');assert.equal(await hp.inputValue(),'0');
 await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});
}

async function verifyClassEditInsets(page,session,size){
 const dialog=page.locator('#dialog'),close=dialog.locator('.dialog-close');
 const trigger=page.locator('#edit-sheet'),level=dialog.locator('#sheet-level');
 await trigger.press('Enter');
 await dialog.locator('#sheet-class').fill('Изобретатель 3 / Волшебник 18');
 await level.fill('21');await settle(page);
 const review=dialog.locator('#sheet-form button[type=submit]');
 await verifyEntryInsets(page,session,size,level,close,review,'21');
 await review.click();
 const agree=dialog.locator('[data-rule-agree]').first(),note=dialog.locator('[data-rule-note]').first();
 await agree.check();
 await note.fill('Эпическая игра');await settle(page);
 await verifyEntryInsets(page,session,size,note,close,dialog.locator('#sheet-confirm'),'Эпическая игра');
 await dialog.locator('#sheet-back').click();await settle(page);
 assert.equal(await level.inputValue(),'21');
 assert.equal(await dialog.locator('#sheet-class').inputValue(),'Изобретатель 3 / Волшебник 18');
 await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});await settle(page);
 assert.ok(await trigger.evaluate(el=>document.activeElement===el));
}

async function verifySessionInsets(page,session,size){
 const dialog=page.locator('#dialog'),menu=page.locator('#session-menu-trigger');
 await menu.press('Enter');
 await page.locator('#session-settings').press('Enter');
 const opener=dialog.locator('#new-session');
 await opener.press('Enter');
 const name=dialog.locator('#session-name'),date=dialog.locator('#session-date');
 const sessionTitle='За перевалом у старой башни '.repeat(4).trim();
 await date.fill('2026-12-26');await name.fill(sessionTitle);await settle(page);
 await verifyEntryInsets(page,session,size,name,dialog.locator('.dialog-close'),dialog.locator('#new-session-form button[type=submit]'),sessionTitle,{longText:true});
 assert.equal(await date.inputValue(),'2026-12-26');
 await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});await settle(page);
 assert.ok(await menu.evaluate(el=>document.activeElement===el));
}

async function verifyQuestInsets(page,session,size){
 const dialog=page.locator('#dialog'),close=dialog.locator('.dialog-close');
 const trigger=page.locator('#create-personal-quest'),title=dialog.locator('#quest-title');
 const description=dialog.locator('#quest-description'),step=dialog.locator('#quest-step-0');
 const save=dialog.locator('#quest-form button[type=submit]');
 await trigger.press('Enter');
 const questTitle='Письмо смотрителя восточной башни '.repeat(4).trim();
 await title.fill(questTitle);await settle(page);
 await verifyEntryInsets(page,session,size,title,close,save,questTitle,{longText:true});
 const text='Отыскать башню\nУточнить дорогу';
 await description.fill(text);await settle(page);
 await verifyEntryInsets(page,session,size,description,close,save,text);
 await dialog.locator('#add-quest-step').press('Enter');
 const stepTitle='Перейти мост до наступления темноты '.repeat(5).trim();
 await step.fill(stepTitle);await settle(page);
 await verifyEntryInsets(page,session,size,step,close,save,stepTitle,{longText:true});
 await dialog.locator('#quest-done-0').check();
 await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});await settle(page);
 assert.ok(await trigger.evaluate(el=>document.activeElement===el));
 await trigger.press('Enter');
 assert.equal(await title.inputValue(),questTitle);
 assert.equal(await description.inputValue(),text);
 assert.equal(await step.inputValue(),stepTitle);
 assert.ok(await dialog.locator('#quest-done-0').isChecked());
 await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});
}

async function verifyEventInsets(page,session,size){
 const dialog=page.locator('#dialog'),close=dialog.locator('.dialog-close');
 for(const [opener,field,form] of [
  ['#new-proposal','#proposal-source','#proposal-form'],
  ['[data-review-proposal]','#review-text','#proposal-review'],
 ]){
  const button=page.locator(opener).first(),body=dialog.locator(field);
  await button.press('Enter');
  const text='У ворот\nСледы ведут на север';
  await body.fill(text);await settle(page);
  await verifyEntryInsets(page,session,size,body,close,dialog.locator(form+' button[type=submit]'),text);
  await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});await settle(page);
  assert.ok(await button.evaluate(el=>document.activeElement===el),opener);
  await button.press('Enter');
  assert.equal(await body.inputValue(),form==='#proposal-form'?text:'Проверить ворота');
  await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});
 }
}

async function verifyNoteInsets(page,session,size){
 const dialog=page.locator('#dialog'),close=dialog.locator('.dialog-close');
 const text='Знак на мосту\nВернуться к рассвету';
 for(const [route,button,field,save] of [
  ['play','#play-note','#quick-note-body','#quick-note-save'],
  ['journal','#add-note','#note-body','#save-note'],
 ]){
  if(route==='journal')await page.goto(origin+'/#journal');
  await page.locator('#sync-status[data-state=ready]').waitFor();
  const opener=page.locator(button),body=dialog.locator(field);
  await opener.press('Enter');
  await body.fill(text);await settle(page);
  await verifyEntryInsets(page,session,size,body,close,dialog.locator(save),text);
  await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});await settle(page);
  assert.ok(await opener.evaluate(el=>document.activeElement===el),route);
 }
}

async function verifyMarkInsets(page,session,size){
 const dialog=page.locator('#dialog'),query=page.locator('#catalog-search input[name=q]');
 await page.locator('[data-catalog-kind=spell]').click();
 await query.fill('Огненный шар');await query.press('Enter');
 const edit=page.getByRole('button',{name:'Изменить отметку: Огненный шар',exact:true});
 await edit.press('Enter');
 const mark=dialog.locator('#spellbook-status');
 assert.equal(await mark.inputValue(),'prepared');
 await mark.selectOption('known');await settle(page);
 await verifyEntryInsets(page,session,size,mark,dialog.locator('.dialog-close'),dialog.locator('#spellbook-save'),'known');
 await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});await settle(page);
 assert.ok(await edit.evaluate(el=>document.activeElement===el));
 await edit.press('Enter');assert.equal(await mark.inputValue(),'prepared');
 await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});
}

async function verifyItemInsets(page,session,size){
 const dialog=page.locator('#dialog'),close=dialog.locator('.dialog-close');
 const remove=page.locator('[data-inventory-remove]:visible').first();
 await remove.press('Enter');
 const amount=dialog.locator('#inventory-remove-quantity');
 await amount.fill('1');await settle(page);
 await verifyEntryInsets(page,session,size,amount,close,dialog.locator('#inventory-remove-form button[type=submit]'),'1');
 await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});await settle(page);
 assert.ok(await remove.evaluate(el=>document.activeElement===el));
 const add=page.locator('#inventory-add-item');
 await add.press('Enter');
 await page.getByRole('searchbox',{name:'Поиск RU / EN'}).fill('Potion of Healing');
 const take=dialog.locator('#inventory-picker-results[aria-busy=false] .inventory-picker-row').filter({hasText:'Potion of Healing'}).first().locator('[data-pick-add]');
 await take.press('Enter');
 const qty=dialog.locator('#inventory-quantity');
 await qty.fill('2');await settle(page);
 await verifyEntryInsets(page,session,size,qty,close,dialog.locator('#inventory-add-save'),'2');
 await dialog.locator('#inventory-add-back').click();await take.waitFor();await settle(page);
 assert.ok(await take.evaluate(el=>document.activeElement===el));
 await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});await settle(page);
 assert.ok(await add.evaluate(el=>document.activeElement===el));
}

async function verifyStatsInsets(page,session,size){
 const dialog=page.locator('#dialog'),trigger=page.locator('#edit-stats');
 const close=dialog.locator('.dialog-close');
 await trigger.press('Enter');
 const score=dialog.locator('#stats-str'),apply=dialog.locator('#stats-form button[type=submit]');
 await score.fill('31');await settle(page);
 await verifyEntryInsets(page,session,size,score,close,apply,'31');
 await apply.click();
 const agree=dialog.locator('[data-rule-agree]').first(),note=dialog.locator('[data-rule-note]').first();
 await agree.check();
 await note.fill('Дар великана');await settle(page);
 await verifyEntryInsets(page,session,size,note,close,dialog.locator('#stats-warning-save'),'Дар великана');
 assert.ok(await agree.isChecked());
 await dialog.locator('#stats-warning-back').click();await settle(page);
 assert.equal(await score.inputValue(),'31');
 assert.ok(await score.evaluate(el=>document.activeElement===el));
 await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});await settle(page);
 assert.ok(await trigger.evaluate(el=>document.activeElement===el));
}

async function verifyManualInsets(page,session,size){
 const dialog=page.locator('#dialog');
 const trigger=page.locator('[data-play-cast="srd51:2014:spell:fireball"]');
 await trigger.press('Enter');
 const reason=dialog.locator('#play-manual-cast-reason');
 const agreement=dialog.locator('#play-manual-cast-agreed');
 const apply=dialog.locator('#play-manual-cast-form [type=submit]');
 await agreement.check();
 await reason.fill('Дар храма');await settle(page);
 await verifyEntryInsets(page,session,size,reason,dialog.locator('.dialog-close'),apply,'Дар храма');
 assert.ok(await agreement.isChecked());
 await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});await settle(page);
 assert.ok(await trigger.evaluate(el=>document.activeElement===el));
}

async function verifyChargeInsets(page,session,size){
 const dialog=page.locator('#dialog'),trigger=page.locator('[data-play-charges]').first();
 await trigger.press('Enter');
 const field=dialog.locator('#charges-amount'),apply=dialog.locator('#charges-form [type=submit]');
 await field.fill('4');await settle(page);
 await verifyEntryInsets(page,session,size,field,dialog.locator('.dialog-close'),apply,'4');
 const agreement=dialog.locator('#charges-agreed');
 await agreement.check();
 const note=dialog.locator('#charges-agreement-note');
 await note.fill('До отдыха');await settle(page);
 await verifyEntryInsets(page,session,size,note,dialog.locator('.dialog-close'),apply,'До отдыха');
 assert.equal(await field.inputValue(),'4');
 assert.ok(await agreement.isChecked());
 await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});await settle(page);
 assert.ok(await page.locator('#inventory-page [data-inventory-charges]').first().evaluate(el=>document.activeElement===el));
}

async function verifyCombatInsets(page,session,size){
 const dialog=page.locator('#dialog');
 await page.locator('#play-battle-toggle').press('Enter');
 for(const [triggerId,formId,input,value] of [
  ['#play-turn-reaction','#play-turn-form','[name=remaining]','9999'],
  ['#play-summons','#play-summon-form','#play-summon-hp','0'],
 ]){
  await page.setViewportSize({width:1180,height:820});
  const trigger=page.locator(triggerId);
  await trigger.press('Enter');
  const form=dialog.locator(formId),field=form.locator(input);
  await field.fill(value);await settle(page);
  await verifyEntryInsets(page,session,size,field,dialog.locator('.dialog-close'),form.locator('[type=submit]'),value);
  await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});await settle(page);
  assert.ok(await trigger.evaluate(el=>document.activeElement===el),triggerId);
 }
}

async function verifyWalletInsets(page,session,size){
 const dialog=page.locator('#dialog'),trigger=page.locator('#inventory-wallet');
 await page.locator('#workspace-wallet').press('Enter');await trigger.press('Enter');
 for(const [input,action] of [['#wallet-operation-amount','#wallet-operation-submit'],['#resource-sp','#resource-check']]){
  if(input==='#resource-sp')await dialog.locator('#wallet-operation-manual').click();
  const field=dialog.locator(input);
  const value=input==='#wallet-operation-amount'?'678901':'6';
  await field.fill(value);await settle(page);
  await verifyEntryInsets(page,session,size,field,dialog.locator('.dialog-close'),dialog.locator(action),value);
 }
 await dialog.locator('#resource-check').click();
 const back=dialog.locator('#resource-back');
 await back.waitFor();
 for(const [width,height] of [[320,568],[568,320],[744,1133],[1133,744]]){
  await page.setViewportSize({width,height});await settle(page);
  for(const [left,right,top,bottom] of [[44,0,0,20],[0,44,0,20],[0,0,32,28]]){
   const insets={left,right,top,bottom};
   await session.send('Emulation.setSafeAreaInsetsOverride',{insets});await settle(page);
   for(const control of [back,dialog.locator('#resource-confirm'),dialog.locator('.dialog-close')]){
    await control.focus();await settle(page);await checkEntry(size,control,insets);
   }
  }
 }
 await back.click();await settle(page);
 assert.equal(await dialog.locator('#resource-sp').inputValue(),'6');
 await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});await settle(page);
 assert.ok(await trigger.evaluate(el=>document.activeElement===el));
}

async function checkEntry(size,control,bounds,focused=true){
 const state=await control.evaluate(el=>{
  const b=el.getBoundingClientRect();
  const hit=document.elementFromPoint(b.x+b.width/2,b.y+b.height/2);
  // A centred hit test misses a close button covering the end of a long line.
  if(!el.matches('.dialog-close')){
   const close=el.closest('dialog').querySelector('.dialog-close').getBoundingClientRect();
   const style=getComputedStyle(el);
   const gap=el.matches('.profile-editor input:focus-visible')?3+parseFloat(style.outlineWidth)+parseFloat(style.outlineOffset)-1:0;
   if(close.left<b.right+gap&&close.right>b.left-gap&&close.top<b.bottom+gap&&close.bottom>b.top-gap)return {overlap:true,id:el.id||el.name||el.className,width:innerWidth,height:innerHeight};
  }
  return {id:el.id||el.className,active:el===document.activeElement,hit:el.contains(hit),
   left:b.left,right:innerWidth-b.right,top:b.top,bottom:innerHeight-b.bottom,
   width:innerWidth,height:innerHeight,overflow:el.closest('dialog').scrollWidth-el.closest('dialog').clientWidth};
 });
 assert.ok(state.hit&&(!focused||state.active)&&state.overflow<=1&&
  Object.entries(bounds).every(([edge,n])=>state[edge]>=n-1),JSON.stringify({size,state,bounds}));
}

async function verifyEntryInsets(page,session,size,field,close,apply,value='6',{longText=false,cursor}={}){
 for(const [width,height,k] of [[320,568,260],[390,844,320],[568,320,154],[844,390,168],[744,1133,570],[1133,744,330],[820,1180,580],[1180,820,374]]){
  await page.setViewportSize({width,height});await settle(page);
  for(const [left,right,top,bottom] of [[0,0,0,0],[44,0,0,20],[0,44,0,20],[0,0,32,28]]){
   const insets={left,right,top,bottom};
   await session.send('Emulation.setSafeAreaInsetsOverride',{insets});await settle(page);
   for(const control of [field,close,apply]){
    await control.focus();await settle(page);await checkEntry(size,control,insets);
   }
   await field.focus();
   for(const offset of [0,42]){
    await resizeVisibleArea(page,k,offset,offset?'scroll':'resize');await settle(page);
    const bounds={left,right,top:Math.max(offset,top),bottom:height-offset-k};
    await checkEntry(size,field,bounds);await checkEntry(size,close,bounds,false);
    assert.equal(await field.inputValue(),value);
    if(cursor!==undefined)assert.deepEqual(await field.evaluate(el=>[el.selectionStart,el.selectionEnd]),[cursor,cursor]);
    const overflow=await field.evaluate(el=>el.scrollWidth>el.clientWidth+1);
    if(width===320&&longText)assert.ok(overflow,'Long fixture must exercise horizontal scrolling');
    if(overflow){
     // Long single-line names scroll inside the input, never in the dialog.
     assert.ok(longText,JSON.stringify({width,height,size,insets,offset,value}));
     for(const [key,position] of [['Home',0],['End',value.length]]){
      await field.press(key);await settle(page);
      const caret=await field.evaluate(el=>({
       selection:[el.selectionStart,el.selectionEnd],
       left:el.scrollLeft,max:el.scrollWidth-el.clientWidth,
       outer:[el.closest('#dialog-content').scrollLeft,el.closest('dialog').scrollLeft]
      }));
      assert.deepEqual(caret.selection,[position,position]);
      assert.deepEqual(caret.outer,[0,0]);
      assert.ok(Math.abs(caret.left-(key==='Home'?0:caret.max))<=1,JSON.stringify({key,caret,width,height,size}));
      await checkEntry(size,field,bounds);
     }
    }
   }
   await resizeVisibleArea(page,null,null);await settle(page);
   await checkEntry(size,field,insets);
   assert.equal(await field.inputValue(),value);
  }
 }
}

async function verifySheetInsets(page,session,size){
 for(const [width,height] of [[320,568],[390,844],[568,320],[700,320],[720,900],[744,1133],[820,1180],[1000,568],[1000,600],[1133,744],[1180,820],[1512,982]]){
  await page.setViewportSize({width,height});await settle(page);
  for(const [left,right,top,bottom] of [[0,0,0,0],[44,0,0,20],[0,44,0,20],[0,0,32,28]]){
   await session.send('Emulation.setSafeAreaInsetsOverride',{insets:{left,right,top,bottom}});await settle(page);
   await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));await settle(page);
   const items=page.locator('.hero-toolbar .profile-sections button:visible');
   await page.keyboard.press('Tab');
   for(const [name,target] of [['level',page.locator('#advance-class')],['first',items.first()],['last',items.last()]]){
    await target.focus();await settle(page);
    const state=await target.evaluate(el=>{
     const b=el.getBoundingClientRect(),css=getComputedStyle(el),pad=Math.max(0,parseFloat(css.outlineWidth)+parseFloat(css.outlineOffset));
     const hit=document.elementFromPoint(b.x+b.width/2,b.y+b.height/2);
     return {left:Math.round(b.left-pad),right:Math.round(innerWidth-b.right-pad),top:Math.round(b.top-pad),bottom:Math.round(innerHeight-b.bottom-pad),hit:el.contains(hit),active:el.matches(':focus-visible')&&parseFloat(css.outlineWidth)>0,other:hit?.id};
    });
    assert.ok(state.active&&state.hit&&state.left>=left-1&&state.right>=right-1&&state.top>=top-1&&state.bottom>=bottom-1,
      JSON.stringify({size,width,height,left,right,top,bottom,name,state}));
   }
  }
 }
}

async function verifyResourceInsets(page,session,size){
 const slots=page.locator('#quick-state .resource-dots button:visible');
 const tools=page.locator('#quick-tools-toggle');
 const controls=[page.locator('#rest'),tools,slots.first(),slots.last()];
 for(const [width,height] of [[320,568],[390,844],[568,320],[700,320],[720,900],[744,1133],[820,1180],[1000,568],[1000,600],[1133,744],[1180,820],[1512,982]]){
  await page.setViewportSize({width,height});await settle(page);
  for(const [left,right,top,bottom] of [[0,0,0,0],[44,0,0,20],[0,44,0,20],[0,0,32,28]]){
   const insets={left,right,top,bottom};
   await session.send('Emulation.setSafeAreaInsetsOverride',{insets});await settle(page);
   assert.ok(await slots.count()>1);
   await page.keyboard.press('Tab');
   for(const target of controls){
    await target.focus();await settle(page);
    await checkResourceEdge(target,size,width,height,insets);
    await page.keyboard.press('Tab');await settle(page);
    await page.keyboard.press('Shift+Tab');await settle(page);
    await checkResourceEdge(target,size,width,height,insets);
   }
  }
 }
 // The system can report its new safe area a frame after the rotation.
 for(const target of controls){
  await page.setViewportSize({width:1512,height:982});await settle(page);
  await page.keyboard.press('Tab');await target.focus();await settle(page);
  for(const [width,height,left,right,top,bottom] of [[820,1180,0,0,32,28],[1180,820,44,0,0,24],
   [390,844,0,0,32,28],[700,320,0,44,0,20],[320,568,0,0,0,0],[1512,982,0,0,0,0]]){
   const insets={left,right,top,bottom};
   await page.setViewportSize({width,height});await settle(page);
   await session.send('Emulation.setSafeAreaInsetsOverride',{insets});await settle(page);
   await checkResourceEdge(target,size,width,height,insets);
  }
 }
 // Respect readers who deliberately left a focused control behind.
 for(const horizontal of [false,true]){
  await page.setViewportSize({width:390,height:844});await settle(page);
  await session.send('Emulation.setSafeAreaInsetsOverride',{insets:{left:0,right:0,bottom:0,top:0}});
  const target=horizontal?slots.last():page.locator('#rest');
  await target.focus();await settle(page);
  if(horizontal)await page.locator('#quick-resource-list').evaluate(el=>{el.scrollLeft=0;});
  else await page.evaluate(()=>window.scrollTo({top:document.documentElement.scrollHeight,behavior:'instant'}));
  await settle(page);
  const stayedAway=()=>target.evaluate((el,horizontal)=>{
   const box=el.getBoundingClientRect();
   return document.activeElement===el&&(horizontal
    ?box.left>=el.closest('#quick-resource-list').getBoundingClientRect().right
    :box.bottom<=0);
  },horizontal);
  assert.ok(await stayedAway());
  await session.send('Emulation.setSafeAreaInsetsOverride',{insets:{left:0,right:44,bottom:20,top:0}});
  await settle(page);
  assert.ok(await stayedAway());
 }
}

async function verifyHeadingInsets(page,session,size){
 const measure=async(route,width,height,insets)=>{
  const action={play:'#play-battle-toggle',campaign:'.workspace-return-action'}[route];
  await page.locator(action??'.play-heading h1').waitFor();
  // Let the route restore its own focus before measuring the top of the page.
  await settle(page);
  await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));await settle(page);
  const boxes=await page.evaluate(action=>[action,'.play-heading h1','#workspace-hero-link','#workspace-health','#workspace-wallet'].filter(Boolean).map(selector=>{
   const el=document.querySelector(selector),b=el.getBoundingClientRect();
   return {selector,left:b.left,right:innerWidth-b.right,top:b.top,width:b.width,height:b.height,
    hit:el.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2))};
  }),action);
  if(action&&(insets.top||insets.right)){
   await page.keyboard.press('Tab');
   const ring=await page.locator(action).evaluate(el=>{
    el.focus({preventScroll:true});
    const css=getComputedStyle(el),b=el.getBoundingClientRect();
    const clearance=parseFloat(css.outlineWidth)+parseFloat(css.outlineOffset);
    return {visible:el.matches(':focus-visible')&&parseFloat(css.outlineWidth)>0,
     top:b.top-clearance,right:innerWidth-b.right-clearance};
   });
   assert.ok(ring.visible&&ring.top>=insets.top-1&&ring.right>=insets.right-1,
    JSON.stringify({route,width,height,insets,size,ring}));
  }
  for(const box of boxes){
   assert.ok(box.width>0&&box.height>0&&box.left>=insets.left-1&&box.right>=insets.right-1&&
    box.top>=insets.top-1&&(box.selector!==action||box.hit),JSON.stringify({route,width,height,insets,size,box}));
  }
 };
 for(const [width,height] of [[320,568],[390,844],[568,320],[700,320],[744,1133],[1000,568],[1000,600],[1133,744],[1180,820],[1512,982]]){
  await page.setViewportSize({width,height});
  for(const [left,right,top] of [[0,0,0],[0,0,32],[44,0,0],[0,44,0]]){
   const insets={left,right,top,bottom:0};
   await session.send('Emulation.setSafeAreaInsetsOverride',{insets});
   await measure('play',width,height,insets);
   await page.locator('#workspace-hero-link').tap();
   await page.locator('body[data-page=hero]').waitFor();
   await measure('hero',width,height,insets);
   await page.locator('nav [data-page=play]:visible').tap();
   await page.locator('body[data-page=play]').waitFor();
   await page.locator('nav [data-page=campaign]:visible').tap();
   await page.locator('body[data-page=campaign]').waitFor();
   await measure('campaign',width,height,insets);
   await page.locator('.workspace-return-action').tap();
   await page.locator('body[data-page=play]').waitFor();
  }
 }
}

async function verifyShortSidebar(page,session,size){
 if(mode==='--short-sidebar-fallback'){
  let blocked=0;
  await page.route('**/*',route=>{
   if(route.request().resourceType()!=='font')return route.continue();
   blocked++;
   return route.abort();
  });
  await page.emulateMedia({forcedColors:'active',colorScheme:size===16?'light':'dark'});
  await page.reload();
  await page.locator('#sync-status[data-state=ready]').waitFor();
  await page.evaluate(()=>document.fonts.ready);
  assert.ok(blocked&&await page.evaluate(()=>matchMedia('(forced-colors: active)').matches));
 }
 const rail=page.locator('.sidebar nav');
 const buttons=rail.locator('button:visible');
 const sizes=[[1000,600],[1180,720],[1320,600],[1366,719],[1366,720],[1366,768],[1366,820],[1320,899],[1320,900],[1320,960],[1512,982]];
 for(const left of [0,44]){
  await session.send('Emulation.setSafeAreaInsetsOverride',{insets:{left,right:0,top:0,bottom:left?24:0}});
  for(const [width,height] of sizes){
   await page.setViewportSize({width,height});
   await settle(page);
   assert.equal(await page.locator('#workspace-session-date').isVisible(),height>=720,JSON.stringify([width,height,size,left,await page.locator('.workspace-session-card').textContent(),page.url()]));
   // Stress the badge width without creating thousands of journal entries.
   await page.evaluate(()=>{
    const count=document.querySelector('#pending-count');
    count.hidden=false;
    count.textContent='1234';
   });
   await settle(page);
   // Measure before any locator action can scroll the last destination into view.
   const rows=await buttons.evaluateAll(measure);
   const id=[width,height,size,left].join('/');
   assert.equal(rows.length,width>=1320&&height>=900?10:9,id);
   for(const row of rows){
    assert.ok(row.visible&&row.drawn&&row.inside&&row.named&&row.rect[0]>=44&&row.rect[1]>=44,id+' '+JSON.stringify(row));
   }
  }
 }
 // Use physical coordinates. Locator.tap() would reveal a clipped row for us.
 const tap=async key=>{
  const button=rail.locator('[data-page='+key+']');
  const box=await button.boundingBox();
  await page.touchscreen.tap(box.x+box.width/2,box.y+box.height/2);
  await page.locator('body[data-page='+key+']').waitFor();
  await settle(page);
  assert.equal(await button.getAttribute('aria-current'),'page');
 };
 const resize=async(width,height)=>{
  await page.setViewportSize({width,height});
  await settle(page);
 };
 await resize(1366,720);
 await tap('library');
 await tap('spells');
 await tap('campaign');
 await page.locator('.campaign-sections [data-target=people]').tap();
 const people=rail.locator('[data-campaign-people-shortcut]');
 await resize(1320,900);
 await people.waitFor();
 for(let i=0;i<20&&!await people.evaluate(b=>b===document.activeElement);i++){
  await page.keyboard.press('Shift+Tab');
 }
 const [shortcut]=await people.evaluateAll(measure);
 assert.ok(shortcut.focused&&shortcut.visible,JSON.stringify(shortcut));
 for(const [width,height] of [[1366,720],[1000,600],[820,1180],[1320,900]]){
  await resize(width,height);
  const current=page.locator('.sidebar nav:visible [aria-current=page],.bottomnav:visible [aria-current=page]');
  const [row]=await current.evaluateAll(measure);
  assert.equal(row.key,height===900?'people':'campaign');
  assert.ok(row.visible&&row.inside&&row.focused,JSON.stringify(row));
 }
 await page.keyboard.press('Tab');
 const [last]=await rail.locator('button:focus').evaluateAll(measure);
 assert.ok(last?.key==='library'&&last.focused&&last.visible,JSON.stringify(last));
 await page.keyboard.press('Enter');
 await page.locator('body[data-page=library]').waitFor();
}

async function verifyRailInsets(page,session,size){
 for(const [width,height] of [[1000,600],[1024,768],[1133,744],[1180,820],[1280,800],[1320,900],[1512,982]]){
  await page.setViewportSize({width,height});
  let baseline;
  for(const left of [0,28,44]){
   await session.send('Emulation.setSafeAreaInsetsOverride',{insets:{left,right:0,top:0,bottom:24}});
   await settle(page);
   const layout=await page.locator('.sidebar').evaluate(sidebar=>{
    const nav=sidebar.querySelector('nav'),brand=sidebar.querySelector('#session-menu-trigger');
    return {start:brand.getBoundingClientRect().left,overflow:Math.max(nav.scrollWidth-nav.clientWidth,brand.scrollWidth-brand.clientWidth),
     sizes:[brand,...nav.querySelectorAll('button')].flatMap(el=>{
      const {width,height}=el.getBoundingClientRect();
      return [width,height];
     })};
   });
   const context=JSON.stringify({width,left,size,layout});
   assert.ok(layout.start>=left-1&&layout.overflow<=1,context);
   if(!left)baseline=layout.sizes;
   else assert.ok(layout.sizes.length===baseline.length&&
    layout.sizes.every((value,i)=>Math.abs(value-baseline[i])<1),context);
  }
 }
}

async function verifyMenuInsets(page,session,size){
 const trigger=page.locator('#session-menu-trigger');
 await page.locator('#sync-status[data-state=ready]').waitFor();
 const check=async(id,width,height,insets)=>{
  const {left,right,top,bottom}=insets;
  const state=await trigger.evaluate(crest=>{
   const el=document.activeElement,box=el.getBoundingClientRect(),brand=crest.getBoundingClientRect();
   const menu=document.querySelector('.session-menu-panel'),panel=menu.getBoundingClientRect();
   const css=getComputedStyle(el),pad=parseFloat(css.outlineWidth)+parseFloat(css.outlineOffset);
   return {id:el.id,left:Math.min(brand.left,panel.left),top:Math.min(brand.top,panel.top),
    right:innerWidth-panel.right,bottom:innerHeight-panel.bottom,
    focusRoom:Math.min(box.top-panel.top,panel.bottom-box.bottom,box.left-panel.left,panel.right-box.right)-pad,
    outlined:el.matches(':focus-visible')&&parseFloat(css.outlineWidth)>0,
    overflow:menu.scrollWidth-menu.clientWidth,
    hit:el.contains(document.elementFromPoint(box.x+box.width/2,box.y+box.height/2))};
  });
  assert.ok(state.id===id&&state.hit&&state.outlined&&state.focusRoom>=-1&&state.overflow<=1&&
   state.left>=left-1&&state.right>=right-1&&state.top>=top-1&&state.bottom>=bottom-1,
   JSON.stringify({size,width,height,insets,id,state}));
 };
 for(const [width,height] of [[320,212],[320,568],[390,844],[480,320],[568,320],[700,212],[744,1133],[1000,568],[1180,820],[1512,982]]){
  await page.setViewportSize({width,height});await settle(page);
  for(const [left,right,top,bottom] of [[28,0,0,24],[0,28,0,24],[0,0,32,28],[0,0,0,0]]){
   const insets={left,right,top,bottom};
   await session.send('Emulation.setSafeAreaInsetsOverride',{insets});
   await settle(page);
   await trigger.press('Enter');
   await page.locator('#session-menu[open]').waitFor();
   for(const id of ['sync-check','session-settings','campaign-settings','data-settings','sync-history-chip']){
    await page.keyboard.press('Tab');await settle(page);
    await check(id,width,height,insets);
    // System bars may appear after rotation without another window resize.
    if(height===212&&!top&&!bottom){
     const reduced={left:0,right:0,top:32,bottom:28};
     await session.send('Emulation.setSafeAreaInsetsOverride',{insets:reduced});
     await settle(page);
     await check(id,width,height,reduced);
     await session.send('Emulation.setSafeAreaInsetsOverride',{insets});
     await settle(page);
    }
   }
   await page.keyboard.press('Escape');await settle(page);
   assert.ok(await trigger.evaluate(el=>el===document.activeElement&&!el.closest('details').open));
  }
 }
}

async function verifyInsets(page,size){
 const session=await page.context().newCDPSession(page);
 await page.goto(origin+'/#play');
 const dock=page.locator('.bottomnav');
 const buttons=dock.locator('button:visible');
 await page.locator('nav [data-page=play][aria-current=page]:visible').waitFor();
 await page.evaluate(()=>document.fonts.ready);
 const check=async(i,left,right,bottom,width)=>{
  const state=await buttons.nth(i).evaluate(el=>{
   const b=el.getBoundingClientRect(),nav=el.closest('nav'),area=nav.getBoundingClientRect();
   return {left:b.left-area.left,right:area.right-b.right,bottom:area.bottom-b.bottom,
    key:el.dataset.page,focused:el===document.activeElement,
    hit:el.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2))};
  });
  assert.ok(state.focused&&state.hit&&state.left>=left-1&&state.right>=right-1&&state.bottom>=bottom-1,
   JSON.stringify({size,width,left,right,bottom,state}));
 };
 for(const [width,height] of [[320,568],[390,844],[480,320],[540,760],[568,320],[700,320],[744,1133],[1000,568]]){
  await page.setViewportSize({width,height});await settle(page);
  assert.equal(await buttons.count(),8);
  for(const [left,right,bottom] of [[28,0,20],[0,28,20],[0,0,0]]){
   const edge=left?0:7;
   await buttons.nth(edge).focus();await settle(page);
   await session.send('Emulation.setSafeAreaInsetsOverride',{insets:{left,right,bottom,top:0}});
   await settle(page);
   await check(edge,left,right,bottom,width);
   await buttons.first().focus();
   for(let i=0;i<8;i++){
    if(i)await page.keyboard.press('Tab');
    await settle(page);
    await check(i,left,right,bottom,width);
   }
  }
 }
 // Tapping an already focused tab after a pan does not fire focusin again.
 if(size===24){
  for(const [width,height] of [[320,568],[480,800],[568,320]]){
   await page.setViewportSize({width,height});await settle(page);
   for(const key of ['library','play']){
    const button=dock.locator('[data-page='+key+']');
    for(let tap=1;tap<=2;tap++){
     await dock.evaluate((nav,key)=>{
      nav.scrollLeft=key==='play'?24:nav.scrollWidth-nav.clientWidth-24;
     },key);
     await settle(page);
     const area=await dock.boundingBox(),box=await button.boundingBox();
     const left=key==='play';
     assert.ok(left?box.x<area.x:box.x+box.width>area.x+area.width,'partially hidden '+key);
     // Locator.tap would reveal the entire tab before tapping it.
     await page.touchscreen.tap(area.x+(left?12:area.width-12),box.y+box.height/2);
     await settle(page);
     const [row]=await button.evaluateAll(measure);
     assert.ok(row.selected&&row.visible&&row.inside,JSON.stringify({width,key,tap,row}));
    }
   }
  }
 }
 await verifyRailInsets(page,session,size);
 await verifyMenuInsets(page,session,size);
}

async function verify(page,size){
 const buttons=page.locator(rail).locator('button:visible');
 await page.goto(origin+'/#play');
 await page.locator('nav [data-page=play][aria-current=page]:visible').waitFor();
 await page.evaluate(()=>document.fonts.ready);
 await verifyTabletDock(page,size);
 if(!size){
  await verifyPhoneDock(page);
  await page.emulateMedia({forcedColors:'active'});
  try{
   assert.ok(await page.evaluate(()=>matchMedia('(forced-colors: active)').matches));
   await verifyPhoneDock(page);
  }finally{await page.emulateMedia({forcedColors:'none'})}
 }
 for(const width of [390,412,421,430,440,479,480]){
  await page.setViewportSize({width,height:844});await settle(page);
  const dock=page.locator('.bottomnav');
  const box=await dock.evaluate(el=>({width:el.clientWidth,content:el.scrollWidth}));
  if(!size){
   assert.ok(box.content<=box.width,JSON.stringify({width,box}));
   const rows=await buttons.evaluateAll(measure);
   assert.ok(rows.every(row=>row.visible&&row.rect[0]>=44&&row.rect[1]>=44));
   if(width<480){
    const gaps=rows.slice(1).map((row,i)=>row.labelLeft-rows[i].labelRight);
    assert.ok(Math.min(...gaps)>=5,JSON.stringify({width,box,gaps}));
   }
  }
  const quick=dock.locator('[data-page=play]');
  assert.equal((await quick.innerText()).trim(),width<480||size===24?'Игра':'Быстрый доступ');
  assert.equal(await dock.getByRole('button',{name:/Быстрый доступ/}).count(),1);
 }
 let selections=0,rotations=0;
 for(const [width,height] of profiles){
  await page.setViewportSize({width,height});await settle(page);
  const initial=await buttons.evaluateAll(measure);
  await page.locator(rail).evaluate(el=>{el.scrollLeft=el.scrollWidth;el.scrollTop=el.scrollHeight;});
  const keys=initial.map(row=>row.key);
  assert.deepEqual(keys.filter(key=>common.includes(key)),common,width+' shared navigation order');
  if(width===1512)assert.ok(keys.includes('people'));
  for(const row of initial)assert.ok(row.icon&&row.drawn,JSON.stringify({width,height,row}));
  assert.equal(new Set(initial.map(row=>row.icon)).size,keys.length);
  for(let i=1;i<=keys.length;i++){
   const j=i%keys.length;
   if(!size&&width===390){
    // Locator.tap() scrolls its target into view and can hide a clipped last tab.
    const {x,y,width:w,height:h}=await buttons.nth(j).boundingBox();
    await page.touchscreen.tap(x+w/2,y+h/2);
    assert.equal(await page.locator('.bottomnav').evaluate(el=>el.scrollLeft),0);
   }else await buttons.nth(j).tap();
   await settle(page);
   const rows=await buttons.evaluateAll(measure);
   assert.deepEqual(rows.filter(row=>row.selected).map(row=>row.key),[keys[j]]);
   assert.deepEqual(rows.map(row=>row.key),keys);
   assert.ok(rows[j].visible,width+'×'+height+' '+JSON.stringify(rows[j]));
   rows.forEach((row,k)=>{
    const context=width+'×'+height+' '+keys[j]+' '+JSON.stringify(row);
    assert.ok(row.drawn&&row.named&&row.inside&&row.centered,context);
    assert.equal(row.icon,initial[k].icon);
    assert.ok(row.rect.every((v,n)=>Math.abs(v-initial[k].rect[n])<1),context);
   });
   selections++;
  }
 }
 for(const key of common){
  const button=page.locator('nav button[data-page='+key+']:visible');
  await button.focus();
  await page.keyboard.press('Tab');await page.keyboard.press('Shift+Tab');
  for(const [width,height] of [...profiles,[1180,820],[1512,982]]){
   await page.setViewportSize({width,height});await settle(page);
   const [row]=await button.evaluateAll(measure);
   assert.ok(row?.visible&&row.focused,width+'×'+height+' '+key+' '+JSON.stringify(row));
   rotations++;
  }
 }
 return {selections,rotations,peopleFocus:await verifyPeopleFocus(page)};
}

const fixture=createQuickAccessFixture({campaignPeople:true,
 session:verifyEdges===verifyShortSidebar?{name:'Длинная дорога к затерянной башне',playedOn:'2026-12-27'}:null,
 journalProposal:mode==='--event',wizardBook:['--mark','--class-edit'].includes(mode),classAdvancement:mode==='--sheet',coinWalletWrites:mode==='--wallet',chargedItem:mode==='--charges',emptyThirdCircle:mode==='--manual'});
try{
 await new Promise((ok,fail)=>fixture.server.once('error',fail).listen(4337,'127.0.0.1',ok));
 const revision=async()=>(await (await fetch(origin+'/api/workspace')).json()).revision;
 const before=await revision();
 const fontSizes=verifyEdges===verifySidebarPress?[24,28]:insets?[0,16,24]:[14,16,24,0];
 for(const size of fontSizes){
  const engine=process.env.SKAZ_QA_ENGINE?{executablePath:process.env.SKAZ_QA_ENGINE}:{channel:'msedge'};
  const browser=await chromium.launch({...engine,ignoreDefaultArgs:['--hide-scrollbars'],args:size?['--blink-settings=minimumFontSize='+size]:[]});
  try{
   if(insets){
    const page=await browser.newPage((mobileTouch||mode==='--tablet-route')?{hasTouch:true,isMobile:true,deviceScaleFactor:2}:{hasTouch:true});
    try{
     if(verifyEdges){
      const theme=size===24?'coal':size===16?'atlas':'polar';
      await page.addInitScript(value=>localStorage.setItem('skaz-theme',value),theme);
      const routes={'--keyboard-dock':'spells','--book-tab':'spells','--profile':'hero','--class-edit':'hero','--quest':'quests','--event':'journal','--items':'inventory','--mark':'library','--sheet':'hero','--stats':'hero'};
      await page.goto(origin+'/#'+(routes[mode]||'play'));
      await page.locator('#sync-status[data-state=ready]').waitFor();
      await page.evaluate(()=>document.fonts.ready);
      if(mode==='--note-route')assert.equal(await page.locator('body').getAttribute('data-theme'),theme);
      await verifyEdges(page,await page.context().newCDPSession(page),size);
     }else await verifyInsets(page,size);
     assert.equal(await revision(),before);
     if(mode==='--tablet-route')console.log(size,'tablet route OK');
     else if(mode!=='--dock-pan')console.log(size,mode==='--note-route'?'note route OK':'safe areas OK');
    }finally{await page.close();}
    continue;
   }
   for(const theme of ['polar','coal','atlas']){
    const page=await browser.newPage({hasTouch:true});
    page.setDefaultTimeout(5000);
    try{
     await page.addInitScript(value=>localStorage.setItem('skaz-theme',value),theme);
     if(size===14||size===16){
      await verifyShortTargets(page,size);
      assert.equal(await revision(),before);
      console.log(theme,size,'short targets OK');
      continue;
     }
     const result=await verify(page,size);
     assert.deepEqual(result,{selections:75,rotations:88,peopleFocus:36});
     console.log(theme,size,result);
     assert.equal(await revision(),before);
    }finally{await page.close();}
   }
  }finally{await browser.close();}
 }
}finally{await fixture.stop();}
