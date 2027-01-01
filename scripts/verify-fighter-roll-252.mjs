import {reviewedFeatReferences} from '../server/catalog.mjs';
import {openStore} from '../server/store.mjs';
import {randomUUID} from 'node:crypto';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createAdvancementFieldFixture} from './field-fixture.mjs';
import {createApp} from '../server/app.mjs';

const [pkg,...flags]=process.argv.slice(2);
const mode=flags.find(flag=>flag==='--large-type');
const attempts=[],sheetAttempts=[];
const sheetMode=flags.find(flag=>['--sheet-conflict','--sheet-save','--sheet-cancel','--sheet-correct','--sheet-later'].includes(flag));
const later=sheetMode==='--sheet-later';
const lost=later||flags.includes('--lost');
if(sheetMode&&!flags.includes('--split'))throw Error('Sheet checks require --split');
const scenarios=flags.filter(flag=>flag!==sheetMode&&flag!=='--large-type'&&flag!=='--lost');
const advancementCase=new Map([
 ['--wizard',{endpoint:'apply',card:/Волшебник/,writes:1,book:2}],
 ['--entry',{endpoint:'multiclass-enter',card:/Воин/,writes:2,book:9}],
 ['--split',{endpoint:'multiclass-raise',card:/Изобретатель/,writes:1,book:1}],
 ['--manual-maximum',{endpoint:'multiclass-raise',card:/Изобретатель/,writes:1,book:1}],
 ['--artificer',{endpoint:'multiclass-raise',card:/Изобретатель/,writes:1,book:1}],
 ['--manual-feat',{endpoint:'multiclass-raise',card:/Следопыт/,writes:1,book:2}],
 ['--feat',{endpoint:'multiclass-raise',card:/Следопыт/,writes:1,book:2}],
 ['--replace',{endpoint:'multiclass-raise',card:/Следопыт/,writes:1,book:4}],
]).get(scenarios[0]);
if(!pkg||scenarios.length>1||(!advancementCase&&(lost||scenarios.some(flag=>!['--bind','--conflict'].includes(flag))))){
 throw Error('Usage: node scripts/verify-fighter-roll-252.mjs PLAYWRIGHT_PACKAGE [--split [--sheet-save|--sheet-conflict|--sheet-cancel|--sheet-correct|--sheet-later]|--manual-maximum|--artificer|--manual-feat|--feat|--replace|--wizard|--entry|--bind|--conflict] [--large-type] [--lost for --split, --manual-maximum, --artificer, --entry, --replace, --manual-feat, --feat or --wizard]');
}
const {chromium}=createRequire(resolve(pkg))('playwright');
const origin='http://127.0.0.1:4337';
const source=createAdvancementFieldFixture('fighter');
const singleWizard=flags.includes('--wizard');
if(singleWizard)source.saveCharacterSheet({
 mutationId:randomUUID(),expectedRevision:source.read().revision,characterId:source.read().context.characterId,
 sheet:{ruleset:'5e-2014',ancestry:'',className:'Волшебник',subclass:'',level:4,counters:[],spellLearning:'spellbook'},
});
const file=source.exportActive(15);source.close();
const store=openStore(':memory:',{classAdvancement:true,coinWalletWrites:true,multiclassRead:true,multiclassWrites:true,featWrites:true});
store.importActive({mutationId:randomUUID(),expectedRevision:store.read().revision,destination:'new-campaign',file});
const replacing=flags.includes('--replace');
if(advancementCase)store.catalog.installBundled({version:store.catalog.previewBundled().version});
const userId='qa-level-owner';
store.access.apply({action:'bootstrap-owner',userId,displayName:'Тест',campaignId:store.read().context.campaignId,characterId:store.read().context.characterId});
const view=store.forUser(userId,'qa-class-footer',{write:true});
const manualFeat=flags.includes('--manual-feat');
const feat=manualFeat||flags.includes('--feat');
const split=flags.includes('--split');
const manualMaximum=flags.includes('--manual-maximum');
const artificer=split||manualMaximum||flags.includes('--artificer');
if(artificer)prepareArtificer();
if(feat||artificer)store.catalog.importEntries({schemaVersion:1,entries:reviewedFeatReferences()},{apply:true,withBundledLinks:true});
const replacement=replacing||feat?prepareRanger(feat?3:4):null;
const sessions={authenticate:()=>userId,check:()=>userId,login:()=>{throw Error('no login')},logout:()=>{}};
const server=createApp(store,{classAdvancement:true,individualWrites:true,publicOrigin:'https://fixture.invalid',sessions});
const browser=await chromium.launch({
 ...(process.env.SKAZ_QA_ENGINE?{executablePath:process.env.SKAZ_QA_ENGINE}:{channel:'msedge'}),
 args:mode?['--blink-settings=minimumFontSize=24']:[],
});
const frame=page=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
const hit=el=>{
 const r=el.getBoundingClientRect();
 return el===document.activeElement&&el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
};
const ready=page=>page.locator('#sync-status[data-state=ready]').waitFor();
try{
 await new Promise((ok,fail)=>{server.once('error',fail);server.listen(4337,'127.0.0.1',ok)});
 const context=await browser.newContext({viewport:{width:820,height:1180},hasTouch:true});
 const page=await context.newPage();
 page.setDefaultTimeout(5000);
 const product=await page.evaluate(()=>navigator.userAgent.includes('Edg/')?'Edge':'Chromium');
 console.log(product,browser.version());
 const l=sel=>page.locator(sel);
 await routeFixture(context,{dropReplies:lost});
 if(sheetMode)await page.addInitScript(t=>localStorage.setItem('skaz-theme',t),sheetMode==='--sheet-save'?'polar':sheetMode==='--sheet-cancel'?'coal':'atlas');
 await page.goto(origin+'/#hero');await ready(page);
 const texts=[];
 if(sheetMode){
  await l('#sheet-edit').tap();
  const fields=l('textarea[id^=hero-bio-input-]');
  assert.equal(await fields.count(),8);
  for(const field of await fields.all()){
   const id=await field.getAttribute('id');
   const original=await field.inputValue();
   const draft=id.endsWith('-goals')?'Найти маяк':id.endsWith('-backstory')?'Рассказ про башню. '.repeat(85)+'Финал.':'Заметка '+id;
   texts.push({id,original,draft});
   await field.fill(draft);
  }
  await l('#hero-number-wis').fill('15');
  if(sheetMode==='--sheet-conflict'){
   await l('#hero-number-int').fill('17');
   await l('#hero-number-con').fill('18');
  }
  if(sheetMode==='--sheet-correct')await l('#hero-number-int').fill('');
 }
 const host=l('#class-advancement-host');
 await l('#advance-class').tap();await host.waitFor();await host.getByRole('radio',{name:advancementCase?.card??/Воин/}).waitFor();await frame(page);
 const before=view.read();
 assert.equal(before.characterSheet.level,replacing?10:(feat||artificer)?9:4);
 if(sheetMode)await verifySheetLevel(page,host,before,texts);
 else if(split)await verifySplit(page,host,before);
 else if(artificer)await verifyArtificer(page,host,before);
 else if(feat)await verifyFeat(page,host,before);
 else if(replacing)await verifyReplacement(page,host,before,replacement);
 else if(singleWizard)await verifyWizard(page,host,before);
 else if(flags.includes('--entry'))await verifyEntry(page,host,before);
 else await verifyRoll(page,host,before,l);
}finally{await browser.close();if(server.listening){server.closeAllConnections();await new Promise(ok=>server.close(ok))}store.close()}

function routeFixture(context,{dropReplies=false}={}){
 return context.route(origin+'/api/**',async route=>{
  const request=route.request(),headers=request.headers();
  if(request.method()!=='POST'||headers.origin!==origin)return route.continue();
  const response=await route.fetch({headers:{...headers,origin:'https://fixture.invalid'},maxRedirects:0});
  if(dropReplies&&sheetMode&&!later&&request.url()===origin+'/api/character-biography'){
   sheetAttempts.push(request.postData());
   if(sheetAttempts.length===1)return route.abort('failed');
  }
  if(dropReplies&&request.url()===origin+'/api/class-advancement/'+advancementCase.endpoint){
   attempts.push({body:request.postData(),status:response.status()});
   if(attempts.length===1)return route.abort('failed');
  }
  await route.fulfill({response});
 });
}

