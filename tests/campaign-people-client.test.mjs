import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const source=readFileSync(new URL('../client/campaign-people.js',import.meta.url),'utf8');
const uiSource=readFileSync(new URL('../client/ui.js',import.meta.url),'utf8');
const renderer=source.slice(source.indexOf('  const renderedMarkup='),source.indexOf('  function draw(){'));

test('campaign card refresh follows the last focused action, preserving manual scroll and later choices',async()=>{
 const load=source.slice(source.indexOf('  async function load('),source.indexOf('  function sectionMarkup('));
 const document={body:{},activeElement:null};
 const outside={},shown=[];
 const button=(target,linkKind='quest')=>({
  dataset:{campaignAction:'reference',target,linkKind},isConnected:true,
  focus(options){assert.equal(options.preventScroll,true);document.activeElement=this;}
 });
 const heading=button('heading'), right=button('same');
 const content={
  contains:item=>item!==outside,
  querySelectorAll:()=>[button('other'),button('same','place'),right]
 };
 const ctx=vm.createContext({
  rootActive:()=>true,api:()=>({scope:()=>({}),person:async()=>({person:{}})}),
  view:{section:'people',selectedId:'ren',query:''},serial:0,current:ticket=>ticket===ctx.serial,
  loading:false,failure:'',result:null,historyWaiting:false,navigationFocus:null,document,
  el:id=>id==='campaign-content'?content:heading,references:async()=>({}),
  workspaceControlVisible:item=>!item.hidden,revealReadingFocus:item=>shown.push(item),
  draw(){
   if(ctx.loading||document.activeElement===outside)return;
   document.activeElement.isConnected=false;
   document.activeElement=document.body;
  }
 });
 vm.runInContext(load,ctx);
 async function finish(item){
  document.activeElement=button('initial');
  const pending=vm.runInContext('load({holdResults:true})',ctx);
  document.activeElement=item;
  await pending;
  return document.activeElement;
 }
 assert.equal(await finish(button('same')),right);
 assert.equal(await finish(outside),outside);
 assert.equal(await finish({...button('same'),hidden:true}),right);
 assert.equal(await finish(button('gone')),heading);
 assert.deepEqual(shown,[right,heading]);

 // The same delayed refresh can replace a result button in the list.
 ctx.view.selectedId=null;
 const query=button('query'),anchor=button('anchor');
 ctx.el=id=>({'campaign-content':anchor,'campaign-people-results':content,'campaign-query':query,'campaign-section-heading':heading})[id];
 shown.length=0;
 assert.equal(await finish(button('same')),right);
 assert.equal(await finish(button('gone')),query);
 assert.equal(await finish({...button('gone'),hidden:true}),anchor);
 assert.equal(await finish({...button('same'),hidden:true}),anchor);
 assert.equal(await finish(outside),outside);
 assert.deepEqual(shown,[right,query]);
});

test('campaign navigation restores focus only while its initiating focus still belongs to this request',async()=>{
 const load=source.slice(source.indexOf('  async function load('),source.indexOf('  function sectionMarkup('));
 const reads=[], moves=[];
 const nav={}, query={};
 const document={activeElement:nav,body:{}};
 const target=name=>({dataset:{target:'ren'},focus({preventScroll}){
  assert.equal(preventScroll,true);
  moves.push(name);
  document.activeElement=this;
 }});
 const heading=target('heading'), opener=target('opener');
 const ctx=vm.createContext({
  rootActive:()=>true,root:{querySelectorAll:()=>[opener]},
  api:()=>({scope:()=>({})}),
  view:{section:'people',selectedId:null,query:''},
  serial:0,current:ticket=>ticket===ctx.serial,loading:false,failure:'',result:null,historyWaiting:false,
  navigationFocus:null,listTrigger:'ren',listScroll:120,document,
  window:{scrollTo:options=>moves.push(options.top)},
  el:id=>({'campaign-section-heading':heading,'campaign-query':query})[id],
  draw(){},references:()=>{const read=Promise.withResolvers();reads.push(read);return read.promise;},
 });
 vm.runInContext(load,ctx);
 const start=()=>vm.runInContext('load()',ctx);
 const navigate=destination=>{
  document.activeElement=nav;
  ctx.navigationFocus={origin:nav,destination};
  return start();
 };
 const finish=async(pending,index)=>{
  reads[index].resolve({people:[]});
  await pending;
 };
 let pending=navigate('heading');
 await finish(pending,0);
 assert.deepEqual(moves,['heading']);

 pending=navigate('heading');
 document.activeElement=query;
 await finish(pending,1);
 assert.equal(document.activeElement,query);
 assert.deepEqual(moves,['heading']);

 const previous=navigate('list');
 const refresh=vm.runInContext('load({holdResults:false})',ctx);
 await finish(refresh,3);
 await finish(previous,2);
 assert.deepEqual(moves,['heading',120,'opener']);

 const back=navigate('list');
 document.activeElement=query;
 ctx.navigationFocus=null;
 const search=start();
 await finish(search,5);
 await finish(back,4);
 assert.equal(document.activeElement,query);
 assert.deepEqual(moves,['heading',120,'opener']);
});

