import assert from 'node:assert/strict';
import {test} from 'node:test';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {createContext,runInContext} from 'node:vm';
import {Element,walk} from './helpers/advancement-dom.mjs';
import SkazCatalogSearch from '../client/catalog-search.js';
function editorFixture(){
 class Node extends Element{
  getAttribute(k){return this[k]??null;}
  get parentElement(){return this.parent;}
  closest(){return null;}
  querySelector(selector){
   assert.equal(selector,'.advancement-class-choice input:checked:not(:disabled)');
   return walk(this).find(node=>node.type==='radio'&&node.checked&&!node.disabled)??null;
  }
  contains(n){return n===this||walk(this).includes(n);}
  querySelectorAll(selector){return selector==='[aria-label]'?walk(this).filter(node=>node.getAttribute('aria-label')):super.querySelectorAll(selector);}

 }
 const document={body:new Node('body'),activeElement:null,createElement(tag){const n=new Node(tag);n.ownerDocument=this;return n;}};
 document.activeElement=document.body;
 const root=document.createElement('main');
 document.body.append(root);
 const ctx=createContext({document,SkazCatalogSearch,crypto:{randomUUID}});
 runInContext(readFileSync(new URL('../client/class-advancement.js',import.meta.url),'utf8'),ctx);
 runInContext(readFileSync(new URL('../client/multiclass-advancement.js',import.meta.url),'utf8')+'\nglobalThis.mount=SkazMulticlassAdvancement.mount;',ctx);
 const choose=value=>{
  const radio=walk(root).find(n=>n.type==='radio'&&n.value===value);
  assert.ok(radio);
  radio.checked=true;
  radio.emit('change');
 };
 return {root,mount:ctx.mount,choose,button:name=>walk(root).find(n=>n.tagName==='button'&&n.textContent===name)};
}
const tick=()=>new Promise(resolve=>setImmediate(resolve));
const entryShape={level:2,classId:null,automaticRestriction:null,multiclass:{revision:1,characterId:'review-hero-id',
 hp:8,maxHp:12,canRaise:true,rows:[{key:'review-fighter',classId:'fighter',confirmed:1,level:2}],classes:[
  {slug:'fighter',name:{ru:'Воин'}},{slug:'wizard',name:{ru:'Волшебник'}}
 ]}};
const plan={mode:'review',classId:'fighter',classLevel:{before:2,after:3},
 hitPoints:{maximumDelta:7},proficiency:{before:2,after:2}};
async function prepareReview(q){
 q.choose('raise:review-fighter');
 q.button('Далее →').onclick();
 await tick();
 q.button('Далее →').onclick();
 q.button('Далее →').onclick();
 const box=walk(q.root).find(node=>node.getAttribute('aria-label')==='Остальные классовые эффекты сверены вручную');
 assert.ok(box);
 box.checked=true;box.emit('input');
}
async function goToReview(q){
 await prepareReview(q);
 await q.button('Проверить повышение').onclick();
}
test('the first class step keeps focus already moved away during loading',()=>{
 const q=editorFixture(),doc=q.root.ownerDocument;
 const close=doc.createElement('button');
 close.focus();
 q.mount(q.root,{info:entryShape,transport:{},onStep(){},isCurrent:()=>true,
  focusInitialStep:false,onStepFocus(){assert.fail('Do not reveal an unfocused heading');}});
 assert.ok(q.button('Далее →'));
 assert.equal(doc.activeElement,close);
});
test('Back from hits focuses the selected class without reopening or writing its plan',async()=>{
 const q=editorFixture(),reads=[],returned=[];
 const doc=q.root.ownerDocument;
 const wizardPlan={...plan,classId:'wizard',classLevel:{before:0,after:1}};
 q.mount(q.root,{info:entryShape,transport:{
  async multiclassPlan(revision,selection){reads.push({revision,selection});return {plan:wizardPlan};},
  sendMulticlass(){assert.fail('Returning to a class must not save');},
 },onStep(){},onAccepted(){assert.fail('No advancement was accepted');},isCurrent:()=>true,
 onStepFocus(){returned.push(doc.activeElement);}});
 assert.equal(doc.activeElement.tagName,'h3');
 assert.deepEqual(returned.map(node=>node.tagName),['h3']);
 q.choose('enter:wizard');
 q.button('Далее →').onclick();
 await tick();
 q.button('Назад').onclick();
 const selected=walk(q.root).find(node=>node.type==='radio'&&node.value==='enter:wizard');
 assert.ok(selected?.checked);
 assert.equal(doc.activeElement,selected);
 assert.deepEqual(returned.map(node=>node.tagName),['h3','h3','input']);
 assert.equal(returned.at(-1),selected);
 assert.deepEqual(reads.map(({revision,selection})=>[revision,selection.kind,selection.classId]),[[1,'enter','wizard']]);
});
test('the first plan or its conflict cannot steal focus from the dialog close button',async()=>{
 for(const conflict of [false,true]){
  const q=editorFixture(),doc=q.root.ownerDocument,steps=[];
  let finish,fail;
  q.mount(q.root,{info:entryShape,transport:{
   multiclassPlan(){return new Promise((resolve,reject)=>{finish=resolve;fail=reject;});},
   sendMulticlass(){assert.fail('Reading a plan must not save');},
  },onStep:step=>steps.push(step),onAccepted(){assert.fail('There was no save');},isCurrent:()=>true});
  const next=q.button('Далее →');
  next.focus();
  next.onclick();
  const close=doc.createElement('button');
  doc.body.append(close);
  close.focus();
  if(conflict)fail(Object.assign(Error('Данные героя изменились.'),{status:409}));
  else finish({plan});
  await tick();
  assert.equal(doc.activeElement,close);
  if(conflict){
   assert.ok(q.button('Обновить план'));
   assert.deepEqual(steps,['class']);
  }else{
   assert.equal(steps.at(-1),'changes');
   assert.ok(q.button('Назад'));
  }
 }
});
test('a delayed review and temporary failure keep focus on the same review button',async()=>{
 const q=editorFixture(),reads=[],notices=[];
 let rejectReview,finishReview,dismissed=0;
 q.mount(q.root,{info:entryShape,transport:{
  multiclassPlan(...args){
   reads.push(args);
   if(reads.length===1)return Promise.resolve({plan});
   return new Promise((resolve,reject)=>{if(reads.length===2)rejectReview=reject;else finishReview=resolve;});
  },
 },onStep(){},onAccepted(){assert.fail('A review must not save');},isCurrent:()=>true,
 onPlanError(message){notices.push(message);return ()=>{dismissed++;};}});
 await prepareReview(q);
 const verify=q.button('Проверить повышение');
 const status=q.root.children[0];
 verify.focus();
 const failed=verify.onclick();
 assert.equal(verify.disabled,false);
 assert.equal(verify.getAttribute('aria-disabled'),'true');
 assert.equal(status.textContent,'');
 assert.equal(q.root.ownerDocument.activeElement,verify);
 await verify.onclick();
 assert.equal(reads.length,2);
 rejectReview(Object.assign(Error('Временный сбой.'),{status:503}));
 await failed;
 assert.equal(verify.getAttribute('aria-disabled'),null);
 assert.equal(q.root.ownerDocument.activeElement,verify);
 assert.match(notices[0],/Временный сбой.*Проверить повышение/);
 const retry=verify.onclick();
 assert.equal(dismissed,1);
 assert.deepEqual(reads[1],reads[2]);
 finishReview({plan});
 await retry;
 assert.ok(q.button('Подтвердить повышение'));
 assert.equal(notices.length,1);
});

test('review validation stays beside the form and retires the temporary notice on Back',async()=>{
 const q=editorFixture();
 let reads=0,dismissed=0;
 q.mount(q.root,{info:entryShape,transport:{
  async multiclassPlan(){
   if(++reads===1)return {plan};
   throw Object.assign(Error(reads===2?'Сверь выбранный вариант.':'Временный сбой.'),{status:reads===2?422:503});
  },
 },onStep(){},onAccepted(){assert.fail('A review must not save');},isCurrent:()=>true,
 onPlanError(){return ()=>{dismissed++;};}});
 await prepareReview(q);
 const verify=q.button('Проверить повышение');
 verify.focus();
 await verify.onclick();
 const problem=walk(q.root).find(node=>node.className==='advancement-action-error');
 assert.equal(problem.hidden,false);
 assert.equal(problem.textContent,'Сверь выбранный вариант.');
 assert.equal(q.root.ownerDocument.activeElement,problem);
 verify.focus();
 await verify.onclick();
 assert.equal(problem.hidden,true);
 assert.equal(q.root.ownerDocument.activeElement,verify);
 q.button('Назад').onclick();
 assert.equal(dismissed,1);
 assert.ok(walk(q.root).some(node=>node.tagName==='h3'&&node.textContent==='Заклинания'));
});

test('a conflict reload keeps its explanation and focus across both reads',async()=>{
 const q=editorFixture();
 let planReads=0,classReads=0;
 let settleClasses,settlePlan;
 q.mount(q.root,{info:entryShape,transport:{
  async multiclassPlan(){
   if(++planReads===2)throw Object.assign(Error('Исходный лист изменился.'),{status:409});
   if(planReads>=3)return new Promise((resolve,reject)=>{settlePlan={resolve,reject};});
   return {plan};
  },
  classes(){classReads++;return new Promise((resolve,reject)=>{settleClasses={resolve,reject};});},
 },onStep(){},onAccepted(){assert.fail('Conflict reads must not save');},isCurrent:()=>true,
 onPlanError(){assert.fail('Recovery errors must stay in the recovery section');}});
 await prepareReview(q);
 const verify=q.button('Проверить повышение');
 verify.focus();
 const live=q.root.children[0];
 await verify.onclick();
 const refresh=q.button('Обновить план');
 const title=walk(q.root).find(node=>node.textContent==='Герой изменился');
 const status=walk(q.root).find(node=>node.id===title.getAttribute('aria-describedby'));
 assert.equal(status.textContent,'Исходный лист изменился.');
 assert.equal(status.parentElement,title.parentElement);
 assert.equal(q.root.children[0],live);
 assert.equal(live.getAttribute('role'),'status');
 assert.match(live.className,/visually-hidden/);
 assert.equal(live.textContent,status.textContent);
 assert.equal(refresh.parentElement.parentElement,title.parentElement);
 assert.equal(refresh.getAttribute('aria-describedby'),status.id);
 assert.equal(q.root.ownerDocument.activeElement,title);
 refresh.focus();
 const first=refresh.onclick();
 await refresh.onclick();
 assert.equal(classReads,1);
 assert.equal(refresh.disabled,false);
 assert.equal(refresh.getAttribute('aria-disabled'),'true');
 assert.equal(q.root.ownerDocument.activeElement,refresh);
 assert.equal(status.textContent,'Исходный лист изменился.');
 settleClasses.reject(Object.assign(Error('Временный сбой чтения листа.'),{status:503}));
 await first;
 assert.equal(refresh.getAttribute('aria-disabled'),null);
 assert.equal(q.root.ownerDocument.activeElement,refresh);
 assert.equal(status.textContent,'Исходный лист изменился. Временный сбой чтения листа.');
 assert.match(live.textContent,/^Временный сбой чтения листа/);
 const second=refresh.onclick();
 settleClasses.resolve(entryShape);
 await tick();
 assert.equal(planReads,3);
 assert.equal(refresh.getAttribute('aria-disabled'),'true');
 assert.equal(q.root.ownerDocument.activeElement,refresh);
 assert.match(status.textContent,/Исходный лист изменился\. .*сбой чтения листа/);
 settlePlan.reject(Object.assign(Error('Временный сбой чтения плана.'),{status:503}));
 await second;
 assert.equal(status.textContent,'Исходный лист изменился. Временный сбой чтения плана.');
 assert.match(live.textContent,/^Временный сбой чтения плана/);
 assert.equal(refresh.getAttribute('aria-disabled'),null);
 assert.equal(q.root.ownerDocument.activeElement,refresh);
 const third=refresh.onclick();
 settleClasses.resolve(entryShape);
 await tick();
 settlePlan.reject(Object.assign(Error('Сверь данные героя.'),{status:422}));
 await third;
 assert.equal(status.textContent,'Сверь данные героя.');
 const fourth=refresh.onclick();
 const document=q.root.ownerDocument;
 const close=document.createElement('button');
 document.body.append(close);
 close.focus();
 settleClasses.resolve(entryShape);
 await tick();
 settlePlan.reject(Object.assign(Error('Герой снова изменился.'),{status:409}));
 await fourth;
 assert.equal(document.activeElement,close);
 assert.equal(walk(q.root).find(node=>node.id===status.id).textContent,'Герой снова изменился.');
 const refreshAfterConflict=q.button('Обновить план');
 refreshAfterConflict.focus();
 const fifth=refreshAfterConflict.onclick();
 settleClasses.resolve(entryShape);
 await tick();
 close.focus();
 settlePlan.resolve({plan});
 await fifth;
 assert.equal(classReads,5);
 assert.equal(planReads,6);
 assert.equal(document.activeElement,close);
 assert.equal(walk(q.root).includes(status),false);
 assert.ok(q.button('Далее →'));
 assert.equal(q.button('Подтвердить повышение'),undefined);
});

test('a rejected retry keeps the original multiclass write uncertain until a successful class read',async()=>{
 const q=editorFixture(),bodies=[],confirmed=[];
 let reads=0;
 const denial=()=>Object.assign(Error('Вход изменился'),{status:403,notApplied:true});
 const saved={...entryShape,level:3,multiclass:{...entryShape.multiclass,revision:2,
  rows:entryShape.multiclass.rows.map(row=>({...row,level:3}))}};
 const editor=q.mount(q.root,{info:entryShape,transport:{
  classes:async()=>{if(++reads===1)throw denial();return saved;},
  multiclassPlan:async()=>({plan}),
  sendMulticlass:async body=>{
   bodies.push(body);
   if(bodies.length===1)throw Error('Ответ потерян');
   throw denial();
  },
 },onStep(){},onManual(){},onAccepted(){assert.fail('No receipt');},onWriteSettled(){confirmed.push(editor.writeUnconfirmed);},isCurrent:()=>true});
 await goToReview(q);
 await q.button('Подтвердить повышение').onclick();
 assert.equal(editor.writeUnconfirmed,true);
 const retry=q.button('Повторить сохранение');
 await retry.onclick();
 assert.equal(bodies[0],bodies[1]);
 assert.equal(editor.writeUnconfirmed,true);
 assert.equal(q.button('Повторить сохранение'),undefined);
 assert.equal(q.button('Подтвердить повышение'),undefined);
 await retry.onclick();
 assert.equal(bodies.length,2);
 await q.button('Обновить план').onclick();
 assert.equal(editor.writeUnconfirmed,true);
 await q.button('Обновить план').onclick();
 assert.equal(editor.writeUnconfirmed,false);
 assert.deepEqual(confirmed,[false]);
 assert.ok(walk(q.root).some(node=>node.type==='radio'&&node.getAttribute('aria-label')==='Воин · Текущий класс · 3 → 4'));
 assert.equal(q.button('Подтвердить повышение'),undefined);
 assert.equal(bodies.length,2);
});

for(const changed of ['current','other','key','first','review','same'])test('a rejected final review checks the full class split before offering another level: '+changed,async()=>{
 const q=editorFixture(),writes=[];
 const rows=[...entryShape.multiclass.rows,{classId:'wizard',level:3,key:'w',confirmed:1}];
 const info={...entryShape,level:5,multiclass:{...entryShape.multiclass,rows}};
 const next=structuredClone(rows);
 if(changed==='current')next[0].level++;
 if(changed==='other')next[1].level++;
 if(changed==='key')next[0].key='other-fighter';
 const fresh={...info,level:next[0].level+next[1].level,multiclass:{...info.multiclass,
  rows:next.reverse(),revision:2,hp:6,firstClassKey:changed==='first'?'w':undefined,requiresLevelReview:changed==='review'}};
 q.mount(q.root,{info,transport:{
  classes:async()=>fresh,multiclassPlan:async()=>({plan}),
  async sendMulticlass(body){writes.push(body);throw Object.assign(Error('Лист обновлён'),{status:409,notApplied:true});},
 },onStep(){},onAccepted(){assert.fail('stale write');},isCurrent:()=>true});
 await goToReview(q);
 await q.button('Подтвердить повышение').onclick();
 await q.button('Обновить план').onclick();
 assert.equal(writes.length,1);
 assert.equal(q.button('Подтвердить повышение'),undefined);
 if(changed==='same'){
  assert.ok(walk(q.root).some(node=>node.textContent.includes('Хиты за новую ступень')));
 }else if(changed==='review'){
  assert.ok(q.button('Подтвердить уровни'));
 }else{
  assert.equal(walk(q.root).filter(node=>node.type==='radio'&&node.checked).length,0);
  assert.equal(q.button('Далее →').disabled,true);
 }
});

