import {createRequire} from 'node:module';
import {resolve,join} from 'node:path';
import {mkdirSync,writeFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import assert from 'node:assert/strict';
import {createFieldFixture} from './field-fixture.mjs';
import {openStore} from '../server/store.mjs';
import {createApp} from '../server/app.mjs';

const [playwright,output,mode]=process.argv.slice(2);
if(!playwright||!output||(mode&&mode!=='observe'))throw Error('Usage: node scripts/verify-page-controls-252.mjs ABSOLUTE_PLAYWRIGHT_PACKAGE_JSON REPORT_DIR [observe]');
const {chromium}=createRequire(resolve(playwright))('playwright');
const source=createFieldFixture();
const {campaignId}=source.read().context;
for(let i=11;i<=25;i++)source.saveQuest({campaignId,questId:randomUUID(),operation:'create',
 quest:{title:'Задание '+i,description:'Проверка страниц',status:'active',steps:[]},
 mutationId:randomUUID(),expectedRevision:source.read().revision});
for(let i=1;i<=23;i++){
 const seed=source.read();
 source.createProposal({...seed.context,mutationId:randomUUID(),expectedRevision:seed.revision,proposalId:randomUUID(),
  source:{kind:'manual-text',speaker:'Проводник',text:'Вымышленный дым над перевалом',offsetMs:60000},
  suggestion:{kind:'journal',title:'Учебный костёр '+i,text:'Вымышленная запись для проверки'}});
}
const exported=source.exportActive(15);
source.close();
const routes=[
 ['journal','proposals',10,23],
 ['quests','quests',12,25],
 ['inventory','inventory',10,30],
 ['inventory','inventory',10,30,'-bottom'],
 ['spells','personal-spell',12,20]
];
const profiles=[
 [1512,982,'polar'],[820,1180,'coal'],[1180,820,'atlas'],[390,844,'polar'],[320,568,'coal'],[568,320,'atlas']
];
const settle=page=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
async function measure(page){
 return page.evaluate(()=>{
  const el=document.activeElement,r=el.getBoundingClientRect();
  const nav=document.querySelector('.bottomnav');
  const limit=nav?.getClientRects().length?nav.getBoundingClientRect().top:innerHeight;
  return {outside:r.top>=limit||r.bottom<=0,top:r.top,bottom:r.bottom,limit,focus:el.id||el.tagName,visible:r.top>=-1&&r.bottom<=limit+1&&el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)),
   clipped:el.scrollWidth-el.clientWidth,overflow:document.documentElement.scrollWidth-document.documentElement.clientWidth};
 });
}
async function inspect(page,route,profile){
 const [target,prefix,size,count,suffix='']=route;
 let [width,height,theme]=profile;
 const id=direction=>prefix+'-'+direction+suffix;
 await page.goto('http://127.0.0.1:4337/#'+target);
 await page.locator('#sync-status[data-status=ready]').waitFor();
 const rows=[];
 const last=Math.ceil(count/size)-1;
 let index=0;
 for(const direction of [...Array(last).fill('next'),...Array(last).fill('prev')]){
  const control=page.locator('#'+id(direction));
  await control.waitFor();
  if(index===0||mode==='observe')await control.press('Enter');
  else if(direction==='prev'&&index===last)await control.tap();
  else await page.keyboard.press('Enter');
  index+=direction==='next'?1:-1;
  const expected=id(index===last?'prev':index===0?'next':direction);
  const range=(index*size+1)+'–'+Math.min(count,(index+1)*size)+' из '+count;
  await page.locator('#'+expected).locator('..').getByText(range,{exact:true}).waitFor();
  await settle(page);
  const state=await measure(page);
  const original={width,height};
  if(index===last&&width!==1512){
   await page.setViewportSize({width:height,height:width});
   [width,height]=[height,width];
   await settle(page);
   const rotated=await measure(page);
   if(mode!=='observe')assert.ok(rotated.focus===expected&&rotated.visible&&rotated.clipped<=1&&rotated.overflow<=1,JSON.stringify({target,width,height,rotated}));
   state.rotated={width,height,...rotated};
   if(!rotated.visible)await page.screenshot({path:join(output,target+suffix+'-'+width+'.png')});
  }
  const row={target,...original,theme,suffix,direction,range,expected,...state};
  rows.push(row);
  if(mode!=='observe')assert.ok(state.focus===expected&&state.visible&&state.clipped<=1&&state.overflow<=1,JSON.stringify(row));
 }
 if(profile[0]!==1512){
  await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));
  await settle(page);
  const scrolled=await measure(page);
  if(scrolled.outside){
   await page.setViewportSize({width:height,height:width});
   await settle(page);
   const top=await page.evaluate(()=>scrollY);
   rows.at(-1).readingTop=top;
   rows.at(-1).scrolled=scrolled;
   if(mode!=='observe')assert.ok(top<=1,JSON.stringify({target,width,height,top}));
  }
 }
 return rows;
}
mkdirSync(output,{recursive:true});
const browser=await chromium.launch({channel:'msedge',ignoreDefaultArgs:['--hide-scrollbars'],
 args:process.env.SKAZ_QA_LARGE_PHONE==='1'?['--blink-settings=minimumFontSize=24']:[]});
const rows=[];
try{
 for(const profile of profiles){
  const [width,height,theme]=profile;
  const store=openStore(':memory:');
  store.importActive({mutationId:randomUUID(),expectedRevision:store.read().revision,destination:'new-campaign',file:exported});
  const base=store.read(),server=createApp(store);
  try{
   await new Promise((ok,fail)=>{server.once('error',fail);server.listen(4337,'127.0.0.1',ok)});
   for(const route of routes){
    const page=await browser.newPage({viewport:{width,height},hasTouch:true,forcedColors:theme==='atlas'?'active':'none'});
    try{
     page.setDefaultTimeout(7500);
     const failures=[];
     page.on('pageerror',error=>failures.push(error.message));
     await page.addInitScript(color=>localStorage.setItem('skaz-theme',color),theme);
     rows.push(...await inspect(page,route,profile));
     assert.deepEqual(failures,[]);
    }finally{await page.close();}
   }
   assert.equal(store.read().revision,base.revision);
   assert.deepEqual(store.read().context,base.context);
  }finally{
   if(server.listening){server.closeAllConnections();await new Promise(ok=>server.close(ok));}
   store.close();
  }
 }
 assert.equal(rows.length,profiles.length*18);
 assert.equal(rows.filter(row=>row.rotated).length,25);
 if(mode!=='observe')assert.ok(rows.some(row=>row.readingTop===0&&row.target==='inventory'&&row.width===844&&!row.suffix));
 console.log(rows.length+' transitions');
}finally{
 await browser.close();
 writeFileSync(join(output,'edge.json'),JSON.stringify({browser:browser.version(),rows},null,2)+'\n');
}