async function finishAdvancement(page,host,before){
 if(lost){
  const retry=host.getByRole('button',{name:'Повторить сохранение'});
  await retry.waitFor();
  const applied=view.read();
  assert.equal(applied.revision,before.revision+advancementCase.writes);
  assert.equal(applied.characterSheet.level,before.characterSheet.level+1);
  assert.equal(applied.spellbook.length,advancementCase.book);
  assert.deepEqual(attempts.map(row=>row.status),[200]);
  if(later)await editAfterLevel(applied);
  await retry.tap();
  await page.locator('dialog[open]').waitFor({state:'hidden'});
  assert.equal(view.read().revision,applied.revision+(later?1:0));
  assert.deepEqual(attempts.map(row=>row.status),[200,200]);
  assert.ok(attempts[0].body&&attempts[0].body===attempts[1].body);
  console.log('Lost receipt: exact replay without a second write');
 }else await page.locator('dialog[open]').waitFor({state:'hidden'});
 await ready(page);
}

function prepareArtificer(){
 const characterId=view.read().context.characterId;
 const command=fields=>({mutationId:randomUUID(),expectedRevision:view.read().revision,characterId,...fields});
 view.saveCharacterSheet(command({sheet:{ruleset:'5e-2014',ancestry:'',className:'Изобретатель / Волшебник',subclass:'',level:9,counters:[]}}));
 view.confirmMulticlass(command({version:1,firstClassId:'artificer',classes:[{classId:'artificer',level:3},{classId:'wizard',level:6}]}));
 for(const classKey of ['profile-artificer','profile-wizard']){
  view.saveMulticlassSpellSource(command({version:1,catalogId:'srd51:2014:spell:detect-magic',classKey,state:'prepared',sourceKey:null}));
 }
}

function prepareRanger(level){
 const characterId=view.read().context.characterId;
 const command=fields=>({mutationId:randomUUID(),expectedRevision:view.read().revision,characterId,...fields});
 view.saveCharacterSheet(command({sheet:{ruleset:'5e-2014',ancestry:'',className:'Волшебник / Следопыт',subclass:'',level:6+level,counters:[]}}));
 view.confirmMulticlass(command({version:1,firstClassId:'wizard',classes:[{classId:'wizard',level:6},{classId:'ranger',level}]}));
 const old='srd51:2014:spell:goodberry';
 function learn(classKey,state,catalogId=old){
  return view.saveMulticlassSpellSource(command({version:1,catalogId,classKey,state,sourceKey:null})).multiclassSpellSource.sourceKey;
 }
 const keep=learn('profile-wizard','prepared');
 const replace=learn('profile-ranger','known');
 const other='srd51:2014:spell:cure-wounds';
 const otherKey=learn('profile-ranger','known',other);
 return {old,keep,replace,other,otherKey};
}

async function verifyReviewWarning(page,host,before){
 const review=host.getByRole('checkbox',{name:/Остальные классовые/});
 const approval=host.getByRole('checkbox',{name:/Согласовано с мастером/});
 const verify=host.getByRole('button',{name:'Проверить повышение'});
 const error=host.locator('#advancement-review-problem');
 for(const [width,height] of [[390,688],[320,460],[320,350],[390,460],[461,350],[600,350],[700,350],[700,212],[820,1180]]){
  await page.setViewportSize({width,height});await frame(page);
  await verify.tap();await frame(page);
  assert.ok(await review.evaluate(hit),'checkbox hidden at '+width+'×'+height);
  assert.equal(await review.getAttribute('aria-describedby'),await error.getAttribute('id'));
  assert.ok(await error.evaluate(el=>{
   const range=document.createRange();range.selectNodeContents(el);
   const rect=range.getBoundingClientRect();
   const frame=el.closest('#dialog-content').getBoundingClientRect();
   const footer=el.closest('#class-advancement-host').querySelector('.advancement-wizard-nav');
   return rect.top>=frame.top&&rect.bottom<=Math.min(frame.bottom,footer.getBoundingClientRect().top)
    &&footer.scrollWidth<=footer.clientWidth;
  }),'review warning clipped at '+width+'×'+height);
  await page.keyboard.press('Space');await frame(page);
  assert.ok(await review.isChecked());assert.ok(await error.isHidden());
  assert.equal(await approval.isChecked(),false);
  assert.equal(view.read().revision,before.revision);
  await review.uncheck();
 }
}

// The first client did not receive the level receipt. A second session
// edits the confirmed level before the first retries the same command.
async function editAfterLevel(applied){
 const other=await browser.newPage({viewport:{width:1180,height:820}});
 other.setDefaultTimeout(5000);
 try{
  await routeFixture(other.context());
  await other.goto(origin+'/#hero');await ready(other);
  await other.locator('#sheet-edit').click();
  await other.locator('#hero-number-int').fill('16');
  await other.locator('#hero-bio-input-goals').fill('Вернуться в гавань');
  await other.locator('#hero-bio-input-ideals').fill('Мир');
  await other.locator('#sheet-save').click();
  await other.locator('#sheet-edit').waitFor();
  const newer=view.read();
  assert.equal(newer.revision,applied.revision+1);
  assert.equal(newer.characterStats.abilities.int,16);
  assert.equal(newer.characterBiography.goals,'Вернуться в гавань');
  assert.equal(newer.characterBiography.ideals,'Мир');
 }finally{await other.close()}
}

async function verifyLaterSheet(page,applied,texts,checkFocus){
 const l=selector=>page.locator(selector);
 const save=l('#sheet-save');
 for(const key of ['goals','ideals']){
  await save.tap();
  await checkFocus('#hero-compare-'+key);
  await page.keyboard.press('Tab');
  await checkFocus('#hero-replace-'+key);
  if(key==='goals'){
   await page.keyboard.press('Enter');
   await l('#hero-bio-overwrite-goals').tap();
  }else await l('#hero-bio-keep-ideals').tap();
  assert.equal(view.read().revision,applied.revision);
 }
 await save.tap();
 await l('#sheet-refresh-stats').waitFor();
 await page.keyboard.press('Tab');
 await checkFocus('#sheet-refresh-stats');
 assert.match(await l('#dialog-content').innerText(),/Интеллект · в игре 16/);
 await page.keyboard.press('Enter');
 await checkFocus('#sheet-save');
 assert.equal(await l('#hero-number-int').inputValue(),'16');
 assert.equal(await l('#hero-number-wis').inputValue(),'15');
 await save.tap();await l('#sheet-edit').waitFor();
 await page.reload();await ready(page);
 const final=view.read();
 assert.equal(final.revision,applied.revision+1);
 assert.equal(final.characterSheet.level,10);
 assert.equal(final.state.hp,12);assert.equal(final.state.maxHp,37);
 assert.deepEqual(final.characterStats.abilities,{...applied.characterStats.abilities,wis:15});
 assert.deepEqual(final.multiclassProfile,applied.multiclassProfile);
 assert.deepEqual(final.spellbook,applied.spellbook);
 await l('#sheet-edit').tap();
 for(const {id,draft} of texts)assert.equal(await l('#'+id).inputValue(),id.endsWith('-ideals')?'Мир':draft,id);
 console.log('Later revision, mixed text choices, stats and reload OK');
}

