import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';

const [pkg,...flags]=process.argv.slice(2);
if(!pkg||flags.some(f=>!['--large-type','--reload'].includes(f)))throw Error('Usage: node scripts/verify-spellbook-switch-252.mjs PLAYWRIGHT_PACKAGE_JSON [--large-type] [--reload]');
const {chromium}=createRequire(resolve(pkg))('playwright');
const origin='http://127.0.0.1:4337';
const endpoint=origin+'/api/context/select';
const frame=page=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
const ids=names=>names.map(name=>'srd51:2014:spell:'+name).sort();

async function check(browser,theme,lost){
 const fixture=createQuickAccessFixture({secondBook:{name:'Лира',spells:['hellish-rebuke','light']}});
 const page=await browser.newPage({hasTouch:true,viewport:{width:320,height:568}});
 page.setDefaultTimeout(6000);
 const writes=[];
 try{
  await new Promise((ok,fail)=>fixture.server.once('error',fail).listen(4337,'127.0.0.1',ok));
  await page.addInitScript(t=>localStorage.setItem('skaz-theme',t),theme);
  await page.goto(origin+'/#play');
  const ready=page.locator('#sync-status[data-state=ready]');
  await ready.waitFor();
  const menu=page.locator('#session-menu-trigger');
  const hero=page.locator('.play-hero-name strong').first();
  const reaction=page.locator('[data-play-spell-scope=reaction]');
  const feedback=page.locator('.play-spells [role=status]');
  const rows=page.locator('[data-play-read=spell]');
  const checkBook=async(name,expected,message)=>{
   await frame(page);
   assert.equal(await hero.innerText(),name);
   assert.equal(await reaction.getAttribute('aria-pressed'),'true');
   assert.deepEqual(await rows.evaluateAll(rr=>rr.map(e=>e.dataset.id).sort()),ids(expected));
   assert.equal(await feedback.textContent(),message);
   const current=page.locator('nav:visible [aria-current=page]:visible');
   assert.equal(await current.getAttribute('data-page'),'play');
   assert.ok(await current.evaluate(el=>{
    const r=el.getBoundingClientRect();
    return r.left>=0&&r.right<=document.documentElement.clientWidth+1&&r.height>=44;
   }));
  };
  await reaction.press('Enter');
  const firstName=await hero.innerText();
  const firstBook=()=>checkBook(firstName,['shield','counterspell'],'Реакция. Показано заклинаний: 2');
  await firstBook();
  const watchBook=()=>page.evaluate(()=>{
   window.staleFrames=[];
   const observer=new MutationObserver(()=>{
    const name=document.querySelector('.play-hero-name strong')?.textContent;
    const cards=[...document.querySelectorAll('[data-play-read=spell]')];
    const message=document.querySelector('.play-spells [role=status]')?.textContent;
    const reactions=document.querySelector('[data-play-spell-scope=reaction]')?.getAttribute('aria-pressed')==='true';
    const wrongBook=cards.some(b=>!b.dataset.id.endsWith(':hellish-rebuke')&&(reactions||!b.dataset.id.endsWith(':light')));
    if(name==='Лира'&&(wrongBook||(reactions&&message?.endsWith(': 2'))))window.staleFrames.push(name);
   });
   observer.observe(document.querySelector('main'),{subtree:true,childList:true,characterData:true});
  });
  await watchBook();
  const choose=async name=>{
   await menu.press('Enter');
   await page.locator('#campaign-settings').press('Enter');
   await page.locator('[data-select-character]:enabled').filter({hasText:name}).press('Enter');
  };
  page.on('request',req=>{if(req.url()===endpoint)writes.push(req.postDataJSON())});
  await page.route(endpoint,async route=>{
   if(lost){
    const response=await route.fetch();
    assert.equal(response.status(),200);
    await response.dispose();
    await route.abort('failed');
   }else await route.fulfill({status:503,json:{error:'Временная ошибка'}});
  },{times:1});
  await choose('Лира');
  await page.locator('#sync-status[data-state=problem]').waitFor();
  const notice=page.locator('#toast');
  assert.equal(await notice.innerText(),'Выбор не подтверждён. В меню СКАЗ нажми «Повторить выбор».');
  assert.ok(await notice.isVisible());
  await firstBook();
  const reload=flags.includes('--reload');
  const secondBook=()=>checkBook('Лира',['hellish-rebuke'],'Реакция. Показано заклинаний: 1');
  const pendingBook=async()=>{
   if(!reload)return firstBook();
   assert.equal(await hero.innerText(),lost?'Лира':firstName);
   assert.equal(await rows.count(),0);
   assert.equal(await page.locator('#play-retry').count(),0);
  };
  if(reload){
   await page.reload();
   await page.locator('#sync-status[data-status=pending]').waitFor();
   const open=page.getByRole('button',{name:'Открыть меню СКАЗ',exact:true});
   await open.waitFor();
   assert.ok(await open.evaluate(b=>b.offsetHeight>=44&&b.getBoundingClientRect().right<=document.documentElement.clientWidth));
   await pendingBook();
   await watchBook();
   if(lost)await open.tap();else await open.press('Enter');
   await frame(page);
   assert.equal(await page.evaluate(()=>document.activeElement.id),'sync-retry');
   assert.equal(writes.length,1);
  }else await menu.press('Enter');
  const retry=page.getByRole('button',{name:'Повторить выбор',exact:true});
  await retry.waitFor();
  assert.match(await page.locator('#picker-hint').textContent(),/Повторить выбор/);
  const position=async()=>{
   await frame(page);
   return retry.evaluate(b=>{
    const {x,y,width,height}=b.getBoundingClientRect();
    return {x,y,width,height,focused:b===document.activeElement,
     visible:b.contains(document.elementFromPoint(x+width/2,y+height/2))};
   });
  };
  if(!reload)await retry.focus();
  const before=await position();
  assert.ok(before.focused&&before.visible,JSON.stringify(before));
  const gate=Promise.withResolvers();
  await page.route(endpoint,async route=>{await gate.promise;await route.continue()},{times:1});
  try{
   const sent=page.waitForRequest(endpoint);
   if(lost)await retry.tap();else await retry.press('Enter');
   await sent;
   assert.equal(await retry.getAttribute('aria-disabled'),'true');
   assert.deepEqual(await position(),before);
   await page.keyboard.press('Enter');
   await frame(page);
   assert.equal(writes.length,2,'a second press submitted the same choice again');
   await page.setViewportSize({width:744,height:1133});
   await pendingBook();
   if(lost){
    for(let i=0;i<3;i++)await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(()=>document.activeElement.id),'session-settings');
   }
  }finally{gate.resolve()}
  await ready.waitFor();
  if(!reload)await checkBook('Лира',['hellish-rebuke'],'');
  assert.equal(writes.length,2);
  assert.deepEqual(writes[1],writes[0]);
  assert.ok(writes[0].mutationId);
  assert.deepEqual(await page.evaluate(()=>window.staleFrames),[]);
  assert.equal(await page.locator('#session-menu').evaluate(el=>el.open),lost);
  assert.equal(await page.evaluate(()=>document.activeElement.id),lost?'session-settings':'session-menu-trigger');
  if(lost)await page.keyboard.press('Escape');
  await reaction.press('Enter');
  await page.setViewportSize({width:1133,height:744});
  await secondBook();
  assert.deepEqual(await page.evaluate(()=>window.staleFrames),[]);
  if(reload){
   await page.reload();
   await ready.waitFor();
   await reaction.press('Enter');
   await secondBook();
   assert.equal(await page.locator('#sync-retry').count(),0);
   assert.equal(writes.length,2);
  }
  const checks=page.locator('.play-character-checks');
  await checks.locator('summary').press('Enter');
  assert.equal(await checks.evaluate(d=>d.open),true);
  const done=page.waitForResponse(endpoint);
  await choose(firstName);
  assert.ok((await done).ok());
  await ready.waitFor();
  await checkBook(firstName,['shield','counterspell'],'');
  assert.equal(await checks.evaluate(d=>d.open),false,'a different hero inherited the open checks');
  assert.equal(writes.length,3);
  assert.notEqual(writes[2].mutationId,writes[0].mutationId);
  if(reload){
   await page.route(endpoint,route=>route.fulfill({status:503,json:{error:'Временная ошибка'}}),{times:1});
   await choose('Лира');
   await page.locator('#sync-status[data-status=pending]').waitFor();
   await page.reload();
   await page.locator('#play-selection-menu').press('Enter');
  }
  await page.route(endpoint,route=>route.fulfill({status:403,json:{error:'Нет доступа'}}),{times:1});
  if(reload)await retry.press('Enter');else await choose('Лира');
  await page.locator('#sync-status[data-status=denied]').waitFor();
  if(reload){
   assert.deepEqual(writes[4],writes[3]);
   await page.keyboard.press('Escape');
   assert.match(await page.locator('#play-content').innerText(),/Нет доступа/);
   assert.doesNotMatch(await page.locator('#play-content').innerText(),/повтори выбор/i);
   assert.equal(await page.locator('#play-selection-menu').count(),0);
  }else{
   assert.match(await notice.innerText(),/Нет доступа/);
   assert.doesNotMatch(await notice.innerText(),/Повторить выбор/);
   await menu.press('Enter');
   await checkBook(firstName,['shield','counterspell'],'');
  }
  assert.equal(await page.locator('#sync-retry').count(),0);
  assert.equal(writes.length,reload?5:4);
  if(reload){
   await page.reload();
   await page.locator('#sync-status[data-status=denied]').waitFor();
   assert.equal(await hero.innerText(),firstName);
   assert.equal(await page.locator('#play-selection-menu').count(),0);
   await menu.press('Enter');
   assert.equal(await page.locator('#sync-retry').count(),0);
   assert.equal(writes.length,5);
  }
  console.log(theme,lost?'lost':'503',reload?'reload':'direct','OK');
 }finally{
  await page.close();
  if(fixture.server.listening)await fixture.stop();
 }
}

const browser=await chromium.launch({channel:'msedge',ignoreDefaultArgs:['--hide-scrollbars'],
 args:flags.includes('--large-type')?['--blink-settings=minimumFontSize=24']:[]});
try{
 for(const theme of ['polar','coal','atlas'])for(const lost of [false,true])await check(browser,theme,lost);
}finally{await browser.close()}
