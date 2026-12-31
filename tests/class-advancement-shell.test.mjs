import test from 'node:test';import assert from 'node:assert/strict';import vm from 'node:vm';import {readFileSync} from 'node:fs';
class Element{get parentElement(){return this.parent;}constructor(tag){this.tagName=tag;this.children=[];this.isConnected=true;this.value='';}append(...items){for(const item of items)item.parent=this;this.children.push(...items);}replaceChildren(...items){this.children=[];this.append(...items);}addEventListener(type,listener){this['on'+type]=listener;}setAttribute(k,v){this[k]=v;}removeAttribute(k){delete this[k];}querySelector(){return null;}remove(){this.parent.children.splice(this.parent.children.indexOf(this),1);}focus(){if(this.ownerDocument)this.ownerDocument.activeElement=this;}}
function fixture({resumeSheetStats,late=false,level=3,ready=true,missingProfileParts=[],failClasses=false,onClassRead,failPlanFor=null,onPlanRead,onPlanMount,onSend=async()=>({}),automaticRestriction=null,classId=null,sheetClass=null,manualEditors=true,multiclass=null}={}){
 let modalMarkup='';
 let current={identity:'user',viewId:'window',characterId:'hero',sessionId:'session'},watch,release,options,disposed=0,refreshed=0,accepted=0,finish,classReads=0,manualFocus,classFocus,statsFocus,destroyedEditors=0;
 const notices=[],planReads=[];
 const root=new Element('div'),dialog=new Element('dialog');dialog.open=true;
 const transport={classes:()=>{classReads++;if(failClasses&&classReads===1)return Promise.reject(Error('No connection'));if(onClassRead&&classReads===2)return onClassRead();return late?new Promise(r=>finish=r):Promise.resolve({ready,missingProfileParts,level,classId,sheetClass,automaticRestriction,multiclass,classes:[{slug:'fighter',name:{ru:'Воин'}},{slug:'wizard',name:{ru:'Волшебник'}}]});},plan:async id=>{planReads.push(id);if(id===failPlanFor)throw Error('Plan unavailable');return onPlanRead?onPlanRead():{};},preview:async()=>({}),send:onSend,destroy(){disposed++;}};
 const document={body:new Element('body'),activeElement:null,createElement(tag){const element=new Element(tag);element.ownerDocument=this;return element;},getElementById:id=>id==='dialog'?dialog:root,addEventListener(){}};document.activeElement=document.body;
 const context=vm.createContext({resumeSheetStats,revealWorkspaceDialogControl(){},state:{profile:{name:'Вымышленный герой'}},SkazMulticlassAdvancement:{mount(host,config){options=config;return {destroy(){},pending:false};}},SkazCharacterSheet:{edit:options=>{manualFocus=options.focusLevel;classFocus=options.focusClass;}},SkazStorage:{advancementScope:()=>current,profileEditorsAvailable:()=>manualEditors,editStats:options=>{statsFocus=options.focusFirstAbility;},refreshAfterAdvancement:async()=>{refreshed++;},acceptAdvancement:()=>{accepted++;return true;}},SkazClassAdvancementTransport:{incompletePlanMessage:'Неполный план',create:()=>transport},SkazPrivateExit:{register:()=>()=>{}},SkazPersonalArtSession:{register:fn=>{release=fn;return ()=>{};}},SkazClassAdvancement:{mount:async(host,o)=>{options=o;return {initialError:onPlanMount?.(host),destroy(){destroyedEditors++;},pending:false};}},MutationObserver:class{constructor(fn){watch=fn;}observe(){}},document,modal(markup){modalMarkup=markup;},closeModal(){dialog.open=false;},toast(message){notices.push(message);}});
 const editorSource=readFileSync(new URL('../client/class-advancement.js',import.meta.url),'utf8');
 const editor=vm.runInNewContext(editorSource+'\nSkazClassAdvancement;');
 context.SkazClassAdvancement.classMismatchNotice=editor.classMismatchNotice;
 context.SkazClassAdvancement.setButtonWaiting=editor.setButtonWaiting;
 vm.runInContext(readFileSync(new URL('../client/class-advancement-shell.js',import.meta.url),'utf8'),context);
 const cards=()=>root.children.find(node=>node.role==='radiogroup')?.children.map(label=>label.children[0])??[];
 function pick(id){
  const radio=cards().find(item=>item.value===id);
  assert.ok(radio);
  if(radio.disabled){assert.ok(radio.checked);return;}
  for(const item of cards())item.checked=item===radio;
  radio.onchange();
 }
 const multiSource=readFileSync(new URL('../client/multiclass-advancement.js',import.meta.url),'utf8');
 const {classOption,entryOptions,navigationRow}=vm.runInNewContext(multiSource+'\nSkazMulticlassAdvancement;',{document});
 Object.assign(context.SkazMulticlassAdvancement,{classOption,entryOptions,navigationRow});
 return {cards,pick,document,get modalMarkup(){return modalMarkup;},get editorHost(){return root.children.find(node=>Object.hasOwn(node,'data-advancement-editor'));},get step(){return root.children.find(node=>node.className==='advancement-steps')?.children.find(node=>node['aria-current']==='step')?.textContent;},notices,planReads,get destroyedEditors(){return destroyedEditors;},get manualFocus(){return manualFocus;},get classFocus(){return classFocus;},get statsFocus(){return statsFocus;},get classReads(){return classReads;},api:vm.runInContext('SkazClassAdvancementShell',context),root,dialog,get options(){return options;},get disposed(){return disposed;},get refreshed(){return refreshed;},get accepted(){return accepted;},change(){current={...current,characterId:'other'};},close(){dialog.open=false;watch();},sweep:()=>watch(),lock:()=>release(),finish:()=>finish({ready:true,level:3,classes:[]}),async choose(id='fighter'){pick(id);await root.children.flatMap(n=>[n,...n.children]).find(n=>n.tagName==='button'&&['Далее →','Показать умения'].includes(n.textContent)).onclick();}};
}
test('closing after an attempted mutation refreshes the hero without resending the command',async()=>{
 const f=fixture();await f.api.open();await f.choose();await f.options.send('{}','bind');f.close();assert.equal(f.disposed,1);assert.equal(f.refreshed,1);f.sweep();assert.equal(f.refreshed,1);
});
test('closing during a write adopts its receipt without reopening or reading the sheet',async()=>{
 const receipt=Promise.withResolvers(),f=fixture({onSend:()=>receipt.promise});
 await f.api.open();
 await f.choose();
 const work=f.options.send('{}','advance');
 f.close();
 assert.equal(f.refreshed,0);
 assert.equal(f.root.children.length,0);
 receipt.resolve({characterSheet:{level:4}});
 await work;
 assert.equal(f.accepted,1);
 assert.equal(f.refreshed,0);
 assert.equal(f.dialog.open,false);
 assert.deepEqual(f.notices,[]);
});

