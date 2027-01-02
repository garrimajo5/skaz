import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../client/app.js',import.meta.url),'utf8');
const dialogStart=source.indexOf('let workspaceDialogTrigger = null;');
const dialogEnd=source.indexOf('function closeModal(');
assert.ok(dialogStart>=0&&dialogEnd>dialogStart,'dialog fixture source is present');
const conditionFocusStart=source.indexOf('function quickConditionFocus(');
const conditionFocusEnd=source.indexOf('function quickResourceFocus(');
assert.ok(conditionFocusStart>=0&&conditionFocusEnd>conditionFocusStart,'condition focus helper is present');
const conditionFocus=source.slice(conditionFocusStart,conditionFocusEnd);
const inventoryRead=source.match(/^const inventoryReadSelector=.*;$/m)?.[0];
assert.ok(inventoryRead,'inventory dialog trigger selector is present');
const catalogResults=source.match(/^const catalogResultSelector=.*;$/m)?.[0];
assert.ok(catalogResults,'catalog and spellbook dialog trigger selector is present');
const modal=[inventoryRead,catalogResults,source.slice(dialogStart,dialogEnd)].join('\n');

test('history restores only the original sheet after a resize and only once',()=>{
 for(const mode of ['rotate','same','route','context','replace','round-trip','vertical','rounding']){
  let captures=0,restores=0,key='hero-1';
  const sheet={anchor:{id:'hero-block-goals',top:240},width:820,height:1180,scrollLeft:456};
  const context=vm.createContext({
   page:'hero',routeVersion:1,SkazStorage:{contextKey:()=>key},
   window:{innerWidth:820,innerHeight:1180},
   $:()=>({scrollLeft:mode==='round-trip'?243:456}),
   document:{getElementById(id){
    assert.equal(id,sheet.anchor.id);
    return {getBoundingClientRect:()=>({top:mode==='vertical'?454:mode==='rounding'?240.5:240})};
   }},
   captureSheetReturn(){captures++;return sheet;},
   restoreSheetReturn(saved){assert.equal(saved,sheet);restores++;},
   dialog:{open:false},content:{querySelector:selector=>selector==='#history-view'},
  });
  vm.runInContext(modal,context);
  const remember=()=>vm.runInContext('rememberHistorySheet(dialog,content)',context);
  remember();
  context.dialog.open=true;
  if(mode!=='same')Object.assign(context.window,{innerWidth:1180,innerHeight:820});
  if(mode==='route')context.routeVersion++;
  if(mode==='context')key='hero-2';
  if(mode==='replace')context.content.querySelector=()=>null;
  remember();
  if(['round-trip','vertical','rounding'].includes(mode))Object.assign(context.window,{innerWidth:820,innerHeight:1180});
  context.dialog.open=false;
  vm.runInContext('restoreHistorySheet();restoreHistorySheet()',context);
  assert.equal(captures,1,mode);
  assert.equal(restores,['rotate','round-trip','vertical'].includes(mode)?1:0,mode);
 }
});
test('replacing an open dialog updates its accessible name and resets focus and scroll',()=>{
 let opened=0,focused=0;
 let title={id:'related-card-title'},picker=null,advancementHost=null;
 const names=new Map();
 const menu={open:true};
 const dialog={
  open:true,showModal(){opened++;this.open=true;},
  setAttribute(name,value){names.set(name,value);},removeAttribute(name){names.delete(name);}
 };
 const content={
  innerHTML:'Old card',scrollTop:750,scrollLeft:50,querySelector:selector=>selector==='.catalog-picker'?picker:selector==='#class-advancement-host'?advancementHost:selector==='h1,h2'?title:null,
  focus(options){focused++;assert.deepEqual({...options},{preventScroll:true});}
 };
 const context=vm.createContext({document:{getElementById:id=>id==='session-menu'?menu:null},SkazStorage:{decorate(){}},$:id=>id==='#dialog'?dialog:content});vm.runInContext(modal,context);
 vm.runInContext('modal("New related card")',context);
 assert.equal(names.get('aria-labelledby'),'related-card-title');
 assert.equal(names.has('data-reveal-focus-on-resize'),false);
 assert.equal(opened,0);assert.equal(menu.open,false);assert.equal(content.innerHTML,'New related card');assert.equal(content.scrollTop,0);assert.equal(content.scrollLeft,0);assert.equal(focused,1);
 title={id:''};
 picker={id:'inventory-picker'};
 vm.runInContext('modal("Review, same dialog")',context);
 assert.equal(names.get('data-catalog-picker'),'inventory-picker');
 assert.equal(names.get('data-reveal-focus-on-resize'),'when-visible');
 assert.equal(title.id,'workspace-dialog-title');
 assert.equal(names.get('aria-labelledby'),title.id);
 picker=null;
 vm.runInContext('modal("Review with resize handling",{revealFocusOnResize:true})',context);
 assert.equal(names.has('data-reveal-focus-on-resize'),true);
 assert.equal(names.has('data-class-advancement'),false);
 vm.runInContext('modal("Read rules",{revealFocusOnResize:"when-visible"})',context);
 assert.equal(names.get('data-reveal-focus-on-resize'),'when-visible');
 advancementHost={};
 vm.runInContext('modal("Automatic advancement")',context);
 assert.equal(names.has('data-reveal-focus-on-resize'),true);
 assert.equal(names.has('data-class-advancement'),true);
 title=null;advancementHost=null;dialog.open=false;content.scrollTop=400;
 vm.runInContext('modal("New form, no heading")',context);
 assert.equal(names.has('aria-labelledby'),false);
 assert.equal(names.has('data-catalog-picker'),false);
 assert.equal(names.has('data-reveal-focus-on-resize'),false);
 assert.equal(names.has('data-class-advancement'),false);
 assert.equal(opened,1);assert.equal(content.scrollTop,0);assert.equal(focused,6);
});

test('a delayed sheet refresh restores the workspace health control only while it owns focus',()=>{
 const capture=source.slice(source.indexOf('const actorActionSelector='),source.indexOf("if(page==='play') SkazPlay.captureFocus();",source.indexOf('const actorActionSelector=')));
 const restore=source.slice(source.indexOf('if(actionFocus&&!actionFocus.isConnected'),source.indexOf('restoreQuickResourceFocus(quick,resourceFocus)',source.indexOf('if(actionFocus&&!actionFocus.isConnected')));
 const header=source.match(/const headerControlSelector=.*;/)[0];
 const reveal=source.slice(source.indexOf('if(keepHeaderVisible&&'),source.indexOf('if(enteringCharacterTabs)revealCharacterTabsAtTop()'));
 const visibility=source.slice(source.indexOf('function workspaceControlVisible('),source.indexOf('function rememberPlayControlVisibility('));
 const calls=[];
 const health={id:'workspace-health',isConnected:false,closest:()=>null,matches:s=>s.includes('#workspace-health')};
 const body={};
 const document={body,getElementById:id=>id===health.id?health:null};
 const mountedPreparation={page:'hero',context:'A'};
 const run=(next,before=90,after=126)=>{
  let top=before;
  health.focus=options=>{calls.push(options.preventScroll);document.activeElement=health;top=after};
  health.getBoundingClientRect=()=>({top,bottom:top+50});
  document.activeElement={closest:s=>health.matches(s)?health:null};
  vm.runInNewContext(header+'\n'+visibility+capture+'\ndocument.activeElement=next;\n'+restore+'\n'+reveal,{
   window:{},workspaceVerticalBounds:()=>({top:0,bottom:144}),revealReadingFocus:target=>calls.push(target.id),
   document,next,page:'hero',mountedPreparation,SkazStorage:{contextKey:()=> 'A'},
  });
 };
 run(body);
 assert.deepEqual(calls,[true,'workspace-health']);
 run(body,143,143);
 run(body,92,92);
 run(body,160,160);
 run({id:'hero-jump-ideals'});
 mountedPreparation.context='B';
 run(body);
 assert.deepEqual(calls,[true,'workspace-health',true,true,true]);
});

