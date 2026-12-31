import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';
const [pkg,out,...flags]=process.argv.slice(2);
if(!pkg||!out||flags.some(flag=>!['--large-type','--keyboard-contrast','--switcher','--twins','--mixed','--undo-check','--answer-check'].includes(flag)))throw Error('Usage: node scripts/verify-summon-check-focus-252.mjs PLAYWRIGHT_PACKAGE_JSON REPORT_DIR [--large-type] [--keyboard-contrast] [--switcher | --twins | --mixed | --undo-check | --answer-check]');
const undoCheck=flags.includes('--undo-check');
const answerCheck=flags.includes('--answer-check');
const twins=flags.includes('--twins')||undoCheck||answerCheck;
const switcher=flags.includes('--switcher');
const mixed=flags.includes('--mixed');
if([flags.includes('--twins'),undoCheck,answerCheck,switcher,mixed].filter(Boolean).length>1)throw Error('Choose one scenario');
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
const sizes=answerCheck?[]:undoCheck?[[1180,820,'coal']]:mixed?[[212,700,'polar'],[240,680,'coal'],[319,720,'atlas'],[320,640,'polar'],[360,800,'coal']]:
 switcher?[[568,320,'coal'],[540,270,'polar'],[640,360,'atlas'],[700,212,'polar'],[820,360,'polar']]:[[320,568,'polar'],[568,320,'coal'],[540,720,'polar'],[720,540,'atlas'],[744,1133,'atlas'],[1133,744,'coal'],[1180,820,'coal'],[1512,982,'polar']];