async function verifySheetLevel(page,host,before,texts){
 const l=selector=>page.locator(selector);
 const goals=l('#hero-bio-input-goals'),wis=l('#hero-number-wis'),intel=l('#hero-number-int'),con=l('#hero-number-con');
 await host.getByRole('radio',{name:/Изобретатель · Текущий класс/}).locator('..').tap();
 const next=host.getByRole('button',{name:'Далее →'});
 await next.tap();
 await host.getByText('Хиты за новую ступень').waitFor();
 await next.tap();
 await host.getByText('Подготовка заклинаний по классам').waitFor();
 await next.tap();
 await host.getByRole('combobox',{name:'Что получить'}).selectOption('abilities');
 await host.getByRole('spinbutton',{name:'Телосложение'}).fill('1');
 await host.getByRole('spinbutton',{name:'Интеллект'}).fill('1');
 await host.getByRole('checkbox',{name:/Остальные классовые/}).check();
 await host.getByRole('button',{name:'Проверить повышение'}).tap();
 await host.getByRole('button',{name:'Подтвердить повышение'}).tap();
 await finishAdvancement(page,host,before);
 await frame(page);
 const applied=view.read();
 const checkFocus=async selector=>{
  await frame(page);
  assert.ok(await l(selector).evaluate(hit),selector+' must have visible focus');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'horizontal overflow');
 };
 await checkFocus('#advance-class');
 const size=sheetMode==='--sheet-save'?[320,568]:sheetMode==='--sheet-cancel'?[1180,820]:[568,320];
 await page.setViewportSize({width:size[0],height:size[1]});await frame(page);
 assert.equal(applied.revision,before.revision+(later?2:1));
 assert.equal(applied.characterSheet.level,10);
 assert.deepEqual(applied.multiclassProfile.classes.map(c=>[c.classId,c.level]),[['artificer',4],['wizard',6]]);
 assert.deepEqual(applied.spellbook,before.spellbook);
 assert.deepEqual(applied.multiclassProfile.spellSources,before.multiclassProfile.spellSources);
 assert.equal(applied.state.hp,12);assert.equal(applied.state.maxHp,37);
 if(later)return verifyLaterSheet(page,applied,texts,checkFocus);
 if(sheetMode==='--sheet-conflict'){
  assert.equal(await con.inputValue(),'18');
  await con.fill('15');
 }else assert.equal(await con.inputValue(),'15');
 if(sheetMode==='--sheet-correct'){
  assert.equal(await intel.inputValue(),'');
  await l('#sheet-save').focus();await page.keyboard.press('Enter');await frame(page);
  assert.ok(await intel.evaluate(el=>document.activeElement===el));
  assert.equal(view.read().revision,applied.revision);
  await page.keyboard.type('13');
 }else assert.equal(await intel.inputValue(),sheetMode==='--sheet-conflict'?'17':'13');
 assert.equal(await wis.inputValue(),'15');
 assert.equal(await goals.inputValue(),'Найти маяк');
 if(sheetMode==='--sheet-conflict'){
  await l('#sheet-save').tap();
  await l('#sheet-keep-draft').waitFor();
  const review=await l('#dialog-content').innerText();
  assert.match(review,/Интеллект/);
  assert.doesNotMatch(review,/Телосложение|Мудрость/);
  await l('#sheet-keep-draft').tap();await checkFocus('#sheet-save');
  assert.equal(await intel.inputValue(),'17');
  assert.equal(view.read().revision,applied.revision);
  await l('#sheet-save').tap();
  await l('#sheet-refresh-stats').tap();await checkFocus('#sheet-save');
  assert.equal(await intel.inputValue(),'13');
  assert.equal(await wis.inputValue(),'15');
  assert.equal(await goals.inputValue(),'Найти маяк');
 }
 const cancel=sheetMode==='--sheet-cancel';
 await l(cancel?'#sheet-cancel':'#sheet-save').tap();
 if(lost&&!cancel){
  // New edits made while the receipt is missing must survive the exact replay.
  await l('#sync-status[data-status=pending]').waitFor();
  const written=view.read();
  assert.equal(written.characterBiography.goals,'Найти маяк');
  assert.equal(written.characterStats.abilities.wis,15);
  await goals.fill('Зажечь маяк');
  await wis.fill('16');
  assert.equal(written.revision,applied.revision+1);
  assert.equal(written.characterSheet.level,10);
  await l('#session-menu-trigger').tap();
  await l('#sync-retry').tap();
  await l('#sync-status[data-status=ready]').waitFor();
  await page.keyboard.press('Escape');
  await frame(page);
  assert.ok(sheetAttempts.length===2&&sheetAttempts[0]&&sheetAttempts[0]===sheetAttempts[1]);
  assert.equal(view.read().revision,written.revision);
  await checkFocus('#session-menu-trigger');
  await l('#sheet-save').waitFor();
  assert.equal(await goals.inputValue(),'Зажечь маяк');
  assert.equal(await intel.inputValue(),'13');
  assert.equal(await wis.inputValue(),'16');
  await l('#sheet-save').tap();
  texts.find(t=>t.id.endsWith('-goals')).draft='Зажечь маяк';
 }
 await l('#sheet-edit').waitFor();await checkFocus('#sheet-edit');
 if(lost&&!cancel){
  assert.equal(sheetAttempts.length,3);
  assert.notEqual(JSON.parse(sheetAttempts[1]).mutationId,JSON.parse(sheetAttempts[2]).mutationId);
 }
 await page.reload();await ready(page);
 const saved=view.read();
 assert.equal(saved.revision,applied.revision+(cancel?0:lost?2:1));
 assert.equal(saved.characterSheet.level,10);
 assert.deepEqual(saved.characterStats.abilities,{...before.characterStats.abilities,int:13,con:15,...(cancel?{}:{wis:lost?16:15})});
 assert.deepEqual(saved.multiclassProfile,applied.multiclassProfile);
 assert.deepEqual(saved.spellbook,applied.spellbook);
 assert.equal(saved.state.hp,12);assert.equal(saved.state.maxHp,37);
 await l('#sheet-edit').tap();
 for(const {id,original,draft} of texts)assert.equal(await l('#'+id).inputValue(),cancel?original:draft,id);
 console.log(sheetMode,'draft, level and reload OK');
}

