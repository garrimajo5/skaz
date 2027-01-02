import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
const uiSource=await readFile(new URL('../client/ui.js',import.meta.url),'utf8');
const source=await readFile(new URL('../client/spellbook.js',import.meta.url),'utf8');
function harness(preparedDefault=false,canEdit=true,revealReadingFocus=()=>{},revealCatalogTitle=()=>{}){let firstView=true,mounted=true,key='hero:0',queuedBook=null,writeInFlight=false,workspaceMode,conflict=false;const tasks=[],requests=[],edits=[],reads=[],handlers={};
 let focusCount = 0;
 const region = {
  id: 'personal-spell-results', innerHTML: '',
  setAttribute(){}, contains(node){return node===region;}, focus(){focusCount++;document.activeElement=region;}
 };
 const document = {
  body:{}, activeElement:null, addEventListener:(name,fn)=>handlers[name]=fn,
  getElementById(id){
   if(!mounted)return null;
   if(id==='personal-spell-search')return {elements:fields};
   if(id==='personal-spell-prev'||id==='personal-spell-next'){
    const button=region.innerHTML.match(new RegExp('id="'+id+'" ([^>]*)>'));
    return button?{id,disabled:button[1].includes('disabled'),focus(){document.activeElement=this;}}:null;
   }
   return region;
  }
 };
 const fields=Object.fromEntries(['q','scope','level','ritual','concentration'].map(name=>[name,{value:''}]));let renderCount=0;
 const context=vm.createContext({queueMicrotask:fn=>tasks.push(fn),document,revealReadingFocus,revealCatalogTitle,page:'spells',closeModal(){},SkazCatalog:{readSnapshot:(...args)=>reads.push(args)},render:()=>{renderCount++;if(document.activeElement===region)document.activeElement=null;},SkazStorage:{can:scope=>scope==='character'&&canEdit&&!conflict&&!writeInFlight,resourceConflictInContext:()=>conflict,resourceWriteInFlight:()=>writeInFlight,resourceReadPending:()=>writeInFlight||conflict,spellLearningMode:()=>workspaceMode,queuedSpellbook:options=>conflict&&!options?.includeConflict?null:queuedBook,snapshotKey:()=>key,contextKey:()=>key.split(':')[0],spellbookData:()=>new Promise((resolve,reject)=>requests.push({resolve,reject})),editSpell:(...args)=>edits.push(args)}});vm.runInContext(uiSource,context);vm.runInContext(source,context);
 return{tasks,requests,edits,reads,region,fields,setConflict:value=>conflict=value,setMounted:value=>mounted=value,captureFilters:open=>vm.runInContext('SkazSpellbook.captureFilters',context)({querySelector:()=>open===null?null:{open,querySelector:()=>fields.q}}),restoreFilters:field=>vm.runInContext('SkazSpellbook.restoreFilters',context)({querySelector:()=>field}),renders:()=>renderCount,focusCount:()=>focusCount,focusControl:id=>{document.activeElement={id};},activeControl:()=>document.activeElement?.id,focusBody:()=>{document.activeElement=document.body;},view:()=>{let html=vm.runInContext('SkazSpellbook.view()',context);if(firstView&&!preparedDefault){firstView=false;handlers.click({target:{closest:()=>({dataset:{bookScope:'all'}})}});html=vm.runInContext('SkazSpellbook.view()',context);}return html;},setKey:v=>key=v,setQueuedBook:value=>queuedBook=value,setInFlight:value=>writeInFlight=value,setWorkspaceMode:value=>workspaceMode=value,updateResources:(settled=false)=>vm.runInContext('SkazSpellbook.updateResources('+settled+')',context),draft:(q,scope='all',level='',flags={})=>handlers.change({target:{form:{id:'personal-spell-search',elements:{q:{value:q},scope:{value:scope},level:{value:level},ritual:{value:flags.ritual||''},concentration:{value:flags.concentration||''}}}}}),click:(id,dataset={})=>handlers.click({target:{closest:()=>({id,dataset})}}),search:(q,scope='all',level='',flags={})=>handlers.submit({target:{id:'personal-spell-search',elements:{q:{value:q},scope:{value:scope},level:{value:level},ritual:{value:flags.ritual||''},concentration:{value:flags.concentration||''}}},preventDefault(){}})};
}
const settle=()=>new Promise(r=>setImmediate(r));
const item=(i=0)=>({catalogId:'spell:'+i,status:i%2?'prepared':'known',entry:{id:'spell:'+i,kind:'spell',name:{ru:'Заклинание '+i,en:'Magic '+i},spell:{level:i%3,castingTime:'<action>',range:{type:'feet',feet:60},duration:'1 минута',concentration:false,ritual:true}}});
test('book directs a wizard to learned spells without changing the prepared filter',async()=>{
 const h=harness(true);
 h.view();h.tasks.shift()();h.requests[0].resolve({entries:[item(0),item(2)],spellLearning:'spellbook'});await settle();
 assert.match(h.region.innerHTML,/Нет подготовленных заклинаний/);
 assert.match(h.region.innerHTML,/«Изучено» \(2\)/);
 assert.doesNotMatch(h.region.innerHTML,/data-personal-spell=/);
 h.search('Magic','prepared','2',{ritual:'true',concentration:'false'});
 assert.match(h.region.innerHTML,/«Изучено» \(1\)/);
 assert.match(h.region.innerHTML,/data-book-show="known"/);
 const card={dataset:{personalSpell:'spell:2'},focus:()=>h.focusControl('result')};
 h.region.querySelectorAll=()=>h.region.innerHTML.includes('data-personal-spell="spell:2"')?[card]:[];
 h.click('',{bookShow:'known'});
 delete h.region.querySelectorAll;
 assert.equal(h.activeControl(),'result');
 assert.match(h.region.innerHTML,/data-personal-spell="spell:2"/);
 assert.doesNotMatch(h.region.innerHTML,/data-personal-spell="spell:0"/);
 h.search('Magic','prepared','2',{ritual:'false'});
 assert.match(h.region.innerHTML,/Заклинания не найдены/);
 assert.doesNotMatch(h.region.innerHTML,/«Изучено»/);
 assert.equal(h.edits.length,0);
});
test('prepared entries and known-only classes never suggest an unavailable scope',async()=>{
 for(const spellLearning of ['prepared','known']){
  const h=harness(true);
  h.view();h.tasks.shift()();h.requests[0].resolve({entries:[item(1)],spellLearning});await settle();
  h.click('',{bookScope:'known'});
  if(spellLearning==='known'){
   assert.match(h.region.innerHTML,/data-personal-spell="spell:1"/);
   assert.doesNotMatch(h.region.innerHTML,/«Подготовлено»|data-book-show/);
   h.click('',{bookShow:'prepared'});
   assert.match(h.region.innerHTML,/data-personal-spell="spell:1"/);
  }else{
   assert.match(h.region.innerHTML,/Все заклинания подготовлены/);
   assert.match(h.region.innerHTML,/data-book-show="prepared"/);
   assert.match(h.region.innerHTML,/«Подготовлено» \(1\)/);
   h.click('',{bookShow:'prepared'});
   assert.match(h.region.innerHTML,/data-personal-spell="spell:1"/);
   assert.equal(h.edits.length,0);
  }
 }
});
test('explicit book search reveals its first match or empty heading, never a draft or stale game',async()=>{
 const revealed=[];
 const h=harness(true,true,el=>revealed.push(el.id||'empty'),card=>revealed.push(card.dataset.personalSpell));
 h.view();h.tasks.shift()();
 h.focusControl('search');
 h.search('Magic');
 assert.equal(h.activeControl(),'personal-spell-results');
 h.focusControl('search');h.draft('Magic 3');
 h.requests[0].resolve({entries:[item(1),item(3)]});await settle();
 assert.equal(h.activeControl(),'search');
 const card={dataset:{personalSpell:'spell:3'},focus:()=>h.focusControl('third')};
 const empty={focus:()=>h.focusControl('empty')};
 // Emulate mounting a fresh result list without the browser's template reuse path.
 let markup='';
 Object.defineProperty(h.region,'innerHTML',{get:()=>markup,set:value=>{
  markup=value;
  h.region.querySelectorAll=()=>value.includes('data-personal-spell="spell:3"')?[card]:[];
 }});
 h.region.querySelector=selector=>selector==='[data-book-empty]'?empty:null;
 h.draft('Magic 3');
 assert.equal(h.activeControl(),'search');
 h.search('Magic 3');
 assert.equal(h.activeControl(),'third');
 delete h.region.querySelectorAll;
 h.search('no match');
 assert.equal(h.activeControl(),'empty');
 h.setKey('another:1');h.focusControl('search');
 h.search('Magic 3');
 assert.equal(h.activeControl(),'search');
 assert.deepEqual(revealed,['personal-spell-results','spell:3','empty']);
});
test('mark changes keep the spell or its visible position, including the end of a page',async()=>{
 for(const [ids,expected] of [[[2,3,1],1],[[0,2,3],2],[[0],0]]){
  const shown=[];
  const h=harness(true,true,()=>{},card=>shown.push(card.dataset.personalSpell));
  h.view();h.tasks.shift()();h.requests[0].resolve({entries:[item(0),item(1),item(2),item(3)]});await settle();
  h.search('','all');
  const buttons=values=>values.map(i=>({dataset:{personalSpell:'spell:'+i},focus:()=>h.focusControl('card-'+i)}));
  let cards=buttons([0,1,2,3]);
  h.region.querySelectorAll=()=>cards;
  h.click('',{personalSpell:'spell:1'});
  cards=buttons(ids);
  h.edits[0][2]();
  assert.equal(h.activeControl(),'card-'+expected);
  assert.deepEqual(shown,['spell:'+expected]);
 }
});

