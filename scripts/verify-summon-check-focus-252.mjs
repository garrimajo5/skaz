import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';
const [pkg,out,...flags]=process.argv.slice(2);
if(!pkg||!out||flags.some(flag=>!['--large-type','--keyboard-contrast','--switcher'].includes(flag)))throw Error('Usage: node scripts/verify-summon-check-focus-252.mjs PLAYWRIGHT_PACKAGE_JSON REPORT_DIR [--large-type] [--keyboard-contrast] [--switcher]');
const switcher=flags.includes('--switcher');
const keyboard=flags.includes('--keyboard-contrast');
const activate=button=>keyboard?button.press('Enter'):button.tap();
const {chromium}=createRequire(resolve(pkg))('playwright');
const origin='http://127.0.0.1:4337';
const workspace=async()=>await (await fetch(origin+'/api/workspace')).json();
mkdirSync(out,{recursive:true});
const browser=await chromium.launch({
 ...(process.env.SKAZ_QA_ENGINE?{executablePath:process.env.SKAZ_QA_ENGINE}:{channel:'msedge'}),
 ignoreDefaultArgs:['--hide-scrollbars'],args:flags.includes('--large-type')?['--blink-settings=minimumFontSize=24']:[]
});
const ready=p=>p.locator('#sync-status[data-state=ready]').waitFor();

try{
const sizes=switcher?[[568,320,'coal'],[540,270,'polar'],[640,360,'atlas'],[700,212,'polar'],[820,360,'polar']]:[[320,568,'polar'],[568,320,'coal'],[540,720,'polar'],[720,540,'atlas'],[744,1133,'atlas'],[1133,744,'coal'],[1180,820,'coal'],[1512,982,'polar']];
for(const [width,height,theme] of sizes){
 const game=createQuickAccessFixture({campaignPeople:true,lastSlot:true});
 const p=await browser.newPage({viewport:{width,height},hasTouch:true,isMobile:true,forcedColors:keyboard?'active':'none'});
 p.setDefaultTimeout(6000);
 const errors=[];
 p.on('pageerror',e=>errors.push(e.message));
 const hitPoints=el=>{
  const r=el.getBoundingClientRect(),x=r.left+r.width/2;
  return [r.top+2,r.top+r.height/2,r.bottom-2].map(y=>({x,y,hit:el.contains(document.elementFromPoint(x,y))}));
 };
 const frame=()=>p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))));
 const actor=()=>l('.play-screen').getAttribute('data-play-summon-id');
 const l=s=>p.locator(s),tap=s=>activate(l(s));
 try{
  await new Promise((ok,fail)=>game.server.once('error',fail).listen(4337,'127.0.0.1',ok));
  const {revision,state}=await workspace();
  const response=await fetch(origin+'/api/workspace',{method:'PUT',
   headers:{'Content-Type':'application/json','X-Skaz-Client':'local-v1',Origin:origin},
   body:JSON.stringify({mutationId:crypto.randomUUID(),expectedRevision:revision,label:'Проверка',state:{
    ...state,tempHp:18,concentration:'Невидимость',concentrationChecks:[{id:'hero-only',spell:'Невидимость',damage:22,dc:11}]}})});
  assert.ok(response.ok);
  const before=await workspace();
  await p.addInitScript(t=>localStorage.setItem('skaz-theme',t),theme);
  await p.goto(origin+'/#play');await ready(p);

  const stat=l('#play-summon-stat-block');
  const fold=l('.concentration-fold');
  if(await fold.isVisible())await activate(fold);
  await tap('#play-summons');
  await tap('#play-summon-bestiary');
  const search=l('#catalog-search input[name=q]');
  await search.fill('Полярный волк');
  await search.press('Enter');
  const tile=l('.catalog-tile').filter({hasText:'Полярный волк'}).getByRole('button').first();
  await activate(tile);
  await tap('#catalog-add-summon');
  await stat.waitFor();
  const wolf=await actor();
  assert.ok(wolf);
  const verify=async phase=>{
   await frame();
   assert.equal(await actor(),wolf);
   assert.equal(await l('.play-hp-current').textContent(),'75');
   assert.equal(await l('.concentration-question').getAttribute('data-check-id'),'hero-only');
   assert.match(await l('.concentration-copy').textContent(),/Концентрация героя/);
   assert.ok(await stat.evaluate(el=>document.activeElement===el),phase+' focus '+width);
   const points=await stat.evaluate(hitPoints);
   await p.screenshot({path:resolve(out,width+'-'+phase+'.png')});
   assert.ok(points.every(pt=>pt.hit),phase+' '+width+' '+JSON.stringify(points));
  };
  const open=async()=>{
   await activate(stat);
   const dialog=l('#dialog-content');
   await dialog.waitFor();
   assert.match(await dialog.innerText(),/Полярный волк/);
   assert.match(await dialog.textContent(),/Ледяное дыхание/);
  };
  await verify('added');
  await open();
  await p.setViewportSize({width:height,height:width});await frame();
  await p.keyboard.press('Escape');
  await l('#dialog').waitFor({state:'hidden'});
  await verify('escape');
  await open();
  await p.setViewportSize({width,height});await frame();
  await activate(p.getByRole('button',{name:'К призыву',exact:true}).first());
  await l('#dialog').waitFor({state:'hidden'});
  await verify('back');
  if(switcher){
   const stops=['play-actor-next','play-summons','play-actor-prev'];
   // Walk the actual tab order, including any intervening turn counters.
   for(let i=0;i<18&&stops.length;i++){
    await p.keyboard.press('Shift+Tab');await frame();
    const id=await p.evaluate(()=>document.activeElement?.id);
    if(!stops.includes(id))continue;
    assert.equal(id,stops.shift());
    const hits=await l('#'+id).evaluate(hitPoints);
    await p.screenshot({path:resolve(out,width+'-'+id+'.png')});
    assert.ok(hits.every(pt=>pt.hit),id+' '+width+' '+JSON.stringify(hits));
   }
   assert.deepEqual(stops,[]);
   assert.equal(await actor(),wolf);
   if(await fold.getAttribute('aria-expanded')==='false')await activate(fold);
   assert.equal(await fold.getAttribute('aria-expanded'),'true');
   assert.match(await l('.concentration-copy').innerText(),/Урон 22/);
   assert.equal(await l('.concentration-question').getAttribute('data-check-id'),'hero-only');
  }
  const after=await workspace();
  assert.equal(after.revision,before.revision);
  assert.deepEqual(after.state.concentrationChecks,before.state.concentrationChecks);
  assert.equal(after.state.concentration,before.state.concentration);
  assert.deepEqual(errors,[]);
  console.log(width,height,theme,'OK');
 }finally{await p.close();await game.stop()}
}
}finally{await browser.close()}
