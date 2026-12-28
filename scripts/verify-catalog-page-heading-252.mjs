import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';

if(!process.argv[2])throw Error('Usage: node scripts/verify-catalog-page-heading-252.mjs PLAYWRIGHT_PACKAGE_JSON [--rotation-only]');
const rotationOnly=process.argv.includes('--rotation-only');
const {chromium}=createRequire(resolve(process.argv[2]))('playwright');
const origin='http://127.0.0.1:4337';
const frame=page=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
const sizes=[[320,212],[320,240],[390,212],[568,256],[700,260],[700,261],[390,844],[820,1180],[1180,820],[1512,982]];

const returnSizes=[[320,212],[320,260],[320,261],[320,339],[320,340],[320,568],[390,240],[390,844],
 [568,256],[700,212],[744,1133],[1000,600],[1180,820]];

function measure(el){
 const r=el.getBoundingClientRect();
 const dock=document.querySelector('.bottomnav').getBoundingClientRect();
 const edge=dock.height?dock.top:innerHeight;
 const style=getComputedStyle(el);
 const ring=el.id!=='catalog-result-heading'||style.outlineStyle==='none'?0:parseFloat(style.outlineOffset)+parseFloat(style.outlineWidth);
 const crest=document.querySelector('#session-menu-trigger').getBoundingClientRect();
 const clear=el.id!=='catalog-result-heading'||(r.left-ring>=crest.right&&el.scrollWidth<=el.clientWidth+1);
 return {top:r.top,bottom:r.bottom,edge,ring,clear,visible:clear&&r.top>=ring-1&&r.bottom+ring<=edge+1&&
  (el.id==='catalog-result-heading'?[r.top+1,r.bottom-1]:[(r.top+r.bottom)/2]).every(y=>el.contains(document.elementFromPoint(r.left+r.width/2,y)))};
}

async function check(page,width,height,layout){
 await page.setViewportSize({width,height});
 await page.locator('[data-catalog-layout='+layout+']').press('Enter');
 const entry=page.locator('#catalog-results [data-catalog-entry]').first();
 await entry.waitFor();
 const heading=page.locator('#catalog-result-heading');
 const first=await entry.locator('strong').innerText();
 for(const forward of [true,false]){
  const id=forward?'catalog-next-bottom':'catalog-prev-bottom';
  if(forward&&width===320&&height===212&&layout==='cards'){
   await entry.focus();
   for(let i=0;i<60&&await page.evaluate(()=>document.activeElement.id)!==id;i++){
    await page.keyboard.press('Tab');
    await frame(page);
    const target=page.locator(':focus');
    const title=target.locator('strong');
    const info=await (await title.count()?title:target).evaluate(measure);
    assert.ok(info.visible,JSON.stringify(info));
   }
   assert.equal(await page.evaluate(()=>document.activeElement.id),id);
   await page.keyboard.press('Enter');
  }else await page.locator('#'+id).press('Enter');
  await page.waitForFunction(range=>document.activeElement.id==='catalog-result-heading'&&
   document.activeElement.innerText.includes(range),forward?'21–40':'1–20');
  await frame(page);
  const position=await heading.evaluate(measure);
  assert.ok(position.ring>0&&position.visible,JSON.stringify({width,height,layout,forward,position}));
  assert.equal(await entry.locator('strong').innerText()===first,!forward);
  await page.keyboard.press('Tab');
  await frame(page);
  assert.ok(await entry.evaluate(el=>document.activeElement===el));
  const title=await entry.locator('strong').evaluate(measure);
  assert.ok(title.visible,JSON.stringify({width,height,layout,forward,title}));
 }
}

