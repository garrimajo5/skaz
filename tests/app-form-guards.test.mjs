const healthSource=await readFile(new URL('../client/health.js',import.meta.url),'utf8');
const personalNoteSource=await readFile(new URL('../client/personal-note.js',import.meta.url),'utf8');
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
const profileRulesSource=await readFile(new URL('../client/profile-rules.js',import.meta.url),'utf8');
const conditionsSource=await readFile(new URL('../client/conditions.js',import.meta.url),'utf8');
const sheetSource=await readFile(new URL('../client/character-sheet.js',import.meta.url),'utf8');
const biographySource=await readFile(new URL('../client/character-biography.js',import.meta.url),'utf8');
const playSource=await readFile(new URL('../client/play.js',import.meta.url),'utf8');
const castingSource=await readFile(new URL('../client/casting.js',import.meta.url),'utf8');
const spellbookSource=await readFile(new URL('../client/spellbook.js',import.meta.url),'utf8');
const presentationSource=await readFile(new URL('../client/play-presentation.js',import.meta.url),'utf8');
const uiSource=await readFile(new URL('../client/ui.js',import.meta.url),'utf8');
const privateExitSource=await readFile(new URL('../client/private-exit.js',import.meta.url),'utf8');
const source=await readFile(new URL('../client/app.js',import.meta.url),'utf8');
const advancementSource=await readFile(new URL('../client/class-advancement.js',import.meta.url),'utf8');
function harness({hash='#hero',rememberedMode=null,protocol='http:',matchMedia}={}){
 let editable=true,revision=0;const elements=new Map(),handlers={},writes=[],pointerHandlers=new Map();
 const get=id=>{if(!elements.has(id))elements.set(id,{value:'',innerHTML:'',children:[],querySelector:()=>null,contains:()=>false,dataset:{},classList:{add(){},remove(){},toggle(){},contains:name=>id==='.'+name},focus(){},scrollIntoView(){},append(node){elements.set('#'+node.id,node);},setAttribute(){},removeAttribute(){},addEventListener(type,listener){handlers[id+':'+type]=listener;},showModal(){this.open=true;},close(){this.open=false;}});return elements.get(id);};
 const context=vm.createContext({structuredClone,URL,Blob,location:{protocol,hash},history:{replaceState(){}},localStorage:{getItem:()=>null},sessionStorage:{getItem:key=>key==='skaz-play-mode-v1'?rememberedMode:null,setItem(){}},setTimeout:()=>0,clearTimeout(){},queueMicrotask(){},
  document:{body:{dataset:{}},querySelector:get,querySelectorAll:()=>[],getElementById:id=>id==='blocked-form-message'?(elements.get('#'+id)||null):get('#'+id),createElement:()=>({setAttribute(){},scrollIntoView(){}}),addEventListener:(key,fn)=>{
   if(key.startsWith('pointer')||key==='mousedown'||key==='mouseup')pointerHandlers.set(key,[...(pointerHandlers.get(key)??[]),fn]);
   else handlers[key]=fn;
  }},window:{addEventListener(){},scrollTo(){},matchMedia},requestAnimationFrame(){},
  SkazStorage:{classFeats:()=>[],hasBoundFeatCounters:()=>false,can:action=>action==='character'&&editable,historyAvailable:()=>true,stats:()=>({abilities:{str:8,dex:14,con:14,int:12,wis:10,cha:18},armorClass:14,initiative:2,speed:30}),preference:()=> 'polar',paint(){},boot(){},setTheme(){},sessionTitle:()=>'',sessionDate:()=>'',contextKey:()=> 'same',snapshotKey:()=> 'same:'+revision,editable:()=>editable,commit:async(state,label)=>{writes.push({state:structuredClone(state),label});revision++;return {state};}},SkazEvents:{pendingCount:()=>0,syncJournalBadge(){},view:()=>'<section>События на проверку</section>'},SkazQuests:{view:()=>'<section>Задания кампании</section>'}
 });vm.runInContext(profileRulesSource,context);vm.runInContext(conditionsSource,context);vm.runInContext(healthSource,context);vm.runInContext(personalNoteSource,context);vm.runInContext(biographySource,context);vm.runInContext(sheetSource,context);vm.runInContext(presentationSource,context);vm.runInContext(castingSource,context);vm.runInContext(playSource,context);vm.runInContext(spellbookSource,context);vm.runInContext(uiSource,context);vm.runInContext(privateExitSource,context);vm.runInContext(source,context);
 const pointerEvent=(type,event)=>(pointerHandlers.get(type)??[]).forEach(listener=>listener(event));
 return {get,writes,keyDown:event=>handlers.keydown(event),pointerEvent,pointerDown:(target,properties={})=>pointerEvent('pointerdown',{target,...properties}),focusInsideNav:(button,nav='.bottomnav')=>handlers[nav+':focusin']({currentTarget:get(nav),target:{closest:()=>button}}),block:()=>editable=false,run:code=>vm.runInContext(code,context),state:()=>JSON.parse(vm.runInContext('JSON.stringify(state)',context)),click:(id,dataset={})=>handlers.click({target:{closest:()=>({id,dataset,focus(){},classList:{contains:()=>false}})}})};
}


test('search releases its scroll space when the keyboard closes after focus has moved',()=>{
  const h=harness();
  const style={removeProperty(key){assert.equal(key,'padding-block-end');delete this.paddingBlockEnd;}};
  h.get(h.run('workspaceSearchFields')).closest=()=>({style});
  h.run(`
   window.innerHeight=820;
   window.visualViewport={scale:1,height:359.5};
   document.activeElement={matches:()=>false};
   syncSearchKeyboardSpace();
  `);
  assert.equal(style.paddingBlockEnd,undefined);
  h.run('document.activeElement.matches=()=>true;syncSearchKeyboardSpace()');
  assert.equal(style.paddingBlockEnd,'461px');
  h.run('window.visualViewport.scale=2;syncSearchKeyboardSpace()');
  assert.equal(style.paddingBlockEnd,undefined);
  h.run('window.visualViewport.scale=1;syncSearchKeyboardSpace();document.activeElement=null;window.visualViewport.height=820;syncSearchKeyboardSpace()');
  assert.equal(style.paddingBlockEnd,undefined);
});

test('spell feat references describe the recovery of their own bound counters',()=>{
 const h=harness({hash:'#spells'});
 h.run(advancementSource);
 const result=h.run(`
  SkazStorage.initiateSpells=()=>[{name:'Черта',featId:'sample-feat',writable:false,ability:'int',
   initiate:{classId:'wizard',classes:[{id:'wizard',name:'Волшебник'}]},
   fixedSpell:{name:'Гадание',counterId:'first',recovery:['long-rest']},
   choice:{name:'Щит',warnings:[]},counterId:'second',recovery:['short-rest','long-rest']}];
  const bound=selectedFeatSpellPanels();
  const first=SkazStorage.initiateSpells;
  SkazStorage.initiateSpells=()=>first().map(row=>({...row,counterId:null,recovery:[]}));
  const manual=selectedFeatSpellPanels();
  [bound,manual,SkazClassAdvancement.featRecoveryLabel(['unverified-event'])];
 `);
 assert.match(result[0],/Гадание<\/button> · Запас в «Быстром доступе» · восстановление после длительного отдыха/);
 assert.match(result[0],/Щит<\/button> · Запас в «Быстром доступе» · восстановление после короткого отдыха или длительного отдыха/);
 assert.match(result[1],/Щит<\/button> · Ручной учёт/);
 assert.equal(result[2],'');
});

test('route changes close only the editor scoped to its original route',()=>{
 const h=harness();
 const dialog=h.get('#dialog');
 let routeBound=true;
 dialog.querySelector=selector=>selector==='[data-close-on-route-change]'&&routeBound?{}:null;
 dialog.showModal();
 h.run("go('hero')");
 assert.equal(dialog.open,true);
 h.run("go('play')");
 assert.equal(dialog.open,false);
 h.run("go('hero')");
 assert.equal(dialog.open,false);
 routeBound=false;
 dialog.showModal();
 h.run("go('play')");
 assert.equal(dialog.open,true);
});


test('a pressed navigation button stays still until release and focus can reveal it afterwards',()=>{
 for(const selector of ['.sidebar nav','.bottomnav']){
  const h=harness(),nav=h.get(selector);
  Object.assign(nav,{clientTop:0,clientLeft:0,clientHeight:320,clientWidth:320,
   scrollHeight:560,scrollWidth:560,scrollTop:0,scrollLeft:0,getBoundingClientRect:()=>({top:0,left:0})});
  const item={getClientRects:()=>[{}],getBoundingClientRect:()=>({top:315,bottom:425,left:315,right:425})};
  h.pointerEvent('mousedown',{button:0,target:{closest:()=>item}});
  h.focusInsideNav(item,selector);
  assert.deepEqual([nav.scrollTop,nav.scrollLeft],[0,0]);
  h.pointerEvent('mouseup',{});
  h.focusInsideNav(item,selector);
  assert.deepEqual([nav.scrollTop,nav.scrollLeft],selector==='.bottomnav'?[0,105]:[105,0]);
 }
});

test('focusing a bottom navigation button reveals it in both scroll directions',()=>{
 const h=harness();
 const nav=h.get('.bottomnav');
 Object.assign(nav,{clientWidth:320,clientLeft:0,scrollWidth:560,scrollLeft:0,getBoundingClientRect:()=>({left:0})});
 const item=(left,right)=>({getClientRects:()=>[{}],getBoundingClientRect:()=>({left,right})});
 h.focusInsideNav(item(315,425));
 assert.equal(nav.scrollLeft,105);
 h.focusInsideNav(item(-40,70));
 assert.equal(nav.scrollLeft,65);
 h.focusInsideNav(item(10,110));
 assert.equal(nav.scrollLeft,65);
});

test('entry controls keep their width and use the space below the close button only when needed',()=>{
 const h=harness();
 const edges=h.run(`(()=>{
  window.innerHeight=320;
  const close={getBoundingClientRect:()=>({left:260,right:304,top:20,bottom:64})};
  const dialog={clientTop:1,clientHeight:298,getBoundingClientRect:()=>({top:10}),querySelector:()=>close};
  const content={parentElement:dialog,getBoundingClientRect:()=>({top:11,bottom:309})};
  const measure=(right,height,entry=true)=>{
   const field={matches:()=>entry,getBoundingClientRect:()=>({left:18,right,height})};
   const {top,pinned}=dialogControlViewport(content,content,field);
   return [top,pinned];
  };
  // The mask reaches left to 257 and down to 67. A 234px field plus both outlines just fits.
  return [measure(280,44),measure(258,234),measure(257,44),measure(280,235),measure(280,44,false)];
 })()`);
 assert.deepEqual(Array.from(edges,row=>Array.from(row)),[[67,true],[67,true],[11,false],[11,false],[11,false]]);
});

test('advancement shows a clipped label with its visible field when the pair fits',()=>{
 const h=harness();
 const result=h.run(`(()=>{
  window.innerHeight=212;
  const calls=[];
  getComputedStyle=()=>({outlineWidth:'2px',outlineOffset:'2px'});
  const content={scrollTop:0,getBoundingClientRect:()=>({top:12,bottom:200})};
  let top=1,fieldTop=77;
  const label={
   getBoundingClientRect:()=>({top,bottom:fieldTop+60,height:fieldTop+60-top}),
   scrollIntoView:()=>{calls.push('label');top=20;fieldTop=96;}
  };
  document.activeElement={
   matches:selector=>selector.includes('.advancement-field'),
   closest:selector=>selector==='#dialog-content'?content:selector==='.advancement-field'?label:null,
   getBoundingClientRect:()=>({top:fieldTop,bottom:fieldTop+60,height:60}),
   scrollIntoView:()=>calls.push('field')
  };
  revealWorkspaceDialogControl();
  revealWorkspaceDialogControl();
  top=-150;
  revealWorkspaceDialogControl();
  fieldTop=170;
  revealWorkspaceDialogControl();
  content.scrollTop=0;
  fieldTop=88;
  document.activeElement.nextElementSibling={id:'advancement-choice-problem',getBoundingClientRect:()=>({bottom:250})};
  revealWorkspaceDialogControl();
  return JSON.stringify([calls,content.scrollTop]);
 })()`);
 assert.deepEqual(JSON.parse(result),[['label','field','field'],54]);
});

test('viewport changes reveal a hidden section field without touching a visible field or another form',()=>{
 const h=harness();
 const result=h.run(`const scrolled=[];
   window.innerHeight=240;
   const content={getBoundingClientRect:()=>({top:12,bottom:228})};
   const fields={clientHeight:140,scrollHeight:350,getBoundingClientRect:()=>({top:60,bottom:200})};
   let controlBounds={top:260,bottom:310},isSection=true,fitted=false,overflowY='visible';
   getComputedStyle=()=>({overflowY});
   document.activeElement={
    matches:selector=>selector.includes('data-dialog-viewport')?fitted:isSection,
    closest:selector=>selector==='#dialog-content'?content:fields,
    getBoundingClientRect:()=>controlBounds,
    scrollIntoView:options=>scrolled.push(options)
   };
   revealWorkspaceDialogControl();
   controlBounds={top:100,bottom:150};revealWorkspaceDialogControl();
   overflowY='auto';controlBounds={top:210,bottom:224};revealWorkspaceDialogControl();
   isSection=false;controlBounds={top:300,bottom:340};revealWorkspaceDialogControl();
   fitted=true;overflowY='visible';controlBounds={top:204,bottom:252};revealWorkspaceDialogControl();
   JSON.stringify(scrolled)`);
 assert.deepEqual(JSON.parse(result),Array(3).fill({block:'nearest',inline:'nearest',behavior:'instant'}));
});

test('a form that expands after rotation scrolls its outer dialog instead of the full-height group',()=>{
 const h=harness();
 const result=h.run(`(()=>{
  const content={},fields={clientHeight:300,scrollHeight:900};
  const field={closest:()=>fields};
  getComputedStyle=()=>({overflowY:'auto'});
  const before=dialogControlRegion(content,field);
  fields.clientHeight=900;
  return before===fields&&dialogControlRegion(content,field)===content;
 })()`);
 assert.equal(result,true);
});

for(const action of ['play-remove-active-summon','play-summon-stat-block'])test((action==='play-remove-active-summon'?'summon removal':'summon stat block')+' keeps keyboard focus above the hero check but respects deliberate scrolling',()=>{
 const h=harness({hash:'#play'});
 const result=h.run(`(()=>{
  const shifts=[];
  window.innerHeight=820;
  window.scrollBy=options=>shifts.push(options.top);
  let top=200;
  const box=()=>({top,bottom:top+44,height:44,left:180,right:305});
  const control={
   id:'${action}',isConnected:true,dataset:{},
   getBoundingClientRect:box,getClientRects:()=>[box()],getAttribute:()=>null,
   matches:()=>false,closest:selector=>selector.includes('#${action}')||
    selector==='.play-screen[data-play-summon-id]'?control:null
  };
  const question={querySelector:()=>null,getBoundingClientRect:()=>({top:405,bottom:496,left:12,right:308})};
  document.querySelector=selector=>selector==='.concentration-question'?question:null;
  getComputedStyle=()=>({position:'static'});
  document.activeElement=control;
  rememberWorkspaceResizeFocus({target:control});
  top=375;window.innerHeight=568;
  restoreWorkspaceResizeFocus();
  top=890;rememberPlayControlVisibility();
  window.innerHeight=570;
  restoreWorkspaceResizeFocus();
  return JSON.stringify(shifts);
 })()`);
 assert.deepEqual(JSON.parse(result),[20]);
});

test('sticky battle controls stay visible across rotation without following a reader who scrolled away',()=>{
 const h=harness({hash:'#play'});
 const result=h.run(`(()=>{
  const shifts=[];
  window.innerHeight=982;
  window.scrollBy=options=>shifts.push(options.top);
  let sticky=true,top=29;
  const box=()=>({top,bottom:top+46,height:46,left:500,right:620});
  const control={
   id:'play-battle-toggle',isConnected:true,dataset:{},
   getBoundingClientRect:box,getClientRects:()=>[box()],getAttribute:()=>null,
   matches:()=>false,closest:selector=>selector.includes('.play-battle-controls button')?control:null
  };
  const header={contains:el=>el===control,getBoundingClientRect:()=>({bottom:104})};
  document.querySelector=selector=>selector==='#main .play-heading'?header:null;
  getComputedStyle=el=>({position:sticky&&el===header?'sticky':'static'});
  document.activeElement=control;
  const samePositionOutsideHeader=workspaceControlVisible({getBoundingClientRect:box});
  rememberWorkspaceResizeFocus({target:control});
  sticky=false;top=-40;window.innerHeight=1512;
  restoreWorkspaceResizeFocus();
  top=-350;
  rememberPlayControlVisibility();
  window.innerHeight=982;
  restoreWorkspaceResizeFocus();
  return JSON.stringify({samePositionOutsideHeader,shifts});
 })()`);
 assert.deepEqual(JSON.parse(result),{samePositionOutsideHeader:false,shifts:[-44]});
});

test('quick action returns with its price, avoids scrolling a visible group and keeps a tall title readable',()=>{
 const h=harness({hash:'#play'});
 const calls=h.run(`(()=>{
  const shifts=[];
  window.innerHeight=320;
  window.scrollBy=options=>shifts.push(options.top);
  $('.bottomnav').getBoundingClientRect=()=>({top:252,height:68});
  getComputedStyle=()=>({position:'static'});
  const rect=(top,height)=>({left:80,right:320,top,height,bottom:top+height});
  let row=rect(-12,96),button=rect(4,64);
  const title={getBoundingClientRect:()=>rect(button.top+2,60)};
  const trigger={
   dataset:{playRead:'spell'},
   closest:()=>({getBoundingClientRect:()=>row}),
   getBoundingClientRect:()=>button,
   querySelector:s=>s==='strong'?title:null
  };
  document.activeElement=trigger;
  revealWorkspaceDialogTrigger(trigger,true);
  row=rect(10,96);
  revealWorkspaceDialogTrigger(trigger,true);
  trigger.dataset={playCast:'spell'};
  row=rect(180,96);button=rect(190,44);
  revealWorkspaceDialogTrigger(trigger,true);
  document.activeElement=document.body;
  revealWorkspaceDialogTrigger(trigger,true);
  document.activeElement=trigger;
  trigger.dataset={playRead:'spell'};
  row=rect(-300,350);button=rect(-299,320);
  revealWorkspaceDialogTrigger(trigger,true);
  return JSON.stringify(shifts);
 })()`);
 assert.deepEqual(JSON.parse(calls),[-16,28,-305]);
});

test('closing a play dialog reveals the focused command only when the dock covers it',()=>{
 const h=harness({hash:'#play'});
 const result=h.run(`
  const calls=[];
  window.innerHeight=212;
  $('.bottomnav').getBoundingClientRect=()=>({top:128,height:84});
  getComputedStyle=()=>({position:'static'});
  let rect={top:105,bottom:175};
  const command={getBoundingClientRect:()=>rect,scrollIntoView:options=>calls.push(options)};
  document.activeElement=command;
  revealPlayDialogTrigger(command);
  rect={top:30,bottom:75};
  revealPlayDialogTrigger(command);
  rect={top:180,bottom:250};
  document.activeElement=document.body;
  revealPlayDialogTrigger(command);
  document.activeElement=command;
  page='hero';
  revealPlayDialogTrigger(command);
  JSON.stringify(calls)`);
 assert.deepEqual(JSON.parse(result),[{block:'center',inline:'nearest',behavior:'instant'}]);
});

test('journal close reveals a refocused replacement once and respects context and deliberate focus changes',()=>{
 const h=harness({hash:'#journal'});
 const result=h.run(`(()=>{
  const calls=[],button=$('#new-proposal'),dialog=$('#dialog');
  button.id='new-proposal';
  getComputedStyle=()=>({position:'static'});
  button.getBoundingClientRect=()=>({left:110,right:210,top:240,bottom:284,height:44});
  $('.bottomnav').getBoundingClientRect=()=>({top:256,height:64});
  window.innerHeight=320;
  window.scrollBy=options=>calls.push(options.top);
  const close=(focus,route=routeVersion,context=SkazStorage.contextKey())=>{
   document.activeElement=focus;
   dialog.open=false;
   workspaceDialogTrigger={trigger:{id:button.id,isConnected:false},workspaceAction:true,route,context};
   restoreWorkspaceDialogFocus();
  };
  close(button);
  restoreWorkspaceDialogFocus();
  close(button,routeVersion+1);
  close(button,routeVersion,'other-game');
  close({id:'proposal-filter'});
  return JSON.stringify(calls);
 })()`);
 assert.deepEqual(JSON.parse(result),[32]);
});

test('rest returns to its own button and moves only enough to clear the crest or navigation',()=>{
 const h=harness({hash:'#play'});
 const result=h.run(`(()=>{
  const calls=[],button=$('#rest'),dialog=$('#dialog'),brand=$('#sync-status');
  const box=(top,bottom)=>({left:18,right:62,top,bottom,height:bottom-top});
  $('#session-menu-trigger').getBoundingClientRect=()=>({left:8,right:52,top:8,bottom:52});
  $('.bottomnav').getBoundingClientRect=()=>({top:144,height:68});
  getComputedStyle=element=>({position:element===brand?'fixed':'static'});
  window.innerHeight=212;
  let y=399;
  button.id='rest';
  button.isConnected=true;
  button.getBoundingClientRect=()=>box(y,y+48);
  button.focus=()=>{document.activeElement=button;calls.push('focus');};
  window.scrollBy=options=>{y-=options.top;calls.push(options.top);};
  const close=()=>{
   dialog.open=false;
   workspaceDialogTrigger={trigger:button,workspaceAction:true,route:routeVersion,context:SkazStorage.contextKey()};
   restoreWorkspaceDialogFocus();
  };
  document.activeElement=document.body;
  close();
  close();
  y=35;
  close();
  y=399;
  document.activeElement={id:'play-summons'};
  close();
  return JSON.stringify(calls);
 })()`);
 assert.deepEqual(JSON.parse(result),['focus',307,-25]);
});

test('condition dialog reveals its marker or the general control when that marker is removed',()=>{
 const h=harness({hash:'#play'});
 const result=h.run(`(()=>{
  const actions=[],quick=$('#quick-state'),general=$('#quick-conditions'),menu={open:false};
  const marker={textContent:'Истощение 1',dataset:{editConditions:'exhaustion'}};
  const renamed={textContent:'Истощение 2',dataset:{editConditions:'exhaustion'}};
  const unrelated={id:'play-summons'};
  let markers=[marker],scope='current';
  SkazStorage.contextKey=()=>scope;
  window.innerHeight=212;
  $('.bottomnav').getBoundingClientRect=()=>({top:144,height:68});
  getComputedStyle=()=>({position:'static'});
  Object.assign(general,{id:'quick-conditions'});
  for(const [label,target] of [['marker',marker],['renamed',renamed],['conditions',general]]){
   Object.assign(target,{
    closest:()=>menu,
    focus:()=>{document.activeElement=target;actions.push(label+' focus');},
    scrollIntoView:()=>actions.push(label+' reveal'),
    getClientRects:()=>[{}],
    getBoundingClientRect:()=>({top:72,bottom:116,height:44}),
   });
  }
  quick.contains=target=>target===general||target===marker;
  quick.querySelectorAll=()=>markers;
  const close=(focus,changedScope=false)=>{
   workspaceDialogTrigger={trigger:marker,route:routeVersion,context:'current'};
   scope=changedScope?'other':'current';
   document.activeElement=focus;
   restoreWorkspaceDialogFocus();
  };
  close(marker);
  markers=[renamed];
  close(document.body);
  markers=[];
  close(document.body);
  close(unrelated);
  close(document.body,true);
  return JSON.stringify({actions,opened:menu.open});
 })()`);
 assert.deepEqual(JSON.parse(result),{
  actions:['marker reveal','renamed focus','renamed reveal','conditions focus','conditions reveal'],opened:true
 });
});

test('a quick reference returns to a replacement with the same kind and catalog ID',()=>{
 const h=harness({hash:'#play'});
 const result=h.run(`(()=>{
  const calls=[],dialog=$('#dialog');
  const original={id:'',isConnected:false,dataset:{playRead:'spell',id:'fireball'}};
  const replacement={
   dataset:{playRead:'spell',id:'fireball'},
   getBoundingClientRect:()=>({top:80,bottom:124,height:44}),
   focus:()=>{document.activeElement=replacement;calls.push('focus');},
  };
  CSS={escape:value=>value};
  const query=document.querySelector;
  document.querySelector=selector=>{
   if(!selector.startsWith('.play-screen [data-play-read='))return query(selector);
   calls.push(selector);
   return selector==='.play-screen [data-play-read=spell][data-id=fireball]'?replacement:null;
  };
  document.getElementById=id=>id?query('#'+id):null;
  $('.bottomnav').getBoundingClientRect=()=>({top:144,height:68});
  getComputedStyle=()=>({position:'static'});
  window.innerHeight=212;
  let scope='original';
  SkazStorage.contextKey=()=>scope;
  const close=({otherGame=false,otherFocus=false}={})=>{
   scope='original';
   workspaceDialogTrigger={trigger:original,workspaceAction:true,route:routeVersion,context:scope};
   if(otherGame)scope='different';
   document.activeElement=otherFocus?{id:'play-summons'}:document.body;
   dialog.open=false;
   restoreWorkspaceDialogFocus();
  };
  close();
  close({otherGame:true});
  close({otherFocus:true});
  return JSON.stringify(calls);
 })()`);
 assert.deepEqual(JSON.parse(result),['.play-screen [data-play-read=spell][data-id=fireball]','focus']);
});

test('closing a workspace action reveals its button only when the fixed crest hides it',()=>{
 const h=harness({hash:'#spells'});
 const result=h.run(`(()=>{
  const calls=[],dialog=$('#dialog'),original=$('#new-place'),brand=$('#sync-status');
  const crest=$('#session-menu-trigger'),nav=$('.bottomnav'),elsewhere={tagName:'INPUT'};
  const rect=(left,top,width,height)=>({left,right:left+width,top,bottom:top+height,width,height});
  let fixed=true,scope='first',buttonBounds=rect(20,18,140,44),navTop=120;
  window.innerHeight=212;
  crest.getBoundingClientRect=()=>rect(8,8,44,44);
  nav.getBoundingClientRect=()=>rect(0,navTop,700,212-navTop);
  getComputedStyle=element=>({position:element===brand&&fixed?'fixed':'static'});
  window.scrollBy=options=>calls.push(options.top);
  SkazStorage.contextKey=()=>scope;
  original.id='new-place';
  original.getBoundingClientRect=()=>buttonBounds;
  original.focus=()=>{calls.push('focus');document.activeElement=original;};
  const close=({changedRoute=false,changedContext=false,focus=original,connected=true}={})=>{
   scope='first';
   const trigger=connected?original:{id:original.id,isConnected:false};
   original.isConnected=true;
   document.activeElement=focus;
   workspaceDialogTrigger={trigger,workspaceAction:true,route:routeVersion,context:scope};
   if(changedRoute)routeVersion++;
   if(changedContext)scope='other';
   dialog.open=false;
   restoreWorkspaceDialogFocus();
  };
  close();
  close({focus:document.body});
  close({connected:false,focus:document.body});
  close({changedRoute:true});
  close({changedContext:true});
  close({focus:elsewhere});
  buttonBounds=rect(20,72,140,44);
  close();
  buttonBounds=rect(80,18,140,44);
  close();
  buttonBounds=rect(20,18,140,44);
  fixed=false;
  close();
  fixed=true;
  navTop=95;
  close();
  return JSON.stringify(calls);
 })()`);
 assert.deepEqual(JSON.parse(result),[-42,'focus',-42,'focus',-42]);
});

test('spell picker returns above the dock only while Add still owns focus',()=>{
 const h=harness({hash:'#spells'});
 const result=h.run(`(()=>{
  const calls=[],button=$('#book-add-spell');
  button.id='book-add-spell';
  button.matches=selector=>selector.split(', ').includes('#'+button.id);
  getComputedStyle=()=>({position:'static'});
  $('.bottomnav').getBoundingClientRect=()=>({top:147,height:65});
  window.innerHeight=212;
  window.visualViewport={height:212,offsetTop:0,scale:1};
  window.scrollBy=options=>calls.push(options.top);
  button.getBoundingClientRect=()=>({left:110,right:270,top:169,bottom:213,height:44});
  document.activeElement=button;
  revealWorkspaceDialogTrigger(button,true);
  document.activeElement=document.body;
  revealWorkspaceDialogTrigger(button,true);
  return JSON.stringify(calls);
 })()`);
 assert.deepEqual(JSON.parse(result),[70]);
});

test('a deferred dialog return clears the crest after the keyboard leaves only for the same focus',()=>{
 const h=harness({hash:'#spells'});
 const result=h.run(`(()=>{
  const calls=[],button=$('#book-add-spell'),brand=$('#sync-status'),dialog=$('#dialog');
  const rect=(top,bottom)=>({left:20,right:155,top,bottom,height:bottom-top});
  $('#session-menu-trigger').getBoundingClientRect=()=>({left:8,right:52,top:8,bottom:52});
  $('.bottomnav').getBoundingClientRect=()=>({top:120,height:92});
  getComputedStyle=element=>({position:element===brand?'fixed':'static'});
  window.innerHeight=212;
  window.visualViewport={height:92,offsetTop:0,scale:1};
  window.scrollBy=options=>calls.push(options.top);
  button.isConnected=true;
  let bounds=rect(18,62),scope='original';
  button.getBoundingClientRect=()=>bounds;
  SkazStorage.contextKey=()=>scope;
  const start=()=>{
   document.activeElement=button;
   window.visualViewport.height=92;
   revealBelowFixedCrest(button);
  };
  const expose=()=>{
   window.visualViewport.height=212;
   revealDeferredCrest();
  };
  start();
  window.visualViewport.height=100;
  revealDeferredCrest();
  expose();
  expose();
  start();
  document.activeElement=document.body;
  rememberWorkspaceResizeFocus({target:document.body});
  document.activeElement=button;
  expose();
  start();
  routeVersion++;
  expose();
  start();
  scope='changed';
  expose();
  start();
  dialog.open=true;
  expose();
  dialog.open=false;
  start();
  bounds=rect(80,124);
  expose();
  return JSON.stringify(calls);
 })()`);
 assert.deepEqual(JSON.parse(result),[-42]);
});

