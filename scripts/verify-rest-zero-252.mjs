import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFileSync,mkdirSync} from 'node:fs';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createApp} from '../server/app.mjs';
import {openStore} from '../server/store.mjs';
import {templateStats} from '../server/character-stats.mjs';
import {previewClassLevel} from '../server/class-progression.mjs';
import {frame} from './summon-viewport-252.mjs';

const [pkg,out,mode,...extra]=process.argv.slice(2);
if(!pkg||!out||extra.length||mode&&mode!=='--large-type')throw Error('Usage: node scripts/verify-rest-zero-252.mjs PLAYWRIGHT_PACKAGE_JSON REPORT_DIR [--large-type]');
mkdirSync(out,{recursive:true});
const {chromium}=createRequire(resolve(pkg))('playwright');
const origin='http://127.0.0.1:4337';
const browser=await chromium.launch({
 ...(process.env.SKAZ_QA_ENGINE?{executablePath:process.env.SKAZ_QA_ENGINE}:{channel:'msedge'}),
 ignoreDefaultArgs:['--hide-scrollbars'],args:mode?['--blink-settings=minimumFontSize=24']:[]
});

function prepare(store,role){
 const header=()=>({mutationId:randomUUID(),expectedRevision:store.read().revision,characterId:store.read().context.characterId});
 const second=role==='short';
 if(second)role='linked';
 if(role==='linked'||role==='manual'){
  store.saveCharacterStats({...header(),stats:templateStats});
  store.saveCharacterSheet({...header(),sheet:{ruleset:'5e-2014',ancestry:second?'Полурослик':'',className:'fighter',subclass:'',level:5,
   counters:[{id:'spare-charge',name:'Личный запас',current:1,max:4}]}});
 }
 if(role==='linked'){
  store.catalog.importEntries(JSON.parse(readFileSync(new URL('../catalog/legacy-2014-phb-feats-first.json',import.meta.url),'utf8')),{apply:true,withBundledLinks:true});
  if(second)store.catalog.importEntries(JSON.parse(readFileSync(new URL('../catalog/legacy-2014-xgte-feats.json',import.meta.url),'utf8')),{apply:true,withBundledLinks:true});
  const plan=previewClassLevel({classId:'fighter',fromLevel:5,toLevel:6,constitution:templateStats.abilities.con});
  const saved=store.advanceCharacter({...header(),classId:'fighter',fromLevel:5,hpMethod:'fixed',hpRoll:null,
   choices:{'fighter:6:ability-score-improvement-or-feat':{feat:{catalogId:second?'legacy:2014:mechanic:feat-second-chance':'legacy:2014:mechanic:feat-lucky'}}},
   reviewedFeatures:plan.requiresFeatureReview});
  store.changeCharacterCounter({...header(),counterId:saved.classFeats[0].chargeCounterId,delta:-1});
 }
 const {state,revision}=store.read();
 const status=role==='dead'?'dead':role==='linked'?'stable':'dying';
 store.update({mutationId:randomUUID(),expectedRevision:revision,label:'Подготовка',state:{
  ...state,hp:0,tempHp:3,concentration:null,
  deathSaves:{successes:status==='dying'?1:0,failures:status==='dead'?3:0,status}
 }});
 return store.read();
}