for(const id of ['edit-stats','workspace-health','workspace-wallet','play-summon-stat-block','play-turn-action','new-place']) test(id+' dialog restores focus only on the same screen and game', () => {
 const original = {id,isConnected:true};
 const newerFocus = {};
 const body = {};
 const dialog = {open: false, showModal() {this.open = true;}, contains: element => element === content, removeAttribute() {}};
 const document = {body, activeElement: body, getElementById: key => key===id?replacement:null};
 const content = {focus() {},querySelector:()=>null};
 const focusOptions = [];
 const replacement = {focus(options) {focusOptions.push({...options});}};
 const context = vm.createContext({
  document,
  page: 'spells', routeVersion: 0, revealPlayDialogTrigger(){}, getComputedStyle:()=>({position:'static'}),
  SkazStorage: {contextKey: () => 'campaign A'},
  $: id => ({'#dialog':dialog,'#dialog-content':content,'#toast':{}})[id]
 });
 vm.runInContext(conditionFocus+modal, context);
 const openActorDialog = () => {
  original.isConnected = true;
  const triggerSelector={
   'play-turn-action':'[data-play-turn-counter]',
   'new-place':'#main .workspace-actions button[id]',
  }[id]??'#'+id;
  document.activeElement = {closest: selector => selector.split(', ').includes(triggerSelector)?original:null};
  vm.runInContext('modal("health")', context);
  original.isConnected = false;
  dialog.open = false;
  document.activeElement = body;
 };
 openActorDialog();
 vm.runInContext('restoreWorkspaceDialogFocus()', context);
 assert.deepEqual(focusOptions, [{preventScroll: true}]);

 openActorDialog();
 document.activeElement = content;
 vm.runInContext('restoreWorkspaceDialogFocus()', context);
 assert.equal(focusOptions.length, 2);

 openActorDialog();
 document.activeElement = newerFocus;
 vm.runInContext('restoreWorkspaceDialogFocus()', context);
 assert.equal(focusOptions.length, 2);

 openActorDialog();
 context.routeVersion++;
 vm.runInContext('restoreWorkspaceDialogFocus()', context);
 assert.equal(focusOptions.length, 2);

 openActorDialog();
 context.SkazStorage.contextKey = () => 'campaign B';
 vm.runInContext('restoreWorkspaceDialogFocus()', context);
 assert.equal(focusOptions.length, 2);
});

test('campaign return keeps the shortcut when visible and falls back to the visible campaign entry after rotation', () => {
 const body=source.slice(source.indexOf('function campaignReturnTarget(){'),dialogStart);
 const focused=[], pages=[];
 let wide=true;
 const option=(name,shown)=>({
  isConnected:true,
  getClientRects:()=>shown()?[{}]:[],
  closest:()=>null,
  focus:()=>focused.push(name),
 });
 const shortcut=option('shortcut',()=>wide);
 const compact=option('compact',()=>!wide);
 const active=option('selected',()=>true);
 active.getBoundingClientRect=()=>({left:0,right:60});
 const rail={clientWidth:320,querySelector:selector=>selector==='[aria-current="page"]'?active:null};
 shortcut.hasAttribute=attr=>attr==='data-campaign-people-shortcut';
 compact.closest=selector=>selector==='.bottomnav'?rail:null;
 compact.getBoundingClientRect=()=>({left:240,right:320});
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
 // Both destinations fit exactly at 320. One pixel less would hide the selected tab.
 rail.clientWidth=319;
 context.campaignReturn={page:'spells',context:'hero-a',scroll:0,target:shortcut};
 vm.runInContext('returnFromCampaign();',context);
 assert.deepEqual(pages,['play','play','spells']);
 assert.deepEqual(focused,['shortcut','compact','selected']);
 // Return via the same compact button or a hidden sidebar Campaign button.
 const side=option('side',()=>wide);
 side.hasAttribute=()=>false;
 for(const target of [compact,side]){
  for(const width of [319,320]){
   rail.clientWidth=width;
   context.campaignReturn={page:'hero',context:'hero-a',scroll:0,target};
   vm.runInContext('returnFromCampaign();',context);
  }
 }
 assert.deepEqual(focused.slice(3),['selected','compact','selected','compact']);
});

