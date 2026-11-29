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
 const navigate=source.slice(source.indexOf('  function navigate('),source.indexOf('  function search('));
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
