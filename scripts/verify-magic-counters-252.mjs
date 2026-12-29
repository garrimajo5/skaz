import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';

const [pkg,mode]=process.argv.slice(2);
if(!pkg||mode&&mode!=='--large-type')throw Error('Usage: node scripts/verify-magic-counters-252.mjs PLAYWRIGHT_PACKAGE_JSON [--large-type]');
const {chromium}=createRequire(resolve(pkg))('playwright');
const origin='http://127.0.0.1:4337';
const workspace=async()=>await (await fetch(origin+'/api/workspace')).json();
const frame=p=>p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
function visible(e){
 const r=e.getBoundingClientRect();
 return [2,r.height/2,r.height-2].every(dy=>e.contains(document.elementFromPoint(r.left+r.width/2,r.top+dy)));
}
async function check(browser,width,height,theme,keyboard){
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
  await p.goto(origin+'/#spells');
  await ready.waitFor();
  const initial=await workspace();
  assert.equal(await fields.count(),9);
  assert.match(await fields.nth(6).innerText(),/0\s*\/\s*2/);
  await activate(el('#edit-sheet-magic'));
  const max=el('#counter-max-8');
  if(keyboard)await max.focus();else await max.tap();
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
  await max.fill('3');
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
  console.log('magic counters',width,height,theme,keyboard?'keyboard':'touch','OK');
 }finally{
  await p?.close();
  if(game.server.listening)await game.stop();
 }
}
const browser=await chromium.launch({channel:'msedge',args:mode?['--blink-settings=minimumFontSize=24']:[],ignoreDefaultArgs:['--hide-scrollbars']});
try{
 for(const size of [[744,1133,'atlas'],[1133,744,'coal'],[320,568,'polar'],[568,320,'atlas'],[390,844,'coal'],[820,1180,'polar'],[1180,820,'atlas']]){
  for(const keyboard of [false,true])await check(browser,...size,keyboard);
 }
}finally{await browser.close()}
