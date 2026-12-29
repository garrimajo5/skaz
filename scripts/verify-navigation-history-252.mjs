import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';

const [pkg,mode]=process.argv.slice(2);
if(!pkg||mode&&!['--large-type','--held-reply','--book','--book-large','--book-undo'].includes(mode))throw Error('Usage: node scripts/verify-navigation-history-252.mjs PLAYWRIGHT_PACKAGE [--large-type|--held-reply|--book|--book-large|--book-undo]');
const {chromium}=createRequire(resolve(pkg))('playwright');
const origin='http://127.0.0.1:4337';
const workspace=async()=>await (await fetch(origin+'/api/workspace')).json();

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

async function bookBack(browser){
 const fixture=createQuickAccessFixture({campaignPeople:true});
 try{
  await new Promise((ok,fail)=>fixture.server.once('error',fail).listen(4337,'127.0.0.1',ok));
  const before=await workspace();
  for(const [width,height,theme] of [[320,568,'polar'],[568,320,'atlas'],[390,844,'coal'],[744,1133,'atlas'],[1133,744,'polar']]){
   const p=await browser.newPage({viewport:{width,height},hasTouch:true});
   try{
    p.setDefaultTimeout(5000);
    await p.addInitScript(t=>localStorage.setItem('skaz-theme',t),theme);
    await p.goto(origin+'/#spells');
    await p.locator('#sync-status[data-state=ready]').waitFor();
    const link=p.locator('.book-cast-link'),input=p.locator('#personal-spell-search input');
    const cards=p.locator('#personal-spell-results [data-personal-spell]');
    await cards.nth(5).waitFor();
    await p.locator('.book-filters summary').press('Enter');
    await input.fill('shield');
    await input.press('Enter');
    await cards.first().filter({hasText:'Щит'}).waitFor();
    const results=()=>cards.evaluateAll(items=>items.map(item=>item.dataset.personalSpell));
    const expected=await results();
    for(const [keyboard,rotate] of [[true,false],[true,true],[false,true]]){
     await p.setViewportSize({width,height});await settle(p);
     await link.focus();await settle(p);
     const y=await p.evaluate(()=>scrollY);
     if(keyboard)await link.press('Enter');else await link.tap();
     await p.locator('body[data-page=play]').waitFor();
     const spend=!keyboard&&width===320;
     if(spend){
      assert.equal((await workspace()).revision,before.revision);
      const slot=p.locator('#quick-resource-list button[data-resource=slot1][data-delta="-1"]').last();
      const [reply]=await Promise.all([p.waitForResponse(origin+'/api/resources/change'),slot.press('Enter')]);
      assert.ok(reply.ok());
      await p.locator('#sync-status[data-state=ready]').waitFor();
     }
     if(rotate)await p.setViewportSize({width:height,height:width});
     await settle(p);
     await p.goBack();await check(p,'spells');
     await cards.first().waitFor();
     assert.equal(await input.inputValue(),'shield');
     assert.deepEqual(await results(),expected);
     if(!rotate)assert.equal(await p.evaluate(()=>scrollY),y);
     if(spend){
      await p.locator('#magic-slot-balances button[data-resource=slot1][data-delta="-1"]').nth(1).waitFor();
      assert.equal(await p.locator('#magic-slot-balances button[data-resource=slot1][data-delta="-1"]').count(),2);
     }
     const visible=await link.evaluate(el=>{
      const r=el.getBoundingClientRect();
      return [2,r.height/2,r.height-2].every(dy=>el.contains(document.elementFromPoint(r.left+r.width/2,r.top+dy)));
     });
     assert.ok(visible,JSON.stringify({width,height,keyboard,rotate,rect:await link.boundingBox()}));
    }
    console.log('book history',width,height,theme,'OK');
   }finally{await p.close()}
  }
  assert.equal((await workspace()).revision,before.revision+1);
 }finally{if(fixture.server.listening)await fixture.stop()}
}