async function verifySplit(page,host,before){
 const next=host.getByRole('button',{name:'Далее →'});
 const back=host.getByRole('button',{name:'Назад',exact:true});
 const choice=host.getByRole('combobox',{name:'Что получить'});
 const intel=host.getByRole('spinbutton',{name:'Интеллект'});
 const con=host.getByRole('spinbutton',{name:'Телосложение'});
 const card=name=>host.getByRole('radio',{name});
 const art=card(/Изобретатель · Текущий класс/);
 const wizard=card(/Волшебник · Текущий класс/);
 const forward=async()=>{
  await next.tap();
  await host.getByText('Хиты за новую ступень').waitFor();
  await next.tap();
  await host.getByText('Подготовка заклинаний по классам').waitFor();
  await next.tap();
 };
 const toClasses=async()=>{
  await back.tap();await back.tap();await back.tap();
  await art.waitFor();await frame(page);
 };
 const visible=async(control,id)=>{
  await frame(page);
  const position=await control.evaluate(el=>{
   const box=el.closest('#dialog-content');
   const frame=box.getBoundingClientRect();
   const footer=box.querySelector('.advancement-wizard-nav').getBoundingClientRect();
   const field=el.getBoundingClientRect();
   const label=document.createRange();
   label.selectNodeContents(el.parentElement.firstChild);
   const name=label.getBoundingClientRect();
   return {active:document.activeElement?.getAttribute('aria-label')||document.activeElement?.tagName,id:el.getAttribute('aria-label'),focused:document.activeElement===el,
    label:Math.round(name.top-frame.top),field:Math.round(field.top-frame.top),
    end:Math.round(Math.min(frame.bottom,footer.top)-field.bottom),
    room:Math.round(Math.min(frame.bottom,footer.top)-frame.top-(field.bottom-name.top))};
  });
  assert.ok(position.focused&&position.field>=-1&&position.end>=-1&&
   (position.room<0||position.label>=-1)&&await control.evaluate(hit),id+' '+JSON.stringify(position));
 };
 await art.locator('..').tap();
 await forward();
 await page.setViewportSize({width:320,height:212});await frame(page);
 await choice.focus();
 await page.keyboard.press('ArrowDown');
 await intel.waitFor();
 await visible(choice,'choice');
 for(const name of ['Сила','Ловкость','Телосложение','Интеллект','Мудрость','Харизма']){
  await page.keyboard.press('Tab');
  await visible(host.getByRole('spinbutton',{name}),'tab');
 }
 for(const name of ['Мудрость','Интеллект','Телосложение','Ловкость','Сила']){
  await page.keyboard.press('Shift+Tab');
  await visible(host.getByRole('spinbutton',{name}),'reverse');
 }
 await intel.fill('1');
 await con.fill('1');
 const verifyDraft=async()=>{
  assert.equal(await choice.inputValue(),'abilities');
  assert.equal(await intel.inputValue(),'1');
  assert.equal(await con.inputValue(),'1');
  assert.equal(await host.locator('#advancement-ability-points').innerText(),'Распределено 2 из 2.');
  assert.equal(view.read().revision,before.revision);
 };
 for(const [width,height] of [[1180,820],[700,350],[700,212],[390,288],[390,460],[320,460],[820,1180]]){
  await page.setViewportSize({width,height});await frame(page);
  await verifyDraft();
  await visible(con,width+'x'+height);
 }
 await toClasses();
 assert.ok(await art.isChecked());
 assert.ok(await art.evaluate(el=>document.activeElement===el));
 await forward();await verifyDraft();
 await toClasses();
 await wizard.locator('..').tap();
 await forward();
 assert.match(await host.innerText(),/На этой ступени нет выбора характеристик или черты/);
 assert.equal(await choice.count(),0);
 assert.equal(view.read().revision,before.revision);
 await toClasses();
 assert.ok(await wizard.isChecked());
 await art.locator('..').tap();
 await forward();
 assert.equal(await choice.inputValue(),'manual');
 await choice.selectOption('abilities');
 assert.equal(await con.inputValue(),'0');
 assert.equal(await intel.inputValue(),'0');
 const checkReview=host.getByRole('checkbox',{name:/Остальные классовые/});
 const preview=host.getByRole('button',{name:'Проверить повышение'});
 const notice=host.locator('#advancement-choice-problem');
 await intel.fill('1');
 await checkReview.check();
 await preview.tap();
 await notice.waitFor();
 for(const [width,height] of [[320,212],[820,1180],[1180,820],[390,460],[320,460],[700,350],[700,212],[320,300],[320,250],[320,212]]){
  await page.setViewportSize({width,height});await frame(page);
  const position=await intel.evaluate(field=>{
   const box=field.closest('#dialog-content'), frame=box.getBoundingClientRect();
   const foot=box.querySelector('.advancement-wizard-nav').getBoundingClientRect();
   const text=box.querySelector('#advancement-choice-problem').getBoundingClientRect();
   const input=field.getBoundingClientRect();
   const bottom=Math.min(foot.top,frame.bottom);
   return {field:input.top-frame.top,message:bottom-text.bottom,focused:field===document.activeElement,
    label:field.parentElement.getBoundingClientRect().top-frame.top};
  });
  assert.ok(position.focused&&position.field>=0&&position.message>=0&&position.label>=-1&&await intel.evaluate(hit),'feedback '+width+'×'+height+' '+JSON.stringify(position));
  assert.match(await notice.innerText(),/2 очка или «Учесть вручную»/);
 }
 await intel.fill('3');
 await preview.tap();await frame(page);
 assert.match(await notice.innerText(),/от 0 до 2/);
 assert.ok(await intel.evaluate(el=>document.activeElement===el&&el.getBoundingClientRect().top>=0&&el.nextElementSibling.getBoundingClientRect().bottom<=innerHeight));
 await intel.fill('1');
 assert.equal(await notice.count(),0);
 await choice.selectOption('manual');
 assert.equal(await intel.count(),0);
 await choice.selectOption('abilities');
 assert.equal(await intel.inputValue(),'1');
 await page.setViewportSize({width:820,height:1180});
 await frame(page);
 await checkReview.uncheck();
 await con.fill('1');await intel.fill('1');
 await verifyDraft();
 await host.getByRole('checkbox',{name:/Остальные классовые/}).check();
 await host.getByRole('button',{name:'Проверить повышение'}).tap();
 const apply=host.getByRole('button',{name:'Подтвердить повышение'});
 await apply.waitFor();
 const review=await host.innerText();
 for(const fact of ['Изобретатель · 3 → 4','Телосложение: 15 (+1)','Интеллект: 13 (+1)',
  'Максимум хитов: 30 → 37. Текущие: 12.','Изобретатель · предел: 2 → 3','Волшебник · предел: 7.']){
  assert.ok(review.includes(fact),fact);
 }
 assert.equal(view.read().revision,before.revision);
 await apply.tap();
 await finishAdvancement(page,host,before);
 await page.reload();await ready(page);
 const after=view.read();
 assert.equal(after.revision,before.revision+1);
 assert.equal(after.characterSheet.level,10);
 assert.deepEqual(after.multiclassProfile.classes.map(c=>[c.classId,c.level]),[['artificer',4],['wizard',6]]);
 const stats=before.characterStats.abilities;
 assert.deepEqual(after.characterStats.abilities,{...stats,int:stats.int+1,con:stats.con+1});
 assert.deepEqual(after.classFeats,before.classFeats);
 assert.deepEqual(after.spellbook,before.spellbook);
 assert.deepEqual(after.multiclassProfile.spellSources,before.multiclassProfile.spellSources);
 assert.equal(after.state.hp,12);assert.equal(after.state.maxHp,37);
 console.log(mode||'normal','split INT and CON, return, class switch and save OK');
}

async function verifyArtificer(page,host,before){
 await host.getByRole('radio',{name:/Изобретатель · Текущий класс/}).locator('..').tap();
 assert.equal(before.spellbook.length,1);
 assert.equal(before.multiclassProfile.spellSources.length,2);
 const next=host.getByRole('button',{name:'Далее →'});
 const back=host.getByRole('button',{name:'Назад',exact:true});
 const choice=host.getByRole('combobox',{name:'Что получить'});
 const apply=host.getByRole('button',{name:'Подтвердить повышение'});
 const preview=async()=>{
  await host.getByRole('checkbox',{name:/Остальные классовые/}).check();
  await host.getByRole('button',{name:'Проверить повышение'}).tap();
  await apply.waitFor();
  assert.equal(view.read().revision,before.revision);
  return host.innerText();
 };
 await next.tap();await host.getByText('Хиты за новую ступень').waitFor();
 await next.tap();await host.getByText('Подготовка заклинаний по классам').waitFor();
 await next.tap();
 await choice.selectOption('feat');
 await host.getByRole('combobox',{name:'Черта',exact:true}).selectOption('legacy:2014:mechanic:feat-grappler');
 await host.getByRole('checkbox',{name:/Согласовано с мастером/}).check();
 const featPreview=await preview();
 assert.ok(featPreview.includes('Черта: Борец · согласовано с мастером.'));
 assert.match(featPreview,/Черта: Борец[\s\S]*Сила 13 или выше. У героя 8/);
 await back.tap();
 await choice.selectOption('abilities');
 const intellect=host.getByRole('spinbutton',{name:'Интеллект'});
 await intellect.fill('2');
 for(const [width,height] of [[820,1180],[1180,820],[1180,440],[700,350],[390,460],[820,1180]]){
  await page.setViewportSize({width,height});await frame(page);
  assert.equal(await intellect.inputValue(),'2');
  assert.ok(await intellect.evaluate(hit),'INT focus at '+width+'×'+height);
 }
 const intPreview=await preview();
 assert.doesNotMatch(intPreview,/Борец|Сила 13/);
 assert.ok(intPreview.includes('Изобретатель · предел: 2 → 4'));
 assert.ok(intPreview.includes('Волшебник · предел: 7 → 8'));
 await back.tap();
 assert.equal(await intellect.inputValue(),'2');
 await intellect.fill('0');
 await host.getByRole('spinbutton',{name:'Телосложение'}).fill('2');
 const conPreview=await preview();
 assert.ok(conPreview.includes('Максимум хитов: 30 → 47. Текущие: 12.'));
 assert.ok(conPreview.includes('Изобретатель · предел: 2 → 3'));
 assert.ok(conPreview.includes('Волшебник · предел: 7.'));
 assert.doesNotMatch(conPreview,/Борец|Интеллект: 14/);
 if(manualMaximum){
  const method=host.getByRole('combobox',{name:'Способ'});
  const maximum=host.getByRole('spinbutton',{name:'Новый максимум'});
  const roll=host.getByRole('spinbutton',{name:'Результат броска'});
  const editHp=async()=>{
   await back.tap();await back.tap();await back.tap();
   await method.waitFor();
  };
  const reviewHp=async()=>{
   await next.tap();await host.getByText('Подготовка заклинаний по классам').waitFor();
   await next.tap();
   assert.equal(await choice.inputValue(),'abilities');
   assert.equal(await host.getByRole('spinbutton',{name:'Телосложение'}).inputValue(),'2');
   return preview();
  };
  await editHp();
  assert.equal(await method.inputValue(),'fixed');
  await method.selectOption('manual');
  await maximum.fill('44');
  await method.selectOption('roll');
  await roll.fill('6');
  const rolled=await reviewHp();
  assert.ok(rolled.includes('Максимум хитов: 30 → 48. Текущие: 12.'));
  assert.ok(rolled.includes('За новую ступень: +9; за прежние уровни от Телосложения: +9.'));
  assert.doesNotMatch(rolled,/Максимум задан вручную/);
  await editHp();
  assert.equal(await roll.inputValue(),'6');
  await method.selectOption('manual');
  assert.equal(await maximum.inputValue(),'44');
  const manual=await reviewHp();
  assert.ok(manual.includes('Максимум хитов: 30 → 44. Текущие: 12.'));
  assert.ok(manual.includes('Максимум задан вручную. Прибавки за уровень и Телосложение отдельно не начисляются.'));
  assert.doesNotMatch(manual,/За новую ступень|Результат броска/);
 }
 await apply.tap();
 await finishAdvancement(page,host,before);
 await page.reload();await ready(page);
 const after=view.read();
 assert.equal(after.revision,before.revision+1);
 assert.equal(after.characterSheet.level,10);
 assert.deepEqual(after.multiclassProfile.classes.map(c=>[c.classId,c.level]),[['artificer',4],['wizard',6]]);
 assert.deepEqual(after.characterStats.abilities,{...before.characterStats.abilities,con:16});
 assert.deepEqual(after.classFeats,before.classFeats);
 assert.deepEqual(after.spellbook,before.spellbook);
 assert.deepEqual(after.multiclassProfile.spellSources,before.multiclassProfile.spellSources);
 assert.equal(after.state.hp,12);assert.equal(after.state.maxHp,manualMaximum?44:47);
 console.log(mode||'normal','artificer 3 → 4, wizard 6 retained, feat → INT → CON, 12/'+after.state.maxHp);
}

