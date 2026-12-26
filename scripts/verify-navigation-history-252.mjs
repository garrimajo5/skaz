import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';

const [pkg,mode]=process.argv.slice(2);
if(!pkg||mode&&mode!=='--large-type')throw Error('Usage: node scripts/verify-navigation-history-252.mjs PLAYWRIGHT_PACKAGE [--large-type]');
const {chromium}=createRequire(resolve(pkg))('playwright');
const origin='http://127.0.0.1:4337';
const workspace=async()=>await (await fetch(origin+'/api/workspace')).json();
const fixture=createQuickAccessFixture({campaignPeople:true,lastSlot:true});
const settle=p=>p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(r)))));
const rail='.sidebar nav:visible,.bottomnav:visible';
const wide={width:1512,height:982};

async function check(p,route,section=null){
 await p.locator('body[data-page='+route+']').waitFor();
 if(section)await p.locator('.campaign-sections [data-target='+section+'][aria-current=page]').waitFor();
 await settle(p);
 const nav=p.locator(rail);
 const selected=nav.locator('[aria-current=page]:visible');
 assert.equal(await selected.count(),1,route);
 const actual=await selected.evaluate(button=>{
  const r=button.getBoundingClientRect(),bar=button.closest('nav').getBoundingClientRect();
  const icon=button.querySelector('[data-ui-icon]');
  return {
   page:button.hasAttribute('data-campaign-people-shortcut')?'people':button.dataset.page,
   icon:icon?.dataset.uiIcon,
   focused:document.activeElement===button,
   visible:r.left>=bar.left-1&&r.right<=bar.right+1&&r.top>=bar.top-1&&r.bottom<=bar.bottom+1&&
    button.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)),
   drawn:Boolean(icon?.querySelector('svg')?.getBBox().width)
  };
 });
 const key=section==='people'&&await p.locator('.sidebar nav [data-campaign-people-shortcut]').isVisible()?'people':route;
 assert.equal(actual.page,key);
 if(['people','campaign','spells'].includes(key))assert.equal(actual.icon,key==='spells'?'magic':key);
 assert.ok(actual.focused&&actual.visible&&actual.drawn,JSON.stringify({actual,section,size:p.viewportSize()}));
 assert.equal(new URL(p.url()).hash,'#'+route);
}

async function route(browser,width,height,theme,keyboard){
 const p=await browser.newPage({viewport:wide,hasTouch:true});
 const errors=[];
 p.on('pageerror',e=>errors.push(e.message));
 p.setDefaultTimeout(5000);
 const activate=async target=>{
  if(keyboard){await target.focus();await target.press('Enter')}
  else await target.tap();
  await settle(p);
 };
 const menu=selector=>p.locator(rail).locator(selector);
 const size={width,height};
 try{
  await p.addInitScript(value=>localStorage.setItem('skaz-theme',value),theme);
  await p.goto(origin+'/#spells');
  await p.locator('#sync-status[data-state=ready]').waitFor();
  const initial=await p.evaluate(()=>history.length);
  const before=await workspace();
  await activate(p.locator('.book-cast-link'));
  await p.locator('body[data-page=play]').waitFor();
  await activate(menu('[data-campaign-people-shortcut]'));
  await p.locator('#campaign-query').fill('Найти маяк');
  await p.setViewportSize(size);await settle(p);
  for(const section of ['people','journal','actions','overview']){
   if(section!=='people')await activate(p.locator('.campaign-sections [data-target='+section+']'));
   assert.equal(await p.evaluate(()=>history.length),initial+1);
   await p.goBack();await check(p,'spells');
   await p.goForward();await check(p,'campaign',section);
   if(section==='people'){
    assert.equal(await p.locator('#campaign-query').inputValue(),'');
    await p.setViewportSize(wide);await check(p,'campaign',section);
    await p.setViewportSize(size);await check(p,'campaign',section);
   }
  }
  await activate(p.locator('.campaign-sections [data-target=people]'));
  await activate(menu('[data-page=hero]'));
  await activate(p.locator('#hero-bio-edit-goals'));
  const field=p.locator('#hero-bio-input-goals');
  await field.fill('Найти маяк');
  await p.goBack();await check(p,'spells');
  await p.goForward();await check(p,'hero');
  assert.equal(await field.inputValue(),'Найти маяк');
  assert.ok(!JSON.stringify(await p.evaluate(()=>history.state)).includes('Найти маяк'));
  await activate(menu('[data-page=campaign]'));
  await p.goBack();await check(p,'spells');
  await p.goForward();await check(p,'campaign','overview');
  assert.equal(await p.evaluate(()=>history.length),initial+1);
  const after=await workspace();
  assert.equal(after.revision,before.revision);
  assert.deepEqual(after.context,before.context);
  assert.deepEqual(after.state,before.state);
  assert.deepEqual(errors,[]);
  console.log(theme,width,height,keyboard?'keyboard':'touch','OK');
 }finally{await p.close()}
}