test('summon search keeps the return button on rotation only when both controls fit above the dock',()=>{
 const h=harness();
 const result=h.run(`
  page='library';
  summonCatalogReturn={context:'same',resume:()=>{}};
  const calls=[];
  window.innerHeight=212;
  window.visualViewport={offsetTop:0,height:212,scale:1};
  window.scrollBy=options=>calls.push(options.top);
  getComputedStyle=()=>({position:'static'});
  $('.bottomnav').getBoundingClientRect=()=>({top:148,height:64});
  $('#catalog-return-to-summons').getBoundingClientRect=()=>({top:-31,bottom:13,height:44});
  document.activeElement={matches:s=>s==='#catalog-search input[name=q]',getBoundingClientRect:()=>({top:51,bottom:97})};
  revealCatalogSearch({results:true});
  revealCatalogSearch({layout:true});
  window.visualViewport.height=120;
  revealCatalogSearch({layout:true});
  window.visualViewport.offsetTop=60;
  revealCatalogSearch({layout:true});
  JSON.stringify(calls)`);
 assert.deepEqual(JSON.parse(result),[-41,-30]);
});

test('bestiary layout follows the active summon draft, not delayed results, zoom or another campaign',()=>{
 const h=harness();
 const result=h.run(`
  page='library';
  const calls=[];
  window.innerHeight=240;
  window.visualViewport={offsetTop:0,height:240,scale:1};
  window.scrollBy=options=>calls.push(options.top);
  $('.bottomnav').getBoundingClientRect=()=>({top:170,height:70});
  getComputedStyle=()=>({position:'static'});
  document.activeElement={matches:s=>s==='#catalog-search input[name=q]',getBoundingClientRect:()=>({top:320,bottom:370})};
  revealCatalogSearch({layout:true});
  summonCatalogReturn={context:'same',resume:()=>{}};
  revealCatalogSearch({results:true});
  window.innerHeight=640;
  revealCatalogSearch({results:true});
  revealCatalogSearch();
  window.innerHeight=240;
  revealCatalogSearch({layout:true});
  window.visualViewport.scale=2;
  revealCatalogSearch({layout:true});
  window.visualViewport.scale=1;
  document.activeElement={id:'catalog-return-to-summons',getBoundingClientRect:()=>({top:-30,bottom:14})};
  revealCatalogSearch({layout:true});
  summonCatalogReturn.context='other';
  revealCatalogSearch({layout:true});
  JSON.stringify(calls)`);
 assert.deepEqual(JSON.parse(result),[260,260,-93]);
});

test('a reduced keyboard viewport reveals catalog search without moving a visible field',()=>{
 const h=harness();
 const result=h.run(`
  page='library';
  const calls=[];
  window.innerHeight=568;
  window.visualViewport={offsetTop:14,height:195,scale:1};
  window.scrollBy=options=>calls.push(options);
  $('.bottomnav').getBoundingClientRect=()=>({top:500,height:68});
  getComputedStyle=()=>({position:'static'});
  let rect={top:598,bottom:660};
  const field={matches:selector=>selector==='#catalog-search input[name=q]',getBoundingClientRect:()=>rect};
  document.activeElement=field;
  revealCatalogSearch();
  rect={top:81,bottom:143};
  revealCatalogSearch();
  rect={top:598,bottom:660};
  window.visualViewport.scale=1.5;
  revealCatalogSearch();
  window.visualViewport.scale=1;
  window.visualViewport.height=568;
  revealCatalogSearch();
  page='hero';
  window.visualViewport.height=195;
  revealCatalogSearch();
  JSON.stringify(calls)`);
 assert.deepEqual(JSON.parse(result),[{top:518,behavior:'instant'}]);
});

test('numeric focus accounts for the sheet toolbar pinning during the same scroll',()=>{
 const h=harness({hash:'#hero'});
 const result=h.run(`(()=>{
  const moves=[];
  window.innerHeight=1133;
  window.visualViewport={offsetTop:36,height:180,scale:1};
  window.scrollBy=({top})=>moves.push(top);
  const toolbar={getBoundingClientRect:()=>({bottom:295,height:91})};
  document.querySelector=s=>s==='#main .hero-toolbar'?toolbar:null;
  globalThis.getComputedStyle=()=>({top:'36px'});
  const label={getBoundingClientRect:()=>({top:478,height:104,bottom:582})};
  const field={matches:s=>s==='[data-sheet-number]',closest:()=>label,getBoundingClientRect:()=>({top:520,height:62,bottom:582})};
  revealBelowHeroToolbar(field,true);
  return JSON.stringify(moves);
 })()`);
 assert.deepEqual(JSON.parse(result),[370]);
});

test('numeric label clearance preserves wrapped lines, the input and adjacent buttons',()=>{
 const h=harness({hash:'#hero'});
 const result=h.run(`(()=>{
  const button={left:0},row={},input={left:200};
  const label={control:{getBoundingClientRect:()=>input}};
  document.createRange=()=>({
   selectNodeContents(node){this.node=node},
   setEndBefore(node){this.before=node},
   getClientRects(){
    if(this.node!==label||this.before!==label.control)throw Error('wrong text range');
    return [{left:15},{left:20}];
   }
  });
  return JSON.stringify(sheetNumberObstacles([button,row],new Map([[row,label]])).map(rect=>rect.left));
 })()`);
 assert.deepEqual(JSON.parse(result),[0,15,20,200]);
});

test('sheet headings and actions fit fractional gaps between pinned controls',()=>{
 const h=harness({hash:'#hero'});
 const result=h.run(`
  const moves=[];
  const toolbarBox={getBoundingClientRect:()=>({bottom:72.75})};
  const dockBox={getBoundingClientRect:()=>({height:82.8,top:129.203125})};
  document.querySelector=s=>s==='#main .hero-toolbar'?toolbarBox:s==='.bottomnav'?dockBox:null;
  window.innerHeight=212;
  window.scrollBy=({top})=>moves.push(top);
  for(const [top,height] of [[40,55.1875],[73.42,55.1875],[81.51,55.1875],[50,44]]){
   revealBelowHeroToolbar({getBoundingClientRect:()=>({top,height,bottom:top+height})},true);
  }
  JSON.stringify(moves);
 `);
 // Only the wrapped title needs centring. The 44px controls retain their normal inset.
 assert.deepEqual(JSON.parse(result),[-33,8,-31]);
});

test('hero toolbar resize keeps both rows together, prioritizes focus and respects manual scrolling',()=>{
 const h=harness();
 const result=h.run(`
  const frames=[], moves=[];
  requestAnimationFrame=fn=>frames.push(fn);
  window.scrollBy=({top})=>moves.push(top);
  const bounds=(top,height)=>({top,height,bottom:top+height});
  const button={matches:s=>s.includes('.hero-toolbar button'),getBoundingClientRect:()=>buttonBox};
  const toolbar={contains:el=>el===button,getBoundingClientRect:()=>barBox};
  document.querySelector=s=>s==='#main .hero-toolbar'?toolbar:null;
  document.activeElement=button;
  let barBox,buttonBox,inset=0;
  globalThis.getComputedStyle=()=>({top:inset+'px'});
  function resize(start,barHeight,buttonTop,blur=false,late=false){
   heroFocusView=null;
   document.activeElement=button;
   window.innerHeight=late?300:600;
   buttonBox=bounds(start,44);
   barBox=bounds(start,barHeight);
   rememberHeroFocusView();
   window.innerHeight=300;
   if(late)inset=32;
   buttonBox=bounds(buttonTop,44);
   barBox=bounds(275,barHeight);
   restoreHeroFocusAfterResize();
   if(blur)document.activeElement=null;
   while(frames.length)frames.shift()();
  }
  resize(100,100,280);
  resize(100,400,350);
  resize(650,100,280);
  resize(100,100,280,true);
  resize(100,100,280,false,true);
  JSON.stringify(moves)
 `);
 assert.deepEqual(JSON.parse(result),[79,98,79]);
});

test('visual keyboard panning only follows a visible focused biography editor',()=>{
 const result=harness({hash:'#hero'}).run(`(()=>{
  const frames=[],moves=[];
  requestAnimationFrame=fn=>frames.push(fn);
  const field={
   matches:s=>s.includes('textarea'),closest:()=>null,
   getBoundingClientRect:()=>({top:fieldTop,bottom:fieldTop+60}),
   scrollTop:0,scrollHeight:100,clientHeight:60,value:'',selectionStart:0,selectionEnd:0
  };
  const toolbar={contains:()=>false,getBoundingClientRect:()=>({bottom:80})};
  document.querySelector=s=>s==='#main .hero-toolbar'?toolbar:null;
  window.innerHeight=568;
  window.visualViewport={scale:1,width:320,height:215,offsetTop:0};
  window.getComputedStyle=getComputedStyle=()=>({lineHeight:'24px'});
  revealHeroEditor=view=>moves.push([view.top,view.bottom]);
  let fieldTop;
  for(const mode of ['follow','offscreen','blur','unchanged','browser','zoom']){
   heroFocusView=null;
   fieldTop=mode==='offscreen'?400:90;
   document.activeElement=field;
   const v=window.visualViewport;
   v.offsetTop=0;v.scale=mode==='zoom'?2:1;v.height=mode==='browser'?540:215;
   rememberHeroFocusView();
   if(mode!=='unchanged')v.offsetTop=150;
   // Native scroll anchoring may run first.
   rememberHeroFocusView();
   restoreHeroFocusAfterResize();
   if(mode==='blur')document.activeElement=null;
   while(frames.length)frames.shift()();
  }
  return JSON.stringify(moves);
 })()`);
 assert.deepEqual(JSON.parse(result),[[154,361]]);
});

test('short sheet entry moves only a clipped title focus into the command row',()=>{
 const h=harness({hash:'#hero',matchMedia:()=>({matches:true,addEventListener(){}})});
 const result=h.run(`
  const frames=[],calls=[];
  window.scrollY=0;
  requestAnimationFrame=fn=>frames.push(fn);
  document.querySelector=()=>null;
  let top=10;
  const sheetTitleStub={matches:s=>s==='#main .play-heading h1',getBoundingClientRect:()=>({top})};
  document.getElementById=id=>id==='hero-jump-stats'?{
   focus:options=>calls.push(options.preventScroll),
   scrollIntoView:options=>calls.push(options.block),
  }:null;
  for(const choice of ['visible','elsewhere','clipped','other page']){
   top=choice==='visible'?10:-15;
   document.activeElement=choice==='elsewhere'?document.body:sheetTitleStub;
   if(choice==='other page')page='spells';
   revealCharacterTabsAtTop();
   while(frames.length)frames.shift()();
  }
  JSON.stringify(calls);
 `);
 assert.deepEqual(JSON.parse(result),[true,'nearest']);
});

test('shared header controls follow focus on rotation outside the sheet without overriding manual scroll',()=>{
 const h=harness();
 const result=h.run(`(()=>{
  page='map';
  let top=40;
  const moves=[];
  getComputedStyle=()=>({position:'static'});
  workspaceVerticalBounds=()=>({top:0,bottom:144});
  window.scrollBy=options=>{moves.push(options.top);top-=options.top};
  for(const id of ['workspace-hero-link','workspace-health','workspace-wallet','inventory-wallet','book-add-spell']){
   top=40;
   const target={id,isConnected:true,
    getAttribute:()=>null,getClientRects:()=>[{}],
    closest:s=>s.split(', ').includes('#'+id)?target:null,
    getBoundingClientRect:()=>({top,bottom:top+79,height:79})};
   document.activeElement=target;
   rememberWorkspaceResizeFocus({target});
   top=135;
   restoreWorkspaceResizeFocus();
   top=-200;
   rememberPlayControlVisibility();
   top=160;
   restoreWorkspaceResizeFocus();
  }
  return JSON.stringify(moves);
 })()`);
 assert.deepEqual(JSON.parse(result),[74,74,74,74,74]);
});

test('short landscape prioritizes a focused status control over section shortcuts',()=>{
 const h=harness({hash:'#hero',matchMedia:()=>({matches:true,addEventListener(){}})});
 const result=h.run(`
  const frames=[],moves=[];
  requestAnimationFrame=fn=>frames.push(fn);
  window.scrollY=0;
  window.innerHeight=212;
  window.scrollBy=({top})=>moves.push(top);
  const bounds=top=>({top,bottom:top+44,height:44});
  document.querySelector=s=>s==='.bottomnav'?{getBoundingClientRect:()=>bounds(148)}:
   s==='#main .profile-sections'?{getBoundingClientRect:()=>bounds(350)}:null;
  for(const [id,top] of [['workspace-hero-link',70],['workspace-health',130],['workspace-wallet',250]]){
   document.activeElement={matches:s=>s.includes('#'+id),getBoundingClientRect:()=>bounds(top)};
   revealCharacterTabsAtTop();
   while(frames.length)frames.shift()();
  }
  JSON.stringify(moves);
 `);
 assert.deepEqual(JSON.parse(result),[30,150]);
});

test('short landscape reveals obscured character tabs only from the page top',()=>{
 const h=harness({matchMedia:()=>({matches:true,addEventListener(){}})});
 const result=h.run(`
  const frames=[], scrolls=[];
  requestAnimationFrame=callback=>frames.push(callback);
  window.innerHeight=303;
  window.scrollY=0;
  window.scrollBy=options=>scrolls.push(options);
  const makeBounds=(top,bottom)=>({top,bottom,height:bottom-top});
  let tabBounds=makeBounds(172,216);
  const elements={
   '#main .profile-sections':{getBoundingClientRect:()=>tabBounds},
   '#quick-state':{getBoundingClientRect:()=>makeBounds(157,240)},
   '.bottomnav':{getBoundingClientRect:()=>makeBounds(240,303)}
  };
  document.querySelector=selector=>elements[selector]??null;
  let dockPosition='fixed';getComputedStyle=element=>({position:element===elements['#quick-state']?dockPosition:'static'});
  const flush=()=>{while(frames.length)frames.shift()();};
  revealCharacterTabsAtTop();flush();
  tabBounds=makeBounds(80,124);revealCharacterTabsAtTop();flush();
  tabBounds=makeBounds(172,216);window.scrollY=18;revealCharacterTabsAtTop();flush();
  window.scrollY=0;elements['#dialog']={open:true};revealCharacterTabsAtTop();flush();
  elements['#dialog'].open=false;
  document.activeElement={matches:selector=>selector.includes('textarea')};revealCharacterTabsAtTop();flush();
  document.activeElement={matches:selector=>selector==='.hero-toolbar button'};revealCharacterTabsAtTop();flush();
  document.activeElement=null;revealCharacterTabsAtTop();routeVersion++;flush();
  dockPosition='static';revealCharacterTabsAtTop();flush();
  JSON.stringify(scrolls)`);
 assert.deepEqual(JSON.parse(result),[{top:63,behavior:'instant'}]);
});

test('resolving a biography conflict dismisses only its own error when writable',async()=>{
 for(const destination of ['hero','spells','inventory'])for(const newer of [false,true])for(const cancel of [false,true]){
  const h=harness({hash:'#hero'});
  const result=await h.run(`(async()=>{
   const notice=$('#toast'),classes=new Set();
   notice.classList={add:n=>classes.add(n),remove:n=>classes.delete(n),contains:n=>classes.has(n)};
   biographyForScope();
   biographyDrafts.set('goals',{base:'',value:'Маяк'});
   SkazStorage.saveBiography=async()=>{throw Object.assign(new Error('Конфликт'),{status:409})};
   await biographyAction({dataset:{biographyField:'goals',biographyAction:'save'},parentElement:{querySelectorAll:()=>[]}});
   SkazStorage.can=()=>false;
   render('refresh');
   if(${cancel})await biographyAction({dataset:{biographyField:'goals',biographyAction:'cancel'}});
   const pending=classes.has('show');
   if(${newer})toast('Другая ошибка',undefined,{error:true});
   SkazStorage.inventory=()=>{};
   page="${destination}";
   SkazStorage.can=()=>true;
   render('refresh');
   return JSON.stringify([pending,classes.has('show')]);
  })()`);
  assert.deepEqual(JSON.parse(result),[true,newer]);
 }
});

test('persistent toast content can be reached by keyboard without adding a stop to ordinary confirmations',()=>{
 const h=harness();
 h.run("toast('Обычное уведомление',()=>{})");
 assert.doesNotMatch(h.get('#toast').innerHTML,/<span tabindex=/);
 assert.match(h.get('#toast').innerHTML,/id="undo"/);
 assert.equal(h.get('#toast').dataset.position,'top');
 assert.equal(h.get('#toast').dataset.persistent,'false');
 h.run("toast('Проверить <данные>',undefined,{error:true,persistent:true})");
 assert.match(h.get('#toast').innerHTML,/<span tabindex="0">Проверить &lt;данные&gt;<\/span>/);
});

test('a persistent error clears the previous compact undo layout',()=>{
 const h=harness({hash:'#play'});
 const notice=h.get('#toast');
 const classes=new Set();
 let shift='';
 notice.classList={
  add:(...names)=>names.forEach(name=>classes.add(name)),
  remove:(...names)=>names.forEach(name=>classes.delete(name)),
 };
 notice.style={removeProperty:name=>{if(name==='transform')shift='';}};
 h.run("toast('Ячейка списана',()=>{})");
 notice.classList.add('workspace-notice-compact','workspace-notice-action-only','workspace-notice-icon-only');
 shift='translate(1px, 12px)';

 h.run("toast('Доступ отозван',undefined,{error:true,persistent:true})");

 assert.deepEqual([...classes],['show']);
 assert.equal(shift,'');
 assert.equal(notice.dataset.kind,'error');
 assert.equal(notice.dataset.persistent,'true');
 assert.equal(notice.dataset.position,'default');
 assert.equal(notice.innerHTML,'<span tabindex=\"0\">Доступ отозван</span>');
});

test('an opt-in dialog notice keeps the shared toast and clears it on close',()=>{
 const h=harness();
 const dialog=h.get('#dialog'),notice=h.get('#toast'),outside={};
 const classes=new Set();
 let moves=0;
 notice.parentElement=outside;
 notice.classList={add:name=>classes.add(name),remove:(...names)=>names.forEach(name=>classes.delete(name))};
 dialog.append=node=>{assert.equal(node,notice);node.parentElement=dialog;moves++;};
 dialog.after=node=>{assert.equal(node,notice);node.parentElement=outside;moves++;};
 dialog.open=true;
 h.run("toast('Нет доступа',undefined,{error:true,persistent:true,inDialog:true})");
 assert.equal(notice.parentElement,dialog);
 assert.match(notice.innerHTML,/Нет доступа/);
 assert.equal(classes.has('show'),true);
 h.run("modal('<h2>Другое окно</h2>')");
 assert.equal(notice.parentElement,outside);
 assert.equal(classes.has('show'),false);
 assert.equal(dialog.open,true);
 h.run("toast('Новый отказ',undefined,{error:true,persistent:true,inDialog:true})");
 assert.equal(notice.parentElement,dialog);
 dialog.open=false;
 h.run('releaseDialogNotice()');
 assert.equal(notice.parentElement,outside);
 assert.equal(classes.has('show'),false);
 h.run("toast('Следующее подтверждение')");
 assert.equal(notice.parentElement,outside);
 assert.equal(moves,4);
});

test('workspace controls never reposition a success notification inside a dialog',()=>{
 const h=harness();
 const notice=h.get('#toast'),dialog=h.get('#dialog');
 notice.parentElement=dialog;
 notice.matches=()=>true;
 h.run("page='hero'");
 assert.equal(h.run('workspaceNoticeVisible()'),false);
 assert.equal(h.run('positionWorkspaceNotice(true)'),false);
});
test('Quick Access uses notice clearance only for an ordinary success in compact layouts',()=>{
 const h=harness({hash:'#play'});
 h.run("let short=false, ordinary=true; window.matchMedia=query=>({matches:short&&query==='(max-width: 999px), (max-height: 599px), (orientation: portrait)'}); $('#toast').matches=selector=>{if(selector.includes(':has('))throw Error('Legacy DOM'); return ordinary && $('#toast').dataset.kind==='success' && (!selector.includes('data-persistent') || $('#toast').dataset.persistent!=='true');}; $('#toast').dataset.kind='success';");
 assert.equal(h.run('workspaceNoticeVisible()'),false);
 h.run('short=true');
 assert.equal(h.run('workspaceNoticeVisible()'),true);
 h.run('ordinary=false');
 assert.equal(h.run('workspaceNoticeVisible()'),false);
 h.run("short=false; ordinary=true; page='library'");
 assert.equal(h.run('workspaceNoticeVisible()'),true);
 h.run("$('#toast').dataset.persistent='true'");
 assert.equal(h.run('workspaceNoticeVisible()'),false);
 h.run("$('#toast').dataset.persistent='false'");
 assert.equal(h.run('workspaceNoticeVisible()'),true);
 h.run("$('#toast').dataset.kind='error'");
 assert.equal(h.run('workspaceNoticeVisible()'),false);
});
test('a visible resource notice leaves space for the character tabs on either section',()=>{
 const h=harness();
 const offsets=JSON.parse(h.run(`(()=>{
  const note=$('#toast'),tab={getBoundingClientRect:()=>({left:82,top:296,right:156,bottom:340,width:74})};
  window.innerWidth=320;
  window.innerHeight=460;
  globalThis.getComputedStyle=()=>({position:'static',visibility:'visible',getPropertyValue:()=>''});
  $('#quick-state').getBoundingClientRect=()=>({top:380,height:80});
  $('.bottomnav').getBoundingClientRect=()=>({top:414,height:46});
  const query=document.querySelector;
  document.querySelector=selector=>selector==='.concentration-question'?null:query(selector);
  note.matches=()=>true;
  note.getBoundingClientRect=()=>({left:16,top:295,right:304,bottom:367});
  document.querySelectorAll=selector=>selector.includes('.profile-sections a')?[tab]:[];
  let shift='';
  note.style={removeProperty(){shift='';},setProperty(name,value){shift=value;}};
  return JSON.stringify(['hero','spells'].map(section=>{
   page=section;
   positionWorkspaceNotice();
   return shift;
  }));
 })()`));
 assert.deepEqual(offsets,['translate(0px, -79px)','translate(0px, -79px)']);
});
test('resource notifications clear action controls in workspace lists',()=>{
 const h=harness();
 const shifts=JSON.parse(h.run(`(()=>{
  const note=$('#toast'),rowButton={getBoundingClientRect:()=>({left:82,top:296,right:200,bottom:340,width:118})};
  const closed={matches:()=>true,getBoundingClientRect:()=>({left:0,top:0,right:320,bottom:380,width:320})};
  window.innerWidth=320;
  window.innerHeight=460;
  globalThis.getComputedStyle=()=>({position:'static',visibility:'visible',getPropertyValue:()=>''});
  $('#quick-state').getBoundingClientRect=()=>({top:380,height:80});
  $('.bottomnav').getBoundingClientRect=()=>({top:414,height:46});
  const query=document.querySelector;
  document.querySelector=selector=>selector==='.concentration-question'?null:query(selector);
  note.matches=()=>true;
  note.getBoundingClientRect=()=>({left:16,top:295,right:304,bottom:367});
  let shift='';
  note.style={removeProperty(){shift='';},setProperty(name,value){shift=value;}};
  const lists=[
   ['quests','#personal-quest-results'],
   ['journal','#proposal-results'],
   ['library','.catalog-row .entry-primary .entry-name'],
   ['library','.workspace-actions button'],
   ['spells','#personal-spell-results :is(button:not(.entry-primary), .entry-name)'],
  ];
  return JSON.stringify(lists.map(([route,region])=>{
   page=route;
   document.querySelectorAll=selector=>selector.includes(region)&&selector.includes('button')?[rowButton,closed]:[];
   positionWorkspaceNotice();
   return shift;
  }));
 })()`));
 assert.deepEqual(shifts,Array(5).fill('translate(0px, -79px)'));
});

test('inventory notice placement ignores a hidden undo that still reserves its space',()=>{
 const h=harness();h.run("page='inventory'");
 const shift=h.run(`(()=>{
  const catalog={getBoundingClientRect:()=>({left:18,top:22,right:346,bottom:66,width:328})};
  const reserved={getBoundingClientRect:()=>({left:354,top:22,right:682,bottom:66,width:328})};
  window.innerWidth=700;
  window.innerHeight=240;
  globalThis.getComputedStyle=element=>({position:element===$('#quick-state')?'fixed':'static',visibility:element===reserved?'hidden':'visible',getPropertyValue:()=>''});
  $('#quick-state').getBoundingClientRect=()=>({top:94,height:82});
  $('.bottomnav').getBoundingClientRect=()=>({top:176,height:64});
  const query=document.querySelector;
  document.querySelector=selector=>selector==='.concentration-question'?null:query(selector);
  document.querySelectorAll=selector=>selector.startsWith('#inventory-page')?[catalog,reserved]:[];
  const notice=$('#toast');
  notice.matches=()=>true;
  notice.getBoundingClientRect=()=>({left:591,top:76,right:688,bottom:120});
  let shift='';
  notice.style={removeProperty(){shift='';},setProperty(name,value){shift=value;}};
  positionWorkspaceNotice();
  return shift;
 })()`);
 assert.equal(shift,'translate(0px, -34px)');
});
test('closing or replacing a focused undo restores its current trigger without scrolling',()=>{
 const h=harness();
 const output=h.run(`(()=>{
  const moves=[];
  const trigger={isConnected:true,focus:options=>{moves.push(options.preventScroll);document.activeElement=trigger;}};
  const notice=$('#toast'),undo=$('#undo'),other={};
  notice.contains=node=>node===undo;
  let expire,context='same';
  setTimeout=fn=>{expire=fn;};
  SkazStorage.contextKey=()=>context;
  const open=()=>{
   document.activeElement=trigger;
   toast('Saved',()=>{});
   document.activeElement=undo;
  };
  open();expire();
  open();undo.onclick();
  open();toast('New outcome');
  open();document.activeElement=other;expire();
  open();context='other hero';expire();
  open();trigger.isConnected=false;expire();
  return JSON.stringify(moves);
 })()`);
 assert.deepEqual(JSON.parse(output),[true,true,true]);
});

test('undo returns to health when the original submit cannot focus inside its closed dialog',()=>{
 const h=harness({hash:'#spells'});
 const restored=h.run(
   "const notice=$('#toast'),undo=$('#undo');"+
   "const closedSubmit={isConnected:true,focus(){}};"+
   "const health={isConnected:true,focus({preventScroll}){if(preventScroll)document.activeElement=this;}};"+
   "notice.contains=node=>node===undo; document.activeElement=closedSubmit;"+
   "toast('Хиты изменены',()=>{}); document.activeElement=undo;"+
   "rememberToastFocus({relatedTarget:health});undo.onclick();"+
   "document.activeElement===health"
 );
 assert.equal(restored,true);
});
test('undo across screens returns to the destination focus only within the same game',()=>{
 const h=harness();
 const results=JSON.parse(h.run(`(()=>{
  const note=$('#toast'),undo=$('#undo'),main=$('#main');
  const log=[];
  let context='same';
  SkazStorage.contextKey=()=>context;
  const link=name=>({isConnected:true,focus(options){log.push([name,options.preventScroll]);document.activeElement=this;}});
  const trigger=link('origin');
  const focus=link('destination');
  const menu=$('#session-menu'),summary=link('menu');
  menu.querySelector=selector=>selector==='summary'?summary:null;
  focus.closest=selector=>menu.open&&selector==='#session-menu'?menu:null;
  main.focus=options=>{log.push(['main',options.preventScroll]);document.activeElement=main;};
  note.contains=element=>element===undo;
  function undoFromNewScreen({disconnect=false,changeGame=false,leaveUndo=false,returnTrip=false,openMenu=false}={}){
   go('hero');
   context='same';
   focus.isConnected=true;
   document.activeElement=trigger;
   toast('Ячейка списана',()=>{});
   globalThis.SkazMap={view:()=>''};
   go('map');
   if(returnTrip)go('hero');
   menu.open=openMenu;
   document.activeElement=undo;
   rememberToastFocus({relatedTarget:focus});
   if(disconnect)focus.isConnected=false;
   if(changeGame)context='other';
   if(leaveUndo)document.activeElement=focus;
   undo.onclick();
  }
  undoFromNewScreen();
  undoFromNewScreen({disconnect:true});
  undoFromNewScreen({changeGame:true});
  undoFromNewScreen({leaveUndo:true});
  undoFromNewScreen({returnTrip:true});
  undoFromNewScreen({openMenu:true});
  return JSON.stringify(log);
 })()`));
 assert.deepEqual(results,[['destination',true],['main',true],['destination',true],['destination',true],['menu',true]]);
});
test('undo restores the same counter when settlement replaced its original control',()=>{
 const h=harness({hash:"#play"});
 const outcome=h.run(`(()=>{
  const focus=[];
  const button=name=>({
   isConnected:true,dataset:{counterId:'lantern'},focus:options=>{
    focus.push([name,options.preventScroll]);document.activeElement=controls[0];
   },
  });
  const original=button('original'),replacement=button('replacement');
  let controls=[original];
  original.closest=()=>original;
  original.parentElement={querySelectorAll:()=>[original]};
  const anchor={focus:options=>{focus.push(['panel',options.preventScroll]);document.activeElement=anchor;}};
  const notice=$('#toast'),undo=$('#undo'),quick=$('#quick-state');
  notice.contains=node=>node===undo;
  quick.querySelectorAll=()=>controls;
  quick.querySelector=()=>anchor;
  document.activeElement=original;
  toast('Потрачен фонарь',()=>{controls=[replacement];return 'restored';});
  original.isConnected=false;
  controls=[];
  document.activeElement=undo;
  return JSON.stringify({result:undo.onclick(),focus,current:document.activeElement===replacement});
 })()`);
 assert.deepEqual(JSON.parse(outcome),{result:'restored',focus:[['panel',true],['replacement',true]],current:true});
});

test('initial links take precedence over remembered Quick Access, which remains the default without a link',()=>{
 assert.equal(harness({hash:'#journal',rememberedMode:'play'}).run('page'),'journal');
 assert.equal(harness({hash:'',rememberedMode:'play'}).run('page'),'play');
 assert.equal(harness({hash:''}).run('page'),'hero');
});

