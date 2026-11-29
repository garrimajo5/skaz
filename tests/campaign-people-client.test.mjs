import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const source=readFileSync(new URL('../client/campaign-people.js',import.meta.url),'utf8');
const renderer=source.slice(source.indexOf('  const renderedMarkup='),source.indexOf('  function draw(){'));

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

test('campaign route version tracks actual section and person changes within the same workspace',()=>{
 const navigate=source.slice(source.indexOf('  function selectView('),source.indexOf('  function search('));
 const sandbox=vm.createContext({
  sections:{overview:{},people:{}},view:{section:'overview',selectedId:null},routeVersion:0,
  history:null,historyWaiting:false,result:null,failure:'',draw(){},load(){}
 });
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
