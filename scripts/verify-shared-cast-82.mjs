import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {openStore} from '../server/store.mjs';
import {createApp} from '../server/app.mjs';
import {templateStats} from '../server/character-stats.mjs';
import {multiclassTransferPackage} from '../server/multiclass-transfer.mjs';

const {chromium}=createRequire(resolve(process.argv[2]))('playwright');
const browser=await chromium.launch({channel:'msedge'});
const ordinary=process.argv.includes('--artificer');
const movePact=process.argv.includes('--move-pact');
const combined=process.argv.includes('--combined-rest');
assert.ok(!combined||movePact,'Combined rest requires --move-pact');
const sharedSecond=combined?1:2;
const single=movePact||process.argv.includes('--single-wizard');
assert.ok(!movePact||!ordinary,'Pact move requires a Warlock');
const pactCircle=movePact?3:2;
const userId='shared-cast-test',catalogId='srd51:2014:spell:'+(ordinary?'grease':'darkness');
const sessions={authenticate:()=>userId,check:()=>userId,login(){throw Error('Fixture')},logout(){}};
const store=openStore(':memory:',{classAdvancement:true,multiclassRead:true,multiclassWrites:true});
const server=createApp(store,{classAdvancement:true,sessions,individualWrites:true,publicOrigin:'https://fixture.invalid'});
try{
 store.catalog.installBundled({version:store.catalog.previewBundled().version});
 const {campaignId,characterId}=store.read().context;
 const command=(view,fields)=>({expectedRevision:view.read().revision,mutationId:crypto.randomUUID(),...fields});
 const counters=ordinary?[{id:'shared-first',name:'Первый круг',current:4,max:4},{id:'shared-fifth',name:'Пятый круг',current:1,max:1}]:[{id:'shared-second',name:'Общие',current:sharedSecond,max:2},{id:'pact-second',name:'Договор',current:movePact?1:2,max:2}];
 store.saveCharacterSheet(command(store,{characterId,sheet:{ruleset:'5e-2014',ancestry:'',className:ordinary?'Изобретатель 3 / Волшебник 7':movePact?'Волшебник 3 / Колдун 4':'Волшебник 3 / Колдун 3',subclass:'',level:ordinary?10:movePact?7:6,counters}}));
 store.saveCharacterStats(command(store,{characterId,stats:{...templateStats,abilities:{...templateStats.abilities,int:14,cha:18}}}));
 store.setSpell(command(store,{characterId,catalogId,status:'prepared'}));
 store.access.apply({action:'bootstrap-owner',userId,displayName:'Тест',campaignId,characterId});
 const view=store.forUser(userId,'shared-cast-window',{write:true});
 const classes=(ordinary?['artificer','wizard']:['wizard','warlock']).map(classId=>({key:'class-'+classId,classId,level:ordinary&&classId==='wizard'?7:movePact&&classId==='warlock'?4:3,confirmed:1,manualName:null}));
 const spells=classes.filter(row=>!single||row.classId==='wizard').map(({classId,key})=>({classKey:key,sourceKey:'source-'+classId,catalogId,state:classId==='warlock'?'known':'prepared'}));
 const file=multiclassTransferPackage(view.exportActive(16),{classes,firstClassKey:null,events:[],feats:[],spells});
 const active=view.importActive(command(view,{destination:'new-campaign',file})).context;
 const bindings=ordinary?[['shared','shared-first',1],['shared','shared-fifth',5]]:[['shared','shared-second',2],['pact','pact-second',2]];
 assert.equal(view.read().context.characterId,active.characterId);
 assert.equal(view.read().multiclassProfile.slotBindings.length,0);
 await new Promise((ok,fail)=>server.once('error',fail).listen(4337,'127.0.0.1',ok));
 const errors=[],commands=[];
 let loseReply=false,lostCommand,replay;
 const viewport=single&&process.argv.includes('--tablet')?{width:820,height:1180}:{width:412,height:915};
 const page=await browser.newPage({hasTouch:true,viewport});
 page.setDefaultTimeout(4000);
 page.on('pageerror',err=>errors.push(err.message));
 await page.addInitScript(()=>sessionStorage.setItem('skaz-tab-id','shared-cast-window'));
 await page.addInitScript(()=>localStorage.setItem('skaz-theme','polar'));
 await page.route('**/api/resources/change',async route=>{
  const response=await route.fetch({headers:{...route.request().headers(),origin:'https://fixture.invalid'}});
  commands.push(route.request().postDataJSON().resource);
  assert.equal(response.status(),200);
  if(loseReply){
   loseReply=false;
   lostCommand=route.request().postDataJSON();
   return route.abort('failed');
  }
  if(lostCommand){
   replay=await response.json();
   assert.deepEqual(route.request().postDataJSON(),lostCommand);
  }
  await route.fulfill({response});
 });
 const bindingPath='**/api/class-advancement/multiclass-slot-binding';
 const bindingCommands=[];
 let dropBinding=ordinary;
 await page.route(bindingPath,async route=>{
  const response=await route.fetch({headers:{...route.request().headers(),origin:'https://fixture.invalid'}});
  bindingCommands.push(route.request().postDataJSON());
  if(dropBinding&&response.status()===200){
   dropBinding=false;
   return route.abort('failed');
  }
  await route.fulfill({response});
 });
 await page.goto('http://127.0.0.1:4337/#spells');
 const link=async([pool,counterId,circle],unlink=false)=>{
  const first=dropBinding,open=page.locator('#bind-sheet-magic:visible');
  const before=view.read().revision;
  if(first)await open.press('Enter');
  else await open.tap();
  const form=page.locator('#magic-binding');
  const label=(pool==='shared'?'Общие':'Договор')+' · '+circle+' круг'+(unlink?' · связан':'');
  const slot=form.locator('[name=slot]'),counter=form.locator('[name=counter]');
  const submit=form.getByRole('button',{name:unlink?'Снять связь':'Связать',exact:true});
  assert.equal(await form.locator('button').isDisabled(),true);
  if(first){
   await page.keyboard.press('Tab');
   assert.ok(await slot.evaluate(node=>node===document.activeElement));
   await page.keyboard.press('ArrowDown');
   assert.equal(await slot.locator('option:checked').innerText(),label);
   await page.keyboard.press('Tab');
   assert.ok(await counter.evaluate(node=>node===document.activeElement));
   await page.keyboard.press('ArrowDown');
   assert.equal(await counter.inputValue(),counterId);
   await page.keyboard.press('Tab');
   assert.ok(await submit.evaluate(node=>node===document.activeElement));
  }else{
   await slot.selectOption({label});
   if(!unlink)await counter.selectOption(counterId);
  }
  assert.equal(await form.evaluate(node=>node.scrollWidth<=node.clientWidth),true);
  if(first){
   const failure=page.waitForEvent('requestfailed',{predicate:req=>req.url().endsWith('/multiclass-slot-binding')});
   await page.keyboard.press('Enter');
   await failure;
   assert.equal(view.read().revision,before+1);
   await form.getByText(/Закрой окно/).waitFor();
   await page.keyboard.press('Escape');
   await page.reload();
   await page.locator('#session-menu-trigger:visible').press('Enter');
   const [retry]=await Promise.all([page.waitForResponse(bindingPath),page.locator('#sync-retry:visible').press('Enter')]);
   assert.equal((await retry.json()).replayed,true);
   assert.deepEqual(bindingCommands[1],bindingCommands[0]);
   await page.locator('#sync-retry:visible').waitFor({state:'hidden'});
   await page.keyboard.press('Escape');
  }else{
   const [response]=await Promise.all([page.waitForResponse(bindingPath),submit.tap()]);
   assert.equal(response.status(),200);
  }
  assert.equal(view.read().revision,before+1);
  await form.waitFor({state:'hidden'});
  assert.deepEqual(view.read().characterSheet.counters,counters);
  assert.equal(view.read().multiclassProfile.slotBindings.find(row=>row.pool===pool&&row.circle===circle)?.counterId,unlink?undefined:counterId);
 };
 await link(bindings[0]);
 if(ordinary){
  await link(bindings[0],true);
  await link(bindings[0]);
 }
 await link(bindings[1]);
 if(movePact){
  const before=view.read(),dialog=page.locator('#dialog');
  const raisePath='**/api/class-advancement/multiclass-raise';
  await page.route(raisePath,async route=>{
   const response=await route.fetch({headers:{...route.request().headers(),origin:'https://fixture.invalid'}});
   await route.fulfill({response});
  });
  await page.locator('[data-page="hero"]:visible').first().tap();
  await page.locator('#advance-class').tap();
  await dialog.locator('label.advancement-class-choice').filter({hasText:'Колдун'}).tap();
  const next=dialog.getByRole('button',{name:/^Далее/});
  await next.tap();
  await dialog.getByText(/Колдун · 4\s*→\s*5/).first().waitFor();
  await next.tap();
  await dialog.getByText(/Магия договора: 2 яч\. 2 круга → 2 яч\. 3 круга/i).first().waitFor();
  await next.tap();
  await dialog.getByRole('checkbox',{name:/Остальные классовые эффекты/}).check();
  await dialog.getByRole('button',{name:'Проверить повышение'}).tap();
  const final=dialog.getByRole('button',{name:'Подтвердить повышение'});
  await final.waitFor();
  assert.equal(view.read().revision,before.revision);
  const [response]=await Promise.all([page.waitForResponse(raisePath),final.tap()]);
  assert.equal(response.status(),200);
  const raised=await response.json();
  assert.equal(raised.multiclassRaise.classLevel,5);
  assert.deepEqual(raised.characterSheet.counters,counters);
  await dialog.waitFor({state:'hidden'});
  await page.locator('[data-page="play"]:visible').first().tap();
  await page.locator('#rest:visible').tap();
  await page.locator('#short-rest').tap();
  await dialog.getByText(/Проверь связь Договора/).waitFor();
  assert.equal(await dialog.getByRole('button',{name:'Завершить короткий отдых'}).count(),0);
  await page.keyboard.press('Escape');
  assert.equal(view.read().revision,raised.revision);
  await page.locator('[data-page="spells"]:visible').first().tap();
  const open=page.locator('#bind-sheet-magic'),form=page.locator('#magic-binding');
  await open.tap();
  assert.equal(await form.locator('[name=slot] option:checked').innerText(),'Договор · 2 круг · сверить');
  assert.match(await form.getByRole('status').innerText(),/Договор: 2 → 3 круг.*1\/2 → 1\/2.*Потрачено: 1/);
  assert.equal(await form.evaluate(node=>node.scrollWidth<=node.clientWidth),true);
  await page.keyboard.press('Escape');
  assert.equal(view.read().revision,raised.revision);
  await open.press('Enter');
  const move=form.getByRole('button',{name:'Перенести на 3 круг'});
  dropBinding=true;
  const failed=page.waitForEvent('requestfailed',{predicate:req=>req.url().endsWith('/multiclass-slot-binding')});
  await move.press('Enter');
  await failed;
  await form.getByText(/Закрой окно/).waitFor();
  await page.keyboard.press('Escape');
  await page.reload();
  await page.locator('#session-menu-trigger:visible').press('Enter');
  const [reply]=await Promise.all([page.waitForResponse(bindingPath),page.locator('#sync-retry:visible').press('Enter')]);
  const replay=await reply.json();
  assert.equal(replay.replayed,true);
  assert.equal(replay.multiclassSlotBinding.previousCircle,2);
  assert.equal(replay.multiclassSlotBinding.circle,3);
  assert.deepEqual(bindingCommands.at(-1),bindingCommands.at(-2));
  assert.equal(view.read().revision,raised.revision+1);
  assert.deepEqual(view.read().characterSheet.counters,counters);
  await page.locator('#sync-retry:visible').waitFor({state:'hidden'});
  await page.keyboard.press('Escape');
  await page.reload();
  await open.tap();
  await form.locator('[name=slot]').selectOption({label:'Договор · 3 круг · связан'});
  assert.equal(await form.locator('[name=counter] option:checked').innerText(),'Договор · 1/2');
  await page.keyboard.press('Escape');
 }
 await page.locator('[data-page="play"]:visible').first().tap();
 const cast=page.locator('[data-play-cast="'+catalogId+'"]:visible').first();
 try{
  await cast.waitFor();
  assert.equal(view.read().multiclassProfile.spellSources.length,single?1:2);
  await cast.tap();
  const form=page.locator('[data-source-cast]');
  const confirm=form.getByRole('button',{name:'Сотворить',exact:true});
  assert.equal(await confirm.isDisabled(),true);
  if(single){
   const before=view.read();
   const costs=form.locator('[data-costs] button');
   const target=ordinary?'Общая · 5 круг':'Договор · '+pactCircle+' круг';
   await form.getByRole('button',{name:target,exact:true}).waitFor();
   assert.equal(await costs.count(),2);
   assert.equal(await form.getByRole('button',{name:'Волшебник',pressed:true}).count(),1);
   assert.equal(await form.locator('[data-costs] [aria-pressed=true]').count(),0);
   assert.equal(await confirm.isDisabled(),true);
   assert.match(await form.locator('#source-preview').innerText(),/Выбери ячейку/);
   await form.getByRole('button',{name:ordinary?'Общая · 1 круг':'Общая · 2 круг'}).tap();
   await form.getByRole('button',{name:target,exact:true}).tap();
   assert.equal(await form.locator('[data-costs] [aria-pressed=true]').count(),1);
   assert.match(await form.locator('#source-preview').innerText(),ordinary?/−1 ячейка · 5 круг/:new RegExp('−1 ячейка · '+pactCircle+' круг'));
   assert.equal(view.read().revision,before.revision);
   const [reply]=await Promise.all([page.waitForResponse('**/api/resources/change'),confirm.tap()]);
   const {castingOrigin}= (await reply.json()).resourceReceipt;
   assert.equal(castingOrigin.source.sourceKey,'source-wizard');
   assert.equal(castingOrigin.pool,ordinary?'shared':'pact');
   assert.equal(castingOrigin.circle,ordinary?5:pactCircle);
   assert.equal(commands.length,1);
   assert.deepEqual(view.read().characterSheet.counters.map(row=>row.current),ordinary?[4,0]:movePact?[sharedSecond,0]:[2,1]);
   await Promise.all([page.waitForResponse('**/api/resources/change'),page.locator('#undo:visible').press('Enter')]);
   assert.deepEqual(view.read().characterSheet.counters,before.characterSheet.counters);
   assert.equal(view.read().state.concentration,before.state.concentration);
   assert.deepEqual(errors,[]);
   // The next cast loses its receipt. A retry must retain the selected pool
   // even after the player reloads the sheet.
   await page.reload();
   await cast.tap();
   await form.getByRole('button',{name:target,exact:true}).tap();
   const baseline=view.read().revision;
   loseReply=true;
   const lost=page.waitForEvent('requestfailed',{predicate:req=>req.url().endsWith('/api/resources/change')});
   await confirm.tap();
   await lost;
   assert.equal(view.read().revision,baseline+1);
   assert.equal(lostCommand.resource.classSource,'source-wizard');
   await Promise.all([page.waitForResponse('**/api/resources/change'),page.reload()]);
   await page.locator('[data-play-cast]:enabled').first().waitFor();
   assert.equal(replay.replayed,true);
   assert.deepEqual(replay.resourceReceipt.castingOrigin,castingOrigin);
   assert.equal(view.read().revision,baseline+1);
   assert.deepEqual(view.read().characterSheet.counters.map(row=>row.current),ordinary?[4,0]:movePact?[sharedSecond,0]:[2,1]);
   assert.equal(commands.length,4);
   if(ordinary){
    const pre=view.read();
    await page.route('**/api/resources/multiclass-rest',async route=>{
     const response=await route.fetch({headers:{...route.request().headers(),origin:'https://fixture.invalid'}});
     await route.fulfill({response});
    });
    await page.locator('#rest:visible').tap();
    await page.locator('#short-rest').tap();
    const box=page.locator('#pact-rest-preview'),day=box.getByLabel('Игровой день');
    const check=box.getByRole('button',{name:'Проверить день'}),select=box.locator('select');
    const accept=box.getByRole('button',{name:'Завершить короткий отдых'});
    const stale=Promise.withResolvers();
    await page.route('**/api/resources/multiclass-rest?*arcaneRecoveryDay=5',async route=>{
     const response=await route.fetch();
     await stale.promise;
     await route.fulfill({response});
    },{times:1});
    await day.fill('5');
    await Promise.all([page.waitForRequest('**/api/resources/multiclass-rest?*arcaneRecoveryDay=5'),check.tap()]);
    await day.fill('6');
    await check.press('Enter');
    await select.selectOption('1');
    await box.getByText(/сумма кругов 5 из 4.*Превышен лимит/).waitFor();
    const late=page.waitForResponse('**/api/resources/multiclass-rest?*arcaneRecoveryDay=5');
    stale.resolve();
    await (await late).finished();
    await box.getByLabel('Согласовано с мастером').check();
    assert.match(await box.innerText(),/День 6 · сумма кругов 5 из 4/);
    await day.fill('7');
    assert.equal(await select.count(),0);
    assert.equal(await accept.count(),0);
    await check.tap();
    await select.waitFor();
    assert.ok(await select.evaluate(el=>document.activeElement===el));
    assert.equal(await select.inputValue(),'0');
    await select.selectOption('1');
    const agreement=box.getByLabel('Согласовано с мастером');
    assert.equal(await agreement.isChecked(),false);
    assert.equal(view.read().revision,pre.revision);
    assert.ok(await box.evaluate(el=>el.scrollWidth<=el.clientWidth));
    if(viewport.width===820)await agreement.check();
    const [answer]=await Promise.all([page.waitForResponse('**/api/resources/multiclass-rest'),accept.press('Enter')]);
    assert.equal(answer.status(),200);
    const record=(await answer.json()).multiclassRest.arcaneRecovery;
    assert.equal(record.day,7);
    assert.equal(record.classLevel,7);
    assert.equal(record.agreedWithGm,viewport.width===820);
    assert.deepEqual(record.warnings,['above-wizard-recovery-budget']);
    assert.deepEqual(view.read().characterSheet.counters.map(row=>row.current),[4,1]);
    assert.deepEqual(view.read().state,pre.state);
    assert.equal(view.read().revision,pre.revision+1);
    await box.waitFor({state:'hidden'});
    await page.locator('#rest:visible').tap();
    await page.locator('#short-rest').tap();
    await day.fill('7');
    await check.tap();
    await box.getByText(/В этот день уже использовано: 1/).waitFor();
    assert.equal(await accept.count(),0);
    assert.equal(await select.count(),0);
    assert.equal(view.read().revision,pre.revision+1);
    await page.keyboard.press('Escape');
    assert.deepEqual(errors,[]);
    console.log('Волшебник 7 · день 6 → 7, пятый круг 0 → 1, исключение',record.agreedWithGm);
   }
   if(movePact){
    const preRest=view.read(),restPath='**/api/resources/multiclass-rest';
    const lostRest=viewport.width===412;
    const writes=[];
    await page.route(restPath,async route=>{
     writes.push(route.request().postDataJSON());
     const response=await route.fetch({headers:{...route.request().headers(),origin:'https://fixture.invalid'}});
     assert.equal(response.status(),200);
     if(lostRest&&writes.length===1)return route.abort('failed');
     await route.fulfill({response});
    });
    const rest=page.locator('#rest:visible'),short=page.locator('#short-rest');
    const preview=page.locator('#pact-rest-preview');
    const accept=preview.getByRole('button',{name:'Завершить короткий отдых'});
    await rest.tap();
    await short.tap();
    await preview.getByText('Договор · 3 круг · 0 → 2').waitFor();
    assert.equal(await preview.locator('li').count(),1);
    await preview.getByRole('button',{name:'Назад'}).press('Enter');
    assert.equal(view.read().revision,preRest.revision);
    await short.press('Enter');
    if(combined){
     await preview.getByLabel('Игровой день').fill('12');
     await preview.getByRole('button',{name:'Проверить день'}).press('Enter');
     await preview.getByLabel(/2 круг · потрачено 1/).selectOption('1');
     await preview.getByText(/День 12 · сумма кругов 2 из 2/).waitFor();
     assert.equal(view.read().revision,preRest.revision);
    }
    if(lostRest){
     await accept.tap();
     await preview.getByText(/Закрой окно/).waitFor();
     await page.keyboard.press('Escape');
     await page.reload();
     await page.locator('#session-menu-trigger:visible').press('Enter');
    }
    const button=lostRest?page.locator('#sync-retry:visible'):accept;
    const [answer]=await Promise.all([page.waitForResponse(restPath),button.press('Enter')]);
    const saved=await answer.json();
    assert.equal(Boolean(saved.replayed),lostRest);
    assert.equal(saved.permissions.character,true);
    const changes=[{counterId:'pact-second',before:0,after:2}];
    if(combined){
     changes.push({counterId:'shared-second',before:1,after:2});
     const record=saved.multiclassRest.arcaneRecovery;
     assert.equal(record.day,12);
     assert.equal(record.ordinal,1);
     assert.equal(record.mutationId,writes[0].mutationId);
     assert.deepEqual(record.warnings,[]);
     assert.deepEqual(record.slots,[{counterId:'shared-second',circle:2,before:1,after:2,maximum:2}]);
    }
    assert.deepEqual(saved.multiclassRest.changes.toSorted((a,b)=>a.counterId.localeCompare(b.counterId)),changes);
    if(lostRest)assert.deepEqual(writes[1],writes[0]);
    assert.equal(view.read().revision,preRest.revision+1);
    assert.deepEqual(view.read().state,preRest.state);
    assert.deepEqual(view.read().characterSheet.counters.map(row=>row.current),[2,2]);
    await page.locator('#sync-retry:visible').waitFor({state:'hidden'});
    await page.keyboard.press('Escape');
    await rest.tap();
    await short.tap();
    await preview.getByText(/уже восстановлены/).waitFor();
    assert.equal(await accept.count(),0);
    assert.equal(writes.length,lostRest?2:1);
    if(combined){
     await preview.getByLabel('Игровой день').fill('12');
     await preview.getByRole('button',{name:'Проверить день'}).tap();
     await preview.getByText(/В этот день уже использовано: 1/).waitFor();
     assert.equal(await accept.count(),0);
     assert.equal(view.read().revision,preRest.revision+1);
     console.log('Общие 1/2 → 2/2 и Договор 0/2 → 2/2, одна ревизия, повтор',lostRest);
    }
   }
   assert.deepEqual(errors,[]);
   console.log('Полярис · Волшебник · две цены, явная смена на',target,'отмена и повтор после перезагрузки OK');
  }else if(ordinary){
   const artisan=form.getByText('Изобретатель');
   await artisan.tap();
   await form.getByText(/СЛ 14/).waitFor();
   assert.equal(await form.getByText('Договор',{exact:false}).count(),0);
   await form.getByText('Общая · 5 круг').tap();
   await Promise.all([page.waitForResponse('**/api/resources/change'),confirm.tap()]);
   assert.equal(commands[0].classSource,'source-artificer');
   assert.deepEqual(view.read().characterSheet.counters.map(row=>row.current),[4,0]);
   await cast.tap();
   await form.getByText('Волшебник').tap();
   await form.getByText('Общая · 1 круг').waitFor();
   assert.equal(await form.getByText('Общая · 5 круг').count(),0);
   assert.deepEqual(view.read().multiclassProfile.spellSources.map(row=>[row.sourceKey,row.state]).sort(),
    [['source-artificer','prepared'],['source-wizard','prepared']]);
   // A response for another hero must invalidate the already selected price.
   await form.getByText('Общая · 1 круг').tap();
   await page.route('**/api/resources/multiclass-cast?*',async route=>{
    const response=await route.fetch();
    await route.fulfill({response,json:{...await response.json(),characterId:'synthetic-other'}});
   },{times:1});
   await artisan.tap();
   await form.getByText(/Игра изменилась/).waitFor();
   assert.equal(await confirm.isDisabled(),true);
   assert.equal(await form.locator('[data-costs] button').count(),0);
   assert.equal(commands.length,1);
   assert.deepEqual(errors,[]);
   console.log('Изобретатель 3 / Волшебник 7 · общая ячейка 5 круга 1→0, обе отметки сохранены');
  }else{
   const wizard=form.getByText('Волшебник'),warlock=form.getByText('Колдун');
   await wizard.tap();
   await form.getByText(/СЛ 13/).waitFor();
   await form.getByText('Общая · 2 круг').tap();
   assert.equal(await confirm.isEnabled(),true);
   await warlock.tap();
   await form.getByText(/СЛ 15/).waitFor();
   assert.equal(await confirm.isDisabled(),true);
   assert.equal(await form.evaluate(node=>node.scrollWidth<=node.clientWidth),true);
   await form.getByText('Договор · 2 круг').tap();
   await Promise.all([page.waitForResponse('**/api/resources/change'),confirm.tap()]);
   assert.deepEqual(view.read().characterSheet.counters.map(row=>row.current),[2,1]);
   assert.equal(commands[0].classSource,'source-warlock');
   assert.equal(view.read().state.concentration,'Тьма');
   await Promise.all([page.waitForResponse('**/api/resources/change'),page.locator('#undo:visible').tap()]);
   await page.waitForFunction(()=>document.querySelector('[data-play-cast]:enabled'));
   assert.deepEqual(view.read().characterSheet.counters.map(row=>row.current),[2,2]);
   assert.equal(view.read().state.concentration,null);
   assert.equal(commands[1].operation,'restore');
   await page.setViewportSize({width:820,height:1180});
   await cast.press('Enter');
   const release=Promise.withResolvers();
   await page.route('**/api/resources/multiclass-cast?*',async route=>{
    const response=await route.fetch();
    await release.promise;
    await route.fulfill({response});
   },{times:1});
   await Promise.all([page.waitForRequest('**/api/resources/multiclass-cast?*'),wizard.press('Enter')]);
   await warlock.press('Enter');
   await form.getByText(/СЛ 15/).waitFor();
   const late=page.waitForResponse(r=>r.url().includes('sourceKey=source-wizard'));
   release.resolve();
   await (await late).finished();
   await form.getByText('Общая · 2 круг').press('Enter');
   assert.match(await form.getByRole('status').innerText(),/СЛ 15/);
   await Promise.all([page.waitForResponse('**/api/resources/change'),confirm.press('Enter')]);
   assert.equal(commands[2].classSource,'source-warlock');
   assert.deepEqual(view.read().characterSheet.counters.map(row=>row.current),[1,2]);
   await cast.press('Enter');
   await form.getByText('Выбрать вручную').press('Enter');
   await page.locator('[data-cast-counter]').first().waitFor();
   await page.keyboard.press('Escape');
   assert.equal(commands.length,3);
   // A new route must not inherit a preview from a dismissed dialog.
   const resume=Promise.withResolvers();
   await page.route('**/api/resources/multiclass-cast?*',async route=>{
    const response=await route.fetch();
    await resume.promise;
    await route.fulfill({response});
   },{times:1});
   await cast.press('Enter');
   await Promise.all([page.waitForRequest('**/api/resources/multiclass-cast?*'),wizard.press('Enter')]);
   await page.keyboard.press('Escape');
   await page.locator('[data-page="hero"]:visible').first().tap();
   await page.locator('[data-page="play"]:visible').first().tap();
   await cast.tap();
   await warlock.tap();
   await form.getByText(/СЛ 15/).waitFor();
   const old=page.waitForResponse(r=>r.url().includes('sourceKey=source-wizard'));
   resume.resolve();
   await (await old).finished();
   await form.getByText('Договор · 2 круг').tap();
   assert.match(await form.getByRole('status').innerText(),/СЛ 15/);
   const baseline=view.read().revision;
   loseReply=true;
   const lost=page.waitForEvent('requestfailed',{predicate:req=>req.url().endsWith('/api/resources/change')});
   await confirm.tap();
   await lost;
   assert.equal(lostCommand.resource.classSource,'source-warlock');
   assert.equal(view.read().revision,baseline+1);
   await page.locator('#session-menu-trigger:visible').tap();
   const retry=page.locator('#resource-send:visible');
   await Promise.all([page.waitForResponse('**/api/resources/change'),retry.tap()]);
   await retry.waitFor({state:'hidden'});
   assert.equal(replay.replayed,true);
   assert.equal(replay.resourceReceipt.castingOrigin.source.sourceKey,'source-warlock');
   assert.equal(view.read().revision,baseline+1);
   assert.deepEqual(view.read().characterSheet.counters.map(row=>row.current),[1,1]);
   assert.equal(commands.length,5);
   assert.deepEqual(errors,[]);
   console.log('Полярис · 412×915 и 820×1180 · смена источника, отмена, поздний ответ, общий запас, ручной выбор, переход, повтор после потери ответа OK');
  }
 }catch(error){console.log((await page.locator('body').innerText()).slice(-600));throw error;}
}finally{
 await browser.close();
 if(server.listening)await new Promise(ok=>server.close(ok));
 store.close();
}