async function bookUndo(browser,width,height,theme){
 const game=createQuickAccessFixture({campaignPeople:true});
 let p,release;
 try{
  await new Promise((ok,fail)=>game.server.once('error',fail).listen(4337,'127.0.0.1',ok));
  p=await browser.newPage({viewport:{width,height},hasTouch:true});
  p.setDefaultTimeout(5000);
  await p.addInitScript(t=>localStorage.setItem('skaz-theme',t),theme);
  await p.route('**/*',r=>r.request().resourceType()==='font'?r.abort():r.continue());
  await p.goto(origin+'/#spells');
  const ready=p.locator('#sync-status[data-state=ready]');
  await ready.waitFor();
  const slots=p.locator('#magic-slot-balances button[data-resource=slot1][data-delta="-1"]');
  const card=p.locator('#personal-spell-results [data-personal-spell]').first();
  await card.waitFor();
  assert.equal(await slots.count(),3);
  const initial=await workspace();
  await p.locator('.book-filters summary').press('Enter');
  const input=p.locator('#personal-spell-search input');
  await input.fill('shield');await input.press('Enter');
  await card.filter({hasText:'Щит'}).waitFor();
  await p.locator('.book-cast-link').press('Enter');
  const url=origin+'/api/resources/change';
  const gate=new Promise(resolve=>{release=resolve});
  await p.route(url,async r=>{
   const response=await r.fetch();
   await gate;
   await r.fulfill({response});
  },{times:1});
  await Promise.all([p.waitForRequest(url),p.locator('#quick-resource-list button[data-resource=slot1][data-delta="-1"]').last().press('Enter')]);
  await p.setViewportSize({width:height,height:width});
  await p.goBack();await check(p,'spells');
  for(let i=0;i<60&&!await card.evaluate(e=>document.activeElement===e);i++)await p.keyboard.press('Tab');
  await settle(p);
  const position=()=>card.evaluate(e=>[scrollY,e.getBoundingClientRect().top,document.activeElement===e]);
  const reading=await position();
  assert.ok(reading[2]);
  const undo=p.locator('#toast.show #undo');
  const verify=async()=>{
   assert.deepEqual(await position(),reading);
   assert.ok(await undo.evaluate(b=>{
    const r=b.getBoundingClientRect();
    return b.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
   }));
   const covered=await card.evaluate(e=>{
    const toast=document.querySelector('#toast').getBoundingClientRect();
    const range=document.createRange(),nodes=document.createTreeWalker(e,NodeFilter.SHOW_TEXT);
    while(nodes.nextNode()){
     range.selectNodeContents(nodes.currentNode);
     for(const r of range.getClientRects()){
      if(r.width&&r.height&&r.left<toast.right&&r.right>toast.left&&r.top<toast.bottom&&r.bottom>toast.top)return nodes.currentNode.textContent;
     }
    }
    return null;
   });
   assert.equal(covered,null,'receipt over '+covered);
  };
  await verify();
  release();await ready.waitFor();await settle(p);
  await verify();
  assert.equal(await slots.count(),2);
  await undo.tap();await ready.waitFor();await slots.nth(2).waitFor();
  assert.equal(await slots.count(),3);
  assert.equal((await workspace()).revision,initial.revision+2);
  assert.equal(await input.inputValue(),'shield');
  console.log('book undo',width,height,theme,'OK');
 }finally{
  release?.();
  await p?.close();
  if(game.server.listening)await game.stop();
 }
}