async function checkFooter(page){
 const session=await page.context().newCDPSession(page);
 const inset=(left,right)=>session.send('Emulation.setSafeAreaInsetsOverride',{insets:{left,right,bottom:0,top:0}});
 const prev=page.locator('#catalog-prev-bottom');
 const pageNumber=n=>page.waitForFunction(number=>document.activeElement?.id==='catalog-result-heading'&&
  Number(document.querySelector('.catalog-pages>span')?.innerText.split('/')[0])===number,n);
 try{
  for(const [width,height] of [[320,568],[390,844],[568,212],[844,390],[744,1133],[1000,599]]){
   await page.setViewportSize({width,height});
   for(const [left,right] of [[0,0],[44,0],[0,44]]){
    await inset(left,right);
    await page.locator('#catalog-next-bottom').press('Enter');
    await pageNumber(2);
    // A short viewport lets the active previous button reach the menu while scrolling.
    await prev.evaluate(el=>scrollBy({top:el.getBoundingClientRect().top-10,behavior:'instant'}));
    await frame(page);
    const state=await prev.evaluate(button=>{
     const menu=document.querySelector('#session-menu-trigger').getBoundingClientRect();
     const nav=button.parentElement;
     const controls=[...nav.querySelectorAll('button'),document.querySelector('.catalog-footer button')];
     const boxes=controls.map(n=>n.getBoundingClientRect());
     const x=boxes[0].left+6,y=boxes[0].top+14;
     return {x,y,gap:Math.min(...boxes.map(b=>b.left))-menu.right,
      end:innerWidth-Math.max(...boxes.map(b=>b.right)),
      hit:button.contains(document.elementFromPoint(x,y)),
      aligned:boxes[0].top===boxes[1].top,
      touch:boxes.every(b=>b.width>=44&&b.height>=44),
      clipped:[nav,...controls].some(n=>n.scrollWidth>n.clientWidth+1)};
    });
    assert.ok(state.gap>=7&&state.end>=right&&state.hit&&state.aligned&&state.touch&&!state.clipped,
     JSON.stringify({width,height,left,right,state}));
    await page.touchscreen.tap(state.x,state.y);
    await pageNumber(1);
   }
  }
 }finally{
  await inset(0,0);
  await session.detach();
 }
}

async function checkSort(page){
 const result=await page.locator('#catalog-sort').evaluate(field=>{
  const label=field.labels[0];
  const range=document.createRange();
  range.selectNodeContents(label.firstChild);
  const hits=(el,r,dx,dy)=>[r.left+dx,r.right-dx].every(x=>
   [r.top+dy,r.bottom-dy].every(y=>el.contains(document.elementFromPoint(x,y))));
  const caption=range.getBoundingClientRect();
  const box=field.getBoundingClientRect();
  const style=getComputedStyle(field);
  const ring=parseFloat(style.outlineOffset)+parseFloat(style.outlineWidth);
  const menu=document.querySelector('.bottomnav').getBoundingClientRect();
  const crest=document.querySelector('.workspace-crest').getBoundingClientRect();
  const clear=style.outlineStyle!=='none'&&ring>0&&box.bottom+ring<=(menu.height?menu.top:innerHeight)
   &&box.top>=ring&&(box.left-ring>=crest.right||box.top-ring>=crest.bottom);
  const modes=[...document.querySelectorAll('.catalog-layout button')];
  const visibleModes=innerHeight<340||innerWidth>640||
   (modes.length===2&&modes.every(button=>hits(button,button.getBoundingClientRect(),8,6)));
  return {focused:document.activeElement===field,label:hits(label,caption,2,2),clear,visibleModes,
   control:hits(field,box,8,2),top:caption.top,bottom:box.bottom};
 });
 assert.ok(result.visibleModes&&result.focused&&result.clear&&result.label&&result.control,JSON.stringify({...page.viewportSize(),...result}));
}

async function checkReturn(page,width,height,untilLast){
 await page.setViewportSize({width,height});
 await page.locator('[data-catalog-layout=cards]').press('Enter');
 const next=page.locator('#catalog-next-bottom');
 const heading=page.locator('#catalog-result-heading');
 const sort=page.locator('#catalog-sort');
 const initial=await heading.innerText();
 const match=initial.match(/Найдено:\s*(\d+)\s*·\s*1–(\d+)/);
 assert.ok(match,initial);
 const total=Number(match[1]);
 const limit=Number(match[2]);
 const pages=Number((await page.locator('.catalog-pages>span').innerText()).split('/')[1]);
 assert.ok(Number.isInteger(pages)&&pages>1);
 assert.equal(pages,Math.ceil(total/limit));
 const end=untilLast?pages:2;
 for(let current=2;current<=end;current++){
  await next.press('Enter');
  await page.waitForFunction(n=>document.activeElement?.id==='catalog-result-heading'&&
   Number(document.querySelector('.catalog-pages>span')?.innerText.split('/')[0])===n,current);
  await frame(page);
  const position=await heading.evaluate(measure);
  assert.ok(position.ring>0&&position.visible,JSON.stringify({width,height,current,position}));
 }
 const first=(end-1)*limit+1;
 const last=Math.min(total,end*limit);
 assert.ok((await heading.innerText()).endsWith(first+'–'+last));
 assert.equal(await page.locator('#catalog-results [data-catalog-entry]').count(),last-first+1);
 assert.equal(await next.isDisabled(),end===pages);
 await page.keyboard.press('Shift+Tab');
 await frame(page);
 await checkSort(page);
 assert.ok((await sort.evaluate(measure)).visible);
 await page.keyboard.press('ArrowDown');
 await page.waitForFunction(text=>document.querySelector('#catalog-result-heading')?.innerText===text,initial);
 await frame(page);
 assert.equal(await sort.inputValue(),'name');
 await checkSort(page);
 assert.ok((await sort.evaluate(measure)).visible);
 const restored=page.waitForResponse(response=>{
  const url=new URL(response.url());
  return url.pathname==='/api/catalog'&&url.searchParams.get('kind')==='spell'&&
   !url.searchParams.has('sort')&&url.searchParams.get('offset')==='0';
 });
 await page.keyboard.press('ArrowUp');
 const response=await restored;
 assert.ok(response.ok());
 await response.finished();
 await page.waitForFunction(()=>document.querySelector('#catalog-sort')?.value===''&&
  document.querySelector('#catalog-next-bottom')?.disabled===false);
 await frame(page);
 console.log('return',width,height,end);
}