test('retry follows the person by ID, falls back to the query and respects new input',async()=>{
 const load=source.slice(source.indexOf('  async function load('),source.indexOf('  function sectionMarkup('));
 for(const scenario of ['moved','missing','typing','unrelated']){
  const document={body:{},activeElement:null};
  const control=id=>({dataset:{target:id},focus(){document.activeElement=this;}});
  const input=control('input'),person=control('person'),other=control('other'),content=control('content');
  const notice={querySelector:()=>ctx.retry,hasAttribute:()=>false};
  const positions=[],revealed=[];
  let read;
  const ctx=vm.createContext({
   document,rootActive:()=>true,root:{querySelectorAll:()=>scenario==='missing'?[other]:[person,other]},
   api:()=>({scope:()=>({})}),view:{section:'people',selectedId:null,query:'test'},
   serial:0,current:ticket=>ticket===ctx.serial,loading:false,failure:'',result:null,historyWaiting:false,
   navigationFocus:scenario==='unrelated'?null:{origin:document.body,destination:'list'},
   listTrigger:'person',listScroll:86,window:{scrollTo:options=>positions.push(options.top)},
   el:id=>({'campaign-notice':notice,'campaign-content':content,'campaign-query':input})[id],
   revealReadingFocus:target=>revealed.push(target),
   draw(){
    if(ctx.retry&&document.activeElement===ctx.retry)document.activeElement=document.body;
    ctx.retry=ctx.failure?control('retry'):null;
   },
   references:()=>{read=Promise.withResolvers();return read.promise;},
  });
  vm.runInContext(load,ctx);
  document.activeElement=document.body;
  const retry=()=>vm.runInContext('load({holdResults:true,retry})',ctx);
  for(let i=0;i<2;i++){
   const pending=i?retry():vm.runInContext('load()',ctx);
   read.reject({status:503,message:'Try again'});
   await pending;
   if(!i&&scenario==='unrelated'){
    assert.equal(document.activeElement,document.body);
    ctx.retry.focus();
   }
   assert.equal(document.activeElement,ctx.retry);
   assert.deepEqual(positions,[]);
  }
  const pending=retry();
  if(scenario==='typing')input.focus();
  read.resolve({people:[]});
  await pending;
  const expected={moved:person,missing:input,typing:input,unrelated:content}[scenario];
  assert.equal(document.activeElement,expected);
  const resumed=scenario==='moved'||scenario==='missing';
  assert.deepEqual(positions,resumed?[86]:[]);
  if(resumed)assert.equal(revealed.at(-1),expected);
  assert.equal(ctx.navigationFocus,null);
 }
});

test('campaign editor restores a lost action focus without overriding another control',()=>{
 const sourceStart=source.indexOf('  function restoreEditorActionFocus(');
 const sourceEnd=source.indexOf('  async function submitEditor(',sourceStart);
 assert.ok(sourceStart>=0&&sourceEnd>sourceStart);
 const submit={}, cancel={}, body={};
 const document={body,activeElement:submit};
 const reconcile={focus(){document.activeElement=this;}};
 let revealed=0;
 const context=vm.createContext({document,submit,reconcile,revealWorkspaceDialogControl(options){
  assert.equal(options.resized,true);
  assert.equal(document.activeElement,reconcile);
  revealed++;
 }});
 vm.runInContext(source.slice(sourceStart,sourceEnd),context);
 const recover=()=>vm.runInContext('restoreEditorActionFocus(submit,reconcile)',context);

 recover();
 assert.equal(document.activeElement,reconcile);
 document.activeElement=body;
 recover();
 assert.equal(document.activeElement,reconcile);
 document.activeElement=cancel;
 recover();
 assert.equal(document.activeElement,cancel);
 document.activeElement=body;
 vm.runInContext('restoreEditorActionFocus(null,reconcile)',context);
 assert.equal(document.activeElement,body);
 assert.equal(revealed,2);
});