async function fallback(browser){
 const fixture=createQuickAccessFixture({campaignPeople:false});
 try{
  await new Promise((ok,fail)=>fixture.server.once('error',fail).listen(4337,'127.0.0.1',ok));
  for(const [width,height,theme] of [[320,568,'polar'],[744,1133,'atlas'],[1180,820,'coal'],[1512,982,'polar']]){
   const p=await browser.newPage({viewport:{width,height},hasTouch:true});
   try{
    p.setDefaultTimeout(5000);
    await p.addInitScript(t=>localStorage.setItem('skaz-theme',t),theme);
    await p.goto(origin+'/#play');
    await p.locator('#sync-status[data-state=ready]').waitFor();
    const before=await workspace();
    for(const destination of ['campaign','unavailable']){
     await p.locator('.play-character-checks summary').press('Enter');
     await p.locator('#play-checks').press('Enter');
     await p.locator('#dialog[open]').waitFor();
     await p.evaluate(name=>{location.hash=name},destination);
     await p.locator('#dialog').waitFor({state:'hidden'});
     await check(p,'hero');
     await p.goBack();
     await check(p,'play');
     await p.goForward();
     await check(p,'hero');
     await p.goBack();
     await check(p,'play');
    }
    assert.equal((await workspace()).revision,before.revision);
    console.log('fallback',width,height,theme,'OK');
   }finally{await p.close()}
  }
 }finally{if(fixture.server.listening)await fixture.stop()}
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

async function games(browser){
 const tabs=await browser.newContext({viewport:wide,hasTouch:true});
 try{
  const reader=await tabs.newPage();
  const other=await tabs.newPage();
  const view=async tab=>{
   tab.setDefaultTimeout(5000);
   const loaded=tab.waitForRequest(r=>r.url().startsWith(origin+'/api/workspace'));
   await tab.goto(origin+'/#spells');
   await tab.locator('#sync-status[data-state=ready]').waitFor();
   const id=(await loaded).headers()['x-skaz-view'];
   assert.ok(id);
   return async()=>await (await fetch(origin+'/api/workspace',{headers:{'X-Skaz-View':id}})).json();
  };
  const current=await view(reader);
  const adjacent=await view(other);
  const change=async tab=>{
   await tab.bringToFront();
   await tab.locator('#session-menu-trigger').tap();
   await tab.locator('#campaign-settings').tap();
   const switched=tab.waitForResponse(origin+'/api/context/select');
   await tab.locator('[data-select-character]:enabled').tap();
   const response=await switched;
   assert.ok(response.ok());
   await tab.locator('#dialog').waitFor({state:'hidden'});
   await tab.locator('#sync-status[data-status=ready]').waitFor({state:'attached'});
   await settle(tab);
   return (await response.json()).context;
  };
  await reader.bringToFront();
  const start=(await current()).context;
  assert.deepEqual((await adjacent()).context,start);
  await reader.locator('.book-cast-link').tap();
  await reader.locator('body[data-page=play]').waitFor();
  await reader.locator('.sidebar nav [data-campaign-people-shortcut]').tap();
  await reader.locator('#campaign-query').fill('Найти маяк');
  await reader.goBack();await check(reader,'spells');
  const second=await change(other);
  assert.notEqual(second.campaignId,start.campaignId);
  assert.deepEqual((await adjacent()).context,second);
  assert.deepEqual((await current()).context,start);
  await reader.bringToFront();
  await reader.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
  await reader.locator('#sync-status[data-status=stale]').waitFor({state:'attached'});
  await reader.locator('#session-menu-trigger').tap();
  await reader.locator('#sync-refresh').tap();
  await reader.locator('#sync-status[data-status=ready]').waitFor({state:'attached'});
  await reader.goForward();await check(reader,'campaign','people');
  await reader.goBack();await settle(reader);
  assert.deepEqual(await change(reader),second);
  const after=await current();
  assert.deepEqual(after.context,second);
  const length=await reader.evaluate(()=>history.length);
  await reader.setViewportSize({width:390,height:844});await settle(reader);
  await reader.goForward();await check(reader,'campaign','overview');
  await reader.setViewportSize(wide);await check(reader,'campaign','overview');
  assert.equal(await reader.evaluate(()=>history.length),length);
  const entry=await reader.evaluate(()=>JSON.stringify(history.state));
  for(const token of ['Найти маяк',...Object.values(start),...Object.values(second)])assert.ok(!entry.includes(token));
  assert.deepEqual(await current(),after);
  console.log('separate views, refresh and campaign switch OK');
 }finally{await tabs.close()}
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

async function pending(browser,width,height,theme,keyboard){
 const game=createQuickAccessFixture({campaignPeople:true});
 let p;
 try{
  await new Promise((ok,fail)=>game.server.once('error',fail).listen(4337,'127.0.0.1',ok));
  p=await browser.newPage({viewport:{width,height},hasTouch:true});
  p.setDefaultTimeout(5000);
  await p.addInitScript(value=>localStorage.setItem('skaz-theme',value),theme);
  const el=selector=>p.locator(selector);
  const ready=async()=>{await el('#sync-status[data-state=ready]').waitFor();await settle(p)};
  const press=async target=>keyboard?target.press('Enter'):target.tap();
  const write=async target=>{
   const [response]=await Promise.all([p.waitForResponse(origin+'/api/resources/change'),target.press('Enter')]);
   assert.equal(response.status(),200);
   await ready();
  };
  await p.goto(origin+'/#spells');
  await ready();
  await press(el('.book-cast-link'));
  await el('body[data-page=play]').waitFor();
  await press(el('#play-battle-toggle'));
  await write(el('[data-play-cast="srd51:2014:spell:detect-magic"]'));
  const damage=async()=>{
   await press(el('#workspace-health'));
   const hp=el('#hp-value');
   await hp.fill('3');
   await write(hp);
  };
  await damage();
  const before=await workspace();
  assert.equal(before.state.concentrationChecks.length,1);
  const fold=el('.concentration-fold');
  await press(fold);
  const reachable=button=>{
    const r=button.getBoundingClientRect();
    // Edge reports 43.9999847 for a 44px button inside a translated toast at 640×360.
    const meetsMinimum=(actual,layout)=>actual>=44||(layout>=44&&actual>=44-0.001);
    return meetsMinimum(r.width,button.offsetWidth)&&meetsMinimum(r.height,button.offsetHeight)&&
     button.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
   };
  const clear=async route=>{
   assert.equal(await fold.count(),1);
   assert.equal(await el('.concentration-question').getAttribute('data-check-id'),before.state.concentrationChecks[0].id);
   assert.ok(await fold.evaluate(reachable),'cannot reach check on '+route);
   const undo=el('#toast.show #undo');
   assert.equal(await undo.count(),1,'missing damage undo on '+route);
   assert.ok(await undo.evaluate(reachable),'cannot undo damage on '+route+' at '+width);
   const covered=await p.evaluate(()=>{
    const list=document.querySelectorAll('.concentration-fold,[data-concentration-answer],#undo,#session-menu-trigger,.hero-toolbar button,.book-cast-link');
    return Array.from(list).filter(button=>{
     const r=button.getBoundingClientRect();
     const x=r.left+r.width/2,y=r.top+r.height/2;
     if(!r.width||!r.height||x<0||x>=document.documentElement.clientWidth||y<0||y>=innerHeight)return false;
     const hit=document.elementFromPoint(x,y);
     return !button.contains(hit)&&hit?.closest('#toast,.concentration-question');
    }).map(b=>b.id||b.className||b.textContent);
   });
   assert.deepEqual(covered,[],route+' '+width+' '+JSON.stringify(covered));
  };
  const verify=async route=>{
   await check(p,route);
   assert.equal(await fold.getAttribute('aria-expanded'),'false',route+' reopened the check');
   await clear(route);
  };
  const jump=async route=>{
   await press(p.locator(rail).locator('[data-page='+route+']'));
   await verify(route);
  };
  await settle(p);
  await clear('play before navigation');
  await jump('library');
  await p.goBack();await verify('spells');
  await p.goForward();await verify('library');
  if(width===844){
   await fold.focus();
   for(const [w,h] of [[820,1180],[1180,820],[1512,982]]){
    await p.setViewportSize({width:w,height:h});
    await settle(p);
    for(const selector of ['#toast.show #undo','[data-concentration-answer=pass]','[data-concentration-answer=fail]']){
     assert.ok(await el(selector).evaluate(reachable),'covered '+selector+' at '+w);
    }
   }
   await p.setViewportSize({width,height});
   await settle(p);
   await press(fold);
  }
  for(const page of ['inventory','quests','journal','campaign']){
   await jump(page);
   if(!keyboard||page==='quests'||width!==915&&page!=='campaign')continue;
   const control=el({inventory:'#inventory-catalog',journal:'#export-journal',campaign:'.campaign-sections [data-target=journal]'}[page]);
   await p.evaluate(()=>scrollBy(0,200));
   await press(fold);
   await control.focus();
   await p.keyboard.press('Shift+Tab');
   await p.keyboard.press('Tab');
   await settle(p);
   assert.ok(await control.evaluate(button=>{
    const r=button.getBoundingClientRect();
    const undo=document.querySelector('#toast.show #undo')?.getBoundingClientRect();
    const clear=!undo||r.left>=undo.right||r.right<=undo.left||r.top>=undo.bottom||r.bottom<=undo.top;
    return clear&&button===document.activeElement&&button.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
   }),'hidden keyboard focus on '+page);
   assert.equal(await fold.getAttribute('aria-expanded'),'true');
   await press(fold);
  }
  await jump('hero');
  await fold.focus();
  await p.setViewportSize({width:height,height:width});
  await p.waitForFunction(()=>document.activeElement?.matches('.concentration-copy'));
  await settle(p);
  assert.equal(await fold.getAttribute('aria-expanded'),'true');
  await p.setViewportSize({width,height});
  await settle(p);
  assert.equal(await fold.getAttribute('aria-expanded'),'true');
  await clear('hero after rotation');
  await p.evaluate(()=>scrollBy(0,200));
  await settle(p);
  assert.ok(await el('.hero-toolbar').evaluate(bar=>
   bar.getBoundingClientRect().top>=document.querySelector('.concentration-question').getBoundingClientRect().bottom
  ),'sheet toolbar behind expanded check');
  await clear('hero after scrolling');
  await press(fold);
  await jump('spells');
  await jump('play');
  const current=await workspace();
  assert.equal(current.revision,before.revision);
  assert.deepEqual(current.state.concentrationChecks,before.state.concentrationChecks);
  await press(fold);
  await write(el('[data-concentration-answer=pass]'));
  await damage();
  assert.equal(await fold.getAttribute('aria-expanded'),'true');
  assert.notEqual(await el('.concentration-question').getAttribute('data-check-id'),before.state.concentrationChecks[0].id);
  const second=await workspace();
  assert.equal(second.state.hp,12);
  await press(fold);
  const destination=keyboard?'hero':'library';
  await press(p.locator(rail).locator('[data-page='+destination+']'));
  await check(p,destination);
  assert.equal(await fold.getAttribute('aria-expanded'),'false');
  const [reply]=await Promise.all([
   p.waitForResponse(origin+'/api/resources/change'),press(el('#toast.show #undo'))
  ]);
  assert.equal(reply.status(),200);
  await ready();
  assert.equal(await fold.count(),0);
  await p.reload();
  await ready();
  const saved=await workspace();
  assert.equal(saved.revision,second.revision+1);
  assert.equal(saved.state.hp,15);
  assert.equal(saved.state.concentration,before.state.concentration);
  assert.deepEqual(saved.state.concentrationChecks,[]);
  assert.deepEqual(saved.state.slots,before.state.slots);
  assert.equal(await fold.count(),0);
  console.log('pending',width,height,theme,keyboard?'keyboard':'touch','OK');
 }finally{await p?.close();if(game.server.listening)await game.stop()}
}

async function heldReply(browser,width,height,theme,vertical,cancel){
 const game=createQuickAccessFixture({campaignPeople:true});
 let p,release;
 try{
  await new Promise((ok,fail)=>game.server.once('error',fail).listen(4337,'127.0.0.1',ok));
  p=await browser.newPage({viewport:{width,height}});
  p.setDefaultTimeout(5000);
  await p.addInitScript(value=>localStorage.setItem('skaz-theme',value),theme);
  if(vertical){
   const session=await p.context().newCDPSession(p);
   await session.send('Emulation.setSafeAreaInsetsOverride',{insets:{left:44,right:0,top:32,bottom:24}});
  }
  await p.goto(origin+'/#play');
  const ready=p.locator('#sync-status[data-state=ready]');
  await ready.waitFor();
  await p.evaluate(()=>document.fonts.ready);
  const target=p.locator(rail).locator('button[data-page=library]');
  const start=await workspace();
  const url=origin+'/api/resources/change';
  let posts=0;
  const gate=new Promise(resolve=>{release=resolve});
  await p.route(url,async route=>{
   posts++;
   const response=await route.fetch();
   await gate;
   await route.fulfill({response});
  });
  const request=p.waitForRequest(url);
  await p.locator('button[data-resource=slot1][data-delta="-1"]').last().press('Enter');
  await request;
  // Only the edge of the destination is visible. Do not auto-scroll it with locator.click().
  await target.evaluate((button,v)=>{
   const bar=button.closest('nav');
   if(v)bar.scrollTop=0;
   else bar.scrollLeft=bar.scrollWidth-bar.clientWidth-(button.offsetWidth-24);
  },vertical);
  await settle(p);
  const position=()=>target.evaluate((button,v)=>{
   const bar=button.closest('nav'),r=bar.getBoundingClientRect(),b=button.getBoundingClientRect();
   const edge=v?r.top+bar.clientTop+bar.clientHeight:r.left+bar.clientLeft+bar.clientWidth;
   return {x:v?b.left+b.width/2:(b.left+edge)/2,y:v?(b.top+edge)/2:b.top+b.height/2,
    origin:v?b.top:b.left,partial:v?b.top<edge&&edge<b.bottom:b.left<edge&&edge<b.right};
  },vertical);
  const before=await position();
  assert.ok(before.partial);
  await p.mouse.move(before.x,before.y);
  await p.mouse.down();
  await settle(p);
  assert.deepEqual(await position(),before);
  const response=p.waitForResponse(url);
  release();
  assert.equal((await response).status(),200);
  await ready.waitFor();
  await settle(p);
  assert.deepEqual(await position(),before);
  if(cancel)await p.mouse.move(width/2,80,{steps:5});
  await p.mouse.up();
  await settle(p);
  if(cancel){
   assert.equal(await p.locator('body').getAttribute('data-page'),'play');
   assert.deepEqual(await position(),before);
   await p.keyboard.press('Shift+Tab');
   await p.keyboard.press('Tab');
   assert.ok(await target.evaluate(el=>el===document.activeElement));
   await p.keyboard.press('Enter');
  }
  await check(p,'library');
  const end=await workspace();
  assert.equal(posts,1);
  assert.equal(end.state.slots[1],start.state.slots[1]-1);
  console.log('held reply',theme,width,height,cancel?'cancel and keyboard':'click','OK');
 }finally{
  release?.();
  await p?.close();
  if(game.server.listening)await game.stop();
 }
}

async function heldIcon(browser,width,height,theme,target='spells'){
 const page=await browser.newPage({viewport:{width,height},isMobile:true,hasTouch:true,deviceScaleFactor:2});
 try{
  page.setDefaultTimeout(5000);
  await page.addInitScript(t=>localStorage.setItem('skaz-theme',t),theme);
  const cdp=await page.context().newCDPSession(page);
  const before=await workspace();
  await page.goto(origin+'/#inventory');
  await page.locator('#sync-status[data-state=ready]').waitFor();
  await page.goto(origin+'/#play');
  await page.locator('#play-summons').waitFor();
  await page.evaluate(()=>document.fonts.ready);
  const nav=page.locator(rail);
  const button=nav.locator(target==='people'?'[data-campaign-people-shortcut]':'[data-page='+target+']');
  await button.scrollIntoViewIfNeeded();await settle(page);
  const point=await button.locator('[data-ui-icon]').evaluate(el=>{
   const r=el.getBoundingClientRect();
   return {x:r.x+r.width/2,y:r.y+r.height/2};
  });
  const hit=()=>button.evaluate((el,p)=>el.contains(document.elementFromPoint(p.x,p.y)),point);
  const inventoryVisible=()=>nav.locator('[data-page=inventory]').evaluate(el=>{
   const r=el.getBoundingClientRect(),dock=el.closest('nav').getBoundingClientRect();
   return r.left>=dock.left-1&&r.right<=dock.right+1;
  });
  const mustPan=target==='campaign'&&!await inventoryVisible();
  assert.ok(await hit());
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});
  await page.goBack();await page.waitForURL('**/#inventory');await settle(page);
  // On narrow docks Back must reveal Inventory even if this moves a different icon under the finger.
  if(mustPan){
   assert.ok(await inventoryVisible(),'Back must reveal the inventory tab');
   const underFinger=await page.evaluate(p=>document.elementFromPoint(p.x,p.y)?.closest('.bottomnav button')?.dataset.page,point);
   assert.ok(underFinger&&underFinger!==target,'expected a neighbouring tab after panning');
   console.log('after pan',width,target,'→',underFinger);
  }
  else assert.ok(await hit(),'the same icon must still be under the finger');
  await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  await settle(page);
  assert.equal(new URL(page.url()).hash,'#inventory');
  assert.equal(await nav.locator('[data-page=inventory]').getAttribute('aria-current'),'page');
  await page.goForward();await page.waitForURL('**/#play');await settle(page);
  await button.tap();
  if(target==='campaign'){
   await page.locator('.campaign-overview').waitFor();
   await settle(page);
   assert.equal(await button.getAttribute('aria-current'),'page');
   // Tap the actual screen coordinates. Locator.tap would reveal a covered button.
   const point=await page.locator('.campaign-sections [data-target=people]').evaluate(el=>{
    const r=el.getBoundingClientRect();
    return {x:r.left+r.width/2,y:r.top+r.height/2};
   });
   await page.touchscreen.tap(point.x,point.y);
   await page.locator('.campaign-sections [data-target=people][aria-current=page]').waitFor();
   await page.setViewportSize({width:height,height:width});
   await settle(page);
   await page.locator('[data-campaign-action=return-game]:visible').tap();
   await page.waitForURL('**/#play');
   await page.locator('#play-summons').waitFor();
   assert.equal(await nav.locator('[data-page=play]').getAttribute('aria-current'),'page');
  }else if(target==='people')await page.locator('.campaign-sections [data-target=people][aria-current=page]').waitFor();
  else await page.waitForURL('**/#spells');
  if(target!=='campaign')assert.equal(await button.getAttribute('aria-current'),'page');
  assert.equal((await workspace()).revision,before.revision);
  console.log('interrupted icon',width,theme,target,'OK');
 }finally{await page.close()}
}

