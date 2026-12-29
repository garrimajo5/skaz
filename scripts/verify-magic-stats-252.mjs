import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createQuickAccessFixture} from './quick-access-fixture.mjs';

const [pkg,...flags]=process.argv.slice(2);
if(!pkg||flags.some(f=>f!=='--large-type'))throw Error('Usage: node scripts/verify-magic-stats-252.mjs PLAYWRIGHT_PACKAGE_JSON [--large-type]');
const {chromium}=createRequire(resolve(pkg))('playwright');
const origin='http://127.0.0.1:4337';
const endpoint=origin+'/api/character-sheet';
const frame=p=>p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
async function check(browser,width,height,theme,mode,rotate=false,destination=null){
 const screen=mode.startsWith('inventory-')?'inventory':'play';
 const browse=mode.startsWith(screen+'-');
 const panel=screen==='inventory'?'#inventory-sheet-notice':'#play-selection-notice';
 const menu='#'+screen+'-selection-menu';
 const reload=mode.split('-').includes('reload');
 const outcome=browse?mode.split('-')[1]:mode;
 const reason='Ошибка записи <b>тест</b>'+(['400','422'].includes(outcome)?'Я'.repeat(96):'');
 const questTarget=mode.split('-quests-')[1];
 const quests=questTarget?[
  {title:'Северный маяк',status:'active',description:'',steps:[]},
  {title:'Старый маяк',status:'completed',description:'',steps:[]},
  {title:'Южный порт',status:'active',description:'',steps:[]}
 ]:[];
 const game=createQuickAccessFixture({quests,wizardBook:true,campaignPeople:destination==='campaign'});
 const page=await browser.newPage({viewport:{width,height},hasTouch:true});
 page.setDefaultTimeout(6000);
 const el=sel=>page.locator(sel);
 const writes=[],errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 page.on('request',req=>{if(req.url()===endpoint)writes.push(req.postDataJSON())});
 const settings=el('#edit-sheet-magic'),confirm=el('#sheet-confirm');
 const ready=el('#sync-status[data-state=ready]');
 const route=name=>el('nav:visible [data-page='+name+']:visible').first().press('Enter');
 const stats=selector=>el(selector+' .spell-stat').evaluateAll(cards=>cards.map(c=>[
  c.querySelector('strong').textContent,c.querySelector('small')?.textContent??''
 ]));
 const change=async(dc,attack)=>{
  await settings.press('Enter');
  await el('#sheet-casting').selectOption('int');
  await el('#sheet-dc').fill(dc);
  await el('#sheet-attack').fill(attack);
  await el('#sheet-form button[type=submit]').press('Enter');
  await confirm.waitFor();
 };
 const checkReturn=async()=>{
  await el('#dialog').waitFor({state:'hidden'});
  await ready.waitFor();
  await frame(page);
  assert.equal(await page.evaluate(()=>document.activeElement.id),'edit-sheet-magic');
  assert.match(await el('#toast').textContent(),/Ручной лист сохранён/);
  const hits=await el('.magic-resources .panel-title, #magic-slot-balances .spell-stat').evaluateAll(nodes=>{
   const t=document.querySelector('#toast').getBoundingClientRect();
   return nodes.filter(n=>{
    const r=n.getBoundingClientRect();
    return Math.min(t.bottom,r.bottom)-Math.max(t.top,r.top)>1&&Math.min(t.right,r.right)-Math.max(t.left,r.left)>1;
   }).map(n=>n.textContent);
  });
  assert.deepEqual(hits,[]);
 };
 try{
  await new Promise((ok,fail)=>game.server.once('error',fail).listen(4337,'127.0.0.1',ok));
  await page.addInitScript(t=>localStorage.setItem('skaz-theme',t),theme);
  if(destination&&rotate){
   await page.goto(origin+'/#'+destination);
   await ready.waitFor();
   await page.evaluate(()=>{location.hash='play'});
   await el('[data-play-read=spell]').first().waitFor();
   await el('.play-item').first().waitFor();
   await route('spells');
   await settings.waitFor();
  }else await page.goto(origin+'/#spells');
  await ready.waitFor();
  const read=async()=>await (await page.request.get(origin+'/api/workspace')).json();
  const before=await read();
  // This wizard has no slot counters. Instructions for dot buttons would be misleading.
  const balances=el('#magic-slot-balances');
  await balances.waitFor({state:'attached'});
  assert.equal(await balances.locator('.tracker-mark').count(),0);
  assert.equal(await balances.locator('.tracker-hint').isVisible(),false);
  async function checkDraft(barrier,direct,expectedWrites){
    const coverage=()=>page.waitForResponse(r=>r.url()===origin+'/api/catalog/coverage'&&r.ok());
    const opened=coverage();
    if(direct)await route('library');
    else await el('#inventory-catalog').press('Enter');
    await opened;
    const field=el('#catalog-search input[name=q]');
    const auto=page.waitForResponse(r=>{
     const url=new URL(r.url());
     return url.pathname==='/api/catalog'&&url.searchParams.get('q')==='щит и меч'&&r.ok();
    });
    await field.fill('щит и меч');
    await field.press('Shift+ArrowLeft');
    await field.press('Shift+ArrowLeft');
    const selection=()=>field.evaluate(n=>[n.value,n.selectionStart,n.selectionEnd,n.selectionDirection,document.activeElement===n]);
    const draft=['щит и меч',7,9,'backward',true];
    assert.deepEqual(await selection(),draft);
    const refreshed=coverage();
    barrier.resolve();
    await ready.waitFor();
    await refreshed;
    await auto;
    await frame(page);
    assert.deepEqual(await selection(),draft);
    await page.keyboard.insertText('агия');
    assert.equal(await field.inputValue(),'щит и магия');
    await field.fill('щит');
    const result=page.waitForResponse(r=>{
     const url=new URL(r.url());
     return url.pathname==='/api/catalog'&&url.searchParams.get('q')==='щит'&&r.ok();
    });
    await field.press('Enter');
    await result;
    assert.equal(writes.length,expectedWrites);
    assert.equal((await read()).revision,before.revision+1);
    assert.deepEqual(errors,[]);
    console.log(theme,width,height,mode,'OK');
  }
  await change('0','-2');
  const manual=[['0','изменено вручную'],['-2','изменено вручную']];
  assert.deepEqual(await stats('.sheet-review'),manual);
  const gate=Promise.withResolvers();
  let anchor;
  await page.route(endpoint,async route=>{
   await gate.promise;
   if(outcome==='lost'){
    const response=await route.fetch();
    assert.equal(response.status(),200);
    await response.dispose();
    await route.abort('failed');
   }else if(['503','403','409','400','422','429'].includes(outcome))await route.fulfill({status:Number(outcome),json:{error:reason}});
   else await route.continue();
  },{times:1});
  try{
   const sent=page.waitForRequest(endpoint);
   await confirm.press('Enter');
   await sent;
   await frame(page);
   assert.ok(await confirm.isVisible());
   assert.equal(await page.evaluate(()=>document.activeElement.id),'sheet-confirm');
   await page.keyboard.press('Enter');
   await frame(page);
   assert.equal(writes.length,1);
   if(mode==='search'||mode==='search-direct'){
    await page.keyboard.press('Escape');
    await el('#dialog').waitFor({state:'hidden'});
    if(mode==='search')await route('inventory');
    await checkDraft(gate,mode==='search-direct',1);
    return;
   }
   if(mode==='leave'||browse){
    await page.keyboard.press('Escape');
    await el('#dialog').waitFor({state:'hidden'});
    await route(screen);
    if(destination&&rotate){
     // A return to a warm play screen retains its lists during the write.
     await el('[data-play-read=spell]').first().waitFor();
    }else{
     await el(panel).waitFor();
     assert.match(await el(panel).innerText(),/Сохраняем лист персонажа/);
    }
    assert.equal(await el('#play-retry,#inventory-selection-menu,#play-selection-menu').count(),0);
   }
   if(mode==='leave'){
    const toggle=el('.play-character-checks summary');
    await toggle.press('Enter');
    await toggle.evaluate(e=>e.scrollIntoView({block:'center'}));
    await frame(page);
    if(rotate){
     [width,height]=[height,width];
     await page.setViewportSize({width,height});
     await frame(page);
     await frame(page);
     assert.ok(await toggle.evaluate(el=>{
      const r=el.getBoundingClientRect();
      return [r.top+2,r.bottom-2].every(y=>el.contains(document.elementFromPoint(r.left+r.width/2,y)));
     }),JSON.stringify({theme,width,height}));
    }
    anchor=(await toggle.boundingBox()).y;
   }
   if(mode==='leave'&&destination){
    const button=page.getByRole('button',{name:'Открыть проверки и навыки',exact:true});
    if(rotate)await button.tap();
    else await button.press('Enter');
    await el('#dialog[open]').waitFor();
    if(rotate)await page.goBack();
    else await page.evaluate(name=>{location.hash=name},destination);
    await el('#dialog').waitFor({state:'hidden'});
    const focused=()=>page.evaluate(()=>({
     page:document.body.dataset.page,
     visible:(()=>{
      const active=document.activeElement,r=active.getBoundingClientRect();
      return active.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
     })(),
     selected:document.activeElement.closest('nav [aria-current=page]')?.dataset.page,
     open:document.querySelector('#dialog').open
    }));
    const actions=()=>page.evaluate(()=>['inventory-wallet','inventory-add-item','inventory-catalog'].map(id=>{
     const r=document.getElementById(id).getBoundingClientRect();
     return [r.left,r.top+scrollY,r.width,r.height].map(Math.round);
    }));
    let positions;
    if(destination==='inventory'){
     await page.evaluate(()=>document.fonts.ready);
     assert.equal(await el('#inventory-add-item').isDisabled(),true);
     positions=await actions();
     await el('#inventory-sheet-notice').getByText(/Сохраняем лист персонажа/).waitFor();
    }
    const expected={page:destination,visible:true,selected:destination,open:false};
    await frame(page);
    assert.deepEqual(await focused(),expected);
    gate.resolve();
    await ready.waitFor();
    if(destination==='inventory')await el('#inventory-results').waitFor();
    await frame(page);
    assert.deepEqual(await focused(),expected);
    if(destination==='inventory'){
     assert.equal(await el('#inventory-add-item').isEnabled(),true);
     assert.deepEqual(await actions(),positions);
    }
    const saved=await read();
    assert.equal(writes.length,1);
    assert.equal(saved.revision,before.revision+1);
    assert.deepEqual(saved.characterSheet,{...before.characterSheet,spellcasting:{ability:'int',dcOverride:0,attackOverride:-2}});
    assert.deepEqual(errors,[]);
    console.log(theme,width,height,'skills →',destination,'OK');
    return;
   }
  }finally{gate.resolve()}
  if(browse){
   const notice=el(panel);
   if(['400','422'].includes(outcome)){
    await notice.getByText(reason,{exact:true}).waitFor();
    await frame(page);
    const gaps=await notice.evaluate(panel=>[
     document.documentElement.scrollWidth-document.documentElement.clientWidth,
     panel.scrollWidth-panel.clientWidth
    ]);
    assert.ok(gaps.every(gap=>gap<=0),JSON.stringify({theme,width,height,gaps}));
    assert.equal(await notice.locator('b').count(),0);
    if(reload)await page.reload();
    await el('#'+screen+'-review-sheet').press('Enter');
    await el('#keep-draft').waitFor();
    assert.equal(await el('#play-retry,#sync-retry,#inventory-selection-menu,#play-selection-menu').count(),0);
    assert.equal((await read()).revision,before.revision);
    assert.equal(writes.length,1);
   }else if(outcome==='403'||outcome==='409'){
    await notice.getByText(outcome==='403'?/Нет доступа к изменению листа/:/Сверь изменения/).waitFor();
    assert.equal(await el('#play-retry,#inventory-selection-menu,#play-selection-menu,[data-play-cast],[data-play-spend],#toast.show').count(),0);
    assert.equal(writes.length,1);
    assert.equal((await read()).revision,before.revision);
   }else{
    const open=el(menu);
    await open.waitFor();
    await frame(page);
    assert.equal(await el('#toast.show').count(),0);
    if(reload){
     await page.reload();
     await open.waitFor();
     assert.equal(writes.length,1);
    }
    await open.press('Enter');
    assert.equal(await page.evaluate(()=>document.activeElement.id),'sync-retry');
    const retry=el('#sync-retry'),hold=Promise.withResolvers();
    const refused=Number(mode.split(/-(?:book|item)-refused-/)[1]);
    await page.route(endpoint,async route=>{
     await hold.promise;
     if(refused)await route.fulfill({status:refused,json:{error:reason}});
     else await route.continue();
    },{times:1});
    try{
     const sent=page.waitForRequest(endpoint);
     await retry.press('Enter');
     await sent;
     await frame(page);
     assert.match(await notice.textContent(),/Сохраняем лист персонажа/);
     assert.equal(await retry.getAttribute('aria-disabled'),'true');
     await page.keyboard.press('Enter');
     await frame(page);
     assert.equal(writes.length,2);
     assert.deepEqual(writes[1],writes[0]);
     if(mode.includes('-summon-')){
      await page.keyboard.press('Escape');
      await route('library');
      await el('[data-catalog-kind=monster]').press('Enter');
      const search=el('#catalog-search input[name=q]');
      await search.fill('Полярный волк');
      await search.press('Enter');
      await el('.catalog-tile').filter({hasText:'Полярный волк'}).getByRole('button').first().press('Enter');
      const add=el('#catalog-add-summon'),stat=el('#play-summon-stat-block');
      await add.focus();
      const position=()=>add.evaluate(n=>[n===document.activeElement,n.getBoundingClientRect().top]);
      const initial=await position();
      const changed=mode.endsWith('-changed'),closed=mode.endsWith('-closed');
      const loading=Promise.withResolvers(),release=Promise.withResolvers();
      await page.route(url=>url.pathname==='/api/catalog'&&url.searchParams.get('kind')==='monster',async request=>{
       const response=await request.fetch(),json=await response.json();
       loading.resolve();
       await release.promise;
       if(changed)json.entries=json.entries.map(entry=>({...entry,text:'Изменённый статблок'}));
       await request.fulfill({response,json});
      },{times:1});
      hold.resolve();
      try{
       await ready.waitFor();
       await Promise.race([loading.promise,page.waitForTimeout(3000)]);
       assert.equal(await add.getAttribute('aria-disabled'),'true');
       await page.keyboard.press('Enter');
       assert.equal(await el('#dialog').isVisible(),true);
       assert.deepEqual(await position(),initial);
       if(closed)await page.keyboard.press('Escape');
      }finally{release.resolve()}
      await el('#catalog-results[aria-busy=false]').waitFor();
      await frame(page);
      if(closed){
       assert.equal(await el('#dialog').isVisible(),false);
      }else if(changed){
       await el('#catalog-summon-status').getByText(/Открой карточку заново/).waitFor();
       assert.ok(await add.isDisabled());
       await page.keyboard.press('Enter');
       assert.ok(await el('#dialog').isVisible());
      }else{
       assert.deepEqual(await position(),initial);
       assert.ok(await add.isEnabled());
       if(screen==='inventory')await add.tap();else await add.press('Enter');
       await stat.waitFor();
       assert.equal(await el('.play-hp-current').innerText(),'75');
       await stat.press('Enter');
       assert.match(await el('#dialog-content').innerText(),/Полярный волк/);
      }
      assert.equal((await read()).revision,before.revision+1);
      assert.equal(writes.length,2);
      assert.deepEqual(errors,[]);
      console.log(theme,width,height,mode,'OK');
      return;
     }
     if(mode.includes('-book-')||mode.includes('-item-')){
      await page.keyboard.press('Escape');
      await route('library');
      const item=mode.includes('-item-'),kind=item?'item':'spell';
      await el('[data-catalog-kind='+kind+']').press('Enter');
      const opener=el('#catalog-results [data-catalog-entry]').first();
      await opener.press('Enter');
      const editor=el(item?'#catalog-add-inventory':'#catalog-add-spell'),message=el(item?'#catalog-item-status':'#catalog-book-status');
      const bodyTop=()=>el('#catalog-body-title').evaluate(b=>b.getBoundingClientRect().top);
      await message.waitFor();
      assert.ok(await editor.isDisabled());
      assert.match(await message.innerText(),/Сохраняем лист/);
      await frame(page);
      const initialTop=await bodyTop();
      const oldFocus=await page.evaluate(()=>document.activeElement.id);
      const changed=mode.endsWith('-changed');
      if(changed){
       await page.route(url=>url.pathname==='/api/catalog'&&url.searchParams.get('kind')===kind,async route=>{
        const response=await route.fetch(),json=await response.json();
        json.entries[0].text='Новая версия описания';
        await route.fulfill({response,json});
       });
      }
      hold.resolve();
      if(refused){
       const expected={403:/Нет доступа/,409:/Игра изменилась/,422:/Сервер отклонил/,503:/не подтверждено/};
       await message.getByText(expected[refused]).waitFor();
       assert.ok(await editor.isDisabled());
       assert.equal(await page.evaluate(()=>document.activeElement.id),oldFocus);
       assert.equal(writes.length,2);
       assert.equal((await read()).revision,before.revision);
       assert.deepEqual(errors,[]);
       console.log(theme,width,height,mode,'OK');
       return;
      }
      await ready.waitFor();
      await el('#catalog-results[aria-busy=false]').waitFor();
      await frame(page);
      if(changed){
       await message.getByText(/Открой карточку заново/).waitFor();
       assert.ok(await editor.isDisabled());
       if(!item)assert.ok(await el('#catalog-known').isDisabled());
      }else{
       await el(item?'#catalog-add-inventory:enabled':'#catalog-add-spell:enabled').waitFor();
       assert.ok(Math.abs((await bodyTop())-initialTop)<1,'reader moved during confirmation');
       assert.equal(await editor.getAttribute('aria-disabled'),'false');
       assert.ok(!await editor.getAttribute('title'));
       assert.equal(await message.textContent(),item?'Лист сохранён.':'Ещё не в книге');
       assert.equal(await page.evaluate(()=>document.activeElement.id),oldFocus);
      }
      assert.equal(writes.length,2);
      assert.equal((await read()).revision,before.revision+1);
      if(!changed){
       if(item){
        const count=async()=> (await (await page.request.get(origin+'/api/inventory')).json()).entries.reduce((n,e)=>n+e.quantity,0);
        const initial=await count(),name=await opener.getAttribute('aria-label');
        await editor.press('Enter');
        await el('#inventory-quantity').waitFor();
        if(mode.endsWith('-edit')){
         await page.keyboard.press('Escape');
         await frame(page);
         assert.equal((await read()).revision,before.revision+1);
        }else{
         await el('#inventory-quantity').fill('2');
         await el('#dialog').evaluate(dialog=>{
          dialog.addEventListener('close',()=>dialog.dataset.closedOnSave='yes',{once:true});
         });
         await el('#inventory-add-save').press('Enter');
         await el('#inventory-view').waitFor();
         assert.equal(await count(),initial+2);
         await frame(page);
         assert.equal(await el('#dialog').getAttribute('data-closed-on-save'),null);
         await page.keyboard.press('Escape');
         assert.equal((await read()).revision,before.revision+2);
        }
        await page.waitForFunction(label=>document.activeElement?.matches('[data-catalog-entry]')&&
         document.activeElement.getAttribute('aria-label')===label,name);
        assert.equal(await count(),initial+(mode.endsWith('-edit')?0:2));
       }else if(mode.endsWith('-edit')){
        await editor.tap();
        await el('#spellbook-save').waitFor();
        await page.keyboard.press('Escape');
        await frame(page);
        assert.equal((await read()).revision,before.revision+1);
       }else{
        const mark=el('#catalog-known');
        assert.equal(await mark.getAttribute('aria-disabled'),'false');
        await mark.press('Enter');
        await el('#dialog').waitFor({state:'hidden'});
        await el('[data-catalog-book]').first().filter({hasText:/Изменить отметку/}).waitFor();
        assert.equal((await read()).revision,before.revision+2);
       }
      }
      assert.deepEqual(errors,[]);
      console.log(theme,width,height,mode,'OK');
      return;
     }
     if(mode.includes('-pager-')){
      await page.keyboard.press('Escape');
      await route('library');
      await el('[data-catalog-kind=spell]').press('Enter');
      const heading=el('#catalog-result-heading'),next=el('#catalog-next-bottom');
      const moving=mode.includes('-pending'),search=mode.endsWith('-search');
      const target=search?el('#catalog-search input[name=q]'):mode.endsWith('-prev')?
       el('#catalog-prev-bottom'):mode.endsWith('-next')?next:heading;
      const gate=Promise.withResolvers();
      const second=url=>url.pathname==='/api/catalog'&&url.searchParams.get('offset')==='20';
      if(moving)await page.route(second,async r=>{await gate.promise;await r.continue()});
      const sent=page.waitForRequest(r=>second(new URL(r.url())));
      const count=()=>page.waitForFunction(()=>document.querySelector('#catalog-result-heading')?.textContent.includes('21–40'));
      const position=()=>target.evaluate(n=>n.getBoundingClientRect().top);
      let top;
      try{
       await next.press('Enter');
       await sent;
       if(moving){
        if(search)await target.focus();
       }else{
        await count();
        await frame(page);
        if(target!==heading){
         await target.evaluate(n=>n.scrollIntoView({block:'center'}));
         await target.focus();
        }
        await frame(page);
        assert.ok(await target.evaluate(n=>n===document.activeElement));
        top=await position();
       }
       hold.resolve();
       await ready.waitFor();
      }finally{gate.resolve()}
      await count();
      await el('#catalog-results[aria-busy=false]').waitFor();
      await frame(page);
      assert.ok(await target.evaluate(n=>n===document.activeElement),mode+' focus');
      if(!search){
       const visible=await target.evaluate(n=>{
        const r=n.getBoundingClientRect();
        return n.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
       });
       assert.ok(visible,mode+' covered');
      }
      if(!moving){
       const y=await position();
       assert.ok(Math.abs(y-top)<=2,mode+' '+top+' → '+y);
       if(target!==heading){
        await page.keyboard.press('Enter');
        await page.waitForFunction(range=>document.querySelector('#catalog-result-heading')?.textContent.includes(range),
         target===next?'41–60':'1–20');
        assert.ok(await heading.evaluate(n=>n===document.activeElement));
       }
      }
      assert.equal(writes.length,2);
      assert.equal((await read()).revision,before.revision+1);
      assert.deepEqual(errors,[]);
      console.log(theme,width,height,mode,'OK');
      return;
     }
     if(mode.includes('-entry-')){
      await page.keyboard.press('Escape');
      await route('library');
      await el('[data-catalog-kind=spell]').press('Enter');
      if(mode.includes('-list-'))await el('[data-catalog-layout=list]').press('Enter');
      const cards=el('#catalog-results [data-catalog-entry]');
      const opener=cards.first();
      await opener.waitFor();
      if(mode.includes('-return-')){
       await route('play');
       await el('body[data-page=play]').waitFor();
       await route('library');
       await opener.waitFor();
      }
      const title=await opener.getAttribute('aria-label');
      const early=mode.endsWith('-early');
      const reader=mode.includes('-reader'),removed=mode.endsWith('-removed'),moved=mode.endsWith('-moved');
      const turn=mode.includes('-turn-'),background=mode.endsWith('-background');
      const dismiss=()=>mode.includes('-cross-')?el('#dialog .dialog-close').tap():page.keyboard.press('Escape');
      if(turn){
       await opener.evaluate(n=>n.scrollIntoView({block:'center'}));
       await frame(page);
      }else await opener.focus();
      const anchored=mode.endsWith('-anchored');
      let previousTop;
      if(anchored){
       await opener.locator('strong').first().evaluate(n=>n.scrollIntoView({block:'center'}));
       await frame(page);
       previousTop=await opener.evaluate(n=>n.querySelector('strong').getBoundingClientRect().top);
      }
      if(background){
       await frame(page);
       await page.evaluate(()=>window.scrollTo(0,1800));
       await frame(page);
       assert.ok(await opener.evaluate(n=>n===document.activeElement&&n.querySelector('strong').getBoundingClientRect().bottom<0));
      }
      if(reader){
       if(turn)await opener.tap();
       else await opener.press('Enter');
       await el('#dialog[open] #catalog-detail-title').waitFor();
      }
      const gate=Promise.withResolvers();
      const pending=page.waitForRequest(r=>new URL(r.url()).pathname==='/api/catalog'&&new URL(r.url()).searchParams.get('kind')==='spell');
      await page.route(url=>url.pathname==='/api/catalog'&&url.searchParams.get('kind')==='spell',async route=>{
       const response=await route.fetch(),json=await response.json();
       const first=json.entries.shift();
       if(!removed)json.entries.splice(1,0,first);
       await gate.promise;
       await route.fulfill({response,json});
      });
      hold.resolve();
      try{
       await pending;
       if(turn){
        await page.setViewportSize({width:height,height:width});
        await frame(page);
       }
       if(early){
        await dismiss();
        await frame(page);
       }
       if(moved)await el('#catalog-search input[name=q]').focus();
      }finally{gate.resolve()}
      await ready.waitFor();
      await el('#catalog-results[aria-busy=false]').waitFor();
      await page.waitForFunction(label=>document.querySelector('[data-catalog-entry="0"]')?.getAttribute('aria-label')!==label,title);
      await opener.waitFor();
      if(reader&&!early){
       assert.ok(await el('#dialog[open]').isVisible());
       await dismiss();
      }
      await frame(page);
      if(removed)assert.equal(await page.evaluate(()=>document.activeElement.dataset.catalogEntry),undefined);
      else if(moved)assert.ok(await el('#catalog-search input[name=q]').evaluate(n=>n===document.activeElement));
      else{
       assert.equal(await cards.nth(1).getAttribute('aria-label'),title);
       assert.ok(await cards.nth(1).evaluate(n=>n===document.activeElement),mode);
       if(turn){
        await frame(page);
        const visible=await cards.nth(1).evaluate(n=>{
         const r=n.querySelector('strong').getBoundingClientRect();
         return r.top>=0&&r.bottom<=innerHeight&&n.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
        });
        assert.ok(visible,mode+' title');
       }
       if(background)assert.equal(await page.evaluate(()=>window.scrollY),1800,mode);
       if(anchored){
        const top=await cards.nth(1).evaluate(n=>n.querySelector('strong').getBoundingClientRect().top);
        assert.ok(Math.abs(top-previousTop)<=1,mode+' '+previousTop+' → '+top);
       }
      }
      assert.equal(writes.length,2);
      assert.equal((await read()).revision,before.revision+1);
      assert.deepEqual(errors,[]);
      console.log(theme,width,height,mode,'OK');
      return;
     }
     if(mode.includes('-filter-')){
      await page.keyboard.press('Escape');
      await route('library');
      await el('[data-catalog-kind=spell]').press('Enter');
      await el('#catalog-filter-toggle').press('Enter');
      const level=el('#catalog-specific select[name=level]');
      await level.selectOption('0');
      const key=mode.split('-').at(-1);
      const target={level,kind:el('[data-catalog-kind=spell]'),layout:el('[data-catalog-layout=list]'),
       scope:el('#catalog-filter-panel [name=scope]'),sort:el('#catalog-sort'),
       toggle:el('#catalog-filter-toggle'),find:el('#catalog-search button[type=submit]').first()}[key];
      if(key==='layout')await target.press('Enter');
      await target.scrollIntoViewIfNeeded();
      await target.focus();
      const focused=()=>target.evaluate(n=>document.activeElement===n);
      assert.ok(await focused(),mode+' before');
      hold.resolve();
      await ready.waitFor();
      await el('#catalog-results[aria-busy=false]').waitFor();
      await frame(page);
      assert.ok(await focused(),mode+' after');
      if(['kind','layout'].includes(key))assert.equal(await target.getAttribute('aria-pressed'),'true');
      assert.equal(await level.inputValue(),'0');
      const submitted=page.waitForRequest(r=>new URL(r.url()).searchParams.get('level')==='0');
      await el('#catalog-search .catalog-search-actions button[type=submit]').press('Enter');
      await submitted;
      assert.equal(writes.length,2);
      assert.equal((await read()).revision,before.revision+1);
      assert.deepEqual(errors,[]);
      console.log(theme,width,height,mode,'OK');
      return;
     }
     if(questTarget){
      await page.keyboard.press('Escape');
      await route('quests');
      const form=el('#personal-quest-search');
      const field=form.locator('input[name=q]'),status=form.locator('select'),submit=form.locator('button[type=submit]');
      await status.selectOption('active');
      await field.fill('маяк');
      await field.press('Shift+ArrowLeft');
      const target={field,status,submit}[questTarget];
      await target.focus();
      hold.resolve();
      await ready.waitFor();
      const results=el('#personal-quest-results');
      await results.getByText('Южный порт',{exact:true}).first().waitFor();
      await frame(page);
      assert.equal(await target.evaluate(n=>document.activeElement===n),true);
      assert.equal(await field.inputValue(),'маяк');
      assert.equal(await status.inputValue(),'active');
      if(questTarget==='field'){
       assert.deepEqual(await field.evaluate(n=>[n.selectionStart,n.selectionEnd,n.selectionDirection]),[3,4,'backward']);
      }
      await submit.press('Enter');
      await results.getByText('Северный маяк',{exact:true}).first().waitFor();
      assert.doesNotMatch(await results.innerText(),/Южный порт|Старый маяк/);
      assert.equal(writes.length,2);
      assert.equal((await read()).revision,before.revision+1);
      assert.deepEqual(errors,[]);
      console.log(theme,width,height,mode,'OK');
      return;
     }
     if(mode.endsWith('-search')){
      await page.keyboard.press('Escape');
      await checkDraft(hold,true,2);
      return;
     }
    }finally{hold.resolve()}
    await ready.waitFor();
    if(screen==='inventory')await el('#inventory-results').waitFor();
    else{
     await el('[data-play-read=spell]').first().waitFor();
     await el('.play-item').first().waitFor();
    }
    assert.equal(await notice.count(),0);
    assert.equal(await el('#session-menu').evaluate(menu=>menu.open),false);
    const saved=await read();
    assert.equal(saved.revision,before.revision+1);
    assert.deepEqual(saved.characterSheet,{...before.characterSheet,spellcasting:{ability:'int',dcOverride:0,attackOverride:-2}});
   }
   assert.deepEqual(errors,[]);
   console.log(theme,width,height,mode,'OK');
   return;
  }
  if(mode==='leave'){
   await ready.waitFor();
   await el('[data-play-read=spell]').first().waitFor();
   await el('.play-item').first().waitFor();
   await frame(page);
   assert.equal(await page.evaluate(()=>document.activeElement.id),'play-checks-toggle');
   const toggle=el('.play-character-checks[open] summary');
   await toggle.waitFor();
   const y=(await toggle.boundingBox()).y;
   // A shorter section below the heading can put the old position past the end.
   const remaining=await page.evaluate(()=>document.documentElement.scrollHeight-innerHeight-scrollY);
   assert.ok(Math.abs(y-anchor)<3||(y>anchor&&Math.abs(remaining)<2&&y<height-44),
    JSON.stringify({width,height,anchor,y,remaining}));
   assert.deepEqual(await stats('.play-spell-stats'),manual);
   assert.deepEqual(errors,[]);
   console.log(theme,width,height,mode,anchor,y,'OK');
   return;
  }
  if(mode!=='success'){
   await page.getByRole('button',{name:'Повторить сохранение',exact:true}).waitFor();
   assert.deepEqual(await stats('.sheet-review'),manual);
   await page.setViewportSize({width:height,height:width});
   await frame(page);
   await confirm.tap();
  }
  await checkReturn();
  if(mode!=='success')assert.deepEqual(writes[1],writes[0]);
  assert.deepEqual(await stats('.magic-resources'),manual);
  const saved=await read();
  assert.equal(saved.revision,before.revision+1);
  assert.deepEqual(saved.characterSheet,{...before.characterSheet,spellcasting:{ability:'int',dcOverride:0,attackOverride:-2}});
  await route('play');
  await el('.play-character-checks summary').press('Enter');
  assert.deepEqual(await stats('.play-spell-stats'),manual);
  await route('spells');
  await change('','');
  const automatic=await stats('.sheet-review');
  assert.equal(automatic.length,2);
  assert.ok(automatic.every(([value,note])=>/^[+-]?\d+$/.test(value)&&!note));
  await confirm.tap();
  await checkReturn();
  assert.deepEqual(await stats('.magic-resources'),automatic);
  await route('play');
  await el('.play-character-checks summary').press('Enter');
  assert.deepEqual(await stats('.play-spell-stats'),automatic);
  const final=await read();
  assert.equal(final.revision,before.revision+2);
  assert.deepEqual(final.characterSheet,{...before.characterSheet,spellcasting:{ability:'int',dcOverride:null,attackOverride:null}});
  assert.deepEqual(errors,[]);
  console.log(theme,width,height,mode,'OK');
 }finally{await page.close();if(game.server.listening)await game.stop()}
}
const browser=await chromium.launch({channel:'msedge',ignoreDefaultArgs:['--hide-scrollbars'],args:flags.length?['--blink-settings=minimumFontSize=24']:[]});
try{
 for(const profile of [
  [390,844,'polar','inventory-503-summon-add'],[744,1133,'atlas','play-lost-summon-add'],
  [1133,744,'coal','play-429-reload-summon-changed'],[568,320,'atlas','inventory-429-summon-closed'],
  [1512,982,'polar','play-503-summon-add'],[320,568,'coal','inventory-lost-summon-changed'],
  [744,1133,'atlas','inventory-lost-item-save'],[1180,820,'coal','play-429-reload-item-save'],
  [390,844,'polar','inventory-503-item-refused-403'],[744,1133,'atlas','play-503-item-refused-409'],
  [1133,744,'coal','play-429-item-refused-422'],[568,320,'atlas','inventory-429-item-refused-503'],
  [390,844,'polar','inventory-503-item-save'],[820,1180,'coal','play-429-reload-item-edit'],
  [1133,744,'atlas','inventory-429-reload-item-changed'],[568,320,'polar','play-lost-item-changed'],
  [1512,982,'polar','play-lost-item-save'],[320,568,'coal','inventory-lost-item-edit'],
  [390,844,'polar','inventory-503-book-refused-403'],[744,1133,'atlas','play-503-book-refused-409'],
  [1133,744,'coal','play-429-book-refused-422'],[568,320,'atlas','inventory-429-book-refused-503'],
  [390,844,'atlas','inventory-lost-book-edit'],[744,1133,'coal','play-503-book-mark'],
  [1133,744,'polar','inventory-429-reload-book-changed'],[568,320,'atlas','play-lost-book-changed'],
  [744,1133,'atlas','inventory-lost-pager-heading'],[744,1133,'atlas','play-lost-reload-pager-prev'],
  [1133,744,'coal','inventory-503-pager-next'],[390,844,'polar','play-429-pager-prev'],
  [390,844,'atlas','inventory-lost-pager-pending'],[568,320,'coal','play-503-pager-pending'],
  [744,1133,'polar','play-lost-pager-pending-search'],[1180,820,'atlas','inventory-429-pager-pending-search'],
  [844,390,'polar','inventory-lost-entry-return-turn-reader'],
  [568,320,'atlas','play-lost-entry-turn-reader-early'],
  [844,390,'coal','play-503-entry-turn-cross-reader'],
  [1133,744,'coal','inventory-lost-entry-turn-cross-reader-early'],
  [744,1133,'atlas','play-lost-entry-turn-list-reader'],
  [820,1180,'polar','inventory-503-entry-turn-reader'],
  [390,844,'atlas','inventory-503-entry-background'],
  [390,844,'polar','inventory-503-entry-anchored'],
  [744,1133,'coal','play-lost-entry-anchored'],
  [744,1133,'atlas','inventory-lost-entry-return-reader'],[1180,820,'polar','play-503-entry-return-card'],
  [744,1133,'atlas','play-lost-reload-entry-reader'],[390,844,'polar','inventory-lost-entry-card'],
  [1133,744,'coal','inventory-503-entry-list-reader'],[1180,820,'polar','inventory-503-entry-card'],
  [744,1133,'atlas','play-lost-entry-reader-removed'],[1180,820,'coal','inventory-lost-entry-moved'],
  [1133,744,'coal','inventory-lost-entry-reader-early'],
  [744,1133,'atlas','inventory-lost-filter-kind'],[1133,744,'coal','play-lost-reload-filter-layout'],
  [390,844,'polar','inventory-lost-filter-level'],[744,1133,'atlas','play-lost-reload-filter-sort'],
  [1180,820,'coal','play-lost-filter-scope'],[1512,982,'polar','inventory-lost-filter-toggle'],
  [568,320,'atlas','play-lost-filter-find'],
  [390,844,'polar','inventory-lost-quests-field'],[744,1133,'atlas','play-503-quests-status'],
  [1133,744,'coal','play-lost-reload-quests-submit'],[568,320,'atlas','inventory-429-quests-field'],
  [320,568,'polar','inventory-lost-search'],[744,1133,'atlas','play-lost-reload-search'],
  [1180,820,'coal','inventory-503-search'],[1512,982,'polar','play-429-search']
 ])await check(browser,...profile);
 for(const [w,h,t] of [[320,568,'polar'],[744,1133,'atlas'],[1180,820,'coal'],[1512,982,'polar']]){
  for(const mode of ['search','search-direct'])await check(browser,w,h,t,mode);
 }
 for(const profile of [
  [320,568,'polar','inventory-lost'],[744,1133,'atlas','inventory-503-reload'],
  [1133,744,'coal','inventory-403'],[390,844,'polar','inventory-409'],
  [568,320,'atlas','inventory-422-reload'],[820,1180,'coal','inventory-400'],
  [1180,820,'polar','inventory-429']
 ])await check(browser,...profile);
 for(const [w,h,theme,destination] of [
  [320,568,'polar','inventory'],[744,1133,'atlas','inventory'],[1512,982,'coal','inventory'],
  [744,1133,'atlas','hero'],[1180,820,'coal','spells'],
  [320,568,'polar','library'],[390,844,'atlas','campaign'],[568,320,'coal','quests']
 ]){
  for(const rotate of [false,true])await check(browser,w,h,theme,'leave',rotate,destination);
 }
 for(const profile of [[320,568,'polar','leave'],[744,1133,'atlas','leave'],[1133,744,'coal','leave'],[320,568,'polar','success'],[390,844,'coal','503'],[744,1133,'atlas','lost'],[1133,744,'coal','503'],[568,320,'atlas','lost'],[1512,982,'polar','success']])await check(browser,...profile);
 for(const profile of [[320,568,'polar','play-lost'],[744,1133,'atlas','play-503'],[1133,744,'coal','play-403'],[390,844,'polar','play-409'],[568,320,'atlas','play-lost-reload'],[1180,820,'coal','play-503-reload'],[320,568,'polar','play-400'],[820,1180,'coal','play-422-reload'],[744,1133,'atlas','play-429']])await check(browser,...profile);
 if(flags.length)for(const [w,h] of [[320,568],[568,320],[744,1133],[1133,744],[820,1180],[1180,820]]){
  for(const theme of ['polar','coal','atlas'])await check(browser,w,h,theme,'leave',true);
 }
}finally{await browser.close()}