async function verifyManualFeat(page,host,before){
 const choice=host.getByRole('combobox',{name:'Что получить'});
 const name=host.getByRole('textbox',{name:'Название черты'});
 const agreed=host.getByRole('checkbox',{name:/Согласовано с мастером/});
 const checked=host.getByRole('checkbox',{name:/Остальные классовые/});
 const preview=host.getByRole('button',{name:'Проверить повышение'});
 const apply=host.getByRole('button',{name:'Подтвердить повышение'});
 const back=host.getByRole('button',{name:'Назад',exact:true});
 const title='Страж перевала';
 await choice.selectOption('manual-feat');
 await name.fill('   ');
 await checked.check();
 await preview.tap();await frame(page);
 assert.equal(await name.getAttribute('aria-invalid'),'true');
 for(const [width,height] of [[820,1180],[390,460],[320,212],[700,350],[1180,820]]){
  await page.setViewportSize({width,height});await frame(page);
  assert.ok(await name.evaluate(hit));
  const bounds=await name.evaluate(el=>{
   const box=el.closest('#dialog-content');
   const frame=box.getBoundingClientRect();
   const footer=box.querySelector('.advancement-wizard-nav').getBoundingClientRect();
   const label=el.parentElement.getBoundingClientRect();
   return [label.top-frame.top,Math.min(frame.bottom,footer.top)-label.bottom];
  });
  assert.ok(bounds.every(px=>px>=-1),width+'×'+height+' '+bounds);
 }
 assert.equal(await host.locator('#advancement-choice-problem').innerText(),'Введи название.');
 await name.fill('Страж леса');
 assert.equal(await host.locator('#advancement-choice-problem').count(),0);
 await agreed.check();
 await back.tap();
 await host.getByRole('button',{name:'Далее →'}).tap();
 assert.equal(await name.inputValue(),'Страж леса');
 assert.ok(await agreed.isChecked());
 await name.fill(title);
 assert.ok(!await agreed.isChecked());
 await agreed.check();
 await choice.selectOption('feat');
 assert.ok(!await agreed.isChecked());
 await choice.selectOption('manual-feat');
 assert.equal(await name.inputValue(),title);
 assert.ok(await agreed.isChecked());
 await checked.check();
 await preview.tap();await apply.waitFor();
 assert.ok((await host.innerText()).includes('Черта: '+title+' · согласовано с мастером.'));
 assert.equal(view.read().revision,before.revision);
 await apply.tap();
 await finishAdvancement(page,host,before);
 await page.reload();await ready(page);
 const after=view.read();
 assert.equal(after.revision,before.revision+1);
 assert.equal(after.characterSheet.level,10);
 assert.deepEqual(after.classFeats,[{classId:'ranger',classLevel:4,name:title,catalogId:null,agreedWithGm:true}]);
 assert.deepEqual(after.multiclassProfile.spellSources,before.multiclassProfile.spellSources);
 console.log(mode||'normal','manual feat, agreement follows name, ranger 3 → 4');
}
async function verifyFeat(page,host,before){
 const ranger=host.getByRole('radio',{name:/Следопыт · Текущий класс/});
 await ranger.locator('..').tap();
 const next=host.getByRole('button',{name:'Далее →'});
 await next.tap();await host.getByText('Хиты за новую ступень').waitFor();
 await next.tap();await host.getByText('Замена известного заклинания').waitFor();
 await next.tap();
 if(manualFeat)return verifyManualFeat(page,host,before);
 await host.getByRole('combobox',{name:'Что получить'}).selectOption('feat');
 const query=host.getByRole('searchbox',{name:/Поиск черты/});
 const picker=host.getByRole('combobox',{name:'Черта',exact:true});
 const id='legacy:2014:mechanic:feat-grappler';
 const reviewed=host.getByRole('checkbox',{name:/Остальные классовые/});
 await reviewed.check();
 for(const [text,field] of [['xyzxyz',query],['Grappler',picker]]){
  await query.fill(text);
  await host.getByRole('button',{name:'Проверить повышение'}).tap();await frame(page);
  assert.equal(await field.getAttribute('aria-invalid'),'true');
  assert.ok(await field.evaluate(hit),'focus must return to the correct visible field');
  assert.match(await host.locator('#advancement-choice-problem').innerText(),field===query?/Измени запрос/:/Выбери черту из списка/);
  assert.equal(view.read().revision,before.revision);
 }
 await reviewed.uncheck();
 await query.focus();
 assert.equal(await host.locator('[aria-invalid=true]').count(),0);
 await page.keyboard.press('Tab');await frame(page);
 assert.ok(await picker.evaluate(hit));
 const prior=await picker.elementHandle();
 const position=await picker.boundingBox();
 await page.keyboard.press('ArrowDown');await frame(page);
 assert.equal(await picker.inputValue(),id);
 assert.ok(await prior.evaluate(hit),'selection replaced or hid the focused control');
 assert.ok(Math.abs((await picker.boundingBox()).y-position.y)<1,'feat picker moved');
 await query.fill('Наблюдательный');
 assert.match(await picker.locator('option:checked').innerText(),/Вне поиска · Борец/);
 await host.getByRole('button',{name:'Назад',exact:true}).tap();
 await next.tap();
 assert.equal(await picker.inputValue(),id);
 assert.equal(await query.inputValue(),'Наблюдательный');
 await verifyReviewWarning(page,host,before);
 await host.getByRole('checkbox',{name:/Остальные классовые/}).check();
 await host.getByRole('button',{name:'Проверить повышение'}).tap();
 const apply=host.getByRole('button',{name:'Подтвердить повышение'});
 await apply.waitFor();
 assert.ok(before.characterStats.abilities.str<13);
 const review=await host.innerText();
 assert.ok(review.includes('Черта: Борец.'));
 assert.match(review,/Черта: Борец[\s\S]*Сила 13/);
 assert.equal(review.split('Сила 13').length,2);
 assert.ok(review.includes('Требование: Сила 13 или выше. У героя '+before.characterStats.abilities.str+'. Выбор доступен.'));
 assert.equal(view.read().revision,before.revision);
 await apply.tap();
 await finishAdvancement(page,host,before);
 await page.reload();await ready(page);
 const after=view.read();
 assert.equal(after.revision,before.revision+1);
 assert.equal(after.characterSheet.level,10);
 assert.deepEqual(after.classFeats,[{classId:'ranger',classLevel:4,catalogId:id,name:'Борец',agreedWithGm:false}]);
 assert.deepEqual(after.multiclassProfile.spellSources,before.multiclassProfile.spellSources);
 console.log(mode||'normal','ranger 3 → 4, feat retained outside search, warning without agreement');
}

