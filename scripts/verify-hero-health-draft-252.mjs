import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';
const origin='http://127.0.0.1:4337';
const [pkg,mode,...extra]=process.argv.slice(2);
if(!pkg||extra.length||mode&&mode!=='--rotate')throw Error('Usage: node scripts/verify-hero-health-draft-252.mjs PLAYWRIGHT_PACKAGE_JSON [--rotate]');
const {chromium}=createRequire(resolve(pkg))('playwright');
const browser=await chromium.launch(process.env.SKAZ_QA_ENGINE?{executablePath:process.env.SKAZ_QA_ENGINE}:{channel:'msedge'});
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
   await l('#hero-bio-edit-backstory').click();
   const input=l('#hero-bio-input-backstory');
   const base='Найти порт';
   await input.fill(base);
   await l('#hero-bio-edit-goals').click();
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
   await l('#hero-bio-save-goals').click();
   const timeout=new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('missing save')),6000)});
   assert.equal(await Promise.race([answer.promise,timeout]),200);
   await input.focus();await input.press('End');
   await p.keyboard.type('!');
   hold.resolve();await l('#hero-bio-edit-goals').waitFor();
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
   await l('#hero-bio-cancel-backstory').click();
   assert.deepEqual(post,[origin+'/api/character-biography']);
   const end=await read();
   assert.deepEqual(end.context,start.context);
   assert.deepEqual(end.state,start.state);
   assert.deepEqual(end.characterBiography,{...start.characterBiography,goals:value});
   assert.equal(end.revision,start.revision+1);
   assert.deepEqual(errors,[]);
   console.log(w,h,t,typed?'health amount + rotation + cancel OK':'health cancel + undo/redo OK');
  }finally{clearTimeout(timer);hold.resolve();await p.close()}
 }
}finally{await browser.close();if(fixture.server.listening)await fixture.stop()}