test('campaign search keeps mounted results through a background read and clears them on denial',()=>{
 const replacements=[];
 const region={
  busy:'',
  setAttribute(name,value){if(name==='aria-busy')this.busy=value;},
  set innerHTML(markup){replacements.push(markup);}
 };
 const state={people:[{name:'Картограф Рен'}]};
 const sandbox=vm.createContext({
  el:id=>id==='campaign-people-results'?region:null,
  result:state,
  loading:false,
  view:{query:''},
  matchingPeople:people=>people.map(person=>person.name).join(','),
  note:text=>'<p>'+text+'</p>'
 });

 vm.runInContext(renderer+'\ndrawResults(true);',sandbox);
 assert.equal(replacements.length,1);
 assert.match(replacements[0],/Картограф Рен/);

 sandbox.loading=true;
 vm.runInContext('drawResults(true);',sandbox);
 assert.equal(region.busy,'true');
 assert.equal(replacements.length,1);

 sandbox.result=structuredClone(state);
 sandbox.loading=false;
 vm.runInContext('drawResults(true);',sandbox);
 assert.equal(region.busy,'false');
 assert.equal(replacements.length,1);

 sandbox.result={people:[{name:'Дозорный Май'}]};
 vm.runInContext('drawResults(true);',sandbox);
 assert.equal(replacements.length,2);
 assert.match(replacements[1],/Дозорный Май/);

 sandbox.result=null;
 vm.runInContext('drawResults(true);',sandbox);
 assert.deepEqual(replacements.slice(2),['']);
});

test('people search keeps the current list while dispatching a new query',()=>{
 const search=source.slice(source.indexOf('  function search('),source.indexOf('  function openReference('));
 const form={id:'campaign-search'}, query={value:'  Лоцман  '};
 const params=[];
 const sandbox=vm.createContext({
  form,query,el:id=>id==='campaign-query'?query:null,
  result:{people:[{name:'Проводник'}]},view:{query:''},navigationFocus:{},
  load:options=>params.push(options.holdResults), prevented:()=>params.push('submit'),
 });
 vm.runInContext(search+"\nsearch({target:form,preventDefault:prevented});",sandbox);
 assert.equal(sandbox.view.query,'Лоцман');
 assert.equal(sandbox.navigationFocus,null);
 assert.deepEqual(params,['submit',true]);
 sandbox.result=null;
 vm.runInContext('search({target:form,preventDefault:prevented});',sandbox);
 assert.deepEqual(params,['submit',true,'submit',false]);
});
test('campaign route version tracks actual section and person changes within the same workspace',()=>{
 const navigate=source.slice(source.indexOf('  function selectView('),source.indexOf('  function search('));
 const sandbox=vm.createContext({
  sections:{overview:{},people:{}},view:{section:'overview',selectedId:null},routeVersion:0,listDraft:null,el:()=>null,
  history:null,historyWaiting:false,result:null,failure:'',document:{activeElement:null},draw(){},load(){}
 });
 vm.runInContext(uiSource,sandbox);
 vm.runInContext(navigate,sandbox);
 for(const [call,version] of [
  ["navigate('unknown')",0], ["navigate('overview')",0], ["navigate('people')",1],
  ["navigate('people','ren')",2], ["navigate('people','ren')",2],
  ["navigate('people')",3], ["navigate('overview')",4]
 ]){
  vm.runInContext(call,sandbox);
  assert.equal(sandbox.routeVersion,version,call);
 }
});