test('removing the only result on page two returns to the last spell of page one',async()=>{
 const h=harness(true);
 const entries=Array.from({length:13},(_,i)=>({...item(i),status:'prepared'}));
 h.view();h.tasks.shift()();h.requests[0].resolve({entries});await settle();
 h.click('personal-spell-next');
 const visible=()=>Array.from(h.region.innerHTML.matchAll(/data-personal-spell="([^"]+)"/g),m=>({
  dataset:{personalSpell:m[1]},focus:()=>h.focusControl(m[1])
 }));
 const [only]=visible();
 assert.equal(visible().length,1);
 h.region.querySelectorAll=visible;
 h.click('',only.dataset);
 h.setKey('hero:1');h.view();h.tasks.shift()();
 h.requests[1].resolve({entries:entries.filter(e=>e.catalogId!==only.dataset.personalSpell)});await settle();
 assert.equal(visible().length,12);
 h.edits[0][2]();
 assert.equal(h.activeControl(),visible().at(-1).dataset.personalSpell);
});

test('saving the last filtered spell focuses its empty heading only in the original game',async()=>{
 const revealed=[];
 const h=harness(true,true,el=>revealed.push(el));
 h.view();h.tasks.shift()();h.requests[0].resolve({entries:[item(1)]});await settle();
 h.search('Magic 1','prepared');
 h.click('',{personalSpell:'spell:1'});
 const saved=h.edits[0][2];
 h.setKey('hero:1');h.view();h.tasks.shift()();
 h.requests[1].resolve({entries:[{...item(1),status:'known'}]});await settle();
 assert.match(h.region.innerHTML,/data-book-empty tabindex="-1">В этом разделе совпадений нет/);
 const heading={focus:()=>h.focusControl('empty-heading')};
 h.region.querySelector=selector=>selector==='[data-book-empty]'?heading:null;
 saved();
 assert.equal(h.activeControl(),'empty-heading');
 assert.deepEqual(revealed,[heading]);
 h.setKey('another:1');h.focusControl('search');
 saved();
 assert.equal(h.activeControl(),'search');
 assert.equal(revealed.length,1);
});
test('personal spellbook searches RU/EN, filters exact status and zero level, paginates, escapes text',async()=>{
 const h=harness();h.view();h.tasks.shift()();h.requests[0].resolve({entries:Array.from({length:15},(_,i)=>item(i))});await settle();
 assert.match(h.region.innerHTML,/1–12 из 15/);assert.match(h.region.innerHTML,/&lt;action&gt;/);assert.doesNotMatch(h.region.innerHTML,/<action>/);h.click('personal-spell-next');assert.match(h.region.innerHTML,/13–15 из 15/);
 h.search('MAGIC','prepared');assert.match(h.region.innerHTML,/Найдено: 7</);h.search('заклинание','all','0');assert.match(h.region.innerHTML,/Найдено: 5</);h.click('',{personalSpell:'spell:0'});assert.equal(h.edits[0][0].id,'spell:0');assert.equal(h.edits[0][1],'known');assert.equal(typeof h.edits[0][2],'function');
});
test('personal book rejects late character data and stale edit clicks, clears filters when switching hero',async()=>{
 const h=harness();h.view();h.tasks.shift()();h.search('old','known','0');h.setKey('new:0');h.view();h.tasks.shift()();h.requests[1].resolve({entries:[item(1)]});await settle();const current=h.region.innerHTML;assert.match(current,/Заклинание 1/);h.requests[0].resolve({entries:[item(0)]});await settle();assert.equal(h.region.innerHTML,current);h.setKey('third:0');h.click('',{personalSpell:'spell:1'});assert.equal(h.edits.length,0);
});
test('the spellbook pager appears only when there is another page',async()=>{
 for(const size of [1,12,13]){
  const h=harness();
  h.view();h.tasks.shift()();h.requests[0].resolve({entries:Array.from({length:size},(_,i)=>item(i))});await settle();
  assert.equal(h.region.innerHTML.includes('map-pagination'),size>12);
  if(size===13){
   h.click('personal-spell-next');
   assert.match(h.region.innerHTML,/13–13 из 13/);
   assert.match(h.region.innerHTML,/id="personal-spell-prev" >Назад/);
   h.click('personal-spell-prev');
   assert.match(h.region.innerHTML,/1–12 из 13/);
  }
 }
});
test('book keeps page after revision, clamps after removal, and separates missing metadata',async()=>{
 const h=harness();h.view();h.tasks.shift()();let entries=Array.from({length:13},(_,i)=>item(i));h.requests[0].resolve({entries});await settle();h.click('personal-spell-next');
 h.setKey('hero:1');h.view();h.tasks.shift()();h.requests[1].resolve({entries});await settle();assert.match(h.region.innerHTML,/13–13 из 13/);
 h.setKey('hero:2');h.view();h.tasks.shift()();entries=entries.slice(0,12);delete entries[0].entry.spell;h.requests[2].resolve({entries});await settle();assert.match(h.region.innerHTML,/Найдено: 12</);h.search('','all','unknown');assert.match(h.region.innerHTML,/Характеристики не указаны/);assert.match(h.region.innerHTML,/Найдено: 1</);
});
test('a same-game conflict keeps the mounted book and opens a read-only reference',async()=>{
 const h=harness();
 const entry=item(1);
 h.view();h.tasks.shift()();h.requests[0].resolve({entries:[entry]});await settle();
 let name='Описание и отметка: Заклинание 1';
 const card={dataset:{personalSpell:entry.catalogId},getAttribute:()=>name,setAttribute:(_,value)=>{name=value;}};
 h.region.querySelectorAll=()=>[card];
 h.setKey('hero:1');
 h.setConflict(true);
 h.setQueuedBook({entries:[entry],spellLearning:null});
 const html=h.region.innerHTML;
 assert.equal(h.updateResources(true),true);
 assert.equal(h.region.innerHTML,html);
 assert.equal(name,'Описание: Заклинание 1');
 assert.equal(h.requests.length,1);
 h.click('',{personalSpell:entry.catalogId});
 assert.equal(h.edits.length,0);
 assert.equal(h.reads[0][0],entry.entry);
 assert.equal(h.reads[0][2](),true);
 h.setKey('other:1');
 assert.equal(h.updateResources(true),false);
 assert.equal(h.reads[0][2](),false);
});

