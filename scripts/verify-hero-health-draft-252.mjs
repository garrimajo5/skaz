import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
import {assertEditorFocus,frame,resizeVisibleArea} from './summon-viewport-252.mjs';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';
const origin='http://127.0.0.1:4337';
const [pkg,...flags]=process.argv.slice(2);
const large=flags.at(-1)==='--large-type';
if(large)flags.pop();
const [mode,...extra]=flags;
const viaMagic=mode==='--damage-magic',retry=mode==='--damage-retry'||viaMagic;
if(!pkg||extra.length||mode&&!['--keyboard','--rotate','--damage','--damage-retry','--damage-magic'].includes(mode))throw Error('Usage: node scripts/verify-hero-health-draft-252.mjs PLAYWRIGHT_PACKAGE_JSON [--keyboard|--rotate|--damage|--damage-retry|--damage-magic] [--large-type]');
const {chromium}=createRequire(resolve(pkg))('playwright');
const engine=process.env.SKAZ_QA_ENGINE?{executablePath:process.env.SKAZ_QA_ENGINE}:{channel:'msedge'};
const browser=await chromium.launch({...engine,...(large?{args:['--blink-settings=minimumFontSize=24'],ignoreDefaultArgs:['--hide-scrollbars']}:{})});
const fixture=createQuickAccessFixture();
try{
 await new Promise((ok,fail)=>fixture.server.once('error',fail).listen(4337,'127.0.0.1',ok));
 for(const [w,h,t] of [[320,568,'coal'],[390,844,'atlas'],[744,1133,'polar'],[820,1180,'coal'],[1180,820,'atlas'],[1512,982,'polar']]){
  const p=await browser.newPage({viewport:{width:w,height:h},isMobile:w<1000,hasTouch:true});
  p.setDefaultTimeout(6000);
  const post=[],errors=[];
  p.on('request',r=>{if(r.method()==='POST')post.push(r.url())});
  p.on('pageerror',e=>errors.push(e.message));
  const read=async()=>await (await fetch(origin+'/api/workspace')).json();
  const start=await read();
  let timer;
  const answer=Promise.withResolvers(),hold=Promise.withResolvers();
  try{
   await p.addInitScript(t=>localStorage.setItem('skaz-theme',t),t);
   await p.goto(origin+'/#hero');
   const l=s=>p.locator(s);
   if(mode==='--keyboard'){
    await checkKeyboardDamage(p,l,w,h,read,post,start);
    assert.deepEqual(errors,[]);
    continue;
   }
   if(mode==='--damage'||retry){
    const outcomes=['undo','cancel','save'];
    if(retry)outcomes.push('cancel-pending');
    for(const outcome of outcomes){
     await checkDamage(p,l,w,h,read,post,outcome);
     post.length=0;
     await p.setViewportSize({width:w,height:h});
    }
    assert.deepEqual(errors,[]);
    continue;
   }
   await l('#sheet-edit').click();
   const input=l('#hero-bio-input-backstory');
   const base='Найти порт';
   await input.fill(base);
   await l('#hero-jump-goals').press('Enter');
   const value='Исследовать бухту '+w;
   await l('#hero-bio-input-goals').fill(value);
   await p.route(origin+'/api/character-biography',async route=>{
    try{
     const r=await route.fetch({timeout:5000});
     answer.resolve(r.status());
     await hold.promise;
     await route.fulfill({response:r});
    }catch(error){answer.reject(error);throw error}
   },{times:1});
   await l('#sheet-save').click();
   const timeout=new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('missing save')),6000)});
   assert.equal(await Promise.race([answer.promise,timeout]),200);
   await input.focus();await input.press('End');
   await p.keyboard.type('!');
   hold.resolve();await l('#sheet-save:enabled').waitFor();
   assert.equal(await input.inputValue(),base+'!');
   const hp=l('#workspace-health');
   assert.equal(await hp.count(),1);
   await p.evaluate(()=>scrollTo({top:0,behavior:'instant'}));
   await l('#toast.show').waitFor({state:'hidden',timeout:15000});
   await hp.tap();
   const amount=l('#hp-value');
   await amount.waitFor();
   // Typing in another form creates a separate native undo history in
   // Chromium. Test Ctrl+Z only when no other field was edited.
   const typed=Boolean(mode);
   if(typed)await amount.fill('3');
   if(mode){
    await p.setViewportSize({width:h,height:w});
    assert.equal(await amount.inputValue(),'3');
   }
   await p.keyboard.press('Escape');
   await l('dialog[open]').waitFor({state:'hidden'});
   assert.ok(await hp.evaluate(el=>document.activeElement===el),'hp focus');
   if(mode)await p.setViewportSize({width:w,height:h});
   await l('#hero-jump-backstory').press('Enter');
   await input.focus();
   assert.equal(await input.inputValue(),base+'!');
   if(!typed){
    await input.press('Control+z');
    assert.equal(await input.inputValue(),base);
    await input.press('Control+y');
    assert.equal(await input.inputValue(),base+'!');
   }
   await l('#sheet-cancel').click();
   assert.deepEqual(post,[origin+'/api/character-biography']);
   const end=await read();
   assert.deepEqual(end.context,start.context);
   assert.deepEqual(end.state,start.state);
   assert.deepEqual(end.characterBiography,{...start.characterBiography,goals:value,backstory:base});
   assert.equal(end.revision,start.revision+1);
   assert.deepEqual(errors,[]);
   console.log(w,h,t,typed?'health amount + rotation + cancel OK':'health cancel + undo/redo OK');
  }finally{clearTimeout(timer);hold.resolve();await p.close()}
 }
}finally{await browser.close();if(fixture.server.listening)await fixture.stop()}
async function checkKeyboardDamage(p,l,w,h,read,post,start){
 const story='Смена '+start.revision+'. '+'Смотрители разожгли огонь маяка. '.repeat(24).trim();
 const allies='Союз смотрителей '+w;
 const backstory=l('#hero-bio-input-backstory'),field=l('#hero-bio-input-allies');
 const keyboard=height=>resizeVisibleArea(p,Math.max(168,Math.floor(height*.56)),24);
 const closeKeyboard=()=>resizeVisibleArea(p,null,null);
 await l('#sheet-edit').tap();
 await l('#hero-jump-backstory').press('Enter');
 await p.keyboard.press('Tab');
 await backstory.fill(story);
 await keyboard(h);
 await l('#hero-jump-allies').press('Enter');
 await frame(p);
 await assertEditorFocus(l('#hero-allies-heading'));
 await p.keyboard.press('Tab');
 await assertEditorFocus(field);
 await field.fill(allies);
 await p.setViewportSize({width:h,height:w});
 await keyboard(w);
 await assertEditorFocus(field);
 await closeKeyboard();
 await p.evaluate(()=>scrollTo({top:0,behavior:'instant'}));
 await frame(p);
 const hp=l('#workspace-health');
 await hp.tap();
 const amount=l('#hp-value'),apply=l('#apply-hp');
 await amount.fill('1');
 await keyboard(w);
 await assertEditorFocus(amount);
 // Check the whole keyboard route, including the numeric keypad.
 const route=['#hp-half','#hp-double',...Array.from('123456789⌫0',key=>'[data-hp-key="'+key+'"]'),
  '[data-hp-key="+5"]','#apply-hp'];
 for(const selector of route){
  await p.keyboard.press('Tab');
  await frame(p);
  await assertEditorFocus(l(selector));
 }
 assert.deepEqual(post,[]);
 const change=origin+'/api/resources/change';
 const [damage]=await Promise.all([p.waitForResponse(change),apply.tap()]);
 assert.equal(damage.status(),200);
 await l('dialog[open]').waitFor({state:'hidden'});
 await resizeVisibleArea(p,Math.floor(w*.77),12);
 await closeKeyboard();
 await assertEditorFocus(hp);
 const after=await read();
 assert.equal(after.state.hp,start.state.hp-1);
 assert.equal(after.revision,start.revision+1);
 assert.deepEqual(after.characterBiography,start.characterBiography);
 await p.keyboard.press('Shift+Tab');
 await frame(p);
 await assertEditorFocus(l('#workspace-hero-link'));
 await p.keyboard.press('Enter');
 await p.setViewportSize({width:w,height:h});
 await frame(p);
 await l('#hero-jump-allies').press('Enter');
 assert.equal(await backstory.inputValue(),story);
 assert.equal(await field.inputValue(),allies);
 await l('#sheet-save').tap();
 await l('#sheet-edit').waitFor();
 await p.reload();
 await l('#sheet-edit').waitFor();
 const end=await read();
 assert.deepEqual(end.state,after.state);
 assert.deepEqual(end.context,start.context);
 assert.deepEqual(end.characterBiography,{...start.characterBiography,backstory:story,allies});
 assert.equal(end.revision,start.revision+2);
 await l('#sheet-edit').tap();
 assert.equal(await backstory.inputValue(),story);
 assert.equal(await field.inputValue(),allies);
 assert.deepEqual(post,[change,origin+'/api/character-biography']);
 console.log(w,h,'keyboard, damage, name and joint save OK');
}

