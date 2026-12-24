import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
const ui=await readFile(new URL('../client/ui.js',import.meta.url),'utf8');
const source=await readFile(new URL('../client/events.js',import.meta.url),'utf8');
function harness(){
 const focused=[];
 const badge={},description={};
 function getElementById(id){
  if(id==='pending-count')return badge;
  if(id==='journal-pending-description')return description;
  if(id!=='proposals-next'&&id!=='proposals-prev')return region;
  if(!region.innerHTML.includes('id="'+id+'"'))return null;
  return {disabled:region.innerHTML.includes('id="'+id+'" disabled'),focus:()=>focused.push(id)};
 }
 let key='first',inFlight=false,conflict=false;const handlers={},tasks=[],requests=[],reviews=[];const region={querySelector:()=>null,innerHTML:'',setAttribute(){}};
 const context=vm.createContext({queueMicrotask:fn=>tasks.push(fn),document:{addEventListener:(name,fn)=>handlers[name]=fn,getElementById},SkazStorage:{resourceConflictInContext:()=>conflict,resourceWriteInFlight:()=>inFlight,snapshotKey:()=>key,contextKey:()=>key.split(':')[0],proposalsData:()=>new Promise((resolve,reject)=>requests.push({resolve,reject})),newProposal:()=>reviews.push('new'),reviewProposal:item=>reviews.push(item)}});
 vm.runInContext(ui,context);
 vm.runInContext(source,context);
 return{context,badge,description,region,tasks,requests,reviews,focused,setKey:value=>key=value,view:()=>vm.runInContext('SkazEvents.view()',context),inFlight:value=>inFlight=value,setConflict:value=>conflict=value,update:settled=>vm.runInContext('SkazEvents.updateResources({querySelector:()=>true,querySelectorAll:()=>[]},'+settled+')',context),count:()=>vm.runInContext('SkazEvents.pendingCount()',context),click:(id,dataset={})=>handlers.click({target:{closest:()=>({id,dataset})}}),filter:value=>handlers.change({target:{id:'proposal-filter',value}})};
}
const settle=()=>new Promise(resolve=>setImmediate(resolve));
const item=(status='pending')=>({id:'proposal-'+status,status,source:{text:'<script>source</script>',speaker:'Master',offsetMs:60000},suggestion:{kind:'journal',title:'<img src=x>',text:'Original'},appliedEntry:status==='accepted'?{title:'Corrected',text:'Corrected text'}:null});
test('an open event list keeps its readable proposals during a conflict',async()=>{
 const h=harness();h.view();h.tasks.shift()();h.requests[0].resolve({proposals:[item()]});await settle();
 const current=h.region.innerHTML;
 h.setKey('first:pending');assert.equal(h.update(false),true);
 h.setConflict(true);
 assert.equal(h.update(true),true);
 assert.equal(h.requests.length,1);
 assert.equal(h.region.innerHTML,current);
 assert.equal(h.count(),1);
 h.setKey('other:1');assert.equal(h.update(true),false);
});
test('journal badge clears both representations on hero switch, zero and failure',async()=>{
 const h=harness();
 const load=()=>{h.view();h.tasks.shift()();return h.requests.at(-1);};
 const check=value=>{
  assert.equal(h.badge.hidden,!value);
  assert.equal(h.badge.textContent,value);
  assert.equal(h.description.textContent,value?'События на проверку: '+value:'');
 };
 load().resolve({proposals:[item(),item('accepted')]});await settle();check('1');
 h.setKey('second');
 const second=load();check('');
 second.resolve({proposals:[]});await settle();check('');
 h.setKey('third');
 load().resolve({proposals:[item()]});await settle();check('1');
 h.setKey('fourth');
 load().reject(new Error('offline'));await settle();check('');
});
test('event review displays escaped source, counts pending only and keeps accepted corrections',async()=>{
 const h=harness();h.view();h.tasks.shift()();h.requests[0].resolve({proposals:[{...item(),importedFrom:{proposalId:'original-proposal'}},item('accepted'),item('dismissed')]});await settle();
 assert.equal(h.count(),1);assert.match(h.region.innerHTML,/Перенесено из другой игры/);assert.match(h.region.innerHTML,/&lt;script&gt;source/);assert.doesNotMatch(h.region.innerHTML,/<script>|<img/);
 h.click('',{reviewProposal:'proposal-pending'});assert.equal(h.reviews[0].id,'proposal-pending');
 h.filter('accepted');assert.match(h.region.innerHTML,/Corrected text/);assert.doesNotMatch(h.region.innerHTML,/data-review-proposal/);
 h.filter('dismissed');assert.match(h.region.innerHTML,/Пропущено/);
});
test('old session event response cannot replace current events or open a stale review',async()=>{
 const h=harness();h.view();h.tasks.shift()();h.setKey('second');h.view();h.tasks.shift()();h.requests[1].resolve({proposals:[]});await settle();const current=h.region.innerHTML;
 h.requests[0].resolve({proposals:[item()]});await settle();assert.equal(h.region.innerHTML,current);assert.equal(h.count(),0);
 h.setKey('third');h.click('',{reviewProposal:'proposal-pending'});assert.equal(h.reviews.length,0);
});
test('events offer retry and do not imply microphone or AI processing',async()=>{
 const h=harness();assert.match(h.view(),/ручной ввод/);h.tasks.shift()();h.requests[0].reject(new Error('offline'));await settle();assert.match(h.region.innerHTML,/События недоступны/);
 h.click('proposals-retry');h.click('proposals-retry');assert.equal(h.requests.length,2);h.requests[1].resolve({proposals:[]});await settle();assert.match(h.region.innerHTML,/Нет событий на проверку/);h.click('new-proposal');assert.deepEqual(h.reviews,['new']);
});


