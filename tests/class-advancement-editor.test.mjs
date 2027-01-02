import test from 'node:test';
import assert from 'node:assert/strict';
import {walk,environment} from './helpers/advancement-dom.mjs';
const data=()=>({revision:2,characterId:'fixture-character',classId:'fighter',className:'Воин',fromLevel:4,abilities:{str:10,dex:10,con:14,int:10,wis:10,cha:10},hp:7,maxHp:20,hitDie:10,plan:{choices:[],requiresFeatureReview:[]},options:{}});
const summary=({fromLevel=4}={})=>({fromLevel,toLevel:fromLevel+1,hitPoints:{maximumDelta:8,beforeMaximum:20,afterMaximum:28,current:7,fromLevel:8,retroactive:0},abilityChanges:[],proficiency:{before:2,after:3},newResources:[],unmanagedResources:[]});
const saved=()=>({characterSheet:{level:5},state:{maxHp:28}});

test('lost response preserves byte-identical command and double submit cannot duplicate a pending save',async()=>{
 const e=environment(),bodies=[];let release,returns=0;const editor=await e.mount(e.root,{load:async()=>({...data(),manualAdvancementAvailable:true}),preview:async()=>summary(),onBack:()=>{returns++;},send:body=>{bodies.push(body);if(bodies.length===1)return Promise.reject(Error('Lost'));return new Promise(resolve=>release=resolve);}});
 await e.button('Проверить повышение').onclick();assert.equal(editor.writeUnconfirmed,false);await e.button('Подтвердить повышение').onclick();assert.equal(editor.writeUnconfirmed,true);assert.equal(e.button('Повторить сохранение').hidden,false);assert.equal(e.button('Проверить повышение').disabled,true);
 const message=walk(e.root).find(node=>node.role==='alert');
 assert.equal(message.hidden,false);
 assert.match(message.textContent,/Для безопасного повтора используй ту же команду/);
 assert.equal(e.button('Проверить повышение').hidden,true); const back=e.button('К выбору класса'); assert.equal(back.disabled,true); back.onclick(); assert.equal(returns,0);
 const retry=e.button('Повторить сохранение').onclick();await e.button('Повторить сохранение').onclick();assert.equal(bodies.length,2);assert.equal(bodies[0],bodies[1]);release(saved());await retry;assert.equal(editor.writeUnconfirmed,false);assert.match(e.status(),/Сохранено: уровень 5/);assert.equal(e.button('Повторить сохранение').hidden,true);assert.equal(message.hidden,true);assert.equal(message.textContent,'');
});

test('pending apply and exact retry retain their focused action and uncertainty',async()=>{
 const e=environment(),commands=[];
 let fail,finish;
 const editor=await e.mount(e.root,{load:async()=>data(),preview:async()=>summary(),send:body=>{
  commands.push(body);
  return new Promise((resolve,reject)=>{finish=resolve;fail=reject;});
 }});
 await e.button('Проверить повышение').onclick();
 const apply=e.button('Подтвердить повышение'),retry=e.button('Повторить сохранение');
 apply.focus();
 const first=apply.onclick();
 assert.equal(e.document.activeElement,apply);
 assert.equal(apply['data-advancement-waiting'],'Сохраняю повышение…');
 assert.equal(apply.disabled,false);
 assert.equal(editor.writeUnconfirmed,true);
 await apply.onclick();
 assert.equal(commands.length,1);
 fail(Error('Ответ потерян'));
 await first;
 const alert=walk(e.root).find(node=>node.role==='alert');
 assert.equal(e.document.activeElement,retry);
 const second=retry.onclick();
 assert.equal(retry['aria-disabled'],'true');
 assert.equal(alert.hidden,false);
 await retry.onclick();
 assert.equal(commands.length,2);
 assert.equal(commands[0],commands[1]);
 finish(saved());
 await second;
 assert.equal(retry['aria-disabled'],undefined);
 assert.equal(alert.hidden,true);
 assert.equal(editor.writeUnconfirmed,false);
});

test('definite conflict requires explicit reconciliation, reloads revision and never auto-resubmits',async()=>{
 const e=environment(),settled=[];let loads=0,sends=0;const editor=await e.mount(e.root,{load:async()=>({...data(),revision:++loads}),preview:async()=>summary(),onWriteSettled(){settled.push(editor.writeUnconfirmed);},send:async()=>{sends++;throw Object.assign(Error('Conflict'),{notApplied:true});}});
 assert.deepEqual(settled,[]);
 await e.button('Проверить повышение').onclick();await e.button('Подтвердить повышение').onclick();assert.equal(editor.writeUnconfirmed,false);assert.equal(e.button('Повторить сохранение').hidden,true);assert.equal(e.button('Обновить план').hidden,false);assert.equal(loads,1);
 assert.deepEqual(settled,[false]);
 await e.button('Обновить план').onclick();assert.equal(loads,2);assert.equal(sends,1);assert.equal(e.button('Подтвердить повышение').hidden,true);assert.equal(e.button('Проверить повышение').disabled,false);
});

test('a pending reconciliation keeps its trigger and the conflict reason visible',async()=>{
 const e=environment();let fail,loads=0,writes=0,previews=0;
 await e.mount(e.root,{
  load:async()=>++loads===2?new Promise((resolve,reject)=>{fail=reject;}):({...data(),revision:loads===3?3:2}),
  preview:async()=>{if(++previews===1)throw Object.assign(Error('Лист обновился'),{status:409});return summary();},
  send:async()=>{writes++;return saved();}
 });
 const check=e.button('Проверить повышение'),reload=e.button('Обновить план');
 check.focus();
 await check.onclick();
 const alert=walk(e.root).find(node=>node.role==='alert');
 assert.equal(e.document.activeElement,reload);
 const pending=reload.onclick();
 assert.equal(reload['data-advancement-waiting'],'Сверяю план…');
 assert.match(alert.textContent,/Лист обновился/);
 assert.equal(alert.hidden,false);
 await reload.onclick();
 assert.equal(loads,2);
 fail(Error('Сверка недоступна'));
 await pending;
 assert.equal(e.document.activeElement,reload);
 assert.equal(reload['aria-disabled'],undefined);
 assert.match(alert.textContent,/Сверка недоступна/);
 await reload.onclick();
 assert.equal(alert.hidden,true);
 assert.equal(e.document.activeElement,check);
 assert.equal(e.button('Подтвердить повышение').hidden,true);
 assert.equal(writes,0);
});

test('a rejected retry does not settle whether the original command was applied',async()=>{
 const e=environment(),settled=[];let sends=0,loads=0;
 const editor=await e.mount(e.root,{
  load:async()=>{if(++loads===2)throw Error('No connection');return data();},
  preview:async()=>summary(),
  onWriteSettled(){settled.push(editor.writeUnconfirmed);},
 send:async()=>{if(++sends===1)throw Error('response lost');throw Object.assign(Error('Access denied'),{notApplied:true});}
 });
 await e.button('Проверить повышение').onclick();
 await e.button('Подтвердить повышение').onclick();
 await e.button('Повторить сохранение').onclick();
 assert.equal(editor.writeUnconfirmed,true);
 const alert=walk(e.root).find(node=>node.role==='alert');
 assert.match(alert.textContent,/Результат первой записи неизвестен/);
 assert.equal(e.button('Обновить план').hidden,false);
 await e.button('Обновить план').onclick();
 assert.equal(editor.writeUnconfirmed,true);
 assert.match(alert.textContent,/Результат первой записи пока неизвестен/);
 await e.button('Обновить план').onclick();
 assert.equal(editor.writeUnconfirmed,false);
 assert.deepEqual(settled,[false]);
 assert.equal(sends,2);
});
test('a partial preview cannot show placeholder numbers or authorize confirmation',async()=>{
 const e=environment();let body,writes=0;
 const plan={...data().plan,hitPoints:{base:6}};
 await e.mount(e.root,{load:async()=>({...data(),plan}),preview:async()=>body,send:async()=>{writes++;return saved();}});
 const methods=walk(e.root).find(node=>node.name==='hpMethod').children;
 assert.deepEqual(methods.map(option=>option.textContent),['Фиксировано (6)','Мой бросок (к10)']);
 const alert=walk(e.root).find(node=>node.role==='alert');
 const panel=walk(e.root).find(node=>node.className==='advancement-summary panel');
 const partialBodies=[
  {...summary(),hitPoints:{maximumDelta:8}},
  {...summary(),toLevel:7},
  {...summary(),fromLevel:undefined},
  {...summary(),proficiency:{before:2}},
  {...summary(),newResources:undefined},
  {...summary(),newResources:[{name:'Ярость'}]},
  {...summary(),newResources:[{name:'Ярость',max:2,unlimited:'false'}]},
  {...summary(),newResources:[{name:'Ярость',max:2,unlimited:true}]},
  {...summary(),hitPoints:{...summary().hitPoints,draconicResilience:'missing'}},
  {...summary(),unmanagedResources:null},
  {...summary(),preparedSpells:[{}]},
  {...summary(),primalChampion:{before:{str:20,con:20}}},
  {...summary(),classSaveBenefits:{origin:{name:'Алмазная душа'},saveProficiencies:['unknown']}}
 ];
 for(body of partialBodies){
  await e.button('Проверить повышение').onclick();
  assert.equal(e.button('Подтвердить повышение').hidden,true);
  assert.match(alert.textContent,/Сервер не подтвердил значения итога/);
  assert.equal(e.document.activeElement,alert);
  assert.equal(panel.hidden,true);
  assert.equal(panel.children.length,0);
  await e.button('Подтвердить повышение').onclick();
  assert.equal(writes,0);
 }
 body=summary();
 await e.button('Проверить повышение').onclick();
 assert.equal(alert.hidden,true);
 assert.equal(e.button('Подтвердить повышение').hidden,false);
});

test('Enter in a numeric field previews through the ordinary button without saving',async()=>{
 const e=environment();let previews=0,writes=0,request;
 await e.mount(e.root,{load:async()=>data(),preview:async()=>{previews++;return summary();},send:async()=>{writes++;return saved();}});
 const form=e.root.children.find(node=>node.tagName==='form');
 const check=e.button('Проверить повышение');
 check.click=()=>{request=check.onclick();};
 const target=walk(form).find(node=>node.name==='hpRoll');
 function press(overrides={}){
  let prevented=false;
  form.listeners.keydown[0]({key:'Enter',target,preventDefault(){prevented=true;},...overrides});
  return prevented;
 }
 assert.equal(press({isComposing:true}),false);
 assert.equal(press({repeat:true}),false);
 assert.equal(press({target:{type:'search'}}),false);
 assert.equal(previews,0);
 assert.equal(press(),true);
 await request;
 assert.equal(previews,1);
 assert.equal(e.button('Подтвердить повышение').hidden,false);
 check.disabled=true;
 assert.equal(press(),true);
 assert.equal(previews,1);
 assert.equal(writes,0);
});

test('preview validation announces the error next to the actions and clears it after an edit',async()=>{
 const fixture=environment();
 let previews=0,saves=0;
 await fixture.mount(fixture.root,{
  load:async()=>data(),
  preview:async()=>{
   if(++previews===1)throw Object.assign(Error('Введи корректный бросок'),{status:422});
   return summary();
  },
  send:async()=>{saves++;return saved();}
 });
 const check=fixture.button('Проверить повышение');
 const apply=fixture.button('Подтвердить повышение');
 const validation=walk(fixture.root).find(node=>node.role==='alert');
 check.focus();
 await check.onclick();
 assert.equal(validation.hidden,false);
 assert.equal(validation.textContent,'Введи корректный бросок');
 assert.equal(fixture.document.activeElement,validation);
 assert.equal(check.disabled,false);
 assert.equal(apply.hidden,true);
 assert.equal(saves,0);
 const roll=walk(fixture.root).find(node=>node.name==='hpRoll');
 roll.value='6';
 roll.emit('input');
 assert.equal(validation.hidden,true);
 assert.equal(validation.textContent,'');
 await check.onclick();
 assert.equal(apply.hidden,false);
 assert.equal(saves,0);
});

test('a pending preview keeps the focused action and ignores repeated activation',async()=>{
 const e=environment();let finish,previews=0,writes=0;
 await e.mount(e.root,{load:async()=>data(),preview:()=>{
  previews++;
  return new Promise(resolve=>finish=resolve);
 },send:async()=>{writes++;return saved();}});
 const check=e.button('Проверить повышение');
 check.focus();
 const work=check.onclick();
 assert.equal(check.disabled,false);
 assert.equal(check['aria-disabled'],'true');
 assert.equal(check['data-advancement-waiting'],'Проверяю итог…');
 assert.equal(e.document.activeElement,check);
 assert.equal(e.button('Подтвердить повышение').hidden,true);
 await check.onclick();
 assert.equal(previews,1);
 finish(summary());
 await work;
 assert.equal(check['aria-disabled'],undefined);
 assert.equal(check['data-advancement-waiting'],undefined);
 assert.equal(e.document.activeElement.textContent,'Итог повышения · Воин 4 → 5');
 assert.equal(writes,0);
});

