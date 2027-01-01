import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {bundledCatalog} from '../server/bundled-catalog.mjs';
import { readFile } from 'node:fs/promises';
const factsSource=await readFile(new URL('../client/spell-facts.js',import.meta.url),'utf8');
const uiSource=await readFile(new URL('../client/ui.js',import.meta.url),'utf8');
const source = await readFile(new URL('../client/catalog.js', import.meta.url), 'utf8');
function harness(protocol = 'http:', home=false, memory=new Map(), spellLearning=null, catalogAccess=null) {
  let snapshotKey='hero:0',userId='user-a',resourceAllowed=true,resourceConflict=false,catalogAllowed=true,characterAllowed=true;let readerHeight=0,readerPosition='sticky',toolbarHeight=0;
  const readerNav={getBoundingClientRect:()=>({height:readerHeight})},readerToolbar={getBoundingClientRect:()=>({height:toolbarHeight})};
  const handlers = {}, requests = [], tasks = [], additions = [];
  const edits=[],editRoutes=[];
  const busyAction={getAttribute(name){return this[name];},setAttribute(name,value){this[name]=value;},hasAttribute(name){return Object.hasOwn(this,name);},removeAttribute(name){delete this[name];}};
  let spellResult;
  const movement=[], marks=[];
  const spellControls=Object.fromEntries(['catalog-known','catalog-prepared','catalog-book-status','catalog-add-spell'].map(id=>[id,{
    style:{},scrollIntoView(options){this.scrollOptions=options;},
    id,isConnected:true,setAttribute(name,value){this[name]=value;},focus(){context.document.activeElement=this;},
    closest(){return {querySelectorAll:()=>Object.values(spellControls).filter(control=>control.id!=='catalog-book-status')};},
  }]));
  const region = { dataset:{}, style:{}, parentElement:{open:false}, innerHTML: '', querySelectorAll(selector){return selector.includes('.catalog-pages button')?[busyAction]:[];}, querySelector(selector){return selector==='.catalog-result-caption'&&this.innerHTML.includes('catalog-result-caption')?{}:null;}, getAttribute(name){return this[name];}, setAttribute(name,value){this[name]=value;}, focus:options=>movement.push(['focus',options]),scrollIntoView:options=>movement.push(['scroll',options]) };
  // Replacing results detaches the focused button. The browser then focuses body.
  const selectResult=region.querySelector.bind(region);
  region.querySelector=selector=>selector.startsWith('[data-catalog-entry=')
    ? {getAttribute:()=>null,focus:()=>movement.push(['focus-card',selector])}
    : selectResult(selector);
  let markup='';
  Object.defineProperty(region,'innerHTML',{
    get:()=>markup,
    set(value){
      markup=value;
      const active=context.document.activeElement;
      if(active?.parentElement===region){
        active.isConnected=false;
        context.document.activeElement=context.document.body;
      }
    }
  });
  const focusTargets=new Map();
  function separateRelated(){
    const attributes=new Map(),feedback={textContent:''},related={dataset:{},innerHTML:'',
      getAttribute:name=>attributes.get(name),setAttribute:(name,value)=>attributes.set(name,value),
      querySelector:selector=>selector==='button'&&related.innerHTML.includes('<button')?busyAction:null,
      querySelectorAll:()=>[]};
    focusTargets.set('catalog-related',related);
    focusTargets.set('catalog-related-feedback',feedback);
    return {related,feedback};
  }
  const filterField={closest:()=>filterPanel};
  const filterPanel={hidden:true,dataset:{catalogPanel:'filter'},contains:node=>node===filterField};
  const filterToggle={setAttribute(name,value){this[name]=value;},focus(){context.document.activeElement=this;}};
  const publisherRegion={innerHTML:''};
  const searchStatus={textContent:''};
  focusTargets.set('catalog-search-status',searchStatus);
  let dialog = '', isOpen=false;const messages=[],typeRegion={innerHTML:'',querySelector:()=>null};
  const closeHandlers=[];
  const context = vm.createContext({
    localStorage:{getItem:key=>memory.get(key)||null,setItem:(key,value)=>memory.set(key,value)},SkazAccount:{get userId(){return userId;}},setTimeout, clearTimeout, location: { protocol }, page: 'library', URL, URLSearchParams, AbortSignal,
    queueMicrotask: task => tasks.push(task),getComputedStyle:element=>element===readerNav?{position:readerPosition}:element===readerToolbar?{position:'sticky'}:{paddingTop:'48px'},
    fetch: (url,options) => new Promise((resolve, reject) => requests.push({ url, options, resolve, reject })),
    document: { addEventListener: (name, fn) => handlers[name] = fn, getElementById: id => focusTargets.get(id)||spellControls[id]||(id==='catalog-filter-panel'?filterPanel:id==='catalog-filter-toggle'?filterToggle:null)|| (id==='catalog-creature-coverage'?typeRegion:id==='catalog-publisher-results'?publisherRegion:id==='dialog'?{open:isOpen,getAttribute:()=>null,addEventListener:(_,fn)=>closeHandlers.push(fn)}:id==='catalog-reference-loading'?(dialog.includes('catalog-reference-loading')?region:null):id==='catalog-detail-title'?(dialog.includes('catalog-detail-title')?region:null):id==='spell-inventory'?(dialog.includes('spell-inventory')?region:null):id==='bundled-catalog'?(dialog.includes('bundled-catalog')?region:null):region), querySelector: selector => selector==='#dialog .catalog-reader-nav'?readerNav:selector==='#dialog .catalog-reference-navigation'?(toolbarHeight?readerToolbar:null):selector.startsWith('[data-catalog-entry=')?{focus:()=>movement.push(['focus-card',selector])}:null, querySelectorAll:()=>[] },
    FormData: class { constructor(form) { this.form = form; } get(key) { return this.form[key] || ''; } },
    toast:message=>messages.push(message),render:()=>{}, closeModal:()=>{isOpen=false;}, modal: html => {isOpen=true;dialog=html;}, SkazStorage: { canResource:()=>resourceAllowed,resourceConflictInContext:()=>resourceConflict, spellLearningMode:()=>spellLearning,access:()=>catalogAccess===null?null:{catalog:catalogAccess},can:action=>action==='character'?characterAllowed:action!=='catalog'||catalogAllowed,setSpell:async(...args)=>{marks.push(args);return spellResult?.(...args);}, ...(home?{contextKey:()=>snapshotKey.split(':')[0],snapshotKey:()=>snapshotKey,spellbookData:()=>new Promise((resolve,reject)=>requests.push({url:'/api/spellbook',resolve,reject,book:true}))}:{}),addInventory: entry => additions.push(entry), editSpell: (entry,status,_,options)=>{additions.push(entry);edits.push(status);editRoutes.push(options);} },
  });
  vm.runInContext(factsSource,context);const facts=vm.runInContext('SkazSpellFacts',context),factsCalls=[],summary=facts.summary;facts.summary=(...args)=>{factsCalls.push(args);return summary(...args);};
  vm.runInContext(uiSource,context);vm.runInContext(source, context);
  const view = options => vm.runInContext('SkazCatalog', context).view(options);

  function inventoryPicker(query){
    context.page='inventory';
    const control=()=>({setAttribute(name,value){this[name]=value;},removeAttribute(name){delete this[name];}});
    const previous=control(),next=control(),status={textContent:''};
    const field={id:'inventory-picker-query',value:query,form:{},focus(){context.document.activeElement=this;}};
    const results={...control(),innerHTML:'',contains:()=>false,querySelector:()=>null,querySelectorAll:()=>[],
      replaceChildren(){this.innerHTML='';}};
    const pageButtons={'[data-pick-page="-1"]':previous,'[data-pick-page="1"]':next};
    const pages={hidden:false,querySelector:selector=>pageButtons[selector],contains:node=>node===previous||node===next};
    const controls={'#inventory-picker-scroll':{scrollTop:0},input:field,'#inventory-picker-results':results,
      '#inventory-picker-status':status,nav:pages};
    focusTargets.set('inventory-picker',{querySelector:selector=>controls[selector],querySelectorAll:()=>[]});
    handlers.click({target:{closest:()=>({id:'inventory-add-item',dataset:{},hasAttribute:()=>false})}});
    return {field,results,status,pages,next,scroll:controls['#inventory-picker-scroll'],submit:()=>field.form.onsubmit({preventDefault(){}})};
  }
  return { reviewedFeatText:id=>vm.runInContext('SkazCatalog',context).reviewedFeatText(id), inventoryPicker,separateRelated,busyAction,searchStatus,filterPanel,filterToggle,escapeFilter:()=>{context.document.activeElement=filterField;handlers.keydown({target:filterField,key:'Escape',preventDefault(){}});},filterRestored:()=>context.document.activeElement===filterToggle,edits,editRoutes,setCharacterAllowed:value=>characterAllowed=value,factsCalls,publisherRegion,setPage:value=>{context.page=value;},readerToolbarSize:value=>{toolbarHeight=value;}, readSnapshot:(...args)=>vm.runInContext('SkazCatalog',context).readSnapshot(...args),readerSize:(height,position='sticky')=>{readerHeight=height;readerPosition=position;},focusId:id=>{const target={id,focus:options=>{context.document.activeElement=target;movement.push(['focus-id',id,options]);}};focusTargets.set(id,target);context.document.activeElement={id,parentElement:region};}, activeId:()=>context.document.activeElement?.id, focusNode:node=>{context.document.activeElement=node;}, focusCard:index=>{context.document.activeElement={parentElement:region,dataset:{catalogEntry:String(index)}};}, marks,spellControls,setSpellResult:value=>{spellResult=value;},offerSetup:id=>vm.runInContext('SkazCatalog',context).offerSetup(id),memory,setOwner:(key,user='user-a')=>{snapshotKey=key;userId=user;},messages,typeRegion,updateResources:(buttons=[],options)=>vm.runInContext('SkazCatalog',context).updateResources({querySelectorAll:()=>buttons},options),setCatalogAllowed:value=>catalogAllowed=value,setResourceAllowed:value=>resourceAllowed=value,setResourceConflict:value=>resourceConflict=value,openReference:(...args)=>vm.runInContext('SkazCatalog',context).openReference(...args), view, requests, tasks, region, additions, movement, dialog: () => dialog,isDialogOpen:()=>isOpen,
    pendingSearch(submit){
      const form={id:'catalog-search',requestSubmit:submit};
      const get=context.document.getElementById;
      context.document.getElementById=id=>id===form.id?form:get(id);
      let fire;
      context.setTimeout=fn=>{fire=fn;};
      handlers.input({target:{name:'q',value:'draft',form}});
      return fire;
    },
    summonControls(){
      let allowed=true;
      context.SkazPlay={canSummonEntry:card=>allowed&&card.kind==='monster',addCatalogSummon:card=>additions.push(card)};
      return {...this.inventoryControls('catalog-add-summon','catalog-summon-status'),allow:value=>{allowed=value;}};
    },
    inventoryControls(actionId='catalog-add-inventory',statusId='catalog-item-status'){
      const get=context.document.getElementById;
      const button={disabled:true,setAttribute(name,value){this[name]=value;},removeAttribute(name){delete this[name];}};
      const field={textContent:''};
      context.document.getElementById=id=>id===actionId?button:id===statusId?field:get(id);
      return {button,field};
    },
    sheetState(value){context.SkazStorage.sheetSaveStatus=()=>value;},
    learningMode(value){spellLearning=value;},
    pagerReturn(id,{disabled=false}={}){
      const catalog=vm.runInContext('SkazCatalog',context);
      const resume=catalog.captureResultFocus({id,isConnected:false});
      const target={id,disabled,focus(){context.document.activeElement=target;}};
      focusTargets.set(id,target);
      context.document.activeElement=context.document.body;
      return ()=>{resume();return context.document.activeElement===target;};
    },
    entryReturn({fromDialog=false,visible=false}={}){
      const events=[];
      const catalog=vm.runInContext('SkazCatalog',context);
      context.visibleSectionTop=()=>94;
      context.workspaceControlVisible=()=>visible;
      context.restoreSectionTop=(_,y)=>events.push(y);
      context.catalogTitle=node=>node;
      context.revealCatalogTitle=()=>events.push('reveal');
      const button={dataset:{catalogEntry:'0'},isConnected:false};
      const next={getAttribute:()=>null,focus:options=>events.push(options.preventScroll?'focus':'scroll')};
      region.querySelector=selector=>selector==='[data-catalog-entry="0"]'?next:null;
      context.document.activeElement=context.document.body;
      const resume=catalog.captureResultFocus(button,{fromDialog});
      return ()=>{resume();return events;};
    },
    replaceFilter(reason){
      const doc=context.document;
      const field={value:'draft'};
      const form={elements:{namedItem:key=>({q:field,kind:{value:'spell'}}[key])}};
      doc.getElementById=id=>id==='catalog-search'?form:null;
      doc.activeElement={name:'level',type:'select-one',form};
      const restore=vm.runInContext('SkazCatalog.captureSearchFocus()',context);
      const replacement={elements:{namedItem:key=>({q:field,kind:{value:reason==='category'?'item':'spell'},level:target}[key])}};
      const target={type:reason==='type'?'text':'select-one',form:reason==='foreign'?form:replacement,
        disabled:reason==='disabled',closest:()=>reason==='hidden',focus(){this.focused=true;}};
      doc.activeElement=doc.body;
      doc.getElementById=id=>id==='catalog-search'?replacement:null;
      restore();
      return Boolean(target.focused);
    },
    captureQuery(field){
      const doc=context.document;
      doc.activeElement=field;
      const form={elements:{namedItem:()=>field}};
      doc.getElementById=()=>form;
      const resume=vm.runInContext('SkazCatalog.captureSearchFocus()',context);
      return (replacement,reason)=>{
        doc.activeElement=reason==='moved'?{}:doc.body;
        form.isConnected=field.isConnected;
        doc.getElementById=id=>id==='dialog'?{open:reason==='dialog'}:{elements:{namedItem:()=>replacement}};
        resume();
      };
    },
    click: (id,dataset={}) => {
      const button={id,dataset,hasAttribute:()=>false,focus(){context.document.activeElement=this;}};
      return handlers.click({target:{closest:()=>button}});
    }, close:()=>{isOpen=false;closeHandlers.splice(0).forEach(fn=>fn());}, otherModal:()=>{isOpen=true;dialog='<h2>Other</h2>'},
    submit: (q,filters={},submitter=null) => handlers.submit({ target: { id: 'catalog-search', q,...filters }, submitter, preventDefault() {} }),
    inventorySubmit:(q,status,level='')=>handlers.submit({target:{id:'spell-inventory-search',q,status,level},preventDefault(){}}),
    draft:(name,value)=>handlers.input({target:{name,value,checked:name==='scope'&&value==='text',form:{id:'catalog-search'}}}),
    changeKind:value=>handlers.change({target:{name:'kind',value,form:{id:'catalog-search'}}}),
    detail: (index=0) => handlers.click({ target: { closest: () => ({ hasAttribute: () => true, dataset: { catalogEntry: String(index) } }) } }),
  };
}
test('embedded catalog delegates the title to the workspace and preserves search',()=>{
  const h=harness();
  assert.match(h.view(),/<h1>Справочник<\/h1>/);
  const embedded=h.view({showTitle:false});
  assert.doesNotMatch(embedded,/<h1>/);
  assert.match(embedded,/id="catalog-search"/);
  assert.match(embedded,/name="q"/);
  assert.match(embedded,/id="catalog-results"[^>]*tabindex="-1" aria-live="polite"/);
});

test('filter disclosure survives category rendering, closes with Escape and keeps the selected draft',()=>{
 const h=harness();
 assert.match(h.view(),/aria-controls="catalog-filter-panel" aria-expanded="false"/);
 assert.match(h.view(),/class="catalog-filter-panel"[^>]* hidden/);
 h.click('catalog-filter-toggle',{catalogDisclosure:'filter'});
 assert.equal(h.filterPanel.hidden,false);
 assert.equal(h.filterToggle['aria-expanded'],'true');
 h.click('',{catalogKind:'spell'});
 h.draft('school','evocation');
 assert.match(h.view(),/aria-controls="catalog-filter-panel" aria-expanded="true"/);
 h.escapeFilter();
 assert.equal(h.filterPanel.hidden,true);
 assert.equal(h.filterToggle['aria-expanded'],'false');
 assert.equal(h.filterRestored(),true);
 assert.match(h.view(),/value="evocation" selected/);
});

test('the spellbook shortcut belongs to the general catalog and spells',()=>{
  const h=harness();
  assert.match(h.view(),/class="catalog-footer".*К моей книге/);
  for (const kind of ['monster','item','mechanic','artifact']) {
    h.click('',{catalogKind:kind});
    assert.doesNotMatch(h.view(),/class="catalog-footer"|К моей книге/,kind);
  }
  h.click('',{catalogKind:'spell'});
  assert.match(h.view(),/class="catalog-footer".*К моей книге/);
});

const settle = () => new Promise(resolve => setImmediate(resolve));
function respond(request, payload) { request.resolve({ ok: true, json: async () => payload }); }
const entry = { kind: 'mechanic', name: { ru: '<img src=x onerror=alert(1)>', en: 'Test' }, source: { title: 'Fixture', usage: 'personal', url: 'javascript:alert(1)', version: '1', terms: '<script>unsafe</script>' }, text: '<b>plain text</b>' };
const coverage = { total: 1, referenceOnly: 0, personal: 1 };


test('applying compact filters moves focus only before another filter disclosure interaction',async()=>{
  for(const reopen of [false,true]){
    const h=harness();
    h.click('catalog-filter-toggle',{catalogDisclosure:'filter'});
    h.submit('',{kind:'spell',school:'illusion'},{id:'catalog-filter-apply'});
    assert.equal(h.filterPanel.hidden,true);
    assert.equal(h.filterRestored(),true);
    if(reopen){
      h.click('catalog-filter-toggle',{catalogDisclosure:'filter'});
      assert.equal(h.filterPanel.hidden,false);
    }
    respond(h.requests[0],{entries:[entry],total:1});
    respond(h.requests[1],coverage);
    await settle();
    assert.match(h.region.innerHTML,/id="catalog-result-heading"/);
    assert.deepEqual(h.movement.map(([action])=>action),reopen?[]:['focus','scroll']);
  }
});

test('catalog keeps previous results mounted and inactive while the draft query differs', async () => {
 const h=harness();
 const old={...entry,name:{ru:'Опознание',en:'Identify'}}, fresh={...entry,name:{ru:'Волшебная стрела',en:'Magic Missile'}};
 h.submit('Identify');
 respond(h.requests[0],{entries:[old],total:1});
 respond(h.requests[1],coverage);
 await settle();
 assert.match(h.region.innerHTML,/Опознание/);
 h.draft('q',' Magic Missile ');
 const previous=h.region.innerHTML;
 assert.match(previous,/Опознание/);
 assert.equal(h.searchStatus.textContent,'Запрос изменён');
 assert.equal(h.region['aria-busy'],'false');
 assert.equal(h.busyAction['aria-disabled'],'true');
 assert.equal(h.busyAction.tabindex,'-1');
 h.detail(0);
 assert.equal(h.dialog(),'');
 h.draft('q',' Identify ');
 assert.equal(h.region.innerHTML,previous);
 assert.equal(h.searchStatus.textContent,'');
 assert.equal(h.busyAction.hasAttribute('aria-disabled'),false);
 assert.equal(h.busyAction.hasAttribute('tabindex'),false);
 assert.equal(h.requests.length,2);
 h.submit('Identify');
 h.draft('q','Magic Missile');
 respond(h.requests[2],{entries:[old],total:1});
 respond(h.requests[3],coverage);
 await settle();
 assert.equal(h.region.innerHTML,previous);
 assert.equal(h.searchStatus.textContent,'Запрос изменён');
 h.submit('Magic Missile');
 assert.equal(h.region.innerHTML,previous);
 assert.equal(h.searchStatus.textContent,'Поиск…');
 assert.equal(h.region['aria-busy'],'true');
 h.detail(0);
 assert.equal(h.dialog(),'');
 respond(h.requests[4],{entries:[fresh],total:1});
 respond(h.requests[5],coverage);
 await settle();
 assert.match(h.region.innerHTML,/Волшебная стрела/);
 h.detail(0);
 assert.match(h.dialog(),/Волшебная стрела/);
});