test('detached writes refresh after failure only while the original scope remains available',async()=>{
 for(const ending of ['failure','new character','sign-out']){
  const receipt=Promise.withResolvers(),f=fixture({onSend:()=>receipt.promise});
  await f.api.open();
  await f.choose();
  const work=f.options.send('{}','bind');
  f.close();
  assert.equal(f.refreshed,0);
  if(ending==='new character')f.change();
  if(ending==='sign-out')f.lock();
  if(ending==='failure'){
   receipt.reject(Error('Lost receipt'));
   await assert.rejects(work,/Lost receipt/);
  }else{
   receipt.resolve({characterSheet:{level:3}});
   await work;
  }
  assert.equal(f.accepted,0);
  assert.equal(f.refreshed,ending==='failure'?1:0);
 }
});

test('successful advancement reloads once while changing hero or locking the session clears the dialog',async()=>{
 const f=fixture();await f.api.open();await f.choose();await f.options.send('{}','advance');await f.options.onSaved({characterSheet:{level:4}});f.sweep();assert.equal(f.accepted,1);assert.deepEqual(f.notices,['Уровень 4 сохранён']);assert.equal(f.refreshed,0);assert.equal(f.disposed,1);
 const changed=fixture();await changed.api.open();await changed.choose();await changed.options.send('{}','advance');changed.change();changed.sweep();assert.equal(changed.refreshed,0);assert.equal(changed.disposed,1);
 const locked=fixture();await locked.api.open();locked.lock();assert.equal(locked.disposed,1);
});
test('closing during class loading prevents late controls from reappearing',async()=>{
 const f=fixture({late:true}),work=f.api.open();f.close();f.finish();await work;assert.equal(f.root.children.length,0);assert.equal(f.disposed,1);assert.equal(f.refreshed,0);
});