test('a new class already added elsewhere is not selected for a second level',async()=>{
 const q=editorFixture(),requests=[];
 const rows=[...entryShape.multiclass.rows,{classId:'wizard',level:1,key:'w',confirmed:1}];
 const fresh={...entryShape,level:3,multiclass:{...entryShape.multiclass,revision:2,rows}};
 q.mount(q.root,{info:entryShape,transport:{
  classes:async()=>fresh,
  multiclassPlan:async(revision,selection)=>{
   requests.push([revision,selection.classId]);
   throw Object.assign(Error('Лист обновлён'),{status:409});
  },
 },onStep(){},onAccepted(){assert.fail('read only');},isCurrent:()=>true});
 q.choose('enter:wizard');
 q.button('Далее →').onclick();
 await tick();
 await q.button('Обновить план').onclick();
 assert.deepEqual(requests,[[1,'wizard']]);
 assert.equal(walk(q.root).some(node=>node.type==='radio'&&node.checked),false);
 assert.equal(q.button('Далее →').disabled,true);
 assert.ok(walk(q.root).some(node=>node.textContent.includes('Волшебник · текущий уровень 1')));
});

test('a definitive initial rejection retires the reviewed command before showing recovery',async()=>{
 const q=editorFixture(),confirmed=[];
 const editor=q.mount(q.root,{info:entryShape,transport:{
  classes:async()=>entryShape,multiclassPlan:async()=>({plan}),
  sendMulticlass:async()=>{throw Object.assign(Error('Вход изменился'),{status:403,notApplied:true});},
 },onStep(){},onAccepted(){assert.fail('No receipt');},onWriteSettled(){confirmed.push(editor.writeUnconfirmed);},isCurrent:()=>true});
 await goToReview(q);
 await q.button('Подтвердить повышение').onclick();
 assert.equal(editor.writeUnconfirmed,false);
 assert.deepEqual(confirmed,[false]);
 assert.equal(q.button('Повторить сохранение'),undefined);
 assert.equal(q.button('Подтвердить повышение'),undefined);
 assert.ok(q.button('Обновить план'));
});

test('each spell picker restores its search and selected entries after reviewing and refreshing the same class',async()=>{
 const q=editorFixture(),writes=[];
 const bookSpell={catalogId:'book-fire',level:1,name:{ru:'Огненные ладони',en:'Burning Hands'}};
 const knownSpell={catalogId:'known-light',level:0,name:{ru:'Свет',en:'Light'}};
 const bookOther={catalogId:'book-sleep',level:1,name:{ru:'Сон',en:'Sleep'}};
 const knownOther={catalogId:'known-touch',level:0,name:{ru:'Касание',en:'Touch'}};
 const planned={...plan,spellChoices:{
  bookOptions:{options:[bookSpell,bookOther,{catalogId:'book-dark',level:2,name:{ru:'Тьма',en:'Darkness'}}]},bookChoice:{count:1},
  learning:[{kind:'cantrips',count:1,options:[knownSpell,knownOther]}],
 }};
 q.mount(q.root,{info:entryShape,transport:{
  classes:async()=>entryShape,multiclassPlan:async()=>({plan:planned}),
  sendMulticlass:async body=>{
   writes.push(body);
   throw Object.assign(Error('Лист обновился'),{status:409,notApplied:true});
  },
 },onStep(){},onManual(){},onAccepted(){assert.fail('No receipt');},isCurrent:()=>true});
 const label=text=>walk(q.root).find(node=>node.getAttribute('aria-label')===text);
 const fields=()=>walk(q.root).filter(node=>node.type==='search');
 const check=(node)=>{node.checked=true;node.emit('input');};
 const type=(node,value)=>{node.value=value;node.emit('input');};
 const next=()=>q.button('Далее →').onclick();
 const back=()=>q.button('Назад').onclick();
 const go=async value=>{q.choose(value);next();await tick();next();};
 await go('raise:review-fighter');
 check(label('Огненные ладони / Burning Hands · 1 круг'));
 check(label('Свет / Light · заговор'));
 const circle=label('Круг');
 assert.deepEqual(circle.children.map(o=>o.value),['','1','2']);
 assert.equal(walk(q.root).filter(node=>node.getAttribute('aria-label')==='Круг').length,1);
 circle.value='2';circle.emit('change');
 assert.equal(label('Сон / Sleep · 1 круг').parentElement.hidden,true);
 assert.equal(label('Тьма / Darkness · 2 круг').parentElement.hidden,false);
 const chosen=label('Огненные ладони / Burning Hands · 1 круг');
 assert.equal(chosen.parentElement.hidden,false);
 assert.equal(chosen.parentElement.children.at(-1).textContent,'Выбрано · вне поиска');
 type(fields()[0],'  HAND BURN ');
 assert.equal(label('Тьма / Darkness · 2 круг').parentElement.hidden,true);
 circle.value='1';circle.emit('change');
 type(fields()[1],'Нет такого');
 next();
 check(label('Остальные классовые эффекты сверены вручную'));
 const assertDraft=()=>{
  assert.equal(label('Круг').value,'1');
  assert.deepEqual(fields().map(node=>node.value),['  HAND BURN ','Нет такого']);
  assert.equal(label('Огненные ладони / Burning Hands · 1 круг').checked,true);
  assert.equal(label('Свет / Light · заговор').checked,true);
  const burning=label('Огненные ладони / Burning Hands · 1 круг').parentElement;
  assert.equal(burning.children.some(child=>child.className==='advancement-spell-search-note'),false);
  assert.equal(label('Свет / Light · заговор').parentElement.hidden,false);
  const note=label('Свет / Light · заговор').parentElement.children.at(-1);
  assert.equal(note.textContent,'Выбрано · вне поиска');
  assert.equal(note.hidden,false);
  const results=walk(q.root).filter(node=>node.className==='advancement-spell-results');
  assert.deepEqual(results.map(group=>group.children[0].textContent),['Найдено: 1','Найдено: 0']);
  assert.ok(results.every(group=>group.children[0].getAttribute('role')==='status'));
  assert.equal(label('Сон / Sleep · 1 круг').parentElement.hidden,true);
  assert.equal(label('Касание / Touch · заговор').parentElement.hidden,true);
 };
 await q.button('Проверить повышение').onclick();
 back();
 back();
 assertDraft();
 assert.equal(writes.length,0);
 next();
 await q.button('Проверить повышение').onclick();
 await q.button('Подтвердить повышение').onclick();
 assert.equal(writes.length,1);
 assert.deepEqual(JSON.parse(writes[0]).bookSelections,['book-fire']);
 assert.doesNotMatch(writes[0],/spellSearch|HAND BURN/);
 await q.button('Обновить план').onclick();
 next();
 assertDraft();
 const retained=label('Свет / Light · заговор');
 retained.focus();
 retained.checked=false;retained.emit('input');
 assert.equal(retained.parentElement.hidden,true);
 assert.equal(q.root.ownerDocument.activeElement,fields()[1]);
 back();
 back();
 await go('enter:wizard');
 assert.equal(label('Круг').value,'');
 assert.deepEqual(fields().map(node=>node.value),['','']);
 assert.equal(label('Огненные ладони / Burning Hands · 1 круг').checked,false);
 assert.equal(label('Касание / Touch · заговор').parentElement.hidden,false);
});

for(const classId of ['bard','druid'])test('entry review explains training without forcing choices: '+classId,async()=>{
 const q=editorFixture(),writes=[];
 const bard=classId==='bard';
 const info={...entryShape,multiclass:{...entryShape.multiclass,classes:[...entryShape.multiclass.classes,
  {slug:classId,name:{ru:bard?'Бард':'Друид'}}]}};
 const target={...plan,classId,classLevel:{before:0,after:1},entry:{prerequisites:[],warnings:[],
  training:{fixed:['light-armor'],notices:bard?[]:['druid-metal-armor-and-shields']},
  choiceOptions:bard?[{kind:'skill',ids:['arcana']},{kind:'instrument',ids:['lute']}]:[]}};
 q.mount(q.root,{info,transport:{multiclassPlan:async()=>({plan:target}),
  async sendMulticlass(body){writes.push(JSON.parse(body));}},onStep(){},onAccepted(){},isCurrent:()=>true});
 const has=text=>walk(q.root).some(node=>node.textContent.includes(text));
 const field=name=>walk(q.root).find(node=>node.getAttribute('aria-label')===name);
 const select=(name,id)=>{const input=field(name);input.value=id;input.emit('change');};
 const review=async()=>{
  q.button('Далее →').onclick();
  q.button('Далее →').onclick();
  const confirm=field('Остальные классовые эффекты сверены вручную');
  confirm.checked=true;confirm.emit('input');
  await q.button('Проверить повышение').onclick();
 };
 q.choose('enter:'+classId);
 q.button('Далее →').onclick();await tick();
 assert.equal(has('металлические щиты'),!bard);
 if(bard)select('Навык','arcana');
 await review();
 assert.ok(has('Владения при входе: Лёгкие доспехи.'));
 assert.equal(has('металлические щиты'),!bard);
 if(bard){
  assert.ok(has('Навык: Магия.'));
  assert.ok(has('Музыкальный инструмент: выбрать позже.'));
  for(let i=0;i<3;i++)q.button('Назад').onclick();
  assert.equal(field('Навык').value,'arcana');
  select('Музыкальный инструмент','lute');
  await review();
  assert.ok(has('Музыкальный инструмент: Лютня.'));
  assert.equal(has('Музыкальный инструмент: выбрать позже.'),false);
 }
 assert.deepEqual(writes,[]);
 await q.button('Подтвердить повышение').onclick();
 assert.deepEqual(writes.map(row=>row.selections),[bard?[{kind:'skill',id:'arcana'},{kind:'instrument',id:'lute'}]:[]]);
});

for(const agreed of [false,true])test('a new class keeps its optional agreement through all five steps: '+agreed,async()=>{
 const q=editorFixture(),visited=[],requests=[],writes=[];
 const entryPlan={...plan,classId:'wizard',classLevel:{before:0,after:1},
  entry:{prerequisites:[{classId:'wizard',alternatives:[[{ability:'int',minimum:13,score:10}]],state:'below-minimum'}],
   warnings:['class-prerequisite'],training:{fixed:[]},choiceOptions:[]}};
 q.mount(q.root,{info:entryShape,transport:{
  async multiclassPlan(revision,selection){requests.push({revision,selection});return {plan:entryPlan};},
  async sendMulticlass(body,kind){writes.push({body:JSON.parse(body),kind});return {};},
 },onStep:step=>visited.push(step),onAccepted(){},isCurrent:()=>true});
 assert.equal(q.button('Назад').disabled,true);
 q.choose('enter:wizard');
 q.button('Далее →').onclick();
 await tick();
 assert.deepEqual({...requests[0].selection},{kind:'enter',classId:'wizard'});
 const consent=walk(q.root).find(node=>node.getAttribute('aria-label')==='Согласовано с мастером (необязательно)');
 assert.equal(consent.checked,false);
 if(agreed){consent.checked=true;consent.emit('input');}
 assert.ok(walk(q.root).some(node=>node.textContent.includes('ниже требования')));
 q.button('Далее →').onclick();
 q.button('Далее →').onclick();
 let checkbox=walk(q.root).find(node=>node.getAttribute('aria-label')==='Остальные классовые эффекты сверены вручную');
 await q.button('Проверить повышение').onclick();
 assert.equal(visited.at(-1),'abilities');
 checkbox.checked=true;
 checkbox.emit('input');
 await q.button('Проверить повышение').onclick();
 assert.deepEqual(visited,['class','changes','spells','abilities','review']);
 assert.ok(walk(q.root).some(node=>node.textContent.includes('ниже требования')));
 assert.equal(walk(q.root).some(node=>node.textContent==='Вступление в класс согласовано с мастером.'),agreed);
 assert.deepEqual(writes,[]);
 await q.button('Подтвердить повышение').onclick();
 assert.equal(writes.length,1);
 assert.equal(writes[0].kind,'enter');
 assert.equal(writes[0].body.classId,'wizard');
 assert.equal(writes[0].body.agreedWithGm,agreed);
});

test('feat correction points to the search only while the result list is empty',async()=>{
 const q=editorFixture();
 const choice={...plan,featChoice:{},featOptions:[{id:'alert',name:{ru:'Бдительный',en:'Alert'},warnings:[]}]};
 q.mount(q.root,{info:entryShape,transport:{multiclassPlan:async()=>({plan:choice})},onStep(){},isCurrent:()=>true});
 await prepareReview(q);
 const field=label=>walk(q.root).find(node=>node.getAttribute('aria-label')===label);
 const mode=field('Что получить');
 mode.value='feat';mode.emit('change');
 const search=field('Поиск черты на русском или английском'),picker=field('Черта');
 for(const [text,expected] of [['xyzxyz',search],['Alert',picker],['нет совпадений',search],['',picker]]){
  search.value=text;search.emit('input');
  await q.button('Проверить повышение').onclick();
  assert.equal(q.root.ownerDocument.activeElement,expected);
  assert.equal(expected.getAttribute('aria-invalid'),'true');
  assert.equal(expected.getAttribute('aria-describedby'),'advancement-choice-problem');
  assert.equal(picker.value,'');
 }
});

test('feat search keeps the exact choice and its approval separate from a personal feat',async()=>{
 const q=editorFixture();
 const long='Посвящённый в боевое искусство';
 const choice={...plan,featChoice:{},featOptions:[
  {id:'fighting-initiate',name:{ru:long,en:'Fighting Initiate'},requirement:'Владение воинским оружием',warnings:[{}]},
  {id:'alert',name:{ru:'Бдительный',en:'Alert'},warnings:[]}
 ]};
 q.mount(q.root,{info:entryShape,transport:{multiclassPlan:async()=>({plan:choice})},onStep(){},isCurrent:()=>true});
 q.button('Далее →').onclick();await tick();
 q.button('Далее →').onclick();
 q.button('Далее →').onclick();
 const select=(label,value)=>{
  const field=walk(q.root).find(node=>node.getAttribute('aria-label')===label);
  field.value=value;
  field.emit('change');
 };
 const selected=()=>walk(q.root).find(node=>node.className==='advancement-selected-feat');
 const field=label=>walk(q.root).find(node=>node.getAttribute('aria-label')===label);
 const approval=()=>field('Согласовано с мастером (необязательно)');
 const fill=(label,value)=>{
  const input=field(label);
  input.value=value;
  input.emit('input');
 };
 const search=query=>fill('Поиск черты на русском или английском',query);
 const options=()=>field('Черта').children.map(option=>option.textContent);
 const agree=()=>{
  approval().checked=true;
  approval().emit('input');
 };
 select('Что получить','feat');
 search('  искусства боевого ');
 assert.deepEqual(options(),['Выбери черту…',long+' / Fighting Initiate']);
 search('initiate fighting');
 assert.deepEqual(options(),['Выбери черту…',long+' / Fighting Initiate']);
 const stablePicker=field('Черта'),stableApproval=approval();
 select('Черта','fighting-initiate');
 assert.equal(field('Черта'),stablePicker);
 assert.equal(approval(),stableApproval);
 assert.equal(selected().textContent,long);
 assert.ok(walk(q.root).some(node=>node.textContent==='Владение воинским оружием'));
 agree();
 search('совпадений нет');
 assert.deepEqual(options(),['Выбери черту…','Вне поиска · '+long+' / Fighting Initiate']);
 assert.equal(field('Черта').value,'fighting-initiate');
 assert.equal(approval().checked,true);
 q.button('Назад').onclick();
 q.button('Далее →').onclick();
 assert.equal(field('Поиск черты на русском или английском').value,'совпадений нет');
 assert.equal(selected().textContent,long);
 assert.equal(approval().checked,true);

 select('Что получить','manual-feat');
 assert.equal(approval().checked,false);
 fill('Название черты','Защитник ворот');
 agree();
 select('Что получить','feat');
 assert.equal(approval().checked,true);
 search('alert');
 select('Черта','alert');
 assert.equal(selected().textContent,'Бдительный');
 assert.equal(approval().checked,false);
 select('Что получить','manual-feat');
 assert.equal(approval().checked,true);
 fill('Название черты','Защитник башни');
 assert.equal(approval().checked,false);
});