test('navigation reveals the unchanged route on a workspace switch but respects a manual scroll in one workspace',()=>{
 const h=harness();
 const positions=h.run(`(()=>{
  page='inventory';
  let context='first',current='page';
  SkazStorage.contextKey=()=>context;
  const nav={clientWidth:300,clientLeft:0,scrollWidth:800,scrollLeft:0,classList:{contains:n=>n==='bottomnav'},getBoundingClientRect:()=>({left:0})};
  const item={dataset:{page:'inventory'},classList:{toggle(){}},closest:()=>nav,
   getAttribute:()=>current,setAttribute:(_,v)=>{current=v;},getClientRects:()=>[{}],
   getBoundingClientRect:()=>({left:330-nav.scrollLeft,right:400-nav.scrollLeft})};
  document.querySelectorAll=selector=>selector.includes('[data-campaign-people-shortcut]')?[item]:[];
  syncWorkspaceNavigation();
  nav.scrollLeft=500;
  syncWorkspaceNavigation();
  const manual=nav.scrollLeft;
  context='second';
  syncWorkspaceNavigation();
  const second=nav.scrollLeft;
  nav.scrollLeft=0;
  syncWorkspaceNavigation();
  const kept=nav.scrollLeft;
  context='first';
  syncWorkspaceNavigation();
  const first=nav.scrollLeft;
  const focused={closest:()=>focused,getClientRects:()=>[{}],getBoundingClientRect:()=>({left:210,right:290})};
  nav.contains=el=>el===focused;
  document.activeElement=focused;
  nav.scrollLeft=500;
  context='second';
  syncWorkspaceNavigation();
  return JSON.stringify([manual,second,kept,first,current,nav.scrollLeft]);
 })()`);
 assert.deepEqual(JSON.parse(positions),[500,330,0,100,'page',500]);
});

test('revealing a compact navigation button scrolls only the hidden part',()=>{
 const h=harness();
 const result=h.run(`(()=>{
  const nav={clientWidth:320,clientLeft:2,scrollWidth:610,scrollLeft:0,getBoundingClientRect:()=>({left:0})};
  const item=(left,right)=>({getClientRects:()=>[{}],getBoundingClientRect:()=>({left,right})});
  SkazUI.revealInlineControl(nav,item(377,445));
  const right=nav.scrollLeft;
  SkazUI.revealInlineControl(nav,item(11,58));
  const kept=nav.scrollLeft;
  SkazUI.revealInlineControl(nav,item(-17,44));
  const left=nav.scrollLeft;
  nav.scrollWidth=nav.clientWidth;
  SkazUI.revealInlineControl(nav,item(377,445));
  return JSON.stringify([right,kept,left,nav.scrollLeft]);
 })()`);
 assert.deepEqual(JSON.parse(result),[123,123,104,104]);
});

test('sidebar reveals only clipped edges without moving the page or a hidden menu',()=>{
 const h=harness();
 const offsets=h.run(`
  const nav={clientTop:1,clientHeight:300,scrollHeight:510,scrollTop:60,getBoundingClientRect:()=>({top:50})};
  window.scrollBy=()=>{throw Error('sheet moved')};
  function reveal(top,bottom,visible=true){
   revealSidebarControl(nav,{getClientRects:()=>visible?[{}]:[],getBoundingClientRect:()=>({top,bottom})});
   return nav.scrollTop;
  }
  const results=[reveal(341,367.3),reveal(51,101),reveal(30.6,84),reveal(0,0,false)];
  nav.clientHeight=0;
  results.push(reveal(0,0));
  JSON.stringify(results);
 `);
 assert.deepEqual(JSON.parse(offsets),[77,77,56,56,56]);
});

test('workspace navigation selects the visible destination for people and the map',()=>{
 const h=harness();
 const observed=h.run(`
  const wide={classList:{contains:()=>false},contains:node=>node===people};
  const compact={classList:{contains:()=>true}};
  function button(key,name,nav,hidden=false){
   return {key,hidden,dataset:{page:name},closest:()=>nav,getClientRects:()=>[],
    getAttribute(){return this.current;},setAttribute(name,value){this.current=value;},
    classList:{toggle(){}}};
  }
  const people=button('sidebar-people',undefined,wide);
  const buttons=[people,button('sidebar-campaign','campaign',wide),button('sidebar-map','map',wide),
   button('compact-campaign','campaign',compact),button('compact-map','map',compact,true)];
  const selected=()=>{
   syncWorkspaceNavigation();
   return buttons.filter(button=>button.current==='page').map(button=>button.key);
  };
  document.querySelectorAll=()=>buttons;
  const query=document.querySelector;
  document.querySelector=selector=>selector.includes('campaign-people-shortcut')?people:query(selector);
  let section='people',extra=true;
  globalThis.SkazCampaign={currentSection:()=>section};
  SkazStorage.campaignPeopleAvailable=()=>extra;
  page='campaign';people.getClientRects=()=>[{}];const peopleWide=selected();
  people.getClientRects=()=>[];const peopleCompact=selected();
  section='overview';const overview=selected();
  page='map';const mapNested=selected();
  extra=false;buttons.at(-1).hidden=false;buttons[3].hidden=true;
  JSON.stringify({peopleWide,peopleCompact,overview,mapNested,mapDirect:selected()})
 `);
 assert.deepEqual(JSON.parse(observed),{
  peopleWide:['sidebar-people','compact-campaign'],
  peopleCompact:['sidebar-campaign','compact-campaign'],
  overview:['sidebar-campaign','compact-campaign'],
  mapNested:['sidebar-map','compact-campaign'],
  mapDirect:['sidebar-map','compact-map'],
 });
});
test('a responsive navigation focus handoff only restores a hidden control in its original view',()=>{
 const h=harness();
 const outcomes=h.run(`(()=>{
  const log=[];
  const button=(name,page,current)=>({
   name,isConnected:true,visible:true,dataset:{page},closest(selector){return selector===workspaceNavButtons?this:null;},
   getAttribute:()=>current?'page':'false',getClientRects(){return this.visible?[{}]:[];},
   focus({preventScroll}){log.push([name,preventScroll]);document.activeElement=this;},
  });
  const people=button('people',undefined,true);
  const library=button('sidebar-library','library',false);
  const campaign=button('campaign','campaign',true);
  const compactLibrary=button('bottom-library','library',false);
  document.querySelectorAll=()=>[campaign,compactLibrary];
  function resize(origin,{keepVisible=false,leave=false,blur=false,changeRoute=false,changeGame=false}={}){
   let game='one';
   SkazStorage.contextKey=()=>game;
   origin.visible=true;
   rememberWorkspaceResizeFocus({target:origin});
   if(blur)clearWorkspaceResizeFocus({target:origin,relatedTarget:null});
   origin.visible=keepVisible;
   if(!keepVisible)clearWorkspaceResizeFocus({target:origin,relatedTarget:null});
   document.activeElement=leave?{tagName:'INPUT'}:document.body;
   if(changeRoute)routeVersion++;
   if(changeGame)game='two';
   restoreWorkspaceResizeFocus();
  }
  resize(people);
  resize(library);
  resize(library,{keepVisible:true});
  resize(library,{leave:true});
  resize(library,{blur:true});
  resize(library,{changeRoute:true});
  resize(library,{changeGame:true});
  return JSON.stringify(log);
 })()
 `);
 assert.deepEqual(JSON.parse(outcomes),[['campaign',true],['bottom-library',true]]);
});
test('campaign fallback remembers the pending shortcut only for the same uninterrupted navigation',()=>{
 const h=harness();
 const outcomes=h.run(`(()=>{
  function roundTrip(change){
   let game='one',open=false;
   SkazStorage.contextKey=()=>game;
   document.querySelector=selector=>selector==='#dialog'?{open}:null;
   const button=(page,visible)=>({
    dataset:{page},visible,isConnected:true,
    closest(selector){return selector===workspaceNavButtons?this:null;},
    getAttribute(){return 'false';},
    getClientRects(){return this.visible?[{}]:[];},
    focus({preventScroll}){
     if(!preventScroll)throw Error('unexpected scroll');
     document.activeElement=this;
     rememberWorkspaceResizeFocus({target:this});
    },
   });
   const map=button('map',true),group=button('campaign',false);
   document.querySelectorAll=()=>[map,group];
   map.focus({preventScroll:true});
   map.visible=false;
   group.visible=true;
   document.activeElement=document.body;
   restoreWorkspaceResizeFocus();
   if(document.activeElement!==group)throw Error('no compact fallback');
   map.visible=true;
   if(change==='game')game='two';
   if(change==='route')routeVersion++;
   if(change==='dialog')open=true;
   if(change==='detached')map.isConnected=false;
   if(change==='disabled')map.disabled=true;
   if(change==='activation')rememberWorkspaceResizeFocus({target:group});
   if(change==='input')document.activeElement={dataset:{page:'input'}};
   restoreWorkspaceResizeFocus();
   return document.activeElement.dataset.page;
  }
  return JSON.stringify(['none','game','route','dialog','detached','disabled','activation','input'].map(roundTrip));
 })()`);
 assert.deepEqual(JSON.parse(outcomes),['map','campaign','campaign','campaign','campaign','campaign','campaign','input']);
});
test('a hidden circle picker hands focus only to the selected circle of the same active spell',()=>{
 const h=harness({hash:'#play'});
 const result=h.run(`(()=>{
  const calls=[];
  page='play';
  window.innerWidth=390;
  window.innerHeight=844;
  getComputedStyle=()=>({position:'static'});
  document.querySelector=selector=>selector==='#dialog'?{open:false}:null;
  const button={getClientRects:()=>[{}],getBoundingClientRect:()=>({top:60,bottom:104,height:44}),
   focus(options){calls.push(options);document.activeElement=this;}};
  const group={querySelector:s=>s==='[data-play-cast-level][aria-pressed="true"]'?button:null};
  const picker={
   visible:true,isConnected:true,getAttribute:()=>null,
   hasAttribute:key=>key==='data-play-cast-select',
   closest:s=>s.includes('data-play-cast-select')?picker:s==='.play-casting-controls'?group:null,
   getClientRects(){return this.visible?[{}]:[];},
   getBoundingClientRect:()=>({top:180,bottom:224}),
  };
  function change(mode){
   let game='original';
   SkazStorage.contextKey=()=>game;
   picker.visible=true;
   document.activeElement=picker;
   rememberWorkspaceResizeFocus({target:picker});
   picker.visible=false;
   document.activeElement=document.body;
   if(mode==='changed')game='other';
   if(mode==='route')routeVersion++;
   if(mode==='disabled')button.disabled=true;
   restoreWorkspaceResizeFocus();
  }
  change('normal');
  change('changed');
  change('route');
  change('disabled');
  return JSON.stringify(calls);
 })()`);
 assert.deepEqual(JSON.parse(result),[{preventScroll:true}]);
});

test('legacy casting controls stay compact without hiding facts on narrow screens',()=>{
 const result=harness({hash:'#play'}).run(`(()=>{
  const active=new Set();
  function resize(width){
   syncCastLayout({getBoundingClientRect:()=>({width}),classList:{
    toggle(name,on){if(on)active.add(name);else active.delete(name);}
   }});
   return Array.from(active);
  }
  return JSON.stringify([411,410,350,349.75,720].map(resize));
 })()`);
 assert.deepEqual(JSON.parse(result),[[],['cast-compact'],['cast-compact'],['cast-compact'],[]]);
});

test('rotating a focused circle keeps the spell name in view unless the reader scrolled away',()=>{
 const h=harness({hash:'#play'});
 const result=h.run(`(()=> {
  page='play';
  const moves=[];
  window.innerHeight=844;
  window.scrollBy=options=>moves.push(options.top);
  getComputedStyle=()=>({position:'static'});
  document.querySelector=()=>null;
  const row={getBoundingClientRect:()=>({top:-12,bottom:112,height:124})};
  for(const key of ['playCastSelect','playCastLevel']){
   const choice={isConnected:true,dataset:{[key]:'spell'},getClientRects:()=>[{}],
    closest:selector=>selector.includes('.play-spell-action')?row:null,
    getBoundingClientRect:()=>({top:62,bottom:106,height:44})};
   document.activeElement=choice;
   for(const visible of [true,false]){
    workspaceResizeFocus={cast:true,target:choice,route:routeVersion,context:SkazStorage.contextKey(),view:{visible}};
    restoreWorkspaceResizeFocus();
   }
  }
  return JSON.stringify(moves);
 })()`);
 assert.deepEqual(JSON.parse(result),[-16,-16]);
});

test('a scroll anchor exposing only the edge of a circle does not resume following it',()=>{
 const h=harness({hash:'#play'});
 const result=h.run(`(()=>{
  page='play';
  window.innerWidth=568;window.innerHeight=320;
  workspaceVerticalBounds=()=>({top:0,bottom:window.innerHeight-64});
  let top=330;
  const choice={isConnected:true,getClientRects:()=>[{}],closest:()=>null,
   getBoundingClientRect:()=>({top,bottom:top+44,height:44})};
  document.activeElement=choice;
  const calls=[];
  revealPlayDialogTrigger=()=>calls.push(top);
  revealReadingFocus=()=>{};
  workspaceResizeFocus={cast:true,target:choice,route:routeVersion,context:SkazStorage.contextKey()};
  rememberPlayControlVisibility();
  window.innerHeight=420;
  restoreWorkspaceResizeFocus();
  rememberPlayControlVisibility();
  window.innerHeight=421;
  restoreWorkspaceResizeFocus();
  const partial=calls.slice();
  top=240;
  rememberPlayControlVisibility();
  window.innerHeight=320;
  restoreWorkspaceResizeFocus();
  return JSON.stringify({partial,calls});
 })()`);
 assert.deepEqual(JSON.parse(result),{partial:[],calls:[240]});
});

test('a cast command that fits above the dock takes priority over its outer focus margin',()=>{
 const h=harness({hash:'#play'});
 const result=h.run(`(()=>{
  page='play';
  const calls=[];
  workspaceVerticalBounds=()=>({top:0,bottom:157.2});
  readingFocusGroup=()=>null;
  revealBelowFixedCrest=()=>{};
  scheduleWorkspaceNotice=()=>{};
  window.scrollBy=options=>calls.push(options.top);
  revealPlayDialogTrigger=()=>calls.push('center');
  for(const height of [154,120,160]){
   const target={dataset:{playCast:'spell'},getBoundingClientRect:()=>({top:20,bottom:20+height,height})};
   document.activeElement=target;
   revealReadingFocus(target);
  }
  return JSON.stringify(calls);
 })()`);
 assert.deepEqual(JSON.parse(result),[18,'center']);
});

test('a visible cast choice clears the bottom menu even if native centering stops behind it',()=>{
 const h=harness({hash:'#play'});
 const result=h.run(`(()=>{
  page='play';
  const moves=[];
  window.innerHeight=212;
  window.scrollBy=options=>moves.push(options.top);
  getComputedStyle=()=>({position:'static'});
  document.querySelector=selector=>selector==='.bottomnav'
   ?{getBoundingClientRect:()=>({top:127,height:85})}:null;
  const choice={isConnected:true,closest:()=>null,getClientRects:()=>[{}],
   getBoundingClientRect:()=>({top:114,bottom:158,height:44}),
   scrollIntoView:options=>moves.push(options.block)};
  document.activeElement=choice;
  for(const visible of [true,false]){
   workspaceResizeFocus={cast:true,target:choice,route:routeVersion,context:SkazStorage.contextKey(),view:{visible}};
   restoreWorkspaceResizeFocus();
  }
  return JSON.stringify(moves);
 })()`);
 assert.deepEqual(JSON.parse(result),['center',35]);
});

test('hidden resource controls return focus to the visible list clear of the bottom dock',()=>{
 const h=harness({hash:'#play'});
 const result=h.run(`(()=>{
  const observations=[];
  window.innerHeight=212;
  window.scrollBy=options=>observations.push(options);
  const dock={getBoundingClientRect:()=>({height:64,top:148})};
  const list={
   getClientRects:()=>[{}],getBoundingClientRect:()=>({height:61,bottom:189}),
   focus({preventScroll}){observations.push(preventScroll);document.activeElement=this;},
   scrollIntoView:options=>observations.push(options),
  };
  document.querySelector=selector=>({'#quick-resource-list':list,'.bottomnav':dock}[selector]??null);
  const button={
   isConnected:true,visible:true,closest:selector=>selector.includes('quick-filter-exhausted')?button:null,
   getAttribute:()=>null,getClientRects(){return this.visible?[{}]:[];},
  };
  page='play';
  rememberWorkspaceResizeFocus({target:button});
  button.visible=false;
  clearWorkspaceResizeFocus({target:button,relatedTarget:null});
  document.activeElement=document.body;
  restoreWorkspaceResizeFocus();
  return JSON.stringify(observations);
 })()`);
 assert.deepEqual(JSON.parse(result),[true,{block:'nearest',inline:'nearest',behavior:'instant'},{top:45,behavior:'instant'}]);
});

test('Escape closes the resource disclosure before the session menu and leaves a dialog alone',()=>{
 const h=harness({hash:'#play'});
 const focus=[];
 const resourceSummary={focus:options=>focus.push(['resources',options]),getClientRects:()=>[]};
 const sessionSummary={focus:()=>focus.push(['session'])};
 const resourceMenu={open:true,querySelector:()=>resourceSummary};
 const sessionMenu=h.get('#session-menu');
 const dialog=h.get('#dialog');
 Object.assign(sessionMenu,{open:true,querySelector:()=>sessionSummary});
 let prevented=0;
 const fromResources={
  key:'Escape',target:{closest:()=>resourceMenu.open?resourceMenu:null},
  preventDefault:()=>{prevented++;},
 };
 dialog.open=true;
 h.keyDown(fromResources);
 assert.equal(resourceMenu.open,true);
 assert.equal(sessionMenu.open,true);
 assert.deepEqual(focus,[]);
 dialog.open=false;
 h.keyDown({...fromResources,isComposing:true});
 assert.equal(resourceMenu.open,true);
 h.keyDown(fromResources);
 assert.equal(resourceMenu.open,false);
 assert.equal(sessionMenu.open,true);
 assert.equal(prevented,1);
 assert.deepEqual(JSON.parse(JSON.stringify(focus)),[['resources',{preventScroll:true}]]);
 h.keyDown(fromResources);
 assert.equal(sessionMenu.open,false);
 assert.deepEqual(JSON.parse(JSON.stringify(focus)),[['resources',{preventScroll:true}],['session']]);
});

test('closing a note returns to the resource menu when the original trigger is conflict-disabled',()=>{
 const h=harness({hash:'#play'});
 const result=h.run(`(()=>{
  const focus=[],dialog=$('#dialog'),menu=$('#quick-tools-toggle');
  const note=$('#quick-note');
  note.id='quick-note';
  note.isConnected=true;
  menu.focus=()=>focus.push('resources');
  menu.getClientRects=()=>[];
  let scope='first';
  SkazStorage.contextKey=()=>scope;
  function close({disabled=true,changeScope=false,elsewhere=false}={}){
   workspaceDialogTrigger={trigger:note,route:routeVersion,context:scope};
   note.disabled=disabled;
   if(changeScope)scope='second';
   dialog.open=false;
   document.activeElement=elsewhere?{tagName:'INPUT'}:document.body;
   restoreWorkspaceDialogFocus();
  }
  close();
  close({disabled:false});
  close({elsewhere:true});
  close({changeScope:true});
  return JSON.stringify(focus);
 })()`);
 assert.deepEqual(JSON.parse(result),['resources']);
});

test('map omits combat controls and Quick Access brings them back',()=>{
 const h=harness();
 h.run("globalThis.SkazMap={view:()=>'<section>Места кампании</section>'};page='map';render();");
 assert.equal(h.get('#quick-state').hidden,true);
 assert.equal(h.get('#quick-state').innerHTML,'');
 assert.match(h.get('#main').innerHTML,/new-place/);
 h.run("page='play';render();");
 assert.equal(h.get('#quick-state').hidden,false);
 assert.match(h.get('#quick-state').innerHTML,/data-resource="slot1"/);
 assert.doesNotMatch(h.get('#quick-state').innerHTML,/data-health|quick-hp-amount/);
 assert.match(h.get('#main').innerHTML,/id="workspace-health"[^>]*aria-haspopup="dialog"/);
});

