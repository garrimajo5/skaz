import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';

const [pkg,mode,...extra]=process.argv.slice(2);
if(!pkg||extra.length||mode&&mode!=='--large-type')throw Error('Usage: node scripts/verify-magic-keys-252.mjs PLAYWRIGHT_PACKAGE [--large-type]');
const {chromium}=createRequire(resolve(pkg))('playwright');
const origin='http://127.0.0.1:4337';
const change=origin+'/api/resources/change';
const frame=p=>p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));

async function check(browser,width,height,theme){
 const wizardCounters=[4,3,3,3,3,2,2,1,1].map((max,i)=>({
  name:'Ячейки '+(i+1)+' круга',id:'manual-level-'+(i+1),current:i===6?0:max,max
 }));
 const game=createQuickAccessFixture({wizardBook:true,wizardCounters});
 const p=await browser.newPage({viewport:{width,height},hasTouch:true});
 const commands=[],errors=[];
 p.setDefaultTimeout(6000);
 try{
  await new Promise((ok,fail)=>game.server.once('error',fail).listen(4337,'127.0.0.1',ok));
  await p.addInitScript(([url,t])=>{if(location.origin===url)localStorage.setItem('skaz-theme',t)},[origin,theme]);
  p.on('pageerror',err=>errors.push(err.message));
  p.on('request',req=>{if(req.url()===change)commands.push(req.postDataJSON())});
  const ready=()=>p.locator('#sync-status[data-state=ready]').waitFor();
  const read=async()=>await (await fetch(origin+'/api/workspace')).json();
  await p.goto(origin+'/#spells');await ready();
  const dots=p.locator('#magic-slot-balances button[data-counter-id]');
  await dots.first().waitFor();
  const ids=await dots.evaluateAll(nodes=>nodes.map(n=>n.dataset.counterId));
  assert.deepEqual(ids,wizardCounters.flatMap(c=>Array(c.max).fill(c.id)));
  const inspect=async(i,step)=>{
   await frame(p);
   const report=await dots.nth(i).evaluate(b=>{
    const r=b.getBoundingClientRect(),at=(x,y)=>document.elementFromPoint(x,y);
    const top=at(r.x+r.width/2,r.y+3),bottom=at(r.x+r.width/2,r.bottom-3);
    const title=b.closest('.resource-group').querySelector('.tracker-heading');
    const t=title.getBoundingClientRect();
    const h=at(t.left+4,t.top+3);
    return {focus:document.activeElement===b,hit:b.contains(top)&&b.contains(bottom),heading:title.contains(h),offset:t.top};
   });
   assert.ok(report.focus&&report.hit&&report.heading,JSON.stringify({width,height,step,i,report}));
  };
  await dots.first().focus();
  for(let i=0;i<ids.length;i++){
   if(i)await p.keyboard.press('Tab');
   await inspect(i,'forward');
  }
  await dots.last().focus();
  for(let i=ids.length-1;i>=0;i--){
   if(i<ids.length-1)await p.keyboard.press('Shift+Tab');
   await inspect(i,'reverse');
  }
  for(let i=0;i<ids.length;i++){
   if(i)await p.keyboard.press('Tab');
   if(i&&ids[i]===ids[i-1])continue;
   await p.setViewportSize({width:height,height:width});
   await frame(p);
   await inspect(i,'rotated');
   await p.setViewportSize({width,height});
   await frame(p);
   await inspect(i,'back');
  }
  assert.deepEqual(commands,[]);
  const before=await read();
  await dots.first().focus();
  await p.keyboard.down('Enter');
  await ready();
  await frame(p);
  for(let i=0;i<4;i++)await p.keyboard.down('Enter');
  await p.keyboard.up('Enter');
  await ready();await frame(p);
  assert.equal(commands.length,1);
  assert.equal((await read()).characterSheet.counters[0].current,3);
  await inspect(0,'enter');
  await p.keyboard.press('Space');await ready();await frame(p);
  assert.equal(commands.length,2);
  const after=await read();
  assert.equal(after.revision,before.revision+2);
  assert.deepEqual(after.characterSheet.counters,wizardCounters.map((c,i)=>i?c:{...c,current:2}));
  assert.deepEqual(after.state.slots,before.state.slots);
  await inspect(0,'space');
  // Reading down the book must not summon the previously focused slot.
  await p.mouse.move(width/2,height/2);
  await p.mouse.wheel(0,12000);await frame(p);await frame(p);
  assert.ok(await dots.first().evaluate(b=>b.getBoundingClientRect().bottom<0));
  await p.setViewportSize({width:height,height:width});await frame(p);await frame(p);
  assert.ok(await dots.first().evaluate(b=>b.getBoundingClientRect().bottom<0),'reader lost position');
  assert.deepEqual(errors,[]);
  console.log(width,height,theme,mode??'standard','OK');
 }finally{
  try{await p.close()}finally{if(game.server.listening)await game.stop()}
 }
}

const browser=await chromium.launch({...(process.env.SKAZ_QA_ENGINE?{executablePath:process.env.SKAZ_QA_ENGINE}:{channel:'msedge'}),ignoreDefaultArgs:['--hide-scrollbars'],args:mode?['--blink-settings=minimumFontSize=24']:[]});
try{
 for(const [w,h,t] of [[320,568,'polar'],[568,320,'atlas'],[390,844,'coal'],[744,1133,'atlas'],[1133,744,'coal'],[1512,982,'polar']]){
  await check(browser,w,h,t);
 }
}finally{await browser.close()}