test('pending resources let a mounted card open for reading and restore its edit action after acknowledgement',async()=>{
 const h=harness();
 const entry=item(1),entries=[entry];
 h.view();h.tasks.shift()();h.requests[0].resolve({entries});await settle();
 let name='Описание и отметка: Заклинание 1';
 const card={dataset:{personalSpell:entry.catalogId},getAttribute:()=>name,setAttribute:(_,value)=>{name=value;}};
 h.region.querySelectorAll=()=>[card];
 h.setKey('hero:1');h.setInFlight(true);h.setQueuedBook({entries,spellLearning:null});
 const mounted=h.region.innerHTML;
 assert.equal(h.updateResources(),true);
 assert.equal(h.region.innerHTML,mounted);
 assert.equal(name,'Описание: Заклинание 1');
 h.click('',{personalSpell:entry.catalogId});
 assert.equal(h.edits.length,0);
 assert.equal(h.reads[0][0],entry.entry);
 assert.equal(h.reads[0][2](),true);

 h.setQueuedBook(null);
 h.click('',{personalSpell:entry.catalogId});
 assert.equal(h.reads.length,1);
 h.setQueuedBook({entries,spellLearning:null});
 h.setKey('hero:2');h.setInFlight(false);
 assert.equal(h.updateResources(true),true);
 assert.equal(h.reads[0][2](),true);
 assert.equal(name,'Описание и отметка: Заклинание 1');
 h.click('',{personalSpell:entry.catalogId});
 assert.equal(h.edits.length,1);
 h.setKey('other:1');
 assert.equal(h.reads[0][2](),false);
});