test('resource rendering keeps the loaded Quick Access screen when its update succeeds',()=>{
 const h=harness({hash:'#play'});
 h.run("render();SkazPlay.updateResources=()=>true;");
 const screen=h.get('#main');
 screen.innerHTML='mounted screen';
 h.run("render('resources');");
 assert.equal(screen.innerHTML,'mounted screen');
 h.run("SkazPlay.updateResources=()=>false;render('resources');");
 assert.match(screen.innerHTML,/id=\"play-content\"/);
});

test('resource focus keeps the same mark when spending changes its direction',()=>{
 const h=harness();
 const result=h.run(`(()=>{
  const calls=[];
  const mark=(id,delta,label,disabled=false)=>({dataset:{counterId:id,counterDelta:delta},disabled,focus:options=>calls.push([label,options.preventScroll])});
  const prior=[mark('chosen','-1','first'),mark('chosen','-1','second')];
  prior[1].parentElement={querySelectorAll:()=>prior};
  prior[1].closest=()=>prior[1];
  document.activeElement=prior[1];
  const position=quickResourceFocus();
  const later=[mark('another','1','other'),mark('chosen','-1','first'),mark('chosen','1','second')];
  const quick={querySelectorAll:()=>later,querySelector:()=>null};
  document.activeElement=document.body;
  restoreQuickResourceFocus(quick,position);
  later[2].disabled=true;
  restoreQuickResourceFocus(quick,position);
  document.activeElement=later[0];
  restoreQuickResourceFocus(quick,position);
  return JSON.stringify(calls);
 })()`);
 assert.deepEqual(JSON.parse(result),[['second',true],['first',true]]);
});

test('magic and quick access only reuse controls for matching resource groups and actions',()=>{
 const h=harness();
 const result=h.run(`(()=>{
  const patched=[];
  SkazUI.patchButton=(button,next)=>patched.push([button.dataset.resource,next.dataset.delta]);
  function panel(key,resource,delta){
   const button={dataset:{resource,delta}};
   const group={dataset:{resourceKey:key},querySelectorAll:()=>[button],querySelector:()=>null,
    hasAttribute:()=>false,toggleAttribute(){}};
   return {querySelectorAll:()=>[group]};
  }
  const current=panel('slot1','slot1','-1');
  const changedGroup=patchResourceTrackers(current,panel('slot2','slot1','1'));
  const changedAction=patchResourceTrackers(current,panel('slot1','slot2','1'));
  const updated=patchResourceTrackers(current,panel('slot1','slot1','1'));
  return JSON.stringify({changedGroup,changedAction,updated,patched});
 })()`);
 assert.deepEqual(JSON.parse(result),{changedGroup:false,changedAction:false,updated:true,patched:[['slot1','1']]});
});

test('Magic moves focus off a full numeric restore onto the same counter only',()=>{
 const h=harness();
 const result=h.run(`(()=>{
  const calls=[];
  const button=id=>({dataset:{counterId:id},focus:options=>calls.push([id,options.preventScroll])});
  const spend=button('manual-slot'),restore=button('manual-slot'),other=button('other');
  restore.parentElement={querySelectorAll:()=>[spend,restore]};
  restore.getBoundingClientRect=()=>({left:0,top:900,width:44,height:44});
  restore.contains=()=>false;
  document.elementFromPoint=()=>null;
  restore.closest=()=>restore;
  document.activeElement=restore;
  const slots={contains:el=>el===restore,querySelector:()=>null,querySelectorAll:()=>[other,spend,restore]};
  const actions={querySelector:()=>null};
  const screen={querySelector:s=>s==='#magic-slot-balances'?slots:s==='#edit-sheet-magic'?null:actions};
  document.createElement=()=>({content:{querySelector:()=>null}});
  SkazSpellbook.updateResources=()=>true;
  magicResourceContent=()=>'restored';
  spellAddState=()=>null;
  patchResourceTrackers=()=>{restore.disabled=true;return true};
  updateSpellbookResources(screen,true);
  return JSON.stringify(calls);
 })()`);
 assert.deepEqual(JSON.parse(result),[['manual-slot',true]]);
});

test('a blocked tracker sends keyboard focus to reconciliation only in the conflicting context',()=>{
 const h=harness();
 const actual=h.run(`(()=>{
  const menu=$('#session-menu-trigger'),panel={},slot={disabled:true,dataset:{counterId:'slot-a'}};
  const position={field:'counterId',id:'slot-a',index:0};
  const quick={id:'quick-state',querySelectorAll:()=>[slot],querySelector:()=>panel};
  let conflict=true;
  SkazStorage.resourceConflictInContext=()=>conflict;
  const destination=()=>quickResourceTarget(quick,position);
  const blocked=destination()===menu;
  slot.disabled=false;
  const available=destination()===slot;
  slot.disabled=true;
  conflict=false;
  return JSON.stringify([blocked,available,destination()===panel]);
 })()`);
 assert.deepEqual(JSON.parse(actual),[true,true,true]);
});

test('a retained tracker losing access moves focus within its own resource panel',()=>{
 const h=harness();
 const calls=h.run(`(()=>{
  const calls=[];
  const disabled={disabled:true,dataset:{resource:'slot1'}};
  const list={focus:({preventScroll})=>calls.push(preventScroll)};
  const quick={
   contains:node=>node===disabled,
   querySelectorAll:()=>[disabled],
   querySelector:()=>list,
  };
  const position={field:'resource',id:'slot1',index:0};
  document.activeElement=disabled;
  restoreQuickResourceFocus(quick,position);
  document.activeElement={disabled:true};
  restoreQuickResourceFocus(quick,position);
  return calls;
 })()`);
 assert.deepEqual([...calls],[true]);
});
test('resource rendering restores a rebuilt quick action in its own panel',()=>{
 const h=harness();
 const result=h.run(`(()=>{
  const calls=[];
  const action={id:'quick-note',closest:selector=>selector==='#quick-state :is(button[id], summary[id])'?action:null};
  document.activeElement=action;
  const position=quickResourceFocus();
  const rebuilt=$('#quick-note');
  rebuilt.focus=options=>calls.push(options.preventScroll);
  const panel={contains:node=>node===rebuilt};
  document.activeElement=document.body;
  restoreQuickResourceFocus(panel,position);
  rebuilt.disabled=true;
  restoreQuickResourceFocus(panel,position);
  rebuilt.disabled=false;
  restoreQuickResourceFocus({contains:()=>false},position);
  return JSON.stringify(calls);
 })()`);
 assert.deepEqual(JSON.parse(result),[true]);
});

test('ending concentration restores the originating menu or the shared health control',()=>{
 const h=harness({hash:'#play'});
 const result=h.run(`(()=>{
  const calls=[];
  const health=$('#workspace-health:not(:disabled)');
  health.id='workspace-health';
  health.focus=()=>calls.push('health');
  const summary={focus:()=>calls.push('tools')},tools={open:false};
  const action=$('#quick-end-concentration');
  action.id='quick-end-concentration';
  action.focus=()=>calls.push('end');
  const activeMenu=()=>tools;
  action.closest=selector=>selector==='.quick-tools'?activeMenu():selector.includes('summary')?action:null;
  const panel={contains:node=>node===action,querySelector:()=>summary};
  quickResourceView={context:SkazStorage.contextKey()};
  document.activeElement=action;
  const fromTools=quickResourceFocus();
  action.closest=selector=>selector.includes('summary')?action:null;
  const fromQuestion=quickResourceFocus();
  action.closest=activeMenu;
  document.activeElement=document.body;
  revealQuickControl=()=>{};
  revealBelowFixedCrest=()=>{};
  restoreQuickResourceFocus(panel,fromTools);
  action.disabled=true;
  restoreQuickResourceFocus(panel,fromTools);
  restoreQuickResourceFocus(panel,fromQuestion);
  document.activeElement={id:'unrelated'};
  restoreQuickResourceFocus(panel,fromQuestion);
  return JSON.stringify({calls,open:tools.open});
 })()`);
 assert.deepEqual(JSON.parse(result),{calls:['end','tools','health'],open:true});
});

test('catalog rotation follows a visible title, not a tall result the reader has scrolled into',()=>{
 const h=harness();
 const result=h.run(`(()=>{
  page='library';
  let top=80;
  const calls=[];
  workspaceVerticalBounds=()=>({top:0,bottom:320});
  const name={getBoundingClientRect:()=>({top,bottom:top+30})};
  const target={dataset:{catalogEntry:'0'},isConnected:true,
   matches:selector=>selector.includes('[data-catalog-entry]'),
   closest:selector=>selector.includes('[data-catalog-entry]')?target:null,
   getAttribute:()=>null,getClientRects:()=>[{}],
   querySelector:selector=>selector==='strong'?name:null,
   getBoundingClientRect:()=>({top:top-70,bottom:top+800})};
  revealCatalogTitle=el=>{calls.push(el===target?top:null);top=90};
  document.activeElement=target;
  rememberWorkspaceResizeFocus({target});
  window.visualViewport={scale:2};
  top=-120;
  restoreWorkspaceResizeFocus();
  window.visualViewport.scale=1;
  top=-255;
  restoreWorkspaceResizeFocus();
  top=-150;
  rememberPlayControlVisibility();
  top=470;
  restoreWorkspaceResizeFocus();
  top=70;
  rememberPlayControlVisibility();
  SkazStorage.contextKey=()=> 'elsewhere';
  top=-300;
  restoreWorkspaceResizeFocus();
  return JSON.stringify(calls);
 })()`);
 assert.deepEqual(JSON.parse(result),[-255]);
});

test('rotated book action includes the rank or title only if the button will still fit',()=>{
 const h=harness();
 const calls=h.run(`(()=>{
  const shifts=[];
  let bottom=820;
  workspaceVerticalBounds=()=>({top:0,bottom});
  window.scrollBy=options=>shifts.push(options.top);
  revealBelowFixedCrest=()=>{};
  revealReadingFocus=()=>shifts.push('button');
  const name={getBoundingClientRect:()=>({top:-910})};
  const card={getBoundingClientRect:()=>({top:-1000}),querySelector:()=>name};
  const button={closest:()=>card,getBoundingClientRect:()=>({top:-260,bottom:-210})};
  for(bottom of [820,740,310])revealCatalogBookAfterResize(button);
  return JSON.stringify(shifts);
 })()`);
 assert.deepEqual(JSON.parse(calls),[-1006,'button',-916,'button','button']);
});

for(const selector of ['#campaign-card-history-entries summary','#personal-quest-results summary']){
test(selector+' reveals a fitting disclosure or two lines of a long one without moving a visible entry',()=>{
 const h=harness();
 const result=h.run(`(()=>{
  workspaceVerticalBounds=()=>({top:0,bottom:300});
  getComputedStyle=()=>({position:'static',lineHeight:'normal',fontSize:'20px'});
  const calls=[];
  window.scrollBy=options=>calls.push(options.top);
  let top=240,height=130;
  const entry={
   matches:s=>s==='details[open]',
   getBoundingClientRect:()=>({top,bottom:top+height,height})
  };
  const summary={
   matches:s=>s.split(',').some(part=>part.trim()===${JSON.stringify(selector)}),
   closest:s=>s==='details[open]'?entry:null,
   getBoundingClientRect:()=>({top,bottom:top+44,height:44})
  };
  document.activeElement=summary;
  revealReadingFocus(summary);
  top=100;
  revealReadingFocus(summary);
  const fitting=calls.slice();
  height=1000;top=240;
  revealReadingFocus(summary);
  document.activeElement=document.body;
  revealReadingFocus(summary);
  return JSON.stringify({fitting,calls});
 })()`);
 assert.deepEqual(JSON.parse(result),{fitting:[74],calls:[74,28]});
});
}

test('two resize events do not pull a pager back after scrolling to the top',()=>{
 const h=harness();
 const result=h.run(`(()=>{
  page='inventory';
  let top=531;
  getComputedStyle=()=>({position:'static'});
  window.innerWidth=844;window.innerHeight=390;
  workspaceVerticalBounds=()=>({top:0,bottom:window.innerHeight-64});
  const calls=[];
  window.scrollBy=options=>calls.push(options.top);
  const target={isConnected:true,closest:selector=>selector.includes('.inventory-pages')?target:null,
   getAttribute:()=>null,getClientRects:()=>[{}],
   getBoundingClientRect:()=>({top,bottom:top+44,height:44})};
  document.activeElement=target;
  rememberWorkspaceResizeFocus({target});
  top=762;
  window.innerWidth=390;window.innerHeight=844;
  restoreWorkspaceResizeFocus();
  restoreWorkspaceResizeFocus();
  const afterRotation=calls.slice();
  top=400;
  rememberPlayControlVisibility();
  window.innerWidth=844;window.innerHeight=390;
  restoreWorkspaceResizeFocus();
  return JSON.stringify({afterRotation,calls});
 })()`);
 assert.deepEqual(JSON.parse(result),{afterRotation:[],calls:[122]});
});

test('Magic follows a visible slot across rotation, unless scrolled away or in another campaign',()=>{
 const h=harness({hash:'#spells'});
 const result=h.run(`(()=>{
  page='spells';
  let top=120;
  const calls=[];
  getComputedStyle=()=>({position:'static'});
  workspaceVerticalBounds=()=>({top:0,bottom:320});
  const target={isConnected:true,
   closest:selector=>selector===magicTrackerSelector?target:null,
   matches:selector=>selector===magicTrackerSelector,
   getAttribute:()=>null,getClientRects:()=>[{}],
   getBoundingClientRect:()=>({top,bottom:top+48,height:48}),
   scrollIntoView:options=>{calls.push(top);top=120}};
  document.activeElement=target;
  rememberWorkspaceResizeFocus({target});
  top=-287;
  restoreWorkspaceResizeFocus();
  top=-150;
  rememberPlayControlVisibility();
  top=470;
  restoreWorkspaceResizeFocus();
  top=140;
  rememberPlayControlVisibility();
  SkazStorage.contextKey=()=> 'elsewhere';
  top=-300;
  restoreWorkspaceResizeFocus();
  return JSON.stringify(calls);
 })()`);
 assert.deepEqual(JSON.parse(result),[-287]);
});

test('rotation follows a visible summon stat block trigger but respects scrolling away',()=>{
 const h=harness({hash:'#play'});
 const result=h.run(`(()=>{
  page='play';
  const calls=[];
  window.innerHeight=212;
  $('.bottomnav').getBoundingClientRect=()=>({top:144,height:68});
  window.scrollBy=options=>calls.push(options.top);
  getComputedStyle=()=>({position:'static'});
  let top=40;
  const target={id:'play-summon-stat-block',isConnected:true,
   closest:selector=>selector.includes('#play-summon-stat-block')?target:null,
   getAttribute:()=>null,getClientRects:()=>[{}],
   getBoundingClientRect:()=>({top,bottom:top+44,height:44})};
  document.activeElement=target;
  rememberWorkspaceResizeFocus({target});
  top=170;
  restoreWorkspaceResizeFocus();
  top=-100;
  rememberPlayControlVisibility();
  top=200;
  restoreWorkspaceResizeFocus();
  return JSON.stringify(calls);
 })()`);
 assert.deepEqual(JSON.parse(result),[76]);
});

test('removing a consumable reveals only its replacement focus in the available workspace',()=>{
 const h=harness({hash:'#play'});
 const result=h.run(`(()=>{
  const calls=[];
  window.innerHeight=212;
  $('.bottomnav').getBoundingClientRect=()=>({top:144,height:68});
  window.scrollBy=options=>calls.push(options);
  getComputedStyle=()=>({position:'static'});
  const replacement=(id,top,bottom)=>({
   id,matches:selector=>selector.split(', ').includes('#'+id),
   getBoundingClientRect:()=>({top,bottom,height:bottom-top}),
  });
  for(const [target,ownsFocus] of [
   [replacement('play-prepare-inventory',-11,35),true],
   [replacement('play-consumables-title',120,152),true],
   [replacement('play-prepare-inventory',36,82),true],
   [replacement('play-prepare-inventory',-20,160),true],
   [replacement('library-search',-11,35),true],
   [replacement('play-consumables-title',-3,29),false],
   [null,false],
  ]){
   document.activeElement=ownsFocus?target:document.body;
   revealConsumablesFocus(target);
  }
  return JSON.stringify(calls);
 })()`);
 assert.deepEqual(JSON.parse(result),[{top:-15,behavior:'instant'},{top:12,behavior:'instant'}]);
});

test('workspace sidebar tracks the session and leaves the hero identity in the shared strip',()=>{
 const h=harness();
 h.run("SkazStorage.readyToDisplay=()=>false;render();");
 assert.equal(h.get('.workspace-summary').hidden,true);
 h.run("SkazStorage.readyToDisplay=()=>true;state.profile.name='🔭 Мира';SkazStorage.sheet=()=>({className:'Волшебник',level:6,counters:[]});SkazStorage.sessionTitle=()=>'<Башня>';SkazStorage.sessionDate=()=> '2026-11-24';render();");
 assert.equal(h.get('.workspace-summary').hidden,false);
 assert.match(h.get('#main').innerHTML,/🔭 Мира/);
 assert.match(h.get('#main').innerHTML,/Волшебник · 6 уровень/);
 assert.equal(h.get('#workspace-session-name').textContent,'<Башня>');
 assert.equal(h.get('#workspace-session-date').dateTime,'2026-11-24');
 assert.equal(h.get('#workspace-session-date').hidden,false);
 h.run("state.profile.name='Луна';SkazStorage.sheet=()=>({className:'Воин',level:null,counters:[]});SkazStorage.sessionTitle=()=> 'Другой берег';SkazStorage.sessionDate=()=>'';render();");
 assert.match(h.get('#main').innerHTML,/Луна/);
 assert.equal(h.get('#workspace-session-name').textContent,'Другой берег');
 assert.equal(h.get('#workspace-session-date').hidden,true);
 assert.equal(h.writes.length,0);
});

test('the shared workspace keeps the session number in headings and uses the saved name in the sidebar',()=>{
 const h=harness({hash:'#spells'});
 h.run("state.profile.name='Мирен';SkazStorage.currentSession=()=>({name:'',number:1});SkazStorage.sessionTitle=()=> 'Сессия 1';render();");
 assert.equal(h.get('#workspace-session-name').textContent,'Сессия 01');
 assert.equal(h.get('#workspace-session-name').title,'Сессия 01');
 assert.match(h.get('#main').innerHTML,/<p class="play-session"><span>Сессия 01<\/span><span aria-hidden="true" data-session-index="01"><\/span><\/p>/);
 h.run("SkazStorage.currentSession=()=>({name:'<Башня>',number:2});SkazStorage.sessionTitle=()=> '<Башня>';SkazStorage.sessionDate=()=> '2026-11-24';render();");
 assert.equal(h.get('#workspace-session-name').textContent,'<Башня>');
 assert.equal(h.get('#workspace-session-name').title,'<Башня>');
 assert.match(h.get('#main').innerHTML,/<p class="play-session"><span>Сессия 02 · &lt;Башня&gt;<\/span><span aria-hidden="true" data-session-index="02"><\/span><\/p>/);
 assert.equal(h.get('#workspace-session-date').dateTime,'2026-11-24');
 assert.equal(h.writes.length,0);
});

test('profile and inventory render the same escaped hero and single health button',()=>{
 const h=harness();
 h.run("state.profile.name='<Miren>';state.tempHp=3");
 for(const [expression,title] of [['hero()','Персонаж'],['inventoryPage()','Инвентарь']]){
  const html=h.run(expression);
  assert.equal((html.match(/<h1>/g)||[]).length,1);
  assert.ok(html.includes('<h1>'+title+'</h1>'));
  assert.match(html,/&lt;Miren&gt;/);
  assert.match(html,/\+3<span class="play-temp-label"> временных<\/span>/);
  assert.doesNotMatch(html,/id="play-quick-slot"/);
  assert.equal((html.match(/id="workspace-health"/g)||[]).length,1);
 }
});

test('preparing consumables targets Add or the reference when adding is unavailable',()=>{
 const h=harness();
 h.run(`
  const prepareControls={'#inventory-add-item:enabled':{id:'add'},'#inventory-catalog':{id:'catalog'}};
  document.querySelector=selector=>prepareControls[selector]??null;
 `);
 assert.equal(h.run("preparationFocusTarget('inventory').id"),'add');
 h.run("delete prepareControls['#inventory-add-item:enabled']");
 assert.equal(h.run("preparationFocusTarget('inventory').id"),'catalog');
});

test('the Inventory reference command stays in the workspace above the asynchronous list',()=>{
 const h=harness();
 const html=h.run('inventoryPage()');
 const band=html.indexOf('class="play-hero-band"');
 const actions=html.indexOf('class="workspace-actions"');
 const reference=html.indexOf('id="inventory-catalog"');
 const list=html.indexOf('id="inventory-page"');
 assert.ok(band>=0 && band<actions && actions<reference && reference<list);
 assert.match(html,/<button type="button" id="inventory-catalog" data-page="library">Открыть справочник<\/button>/);
 assert.match(html,/<button type="button" id="inventory-add-item" class="primary"/);
 h.block();
 const readOnly=h.run('inventoryPage()');
 assert.doesNotMatch(readOnly,/id="inventory-add-item"/);
 assert.match(readOnly,/id="inventory-catalog"/);
 assert.equal((html.match(/id="inventory-catalog"/g)||[]).length,1);
});

test('the Magic deep link renders its own workspace and saved spellbook',()=>{
 const h=harness({hash:'#spells'});
 h.run("state.profile.name='<Мирен>';SkazStorage.sessionTitle=()=> 'Ворота прилива';render();");
 const html=h.get('#main').innerHTML;
 assert.equal(h.run('document.body.dataset.workspaceShell'),'shared');
 assert.equal((html.match(/<h1>/g)||[]).length,1);
 assert.match(html,/<h1>Магия<\/h1>/);
 assert.match(html,/id="magic-slots-title"/);
 assert.doesNotMatch(html,/class="profile-sections"/);
 assert.doesNotMatch(html,/Командная панель/);
 assert.match(html,/&lt;Мирен&gt;/);
 assert.match(html,/Ворота прилива/);
 assert.doesNotMatch(html,/id="play-quick-slot"/);
 assert.equal((html.match(/id="workspace-health"/g)||[]).length,1);
 assert.match(html,/<h1>Магия<\/h1>\s*<\/div>\s*<\/div>\s*<div class="play-actor-strip">/);
 assert.match(html,/class="workspace-actions" role="group" aria-label="Действия раздела"><button id="book-add-spell"[^>]*aria-label="Добавить заклинание"[^>]*>/);
 assert.match(html,/<span class="book-add-label" aria-hidden="true">Добавить заклинание<\/span>/);
 assert.match(html,/<span class="book-add-wait" aria-hidden="true">Ждём сохранения<\/span>/);
 const busy=h.run('SkazStorage.can=()=>false;SkazStorage.canResource=()=>true;spellsPage()');
 assert.match(busy,/id="book-add-spell"[^>]*aria-label="Ждём сохранения\. Добавить заклинание" aria-disabled="true" title="Дождись сохранения ячеек и зарядов\."/);
 const conflict=h.run('SkazStorage.canResource=()=>false;SkazStorage.resourceConflictInContext=()=>true;spellsPage()');
 assert.match(conflict,/id="book-add-spell"[^>]*aria-label="Нужна сверка\. Добавить заклинание" aria-disabled="true" title="В меню СКАЗ выбери «Сверить очередь»\."/);
 assert.match(conflict,/<span class="book-add-wait" aria-hidden="true">Нужна сверка<\/span>/);
 assert.match(html,/id="personal-spell-results"/);
 assert.match(html,/Демонстрационные заклинания/);
 assert.equal(h.writes.length,0);
});

test('campaign return restores the chosen strip position without re-selecting an off-screen shortcut',()=>{
 const h=harness({hash:'#hero'});
 const result=h.run(`(()=>{
  const rail=$('#main .hero-toolbar .profile-sections');
  $('#main .hero-toolbar').getBoundingClientRect=()=>({bottom:90});
  const block=document.getElementById('hero-block-goals');
  block.getBoundingClientRect=()=>({top:100});
  const shifts=[];
  window.scrollBy=({top})=>shifts.push(top);
  restoreSheetReturn({scrollLeft:183,anchor:{id:'hero-block-goals',top:75},
   width:window.innerWidth,height:window.innerHeight});
  return JSON.stringify([rail.scrollLeft,shifts]);
 })()`);
 assert.deepEqual(JSON.parse(result),[183,[25]]);
});

test('sheet return reflows when a concentration question moves the sticky toolbar without rotation',()=>{
 const result=harness({hash:'#hero'}).run(`(()=>{
  const saved={width:window.innerWidth,height:window.innerHeight,toolbarTop:'0px'};
  let top='0px';
  getComputedStyle=el=>{if(el!==$('#main .hero-toolbar'))throw Error('wrong toolbar');return {top}};
  const stable=sheetViewportChanged(saved);
  top='106px';
  const damage=sheetViewportChanged(saved);
  saved.toolbarTop=top;
  const repeated=sheetViewportChanged(saved);
  top='0px';
  return [stable,damage,repeated,sheetViewportChanged(saved)].join(',');
 })()`);
 assert.equal(result,'false,true,false,true');
});

test('sheet return notices visual-only keyboard changes but ignores zoom and browser chrome',()=>{
 const result=harness({hash:'#hero'}).run(`(()=>{
  window.innerHeight=640;
  const saved={width:window.innerWidth,height:640};
  const changed=(height,scale=1)=>{
   window.visualViewport={height,scale};
   return sheetViewportChanged(saved);
  };
  const out=[changed(640),changed(592),changed(300,2),changed(300)];
  saved.keyboardHeight=sheetKeyboardHeight();
  return [...out,changed(300),changed(320,2),changed(320),changed(640)].join(',');
 })()`);
 assert.equal(result,'false,false,false,true,false,false,true,true');
});

test('a long biography reserves space for the hint and releases it after correction',()=>{
 const result=harness({hash:'#hero'}).run(`(()=>{
  const field=document.getElementById('hero-bio-input-goals');
  field.id='hero-bio-input-goals';
  const hint=document.getElementById(field.id+'-error');
  let limit,invalid;
  field.style={setProperty:(_,value)=>{limit=value}};
  field.getAttribute=name=>name==='aria-invalid'?invalid:null;
  field.setAttribute=(name,value)=>{if(name==='aria-invalid')invalid=value};
  field.removeAttribute=name=>{if(name==='aria-invalid')invalid=null};
  field.getBoundingClientRect=()=>({top:4,bottom:40});
  hint.getBoundingClientRect=()=>({top:46,bottom:68});
  window.visualViewport={scale:1,height:230};
  const results=[];
  for(const length of [4001,4000]){
   field.value='а'.repeat(length);
   syncBiographyLength(field);
   revealHeroEditor({field,top:4,bottom:88});
   results.push([invalid,hint.textContent,limit]);
  }
  return JSON.stringify(results);
 })()`);
 assert.deepEqual(JSON.parse(result),[['true','4001 из 4000','56px'],[null,'','84px']]);
});

test('zooming an active editor keeps its pre-keyboard size until dismissal after blur',()=>{
 const result=harness({hash:'#hero'}).run(`(()=>{
  const field=document.getElementById('hero-bio-input-goals');
  field.getAttribute=()=>null;
  let limit='105px';
  field.style={setProperty:(_,value)=>{limit=value},getPropertyValue:()=>limit,removeProperty:()=>{limit=''}};
  field.getBoundingClientRect=()=>({top:4,bottom:40});
  window.innerHeight=230;
  window.visualViewport={scale:1,height:160};
  document.activeElement=field;
  revealHeroEditor({field,top:4,bottom:88});
  const first=limit;
  window.visualViewport={scale:2,height:100};
  revealHeroEditor({field,top:4,bottom:56});
  const zoomed=limit;
  document.activeElement=null;
  window.visualViewport={scale:1,height:230};
  releaseHeroKeyboardSpace(null,'goals');
  return [first,zoomed,limit].join(',');
 })()`);
 assert.equal(result,'84px,84px,105px');
});

test('campaign return adjusts a remounted draft after the toolbar reduces its height',()=>{
 const result=harness({hash:'#hero'}).run(`(()=>{
  const block=document.getElementById('hero-block-goals');
  const field=document.getElementById('hero-bio-input-goals');
  field.getAttribute=()=>null;
  block.querySelector=()=>field;
  block.getBoundingClientRect=()=>({height:300});
  // Before scrolling, the header puts the sticky toolbar below the viewport.
  $('#main .hero-toolbar').getBoundingClientRect=()=>({top:200,bottom:280,height:80});
  let inset=0;
  workspaceVerticalBounds=()=>({top:inset,bottom:188+inset});
  getComputedStyle=()=>({lineHeight:'20px',top:inset+'px'});
  Object.assign(field,{id:'hero-bio-input-goals',value:'Река',selectionStart:4,selectionEnd:4,
   scrollHeight:480,clientHeight:160,scrollTop:320,
   setSelectionRange(){},style:{
    getPropertyValue(){return field.clientHeight<160?field.clientHeight+'px':''},
    removeProperty(){field.clientHeight=160},
    setProperty(key,value){field.clientHeight=parseInt(value)},
   },
   getBoundingClientRect:()=>({top:84+inset,bottom:184+inset})});
  const offsets=[];
  for(const [scroll,replace,header] of [[320,false,0],[0,false,0],[320,true,0],[320,false,78]]){
   inset=header;
   const draft={value:field.value};
   biographyDrafts.set('goals',draft);
   field.clientHeight=160;
   field.scrollTop=scroll;
   rememberIdleBiography(field);
   if(replace)biographyDrafts.set('goals',{...draft});
   restoreSheetReturn({scrollLeft:0,anchor:{id:'hero-block-goals'},width:9999,height:9999});
   offsets.push(field.scrollTop);
  }
  // After returning to a taller viewport, keep the same end gap with the natural height.
  workspaceVerticalBounds=()=>({top:0,bottom:800});
  restoreSheetReturn({scrollLeft:0,anchor:{id:'hero-block-goals',top:100},width:9999,height:9999});
  offsets.push(field.clientHeight,field.scrollTop);
  return JSON.stringify(offsets);
 })()`);
 assert.deepEqual(JSON.parse(result),[380,0,320,380,160,320]);
});

test('a shortened section returns below the pinned toolbar when the saved offset no longer exists',()=>{
 const shifts=harness().run(`(()=>{
  $('#main .hero-toolbar').getBoundingClientRect=()=>({bottom:90});
  const block={getBoundingClientRect:()=>({top:100,height:120})};
  const calls=[];
  window.scrollBy=({top})=>calls.push(top);
  restoreBiographyAnchor(block,{top:-400,height:1200});
  restoreBiographyAnchor(block,{top:40,height:1200});
  return JSON.stringify(calls);
 })()`);
 assert.deepEqual(JSON.parse(shifts),[6,60]);
});

test('a comparison bookmark expires after overwrite or replacement with another long version',()=>{
 const h=harness({hash:'#hero'});
 const result=h.run(`(()=>{
  const anchor={comparison:'Первая версия'.repeat(100)};
  const match=(tag,textContent)=>sameSheetComparison({
   querySelector:s=>s===tag+'.hero-biography-value'?{textContent}:null
  },anchor);
  return JSON.stringify([match('blockquote',anchor.comparison),match('p',anchor.comparison),
   match('blockquote','Ещё более длинная версия'.repeat(100))]);
 })()`);
 assert.deepEqual(JSON.parse(result),[true,false,false]);
});

test('a passage bookmark uses the visible text node only and ignores a shortened passage',()=>{
 const h=harness({hash:'#hero'});
 const result=h.run(`(()=>{
  const node={length:18};
  const block={querySelector:()=>({firstChild:node,getBoundingClientRect:()=>({top:-110,bottom:500,left:20})})};
  $('#main .hero-toolbar').getBoundingClientRect=()=>({bottom:80});
  $('.bottomnav').getBoundingClientRect=()=>({top:480,height:60});
  window.innerHeight=540;
  getComputedStyle=()=>({position:'static'});
  document.caretPositionFromPoint=()=>({offsetNode:{},offset:1});
  const outside=capturePassage(block);
  document.caretRangeFromPoint=()=>({startContainer:node,startOffset:13});
  const oldEngine=capturePassage(block);
  document.caretPositionFromPoint=()=>({offsetNode:node,offset:12});
  const modern=capturePassage(block);
  restoredPassages.set(node,{width:320,top:-190,offset:15});
  let rect={top:-110,bottom:500,left:20,width:320};
  block.querySelector=()=>({firstChild:node,getBoundingClientRect:()=>rect});
  const restored=capturePassage(block);
  rect.top-=40;
  const scrolled=capturePassage(block);
  rect={...rect,top:-110,width:390};
  const resized=capturePassage(block);
  node.length=7;
  return JSON.stringify([outside,oldEngine,modern,restored,scrolled,resized,passageOffset(block,modern)]);
 })()`);
 assert.deepEqual(JSON.parse(result),[null,13,12,15,12,12,null]);
});

test('the campaign return falls back to the current mode when its prior context changes',()=>{
 const h=harness({hash:'#play',rememberedMode:'play'});
 h.run("campaignReturn={page:'library',context:SkazStorage.contextKey(),scroll:0}");
 assert.equal(h.run('campaignReturnTarget().page'),'library');
 h.run("SkazStorage.contextKey=()=> 'other-context'");
 assert.equal(h.run('campaignReturnTarget().page'),'play');
 assert.equal(h.run('campaignReturnTarget().previous'),null);
 assert.equal(harness({hash:'#hero',rememberedMode:'prepare'}).run('campaignReturnTarget().page'),'hero');
});
test('workspace headings reserve actions for battle and returning to the game',()=>{
 const h=harness();
 h.run("globalThis.SkazMap={view:()=>'<section>Места</section>'}; globalThis.SkazCatalog={view:()=>'<section>Каталог</section>'}; SkazStorage.inventory=()=>{};");
 const cases=[
  ...['hero','spells','journal','inventory','quests','map','library'].map(route=>({route,buttons:[]})),
  {route:'play',buttons:['play-battle-end','play-battle-toggle','play-next-round']},
  {route:'campaign',buttons:['Вернуться в игру']},
 ];
 for(const {route,buttons} of cases){
  let markup;
  if(route==='campaign'){
   markup=h.run("SkazPlayPresentation.prepare({actor:SkazPlay.actorView(),title:'Кампания',returnLabel:'Вернуться в игру',content:''})");
  }else{
   h.run("page='"+route+"';render()");
   markup=h.get('#main').innerHTML;
  }
  const headingStart=markup.indexOf('class="play-heading"');
  const stripStart=markup.indexOf('class="play-actor-strip"');
  assert.ok(headingStart>=0&&stripStart>headingStart,route);
  const heading=markup.slice(headingStart,stripStart);
  const headerButtons=[...heading.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)];
  assert.deepEqual(headerButtons.map(([,attributes])=>attributes.match(/(?:^|\s)id="([^"]+)"/)?.[1]??attributes.match(/(?:^|\s)aria-label="([^"]+)"/)?.[1]),buttons,route);
  assert.equal((heading.match(/<button\b/g)||[]).length,buttons.length,route);
  assert.doesNotMatch(heading,/<a\b|<input\b|<select\b|<textarea\b|<summary\b/,route);
 }
 assert.equal(h.writes.length,0);
});

test('page-wide commands share the toolbar under the actor and appear only once',()=>{
 const h=harness();
 h.run("globalThis.SkazMap={view:()=>'<section id=\"campaign-map\">Места кампании</section>'};");
 const pages=[
  ['journal','События на проверку',['add-note','export-journal','new-proposal']],
  ['quests','Задания кампании',['create-personal-quest']],
  ['map','Места кампании',['new-place']],
 ];
 for(const [route,content,commands] of pages){
  h.run("go('"+route+"')");
  const html=h.get('#main').innerHTML;
  const band=html.indexOf('class="play-actor-strip"');
  const toolbar=html.indexOf('class="workspace-actions"');
  const endOfToolbar=html.indexOf('</div>',toolbar);
  const contentStart=html.indexOf(content,endOfToolbar);
  assert.ok(band>=0&&band<toolbar&&toolbar<endOfToolbar&&endOfToolbar<contentStart,route);
  for(const command of commands){
   assert.ok(html.slice(toolbar,endOfToolbar).includes('id="'+command+'"'),command);
   assert.equal(html.split('id="'+command+'"').length,2,command);
  }
  assert.doesNotMatch(html,/id="play-quick-slot"/);
 }
 assert.equal(h.writes.length,0);
});