test('event pagination retains direction and falls back at boundaries without a new request',async()=>{
 const h=harness();
 h.view();h.tasks.shift()();
 h.requests[0].resolve({proposals:Array.from({length:23},(_,i)=>({...item(),id:'row-'+i}))});
 await settle();
 h.click('proposals-prev');
 assert.deepEqual(h.focused,[]);
 for(const direction of ['next','next','next','prev','prev','prev'])h.click('proposals-'+direction);
 assert.deepEqual(h.focused,['proposals-next','proposals-prev','proposals-prev','proposals-next']);
 assert.match(h.region.innerHTML,/1–10 из 23/);
 assert.equal(h.requests.length,1);
 h.setKey('second');
 h.click('proposals-next');
 assert.equal(h.focused.length,4);
});

test('decision refresh retains list position, clamps emptied last page and resets another session',async()=>{
 const h=harness(),items=Array.from({length:12},(_,i)=>({...item(),id:'proposal-'+i,suggestion:{kind:'journal',title:'Event '+i,text:'Text'}}));
 h.view();h.tasks.shift()();h.requests[0].resolve({proposals:items});await settle();h.click('proposals-next');assert.match(h.region.innerHTML,/11–12 из 12/);
 h.setKey('first:1');h.view();h.tasks.shift()();h.requests[1].resolve({proposals:items.slice(0,11)});await settle();assert.match(h.region.innerHTML,/11–11 из 11/);
 h.setKey('first:2');h.view();h.tasks.shift()();h.requests[2].resolve({proposals:items.slice(0,10)});await settle();assert.match(h.region.innerHTML,/1–10 из 10/);
 h.filter('accepted');h.setKey('second');h.view();h.tasks.shift()();h.requests[3].resolve({proposals:items});await settle();assert.match(h.region.innerHTML,/1–10 из 12/);
});


test('unknown or failed event count never masquerades as an empty queue',async()=>{
 const h=harness();assert.equal(h.count(),null);h.view();h.tasks.shift()();assert.equal(h.count(),null);
 h.requests[0].reject(new Error('offline'));await settle();assert.equal(h.count(),null);
 h.click('proposals-retry');h.requests[1].resolve({proposals:[item()]});await settle();assert.equal(h.count(),1);
 h.setKey('first:1');assert.equal(h.count(),null);
});

test('event list waits for the resource reply and keeps stable cards until new data or a read failure',async()=>{
 const h=harness();h.inFlight(true);
 assert.match(h.view(),/aria-busy="true"/);
 assert.equal(h.tasks.length,0);
 h.inFlight(false);h.setKey('first:1');assert.equal(h.update(true),true);
 h.requests[0].resolve({proposals:[item()]});await settle();
 assert.equal(h.count(),1);
 let writes=0,html=h.region.innerHTML;
 Object.defineProperty(h.region,'innerHTML',{get:()=>html,set:value=>{html=value;writes++;}});
 h.setKey('first:2');assert.equal(h.update(false),true);
 assert.equal(h.count(),1);assert.equal(h.requests.length,1);
 h.setKey('first:3');assert.equal(h.update(true),true);
 h.requests[1].resolve({proposals:[item()]});await settle();
 assert.equal(writes,0);
 h.setKey('first:4');assert.equal(h.update(true),true);
 h.requests[2].reject(Error('Read permission lost'));await settle();
 assert.equal(h.count(),null);assert.match(html,/Read permission lost/);assert.doesNotMatch(html,/Original/);
 h.setKey('second:1');assert.equal(h.update(true),false);
});
test('journal decisions keep the nearest pending event unless focus or campaign changed',async()=>{
 for(const scenario of ['next','last','unchanged','empty','moved','campaign']){
  const h=harness(),doc=h.context.document;
  const control=id=>({dataset:{reviewProposal:id},focus(){doc.activeElement=this;},closest(){return this;}});
  const filter=control('filter'),buttons=['a','b','c'].map(control);
  const get=doc.getElementById;
  doc.getElementById=id=>id==='proposal-filter'?filter:get(id);
  doc.body={};
  h.context.workspaceControlVisible=()=>true;
  h.context.revealReadingFocus=el=>h.focused.push(el.dataset.reviewProposal);
  const rows=list=>({proposals:list.map(b=>({...item(),id:b.dataset.reviewProposal}))});
  h.view();h.tasks.shift()();h.requests.shift().resolve(rows(buttons));await settle();
  const active=buttons[scenario==='last'?2:1];
  doc.activeElement=active;
  const remaining=scenario==='empty'?[]:buttons.filter(b=>scenario==='unchanged'||b!==active);
  Object.assign(h.region,{isConnected:true,focus(){doc.activeElement=this;},querySelectorAll:()=>remaining});
  h.setKey(scenario==='campaign'?'second:1':'first:1');
  h.view();doc.activeElement=doc.body;h.tasks.shift()();
  if(scenario==='moved')doc.activeElement=filter;
  h.requests.shift().resolve(rows(remaining));await settle();
  const expected={next:'c',last:'b',unchanged:'b',empty:'filter'}[scenario];
  assert.deepEqual(h.focused,expected?[expected]:[],scenario);
  assert.equal(doc.activeElement,scenario==='campaign'?doc.body:scenario==='moved'||scenario==='empty'?filter:remaining[1]);
 }
});
