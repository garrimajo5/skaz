import assert from 'node:assert/strict';
import {resizeVisibleArea,assertEditorFocus} from './summon-viewport-252.mjs';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';

const [pkg,...args]=process.argv.slice(2);
const draft=args[0]==='--sheet-draft';
const returns=draft||args[0]==='--sheet-return';
if(returns)args.shift();
const [mode,...extra]=args;
if(!pkg||extra.length||mode&&mode!=='--large-type')throw Error('Usage: node scripts/verify-magic-counters-252.mjs PLAYWRIGHT_PACKAGE_JSON [--sheet-return|--sheet-draft] [--large-type]');
const {chromium}=createRequire(resolve(pkg))('playwright');
const origin='http://127.0.0.1:4337';
const workspace=async()=>await (await fetch(origin+'/api/workspace')).json();
const frame=p=>p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
function visible(e){
 const r=e.getBoundingClientRect();
 return [2,r.height/2,r.height-2].every(dy=>e.contains(document.elementFromPoint(r.left+r.width/2,r.top+dy)));
}
// Passive notices ignore pointer events. Hit testing alone misses covered text.
async function checkReceipt(p,control,label,unsent=false){
 await frame(p);
 const state=await control.evaluate(n=>{
  const notice=document.querySelector('#toast.show');
  if(!notice)return null;
  const r=n.getBoundingClientRect(),b=notice.getBoundingClientRect();
  const short=notice.matches('.biography-compact');
  // The short label is inline. Only its container exposes overflow dimensions.
  const caption=notice.firstElementChild;
  const crest=document.querySelector('#session-menu-trigger').getBoundingClientRect();
  return {text:notice.textContent,short:short?notice.querySelector('.biography-short').innerText:null,focus:document.activeElement===n,
   overlap:b.left<r.right&&b.right>r.left&&b.top<r.bottom&&b.bottom>r.top,
   readable:caption.clientWidth>0&&caption.clientHeight>0&&caption.scrollWidth<=caption.clientWidth+1&&caption.scrollHeight<=caption.clientHeight+1,
   mark:notice.matches('.book-saved-check,.biography-draft-mark'),
   unsent:notice.matches('.biography-draft-mark'),
   onCrest:b.left>=crest.left-1&&b.right<=crest.right+1&&b.top>=crest.top-1&&b.bottom<=crest.bottom+1};
 });
 const why=JSON.stringify([p.viewportSize(),state]);
 assert.ok(state?.focus&&!state.overlap,why);
 assert.match(state.text,label);
 if(state.mark)assert.equal(state.unsent,unsent,why);
 else if(state.short!==null)assert.equal(state.short,unsent?'Черновик':'Сохранено',why);
 assert.ok(state.mark?state.onCrest:state.readable,why);
 assert.ok(await control.evaluate(visible),why);
}