test('book retry distinguishes empty list from no matches',async()=>{
 const h=harness();h.view();h.tasks.shift()();h.requests[0].reject(new Error('<offline>'));await settle();assert.match(h.region.innerHTML,/&lt;offline&gt;/);h.click('personal-spell-retry');h.requests[1].resolve({entries:[]});await settle();assert.match(h.region.innerHTML,/книга пока пуста/);
 h.setKey('hero:1');h.view();h.tasks.shift()();h.requests[2].resolve({entries:[item()]});await settle();h.search('missing');assert.match(h.region.innerHTML,/Заклинания не найдены/);
});

test('book retry keeps focus across a failed repeat and moves to loaded results only on success',async()=>{
 const h=harness();
 assert.match(h.view(),/id="personal-spell-results" role="region"[^>]*tabindex="-1"/);
 h.tasks.shift()();
 h.requests[0].reject(new Error('Unavailable'));
 await settle();
 assert.equal(h.focusCount(),0);
 h.focusControl('personal-spell-retry');
 h.click('personal-spell-retry');
 assert.equal(h.activeControl(),'personal-spell-retry');
 assert.match(h.region.innerHTML,/aria-disabled="true">Повторяем…/);
 h.click('personal-spell-retry');
 assert.equal(h.requests.length,2);
 h.requests[1].reject(new Error('Still unavailable'));
 await settle();
 assert.match(h.region.innerHTML,/Still unavailable/);
 assert.match(h.region.innerHTML,/aria-disabled="false">Повторить/);
 assert.equal(h.activeControl(),'personal-spell-retry');
 h.click('personal-spell-retry');
 h.requests[2].resolve({spellLearning:'known',entries:[item(0)]});
 await settle();
 assert.equal(h.renders(),0);
 assert.equal(h.focusCount(),1);
 assert.equal(h.activeControl(),'personal-spell-results');
 assert.match(h.region.innerHTML,/Заклинание 0/);
});

test('retry reveals the first title only if focus stayed on retry',async()=>{
 for(const leave of [false,true]){
  const revealed=[];
  const h=harness(false,true,undefined,el=>revealed.push(el));
  h.view();h.tasks.shift()();h.requests[0].reject(new Error('Unavailable'));await settle();
  h.focusControl('personal-spell-retry');
  h.click('personal-spell-retry');
  const card={dataset:{personalSpell:'spell:0'},focus:()=>h.focusControl('first')};
  if(leave)h.focusControl('search');
  h.region.querySelectorAll=selector=>selector==='[data-personal-spell]'?[card]:[];
  h.requests[1].resolve({spellLearning:'known',entries:[item(0)]});await settle();
  assert.equal(h.activeControl(),leave?'search':'first');
  assert.deepEqual(revealed,leave?[]:[card]);
 }
});

test('book pagination keeps the direction focused until an end of the list',async()=>{
 const h=harness();h.view();h.tasks.shift()();
 h.requests[0].resolve({entries:Array.from({length:29},(_,i)=>item(i))});
 await settle();
 for(const [click,active,range] of [
  ['next','next','13–24'],
  ['next','prev','25–29'],
  ['prev','prev','13–24'],
  ['prev','next','1–12'],
 ]){
  h.click('personal-spell-'+click);
  assert.equal(h.activeControl(),'personal-spell-'+active);
  assert.ok(h.region.innerHTML.includes(range+' из 29'));
 }
});

test('a late change of learning mode does not repaint another screen',async()=>{
 const h=harness();h.view();h.tasks.shift()();
 h.setMounted(false);
 h.focusControl('character-stats');
 h.requests[0].resolve({spellLearning:'known',entries:[item(0)]});
 await settle();
 assert.equal(h.renders(),0);
 assert.equal(h.activeControl(),'character-stats');
 h.setMounted(true);
 assert.match(h.view(),/Известно/);
});