test('catalog retry anchors focus before replacing the error with loading and results',async()=>{
 const h=harness();h.submit('rope',{kind:'item',rarity:'rare'});
 h.requests[0].reject(new Error('Offline'));respond(h.requests[1],coverage);await settle();
 assert.match(h.region.innerHTML,/Запрос и фильтры сохранены/);
 assert.doesNotMatch(h.region.innerHTML,/локальный сервер/);
 assert.match(h.region.innerHTML,/id="catalog-retry"/);
 h.click('catalog-retry');
 assert.equal(new URL(h.requests[2].url,'http://fixture').searchParams.get('rarity'),'rare');
 assert.equal(h.movement[0][0],'focus');assert.equal(h.movement[0][1].preventScroll,true);
 assert.doesNotMatch(h.region.innerHTML,/id="catalog-retry"/);
 respond(h.requests[2],{entries:[entry],total:1});respond(h.requests[3],coverage);await settle();
 assert.match(h.region.innerHTML,/id="catalog-result-heading"/);assert.equal(h.movement.length,1);
});
test('creature source coverage is bounded to named types and distinguishes prepared from installed',async()=>{
 const h=harness();h.submit('',{kind:'monster'});respond(h.requests[0],{entries:[],total:0});respond(h.requests[1],{...coverage,scopes:{srd51CreatureTypes:{fey:{expected:6,prepared:6,installed:0},plant:{expected:6,prepared:5,installed:3},construct:{expected:9,prepared:9,installed:5}}}});await settle();assert.match(h.typeRegion.innerHTML,/Охват выбранных типов SRD 5.1/);assert.match(h.view(),/Охват выбранных типов SRD 5.1/);assert.match(h.view(),/Феи: актуальных версий установлено 0, подготовлено 6 из 6/);assert.match(h.view(),/Растения: актуальных версий установлено 3, подготовлено 5 из 6/);assert.match(h.view(),/Конструкты: актуальных версий установлено 5, подготовлено 9 из 9/);assert.match(h.view(),/не полный бестиарий D&D/);h.submit('',{kind:'spell'});assert.doesNotMatch(h.view(),/Охват выбранных типов/);
});

test('challenge range draft survives rendering and paging, clears on category change and rejects reversed bounds before fetch',async()=>{
 const h=harness();h.changeKind('monster');h.draft('challengeMin','1/8');h.draft('challengeMax','2');assert.match(h.view(),/name="challengeMin"/);assert.match(h.view(),/name="challengeMax"/);assert.match(h.view(),/value="1\/8" selected/);assert.match(h.view(),/value="2" selected/);
 h.submit('',{kind:'monster',challengeMin:'1/8',challengeMax:'2',monsterType:'beast'});let params=new URL(h.requests[0].url,'http://local').searchParams;assert.equal(params.get('challengeMin'),'1/8');assert.equal(params.get('challengeMax'),'2');assert.equal(params.has('challenge'),false);respond(h.requests[0],{entries:[entry],total:21});respond(h.requests[1],coverage);await settle();h.click('catalog-next');params=new URL(h.requests[2].url,'http://local').searchParams;assert.equal(params.get('challengeMax'),'2');assert.equal(params.get('offset'),'20');
 h.draft('challengeMin','2');h.draft('challengeMax','1/4');const count=h.requests.length;h.submit('',{kind:'monster',challengeMin:'2',challengeMax:'1/4'});assert.equal(h.requests.length,count);assert.match(h.messages.at(-1),/не больше/);assert.match(h.view(),/value="1\/4" selected/);
 const invalid=h.view();
 assert.equal([...invalid.matchAll(/name="challenge(?:Min|Max)" aria-invalid="true" aria-describedby="catalog-challenge-range-error"/g)].length,2);
 assert.match(invalid,/id="catalog-challenge-range-error" class="visually-hidden">Опасность/);
 h.draft('challengeMax','2');
 const corrected=h.view();
 assert.doesNotMatch(corrected,/aria-invalid="true"/);
 assert.match(corrected,/id="catalog-challenge-range-error" class="visually-hidden" hidden/);
 assert.equal(h.requests.length,count);
 h.changeKind('spell');assert.doesNotMatch(h.view(),/name="challengeMin"|name="challengeMax"|id="catalog-challenge-range-error"/);h.submit('',{kind:'spell',level:'0',challengeMax:'2'});assert.doesNotMatch(h.requests[count].url,/challenge/);h.click('catalog-reset');assert.doesNotMatch(h.view(),/name="challengeMin"|name="challengeMax"/);
});

test('catalog cards expose useful safe summaries without opening a dialog or applying effects',async()=>{
 const h=harness();h.submit('');
 const cards=[{...entry,kind:'spell',spell:{level:5,school:'evocation',castingTime:'1 действие',ritual:true,concentration:true}},
 {...entry,kind:'monster',monster:{type:'elemental',challenge:'5',armorClass:15,hitPoints:90}},
 {...entry,kind:'item',item:{type:'ring',rarity:'rare',attunement:false}},
 {...entry,mechanic:{category:'<img onerror=bad>',effects:[]}}];
 respond(h.requests[0],{entries:cards,total:4});respond(h.requests[1],coverage);await settle();
 for(const value of ['5 круг','Ритуал','Концентрация','Класс доспеха','>15<','Хиты (базовые)','>90<','Не требуется','Редкий'])assert.ok(h.region.innerHTML.includes(value));
 assert.match(h.region.innerHTML,/&lt;img onerror=bad&gt;/);assert.doesNotMatch(h.region.innerHTML,/<img/);assert.equal(h.dialog(),'');assert.equal(h.additions.length,0);
});

test('bottom pagination preserves search, guards boundaries and duplicate clicks, then focuses new results',async()=>{
 const h=harness();h.close();h.submit('flame',{kind:'spell',level:'5'});respond(h.requests[0],{entries:[entry],total:21});respond(h.requests[1],coverage);await settle();
 assert.match(h.region.innerHTML,/catalog-next-bottom/);assert.match(h.region.innerHTML,/1 \/ 2/);
 h.click('catalog-prev-bottom');assert.equal(h.requests.length,2);
 h.click('catalog-next-bottom');h.click('catalog-next-bottom');assert.equal(h.requests.length,4);assert.match(h.region.innerHTML,/1 \/ 2/);assert.equal(h.searchStatus.textContent,'Поиск…');assert.match(h.requests[2].url,/q=flame/);assert.match(h.requests[2].url,/level=5/);assert.match(h.requests[2].url,/offset=20/);
 respond(h.requests[2],{entries:[entry],total:21});respond(h.requests[3],coverage);await settle();assert.match(h.region.innerHTML,/2 \/ 2/);assert.equal(h.movement.length,2);assert.equal(h.movement[0][0],'focus');assert.equal(h.movement[1][0],'scroll');
 h.click('catalog-next-bottom');assert.equal(h.requests.length,4);h.click('catalog-prev-bottom');assert.match(h.requests[4].url,/offset=0/);
});

test('paging leaves focus with an open dialog, a later control or a superseding search',async()=>{
 for(const mode of ['dialog','search-focus','new-search']){
 const h=harness();h.submit('');respond(h.requests[0],{entries:[entry],total:21});respond(h.requests[1],coverage);await settle();h.click('catalog-next-bottom');
 if(mode==='dialog')h.otherModal();
 if(mode==='search-focus')h.focusId('search-field');
 if(mode==='new-search'){h.close();h.submit('new');respond(h.requests[4],{entries:[entry],total:1});respond(h.requests[5],coverage);await settle();}
 respond(h.requests[2],{entries:[entry],total:21});respond(h.requests[3],coverage);await settle();assert.equal(h.movement.length,0);
 }
});