async function checkOrientation(page,width,height,reading){
 await page.setViewportSize({width,height});
 await page.locator('[data-catalog-layout=cards]').press('Enter');
 await page.locator('#catalog-next-bottom').press('Enter');
 await page.waitForFunction(()=>document.activeElement?.id==='catalog-result-heading'&&
  document.activeElement.innerText.includes('21–40'));
 await page.keyboard.press('Shift+Tab');
 await frame(page);
 await checkSort(page);
 const heading=page.locator('#catalog-result-heading');
 const range=await heading.innerText();
 const sort=page.locator('#catalog-sort');
 const initial=await sort.inputValue();
 const away=()=>sort.evaluate(field=>field===document.activeElement&&field.getBoundingClientRect().bottom<0);
 if(reading){
  await page.locator('#catalog-results [data-catalog-entry]').nth(12).evaluate(card=>
   card.scrollIntoView({block:'center',behavior:'instant'}));
  await frame(page);
  assert.ok(await away());
 }
 await page.setViewportSize({width:height,height:width});
 await frame(page);
 await frame(page);
 if(reading)assert.ok(await away(),'Manual reading position pulled back to the sort field');
 else await checkSort(page);
 assert.equal(await sort.inputValue(),initial);
 assert.equal(await heading.innerText(),range);
 const list=page.locator('[data-catalog-layout=list]');
 await list.tap();
 assert.equal(await list.getAttribute('aria-pressed'),'true');
 assert.equal(await heading.innerText(),range);
 await page.locator('#catalog-prev-bottom').press('Enter');
 await page.waitForFunction(()=>document.activeElement?.id==='catalog-result-heading'&&
  document.activeElement.innerText.includes('1–20'));
}

const fixture=createQuickAccessFixture({campaignPeople:true});
try{
 await new Promise((ok,fail)=>fixture.server.once('error',fail).listen(4337,'127.0.0.1',ok));
 const revision=async()=>(await (await fetch(origin+'/api/workspace')).json()).revision;
 const before=await revision();
 for(const large of [true,false]){
  const browser=await chromium.launch({channel:'msedge',ignoreDefaultArgs:['--hide-scrollbars'],
   args:large?['--blink-settings=minimumFontSize=24']:[]});
  try{
   for(const theme of ['polar','coal','atlas']){
    const page=await browser.newPage({viewport:{width:320,height:212},hasTouch:true});
    page.setDefaultTimeout(5000);
    try{
     await page.addInitScript(t=>localStorage.setItem('skaz-theme',t),theme);
     await page.goto(origin+'/#library');
     await page.locator('[data-catalog-kind=spell]').press('Enter');
     assert.equal(await page.locator('body').getAttribute('data-theme'),theme);
     if(!rotationOnly){
      await checkFooter(page);
      console.log(theme,large?'large':'normal','footer',18);
      for(const [w,h] of sizes)for(const mode of ['cards','list'])await check(page,w,h,mode);
      for(const [w,h] of returnSizes){
       const untilLast=large&&theme==='polar'&&h<=240&&w<=390;
       await checkReturn(page,w,h,untilLast);
      }
     }
     if(rotationOnly||theme==='polar'){
      for(const [w,h] of [[320,568],[568,320],[390,844],[844,390],[744,1133],[1133,744],
       [820,1180],[1180,820],[1000,600],[600,1000]]){
       for(const reading of [false,true])await checkOrientation(page,w,h,reading);
      }
      console.log(theme,large?'large':'normal','rotations',20);
     }
     if(!rotationOnly)console.log(theme,large?'large':'normal','pagination',sizes.length*4);
    }finally{await page.close();}
   }
  }finally{await browser.close();}
 }
 assert.equal(await revision(),before);
}finally{await fixture.stop();}