test('the character screen exposes all nine blocks and Magic is a separate route',()=>{
 const h=harness();
 const hero=h.get('#main').innerHTML;
 const blocks=['stats','alignment','appearance','allies','goals','ideals','bonds','flaws','backstory'];
 assert.deepEqual(Array.from(hero.matchAll(/data-hero-section="([^"]+)"/g),match=>match[1]),blocks);
 for(const name of blocks)assert.match(hero,new RegExp('id="hero-'+name+'-heading"'));
 assert.doesNotMatch(hero,/Ресурсы и счётчики|Инвентарь и кошелёк|href="#spells"/);
 h.run("go('spells')");
 const magic=h.get('#main').innerHTML;
 assert.match(magic,/<h1>Магия<\/h1>/);
 assert.match(magic,/id="magic-slots-title"/);
 assert.doesNotMatch(magic,/class="profile-sections"/);
 assert.equal(h.writes.length,0);
});

test('character section commands keep a focused heading clear of the pinned toolbar',()=>{
 const h=harness();
 h.run('SkazStorage.advancementScope=()=>({}); render()');
 const hero=h.get('#main').innerHTML;
 assert.match(hero,/class="hero-toolbar"[^>]*>[\s\S]*data-hero-section="backstory"[\s\S]*id="advance-class"[\s\S]*class="hero-biography"/);
 const field=h.get('#hero-backstory-heading'),toolbar=h.get('#main .hero-toolbar');
 const calls=[];
 let top=52;
 field.focus=options=>calls.push(['focus',options.preventScroll]);
 field.scrollIntoView=options=>calls.push(['scroll',options.block]);
 h.run("window.innerHeight=820;getComputedStyle=()=>({position:'static'})");
 h.get('.bottomnav').getBoundingClientRect=()=>({height:0});
 field.getBoundingClientRect=()=>({top,height:32,bottom:top+32});
 toolbar.getBoundingClientRect=()=>({bottom:117});
 h.run('window.scrollBy=options=>globalThis.recordHeroScroll(options.top)');
 h.run('globalThis.heroScrolls=[]; globalThis.recordHeroScroll=value=>heroScrolls.push(value)');
 h.click('hero-jump-backstory',{heroSection:'backstory'});
 top=148;
 h.click('hero-jump-backstory',{heroSection:'backstory'});
 assert.deepEqual(calls,[['focus',true],['scroll','start'],['focus',true],['scroll','start']]);
 assert.deepEqual(JSON.parse(h.run('JSON.stringify(heroScrolls)')),[-73]);
 assert.equal(h.writes.length,0);
});

test('the offline demo still renders its title and spell controls directly',()=>{
 const h=harness({hash:'#spells',protocol:'file:'});
 const html=h.get('#main').innerHTML;
 assert.equal(h.run('document.body.dataset.workspaceShell'),'');
 assert.match(html,/<h1>Слова обретают силу<\/h1>/);
 assert.match(html,/id="magic-slots-title"/);
 assert.match(html,/id="spell-search"/);
 assert.doesNotMatch(html,/id="personal-spell-results"|id="play-quick-slot"/);
});

test('workspace band keeps typed concentration and conditions separate from hero resources',()=>{
 const h=harness();
 h.run("state.concentration='<Иллюзия>';state.conditions={active:['poisoned'],exhaustion:0};");
 const content=h.run('hero()');
 assert.match(content,/class="play-concentration-effect"[^>]*>[\s\S]*data-ui-icon="focus"[\s\S]*Концентрация [\s\S]*&lt;Иллюзия&gt;/);
 assert.match(content,/class="play-condition-effect">Отравлен<\/span>/);
 assert.doesNotMatch(content,/<Иллюзия>|Без отмеченных эффектов/);
 h.run('state.concentration=null;state.conditions={active:[],exhaustion:0};');
 assert.match(h.run('hero()'),/Без отмеченных эффектов/);
});

test('confirmed session labels are shared by Quick Access and other workspace pages',()=>{
 const h=harness();
 h.run("SkazStorage.inventory=()=>{};SkazStorage.currentSession=()=>({number:2,name:'<Север>'});SkazStorage.sessionTitle=()=>'<Север>';render();");
 for(const route of ['play','hero','spells','inventory','journal','quests']){
  h.run(`go('${route}')`);
  assert.match(h.get('#main').innerHTML,/class="play-session"><span>Сессия 02 · &lt;Север&gt;<\/span><span aria-hidden="true" data-session-index="02"><\/span><\/p>/);
 }

 h.run("SkazStorage.currentSession=()=>({number:null,name:'<Север>'});render();");
 assert.match(h.get('#main').innerHTML,/class="play-session">&lt;Север&gt;<\/p>/);
 assert.equal(h.writes.length,0);
});

test('the shared hero page keeps manual-rule warnings and recovery status',()=>{
 const h=harness();
 h.run("state.profile.name='QA Герой';const baseStats=SkazStorage.stats();SkazStorage.stats=()=>({...baseStats,abilities:{...baseStats.abilities,dex:31}});SkazStorage.profileEditorsAvailable=()=>false;");
 const restored=h.run('hero()');
 assert.match(restored,/<h1>Персонаж<\/h1>/);
 assert.match(restored,/QA Герой/);
 assert.match(restored,/Режим восстановления/);
 assert.match(restored,/Ловкость: 31/);
 assert.doesNotMatch(restored,/id="play-quick-slot"/);
 h.run('SkazStorage.profileEditorsAvailable=()=>true');
 const editable=h.run('hero()');
 assert.doesNotMatch(editable,/Режим восстановления/);
 assert.match(editable,/Ловкость: 31/);
});

test('campaign routes reuse one active actor and separate session records from personal notes',()=>{
 const h=harness();
 h.run("state.journal=[{title:'Находка',text:'<Карта>',time:'10:00',at:1}];state.notes=[{title:'План героя',text:'Личная запись',time:'10:05',at:2}];");
 const journal=h.run('journal()');
 assert.match(journal,/<h1>Журнал<\/h1>/);
 assert.match(journal,/<h2>Записи сессии<\/h2>[\s\S]*Находка[\s\S]*&lt;Карта&gt;[\s\S]*<h2>Личные заметки<\/h2>[\s\S]*План героя/);
 assert.doesNotMatch(journal,/<Карта>/);
 const quests=h.run('quests()');
 assert.match(quests,/<h1>Задания<\/h1>/);
 for(const html of [journal,quests]){
  assert.equal((html.match(/<h1>/g)||[]).length,1);
  assert.doesNotMatch(html,/id="play-quick-slot"/);
  assert.equal((html.match(/id="workspace-health"/g)||[]).length,1);
 }
});

test('a journal draft from another context stays open without writing to the active hero',()=>{
 const h=harness();
 h.run('addNote()');
 h.get('#note-body').value='Фрагмент заметки для первого героя';
 h.run("SkazStorage.snapshotKey=()=> 'another-hero:1'");
 h.get('#save-note').onclick();
 assert.equal(h.get('#dialog').open,true);
 assert.equal(h.get('#note-body').value,'Фрагмент заметки для первого героя');
 assert.equal(h.writes.length,0);
 assert.match(h.get('#toast').innerHTML,/Игра изменилась/);
});

test('manual sheet never applies fixed demo healing or presents its attack as a usable roll',async()=>{
 const h=harness();h.run('SkazStorage.manualStats=()=>true');h.run("openSpell('word')");h.get('#cast-level').value='1';h.get('#heal-target').value='self';const before=h.state();await h.get('#cast-spell').onclick();assert.deepEqual(h.state(),before);assert.equal(h.writes.length,0);assert.match(h.get('#dialog-content').innerHTML,/Демо-применение отключено/);assert.doesNotMatch(h.run('hero()'),/data-roll="rapier"/);
});

test('forms keep entered values when the tab becomes stale before save',async()=>{
 const cases=[
  ['addNote()',{'#note-body':'Рассказ мастера, ещё не отправлен'},'#save-note'],
  ['addNote(true)',{'#note-body':'Заметка о месте'},'#save-note'],
  ['editProfile()',{'#profile-name':'Новое имя','#profile-tagline':'Описание','#profile-campaign':'Кампания','#profile-max-hp':'42'},'#save-profile'],
  ['hpDialog()',{'#hp-value':'9'},'#apply-hp'],
  ["openSpell('word')",{'#cast-level':'1','#heal-target':'self'},'#cast-spell']
 ];
 for(const [open,values,save] of cases){
  const h=harness(),before=h.state();h.run(open);for(const [id,value] of Object.entries(values))h.get(id).value=value;
  h.block();await h.get(save).onclick();assert.equal(h.get('#dialog').open,true,open);assert.deepEqual(h.state(),before);assert.equal(h.writes.length,0);
  for(const [id,value] of Object.entries(values))assert.equal(h.get(id).value,value);
  assert.match(h.get('#blocked-form-message').textContent,/Введённые данные остаются в форме/);
 }
});

test('rest forms remain open after stale detection; ready note saves normally once',async()=>{
 for(const id of ['#short-rest','#long-rest']){const h=harness(),before=h.state();h.click('rest');h.block();await h.get(id).onclick();assert.equal(h.get('#dialog').open,true);assert.deepEqual(h.state(),before);assert.equal(h.writes.length,0);}
 const h=harness();h.run('addNote()');h.get('#note-body').value='Новая зацепка';h.get('#save-note').onclick();await new Promise(resolve=>setImmediate(resolve));
 assert.equal(h.get('#dialog').open,false);assert.equal(h.writes.length,1);assert.equal(h.state().notes.at(-1).text,'Новая зацепка');
});

test('player resource changes write a personal entry instead of changing the common session journal',async()=>{
 const h=harness();h.run("SkazStorage.can=action=>action!=='shared'");h.run('hpDialog()');h.get('#hp-value').value='4';await h.get('#apply-hp').onclick();await new Promise(resolve=>setImmediate(resolve));
 assert.equal(h.writes.length,1);assert.equal(h.writes[0].state.hp,24);assert.equal(h.writes[0].state.journal.length,0);assert.equal(h.writes[0].state.notes.length,1);assert.match(h.writes[0].state.notes[0].text,/28 → 24/);
});

test('initial HTTP rendering waits for saved state instead of flashing the demonstration hero',()=>{
 const h=harness();h.run('SkazStorage.readyToDisplay=()=>false;render()');assert.match(h.get('#main').innerHTML,/Открываем твою игру/);assert.equal(h.get('#quick-state').innerHTML,'');
 h.run('SkazStorage.readyToDisplay=()=>true;render()');assert.match(h.get('#main').innerHTML,/Элиан/);
});

test('a late game render leaves an account-locked document alone',()=>{
 const h=harness();
 h.run("page='play'; document.querySelector=()=>null; SkazStorage.paint=()=>{throw Error('locked document repainted');}");
 assert.doesNotThrow(()=>h.run('render()'));
});

test('damage and healing undo restore the saved state once without offering undo of undo',async()=>{
 for(const heal of [false,true]){
  const h=harness(),before=h.state();h.run(`hpDialog(${heal})`);h.get('#hp-value').value='7';h.get('#apply-hp').onclick();await new Promise(resolve=>setImmediate(resolve));
  assert.equal(h.state().hp,before.hp+(heal?7:-7));assert.equal(h.writes.length,1);
  const undo=h.get('#undo').onclick;await undo();await undo();
  assert.deepEqual(h.state(),before);assert.equal(h.writes.length,2);
  assert.equal(h.writes[1].label,'Отмена: '+(heal?'+7 хитов · 28 → 35':'−7 хитов · 28 → 21'));
  assert.doesNotMatch(h.get('#toast').innerHTML,/<button/);assert.doesNotMatch(h.get('#toast').innerHTML,/Отмена: Отмена:/);
 }
});

test('rapid double undo sends only one save while its first save is still pending',async()=>{
 const h=harness();await h.run("change('Урон применён',()=>{state.hp-=7})");
 h.run('let finishUndo;SkazStorage.commit=next=>new Promise(resolve=>{finishUndo=()=>resolve({state:next})})');
 const undo=h.get('#undo').onclick,first=undo();assert.equal(h.get('#undo').disabled,true);assert.equal(undo(),undefined);
 h.run('finishUndo()');await first;assert.equal(h.state().hp,28);assert.doesNotMatch(h.get('#toast').innerHTML,/<button/);
});

test('old undo cannot erase a later change or a newer server snapshot',async()=>{
 for(const newer of ["change('Золото',()=>{state.gold+=1})","Promise.resolve(SkazStorage.snapshotKey=()=> 'new-server-revision')"]){
  const h=harness();await h.run("change('Урон применён',()=>{state.hp-=7})");const undo=h.get('#undo').onclick;
  await h.run(newer);const current=h.state(),writes=h.writes.length;await undo();
  assert.deepEqual(h.state(),current);assert.equal(h.writes.length,writes);
 }
});

test('replaced or expired notifications cannot run their saved undo handlers',async()=>{
 for(const action of ["toast('Другое уведомление')",'expireToast()']){
  const h=harness();h.run('setTimeout=fn=>{globalThis.expireToast=fn;return 0}');
  await h.run("change('Урон применён',()=>{state.hp-=7})");const undo=h.get('#undo').onclick;
  h.run(action);await undo();assert.equal(h.state().hp,21);assert.equal(h.writes.length,1);
 }
});

test('undo refuses a different game and failed undo does not create a new inverse action',async()=>{
 const other=harness();await other.run("change('Урон применён',()=>{state.hp-=7})");other.run("SkazStorage.contextKey=()=> 'other'");await other.get('#undo').onclick();assert.equal(other.writes.length,1);assert.equal(other.state().hp,21);
 const failed=harness();await failed.run("change('Урон применён',()=>{state.hp-=7})");failed.run("SkazStorage.commit=async()=>{throw new Error('Нет соединения')}");const undo=failed.get('#undo').onclick;await undo();await undo();
 assert.equal(failed.state().hp,21);assert.match(failed.get('#toast').innerHTML,/Не сохранено/);assert.doesNotMatch(failed.get('#toast').innerHTML,/<button/);
});

test('the shared health button opens an empty dialog and previews the entered amount',()=>{
 const h=harness();
 h.click('workspace-health');
 assert.equal(h.get('#dialog').open,true);
 assert.equal(h.get('#hp-value').value,'');
 h.get('#hp-value').value='5';
 h.get('#hp-value').oninput();
 assert.match(h.get('#hp-preview').textContent,/28 → 23 хитов/);
 h.get('#hp-half').onclick();
 assert.match(h.get('#hp-preview').textContent,/28 → 26 хитов/);
 h.get('#hp-value').value='1000';
 h.get('#hp-value').oninput();
 assert.equal(h.get('#apply-hp').disabled,true);
 assert.equal(h.writes.length,0);
});

test('health entry starts empty, previews clamping and submits explicit numbers with Enter',async()=>{
 const h=harness(),attributes=new Map();
 h.get('#dialog').setAttribute=(name,value)=>attributes.set(name,value);
 h.run('hpDialog()');
 const html=h.get('#dialog-content').innerHTML;
 assert.match(html,/class="hp-entry" data-fit-dialog-viewport/);
 assert.equal(attributes.get('data-reveal-focus-on-resize'),'');
 assert.match(html,/inputmode="numeric"/);
 assert.doesNotMatch(html,/value="7"/);
 await h.get('#apply-hp').onclick();assert.equal(h.writes.length,0);
 h.get('#hp-value').value='99';h.get('#hp-value').oninput();assert.equal(h.get('#hp-preview').textContent,'28 → 0 хитов · Погиб · Урон сверх оставшихся хитов: 71');assert.equal(h.get('#apply-hp').textContent,'Применить −99');
 attributes.clear();
 await h.get('#hp-value').onkeydown({key:'Enter',preventDefault(){}});
 assert.equal(h.writes.length,0);
 assert.equal(attributes.get('data-reveal-focus-on-resize'),'');
 await h.get('#confirm-death').onclick();await new Promise(r=>setImmediate(r));assert.equal(h.state().hp,0);assert.match(h.writes[0].label,/−99 хитов · 28 → 0/);
});

test('health receipt separates temporary HP spent from damage to ordinary HP',async()=>{
 for(const [damage,expected,hp,shield] of [
  [5,'Урон 5 · временные 12 → 7',28,7],
  [12,'Урон 12 · временные 12 → 0',28,0],
  [17,'Урон 17 · временные 12 → 0 · хиты 28 → 23',23,0]
 ]){
  const h=harness();
  h.run('state.tempHp=12;hpDialog()');
  h.get('#hp-value').value=String(damage);
  await h.get('#apply-hp').onclick();
  assert.equal(h.writes[0].label,expected);
  assert.equal(h.state().hp,hp);
  assert.equal(h.state().tempHp,shield);
  await h.get('#undo').onclick();
  assert.equal(h.writes[1].label,'Отмена: '+expected);
  assert.equal(h.state().hp,28);
  assert.equal(h.state().tempHp,12);
 }
});
test('health preview and confirmation agree on concentration after damage modifiers',async()=>{
 for(const [input,modifier,dc] of [[43,'#hp-half',10],[45,'#hp-half',11],[14,'#hp-double',14]]){
  const h=harness();
  h.run("state.concentration='Свет';state.tempHp=40;hpDialog()");
  const field=h.get('#hp-value');
  field.value=String(input);
  field.oninput();
  h.get(modifier).onclick();
  const expected='Телосложение Сл '+dc;
  assert.ok(h.get('#hp-concentration').textContent.includes(expected));
  await h.get('#apply-hp').onclick();
  assert.ok(h.get('#toast').innerHTML.includes(expected));
 }
});
test('health entry rejects stale preview and keeps concentration reminder with undo',async()=>{
 const h=harness();h.run('hpDialog()');h.get('#hp-value').value='12';h.run("SkazStorage.snapshotKey=()=> 'changed'");await h.get('#apply-hp').onclick();assert.equal(h.writes.length,0);
 const c=harness();c.run("state.concentration='Свет';hpDialog()");c.get('#hp-value').value='22';await c.get('#apply-hp').onclick();assert.match(c.get('#toast').innerHTML,/Телосложение Сл 11/);assert.match(c.get('#toast').innerHTML,/id="undo"/);
});

test('quick resources spend and restore one unit, obey bounds and refuse manual or read-only sheets',async()=>{
 const h=harness();h.click('',{resource:'slot1',delta:'-1'});await new Promise(r=>setImmediate(r));assert.equal(h.state().slots[1],2);assert.equal(h.writes.length,1);assert.match(h.writes[0].label,/3 → 2/);
 await h.get('#undo').onclick();assert.equal(h.state().slots[1],3);assert.doesNotMatch(h.get('#toast').innerHTML,/<button/);
 h.click('',{resource:'slot1',delta:'1'});await new Promise(r=>setImmediate(r));assert.equal(h.state().slots[1],4);const count=h.writes.length;h.click('',{resource:'slot1',delta:'1'});assert.equal(h.writes.length,count);
 h.run('SkazStorage.sheet=()=>({level:5})');h.click('',{resource:'inspiration',delta:'-1'});assert.equal(h.writes.length,count);
 h.run('SkazStorage.sheet=()=>null');h.block();h.click('',{resource:'inspiration',delta:'-1'});assert.equal(h.writes.length,count);
});


test('fixed resource groups render only their book circle and remain in the bottom panel',()=>{
 const h=harness({hash:'#play'});const one=h.run('resourceControls(1)');assert.equal((one.match(/data-resource="slot1"/g)||[]).length,4);assert.doesNotMatch(one,/data-resource="(?:slot2|slot3|inspiration)"/);assert.doesNotMatch(h.run('resourceControls(0)'),/data-resource/);assert.match(h.get('#quick-state').innerHTML,/quick-resources/);
 h.run('SkazStorage.sheet=()=>({counters:[]});');assert.equal(h.run('resourceControls(1)'),'');
});

test('quick personal note saves once on Enter, preserves newlines and never writes common journal',async()=>{
 const h=harness(),attributes=new Map();
 h.get('#dialog').setAttribute=(name,value)=>attributes.set(name,value);
 h.run('quickNote()');
 assert.equal(attributes.get('data-reveal-focus-on-resize'),'');
 assert.match(h.get('#dialog-content').innerHTML,/class="quick-note-entry" data-fit-dialog-viewport/);
 h.get('#quick-note-body').value='Запомнить имя';
 let prevented=0;
 const handler=h.get('#quick-note-body').onkeydown;
 let repeatBlocked=false;
 await handler({key:'Enter',repeat:true,preventDefault(){repeatBlocked=true;}});
 assert.equal(repeatBlocked,true);
 assert.equal(h.writes.length,0,'holding the opener must not submit a draft');
 handler({key:'Enter',shiftKey:true,preventDefault(){prevented++;}});handler({key:'Enter',isComposing:true,preventDefault(){prevented++;}});assert.equal(h.writes.length,0);
 await handler({key:'Enter',preventDefault(){prevented++;}});await handler({key:'Enter',preventDefault(){prevented++;}});
 assert.equal(h.writes.length,1);assert.equal(h.state().notes.at(-1).text,'Запомнить имя');assert.equal(h.state().journal.length,0);assert.equal(prevented,2);
});

test('quick note refuses changed snapshot or permissions and leaves typed text available',async()=>{
 for(const stale of [true,false]){const h=harness();h.run('quickNote()');h.get('#quick-note-body').value='Не потерять';if(stale)h.run("SkazStorage.snapshotKey=()=> 'another-game'");else h.block();await h.get('#quick-note-save').onclick();assert.equal(h.writes.length,0);assert.equal(h.get('#dialog').open,true);assert.equal(h.get('#quick-note-body').value,'Не потерять');}
});

test('ending concentration has one-shot undo and rejects stale control from another snapshot',async()=>{
 const h=harness();h.run("state.concentration='Гипнотический узор'");const before=h.state();await h.run("endConcentration('Гипнотический узор',SkazStorage.snapshotKey())");assert.equal(h.state().concentration,null);assert.equal(h.writes.length,1);
 const undo=h.get('#undo').onclick;await undo();await undo();assert.deepEqual(h.state(),before);assert.equal(h.writes.length,2);assert.doesNotMatch(h.get('#toast').innerHTML,/<button/);
 await h.run("endConcentration('Гипнотический узор','old-context')");assert.equal(h.writes.length,2);
 h.block();await h.run("endConcentration('Гипнотический узор',SkazStorage.snapshotKey())");assert.equal(h.state().concentration,before.concentration);assert.equal(h.writes.length,2);
});

test('bottom bar escapes concentration and leaves queue notifications to the fixed header',()=>{
 const h=harness({hash:'#play'});h.run("state.concentration='<img src=x>';SkazStorage.pendingCount=()=>3;render()");const html=h.get('#quick-state').innerHTML;assert.doesNotMatch(html,/<img/);assert.match(html,/&lt;img/);assert.doesNotMatch(html,/quick-pending/);assert.match(html,/quick-note/);
});

test('resource toast undo references its original mutation rather than an unrelated increment',async()=>{
 const h=harness();h.run(`var queuedCommands=[];var queueGeneration=0;SkazStorage.resourceGeneration=()=>queueGeneration;SkazStorage.resourceDelta=(resource,delta,key,targetMutationId)=>{const command={resource,delta,key,targetMutationId,mutationId:'command-'+queuedCommands.length,before:3,maximum:4};queuedCommands.push(command);queueGeneration++;return command;};resourceAction({kind:'slot',level:1},-1,'Ячейка');`);
 await h.get('#undo').onclick();const commands=h.run('queuedCommands');assert.equal(commands.length,2);assert.equal(commands[1].targetMutationId,commands[0].mutationId);assert.equal(commands[1].delta,1);assert.doesNotMatch(h.get('#toast').innerHTML,/<button/);
});

test('queued undo reports the actual balance direction without parsing the name',()=>{
 const h=harness();
 const actual=h.run(`(()=>{
  let generation=0;
  SkazStorage.resourceGeneration=()=>generation;
  SkazStorage.resourceDelta=(resource,delta,key,targetMutationId)=>({
   mutationId:'balance-'+(++generation),resource,delta,before:targetMutationId?0:1,maximum:1
  });
  const result=[];
  for(const kind of ['slot','counter','inspiration','charges']){
   resourceAction({kind},-1,'Руна 9 → 8');
   const spent=$('#toast').innerHTML;
   $('#undo').onclick();
   result.push([spent,$('#toast').innerHTML]);
  }
  return JSON.stringify(result);
 })()`);
 for(const [index,[spent,undo]] of JSON.parse(actual).entries()){
  const name=index===3?'Руна 9 → 8 · заряды ':'Руна 9 → 8: ';
  assert.ok(spent.includes(name+'1 → 0'));
  if(index===3)assert.match(spent,/class="slot-notice-balance" aria-hidden="true">.*Заряды 1 → 0/);
  assert.ok(undo.includes('Отмена: '+name+'0 → 1'));
  assert.doesNotMatch(undo,/<button/);
 }
});

test('charge undo restores the agreement only for the addressed unit and expires on a new operation',()=>{
 const h=harness();
 h.run(`
  var sent=[],generation=0;
  SkazStorage.resourceGeneration=()=>generation;
  SkazStorage.resourceDelta=(resource,delta,key,targetMutationId)=>{
   const command={resource,delta,targetMutationId,mutationId:'charge-'+generation,before:delta<0?4:3,maximum:3};
   sent.push(command);generation++;return command;
  };
  var spend=()=>resourceAction({kind:'charges',catalogId:'wand',unit:1},-1,'Палочка',true,undefined,{
   oldAgreement:{unit:1,actual:4,maximum:3,note:'Дар башни'}
  });
  spend();
 `);
 h.get('#undo').onclick();
 const [first,undo]=h.run('sent');
 assert.equal(first.resource.agreement,undefined);
 assert.equal(undo.resource.unit,1);
 assert.equal(undo.resource.agreement.note,'Дар башни');
 assert.equal(undo.targetMutationId,first.mutationId);
 assert.equal(undo.delta,1);
 h.run('spend();generation++');
 h.get('#undo').onclick();
 assert.equal(h.run('sent.length'),3);
 assert.match(h.get('#toast').innerHTML,/другие действия/);
});

test('resource commands stay in Quick Access while health stays in the actor band',()=>{
 const h=harness();
 for(const page of ['hero()','demoSpellsPage()']){
  const html=h.run(page);assert.doesNotMatch(html,/data-resource=|class="hp-number"|id="inspire"|id="rest"|class="slots"/);
 }
 const panel=h.run('quickPanel()');
 assert.doesNotMatch(panel,/data-health|quick-hp-amount/);
 assert.equal((panel.match(/id="rest"/g)||[]).length,1);
 assert.match(h.run("hero()"),/id="workspace-health"[^>]*aria-label="Хиты: 28 из 38/);
 h.run("SkazStorage.sheet=()=>({counters:[],level:2,className:'Тест'});SkazStorage.snapshotKey=()=> 'test'");
 assert.doesNotMatch(h.run('hero()'),/data-counter-delta|id="rest"/);
 assert.doesNotMatch(h.run('quickPanel()'),/id="rest" class="secondary" disabled/);
});

test('damage applies resistance before vulnerability with rounding and never modifies healing',async()=>{
 const h=harness();h.run('hpDialog()');h.get('#hp-value').value='7';h.get('#hp-half').onclick();assert.equal(h.get('#apply-hp').textContent,'Применить −3');
 h.get('#hp-double').onclick();assert.equal(h.get('#apply-hp').textContent,'Применить −6');
 h.get('#hp-heal').onclick();assert.equal(h.get('#apply-hp').textContent,'Применить +7');assert.equal(h.get('#hp-factors').hidden,true);
 h.get('#hp-damage').onclick();assert.equal(h.get('#apply-hp').textContent,'Применить −7');
 h.get('#hp-half').onclick();await h.get('#apply-hp').onclick();assert.equal(h.state().hp,25);assert.equal(h.writes.length,1);
 await h.get('#apply-hp').onclick();assert.equal(h.writes.length,1);
});

test('zero after resistance cannot submit and concentration preview uses final damage and owned save',()=>{
 const h=harness();h.run("state.concentration='<test>';SkazStorage.stats=()=>({abilities:{con:14}});SkazStorage.sheet=()=>({level:5,saveProficiencies:['con']});hpDialog()");
 h.get('#hp-value').value='23';h.get('#hp-value').oninput();assert.match(h.get('#hp-concentration').textContent,/Сл 11 · твой бонус \+5/);
 h.get('#hp-half').onclick();assert.match(h.get('#hp-concentration').textContent,/Сл 10/);
 h.get('#hp-value').value='1';h.get('#hp-value').oninput();assert.equal(h.get('#apply-hp').disabled,true);h.get('#apply-hp').onclick();assert.equal(h.writes.length,0);assert.equal(h.get('#hp-concentration').textContent,'');
 h.get('#hp-heal').onclick();assert.equal(h.get('#hp-concentration').textContent,'');
});

test('profile, checks and concentration share saves without doubling or assuming proficiency',()=>{
 const h=harness();
 h.run(`let qaLevel=14,qaManualSaves=['con'];
  state.concentration='Тестовая концентрация';
  SkazStorage.sheet=()=>({level:qaLevel,saveProficiencies:qaManualSaves,counters:[]});
  SkazStorage.classSaveBenefits=()=>({level:14,saveProficiencies:['con','wis']});
 `);
 const conSave=()=>h.run('hero()').match(/data-ability="con"[\s\S]*?<abbr title="Спасбросок">Спас<\/abbr> <span>([^<]+)/u)?.[1];
 const preview=()=>{
  h.run('hpDialog()');
  h.get('#hp-value').value='12';
  h.get('#hp-value').oninput();
  return h.get('#hp-concentration').textContent;
 };
 assert.equal(conSave(),'+7');
 h.click('hero-checks');
 assert.match(h.get('#dialog-content').innerHTML,/Спасбросок \+7 [^>]+data-ui-icon="saved"/);
 assert.match(preview(),/твой бонус \+7/);
 h.run('qaLevel=13;qaManualSaves=[];');
 assert.equal(conSave(),'+2');
 h.click('hero-checks');
 assert.match(h.get('#dialog-content').innerHTML,/ТЕЛ · проверка \+2<\/h3><p>Спасбросок \+2<\/p>/);
 assert.match(preview(),/твой бонус \+2/);
 h.run("qaLevel=21;qaManualSaves=['con'];");
 assert.equal(conSave(),'—');
 h.click('hero-checks');
 assert.match(h.get('#dialog-content').innerHTML,/Для уровня вне таблицы 2014/);
 assert.doesNotMatch(preview(),/твой бонус/);
 assert.equal(h.writes.length,0);
});

test('recent health values are bounded, deduplicated and scoped to current game',async()=>{
 const h=harness();for(const n of [2,4,6,8,4]){h.run('hpDialog()');h.get('#hp-value').value=String(n);await h.get('#apply-hp').onclick();}
 h.run('hpDialog()');const html=h.get('#dialog-content').innerHTML;assert.match(html,/data-hp-recent="4".*data-hp-recent="8".*data-hp-recent="6"/);assert.doesNotMatch(html,/data-hp-recent="2"/);
 h.run("SkazStorage.contextKey=()=> 'another';hpDialog()");assert.doesNotMatch(h.get('#dialog-content').innerHTML,/data-hp-recent=/);
});

test('temporary entry replaces rather than adds, can clear, and damage preview includes absorption',async()=>{
 const h=harness();h.run('state.tempHp=5;hpDialog()');h.get('#hp-value').value='12';h.get('#hp-value').oninput();assert.match(h.get('#hp-preview').textContent,/28 → 21 хитов · временные 5 → 0/);await h.get('#apply-hp').onclick();assert.equal(h.state().hp,21);assert.equal(h.state().tempHp,0);await h.get('#undo').onclick();assert.equal(h.state().hp,28);assert.equal(h.state().tempHp,5);
 h.run('hpDialog()');h.get('#hp-temporary').onclick();h.get('#hp-value').value='3';await h.get('#apply-hp').onclick();assert.equal(h.state().tempHp,3);assert.equal(h.state().hp,28);
 h.run('hpDialog()');h.get('#hp-temporary').onclick();h.get('#hp-value').value='0';await h.get('#apply-hp').onclick();assert.equal(h.state().tempHp,0);
});

test('rest rechecks write permission even when the opener still looks available',()=>{
 const h=zeroRestHarness();
 h.get('#rest').getAttribute=()=> 'false';
 h.block();
 h.run("restDialog($('#rest'))");
 h.run('restDialog()');
 assert.ok(!h.get('#dialog').open);
 assert.equal(h.writes.length,0);
});

test('pending rest remains a focus target without opening another dialog',()=>{
 const h=zeroRestHarness();
 const button=h.get('#rest');
 button.getAttribute=name=>name==='aria-disabled'?'true':null;
 h.run("restDialog($('#rest'))");
 assert.ok(!h.get('#dialog').open);
 assert.equal(h.writes.length,0);
 button.getAttribute=()=> 'false';
 h.run("restDialog($('#rest'))");
 assert.equal(h.get('#dialog').open,true);
});

test('health undo resolves only visible controls of the original hero, game and route',()=>{
 for(const id of ['rest','workspace-health']){
  const h=harness({hash:'#play'});
  h.run(`
   page='play';
   let summoned=false;
   SkazPlay.summonActive=()=>summoned;
   const launcher={id:'${id}'};
   const replacement=$('#${id}');
   replacement.getClientRects=()=>[{}];
   workspaceDialogTrigger={trigger:launcher,route:routeVersion,context:SkazStorage.contextKey()};
   $('#dialog').open=true;
   const resolveHealth=healthUndoControl();
   $('#dialog').open=false;
   workspaceDialogTrigger=null;
  `);
  assert.equal(h.run('resolveHealth()===replacement'),true);
  assert.equal(h.run('summoned=true;resolveHealth()'),null);
  assert.equal(h.run('summoned=false;replacement.disabled=true;resolveHealth()'),null);
  assert.equal(h.run('replacement.disabled=false;replacement.getClientRects=()=>[];resolveHealth()'),null);
  assert.equal(h.run('replacement.getClientRects=()=>[{}];resolveHealth()===replacement'),true);
  assert.equal(h.run("SkazStorage.contextKey=()=> 'another';resolveHealth()"),null);
  assert.equal(h.run("SkazStorage.contextKey=()=> 'same';routeVersion++;resolveHealth()"),null);
 }
});

function zeroRestHarness(status='dying'){
 const h=harness();
 h.run('state.hp=0;state.tempHp=4;state.deathSaves='+JSON.stringify({
  status,successes:status==='dying'?1:0,failures:status==='dead'?3:0
 }));
 return h;
}

test('zero HP rest is an explicit exception with an optional single-use agreement, including undo',async()=>{
 for(const profile of [false,true])for(const agreed of [false,true]){
  const h=zeroRestHarness();
  if(profile)h.run('SkazStorage.sheet=()=>({counters:[]})');
  const before=h.state();
  h.click('rest');
  const html=h.get('#dialog-content').innerHTML;
  assert.match(html,/Сейчас 0 хитов/);
  assert.match(html,/хотя бы 1 хит в начале/);
  assert.match(html,/Длительный отдых при 0 хитов/);
  assert.doesNotMatch(html,/checked|required/);
  assert.equal(h.writes.length,0);
  h.get('#rest-agreed').checked=agreed;
  await h.get('#long-rest').onclick();
  const after=h.state();
  assert.equal(h.writes.length,1);
  assert.equal(after.hp,before.maxHp);
  assert.equal(after.tempHp,0);
  assert.deepEqual(after.deathSaves,{successes:0,failures:0,status:'alive'});
  assert.deepEqual(after.journal,before.journal);
  const text=after.notes.at(-1).text;
  assert.match(text,/Начало при 0 хитов/);
  assert.equal(text.includes('Согласовано с мастером'),agreed);
  if(profile)assert.deepEqual(after.slots,before.slots);
  await h.get('#undo').onclick();
  assert.deepEqual(h.state(),before);
 }
});

test('zero HP rest preserves the current sheet on denied and stale actions and never revives a dead actor',async()=>{
 for(const id of ['#long-rest','#rest-heal','#short-rest']){
  for(const stale of [false,true]){
   const h=zeroRestHarness('stable');
   const before=h.state();
   h.click('rest');
   if(stale)h.run('SkazStorage.snapshotKey=()=>"changed"');else h.block();
   await h.get(id).onclick();
   assert.equal(h.get('#dialog').open,true);
   assert.deepEqual(h.state(),before);
   assert.equal(h.writes.length,0);
  }
 }
 const h=zeroRestHarness('dead');
 h.click('rest');
 assert.match(h.get('#dialog-content').innerHTML,/не воскрешает/);
 assert.doesNotMatch(h.get('#dialog-content').innerHTML,/long-rest|rest-heal|short-rest/);
 assert.equal(h.writes.length,0);
});

test('zero HP rest keeps short-rest feat recovery separate from the long-rest exception',async()=>{
 const h=zeroRestHarness();
 h.run('SkazStorage.sheet=()=>({counters:[]});SkazStorage.featShortRestAvailable=()=>true;SkazStorage.hasBoundFeatCounters=()=>true;globalThis.shortCount=0;SkazStorage.shortRestProfile=async()=>shortCount++');
 const before=h.state();
 h.click('rest');
 await h.get('#short-rest').onclick();
 assert.equal(h.run('shortCount'),1);
 assert.deepEqual(h.state(),before);
 assert.equal(h.writes.length,0);
});

test('long rest clears temporary HP and one undo restores that reserve',async()=>{
 const h=harness();h.run('state.tempHp=8');h.click('rest');await h.get('#long-rest').onclick();await new Promise(r=>setImmediate(r));assert.equal(h.state().tempHp,0);assert.equal(h.state().hp,38);await h.get('#undo').onclick();assert.equal(h.state().tempHp,8);assert.equal(h.state().hp,28);
});

test('demo resources describe the same short and long rest effects that the form applies',async()=>{
 const h=harness();
 h.run('state.slots={1:1,2:0,3:0};state.inspiration=1;');
 const html=h.run('resourceControls()');
 assert.equal((html.match(/tracker-recovery">Длительный отдых/g)||[]).length,3);
 assert.match(html,/tracker-recovery">Короткий или длительный отдых/);

 const attributes=new Map();
 h.get('#dialog').setAttribute=(name,value)=>attributes.set(name,value);
 h.click('rest');
 assert.equal(attributes.get('data-reveal-focus-on-resize'),'');
 assert.equal(h.writes.length,0);
 await h.get('#short-rest').onclick();
 await new Promise(resolve=>setImmediate(resolve));
 assert.deepEqual(h.state().slots,{1:1,2:0,3:0});
 assert.equal(h.state().inspiration,4);
 assert.equal(h.state().hp,28);

 h.click('rest');
 await h.get('#long-rest').onclick();
 await new Promise(resolve=>setImmediate(resolve));
 assert.deepEqual(h.state().slots,{1:4,2:3,3:2});
 assert.equal(h.state().hp,38);

 h.run('SkazStorage.sheet=()=>({counters:[{id:"manual-counter",name:"Ручной счётчик",current:1,max:4}]})');
 assert.doesNotMatch(h.run('resourceControls()'),/tracker-recovery/);
});

test('manual-class rest restores health and clears temp HP without inventing counter recovery',async()=>{
 const h=harness(),attributes=new Map();
 h.get('#dialog').setAttribute=(name,value)=>attributes.set(name,value);
 h.run('state.tempHp=9;SkazStorage.sheet=()=>({counters:[{id:"counter-ki",current:1,max:4}]})');
 const before=h.state();
 h.click('rest');
 assert.equal(attributes.get('data-reveal-focus-on-resize'),'');
 assert.equal(h.writes.length,0);
 await h.get('#long-rest').onclick();
 await new Promise(r=>setImmediate(r));
 assert.equal(h.state().hp,38);
 assert.equal(h.state().tempHp,0);
 assert.deepEqual(h.state().slots,before.slots);
 assert.equal(h.state().inspiration,before.inspiration);
});

test('concentration question remains visible independently of toast, is escaped and rejects stale buttons',()=>{
 const h=harness();h.run(`state.concentration='<Bless>';state.concentrationChecks=[{id:'damage-question',spell:'<Bless>',damage:8,dc:10}];`);
 const pending=h.run('quickPanel()');
 assert.match(pending,/Проверка концентрации<\/span> <span class="concentration-difficulty">СЛ 10/);
 assert.match(pending,/concentration-pending/);
 assert.ok(pending.indexOf('concentration-question')<pending.indexOf('quick-resources'));
 const normal=h.run('state.concentrationChecks=[];quickPanel()');
 assert.doesNotMatch(normal,/concentration-question|concentration-pending/);
 assert.match(normal,/<details class="quick-tools">[\s\S]*class="quick-concentration-row [^"]*"[\s\S]*<\/details>/);
 h.run("state.concentrationChecks=[{id:'damage-question',spell:'<Bless>',damage:8,dc:10}]");
 h.run(`var answered=0;SkazStorage.resourceDelta=()=>{answered++;throw Error('unexpected')};answerConcentration('fail','damage-question','stale')`);assert.equal(h.run('answered'),0);
 h.run('state.concentration=null');assert.equal(h.run('concentrationQuestion()'),'');
});
test('a continuing concentration check receives the latest snapshot and a different check needs new controls',()=>{
 const h=harness();
 h.run(`const createConcentrationRow=(check,snapshot)=>{
  const button={dataset:{concentration:'Bless',snapshot}};
  const answers=['pass','fail'].map(concentrationAnswer=>({dataset:{concentrationAnswer,checkId:check,snapshot}}));
  return {className:'quick-concentration-row concentration-pending',button,answers,
   querySelector:selector=>selector==='#quick-end-concentration'?button:null,
   querySelectorAll:()=>answers};
 };
 SkazUI.patchButton=(button,next)=>{button.dataset.snapshot=next.dataset.snapshot;};
 const continuing=createConcentrationRow('first','before');
 const currentAnswer=continuing.answers[0];
 const sameCheck=patchQuickConcentration(continuing,createConcentrationRow('first','after'));
 const newCheck=patchQuickConcentration(continuing,createConcentrationRow('second','next'));
 `);
 assert.equal(h.run('sameCheck'),true);
 assert.equal(h.run('continuing.answers[0]===currentAnswer'),true);
 assert.equal(h.run('continuing.button.dataset.snapshot'),'after');
 assert.equal(h.run('currentAnswer.dataset.snapshot'),'after');
 assert.equal(h.run('newCheck'),false);
 assert.equal(h.run('continuing.answers[1].dataset.snapshot'),'after');
});
test('answering one of two concentration checks keeps a compact result through undo',async()=>{
 const h=harness({hash:'#play'});
 h.run(`
  state.concentration='Bless';
  state.concentrationChecks=['first','second'].map(id=>({id,spell:'Bless',damage:8,dc:10}));
  let generation=0;
  SkazStorage.resourceGeneration=()=>generation;
  SkazStorage.resourceDelta=(resource,delta)=>{
   const command={...resource,checksBefore:state.concentrationChecks};
   const result=SkazHealth.project(15,20,0,command,delta);
   state.concentrationChecks=result.concentrationChecks;
   return {resource:command,before:15,maximum:20,mutationId:'check-'+(++generation)};
  };
  answerConcentration('pass','first',SkazStorage.snapshotKey());
 `);
 await new Promise(r=>setImmediate(r));
 const notice=h.get('#toast');
 assert.deepEqual(h.state().concentrationChecks.map(check=>check.id),['second']);
 assert.equal(notice.dataset.checkReceipt,'true');
 assert.equal(notice.dataset.position,'top');
 assert.match(notice.innerHTML,/Концентрация сохранена/);
 assert.match(notice.innerHTML,/Пройдена/);
 await h.get('#undo').onclick();
 await new Promise(r=>setImmediate(r));
 assert.deepEqual(h.state().concentrationChecks.map(check=>check.id),['first','second']);
 assert.equal(notice.dataset.checkReceipt,'true');
 assert.match(notice.innerHTML,/undo-short/);
 h.run("toast('Обычное сообщение')");
 assert.equal(notice.dataset.checkReceipt,'');
 assert.equal(notice.dataset.position,'default');
});

test('manual concentration end clears pending questions and its one undo restores them',async()=>{
 const h=harness();h.run(`state.concentration='Bless';state.concentrationChecks=[{id:'damage-question',spell:'Bless',damage:8,dc:10}];endConcentration('Bless',SkazStorage.snapshotKey());`);await new Promise(r=>setImmediate(r));
 assert.equal(h.state().concentration,null);assert.deepEqual(h.state().concentrationChecks,[]);
 await h.get('#undo').onclick();await new Promise(r=>setImmediate(r));assert.equal(h.state().concentration,'Bless');assert.equal(h.state().concentrationChecks.length,1);
});

test('the health button at zero opens death saves and allows healing a living character',()=>{
 const h=harness();
 h.run("state.hp=0;state.deathSaves={successes:1,failures:2,status:'dying'}");
 const attributes=new Map();
 h.get('#dialog').setAttribute=(name,value)=>attributes.set(name,value);
 assert.match(h.run('hero()'),/class="play-condition-effect">Без сознания/);
 h.click('workspace-health');
 const saves=h.get('#dialog-content').innerHTML;
 assert.match(saves,/Без сознания/);
 assert.match(saves,/Успехи: 1\/3 · Провалы: 2\/3/);
 assert.match(saves,/Натуральная 20/);
 assert.match(saves,/Критический урон/);
 assert.match(saves,/id="death-heal" >Лечение/);
 assert.equal(attributes.get('data-reveal-focus-on-resize'),'');
 h.get('#death-heal').onclick();
 assert.match(h.get("#dialog-content").innerHTML,/<h2 id="hp-title">Восстановить хиты/);
 h.run("state.deathSaves={successes:0,failures:0,status:'stable'}");
 assert.match(h.run("hero()"),/class="play-condition-effect">Стабилизирован · без сознания/);
 h.run("state.deathSaves={successes:0,failures:3,status:'dead'}");
 assert.match(h.run("hero()"),/class="play-condition-effect">Погиб/);
 h.click('workspace-health');
 assert.match(h.get("#dialog-content").innerHTML,/id="death-heal" disabled/);
 h.run('hpDialog(true)');
 assert.match(h.get('#toast').innerHTML,/не воскрешает/);
});

test('conditions form preserves manual resources and renders explicit condition chips',async()=>{
 const h=harness(),before=h.state(),attributes=new Map();
 h.get('#dialog').setAttribute=(name,value)=>attributes.set(name,value);
 h.run("document.querySelectorAll=selector=>selector==='#conditions-form input:checked'?[{value:'poisoned'},{value:'prone'}]:[]");
 h.click('quick-conditions');
 assert.equal(attributes.get('data-reveal-focus-on-resize'),'');
 assert.equal(h.writes.length,0);
 h.get('#condition-exhaustion').value='2';
 await h.get('#conditions-form').onsubmit({preventDefault(){}});
 await new Promise(r=>setImmediate(r));
 assert.equal(h.writes.length,1);assert.deepEqual(h.state().conditions,{active:['poisoned','prone'],exhaustion:2});assert.equal(h.state().hp,before.hp);assert.deepEqual(h.state().slots,before.slots);assert.equal(h.state().concentration,before.concentration);
 await h.get('#undo').onclick();assert.deepEqual(h.state().conditions,{active:[],exhaustion:0});assert.equal(h.state().hp,before.hp);
 assert.equal(h.run('conditionChips()'),'');assert.match(h.get('#dialog-content').innerHTML,/не применяются автоматически/);
});

test('conditions form cannot submit across revision changes or after write permission disappears',async()=>{
 const h=harness();h.click('quick-conditions');h.get('#condition-exhaustion').value='2';h.run("SkazStorage.snapshotKey=()=> 'changed'");await h.get('#conditions-form').onsubmit({preventDefault(){}});assert.equal(h.writes.length,0);assert.match(h.get('#conditions-error').textContent,/Игра изменилась/);assert.equal(h.get('#condition-exhaustion').value,'2');
 const blocked=harness();blocked.click('quick-conditions');blocked.block();await blocked.get('#conditions-form').onsubmit({preventDefault(){}});assert.equal(blocked.writes.length,0);
});


test('the health button announces temporary HP separately from ordinary health',()=>{
 const h=harness();
 h.run('state.hp=12;state.maxHp=30;state.tempHp=7');
 const html=h.run('hero()');
 assert.match(html,/aria-label="Хиты: 12 из 30, временные хиты: 7\. Изменить хиты"/);
 assert.match(html,/\+7<span class="play-temp-label"> временных<\/span>/);
 assert.match(html,/class="play-temp-shield ui-inline-icon" data-ui-icon="shield" aria-hidden="true"/);
 h.run('state.tempHp=0');
 assert.doesNotMatch(h.run('hero()'),/play-temp-shield|play-temp-label/);
 assert.match(h.run("hero()"),/aria-label="Хиты: 12 из 30\. Изменить хиты"/);
});

test('the shared actor band flags low positive health only at the established threshold',()=>{
 const h=harness();
 h.run('state.hp=11;state.maxHp=40');
 assert.doesNotMatch(h.run('hero()'),/Тяжело ранен/);
 h.run('state.hp=10');
 assert.match(h.run("hero()"),/class="play-condition-effect">Тяжело ранен/);
});

test('summon scroll space tracks the floating check and clears when it disappears',()=>{
 const h=harness({hash:'#play'});
 h.run(`
  const space=new Map();
  $('.play-screen[data-play-summon-id]').style={
   setProperty:(name,value)=>space.set(name,value),
   removeProperty:name=>space.delete(name)
  };
  let checkHeight=90.5;
  const query=document.querySelector;
  document.querySelector=selector=>selector==='#workspace-concentration-check .concentration-question'
   ?checkHeight?{getBoundingClientRect:()=>({height:checkHeight})}:null
   :query(selector);
  syncCheckClearance();
 `);
 const gap="space.get('--summon-check-height')";
 assert.equal(h.run(gap),'91px');
 assert.equal(h.run('checkHeight=204;syncCheckClearance();'+gap),'204px');
 assert.equal(h.run('checkHeight=0;syncCheckClearance();'+gap),undefined);
});

test('the concentration check still belongs to the hero while a summon is selected',()=>{
 const h=harness({hash:'#play'});
 h.run(`state.concentration='Свет';
  state.concentrationChecks=[{id:'shield',spell:'Свет',damage:22,dc:11}];
  let summoned=true;
  SkazPlay.summonActive=()=>summoned;`);
 const prompt=h.run('concentrationQuestion()');
 assert.match(prompt,/aria-label="Концентрация героя · СЛ 11 · Урон 22"/);
 assert.match(prompt,/<span>Концентрация героя<\/span>/);
 assert.match(prompt,/data-concentration-answer="pass" data-check-id="shield"/);
 assert.match(h.run("page='map';concentrationQuestion()"),/Проверка концентрации/);
 assert.match(h.run("page='play';summoned=false;concentrationQuestion()"),/Проверка концентрации/);
});

test('a pending concentration check remains actionable on Map without the resource panel',()=>{
 const h=harness({hash:'#play'});
 h.run("globalThis.SkazMap={view:()=>'<section>Места кампании</section>'};state.concentration='Свет';state.concentrationChecks=[{id:'check-1',spell:'Свет',damage:8,dc:10}];render()");
 const floating=h.get('#workspace-concentration-check');
 assert.equal(floating.innerHTML,'');
 assert.match(h.get("#quick-state").innerHTML,/data-check-id="check-1"/);
 h.run("go('map')");
 assert.equal(h.get('#quick-state').hidden,true);
 assert.match(floating.innerHTML,/Проверка концентрации/);
 assert.match(floating.innerHTML,/data-concentration-answer="pass" data-check-id="check-1"/);
 h.run("go('play')");
 assert.equal(floating.innerHTML,'');
 assert.match(h.get("#quick-state").innerHTML,/data-check-id="check-1"/);
});

test('actor focus folds only an obstructing check that cannot be cleared by scrolling',()=>{
 const h=harness({hash:'#play'});
 const result=h.run(`(()=>{
  const shifts=[];
  window.innerHeight=320;
  window.scrollY=160;
  window.scrollBy=options=>shifts.push(options.top);
  let top=80,hasSummons=true;
  const target={
   closest:s=>s==='.play-actor-tools, .play-screen[data-play-summon-id]'&&hasSummons?target:null,
   getBoundingClientRect:()=>({left:100,right:280,top,bottom:top+44,height:44})
  };
  const button={closest:()=>panel,textContent:'СЛ 11',getClientRects:()=>[{}],setAttribute(k,v){this[k]=v}};
  const panel={dataset:{checkId:'hero'},querySelector:()=>button,folded:false,
   hasAttribute(){return this.folded},toggleAttribute(k,v){this.folded=v},
   getBoundingClientRect:()=>({left:60,right:520,top:2,bottom:panel.folded?48:116})};
  document.querySelector=s=>s==='.concentration-question'?panel:null;
  document.activeElement=target;
  revealBelowCheck(target);
  const expanded=!panel.folded;
  window.scrollY=0;hasSummons=false;
  revealBelowCheck(target);
  const unchanged=!panel.folded;
  hasSummons=true;document.activeElement=button;
  revealBelowCheck(target);
  const moved=!panel.folded;
  document.activeElement=target;
  revealBelowCheck(target);
  return JSON.stringify([expanded,unchanged,moved,shifts,button['aria-expanded'],foldedConcentration.id]);
 })()`);
 assert.deepEqual(JSON.parse(result),[true,true,true,[-40,-40],'false','hero']);
});

test('a folded check follows the same game and check only while the compact button is available',()=>{
 const h=harness();
 h.run(`
  let game='one',visible=true;
  SkazStorage.contextKey=()=>game;
  function makeButton(id){
   const question={dataset:{checkId:id},hasAttribute(){return this.folded},toggleAttribute(name,value){this.folded=value}};
   return {closest:()=>question,textContent:'СЛ 10',getClientRects:()=>visible?[{}]:[],setAttribute(key,value){this[key]=value}};
  }
  let button=makeButton('a');
  const host={querySelector:()=>button};
  setConcentrationFold(button,true);
  button=makeButton('a');
  restoreConcentrationFold(host);
 `);
 assert.equal(h.run("button['aria-expanded']"),'false');
 assert.match(h.run('button.title'),/Развернуть.*СЛ 10/);
 h.run("game='two';restoreConcentrationFold(host)");
 assert.equal(h.run("button['aria-expanded']"),'true');
 h.run("game='one';restoreConcentrationFold(host)");
 assert.equal(h.run("button['aria-expanded']"),'true');
 h.run("setConcentrationFold(button,true);button=makeButton('b');restoreConcentrationFold(host)");
 assert.equal(h.run('foldedConcentration'),null);
 h.run("setConcentrationFold(button,true);visible=false;restoreConcentrationFold(host)");
 assert.equal(h.run("button['aria-expanded']"),'true');
 h.run("visible=true;setConcentrationFold(button,true);button=null;restoreConcentrationFold(host)");
 assert.equal(h.run('foldedConcentration'),null);
});

test('concentration focus preserves an unanswered control and moves safely after the check changes',()=>{
 const h=harness();
 h.run(`
  const focused=[];
  const answer=(value)=>({dataset:{concentrationAnswer:value},focus(){focused.push(value);}});
  const pass=answer('pass');
  const copy={focus(){focused.push('next question');}};
  const question={dataset:{checkId:'check-1'},querySelector:()=>copy,querySelectorAll:()=>[pass]};
  const host={querySelector:()=>question};
  const source={...answer('pass'),closest:()=>question};
  revealQuickControl=()=>{};
  revealBelowFixedCrest=()=>{};
  document.activeElement=source;
  const previous=concentrationFocus();
  document.activeElement=document.body;
  restoreConcentrationFocus(previous,host);
  question.dataset.checkId='check-2';
  restoreConcentrationFocus(previous,host);
  document.activeElement={id:'unrelated'};
  restoreConcentrationFocus(previous,host);
 `);
 assert.equal(h.run('JSON.stringify(focused)'),JSON.stringify(['pass','next question']));
});

test('a summon switch keeps the direct sheet bookmark without enabling other routes or drafts',()=>{
 const h=harness({hash:'#play'});
 const result=h.run(`(()=>{
  const draft={},saved={id:'goals',draft,from:'play',context:'first',sheet:{test:true}};
  const restored=[];
  sheetDraftReturn=saved;
  page='play';
  routeVersion++;
  const nav={};
  if(sheetDraftOnReturn(nav,'hero')!==saved||sheetDraftOnReturn(null,'hero')||sheetDraftOnReturn(nav,'inventory'))return false;
  page='spells';
  if(sheetDraftOnReturn(nav,'hero'))return false;
  page='hero';
  restoreSheetReturn=sheet=>restored.push(sheet);
  biographyDrafts.set('goals',draft);
  SkazStorage.contextKey=()=>'other';
  resumeSheetDraft(saved);
  SkazStorage.contextKey=()=>'first';
  biographyDrafts.set('goals',{});
  resumeSheetDraft(saved);
  biographyDrafts.set('goals',draft);
  resumeSheetDraft(saved);
  return restored.length===1&&restored[0]===saved.sheet;
 })()`);
 assert.equal(result,true);
});

test('closing the last check restores only the same sheet draft without scrolling',()=>{
 const h=harness({hash:'#hero'});
 h.run(`
  const focused=[];
  const jump=document.getElementById('hero-jump-goals');
  jump.focus=opts=>focused.push(opts.preventScroll?'goals':'scroll');
  revealHeroSectionButton=button=>focused.push(button===jump?'reveal':'wrong');
  revealQuickControl=()=>{};
  revealBelowFixedCrest=()=>{};
  const edit=sheetEdit={};
  const draft={};
  resumeSheetDraft=saved=>focused.push(saved===draft?'draft':'wrong');
  const previous={checkId:'check-1',answer:'pass',section:{edit,id:'goals',draft}};
  const host={querySelector:()=>null};
  document.activeElement=document.body;
  restoreConcentrationFocus(previous,host);
  sheetEdit={};
  restoreConcentrationFocus(previous,host);
 `);
 assert.equal(h.run('JSON.stringify(focused)'),JSON.stringify(['draft','goals','reveal']));
});

test('a newly displayed concentration check only takes focus from covered health controls',()=>{
 const h=harness();
 const result=h.run(`(()=>{
  const calls=[];
  const health={id:'workspace-health',getBoundingClientRect:()=>({left:20,right:60,top:50,bottom:90})};
  const copy={focus:()=>calls.push('question')};
  const question={querySelector:()=>copy,contains:element=>element===copy};
  const host={querySelector:()=>question};
  revealQuickControl=()=>{};
  document.activeElement=health;
  document.elementFromPoint=()=>health;
  focusConcentrationCoveringHealth(host);
  document.elementFromPoint=()=>copy;
  focusConcentrationCoveringHealth(host);
  document.activeElement={id:'other'};
  focusConcentrationCoveringHealth(host);
  return calls;
 })()`);
 assert.deepEqual([...result],['question']);
});

test('compact character toolbar names the shared development and features action at level 20',()=>{
 const h=harness();
 h.run("SkazStorage.sheet=()=>({level:20,counters:[]});SkazStorage.advancementScope=()=>({characterId:'hero'});render();");
 const actions=h.run("heroView().actions");
 assert.match(actions,/aria-label="Развитие и умения" title="Развитие и умения"/);
 assert.match(actions,/data-ui-icon="library" aria-hidden="true"/);
 assert.match(actions,/>Развитие и умения<\/span>/);
 assert.doesNotMatch(actions,/Повысить уровень|arrow-up/);
});

test('profile entered during a resource save shows the advance control disabled until a write scope is available',()=>{
 const h=harness();
 h.run("SkazStorage.advancementScope=()=>null;SkazStorage.advancementAvailable=()=>true;render();");
 assert.match(h.get('#main').innerHTML,/<button id="advance-class" disabled aria-label="Повысить уровень"/);
 h.run("SkazStorage.advancementScope=()=>({characterId:'hero'});render();");
 assert.match(h.get('#main').innerHTML,/<button id="advance-class" aria-label="Повысить уровень" title="Повысить уровень">.*?data-ui-icon="arrow-up".*?>Повысить уровень<\/span><\/button>/);
 h.run("SkazStorage.advancementScope=()=>null;SkazStorage.advancementAvailable=()=>false;render();");
 assert.doesNotMatch(h.get('#main').innerHTML,/id="advance-class"/);
});


test('quick note retains input on storage failure and uses the current revision within the original game', () => {
 const h=harness();
 h.run(`let failure=true, noteCommand;
  SkazStorage.canResource=()=>true;
  SkazStorage.resourceDelta=(resource,delta,key)=>{
   if(failure)throw Error('Очередь заполнена');
   noteCommand={resource,delta,key};
  };
  quickNote();`);
 h.get('#quick-note-body').value='Не потерять текст';
 const submit=h.get('#quick-note-save').onclick;
 submit();
 assert.equal(h.get('#dialog').open,true);
 assert.equal(h.get('#quick-note-body').value,'Не потерять текст');
 h.run("failure=false;SkazStorage.snapshotKey=()=> 'same:new-revision'");
 submit();
 submit();
 assert.equal(h.get('#dialog').open,false);
 assert.equal(h.writes.length,0);
 assert.equal(h.run('noteCommand.resource.text'),'Не потерять текст');
 assert.equal(h.run('noteCommand.delta'),1);
 assert.equal(h.run('noteCommand.key'),'same:new-revision');
});

test('quick note cannot be sent if another game opens or resource writes are denied', () => {
 for (const transition of ["SkazStorage.contextKey=()=> 'another game'",'SkazStorage.canResource=()=>false']) {
  const h=harness();
  h.run("let noteWrites=0;SkazStorage.canResource=()=>true;SkazStorage.resourceDelta=()=>noteWrites++;quickNote()");
  h.get('#quick-note-body').value='Черновик прежней игры';
  h.run(transition);
  h.get('#quick-note-save').onclick();
  assert.equal(h.run('noteWrites'),0);
  assert.equal(h.get('#dialog').open,true);
  assert.equal(h.get('#quick-note-body').value,'Черновик прежней игры');
 }
});

test('comparison switches at the available text height without treating zoom as a keyboard',()=>{
 const result=harness({hash:'#hero'}).run(`(()=>{
  const blocks=$('#main .hero-biography');
  const toolbar=$('#main .hero-toolbar');
  let compact=false;
  blocks.querySelector=selector=>selector==='.hero-comparison p'?{}:null;
  blocks.style={removeProperty(){}};
  blocks.classList.toggle=(name,value)=>{if(name==='compact-comparisons')compact=value};
  toolbar.style={removeProperty(){}};
  $('#toast').style={removeProperty(){}};
  $('#sync-status').style={removeProperty(){}};
  toolbar.getBoundingClientRect=()=>({height:80});
  getComputedStyle=el=>el===toolbar?{top:'12px'}:{lineHeight:'24px'};
  window.innerHeight=640;
  workspaceVerticalBounds=()=>({top:0,bottom:window.visualViewport.height});
  const probe=(height,scale=1)=>{
   window.visualViewport={height,scale};
   syncHeroKeyboardSpace();
   return compact;
  };
  return [probe(208),probe(207),probe(640),probe(150,2)].join(',');
 })()`);
 assert.equal(result,'false,true,false,false');
});

test('only an open biography editor reserves the lost keyboard height, never zoom or another tab',()=>{
 const h=harness();
 const result=h.run(`
  page='hero';
  const blocks=$('#main .hero-biography');
  const toolbar=$('#main .hero-toolbar');
  toolbar.style={setProperty(k,v){this[k]=v},removeProperty(k){delete this[k]}};
  const notice=$('#toast');
  notice.style={...toolbar.style};
  const crest=$('#sync-status');
  crest.style={...toolbar.style};
  let editing=true;
  blocks.querySelector=s=>s==='textarea'&&editing;
  blocks.style={removeProperty(name){if(name==='padding-block-end')delete this.paddingBlockEnd;}};
  window.innerHeight=568;
  window.visualViewport={scale:1,height:312,offsetTop:43.5};
  let gutter=false;
  blocks.classList.toggle=(key,on)=>{if(key==='has-sheet-keyboard')gutter=on;};
  const probe=()=>{
   syncHeroKeyboardSpace();
   if(toolbar.style['--hero-viewport-top']!==crest.style['--hero-viewport-top'])throw Error('crest and toolbar disagree');
   if(toolbar.style['--hero-viewport-top']!==notice.style['--hero-viewport-top'])throw Error('number error and toolbar disagree');
   if(gutter!==!!blocks.style.paddingBlockEnd)throw Error('keyboard gutter and keyboard inset disagree');
   return blocks.style.paddingBlockEnd??null;
  };
  const values=[probe()];
  if(toolbar.style['--hero-viewport-top']!=='44px')throw Error('missing sticky offset');
  window.visualViewport.height=520;
  if(probe()!==null||toolbar.style['--hero-viewport-top']!=='44px')throw Error('small pan needs an offset without keyboard padding');
  window.visualViewport.offsetTop=0;probe();
  if(toolbar.style['--hero-viewport-top'])throw Error('stale pan');
  Object.assign(window.visualViewport,{height:312,offsetTop:43.5});
  window.visualViewport.scale=1.5;values.push(probe());
  if(toolbar.style['--hero-viewport-top'])throw Error('offset during zoom');
  window.visualViewport.scale=1;values.push(probe());
  editing=false;values.push(probe());
  editing=true;page='library';values.push(probe());
  page='hero';window.visualViewport.height=568;values.push(probe());
  JSON.stringify(values);
 `);
 assert.deepEqual(JSON.parse(result),['256px',null,'256px',null,null,null]);
});

test('text entered during biography save stays editable and needs a separate save',async()=>{
 const h=harness();
 const result=await h.run(`(async()=>{
  let accept;
  const calls=[];
  const button={dataset:{biographyField:'goals',biographyAction:'save'},parentElement:{querySelectorAll:()=>[]}};
  SkazStorage.biography=()=>({goals:calls.length?'Маяк':''});
  SkazStorage.saveBiography=async(id,value)=>{
   calls.push([id,value]);
   if(calls.length===1)await new Promise(r=>accept=r);
  };
  biographyForScope();
  const draft={base:'',value:' Маяк ',saving:false};
  biographyDrafts.set('goals',draft);
  const pending=biographyAction(button);
  draft.value='Маяк на острове';
  await biographyAction(button);
  accept();
  await pending;
  const waiting={...biographyDrafts.get('goals')};
  const form=biographySection('goals','Цели');
  await biographyAction(button);
  return JSON.stringify({waiting,form,calls,open:biographyDrafts.has('goals')});
 })()`);
 const {waiting,form,calls,open}=JSON.parse(result);
 assert.deepEqual(waiting,{base:'Маяк',value:'Маяк на острове',saving:false,unsent:true});
 assert.match(form,/Маяк на острове/);
 assert.match(form,/Есть новые правки/);
 assert.deepEqual(calls,[['goals',' Маяк '],['goals','Маяк на острове']]);
 assert.equal(open,false);
});

test('reading anchors prefer a visible editor, then a heading or the passage filling the gap',()=>{
 const h=harness({hash:'#hero'});
 const result=h.run(`(()=>{
  getComputedStyle=()=>({position:'static'});
  window.innerHeight=600;
  $('.bottomnav').getBoundingClientRect=()=>({top:535,height:65});
  const block=(id,top,bottom,editor=false)=>{
   const input=editor&&{getBoundingClientRect:()=>({top,bottom})};
   return {id,getBoundingClientRect:()=>({top,bottom}),querySelector:selector=>selector==='textarea'?input:id==='reading'&&selector==='.hero-biography-value'?{}:null};
  };
  const last=block('last',500,750,true);
  const preferred=last.querySelector('textarea');
  preferred.getBoundingClientRect=()=>({top:535,bottom:690});
  const choose=(...blocks)=>visibleBiographyAnchor({
   querySelector:()=>block('toolbar',0,100),querySelectorAll:()=>blocks
  },preferred)?.id;
  const text=block('long',-400,550);
  const start=block('start',180,330);
  const partial=block('partial',-80,164);
  const editor=block('editor',350,500,true);
  const comparison=block('comparison',-650,800,true);
  comparison.querySelector=selector=>selector==='textarea'?{getBoundingClientRect:()=>({top:-540,bottom:-200})}
   :selector==='blockquote.hero-biography-value'?{getBoundingClientRect:()=>({top:-160,bottom:730})}:null;
  return JSON.stringify([
   choose(comparison),choose(comparison,editor),
   choose(text,block('hidden',550,800,true)),
   choose(partial,start),
   choose(block('reading',-250,390),block('next',406,510)),
   choose(partial,start,editor),
   choose(editor,last),
   choose(last),
   choose(block('above',0,100,true),block('below',535,700))
  ]);
 })()`);
 assert.deepEqual(JSON.parse(result),['comparison','editor','long','start','reading','editor','editor',null,null]);
});

test('a remote biography change offers comparison before any replacement is armed',()=>{
 const h=harness({hash:'#hero'});
 const views=JSON.parse(h.run(`(()=>{
  let current='Исходная';
  SkazStorage.can=()=>true;
  SkazStorage.biography=()=>({goals:current});
  biographyForScope();
  biographyDrafts.set('goals',{base:current,value:'Черновик'});
  const draw=()=>biographySection('goals','Цели');
  const initial=draw();
  current='';
  const cleared=draw();
  current='Исходная';
  return JSON.stringify([initial,cleared,draw()]);
 })()`));
 assert.match(views[0],/Сохранить: Цели/);
 assert.match(views[1],/Сравнить версии: Цели/);
 assert.doesNotMatch(views[1],/hero-bio-overwrite|Сохранить: Цели/);
 assert.equal(views[2],views[0]);
});

test('sheet comparison choices clear the keyboard with their entire focus outline',()=>{
 const h=harness({hash:'#hero'});
 const margins=h.run(`(()=>{
  getComputedStyle=el=>({outlineWidth:el.width,outlineOffset:'2px'});
  const margin=(width,inside)=>workspaceFocusMargin({width,matches:s=>inside&&s==='.hero-comparison :is(button,summary)'});
  return [margin('3px',true),margin('1px',true),margin('3px',false)].join(',');
 })()`);
 assert.equal(margins,'5,4,4');
});

test('a level updates only unedited numbers while keeping real conflicts and incomplete input',()=>{
 const h=harness({hash:'#hero'});
 const rows=h.run(`(()=>{
  SkazStorage.statsFields=[['con'],['int'],['wis'],['initiative']];
  const previous={abilities:{con:14,int:12,wis:10},initiative:2};
  const current={abilities:{con:15,int:13,wis:10},initiative:2};
  const make=()=>({base:previous,values:{con:'14',int:'12',wis:'15',initiative:'-1'}});
  const result=[];
  for(const raw of ['12','13','17','','-']){
   const edit=make();
   edit.values.int=raw;
   applyLevelToSheetDraft(edit,previous,current);
   result.push([edit.values.con,edit.values.int,edit.values.wis,edit.values.initiative,edit.base.abilities.int,sameSheetStats(edit.base,current)]);
  }
  return JSON.stringify([result,previous.abilities,current.abilities]);
 })()`);
 assert.deepEqual(JSON.parse(rows),[[
  ['15','13','15','-1',13,true],
  ['15','13','15','-1',13,true],
  ['15','17','15','-1',12,false],
  ['15','','15','-1',12,false],
  ['15','-','15','-1',12,false],
 ],{con:14,int:12,wis:10},{con:15,int:13,wis:10}]);
});

test('finishing a number after a level accepts only an exact match against the original result',()=>{
 const h=harness({hash:'#hero'});
 const rows=h.run(`(()=>{
  SkazStorage.statsFields=[['con'],['int'],['wis']];
  const previous={abilities:{con:14,int:12,wis:10}};
  const current={abilities:{con:15,int:13,wis:10}};
  const results=[];
  for(const mode of ['same','manual','changed','review','agreement','other-base','partial']){
   const edit={base:previous,values:{con:'14',int:'',wis:'15'}};
   applyLevelToSheetDraft(edit,previous,current);
   edit.values.int=mode==='manual'?'17':mode==='partial'?'-':'13';
   const incoming=structuredClone(current);
   if(mode==='changed')incoming.abilities.wis=12;
   if(mode==='agreement')incoming.ruleAcknowledgements=[{key:'ability:int'}];
   if(mode==='review')edit.reviewChoices=new Map([['ability:int',{}]]);
   if(mode==='other-base')edit.base=structuredClone(edit.base);
   acceptMatchingLevelInput(edit,incoming);
   results.push([edit.base.abilities.int,edit.values.int,edit.values.wis]);
  }
  return JSON.stringify(results);
 })()`);
 assert.deepEqual(JSON.parse(rows),[[13,'13','15'],[12,'17','15'],[12,'13','15'],[12,'13','15'],[12,'13','15'],[12,'13','15'],[12,'-','15']]);
});

test('a level never rebases a pending sheet, an older draft or a changed agreement',()=>{
 const h=harness({hash:'#hero'});
 const unchanged=h.run(`(()=>{
  SkazStorage.statsFields=[['con'],['int']];
  const previous={abilities:{con:14,int:12}};
  const current={abilities:{con:15,int:13}};
  const note={ruleAcknowledgements:[{key:'ability:int',note:'Мастер'}]};
  return [{pending:true},{unconfirmedStats:previous},{confirmInitialStats:true},
   {reviewChoices:new Map([['ability:int',{}]])},{base:{abilities:{con:14,int:9}}},
   {base:{...previous,...note}},{}].every((extra,i)=>{
    const edit={base:previous,values:{con:'14',int:'12'},...extra};
    const base=edit.base;
    applyLevelToSheetDraft(edit,previous,i===6?{...current,...note}:current);
    return edit.base===base&&edit.values.con==='14'&&edit.values.int==='12';
   });
 })()`);
 assert.equal(unchanged,true);
});

test('a lost sheet reply only advances the base for identical stats including agreements',()=>{
 const h=harness({hash:'#hero'});
 const result=h.run(`(()=>{
  let ready=false;
  canEditBlocks=()=>ready;
  const submitted={initiative:14,ruleAcknowledgements:[{note:'Стол'}]};
  const make=()=>({base:{initiative:2},values:{initiative:'-1'},unconfirmedStats:submitted});
  const own=make(),other=make(),agreement=make();
  reconcileSheetStats(own,own.base);
  const waiting=own.unconfirmedStats===submitted;
  ready=true;
  reconcileSheetStats(own,{...submitted});
  reconcileSheetStats(other,{...submitted,initiative:15});
  reconcileSheetStats(agreement,{...submitted,ruleAcknowledgements:[]});
  // A later matching snapshot cannot erase a genuine intervening conflict.
  reconcileSheetStats(other,submitted);
  return [waiting,own.base.initiative,own.values.initiative,other.base.initiative,agreement.base.initiative].join(',');
 })()`);
 assert.equal(result,'true,14,-1,2,2');
});

test('a lost biography reply only rebases on the actual submitted text',async()=>{
 for(const same of [true,false]){
  const h=harness({hash:'#hero'});
  const data=await h.run(`(async()=>{
   let ready=true,current='',calls=0;
   const button={dataset:{biographyField:'goals',biographyAction:'save'},parentElement:{querySelectorAll:()=>[]}};
   SkazStorage.can=()=>ready;
   SkazStorage.biography=()=>({goals:current});
   biographyForScope();
   const draft={base:'',value:' Маяк ',saving:false};
   biographyDrafts.set('goals',draft);
   SkazStorage.saveBiography=async()=>{
    if(++calls!==1)return;
    ready=false;
    draft.value='Маяк на острове';
    throw Object.assign(new Error('Нет связи'),{unconfirmedBiography:true});
   };
   await biographyAction(button);
   const waiting=draft.unconfirmed;
   current=${same}?'Маяк':'Лодка';
   ready=true;
   biographySection('goals','Цели');
   await biographyAction(button);
   return JSON.stringify({waiting,calls,form:biographySection('goals','Цели')});
  })()`);
  const {waiting,calls,form}=JSON.parse(data);
  assert.equal(waiting,'Маяк');
  assert.equal(calls,same?2:1);
  if(same)assert.doesNotMatch(form,/textarea|overwrite/);
  else{
   assert.match(form,/hero-bio-save-goals/);
   assert.match(form,/aria-label="Сохранённая версия" id="hero-compare-goals"[^]*В игре[^]*<blockquote[^]*Лодка[^]*hero-bio-overwrite-goals/);
   assert.match(form,/Лодка/);
   assert.match(form,/Маяк на острове/);
  }
 }
});

test('draft follows the end only when the caret and the reader were there before reflow',()=>{
 const h=harness();
 const offsets=h.run(`
  globalThis.getComputedStyle=()=>({lineHeight:'21px'});
  function resize(scrollTop,selectionStart,selectionDirection){
   const input={value:'В пути',selectionStart,selectionEnd:6,selectionDirection,
    scrollHeight:300,clientHeight:100,scrollTop};
   const next={scrollHeight:500,clientHeight:100,setSelectionRange(){}};
   applyBiographyCursor(next,biographyCursor(input));
   return next.scrollTop;
  }
  JSON.stringify([resize(188,6,'forward'),resize(0,6,'forward'),resize(188,1,'backward'),resize(100,6,'forward')])
 `);
 assert.deepEqual(JSON.parse(offsets),[388,0,188,100]);
});

test('conflict focus restores the draft selection only when retaining the same text',async()=>{
 const h=harness({hash:'#hero'});
 const result=await h.run(`(async()=>{
  biographyForScope();
  sheetEdit={};
  SkazStorage.biography=()=>({goals:'Море'});
  async function choose(action){
   const draft={value:'Остров',conflict:'Море',unsent:true,cursor:{
    selectionStart:5,selectionEnd:6,selectionDirection:'backward',scrollTop:635,endGap:13}};
   biographyDrafts.set('goals',draft);
   const field={scrollHeight:812,clientHeight:164,
    focus(){this.scrollTop=636},setSelectionRange(...range){this.range=range}};
   document.getElementById=id=>id==='hero-bio-input-goals'?field:null;
   await biographyAction({dataset:{biographyAction:action,biographyField:'goals'}});
   return [draft.value,field.scrollTop,field.range,!!draft.cursor,draft.unsent];
  }
  return JSON.stringify([await choose('overwrite'),await choose('keep')]);
 })()`);
 assert.deepEqual(JSON.parse(result),[['Остров',635,[5,6,'backward'],true,true],['Море',636,null,false,false]]);
});

test('biography replacement captures the scroll offset before detaching the editor',()=>{
 const h=harness();
 const restored=h.run(`
  const input={selectionStart:320,selectionEnd:335,selectionDirection:'backward',scrollTop:310};
  let field=input;
  const block={set outerHTML(html){
   input.scrollTop=0;
   field={focus(){},setSelectionRange(...range){this.range=range;}};
  }};
  document.activeElement=input;
  document.getElementById=id=>id==='hero-block-goals'?block:field;
  finishBiographyEdit('goals',true,false);
  JSON.stringify([field.range,field.scrollTop]);
 `);
 assert.deepEqual(JSON.parse(restored),[[320,335,'backward'],310]);
});

test('manual reading follows only the matching biography draft, caret and scroll',()=>{
 const h=harness({hash:'#hero'});
 const result=h.run(`
  const field={value:'Гавань',scrollTop:12,selectionStart:2,selectionEnd:4,selectionDirection:'backward'};
  restoreBiographyLine(field,{reading:{caret:2,value:field.value}});
  const cursor=biographyCursor(field);
  const next={...field,scrollTop:0};
  restoreBiographyScroll(next,cursor);
  const initialReading=readingBiographyAt(next)?.caret;
  const cleared=[];
  for(const change of [{selectionDirection:'forward'},{value:'Другой'},{scrollTop:5}]){
   const el={...field};
   restoreBiographyLine(el,cursor);
   Object.assign(el,change);
   cleared.push(readingBiographyAt(el));
   Object.assign(el,field);
   cleared.push(readingBiographyAt(el));
  }
  JSON.stringify([initialReading,next.scrollTop,cleared,readingBiographyAt(field)?.caret]);
 `);
 assert.deepEqual(JSON.parse(result),[2,12,[null,null,null,null,null,null],2]);
});

test('a fully visible landscape draft does not convert reading into following the last line',()=>{
 const h=harness({hash:'#hero'});
 const result=h.run(`
  getComputedStyle=()=>({paddingLeft:'0',paddingRight:'0',paddingTop:'0',lineHeight:'20'});
  const el={value:'Гавань',selectionStart:6,selectionEnd:6,selectionDirection:'forward',
   clientWidth:300,clientHeight:100,scrollHeight:300,scrollTop:80};
  const portrait=biographyCursor(el);
  Object.assign(el,{clientWidth:750,scrollHeight:100,scrollTop:0});
  restoreBiographyScroll(el,portrait);
  const landscape=biographyCursor(el);
  Object.assign(el,{clientWidth:300,scrollHeight:300});
  restoreBiographyScroll(el,landscape);
  el.scrollTop;
 `);
 assert.equal(result,80);
});

test('resize restores a blurred line only once for the same unchanged editor',()=>{
 const h=harness({hash:'#hero'});
 const effects=h.run(`
  render();
  biographyForScope();
  const seen=[];
  let field;
  const get=document.getElementById.bind(document);
  document.getElementById=id=>id==='hero-bio-input-goals'?field:get(id);
  function rotate(change){
   const draft={value:'Маяк'};
   biographyDrafts.set('goals',draft);
   field={id:'hero-bio-input-goals',value:draft.value,selectionStart:1,selectionEnd:3,
    selectionDirection:'backward',scrollTop:87,clientHeight:100,setSelectionRange(...args){seen.push(args)}};
   rememberIdleBiography(field);
   field.scrollTop=0;
   field.clientHeight=140;
   change(draft);
   biographyDrafts.forEach(resizeIdleBiography);
   biographyDrafts.forEach(resizeIdleBiography);
   seen.push(field.scrollTop??null);
  }
  rotate(()=>{});
  rotate(draft=>biographyDrafts.set('goals',{...draft}));
  rotate(draft=>{draft.value=field.value='Порт'});
  rotate(()=>{field.value='Иной текст'});
  rotate(()=>{document.activeElement=field});
  rotate(()=>{field={...field}});
  rotate(()=>{SkazStorage.contextKey=()=> 'different';biographyForScope()});
  JSON.stringify(seen);
 `);
 assert.deepEqual(JSON.parse(effects),[[1,3,'backward'],87,0,0,0,0,0,0]);
});

test('rebuilding the sheet restores only matching draft positions in this game',()=>{
 const h=harness({hash:'#hero'});
 const effects=h.run(`
  render();
  biographyForScope();
  biographyDrafts.set('goals',{base:'',value:'Маяк'});
  const seen=[],main=$('#main'),get=document.getElementById.bind(document);
  let value='Маяк',field={value,selectionStart:1,selectionEnd:3,selectionDirection:'backward',scrollTop:87};
  document.getElementById=id=>id==='hero-bio-input-goals'?field:get(id);
  Object.defineProperty(main,'innerHTML',{set(){
   field={value,focus(){seen.push('focus')},setSelectionRange(...args){seen.push(args)}};
  }});
  render();
  seen.push(field.scrollTop);
  value='Порт';
  render();
  SkazStorage.contextKey=()=> 'different';
  value='Маяк';
  render();
  seen.push(biographyDrafts.size);
  JSON.stringify(seen);
 `);
 assert.deepEqual(JSON.parse(effects),[[1,3,'backward'],87,0]);
});

test('a late biography response cannot close a new game editor for the same field',async()=>{
 const h=harness();
 assert.equal(await h.run(`(async()=>{
  let accept;
  SkazStorage.saveBiography=()=>new Promise(r=>accept=r);
  biographyForScope();
  biographyDrafts.set('goals',{base:'',value:'Первый',saving:false});
  const pending=biographyAction({dataset:{biographyField:'goals',biographyAction:'save'},parentElement:{querySelectorAll:()=>[]}});
  SkazStorage.contextKey=()=> 'other';
  biographyForScope();
  biographyDrafts.set('goals',{base:'',value:'Второй',saving:false});
  accept();
  await pending;
  return biographyDrafts.get('goals')?.value;
 })()`),'Второй');
});

for(const targetId of ['hero-backstory-heading','hero-bio-edit-backstory','edit-stats','edit-hero-health','edit-sheet','edit-profile']){
 const selector=targetId.endsWith('-heading')?'.hero-block-header h2[id]':'.hero-block-actions button[id]';
test('a delayed sheet refresh anchors only the visible target in the same game: '+targetId,()=>{
 const h=harness({hash:'#hero'});
 const outcome=h.run(`
  render();
  const main=$('#main'),nav={contains:()=>false},effects=[];
  const query=main.querySelector.bind(main);
  main.querySelector=s=>s==='.hero-toolbar .profile-sections'?nav:query(s);
  let visible=true,later=false;
  const old={id:'${targetId}',matches:s=>s.split(',').includes('${selector}'),
   contains:n=>n===old,getBoundingClientRect:()=>({top:100,left:30,width:90,height:20})};
  const next=$('#${targetId}');
  document.getElementById=(original=>id=>id===old.id?next:original.call(document,id))(document.getElementById);
  main.contains=n=>n===next;
  document.elementFromPoint=()=>visible?old:null;
  next.getBoundingClientRect=()=>({top:121});
  next.focus=opts=>effects.push(opts.preventScroll);
  window.scrollBy=opts=>effects.push(opts.top);
  Object.defineProperty(main,'innerHTML',{set(){old.isConnected=false;document.activeElement=later?{}:document.body;}});
  function refresh(){old.isConnected=true;document.activeElement=old;render();}
  refresh();
  visible=false;refresh();
  visible=true;later=true;refresh();
  later=false;SkazStorage.contextKey=()=> 'another';refresh();
  JSON.stringify(effects);
 `);
 assert.deepEqual(JSON.parse(outcome),[true,21,true]);
});
}

test('rebuilding a workspace restores its action focus within the same game only',()=>{
 const h=harness({hash:'#journal'});
 const outcome=h.run(`
  render();
  const main=$('#main'), focus=[];
  let preserveLaterFocus=false;
  const button={
   id:'new-proposal',
   isConnected:true,
   closest:selector=>selector==='#main .workspace-actions button[id]'?button:null
  };
  const other={};
  const next=$('#new-proposal');
  Object.assign(next,{
   closest:selector=>selector==='#main .workspace-actions'?main:null,
   focus:options=>focus.push(options.preventScroll)
  });
  Object.defineProperty(main,'innerHTML',{
   set(){
    button.isConnected=false;
    document.activeElement=preserveLaterFocus?other:document.body;
   }
  });
  function redraw(){
   button.isConnected=true;
   document.activeElement=button;
   render();
  }
  redraw();
  preserveLaterFocus=true;
  redraw();
  preserveLaterFocus=false;
  SkazStorage.contextKey=()=> 'other game';
  redraw();
  JSON.stringify(focus);
 `);
 assert.deepEqual(JSON.parse(outcome),[true]);
});

test('short sheet success message clears editing buttons even when the only gap is by the heading',()=>{
 const h=harness({hash:'#hero'});
 const shift=h.run(`
  const notice=$('#toast');
  notice.matches=()=>true;
  notice.getBoundingClientRect=()=>({left:210,right:310,top:110,bottom:130,width:100});
  window.innerWidth=320;
  window.innerHeight=200;
  $('.bottomnav').getBoundingClientRect=()=>({height:60,top:140});
  $('#quick-state').getBoundingClientRect=()=>({height:0});
  const original=document.querySelector;
  document.querySelector=s=>s==='.concentration-question'?null:original(s);
  globalThis.getComputedStyle=()=>({position:'static',visibility:'visible'});
  const box=(left,right,top,bottom,title=false)=>({
   getBoundingClientRect:()=>({left,right,top,bottom,width:right-left}),
   matches:s=>title&&s==='.hero-biography h2'
  });
  document.querySelectorAll=s=>s.includes('.hero-biography')?[box(0,320,0,88),box(0,150,88,140,true),box(150,320,88,140)]:[];
  let shift='';
  notice.style={removeProperty(){shift='';},setProperty(name,value){shift=value;}};
  positionWorkspaceNotice();
  shift;
 `);
 assert.equal(shift,'translate(-164px, 0px)');
});

test('inventory Undo checks the rows below a focused filter when a concentration question leaves no room',()=>{
 const h=harness({hash:'#play'});
 const result=h.run(`
  page='inventory';
  const notice=$('#toast');
  notice.style={removeProperty(){},setProperty(){}};
  notice.matches=()=>true;
  notice.dataset.position='top';
  notice.querySelector=id=>id==='#undo'?{}:null;
  notice.getBoundingClientRect=()=>({left:12,right:64,top:8,bottom:52,width:52});
  window.innerWidth=320;window.innerHeight=400;
  window.matchMedia=()=>({matches:true});
  $('.bottomnav').getBoundingClientRect=()=>({height:0});
  $('#quick-state').getBoundingClientRect=()=>({height:0});
  globalThis.getComputedStyle=()=>({position:'static',visibility:'visible',getPropertyValue:()=>''});
  const box=(top,bottom)=>({matches:()=>false,getBoundingClientRect:()=>({left:0,right:320,top,bottom,width:320})});
  const original=document.querySelector;
  const question={querySelector:()=>null};
  document.querySelector=s=>s==='.concentration-question'?question:original(s);
  document.activeElement={closest:s=>s==='#inventory-search'?box(0,100):null};
  let rowTop=240;
  document.querySelectorAll=s=>s.includes('.concentration-question')?[box(0,200),box(rowTop,400)]:[];
  const cramped=positionWorkspaceNotice();
  rowTop=244;
  JSON.stringify([cramped,positionWorkspaceNotice()]);
 `);
 assert.deepEqual(JSON.parse(result),[false,true]);
});

test('workspace notices respect both the stable scrollbar gutter and the zoomed viewport',()=>{
 const h=harness({hash:'#play'});
 const result=h.run(`
  const notice=$('#toast');
  notice.matches=()=>true;
  notice.dataset.position='top';
  notice.querySelector=()=>null;
  window.innerWidth=320;window.innerHeight=400;
  $('.bottomnav').getBoundingClientRect=()=>({height:0});
  $('#quick-state').getBoundingClientRect=()=>({height:0});
  globalThis.getComputedStyle=()=>({position:'static',visibility:'visible'});
  const original=document.querySelector;
  document.querySelector=s=>s==='.concentration-question'?null:original(s);
  document.querySelectorAll=()=>[];
  const fits=(left,right,offsetLeft,width)=>{
   document.documentElement={getBoundingClientRect:()=>({left,right})};
   window.visualViewport={offsetLeft,width,height:400,offsetTop:0};
   notice.getBoundingClientRect=()=>({left:210,right:310,width:100,top:12,bottom:56});
   return positionWorkspaceNotice();
  };
  const ordinary=[fits(0,320,0,320),fits(0,305,0,320),fits(0,320,100,200),fits(0,320,215,105),fits(0,320,180,140)];
  const safe=(edge,offsetLeft,width)=>{
   globalThis.getComputedStyle=()=>({position:'static',visibility:'visible',
    getPropertyValue:key=>key==='--notice-'+edge?'44px':''});
   return fits(0,320,offsetLeft,width);
  };
  JSON.stringify({ordinary,right:safe('right',0,320),left:safe('left',0,320),zoom:safe('left',180,140)});
 `);
 assert.deepEqual(JSON.parse(result),{ordinary:[true,false,false,false,true],right:false,left:true,zoom:false});
});

test('undo that cannot fit above the midpoint also avoids controls below it',()=>{
 const h=harness({hash:'#play'});
 const shift=h.run('(()=>{'+
  'const notice=$("#toast");notice.matches=()=>true;notice.dataset.position="top";notice.querySelector=id=>id==="#undo"?{}:null;'+
  'notice.getBoundingClientRect=()=>({left:110,right:210,top:12,bottom:62,width:100});'+
  'window.innerWidth=320;window.innerHeight=400;'+
  '$(".bottomnav").getBoundingClientRect=()=>({height:0});'+
  '$("#quick-state").getBoundingClientRect=()=>({height:0});'+
  'globalThis.getComputedStyle=()=>({position:"static",visibility:"visible",getPropertyValue:()=>""});'+
  'const original=document.querySelector;document.querySelector=s=>s===".concentration-question"?null:original(s);'+
  'const box=(top,bottom)=>({getBoundingClientRect:()=>({left:0,right:320,top,bottom,width:320})});'+
  'document.querySelectorAll=()=>[box(0,205),box(215,270)];'+
  'let shift="";notice.style={removeProperty(){shift="";},setProperty(name,value){shift=value;}};'+
  'positionWorkspaceNotice();return shift;})()');
 assert.equal(shift,'translate(0px, 266px)');
});

test('spell undo fits beside text before allowing overlap and only borrows the minimum picker edge',()=>{
 const h=harness({hash:'#play'});
 const result=h.run(`(()=>{
  const name={getBoundingClientRect:()=>({left:0,right:300})};
  const line={left:0,right:196};
  document.createRange=()=>({
   selectNodeContents(target){if(target!==name)throw Error('wrong title');},
   getClientRects:()=>[line],
  });
  const row={},details=new Map([[row,{querySelector:()=>name}]]);
  const beside=spellUndoOffset((gap,rects)=>rects.includes(line)?[196+gap,0]:undefined,[row],details,new Set(),0,180);
  const picker={left:40,right:110,top:39,bottom:83},command={left:114,right:286,top:0,bottom:100};
  const fit=(gap,rects)=>rects.includes(command)&&rects[0].top>=44?[55,rects[0].bottom]:undefined;
  const minimum=spellUndoOffset(fit,[picker,command],new Map(),new Set([picker]),0,180);
  const blocked=spellUndoOffset(fit,[picker,command],new Map(),new Set(),0,180);
  Object.assign(line,{left:56,right:222.7,top:2.9,bottom:31.9});
  Object.assign(picker,{left:37.8,right:110.3,top:73.5,bottom:117.5});
  Object.assign(command,{left:114.3,right:284,top:43.9,bottom:147.1});
  const crest={left:8,right:52,top:8,bottom:52};
  const place=(gap,rects)=>SkazUI.noticeClearance({left:125.5,right:177.5,top:8,bottom:52},
   {left:0,right:303,top:0,bottom:147},rects,gap);
  const [dx,dy]=spellUndoOffset(place,[row,crest,picker,command],details,new Set([picker]),0,147);
  const right=177.5+dx,top=8+dy;
  return JSON.stringify([beside,minimum,blocked,right<=command.left,top>=line.bottom,top+44<=picker.top+3]);
 })()`);
 assert.deepEqual(JSON.parse(result),[[200,0],[55,78],null,true,true,true]);
});

test('a passive undo receipt fits between the sticky sheet toolbar and the draft',()=>{
 const h=harness({hash:'#hero'});
 const result=h.run(`(()=>{
  const notice=$('#toast'),classes=new Set();
  notice.matches=()=>true;
  notice.dataset.position='top';
  notice.classList={add:(...args)=>args.forEach(c=>classes.add(c)),remove:(...args)=>args.forEach(c=>classes.delete(c)),contains:c=>classes.has(c)};
  notice.querySelector=id=>id==='.undo-status'||id==='.undo-glyph'?{}:null;
  const glyph=()=>classes.has('undo-receipt-glyph');
  const tight=()=>classes.has('undo-receipt-tight');
  notice.getBoundingClientRect=()=>glyph()
   ?{left:137,right:169,top:8,bottom:62,width:32,height:54}
   :tight()
   ?{left:90,right:216,top:8,bottom:38,width:126,height:30}
   :{left:16,right:290,top:8,bottom:144,width:274,height:136};
  notice.style={removeProperty(){},setProperty(){}};
  window.innerWidth=320;
  window.innerHeight=568;
  $('.bottomnav').getBoundingClientRect=()=>({height:68,top:500});
  $('.play-heading h1').getBoundingClientRect=()=>({width:0});
  $('#quick-state').getBoundingClientRect=()=>({height:0});
  const original=document.querySelector;
  document.querySelector=s=>s==='.concentration-question'?null:original(s);
  globalThis.getComputedStyle=()=>({position:'static',visibility:'visible',getPropertyValue:()=>''});
  const obstacle=(top,bottom)=>({
   matches:()=>false,getBoundingClientRect:()=>({left:0,right:305,width:305,top,bottom,height:bottom-top})
  });
  document.querySelectorAll=()=>[obstacle(0,118),obstacle(191,500)];
  const fits=positionWorkspaceNotice()&&tight()&&!glyph();
  const field={...obstacle(118,500),getBoundingClientRect:()=>({left:0,right:240,width:240,top:118,bottom:500,height:382})};
  document.querySelectorAll=()=>[obstacle(0,118),field];
  const beside=positionWorkspaceNotice()&&glyph();
  document.querySelectorAll=()=>[];
  return fits&&beside&&positionWorkspaceNotice()&&!tight()&&!glyph();
 })()`);
 assert.equal(result,true);
});

test('short cast receipt uses the narrow confirmation beside the restored command',()=>{
 const h=harness({hash:'#play'});
 const result=h.run(`(()=>{
  const notice=$('#toast');
  notice.matches=()=>true;
  notice.dataset.position='top';
  $('.play-heading h1').getBoundingClientRect=()=>({width:0});
  const classes=new Set();
  notice.classList={add:(...args)=>args.forEach(c=>classes.add(c)),remove:(...args)=>args.forEach(c=>classes.delete(c)),contains:c=>classes.has(c)};
  notice.querySelector=id=>id==='.undo-status'?{}:null;
  notice.getBoundingClientRect=()=>notice.classList.contains('undo-receipt-narrow')
   ?{left:110,right:210,top:85,bottom:141,width:100,height:56}
   :{left:96,right:224,top:111,bottom:141,width:128,height:30};
  window.innerWidth=320;
  window.innerHeight=212;
  $('.bottomnav').getBoundingClientRect=()=>({height:68,top:144});
  $('#quick-state').getBoundingClientRect=()=>({height:0});
  const original=document.querySelector;
  document.querySelector=s=>s==='.concentration-question'?null:original(s);
  globalThis.getComputedStyle=()=>({position:'static',visibility:'visible',getPropertyValue:()=>''});
  const cast={
   matches:s=>s==='[data-play-cast]',
   getBoundingClientRect:()=>({left:115,right:301,top:23,bottom:139,width:186})
  };
  document.querySelectorAll=()=>[cast];
  document.activeElement=cast;
  let shift='';
  notice.style={removeProperty(){shift='';},setProperty(name,value){shift=value;}};
  const fits=positionWorkspaceNotice();
  const narrow=notice.classList.contains('undo-receipt-narrow');
  const moved=shift;
  window.innerHeight=640;
  $('.bottomnav').getBoundingClientRect=()=>({height:68,top:572});
  const roomy=positionWorkspaceNotice();
  return JSON.stringify([fits,narrow,moved,roomy,notice.classList.contains('undo-receipt-narrow')]);
 })()`);
 const [fits,narrow,moved,roomy,stillNarrow]=JSON.parse(result);
 assert.deepEqual([fits,narrow,roomy,stillNarrow],[true,true,true,false]);
 const [dx,dy]=moved.match(/-?\d+(?=px)/g).map(Number);
 assert.ok(110+dx>=0&&210+dx<=115,'clear of cast button');
 assert.ok(85+dy>=0&&141+dy<=144,'above the bottom navigation');
});

test('tight cast undo can use the edge of an unfocused read button but preserves its name and active focus',()=>{
 const h=harness({hash:'#play'});
 const result=h.run(`(()=>{
  const notice=$('#toast');
  notice.matches=()=>true;
  notice.dataset.position='top';
  notice.querySelector=id=>id==='#undo'?{}:null;
  notice.getBoundingClientRect=()=>({left:124,right:176,top:8,bottom:52,width:52});
  window.innerWidth=300;
  window.innerHeight=200;
  $('.bottomnav').getBoundingClientRect=()=>({height:0});
  $('#quick-state').getBoundingClientRect=()=>({height:0});
  const original=document.querySelector;
  document.querySelector=s=>s==='.concentration-question'?null:original(s);
  globalThis.getComputedStyle=()=>({position:'static',visibility:'visible',getPropertyValue:()=>''});
  const box=(left,right,top,bottom)=>({
   getBoundingClientRect:()=>({left,right,top,bottom,width:right-left}),
  });
  const read=box(0,300,0,100);
  read.matches=s=>s==='[data-play-read="spell"]';
  read.querySelector=()=>box(60,300,0,100);
  document.querySelectorAll=()=>[read,box(0,300,100,200)];
  let shift='';
  notice.style={removeProperty(){shift='';},setProperty(name,value){shift=value;}};
  const fits=positionWorkspaceNotice();
  const first=shift;
  document.activeElement=read;
  return JSON.stringify([fits,first,positionWorkspaceNotice()]);
 })()`);
 assert.deepEqual(JSON.parse(result),[true,'translate(-120px, 0px)',false]);
});

test('queue conflict clears a pending concentration check beyond the landscape midpoint',()=>{
 const h=harness({hash:'#play'});
 const result=h.run(`
  const notice=$('#toast');
  notice.matches=()=>true;
  notice.dataset.position='top';
  notice.dataset.resourceNotice='problem';
  notice.querySelector=()=>null;
  notice.getBoundingClientRect=()=>({left:110,right:458,top:8,bottom:40,width:348,height:32});
  window.innerWidth=568;
  window.innerHeight=320;
  $('.bottomnav').getBoundingClientRect=()=>({height:64,top:256});
  $('#quick-state').getBoundingClientRect=()=>({height:0});
  const question={
   matches:s=>s.split(', ').includes('.concentration-question'),
   querySelector:()=>null,
   getBoundingClientRect:()=>({left:0,right:568,top:0,bottom:170,width:568}),
  };
  const original=document.querySelector;
  document.querySelector=s=>s==='.concentration-question'?question:original(s);
  document.querySelectorAll=()=>[question];
  globalThis.getComputedStyle=()=>({position:'static',visibility:'visible',getPropertyValue:()=>''});
  let shift='';
  notice.style={removeProperty(){shift='';},setProperty(name,value){shift=value;}};
  JSON.stringify([positionWorkspaceNotice(),shift]);
 `);
 assert.deepEqual(JSON.parse(result),[true,'translate(0px, 162px)']);
});
test('when only the logo row is free, Undo can share it with the open menu',()=>{
 const h=harness({hash:'#play'});
 const result=h.run(`
  const notice=$('#toast'),menu=$('#session-menu');
  notice.matches=()=>true;
  notice.dataset.position='top';
  notice.querySelector=id=>id==='#undo'?{}:null;
  notice.getBoundingClientRect=()=>({left:12,right:64,top:8,bottom:52,width:52});
  window.innerWidth=320;
  window.innerHeight=568;
  $('.bottomnav').getBoundingClientRect=()=>({height:0});
  $('#quick-state').getBoundingClientRect=()=>({height:0});
  const original=document.querySelector;
  document.querySelector=s=>s==='.concentration-question'?null:original(s);
  globalThis.getComputedStyle=()=>({position:'static',visibility:'visible',getPropertyValue:()=>''});
  const box=(left,right,top,bottom,selector)=>({
   matches:s=>s.split(', ').includes(selector),
   getBoundingClientRect:()=>({left,right,top,bottom,width:right-left}),
  });
  document.querySelectorAll=()=>[
   box(8,52,8,52,'#session-menu-trigger'),
   box(8,304,58,554,'.session-menu-panel'),
   box(0,320,0,58,'#workspace-wallet')
  ];
  let shift='';
  notice.style={removeProperty(){shift='';},setProperty(name,value){shift=value;}};
  menu.open=true;
  const fits=positionWorkspaceNotice();
  const openShift=shift;
  menu.open=false;
  JSON.stringify({fits,openShift,closed:positionWorkspaceNotice()});
 `);
 assert.deepEqual(JSON.parse(result),{fits:true,openShift:'translate(40px, 0px)',closed:false});
});
test('workspace undo clears the side navigation without reserving it on compact screens',()=>{
 const h=harness({hash:'#play'});
 const shifts=h.run(`
  const notice=$('#toast');
  notice.matches=()=>true;
  notice.dataset.position='top';
  notice.getBoundingClientRect=()=>({left:150,right:256,top:8,bottom:52,width:106});
  window.innerWidth=1000;
  window.innerHeight=650;
  $('.bottomnav').getBoundingClientRect=()=>({height:0});
  $('#quick-state').getBoundingClientRect=()=>({height:0});
  const original=document.querySelector;
  document.querySelector=selector=>selector==='.concentration-question'?null:original(selector);
  globalThis.getComputedStyle=()=>({position:'static',visibility:'visible',transform:'matrix(1, 0, 0, 1, -53, 0)'});
  let width=222;
  const sidebar={getBoundingClientRect:()=>({left:0,right:width,top:0,bottom:650,width})};
  document.querySelectorAll=selector=>selector.includes('.sidebar,')?[sidebar]:[];
  let shift='';
  notice.style={removeProperty(){shift='';},setProperty(name,value){shift=value;}};
  positionWorkspaceNotice();
  const wide=shift;
  width=0;
  positionWorkspaceNotice();
  JSON.stringify({wide,compact:shift});
 `);
 assert.deepEqual(JSON.parse(shifts),{wide:'translate(80px, 0px) matrix(1, 0, 0, 1, -53, 0)',compact:''});
});
test('an empty marker returns to its own tracker after undo, without taking focus from another control',()=>{
 const result=harness({hash:'#play'}).run(`(()=>{
  const calls=[];
  const button={focus:options=>calls.push(options.preventScroll)};
  const group={dataset:{resourceKey:'slot-a'},querySelector:()=>button};
  const empty={matches:s=>s==='.tracker-empty',closest:s=>s==='[data-resource-key]'?group:empty};
  document.activeElement=empty;
  const position=quickResourceFocus();
  const other={dataset:{resourceKey:'slot-b'},querySelector:()=>{throw Error('wrong tracker');}};
  const quick={querySelectorAll:()=>[other,group]};
  document.activeElement={};
  restoreQuickResourceFocus(quick,position);
  document.activeElement=document.body;
  restoreQuickResourceFocus({querySelectorAll:()=>[other]},position);
  restoreQuickResourceFocus(quick,position);
  return JSON.stringify([position,calls]);
 })()`);
 assert.deepEqual(JSON.parse(result),[{empty:true,id:'slot-a'},[true]]);
});

test('Magic undo follows the same counter through a replaced numeric control and stays in scope',()=>{
 const h=harness({hash:'#spells'});
 const result=h.run(`
  const undo=$('#undo'),slots=$('#magic-slot-balances');
  const trigger={isConnected:true,dataset:{counterId:'slot-a'},closest:s=>s.startsWith('#magic-slot-balances')?trigger:null,
   parentElement:{querySelectorAll:()=>[trigger]}};
  slots.id='magic-slot-balances';
  const empty={focus(){document.activeElement=this;}};
  const group={dataset:{resourceKey:'slot-a'},querySelector:s=>s==='.tracker-empty'?empty:null};
  const other={dataset:{counterId:'slot-b'}};
  const restored={dataset:{counterId:'slot-a'},focus(){document.activeElement=this;}};
  let available=false;
  slots.querySelectorAll=s=>s==='[data-resource-key]'?[group]:available?[other,restored]:[other];
  document.activeElement=trigger;
  undo.focus=()=>{document.activeElement=undo;};
  $('#toast').contains=el=>el===undo;
  toast('Расход',()=>{available=true;document.activeElement=document.body;},{resourceUndo:true});
  const tab=shiftKey=>{
   let prevented=false;
   undoTabFocus?.({shiftKey,preventDefault(){prevented=true;}});
   return [prevented,document.activeElement===undo?'undo':document.activeElement===empty?'empty':'other'];
  };
  trigger.isConnected=false;
  document.activeElement=empty;
  routeVersion++;
  const switched=tab(false);
  routeVersion--;
  const path=[switched,tab(false),tab(true),tab(false)];
  undo.onclick();
  JSON.stringify([path,document.activeElement===restored]);
 `);
 assert.deepEqual(JSON.parse(result),[[[false,'empty'],[true,'undo'],[true,'empty'],[true,'undo']],true]);
});

test('Magic slot undo resumes only a live book edit in the same route and character',()=>{
 const result=harness({hash:'#spells'}).run(`(()=>{
  const undo=$('#undo'),calls=[];
  let context='first';
  SkazStorage.contextKey=()=>context;
  $('#toast').contains=el=>el===undo;
  const slot={isConnected:true,closest:()=>null,focus(){calls.push('slot');document.activeElement=this;}};
  document.activeElement=slot;
  toast('Расход',()=>{},{resourceUndo:true});
  const field={isConnected:true,form:{id:'personal-spell-search'},matches:s=>s==='input,select',
   focus(options){calls.push(options.preventScroll?'edit':'scrolled');document.activeElement=this;}};
  const restore=()=>{
   document.activeElement=undo;
   const focused=returnToastFocus();
   if(focused!==slot&&focused!==field)calls.push('outside');
  };
  rememberToastFocus({relatedTarget:field});
  restore();
  field.isConnected=false;
  restore();
  field.isConnected=true;
  field.form.id='other';
  restore();
  field.form.id='personal-spell-search';
  routeVersion++;
  restore();
  routeVersion--;
  context='second';
  restore();
  return JSON.stringify(calls);
 })()`);
 assert.deepEqual(JSON.parse(result),['edit','slot','slot','outside','outside']);
});

test('Campaign keeps only the focused row clear of the crest when it fits',()=>{
 const result=harness({hash:'#campaign'}).run(`(()=>{
  const calls=[];
  workspaceVerticalBounds=()=>({top:0,bottom:250});
  workspaceFocusMargin=()=>4;
  fixedCrestBounds=()=>({left:8,right:52,top:8,bottom:52,clearTop:60});
  window.scrollBy=options=>calls.push(options.top);
  scheduleWorkspaceNotice=()=>{};
  readingFocusGroup=()=>null;
  const button=(left,top,bottom)=>({getBoundingClientRect:()=>({left,right:left+140,top,bottom,height:bottom-top})});
  const first=button(16,12,70);
  const reveal=(row,focus)=>{
   focus.closest=selector=>selector==='.campaign-sections'?{querySelectorAll:()=>row}:null;
   document.activeElement=focus;
   revealReadingFocus(focus);
   calls.push('end');
  };
  const people=button(180,12,70);
  reveal([first,people],people);
  const history=button(180,80,138);
  reveal([first,people,button(16,80,138),history],history);
  const tall=button(180,12,225);
  reveal([button(16,12,225),tall],tall);
  return JSON.stringify(calls);
 })()`);
 assert.deepEqual(JSON.parse(result),[-48,'end','end','end']);
});

test('Magic scrolls a covered search field above the fixed concentration check only when it fits',()=>{
 const result=harness({hash:'#spells'}).run(`(()=>{
  const moves=[];
  let top=180,left=12,position='fixed';
  const panel={querySelector:()=>null,getBoundingClientRect:()=>({left,right:left+300,top})};
  const field={form:{id:'personal-spell-search'},closest:()=>null,
   getBoundingClientRect:()=>({left:16,right:260,top:160,bottom:206,height:46})};
  document.activeElement=field;
  document.querySelector=s=>s==='.concentration-question'?panel:null;
  getComputedStyle=()=>({position});
  workspaceVerticalBounds=()=>({top:60,bottom:250});
  window.scrollBy=options=>moves.push(options.top);
  revealBelowCheck(field);
  top=220;revealBelowCheck(field);
  top=100;revealBelowCheck(field);
  top=180;left=280;revealBelowCheck(field);
  left=12;position='static';revealBelowCheck(field);
  return JSON.stringify(moves);
 })()`);
 assert.deepEqual(JSON.parse(result),[32]);
});

test('Magic keeps the first caption of the focused row clear without chasing another row',()=>{
 const result=harness({hash:'#spells'}).run(`(()=>{
  const calls=[];
  workspaceVerticalBounds=()=>({top:0,bottom:250});
  workspaceFocusMargin=()=>4;
  fixedCrestBounds=()=>({left:8,right:52,top:8,bottom:52,clearTop:60});
  window.scrollBy=options=>calls.push(options.top);
  scheduleWorkspaceNotice=()=>{};
  const box=(left,top,bottom)=>({left,right:left+140,top,bottom,height:bottom-top});
  document.body.dataset.concentrationQuestion='false';
  let end=133,peerEnd=end;
  const previous={getBoundingClientRect:()=>box(16,-30,18)};
  const peer={getBoundingClientRect:()=>box(16,12,peerEnd)};
  const label={getBoundingClientRect:()=>box(180,12,end)};
  const field={form:{id:'personal-spell-search',querySelectorAll:()=>[previous,peer,label]},
   getBoundingClientRect:()=>box(180,end-46,end)};
  readingFocusGroup=()=>label;
  document.activeElement=field;
  const reveal=()=>{revealReadingFocus(field);calls.push('end');};
  reveal();
  peerEnd=100;
  reveal();
  end=peerEnd=225;
  reveal();
  return JSON.stringify(calls);
 })()`);
 assert.deepEqual(JSON.parse(result),[-48,'end','end','end']);
});

test('the Magic heading can clear the crest only if the focused slot stays above the dock',()=>{
 const result=harness({hash:'#spells'}).run(`(()=>{
  const calls=[],heading=$('#magic-slots-title'),brand=$('#sync-status');
  $('#session-menu-trigger').getBoundingClientRect=()=>({left:8,right:52,top:8,bottom:52});
  $('.bottomnav').getBoundingClientRect=()=>({top:250,height:70});
  getComputedStyle=element=>({position:element===brand?'fixed':'static'});
  window.innerHeight=320;
  window.scrollBy=options=>calls.push(options.top);
  heading.getBoundingClientRect=()=>({left:34,right:250,top:25.5,bottom:55.5,height:30});
  for(const bottom of [212,211]){
   revealBelowFixedCrest(heading,{getBoundingClientRect:()=>({bottom})});
   calls.push('end');
  }
  return JSON.stringify(calls);
 })()`);
 assert.deepEqual(JSON.parse(result),['end',-35,'end']);
});

test('revealing a resource only scrolls obscured active controls in quick access or the Magic tracker',()=>{
 const result=harness({hash:'#play'}).run(`(()=>{
  const scrolls=[];
  page='play';
  workspaceVerticalBounds=()=>({top:80,bottom:500});
  let levelTop=80;
 const heading={getBoundingClientRect:()=>({top:levelTop})},reveals=[],shifts=[];
 window.scrollBy=options=>shifts.push(options.top);
  const group={querySelector:s=>s==='.tracker-heading'?heading:null};
  revealBelowFixedCrest=(node,keep)=>{if(node===heading)reveals.push(keep===target)};
  let rect={top:120,bottom:164,left:70,right:114};
  const strip={getBoundingClientRect:()=>({left:50,right:350})};
  const target={
   getClientRects:()=>[rect],getBoundingClientRect:()=>rect,closest:s=>s==='.quick-resources'&&page==='play'?strip:s==='.resource-group'?group:null,
   scrollIntoView:options=>scrolls.push([rect.top,rect.left,options.block,options.inline]),
  };
  document.activeElement=target;
  revealWorkspaceResource(target);
  for(const [top,left] of [[79,70],[457,70],[120,49],[120,307]]){
   rect={top,bottom:top+44,left,right:left+44};
   revealWorkspaceResource(target);
  }
  document.activeElement=document.body;
  revealWorkspaceResource(target);
  document.activeElement=target;
  page='spells';
  revealWorkspaceResource(target);
  target.matches=selector=>selector===magicTrackerSelector;
  rect={top:490,bottom:534,left:70,right:114};
  revealWorkspaceResource(target);
  rect={top:105.25,bottom:153.25,left:70,right:114};
  // Already flush, fractionally clipped, then too little space for both.
  for(const y of [80,68.25,-300]){
   levelTop=y;
   revealWorkspaceResource(target);
  }
  return JSON.stringify({scrolls,reveals,shifts});
 })()`);
 const {scrolls,reveals,shifts}=JSON.parse(result);
 assert.deepEqual(reveals,[true,true,true,true]);
 assert.deepEqual(shifts,[-16]);
 assert.deepEqual(scrolls,[
  [79,70,'center','nearest'],[457,70,'center','nearest'],
  [120,49,'center','nearest'],[120,307,'center','nearest'],[490,70,'center','nearest'],
 ]);
});
test('a confirmed cast uses its original enabled spell action, never an unrelated dialog or stale route',()=>{
 const result=harness({hash:'#play'}).run(`(()=>{
  page='play';
  const trigger={isConnected:true,disabled:false,dataset:{playCast:'ward'}};
  const dialog={open:true,querySelector:selector=>selector==='#play-cast-form'?{}:null};
  document.activeElement={};
  const matches=()=>castUndoOrigin('ward',dialog)===trigger;
  const path=[matches()];
  workspaceDialogTrigger={trigger,context:SkazStorage.contextKey(),route:routeVersion};
  path.push(matches(),Boolean(castUndoOrigin('light',dialog)),Boolean(castUndoOrigin('ward',{open:true,querySelector:()=>null})));
  trigger.disabled=true;
  path.push(matches());
  trigger.disabled=false;
  trigger.isConnected=false;
  path.push(matches());
  trigger.isConnected=true;
  workspaceDialogTrigger.context='different';
  path.push(matches());
  workspaceDialogTrigger.context=SkazStorage.contextKey();
  routeVersion++;
  path.push(matches());
  return JSON.stringify(path);
 })()`);
 assert.deepEqual(JSON.parse(result),[false,true,false,false,false,false,false,false]);
});

test('cast undo shortcut belongs only to the matching direct cast on its original route',()=>{
 const result=harness({hash:'#play'}).run(`(()=>{
  const undo=$('#undo');
  undo.focus=()=>{document.activeElement=undo;};
  const source={isConnected:true,dataset:{playCast:'arrow'}};
  const tab=()=>{
   let prevented=false;
   undoTabFocus?.({preventDefault(){prevented=true;}});
   return prevented&&document.activeElement===undo;
  };
  document.activeElement=source;
  const show=id=>toast('Spell',()=>{},{castUndoId:id});
  show('light');
  const path=[tab()];
  $('#dialog').open=true;
  show('arrow');
  $('#dialog').open=false;
  path.push(tab());
  show('arrow');
  source.disabled=true;
  path.push(tab());
  source.disabled=false;
  routeVersion++;
  path.push(tab());
  show('arrow');
  path.push(tab());
  return JSON.stringify(path);
 })()`);
 assert.deepEqual(JSON.parse(result),[false,false,false,false,true]);
});
test('active resource undo is one Tab away only in its original game and route',()=>{
 const h=harness({hash:'#play'});
 const result=h.run(`
  let held=false,blur;
  const microtasks=[];
  queueMicrotask=callback=>microtasks.push(callback);
  const group={setAttribute(){held=true;},removeAttribute(){held=false;}};
  const undo=$('#undo'),source={
   isConnected:true,dataset:{resource:'slot1'},
   closest:selector=>selector==='.resource-group'?group:source,
   parentElement:{querySelectorAll:()=>[source]},
   focus(){
    const leavingUndo=document.activeElement===undo;
    if(leavingUndo&&!held)return;
    document.activeElement=source;
    if(leavingUndo)blur?.();
   },
  };
  undo.addEventListener=(type,listener)=>{if(type==='blur')blur=listener;};
  undo.focus=()=>{if(!held)throw new Error('Resource group hidden');document.activeElement=undo;};
  $('#quick-state [data-resource-undo-focus]').removeAttribute=()=>group.removeAttribute();
  $('#toast').contains=element=>element===undo;
  const next={};
  let calls=0;
  source.focus();
  toast('Ячейка списана',()=>{calls++;},{resourceUndo:true});
  const tab=properties=>{
   let prevented=false;
   undoTabFocus?.({...properties,preventDefault:()=>{prevented=true;}});
   while(microtasks.length)microtasks.shift()();
   return [document.activeElement===undo?'undo':document.activeElement===source?'resource':'next',prevented,held];
  };
  const path=[
   tab({ctrlKey:true}),tab({}),tab({shiftKey:true}),tab({}),tab({}),
  ];
  document.activeElement=next;
  path.push(tab({}));
  source.focus();
  $('#dialog').open=true;
  path.push(tab({}));
  $('#dialog').open=false;
  path.push(tab({}));
  undo.onclick();undo.onclick();
  path.push(tab({}));
  toast('Несвязанное действие',()=>{});
  path.push(tab({}));
  toast('Ячейка списана',()=>{},{resourceUndo:true});
  routeVersion++;
  path.push(tab({}));
  routeVersion--;
  SkazStorage.contextKey=()=> 'other';
  path.push(tab({}));
  JSON.stringify({path,calls});
 `);
 assert.deepEqual(JSON.parse(result),{path:[
  ['resource',false,false],['undo',true,true],['resource',true,false],['undo',true,true],['resource',false,false],
  ['next',false,false],['resource',false,false],['undo',true,true],['resource',false,false],['resource',false,false],['resource',false,false],['resource',false,false],
 ],calls:1});
});
test('a focused exhausted resource stays in place through the neighboring press',()=>{
 const h=harness({hash:'#play'});
 const attr='data-resource-press-focus';
 const held=new Set();
 const focused={
  contains:()=>false,
  setAttribute:name=>held.add(name),
  removeAttribute:name=>held.delete(name),
 };
 h.run(`let scheduled=new Map(),timerId=0;
  setTimeout=(callback,delay)=>{scheduled.set(++timerId,{callback,delay});return timerId;};
  clearTimeout=id=>scheduled.delete(id);`);
 h.get('#quick-state').querySelector=()=>null;
 h.run('globalThis.focusedGroup=null;document.activeElement={closest:()=>focusedGroup};');
 // Put the stub in the VM without depending on DOM measurement.
 h.run('globalThis.resourceTestTimers=()=>[...scheduled.values()].map(value=>value.delay);');
 const focusedInContext=h.run('globalThis.focusedGroup={}');
 Object.assign(focusedInContext,focused);
 const target={closest:selector=>selector==='#quick-resource-list button'?{}:null};
 const press={isPrimary:true,button:0,pointerId:7};
 h.pointerDown(target,press);
 assert.equal(held.has(attr),true);
 h.pointerEvent('pointerup',{pointerId:8});
 assert.equal(held.has(attr),true);
 h.pointerEvent('pointerup',{pointerId:7});
 assert.equal(h.run('resourceTestTimers().includes(400)'),true);
 assert.equal(held.has(attr),true);
 h.click('next-resource');
 assert.equal(h.run('resourceTestTimers().includes(400)'),false);
 assert.equal(h.run('resourceTestTimers().includes(0)'),true);
 h.run('for(const {callback} of [...scheduled.values()])callback()');
 assert.equal(held.has(attr),false);
 h.pointerDown(target,press);
 h.pointerEvent('pointercancel',{pointerId:7});
 assert.equal(held.has(attr),false);
 h.pointerDown(target,{...press,isPrimary:false});
 assert.equal(held.has(attr),false);
});
test('the open session menu waits for Undo activation before closing',()=>{
 const h=harness();
 const menu=h.get('#session-menu');
 menu.open=true;
 h.run("toast('Изменение сохранено',()=>{})");
 h.pointerDown({closest:selector=>selector.includes('#toast #undo')?h.get('#undo'):null});
 assert.equal(menu.open,true);
 h.run("dismissOutsideSessionMenu({target:{closest:selector=>selector.includes('#toast #undo')}})");
 assert.equal(menu.open,true);
 h.get('#undo').onclick();
 assert.equal(menu.open,false);

 menu.open=true;
 h.pointerDown({closest:()=>null});
 assert.equal(menu.open,false);
});

test('journal uses a type without a separator for untimed entries and escapes imported labels',()=>{
 const h=harness();
 const rows=h.run(`
  state.journal=[{title:'Запись',time:'',kind:'Заметка',at:10,text:''},
    {title:'Запись с временем',time:'19:24',kind:'Событие',at:11,text:''}];
  [timelineRows('journal'),demoJournal(),journalRecordMetadata({time:'  ',kind:'<img>'})]
 `);
 for(const markup of [rows[0],rows[1]]){
  assert.match(markup,/<span class="timeline-meta">Заметка<\/span>/);
  assert.match(markup,/<time>19:24<\/time> · Событие/);
  assert.doesNotMatch(markup,/> ?· Заметка/);
 }
 assert.equal(rows[2],'<span class="timeline-meta">&lt;img&gt;</span>');
});