async function checkSheetReturn(p,activate,fields,ready,review,short){
 const el=s=>p.locator(s);
 const go=async route=>{
  await activate(el('.sidebar nav:visible [data-page='+route+'], .bottomnav:visible [data-page='+route+']'));
  await el('body[data-page='+route+']').waitFor();
  await frame(p);
 };
 const {width,height}=p.viewportSize();
 const story=el('#hero-bio-input-backstory');
 const snapshot=()=>story.evaluate(n=>[n.value,n.selectionStart,n.selectionEnd,n.selectionDirection]);
 await p.goto(origin+'/#hero');
 await ready.waitFor();
 const initial=await workspace();
 await activate(el('#hero-jump-backstory'));
 await activate(el('#hero-bio-edit-backstory'));
 await story.fill('По следам разведчика\n'.repeat(22));
 await story.press('Control+Home');
 for(let i=0;i<8;i++)await story.press('ArrowDown');
 if(draft)await story.press('End');
 await story.press(draft?'Shift+Home':'Shift+End');
 const before=await snapshot();
 assert.ok(before[2]>before[1]);
 if(draft)assert.equal(before[3],'backward');
 await activate(el('#hero-jump-allies'));
 await activate(el('#hero-bio-edit-allies'));
 await el('#hero-bio-input-allies').fill('Смотрители маяка');
 const saveAllies=()=>activate(el('#hero-bio-save-allies'));
 const next='Новая смена у маяка';
 if(draft){
  const url=origin+'/api/character-biography';
  let release;
  const gate=new Promise(done=>release=done);
  await p.route(url,async route=>{await gate;await route.continue()},{times:1});
  try{
   const request=p.waitForRequest(url);
   await saveAllies();
   await request;
   await el('#hero-bio-input-allies').fill(next);
   await activate(el('#hero-jump-allies'));
  }finally{release()}
  await el('#toast.show .biography-detail').waitFor({state:'attached'});
 }else{
  await saveAllies();
  await el('#hero-bio-edit-allies').waitFor();
 }
 await go('spells');
 const rotated=short?{width:320,height:212}:{width:height,height:width};
 await p.setViewportSize(rotated);await frame(p);
 const last=fields.nth(8).locator('button').first();
 await last.focus();await frame(p);
 await checkReceipt(p,last,draft?/новые правки ещё не сохранены/:/Союзники и организации · сохранено/,draft);
 await activate(el('#edit-sheet-magic'));
 await el('#counter-max-8').fill('2');
 await p.setViewportSize({width,height});await frame(p);
 await review();
 await activate(el('#sheet-confirm'));
 await el('#dialog').waitFor({state:'hidden'});
 await ready.waitFor();await frame(p);
 await checkReceipt(p,el('#edit-sheet-magic'),/Ручной лист сохранён/);
 await go('hero');
 await p.setViewportSize(rotated);await frame(p);
 await activate(el('#hero-jump-backstory'));
 for(let i=0;i<3;i++)await p.keyboard.press('Tab');
 await frame(p);
 await checkReceipt(p,story,/Ручной лист сохранён/);
 assert.deepEqual(await snapshot(),before);
 // Moving one character inside the selected line must not reveal a hidden row.
 const scroll=await story.evaluate(n=>n.scrollTop);
 await story.press(draft?'Shift+ArrowRight':'Shift+ArrowLeft');await frame(p);
 assert.ok(Math.abs(await story.evaluate(n=>n.scrollTop)-scroll)<=1,'selection clipped after Tab');
 const expected=structuredClone(initial.characterSheet.counters);
 expected[8].max=2;
 const saved=await workspace();
 assert.equal(saved.revision,initial.revision+2);
 assert.deepEqual(saved.characterSheet.counters,expected);
 assert.equal(saved.characterBiography.allies,'Смотрители маяка');
 assert.equal(saved.characterBiography.backstory,initial.characterBiography.backstory);
 if(draft){
  await activate(el('#hero-jump-allies'));
  assert.equal(await el('#hero-bio-input-allies').inputValue(),next);
  await saveAllies();
  await el('#hero-bio-edit-allies').waitFor();
  assert.equal(await story.inputValue(),before[0]);
  await p.reload();
  await ready.waitFor();
  await el('#hero-bio-edit-allies').waitFor();
  await el('#main').getByText(next,{exact:true}).waitFor();
  const final=await workspace();
  assert.equal(final.revision,initial.revision+3);
  assert.equal(final.characterBiography.allies,next);
  assert.equal(final.characterBiography.backstory,initial.characterBiography.backstory);
  assert.deepEqual(final.characterSheet.counters,expected);
 }
 assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth===document.documentElement.clientWidth));
}
async function check(browser,width,height,theme,keyboard,short=false){
 const wizardCounters=[4,3,3,3,3,2,2,1,1].map((max,i)=>({
  name:'Ячейки '+(i+1)+' круга',id:'manual-level-'+(i+1),current:i===6?0:max,max
 }));
 const game=createQuickAccessFixture({campaignPeople:true,wizardBook:true,wizardCounters});
 let p;
 try{
  await new Promise((ok,fail)=>game.server.once('error',fail).listen(4337,'127.0.0.1',ok));
  p=await browser.newPage({viewport:{width,height},hasTouch:true});
  p.setDefaultTimeout(6000);
  await p.addInitScript(t=>localStorage.setItem('skaz-theme',t),theme);
  const el=s=>p.locator(s);
  const activate=target=>keyboard?target.press('Enter'):target.tap();
  const ready=el('#sync-status[data-state=ready]');
  const fields=el('#magic-slot-balances [data-resource-key]');
  const review=async()=>{
   await activate(el('#sheet-form button[type=submit]'));
   await el('#sheet-confirm').waitFor();
   await frame(p);
  };
  if(returns){
   await checkSheetReturn(p,activate,fields,ready,review,short);
   console.log(draft?'sheet draft':'sheet return',width,height,theme,keyboard?'keyboard':'touch',short?'short':'rotation','OK');
   return;
  }
  await p.goto(origin+'/#spells');
  await ready.waitFor();
  const initial=await workspace();
  assert.equal(await fields.count(),9);
  assert.match(await fields.nth(6).innerText(),/0\s*\/\s*2/);
  await activate(el('#edit-sheet-magic'));
  const max=el('#counter-max-8');
  if(keyboard)await max.focus();else await max.tap();
  await activate(el('#counter-remove-8'));
  await review();
  assert.match(await el('.sheet-counter-changes p').innerText(),/Ячейки 9 круга · Удаление/);
  await activate(el('#sheet-back'));
  await frame(p);
  const undo=el('#restore-slot-8');
  assert.ok(await undo.evaluate(e=>document.activeElement===e));
  assert.ok(await undo.evaluate(visible),'restore hidden at '+width);
  await activate(undo);
  assert.equal(await max.inputValue(),'1');
  await max.fill('2');
  if(width===744||width===320){
   // Remove adjacent rows, reload the private draft, then restore in reverse order.
   await activate(el('#counter-remove-7'));
   await activate(el('#counter-remove-6'));
   assert.ok(await el('#restore-slot-6').evaluate(visible));
   await p.reload();await ready.waitFor();
   await activate(el('#edit-sheet-magic'));
   assert.equal(await el('.restore-sheet-slot').count(),2);
   assert.equal(await el('.sheet-counter:visible legend').last().innerText(),'Ячейки 9 круга');
   await activate(el('#restore-slot-7'));
   await activate(el('#restore-slot-6'));
   assert.equal(await el('.restore-sheet-slot').count(),0);
   assert.equal(await el('#counter-current-6').inputValue(),'0');
   assert.equal(await el('#counter-name-7').inputValue(),'Ячейки 8 круга');
   assert.equal(await max.inputValue(),'2');
   assert.equal((await workspace()).revision,initial.revision);
  }
  await p.setViewportSize({width:height,height:width});
  await frame(p);
  await review();
  const delta=el('.sheet-counter-changes p');
  assert.equal(await delta.count(),1);
  assert.equal(await delta.innerText(),'Ячейки 9 круга · 1 / 1 → 1 / 2');
  assert.ok(await delta.evaluate(visible),'change hidden at '+height);
  const summary=el('.sheet-all-counters summary');
  await activate(summary);
  assert.equal(await el('.sheet-all-counters .action-row:visible').count(),9);
  await activate(el('#sheet-back'));
  await frame(p);
  assert.equal(await max.inputValue(),'2');
  assert.ok(await max.evaluate(e=>document.activeElement===e));
  assert.ok(await max.evaluate(visible),'correction hidden at '+height);
  assert.equal((await workspace()).revision,initial.revision);
  const small={width:height,height:Math.round(width*.55)};
  const full={width:height,height:width};
  const focused=async field=>{
   await frame(p);
   assert.ok(await field.evaluate(e=>document.activeElement===e),'lost focus at '+height);
   assert.ok(await field.evaluate(visible),'field covered at '+height);
  };
  // An overlay keyboard changes the visible bounds without resizing the page.
  await resizeVisibleArea(p,small.height,0);
  await assertEditorFocus(max);
  await resizeVisibleArea(p,small.height,20,'scroll');
  await assertEditorFocus(max);
  await resizeVisibleArea(p,null,null);
  await p.setViewportSize(small);
  await focused(max);
  if(keyboard){
   await p.keyboard.press('Shift+Tab');
   await focused(el('#counter-current-8'));
   await p.keyboard.press('Tab');
   await focused(max);
  }
  await p.keyboard.press('ControlOrMeta+a');
  await p.keyboard.press('3');
  assert.equal(await max.inputValue(),'3');
  await p.setViewportSize(full);
  await focused(max);
  await review();
  assert.match(await delta.innerText(),/1 \/ 1 → 1 \/ 3/);
  await activate(el('#sheet-confirm'));
  await el('#dialog').waitFor({state:'hidden'});
  await ready.waitFor();
  const saved=await workspace();
  const expected=structuredClone(initial.characterSheet.counters);
  expected[8].max=3;
  assert.equal(saved.revision,initial.revision+1);
  assert.deepEqual(saved.characterSheet.counters,expected);
  await p.reload();await ready.waitFor();
  const ninth=fields.last();
  assert.match(await ninth.innerText(),/1\s*\/\s*3/);
  await activate(ninth.locator('button[data-counter-delta="-1"]').first());
  await ready.waitFor();
  assert.match(await ninth.innerText(),/0\s*\/\s*3/);
  await activate(el('#toast.show #undo'));
  await ready.waitFor();
  const final=await workspace();
  assert.equal(final.revision,initial.revision+3);
  assert.deepEqual(final.characterSheet.counters,expected);
  assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth),0);
  // Unbound slots are recognized by name. Check where to edit them after each rename.
  if(width===744||width===320||width===1133){
   const rename=async (editor,label,path)=>{
    await activate(el(editor));
    await el('#counter-name-8').fill(label);
    await review();
    assert.match(await delta.innerText(),path);
    await activate(el('#sheet-confirm'));
    await el('#dialog').waitFor({state:'hidden'});
    await ready.waitFor();
   };
   await rename('#edit-sheet-magic','Запас арканиста',/Быстрый доступ.*Другие действия с ресурсами.*Ручные счётчики/);
   await p.reload();await ready.waitFor();
   assert.equal(await fields.count(),8);
   assert.deepEqual((await workspace()).characterSheet.counters[8],{...expected[8],name:'Запас арканиста'});
   await p.goto(origin+'/#play');
   await activate(el('#quick-tools-toggle'));
   await rename('#edit-sheet-resources','Ячейки 9 круга',/Магия.*Настроить/);
   await p.goto(origin+'/#spells');
   await fields.nth(8).waitFor();
   assert.deepEqual((await workspace()).characterSheet.counters,expected);
  }
  console.log('magic counters',width,height,theme,keyboard?'keyboard':'touch','OK');
 }finally{
  await p?.close();
  if(game.server.listening)await game.stop();
 }
}
const browser=await chromium.launch({...(process.env.SKAZ_QA_ENGINE?{executablePath:resolve(process.env.SKAZ_QA_ENGINE)}:{channel:'msedge'}),args:mode?['--blink-settings=minimumFontSize=24']:[],ignoreDefaultArgs:['--hide-scrollbars']});
try{
 for(const size of [[744,1133,'atlas'],[1133,744,'coal'],[320,568,'polar'],[568,320,'atlas'],[390,844,'coal'],[820,1180,'polar'],[1180,820,'atlas']]){
  for(const keyboard of [false,true]){
   await check(browser,...size,keyboard);
   if(returns&&size[0]===320)await check(browser,...size,keyboard,true);
  }
 }
}finally{await browser.close()}
