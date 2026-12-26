import {createFieldFixture} from './field-fixture.mjs';
import {createApp} from '../server/app.mjs';
import {randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';

if(!process.argv[2])throw Error('Usage: node scripts/verify-journal-decision-252.mjs PLAYWRIGHT_PACKAGE_JSON');
const {chromium}=createRequire(resolve(process.argv[2]))('playwright');
const origin='http://127.0.0.1:4337';
const settle=page=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
const profiles=[[390,844,'polar'],[820,1180,'coal'],[1180,820,'atlas'],[320,568,'coal'],[1512,982,'polar'],[568,320,'atlas'],[390,320,'polar']];

async function verify(browser,width,height,theme){
 const store=createFieldFixture({campaignPeople:true});
 const server=createApp(store);
 const page=await browser.newPage({viewport:{width,height},hasTouch:true,forcedColors:theme==='atlas'?'active':'none'});
 page.setDefaultTimeout(7500);
 try{
  for(let i=0;i<12;i++){
   const seed=store.read();
   store.createProposal({...seed.context,mutationId:randomUUID(),expectedRevision:seed.revision,proposalId:randomUUID(),
    source:{kind:'manual-text',speaker:'Проводник',text:'Вымышленный дым над перевалом',offsetMs:60000},
    suggestion:{kind:'journal',title:'Учебный костёр '+i,text:'Вымышленная запись для проверки'}});
  }
  await new Promise((ok,fail)=>server.once('error',fail).listen(4337,'127.0.0.1',ok));
  const before=store.read(),failures=[];
  page.on('pageerror',error=>failures.push(error.message));
  await page.addInitScript(value=>localStorage.setItem('skaz-theme',value),theme);
  await page.goto(origin+'/#journal');
  const list=page.locator('#proposal-results'),buttons=list.locator('[data-review-proposal]');
  const filter=page.locator('#proposal-filter');
  const ids=()=>buttons.evaluateAll(els=>els.map(el=>el.dataset.reviewProposal));
  const visible=async(control,where)=>{
   await settle(page);
   const p=await control.evaluate(el=>{
    const rect=el.getBoundingClientRect();
    const nav=document.querySelector('.bottomnav');
    const limit=nav?.getClientRects().length?nav.getBoundingClientRect().top:innerHeight;
    return {focused:el===document.activeElement,active:document.activeElement?.id||document.activeElement?.tagName,
     top:rect.top,bottom:rect.bottom,limit,hit:el.contains(document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2))};
   });
   assert.ok(p.focused&&p.hit&&p.top>=-1&&p.bottom<=p.limit+1,where+' '+width+' '+JSON.stringify(p));
  };
  const waitForCount=expected=>page.waitForFunction(count=>{
   const badge=document.getElementById('pending-count');
   const description=document.getElementById('journal-pending-description');
   return badge?.hidden===(count===0)&&badge.textContent===(count?String(count):'')&&
    description?.textContent===(count?'События на проверку: '+count:'')&&
    document.getElementById('proposal-results')?.getAttribute('aria-busy')!=='true';
  },expected);
  let decisions=0;
  const decide=async(i,action,after=null)=>{
   const control=buttons.nth(i);
   await control.press('Enter');await page.locator('#proposal-review').waitFor();
   if(action==='cancel'){
    await page.keyboard.press('Escape');
    await visible(control,'cancel');
   }else{
    const reply=page.waitForResponse(origin+'/api/proposals/decide');
    await page.locator(action==='skip'?'#dismiss-proposal':'#proposal-review button[type=submit]').tap();
    assert.ok((await reply).ok());
    decisions++;
    if(after)await after();
    await waitForCount(12-decisions);
    await settle(page);
   }
   assert.equal(store.read().revision,before.revision+decisions);
  };
  await page.locator('#proposals-next').waitFor();
  const first=await ids();
  await page.locator('#proposals-next').press('Enter');
  const last=await ids();
  assert.equal(last.length,2);
  await decide(0,'cancel');
  const retry=page.locator('#proposals-retry');
  await page.route('**/api/proposals',route=>route.fulfill({status:503,json:{error:'Временная ошибка'}}),{times:1});
  await decide(0,'skip',async()=>{
   await retry.waitFor();
   await visible(retry,'failed read');
   await page.setViewportSize({width:height,height:width});
   await visible(retry,'rotate on error');
   await retry.press('Enter');
   await buttons.first().waitFor();
   assert.ok(await list.evaluate(el=>document.activeElement===el),'retry focus');
   await page.keyboard.press('Tab');
   await visible(list.locator('summary').first(),'retry details');
   await page.setViewportSize({width,height});await visible(list.locator('summary').first(),'details rotate');
   await page.keyboard.press('Tab');
  });
  assert.deepEqual(await ids(),last.slice(1));
  await visible(buttons.first(),'skip');
  await decide(0,'accept');
  assert.deepEqual(await ids(),first);
  await visible(buttons.last(),'last page');
  await page.setViewportSize({width:height,height:width});
  await visible(buttons.last(),'rotate');
  await page.setViewportSize({width,height});await settle(page);
  await decide(3,'skip');
  assert.equal((await ids())[3],first[4]);
  await visible(buttons.nth(3),'middle');
  let release;
  const gate=new Promise(done=>{release=done;});
  await page.route('**/api/proposals',async route=>{await gate;await route.continue();},{times:1});
  await decide(0,'skip',async()=>{
   try{
    await page.locator('#proposal-results[aria-busy=true]').waitFor();
    await filter.focus();
   }finally{release();}
  });
  assert.ok(await filter.evaluate(el=>document.activeElement===el),'late reply stole focus');
  if(width===390){
   let finish;
   const wait=new Promise(resolve=>{finish=resolve;});
   await page.route('**/api/proposals',async route=>{await wait;await route.continue();},{times:1});
   await decide(0,'skip',async()=>{
    try{
     await page.locator('#proposal-results[aria-busy=true]').waitFor();
     assert.ok(await page.evaluate(()=>scrollY>1));
     await page.evaluate(()=>scrollTo({top:0,behavior:'instant'}));await settle(page);
    }finally{finish();}
   });
   assert.ok(await page.evaluate(()=>scrollY<=1),'late reply reset scroll');
   while(decisions<12)await decide(0,'skip');
   await visible(filter,'empty');
   await list.getByText('Нет событий на проверку').waitFor();
  }
  const remaining=12-decisions;
  const opener=page.locator('#new-proposal');
  await opener.press('Enter');
  await page.locator('#proposal-source').fill('Над перевалом виден дым');
  await page.locator('#proposal-title').fill('Дым на перевале');
  await page.keyboard.press('Escape');
  await visible(opener,'escape');
  await opener.press('Enter');
  assert.equal(await page.locator('#proposal-title').inputValue(),'Дым на перевале');
  await page.locator('#proposal-form button[type=submit]').tap();
  await waitForCount(remaining+1);
  await settle(page);
  await visible(opener,'saved');
  await page.setViewportSize({width:height,height:width});
  await visible(opener,'saved rotate');

  const added=list.locator('article').filter({hasText:'Дым на перевале'});
  await added.locator('[data-review-proposal]').press('Enter');
  await page.locator('#proposal-review').waitFor();
  await page.keyboard.press('Escape');
  await visible(added.locator('[data-review-proposal]'),'created review');
  assert.equal(store.read().revision,before.revision+decisions+1);
  await page.setViewportSize({width,height});await settle(page);
  for(const [hash,route,id] of [['quests','quests','quests-retry'],['map','places','map-retry']]){
   await page.route('**/api/'+route,request=>request.fulfill({status:503,json:{error:'Временная ошибка'}}),{times:1});
   await page.goto(origin+'/#'+hash);
   const button=page.locator('#'+id);
   await button.waitFor();
   await button.focus();
   await visible(button,'initial '+hash);
   await page.setViewportSize({width:height,height:width});
   await visible(button,'rotated '+hash);
   await button.press('Enter');
   await button.waitFor({state:'detached'});
   assert.ok(await page.evaluate(()=>document.activeElement?.matches('.section-results')),'region '+hash);
   await page.setViewportSize({width,height});await settle(page);
  }
  let rotations=0;
  const required={
   journal:['add-note','export-journal','new-proposal'],
   quests:['create-personal-quest'],
   inventory:['inventory-wallet','inventory-add-item','inventory-catalog'],
   spells:['book-add-spell']
  };
  for(const [hash,expected] of Object.entries(required)){
   await page.goto(origin+'/#'+hash);await settle(page);
   const actions=page.locator('#main .workspace-actions button[id]:visible:enabled');
   const keys=await actions.evaluateAll(els=>els.map(el=>el.id));
   for(const id of expected)assert.ok(keys.includes(id),'missing action '+id);
   for(const id of keys){
    const button=page.locator('#'+id);
    await button.evaluate(el=>{el.scrollIntoView({block:'center',behavior:'instant'});el.focus({preventScroll:true});});
    await visible(button,'before '+id);
    await page.setViewportSize({width:height,height:width});
    await visible(button,'rotated '+id);
    await page.setViewportSize({width,height});
    await visible(button,'back '+id);
    rotations+=2;
   }
  }
  console.log('rotations',rotations);
  const after=store.read();
  assert.deepEqual(after.context,before.context);
  assert.equal(after.state.hp,before.state.hp);
  assert.equal(after.state.journal.length,before.state.journal.length+1);
  assert.deepEqual(failures,[]);
  console.log(width,height,theme,decisions);
 }finally{
  await page.close();
  server.closeAllConnections();server.close();store.close();
 }
}

const engine=process.env.SKAZ_QA_ENGINE?{executablePath:process.env.SKAZ_QA_ENGINE}:{channel:'msedge'};
for(const size of [24,0]){
 const browser=await chromium.launch({...engine,ignoreDefaultArgs:['--hide-scrollbars'],args:size?['--blink-settings=minimumFontSize=24']:[]});
 try{for(const profile of profiles)await verify(browser,...profile);}
 finally{await browser.close();}
}
