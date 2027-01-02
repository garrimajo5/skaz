import {readFileSync} from 'node:fs';
import {bundledCatalog} from '../server/bundled-catalog.mjs';
const profileRulesSource=await readFile(new URL('../client/profile-rules.js',import.meta.url),'utf8');
import test from 'node:test';import assert from 'node:assert/strict';import vm from 'node:vm';import{readFile}from'node:fs/promises';
const castingSource=await readFile(new URL('../client/casting.js',import.meta.url),'utf8');
const factsSource=await readFile(new URL('../client/spell-facts.js',import.meta.url),'utf8');
const artSource=await readFile(new URL('../client/art.js',import.meta.url),'utf8');
const itemChargesSource=await readFile(new URL('../client/item-charges.js',import.meta.url),'utf8');
const sheetSource=await readFile(new URL('../client/character-sheet.js',import.meta.url),'utf8');
const presentationSource=await readFile(new URL('../client/play-presentation.js',import.meta.url),'utf8');
const source=await readFile(new URL('../client/play.js',import.meta.url),'utf8');
const uiSource=await readFile(new URL('../client/ui.js',import.meta.url),'utf8');
test('shared spell shows server stats, manual fallback and a nonblocking warning independently of the selected slot',()=>{
 const preview=vm.runInNewContext(presentationSource+';SkazPlayPresentation.sourcePreview');
 assert.equal(preview({source:{dc:16},plan:{mode:'slots'}},true,{level:4}),'СЛ 16 · −1 ячейка · 4 круг');
 const result={source:{dc:13,attack:0},plan:{mode:'slots',notice:'above-own-class-circle'},sourceWarnings:['class-list']};
 assert.equal(preview(result,true),'СЛ 13 · Атака +0 · Круг выше доступного классу · Проверь список заклинаний класса · Выбери ячейку');
 assert.match(preview({...result,sourceWarningAccepted:true},false),/Согласовано с мастером · Нет доступных/);
 assert.equal(preview({source:null,plan:{mode:'manual'}},false),'Источник требует сверки. Доступен ручной выбор.');
 assert.equal(preview({source:{attack:-1},plan:{mode:'cantrip'}},false),'Атака -1 · Заговор без расхода ячейки');
});

function harness({selectionStatus,sheetSaveStatus,spellLearning=null,questRequest=null,dialog=null,openBestiary=null,environment={}}={}){const elements=new Map(dialog?[['dialog',dialog]]:[]),handlers={},requests=[],reads=[],spends=[],casts=[],chargeEdits=[],chargeReturnTargets=[],memory=new Map();let snapshot='a',owner='hero-a',html='',nativeCancel=null,modalReturn=null;const lists=['spells','items','scopes'].map(kind=>({dataset:{playList:kind},scrollTop:0,scrollLeft:0,scrollWidth:405,clientWidth:328,querySelector:()=>null}));const get=id=>{if(!elements.has(id))elements.set(id,{innerHTML:'',value:'',textContent:'',open:true,querySelector:selector=>id==='play-content'&&selector==='[data-play-list="scopes"]'?lists[2]:null,focus(){},scrollIntoView(){},setAttribute(name,value){this[name]=value;}});return elements.get(id);};
 const context=vm.createContext({requestAnimationFrame:callback=>queueMicrotask(callback),...environment,structuredClone,CSS:{escape:String},crypto:{randomUUID:()=> 'test-manual-cast'},page:'play',location:{protocol:'http:'},state:{profile:{name:'Hero'},journal:[],notes:[],hp:20,maxHp:38,slots:{1:0,2:2,3:1}},sessionStorage:{getItem:k=>memory.get(k),setItem:(k,v)=>memory.set(k,v)},queueMicrotask,URLSearchParams,AbortSignal,revealConsumablesFocus(){},
 document:{body:{closest:()=>null},getElementById:get,querySelectorAll:selector=>selector==='[data-play-list]'?lists:[],addEventListener:(event,fn)=>handlers[event]=fn},modal:(value,{onCancel=null,focusReturn=null,revealFocusOnResize=false}={})=>{html=value;nativeCancel=onCancel;modalReturn=focusReturn;get('dialog').open=true;get('dialog').revealFocusOnResize=revealFocusOnResize;},closeModal:()=>get('dialog').open=false,toast(){},go:value=>context.page=value,
 SkazCatalog:{readSnapshot:(...args)=>reads.push(args),openBestiary},SkazStorage:{selectionStatus,sheetSaveStatus,historyAvailable:()=>true,spellLearningMode:()=>spellLearning,snapshotKey:()=>snapshot,contextKey:()=>owner,stats:()=>({armorClass:14,initiative:2,speed:30,abilities:{str:8,dex:14,con:14,int:12,wis:10,cha:18}}),sheet:()=>null,editable:()=>true,canResource:()=>true,castSpell:(...args)=>casts.push(args),editCharges:(item,{focusReturn}={})=>{chargeEdits.push(item);chargeReturnTargets.push(focusReturn);},spellbookData:()=>new Promise((resolve,reject)=>requests.push({kind:'book',resolve,reject})),questsData:questRequest,inventoryData:()=>new Promise((resolve,reject)=>requests.push({kind:'items',resolve,reject})),spendInventoryOne:async(...args)=>spends.push(args)},fetch:url=>new Promise(resolve=>requests.push({kind:'search',url,resolve}))});vm.runInContext(castingSource,context);vm.runInContext(factsSource,context);const facts=vm.runInContext('SkazSpellFacts',context),factsCalls=[],summary=facts.summary;facts.summary=(...args)=>{factsCalls.push(args);return summary(...args);};vm.runInContext(artSource,context);vm.runInContext(itemChargesSource,context);vm.runInContext(profileRulesSource,context);vm.runInContext(sheetSource,context);vm.runInContext(presentationSource,context);if(!environment.SkazUI)vm.runInContext(uiSource,context);vm.runInContext(source,context);return{setFeats:(feats,read)=>{context.SkazStorage.classFeats=()=>feats;context.SkazCatalog.reviewedFeatText=read;},factsCalls,ui:vm.runInContext('SkazUI',context),document:context.document,setResourceLists:lists=>{context.SkazStorage.playResourceLists=()=>lists;},setSession:(active,title)=>{context.SkazStorage.currentSession=()=>active;context.SkazStorage.sessionTitle=()=>title;},setSlots:v=>context.state.slots=v,setHp:v=>context.state.hp=v,setSheet:v=>context.SkazStorage.sheet=()=>v,api:vm.runInContext('SkazPlay',context),get,requests,reads,spends,casts,chargeEdits,chargeReturnTargets,memory,lists,routeVersion:()=>context.routeVersion,setRouteVersion:value=>{context.routeVersion=value;},scroll:(index,position)=>{const list=lists[index];list[list.dataset.playList==='scopes'?'scrollLeft':'scrollTop']=position;handlers.scroll({target:list});},html:()=>html,modalReturn:()=>modalReturn,cancelDialog:()=>nativeCancel?.(),concentration:(value,checks=[])=>{context.state.concentration=value;context.state.concentrationChecks=checks;},context:(s,o=s)=>{snapshot=s;owner=o;},page:()=>context.page,setPage:value=>{context.page=value;},selectCast:(id,value)=>handlers.change({target:{dataset:{playCastSelect:id},value}}),click:(id,dataset={},button={id,dataset,focus(){}})=>handlers.click({target:{closest:()=>button}})};
}
const tick=()=>new Promise(resolve=>setImmediate(resolve));
test('play art keeps spell circle, stable action IDs and item quantity independent of image loading',async()=>{
 const h=harness(),s=spell('fireball',3);s.entry.kind='spell';s.entry.spell.castingTime='1 действие';
 const item={catalogId:'potion',quantity:2,entry:{id:'potion',kind:'item',name:{ru:'Potion'},item:{type:'potion'}}};
 await loaded(h,[s],[item]);const html=h.get('play-content').innerHTML;
 assert.match(html,/data-skaz-art="fireball"/);assert.match(html,/aria-label="3 круг">3/);assert.match(html,/data-play-cast="fireball"/);
 assert.match(html,/data-skaz-art="potion"/);assert.match(html,/×2/);assert.match(html,/data-play-spend="potion"[^>]*><small class="play-price-caption" aria-hidden="true">Цена<\/small><small class="play-cost">1 предмет<\/small><span class="play-command-label">Списать<\/span>/);
 assert.equal(h.requests.filter(r=>r.kind==='search').length,0);assert.equal(h.casts.length,0);assert.equal(h.spends.length,0);
 await h.click('',{playRead:'item',id:'potion'});assert.equal(h.reads[0][0],item.entry);
});
test('one charged item presents its numeric remainder and shared maximum without treating zero as unknown',async()=>{
 const h=harness();
 const item=(id,value)=>({catalogId:id,quantity:1,chargeCounts:[value],entry:{id,kind:'item',name:{ru:id},item:{type:'wand',charges:{max:7}}}});
 await loaded(h,[],[item('zero',0),item('remaining',4),item('exception',8),item('unknown',null)]);
 const html=h.get('play-content').innerHTML;
 for(const [value,compact] of [[0,'0/7'],[4,'4/7'],[8,'8/7']]){
  assert.ok(html.includes('заряды '+value+' из 7'));
  assert.ok(html.includes('aria-hidden="true">×1 · '+compact+'</span>'));
 }
 assert.ok(html.includes('заряды не указаны'));
 assert.equal((html.match(/Указать заряды/g)||[]).length,2);
 assert.equal(h.chargeEdits.length,0);
});
test('Quick Access shows a single charged item without rounding, aggregating copies or retaining an old hero result',async()=>{
 const item=(id='one',count=4,quantity=1,maximum=7)=>({
  catalogId:id,quantity,chargeCounts:[count],
  entry:{id,kind:'item',name:{ru:id},item:{type:'wand',charges:{max:maximum}}}
 });
 for(const [entries,copy,marks,filled] of [
  [[item('<one>')],/4 <small>\/ 7<\/small>/,7,4],
  [[item('zero',0)],/0 <small>\/ 7<\/small>/,7,0],
  [[item('over',8)],/8 <small>\/ 7<\/small>/,7,7],
  [[item('unknown',null)],/Не указаны/,0,0],
  [[item('large',11,1,30)],/11 <small>\/ 30<\/small>/,0,0],
  [[item('copies',4,2)],/^$/,0,0],
  [[item('one'),item('other')],/^$/,0,0],
 ]){
  const h=harness(),summary=h.get('play-quick-item-charges');
  let writes=0,html='';
  Object.defineProperty(summary,'innerHTML',{
   get:()=>html,set(value){html=value;writes++;}
  });
  await loaded(h,[],entries);
  assert.match(summary.innerHTML,copy);
  assert.doesNotMatch(summary.innerHTML,/<one>/);
  assert.equal((summary.innerHTML.match(/<\/span>/g)||[]).length,marks===0?(summary.innerHTML?1:0):marks+1);
  const confirmedWrites=writes;
  h.api.view();
  assert.equal(writes,confirmedWrites);
  assert.equal((summary.innerHTML.match(/class="filled"/g)||[]).length,filled);
  h.context('new hero');h.api.view();await tick();
  assert.equal(summary.innerHTML,'');
 }
});

const spell=(id,level=1,status='prepared')=>({catalogId:id,status,entry:{id,name:{ru:id,en:id},spell:{level}}});
async function loaded(h,book=[],items=[]){h.api.view();await tick();h.requests.find(r=>r.kind==='book').resolve({entries:book});h.requests.find(r=>r.kind==='items').resolve({entries:items});await tick();}

test('play lists expose all fourteen prepared spells and consumables without pagination',async()=>{
 const h=harness();const items=Array.from({length:14},(_,i)=>({catalogId:'item'+i,quantity:1,entry:{name:{ru:'Potion '+i},item:{type:'potion'}}}));
 await loaded(h,[...Array.from({length:14},(_,i)=>spell('Spell '+i)),spell('Cantrip',0,'known'),spell('Unprepared',2,'known')],items);
 const html=h.get('play-content').innerHTML;assert.match(html,/Cantrip/);assert.doesNotMatch(html,/Unprepared|data-play-page|Назад|Дальше|Импорт|Демо/);
 for(let i=0;i<14;i++){assert.ok(html.includes('data-id="Spell '+i+'"'));assert.ok(html.includes('data-play-spend="item'+i+'"'));}
 // Keep both regions available for focus recovery without extra Tab stops.
 for(const kind of ['spells','items']){
  assert.match(html,new RegExp('tabindex="-1" role="region" aria-label="[^"]+" data-play-list="'+kind+'"'));
 }
});
test('empty play panels have one preparation action and no blank list or pager',async()=>{
 const h=harness();await loaded(h);const html=h.get('play-content').innerHTML;
 assert.equal((html.match(/class="panel play-empty"/g)||[]).length,3);assert.doesNotMatch(html,/class="play-list"|data-play-page/);
 await h.click('',{playPrepare:'spells'});assert.equal(h.page(),'spells');
});

test('the consumables shortcut keeps its place through retry and forwards focus into the empty inventory action',async()=>{
 const h=harness(),root=h.get('play-content'),doc=h.document;
 h.get('dialog').open=false;
 const heading=h.get('play-consumables-title'),add=h.get('play-prepare-inventory');
 const get=doc.getElementById;
 let markup='';
 Object.assign(heading,{id:'play-consumables-title',dataset:{},closest:()=>root,focus:()=>{doc.activeElement=heading;}});
 add.focus=()=>{doc.activeElement=add;};
 Object.defineProperty(root,'innerHTML',{
  get:()=>markup,
  set(value){
   if(doc.activeElement===heading)doc.activeElement=doc.body;
   markup=value;
  }
 });
 doc.getElementById=id=>id==='play-consumables-title'?(markup.includes('id="play-consumables-title"')?heading:null):get(id);
 doc.querySelector=selector=>selector==='.play-screen #play-consumables-title'?doc.getElementById('play-consumables-title'):null;

 h.api.view();await tick();
 h.requests[0].resolve({entries:[spell('Known spell')]});await tick();
 assert.doesNotMatch(markup,/id="play-show-consumables"/);

 h.requests[1].reject(Object.assign(Error('temporary'),{status:503}));await tick();
 assert.match(markup,/id="play-show-consumables"/);
 await h.click('play-show-consumables');
 assert.equal(doc.activeElement,heading);

 await h.click('play-retry');await tick();
 assert.match(markup,/id="play-show-consumables"/);
 await h.click('play-show-consumables');
 assert.equal(doc.activeElement,heading);
 h.requests.at(-1).resolve({entries:[]});await tick();
 assert.equal((markup.match(/id="play-show-consumables"/g)||[]).length,1);
 assert.match(markup,/id="play-prepare-inventory"/);
 assert.doesNotMatch(markup,/id="play-consumables-title"/);
 assert.equal(doc.activeElement,add);
 await h.click('play-show-consumables');
 assert.equal(doc.activeElement,add);
 await h.click('play-prepare-inventory',{playPrepare:'inventory'});
 assert.equal(h.page(),'inventory');
});

test('rebuilding an empty spell and consumable list keeps focus in the consumables section',async()=>{
 const h=harness(),doc=h.document;
 h.get('dialog').open=false;
 await loaded(h);
 const original={
  id:'',dataset:{playSpend:'last-potion'},
  closest:selector=>['.play-screen','.play-item'].includes(selector)?original:null,
 };
 const heading=h.get('play-consumables-title'),add=h.get('play-prepare-inventory');
 const get=doc.getElementById;
 let hasItems=false;
 doc.getElementById=id=>id==='play-consumables-title'?(hasItems?heading:null):get(id);
 doc.querySelector=()=>null;
 heading.focus=()=>{doc.activeElement=heading;};
 add.focus=()=>{doc.activeElement=add;};
 for(const [items,sameGame,expected] of [
  [false,true,add],[true,true,heading],[false,false,doc.body],
 ]){
  hasItems=items;
  h.context('a','hero-a');
  doc.activeElement=original;
  h.api.captureFocus();
  doc.activeElement=doc.body;
  if(!sameGame)h.context('b','hero-b');
  h.api.restoreFocus();
  assert.equal(doc.activeElement,expected);
 }
});

test('the first confirmed game list is usable while the other list waits',async()=>{
 const potion={catalogId:'potion',quantity:2,entry:{name:{ru:'Зелье'},item:{type:'potion'}}};
 const supply={book:{entries:[spell('Готовый заговор',0,'known')]},items:{entries:[potion]}};
 for(const waiting of ['book','items']){
  const h=harness(),root=h.get('play-content');
  h.api.view();await tick();
  const confirmed=waiting==='book'?'items':'book';
  h.requests.find(r=>r.kind===confirmed).resolve(supply[confirmed]);await tick();
  assert.match(root.innerHTML,confirmed==='book'?/Готовый заговор/:/data-play-spend="potion"/);
  assert.match(root.innerHTML,waiting==='book'?/Открываем книгу заклинаний/:/Открываем расходники/);
  assert.doesNotMatch(root.innerHTML,waiting==='book'?/data-play-prepare="spells"/:/data-play-prepare="inventory"/);
  assert.doesNotMatch(root.innerHTML,/id="play-retry"/);
  h.requests.find(r=>r.kind===waiting).resolve(supply[waiting]);await tick();
  assert.match(root.innerHTML,/Готовый заговор/);
  assert.match(root.innerHTML,/data-play-spend="potion"/);
  assert.doesNotMatch(root.innerHTML,/Открываем книгу заклинаний|Открываем расходники/);
 }
});

test('a later list response restores keyboard focus on already known empty-list actions',async()=>{
 for(const [known,section] of [['book','spells'],['items','inventory']]){
  const h=harness(),doc=h.document,root=h.get('play-content');
  const id='play-prepare-'+section;
  const makeButton=()=>({id,dataset:{playPrepare:section},closest:()=>root,focus(){doc.activeElement=this;}});
  let button,markup='';
  Object.defineProperty(root,'innerHTML',{get:()=>markup,set(value){
   if(button&&doc.activeElement===button)doc.activeElement=doc.body;
   markup=value;button=markup.includes('id="'+id+'"')?makeButton():undefined;
  }});
  doc.querySelector=s=>s==='.play-screen #'+id?button:null;
  h.get('dialog').open=false;
  h.api.view();await tick();
  h.requests.find(r=>r.kind===known).resolve({entries:[]});await tick();
  button.focus();const original=button;
  h.requests.find(r=>r.kind!==known).resolve({entries:[]});await tick();
  assert.notEqual(button,original);
  assert.equal(doc.activeElement,button);
 }
});