for(const race of ['reopen','review'])test('an unavailable reviewed feat clears its agreement during '+race,async()=>{
 const q=editorFixture();
 const featPlan={...plan,featChoice:{},featOptions:[
  {id:'alert',name:{ru:'Бдительный',en:'Alert'},warnings:[]},
 ]};
 q.mount(q.root,{info:entryShape,transport:{multiclassPlan:async()=>({plan:featPlan})},onStep(){},isCurrent:()=>true});
 const next=()=>q.button('Далее →').onclick();
 const back=()=>q.button('Назад').onclick();
 const field=label=>walk(q.root).find(node=>node.getAttribute('aria-label')===label);
 const select=(label,value)=>{
  const control=field(label);
  control.value=value;
  control.emit('change');
 };
 next();await tick();
 next();next();
 select('Что получить','feat');
 select('Черта','alert');
 const approval=field('Согласовано с мастером (необязательно)');
 approval.checked=true;
 approval.emit('input');
 featPlan.featOptions=[];
 if(race==='reopen'){
  back();back();back();
  next();await tick();
  assert.match(q.root.children[0].textContent,/больше недоступна/);
  next();next();
 }else{
  const checked=field('Остальные классовые эффекты сверены вручную');
  checked.checked=true;
  checked.emit('input');
  await q.button('Проверить повышение').onclick();
  assert.match(q.root.children[0].textContent,/больше недоступна/);
  assert.equal(q.button('Подтвердить повышение'),undefined);
 }
 assert.equal(field('Что получить').value,'manual-feat');
 assert.equal(field('Согласовано с мастером (необязательно)').checked,false);
 assert.equal(field('Черта'),undefined);
});

test('a manual review refreshes the unselected catalogue without changing the manual approval',async()=>{
 const q=editorFixture(),writes=[];
 const available={...plan,featChoice:{},featOptions:[
  {id:'alert',name:{ru:'Бдительный',en:'Alert'},warnings:[]},
  {id:'fighting-initiate',name:{ru:'Посвящённый в боевое искусство',en:'Fighting Initiate'},warnings:[]},
 ]};
 let reads=0;
 q.mount(q.root,{info:entryShape,transport:{
  multiclassPlan:async()=>({plan:++reads===1?available:{...available,featOptions:available.featOptions.slice(1)}}),
  sendMulticlass:async body=>{writes.push(JSON.parse(body));return {};},
 },onStep(){},onAccepted(){},isCurrent:()=>true});
 const next=()=>q.button('Далее →').onclick();
 const back=()=>q.button('Назад').onclick();
 const field=label=>walk(q.root).find(node=>node.getAttribute('aria-label')===label);
 const input=(label,value,event)=>{
  const control=field(label);
  if(typeof value==='boolean')control.checked=value;
  else control.value=value;
  control.emit(event);
 };
 next();await tick();
 next();next();
 input('Что получить','feat','change');
 input('Черта','alert','change');
 input('Согласовано с мастером (необязательно)',true,'input');
 input('Что получить','manual-feat','change');
 input('Название черты','Хранитель моста','input');
 input('Согласовано с мастером (необязательно)',true,'input');
 input('Остальные классовые эффекты сверены вручную',true,'input');
 await q.button('Проверить повышение').onclick();
 back();
 input('Что получить','feat','change');
 assert.deepEqual(field('Черта').children.map(option=>option.value),['','fighting-initiate']);
 assert.equal(field('Согласовано с мастером (необязательно)').checked,false);
 input('Что получить','manual-feat','change');
 assert.equal(field('Название черты').value,'Хранитель моста');
 assert.equal(field('Согласовано с мастером (необязательно)').checked,true);
 await q.button('Проверить повышение').onclick();
 await q.button('Подтвердить повышение').onclick();
 assert.deepEqual(writes.map(write=>write.choice.feat),[{name:'Хранитель моста',agreedWithGm:true}]);
});

test('review renders the server totals without counting unknown preparation as zero',async()=>{
 const q=editorFixture(),writes=[];
 let requests=0;
 const confirmed={...plan,featChoice:{},spellChoices:{preparation:{before:{wizard:{limit:7}},after:{
  wizard:{limit:8,ordinaryPrepared:null,alwaysPrepared:null,overLimit:null},
 }}}};
 const reviewed={...confirmed,updatedAbilities:{con:16,wis:18},
  hitPoints:{fromLevel:8,retroactive:9,maximumDelta:17},
  spellChoices:{preparation:{before:{wizard:{limit:7},fighter:{limit:4}},after:{
   wizard:{limit:8,ordinaryPrepared:null,alwaysPrepared:null,overLimit:null},
   fighter:{limit:5,ordinaryPrepared:6,alwaysPrepared:1,overLimit:1},
  }}},
 };
 q.mount(q.root,{info:entryShape,transport:{
  async multiclassPlan(revision,selection,increases){
   requests++;
   return {plan:increases?reviewed:confirmed};
  },
  async sendMulticlass(body){writes.push(JSON.parse(body));return {};},
 },onStep(){},onAccepted(){},isCurrent:()=>true});
 const next=()=>q.button('Далее →').onclick();
 const back=()=>q.button('Назад').onclick();
 const input=(label,value,event)=>{
  const field=walk(q.root).find(node=>node.getAttribute('aria-label')===label);
  if(typeof value==='boolean')field.checked=value;
  else field.value=value;
  field.emit(event);
 };
 const text=()=>walk(q.root).map(node=>node.textContent).join('\n');
 next();await tick();
 next();
 assert.match(text(),/Волшебник · предел: 7 → 8\. Число подготовленных неизвестно/);
 assert.doesNotMatch(text(),/Подготовлено: 0/);
 next();
 input('Что получить','abilities','change');
 input('Телосложение','1','input');
 input('Мудрость','1','input');
 input('Остальные классовые эффекты сверены вручную',true,'input');
 await q.button('Проверить повышение').onclick();
 assert.match(text(),/Телосложение: 16 \(\+1\).*Мудрость: 18 \(\+1\)/s);
 assert.match(text(),/За новую ступень: \+8; за прежние уровни от Телосложения: \+9/);
 assert.match(text(),/Волшебник · предел: 7 → 8\. Число подготовленных неизвестно/);
 assert.match(text(),/Воин · предел: 4 → 5\. Подготовлено: 6 · всегда подготовлено: 1 · сверх предела: 1/);
 assert.equal(writes.length,0);
 back();
 assert.equal(walk(q.root).find(node=>node.getAttribute('aria-label')==='Мудрость').value,'1');
 assert.equal(requests,2);
 await q.button('Проверить повышение').onclick();
 await q.button('Подтвердить повышение').onclick();
 assert.equal(writes.length,1);
 assert.equal(writes[0].choice.increases.con,1);
 assert.equal(writes[0].choice.increases.wis,1);
});

test('manual hit point maximum keeps current hits and focuses the invalid field before continuing',async()=>{
 const q=editorFixture(),writes=[];
 const info={...entryShape,multiclass:{...entryShape.multiclass,hp:42,maxHp:62}};
 q.mount(q.root,{info,transport:{
  async multiclassPlan(){return {plan};},
  async sendMulticlass(body){writes.push(JSON.parse(body));return {};},
 },onStep(){},onAccepted(){},isCurrent:()=>true});
 const field=label=>walk(q.root).find(node=>node.getAttribute('aria-label')===label);
 q.button('Далее →').onclick();await tick();
 const method=field('Способ');
 method.value='manual';method.emit('change');
 const maximum=field('Новый максимум');
 assert.equal(maximum.min,'42');
 maximum.value='41';maximum.emit('input');
 q.button('Далее →').onclick();
 assert.equal(maximum.getAttribute('aria-invalid'),'true');
 assert.equal(q.root.ownerDocument.activeElement,maximum);
 const problem=walk(q.root).find(node=>node.id==='advancement-hit-points-problem');
 assert.match(problem.textContent,/меньше текущих хитов \(42\)/);
 for(const raw of ['','0','42.5','1000']){
  maximum.value=raw;maximum.emit('input');
  assert.equal(problem.hidden,true);
  assert.equal(maximum.getAttribute('aria-describedby'),'advancement-hit-points-help');
  q.button('Далее →').onclick();
  assert.equal(maximum.getAttribute('aria-describedby'),problem.id);
  assert.equal(q.root.ownerDocument.activeElement,maximum);
  assert.match(problem.textContent,/от 42 до 999/);
 }
 assert.equal(problem.hidden,false);
 assert.equal(writes.length,0);
 maximum.value='42';maximum.emit('input');
 assert.equal(maximum.getAttribute('aria-invalid'),null);
 q.button('Далее →').onclick();q.button('Далее →').onclick();
 const reviewed=field('Остальные классовые эффекты сверены вручную');
 reviewed.checked=true;reviewed.emit('input');
 await q.button('Проверить повышение').onclick();
 const text=walk(q.root).map(node=>node.textContent).join('\n');
 assert.match(text,/Максимум хитов: 62 → 42\. Текущие: 42/);
 await q.button('Подтвердить повышение').onclick();
 assert.deepEqual(writes.map(write=>write.hitPoints),[{kind:'manual',maximum:42}]);
});

test('projected maximum above the storage limit returns to hit points without losing choices',async()=>{
 const q=editorFixture(),writes=[];
 const info={...entryShape,multiclass:{...entryShape.multiclass,maxHp:999}};
 const available={...plan,featChoice:{}};
 q.mount(q.root,{info,transport:{
  async multiclassPlan(){return {plan:available};},
  async sendMulticlass(body){writes.push(JSON.parse(body));return {};},
 },onStep(){},onAccepted(){},isCurrent:()=>true});
 const field=label=>walk(q.root).find(node=>node.getAttribute('aria-label')===label);
 const next=()=>q.button('Далее →').onclick();
 next();await tick();next();next();
 const method=field('Что получить');method.value='abilities';method.emit('change');
 const intelligence=field('Интеллект');intelligence.value='2';intelligence.emit('input');
 const reviewed=field('Остальные классовые эффекты сверены вручную');
 reviewed.checked=true;reviewed.emit('input');
 await q.button('Проверить повышение').onclick();
 assert.ok(field('Способ'));
 assert.match(q.root.children[0].textContent,/Расчётный максимум выше 999/);
 assert.equal(q.button('Подтвердить повышение'),undefined);
 assert.equal(writes.length,0);
 const hitMethod=field('Способ');hitMethod.value='manual';hitMethod.emit('change');
 assert.equal(field('Новый максимум').value,'999');
 next();next();
 assert.equal(field('Интеллект').value,'2');
 await q.button('Проверить повышение').onclick();
 await q.button('Подтвердить повышение').onclick();
 assert.deepEqual(writes.map(write=>write.hitPoints),[{kind:'manual',maximum:999}]);
});
test('both spell steps show verified grant names, their origin, and the separate cantrip',async()=>{
 const q=editorFixture(),writes=[];
 const forecast={...plan,spellChoices:{
  grantedSpellNames:{'spell-growth':'Рост растений','spell-guidance':'Указание'},
  nativeSubclassSpells:{subclassId:'druid-land',grants:[{catalogId:'spell-growth'}],unavailable:[{catalogId:'unverified-spell'}]},
  nativeLandCantrip:{subclassId:'druid-land',grants:[{catalogId:'spell-guidance'}],unavailable:[]},
 }};
 q.mount(q.root,{info:entryShape,transport:{
  async multiclassPlan(){return {plan:forecast};},
  async sendMulticlass(body){writes.push(JSON.parse(body));return {};},
 },onStep(){},onAccepted(){},isCurrent:()=>true});
 const next=()=>q.button('Далее →').onclick();
 const checkGrants=()=>{
  const text=walk(q.root).map(node=>node.textContent).join('\n');
  assert.match(text,/Круг Земли · Всегда подготовлены\n\nРост растений/);
  assert.match(text,/Круг Земли · Дополнительный заговор\n\nУказание/);
  assert.match(text,/Требуют ручной сверки: 1/);
  assert.doesNotMatch(text,/unverified-spell/);
 };
 next();await tick();next();
 checkGrants();
 next();
 const reviewed=walk(q.root).find(node=>node.getAttribute('aria-label')==='Остальные классовые эффекты сверены вручную');
 reviewed.checked=true;reviewed.emit('input');
 await q.button('Проверить повышение').onclick();
 checkGrants();
 assert.equal(writes.length,0);
 await q.button('Подтвердить повышение').onclick();
 assert.equal(writes.length,1);
 assert.equal(Object.hasOwn(writes[0],'grantedSpellNames'),false);
});
test('a delayed subclass plan restores only the field that lost focus to the loading lock',async()=>{
 const q=editorFixture(),queries=[];
 const info={...entryShape,multiclass:{...entryShape.multiclass,
  rows:[{key:'druid-row',classId:'druid',confirmed:1,level:3}],
  classes:[{slug:'druid',name:{ru:'Друид'}}],
 }};
 const original={...plan,classId:'druid',classKey:'druid-row',classLevel:{before:3,after:4},
  nativeSubclass:{options:['druid-land'],currentId:null,warnings:[]},
 };
 const chosen={...original,nativeSubclass:{...original.nativeSubclass,land:{
  cantrips:[{id:'guidance',name:{ru:'Указание'}}],terrains:[],
 }}};
 const pending=[];
 q.mount(q.root,{info,transport:{
  async classes(){return info;},
  async multiclassPlan(revision,selection){
   queries.push(selection);
   if(queries.length===1)return {plan:original};
   return await new Promise((resolve,reject)=>pending.push({resolve,reject}));
  },
 },onStep(){},onAccepted(){},isCurrent:()=>true});
 const field=name=>walk(q.root).find(node=>node.getAttribute('aria-label')===name);
 const choose=(node,value)=>{node.focus();node.value=value;node.emit('change');};
 const document=q.root.ownerDocument;
 q.button('Далее →').onclick();await tick();
 const originalSubclass=field('Подкласс');
 choose(originalSubclass,'druid-land');
 document.body.focus();
 pending.shift().resolve({plan:chosen});await tick();
 assert.notEqual(field('Подкласс'),originalSubclass);
 assert.equal(document.activeElement,field('Подкласс'));

 const away=document.createElement('button');document.body.append(away);
 choose(field('Заговор Круга Земли'),'guidance');
 away.focus();
 pending.shift().resolve({plan:chosen});await tick();
 assert.equal(document.activeElement,away);
 assert.equal(field('Заговор Круга Земли').value,'guidance');

 const cantrip=field('Заговор Круга Земли');
 choose(cantrip,'');
 document.body.focus();
 pending.shift().reject(Error('Временный сбой'));
 await tick();
 assert.equal(document.activeElement,cantrip);
 assert.equal(cantrip.disabled,false);
 assert.match(q.root.children[0].textContent,/Временный сбой/);
 assert.match(q.root.children[0].textContent,/Нажми «Далее»/);
 const retry=q.button('Далее →');
 retry.focus();retry.onclick();
 assert.equal(field('Заговор Круга Земли').value,'');
 assert.equal(pending.length,1);
 away.focus();
 pending.shift().resolve({plan:chosen});await tick();
 assert.ok(field('Подкласс'));
 assert.equal(document.activeElement,away);
 choose(field('Заговор Круга Земли'),'guidance');
 away.focus();
 const live=q.root.children[0];
 pending.shift().reject(Object.assign(Error('Герой изменился'),{status:409}));
 await tick();
 assert.equal(q.root.children[0],live);
 assert.equal(live.textContent,'Герой изменился');
 assert.ok(q.button('Обновить план'));
 assert.equal(field('Подкласс'),undefined);
 assert.equal(document.activeElement,away);
 const refresh=q.button('Обновить план');
 refresh.focus();
 const reread=refresh.onclick();
 await tick();
 pending.shift().reject(Object.assign(Error('Сверь данные подкласса.'),{status:422}));
 await reread;
 assert.equal(walk(q.root).find(node=>node.id==='multiclass-recovery-description').textContent,'Сверь данные подкласса.');
 assert.equal(document.activeElement,refresh);
});