test('the successful review reveals hit points before the binding notice',async()=>{
 const e=environment(),scrolls=[];
 const create=e.document.createElement;
 e.document.createElement=function(tag){
  const node=create.call(this,tag);
  node.scrollIntoView=options=>scrolls.push({node,block:options.block});
  return node;
 };
 await e.mount(e.root,{load:async()=>({...data(),manualAdvancementAvailable:true}),preview:async()=>summary(),send:async()=>saved()});
 const check=e.button('Проверить повышение');
 check.focus();
 await check.onclick();
 const panel=walk(e.root).find(node=>node.className==='advancement-summary panel');
 const [title,hits]=panel.children;
 assert.equal(e.document.activeElement,title);
 assert.match(hits.textContent,/Максимум хитов/);
 assert.match(panel.children.at(-1).textContent,/Подтверждение свяжет класс/);
 assert.deepEqual(scrolls,[{node:title,block:'start'}]);
});

test('the roll validation announces its field and restores focus without saving',async()=>{
 const e=environment();let previews=0,writes=0;
 await e.mount(e.root,{load:async()=>data(),preview:async()=>{
  if(++previews===1)throw Object.assign(Error('Введи целый результат броска от 1 до 10.'),{status:422,field:'hpRoll'});
  return summary();
 },send:async()=>{writes++;return saved();}});
 const method=walk(e.root).find(node=>node.name==='hpMethod');
 const roll=walk(e.root).find(node=>node.name==='hpRoll');
 method.value='roll';method.emit('change');roll.value='11';
 await e.button('Проверить повышение').onclick();
 const alert=walk(e.root).find(node=>node.role==='alert');
 assert.equal(e.document.activeElement,alert);
 assert.equal(roll['aria-invalid'],'true');
 assert.equal(roll['aria-describedby'],alert.id);
 assert.equal(e.button('Подтвердить повышение').hidden,true);
 e.button('К броску хитов').onclick();
 assert.equal(e.document.activeElement,roll);
 roll.value='6';roll.emit('input');
 assert.equal(roll['aria-invalid'],undefined);
 assert.equal(roll['aria-describedby'],undefined);
 await e.button('Проверить повышение').onclick();
 assert.equal(writes,0);
 assert.equal(e.button('Подтвердить повышение').hidden,false);
});

test('a blocked plan offers a manual action without submitting a partial automatic choice',async()=>{
 const fixture=environment();
 let manualOpens=0,previews=0;
 const plan={choices:[{id:'subclass',kind:'subclass',count:1,required:true}],requiresFeatureReview:[]};
 await fixture.mount(fixture.root,{
  load:async()=>({...data(),plan,manualAdvancementAvailable:true}),
  preview:async()=>{previews++;return summary();},
  send:async()=>{throw Error('must not save');},
  onManual:()=>{manualOpens++;}
 });
 const manual=fixture.button('Изменить уровни вручную');
 const check=fixture.button('Проверить повышение');
 assert.equal(manual.hidden,false);
 assert.equal(manual.type,'button');
 assert.equal(check.hidden,true);
 await check.onclick();
 manual.onclick();
 assert.equal(previews,0);
 assert.equal(manualOpens,1);
});

test('binding removes manual advancement and the class picker even when the next plan read fails',async()=>{
 const fixture=environment();
 const plan={choices:[{id:'subclass',kind:'subclass',count:1,required:true}],requiresFeatureReview:[]};
 const resources=[{id:'class-fighter-second-wind',name:'Второе дыхание',max:1,canCreate:true,counters:[]}];
 let loads=0,binds=0;
 await fixture.mount(fixture.root,{
  load:async()=>{
   if(++loads===2)throw Error('План недоступен');
   return {...data(),revision:1+loads,plan,manualAdvancementAvailable:loads===1,resourceSetup:loads===1?resources:[]};
  },
  preview:async()=>{throw Error('must not preview');},
  send:async(body,kind)=>{assert.equal(kind,'bind');binds++;return saved();},
  onBack:()=>{throw Error('must not return to the class picker');},
  onManual:()=>{throw Error('must not open manual editor');}
 });
 const manual=fixture.button('Изменить уровни вручную');
 const back=fixture.button('К выбору класса');
 assert.equal(manual.hidden,false);
 assert.equal(back.hidden,false);
 walk(fixture.root).find(node=>node.className==='advancement-resource').children[0].value='create';
 await fixture.button('Подключить выбранные ресурсы').onclick();
 assert.equal(manual.hidden,true);
 assert.equal(back.hidden,true);
 assert.equal(fixture.button('Обновить план').hidden,false);
 await fixture.button('Обновить план').onclick();
 assert.equal(fixture.button('Изменить уровни вручную'),undefined);
 assert.equal(fixture.button('К выбору класса'),undefined);
 assert.equal(binds,1);
});

test('a spell rejection guides only to the server-named group and preserves its search',async()=>{
 const e=environment(),first='cantrips',second='book';
 const choices=[{id:first,kind:'cantrips',count:1,required:true},{id:second,kind:'spellbook-spells',count:2,required:true}];
 const options={
  [first]:[{spellId:'light',name:{ru:'Свет',en:'Light'},level:0}],
  [second]:[{spellId:'web',name:{ru:'Паутина',en:'Web'},level:2},{spellId:'sleep',name:{ru:'Сон',en:'Sleep'},level:1}]
 };
 let choiceId='old-choice';
 await e.mount(e.root,{
  load:async()=>({...data(),plan:{choices,requiresFeatureReview:[]},options}),
  preview:async()=>{throw Object.assign(Error('Нужно выбрать 2 разных заклинаний'),{status:422,choiceId});},
  send:async()=>{throw Error('preview cannot save');}
 });
 const check=e.button('Проверить повышение');
 const searches=walk(e.root).filter(node=>node.type==='search');
 const chosen=walk(e.root).find(node=>node.type==='checkbox'&&node.value==='web');
 chosen.checked=true;chosen.emit('change');
 const circle=walk(e.root).find(node=>node['aria-label']==='Круг');
 assert.deepEqual(circle.children.map(option=>option.value),['','1','2']);
 circle.value='1';circle.emit('change');
 assert.equal(chosen.parent.hidden,false);
 assert.equal(chosen.parent.children.at(-1).textContent,'Выбрано · вне поиска');
 searches[1].value='поиск';searches[1].emit('input');
 await check.onclick();
 assert.equal(e.button('К выбору заклинаний'),undefined);
 choiceId=second;
 await check.onclick();
 const guide=e.button('К выбору заклинаний');
 assert.equal(guide.hidden,false);
 guide.onclick();
 assert.equal(e.document.activeElement,searches[1]);
 assert.equal(searches[1].value,'поиск');
 assert.equal(circle.value,'1');
 assert.equal(chosen.checked,true);
 assert.equal(e.button('Подтвердить повышение').hidden,true);
});

test('search leaves the checked preview valid until a selected spell changes',async()=>{
 const fixture=environment();
 const choice={id:'book',kind:'spellbook-spells',count:1,required:true};
 const options=[{spellId:'web',name:{ru:'Паутина',en:'Web'},level:2},{spellId:'misty-step',name:{ru:'Туманный шаг',en:'Misty Step'},level:2}];
 let writes=0;
 await fixture.mount(fixture.root,{
  load:async()=>({...data(),plan:{choices:[choice],requiresFeatureReview:[]},options:{book:options}}),
  preview:async()=>summary(),
  send:async()=>{writes++;return saved();}
 });
 const search=walk(fixture.root).find(node=>node.type==='search');
 const selected=walk(fixture.root).find(node=>node.type==='checkbox'&&node.value==='web');
 const other=walk(fixture.root).find(node=>node.type==='checkbox'&&node.value==='misty-step');
 const apply=fixture.button('Подтвердить повышение');
 const empty=walk(fixture.root).find(node=>node.tagName==='div'&&node.role==='status');
 selected.checked=true;
 selected.emit('change');
 await fixture.button('Проверить повышение').onclick();
 search.value='не найдено';
 search.emit('input');
 search.emit('change');
 assert.equal(apply.hidden,false);
 assert.equal(selected.parent.hidden,false);
 assert.equal(other.parent.hidden,true);
 assert.equal(empty.textContent,'Найдено: 0');
 assert.equal(selected.parent.children.at(-1).textContent,'Выбрано · вне поиска');
 assert.equal(writes,0);
 selected.focus();
 selected.checked=false;
 selected.emit('change');
 assert.equal(selected.parent.hidden,true);
 assert.equal(fixture.document.activeElement,search);
 assert.equal(apply.hidden,true);
 search.value='misty';
 search.emit('input');
 assert.equal(other.parent.hidden,false);
 assert.equal(empty.textContent,'Найдено: 1');
});

test('confirmed save conflict discards the stale preview and keeps choices for the same plan',async()=>{
 const fixture=environment();
 const previews=[],saves=[];
 let loads=0,mutation=0;
 await fixture.mount(fixture.root,{
  load:async()=>++loads===1?data():{...data(),revision:3,hp:6,maxHp:22},
  preview:async command=>{previews.push(command);return summary();},
  send:async body=>{
   saves.push(JSON.parse(body));
   if(saves.length===1)throw Object.assign(Error('Лист обновился'),{status:409,notApplied:true});
   return saved();
  },
  newId:()=>String(++mutation)
 });
 const check=fixture.button('Проверить повышение');
 const apply=fixture.button('Подтвердить повышение');
 const reconcile=fixture.button('Обновить план');
 const roll=walk(fixture.root).find(node=>node.name==='hpRoll');
 walk(fixture.root).find(node=>node.name==='hpMethod').value='roll';
 roll.value='5';
 await check.onclick();
 apply.focus();
 await apply.onclick();
 assert.equal(fixture.document.activeElement,reconcile);
 assert.equal(check.hidden,true);
 assert.equal(apply.hidden,true);
 assert.equal(walk(fixture.root).some(node=>node.textContent.startsWith('Итог повышения')),false);
 await reconcile.onclick();
 assert.equal(fixture.document.activeElement,check);
 assert.equal(roll.disabled,false);
 assert.equal(roll.value,'5');
 assert.equal(apply.hidden,true);
 assert.equal(saves.length,1);
 await check.onclick();
 assert.deepEqual(previews.map(({expectedRevision,hpRoll})=>[expectedRevision,hpRoll]),[[2,5],[3,5]]);
 await apply.onclick();
 assert.equal(saves[1].expectedRevision,3);
 assert.notEqual(saves[0].mutationId,saves[1].mutationId);
});

test('destroyed editor ignores late preview and save responses',async()=>{
 for(const stage of ['preview','save']){
  const e=environment();let finish;const editor=await e.mount(e.root,{load:async()=>data(),preview:()=>stage==='preview'?new Promise(r=>finish=r):Promise.resolve(summary()),send:()=>new Promise(r=>finish=r)});
  let work=e.button('Проверить повышение').onclick();if(stage==='save'){await work;work=e.button('Подтвердить повышение').onclick();}editor.destroy();finish(stage==='preview'?summary():saved());await work;assert.equal(e.root.children.length,0);
 }
});

test('editing invalidates a checked preview and unsupported required choices never send',async()=>{
 const e=environment();let sends=0;await e.mount(e.root,{load:async()=>data(),preview:async()=>summary(),send:async()=>{sends++;return saved();}});await e.button('Проверить повышение').onclick();walk(e.root).find(n=>n.tagName==='select').emit('change');await e.button('Подтвердить повышение').onclick();assert.equal(sends,0);assert.equal(e.button('Подтвердить повышение').hidden,true);
 const f=environment();await f.mount(f.root,{load:async()=>({...data(),plan:{choices:[{id:'fighter:3:subclass',kind:'subclass',count:1,required:true}],requiresFeatureReview:[]}}),preview:async()=>{throw Error('must not preview');},send:async()=>{throw Error('must not send');}});assert.equal(f.button('Проверить повышение').disabled,true);await f.button('Проверить повышение').onclick();assert.match(f.status(),/неподдерживаемый/);
});

test('baseline resource binding retries identical payload and reloads the new revision before advancement',async()=>{
 const e=environment(),sends=[];let loads=0,drop;
 await e.mount(e.root,{load:async()=>({...data(),revision:++loads,manualAdvancementAvailable:loads===1,resourceSetup:loads===1?[{id:'fighter:second-wind',name:'Второе дыхание',max:1,canCreate:true,counters:[]}]:[]}),preview:async()=>summary(),send:async(body,kind)=>{sends.push({body,kind});if(sends.length===1)return new Promise((resolve,reject)=>drop=reject);return saved();}});
 const select=walk(e.root).find(n=>n.className==='advancement-resource').children[0];select.value='manual';await e.button('Подключить выбранные ресурсы').onclick();assert.equal(sends.length,0);
 const binding=e.button('Подключить выбранные ресурсы');
 select.value='create';
 binding.focus();
 const work=binding.onclick();
 assert.equal(e.document.activeElement,binding);
 assert.equal(binding.disabled,false);
 assert.equal(binding['data-advancement-waiting'],'Подключаю ресурсы…');
 assert.equal(select.disabled,true);
 await binding.onclick();
 assert.equal(sends.length,1);
 drop(Error('Lost'));
 await work;
 assert.equal(binding['aria-disabled'],undefined);
 assert.equal(sends[0].kind,'bind');
 assert.deepEqual(JSON.parse(sends[0].body).create,['fighter:second-wind']);
 await e.button('Повторить сохранение').onclick();assert.equal(sends[0].body,sends[1].body);assert.equal(loads,2);assert.match(e.status(),/Ресурсы подключены/);
 await e.button('Проверить повышение').onclick();await e.button('Подтвердить повышение').onclick();assert.equal(sends[2].kind,'advance');assert.equal(JSON.parse(sends[2].body).expectedRevision,2);
});