test('returning from Campaign restores a captured resource pane only in the same game',()=>{
 const body=source.slice(source.indexOf('function campaignReturnTarget(){'),source.indexOf('function restDialog('));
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


test('switching character tabs preserves requested page scroll without restoring a resource pane',()=>{
 const go=source.slice(source.indexOf('let displayedWorkspaceEntry='),source.indexOf('function campaignReturnTarget(){'));
 const events=[];
 let dialog=null;
 const context=vm.createContext({
  page:'hero',routeVersion:0,campaignEntry:null,
  $:()=>({open:false}),
  history:{replaceState(){}},
  window:{scrollTo:({top})=>events.push(top)},
  document:{getElementById:()=>dialog},
  closeModal:()=>{dialog.open=false;},
  SkazPrivateExit:{confirmNavigation:()=>false},
  SkazPlay:{remember(){}},
  render:()=>events.push('render'),
 });
 vm.runInContext(go+"\ngo('spells',null,{scrollTop:94});go('hero');go('inventory');",context);
 assert.deepEqual(events,['render',94,'render',0,'render',0]);
 assert.equal(context.routeVersion,3);
 dialog={open:true,querySelector:()=>({})};
 vm.runInContext("go('inventory');",context);
 assert.equal(context.routeVersion,3);
 assert.equal(dialog.open,true);
 vm.runInContext("go('play');",context);
 assert.equal(dialog.open,false);
 dialog={open:true,querySelector:()=>null};
 vm.runInContext("go('hero');",context);
 assert.equal(dialog.open,true);
});


test('campaign history restores the subsection only for its own entry, game and player',()=>{
 const routes=source.slice(source.indexOf('let displayedWorkspaceEntry='),source.indexOf('function go(p,'));
 const entry=(index,sequence='first')=>({index,sequence});
 let game='one',destination;
 const context=vm.createContext({
  page:'spells',SkazStorage:{contextKey:()=>game},SkazAccount:{userId:1},
  history:{length:3},location:{hash:'#campaign'},
  go:(route,section)=>{assert.equal(route,'campaign');destination=section;},
 });
 vm.runInContext(routes,context);
 function remember(id,section){
  context.id=id;context.section=section;
  vm.runInContext('displayedWorkspaceEntry=id;rememberCampaignSection(section)',context);
 }
 function restore(id){
  context.history.state={skazWorkspaceEntry:id};
  destination=undefined;
  vm.runInContext('followWorkspaceHash()',context);
  assert.deepEqual(context.history.state,{skazWorkspaceEntry:id});
  return destination;
 }
 remember(entry(0),'people');
 remember(entry(1),'journal');
 assert.equal(restore(entry(0)),'people');
 assert.equal(restore(entry(1)),'journal');
 assert.equal(restore(entry(0,'other')),null);
 remember(entry(0),'overview');
 assert.equal(restore(entry(0)),null);
 remember(entry(1),null);
 assert.equal(restore(entry(1)),null);
 remember(entry(2),'people');
 game='two';
 assert.equal(restore(entry(2)),null);
 game='one';
 assert.equal(restore(entry(2)),null);
 remember(entry(2),'actions');
 context.SkazAccount.userId=2;
 assert.equal(restore(entry(2)),null);
 context.SkazAccount.userId=1;
 assert.equal(restore(entry(2)),null);
});


test('private route confirmation preserves entries in both directions',()=>{
 const go=source.slice(source.indexOf('let displayedWorkspaceEntry='),source.indexOf('function campaignReturnTarget(){'));
 const events=[];
 const entries=['#journal','#hero','#inventory'].map((hash,index)=>({hash,state:{skazWorkspaceEntry:{sequence:"sample",index},original:hash}}));
 const dialog={open:true,querySelector:()=>({})};
 const location={hash:'#hero'};
 let cursor=1,choice,guarded=true;
 const follow=()=>vm.runInContext('followWorkspaceHash()',context);
 const context=vm.createContext({
  page:'hero',routeVersion:0,campaignEntry:null,location,
  history:{
   get state(){return entries[cursor].state;},
   get length(){return entries.length;},
   replaceState:(state,_title,hash)=>{entries[cursor].state=structuredClone(state);if(hash)entries[cursor].hash=location.hash=hash;},
   go(delta){cursor+=delta;location.hash=entries[cursor].hash;follow();},
   pushState(state,_title,hash){entries.splice(++cursor,entries.length,{state:structuredClone(state),hash});location.hash=hash;},
  },
  window:{scrollTo(){ }},
  revealCharacterTabsAtTop(){},
  focusPrivateRouteHeading(){events.push('destination focus');return null;},
  document:{getElementById:()=>dialog},
  closeModal:()=>{events.push('close');dialog.open=false;},
  SkazPrivateExit:{cancelNavigation(){},confirmNavigation(container,resume,restoreHistory){
   assert.equal(container,dialog);
   if(!guarded)return false;
   choice={resume,restoreHistory};
   return true;
  }},
  SkazPlay:{remember:p=>events.push(p)},
  render:()=>events.push('render'),
 });
 vm.runInContext(go+"\ngo('hero');",context);
 events.length=0;
 const original=structuredClone(entries);
 for(const pending of [0,2]){
  cursor=pending;location.hash=entries[cursor].hash;
  follow();
  assert.equal(context.page,'hero');
  assert.equal(context.routeVersion,0);
  assert.equal(dialog.open,true);
  assert.deepEqual(events,[]);
  assert.deepEqual(entries,original);
  choice.restoreHistory();
  assert.equal(cursor,1);
  assert.equal(location.hash,'#hero');
  assert.deepEqual(entries,original);
 }
 cursor=0;location.hash='#journal';
 follow();
 guarded=false;
 choice.resume();
 assert.equal(context.page,'journal');
 assert.equal(context.routeVersion,1);
 assert.equal(dialog.open,false);
 assert.equal(cursor,0);
 assert.deepEqual(entries,original);
 assert.deepEqual(events,['close','journal','render','destination focus']);

dialog.open=true;
 guarded=true;
 cursor=1;location.hash='#hero';
 context.page='hero';
 follow();
 entries[0].state=null;
 cursor=0;location.hash='#journal';
 follow();
 assert.equal(context.page,'hero');
 assert.equal(dialog.open,true);
 choice.restoreHistory();
 assert.equal(location.hash,'#hero');
 assert.deepEqual(entries.map(entry=>entry.hash),['#journal','#hero']);
 assert.equal(entries[0].state.skazWorkspaceEntry.index,0);
 assert.equal(entries[1].state.skazWorkspaceEntry.index,1);
});

test('a size change reveals clipped focus in an opted-in dialog without replacing or refocusing it',()=>{
 const start=source.indexOf('function dialogControlRegion(');
 const end=source.indexOf('const workspaceNavButtons=',start);
 assert.ok(start>=0&&end>start,'dialog control visibility code is present');
 const region={scrollTop:0,getBoundingClientRect:()=>({top:20,bottom:400})};
 let position={top:420,bottom:464};
 let fieldType='resize-enabled';
 let label=null,inlineNav=null,featureDescription=null,featPicker=null;
 let labelSelector='#sheet-form .sheet-counter label';
 const inlineCalls=[],scrolls=[];
 const field={
  matches(selector){
   if(selector===':focus-visible')return true;
   if(selector.includes('[data-rule-note]'))return fieldType==='agreement';
   if(selector.includes('#hp-value'))return this.id==='hp-value';
   if(selector==='select')return fieldType==='feat-picker';
   if(selector==='#class-advancement-host details[data-advancement-reading][open] > summary')return Boolean(featureDescription)&&fieldType!=='feat-picker';
   if(selector.includes('[data-dialog-viewport="form"]'))return fieldType==='keyboard-form';
   if(selector.includes('[data-reveal-focus-on-resize]'))return fieldType==='resize-enabled'||fieldType==='feat-picker';
   return false;
  },
  closest(selector){
   if(selector==='#dialog-content')return region;
   if(selector.split(', ').includes(labelSelector))return label;
   if(selector==='.catalog-reader-actions')return inlineNav;
   if(selector==='[data-advancement-feat-picker]')return featPicker;
   return null;
  },
  get nextElementSibling(){return featureDescription;},
  parentElement:{contains:node=>node===featureDescription},
  getBoundingClientRect(){return {...position,height:position.bottom-position.top};},
  scrollIntoView(options){
   scrolls.push({...options});
   if(position.bottom>400){const height=position.bottom-position.top;position={top:400-height,bottom:400};}
  }
 };
 const context=vm.createContext({document:{activeElement:field},window:{innerHeight:500},
  getComputedStyle:()=>({outlineWidth:'2px',outlineOffset:'2px'}),
  SkazUI:{revealInlineControl(...args){inlineCalls.push(args);}},
 });
 vm.runInContext('let dialogReadingFocus=null;\n'+source.slice(start,end),context);
 vm.runInContext('revealWorkspaceDialogControl()',context);
 assert.equal(scrolls.length,0,'viewport scrolling by itself preserves the player’s position');
 fieldType='agreement';
 position={top:348,bottom:420};
 vm.runInContext('revealWorkspaceDialogControl()',context);
 assert.equal(scrolls.length,1,'Tab reveals a partially clipped agreement note before any resize');
 assert.equal(region.scrollTop,4);
 fieldType='resize-enabled';
 position={top:420,bottom:464};
 scrolls.length=0;
 region.scrollTop=0;
 vm.runInContext('revealWorkspaceDialogControl({resized:true})',context);
 assert.deepEqual(scrolls,[{block:'nearest',inline:'nearest',behavior:'instant'}]);
 assert.equal(region.scrollTop,4,'an engine aligning to the box edge gets the missing focus clearance');
 position={top:100,bottom:144};
 vm.runInContext('revealWorkspaceDialogControl({resized:true})',context);
 assert.equal(scrolls.length,1,'already visible focus does not change scroll');
 assert.equal(region.scrollTop,4);
 for(const id of ['campaign-editor-submit','campaign-reconcile']){
  field.id=id;
  position={top:245,bottom:342};
  let messageTop=-4;
  region.querySelector=selector=>selector==='#campaign-editor-message'?
   {textContent:'Повторить запрос',getBoundingClientRect:()=>({top:messageTop})}:null;
  region.scrollTop=100;
  const reveal=()=>vm.runInContext('revealWorkspaceDialogControl({resized:true})',context);
  reveal();
  assert.equal(region.scrollTop,76,'include the clipped alert when the action still fits');
  messageTop=22;
  reveal();
  assert.equal(region.scrollTop,76,'a visible message needs no movement');
  messageTop=-200;
  reveal();
  assert.equal(region.scrollTop,76,'a long error cannot push the action below the keyboard');
  messageTop=-4;
  context.window.visualViewport={scale:2,offsetTop:0,height:500};
  reveal();
  assert.equal(region.scrollTop,76,'leave the zoomed reading position alone');
  delete context.window.visualViewport;
  messageTop=100;
  position={top:342,bottom:420};
  reveal();
  assert.equal(region.scrollTop,100,'scroll far enough for the button outline');
 }
 field.id='hp-value';
 position={top:342,bottom:390};
 let caption={top:310,bottom:422};
 field.labels=[{getBoundingClientRect:()=>caption}];
 region.scrollTop=100;
 const revealHp=()=>vm.runInContext('revealWorkspaceDialogControl({resized:true})',context);
 revealHp();
 assert.equal(region.scrollTop,126,'include the lower lines of a label beside the health field');
 caption={top:-80,bottom:460};
 revealHp();
 assert.equal(region.scrollTop,126,'a taller label must not displace a visible field');
 position={top:354,bottom:402};
 revealHp();
 assert.equal(region.scrollTop,132,'keep the field outline visible when its label cannot fit');
 delete field.labels;
 delete field.id;
 delete region.querySelector;
 region.scrollTop=4;
 position={top:355,bottom:399};
 vm.runInContext('revealWorkspaceDialogControl({resized:true})',context);
 assert.equal(scrolls.length,2,'a clipped focus outline requires the same reveal');
 position={top:420,bottom:464};
 fieldType='other';
 vm.runInContext('revealWorkspaceDialogControl({resized:true})',context);
 assert.equal(scrolls.length,2,'unrelated dialogs retain their former behavior');
 fieldType='keyboard-form';
 vm.runInContext('revealWorkspaceDialogControl()',context);
 assert.equal(scrolls.length,3,'existing keyboard-fitted dialog still reveals its focused control');
 let labelHeight=78;
 label={
  getBoundingClientRect:()=>({top:-9,bottom:-9+labelHeight,height:labelHeight}),
  scrollIntoView:options=>scrolls.push('label'),
 };
 fieldType='resize-enabled';
 position={top:28,bottom:72};
 vm.runInContext('revealWorkspaceDialogControl({resized:true})',context);
 assert.equal(scrolls.at(-1),'label','a visible field still reveals its clipped label');
 scrolls.pop();
 labelSelector='.catalog-write-controls';
 labelHeight=186;
 vm.runInContext('revealWorkspaceDialogControl({resized:true})',context);
 assert.equal(scrolls.at(-1),'label','quantity and actions stay together when the group fits');
 const group=label;
 for(const [feedbackBottom,shift] of [[390,0],[430,34],[780,176]]){
  label={
   getBoundingClientRect:()=>({top:200,bottom:386,height:186}),
   scrollIntoView(){},
   nextElementSibling:{
    classList:{contains:name=>name==='catalog-save-feedback'},
    getBoundingClientRect:()=>({bottom:feedbackBottom})
   }
  };
  position={top:342,bottom:386};
  region.scrollTop=0;
  vm.runInContext('revealWorkspaceDialogControl({resized:true})',context);
  assert.equal(region.scrollTop,shift,'reserve feedback space without clipping the controls');
 }
 label=group;
 position={top:420,bottom:464};
 labelHeight=420;
 vm.runInContext('revealWorkspaceDialogControl({resized:true})',context);
 assert.equal(scrolls.length,5,'short regions still reveal the field itself');
 assert.equal(scrolls.at(-1).block,'nearest');
 region.scrollTop=0;
 region.parentElement={clientTop:1,clientHeight:367,getBoundingClientRect:()=>({top:20,bottom:389})};
 position={top:355,bottom:390};
 vm.runInContext('revealWorkspaceDialogControl({resized:true})',context);
 assert.equal(region.scrollTop,6,'the outer dialog can clip the edge inside the scrollable content box');
 assert.equal(context.document.activeElement,field);

 region.contains=control=>control===field;
 region.parentElement.getAttribute=()=> 'when-visible';
 context.readingRegion=region;
 context.window.innerWidth=820;
 position={top:387,bottom:431};
 vm.runInContext('rememberDialogReadingFocus(readingRegion,true)',context);
 position={top:490,bottom:534};
 const beforeReadingScroll=scrolls.length;
 context.window.innerWidth=700;
 vm.runInContext('revealWorkspaceDialogControl({resized:true})',context);
 assert.equal(scrolls.length,beforeReadingScroll,'a previous manual scroll away from focus keeps the reading position');
 position={top:100,bottom:144};
 vm.runInContext('rememberDialogReadingFocus(readingRegion)',context);
 position={top:490,bottom:534};
 context.window.innerWidth=680;
 vm.runInContext('rememberDialogReadingFocus(readingRegion,true)',context);
 vm.runInContext('revealWorkspaceDialogControl({resized:true})',context);
 assert.equal(scrolls.length,beforeReadingScroll+1,'a layout scroll cannot hide the previous visible focus from the resize handler');
 const nav={dataset:{dialogSticky:'top'},contains:()=>false,getBoundingClientRect:()=>({bottom:145})};
 region.querySelectorAll=()=>[nav];
 context.getComputedStyle=node=>node===nav?{position:'sticky'}:{outlineWidth:'2px',outlineOffset:'2px'};
 position={top:89,bottom:133};
 region.scrollTop=500;
 vm.runInContext('revealWorkspaceDialogControl({resized:true})',context);
 assert.equal(region.scrollTop,440,'the sticky bar leaves space for the focus outline');
 nav.contains=()=>true;
 vm.runInContext('revealWorkspaceDialogControl({resized:true})',context);
 assert.equal(region.scrollTop,440,'a button in the sticky bar is visible inside it');
 const footer={dataset:{dialogSticky:'bottom'},contains:()=>false,getBoundingClientRect:()=>({top:310})};
 region.querySelectorAll=()=>[footer];
 context.getComputedStyle=node=>node===footer?{position:'sticky'}:{outlineWidth:'2px',outlineOffset:'2px'};
 position={top:315,bottom:359};
 vm.runInContext('revealWorkspaceDialogControl({resized:true})',context);
 assert.equal(region.scrollTop,493,'the sticky action leaves room above it for the focused control');
 context.getComputedStyle=node=>node===footer?{position:'static'}:{outlineWidth:'2px',outlineOffset:'2px'};
 vm.runInContext('revealWorkspaceDialogControl({resized:true})',context);
 assert.equal(region.scrollTop,493,'an action in the normal flow leaves the viewport bounds alone');
 inlineNav={getBoundingClientRect:()=>({left:10,right:170})};
 region.querySelectorAll=()=>[];
 position={top:100,bottom:144,left:100,right:140};
 vm.runInContext('rememberDialogReadingFocus(readingRegion)',context);
 position={top:100,bottom:144,left:145,right:185};
 context.window.innerWidth=640;
 vm.runInContext('revealWorkspaceDialogControl({resized:true})',context);
 assert.equal(inlineCalls.length,1);
 assert.equal(inlineCalls[0][0],inlineNav);
 assert.equal(inlineCalls[0][1],field);
 assert.equal(inlineCalls[0][2].includeOutline,true);
 position={top:100,bottom:144,left:100,right:140};
 vm.runInContext('rememberDialogReadingFocus(readingRegion)',context);
 position={top:100,bottom:144,left:145,right:185};
 vm.runInContext('rememberDialogReadingFocus(readingRegion,true)',context);
 context.window.innerWidth=625;
 vm.runInContext('revealWorkspaceDialogControl({resized:true})',context);
 assert.equal(inlineCalls.length,1,'manual horizontal scrolling also keeps its position on resize');

 inlineNav=null;
 region.parentElement.getAttribute=()=>'';
 vm.runInContext('dialogReadingFocus=null;',context);
 position={top:348,bottom:385};
 featureDescription={getBoundingClientRect:()=>({top:391,bottom:480})};
 context.getComputedStyle=node=>node===featureDescription?{lineHeight:'31px'}:{outlineWidth:'2px',outlineOffset:'2px'};
 region.scrollTop=0;
 vm.runInContext('revealWorkspaceDialogControl()',context);
 assert.equal(region.scrollTop,0,'reading scroll is not forced back to the heading');
 vm.runInContext('revealWorkspaceDialogControl({resized:true})',context);
 assert.equal(region.scrollTop,38,'the full first line fits below the focused summary after resizing');
 position={top:-80,bottom:-36};
 context.window.innerWidth=700;
 vm.runInContext('rememberDialogReadingFocus(readingRegion,true)',context);
 context.window.innerWidth=390;
 vm.runInContext('revealWorkspaceDialogControl({resized:true})',context);
 assert.equal(region.scrollTop,38,'reading past the heading suppresses the rewind even in the advancement dialog');
 const openFeatureDescription=featureDescription;
 featureDescription=null;
 const beforeCollapsedReveal=scrolls.length;
 vm.runInContext('revealWorkspaceDialogControl({resized:true})',context);
 assert.equal(scrolls.length,beforeCollapsedReveal+1,'after closing the description, an offscreen heading needs the normal focus reveal');
 assert.equal(context.document.activeElement,field);
 featureDescription=openFeatureDescription;
 assert.equal(context.document.activeElement,field);
 region.parentElement.clientHeight=60;
 position={top:26,bottom:70};
 vm.runInContext('rememberDialogReadingFocus(readingRegion)',context);
 featureDescription.getBoundingClientRect=()=>({top:77,bottom:160});
 region.scrollTop=0;
 vm.runInContext('revealWorkspaceDialogControl({resized:true})',context);
 assert.equal(region.scrollTop,0,'the title remains the priority if its first line cannot fit');

 region.parentElement.clientHeight=367;
 position={top:-80,bottom:-36};
 let paragraph={top:-19,bottom:101,height:120};
 featureDescription.getBoundingClientRect=()=>paragraph;
 context.window.innerWidth=700;
 vm.runInContext('rememberDialogReadingFocus(readingRegion)',context);
 region.scrollTop=400;
 context.window.innerHeight=440;
 vm.runInContext('revealWorkspaceDialogControl({resized:true})',context);
 assert.equal(region.scrollTop,400,'a height-only change does not move the reading position');
 context.window.innerWidth=390;
 paragraph={top:-5,bottom:265,height:270};
 vm.runInContext('revealWorkspaceDialogControl({resized:true})',context);
 assert.equal(region.scrollTop,464,'the same paragraph stays at its relative reading position after wrapping');
 assert.equal(context.document.activeElement,field);

 fieldType='feat-picker';
 let selectedSummary={
  nextElementSibling:featureDescription,
  parentElement:{contains:node=>node===featureDescription},
 };
 featPicker={querySelector:()=>selectedSummary};
 context.window.innerWidth=700;
 position={top:100,bottom:144};
 vm.runInContext('rememberDialogReadingFocus(readingRegion)',context);
 position={top:-80,bottom:-36};
 context.window.innerWidth=700;
 paragraph={top:-19,bottom:101,height:120};
 vm.runInContext('rememberDialogReadingFocus(readingRegion,true)',context);
 region.scrollTop=500;
 context.window.innerWidth=390;
 paragraph={top:-5,bottom:265,height:270};
 vm.runInContext('revealWorkspaceDialogControl({resized:true})',context);
 assert.equal(region.scrollTop,564,'scrolling into the selected feat preserves its paragraph with focus still on the list');
 assert.equal(context.document.activeElement,field);
 selectedSummary={...selectedSummary};
 const beforeChangedSelection=scrolls.length;
 vm.runInContext('revealWorkspaceDialogControl({resized:true})',context);
 assert.equal(scrolls.length,beforeChangedSelection+1,'an old paragraph cannot suppress focus reveal after a different feat is selected');
 selectedSummary=null;
 vm.runInContext('rememberDialogReadingFocus(readingRegion,true)',context);
 vm.runInContext('revealWorkspaceDialogControl({resized:true})',context);
 assert.equal(scrolls.length,beforeChangedSelection+2,'a collapsed description leaves normal focus reveal in control');
});


test('keyboard focus reveals the whole class card above the sticky review footer',()=>{
 const start=source.indexOf('function dialogControlRegion(');
 const end=source.indexOf('const workspaceNavButtons=',start);
 let footerTop=340, keyboard=true, cardScrolls=0;
 const footer={dataset:{dialogSticky:'bottom'},contains:()=>false,getBoundingClientRect:()=>({top:footerTop})};
 const region={scrollTop:0,querySelectorAll:()=>[footer],getBoundingClientRect:()=>({top:20,bottom:400})};
 let titleScrolls=0, titleHeight=34, copyScrolls=0, copyHeight=52;
 const text={
  getBoundingClientRect:()=>({top:323-region.scrollTop,bottom:323+copyHeight-region.scrollTop,height:copyHeight}),
  scrollIntoView:()=>{copyScrolls++;},
 };
 const title={
  parentElement:text,
  getBoundingClientRect:()=>({top:323-region.scrollTop,bottom:323+titleHeight-region.scrollTop,height:titleHeight}),
  scrollIntoView:()=>{titleScrolls++;},
 };
 const card={
  querySelector:selector=>selector==='strong'?title:null,
  getBoundingClientRect:()=>({top:310-region.scrollTop,bottom:390-region.scrollTop,height:80}),
  scrollIntoView:()=>{cardScrolls++;},
 };
 const field={
  nextElementSibling:card,
  matches:selector=>selector==='.advancement-class-choice input'
   ||keyboard&&(selector==='.advancement-class-choice input:focus-visible'||selector.includes('[data-reveal-focus-on-resize]')),
  closest:selector=>selector==='#dialog-content'?region:null,
  getBoundingClientRect:()=>({top:310-region.scrollTop,bottom:311-region.scrollTop,height:1}),
  scrollIntoView:()=>assert.fail('the hidden radio is not the visible target'),
 };
 const context=vm.createContext({document:{activeElement:field},window:{innerHeight:500},
  getComputedStyle:node=>node===footer?{position:'sticky'}:{outlineWidth:'2px',outlineOffset:'2px'},
 });
 vm.runInContext('let dialogReadingFocus=null;'+source.slice(start,end),context);
 vm.runInContext('revealWorkspaceDialogControl()',context);
 assert.equal(region.scrollTop,54);
 assert.equal(cardScrolls,1);
 assert.equal(context.document.activeElement,field);
 vm.runInContext('revealWorkspaceDialogControl()',context);
 assert.equal(cardScrolls,1,'the visible card keeps its scroll position');

 footerTop=312;
 vm.runInContext('revealWorkspaceDialogControl({resized:true})',context);
 assert.equal(region.scrollTop,82);
 assert.equal(cardScrolls,2);

 footerTop=95;
 region.scrollTop=0;
 vm.runInContext('revealWorkspaceDialogControl({resized:true})',context);
 assert.equal(region.scrollTop,280,'the title and requirements are visible if the card cannot fit');
 assert.equal(copyScrolls,1);
 assert.equal(titleScrolls,0);
 assert.equal(context.document.activeElement,field);

 copyHeight=92;
 region.scrollTop=0;
 vm.runInContext('revealWorkspaceDialogControl({resized:true})',context);
 assert.equal(title.getBoundingClientRect().top,20,'an oversized class starts at the top of the usable region');
 assert.equal(footerTop-title.getBoundingClientRect().bottom,41,'the space below the title shows the first requirements');
 vm.runInContext('revealWorkspaceDialogControl({resized:true})',context);
 assert.equal(region.scrollTop,303,'a second layout does not move the selection');
 assert.equal(copyScrolls,1);
 assert.equal(titleScrolls,1);

 titleHeight=80;
 region.scrollTop=0;
 vm.runInContext('revealWorkspaceDialogControl({resized:true})',context);
 assert.equal(region.scrollTop,303,'a title taller than the viewport is aligned by its first line');
 assert.equal(context.document.activeElement,field);

 keyboard=false;
 region.scrollTop=0;
 vm.runInContext('revealWorkspaceDialogControl()',context);
 assert.equal(region.scrollTop,0,'a pointer selection does not force scrolling');

 footerTop=340;
 vm.runInContext('revealWorkspaceDialogControl({advancementStep:true})',context);
 assert.equal(region.scrollTop,54,'returning by touch reveals the selected card');
 assert.equal(cardScrolls,3);
 assert.equal(context.document.activeElement,field);
});

test('the multiclass step reveals its heading on resize and keeps deliberate scrolling',()=>{
 const start=source.indexOf('function dialogControlRegion(');
 const end=source.indexOf('const workspaceNavButtons=',start);
 let headingTop=255, footerTop=160;
 const footer={dataset:{dialogSticky:'bottom'},contains:()=>false,getBoundingClientRect:()=>({top:footerTop})};
 const region={scrollTop:0,contains:()=>true,querySelectorAll:()=>[footer],getBoundingClientRect:()=>({top:14,bottom:210})};
 const heading={
  matches:selector=>selector==='#dialog[data-class-advancement="multiclass"] #class-advancement-host h3[data-advancement-plan]',
  closest:selector=>selector==='#dialog-content'?region:null,
  getBoundingClientRect:()=>({top:headingTop-region.scrollTop,bottom:headingTop-region.scrollTop+30,height:30}),
 };
 const context=vm.createContext({document:{activeElement:heading},window:{innerHeight:212},
  getComputedStyle:node=>node===footer?{position:'sticky'}:{},
 });
 vm.runInContext('let dialogReadingFocus=null;'+source.slice(start,end),context);
 vm.runInContext('rememberDialogReadingFocus(region)',Object.assign(context,{region}));
 vm.runInContext('revealWorkspaceDialogControl({advancementStep:true})',context);
 assert.equal(region.scrollTop,237);
 vm.runInContext('revealWorkspaceDialogControl({resized:true})',context);
 assert.equal(region.scrollTop,237,'an early resize must not restore the position from before the heading was revealed');
 assert.equal(context.document.activeElement,heading);
 region.scrollTop=0;
 headingTop=65;
 vm.runInContext('revealWorkspaceDialogControl({advancementStep:true})',context);
 assert.equal(region.scrollTop,0);
 vm.runInContext('rememberDialogReadingFocus(region)',Object.assign(context,{region}));
 context.window.innerHeight=140;
 footerTop=80;
 vm.runInContext('revealWorkspaceDialogControl({resized:true})',context);
 assert.equal(region.scrollTop,47,'the heading moves below the top edge when the sticky footer clips it');
 vm.runInContext('rememberDialogReadingFocus(region)',context);
 region.scrollTop=130;
 vm.runInContext('rememberDialogReadingFocus(region,true)',context);
 context.window.innerHeight=160;
 region.scrollTop=0;
 vm.runInContext('revealWorkspaceDialogControl({resized:true})',context);
 assert.equal(region.scrollTop,130,'deliberate reading position survives reflow');
 assert.equal(context.document.activeElement,heading);
});
for(const owner of ['#play-summon-form','#play-turn-form','.charges-fields >'])test(owner+' reveals the field label only when it fits above the keyboard',()=>{
 const start=source.indexOf('function dialogControlRegion(');
 const end=source.indexOf('const workspaceNavButtons=',start);
 const viewport={offsetTop:40,height:165};
 const region={getBoundingClientRect:()=>({top:45,bottom:200})};
 const calls=[];
 let top=16;
 const label={
  getBoundingClientRect:()=>({top,bottom:top+101,height:101}),
  scrollIntoView:()=>calls.push('label'),
 };
 const field={
  matches:selector=>selector.includes('[data-dialog-viewport="form"]'),
  closest:selector=>selector==='#dialog-content'?region:selector===owner+' label'?label:null,
  getBoundingClientRect:()=>({top:top+39,bottom:top+101,height:62}),
  scrollIntoView:()=>calls.push('input'),
 };
 const context=vm.createContext({document:{activeElement:field},window:{visualViewport:viewport}});
 vm.runInContext('let dialogReadingFocus=null;'+source.slice(start,end),context);
 const reveal=()=>vm.runInContext('revealWorkspaceDialogControl()',context);
 reveal();
 assert.deepEqual(calls,['label'],'the input alone is visible, but its label is clipped');
 top=52;
 reveal();
 assert.deepEqual(calls,['label'],'no scrolling when both are visible');
 viewport.height=90;
 reveal();
 assert.deepEqual(calls,['label','input'],'a narrow keyboard gap must still show the input');
});

test('Tab reveals a multiclass field and its label above the sticky wizard controls when they fit',()=>{
 const start=source.indexOf('function dialogControlRegion(');
 const end=source.indexOf('const workspaceNavButtons=',start);
 let footerTop=340, labelScrolls=0, fieldScrolls=0;
 const footer={dataset:{dialogSticky:'bottom'},contains:()=>false,getBoundingClientRect:()=>({top:footerTop})};
 const region={scrollTop:0,querySelectorAll:()=>[footer],getBoundingClientRect:()=>({top:20,bottom:400})};
 const label={
  getBoundingClientRect:()=>({top:295-region.scrollTop,bottom:388-region.scrollTop,height:93}),
  scrollIntoView:()=>{labelScrolls++;},
 };
 const field={
  matches:selector=>selector.includes('.advancement-field')&&selector.endsWith(':focus-visible'),
  closest:selector=>selector==='#dialog-content'?region:selector==='.advancement-field'?label:null,
  getBoundingClientRect:()=>({top:335-region.scrollTop,bottom:385-region.scrollTop,height:50}),
  scrollIntoView:()=>{fieldScrolls++;},
 };
 const context=vm.createContext({document:{activeElement:field},window:{innerHeight:450},
  getComputedStyle:node=>node===footer?{position:'sticky'}:{outlineWidth:'2px',outlineOffset:'2px'},
 });
 vm.runInContext('let dialogReadingFocus=null;'+source.slice(start,end),context);
 vm.runInContext('revealWorkspaceDialogControl()',context);
 assert.equal(region.scrollTop,52);
 assert.equal(labelScrolls,1);
 assert.equal(fieldScrolls,0);
 vm.runInContext('revealWorkspaceDialogControl()',context);
 assert.equal(region.scrollTop,52,'an already visible field does not move');
 assert.equal(labelScrolls,1);

 // Composition has a regular action below the rows, not a second sticky bar.
 field.type='number';
 const closest=field.closest;
 field.closest=selector=>selector==='.advancement-composition-row'?{}:closest(selector);
 let actionEnd=520;
 region.querySelector=selector=>selector==='[data-advancement-composition-actions] button.primary:not([hidden])'
  ?{getBoundingClientRect:()=>({bottom:actionEnd-region.scrollTop})}:null;
 vm.runInContext('revealWorkspaceDialogControl()',context);
 assert.equal(region.scrollTop,184,'show confirmation together with the label and input');
 vm.runInContext('revealWorkspaceDialogControl()',context);
 assert.equal(region.scrollTop,184,'keyboard resize does not cause drift');
 actionEnd=940;
 region.scrollTop=0;
 vm.runInContext('revealWorkspaceDialogControl()',context);
 assert.equal(region.scrollTop,52,'a long class list keeps the field in view first');

 field.type='search';
 const results={getBoundingClientRect:()=>({bottom:940-region.scrollTop})};
 const filters={nextElementSibling:{textContent:'Выбрано 0 из 2'},
  parentElement:{querySelector:s=>s===':scope > .advancement-spell-results'?results:null}};
 field.closest=selector=>selector==='.advancement-spell-filters'?filters:closest(selector);
 region.scrollTop=0;
 vm.runInContext('revealWorkspaceDialogControl()',context);
 assert.equal(region.scrollTop,270,'show results without scrolling the search label away');
 results.hidden=true;
 region.scrollTop=0;
 vm.runInContext('revealWorkspaceDialogControl()',context);
 assert.equal(region.scrollTop,52,'ignore hidden results');
 field.closest=closest;

 footerTop=90;
 region.scrollTop=0;
 vm.runInContext('revealWorkspaceDialogControl()',context);
 assert.equal(region.scrollTop,299,'the field remains visible when the whole label is too tall');
 assert.equal(fieldScrolls,1);
 assert.equal(context.document.activeElement,field);
});

for(const [kind,selector,dataset] of [
 ['catalog','#catalog-results [data-catalog-entry]',{catalogEntry:'0'}],
 ['spellbook','#personal-spell-results [data-personal-spell]',{personalSpell:'acid-splash'}],
])
test(`closing a ${kind} description reveals its name without disturbing a visible title or a newer focus`,()=>{
 const shifts=[];
 let top=1030,offset=60;
 const name={getBoundingClientRect:()=>({top:top+offset,bottom:top+offset+22})};
 const tile={
  isConnected:true,dataset,
  closest:query=>query.split(', ').includes(selector)?tile:null,
  querySelector:selector=>selector==='strong'?name:null,
  getBoundingClientRect:()=>({top,bottom:top+520}),
  focus(options){assert.equal(options.preventScroll,true);document.activeElement=tile;}
 };
 const body={},document={body,activeElement:tile,getElementById:()=>null};
 const dialog={open:false,showModal(){this.open=true;},contains:()=>false,removeAttribute(){}};
 const content={focus(){},querySelector:()=>null};
 const context=vm.createContext({
  document,window:{scrollBy({top:delta}){shifts.push(delta);top-=delta;}},
  routeVersion:1,SkazStorage:{contextKey:()=>'A'},
  workspaceVerticalBounds:()=>({top:10,bottom:300}),
  workspaceControlVisible:(el,{fully})=>{assert.equal(fully,true);const r=el.getBoundingClientRect();return r.top>=10&&r.bottom<=300;},
  getComputedStyle:()=>({position:'static'}),scheduleWorkspaceNotice(){},
  $:id=>({'#dialog':dialog,'#dialog-content':content,'#toast':{}})[id],
 });
 vm.runInContext(conditionFocus+modal,context);
 const close=focus=>{
  document.activeElement=tile;
  vm.runInContext('modal("Read")',context);
  dialog.open=false;
  document.activeElement=focus;
  vm.runInContext('restoreWorkspaceDialogFocus()',context);
 };
 close(body);
 assert.equal(document.activeElement,tile);
 assert.equal(top,16);
 close(tile);
 assert.equal(shifts.length,1);
 top=-900;
 const search={};
 close(search);
 assert.equal(document.activeElement,search);
 assert.equal(shifts.length,1);
 offset=330;
 close(tile);
 assert.equal(name.getBoundingClientRect().top,16);
});

for(const [target,props] of Object.entries({
 draft:{},readonly:{readOnly:true},disabled:{disabled:true},input:{tagName:'INPUT'},
}))
test(`dialog reflow only follows active editable textareas: ${target}`,()=>{
 const field={value:'Ворота',selectionStart:5,selectionEnd:6,selectionDirection:'backward',
  clientWidth:360,clientHeight:100,scrollHeight:300,scrollTop:185,tagName:'TEXTAREA',...props};
 const viewport={scale:1};
 const document={activeElement:field};
 const scope=vm.createContext({document,window:{visualViewport:viewport},
  getComputedStyle:()=>({lineHeight:'24px',paddingLeft:'8px',paddingRight:'8px',paddingTop:'8px'})});
 vm.runInContext(source.slice(source.indexOf('function textareaEndGap('),source.indexOf('function biographyCursor(')),scope);
 const remember=type=>scope.rememberDialogTextarea({target:field,type});
 const resize=()=>scope.resizeDialogTextarea();
 remember('focusin');
 field.clientWidth=280;field.scrollHeight=440;
 remember('scroll'); // layout scroll before the resize event
 resize();
 if(target!=='draft'){
  assert.equal(field.scrollTop,185);
  return;
 }
 assert.ok(field.scrollTop>=340);
 field.scrollTop=0;remember('scroll');
 field.clientWidth=360;field.scrollHeight=300;resize();
 assert.equal(field.scrollTop,0);
 field.scrollTop=200;remember('input');
 viewport.scale=2;field.clientHeight=70;resize();
 assert.equal(field.scrollTop,200);
 viewport.scale=1;
 document.activeElement={...field};
 resize();
 assert.equal(document.activeElement.scrollTop,200,'replacement editor has no prior snapshot');
 document.activeElement=field;
 resize();
 assert.ok(field.scrollTop>=230);
 assert.deepEqual([field.selectionStart,field.selectionEnd,field.selectionDirection],[5,6,'backward']);
});

test('campaign Tab waits for layout and yields when focus has already moved',()=>{
 const start=source.indexOf("$('#dialog-content').addEventListener('focusin',event=>{");
 const handler=source.slice(start,source.indexOf("$('#dialog-content').addEventListener('scroll',event=>{",start));
 let focus,frame;
 const calls=[],document={};
 const no=()=>false;
 const context=vm.createContext({
  $:()=>({addEventListener:(type,fn)=>{if(type==='focusin')focus=fn;}}),document,
  isEntryControl:no,rememberDialogReadingFocus:no,isNoteControl:no,isAgreementControl:no,isKeyboardAdvancementField:no,
  editorFieldLabel:no,questStepForDescription:no,requestAnimationFrame:fn=>{frame=fn;},
  revealWorkspaceDialogControl:options=>calls.push(options.resized),
 });
 vm.runInContext(handler,context);
 const field={matches:selector=>selector.includes('.campaign-form')&&selector.includes(':focus-visible')};
 document.activeElement=field;
 focus({target:field});
 assert.deepEqual(calls,[]);
 document.activeElement={};
 frame();
 assert.deepEqual(calls,[]);
 document.activeElement=field;
 focus({target:field});
 frame();
 assert.deepEqual(calls,[true]);
 frame=null;
 focus({target:{matches:no}});
 assert.equal(frame,null,'unrelated controls keep native focus behavior');
});

test('nested Escape handles only one step, honours drafts and retains native cancel',()=>{
 const start=source.indexOf('function keepDialogOnCancel(');
 const end=source.indexOf("$('#skip-to-content').addEventListener",start);
 assert.ok(start>=0&&end>start);
 let returns=0,closes=0,prompts=0,canClose=true,campaign=false;
 const listeners={};
 const events={addEventListener:(type,fn)=>{listeners[type]=fn;}};
 const dialog={...events,open:true,querySelector:s=>s==='.campaign-form'&&campaign,close(){closes++;}};
 const context={
  document:events,$:()=>dialog,
  SkazCampaign:{allowClose(){prompts++;return canClose;}},
  modalCancel:()=>{returns++;return true;}
 };
 vm.runInNewContext(source.slice(start,end),context);
 function send(type,props={}){
  const event={key:'Escape',cancelable:true,preventDefault(){this.defaultPrevented=true;},...props};
  listeners[type](event);
  return Boolean(event.defaultPrevented);
 }
 for(const props of [{key:'Tab'},{isComposing:true},{cancelable:false}]){
  assert.equal(send('keydown',props),false);
 }
 send('keydown',{defaultPrevented:true});
 assert.ok(send('keydown',{repeat:true}));
 assert.equal(prompts,0);
 assert.ok(send('keydown'));
 context.modalCancel=null;
 assert.ok(send('keydown',{repeat:true}));
 assert.equal(send('keydown'),false,'ordinary dialog delegates one press to the browser');
 assert.deepEqual([returns,closes,prompts],[1,0,1]);
 context.modalCancel=()=>{returns++;return true;};
 canClose=false;
 assert.ok(send('keydown'));
 assert.equal(returns,1,'draft veto runs before nested return');
 canClose=true;
 assert.ok(send('cancel'));
 assert.equal(returns,2);
 context.modalCancel=()=>false;
 assert.ok(send('keydown'));
 assert.equal(closes,1,'invalid parent falls back to close');

 campaign=true;
 context.modalCancel=null;
 canClose=false;
 assert.ok(send('keydown'));
 assert.equal(closes,1,'declined campaign prompt keeps the draft open');
 canClose=true;
 assert.ok(send('keydown',{repeat:true}));
 assert.equal(closes,1);
 assert.ok(send('keydown'));
 assert.equal(closes,2);
});

test('one held Enter cannot trigger the next command after focus moves or a write completes',()=>{
 const end=source.indexOf('function dismissOutsideSessionMenu(');
 const start=source.lastIndexOf('let enterFromTransition=',end);
 assert.ok(start>=0&&end>start);
 let handle;
 vm.runInNewContext(source.slice(start,end),{document:{addEventListener:(key,listener)=>{handle=listener;}}});
 const press=(control,{key='Enter',repeat=true}={})=>{
  let blocked=false;
  handle({key,repeat,target:{closest:selector=>selector.split(', ').includes(control)},preventDefault(){blocked=true;}});
  return blocked;
 };
 for(const control of ['summary','button[aria-expanded]','button[aria-pressed]',
  '#workspace-health','#play-summon-form input','.hp-entry button','button[data-death-operation]','#confirm-death','#cancel-death',
  '#workspace-wallet','#inventory-wallet','#wallet-operations button','#wallet-operation-amount',
  '.play-actor-tools button','#play-summon-dialog button','#play-remove-active-summon',
  '#play-remove-summon-confirmation button','#play-switch-confirmation button',
  'button[data-play-turn-counter]','#play-turn-form button','#play-turn-form input',
  '.play-battle-controls button','#play-initiative-dialog button','button[data-resource][data-delta]','button[data-counter-delta]',
  'button[data-play-cast]','button[data-play-spend]','button[data-play-prepare]','button[data-inventory-remove]',
  'button[data-inventory-delta]','button[data-inventory-read]','button[data-personal-spell]','#spellbook-save',
  '#play-note','#quick-note','#quick-note-save','#add-note','#save-note']){
  assert.equal(press(control),true,control);
  assert.equal(press(control,{repeat:false}),false,control);
  assert.equal(press(control,{key:' '}),false,control);
  assert.equal(press(control,{key:'ArrowUp'}),false,control);
 }
 for(const other of ['textarea','input[type="search"]','button[data-page]'])assert.equal(press(other),false);
 assert.equal(press('#dialog .dialog-close',{repeat:false}),false);
 assert.equal(press('#dialog .dialog-close'),true,'cancel does not reopen the prompt');
 assert.equal(press('#book-add-spell'),true,'focus returned to opener');
 assert.equal(press('#book-add-spell',{repeat:false}),false);
 assert.equal(press('textarea'),false,'new gesture does not inherit close');
 assert.equal(press('button[data-biography-action]',{repeat:false}),false);
 assert.equal(press('textarea'),true,'opening the biography editor must not insert a newline');
 assert.equal(press('button[data-biography-action]'),true,'saving must not reopen the editor');
 assert.equal(press('textarea',{repeat:false}),false);
 assert.equal(press('textarea'),false,'a new gesture inside a multiline field can repeat');
});
