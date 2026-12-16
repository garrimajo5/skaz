import assert from 'node:assert/strict';
import {test} from 'node:test';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {createContext,runInContext} from 'node:vm';
import {Element,walk} from './helpers/advancement-dom.mjs';
function editorFixture(){
 class Node extends Element{
  getAttribute(k){return this[k]??null;}
  get parentElement(){return this.parent;}
  closest(){return null;}
  contains(n){return n===this||walk(this).includes(n);}

 }
 const document={body:new Node('body'),activeElement:null,createElement(tag){const n=new Node(tag);n.ownerDocument=this;return n;}};
 document.activeElement=document.body;
 const root=document.createElement('main');
 document.body.append(root);
 const ctx=createContext({document,crypto:{randomUUID}});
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
async function goToReview(q){
 q.choose('raise:review-fighter');
 q.button('Далее →').onclick();
 await tick();
 q.button('Далее →').onclick();
 q.button('Далее →').onclick();
 const box=walk(q.root).find(node=>node.getAttribute('aria-label')==='Остальные классовые эффекты сверены вручную');
 assert.ok(box);
 box.checked=true;box.emit('input');
 await q.button('Проверить повышение').onclick();
}
test('a rejected retry keeps the original multiclass write uncertain until a successful class read',async()=>{
 const q=editorFixture(),bodies=[];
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
 },onStep(){},onManual(){},onAccepted(){assert.fail('No receipt');},isCurrent:()=>true});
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
 assert.ok(walk(q.root).some(node=>node.type==='radio'&&node.getAttribute('aria-label')==='Воин · Текущий класс · 3 → 4'));
 assert.equal(q.button('Подтвердить повышение'),undefined);
 assert.equal(bodies.length,2);
});

test('a definitive initial rejection retires the reviewed command',async()=>{
 const q=editorFixture();
 const editor=q.mount(q.root,{info:entryShape,transport:{
  classes:async()=>entryShape,multiclassPlan:async()=>({plan}),
  sendMulticlass:async()=>{throw Object.assign(Error('Вход изменился'),{status:403,notApplied:true});},
 },onStep(){},onAccepted(){assert.fail('No receipt');},isCurrent:()=>true});
 await goToReview(q);
 await q.button('Подтвердить повышение').onclick();
 assert.equal(editor.writeUnconfirmed,false);
 assert.equal(q.button('Повторить сохранение'),undefined);
 assert.equal(q.button('Подтвердить повышение'),undefined);
 assert.ok(q.button('Обновить план'));
});

test('each spell picker restores its search and selected entries after reviewing and refreshing the same class',async()=>{
 const q=editorFixture(),writes=[];
 const bookSpell={catalogId:'book-fire',level:1,name:{ru:'Огонь',en:'Fire'}};
 const knownSpell={catalogId:'known-light',level:0,name:{ru:'Свет',en:'Light'}};
 const bookOther={catalogId:'book-sleep',level:1,name:{ru:'Сон',en:'Sleep'}};
 const knownOther={catalogId:'known-touch',level:0,name:{ru:'Касание',en:'Touch'}};
 const planned={...plan,spellChoices:{
  bookOptions:{options:[bookSpell,bookOther]},bookChoice:{count:1},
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
 check(label('Огонь / Fire · 1 круг'));
 check(label('Свет / Light · заговор'));
 type(fields()[0],'  FIRE ');
 type(fields()[1],'light');
 next();
 check(label('Остальные классовые эффекты сверены вручную'));
 const assertDraft=()=>{
  assert.deepEqual(fields().map(node=>node.value),['  FIRE ','light']);
  assert.equal(label('Огонь / Fire · 1 круг').checked,true);
  assert.equal(label('Свет / Light · заговор').checked,true);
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
 await q.button('Обновить план').onclick();
 next();
 assertDraft();
 back();
 back();
 await go('enter:wizard');
 assert.deepEqual(fields().map(node=>node.value),['','']);
 assert.equal(label('Огонь / Fire · 1 круг').checked,false);
 assert.equal(label('Касание / Touch · заговор').parentElement.hidden,false);
});

test('a new class follows the five steps and warnings do not spend a level before confirmation',async()=>{
 const q=editorFixture(),visited=[],requests=[],writes=[];
 const entryPlan={...plan,classId:'wizard',classLevel:{before:0,after:1},
  entry:{prerequisites:[{classId:'wizard',alternatives:[[{ability:'int',minimum:13,score:10}]],state:'unmet'}],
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
 assert.deepEqual(writes,[]);
 await q.button('Подтвердить повышение').onclick();
 assert.equal(writes.length,1);
 assert.equal(writes[0].kind,'enter');
 assert.equal(writes[0].body.classId,'wizard');
 assert.equal(writes[0].body.agreedWithGm,false);
});

test('the chosen feat has a complete readable name and keeps its own approval',async()=>{
 const q=editorFixture();
 const long='Посвящённый в боевое искусство';
 const choice={...plan,featChoice:{},featOptions:[
  {id:'fighting-initiate',name:{ru:long},requirement:'Владение воинским оружием',warnings:[{}]},
  {id:'alert',name:{ru:'Бдительный'},warnings:[]}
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
 select('Что получить','feat');
 select('Черта','fighting-initiate');
 assert.equal(selected().textContent,long);
 assert.ok(walk(q.root).some(node=>node.textContent==='Владение воинским оружием'));
 const approval=walk(q.root).find(node=>node.getAttribute('aria-label')==='Согласовано с мастером (необязательно)');
 approval.checked=true;
 approval.emit('input');
 q.button('Назад').onclick();
 q.button('Далее →').onclick();
 assert.equal(selected().textContent,long);
 assert.equal(walk(q.root).find(node=>node.getAttribute('aria-label')==='Согласовано с мастером (необязательно)').checked,true);
 select('Черта','alert');
 assert.equal(selected().textContent,'Бдительный');
 assert.equal(walk(q.root).find(node=>node.getAttribute('aria-label')==='Согласовано с мастером (необязательно)').checked,false);
});