test('binding committed before a failed refresh offers reload, never a second mutation',async()=>{
 const e=environment();let loads=0,sends=0;
 await e.mount(e.root,{load:async()=>{loads++;if(loads===2)throw Error('offline');return {...data(),revision:1+loads,manualAdvancementAvailable:loads===1,resourceSetup:loads===1?[{id:'class-fighter-second-wind',name:'Второе дыхание',max:1,canCreate:true,counters:[]}]:[]};},preview:async()=>summary(),send:async()=>{sends++;return saved();}});
 walk(e.root).find(n=>n.className==='advancement-resource').children[0].value='create';await e.button('Подключить выбранные ресурсы').onclick();assert.match(walk(e.root).find(node=>node.role==='alert').textContent,/Ресурсы сохранены/);assert.equal(e.button('Повторить сохранение').hidden,true);assert.equal(e.button('Обновить план').hidden,false);
 await e.button('Обновить план').onclick();assert.equal(loads,3);assert.equal(sends,1);assert.equal(e.button('Проверить повышение').disabled,false);
});

test('a confirmed binding keeps the draft only for the same fresh plan',async()=>{
 for(const changed of [false,true]){
  const e=environment(),commands=[];
  const resources=[{id:'class-fighter-second-wind',name:'Второе дыхание',max:1,canCreate:true,counters:[]}];
  const initial={...data(),manualAdvancementAvailable:true,resourceSetup:resources};
  let loads=0,binds=0;
  await e.mount(e.root,{
   load:async()=>{
    if(++loads<=2)return initial;
    const plan=changed?{...initial.plan,requiresFeatureReview:['Extra Attack']}:initial.plan;
    return {...initial,revision:3,hp:6,plan,manualAdvancementAvailable:false,resourceSetup:[]};
   },
   preview:async command=>{commands.push(command);return summary();},
   send:async(body,kind)=>{assert.equal(kind,'bind');binds++;return saved();}
  });
  const hpMethod=()=>walk(e.root).find(node=>node.name==='hpMethod');
  const hpRoll=()=>walk(e.root).find(node=>node.name==='hpRoll');
  const order=walk(e.root);
  assert.ok(order.indexOf(hpMethod())<order.indexOf(e.button('Подключить выбранные ресурсы')));
  hpMethod().value='roll';hpMethod().emit('change');hpRoll().value='6';
  const binding=e.button('Подключить выбранные ресурсы');
  binding.parent.children.find(node=>node.tagName==='label').children[0].value='create';
  await binding.onclick();
  assert.equal(binding.parent.hidden,true);
  assert.equal(e.button('Обновить план').hidden,false);
  assert.equal(hpRoll().value,'6');
  await e.button('Обновить план').onclick();
  assert.equal(e.button('Подключить выбранные ресурсы'),undefined);
  assert.equal(binds,1);
  assert.equal(e.button('Подтвердить повышение').hidden,true);
  assert.equal(hpMethod().value,changed?'fixed':'roll');
  assert.equal(hpRoll().value,changed?'':'6');
  if(!changed){
   await e.button('Проверить повышение').onclick();
   assert.equal(commands[0].hpRoll,6);
   assert.equal(commands[0].expectedRevision,3);
  }
 }
});

