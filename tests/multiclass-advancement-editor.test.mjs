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
  get options(){return walk(this).filter(o=>o.tagName==='option');}
  get selectedOptions(){return this.options.filter(o=>o.value===this.value);}
  querySelector(selector){return selector==='option:checked'?this.selectedOptions[0]??null:null;}
 }
 const document={body:new Node('body'),activeElement:null,createElement(tag){const n=new Node(tag);n.ownerDocument=this;return n;}};
 document.activeElement=document.body;
 const root=document.createElement('main');
 document.body.append(root);
 const ctx=createContext({document,crypto:{randomUUID}});
 runInContext(readFileSync(new URL('../client/multiclass-advancement.js',import.meta.url),'utf8')+'\nglobalThis.mount=SkazMulticlassAdvancement.mount;',ctx);
 return {root,mount:ctx.mount,button:name=>walk(root).find(n=>n.tagName==='button'&&n.textContent===name)};
}
const tick=()=>new Promise(resolve=>setImmediate(resolve));
const entryShape={level:2,classId:null,automaticRestriction:null,multiclass:{revision:1,characterId:'review-hero-id',
 hp:8,maxHp:12,canRaise:true,rows:[{key:'review-fighter',classId:'fighter',confirmed:1,level:2}],classes:[
  {slug:'fighter',name:{ru:'Воин'}},{slug:'wizard',name:{ru:'Волшебник'}}
 ]}};
const plan={mode:'review',classId:'fighter',classLevel:{before:2,after:3},
 hitPoints:{maximumDelta:7},proficiency:{before:2,after:2}};
async function goToReview(q){
 const picker=walk(q.root).find(node=>node.tagName==='select'&&node.getAttribute('aria-label')==='Выбрать класс для повышения');
 picker.value='raise:review-fighter';
 q.button('Продолжить').onclick();
 await tick();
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
 assert.ok(walk(q.root).some(node=>node.tagName==='option'&&node.textContent==='Воин · 3 → 4'));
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
