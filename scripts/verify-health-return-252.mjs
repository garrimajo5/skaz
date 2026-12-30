import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdirSync} from 'node:fs';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createApp} from '../server/app.mjs';
import {openStore} from '../server/store.mjs';
import {frame} from './summon-viewport-252.mjs';

const [pkg,out,...flags]=process.argv.slice(2);
const sections=flags.includes('--sections');
const retryRest=flags.includes('--retry-rest');
if(!pkg||!out||(sections&&retryRest)||flags.some(flag=>!['--large-type','--sections','--retry-rest'].includes(flag))||new Set(flags).size!==flags.length)throw Error('Usage: node scripts/verify-health-return-252.mjs PLAYWRIGHT_PACKAGE_JSON REPORT_DIR [--large-type] [--sections|--retry-rest]');
mkdirSync(out,{recursive:true});
const {chromium}=createRequire(resolve(pkg))('playwright');
const origin='http://127.0.0.1:4337';
const change=origin+'/api/resources/change';
const browser=await chromium.launch({
 ...(process.env.SKAZ_QA_ENGINE?{executablePath:process.env.SKAZ_QA_ENGINE}:{channel:'msedge'}),
 ignoreDefaultArgs:['--hide-scrollbars'],args:flags.includes('--large-type')?['--blink-settings=minimumFontSize=24']:[]
});