test('campaign people keeps draft separate from applied search on a card round trip and clears it on a section change',()=>{
 const navigate=source.slice(source.indexOf('  function selectView('),source.indexOf('  function search('));
 const view={section:'people',selectedId:null,query:'река'};
 let field;
 const draws=[];
 const sandbox=vm.createContext({
  sections:{people:{},journal:{}},view,listDraft:null,el:()=>field,
  document:{activeElement:null},history:null,historyWaiting:false,result:null,failure:'',
  draw(){field=view.section==='people'&&!view.selectedId?{
   value:view.query,setSelectionRange(start,end,direction){this.selection=[start,end,direction];}
  }:null;},
  load(){draws.push([view.query,field?.value]);}
 });
 vm.runInContext(uiSource,sandbox);
 vm.runInContext(navigate,sandbox);
 for(const back of ["navigate('people',null,'list')","navigate('people')"]){
  field={value:' новый ',selectionStart:1,selectionEnd:6,selectionDirection:'backward'};
  vm.runInContext("navigate('people','ren')",sandbox);
  vm.runInContext(back,sandbox);
  assert.deepEqual(draws.at(-1),['река',' новый ']);
  assert.deepEqual(field.selection,[1,6,'backward']);
  assert.equal(sandbox.listDraft,null);
 }
 field={value:'временный',selectionStart:0,selectionEnd:1,selectionDirection:'none'};
 vm.runInContext("navigate('people','ren');navigate('journal');navigate('people')",sandbox);
 assert.equal(field.value,'река');
 assert.equal(sandbox.listDraft,null);
});

test('collapsed history distinguishes simultaneous edits by position without showing the private description',()=>{
 const render=source.slice(source.indexOf('  function cardHistoryRecords('),source.indexOf('  function cardHistoryActions('));
 const ctx=vm.createContext({
  changes:{edit:'Карточка исправлена'},esc:String,recordedDifference:()=> 'Закрытое описание',
  entries:[13,12].map(position=>({position,operation:'edit',createdAt:'2026-12-22T14:00:00Z'}))
 });
 const markup=vm.runInContext(render+'\ncardHistoryRecords(entries,{})',ctx);
 const summaries=[...markup.matchAll(/<summary>([\s\S]*?)<\/summary>/g)].map(match=>match[1]);
 assert.equal(summaries.length,2);
 for(const [index,label] of summaries.entries()){
  assert.ok(label.includes('№ '+(13-index)));
  assert.match(label,/Карточка исправлена/);
  assert.match(label,/22\.12\.2026/);
  assert.doesNotMatch(label,/Закрытое описание/);
 }
 assert.equal(markup.match(/Закрытое описание/g).length,4);
});

test('campaign history reveals the response to a tap only while its loading control is visible',async()=>{
 const load=source.slice(source.indexOf('  async function loadHistory('),source.indexOf('  function click('));
 for(const visible of [true,false]){
  const actions={contains:el=>el===actions,focus(){}};
  const calls=[];
  const first={focus:()=>calls.push('focus'),matches:()=>false};
  const ctx=vm.createContext({
   serial:1,view:{selectedId:'ren'},current:()=>true,history:null,historyWaiting:false,
   document:{activeElement:actions},el:id=>id.endsWith('actions')?actions:{querySelectorAll:()=>[first]},
   api:()=>({scope:()=>({}),history:async()=>({changes:[{position:1}]})}),
   drawCardHistory(){},workspaceControlVisible:()=>visible,revealReadingFocus:el=>calls.push(el)
  });
  await vm.runInContext(load+'\nloadHistory()',ctx);
  assert.deepEqual(calls,visible?['focus',first]:[]);
 }
});

test('campaign person history adds an older page without moving focus outside its actions',async()=>{
 const loadHistory=source.slice(source.indexOf('  async function loadHistory('),source.indexOf('  function click('));
 const read=Promise.withResolvers(), draws=[], focus=[];
 const outside={};
 const actions={
  contains:target=>target===actions,
  focus:()=>focus.push('actions'),
  querySelector:()=>({focus:()=>focus.push('retry')})
 };
 const sandbox=vm.createContext({
  serial:1, view:{selectedId:'ren'}, current:request=>request===1,
  history:{nextBeforePosition:2,changes:[{position:3}]}, historyWaiting:false,
  document:{activeElement:outside}, el:()=>actions,
  api:()=>({scope:()=>({}),history:()=>read.promise}),
  drawCardHistory:entries=>draws.push(entries)
 });
 vm.runInContext(loadHistory,sandbox);
 const pending=vm.runInContext('loadHistory(2)',sandbox);
 assert.equal(sandbox.historyWaiting,true);
 assert.equal(sandbox.history.changes.length,1);
 assert.deepEqual(draws,[undefined]);
 await vm.runInContext('loadHistory(2)',sandbox);
 read.resolve({changes:[{position:2},{position:1}],nextBeforePosition:null});
 await pending;
 assert.equal(sandbox.historyWaiting,false);
 assert.equal(JSON.stringify(sandbox.history.changes),'[{"position":3},{"position":2},{"position":1}]');
 assert.deepEqual(draws,[undefined,[{position:2},{position:1}]]);
 assert.deepEqual(focus,[]);
});