async function verifyReplacement(page,host,before,{old,keep,replace,other,otherKey}){
 const ranger=host.getByRole('radio',{name:/Следопыт · Текущий класс/});
 await ranger.waitFor();
 await ranger.locator('..').tap();
 const next=host.getByRole('button',{name:'Далее →'});
 const back=host.getByRole('button',{name:'Назад',exact:true});
 await next.tap();await host.getByText('Хиты за новую ступень').waitFor();
 await next.tap();await frame(page);
 const from=host.getByRole('combobox',{name:'Какое заменить'});
 const to=host.getByRole('combobox',{name:'Какое изучить'});
 const alarm=host.getByRole('checkbox',{name:/Alarm/});
 const dark='srd51:2014:spell:darkvision';
 await alarm.check();
 const original=host.getByRole('searchbox',{name:'Поиск среди известных'});
 const query=host.getByRole('searchbox',{name:'Поиск нового заклинания'});
 await original.fill('goodberry');
 await page.keyboard.press('Tab');await frame(page);
 assert.ok(await from.evaluate(hit));
 await page.keyboard.press('ArrowDown');
 assert.equal(await from.inputValue(),JSON.stringify([old,replace]));
 await page.keyboard.press('Tab');await frame(page);
 assert.ok(await query.evaluate(hit));
 await query.fill('darkvision');
 await page.keyboard.press('Tab');await frame(page);
 assert.ok(await to.evaluate(hit));
 await page.keyboard.press('ArrowDown');
 await query.evaluate(el=>{el.focus();el.setSelectionRange(2,5);});
 for(const [width,height] of [[1512,982],[1180,820],[820,1180],[390,688],[320,460],[700,350],[700,212],[320,460],[820,1180]]){
  await page.setViewportSize({width,height});await frame(page);
  await page.waitForFunction(()=>{
   const el=document.activeElement;
   const box=el.closest('#dialog-content');
   if(!box||el.type!=='search')return false;
   const field=el.getBoundingClientRect(),frame=box.getBoundingClientRect();
   const footer=box.querySelector('.advancement-wizard-nav').getBoundingClientRect();
   return field.top>=frame.top&&field.bottom<=Math.min(frame.bottom,footer.top);
  },null,{timeout:1500});
  assert.ok(await query.evaluate(hit));
  assert.deepEqual(await query.evaluate(el=>[el.value,el.selectionStart,el.selectionEnd]),['darkvision',2,5]);
  assert.ok(await host.evaluate(el=>el.scrollWidth<=el.clientWidth));
  const left=await from.boundingBox(),right=await to.boundingBox();
  if(width>=700){
   assert.ok(right.x>=left.x+left.width);
   assert.ok(Math.abs(right.y-left.y)<1);
  }else assert.ok(right.y>=left.y+left.height);
  assert.equal(await to.inputValue(),dark);
 }
 await original.fill('лечение');
 assert.equal(await to.inputValue(),dark);
 await from.selectOption(JSON.stringify([other,otherKey]));
 assert.equal(await to.inputValue(),'');assert.equal(await query.inputValue(),'');
 await from.selectOption('');
 assert.equal(await query.count(),0);assert.ok(await alarm.isChecked());
 await original.fill('ягоды');
 await from.selectOption(JSON.stringify([old,replace]));
 const error=host.locator('#advancement-replacement-problem');
 for(const [width,height] of [[820,1180],[390,688],[320,460],[700,350],[700,212]]){
  await page.setViewportSize({width,height});await frame(page);
  for(const [id,message] of [['','Выбери замену.'],['srd51:2014:spell:alarm','Уже выбрано выше.']]){
   await to.selectOption(id);
   await next.tap();await frame(page);
   assert.equal(await error.innerText(),message);
   assert.ok(await to.evaluate(hit));
   assert.equal(await to.getAttribute('aria-describedby'),await error.getAttribute('id'));
   assert.ok(await error.evaluate(el=>{
    const range=document.createRange();range.selectNodeContents(el);
    const rect=range.getBoundingClientRect();
    const frame=el.closest('#dialog-content').getBoundingClientRect();
    const footer=el.closest('#class-advancement-host').querySelector('.advancement-wizard-nav').getBoundingClientRect();
    return rect.top>=frame.top&&rect.bottom<=Math.min(frame.bottom,footer.top);
   }),'error clipped at '+width+'×'+height);
   const y=(await to.boundingBox()).y;
   await to.selectOption(dark);await frame(page);
   assert.ok(await error.isHidden());
   assert.equal(await to.getAttribute('aria-invalid'),null);
   assert.ok(Math.abs((await to.boundingBox()).y-y)<1,'field moved at '+width+'×'+height);
   assert.ok(await alarm.isChecked());
  }
 }
 await page.setViewportSize({width:820,height:1180});
 await to.selectOption('srd51:2014:spell:alarm');
 await next.tap();await alarm.uncheck();
 assert.ok(await error.isHidden());
 assert.equal(await to.inputValue(),'srd51:2014:spell:alarm');
 await alarm.check();
 await query.fill('тёмное зрение');
 await to.selectOption(dark);
 await query.fill('не найдено');await original.fill('cure');
 assert.match(await to.locator('option:checked').innerText(),/Вне поиска/);
 await next.tap();await back.tap();
 assert.equal(await query.inputValue(),'не найдено');
 assert.equal(await original.inputValue(),'cure');
 assert.equal(await from.inputValue(),JSON.stringify([old,replace]));
 assert.equal(await to.inputValue(),dark);
 assert.ok(await alarm.isChecked());
 await next.tap();
 await host.getByRole('checkbox',{name:/Остальные классовые/}).check();
 await host.getByRole('button',{name:'Проверить повышение'}).tap();
 const apply=host.getByRole('button',{name:'Подтвердить повышение'});
 await apply.waitFor();
 assert.match(await host.innerText(),/«Чудо-ягоды» → «Тёмное зрение»/);
 assert.equal(view.read().revision,before.revision);
 await apply.tap();
 await finishAdvancement(page,host,before);
 await page.reload();await ready(page);
 const after=view.read();
 assert.equal(after.revision,before.revision+1);
 assert.equal(after.characterSheet.level,11);
 assert.equal(after.state.hp,12);assert.equal(after.state.maxHp,38);
 const sources=after.multiclassProfile.spellSources;
 assert.ok(sources.some(row=>row.catalogId===old&&row.classKey==='profile-wizard'&&row.sourceKey===keep&&row.state==='prepared'));
 assert.ok(!sources.some(row=>row.sourceKey===replace));
 assert.ok(sources.some(row=>row.catalogId===other&&row.sourceKey===otherKey));
 const learned=['srd51:2014:spell:alarm',other,dark];
 assert.deepEqual(sources.filter(row=>row.classKey==='profile-ranger'&&row.state==='known').map(row=>row.catalogId).sort(),learned);
 assert.deepEqual(after.spellbook.map(row=>row.catalogId).sort(),[...learned,old].sort());
 console.log(mode||'normal','ranger 4 → 5, wizard source retained, 12/38');
}

async function verifySearchPositions(page,groups,anchor){
 const positions=()=>Promise.all([...groups.map(([,input])=>input),anchor].filter(Boolean)
  .map(async node=>Math.round((await node.boundingBox()).y)));
 for(const [width,height] of [[820,1180],[390,688],[320,460],[700,212]]){
  await page.setViewportSize({width,height});
  for(const [group,input] of groups){
   const option=group.getByRole('checkbox').first();
   const label=option.locator('..');
   const original=await label.textContent();
   const term=original.split(' / ')[0].split(' · ')[0];
   await input.focus();
   await input.evaluate(el=>el.scrollIntoView({block:'center'}));await frame(page);
   const before=await positions();
   for(const value of ['нет такого заклинания',term,'']){
    await input.fill(value);await frame(page);
    assert.deepEqual(await positions(),before);
    assert.ok(await input.evaluate(el=>document.activeElement===el));
    assert.ok(await group.evaluate(el=>el.scrollWidth<=el.clientWidth));
    if(value===term)assert.equal(await label.textContent(),original);
    if(value.startsWith('нет'))assert.equal(await group.getByRole('checkbox').count(),0);
   }
  }
 }
}

async function verifyWizard(page,host,before){
 await host.getByRole('button',{name:'Далее →'}).tap();
 const book=host.getByRole('group',{name:/Записи в книге/});
 const search=book.getByRole('searchbox');
 await search.waitFor();
 const preview=host.getByRole('button',{name:'Проверить повышение'});
 await verifySearchPositions(page,[[book,search]],preview);
 await page.setViewportSize({width:390,height:688});await frame(page);
 await search.fill('hand burn');
 const hands=book.getByRole('checkbox',{name:/Burning Hands/});
 await hands.check();
 await search.fill('нет совпадений');
 await search.focus();await page.keyboard.press('Tab');await frame(page);
 assert.ok(await hands.evaluate(hit));
 await page.keyboard.press('Space');await frame(page);
 assert.ok(await search.evaluate(el=>document.activeElement===el));
 await search.fill('огненные ладони');await hands.check();
 await search.fill('Alarm');
 await book.getByRole('checkbox',{name:/Alarm/}).check();
 assert.ok(await hands.isChecked());
 await preview.tap();
 const confirm=host.getByRole('button',{name:'Подтвердить повышение'});
 await confirm.waitFor();
 assert.equal(view.read().revision,before.revision);
 await host.getByRole('button',{name:'К изменениям'}).tap();
 assert.equal(await search.inputValue(),'Alarm');
 assert.ok(await hands.isChecked());
 await preview.tap();await confirm.tap();
 await finishAdvancement(page,host,before);
 await page.reload();await ready(page);
 const after=view.read();
 assert.equal(after.revision,before.revision+1);
 assert.equal(after.characterSheet.level,5);
 assert.equal(after.state.hp,12);assert.equal(after.state.maxHp,36);
 assert.deepEqual(after.spellbook.map(row=>row.entry.name.en).sort(),['Alarm','Burning Hands']);
 console.log(mode||'normal','wizard 4 → 5, search, preview, two spells, 12/36');
}