for(const initial of ['fixed','manual','edited'])test('after a conflict HP defaults follow the fresh sheet, retaining explicit input: '+initial,async()=>{
 const q=editorFixture(),writes=[];
 let reads=0;
 const info={...entryShape,multiclass:{...entryShape.multiclass,hp:12,maxHp:30}};
 let stale=false;
 q.mount(q.root,{info,onSheetStale(){stale=true;},transport:{
  async multiclassPlan(){
   if(++reads===2)throw Object.assign(Error('Лист обновлён'),{status:409});
   return {plan};
  },
  async classes(){return {...info,multiclass:{...info.multiclass,revision:2,maxHp:40}};},
  async sendMulticlass(body){writes.push(JSON.parse(body));return {};},
 },onStep(){},onAccepted(){},isCurrent:()=>true});
 const field=label=>walk(q.root).find(node=>node.getAttribute('aria-label')===label);
 const next=()=>q.button('Далее →').onclick();
 function chooseManual(){
  const method=field('Способ');
  method.value='manual';method.emit('change');
 }
 async function review(){
  next();next();
  const box=field('Остальные классовые эффекты сверены вручную');
  box.checked=true;box.emit('input');
  await q.button('Проверить повышение').onclick();
 }
 next();await tick();
 if(initial!=='fixed'){
  chooseManual();
  const input=field('Новый максимум');
  assert.equal(input.value,'30');
  if(initial==='edited'){input.value='45';input.emit('input');}
 }
 assert.equal(stale,false);
 await review();
 assert.equal(stale,true,'closing before refresh must also reload the sheet');
 await q.button('Обновить план').onclick();
 if(initial==='fixed')chooseManual();
 const expected=initial==='edited'?45:40;
 assert.equal(field('Новый максимум').value,String(expected));
 await review();
 assert.deepEqual(writes,[]);
 await q.button('Подтвердить повышение').onclick();
 assert.deepEqual(writes.map(write=>write.hitPoints),[{kind:'manual',maximum:expected}]);
});

test('switching hit point methods keeps independent inputs and commits only the visible choice',async()=>{
 const q=editorFixture(),writes=[],quotes=[];
 q.mount(q.root,{info:entryShape,transport:{
  async multiclassPlan(revision,selection,increases,roll){
   quotes.push(roll);
   return {plan:{...plan,hitDie:8}};
  },
  async sendMulticlass(body){writes.push(JSON.parse(body));return {};},
 },onStep(){},onAccepted(){},isCurrent:()=>true});
 const field=label=>walk(q.root).find(node=>node.getAttribute('aria-label')===label);
 const next=()=>q.button('Далее →').onclick();
 next();await tick();
 const method=field('Способ');
 const help=()=>walk(q.root).find(node=>node.id==='advancement-hit-points-help');
 const change=value=>{
  method.value=value;method.emit('change');
  assert.equal(method,field('Способ'));
  assert.equal(walk(q.root).find(node=>node.id==='advancement-hit-points-problem').hidden,true);
 };
 const fill=(label,value)=>{
  const input=field(label);
  assert.equal(input.getAttribute('aria-describedby'),help().id);
  input.value=value;input.emit('input');
 };
 assert.match(help().textContent,/Фиксированная прибавка: \+7/);
 const preview=()=>walk(q.root).find(node=>node.className==='advancement-hit-preview');
 assert.match(preview().textContent,/12 → 19\. Текущие: 8/);
 change('roll');
 assert.ok(preview().hidden);
 assert.equal(preview().textContent,'');
 assert.match(help().textContent,/без модификаторов/);
 fill('Результат броска','9');
 next();
 assert.equal(field('Результат броска').getAttribute('aria-invalid'),'true');
 change('manual');
 assert.equal(field('Новый максимум').value,'12');
 assert.match(help().textContent,/12/);
 assert.doesNotMatch(help().textContent,/\+7/);
 for(const invalid of ['','0','7','24.5','1000']){
  fill('Новый максимум',invalid);
  assert.ok(preview().hidden);
  assert.equal(preview().textContent,'');
 }
 fill('Новый максимум','24');
 assert.match(preview().textContent,/12 → 24\. Текущие: 8/);
 change('fixed');
 assert.match(preview().textContent,/12 → 19\. Текущие: 8/);
 assert.equal(field('Новый максимум'),undefined);
 change('roll');
 assert.equal(field('Результат броска').value,'9');
 change('manual');
 assert.equal(field('Новый максимум').value,'24');
 next();next();
 const reviewed=field('Остальные классовые эффекты сверены вручную');
 reviewed.checked=true;reviewed.emit('input');
 await q.button('Проверить повышение').onclick();
 assert.deepEqual(quotes,[undefined,null]);
 assert.deepEqual(writes,[]);
 assert.ok(walk(q.root).some(node=>node.textContent.includes('Максимум хитов: 12 → 24. Текущие: 8.')));
 assert.ok(walk(q.root).some(node=>node.textContent.includes('Максимум задан вручную.')));
 assert.ok(!walk(q.root).some(node=>node.textContent.includes('За новую ступень:')));
 await q.button('Подтвердить повышение').onclick();
 assert.deepEqual(writes.map(write=>write.hitPoints),[{kind:'manual',maximum:24}]);
});

test('the hit points step uses the quoted class die and forwards only a valid roll',async()=>{
 const q=editorFixture(),quotes=[],writes=[];
 q.mount(q.root,{info:entryShape,transport:{
  async multiclassPlan(revision,selection,increases,roll){
   quotes.push(roll);
   return {plan:{...plan,hitDie:8,...(roll?{hitPoints:{maximumDelta:10,fromLevel:10}}:{})}};
  },
  async sendMulticlass(body){writes.push(JSON.parse(body));return {};},
 },onStep(){},onAccepted(){},isCurrent:()=>true});
 const field=label=>walk(q.root).find(node=>node.getAttribute('aria-label')===label);
 const next=()=>q.button('Далее →').onclick();
 next();await tick();
 const method=field('Способ');
 method.value='roll';method.emit('change');
 const result=field('Результат броска');
 assert.equal(result.min,'1');
 assert.equal(result.max,'8');
 for(const invalid of ['0','9','2.5']){
  result.value=invalid;result.emit('input');
  next();
  assert.equal(result.getAttribute('aria-invalid'),'true');
  assert.equal(q.root.ownerDocument.activeElement,result);
  const problem=walk(q.root).find(node=>node.id==='advancement-hit-points-problem');
  assert.match(problem.textContent,/от 1 до 8/);
  assert.equal(result.getAttribute('aria-describedby'),problem.id);
 }
 assert.deepEqual(quotes,[undefined]);
 assert.equal(writes.length,0);
 result.value='8';result.emit('input');
 next();next();
 const reviewed=field('Остальные классовые эффекты сверены вручную');
 reviewed.checked=true;reviewed.emit('input');
 await q.button('Проверить повышение').onclick();
 assert.ok(walk(q.root).some(node=>node.textContent==='Результат броска к8: 8.'));
 assert.deepEqual(quotes,[undefined,8]);
 await q.button('Подтвердить повышение').onclick();
 assert.deepEqual(writes.map(write=>write.hitPoints),[{kind:'roll',value:8}]);
});
test('a refreshed plan removes vanished choices by group and preserves the unaffected spell draft',async()=>{
 const q=editorFixture(),writes=[];
 const spell=(catalogId,ru,level=1)=>({catalogId,level,name:{ru,en:ru}});
 const shared=spell('shared','Общая запись'),kept=spell('kept','Оставшаяся запись');
 const active=spell('active','Известное заклинание'),replacement=spell('replacement','Замена');
 const source={...active,sourceKey:'original-source'};
 const otherSource={...active,sourceKey:'other-source'};
 const initial={...plan,spellChoices:{
  bookOptions:{options:[shared,kept]},bookChoice:{count:2},
  learning:[{kind:'known-spells',count:1,options:[shared]}],
  replacement:{fromOptions:[source,otherSource],options:[replacement]},
 }};
 const fresh={...initial,spellChoices:{
  ...initial.spellChoices,bookOptions:{options:[kept]},
  replacement:{...initial.spellChoices.replacement,fromOptions:[otherSource]},
 }};
 let reads=0;
 q.mount(q.root,{info:entryShape,transport:{
  async multiclassPlan(){return {plan:++reads===1?initial:fresh};},
  async sendMulticlass(body){writes.push(JSON.parse(body));return {};},
 },onStep(){},onAccepted(){},isCurrent:()=>true});
 const field=label=>walk(q.root).find(node=>node.getAttribute('aria-label')===label);
 const update=(target,value,event='input')=>{
  if(typeof value==='boolean')target.checked=value;else target.value=value;
  target.emit(event);
 };
 const next=()=>q.button('Далее →').onclick();
 next();await tick();next();
 const sharedInputs=walk(q.root).filter(node=>node.getAttribute('aria-label')==='Общая запись / Общая запись · 1 круг');
 assert.equal(sharedInputs.length,2);
 for(const node of sharedInputs)update(node,true);
 update(field('Оставшаяся запись / Оставшаяся запись · 1 круг'),true);
 const searches=()=>walk(q.root).filter(node=>node.type==='search');
 update(searches()[0],'оставшаяся');
 update(field('Какое заменить'),JSON.stringify(['active','original-source']),'change');
 update(field('Какое изучить'),'replacement','change');
 next();
 update(field('Остальные классовые эффекты сверены вручную'),true);
 await q.button('Проверить повышение').onclick();
 assert.equal(q.button('Подтвердить повышение'),undefined);
 assert.match(q.root.children[0].textContent,/Варианты заклинаний изменились/);
 assert.equal(searches()[0].value,'оставшаяся');
 assert.equal(field('Оставшаяся запись / Оставшаяся запись · 1 круг').checked,true);
 assert.equal(field('Общая запись / Общая запись · 1 круг').checked,true);
 assert.equal(field('Какое заменить').value,'');
 assert.equal(field('Какое изучить'),undefined);
 assert.equal(writes.length,0);
 next();
 await q.button('Проверить повышение').onclick();
 await q.button('Подтвердить повышение').onclick();
 assert.equal(writes.length,1);
 assert.deepEqual(writes[0].bookSelections,['kept']);
 assert.deepEqual(writes[0].spellSelections,{'known-spells':['shared']});
 assert.equal(Object.hasOwn(writes[0],'spellReplacement'),false);
});
test('a removed group cannot leak an empty spell selections object into the command',async()=>{
 const q=editorFixture(),writes=[];
 const entry={id:'light',catalogId:'light',level:0,name:{ru:'Свет',en:'Light'}};
 const initial={...plan,spellChoices:{
  learning:[{kind:'cantrips',options:[entry],requiredSpellId:'missing',count:1,missing:1}],
 }};
 let talks=0;
 q.mount(q.root,{info:entryShape,transport:{
  async multiclassPlan(){return {plan:++talks===1?initial:{...plan,spellChoices:null}};},
  async sendMulticlass(body){writes.push(JSON.parse(body));return {};},
 },onStep(){},onAccepted(){},isCurrent:()=>true});
 const field=label=>walk(q.root).find(node=>node.getAttribute('aria-label')===label);
 const next=()=>q.button('Далее →').onclick();
 next();await tick();next();
 assert.ok(walk(q.root).some(node=>node.className==='advancement-spell-picker-status'&&node.children[0].textContent.startsWith('Выбрано 0')));
 const light=field('Свет / Light · заговор');
 light.checked=true;light.emit('input');
 light.checked=false;light.emit('input');
 next();
 const reviewed=field('Остальные классовые эффекты сверены вручную');
 reviewed.checked=true;reviewed.emit('input');
 await q.button('Проверить повышение').onclick();
 assert.match(q.root.children[0].textContent,/Варианты заклинаний изменились/);
 assert.equal(q.button('Подтвердить повышение'),undefined);
 assert.equal(writes.length,0);
 next();
 await q.button('Проверить повышение').onclick();
 await q.button('Подтвердить повышение').onclick();
 assert.equal(writes.length,1);
 assert.equal(Object.hasOwn(writes[0],'spellSelections'),false);
});
test('the class picker shows advisory requirements before a new class loads',async()=>{
 const q=editorFixture(),reads=[];
 const rows=[
  {classId:'fighter',state:'met',alternatives:[[{ability:'str',minimum:13,score:14}]]},
  {classId:'paladin',state:'below-minimum',alternatives:[[{ability:'str',minimum:13,score:14},{ability:'cha',minimum:13,score:10}]]},
 ];
 const info={...entryShape,multiclass:{...entryShape.multiclass,
  classes:[...entryShape.multiclass.classes,{slug:'paladin',name:{ru:'Паладин'}}],
  entryRequirements:{paladin:rows},
 }};
 q.mount(q.root,{info,transport:{
  async multiclassPlan(revision,selection){
   reads.push(selection);
   return {plan:{...plan,entry:{prerequisites:rows,warnings:[{classId:'paladin',code:'below-minimum'}],training:{fixed:[]}}}};
  },
 },onStep(){},onAccepted(){},isCurrent:()=>true});
 const notice=walk(q.root).find(node=>node.className==='advancement-entry-requirements');
 const grid=notice.parent.parent.children[0];
 assert.equal(grid.className,'advancement-class-grid');
 assert.equal(grid.getAttribute('role'),'radiogroup');
 assert.equal(notice.parent.parent.children[1],notice.parent);
 assert.equal(notice.textContent,'');
 assert.equal(notice.getAttribute('role'),'status');
 const measure=notice.parent.children.find(node=>node.className==='advancement-entry-notice-measure');
 assert.equal(measure.getAttribute('aria-hidden'),'true');
 const paladin=walk(q.root).find(node=>node.value==='enter:paladin');
 assert.match(paladin.getAttribute('aria-label'),/СИЛ 13 и ХАР 13 · ниже требования/);
 q.choose('enter:paladin');
 assert.equal(notice.parent.children.at(-1),notice);
 assert.match(notice.textContent,/Харизма 13 \(сейчас 10\).*Можно продолжить/);
 const jump=walk(q.root).find(node=>node.getAttribute('aria-label')==='Условия');
 jump.onclick();
 assert.equal(notice.ownerDocument.activeElement,notice);
 assert.equal(jump.getAttribute('aria-label'),'К классу');
 jump.onclick();
 assert.equal(paladin.ownerDocument.activeElement,paladin);
 q.choose('raise:review-fighter');
 assert.equal(notice.textContent,'');
 assert.equal(q.button('Назад').disabled,true);
 q.choose('enter:paladin');
 assert.equal(q.button('Далее →').disabled,false);
 assert.equal(reads.length,0);
 q.button('Далее →').onclick();await tick();
 assert.equal(reads[0].classId,'paladin');
 assert.ok(walk(q.root).some(node=>node.textContent.includes('Паладин · Сила 13')));
});
for(const initial of ['raise:review-fighter','enter:wizard'])test('returning to '+initial+' after another plan failed uses the checked class',async()=>{
 const q=editorFixture(),requests=[],errors=[];
 const other=initial==='enter:wizard'?'raise:review-fighter':'enter:wizard';
 q.mount(q.root,{info:entryShape,transport:{
  async multiclassPlan(revision,selection){
   requests.push(selection.kind+':'+(selection.classKey??selection.classId));
   if(requests.length===2)throw Object.assign(Error('Временный сбой'),{status:503});
   return {plan:selection.kind==='raise'?plan:{...plan,classId:'wizard',classLevel:{before:0,after:1}}};
  },
  sendMulticlass(){assert.fail('Class previews must not write');},
 },onStep(){},isCurrent:()=>true,onPlanError(message){errors.push(message);return ()=>{};}});
 const open=async key=>{q.choose(key);q.button('Далее →').onclick();await tick();};
 await open(initial);
 q.button('Назад').onclick();
 await open(other);
 assert.equal(errors.length,1);
 await open(initial);
 assert.deepEqual(requests,[initial,other,initial]);
});