test('campaign person history ignores a reply after another campaign view starts loading',async()=>{
 const loadHistory=source.slice(source.indexOf('  async function loadHistory('),source.indexOf('  function click('));
 const read=Promise.withResolvers(), draws=[];
 const sandbox=vm.createContext({
  serial:1, view:{selectedId:'ren'}, history:null, historyWaiting:false,
  document:{activeElement:null}, el:()=>null,
  api:()=>({scope:()=>({}),history:()=>read.promise}),
  drawCardHistory:entries=>draws.push(entries)
 });
 vm.runInContext('const current=request=>request===serial;\n'+loadHistory,sandbox);
 const pending=vm.runInContext('loadHistory()',sandbox);
 vm.runInContext('serial++;historyWaiting=false;',sandbox);
 read.reject(new Error('Reply for the previous view'));
 await pending;
 assert.equal(sandbox.history,null);
 assert.deepEqual(draws,[undefined]);
});

test('recovering a different campaign card abandons the previous card history',async()=>{
 const selectView=source.slice(source.indexOf('  function selectView('),source.indexOf('  function navigate('));
 const loadHistory=source.slice(source.indexOf('  async function loadHistory('),source.indexOf('  function click('));
 const recoverPerson=source.slice(source.indexOf('  async function recoverPerson('),source.indexOf('  function recoveredFields('));
 const read=Promise.withResolvers(), draws=[], editor=[];
 const sandbox=vm.createContext({
  serial:1, view:{section:'people',selectedId:'person-a'}, routeVersion:0,
  history:null, historyWaiting:false, result:null, failure:'', loading:false,
  document:{activeElement:null}, el:()=>null, draw:()=>{},
  api:()=>({
   scope:()=>({}),
   history:()=>read.promise,
   pendingPerson:()=>({command:{operation:'edit',personId:'person-b',data:{}}}),
   person:async()=>({person:{id:'person-b'}})
  }),
  references:async()=>({}),
  drawCardHistory:entries=>draws.push(entries),
  openEditor:operation=>editor.push(operation),
  toast:error=>assert.fail(error)
 });
 vm.runInContext('const current=request=>request===serial;\n'+[selectView,loadHistory,recoverPerson].join('\n'),sandbox);
 const pending=vm.runInContext('loadHistory()',sandbox);
 await vm.runInContext('recoverPerson({isConnected:true})',sandbox);
 assert.equal(sandbox.routeVersion,1);
 assert.equal(sandbox.view.selectedId,'person-b');
 assert.equal(sandbox.historyWaiting,false);
 assert.deepEqual(editor,['edit']);
 read.resolve({changes:[{label:'История первой карточки'}]});
 await pending;
 assert.equal(sandbox.history,null);
 assert.deepEqual(draws,[undefined]);
});