test('translated feature help renders as text but sends original receipt key',async()=>{
 const e=environment();let command;
 const name='<img src=x onerror=bad> Дополнительная атака';
 await e.mount(e.root,{load:async()=>({...data(),plan:{choices:[],requiresFeatureReview:['Extra Attack'],featureDetails:[{key:'Extra Attack',name,text:'Две атаки за действие.',sourcePage:25,source:{attribution:'CC-BY attribution'}}]}}),preview:async body=>{command=body;return summary();},send:async()=>saved()});
 assert.equal(walk(e.root).find(n=>n.tagName==='summary').textContent,name);
 assert.equal(walk(e.root).filter(n=>n.tagName==='img').length,0);
 assert.match(walk(e.root).find(n=>n.tagName==='a').href,/#page=25$/);
 walk(e.root).find(n=>n.type==='checkbox').checked=true;
 await e.button('Проверить повышение').onclick();
 assert.deepEqual(Array.from(command.reviewedFeatures),['Extra Attack']);
});
test('missing feature description remains visible with manual review and no invented rules',async()=>{
 const e=environment();await e.mount(e.root,{load:async()=>({...data(),plan:{choices:[],requiresFeatureReview:['Unknown feature']}}),preview:async()=>summary(),send:async()=>saved()});
 assert.equal(walk(e.root).find(n=>n.tagName==='summary').textContent,'Unknown feature');
 assert.ok(walk(e.root).some(n=>n.textContent.includes('Описание этого умения пока не подключено')));
 assert.equal(walk(e.root).filter(n=>n.tagName==='a').length,0);
});

test('each required feature guide opens the missing explanation without confirming it',async()=>{
 const e=environment(),previews=[];
 const keys=['Reckless Attack','Danger Sense'];
 const names=['Безрассудная атака','Чувство опасности'];
 await e.mount(e.root,{
  load:async()=>({...data(),plan:{choices:[],requiresFeatureReview:keys,featureDetails:keys.map((key,i)=>({key,name:names[i],text:'Условия применения вручную.'}))}}),
  preview:async command=>{previews.push(command);return summary();},send:async()=>{throw Error('preview cannot save');}
 });
 const check=e.button('Проверить повышение');
 const go=e.button('К непроверенному умению');
 const alert=walk(e.root).find(node=>node.role==='alert');
 const boxes=walk(e.root).filter(node=>node.type==='checkbox');
 const explanations=walk(e.root).filter(node=>node.tagName==='details');
 assert.ok(explanations.every(details=>!details.open));
 for(const [index,name]of names.entries()){
  check.focus();
  await check.onclick();
  assert.match(alert.textContent,new RegExp(name));
  assert.equal(e.document.activeElement,alert);
  assert.equal(go.hidden,false);
  assert.equal(previews.length,0);
  go.onclick();
  assert.equal(explanations[index].open,true);
  assert.equal(e.document.activeElement,explanations[index].children[0]);
  assert.equal(boxes[index].checked??false,false);
  assert.ok(explanations.slice(index+1).every(details=>!details.open));
  boxes[index].checked=true;
  boxes[index].emit('change');
  assert.equal(go.hidden,true);
 }
 await check.onclick();
 assert.deepEqual(Array.from(previews[0].reviewedFeatures),keys);
 assert.equal(e.button('Подтвердить повышение').hidden,false);
});

test('prior feature reference is read-only and never adds receipt confirmations',async()=>{
 const e=environment();let command;await e.mount(e.root,{load:async()=>({...data(),plan:{choices:[],requiresFeatureReview:[],priorFeatureDetails:[{key:'Second Wind',name:'Второе дыхание',text:'Бонусное действие.'}]}}),preview:async body=>{command=body;return summary();},send:async()=>saved()});
 assert.ok(walk(e.root).some(n=>n.textContent==='Справка по умениям до уровня 4'));
 assert.ok(walk(e.root).some(n=>n.textContent==='Второе дыхание'));
 assert.equal(walk(e.root).filter(n=>n.type==='checkbox').length,0);
 await e.button('Проверить повышение').onclick();assert.equal(command.reviewedFeatures.length,0);
});

test('unsupported choices have readable titles without enabling unsupported optional controls',async()=>{
 const e=environment();await e.mount(e.root,{load:async()=>({...data(),plan:{requiresFeatureReview:[],choices:[{id:'wizard:18:spell-mastery',kind:'spell-mastery',count:2,required:true}]}}),preview:async()=>{throw Error('must remain blocked');},send:async()=>saved()});
 assert.ok(walk(e.root).some(n=>n.textContent==='Мастерство заклинаний — выбрать 2'));assert.equal(e.button('Проверить повышение').disabled,true);
 const f=environment();await f.mount(f.root,{load:async()=>({...data(),plan:{requiresFeatureReview:[],choices:[{id:'warlock:4:replace-invocation',kind:'replace-invocation',count:1,required:false}]}}),preview:async()=>summary(),send:async()=>saved()});
 assert.equal(f.button('Проверить повышение').disabled,false);assert.ok(!walk(f.root).some(n=>n.textContent.includes('replace-invocation')));
});

test('long feature help uses separate safe paragraphs without interpreting markup',async()=>{
 const e=environment();await e.mount(e.root,{load:async()=>({...data(),plan:{choices:[],requiresFeatureReview:['Wild Shape'],featureDetails:[{key:'Wild Shape',name:'Дикий облик',text:'Первое правило.\n\n<img src=x onerror=bad>\n\nПоследнее правило.'}]}}),preview:async()=>summary(),send:async()=>saved()});
 const help=walk(e.root).find(n=>n.tagName==='details');const ps=help.children.filter(n=>n.tagName==='p');
 assert.deepEqual(ps.map(p=>p.textContent),['Первое правило.','<img src=x onerror=bad>','Последнее правило.']);
 assert.equal(walk(e.root).filter(n=>n.tagName==='img').length,0);
 assert.equal(walk(e.root).filter(n=>n.type==='checkbox').length,1);
});

test('unavailable optional replacements are explained without blocking or sending empty choices',async()=>{
 for(const kind of ['replace-known-spell','replace-invocation']){
  const e=environment();let command;await e.mount(e.root,{load:async()=>({...data(),plan:{requiresFeatureReview:[],choices:[{id:'optional-replacement',kind,count:1,required:false}]}}),preview:async body=>{command=body;return summary();},send:async()=>saved()});
  assert.ok(walk(e.root).some(n=>n.tagName==='p'&&n.textContent.includes('Замена в мастере пока недоступна')));
  assert.equal(e.button('Проверить повышение').disabled,false);assert.equal(walk(e.root).filter(n=>n.type==='checkbox').length,0);
  await e.button('Проверить повышение').onclick();assert.deepEqual(Object.keys(command.choices),[]);
 }
});

test('confirmed preview names exact spell choices and editing removes stale summary',async()=>{
 const e=environment(),id='bard:6:known-spells';let sent;
 await e.mount(e.root,{load:async()=>({...data(),plan:{requiresFeatureReview:[],choices:[{id,kind:'known-spells',count:1,required:true}]},options:{[id]:[{spellId:'spell-a',name:{ru:'<b>Щит</b>',en:'Shield'},level:1},{spellId:'spell-b',name:{ru:'Полёт',en:'Fly'},level:3}]}}),preview:async()=>summary(),send:async body=>{sent=JSON.parse(body);return saved();}});
 const box=walk(e.root).find(n=>n.type==='checkbox'&&n.value==='spell-b');box.checked=true;
 await e.button('Проверить повышение').onclick();assert.ok(walk(e.root).some(n=>n.textContent==='Новые заклинания: Полёт / Fly.'));
 box.checked=false;box.emit('change');assert.ok(walk(e.root).some(n=>n.textContent==='Выбор изменён. Проверь итог ещё раз перед сохранением.'));assert.ok(!walk(e.root).some(n=>n.textContent==='Новые заклинания: Полёт / Fly.'));assert.equal(e.button('Подтвердить повышение').hidden,true);
 const first=walk(e.root).find(n=>n.type==='checkbox'&&n.value==='spell-a');first.checked=true;
 await e.button('Проверить повышение').onclick();assert.ok(walk(e.root).some(n=>n.textContent==='Новые заклинания: <b>Щит</b> / Shield.'));assert.equal(walk(e.root).filter(n=>n.tagName==='b').length,0);
 await e.button('Подтвердить повышение').onclick();assert.deepEqual(sent.choices[id],['spell-a']);
});
test('confirmed ASI preview shows only changed abilities and never appears after rejected preview',async()=>{
 const e=environment();let reject=true;const id='fighter:4:ability-score-improvement-or-feat';
 await e.mount(e.root,{load:async()=>({...data(),plan:{requiresFeatureReview:[],choices:[{id,kind:'ability-score-improvement-or-feat',count:1,required:true}]}}),preview:async()=>{if(reject)throw Error('invalid choice');return {...summary(),hitPoints:{fromLevel:9,retroactive:3,beforeMaximum:30,afterMaximum:42,current:12},abilityChanges:[{id:'con',before:14,after:16}]};},send:async()=>saved()});
 const n=walk(e.root).find(n=>n['aria-label']==='Телосложение: прибавка');n.value='2';
 await e.button('Проверить повышение').onclick();assert.ok(!walk(e.root).some(n=>n.textContent==='Телосложение: 14 → 16.'));
 reject=false;await e.button('Проверить повышение').onclick();assert.ok(walk(e.root).some(n=>n.textContent==='Телосложение: 14 → 16.'));
 assert.ok(!walk(e.root).some(n=>/^Сила: /.test(n.textContent)));
 assert.ok(walk(e.root).some(n=>n.textContent==='Максимум хитов: 30 → 42. Текущие: 12.'));
 assert.ok(walk(e.root).some(n=>n.textContent==='За новый уровень +9, за прошлые уровни +3 от Телосложения.'));
});

test('reference options stay read-only and keep their own source pages',async()=>{
 const e=environment();let command;
 await e.mount(e.root,{load:async()=>({...data(),plan:{choices:[],requiresFeatureReview:['Eldritch Invocations'],featureDetails:[{key:'Eldritch Invocations',name:'Воззвания',status:'unsupported',text:'Справка, не выбор.',sourcePage:47,source:{attribution:'SRD attribution'},referenceOptions:[{key:'Test option',name:'<b>Вариант</b>',text:'Требуется уровень 9.',sourcePage:49}]}]}}),preview:async body=>{command=body;return summary();},send:async()=>saved()});
 assert.equal(walk(e.root).filter(n=>n.type==='checkbox').length,1);
 assert.equal(walk(e.root).filter(n=>n.tagName==='b').length,0);
 assert.ok(walk(e.root).some(n=>n.tagName==='a'&&n.href.endsWith('#page=49')));
 const box=walk(e.root).find(n=>n.type==='checkbox');box.checked=true;
 await e.button('Проверить повышение').onclick();
 assert.deepEqual([...command.reviewedFeatures],['Eldritch Invocations']);assert.deepEqual(Object.keys(command.choices),[]);
});


test('style selection starts empty, previews its name, invalidates edits and replays exact selection',async()=>{
 const e=environment(),key='paladin:2:fighting-style',sent=[],commands=[];
 const d={...data(),classId:'paladin',fromLevel:1,plan:{requiresFeatureReview:[],choices:[{id:key,kind:'fighting-style',count:1,required:true}]},styleOptions:{[key]:[{id:'defense',name:'Оборона',text:'При ношении доспеха +1 КД.'},{id:'dueling',name:'Дуэлянт',text:'Бонус к урону.'}]}};
 await e.mount(e.root,{load:async()=>d,preview:async q=>{commands.push(q);if(q.choices[key].length!==1)throw Error('Выбери стиль');return summary(q);},send:async body=>{sent.push(body);if(sent.length===1)throw Error('Lost');return saved();}});
 const select=walk(e.root).find(n=>n.tagName==='select'&&n.name===key);assert.ok(select);assert.equal(select.value,'');
 await e.button('Проверить повышение').onclick();assert.equal(e.button('Подтвердить повышение').hidden,true);assert.equal(commands[0].choices[key].length,0);
 select.value='defense';select.emit('change');assert.ok(walk(e.root).some(n=>n.textContent==='При ношении доспеха +1 КД.'));
 await e.button('Проверить повышение').onclick();assert.ok(walk(e.root).some(n=>n.textContent==='Боевой стиль: Оборона. Боевые бонусы учитывай вручную.'));
 select.value='dueling';select.emit('change');assert.equal(e.button('Подтвердить повышение').hidden,true);
 await e.button('Проверить повышение').onclick();await e.button('Подтвердить повышение').onclick();assert.equal(select.disabled,true);
 await e.button('Повторить сохранение').onclick();assert.equal(sent.length,2);assert.equal(sent[0],sent[1]);assert.deepEqual(JSON.parse(sent[0]).choices[key],['dueling']);
});

test('saved styles remain visible and do not bypass a later mandatory subclass',async()=>{
 const e=environment();await e.mount(e.root,{load:async()=>({...data(),selectedStyles:[{id:'defense',name:'Оборона',text:'При ношении доспеха +1 КД.'}],plan:{requiresFeatureReview:[],choices:[{id:'paladin:3:subclass',kind:'subclass',count:1,required:true}]}}),preview:async()=>{throw Error('must remain blocked');},send:async()=>saved()});
 assert.ok(walk(e.root).some(n=>n.textContent==='Оборона — При ношении доспеха +1 КД.'));assert.equal(e.button('Проверить повышение').disabled,true);
});


test('metamagic multi-selection counts, invalidates preview and retries unchanged after lost response',async()=>{
 const e=environment(),id='sorcerer:3:metamagic',sent=[];
 await e.mount(e.root,{load:async()=>({...data(),plan:{requiresFeatureReview:[],choices:[{id,kind:'metamagic',count:2,required:true}]},metamagicOptions:{[id]:[{id:'careful-spell',name:'Осторожное заклинание',text:'Текст первого варианта.'},{id:'twinned-spell',name:'Удвоенное заклинание',text:'Текст второго варианта.'}]}}),preview:async q=>{if(q.choices[id].length!==2)throw Error('Выбери два варианта');return summary();},send:async body=>{sent.push(body);if(sent.length===1)throw Error('Lost');return saved();}});
 const boxes=walk(e.root).filter(n=>n.type==='checkbox');assert.equal(boxes.length,2);boxes[0].checked=true;boxes[0].emit('change');assert.ok(walk(e.root).some(n=>n.textContent==='Выбрано 1 из 2'));
 await e.button('Проверить повышение').onclick();assert.equal(e.button('Подтвердить повышение').hidden,true);
 boxes[1].checked=true;boxes[1].emit('change');await e.button('Проверить повышение').onclick();assert.ok(walk(e.root).some(n=>n.textContent.startsWith('Метамагия: Осторожное заклинание; Удвоенное заклинание.')));
 boxes[1].checked=false;boxes[1].emit('change');assert.equal(e.button('Подтвердить повышение').hidden,true);
 boxes[1].checked=true;boxes[1].emit('change');await e.button('Проверить повышение').onclick();await e.button('Подтвердить повышение').onclick();assert.ok(boxes.every(b=>b.disabled));await e.button('Повторить сохранение').onclick();assert.equal(sent[0],sent[1]);assert.deepEqual(JSON.parse(sent[0]).choices[id],['careful-spell','twinned-spell']);
});

test('unknown prior metamagic explains its block and never silently initializes selections',async()=>{
 const e=environment(),id='sorcerer:10:metamagic';await e.mount(e.root,{load:async()=>({...data(),plan:{requiresFeatureReview:[],choices:[{id,kind:'metamagic',count:1,required:true}]},metamagicOptions:{},choiceNotices:{[id]:'Прежние варианты не подтверждены.'}}),preview:async()=>{throw Error('must not preview');},send:async()=>saved()});
 assert.equal(e.button('Проверить повышение').disabled,true);assert.ok(walk(e.root).some(n=>n.textContent==='Прежние варианты не подтверждены.'));assert.equal(walk(e.root).filter(n=>n.type==='checkbox').length,0);
});

test('invocation form excludes unavailable choices, names preview and retries exact selected IDs',async()=>{
 const e=environment(),key='warlock:2:invocations',sent=[];
 await e.mount(e.root,{load:async()=>({...data(),plan:{requiresFeatureReview:[],choices:[{id:key,kind:'invocations',count:2,required:true}]},invocationOptions:{[key]:[{id:'armor-of-shadows',name:'Доспех теней',text:'Описание.',eligible:true},{id:'devils-sight',name:'Дьявольское зрение',text:'Описание.',eligible:true},{id:'chains-of-carceri',name:'Цепи Карцери',text:'Описание.',eligible:false,reasons:['warlock-level','pact']}]}}),preview:async q=>{if(q.choices[key].length!==2)throw Error('Нужны два');return summary();},send:async body=>{sent.push(body);if(sent.length===1)throw Error('Lost');return saved();}});
 const boxes=walk(e.root).filter(n=>n.type==='checkbox');assert.equal(boxes.length,2);boxes[0].checked=true;boxes[0].emit('change');await e.button('Проверить повышение').onclick();assert.equal(e.button('Подтвердить повышение').hidden,true);
 boxes[1].checked=true;boxes[1].emit('change');await e.button('Проверить повышение').onclick();assert.ok(walk(e.root).some(n=>n.textContent.startsWith('Воззвания: Доспех теней; Дьявольское зрение.')));await e.button('Подтвердить повышение').onclick();await e.button('Повторить сохранение').onclick();assert.equal(sent[0],sent[1]);assert.deepEqual(JSON.parse(sent[0]).choices[key],['armor-of-shadows','devils-sight']);
});
test('optional invocation replacement omits empty choice and partial input never bypasses server validation',async()=>{
 const e=environment(),id='warlock:4:replace-invocation',commands=[];
 await e.mount(e.root,{load:async()=>({...data(),plan:{requiresFeatureReview:[],choices:[{id,kind:'replace-invocation',count:1,required:false}]},selectedInvocations:[{id:'armor-of-shadows',name:'Доспех теней',text:'Старое.'}],invocationOptions:{[id]:[{id:'eldritch-sight',name:'Мистическое зрение',text:'Новое.',eligible:true}]}}),preview:async q=>{commands.push(q);if(q.choices[id]&&(!q.choices[id].add||!q.choices[id].remove))throw Error('Выбери обе стороны замены');return summary();},send:async()=>saved()});
 await e.button('Проверить повышение').onclick();assert.deepEqual(Object.keys(commands[0].choices),[]);
 const remove=walk(e.root).find(n=>n.name===id+':remove'),add=walk(e.root).find(n=>n.name===id+':add');remove.value='armor-of-shadows';remove.emit('change');await e.button('Проверить повышение').onclick();assert.equal(e.button('Подтвердить повышение').hidden,true);
 add.value='eldritch-sight';add.emit('change');await e.button('Проверить повышение').onclick();assert.ok(walk(e.root).some(n=>n.textContent.startsWith('Замена воззвания: Доспех теней → Мистическое зрение.')));
});
test('tome grants require explicit three cantrips and switching pact excludes hidden selections',async()=>{
 const e=environment(),id='warlock:3:pact-boon',commands=[];
 await e.mount(e.root,{load:async()=>({...data(),plan:{requiresFeatureReview:[],choices:[{id,kind:'pact-boon',count:1,required:true}]},pactOptions:[{id:'tome',name:'Гримуар',text:'Книга.',supported:true},{id:'chain',name:'Цепь',text:'Фамильяр.',supported:true}],pactCantrips:['one','two','three'].map(spellId=>({spellId,name:{ru:spellId,en:spellId}}))}),preview:async q=>{commands.push(q);return summary();},send:async()=>saved()});
 const select=walk(e.root).find(n=>n.name===id);assert.equal(select.value,'');select.value='tome';select.emit('change');for(const box of walk(e.root).filter(n=>n.type==='checkbox'))box.checked=true;
 await e.button('Проверить повышение').onclick();assert.deepEqual([...commands[0].choices[id].cantrips],['one','two','three']);assert.ok(walk(e.root).some(n=>n.textContent==='Заговоры Гримуара: one; two; three.'));
 select.value='chain';select.emit('change');assert.equal(e.button('Подтвердить повышение').hidden,true);await e.button('Проверить повышение').onclick();assert.equal(commands[1].choices[id].cantrips.length,0);
});

test('level twenty keeps saved choices and rules readable without presenting mutation controls',async()=>{
 const e=environment();let mutations=0;
 await e.mount(e.root,{load:async()=>({...data(),atMaximum:true,fromLevel:20,className:'Колдун',selectedInvocations:[{id:'book-of-ancient-secrets',name:'Книга древних тайн',text:'Ритуальная книга.',ritualNames:['Сигнал тревоги','Опознание']}],selectedPact:{id:'tome'},pactOptions:[{id:'tome',name:'Договор гримуара'}],plan:{choices:[],requiresFeatureReview:[],priorFeatureDetails:[{name:'Таинственный мастер',text:'Описание.',sourcePage:48}]}}),preview:async()=>{mutations++;},send:async()=>{mutations++;}});
 assert.ok(walk(e.root).some(n=>n.textContent==='Колдун: 20'));assert.ok(walk(e.root).some(n=>n.textContent.startsWith('Выбранные ритуалы: Сигнал тревоги; Опознание.')));assert.match(e.status(),/максимальный уровень 20/);assert.equal(e.button('Проверить повышение').hidden,true);assert.equal(e.button('Подтвердить повышение').hidden,true);assert.equal(walk(e.root).filter(n=>['input','select'].includes(n.tagName)).length,0);assert.equal(mutations,0);
});

test('invocation search keeps checked choices visible and never drops them from the command',async()=>{
 const e=environment(),id='warlock:2:invocations';let submitted;
 await e.mount(e.root,{load:async()=>({...data(),plan:{requiresFeatureReview:[],choices:[{id,kind:'invocations',count:2,required:true}]},invocationOptions:{[id]:[{id:'armor-of-shadows',name:'Доспех теней',text:'Доспехи мага.',eligible:true},{id:'devils-sight',name:'Дьявольское зрение',text:'Темнота.',eligible:true},{id:'beast-speech',name:'Речь зверей',text:'Животные.',eligible:true}]}}),preview:async q=>{submitted=q;return summary();},send:async()=>saved()});
 const box=walk(e.root).find(n=>n.value==='armor-of-shadows');box.checked=true;box.emit('change');const search=walk(e.root).find(n=>n.type==='search');search.value='зрение';search.emit('input');
 const rows=walk(e.root).find(n=>n.className==='advancement-spells').children;assert.equal(rows[0].hidden,false);assert.equal(rows[1].hidden,false);assert.equal(rows[2].hidden,true);
 const other=walk(e.root).find(n=>n.value==='devils-sight');other.checked=true;other.emit('change');await e.button('Проверить повышение').onclick();assert.deepEqual([...submitted.choices[id]],['armor-of-shadows','devils-sight']);
});

test('new invocation carries its ritual choices, and deselecting it excludes hidden rituals',async()=>{
 const e=environment(),id='warlock:5:invocations',commands=[];
 await e.mount(e.root,{load:async()=>({...data(),fromLevel:4,plan:{requiresFeatureReview:[],choices:[{id,kind:'invocations',count:1,required:true}]},invocationOptions:{[id]:[{id:'book-of-ancient-secrets',name:'Книга древних тайн',text:'Ритуалы.',eligible:true},{id:'eldritch-sight',name:'Мистическое зрение',text:'Магия.',eligible:true}]},ritualOptions:[{id:'alarm',name:{ru:'Сигнал тревоги',en:'Alarm'}},{id:'identify',name:{ru:'Опознание',en:'Identify'}}]}),preview:async q=>{commands.push(q);return summary();},send:async()=>saved()});
 const book=walk(e.root).find(n=>n.type==='checkbox'&&n.value==='book-of-ancient-secrets'),alarm=walk(e.root).find(n=>n.value==='alarm'),identify=walk(e.root).find(n=>n.value==='identify');
 assert.equal(alarm.parent.parent.hidden,true);book.checked=true;book.emit('change');assert.equal(alarm.parent.parent.hidden,false);
 alarm.checked=true;identify.checked=true;alarm.emit('change');identify.emit('change');await e.button('Проверить повышение').onclick();
 assert.deepEqual(JSON.parse(JSON.stringify(commands[0].choices[id])),[{id:'book-of-ancient-secrets',rituals:['alarm','identify']}]);assert.ok(walk(e.root).some(n=>n.textContent.includes('ритуалы: Сигнал тревоги; Опознание')));
 book.checked=false;book.emit('change');assert.equal(alarm.parent.parent.hidden,true);assert.equal(e.button('Подтвердить повышение').hidden,true);
 const other=walk(e.root).find(n=>n.value==='eldritch-sight');other.checked=true;other.emit('change');await e.button('Проверить повышение').onclick();assert.deepEqual([...commands[1].choices[id]],['eldritch-sight']);
});

test('subclass form requires an explicit selection, names the preview and preserves the exact retry',async()=>{
 const e=environment(),key='fighter:3:subclass',sent=[];const option={id:'fighter-champion',name:'Чемпион',features:[{key:'Improved Critical',name:'Улучшенный критический удар',level:3,text:'Оружие: 19 или 20.',sourcePage:25}]};
 await e.mount(e.root,{load:async()=>({...data(),fromLevel:2,subclassOptions:[option],plan:{requiresFeatureReview:[],choices:[{id:key,kind:'subclass',count:1,required:true}]}}),preview:async q=>{if(q.choices[key].id!=='fighter-champion')throw Error('Выбери подкласс');return summary(q);},send:async body=>{sent.push(body);if(sent.length===1)throw Error('Lost');return saved();}});
 const select=walk(e.root).find(n=>n.name===key);assert.equal(select.value,'');await e.button('Проверить повышение').onclick();assert.equal(e.button('Подтвердить повышение').hidden,true);
 select.value=option.id;select.emit('change');await e.button('Проверить повышение').onclick();assert.ok(walk(e.root).some(n=>n.textContent.startsWith('Подкласс: Чемпион.')));await e.button('Подтвердить повышение').onclick();await e.button('Повторить сохранение').onclick();assert.equal(sent[0],sent[1]);assert.deepEqual(JSON.parse(sent[0]).choices[key],{id:'fighter-champion'});
});

test('selected subclass reference hides future abilities and an unsupported additional style blocks mutation',async()=>{
 const e=environment(),id='fighter:10:subclass-fighting-style';let sends=0;
 await e.mount(e.root,{load:async()=>({...data(),fromLevel:9,selectedSubclass:{name:'Чемпион',features:[{name:'Атлет',level:7,text:'Полученное умение.'},{name:'Уцелевший',level:18,text:'Будущее умение.'}]},choiceNotices:{[id]:'Нужен подтверждённый первый стиль.'},plan:{requiresFeatureReview:[],choices:[{id,kind:'subclass-fighting-style',count:1,required:true}]}}),preview:async command=>summary(command),send:async()=>{sends++;return saved();}});
 assert.ok(walk(e.root).some(n=>n.textContent==='Атлет'));assert.ok(!walk(e.root).some(n=>n.textContent==='Уцелевший'));assert.equal(e.button('Проверить повышение').disabled,true);await e.button('Проверить повышение').onclick();assert.equal(sends,0);
});

test('Hunter nested initial choice and later option both require explicit user input and appear in preview',async()=>{
 const first=environment(),key='ranger:3:subclass',group={name:'Добыча охотника',options:[{id:'colossus-slayer',name:'Убийца колоссов',text:'Раз в ход +1к8.'}]};let initial;
 await first.mount(first.root,{load:async()=>({...data(),fromLevel:2,subclassOptions:[{id:'ranger-hunter',name:'Охотник',features:[],additionalChoice:group}],plan:{requiresFeatureReview:[],choices:[{id:key,kind:'subclass',count:1,required:true}]}}),preview:async q=>{initial=q;if(q.choices[key].optionId!=='colossus-slayer')throw Error('Выбери добычу');return summary(q);},send:async()=>saved()});
 const subclass=walk(first.root).find(n=>n.name===key);subclass.value='ranger-hunter';subclass.emit('change');const choice=walk(first.root).find(n=>n.name===key+':option');assert.equal(choice.value,'');await first.button('Проверить повышение').onclick();assert.equal(first.button('Подтвердить повышение').hidden,true);choice.value='colossus-slayer';choice.emit('change');await first.button('Проверить повышение').onclick();assert.equal(initial.choices[key].optionId,'colossus-slayer');assert.ok(walk(first.root).some(n=>n.textContent==='Умение Охотника: Убийца колоссов.'));
 const later=environment(),id='ranger:7:defensive-tactics';let next;await later.mount(later.root,{load:async()=>({...data(),fromLevel:6,hunterOptions:{[id]:{name:'Защитная тактика',options:[{id:'steel-will',name:'Стальная воля',text:'Спасброски от испуга.'}]}},plan:{requiresFeatureReview:[],choices:[{id,kind:'hunter-option',count:1,required:true}]}}),preview:async q=>{next=q;return summary(q);},send:async()=>saved()});const select=walk(later.root).find(n=>n.name===id);assert.equal(select.value,'');select.value='steel-will';select.emit('change');await later.button('Проверить повышение').onclick();assert.equal(next.choices[id].id,'steel-will');assert.ok(walk(later.root).some(n=>n.textContent.startsWith('Охотник: Стальная воля.')));
});

test('Champion style confirmation starts blank, rejects duplicates and previews old versus new',async()=>{
 const e=environment(),id='fighter:10:champion-style';let command;
 await e.mount(e.root,{load:async()=>({...data(),fromLevel:9,championStyles:[{id:'archery',name:'Стрельба',text:'Атаки.'},{id:'defense',name:'Оборона',text:'Доспехи.'}],plan:{requiresFeatureReview:[],choices:[{id,kind:'champion-style',count:1,required:true}]}}),preview:async q=>{command=q;const c=q.choices[id];if(!c.previousId||!c.newId||c.previousId===c.newId)throw Error('Нужны два разных стиля');return summary(q);},send:async()=>saved()});
 const previous=walk(e.root).find(n=>n.name===id+':previousId'),added=walk(e.root).find(n=>n.name===id+':newId');assert.equal(previous.value,'');assert.equal(added.value,'');await e.button('Проверить повышение').onclick();assert.equal(e.button('Подтвердить повышение').hidden,true);
 previous.value='archery';added.value='archery';added.emit('change');await e.button('Проверить повышение').onclick();assert.equal(e.button('Подтвердить повышение').hidden,true);added.value='defense';added.emit('change');await e.button('Проверить повышение').onclick();assert.deepEqual(JSON.parse(JSON.stringify(command.choices[id])),{previousId:'archery',newId:'defense'});assert.ok(walk(e.root).some(n=>n.textContent.startsWith('Прежний стиль: Стрельба. Дополнительный стиль: Оборона.')));
});

test('wizard mastery selects one spell per circle and distinguishes saved choice from manual free casting',async()=>{
 const e=environment(),id='wizard:18:spell-mastery';let sent;
 await e.mount(e.root,{load:async()=>({...data(),fromLevel:17,wizardOptions:{[id]:[{id:'shield',name:{ru:'Щит',en:'Shield'},circle:1},{id:'misty-step',name:{ru:'Туманный шаг',en:'Misty Step'},circle:2}]},plan:{requiresFeatureReview:[],choices:[{id,kind:'spell-mastery',count:2,required:true}]}}),preview:async q=>{sent=q;if(q.choices[id].spellIds.some(v=>!v))throw Error('Выбери оба круга');return summary(q);},send:async()=>saved()});
 const first=walk(e.root).find(n=>n.name===id+':1'),second=walk(e.root).find(n=>n.name===id+':2');assert.equal(first.value,'');assert.equal(second.value,'');await e.button('Проверить повышение').onclick();assert.equal(e.button('Подтвердить повышение').hidden,true);first.value='shield';second.value='misty-step';second.emit('change');await e.button('Проверить повышение').onclick();assert.deepEqual([...sent.choices[id].spellIds],['shield','misty-step']);assert.ok(walk(e.root).some(n=>n.textContent.startsWith('Мастерство: Щит; Туманный шаг. Подготовка обязательна;')));
});

import {rangerTerrainOptions,rangerEnemyTypeOptions} from '../server/class-ranger-choices.mjs';
import {advanceRangerHistory} from '../server/class-ranger-history.mjs';
test('ranger form starts blank, requires rules confirmation and excludes hidden race/language fields',async()=>{
 const e=environment(),terrain='ranger:6:favored-terrain',enemy='ranger:6:favored-enemy-and-language',sent=[];let previewed;
 await e.mount(e.root,{load:async()=>({...data(),fromLevel:5,rangerTerrains:rangerTerrainOptions(),rangerEnemyTypes:rangerEnemyTypeOptions(),plan:{requiresFeatureReview:[],choices:[{id:terrain,kind:'favored-terrain',count:1,required:true},{id:enemy,kind:'favored-enemy-and-language',count:1,required:true}]}}),preview:async q=>{previewed=JSON.parse(JSON.stringify(q));advanceRangerHistory(6,{terrain:previewed.choices[terrain],enemy:previewed.choices[enemy]});return summary(q);},send:async body=>{sent.push(body);if(sent.length===1)throw Error('Lost');return saved();}});
 const field=name=>{const found=walk(e.root).find(n=>n.name===name);assert.ok(found,name);return found;},set=(name,value)=>{const f=field(name);f.value=value;f.emit('change');};
 assert.equal(field(terrain+':id').value,'');assert.equal(field(enemy+':current:languageMode').value,'');await e.button('Проверить повышение').onclick();assert.equal(e.button('Подтвердить повышение').hidden,true);
 set(terrain+':previousId','forest');set(terrain+':id','swamp');set(enemy+':previous:enemy','beasts');set(enemy+':previous:languageMode','none');set(enemy+':current:enemy','humanoids');set(enemy+':current:race1','Орки');set(enemy+':current:race2','Гноллы');set(enemy+':current:languageMode','spoken');set(enemy+':current:languageName','Орочий');
 await e.button('Проверить повышение').onclick();assert.equal(e.button('Подтвердить повышение').hidden,true);for(const part of ['previous','current']){field(enemy+':'+part+':rulesConfirmed').checked=true;field(enemy+':'+part+':rulesConfirmed').emit('change');}
 await e.button('Проверить повышение').onclick();assert.equal(e.button('Подтвердить повышение').hidden,false);assert.ok(walk(e.root).some(n=>n.textContent.includes('Орки / Гноллы; язык: Орочий')));
 set(enemy+':current:enemy','oozes');set(enemy+':current:languageMode','none');await e.button('Проверить повышение').onclick();assert.deepEqual(previewed.choices[enemy].current.enemy,{kind:'type',id:'oozes'});assert.deepEqual(previewed.choices[enemy].current.language,{mode:'none'});assert.equal(field(enemy+':current:race1').parent.parent.hidden,true);assert.equal(field(enemy+':current:languageName').parent.hidden,true);
 await e.button('Подтвердить повышение').onclick();await e.button('Повторить сохранение').onclick();assert.equal(sent[0],sent[1]);
});

test('unknown ranger history remains blocked and saved choices are readable at maximum level',async()=>{
 const e=environment(),id='ranger:6:favored-terrain';await e.mount(e.root,{load:async()=>({...data(),fromLevel:5,rangerTerrains:[],plan:{requiresFeatureReview:[],choices:[{id,kind:'favored-terrain',count:1,required:true}]},choiceNotices:{[id]:'Нужна подтверждённая история.'}}),preview:async command=>summary(command),send:async()=>saved()});assert.equal(e.button('Проверить повышение').disabled,true);
 const ready=environment();await ready.mount(ready.root,{load:async()=>({...data(),atMaximum:true,fromLevel:20,rangerTerrains:rangerTerrainOptions(),rangerEnemyTypes:rangerEnemyTypeOptions(),selectedRangerChoices:{terrains:[{id:'forest',acquiredLevel:null}],enemies:[{enemy:{kind:'humanoids',races:['Орки','Гноллы']},language:{mode:'spoken',name:'Орочий'},acquiredLevel:6}]},plan:{requiresFeatureReview:[],choices:[]}}),preview:async command=>summary(command),send:async()=>saved()});assert.ok(walk(ready.root).some(n=>n.textContent.includes('Прежняя местность, подтверждена на6: Лес')));assert.ok(walk(ready.root).some(n=>n.textContent.includes('Орки / Гноллы; язык: Орочий')));assert.equal(ready.button('Проверить повышение').hidden,true);
});

test('preview announces derived saves and conditional physical checks without claiming manual totals changed',async()=>{
 const e=environment();await e.mount(e.root,{load:async()=>data(),preview:async()=>({...summary(),classSaveBenefits:{origin:{name:'Алмазная душа'},saveProficiencies:['str','dex','con','int','wis','cha'],deathSaveProficiency:true},classCheckBenefits:{origin:{name:'Выдающийся атлет'},bonus:2}}),send:async()=>saved()});await e.button('Проверить повышение').onclick();const text=walk(e.root).map(n=>n.textContent).join(' ');assert.match(text,/Алмазная душа: в спасбросках СИЛ, ЛОВ, ТЕЛ, ИНТ, МДР, ХАР/);assert.match(text,/без повторного бонуса/);assert.match(text,/спасбросках от смерти/);assert.match(text,/бонус \+2 к проверкам СИЛ/);assert.match(text,/ручная инициатива не меняются/);
});

test('wizard new book selection controls mastery availability and invalidates an obsolete preview',async()=>{
 const e=environment(),book='wizard:18:spellbook-spells',mastery='wizard:18:spell-mastery';
 await e.mount(e.root,{load:async()=>({...data(),fromLevel:17,options:{[book]:[{spellId:'blur',name:{ru:'Размытый образ',en:'Blur'},level:2}]},wizardOptions:{[mastery]:[{id:'shield',name:{ru:'Щит',en:'Shield'},circle:1,requiresNewSpell:false},{id:'blur',name:{ru:'Размытый образ',en:'Blur'},circle:2,requiresNewSpell:true}]},plan:{requiresFeatureReview:[],choices:[{id:book,kind:'spellbook-spells',count:1,required:true},{id:mastery,kind:'spell-mastery',count:2,required:true}]}}),preview:async command=>summary(command),send:async()=>saved()});
 const first=walk(e.root).find(n=>n.name===mastery+':1'),second=walk(e.root).find(n=>n.name===mastery+':2'),box=walk(e.root).find(n=>n.type==='checkbox'&&n.value==='blur');
 const option=second.children.find(n=>n.value==='blur');assert.equal(option.disabled,true);assert.equal(first.children.find(n=>n.value==='shield').disabled,false);
 box.checked=true;box.emit('change');assert.equal(option.disabled,false);first.value='shield';second.value='blur';second.emit('change');await e.button('Проверить повышение').onclick();assert.equal(e.button('Подтвердить повышение').hidden,false);
 box.checked=false;box.emit('change');assert.equal(option.disabled,true);assert.equal(second.value,'');assert.equal(e.button('Подтвердить повышение').hidden,true);
});

test('signature selects exclude the spell chosen in the other field and release it on change',async()=>{
 const e=environment(),id='wizard:20:signature-spells';await e.mount(e.root,{load:async()=>({...data(),fromLevel:19,wizardOptions:{[id]:['fireball','fly','haste'].map(id=>({id,name:{ru:id,en:id},circle:3,requiresNewSpell:false}))},plan:{requiresFeatureReview:[],choices:[{id,kind:'signature-spells',count:2,required:true}]}}),preview:async command=>summary(command),send:async()=>saved()});
 const first=walk(e.root).find(n=>n.name===id+':1'),second=walk(e.root).find(n=>n.name===id+':2');first.value='fireball';first.emit('change');assert.equal(second.children.find(n=>n.value==='fireball').disabled,true);
 second.value='fly';second.emit('change');assert.equal(first.children.find(n=>n.value==='fly').disabled,true);first.value='haste';first.emit('change');assert.equal(second.children.find(n=>n.value==='fireball').disabled,false);assert.equal(second.children.find(n=>n.value==='haste').disabled,true);assert.equal(second.value,'fly');
});

test('champion additional style excludes prior choice and clears selection when prior style changes',async()=>{
 const e=environment(),id='fighter:10:champion-style';await e.mount(e.root,{load:async()=>({...data(),fromLevel:9,championStyles:['archery','defense','dueling'].map(id=>({id,name:id,text:id})),plan:{requiresFeatureReview:[],choices:[{id,kind:'champion-style',count:1,required:true}]}}),preview:async command=>summary(command),send:async()=>saved()});
 const prior=walk(e.root).find(n=>n.name===id+':previousId'),added=walk(e.root).find(n=>n.name===id+':newId');prior.value='archery';prior.emit('change');assert.equal(added.children.find(n=>n.value==='archery').disabled,true);added.value='defense';added.emit('change');await e.button('Проверить повышение').onclick();assert.equal(e.button('Подтвердить повышение').hidden,false);
 prior.value='defense';prior.emit('change');assert.equal(added.value,'');assert.equal(added.children.find(n=>n.value==='archery').disabled,false);assert.equal(added.children.find(n=>n.value==='defense').disabled,true);assert.equal(e.button('Подтвердить повышение').hidden,true);
});

test('invocation replacement follows same-step pact and blast prerequisites and clears stale rituals',async()=>{
 const e=environment(),pact='warlock:3:pact-boon',replacement='warlock:3:replace-invocation',blast='srd51:2014:spell:eldritch-blast';
 await e.mount(e.root,{load:async()=>({...data(),fromLevel:2,pactOptions:[{id:'tome',name:'Гримуар',supported:true,text:''},{id:'chain',name:'Цепь',supported:true,text:''}],pactCantrips:[{spellId:blast,name:{ru:'Мистический заряд',en:'Eldritch Blast'}}],ritualOptions:[],selectedInvocations:[{id:'old',name:'Старое'}],invocationOptions:{[replacement]:[{id:'book-of-ancient-secrets',name:'Книга',text:'Ритуалы',eligible:true,pact:'tome',requiresSelectedPact:true},{id:'voice',name:'Голос',text:'Цепь',eligible:true,pact:'chain',requiresSelectedPact:true},{id:'blast',name:'Взрыв',text:'Заряд',eligible:true,requiresNewBlast:true}]},plan:{requiresFeatureReview:[],choices:[{id:replacement,kind:'replace-invocation',count:1,required:false},{id:pact,kind:'pact-boon',count:1,required:true}]}}),preview:async command=>summary(command),send:async()=>saved()});
 const field=name=>walk(e.root).find(n=>n.name===name),select=field(replacement+':add'),remove=field(replacement+':remove'),pactSelect=field(pact),option=id=>select.children.find(n=>n.value===id),box=walk(e.root).find(n=>n.type==='checkbox'&&n.value===blast);
 assert.ok(walk(e.root).some(n=>n.tagName==='legend'&&n.textContent==='Замена воззвания — необязательно'));assert.equal(option('book-of-ancient-secrets').disabled,true);assert.equal(option('blast').disabled,true);
 pactSelect.value='tome';pactSelect.emit('change');assert.equal(option('book-of-ancient-secrets').disabled,false);box.checked=true;box.emit('change');assert.equal(option('blast').disabled,false);remove.value='old';select.value='book-of-ancient-secrets';select.emit('change');await e.button('Проверить повышение').onclick();assert.equal(e.button('Подтвердить повышение').hidden,false);
 pactSelect.value='chain';pactSelect.emit('change');assert.equal(select.value,'');assert.equal(option('book-of-ancient-secrets').disabled,true);assert.equal(option('voice').disabled,false);assert.equal(option('blast').disabled,true);assert.equal(e.button('Подтвердить повышение').hidden,true);
 pactSelect.value='tome';pactSelect.emit('change');select.value='blast';select.emit('change');box.checked=false;box.emit('change');assert.equal(select.value,'');assert.equal(option('blast').disabled,true);
});

test('new invocation checkbox follows a new cantrip and retains disabled state after validation',async()=>{
 const e=environment(),cantrip='warlock:4:cantrips',inv='warlock:4:invocations',blast='srd51:2014:spell:eldritch-blast';
 await e.mount(e.root,{load:async()=>({...data(),options:{[cantrip]:[{spellId:blast,name:{ru:'Заряд',en:'Blast'},level:0}]},invocationOptions:{[inv]:[{id:'agonizing-blast',name:'Мучительный взрыв',text:'',eligible:true,requiresNewBlast:true}]},plan:{requiresFeatureReview:[],choices:[{id:cantrip,kind:'cantrips',count:1,required:true},{id:inv,kind:'invocations',count:1,required:true}]}}),preview:async()=>{throw Error('Check rejected');},send:async()=>saved()});
 const spell=walk(e.root).find(n=>n.type==='checkbox'&&n.value===blast),option=walk(e.root).find(n=>n.type==='checkbox'&&n.value==='agonizing-blast');assert.equal(option.disabled,true);await e.button('Проверить повышение').onclick();assert.equal(option.disabled,true);
 spell.checked=true;spell.emit('change');assert.equal(option.disabled,false);option.checked=true;option.emit('change');spell.checked=false;spell.emit('change');assert.equal(option.disabled,true);assert.equal(option.checked,false);assert.ok(walk(e.root).some(n=>n.textContent==='Выбрано 0 из 1'));
});

test('additional lore secrets exclude ordinary new spells and reset their count without losing other secrets',async()=>{
 const e=environment(),normal='bard:6:known-spells',secrets='bard:6:lore-secrets',options=['cure','fireball','counterspell'].map(spellId=>({spellId,name:{ru:spellId,en:spellId},level:1}));
 await e.mount(e.root,{load:async()=>({...data(),options:{[normal]:options.slice(0,1),[secrets]:options},plan:{requiresFeatureReview:[],choices:[{id:normal,kind:'known-spells',count:1,required:true},{id:secrets,kind:'lore-secrets',count:2,required:true}]}}),preview:async()=>summary(),send:async()=>saved()});
 const box=(name,value)=>walk(e.root).find(n=>n.type==='checkbox'&&n.name===name&&n.value===value),ordinary=box(normal,'cure'),duplicate=box(secrets,'cure'),other=box(secrets,'fireball');duplicate.checked=true;duplicate.emit('change');other.checked=true;other.emit('change');await e.button('Проверить повышение').onclick();assert.equal(e.button('Подтвердить повышение').hidden,false);
 ordinary.checked=true;ordinary.emit('change');assert.equal(duplicate.disabled,true);assert.equal(duplicate.checked,false);assert.equal(other.checked,true);assert.equal(e.button('Подтвердить повышение').hidden,true);assert.ok(walk(e.root).some(n=>n.textContent==='Выбрано 1 из 2'));ordinary.checked=false;ordinary.emit('change');assert.equal(duplicate.disabled,false);assert.equal(duplicate.checked,false);
});

test('level-ten Magical Secrets excludes a cantrip selected through the normal progression',async()=>{
 const e=environment(),cantrips='bard:10:cantrips',secrets='bard:10:magical-secrets',spell={spellId:'mending',name:{ru:'Починка',en:'Mending'},level:0};
 await e.mount(e.root,{load:async()=>({...data(),fromLevel:9,options:{[cantrips]:[spell],[secrets]:[spell]},plan:{requiresFeatureReview:[],choices:[{id:cantrips,kind:'cantrips',count:1,required:true},{id:secrets,kind:'magical-secrets',count:2,required:true}]}}),preview:async command=>summary(command),send:async()=>saved()});
 const normal=walk(e.root).find(n=>n.type==='checkbox'&&n.name===cantrips),secret=walk(e.root).find(n=>n.type==='checkbox'&&n.name===secrets);normal.checked=true;normal.emit('change');assert.equal(secret.disabled,true);assert.equal(secret.checked,false);normal.checked=false;normal.emit('change');assert.equal(secret.disabled,false);
});

test('ranger terrain excludes stored choices and clears a new choice when baseline changes',async()=>{
 for(const level of [5,9]){
  const e=environment(),id=`ranger:${level+1}:favored-terrain`;
  await e.mount(e.root,{load:async()=>({...data(),fromLevel:level,rangerTerrains:rangerTerrainOptions(),selectedRangerChoices:level===9?{terrains:[{id:'forest',acquiredLevel:null},{id:'swamp',acquiredLevel:6}],enemies:[]}:null,plan:{requiresFeatureReview:[],choices:[{id,kind:'favored-terrain',required:true,count:1}]}}),preview:async command=>summary(command),send:async()=>saved()});
  const field=name=>walk(e.root).find(n=>n.name===name),next=field(id+':id'),option=value=>next.children.find(o=>o.value===value);
  if(level===5){const previous=field(id+':previousId');previous.value='forest';previous.emit('change');assert.equal(option('forest').disabled,true);next.value='swamp';next.emit('change');await e.button('Проверить повышение').onclick();previous.value='swamp';previous.emit('change');assert.equal(next.value,'');assert.equal(option('forest').disabled,false);assert.equal(e.button('Подтвердить повышение').hidden,true);}
  else{assert.equal(option('forest').disabled,true);assert.equal(option('swamp').disabled,true);assert.equal(option('coast').disabled,false);await e.button('Проверить повышение').onclick();assert.equal(option('forest').disabled,true);}
 }
});

test('ranger enemy type excludes prior types but keeps another humanoid pair available',async()=>{
 for(const level of [5,13]){
  const e=environment(),id=`ranger:${level+1}:favored-enemy-and-language`;
  const history={terrains:[],enemies:[{enemy:{kind:'type',id:'beasts'},language:{mode:'none'},acquiredLevel:null},{enemy:{kind:'humanoids',races:['Орки','Гноллы']},language:{mode:'spoken',name:'Орочий'},acquiredLevel:6}]};
  await e.mount(e.root,{load:async()=>({...data(),fromLevel:level,rangerEnemyTypes:rangerEnemyTypeOptions(),selectedRangerChoices:level===13?history:null,plan:{requiresFeatureReview:[],choices:[{id,kind:'favored-enemy-and-language',required:true,count:1}]}}),preview:async command=>summary(command),send:async()=>saved()});
  const field=name=>walk(e.root).find(n=>n.name===name),next=field(id+':current:enemy'),option=value=>next.children.find(o=>o.value===value);
  if(level===5){const previous=field(id+':previous:enemy');next.value='beasts';next.emit('change');previous.value='beasts';previous.emit('change');assert.equal(next.value,'');assert.equal(option('beasts').disabled,true);previous.value='humanoids';previous.emit('change');assert.equal(option('beasts').disabled,false);}
  else assert.equal(option('beasts').disabled,true);
  assert.equal(option('humanoids').disabled,false);assert.equal(option('dragons').disabled,false);
 }
});

test('replacement invocation cannot duplicate the normal new grant and reopens when unchecked',async()=>{
 const e=environment(),fresh='warlock:15:invocations',replacement='warlock:15:replace-invocation',options=[{id:'witch-sight',name:'Ведьминское зрение',eligible:true,text:''},{id:'devils-sight',name:'Дьявольское зрение',eligible:true,text:''}];
 await e.mount(e.root,{load:async()=>({...data(),fromLevel:14,selectedInvocations:[{id:'beast-speech',name:'Речь зверей'}],invocationOptions:{[fresh]:options,[replacement]:options},plan:{requiresFeatureReview:[],choices:[{id:fresh,kind:'invocations',count:1,required:true},{id:replacement,kind:'replace-invocation',count:1,required:false}]}}),preview:async command=>summary(command),send:async()=>saved()});
 const next=walk(e.root).find(n=>n.name===replacement+':add'),box=walk(e.root).find(n=>n.type==='checkbox'&&n.value==='witch-sight'),option=next.children.find(o=>o.value==='witch-sight');
 next.value='witch-sight';next.emit('change');await e.button('Проверить повышение').onclick();box.checked=true;box.emit('change');assert.equal(next.value,'');assert.equal(option.disabled,true);assert.equal(e.button('Подтвердить повышение').hidden,true);assert.equal(next.children.find(o=>o.value==='devils-sight').disabled,false);box.checked=false;box.emit('change');assert.equal(option.disabled,false);assert.equal(next.value,'');
});

test('preview and retry keep the current focus decision across asynchronous boundaries',async()=>{
 const fixture=environment();
 let finish,body;
 await fixture.mount(fixture.root,{
  load:async()=>data(),
  preview:()=>new Promise(resolve=>{finish=resolve;}),
  send:async command=>{if(body){assert.equal(command,body);return saved();}body=command;throw Error('Lost');}
 });
 const check=fixture.button('Проверить повышение');
 const apply=fixture.button('Подтвердить повышение');
 const other=fixture.document.createElement('button');
 check.focus();
 const first=check.onclick();
 other.focus();
 finish(summary());
 await first;
 assert.equal(fixture.document.activeElement,other);
 check.focus();
 const second=check.onclick();
 finish(summary());
 await second;
 assert.equal(fixture.document.activeElement.textContent,'Итог повышения · Воин 4 → 5');
 apply.focus();
 await apply.onclick();
 const retry=fixture.button('Повторить сохранение');
 assert.equal(fixture.document.activeElement,retry);
 await retry.onclick();
 assert.match(fixture.status(),/Сохранено: уровень 5/);
});


test('preview conflict keeps choices visible until explicit reconciliation loads a new revision',async()=>{
 const fixture=environment();
 const previews=[];
 let loads=0,sendCount=0;
 await fixture.mount(fixture.root,{
  load:async()=>{
   if(++loads===2)throw Error('План временно недоступен');
   return {...data(),revision:loads+1};
  },
  preview:async command=>{
   previews.push(command);
   if(previews.length===1)throw Object.assign(Error('Герой изменился'),{status:409,notApplied:true});
   return summary();
  },
  send:async()=>{sendCount++;return saved();}
 });
 const check=fixture.button('Проверить повышение');
 const reconcile=fixture.button('Обновить план');
 const roll=walk(fixture.root).find(node=>node.name==='hpRoll');
 const method=walk(fixture.root).find(node=>node.name==='hpMethod');
 method.value='roll';
 roll.value='5';
 check.focus();
 await check.onclick();
 assert.equal(fixture.document.activeElement,reconcile);
 assert.equal(check.hidden,true);
 assert.equal(roll.disabled,true);
 assert.equal(roll.value,'5');
 assert.equal(fixture.button('Подтвердить повышение').hidden,true);
 await check.onclick();
 assert.equal(previews.length,1);
 await reconcile.onclick();
 assert.equal(roll.value,'5');
 assert.equal(check.hidden,true);
 assert.equal(reconcile.hidden,false);
 assert.equal(fixture.document.activeElement,reconcile);
 assert.match(walk(fixture.root).find(node=>node.role==='alert').textContent,/План временно недоступен/);
 await reconcile.onclick();
 assert.equal(fixture.document.activeElement,check);
 assert.equal(roll.value,'5');
 assert.equal(roll.disabled,false);
 assert.equal(reconcile.hidden,true);
 assert.equal(check.hidden,false);
 await check.onclick();
 assert.deepEqual(previews.map(command=>command.expectedRevision),[2,4]);
 assert.equal(previews[1].hpRoll,5);
 assert.equal(sendCount,0);
});


test('preview reconciliation rebuilds the choices when the server plan changes',async()=>{
 const fixture=environment();
 let loads=0,previewed;
 await fixture.mount(fixture.root,{
  load:async()=>++loads===1?data():{...data(),revision:3,fromLevel:5},
  preview:async command=>{
   if(command.expectedRevision===2)throw Object.assign(Error('Герой изменился'),{status:409});
   previewed=command;
   return summary();
  },
  send:async()=>saved()
 });
 const check=fixture.button('Проверить повышение');
 const staleRoll=walk(fixture.root).find(node=>node.name==='hpRoll');
 staleRoll.value='9';
 await check.onclick();
 await fixture.button('Обновить план').onclick();
 assert.equal(fixture.document.activeElement.textContent,'Воин: 5 → 6');
 const freshRoll=walk(fixture.root).find(node=>node.name==='hpRoll');
 assert.notEqual(freshRoll,staleRoll);
 assert.equal(freshRoll.value,'');
 await check.onclick();
 assert.equal(previewed.fromLevel,5);
 assert.equal(previewed.hpRoll,null);
});

test('catalog-only reconciliation preserves fields and rechecks the exact verified feat',async()=>{
 const listed={id:'legacy:2014:mechanic:feat-grappler',name:{ru:'Борец',en:'Grappler'},text:'Сила 13.',source:{title:'Книга игрока 2014',version:'стр. 167'},warnings:['Требование — Сила 13.']};
 const other={...listed,id:'legacy:2014:mechanic:feat-alert',name:{ru:'Бдительный',en:'Alert'}};
 const choice='fighter:5:ability-score-improvement-or-feat';
 for(const [newOptions,expectedMode,expectedCatalog] of [
  [[other,listed],'catalog',listed.id],
  [[other,{...listed,warnings:['Черта уже получена.']}],'catalog',''],
  [[other],'catalog',''],
  [[], 'manual',''],
 ]){
  const e=environment(),commands=[];
  let loads=0,sendCount=0;
  await e.mount(e.root,{
   load:async()=>({...data(),revision:2+loads,featOptions:loads++===0?[listed]:newOptions,
    plan:{choices:[{id:choice,kind:'ability-score-improvement-or-feat',count:1,required:true}],requiresFeatureReview:[]}}),
   preview:async command=>{
    commands.push(command);
    if(command.expectedRevision===2)throw Object.assign(Error('Карточка изменилась'),{status:409});
    return {...summary(),feat:command.choices[choice].feat};
   },
   send:async()=>{sendCount++;return saved();}
  });
  const field=suffix=>walk(e.root).find(node=>node.name===choice+':'+suffix);
  const mode=field('mode'),picker=field('feat'),manual=field('manual'),agreement=field('agreement');
  const hpRoll=walk(e.root).find(node=>node.name==='hpRoll');
  const search=walk(e.root).find(node=>node.type==='search');
  mode.value='manual';mode.emit('change');
  manual.value='Страж перевала';manual.emit('input');
  mode.value='catalog';mode.emit('change');
  picker.value=listed.id;picker.emit('change');
  agreement.checked=true;agreement.emit('change');
  search.value='бор';search.emit('input');
  hpRoll.value='5';hpRoll.emit('input');
  await e.button('Проверить повышение').onclick();
  const reconcile=e.button('Обновить план');
  assert.equal(reconcile.hidden,false);
  await reconcile.onclick();
  assert.ok(field('mode')===mode,'keeps the existing mode field');
  assert.equal(mode.value,expectedMode);
  assert.equal(search.value,'бор');
  assert.equal(hpRoll.value,'5');
  assert.equal(manual.value,'Страж перевала');
  assert.equal(picker.value,expectedCatalog);
  assert.equal(agreement.checked,Boolean(expectedCatalog));
  assert.equal(e.button('Подтвердить повышение').hidden,true);
  assert.equal(commands.length,1);
  assert.equal(sendCount,0);
  if(expectedCatalog){
   await e.button('Проверить повышение').onclick();
   assert.equal(commands[1].expectedRevision,3);
   assert.equal(commands[1].choices[choice].feat.catalogId,listed.id);
   assert.equal(commands[1].choices[choice].feat.agreedWithGm,true);
  }else{
   const error=walk(e.root).find(node=>node.role==='alert');
   assert.match(error.textContent,/Выбери черту заново|введи название/i);
   const hasResults=picker.querySelectorAll('option').length>1;
   const guide=e.button(expectedMode==='catalog'?hasResults?'К выбору черты':'К поиску черты':'К названию черты');
   guide.focus();
   guide.onclick();
   assert.equal(e.document.activeElement,expectedMode==='catalog'?hasResults?picker:search:manual);
  }
 }
});

test('manual draft survives the last catalogue option disappearing during reconciliation',async()=>{
 const e=environment();
 const choice='fighter:5:ability-score-improvement-or-feat';
 const option={id:'legacy:2014:mechanic:feat-grappler',name:{ru:'Борец',en:'Grappler'},text:'Сила 13.',source:{title:'Книга игрока 2014',version:'2014'},warnings:[]};
 let loads=0,previewed;
 await e.mount(e.root,{
  load:async()=>({...data(),revision:2+loads,featOptions:loads++===0?[option]:[],
   plan:{choices:[{id:choice,kind:'ability-score-improvement-or-feat',count:1,required:true}],requiresFeatureReview:[]}}),
  preview:async command=>{
   if(command.expectedRevision===2)throw Object.assign(Error('Игра изменилась'),{status:409});
   previewed=command;return {...summary(),feat:command.choices[choice].feat};
  },
  send:async()=>saved()
 });
 const field=suffix=>walk(e.root).find(node=>node.name===choice+':'+suffix);
 const mode=field('mode'),manual=field('manual'),agreement=field('agreement');
 mode.value='manual';mode.emit('change');
 manual.value='Страж';manual.emit('input');
 agreement.checked=true;agreement.emit('change');
 await e.button('Проверить повышение').onclick();
 await e.button('Обновить план').onclick();
 assert.ok(field('manual')===manual,'keeps the existing manual field');
 assert.equal(mode.value,'manual');
 assert.equal(manual.value,'Страж');
 assert.equal(agreement.checked,true);
 await e.button('Проверить повышение').onclick();
 assert.equal(previewed.choices[choice].feat.name,'Страж');
 assert.equal(previewed.choices[choice].feat.agreedWithGm,true);
});


test('removing a parked catalogue feat clears its approval while keeping the manual draft',async()=>{
 const e=environment(),commands=[];
 const choice='fighter:5:ability-score-improvement-or-feat';
 const former={id:'legacy:2014:mechanic:feat-grappler',name:{ru:'Борец',en:'Grappler'},text:'Сила 13.',source:{title:'Книга игрока 2014',version:'2014'},warnings:[]};
 const replacement={...former,id:'legacy:2014:mechanic:feat-alert',name:{ru:'Бдительный',en:'Alert'}};
 let loads=0,sendCount=0;
 await e.mount(e.root,{
  load:async()=>({...data(),revision:2+loads,featOptions:loads++===0?[former,replacement]:[replacement],
   plan:{choices:[{id:choice,kind:'ability-score-improvement-or-feat',count:1,required:true}],requiresFeatureReview:[]}}),
  preview:async command=>{
   commands.push(command);
   if(command.expectedRevision===2)throw Object.assign(Error('Игра изменилась'),{status:409});
   return {...summary(),feat:command.choices[choice].feat};
  },
  send:async()=>{sendCount++;return saved();}
 });
 const field=suffix=>walk(e.root).find(node=>node.name===choice+':'+suffix);
 const mode=field('mode'),picker=field('feat'),manual=field('manual'),agreement=field('agreement');
 const switchTo=value=>{mode.value=value;mode.emit('change');};
 const mark=()=>{agreement.checked=true;agreement.emit('change');};
 switchTo('catalog');picker.value=former.id;picker.emit('change');mark();
 switchTo('manual');manual.value='Страж перевала';manual.emit('input');mark();
 await e.button('Проверить повышение').onclick();
 await e.button('Обновить план').onclick();
 assert.equal(mode.value,'manual');
 assert.equal(manual.value,'Страж перевала');
 assert.equal(agreement.checked,true);
 assert.equal(commands.length,1);
 assert.equal(sendCount,0);
 switchTo('catalog');
 assert.equal(picker.value,'');
 assert.equal(agreement.checked,false);
 picker.value=replacement.id;picker.emit('change');
 switchTo('manual');
 assert.equal(agreement.checked,true);
 switchTo('catalog');
 assert.equal(agreement.checked,false);
 await e.button('Проверить повышение').onclick();
 assert.equal(commands[1].expectedRevision,3);
 assert.deepEqual(JSON.parse(JSON.stringify(commands[1].choices[choice].feat)),{catalogId:replacement.id,agreedWithGm:false});
});

test('empty listed and manual feats guide to the exact field before requesting a preview', async () => {
 const e=environment(),previews=[];
 const option={id:'legacy:2014:mechanic:feat-grappler',name:{ru:'Борец',en:'Grappler'},text:'Сила 13.',source:{title:'Книга игрока 2014',version:'стр. 167'},warnings:['Обычное требование — Сила 13.']};
 const choice='fighter:5:ability-score-improvement-or-feat';
 await e.mount(e.root,{
  load:async()=>({...data(),featOptions:[option],plan:{choices:[{id:choice,kind:'ability-score-improvement-or-feat',count:1,required:true}],requiresFeatureReview:[]}}),
  preview:async command=>{previews.push(command);return {...summary(),feat:command.choices[choice].feat};},
  send:async()=>saved()
 });
 const field=suffix=>walk(e.root).find(node=>node.name===choice+':'+suffix);
 const mode=field('mode'),picker=field('feat'),manual=field('manual');
 const check=e.button('Проверить повышение'),apply=e.button('Подтвердить повышение');
 const error=walk(e.root).find(node=>node.role==='alert');
 for(const [name,target,event,guideLabel,message] of [
  ['catalog',picker,'change','К выбору черты','Выбери черту из справочника.'],
  ['manual',manual,'input','К названию черты','Введи название черты.']
 ]){
  mode.value=name;
  mode.emit('change');
  target.value=name==='manual'?'   ':'';
  target.emit(event);
  const count=previews.length;
  check.focus();
  await check.onclick();
  assert.equal(previews.length,count);
  assert.equal(apply.hidden,true);
  assert.equal(e.document.activeElement,error);
  assert.equal(error.textContent,message);
  assert.equal(target['aria-invalid'],'true');
  assert.equal(target['aria-describedby'],error.id);
  const guide=e.button(guideLabel);
  assert.equal(guide.hidden,false);
  guide.focus();
  guide.onclick();
  assert.equal(e.document.activeElement,target);
  target.value=name==='catalog'?option.id:'  Страж перевала  ';
  target.emit(event);
  assert.equal(target['aria-invalid'],undefined);
  assert.equal(target['aria-describedby'],undefined);
  assert.equal(error.hidden,true);
  assert.equal(guide.hidden,true);
  await check.onclick();
  assert.equal(previews.length,count+1);
  assert.equal(apply.hidden,false);
 }
 assert.equal(previews[0].choices[choice].feat.catalogId,option.id);
 assert.equal(previews[1].choices[choice].feat.name,'Страж перевала');
});

test('the feat picker keeps the reviewed choice while searching and requires a fresh exact preview after editing', async () => {
 const e=environment(),commands=[],writes=[];
 const option={id:'legacy:2014:mechanic:feat-grappler',name:{ru:'Борец',en:'Grappler'},text:'Требование: Сила 13.',source:{title:'Книга игрока 2014',version:'стр. 167'},referenceVersion:'a'.repeat(64),warnings:['Обычное требование — Сила 13.']};
 const choice='fighter:5:ability-score-improvement-or-feat';
 let wrong=false;
 await e.mount(e.root,{
  load:async()=>({...data(),featOptions:[option],plan:{choices:[{id:choice,kind:'ability-score-improvement-or-feat',count:1,required:true}],requiresFeatureReview:[]}}),
  preview:async command=>{
   commands.push(command);
   const value=command.choices[choice].feat;
   if(!value)return summary();
   const {referenceVersion,...origin}=value;
   return {...summary(),feat:wrong?{...origin,catalogId:'wrong'}:origin};
  },
  send:async command=>{writes.push(command);if(writes.length===1)throw Error('Connection lost');return saved();}
 });
 const field=suffix=>walk(e.root).find(node=>node.name===choice+':'+suffix);
 const mode=field('mode'),picker=field('feat'),agreement=field('agreement'),manual=field('manual');
 const check=e.button('Проверить повышение'),apply=e.button('Подтвердить повышение');
 const choose=(node,value)=>{node.value=value;node.emit('change');};
 choose(mode,'catalog');choose(picker,option.id);
 assert.ok(walk(e.root).some(node=>node.textContent===option.warnings[0]));
 await check.onclick();assert.equal(apply.hidden,false);
 assert.equal(commands.at(-1).choices[choice].feat.catalogId,option.id);
 assert.equal(commands.at(-1).choices[choice].feat.referenceVersion,option.referenceVersion);
 const search=walk(e.root).find(node=>node.type==='search');
 const searchStatus=walk(e.root).find(node=>node.role==='status'&&node.textContent==='Найдено: 1');
 assert.ok(searchStatus);
 search.value='не найдено';search.emit('input');
 assert.equal(searchStatus.textContent,'Найдено: 0');
 assert.equal(picker.value,option.id);
 assert.equal(apply.hidden,false);
 choose(picker,'');
 assert.deepEqual(picker.children.map(node=>node.value),['']);
 assert.equal(apply.hidden,true);
 search.value='борец';search.emit('input');
 assert.equal(searchStatus.textContent,'Найдено: 1');
 assert.deepEqual(picker.children.map(node=>node.value),['',option.id]);
 choose(picker,option.id);
 await check.onclick();assert.equal(apply.hidden,false);
 agreement.checked=true;agreement.emit('change');assert.equal(apply.hidden,true);
 choose(mode,'ability');
 choose(mode,'catalog');
 assert.equal(picker.value,option.id);
 assert.equal(agreement.checked,true);
 assert.equal(apply.hidden,true);
 wrong=true;await check.onclick();
 assert.equal(apply.hidden,true);
 assert.match(walk(e.root).find(node=>node.role==='alert').textContent,/Сервер не подтвердил/);
 wrong=false;
 choose(mode,'manual');manual.value='  Личный выбор  ';manual.emit('input');
 await check.onclick();assert.equal(apply.hidden,false);
 assert.equal(commands.at(-1).choices[choice].feat.name,'Личный выбор');
 assert.equal(commands.at(-1).choices[choice].feat.agreedWithGm,false);
 assert.equal(Object.hasOwn(commands.at(-1).choices[choice].feat,'referenceVersion'),false);
 choose(mode,'ability');
 assert.equal(apply.hidden,true);
 await check.onclick();assert.equal(Object.hasOwn(commands.at(-1).choices[choice],'increases'),true);
 assert.equal(Object.hasOwn(commands.at(-1).choices[choice],'feat'),false);
 choose(mode,'catalog');
 await check.onclick();
 await apply.onclick();
 const repeat=e.button('Повторить сохранение');
 assert.equal(repeat.hidden,false);
 await repeat.onclick();
 assert.equal(writes.length,2);
 assert.equal(JSON.stringify(writes[1]),JSON.stringify(writes[0]));
 assert.equal(JSON.parse(writes[0]).choices[choice].feat.referenceVersion,option.referenceVersion);
 choose(mode,'manual');
 agreement.checked=true;agreement.emit('change');
 choose(mode,'catalog');
 assert.equal(agreement.checked,true);
 choose(picker,'');
 assert.equal(agreement.checked,false);
 choose(mode,'manual');
 assert.equal(agreement.checked,true);
 assert.equal(manual.value,'  Личный выбор  ');
 manual.value='Другая черта';manual.emit('input');
 assert.equal(agreement.checked,false);
 choose(mode,'catalog');choose(picker,option.id);
 assert.equal(agreement.checked,false);
});

test('the selected feat requirement is announced without moving focus and remains visible on preview', async () => {
 const e=environment(),commands=[];
 const requirement='Требование: кампания Planescape.';
 const description='Выбери тип плана.';
 const option={id:'legacy:2014:mechanic:feat-scion-of-the-outer-planes',name:{ru:'Наследник внешних планов',en:'Scion of the Outer Planes'},
  text:requirement+' '+description,source:{title:'Planescape',version:'2014'},requirement,warnings:[]};
 const choice='fighter:5:ability-score-improvement-or-feat';
 await e.mount(e.root,{
  load:async()=>({...data(),featOptions:[option],plan:{choices:[{id:choice,kind:'ability-score-improvement-or-feat',count:1,required:true}],requiresFeatureReview:[]}}),
  preview:async command=>({...summary(),feat:command.choices[choice].feat}),
  send:async body=>{commands.push(JSON.parse(body));return saved();}
 });
 const field=suffix=>walk(e.root).find(node=>node.name===choice+':'+suffix);
 field('mode').value='catalog';field('mode').emit('change');
 const picker=field('feat');
 picker.focus();picker.value=option.id;picker.emit('change');
 const notice=walk(e.root).find(node=>node.role==='status'&&walk(node).some(part=>part.textContent===requirement));
 assert.ok(notice);
 assert.equal(e.document.activeElement,picker);
 assert.equal(walk(e.root).filter(node=>node.textContent===requirement).length,1);
 assert.ok(walk(e.root).some(node=>node.textContent===description));
 await e.button('Проверить повышение').onclick();
 const summaryPanel=walk(e.root).find(node=>node.className==='advancement-summary panel');
 assert.ok(walk(summaryPanel).some(node=>node.textContent===requirement));
 const confirm=e.button('Подтвердить повышение');
 assert.equal(confirm.hidden,false);
 await confirm.onclick();
 assert.deepEqual(commands[0].choices[choice].feat,{catalogId:option.id,agreedWithGm:false});
});


test('the feat picker shares catalog ranking and retains the existing choice', async () => {
 const e=environment(),choice='fighter:5:ability-score-improvement-or-feat';
 const options=[
  {id:'great-weapon',name:{ru:'Мастер большого оружия',en:'Great Weapon Master'}},
  {id:'polearm',name:{ru:'Мастер древкового оружия',en:'Polearm Master'}},
  {id:'weapon',name:{ru:'Мастер оружия',en:'Weapon Master'}},
  {id:'fighting',name:{ru:'Посвящённый в боевое искусство',en:'Fighting Initiate'}},
  {id:'magic',name:{ru:'Посвящённый в магию',en:'Magic Initiate'}},
 ].map(option=>({...option,text:'Краткая справка.',source:{title:'D&D 2014',version:'2014'}}));
 await e.mount(e.root,{
  load:async()=>({...data(),featOptions:options,plan:{choices:[{id:choice,kind:'ability-score-improvement-or-feat',count:1,required:true}],requiresFeatureReview:[]}}),
  preview:async command=>({...summary(),feat:command.choices[choice].feat}),send:async()=>saved()
 });
 const field=suffix=>walk(e.root).find(node=>node.name===choice+':'+suffix);
 field('mode').value='catalog';field('mode').emit('change');
 const picker=field('feat'),search=walk(e.root).find(node=>node.type==='search');
 const ids=()=>picker.children.map(option=>option.value);
 const found=value=>{search.value=value;search.emit('input');return ids();};
 assert.deepEqual(found(''),['','great-weapon','polearm','weapon','fighting','magic']);
 assert.deepEqual(found('Мастер оружия'),['','weapon','great-weapon','polearm']);
 assert.deepEqual(found('Weapon Master'),['','weapon','great-weapon']);
 assert.deepEqual(found('Weapon'),['','weapon','great-weapon']);
 assert.deepEqual(found('initiate'),['','fighting','magic']);
 for(const query of ['искусство посвящённый','посвящённого боевому','fighting   initiate','initiate fighting']){
  assert.deepEqual(found(query),['','fighting'],query);
 }
 assert.deepEqual(found('неизвестная черта'),['']);
 assert.deepEqual(found('магии посвящённый'),['','magic']);
 picker.value='magic';picker.emit('change');
 await e.button('Проверить повышение').onclick();
 assert.deepEqual(found('fighting initiate'),['','magic','fighting']);
 assert.equal(picker.children[1].textContent,'Вне поиска · Посвящённый в магию / Magic Initiate');
 assert.deepEqual(found('неизвестная черта'),['','magic']);
 assert.equal(picker.children[1].textContent,'Вне поиска · Посвящённый в магию / Magic Initiate');
 assert.deepEqual(found('magic initiate'),['','magic']);
 assert.equal(picker.children[1].textContent,'Посвящённый в магию / Magic Initiate');
 assert.equal(picker.value,'magic');
 assert.equal(e.button('Подтвердить повышение').hidden,false);
});

test('the ordinary review shows the reviewed charge rule without changing the feat command',async()=>{
 const e=environment();
 const choice='fighter:5:ability-score-improvement-or-feat';
 const id='legacy:2014:mechanic:feat-lucky';
 const chargeRules=[{resourceId:'luck-points',maximum:3,recovery:['long-rest']}];
 const option={id,name:{ru:'Везунчик',en:'Lucky'},text:'Правило черты.',source:{title:'Книга игрока',version:'2014'},warnings:[],chargeRules};
 let requested;
 await e.mount(e.root,{
  load:async()=>({...data(),featOptions:[option],
   plan:{choices:[{id:choice,kind:'ability-score-improvement-or-feat',count:1,required:true}],requiresFeatureReview:[]}}),
  preview:async command=>{requested=command.choices[choice].feat;return {...summary(),feat:requested};},
  send:async()=>{throw Error('A review must not save the choice');},
 });
 const field=name=>walk(e.root).find(node=>node.name===choice+':'+name);
 field('mode').value='catalog';field('mode').emit('change');
 field('feat').value=id;field('feat').emit('change');
 await e.button('Проверить повышение').onclick();
 assert.ok(walk(e.root).some(node=>node.textContent==='Очки удачи · запас 3. Восстановление после длительного отдыха.'));
 assert.deepEqual(JSON.parse(JSON.stringify(requested)),{catalogId:id,agreedWithGm:false});
});