// Rotate the same dialog on both sides of the compact layout breakpoint.
if(twins)sizes.push([700,212,'polar'],[680,240,'coal'],[720,319,'atlas'],[640,320,'polar']);
const cases=answerCheck?sizes.flatMap(size=>[[...size,'pass'],[...size,'fail']]):sizes;
for(const [width,height,theme,decision] of cases){
 const game=createQuickAccessFixture({campaignPeople:true,lastSlot:true});
 const p=await browser.newPage({viewport:{width,height},hasTouch:true,isMobile:true,forcedColors:keyboard?'active':'none'});
 p.setDefaultTimeout(6000);
 const errors=[],release=Promise.withResolvers();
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
    ...state,tempHp:twins?40:18,concentration:'Невидимость',concentrationChecks:twins?[]:[{id:'hero-only',spell:'Невидимость',damage:22,dc:11}]}})});
  assert.ok(response.ok);
  const initial=await workspace();
  await p.addInitScript(t=>localStorage.setItem('skaz-theme',t),theme);
  await p.goto(origin+'/#play');await ready(p);

  const stat=l('#play-summon-stat-block');
  const fold=l('.concentration-fold');
  if(await fold.isVisible())await activate(fold);
  const addWolf=async()=>{
   await tap('#play-summons');
   await tap('#play-summon-bestiary');
   const search=l('#catalog-search input[name=q]');
   await search.fill('Полярный волк');
   await search.press('Enter');
   const tile=l('.catalog-tile').filter({hasText:'Полярный волк'}).getByRole('button').first();
   await activate(tile);
   await tap('#catalog-add-summon');
   await stat.waitFor();
   return actor();
  };
  if(mixed){
   await tap('#play-summons');
   await l('#play-summon-form [name=name]').fill('Полярный волк');
   await l('#play-summon-hp').fill('75');
   await l('#play-summon-form [name=maximum]').fill('75');
   await tap('#play-summon-form [type=submit]');await ready(p);await frame();
   const manual=await actor();
   const catalog=await addWolf();
   assert.ok(manual&&catalog&&manual!==catalog);
   const removal=async()=>{
    await frame();
    return l('#play-remove-active-summon').evaluate(el=>{
     const r=el.getBoundingClientRect();
     return [r.left,Math.round(r.top+scrollY),r.width,r.height];
    });
   };
   const slot=await removal();
   assert.ok(await stat.isVisible());
   await tap('#play-actor-prev');assert.equal(await actor(),manual);
   assert.equal(await stat.count(),0);
   const actions=l('.play-summon-actions');
   assert.equal(await actions.getByRole('button').count(),1);
   assert.ok(await actions.getByRole('button',{name:'Убрать призыв'}).isEnabled());
   assert.deepEqual(await removal(),slot,'remove moved into stat block on '+width);
   await tap('#play-actor-next');assert.equal(await actor(),catalog);
   assert.deepEqual(await removal(),slot);
   assert.deepEqual(errors,[]);
   console.log(width,height,theme,'mixed OK');
   continue;
  }
  const wolf=await addWolf();
  assert.ok(wolf);
  const verify=async(phase,checkId='hero-only')=>{
   await frame();
   assert.equal(await actor(),wolf);
   assert.equal(await l('.play-hp-current').textContent(),'75');
   assert.equal(await l('.concentration-question').getAttribute('data-check-id'),checkId);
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
  async function answerFromSummon(answer){
   await p.setViewportSize({width:height,height:width});await frame();
   const target=l('[data-concentration-answer='+answer+']');
   if(keyboard){
    const focused=el=>el===document.activeElement&&el.matches(':focus-visible');
    for(let i=0;i<40&&!await target.evaluate(focused);i++){
     await p.keyboard.press('Tab');await frame();
    }
    assert.ok(await target.evaluate(focused),'Tab never reached '+answer);
   }
   assert.ok((await target.evaluate(hitPoints)).every(pt=>pt.hit),'answer hidden '+answer);
   await p.screenshot({path:resolve(out,width+'-'+answer+'.png')});
   if(keyboard)await p.keyboard.press('Enter');
   else await target.tap();
   await frame();
   assert.equal(await l('.concentration-question').count(),0);
  }
  async function undoFromSummon(hp){
   const undo=l('#toast #undo');
   await hp.scrollIntoViewIfNeeded();await frame();
   await p.screenshot({path:resolve(out,width+'-undo.png')});
   assert.ok((await hp.evaluate(hitPoints))[1].hit);
   assert.ok((await undo.evaluate(hitPoints))[1].hit);
   // The tightest layout shows only an arrow. Hidden receipt text alone
   // does not identify whose change the button will undo.
   const action='Отменить изменение героя';
   assert.equal(await l('#toast').getByRole('button',{name:action,exact:true}).getAttribute('id',{timeout:1500}),'undo');
   assert.equal(await undo.getAttribute('title'),action);
   if(keyboard){
    const focused=el=>el===document.activeElement&&el.matches(':focus-visible');
    const key=async name=>{await p.keyboard.press(name);await frame()};
    assert.ok(await l('#play-actor-prev').evaluate(focused));
    for(let i=0;i<40&&!await undo.evaluate(focused);i++)await key('Tab');
    assert.ok(await undo.evaluate(focused),'Tab never reached Undo');
    assert.ok((await undo.evaluate(hitPoints)).every(pt=>pt.hit),'Undo clipped before rotation');
    await p.setViewportSize({width:height,height:width});await frame();
    await p.screenshot({path:resolve(out,width+'-rotated-undo.png')});
    assert.ok(await undo.evaluate(focused),'focus lost after rotation');
    assert.ok((await undo.evaluate(hitPoints)).every(pt=>pt.hit),'Undo clipped after rotation');
    const answers=l('.concentration-answers button');
    assert.equal(await answers.count(),2);
    assert.ok(await l('.concentration-copy').evaluate(el=>el.scrollWidth<=el.clientWidth+1),'check text scrolls sideways at '+height);
    for(const answer of await answers.all()){
     assert.ok(await answer.evaluate(el=>{
      const r=el.getBoundingClientRect();
      // Probe the four edges, avoiding the rounded corners.
      const x=r.left+r.width/2,y=r.top+r.height/2;
      return r.width>=44&&r.height>=44&&[[x,r.top+2],[x,r.bottom-2],[r.left+2,y],[r.right-2,y],[x,y]]
       .every(([px,py])=>el.contains(document.elementFromPoint(px,py)));
     }),'answer clipped at '+height);
    }
    assert.ok(await l('#toast [data-resource-owner]').evaluate(el=>{
     const range=document.createRange();range.selectNodeContents(el);
     const text=range.getBoundingClientRect(),box=el.parentElement.getBoundingClientRect();
     return range.getClientRects().length===1&&text.width>0&&text.left>=box.left-1&&text.top>=box.top-1&&
      text.right<=box.right+1&&text.bottom<=box.bottom+1&&el.parentElement.scrollWidth<=el.parentElement.clientWidth+1;
    }),'hero caption clipped at '+height);
    await key('Shift+Tab');
    assert.ok(await answers.last().evaluate(focused),'reverse Tab missed last answer');
    await key('Tab');
    assert.ok(await undo.evaluate(focused),'reverse navigation failed');
    await key('Enter');
    assert.ok(await hp.evaluate(focused),'focus lost after Undo');
   }else{
    await activate(undo);await frame();
   }
  }
  async function replayWithTwins(){
   const returnToSwitcher=async()=>{
    await p.evaluate(()=>window.scrollTo(0,0));await frame();
    if(await fold.isVisible()&&await fold.getAttribute('aria-expanded')==='true')await activate(fold);
    await frame();
   };
   await returnToSwitcher();
   const second=await addWolf();
   assert.ok(second&&second!==wolf);
   await returnToSwitcher();
   await tap('#play-actor-next');

   await tap('#workspace-health');
   await l('#hp-value').fill('22');
   const writes=[],endpoint=origin+'/api/resources/change';
   // The server commits the hit before the player starts editing the second wolf.
   const received=Promise.withResolvers();
   p.on('request',req=>{if(req.url()===endpoint)writes.push(req.postDataJSON())});
   await p.route(endpoint,async route=>{
    try{
     const reply=await route.fetch({timeout:6000});
     assert.ok(reply.ok());
     received.resolve();
     await release.promise;
     await route.abort('failed');
    }catch(error){errors.push(error.message);received.reject(error);await route.abort()}
   },{times:1});
   await Promise.all([p.waitForRequest(endpoint),tap('#apply-hp'),received.promise]);
   await frame();

   const before=await workspace();
   assert.equal(before.state.concentrationChecks.length,1);
   assert.equal(before.state.concentrationChecks[0].dc,11);
   assert.equal(before.state.concentrationChecks[0].damage,22);
   assert.equal(before.revision,initial.revision+1);
   assert.equal(before.state.tempHp,18);
   assert.equal(before.state.hp,initial.state.hp);
   await returnToSwitcher();await tap('#play-actor-prev');
   assert.equal(await actor(),second);
   assert.match(await l('#play-summons').innerText(),/№2/);
   if(undoCheck||decision){
    const hp=l('#workspace-health');
    if(decision)await answerFromSummon(decision);
    else await undoFromSummon(hp);
    assert.equal(await actor(),second);assert.equal(await l('.play-hp-current').textContent(),'75');
    assert.equal(writes.length,1);
    release.resolve();await l('#sync-status[data-state=problem]').waitFor();await frame();
    await p.evaluate(()=>window.dispatchEvent(new Event('online')));
    await ready(p);await frame();
    if(keyboard)assert.ok(await hp.evaluate(el=>el===document.activeElement),'focus lost after replay');
    assert.equal(writes.length,3);assert.deepEqual(writes[0],writes[1]);
    if(decision){
     assert.equal(writes[2].resource.operation,decision);
     assert.equal(writes[2].resource.checkId,before.state.concentrationChecks[0].id);
    }else assert.equal(writes[2].targetMutationId,writes[0].mutationId);
    assert.notEqual(writes[2].mutationId,writes[0].mutationId);
    const after=await workspace();
    assert.equal(after.revision,initial.revision+2);
    assert.equal(after.state.tempHp,decision?18:40);
    assert.equal(after.state.hp,initial.state.hp);
    assert.deepEqual(after.state.concentrationChecks,[]);
    assert.equal(after.state.concentration,decision==='fail'?null:initial.state.concentration);
    assert.equal(await actor(),second);
    await p.reload();await ready(p);await frame();
    assert.equal(await actor(),second);
    assert.equal(await l('.play-hp-current').textContent(),'75');
    assert.match(await l('#play-summons').innerText(),/№2/);
    await returnToSwitcher();await tap('#play-actor-prev');assert.equal(await actor(),wolf);
    assert.equal(await l('.play-hp-current').textContent(),'75');
    return after;
   }
   if(!keyboard&&height<=240){
    const hp=l('#workspace-health');
    await hp.scrollIntoViewIfNeeded();await frame();
    assert.ok((await hp.evaluate(hitPoints))[1].hit,'receipt covers summon HP '+height);
    assert.ok((await l('#toast #undo').evaluate(hitPoints))[1].hit,'Undo inaccessible '+height);
   }
   await tap('#workspace-health');
   const field=l('#play-summon-hp');
   assert.equal(await field.inputValue(),'75');
   if(keyboard){
    await field.press('Control+a');await field.press('0');
   }else await field.fill('0');
   const focused=await field.elementHandle();
   const selection=el=>[el.selectionStart,el.selectionEnd];
   const caret=await focused.evaluate(selection);
   await p.setViewportSize({width:height,height:width});await frame();
   if(height<=320){
    const geometry=await p.evaluate(()=>{
     const container=document.querySelector('#dialog-content');
     const close=document.querySelector('.dialog-close');
     const actions=document.querySelector('.play-summon-actions');
     return {page:document.documentElement.scrollWidth,scale:visualViewport.scale,
      overlap:close.getBoundingClientRect().bottom-container.getBoundingClientRect().top,
      overflow:actions.scrollWidth-actions.clientWidth};
    });
    assert.equal(geometry.page,height);
    assert.equal(geometry.scale,1);
    assert.equal(geometry.overflow,0);
    if(height<320)assert.ok(geometry.overlap<=0,'close overlaps content '+height);
    assert.ok((await l('.dialog-close').evaluate(hitPoints)).every(pt=>pt.hit));
    assert.ok((await focused.evaluate(hitPoints)).every(pt=>pt.hit),'HP field clipped on rotation '+height);
   }
   release.resolve();await l('#sync-status[data-state=problem]').waitFor();await frame();
   assert.ok(await focused.evaluate(el=>document.activeElement===el&&el.isConnected&&!!el.closest('#dialog')),'focus on error '+width);
   const [retry]=await Promise.all([p.waitForResponse(endpoint),p.evaluate(()=>window.dispatchEvent(new Event('online')))]);
   assert.equal(retry.status(),200);
   assert.ok(writes[0].mutationId);
   assert.deepEqual(writes,[writes[0],writes[0]]);
   await ready(p);await frame();
   assert.ok(await focused.evaluate(el=>document.activeElement===el&&el.isConnected),'focus on retry '+width);
   assert.equal(await field.inputValue(),'0');
   assert.deepEqual(await focused.evaluate(selection),caret);
   assert.ok((await field.evaluate(hitPoints)).every(pt=>pt.hit),'HP field covered '+width);
   await p.screenshot({path:resolve(out,width+'-retry.png')});
   await p.setViewportSize({width,height});await frame();
   assert.ok(await focused.evaluate(el=>document.activeElement===el&&el.value==='0'));
   assert.deepEqual(await focused.evaluate(selection),caret);
   await tap('#play-summon-form [type=submit]');
   await l('#dialog').waitFor({state:'hidden'});
   assert.equal(await actor(),second);
   assert.equal(await l('.play-hp-current').textContent(),'0');
   await p.reload();await ready(p);await frame();
   assert.equal(await actor(),second);
   assert.equal(await l('.play-hp-current').textContent(),'0');
   await returnToSwitcher();await tap('#play-actor-prev');
   assert.equal(await actor(),wolf);
   assert.equal(await l('.play-hp-current').textContent(),'75');
   assert.match(await l('#play-summons').innerText(),/№1/);
   await open();await p.keyboard.press('Escape');
   await verify('switch',before.state.concentrationChecks[0].id);
   await returnToSwitcher();await tap('#play-actor-next');
   assert.equal(await actor(),second);
   await tap('#play-remove-active-summon');
   assert.match(await l('#play-remove-member').textContent(),/№2 · .*хиты 0\/75/);
   await p.setViewportSize({width:height,height:width});await frame();
   const cancel=l('#play-cancel-remove-summon');
   assert.ok(await cancel.evaluate(el=>document.activeElement===el),'safe choice focused');
   assert.ok((await cancel.evaluate(hitPoints)).every(pt=>pt.hit),'cancel covered '+width);
   if(keyboard)await p.keyboard.press('Escape');
   else await cancel.tap();
   await l('#dialog').waitFor({state:'hidden'});await frame();
   const remove=l('#play-remove-active-summon');
   assert.equal(await actor(),second);
   assert.equal(await l('.play-hp-current').textContent(),'0');
   assert.ok(await remove.evaluate(el=>document.activeElement===el),'remove lost focus');
   const points=await remove.evaluate(hitPoints);
   if(width===320&&height===568&&!keyboard&&flags.includes('--large-type'))await p.screenshot({path:resolve(out,'320-dismiss.png')});
   assert.ok(points.every(pt=>pt.hit),JSON.stringify({width,height,points}));
   await p.setViewportSize({width,height});await frame();
   assert.ok((await remove.evaluate(hitPoints)).every(pt=>pt.hit),'remove covered after return '+width);
   assert.deepEqual((await workspace()).state.concentrationChecks,before.state.concentrationChecks);
   await tap('#play-remove-active-summon');
   assert.match(await l('#play-remove-member').textContent(),/№2 · .*хиты 0\/75/);
   await tap('#play-confirm-remove-summon');
   await returnToSwitcher();await tap('#play-summons');
   assert.deepEqual(await l('[data-play-select-summon]').evaluateAll(nodes=>nodes.map(el=>el.dataset.playSelectSummon)),['',wolf]);
   assert.equal(writes.length,2);
   return before;
  }
  const expected=twins?await replayWithTwins():initial;
  if(!twins){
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
  }
  const after=await workspace();
  assert.equal(after.revision,expected.revision);
  assert.equal(after.state.hp,expected.state.hp);
  assert.equal(after.state.tempHp,expected.state.tempHp);
  assert.deepEqual(after.state.concentrationChecks,expected.state.concentrationChecks);
  assert.equal(after.state.concentration,expected.state.concentration);
  assert.deepEqual(errors,[]);
  console.log(width,height,theme,decision||'','OK');
 }finally{release.resolve();await p.close();await game.stop()}
}
}finally{await browser.close()}