test('level twenty shell still opens the read-only class view and cleans up on close',async()=>{
 const f=fixture({level:20});await f.api.open();
 assert.ok(f.root.children.flatMap(n=>[n,...n.children]).some(n=>n.tagName==='button'&&n.textContent==='Показать умения'));
 await f.choose();assert.ok(f.options);f.close();assert.equal(f.disposed,1);assert.equal(f.refreshed,0);
});
test('class list failure can retry in the same dialog and focus the recovered control',async()=>{
 const fixtureWithRetry=fixture({failClasses:true});
 await fixtureWithRetry.api.open();
 const retry=fixtureWithRetry.root.children.find(node=>node.tagName==='button');
 assert.equal(retry.textContent,'Повторить загрузку классов');
 assert.equal(fixtureWithRetry.document.activeElement,retry);
 await retry.onclick();
 assert.equal(fixtureWithRetry.classReads,2);
 const select=fixtureWithRetry.cards()[0];
 assert.equal(fixtureWithRetry.document.activeElement,select);
 assert.equal(fixtureWithRetry.root.children.includes(retry),false);
});

test('retrying a failed class list with a click event keeps the multiclass mode and chosen focus',async()=>{
 for(const movedFocus of [false,true]){
  const reply=Promise.withResolvers();
  const f=fixture({failClasses:true,onClassRead:()=>reply.promise});
  await f.api.open();
  const retry=f.root.children.find(node=>node.textContent==='Повторить загрузку классов');
  const work=retry.onclick({type:'click'});
  const close=f.document.createElement('button');
  if(movedFocus)close.focus();
  reply.resolve({level:9,multiclass:{rows:[{classId:'wizard',level:6}]}});
  await work;
  assert.equal(f.classReads,2);
  assert.equal(f.dialog['data-class-advancement'],'multiclass');
  assert.equal(f.options.focusInitialStep,!movedFocus);
  if(movedFocus)assert.equal(f.document.activeElement,close);
 }
});

test('retrying the explicitly opened ordinary class picker keeps its original mode',async()=>{
 const fail=Promise.withResolvers(),multiclass={rows:[{classId:'wizard',level:6}]};
 const f=fixture({multiclass,onClassRead:()=>fail.promise});
 await f.api.open();
 assert.equal(f.dialog['data-class-advancement'],'multiclass');
 f.options.onSingle();
 fail.reject(Error('No connection'));
 await new Promise(resolve=>setImmediate(resolve));
 const retry=f.root.children.find(node=>node.textContent==='Повторить загрузку классов');
 await retry.onclick({type:'click'});
 assert.equal(f.classReads,3);
 assert.equal(f.dialog['data-class-advancement'],'single');
 assert.equal(f.cards().length,2);
});
test('a pending or failing reload keeps the same retry button and blocks duplicate requests',async()=>{
 let fail;
 const f=fixture({failClasses:true,onClassRead:()=>new Promise((resolve,reject)=>fail=reject)});
 await f.api.open();
 const retry=f.root.children.find(node=>node.tagName==='button');
 const waiting=retry.onclick();
 assert.equal(f.document.activeElement,retry);
 assert.equal(f.root.children.includes(retry),true);
 assert.equal(retry['data-advancement-waiting'],'Загружаю классы…');
 assert.equal(f.root.children[0].textContent,'No connection');
 await retry.onclick();
 assert.equal(f.classReads,2);
 fail(Error('No connection again'));
 await waiting;
 assert.equal(f.root.children.find(node=>node.tagName==='button'),retry);
 assert.equal(f.document.activeElement,retry);
 await retry.onclick();
 assert.equal(f.classReads,3);
 assert.equal(f.document.activeElement,f.cards()[0]);
});

test('plan loading keeps its button and previously visible status during retry',async()=>{
 let fail,finish;
 const f=fixture({onPlanRead:()=>new Promise((resolve,reject)=>{finish=resolve;fail=reject;})});
 await f.api.open();
 const confirm=f.root.children.flatMap(n=>[n,...n.children]).find(n=>n.textContent==='Далее →');
 const visible=f.root.children[0],announcer=f.root.children.find(n=>n.className==='visually-hidden');
 confirm.focus();
 const first=f.choose();
 assert.equal(confirm['data-advancement-waiting'],'Загружаю план…');
 assert.equal(visible.textContent,'');
 assert.equal(announcer.textContent,'Загружаю план…');
 await confirm.onclick();
 assert.deepEqual(f.planReads,['fighter']);
 fail(Error('Сверка недоступна'));
 await first;
 assert.equal(f.document.activeElement,confirm);
 assert.equal(visible.textContent,'Сверка недоступна');
 const retry=confirm.onclick();
 assert.equal(visible.textContent,'Сверка недоступна');
 assert.equal(confirm['aria-disabled'],'true');
 finish({});
 await retry;
 assert.equal(confirm['aria-disabled'],undefined);
 assert.ok(f.options);
});

