import assert from 'node:assert/strict';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';

if(!process.argv[2])throw Error('Usage: node scripts/verify-navigation-labels-252.mjs PLAYWRIGHT_PACKAGE_JSON');
const {chromium}=createRequire(resolve(process.argv[2]))('playwright');
const origin='http://127.0.0.1:4337';
const profiles=[[1512,982],[1180,820],[820,1180],[1000,568],[744,1133],[390,844],[320,568],[700,320],[1180,460]];
const common=['play','hero','spells','inventory','journal','quests','campaign','library'];
const settle=page=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
const rail='.sidebar nav:visible,.bottomnav:visible';

function measure(buttons){
 return buttons.map(el=>{
  const nav=el.closest('nav'),area=nav.getBoundingClientRect();
  const b=el.getBoundingClientRect(),svg=el.querySelector('svg'),icon=svg.getBoundingClientRect();
  const text=document.createTreeWalker(el,NodeFilter.SHOW_TEXT),range=document.createRange(),lines=[];
  while(text.nextNode()){
   range.selectNodeContents(text.currentNode);
   for(const r of range.getClientRects())if(r.width&&r.height)lines.push(r);
  }
  const group=[icon,...lines],top=Math.min(...group.map(r=>r.top)),bottom=Math.max(...group.map(r=>r.bottom));
  const style=getComputedStyle(el);
  const clearance=style.outlineStyle==='none'?0:parseFloat(style.outlineWidth)+parseFloat(style.outlineOffset);
  return {
   key:el.dataset.page??'people',icon:svg.querySelector('use')?.getAttribute('href'),
   named:lines.length>0,selected:el.getAttribute('aria-current')==='page',
   focused:el===document.activeElement&&el.matches(':focus-visible')&&style.outlineStyle!=='none',
   visible:Math.min(b.left-area.left,area.right-b.right,b.top-area.top,area.bottom-b.bottom)>=clearance-1
    &&el.contains(document.elementFromPoint(b.left+b.width/2,b.top+b.height/2)),
   centered:Math.abs((top+bottom-b.top-b.bottom)/2)<=2.5,
   inside:group.every(r=>r.left>=b.left-1&&r.right<=b.right+1&&r.top>=b.top-1&&r.bottom<=b.bottom+1),
   // Compare within the scrollable content, allowing the rail itself to scroll.
   rect:[b.width,b.height,b.left+nav.scrollLeft,b.top+nav.scrollTop,icon.x+nav.scrollLeft,icon.y+nav.scrollTop],
  };
 });
}

async function verify(page){
 const buttons=page.locator(rail).locator('button:visible');
 await page.goto(origin+'/#play');
 await page.locator('nav [data-page=play][aria-current=page]:visible').waitFor();
 let selections=0,rotations=0;
 for(const [width,height] of profiles){
  await page.setViewportSize({width,height});await settle(page);
  const initial=await buttons.evaluateAll(measure);
  await page.locator(rail).evaluate(el=>{el.scrollLeft=el.scrollWidth;el.scrollTop=el.scrollHeight;});
  const keys=initial.map(row=>row.key);
  for(const key of common)assert.ok(keys.includes(key),width+' '+key);
  if(width===1512)assert.ok(keys.includes('people'));
  assert.ok(initial.every(row=>row.icon));
  assert.equal(new Set(initial.map(row=>row.icon)).size,keys.length);
  for(let i=1;i<=keys.length;i++){
   const j=i%keys.length;
   await buttons.nth(j).tap();await settle(page);
   const rows=await buttons.evaluateAll(measure);
   assert.deepEqual(rows.filter(row=>row.selected).map(row=>row.key),[keys[j]]);
   assert.deepEqual(rows.map(row=>row.key),keys);
   assert.ok(rows[j].visible,width+'×'+height+' '+JSON.stringify(rows[j]));
   rows.forEach((row,k)=>{
    const context=width+'×'+height+' '+keys[j]+' '+JSON.stringify(row);
    assert.ok(row.named&&row.inside&&row.centered,context);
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
 return {selections,rotations};
}

const fixture=createQuickAccessFixture({campaignPeople:true});
try{
 await new Promise((ok,fail)=>fixture.server.once('error',fail).listen(4337,'127.0.0.1',ok));
 const revision=async()=>(await (await fetch(origin+'/api/workspace')).json()).revision;
 const before=await revision();
 for(const size of [24,0]){
  const browser=await chromium.launch({channel:'msedge',args:size?['--blink-settings=minimumFontSize=24']:[]});
  try{
   for(const theme of ['polar','coal','atlas']){
    const page=await browser.newPage({hasTouch:true});
    page.setDefaultTimeout(5000);
    try{
     await page.addInitScript(value=>localStorage.setItem('skaz-theme',value),theme);
     const result=await verify(page);
     assert.deepEqual(result,{selections:75,rotations:88});
     console.log(theme,size,result);
     assert.equal(await revision(),before);
    }finally{await page.close();}
   }
  }finally{await browser.close();}
 }
}finally{await fixture.stop();}
