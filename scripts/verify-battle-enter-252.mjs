import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createApp} from '../server/app.mjs';
import {openStore} from '../server/store.mjs';
import {templateStats} from '../server/character-stats.mjs';
import {previewClassLevel} from '../server/class-progression.mjs';

if(!process.argv[2])throw Error('Usage: node scripts/verify-battle-enter-252.mjs PLAYWRIGHT_PACKAGE_JSON [--large-type]');
const {chromium}=createRequire(resolve(process.argv[2]))('playwright');
const origin='http://127.0.0.1:4337';
const browser=await chromium.launch({
 ...(process.env.SKAZ_QA_ENGINE?{executablePath:process.env.SKAZ_QA_ENGINE}:{channel:'msedge'}),
 ignoreDefaultArgs:['--hide-scrollbars'],args:process.argv.includes('--large-type')?['--blink-settings=minimumFontSize=24']:[]
});

function prepare(store){
 const header=()=>({mutationId:randomUUID(),expectedRevision:store.read().revision,characterId:store.read().context.characterId});
 store.saveCharacterStats({...header(),stats:templateStats});
 store.saveCharacterSheet({...header(),sheet:{ruleset:'5e-2014',ancestry:'Полурослик',className:'fighter',subclass:'',level:5,counters:[]}});
 for(const pack of ['legacy-2014-phb-feats-first','legacy-2014-xgte-feats']){
  store.catalog.importEntries(JSON.parse(readFileSync(new URL('../catalog/'+pack+'.json',import.meta.url),'utf8')),{apply:true,withBundledLinks:true});
 }
 const plan=previewClassLevel({classId:'fighter',fromLevel:5,toLevel:6,constitution:templateStats.abilities.con});
 const saved=store.advanceCharacter({...header(),classId:'fighter',fromLevel:5,hpMethod:'fixed',hpRoll:null,
  choices:{'fighter:6:ability-score-improvement-or-feat':{feat:{catalogId:'legacy:2014:mechanic:feat-second-chance'}}},
  reviewedFeatures:plan.requiresFeatureReview});
 const id=saved.classFeats[0].chargeCounterId;
 return ()=>store.changeCharacterCounter({...header(),counterId:id,delta:-1});
}

async function hold(page,button){
 await button.focus();
 await page.keyboard.down('Enter');
 try{
  for(let i=0;i<4;i++)await page.keyboard.down('Enter');
 }finally{await page.keyboard.up('Enter');}
}

async function check(theme,width,height){
 const store=openStore(':memory:',{campaignPeople:true,classAdvancement:true,featWrites:true,featCounterWrites:true,secondChanceCounterWrites:true});
 const server=createApp(store);
 const page=await browser.newPage({viewport:{width,height},hasTouch:true});
 page.setDefaultTimeout(5000);
 try{
  const spend=prepare(store);
  await new Promise((ok,fail)=>server.once('error',fail).listen(4337,'127.0.0.1',ok));
  await page.addInitScript(value=>localStorage.setItem('skaz-theme',value),theme);
  const el=id=>page.locator('#play-'+id);
  const start=el('battle-toggle'),next=el('next-round'),end=el('battle-end');
  const round=async n=>{
   const focus=n?next:start;
   await focus.waitFor();
   assert.equal(await el('round-label').textContent(),String(n));
   // Read both identities in one DOM snapshot, even if a save replaces the button.
   assert.equal(await page.evaluate(()=>document.activeElement.id),n?'play-next-round':'play-battle-toggle');
  };
  await page.goto(origin+'/#play');
  await page.locator('#sync-status[data-state=ready]').waitFor();
  assert.equal(await page.locator('body').getAttribute('data-theme'),theme);
  const before=store.read();
  await hold(page,start);
  await round(1);
  await hold(page,next);
  await round(2);
  await page.locator('nav:visible [data-page=campaign]').press('Enter');
  await page.getByRole('button',{name:'Вернуться в игру'}).press('Enter');
  await next.waitFor();
  assert.equal(await el('round-label').textContent(),'2');
  await next.press('Space');
  await round(3);
  await hold(page,end);
  await round(0);
  await start.tap();
  await round(1);
  await end.tap();
  await round(0);
  assert.equal(store.read().revision,before.revision);

  spend();
  const depleted=store.read();
  await page.reload();
  await page.locator('#sync-status[data-state=ready]').waitFor();
  const prompt=el('initiative-dialog');
  await hold(page,start);
  await prompt.waitFor();
  assert.equal(store.read().revision,depleted.revision);
  await hold(page,el('start-without-initiative'));
  await round(1);
  await hold(page,end);
  await round(0);
  assert.equal(store.read().revision,depleted.revision);
  await start.tap();
  await prompt.waitFor();
  // Delay the response until after the repeats. A late save must respect a new focus.
  const endpoint=origin+'/api/resources/profile-initiative';
  let release;
  const gate=new Promise(done=>{release=done;});
  let requests=0;
  await page.route(endpoint,async route=>{
   requests++;
   await gate;
   await route.continue();
  });
  const request=page.waitForRequest(endpoint);
  const response=page.waitForResponse(endpoint);
  const summons=el('summons');
  try{
   await hold(page,el('start-with-initiative'));
   await request;
   await round(1);
   if(theme==='coal')await summons.focus();
  }finally{release();}
  assert.ok((await response).ok());
  await page.locator('#sync-status[data-state=ready]').waitFor();
  assert.equal(requests,1);
  if(theme==='coal'){
   assert.equal(await page.evaluate(()=>document.activeElement.id),'play-summons');
   await next.focus();
  }
  await round(1);
  await page.locator('#sync-status[data-state=ready]').waitFor();
  const saved=store.read();
  assert.equal(saved.revision,depleted.revision+1);
  const count=s=>s.characterSheet.counters.find(c=>c.id===depleted.initiativeFeatCounterIds[0]).current;
  assert.equal(count(depleted),0);
  assert.equal(count(saved),1);
  console.log(theme,width,height,'held Enter, campaign, Space, touch, initiative OK');
 }finally{
  await page.close();
  if(server.listening){server.closeAllConnections();await new Promise(ok=>server.close(ok));}
  store.close();
 }
}

try{
 for(const [w,h] of [[320,568],[820,1180],[1180,820],[1512,982]]){
  for(const theme of ['polar','coal','atlas'])await check(theme,w,h);
 }
}finally{await browser.close();}