test('return to play while saving the sheet waits for confirmation and distinguishes access failures',async()=>{
 let status='saving';
 const h=harness({sheetSaveStatus:()=>status});
 h.api.view();await tick();
 const root=h.get('play-content'),panel=h.get('play-selection-notice');
 assert.match(root.innerHTML,/Сохраняем лист персонажа/);
 assert.doesNotMatch(root.innerHTML,/Проверь соединение|play-retry|play-selection-menu/);
 for(const [state,text] of [['pending',/Сохранение листа не подтверждено/],['saving',/Сохраняем лист/],
  ['conflict',/Сверь изменения/],['denied',/Нет доступа к изменению листа/]]){
  status=state;
  h.api.updateSelectionNotice();
  assert.match(panel.innerHTML,text);
  assert.equal(panel.innerHTML.includes('play-selection-menu'),status==='pending');
 }
 assert.equal(h.requests.length,0);
});

test('selection notice follows a retry without reloading lists or leaving a stale button',()=>{
 let status='pending';
 const h=harness({selectionStatus:()=>status}),panel=h.get('play-selection-notice');
 for(const [state,text] of [['pending',/Открыть меню СКАЗ/],['saving',/Переключаем игру/],
  ['conflict',/Сверь изменения/],['pending',/Открыть меню СКАЗ/],['denied',/Нет доступа/]]){
  status=state;
  h.api.updateSelectionNotice();
  assert.match(panel.innerHTML,text);
  assert.equal(panel.innerHTML.includes('play-selection-menu'),status==='pending');
 }
 assert.equal(h.requests.length,0);
});

test('an explicit denied fragment clears already shown lists and suppresses late successes',async()=>{
 for(const order of ['success-first','denial-first']){
  const h=harness(),root=h.get('play-content');
  h.api.view();await tick();
  const book=h.requests.find(r=>r.kind==='book'),items=h.requests.find(r=>r.kind==='items');
  const success=()=>book.resolve({entries:[spell('Список до отзыва')]});
  const denial=()=>items.reject(Object.assign(Error('access changed'),{status:403}));
  if(order==='success-first'){success();await tick();assert.match(root.innerHTML,/Список до отзыва/);denial();}
  else{denial();await tick();success();}
  await tick();
  assert.match(root.innerHTML,/Игровые списки недоступны/);
  assert.doesNotMatch(root.innerHTML,/Список до отзыва|data-play-cast|data-play-spend/);
 }
});

test('the working book or inventory remains available and retries only the failed list',async()=>{
 const potion={catalogId:'potion',quantity:2,entry:{name:{ru:'Зелье'},item:{type:'potion'}}};
 for(const missing of ['book','items']){
  const h=harness(),root=h.get('play-content');
  h.api.view();await tick();
  const supply={book:{entries:[spell('Available spell')]},items:{entries:[potion]}};
  for(const request of h.requests){
   if(request.kind===missing)request.reject(Object.assign(Error('temporarily unavailable'),{status:503}));
   else request.resolve(supply[request.kind]);
  }
  await tick();
  const kept=missing==='book'?/data-play-spend="potion"/:/Available spell/;
  const badHeading=missing==='book'?/Книга заклинаний недоступна/:/Расходники недоступны/;
  const hiddenPreparation=missing==='book'?/data-play-prepare="spells"/:/data-play-prepare="inventory"/;
  assert.match(root.innerHTML,kept);
  assert.match(root.innerHTML,badHeading);
  assert.ok(root.innerHTML.search(kept)<root.innerHTML.search(badHeading));
  assert.doesNotMatch(root.innerHTML,hiddenPreparation);
  await h.click('play-retry');await tick();
  assert.match(root.innerHTML,kept);
  assert.match(root.innerHTML,/Повторяем загрузку/);
  assert.ok(root.innerHTML.search(kept)<root.innerHTML.indexOf('Повторяем загрузку'));
  assert.match(root.innerHTML,/<button id="play-retry"[^>]* disabled>/);
  assert.equal(h.requests.length,3);
  assert.equal(h.requests.at(-1).kind,missing);
  h.requests.at(-1).resolve(supply[missing]);await tick();
  assert.match(root.innerHTML,/data-play-spend="potion"/);
  assert.match(root.innerHTML,/Available spell/);
  assert.doesNotMatch(root.innerHTML,/play-retry|Повторяем загрузку/);
 }
});

test('resource updates keep a completed partial error and restart only a pending peer read',async()=>{
 for(const missing of ['book','items']){
  const h=harness(),root=h.get('play-content');
  const potion={catalogId:'potion',quantity:2,entry:{name:{ru:'Potion'},item:{type:'potion'}}};
  const lists={book:[spell('Prepared spell')],items:[potion],status:'ready'};
  const partial=missing==='book'?/Расходники и заряды/:/Prepared spell/;
  const main={querySelector:()=>({querySelector:()=>null})};
  root.querySelectorAll=()=>[];
  h.document.createElement=()=>({content:{querySelectorAll:()=>[],querySelector:()=>null}});
  h.setResourceLists(lists);
  h.api.view();
  await tick();
  for(const read of h.requests){
   if(read.kind===missing)read.reject(Object.assign(Error('unavailable'),{status:503}));
   else read.resolve({entries:lists[read.kind]});
  }
  await tick();
  const rendered=root.innerHTML;
  assert.match(rendered,partial);
  assert.match(rendered,/id="play-retry"/);

  h.context('optimistic-resource','hero-a');
  assert.equal(h.api.updateResources(main),true);
  assert.equal(root.innerHTML,rendered);
  assert.equal(h.requests.length,2);

  await h.click('play-retry');
  const obsolete=h.requests.at(-1);
  assert.equal(obsolete.kind,missing);
  const waiting=root.innerHTML;
  h.context('changing-resource','hero-a');
  assert.equal(h.api.updateResources(main),true);
  assert.equal(h.requests.length,3);
  h.context('confirmed-resource','hero-a');
  assert.equal(h.api.updateResources(main,true),true);
  assert.equal(root.innerHTML,waiting);
  assert.equal(h.requests.length,4);
  const current=h.requests.at(-1);
  assert.equal(current.kind,missing);
  obsolete.reject(Object.assign(Error('previous revision'),{status:409}));
  await tick();
  assert.equal(root.innerHTML,waiting);
  current.reject(Object.assign(Error('access revoked for this snapshot'),{status:403}));
  await tick();
  assert.match(root.innerHTML,/Игровые списки недоступны/);
  assert.doesNotMatch(root.innerHTML,/data-play-read/);
  assert.equal(h.api.updateResources(main),false);
 }
});

test('adding a prepared spell keeps the existing rows and item buttons mounted',async()=>{
 const h=harness({environment:{SkazIcons:{mount:node=>{node.iconsMounted=true;}}}});
 const makeRow=(id,kind='spell',name=null)=>{
  const button={dataset:{id,playRead:kind},querySelector:()=>null,classList:{contains:()=>false},
   getAttribute:()=>name,setAttribute(attribute,value){assert.equal(attribute,'aria-label');name=value;},
   removeAttribute(attribute){assert.equal(attribute,'aria-label');name=null;}};
  const row={dataset:{},button,querySelector:selector=>selector==='[data-play-read="spell"]'?button:null};
  button.parentElement=row;
  return row;
 };
 const liveHeading={dataset:{playSpellGroup:'action'}},liveFirst=makeRow('first','spell','Карточка 1'),liveLast=makeRow('last','spell','старое имя');
 const normalItem=makeRow('potion','item');
 const nodes=[liveHeading,liveFirst,liveLast];
 const into={children:nodes,insertBefore(node,anchor){
  nodes.splice(anchor===null?nodes.length:nodes.indexOf(anchor),0,node);
 }};
 const draftHeading={dataset:{playSpellGroup:'action'}},added=makeRow('added');
 const draft={children:[draftHeading,makeRow('first','spell','Карточка 2'),added,makeRow('last')]};
 const section='[data-play-list="spells"]';
 const mounted=h.get('play-content');
 mounted.querySelector=selector=>selector===section?into:null;
 mounted.querySelectorAll=()=>[...nodes.filter(node=>node.button).map(node=>node.button),normalItem.button];
 h.document.createElement=()=>({content:{
  querySelector:selector=>selector===section?draft:null,
  querySelectorAll:()=>[...draft.children.filter(node=>node.button).map(node=>node.button),makeRow('potion','item').button],
 }});
 const potion={catalogId:'potion',quantity:1,entry:{name:{ru:'Зелье'},item:{type:'potion'}}};
 await loaded(h,[spell('first'),spell('last')],[potion]);
 h.setResourceLists({book:[spell('first'),spell('added'),spell('last')],items:[potion],status:'ready'});
 h.context('after-advancement','hero-a');
 const main={querySelector:()=>({querySelector:()=>null})};
 h.document.activeElement=liveFirst.button;
 assert.equal(h.api.updateResources(main,true),true);
 assert.deepEqual(nodes,[liveHeading,liveFirst,added,liveLast]);
 assert.equal(h.document.activeElement,liveFirst.button);
 assert.equal(added.iconsMounted,true);
 assert.equal(liveFirst.iconsMounted,undefined);
 assert.equal(liveFirst.button.getAttribute('aria-label'),'Карточка 2');
 assert.equal(liveLast.button.getAttribute('aria-label'),null);

 draft.children=[draftHeading,makeRow('last'),makeRow('first'),makeRow('added'),makeRow('later')];
 assert.equal(h.api.updateResources(main,true),false);
 assert.deepEqual(nodes,[liveHeading,liveFirst,added,liveLast]);
});

test('a removed focused action returns focus to the game list after it settles',async()=>{
 const h=harness(),doc=h.document,root=h.get('play-content');
 root.focus=()=>{doc.activeElement=root;};
 const spellRow={dataset:{playRead:'spell',id:'previous-spell'},closest:()=>root};
 const navigation={id:'navigation'},spellList={focus:()=>{doc.activeElement=spellList;}};
 doc.querySelector=selector=>selector==='.play-screen [data-play-list="spells"]'?spellList:null;
 h.get('dialog').open=false;
 await loaded(h,[spell('Replacement')]);
 doc.activeElement=spellRow;
 h.api.captureFocus();
 doc.activeElement=doc.body;
 h.api.restoreFocus();
 assert.equal(doc.activeElement,spellList);

 doc.querySelector=()=>null;
 doc.activeElement=spellRow;
 h.api.captureFocus();
 doc.activeElement=doc.body;
 h.api.restoreFocus();
 assert.equal(doc.activeElement,root);

 doc.activeElement=spellRow;
 h.api.captureFocus();
 doc.activeElement=navigation;
 h.api.restoreFocus();
 assert.equal(doc.activeElement,navigation);
});

test('resource updates retain an unchanged recent note after normalizing its icon',async()=>{
 const h=harness({environment:{SkazIcons:{mount:node=>{node.iconReady=true;}}}});
 const root=h.get('play-content'),selector='[data-play-recent]';
 await loaded(h,[],[]);
 root.querySelectorAll=()=>[];
 const previous={tagName:'SECTION',text:'Расшифрованная заметка',isEqualNode(other){return other.iconReady&&other.text===this.text;},replaceWith(other){this.replacement=other;}};
 root.querySelector=id=>id===selector?previous:null;
 const fresh={tagName:'SECTION',text:'Расшифрованная заметка',iconReady:false};
 h.document.createElement=()=>({content:{querySelectorAll:()=>[],querySelector:id=>id===selector?fresh:null}});
 h.setResourceLists({book:[],items:[],status:'ready'});
 h.context('next-resource','hero-a');
 const main={querySelector:()=>({querySelector:()=>null})};
 assert.equal(h.api.updateResources(main),true);
 assert.equal(fresh.iconReady,true);
 assert.equal(previous.replacement,undefined);
 fresh.text='Другая заметка';
 fresh.iconReady=false;
 assert.equal(h.api.updateResources(main,true),true);
 assert.equal(previous.replacement,fresh);
 assert.equal(fresh.iconReady,true);
});

test('access denial or a mismatched revision hides both lists even when the other read succeeded',async()=>{
 for(const status of [401,403,404,409]){
  const h=harness(),root=h.get('play-content');
  h.api.view();await tick();
  h.requests[0].resolve({entries:[spell('Previous snapshot')]});
  h.requests[1].reject(Object.assign(Error('unsafe snapshot'),{status}));
  await tick();
  assert.match(root.innerHTML,/Игровые списки недоступны/);
  assert.doesNotMatch(root.innerHTML,/Previous snapshot/);
 }
});

test('a denied retry removes previously visible items from the same snapshot',async()=>{
 const h=harness(),root=h.get('play-content'),potion={catalogId:'potion',quantity:1,entry:{name:{ru:'Зелье'},item:{type:'potion'}}};
 h.api.view();await tick();
 h.requests[0].reject(Object.assign(Error('temporary'),{status:503}));
 h.requests[1].resolve({entries:[potion]});await tick();
 assert.match(root.innerHTML,/data-play-spend="potion"/);
 await h.click('play-retry');await tick();
 h.requests.at(-1).reject(Object.assign(Error('denied'),{status:403}));await tick();
 assert.match(root.innerHTML,/Игровые списки недоступны/);
 assert.doesNotMatch(root.innerHTML,/data-play-spend/);
});

test('available consumables precede the spell preparation action when the book is empty',async()=>{
 const h=harness();
 await loaded(h,[],[{catalogId:'potion',quantity:2,entry:{name:{ru:'Potion'},item:{type:'potion'}}}]);
 const html=h.get('play-content').innerHTML;
 assert.ok(html.indexOf('data-play-spend="potion"')>=0);
 assert.ok(html.indexOf('data-play-spend="potion"')<html.indexOf('data-play-prepare="spells"'));
 assert.doesNotMatch(html,/Игровые списки недоступны/);
});

test('retry keeps focus in the list while loading, restores retry on failure and respects a later focus move',async()=>{
 const h=harness(),document=h.document,root=h.get('play-content'),dialog=h.get('dialog');
 dialog.open=false;
 const outside={closest:()=>null};
 let markup='';
 const retry={id:'play-retry',dataset:{},closest:()=>root,focus:()=>{document.activeElement=retry;}};
 Object.assign(root,{id:'play-content',dataset:{},closest:()=>root,focus:()=>{document.activeElement=root;}});
 Object.defineProperty(root,'innerHTML',{
  get:()=>markup,
  set(value){
   if(document.activeElement===retry)document.activeElement=document.body;
   markup=value;
  }
 });
 const element=document.getElementById;
 document.getElementById=id=>id==='play-retry'?(markup.includes('id="play-retry"')?retry:null):element(id);
 document.querySelector=selector=>{
  if(selector==='.play-screen #play-retry')return document.getElementById('play-retry');
  if(selector==='.play-screen #play-content')return root;
  return null;
 };
 const retryClick=async()=>{
  retry.focus();
  await h.click('play-retry',{},retry);
  assert.equal(document.activeElement,root);
 };
 h.api.view();
 await tick();
 for(const request of h.requests.slice(-2))request.reject(Error('offline'));
 await tick();
 await retryClick();
 for(const request of h.requests.slice(-2))request.reject(Error('still offline'));
 await tick();
 assert.equal(document.activeElement,retry);
 await retryClick();
 document.activeElement=outside;
 for(const request of h.requests.slice(-2))request.reject(Error('offline again'));
 await tick();
 assert.equal(document.activeElement,outside);
 await retryClick();
 const [book,items]=h.requests.slice(-2);
 book.resolve({entries:[spell('Ready')]});
 items.resolve({entries:[]});
 await tick();
 assert.match(markup,/Ready/);
 assert.equal(document.activeElement,root);
});

test('play loading drops responses after context changes and clears previous lists',async()=>{
 const h=harness();h.api.view();await tick();h.context('b');h.api.view();await tick();h.requests[0].resolve({entries:[spell('Old private')]});h.requests[1].resolve({entries:[]});await tick();assert.doesNotMatch(h.get('play-content').innerHTML,/Old private/);h.requests[2].resolve({entries:[spell('New')]});h.requests[3].resolve({entries:[]});await tick();assert.match(h.get('play-content').innerHTML,/New/);
});
test('play cards read saved snapshots and stale controls cannot spend another hero item',async()=>{
 const h=harness(),item={catalogId:'potion',quantity:2,entry:{name:{ru:'Potion'},item:{type:'potion'}}};await loaded(h,[spell('<unsafe>')],[item]);assert.match(h.get('play-content').innerHTML,/&lt;unsafe&gt;/);
 await h.click('',{playRead:'item',id:'potion'});assert.equal(h.reads[0][0],item.entry);assert.equal(h.reads[0][2](),true);await h.click('',{playSpend:'potion'});assert.equal(h.spends.length,1);assert.equal(h.spends[0][1],'a');h.context('other');assert.equal(h.reads[0][2](),false);await h.click('',{playSpend:'potion'});assert.equal(h.spends.length,1);
});
test('play mode is remembered only in tab storage and preparation remains reachable',async()=>{const h=harness();assert.equal(h.api.mode(),'prepare');h.api.remember('play');assert.equal(h.api.mode(),'play');await h.click('',{playMode:'prepare'});assert.equal(h.page(),'hero');h.api.remember('hero');assert.equal(h.api.mode(),'prepare');});
test('play search does not show a late private result after context changed',async()=>{const h=harness();await loaded(h);h.api.findSpell(()=>{});h.get('play-search-query').value='Shield';const search=h.get('play-search-form').onsubmit({preventDefault(){}});h.context('other');h.requests.find(r=>r.kind==='search').resolve({ok:true,json:async()=>({entries:[{kind:'spell',name:{ru:'Secret',en:'Secret'}}]})});await search;assert.doesNotMatch(h.get('play-search-results').innerHTML,/Secret/);});