test('campaign person history resumes a failed older page without retaining records on denial',async()=>{
 const actions=source.slice(source.indexOf('  function cardHistoryActions('),source.indexOf('  function card('));
 const loadHistory=source.slice(source.indexOf('  async function loadHistory('),source.indexOf('  function click('));
 for(const status of [undefined,429,503,403,404,409]){
  const error=Object.assign(new Error('Временная проверка'),{status});
  const entries=[{position:3}], seen=[];
  const sandbox=vm.createContext({
   serial:1, view:{selectedId:'ren'}, history:{changes:entries,nextBeforePosition:2}, historyWaiting:false,
   document:{activeElement:null}, el:()=>null, current:request=>request===1,
   api:()=>({scope:()=>({}),history:async(_scope,_id,before)=>{seen.push(before);throw error;}}),
   drawCardHistory:()=>{},esc:String,button:(_text,_action,id='')=>String(id)
  });
  vm.runInContext(actions+'\n'+loadHistory,sandbox);
  await vm.runInContext('loadHistory(2)',sandbox);
  const canRetry=status===undefined||status===429||status===503;
  assert.equal(sandbox.history.changes,canRetry?entries:undefined);
  assert.equal(sandbox.history.retryBeforePosition,canRetry?2:undefined);
  const retry=vm.runInContext('cardHistoryActions()',sandbox);
  assert.equal(retry,canRetry?'<p role="alert">Временная проверка</p>2':'<p role="alert">Временная проверка</p>');
  assert.deepEqual(seen,[2]);
  assert.equal(sandbox.historyWaiting,false);
 }
});

test('the campaign journal lists newest archived sessions without Array.prototype.toReversed',()=>{
 const render=source.slice(source.indexOf('  function journalSection('),source.indexOf('  function actionsSection('));
 const sandbox=vm.createContext({SkazStorage:{sessionTitle:()=> 'Текущая сессия QA'},esc:value=>value,
  reference:(_kind,id)=>'<p>'+id+'</p>',note:value=>'<p>'+value+'</p>'});
 const html=vm.runInContext(`
  delete Array.prototype.toReversed;
  ${render}
  const data={sessions:[{id:'early',archived:true},{id:'later',archived:true},{id:'current',archived:false}]};
  journalSection(data);
 `,sandbox);
 assert.match(html,/<p>later<\/p><p>early<\/p>/);
 assert.doesNotMatch(html,/<p>current<\/p>/);
});

test('the campaign overview finds the latest narrative and archive on older browsers',()=>{
 const sections=source.slice(source.indexOf('  const sections ='),source.indexOf('  const labels ='));
 const controls=source.slice(source.indexOf('  const button='),source.indexOf('  const editorButton='));
 const render=source.slice(source.indexOf('  function overview('),source.indexOf('  function journalSection('));
 const sandbox=vm.createContext({SkazStorage:{sessionTitle:()=> 'Текущая сессия QA'},SkazCampaignModel:{currentGoals:()=>[]},
  esc:value=>value,reference:(_kind,id)=>'<p>'+id+'</p>',note:value=>'<p>'+value+'</p>'});
 const output=vm.runInContext(`
  delete Array.prototype.findLast;
  ${sections}
  ${controls}
  ${render}
  const state={journal:[{kind:'Зацепка',title:'Старая зацепка'},{kind:'Событие сессии',title:'Последнее событие'},{kind:'Заметка',title:'Другая запись'}]};
  const data={quests:[],people:[],sessions:[{id:'early',archived:true},{id:'later',archived:true},{id:'current',archived:false}]};
  ({html:overview(data),journal:state.journal.map(row=>row.title).join(','),sessions:data.sessions.map(row=>row.id).join(',')});
 `,sandbox);
 assert.match(output.html,/data-target="people"[^>]*><span aria-hidden="true" data-ui-icon="people"><\/span>Персонажи<\/button>/);
 assert.match(output.html,/data-target="journal"[^>]*><span aria-hidden="true" data-ui-icon="volumes"><\/span>Дневник<\/button>/);
 assert.match(output.html,/<p>Последнее событие<\/p>/);
 assert.match(output.html,/<p>later<\/p>/);
 assert.doesNotMatch(output.html,/Старая зацепка|<p>(early|current)<\/p>/);
 assert.equal(output.journal,'Старая зацепка,Последнее событие,Другая запись');
 assert.equal(output.sessions,'early,later,current');
});