test('loading the selected class keeps Next focused and a retryable error uses the dialog notice',async()=>{
 const q=editorFixture(),selections=[],notices=[],steps=[];
 let rejectFirst,finishRetry,cleared=0;
 const editor=q.mount(q.root,{info:entryShape,transport:{
  multiclassPlan(_revision,selection){
   selections.push(selection);
   return new Promise((resolve,reject)=>{if(selections.length===1)rejectFirst=reject;else finishRetry=resolve;});
  },
 },onStep(step){steps.push(step);},onAccepted(){assert.fail('Loading must not save');},isCurrent:()=>true,
 onPlanError(message){notices.push(message);return ()=>{cleared++;};}});
 const next=q.button('Далее →'),status=q.root.children[0];
 next.focus();
 next.onclick();
 assert.equal(next.disabled,false);
 assert.equal(next.getAttribute('aria-disabled'),'true');
 assert.equal(status.textContent,'');
 assert.equal(q.root.ownerDocument.activeElement,next);
 next.onclick();
 assert.equal(selections.length,1);
 rejectFirst(Object.assign(Error('План временно недоступен.'),{status:503}));
 await tick();
 assert.equal(q.button('Далее →'),next);
 assert.equal(next.getAttribute('aria-disabled'),null);
 assert.equal(q.root.ownerDocument.activeElement,next);
 assert.equal(notices.length,1);
 assert.match(notices[0],/План временно недоступен.*повторить/);
 next.onclick();
 assert.equal(cleared,1);
 assert.deepEqual(selections[0],selections[1]);
 finishRetry({plan});
 await tick();
 assert.equal(steps.at(-1),'changes');
 assert.equal(notices.length,1);
 editor.destroy();
});

test('closing during the class plan prevents a late error notice',async()=>{
 const q=editorFixture();
 let rejectRead;
 const editor=q.mount(q.root,{info:entryShape,transport:{
  multiclassPlan(){return new Promise((_resolve,reject)=>{rejectRead=reject;});},
 },onStep(){},onAccepted(){assert.fail('Loading must not save');},isCurrent:()=>true,
 onPlanError(){assert.fail('Closed form must not show a notice');}});
 q.button('Далее →').onclick();
 editor.destroy();
 rejectRead(Object.assign(Error('План временно недоступен.'),{status:503}));
 await tick();
});

test('switching to the ordinary wizard dismisses a previous multiclass plan error',async()=>{
 const q=editorFixture();
 let dismissed=0,ordinary=0;
 const info={...entryShape,multiclass:{...entryShape.multiclass,canRaise:false}};
 const editor=q.mount(q.root,{info,transport:{
  async multiclassPlan(){throw Object.assign(Error('План временно недоступен.'),{status:503});},
 },onStep(){},onAccepted(){assert.fail('Loading must not save');},isCurrent:()=>true,
 onPlanError(){return ()=>{dismissed++;};},
 onSingle(){ordinary++;editor.destroy();}});
 q.choose('enter:wizard');
 q.button('Далее →').onclick();
 await tick();
 assert.equal(dismissed,0);
 q.choose('raise:review-fighter');
 q.button('Далее →').onclick();
 assert.equal(ordinary,1);
 assert.equal(dismissed,1);
});

test('class intake moves focus to the edited row and clears only a removed starting class',async()=>{
 const q=editorFixture(),writes=[];
 const info={...entryShape,level:9,multiclass:{...entryShape.multiclass,rows:[],classes:[
  {slug:'artificer',name:{ru:'Изобретатель'}},{slug:'wizard',name:{ru:'Волшебник'}},{slug:'bard',name:{ru:'Бард'}},
 ]}};
 q.mount(q.root,{info,transport:{
  async sendMulticlass(body,kind){writes.push({body:JSON.parse(body),kind});return {};},
  async classes(){return info;},
 },onStep(){},onAccepted(){},isCurrent:()=>true});
 const fields=label=>walk(q.root).filter(node=>node.getAttribute('aria-label')===label);
 const field=label=>fields(label)[0];
 const choose=(control,value,event='change')=>{control.value=value;control.emit(event);};
 const owner=q.root.ownerDocument;
 choose(fields('Класс')[0],'artificer');
 choose(fields('Уровень')[0],'3','input');
 choose(fields('Класс')[1],'wizard');
 choose(fields('Уровень')[1],'5','input');
 const first=field('Первый класс, если известен');
 const available=()=>first.children.map(option=>option.value);
 assert.deepEqual(available(),['','artificer','wizard']);
 assert.equal(first.value,'');
 choose(first,'wizard');
 const original=fields('Класс')[0];
 q.button('Добавить строку').onclick();
 assert.equal(owner.activeElement,fields('Класс')[2]);
 assert.equal(fields('Класс')[0],original);
 assert.equal(first.value,'wizard');
 choose(fields('Класс')[2],'wizard');
 assert.deepEqual(available(),['','artificer','wizard']);
 choose(fields('Класс')[2],'bard');
 assert.deepEqual(available(),['','artificer','wizard','bard']);
 assert.equal(first.value,'wizard');
 choose(fields('Уровень')[2],'1','input');
 field('Убрать класс 2').onclick();
 assert.deepEqual(available(),['','artificer','bard']);
 const bard=fields('Класс')[1],level=fields('Уровень')[1];
 assert.equal(bard.value,'bard');
 assert.equal(owner.activeElement,bard);
 assert.equal(first.value,'');
 assert.equal(fields('Класс')[0],original);
 choose(bard,'artificer');
 let scrolledWithHint=false;
 bard.parentElement.scrollIntoView=()=>{scrolledWithHint=bard.parentElement.children.at(-1).id===bard.getAttribute('aria-describedby');};
 q.button('Подтвердить состав').onclick();
 assert.ok(scrolledWithHint);
 assert.equal(owner.activeElement,bard);
 assert.equal(bard.getAttribute('aria-invalid'),'true');
 assert.match(bard.parentElement.children.at(-1).textContent,/Изобретатель уже указан/);
 choose(original,'wizard');
 assert.equal(bard.getAttribute('aria-invalid'),null);
 assert.equal(bard.getAttribute('aria-describedby'),null);
 assert.equal(bard.parentElement.children.at(-1),bard);
 choose(bard,'bard');
 choose(original,'artificer');
 assert.equal(bard.getAttribute('aria-invalid'),null);
 choose(level,'0','input');
 q.button('Подтвердить состав').onclick();
 assert.equal(owner.activeElement,level);
 assert.equal(level.getAttribute('aria-invalid'),'true');
 const error=level.parentElement.children.at(-1);
 assert.equal(level.getAttribute('aria-describedby'),error.id);
 assert.match(error.textContent,/от 1 до 20/);
 assert.equal(writes.length,0);
 choose(level,'6','input');
 assert.equal(level.getAttribute('aria-describedby'),null);
 assert.equal(error.parent,null);
 choose(first,'bard');
 await q.button('Подтвердить состав').onclick();
 assert.equal(writes.length,1);
 assert.equal(writes[0].kind,'confirm');
 assert.deepEqual(writes[0].body.classes,[{classId:'artificer',level:3},{classId:'bard',level:6}]);
 assert.equal(writes[0].body.firstClassId,'bard');
});
test('unrepresentable manual totals explain the range before asking for levels',()=>{
 for(const level of [1,41]){
  const q=editorFixture();
  const rows=[...entryShape.multiclass.rows,{key:'w',classId:'wizard',level:6,confirmed:1}];
  const info={...entryShape,level,multiclass:{...entryShape.multiclass,rows,requiresLevelReview:true}};
  let manual=0;
  q.mount(q.root,{info,transport:{},onStep(){},onManual(){manual++;},isCurrent:()=>true});
  assert.ok(walk(q.root).some(node=>node.textContent?.includes('от 2 до 40')));
  assert.equal(q.button('Подтвердить уровни'),undefined);
  q.button('Изменить уровни вручную').onclick();
  assert.equal(manual,1);
 }
});
test('manual total correction retains first class, confirms only once and resumes at the corrected level',async()=>{
 const q=editorFixture(),writes=[],levels=[];
 const rows=[{key:'w',classId:'wizard',level:6,confirmed:1},{key:'f',classId:'fighter',level:3,confirmed:1}];
 const info={...entryShape,level:10,multiclass:{...entryShape.multiclass,rows,firstClassKey:'f',
  classLabel:'Воин 3 / Волшебник 7',requiresLevelReview:true}};
 const fresh={...info,multiclass:{...info.multiclass,requiresLevelReview:false,revision:2,rows:[{...rows[0],level:7},rows[1]]}};
 q.mount(q.root,{info,transport:{
  sendMulticlass:async(body,kind)=>{writes.push({body:JSON.parse(body),kind});return {};},
  classes:async()=>fresh,
 },onStep:(_,level)=>levels.push(level),onAccepted(){},isCurrent:()=>true});
 const fields=label=>walk(q.root).filter(n=>n.getAttribute('aria-label')===label);
 assert.equal(levels.at(-1),null);
 assert.equal(fields('Класс').length,0);
 assert.equal(q.button('Добавить строку'),undefined);
 assert.equal(q.button('Убрать строку'),undefined);
 const save=q.button('Подтвердить уровни');
 save.onclick();
 assert.equal(writes.length,0);
 const wizard=fields('Уровень')[0];
 const sum=q.root.ownerDocument.activeElement;
 assert.match(sum.textContent,/Сумма уровней: 9 из 10/);
 assert.equal(sum.hidden,false);
 assert.equal(wizard.value,'6');
 wizard.focus();
 wizard.value='8';wizard.emit('input');
 assert.match(sum.textContent,/11 из 10/);
 assert.equal(q.root.ownerDocument.activeElement,wizard);
 wizard.value='7';wizard.emit('input');
 assert.equal(sum.hidden,true);
 assert.equal(sum.textContent,'');
 assert.equal(writes.length,0);
 save.onclick();save.onclick();await tick();
 assert.equal(writes.length,1);
 assert.equal(writes[0].kind,'confirm');
 assert.equal(writes[0].body.firstClassId,'fighter');
 assert.deepEqual(writes[0].body.classes,[{classId:'wizard',level:7},{classId:'fighter',level:3}]);
 assert.equal(levels.at(-1),10);
 assert.ok(q.button('Далее →'));
});
test('renumbering an incomplete class row keeps the same field error visible',()=>{
 const q=editorFixture();
 const info={...entryShape,multiclass:{...entryShape.multiclass,rows:[],classes:[
  ...entryShape.multiclass.classes,{slug:'bard',name:{ru:'Бард'}},
 ]}};
 q.mount(q.root,{info,transport:{sendMulticlass(){assert.fail('Incomplete composition must not send');}},
  onStep(){},onAccepted(){},isCurrent:()=>true});
 const fields=label=>walk(q.root).filter(node=>node.getAttribute('aria-label')===label);
 const pickers=fields('Класс');
 pickers[0].value='fighter';pickers[0].emit('change');
 fields('Уровень')[0].value='1';fields('Уровень')[0].emit('input');
 pickers[1].value='wizard';pickers[1].emit('change');
 fields('Уровень')[1].value='1';fields('Уровень')[1].emit('input');
 q.button('Добавить строку').onclick();
 q.button('Подтвердить состав').onclick();
 const missing=fields('Класс')[2];
 assert.equal(missing.getAttribute('aria-invalid'),'true');
 assert.match(missing.parentElement.children.at(-1).textContent,/в строке 3/);
 const first=fields('Первый класс, если известен')[0];
 first.value='fighter';first.emit('change');
 fields('Убрать класс 1')[0].onclick();
 assert.equal(fields('Класс')[1],missing);
 assert.equal(missing.getAttribute('aria-invalid'),'true');
 assert.match(missing.parentElement.children.at(-1).textContent,/в строке 2/);
 assert.equal(q.root.ownerDocument.activeElement,pickers[1]);
});
for(const conflict of [false,true])test('the final step keeps the class circle, book, learning groups and chosen replacement visible, conflict: '+conflict,async()=>{
 const q=editorFixture(),writes=[];
 const row=(catalogId,ru,level=1)=>({catalogId,level,name:{ru,en:ru}});
 const book=row('book','Запись книги'),cantrip=row('cantrip','Заговор света',0);
 const known=row('known','Новое известное'),old={...row('old','Старое известное'),sourceKey:'own-source'};
 const replacement=row('replacement','Новое взамен');
 const forecast={...plan,classId:'wizard',
  spellcasting:{before:{classCircles:{wizard:3},shared:{slots:[4,3,3,2]}},after:{classCircles:{wizard:4},shared:{slots:[4,3,3,3,1]}}},
  spellChoices:{
   bookOptions:{options:[book]},bookChoice:{count:1},
   learning:[{kind:'cantrips',count:1,options:[cantrip]},{kind:'known-spells',count:1,options:[known]}],
   replacement:{fromOptions:[old],options:[replacement]},
  },
 };
 q.mount(q.root,{info:entryShape,transport:{
  async multiclassPlan(){return {plan:forecast};},
  async classes(){return {...entryShape,level:3,multiclass:{...entryShape.multiclass,revision:2,
   rows:entryShape.multiclass.rows.map(row=>({...row,level:3}))}};},
  async sendMulticlass(body){
   writes.push(JSON.parse(body));
   if(conflict)throw Object.assign(Error('Лист обновлён'),{status:409,notApplied:true});
   return {};
  },
 },onStep(){},onAccepted(){},isCurrent:()=>true});
 const field=label=>walk(q.root).find(node=>node.getAttribute('aria-label')===label);
 const text=()=>walk(q.root).map(node=>node.textContent).join('\n');
 const toggle=label=>{const control=field(label);control.checked=true;control.emit('input');};
 const select=(label,value)=>{const control=field(label);control.value=value;control.emit('change');};
 const next=()=>q.button('Далее →').onclick();
 next();await tick();next();
 assert.match(text(),/Волшебник · собственный круг: 4/);
 assert.deepEqual(slotRows(q),[['1','4','4'],['2','3','3'],['3','3','3'],['4','2','3'],['5','0','1']]);
 assert.match(text(),/выше 4-го круга.*не открывают новые круги/);
 assert.match(text(),/Ручные счётчики ячеек и их остатки сохранятся/);
 toggle('Запись книги / Запись книги · 1 круг');
 toggle('Заговор света / Заговор света · заговор');
 toggle('Новое известное / Новое известное · 1 круг');
 select('Какое заменить',JSON.stringify(['old','own-source']));
 select('Какое изучить','replacement');
 next();
 toggle('Остальные классовые эффекты сверены вручную');
 await q.button('Проверить повышение').onclick();
 assert.match(text(),/Записи в книгу\n\nЗапись книги/);
 assert.match(text(),/Заговоры\n\nЗаговор света/);
 assert.match(text(),/Известные заклинания\n\nНовое известное/);
 assert.match(text(),/Замена известного заклинания\n«Старое известное» → «Новое взамен»/);
 assert.equal(writes.length,0);
 await q.button('Подтвердить повышение').onclick();
 assert.equal(writes.length,1);
 assert.deepEqual(writes[0].bookSelections,['book']);
 assert.deepEqual(writes[0].spellSelections,{cantrips:['cantrip'],'known-spells':['known']});
 assert.deepEqual(writes[0].spellReplacement,{catalogId:'old',sourceKey:'own-source',newCatalogId:'replacement'});
 if(conflict){
  await q.button('Обновить план').onclick();
  assert.match(text(),/Сверь во вкладке «Магия».*Запись книги, Заговор света, Новое известное, «Старое известное» → «Новое взамен»/);
  assert.doesNotMatch(text(),/own-source/);
  assert.equal(q.button('Далее →').disabled,true);
  assert.equal(writes.length,1);
 }
});
function slotRows(q){
 const body=walk(q.root).find(node=>node.tagName==='tbody');
 return body?.children.map(row=>row.children.map(cell=>cell.children[0]?.textContent??cell.textContent))??[];
}
test('slot preview keeps unknown starting limits, pact slots and shared slots separate',async()=>{
 for(const before of [null,{shared:{slots:[2]},pact:{count:1,circle:1}},{shared:{slots:[]},pact:{count:2,circle:2}}]){
  const q=editorFixture();
  const after={shared:{slots:[]},pact:{count:2,circle:2}};
  if(!before)after.shared.slots=[2];
  const forecast={...plan,spellcasting:{before,after}};
  q.mount(q.root,{info:entryShape,transport:{
   async multiclassPlan(){return {plan:forecast};},
  },onStep(){},onAccepted(){},isCurrent:()=>true});
  q.button('Далее →').onclick();await tick();q.button('Далее →').onclick();
  assert.deepEqual(slotRows(q),!before?[['1','неизвестно','2']]:before.shared.slots.length?[['1','2','0']]:[]);
  const pact=walk(q.root).find(node=>node.textContent?.startsWith('Магия договора:'));
  assert.equal(pact.textContent,'Магия договора: '+(!before?'неизвестно → ':before.pact.count===1?'1 яч. 1 круга → ':'')+'2 яч. 2 круга.');
 }
});
test('unconfirmed multiclass spellcasting leaves optional advancement available through the final step',async()=>{
 const q=editorFixture(),writes=[];
 const forecast={...plan,spellcasting:{
  before:{shared:{slots:[4,2,0,0,0,0,0,0,0]},classCircles:{wizard:2},pact:null},
  after:null,
 }};
 q.mount(q.root,{info:entryShape,transport:{
  async multiclassPlan(){return {plan:forecast};},
  async sendMulticlass(body){writes.push(JSON.parse(body));return {};},
 },onStep(){},onAccepted(){},isCurrent:()=>true});
 const next=()=>q.button('Далее →').onclick();
 const check=()=>{
  const text=walk(q.root).map(node=>node.textContent).join('\n');
  assert.deepEqual(slotRows(q),[['1','4','неизвестно'],['2','2','неизвестно']]);
  assert.doesNotMatch(text,/Магия договора:|собственный круг|усилить подходящие|максимумы ячеек/);
 };
 next();await tick();next();
 check();next();
 const reviewed=walk(q.root).find(node=>node.getAttribute('aria-label')==='Остальные классовые эффекты сверены вручную');
 reviewed.checked=true;reviewed.emit('input');
 await q.button('Проверить повышение').onclick();
 check();
 assert.equal(writes.length,0);
 await q.button('Подтвердить повышение').onclick();
 assert.equal(writes.length,1);
 assert.equal(Object.hasOwn(writes[0],'subclassId'),false);
});
test('the player sees class learning count deviations and can confirm them',async()=>{
 const q=editorFixture(),writes=[];
 const row=(catalogId,ru)=>({catalogId,level:1,name:{ru,en:ru}});
 const forecast={...plan,spellChoices:{learning:[
  {kind:'known-spells',count:1,options:[row('first','Первое'),row('second','Второе')]},
 ]}};
 q.mount(q.root,{info:entryShape,transport:{
  async multiclassPlan(){return {plan:forecast};},
  async sendMulticlass(body){writes.push(JSON.parse(body));return {};},
 },onStep(){},onAccepted(){},isCurrent:()=>true});
 const next=()=>q.button('Далее →').onclick();
 const toggle=label=>{
  const control=walk(q.root).find(node=>node.getAttribute('aria-label')===label);
  control.checked=true;control.emit('input');
 };
 const visible=()=>walk(q.root).map(node=>node.textContent).join('\n');
 next();await tick();next();
 const picker=walk(q.root).find(node=>node.className==='advancement-spell-picker-status');
 const warning=picker.children[1];
 assert.equal(warning.textContent,'Меньше обычного на 1.');
 toggle('Первое / Первое · 1 круг');
 assert.doesNotMatch(visible(),/Больше обычного|Меньше обычного/);
 toggle('Второе / Второе · 1 круг');
 assert.equal(picker.children[1],warning);
 assert.equal(warning.textContent,'Больше обычного на 1.');
 next();
 toggle('Остальные классовые эффекты сверены вручную');
 await q.button('Проверить повышение').onclick();
 assert.match(visible(),/Известные заклинания\nВыбрано 2 · обычно 1\. Больше обычного на 1\./);
 assert.equal(writes.length,0);
 await q.button('Подтвердить повышение').onclick();
 assert.equal(writes.length,1);
 assert.deepEqual(writes[0].spellSelections,{'known-spells':['first','second']});
});