test('a malformed next plan keeps the original mounted draft available from the picker',async()=>{
 let mounts=0;
 const f=fixture({onPlanMount:()=>++mounts===2?Error('Invalid data'):null});
 await f.api.open();
 const picker=[...f.root.children];
 await f.choose('fighter');
 const oldHost=f.root.children[0],back=f.options.onBack;
 back();
 await f.choose('wizard');
 assert.deepEqual(f.root.children,picker);
 assert.equal(f.root.children[0].textContent,'Неполный план');
 assert.equal(f.destroyedEditors,1);
 await f.choose('fighter');
 assert.equal(f.root.children[0],oldHost);
 assert.deepEqual(f.planReads,['fighter','wizard']);
 assert.equal(mounts,2);
});

test('a late class retry failure leaves the new character focus alone',async()=>{
 let fail;
 const f=fixture({failClasses:true,onClassRead:()=>new Promise((resolve,reject)=>fail=reject)});
 await f.api.open();
 const status=f.root.children[0],retry=f.root.children.find(node=>node.tagName==='button');
 const reading=retry.onclick();
 f.change();
 f.document.activeElement=f.document.body;
 fail(Error('The previous character failed'));
 await reading;
 assert.notEqual(status.textContent,'The previous character failed');
 assert.equal(f.document.activeElement,f.document.body);
 await retry.onclick();
 assert.equal(f.classReads,2);
 f.sweep();
 assert.equal(f.root.children.length,0);
});

test('a sheet class is suggested while a class with attached history stays locked',async()=>{
 const sheetClass={slug:'fighter',name:'Воин'};
 const f=fixture({sheetClass});await f.api.open();
 const selection=f.cards()[0];
 const notice=f.root.children.find(node=>node.className==='muted advancement-picker-status');
 assert.equal(selection.value,'fighter');
 assert.ok(selection.checked);
 assert.equal(selection.disabled,false);
 assert.match(notice.textContent,/Класс из листа/);
 f.pick('wizard');
 assert.match(notice.textContent,/«Воин».*«Волшебник»/);
 const linked=fixture({sheetClass,classId:'wizard'});await linked.api.open();
 const locked=linked.cards()[0];
 assert.equal(locked.value,'wizard');
 assert.equal(linked.cards().length,1);
 assert.equal(locked.checked,true);
 assert.equal(locked.disabled,true);
 assert.equal(linked.root.children.some(node=>node.className==='muted advancement-picker-status'),false);
});

test('a recognized unsupported class prefers manual editing and warns if a different plan is selected',async()=>{
 const sheetClass={slug:'artificer',name:'Изобретатель'};
 const f=fixture({sheetClass});await f.api.open();
 const select=f.cards()[0];
 const notice=f.root.children.find(node=>node.className==='muted advancement-picker-status');
 const manual=f.root.children.flatMap(n=>[n,...n.children]).find(n=>n.textContent==='Изменить уровни вручную');
 assert.equal(f.cards().some(radio=>radio.checked),false);
 assert.equal(f.document.activeElement,manual);
 assert.equal(manual.className,'primary');
 assert.match(notice.textContent,/«Изобретатель».*вручную/);
 manual.onclick();
 assert.equal(f.manualFocus,true);
 f.pick('wizard');
 assert.equal(manual.className,'');
 assert.match(notice.textContent,/«Изобретатель».*«Волшебник»/);
 await f.choose('wizard');
 assert.deepEqual(f.planReads,['wizard']);
});
test('an unavailable profile editor is hidden and the unsupported class remains explained',async()=>{
 const sheetClass={slug:'artificer',name:'Изобретатель'};
 const f=fixture({sheetClass,manualEditors:false});await f.api.open();
 const select=f.cards()[0];
 const notice=f.root.children.find(node=>node.className==='muted advancement-picker-status');
 const manual=f.root.children.flatMap(n=>[n,...n.children]).find(n=>n.textContent==='Изменить уровни вручную');
 assert.equal(manual.hidden,true);
 assert.equal(f.document.activeElement,select);
 assert.match(notice.textContent,/«Изобретатель».*недоступно/);
 const capped=fixture({sheetClass,level:20});await capped.api.open();
 assert.match(capped.root.children.find(node=>node.className==='muted advancement-picker-status').textContent,/Справка.*«Изобретатель».*недоступна/);
 const limited=fixture({manualEditors:false,automaticRestriction:'В листе несколько классов.'});
 await limited.api.open();
 assert.match(limited.document.activeElement.textContent,/Редактор листа сейчас недоступен/);
});
test('recognized multiclass sheet offers the existing manual editor directly',async()=>{
 const f=fixture({automaticRestriction:'В листе указано несколько классов.'});
 await f.api.open();
 assert.equal(f.cards().length>0,false);
 const manual=f.root.children.flatMap(n=>[n,...n.children]).find(node=>node.tagName==='button');
 assert.equal(manual.textContent,'Изменить уровни вручную');
 assert.equal(f.document.activeElement,manual);
 manual.onclick();
 assert.equal(f.manualFocus,true);
 assert.equal(f.options,undefined);
});