async function branches(browser){
 // Two distinct entries share #campaign. Browser history can traverse them
 // in either direction and a new visit may replace the forward branch.
 const p=await browser.newPage({viewport:wide});
 p.setDefaultTimeout(5000);
 try{
  await p.goto(origin+'/#campaign');
  await p.locator('#sync-status[data-state=ready]').waitFor();
  const select=section=>p.locator('.campaign-sections [data-target='+section+']').click();
  await select('people');
  await p.goto(origin+'/#spells');
  await p.locator('.book-cast-link').click();
  await p.locator('.sidebar nav [data-page=campaign]').click();
  await select('journal');
  const traverse=delta=>p.evaluate(n=>new Promise(resolve=>{
    addEventListener('popstate',()=>resolve(),{once:true});
    history.go(n);
  }),delta);
  const jump=async(delta,section)=>{
   await traverse(delta);
   await check(p,'campaign',section);
  };
  await jump(-2,'people');
  await jump(2,'journal');
  await p.goBack();await check(p,'spells');
  await p.goBack();await check(p,'campaign','people');
  await p.goForward();await check(p,'spells');
  await p.goForward();await check(p,'campaign','journal');
  await p.goBack();await check(p,'spells');
  await p.locator('.book-cast-link').click();
  await p.locator('.sidebar nav [data-page=campaign]').click();
  await p.goBack();await check(p,'spells');
  await p.goForward();await check(p,'campaign','overview');
  await jump(-2,'people');
  await select('journal');
  await jump(2,'overview');
  // Jump directly to an older campaign entry with an unsaved person open.
  // Declining the jump must restore the exact history index, not just its hash.
  await select('people');
  await p.getByRole('button',{name:'Добавить персонажа',exact:true}).click();
  const field=p.locator('#campaign-field-name');
  await field.fill('Мира');
  await field.evaluate(e=>e.setSelectionRange(1,3,'backward'));
  const current=await p.evaluate(()=>history.state.skazWorkspaceEntry);
  const length=await p.evaluate(()=>history.length);
  const prompts=[];
  let leave=false;
  p.on('dialog',async dialog=>{
   prompts.push(dialog.type());
   if(leave)await dialog.accept();
   else await dialog.dismiss();
  });
  for(const n of [-2,-1]){
   await p.setViewportSize(n===-2?{width:820,height:1180}:{width:1180,height:820});
   await settle(p);
   await traverse(n);
   await p.waitForFunction(({index,sequence})=>{
    const active=history.state.skazWorkspaceEntry;
    return active.index===index&&active.sequence===sequence;
   },current);
   await settle(p);
   assert.equal(await field.inputValue(),'Мира');
   assert.deepEqual(await field.evaluate(e=>[document.activeElement===e,e.selectionStart,e.selectionEnd,e.selectionDirection]),[true,1,3,'backward']);
   assert.ok(!JSON.stringify(await p.evaluate(()=>history.state)).includes('Мира'));
   assert.equal(await p.evaluate(()=>history.length),length);
  }
  assert.deepEqual(prompts,['confirm','confirm']);
  leave=true;
  await p.setViewportSize({width:390,height:844});await settle(p);
  await jump(-2,'journal');
  assert.deepEqual(prompts,['confirm','confirm','confirm']);
  assert.ok(!await p.locator('#dialog').isVisible());
  await jump(2,'people');
  await p.setViewportSize(wide);await check(p,'campaign','people');
  await p.reload();
  await p.locator('.campaign-sections [data-target=overview][aria-current=page]').waitFor();
  console.log('distinct history entries, replaced branch and reload OK');
 }finally{await p.close()}
}

try{
 await new Promise((ok,fail)=>fixture.server.once('error',fail).listen(4337,'127.0.0.1',ok));
 const browser=await chromium.launch({channel:'msedge',args:mode?['--blink-settings=minimumFontSize=24']:[],ignoreDefaultArgs:['--hide-scrollbars']});
 try{
  await branches(browser);
  for(const [w,h,t] of [[390,844,'polar'],[320,568,'coal'],[820,1180,'atlas'],[1180,820,'polar'],[700,320,'atlas'],[1512,982,'coal']]){
   for(const keyboard of [false,true])await route(browser,w,h,t,keyboard);
  }
 }finally{await browser.close()}
}finally{await fixture.stop()}