test('late learning mode updates choices without replacing a focused search and its draft',async()=>{
 const h=harness(true);h.view();h.tasks.shift()();
 h.fields.q.value='Огнен';
 h.draft('Огнен','all');
 h.focusControl('book-search-draft');
 h.requests[0].resolve({spellLearning:'known',entries:[item(0)]});
 await settle();
 assert.equal(h.renders(),0);
 assert.equal(h.activeControl(),'book-search-draft');
 assert.equal(h.fields.q.value,'Огнен');
 assert.match(h.fields.scope.innerHTML,/<option value="all" selected>Все/);
 assert.doesNotMatch(h.fields.scope.innerHTML,/value="prepared"/);
 assert.match(h.view(),/value="Огнен"/);
});

test('saving a book mark returns focus only in the same character context',async()=>{
 const h=harness();
 h.view();h.tasks.shift()();
 h.requests[0].resolve({entries:[item(0)]});
 await settle();
 h.click('',{personalSpell:'spell:0'});
 const afterSave=h.edits[0][2];
 h.focusBody();
 afterSave();
 assert.equal(h.focusCount(),1);
 h.setKey('other:0');
 h.focusBody();
 afterSave();
 assert.equal(h.focusCount(),1);
});

test('unfinished search survives rerenders and same-character updates but resets when switching hero',async()=>{
 const h=harness();h.view();h.tasks.shift()();h.requests[0].resolve({entries:[item()]});await settle();h.draft('Магия <draft>','prepared','0');
 assert.match(h.view(),/value="Магия &lt;draft&gt;"/);assert.match(h.view(),/value="prepared" selected/);assert.match(h.view(),/value="0" selected/);assert.match(h.region.innerHTML,/Заклинание 0/);
 h.setKey('hero:1');assert.match(h.view(),/Магия &lt;draft&gt;/);h.setKey('other:0');assert.doesNotMatch(h.view(),/draft/);assert.match(h.view(),/value="prepared" selected/);
});

test('book captures expanded filters before a repaint and ignores the previous hero’s view',()=>{
 const h=harness(true);
 assert.match(h.view(),/<details class="book-filters">/);
 h.captureFilters(true);
 h.draft('Свет','prepared','0');
 h.setKey('hero:1');
 const returned=h.view();
 assert.match(returned,/<details class="book-filters" open>/);
 assert.match(returned,/value="Свет"/);
 h.captureFilters(false);
 assert.match(h.view(),/<details class="book-filters">/);
 h.captureFilters(true);
 h.setKey('different:0');
 h.captureFilters(true);
 assert.match(h.view(),/<details class="book-filters">/);
 h.captureFilters(null);
 assert.doesNotMatch(h.view(),/<details class="book-filters" open>|value="Свет"/);
});

test('personal ritual and concentration filters intersect and do not treat unknown metadata as false',async()=>{
 const h=harness();h.view();h.tasks.shift()();const a=item(0),b=item(1),unknown=item(2);b.entry.spell.concentration=true;delete unknown.entry.spell;
 h.requests[0].resolve({entries:[a,b,unknown]});await settle();h.search('','all','',{ritual:'true',concentration:'false'});assert.match(h.region.innerHTML,/Найдено: 1</);assert.match(h.region.innerHTML,/Заклинание 0/);assert.doesNotMatch(h.region.innerHTML,/Заклинание 1|Заклинание 2/);
 h.draft('','all','',{ritual:'false',concentration:'true'});assert.match(h.view(),/value="false" selected/);h.setKey('hero:1');assert.match(h.view(),/value="true" selected/);
 h.tasks.shift()();h.requests[1].resolve({entries:[a,b,unknown]});await settle();assert.match(h.region.innerHTML,/Заклинание 0/);
 h.search('','all','',{ritual:'false'});assert.match(h.region.innerHTML,/Заклинания не найдены/);h.click('personal-spell-reset');assert.doesNotMatch(h.view(),/value="false" selected|value="true" selected/);
 h.setKey('other:0');h.search('stale','prepared','0',{concentration:'true'});assert.doesNotMatch(h.view(),/stale|value="true" selected/);
});

test('book labels only writable cards as editable',async()=>{
 for(const canEdit of [false,true]){
  const h=harness(true,canEdit);h.view();h.tasks.shift()();
  h.requests[0].resolve({entries:[item(1),{...item(3),status:'prepared',alwaysPrepared:true}]});await settle();
  assert.match(h.region.innerHTML,canEdit?/aria-label="Описание и отметка: Заклинание 1"/:/aria-label="Описание: Заклинание 1"/);
  assert.match(h.region.innerHTML,/aria-label="Описание: Заклинание 3"/);
 }
});

test('book distinguishes same-name buttons without changing names when results are filtered',async()=>{
 const h=harness();h.view();h.tasks.shift()();
 const disguise=item(1),seeming=item(2),sameCircle=item(3),other=item(4);
 disguise.entry.name={ru:'Маскировка',en:'Disguise Self'};
 seeming.entry.name={ru:'Маскировка',en:'Seeming'};
 seeming.entry.spell.level=5;
 sameCircle.entry.name={ru:'Маскировка',en:'Another & Mask'};
 sameCircle.entry.spell.level=1;
 sameCircle.alwaysPrepared=true;
 h.requests[0].resolve({entries:[disguise,seeming,sameCircle,other]});
 await settle();
 const labels=/data-personal-spell="([^"]+)"\s+aria-label="([^"]+)"/g;
 const readLabels=()=>Object.fromEntries([...h.region.innerHTML.matchAll(labels)].map(([,id,label])=>[id,label]));
 const expected={
  'spell:1':'Описание и отметка: Маскировка · 1 круг · Disguise Self',
  'spell:2':'Описание и отметка: Маскировка · 5 круг',
  'spell:3':'Описание: Маскировка · 1 круг · Another &amp; Mask',
  'spell:4':'Описание и отметка: Заклинание 4'
 };
 assert.deepEqual(readLabels(),expected);
 h.search('Disguise Self','all');
 assert.deepEqual(readLabels(),{'spell:1':expected['spell:1']});
 h.setQueuedBook({entries:[seeming,other],spellLearning:null});
 h.setKey('hero:1');
 assert.equal(h.updateResources(true),true);
 h.search('','all');
 assert.deepEqual(readLabels(),{
  'spell:2':'Описание и отметка: Маскировка',
  'spell:4':expected['spell:4']
 });
});