test('a late spell search does not return after leaving and revisiting its page',async()=>{
 const h=harness({environment:{routeVersion:1}});
 h.setPage('spells');
 h.api.findSpell(()=>assert.fail('stale choice opened'));
 assert.match(h.html(),/id="play-search-panel"[^>]*data-close-on-route-change/);
 h.get('play-search-query').value='Shield';
 const pending=h.get('play-search-form').onsubmit({preventDefault(){}});
 h.setPage('hero');
 h.setRouteVersion(2);
 h.setPage('spells');
 h.setRouteVersion(3);
 h.requests.find(request=>request.kind==='search').resolve({ok:true,json:async()=>({entries:[
  {kind:'spell',name:{ru:'Щит',en:'Shield'}},
 ]})});
 await pending;
 assert.doesNotMatch(h.get('play-search-results').innerHTML,/Щит/);
});

test('returning from a chosen spell restores the same results without reopening a stale search',async()=>{
 const h=harness();
 h.setPage('spells');
 const positions=[];
 const button={
  dataset:{playSearchResult:'0'},
  focus:options=>positions.push(options.preventScroll),
  scrollIntoView:options=>positions.push(options.block),
 };
 h.document.querySelectorAll=selector=>selector==='[data-play-search-result]'?[button]:[];
 let back;
 h.api.findSpell((entry,returnToSearch)=>{back=returnToSearch;});
 const panel=h.get('play-search-panel');
 const field=h.get('play-search-query');
 const content=h.get('dialog-content');
 field.value='рука';
 const submitted=h.get('play-search-form').onsubmit({preventDefault(){}});
 h.requests.find(request=>request.kind==='search').resolve({ok:true,json:async()=>({entries:[
  {kind:'spell',name:{ru:'Волшебная рука',en:'Mage Hand'}},
 ]})});
 await submitted;
 content.scrollTop=80;
 content.scrollLeft=12;
 button.onclick();
 content.scrollTop=0;
 content.scrollLeft=0;
 h.setPage('hero');
 assert.equal(back(),false);
 h.setPage('spells');
 h.context('new-snapshot');
 assert.equal(back(),false);
 h.context('a','hero-a');
 assert.equal(back(),true);
 assert.equal(h.html(),panel);
 assert.equal(content.scrollTop,80);
 assert.equal(content.scrollLeft,12);
 assert.deepEqual(positions,[true,'nearest']);
 assert.equal(h.requests.length,1);
});

test('quick spell reading and casting distinguish identical personal copies and keep the chosen slot',async()=>{
 const h=harness();
 const copies=['a','b'].map(id=>{
  const item=spell(id,2);
  Object.assign(item.entry,{kind:'spell',name:{ru:'Заклинание',en:'Same spell'},source:{title:'Личные заметки'}});
  Object.assign(item.entry.spell,{castingTime:'1 действие',range:{type:'feet',feet:30}});
  return item;
 });
 await loaded(h,copies);
 const html=h.get('play-content').innerHTML;
 assert.match(html,/data-play-read="spell" data-id="a" aria-label="Заклинание · 2 круг · Same spell · Личные заметки · Карточка 1 · 30 фт"/);
 assert.match(html,/data-play-read="spell" data-id="b" aria-label="Заклинание · 2 круг · Same spell · Личные заметки · Карточка 2 · 30 фт"/);
 assert.match(html,/data-play-cast="a"[^>]+aria-label="Сотворить: Заклинание · 2 круг · Same spell · Личные заметки · Карточка 1 · 1 ячейка · 2 круг"/);
 assert.match(html,/data-play-cast="b"[^>]+aria-label="Сотворить: Заклинание · 2 круг · Same spell · Личные заметки · Карточка 2 · 1 ячейка · 2 круг"/);
 assert.match(html,/data-play-cast-select="b" aria-label="Круг ячейки для Заклинание · 2 круг · Same spell · Личные заметки · Карточка 2"/);
 h.selectCast('b','3');
 const selected=h.get('play-content').innerHTML;
 assert.match(selected,/data-play-cast="b"[^>]+aria-label="Сотворить: Заклинание · 2 круг · Same spell · Личные заметки · Карточка 2 · 1 ячейка · 3 круг"/);
 await h.click('',{playCast:'b'});
 assert.equal(h.casts.length,1);
 assert.equal(h.casts[0][0],'b');
 assert.equal(h.casts[0][1].level,3);
});

test('spell choice exposes circle and school for same-name entries and labels unknown levels',async()=>{
 const h=harness();
 h.api.findSpell(()=>{});
 h.get('play-search-query').value='рука';
 const submitted=h.get('play-search-form').onsubmit({preventDefault(){}});
 const name=en=>({ru:'Волшебная рука',en});
 h.requests.find(request=>request.kind==='search').resolve({ok:true,json:async()=>({entries:[
  {kind:'spell',name:name('Arcane Hand'),spell:{level:5,school:'evocation'}},
  {kind:'spell',name:name('Mage Hand'),spell:{level:0,school:'conjuration'}},
  {kind:'spell',name:name('<unknown>')},
 ]})});
 await submitted;
 const html=h.get('play-search-results').innerHTML;
 assert.match(html,/Arcane Hand · <span class="spell-circle-label">5 круг<\/span> · Воплощение/);
 assert.match(html,/Mage Hand · <span class="spell-circle-label">Заговор<\/span> · Вызов/);
 assert.match(html,/&lt;unknown&gt; · Круг не указан/);
});

test('reopening play search invalidates the previous request even in the same character snapshot',async()=>{const h=harness();await loaded(h);h.api.findSpell(()=>{});h.get('play-search-query').value='Old';const first=h.get('play-search-form').onsubmit({preventDefault(){}});h.api.findSpell(()=>{});h.requests.find(r=>r.kind==='search').resolve({ok:true,json:async()=>({entries:[{kind:'spell',name:{ru:'Old result',en:'Old'}}]})});await first;assert.doesNotMatch(h.get('play-search-results').innerHTML,/Old result/);});
test('leaving a loading play screen permits a new load on return',async()=>{const h=harness();h.api.view();await tick();h.api.remember('hero');h.api.remember('play');h.api.view();await tick();assert.equal(h.requests.length,4);h.requests[0].resolve({entries:[spell('Stale')]});h.requests[1].resolve({entries:[]});h.requests[2].resolve({entries:[spell('Fresh')]});h.requests[3].resolve({entries:[]});await tick();assert.match(h.get('play-content').innerHTML,/Fresh/);assert.doesNotMatch(h.get('play-content').innerHTML,/Stale/);});


test('Quick Access only loads spells and consumables, with quests in their own section',async()=>{
 let requests=0;
 const h=harness({questRequest:()=>{requests++;}});
 await loaded(h,[spell('Action')],[{catalogId:'potion',quantity:2,entry:{name:{ru:'Potion'},item:{type:'potion'}}}]);
 assert.equal(requests,0);
 assert.match(h.get('play-content').innerHTML,/data-play-spend/);
 assert.doesNotMatch(h.get('play-content').innerHTML,/play-quests|Задания/);
});

test('add spell search requests spells only and omits other hits',async()=>{
 const h=harness();
 h.api.findSpell(()=>{});
 h.get('play-search-query').value='Свет';
 const search=h.get('play-search-form').onsubmit({preventDefault(){}});
 const request=h.requests.find(item=>item.kind==='search');
 assert.match(request.url,/kind=spell/);
 request.resolve({ok:true,json:async()=>({entries:[{kind:'item',name:{ru:'Предмет',en:''}},{kind:'spell',name:{ru:'Свет',en:'Light'}}]})});
 await search;
 assert.match(h.get('play-search-results').innerHTML,/Свет/);
 assert.doesNotMatch(h.get('play-search-results').innerHTML,/Предмет/);
});

test('resource refresh retains list position for the same hero and discards it for another hero',async()=>{
 const h=harness();await loaded(h,[spell('A')]);h.scroll(0,210);h.scroll(1,80);h.scroll(2,77);
 const scopes=h.lists[2],root=h.get('play-content');
 scopes.clientWidth=scopes.scrollWidth;
 h.scroll(2,0);
 h.api.captureSpellScopeScroll(root);
 h.api.restoreSpellScopeScroll(root);
 assert.equal(scopes.scrollLeft,0);
 scopes.clientWidth=328;
 h.api.restoreSpellScopeScroll(root);
 assert.equal(scopes.scrollLeft,77);
 h.context('revision-b','hero-a');h.api.view();await tick();h.requests.at(-2).resolve({entries:[spell('B')]});h.requests.at(-1).resolve({entries:[]});await tick();assert.equal(h.lists[0].scrollTop,210);assert.equal(h.lists[1].scrollTop,80);assert.equal(h.lists[2].scrollLeft,77);
 h.context('revision-c','hero-b');h.api.view();scopes.scrollLeft=0;h.api.restoreSpellScopeScroll(root);await tick();h.requests.at(-2).resolve({entries:[spell('C')]});h.requests.at(-1).resolve({entries:[]});await tick();assert.equal(h.lists[0].scrollTop,0);assert.equal(h.lists[1].scrollTop,0);assert.equal(h.lists[2].scrollLeft,0);
});

test('filter redraw preserves horizontal focus position before a queued scroll event fires',async()=>{
 const h=harness();
 await loaded(h,[spell('A')]);
 const root=h.get('play-content');
 const scopes=h.lists[2];
 scopes.scrollWidth=405;
 scopes.clientWidth=328;
 scopes.scrollLeft=77;
 root.querySelector=selector=>selector==='[data-play-list="scopes"]'?scopes:null;
 let html=root.innerHTML;
 Object.defineProperty(root,'innerHTML',{
  get:()=>html,
  set:value=>{html=value;scopes.scrollLeft=0;},
 });
 await h.click('',{playSpellScope:'all'});
 assert.equal(scopes.scrollLeft,77);
 assert.match(root.innerHTML,/data-play-spell-scope="all" aria-pressed="true"/);
});

test('a scope change patches visible spell rows and keeps the current filter controls',async()=>{
 const h=harness(),root=h.get('play-content');
 const immediate=spell('Cast now',0),slow=spell('Cast later',0);
 immediate.entry.spell.castingTime='1 действие';
 slow.entry.spell.castingTime='1 минута';
 await loaded(h,[immediate,slow]);
 const before=root.innerHTML,nextRows=[{id:'new-spell-row',dataset:{},querySelector:()=>null}];
 const list={scrollTop:19,children:[],replaceChildren(...children){this.children=children;}};
 const choice=id=>({id:'',dataset:{playSpellScope:id},setAttribute(name,value){this[name]=value;}});
 const combat=choice('combat'),exploration=choice('exploration');
 const feedback={textContent:''};
 list.querySelectorAll=()=>list.children;
 const section={querySelector:key=>key==='[data-spell-results]'?feedback:list,querySelectorAll:()=>[combat,exploration]};
 const draft={content:{querySelector:()=>({children:nextRows,childNodes:nextRows})}};
 h.document.createElement=()=>draft;
 exploration.closest=()=>section;
 exploration.focus=options=>{exploration.focusOptions=options;};
 await h.click('',exploration.dataset,exploration);
 assert.equal(root.innerHTML,before);
 assert.match(draft.innerHTML,/Cast later/);
 assert.doesNotMatch(draft.innerHTML,/Cast now/);
 assert.deepEqual(list.children,nextRows);
 assert.equal(list.scrollTop,0);
 assert.equal(combat['aria-pressed'],'false');
 assert.equal(exploration['aria-pressed'],'true');
 assert.equal(exploration.focusOptions.preventScroll,true);
 assert.equal(feedback.textContent,'Вне боя. Показано заклинаний: 1');
 nextRows.length=0;
 await h.click('',exploration.dataset,exploration);
 assert.equal(feedback.textContent,'Вне боя. В этой группе нет заклинаний.');
});

test('a spell filter removes only excluded groups and keeps the selected spell row mounted',async()=>{
 const h=harness({environment:{SkazIcons:{mount:node=>{node.iconsMounted=true;}}}});
 const action=spell('Action'),reaction=spell('Reaction');
 action.entry.spell.castingTime='1 действие';
 reaction.entry.spell.castingTime='1 реакция';
 await loaded(h,[action,reaction]);
 const selector='[data-play-list="spells"]';
 const rows=[];
 const row=(id,group)=>{
  const button=id&&{dataset:{playRead:'spell',id}};
  const node={dataset:group?{playSpellGroup:group}:{},querySelector:()=>button,
   remove(){rows.splice(rows.indexOf(node),1);}};
  return node;
 };
 const liveAction=row('Action'),liveActionHeading=row(null,'action');
 const liveReaction=row('Reaction'),liveReactionHeading=row(null,'reaction');
 rows.push(liveActionHeading,liveAction,liveReactionHeading,liveReaction);
 const list={children:rows,scrollTop:12,replaceChildren(){assert.fail('The retained rows must not be replaced');},
  insertBefore(node,anchor){rows.splice(anchor===null?rows.length:rows.indexOf(anchor),0,node);}};
 const filter={id:'',dataset:{playSpellScope:'action'},setAttribute(name,value){this[name]=value;},
  focus(){h.document.activeElement=this;}};
 const section={querySelector:key=>key===selector?list:null,querySelectorAll:()=>[filter]};
 filter.closest=()=>section;
 const next={children:[row(null,'action'),row('Action')]};
 h.document.createElement=()=>({content:{querySelector:key=>key===selector?next:null}});
 await h.click('',filter.dataset,filter);
 assert.deepEqual(rows,[liveActionHeading,liveAction]);
 assert.equal(h.document.activeElement,filter);
 assert.equal(filter['aria-pressed'],'true');
 assert.equal(list.scrollTop,0);
 assert.equal(liveAction.iconsMounted,undefined);
});
test('every bundled SRD spell has an explicit casting group; long casting never enters combat',async()=>{
 const {readdir}=await import('node:fs/promises'),api=harness().api,entries=new Map();
 for(const name of await readdir(new URL('../catalog/',import.meta.url))){if(!name.endsWith('.json')||name.endsWith('.coverage.json'))continue;const data=JSON.parse(await readFile(new URL('../catalog/'+name,import.meta.url),'utf8'));for(const e of Array.isArray(data.entries)?data.entries:[])if(e.spell&&e.id.startsWith('srd51:'))entries.set(e.id,e);}
 assert.equal(entries.size,319);const counts={action:0,bonus:0,reaction:0,long:0};
 for(const e of entries.values()){const group=api.castingGroup(e.spell);assert.ok(Object.hasOwn(counts,group),e.id);counts[group]++;if(group==='long'){assert.equal(api.inSpellScope(e.spell,'combat'),false,e.id);assert.equal(api.inSpellScope(e.spell,'exploration'),true,e.id);}assert.equal(api.inSpellScope(e.spell,'all'),true);}
 assert.deepEqual(counts,{action:242,bonus:14,reaction:4,long:59});
 const mixed={castingTime:'1 действие или 8 часов'};assert.equal(api.castingGroup(mixed),'action');assert.equal(api.inSpellScope(mixed,'combat'),true);assert.equal(api.inSpellScope(mixed,'exploration'),true);
 assert.equal(api.castingGroup({castingTime:'1 bonus action'}),'bonus');assert.equal(api.castingGroup({castingTime:'1 reaction, when hit'}),'reaction');assert.equal(api.castingGroup({castingTime:'10 minutes'}),'long');assert.equal(api.castingGroup({castingTime:'Особое время'}),'other');assert.equal(api.castingGroup(null),'other');
});

test('combat and exploration filters retain rituals, unknown entries and stable IDs without changing state',async()=>{
 const h=harness(),make=(id,time,ritual=false)=>({...spell(id),entry:{...spell(id).entry,spell:{level:1,castingTime:time,ritual}}});
 await loaded(h,[make('Fast','1 действие'),make('Ritual','1 действие',true),make('Long','10 минут'),make('Bonus','1 бонусное действие'),make('<Unknown>','?')]);
 let html=h.get('play-content').innerHTML;assert.doesNotMatch(html,/data-id="Long"/);assert.match(html,/data-id="Ritual"/);assert.match(html,/Прочее/);assert.match(html,/&lt;Unknown&gt;/);
 await h.click('',{playSpellScope:'exploration'});html=h.get('play-content').innerHTML;assert.match(html,/data-id="Long"/);assert.match(html,/data-id="Ritual"/);assert.doesNotMatch(html,/data-id="Fast"|data-id="Bonus"/);
 await h.click('',{playSpellScope:'all'});assert.match(h.get('play-content').innerHTML,/data-id="Fast"/);assert.equal(h.spends.length,0);
 await h.click('',{playSpellScope:'bonus'});
 html=h.get('play-content').innerHTML;
 assert.match(html,/data-id="Bonus"/);
 assert.doesNotMatch(html,/data-id="Fast"|data-id="Long"/);
 await h.click('',{playSpellScope:'all'});
 await h.click('',{playRead:'spell',id:'Long'});assert.equal(h.reads[0][0].id,'Long');h.context('different');await h.click('',{playSpellScope:'combat'});assert.match(h.get('play-content').innerHTML,/data-id="Long"/);
});

test('wide action styling follows the casting group without replacing its label',async()=>{
 const h=harness();
 const action=spell('Fast'), bonus=spell('Quick'), reaction=spell('Interrupt');
 action.entry.spell.castingTime='1 действие';
 bonus.entry.spell.castingTime='1 бонусное действие';
 reaction.entry.spell.castingTime='1 реакция';
 await loaded(h,[action,bonus,reaction]);
 await h.click('',{playSpellScope:'all'});
 const html=h.get('play-content').innerHTML;
 assert.match(html,/data-play-action-kind="action"><button[^>]*data-id="Fast"/);
 assert.match(html,/data-play-action-kind="bonus"><button[^>]*data-id="Quick"/);
 assert.match(html,/data-play-action-kind="reaction"><button[^>]*data-id="Interrupt"/);
 assert.match(html,/>Бонусное действие<\/small>/);
});

 test('only the recorded concentration spell receives an active marker',async()=>{const h=harness(),a=spell('Bless'),b=spell('Aid');a.entry.spell.concentration=true;h.concentration('Bless');await loaded(h,[a,b]);assert.equal((h.get('play-content').innerHTML.match(/is-concentrating/g)||[]).length,1);assert.equal((h.get('play-content').innerHTML.match(/data-focus-capable/g)||[]).length,1);assert.match(h.get('play-content').innerHTML,/data-ui-icon="focus"><\/span> действует/);h.concentration('Aid');await h.click('',{playSpellScope:'all'});assert.doesNotMatch(h.get('play-content').innerHTML,/is-concentrating/);});