test('a verified composition can retry its class read twice without another save',async()=>{
 const q=editorFixture(),writes=[],revealed=[];
 const incoming={...entryShape,sheetClass:{slug:'fighter'},multiclass:{...entryShape.multiclass,rows:[]}};
 const fresh={...entryShape,multiclass:{...entryShape.multiclass,revision:2}};
 let reads=0,resolveRead;
 const failedRead=()=>Object.assign(Error('Список классов временно недоступен.'),{status:503});
 const editor=q.mount(q.root,{info:incoming,transport:{
  classes:async()=>{
   reads++;
   if(reads===1)throw failedRead();
   if(reads===2)return new Promise((_,reject)=>{resolveRead=()=>reject(failedRead());});
   return fresh;
  },
  sendMulticlass:async(body,kind)=>{writes.push({body:JSON.parse(body),kind});return {};},
 },onStep(){},onStepFocus(){revealed.push(q.root.ownerDocument.activeElement.textContent);},onAccepted(){},isCurrent:()=>true});
 const save=q.button('Подтвердить состав');
 save.focus();
 save.onclick();
 await tick();
 const retry=q.button('Перечитать классы');
 assert.equal(q.root.ownerDocument.activeElement,retry);
 assert.equal(q.button('Подтвердить состав'),undefined);
 assert.equal(editor.writeUnconfirmed,false);
 const pendingRead=retry.onclick();
 assert.equal(retry.disabled,false);
 assert.equal(retry.getAttribute('aria-disabled'),'true');
 assert.equal(retry.getAttribute('data-advancement-waiting'),'Загружаю…');
 assert.equal(q.root.ownerDocument.activeElement,retry);
 await retry.onclick();
 assert.equal(reads,2);
 resolveRead();
 await pendingRead;
 assert.equal(retry.getAttribute('aria-disabled'),null);
 assert.equal(retry.getAttribute('data-advancement-waiting'),null);
 assert.equal(q.button('Перечитать классы'),retry);
 assert.equal(q.root.ownerDocument.activeElement,retry);
 assert.equal(retry.disabled,false);
 await retry.onclick();
 assert.deepEqual(revealed,['Сверка классов персонажа','В каком классе получить уровень?']);
 assert.equal(reads,3);
 assert.equal(writes.length,1);
 assert.equal(writes[0].kind,'confirm');
 assert.deepEqual(writes[0].body.classes,[{classId:'fighter',level:2}]);
 assert.ok(walk(q.root).some(node=>node.type==='radio'&&node.value==='raise:review-fighter'));
});

test('review failure appears immediately before the button and edit clears it',async()=>{
 const q=editorFixture(),writes=[];
 let reads=0,failRead;
 q.mount(q.root,{info:entryShape,transport:{
  multiclassPlan:async()=>{
   if(++reads===2)return new Promise((_,reject)=>{failRead=()=>reject(Object.assign(Error('Проверка итога временно недоступна.'),{status:503}));});
   return {plan};
  },
  sendMulticlass:async(body)=>{writes.push(body);return {};},
 },onStep(){},onAccepted(){},isCurrent:()=>true});
 q.choose('raise:review-fighter');
 q.button('Далее →').onclick();await tick();
 q.button('Далее →').onclick();q.button('Далее →').onclick();
 const button=q.button('Проверить повышение');
 button.focus();
 await button.onclick();
 const problem=walk(q.root).find(node=>node.className==='advancement-action-error');
 const checkbox=walk(q.root).find(node=>node.getAttribute('aria-label')==='Остальные классовые эффекты сверены вручную');
 assert.equal(problem.textContent,'Отметь, что остальные эффекты сверены вручную.');
 assert.equal(q.root.ownerDocument.activeElement,checkbox);
 assert.equal(checkbox.getAttribute('aria-invalid'),'true');
 assert.ok(problem.id);
 assert.equal(checkbox.getAttribute('aria-describedby'),problem.id);
 assert.equal(reads,1);
 assert.equal(writes.length,0);
 assert.equal(problem.parent.children.at(-2),problem);
 assert.equal(problem.parent.children.at(-1),button.parent);
 checkbox.checked=true;checkbox.emit('input');
 assert.equal(problem.hidden,true);
 assert.equal(checkbox.getAttribute('aria-invalid'),null);
 assert.equal(checkbox.getAttribute('aria-describedby'),null);
 button.focus();
 const pending=button.onclick();
 const dialogClose=q.root.ownerDocument.createElement('button');
 dialogClose.focus();failRead();
 await pending;
 assert.equal(problem.hidden,false);
 assert.equal(problem.textContent,'Проверка итога временно недоступна.');
 assert.equal(q.root.ownerDocument.activeElement,dialogClose);
 assert.equal(writes.length,0);
 await button.onclick();
 await q.button('Подтвердить повышение').onclick();
 assert.equal(writes.length,1);
});
for(const failure of [false,true]){
 test('a late '+(failure?'conflict':'review')+' does not take focus outside the wizard body',async()=>{
  const q=editorFixture();
  let reads=0,deliver;
  q.mount(q.root,{info:entryShape,transport:{
   multiclassPlan:async()=>{
    if(++reads===1)return {plan};
    return new Promise((resolve,reject)=>{deliver=()=>failure
     ?reject(Object.assign(Error('Лист обновился'),{status:409})):resolve({plan});});
   },
  },onStep(){},onAccepted(){},isCurrent:()=>true});
  q.choose('raise:review-fighter');
  q.button('Далее →').onclick();await tick();
  q.button('Далее →').onclick();q.button('Далее →').onclick();
  const checkbox=walk(q.root).find(node=>node.getAttribute('aria-label')==='Остальные классовые эффекты сверены вручную');
  checkbox.checked=true;checkbox.emit('input');
  const button=q.button('Проверить повышение');
  button.focus();
  const request=button.onclick();
  const outside=q.root.ownerDocument.createElement('button');
  outside.focus();
  deliver();await request;
  assert.equal(q.root.ownerDocument.activeElement,outside);
  assert.ok(q.button(failure?'Обновить план':'Подтвердить повышение'));
 });
}

test('replacement search retains each selected source, resets dependent choices and keeps filters out of the command',async()=>{
 const q=editorFixture(),writes=[];
 const spell=(catalogId,ru,en)=>({catalogId,level:1,name:{ru,en}});
 const a={...spell('berries','Чудо-ягоды','Goodberry'),sourceKey:'ranger-berries'};
 const b={...spell('heal','Лечение ран','Cure Wounds'),sourceKey:'ranger-heal'};
 const fog=spell('fog','Туманное облако','Fog Cloud'),jump=spell('jump','Прыжок','Jump');
 const forecast={...plan,spellChoices:{replacement:{fromOptions:[a,b],options:[fog,jump]}}};
 q.mount(q.root,{info:entryShape,transport:{
  async multiclassPlan(){return {plan:forecast};},
  async sendMulticlass(body){writes.push(JSON.parse(body));return {};},
 },onStep(){},onAccepted(){},isCurrent:()=>true});
 const field=label=>walk(q.root).find(node=>node.getAttribute('aria-label')===label);
 const update=(label,value)=>{
  const node=field(label);
  node.value=value;node.emit(node.type==='search'?'input':'change');
 };
 const from='Какое заменить',to='Какое изучить',old='Поиск среди известных',query='Поиск нового заклинания';
 const identity=row=>JSON.stringify([row.catalogId,row.sourceKey]);
 const next=()=>q.button('Далее →').onclick();
 next();await tick();next();
 assert.equal(field(query),undefined);
 update(old,'BERRY');assert.deepEqual(field(from).children.map(row=>row.value),['',identity(a)]);
 update(from,identity(a));update(query,'cloud fog');
 assert.deepEqual(field(to).children.map(row=>row.value),['','fog']);
 update(to,'fog');
 update(query,'прыж');update(old,'лечение');
 assert.equal(field(from).value,identity(a));
 assert.equal(field(to).value,'fog');
 assert.match(field(to).children[1].textContent,/Вне поиска.*Туманное облако/);
 update(from,identity(b));
 assert.equal(field(query).value,'');
 assert.equal(field(to).value,'');
 update(to,'jump');update(query,'несуществующее');
 next();q.button('Назад').onclick();
 assert.equal(field(old).value,'лечение');
 assert.equal(field(query).value,'несуществующее');
 assert.equal(field(to).value,'jump');
 assert.equal(writes.length,0);
 next();
 const review=field('Остальные классовые эффекты сверены вручную');
 review.checked=true;review.emit('input');
 await q.button('Проверить повышение').onclick();
 await q.button('Подтвердить повышение').onclick();
 assert.equal(writes.length,1);
 assert.deepEqual(writes[0].spellReplacement,{catalogId:'heal',sourceKey:'ranger-heal',newCatalogId:'jump'});
 assert.doesNotMatch(JSON.stringify(writes[0]),/несуществующее|лечение|spellSearch/);
});