test('book distinguishes exact translations from separate sources and stable copies within a source',async()=>{
 const h=harness();h.view();h.tasks.shift()();
 const original=item(0),firstCopy=item(3),secondCopy=item(6);
 for(const spell of [original,firstCopy,secondCopy]){
  spell.entry.name={ru:'Волшебная рука',en:'Mage Hand'};
 }
 original.entry.source={title:'SRD 5.1'};
 for(const spell of [firstCopy,secondCopy])spell.entry.source={title:'Личные заметки <3'};
 h.requests[0].resolve({entries:[secondCopy,original,firstCopy]});
 await settle();
 const labels=/data-personal-spell="([^"]+)"\s+aria-label="([^"]+)"/g;
 const readLabels=()=>Object.fromEntries([...h.region.innerHTML.matchAll(labels)].map(([,id,label])=>[id,label]));
 const expected={
  'spell:0':'Описание и отметка: Волшебная рука · Заговор · Mage Hand · SRD 5.1',
  'spell:3':'Описание и отметка: Волшебная рука · Заговор · Mage Hand · Личные заметки &lt;3 · Карточка 1',
  'spell:6':'Описание и отметка: Волшебная рука · Заговор · Mage Hand · Личные заметки &lt;3 · Карточка 2'
 };
 assert.deepEqual(readLabels(),expected);
 h.setQueuedBook({entries:[original,firstCopy,secondCopy],spellLearning:null});
 h.setKey('hero:1');
 assert.equal(h.updateResources(true),true);
 assert.deepEqual(readLabels(),expected);
});

test('book groups cards by circle and keeps a single accessible reader with short facts',async()=>{
 const h=harness();h.view();h.tasks.shift()();const a=item(2),b=item(1),c=item(0);a.entry.text='<script>unsafe</script>';h.requests[0].resolve({entries:[a,b,c]});await settle();
 const html=h.region.innerHTML;
 assert.ok(html.indexOf('Заклинание 0')<html.indexOf('Заклинание 1'));
 assert.ok(html.indexOf('Заклинание 1')<html.indexOf('Заклинание 2'));
 assert.match(html,/Заговоры/);
 assert.equal((html.match(/data-personal-spell=/g)||[]).length,3);
 assert.match(html,/book-spell-open[^>]*data-personal-spell="spell:0"\s+aria-label="Описание и отметка: Заклинание 0"/);
 assert.match(html,/aria-describedby="book-card-subtitle-spell:0 book-card-mark-spell:0 book-card-facts-spell:0 book-card-tags-spell:0"/);
 assert.match(html,/<small id="book-card-subtitle-spell:0">Magic 0 · Школа не указана<\/small>/);
 assert.match(html,/<small>Время<\/small><span>&lt;action&gt;/);
 assert.match(html,/<small>Дистанция<\/small><span>60 фт/);
 assert.match(html,/<small>Длительность<\/small><span>1 минута/);
 assert.doesNotMatch(html,/<details|Читать и изменить|<script>|\[object Object\]/);
});


test('book starts with prepared spells, explicit scope changes retain query and reset restores prepared',async()=>{
 const h=harness(true);assert.match(h.view(),/data-book-scope="prepared" aria-pressed="true"/);h.tasks.shift()();h.requests[0].resolve({entries:[item(0),item(1),item(2)]});await settle();assert.match(h.region.innerHTML,/Заклинание 1/);assert.doesNotMatch(h.region.innerHTML,/Заклинание 0|Заклинание 2/);
 h.click('',{bookScope:'all'});h.view();h.search('Magic 2','all');assert.match(h.region.innerHTML,/Заклинание 2/);h.click('',{bookScope:'prepared'});h.view();h.search('Magic 2','prepared');assert.match(h.region.innerHTML,/В этом разделе совпадений нет.*«Изучено» \(1\)/);
 h.click('personal-spell-reset');assert.match(h.view(),/data-book-scope="prepared" aria-pressed="true"/);assert.match(h.view(),/book-spell-card/);assert.doesNotMatch(h.view(),/catalog-card/);
});

test('scope and reset synchronize the open filter without a full page render',async()=>{
 const h=harness(true);h.view();h.tasks.shift()();h.requests[0].resolve({entries:[item(0),item(1)]});await settle();
 const baseline=h.renders();
 h.draft('Magic 0','prepared','0',{ritual:'true'});
 h.click('',{bookScope:'all'});
 assert.equal(h.fields.scope.value,'all');
 assert.equal(h.fields.q.value,'Magic 0');
 assert.equal(h.fields.level.value,'0');
 assert.equal(h.fields.ritual.value,'true');
 assert.match(h.region.innerHTML,/Заклинание 0/);
 h.click('personal-spell-reset');
 assert.equal(h.fields.scope.value,'prepared');
 for(const name of ['q','level','ritual','concentration'])assert.equal(h.fields[name].value,'');
 assert.doesNotMatch(h.region.innerHTML,/Заклинание 0/);
 assert.equal(h.renders(),baseline);
});