async function verifySpellSearch(page,host,next){
 const book=host.getByRole('group',{name:'Записи в книгу',exact:true});
 const cantrips=host.getByRole('group',{name:'Заговоры',exact:true});
 const search=book.getByRole('searchbox');
 const second=cantrips.getByRole('searchbox');
 const first=book.getByRole('checkbox').first();
 const name=await first.getAttribute('aria-label');
 for(const [width,height,paired] of [[1512,982,true],[1180,820,true],[820,1180,false],[390,688,false]]){
  await page.setViewportSize({width,height});await frame(page);
  const a=await book.boundingBox(),b=await cantrips.boundingBox();
  if(paired){
   assert.equal(a.y,b.y);assert.ok(a.x+a.width<=b.x);
   if(width===1512&&!mode){
    const button=await next.boundingBox();
    assert.ok(button.y+button.height<=height);
   }
  }else assert.ok(a.y+a.height<=b.y);
  assert.ok(await host.evaluate(el=>el.scrollWidth<=el.clientWidth));
 }
 await verifySearchPositions(page,[[book,search],[cantrips,second]]);
 await page.setViewportSize({width:820,height:1180});
 await first.check();
 await search.fill('вне списка');
 await second.fill('другой запрос');
 const back=host.getByRole('button',{name:'Назад',exact:true});
 const checkDraft=async()=>{
  assert.equal(await search.inputValue(),'вне списка');
  assert.equal(await second.inputValue(),'другой запрос');
  assert.equal(await first.getAttribute('aria-label'),name);
  assert.ok(await first.isChecked());
 };
 await next.tap();await back.tap();await checkDraft();
 await back.tap();await back.tap();
 await host.getByRole('radio',{name:/Волшебник · Новый класс/}).waitFor();
 await next.tap();await host.getByText('Требования к классам').waitFor();
 await next.tap();await checkDraft();
 await page.setViewportSize({width:320,height:460});await frame(page);
 await search.focus();await frame(page);
 await page.keyboard.press('Tab');await frame(page);
 assert.ok(await first.evaluate(hit));
 await page.keyboard.press('Space');await frame(page);
 assert.ok(await search.evaluate(el=>document.activeElement===el));
 assert.equal(await book.getByRole('checkbox').count(),0);
 await search.fill('');await second.fill('');
 assert.equal(await first.isChecked(),false);
 await page.setViewportSize({width:820,height:1180});await frame(page);
}

async function verifyEntry(page,host,before){
 const current=host.getByRole('radio',{name:/Воин · Текущий класс · 4 → 5/});
 const wizard=host.getByRole('radio',{name:/Волшебник · Новый класс · 0 → 1/});
 assert.equal(await host.getByRole('radio').count(),13);
 assert.ok(await current.isChecked());
 const next=host.getByRole('button',{name:'Далее →'});
 const correction=host.getByRole('button',{name:'Исправить класс листа'});
 await correction.tap();
 assert.equal(await wizard.count(),0);
 await host.getByRole('radio',{name:/Волшебник · Класс листа/}).locator('..').tap();
 assert.match(await host.innerText(),/«Воин».*«Волшебник»/);
 await host.getByRole('button',{name:'Вернуться к повышению'}).tap();
 assert.ok(await current.isChecked());
 for(const [width,height] of [[820,1180],[1180,820],[390,688],[700,320],[390,288]]){
  await page.setViewportSize({width,height});await frame(page);
  await current.focus();await page.keyboard.press('ArrowLeft');await frame(page);
  assert.ok(await wizard.isChecked());
  const geometry=await wizard.evaluate(el=>{
   const card=el.nextElementSibling,r=card.getBoundingClientRect();
   const button=document.querySelector('[data-advancement-class-navigation] button:last-child');
   const b=button.getBoundingClientRect();
   return [el===document.activeElement,card.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)),r.top,r.bottom,b.top,b.bottom,document.querySelector('#dialog-content').scrollWidth-document.querySelector('#dialog-content').clientWidth];
  });
  const [focused,visible,top,bottom,footer,end,overflow]=geometry;
  assert.ok(focused&&visible&&top>=0&&bottom<=footer&&end<=height&&overflow<=1,
   JSON.stringify({width,height,geometry}));
  for(const name of ['Изменить уровни вручную','Исправить класс листа','Далее →']){
   await page.keyboard.press('Tab');await frame(page);
   assert.ok(await host.getByRole('button',{name}).evaluate(hit),width+' '+name);
  }
 }
 await next.tap();
 await host.getByText(/Новый класс — Волшебник/).waitFor();
 await host.getByRole('button',{name:'К обычному повышению'}).tap();
 await current.waitFor();
 assert.equal(await host.getByRole('radio').count(),13);
 assert.ok(await current.isChecked());
 await wizard.locator('..').tap();
 await next.tap();
 await host.getByText(/Новый класс — Волшебник/).waitFor();
 assert.equal(view.read().revision,before.revision);
 await host.getByRole('button',{name:'Подтвердить состав'}).tap();
 await wizard.waitFor();
 assert.ok(await wizard.isChecked());
 assert.equal(view.read().revision,before.revision+1);
 await next.tap();
 await host.getByText('Требования к классам').waitFor();
 assert.match(await host.innerText(),/Интеллект 13 .*ниже требования/);
 const agreement=host.getByRole('checkbox',{name:/Согласовано с мастером/});
 assert.equal(await agreement.isChecked(),false);
 await agreement.check();
 const back=host.getByRole('button',{name:'Назад',exact:true});
 await back.tap();
 await host.getByRole('radio',{name:/Паладин · Новый класс/}).locator('..').tap();
 await next.tap();
 await agreement.waitFor();
 assert.equal(await agreement.isChecked(),false);
 assert.match(await host.innerText(),/Паладин · Сила 13 .* и Харизма 13 .*ниже требования/);
 await agreement.check();
 await back.tap();
 await wizard.locator('..').tap();
 await next.tap();
 await agreement.waitFor();
 assert.equal(await agreement.isChecked(),false);
 assert.equal(view.read().revision,before.revision+1);
 await agreement.check();
 const method=host.getByRole('combobox',{name:'Способ'});
 const handle=await method.elementHandle();
 await method.focus();
 await method.selectOption('roll');
 const result=host.getByRole('spinbutton',{name:'Результат броска'});
 await result.fill('6');
 await method.focus();
 await method.selectOption('manual');
 assert.ok(await handle.evaluate(hit),'method lost focus');
 const maximum=host.getByRole('spinbutton',{name:'Новый максимум'});
 assert.equal(await maximum.inputValue(),'30');
 const previousSize=page.viewportSize();
 await page.setViewportSize(mode?{width:700,height:320}:{width:390,height:360});
 await maximum.fill('1000');
 await next.tap();await frame(page);
 const error=host.locator('#advancement-hit-points-problem');
 assert.match(await error.innerText(),/от 12 до 999/);
 const checkMaximumError=async()=>{
  assert.ok(await maximum.evaluate(hit),'maximum lost focus');
  assert.ok(await error.evaluate(el=>{
   const r=el.getBoundingClientRect();
   return [r.top+1,r.bottom-1].every(y=>el.contains(document.elementFromPoint(r.left+5,y)));
  }),'maximum error clipped');
 };
 await checkMaximumError();
 await page.setViewportSize({width:320,height:460});await frame(page);
 await next.focus();await next.press('Enter');await frame(page);
 await checkMaximumError();
 assert.ok(await maximum.evaluate(el=>el.getBoundingClientRect().width>=120),'narrow maximum field');
 await maximum.fill('40');
 assert.equal(await error.evaluate(el=>getComputedStyle(el).display),'none');
 await page.setViewportSize(previousSize);await frame(page);
 await method.selectOption('roll');
 assert.equal(await result.inputValue(),'6');
 await method.selectOption('manual');
 assert.equal(await maximum.inputValue(),'40');
 await method.selectOption('fixed');
 assert.equal(await host.getByRole('spinbutton').count(),0);
 await next.tap();
 await host.getByRole('button',{name:'Назад',exact:true}).tap();
 assert.ok(await agreement.isChecked());
 // Exercise both optional choices, including replay of an explicitly agreed exception.
 const agreed=lost;
 if(!agreed)await agreement.uncheck();
 assert.equal(view.read().characterSheet.level,4);
 assert.equal(view.read().revision,before.revision+1);
 await page.setViewportSize({width:820,height:1180});
 await next.tap();await frame(page);
 await verifySpellSearch(page,host,next);
 assert.equal(view.read().revision,before.revision+1);
 const picked=[];
 for(const [title,count] of [['Записи в книгу',6],['Заговоры',3]]){
  const boxes=host.getByRole('group',{name:title,exact:true}).getByRole('checkbox');
  assert.ok(await boxes.count()>=count);
  for(let i=0;i<count;i++){
   const box=boxes.nth(i);
   const name=await box.getAttribute('aria-label');
   picked.push(name.split(' / ')[0].split(' · ')[0]);
   await box.check();
  }
 }
 await next.tap();
 await host.getByRole('checkbox',{name:/Остальные классовые/}).check();
 await host.getByRole('button',{name:'Проверить повышение'}).tap();await frame(page);
 const apply=host.getByRole('button',{name:'Подтвердить повышение'});
 await apply.waitFor();
 assert.equal(view.read().revision,before.revision+1);
 assert.match(await host.innerText(),/Максимум хитов: 30 → 36/);
 const summary=await host.innerText();
 assert.match(summary,/Интеллект 13 .*ниже требования/);
 assert.equal(summary.includes('Вступление в класс согласовано с мастером.'),agreed);
 await apply.tap();
 await finishAdvancement(page,host,before);
 await page.reload();await ready(page);
 const after=view.read();
 assert.equal(after.revision,before.revision+2);
 assert.equal(after.characterSheet.level,5);
 assert.equal(after.state.hp,12);assert.equal(after.state.maxHp,36);
 assert.deepEqual(after.spellbook.map(row=>row.entry.name.ru).sort(),picked.sort());
 const entries=view.exportActive('with-multiclass').classGraph.eventReviews.filter(row=>row.review.entry);
 assert.equal(entries.length,1);
 assert.equal(entries[0].review.agreedWithGm,agreed);
 assert.equal(entries[0].review.entry.requirements.length,1);
 await page.locator('#advance-class').tap();
 await host.getByRole('radio',{name:/Воин · Текущий класс · 4 → 5/}).waitFor();
 await host.getByRole('radio',{name:/Волшебник · Текущий класс · 1 → 2/}).waitFor();
 console.log(mode||'normal','13 cards, correction, 5 sizes, fighter 4 + wizard 1, nine spells, 12/36');
}