async function checkDamage(p,l,w,h,read,post,outcome){
 const start=await read();
 await l('#sheet-edit').click();
 const input=l('#hero-bio-input-backstory');
 const goals=l('#hero-bio-input-goals');
 const number=l('[data-sheet-number=initiative]');
 const next=(await number.inputValue())==='14'?'15':'14';
 await number.fill(next);
 const goal='Доставить карту '+w+' '+start.revision;
 await goals.fill(goal);
 const story='На пристани\n\n'+'Я'.repeat(3990)+'🔥Конец';
 await input.fill(story);
 await p.evaluate(()=>scrollTo({top:0,behavior:'instant'}));
 await l('#workspace-health').tap();
 await l('#hp-value').fill('1');
 await p.setViewportSize({width:h,height:w});
 const cancelledEarly=outcome==='cancel-pending';
 const change=origin+'/api/resources/change';
 const commands=[];
 const intercept=async route=>{
  commands.push(route.request().postDataJSON());
  const response=await route.fetch();
  // Damage returns truncated JSON. Undo loses the connection after commit.
  if(commands.length===3)return route.abort('connectionclosed');
  await route.fulfill(commands.length===1?{response,body:'{'}:{response});
 };
 if(retry)await p.route(change,intercept);
 async function assertDraft(){
  assert.equal(await number.inputValue(),next);
  assert.equal(await input.inputValue(),story);
  assert.equal(await goals.inputValue(),goal);
 }
 async function checkTarget(target,label){
  await frame(p);
  assert.ok(await target.evaluate(el=>{
   const r=el.getBoundingClientRect();
   const y=r.top+r.height/2;
   return y>=visualViewport.offsetTop&&y<visualViewport.offsetTop+visualViewport.height&&
    el.contains(document.elementFromPoint(r.left+r.width/2,y));
  }),w+' damage target '+label);
 }
 async function keyboardAt(width,height,field,label){
  await p.setViewportSize({width,height});
  await resizeVisibleArea(p,Math.max(168,Math.floor(height*.5)),24);
  await checkTarget(field,label);
  assert.ok(await field.evaluate(el=>document.activeElement===el),label);
 }
 async function visitMagic(recover){
  await l('#hero-jump-goals').press('Enter');
  await p.keyboard.press('Tab');
  assert.ok(await goals.evaluate(el=>el===document.activeElement));
  await goals.press('End');
  for(let i=0;i<3;i++)await goals.press('Shift+ArrowLeft');
  await l('nav:visible [data-page=spells]:visible').tap();
  await l('body[data-page=spells]').waitFor();
  if(recover){
   const search=l('#personal-spell-search input[name=q]');
   if(!await search.isVisible())await l('.book-filters summary').tap();
   await search.fill('Луч огня');
   await search.press('End');
   await search.press('Control+Shift+ArrowLeft');
   const field=await search.elementHandle();
   await resizeVisibleArea(p,Math.max(190,Math.floor(w*.56)),32);
   await checkTarget(search,'search pending');
   await keyboardAt(w,h,search,'search rotated');
   await recover();
   await checkTarget(search,'search ready');
   await keyboardAt(h,w,search,'search returned');
   assert.deepEqual(await field.evaluate(el=>[el===document.activeElement,el.value,el.selectionStart,el.selectionEnd]),
    [true,'Луч огня',4,8]);
   await p.keyboard.insertText('холода');
   assert.equal(await search.inputValue(),'Луч холода');
   await resizeVisibleArea(p,null,null);
  }
  await l('#workspace-hero-link').tap();
  await l('body[data-page=hero]').waitFor();
  await l('#hero-jump-goals').press('Enter');
  await p.keyboard.press('Tab');
  await frame(p);
  assert.deepEqual(await goals.evaluate(el=>[el===document.activeElement,el.selectionStart,el.selectionEnd,el.selectionDirection]),
   [true,goal.length-3,goal.length,'backward']);
  await checkTarget(goals,'goals');
  for(const [width,height] of [[h,w],[w,h],[h,w]]){
   await keyboardAt(width,height,goals,'goals keyboard');
   await checkTarget(l('#sheet-cancel'),'cancel keyboard');
   await checkTarget(l('#sheet-save'),'save keyboard');
   assert.deepEqual(await goals.evaluate(el=>[el.selectionStart,el.selectionEnd,el.selectionDirection]),
    [goal.length-3,goal.length,'backward']);
  }
  await resizeVisibleArea(p,null,null);
  await assertDraft();
 }
 async function submit(action,undo=false){
  if(!retry){
   const response=p.waitForResponse(change);
   await action();
   assert.equal((await response).status(),200);
   return;
  }
  await action();
  await l('#sync-status[data-state=problem]').waitFor();
  const committed=await read();
  assert.equal(committed.revision,start.revision+(undo?2:1));
  assert.equal(committed.state.hp,start.state.hp-(undo?0:1));
  assert.deepEqual(committed.characterBiography,start.characterBiography);
  assert.deepEqual(committed.characterStats,start.characterStats);
  assert.ok(await l('#sheet-save').isDisabled());
  await assertDraft();
  async function recover(){
   assert.equal(commands.length,undo?3:1,'unexpected retry before online');
   const resend=p.waitForResponse(change);
   await p.evaluate(()=>window.dispatchEvent(new Event('online')));
   assert.equal((await resend).status(),200);
   await l('#sync-status[data-state=ready]').waitFor();
   const [first,second]=commands.slice(-2);
   assert.ok(first.mutationId);
   assert.deepEqual(second,first);
   assert.deepEqual(await read(),committed);
  }
  if(viaMagic){
   await visitMagic(cancelledEarly?null:recover);
   if(!cancelledEarly)return;
  }
  if(outcome==='cancel'){
   await p.setViewportSize({width:w,height:h});
   await number.focus();
   await resizeVisibleArea(p,Math.floor(h*.56),24);
   const layout=async()=>{
    await frame(p);
    await assertEditorFocus(number);
    const state=await number.evaluate(el=>{
     const v=visualViewport,box=el.getBoundingClientRect();
     const rect=s=>document.querySelector(s).getBoundingClientRect();
     const undo=document.querySelector('#undo'),button=undo.getBoundingClientRect();
     const notice=rect('#toast');
     const covered=['#session-menu-trigger','.hero-toolbar .profile-sections','#sheet-save','#sheet-cancel','#advance-class']
      .filter(s=>document.querySelector(s)).map(rect).concat(box)
      .some(r=>r.width&&r.left<notice.right&&r.right>notice.left&&r.top<notice.bottom&&r.bottom>notice.top);
     return {top:box.top,covered,reachable:button.top>=v.offsetTop-1&&button.bottom<=v.offsetTop+v.height+1&&
      undo.contains(document.elementFromPoint(button.left+button.width/2,button.top+button.height/2))};
    });
    assert.ok(!state.covered&&state.reachable,JSON.stringify({w,h,state}));
    return state.top;
   };
   const top=await layout();
   await recover();
   assert.ok(Math.abs(await layout()-top)<=1,'initiative shifted on acknowledgement');
   await resizeVisibleArea(p,null,null);
   return;
  }
  if(outcome==='save'){
   // An acknowledgement may arrive while the player is still typing.
   await l('#hero-jump-goals').press('Enter');
   await p.keyboard.press('Tab');
   await resizeVisibleArea(p,Math.max(190,Math.floor(w*.56)),24);
   await goals.press('Control+End');
   await p.keyboard.insertText(' завтра');
   await goals.press('Control+Shift+ArrowLeft');
   const editor=await goals.elementHandle();
   const selection=()=>editor.evaluate(el=>[el===document.activeElement,el.selectionStart,el.selectionEnd,el.selectionDirection]);
   const selected=[true,goal.length+1,goal.length+7,'backward'];
   assert.deepEqual(await selection(),selected);
   await recover();
   await frame(p);
   await checkTarget(goals,'goals after retry');
   assert.deepEqual(await selection(),selected);
   await p.keyboard.press('Control+z');
   assert.equal(await goals.inputValue(),goal);
   await p.keyboard.press('Control+y');
   assert.equal(await goals.inputValue(),goal+' завтра');
   await p.keyboard.press('Control+z');
   await resizeVisibleArea(p,null,null);
   return;
  }
  if(cancelledEarly){
   await l('#hero-jump-backstory').press('Enter');
   await p.keyboard.press('Tab');
   assert.ok(await input.evaluate(el=>el===document.activeElement));
   await resizeVisibleArea(p,Math.max(190,Math.floor(w*.56)),32);
   await frame(p);
   await checkTarget(input,'backstory');
   await checkTarget(l('#sheet-cancel'),'cancel');
   await l('#sheet-cancel').tap();
   await resizeVisibleArea(p,null,null);
   await l('#sheet-edit').waitFor();
   assert.ok(await l('#sheet-edit').isDisabled());
  }
  await recover();
 }
 await submit(()=>l('#hp-value').press('Enter'));
 await l('dialog[open]').waitFor({state:'hidden'});
 const after=await read();
 assert.equal(after.revision,start.revision+1);
 assert.equal(after.state.hp,start.state.hp-1);
 const fixed='На пристани '+w;
 const save=outcome==='save',undo=outcome==='undo';
 if(cancelledEarly){
  // A retry must not resurrect the discarded draft.
  await l('#sheet-edit').tap();
  assert.equal(await number.inputValue(),String(start.characterStats.initiative));
  assert.equal(await input.inputValue(),start.characterBiography.backstory??'');
  assert.equal(await goals.inputValue(),start.characterBiography.goals??'');
  await l('#sheet-cancel').tap();
 }else{
  await assertDraft();
  assert.equal(await input.getAttribute('aria-invalid'),'true');
  if(undo){
   await l('#sheet-save').tap();
   assert.ok(await input.evaluate(el=>document.activeElement===el));
   await submit(()=>l('#toast.show #undo').tap(),true);
   await assertDraft();
  }
  if(save)await input.fill(fixed);
  await l(save?'#sheet-save':'#sheet-cancel').tap();
 }
 await l('#sheet-edit').waitFor();
 await p.reload();
 await l('#sheet-edit').waitFor();
 const end=await read();
 assert.deepEqual(end.state,undo?{...after.state,hp:start.state.hp}:after.state);
 assert.deepEqual(end.context,start.context);
 assert.deepEqual(end.characterBiography,save?{...start.characterBiography,goals:goal,backstory:fixed}:start.characterBiography);
 if(save)assert.equal(end.characterStats.initiative,Number(next));
 else assert.deepEqual(end.characterStats,start.characterStats);
 assert.equal(end.revision,start.revision+1+Number(save||undo));
 if(retry){
  await p.unroute(change,intercept);
  assert.equal(commands.length,undo?4:2);
  if(undo){
   assert.equal(commands[2].targetMutationId,commands[0].mutationId);
   assert.notEqual(commands[2].mutationId,commands[0].mutationId);
  }
 }
 const expected=Array((undo?2:1)*(retry?2:1)).fill(change);
 if(save)expected.push(origin+'/api/character-biography');
 assert.deepEqual(post,expected);
 console.log(w,h,'health command during batch edit',outcome,mode,large?'large OK':'OK');
}