test('campaign only moves an obstructed Undo, keeps focus, and restores the original notification on close',()=>{
 const position=source.slice(source.indexOf('  let noticeShift='),source.indexOf('  function rootActive('));
 const panel={getBoundingClientRect:()=>({left:8,right:304,top:58,bottom:626})};
 const document={activeElement:null};
 const body={append(node){node.parentElement=this;}};
 document.body=body;
 const menu={open:true};
 const dialog={append(node){node.parentElement=this;}};
 const slot={parentElement:panel,append(node){node.parentElement=this;}};
 const classes=new Set();
 const focus=[];
 let bounds={left:180,right:320,top:8,bottom:52};
 const undo={
  getBoundingClientRect:()=>bounds,
  focus(options){document.activeElement=this;focus.push(options.preventScroll);}
 };
 const notice={
  parentElement:body,
  matches:()=>true,
  dataset:{position:'top'},
  contains:node=>node===undo,
  querySelector:selector=>selector==='#undo'?undo:null,
  classList:{add:name=>classes.add(name),toggle(){}},
  style:{removeProperty(){},setProperty(){}}
 };
 document.querySelector=()=>null;
 document.activeElement=undo;
 let canFit=true,calls=0;
 const sandbox=vm.createContext({
  document,window:{innerWidth:320,innerHeight:680},
  el:id=>({'toast':notice,'session-menu':menu,'session-menu-notice':slot,'dialog':dialog})[id]??null,
  resetWorkspaceNoticeLayout:()=>classes.clear(),
  isTransientWorkspaceNotice:message=>message===notice,
  positionWorkspaceNotice:campaign=>{
   assert.equal(campaign,true);
   calls++;
   return canFit;
  }
 });
 vm.runInContext(position,sandbox);
 const place=()=>vm.runInContext('positionNotice()',sandbox);

 place();
 assert.equal(calls,0);
 assert.equal(notice.parentElement,body);

 bounds={left:100,right:250,top:100,bottom:144};
 place();
 assert.equal(calls,1);
 assert.equal(notice.parentElement,body);

 canFit=false;
 place();
 assert.equal(calls,2);
 assert.equal(notice.parentElement,slot);
 assert.ok(classes.has('workspace-notice-action-only'));

 place();
 assert.equal(calls,2);
 assert.equal(notice.parentElement,slot);
 assert.deepEqual(focus,[true]);

 menu.open=false;
 place();
 assert.equal(notice.parentElement,body);
 assert.equal(classes.size,0);
 assert.equal(document.activeElement,undo);
 assert.deepEqual(focus,[true,true]);

 dialog.append(notice);
 place();
 assert.equal(notice.parentElement,dialog);
});

test('campaign editors remain visible for a matching resource conflict only when shared writes are allowed',()=>{
 const availability=source.slice(source.indexOf('  function editorAvailability(){'),source.indexOf('  const editorNotice='));
 let shared=true,contextConflict=true;
 const sandbox=vm.createContext({
  canWrite:()=>false,SkazStorage:{
   access:()=>({shared}),resourceConflictInContext:()=>contextConflict,
   pendingCount:()=>1,canResource:()=>false
  }
 });
 vm.runInContext(availability,sandbox);
 assert.equal(vm.runInContext('editorAvailability()',sandbox),'conflict');
 shared=false;
 assert.equal(vm.runInContext('editorAvailability()',sandbox),'read-only');
 shared=true;
 contextConflict=false;
 assert.equal(vm.runInContext('editorAvailability()',sandbox),'read-only');
});
test('campaign redraw releases an inline notice only when replacing its content region',()=>{
 const draw=source.slice(source.indexOf('  function draw(){'),source.indexOf('  async function references('));
 const message={};
 const notices=[];
 let inline=false;
 const region={contains:node=>inline&&node===message};
 const alert={innerHTML:'',toggleAttribute(){},style:{removeProperty(){}}};
 const sandbox=vm.createContext({
  rootActive:()=>true,root:{querySelectorAll:()=>[]},
  view:{section:'overview',selectedId:null},failure:'',result:null,loading:true,
  el:id=>({'campaign-content':region,'campaign-notice':alert,'toast':message})[id],
  paintRecovery(){},paintMarkup(){},paintEditorAvailability(){},editorAvailability:()=> 'ready',scheduleNotice(){},
  moveNotice:node=>notices.push(node),note:()=>'',esc:s=>s,button:()=>'',
 });
 vm.runInContext(draw,sandbox);
 vm.runInContext('draw()',sandbox);
 assert.deepEqual(notices,[]);
 inline=true;
 vm.runInContext('draw()',sandbox);
 assert.deepEqual(notices,[message]);
});