test('mechanic section filters retain drafts, page requests and display safe section labels',async()=>{
 const h=harness();h.changeKind('mechanic');assert.match(h.region.innerHTML,/name="mechanicCategory"/);assert.match(h.region.innerHTML,/Накладывание заклинаний/);
 h.draft('mechanicCategory','spellcasting');assert.match(h.view(),/value="spellcasting" selected/);
 h.submit('',{kind:'mechanic',mechanicCategory:'spellcasting'});assert.match(h.requests[0].url,/mechanicCategory=spellcasting/);
 respond(h.requests[0],{entries:[{...entry,mechanic:{category:'spellcasting',effects:['Rule']}}],total:25});respond(h.requests[1],coverage);await settle();
 h.detail();assert.match(h.dialog(),/catalog-reader-edition">Механики · D&D 2014/);assert.match(h.dialog(),/Накладывание заклинаний/);h.click('catalog-next');assert.match(h.requests[2].url,/offset=20/);assert.match(h.requests[2].url,/mechanicCategory=spellcasting/);
 h.changeKind('item');assert.doesNotMatch(h.view(),/name="mechanicCategory"/);h.submit('',{kind:'item',itemType:'ring'});assert.doesNotMatch(h.requests[4].url,/mechanicCategory/);
});

test('CC material shows license, escaped attribution and translation changes', async () => {
  const h = harness(); h.submit('');
  const licensed = { ...entry, source: { ...entry.source, usage: 'cc-by-4.0', attribution: '<b>Author</b>', changes: '<script>Translation</script>' } };
  respond(h.requests[0], { entries: [licensed], total: 1 }); respond(h.requests[1], { ...coverage, personal: 0, openlyLicensed: 1 });
  await settle(); h.detail();
  assert.doesNotMatch(h.region.innerHTML, /Открытый материал · CC BY 4.0/);assert.match(h.dialog(), /Открытый материал · CC BY 4.0/);
  assert.match(h.view(), /CC BY 4.0: 1/);
  assert.match(h.dialog(), /&lt;b&gt;Author/);
  assert.match(h.dialog(), /&lt;script&gt;Translation/);
  assert.doesNotMatch(h.dialog(), /<script>|Личный импорт|Только ссылка/);
});

test('late catalog responses cannot replace newer search results', async () => {
  const h = harness(); h.submit('old'); h.submit('new');
  respond(h.requests[2], { entries: [entry], total: 1 }); respond(h.requests[3], coverage);
  await settle();
  const current = h.region.innerHTML;
  respond(h.requests[0], { entries: [], total: 0 }); respond(h.requests[1], coverage);
  await settle();
  assert.equal(h.region.innerHTML, current);
  assert.match(current, /&lt;img/);
  assert.doesNotMatch(current, /<img/);
  h.detail();
  assert.match(h.dialog(), /&lt;b&gt;plain text/);
  assert.doesNotMatch(h.dialog(), /href=|<script>/);
});

test('catalog failure offers retry; empty search differs from empty database; file demo does not fetch', async () => {
  const h = harness(); h.submit('missing');
  h.requests[0].reject(new Error('offline')); respond(h.requests[1], coverage);
  await settle(); assert.match(h.region.innerHTML, /Повторить/);
  h.submit('missing'); respond(h.requests[2], { entries: [], total: 0 }); respond(h.requests[3], coverage);
  await settle(); assert.match(h.region.innerHTML, /Ничего не найдено/);
  h.submit(''); respond(h.requests[4], { entries: [], total: 0 }); respond(h.requests[5], coverage);
  await settle(); assert.match(h.region.innerHTML, /Каталог пока пуст/);
  const demo = harness('file:'); assert.match(demo.view(), /автономная демонстрация/);
  assert.equal(demo.requests.length, 0); assert.equal(demo.tasks.length, 0);
});

test('item and artifact cards pass the selected entry to the inventory form', async () => {
  for (const kind of ['item', 'artifact']) {
    const h = harness(); h.submit('');
    const item = { ...entry, kind, id: 'personal:' + kind };
    respond(h.requests[0], { entries: [item], total: 1 }); respond(h.requests[1], coverage);
    await settle(); h.detail();
    assert.match(h.dialog(), /catalog-add-inventory/);
    h.region.onclick();
    assert.equal(h.additions[0].id, item.id);
  }
});


test('catalog card uses distinct add and edit actions backed by the current spellbook', async () => {
  const h = harness('http:',true); h.submit('spell',{kind:'spell'});
  const spells = [
    { ...entry, kind: 'spell', id: 'test:prepared', name: {ru:'Луч',en:'Ray'} },
    { ...entry, kind: 'spell', id: 'test:new', name: {ru:'Щит',en:'Shield'} },
    { ...entry, kind: 'spell', id: 'test:permanent', name: {ru:'Свет',en:'Light'} }
  ];
  respond(h.requests[0], { entries: spells, total: spells.length }); respond(h.requests[1], coverage);
  const edit={catalogBook:'0',catalogBookId:spells[0].id};
  await settle();
  h.click('',edit); assert.equal(h.edits.length,0);
  h.requests.find(request=>request.book).resolve({entries:[
    {catalogId:spells[0].id,status:'prepared'},
    {catalogId:spells[2].id,status:'prepared',alwaysPrepared:true}
  ]});
  await settle();
  assert.match(h.region.innerHTML,/data-catalog-book="0"[^>]+aria-label="Изменить отметку: Луч".*data-ui-icon="note"/);
  assert.match(h.region.innerHTML,/data-catalog-book="1"[^>]+aria-label="В книгу заклинаний: Щит".*data-ui-icon="add"/);
  assert.doesNotMatch(h.region.innerHTML,/data-catalog-book="2"/);
  h.click('',edit);
  h.click('',{catalogBook:'1',catalogBookId:spells[1].id});
  h.click('',{catalogBook:'2',catalogBookId:spells[2].id});
  h.click('',{catalogBook:'0',catalogBookId:spells[1].id});
  h.setCharacterAllowed(false); h.click('',edit);
  h.setCharacterAllowed(true); h.setOwner('other:1'); h.click('',edit);
  assert.deepEqual(h.edits,['prepared',null]);
  assert.deepEqual(h.marks,[]);
});

test('catalog cards and list distinguish two spells with the same Russian name',async()=>{
  const h=harness('http:',true);h.submit('Маскировка',{kind:'spell'});
  const spells=[
    {...entry,kind:'spell',id:'srd:disguise',name:{ru:'Маскировка',en:'Disguise Self'},spell:{level:1}},
    {...entry,kind:'spell',id:'srd:seeming',name:{ru:'Маскировка',en:'Seeming'},spell:{level:5}}
  ];
  respond(h.requests[0],{entries:spells,total:spells.length});respond(h.requests[1],coverage);
  await settle();
  h.requests.find(request=>request.book).resolve({entries:[{catalogId:spells[0].id,status:'prepared'}]});
  await settle();
  assert.match(h.region.innerHTML,/data-catalog-entry="0" aria-label="Открыть: Маскировка · 1 круг"/);
  assert.match(h.region.innerHTML,/data-catalog-entry="1" aria-label="Открыть: Маскировка · 5 круг"/);
  assert.match(h.region.innerHTML,/data-catalog-book="0"[^>]+aria-label="Изменить отметку: Маскировка · 1 круг"/);
  assert.match(h.region.innerHTML,/data-catalog-book="1"[^>]+aria-label="В книгу заклинаний: Маскировка · 5 круг"/);
  h.click('',{catalogLayout:'list'});
  assert.match(h.region.innerHTML,/class="entry-primary" data-catalog-entry="0" aria-label="Открыть: Маскировка · 1 круг"/);
  assert.match(h.region.innerHTML,/class="entry-primary" data-catalog-entry="1" aria-label="Открыть: Маскировка · 5 круг"/);
});

test('description editor waits for the current spell status and stays disabled when unavailable', async () => {
  const h = harness('http:',true); h.submit('spell',{kind:'spell'});
  const spell = { ...entry, kind: 'spell', id: 'test:spell' };
  respond(h.requests[0], { entries: [spell], total: 1 }); respond(h.requests[1], coverage);
  await settle(); h.detail();
  assert.match(h.dialog(), /id="catalog-add-spell" disabled/);
  h.requests.find(request=>request.book).resolve({entries:[{catalogId:spell.id,status:'prepared'}]});
  await settle();
  const editor=h.spellControls['catalog-add-spell'];
  assert.equal(editor.textContent,'Изменить отметку…');
  assert.equal(editor.disabled,false);
  editor.onclick();
  h.setOwner('other:1'); editor.onclick();
  assert.equal(h.additions[0].id,spell.id);
  assert.deepEqual(h.edits,['prepared']);
  assert.deepEqual(h.marks,[]);
});


test('linked catalog cards use stable IDs, preserve search and return to the parent card',async()=>{
 const h=harness(),parent={...entry,id:'test:parent',links:['test:child']},child={...entry,id:'test:child',links:[],name:{ru:'Child',en:'Child'}};
 h.submit('parent');respond(h.requests[0],{entries:[parent],total:1});respond(h.requests[1],coverage);await settle();h.detail();
 assert.match(h.requests[2].url,/id=test%3Aparent/);respond(h.requests[2],{entry:parent,related:[{id:child.id,name:{ru:'<b>Child',en:'Child'}}]});await settle();assert.match(h.region.innerHTML,/&lt;b&gt;Child/);
 h.click('',{catalogRelated:child.id});respond(h.requests[3],{entry:child,related:[]});await settle();assert.match(h.dialog(),/Child/);assert.match(h.dialog(),/catalog-detail-back/);assert.match(h.view(),/value="parent"/);
 h.click('catalog-detail-back');assert.match(h.dialog(),/&lt;img/);assert.doesNotMatch(h.dialog(),/catalog-detail-back/);
});

test('a failed linked card keeps the existing actions and can retry the exact ID',async()=>{
 const h=harness(),parent={...entry,id:'test:parent',links:['test:child']};
 const child={...entry,id:'test:child',links:[],name:{ru:'Child',en:'Child'}};
 h.submit('parent');
 respond(h.requests[0],{entries:[parent],total:1});respond(h.requests[1],coverage);
 await settle();h.detail();
 respond(h.requests[2],{entry:parent,related:[child]});await settle();
 const links=h.region.innerHTML;

 h.click('',{catalogRelated:child.id});
 assert.equal(h.region.innerHTML,links);
 assert.equal(h.region['aria-busy'],'true');
 h.click('',{catalogRelated:child.id});
 assert.equal(h.requests.length,4);

 h.requests[3].reject(Error('temporarily unavailable'));await settle();
 assert.equal(h.region.innerHTML,links);
 assert.equal(h.region['aria-busy'],'false');
 assert.match(h.region.textContent,/Выбери эту связь ещё раз/);
 h.click('',{catalogRelated:child.id});
 assert.equal(h.requests[4].url,h.requests[3].url);
 respond(h.requests[4],{entry:child,related:[]});await settle();
 assert.match(h.dialog(),/catalog-detail-back/);
 assert.match(h.dialog(),/Child/);
 assert.match(h.view(),/value="parent"/);
});

test('optional catalog relations belong to the response entry and survive navigation without changing its links',async()=>{
 const h=harness(), {related}=h.separateRelated();
 const parent={...entry,id:'test:parent',links:[],text:'Parent'};
 const child={...entry,id:'test:child',links:[],name:{ru:'Child',en:'Child'}};
 h.submit('parent');
 respond(h.requests[0],{entries:[parent],total:1,relatedHints:[parent.id]});respond(h.requests[1],coverage);
 await settle();h.detail();
 assert.match(h.dialog(),/catalog-links-title/);
 respond(h.requests[2],{entry:structuredClone(parent),related:[child]});await settle();
 assert.match(related.innerHTML,/data-catalog-related="test:child"/);
 assert.deepEqual(parent.links,[]);
 h.click('',{catalogRelated:child.id});
 respond(h.requests[3],{entry:child,related:[]});await settle();
 assert.match(h.dialog(),/Child/);
 h.click('catalog-detail-back');await settle();
 assert.match(related.innerHTML,/data-catalog-related="test:child"/);

 h.close();h.submit('same ID with a personal entry');
 const personal={...parent,text:'Personal card'};
 respond(h.requests[4],{entries:[personal],total:1});respond(h.requests[5],coverage);
 await settle();h.detail();
 assert.doesNotMatch(h.dialog(),/catalog-links-title/);
 assert.equal(h.requests.length,6);
});

test('retry of the linked list requests the parent until links are available',async()=>{
 const h=harness(),parent={...entry,id:'test:parent',links:['test:child']};
 h.submit('parent');
 respond(h.requests[0],{entries:[parent],total:1});respond(h.requests[1],coverage);
 await settle();h.detail();
 h.requests[2].reject(Error('temporarily unavailable'));await settle();
 assert.match(h.region.innerHTML,/id="catalog-related-retry"/);
 const retryMarkup=h.region.innerHTML;
 const query=h.region.querySelector;
 h.region.querySelector=function(selector){return selector==='#catalog-related-retry'&&this.innerHTML===retryMarkup?h.busyAction:query.call(this,selector);};
 h.click('catalog-related-retry');
 h.click('catalog-related-retry');
 assert.equal(h.requests.length,4);
 assert.equal(h.requests[3].url,h.requests[2].url);
 h.requests[3].reject(Error('still unavailable'));await settle();
 assert.equal(h.region.innerHTML,retryMarkup);
 h.click('catalog-related-retry');
 assert.equal(h.requests[4].url,h.requests[2].url);
 respond(h.requests[4],{entry:parent,related:[{id:'test:child',name:{ru:'Child',en:'Child'}}]});
 await settle();
 assert.match(h.region.innerHTML,/data-catalog-related="test:child"/);
});

test('a refreshed game releases the linked button and ignores its old response',async()=>{
 const h=harness('http:',true),{related,feedback}=h.separateRelated(),parent={...entry,kind:'mechanic',id:'test:parent',links:['test:child']};
 const child={...entry,id:'test:child',links:[],name:{ru:'Child',en:'Child'}};
 h.submit('parent');respond(h.requests[0],{entries:[parent],total:1});respond(h.requests[1],coverage);
 await settle();h.detail();
 respond(h.requests[2],{entry:parent,related:[child]});await settle();
 const links=related.innerHTML;
 h.click('',{catalogRelated:child.id});
 const stale=h.requests[3];
 h.setOwner('hero:1');h.updateResources();
 assert.equal(related.innerHTML,links);
 assert.equal(related.getAttribute('aria-busy'),'false');
 assert.match(feedback.textContent,/Данные игры обновились/);

 h.click('',{catalogRelated:child.id});
 const current=h.requests.at(-1);
 assert.notEqual(current,stale);
 assert.equal(current.url,stale.url);
 respond(stale,{entry:{...child,name:{ru:'Old card',en:'Old card'}},related:[]});await settle();
 assert.doesNotMatch(h.dialog(),/Old card/);
 assert.equal(related.getAttribute('aria-busy'),'true');
 respond(current,{entry:child,related:[]});await settle();
 assert.match(h.dialog(),/Child/);
});

test('a refreshed game keeps the visible optional relation actionable',async()=>{
 const h=harness('http:',true),{related}=h.separateRelated(),parent={...entry,id:'test:parent',links:[]};
 const child={...entry,id:'test:child',links:[],name:{ru:'Child',en:'Child'}};
 h.submit('parent');
 respond(h.requests[0],{entries:[parent],total:1,relatedHints:[parent.id]});respond(h.requests[1],coverage);
 await settle();h.detail();
 respond(h.requests[2],{entry:parent,related:[child]});await settle();
 const links=related.innerHTML;
 assert.match(links,/data-catalog-related="test:child"/);
 h.setOwner('hero:1');h.updateResources();
 assert.equal(related.innerHTML,links);
 h.click('',{catalogRelated:child.id});
 const request=h.requests.at(-1);
 assert.match(request.url,/id=test%3Achild/);
 respond(request,{entry:child,related:[]});await settle();
 assert.match(h.dialog(),/catalog-detail-back/);
 assert.match(h.dialog(),/Child/);
});

test('a late linked list from the previous revision does not replace newer related links',async()=>{
 const h=harness('http:',true),{related,feedback}=h.separateRelated(),parent={...entry,kind:'mechanic',id:'test:parent',links:['test:child']};
 const child={...entry,id:'test:child',links:[],name:{ru:'New link',en:'New link'}};
 h.submit('parent');respond(h.requests[0],{entries:[parent],total:1});respond(h.requests[1],coverage);
 await settle();h.detail();
 const stale=h.requests[2];
 h.setOwner('hero:1');h.updateResources();
 assert.equal(related.getAttribute('aria-busy'),'false');
 assert.match(related.innerHTML,/id="catalog-related-retry"/);
 h.click('catalog-related-retry');
 const current=h.requests.at(-1);
 assert.notEqual(current,stale);
 assert.equal(current.url,stale.url);
 respond(current,{entry:parent,related:[child]});await settle();
 respond(stale,{entry:parent,related:[{...child,name:{ru:'Old link',en:'Old link'}}]});await settle();
 h.click('',{catalogRelated:child.id});respond(h.requests.at(-1),{entry:child,related:[]});await settle();
 h.click('catalog-detail-back');await settle();
 assert.match(related.innerHTML,/New link/);
 assert.doesNotMatch(related.innerHTML,/Old link/);
});


test('retry returns to the same linked rule unless the link or focus has moved',async()=>{
 for(const outcome of ['retained','removed','focus-moved']){
  const h=harness('http:',true),{related}=h.separateRelated();
  const first={...entry,id:'test:first',links:[],name:{ru:'Первое',en:'First'}};
  const chosen={...entry,id:'test:chosen',links:[],name:{ru:'Выбранное',en:'Selected'}};
  const parent={...entry,id:'test:parent',links:[first.id,chosen.id]};
  const retry={id:'catalog-related-retry'};
  const focused=[];
  const controls=[first,chosen].map(item=>({dataset:{catalogRelated:item.id},focus:()=>focused.push(item.id)}));
  const otherQuery=related.querySelector;
  related.querySelector=selector=>selector==='#catalog-related-retry'
   ? related.innerHTML.includes('catalog-related-retry')?retry:null : otherQuery(selector);
  related.querySelectorAll=selector=>selector==='[data-catalog-related]'
   ? controls.filter(button=>related.innerHTML.includes('data-catalog-related="'+button.dataset.catalogRelated+'"')) : [];
  h.submit('parent');
  respond(h.requests[0],{entries:[parent],total:1});respond(h.requests[1],coverage);
  await settle();
  h.detail();
  respond(h.requests[2],{entry:parent,related:[first,chosen]});await settle();
  h.click('',{catalogRelated:chosen.id});
  respond(h.requests.at(-1),{entry:chosen,related:[]});await settle();
  h.setOwner('hero:1');h.updateResources();
  h.click('catalog-detail-back');
  h.requests.at(-1).reject(new Error('no connection'));await settle();
  assert.match(related.innerHTML,/catalog-related-retry/);
  h.focusNode(retry);h.click('catalog-related-retry');
  if(outcome==='focus-moved')h.focusNode({id:'catalog-source-title'});
  respond(h.requests.at(-1),{entry:parent,related:outcome==='removed'?[first]:[first,chosen]});
  await settle();
  const expected=outcome==='retained'?[chosen.id]:outcome==='removed'?[first.id]:[];
  assert.deepEqual(focused,expected);
 }
});




test('nested spell editor restores the original reader on cancel and receipt',async()=>{
 const h=harness('http:',true),child={...entry,id:'test:spell',kind:'spell',name:{ru:'Заклинание',en:'Spell'},links:[]};
 const parent={...entry,id:'test:parent',links:[child.id]};
 h.submit('parent');respond(h.requests[0],{entries:[parent],total:1});respond(h.requests[1],coverage);
 await settle();h.detail();respond(h.requests.at(-1),{entry:parent,related:[child]});await settle();
 h.click('',{catalogRelated:child.id});respond(h.requests.at(-1),{entry:child,related:[]});await settle();
 const book=()=>h.requests.filter(request=>request.book);
 book().at(-1).resolve({entries:[]});await settle();
 const {'catalog-add-spell':edit,'catalog-book-status':status}=h.spellControls;
 edit.onclick();
 const cancel=h.editRoutes.at(-1).returnToCard.cancel;
 h.readerSize(341);
 assert.ok(cancel());
 assert.match(h.dialog(),/catalog-detail-back/);
 assert.equal(h.activeId(),'catalog-add-spell');
 assert.equal(edit.style.scrollMarginTop,'405px');
 assert.equal(edit.scrollOptions.block,'start');
 assert.equal(book().length,1);
 edit.onclick();
 const save=h.editRoutes.at(-1).returnToCard.saved;
 h.setOwner('hero:1');h.updateResources();
 assert.ok(save([{catalogId:child.id,status:'prepared'}]));
 assert.match(status.textContent,/Подготовлено/);
 assert.equal(h.activeId(),'catalog-book-status');
 assert.equal(status.style.scrollMarginTop,'405px');
 assert.equal(status.scrollOptions.block,'start');
 assert.match(h.dialog(),/catalog-detail-back/);
 assert.equal(book().length,1);

 edit.onclick();
 const late=h.editRoutes.at(-1).returnToCard.saved;
 h.setOwner('other:1','other-user');
 assert.equal(late([]),false);
});


test('nested spell actions use the confirmed book and stay disabled if a required reread fails',async()=>{
 for(const mode of ['receipt','reread','unavailable']){
  const h=harness('http:',true),child={...entry,id:'test:spell',kind:'spell',name:{ru:'Заклинание',en:'Spell'},links:[]};
  const parent={...entry,id:'test:parent',links:[child.id]};
  h.separateRelated();
  h.submit('parent');respond(h.requests[0],{entries:[parent],total:1});respond(h.requests[1],coverage);
  await settle();h.detail();respond(h.requests.at(-1),{entry:parent,related:[child]});await settle();
  h.click('',{catalogRelated:child.id});respond(h.requests.at(-1),{entry:child,related:[]});await settle();
  const book=()=>h.requests.filter(request=>request.book);
  book().at(-1).resolve({entries:[]});await settle();
  const {'catalog-known':learn,'catalog-prepared':prepare,'catalog-add-spell':edit,'catalog-book-status':status}=h.spellControls;
  const completion=Promise.withResolvers();
  h.setSpellResult(()=>completion.promise);
  h.focusNode(learn);
  const saving=learn.onclick();
  assert.equal(h.activeId(),'catalog-book-status');
  assert.match(status.textContent,/Сохраняем/);
  assert.ok([learn,prepare,edit].every(button=>button.disabled));
  h.setOwner('hero:1');h.updateResources();
  const saved={catalogId:child.id,status:'known'};
  completion.resolve(mode==='receipt'?[saved]:undefined);
  await saving;
  if(mode==='receipt'){
   assert.equal(book().length,1);
  }else{
   assert.equal(book().length,2);
   if(mode==='reread')book().at(-1).resolve({entries:[saved]});
   else book().at(-1).reject(new Error('no connection'));
   await settle();
  }
  assert.equal(learn.disabled,true);
  assert.equal(prepare.disabled,mode==='unavailable');
  assert.equal(edit.disabled,mode==='unavailable');
  assert.match(status.textContent,mode==='unavailable'?/Книга недоступна/:/Изучено/);
  assert.equal(h.isDialogOpen(),true);
  assert.equal(h.activeId(),'catalog-book-status');
  assert.equal(h.marks.length,1);
 }
});


test('late linked material cannot reopen closed dialog or replace another form',async()=>{
 const parent={...entry,id:'test:parent',links:['test:child']};
 for(const leave of ['close','otherModal']){
  const h=harness();h.submit('');respond(h.requests[0],{entries:[parent],total:1});respond(h.requests[1],coverage);await settle();h.detail();respond(h.requests[2],{entry:parent,related:[{id:'test:child',name:{ru:'Child',en:'Child'}}]});await settle();
  h.click('',{catalogRelated:'test:child'});h[leave]();const before=h.dialog();respond(h.requests[3],{entry:{...entry,id:'test:child',links:[],name:{ru:'New card',en:'New'}},related:[]});await settle();assert.equal(h.dialog(),before);
 }
});


test('bundled preview does not install; failed delivery retries the reviewed version and refreshes catalog',async()=>{
 const h=harness();h.click('catalog-bundled');assert.equal(h.requests.length,1);assert.equal(h.requests[0].url,'/api/catalog/bundled');
 respond(h.requests[0],{version:'reviewed-version',total:26,added:11,unchanged:15,categories:{mechanic:16,spell:2,monster:2,item:5,artifact:1}});await settle();assert.match(h.dialog(),/Добавится: 11/);assert.equal(h.requests.length,1);
 const first=h.region.onclick();h.region.onclick();assert.equal(h.requests.length,2);h.requests[1].reject(new Error('lost response'));await first;assert.match(h.region.textContent,/Повтор безопасен/);assert.equal(h.region.disabled,false);
 const retry=h.region.onclick();respond(h.requests[2],{added:0,unchanged:26});await settle();assert.match(h.dialog(),/Подборка установлена/);
 respond(h.requests[3],{entries:[],total:26});respond(h.requests[4],{total:26,openlyLicensed:25,referenceOnly:1,personal:0});await retry;assert.match(h.view(),/В базе: 26/);
});

test('bundled preview arriving after another form cannot replace it',async()=>{
 const h=harness();h.click('catalog-bundled');h.otherModal();respond(h.requests[0],{version:'version',total:26,added:26,unchanged:0,categories:{}});await settle();assert.equal(h.dialog(),'<h2>Other</h2>');
});

test('structured search preserves filters across cards and paging, resets page on new search',async()=>{
 const h=harness();h.submit('test',{kind:'spell',level:'0'});assert.match(h.requests[0].url,/level=0/);
 respond(h.requests[0],{entries:[{...entry,kind:'spell',id:'test:zero'}],total:25});respond(h.requests[1],coverage);await settle();
 h.detail();assert.match(h.view(),/value="0" selected/);h.click('catalog-next');assert.match(h.requests[2].url,/offset=20/);assert.match(h.requests[2].url,/level=0/);
 h.submit('',{kind:'monster',challengeMin:'1/4',level:'0'});assert.match(h.requests[4].url,/offset=0/);assert.match(h.requests[4].url,/challengeMin=1%2F4/);assert.doesNotMatch(h.requests[4].url,/level=/);
 h.click('catalog-reset');assert.doesNotMatch(h.requests[6].url,/kind=|level=|challenge=|rarity=/);assert.match(h.requests[6].url,/offset=0/);
});
test('class filters present explicit Tasha variants and keep them through paging',async()=>{
 const h=harness();
 h.submit('',{kind:'spell'});
 assert.doesNotMatch(h.view(),/value="wizard-tce"/);
 const filters={spellClassVariants:[{id:'wizard-tce',classId:'wizard',source:'tce'}],spellSubclasses:[{id:'wizard-test',classId:'wizard',name:'Учебный подкласс'}]};
 respond(h.requests[0],{entries:[entry],total:21});
 respond(h.requests[1],{...coverage,filters});
 await settle();
 assert.match(h.view(),/value="wizard-tce">Волшебник с опциями Tasha<\/option>/);
 h.submit('',{kind:'spell',spellClass:'wizard-tce',sort:'level-desc'});
 const submitted=new URL(h.requests[2].url,'http://localhost').searchParams;
 assert.equal(submitted.get('spellClass'),'wizard-tce');
 assert.equal(submitted.get('sort'),'level-desc');
 assert.match(h.view(),/value="wizard-tce" selected/);
 assert.doesNotMatch(h.view(),/value="wizard-test"/);
 respond(h.requests[2],{entries:[entry],total:24});
 respond(h.requests[3],{...coverage,filters});
 await settle();
 h.click('catalog-next');
 assert.match(h.requests[4].url,/spellClass=wizard-tce/);
 assert.match(h.requests[4].url,/offset=20/);
 h.click('catalog-reset');
 assert.doesNotMatch(h.requests[6].url,/spellClass=/);
});

test('category change exposes only applicable control without applying or losing draft search',()=>{
 const h=harness();h.changeKind('spell');assert.match(h.region.innerHTML,/name="level"/);assert.match(h.region.innerHTML,/Заговор/);h.changeKind('monster');assert.match(h.region.innerHTML,/1\/8/);assert.doesNotMatch(h.region.innerHTML,/name="level"/);h.changeKind('item');assert.match(h.region.innerHTML,/name="rarity"/);h.changeKind('artifact');assert.match(h.region.innerHTML,/Тип артефакта/);assert.doesNotMatch(h.region.innerHTML,/name="rarity"|name="challengeMin"/);assert.equal(h.requests.length,0);
});

test('monster type and size drafts survive rerender, apply together and clear when leaving bestiary',async()=>{
 const h=harness();h.changeKind('monster');h.draft('monsterType','beast');h.draft('size','medium');h.draft('challengeMin','1/8');
 assert.match(h.view(),/value="beast" selected/);assert.match(h.view(),/value="medium" selected/);assert.equal(h.requests.length,0);
 h.submit('',{kind:'monster',monsterType:'beast',size:'medium',challengeMin:'1/8',school:'illusion'});
 const query=new URL(h.requests[0].url,'http://localhost').searchParams;assert.equal(query.get('monsterType'),'beast');assert.equal(query.get('size'),'medium');assert.equal(query.get('challengeMin'),'1/8');assert.equal(query.has('school'),false);
 respond(h.requests[0],{entries:[entry],total:21});respond(h.requests[1],coverage);await settle();h.click('catalog-next');assert.match(h.requests[2].url,/monsterType=beast/);assert.match(h.requests[2].url,/size=medium/);assert.match(h.requests[2].url,/offset=20/);
 h.changeKind('spell');assert.doesNotMatch(h.view(),/name="monsterType"|name="size"/);h.submit('',{kind:'spell',monsterType:'beast',size:'medium'});assert.doesNotMatch(h.requests[4].url,/monsterType=|size=/);
 h.click('catalog-reset');h.changeKind('monster');assert.doesNotMatch(h.view(),/value="beast" selected|value="medium" selected/);
});

test('item filters retain explicit no-attunement through drafts, submit and pagination',async()=>{
 const h=harness();h.changeKind('item');h.draft('itemType','ring');h.draft('attunement','false');assert.match(h.view(),/value="ring" selected/);assert.match(h.view(),/value="false" selected/);
 h.submit('',{kind:'item',itemType:'ring',attunement:'false',rarity:'uncommon',size:'medium'});
 assert.match(h.requests[0].url,/itemType=ring/);assert.match(h.requests[0].url,/attunement=false/);assert.doesNotMatch(h.requests[0].url,/size=/);
 respond(h.requests[0],{entries:[entry],total:21});respond(h.requests[1],coverage);await settle();h.click('catalog-next');assert.match(h.requests[2].url,/attunement=false/);
 h.submit('',{kind:'artifact',itemType:'ring',attunement:'false',rarity:'rare',sort:'item-type',source:'SRD'});
 const artifactParams=new URL(h.requests[4].url,'http://fixture').searchParams;
 assert.equal(artifactParams.get('itemType'),'ring');assert.equal(artifactParams.get('attunement'),'false');
 assert.equal(artifactParams.get('source'),'SRD');assert.equal(artifactParams.get('sort'),'item-type');
 assert.equal(artifactParams.has('rarity'),false);
 h.click('catalog-reset');assert.doesNotMatch(h.view(),/name="itemType"|name="attunement"/);
});

test('spell-specific filters preserve false through paging and rerender, then clear on category change and reset',async()=>{
 const h=harness();h.submit('',{kind:'spell',level:'1',school:'divination',ritual:'true',concentration:'false'});
 const params=new URL(h.requests[0].url,'http://localhost').searchParams;assert.equal(params.get('school'),'divination');assert.equal(params.get('concentration'),'false');assert.equal(params.get('ritual'),'true');
 respond(h.requests[0],{entries:[entry],total:21});respond(h.requests[1],coverage);await settle();assert.match(h.view(),/value="divination" selected/);assert.match(h.view(),/value="false" selected/);
 h.click('catalog-next');assert.match(h.requests[2].url,/concentration=false/);assert.match(h.requests[2].url,/offset=20/);
 h.submit('',{kind:'monster',school:'divination',ritual:'true',concentration:'false'});assert.doesNotMatch(h.requests[4].url,/school=|ritual=|concentration=/);
 h.click('catalog-reset');assert.doesNotMatch(h.requests[6].url,/school=|ritual=|concentration=/);
 h.changeKind('spell');assert.match(h.region.innerHTML,/name="school"/);assert.match(h.region.innerHTML,/name="ritual"/);assert.match(h.region.innerHTML,/name="concentration"/);assert.doesNotMatch(h.region.innerHTML,/selected/);
});

test('unfinished catalog filters survive a theme rerender without searching or leaking across categories',async()=>{
 const h=harness();h.submit('saved',{kind:'spell',level:'1'});respond(h.requests[0],{entries:[entry],total:1});respond(h.requests[1],coverage);await settle();
 h.draft('q','<draft>');h.draft('school','illusion');h.draft('concentration','false');assert.match(h.view(),/value="&lt;draft&gt;"/);assert.match(h.view(),/value="illusion" selected/);assert.match(h.view(),/value="false" selected/);assert.equal(h.requests.length,2);
 h.changeKind('monster');assert.match(h.view(),/data-catalog-kind="monster" aria-pressed="true"/);assert.match(h.view(),/value="&lt;draft&gt;"/);assert.doesNotMatch(h.view(),/name="school"|name="concentration"/);
 h.draft('challengeMin','1/4');assert.match(h.view(),/value="1\/4" selected/);h.click('catalog-reset');assert.doesNotMatch(h.view(),/draft|data-catalog-kind="monster" aria-pressed="true"|name="challengeMin"/);
});

test('structured cards show useful values, negative modifiers and escape imported fields',async()=>{
 const cases=[{kind:'spell',spell:{level:0,school:'illusion',castingTime:'<cast>',range:{type:'feet',feet:30},components:['S','M'],duration:'1 минута',concentration:false,ritual:false}}, {kind:'monster',monster:{size:'small',type:'humanoid',armorClass:12,hitPoints:5,challenge:'1/8',xp:25,speed:{walk:30},abilities:{str:7,dex:15,con:9,int:8,wis:7,cha:8}}},{kind:'item',item:{type:'potion',rarity:'common',attunement:false,healing:{diceCount:2,diceSides:4,bonus:2}}},{kind:'artifact',artifact:{type:'wondrous',attunement:true,charges:{max:7,recharge:'<recharge>'}}}];
 for(const fields of cases){const h=harness();h.submit('');respond(h.requests[0],{entries:[{...entry,...fields}],total:1});respond(h.requests[1],coverage);await settle();h.detail();assert.match(h.dialog(),/Характеристики/);assert.doesNotMatch(h.dialog(),/<cast>|<recharge>/);if(fields.monster){assert.match(h.dialog(),/7 \(-2\)/);assert.match(h.dialog(),/1\/8/);}if(fields.spell){assert.match(h.dialog(),/Заговор/);assert.match(h.dialog(),/&lt;cast&gt;/);}if(fields.item)assert.match(h.dialog(),/2d4 \+ 2/);}
});

test('source inventory searches prepared RU names, filters missing records and guards closed or replaced dialog',async()=>{
 const data={entries:[{id:'a',nameEn:'Detect Magic',nameRu:'Обнаружение магии',page:134,level:1,status:'installed'},...Array.from({length:21},(_,i)=>({id:'m'+i,nameEn:'Missing '+i,nameRu:null,page:114,level:i===0?0:2,status:'missing'}))]};
 const h=harness();h.click('catalog-inventory');respond(h.requests[0],data);await settle();assert.match(h.dialog(),/1–20 из 22/);assert.match(h.dialog(),/#page=134/);assert.match(h.dialog(),/Подготовлено кратких изложений: 1 из 319/);assert.match(h.dialog(),/не всех книг D&D/);
 h.inventorySubmit('обнаружение','installed');assert.match(h.dialog(),/1–1 из 1/);assert.doesNotMatch(h.dialog(),/Missing 0/);
 h.inventorySubmit('','missing');assert.match(h.dialog(),/1–20 из 21/);h.click('inventory-next');assert.match(h.dialog(),/21–21 из 21/);
 h.inventorySubmit('','all','0');assert.match(h.dialog(),/1–1 из 1/);assert.match(h.dialog(),/подготовлено 0 из 1/);assert.match(h.dialog(),/Подготовлено кратких изложений: 1 из 319/);assert.doesNotMatch(h.dialog(),/Detect Magic/);
 h.inventorySubmit('<script>','all');assert.match(h.dialog(),/&lt;script&gt;/);assert.match(h.dialog(),/Совпадений нет/);
 const closed=harness();closed.click('catalog-inventory');closed.close();respond(closed.requests[0],data);await settle();assert.doesNotMatch(closed.dialog(),/Detect Magic/);
 const replaced=harness();replaced.click('catalog-inventory');replaced.otherModal();respond(replaced.requests[0],data);await settle();assert.equal(replaced.dialog(),'<h2>Other</h2>');
});

test('installed inventory cards open by ID and return to the same filters; missing or late cards cannot open',async()=>{
 const data={entries:[{id:'test:one',nameEn:'One',nameRu:'Один',page:114,level:1,status:'installed'},{id:'test:missing',nameEn:'Missing',nameRu:null,page:115,level:2,status:'missing'}]};
 const h=harness();h.click('catalog-inventory');respond(h.requests[0],data);await settle();assert.match(h.dialog(),/data-inventory-read="test:one"/);assert.doesNotMatch(h.dialog(),/data-inventory-read="test:missing"/);
 h.inventorySubmit('Один','installed','1');h.click('',{inventoryRead:'test:one'});assert.match(h.requests[1].url,/id=test%3Aone/);respond(h.requests[1],{entry:{...entry,id:'test:one',kind:'spell',links:[]},related:[]});await settle();assert.match(h.dialog(),/inventory-return/);assert.match(h.dialog(),/catalog-add-spell/);
 h.click('inventory-return');assert.match(h.dialog(),/value="Один"/);assert.match(h.dialog(),/value="1" selected/);assert.match(h.dialog(),/1–1 из 1/);h.click('',{inventoryRead:'test:missing'});assert.equal(h.requests.length,2);
 h.click('',{inventoryRead:'test:one'});h.otherModal();respond(h.requests[2],{entry,related:[]});await settle();assert.equal(h.dialog(),'<h2>Other</h2>');
});

test('inventory card failure is retryable and returning preserves its page',async()=>{
 const h=harness(),entries=Array.from({length:21},(_,n)=>({id:'test:'+n,nameEn:'Spell '+n,nameRu:null,page:114,level:1,status:'installed'}));
 h.click('catalog-inventory');respond(h.requests[0],{entries});await settle();h.click('inventory-next');assert.match(h.dialog(),/21–21 из 21/);
 h.click('',{inventoryRead:'test:20'});h.requests[1].reject(new Error('offline'));await settle();assert.match(h.region.textContent,/повторить/);assert.match(h.dialog(),/21–21 из 21/);
 h.click('',{inventoryRead:'test:20'});respond(h.requests[2],{entry:{...entry,id:'test:20',links:[]},related:[]});await settle();h.click('inventory-return');assert.match(h.dialog(),/21–21 из 21/);assert.match(h.dialog(),/Spell 20/);assert.doesNotMatch(h.dialog(),/>Spell 0</);
});


test('update-only bundle preview stays actionable, escapes its review and sends only the reviewed version',async()=>{
 const h=harness();h.click('catalog-bundled');respond(h.requests[0],{version:'reviewed-update',total:1,added:0,unchanged:0,updated:1,categories:{spell:1},updates:[{id:'test:one',name:{ru:'<card>'},reason:'<reason>',fromVersion:'<old>',toVersion:'<new>'}]});await settle();
 assert.match(h.dialog(),/Обновится: 1/);assert.match(h.dialog(),/Применить изменения/);assert.doesNotMatch(h.dialog(),/id="install-bundled"[^>]*disabled/);assert.match(h.dialog(),/&lt;reason&gt;/);assert.match(h.dialog(),/&lt;old&gt;/);assert.doesNotMatch(h.dialog(),/<card>|<reason>|<old>|<new>/);assert.equal(h.requests.length,1);
 const saving=h.region.onclick();assert.equal(h.requests[1].options.method,'POST');assert.deepEqual(JSON.parse(h.requests[1].options.body),{version:'reviewed-update'});
 respond(h.requests[1],{added:0,updated:1,unchanged:0});await settle();assert.match(h.dialog(),/Обновлено: 1/);respond(h.requests[2],{entries:[],total:1});respond(h.requests[3],coverage);await saving;
});

test('source inventory distinguishes an available update from personal conflicts and can read the installed older card',async()=>{
 const h=harness();h.click('catalog-inventory');respond(h.requests[0],{entries:[{id:'test:old',nameEn:'Old',nameRu:'Старая',page:130,level:6,status:'update-available'},{id:'test:private',nameEn:'Private',nameRu:'Личная',page:131,level:6,status:'conflict'}]});await settle();
 h.inventorySubmit('','update-available');assert.match(h.dialog(),/Доступно обновление/);assert.match(h.dialog(),/data-inventory-read="test:old"/);assert.doesNotMatch(h.dialog(),/data-inventory-read="test:private"/);
 h.click('',{inventoryRead:'test:old'});assert.match(h.requests[1].url,/test%3Aold/);respond(h.requests[1],{entry:{...entry,id:'test:old',kind:'spell',links:[]},related:[]});await settle();assert.match(h.dialog(),/inventory-return/);
});


test('equipment mechanics filter is transmitted and labeled without changing item filters',async()=>{
 const h=harness();h.changeKind('mechanic');assert.match(h.region.innerHTML,/value="equipment"/);
 h.submit('',{kind:'mechanic',mechanicCategory:'equipment'});assert.match(h.requests[0].url,/mechanicCategory=equipment/);
 respond(h.requests[0],{entries:[{...entry,mechanic:{category:'equipment',effects:['Rule']}}],total:1});respond(h.requests[1],coverage);await settle();
 assert.match(h.region.innerHTML,/Снаряжение/);h.detail();assert.match(h.dialog(),/Снаряжение/);
});


test('inventory reference browsing stays read-only across linked spells and returns to saved snapshot',async()=>{
 const h=harness();let returned=0;const item={...entry,id:'test:item',kind:'item',links:['test:spell']};
 const opening=h.openReference('test:item',()=>returned++,()=>true);respond(h.requests[0],{entry:item,related:[{id:'test:spell',name:{ru:'Spell',en:'Spell'}}]});await opening;
 assert.match(h.dialog(),/Актуальная справка/);assert.doesNotMatch(h.dialog(),/catalog-add-inventory/);
 h.click('',{catalogRelated:'test:spell'});respond(h.requests[1],{entry:{...entry,id:'test:spell',kind:'spell',links:[]},related:[]});await settle();
 assert.doesNotMatch(h.dialog(),/catalog-add-spell/);assert.match(h.dialog(),/catalog-reference-back/);h.click('catalog-reference-back');assert.equal(returned,1);assert.equal(h.additions.length,0);
});

test('reference responses cannot replace a closed dialog, another form or another hero',async()=>{
 for(const mode of ['closed','replaced','context','back']){
  const h=harness();let valid=true,returned=0;
  const pending=h.openReference('test:item',()=>{returned++;h.otherModal();},()=>valid);
  if(mode==='closed')h.close();if(mode==='replaced')h.otherModal();if(mode==='context')valid=false;if(mode==='back')h.click('catalog-reference-back');
  const before=h.dialog();respond(h.requests[0],{entry:{...entry,id:'test:item',links:[]},related:[]});await pending;assert.equal(h.dialog(),before);assert.equal(returned,mode==='back'?1:0);
 }
});

test('reference fetch failure keeps a return action and ordinary catalog cards regain add actions',async()=>{
 const h=harness();let returned=0;const pending=h.openReference('test:item',()=>returned++,()=>true);h.requests[0].reject(new Error('offline'));await pending;
 assert.match(h.dialog(),/id="catalog-reference-loading" data-close-on-route-change/);assert.match(h.dialog(),/Материал недоступен/);h.click('catalog-reference-back');assert.equal(returned,1);
 h.submit('');respond(h.requests[1],{entries:[{...entry,id:'test:item',kind:'item'}],total:1});respond(h.requests[2],coverage);await settle();h.detail();assert.match(h.dialog(),/catalog-add-inventory/);
});

test('inline reaction help accepts only the requested reviewed 2014 feat and leaves the dialog alone',async()=>{
 const h=harness();
 const feat={id:'legacy:2014:mechanic:feat-bountiful-luck',kind:'mechanic',ruleset:'5e-2014',
  mechanic:{category:'feat'},text:'Правила черты'};
 const before=h.dialog();
 for(const patch of [{id:'other'},{kind:'spell'},{ruleset:'5e-2024'},{mechanic:{category:'class'}},{text:'  '},{text:0},null]){
  const read=h.reviewedFeatText(feat.id);
  const request=h.requests.at(-1);
  const params=new URL(request.url,'http://localhost').searchParams;
  assert.equal(params.get('id'),feat.id);
  assert.equal(params.get('reviewed'),'1');
  respond(request,{entry:{...feat,...patch}});
  if(patch)await assert.rejects(read,/Нет проверенного описания/);
  else assert.equal(await read,feat.text);
  assert.equal(h.dialog(),before);
 }
});

test('a saved feat uses the verified reader with sheet-specific success and failure returns',async()=>{
 const h=harness();let returned=0;
 const options={feat:true,focusReturn:{}};
 const feat={...entry,id:'test:feat',kind:'mechanic',links:[],mechanic:{category:'feat',effects:[]}};
 const opening=h.openReference(feat.id,()=>returned++,()=>true,options);
 assert.match(h.dialog(),/Правила черты/);
 assert.match(h.dialog(),/К листу персонажа/);
 assert.match(h.requests[0].url,/[?&]reviewed=1(?:&|$)/);
 respond(h.requests[0],{entry:feat,related:[]});await opening;
 assert.match(h.dialog(),/catalog-reader-edition">Черты · D&D 2014/);
 assert.match(h.dialog(),/К листу персонажа/);
 assert.doesNotMatch(h.dialog(),/catalog-add-(?:spell|inventory)/);
 h.click('catalog-reference-back');assert.equal(returned,1);
 const missing=h.openReference(feat.id,()=>returned++,()=>true,options);
 h.focusId('catalog-reference-back');
 h.requests[1].reject(new Error('offline'));await missing;
 assert.match(h.dialog(),/Черта остаётся в листе/);
 assert.ok(h.movement.some(([type,id])=>type==='focus-id'&&id==='catalog-reference-back'));
 h.click('catalog-reference-back');assert.equal(returned,2);
});

test('return from a stale reference closes the reader without reopening its former context',()=>{
 const h=harness();
 let valid=true,returned=0;
 h.readSnapshot(entry,()=>{returned++;},()=>valid,'К книге');
 assert.equal(h.isDialogOpen(),true);
 valid=false;
 h.click('catalog-reference-back');
 assert.equal(h.isDialogOpen(),false);
 assert.equal(returned,0);
});


test('a failed relation leaves the parent spell actions working and can be retried',async()=>{
 const h=harness('http:',true,new Map(),'prepared');
 const source={...entry,id:'test:dawn',kind:'spell',links:['test:light'],name:{ru:'Рассвет',en:'Dawn'}};
 const target={...entry,id:'test:light',links:[],name:{ru:'Дневной свет',en:'Daylight'}};
 const {related,feedback}=h.separateRelated();
 h.submit('Dawn',{kind:'spell'});
 respond(h.requests[0],{entries:[source],total:1});
 respond(h.requests[1],coverage);
 await settle();
 h.detail();
 h.requests.find(request=>request.book).resolve({entries:[]});
 respond(h.requests.find(request=>request.url.includes('id=test%3Adawn')),{entry:source,related:[target]});
 await settle();
 const edit=h.spellControls['catalog-add-spell'];
 assert.equal(edit.disabled,false);
 h.click('',{catalogRelated:target.id});
 h.click('',{catalogRelated:target.id});
 const linkRequests=()=>h.requests.filter(request=>request.url.includes('id=test%3Alight'));
 assert.equal(linkRequests().length,1);
 linkRequests()[0].reject(new Error('Offline'));
 await settle();
 assert.match(feedback.textContent,/Материал недоступен/);
 assert.equal(related.getAttribute('aria-busy'),'false');
 edit.onclick();
 assert.deepEqual(h.additions,[source]);
 h.click('',{catalogRelated:target.id});
 assert.equal(linkRequests().length,2);
 h.otherModal();
 respond(linkRequests()[1],{entry:target,related:[]});
 await settle();
 assert.equal(h.dialog(),'<h2>Other</h2>');
 assert.deepEqual(h.additions,[source]);
});

test('a spell write and related navigation cannot replace the reader out of order',async()=>{
 for(const relationFirst of [true,false]){
  const h=harness('http:',true,new Map(),'prepared');
  const root={...entry,id:'test:root',links:['test:dawn'],name:{ru:'Истоки',en:'Origins'}};
  const source={...entry,id:'test:dawn',kind:'spell',links:['test:light'],name:{ru:'Рассвет',en:'Dawn'}};
  const target={...entry,id:'test:light',links:[],name:{ru:'Дневной свет',en:'Daylight'}};
  h.separateRelated();
  h.submit('Origins');
  respond(h.requests[0],{entries:[root],total:1});
  respond(h.requests[1],coverage);
  await settle();
  h.detail();
  respond(h.requests.at(-1),{entry:root,related:[source]});
  await settle();
  h.click('',{catalogRelated:source.id});
  const {related,feedback}=h.separateRelated();
  respond(h.requests.at(-1),{entry:source,related:[target]});
  await settle();
  h.requests.find(request=>request.book).resolve({entries:[]});
  await settle();
  const linked=()=>h.click('',{catalogRelated:target.id});
  const linkRequests=()=>h.requests.filter(request=>request.url.includes('id=test%3Alight'));
  if(relationFirst)linked();
  let confirm;
  h.setSpellResult(()=>new Promise(resolve=>{confirm=resolve;}));
  const writing=h.spellControls['catalog-known'].onclick();
  await settle();
  assert.equal(h.marks.length,1);
  assert.equal(h.marks[0][3].keepReader,true);
  assert.equal(related.getAttribute('aria-busy'),'true');
  assert.match(feedback.textContent,/Сохраняем отметку/);
  linked();
  assert.equal(linkRequests().length,relationFirst?1:0);
  if(relationFirst){respond(linkRequests()[0],{entry:target,related:[]});await settle();}
  assert.match(h.dialog(),/Рассвет/);
  assert.doesNotMatch(h.dialog(),/Дневной свет/);
  const confirmed=[{catalogId:source.id,status:'known'}];
  confirm(confirmed);
  await writing;
  assert.equal(related.getAttribute('aria-busy'),'false');
  assert.match(h.spellControls['catalog-book-status'].textContent,/В книге/);
  linked();
  assert.equal(linkRequests().length,relationFirst?2:1);
  respond(linkRequests().at(-1),{entry:target,related:[]});
  await settle();
  assert.match(h.dialog(),/Дневной свет/);
  assert.equal(h.marks.length,1);
 }
});

test('reader section navigation stays in the visible card and never fetches or applies changes',async()=>{
 const h=harness();h.submit('');respond(h.requests[0],{entries:[entry],total:1});respond(h.requests[1],coverage);await settle();h.detail();
 assert.match(h.dialog(),/Разделы карточки/);assert.match(h.dialog(),/id="catalog-detail-title" data-close-on-route-change/);assert.match(h.dialog(),/catalog-reader-name[^>]*&lt;img/);assert.doesNotMatch(h.dialog(),/data-catalog-section="catalog-links-title"/);
 h.click('',{catalogSection:'catalog-source-title'});assert.equal(h.movement.length,2);assert.equal(h.requests.length,2);assert.equal(h.additions.length,0);
 h.click('',{catalogSection:'session-settings'});assert.equal(h.movement.length,2);
 h.otherModal();h.click('',{catalogSection:'catalog-body-title'});assert.equal(h.movement.length,2);
 h.close();h.click('',{catalogSection:'catalog-detail-title'});assert.equal(h.movement.length,2);
});

test('exploration category is available and stays separate from equipment',async()=>{
 const h=harness();h.changeKind('mechanic');assert.match(h.region.innerHTML,/value="exploration"/);
 h.submit('',{kind:'mechanic',mechanicCategory:'exploration'});assert.match(h.requests[0].url,/mechanicCategory=exploration/);
 respond(h.requests[0],{entries:[{...entry,mechanic:{category:'exploration',effects:['Rule']}}],total:1});respond(h.requests[1],coverage);await settle();assert.match(h.region.innerHTML,/Исследование и среда/);
});

test('description search preserves scope and safely highlights only the matching body fragment',async()=>{
 const h=harness();h.draft('scope','text');assert.match(h.view(),/name="scope" value="text" checked/);
 h.changeKind('item');assert.match(h.view(),/name="scope" value="text" checked/);
 h.submit('<tag>',{scope:'text'});assert.match(h.requests[0].url,/scope=text/);
 respond(h.requests[0],{entries:[{...entry,text:'Prefix <tag> <img src=x> suffix'}],total:21});respond(h.requests[1],coverage);await settle();
 assert.match(h.region.innerHTML,/<mark>&lt;tag&gt;<\/mark>/);assert.match(h.region.innerHTML,/&lt;img src=x&gt;/);assert.doesNotMatch(h.region.innerHTML,/<img|<tag>/);
 h.click('catalog-next');assert.match(h.requests[2].url,/scope=text/);assert.match(h.requests[2].url,/offset=20/);
 respond(h.requests[2],{entries:[entry],total:21});respond(h.requests[3],coverage);await settle();
 h.click('catalog-reset');assert.doesNotMatch(h.requests[4].url,/scope=text/);assert.doesNotMatch(h.view(),/name="scope" value="text" checked/);
});

test('creature inventory searches types and readiness, pages safely and returns from a card to the same list',async()=>{
 const data={entries:Array.from({length:21},(_,i)=>({id:'source:creature-'+i,nameEn:'Creature '+i,nameRu:i===20?'Голем <img src=x>':'Существо '+i,page:300+i,monsterType:i===20?'construct':'fey',status:'installed'}))},h=harness();h.click('catalog-creature-inventory');assert.equal(h.requests[0].url,'/api/catalog/creature-inventory');respond(h.requests[0],data);await settle();assert.match(h.dialog(),/это не весь бестиарий/);assert.match(h.dialog(),/1–20 из 21/);h.click('inventory-next');assert.match(h.dialog(),/21–21 из 21/);assert.match(h.dialog(),/Голем &lt;img src=x&gt;/);assert.doesNotMatch(h.dialog(),/<img/);h.click('ignored',{inventoryRead:'source:creature-20'});respond(h.requests[1],{entry:{...entry,id:'source:creature-20',kind:'monster',name:{ru:'Голем',en:'Golem'},links:[]},related:[]});await settle();assert.match(h.dialog(),/К перечню существ/);h.click('inventory-return');assert.match(h.dialog(),/21–21 из 21/);h.inventorySubmit('голем','installed','construct');assert.match(h.dialog(),/1–1 из 1/);assert.match(h.dialog(),/Конструкт/);assert.match(h.dialog(),/#page=320/);assert.equal(h.additions.length,0);
});

test('creature inventory errors retry its own route and late replies cannot replace another source mode or form',async()=>{
 const h=harness();h.click('catalog-creature-inventory');h.requests[0].reject(new Error('offline'));await settle();assert.match(h.dialog(),/id="catalog-creature-inventory"/);h.click('catalog-creature-inventory');assert.equal(h.requests[1].url,'/api/catalog/creature-inventory');h.click('catalog-inventory');respond(h.requests[1],{entries:[{id:'source:late',nameEn:'LATE_CREATURE',page:315,monsterType:'construct',status:'prepared'}]});respond(h.requests[2],{entries:[]});await settle();assert.match(h.dialog(),/Охват заклинаний/);assert.doesNotMatch(h.dialog(),/LATE_CREATURE/);h.click('catalog-creature-inventory');h.otherModal();respond(h.requests[3],{entries:[]});await settle();assert.equal(h.dialog(),'<h2>Other</h2>');
});

test('missing undead source headings remain searchable without fabricated names or open actions',async()=>{const h=harness(),data={entries:[{id:'srd51:2014:monster:lich',nameEn:'Lich',nameRu:null,page:325,monsterType:'undead',status:'missing'},{id:'srd51:2014:monster:ghost',nameEn:'Ghost',nameRu:'Привидение',page:311,monsterType:'undead',status:'installed'}]};h.click('catalog-creature-inventory');respond(h.requests[0],data);await settle();assert.match(h.dialog(),/value="undead"/);h.inventorySubmit('','missing','undead');assert.match(h.dialog(),/подготовлено 1 из 2/);assert.match(h.dialog(),/Lich/);assert.match(h.dialog(),/Не подготовлено/);assert.doesNotMatch(h.dialog(),/data-inventory-read/);h.click('ignored',{inventoryRead:'srd51:2014:monster:lich'});assert.equal(h.requests.length,1);h.inventorySubmit('привидение','installed','undead');assert.match(h.dialog(),/Найдено: 1/);assert.match(h.dialog(),/data-inventory-read="srd51:2014:monster:ghost"/);assert.equal(h.additions.length,0);});

test('a source list search supersedes its pending card and keeps the new focus',async()=>{
 const h=harness();
 const data={entries:[
  {id:'test:shield',nameEn:'Shield',nameRu:'Щит',page:273,level:1,status:'installed'},
  {id:'test:mage',nameEn:'Mage Armor',nameRu:'Доспехи мага',page:256,level:1,status:'installed'},
 ]};
 h.click('catalog-inventory');
 assert.match(h.dialog(),/id="spell-inventory" data-close-on-route-change/);
 h.requests[0].reject(new Error('Offline'));
 await settle();
 assert.match(h.dialog(),/id="spell-inventory" data-close-on-route-change/);
 h.click('catalog-inventory');
 respond(h.requests[1],data);
 await settle();
 assert.match(h.dialog(),/id="spell-inventory" data-close-on-route-change/);
 h.inventorySubmit('Shield','all');
 h.click('',{inventoryRead:'test:shield'});
 assert.match(h.requests[2].url,/id=test%3Ashield/);
 h.inventorySubmit('Mage Armor','all');
 const current=h.dialog(),moves=h.movement.length;
 respond(h.requests[2],{entry:{...entry,id:'test:shield',name:{ru:'Щит',en:'Shield'}},related:[]});
 await settle();
 assert.equal(h.dialog(),current);
 assert.match(current,/<h3>Доспехи мага<\/h3>/);
 assert.doesNotMatch(current,/<h3>Щит<\/h3>/);
 assert.equal(h.movement.length,moves);
 assert.deepEqual(h.additions,[]);
});

test('a malformed source list response displays its retry state and can recover',async()=>{
 for(const button of ['catalog-inventory','catalog-creature-inventory']){
  const h=harness();
  h.click(button);
  respond(h.requests[0],{entries:null});
  await settle();
  assert.match(h.dialog(),/Перечень недоступен/);
  assert.match(h.dialog(),/data-close-on-route-change/);
  assert.doesNotMatch(h.dialog(),/Загружаем перечень/);
  h.click(button);
  respond(h.requests[1],{entries:[]});
  await settle();
  assert.match(h.dialog(),/Нет|Совпадений нет/);
 }
});

test('source list search and paging bring the result count into view without writing or fetching again',async()=>{const h=harness();h.click('catalog-creature-inventory');respond(h.requests[0],{entries:Array.from({length:21},(_,i)=>({id:'source:'+i,nameEn:'Ghost '+i,page:311,monsterType:'undead',status:'installed'}))});await settle();assert.equal(h.movement.length,0);h.inventorySubmit('Ghost','all','undead');assert.deepEqual(h.movement.map(x=>x[0]),['focus','scroll']);assert.equal(h.movement[1][1].block,'start');h.click('inventory-next');assert.match(h.dialog(),/21–21 из 21/);assert.deepEqual(h.movement.map(x=>x[0]),['focus','scroll','focus','scroll']);assert.equal(h.requests.length,1);assert.equal(h.additions.length,0);});

test('new source types filter celestial, giant and aberration independently while keeping readiness counts bounded',async()=>{const h=harness();h.click('catalog-creature-inventory');respond(h.requests[0],{entries:[{id:'source:solar',nameEn:'Solar',nameRu:'Солар',page:262,monsterType:'celestial',status:'installed'},{id:'source:ettin',nameEn:'Ettin',nameRu:'Эттин',page:308,monsterType:'giant',status:'prepared'},{id:'source:chuul',nameEn:'Chuul',nameRu:'Чууль',page:267,monsterType:'aberration',status:'installed'}]});await settle();for(const type of ['celestial','giant','aberration'])assert.match(h.dialog(),new RegExp('value="'+type+'"'));h.inventorySubmit('','prepared','giant');assert.match(h.dialog(),/Эттин/);assert.doesNotMatch(h.dialog(),/data-inventory-read/);h.inventorySubmit('','installed','aberration');assert.match(h.dialog(),/Чууль/);assert.match(h.dialog(),/Найдено: 1/);assert.doesNotMatch(h.dialog(),/<h3>Солар/);assert.equal(h.requests.length,1);assert.equal(h.additions.length,0);});

test('fiend source filter separates unprepared headings from installed cards without writes or invented names',async()=>{
 const h=harness();h.click('catalog-creature-inventory');respond(h.requests[0],{entries:[{id:'source:balor',nameEn:'Balor',nameRu:null,page:270,monsterType:'fiend',status:'missing'},{id:'source:hag',nameEn:'Night Hag',nameRu:'Ночная карга',page:319,monsterType:'fiend',status:'installed'},{id:'source:sprite',nameEn:'Sprite',nameRu:'Спрайт',page:348,monsterType:'fey',status:'installed'}]});await settle();
 h.inventorySubmit('','missing','fiend');assert.match(h.dialog(),/Подготовлено 2 из 3/);assert.match(h.dialog(),/подготовлено 1 из 2, актуальных версий установлено 1/);assert.match(h.dialog(),/<h3>Balor<\/h3>/);assert.match(h.dialog(),/#page=270/);assert.doesNotMatch(h.dialog(),/data-inventory-read|<h3>Ночная карга|<h3>Спрайт/);
 h.inventorySubmit('карга','installed','fiend');assert.match(h.dialog(),/Найдено: 1/);assert.match(h.dialog(),/data-inventory-read="source:hag"/);assert.equal(h.requests.length,1);assert.equal(h.additions.length,0);
});

test('unprepared dragon source search keeps EN names, readiness and pagination without open buttons or writes',async()=>{const h=harness();h.click('catalog-creature-inventory');respond(h.requests[0],{entries:Array.from({length:43},(_,i)=>({id:'source:dragon-'+i,nameEn:'Dragon '+i,nameRu:null,page:280+i%24,monsterType:'dragon',status:'missing'}))});await settle();h.inventorySubmit('','missing','dragon');assert.match(h.dialog(),/Найдено: 43/);assert.match(h.dialog(),/подготовлено 0 из 43/);assert.doesNotMatch(h.dialog(),/data-inventory-read/);h.click('inventory-next');assert.match(h.dialog(),/21–40 из 43/);h.click('inventory-next');assert.match(h.dialog(),/41–43 из 43/);assert.match(h.dialog(),/id="inventory-next" disabled/);h.inventorySubmit('Dragon 42','missing','dragon');assert.match(h.dialog(),/Найдено: 1/);assert.match(h.dialog(),/<h3>Dragon 42/);assert.doesNotMatch(h.dialog(),/data-inventory-read/);assert.equal(h.requests.length,1);assert.equal(h.additions.length,0);});

test('catalog home stores only IDs, rechecks recent access and never mixes hero or user data',async()=>{
 const memory=new Map(),h=harness('http:',true,memory),saved={...entry,id:'test:recent',name:{ru:'Недавняя запись',en:'Recent'}};
 h.submit('recent');respond(h.requests[0],{entries:[saved],total:1});respond(h.requests[1],coverage);await settle();h.detail();
 assert.equal(memory.size,1);assert.deepEqual(JSON.parse([...memory.values()][0]),['test:recent']);assert.ok(![...memory.values()][0].includes('Недавняя'));
 h.submit('');assert.equal(h.requests[2].url,'/api/spellbook');assert.match(h.requests[4].url,/id=test%3Arecent/);
 h.requests[2].resolve({entries:[{entry:{...saved,name:{ru:'Моё заклинание',en:'Mine'}}}]});respond(h.requests[3],coverage);respond(h.requests[4],{entry:saved,related:[]});await settle();assert.match(h.region.innerHTML,/Недавно открытые|Мои заклинания/);assert.match(h.region.innerHTML,/Недавняя запись/);assert.match(h.region.innerHTML,/Моё заклинание/);
 h.setOwner('other:0');h.view();h.tasks.shift()();assert.equal(h.requests.length,7);h.requests[5].resolve({entries:[]});respond(h.requests[6],coverage);await settle();assert.doesNotMatch(h.region.innerHTML,/Недавняя запись|Моё заклинание/);
 h.setOwner('hero:0','user-b');h.view();h.tasks.shift()();assert.equal(h.requests.length,9);h.requests[7].resolve({entries:[]});respond(h.requests[8],coverage);await settle();assert.doesNotMatch(h.region.innerHTML,/Недавняя запись|Моё заклинание/);
});

test('catalog home discards stale responses and inaccessible recent entries rather than showing cached text',async()=>{
 const memory=new Map(),h=harness('http:',true,memory);const storageKey='skaz-catalog-recent-v1:'+JSON.stringify(['user-a','hero']);memory.set(storageKey,JSON.stringify(['missing-entry']));
 h.submit('');h.requests[0].resolve({entries:[]});respond(h.requests[1],coverage);h.requests[2].resolve({ok:false,status:404});await settle();assert.match(h.region.innerHTML,/Здесь появятся/);assert.doesNotMatch(h.region.innerHTML,/missing-entry/);
 h.submit('');h.setOwner('other:0');h.view();h.tasks.shift()();h.requests[6].resolve({entries:[]});respond(h.requests[7],coverage);await settle();const latest=h.region.innerHTML;
 h.requests[3].resolve({entries:[{entry:{...entry,name:{ru:'STALE_PRIVATE',en:'stale'}}}]});respond(h.requests[4],coverage);respond(h.requests[5],{entry:{...entry,id:'missing-entry'}});await settle();assert.equal(h.region.innerHTML,latest);assert.doesNotMatch(h.region.innerHTML,/STALE_PRIVATE/);
});

test('category chips preserve the latest unsent query and drop incompatible detail filters',()=>{
 const h=harness();h.draft('q',' shield ');h.draft('school','illusion');h.click('',{catalogKind:'monster'});assert.match(h.requests[0].url,/q=shield/);assert.match(h.requests[0].url,/kind=monster/);assert.doesNotMatch(h.requests[0].url,/school/);assert.match(h.view(),/data-catalog-kind="monster" aria-pressed="true"/);
 const count=h.requests.length;h.click('',{catalogKind:'unknown'});assert.equal(h.requests.length,count);assert.match(h.view(),/data-catalog-kind="monster" aria-pressed="true"/);
});

test('empty catalog shows administrator instructions instead of an install action when access denies catalog changes',async()=>{
 const h=harness('http:',false,new Map(),null,false);
 h.submit('огонь',{kind:'spell'});
 respond(h.requests[0],{entries:[],total:0});respond(h.requests[1],{total:0});
 await settle();
 const verify=()=>{
  assert.match(h.region.innerHTML,/Справочник ещё не установлен/);
  assert.match(h.region.innerHTML,/На сервере подборку устанавливает администратор/);
  assert.doesNotMatch(h.region.innerHTML,/catalog-install-empty|Ничего не найдено/);
 };
 verify();
 for(const region of ['spell-catalog-setup','inventory-catalog-setup']){
  const pending=h.offerSetup(region);
  respond(h.requests.at(-1),{total:0});
  await pending;
  verify();
 }
 assert.equal(h.requests.some(r=>r.url==='/api/catalog/bundled'),false);
});

test('empty catalog offers preview even inside a filtered category, distinct from no matches',async()=>{
 const h=harness();h.submit('огонь',{kind:'spell'});respond(h.requests[0],{entries:[],total:0});respond(h.requests[1],{total:0});await settle();assert.match(h.region.innerHTML,/Справочник ещё не установлен/);assert.doesNotMatch(h.region.innerHTML,/Ничего не найдено/);h.click('catalog-install-empty');assert.equal(h.requests[2].url,'/api/catalog/bundled');assert.notEqual(h.requests[2].options?.method,'POST');
 const installed=harness();installed.submit('неттакогослова',{kind:'spell'});respond(installed.requests[0],{entries:[],total:0});respond(installed.requests[1],coverage);await settle();assert.match(installed.region.innerHTML,/Ничего не найдено/);assert.doesNotMatch(installed.region.innerHTML,/catalog-install-empty/);
});

test('setup hints offer no writes, reject stale hero responses and never infer empty from failure',async()=>{
 const h=harness('http:',true);const pending=h.offerSetup('spell-catalog-setup');assert.equal(h.requests[0].url,'/api/catalog/coverage');h.setOwner('other:1');respond(h.requests[0],{total:0});await pending;assert.equal(h.region.innerHTML,'');
 const fresh=h.offerSetup('inventory-catalog-setup');respond(h.requests[1],{total:0});await fresh;assert.match(h.region.innerHTML,/catalog-install-empty/);assert.equal(h.requests.some(r=>r.options?.method==='POST'),false);
 h.region.innerHTML='';const failed=h.offerSetup('inventory-catalog-setup');h.requests[2].resolve({ok:false});await failed;assert.equal(h.region.innerHTML,'');
 const installed=h.offerSetup('spell-catalog-setup');respond(h.requests[3],{total:633});await installed;assert.equal(h.region.innerHTML,'');
});


test('direct spell write follows only the matching tile in the original game',async()=>{
 for(const scenario of ['same','different spell','different game','user moved']){
  const h=harness('http:',true,new Map(),'known');
  h.submit('shield');
  respond(h.requests[0],{entries:[{...entry,id:'shield',kind:'spell'}],total:1});
  respond(h.requests[1],coverage);await settle();h.detail();
  h.requests.find(r=>r.book).resolve({entries:[]});await settle();
  const calls=[];
  const action={dataset:{catalogBookId:scenario==='different spell'?'other':'shield'},focus:opts=>calls.push(opts.preventScroll)};
  h.setSpellResult(()=>{
   h.focusNode(scenario==='user moved'?{id:'query'}:{
    dataset:{catalogEntry:'0'},closest:()=>({querySelector:()=>action})
   });
   if(scenario==='different game')h.setOwner('other:1');
  });
  await h.spellControls['catalog-known'].onclick();
  assert.deepEqual(calls,scenario==='same'?[true]:[],scenario);
 }
});

test('catalog known policy has one add action and treats legacy prepared as known',async()=>{
 for(const policy of ['known','prepared','spellbook'])for(const existing of [undefined,'known','prepared']){
  const h=harness('http:',true,new Map(),policy);h.submit('shield');
  respond(h.requests[0],{entries:[{...entry,id:'shield',kind:'spell'}],total:1});respond(h.requests[1],coverage);await settle();h.detail();
  if(policy==='known'){assert.match(h.dialog(),/Добавить в известные/);assert.doesNotMatch(h.dialog(),/Подготовить|id="catalog-prepared"/);}
  else assert.match(h.dialog(),/Подготовить/);
  h.requests.find(r=>r.book).resolve({entries:existing?[{catalogId:'shield',status:existing}]:[]});await settle();
  if(policy==='known'){
   assert.equal(h.spellControls['catalog-known'].disabled,!!existing);
   assert.equal(h.spellControls['catalog-book-status'].textContent,existing?'В книге · Известно':'Ещё не в книге');
   if(!existing){await h.spellControls['catalog-known'].onclick();assert.equal(h.marks[0][1],'known');}
   assert.equal(h.spellControls['catalog-prepared'].onclick,undefined);
  }else assert.equal(h.spellControls['catalog-prepared'].disabled,existing==='prepared');
 }
});

test('catalog cannot demote an always-prepared oath spell even by invoking its disabled handler',async()=>{
 const h=harness('http:',true,new Map(),'prepared');h.submit('shield');respond(h.requests[0],{entries:[{...entry,id:'shield',kind:'spell'}],total:1});respond(h.requests[1],coverage);await settle();h.detail();h.requests.find(r=>r.book).resolve({entries:[{catalogId:'shield',status:'prepared',alwaysPrepared:true}]});await settle();assert.equal(h.spellControls['catalog-known'].disabled,true);assert.equal(h.spellControls['catalog-prepared'].disabled,true);assert.match(h.spellControls['catalog-book-status'].textContent,/Постоянно подготовлено умением класса/);await h.spellControls['catalog-known'].onclick();assert.equal(h.marks.length,0);
});

 test('switching cards and list preserves results and query without fetching or mutating',async()=>{
 const h=harness();h.submit('needle',{kind:'spell'});const spell={...entry,kind:'spell',spell:{level:0,castingTime:'1 реакция, когда <опасность>',duration:'До 1 минуты',components:['V','S'],concentration:true}};
 respond(h.requests[0],{entries:[spell],total:1});respond(h.requests[1],coverage);await settle();
 assert.match(h.region.innerHTML,/catalog-tile/);assert.match(h.region.innerHTML,/Заговор/);assert.match(h.region.innerHTML,/Не указано/);assert.match(h.region.innerHTML,/&lt;опасность&gt;/);assert.match(h.region.innerHTML,/V, S/);
 const count=h.requests.length;h.click('',{catalogLayout:'list'});assert.doesNotMatch(h.region.innerHTML,/catalog-tile-open/);assert.match(h.region.innerHTML,/catalog-view-list/);
 h.click('',{catalogLayout:'cards'});assert.match(h.region.innerHTML,/catalog-tile-open/);assert.equal(h.requests.length,count);assert.match(h.view(),/value="needle"/);assert.equal(h.additions.length,0);
 });

 test('creature cards preserve zero movement and fractional challenge without inventing missing fields',async()=>{
 const h=harness();h.submit('',{kind:'monster'});const creature={...entry,kind:'monster',monster:{size:'tiny',type:'beast',challenge:'1/8',armorClass:0,hitPoints:1,speed:{walk:0,fly:60}}};
 respond(h.requests[0],{entries:[creature,{...entry,kind:'monster',monster:{type:'<script>bad</script>'}}],total:2});respond(h.requests[1],coverage);await settle();
 for(const text of ['Крошечный · Зверь','1/8','>0<','Ходьба 0 фт · Полёт 60 фт','Не указано','&lt;script&gt;bad&lt;/script&gt;'])assert.ok(h.region.innerHTML.includes(text),text);
 assert.doesNotMatch(h.region.innerHTML,/<script>|undefined|NaN/);assert.equal(h.additions.length,0);
 });
 test('item cards separate reference maximum from instance balance and render only supplied fields',async()=>{
 const h=harness();h.submit('',{kind:'item'});const entries=[
 {...entry,kind:'item',item:{type:'potion',rarity:'common',attunement:false,healing:{diceCount:2,diceSides:4,bonus:0}}},
 {...entry,kind:'item',item:{type:'staff',rarity:'rare',attunement:true,attunementRequirement:'маг <условие>',charges:{max:7,recharge:'На рассвете <бросок>'}}},
 {...entry,kind:'artifact',artifact:{type:'weapon',attunement:true}},
 {...entry,kind:'item',item:undefined,source:{usage:'reference-only'}}];
 respond(h.requests[0],{entries,total:4});respond(h.requests[1],coverage);await settle();
 for(const text of ['2к4 хитов','Максимум зарядов','>7<','На рассвете &lt;бросок&gt;','маг &lt;условие&gt;','Артефакт · Оружие','Характеристики не импортированы'])assert.ok(h.region.innerHTML.includes(text),text);
 assert.doesNotMatch(h.region.innerHTML,/Осталось|undefined|NaN|>0<|<условие>/);assert.equal(h.additions.length,0);
 });

test('spell cards explain components and level without inventing material prices or consumption',async()=>{
 const h=harness();h.submit('materials',{kind:'spell'});respond(h.requests[0],{entries:[{...entry,id:'material-spell',kind:'spell',spell:{level:0,components:['V','S','M']}}],total:1});respond(h.requests[1],coverage);await settle();
 assert.match(h.region.innerHTML,/catalog-tile-level[^>]*>Заговор/);
 assert.match(h.region.innerHTML,/V — голос · S — жесты · M — материалы/);
 assert.doesNotMatch(h.region.innerHTML,/в описании или источнике/);
 assert.doesNotMatch(h.region.innerHTML,/бесплат|не расход|\d+ зм/);
 assert.match(h.region.innerHTML,/aria-describedby="[^"]*catalog-tile-level-0[^"]*catalog-tile-components-0/);
});

test('personal card marks distinguish preparation and class learning without altering spells',async()=>{
 for(const [mode,label] of [['known','Известно'],['spellbook','В книге'],['prepared','Изучено']]){
  const h=harness('http:',true,new Map(),mode);h.submit('mark',{kind:'spell'});
  const spell=id=>({...entry,id,kind:'spell',spell:{level:1,components:['V']}});
  respond(h.requests[0],{entries:['a','b','c','d'].map(spell),total:4});respond(h.requests[1],coverage);await settle();
  assert.match(h.region.innerHTML,/catalog-tile-open/);assert.doesNotMatch(h.region.innerHTML,/catalog-tile-owned/);
  h.requests.find(r=>r.book).resolve({entries:[{catalogId:'a',status:'known'},{catalogId:'b',status:'prepared'},{catalogId:'c',status:'prepared',alwaysPrepared:true}]});await settle();
  for(const mark of [label,mode==='known'?'Известно':'Подготовлено','Постоянно подготовлено'])assert.ok(h.region.innerHTML.includes(mark),mark);
  assert.doesNotMatch(h.region.innerHTML,/id="catalog-tile-owned-3"/);assert.equal(h.marks.length,0);
 }
});

test('book failure leaves reference cards usable and late personal replies cannot cross hero or revision',async()=>{
 const h=harness('http:',true);const spell={...entry,id:'shield',kind:'spell',spell:{level:1,components:['V'],range:{type:'self'}}};
 const deliver=()=>{const recent=h.requests.filter(r=>!r.book).slice(-2);respond(recent[0],{entries:[spell],total:1});respond(recent[1],coverage);};
 h.submit('shield',{kind:'spell'});deliver();await settle();const old=h.requests.find(r=>r.book);
 h.setOwner('hero:2');h.submit('shield',{kind:'spell'});deliver();await settle();
 old.resolve({entries:[{catalogId:'shield',status:'prepared'}]});await settle();assert.doesNotMatch(h.region.innerHTML,/catalog-tile-owned/);
 h.requests.filter(r=>r.book).at(-1).reject(new Error('Unavailable'));await settle();
 assert.match(h.region.innerHTML,/Личные отметки не загрузились/);assert.match(h.region.innerHTML,/catalog-tile-open/);assert.doesNotMatch(h.region.innerHTML,/Каталог недоступен|Ещё не в книге/);
 h.submit('shield',{kind:'spell'});deliver();await settle();const next=h.requests.filter(r=>r.book).at(-1);
 h.setOwner('other:0','user-b');h.view();next.resolve({entries:[{catalogId:'shield',status:'prepared'}]});await settle();assert.doesNotMatch(h.region.innerHTML,/catalog-tile-owned/);
});


test('late book marks retain keyboard focus and share an in-flight request with the reader',async()=>{
 const h=harness('http:',true);h.submit('shield',{kind:'spell'});
 respond(h.requests[0],{entries:[{...entry,id:'shield',kind:'spell',spell:{level:1,components:['V'],range:{type:'self'}}}],total:1});respond(h.requests[1],coverage);await settle();
 h.detail();assert.equal(h.requests.filter(r=>r.book).length,1);
 h.close();h.focusCard(0);h.requests.find(r=>r.book).resolve({entries:[{catalogId:'shield',status:'prepared'}]});await settle();
 assert.ok(h.movement.some(([action,selector])=>action==='focus-card'&&selector==='[data-catalog-entry="0"]'));
 assert.match(h.region.innerHTML,/Подготовлено/);assert.equal(h.marks.length,0);
});


test('late personal marks do not detach the native dialog opener before closing',async()=>{
 const h=harness('http:',true);h.submit('shield',{kind:'spell'});
 respond(h.requests[0],{entries:[{...entry,id:'shield',kind:'spell',spell:{level:1,components:['V'],range:{type:'self'}}}],total:1});respond(h.requests[1],coverage);await settle();
 h.detail();h.requests.find(r=>r.book).resolve({entries:[{catalogId:'shield',status:'prepared'}]});await settle();
 assert.doesNotMatch(h.region.innerHTML,/catalog-tile-owned/);
 h.focusCard(0);h.close();assert.match(h.region.innerHTML,/catalog-tile-owned/);
 assert.ok(h.movement.some(([action])=>action==='focus-card'));
});


test('reference-only spells retain personal marks with valid description targets and unknown level',async()=>{
 const h=harness('http:',true);h.submit('reference',{kind:'spell'});
 respond(h.requests[0],{entries:[{...entry,id:'reference-spell',kind:'spell'}],total:1});respond(h.requests[1],coverage);await settle();
 h.requests.find(r=>r.book).resolve({entries:[{catalogId:'reference-spell',status:'known'}]});await settle();
 assert.match(h.region.innerHTML,/Круг не указан/);assert.match(h.region.innerHTML,/Характеристики не импортированы/);
 assert.match(h.region.innerHTML,/id="catalog-tile-owned-0">Изучено/);assert.match(h.region.innerHTML,/id="catalog-tile-level-0"/);
 assert.doesNotMatch(h.region.innerHTML,/undefined|NaN/);
});

test('late book updates retain result heading and pagination focus without scrolling',async()=>{
 for(const id of ['catalog-result-heading','catalog-prev','catalog-next','catalog-prev-bottom','catalog-next-bottom']){
  const h=harness('http:',true);h.submit('shield',{kind:'spell'});
  respond(h.requests[0],{entries:[{...entry,id:'shield',kind:'spell',spell:{level:1,components:['V']}}],total:41});respond(h.requests[1],coverage);await settle();
  h.focusId(id);h.movement.length=0;
  h.requests.find(r=>r.book).resolve({entries:[{catalogId:'shield',status:'known'}]});await settle();
  assert.equal(h.movement.length,1,id);assert.equal(h.movement[0][0],'focus-id',id);assert.equal(h.movement[0][1],id);assert.equal(h.movement[0][2].preventScroll,true,id);assert.equal(h.activeId(),id);
 }
});
const materialSpell={...entry,id:'material:one',kind:'spell',ruleset:'5e-2014',spell:{level:1,school:'divination',castingTime:'1 минута',range:{type:'touch'},duration:'Мгновенная',components:['V','S','M']}};
const materialReference={catalogId:'material:one',materials:{description:'Жемчужина <проверка>',price:{kind:'stated',text:'100 зм'},consumption:{kind:'retained',text:'Не расходуется при накладывании.'},note:'Согласование не блокирует действие.'},source:{url:'https://example.test/srd#page=100'}};
test('material cards show supplied price and consumption separately and preserve original entries',async()=>{
 const h=harness();h.submit('materials',{kind:'spell'});assert.match(h.requests[0].url,/includeMaterials=1/);
 const original=JSON.stringify(materialSpell);respond(h.requests[0],{entries:[materialSpell],total:1,materialReferences:[materialReference]});respond(h.requests[1],coverage);await settle();
 assert.match(h.region.innerHTML,/100 зм/);assert.match(h.region.innerHTML,/Не расходуется/);h.detail();assert.match(h.dialog(),/Не расходуется при накладывании/);assert.match(h.dialog(),/Жемчужина &lt;проверка&gt;/);assert.match(h.dialog(),/<details class="catalog-source-details"><summary>Источник материальных условий<\/summary>/);assert.match(h.dialog(),/Открыть источник материальных условий/);assert.equal(JSON.stringify(materialSpell),original);assert.equal(h.additions.length,0);
});
test('unreviewed same-ID replacement cannot reuse another response material reference',async()=>{
 const h=harness();h.submit('first',{kind:'spell'});respond(h.requests[0],{entries:[materialSpell],total:1,materialReferences:[materialReference]});respond(h.requests[1],coverage);await settle();
 h.submit('personal',{kind:'spell'});respond(h.requests[2],{entries:[{...materialSpell,text:'Личное исключение'}],total:1,materialReferences:[]});respond(h.requests[3],coverage);await settle();
 assert.doesNotMatch(h.region.innerHTML,/100 зм|Не расходуется/);assert.match(h.region.innerHTML,/Стоимость не уточнена/);h.detail();assert.match(h.dialog(),/Расход не уточнён/);assert.match(h.dialog(),/catalog-add-spell/);
});
test('late material response cannot replace a newer search',async()=>{
 const h=harness();h.submit('old',{kind:'spell'});h.submit('new',{kind:'spell'});
 respond(h.requests[2],{entries:[{...materialSpell,name:{ru:'Новая',en:'New'}}],total:1,materialReferences:[]});respond(h.requests[3],coverage);await settle();
 respond(h.requests[0],{entries:[materialSpell],total:1,materialReferences:[materialReference]});respond(h.requests[1],coverage);await settle();assert.match(h.region.innerHTML,/Новая/);assert.doesNotMatch(h.region.innerHTML,/100 зм/);
});
test('partial and conditional expense remain explicit and unsafe reference URLs are not linked',async()=>{
 for(const [kind,label] of [['partial','Частичный расход'],['conditional','Расход по условию']]){
  const h=harness();h.submit('condition',{kind:'spell'});respond(h.requests[0],{entries:[materialSpell],total:1,materialReferences:[{...materialReference,source:{url:'javascript:alert(1)'},materials:{...materialReference.materials,price:{kind:'not-stated'},consumption:{kind,text:'Расходуется только при <условии>'}}}]});respond(h.requests[1],coverage);await settle();
  assert.match(h.region.innerHTML,new RegExp(label));assert.match(h.region.innerHTML,/Цена в правиле не указана/);h.detail();assert.match(h.dialog(),/Расходуется только при &lt;условии&gt;/);assert.doesNotMatch(h.dialog(),/href="javascript/);
 }
});
test('recent material reference and unloaded book snapshot are distinct until exact-content lookup',async()=>{
 for(const changed of [false,true]){
  const memory=new Map([['skaz-catalog-recent-v1:'+JSON.stringify(['user-a','hero']),JSON.stringify([materialSpell.id])]]),h=harness('http:',true,memory);
  h.submit('');h.requests[0].resolve({entries:[{catalogId:materialSpell.id,status:'known',entry:{...materialSpell,...(changed?{text:'Личное исключение'}:{})}}]});respond(h.requests[1],coverage);respond(h.requests[2],{entry:materialSpell,materialReferences:[materialReference]});await settle();
  assert.match(h.region.innerHTML,/100 зм/);assert.doesNotMatch(h.region.innerHTML,/Справка не загружена|Стоимость не уточнена/);
  h.detail(1);assert.match(h.dialog(),/catalog-material-load/);assert.doesNotMatch(h.dialog(),/<dt>Стоимость|Справка не загружена/);h.click('catalog-material-load');const req=h.requests.findLast(r=>r.url.startsWith('/api/catalog/entry?'));respond(req,{entry:materialSpell,materialReferences:[materialReference]});await settle();
  if(changed){assert.match(h.region.outerHTML,/этой версии ещё не проверены/);assert.doesNotMatch(h.region.outerHTML,/100 зм/);}else{assert.match(h.region.outerHTML,/100 зм/);assert.match(h.region.outerHTML,/Не расходуется/);}
  assert.equal(h.additions.length,0);assert.equal(h.marks.length,0);
 }
});
test('on-demand material failure permits retry and late lookup cannot update another hero',async()=>{
 const h=harness('http:',true);h.submit('');h.requests[0].resolve({entries:[{entry:materialSpell,catalogId:materialSpell.id,status:'known'}]});respond(h.requests[1],coverage);await settle();h.detail();h.click('catalog-material-load');h.requests.findLast(r=>r.url.startsWith('/api/catalog/entry?')).reject(new Error('offline'));await settle();assert.match(h.region.textContent,/Можно повторить/);assert.equal(h.region.disabled,false);
 h.click('catalog-material-load');const pending=h.requests.findLast(r=>r.url.startsWith('/api/catalog/entry?'));h.setOwner('other:1');respond(pending,{entry:materialSpell,materialReferences:[materialReference]});await settle();assert.equal(h.region.outerHTML,undefined);
});
test('reader headings clear the measured sticky panel after wrapping or rotation',async()=>{
 const h=harness();h.submit('');respond(h.requests[0],{entries:[entry],total:1});respond(h.requests[1],coverage);await settle();h.detail();
 h.readerSize(232);h.click('',{catalogSection:'catalog-body-title'});assert.equal(h.region.style.scrollMarginTop,'296px');
 h.readerSize(112);h.click('',{catalogSection:'catalog-source-title'});assert.equal(h.region.style.scrollMarginTop,'176px');assert.equal(h.region.parentElement.open,true);
 h.readerSize(232,'static');h.click('',{catalogSection:'catalog-detail-title'});assert.equal(h.region.style.scrollMarginTop,'16px');
 h.readerToolbarSize(55);h.click('',{catalogSection:'catalog-body-title'});assert.equal(h.region.style.scrollMarginTop,'119px');
 h.readerToolbarSize(64);h.click('',{catalogSection:'catalog-source-title'});assert.equal(h.region.style.scrollMarginTop,'128px');
 assert.equal(h.requests.length,2);assert.equal(h.additions.length,0);
});

test('catalog uses shared checked spell facts with base dice and keeps changed personal cards readable',async()=>{
 const actual=bundledCatalog().bundle.entries.find(e=>e.id==='srd51:2014:spell:acid-splash');
 for(const changed of[false,true]){
  const card=structuredClone(actual);if(changed){card.source.usage='personal';card.text+=' Личное правило: 9d20.';}
  const h=harness();h.submit('',{kind:'spell'});respond(h.requests[0],{entries:[card],total:1});respond(h.requests[1],coverage);await settle();
  assert.equal(h.factsCalls.at(-1)[0],card);assert.equal(h.factsCalls.at(-1)[1],undefined);
  if(changed)assert.doesNotMatch(h.region.innerHTML,/catalog-tile-effect/);
  else assert.match(h.region.innerHTML,/class="catalog-tile-effect"[^>]*>спас ЛОВ · 1к6 кислота \(база\)<\/span>/);
  h.detail();assert.ok(h.dialog().includes(card.name.ru));
  if(changed){assert.match(h.dialog(),/Личное правило: 9d20/);assert.doesNotMatch(h.dialog(),/catalog-reader-summary/);}
  else assert.match(h.dialog(),/catalog-reader-summary[^>]*>спас ЛОВ · 1к6 кислота \(база\)<\/p>/);
  h.readSnapshot(card,()=>{},()=>true,'К игре',{spellFactsLevel:17});
  if(changed)assert.doesNotMatch(h.dialog(),/catalog-reader-summary/);
  else assert.match(h.dialog(),/catalog-reader-summary[^>]*>спас ЛОВ · 4к6 кислота<\/p>/);
  assert.equal(h.additions.length,0);
 }
});


test('game reference marks existing spell, creature and item facts for the compact reader', () => {
 const cases=[
  ['spell:magic-missile',[['Накладывание','1 действие'],['Дистанция','120 футов'],['Концентрация','Не нужна']]],
  ['monster:goblin',[['Класс доспеха','15'],['Хиты (базовые)','7'],['Опасность','1/4']]],
  ['item:potion-of-healing',[['Настройка','Не требуется'],['Лечение','2d4 + 2']]],
  ['item:staff-of-power',[['Настройка','Чародей, колдун или волшебник'],['Максимум зарядов','20']]],
 ];
 const entries=bundledCatalog().bundle.entries;
 for(const [suffix,expected] of cases){
  const record=entries.find(entry=>entry.id.endsWith(':'+suffix));
  assert.ok(record,suffix);
  const h=harness();
  let returned=false;
  h.readSnapshot(record,()=>{returned=true;},()=>true,'К поиску');
  const html=h.dialog();
  const chosen=[...html.matchAll(/<div class="catalog-fact-primary"><dt>([^<]+)<\/dt><dd>([^<]+)<\/dd><\/div>/g)].map(match=>match.slice(1));
  assert.deepEqual(chosen,expected,suffix);
  if(suffix==='item:staff-of-power')assert.match(html,/<div class="catalog-fact-recovery"><dt>Восстановление<\/dt><dd>На рассвете /);
  assert.match(html,/class="catalog-reference-note"/);
  assert.doesNotMatch(html,/catalog-add-inventory|catalog-add-spell/);
  h.click('catalog-reference-back');
  assert.ok(returned);
 }
});

test('the game reader goes to the actual top and keeps the heading focused',()=>{
 const h=harness();
 h.readSnapshot(entry,()=>{},()=>true,'К поиску');
 h.region.scrollTop=117;
 h.readerToolbarSize(55);
 h.click('',{catalogSection:'catalog-detail-title'});
 assert.equal(h.region.scrollTop,0);
 assert.deepEqual(h.movement.map(([action])=>action),['focus']);
 assert.equal(h.movement[0][1].preventScroll,true);
});

test('catalog resource refresh keeps equal result markup and replaces changed results after revalidation',async()=>{
 const h=harness('http:',true);
 let markup='',writes=0;
 Object.defineProperty(h.region,'innerHTML',{get:()=>markup,set:value=>{writes++;markup=value;}});
 h.submit('fixture',{kind:'mechanic'});
 respond(h.requests[0],{entries:[entry],total:1});
 respond(h.requests[1],coverage);
 await settle();
 const displayed=markup, count=writes;
 h.setOwner('hero:1');
 assert.equal(h.updateResources(),true);
 assert.equal(h.region['aria-busy'],'true');
 assert.equal(markup,displayed);
 h.detail();
 assert.equal(h.dialog(),'');
 respond(h.requests[2],{entries:[entry],total:1});
 respond(h.requests[3],coverage);
 await settle();
 assert.equal(writes,count);
 assert.equal(h.region['aria-busy'],'false');

 h.setOwner('hero:2');
 assert.equal(h.updateResources(),true);
 respond(h.requests[4],{entries:[{...entry,name:{ru:'Обновлённая запись',en:'Updated'}}],total:1});
 respond(h.requests[5],coverage);
 await settle();
 assert.equal(writes,count+1);
 assert.match(markup,/Обновлённая запись/);

 h.setResourceAllowed(false);
 h.setCatalogAllowed(false);
 h.setResourceConflict(true);
 const blockedImport={disabled:true,removeAttribute(){assert.fail('Conflict must not enable an import button');}};
 const currentMarkup=markup, priorRequests=h.requests.length;
 assert.equal(h.updateResources([blockedImport]),true);
 assert.equal(markup,currentMarkup);
 assert.equal(h.requests.length,priorRequests);
 assert.equal(blockedImport.disabled,true);
 h.detail();
 assert.match(h.dialog(),/Обновлённая запись/);

 h.setResourceConflict(false);
 assert.equal(h.updateResources(),false);
 assert.match(h.view(),/Загружаем каталог/);
});

test('a queued resource change keeps the mounted catalog snapshot for the same owner only',async()=>{
 const h=harness('http:',true);
 h.submit('fixture',{kind:'mechanic'});
 respond(h.requests[0],{entries:[entry],total:1});
 respond(h.requests[1],coverage);
 await settle();
 const mounted=h.region.innerHTML,requestCount=h.requests.length;
 const queued={resourceQueueChanged:true};
 h.setOwner('hero:1');
 h.setCharacterAllowed(false);
 assert.equal(h.updateResources([],queued),true);
 assert.equal(h.region.innerHTML,mounted);
 assert.equal(h.requests.length,requestCount);
 h.setResourceAllowed(false);
 h.setResourceConflict(true);
 assert.equal(h.updateResources([],queued),true);
 h.detail();
 assert.match(h.dialog(),/catalog-detail-title/);
 h.close();

 h.setOwner('other-hero:0','user-b');
 h.setResourceAllowed(true);
 h.setResourceConflict(false);
 h.updateResources([],queued);
 assert.equal(h.region['aria-busy'],'true');
 assert.notEqual(h.region.innerHTML,mounted);
 assert.ok(h.requests.length>requestCount);
});
test('sorting and filtering in place retains cards while the latest request settles',async()=>{
 const h=harness('http:',true);
 h.submit('fixture',{kind:'mechanic'});
 respond(h.requests[0],{entries:[entry],total:1});
 respond(h.requests[1],coverage);
 await settle();
 const displayed=h.region.innerHTML;
 assert.match(displayed,/data-catalog-entry=/);

 h.submit('fixture',{kind:'mechanic',sort:'name-desc'});
 assert.match(h.requests[2].url,/sort=name-desc/);
 assert.equal(h.region['aria-busy'],'true');
 assert.equal(h.searchStatus.textContent,'Поиск…');
 assert.equal(h.busyAction['aria-disabled'],'true');
 assert.equal(h.region.innerHTML,displayed);
 h.click('',{catalogLayout:'list'});
 assert.equal(h.region.innerHTML,displayed);
 assert.match(h.view(),/data-catalog-layout="list" aria-pressed="true"/);
 h.detail();
 assert.equal(h.dialog(),'');

 h.submit('fixture',{kind:'mechanic',mechanicCategory:'rest',sort:'name'});
 assert.match(h.requests[4].url,/sort=name&mechanicCategory=rest/);
 respond(h.requests[2],{entries:[],total:0});
 respond(h.requests[3],coverage);
 await settle();
 assert.equal(h.region.innerHTML,displayed);
 assert.equal(h.searchStatus.textContent,'Поиск…');
 respond(h.requests[4],{entries:[{...entry,name:{ru:'Отдых',en:'Rest'}}],total:1});
 respond(h.requests[5],coverage);
 await settle();
 assert.equal(h.region['aria-busy'],'false');
 assert.equal(h.searchStatus.textContent,'');
 assert.equal(h.busyAction.hasAttribute('aria-disabled'),false);
 assert.match(h.region.innerHTML,/catalog-view-list/);
 assert.match(h.region.innerHTML,/Отдых/);
});

test('retained catalog restores its import controls only if the current role allows it',async()=>{
 const h=harness('http:',true);
 h.submit('fixture',{kind:'mechanic'});
 respond(h.requests[0],{entries:[entry],total:1});
 respond(h.requests[1],coverage);
 await settle();
 const buttons=Array.from({length:2},()=>({disabled:true,removed:[],removeAttribute(name){this.removed.push(name);}}));
 h.setCatalogAllowed(false);
 assert.equal(h.updateResources(buttons),true);
 assert.ok(buttons.every(button=>button.disabled&&button.removed.length===0));
 h.setCatalogAllowed(true);
 assert.equal(h.updateResources(buttons),true);
 for(const button of buttons){
  assert.equal(button.disabled,false);
  assert.deepEqual(button.removed,['aria-disabled','title']);
 }
});


test('bestiary coverage writes only the count list when another coverage response arrives',async()=>{
 const h=harness();
 const counts=prepared=>({...coverage,scopes:{srd51CreatureTypes:{fey:{expected:6,installed:4,prepared}}}});
 h.submit('',{kind:'monster'});
 respond(h.requests[0],{entries:[],total:0});
 respond(h.requests[1],counts(5));await settle();
 const original=h.typeRegion.innerHTML;
 assert.match(h.view(),/<div id="catalog-about-panel" class="catalog-about"[^>]*>[\s\S]*?<div id="catalog-creature-coverage">/);
 assert.match(original,/<button type="button" id="catalog-creature-inventory">/);
 let writes=0;
 const list={_rows:original.split('<ul data-creature-coverage-rows>')[1].split('</ul>')[0],get innerHTML(){return this._rows;},set innerHTML(value){writes++;this._rows=value;}};
 h.typeRegion.querySelector=selector=>selector==='[data-creature-coverage-rows]'?list:null;
 for(const number of [6,6]){
  h.submit('',{kind:'monster'});
  respond(h.requests.at(-2),{entries:[],total:0});
  respond(h.requests.at(-1),counts(number));await settle();
  assert.equal(h.typeRegion.innerHTML,original);
  assert.match(list.innerHTML,/подготовлено 6 из 6/);
 }
 assert.equal(writes,1);
});
test('habitat uses the verified giant, fey and plant scope and leaves other categories unfiltered', async()=>{
 const h=harness();
 h.submit('',{kind:'monster',challengeMin:'5',habitat:'arctic'});
 assert.match(h.requests[0].url,/challengeMin=5/);
 assert.match(h.requests[0].url,/habitat=arctic/);
 respond(h.requests[0],{entries:[],total:0});
 respond(h.requests[1],{...coverage,filters:{monsterHabitats:['arctic','urban','unknown']}});
 await settle();
 assert.match(h.view(),/Местность · часть SRD 5\.1<select name="habitat">/);
 assert.match(h.view(),/value="arctic" selected>Арктика/);
 assert.match(h.view(),/Метки местности проверены у части карточек SRD 5\.1/);
 assert.doesNotMatch(h.view(),/value="unknown"/);
 h.changeKind('spell');
 assert.doesNotMatch(h.view(),/name="habitat"/);
 h.submit('',{kind:'spell'});
 assert.doesNotMatch(h.requests.at(-2).url,/habitat=/);
});

test('spell damage selection is scoped to the spell view and is submitted with the other filters', async()=>{
 const h=harness();
 h.submit('',{kind:'spell',level:'3',damageType:'fire'});
 assert.match(h.requests[0].url,/level=3/);
 assert.match(h.requests[0].url,/damageType=fire/);
 respond(h.requests[0],{entries:[],total:0});
 respond(h.requests[1],{...coverage,filters:{spellDamageTypes:['fire','lightning','slashing']}});
 await settle();
 assert.match(h.view(),/Прямой урон · проверено<select name="damageType">/);
 assert.match(h.view(),/value="fire" selected>Огонь/);
 assert.match(h.view(),/value="slashing">Рубящий/);
 h.changeKind('monster');
 assert.doesNotMatch(h.view(),/name="damageType"/);
 h.submit('',{kind:'monster'});
 assert.doesNotMatch(h.requests.at(-2).url,/damageType=/);
});

const publisherFixture = {
  status:'ready',
  items:[{
    referenceId:'phb-2014/dndsu:spells:312', name:{ru:'Сглаз',en:'Hex'},level:1,ruleset:'5e-2014',
    source:{id:'phb-2014',title:"Player's Handbook",url:'https://www.dndbeyond.com/spells/2317-hex'},
  }],
};
const publisherCoverage = {
  ...coverage,filters:{sources:{spell:["Player's Handbook",'SRD 5.1']}},
  spellSourceLinkSources:[{id:'phb-2014',title:"Player's Handbook",ruleset:'5e-2014'}],
};

test('a publisher result is a safe external link separate from playable entries and source counts',async()=>{
  const h=harness();
  h.submit('Hex',{kind:'spell',level:'1',source:"Player's Handbook"});
  const params=new URL(h.requests[0].url,'http://127.0.0.1').searchParams;
  assert.equal(params.get('includeSpellSourceLinks'),'1');
  assert.equal(params.get('level'),'1');
  assert.equal(params.get('source'),"Player's Handbook");
  const original=publisherFixture.items[0];
  const unsafe={...original,source:{...original.source,url:'https://www.dndbeyond.com.evil.invalid/spells/2317-hex'}};
  const escaped={...original,name:{ru:'<эм>',en:'Hex'},level:0};
  respond(h.requests[0],{entries:[],total:0,spellSourceLinks:{...publisherFixture,items:[original,unsafe,escaped]}});
  respond(h.requests[1],publisherCoverage);
  await settle();
  assert.match(h.region.innerHTML,/В СКАЗ нет карточки по этому запросу/);
  const links=h.publisherRegion.innerHTML;
  assert.match(links,/Ссылки на правила 2014/);
  assert.match(links,/href="https:\/\/www\.dndbeyond\.com\/spells\/2317-hex" target="_blank" rel="noopener noreferrer"/);
  assert.match(links,/Сглаз, D&amp;D Beyond, новая вкладка/);
  assert.match(links,/&lt;эм&gt;/);
  assert.match(links,/Заговор · Книга игрока/);
  assert.doesNotMatch(links,/evil\.invalid|data-catalog-entry|Подготовить|Применить/);
  assert.equal([...h.view().matchAll(/value="Player&#39;s Handbook"/g)].length,1);
  assert.match(h.view(),/value="Player&#39;s Handbook" selected>Книга игрока/);
  h.submit('Hex',{kind:'spell',level:'2',source:"Player's Handbook"});
  assert.equal(h.publisherRegion.innerHTML,'');
  respond(h.requests[2],{entries:[],total:0,spellSourceLinks:{status:'ready',items:[]}});
  respond(h.requests[3],coverage);
  await settle();
  assert.match(h.view(),/value="Player&#39;s Handbook" selected/);
  h.submit('Hex',{kind:'monster'});
  assert.doesNotMatch(h.requests.at(-2).url,/includeSpellSourceLinks/);
});

test('the external link describes a different signed-out bookstore without replacing the search source',async()=>{
  const h=harness();
  const tasha={id:'tashas-cauldron',title:'Tasha’s Cauldron of Everything',ruleset:'5e-2014'};
  const source={...tasha,url:'https://www.dndbeyond.com/spells/2410-booming-blade',signedOutBook:'Sword Coast <Guide>'};
  h.submit('Booming Blade',{kind:'spell',level:'0',source:tasha.title});
  const spell={ruleset:tasha.ruleset,level:0,name:{ru:'Громовой клинок',en:'Booming Blade'},source};
  const emptyNote={...spell,source:{...source,signedOutBook:' \t '}};
  const incorrectNote={...publisherFixture.items[0],source:{...publisherFixture.items[0].source,signedOutBook:'Another book'}};
  respond(h.requests[0],{entries:[],total:0,spellSourceLinks:{status:'ready',items:[spell,emptyNote,incorrectNote]}});
  respond(h.requests[1],{...publisherCoverage,filters:{sources:{spell:[tasha.title]}},spellSourceLinkSources:[tasha]});
  await settle();
  const links=h.publisherRegion.innerHTML;
  assert.match(links,/Tasha’s Cauldron of Everything · D&amp;D 2014/);
  assert.match(links,/id="catalog-publisher-access-0">Без входа D&amp;D Beyond открывает витрину книги «Sword Coast &lt;Guide&gt;»/);
  assert.match(links,/href="https:\/\/www\.dndbeyond\.com\/spells\/2410-booming-blade" target="_blank" rel="noopener noreferrer" aria-describedby="catalog-publisher-access-0"/);
  assert.equal(links.match(/Без входа D&amp;D Beyond/g).length,1);
  assert.match(h.view(),/value="Tasha’s Cauldron of Everything" selected/);
});

test('publisher-only failure keeps cards, retries submitted filters and ignores a late group',async()=>{
  const h=harness();
  h.submit('Hex',{kind:'spell',level:'1'});
  respond(h.requests[0],{entries:[entry],total:1,spellSourceLinks:{status:'unavailable',items:[]}});
  respond(h.requests[1],publisherCoverage);
  await settle();
  assert.match(h.region.innerHTML,/Найдено: 1/);
  assert.match(h.publisherRegion.innerHTML,/catalog-publisher-retry/);
  h.click('catalog-publisher-retry');
  assert.match(h.requests[2].url,/q=Hex.*level=1/);
  assert.match(h.region.innerHTML,/Найдено: 1/);
  assert.equal(h.publisherRegion.innerHTML,'');
  h.submit('Fireball',{kind:'spell'});
  respond(h.requests[4],{entries:[entry],total:1,spellSourceLinks:{status:'ready',items:[]}});
  respond(h.requests[5],publisherCoverage);
  await settle();
  respond(h.requests[2],{entries:[],total:0,spellSourceLinks:publisherFixture});
  respond(h.requests[3],publisherCoverage);
  await settle();
  assert.equal(h.publisherRegion.innerHTML,'');
  assert.match(h.region.innerHTML,/Найдено: 1/);
});

test('an open catalog tab retries once without publisher enrichment after an API rollback',async()=>{
  const h=harness();
  h.submit('Hex',{kind:'spell',level:'1'});
  h.requests[0].resolve({ok:false,status:400});
  respond(h.requests[1],coverage);
  await settle();
  assert.equal(h.requests.length,3);
  assert.match(h.requests[2].url,/kind=spell.*level=1/);
  assert.doesNotMatch(h.requests[2].url,/includeSpellSourceLinks/);
  respond(h.requests[2],{entries:[entry],total:1});
  await settle();
  assert.match(h.region.innerHTML,/Найдено: 1/);
  assert.equal(h.publisherRegion.innerHTML,'');
});

test('legacy API compatibility does not repeat a search superseded while awaiting coverage',async()=>{
  const h=harness();
  h.submit('Hex',{kind:'spell',level:'1'});
  h.requests[0].resolve({ok:false,status:400});
  h.submit('Fireball',{kind:'spell'});
  respond(h.requests[2],{entries:[entry],total:1});
  respond(h.requests[3],publisherCoverage);
  await settle();
  respond(h.requests[1],coverage);
  await settle();
  assert.equal(h.requests.length,4);
  assert.match(h.region.innerHTML,/Найдено: 1/);
  assert.equal(h.publisherRegion.innerHTML,'');
});

test('returning to the catalog restarts compatibility search cancelled on another page',async()=>{
  const h=harness();
  h.submit('Hex',{kind:'spell',level:'1'});
  h.requests[0].resolve({ok:false,status:400});
  h.setPage('map');
  respond(h.requests[1],coverage);
  await settle();
  assert.equal(h.requests.length,2);
  h.setPage('library');
  h.view();
  assert.equal(h.tasks.length,1);
  h.tasks.shift()();
  assert.match(h.requests[2].url,/q=Hex.*level=1/);
  respond(h.requests[2],{entries:[entry],total:1});
  respond(h.requests[3],publisherCoverage);
  await settle();
  assert.match(h.region.innerHTML,/Найдено: 1/);
  assert.equal(h.region['aria-busy'],'false');
});

test('EEPC external links require the reviewed PDF, a bounded page and the correct source id',async()=>{
  const h=harness();
  const url='https://media.wizards.com/2016/downloads/DND/EE-Players-Companion.pdf#page=17';
  const title='Elemental Evil Player’s Companion';
  const allowed={
    referenceId:'eepc-pdf-2016/dndsu:spells:410', name:{ru:'Сотворение костра',en:'Create Bonfire'},
    level:0,ruleset:'5e-2014',source:{id:'eepc-pdf-2016',title,url},
  };
  h.submit('Create Bonfire',{kind:'spell',level:'0',source:title});
  respond(h.requests[0],{entries:[],total:0,spellSourceLinks:{
    status:'ready',items:[
      allowed,
      {...allowed,source:{...allowed.source,url:url.replace('#page=17','#page=25')}},
      {...allowed,source:{...allowed.source,url:url.replace('.pdf#','.pdf?download=1#')}},
      {...allowed,source:{...allowed.source,id:'phb-2014'}},
    ],
  }});
  respond(h.requests[1],{...coverage,spellSourceLinkSources:[{id:allowed.source.id,title,ruleset:'5e-2014'}]});
  await settle();
  const html=h.publisherRegion.innerHTML;
  assert.equal([...html.matchAll(/href=/g)].length,1);
  assert.match(html,/EE-Players-Companion\.pdf#page=17/);
  assert.match(html,/Заговор · Стихийное зло · PDF · D&amp;D 2014/);
  assert.match(html,/Wizards of the Coast, новая вкладка/);
  assert.match(h.view(),/selected>Стихийное зло · PDF<\/option>/);
});

test('Xanathar entries reuse the protected D&D Beyond link and show their source option once',async()=>{
  const h=harness();
  const source={id:'xge-2017',title:'Xanathar’s Guide to Everything',ruleset:'5e-2014'};
  const link={
    referenceId:'xge-2017/dndsu:spells:465',name:{ru:'Церемония',en:'Ceremony'},level:1,ruleset:'5e-2014',
    source:{...source,url:'https://www.dndbeyond.com/spells/14760-ceremony'},
  };
  h.submit('Церемония',{kind:'spell',source:source.title,level:'1'});
  respond(h.requests[0],{entries:[],total:0,spellSourceLinks:{status:'ready',items:[link]}});
  respond(h.requests[1],{...coverage,filters:{sources:{spell:[source.title]}},spellSourceLinkSources:[source]});
  await settle();
  assert.match(h.publisherRegion.innerHTML,/href="https:\/\/www\.dndbeyond\.com\/spells\/14760-ceremony"/);
  assert.match(h.publisherRegion.innerHTML,/Руководство Занатара обо всём · D&amp;D 2014/);
  assert.equal([...h.view().matchAll(/Руководство Занатара обо всём<\/option>/g)].length,1);
});

test('publisher rows and source options support a reviewed additional digital title with the same safe link contract',async()=>{
  const h=harness();
  const source={id:'tashas-cauldron',title:'Tasha’s Cauldron of Everything',ruleset:'5e-2014'};
  const valid={
    referenceId:'tashas-cauldron/dndsu:spells:1864',name:{ru:'Расщепление разума',en:'Mind Sliver'},level:0,ruleset:'5e-2014',
    source:{...source,url:'https://www.dndbeyond.com/spells/718568-mind-sliver'},
  };
  h.submit('Mind Sliver',{kind:'spell',source:source.title,level:'0'});
  respond(h.requests[0],{entries:[],total:0,spellSourceLinks:{status:'ready',items:[
    valid,
    {...valid,source:{...valid.source,url:'https://www.dndbeyond.com.evil.invalid/spells/718568-mind-sliver'}},
    {...valid,source:{...valid.source,id:'__proto__'}},
    {...valid,source:{...valid.source,id:'unlisted-book'}},
    {...valid,source:{...valid.source,title:'Other publication'}},
  ]}});
  respond(h.requests[1],{...coverage,filters:{sources:{spell:[source.title]}},spellSourceLinkSources:[source]});
  await settle();
  assert.equal([...h.publisherRegion.innerHTML.matchAll(/href=/g)].length,1);
  assert.match(h.publisherRegion.innerHTML,/Tasha’s Cauldron of Everything · D&amp;D 2014/);
  assert.match(h.publisherRegion.innerHTML,/Расщепление разума, D&amp;D Beyond, новая вкладка/);
  assert.equal([...h.view().matchAll(/Tasha’s Cauldron of Everything<\/option>/g)].length,1);
});

test('catalog never retains visible text across a different character or account',async()=>{
 for(const [nextContext,nextUser] of [['hero-two:0','user-a'],['hero:0','user-b']]){
  const h=harness('http:',true);
  const own={...entry,name:{ru:'Личная старая карточка',en:'Previous result'}};
  h.submit('private',{kind:'mechanic'});
  respond(h.requests[0],{entries:[own],total:1});
  respond(h.requests[1],coverage);
  await settle();
  h.draft('q','new query');
  h.submit('new query',{kind:'mechanic'});
  assert.match(h.region.innerHTML,/Личная старая карточка/);
  h.setOwner(nextContext,nextUser);
  h.click('',{catalogLayout:'list'});
  assert.doesNotMatch(h.region.innerHTML,/Личная старая карточка/);
  h.updateResources();
  assert.doesNotMatch(h.region.innerHTML,/Личная старая карточка/);
  respond(h.requests[2],{entries:[own],total:1});
  respond(h.requests[3],coverage);
  await settle();
  assert.doesNotMatch(h.region.innerHTML,/Личная старая карточка/);
  assert.equal(h.searchStatus.textContent,'');
 }
});

test('a selected private source stays with its original catalog view when old search replies arrive late', async () => {
 const label = 'Источник прежнего персонажа';
 const publicLabel = 'Общий справочный источник';
 for (const [nextContext, nextUser] of [['hero-two:0', 'user-a'], ['hero:0', 'user-b']]) {
  const h = harness('http:', true);
  const own = {...entry, kind:'item', name:{ru:'Вымышленная учётная карточка', en:'Fixture card'},
    source:{...entry.source, title:label}};
  const privateCoverage = {...coverage, filters:{sources:{item:[label, publicLabel]}}};
  const publicCoverage = {...coverage, filters:{sources:{item:[publicLabel]}}};

  h.submit('', {kind:'item', source:label, sort:'name'});
  respond(h.requests[0], {entries:[own], total:1});
  respond(h.requests[1], privateCoverage);
  await settle();
  assert.match(h.view(), new RegExp('value="' + label + '" selected'));

  h.submit('fixture', {kind:'item', source:label, sort:'name-desc'});
  assert.equal(new URL(h.requests[2].url, 'http://fixture.invalid').searchParams.get('source'), label);
  h.setOwner(nextContext, nextUser);
  h.updateResources();
  assert.ok(h.requests.length >= 6, 'The changed context requests a fresh catalog');
  const currentSearch = new URL(h.requests[4].url, 'http://fixture.invalid').searchParams;
  assert.equal(currentSearch.get('sort'), 'name-desc');
  // Never send the previous hero's free text to the next catalog.
  assert.equal(currentSearch.get('q'), '');
  assert.equal(currentSearch.get('offset'), '0');
  assert.equal(currentSearch.has('source'), false);
  assert.doesNotMatch(h.view(), new RegExp(label));

  respond(h.requests[4], {entries:[], total:0});
  respond(h.requests[5], publicCoverage);
  await settle();
  respond(h.requests[2], {entries:[own], total:1});
  respond(h.requests[3], privateCoverage);
  await settle();
  assert.match(h.view(), new RegExp(publicLabel));
  assert.doesNotMatch(h.view() + h.region.innerHTML, new RegExp(label + '|Вымышленная учётная карточка'));
 }
});

test('catalog home keeps its current cards after a resource revision in the same game',async()=>{
 const h=harness('http:',true);
 const spell={...entry,name:{ru:'Заклинание дома',en:'Home spell'}};
 h.submit('');
 h.requests[0].resolve({entries:[{entry:spell}]});
 respond(h.requests[1],coverage);
 await settle();
 const initial=h.region.innerHTML;
 assert.match(initial,/Заклинание дома/);
 h.setOwner('hero:1');
 h.updateResources();
 assert.equal(h.region.innerHTML,initial);
 assert.equal(h.searchStatus.textContent,'Поиск…');
 h.requests[2].resolve({entries:[]});
 respond(h.requests[3],coverage);
 await settle();
 assert.doesNotMatch(h.region.innerHTML,/Заклинание дома/);
});

test('catalog recovers only the missing home book after a confirmed repeat with the same revision',async()=>{
 const recent={...entry,id:'fixture-recent-1',name:{ru:'Недавняя карточка',en:'Recent card'}};
 const owner=JSON.stringify(['user-a','hero']);
 const h=harness('http:',true,new Map([['skaz-catalog-recent-v1:'+owner,JSON.stringify([recent.id])]]));
 h.setCharacterAllowed(false);
 h.submit('');
 h.requests[0].reject(new Error('Book cannot be read with the queued revision'));
 respond(h.requests[1],coverage);
 respond(h.requests[2],{entry:recent});
 await settle();
 assert.match(h.region.innerHTML,/Недавняя карточка/);
 assert.match(h.region.innerHTML,/Книга появится после подтверждения/);
 assert.doesNotMatch(h.region.innerHTML,/Каталог недоступен/);
 assert.equal(h.updateResources([],{resourceQueueChanged:true,resourceSettled:true}),true);
 assert.equal(h.requests.length,3);

 h.setCharacterAllowed(true);
 assert.equal(h.updateResources([],{resourceQueueChanged:true,resourceSettled:true}),true);
 assert.match(h.region.innerHTML,/Недавняя карточка/);
 const memorized={...entry,id:'fixture-book-1',name:{ru:'Заклинание из книги',en:'Spell from the book'}};
 h.requests[3].resolve({entries:[{entry:memorized}]});
 respond(h.requests[4],coverage);
 respond(h.requests[5],{entry:recent});
 await settle();
 assert.match(h.region.innerHTML,/Недавняя карточка/);
 assert.match(h.region.innerHTML,/Заклинание из книги/);
 assert.doesNotMatch(h.region.innerHTML,/Книга появится после подтверждения/);
});

test('retrying a failed home book leaves the recent catalog group on screen',async()=>{
 const recent={...entry,id:'fixture-recent-2',name:{ru:'Карточка остаётся',en:'Retained card'}};
 const owner=JSON.stringify(['user-a','hero']);
 const h=harness('http:',true,new Map([['skaz-catalog-recent-v1:'+owner,JSON.stringify([recent.id])]]));
 h.submit('');
 h.requests[0].reject(new Error('Failed to read the book'));
 respond(h.requests[1],coverage);
 respond(h.requests[2],{entry:recent});
 await settle();
 const markup=h.region.innerHTML;
 assert.match(markup,/Повторить загрузку книги/);
 h.click('catalog-retry');
 assert.equal(h.region.innerHTML,markup);
 respond(h.requests[4],coverage);
 respond(h.requests[5],{entry:recent});
 h.click('catalog-retry');
 assert.equal(h.requests.length,6);
 h.requests[3].reject(new Error('Still unavailable'));
 await settle();
 assert.equal(h.region.innerHTML,markup);
 h.click('catalog-retry');
 assert.equal(h.requests.length,9);
 respond(h.requests[7],coverage);
 respond(h.requests[8],{entry:recent});
 h.requests[6].resolve({entries:[]});
 await settle();
 assert.match(h.region.innerHTML,/Карточка остаётся/);
 assert.doesNotMatch(h.region.innerHTML,/Повторить загрузку книги/);
});
test('failure of an earlier query keeps the mounted cards for the next draft',async()=>{
 const h=harness('http:',true);
 const old={...entry,name:{ru:'Первая карточка',en:'First result'}};
 h.submit('first',{kind:'mechanic'});
 respond(h.requests[0],{entries:[old],total:1});
 respond(h.requests[1],coverage);
 await settle();
 const displayed=h.region.innerHTML;
 h.submit('second',{kind:'mechanic'});
 h.draft('q','third');
 h.requests[2].reject(new Error('Earlier request failed'));
 respond(h.requests[3],coverage);
 await settle();
 assert.equal(h.region.innerHTML,displayed);
 assert.equal(h.searchStatus.textContent,'Запрос изменён');
 assert.equal(h.busyAction['aria-disabled'],'true');
 h.submit('third',{kind:'mechanic'});
 assert.equal(h.region.innerHTML,displayed);
 assert.equal(h.searchStatus.textContent,'Поиск…');
 respond(h.requests[4],{entries:[],total:0});
 respond(h.requests[5],coverage);
 await settle();
 assert.match(h.region.innerHTML,/Ничего не найдено/);
 assert.equal(h.searchStatus.textContent,'');
});

test('artifact search reports older APIs and only relaxes filters after an explicit action',async()=>{
 const h=harness('http:',true);
 const fields={kind:'artifact',itemType:'wondrous',attunement:'true',source:'SRD',sort:'item-type'};
 h.submit('Orb',fields);
 h.requests[0].resolve({ok:false,status:400});
 respond(h.requests[1],coverage);
 await settle();
 assert.match(h.region.innerHTML,/Фильтры артефактов недоступны/);
 assert.equal(h.requests.length,2);
 h.click('catalog-artifact-clear');
 const params=new URL(h.requests[2].url,'http://fixture').searchParams;
 assert.equal(params.get('q'),'Orb');
 assert.equal(params.get('kind'),'artifact');
 assert.equal(params.get('source'),'SRD');
 assert.equal(params.has('itemType'),false);
 assert.equal(params.has('attunement'),false);
 assert.equal(params.has('sort'),false);
 respond(h.requests[2],{entries:[entry],total:1});
 respond(h.requests[3],coverage);
 await settle();
 assert.match(h.region.innerHTML,/Найдено: 1/);
});

test('artifact validation errors on a current API are not mistaken for a rollback',async()=>{
 const h=harness('http:',true);
 h.submit('Orb',{kind:'artifact',itemType:'invalid'});
 h.requests[0].resolve({ok:false,status:400});
 respond(h.requests[1],{...coverage,filters:{sources:{artifact:[]}}});
 await settle();
 assert.match(h.region.innerHTML,/Каталог недоступен/);
 assert.doesNotMatch(h.region.innerHTML,/catalog-artifact-clear/);
});

test('artifact type labels agree in filters, cards and list results',async()=>{
 const h=harness();
 const unknownType={...entry,kind:'artifact',artifact:{type:'other',attunement:false}};
 h.submit('',{kind:'artifact',itemType:'other'});
 respond(h.requests[0],{entries:[unknownType],total:1});
 respond(h.requests[1],coverage);
 await settle();
 assert.match(h.view(),/value="other" selected>Другое/);
 assert.match(h.region.innerHTML,/Артефакт · Другое/);
 h.click('',{catalogLayout:'list'});
 assert.match(h.region.innerHTML,/>Другое</);
});


test('the Feats tab keeps the feat restriction for a bilingual search and removes it when leaving', async () => {
  const h = harness();
  if (!h.view().includes('data-catalog-kind="feat"')) assert.fail('Missing Feats tab');
  h.click('', { catalogKind: 'feat' });
  assert.match(h.requests[0].url, /kind=mechanic&mechanicCategory=feat/);
  h.submit('Grappler', { kind: 'feat' });
  assert.match(h.requests.find(request => request.url.includes('q=Grappler')).url, /kind=mechanic&mechanicCategory=feat/);
  h.click('', { catalogKind: 'spell' });
  const spellRequest = h.requests.findLast(request => request.url.includes('kind=spell'));
  assert.ok(spellRequest);
  assert.doesNotMatch(spellRequest.url, /mechanicCategory/);
});

test('explicit inventory search reveals a clipped match unless the player moved on', async()=>{
 for(const action of ['submit','scroll','focus','fits','stale']){
  const h=harness('http:',true);
  const picker=h.inventoryPicker('Rope');
  const first={getBoundingClientRect:()=>({top:185,bottom:275})};
  picker.results.querySelector=s=>s==='[data-pick-entry]'?first:null;
  picker.scroll.getBoundingClientRect=()=>({top:60,bottom:action==='fits'?320:198});
  const response={entries:[{kind:'artifact',name:{ru:'Верёвка',en:'Rope'}}],total:1};
  respond(h.requests[0],response);
  await settle();
  assert.equal(picker.scroll.scrollTop,0,'opening the picker keeps filters visible');
  picker.submit();
  if(action==='scroll')picker.scroll.scrollTop=25;
  if(action==='focus')h.focusNode(picker.next);
  if(action==='stale')picker.submit();
  respond(h.requests[1],response);
  await settle();
  assert.equal(picker.scroll.scrollTop,action==='submit'?121:action==='scroll'?25:0,action);
 }
});

test('item picker keeps the search and explains late success or failure after a revision change', async()=>{
 for(const success of [true,false]){
  const h=harness('http:',true);
  const picker=h.inventoryPicker('Rope');
  respond(h.requests[0],{entries:[],total:0});
  await settle();
  picker.results.innerHTML='<button>Earlier item</button>';
  h.focusNode(picker.next);
  picker.submit();
  assert.equal(h.requests.length,2);
  h.setOwner('hero:1');
  if(success)respond(h.requests[1],{entries:[],total:0});
  else h.requests[1].resolve({ok:false,status:503});
  await settle();
  assert.match(picker.status.textContent,/Закрой окно, обнови игру/);
  assert.equal(picker.results.innerHTML,'');
  assert.equal(picker.results['aria-busy'],'false');
  assert.equal(picker.pages.hidden,true);
  assert.equal(picker.field.value,'Rope');
  assert.equal(h.activeId(),'inventory-picker-query');
  h.focusNode(null);
  picker.submit();
  assert.equal(h.requests.length,2);
 }
});

test('catalog restores a live selection only when the same draft replaces the focused field',()=>{
 const h=harness();
 for(const reason of ['attached','different','dialog','moved','same']){
  const old={name:'q',form:{id:'catalog-search'},value:'щит',selectionStart:1,selectionEnd:3,selectionDirection:'backward',scrollLeft:8,isConnected:true};
  const restore=h.captureQuery(old);
  old.isConnected=reason==='attached';
  let range;
  const next={value:reason==='different'?'меч':old.value,focus(){this.focused=true},setSelectionRange(...r){range=r}};
  restore(next,reason);
  assert.equal(Boolean(next.focused),reason==='same',reason);
  if(reason==='same'){
   assert.deepEqual(range,[1,3,'backward']);
   assert.equal(next.scrollLeft,8);
  }
 }
});
test('pending catalog queries survive a revision but never follow a different game or user',()=>{
 for(const [key,user] of [['other:1','user-a'],['hero:2','user-b']]){
  const h=harness('http:',true);
  h.view();
  h.submit('original',{kind:'spell'});
  h.draft('q','private draft');
  h.setOwner('hero:1');
  assert.match(h.view(),/value="private draft"/);
  h.setOwner(key,user);
  const next=h.view();
  assert.doesNotMatch(next,/private draft|value="original"/);
  assert.match(next,/name="q"[^>]*value=""/);
 }
});

test('applied catalog query survives the same hero revision only',()=>{
 for(const [key,user] of [['hero-two:0','user-a'],['hero:0','user-b']]){
  const h=harness('http:',true);
  h.view();h.submit('Проводник',{kind:'mechanic'});
  h.setOwner('hero:1','user-a');
  assert.match(h.view(),/value="Проводник"/);
  h.setOwner(key,user);
  assert.doesNotMatch(h.view(),/value="Проводник"/);
 }
});

test('a queued catalog search checks ownership even before the next render',()=>{
 for(const key of ['hero:1','other:1']){
  const h=harness('http:',true);
  h.view();
  let count=0;
  const fire=h.pendingSearch(()=>count++);
  h.setOwner(key);
  fire();
  assert.equal(count,key==='hero:1'?1:0);
 }
});

test('filter focus stays in the same category and on an available control of the new form',()=>{
 for(const reason of ['same','category','type','foreign','disabled','hidden']){
  assert.equal(harness().replaceFilter(reason),reason==='same',reason);
 }
});

test('reader dismissal reveals its title while a background update anchors only a visible title',async()=>{
 for(const [options,expected] of [
  [{fromDialog:true},['focus','reveal']],
  [{visible:true},['focus',94,'reveal']],
  [{},['focus']]
 ]){
  const h=harness('http:',true);
  h.submit('fixture',{kind:'mechanic'});
  respond(h.requests[0],{entries:[{...entry,id:'fixture'}],total:1});respond(h.requests[1],coverage);
  await settle();
  const resume=h.entryReturn(options);
  assert.deepEqual(resume(),expected);
  const stale=h.entryReturn(options);
  h.setOwner('another-game:1');
  assert.deepEqual(stale(),[]);
 }
});

test('late pagination focus checks the current game, draft, button availability and chosen focus',async()=>{
 for(const reason of ['same','account','game','disabled','draft','moved','dialog']){
  const h=harness('http:',true);
  h.submit('fixture',{kind:'mechanic'});
  respond(h.requests[0],{entries:[{...entry,id:'fixture'}],total:42});
  respond(h.requests[1],coverage);
  await settle();
  const restore=h.pagerReturn('catalog-next-bottom',{disabled:reason==='disabled'});
  if(reason==='game')h.setOwner('another-game:1');
  if(reason==='account')h.setOwner('hero:1','other-user');
  if(reason==='moved')h.focusNode({name:'q'});
  if(reason==='draft')h.draft('q','other');
  if(reason==='dialog')h.otherModal();
  assert.equal(restore(),reason==='same',reason);
 }
});

test('open reader resumes a pending sheet only for the same owner, spell, permissions and learning mode',async()=>{
 const spell={...entry,id:'pending-spell',kind:'spell',spell:{level:1,components:['V']}};
 for(const scenario of ['same','account','game','permission','mode','content','closed','always']){
  const h=harness('http:',true);
  const load=async data=>{
   const [list,sources]=h.requests.slice(-2);
   respond(list,{entries:[data],total:1});respond(sources,coverage);
   await settle();
   const owned=scenario==='always'?[{catalogId:spell.id,status:'prepared',alwaysPrepared:true}]:[];
   h.requests.filter(r=>r.book).at(-1).resolve({entries:owned});
   await settle();
  };
  h.sheetState('saving');h.setCharacterAllowed(false);
  h.submit('fixture',{kind:'spell'});await load(spell);
  const editor=h.spellControls['catalog-add-spell'];
  editor.disabled=true;
  h.detail();
  assert.match(h.spellControls['catalog-book-status'].textContent,/Сохраняем лист/);
  if(scenario==='closed')h.close();
  if(scenario==='mode')h.learningMode('known');
  h.sheetState(null);
  h.setCharacterAllowed(scenario!=='permission');
  h.setOwner(scenario==='game'?'another:1':'hero:1',scenario==='account'?'user-b':'user-a');
  h.updateResources();
  await load(scenario==='content'?{...spell,text:'Changed'}:spell);
  assert.equal(editor.disabled,scenario!=='same',scenario);
  assert.equal(h.marks.length,0);
  if(scenario==='same'){
   editor.onclick();
   assert.equal(h.additions[0].id,spell.id);
  }
  if(scenario==='always')assert.match(h.spellControls['catalog-book-status'].textContent,/Постоянно/);
 }
});

test('item reader only restores the same visible item for its owner after a sheet retry',async()=>{
 for(const scenario of ['same','artifact','game','account','permission','content','closed','removed','pending']){
  const h=harness('http:',true),{button,field}=h.inventoryControls();
  const item={...entry,id:'pending-item',kind:scenario==='artifact'?'artifact':'item'};
  const load=async entries=>{
   const [list,sources]=h.requests.slice(-2);
   respond(list,{entries,total:entries.length});respond(sources,coverage);
   await settle();
  };
  h.sheetState('saving');h.setCharacterAllowed(false);
  h.submit('fixture',{kind:item.kind});await load([item]);
  h.detail();
  assert.match(field.textContent,/Сохраняем лист/);
  assert.ok(button.disabled);
  if(scenario==='closed')h.close();
  h.sheetState(scenario==='pending'?'pending':null);
  h.setCharacterAllowed(scenario!=='permission');
  h.setOwner(scenario==='game'?'another:1':'hero:1',scenario==='account'?'user-b':'user-a');
  h.updateResources();
  await load(scenario==='removed'?[]:[scenario==='content'?{...item,text:'Changed'}:item]);
  const allowed=['same','artifact'].includes(scenario);
  assert.equal(button.disabled,!allowed,scenario);
  assert.equal(h.additions.length,0);
  button.onclick?.();
  assert.deepEqual(h.additions.map(e=>e.id),allowed?[item.id]:[]);
 }
});

test('a session summon keeps its local action until the catalog changes and rechecks the verified creature',async()=>{
 for(const scenario of ['same','account','game','content','limit','closed','local','removed','next','switch-during-check']){
  const h=harness('http:',true),{button,field,allow}=h.summonControls();
  const creature={...entry,id:'pending-monster',kind:'monster'};
  const load=async entries=>{
   const [list,sources]=h.requests.slice(-2);
   respond(list,{entries,total:entries.length});respond(sources,coverage);
   await settle();
  };
  h.setCharacterAllowed(false);
  h.sheetState('saving');
  h.submit('fixture',{kind:'monster'});await load([creature]);h.detail();
  const original=button.onclick;
  if(scenario==='local'){
   original();
   assert.deepEqual(h.additions.map(e=>e.id),[creature.id]);
   continue;
  }
  h.sheetState(null);
  h.setOwner(scenario==='game'?'other:1':'hero:1',scenario==='account'?'user-b':'user-a');
  h.updateResources();
  assert.equal(button['aria-disabled'],'true');
  original();
  assert.equal(h.additions.length,0);
  if(scenario==='closed')h.close();
  if(scenario==='switch-during-check'){
   assert.equal(button['aria-busy'],'true');
   const originalRequests=h.requests.slice(-2);
   h.setOwner('other:1','user-b');h.updateResources();
   assert.equal(button['aria-busy'],undefined);
   assert.match(field.textContent,/Открой карточку заново/);
   await load([creature]);
   h.setOwner('hero:2');h.updateResources();await load([creature]);
   respond(originalRequests[0],{entries:[creature],total:1});respond(originalRequests[1],coverage);await settle();
   assert.equal(button['aria-disabled'],'true');
   assert.equal(button.onclick,null);
   assert.equal(h.additions.length,0);
   continue;
  }
  if(scenario==='limit')allow(false);
  await load(scenario==='removed'?[]:[scenario==='content'?{...creature,text:'Changed'}:creature]);
  assert.equal(h.additions.length,0);
  if(scenario==='next'){
   const restored=button.onclick;
   h.setOwner('hero:2');h.updateResources();
   restored();assert.equal(h.additions.length,0);
   await load([creature]);
  }
  button.onclick?.();
  assert.equal(h.additions.length,['same','next'].includes(scenario)?1:0,scenario);
  if(['content','removed','game','account','limit'].includes(scenario))assert.match(field.textContent,/Открой карточку заново/);
 }
});