test('incomplete replacement focuses the new spell without replacing unrelated pickers',async()=>{
 const q=editorFixture(),writes=[];
 const known={catalogId:'known',level:1,name:{ru:'Новое изучение',en:'New study'}};
 const old={catalogId:'old',sourceKey:'bard-source',level:1,name:{ru:'Прежнее',en:'Old'}};
 const replacement={catalogId:'replacement',level:1,name:{ru:'Замена',en:'Replacement'}};
 const cantrip={catalogId:'trick',level:0,name:{ru:'Свет',en:'Light'}};
 const forecast={...plan,spellChoices:{
  learning:[{kind:'known-spells',count:1,options:[known]}],
  replacement:{fromOptions:[old],options:[replacement,cantrip,known]},
 }};
 q.mount(q.root,{info:entryShape,transport:{
  async multiclassPlan(){return {plan:forecast};},
  async sendMulticlass(body){writes.push(JSON.parse(body));return {};},
 },onStep(){},onAccepted(){},isCurrent:()=>true});
 const field=label=>walk(q.root).find(node=>node.getAttribute('aria-label')===label);
 const select=(control,value)=>{control.value=value;control.emit('change');};
 const pick=control=>{control.checked=true;control.emit('input');};
 const next=()=>q.button('Далее →').onclick();
 next();await tick();next();
 const search=field('Найти заклинание');
 search.value='study new';search.emit('input');
 const learned=field('Новое изучение / New study · 1 круг');
 pick(learned);
 const origin=field('Какое заменить');
 select(origin,JSON.stringify(['old','bard-source']));
 assert.equal(field('Поиск среди известных'),undefined);
 assert.equal(field('Какое заменить'),origin);
 assert.equal(field('Найти заклинание'),search);
 assert.equal(field('Новое изучение / New study · 1 круг'),learned);
 const destination=field('Какое изучить');
 next();
 const alert=walk(q.root).find(node=>node.id==='advancement-replacement-problem');
 assert.equal(q.root.ownerDocument.activeElement,destination);
 assert.equal(destination.getAttribute('aria-invalid'),'true');
 assert.equal(destination.getAttribute('aria-describedby'),alert.id);
 assert.equal(alert.hidden,false);
 assert.equal(alert.textContent,'Выбери замену.');
 select(destination,'known');
 assert.equal(alert.hidden,true);
 next();
 assert.equal(alert.textContent,'Уже выбрано выше.');
 assert.equal(q.root.ownerDocument.activeElement,destination);
 assert.equal(learned.checked,true);
 learned.checked=false;learned.emit('input');
 assert.equal(alert.hidden,true);
 assert.equal(destination.getAttribute('aria-invalid'),null);
 assert.equal(destination.value,'known');
 assert.equal(search.value,'study new');
 pick(learned);
 next();
 assert.equal(alert.hidden,false);
 assert.equal(writes.length,0);
 select(destination,'replacement');
 assert.equal(destination.getAttribute('aria-invalid'),null);
 assert.equal(alert.hidden,true);
 const feedback=walk(q.root).find(node=>node.className==='advancement-replacement-feedback');
 assert.equal(feedback.children[0].textContent,'«Прежнее» → «Замена · 1 круг»');
 select(destination,'trick');
 assert.equal(feedback.children[0].textContent,'«Прежнее» → «Свет · заговор»');
 select(origin,'');
 assert.equal(feedback.hidden,true);
 assert.equal(feedback.children[0].textContent,'');
 assert.equal(field('Какое изучить'),undefined);
 assert.equal(learned.checked,true);
 next();
 pick(field('Остальные классовые эффекты сверены вручную'));
 await q.button('Проверить повышение').onclick();
 await q.button('Подтвердить повышение').onclick();
 assert.equal(writes.length,1);
 assert.deepEqual(writes[0].spellSelections,{'known-spells':['known']});
 assert.equal(Object.hasOwn(writes[0],'spellReplacement'),false);
});
test('supported combat effects carry the same server values into the final review',async()=>{
 const q=editorFixture(),writes=[];
 const features={
  before:{attackAction:{standard:{extraAttackLimit:1}},channelDivinity:{maximum:1}},
  after:{attackAction:{standard:{extraAttackLimit:2}},channelDivinity:{maximum:2}},
 };
 q.mount(q.root,{info:entryShape,transport:{
  multiclassPlan:async()=>({plan:{...plan,features}}),
  sendMulticlass:async body=>{writes.push(JSON.parse(body));return {};},
 },onStep(){},onAccepted(){},isCurrent:()=>true});
 const check=()=>{
  for(const copy of ['Атаки за действие «Атака»: 1 → 2.','Божественный канал: 1 → 2.']){
   assert.equal(walk(q.root).filter(node=>node.tagName==='p'&&node.textContent===copy).length,1);
  }
 };
 const next=()=>q.button('Далее →').onclick();
 next();await tick();
 check();
 next();next();
 const reviewed=walk(q.root).find(node=>node.getAttribute('aria-label')==='Остальные классовые эффекты сверены вручную');
 reviewed.checked=true;reviewed.emit('input');
 await q.button('Проверить повышение').onclick();
 check();
 assert.equal(writes.length,0);
 await q.button('Подтвердить повышение').onclick();
 assert.equal(writes.length,1);
 assert.equal(Object.hasOwn(writes[0],'features'),false);
});

test('the dialog inset follows wizard navigation and is released on close',async()=>{
 const q=editorFixture(),viewport=q.root.ownerDocument.createElement('div');
 q.root.closest=selector=>selector==='#dialog-content'?viewport:null;
 const step=()=>viewport.getAttribute('data-advancement-navigation');
 const editor=q.mount(q.root,{info:entryShape,transport:{multiclassPlan:async()=>({plan})},onStep(){},isCurrent:()=>true});
 assert.equal(step(),'1');
 await prepareReview(q);
 assert.equal(step(),'4');
 await q.button('Проверить повышение').onclick();
 assert.equal(step(),'5');
 q.button('Назад').onclick();
 assert.equal(step(),'4');
 editor.destroy();
 assert.equal(step(),null);
});

test('missing feat returns to its own control without losing the checked review',async()=>{
 const q=editorFixture(),get=label=>walk(q.root).find(node=>node.getAttribute('aria-label')===label);
 let reads=0;
 q.mount(q.root,{info:entryShape,transport:{multiclassPlan:async()=>{
  reads++;
  return {plan:{...plan,featChoice:{},featOptions:[{id:'alert',name:{ru:'Бдительный',en:'Alert'}}]}};
 }},onStep(){},isCurrent:()=>true});
 await prepareReview(q);
 for(const [mode,label] of [['feat','Черта'],['manual-feat','Название черты']]){
  const choice=get('Что получить');
  choice.value=mode;choice.emit('change');
  const input=get(label);
  await q.button('Проверить повышение').onclick();
  assert.equal(q.root.ownerDocument.activeElement,input);
  assert.equal(input.getAttribute('aria-invalid'),'true');
  const error=walk(input.parent).find(n=>n.id===input.getAttribute('aria-describedby'));
  assert.equal(error.textContent,mode==='feat'?'Выбери черту из списка.':'Введи название.');
  assert.ok(get('Остальные классовые эффекты сверены вручную').checked);
  input.value=mode==='feat'?'alert':'Вымышленная черта';
  input.emit(mode==='feat'?'change':'input');
  assert.ok(!walk(q.root).includes(error));
  assert.equal(get(label).getAttribute('aria-invalid'),null);
 }
 assert.equal(reads,1);
});

test('the ability point status follows edits and the same total gates preview',async()=>{
 const q=editorFixture(),quotes=[];
 q.mount(q.root,{info:entryShape,transport:{
  async multiclassPlan(revision,choice,increases){quotes.push(increases);return {plan:{...plan,featChoice:{}}};},
 },onStep(){},onAccepted(){},isCurrent:()=>true});
 const get=label=>walk(q.root).find(node=>node.getAttribute('aria-label')===label);
 const next=()=>q.button('Далее →').onclick();
 const edit=(label,value,event='input')=>{const control=get(label);control.value=value;control.emit(event);};
 next();await tick();next();next();
 edit('Что получить','abilities','change');
 const points=walk(q.root).find(node=>node.id==='advancement-ability-points');
 assert.equal(points.getAttribute('role'),'status');
 assert.equal(get('Интеллект').getAttribute('aria-describedby'),points.id);
 assert.equal(points.textContent,'Распределено 0 из 2.');
 edit('Телосложение','2');edit('Интеллект','1');
 assert.equal(points.textContent,'Распределено 3 из 2.');
 edit('Телосложение','-1');
 assert.match(points.textContent,/от 0 до 2/);
 const checked=get('Остальные классовые эффекты сверены вручную');
 checked.checked=true;checked.emit('input');
 await q.button('Проверить повышение').onclick();
 assert.equal(q.root.ownerDocument.activeElement,get('Телосложение'));
 assert.equal(get('Телосложение').getAttribute('aria-describedby'),points.id+' advancement-choice-problem');
 const feedback=()=>walk(q.root).find(node=>node.id==='advancement-choice-problem');
 assert.match(feedback().textContent,/от 0 до 2/);
 assert.equal(quotes.length,1);
 edit('Телосложение','2');
 assert.equal(get('Телосложение').getAttribute('aria-describedby'),points.id);
 await q.button('Проверить повышение').onclick();
 assert.equal(quotes.length,1);
 assert.equal(q.button('Подтвердить повышение'),undefined);
 assert.match(feedback().textContent,/2 очка или «Учесть вручную»/);
 edit('Телосложение','1');
 assert.equal(feedback(),undefined);
 assert.equal(points.textContent,'Распределено 2 из 2.');
 await q.button('Проверить повышение').onclick();
 assert.equal(quotes.length,2);
 assert.deepEqual({...quotes[1]},{str:0,dex:0,con:1,int:1,wis:0,cha:0});
});

test('unambiguous old class labels prefill only an editable draft',async()=>{
 const names=[{slug:'artificer',name:{ru:'Изобретатель',en:'Artificer'}},
  {slug:'wizard',name:{ru:'Волшебник',en:'Wizard'}}];
 const profile=classLabel=>({...entryShape,level:9,multiclass:{...entryShape.multiclass,
  rows:[],classes:names,classLabel}});
 for(const label of ['Изобретатель / Волшебник','Изобретатель 3 / Artificer 6','Изобретатель 3 / Волшебник 5',
  'Изобретатель 3 / Незнакомый класс 6','Изобретатель (артиллерист) 3 / Волшебник 6']){
  const q=editorFixture();
  q.mount(q.root,{info:profile(label),transport:{},onStep(){},onAccepted(){},isCurrent:()=>true});
  const values=attr=>walk(q.root).filter(node=>node.getAttribute('aria-label')===attr).map(node=>node.value);
  assert.deepEqual(values('Класс'),['','']);
  assert.deepEqual(values('Уровень'),['','']);
 }
 const q=editorFixture(),writes=[];
 const legacy=profile('ARTIFICER 3 / Волшебник 6');
 q.mount(q.root,{info:legacy,transport:{
  async sendMulticlass(body,kind){writes.push({body:JSON.parse(body),kind});return {};},
  async classes(){return entryShape;},
 },onStep(){},onAccepted(){},isCurrent:()=>true});
 const fields=attr=>walk(q.root).filter(node=>node.getAttribute('aria-label')===attr);
 assert.deepEqual(fields('Класс').map(node=>node.value),['artificer','wizard']);
 const levels=fields('Уровень');
 assert.deepEqual(levels.map(node=>node.value),['3','6']);
 assert.equal(fields('Первый класс, если известен')[0].value,'');
 assert.equal(writes.length,0);
 levels[0].value='4';levels[0].emit('input');
 levels[1].value='5';levels[1].emit('input');
 const confirmation=q.button('Подтвердить состав');
 confirmation.onclick();
 assert.equal(confirmation.getAttribute('data-advancement-waiting'),'Сохраняю…');
 await tick();
 assert.equal(confirmation.getAttribute('data-advancement-waiting'),null);
 assert.equal(writes.length,1);
 assert.equal(writes[0].kind,'confirm');
 assert.deepEqual(writes[0].body.classes,[{classId:'artificer',level:4},{classId:'wizard',level:5}]);
 assert.equal(writes[0].body.firstClassId,null);
});

test('unknown original levels explain a premature increase without guessing or writing',()=>{
 const q=editorFixture(),writes=[];
 const info={...entryShape,level:9,multiclass:{...entryShape.multiclass,rows:[],classLabel:'Воин / Волшебник'}};
 q.mount(q.root,{info,transport:{sendMulticlass:body=>writes.push(body)},onStep(){},onAccepted(){},isCurrent:()=>true});
 const fields=label=>walk(q.root).filter(node=>node.getAttribute('aria-label')===label);
 const [first,second]=fields('Уровень');
 const pick=(field,value)=>{field.value=value;field.emit('change');};
 pick(fields('Класс')[0],'fighter');
 first.value='3';first.emit('input');
 first.focus();
 first.listeners.keyup[0]({key:'Enter',isComposing:true});
 assert.equal(q.root.ownerDocument.activeElement,first);
 first.listeners.keyup[0]({key:'Enter'});
 assert.equal(q.root.ownerDocument.activeElement,fields('Класс')[1]);
 pick(fields('Класс')[1],'wizard');
 second.value='7';second.emit('input');
 second.focus();
 second.listeners.keyup[0]({key:'Enter'});
 const confirm=q.button('Подтвердить состав');
 assert.equal(q.root.ownerDocument.activeElement,confirm);
 confirm.onclick();
 const warning=q.root.ownerDocument.activeElement;
 assert.match(warning.textContent,/10 из 9.*до повышения/);
 assert.equal(second.value,'7');
 second.value='6';second.emit('input');
 assert.ok(warning.hidden);
 assert.deepEqual(writes,[]);
});

test('manual target corrects only the chosen row and forgets stale offers after edits',()=>{
 const q=editorFixture(),writes=[];
 const info={...entryShape,level:9,multiclass:{...entryShape.multiclass,rows:[],classLabel:'Воин / Волшебник'}};
 q.mount(q.root,{info,transport:{sendMulticlass:body=>writes.push(body)},onStep(){},onAccepted(){},isCurrent:()=>true});
 const fields=label=>walk(q.root).filter(node=>node.getAttribute('aria-label')===label);
 const [first,second]=fields('Уровень');
 const fill=(field,value)=>{field.value=value;field.emit('input');};
 for(const [index,picker] of fields('Класс').entries()){
  picker.value=index?'wizard':'fighter';picker.emit('change');
 }
 fill(first,'3');fill(second,'7');
 const save=q.button('Подтвердить состав');
 save.onclick();
 const stale=q.button('Волшебник 6 → 7');
 assert.ok(stale);
 fill(first,'4');
 assert.equal(q.button('Волшебник 6 → 7'),undefined);
 stale.onclick();
 assert.equal(second.value,'7');
 fill(first,'1');fill(second,'9');
 assert.equal(q.button('Воин 0 → 1'),undefined);
 q.button('Волшебник 8 → 9').onclick();
 assert.deepEqual([first.value,second.value],['1','8']);
 assert.equal(q.root.ownerDocument.activeElement,save);
 assert.equal(q.button('Волшебник 8 → 9'),undefined);
 const startingClass=fields('Первый класс, если известен')[0];
 for(const value of ['fighter','wizard','']){
  startingClass.value=value;
  startingClass.emit('change');
  assert.ok(walk(q.root).some(node=>node.textContent.includes('Сейчас Волшебник 8')));
  assert.deepEqual(writes,[]);
 }
 fill(first,'2');fill(second,'7');
 assert.ok(!walk(q.root).some(node=>node.textContent.includes('Сейчас Волшебник 8')));
 assert.deepEqual(writes,[]);
});

test('a waiting multiclass button keeps focus and guards the same command',async()=>{
 const q=editorFixture(),writes=[];
 let rejectWrite,finishRetry;
 q.mount(q.root,{info:entryShape,transport:{
  multiclassPlan:async()=>({plan}),
  sendMulticlass:async body=>{
   writes.push(body);
   if(writes.length===1)return new Promise((_,reject)=>{rejectWrite=reject;});
   return new Promise(resolve=>{finishRetry=resolve;});
  },
 },onStep(){},onAccepted(){},isCurrent:()=>true});
 await goToReview(q);
 const confirm=q.button('Подтвердить повышение');
 confirm.focus();
 const result=confirm.onclick({currentTarget:confirm});
 assert.equal(confirm.disabled,false);
 assert.equal(confirm.getAttribute('aria-disabled'),'true');
 assert.equal(confirm.getAttribute('data-advancement-waiting'),'Сохраняю…');
 assert.equal(q.root.ownerDocument.activeElement,confirm);
 await confirm.onclick({currentTarget:confirm});
 assert.equal(writes.length,1);
 rejectWrite(Error('Ответ потерян'));await result;
 assert.equal(confirm.getAttribute('data-advancement-waiting'),null);
 const retry=q.button('Повторить сохранение');
 assert.equal(q.root.ownerDocument.activeElement,retry);
 const repeating=retry.onclick({currentTarget:retry});
 assert.equal(q.root.children[0].textContent,'Ответ потерян');
 assert.ok(q.root.children.some(node=>node.className==='visually-hidden'&&node.textContent==='Сохраняю…'));
 finishRetry({});await repeating;
 assert.equal(writes.length,2);
 assert.equal(writes[0],writes[1]);
 assert.equal(retry.getAttribute('data-advancement-waiting'),null);
});