async function heldSuite(browser){
 for(const [w,h,t,v] of [[568,320,'polar',false],[1366,600,'coal',true],[390,844,'atlas',false]]){
  for(const cancel of [false,true])await heldReply(browser,w,h,t,v,cancel);
 }
}

async function pendingSuite(browser){
 for(const [w,h,t] of [[520,300,'atlas'],[540,300,'coal'],[568,320,'polar'],[640,360,'coal'],[740,320,'atlas'],[844,390,'polar'],[915,412,'coal']]){
  for(const keyboard of [false,true])await pending(browser,w,h,t,keyboard);
 }
}


const browser=await chromium.launch({channel:'msedge',args:mode&&mode!=='--book'?['--blink-settings=minimumFontSize=24']:[],ignoreDefaultArgs:['--hide-scrollbars']});
try{
 const book=mode?.startsWith('--book');
 if(mode==='--book-undo'){
  for(const size of [[320,568,'atlas'],[568,320,'atlas'],[390,844,'coal'],[744,1133,'polar']])await bookUndo(browser,...size);
 }else if(book)await bookBack(browser);
 else if(mode==='--held-reply')await heldSuite(browser);
 else await pendingSuite(browser);
 if(!book&&mode!=='--held-reply'&&process.env.SKAZ_QA_PENDING_NAV!=='1'){
  await fallback(browser);
  const fixture=createQuickAccessFixture({campaignPeople:true,lastSlot:true});
  try{
   await new Promise((ok,fail)=>fixture.server.once('error',fail).listen(4337,'127.0.0.1',ok));
   for(const args of [[390,844,'polar'],[744,1133,'atlas'],[1180,820,'coal'],[1512,982,'polar','people']])await heldIcon(browser,...args);
   for(const [w,h,t] of [[320,568,'polar'],[568,320,'atlas'],[700,212,'coal'],[844,390,'polar']]){
    await heldIcon(browser,w,h,t,'campaign');
   }
   await branches(browser);
   for(const [w,h,t] of [[390,844,'polar'],[320,568,'coal'],[820,1180,'atlas'],[1180,820,'polar'],[700,320,'atlas'],[1512,982,'coal']]){
    for(const keyboard of [false,true])await route(browser,w,h,t,keyboard);
   }
   await games(browser);
  }finally{if(fixture.server.listening)await fixture.stop();}
 }
}finally{await browser.close()}