test('the stats shortcut resumes the open sheet and ignores a stale character',async()=>{
 for(const mode of ['open','closed','changed']){
  let resumes=0;
  const f=fixture({ready:false,missingProfileParts:['stats'],resumeSheetStats(){resumes++;return mode==='open';}});
  await f.api.open();
  const button=f.document.activeElement;
  if(mode==='changed')f.change();
  button.onclick();
  assert.equal(resumes,mode==='changed'?0:1);
  assert.equal(f.statsFocus,mode==='closed'?true:undefined);
  assert.equal(f.accepted,0);
 }
});
test('the missing profile step opens the matching editor and skips already saved parts',async()=>{
 for(const missingProfileParts of [['sheet'],['stats'],['sheet','stats']]){
  const f=fixture({ready:false,missingProfileParts});
  await f.api.open();
  const buttons=f.root.children.flatMap(n=>[n,...n.children]).filter(node=>node.tagName==='button');
  assert.equal(buttons.length,missingProfileParts.length);
  assert.equal(f.document.activeElement,buttons[0]);
  for(const button of buttons)button.onclick();
  assert.equal(f.classFocus,missingProfileParts.includes('sheet')?true:undefined);
  assert.equal(f.statsFocus,missingProfileParts.includes('stats')?true:undefined);
  assert.equal(f.manualFocus,undefined);
  assert.deepEqual(f.planReads,[]);
 }
 const disabled=fixture({ready:false,missingProfileParts:['stats'],manualEditors:false});
 await disabled.api.open();
 assert.equal(disabled.root.children.some(node=>node.tagName==='button'),false);
 assert.match(disabled.document.activeElement.textContent,/Редактор листа сейчас недоступен/);
 assert.equal(disabled.statsFocus,undefined);
});

test('the plan can open the same manual editor only for an unlinked, current sheet',async()=>{
 const available=fixture();await available.api.open();await available.choose();
 assert.equal(typeof available.options.onManual,'function');
 available.options.onManual();
 assert.equal(available.manualFocus,true);
 for(const limits of [{classId:'fighter'},{manualEditors:false}]){
  const limited=fixture(limits);await limited.api.open();await limited.choose();
  assert.equal(limited.options.onManual,undefined);
 }
 const changed=fixture();await changed.api.open();await changed.choose();changed.change();
 changed.options.onManual();
 assert.equal(changed.manualFocus,undefined);
});

