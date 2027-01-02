import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {openStore} from '../server/store.mjs';
import {createApp} from '../server/app.mjs';
import {templateStats} from '../server/character-stats.mjs';
import {multiclassTransferPackage} from '../server/multiclass-transfer.mjs';

const {chromium}=createRequire(resolve(process.argv[2]))('playwright');
const browser=await chromium.launch({channel:'msedge'});
const userId='shared-cast-test',catalogId='srd51:2014:spell:darkness';
const sessions={authenticate:()=>userId,check:()=>userId,login(){throw Error('Fixture')},logout(){}};
const store=openStore(':memory:',{classAdvancement:true,multiclassRead:true,multiclassWrites:true});
const server=createApp(store,{classAdvancement:true,sessions,individualWrites:true,publicOrigin:'https://fixture.invalid'});
try{
 store.catalog.installBundled({version:store.catalog.previewBundled().version});
 const {campaignId,characterId}=store.read().context;
 const command=(view,fields)=>({expectedRevision:view.read().revision,mutationId:crypto.randomUUID(),...fields});
 const counters=[{id:'shared-second',name:'Общие',current:2,max:2},{id:'pact-second',name:'Договор',current:2,max:2}];
 store.saveCharacterSheet(command(store,{characterId,sheet:{ruleset:'5e-2014',ancestry:'',className:'Волшебник 3 / Колдун 3',subclass:'',level:6,counters}}));
 store.saveCharacterStats(command(store,{characterId,stats:{...templateStats,abilities:{...templateStats.abilities,int:14,cha:18}}}));
 store.setSpell(command(store,{characterId,catalogId,status:'prepared'}));
 store.access.apply({action:'bootstrap-owner',userId,displayName:'Тест',campaignId,characterId});
 const view=store.forUser(userId,'shared-cast-window',{write:true});
 const classes=['wizard','warlock'].map(classId=>({key:'class-'+classId,classId,level:3,confirmed:1,manualName:null}));
 const spells=classes.map(({classId,key})=>({classKey:key,sourceKey:'source-'+classId,catalogId,state:classId==='wizard'?'prepared':'known'}));
 const file=multiclassTransferPackage(view.exportActive(16),{classes,firstClassKey:null,events:[],feats:[],spells});
 const active=view.importActive(command(view,{destination:'new-campaign',file})).context;
 for(const [pool,counterId] of [['shared','shared-second'],['pact','pact-second']]){
  view.bindMulticlassSlot(command(view,{version:1,characterId:active.characterId,pool,counterId,circle:2}));
 }
 await new Promise((ok,fail)=>server.once('error',fail).listen(4337,'127.0.0.1',ok));
 const errors=[],commands=[];
 const page=await browser.newPage({hasTouch:true,viewport:{width:412,height:915}});
 page.setDefaultTimeout(4000);
 page.on('pageerror',err=>errors.push(err.message));
 await page.addInitScript(()=>sessionStorage.setItem('skaz-tab-id','shared-cast-window'));
 await page.addInitScript(()=>localStorage.setItem('skaz-theme','polar'));
 await page.route('**/api/resources/change',async route=>{
  const response=await route.fetch({headers:{...route.request().headers(),origin:'https://fixture.invalid'}});
  commands.push(route.request().postDataJSON().resource);
  assert.equal(response.status(),200);
  await route.fulfill({response});
 });
 await page.goto('http://127.0.0.1:4337/#play');
 const cast=page.locator('[data-play-cast="'+catalogId+'"]:visible').first();
 try{
  await cast.waitFor();
  assert.equal(view.read().multiclassProfile.spellSources.length,2);
  await cast.tap();
  const form=page.locator('[data-source-cast]');
  const confirm=form.getByRole('button',{name:'Сотворить',exact:true});
  assert.equal(await confirm.isDisabled(),true);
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
  const held=Promise.withResolvers(),release=Promise.withResolvers();
  await page.route('**/api/resources/multiclass-cast?*',async route=>{
   const response=await route.fetch();
   held.resolve();
   await release.promise;
   await route.fulfill({response});
  },{times:1});
  await wizard.press('Enter');
  await held.promise;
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
  assert.deepEqual(errors,[]);
  console.log('Полярис · 412×915 и 820×1180 · смена источника, отмена, поздний ответ, общий запас и ручной выбор OK');
 }catch(error){console.log((await page.locator('body').innerText()).slice(-600));throw error;}
}finally{
 await browser.close();
 if(server.listening)await new Promise(ok=>server.close(ok));
 store.close();
}
