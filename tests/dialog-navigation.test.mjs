import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../client/app.js',import.meta.url),'utf8');
const modal=source.slice(source.indexOf('let healthDialogTrigger = null;'),source.indexOf('function closeModal('));
test('replacing an open long dialog resets reading position and returns keyboard focus to its content',()=>{
 let opened=0,focused=0;const menu={open:true};const dialog={open:true,showModal(){opened++;this.open=true;}};
 const content={innerHTML:'Old card',scrollTop:750,scrollLeft:50,focus(options){focused++;assert.deepEqual({...options},{preventScroll:true});}};
 const context=vm.createContext({document:{getElementById:id=>id==='session-menu'?menu:null},SkazStorage:{decorate(){}},$:id=>id==='#dialog'?dialog:content});vm.runInContext(modal,context);
 vm.runInContext('modal("New related card")',context);
 assert.equal(opened,0);assert.equal(menu.open,false);assert.equal(content.innerHTML,'New related card');assert.equal(content.scrollTop,0);assert.equal(content.scrollLeft,0);assert.equal(focused,1);
 dialog.open=false;content.scrollTop=400;vm.runInContext('modal("New form")',context);assert.equal(opened,1);assert.equal(content.scrollTop,0);assert.equal(focused,2);
});

test('health dialog returns focus to a refreshed button only on the same screen and game', () => {
 const original = {dataset: {health: 'damage'}, isConnected: true};
 const heal = {dataset: {health: 'heal'}, focus() {assert.fail('focus moved to heal');}};
 const body = {};
 const dialog = {open: false, showModal() {this.open = true;}, contains: element => element === content};
 const document = {body, activeElement: body, getElementById() {return null;}};
 const content = {focus() {}};
 const focusOptions = [];
 const replacement = {dataset: {health: 'damage'}, focus(options) {focusOptions.push({...options});}};
 const context = vm.createContext({
  document,
  page: 'spells',
  SkazStorage: {contextKey: () => 'campaign A'},
  $: id => id === '#dialog' ? dialog : content,
  $$: () => [heal, replacement]
 });
 vm.runInContext(modal, context);
 const openHealth = () => {
  original.isConnected = true;
  document.activeElement = {closest: () => original};
  vm.runInContext('modal("health")', context);
  original.isConnected = false;
  dialog.open = false;
  document.activeElement = body;
 };
 openHealth();
 vm.runInContext('restoreHealthDialogFocus()', context);
 assert.deepEqual(focusOptions, [{preventScroll: true}]);

 openHealth();
 document.activeElement = content;
 vm.runInContext('restoreHealthDialogFocus()', context);
 assert.equal(focusOptions.length, 2);

 openHealth();
 document.activeElement = heal;
 vm.runInContext('restoreHealthDialogFocus()', context);
 assert.equal(focusOptions.length, 2);

 openHealth();
 context.SkazStorage.contextKey = () => 'campaign B';
 vm.runInContext('restoreHealthDialogFocus()', context);
 assert.equal(focusOptions.length, 2);
});

test('campaign return keeps the shortcut when visible and falls back to the visible campaign entry after rotation', () => {
 const body=source.slice(source.indexOf('function returnFromCampaign(){'),source.indexOf('let healthDialogTrigger = null;'));
 const focused=[], pages=[];
 let wide=true;
 const option=(name,shown)=>({
  isConnected:true,
  getClientRects:()=>shown()?[{}]:[],
  focus:()=>focused.push(name),
 });
 const shortcut=option('shortcut',()=>wide);
 const compact=option('compact',()=>!wide);
 const context=vm.createContext({
  go:page=>pages.push(page),
  SkazStorage:{contextKey:()=> 'hero-a'},
  SkazPlay:{mode:()=> 'play'},
  window:{scrollTo(){}},
  document:{getElementById:()=>null},
  $$:()=>[shortcut,compact],
  campaignReturn:{page:'play',context:'hero-a',scroll:0,target:shortcut},
 });
 vm.runInContext(body+'\nreturnFromCampaign();',context);
 wide=false;
 context.campaignReturn={page:'play',context:'hero-a',scroll:0,target:shortcut};
 vm.runInContext('returnFromCampaign();',context);
 assert.deepEqual(pages,['play','play']);
 assert.deepEqual(focused,['shortcut','compact']);
});

test('returning from Campaign restores a captured resource pane only in the same game',()=>{
 const body=source.slice(source.indexOf('function returnFromCampaign(){'),source.indexOf('function restDialog()'));
 const order=[],position={scope:'battle-a',positions:[{top:140,left:0}]};
 let current='hero-a';
 const context=vm.createContext({
  go:page=>order.push(page),
  SkazStorage:{contextKey:()=>current},
  SkazPlay:{mode:()=> 'play',restoreResourceScroll:value=>order.push(value)},
  window:{scrollTo:value=>order.push(value.top)},
  document:{getElementById:()=>null},
  campaignReturn:{page:'play',context:'hero-a',scroll:320,resourceScroll:position},
 });
 vm.runInContext(body+'\nreturnFromCampaign();',context);
 assert.deepEqual(order,['play',320,position]);
 current='hero-b';
 context.campaignReturn={page:'play',context:'hero-a',scroll:320,resourceScroll:position};
 vm.runInContext('returnFromCampaign();',context);
 assert.deepEqual(order,['play',320,position,'play']);
});


test('switching character tabs keeps the common resource pane independent of page scroll',()=>{
 const go=source.slice(source.indexOf('function go(p, campaignSection=null){'),source.indexOf('function returnFromCampaign(){'));
 const events=[], position={scope:'hero-a'};
 const context=vm.createContext({
  page:'hero',routeVersion:0,campaignEntry:null,
  history:{replaceState(){}},
  window:{scrollTo:({top})=>events.push(top)},
  SkazPlay:{captureResourceScroll(){events.push('capture');return position;},restoreResourceScroll:value=>events.push(value),remember(){}},
  render:()=>events.push('render'),
 });
 vm.runInContext(go+"\ngo('spells');go('hero');go('inventory');",context);
 assert.deepEqual(events,['capture','render',0,position,'capture','render',0,position,'render',0]);
 assert.equal(context.routeVersion,3);
 vm.runInContext("go('inventory');",context);
 assert.equal(context.routeVersion,3);
});