test('cast form offers lowest available circle, warns on replacement and submits once; stale form cannot cast',async()=>{
 const h=harness(),entry=spell('Focus',1);entry.entry.spell.concentration=true;await loaded(h,[entry]);h.concentration('Old focus');const trigger={dataset:{playCast:'Focus'}};await h.click('',trigger.dataset,trigger);assert.equal(h.modalReturn(),trigger);assert.match(h.html(),/Сменит концентрацию «Old focus»/);assert.match(h.html(),/aria-describedby="cast-replacement cast-slot-price"/);assert.match(h.html(),/Ячейка 2 круга · 2 → 1/);assert.doesNotMatch(h.html(),/cast-checks|<select/);h.get('play-cast-form').onsubmit({preventDefault(){}});h.get('play-cast-form').onsubmit({preventDefault(){}});assert.equal(h.casts.length,1);assert.equal(JSON.stringify(h.casts[0]),JSON.stringify(['Focus',{kind:'slot',level:2},'a']));
 await h.click('',{playCast:'Focus'});h.context('other');h.get('play-cast-form').onsubmit({preventDefault(){}});assert.equal(h.casts.length,1);
});
test('confirmation explains pending checks and the exact slot balance without spending',async()=>{
 const h=harness(),entry=spell('Focus',1);
 entry.entry.spell.concentration=true;
 await loaded(h,[entry]);
 h.concentration('Old focus',[{damage:3},{damage:4}]);
 await h.click('',{playCast:'Focus'});
 assert.match(h.html(),/Завершатся проверки прежней концентрации: 2\./);
 assert.match(h.html(),/aria-describedby="cast-replacement cast-checks cast-slot-price"/);
 assert.match(h.html(),/Ячейка 2 круга · 2 → 1/);
 assert.equal(h.casts.length,0);
});
test('cantrip casts directly with null cost',async()=>{const h=harness();await loaded(h,[spell('Cantrip',0)]);await h.click('',{playCast:'Cantrip'});assert.equal(h.html(),'');assert.equal(h.casts[0][1],null);});


test('one tap uses lowest available slot, a chosen higher circle costs two taps and stale choices are rejected',async()=>{
 const h=harness();await loaded(h,[spell('Shield',1)]);await h.click('',{playCast:'Shield'});assert.equal(h.html(),'');assert.equal(JSON.stringify(h.casts[0][1]),JSON.stringify({kind:'slot',level:2}));
 await h.click('',{playCastLevel:'Shield',level:'3'});assert.equal(h.casts.length,1);await h.click('',{playCast:'Shield'});assert.equal(h.casts[1][1].level,3);
 h.setSlots({1:0,2:1,3:0});await h.click('',{playCast:'Shield'});assert.equal(h.casts[2][1].level,2);
 h.setSlots({1:0,2:0,3:0});await h.click('',{playCast:'Shield'});assert.equal(h.casts.length,3);h.setSlots({2:2});h.setHp(0);await h.click('',{playCast:'Shield'});assert.equal(h.casts.length,3);
 h.setHp(10);h.context('other');await h.click('',{playCast:'Shield'});assert.equal(h.casts.length,3);
});

test('exhausted casting opens an explicit manual form with no required agreement or automatic focus change',async()=>{
 const h=harness(),item=spell('Manual Focus',2);
 item.entry.spell.concentration=true;
 await loaded(h,[item]);h.setSlots({1:1,2:0,3:0});h.concentration('Existing focus');
 const trigger={dataset:{playCast:'Manual Focus'}};
 await h.click('',trigger.dataset,trigger);
 assert.equal(h.modalReturn(),trigger);
 assert.match(h.html(),/Доступно 0 ячеек для 2 круга и выше/);
 assert.match(h.html(),/Ячейки, концентрация и эффекты остаются как есть/);
 assert.match(h.html(),/Согласовано с мастером \(необязательно\)/);
 assert.doesNotMatch(h.html(),/<select|Сменит концентрацию/);
 assert.equal(h.casts.length,0);
 h.get('play-manual-cast-reason').value='  Внешний ресурс  ';
 h.get('play-manual-cast-agreed').checked=false;
 const form=h.get('play-manual-cast-form');
 assert.equal(h.get('dialog').revealFocusOnResize,true);
 const tag=h.html().match(/<form\b[^>]*\sid="play-manual-cast-form"[^>]*>/)?.[0]??'';
 assert.match(tag,/\sdata-fit-dialog-viewport(?=[\s>])/);
 assert.match(tag,/\sdata-safe-entry(?=[\s>])/);
 form.onsubmit({preventDefault(){}});
 form.onsubmit({preventDefault(){}});
 assert.equal(h.casts.length,1);
 const [id,cost,key]=h.casts[0];
 assert.equal(id,'Manual Focus');assert.equal(key,'a');
 assert.equal(cost.kind,'manual');assert.equal(cost.level,2);assert.equal(cost.agreed,false);
 assert.equal(cost.reason,'Внешний ресурс');assert.ok(Number.isSafeInteger(cost.at));
});
test('old casting confirmations cannot apply after a route round trip',async()=>{
 for(const manual of [false,true]){
  const h=harness({environment:{routeVersion:1}}),name='Focus';
  const entry=spell(name,manual?4:1);
  entry.entry.spell.concentration=true;
  await loaded(h,[entry]);
  h.concentration('Old focus');
  const trigger={dataset:{playCast:name}};
  await h.click('',trigger.dataset,trigger);
  const id=manual?'play-manual-cast-form':'play-cast-form';
  assert.match(h.html(),new RegExp('id="'+id+'"[^>]*data-close-on-route-change'));
  const submit=h.get(id).onsubmit;
  h.setPage('hero');
  h.setRouteVersion(2);
  h.setPage('play');
  h.setRouteVersion(3);
  submit({preventDefault(){}});
  assert.deepEqual(h.casts,[]);
 }
});

test('manual price follows the chosen counter and circle, and only the submitted counter is spent',async()=>{
 const h=harness();
 const counters=[{id:'slot-a',name:'Первый',current:2,max:3},{id:'slot-b',name:'Личный <заряд>',current:1,max:4}];
 h.setSheet({level:5,counters});
 const choice=dataset=>({dataset,setAttribute(key,value){this[key]=value;}});
 const buttons=counters.map(c=>choice({castCounter:c.id}));
 const levels=['2','7'].map(castCircle=>choice({castCircle}));
 const original=h.document.querySelectorAll;
 h.document.querySelectorAll=s=>s==='[data-cast-counter]'?buttons:s==='[data-cast-circle]'?levels:original(s);
 await loaded(h,[spell('Manual',2)]);
 await h.click('',{playCast:'Manual'});
 const price=h.get('cast-counter-price');
 assert.equal(price.textContent,'Первый\n−1 · 2\u00a0круг');
 assert.match(h.html(),/aria-describedby="cast-counter-price"/);
 assert.doesNotMatch(h.html(),/<заряд>/);
 buttons[1].onclick();
 assert.equal(price.textContent,'Личный <заряд>\n−1 · 2\u00a0круг');
 levels[1].onclick();
 assert.equal(price.textContent,'Личный <заряд>\n−1 · 7\u00a0круг');
 for(const group of [buttons,levels])assert.deepEqual(group.map(b=>b['aria-pressed']),['false','true']);
 assert.equal(h.casts.length,0);
 const submit=h.get('play-cast-form').onsubmit;
 submit({preventDefault(){}});
 submit({preventDefault(){}});
 assert.equal(h.casts.length,1);
 assert.deepEqual({...h.casts[0][1]},{kind:'counter',counterId:'slot-b',level:7});
});

test('manual casting remains explicit and has no native select',async()=>{
 const h=harness();h.setSheet({level:5,counters:[{id:'manual-slot',name:'Мой ресурс',current:2,max:3}]});await loaded(h,[spell('Manual',2)]);await h.click('',{playCast:'Manual'});assert.equal(h.casts.length,0);
 assert.equal(h.get('dialog').revealFocusOnResize,true);assert.match(h.html(),/Мой ресурс/);assert.match(h.html(),/data-cast-circle="2"/);assert.doesNotMatch(h.html(),/<select/);h.get('play-cast-form').onsubmit({preventDefault(){}});assert.equal(JSON.stringify(h.casts[0][1]),JSON.stringify({kind:'counter',counterId:'manual-slot',level:2}));
});

test('unknown charges open in Inventory and cannot open another hero editor',async()=>{
 const h=harness(),item={catalogId:'wand',quantity:2,chargeCounts:[0,null],entry:{id:'wand',name:{ru:'Палочка'},artifact:{charges:{max:7}}}};
 await loaded(h,[],[item]);
 const html=h.get('play-content').innerHTML;
 assert.match(html,/class="play-balance-full">×2 · заряды №1 0\/7 · №2 не указаны/);
 assert.match(html,/class="play-balance-short" aria-hidden="true">×2 · №1 0\/7 · №2 \?/);
 assert.match(html,/aria-label="Указать заряды: Палочка"/);
 const button={id:'',dataset:{playCharges:'wand'}};
 await h.click('',button.dataset,button);
 assert.equal(h.page(),'inventory');
 assert.equal(h.chargeEdits[0],item);
 assert.equal(h.chargeReturnTargets[0],h.get('inventory-page'));
 assert.equal(item.chargeCounts[1],null);
 h.setPage('play');h.context('other');await h.click('',{playCharges:'wand'});assert.equal(h.chargeEdits.length,1);
});
test('spending the last slot keeps circle positions without offering an empty circle',async()=>{
 const h=harness();
 h.setSlots({1:0,2:1,3:0});
 await loaded(h,[spell('Shield',1)]);
 const html=h.get('play-content').innerHTML;
 assert.deepEqual([...html.matchAll(/data-play-cast-level="Shield" data-level="(\d)"/g)].map(m=>m[1]),['1','2','3']);
 for(const level of [1,3]){
  assert.match(html,new RegExp('data-level="'+level+'" aria-pressed="false" aria-label="'+level+' круг · осталось 0" disabled'));
  assert.match(html,new RegExp('value="'+level+'" aria-label="'+level+' круг · осталось 0" disabled'));
 }
 assert.match(html,/value="2" aria-label="2 круг · осталось 1" selected/);
 h.selectCast('Shield','1');
 await h.click('',{playCast:'Shield'});
 assert.equal(h.casts[0][1].level,2);
});
test('fully exhausted circles keep manual casting available and no false selection',async()=>{
 const h=harness();
 h.setSlots({1:0,2:0,3:0});
 await loaded(h,[spell('Shield',1)]);
 const html=h.get('play-content').innerHTML;
 assert.match(html,/Записать вручную: Shield · нет ячеек 1\+/);
 assert.match(html,/data-alternate="Согласовано с мастером"><span>0 ячеек<\/span>/);
 assert.match(html,/data-play-cast-select="Shield"[^>]*><option value="" selected disabled>—/);
 assert.doesNotMatch(html,/data-level="[1-3]" aria-pressed="true"/);
 await h.click('',{playCast:'Shield'});
 assert.match(h.html(),/id="play-manual-cast-form"/);
 assert.equal(h.casts.length,0);
});
test('compact slot picker sets the same circle for later casting and rejects stale or unavailable picks',async()=>{
 const h=harness();
 await loaded(h,[spell('Shield',1)]);
 assert.match(h.get('play-content').innerHTML, /<select[^>]+data-play-cast-select="Shield"/);
 assert.match(h.get('play-content').innerHTML, /value="2" aria-label="2 круг · осталось 2" selected/);
 h.selectCast('Shield','3');
 assert.match(h.get('play-content').innerHTML, /value="3" aria-label="3 круг · осталось 1" selected/);
 assert.equal(h.casts.length,0);
 h.selectCast('Shield','9');
 await h.click('',{playCast:'Shield'});
 assert.equal(h.casts[0][1].level,3);
 h.context('second');
 h.selectCast('Shield','2');
 await h.click('',{playCast:'Shield'});
 assert.equal(h.casts.length,1);
});
test('choosing a circle patches the current controls instead of refreshing the game list',async()=>{
 const patches=[];
 const h=harness();
 h.ui.patchButton=(prior,next)=>patches.push([prior,next]);
 const item=spell('Shield',1),root=h.get('play-content');
 await loaded(h,[item]);
 const priorMarkup=root.innerHTML;
 const previousCast={tagName:'BUTTON',isEqualNode:()=>false},updatedCast={tagName:'BUTTON'};
 const priorLevel={tagName:'BUTTON',dataset:{level:'3'}},updatedLevel={dataset:{level:'3'}};
 const option=(value,defaultSelected,label)=>({value,defaultSelected,label,getAttribute(){return this.label;},setAttribute(name,text){this.label=text;}});
 const picker={...option('2',true,'Карточка 1'),options:[option('2',true,'2 круг · осталось 2'),option('3',false,'3 круг · осталось 1')]};
 const nextPicker={...option('3',true,'Карточка 2'),options:[option('2',false,'2 круг · осталось 1'),option('3',true,'3 круг · осталось 1')]};
 const group=option(null,false,'Карточка 1'),nextGroup=option(null,false,'Карточка 2');
 const controls={querySelectorAll:()=>[priorLevel],querySelector:selector=>({
  '[data-play-cast-select]':picker,
  '.play-cast-levels':group,
  '[data-play-cast]':previousCast,
 })[selector]};
 const draft={content:{
  querySelectorAll:()=>[updatedLevel],
  querySelector:selector=>({
   '[data-play-cast-select]':nextPicker,
   '.play-cast-levels':nextGroup,
   '[data-play-cast]':updatedCast,
  })[selector],
 }};
 h.document.createElement=()=>draft;
 let focusOptions;
 const button={id:'',dataset:{playCastLevel:'Shield',level:'3'},closest:()=>controls,focus:options=>{focusOptions=options;}};
 await h.click('',button.dataset,button);
 assert.match(draft.innerHTML,/data-level="3" aria-pressed="true"/);
 assert.equal(patches.length,2);
 assert.equal(patches[0][0],priorLevel);
 assert.equal(patches[0][1],updatedLevel);
 assert.equal(patches[1][0],previousCast);
 assert.equal(patches[1][1],updatedCast);
 assert.equal(picker.value,'3');
 assert.equal(picker.label,'Карточка 2');
 assert.equal(group.label,'Карточка 2');
 assert.deepEqual(picker.options.map(option=>option.defaultSelected),[false,true]);
 assert.equal(picker.options[0].label,'2 круг · осталось 1');
 assert.equal(focusOptions.preventScroll,true);
 assert.equal(root.innerHTML,priorMarkup);
 assert.equal(h.casts.length,0);
 await h.click('',{playCast:'Shield'});
 assert.equal(h.casts[0][1].level,3);
});

test('missing charge array is unknown rather than empty or full',async()=>{
 const h=harness();await loaded(h,[],[{catalogId:'wand',quantity:1,entry:{name:{ru:'Палочка'},item:{charges:{max:7}}}}]);
 assert.match(h.get('play-content').innerHTML,/заряды не указаны/);assert.match(h.get('play-content').innerHTML,/Указать заряды/);assert.equal(h.chargeEdits.length,0);
});

test('known policy includes learned leveled spells while prepared policy excludes them',async()=>{
 for(const mode of ['known','prepared',null]){
 const h=harness({spellLearning:mode});await loaded(h,[spell('learned-only',1,'known'),spell('legacy-prepared',1,'prepared')]);
 const html=h.get('play-content').innerHTML;assert.match(html,/legacy-prepared/);
 if(mode==='known'){assert.match(html,/learned-only/);assert.match(html,/Заклинания и заговоры/);assert.doesNotMatch(html,/Подготовленные/);}
 else assert.doesNotMatch(html,/learned-only/);
 }
});

test('empty known spell list offers adding known spells, prepared policies keep preparation',async()=>{
 for(const spellLearning of ['known','prepared','spellbook',null]){
  const h=harness({spellLearning});await loaded(h);const html=h.get('play-content').innerHTML;
  assert.match(html,spellLearning==='known'?/Добавить известные заклинания/:/Подготовить заклинания/);
  if(spellLearning==='known')assert.doesNotMatch(html,/Подготовить/);
  await h.click('',{playPrepare:'spells'});assert.equal(h.page(),'spells');
 }
});

test('play scales cantrips for the level-five template shown in the header',async()=>{
 const h=harness(),entry=bundledCatalog().bundle.entries.find(e=>e.id==='srd51:2014:spell:acid-splash');
 await loaded(h,[{catalogId:entry.id,status:'known',entry}]);
 assert.equal(h.factsCalls.at(-1)[1],5);
 assert.match(h.get('play-content').innerHTML,/спас ЛОВ · 2к6 кислота/);
 assert.match(h.api.view(),/5 уровень/);
});

test('play passes actual total level to shared facts at every cantrip boundary, with base fallback for unknown',async()=>{
 const actual=bundledCatalog().bundle.entries.find(e=>e.id==='srd51:2014:spell:acid-splash');
 for(const[level,expected]of[[4,'1к6'],[5,'2к6'],[10,'2к6'],[11,'3к6'],[16,'3к6'],[17,'4к6'],[undefined,'1к6 кислота (база)'],[null,'1к6 кислота (база)']]){
  const h=harness();h.setSheet({level,counters:[]});await loaded(h,[{catalogId:actual.id,status:'known',entry:actual}]);
  const html=h.get('play-content').innerHTML;assert.equal(h.factsCalls.at(-1)[0],actual);assert.equal(h.factsCalls.at(-1)[1],level);assert.ok(html.includes('спас ЛОВ · '+expected));
  await h.click('',{playRead:'spell',id:actual.id});
  assert.equal(h.reads[0][4].spellFactsLevel,level);
  assert.equal(h.casts.length,0);assert.equal(h.spends.length,0);
 }
});

test('play preserves metadata, reading and actions when same-ID personal text has no trusted summary',async()=>{
 const actual=structuredClone(bundledCatalog().bundle.entries.find(e=>e.id==='srd51:2014:spell:acid-splash'));actual.source.usage='personal';actual.text+=' Личное правило: 9d20.';
 const h=harness();h.setSheet({level:17,counters:[]});await loaded(h,[{catalogId:actual.id,status:'known',entry:actual}]);const html=h.get('play-content').innerHTML;
 assert.doesNotMatch(html,/спас ЛОВ|4к6 кислота/);assert.match(html,/60 фт/);assert.ok(html.includes('data-play-cast="'+actual.id+'"'));await h.click('',{playRead:'spell',id:actual.id});assert.equal(h.reads[0][0],actual);assert.equal(h.casts.length,0);
});