test('the multiclass picker presents the checked charge rule only for the chosen reviewed feat',async()=>{
 const q=editorFixture();
 const luckyId='legacy:2014:mechanic:feat-lucky';
 const choice={...plan,featChoice:{},featOptions:[
  {id:luckyId,name:{ru:'Везунчик',en:'Lucky'},warnings:[],
   chargeRules:[{resourceId:'luck-points',maximum:3,recovery:['long-rest']}]},
  {id:'chromatic-dragon',name:{ru:'Дар цветного дракона'},warnings:[{code:'feat-counter-sheet-limit'}],chargeRules:[
   {resourceId:'chromatic-dragon-infusion',maximum:1,recovery:['long-rest']},
   {resourceId:'chromatic-dragon-resistance',maximum:4,maximumBasis:'proficiency-bonus',recovery:['long-rest']},
  ]},
  {id:'wood-elf-magic',name:{ru:'Магия лесных эльфов'},warnings:[],chargeRules:[
   {resourceId:'wood-elf-longstrider',spellId:'srd51:2014:spell:longstrider',maximum:1,recovery:['long-rest']},
   {resourceId:'wood-elf-pass-without-trace',spellId:'srd51:2014:spell:pass-without-trace',maximum:1,recovery:['long-rest']},
  ]},
  {id:'alert',name:{ru:'Бдительный',en:'Alert'},warnings:[]},
 ]};
 q.mount(q.root,{info:entryShape,transport:{multiclassPlan:async()=>({plan:choice})},onStep(){},isCurrent:()=>true});
 q.button('Далее →').onclick();await tick();
 q.button('Далее →').onclick();
 q.button('Далее →').onclick();
 const select=(label,value)=>{
  const item=walk(q.root).find(node=>node.getAttribute('aria-label')===label);
  item.value=value;item.emit('change');
 };
 const summary=()=>walk(q.root).some(node=>node.textContent==='Очки удачи · запас 3. Восстановление после длительного отдыха.');
 select('Что получить','feat');
 select('Черта',luckyId);
 assert.equal(summary(),true);
 select('Черта','chromatic-dragon');
 const resources=()=>walk(q.root).filter(node=>node.className==='small').map(node=>node.textContent);
 assert.equal(summary(),false);
 assert.ok(resources().includes('Цветная инфузия · запас 1. Восстановление после длительного отдыха.'));
 assert.ok(resources().includes('Мгновенное сопротивление · запас 4 по бонусу мастерства. Восстановление после длительного отдыха.'));
 select('Черта','wood-elf-magic');
 assert.ok(resources().includes('Скороход без ячейки · запас 1. Восстановление после длительного отдыха.'));
 assert.ok(resources().includes('Бесследное передвижение без ячейки · запас 1. Восстановление после длительного отдыха.'));
 assert.ok(resources().every(text=>!text.includes('Цветная инфузия')));
 select('Черта','alert');
 assert.ok(resources().every(text=>!text.includes('Скороход')));
 assert.equal(summary(),false);
 select('Что получить','manual-feat');
 assert.equal(summary(),false);
 select('Что получить','feat');
 select('Черта','chromatic-dragon');
 const warning=()=>walk(q.root).some(node=>node.className==='notice'&&/20 счётчиков/u.test(node.textContent));
 assert.equal(warning(),true);
 const box=walk(q.root).find(node=>node.getAttribute('aria-label')==='Остальные классовые эффекты сверены вручную');
 box.checked=true;box.emit('input');
 await q.button('Проверить повышение').onclick();
 assert.equal(warning(),true);
 assert.ok(q.button('Подтвердить повышение'));
});

test('only one future level offers confirmation of the original sheet, never a silent level write',async()=>{
 const q=editorFixture(),writes=[];
 const classes=[...entryShape.multiclass.classes,{slug:'artificer',name:{ru:'Изобретатель'}}];
 const info={...entryShape,level:9,multiclass:{...entryShape.multiclass,classes,rows:[],classLabel:'Изобретатель 3 / Волшебник 6'}};
 const rows=[{key:'a',classId:'artificer',level:3,confirmed:1},{key:'w',classId:'wizard',level:6,confirmed:1}];
 q.mount(q.root,{info,transport:{
  sendMulticlass:async(body,kind)=>{writes.push({body:JSON.parse(body),kind});return {};},
  classes:async()=>({...info,multiclass:{...info.multiclass,rows,firstClassKey:'a',revision:2}})
 },onStep(){},onAccepted(){},isCurrent:()=>true});
 const [art,wiz]=walk(q.root).filter(node=>node.getAttribute('aria-label')==='Уровень');
 const change=(field,value)=>{field.value=value;field.emit('input');};
 change(wiz,'7');
 const recover=q.button('Волшебник 6\u00a0→\u00a07');
 assert.equal(writes.length,0);
 assert.equal(recover.hidden,false);
 assert.equal(q.button('Подтвердить состав').hidden,true);
 const first=walk(q.root).find(node=>node.getAttribute('aria-label')==='Первый класс, если известен');
 first.value='fighter';first.emit('change');
 assert.equal(recover.hidden,true);
 recover.onclick();
 assert.equal(writes.length,0);
 first.value='artificer';first.emit('change');
 assert.equal(recover.hidden,false);
 change(wiz,'6');
 assert.equal(recover.hidden,true);
 assert.equal(q.button('Подтвердить состав').hidden,false);
 change(art,'4');
 assert.equal(recover.hidden,false);
 assert.match(recover.getAttribute('aria-label'),/Изобретатель 3 → 4/);
 change(art,'3');change(wiz,'7');
 change(art,'4');
 assert.equal(q.button('Подтвердить состав').hidden,false);
 assert.equal(recover.hidden,true);
 recover.onclick();
 change(art,'3');change(wiz,'8');
 assert.equal(recover.hidden,true);
 change(wiz,'7');
 assert.equal(writes.length,0);
 recover.onclick();
 assert.equal(recover.getAttribute('data-advancement-waiting'),'Сохраняю…');
 assert.equal(recover.getAttribute('aria-disabled'),'true');
 recover.onclick();await tick();
 assert.equal(recover.getAttribute('data-advancement-waiting'),null);
 assert.equal(writes.length,1);
 assert.equal(writes[0].kind,'confirm');
 assert.equal(writes[0].body.firstClassId,'artificer');
 assert.deepEqual(writes[0].body.classes,rows.map(({classId,level})=>({classId,level})));
 const chosen=walk(q.root).find(node=>node.type==='radio'&&node.checked);
 assert.equal(chosen.value,'raise:w');
 assert.equal(q.root.ownerDocument.activeElement,chosen);
 assert.ok(walk(q.root).some(node=>node.textContent==='В листе — Изобретатель 3 / Волшебник 6. Для повышения нажми «Далее».'));
});

for(const total of [19,20])test('composition shortcut respects total hero level '+total,()=>{
 const q=editorFixture(),writes=[];
 const info={...entryShape,level:total,multiclass:{...entryShape.multiclass,rows:[],classLabel:'Воин 3 / Волшебник '+(total-3)}};
 q.mount(q.root,{info,transport:{sendMulticlass:async body=>writes.push(body)},onStep(){},isCurrent:()=>true});
 const wiz=walk(q.root).filter(node=>node.getAttribute('aria-label')==='Уровень')[1];
 assert.equal(wiz.value,String(total-3));
 wiz.value=String(total-2);wiz.emit('input');
 const confirm=q.button('Подтвердить состав');
 assert.equal(confirm.hidden,total<20);
 if(total===20){
  confirm.onclick();
  assert.ok(walk(q.root).some(node=>node.textContent.includes('21 из 20')));
 }
 assert.deepEqual(writes,[]);
});

for(const scenario of ['hp','edited','confirmed','raised','reassigned'])test('manual promotion intent after a rejected confirmation: '+scenario,async()=>{
 const q=editorFixture(),writes=[];
 const info={...entryShape,level:9,multiclass:{...entryShape.multiclass,rows:[],classLabel:'Воин / Волшебник'}};
 const levels=scenario==='raised'?[3,7]:scenario==='reassigned'?[4,5]:[3,6];
 const rows=[{key:'f',classId:'fighter',level:levels[0],confirmed:1},{key:'w',classId:'wizard',level:levels[1],confirmed:1}];
 const needsConfirmation=['hp','edited'].includes(scenario);
 let reads=0;
 q.mount(q.root,{info,transport:{
  async sendMulticlass(body){
   writes.push(JSON.parse(body));
   if(writes.length===1)throw Object.assign(Error('Лист обновлён'),{status:409,notApplied:true});
   return {};
  },
  async classes(){
   reads++;
   return {...info,level:levels[0]+levels[1],multiclass:{...info.multiclass,revision:1+reads,hp:7,
    rows:reads===1&&needsConfirmation?[]:rows}};
  }
 },onStep(){},onAccepted(){},isCurrent:()=>true});
 const fields=label=>walk(q.root).filter(node=>node.getAttribute('aria-label')===label);
 const fill=(node,value,type)=>{node.value=value;node.emit(type);};
 fill(fields('Класс')[0],'fighter','change');
 fill(fields('Уровень')[0],'3','input');
 fill(fields('Класс')[1],'wizard','change');
 fill(fields('Уровень')[1],'7','input');
 q.button('Подтвердить состав').onclick();
 q.button('Волшебник 6 → 7').onclick();
 q.button('Подтвердить состав').onclick();
 await tick();
 await q.button('Обновить план').onclick();
 assert.equal(writes.length,1);
 if(needsConfirmation){
  assert.deepEqual(fields('Уровень').map(field=>field.value),['3','6']);
  if(scenario==='edited'){
   fill(fields('Уровень')[1],'5','input');
   fill(fields('Уровень')[1],'6','input');
  }
  q.button('Подтвердить состав').onclick();
  await tick();
  assert.equal(writes.length,2);
  assert.notEqual(writes[0].mutationId,writes[1].mutationId);
  assert.equal(writes[1].expectedRevision,2);
  assert.deepEqual(writes[1].classes,writes[0].classes);
 }
 const selected=walk(q.root).filter(node=>node.type==='radio'&&node.checked);
 const changed=['raised','reassigned'].includes(scenario);
 assert.deepEqual(selected.map(node=>node.value),changed?[]:[scenario==='edited'?'raise:f':'raise:w']);
 assert.equal(q.button('Далее →').disabled,changed);
});

for(const changed of [true,false])test('composition conflict refreshes only changed class sources: '+changed,async()=>{
 const q=editorFixture(),writes=[];
 const info={...entryShape,level:9,multiclass:{...entryShape.multiclass,rows:[],classLabel:'Воин 3 / Волшебник 6'}};
 const fresh={...info,multiclass:{...info.multiclass,revision:2,hp:7,
  classLabel:changed?'Воин 4 / Волшебник 5':info.multiclass.classLabel}};
 q.mount(q.root,{info,transport:{
  async sendMulticlass(body){
   writes.push(JSON.parse(body));
   if(writes.length===1)throw Object.assign(Error('Лист обновлён'),{status:409,notApplied:true});
   return {};
  },
  async classes(){return fresh;}
 },onStep(){},onAccepted(){},isCurrent:()=>true});
 const levels=()=>walk(q.root).filter(node=>node.getAttribute('aria-label')==='Уровень');
 const first=()=>walk(q.root).find(node=>node.getAttribute('aria-label')==='Первый класс, если известен');
 first().value='fighter';first().emit('change');
 levels()[1].value='7';levels()[1].emit('input');
 q.button('Волшебник 6\u00a0→\u00a07').onclick();
 await tick();
 await q.button('Обновить план').onclick();
 assert.deepEqual(levels().map(el=>el.value),changed?['4','5']:['3','7']);
 assert.equal(first().value,changed?'':'fighter');
 assert.equal(writes.length,1);
 if(changed){
  levels()[1].value='6';levels()[1].emit('input');
 }
 const choice=changed?'5 → 6':'6 → 7';
 q.button('Волшебник '+choice.replace(' → ','\u00a0→\u00a0')).onclick();
 await tick();
 assert.equal(writes.length,2);
 assert.equal(writes[1].expectedRevision,2);
 assert.notEqual(writes[0].mutationId,writes[1].mutationId);
 assert.deepEqual(writes[1].classes.map(row=>row.level),changed?[4,5]:[3,6]);
});

for(const [requested,saved,actual,expected] of [
 ['fighter','w','Волшебник','Воин'],['wizard',null,'не указан','Волшебник'],[null,'f','Воин','не указан']
])test('confirmation reread distinguishes starting class '+requested+' from '+saved,async()=>{
 const q=editorFixture(),writes=[];
 const info={...entryShape,level:9,multiclass:{...entryShape.multiclass,rows:[],classLabel:'Воин 3 / Волшебник 6'}};
 const rows=[{key:'w',classId:'wizard',level:6,confirmed:1},{key:'f',classId:'fighter',level:3,confirmed:1}];
 q.mount(q.root,{info,transport:{
  async sendMulticlass(body){writes.push(JSON.parse(body));return {};},
  async classes(){return {...info,multiclass:{...info.multiclass,revision:3,rows,firstClassKey:saved}};}
 },onAccepted(){},onStep(){},isCurrent:()=>true});
 const fields=label=>walk(q.root).filter(node=>node.getAttribute('aria-label')===label);
 if(requested){
  const first=fields('Первый класс, если известен')[0];
  first.value=requested;first.emit('change');
 }
 const level=fields('Уровень')[1];
 level.value='7';level.emit('input');
 q.button('Волшебник 6\u00a0→\u00a07').onclick();
 await tick();
 assert.equal(writes.length,1);
 assert.equal(writes[0].firstClassId,requested);
 const warning=walk(q.root).find(node=>node.getAttribute('role')==='alert'&&node.textContent.includes('Первый класс'));
 assert.ok(warning.textContent.includes('Первый класс в листе — '+actual+'. В твоём варианте — '+expected+'.'));
 assert.doesNotMatch(warning.textContent,/уровни изменились/);
 assert.equal(walk(q.root).some(node=>node.type==='radio'&&node.checked),false);
 assert.ok(q.button('Далее →').disabled);
});

for(const [fighter,wizard,revision] of [[3,6,3],[3,6,2],[3,7,2],[4,5,2]])test('composition reread keeps the intended level only for the same split '+fighter+'/'+wizard+' receipt '+revision,async()=>{
 const q=editorFixture(),writes=[];
 const info={...entryShape,level:9,multiclass:{...entryShape.multiclass,rows:[],classLabel:'Воин 3 / Волшебник 6'}};
 // Class order and revision may change even if the user's intent remains valid.
 const rows=[{key:'w',classId:'wizard',level:wizard,confirmed:1},{key:'f',classId:'fighter',level:fighter,confirmed:1}];
 let refresh=0;
 q.mount(q.root,{info,transport:{
  async sendMulticlass(body){writes.push(JSON.parse(body));return {revision};},
  async classes(){return {...info,level:fighter+wizard,multiclass:{...info.multiclass,revision:3,rows}};}
 },onAccepted(){},onSheetStale(){refresh++;},onStep(){},isCurrent:()=>true});
 const level=walk(q.root).filter(node=>node.getAttribute('aria-label')==='Уровень')[1];
 level.value='7';level.emit('input');
 q.button('Волшебник 6\u00a0→\u00a07').onclick();
 await tick();
 const changed=wizard!==6;
 assert.equal(refresh,Number(changed||revision<3));
 const selected=walk(q.root).filter(node=>node.type==='radio'&&node.checked);
 assert.deepEqual(selected.map(node=>node.value),changed?[]:['raise:w']);
 assert.equal(walk(q.root).some(node=>node.textContent.includes('После сверки уровни изменились')),changed);
 assert.equal(walk(q.root).some(node=>node.textContent.startsWith('В листе — Волшебник 6 / Воин 3.')),!changed);
 assert.equal(writes.length,1);
 assert.deepEqual(writes[0].classes.map(row=>row.level),[3,6]);
});

for(const level of [2,3])test('legacy link compares the original class before carrying a preferred entry to level '+level,async()=>{
 const q=editorFixture(),writes=[];
 const info={...entryShape,classId:'fighter',multiclass:{...entryShape.multiclass,rows:[]}};
 const rows=[{key:'legacy-fighter',classId:'fighter',level,confirmed:1}];
 let refresh=0;
 q.mount(q.root,{info,preferredEntry:'wizard',transport:{
  async sendMulticlass(body,kind){writes.push([kind,JSON.parse(body)]);return {};},
  async classes(){return {...info,level,multiclass:{...info.multiclass,revision:3,canRaise:false,rows}};}
 },onAccepted(){},onSingle(){},onSheetStale(){refresh++;},onStep(){},isCurrent:()=>true});
 const link=q.button('Подтвердить текущий класс');
 const sent=link.onclick();
 assert.equal(link.getAttribute('aria-disabled'),'true');
 link.onclick();
 await sent;
 assert.equal(writes.length,1);
 assert.equal(writes[0][0],'link');
 assert.equal(writes[0][1].classId,'fighter');
 assert.equal(writes[0][1].classes,undefined);
 assert.equal(refresh,level===2?0:1);
 assert.deepEqual(walk(q.root).filter(node=>node.type==='radio'&&node.checked).map(node=>node.value),level===2?['enter:wizard']:[]);
});