test('returning to the class picker keeps the plan for the same class and replaces it on a switch',async()=>{
 const f=fixture();await f.api.open();
 const select=f.cards()[0];
 await f.choose();
 const firstHost=f.editorHost;
 assert.equal(f.step,'Изменения');
 f.options.onStep('review');
 assert.equal(f.step,'Итог');
 f.options.onBack();
 assert.equal(f.step,'Класс');
 assert.equal(f.document.activeElement,select);
 await f.choose();
 assert.equal(f.editorHost,firstHost);
 assert.deepEqual(f.planReads,['fighter']);
 f.options.onBack();await f.choose('wizard');
 assert.notEqual(f.editorHost,firstHost);
 assert.equal(f.step,'Изменения');
 assert.deepEqual(f.planReads,['fighter','wizard']);
 assert.equal(f.destroyedEditors,1);
 f.close();assert.equal(f.destroyedEditors,2);
});
test('a change of hero prevents reopening a cached plan before the dialog observer runs',async()=>{
 const f=fixture();await f.api.open();await f.choose();
 const firstHost=f.editorHost;
 f.options.onBack();
 f.change();
 await f.choose();
 assert.equal(f.editorHost,undefined);
 assert.ok(firstHost);
 assert.deepEqual(f.planReads,['fighter']);
 f.sweep();
 assert.equal(f.destroyedEditors,1);
});
test('failed class switch keeps the earlier draft and an attached class has no return action',async()=>{
 const f=fixture({failPlanFor:'wizard'});await f.api.open();await f.choose();
 const firstHost=f.editorHost;
 f.options.onBack();await f.choose('wizard');
 assert.match(f.root.children[0].textContent,/Plan unavailable/);
 assert.equal(f.destroyedEditors,0);
 await f.choose();
 assert.equal(f.editorHost,firstHost);
 assert.deepEqual(f.planReads,['fighter','wizard']);
 const linked=fixture({classId:'fighter'});await linked.api.open();await linked.choose();
 assert.equal(linked.options.onBack,undefined);
});

test('a confirmed result from a previous character does not show confirmation in the new context',async()=>{
 const f=fixture();
 await f.api.open();
 await f.choose();
 f.change();
 await f.options.onSaved({characterSheet:{level:4}});
 assert.equal(f.accepted,0);
 assert.deepEqual(f.notices,[]);
});

test('the class advancement dialog opts into the shared route dismissal',async()=>{
 const f=fixture();
 await f.api.open();
 assert.match(f.modalMarkup,/id="class-advancement-host"[^>]*data-close-on-route-change/);
 f.close();
 assert.equal(f.root.children.length,0);
 assert.equal(f.disposed,1);
});

test('entry starts with baseline verification, never replaces the class or opens its single plan',async()=>{
 const sheetClass={slug:'fighter',name:'Воин'};
 const multiclass={rows:[],classes:[{slug:'wizard',name:{ru:'Волшебник'}},{slug:'fighter',name:{ru:'Воин'}}]};
 for(const classId of [null,'fighter']){
  const f=fixture({sheetClass,classId,multiclass});
  await f.api.open();
  assert.deepEqual(f.cards().map(radio=>radio.value),['fighter','enter:wizard']);
  assert.match(f.cards()[1]['aria-label'],/Новый класс · 0 → 1/);
  const toggle=f.root.children.flatMap(n=>n.children).find(n=>n.textContent==='Исправить класс листа');
  if(classId)assert.equal(toggle,undefined);
  else{
   toggle.onclick();
   assert.deepEqual(f.cards().map(radio=>radio.value),['fighter','wizard']);
   f.pick('wizard');
   toggle.onclick();
   assert.ok(f.cards()[0].checked);
  }
  await f.choose('enter:wizard');
  assert.equal(f.options.preferredEntry,'wizard');
  assert.deepEqual(f.planReads,[]);
  assert.equal(f.accepted,0);
 }
});

test('correction stays selected while its plan is loading even without the profile editor',async()=>{
 const plan=Promise.withResolvers();
 const f=fixture({manualEditors:false,onPlanRead:()=>plan.promise,sheetClass:{slug:'fighter',name:'Воин'},
  multiclass:{rows:[],classes:[{slug:'fighter',name:{ru:'Воин'}},{slug:'wizard',name:{ru:'Волшебник'}}]}});
 await f.api.open();
 const toggle=f.root.children.flatMap(n=>n.children).find(n=>n.textContent==='Исправить класс листа');
 toggle.onclick();
 const pending=f.choose('wizard');
 assert.ok(toggle.disabled);
 toggle.onclick();
 assert.deepEqual(f.planReads,['wizard']);
 assert.equal(f.cards().find(radio=>radio.checked).value,'wizard');
 assert.ok(f.cards().every(radio=>radio.disabled));
 plan.reject(Error('Plan unavailable'));
 await pending;
 assert.equal(toggle.disabled,false);
 assert.equal(f.cards().find(radio=>radio.checked).value,'wizard');
 assert.ok(f.cards().every(radio=>!radio.disabled));
});