test('known caster book merges legacy prepared and known without rewriting edit status',async()=>{
 const h=harness(true);h.view();h.tasks.shift()();h.requests[0].resolve({spellLearning:'known',entries:[item(0),item(1)]});await settle();
 assert.match(h.region.innerHTML,/Заклинание 0/);assert.match(h.region.innerHTML,/Заклинание 1/);
 const html=h.view();assert.doesNotMatch(html,/Подготовлено|подготовка|Изучено/);assert.match(html,/Известно/);
 h.click('',{personalSpell:'spell:1'});assert.equal(h.edits[0][1],'prepared');
 h.click('personal-spell-reset');assert.match(h.view(),/data-book-scope="known" aria-pressed="true"/);
 h.setKey('cleric:0');h.view();h.tasks.shift()();h.requests[1].resolve({spellLearning:'prepared',entries:[item(0),item(1)]});await settle();
 assert.match(h.view(),/Подготовлено/);assert.doesNotMatch(h.region.innerHTML,/Заклинание 0/);
});

test('always-prepared spell badge remains visible in the prepared book',async()=>{
 const h=harness(true);h.view();h.tasks.shift()();h.requests[0].resolve({spellLearning:'prepared',entries:[{...item(1),alwaysPrepared:true},item(3)]});await settle();assert.match(h.region.innerHTML,/Постоянно подготовлено/);assert.match(h.region.innerHTML,/Заклинание 1/);assert.match(h.region.innerHTML,/Заклинание 3/);assert.match(h.view(),/постоянную подготовку задаёт умение класса/);
});

test('a settled same-hero change adopts new book records without replacing or rereading the search',async()=>{
 const h=harness(true),entries=[item(1)];
 h.setWorkspaceMode('prepared');
 h.view();
 h.tasks.shift()();
 h.requests[0].resolve({spellLearning:'prepared',entries});
 await settle();
 h.draft('Незавершённый запрос','prepared');
 h.captureFilters(true);
 h.focusControl('search');
 const next={spellLearning:'prepared',entries:[...entries,{...item(3),alwaysPrepared:true}]};
 h.setKey('hero:1');h.setQueuedBook(next);

 assert.equal(h.updateResources(),false);
 assert.doesNotMatch(h.region.innerHTML,/Заклинание 3/);
 assert.equal(h.updateResources(true),true);
 assert.match(h.region.innerHTML,/Заклинание 3/);
 assert.match(h.region.innerHTML,/Постоянно подготовлено/);
 assert.match(h.view(),/value="Незавершённый запрос"/);
 assert.equal(h.activeControl(),'search');
 assert.equal(h.requests.length,1);
 assert.equal(h.renders(),0);

 h.setKey('hero:2');h.setQueuedBook({spellLearning:'known',entries:[item(0)]});
 assert.equal(h.updateResources(true),true);
 assert.match(h.view(),/data-book-scope="known" aria-pressed="true"/);
 assert.match(h.view(),/value="Незавершённый запрос"/);
 assert.match(h.region.innerHTML,/Заклинание 0/);
 assert.equal(h.activeControl(),'search');

 h.setKey('another-hero:1');
 assert.equal(h.updateResources(true),false);
});

test('a settled book change restores the page button or focuses the results if it disappears',async()=>{
 const h=harness(),entries=Array.from({length:14},(_,index)=>item(index));
 h.view();h.tasks.shift()();h.requests[0].resolve({entries});await settle();
 let markup=h.region.innerHTML;
 Object.defineProperty(h.region,'innerHTML',{get:()=>markup,set(value){
  if(h.activeControl()==='personal-spell-next')h.focusBody();
  markup=value;
 }});
 h.focusControl('personal-spell-next');
 h.setKey('hero:1');h.setQueuedBook({entries:[...entries,item(14)]});
 assert.equal(h.updateResources(true),true);
 assert.equal(h.activeControl(),'personal-spell-next');
 assert.match(markup,/Найдено: 15/);

 h.setKey('hero:2');h.setQueuedBook({entries:[item(0)]});
 assert.equal(h.updateResources(true),true);
 assert.equal(h.activeControl(),'personal-spell-results');
 assert.match(markup,/Найдено: 1/);
});

test('a matching resource snapshot keeps the open book current without rendering the list again',async()=>{
 const h=harness(),entries=[item(1),item(2)];
 h.view();h.tasks.shift()();h.requests[0].resolve({entries});await settle();
 const displayed=h.region.innerHTML;
 const projected={spellLearning:null,entries:structuredClone(entries)};
 h.setKey('hero:1');h.setQueuedBook(projected);
 assert.equal(h.updateResources(),true);
 assert.equal(h.region.innerHTML,displayed);
 assert.equal(h.tasks.length,0);
 h.click('',{personalSpell:'spell:1'});
 assert.equal(h.edits[0][0].id,'spell:1');

 h.setKey('hero:2');h.setQueuedBook({...projected,entries:[{...entries[0],status:'known'},entries[1]]});
 assert.equal(h.updateResources(),false);
 h.click('',{personalSpell:'spell:1'});
 assert.equal(h.edits.length,1);
 h.setQueuedBook({...projected,spellLearning:'known'});
 assert.equal(h.updateResources(),false);
 h.setQueuedBook(null);
 assert.equal(h.updateResources(),false);
 h.setKey('another-hero:1');h.setQueuedBook(projected);
 assert.equal(h.updateResources(),false);
});

