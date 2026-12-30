import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';
const [pkg,out,...flags]=process.argv.slice(2);
if(!pkg||!out||flags.some(flag=>!['--large-type','--keyboard-contrast','--profiles'].includes(flag)))throw Error('Usage: node scripts/verify-shield-owner-252.mjs PLAYWRIGHT_PACKAGE_JSON REPORT_DIR [--large-type] [--keyboard-contrast] [--profiles]');
const profiles=flags.includes('--profiles');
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

try{
for(const [width,height,theme] of [[320,568,'polar'],[568,320,'coal'],[820,1180,'atlas'],[1180,820,'polar']]){
 const game=createQuickAccessFixture({secondBook:profiles?{name:'Лира',spells:['light']}:null,campaignPeople:true,lastSlot:true});
 const p=await browser.newPage({viewport:{width,height},hasTouch:true,isMobile:true,forcedColors:keyboard?'active':'none'});
 p.setDefaultTimeout(6000);
 const errors=[];
 p.on('pageerror',e=>errors.push(e.message));
 const reachable=el=>{
  const r=el.getBoundingClientRect();
  return el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
 };
 const frame=()=>p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))));
 const actor=()=>l('.play-screen').getAttribute('data-play-summon-id');
 const l=s=>p.locator(s),tap=s=>activate(l(s));
 const release=Promise.withResolvers(),received=Promise.withResolvers();
 try{
  await new Promise((ok,fail)=>game.server.once('error',fail).listen(4337,'127.0.0.1',ok));
  const {revision,state}=await workspace();
  const response=await fetch(origin+'/api/workspace',{method:'PUT',
   headers:{'Content-Type':'application/json','X-Skaz-Client':'local-v1',Origin:origin},
   body:JSON.stringify({mutationId:crypto.randomUUID(),expectedRevision:revision,label:'Проверка',state:{
    ...state,tempHp:40,concentration:'Невидимость',concentrationChecks:[]}})});
  assert.ok(response.ok);
  await p.addInitScript(t=>localStorage.setItem('skaz-theme',t),theme);
  await p.goto(origin+'/#play');await ready(p);
  const hero=l('.play-hero-name strong').first();
  const choose=async name=>{
   await l('#session-menu-trigger').press('Enter');
   await l('#campaign-settings').press('Enter');
   await l('[data-select-character]:enabled').filter({hasText:name}).press('Enter');
   await p.waitForFunction(n=>document.querySelector('.play-hero-name strong')?.textContent===n,name);
   await ready(p);await frame();
  };
  let hp,raven;
  if(profiles){
   await choose('Лира');
   hp=await l('#workspace-health').innerText();
   await choose('Мирен Таль');
  }else{
   await tap('#play-summons');
   await l('#play-summon-form [name=name]').fill('Ворон');
   await l('#play-summon-hp').fill('7');
   await l('#play-summon-form [name=maximum]').fill('12');
   await tap('#play-summon-form [type=submit]');await ready(p);
   raven=await actor();assert.ok(raven);
   await tap('#play-actor-prev');
  }
  const before=await workspace();
  await tap('#workspace-health');
  await l('#hp-value').fill('22');
  await p.route(endpoint,async route=>{
   try{
    const reply=await route.fetch({timeout:6000});
    assert.ok(reply.ok());
    received.resolve();
    await release.promise;
    await route.fulfill({response:reply});
   }catch(error){errors.push(error.message);received.reject(error);await route.abort()}
  },{times:1});
  await Promise.all([p.waitForRequest(endpoint),tap('#apply-hp'),received.promise]);
  await frame();
  if(profiles){
   await l('#session-menu-trigger').press('Enter');
   await l('#campaign-settings').press('Enter');
   await l('#picker-hint').waitFor();
   assert.match(await l('#picker-hint').innerText(),/Дождись подтверждения/);
   assert.equal(await hero.innerText(),'Мирен Таль');
   await p.keyboard.press('Escape');
   release.resolve();await ready(p);
   await l('#toast.show #undo').waitFor();
   await choose('Лира');
   assert.equal(await l('#workspace-health').innerText(),hp);
   assert.equal(await l('.concentration-question').count(),0);
   assert.equal(await l('#toast.show #undo').count(),0);
   await choose('Мирен Таль');
   assert.match(await l('.concentration-copy').innerText(),/Урон 22/);
   assert.match(await l('#workspace-health').innerText(),/18 временных/);
   assert.deepEqual(errors,[]);
   console.log(width,height,theme,'profiles OK');
   continue;
  }
  const next=l('#play-actor-next'),fold=l('.concentration-fold');
  if(flags.includes('--large-type')&&await fold.isVisible()&&!await next.evaluate(reachable))await activate(fold);
  await frame();
  assert.ok(await next.evaluate(reachable),'actor switch covered '+width);
  await activate(next);
  assert.equal(await actor(),raven);
  release.resolve();await ready(p);
  const undo=l('#toast.show #undo');
  await undo.waitFor();await frame();
  assert.equal(await actor(),raven);
  assert.equal(await undo.getAttribute('aria-label'),'Отменить изменение героя');
  assert.ok(await undo.evaluate(reachable),'undo covered '+width);
  const updated=await workspace();
  assert.equal(updated.revision,before.revision+1);
  assert.equal(updated.state.hp,before.state.hp);
  assert.equal(updated.state.tempHp,18);
  const [check]=updated.state.concentrationChecks;
  assert.deepEqual(updated.state.concentrationChecks,[{id:check.id,spell:'Невидимость',damage:22,dc:11}]);
  if(await fold.getAttribute('aria-expanded')==='false')await activate(fold);
  await frame();
  assert.match(await l('.concentration-copy').innerText(),/Концентрация героя/);
  assert.ok(await undo.evaluate(reachable),'undo after expand '+width);
  await p.screenshot({path:resolve(out,width+'.png')});
  await Promise.all([p.waitForResponse(endpoint),activate(undo)]);
  await ready(p);
  const after=await workspace();
  assert.equal(after.revision,before.revision+2);
  assert.equal(after.state.hp,before.state.hp);
  assert.equal(after.state.tempHp,40);
  assert.deepEqual(after.state.concentrationChecks,[]);
  assert.equal(after.state.concentration,'Невидимость');
  assert.equal(await actor(),raven);
  await tap('#play-summons');
  assert.equal(await l('#play-summon-hp').inputValue(),'7');
  assert.equal(await l('#play-summon-form [name=maximum]').inputValue(),'12');
  assert.deepEqual(errors,[]);
  console.log(width,height,theme,'OK');
 }finally{release.resolve();await p.close();await game.stop()}
}
}finally{await browser.close()}