test('quick access has one resource mount and keeps actor identity in its status band',()=>{
 const h=harness(),html=h.api.view();
 assert.match(html,/<h1>Быстрый доступ<\/h1>/);
 assert.match(html,/<p class="play-section-caption" aria-hidden="true">Всё для твоего хода<\/p>\s*<h2 id="play-actions-title" tabindex="-1">Быстрые действия<\/h2>/);
 assert.match(html,/<div class="play-combat-bar">[\s\S]*aria-label="Ресурсы героя"[\s\S]*<div class="play-layout">/);
 assert.match(html,/aria-label="Состояние активного персонажа"[\s\S]*<strong>Hero<\/strong>/);
 assert.match(html,/<strong><span class="play-hp-current" style="--play-hp-number-width:2ch">20<\/span><span> \/ 38<\/span>/);
 assert.equal((html.match(/id="play-quick-slot"/g)||[]).length,1);
 assert.match(html,/id="skip-to-resources" aria-controls="play-resource-toggle">К ресурсам<\/button>[\s\S]*id="play-actions-title"/);
 h.setHp('18" onfocus="bad');
 const safe=h.api.view();
 assert.match(safe,/value="18&quot; onfocus=&quot;bad"/);
 assert.doesNotMatch(safe,/" onfocus="bad"/);
});

test('Quick Access and preparation share the actor band, while only Quick Access mounts resources',()=>{
 const h=harness();
 h.setSheet({className:'Wizard',subclass:'Conjuration',level:6});
 const presentation=vm.runInNewContext(presentationSource+'\nSkazPlayPresentation',{});
 const view={actor:h.api.actorView(),title:'Character',content:'<article>Profile</article>'};
 const start='<div class="play-actor-strip">';
 const play=h.api.view();
 assert.ok(play.includes(start));
 const strip=play.slice(play.indexOf(start),play.indexOf('<div class="play-combat-bar">')).trim();
 const prepared=presentation.prepare(view);
 assert.ok(prepared.includes(strip));
 assert.match(play,/<div class="play-layout">\s*<button [^>]*id="skip-to-resources"[^>]*>К ресурсам<\/button>\s*<div class="play-actions">\s*<div class="play-actor-tools" role="group" aria-label="Участники">/);
 const resourcePanel=markup=>markup.match(/<aside class="play-resources"[\s\S]*?<\/aside>/)?.[0];
 assert.ok(resourcePanel(play));
 assert.equal(resourcePanel(prepared),undefined);
 assert.match(strip,/id="workspace-health"/);
 assert.doesNotMatch(presentation.prepare(view),/id="play-summons"/);
 const map=presentation.prepare({...view,mapOnly:true});
 assert.ok(map.includes(strip));
 assert.match(map,/workspace-map/);
 assert.doesNotMatch(map,/play-resources|play-quick-slot/);
});

test('hero band distinguishes the inventory shortcut from direct wallet editing',()=>{
 const presentation=vm.runInNewContext(presentationSource+'\nSkazPlayPresentation',{});
 const actor={...harness().api.actorView(),gold:7,goldEditable:true};
 const render=options=>presentation.prepare({actor:{...actor,...options},title:'Hero',content:''});
 const shortcut=render({walletOpensInventory:true});
 assert.match(shortcut,/id="workspace-health"[^>]+><small>Хиты <span [^>]+data-ui-icon="edit"/);
 assert.match(shortcut,/aria-label="Кошелёк: 7 зм\. Перейти к кошельку в инвентаре"[^>]*><small>Кошелёк <span [^>]+data-ui-icon="arrow-right"/);
 for(const coinEditing of [false,true]){
  const direct=render({walletOpensInventory:false,coinEditing});
  assert.ok(direct.includes(coinEditing?'7 зм. Изменить остатки':'7 зм. Изменить золото'));
  assert.match(direct,/Кошелёк <span [^>]+data-ui-icon="edit"/);
 }
 const locked=render({walletOpensInventory:true,goldEditable:false});
 assert.doesNotMatch(locked,/id="workspace-wallet"|Кошелёк <span/);
 assert.match(locked,/Кошелёк<\/small>/);
});

test('hero band groups each saved subclass on a distinct line and escapes its name',()=>{
 const h=harness();
 const sheet={className:'Волшебник',level:3,subclass:'Артиллерист / Школа <Прорицания>'};
 h.setSheet(sheet);
 assert.equal(h.api.actorIdentity().subclass,sheet.subclass);
 const html=h.api.view();
 assert.match(html,/<small>Волшебник · 3 уровень<\/small><small class="play-hero-subclass">/);
 assert.match(html,/<span class="play-hero-subclass-name">Артиллерист<\/span> \/ <span class="play-hero-subclass-name">Школа &lt;Прорицания&gt;<\/span>/);
 assert.doesNotMatch(html,/<Прорицания>/);
 h.setSheet({...sheet,subclass:''});
 assert.doesNotMatch(h.api.view(),/play-hero-subclass/);
});

test('Quick Access keeps the real session number, title and legacy fallback',()=>{
 const h=harness();
 h.setSession({name:'<Маяк>',number:8},'Сохранённое название');
 assert.match(h.api.view(),/<p class="play-session"><span>Сессия 08 · &lt;Маяк&gt;<\/span><span aria-hidden="true" data-session-index="08"><\/span><\/p>/);
 h.setSession({name:'',number:2},'Сессия 2');
 assert.match(h.api.view(),/<p class="play-session"><span>Сессия 02<\/span><span aria-hidden="true" data-session-index="02"><\/span><\/p>/);
 h.setSession({name:'Сессия 08',number:null},'Сессия 08');
 assert.match(h.api.view(),/<p class="play-session">Сессия 08<\/p>/);
 assert.doesNotMatch(h.api.view(),/data-session-index/);
 h.setSession({name:'Сторожка',number:null},'Сторожка');
 assert.match(h.api.view(),/<p class="play-session">Сторожка<\/p>/);
 h.setSession({name:'Текущая игра',number:-1},'Текущая игра');
 assert.match(h.api.view(),/<p class="play-session">Текущая игра<\/p>/);
});

test('a retained workspace refresh updates session and hero without remounting actions',()=>{
 const h=harness();
 const actor=h.api.actorView();
 const action='<button data-campaign-action="return-game">В игру</button>';
 let replacements=0,captionWrites=0,session=actor.session;
 let index=actor.sessionIndex;
 const caption={
  get textContent(){return session;},
  querySelector(){return index?{getAttribute:()=>index}:null;},
  set outerHTML(html){
   captionWrites++;
   assert.ok(html.includes('Сессия 02 · &lt;Север&gt;'));
   index=html.match(/data-session-index="(\d+)"/)?.[1];
   session=html.replace(/<[^>]+>/g,'').replaceAll('&lt;','<').replaceAll('&gt;','>');
  }
 };
 const header={querySelector:selector=>selector==='.play-session'?caption:null};
 const element=markup=>({
  markup,icons:false,children:[],
  isEqualNode(next){return this.markup===next.markup&&this.icons===next.icons;},
  replaceWith(next){band=next;replacements++;}
 });
 let band=element('');
 const fakeDocument={createElement(tag){
  assert.equal(tag,'template');
  return {content:{firstElementChild:null},set innerHTML(markup){this.content.firstElementChild=element(markup);}};
 }};
 const screen={querySelector:selector=>selector==='.play-heading > div'?header:selector==='.play-hero-band'?band:null};
 const presentation=vm.runInNewContext(presentationSource+'\nSkazPlayPresentation',{
  document:fakeDocument,SkazIcons:{mount(next){next.icons=true;}}
 });
 const updated={...actor,session:'Сессия 02 · <Север>',sessionIndex:'02',hp:14,concentration:'Сопротивление'};
 presentation.refreshActor(screen,updated);
 const mounted=band;
 presentation.refreshActor(screen,updated);
 assert.equal(caption.textContent,'Сессия 02 · <Север>');
 assert.equal(captionWrites,1);
 assert.equal(index,'02');
 presentation.refreshActor(screen,{...updated,sessionIndex:undefined});
 assert.equal(index,undefined);
 assert.equal(captionWrites,2);
 assert.match(band.markup,/<strong><span class="play-hp-current" style="--play-hp-number-width:2ch">14<\/span><span> \/ 38<\/span>/);
 assert.equal(band.icons,true);
 assert.equal(replacements,1);
 assert.equal(band,mounted);
 assert.equal(Object.hasOwn(screen,'innerHTML'),false);
 const html=presentation.prepare({actor,title:'Кампания',titleId:'campaign-title',actions:action,content:'<section id="campaign-content"></section>'});
 assert.match(html,/<h1 id="campaign-title" tabindex="-1">Кампания<\/h1>/);
 assert.ok(html.includes(action));
});

test('health refresh keeps the actor band, vital value and progress nodes mounted',()=>{
 const h=harness(),actor=h.api.actorView();
 const compare=function(other){return this.textContent===other?.textContent;};
 const health=(hp,temp)=>{
  const label={textContent:'HP',isEqualNode:compare};
  const amount={tagName:'STRONG',textContent:hp,childNodes:[hp],isEqualNode:compare,replaceChildren(value){this.textContent=value;}};
  const bar={tagName:'PROGRESS',attributes:{value:String(hp),max:'38'},
   getAttribute(name){return this.attributes[name];},setAttribute(name,value){this.attributes[name]=value;}};
  const children=[label,amount,bar];
  if(temp)children.push({textContent:'+'+temp,remove(){children.splice(3,1);}});
  return {attributes:{'aria-label':'Хиты: '+hp+(temp?' +'+temp:'')},
   getAttribute(name){return this.attributes[name];},setAttribute(name,value){this.attributes[name]=value;},
   className:'play-hp-summary',classList:{contains:value=>value==='play-hp-summary'},
   children,isEqualNode:()=>false,append(node){children.push(node);node.remove=()=>children.splice(children.indexOf(node),1);},replaceWith(){assert.fail('Vitals replaced');}};
 };
 const mounted=health(20,0),name={className:'play-hero-name',isEqualNode:()=>true};
 const band={children:[name,mounted],isEqualNode:()=>false,replaceWith(){assert.fail('Actor band replaced');}};
 const header={querySelector:()=>null,insertAdjacentHTML(){}};
 const screen={querySelector:selector=>selector==='.play-hero-band'?band:header};
 const amount=mounted.children[1],bar=mounted.children[2];
 let draft;
 const document={createElement:()=>({content:{get firstElementChild(){return draft;} }})};
 const presentation=vm.runInNewContext(presentationSource+'\nSkazPlayPresentation',{document,SkazIcons:{mount(){}}});
 for(const [hp,temp] of [[14,4],[12,4],[12,0]]){
  draft={children:[name,health(hp,temp)]};
  presentation.refreshActor(screen,{...actor,hp,tempHp:temp});
  assert.equal(mounted.children[1],amount);
  assert.equal(mounted.children[2],bar);
  assert.equal(amount.textContent,hp);
  assert.equal(bar.getAttribute('value'),String(hp));
  assert.equal(mounted.getAttribute('aria-label'),'Хиты: '+hp+(temp?' +'+temp:''));
  assert.equal(mounted.children.length,temp?4:3);
 }
});

test('a spell with a circle picker reserves the compact manual price and announces only its active summary',async()=>{
 const h=harness(),focus=spell('Focus',1);
 focus.entry.spell.concentration=true;
 h.concentration('Previous');
 await loaded(h,[focus]);
 let html=h.get('play-content').innerHTML;
 assert.match(html,/data-alternate="Вручную"><span>Сотворить<\/span>/);
 assert.match(html,/class="play-art" data-focus-capable/);
 assert.match(html,/class="play-focus-summary"><span aria-hidden="false">.*?<\/span><span aria-hidden="true">/);
 assert.match(html,/Сменит концентрацию «Previous»/);
 h.setSlots({1:0,2:0,3:0});
 h.concentration('Focus');
 await h.click('',{playSpellScope:'all'});
 html=h.get('play-content').innerHTML;
 assert.match(html,/class="play-focus-summary"><span aria-hidden="true">.*?<\/span><span aria-hidden="false">/);
 assert.match(html,/Записать вручную: Focus · нет ячеек 1\+ · Концентрация не изменится/);
 assert.doesNotMatch(html,/play-cast-warning/);
});

test('a fixed-circle concentration spell distinguishes starting, replacing and manual recording',async()=>{
 const h=harness(),fly=spell('Fly',3);
 fly.entry.spell.concentration=true;
 await loaded(h,[fly]);
 const render=async()=>{
  await h.click('',{playSpellScope:'all'});
  return h.get('play-content').innerHTML;
 };
 let html=h.get('play-content').innerHTML;
 assert.match(html,/aria-label="Сотворить: Fly · 1 ячейка · 3 круг · Начнёт концентрацию"/);
 assert.doesNotMatch(html,/class="play-cast-warning"/);
 h.concentration('Old focus');
 html=await render();
 assert.match(html,/aria-label="Сотворить: Fly · 1 ячейка · 3 круг · Сменит концентрацию «Old focus»"/);
 assert.match(html,/class="play-cast-warning"[^>]*><span>Сменит конц\.<\/span>/);
 h.setSlots({1:0,2:0,3:0});
 await h.click('',{playSpellScope:'combat'});
 html=await render();
 assert.match(html,/aria-label="Записать вручную: Fly · нет ячеек 3\+ · Концентрация не изменится"/);
 assert.doesNotMatch(html,/class="play-cast-warning"/);
 await h.click('',{playCast:'Fly'});
 assert.match(h.html(),/id="play-manual-cast-form"/);
 assert.equal(h.casts.length,0);
});

test('a spell with one circle keeps manual space but announces only its active command',async()=>{
 const h=harness(),last=spell('Last',3);
 await loaded(h,[last]);
 const html=h.get('play-content').innerHTML;
 assert.match(html,/aria-label="Сотворить: Last · 1 ячейка · 3 круг"/);
 assert.match(html,/data-alternate="Согласовано с мастером"><span>1 ячейка · 3 круг<\/span>/);
 assert.match(html,/data-alternate="Записать вручную"><span>Сотворить<\/span>/);
 assert.doesNotMatch(html,/aria-label="Записать вручную: Last/);
});

test('one shared slot changes every eligible picker to manual without changing the cantrip or sheet',async()=>{
 const h=harness(),entries=[spell('Bolt',0),spell('Missile',1),spell('Heal',1)];
 h.setSlots({1:1,2:0,3:0});
 await loaded(h,entries);
 const actions=()=>h.get('play-content').innerHTML;
 const reserved=()=>actions().match(/data-alternate="Вручную"/g)?.length??0;
 assert.equal(reserved(),2);
 h.setSlots({1:0,2:0,3:0});
 await h.click('',{playSpellScope:'all'});
 assert.equal(reserved(),0);
 assert.equal(actions().match(/data-alternate="Согласовано с мастером"><span>0 ячеек/g)?.length,2);
 assert.match(actions(),/Применить: Bolt · Без ячейки/);
 h.setSheet({level:5,counters:[{current:1}]});
 await h.click('',{playSpellScope:'combat'});
 await h.click('',{playSpellScope:'all'});
 assert.equal(reserved(),0);
 assert.match(actions(),/Сотворить: Heal · Выбор счётчика/);
});

test('last sheet charge reserves the manual price and concentration note for neighbours only on paid spells',async()=>{
 const h=harness(),focus=spell('Focus',2);
 focus.entry.spell.concentration=true;
 h.setSheet({level:5,counters:[{current:1}]});
 await loaded(h,[spell('Free',0),spell('Paid',1),focus]);
 const actions=()=>h.get('play-content').innerHTML;
 assert.equal(actions().match(/data-shortage="нет доступного счётчика"/g)?.length,2);
 assert.match(actions(),/Сотворить: Focus · Выбор счётчика · Начнёт концентрацию/);
 assert.doesNotMatch(actions(),/aria-label="[^"]*нет доступного счётчика/);
 h.setSheet({level:5,counters:[{current:0}]});
 await h.click('',{playSpellScope:'all'});
 assert.match(actions(),/Записать вручную: Focus · нет доступного счётчика · Концентрация не изменится/);
 assert.match(actions(),/Применить: Free · Без ячейки/);
 assert.doesNotMatch(actions(),/Выбор счётчика/);
});

test('cast price follows the selected command, with distinct free and manual paths',async()=>{
 const h=harness(),free=spell('Free',0),paid=spell('Paid',1),exhausted=spell('Exhausted',4);
 paid.entry.spell.castingTime='1 действие';
 await loaded(h,[free,paid,exhausted]);
 let html=h.get('play-content').innerHTML;
 assert.match(html,/Применить: Free · Без ячейки/);
 assert.match(html,/Сотворить: Paid · 1 ячейка · 2 круг/);
 assert.match(html,/Записать вручную: Exhausted · нет ячеек 4\+/);
 await h.click('',{playCastLevel:'Paid',level:'3'});
 html=h.get('play-content').innerHTML;
 assert.match(html,/Сотворить: Paid · 1 ячейка · 3 круг/);
 assert.match(html,/data-level="3" aria-pressed="true" aria-label="3 круг · осталось 1"/);
 assert.match(html,/<small class="play-price-caption" aria-hidden="true">Цена<\/small><small class="play-cost" data-alternate="Согласовано с мастером"><span>1 ячейка<\/span><\/small><span class="play-command-label" data-alternate="Вручную"><span>Сотворить<\/span><\/span>/);
 assert.match(html,/<h3 class="play-action-heading" data-play-spell-group="action">Действие<\/h3>/);
 assert.match(html,/<small class="play-action-kind" aria-hidden="true">Действие<\/small><strong>Paid<\/strong>/);
 assert.doesNotMatch(html,/<small class="play-price-caption" aria-hidden="true">Цена<\/small><small class="play-cost">нет ячеек/);
 await h.click('',{playCast:'Paid'});
 assert.equal(h.casts[0][1].level,3);
 h.setSheet({level:5,counters:[{current:1}]});
 await h.click('',{playSpellScope:'all'});
 assert.match(h.get('play-content').innerHTML,/Сотворить: Paid · Выбор счётчика/);
 assert.equal(h.casts.length,1);
});

test('Escape closes spell search from its field and leaves composition keys alone',()=>{
 const h=harness();
 h.api.findSpell(()=>{});
 const field=h.get('play-search-query'),dialog=h.get('dialog');
 field.value='Fireball';
 let prevented=0;
 const press=(key,details={})=>field.onkeydown({key,preventDefault(){prevented++;},...details});
 press('ArrowDown');
 press('Escape',{isComposing:true});
 press('Escape',{defaultPrevented:true});
 assert.equal(prevented,0);
 assert.equal(dialog.open,true);
 press('Escape');
 assert.equal(prevented,1);
 assert.equal(dialog.open,false);
});

test('picking a spell applies the selected entry once and only in the captured context',async()=>{
 const h=harness();
 const picked=[], button={dataset:{playSearchResult:'0'}};
 const select=h.document.querySelectorAll;
 h.document.querySelectorAll=selector=>selector==='[data-play-search-result]'?[button]:select(selector);
 h.api.findSpell(entry=>picked.push(entry));
 const field=h.get('play-search-query');
 field.value='fire';
 const pending=h.get('play-search-form').onsubmit({preventDefault(){}});
 const entry={kind:'spell',name:{ru:'Огненный шар',en:'Fireball'}};
 h.requests.find(r=>r.kind==='search').resolve({ok:true,json:async()=>({entries:[entry]})});
 await pending;
 button.onclick();
 h.context('another-hero');
 button.onclick();
 assert.deepEqual(picked,[entry]);
});

test('the spell picker restores both scroll containers only for its current dialog',async()=>{
 const h=harness();
 let restore;
 const field=h.get('play-search-query'),dialog=h.get('dialog'),panel=h.get('play-search-panel');
 const content=h.get('dialog-content'),feedback=h.get('play-search-feedback');
 let focused=0,revealed=0;
 const button={dataset:{playSearchResult:'0'},focus(){focused++;},scrollIntoView(){revealed++;}};
 const select=h.document.querySelectorAll;
 h.document.querySelectorAll=selector=>selector==='[data-play-search-result]'?[button]:select(selector);
 h.api.findSpell((_entry,back)=>{restore=back;});
 field.value='fireball';
 const loading=h.get('play-search-form').onsubmit({preventDefault(){}});
 h.requests.find(request=>request.kind==='search').resolve({ok:true,json:async()=>({
  entries:[{kind:'spell',name:{ru:'Огненный шар',en:'Fireball'}}],
 })});
 await loading;
 content.scrollTop=21;
 content.scrollLeft=7;
 feedback.scrollTop=144;
 feedback.scrollLeft=9;
 button.onclick();
 panel.isConnected=false;
 content.scrollTop=content.scrollLeft=feedback.scrollTop=feedback.scrollLeft=0;
 assert.equal(restore(),true);
 assert.equal(h.html(),panel);
 assert.deepEqual([content.scrollTop,content.scrollLeft,feedback.scrollTop,feedback.scrollLeft],[21,7,144,9]);
 assert.deepEqual([focused,revealed],[1,1]);
 panel.isConnected=true;
 assert.equal(restore(),false);
 panel.isConnected=false;
 dialog.open=false;
 assert.equal(restore(),false);
 dialog.open=true;
 h.context('a-new-revision','hero-a');
 assert.equal(restore(),false);
 assert.deepEqual([focused,revealed],[1,1]);
});

test('return from a dialog reveals the heading of a row taller than the result pane',()=>{
 const h=harness();
 const panel=h.get('play-search-panel');
 const scrollRegion=h.get('play-search-feedback');
 scrollRegion.clientHeight=80;
 let alignment;
 const trigger={
  getBoundingClientRect:()=>({height:120}),
  focus(){},
  scrollIntoView(options){alignment=options.block;},
 };
 const restore=h.ui.dialogReturn(panel,trigger,()=>true,{scrollRegion});
 assert.equal(restore(),true);
 assert.equal(alignment,'start');
});

test('changing the spell query clears the results and resets their scroll through retry',async()=>{
 const h=harness();
 h.api.findSpell(()=>{});
 const field=h.get('play-search-query'),list=h.get('play-search-results'),feedback=h.get('play-search-feedback');
 const submit=()=>h.get('play-search-form').onsubmit({preventDefault(){}});
 const complete=entries=>h.requests.at(-1).resolve({ok:true,json:async()=>({entries})});
 field.value='рука';
 const first=submit();
 complete([{kind:'spell',name:{ru:'Волшебная рука',en:'Mage Hand'}}]);
 await first;
 assert.match(list.innerHTML,/Mage Hand/);
 feedback.scrollTop=126;
 field.value='стрела';
 field.oninput();
 assert.equal(list.innerHTML,'');
 assert.equal(feedback.scrollTop,0);
 const denied=submit();
 h.requests.at(-1).resolve({ok:false,status:503});
 await denied;
 assert.equal(feedback.scrollTop,0);
 assert.equal(list.innerHTML,'');
 const retry=submit();
 complete([{kind:'spell',name:{ru:'Волшебная стрела',en:'Magic Missile'}}]);
 await retry;
 assert.equal(feedback.scrollTop,0);
 assert.match(list.innerHTML,/Magic Missile/);
});

test('a repeated spell query keeps the latest results when the first body finishes decoding last',async()=>{
 const h=harness();
 await loaded(h);
 h.api.findSpell(()=>{});
 const field=h.get('play-search-query'),list=h.get('play-search-results'),status=h.get('play-search-status');
 const submit=()=>h.get('play-search-form').onsubmit({preventDefault(){}});
 const latest=()=>h.requests.filter(r=>r.kind==='search').at(-1);
 const decoding=Promise.withResolvers(),body=Promise.withResolvers();
 field.value='fire';
 const first=submit();
 latest().resolve({ok:true,json(){decoding.resolve();return body.promise}});
 await decoding.promise;
 const retry=submit();
 latest().resolve({ok:true,json:async()=>({entries:[{kind:'spell',name:{ru:'Огненный шар',en:'Fireball'}}]})});
 await retry;
 const current=list.innerHTML;
 assert.match(current,/Fireball/);
 body.resolve({entries:[]});
 await first;
 assert.equal(list.innerHTML,current);
 assert.equal(status.textContent,'Показано результатов: 1.');
 assert.equal(status.className,'visually-hidden');
 assert.equal(field.value,'fire');
});

test('the spell picker leaves the input mounted and skips results for a replaced draft',async()=>{
 const h=harness();
 await loaded(h);
 h.api.findSpell(()=>{});
 const field=h.get('play-search-query'),list=h.get('play-search-results'),status=h.get('play-search-status');
 const original=h.html();
 const submit=()=>h.get('play-search-form').onsubmit({preventDefault(){}});
 field.value='fire';
 const first=submit();
 assert.match(original,/id="play-search-status" role="status"/);
 assert.match(status.textContent,/Ищем/);
 field.value='fireball';
 h.requests.filter(r=>r.kind==='search').at(-1).resolve({
  ok:true,json:async()=>({entries:[{kind:'spell',name:{ru:'Старый результат',en:'Old result'}}]}),
 });
 await first;
 assert.equal(field.value,'fireball');
 assert.equal(h.html(),original);
 assert.match(status.textContent,/Запрос изменён/);
 assert.doesNotMatch(list.innerHTML,/Old result/);
 const second=submit();
 h.requests.filter(r=>r.kind==='search').at(-1).resolve({
  ok:true,json:async()=>({entries:[{kind:'spell',name:{ru:'Огненный шар',en:'Fireball'}}]}),
 });
 await second;
 assert.match(list.innerHTML,/Fireball/);
 assert.equal(status.textContent,'Показано результатов: 1.');
 assert.equal(status.className,'visually-hidden');
 assert.equal(h.html(),original);
 assert.equal(field.value,'fireball');
});

test('editing the spell picker query clears displayed results and invalidates a pending lookup', async () => {
 const h=harness();
 await loaded(h);
 h.api.findSpell(()=>{});
 const field=h.get('play-search-query'), list=h.get('play-search-results'), status=h.get('play-search-status');
 const submit=()=>h.get('play-search-form').onsubmit({preventDefault(){}});
 const searches=()=>h.requests.filter(r=>r.kind==='search');
 const complete=entry=>searches().at(-1).resolve({ok:true,json:async()=>({entries:[entry]})});
 const old={kind:'spell',name:{ru:'Опознание',en:'Identify'}}, current={kind:'spell',name:{ru:'Волшебная стрела',en:'Magic Missile'}};
 field.value='Identify';
 const initial=submit();
 complete(old);
 await initial;
 assert.match(list.innerHTML,/Identify/);
 field.value='  Identify ';
 field.oninput();
 assert.match(list.innerHTML,/Identify/);
 field.value='Magic Missile';
 field.oninput();
 assert.equal(list.innerHTML,'');
 assert.match(status.textContent,/Запрос изменён/);
 assert.equal(searches().length,1);
 const stale=submit();
 field.value='';
 field.oninput();
 assert.match(status.textContent,/Введи название/);
 complete(current);
 await stale;
 assert.equal(list.innerHTML,'');
 assert.match(status.textContent,/Введи название/);
 field.value='Magic Missile';
 field.oninput();
 const fresh=submit();
 complete(current);
 await fresh;
 assert.match(list.innerHTML,/Magic Missile/);
 assert.doesNotMatch(list.innerHTML,/Identify/);
 assert.equal(searches().length,3);
});

test('session menu fits the panned keyboard viewport relative to its containing block',()=>{
 const {ui}=harness();
 const properties=new Map();
 const panel={
  offsetParent:{getBoundingClientRect:()=>({top:8})},
  style:{setProperty:(name,value)=>properties.set(name,value),removeProperty:name=>properties.delete(name)},
 };
 const menu={open:true,querySelector:selector=>selector==='.session-menu-panel'?panel:null};
 const view={height:215.6,offsetTop:84.2,scale:1};
 const sync=()=>ui.updateSessionMenuViewport(menu,view,568);
 sync();
 assert.equal(properties.get('--menu-visible-top'),'77px');
 assert.equal(properties.get('--menu-visible-bottom'),'291px');
 ui.updateSessionMenuViewport(menu,{scale:1,offsetTop:24,height:180},228);
 assert.equal(properties.get('--menu-visible-top'),'16px');
 assert.equal(properties.get('--menu-visible-bottom'),'196px');
 view.offsetTop=0;sync();
 assert.equal(properties.get('--menu-visible-top'),'-8px');
 assert.equal(properties.get('--menu-visible-bottom'),'207px');
 for(const change of [{scale:2},{height:568},{height:520}]){
  sync();assert.equal(properties.size,2);
  ui.updateSessionMenuViewport(menu,{...view,...change},568);
  assert.equal(properties.size,0);
 }
 sync();menu.open=false;sync();assert.equal(properties.size,0);
 menu.open=true;sync();panel.offsetParent=null;sync();assert.equal(properties.size,0);
});

test('the visible area tracks an opted-in form and clears after closing',()=>{
 const h=harness();
 const attributes=new Map(), properties=new Map();
 const form={};
 const dialog={
  open:true,querySelector:selector=>selector==='[data-fit-dialog-viewport]'?form:null,
  setAttribute:(name,value)=>attributes.set(name,value),
  hasAttribute:name=>attributes.has(name),
  removeAttribute:name=>attributes.delete(name),
  style:{setProperty:(name,value)=>properties.set(name,value),removeProperty:name=>properties.delete(name)},
 };
 const viewport={height:195.8,offsetTop:14.2,scale:1};
 h.ui.updateDialogViewport(dialog,viewport,568);
 assert.equal(attributes.get('data-dialog-viewport'),'form');
 assert.equal(attributes.has('data-catalog-picker-viewport'),false);
 assert.equal(properties.get('--dialog-visible-top'),'15px');
 assert.equal(properties.get('--dialog-visible-height'),'195px');
 dialog.open=false;
 h.ui.updateDialogViewport(dialog,viewport,568);
 assert.equal(attributes.size,0);
 assert.equal(properties.size,0);
});

test('the common picker viewport follows the keyboard area and clears on close or zoom',async()=>{
 const attributes=new Map(),rules=new Map();
 const content={getBoundingClientRect:()=>({top:100})};
 let resultsTop=164;
 const results={getBoundingClientRect:()=>({top:resultsTop})};
 const picker={parentElement:content,querySelector:()=>results};
 const dialog={
  open:false,
  searchPanel:true,
  querySelector:selector=>selector==='.catalog-picker'&&dialog.searchPanel?picker:null,
  setAttribute:(name,value)=>attributes.set(name,value),
  getAttribute:name=>attributes.get(name)??null,
  hasAttribute:name=>attributes.has(name),
  removeAttribute:name=>attributes.delete(name),
  style:{setProperty:(name,value)=>rules.set(name,value),removeProperty:name=>rules.delete(name)},
 };
 const viewport={height:311.8,offsetTop:138.4,scale:1};
 const h=harness({dialog,environment:{getComputedStyle:()=>({maxHeight:rules.get('--dialog-visible-height'),paddingBottom:'8px'})}});
 const sync=()=>h.ui.updateDialogViewport(dialog,viewport,568);
 sync();
 assert.equal(attributes.size,0);
 h.api.findSpell(()=>{});
 sync();
 assert.equal(attributes.get('data-catalog-picker-viewport'),'');
 assert.equal(attributes.get('data-dialog-viewport'),'picker');
 assert.equal(rules.get('--dialog-visible-top'),'139px');
 assert.equal(rules.get('--dialog-visible-height'),'311px');
 viewport.offsetTop=49.2;
 sync();
 assert.equal(rules.get('--dialog-visible-top'),'50px');
 const field=h.get('play-search-query'),form=h.get('play-search-form');
 field.value='fire';
 h.document.activeElement=field;
 let buttonFocused=false;
 form.querySelector=()=>({focus:()=>{buttonFocused=true;}});
 viewport.height=173;
 resultsTop=260;
 sync();
 assert.equal(attributes.get('data-catalog-picker-viewport'),'compact');
 resultsTop=160;
 sync();
 assert.equal(attributes.get('data-catalog-picker-viewport'),'');
 resultsTop=260;
 sync();
 const response=form.onsubmit({preventDefault(){}});
 assert.equal(buttonFocused,true);
 h.requests.at(-1).resolve({ok:true,json:async()=>({entries:[]})});
 await response;
 viewport.scale=1.5;
 sync();
 assert.equal(attributes.size,0);
 assert.equal(rules.size,0);
 viewport.scale=1;
 sync();
 assert.ok(attributes.has('data-catalog-picker-viewport'));
 dialog.searchPanel=false;
 sync();
 assert.equal(attributes.size,0);
 dialog.searchPanel=true;
 sync();
 dialog.open=false;
 sync();
 assert.equal(rules.size,0);
 assert.equal(attributes.size,0);
});

test('a manual battle switches the controls in the heading without repainting Quick Access',async()=>{
 const h=harness({environment:{render:()=>assert.fail('The round controls should update without rendering Quick Access')}});
 const start=h.get('play-battle-toggle'),round=h.get('play-next-round'),end=h.get('play-battle-end');
 const mode=h.get('play-turn-mode');
 assert.match(h.api.view(),/id="play-turn-mode" data-in-battle="false"/);
 assert.match(h.api.view(),/id="play-battle-end" hidden[\s\S]*id="play-battle-toggle"[^>]*aria-label="Начать бой"/);
 await h.click('play-battle-toggle');
 assert.equal(start.hidden,true);
 assert.equal(end.hidden,false);
 assert.equal(round.hidden,false);
 assert.equal(mode['data-in-battle'],'true');
 const nextRoundMarkup=h.api.view().match(/<button[^>]*id="play-next-round"[^>]*>.*?<\/button>/)?.[0]||'';
 assert.match(nextRoundMarkup,/aria-label="Следующий раунд\. Текущий раунд 1"/);
 assert.match(nextRoundMarkup,/<span data-ui-icon="add" aria-hidden="true"><\/span>/);
 await h.click('play-next-round');
 assert.match(round['aria-label'],/Текущий раунд 2/);
 assert.equal(h.get('play-round-label').textContent,'2');
 assert.equal(round.textContent,'','The round update must leave the icon markup intact');
 await h.click('play-battle-end');
 assert.equal(start.hidden,false);
 assert.equal(end.hidden,true);
 assert.equal(round.hidden,true);
 assert.match(h.api.view(),/id="play-next-round" hidden/);
 assert.equal(mode['data-in-battle'],'false');
});

test('turn icons distinguish a spent counter from a disabled one and keep a manual zero maximum',async()=>{
 const h=harness({environment:{render(){}}});
 await h.click('play-battle-toggle');
 for(const kind of ['attack','action','bonus','reaction']){
  await h.click('play-turn-'+kind,{playTurnCounter:kind});
  h.get('play-turn-form').onsubmit({preventDefault(){},
   target:{elements:{remaining:{value:'0'},maximum:{value:kind==='bonus'?'0':'1'}}}});
 }
 const spent=()=>[...h.api.view().matchAll(/data-play-turn-counter="(\w+)"[^>]*data-spent="true"/g)].map(m=>m[1]);
 assert.deepEqual(spent(),['attack','action','bonus','reaction']);
 await h.click('play-next-round');
 assert.deepEqual(spent(),['bonus']);
 await h.click('play-battle-end');
 assert.deepEqual(spent(),[]);
});

test('Bountiful Luck is available only for the hero reaction and ignores late rules after a context change',async()=>{
 const h=harness({environment:{render(){}}});
 const key='skaz-play-battle-v1:'+JSON.stringify(['local','hero-a']);
 h.memory.set(key,JSON.stringify({round:1,selected:null,summons:[{id:'a',name:'Искра',hp:3,maxHp:5}]}));
 const open=kind=>h.click('play-turn-'+kind,{playTurnCounter:kind});
 const catalogId='legacy:2014:mechanic:feat-bountiful-luck';
 const pending=Promise.withResolvers();
 h.setFeats([{name:'Бездонная удача'}],()=>pending.promise);
 await open('reaction');
 assert.doesNotMatch(h.html(),/Бездонная удача/);
 const body={},details={open:true,querySelector:()=>body};
 h.get('play-turn-form').querySelector=()=>details;
 let reads=0;
 h.setFeats([{catalogId}],id=>{assert.equal(id,catalogId);reads++;return pending.promise;});
 await open('bonus');
 assert.doesNotMatch(h.html(),/Бездонная удача/);
 await open('reaction');
 assert.match(h.html(),/<h2 id="play-turn-title">Реакции<\/h2>/);
 assert.match(h.html(),/Бездонная удача/);
 assert.equal(reads,0);
 const loading=details.ontoggle();
 await details.ontoggle();
 assert.equal(reads,1);
 await h.click('play-actor-next');
 await open('reaction');
 assert.doesNotMatch(h.html(),/Бездонная удача/);
 pending.resolve('Текст правила');
 await loading;
 assert.notEqual(body.textContent,'Текст правила');
});

test('delayed luck text keeps a visible turn field in place without undoing manual scrolling',async()=>{
 for(const [top,failed] of [[110,false],[110,true],[450,false]]){
  const h=harness({environment:{render(){}}});
  h.memory.set('skaz-play-battle-v1:'+JSON.stringify(['local','hero-a']),JSON.stringify({round:1,selected:null,summons:[]}));
  const pending=Promise.withResolvers();
  h.setFeats([{catalogId:'legacy:2014:mechanic:feat-bountiful-luck'}],()=>pending.promise);
  const body={},details={open:true,querySelector:()=>body};
  h.get('play-turn-form').querySelector=()=>details;
  await h.click('play-turn-reaction',{playTurnCounter:'reaction'});
  const loading=details.ontoggle();
  const panel={scrollTop:15,getBoundingClientRect:()=>({top:50,bottom:250})};
  h.document.activeElement={matches:()=>true,closest:()=>panel,value:'0',
   getBoundingClientRect:()=>({top:top+(body.textContent.startsWith('Открываем')?0:210),bottom:top+44})};
  if(failed)pending.reject(Error('offline'));
  else pending.resolve('Правила');
  await loading;
  assert.equal(panel.scrollTop,top===110?225:15);
  assert.equal(h.document.activeElement.value,'0');
  assert.match(body.textContent,failed?/Не удалось/:/Правила/);
 }
});

test('turn editor describes the actual summon and a stale form cannot change its namesake',async()=>{
 const h=harness({environment:{render(){}}});
 const key='skaz-play-battle-v1:'+JSON.stringify(['local','hero-a']);
 const summons=['a','b'].map(id=>({id,name:'Страж <луны>',hp:1,maxHp:5}));
 h.memory.set(key,JSON.stringify({round:2,selected:'b',summons}));
 const open=()=>h.click('play-turn-action',{}, {id:'play-turn-action',dataset:{playTurnCounter:'action'},focus(){}});
 await open();
 assert.match(h.html(),/Призыв №2 · Страж &lt;луны&gt;/);
 assert.equal(h.html().match(/aria-describedby="play-turn-actor"/g).length,2);
 const submit=h.get('play-turn-form').onsubmit;
 await h.click('play-actor-prev');
 await open();
 assert.match(h.html(),/Призыв №1 · Страж &lt;луны&gt;/);
 const before=h.memory.get(key);
 submit({preventDefault(){},target:{elements:{remaining:{value:'0'},maximum:{value:'5'}}}});
 assert.equal(h.memory.get(key),before);
});

test('turn guidance distinguishes manual actions from a spell slot payment',async()=>{
 const h=harness({environment:{render(){}}});
 h.setSlots({1:3,2:3,3:2});
 await loaded(h,[spell('Missile',1)]);
 const guidance=()=>{
  const html=h.api.view();
  assert.match(html,/role="group" aria-label="Остаток действий хода" aria-describedby="play-turn-hint"/);
  assert.equal(html.match(/id="play-turn-hint"/g)?.length,1);
  assert.match(html,/id="play-turn-hint">В бою отмечай действия вручную\./);
 };
 guidance();
 await h.click('play-battle-toggle');
 await h.click('',{playCast:'Missile'});
 assert.equal(h.casts.length,1);
 assert.equal(h.casts[0][1].level,1);
 assert.match(h.api.view(),/aria-label="Действия: осталось 1"/);
 await h.click('play-turn-action',{playTurnCounter:'action'});
 h.get('play-turn-form').onsubmit({preventDefault(){},
  target:{elements:{remaining:{value:'0'},maximum:{value:'1'}}}});
 assert.match(h.api.view(),/aria-label="Действия: осталось 0"/);
 await h.click('play-next-round');
 assert.match(h.api.view(),/aria-label="Действия: осталось 1"/);
 assert.equal(h.casts.length,1);
 guidance();
});

test('manual turn counters retain zero, reset on round and keep values separate by actor and context',async()=>{
 const h=harness({environment:{render(){}}});
 const key='skaz-play-battle-v1:'+JSON.stringify(['local','hero-a']);
 h.memory.set(key,JSON.stringify({round:0,selected:null,summons:[{id:'a',name:'Искра',hp:3,maxHp:5}]}));
 const set=(remaining,maximum)=>h.get('play-turn-form').onsubmit({preventDefault(){},
  target:{elements:{remaining:{value:remaining},maximum:{value:maximum}}}});
 const openTurn=kind=>h.click('play-turn-'+kind,{}, {id:'play-turn-'+kind,dataset:{playTurnCounter:kind},focus(options){assert.deepEqual({...options},{preventScroll:true});}});
 await h.click('play-battle-toggle');
 await openTurn('attack');
 assert.match(h.html(),/Атаки действия «Атака»/);
 assert.equal(h.get('dialog').revealFocusOnResize,true);
 set('0','2');
 assert.match(h.api.view(),/aria-label="Атаки действия «Атака»: осталось 0"/);
 assert.equal(JSON.parse(h.memory.get(key)).turns[0].remaining.attack,0);
 await h.click('play-actor-next');
 assert.match(h.api.view(),/aria-label="Атаки действия «Атака»: осталось 1"/);
 await openTurn('attack');
 set('3','1');
 await h.click('play-actor-next');
 assert.match(h.api.view(),/aria-label="Атаки действия «Атака»: осталось 0"/);
 await h.click('play-next-round');
 assert.match(h.api.view(),/aria-label="Атаки действия «Атака»: осталось 2"/);
 await h.click('play-actor-next');
 assert.match(h.api.view(),/aria-label="Атаки действия «Атака»: осталось 1"/);
 await openTurn('reaction');
 const before=h.memory.get(key);
 h.context('other','hero-b');
 set('0','0');
 assert.equal(h.memory.get(key),before);
 assert.match(h.api.view(),/id="play-battle-toggle"[^>]*aria-label="Начать бой"/);
 h.context('return','hero-a');
 assert.match(h.api.view(),/aria-label="Реакции: осталось 1"/);
});

test('switching a summon restores the arrow after layout without scrolling a newer focus',async()=>{
 const frames=[];
 const h=harness({environment:{routeVersion:0,render(){},requestAnimationFrame:callback=>frames.push(callback)}});
 const key='skaz-play-battle-v1:'+JSON.stringify(['local','hero-a']);
 h.memory.set(key,JSON.stringify({round:1,selected:null,summons:[{id:'owl',name:'Сова',hp:0,maxHp:2},{id:'fey',name:'Фея',hp:3,maxHp:4}]}));
 assert.match(h.api.view(),/id="play-summons"[^>]*aria-label="Призывы · 2"/);
 assert.match(h.api.view(),/<span class="play-roster-total">2<\/span>/);
 const control=h.get('play-actor-next'), restored=[];
 control.closest=()=>null;
 control.focus=options=>{
  h.document.activeElement=control;
  restored.push('focus:'+options.preventScroll);
 };
 control.scrollIntoView=options=>restored.push('scroll:'+options.block+':'+options.inline+':'+options.behavior);
 await h.click('play-actor-next');
 assert.deepEqual(restored,['focus:true']);
 frames.shift()();
 assert.deepEqual(restored,['focus:true','scroll:nearest:nearest:instant']);
 assert.equal(h.api.summonActive(),true);
 assert.match(h.api.view(),/Сова[\s\S]*Хиты: 0 из 2/);
 await h.click('play-actor-next');
 h.document.activeElement=h.document.body;
 frames.shift()();
 assert.deepEqual(restored,['focus:true','scroll:nearest:nearest:instant','focus:true']);
 assert.match(h.api.view(),/Фея[\s\S]*Хиты: 3 из 4/);
 await h.click('play-actor-next');
 assert.equal(h.api.summonActive(),false);
 assert.equal(h.routeVersion(),3);
 h.context('new','other-session');
 assert.doesNotMatch(h.api.view(),/play-actor-next|Раунд 1/);
});

test('returning from two summons restores both resource panels in the current battle only',async()=>{
 const rail={scrollTop:620,scrollLeft:0};
 const h=harness({environment:{render(){
  rail.scrollTop=0;
  dock.scrollTop=dock.scrollLeft=0;
 }}});
 const dock=h.get('quick-state');
 dock.scrollTop=240;
 dock.scrollLeft=880;
 h.document.querySelector=selector=>selector==='.play-screen .play-resources'?rail:null;
 const key=owner=>'skaz-play-battle-v1:'+JSON.stringify(['local',owner]);
 const summons=[{id:'a',name:'Искра',hp:2,maxHp:4},{id:'b',name:'Пепел',hp:1,maxHp:7}];
 h.memory.set(key('hero-a'),JSON.stringify({round:1,selected:null,summons}));
 h.api.view();
 await h.click('play-actor-next');
 assert.equal(dock.scrollTop,0);
 await h.click('play-actor-next');
 assert.equal(rail.scrollTop,0);
 await h.click('play-actor-next');
 assert.deepEqual([dock.scrollTop,dock.scrollLeft,rail.scrollTop],[240,880,620]);

 await h.click('play-actor-next');
 h.memory.set(key('hero-b'),JSON.stringify({round:1,selected:'b',summons}));
 h.context('new-game','hero-b');
 h.api.view();
 await h.click('play-actor-next');
 assert.deepEqual([dock.scrollTop,dock.scrollLeft,rail.scrollTop],[0,0,0]);
});

test('returning from a summon finds the same resource after the dock changes axis',async()=>{
 const box=(left,top,width,height)=>({left,top,right:left+width,bottom:top+height});
 const resource=(key,rect)=>({dataset:{resourceKey:key},getBoundingClientRect:rect});
 const h=harness({environment:{render(){
  dock.scrollTop=dock.scrollLeft=0;
 }}});
 const dock=h.get('quick-state');
 const duplicate=resource('first',()=>landscape?box(80,0,80,120):box(0,-55,240,45));
 const tracked=resource('second',()=>landscape?box(280,0,80,120):box(0,5,240,45));
 let landscape=false;
 Object.assign(dock,{
  scrollLeft:0,scrollTop:120,clientWidth:240,clientHeight:120,scrollWidth:240,scrollHeight:420,clientLeft:0,clientTop:0,
  getBoundingClientRect:()=>box(0,0,dock.clientWidth,dock.clientHeight),
  querySelectorAll:()=>[duplicate,tracked],
 });
 const key='skaz-play-battle-v1:'+JSON.stringify(['local','hero-a']);
 h.memory.set(key,JSON.stringify({round:1,selected:null,summons:[{id:'a',name:'Искра',hp:2,maxHp:4}]}));
 h.api.view();
 await h.click('play-actor-next');
 landscape=true;
 Object.assign(dock,{clientWidth:160,scrollWidth:420,scrollHeight:120});
 await h.click('play-actor-next');
 assert.equal(dock.scrollLeft,280);
 assert.equal(dock.scrollTop,0);
});

test('preparation keeps hero resource scroll even when Play has an active summon',()=>{
 const h=harness();
 const dock=h.get('quick-state');
 dock.scrollTop=120;
 dock.scrollLeft=0;
 const key='skaz-play-battle-v1:'+JSON.stringify(['local','hero-a']);
 h.memory.set(key,JSON.stringify({round:1,selected:'a',summons:[{id:'a',name:'Искра',hp:2,maxHp:4}]}));
 assert.equal(h.api.captureResourceScroll(),null);
 h.setPage('spells');
 const position=h.api.captureResourceScroll();
 assert.equal(position.positions[0].top,120);
 dock.scrollTop=0;
 h.api.restoreResourceScroll(position);
 assert.equal(dock.scrollTop,120);
 assert.equal(h.api.summonActive(),true);
});

test('settling a hero resource keeps only the displayed summon for the current game',()=>{
 const h=harness();
 const key=id=>'skaz-play-battle-v1:'+JSON.stringify(['local',id]);
 const battle=(id)=>JSON.stringify({round:1,selected:id,summons:[{id,name:'Guard',hp:1,maxHp:2}]});
 h.memory.set(key('hero-a'),battle('guard'));
 assert.match(h.api.view(),/data-play-summon-id="guard"/);
 const displayed={dataset:{playSummonId:'guard'}};
 const main={querySelector:selector=>selector==='.play-screen'?displayed:null};
 h.context('after-slot','hero-a');
 assert.equal(h.api.updateResources(main,true),true);
 displayed.dataset.playSummonId='old';
 assert.equal(h.api.updateResources(main,true),false);
 displayed.dataset.playSummonId='guard';
 h.memory.set(key('hero-b'),battle('guard'));
 h.context('another-game','hero-b');
 assert.equal(h.api.updateResources(main,true),false);
});

test('returning from the spellbook selects the hero and keeps the round and summon state',()=>{
 const h=harness(),key='skaz-play-battle-v1:'+JSON.stringify(['local','hero-a']);
 const battle={
  round:2,selected:'owl',summons:[{id:'owl',name:'Сова',hp:1,maxHp:2}],
  turns:[{id:null,remaining:{reaction:0},maximum:{reaction:1}},{id:'owl',remaining:{action:0},maximum:{action:1}}]
 };
 h.memory.set(key,JSON.stringify(battle));
 assert.equal(h.api.summonActive(),true);
 const before=JSON.parse(h.memory.get(key));
 h.setPage('spells');
 h.api.returnToCasting();
 const after=JSON.parse(h.memory.get(key));
 assert.equal(h.page(),'play');
 assert.equal(h.api.summonActive(),false);
 assert.equal(after.selected,null);
 assert.equal(after.round,before.round);
 assert.deepEqual(after.summons,before.summons);
 assert.deepEqual(after.turns.map(turn=>[turn.id,turn.remaining.reaction,turn.remaining.action]),[[null,0,1],['owl',1,0]]);
});

test('summon HP reserves the widest current or maximum value without changing the saved roster',()=>{
 for(const [hp,maxHp,digits] of [[1,9,1],[0,123,3],[4321,10,4]]){
  const h=harness(),key='skaz-play-battle-v1:'+JSON.stringify(['local','hero-a']);
  const initial=JSON.stringify({round:1,selected:'a',summons:[
   {id:'a',name:'Луч',hp:0,maxHp:9},{id:'b',name:'Лёд',hp,maxHp}
  ]});
  h.memory.set(key,initial);
  const html=h.api.view();
  assert.ok(html.includes('--play-hp-number-width:'+digits+'ch">0</span>'));
  assert.ok(html.includes('--play-summon-digits:'+digits+'ch"> / 9</span>'));
  assert.equal(h.memory.get(key),initial);
 }
});

test('cancelling a summon switch restores the edited field selection including zero and backwards ranges',async()=>{
 const h=harness({environment:{render(){}}});
 const key='skaz-play-battle-v1:'+JSON.stringify(['local','hero-a']);
 const initial=JSON.stringify({round:2,selected:'a',summons:[{id:'a',name:'Искра',hp:13,maxHp:20}]});
 h.memory.set(key,initial);
 await h.click('play-summons');
 const form=h.get('play-summon-form');
 const field=value=>({value,defaultValue:value});
 for(const [name,value,start,end,direction] of [['hp','10',1,1,'forward'],['maximum','',0,0,'none'],['name','Луна',0,3,'backward']]){
  form.elements={name:field('Искра'),hp:field('13'),maximum:field('20')};
  Object.assign(form.elements[name],{value,selectionStart:start,selectionEnd:end,selectionDirection:direction});
  h.get('play-summon-dialog').onclick({target:{closest:()=>({id:'play-summon-choice-0',dataset:{playSelectSummon:''}})}});
  let selection;
  form.elements[name]={setSelectionRange(...range){selection=range}};
  assert.equal(h.cancelDialog(),true);
  assert.equal(form.elements[name].value,value);
  assert.deepEqual(selection,[start,end,direction]);
  assert.equal(h.memory.get(key),initial);
 }
});

test('switching with a changed summon requires explicit discard and ignores stale confirmations',async()=>{
 const h=harness({environment:{render(){}}});
 const key='skaz-play-battle-v1:'+JSON.stringify(['local','hero-a']);
 const initial=JSON.stringify({round:2,selected:'a',summons:[{id:'a',name:'Искра',hp:13,maxHp:20}]});
 h.memory.set(key,initial);
 await h.click('play-summons');
 const form=h.get('play-summon-form');
 const field=value=>({value,defaultValue:value});
 form.elements={name:field('Искра'),hp:field('13'),maximum:field('20')};
 const switchToHero=()=>h.get('play-summon-dialog').onclick({target:{closest:()=>({id:'play-summon-choice-0',dataset:{playSelectSummon:''}})}});
 for(const [key,value] of [['hp','0'],['maximum',''],['name','Луна']]){
  const input=form.elements[key];
  input.value=value;
  switchToHero();
  assert.match(h.html(),/Сбросить правки/);
  assert.equal(h.cancelDialog(),true);
  assert.equal(input.value,value);
  input.value=input.defaultValue;
 }
 assert.equal(h.memory.get(key),initial);
 form.elements.hp.value='0';
 switchToHero();
 const otherKey='skaz-play-battle-v1:'+JSON.stringify(['local','hero-b']);
 const other=JSON.stringify({round:1,selected:'b',summons:[{id:'b',name:'Сова',hp:5,maxHp:7}]});
 h.memory.set(otherKey,other);
 const discard=h.get('play-switch-discard').onclick;
 h.context('other-game','hero-b');
 assert.equal(h.cancelDialog(),false);
 discard();
 assert.equal(h.memory.get(key),initial);
 assert.equal(h.memory.get(otherKey),other);
});

test('a stale summon dialog cannot select or remove a summon in the new session',async()=>{
 const h=harness({environment:{render(){}}});
 const key=id=>'skaz-play-battle-v1:'+JSON.stringify(['local',id]);
 const state=(id,name)=>JSON.stringify({round:1,selected:id,summons:[{id,name,hp:1,maxHp:2}]});
 h.memory.set(key('hero-a'),state('summon-a','Сова'));
 h.memory.set(key('hero-b'),state('summon-b','Фея'));
 h.api.view();
 await h.click('play-summons');
 const callback=h.get('play-summon-dialog').onclick;
 h.context('b','hero-b');
 callback({target:{closest:()=>({id:'play-remove-summon',dataset:{}})}});
 callback({target:{closest:()=>({id:'',dataset:{playSelectSummon:''}})}});
 assert.equal(h.memory.get(key('hero-b')),state('summon-b','Фея'));
 assert.match(h.api.view(),/Фея/);
});

test('a bestiary summon keeps its complete rules snapshot in the battle context',async()=>{
 const h=harness(),key='skaz-play-battle-v1:'+JSON.stringify(['local','hero-a']);
 const entry=bundledCatalog().bundle.entries.find(row=>row.id==='srd51:2014:monster:winter-wolf');
 assert.equal(h.api.canSummonEntry({...entry,text:''}),false);
 assert.equal(h.api.canSummonEntry(entry),true);
 h.setPage('library');
 h.api.addCatalogSummon(entry);
 assert.equal(h.page(),'play');
 const saved=JSON.parse(h.memory.get(key));
 const [summon]=saved.summons;
 assert.equal(saved.selected,summon.id);
 assert.deepEqual([summon.hp,summon.maxHp],[75,75]);
 assert.deepEqual(summon.entry,entry);
 assert.match(h.api.view(),/id="play-summon-stat-block"/);

 h.context('other','hero-b');
 assert.equal(h.api.summonActive(),false);
 h.context('again','hero-a');
 assert.equal(h.api.summonActive(),true);
 let statBlockFocus;
 await h.click('play-summon-stat-block',{}, {id:'play-summon-stat-block',dataset:{},focus:options=>{statBlockFocus={...options};}});
 assert.deepEqual(statBlockFocus,{preventScroll:true});
 assert.deepEqual(JSON.parse(JSON.stringify(h.reads[0][0])),entry);
 assert.equal(h.reads[0][2](),true);

 h.context('new-view','hero-b');
 assert.equal(h.reads[0][2](),false);
 h.memory.set(key,JSON.stringify({...saved,summons:[{...summon,entry:{kind:'monster'}}]}));
 h.context('reload','hero-a');
 assert.equal(h.api.summonActive(),true);
 assert.doesNotMatch(h.api.view(),/id="play-summon-stat-block"/);
});

test('full summon list explains the limit before entry and keeps all participants editable',async()=>{
 for(const selected of [null,'12']){
  const h=harness({environment:{render(){}}}),key='skaz-play-battle-v1:'+JSON.stringify(['local','hero-a']);
  const summons=Array.from({length:12},(_,i)=>({id:String(i+1),name:'Страж',hp:i+1,maxHp:12}));
  h.memory.set(key,JSON.stringify({round:1,selected,summons}));
  h.api.manageSummons();
  assert.match(h.html(),/до 12 призывов/);
  assert.equal(h.html().match(/data-play-select-summon=/g).length,13);
  assert.doesNotMatch(h.html(),/play-summon-new|play-summon-bestiary|Добавить призыв/);
  if(!selected){
   assert.doesNotMatch(h.html(),/play-summon-form/);
   continue;
  }
  assert.match(h.html(),/Убрать призыв<\/button>/);
  h.get('play-summon-form').onsubmit({preventDefault(){},target:{elements:{name:{value:'Страж'},hp:{value:'0'},maximum:{value:'12'}}}});
  const saved=JSON.parse(h.memory.get(key));
  summons[11].hp=0;
  assert.deepEqual(saved.summons,summons);
 }
});

test('editing summon hits has one save action and an implicit submit keeps the selected summon at zero',async()=>{
 const h=harness({environment:{render(){}}}),key='skaz-play-battle-v1:'+JSON.stringify(['local','hero-a']);
 const original={id:'a',name:'Искра',hp:14,maxHp:20};
 h.memory.set(key,JSON.stringify({round:2,selected:'a',summons:[original]}));
 h.api.manageSummons('workspace-health','health');
 assert.match(h.html(),/Хиты призыва/);
 assert.equal(h.get('dialog').revealFocusOnResize,true);
 assert.equal((h.html().match(/type="submit"/g)||[]).length,1);
 assert.doesNotMatch(h.html(),/Добавить призыв|Выбрать в бестиарии|Убрать призыв/);
 const submit=h.get('play-summon-form').onsubmit;
 const input={preventDefault(){},target:{elements:{hp:{value:'0'},maximum:{value:'20'}}}};
 submit(input);
 assert.deepEqual(JSON.parse(h.memory.get(key)),{round:2,selected:'a',summons:[{...original,hp:0}]});
 assert.match(h.api.view(),/Искра[\s\S]*Хиты: 0 из 20/);
 input.target.elements.hp.value='9';
 submit(input);
 assert.equal(JSON.parse(h.memory.get(key)).summons[0].hp,0);

 await h.click('play-summons');
 assert.equal((h.html().match(/type="submit"/g)||[]).length,1);
 assert.match(h.html(),/Сохранить изменения/);
 assert.equal(h.get('dialog').revealFocusOnResize,true);
 const form=h.get('play-summon-form');
 form.elements={name:{value:original.name,focus(){}},hp:{value:'0'},maximum:{value:'20'}};
 h.get('play-summon-dialog').onclick({target:{closest:()=>({id:'play-summon-new',dataset:{}})}});
 assert.match(h.html(),/Новый призыв/);
 assert.match(h.html(),/name="name" maxlength="80" required value=""/);
 assert.doesNotMatch(h.html(),/Сохранить изменения/);
 form.onsubmit({preventDefault(){},target:{elements:{name:{value:'Фея'},hp:{value:'4'},maximum:{value:'5'}}}});
 const saved=JSON.parse(h.memory.get(key));
 assert.equal(saved.summons.length,2);
 assert.deepEqual(saved.summons[0],{...original,hp:0});
 assert.equal(saved.summons[1].name,'Фея');
});

test('cancelling new summon restores the original unsaved edit without changing its ID',async()=>{
 for(const useNativeCancel of [false,true]){
  const h=harness({environment:{render(){}}});
  const key='skaz-play-battle-v1:'+JSON.stringify(['local','hero-a']);
  const initial=JSON.stringify({round:2,selected:'a',summons:[{id:'a',name:'Искра',hp:13,maxHp:20}]});
  h.memory.set(key,initial);
  await h.click('play-summons');
  const form=h.get('play-summon-form');
  const clickDialog=id=>h.get('play-summon-dialog').onclick({target:{closest:()=>({id,dataset:{}})}});
  form.elements={name:{value:'Огонёк',focus(){}},hp:{value:'0'},maximum:{value:'23'}};
  const content=h.get('dialog-content');
  content.scrollTop=51;
  clickDialog('play-summon-new');
  assert.match(h.html(),/Назад к призыву/);
  form.elements={name:{value:'Новая фея'},hp:{value:'4'},maximum:{value:'5'}};
  if(useNativeCancel)assert.equal(h.cancelDialog(),true);
  else clickDialog('play-summon-back');
  assert.match(h.html(),/Сохранить изменения/);
  assert.deepEqual(Object.values(form.elements).map(field=>field.value),['Огонёк','0','23']);
  assert.equal(content.scrollTop,51);
  assert.equal(h.memory.get(key),initial);

  form.elements.name.focus=()=>{};
  clickDialog('play-summon-new');
  h.context('other-game','hero-b');
  assert.equal(h.cancelDialog(),false);
  assert.equal(h.memory.get(key),initial);
 }
});

test('returning from the bestiary restores the summon draft without saving it or crossing games',async()=>{
 let resume;
 const h=harness({
  environment:{window:{scrollY:52}},
  openBestiary:callback=>{resume=callback;h.setPage('library');},
 });
 const key='skaz-play-battle-v1:'+JSON.stringify(['local','hero-a']);
 const initial=JSON.stringify({round:2,selected:'a',summons:[{id:'a',name:'Искра',hp:13,maxHp:20}]});
 h.memory.set(key,initial);
 await h.click('play-summons');
 const form=h.get('play-summon-form');
 const open=()=>h.get('play-summon-dialog').onclick({target:{closest:()=>({id:'play-summon-bestiary',dataset:{}})}});
 const draft=['Огонёк','0','23'];
 form.elements=Object.fromEntries(['name','hp','maximum'].map((key,index)=>[key,{value:draft[index]}]));
 open();
 assert.equal(h.page(),'library');
 assert.equal(h.get('dialog').open,false);
 Object.values(form.elements).forEach(field=>{field.value='';});
 resume();
 assert.equal(h.page(),'play');
 assert.equal(h.get('dialog').open,true);
 assert.deepEqual(Object.values(form.elements).map(field=>field.value),draft);
 assert.equal(h.memory.get(key),initial);

 open();
 h.context('other-game','hero-b');
 resume();
 assert.equal(h.page(),'library');
 assert.equal(h.get('dialog').open,false);
 assert.equal(h.memory.get(key),initial);
});

test('identical summons keep separate labels, raw names and health when edited and removed',async()=>{
 const h=harness({environment:{render(){}}});
 const key='skaz-play-battle-v1:'+JSON.stringify(['local','hero-a']);
 const first={id:'a',name:'Страж',hp:12,maxHp:12},second={...first,id:'b'};
 h.memory.set(key,JSON.stringify({round:2,selected:'b',summons:[first,second]}));
 assert.match(h.api.view(),/id="play-current-actor"[^>]*>Сейчас: №2 · Страж</);
 await h.click('play-summons');
 assert.match(h.html(),/data-play-select-summon="a" aria-pressed="false">№1 · «Страж» · хиты 12\/12/);
 assert.match(h.html(),/data-play-select-summon="b" aria-pressed="true">[^]*?№2 · «Страж» · хиты 12\/12/);
 assert.match(h.html(),/name="name"[^>]*value="Страж"/);
 const form=h.get('play-summon-form');
 form.elements={name:{value:second.name},hp:{value:'0'},maximum:{value:'12'}};
 form.onsubmit({target:form,preventDefault(){}});
 assert.deepEqual(JSON.parse(h.memory.get(key)).summons,[first,{...second,hp:0}]);
 await h.click('play-remove-active-summon');
 assert.match(h.html(),/№2 · «Страж» · хиты 0\/12/);
 h.get('play-confirm-remove-summon').onclick();
 assert.deepEqual(JSON.parse(h.memory.get(key)).summons,[first]);
 await h.click('play-actor-next');
 assert.doesNotMatch(h.api.view(),/№[12] · Страж/);
});

test('the active summon is escaped in the switcher, arrow descriptions and roster',async()=>{
 const h=harness({environment:{render(){}}});
 const key='skaz-play-battle-v1:'+JSON.stringify(['local','hero-a']);
 const member={id:'a',name:'Страж <лес> "А"',hp:4,maxHp:5};
 h.memory.set(key,JSON.stringify({round:1,selected:'a',summons:[member]}));
 const screen=h.api.view();
 assert.equal((screen.match(/aria-describedby="play-current-actor"/g)||[]).length,2);
 assert.match(screen,/id="play-summons"[^>]*aria-label="Призывы · 1\. Страж &lt;лес&gt; &quot;А&quot;"/);
 assert.doesNotMatch(screen,/<лес>/);
 assert.doesNotMatch(screen,/id="skip-to-resources"/);
 await h.click('play-summons');
 assert.doesNotMatch(h.html(),/<лес>/);
});

test('removing a summon confirms the active ID and ignores an old confirmation after changing game',async()=>{
 const h=harness({environment:{render(){}}}),key=id=>'skaz-play-battle-v1:'+JSON.stringify(['local',id]);
 const first={id:'a',name:'Искра',hp:0,maxHp:3};
 const second={id:'b',name:'Искра',hp:3,maxHp:3};
 const original=JSON.stringify({round:2,selected:'a',summons:[first,second]});
 h.memory.set(key('hero-a'),original);
 assert.match(h.api.view(),/id="play-remove-active-summon"[^>]*>Убрать призыв/);
 await h.click('play-remove-active-summon');
 assert.match(h.html(),/Убрать призыв из списка\?[\s\S]*id="play-remove-member">№1 · «Искра» · хиты 0\/3/);
 assert.equal(h.html().match(/aria-describedby="play-remove-member"/g).length,2);
 assert.match(h.html(),/data-cancel-on-close/);
 assert.equal(h.get('dialog').revealFocusOnResize,true);
 h.get('play-cancel-remove-summon').onclick();
 assert.equal(h.memory.get(key('hero-a')),original);
 await h.click('play-remove-active-summon');
 h.get('play-confirm-remove-summon').onclick();
 assert.deepEqual(JSON.parse(h.memory.get(key('hero-a'))),{round:2,selected:null,summons:[second]});
 assert.doesNotMatch(h.api.view(),/id="play-remove-active-summon"/);

 await h.click('play-actor-next');
 await h.click('play-remove-active-summon');
 const confirmOld=h.get('play-confirm-remove-summon').onclick;
 const other=JSON.stringify({round:7,selected:'b',summons:[second]});
 h.memory.set(key('hero-b'),other);
 h.context('new-game','hero-b');
 assert.equal(h.cancelDialog(),false);
 confirmOld();
 assert.equal(h.memory.get(key('hero-b')),other);
 assert.equal(JSON.parse(h.memory.get(key('hero-a'))).summons.length,1);
});

test('a summon editor and its removal confirmation expire after a route round trip',async()=>{
 const h=harness({environment:{render(){},routeVersion:1}});
 const key='skaz-play-battle-v1:'+JSON.stringify(['local','hero-a']);
 const initial=JSON.stringify({round:0,selected:'a',summons:[{id:'a',name:'Искра',hp:3,maxHp:5}]});
 h.memory.set(key,initial);
 await h.click('play-summons');
 assert.match(h.html(),/id="play-summon-dialog"[^>]*data-close-on-route-change/);
 const form=h.get('play-summon-form');
 form.elements={name:{value:'Огонёк'},hp:{value:'0'},maximum:{value:'6'}};
 const oldSubmit=form.onsubmit;
 h.get('play-summon-dialog').onclick({target:{closest:()=>({id:'play-remove-summon',dataset:{}})}});
 assert.match(h.html(),/id="play-remove-summon-confirmation"[^>]*data-close-on-route-change/);
 const oldRemove=h.get('play-confirm-remove-summon').onclick;
 h.setPage('hero');
 h.setRouteVersion(2);
 h.setPage('play');
 h.setRouteVersion(3);
 oldSubmit({target:form,preventDefault(){}});
 oldRemove();
 assert.equal(h.cancelDialog(),false);
 assert.equal(h.memory.get(key),initial);
});

test('button and native cancellation restore the same unsaved summon draft',async()=>{
 for(const useNativeCancel of [false,true]){
  const h=harness({environment:{render(){}}}),key='skaz-play-battle-v1:'+JSON.stringify(['local','hero-a']);
  const initial=JSON.stringify({round:0,selected:'a',summons:[{id:'a',name:'Искра',hp:3,maxHp:5}]});
  h.memory.set(key,initial);
  await h.click('play-summons');
  const form=h.get('play-summon-form');
  form.elements={name:{value:'Огонёк'},hp:{value:'0'},maximum:{value:'6'}};
  const content=h.get('dialog-content');
  content.scrollTop=72;
  h.get('play-summon-dialog').onclick({target:{closest:()=>({id:'play-remove-summon',dataset:{}})}});
  content.scrollTop=0;
  form.elements={name:{value:'Искра'},hp:{value:'3'},maximum:{value:'5'}};
  assert.equal(h.get('dialog').revealFocusOnResize,true);
  const cancelled=useNativeCancel?h.cancelDialog():h.get('play-cancel-remove-summon').onclick();
  assert.equal(cancelled,true);
  assert.equal(h.get('dialog').revealFocusOnResize,true);
  assert.equal(content.scrollTop,72);
  assert.deepEqual(Object.values(form.elements).map(field=>field.value),['Огонёк','0','6']);
  assert.equal(h.cancelDialog(),undefined,'The restored manager uses native closing again');
  assert.equal(h.memory.get(key),initial);
 }
});

test('a wounded bestiary summon starts at the source remainder and preserves the maximum', () => {
 const h=harness({environment:{render(){}}}),key='skaz-play-battle-v1:'+JSON.stringify(['local','hero-a']);
 const [entry]=JSON.parse(readFileSync(new URL('../catalog/legacy-2014-frozen-sick-damaged-golem.json',import.meta.url),'utf8')).entries;
 for(const initialHitPoints of [94,-1,1.5,'5',null]){
  assert.equal(h.api.canSummonEntry({...entry,monster:{...entry.monster,initialHitPoints}}),false);
 }
 h.api.addCatalogSummon(entry);
 const atZero={...entry,monster:{...entry.monster,initialHitPoints:0}};
 h.api.addCatalogSummon(atZero);
 const saved=JSON.parse(h.memory.get(key));
 assert.deepEqual(saved.summons.map(summon=>[summon.hp,summon.maxHp]),[[5,93],[0,93]]);
 assert.deepEqual(saved.summons[0].entry,entry);
 h.context('other','hero-b');
 h.context('again','hero-a');
 assert.equal(h.api.summonActive(),true);
 assert.match(h.api.view(),/id="play-summon-stat-block"/);
});

test('sheet notifications distinguish waiting, retry and refusal on both screens',()=>{
 const ui=vm.runInNewContext(uiSource+'\nSkazUI');
 for(const screen of ['inventory','play']){
  const render=state=>ui.sheetSaveNotice(state,'Ошибка <b>тест</b>',screen);
  assert.match(render('saving'),screen==='inventory'?/Предметы появятся/:/Заклинания и расходники/);
  assert.match(render('pending'),new RegExp(screen+'-selection-menu'));
  assert.match(render('rejected'),new RegExp(screen+'-review-sheet'));
  assert.match(render('rejected'),/Ошибка &lt;b&gt;тест&lt;\/b&gt;/);
  for(const state of ['saving','conflict','denied','rejected']){
   assert.doesNotMatch(render(state),/selection-menu|Повтори сохранение|<b>/);
  }
  assert.equal(render(null),'');
 }
});
