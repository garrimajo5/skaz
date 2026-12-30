import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';
const [pkg,out,...flags]=process.argv.slice(2);
if(!pkg||!out||flags.some(flag=>!['--large-type','--keyboard-contrast','--lost-hit'].includes(flag)))throw Error('Usage: node scripts/verify-focus-checks-252.mjs PLAYWRIGHT_PACKAGE_JSON REPORT_DIR [--large-type] [--keyboard-contrast] [--lost-hit]');
const lostHit=flags.includes('--lost-hit');
const keyboard=flags.includes('--keyboard-contrast');
const activate=button=>keyboard?button.press('Enter'):button.tap();
const {chromium}=createRequire(resolve(pkg))('playwright');
const origin='http://127.0.0.1:4337';
const workspace=async()=>await (await fetch(origin+'/api/workspace')).json();
const endpoint=origin+'/api/resources/change';
mkdirSync(out,{recursive:true});
const browser=await chromium.launch({
 ...(process.env.SKAZ_QA_ENGINE?{executablePath:process.env.SKAZ_QA_ENGINE}:{channel:'msedge'}),
 ignoreDefaultArgs:['--hide-scrollbars'],args:flags.includes('--large-type')?['--blink-settings=minimumFontSize=24']:[]
});
const ready=p=>p.locator('#sync-status[data-state=ready]').waitFor();
async function reopenReview(p,l,revision,shot){
  // clip-path alone cannot detect another panel covering the prompt.
  const inspect=async (target,key)=>{
   await p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
   const result=await target.evaluate((node,key)=>{
    const menu=key==='menu';
    const layer=menu?node.closest('.session-menu-panel'):node;
    const rect=layer.getBoundingClientRect();
    const faults=[];
    if(!layer.checkVisibility({opacityProperty:true,visibilityProperty:true})||
       rect.top< -1||rect.left< -1||rect.right>innerWidth+1||rect.bottom>innerHeight+1)faults.push('outside viewport');
    if(!menu){
     const text=layer.firstElementChild;
     if(text.scrollHeight>text.clientHeight+1||text.scrollWidth>text.clientWidth+1)faults.push('clipped');
    }
    for(const panel of document.querySelectorAll('.concentration-question')){
     const box=panel.getBoundingClientRect();
     const left=Math.max(rect.left,box.left),right=Math.min(rect.right,box.right);
     const top=Math.max(rect.top,box.top),bottom=Math.min(rect.bottom,box.bottom);
     if(right-left<=1||bottom-top<=1)continue;
     // The menu can cover the question while open, but must win hit testing.
     if(!menu)faults.push('prompt behind concentration');
     else if(!layer.contains(document.elementFromPoint((left+right)/2,(top+bottom)/2)))faults.push('menu obscured');
    }
    return faults;
   },key);
   await shot(key);
   assert.deepEqual(result,[],key+' '+JSON.stringify(p.viewportSize())+' '+result.join(', '));
  };
  const trigger=l('#session-menu-trigger'), prompt=l('#toast.show[data-resource-notice="problem"]');
  const promptIsUnclipped=async visible=>{
   assert.match(await prompt.textContent(),/Сверить очередь/);
   assert.equal(await prompt.evaluate(node=>getComputedStyle(node).clipPath==='none'),visible);
  };
  await promptIsUnclipped(true);
  await trigger.press('Enter');await promptIsUnclipped(false);
  await inspect(l('#session-menu-state'),'menu');
  await p.keyboard.press('Escape');
  await l('#session-menu:not([open])').waitFor({state:'attached'});
  await promptIsUnclipped(true);
  await inspect(prompt,'prompt');
  assert.equal(await p.evaluate(()=>document.activeElement.id),'session-menu-trigger');
  await p.keyboard.press('Enter');
  await promptIsUnclipped(false);
  const review=l('#resource-review');
  await review.press('Enter');
  await l('#resource-review-accept').waitFor();
  await p.keyboard.press('Escape');
  await l('#dialog').waitFor({state:'hidden'});
  assert.equal((await workspace()).revision,revision);
  assert.equal(await p.evaluate(()=>document.activeElement.id),'session-menu-trigger');
  if(!await l('#session-menu[open]').isVisible())await p.keyboard.press('Enter');
  await review.press('Enter');
}
async function verifyDamage({p,l,shot,write,mode,before}){
 await p.evaluate(()=>window.scrollTo(0,0));
 const hp=l('#workspace-health');
 await hp.scrollIntoViewIfNeeded();
 const field=l('#hp-value');
 await activate(hp);
 await field.fill('7');
 await p.keyboard.press('Escape');
 await l('#dialog').waitFor({state:'hidden'});
 assert.ok(await hp.evaluate(el=>document.activeElement===el),'return focus to HP');
 const cancelled=await workspace();
 assert.equal(cancelled.revision,before.revision);
 assert.deepEqual(cancelled.state,before.state);
 await activate(hp);
 const preview=l('#hp-concentration');
 const {width,height}=p.viewportSize();
 const half=width<height;
 const damage=half?22:28,dc=half?11:14;
 if(mode==='second'){
  // The damage is fully absorbed by temporary HP. Its DC still uses the modified amount.
  await field.fill(half?'45':'14');
  await activate(l(half?'#hp-half':'#hp-double'));
  assert.ok((await preview.textContent()).includes('Телосложение Сл '+dc));
 }else{
  await field.fill(String(before.state.hp));
  assert.match(await preview.textContent(),/При 0 хитов концентрация/);
  assert.doesNotMatch(await preview.textContent(),/Телосложение/);
 }
 await preview.scrollIntoViewIfNeeded();
 await shot('preview');
 const writeDamage=async control=>{
  if(!lostHit||mode!=='second')return write(control);
  // Drop only the response after a successful write. The next online event must replay its ID.
  await p.route(endpoint,async route=>{
   const reply=await route.fetch();
   assert.equal(reply.status(),200);
   await reply.dispose();
   await route.abort('failed');
  },{times:1});
  const [failed]=await Promise.all([p.waitForEvent('requestfailed',r=>r.url()===endpoint),activate(control)]);
  await l('#sync-status[data-state=problem]').waitFor();
  const committed=await workspace();
  const message=l('#toast.show');
  assert.match(await message.textContent(),/в очереди/);
  const [retry]=await Promise.all([p.waitForResponse(endpoint),p.evaluate(()=>window.dispatchEvent(new Event('online')))]);
  assert.equal(retry.status(),200);
  assert.ok(failed.postDataJSON().mutationId);
  assert.equal(retry.request().postDataJSON().mutationId,failed.postDataJSON().mutationId);
  await ready(p);
  assert.match(await message.textContent(),/сохранено/);
  await p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
  const confirmed=await workspace();
  assert.equal(confirmed.revision,committed.revision);
  assert.deepEqual(confirmed.state,committed.state);
  return confirmed;
 };
 const updated=await writeDamage(l('#apply-hp'));
 assert.equal(updated.revision,before.revision+1);
 assert.equal(updated.state.slots[1],1);
 const checks=updated.state.concentrationChecks;
 if(mode==='second'){
  assert.equal(updated.state.hp,before.state.hp);
  assert.equal(updated.state.tempHp,before.state.tempHp-damage);
  assert.deepEqual(checks.slice(0,-1),before.state.concentrationChecks);
  const receipt=l('#toast.show');
  assert.ok((await receipt.textContent()).includes('Урон '+damage+' · временные 40 → '+updated.state.tempHp));
  const balance=receipt.locator('.slot-notice-balance');
  assert.equal((await balance.textContent()).trim(),'Врем. 40 → '+updated.state.tempHp);
  const hits=await receipt.evaluate(el=>{
   const box=el.getBoundingClientRect();
   const overlap=r=>Math.min(box.right,r.right)-Math.max(box.left,r.left)>1&&Math.min(box.bottom,r.bottom)-Math.max(box.top,r.top)>1;
   return [...document.querySelectorAll('#workspace-health,.concentration-question,#session-menu-trigger,.bottomnav button')]
    .filter(n=>n.checkVisibility()&&overlap(n.getBoundingClientRect())).map(n=>n.id||n.className);
  });
  assert.deepEqual(hits,[],'damage receipt overlaps a control');
  const added=checks.at(-1);
  assert.deepEqual(added,{id:added.id,spell:before.state.concentration,damage,dc});
  assert.equal(new Set(checks.map(check=>check.id)).size,checks.length);
 }else{
  assert.equal(updated.state.hp,0);
  assert.equal(updated.state.concentration,null);
  assert.deepEqual(checks,[]);
 }
 await shot('damage');
 if(mode==='second'){
  const restored=await writeDamage(l('#toast.show #undo'));
  assert.equal(restored.revision,updated.revision+1);
  assert.equal(restored.state.hp,before.state.hp);
  assert.equal(restored.state.tempHp,before.state.tempHp);
  assert.equal(restored.state.slots[1],1);
  assert.equal(restored.state.concentration,before.state.concentration);
  assert.deepEqual(restored.state.concentrationChecks,before.state.concentrationChecks);
  await shot('damage-undo');
 }
}
async function changedChecks(width,height,theme,mode='single'){
 const game=createQuickAccessFixture({campaignPeople:true,lastSlot:true});
 const p=await browser.newPage({viewport:{width,height},hasTouch:true,isMobile:true,forcedColors:keyboard?'active':'none'});
 p.setDefaultTimeout(5000);
 const l=x=>p.locator(x);
 const shot=key=>p.screenshot({path:resolve(out,[width,height,theme,mode,key].join('-')+'.png')});
 const update=async(id,damage,dc)=>{
  const {revision,state}=await workspace();
  const spell='Невидимость';
  const response=await fetch(origin+'/api/workspace',{method:'PUT',
   headers:{'Content-Type':'application/json','X-Skaz-Client':'local-v1',Origin:origin},
   body:JSON.stringify({mutationId:crypto.randomUUID(),expectedRevision:revision,label:'Проверка',state:{
    ...state,tempHp:mode==='second'?40:0,concentration:spell,concentrationChecks:[
     ...(mode==='second'?[{id:'unchanged-check',spell,damage:4,dc:10}]:[]),
     {id,spell,damage,dc}
    ]
   }})
  });
  assert.equal(response.status,200);
 };
 try{
  await new Promise((ok,fail)=>game.server.once('error',fail).listen(4337,'127.0.0.1',ok));
  await update('damage-first',2,10);
  await p.addInitScript(t=>localStorage.setItem('skaz-theme',t),theme);
  await p.goto(origin+'/#play');await ready(p);
  const missile=l('[data-play-cast$=":magic-missile"]');
  await missile.scrollIntoViewIfNeeded();
  await p.route(endpoint,async route=>{
   if(mode==='events')await update('damage-second',2,10);
   else await update('damage-second',28,14);
   await route.continue();
  },{times:1});
  const [conflict]=await Promise.all([p.waitForResponse(endpoint),activate(missile)]);
  assert.equal(conflict.status(),409);
  const latest=await workspace();
  assert.equal(latest.state.slots[1],1);
  await l('#sync-status[data-state=problem]').waitFor();
  if(keyboard)await reopenReview(p,l,latest.revision,shot);
  else{
   await l('#session-menu-trigger').tap();
   await l('#resource-review').tap();
  }
  const row=l('.queue-focus');
  await row.waitFor();await row.evaluate(el=>el.scrollIntoView({block:'center'}));
  await shot('review');
  const values=await row.locator('dd').allTextContents();
  assert.equal(values.length,2);
  const count=mode==='second'?2:1;
  for(const text of values)assert.ok(text.includes('НевидимостьОжидающих проверок · '+count));
  if(mode==='events'){
   assert.match(await row.textContent(),/разные события урона/);
   assert.doesNotMatch(values.join(''),/Урон/);
  }else{
   const prefix=count===2?'№2 · ':'';
   assert.ok(values[0].endsWith(prefix+'Урон\u00a02 · СЛ\u00a010'));
   assert.ok(values[1].endsWith(prefix+'Урон\u00a028 · СЛ\u00a014'));
  }
  assert.doesNotMatch(await row.textContent(),/damage-|unchanged-check/);
  assert.ok(await row.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  await activate(l('#resource-review-accept'));await ready(p);
  await l('#play-show-consumables').waitFor({state:'attached'});
  await p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
  const receipt=l('#toast.show[data-review-receipt=true]');
  assert.match(await receipt.textContent(),/Очередь сохранена/);
  const covered=await receipt.evaluate(node=>{
   const r=node.getBoundingClientRect();
   const overlap=b=>Math.min(r.right,b.right)-Math.max(r.left,b.left)>1&&Math.min(r.bottom,b.bottom)-Math.max(r.top,b.top)>1;
   const targets='.concentration-question, .play-actions button, .play-actions select, #session-menu-trigger, .bottomnav button';
   return [...document.querySelectorAll(targets)].filter(n=>n.checkVisibility()&&overlap(n.getBoundingClientRect())).map(n=>n.id||n.className);
  });
  await shot('accepted');
  assert.deepEqual(covered,[],JSON.stringify(p.viewportSize()));
  const after=await workspace();
  assert.equal(after.revision,latest.revision);
  assert.deepEqual(after.state,latest.state);
  // Answer the server's first event, then undo. Duplicate damage/DC does not identify a check.
  const next=latest.state.concentrationChecks[0];
  const answer=mode==='events'||(mode==='single'&&width>height)?'fail':'pass';
  const button=l('[data-concentration-answer="'+answer+'"]');
  assert.equal(await button.getAttribute('data-check-id'),next.id);
  const write=async control=>{
   const [response]=await Promise.all([p.waitForResponse(endpoint),activate(control)]);
   assert.equal(response.status(),200);
   await ready(p);
   await p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
   return workspace();
  };
  const resolved=await write(button);
  assert.equal(resolved.revision,latest.revision+1);
  assert.equal(resolved.state.slots[1],1);
  assert.equal(resolved.state.concentration||'',answer==='pass'?next.spell:'');
  assert.deepEqual(resolved.state.concentrationChecks??[],answer==='pass'?latest.state.concentrationChecks.slice(1):[]);
  const undo=l('#toast.show #undo');
  const reachable=el=>{
   const r=el.getBoundingClientRect();
   return el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
  };
  assert.ok(await undo.evaluate(reachable),'Undo covered');
  if(mode==='second'){
   assert.equal(await button.getAttribute('data-check-id'),latest.state.concentrationChecks[1].id);
   await button.scrollIntoViewIfNeeded();
   assert.ok(await button.evaluate(reachable),'second check covered');
  }
  await shot('resolved');
  const reverted=await write(undo);
  assert.equal(reverted.revision,latest.revision+2);
  assert.equal(reverted.state.slots[1],1);
  assert.equal(reverted.state.concentration,latest.state.concentration);
  assert.deepEqual(reverted.state.concentrationChecks,latest.state.concentrationChecks);
  assert.equal(await button.getAttribute('data-check-id'),next.id);
  await shot('reverted');
  const short=l('#toast.show .undo-short');
  await short.waitFor();
  assert.equal((await short.innerText()).replace('\u00ad',''),'Отменено');
  assert.ok(await short.evaluate(el=>el.scrollHeight<=el.clientHeight+1&&el.scrollWidth<=el.clientWidth+1),'clipped Undo receipt');
  // On wide screens the restored question lives in the scrollable resources panel.
  for(const control of await l('[data-concentration-answer]').all()){
   await control.scrollIntoViewIfNeeded();
   assert.ok(await control.evaluate(reachable),'restored check covered');
  }
  await verifyDamage({p,l,shot,write,mode,before:reverted});
  console.log(width,height,theme,mode,lostHit?'hit and undo replay OK':'different checks OK');
 }catch(e){await shot('failed');throw e}
 finally{await p.close();await game.stop()}
}
try{
 for(const dims of [[320,568,'coal'],[568,320,'atlas'],[390,844,'polar'],[844,390,'polar'],[820,1180,'polar'],[1180,820,'coal'],[1512,982,'polar']]){
  if(!lostHit)await changedChecks(...dims);
  await changedChecks(...dims,'second');
 }
 await changedChecks(320,568,'atlas','second');
 if(!lostHit)await changedChecks(390,844,'coal','events');
}finally{await browser.close()}