async function verifyRoll(page,host,before,l){
 await page.setViewportSize({width:1512,height:982});await frame(page);
 const width=async()=>Math.round((await l('#dialog').boundingBox()).width);
 assert.equal(await width(),980);
 await host.getByRole('button',{name:'Далее →'}).tap();
 await host.locator('select:has(option[value="roll"])').waitFor();
 await frame(page);assert.equal(await width(),980);
 const roll=host.locator('[name=hpRoll]'),preview=host.getByRole('button',{name:'Проверить повышение'});
 const method=host.locator('[name=hpMethod]');
 const box=await method.boundingBox();
 assert.ok(box.y>=0&&box.y+box.height<=982);
 await method.selectOption('roll');await frame(page);
 assert.equal((await method.boundingBox()).width,box.width);
 assert.ok((await roll.boundingBox()).y<box.y+box.height);
 await roll.fill('5');
 for(const [width,height] of [[1180,820],[700,212],[390,288],[820,1180]]){
  await page.setViewportSize({width,height});await frame(page);
  assert.equal(await roll.inputValue(),'5');
  assert.ok(await roll.evaluate(hit),width+' focus');
  if(height>300){
   // Simulate reduced visible space. This is not a real keyboard.
   await page.evaluate(()=>{
    Object.defineProperty(visualViewport,'height',{configurable:true,value:Math.floor(innerHeight*.55)});
    visualViewport.dispatchEvent(new Event('resize'));
   });
   await frame(page);
   assert.ok(await roll.evaluate(hit),width+' reduced focus');
   assert.ok(await roll.evaluate(n=>n.getBoundingClientRect().bottom<=visualViewport.height+1),width+' keyboard edge');
   await page.evaluate(()=>{delete visualViewport.height;visualViewport.dispatchEvent(new Event('resize'))});
   await frame(page);
  }
 }
 const back=host.getByRole('button',{name:'К изменениям'}),confirm=host.getByRole('button',{name:'Подтвердить повышение'});
 let revision=before.revision,hp=12;
 async function verifyConflict(action,expectedRoll){
  const other=await page.context().newPage();
  other.setDefaultTimeout(5000);
  try{
   await other.goto(origin+'/#hero');await ready(other);
   await other.locator('#workspace-health').tap();
   await other.locator('#hp-value').fill('3');
   await Promise.all([other.waitForResponse(origin+'/api/resources/change'),other.locator('#hp-value').press('Enter')]);
   await ready(other);
  }finally{await other.close();}
  revision++;
  hp-=3;
  assert.equal(view.read().revision,revision);
  assert.equal(view.read().state.hp,hp);
  const path=action===preview?'preview':'apply';
  const [response]=await Promise.all([page.waitForResponse(origin+'/api/class-advancement/'+path),action.tap()]);
  assert.equal(response.status(),409);
  const refresh=host.getByRole('button',{name:'Обновить план'});
  await refresh.waitFor();await frame(page);
  assert.ok(await refresh.evaluate(hit));
  assert.equal(await confirm.isVisible(),false);
  assert.doesNotMatch(await host.innerText(),/30 → (37|38)/);
  assert.equal(view.read().revision,revision);
  assert.equal(view.read().characterSheet.level,4);
  await refresh.tap();await preview.waitFor();
  assert.equal(await roll.inputValue(),expectedRoll);
 }

 if(flags.includes('--bind')){
  await page.setViewportSize({width:700,height:212});await frame(page);
  await host.locator('.advancement-resource').filter({hasText:'Второе дыхание'}).locator('select').selectOption('create');
  await host.getByRole('button',{name:'Подключить выбранные ресурсы'}).tap();
  await host.getByText(/Ресурсы подключены/).waitFor();await frame(page);
  assert.ok(await host.locator('[data-advancement-plan]').evaluate(hit));
  assert.equal(await roll.inputValue(),'5');
  assert.equal(await method.inputValue(),'roll');
  revision++;
  assert.equal(view.read().revision,revision);
  assert.equal(view.read().characterSheet.level,4);
  assert.equal(view.read().state.maxHp,30);
 }
 await host.getByText('Проверил: Дополнительная атака',{exact:true}).tap();
 if(flags.includes('--conflict')){
  await host.getByRole('button',{name:'К выбору класса'}).tap();
  const fighter=host.getByRole('radio',{name:/Воин · Текущий класс/});
  await fighter.waitFor();
  assert.ok(await fighter.isChecked());
  await host.getByRole('button',{name:'Далее →'}).tap();
  await roll.waitFor();
  assert.equal(await roll.inputValue(),'5');
  assert.equal(view.read().revision,before.revision);
  await verifyConflict(preview,'5');
 }
 await preview.tap();await host.getByText('К изменениям',{exact:true}).waitFor();assert.match(await host.innerText(),/30 → 37/);
 assert.equal(view.read().revision,revision);
 await back.tap();await roll.fill('6');await frame(page);
 assert.equal(await confirm.isVisible(),false);
 assert.doesNotMatch(await host.innerText(),/30 → 37/);
 await preview.tap();await confirm.waitFor();
 assert.match(await host.innerText(),/30 → 38/);
 assert.equal(view.read().revision,revision);
 if(flags.includes('--conflict')){
  await verifyConflict(confirm,'6');
  await preview.tap();await confirm.waitFor();
  assert.match(await host.innerText(),/30 → 38/);
  assert.equal(view.read().revision,revision);
 }
 await confirm.tap();await l('dialog[open]').waitFor({state:'hidden'});await ready(page);
 await page.reload();await ready(page);
 assert.equal((await l('#workspace-health strong').innerText()).replace(/\s/g,''),hp+'/38');
 const after=view.read();
 assert.equal(after.revision,revision+1);
 assert.equal(after.characterSheet.level,5);
 assert.equal(after.state.hp,hp);assert.equal(after.state.maxHp,38);
 console.log(mode||'normal','fighter 4 → 5, preview 37 → 38, HP '+hp+'/38',after.revision-before.revision,'writes');
}