test('cold known book uses trusted workspace scopes and waits for the resource reply before fetching',async()=>{
 const h=harness(true);
 h.setWorkspaceMode('known');
 h.setInFlight(true);
 const html=h.view();
 assert.match(html,/data-book-scope="known" aria-pressed="true"/);
 assert.doesNotMatch(html,/data-book-scope="prepared"/);
 assert.match(html,/aria-busy="true"/);
 assert.equal(h.tasks.length,0);
 h.setInFlight(false);
 h.setKey('hero:1');
 assert.equal(h.updateResources(true),true);
 h.requests[0].resolve({spellLearning:'known',entries:[item()]});
 await settle();
 assert.match(h.region.innerHTML,/data-personal-spell="spell:0"/);
 assert.equal(h.renders(),0);
 h.setKey('another:0');
 assert.equal(h.updateResources(true),false);
});

test('a projected book remains usable without waiting for a resource update to settle',async()=>{
 const h=harness(true);
 h.setWorkspaceMode('known');
 h.setInFlight(true);
 h.setQueuedBook({spellLearning:'known',entries:[item()]});
 h.view();
 assert.equal(h.tasks.length,1);
 h.tasks.shift()();
 h.requests[0].resolve({spellLearning:'known',entries:[item()]});
 await settle();
 assert.match(h.region.innerHTML,/data-personal-spell="spell:0"/);
});

test('a cold book opens after replay confirms an unchanged revision and preserves the draft field',async()=>{
 const h=harness(true);
 h.setKey('hero:1');
 h.setInFlight(true);
 h.captureFilters(true);
 assert.match(h.view(),/Книга появится после подтверждения/);
 assert.equal(h.tasks.length,0);
 h.draft('Shield','all');
 h.focusControl('personal-spell-search');
 h.setInFlight(false);
 assert.equal(h.updateResources(true),true);
 h.requests[0].resolve({entries:[item(1)]});
 await settle();
 assert.match(h.region.innerHTML,/data-personal-spell="spell:1"/);
 assert.match(h.view(),/value="Shield"/);
 assert.equal(h.activeControl(),'personal-spell-search');
 assert.equal(h.renders(),0);
});

test('search selection resumes before the first keystroke but never overrides a pointer, blur or changed value',()=>{
 for(const mode of ['frame','keydown','pointerdown','blur','changed']){
  const field=Object.assign(new EventTarget(),{value:'Луч огня',scrollWidth:200,
   setSelectionRange(start,end,direction){this.selectionStart=start;this.selectionEnd=end;this.selectionDirection=direction;}});
  let run;
  const ctx=vm.createContext({document:{activeElement:field},requestAnimationFrame:fn=>run=fn,AbortController});
  vm.runInContext(uiSource,ctx);
  vm.runInContext('SkazUI.restoreQuery',ctx)(field,{value:field.value,start:4,end:8,direction:'backward',scrollLeft:0});
  if(mode==='pointerdown')field.dispatchEvent(new Event(mode));
  field.dispatchEvent(new Event('focus'));
  field.setSelectionRange(0,8,'forward');
  if(mode==='changed')field.value='Лучи дня';
  if(mode==='blur'||mode==='keydown')field.dispatchEvent(new Event(mode));
  if(mode==='keydown')assert.equal(field.selectionStart,4);
  run?.();
  const resumed=mode==='keydown'||mode==='frame';
  assert.equal(field.selectionStart,resumed?4:0,mode);
  assert.equal(field.scrollLeft,resumed?200:0,mode);
  field.setSelectionRange(2,2,'none');run?.();
  assert.equal(field.selectionStart,2);
 }
});

test('book restores a matching selection once without focusing or overwriting another search',()=>{
 const h=harness();h.view();
 const ranges=[];
 const input={value:'Луч огня',setSelectionRange:(...args)=>ranges.push(args)};
 Object.assign(h.fields.q,{value:input.value,selectionStart:4,selectionEnd:8,selectionDirection:'backward',scrollLeft:17});
 h.captureFilters(true);h.restoreFilters(input);h.restoreFilters(input);
 assert.equal(input.scrollLeft,17);
 assert.deepEqual(ranges,[[4,8,'backward']]);
 h.captureFilters(true);input.value='Свет';h.restoreFilters(input);
 assert.equal(input.value,'Свет');
 h.captureFilters(true);h.setKey('different:0');h.view();
 input.value='Луч огня';h.restoreFilters(input);
 assert.equal(ranges.length,1);
});

test('only casting conditions beyond three short lines span the book card, escaping text',async()=>{
 const h=harness();h.view();h.tasks.shift()();
 const a=item(0),b=item(1);
 a.entry.spell.castingTime='а'.repeat(36);
 b.entry.spell.castingTime='б'.repeat(34)+'<x>';
 h.requests[0].resolve({entries:[a,b]});await settle();
 const html=h.region.innerHTML;
 assert.equal(html.match(/data-long-casting/g)?.length,1);
 assert.ok(html.indexOf('а'.repeat(36))>=0&&html.indexOf('а'.repeat(36))<html.indexOf('data-long-casting'));
 assert.match(html,/б{34}&lt;x&gt;/);
});