async function check(width,height,theme,role,agreed=false){
 const store=openStore(':memory:',{classAdvancement:true,featWrites:true,featCounterWrites:true,secondChanceCounterWrites:true});
 const server=createApp(store);
 const context=await browser.newContext({viewport:{width,height},hasTouch:true,isMobile:width<1000});
 const p=await context.newPage();
 const errors=[],commands=[];
 p.on('pageerror',e=>errors.push(e.message));
 p.setDefaultTimeout(5000);
 const l=s=>p.locator(s);
 const tap=async s=>{await l(s).tap();await frame(p)};
 const ready=async()=>{await l('#sync-status[data-state=ready]').waitFor();await frame(p)};
 const shot=name=>p.screenshot({path:resolve(out,role+'-'+width+'-'+name+'.png')});
 const hit=el=>{
  const r=el.getBoundingClientRect();
  return r.width>=44&&r.height>=44&&[3,r.height/2,r.height-3].every(y=>el.contains(document.elementFromPoint(r.x+r.width/2,r.y+y)));
 };
 const open=async()=>{await tap('#rest');await l('#rest-title').waitFor();await frame(p)};
 try{
  const healthy=role.startsWith('healthy-');
  let before=prepare(store,healthy?role.slice(8):role==='conflict'?'linked':role);
  if(healthy){
   store.update({mutationId:randomUUID(),expectedRevision:before.revision,label:'Лечение',state:{
    ...before.state,hp:3,deathSaves:{successes:0,failures:0,status:'alive'}
   }});
   before=store.read();
  }
  await new Promise((ok,fail)=>server.once('error',fail).listen(4337,'127.0.0.1',ok));
  await p.addInitScript(t=>localStorage.setItem('skaz-theme',t),theme);
  await p.goto(origin+'/#play');await ready();
  assert.equal(await l('body').getAttribute('data-theme'),theme);
  await open();await shot('start');
  if(role==='dead'){
   assert.match(await l('#dialog-content').innerText(),/не воскрешает/);
   assert.equal(await l('#rest-heal,#long-rest,#short-rest').count(),0);
   await p.keyboard.press('Escape');await frame(p);
   assert.deepEqual(store.read().state,before.state);
   assert.equal(store.read().revision,before.revision);
   assert.deepEqual(errors,[]);
   return;
  }
  if(!healthy)assert.match(await l('.rest-choices').innerText(),/хотя бы 1 хит/);
  const panel=l('.rest-choices');
  const scrollToEnd=async()=>{
   const box=await panel.boundingBox();
   await p.mouse.move(box.x+box.width/2,box.y+box.height/2);
   await p.mouse.wheel(0,2000);
   await p.waitForFunction(()=>{const el=document.querySelector('.rest-choices');return el.scrollHeight-el.scrollTop<=el.clientHeight+1});
   await frame(p);
  };
  const checkLabels=async()=>{
   const clipped=await panel.locator('button').evaluateAll(buttons=>buttons.filter(button=>{
    const box=button.getBoundingClientRect();
    const text=document.createRange();text.selectNodeContents(button);
    return box.height<44||Array.from(text.getClientRects()).some(r=>
     r.top<box.top-1||r.bottom>box.bottom+1||r.left<box.left-1||r.right>box.right+1);
   }).map(button=>button.id));
   assert.deepEqual(clipped,[],'all action labels should fit their touch targets');
  };
  await checkLabels();
  assert.ok(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth+1&&el.scrollTop===0));
  if(healthy){
   assert.equal(await l('#rest-agreed,#rest-heal').count(),0);
   const target=l('#long-rest');
   if(width===212){
    for(let i=0;i<8&&!await target.evaluate(el=>document.activeElement===el);i++)await p.keyboard.press('Tab');
    await frame(p);
    assert.ok(await target.evaluate(el=>document.activeElement===el));
    assert.ok(await l('.dialog-close').evaluate(hit),'close visible after Tab');
    assert.equal(await l('#dialog').evaluate(el=>el.scrollTop),0);
   }else await scrollToEnd();
   assert.ok(await target.evaluate(hit),'ordinary long rest reachable by scrolling');
   await shot('end');
   const b=await target.boundingBox();
   await p.touchscreen.tap(b.x+b.width/2,b.y+b.height/2);
   await ready();
   const saved=store.read();
   assert.equal(saved.revision,before.revision+1);
   assert.equal(saved.state.hp,before.state.maxHp);
   assert.doesNotMatch(saved.state.journal.at(-1).text,/Начало при 0/);
   assert.deepEqual(errors,[]);
   return;
  }
  assert.equal(await l('#rest-agreed').isChecked(),false);
  await p.keyboard.press('Escape');await frame(p);
  assert.ok(await l('#rest').evaluate(el=>el===document.activeElement));
  assert.equal(store.read().revision,before.revision);
  await open();
  if(role==='short'){
   const balance=s=>s.characterSheet.counters.find(c=>c.id===before.classFeats[0].chargeCounterId).current;
   assert.equal(balance(before),0);
   await tap('#short-rest');await ready();
   assert.equal(balance(store.read()),1);
   assert.deepEqual(store.read().state,before.state);
   await open();
  }
  if(role==='heal'||role==='short'){
   const beforeHealing=store.read().revision;
   await tap('#rest-heal');
   await l('#hp-value').waitFor();
   await p.keyboard.press('Escape');await frame(p);
   assert.ok(await l('#rest').evaluate(el=>el===document.activeElement),'return from healing');
   assert.equal(store.read().revision,beforeHealing);
   await open();
   await tap('#rest-heal');
   await l('#hp-value').fill('4');
   await Promise.all([p.waitForResponse(origin+'/api/resources/change'),l('#hp-value').press('Enter')]);await ready();
   const after=store.read();
   assert.equal(after.state.hp,4);
   assert.equal(after.state.tempHp,3);
   assert.deepEqual(after.state.slots,before.state.slots);
   assert.equal(after.state.deathSaves.status,'alive');
   await open();assert.equal(await l('#rest-agreed').count(),0);
   if(role==='short'){
    await checkLabels();
    await shot('positive');
    await scrollToEnd();
    assert.ok(await l('#long-rest').evaluate(hit),'long rest reachable by scrolling');
    assert.equal(await l('#dialog-content').evaluate(el=>el.scrollTop),0);
    await shot('scrolled');
   }
   await tap('#long-rest');await ready();
   const rested=store.read();
   assert.equal(rested.state.hp,rested.state.maxHp);
   assert.doesNotMatch(rested.state.journal.at(-1).text,/Начало при 0/);
   assert.deepEqual(errors,[]);
   return;
  }
  if(role==='conflict'){
   // An independent tab heals the same actor while the first still shows zero.
   const other=await p.context().newPage();
   try{
    await other.goto(origin+'/#play');
    await other.locator('#sync-status[data-state=ready]').waitFor();
    await other.locator('#rest').tap();await other.locator('#rest-heal').tap();
    await other.locator('#hp-value').fill('4');
    await Promise.all([other.waitForResponse(origin+'/api/resources/change'),other.locator('#hp-value').press('Enter')]);
    await other.locator('#sync-status[data-state=ready]').waitFor();
   }finally{await other.close()}
   const fresh=store.read();
   assert.equal(fresh.state.hp,4);
   const endpoint=origin+'/api/resources/profile-long-rest';
   const denied=click=>Promise.all([p.waitForResponse(endpoint),click()]).then(([response])=>{
    assert.equal(response.status(),409);
    assert.deepEqual(store.read().state,fresh.state);
    assert.deepEqual(store.read().characterSheet,fresh.characterSheet);
    assert.equal(store.read().revision,fresh.revision);
   });
   await denied(()=>tap('#long-rest'));
   await l('#sync-status[data-state=problem]').waitFor();
   await tap('#session-menu-trigger');await denied(()=>tap('#sync-retry'));
   assert.deepEqual(errors,[]);
   return;
  }
  const linked=role==='linked';
  if(linked)await p.route(origin+'/api/resources/profile-long-rest',async route=>{
   commands.push(route.request().postDataJSON());
   const response=await route.fetch();
   await route.fulfill(commands.length===1?{response,body:'{'}:{response});
  });
  const button=l('#long-rest');
  for(let i=0;i<10&&!await l('#rest-agreed').evaluate(el=>el===document.activeElement);i++)await p.keyboard.press('Tab');
  assert.ok(await l('#rest-agreed').evaluate(el=>el===document.activeElement));
  if(agreed)await p.keyboard.press('Space');
  await p.keyboard.press('Tab');await frame(p);
  assert.ok(await button.evaluate(el=>el===document.activeElement&&el.matches(':focus-visible')));
  await p.setViewportSize({width:height,height:width});await frame(p);
  await checkLabels();
  assert.equal(await l('#rest-agreed').isChecked(),agreed);
  assert.ok(await button.evaluate(el=>el===document.activeElement));
  assert.ok(await button.evaluate(hit),'rest visible after rotation');
  await shot('end');
  if(linked)await p.keyboard.press('Enter');
  else{
   const r=await button.boundingBox();
   await p.touchscreen.tap(r.x+r.width/2,r.y+r.height/2);
  }
  await l('#rest-title').waitFor({state:'hidden'});
  if(linked){
   await l('#sync-status[data-state=problem]').waitFor();
   if(width===744){
    await p.reload();
    await l('#sync-status[data-state=problem]').waitFor();
   }
   await tap('#session-menu-trigger');await tap('#sync-retry');
  }
  await ready();
  const after=store.read();
  assert.equal(after.revision,before.revision+1);
  assert.equal(after.state.hp,before.state.maxHp);
  assert.equal(after.state.tempHp,0);
  assert.deepEqual(after.state.deathSaves,{successes:0,failures:0,status:'alive'});
  const entry=after.state.journal.at(-1);
  assert.match(entry.text,/Начало при 0 хитов/);
  assert.equal(entry.text.includes('Согласовано с мастером'),agreed);
  if(before.characterSheet){
   assert.deepEqual(after.state.slots,before.state.slots);
   assert.deepEqual(after.characterSheet.counters.find(c=>c.id==='spare-charge'),before.characterSheet.counters.find(c=>c.id==='spare-charge'));
  }
  if(linked){
   assert.equal(commands.length,2);
   assert.deepEqual(commands[0],commands[1]);
   assert.equal(commands[0].zeroHpRest,true);
   const id=before.classFeats[0].chargeCounterId;
   const charge=s=>s.characterSheet.counters.find(c=>c.id===id).current;
   assert.equal(charge(after),charge(before)+1);
   await p.reload();await ready();
   assert.equal((await (await fetch(origin+'/api/workspace')).json()).state.journal.at(-1).text,entry.text);
  }else{
   await tap('#undo');await ready();
   assert.deepEqual(store.read().state,before.state);
  }
 }catch(e){await shot('failed');console.error(width,height,theme,role,await l('#sync-status').getAttribute('data-state'),errors);throw e}
 finally{await context.close();await new Promise(r=>{server.close(r);server.closeAllConnections()});store.close()}
 assert.deepEqual(errors,[]);
}
try{
 for(const args of [[212,320,'atlas','healthy-manual'],[212,320,'atlas','healthy-demo'],[320,212,'polar','healthy-demo'],[320,212,'coal','healthy-manual'],[320,568,'atlas','healthy-linked'],[568,320,'coal','short'],[320,212,'atlas','short'],[744,1133,'atlas','linked',true],[390,844,'polar','conflict'],[568,320,'coal','linked',true],[820,1180,'polar','linked'],[1180,820,'atlas','manual',true],[320,568,'atlas','demo'],[390,844,'coal','heal'],[1512,982,'polar','dead'],[700,212,'polar','manual'],[320,212,'atlas','demo',true],[212,320,'coal','linked'],[1133,744,'coal','manual'],[1512,982,'polar','linked',true]]){
  await check(...args);console.log(...args,'OK');
 }
}finally{await browser.close()}