test('campaign refresh keeps only the section for the same campaign and hero',()=>{
 const context={campaignId:'a',characterId:'b',sessionId:'old'};
 const previous={scope:{context},query:'private',selectedId:'npc',section:'people'};
 const section=vm.runInNewContext(source.slice(source.indexOf('  function refreshedSection('),source.indexOf('  function mount('))+'\nrefreshedSection');
 const next={context:{...context,sessionId:'new'}};
 for(const value of ['people','journal','actions','overview']){
  assert.equal(section({...previous,section:value},next),value);
 }
 for(const change of [{campaignId:'other'},{characterId:'other'},{sessionId:null}]){
  assert.equal(section(previous,{context:{...next.context,...change}}),'overview');
 }
 assert.equal(section(previous,null),'overview');
 assert.equal(section({...previous,scope:null},next),'overview');
});

test('closing a campaign form lets the player cancel and copy text before refreshing',()=>{
 const close=source.slice(source.indexOf('  function allowClose('),source.indexOf('  return {mount,unmount'));
 let saved=0,accepted=false;
 const messages=[];
 const sandbox=vm.createContext({
  editor:{initial:'{}',read:()=>({name:'Тест'}),draft:{save:()=>saved++}},
  window:{confirm:text=>{messages.push(text);return accepted;}},queueMicrotask:()=>{}
 });
 vm.runInContext(close,sandbox);
 assert.equal(sandbox.allowClose(),false);
 assert.match(messages[0],/обновления игры.*скопировать текст/);
 assert.equal(sandbox.editor.read().name,'Тест');
 assert.equal(saved,0);
 sandbox.editor.command={};
 assert.equal(sandbox.allowClose(),false);
 assert.match(messages[1],/Запрос останется/);
 sandbox.editor.command=null;
 accepted=true;
 assert.equal(sandbox.allowClose(),true);
 assert.equal(saved,1);
 assert.equal(sandbox.editor,null);
});

test('a late duplicate preserves editor position and ignores stale names and other dialogs',async()=>{
 const code=source.slice(source.indexOf('  async function suggestDuplicate('),source.indexOf('  function activeEditor('));
 const name={value:'Гонец'},content={scrollTop:300};
 const hint={hidden:true,closest:()=>content};
 const field={getBoundingClientRect:()=>({top:370+(hint.hidden?0:172)-content.scrollTop})};
 const document={activeElement:field};
 const meta={form:{elements:{name},closest:()=>content,contains:node=>node===field||node===name}};
 let editor=meta;
 const scope=vm.createContext({document,window:{visualViewport:{scale:1}},
  activeEditor:value=>value===editor,el:()=>hint,api:()=>({list:async()=>({people:[{name:'гонец'}]})})});
 vm.runInContext(code,scope);
 vm.runInContext(readFileSync(new URL('../client/ui.js',import.meta.url),'utf8'),scope);
 const suggest=()=>scope.suggestDuplicate(meta);
 const changed=suggest();
 name.value='Кузнец';await changed;
 assert.equal(hint.hidden,true);
 name.value='Гонец';
 const closed=suggest();
 editor=null;await closed;
 assert.equal(hint.hidden,true);
 editor=meta;
 await suggest();
 assert.equal(hint.hidden,false);
 assert.equal(field.getBoundingClientRect().top,70);
 assert.equal(content.scrollTop,472);
 for(const target of [name,{},field]){
  document.activeElement=target;
  if(target===field)scope.window.visualViewport.scale=2;
  await suggest();
  assert.equal(content.scrollTop,472);
  assert.equal(hint.hidden,false);
 }
});

test('campaign knowledge kind survives draft restore without replacing radio option values',()=>{
 class Input {
  constructor(value){Object.assign(this,{type:'radio',name:'kind',value,checked:value==='known'});}
 }
 const model=vm.runInNewContext(readFileSync(new URL('../client/campaign-people-model.js',import.meta.url),'utf8')+';SkazCampaignModel',
  {HTMLInputElement:Input,HTMLTextAreaElement:class{},HTMLSelectElement:class{}});
 const form={elements:[new Input('known'),new Input('assumption')]};
 assert.equal(model.fields(form).kind,'known');
 for(const kind of ['assumption','known','','assumption']){
  model.restore(form,{kind});
  assert.equal(model.fields(form).kind,kind||undefined);
  assert.deepEqual(form.elements.map(input=>input.value),['known','assumption']);
 }
});