async function check(width,height,theme,source,queued=false,page='play',newer=false){
 const play=page==='play';
 const store=openStore(':memory:',page==='campaign'?{campaignPeople:true,coinWalletWrites:true}:{});
 const server=createApp(store);
 const context=await browser.newContext({viewport:{width,height},hasTouch:true,isMobile:true});
 const p=await context.newPage();
 const errors=[],writes=[];
 p.on('pageerror',e=>errors.push(e.message));
 p.setDefaultTimeout(5000);
 const l=s=>p.locator(s);
 const ready=async()=>{await l('#sync-status[data-state=ready]').waitFor();await frame(p)};
 const press=async key=>{await p.keyboard.press(key);await frame(p)};
 const shot=name=>p.screenshot({path:resolve(out,[...(play?[]:[page]),...(retryRest?[newer?'newer':'retry']:[]),source,width,height,name].join('-')+'.png')});
 const focused=async id=>{
  const result=await l('#'+id).evaluate(el=>{
   const r=el.getBoundingClientRect();
   const visible=[3,r.height/2,r.height-3].every(y=>el.contains(document.elementFromPoint(r.left+r.width/2,r.top+y)));
   return {active:document.activeElement.id||document.activeElement.tagName,visible};
  });
  assert.deepEqual(result,{active:id,visible:true});
 };
 const gate=Promise.withResolvers(),pending=Promise.withResolvers();
 try{
  const {revision,state}=store.read();
  store.update({mutationId:randomUUID(),expectedRevision:revision,label:'Подготовка',state:{
   ...state,hp:0,tempHp:3,slots:{1:0,2:0,3:0},inspiration:0,
   deathSaves:{successes:0,failures:0,status:'stable'}
  }});
  const before=store.read();
  await new Promise((ok,fail)=>server.once('error',fail).listen(4337,'127.0.0.1',ok));
  await p.addInitScript(t=>localStorage.setItem('skaz-theme',t),theme);
  const resting=source==='short-rest'||source==='long-rest';
  const launcher=resting?'rest':source;
  await p.route(resting?origin+'/api/workspace':change,async route=>{
   if(resting&&route.request().method()!=='PUT')return route.continue();
   writes.push(route.request().postDataJSON());
   const response=await route.fetch();
   if(writes.length===1){pending.resolve();await gate.promise}
   // The first PUT succeeded, but the client cannot read its reply.
   await route.fulfill(retryRest&&writes.length===1?{response,body:'{'}:{response});
  });
  await p.goto(origin+'/#'+page);await ready();
  const onPage=async()=>{
   assert.equal(new URL(p.url()).hash,'#'+page);
   assert.equal(await l('body').getAttribute('data-page'),page);
  };
  await onPage();
  const filter=l('#quick-filter-exhausted');
  if(play&&width>=1000)await filter.tap();
  const pressed=play&&await filter.getAttribute('aria-pressed');
  const enter=async()=>{
   await l('#'+launcher).tap();
   if(resting)return;
   await l(source==='rest'?'#rest-heal':'#death-heal').tap();
   await l('#hp-value').fill('1');
  };
  await enter();await press('Escape');await focused(launcher);
  assert.deepEqual(store.read().state,before.state);
  await enter();
  await p.setViewportSize({width:height,height:width});await frame(p);
  if(resting)await l('#'+source).tap();else await l('#hp-value').press('Enter');
  await l('#sync-status:not([data-state=ready])').waitFor();
  await Promise.race([pending.promise,new Promise((_,reject)=>AbortSignal.timeout(6000).addEventListener('abort',()=>reject(Error('missing health response'))))]);
  await frame(p);
  await focused(launcher);
  if(play)assert.equal(await l('#rest').getAttribute('aria-disabled'),'true');
  if(launcher==='rest'){
   await press('Enter');
   assert.equal(await l('#dialog').isVisible(),false);
   const originBox=await l('#rest').boundingBox();
   await p.touchscreen.tap(originBox.x+originBox.width/2,originBox.y+originBox.height/2);
   await frame(p);
   assert.equal(await l('#dialog').isVisible(),false);
  }
  assert.equal(store.read().state.hp,resting?(source==='short-rest'?0:before.state.maxHp):1);
  if(resting)assert.equal(store.read().state.inspiration,4);
  assert.equal(writes.length,1);
  if(retryRest){
   const first=store.read();
   assert.equal(first.revision,before.revision+1);
   if(newer){
    store.update({mutationId:randomUUID(),expectedRevision:first.revision,label:'Коррекция хитов',state:{
     ...first.state,hp:7,deathSaves:{successes:0,failures:0,status:'alive'}
    }});
   }
   const expected=store.read();
   assert.equal(expected.revision,first.revision+Number(newer));
   gate.resolve();
   await l('#sync-status[data-state=problem]').waitFor();await frame(p);
   assert.equal(await l('#rest').getAttribute('aria-disabled'),'true');
   await l('#session-menu-trigger').tap();await l('#sync-retry').tap();await ready();
   const verifyRecovery=async()=>{
    await onPage();
    assert.equal(writes.length,2);
    assert.deepEqual(writes[1],writes[0]);
    const current=store.read();
    assert.equal(current.revision,expected.revision);
    assert.deepEqual(current.state,expected.state);
    assert.equal(await l('#rest').getAttribute('aria-disabled'),'false');
    assert.equal(await l('#undo').isVisible(),false);
    const hp=await l('#workspace-health').innerText();
    assert.deepEqual(hp.match(/(\d+)\s*\/\s*(\d+)/)?.slice(1).map(Number),[expected.state.hp,expected.state.maxHp],hp);
   };
   if(await l('#session-menu').evaluate(el=>el.open))await press('Escape');
   await verifyRecovery();
   await l('#rest').tap();await l('#dialog').waitFor();
   await press('Escape');await focused('rest');
   await p.reload();await ready();await verifyRecovery();
   assert.deepEqual(errors,[]);
   console.log(page,source,width,height,newer?'newer':'retry','OK');
   return;
  }
  if(resting&&queued){
   await l('nav:visible [data-page=inventory]:visible').first().tap();
   await l('body[data-page=inventory]').waitFor();await frame(p);
   const position=()=>p.evaluate(()=>[document.activeElement?.id||document.activeElement?.dataset?.page||document.activeElement.tagName,scrollY]);
   const start=await position();
   gate.resolve();await ready();
   assert.deepEqual(await position(),start);
   await l('#undo').tap();await ready();
   assert.equal(new URL(p.url()).hash,'#inventory');
  }else{
   if(resting){gate.resolve();await ready();await focused(launcher)}
   await press('Tab');await focused('undo');
   await press('Shift+Tab');await focused(launcher);
   if(!resting&&!queued){gate.resolve();await ready();await focused(launcher)}
   await press('Tab');await focused('undo');await shot('undo');
   await press('Enter');gate.resolve();
   await ready();await focused(launcher);
   await shot('return');
   const receipt=await l('#toast').evaluate(el=>{
    const note=el.getBoundingClientRect();
    const dots=[...document.querySelectorAll('#quick-resource-list button[data-resource]')];
    let overlaps=0;
    for(const button of dots){
     const r=button.getBoundingClientRect();
     const x=(Math.min(note.right,r.right)+Math.max(note.left,r.left))/2;
     const y=(Math.min(note.bottom,r.bottom)+Math.max(note.top,r.top))/2;
     if(x<=r.left||x>=r.right||y<=r.top||y>=r.bottom||x<=0||x>=innerWidth||y<=0||y>=innerHeight)continue;
     overlaps++;
     if(el.contains(document.elementFromPoint(x,y)))throw Error('receipt catches pointer events');
    }
    return {overlaps,events:getComputedStyle(el).pointerEvents};
   });
   assert.equal(receipt.events,'none');
   if(receipt.overlaps)console.log('receipt passes through',receipt.overlaps);
   await onPage();
   if(play)assert.equal(await filter.getAttribute('aria-pressed'),pressed);
   if(play)assert.equal(await l('#rest').getAttribute('aria-disabled'),'false');
  }
  assert.equal(writes.length,2);
  assert.equal(store.read().revision,before.revision+2);
  const after=store.read().state;
  for(const key of ['hp','tempHp','deathSaves','slots','inspiration'])assert.deepEqual(after[key],before.state[key],key);
  assert.deepEqual(errors,[]);
  console.log(page,source,width,height,resting&&queued?'inventory':queued?'queued':'settled','OK');
 }catch(error){await shot('failed');console.error(page,source,width,height,errors);throw error}
 finally{gate.resolve();await context.close();server.closeAllConnections();server.close();store.close()}
}
try{
 const targets=sections
  ?['hero','inventory','spells','library','quests','journal','map','campaign'].map(page=>[page,'workspace-health'])
  :(retryRest?['short-rest','long-rest']:['short-rest','long-rest','rest','workspace-health']).map(source=>['play',source]);
 for(const [page,source] of targets){
  for(const [w,h,t,q] of [[1180,820,'polar',true],[820,1180,'coal'],[844,390,'atlas'],[390,844,'polar',true],[568,320,'coal',true],[320,568,'atlas']]){
   await check(w,h,t,source,q,page);
   if(retryRest)await check(w,h,t,source,q,page,true);
  }
 }
}finally{await browser.close()}
