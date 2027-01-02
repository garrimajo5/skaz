import {createRequire} from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { seed } from '../server/state.mjs';
const profileRulesSource=await readFile(new URL('../client/profile-rules.js',import.meta.url),'utf8');
const playPresentationSource=await readFile(new URL('../client/play-presentation.js',import.meta.url),'utf8');
const conditionsSource=await readFile(new URL('../client/conditions.js',import.meta.url),'utf8');
const uiSource=await readFile(new URL('../client/ui.js',import.meta.url),'utf8');
const source = await readFile(new URL('../client/storage.js', import.meta.url), 'utf8');
const itemChargesSource=await readFile(new URL('../client/item-charges.js',import.meta.url),'utf8');
const queueSource=(await readFile(new URL('../client/health.js',import.meta.url),'utf8'))+'\n'+await readFile(new URL('../client/resource-queue.js',import.meta.url),'utf8');
const sheetSource=await readFile(new URL('../client/character-sheet.js',import.meta.url),'utf8');
const advancementSource=await readFile(new URL('../client/class-advancement.js',import.meta.url),'utf8');
const memory = () => { const values = new Map(); return { get length() { return values.size; }, key: index => [...values.keys()][index], getItem: key => values.get(key) || null, setItem: (key, value) => values.set(key, value), removeItem: key => values.delete(key), values }; };
function harness(localStorage, sessionStorage, fetch, navigator, SkazAccount, withQueue=false) {
  const handlers = {}, elements = new Map(), messages = [], messageOptions = [], undoActions = [], archiveCalls = [], references = [], downloads = []; let dialog='', cancelDialog=null, dialogCloses=0;
  const get = id => { if (!elements.has(id)) elements.set(id, { value: '', dataset: {}, innerHTML: '', style: {}, classList:{toggle(){},remove(){}}, focus() {}, addEventListener(type,listener){this['on'+type]=listener;}, contains() { return false; }, setAttribute(name,value){this[name]=value;},getAttribute(name){return this[name]??null;},removeAttribute(name){delete this[name];} }); return elements.get(id); };
  const breathSelector='#sheet-breath-counter';
  const query=id=>{
    if((id===breathSelector||id==='#counter-add-dragonborn-breath')&&!dialog.includes('id="'+id.slice(1)+'"'))return null;
    return get(id);
  };
  function openDialog(html,{onCancel=null}={}){
    dialog=html;
    cancelDialog=onCancel;
    get('dialog').open=true;
    get('dialog-content').firstElementChild={querySelectorAll:()=>[]};
    const select=html.match(/<select id="sheet-breath-counter"[^>]*>([\s\S]*?)<\/select>/);
    if(!select)return;
    const options=[...select[1].matchAll(/<option value="([^"]*)"([^>]*)>([^<]*)<\/option>/g)]
      .map(([,value,attributes,textContent])=>({value,textContent,selected:/\bselected\b/.test(attributes)}));
    Object.assign(get(breathSelector),{options,value:(options.find(option=>option.selected)??options[0]).value});
  }
  Object.assign(get('dialog'),{clientTop:0,clientHeight:800,getBoundingClientRect:()=>({top:0,bottom:800})});
  Object.assign(get('dialog-content'),{parentElement:get('dialog'),scrollTop:0,scrollLeft:0,querySelectorAll:()=>[],getBoundingClientRect:()=>({top:0,bottom:800})});
  get('resource-undo-button').getBoundingClientRect=()=>({top:150,bottom:194});
  get('inventory-page').querySelectorAll=selector=>selector==='[data-inventory-group]'
    ?['all','quick','other'].map(group=>Object.assign(get(`[data-inventory-group="${group}"]`),{dataset:{inventoryGroup:group}}))
    :[];
  const context = vm.createContext({ SkazCharacterBiography:createRequire(import.meta.url)('../client/character-biography.js'), SkazIcons:{markup:kind=>kind}, location: { protocol: 'http:' }, localStorage, sessionStorage, fetch, navigator, SkazAccount,
    crypto: { randomUUID }, AbortSignal, structuredClone, URL, Blob, setTimeout,
    revealWorkspaceDialogControl() {},
    state: { ...structuredClone(seed), theme: 'polar' }, initial: { ...structuredClone(seed), theme: 'polar' },
    document: { querySelector:query, createElement:()=>({click(){downloads.push(this.download);}}), getElementById: id=>id==='inventory-view'&&!dialog.includes('id="inventory-view"')&&!get('inventory-page').innerHTML.includes('id="inventory-view"')?null:get(id), addEventListener: (key, handler) => handlers[key] = handler },
    SkazArchive: { open: id => archiveCalls.push(id) }, SkazCatalog:{openReference:(...args)=>references.push(args)}, window: { innerHeight:800,addEventListener() {} }, $: query, $$: selector => selector === '[data-queued-undo]' ? [get('queued-undo-button')] : selector === '[data-resource-undo]' ? [get('resource-undo-button')] : selector === '[data-session-view]' ? [get('session-view-button')] : selector === '[data-select-character]' ? [get('character-choice')] : selector === '[data-inventory-read]' ? [get('inventory-read-button')] : selector === '[data-inventory-remove]' ? [get('inventory-remove-button')] : [], esc: value=>String(value).replaceAll('<','&lt;').replaceAll('>','&gt;'), render() {}, modal:openDialog, closeModal() {dialogCloses++;dialog='';cancelDialog=null;get('dialog').open=false;}, toast: (value,undo,options) => {messages.push(value);messageOptions.push(options);undoActions.push(undo);},
  });
  vm.runInContext(itemChargesSource,context);
  if(withQueue)vm.runInContext(queueSource,context);
  vm.runInContext(profileRulesSource,context);vm.runInContext(conditionsSource,context);vm.runInContext(sheetSource,context);
  vm.runInContext(uiSource,context);vm.runInContext(advancementSource,context);vm.runInContext(source, context);
  return { api: vm.runInContext('SkazStorage', context), document:context.document, setRender:callback=>{context.render=callback;}, get, messages, messageOptions, undoActions, archiveCalls, references, downloads, dialog:()=>dialog, dialogCloses:()=>dialogCloses, cancelDialog:()=>cancelDialog?.(), enablePlay:()=>{context.SkazPlay={};}, setPage:value=>{context.page=value;}, setRouteVersion:value=>{context.routeVersion=value;}, pageHtml:()=>get('inventory-page').innerHTML,
    click: (id,dataset={},disabled=false) => handlers.click({ target: { closest: () => ({ id,dataset,disabled,focus(){} }) } }),
    onNoticeLayout:callback=>{context.scheduleWorkspaceNotice=callback;},
    installArt:(art,cards)=>{context.SkazArt=art;context.SkazPersonalArtCards=cards;},
    installPlayPresentation:()=>vm.runInContext(playPresentationSource,context),
    editSheet:options=>vm.runInContext('SkazCharacterSheet',context).edit(options),
    profileRecovery:()=>{context.document.body={dataset:{profileEditors:'disabled'}};},
    advancementEnabled:()=>{context.document.body={dataset:{classAdvancement:'enabled'}};},
    visible: value => {context.document.visibilityState=value;return handlers.visibilitychange();},
    state:()=>JSON.parse(vm.runInContext('JSON.stringify(state)',context)),
  };
}
const tick = () => new Promise(resolve => setImmediate(resolve));
const payload = (revision, campaignId = 'first') => ({ schemaVersion: 1, revision, state: seed, context: { campaignId, characterId: campaignId + '-hero', sessionId: campaignId + '-session' } });
const response = data => ({ ok: true, json: async () => data });
test('only the confirmed sheet POST advances its receipt, even when the response includes a newer change',async()=>{
 for(const outcome of ['confirmed','discard','other-context','old-revision']){
  const requests=[];
  const gate=Promise.withResolvers();
  const h=harness(memory(),memory(),async(url,options)=>{
   if(!options?.body)return response(payload(requests.length?3:1));
   requests.push(JSON.parse(options.body));
   if(requests.length===1)throw Error('offline');
   await gate.promise;
   const context=outcome==='other-context'?'second':'first';
   return response({...payload(outcome==='old-revision'?1:3,context),
    characterStats:{...requests[0].stats,speed:45}});
  });
  await h.api.boot();
  const stats={...h.api.stats(),initiative:14};
  let receipt;
  await assert.rejects(h.api.saveBiography({goals:'Маяк'},stats),error=>{
   receipt=error.sheetReceipt;
   return error.unconfirmedBiography===true;
  });
  assert.equal(receipt.confirmed,false);
  if(outcome==='discard'){
   await h.click('sync-current');
   await h.get('#discard-draft').onclick();
   assert.equal(requests.length,1);
  }else{
   const first=h.click('sync-retry');
   try{
    h.api.paint();
    assert.match(h.get('session-menu-content').innerHTML,/id="sync-retry" aria-disabled="true" aria-describedby="session-menu-state"/);
    await h.click('sync-retry');
    assert.equal(receipt.confirmed,false);
   }finally{gate.resolve()}
   await first;
   assert.equal(requests.length,2);
   assert.deepEqual(requests[0],requests[1]);
  }
  assert.equal(receipt.confirmed,outcome==='confirmed',outcome);
 }
});

test('a loaded game distinguishes a pending receipt from a failed connection without exposing draft text',async()=>{
 const local=memory(),session=memory(),id=randomUUID(),key='skaz-pending-v1:'+id;
 session.setItem('skaz-tab-id',id);
 const draft={operation:'character-biography',characterId:'first-hero',field:'goals',
  mutationId:randomUUID(),value:'Тайный текст',expectedRevision:0};
 for(const change of [{},{field:'<secret>'},{field:'constructor'},{characterId:'other'}]){
  local.setItem(key,JSON.stringify({...draft,...change}));
  let attempts=0;
  const h=harness(local,session,async(url,options)=>{
   if(options.method&&++attempts===1)return {ok:false,status:503,json:async()=>({})};
   if(options.method)throw new Error('offline');
   return response(payload(1));
  });
  await h.api.boot();h.api.paint();
  assert.equal(h.get('sync-status-caption').textContent,'Нет ответа · 1');
  const menu=h.get('session-menu-content').innerHTML;
  assert.equal(menu.includes('«Цели»'),Object.keys(change).length===0);
  assert.doesNotMatch(menu,/Тайный текст|secret|constructor/);
  assert.equal(h.api.editable(),false);
  await h.click('sync-retry');h.api.paint();
  assert.equal(h.get('sync-status-caption').textContent,'Нет ответа · 1');
  await h.click('sync-retry');h.api.paint();
  assert.match(h.get('sync-status-caption').textContent,/Без сети/);
 }
});

test('retry describes the pending character switch without disclosing the target or changing the command',async()=>{
 const local=memory(),session=memory(),id=randomUUID(),key='skaz-pending-v1:'+id;
 session.setItem('skaz-tab-id',id);
 const draft={operation:'select',mutationId:randomUUID(),expectedRevision:1,context:payload(1,'private-target').context};
 local.setItem(key,JSON.stringify(draft));
 const writes=[];
 const h=harness(local,session,async(url,options)=>{
  if(!options.method)return response(payload(1));
  writes.push([url,JSON.parse(options.body)]);
  if(writes.length===1)await gate.promise;
  return {ok:false,status:503,json:async()=>({})};
 });
 const gate=Promise.withResolvers();
 await h.api.boot();h.api.paint();
 const menu=h.get('session-menu-content').innerHTML;
 assert.match(menu,/id="sync-retry">Повторить выбор</);
 assert.match(menu,/Выбери «Повторить выбор»/);
 assert.doesNotMatch(menu,/private-target|Повторить сохранение/);
 const first=h.click('sync-retry');
 try{
  await tick();
  assert.match(h.get('session-menu-content').innerHTML,/id="sync-retry" aria-disabled="true"/);
  await h.click('sync-retry');
  assert.equal(writes.length,1);
 }finally{gate.resolve();await first}
 assert.match(h.get('session-menu-content').innerHTML,/id="sync-retry">Повторить выбор</);
 await h.click('sync-retry');
 assert.equal(writes.length,2);
 assert.equal(writes[0][0],'/api/context/select');
 assert.equal(writes[0][1].mutationId,draft.mutationId);
 assert.deepEqual(writes[1],writes[0]);
});

test('a malformed cached primitive cannot break the status update on HTTP error',async()=>{
 const local=memory(),session=memory(),id=randomUUID(),key='skaz-pending-v1:'+id;
 session.setItem('skaz-tab-id',id);
 local.setItem(key,JSON.stringify('draft'));
 const h=harness(local,session,async(url,options)=>options.method?
  {ok:false,status:503,json:async()=>({})}:response(payload(1)));
 await h.api.boot();
 await h.click('sync-retry');
 assert.equal(h.get('sync-status').dataset.status,'pending');
 assert.equal(local.getItem(key),JSON.stringify('draft'));
});

test('loading current data keeps the original pending command until a valid response arrives',async()=>{
 for(const failure of ['offline','denied','schema','stats','revision','missing','context','session','array']){
  const local=memory(),session=memory(),id=randomUUID(),key='skaz-pending-v1:'+id;
  session.setItem('skaz-tab-id',id);
  const original=JSON.stringify({operation:'character-biography',characterId:'first-hero',field:'backstory',
   value:'У маяка',mutationId:randomUUID(),expectedRevision:0});
  local.setItem(key,original);
  const delayed=Promise.withResolvers();
  let reads=0;
  const h=harness(local,session,async(url,options)=>{
   assert.equal(options.method,undefined);
   reads++;
   if(reads!==2)return response(payload(reads));
   await delayed.promise;
   if(failure==='offline')throw new Error('offline');
   if(failure==='denied')return {ok:false,status:403,json:async()=>({})};
   if(failure==='stats')return response({...payload(2),characterStats:{}});
   if(failure==='revision')return response({...payload(2),revision:-1});
   if(failure==='missing')return response({...payload(2),revision:undefined});
   if(failure==='context')return response({...payload(2),context:null});
   if(failure==='session')return response({...payload(2),context:{...payload(2).context,sessionId:''}});
   if(failure==='array')return response({...payload(2),state:[]});
   return response({schemaVersion:7});
  });
  await h.api.boot();
  await h.click('sync-current');
  const confirm=h.get('#discard-draft').onclick;
  const loading=Promise.all([confirm(),confirm()]);
  await tick();
  assert.equal(reads,2);
  assert.equal(local.getItem(key),original,failure);
  delayed.resolve();
  await loading;
  assert.match(h.messages.at(-1),failure==='denied'?/Нет доступа/:/Не удалось загрузить/);
  assert.match(h.messages.at(-1),/Черновик в меню СКАЗ/);
  assert.doesNotMatch(h.messages.at(-1),/У маяка/);
  assert.deepEqual({...h.messageOptions.at(-1)},{error:true,workspaceTop:true,dismissible:true});
  if(failure==='denied')assert.match(h.get('session-menu-content').innerHTML,/Нет доступа к игре/);
  else assert.equal(h.get('sync-status-caption').textContent,'Сбой чтения · 1');
  assert.equal(local.getItem(key),original,failure);
  assert.equal(h.api.editable(),false);
  assert.equal(h.api.pendingCount(),1);
  await h.click('sync-current');
  await h.get('#discard-draft').onclick();
  assert.equal(reads,3);
  assert.equal(local.getItem(key),null);
  assert.equal(h.api.pendingCount(),0);
 }
});

test('book and biography confirmations follow changes of the crest without repositioning unrelated notices',async()=>{
 const h=harness(memory(),memory(),()=>response(payload(0)));
 await h.api.boot();
 const states=[];
 const crest=h.get('sync-status');
 h.onNoticeLayout(()=>states.push(crest.dataset.state));
 h.get('toast').dataset.bookSaved='true';
 crest.dataset.state='busy';
 h.api.paint();
 assert.deepEqual(states,['ready']);
 h.api.paint();
 assert.deepEqual(states,['ready']);
 h.get('toast').dataset.bookSaved='false';
 crest.dataset.state='problem';
 h.api.paint();
 assert.deepEqual(states,['ready']);
 for(const kind of ['saved','unsent']){
  h.get('toast').dataset.biographyStatus=kind;
  crest.dataset.state='busy';
  h.api.paint();
  h.api.paint();
 }
 assert.deepEqual(states,['ready','ready','ready']);
});

test('save indicator is actionable only when the current game history can open', async () => {
 const workspace=Promise.withResolvers();
 let reads=0;
 const h=harness(memory(),memory(),url=>{
  if(url==='/api/workspace')return workspace.promise;
  reads++;
  return response({changes:[]});
 });
 const chip=h.get('sync-history-chip');
 const boot=h.api.boot();
 await tick();
 assert.equal(chip.disabled,true);
 assert.match(h.get('sync-status-caption').textContent,/Подключение/);
 await h.click('sync-history-chip');
 assert.equal(reads,0);
 workspace.resolve(response(payload(0)));
 await boot;
 h.api.paint();
 assert.equal(chip.disabled,false);
 assert.match(chip['aria-label'],/История изменений/);
 await h.click('sync-history-chip');
 assert.equal(reads,1);
 assert.match(h.dialog(),/История изменений/);
});

test('import preview ignores a superseded or closed file read and rechecks the game before restoring v1',async()=>{
  let revision=0;
  let writes=0;
  const h=harness(memory(),memory(),async(_url,options)=>{
    if(options.method==='POST'||options.method==='PUT')writes++;
    return response(payload(revision));
  });
  const file=name=>JSON.stringify({app:'skaz',schemaVersion:1,state:{...seed,profile:{...seed.profile,name}}});
  const choose=(text)=>h.get('#import-state').onchange({target:{files:[{size:200,text}]}});
  await h.api.boot();
  h.api.settings();
  let resolveFirst;
  const first=choose(()=>new Promise(resolve=>{resolveFirst=resolve;}));
  await choose(async()=>file('Последний выбор'));
  assert.match(h.dialog(),/Последний выбор/);
  resolveFirst(file('Первый выбор'));
  await first;
  assert.match(h.dialog(),/Последний выбор/);
  assert.doesNotMatch(h.dialog(),/Первый выбор/);

  h.api.settings();
  let resolveClosed;
  const closed=choose(()=>new Promise(resolve=>{resolveClosed=resolve;}));
  h.get('dialog').open=false;
  resolveClosed(file('Закрытый выбор'));
  await closed;
  assert.doesNotMatch(h.dialog(),/Закрытый выбор/);

  h.api.settings();
  await choose(async()=>file('Нужна сверка версии'));
  revision=1;
  await h.api.boot();
  h.get('#confirm-import').onclick();
  assert.match(h.messages.at(-1),/Игра изменилась/);
  assert.equal(writes,0);
});

test('the badge still reports saves for a character without access to history', async () => {
 const h=harness(memory(),memory(),url=>{
  assert.equal(url,'/api/workspace');
  return response({...payload(0),permissions:{...permissionFixture('player'),history:false}});
 });
 await h.api.boot();
 h.api.paint();
 assert.equal(h.get('sync-history-chip').disabled,true);
 assert.equal(h.get('sync-status-caption').textContent,'Сохранено');
 assert.doesNotMatch(h.get('sync-history-chip')['aria-label'],/История изменений/);
 await h.click('sync-history-chip');
 assert.equal(h.dialog(),'');
});

test('history renders numeric differences, sends addressed undo and keeps last confirmed time on load',async()=>{
 const calls=[],row={mutationId:'resource-target',label:'Хиты',createdAt:'2026-11-08T00:00:00Z',changes:[{resource:{kind:'hp'},before:28,after:25}],canUndo:true,undoKind:'resource'};
 let revision=0;const h=harness(memory(),memory(),async(url,options)=>{
  if(url==='/api/history?scope=session')return response({changes:[row]});
  if(options.method){calls.push({url,body:JSON.parse(options.body)});revision++;row.canUndo=false;}
  return response({...payload(revision),updatedAt:'2026-11-08T00:00:00Z'});
 });
 await h.api.boot();h.api.paint();assert.match(h.get('session-menu-content').innerHTML,/Последнее подтверждение/);
 h.api.settings();await h.get('#change-history').onclick();assert.match(h.dialog(),/28 → 25/);
 h.get('resource-undo-button').dataset.resourceUndo='0';await h.get('resource-undo-button').onclick();
 assert.equal(calls[0].url,'/api/resources/undo');assert.equal(calls[0].body.targetMutationId,'resource-target');assert.equal(calls[0].body.characterId,'first-hero');assert.equal(calls.length,1);
});

test('history identifies equal charge changes by item instance and undoes the chosen row', async () => {
  const requests=[];
  const makeRow=(mutationId,resource)=>({
    mutationId,label:'Заряды: 7 → 4',createdAt:'2026-11-28T00:00:00Z',
    changes:[{resource,before:7,after:4}],canUndo:true,undoKind:'resource',
  });
  const rows=[
    makeRow('second-target',{kind:'charges',name:'Заряды: Посох огня',unit:1}),
    makeRow('first-target',{kind:'charges',name:'Заряды: Посох огня',unit:0}),
    makeRow('historical-target',{kind:'charges',name:'Старые заряды'}),
    makeRow('custom-target',{kind:'charges',name:'<Посох>',unit:2}),
  ];
  const h=harness(memory(),memory(),async (url,options)=>{
    if(url==='/api/history?scope=session')return response({changes:rows});
    if(options.method)requests.push({url,body:JSON.parse(options.body)});
    return response(payload(requests.length));
  });
  await h.api.boot();
  await h.click('sync-history-chip');
  assert.match(h.dialog(),/Заряды: Посох огня · экземпляр №\u00a02: 7 → 4/);
  assert.match(h.dialog(),/Заряды: Посох огня · экземпляр №\u00a01: 7 → 4/);
  assert.match(h.dialog(),/Старые заряды: 7 → 4/);
  assert.match(h.dialog(),/<button data-resource-undo="0" data-charge-undo>Отменить · Посох огня №\u00a02</);
  assert.match(h.dialog(),/<button data-resource-undo="1" data-charge-undo>Отменить · Посох огня №\u00a01</);
  assert.match(h.dialog(),/<button data-resource-undo="2">Отменить/);
  assert.match(h.dialog(),/data-charge-undo>Отменить · &lt;Посох&gt; №\u00a03</);
  h.get('resource-undo-button').dataset.resourceUndo='1';
  await h.get('resource-undo-button').onclick();
  assert.equal(requests.length,1);
  assert.equal(requests[0].url,'/api/resources/undo');
  assert.equal(requests[0].body.targetMutationId,'first-target');
});

test('history undo preserves a visible entry and focuses its row when its button disappears',async()=>{
  const target={mutationId:'target-record',label:'Списание',createdAt:'2026-11-28T00:00:00Z',
    changes:[{resource:{kind:'hp'},before:28,after:25}],canUndo:true,undoKind:'resource'};
  const inverse={...target,mutationId:'undo-record',label:'Отмена списания',canUndo:false};
  let confirmed=false;
  const h=harness(memory(),memory(),async(url,options)=>{
    if(url==='/api/history?scope=session')return response({changes:confirmed?[inverse,{...target,canUndo:false}]:[target]});
    if(options.method==='POST'){
      confirmed=true;
      h.document.activeElement=h.document.body;
    }
    return response(payload(confirmed?1:0));
  });
  h.document.body={dataset:{page:'play'}};
  const content=h.get('dialog-content');
  content.getBoundingClientRect=()=>({top:100,bottom:400});
  const entry=(start,hasAction)=>({
    dataset:{historyEntry:'saved:target-record'},
    getBoundingClientRect:()=>({top:start+100-content.scrollTop,bottom:start+180-content.scrollTop}),
    querySelector:()=>hasAction?h.get('resource-undo-button'):null,
    focus:options=>{assert.equal(options.preventScroll,true);h.document.activeElement=regenerated;},
  });
  const original=entry(1200,true),regenerated=entry(1340,false);
  content.querySelectorAll=()=>h.dialog().includes('Отмена списания')?[regenerated]:[original];
  await h.api.boot();
  await h.click('sync-history-chip');
  assert.match(h.dialog(),/data-history-entry="saved:target-record" tabindex="-1"/);
  content.scrollTop=1150;
  content.scrollLeft=8;
  const button=h.get('resource-undo-button');
  button.dataset.resourceUndo='0';
  button.closest=()=>original;
  h.document.activeElement=button;
  await button.onclick();
  assert.equal(content.scrollTop,1290);
  assert.equal(content.scrollLeft,8);
  assert.equal(h.document.activeElement,regenerated);
  assert.match(h.dialog(),/Отмена списания/);
});

test('history retries only a recoverable undo with the exact original command',async()=>{
  for(const failure of [503,409,403]){
    const writes=[],row={mutationId:'target-charges',label:'Заряды',createdAt:'2026-11-28T00:00:00Z',
      changes:[{resource:{kind:'charges',unit:1,name:'Посох огня'},before:7,after:4}],canUndo:true,undoKind:'resource'};
    const h=harness(memory(),memory(),async(url,options)=>{
      if(url==='/api/history?scope=session')return response({changes:[row]});
      if(options.method){
        writes.push({url,body:JSON.parse(options.body)});
        h.document.activeElement=h.document.body;
        if(writes.length===1)return {ok:false,status:failure,json:async()=>({error:'Проверка ответа'})};
        row.canUndo=false;
      }
      return response(payload(writes.length===2?1:0));
    });
    h.document.body={dataset:{page:'play'}};
    const button=h.get('resource-undo-button');
    button.dataset.resourceUndo='0';
    const item={dataset:{historyEntry:'saved:target-charges'},getBoundingClientRect:()=>({top:150,bottom:220}),focus:()=>{h.document.activeElement=item;}};
    button.closest=()=>item;
    button.focus=()=>{h.document.activeElement=button;};
    await h.api.boot();
    await h.click('sync-history-chip');
    h.document.activeElement=button;
    await button.onclick();
    assert.equal(button.disabled,failure!==503);
    assert.equal(h.messageOptions.at(-1).inDialog,failure!==503);
    if(failure===503){
      assert.equal(button.textContent,'Повторить отмену · Посох огня №\u00a02');
      assert.equal(button['aria-label'],button.textContent);
      assert.equal(h.document.activeElement,button);
      assert.equal(h.get('#history-refresh').disabled,true);
    }else{
      assert.equal(h.document.activeElement,item);
    }
    await button.onclick();
    if(failure===503)assert.deepEqual(writes,[writes[0],writes[0]]);
    else assert.equal(writes.length,1);
    assert.equal(writes[0].url,'/api/resources/undo');
    assert.equal(writes[0].body.targetMutationId,'target-charges');
  }
});

test('history refresh after addressed undo respects closed or replaced dialogs', async () => {
  for (const mode of ['closed', 'replaced', 'still open']) {
    const requestStarted = Promise.withResolvers();
    const historyResponse = Promise.withResolvers();
    const writes = [];
    let historyReads = 0;
    const change = {mutationId:'resource-target', label:'Health', createdAt:'2026-11-08T00:00:00Z',
      changes:[{resource:{kind:'hp'}, before:28, after:25}], canUndo:true, undoKind:'resource'};
    const h = harness(memory(), memory(), async (url, options) => {
      if (url === '/api/history?scope=session') {
        if (historyReads++ === 0) return response({changes:[change]});
        requestStarted.resolve();
        return historyResponse.promise;
      }
      if (options.method === 'POST') writes.push({url, ...JSON.parse(options.body)});
      return response(payload(writes.length));
    });
    await h.api.boot();
    h.api.settings();
    await h.get('#change-history').onclick();
    const undo = h.get('resource-undo-button');
    undo.dataset.resourceUndo = '0';
    const pending = undo.onclick();
    await Promise.race([requestStarted.promise, pending.then(() => assert.fail('Expected a history refresh'))]);
    if (mode === 'closed') h.get('dialog').open = false;
    if (mode === 'replaced') h.api.addInventory(inventoryEntry);
    const lastView = h.dialog();
    historyResponse.resolve(response({changes:[]}));
    await pending;
    assert.equal(h.get('dialog').open, mode !== 'closed', mode);
    if (mode === 'still open') assert.notEqual(h.dialog(), lastView);
    else assert.equal(h.dialog(), lastView, mode);
    assert.equal(writes.length, 1);
    assert.equal(writes[0].url, '/api/resources/undo');
    assert.equal(writes[0].targetMutationId, 'resource-target');
    assert.deepEqual(h.messages, ['Изменение ресурса отменено']);
  }
});

test('window header survives reload and failed-command retry without changing another window identity', async () => {
  const local = memory(), session = memory(), calls = [];
  let offline = false;
  const transport = async (url, options) => {
    calls.push({ url, options });
    if (offline && options.method) throw new Error('offline');
    return response(payload(options.method ? 1 : 0));
  };
  const first = harness(local, session, transport); await first.api.boot();
  const id = calls[0].options.headers['X-Skaz-View'];
  assert.match(id, /^[a-zA-Z0-9-]{8,80}$/);
  offline = true;
  await assert.rejects(first.api.commit(seed, 'Save'));
  const original = calls.at(-1).options;
  assert.equal(original.headers['X-Skaz-Client'], 'local-v1');
  const reloaded = harness(local, session, transport); await reloaded.api.boot();
  offline = false; await reloaded.click('sync-retry');
  assert.equal(calls.at(-1).options.headers['X-Skaz-View'], id);
  assert.equal(calls.at(-1).options.body, original.body);
  const other = harness(local, memory(), transport); await other.api.boot();
  assert.notEqual(calls.at(-1).options.headers['X-Skaz-View'], id);
});

test('duplicated session storage gets a new live-window identity and cannot consume the original pending command', async () => {
  const held = new Set(), local = memory(), originalSession = memory(), calls = [];
  const navigator = { locks: { request: async (name, options, callback) => {
    assert.equal(options.ifAvailable, true);
    if (held.has(name)) return callback(null);
    held.add(name); return callback({ name });
  } } };
  const transport = async (url, options) => { calls.push(options); return response(payload(0)); };
  const original = harness(local, originalSession, transport, navigator); await original.api.boot();
  const id = originalSession.getItem('skaz-tab-id');
  local.setItem('skaz-pending-v1:' + id, JSON.stringify({ mutationId: randomUUID(), expectedRevision: 0, state: seed, label: 'Original draft' }));
  const duplicateSession = memory(); duplicateSession.setItem('skaz-tab-id', id);
  const duplicate = harness(local, duplicateSession, transport, navigator); await duplicate.api.boot();
  assert.notEqual(duplicateSession.getItem('skaz-tab-id'), id);
  assert.notEqual(calls[0].headers['X-Skaz-View'], calls[1].headers['X-Skaz-View']);
  assert.equal(duplicate.api.editable(), true);
  assert.ok(local.getItem('skaz-pending-v1:' + id));
  // Once the original document unloads, reload retains its identity and queue.
  held.delete('skaz-window:' + id);
  const reloaded = harness(local, originalSession, transport, navigator); await reloaded.api.boot();
  assert.equal(calls.at(-1).headers['X-Skaz-View'], id);
  assert.equal(reloaded.api.editable(), false);
});

test('returning to an old tab warns without replacing state or an open form, then refreshes explicitly',async()=>{
 let current=payload(0),calls=0;
 const h=harness(memory(),memory(),async()=>{calls++;return response(current);});await h.api.boot();
 const original=h.state();h.get('dialog').open=true;h.get('#note-text').value='Несохранённый рассказ мастера';
 current={...payload(1,'other'),state:{...seed,hp:12}};
 h.visible('visible');await tick();assert.equal(h.api.editable(),false);assert.deepEqual(h.state(),original);assert.equal(h.get('#note-text').value,'Несохранённый рассказ мастера');
 h.api.paint();assert.match(h.get('session-menu-content').innerHTML,/В другом окне есть изменения/);
 await assert.rejects(h.api.commit(seed,'Must not write'));assert.equal(calls,2);
 await h.click('sync-refresh');assert.equal(calls,2);assert.match(h.messages.at(-1),/Скопируй/);
 h.get('dialog').open=false;await h.click('sync-refresh');assert.equal(calls,3);assert.equal(h.api.editable(),true);assert.equal(h.state().hp,12);assert.match(h.api.contextKey(),/other/);
});

test('selection retry closes the menu only after success and respects later interaction',async()=>{
 for(const mode of ['success','failed','reopen','keyboard','touch']){
  const local=memory(),session=memory(),id=randomUUID(),gate=Promise.withResolvers();
  session.setItem('skaz-tab-id',id);
  local.setItem('skaz-pending-v1:'+id,JSON.stringify({operation:'select',mutationId:randomUUID(),
   expectedRevision:1,context:payload(2,'other').context}));
  const h=harness(local,session,async(url,options)=>options.method?gate.promise:response(payload(1)));
  const menu=h.get('session-menu'),listeners=new Map();
  menu.addEventListener=(type,handler)=>listeners.set(type,handler);
  menu.removeEventListener=(type,handler)=>{if(listeners.get(type)===handler)listeners.delete(type);};
  await h.api.boot();
  menu.open=true;
  const retry=h.click('sync-retry');await tick();
  assert.ok(menu.open);
  listeners.get('toggle')({type:'toggle',oldState:'closed',newState:'open'});
  if(mode==='reopen')listeners.get('toggle')({type:'toggle',oldState:'open',newState:'closed'});
  if(mode==='keyboard')listeners.get('keydown')();
  if(mode==='touch')listeners.get('pointerdown')();
  gate.resolve(mode==='failed'?{ok:false,status:503,json:async()=>({})}:response(payload(2,'other')));
  await retry;
  assert.equal(menu.open,mode!=='success',mode);
  assert.equal(listeners.size,0);
 }
});

test('explicit refresh closes the menu only on success without a later interaction',async()=>{
 for(const mode of ['success','failed','reopen','keyboard','touch']){
  let done,calls=0;
  const h=harness(memory(),memory(),async()=>{
   if(++calls<3)return response(payload(calls-1));
   return new Promise(resolve=>{done=resolve;});
  });
  const menu=h.get('session-menu'),listeners=new Map();
  menu.addEventListener=(type,handler)=>listeners.set(type,handler);
  menu.removeEventListener=(type,handler)=>{if(listeners.get(type)===handler)listeners.delete(type);};
  await h.api.boot();
  h.visible('visible');await tick();
  menu.open=true;
  const refresh=h.click('sync-refresh');await tick();
  assert.ok(menu.open);
  if(mode==='reopen')listeners.get('toggle')();
  if(mode==='keyboard')listeners.get('keydown')();
  if(mode==='touch')listeners.get('pointerdown')();
  done(mode==='failed'?{ok:false,status:503,json:async()=>({})}:response(payload(1)));
  await refresh;
  assert.equal(menu.open,mode!=='success',mode);
  if(mode==='failed'){
   h.get('dialog').open=true;
   await h.click('sync-retry');
   assert.equal(calls,3);
   h.get('dialog').open=false;
   const retry=h.click('sync-retry');await tick();
   assert.equal(calls,4);
   done(response(payload(1)));await retry;
   assert.equal(menu.open,false);
  }
  assert.equal(listeners.size,0);
 }
});

test('remote checks ignore late snapshots after a successful write and coalesce concurrent checks',async()=>{
 let resolveCheck,calls=0;
 const h=harness(memory(),memory(),async(url,options)=>{
  calls++;if(calls===1)return response(payload(0));
  if(options.method)return response({...payload(1),state:{...seed,hp:20}});
  return new Promise(resolve=>resolveCheck=resolve);
 });await h.api.boot();
 const checking=h.click('sync-check');await h.click('sync-check');assert.equal(calls,2);
 await h.api.commit({...seed,hp:20},'Change');resolveCheck(response(payload(0)));await checking;
 assert.equal(h.api.editable(),true);assert.equal(h.state().hp,20);assert.equal(calls,3);
});

test('hidden or pending tabs do not check; a failed check preserves usability and clears on recovery',async()=>{
 let mode='ok',calls=0;
 const h=harness(memory(),memory(),async()=>{calls++;if(mode==='fail')throw new Error('offline');return response(payload(0));});await h.api.boot();
 h.visible('hidden');await tick();assert.equal(calls,1);
 mode='fail';await h.click('sync-check');assert.equal(h.api.editable(),true);h.api.paint();assert.match(h.get('session-menu-content').innerHTML,/Не удалось проверить/);assert.equal(h.get('sync-status').dataset.state,'problem');
 mode='ok';await h.click('sync-check');h.api.paint();assert.doesNotMatch(h.get('session-menu-content').innerHTML,/Не удалось проверить/);assert.equal(h.get('sync-status').dataset.state,'ready');
 mode='fail';await assert.rejects(h.api.commit(seed,'offline write'));const count=calls;
 h.visible('visible');await h.click('sync-check');await tick();assert.equal(calls,count);assert.equal(h.api.editable(),false);
});

test('same revision with a different context or a restored older revision is also stale',async()=>{
 for(const remote of [payload(4,'different'),payload(3)]){
  let first=true;const h=harness(memory(),memory(),async()=>response(first?(first=false,payload(4)):remote));
  await h.api.boot();await h.click('sync-check');assert.equal(h.api.editable(),false);assert.match(h.api.contextKey(),/first/);
 }
});

test('resource notices acknowledge only validated commands when the next successful HTTP response is inconsistent',async()=>{
 const {openStore}=await import('../server/store.mjs');
 const store=openStore(':memory:');
 try{
  const first=Promise.withResolvers(),settled=Promise.withResolvers();
  let requests=0;
  const h=harness(memory(),memory(),async(url,options)=>{
   if(url==='/api/workspace')return response(store.read());
   assert.equal(url,'/api/resources/change');
   const result=store.changeResource(JSON.parse(options.body));
   if(++requests===1)await first.promise;
   else result.resourceReceipt.mutationId=randomUUID();
   return response(result);
  },undefined,undefined,true);
  await h.api.boot();
  h.setRender((change,options)=>{
   if(change==='resources'&&options?.resourceSettled)settled.resolve(options.acknowledgedResources);
  });
  const spend=()=>h.api.resourceDelta({kind:'slot',level:1},-1,h.api.snapshotKey());
  const a=spend(),b=spend();
  first.resolve();
  const ids=await settled.promise;
  assert.equal(requests,2);
  assert.deepEqual([...ids],[a.mutationId]);
  assert.ok(!ids.has(b.mutationId));
  assert.equal(h.api.pendingCount(),1);
 }finally{store.close();}
});

test('campaign and session pickers explain a delayed resource, retry, conflict or denial without switching',async()=>{
 for(const [status,reason] of [[503,/Отправить очередь/],[409,/Сверить очередь/],[403,/Нет доступа/]]){
  const receipt=Promise.withResolvers(),reads=[];
  const h=harness(memory(),memory(),async url=>{
   if(url==='/api/workspace')return response(payload(0));
   if(url==='/api/resources/change')return receipt.promise;
   reads.push(url);
   return response({campaigns:[],sessions:[]});
  },undefined,undefined,true);
  await h.api.boot();
  const context=h.api.contextKey();
  const blocked=async expected=>{
   for(const id of ['campaign-settings','session-settings']){
    const count=h.messages.length;
    await h.click(id);
    assert.equal(h.messages.length,count+1);
    assert.match(h.messages.at(-1),expected);
    assert.doesNotMatch(h.messages.at(-1),/секрет|черновик/i);
    assert.equal(h.api.contextKey(),context);
    assert.equal(h.api.pendingCount(),1);
    assert.deepEqual(reads,[]);
   }
  };
  h.api.resourceDelta({kind:'slot',level:1},-1,h.api.snapshotKey());
  await blocked(/Дождись подтверждения/);
  receipt.resolve({ok:false,status,json:async()=>({error:'секрет'})});
  await tick();
  await blocked(reason);
 }
});

test('an unreadable local queue keeps both pickers locked without suggesting a missing review button',async()=>{
 const local=memory(),session=memory(),id=randomUUID(),key='skaz-resource-v1:local:'+id;
 session.setItem('skaz-tab-id',id);
 local.setItem(key,'{broken');
 const h=harness(local,session,async()=>response(payload(0)),undefined,undefined,true);
 await h.api.boot();h.api.paint();
 assert.doesNotMatch(h.get('session-menu-content').innerHTML,/id="resource-review"/);
 for(const id of ['campaign-settings','session-settings']){
  await h.click(id);
  assert.match(h.messages.at(-1),/очередь недоступна/i);
  assert.equal(local.getItem(key),'{broken');
  assert.equal(h.dialog(),'');
 }
});

test('picker recovery suggests only actionable steps for restored commands without revealing their contents',async()=>{
 for(const [fields,expected,canRetry,permissions] of [
  [{permissionDenied:true},/Скачать черновик/,false],
  [{operation:'campaign-person',campaignId:'first',personConflict:true},/Сверить черновик карточки/,false],
  [{operation:'campaign-person',campaignId:'other',personConflict:true},/Скачать черновик/,false],
  [{operation:'campaign-import',campaignFileHash:'test'},/Перенос кампании/,false],
  [{operation:'campaign-import',campaignFileHash:'test'},/Скачать черновик/,false,permissionFixture('player',false)],
  [{operation:'character-biography',field:'goals'},/Повторить сохранение/,true]
 ]){
  const local=memory(),session=memory(),id=randomUUID(),key='skaz-pending-v1:'+id;
  session.setItem('skaz-tab-id',id);
  const original=JSON.stringify({mutationId:randomUUID(),characterId:'first-hero',expectedRevision:0,value:'Секрет черновика',...fields});
  local.setItem(key,original);
  let writes=0;
  const h=harness(local,session,async(url,options)=>{
   if(options.method)writes++;
   return response({...payload(1),permissions});
  });
  h.document.body={dataset:{campaignPeople:'enabled'}};
  await h.api.boot();h.api.paint();
  const menu=h.get('session-menu-content').innerHTML;
  assert.equal(menu.includes('id="sync-retry"'),canRetry);
  assert.match(menu,/id="sync-draft"/);
  assert.match(menu,/id="sync-current"/);
  for(const id of ['session-settings','campaign-settings']){
   await h.click(id);
   assert.match(h.messages.at(-1),expected);
   assert.doesNotMatch(h.messages.at(-1),/Секрет черновика/);
  }
  if(!canRetry)await h.click('sync-retry');
  assert.equal(writes,0);
  assert.equal(local.getItem(key),original);
 }
});

test('the campaign picker does not open after its loading dialog was dismissed', async () => {
 const pending=Promise.withResolvers();
 const h=harness(memory(),memory(),url=>url==='/api/campaigns'?pending.promise:response(payload(0)));
 await h.api.boot();
 await h.click('campaign-settings');
 assert.match(h.dialog(),/Загружаем список/);
 h.get('dialog').open=false;
 pending.resolve(response({campaigns:[]}));
 await tick();
 assert.equal(h.get('dialog').open,false);
});

test('a failed campaign list does not replace a newer dialog', async () => {
 const pending=Promise.withResolvers();
 const h=harness(memory(),memory(),url=>url==='/api/campaigns'?pending.promise:response(payload(0)));
 await h.api.boot();
 await h.click('campaign-settings');
 assert.match(h.dialog(),/Загружаем список/);
 h.api.settings();
 const newerDialog=h.dialog();
 pending.reject(new Error('network error'));
 await tick();
 assert.equal(h.dialog(),newerDialog);
});

test('failed creation survives reload and retries the original POST key; pending blocks writes and switching', async () => {
  const local = memory(), session = memory(), calls = [];
  const h = harness(local, session, async (url, options) => {
    if (url === '/api/workspace') return response(payload(0));
    if (url === '/api/campaigns' && !options.method) return response({ campaigns: [] });
    calls.push({ url, options }); throw new Error('network lost');
  });
  await h.api.boot(); await h.click('campaign-settings'); await tick();
  h.get('#new-campaign').onclick();
  h.get('#new-campaign-name').value = 'Новая'; h.get('#new-hero-name').value = 'Герой';
  await h.get('#create-campaign-form').onsubmit({ preventDefault() {} });
  assert.equal(h.api.editable(), false);
  await assert.rejects(h.api.commit(seed, 'Blocked'));
  await h.click('campaign-settings'); await tick();
  assert.equal(calls.length, 1);
  const original = JSON.parse(calls[0].options.body);
  assert.equal(calls[0].url, '/api/campaigns'); assert.equal(calls[0].options.method, 'POST');
  assert.equal(original.operation, undefined); assert.equal(original.state.profile.campaign, 'Новая');
  const restored = harness(local, session, async (url, options) => {
    if (url === '/api/workspace') return response(payload(1, 'new'));
    calls.push({ url, options }); return response(payload(1, 'new'));
  });
  await restored.api.boot(); assert.equal(restored.api.editable(), false);
  await restored.click('sync-retry');
  assert.equal(restored.api.editable(), true);
  assert.equal(calls[1].url, '/api/campaigns');
  assert.equal(calls[1].options.body, calls[0].options.body);
  assert.equal([...local.values.keys()].filter(key => key.startsWith('skaz-pending')).length, 0);
});

test('reloading another active context invalidates the previous undo notification', async () => {
  let current = payload(0);
  const h = harness(memory(), memory(), async () => response(current));
  await h.api.boot(); const old = h.api.contextKey();
  current = payload(1, 'other'); await h.api.boot();
  assert.notEqual(h.api.contextKey(), old);
  assert.ok(h.messages.includes('Активная игра изменена'));
});

test('session UI retains failed start command and retries POST with the same key after reload', async () => {
  const local = memory(), session = memory(), calls = [];
  const h = harness(local, session, async (url, options) => {
    if (url === '/api/workspace') return response(payload(0));
    if (url.endsWith('/sessions') && !options.method) return response({ sessions: [] });
    calls.push({ url, body: options.body }); throw new Error('offline');
  });
  await h.api.boot(); await h.click('session-settings'); await tick();
  h.get('#new-session').onclick();
  assert.match(h.dialog(),/ожидающие события[\s\S]*нельзя подтвердить[\s\S]*архиве только для чтения[\s\S]*id="new-session-form"/);
  assert.doesNotMatch(h.dialog(),/в других окнах тоже откроется/i);
  h.get('#session-name').value = 'Новая сессия'; h.get('#session-date').value = '2026-10-19';
  await h.get('#new-session-form').onsubmit({ preventDefault() {} });
  assert.equal(h.api.editable(), false);
  assert.equal(calls[0].url, '/api/sessions');
  assert.deepEqual(JSON.parse(calls[0].body).session, { name: 'Новая сессия', playedOn: '2026-10-19' });
  const updated = { ...payload(1), session: { name: 'Новая сессия', playedOn: '2026-10-19' } };
  const restored = harness(local, session, async (url, options) => {
    if (url !== '/api/workspace') calls.push({ url, body: options.body });
    return response(updated);
  });
  await restored.api.boot(); await restored.click('sync-retry');
  assert.deepEqual(calls[1], calls[0]);
  assert.equal(restored.api.sessionTitle(), 'Новая сессия');
  assert.equal(restored.api.sessionDate(), '2026-10-19');
  assert.equal(restored.api.editable(), true);
});

test('starting a session confirms once without replacing a newer view', async () => {
  for (const scenario of ['same view', 'different route', 'different dialog', 'other dialog closed']) {
    const write = Promise.withResolvers();
    let requests = 0;
    const updated = payload(2);
    updated.context.sessionId = 'next-session';
    updated.session = {name:'Следующая переправа', playedOn:'2026-11-30'};
    const h = harness(memory(), memory(), async (url, options) => {
      if (url === '/api/workspace') return response(payload(1));
      if (url.endsWith('/sessions') && !options.method) return response({sessions:[]});
      if (url === '/api/sessions' && options.method === 'POST') {
        requests++;
        return write.promise;
      }
      throw new Error('Unexpected request: ' + url);
    });
    h.enablePlay();
    h.setRouteVersion(0);
    await h.api.boot();
    await h.click('session-settings');
    await tick();
    h.get('#new-session').onclick();
    h.get('#session-name').value = updated.session.name;
    h.get('#session-date').value = updated.session.playedOn;
    const save = h.get('#new-session-form').onsubmit({preventDefault() {}});
    assert.equal(h.get('dialog').open, false);
    if (scenario === 'different route') h.setRouteVersion(1);
    if (scenario === 'different dialog' || scenario === 'other dialog closed') await h.click('data-settings');
    if (scenario === 'other dialog closed') h.get('dialog').open = false;
    write.resolve(response(updated));
    await save;

    assert.equal(requests, 1);
    assert.equal(h.api.sessionTitle(), updated.session.name);
    assert.equal(h.api.contextKey(), JSON.stringify(updated.context));
    if (scenario === 'same view') assert.match(h.dialog(), /Сессия началась[\s\S]*скопируй правки[\s\S]*Обновить игру/);
    else assert.doesNotMatch(h.dialog(), /Сессия началась/, scenario);
    if (scenario === 'different dialog') assert.match(h.dialog(), /Данные приключения/);
    if (scenario === 'different route' || scenario === 'other dialog closed') {
      assert.equal(h.get('dialog').open, false, scenario);
    }
  }
});


test('a late sessions response belongs only to the dialog and game that requested it', async () => {
  for (const scenario of ['closed', 'replaced', 'newer', 'route changed', 'game changed', 'late failure']) {
    const slow = Promise.withResolvers();
    let game = payload(1), reads = 0;
    const h = harness(memory(), memory(), async url => {
      if (url === '/api/workspace') return response(game);
      if (url.endsWith('/sessions')) {
        reads++;
        if (reads === 1) return slow.promise;
        return response({ sessions: [{ id: 'fresh', name: 'Новый список' }] });
      }
      throw new Error('Unexpected request: ' + url);
    });
    await h.api.boot();
    h.setRouteVersion(0);
    await h.click('session-settings');
    assert.match(h.dialog(), /Загружаем журнал/);
    if (scenario === 'closed' || scenario === 'late failure') h.get('dialog').open = false;
    if (scenario === 'replaced') await h.click('data-settings');
    if (scenario === 'newer') {
      await h.click('session-settings');
      await tick();
    }
    if (scenario === 'route changed') h.setRouteVersion(1);
    if (scenario === 'game changed') {
      game = payload(2, 'other');
      await h.api.boot();
    }
    if (scenario === 'late failure') slow.reject(new Error('offline'));
    else slow.resolve(response({ sessions: [{ id: 'stale', name: 'Старый список' }] }));
    await tick();

    assert.doesNotMatch(h.dialog(), /Старый список|Не удалось загрузить сессии/, scenario);
    if (scenario === 'replaced') assert.match(h.dialog(), /Данные приключения/);
    else if (scenario === 'newer') assert.match(h.dialog(), /Новый список/);
    else assert.equal(h.get('dialog').open, false, scenario);
  }
});

test('a failed sessions request can be retried in the same dialog', async () => {
  let reads = 0;
  const h = harness(memory(), memory(), async url => {
    if (url === '/api/workspace') return response(payload(1));
    if (url.endsWith('/sessions') && ++reads === 2) {
      return response({ sessions: [{ id: 'fresh', name: 'Список после повтора' }] });
    }
    throw new Error('offline');
  });
  await h.api.boot();
  await h.click('session-settings');
  await tick();
  assert.match(h.dialog(), /role="alert".*Не удалось загрузить сессии/);
  await h.get('#retry-session-list').onclick();
  assert.match(h.dialog(), /Список после повтора/);
  assert.equal(reads, 2);
});


test('archive view uses GET only and does not change the active context', async () => {
  const calls = [];
  const h = harness(memory(), memory(), async (url, options) => {
    calls.push({ url, method: options.method || 'GET' });
    if (url === '/api/workspace') return response(payload(4));
    if (url.endsWith('/sessions')) return response({ sessions: [{ id: 'old-session', archived: true, name: 'Старая', playedOn: null }] });
    return response({ revision: 4, context: payload(4).context, id: 'old-session', archived: true, data: { journal: [{ title: 'Запись', text: 'Текст', time: '01:00' }] } });
  });
  await h.api.boot(); const active = h.api.contextKey();
  await h.click('session-settings'); await tick();
  h.get('session-view-button').dataset.sessionView = '0';
  await h.get('session-view-button').onclick();
  assert.deepEqual(h.archiveCalls,['old-session']); await h.api.sessionReviewData('old-session');
  assert.equal(h.api.contextKey(), active);
  assert.ok(calls.every(call => call.method === 'GET'));
  assert.equal(calls.at(-1).url, '/api/sessions/old-session/review');
  assert.equal(h.api.editable(), true);
});

const inventoryEntry = { id: 'srd51:2014:item:potion-of-healing', kind: 'item', name: { ru: 'Зелье лечения' } };
test('inventory UI retries the identical command after lost response, reload and context change', async () => {
  const local = memory(), session = memory(), calls = [];
  const h = harness(local, session, async (url, options) => {
    if (url === '/api/workspace') return response(payload(0));
    calls.push({ url, body: options.body }); throw new Error('lost response');
  });
  await h.api.boot(); h.api.addInventory(inventoryEntry);
  h.get('#inventory-quantity').value = '2';
  await h.get('#inventory-add-form').onsubmit({ preventDefault() {} });
  assert.equal(h.api.editable(), false);
  await assert.rejects(h.api.commit(seed, 'blocked'));
  const command = JSON.parse(calls[0].body);
  assert.equal(calls[0].url, '/api/inventory');
  assert.equal(command.characterId, 'first-hero'); assert.equal(command.quantity, 2);
  assert.equal(command.expectedRevision, 0); assert.equal(command.operation, undefined);
  const restored = harness(local, session, async (url, options) => {
    if (url !== '/api/workspace') calls.push({ url, body: options.body });
    return response(payload(2, 'other'));
  });
  await restored.api.boot(); await restored.click('sync-retry');
  assert.deepEqual(calls[1], calls[0]); assert.equal(restored.api.editable(), true);
  assert.match(restored.api.contextKey(), /other-hero/);
});

test('an open inventory form retries its confirmed quantity without making a new command', async () => {
  const lost=Promise.withResolvers(),calls=[];
  const h=harness(memory(),memory(),async(url,options)=>{
    if(url==='/api/workspace')return response(payload(3));
    calls.push({url,body:JSON.parse(options.body)});
    return calls.length===1?lost.promise:response(payload(4));
  });
  await h.api.boot();
  h.setPage('inventory');
  h.api.addInventory(inventoryEntry);
  const field=h.get('#inventory-quantity'),save=h.get('#inventory-add-save');
  const submit=()=>h.get('#inventory-add-form').onsubmit({preventDefault(){}});
  field.value='2';
  const writing=submit();
  await submit();
  assert.match(h.dialog(),/id="inventory-add-form"/);
  assert.equal(field.disabled,true);
  assert.equal(save['aria-disabled'],'true');
  assert.equal(calls.length,1);
  lost.resolve({ok:false,status:503,json:async()=>({error:'Ответ потерян'})});
  await writing;
  assert.equal(save.dataset.catalogSave,'retry');
  assert.equal(field.value,'2');
  assert.equal(h.get('#inventory-add-save-reason').textContent,'Сбой сервера');
  assert.match(h.get('#inventory-add-save-feedback').textContent,/того же количества/);
  await submit();
  assert.deepEqual(calls,[calls[0],calls[0]]);
  assert.equal(calls[0].body.expectedRevision,3);
  assert.equal(calls[0].body.quantity,2);
  assert.equal(h.dialog(),'');
});

test('inventory form rejects invalid quantity and a changed context without sending a command', async () => {
  let current = payload(0); const calls = [];
  const h = harness(memory(), memory(), async url => { calls.push(url); return response(current); });
  await h.api.boot(); h.api.addInventory(inventoryEntry);
  for (const value of ['', '0', '-1', '1.5', '1000', 'two']) {
    h.get('#inventory-quantity').value = value;
    await h.get('#inventory-add-form').onsubmit({ preventDefault() {} });
  }
  current = payload(1, 'other'); await h.api.boot();
  h.get('#inventory-quantity').value = '2';
  await h.get('#inventory-add-form').onsubmit({ preventDefault() {} });
  assert.ok(calls.every(url => url === '/api/workspace'));
  assert.equal(h.api.editable(), true);
});

test('inventory read from a newer revision requires refresh and never silently adopts it', async () => {
  const commands = [];
  const h = harness(memory(), memory(), async (url, options) => {
    if (options.method === 'POST') {
      commands.push(JSON.parse(options.body));
      return { ok: false, status: 409, json: async () => ({ error: 'Игра изменилась' }) };
    }
    return response(url === '/api/workspace' ? payload(0) : { revision: 1, context: payload(0).context, entries: [] });
  });
  await h.api.boot(); await h.api.inventory();
  assert.equal(typeof h.get('#inventory-reload').onclick, 'function');
  h.api.addInventory(inventoryEntry); h.get('#inventory-quantity').value = '1';
  await h.get('#inventory-add-form').onsubmit({ preventDefault() {} });
  assert.equal(commands[0].expectedRevision, 0);
  assert.equal(h.api.editable(), false);
  assert.equal(h.get('sync-status').dataset.status, 'conflict');
  await h.click('sync-retry');
  assert.deepEqual(commands[1], commands[0]);
});


test('removal and undo UI keep exact commands through failure and reload', async () => {
  for (const operation of ['remove', 'undo']) {
    const local = memory(), session = memory(), calls = [];
    const h = harness(local, session, async (url, options) => {
      if (url === '/api/workspace') return response(payload(0));
      if (url === '/api/inventory') return response({ revision: 0, context: payload(0).context, entries: [], undo: { mutationId: 'target-operation', label: 'Списание' } });
      calls.push({ url, body: options.body }); throw new Error('lost response');
    });
    await h.api.boot();
    if (operation === 'remove') {
      h.api.removeInventory({ catalogId: inventoryEntry.id, quantity: 2, entry: inventoryEntry });
      h.get('#inventory-remove-quantity').value = '3';
      await h.get('#inventory-remove-form').onsubmit({ preventDefault() {} });
      assert.equal(calls.length, 0);
      h.get('#inventory-remove-quantity').value = '2';
      await h.get('#inventory-remove-form').onsubmit({ preventDefault() {} });
    } else { await h.api.inventory(); await h.get('#inventory-undo').onclick(); }
    assert.equal(calls[0].url, '/api/inventory/' + operation);
    assert.equal(h.api.editable(), false);
    const restored = harness(local, session, async (url, options) => {
      if (url !== '/api/workspace') calls.push({ url, body: options.body });
      return response(payload(1));
    });
    await restored.api.boot(); await restored.click('sync-retry');
    assert.deepEqual(calls[1], calls[0]); assert.equal(restored.api.editable(), true);
  }
});


test('v2 import preview does not write before confirmation and retries identical command after reload', async () => {
  const local = memory(), session = memory(), calls = [];
  const file = { app: 'skaz-active', schemaVersion: 2, ruleset: '5e-2014', scope: 'active-game', state: seed, inventory: [], catalog: { entries: [] } };
  const h = harness(local, session, async (url, options) => {
    if (url === '/api/workspace') return response(payload(0));
    calls.push({ url, body: options.body }); throw new Error('lost response');
  });
  await h.api.boot(); h.api.settings();
  await h.get('#import-state').onchange({ target: { files: [{ size: 200, text: async () => JSON.stringify(file) }] } });
  assert.equal(calls.length, 0);
  await h.get('#confirm-active-import').onclick();
  assert.equal(calls[0].url, '/api/import/active');
  assert.equal(JSON.parse(calls[0].body).destination, 'new-campaign');
  assert.equal(h.api.editable(), false);
  const restored = harness(local, session, async (url, options) => {
    if (url !== '/api/workspace') calls.push({ url, body: options.body });
    return response(payload(1, 'imported'));
  });
  await restored.api.boot(); await restored.click('sync-retry');
  assert.deepEqual(calls[1], calls[0]); assert.equal(restored.api.editable(), true);
});

test('v2 import refuses oversized command before storing a pending draft', async () => {
  const local = memory(); const calls = [];
  const h = harness(local, memory(), async url => { calls.push(url); return response(payload(0)); });
  await h.api.boot(); h.api.settings();
  const file = { app: 'skaz-active', schemaVersion: 2, ruleset: '5e-2014', scope: 'active-game', state: seed, inventory: [], catalog: { entries: [] }, padding: 'я'.repeat(300000) };
  await h.get('#import-state').onchange({ target: { files: [{ size: 200, text: async () => JSON.stringify(file) }] } });
  await h.get('#confirm-active-import').onclick();
  assert.equal(h.api.editable(), true); assert.equal(calls.length, 1);
  assert.equal([...local.values.keys()].some(key => key.startsWith('skaz-pending')), false);
  assert.match(h.messages.at(-1), /512/);
});


test('v3 preview includes spell list in the durable import and rejects a missing list', async () => {
  const calls = [];
  const h = harness(memory(), memory(), async (url, options) => {
    if (url === '/api/workspace') return response(payload(0));
    calls.push({ url, body: JSON.parse(options.body) }); return response(payload(1, 'imported'));
  });
  const file = { app: 'skaz-active', schemaVersion: 3, ruleset: '5e-2014', scope: 'active-game', state: seed, inventory: [], catalog: { entries: [] }, spellbook: [{ catalogId: 'test:spell', status: 'prepared' }] };
  await h.api.boot(); h.api.settings();
  const invalid = { ...file }; delete invalid.spellbook;
  await h.get('#import-state').onchange({ target: { files: [{ size: 200, text: async () => JSON.stringify(invalid) }] } });
  assert.match(h.messages.at(-1), /отсутствует список/); assert.equal(calls.length, 0);
  await h.get('#import-state').onchange({ target: { files: [{ size: 200, text: async () => JSON.stringify(file) }] } });
  assert.equal(calls.length, 0); await h.get('#confirm-active-import').onclick();
  assert.equal(calls[0].url, '/api/import/active');
  assert.deepEqual(calls[0].body.file.spellbook, file.spellbook);
});

test('client requests v12 export and refuses a response from another revision', async () => {
  const calls = [];
  const h = harness(memory(), memory(), async url => {
    calls.push(url);
    return response(url === '/api/workspace' ? payload(0) : { source: { context: payload(0).context, revision: 1 } });
  });
  await h.api.boot(); h.api.settings(); await h.get('#export-active').onclick();
  assert.equal(calls.at(-1), '/api/export/active-v12');
  assert.match(h.messages.at(-1), /Игра изменилась/);
});


test('an open spell form retries the same command after a lost response and keeps its mark',async()=>{
 const lost=Promise.withResolvers(),calls=[];
 const h=harness(memory(),memory(),async(url,options)=>{
  if(url==='/api/workspace')return response(payload(3));
  calls.push({url,body:JSON.parse(options.body)});
  return calls.length===1?lost.promise:response(payload(4));
 });
 const entry={id:'test:spell',kind:'spell',name:{ru:'Тест'},source:{title:'Own',version:'1',terms:'Own'}};
 await h.api.boot();
 h.api.editSpell(entry,'known',()=>{});
 assert.match(h.dialog(),/<h2 data-close-on-route-change[^>]*>Тест<\/h2>/);
 const mark=h.get('#spellbook-status'),button=h.get('#spellbook-save');
 const submit=()=>h.get('#spellbook-form').onsubmit({preventDefault(){}});
 mark.value='prepared';
 const feedback=h.get('#spellbook-save-feedback');
 assert.ok(!feedback.textContent);
 const writing=submit();
 assert.match(h.dialog(),/id="spellbook-form"/);
 assert.equal(mark.disabled,true);
 assert.equal(button['aria-disabled'],'true');
 await submit();
 assert.equal(calls.length,1);
 lost.resolve({ok:false,status:503,json:async()=>({error:'Ответ потерян'})});
 await writing;
 assert.match(h.dialog(),/id="spellbook-form"/);
 assert.equal(button.dataset.catalogSave,'retry');
 assert.equal(mark.value,'prepared');
 assert.match(h.get('#spellbook-save-feedback').textContent,/Повтори отправку/);
 assert.equal(feedback.dataset.retryText,feedback.textContent,'reserve exactly the localized message');
 await submit();
 assert.deepEqual(calls,[calls[0],calls[0]]);
 assert.equal(calls[0].body.expectedRevision,3);
 assert.equal(calls[0].body.status,'prepared');
 assert.equal(h.dialog(),'');
});


test('a spell editor opened from the book search is bound to the same route',async()=>{
 const h=harness(memory(),memory(),async()=>response(payload(3)));
 const entry={id:'test:spell',kind:'spell',name:{ru:'Тест'},source:{title:'Own',version:'1',terms:'Own'}};
 await h.api.boot();
 h.setRouteVersion(1);
 let returned=0;
 const opt={returnToSearch:()=>{returned++;return true;}};
 h.api.editSpell(entry,'known',null,opt);
 assert.match(h.dialog(),/<h2 data-close-on-route-change[^>]*>Тест<\/h2>/);
 assert.equal(h.cancelDialog(),true);
 assert.equal(returned,1);
 h.api.editSpell(entry,'known',null,opt);
 h.setRouteVersion(3);
 assert.equal(h.cancelDialog(),false);
 assert.equal(returned,1);
});

test('Wizard mark retries the original source while manual and flag-off marks keep the old payload',async()=>{
 for(const [enabled,value,linked] of [[true,'prepared',true],[true,'manual-prepared',false],[false,'prepared',false]]){
  const calls=[],entry={id:'test:spell',kind:'spell',name:{ru:'Тест'},source:{title:'Own',version:'1',terms:'Own'}};
  const source={catalogId:entry.id,classKey:'wizard',sourceKey:'level-book-test',state:'book'};
  const h=harness(memory(),memory(),async(url,options)=>{
   if(url==='/api/workspace')return response({...payload(3),spellLearning:'spellbook',multiclassProfile:{wizardBookMarks:[source]}});
   assert.equal(url,'/api/spellbook');
   calls.push(JSON.parse(options.body));
   if(calls.length===1)return {ok:false,status:503,json:async()=>({error:'Ответ потерян'})};
   return response({...payload(4),replayed:true,spellbook:[{catalogId:entry.id,status:'prepared'}]});
  });
  if(enabled)h.advancementEnabled();
  await h.api.boot();
  h.api.editSpell(entry,'known',null,{afterSave:()=>{}});
  assert.equal(h.dialog().includes('Подготовлено · Волшебник'),enabled);
  const submit=()=>h.get('#spellbook-form').onsubmit({preventDefault(){}});
  h.get('#spellbook-status').value=value;
  await submit();
  h.get('#spellbook-status').value='known';
  await submit();
  assert.deepEqual(calls,[calls[0],calls[0]]);
  assert.equal(calls[0].status,'prepared');
  assert.equal(calls[0].wizardBookSource,linked?source.sourceKey:undefined);
 }
});

test('nested spell editor preserves its route on cancellation and an exact retry',async()=>{
 const calls=[], entry={id:'test:spell',kind:'spell',name:{ru:'Тест'},source:{title:'Own',version:'1',terms:'Own'}};
 const h=harness(memory(),memory(),async(url,options)=>{
  if(url==='/api/workspace')return response(payload(3));
  assert.equal(url,'/api/spellbook');
  calls.push(JSON.parse(options.body));
  if(calls.length===1)return {ok:false,status:503,json:async()=>({error:'Ответ потерян'})};
  return response({...payload(4),replayed:true,spellbook:[{catalogId:entry.id,status:'prepared'}],alwaysPreparedSpellIds:[entry.id]});
 });
 await h.api.boot();
 const returned=[];
 const returnToCard={
  cancel(){returned.push('cancel');return true;},
  saved(book){returned.push(structuredClone(book));return true;},
 };
 h.api.editSpell(entry,'known',null,{returnToCard});
 assert.match(h.dialog(),/id="spellbook-reader-back">К карточке заклинания/);
 h.get('#spellbook-reader-back').onclick();
 assert.deepEqual(returned,['cancel']);
 h.api.editSpell(entry,'known',null,{returnToCard});
 const submit=()=>h.get('#spellbook-form').onsubmit({preventDefault(){}});
 h.get('#spellbook-status').value='prepared';
 await submit();
 assert.equal(h.cancelDialog(),false);
 assert.equal(h.get('#spellbook-reader-back').disabled,true);
 assert.match(h.get('#spellbook-save-feedback').textContent,/Повтори отправку/);
 assert.deepEqual(returned,['cancel']);
 await submit();
 assert.deepEqual(calls,[calls[0],calls[0]]);
 assert.deepEqual(returned,['cancel',[{catalogId:entry.id,status:'prepared',alwaysPrepared:true}]]);
 assert.equal(h.get('dialog').open,true);
});



test('nested spell editor ignores an old form after a route round trip',async()=>{
 const pending=Promise.withResolvers(),calls=[];
 const h=harness(memory(),memory(),async(url,options)=>{
  if(url==='/api/workspace')return response(payload(3));
  assert.equal(url,'/api/spellbook');
  calls.push(JSON.parse(options.body));
  return pending.promise;
 });
 await h.api.boot();
 h.setPage('library');
 h.setRouteVersion(1);
 const entry={id:'test:spell',kind:'spell',name:{ru:'Тест'},source:{title:'Own',version:'1',terms:'Own'}};
 const returnToCard={cancel(){assert.fail('stale cancel');},saved(){assert.fail('stale receipt');}};
 h.api.editSpell(entry,'known',null,{returnToCard});
 const submit=()=>h.get('#spellbook-form').onsubmit({preventDefault(){}});
 h.get('#spellbook-status').value='prepared';

 h.setPage('play');h.setRouteVersion(2);
 h.setPage('library');h.setRouteVersion(3);
 assert.equal(h.cancelDialog(),false);
 await submit();
 assert.equal(calls.length,0);

 h.api.editSpell(entry,'known',null,{returnToCard});
 const writing=submit();
 assert.equal(calls.length,1);
 h.setPage('play');h.setRouteVersion(4);
 h.setPage('library');h.setRouteVersion(5);
 pending.resolve(response({...payload(4),spellbook:[{catalogId:entry.id,status:'prepared'}]}));
 await writing;
 assert.equal(calls.length,1);
});


test('book writes retain a same-game view for a full receipt and a verified replay',async()=>{
 const entry={id:'test:spell',kind:'spell'};
 for(const result of ['saved','replayed','missing book','changed character']){
  const initial=payload(10);
  const next={...payload(11,result==='changed character'?'second':'first'),
   ...(result==='missing book'?{}:{spellbook:[]}),replayed:result==='replayed'};
  const h=harness(memory(),memory(),async(url,options)=>{
   if(!options.method)return response(initial);
   assert.equal(url,'/api/spellbook');
   return response(next);
  });
  h.advancementEnabled();
  h.document.body.dataset.page='spells';
  await h.api.boot();
  const renders=[];
  h.setRender((change,options)=>renders.push([change,options?.resourceSettled]));
  await h.api.setSpell(entry,'prepared',h.api.snapshotKey());
  const expected=['saved','replayed'].includes(result)?['resources',true]:[undefined,undefined];
  assert.deepEqual(renders,[expected],result);
 }
});
test('spell selection persists exact command across lost response and reload', async () => {
  const local = memory(), session = memory(), calls = [];
  const h = harness(local, session, async (url, options) => {
    if (url === '/api/workspace') return response(payload(0));
    calls.push({ url, body: options.body }); throw new Error('lost response');
  });
  await h.api.boot();
  h.api.editSpell({ id: 'test:spell', kind: 'spell', name: { ru: 'Test' }, source: { title: 'Test', version: '1', terms: 'Personal' } });
  h.get('#spellbook-status').value = 'prepared';
  await h.get('#spellbook-form').onsubmit({ preventDefault() {} });
  assert.equal(calls[0].url, '/api/spellbook'); assert.equal(JSON.parse(calls[0].body).status, 'prepared');
  assert.equal(h.api.editable(), false);
  const restored = harness(local, session, async (url, options) => {
    if (url !== '/api/workspace') calls.push({ url, body: options.body });
    return response(payload(1));
  });
  await restored.api.boot(); await restored.click('sync-retry');
  assert.deepEqual(calls[1], calls[0]); assert.equal(restored.api.editable(), true);
});


test('v4 requires quests before preview and preserves provenance through a lost-response retry', async () => {
  const local = memory(), session = memory(), calls = [];
  const h = harness(local, session, async (url, options) => {
    if (url === '/api/workspace') return response(payload(0));
    calls.push({ url, body: options.body }); throw new Error('lost response');
  });
  const file = { app: 'skaz-active', schemaVersion: 4, ruleset: '5e-2014', scope: 'active-game', state: seed, inventory: [], catalog: { entries: [] }, spellbook: [], quests: [{ origin: { campaignId: 'campaign-old', questId: 'quest-old', sessionId: 'session-old' }, quest: { title: 'Find map', description: '', status: 'active', steps: [] } }] };
  await h.api.boot(); h.api.settings();
  const invalid = { ...file }; delete invalid.quests;
  await h.get('#import-state').onchange({ target: { files: [{ size: 200, text: async () => JSON.stringify(invalid) }] } });
  assert.match(h.messages.at(-1), /отсутствует список заданий/); assert.equal(calls.length, 0);
  await h.get('#import-state').onchange({ target: { files: [{ size: 1000, text: async () => JSON.stringify(file) }] } });
  assert.equal(calls.length, 0);
  await h.get('#confirm-active-import').onclick();
  assert.deepEqual(JSON.parse(calls[0].body).file, file);
  const restored = harness(local, session, async (url, options) => {
    if (url !== '/api/workspace') calls.push({ url, body: options.body });
    return response(payload(1, 'imported'));
  });
  await restored.api.boot(); await restored.click('sync-retry');
  assert.deepEqual(calls[1], calls[0]); assert.equal(restored.api.editable(), true);
});


test('quest creation retries exact POST operation and IDs after lost response', async () => {
  const local = memory(), session = memory(), calls = [];
  const h = harness(local, session, async (url, options) => {
    if (url === '/api/workspace') return response(payload(0));
    calls.push({ url, body: options.body }); throw new Error('lost');
  });
  await h.api.boot(); h.api.editQuest();
  h.get('#quest-title').value = 'Find map'; h.get('#quest-description').value = 'Ask keeper'; h.get('#quest-status').value = 'active';
  await h.get('#quest-form').onsubmit({ preventDefault() {} });
  assert.equal(calls[0].url, '/api/quests');
  const body = JSON.parse(calls[0].body); assert.equal(body.operation, 'create'); assert.ok(body.questId);
  const restored = harness(local, session, async (url, options) => {
    if (url !== '/api/workspace') calls.push({ url, body: options.body });
    return response(payload(1));
  });
  await restored.api.boot(); await restored.click('sync-retry');
  assert.deepEqual(calls[1], calls[0]); assert.equal(restored.api.editable(), true);
});

test('quest edit preserves step IDs and refuses a form opened in another revision', async () => {
  let current = payload(0); const calls = [];
  const h = harness(memory(), memory(), async (url, options) => {
    if (url === '/api/workspace') return response(current);
    if (url === '/api/quests' && !options.method) return response({ revision: 1, context: payload(1).context, quests: [] });
    calls.push(JSON.parse(options.body)); return response(payload(1));
  });
  const quest = { id: 'quest-existing', title: 'Map', description: '', status: 'active', steps: [{ id: 'step-existing', title: 'Keeper', done: false }] };
  await h.api.boot(); h.api.editQuest(quest);
  h.get('#quest-title').value = 'Map'; h.get('#quest-description').value = 'Done'; h.get('#quest-status').value = 'completed'; h.get('#quest-step-0').value = 'Keeper'; h.get('#quest-done-0').checked = true;
  await h.get('#quest-form').onsubmit({ preventDefault() {} });
  assert.equal(calls[0].operation, 'update'); assert.equal(calls[0].questId, quest.id);
  assert.deepEqual(calls[0].quest.steps, [{ id: 'step-existing', title: 'Keeper', done: true }]);
  h.api.editQuest(quest); current = payload(2, 'other'); await h.api.boot();
  await h.get('#quest-form').onsubmit({ preventDefault() {} });
  assert.equal(calls.length, 1); assert.match(h.messages.at(-1), /Игра изменилась/);
});


test('place form persists create command and position through response loss', async () => {
  const local = memory(), session = memory(), calls = [];
  const h = harness(local, session, async (url, options) => {
    if (url === '/api/workspace') return response(payload(0));
    calls.push({ url, body: options.body }); throw new Error('lost');
  });
  await h.api.boot(); h.api.editPlace();
  h.get('#place-title').value = 'North pass'; h.get('#place-description').value = 'Snow'; h.get('#place-x').value = '25.5'; h.get('#place-y').value = '60'; h.get('#place-visited').checked = true;
  await h.get('#place-form').onsubmit({ preventDefault() {} });
  assert.equal(calls[0].url, '/api/places'); const command = JSON.parse(calls[0].body);
  assert.equal(command.operation, 'create'); assert.equal(command.place.x, 25.5); assert.equal(command.place.visited, true);
  const restored = harness(local, session, async (url, options) => {
    if (url !== '/api/workspace') calls.push({ url, body: options.body }); return response(payload(1));
  });
  await restored.api.boot(); await restored.click('sync-retry');
  assert.deepEqual(calls[1], calls[0]); assert.equal(restored.api.editable(), true);
});

test('place read and edit cannot cross revisions or active campaigns', async () => {
  let current = payload(0), mapPayload = { revision: 1, context: payload(0).context, places: [] };
  const calls = [];
  const h = harness(memory(), memory(), async (url, options) => {
    if (url === '/api/workspace') return response(current);
    if (!options.method) return response(mapPayload);
    calls.push(options.body); return response(payload(2));
  });
  await h.api.boot(); await assert.rejects(h.api.placesData(), /Игра изменилась/);
  mapPayload.revision = 0; assert.equal((await h.api.placesData()).places.length, 0);
  h.api.editPlace({ id: 'existing-place', title: 'Town', description: '', x: 50, y: 50, visited: false });
  current = payload(1, 'different'); await h.api.boot();
  await h.get('#place-form').onsubmit({ preventDefault() {} });
  assert.equal(calls.length, 0); assert.match(h.messages.at(-1), /Игра изменилась/);
});

test('v5 preview requires places and preserves full place payload on import', async () => {
  const calls = [], h = harness(memory(), memory(), async (url, options) => {
    if (url === '/api/workspace') return response(payload(0));
    calls.push(JSON.parse(options.body)); return response(payload(1));
  });
  const file = { app: 'skaz-active', schemaVersion: 5, ruleset: '5e-2014', scope: 'active-game', state: seed, inventory: [], catalog: { entries: [] }, spellbook: [], quests: [], places: [{ origin: { campaignId: 'campaign-old', placeId: 'place-old', sessionId: 'session-old' }, place: { title: 'Town', description: '', x: 0, y: 100, visited: false } }] };
  await h.api.boot(); h.api.settings();
  const invalid = { ...file }; delete invalid.places;
  await h.get('#import-state').onchange({ target: { files: [{ size: 1000, text: async () => JSON.stringify(invalid) }] } });
  assert.match(h.messages.at(-1), /отсутствует список мест/); assert.equal(calls.length, 0);
  await h.get('#import-state').onchange({ target: { files: [{ size: 1000, text: async () => JSON.stringify(file) }] } });
  assert.equal(calls.length, 0); await h.get('#confirm-active-import').onclick();
  assert.deepEqual(calls[0].file.places, file.places);
});


test('quick quest step preserves status and other steps, and rejects a stale snapshot', async () => {
  const calls = [], h = harness(memory(), memory(), async (url, options) => {
    if (url === '/api/workspace') return response(payload(0));
    calls.push(JSON.parse(options.body)); return response(payload(1));
  });
  await h.api.boot(); const key = h.api.snapshotKey();
  const selected = { id: 'quest-existing', title: 'Map', description: 'Ask', status: 'active', steps: [{ id: 'step-one', title: 'First', done: false }, { id: 'step-two', title: 'Second', done: true }] };
  await h.api.setQuestStep(selected, 'step-one', true, key);
  assert.equal(calls[0].operation, 'update'); assert.equal(calls[0].quest.status, 'active');
  assert.deepEqual(calls[0].quest.steps.map(s => s.done), [true,true]);
  assert.deepEqual(selected.steps.map(s => s.done), [false,true]);
  await assert.rejects(h.api.setQuestStep(selected, 'step-two', false, key), /Игра изменилась/);
  assert.equal(calls.length, 1);
});


test('manual proposal persists source, target and exact key across failed delivery', async () => {
  const local=memory(),session=memory(),calls=[];
  const h=harness(local,session,async(url,options)=>{if(url==='/api/workspace')return response(payload(0));calls.push({url,body:options.body});throw new Error('lost');});
  await h.api.boot();h.api.newProposal();
  h.get('#proposal-source').value='На перевале костёр.';h.get('#proposal-title').value='Костёр';h.get('#proposal-speaker').value='Мастер';h.get('#proposal-minute').value='102';h.get('#proposal-target').value='journal';
  await h.get('#proposal-form').onsubmit({preventDefault(){}});
  const command=JSON.parse(calls[0].body);assert.equal(calls[0].url,'/api/proposals');assert.equal(command.source.offsetMs,6120000);assert.equal(command.characterId,payload(0).context.characterId);assert.equal(command.suggestion.kind,'journal');
  const restored=harness(local,session,async(url,options)=>{if(url!=='/api/workspace')calls.push({url,body:options.body});return response(payload(1));});
  await restored.api.boot();await restored.click('sync-retry');assert.deepEqual(calls[1],calls[0]);
});

test('proposal review sends corrected text only on confirmation and blocks stale forms', async () => {
  let current=payload(0);const calls=[];
  const h=harness(memory(),memory(),async(url,options)=>{if(url==='/api/workspace')return response(current);calls.push(JSON.parse(options.body));return response(payload(1));});
  const item={id:'proposal-one',status:'pending',source:{text:'Original',speaker:'Master',offsetMs:0},suggestion:{kind:'journal',title:'Old',text:'Old'}};
  await h.api.boot();h.api.reviewProposal(item);assert.equal(calls.length,0);
  h.get('#review-title').value='Corrected';h.get('#review-text').value='Corrected text';
  await h.get('#proposal-review').onsubmit({preventDefault(){}});assert.equal(calls[0].decision,'accept');assert.deepEqual(calls[0].content,{title:'Corrected',text:'Corrected text'});assert.equal(item.source.text,'Original');
  h.api.reviewProposal(item);current=payload(2,'other');await h.api.boot();await h.get('#dismiss-proposal').onclick();assert.equal(calls.length,1);assert.match(h.messages.at(-1),/Игра изменилась/);
});

test('v6 preview requires proposals and passes decision state unchanged', async () => {
  const calls=[],h=harness(memory(),memory(),async(url,options)=>{if(url==='/api/workspace')return response(payload(0));calls.push(JSON.parse(options.body));return response(payload(1));});
  const file={app:'skaz-active',schemaVersion:6,ruleset:'5e-2014',scope:'active-game',state:seed,inventory:[],catalog:{entries:[]},spellbook:[],quests:[],places:[],proposals:[]};
  await h.api.boot();h.api.settings();const invalid={...file};delete invalid.proposals;
  await h.get('#import-state').onchange({target:{files:[{size:1000,text:async()=>JSON.stringify(invalid)}]}});assert.match(h.messages.at(-1),/отсутствует список предложений/);assert.equal(calls.length,0);
  await h.get('#import-state').onchange({target:{files:[{size:1000,text:async()=>JSON.stringify(file)}]}});await h.get('#confirm-active-import').onclick();assert.deepEqual(calls[0].file,file);
});


test('accepted proposal delivery retries the identical decision after response loss and reload', async () => {
  const local=memory(),session=memory(),calls=[];
  const h=harness(local,session,async(url,options)=>{if(url==='/api/workspace')return response(payload(0));calls.push({url,body:options.body});throw new Error('response lost after commit');});
  const item={id:'proposal-pending',status:'pending',source:{text:'Original',speaker:'Master',offsetMs:60000},suggestion:{kind:'personal-note',title:'Promise',text:'Original'}};
  await h.api.boot();h.api.reviewProposal(item);h.get('#review-title').value='Promise';h.get('#review-text').value='Return the compass';
  await h.get('#proposal-review').onsubmit({preventDefault(){}});
  assert.equal(h.api.editable(),false);assert.equal(calls[0].url,'/api/proposals/decide');
  const decision=JSON.parse(calls[0].body);assert.equal(decision.decision,'accept');assert.deepEqual(decision.content,{title:'Promise',text:'Return the compass'});
  const restored=harness(local,session,async(url,options)=>{if(url!=='/api/workspace')calls.push({url,body:options.body});return response(payload(1));});
  await restored.api.boot();assert.equal(restored.api.editable(),false);await restored.click('sync-retry');
  assert.deepEqual(calls[1],calls[0]);assert.equal(restored.api.editable(),true);
});


test('archive transport rejects an older snapshot and context switched during loading',async()=>{
 let current=payload(0),pending;
 const h=harness(memory(),memory(),async url=>url==='/api/workspace'?response(current):new Promise(resolve=>pending=resolve));
 await h.api.boot();const load=h.api.sessionReviewData('old-session');pending(response({revision:1,context:current.context}));await assert.rejects(load,/Игра изменилась/);
 const switched=h.api.sessionReviewData('old-session');current=payload(2,'another');await h.api.boot();pending(response({revision:0,context:payload(0).context}));await assert.rejects(switched,/Игра изменилась/);
});


test('new character persists explicit template and original ID after response loss',async()=>{
 const local=memory(),session=memory(),calls=[];
 const h=harness(local,session,async(url,options)=>{if(url==='/api/workspace')return response(payload(0));calls.push({url,body:options.body});throw new Error('lost');});
 await h.api.boot();h.api.newCharacter();h.get('#character-name').value='Лира';h.get('#character-tagline').value='Проводник';await h.get('#character-form').onsubmit({preventDefault(){}});
 assert.equal(calls[0].url,'/api/characters');const command=JSON.parse(calls[0].body);assert.equal(command.template,'bard5-demo');assert.equal(command.profile.name,'Лира');assert.equal(command.campaignId,'first');assert.equal(command.state,undefined);
 const restored=harness(local,session,async(url,options)=>{if(url!=='/api/workspace')calls.push({url,body:options.body});return response(payload(1));});await restored.api.boot();await restored.click('sync-retry');assert.deepEqual(calls[1],calls[0]);
});

test('character picker selects the requested hero in the current session and stale forms do not write',async()=>{
 const calls=[];let current=payload(0);
 const h=harness(memory(),memory(),async(url,options)=>{if(url==='/api/workspace')return response(current);if(url==='/api/campaigns')return response({campaigns:[{id:'first',name:'Campaign',characters:[{id:'first-hero',name:'First'},{id:'second-hero',name:'Second'}],sessions:[{id:'first-session'}]}]});calls.push(JSON.parse(options.body));return response(payload(1));});
 await h.api.boot();await h.click('campaign-settings');await tick();h.get('character-choice').dataset.selectCharacter='0:1';await h.get('character-choice').onclick();assert.equal(calls[0].context.characterId,'second-hero');assert.equal(calls[0].context.sessionId,'first-session');
 h.api.newCharacter();current=payload(2,'other');await h.api.boot();await h.get('#character-form').onsubmit({preventDefault(){}});assert.equal(calls.length,1);assert.match(h.messages.at(-1),/Игра изменилась/);
});

test('nested spell save keeps the reader and applies current permanent preparation to the receipt',async()=>{
 const entry={id:'test:spell',kind:'spell'},saved={catalogId:entry.id,status:'known'};
 for(const mode of ['direct','replayed','legacy']){
  let write;
  const h=harness(memory(),memory(),async(url,options)=>{
   if(!options?.method)return response(payload(1));
   assert.equal(url,'/api/spellbook');
   write=JSON.parse(options.body);
   if(mode==='legacy')return response(payload(2));
   return response({...payload(mode==='replayed'?3:2),replayed:mode==='replayed',
     spellbook:[saved],alwaysPreparedSpellIds:mode==='replayed'?[entry.id]:[]});
  });
  await h.api.boot();
  h.get('dialog').open=true;
  const confirmed=await h.api.setSpell(entry,'known',h.api.snapshotKey(),{keepReader:true});
  assert.equal(h.get('dialog').open,true);
  assert.equal(write.catalogId,entry.id);
  assert.equal(write.expectedRevision,1);
  assert.equal(Object.hasOwn(write,'keepReader'),false);
  if(mode==='legacy')assert.equal(confirmed,undefined);
  else assert.deepEqual(structuredClone(confirmed),[mode==='replayed'?{...saved,alwaysPrepared:true}:saved]);
 }
});
test('personal spellbook transport checks response revision and character context',async()=>{
 let current=payload(0),pending;
 const h=harness(memory(),memory(),async url=>url==='/api/workspace'?response(current):new Promise(resolve=>pending=resolve));await h.api.boot();
 let request=h.api.spellbookData();pending(response({revision:1,context:current.context,entries:[]}));await assert.rejects(request,/Игра изменилась/);
 request=h.api.spellbookData();current=payload(2,'another');await h.api.boot();pending(response({revision:0,context:payload(0).context,entries:[]}));await assert.rejects(request,/Игра изменилась/);
 request=h.api.spellbookData();pending(response({revision:2,context:current.context,entries:[]}));assert.deepEqual((await request).entries,[]);
});
test('inline spell edit returns to caller only after a confirmed save and rejects stale form',async()=>{
 let current=payload(0),completed=0;const calls=[];
 const h=harness(memory(),memory(),async(url,options)=>{if(url==='/api/workspace')return response(current);calls.push({url,body:options.body});current=payload(1);return response(current);});await h.api.boot();
 const entry={id:'test:spell',kind:'spell',name:{ru:'Test'},source:{title:'Own',version:'1',terms:'Own'}};
 h.api.editSpell(entry,'known',()=>completed++);h.get('#spellbook-status').value='prepared';await h.get('#spellbook-form').onsubmit({preventDefault(){}});assert.equal(completed,1);assert.equal(calls.length,1);
 h.api.editSpell(entry,'prepared',()=>completed++);current=payload(2,'new');await h.api.boot();await h.get('#spellbook-form').onsubmit({preventDefault(){}});assert.equal(completed,1);assert.equal(calls.length,1);
});

test('a spell opens as a read-only card without character editing rights',async()=>{
 const writes=[];
 const h=harness(memory(),memory(),async(url,options={})=>{
  if(options.method==='POST')writes.push(url);
  return response({...payload(0),permissions:permissionFixture('player',false)});
 });
 await h.api.boot();
 h.api.editSpell({id:'test:read-spell',kind:'spell',name:{ru:'Свет'},text:'Описание света',source:{title:'SRD',version:'2014',terms:'CC BY',url:'https://example.com/spell'}},'known');
 assert.match(h.dialog(),/Описание света/);
 assert.match(h.dialog(),/Открыть первоисточник/);
 assert.doesNotMatch(h.dialog(),/spellbook-form|Ручная отметка|Сохранить отметку/);
 assert.deepEqual(writes,[]);
});

test('personal spell reading links the original source and rejects active or credential URLs',async()=>{
 const h=harness(memory(),memory(),async()=>response(payload(0)));await h.api.boot();
 const entry={id:'personal:spell',kind:'spell',name:{ru:'Пример'},source:{url:'https://example.com/source#page=1',title:'Source',version:'1',terms:'Personal'}};
 h.api.editSpell(entry,'known');assert.match(h.dialog(),/href="https:\/\/example.com\/source#page=1"/);assert.match(h.dialog(),/noopener noreferrer/);
 for(const url of ['javascript:alert(1)','data:text/html,test','https://user:password@example.com']){h.api.editSpell({...entry,source:{...entry.source,url}},'known');assert.doesNotMatch(h.dialog(),/href=/);}
});


test('inventory read button opens saved item without commands and rejects a stale character revision',async()=>{
 let version=0;const writes=[];
 const saved={catalogId:'test:saved',quantity:2,entry:{kind:'item',name:{ru:'Saved ring',en:'Ring'},text:'Saved description',source:{title:'Source',version:'1',url:'https://example.com',terms:'Personal'},item:{attunement:false}}};
 const h=harness(memory(),memory(),async(url,options)=>{if(options.method==='POST')writes.push(url);return response(url==='/api/workspace'?payload(version):{revision:version,context:payload(version).context,entries:[saved]});});
 await h.api.boot();await h.api.inventory();h.get('inventory-read-button').dataset.inventoryRead='0';const oldRead=h.get('inventory-read-button').onclick;oldRead();assert.match(h.dialog(),/Saved description/);assert.match(h.dialog(),/В наличии: 2/);assert.equal(writes.length,0);
 await h.get('#inventory-read-back').onclick();assert.match(h.dialog(),/data-inventory-read="0"/);version=1;await h.api.boot();oldRead();assert.match(h.messages.at(-1),/Игра изменилась/);assert.equal(writes.length,0);
});


test('routed inventory keeps the list when closing a saved item after the same game advances',async()=>{
  const calls=[];let version=0;
  const saved={catalogId:'test:saved',quantity:2,entry:{kind:'item',name:{ru:'Saved ring',en:'Ring'},text:'Saved description',source:{title:'Source',version:'1',terms:'Personal'},item:{attunement:false}}};
  const h=harness(memory(),memory(),async url=>{
    calls.push(url);return response(url==='/api/workspace'?payload(version):{...payload(version),entries:[saved]});
  });
  await h.api.boot();h.setPage('inventory');await h.api.inventory();
  const list=h.pageHtml();
  h.get('inventory-read-button').dataset.inventoryRead='0';
  h.get('inventory-read-button').onclick();
  assert.match(h.dialog(),/Saved description/);
  version=1;await h.api.boot();
  await h.get('#inventory-read-back').onclick();
  assert.equal(h.dialog(),'');assert.equal(h.pageHtml(),list);
  assert.equal(calls.filter(url=>url==='/api/inventory').length,1);
});

test('late inventory responses cannot reopen a closed dialog or replace another form, including errors',async()=>{
 for(const mode of ['closed','replaced','error']){let resolve,reject;
  const h=harness(memory(),memory(),async url=>url==='/api/workspace'?response(payload(0)):new Promise((yes,no)=>{resolve=yes;reject=no;}));
  await h.api.boot();const pending=h.api.inventory();await tick();
  if(mode==='closed')h.get('dialog').open=false;else h.api.addInventory(inventoryEntry);
  const current=h.dialog();if(mode==='error')reject(new Error('offline'));else resolve(response({revision:0,context:payload(0).context,entries:[]}));
  await pending;assert.equal(h.dialog(),current);
 }
});


test('inventory search filters saved snapshots without writes and retains original indexes for reading and removal',async()=>{
 const items=Array.from({length:23},(_,i)=>({catalogId:'saved:'+i,quantity:i+1,entry:{kind:i===12?'artifact':'item',name:{ru:'Предмет '+i,en:i===12?'Unique Pearl':'Item '+i},text:'Description '+i,source:{title:'Fixture',version:'1',terms:'Personal'},...(i===22?{}:i===12?{artifact:{attunement:true}}:{item:{attunement:i%2===0}})}}));
 const calls=[];const h=harness(memory(),memory(),async(url,options)=>{calls.push([url,options.method]);return response(url==='/api/workspace'?payload(0):{...payload(0),entries:items});});
 await h.api.boot();await h.api.inventory();assert.match(h.dialog(),/1–10 из 23/);assert.doesNotMatch(h.dialog(),/data-inventory-read="10"/);
 h.get('#inventory-next').onclick();assert.match(h.dialog(),/11–20 из 23/);h.get('inventory-read-button').dataset.inventoryRead='12';h.get('inventory-read-button').onclick();assert.match(h.dialog(),/Description 12/);assert.match(h.dialog(),/В наличии: 13/);
 await h.get('#inventory-read-back').onclick();assert.match(h.dialog(),/11–20 из 23/);
 h.get('#inventory-query').value='  pEaRl ';h.get('#inventory-attunement').value='required';h.get('#inventory-search').onsubmit({preventDefault(){}});
 assert.match(h.dialog(),/1–1 из 1/);assert.match(h.dialog(),/data-inventory-read="12"/);assert.doesNotMatch(h.dialog(),/data-inventory-read="0"/);
 h.get('inventory-remove-button').dataset.inventoryRemove='12';h.get('inventory-remove-button').onclick();assert.match(h.dialog(),/Списать: Предмет 12/);assert.match(h.dialog(),/В наличии: 13/);
 await h.api.inventory();assert.match(h.dialog(),/1–1 из 1/);h.get('#inventory-reset').onclick();assert.match(h.dialog(),/1–10 из 23/);
 h.get('#inventory-query').value='';h.get('#inventory-attunement').value='none';h.get('#inventory-search').onsubmit({preventDefault(){}});assert.match(h.dialog(),/1–10 из 11/);assert.doesNotMatch(h.dialog(),/data-inventory-read="22"/);
 assert.equal(calls.some(([,method])=>method==='POST'),false);
});

test('inventory pagination keeps unapplied filters until explicit search or reset',async()=>{
 const entries=Array.from({length:21},(_,i)=>({catalogId:'item:'+i,quantity:1,entry:{name:{ru:'Кольцо '+i},item:{attunement:i===12}}}));
 const h=harness(memory(),memory(),async url=>response(url==='/api/workspace'?payload(0):{...payload(0),entries}));
 const input=h.get('#inventory-query'),select=h.get('#inventory-attunement');
 let html='';
 // Replacing the list also replaces the native controls with their markup defaults.
 Object.defineProperty(h.get('inventory-page'),'innerHTML',{
  get:()=>html,
  set:value=>{
   html=value;
   input.value=value.match(/id="inventory-query"[^>]*value="([^"]*)"/)?.[1]??'';
   select.value=value.match(/<option value="(required|none)" selected/)?.[1]??'';
  }
 });
 await h.api.boot();h.setPage('inventory');await h.api.inventory();
 input.value='Кольцо 1';select.value='required';
 h.get('#inventory-next').onclick();
 assert.match(html,/11–20 из 21/);
 assert.equal(input.value,'Кольцо 1');assert.equal(select.value,'required');
 h.get('#inventory-prev-bottom').onclick();
 assert.match(html,/1–10 из 21/);
 const results={innerHTML:'',style:{removeProperty(){}}},before=html;
 input.getBoundingClientRect=()=>({top:40});
 h.get('inventory-page').querySelector=selector=>selector==='#inventory-results'?results:input;
 h.get('#inventory-search').onsubmit({preventDefault(){}});
 assert.equal(html,before,'search keeps the form mounted');
 assert.match(results.innerHTML,/1–1 из 1/);
 assert.match(results.innerHTML,/Кольцо 12/);
 assert.doesNotMatch(results.innerHTML,/id="inventory-search"/);
 h.get('#inventory-reset').onclick();
 assert.equal(input.value,'');assert.equal(select.value,'');
 assert.match(html,/1–10 из 21/);
});

test('inventory paging keeps the chosen row and ignores stale controls after opening a different dialog',async()=>{
 const entries=Array.from({length:21},(_,i)=>({catalogId:'item:'+i,quantity:1,entry:{name:{ru:'Кольцо '+i},item:{attunement:false}}}));
 const h=harness(memory(),memory(),async url=>response(url==='/api/workspace'?payload(0):{...payload(0),entries}));
 const focused=[];
 for(const suffix of ['','-bottom'])for(const side of ['prev','next']){
  const id='#inventory-'+side+suffix;
  const control=h.get(id);
  control.focus=()=>focused.push(id);
  Object.defineProperty(control,'disabled',{get:()=>h.dialog().includes('id="'+id.slice(1)+'" disabled')});
 }
 await h.api.boot();
 await h.api.inventory();
 h.get('#inventory-next-bottom').onclick();
 h.get('#inventory-next-bottom').onclick();
 h.get('#inventory-prev').onclick();
 h.get('#inventory-prev').onclick();
 const stale=h.get('#inventory-next').onclick;
 h.api.addInventory(inventoryEntry);
 stale();
 assert.deepEqual(focused,['#inventory-next-bottom','#inventory-prev-bottom','#inventory-prev','#inventory-next']);
});

test('inventory filters reset for a new hero, clamp shortened pages, and stale handlers cannot reopen another dialog',async()=>{
 let current=payload(0),count=21;
 const make=i=>({catalogId:'item:'+i,quantity:1,entry:{name:{ru:'Кольцо '+i,en:'Ring '+i},source:{title:'Source',version:'1'},item:{attunement:false}}});
 const h=harness(memory(),memory(),async url=>response(url==='/api/workspace'?current:{...current,entries:Array.from({length:count},(_,i)=>make(i))}));
 await h.api.boot();await h.api.inventory();h.get('#inventory-next').onclick();h.get('#inventory-next').onclick();assert.match(h.dialog(),/21–21 из 21/);
 count=2;await h.api.inventory();assert.match(h.dialog(),/1–2 из 2/);assert.match(h.dialog(),/class="inventory-pages" hidden/);assert.match(h.dialog(),/class="inventory-search" hidden/);
 h.get('#inventory-query').value='no match';h.get('#inventory-attunement').value='';h.get('#inventory-search').onsubmit({preventDefault(){}});assert.match(h.dialog(),/По этим условиям ничего не найдено/);assert.match(h.dialog(),/0–0 из 0/);assert.doesNotMatch(h.dialog(),/class="inventory-search" hidden/);
 const stale=h.get('#inventory-reset').onclick;h.api.addInventory(inventoryEntry);const form=h.dialog();stale();assert.equal(h.dialog(),form);
 current=payload(1,'second');await h.api.boot();await h.api.inventory();assert.match(h.dialog(),/1–2 из 2/);assert.doesNotMatch(h.dialog(),/value="no match"/);
 const old=h.get('#inventory-search').onsubmit;current=payload(2,'third');await h.api.boot();const before=h.dialog();old({preventDefault(){}});assert.equal(h.dialog(),before);assert.match(h.messages.at(-1),/Игра изменилась/);
});


test('saved inventory charge facts and action returns keep scroll, focus and context',async()=>{
 let current=payload(0);const entry={id:'test:wand',kind:'item',name:{ru:'Старая палочка',en:'Old Wand'},text:'Saved old text',source:{title:'Original',version:'old',terms:'Personal'},item:{attunement:true,charges:{max:7,recharge:'На рассвете'}}};
 const h=harness(memory(),memory(),async url=>response(url==='/api/workspace'?current:{...current,entries:[{catalogId:entry.id,quantity:1,entry}]}));
 await h.api.boot();await h.api.inventory();h.get('inventory-read-button').dataset.inventoryRead='0';h.get('inventory-read-button').onclick();assert.match(h.dialog(),/Максимум зарядов: 7/);assert.match(h.dialog(),/не текущий остаток/);
 const reference=h.get('#inventory-reference'),content=h.get('#dialog-content');
 let focusedAt;
 reference.focus=()=>{focusedAt=content.scrollTop;};
 content.scrollTop=419;
 const open=reference.onclick;
 open();
 assert.equal(h.references[0][0],entry.id);
 assert.equal(h.references[0][2](),true);
 content.scrollTop=0;
 h.references[0][1]();
 assert.match(h.dialog(),/Saved old text/);
 assert.equal(content.scrollTop,419);
 assert.equal(focusedAt,419);
 const charges=h.get('#inventory-charges');
 charges.focus=()=>{focusedAt=content.scrollTop;};
 content.scrollTop=375;
 charges.onclick();
 assert.match(h.dialog(),/Заряды: Старая палочка/);
 content.scrollTop=12;
 h.get('#charges-back').onclick();
 assert.match(h.dialog(),/Saved old text/);
 assert.equal(content.scrollTop,375);
 assert.equal(focusedAt,375);
 current=payload(1,'new');
 await h.api.boot();
 assert.equal(h.references[0][2](),false);
 open();
 assert.equal(h.references.length,1);
});


test('modal inventory return finds the same catalog ID after the next list load',async()=>{
 let current=payload(0);
 const item=(catalogId,name)=>({catalogId,quantity:1,entry:{id:catalogId,name:{ru:name,en:name},source:{title:'Test',version:'1'}}});
 const staff=item('test:staff','Посох'),robe=item('test:robe','Мантия');
 let entries=[staff,robe],unavailable=false;
 const h=harness(memory(),memory(),async url=>{
  if(url==='/api/workspace')return response(current);
  if(unavailable)throw Error('Synthetic unavailable');
  return response({...current,entries});
 });
 await h.api.boot();
 await h.api.inventory();
 const reader=h.get('inventory-read-button'),content=h.get('#dialog-content');
 const focused=[];
 h.get('[data-inventory-read="0"]').focus=()=>focused.push([0,content.scrollTop]);
 h.get('[data-inventory-read="1"]').focus=()=>focused.push([1,content.scrollTop]);
 reader.dataset.inventoryRead='0';
 content.scrollTop=262;
 reader.onclick();
 assert.match(h.dialog(),/<h2>Посох<\/h2>/);
 const back=h.get('#inventory-read-back').onclick;
 content.scrollTop=0;
 entries=[robe,staff];
 unavailable=true;
 await back();
 assert.match(h.dialog(),/Не удалось открыть инвентарь/);
 assert.deepEqual(focused,[]);
 const retry=h.get('#inventory-retry').onclick;
 unavailable=false;
 await retry();
 assert.deepEqual(focused,[[1,262]]);
 current=payload(1,'another');
 await h.api.boot();
 await retry();
 await back();
 assert.deepEqual(focused,[[1,262]],'An old return cannot move focus to a row in another context');
});

test('charge form validates unknown balances and retries the exact manual operation after response loss',async()=>{
 const local=memory(),session=memory(),calls=[];
 const item={catalogId:'test:wand',quantity:2,chargeCounts:[5,null],entry:{id:'test:wand',name:{ru:'Палочка',en:'Wand'},item:{charges:{max:7,recharge:'Вручную'}},source:{url:'https://example.org',title:'Test',version:'1',terms:'Test'}}};
 const h=harness(local,session,async(url,options)=>{
  if(url==='/api/workspace')return response(payload(0));
  if(url==='/api/inventory'&&!options.method)return response({revision:0,context:payload(0).context,entries:[item]});
  calls.push({url,body:options.body});throw new Error('response lost');
 });
 await h.api.boot();await h.api.inventory();h.get('inventory-read-button').dataset.inventoryRead='0';h.get('inventory-read-button').onclick();h.get('#inventory-charges').onclick();
 h.get('#charges-unit').value='1';h.get('#charges-operation').value='spend';h.get('#charges-amount').value='1';
 await h.get('#charges-form').onsubmit({preventDefault(){}});assert.equal(calls.length,0);assert.match(h.messages.at(-1),/Сначала укажи/);assert.equal(h.messageOptions.at(-1).error,true);assert.equal(h.messageOptions.at(-1).persistent,true);
 h.get('#charges-unit').value='0';h.get('#charges-amount').value='6';await h.get('#charges-form').onsubmit({preventDefault(){}});assert.equal(calls.length,0);
 h.get('#charges-amount').value='2';h.get('#charges-amount').oninput();assert.match(h.get('#charges-preview').textContent,/3 \/ 7/);
 await h.get('#charges-form').onsubmit({preventDefault(){}});assert.equal(calls[0].url,'/api/inventory/charges');assert.equal(JSON.parse(calls[0].body).operation,'spend');assert.equal(JSON.parse(calls[0].body).unit,0);
 const restored=harness(local,session,async(url,options)=>{if(url!=='/api/workspace')calls.push({url,body:options.body});return response(payload(1));});
 await restored.api.boot();await restored.click('sync-retry');assert.deepEqual(calls[1],calls[0]);assert.equal(restored.api.editable(),true);
});

test('charge form keeps zero, accepts explicit unknown and rejects stale context before submission',async()=>{
 let current=payload(0);const calls=[];
 const item={catalogId:'test:wand',quantity:1,chargeCounts:[3],entry:{name:{ru:'Палочка',en:'Wand'},item:{charges:{max:7,recharge:'Вручную'}},source:{url:'https://example.org',title:'Test',version:'1',terms:'Test'}}};
 const h=harness(memory(),memory(),async(url,options)=>{
  if(url==='/api/workspace')return response(current);
  if(url==='/api/inventory'&&!options.method)return response({revision:current.revision,context:current.context,entries:[item]});
  calls.push(JSON.parse(options.body));current=payload(current.revision+1);return response(current);
 });
 async function open(){await h.api.inventory();h.get('inventory-read-button').dataset.inventoryRead='0';h.get('inventory-read-button').onclick();h.get('#inventory-charges').onclick();h.get('#charges-unit').value='0';}
 await h.api.boot();await open();h.get('#charges-operation').value='set';h.get('#charges-amount').value='';await h.get('#charges-form').onsubmit({preventDefault(){}});assert.equal(calls.length,0);
 h.get('#charges-amount').value='0';await h.get('#charges-form').onsubmit({preventDefault(){}});assert.equal(calls[0].amount,0);
 await open();h.get('#charges-operation').value='unknown';h.get('#charges-operation').onchange();assert.equal(h.get('#charges-amount').disabled,true);await h.get('#charges-form').onsubmit({preventDefault(){}});assert.equal(calls[1].amount,null);
 await open();current=payload(3,'other');await h.api.boot();await h.get('#charges-form').onsubmit({preventDefault(){}});assert.equal(calls.length,2);assert.match(h.messages.at(-1),/Игра изменилась/);assert.equal(h.messageOptions.at(-1).error,true);assert.equal(h.messageOptions.at(-1).persistent,true);
});

test('saving Quick Access charges leaves the editor closed and skips the Inventory view',async()=>{
 const item={catalogId:'test:wand',quantity:1,chargeCounts:[3],entry:{name:{ru:'Wand',en:'Wand'},item:{charges:{max:7,recharge:'Dawn'}}}};
 let current=payload(0);
 const calls=[];
 const h=harness(memory(),memory(),async(url,options)=>{
  if(url==='/api/workspace')return response(current);
  calls.push([url,options.method]);
  if(url==='/api/inventory')return response({...current,entries:[item]});
  assert.equal(JSON.parse(options.body).amount,2);
  current=payload(current.revision+1);
  return response(current);
 });
 await h.api.boot();
 h.setPage('play');
 const submit=async fromQuickAccess=>{
  h.api.editCharges(item,{fromQuickAccess});
  h.get('#charges-unit').value='0';
  h.get('#charges-operation').value='set';
  h.get('#charges-amount').value='2';
  await h.get('#charges-form').onsubmit({preventDefault(){}});
 };
 await submit(true);
 assert.deepEqual(calls,[['/api/inventory/charges','POST']]);
 assert.equal(h.dialog(),'');
 await submit(false);
 assert.deepEqual(calls.slice(1),[['/api/inventory/charges','POST'],['/api/inventory',undefined]]);
 assert.match(h.dialog(),/id="inventory-view"/);
});

test('a charge draft belongs to the dialog and route that opened it',async()=>{
 const item={catalogId:'test:wand',quantity:1,chargeCounts:[3],entry:{name:{ru:'Wand',en:'Wand'},item:{charges:{max:7,recharge:'Dawn'}}}};
 const writes=[];
 const h=harness(memory(),memory(),async(url,options)=>{
  if(options.method)writes.push({url,body:JSON.parse(options.body)});
  return response(payload(writes.length));
 });
 const event={preventDefault(){}};
 await h.api.boot();
 h.setPage('play');
 h.setRouteVersion(0);
 h.api.editCharges(item,{fromQuickAccess:true});
 const initial=h.get('#charges-form').onsubmit;
 h.get('#charges-unit').value='0';
 h.get('#charges-operation').value='set';
 h.get('#charges-amount').value='2';

 h.setPage('hero');
 h.setRouteVersion(1);
 await initial(event);
 h.setPage('play');
 h.setRouteVersion(2);
 await initial(event);
 assert.equal(writes.length,0);

 h.api.editCharges(item,{fromQuickAccess:true});
 assert.match(h.dialog(),/id="charges-form"[^>]*data-close-on-route-change/);
 const current=h.get('#charges-form').onsubmit;
 h.get('#charges-amount').value='1';
 await current(event);
 await current(event);
 assert.equal(h.dialog(),'');
 assert.equal(writes.length,1);
 assert.equal(writes[0].url,'/api/inventory/charges');
 assert.equal(writes[0].body.expectedRevision,0);
 assert.equal(writes[0].body.amount,1);
});

test('a late charge save from Inventory never replaces a newer dialog',async()=>{
 const item={catalogId:'test:wand',quantity:1,chargeCounts:[3],entry:{name:{ru:'Wand',en:'Wand'},item:{charges:{max:7,recharge:'Dawn'}}}};
 const write=Promise.withResolvers(), requests=[];
 const h=harness(memory(),memory(),async(url,options)=>{
  if(url==='/api/workspace')return response(payload(0));
  requests.push([url,options.method]);
  if(options.method==='POST')return write.promise;
  return response({...payload(1),entries:[item]});
 });
 await h.api.boot();
 h.setPage('inventory');
 h.setRouteVersion(0);
 h.api.editCharges(item);
 h.get('#charges-unit').value='0';
 h.get('#charges-operation').value='set';
 h.get('#charges-amount').value='2';
 const submitted=h.get('#charges-form').onsubmit({preventDefault(){}});
 await tick();
 h.setPage('play');
 h.setRouteVersion(1);
 h.api.settings();
 const nextDialog=h.dialog();
 assert.ok(nextDialog);
 write.resolve(response(payload(1)));
 await submitted;
 assert.equal(h.dialog(),nextDialog);
 assert.deepEqual(requests,[['/api/inventory/charges','POST']]);
 assert.equal(JSON.parse(h.api.snapshotKey()).revision,1);
});

test('private server responses label storage honestly without changing local defaults',async()=>{
 const h=harness(memory(),memory(),async()=>({...response(payload(0)),headers:{get:()=> 'private-server'}}));
 await h.api.boot();h.api.paint();assert.match(h.get('session-menu-content').innerHTML,/Сохранено на сервере/);assert.match(h.get('app-mode').textContent,/Закрытый сервер/);
 h.api.settings();assert.match(h.dialog(),/Прогресс хранится на сервере/);assert.match(h.dialog(),/Вход общий/);
});


test('event form draft restores raw text after reload, remains local and is isolated by session and window', async () => {
  const local = memory(), session = memory(); let current = payload(0), writes = 0;
  const transport = async (url, options) => { if (options.method) writes++; return response(current); };
  const first = harness(local, session, transport); await first.api.boot(); first.api.newProposal();
  for (const [field,value] of Object.entries({ source: '<script>private story</script>', speaker: 'Мастер', minute: '36', title: 'Мост', target: 'journal' })) first.get('#proposal-'+field).value = value;
  first.get('#proposal-form').oninput();
  assert.equal(writes,0); assert.match(first.get('#proposal-draft-status').textContent,/сохранён в этом браузере/);
  const reloaded = harness(local, session, transport); await reloaded.api.boot(); reloaded.api.newProposal();
  assert.equal(reloaded.get('#proposal-source').value,'<script>private story</script>');
  assert.equal(reloaded.get('#proposal-minute').value,'36'); assert.match(reloaded.get('#proposal-draft-status').textContent,/Восстановлен/);
  assert.doesNotMatch(reloaded.dialog(),/<script>private story/);
  const other = harness(local, memory(), transport); await other.api.boot(); other.api.newProposal(); assert.equal(other.get('#proposal-source').value,'');
  current = { ...payload(1), context: { ...payload(1).context, sessionId: 'new-session' } };
  const nextSession = harness(local, session, transport); await nextSession.api.boot(); nextSession.api.newProposal(); assert.equal(nextSession.get('#proposal-source').value,'');
  nextSession.api.settings(); nextSession.get('#saved-drafts').onclick(); assert.match(nextSession.dialog(),/Текст события/);
  assert.equal(writes,0);
});

test('event draft survives failed submission and clears only after a confirmed retry without sending local metadata', async () => {
  const local = memory(), session = memory(), calls = []; let failed = true;
  const transport = async (url, options) => {
    if (!options.method) return response(payload(0));
    calls.push(JSON.parse(options.body)); if (failed) throw new Error('lost response');
    return response(payload(1));
  };
  const h = harness(local,session,transport); await h.api.boot(); h.api.newProposal();
  for (const [field,value] of Object.entries({ source: 'Мастер рассказал о мосте.', speaker: '', minute: '1', title: 'Мост', target: 'journal' })) h.get('#proposal-'+field).value=value;
  h.get('#proposal-form').oninput(); const draftKey=[...local.values.keys()].find(key=>key.startsWith('skaz-proposal-form-v1:'));
  await h.get('#proposal-form').onsubmit({preventDefault(){}});
  assert.ok(local.getItem(draftKey)); assert.equal(calls[0].formDraftKey,undefined);
  const restored=harness(local,session,transport); await restored.api.boot(); failed=false; await restored.click('sync-retry');
  assert.deepEqual(calls[1],calls[0]); assert.equal(local.getItem(draftKey),null);
});

test('event draft storage failure is visible and never reports a server save', async () => {
  const local=memory();local.setItem=()=>{throw new Error('quota');};
  const h=harness(local,memory(),async()=>response(payload(0)));await h.api.boot();h.api.newProposal();
  h.get('#proposal-source').value='Не потерять';h.get('#proposal-form').oninput();
  assert.match(h.get('#proposal-draft-status').textContent,/Черновик не сохранён/);
  assert.equal(h.get('#proposal-source').value,'Не потерять'); assert.equal(h.api.editable(),true);
});

test('individual drafts never replay another user or legacy shared queue',async()=>{
 const local=memory(),session=memory(),calls=[];let offline=true;
 const account=id=>({userId:id,prefix:kind=>'skaz-user-v1:'+id+':'+(kind==='pending'?'pending:':'proposal-form:')});
 const transport=async(url,options)=>{calls.push(options);if(offline&&options.method)throw new Error('offline');return response({...payload(0),permissions:permissionFixture('owner')});};
 const alice=harness(local,session,transport,undefined,account('alice-user'));await alice.api.boot();await assert.rejects(alice.api.commit(seed,'Alice draft'));
 assert.equal([...local.values.keys()].filter(k=>k.startsWith('skaz-user-v1:alice-user:pending:')).length,1);
 local.setItem('skaz-pending-v1:'+session.getItem('skaz-tab-id'),JSON.stringify({mutationId:randomUUID(),expectedRevision:0,state:seed,label:'Legacy'}));
 const bob=harness(local,session,transport,undefined,account('other-user'));await bob.api.boot();offline=false;await bob.click('sync-retry');
 assert.equal(calls.filter(c=>c.method).length,1);
 const again=harness(local,session,transport,undefined,account('alice-user'));await again.api.boot();await again.click('sync-retry');assert.equal(calls.filter(c=>c.method).length,2);
 assert.equal([...local.values.keys()].filter(k=>k.includes(':pending:')).length,0);
});

test('individual event forms restore only their owner and draft listing excludes other users',async()=>{
 const local=memory(),session=memory(),transport=async()=>response({...payload(0),permissions:permissionFixture('owner')});
 const account=id=>({userId:id,prefix:kind=>'skaz-user-v1:'+id+':'+(kind==='pending'?'pending:':'proposal-form:')});
 const alice=harness(local,session,transport,undefined,account('alice-user'));await alice.api.boot();alice.api.newProposal();alice.get('#proposal-source').value='Private Alice event';alice.get('#proposal-target').value='journal';alice.get('#proposal-form').oninput();
 const bob=harness(local,session,transport,undefined,account('other-user'));await bob.api.boot();bob.api.newProposal();assert.equal(bob.get('#proposal-source').value,'');
 bob.api.settings();bob.get('#saved-drafts').onclick();assert.match(bob.dialog(),/Несохранённых черновиков нет/);assert.ok(!bob.dialog().includes('data-draft-index='));
 const restored=harness(local,session,transport,undefined,account('alice-user'));await restored.api.boot();restored.api.newProposal();assert.equal(restored.get('#proposal-source').value,'Private Alice event');
});

function permissionFixture(role='player',write=true){return {mode:'individual',role,character:write,shared:write&&role!=='player',manageCampaign:write&&role!=='player',catalog:false,newCampaign:write,select:write,import:write,history:write,export:true,members:write&&role==='owner'};}

test('role metadata governs shared forms, catalog administration and read-only personal writes',async()=>{
 let current={...payload(0),permissions:permissionFixture('player')},writes=0;
 const h=harness(memory(),memory(),async(url,options)=>{if(options.method)writes++;return response(current);});await h.api.boot();
 assert.equal(h.api.can('character'),true);assert.equal(h.api.can('shared'),false);assert.equal(h.api.can('catalog'),false);
 h.api.editQuest();assert.match(h.messages.at(-1),/мастеру/);h.api.editPlace();assert.match(h.messages.at(-1),/мастеру/);assert.equal(writes,0);
 h.api.newProposal();assert.match(h.dialog(),/value="journal" disabled/);assert.match(h.dialog(),/value="personal-note" selected/);
 current={...payload(0),permissions:permissionFixture('gm',false)};await h.api.boot();assert.equal(h.api.editable(),false);await assert.rejects(h.api.commit(seed,'denied'));assert.equal(writes,0);
 current={...payload(0),permissions:permissionFixture('gm')};await h.api.boot();assert.equal(h.api.can('shared'),true);assert.equal(h.api.can('catalog'),false);
});

test('role change at the same revision makes the tab stale until explicit refresh',async()=>{
 let current={...payload(0),permissions:permissionFixture('owner')};const h=harness(memory(),memory(),async()=>response(current));await h.api.boot();
 current={...payload(0),permissions:permissionFixture('player')};await h.click('sync-check');assert.equal(h.api.editable(),false);
 await h.api.boot();assert.equal(h.api.can('shared'),false);assert.equal(h.api.editable(),true);
});

test('authenticated page fails closed when its response lacks valid permission metadata',async()=>{
 const account={userId:'alice-user',prefix:k=>'private:'+k+':'},h=harness(memory(),memory(),async()=>response(payload(0)),undefined,account);
 await h.api.boot();assert.equal(h.api.editable(),false);await assert.rejects(h.api.commit(seed,'Denied'));
});

test('permission rejection preserves the downloadable draft but cannot silently retry after reload',async()=>{
 const local=memory(),session=memory();let writes=0;
 const transport=async(url,options)=>{if(options.method){writes++;return {ok:false,status:403,json:async()=>({error:'Rights changed'})};}return response({...payload(0),permissions:permissionFixture('owner')});};
 const h=harness(local,session,transport);await h.api.boot();await assert.rejects(h.api.commit(seed,'Denied draft'));assert.equal(writes,1);
 const again=harness(local,session,transport);await again.api.boot();await again.click('sync-retry');assert.equal(writes,1);assert.equal(again.api.editable(),false);assert.equal([...local.values.values()].some(value=>value.includes('permissionDenied')),true);
});

test('saved-state display remains hidden on initial failure and opens after a successful load',async()=>{
 let available=false;const h=harness(memory(),memory(),async()=>{if(!available)throw new Error('offline');return response(payload(0));});
 assert.equal(h.api.readyToDisplay(),false);await h.api.boot();assert.equal(h.api.readyToDisplay(),false);
 available=true;await h.api.boot();assert.equal(h.api.readyToDisplay(),true);assert.equal(h.api.editable(),true);
});

test('membership storage requests pin the active window and reject foreign-campaign responses',async()=>{
 let roster={campaignId:'first'},writes=0;const calls=[];
 const h=harness(memory(),memory(),async(url,options)=>{calls.push({url,options});if(url==='/api/workspace')return response({...payload(0),permissions:permissionFixture('owner')});if(options.method)writes++;return response(roster);});await h.api.boot();
 assert.equal((await h.api.membersData()).campaignId,'first');assert.ok(calls.at(-1).options.headers['X-Skaz-View']);
 await assert.rejects(h.api.changeMembers({campaignId:'second'}));assert.equal(writes,0);
 await h.api.changeMembers({campaignId:'first'});assert.equal(calls.at(-1).options.headers['X-Skaz-Client'],'local-v1');assert.equal(writes,1);
 roster={campaignId:'second'};await assert.rejects(h.api.membersData(),/другая кампания/);
 const player=harness(memory(),memory(),async()=>response({...payload(0),permissions:permissionFixture('player')}));await player.api.boot();await assert.rejects(player.api.membersData());await assert.rejects(player.api.changeMembers({campaignId:'first'}));
 const shared=harness(memory(),memory(),async()=>response(payload(0)));await shared.api.boot();assert.equal(shared.api.can('members'),false);await assert.rejects(shared.api.membersData());
});

test('quest draft restores raw fields, incomplete steps and stable entity IDs without a server write',async()=>{
 const local=memory(),session=memory(),calls=[];const transport=async(url,options)=>{calls.push(options);return response(payload(0));};
 const h=harness(local,session,transport);await h.api.boot();h.api.editQuest();h.get('#quest-title').value='  <Map>  ';h.get('#quest-description').value='Private lead';h.get('#quest-status').value='active';h.get('#add-quest-step').onclick();h.get('#quest-step-0').value='';h.get('#quest-done-0').checked=false;h.get('#quest-form').oninput();
 const [key,raw]=[...local.values.entries()].find(([key])=>key.startsWith('skaz-entity-form-v1:')),draft=JSON.parse(raw);assert.equal(draft.values.title,'  <Map>  ');assert.equal(draft.values.steps.length,1);assert.equal(draft.values.steps[0].title,'');assert.equal(draft.creating,true);
 const reloaded=harness(local,session,transport);await reloaded.api.boot();reloaded.api.editQuest();assert.equal(reloaded.get('#quest-title').value,'  <Map>  ');assert.equal(reloaded.get('#quest-description').value,'Private lead');assert.match(reloaded.get('#quest-steps').innerHTML,/quest-step-0/);assert.match(reloaded.get('#quest-draft-status').textContent,/Восстановлен/);
 reloaded.get('#quest-step-0').value='Ask keeper';reloaded.get('#quest-done-0').checked=true;reloaded.get('#quest-form').oninput();assert.equal(JSON.parse(local.getItem(key)).entityId,draft.entityId);assert.equal(JSON.parse(local.getItem(key)).values.steps[0].id,draft.values.steps[0].id);assert.ok(calls.every(c=>!c.method));
});
test('place draft preserves zero position and visit status; newer versions and another campaign never adopt it',async()=>{
 const local=memory(),session=memory();let current=payload(0);const transport=async()=>response(current),h=harness(local,session,transport);await h.api.boot();h.api.editPlace();
 h.get('#place-title').value='Hidden bay';h.get('#place-description').value='<b>Known route</b>';h.get('#place-x').value='0';h.get('#place-y').value='100';h.get('#place-visited').checked=true;h.get('#place-form').oninput();
 const reloaded=harness(local,session,transport);await reloaded.api.boot();reloaded.api.editPlace();assert.equal(reloaded.get('#place-x').value,'0');assert.equal(reloaded.get('#place-y').value,'100');assert.equal(reloaded.get('#place-visited').checked,true);assert.equal(reloaded.get('#place-description').value,'<b>Known route</b>');assert.equal(reloaded.get('#place-preview').style.left,'0%');
 current=payload(1);const newer=harness(local,session,transport);await newer.api.boot();newer.api.editPlace();assert.notEqual(newer.get('#place-title').value,'Hidden bay');newer.api.settings();newer.get('#saved-drafts').onclick();assert.match(newer.dialog(),/Hidden bay/);assert.match(newer.dialog(),/версия 0/);
 current=payload(0,'other');const other=harness(local,session,transport);await other.api.boot();other.api.editPlace();assert.notEqual(other.get('#place-title').value,'Hidden bay');
});
test('failed entity submission retains its form draft and the exact retry removes it only after acknowledgement',async()=>{
 const local=memory(),session=memory(),calls=[];const h=harness(local,session,async(url,options)=>{if(url==='/api/workspace')return response(payload(0));calls.push(options);throw new Error('offline');});await h.api.boot();h.api.editPlace();
 for(const [field,value]of Object.entries({title:'Harbor',description:'Keeper',x:'20',y:'30'}))h.get('#place-'+field).value=value;h.get('#place-form').oninput();const key=[...local.values.keys()].find(k=>k.startsWith('skaz-entity-form-v1:')),entityId=JSON.parse(local.getItem(key)).entityId;
 await h.get('#place-form').onsubmit({preventDefault(){}});assert.ok(local.getItem(key));const original=JSON.parse(calls[0].body);assert.equal(original.placeId,entityId);assert.equal(original.formDraftKey,undefined);
 const next=harness(local,session,async(url,options)=>{if(options.method)calls.push(options);return response(payload(1));});await next.api.boot();await next.click('sync-retry');assert.equal(calls[0].body,calls[1].body);assert.equal(local.getItem(key),null);
});
test('entity form drafts belong to one identity, tab, hero and session, including downloadable lists',async()=>{
 const local=memory(),session=memory(),account=id=>({userId:id,prefix:kind=>'skaz-user-v1:'+id+':'+kind+':'});let current={...payload(0),permissions:permissionFixture('owner')};const transport=async()=>response(current);
 const h=harness(local,session,transport,undefined,account('alice-user'));await h.api.boot();h.api.editQuest();h.get('#quest-title').value='Alice secret';h.get('#quest-description').value='';h.get('#quest-status').value='active';h.get('#quest-form').oninput();
 for(const [storage,user]of [[memory(),'alice-user'],[session,'other-user']]){const next=harness(local,storage,transport,undefined,account(user));await next.api.boot();next.api.editQuest();assert.notEqual(next.get('#quest-title').value,'Alice secret');if(user==='other-user'){next.api.settings();next.get('#saved-drafts').onclick();assert.ok(!next.dialog().includes('Alice secret'));}}
 current={...current,context:{...payload(0).context,characterId:'other-hero'}};const hero=harness(local,session,transport,undefined,account('alice-user'));await hero.api.boot();hero.api.editQuest();assert.notEqual(hero.get('#quest-title').value,'Alice secret');
 current={...current,context:{...payload(0).context,sessionId:'other-session'}};const another=harness(local,session,transport,undefined,account('alice-user'));await another.api.boot();another.api.editQuest();assert.notEqual(another.get('#quest-title').value,'Alice secret');
});
test('entity draft storage errors remain visible and malformed records cannot restore fields or IDs',async()=>{
 const local=memory(),session=memory(),transport=async()=>response(payload(0)),h=harness(local,session,transport);await h.api.boot();h.api.editQuest();h.get('#quest-title').value='Keep text';h.get('#quest-description').value='';h.get('#quest-status').value='active';h.get('#quest-form').oninput();const key=[...local.values.keys()].find(k=>k.startsWith('skaz-entity-form-v1:')),saved=JSON.parse(local.getItem(key));
 for(const mutate of [d=>d.entityId='../bad',d=>d.context.campaignId='other',d=>d.values.steps=[{id:'bad',title:'x',done:false}],d=>d.values.description='x'.repeat(12001)]){const invalid=structuredClone(saved);mutate(invalid);local.setItem(key,JSON.stringify(invalid));const next=harness(local,session,transport);await next.api.boot();next.api.editQuest();assert.notEqual(next.get('#quest-title').value,'Keep text');assert.match(next.get('#quest-draft-status').textContent,/не подставлен/);}
 local.setItem=()=>{throw new Error('full');};h.get('#quest-form').oninput();assert.equal(h.get('#quest-title').value,'Keep text');assert.match(h.get('#quest-draft-status').textContent,/не сохранён/);
});
test('stale entity form input cannot overwrite the original draft after a game switch',async()=>{
 const local=memory(),session=memory();let current=payload(0);const h=harness(local,session,async()=>response(current));await h.api.boot();h.api.editQuest();h.get('#quest-title').value='Original';h.get('#quest-description').value='';h.get('#quest-status').value='active';h.get('#quest-form').oninput();const before=[...local.values.values()];current=payload(1,'another');await h.api.boot();h.get('#quest-title').value='Wrong game';h.get('#quest-form').oninput();assert.deepEqual([...local.values.values()],before);
});

test('a successful HTTP status with invalid acknowledgement never removes entity text or its pending command',async()=>{
 for(const invalid of [{}, {...payload(1),permissions:{mode:'individual'}}]){
  const local=memory(),session=memory(),h=harness(local,session,async(url,options)=>response(options.method?invalid:payload(0)));await h.api.boot();h.api.editPlace();
  for(const [field,value]of Object.entries({title:'Keep me',description:'Important',x:'0',y:'50'}))h.get('#place-'+field).value=value;h.get('#place-form').oninput();const key=[...local.values.keys()].find(k=>k.startsWith('skaz-entity-form-v1:'));
  await h.get('#place-form').onsubmit({preventDefault(){}});assert.ok(local.getItem(key));assert.equal(h.api.editable(),false);assert.ok([...local.values.keys()].some(k=>k.startsWith('skaz-pending-v1:')));
 }
});

test('draft save status does not repeatedly announce identical text while typing',async()=>{
 const h=harness(memory(),memory(),async()=>response(payload(0)));await h.api.boot();h.api.editPlace();for(const [field,value]of Object.entries({title:'One',description:'Known',x:'0',y:'50'}))h.get('#place-'+field).value=value;
 let text='',announcements=0;Object.defineProperty(h.get('#place-draft-status'),'textContent',{get:()=>text,set:value=>{text=value;announcements++;}});
 h.get('#place-form').oninput();h.get('#place-title').value='Two';h.get('#place-form').oninput();assert.equal(announcements,1);assert.match(text,/сохранён/);
});

function resourceValues(h,overrides={}){
 const values={hp:'28',maxHp:'38',gold:'124',inspiration:'3',slot1:'3',slot2:'2',slot3:'1',reason:'',...overrides};
 for(const [key,value]of Object.entries(values))h.get('#resource-'+key).value=value;
}
test('resource correction previews exact balances and sends one personal update only after confirmation',async()=>{
 const writes=[];const h=harness(memory(),memory(),async(url,options)=>{
  if(options.method){const command=JSON.parse(options.body);writes.push(command);return response({...payload(1),state:command.state,permissions:permissionFixture('player')});}
  return response({...payload(0),permissions:permissionFixture('player')});
 });await h.api.boot();h.click('edit-resources');resourceValues(h,{hp:'0',maxHp:'40',gold:'0',inspiration:'0',slot1:'0',slot2:'0',slot3:'0',reason:'После расчёта'});
 h.get('#resource-form').onsubmit({preventDefault(){}});assert.equal(writes.length,0);assert.equal(h.state().gold,124);assert.match(h.dialog(),/headers="review-name-gold review-current">124<\/td><td role="cell" headers="review-name-gold review-next">0<\/td>/);
 h.get('#resource-back').onclick();assert.match(h.dialog(),/value="40"/);assert.match(h.dialog(),/После расчёта/);
 resourceValues(h,{hp:'0',maxHp:'40',gold:'0',inspiration:'0',slot1:'0',slot2:'0',slot3:'0',reason:'После расчёта'});h.get('#resource-form').onsubmit({preventDefault(){}});
 const confirm=h.get('#resource-confirm').onclick;await Promise.all([confirm(),confirm()]);assert.equal(writes.length,1);
 const saved=writes[0].state;assert.equal(saved.hp,0);assert.equal(saved.maxHp,40);assert.equal(saved.gold,0);assert.equal(saved.inspiration,0);assert.deepEqual(saved.slots,{'1':0,'2':0,'3':0});
 for(const key of Object.keys(seed).filter(k=>!['hp','maxHp','gold','inspiration','slots'].includes(k)))assert.deepEqual(saved[key],seed[key],key+' stays unchanged');
 assert.match(writes[0].label,/После расчёта/);assert.equal(h.state().gold,0);
});
test('wallet review cancellation restores the manual draft and focuses the check button without a write',async()=>{
 const writes=[];
 const local=memory();
 const h=harness(local,memory(),async(url,options)=>{
  if(options.method){
   const command=JSON.parse(options.body);
   writes.push(command);
   return response({...payload(1),state:command.state});
  }
  return response(payload(0));
 });
 h.installPlayPresentation();
 await h.api.boot();
 await h.click('workspace-wallet');
 const form=h.get('#resource-form');
 const content=h.get('#dialog-content');
 const focusCalls=[];
 h.get('#resource-check').focus=()=>focusCalls.push('focus');
 h.get('#resource-check').scrollIntoView=()=>focusCalls.push('scroll');
 resourceValues(h,{gold:'0',reason:'Пересчёт'});
 content.scrollTop=151;
 const submit=()=>form.onsubmit({preventDefault(){}});
 const verifyForm=()=>{
  assert.match(h.dialog(),/id="resource-form"/);
  assert.equal(h.get('#resource-gold').value,'0');
  assert.equal(h.get('#resource-reason').value,'Пересчёт');
  assert.equal(content.scrollTop,151);
  assert.equal(writes.length,0);
 };
 submit();
 assert.match(h.dialog(),/Проверить остаток золота/);
 content.scrollTop=0;
 assert.equal(h.cancelDialog(),true);
 verifyForm();
 submit();
 content.scrollTop=0;
 assert.equal(h.get('#resource-back').onclick(),true);
 verifyForm();
 assert.deepEqual(focusCalls,['focus','scroll','focus','scroll']);
 submit();
 await h.get('#resource-confirm').onclick();
 assert.equal(writes.length,1);
 assert.equal(writes[0].state.gold,0);
 assert.equal(writes[0].state.hp,seed.hp);
 assert.match(writes[0].label,/Пересчёт/);
});
test('resource form rejects invalid numbers, excessive limits, implicit HP clamping and no-op writes',async()=>{
 let writes=0;const h=harness(memory(),memory(),async(url,options)=>{if(options.method)writes++;return response(payload(0));});await h.api.boot();h.click('edit-resources');
 for(const changes of [{hp:''},{hp:'-1'},{hp:'1.5'},{gold:'1e3'},{gold:'1000000001'},{inspiration:'5'},{slot1:'5'},{slot2:'4'},{slot3:'3'},{maxHp:'0'},{hp:'39'},{reason:'x'.repeat(101)}]){
  resourceValues(h,changes);h.get('#resource-form').onsubmit({preventDefault(){}});assert.match(h.dialog(),/id="resource-form"/);assert.equal(writes,0);
 }
 resourceValues(h);h.get('#resource-form').onsubmit({preventDefault(){}});assert.match(h.messages.at(-1),/уже имеют/);assert.equal(writes,0);
});
test('resource review cannot write after revision, context or permission changes',async()=>{
 for(const next of [payload(1),payload(0,'other'),{...payload(0),permissions:permissionFixture('player',false)}]){
  let current=payload(0),writes=0;const h=harness(memory(),memory(),async(url,options)=>{if(options.method)writes++;return response(current);});await h.api.boot();h.click('edit-resources');resourceValues(h,{gold:'1'});h.get('#resource-form').onsubmit({preventDefault(){}});const confirm=h.get('#resource-confirm').onclick;
  current=next;await h.api.boot();await confirm();assert.equal(writes,0);assert.match(h.messages.at(-1),/права изменились/);
 }
 const denied=harness(memory(),memory(),async()=>response({...payload(0),permissions:permissionFixture('player',false)}));await denied.api.boot();denied.click('edit-resources');assert.equal(denied.dialog(),'');
});
test('failed resource correction leaves current balances and retries the exact durable command',async()=>{
 const local=memory(),session=memory(),calls=[];const h=harness(local,session,async(url,options)=>{if(options.method){calls.push(options.body);throw new Error('offline');}return response(payload(0));});await h.api.boot();h.click('edit-resources');resourceValues(h,{gold:'5'});h.get('#resource-form').onsubmit({preventDefault(){}});await h.get('#resource-confirm').onclick();assert.equal(h.state().gold,124);assert.equal(h.api.editable(),false);
 const reload=harness(local,session,async(url,options)=>{if(options.method){calls.push(options.body);return response({...payload(1),state:JSON.parse(options.body).state});}return response(payload(0));});await reload.api.boot();await reload.click('sync-retry');assert.equal(calls.length,2);assert.equal(calls[0],calls[1]);assert.equal(reload.state().gold,5);assert.equal(reload.api.editable(),true);
});

const manualStats=()=>({abilities:{str:1,dex:30,con:13,int:9,wis:10,cha:20},armorClass:0,initiative:-3,speed:0});
function statsValues(h,overrides={}){for(const [key,value]of Object.entries({str:'1',dex:'30',con:'13',int:'9',wis:'10',cha:'20',armorClass:'0',initiative:'-3',speed:'0',...overrides}))h.get('#stats-'+key).value=value;}
test('manual stats form sends one typed operation with zero and negative values and adopts acknowledged stats',async()=>{
 const calls=[];let resolve;const h=harness(memory(),memory(),async(url,options)=>{if(options.method){calls.push({url,body:JSON.parse(options.body)});return new Promise(r=>resolve=r);}return response(payload(0));});await h.api.boot();h.click('edit-stats');statsValues(h);
 const form=h.get('#stats-form').onsubmit,first=form({preventDefault(){}});await form({preventDefault(){}});assert.equal(calls.length,1);assert.equal(calls[0].url,'/api/character-stats');assert.equal(calls[0].body.operation,undefined);assert.deepEqual(calls[0].body.stats,manualStats());assert.equal(h.api.manualStats(),false);
 resolve(response({...payload(1),characterStats:manualStats()}));await first;assert.deepEqual(JSON.parse(JSON.stringify(h.api.stats())),manualStats());assert.equal(h.api.manualStats(),true);assert.deepEqual(h.state(),{...seed,theme:'polar'});
});
test('manual stats rejects invalid input, denies stale or read-only forms and requires a complete acknowledgement',async()=>{
 let current=payload(0),writes=0;const local=memory(),session=memory(),h=harness(local,session,async(url,options)=>{if(options.method){writes++;return response(payload(1));}return response(current);});await h.api.boot();h.click('edit-stats');
 for(const value of ['','0','9007199254740992','1.5','1e1']){statsValues(h,{str:value});await h.get('#stats-form').onsubmit({preventDefault(){}});assert.equal(writes,0);}
 statsValues(h);current=payload(1,'other');await h.api.boot();await h.get('#stats-form').onsubmit({preventDefault(){}});assert.equal(writes,0);
 h.click('edit-stats');statsValues(h);await h.get('#stats-form').onsubmit({preventDefault(){}});assert.equal(writes,1);assert.equal(h.api.editable(),false);assert.ok([...local.values.keys()].some(k=>k.startsWith('skaz-pending-v1:')));
 const denied=harness(memory(),memory(),async()=>response({...payload(0),permissions:permissionFixture('player',false)}));await denied.api.boot();denied.click('edit-stats');assert.equal(denied.dialog(),'');
});
test('manual stats exact command survives response loss and reset requires explicit confirmation',async()=>{
 const local=memory(),session=memory(),calls=[];const h=harness(local,session,async(url,options)=>{if(options.method){calls.push(options.body);throw new Error('lost');}return response(payload(0));});await h.api.boot();h.click('edit-stats');statsValues(h);await h.get('#stats-form').onsubmit({preventDefault(){}});
 let current={...payload(1),characterStats:manualStats()};const reload=harness(local,session,async(url,options)=>{if(options.method){calls.push(options.body);if(JSON.parse(options.body).stats===null)current={...payload(2),characterStats:null};}return response(current);});await reload.api.boot();await reload.click('sync-retry');assert.equal(calls[0],calls[1]);assert.equal(reload.api.manualStats(),true);
 reload.click('edit-stats');reload.get('#stats-template').onclick();assert.match(reload.dialog(),/Подтвердить возврат/);assert.equal(calls.length,2);await reload.get('#stats-reset-confirm').onclick();assert.equal(JSON.parse(calls[2]).stats,null);assert.equal(reload.api.manualStats(),false);
});

test('v8 preview lists manual values and refuses missing stats; v1 export and demo reset cannot hide them',async()=>{
 let writes=0;const h=harness(memory(),memory(),async(url,options)=>{if(options.method)writes++;return response({...payload(0),characterStats:manualStats()});});await h.api.boot();h.api.settings();h.get('#export-state').onclick();assert.match(h.messages.at(-1),/v9/);h.get('#reset-workspace').onclick();assert.match(h.messages.at(-1),/шаблона/);
 const file={app:'skaz-active',schemaVersion:8,ruleset:'5e-2014',scope:'active-game',state:seed,inventory:[],catalog:{entries:[]},spellbook:[],quests:[],places:[],proposals:[],characterStats:manualStats()};
 await h.get('#import-state').onchange({target:{files:[{size:1000,text:async()=>JSON.stringify(file)}]}});assert.match(h.dialog(),/СИЛ 1 · ЛОВ 30/);assert.match(h.dialog(),/Инициатива -3/);assert.equal(writes,0);
 delete file.characterStats;h.api.settings();await h.get('#import-state').onchange({target:{files:[{size:1000,text:async()=>JSON.stringify(file)}]}});assert.match(h.messages.at(-1),/отсутствуют характеристики/);assert.equal(writes,0);
});

test('old revision or malformed stats cannot acknowledge a manual operation or lose its queue',async()=>{
 for(const ack of [{...payload(0),characterStats:manualStats()},{...payload(1),characterStats:{...manualStats(),speed:-1}}]){
  const local=memory(),h=harness(local,memory(),async(url,options)=>response(options.method?ack:payload(0)));await h.api.boot();h.click('edit-stats');statsValues(h);await h.get('#stats-form').onsubmit({preventDefault(){}});assert.equal(h.api.manualStats(),false);assert.equal(h.api.editable(),false);assert.ok([...local.values.keys()].some(k=>k.startsWith('skaz-pending-v1:')));
 }
});

const ownSheet=()=>({ruleset:'5e-2014',ancestry:'Человек',className:'Воин',subclass:'',level:1,counters:[{id:'counter-second-wind',name:'Второе дыхание',current:0,max:1}]});
test('a confirmed advancement updates the active sheet without reading again or rolling back its revision',async()=>{
 const initial={...payload(10),characterSheet:ownSheet()},calls=[];
 const h=harness(memory(),memory(),async(url,options)=>{
  calls.push({url,method:options.method});
  if(options.method)throw Error('offline draft');
  return response(initial);
 });
 h.advancementEnabled();
 await h.api.boot();
 const saved={...initial,revision:11,state:{...initial.state,maxHp:initial.state.maxHp+8},characterSheet:{...initial.characterSheet,level:2}};
 for(const field of ['campaignId','characterId','sessionId']){
  assert.equal(h.api.acceptAdvancement({...saved,context:{...saved.context,[field]:'other'}}),false);
 }
 assert.equal(h.api.sheet().level,1);
 assert.equal(h.api.acceptAdvancement(saved),true);
 assert.equal(h.api.sheet().level,2);
 assert.equal(h.state().maxHp,saved.state.maxHp);
 assert.equal(h.api.acceptAdvancement(initial),true);
 assert.equal(h.api.sheet().level,2);
 assert.deepEqual(calls,[{url:'/api/workspace',method:undefined}]);
 await assert.rejects(h.api.commit(saved.state,'Synthetic offline draft'));
 assert.equal(h.api.acceptAdvancement({...saved,revision:12}),false);
 assert.equal(h.api.pendingCount(),1);
});
test('only an adjacent level passes previous stats to the draft without remounting other screens',async()=>{
 for(const page of ['hero','spells']){
  for(const [revision,level,replayed,expected] of [[11,2,false,true],[11,2,true,true],[11,1,false,false],[12,2,true,false],[11,3,false,false]]){
   const initial={...payload(10),characterSheet:ownSheet(),characterStats:manualStats()};
   const h=harness(memory(),memory(),async()=>response(initial));
   h.advancementEnabled();
   h.document.body.dataset.page=page;
   await h.api.boot();
   const old=h.api.stats(),renders=[];
   h.setRender((change,options)=>renders.push([change,options?.levelFrom]));
   const stats=manualStats();
   stats.abilities.int++;
   assert.equal(h.api.acceptAdvancement({...initial,revision,replayed,
    characterSheet:{...initial.characterSheet,level},characterStats:stats}),true);
   assert.deepEqual(renders,[[page==='hero'?undefined:'resources',expected?old:undefined]]);
   assert.equal(h.api.stats().abilities.int,10);
  }
 }
});

test('advancement updates compatible screens in place after confirmation and reconciliation',async()=>{
 for(const page of ['library','play','spells','inventory','hero']){
  const initial={...payload(10),characterSheet:ownSheet()};
  const saved={...initial,revision:11,characterSheet:{...initial.characterSheet,level:2}};
  const fresh={...saved,revision:12};
  let reply=initial;const requests=[];
  const h=harness(memory(),memory(),async url=>{requests.push(url);return response(reply);});
  h.advancementEnabled();
  h.document.body.dataset.page=page;
  await h.api.boot();
  const renders=[];
  h.setRender((change,options)=>renders.push([change,options?.resourceSettled]));
  assert.equal(h.api.acceptAdvancement(saved),true);
  assert.equal(h.api.sheet().level,2);
  reply=fresh;
  await h.api.refreshAfterAdvancement();
  const expected=page==='hero'?[undefined,undefined]:['resources',true];
  assert.deepEqual(renders,[expected,expected],page);
  reply={...payload(13,'second'),characterSheet:ownSheet()};
  await h.api.refreshAfterAdvancement();
  assert.deepEqual(renders.at(-1),[undefined,undefined],page);
  assert.equal(h.api.sheet().level,1);
  const refreshUrl=['play','inventory'].includes(page)?'/api/workspace?include=inventory':'/api/workspace';
  assert.deepEqual(requests,['/api/workspace',refreshUrl,refreshUrl],page);
 }
});
test('only a consecutive new advancement can keep campaign records mounted',async()=>{
 for(const page of ['map','quests','journal']){
  const initial={...payload(10),characterSheet:ownSheet()};
  const saved={...initial,revision:11,characterSheet:{...initial.characterSheet,level:2}};
  let reply=initial;
  const h=harness(memory(),memory(),async()=>response(reply));
  h.advancementEnabled();
  h.document.body.dataset.page=page;
  await h.api.boot();
  const renders=[];
  h.setRender((change,options)=>renders.push([change,options?.resourceSettled]));
  assert.equal(h.api.acceptAdvancement(saved),true);
  assert.deepEqual(renders.at(-1),['resources',true],page);
  assert.equal(h.api.acceptAdvancement({...saved,revision:13}),true);
  assert.deepEqual(renders.at(-1),[undefined,undefined],page);
  assert.equal(h.api.acceptAdvancement({...saved,revision:14,replayed:true}),true);
  assert.deepEqual(renders.at(-1),[undefined,undefined],page);
  reply={...saved,revision:15};
  await h.api.refreshAfterAdvancement();
  assert.deepEqual(renders.at(-1),[undefined,undefined],page);
 }
});
test('inventory read failures after advancement keep only a matching authorized snapshot',async()=>{
 for(const status of [503,401,403,404]){
  const initial={...payload(10),characterSheet:ownSheet()};
  const saved={...initial,revision:11,characterSheet:{...initial.characterSheet,level:2},
    inventory:[{catalogId:inventoryEntry.id,quantity:2,entry:inventoryEntry}]};
  const h=harness(memory(),memory(),async url=>{
   if(url==='/api/workspace')return response(initial);
   assert.equal(url,'/api/inventory');
   return {ok:false,status,json:async()=>({})};
  },undefined,undefined,true);
  h.advancementEnabled();
  h.setPage('inventory');
  h.document.body.dataset.page='inventory';
  await h.api.boot();
  assert.equal(h.api.acceptAdvancement(saved),true);
  await h.api.inventory();
  if(status===503){
   assert.match(h.pageHtml(),/Зелье лечения/);
   assert.match(h.pageHtml(),/2 шт\./);
   assert.doesNotMatch(h.pageHtml(),/id="inventory-undo"/);
  }else{
   assert.match(h.pageHtml(),/Проверь вход и доступ/);
   assert.doesNotMatch(h.pageHtml(),/Зелье лечения/);
  }
 }
});
test('a later connection failure cannot restore inventory after explicitly denied access',async()=>{
 const initial={...payload(10),characterSheet:ownSheet()};
 const entries=[{catalogId:inventoryEntry.id,quantity:2,entry:inventoryEntry}];
 const saved={...initial,revision:11,characterSheet:{...initial.characterSheet,level:2},inventory:entries};
 const reads=[403,503,200,503];
 const h=harness(memory(),memory(),async url=>{
  if(url==='/api/workspace')return response(initial);
  assert.equal(url,'/api/inventory');
  const status=reads.shift();
  return status===200?response({context:saved.context,revision:saved.revision,entries})
   :{ok:false,status,json:async()=>({})};
 },undefined,undefined,true);
 h.advancementEnabled();
 h.setPage('inventory');
 h.document.body.dataset.page='inventory';
 await h.api.boot();
 assert.equal(h.api.acceptAdvancement(saved),true);
 await assert.rejects(h.api.inventoryData(),{status:403});
 assert.equal(h.api.playResourceLists({book:false}),null);
 await h.api.inventory();
 assert.match(h.pageHtml(),/Проверь вход и доступ/);
 assert.doesNotMatch(h.pageHtml(),/Зелье лечения/);
 await h.get('#inventory-retry').onclick();
 assert.match(h.pageHtml(),/Зелье лечения/);
 await h.api.inventory();
 assert.match(h.pageHtml(),/Зелье лечения/);
 assert.deepEqual(reads,[]);
});
test('an inventory response started before a newer denial cannot restore access',async()=>{
 const initial={...payload(10),characterSheet:ownSheet()};
 const late=Promise.withResolvers();
 let reads=0;
 const h=harness(memory(),memory(),async url=>{
  if(url==='/api/workspace')return response(initial);
  assert.equal(url,'/api/inventory');
  return ++reads===1?late.promise:{ok:false,status:403,json:async()=>({})};
 });
 await h.api.boot();
 const older=h.api.inventoryData();
 await assert.rejects(h.api.inventoryData(),{status:403});
 late.resolve(response({revision:initial.revision,context:initial.context,entries:[]}));
 await assert.rejects(older,{status:403});
});
test('a malformed inventory success cannot lift a denial before a transient failure',async()=>{
 const initial={...payload(10),characterSheet:ownSheet()};
 const entries=[{catalogId:inventoryEntry.id,quantity:2,entry:inventoryEntry}];
 const saved={...initial,revision:11,characterSheet:{...initial.characterSheet,level:2},inventory:entries};
 const reads=[{ok:false,status:403,json:async()=>({})},
  response({context:saved.context,revision:saved.revision}),
  response({context:saved.context,revision:saved.revision,entries:[...entries,{...entries[0],entry:{...inventoryEntry,name:{ru:123}}}]}),
  {ok:false,status:503,json:async()=>({})}];
 const h=harness(memory(),memory(),async url=>{
  if(url==='/api/workspace')return response(initial);
  assert.equal(url,'/api/inventory');
  return reads.shift();
 },undefined,undefined,true);
 h.advancementEnabled();
 h.setPage('inventory');
 h.document.body.dataset.page='inventory';
 await h.api.boot();
 assert.equal(h.api.acceptAdvancement(saved),true);
 await assert.rejects(h.api.inventoryData(),{status:403});
 await h.api.inventory();
 for(let attempt=0;attempt<2;attempt++){
  assert.doesNotMatch(h.pageHtml(),/Зелье лечения/);
  await h.get('#inventory-retry').onclick();
 }
 assert.match(h.pageHtml(),/Проверь вход и доступ/);
 assert.doesNotMatch(h.pageHtml(),/Зелье лечения/);
 assert.deepEqual(reads,[]);
});
test('a pending or transiently failed read does not supersede an explicit inventory denial',async()=>{
 const initial={...payload(10),characterSheet:ownSheet()};
 const entries=[{catalogId:inventoryEntry.id,quantity:2,entry:inventoryEntry}];
 const saved={...initial,revision:11,characterSheet:{...initial.characterSheet,level:2},inventory:entries};
 const denial=Promise.withResolvers(),unavailable=Promise.withResolvers();
 const reads=[denial.promise,unavailable.promise];
 const h=harness(memory(),memory(),async url=>{
  if(url==='/api/workspace')return response(initial);
  assert.equal(url,'/api/inventory');
  return reads.shift();
 },undefined,undefined,true);
 h.advancementEnabled();
 h.setPage('inventory');
 h.document.body.dataset.page='inventory';
 await h.api.boot();
 assert.equal(h.api.acceptAdvancement(saved),true);
 const first=h.api.inventoryData();
 const second=h.api.inventory();
 denial.resolve({ok:false,status:403,json:async()=>({})});
 await assert.rejects(first,{status:403});
 unavailable.resolve({ok:false,status:503,json:async()=>({})});
 await second;
 assert.match(h.pageHtml(),/Проверь вход и доступ/);
 assert.doesNotMatch(h.pageHtml(),/Зелье лечения/);
 assert.deepEqual(reads,[]);
});
test('a later explicit denial removes the inventory already displayed after a transient failure',async()=>{
 const initial={...payload(10),characterSheet:ownSheet()};
 const entries=[{catalogId:inventoryEntry.id,quantity:2,entry:inventoryEntry}];
 const saved={...initial,revision:11,characterSheet:{...initial.characterSheet,level:2},inventory:entries};
 const denial=Promise.withResolvers();
 const reads=[denial.promise,{ok:false,status:503,json:async()=>({})}];
 const h=harness(memory(),memory(),async url=>{
  if(url==='/api/workspace')return response(initial);
  assert.equal(url,'/api/inventory');
  return reads.shift();
 },undefined,undefined,true);
 h.advancementEnabled();
 h.setPage('inventory');
 h.document.body.dataset.page='inventory';
 await h.api.boot();
 assert.equal(h.api.acceptAdvancement(saved),true);
 const first=h.api.inventoryData();
 await h.api.inventory();
 assert.match(h.pageHtml(),/Зелье лечения/);
 denial.resolve({ok:false,status:403,json:async()=>({})});
 await assert.rejects(first,{status:403});
 assert.match(h.pageHtml(),/Проверь вход и доступ/);
 assert.doesNotMatch(h.pageHtml(),/Зелье лечения/);
 assert.deepEqual(reads,[]);
});
function sheetFields(h){for(const [id,value]of Object.entries({ancestry:'Человек',class:'Воин',subclass:'',level:'1'}))h.get('#sheet-'+id).value=value;}
test('manual editor allows a fixed feat exception without unlinking it or claiming its namesake',async()=>{
 const manual={id:'manual-luck',name:'Удача',current:1,max:3};
 const linked={id:'feat-lucky-12345678',name:'Моя удача',current:2,max:3};
 const data={characterSheet:{...ownSheet(),counters:[manual,linked]},
  classFeats:[{catalogId:'legacy:2014:mechanic:feat-lucky',name:'Везунчик',chargeCounterId:linked.id}],
  featCounterMaxima:[{counterId:linked.id,maximum:3}]};
 const calls=[];
 const h=harness(memory(),memory(),async(url,options)=>{
  if(!options.method)return response({...payload(0),...data});
  const body=JSON.parse(options.body);
  calls.push(body);
  return response({...payload(1),...data,characterSheet:body.sheet});
 });
 await h.api.boot();
 h.click('edit-sheet-resources');
 assert.equal(h.api.featCounterRule(manual.id),undefined);
 assert.match(h.dialog(),/Черта «Везунчик». Обычный максимум 3/);
 assert.match(h.dialog(),/id="counter-remove-1" hidden/);
 assert.doesNotMatch(h.dialog(),/id="counter-remove-0" hidden/);
 sheetFields(h);
 for(const [i,row] of [manual,linked].entries()){
  for(const field of ['name','current','max'])h.get('#counter-'+field+'-'+i).value=String(row[field]);
 }
 h.get('#counter-current-1').value='0';
 h.get('#counter-max-1').value='5';
 h.get('#counter-remove-1').onclick();
 h.get('#sheet-form').onsubmit({preventDefault(){}});
 assert.match(h.dialog(),/Черта «Везунчик». Обычный максимум 3. Твой максимум 5 сохранится/);
 assert.equal(calls.length,0);
 await h.get('#sheet-confirm').onclick();
 assert.equal(calls.length,1);
 assert.deepEqual(calls[0].sheet.counters,[manual,{...linked,current:0,max:5}]);
});

test('quick access editor focuses counter changes, preserves raw values, and saves once',async()=>{
 const calls=[], focus=[];
 const h=harness(memory(),memory(),async(url,options)=>{
  if(!options.method)return response(payload(0));
  calls.push({url,body:JSON.parse(options.body)});
  return response({...payload(1),characterSheet:JSON.parse(options.body).sheet});
 });
 await h.api.boot();
 h.click('edit-sheet-resources');
 sheetFields(h);
 for(const id of ['#counter-name-0','#counter-name-1','#counter-add']){
  h.get(id).focus=()=>focus.push(id);
 }

 h.get('#counter-add').onclick();
 assert.deepEqual(focus,['#counter-name-0']);
 h.get('#counter-name-0').value='Второе дыхание';
 h.get('#counter-current-0').value='0';
 h.get('#counter-max-0').value='1';
 h.get('#counter-add').onclick();
 assert.equal(focus.at(-1),'#counter-name-1');
 assert.match(h.dialog(),/value="Второе дыхание"/);

 h.get('#counter-name-1').value='Убрать';
 h.get('#counter-current-1').value='0';
 h.get('#counter-max-1').value='0';
 h.get('#counter-remove-1').onclick();
 assert.equal(focus.at(-1),'#counter-add');
 h.get('#sheet-form').onsubmit({preventDefault(){}});
 assert.equal(calls.length,0);
 assert.match(h.dialog(),/Воин/);
 assert.match(h.dialog(),/0 \/ 1/);

 const confirm=h.get('#sheet-confirm').onclick;
 await Promise.all([confirm(),confirm()]);
 assert.equal(calls.length,1);
 assert.equal(calls[0].url,'/api/character-sheet');
 assert.equal(calls[0].body.operation,undefined);
 assert.equal(calls[0].body.sheet.counters.length,1);
 assert.match(calls[0].body.sheet.counters[0].id,/^[a-zA-Z0-9-]{8,80}$/);
 assert.equal(h.api.sheet().className,'Воин');
});
test('own class hides legacy resource edits and preserves every bard balance when saving HP and gold',async()=>{
 let command;const h=harness(memory(),memory(),async(url,options)=>{if(options.method)command=JSON.parse(options.body);return response({...payload(options.method?1:0),characterSheet:ownSheet(),state:command?.state||seed});});await h.api.boot();h.click('edit-resources');assert.ok(!h.dialog().includes('id="resource-inspiration"'));assert.ok(!h.dialog().includes('id="resource-slot1"'));
 resourceValues(h,{hp:'0',gold:'0'});h.get('#resource-form').onsubmit({preventDefault(){}});await h.get('#resource-confirm').onclick();assert.deepEqual(command.state.slots,seed.slots);assert.equal(command.state.inspiration,seed.inspiration);assert.equal(command.state.hp,0);assert.equal(command.state.gold,0);
});
test('own class command survives response loss with exact IDs and stale/readonly forms never submit',async()=>{
 const local=memory(),session=memory(),calls=[];let current=payload(0);const h=harness(local,session,async(url,options)=>{if(options.method){calls.push(options.body);throw new Error('lost');}return response(current);});await h.api.boot();h.click('edit-sheet');sheetFields(h);h.get('#sheet-form').onsubmit({preventDefault(){}});await h.get('#sheet-confirm').onclick();assert.equal(h.api.sheet(),null);
 const saved=JSON.parse(calls[0]).sheet,reload=harness(local,session,async(url,options)=>{if(options.method)calls.push(options.body);return response({...payload(1),characterSheet:saved});});await reload.api.boot();await reload.click('sync-retry');assert.equal(calls[0],calls[1]);assert.equal(reload.api.sheet().className,'Воин');
 let writes=0;const stale=harness(memory(),memory(),async(url,options)=>{if(options.method)writes++;return response(current);});await stale.api.boot();stale.click('edit-sheet');sheetFields(stale);stale.get('#sheet-form').onsubmit({preventDefault(){}});const confirm=stale.get('#sheet-confirm').onclick;current=payload(1,'other');await stale.api.boot();await confirm();assert.equal(writes,0);
 const denied=harness(memory(),memory(),async()=>response({...payload(0),permissions:permissionFixture('player',false)}));await denied.api.boot();denied.click('edit-sheet');assert.equal(denied.dialog(),'');
});
test('manual multiclass review uses the submitted label and keeps confirmed levels separate', async()=>{
 const oldName='Изобретатель 3 / Волшебник 6';
 const initial={...payload(0),characterSheet:{...ownSheet(),className:oldName,level:9},
  multiclassClassLabel:oldName,multiclassProfile:{classes:[{classId:'artificer',level:3},{classId:'wizard',level:6}]}};
 const writes=[];
 const h=harness(memory(),memory(),async(url,options)=>{
  if(!options.method)return response(initial);
  const {sheet}=JSON.parse(options.body);
  writes.push(sheet);
  return response({...initial,revision:1,characterSheet:sheet,multiclassClassLabel:null});
 });
 await h.api.boot();
 h.editSheet({focusLevel:true});
 const preview=(label,level)=>{
  sheetFields(h);
  h.get('#sheet-class').value=label;
  h.get('#sheet-level').value=level;
  h.get('#counter-name-0').value='Второе дыхание';
  h.get('#counter-current-0').value='0';
  h.get('#counter-max-0').value='1';
  h.get('#sheet-form').onsubmit({preventDefault(){}});
 };
 preview('Воин отряда','9');
 assert.match(h.dialog(),/Воин отряда/);
 assert.doesNotMatch(h.dialog(),/Волшебник 6/);
 h.get('#sheet-back').onclick();
 const next='Изобретатель 3 / Волшебник 7';
 preview(next,'10');
 assert.match(h.dialog(),/Человек · Изобретатель 3 \/ Волшебник 7<\/p>/);
 assert.match(h.dialog(),/Общий уровень: 9 → 10/);
 assert.match(h.dialog(),/Подтверждённые уровни классов/);
 assert.match(h.dialog(),/ячейки/);
 assert.equal(writes.length,0);
 await h.get('#sheet-confirm').onclick();
 assert.deepEqual(writes.map(sheet=>[sheet.className,sheet.level]),[[next,10]]);
});

function fillMagicCounters(h,rows){
 sheetFields(h);
 for(const [i,row] of rows.entries()){
  for(const field of ['name','current','max'])h.get('#counter-'+field+'-'+i).value=String(row[field]);
 }
}

test('restoring a manual slot also restores the saved breath binding on the same ID',async()=>{
 const counters=[{id:'bound-breath',name:'Ячейки 1 круга',current:0,max:1},
  {id:'other-slot',name:'Ячейки 2 круга',current:1,max:2}];
 const dragonbornBreath={source:'phb-2014-dragonborn',counterId:counters[0].id};
 const data={...payload(0),characterSheet:{...ownSheet(),counters,dragonbornBreath}};
 const writes=[];
 const h=harness(memory(),memory(),async(url,options)=>{
  if(!options.method)return response(data);
  const {sheet}=JSON.parse(options.body);writes.push(sheet);
  return response({...data,revision:1,characterSheet:sheet});
 });
 await h.api.boot();
 h.setPage('spells');
 h.editSheet({section:'magic'});
 const fill=rows=>fillMagicCounters(h,rows);
 fill(counters);
 h.get('#counter-remove-0').onclick();
 fill([counters[1]]);
 h.get('#restore-slot-0').onclick();
 fill(counters);
 h.get('#counter-current-1').value='0';
 h.get('#sheet-form').onsubmit({preventDefault(){}});
 assert.equal(writes.length,0);
 await h.get('#sheet-confirm').onclick();
 assert.deepEqual(writes.map(sheet=>sheet.dragonbornBreath),[dragonbornBreath]);
 assert.deepEqual(writes[0].counters,[counters[0],{...counters[1],current:0}]);
});

test('manual slot warnings follow the change before the full list and do not block saving',async()=>{
 const slot={id:'manual-slot',name:'Ячейки 1 круга',current:1,max:1};
 const data={...payload(0),characterSheet:{...ownSheet(),counters:[slot]}};
 const writes=[];
 const h=harness(memory(),memory(),async(url,options)=>{
  if(!options.method)return response(data);
  const {sheet}=JSON.parse(options.body);writes.push(sheet);
  return response({...data,revision:1,characterSheet:sheet});
 });
 await h.api.boot();
 h.setPage('spells');
 h.editSheet({section:'magic'});
 fillMagicCounters(h,[{...slot,max:0}]);
 h.get('#sheet-form').onsubmit({preventDefault(){}});
 assert.match(h.dialog(),/sheet-counter-changes[\s\S]*1 \/ 1 → 1 \/ 0[\s\S]*rule-warnings[\s\S]*sheet-all-counters/);
 await h.get('#sheet-confirm').onclick();
 assert.deepEqual(writes.map(sheet=>sheet.counters),[[{...slot,max:0}]]);
});

test('manual rename previews the editor after save using the same classification as the saved sheet',async()=>{
 for(const [section,name,next,explicit,destination] of [
  ['magic','Ячейки 9 круга','Запас арканиста',false,'Быстрый доступ'],
  ['magic','Ячейки 9 круга','Ячейка 8-го круга',false,null],
  ['magic','Ячейки 9 круга','Запас арканиста',true,null],
  ['counters','Запас арканиста','Ячейки 9 круга',false,'Магия'],
  ['counters','Запас арканиста','Запас удачи',false,null],
 ]){
  const row={id:'fixed-id',name,current:0,max:1};
  const data={...payload(0),characterSheet:{...ownSheet(),counters:[row]},spellSlotCounterIds:explicit?[row.id]:[]};
  const writes=[];
  const h=harness(memory(),memory(),async(url,options)=>{
   if(!options.method)return response(data);
   const {sheet}=JSON.parse(options.body);writes.push(sheet.counters);
   return response({...data,revision:1,characterSheet:sheet});
  });
  await h.api.boot();
  h.setPage(section==='magic'?'spells':'play');
  h.editSheet({section});
  fillMagicCounters(h,[{...row,name:next}]);
  h.get('#sheet-form').onsubmit({preventDefault(){}});
  if(destination)assert.ok(h.dialog().includes('После сохранения редактируй в разделе «'+destination+'»'),next);
  else assert.doesNotMatch(h.dialog(),/После сохранения редактируй/);
  assert.equal(writes.length,0);
  await h.get('#sheet-confirm').onclick();
  assert.deepEqual(writes,[[{...row,name:next}]]);
 }
});

test('magic deletion review returns to the first missing saved slot after indices shift',async()=>{
 const counters=[...ownSheet().counters,
  {id:'manual-eighth',name:'Ячейки 8 круга',current:0,max:1},
  {id:'manual-ninth',name:'Ячейки 9 круга',current:1,max:1}];
 const data={...payload(0),characterSheet:{...ownSheet(),counters}};
 const focused=[];
 const h=harness(memory(),memory(),async(url,options)=>{
  assert.ok(!options.method);
  return response(data);
 });
 await h.api.boot();
 h.setPage('spells');
 h.editSheet({section:'magic'});
 fillMagicCounters(h,counters);
 h.get('#counter-remove-1').onclick();
 fillMagicCounters(h,[counters[0],counters[2]]);
 h.get('#counter-remove-1').onclick();
 h.get('#restore-slot-1').focus=()=>focused.push(1);
 h.get('#restore-slot-2').focus=()=>focused.push(2);
 for(const count of [1,2]){
  fillMagicCounters(h,counters.slice(0,count));
  h.get('#sheet-form').onsubmit({preventDefault(){}});
  h.get('#sheet-back').onclick();
  assert.equal(focused.at(-1),count);
  fillMagicCounters(h,counters.slice(0,count));
  h.get('#restore-slot-'+count).onclick();
 }
});

test('magic review keeps zero, identifies edits after removal by ID and focuses the new row index',async()=>{
 const counters=[
  {id:'manual-first',name:'Ячейки 1 круга',current:3,max:4},
  ...ownSheet().counters,
  {id:'manual-ninth',name:'Ячейки 9 круга',current:1,max:1},
 ];
 const data={...payload(0),characterSheet:{...ownSheet(),counters}};
 const writes=[],focus=[];
 const h=harness(memory(),memory(),async(url,options)=>{
  if(!options.method)return response(data);
  const {sheet}=JSON.parse(options.body);writes.push(sheet);
  return response({...data,revision:1,characterSheet:sheet});
 });
 await h.api.boot();
 const fill=rows=>fillMagicCounters(h,rows);
 const review=()=>h.get('#sheet-form').onsubmit({preventDefault(){}});
 h.setPage('spells');
 h.editSheet({section:'magic'});
 fill(counters);
 h.get('#counter-remove-0').onclick();
 const changed=[counters[1],{...counters[2],current:0}];
 fill(changed);
 h.get('#counter-current-1').focus=()=>focus.push('remaining');
 review();
 assert.match(h.dialog(),/sheet-counter-changes/);
 const summary=h.dialog().split('class="sheet-counter-changes"')[1].split('</section>')[0];
 assert.match(summary,/Ячейки 9 круга<\/strong> · 1 \/ 1 → 0 \/ 1/);
 assert.match(summary,/Ячейки 1 круга<\/strong> · Удаление счётчика/);
 assert.doesNotMatch(summary,/Второе дыхание/);
 h.get('#sheet-back').onclick();
 assert.deepEqual(focus,['remaining']);
 assert.equal(writes.length,0);
 fill(changed);
 h.get('#counter-name-1').value='Ячейки <b>9</b>';
 review();
 assert.match(h.dialog(),/Ячейки 9 круга → Ячейки &lt;b&gt;9&lt;\/b&gt;/);
 assert.doesNotMatch(h.dialog(),/<b>9<\/b>/);
 await h.get('#sheet-confirm').onclick();
 assert.deepEqual(writes.map(sheet=>sheet.counters),[[counters[1],{...changed[1],name:'Ячейки <b>9</b>'}]]);
});

test('manual advancement review shows both levels and retains the draft when correcting it', async () => {
 const initial={...payload(0),characterSheet:{...ownSheet(),ancestry:'',level:9}};
 const writes=[],focus=[],save=Promise.withResolvers();
 const h=harness(memory(),memory(),async (url,options)=>{
  if(!options.method)return response(initial);
  writes.push({url,body:JSON.parse(options.body)});
  return save.promise;
 });
 const level=h.get('#sheet-level');
 level.focus=()=>focus.push('level');
 h.get('#sheet-review-title').focus=()=>focus.push('review');
 await h.api.boot();
 const fill=next=>{
  sheetFields(h);
  h.get('#sheet-ancestry').value='';
  level.value=next;
  h.get('#counter-name-0').value='Второе дыхание';
  h.get('#counter-current-0').value='0';
  h.get('#counter-max-0').value='1';
 };
 const review=()=>h.get('#sheet-form').onsubmit({preventDefault(){}});
 h.editSheet({focusLevel:true});
 fill('11');
 review();
 assert.match(h.dialog(),/<p>Воин<\/p><p>Общий уровень: 9 → 11<\/p>/);
 h.get('#sheet-back').onclick();
 assert.match(h.dialog(),/id="sheet-level"[^>]*value="11"/);
 assert.match(h.dialog(),/id="counter-current-0"[^>]*value="0"/);
 fill('10');
 review();
 assert.match(h.dialog(),/Общий уровень: 9 → 10/);
 assert.deepEqual(focus,['level','review','level','review']);
 assert.equal(writes.length,0);
 const confirm=h.get('#sheet-confirm').onclick;
 const first=confirm();
 assert.equal(h.get('dialog').open,true);
 assert.equal(h.get('#sheet-confirm')['aria-disabled'],'true');
 assert.equal(h.get('#sheet-confirm')['data-advancement-waiting'],'Сохраняю…');
 assert.match(h.get('#sheet-review-announcement').textContent,/Сохраняю/);
 assert.equal(h.get('#sheet-back').disabled,true);
 h.get('#sheet-back').onclick();
 assert.match(h.dialog(),/Общий уровень: 9 → 10/);
 await confirm();
 assert.equal(writes.length,1);
 assert.equal(writes[0].url,'/api/character-sheet');
 assert.equal(writes[0].body.expectedRevision,0);
 assert.equal(writes[0].body.sheet.level,10);
 assert.deepEqual(writes[0].body.sheet.counters,initial.characterSheet.counters);
 save.resolve(response({...payload(1),characterSheet:writes[0].body.sheet}));
 await first;
 assert.equal(h.get('dialog').open,false);
 assert.equal(h.api.sheet().level,10);
 h.click('edit-sheet');
 fill('11');
 review();
 assert.match(h.dialog(),/<p>Воин · 11 уровень<\/p>/);
 assert.doesNotMatch(h.dialog(),/Общий уровень: 10 → 11/);
});

test('manual advancement retries the submitted sheet without closing or reading the form again',async()=>{
 const initial={...payload(0),characterSheet:{...ownSheet(),level:9,counters:[]}};
 const writes=[],receipt=Promise.withResolvers();
 const h=harness(memory(),memory(),async(url,options)=>{
  if(!options.method)return response(initial);
  assert.equal(url,'/api/character-sheet');
  writes.push(options.body);
  if(writes.length===1)throw Error('Lost response');
  return receipt.promise;
 });
 await h.api.boot();
 h.editSheet({focusLevel:true});sheetFields(h);h.get('#sheet-level').value='10';
 h.get('#sheet-form').onsubmit({preventDefault(){}});
 const button=h.get('#sheet-confirm');
 await button.onclick();
 assert.equal(h.api.showPendingInventoryAdd(),true);
 assert.equal(h.api.can("character"),false);
 assert.equal(h.get('dialog').open,true);
 assert.equal(button['aria-label'],'Повторить сохранение');
 assert.equal(button['aria-disabled'],undefined);
 assert.match(h.get('#sheet-review-status').textContent,/Подтверждение не получено/);
 assert.equal(h.get('#sheet-back').disabled,true);
 assert.equal(h.api.sheet().level,9);
 const retry=button.onclick();
 assert.equal(h.api.showPendingInventoryAdd(),true);
 assert.equal(h.api.can("character"),false);
 await button.onclick();
 assert.equal(writes.length,2);
 assert.equal(writes[1],writes[0]);
 const saved=JSON.parse(writes[1]).sheet;
 assert.equal(saved.level,10);
 receipt.resolve(response({...payload(1),characterSheet:saved}));
 await retry;
 assert.equal(h.api.showPendingInventoryAdd(),false);
 assert.equal(h.api.can("character"),true);
 assert.equal(h.get('dialog').open,false);
 assert.equal(h.api.sheet().level,10);
});

test('manual advancement offers the shared draft review after denial or conflict without writing again',async()=>{
 for(const status of [403,409]){
  const initial={...payload(0),characterSheet:{...ownSheet(),level:9,counters:[]}};
  let writes=0,reads=0;
  const local=memory();
  const h=harness(local,memory(),async(url,options)=>{
   if(!options.method){
    reads++;
    return response(reads===1?initial:{...payload(1),characterSheet:{...initial.characterSheet,level:12}});
   }
   writes++;
   return {ok:false,status,json:async()=>({message:'Запись требует сверки'})};
  });
  await h.api.boot();
  h.editSheet({focusLevel:true});sheetFields(h);h.get('#sheet-level').value='10';
  h.get('#sheet-form').onsubmit({preventDefault(){}});
  const button=h.get('#sheet-confirm');
  await button.onclick();
  assert.equal(h.api.showPendingInventoryAdd(),false);
  assert.equal(h.api.can("character"),false);
  assert.equal(h.get('dialog').open,true);
  assert.equal(button['aria-label'],'Сверить с актуальным листом');
  const pendingKey=[...local.values.keys()].find(key=>key.startsWith('skaz-pending-v1:'));
  assert.ok(pendingKey);
  const pending=local.getItem(pendingKey);
  await button.onclick();
  assert.match(h.dialog(),/Загрузить актуальное\?/);
  assert.match(h.dialog(),/id="keep-draft"/);
  assert.equal(local.getItem(pendingKey),pending);
  assert.equal(reads,1);
  assert.equal(h.api.sheet().level,9);
  await h.get('#discard-draft').onclick();
  assert.equal(writes,1);
  assert.equal(reads,2);
  assert.equal(h.get('dialog').open,false);
  assert.equal(h.api.sheet().level,12);
  assert.equal(local.getItem(pendingKey),null);
 }
});

test('v9 requires a manual-sheet field and malformed acknowledgements cannot lose pending configuration',async()=>{
 const local=memory(),h=harness(local,memory(),async(url,options)=>response(options.method?payload(1):payload(0)));await h.api.boot();h.click('edit-sheet');sheetFields(h);h.get('#sheet-form').onsubmit({preventDefault(){}});await h.get('#sheet-confirm').onclick();assert.equal(h.api.editable(),false);assert.equal(h.api.sheet(),null);assert.ok([...local.values.keys()].some(k=>k.startsWith('skaz-pending-v1:')));
});

test('quick counter keeps its exact command after response loss and rejects old acknowledgements and stale clicks',async()=>{
 const local=memory(),session=memory(),calls=[],initial={...payload(0),characterSheet:ownSheet()};const h=harness(local,session,async(url,options)=>{if(options.method){calls.push({url,body:options.body});throw new Error('lost');}return response(initial);});await h.api.boot();const key=h.api.snapshotKey();await assert.rejects(()=>h.api.changeCounter('counter-second-wind',1,key));assert.equal(h.api.sheet().counters[0].current,0);assert.equal(h.api.editable(),false);
 const next=ownSheet();next.counters[0].current=1;const reload=harness(local,session,async(url,options)=>{if(options.method)calls.push({url,body:options.body});return response(options.method?{...payload(1),characterSheet:next}:initial);});await reload.api.boot();await reload.click('sync-retry');assert.equal(calls[0].url,'/api/character-sheet/counter');assert.equal(calls[0].body,calls[1].body);assert.equal(JSON.parse(calls[0].body).operation,undefined);assert.equal(reload.api.sheet().counters[0].current,1);await assert.rejects(()=>reload.api.changeCounter('counter-second-wind',-1,key));
 const bad=harness(memory(),memory(),async()=>response(initial));await bad.api.boot();await assert.rejects(()=>bad.api.changeCounter('counter-second-wind',1,bad.api.snapshotKey()));assert.equal(bad.api.editable(),false);assert.equal(bad.api.sheet().counters[0].current,0);
});
const sheetDraftKeys=local=>[...local.values.keys()].filter(k=>k.includes('entity-form')&&local.getItem(k).includes('"entityKind":"sheet"'));

test('a newer acknowledgement for another hero or session cannot clear any manual editor draft',async()=>{
 for(const kind of ['sheet','stats','resource'])for(const field of ['campaignId','characterId','sessionId']){
  const local=memory(),session=memory(),h=harness(local,session,async(url,options)=>{if(!options.method)return response(payload(0));const body=JSON.parse(options.body);return response({...payload(1),context:{...payload(0).context,[field]:'unrelated-target'},characterSheet:kind==='sheet'?body.sheet:null,characterStats:kind==='stats'?body.stats:null});});await h.api.boot();h.click(kind==='sheet'?'edit-sheet':kind==='stats'?'edit-stats':'edit-resources');if(kind==='sheet')sheetFields(h);else if(kind==='stats')statsValues(h);else resourceValues(h,{gold:'0'});h.get('#'+kind+'-form').oninput();const key=[...local.values.keys()].find(k=>k.includes('entity-form'));const before=local.getItem(key);await h.get('#'+kind+'-form').onsubmit({preventDefault(){}});if(kind!=='stats')await h.get('#'+kind+'-confirm').onclick();assert.deepEqual(JSON.parse(local.getItem(key)).values,JSON.parse(before).values);assert.equal(h.api.editable(),false);assert.equal(h.state().gold,seed.gold);assert.ok([...local.values.keys()].some(k=>k.startsWith('skaz-pending-v1:')));
 }
});

test('a session-only refusal is scoped to the signed-in account and tab',async()=>{
 const session=memory(),local=memory(),tab=randomUUID(),otherTab=randomUUID();
 const account=id=>({userId:id,prefix:kind=>'skaz-user-v1:'+id+':'+kind+':'});
 const owner=account('alice-user'),other=account('other-user');
 const draft={operation:'inventory-add',catalogId:inventoryEntry.id,characterId:'first-hero',quantity:1,
  mutationId:randomUUID(),expectedRevision:3};
 const ownerKey=owner.prefix('pending')+tab;
 session.setItem(ownerKey+':decision',JSON.stringify({mutationId:draft.mutationId,operation:draft.operation,code:422}));
 for(const [identity,view,blocked] of [[other,tab,false],[owner,otherTab,false],[owner,tab,true]]){
  session.setItem('skaz-tab-id',view);
  local.setItem(identity.prefix('pending')+view,JSON.stringify(draft));
  const h=harness(local,session,async(url,options)=>{
   assert.ok(!options.method);
   return response({...payload(3),permissions:permissionFixture('owner')});
  },undefined,identity);
  await h.api.boot();h.api.paint();
  assert.equal(h.get('sync-status').dataset.status,'pending');
  assert.equal(h.get('session-menu-content').innerHTML.includes('id="sync-retry"'),!blocked);
 }
 assert.equal(session.getItem(ownerKey+':decision'),null);
});

test('both stores refusing an update leaves an explicit warning and the original draft intact',async()=>{
 const session=memory(),local=memory(),tab=randomUUID(),key='skaz-pending-v1:'+tab;
 const draft=JSON.stringify({operation:'spell-set',status:'prepared',catalogId:'test:spell',
  characterId:'first-hero',mutationId:randomUUID(),expectedRevision:3});
 session.setItem('skaz-tab-id',tab);
 local.setItem(key,draft);
 const save=session.setItem;
 session.setItem=(k,v)=>{if(k.endsWith(':decision'))throw Error('quota');save(k,v);};
 local.setItem=()=>{throw Error('quota');};
 let calls=0;
 const h=harness(local,session,async(url,options)=>{
  if(!options.method)return response(payload(3));
  calls++;return {ok:false,status:422,json:async()=>({})};
 });
 await h.api.boot();await h.click('sync-retry');
 const menu=h.get('session-menu-content').innerHTML;
 assert.match(menu,/Не удалось обновить черновик/);
 assert.match(menu,/Скачай черновик до перезагрузки/);
 assert.match(menu,/id="sync-draft"/);
 assert.doesNotMatch(menu,/id="sync-retry"|Отказ сохранён/);
 await h.click('sync-retry');
 assert.equal(calls,1);
 assert.equal(local.getItem(key),draft);
});

test('catalog refusal survives a failed local update only in the originating tab and command',async()=>{
 for(const spell of [true,false])for(const code of [400,403,404,422]){
  const local=memory(),session=memory(),tab=randomUUID(),key='skaz-pending-v1:'+tab;
  session.setItem('skaz-tab-id',tab);
  const body={mutationId:randomUUID(),expectedRevision:3,characterId:'first-hero',
   ...(spell?{catalogId:'test:spell',status:'prepared'}:{catalogId:inventoryEntry.id,quantity:12})};
  const command={operation:spell?'spell-set':'inventory-add',...body};
  const raw=JSON.stringify(command);
  local.setItem(key,raw);
  const save=local.setItem;
  local.setItem=(k,v)=>{if(k===key)throw Error('quota');save(k,v);};
  const calls=[];
  const request=async(url,options)=>{
   if(!options.method)return response(payload(3));
   calls.push(JSON.parse(options.body));
   return {ok:false,status:code,json:async()=>({error:'Test diagnostic'})};
  };
  const boot=async()=>{
   const h=harness(local,session,request);
   await h.api.boot();h.api.paint();
   return h;
  };
  const first=await boot();
  await first.click('sync-retry');
  assert.equal(local.getItem(key),raw);
  const marker=key+':decision';
  assert.deepEqual(JSON.parse(session.getItem(marker)),{operation:command.operation,mutationId:body.mutationId,
   code:[403,404].includes(code)?'denied':code});
  for(const view of [first,await boot()]){
   const menu=view.get('session-menu-content').innerHTML;
   assert.doesNotMatch(menu,/id="sync-retry"/);
   assert.match(menu,/только в этой вкладке/);
   assert.match(menu,/id="sync-draft"/);
   await view.click('sync-retry');
  }
  assert.deepEqual(calls,[body]);
  for(const change of [{mutationId:randomUUID()},{operation:'select'}]){
   save(key,JSON.stringify({...command,...change}));
   assert.match((await boot()).get('session-menu-content').innerHTML,/id="sync-retry"/);
  }
  save(key,raw);local.setItem=save;
  const recovered=await boot();
  assert.equal(session.getItem(marker),null);
  assert.doesNotMatch(recovered.get('session-menu-content').innerHTML,/только в этой вкладке|id="sync-retry"/);
  const restored=JSON.parse(local.getItem(key));
  if(code===403||code===404)assert.equal(restored.permissionDenied,true);
  else assert.equal(restored.catalogRefusal,code);
  assert.deepEqual(calls,[body]);
 }
});

test('legacy catalog drafts retain the same mutation until the server confirms a refusal',async()=>{
 for(const spell of [false,true]){
  const local=memory(),session=memory(),tab=randomUUID(),key='skaz-pending-v1:'+tab;
  session.setItem('skaz-tab-id',tab);
  const body={mutationId:randomUUID(),expectedRevision:3,characterId:'first-hero',
   ...(spell?{catalogId:'test:spell',status:'prepared'}:{catalogId:inventoryEntry.id,quantity:12})};
  local.setItem(key,JSON.stringify({operation:spell?'spell-set':'inventory-add',...body}));
  const calls=[];
  const request=async(url,options)=>{
   if(!options.method)return response(payload(3));
   calls.push(JSON.parse(options.body));
   return {ok:false,status:calls.length===1?503:422,json:async()=>({})};
  };
  for(const retry of [true,true,false]){
   const h=harness(local,session,request);
   await h.api.boot();h.api.paint();
   assert.equal(h.get('session-menu-content').innerHTML.includes('id="sync-retry"'),retry);
   await h.click('sync-retry');
  }
  assert.deepEqual(calls,[body,body]);
  assert.equal(JSON.parse(local.getItem(key)).catalogRefusal,422);
 }
});

test('catalog form, menu and restored draft agree on retry and retain the original command',async()=>{
 for(const spell of [false,true])for(const code of [400,403,404,409,422,429,503,0]){
  const local=memory(),session=memory(),calls=[];
  const request=async(url,options)=>{
   if(!options.method)return response(payload(3));
   calls.push(JSON.parse(options.body));
   if(!code)throw new Error('test network loss');
   return {ok:false,status:code,json:async()=>{
    if(code===400)throw new Error('not JSON');
    return {error:'Transient diagnostic'};
   }};
  };
  const h=harness(local,session,request);
  await h.api.boot();
  if(spell){
   h.api.editSpell({id:'test:spell',kind:'spell',name:{ru:'Тест'},source:{title:'Own',version:'1',terms:'Own'}},'known',()=>{});
   h.get('#spellbook-status').value='prepared';
  }else{
   h.api.addInventory(inventoryEntry);
   h.get('#inventory-quantity').value='12';
  }
  const prefix=spell?'#spellbook':'#inventory-add';
  await h.get(prefix+'-form').onsubmit({preventDefault(){}});
  if(code===400)assert.match(h.get(prefix+'-save-feedback').textContent,/Сервер отклонил/);
  if(code===422)assert.equal(h.get(prefix+'-save-feedback').textContent,'Transient diagnostic');
  const retry=[0,429,503].includes(code);
  const menuRetry=retry||code===409;
  assert.equal(h.get(prefix+'-save').dataset.catalogSave,retry?'retry':'blocked',String(code));
  const key=[...local.values.keys()].find(k=>k.startsWith('skaz-pending-v1:'));
  const draft=local.getItem(key);
  assert.ok(draft&&!draft.includes('Transient diagnostic'));
  assert.equal(JSON.parse(draft).mutationId,calls[0].mutationId);
  assert.equal(spell?JSON.parse(draft).status:JSON.parse(draft).quantity,spell?'prepared':12);
  const restored=harness(local,session,request);
  await restored.api.boot();
  for(const view of [h,restored]){
   view.api.paint();
   const menu=view.get('session-menu-content').innerHTML;
   assert.equal(menu.includes('id="sync-retry"'),menuRetry,String(code));
   assert.match(menu,/id="sync-current"/);
   if([400,422].includes(code)){
    assert.equal(view.get('sync-status-caption').textContent,'Запись отклонена');
    assert.match(menu,spell?/отклонил отметку заклинания/:/отклонил добавление предмета/);
    assert.doesNotMatch(menu,/Повторить сохранение/);
    if(spell)assert.equal(view.api.spellSaveState().status,'rejected');
   }
   if(!menuRetry)await view.click('sync-retry');
  }
  assert.equal(calls.length,1);
  assert.equal(local.getItem(key),draft);
  if(menuRetry){
   await restored.click('sync-retry');
   assert.deepEqual(calls[1],calls[0]);
   assert.equal('catalogRefusal' in calls[1],false);
  }
 }
});

test('sheet form and session menu agree about retry eligibility before and after reload',async()=>{
 for(const [code,expected] of [[400,'rejected'],[403,'denied'],[404,'denied'],[409,'conflict'],[422,'rejected'],[429,'pending'],[503,'pending'],[0,'pending']]){
  const local=memory(),session=memory(),calls=[];
  const request=async(url,options)=>{
   if(!options.method)return response(payload(0));
   calls.push(JSON.parse(options.body));
   if(!code)throw new Error('test network loss');
   return {ok:false,status:code,json:async()=>({error:'Test rejection reason'})};
  };
  const h=harness(local,session,request);
  await h.api.boot();
  const attempt=h.api.startSheetSave(ownSheet(),h.api.snapshotKey());
  assert.equal(h.api.sheetSaveStatus(),'saving');
  await assert.rejects(attempt.result);
  const retry=expected==='pending';
  assert.equal(Boolean(attempt.canRetry()),retry);
  assert.equal(attempt.canReviewCurrent(),!retry);
  const restored=harness(local,session,request);
  await restored.api.boot();
  for(const view of [h,restored]){
   view.api.paint();
   assert.equal(view.api.sheetSaveStatus(),expected,String(code));
   const menu=view.get('session-menu-content').innerHTML;
   assert.equal(menu.includes('id="sync-retry"'),retry,String(code));
   assert.match(menu,/id="sync-current"/);
   if(!retry)await view.click('sync-retry');
  }
  assert.equal(restored.api.sheetRefusalMessage(),undefined);
  assert.equal(calls.length,1);
  if(retry){
   await restored.click('sync-retry');
   assert.deepEqual(calls[1],calls[0]);
   assert.ok(!('sheetRefusal' in calls[1]));
  }
 }
});

test('manual sheet delivery loss retains raw form and retries the identical command after reload',async()=>{
 const local=memory(),session=memory(),calls=[],h=harness(local,session,async(url,options)=>{if(options.method){calls.push(options.body);throw new Error('lost response');}return response(payload(0));});await h.api.boot();h.click('edit-sheet');sheetFields(h);h.get('#sheet-level').value='01';h.get('#sheet-form').oninput();const key=sheetDraftKeys(local)[0];h.get('#sheet-form').onsubmit({preventDefault(){}});h.get('#sheet-back').onclick();assert.match(h.dialog(),/id="sheet-level"[^>]*value="01"/);sheetFields(h);h.get('#sheet-level').value='01';h.get('#sheet-form').onsubmit({preventDefault(){}});await h.get('#sheet-confirm').onclick();assert.equal(JSON.parse(local.getItem(key)).values.level,'01');assert.equal(h.api.sheet(),null);
 const reload=harness(local,session,async(url,options)=>{if(options.method){calls.push(options.body);return response({...payload(1),characterSheet:JSON.parse(options.body).sheet});}return response(payload(0));});await reload.api.boot();await reload.click('sync-retry');assert.equal(calls.length,2);assert.equal(calls[0],calls[1]);assert.equal(JSON.parse(calls[0]).sheet.level,1);assert.equal(JSON.parse(calls[0]).formDraftKey,undefined);assert.equal(local.getItem(key),null);assert.equal(reload.api.sheet().level,1);
});
test('manual sheet draft keeps partial strings and stable row IDs through reload, add and remove',async()=>{
 const local=memory(),session=memory(),transport=async()=>response(payload(0)),h=harness(local,session,transport);await h.api.boot();h.click('edit-sheet-resources');sheetFields(h);h.get('#sheet-level').value='';h.get('#counter-add').onclick();h.get('#counter-name-0').value='Ячейки 9 круга';h.get('#counter-current-0').value='';h.get('#counter-max-0').value='1';h.get('#sheet-form').oninput();const key=sheetDraftKeys(local)[0],saved=JSON.parse(local.getItem(key));assert.equal(saved.values.level,'');assert.equal(saved.values.counters[0].current,'');assert.match(h.get('#sheet-draft-status').textContent,/сохранён/);
 const reload=harness(local,session,transport);await reload.api.boot();reload.click('edit-sheet-resources');assert.match(reload.dialog(),/value="Ячейки 9 круга"/);assert.match(reload.get('#sheet-draft-status').textContent,/Восстановлен/);assert.equal(JSON.parse(local.getItem(key)).values.counters[0].id,saved.values.counters[0].id);sheetFields(reload);reload.get('#counter-name-0').value='Ячейки 9 круга';reload.get('#counter-current-0').value='0';reload.get('#counter-max-0').value='1';reload.get('#counter-add').onclick();let record=JSON.parse(local.getItem(key));assert.equal(record.values.counters.length,2);assert.equal(record.values.counters[0].id,saved.values.counters[0].id);reload.get('#counter-remove-1').onclick();record=JSON.parse(local.getItem(key));assert.equal(record.values.counters.length,1);assert.equal(record.values.counters[0].name,'Ячейки 9 круга');
});
test('manual sheet form draft clears only after a complete acknowledgement and its metadata never reaches HTTP',async()=>{
 for(const valid of [true,false]){const local=memory(),session=memory(),calls=[],h=harness(local,session,async(url,options)=>{if(options.method){calls.push(JSON.parse(options.body));return response(valid?{...payload(1),characterSheet:JSON.parse(options.body).sheet}:payload(1));}return response(payload(0));});await h.api.boot();h.click('edit-sheet');sheetFields(h);h.get('#sheet-form').oninput();const key=sheetDraftKeys(local)[0];local.setItem('skaz-entity-form-v1:other-window',JSON.stringify({kind:'entity-form',entityKind:'sheet',values:{className:'Other'}}));h.get('#sheet-form').onsubmit({preventDefault(){}});await h.get('#sheet-confirm').onclick();assert.equal(calls[0].formDraftKey,undefined);assert.equal(calls[0].operation,undefined);assert.equal(Boolean(local.getItem(key)),!valid);assert.ok(local.getItem('skaz-entity-form-v1:other-window'));assert.equal(h.api.editable(),valid);}
});
test('manual sheet draft rejects another revision, context, tab and user but remains visible in the owners draft list',async()=>{
 const local=memory(),session=memory(),account=id=>({userId:id,prefix:kind=>'skaz-user-v1:'+id+':'+kind+':'});let current={...payload(0),permissions:permissionFixture('owner')};const transport=async()=>response(current),h=harness(local,session,transport,undefined,account('alice-user'));await h.api.boot();h.click('edit-sheet');sheetFields(h);h.get('#sheet-class').value='Alice secret class';h.get('#sheet-form').oninput();const old=local.getItem(sheetDraftKeys(local)[0]);
 for(const [storage,user]of [[memory(),'alice-user'],[session,'other-user']]){const next=harness(local,storage,transport,undefined,account(user));await next.api.boot();next.click('edit-sheet');assert.ok(!next.dialog().includes('Alice secret class'));if(user==='other-user'){next.api.settings();next.get('#saved-drafts').onclick();assert.ok(!next.dialog().includes('Alice secret class'));}}
 for(const patch of [{revision:1},{context:{...payload(0).context,characterId:'other-hero'}},{context:{...payload(0).context,sessionId:'other-session'}}]){current={...payload(0),permissions:permissionFixture('owner'),...patch};const next=harness(local,session,transport,undefined,account('alice-user'));await next.api.boot();next.click('edit-sheet');assert.ok(!next.dialog().includes('Alice secret class'));next.api.settings();next.get('#saved-drafts').onclick();assert.match(next.dialog(),/Alice secret class/);}
 current={...payload(1,'another'),permissions:permissionFixture('owner')};await h.api.boot();h.get('#sheet-class').value='Wrong game';h.get('#sheet-form').oninput();assert.equal(local.getItem(sheetDraftKeys(local)[0]),old);
});
test('invalid manual-sheet draft IDs and shapes never restore, and storage failure does not discard typed input',async()=>{
 const local=memory(),session=memory(),transport=async()=>response(payload(0)),h=harness(local,session,transport);await h.api.boot();h.click('edit-sheet');sheetFields(h);h.get('#counter-add').onclick();h.get('#counter-name-0').value='Keep resource';h.get('#counter-current-0').value='0';h.get('#counter-max-0').value='1';h.get('#sheet-form').oninput();const key=sheetDraftKeys(local)[0],saved=JSON.parse(local.getItem(key));
 for(const mutate of [d=>d.values.ruleset='5e-2024',d=>d.values.counters[0].id='../bad',d=>d.values.counters.push({...d.values.counters[0]}),d=>d.values.level=1,d=>d.values.className='x'.repeat(81),d=>d.entityId='other-hero']){const invalid=structuredClone(saved);mutate(invalid);local.setItem(key,JSON.stringify(invalid));const next=harness(local,session,transport);await next.api.boot();next.click('edit-sheet');assert.ok(!next.dialog().includes('Keep resource'));assert.match(next.get('#sheet-draft-status').textContent,/не подставлен/);}
 local.setItem=()=>{throw new Error('full');};h.get('#sheet-form').oninput();assert.equal(h.get('#counter-name-0').value,'Keep resource');assert.match(h.get('#sheet-draft-status').textContent,/не сохранён/);
});
const editorDraftKeys=(local,kind)=>[...local.values.keys()].filter(k=>k.includes('entity-form')&&local.getItem(k).includes('"entityKind":"'+kind+'"'));
test('wallet and full resource drafts stay separate for a maximum-length character id',async()=>{
 const local=memory(),session=memory(),snapshot=payload(0);
 snapshot.context.characterId='x'.repeat(80);
 const h=harness(local,session,async()=>response(snapshot));
 await h.api.boot();
 await h.click('edit-resources');
 resourceValues(h,{gold:'24',reason:'Полная форма'});
 h.get('#resource-form').oninput();
 await h.click('workspace-wallet');
 h.get('#resource-gold').value='0';
 h.get('#resource-reason').value='Кошелёк';
 h.get('#resource-form').oninput();
 const drafts=editorDraftKeys(local,'resource').map(key=>JSON.parse(local.getItem(key)));
 assert.equal(drafts.length,2);
 assert.ok(drafts.every(draft=>draft.entityId===snapshot.context.characterId));
 await h.click('workspace-wallet');
 assert.equal(h.get('#resource-gold').value,'0');
 assert.equal(h.get('#resource-reason').value,'Кошелёк');
 await h.click('edit-resources');
 assert.equal(h.get('#resource-gold').value,'24');
 assert.equal(h.get('#resource-reason').value,'Полная форма');
});
test('statistics draft restores blank and negative strings without applying them and clears after acknowledgement',async()=>{
 const local=memory(),session=memory(),calls=[];let current=payload(0);const transport=async(url,options)=>{if(options.method){calls.push(JSON.parse(options.body));current={...payload(1),characterStats:JSON.parse(options.body).stats};}return response(current);};const h=harness(local,session,transport);await h.api.boot();h.click('edit-stats');statsValues(h,{str:'',initiative:'-3'});h.get('#stats-form').oninput();const key=editorDraftKeys(local,'stats')[0];assert.equal(JSON.parse(local.getItem(key)).values.str,'');assert.equal(h.api.manualStats(),false);
 const next=harness(local,session,transport);await next.api.boot();next.click('edit-stats');assert.equal(next.get('#stats-str').value,'');assert.equal(next.get('#stats-initiative').value,'-3');assert.match(next.get('#stats-draft-status').textContent,/Восстановлен/);statsValues(next);await next.get('#stats-form').onsubmit({preventDefault(){}});assert.equal(calls.length,1);assert.equal(calls[0].formDraftKey,undefined);assert.equal(local.getItem(key),null);assert.equal(next.api.manualStats(),true);
});
test('resource draft preserves zero, empty fields and reason; review back keeps raw input and failed delivery retries exactly',async()=>{
 const local=memory(),session=memory(),calls=[],h=harness(local,session,async(url,options)=>{if(options.method){calls.push(options.body);throw new Error('lost');}return response(payload(0));});await h.api.boot();h.click('edit-resources');resourceValues(h,{gold:'0',hp:'',reason:'Ручной расчёт'});h.get('#resource-form').oninput();const key=editorDraftKeys(local,'resource')[0];assert.equal(JSON.parse(local.getItem(key)).values.gold,'0');assert.equal(h.state().gold,124);
 const reload=harness(local,session,async(url,options)=>{if(options.method){calls.push(options.body);throw new Error('lost');}return response(payload(0));});await reload.api.boot();reload.click('edit-resources');assert.equal(reload.get('#resource-gold').value,'0');assert.equal(reload.get('#resource-hp').value,'');assert.equal(reload.get('#resource-reason').value,'Ручной расчёт');resourceValues(reload,{gold:'0',hp:'0',reason:'Ручной расчёт'});reload.get('#resource-form').onsubmit({preventDefault(){}});reload.get('#resource-back').onclick();assert.equal(reload.get('#resource-gold').value,'0');reload.get('#resource-form').onsubmit({preventDefault(){}});await reload.get('#resource-confirm').onclick();assert.ok(local.getItem(key));assert.equal(JSON.parse(calls[0]).formDraftKey,undefined);
 const ready=harness(local,session,async(url,options)=>{if(options.method){calls.push(options.body);return response({...payload(1),state:JSON.parse(options.body).state});}return response(payload(0));});await ready.api.boot();await ready.click('sync-retry');assert.equal(calls[0],calls[1]);assert.equal(local.getItem(key),null);assert.equal(ready.state().gold,0);assert.equal(ready.state().hp,0);
});
test('stale or read-only numeric editor drafts never overwrite another game; old copies stay downloadable',async()=>{
 for(const kind of ['stats','resource']){const local=memory(),session=memory();let current=payload(0);const transport=async()=>response(current),h=harness(local,session,transport);await h.api.boot();h.click(kind==='stats'?'edit-stats':'edit-resources');if(kind==='stats')statsValues(h);else resourceValues(h,{reason:'Old balance'});h.get('#'+kind+'-form').oninput();const key=editorDraftKeys(local,kind)[0],before=local.getItem(key);current=payload(1,'other');await h.api.boot();h.get('#'+kind+'-form').oninput();assert.equal(local.getItem(key),before);h.click(kind==='stats'?'edit-stats':'edit-resources');assert.notEqual(h.get('#'+kind+'-draft-status').textContent,'Восстановлен черновик этой вкладки и версии игры. На сервер он ещё не отправлен.');h.api.settings();h.get('#saved-drafts').onclick();assert.match(h.dialog(),kind==='stats'?/Характеристики · Ручной ввод/:/Ресурсы · Ручной ввод/);
 const denied=harness(local,session,async()=>response({...payload(0),permissions:permissionFixture('player',false)}));await denied.api.boot();denied.click(kind==='stats'?'edit-stats':'edit-resources');assert.equal(denied.dialog(),'');}
});
test('old resource acknowledgement and malformed numeric drafts keep the saved input and exact queue',async()=>{
 const local=memory(),session=memory(),h=harness(local,session,async()=>response(payload(0)));await h.api.boot();h.click('edit-resources');resourceValues(h,{gold:'0'});h.get('#resource-form').oninput();const key=editorDraftKeys(local,'resource')[0];h.get('#resource-form').onsubmit({preventDefault(){}});await h.get('#resource-confirm').onclick();assert.ok(local.getItem(key));assert.equal(h.api.editable(),false);assert.ok([...local.values.keys()].some(k=>k.startsWith('skaz-pending-v1:')));
 local.removeItem([...local.values.keys()].find(k=>k.startsWith('skaz-pending-v1:')));const invalid=JSON.parse(local.getItem(key));invalid.values.gold=0;local.setItem(key,JSON.stringify(invalid));const next=harness(local,session,async()=>response(payload(0)));await next.api.boot();next.click('edit-resources');assert.match(next.get('#resource-draft-status').textContent,/не подставлен/);
});

test('explicit template reset retains unfinished input until acknowledgement and never sends the draft as game data',async()=>{
 for(const kind of ['sheet','stats'])for(const acknowledged of [false,true]){
  const local=memory(),calls=[],initial={...payload(0),characterSheet:ownSheet(),characterStats:manualStats()},h=harness(local,memory(),async(url,options)=>{if(!options.method)return response(initial);calls.push(JSON.parse(options.body));if(!acknowledged)throw new Error('lost reset response');return response({...payload(1),characterSheet:kind==='sheet'?null:initial.characterSheet,characterStats:kind==='stats'?null:initial.characterStats});});await h.api.boot();h.click(kind==='sheet'?'edit-sheet':'edit-stats');if(kind==='sheet'){sheetFields(h);h.get('#sheet-level').value='';}else statsValues(h,{speed:''});h.get('#'+kind+'-form').oninput();const key=editorDraftKeys(local,kind)[0];h.get('#'+kind+'-template').onclick();assert.equal(calls.length,0);assert.ok(local.getItem(key));await h.get(kind==='sheet'?'#sheet-confirm':'#stats-reset-confirm').onclick();assert.equal(calls.length,1);assert.equal(calls[0][kind==='sheet'?'sheet':'stats'],null);assert.equal(calls[0].formDraftKey,undefined);assert.equal(Boolean(local.getItem(key)),!acknowledged);assert.equal(kind==='sheet'?h.api.sheet()===null:!h.api.manualStats(),acknowledged);
 }
});

test('one-click spell mark binds the visible character version and rejects stale or invalid actions',async()=>{
 const calls=[];let rev=1;const h=harness(memory(),memory(),async(url,options)=>{calls.push({url,options});return response(payload(options?.method?++rev:rev));});
 await h.api.boot();const key=h.api.snapshotKey();await h.api.setSpell({id:'personal:light',kind:'spell'},'prepared',key);
 const command=JSON.parse(calls.at(-1).options.body);assert.equal(calls.at(-1).url,'/api/spellbook');assert.equal(command.status,'prepared');assert.equal(command.characterId,'first-hero');assert.equal(command.expectedRevision,1);
 const count=calls.length;await assert.rejects(()=>h.api.setSpell({id:'personal:light',kind:'spell'},'known',key));assert.equal(calls.length,count);
 await assert.rejects(()=>h.api.setSpell({id:'personal:light',kind:'item'},'known',h.api.snapshotKey()));assert.equal(calls.length,count);
});

test('permission decoration preserves a resource action unavailable in the current game state',async()=>{
 const h=harness(memory(),memory(),async()=>response(payload(0)),undefined,undefined,true);
 const control=dataset=>({dataset,disabled:false,setAttribute(key,value){this[key]=value;}});
 const unavailable=control({resourceUnavailable:'true'});
 const ordinary=control({});
 const root={querySelectorAll:selector=>selector.includes('[data-health]')?[unavailable,ordinary]:[]};
 h.api.decorate(root);
 assert.equal(ordinary.disabled,true,'loading still disables both controls');
 await h.api.boot();
 assert.equal(h.api.canResource(),true);
 h.api.decorate(root);
 assert.equal(unavailable.disabled,true);
 assert.equal(unavailable['aria-disabled'],'true');
 assert.equal(ordinary.disabled,false,'the permission state can recover');
 assert.equal(ordinary['aria-disabled'],'false');
});

test('durable resource controls accept ten offline operations and reload without losing optimistic values',async()=>{
 const local=memory(),session=memory();let offline=false,rev=0,serverState=structuredClone(seed);const ids=new Set();
 const fetch=async(url,options)=>{if(offline)throw new Error('offline');if(url==='/api/resources/change'){const c=JSON.parse(options.body);if(!ids.has(c.mutationId)){assert.equal(c.expectedRevision,rev);if(c.resource.kind==='hp'){assert.equal(c.before,serverState.hp);serverState.hp=Math.max(0,Math.min(serverState.maxHp,serverState.hp+c.delta));}else{assert.equal(c.before,serverState.slots[c.resource.level]);serverState.slots[c.resource.level]+=c.delta;}ids.add(c.mutationId);rev++;}}return response({...payload(rev),state:structuredClone(serverState)});};
 let h=harness(local,session,fetch,undefined,undefined,true);await h.api.boot();assert.equal(h.api.canResource(),true);offline=true;
 for(let i=0;i<10;i++)h.api.resourceDelta(i%2?{kind:'slot',level:1}:{kind:'hp'},i%2?(i%4===1?-1:1):-1,h.api.snapshotKey());
 await tick();assert.equal(h.api.pendingCount(),10);h.api.paint();assert.match(h.get('sync-status-caption').textContent,/Ждём ответа · 10/);assert.equal(h.state().hp,23);assert.equal(h.state().slots[1],2);assert.equal(h.api.editable(),false);assert.equal(h.api.canResource(),true);assert.equal(rev,0);
 h=harness(local,session,fetch,undefined,undefined,true);await h.api.boot();assert.equal(h.state().hp,23);assert.equal(h.api.canResource(),true);
 offline=false;await h.api.flushResources();assert.equal(h.api.pendingCount(),0);h.api.paint();assert.match(h.get('sync-status-caption').textContent,/Сохранено/);assert.equal(rev,10);assert.equal(ids.size,10);assert.equal(h.state().hp,23);assert.equal(h.api.editable(),true);h.api.paint();assert.match(h.get('session-menu-content').innerHTML,/Последнее подтверждение/);
});

test('a visible queue retry keeps its position across shorter sending and longer refusal captions',async()=>{
 const delayed=Promise.withResolvers();
 let attempts=0;
 const h=harness(memory(),memory(),async(url,options)=>{
  if(options.method!=='POST')return response(payload(0));
  if(++attempts===1)throw Error('offline');
  return delayed.promise;
 },undefined,undefined,true);
 await h.api.boot();
 h.api.resourceDelta({kind:'hp'},-1,h.api.snapshotKey());
 await tick();
 h.api.paint();
 const content=h.get('session-menu-content'),button=h.get('resource-send');
 const panel={scrollTop:90,clientHeight:150,clientTop:0,getBoundingClientRect:()=>({top:58})};
 let caption={style:{}},natural=120;
 const height=()=>Math.max(natural,parseFloat(caption.style.minBlockSize)||0);
 content.contains=el=>el===button;
 content.closest=()=>panel;
 content.querySelector=()=>caption;
 Object.defineProperty(content,'innerHTML',{set(markup){
  natural=markup.includes('id="resource-send" aria-disabled="true"')?60:145;
  caption={style:{},getBoundingClientRect:()=>({height:height()})};
 }});
 caption.getBoundingClientRect=()=>({height:height()});
 h.document.activeElement=button;
 Object.assign(button,{id:'resource-send',closest:()=>panel,matches:()=>false,getBoundingClientRect(){
  const top=58+height()-panel.scrollTop;
  return {top,bottom:top+44};
 }});
 const top=()=>button.getBoundingClientRect().top;
 const before=top();
 const retry=h.click('resource-send');
 assert.equal(caption.style.minBlockSize,'120px');
 assert.equal(top(),before);
 await h.click('resource-send');
 assert.equal(attempts,2);
 delayed.resolve({ok:false,status:503,json:async()=>({error:'Попробуй позже'})});
 await retry;
 h.api.paint();
 assert.equal(caption.style.minBlockSize,undefined);
 assert.equal(top(),before);
 assert.equal(panel.scrollTop,115);
 assert.equal(h.api.pendingCount(),1);
});

test('resource review explains the pending response and becomes available on conflict',async()=>{
 const pendingResponse=Promise.withResolvers();
 let workspaceReads=0;
 const h=harness(memory(),memory(),async(url,options)=>{
  if(options.method==='POST')return pendingResponse.promise;
  if(url==='/api/workspace')workspaceReads++;
  return response(payload(0));
 },undefined,undefined,true);
 await h.api.boot();
 h.api.resourceDelta({kind:'hp'},-1,h.api.snapshotKey());
 const menu=()=>h.get('session-menu-content').innerHTML;
 try{
  assert.match(menu(),/сверка после ответа/);
  assert.match(menu(),/<button id="resource-review" aria-disabled="true" aria-describedby="session-menu-state">/);
  assert.match(menu(),/<button id="resource-download">/);
  await h.click('resource-review');
  assert.equal(h.dialog(),'');
  assert.equal(workspaceReads,1);
 }finally{
  pendingResponse.resolve({ok:false,status:409,json:async()=>({error:'Версия игры изменилась'})});
 }
 await tick();
 h.api.paint();
 assert.match(menu(),/<button id="resource-review">/);
 await h.click('resource-review');
 assert.match(h.dialog(),/Архив|архив/);
 assert.equal(workspaceReads,2);
});


test('server denial retains queued resources but disables further changes and never restores cached authority',async()=>{
 const local=memory(),session=memory();let denied=false,writes=0;
 const fetch=async(url,options)=>{
  if(options.method==='POST')writes++;
  return denied?{ok:false,status:403,json:async()=>({error:'Denied'})}:response(payload(0));
 };
 const h=harness(local,session,fetch,undefined,undefined,true);
 await h.api.boot();denied=true;
 h.api.resourceDelta({kind:'hp'},-1,h.api.snapshotKey());
 const menu=()=>h.get('session-menu-content').innerHTML;
 assert.match(menu(),/<button id="resource-send" aria-disabled="true" aria-describedby="session-menu-state">/);
 await tick();
 h.api.paint();
 assert.equal(h.api.canResource(),false);assert.equal(h.state().hp,27);
 assert.match(menu(),/<span id="session-menu-state">Сервер отклонил изменение по правам доступа/);
 assert.match(menu(),/<button id="resource-send" aria-disabled="true" aria-describedby="session-menu-state">/);
 assert.match(menu(),/<button id="resource-download">Скачать очередь<\/button>/);
 await h.click('resource-send');
 assert.equal(writes,1);
 const next=harness(local,session,fetch,undefined,undefined,true);await next.api.boot();assert.equal(next.api.canResource(),false);assert.equal(next.api.readyToDisplay(),false);assert.ok([...local.values.keys()].some(k=>k.startsWith('skaz-resource-v1:')));
});

test('a permission denial after a conflict invalidates the previously mounted snapshot key',async()=>{
 const responses=[409,403];
 let writes=0;
 const h=harness(memory(),memory(),async(url,options)=>{
  if(options.method==='POST'){
   const status=responses[writes++];
   return {ok:false,status,json:async()=>({error:'Изменение не сохранено'})};
  }
  return response(payload(0));
 },undefined,undefined,true);
 await h.api.boot();
 h.api.resourceDelta({kind:'hp'},-1,h.api.snapshotKey());
 await tick();
 assert.equal(h.api.resourceConflictInContext(),true);
 const key=h.api.snapshotKey();
 await h.api.flushResources();
 assert.equal(writes,2);
 assert.equal(h.api.resourceConflictInContext(),false);
 assert.equal(h.api.canResource(),false);
 assert.notEqual(h.api.snapshotKey(),key);
});
test('late queue reads cannot replace an editor or archive a dismissed review',async()=>{
 for(const phase of ['open','accept'])for(const exit of ['other dialog','closed','reopened','late failure']){
  if(exit==='closed'&&phase==='open')continue;
  const local=memory(),pending=Promise.withResolvers();
  let hold=false,reads=0;
  const h=harness(local,memory(),async(url,options)=>{
   if(options.method)throw new Error('offline');
   if(hold){reads++;return pending.promise;}
   return response({...payload(0),permissions:permissionFixture('player')});
  },undefined,undefined,true);
  await h.api.boot();
  h.api.resourceDelta({kind:'hp'},-2,h.api.snapshotKey());await tick();
  const key=[...local.values.keys()].find(k=>k.startsWith('skaz-resource-v1:'));
  const saved=local.getItem(key),hp=h.state().hp;
  if(phase==='accept')await h.click('resource-review');
  hold=true;
  const accept=h.get('#resource-review-accept');
  const read=phase==='open'?h.click('resource-review'):accept.onclick();
  await tick();
  assert.equal(reads,1);
  if(phase==='accept'){
   assert.equal(accept.getAttribute('aria-busy'),'true');
   await accept.onclick();
   assert.equal(reads,1);
  }
  hold=false;
  if(exit==='closed'&&phase==='accept')h.get('dialog').open=false;
  else if(exit==='reopened')await h.click('resource-review');
  else h.api.settings();
  const current=h.dialog(),messages=h.messages.length;
  if(exit==='late failure')pending.reject(new Error('offline'));
  else pending.resolve(response({...payload(0),permissions:permissionFixture('owner')}));
  await read;
  assert.equal(h.api.access().role,'player');
  assert.equal(h.dialog(),current);
  assert.equal(h.messages.length,messages);
  assert.equal(h.state().hp,hp);
  assert.equal(local.getItem(key),saved);
  assert.equal([...local.values.keys()].some(k=>k.startsWith(key+':archive:')),false);
  if(exit==='reopened'){
   await h.get('#resource-review-accept').onclick();
   assert.equal(h.api.editable(),true);
   assert.equal([...local.values.keys()].filter(k=>k.startsWith(key+':archive:')).length,1);
  }
 }
});
test('explicit queue reconciliation archives exact commands, checks intervening edits and exposes archived copies',async()=>{
 const local=memory(),session=memory();let current=payload(0),offline=false;
 const h=harness(local,session,async(url,options)=>{if(options.method){if(offline)throw new Error('offline');throw new Error('unexpected write');}return response(current);},undefined,undefined,true);
 await h.api.boot();offline=true;h.api.resourceDelta({kind:'hp'},-2,h.api.snapshotKey());await tick();
 const key=[...local.values.keys()].find(k=>k.startsWith('skaz-resource-v1:')),saved=local.getItem(key);
 current={...payload(1),state:{...seed,hp:10}};await h.click('resource-review');assert.match(h.dialog(),/На сервере<\/dt><dd>10\/38<small>Временные · 0/);
 current={...current,revision:2};await h.get('#resource-review-accept').onclick();assert.equal(local.getItem(key),saved);
 await h.click('resource-review');await h.get('#resource-review-accept').onclick();
 assert.equal(h.state().hp,10);assert.equal(h.api.editable(),true);
 assert.deepEqual({...h.messageOptions.at(-1)},{dismissible:true,workspaceTop:true,receiptLabel:'Сверено'});
 const archived=[...local.values.keys()].find(k=>k.startsWith(key+':archive:'));assert.equal(local.getItem(archived),saved);
 h.api.settings();h.get('#saved-drafts').onclick();assert.match(h.dialog(),/Архив очереди/);
});

test('legacy damage to zero still offers queue download and explicit acceptance',async()=>{
 const current={...payload(0),state:{...seed,hp:3,deathSaves:{successes:0,failures:0,status:'alive'}}};
 const h=harness(memory(),memory(),async(url,options)=>{
  if(options.method)throw new Error('offline');
  return response(current);
 },undefined,undefined,true);
 await h.api.boot();
 h.api.resourceDelta({kind:'hp'},-3,h.api.snapshotKey());await tick();
 await h.click('resource-review');
 assert.match(h.dialog(),/Спасброски от смерти · нет данных/);
 assert.match(h.dialog(),/id="resource-review-download"/);
 await h.get('#resource-review-accept').onclick();
 assert.equal(h.state().hp,3);
 assert.equal(h.api.editable(),true);
});
test('a late retry from the failed review cannot replace another dialog or archive the queue',async()=>{
 const local=memory(),pending=Promise.withResolvers();
 let writes=0,reads=0,hold=false;
 const h=harness(local,memory(),async(url,options)=>{
  if(options.method==='POST'){writes++;return {ok:false,status:409,json:async()=>({error:'Конфликт'})};}
  if(hold){reads++;return pending.promise;}
  if(writes)throw new Error('offline');
  return response(payload(0));
 },undefined,undefined,true);
 await h.api.boot();
 h.api.resourceDelta({kind:'slot',level:1},-1,h.api.snapshotKey());await tick();
 const key=[...local.values.keys()].find(k=>k.startsWith('skaz-resource-v1:'));
 const saved=local.getItem(key);
 assert.ok(saved);
 h.get('#session-menu').open=true;
 h.document.activeElement={id:'resource-review'};
 await h.click('resource-review');
 assert.match(h.dialog(),/Не удалось связаться/);
 assert.doesNotMatch(h.dialog(),/resource-review-accept/);
 hold=true;
 const retry=h.get('#resource-review-retry');
 const read=retry.onclick();
 await retry.onclick();
 assert.equal(reads,1);
 assert.equal(retry.getAttribute('aria-busy'),'true');
 h.api.settings();const replacement=h.dialog();
 pending.resolve(response(payload(1)));await read;
 assert.equal(retry.getAttribute('aria-busy'),null);assert.equal(h.dialog(),replacement);
 assert.doesNotMatch(h.dialog(),/resource-review-accept/);
 assert.equal(local.getItem(key),saved);
 assert.equal(writes,1);
});

test('changed review reads again without accepting or archiving until the player confirms the new balances',async()=>{
 const local=memory();
 let current=payload(0),writes=0,offline=false;
 const h=harness(local,memory(),async(url,options)=>{
  if(options.method==='POST'){writes++;return {ok:false,status:409,json:async()=>({error:'Конфликт'})};}
  if(offline)throw new Error('offline');
  return response(current);
 },undefined,undefined,true);
 await h.api.boot();
 h.api.resourceDelta({kind:'slot',level:1},-1,h.api.snapshotKey());await tick();
 const key=[...local.values.keys()].find(k=>k.startsWith('skaz-resource-v1:'));
 const saved=local.getItem(key);
 assert.ok(saved);
 current={...payload(1),state:{...seed,slots:{...seed.slots,1:0}}};
 await h.click('resource-review');
 const accept=()=>h.get('#resource-review-accept').onclick();
 for(const revision of [2,3]){
  current={...current,revision,state:{...seed,slots:{...seed.slots,1:revision}}};
  await accept();
  assert.match(h.messages.at(-1),/Игра изменилась/);
  offline=true;
  await accept();
  assert.match(h.messages.at(-1),/Не удалось связаться/);
  assert.equal(local.getItem(key),saved);
  offline=false;
  await accept();
  assert.ok(h.dialog().includes('На сервере</dt><dd>'+revision+'</dd>'));
  assert.equal(local.getItem(key),saved);
  assert.equal(h.api.pendingCount(),1);
  assert.ok(![...local.values.keys()].some(k=>k.startsWith(key+':archive:')));
 }
 await accept();
 assert.equal(h.api.pendingCount(),0);
 assert.equal(h.state().slots[1],3);
 assert.equal(writes,1);
 assert.deepEqual([...local.values.keys()].filter(k=>k.startsWith(key+':archive:')).map(k=>local.getItem(k)),[saved]);
});

test('a late comparison refresh cannot replace another editor or commit a second click',async()=>{
 for(const exit of ['close','settings','failure']){
  const local=memory(),pending=Promise.withResolvers();
  let current=payload(0),reads=0,hold=false;
  const h=harness(local,memory(),async(url,options)=>{
   if(options.method==='POST')throw new Error('offline');
   if(hold){reads++;return pending.promise;}
   return response(current);
  },undefined,undefined,true);
  await h.api.boot();
  h.api.resourceDelta({kind:'hp'},-2,h.api.snapshotKey());await tick();
  const key=[...local.values.keys()].find(k=>k.startsWith('skaz-resource-v1:'));
  const saved=local.getItem(key);
  assert.ok(saved);
  await h.click('resource-review');
  current=payload(1);
  const button=h.get('#resource-review-accept');
  await button.onclick();
  hold=true;
  const refresh=button.onclick();
  await button.onclick();
  assert.equal(reads,1);
  assert.equal(button.getAttribute('aria-busy'),'true');
  if(exit==='close')h.get('dialog').open=false;
  else h.api.settings();
  const previous=h.dialog(),messages=h.messages.length;
  if(exit==='failure')pending.reject(new Error('offline'));
  else pending.resolve(response(current));
  await refresh;
  assert.equal(h.messages.length,messages);
  assert.equal(h.dialog(),previous);
  assert.equal(local.getItem(key),saved);
  assert.equal(h.api.pendingCount(),1);
 }
});

test('failed queue verification stays in the dialog and retries without another write',async()=>{
 const local=memory();
 let offline=false,writes=0;
 const h=harness(local,memory(),async(url,options)=>{
  if(options.method==='POST'){writes++;return {ok:false,status:409,json:async()=>({error:'Конфликт'})};}
  if(offline)throw new Error('offline');
  return response(payload(writes));
 },undefined,undefined,true);
 await h.api.boot();
 h.api.resourceDelta({kind:'slot',level:1},-1,h.api.snapshotKey());await tick();
 const key=[...local.values.keys()].find(k=>k.startsWith('skaz-resource-v1:'));
 const saved=local.getItem(key);
 assert.ok(saved);
 await h.click('resource-review');
 const accept=h.get('#resource-review-accept');
 offline=true;
 await accept.onclick();
 const options=h.messageOptions.at(-1);
 assert.equal(options.inDialog,true);
 assert.equal(options.dialogTop,true);
 assert.equal(options.dialogAction,accept);
 assert.equal(options.persistent,true);
 assert.equal(local.getItem(key),saved);
 assert.equal(accept.getAttribute('aria-busy'),null);
 offline=false;
 await accept.onclick();
 assert.equal(h.api.editable(),true);
 assert.equal(writes,1);
 assert.ok([...local.values.keys()].some(k=>k.startsWith(key+':archive:')&&local.getItem(k)===saved));
});

test('queue review shows projected slots only for this character and does not send anything',async()=>{
 for(const amount of [1,2,5]){
  let current=payload(0),writes=0;
  const h=harness(memory(),memory(),async(url,options)=>{
   if(options.method==='POST'){writes++;return {ok:false,status:409,json:async()=>({error:'Конфликт'})};}
   return response(current);
  },undefined,undefined,true);
  await h.api.boot();
  for(let i=0;i<amount;i++)h.api.resourceDelta({kind:'slot',level:1},i%2?1:-1,h.api.snapshotKey());
  await tick();
  const prior=writes;
  current={...payload(1),state:{...seed,slots:{...seed.slots,1:0}}};
  await h.click('resource-review');
  assert.match(h.dialog(),/Ячейки 1-го круга/);
  assert.match(h.dialog(),/На сервере<\/dt><dd>0<\/dd>/);
  assert.ok(h.dialog().includes('В очереди браузера '+({1:'1 действие',2:'2 действия',5:'5 действий'})[amount]+'.'));
  current=payload(2,'other');
  await h.click('resource-review');
  assert.doesNotMatch(h.dialog(),/queue-balances/);
  assert.equal(writes,prior);
 }
});

for (const destination of ['library','inventory']) test('queue reconciliation retains '+destination+' only in the same game context', async () => {
  for (const otherGame of [false, true]) {
    let current = payload(0);
    const renders = [];
    const h = harness(memory(), memory(), async (url, options) => {
      if (options.method === 'POST') return {ok:false,status:409,json:async()=>({error:'Conflict'})};
      return response(current);
    }, undefined, undefined, true);
    h.document.body = {dataset:{page:destination}};
    h.setRender((...args) => renders.push(args));
    await h.api.boot();
    h.api.resourceDelta({kind:'hp'}, -2, h.api.snapshotKey());
    await tick();
    assert.equal(h.api.resourceConflictInContext(), true);
    assert.equal(h.api.canResource(), false);

    current = {...payload(2, otherGame ? 'other' : 'first'), state:{...seed,hp:17}};
    await h.click('resource-review');
    await h.get('#resource-review-accept').onclick();
    assert.equal(h.api.resourceConflictInContext(), false);
    assert.equal(h.state().hp, 17);
    assert.deepEqual(structuredClone(renders.at(-1)), otherGame ? [] : ['resources', {resourceSettled:true,removedItemId:undefined}]);
  }
});

test('queue reconciliation applies permissions from the final server read', async () => {
  let current = {...payload(0), permissions:permissionFixture()};
  const h = harness(memory(), memory(), async (url, options) => {
    if (options.method === 'POST') return {ok:false,status:409,json:async()=>({error:'Conflict'})};
    return response(current);
  }, undefined, undefined, true);
  await h.api.boot();
  h.api.resourceDelta({kind:'hp'}, -2, h.api.snapshotKey());
  await tick();

  current = {...current, revision:1};
  await h.click('resource-review');
  current = {...current, permissions:permissionFixture('player', false)};
  await h.get('#resource-review-accept').onclick();
  assert.equal(h.api.pendingCount(), 0);
  assert.equal(h.api.editable(), false);
  assert.equal(h.api.canResource(), false);
});

test('queue reconciliation preserves the active queue when the final server snapshot is invalid', async () => {
  const local = memory();
  let current = payload(0);
  const h = harness(local, memory(), async (url, options) => {
    if (options.method === 'POST') return {ok:false,status:409,json:async()=>({error:'Conflict'})};
    return response(current);
  }, undefined, undefined, true);
  await h.api.boot();
  h.api.resourceDelta({kind:'hp'}, -2, h.api.snapshotKey());
  await tick();

  current = payload(1);
  await h.click('resource-review');
  for (const change of [{characterStats:{abilities:{str:'unknown'}}}, {state:{}}, {state:{...seed,hp:3}}]){
    current = {...payload(1), ...change};
    await h.get('#resource-review-accept').onclick();
    assert.equal(h.api.pendingCount(), 1);
    assert.equal(h.api.resourceConflictInContext(), true);
    assert.ok(![...local.values.keys()].some(key => key.includes(':archive:')));
    assert.match(h.dialog(), /Сверить очередь/);
  }

  current = payload(1);
  await h.get('#resource-review-accept').onclick();
  assert.equal(h.api.pendingCount(), 0);
  assert.equal(h.dialog(), '');
});

test('queue review restores menu focus without overriding an unrelated focus or reused dialog',async()=>{
 const h=harness(memory(),memory(),async(url,options)=>{
  if(options.method)throw new Error('offline');
  return response(payload(0));
 },undefined,undefined,true);
 await h.api.boot();
 h.api.resourceDelta({kind:'hp'},-2,h.api.snapshotKey());
 await tick();

 const {document}=h,body={},dialog=h.get('#dialog'),summary=h.get('#session-menu > summary');
 const trigger={id:'resource-review'},content={},outside={};
 document.body=body;
 dialog.contains=element=>element===content;
 let closeListener,returns=0;
 dialog.addEventListener=(event,callback,options)=>{
  assert.equal(event,'close');
  assert.equal(options.once,true);
  closeListener=callback;
 };
 summary.focus=options=>{
  assert.equal(options.preventScroll,true);
  returns++;
  document.activeElement=summary;
 };
 async function review(){
  document.activeElement=trigger;
  await h.click('resource-review');
  h.get('#resource-review-accept').isConnected=true;
  assert.equal(typeof closeListener,'function');
  return closeListener;
 }

 let close=await review();
 document.activeElement=content;
 close();
 assert.equal(document.activeElement,summary);
 close=await review();
 document.activeElement=outside;
 close();
 assert.equal(document.activeElement,outside);
 close=await review();
 document.activeElement=body;
 h.get('#resource-review-accept').isConnected=false;
 close();
 assert.equal(document.activeElement,body);
 assert.equal(returns,1);
});


test('repeated manual counter buttons need no IDs and reject disabled or stale context before sending',async()=>{
 let current={...payload(0),characterSheet:ownSheet()},writes=[];const h=harness(memory(),memory(),async(url,options)=>{if(!options.method)return response(current);const body=JSON.parse(options.body);writes.push(body);current={...payload(1),characterSheet:ownSheet()};current.characterSheet.counters[0].current=1;return response(current);});await h.api.boot();
 const dataset={counterId:'counter-second-wind',counterDelta:'1',sheetContext:h.api.snapshotKey()};
 await h.click('',dataset,true);assert.equal(writes.length,0);
 await h.click('',dataset);assert.equal(writes.length,1);assert.equal(writes[0].counterId,dataset.counterId);assert.equal(h.api.sheet().counters[0].current,1);
 await h.click('',dataset);assert.equal(writes.length,1);assert.match(h.messages.at(-1),/изменились/);
});

test('inventory retry anchors focus in the page before replacing its contents',async()=>{
 const order=[];let available=false;
 const h=harness(memory(),memory(),async url=>{
  if(url!=='/api/inventory')return response(payload(0));
  order.push('request');
  if(!available)throw new Error('Offline');
  return response({...payload(0),entries:[]});
 });
 await h.api.boot();h.setPage('inventory');await h.api.inventory();
 assert.match(h.pageHtml(),/id="inventory-retry"/);
 h.get('inventory-page').focus=options=>{
  assert.equal(options.preventScroll,true);order.push('focus');
 };
 available=true;await h.get('#inventory-retry').onclick();
 assert.deepEqual(order,['request','focus','request']);
 assert.doesNotMatch(h.pageHtml(),/id="inventory-(?:retry|catalog)"/);assert.match(h.pageHtml(),/class="inventory-grid"/);
});
test('the modal inventory keeps its catalog action and closes when activated',async()=>{
 const h=harness(memory(),memory(),async url=>response(url==='/api/inventory'?{...payload(0),entries:[]}:payload(0)));
 await h.api.boot();
 await h.api.inventory();
 assert.match(h.dialog(),/id="inventory-catalog"/);
 h.get('#inventory-catalog').onclick();
 assert.equal(h.get('dialog').open,false);
});

test('inventory conflict reload restores the current focus anchor without taking focus back from navigation',async()=>{
 for(const movesFocus of [false,true]){
  let latest=false;
  const workspace=Promise.withResolvers(),reading=Promise.withResolvers();
  const h=harness(memory(),memory(),async url=>{
   if(url==='/api/inventory')return response({...payload(1),entries:[]});
   if(!latest)return response(payload(0));
   reading.resolve();
   return workspace.promise;
  });
  await h.api.boot();h.setPage('inventory');await h.api.inventory();
  const anchor=h.get('inventory-page'),button=h.get('#inventory-reload'),nav={id:'another-tab'};
  h.document.body={};
  h.document.activeElement=button;
  let focused=0;
  anchor.id='inventory-page';
  anchor.focus=options=>{
   assert.equal(options.preventScroll,true);
   focused++;
   h.document.activeElement=anchor;
  };
  latest=true;
  const pending=h.get('#inventory-reload').onclick();
  await reading.promise;
  assert.equal(h.document.activeElement,anchor);
  if(movesFocus){
   h.setPage('hero');
   h.document.activeElement=nav;
  }
  h.setRender(()=>{
   if(h.document.activeElement===anchor)h.document.activeElement=h.document.body;
  });
  workspace.resolve(response(payload(1)));
  await pending;
  assert.equal(h.document.activeElement,movesFocus?nav:anchor);
  assert.equal(focused,movesFocus?1:2);
 }
});

test('inventory page prioritizes consumables and charges while actions retain original item identity',async()=>{
 const make=(id,name,info)=>({catalogId:id,quantity:1,entry:{id,name:{ru:name,en:id},item:info,source:{url:'https://example.com',title:'Test',version:'1',terms:'Test'}}});
 const entries=[make('armor','Адамантовый доспех',{type:'armor'}),make('potion','Зелье лечения',{type:'potion'}),make('wand','Волшебная палочка',{type:'wand',charges:{max:7}})];
 const h=harness(memory(),memory(),async url=>response(url==='/api/inventory'?{...payload(0),entries}:payload(0)));
 await h.api.boot();h.setPage('inventory');await h.api.inventory();
 assert.equal(h.dialog(),'');assert.match(h.pageHtml(),/<h2 id="inventory-view"/);assert.match(h.pageHtml(),/class="inventory-pages" hidden/);assert.match(h.pageHtml(),/<option value="required"/);
 assert.ok(h.pageHtml().indexOf('Волшебная палочка')<h.pageHtml().indexOf('Зелье лечения'));
 assert.ok(h.pageHtml().indexOf('Зелье лечения')<h.pageHtml().indexOf('Адамантовый доспех'));
 assert.match(h.pageHtml(),/data-inventory-read="2" aria-label="Описание: Волшебная палочка" aria-describedby="inventory-item-name-2 inventory-item-facts-2 inventory-item-amount-2"/);
 assert.match(h.pageHtml(),/<small id="inventory-item-name-2">wand<\/small>/);
 assert.match(h.pageHtml(),/data-inventory-read="1" aria-label="Описание: Зелье лечения"/);
 assert.match(h.pageHtml(),/data-inventory-remove="1" aria-label="Списать: Зелье лечения"/);
 assert.match(h.pageHtml(),/data-inventory-charges="2" aria-label="Указать заряды: Волшебная палочка"/);
 assert.match(h.pageHtml(),/data-inventory-group="quick" aria-pressed="false">Под рукой <small>2/);
 h.get('[data-inventory-group="other"]').onclick();
 assert.match(h.pageHtml(),/data-inventory-group="other" aria-pressed="true"/);
 assert.match(h.pageHtml(),/data-inventory-read="0" aria-label="Описание: Адамантовый доспех"/);
 assert.doesNotMatch(h.pageHtml(),/data-inventory-read="[12]"/);
 h.get('#inventory-reset').onclick();
 assert.match(h.pageHtml(),/data-inventory-group="all" aria-pressed="true"/);
 h.get('inventory-read-button').dataset.inventoryRead='2';h.get('inventory-read-button').onclick();assert.match(h.dialog(),/Волшебная палочка/);
 await h.get('#inventory-read-back').onclick();assert.equal(h.dialog(),'');assert.match(h.pageHtml(),/Под рукой/);
 h.get('inventory-remove-button').dataset.inventoryRemove='1';h.get('inventory-remove-button').onclick();assert.match(h.dialog(),/Списать: Зелье лечения/);
});

test('mounted inventory retains a matching conflict for reading and accepts no new write',async()=>{
 for(const status of [409,403]){
  let finish;
  let reads=0;
  let writes=0;
  const initial=payload(0);
  const entry={id:'potion',name:{ru:'Тестовое зелье',en:'Potion'},item:{type:'potion'},source:{title:'Test',version:'1',terms:'Test',url:'https://example.com/potion'}};
  const items=[{catalogId:entry.id,quantity:2,entry}];
  const h=harness(memory(),memory(),async(url,options)=>{
   if(url==='/api/workspace')return response(initial);
   if(url==='/api/inventory'){reads++;return response({...initial,entries:items});}
   if(url==='/api/resources/change'){writes++;return new Promise(resolve=>{finish=resolve;});}
   throw Error(url);
  },undefined,undefined,true);
  await h.api.boot();
  h.setPage('inventory');
  const root=h.get('inventory-page');
  root.querySelector=()=>null;
  await h.api.inventory();
  const firstView=h.pageHtml();
  assert.match(firstView,/Тестовое зелье/);
  h.api.resourceDelta({kind:'slot',level:1},-1,h.api.snapshotKey());
  finish({ok:false,status,json:async()=>({error:'Изменение не сохранено'})});
  await tick();

  assert.equal(h.api.canResource(),false);
  assert.throws(()=>h.api.resourceDelta({kind:'slot',level:1},-1,h.api.snapshotKey()),/Игра или доступ изменились/);
  assert.equal(h.api.updateInventoryResources({}),false);
  assert.equal(h.api.updateInventoryResources(root),status===409);
  await tick();
  await assert.rejects(h.api.inventoryData(),/Сначала сохрани черновик/);
  assert.equal(reads,1);
  assert.equal(writes,1);
  if(status===409){
   assert.equal(h.pageHtml(),firstView);
   const button=h.get('inventory-read-button');
   button.dataset.inventoryRead='0';
   button.onclick();
   assert.match(h.dialog(),/Тестовое зелье/);
  }
 }
});

test('inventory page discards late results after leaving the page or changing context',async()=>{
 let resolve,current=payload(0);
 const h=harness(memory(),memory(),async url=>url==='/api/inventory'?new Promise(r=>resolve=r):response(current));
 await h.api.boot();h.setPage('inventory');const pending=h.api.inventory();h.setPage('hero');resolve(response({...payload(0),entries:[]}));await pending;
 assert.match(h.pageHtml(),/Загружаем/);assert.equal(h.dialog(),'');
 h.setPage('inventory');const second=h.api.inventory();current=payload(1,'other');await h.api.boot();resolve(response({...payload(0),entries:[]}));await second;
 assert.match(h.pageHtml(),/Загружаем/);assert.equal(h.dialog(),'');
});

test('background inventory redraw preserves an open dialog and cannot act through stale page handlers',async()=>{
 const h=harness(memory(),memory(),async url=>response(url==='/api/inventory'?{...payload(0),entries:[]}:payload(0)));
 await h.api.boot();h.setPage('inventory');h.api.settings();const settings=h.dialog();
 await h.api.inventory({preserveDialog:true});assert.equal(h.dialog(),settings);assert.match(h.pageHtml(),/Пока пусто/);
 const before=h.pageHtml();h.get('#inventory-reset').onclick();assert.equal(h.pageHtml(),before);assert.match(h.messages.at(-1),/Игра изменилась/);
});

test('play inventory uses one addressed unit, leaves effects manual and rejects stale or nonconsumable controls',async()=>{
 let current=payload(0);const calls=[];const h=harness(memory(),memory(),async(url,options)=>{if(url==='/api/workspace')return response(current);if(url==='/api/inventory'&&!options.method)return response({...current,entries:[]});calls.push(JSON.parse(options.body));current=payload(1);return response(current);});await h.api.boot();
 const item={catalogId:'test:potion',quantity:2,entry:{item:{type:'potion'}}},key=h.api.snapshotKey();await h.api.spendInventoryOne(item,key);assert.equal(calls.length,1);assert.equal(calls[0].catalogId,'test:potion');assert.equal(calls[0].quantity,1);assert.equal(calls[0].characterId,'first-hero');assert.equal(h.state().hp,seed.hp);
 await assert.rejects(h.api.spendInventoryOne(item,key));await assert.rejects(h.api.spendInventoryOne({...item,entry:{item:{type:'armor'}}},h.api.snapshotKey()));assert.equal(calls.length,1);
});

test('quick spend retry offers one undo only for a matching, current confirmation',async()=>{
 for(const scenario of ['retry','missed','later','different','session','permission']){
  const writes=[];
  const h=harness(memory(),memory(),async(url,options)=>{
   if(url==='/api/workspace')return response(payload(0));
   if(url==='/api/inventory')return response({...payload(1),entries:[]});
   writes.push({url,body:JSON.parse(options.body)});
   if(writes.length<=2)throw new TypeError('connection lost');
   if(url==='/api/inventory/undo')return response(payload(2));
   const confirmed=payload(scenario==='later'?2:1,scenario==='different'?'second':'first');
   if(scenario==='session')confirmed.context.sessionId='next';
   if(scenario==='permission')confirmed.permissions=permissionFixture('player',false);
   return response({...confirmed,replayed:scenario!=='missed',affectedContext:payload(0).context});
  });
  await h.api.boot();
  const potion={catalogId:'test:potion',quantity:2,entry:{item:{type:'potion'}}};
  await assert.rejects(h.api.spendInventoryOne(potion,h.api.snapshotKey()));
  await h.click('sync-retry');
  assert.equal(h.undoActions.filter(Boolean).length,0);
  await h.click('sync-retry');
  assert.equal(writes.length,3);
  assert.deepEqual(writes[1],writes[0]);
  assert.deepEqual(writes[2],writes[0]);
  assert.equal(JSON.parse(h.api.snapshotKey()).revision,scenario==='later'?2:1,scenario);
  const actions=h.undoActions.filter(Boolean);
  if(['later','different','session','permission'].includes(scenario)){
   assert.equal(actions.length,0,scenario);
   continue;
  }
  assert.equal(actions.length,1,scenario);
  await actions[0]();
  assert.equal(writes[3].url,'/api/inventory/undo');
  assert.equal(writes[3].body.targetMutationId,writes[0].body.mutationId);
  assert.equal(writes[3].body.expectedRevision,1);
 }
});

test('only consecutive quick spend replays with complete play data can retain the action list',async()=>{
 for(const mode of ['same','later','different','other receipt','no inventory','no book','read only']){
  const renders=[];
  let attempt=0;
  const h=harness(memory(),memory(),async(url)=>{
   if(url==='/api/workspace')return response(payload(0));
   if(++attempt===1)throw new TypeError('no reply');
   const result={...payload(mode==='later'?2:1,mode==='different'?'other':'first'),replayed:true,
    inventory:[],spellbook:[],affectedContext:payload(1,mode==='other receipt'?'other':'first').context};
   if(mode==='no inventory')delete result.inventory;
   if(mode==='no book')delete result.spellbook;
   if(mode==='read only')result.permissions=permissionFixture('player',false);
   return response(result);
  });
  await h.api.boot();
  h.setPage('play');
  h.document.body={dataset:{page:'play'}};
  h.setRender((name,options)=>renders.push([name,options?.removedItemId]));
  const item={catalogId:'test:potion',quantity:1,entry:{item:{type:'potion'}}};
  await assert.rejects(h.api.spendInventoryOne(item,h.api.snapshotKey()));
  await h.click('sync-retry');
  assert.deepEqual(renders,mode==='same'?[['resources',item.catalogId]]:[[undefined,undefined]],mode);
 }
});

test('confirmed retry of a quick inventory undo clears the connection warning without offering another undo',async()=>{
 const writes=[];
 const h=harness(memory(),memory(),async(url,options)=>{
  if(url==='/api/workspace')return response(payload(0));
  writes.push(JSON.parse(options.body));
  if(writes.length===2)throw new TypeError('no reply');
  return response({...payload(writes.length===1?1:2),inventory:[],spellbook:[],replayed:writes.length===3});
 });
 await h.api.boot();
 const potion={catalogId:'test:potion',quantity:1,entry:{item:{type:'potion'}}};
 await h.api.spendInventoryOne(potion,h.api.snapshotKey());
 await h.undoActions.at(-1)();
 assert.match(h.messages.at(-1),/Нет связи/);
 assert.equal(h.messageOptions.at(-1).persistent,true);
 await h.click('sync-retry');
 assert.deepEqual(writes[2],writes[1]);
 assert.equal(writes[1].targetMutationId,writes[0].mutationId);
 assert.equal(h.messages.at(-1),'Операция инвентаря отменена');
 assert.equal(h.undoActions.filter(Boolean).length,1);
});

test('quick spend and undo identify the same item on retries without saving its display name',async()=>{
 const writes=[],local=memory(),session=memory();
 const h=harness(local,session,async(url,options)=>{
  if(url==='/api/workspace')return response(payload(0));
  writes.push(JSON.parse(options.body));
  if(writes.length%2)throw new TypeError('no reply');
  return response({...payload(writes.length/2),inventory:[],spellbook:[],replayed:true});
 });
 await h.api.boot();
 const name='Зелье «Север» & <лёд>';
 const item={catalogId:'test:north',quantity:1,entry:{name:{ru:name},item:{type:'potion'}}};
 const noDisplayName=()=>{
  for(const entry of [...local.values.values(),...session.values.values(),...writes]){
   assert.ok(!JSON.stringify(entry).includes(name));
  }
 };
 await assert.rejects(h.api.spendInventoryOne(item,h.api.snapshotKey()));
 noDisplayName();
 item.entry.name.ru='Другое зелье';
 await h.click('sync-retry');
 assert.deepEqual(writes[1],writes[0]);
 assert.equal(h.messages.at(-1),'−1 · '+name);
 assert.equal(h.messageOptions.at(-1).itemReceipt,name);
 await h.undoActions.at(-1)();
 noDisplayName();
 await h.click('sync-retry');
 assert.deepEqual(writes[3],writes[2]);
 assert.equal(writes[2].targetMutationId,writes[0].mutationId);
 assert.equal(h.messages.at(-1),'Возвращено: '+name);
 assert.equal(h.messageOptions.at(-1).itemReceipt,name);
 noDisplayName();
});

test('quick potion undo addresses only the confirmed spend and expires on the next revision',async()=>{
 const writes=[];
 const h=harness(memory(),memory(),async(url,options)=>{
  if(url==='/api/workspace')return response(payload(0));
  if(url==='/api/inventory')return response({...payload(writes.length),entries:[]});
  writes.push({url,body:JSON.parse(options.body)});
  return response(payload(writes.length));
 });
 await h.api.boot();
 const potion={catalogId:'test:potion',quantity:2,entry:{item:{type:'potion'}}};
 await h.api.spendInventoryOne(potion,h.api.snapshotKey());
 const first=h.undoActions.at(-1);
 assert.equal(h.messageOptions.at(-1).spentItemId,potion.catalogId);
 await h.api.spendInventoryOne({...potion,quantity:1},h.api.snapshotKey());
 const last=h.undoActions.at(-1);
 await first();
 assert.equal(writes.length,2);
 assert.match(h.messages.at(-1),/Игра изменилась/);
 await last();
 assert.equal(writes[2].url,'/api/inventory/undo');
 assert.equal(writes[2].body.targetMutationId,writes[1].body.mutationId);
 assert.equal(writes[2].body.expectedRevision,2);
 assert.equal(writes[2].body.characterId,'first-hero');
 await last();
 assert.equal(writes.length,3);
});

test('play inventory data rejects mismatched revision instead of showing another snapshot',async()=>{
 const h=harness(memory(),memory(),async url=>response(url==='/api/workspace'?payload(0):{...payload(1),entries:[]}));await h.api.boot();await assert.rejects(h.api.inventoryData(),/Игра изменилась/);
});

test('queued charge undo labels use the matching inventory item without changing replay',async()=>{
 const entries=['Посох','Палочка'].map((ru,i)=>({catalogId:'test:wand'+i,quantity:2,chargeCounts:[0,2],
  entry:{id:'test:wand'+i,name:{ru,en:'Wand'},item:{charges:{max:3,recharge:'Dawn'}}}}));
 let offline=false;
 const writes=[];
 const h=harness(memory(),memory(),async(url,options)=>{
  if(offline){
   if(options?.method==='POST')writes.push(JSON.parse(options.body));
   throw Error('offline');
  }
  return response(url==='/api/inventory'?{revision:0,context:payload(0).context,entries}:payload(0));
 },undefined,undefined,true);
 await h.api.boot();
 await h.api.inventory();
 offline=true;
 for(const item of entries){
  h.api.resourceDelta({kind:'charges',catalogId:item.catalogId,unit:1},-1,h.api.snapshotKey());
  await tick();
 }
 await h.click('sync-history-chip');
 for(const item of entries)assert.ok(h.dialog().includes('data-charge-undo>Отменить · '+item.entry.name.ru+' №\u00a02<'));
 assert.equal(h.api.pendingCount(),2);
 assert.deepEqual(writes[0].resource,{kind:'charges',catalogId:'test:wand0',unit:1});
 const attempts=writes.length;
 await h.api.flushResources();
 assert.equal(writes.length,attempts+1);
 assert.deepEqual(writes.at(-1),writes[0]);
});

test('history chip shows durable offline operations without claiming server confirmation',async()=>{
 const local=memory(),session=memory();let offline=false;
 const h=harness(local,session,async()=>{if(offline)throw Error('offline');return response(payload(0));},undefined,undefined,true);
 await h.api.boot();offline=true;h.api.resourceDelta({kind:'hp'},-3,h.api.snapshotKey());await tick();h.api.paint();
 assert.match(h.get('sync-status-caption').textContent,/Ждём ответа · 1/);
 await h.click('sync-history-chip');assert.match(h.dialog(),/28 → 25/);assert.match(h.dialog(),/Ждёт подтверждения сервера/);assert.doesNotMatch(h.dialog(),/data-resource-undo/);
 assert.equal(h.api.pendingCount(),1);assert.equal(h.state().hp,25);
});

test('history queues a linked inverse once and keeps the original command pending',async()=>{
 let offline=false;const h=harness(memory(),memory(),async()=>{if(offline)throw Error('offline');return response(payload(0));},undefined,undefined,true);
 await h.api.boot();offline=true;const hit=h.api.resourceDelta({kind:'hp'},-40,h.api.snapshotKey());await tick();h.api.resourceDelta({kind:'hp'},5,h.api.snapshotKey());await tick();
 await h.click('sync-history-chip');assert.match(h.dialog(),/data-queued-undo/);
 const button=h.get('queued-undo-button');button.dataset.queuedUndo=hit.mutationId;await button.onclick();await tick();
 assert.equal(h.state().hp,33);assert.equal(h.api.pendingCount(),3);await h.click('sync-history-chip');assert.match(h.dialog(),/Отмена · Хиты: 5 → 33/);await button.onclick();assert.equal(h.api.pendingCount(),3);
});

test('active v12 download accepts current export and rejects older schema without claiming success',async()=>{
 for(const version of [11,12]){const h=harness(memory(),memory(),async url=>response(url==='/api/workspace'?payload(0):{app:'skaz-active',schemaVersion:version,source:{context:payload(0).context,revision:0},characterStats:null,characterSheet:null}));await h.api.boot();h.api.settings();await h.get('#export-active').onclick();assert.deepEqual(h.downloads,version===12?['skaz-active-v12.json']:[]);if(version===11)assert.match(h.messages.at(-1),/v12/);}
});


test('enabled advancement downloads v13 without confusing schema version with game revision',async()=>{
 for(const valid of [true,false]){const routes=[],h=harness(memory(),memory(),async url=>{routes.push(url);return response(url==='/api/workspace'?payload(5):{app:'skaz-active',schemaVersion:13,source:{context:payload(5).context,revision:5},characterStats:null,characterSheet:null,...(valid?{advancement:null}:{})});});h.advancementEnabled();await h.api.boot();h.api.settings();await h.get('#export-active').onclick();assert.ok(routes.includes('/api/export/active-v13'));assert.deepEqual(h.downloads,valid?['skaz-active-v13.json']:[]);if(!valid)assert.match(h.messages.at(-1),/история повышения/);}
});

test('session header uses confirmed sequence for unnamed sessions and preserves supplied names',async()=>{
 let current={...payload(0),session:{name:null,playedOn:null},sessionNumber:3};
 const h=harness(memory(),memory(),async()=>response(current));await h.api.boot();assert.equal(h.api.sessionTitle(),'Сессия 3');
 assert.deepEqual({...h.api.currentSession()},{name:'',number:3});
 current={...current,session:{name:'Маяк',playedOn:'2026-11-12'}};await h.api.boot();assert.equal(h.api.sessionTitle(),'Маяк');
 assert.deepEqual({...h.api.currentSession()},{name:'Маяк',number:3});
});

test('Quick Access keeps the current lists read-only on revision conflict and clears them on denial',async()=>{
 for(const status of [409,403]){
  let finish;
  const initial=payload(0);
  const book=[{catalogId:'light',status:'prepared',entry:{id:'light',kind:'spell',name:{ru:'Свет'}}}];
  const items=[{catalogId:'potion',quantity:2,entry:{id:'potion',kind:'item',name:{ru:'Зелье'}}}];
  const fetch=async(url)=>{
   if(url==='/api/workspace')return response({...initial,spellbook:book});
   if(url==='/api/inventory')return response({revision:0,context:initial.context,entries:items});
   if(url==='/api/resources/change')return new Promise(resolve=>{finish=resolve;});
   throw Error(url);
  };
  const h=harness(memory(),memory(),fetch,undefined,undefined,true);
  await h.api.boot();
  assert.equal(h.api.queuedSpellbook().entries[0].catalogId,'light');
  assert.equal(h.api.playResourceLists(),null);
  assert.equal(h.api.playResourceLists({items:false}).book[0].catalogId,'light');
  assert.equal(h.api.playResourceLists({items:false}).items,null);
  assert.equal(h.api.playResourceLists({book:false}),null);

  await h.api.inventoryData();
  h.api.resourceDelta({kind:'slot',level:1},-1,h.api.snapshotKey());
  const projected=h.api.playResourceLists();
  assert.equal(projected.status,'resource-pending');
  assert.equal(projected.book[0].catalogId,'light');
  assert.equal(projected.items[0].quantity,2);
  finish({ok:false,status,json:async()=>({error:'Изменение не сохранено'})});
  await tick();

  assert.equal(h.api.canResource(),false);
  assert.throws(()=>h.api.resourceDelta({kind:'slot',level:1},-1,h.api.snapshotKey()),/Игра или доступ изменились/);
  assert.equal(h.api.queuedSpellbook(),null);
  if(status===409){
   const conflict=h.api.playResourceLists();
   assert.equal(conflict.status,'resource-conflict');
   assert.equal(conflict.book[0].catalogId,'light');
   assert.equal(conflict.items[0].quantity,2);
   assert.equal(h.api.queuedSpellbook({includeConflict:true}).entries[0].catalogId,'light');
   await assert.rejects(h.api.spellbookData(),/Сначала сохрани черновик/);
  }else{
   assert.equal(h.api.queuedSpellbook({includeConflict:true}),null);
   assert.equal(h.api.playResourceLists(),null);
   assert.equal(h.api.playResourceLists({items:false}),null);
  }
 }
});

test('learning policy and legacy spell marks survive offline resource queue reload',async()=>{
 for(const spellLearning of ['known','prepared','spellbook',null]){
 const local=memory(),session=memory();let offline=false;
 const entry={catalogId:'spell-light',status:'prepared',entry:{id:'spell-light',kind:'spell',name:{ru:'Свет'}}};
 const fetch=async()=>{if(offline)throw Error('offline');return response({...payload(0),spellLearning,spellbook:[entry]});};
 let h=harness(local,session,fetch,undefined,undefined,true);await h.api.boot();
 assert.equal(h.api.spellLearningMode(),spellLearning);offline=true;
 h.api.resourceDelta({kind:'hp'},-1,h.api.snapshotKey());await tick();
 assert.equal(h.api.pendingCount(),1);
 h=harness(local,session,fetch,undefined,undefined,true);await h.api.boot();
 assert.equal(h.api.spellLearningMode(),spellLearning);
 const book=await h.api.spellbookData();assert.equal(book.spellLearning,spellLearning);
 assert.equal(book.entries[0].status,'prepared');assert.equal(h.api.pendingCount(),1);
 }
});

test('v14 preview names manual conditions before confirmation and rejects invalid markers without writes',async()=>{
 const {openStore}=await import('../server/store.mjs');const s=openStore(':memory:');s.update({mutationId:randomUUID(),expectedRevision:0,label:'Synthetic',state:{...s.read().state,conditions:{active:['poisoned'],exhaustion:2}}});const file=s.exportActive(14);s.close();
 const calls=[],h=harness(memory(),memory(),async(url,options)=>{if(url==='/api/workspace')return response(payload(0));calls.push(JSON.parse(options.body));return response(payload(1));});await h.api.boot();h.api.settings();
 const invalid=structuredClone(file);invalid.state.conditions.exhaustion=7;await h.get('#import-state').onchange({target:{files:[{size:1000,text:async()=>JSON.stringify(invalid)}]}});assert.equal(calls.length,0);assert.match(h.messages.at(-1),/отметки/);
 await h.get('#import-state').onchange({target:{files:[{size:1000,text:async()=>JSON.stringify(file)}]}});assert.match(h.dialog(),/Ручные состояния: Отравлен, Истощение 2/);assert.match(h.dialog(),/не применяются автоматически/);assert.equal(calls.length,0);await h.get('#confirm-active-import').onclick();assert.deepEqual(calls[0].file.state.conditions,file.state.conditions);
});

test('conditions select v14 download even without enabled advancement',async()=>{
 const current={...payload(4),state:{...seed,conditions:{active:['prone'],exhaustion:0}}},routes=[];
 const h=harness(memory(),memory(),async url=>{routes.push(url);return response(url==='/api/workspace'?current:{app:'skaz-active',schemaVersion:14,source:{context:current.context,revision:4},characterStats:null,characterSheet:null,advancement:null});});await h.api.boot();h.api.settings();await h.get('#export-active').onclick();assert.ok(routes.includes('/api/export/active-v14'));assert.deepEqual(h.downloads,['skaz-active-v14.json']);
});

test('oath spell details are read-only and protection is cleared on a different hero',async()=>{
 let other=false;const calls=[],h=harness(memory(),memory(),async(url,options={})=>{calls.push({url,options});return response({...payload(other?2:1,other?'second':'first'),spellLearning:'prepared',...(other?{}:{advancement:{subclassSpells:[{catalogId:'oath-spell'}]}})});});await h.api.boot();const entry={id:'oath-spell',kind:'spell',name:{ru:'Обряд'},text:'Текст',source:{url:'https://example.invalid/source',title:'Fixture',version:'1',terms:'Fixture'}};h.api.editSpell(entry,'prepared');assert.match(h.dialog(),/Постоянно подготовлено умением класса/);assert.doesNotMatch(h.dialog(),/id="spellbook-form"|value="remove"/);assert.equal(calls.filter(c=>c.options.method==='POST').length,0);other=true;await h.api.refreshAfterAdvancement();h.api.editSpell(entry,'known');assert.match(h.dialog(),/id="spellbook-form"/);assert.match(h.dialog(),/value="remove"/);
});

test('signature permanent preparation retains card artwork, personal art mount and source terms without offering book mutation',async()=>{
 const h=harness(memory(),memory(),async()=>response({...payload(1),alwaysPreparedSpellIds:['signature-spell']})),mounted=[];h.installArt({markup:entry=>'<div data-art="'+entry.id+'"></div>'},{sweep(){},mount:(root,entry)=>mounted.push(entry.id)});await h.api.boot();h.api.editSpell({id:'signature-spell',kind:'spell',name:{ru:'Фирменное'},text:'Rules',source:{url:'https://example.invalid/source',title:'SRD 5.1',version:'2014',terms:'CC BY 4.0',attribution:'Wizards of the Coast',changes:'Translation'}},'prepared');assert.match(h.dialog(),/data-art="signature-spell"/);assert.deepEqual(mounted,['signature-spell']);assert.match(h.dialog(),/CC BY 4.0/);assert.match(h.dialog(),/Wizards of the Coast/);assert.doesNotMatch(h.dialog(),/id="spellbook-form"|value="remove"/);
});

test('class spell protections and unlimited resources survive offline resource projection',async()=>{
 const local=memory(),session=memory();let offline=false;const fetch=async()=>{if(offline)throw Error('offline');return response({...payload(0),alwaysPreparedSpellIds:['oath'],classGrantedSpellIds:['land-bonus'],unlimitedResources:[{name:'Дикий облик',unlimited:true}]});};let h=harness(local,session,fetch,undefined,undefined,true);await h.api.boot();offline=true;h.api.resourceDelta({kind:'hp'},-1,h.api.snapshotKey());await tick();h=harness(local,session,fetch,undefined,undefined,true);await h.api.boot();assert.equal(h.api.unlimitedResources()[0].name,'Дикий облик');assert.equal(h.api.pendingCount(),1);assert.equal(JSON.parse([...local.values.values()].find(v=>v.includes('"baseline"'))).baseline.classGrantedSpellIds[0],'land-bonus');
});
test('Land bonus stays editable but cannot be removed; another hero clears its protection and infinity',async()=>{
 let other=false;
 const h=harness(memory(),memory(),async()=>response({...payload(other?2:1,other?'second':'first'),spellLearning:'prepared',...(other?{}:{classGrantedSpellIds:['land-bonus'],unlimitedResources:[{name:'Дикий облик',unlimited:true}]})}));
 await h.api.boot();
 const entry={id:'land-bonus',kind:'spell',name:{ru:'Заговор Земли'},text:'Rules',source:{url:'https://example.invalid/source',title:'Fixture',version:'2014',terms:'Fixture'}};
 h.api.editSpell(entry,'known');assert.match(h.dialog(),/id="spellbook-form"/);assert.match(h.dialog(),/value="known"/);assert.match(h.dialog(),/value="prepared"/);assert.doesNotMatch(h.dialog(),/value="remove"/);
 const copy=h.api.unlimitedResources();copy[0].name='Changed';assert.equal(h.api.unlimitedResources()[0].name,'Дикий облик');
 other=true;await h.api.refreshAfterAdvancement();assert.deepEqual(Array.from(h.api.unlimitedResources()),[]);h.api.editSpell(entry,'known');assert.match(h.dialog(),/value="remove"/);
});


test('confirmed spell slot marks survive a resource queue reload and clear independently on hero switch',async()=>{
 const local=memory(),session=memory();let offline=false,other=false;
 const fetch=async()=>{
  if(offline)throw Error('offline');
  return response({...payload(other?2:0,other?'second':'first'),...(other?{}:{spellSlotCounterIds:['confirmed-slot']})});
 };
 let h=harness(local,session,fetch,undefined,undefined,true);await h.api.boot();
 assert.equal(h.api.isSpellSlotCounter('confirmed-slot'),true);
 assert.equal(h.api.isSpellSlotCounter('class-wizard-slot-1'),false);
 other=true;await h.api.refreshAfterAdvancement();
 assert.equal(h.api.isSpellSlotCounter('confirmed-slot'),false);
 other=false;await h.api.refreshAfterAdvancement();
 assert.equal(h.api.isSpellSlotCounter('confirmed-slot'),true);
 offline=true;h.api.resourceDelta({kind:'hp'},-1,h.api.snapshotKey());await tick();
 h=harness(local,session,fetch,undefined,undefined,true);await h.api.boot();
 assert.equal(h.api.pendingCount(),1);
 assert.equal(h.api.isSpellSlotCounter('confirmed-slot'),true);
});

test('confirmed class skills survive an offline resource projection and clear on hero switch',async()=>{
 const local=memory(),session=memory(),skills={classId:'bard',level:3,proficiency:2,skills:[{id:'arcana',name:'Магия',ability:'int',rank:'expertise',modifier:5}],jackOfAllTrades:true};let offline=false,other=false;const fetch=async()=>{if(offline)throw Error('offline');return response({...payload(other?2:0,other?'other':'first'),...(other?{}:{classSkills:skills})});};let h=harness(local,session,fetch,undefined,undefined,true);await h.api.boot();assert.equal(h.api.classSkills().skills[0].modifier,5);const copy=h.api.classSkills();copy.skills[0].modifier=100;assert.equal(h.api.classSkills().skills[0].modifier,5);offline=true;h.api.resourceDelta({kind:'hp'},-1,h.api.snapshotKey());await tick();h=harness(local,session,fetch,undefined,undefined,true);await h.api.boot();assert.equal(h.api.classSkills().skills[0].modifier,5);
 // Switching uses a fresh synchronized client; pending mutations must remain scoped.
 offline=false;other=true;const second=harness(memory(),memory(),fetch);await second.api.boot();assert.equal(second.api.classSkills(),null);
});

test('the same live client discards a previous hero skill profile when the next payload omits it',async()=>{
 let other=false;const h=harness(memory(),memory(),async()=>response({...payload(other?2:1,other?'second':'first'),...(other?{}:{classSkills:{skills:[{id:'arcana',modifier:5}]}})}));await h.api.boot();assert.equal(h.api.classSkills().skills[0].modifier,5);other=true;await h.api.refreshAfterAdvancement();assert.equal(h.api.classSkills(),null);
});

test('rogue tools and skill provenance survive offline projection without leaking to another hero',async()=>{
 const local=memory(),session=memory(),profile={classId:'rogue',level:6,proficiency:3,jackOfAllTrades:false,skills:[{id:'stealth',ability:'dex',rank:'expertise',modifier:9}],tools:{id:'thieves-tools',ability:null,rank:'expertise',proficiencyBonus:6}};let offline=false,other=false;const fetch=async()=>{if(offline)throw Error('offline');return response({...payload(other?2:0,other?'other':'first'),...(other?{}:{classSkills:profile})});};let h=harness(local,session,fetch,undefined,undefined,true);await h.api.boot();const copy=h.api.classSkills();copy.tools.proficiencyBonus=100;assert.equal(h.api.classSkills().tools.proficiencyBonus,6);offline=true;h.api.resourceDelta({kind:'hp'},-1,h.api.snapshotKey());await tick();h=harness(local,session,fetch,undefined,undefined,true);await h.api.boot();assert.equal(h.api.classSkills().tools.proficiencyBonus,6);assert.equal(h.api.classSkills().jackOfAllTrades,false);offline=false;other=true;const clean=harness(memory(),memory(),fetch);await clean.api.boot();assert.equal(clean.api.classSkills(),null);
});

test('automatic save origins survive offline projection and clear on another hero',async()=>{
 const local=memory(),session=memory();let offline=false,other=false;const fetch=async()=>{if(offline)throw Error('offline');return response({...payload(other?2:0,other?'other':'first'),...(other?{}:{classSaveBenefits:{classId:'rogue',level:15,saveProficiencies:['wis'],origin:{featureId:'rogue-slippery-mind',acquiredLevel:15}}})});};let h=harness(local,session,fetch,undefined,undefined,true);await h.api.boot();const copy=h.api.classSaveBenefits();copy.saveProficiencies.push('str');assert.equal(h.api.classSaveBenefits().saveProficiencies.length,1);offline=true;h.api.resourceDelta({kind:'hp'},-1,h.api.snapshotKey());await tick();h=harness(local,session,fetch,undefined,undefined,true);await h.api.boot();assert.equal(h.api.classSaveBenefits().saveProficiencies[0],'wis');offline=false;other=true;const fresh=harness(memory(),memory(),fetch);await fresh.api.boot();assert.equal(fresh.api.classSaveBenefits(),null);
});

test('conditional Champion bonuses are copied, survive offline use, and clear in the same client on hero switch',async()=>{
 const local=memory(),session=memory();let offline=false,other=false;
 const fetch=async()=>{if(offline)throw Error('offline');return response({...payload(other?2:0,other?'other':'first'),...(other?{}:{classCheckBenefits:{classId:'fighter',level:7,bonus:2,untrainedAbilities:['str','dex','con'],origin:{name:'Выдающийся атлет',acquiredLevel:7}}})});};
 let h=harness(local,session,fetch,undefined,undefined,true);await h.api.boot();const copy=h.api.classCheckBenefits();copy.bonus=99;copy.untrainedAbilities.push('wis');assert.equal(h.api.classCheckBenefits().bonus,2);assert.equal(h.api.classCheckBenefits().untrainedAbilities.length,3);
 offline=true;h.api.resourceDelta({kind:'hp'},-1,h.api.snapshotKey());await tick();h=harness(local,session,fetch,undefined,undefined,true);await h.api.boot();assert.equal(h.api.classCheckBenefits().bonus,2);
 offline=false;other=true;const live=harness(memory(),memory(),fetch);other=false;await live.api.boot();assert.equal(live.api.classCheckBenefits().bonus,2);other=true;await live.api.refreshAfterAdvancement();assert.equal(live.api.classCheckBenefits(),null);
});

test('cached spellbook derives permanent preparation from the current hero and retains it offline',async()=>{
 const local=memory(),session=memory();let offline=false,other=false;
 const fetch=async()=>{if(offline)throw Error('offline');return response({...payload(other?2:1,other?'second':'first'),spellLearning:'prepared',alwaysPreparedSpellIds:other?[]:['oath'],spellbook:[{catalogId:'oath',status:'prepared'},{catalogId:'ordinary',status:'prepared',alwaysPrepared:true}]});};
 let h=harness(local,session,fetch,undefined,undefined,true);await h.api.boot();let book=await h.api.spellbookData();assert.equal(book.entries[0].alwaysPrepared,true);assert.equal(book.entries[1].alwaysPrepared,undefined);book.entries[0].alwaysPrepared=false;assert.equal((await h.api.spellbookData()).entries[0].alwaysPrepared,true);
 offline=true;h.api.resourceDelta({kind:'hp'},-1,h.api.snapshotKey());await tick();h=harness(local,session,fetch,undefined,undefined,true);await h.api.boot();assert.equal((await h.api.spellbookData()).entries[0].alwaysPrepared,true);
 const fresh=harness(memory(),memory(),fetch,undefined,undefined,true);offline=false;await fresh.api.boot();other=true;await fresh.api.boot();assert.equal((await fresh.api.spellbookData()).entries[0].alwaysPrepared,undefined);
});


test('manual ability31 can save without agreement and retries the same optional agreement after response loss',async()=>{
 const calls=[],local=memory(),session=memory();let current=payload(0),lose=false;
 const transport=async(url,options)=>{if(options.method){calls.push(options.body);current={...payload(current.revision+1),characterStats:JSON.parse(options.body).stats};if(lose)throw Error('lost reply');}return response(current);};
 const h=harness(local,session,transport);await h.api.boot();h.click('edit-stats');statsValues(h,{dex:'31'});
 await h.get('#stats-form').onsubmit({preventDefault(){}});assert.match(h.dialog(),/Проверить характеристики/);assert.equal(calls.length,0);
 h.get('[data-rule-agree="0"]').checked=false;await h.get('#stats-warning-save').onclick();
 assert.equal(JSON.parse(calls[0]).stats.abilities.dex,31);assert.deepEqual(JSON.parse(calls[0]).stats.ruleAcknowledgements,[]);
 h.click('edit-stats');statsValues(h,{dex:'31'});await h.get('#stats-form').onsubmit({preventDefault(){}});
 h.get('[data-rule-agree="0"]').checked=true;h.get('[data-rule-note="0"]').value='Synthetic table agreement';lose=true;
 await h.get('#stats-warning-save').onclick();assert.equal(calls.length,2);assert.equal(h.api.editable(),false);
 const pending=calls[1],reload=harness(local,session,async(url,options)=>{if(options.method)calls.push(options.body);return response(current);});
 await reload.api.boot();await reload.click('sync-retry');assert.equal(calls[2],pending);
 assert.equal(reload.api.stats().ruleAcknowledgements[0].note,'Synthetic table agreement');
});

test('manual deviations select v15 export and importing v15 retains the chosen values',async()=>{
 const current={...payload(0),characterStats:{...manualStats(),abilities:{...manualStats().abilities,dex:31},ruleAcknowledgements:[]}},calls=[];
 const file={app:'skaz-active',schemaVersion:15,ruleset:'5e-2014',scope:'active-game',source:{context:current.context,revision:0},state:seed,session:{title:'Synthetic'},characterStats:current.characterStats,characterSheet:null,advancement:null,inventory:[],spellbook:[],quests:[],places:[],proposals:[],catalog:{entries:[]}};
 const h=harness(memory(),memory(),async(url,options)=>{calls.push(url);return response(url==='/api/export/active-v15'?file:current);});
 await h.api.boot();h.api.settings();await h.get('#export-active').onclick();assert.ok(calls.includes('/api/export/active-v15'));assert.deepEqual(h.downloads,['skaz-active-v15.json']);
 await h.get('#import-state').onchange({target:{files:[{size:1500,text:async()=>JSON.stringify(file)}]}});assert.ok(h.dialog().includes('31'));
});


test('saving identical agreed stats ignores the server property order',async()=>{
 const rules=createRequire(import.meta.url)('../client/profile-rules.js');
 const stats={...manualStats(),abilities:{...manualStats().abilities,dex:32}};
 const ruleAcknowledgements=[rules.acknowledge(rules.warnings({stats})[0],'Synthetic agreement')];
 const current={...payload(0),characterStats:{ruleAcknowledgements,...stats}};
 const calls=[];
 const h=harness(memory(),memory(),async(url,options)=>{
  if(options.method)calls.push(JSON.parse(options.body));
  return response(current);
 });
 await h.api.boot();
 h.click('edit-stats');
 statsValues(h,{dex:'32'});
 await h.get('#stats-form').onsubmit({preventDefault(){}});
 assert.deepEqual(calls,[]);
 assert.equal(h.messages.at(-1),'Характеристики уже сохранены');
});

test('unchanged agreed deviation saves unrelated stats directly but explicit agreement editor can remove it',async()=>{
 const rules=createRequire(import.meta.url)('../client/profile-rules.js');
 let stats={...manualStats(),abilities:{...manualStats().abilities,dex:32}};
 stats.ruleAcknowledgements=[rules.acknowledge(rules.warnings({stats})[0],'Synthetic agreement')];
 let current={...payload(0),characterStats:stats};const calls=[];
 const h=harness(memory(),memory(),async(url,options)=>{if(options.method){calls.push(JSON.parse(options.body));current={...current,revision:current.revision+1,characterStats:calls.at(-1).stats};}return response(current);});
 await h.api.boot();h.click('edit-stats');statsValues(h,{dex:'32',armorClass:'17'});
 await h.get('#stats-form').onsubmit({preventDefault(){}});
 assert.equal(calls.length,1);assert.equal(calls[0].stats.armorClass,17);assert.equal(calls[0].stats.ruleAcknowledgements[0].note,'Synthetic agreement');
 assert.equal(h.dialog(),'');
 h.click('edit-stats');statsValues(h,{dex:'32',armorClass:'17'});await h.get('#stats-agreements').onclick();
 assert.match(h.dialog(),/Проверить характеристики/);h.get('[data-rule-agree="0"]').checked=false;
 await h.get('#stats-warning-save').onclick();assert.equal(calls.length,2);assert.equal(calls[1].stats.abilities.dex,32);assert.deepEqual(calls[1].stats.ruleAcknowledgements,[]);
});

test('changed agreed facts still require a nonblocking warning before saving',async()=>{
 const rules=createRequire(import.meta.url)('../client/profile-rules.js');
 const stats={...manualStats(),abilities:{...manualStats().abilities,dex:32}};
 stats.ruleAcknowledgements=[rules.acknowledge(rules.warnings({stats})[0],'Synthetic agreement')];
 let calls=0;const h=harness(memory(),memory(),async(url,options)=>{if(options.method)calls++;return response({...payload(0),characterStats:stats});});
 await h.api.boot();h.click('edit-stats');statsValues(h,{dex:'33'});await h.get('#stats-form').onsubmit({preventDefault(){}});
 assert.equal(calls,0);assert.match(h.dialog(),/Ловкость: 33/);assert.doesNotMatch(h.dialog(),/Согласовано с мастером\.<\/p>/);
});

test('profile recovery refuses opening new editors without changing saved data or resource permissions',async()=>{
 const local=memory(),h=harness(local,memory(),async()=>{throw Error('No request expected');},{onLine:true});
 const permissions={character:h.api.can('character'),resource:h.api.canResource()};
 h.profileRecovery();const before=h.state(),stored=[...local.values];
 assert.equal(h.api.profileEditorsAvailable(),false);
 h.click('edit-stats');h.click('edit-sheet');
 assert.equal(h.dialog(),'');assert.deepEqual(h.state(),before);assert.deepEqual([...local.values],stored);
 assert.deepEqual({character:h.api.can('character'),resource:h.api.canResource()},permissions);
 assert.ok(h.messages.some(message=>message.includes('временно отключены')));
});

test('pending history shows actual manual counter overflow and linked undo after reload',async()=>{
 const local=memory(),session=memory();let offline=false;
 const snapshot={...payload(0),characterSheet:{ruleset:'5e-2014',ancestry:'',className:'Synthetic',subclass:'',level:2,counters:[{id:'counter-history',name:'Synthetic',current:8,max:7}]}};
 const fetch=async()=>{if(offline)throw Error('offline');return response(snapshot);};
 let h=harness(local,session,fetch,undefined,undefined,true);await h.api.boot();offline=true;
 const spend=h.api.resourceDelta({kind:'counter',counterId:'counter-history'},-1,h.api.snapshotKey());await tick();
 await h.click('sync-history-chip');const undo=h.get('queued-undo-button');undo.dataset.queuedUndo=spend.mutationId;await undo.onclick();await tick();
 assert.equal(h.api.sheet().counters[0].current,8);assert.equal(h.api.pendingCount(),2);
 await h.click('sync-history-chip');assert.match(h.dialog(),/7 → 8/);assert.doesNotMatch(h.dialog(),/7 → 7/);
 h=harness(local,session,fetch,undefined,undefined,true);await h.api.boot();await h.click('sync-history-chip');assert.match(h.dialog(),/7 → 8/);assert.equal(h.api.pendingCount(),2);
});

test('unreadable committed resource response keeps a friendly queue message and replays exactly after reload',async()=>{
 const local=memory(),session=memory(),commands=[],ids=new Set();let revision=0,hp=28,broken=true,offline=false;
 const fetch=async(url,options)=>{
  if(offline)throw new TypeError('Failed to fetch internal detail');
  if(url==='/api/resources/change'){
   commands.push(options.body);const c=JSON.parse(options.body);
   if(!ids.has(c.mutationId)){ids.add(c.mutationId);revision++;hp+=c.delta;}
   if(broken)return {ok:true,status:200,json:async()=>{throw new SyntaxError('Unexpected token internal body');}};
  }
  return response({...payload(revision),state:{...seed,hp}});
 };
 let h=harness(local,session,fetch,undefined,undefined,true);await h.api.boot();
 h.api.resourceDelta({kind:'hp'},-1,h.api.snapshotKey());await tick();h.api.paint();
 assert.match(h.get('session-menu-content').innerHTML,/Не удалось прочитать ответ сервера/);assert.match(h.get('session-menu-content').innerHTML,/Очередь сохранена/);assert.doesNotMatch(h.get('session-menu-content').innerHTML,/Unexpected token|SyntaxError|internal body/);
 assert.equal(h.api.pendingCount(),1);assert.equal(h.state().hp,27);
 offline=true;h=harness(local,session,fetch,undefined,undefined,true);await h.api.boot();assert.equal(h.api.pendingCount(),1);assert.equal(h.state().hp,27);
 offline=false;broken=false;await h.api.flushResources();assert.equal(h.api.pendingCount(),0);assert.equal(h.state().hp,27);assert.equal(ids.size,1);assert.equal(commands.length,2);assert.equal(commands[0],commands[1]);
});
test('malformed error bodies preserve denial and conflict statuses without restoring cached authority',async()=>{
 for(const status of [401,403,404,409])for(const nullBody of [false,true]){
  let bad=false;const h=harness(memory(),memory(),async()=>bad?{ok:false,status,json:async()=>{if(nullBody)return null;throw new SyntaxError('private proxy body');}}:response(payload(0)),undefined,undefined,true);
  await h.api.boot();bad=true;h.api.resourceDelta({kind:'hp'},-1,h.api.snapshotKey());await tick();h.api.paint();
  assert.equal(h.api.pendingCount(),1);assert.equal(h.api.canResource(),false,'HTTP '+status);assert.equal(h.api.editable(),false);assert.equal(h.state().hp,27);
  assert.doesNotMatch(h.get('session-menu-content').innerHTML,/private proxy body|Cannot read|SyntaxError/);
  assert.match(h.get('session-menu-content').innerHTML,status===401?/Войди/:status===409?/изменились/:/доступ|прав/);
 }
});
test('network and empty successful responses are readable while explicit server conflicts keep their message',async()=>{
 for(const kind of ['network','empty','conflict']){
  let bad=false;const fetch=async()=>{if(!bad)return response(payload(0));if(kind==='network')throw new TypeError('Failed to fetch internal');if(kind==='empty')return {ok:true,status:200,json:async()=>null};return {ok:false,status:409,json:async()=>({error:'Synthetic conflict detail'})};};
  const h=harness(memory(),memory(),fetch,undefined,undefined,true);await h.api.boot();bad=true;h.api.resourceDelta({kind:'hp'},-1,h.api.snapshotKey());await tick();h.api.paint();
  const html=h.get('session-menu-content').innerHTML;assert.equal(h.api.pendingCount(),1);assert.doesNotMatch(html,/Failed to fetch|Cannot read/);
  assert.match(html,kind==='network'?/Не удалось связаться/:kind==='empty'?/Не удалось прочитать/:/Synthetic conflict detail/);
 }
});

test('inventory reflow keeps reading near a spent item and never transfers a write action to a neighbour',async()=>{
 for(const control of ['remove','delta','read']){
  let entries=['a','b','c'].map(catalogId=>({catalogId,quantity:1,entry:{kind:'item',name:{ru:catalogId,en:catalogId},item:{type:'potion'}}}));
  const h=harness(memory(),memory(),async url=>url==='/api/workspace'?response(payload(0)):
   response({...payload(0),entries:structuredClone(entries),undo:null}),undefined,undefined,true);
  await h.api.boot();
  h.setPage('inventory');
  const root=h.get('inventory-page');
  const focused=[];
  const row=i=>({dataset:{inventoryIndex:String(i)},querySelector:selector=>({
   focus:()=>focused.push([i,selector])
  })});
  const oldRows=[row(0),row(1),row(2)],newRows=[row(0),row(1)];
  const button={
   isConnected:true,dataset:control==='delta'?{inventoryDelta:'-1'}:{},
   closest:selector=>selector==='[data-inventory-index]'?oldRows[1]:selector.includes('[data-inventory-'+control+']')?button:null
  };
  root.querySelector=()=>null;
  root.querySelectorAll=selector=>selector==='[data-inventory-index]'?(button.isConnected?oldRows:newRows):[];
  await h.api.inventory({preserveDialog:true});
  h.document.activeElement=button;
  Object.defineProperty(root,'innerHTML',{get:()=>'<h2 id="inventory-view"></h2>',set:()=>{button.isConnected=false;}});
  entries.splice(1,1);
  assert.equal(h.api.updateInventoryResources(root),true);
  await tick();
  assert.deepEqual(focused,[[1,'button[data-inventory-read]']],control);
 }
});

test('a resource update retains same inventory markup, binds the confirmed revision and clears denied access',async()=>{
 let current=payload(0),finish;
 let entries=[{catalogId:'potion',quantity:2,entry:{kind:'item',name:{ru:'Зелье',en:'Potion'},item:{type:'potion'}}}];
 const fetch=async(url)=>{
  if(url==='/api/workspace')return response(current);
  if(url==='/api/inventory')return response({...current,entries:structuredClone(entries),undo:null});
  if(url==='/api/resources/change')return new Promise(resolve=>{finish=resolve;});
  throw Error(url);
 };
 const h=harness(memory(),memory(),fetch,undefined,undefined,true);
 await h.api.boot();
 h.setPage('inventory');
 const root=h.get('inventory-page');
 root.querySelector=()=>null;
 root.querySelectorAll=()=>[];
 await h.api.inventory({preserveDialog:true});
 root.innerHTML+='<!-- art already mounted -->';
 const mounted=root.innerHTML;
 const oldSearch=h.get('#inventory-search').onsubmit;
 h.api.resourceDelta({kind:'slot',level:1},-1,h.api.snapshotKey());
 assert.equal(h.api.updateInventoryResources(root),true);
 assert.equal(root.innerHTML,mounted);

 const state=structuredClone(current.state);
 state.slots[1]--;
 current={...payload(1),state};
 finish(response(current));
 await tick();
 assert.equal(h.api.updateInventoryResources(root),true);
 await tick();
 assert.equal(root.innerHTML,mounted);
 assert.notEqual(h.get('#inventory-search').onsubmit,oldSearch);

 const amount={textContent:'2 шт.'},facts={innerHTML:'Требование настройки не указано'};
 const retainedRow={dataset:{inventoryIndex:'0'},querySelector:selector=>
  ({'.inventory-item-quantity':amount,'.inventory-item-facts':facts})[selector]};
 root.querySelectorAll=selector=>selector==='[data-inventory-index]'?[retainedRow]:[];
 entries=[{...entries[0],quantity:1}];
 assert.equal(h.api.updateInventoryResources(root),true);
 await tick();
 assert.equal(amount.textContent,'1 шт.');
 assert.equal(root.innerHTML,mounted);
 assert.equal(h.api.updateInventoryResources({}),false);

 h.api.resourceDelta({kind:'slot',level:1},-1,h.api.snapshotKey());
 finish({ok:false,status:403,json:async()=>({error:'Доступ отозван'})});
 await tick();
 assert.equal(h.api.updateInventoryResources(root),false);
 await h.api.inventory({preserveDialog:true});
 assert.doesNotMatch(root.innerHTML,/Зелье/);
 assert.match(root.innerHTML,/Инвентарь доступен после подключения/);
});


test('late history preserves a newer screen or dialog and still opens on a fresh request',async()=>{
 for(const change of ['page','round-trip','dialog']){
  let resolveHistory,delay=true;
  const row={mutationId:'history-target',label:'Confirmed resource update',createdAt:'2026-11-28T00:00:00Z',changes:[],canUndo:false};
  const h=harness(memory(),memory(),async url=>{
   if(url==='/api/workspace')return response(payload(0));
   if(!delay)return response({changes:[row]});
   return new Promise(resolve=>{resolveHistory=()=>resolve(response({changes:[row]}));});
  });
  h.document.body={dataset:{page:'play'}};
  h.setRouteVersion(0);
  await h.api.boot();
  const open=h.click('play-health-history');
  assert.equal(typeof resolveHistory,'function');
  if(change==='page')h.document.body.dataset.page='inventory';
  else if(change==='round-trip')h.setRouteVersion(2);
  else{h.get('dialog').open=true;h.get('dialog-content').firstElementChild={};}
  resolveHistory();await open;
  assert.equal(h.dialog(),'');
  assert.deepEqual(h.messages,[]);
  delay=false;
  await h.click('play-health-history');
  assert.match(h.dialog(),/Confirmed resource update/);
 }
});

test('a newer history refresh supersedes a pending scope change in either reply order',async()=>{
 for(const order of ['older-first','newer-first']){
  const older=Promise.withResolvers(),newer=Promise.withResolvers();
  const history=label=>response({changes:[{mutationId:label,label,createdAt:'2026-11-28T00:00:00Z',changes:[],canUndo:false}]});
  const scopes=[];
  const h=harness(memory(),memory(),url=>{
   if(url==='/api/workspace')return response(payload(0));
   scopes.push(url);
   if(scopes.length===1)return history('Initial');
   return url.endsWith('scope=all')?older.promise:newer.promise;
  });
  await h.api.boot();
  await h.click('sync-history-chip');
  const changeScope=h.get('#history-scope').onclick();
  const refresh=h.get('#history-refresh').onclick();
  assert.deepEqual(scopes,['/api/history?scope=session','/api/history?scope=all','/api/history?scope=session']);
  if(order==='newer-first'){newer.resolve(history('Newest'));await refresh;}
  older.resolve(history('Obsolete'));await changeScope;
  assert.doesNotMatch(h.dialog(),/Obsolete/);
  if(order==='older-first'){
   assert.match(h.dialog(),/Initial/);
   newer.resolve(history('Newest'));await refresh;
  }
  assert.match(h.dialog(),/Newest/);
  assert.match(h.dialog(),/Показать все сессии/);
  assert.deepEqual(h.messages,[]);
 }
});

test('a whitespace-only map title reports field validity and saves only after input changes', async () => {
  const writes = [];
  const h = harness(memory(), memory(), (url, options) => {
    if (url === '/api/places' && options?.method === 'POST') {
      writes.push(JSON.parse(options.body));
      return response(payload(1));
    }
    return response(payload(0));
  });
  await h.api.boot();
  h.api.editPlace();
  const field = h.get('#place-title');
  let input;
  let reported;
  Object.assign(field, {
    value: '   ',
    setCustomValidity(message) { this.validationMessage = message; },
    addEventListener(type, callback, options) {
      assert.equal(type, 'input');
      assert.equal(options.once, true);
      input = callback;
    },
    reportValidity() { reported = this.validationMessage; },
  });
  const form = h.get('#place-form');
  await form.onsubmit({ preventDefault() {} });
  assert.equal(reported, 'Введи название места');
  assert.equal(writes.length, 0);
  assert.equal(field.value, '   ');
  assert.equal(h.get('dialog').open, true);

  field.value = '  Тихая пристань  ';
  input();
  assert.equal(field.validationMessage, '');
  await form.onsubmit({ preventDefault() {} });
  assert.equal(writes.length, 1);
  assert.equal(writes[0].place.title, 'Тихая пристань');
});

test('quest editor only returns to its original list dialog when its caller still owns the view', async () => {
  for (const origin of ['workspace', 'list', 'list navigated', 'list dialog replaced']) {
    const gate = Promise.withResolvers();
    let revision = 0;
    let reads = 0;
    const h = harness(memory(), memory(), async (url, options) => {
      if (url === '/api/quests') {
        if (options?.method === 'POST') {
          await gate.promise;
          return response(payload(++revision));
        }
        reads++;
        return response({ revision, context: payload(revision).context, quests: [] });
      }
      return response(payload(revision));
    });
    await h.api.boot();
    h.setRouteVersion(0);
    if (origin === 'workspace') h.api.editQuest();
    else {
      await h.click('open-quests');
      await tick();
      assert.match(h.dialog(), /Задания кампании/);
      await h.get('#new-quest').onclick();
    }
    h.get('#quest-title').value = 'Зажечь маяк';
    const save = h.get('#quest-form').onsubmit({ preventDefault() {} });
    if (origin === 'list navigated') h.setRouteVersion(1);
    if (origin === 'list dialog replaced') {
      h.get('#dialog').open = true;
      h.get('#dialog-content').firstElementChild = { id: 'settings' };
      h.get('#dialog').open = false;
    }
    gate.resolve();
    await save;

    assert.equal(revision, 1, origin);
    assert.equal(reads, origin === 'workspace' ? 0 : origin === 'list' ? 2 : 1, origin);
    assert.equal(h.dialog().includes('Задания кампании'), origin === 'list', origin);
  }
});

test('quest creation and editing both refresh the current quest list without replacing search controls', async () => {
  for (const edit of [true,false]) {
    const renders = [];
    const h = harness(memory(), memory(), async (url, options) => {
      if (url === '/api/quests' && options?.method === 'POST') return response(payload(1));
      return response(payload(0));
    });
    await h.api.boot();
    h.document.body = { dataset: { page: 'quests' } };
    h.setRender((name, options) => renders.push([name, options?.resourceSettled]));
    h.api.editQuest(edit ? { id:'quest-existing', title:'Маяк', description:'', status:'active', steps:[] } : null);
    h.get('#quest-title').value = 'Зажечь маяк';
    await h.get('#quest-form').onsubmit({ preventDefault() {} });
    assert.deepEqual(renders, [['resources', true]]);
  }
});

test('a confirmed quest write on Magic requests a retained render only with a matching spellbook snapshot', async () => {
  for (const freshSpellbook of [true, false]) {
    const gate = Promise.withResolvers();
    const renders = [];
    const h = harness(memory(), memory(), async (url, options) => {
      if (url === '/api/quests' && options?.method === 'POST') {
        await gate.promise;
        return response({ ...payload(1), ...(freshSpellbook ? { spellbook: [] } : {}) });
      }
      return response(payload(0));
    });
    await h.api.boot();
    h.document.body = { dataset: { page: 'quests' } };
    h.setRender((name, options) => renders.push([name, options?.resourceSettled]));
    h.api.editQuest();
    h.get('#quest-title').value = 'Зажечь маяк';
    const save = h.get('#quest-form').onsubmit({ preventDefault() {} });
    h.document.body.dataset.page = 'spells';
    gate.resolve();
    await save;

    assert.deepEqual(renders, freshSpellbook ? [['resources', true]] : [[undefined, undefined]]);
  }
});

test('a section write refreshes the current catalog in place only for a new consecutive revision', async () => {
  for (const {revision, replayed, retained} of [
    { revision: 1, replayed: false, retained: true },
    { revision: 1, replayed: true, retained: false },
    { revision: 2, replayed: false, retained: false },
  ]) {
    const gate = Promise.withResolvers();
    const renders = [];
    const h = harness(memory(), memory(), async (url, options) => {
      if (url === '/api/places' && options?.method === 'POST') {
        await gate.promise;
        return response({ ...payload(revision), replayed });
      }
      return response(payload(0));
    });
    await h.api.boot();
    h.document.body = { dataset: { page: 'map' } };
    h.setRender((name, options) => renders.push([name, options?.resourceSettled]));
    h.api.editPlace();
    h.get('#place-title').value = 'Берег маяка';
    const save = h.get('#place-form').onsubmit({ preventDefault() {} });
    h.document.body.dataset.page = 'library';
    gate.resolve();
    await save;

    assert.deepEqual(renders, retained ? [['resources', true]] : [[undefined, undefined]]);
  }
});

for(const operation of ['charges','remove','add','undo']){
 for(const destination of ['library','spells']){
  test(`a late inventory ${operation} confirmation preserves ${destination} only for a consistent new snapshot`,async()=>{
   const responses=[
    {label:'consecutive',revision:1,spellbook:[],retained:true},
    {label:'replay',revision:1,replayed:true,spellbook:[],retained:false},
    {label:'skipped revision',revision:2,spellbook:[],retained:false},
    {label:'different game',revision:1,campaignId:'other',spellbook:[],retained:false},
    ...(destination==='spells'?[{label:'missing spellbook',revision:1,retained:false}]:[]),
   ];
   for(const {label,revision,campaignId,replayed,spellbook,retained} of responses){
    const gate=Promise.withResolvers(),renders=[],writes=[];
    const postUrl=operation==='add'?'/api/inventory':'/api/inventory/'+operation;
    const wand={catalogId:'test:wand',quantity:1,chargeCounts:[null],entry:{id:'test:wand',name:{ru:'Палочка',en:'Wand'},item:{charges:{max:7,recharge:'Вручную'}}}};
    const potion={catalogId:'test:potion',quantity:1,entry:{item:{type:'potion'}}};
    const h=harness(memory(),memory(),async(url,options)=>{
     if(url===postUrl&&options?.method==='POST'){
      writes.push(JSON.parse(options.body));
      await gate.promise;
      return response({...payload(revision,campaignId),replayed,...(spellbook?{spellbook}:{})});
     }
     if(url==='/api/inventory')return response({revision:0,context:payload(0).context,entries:[],undo:{mutationId:'target-operation',label:'Списание'}});
     return response(payload(0));
    });
    await h.api.boot();
    const origin=['add','undo'].includes(operation)?'inventory':'play';
    h.setPage(origin);
    h.document.body={dataset:{page:origin}};
    h.setRender((name,options)=>renders.push([name,options?.resourceSettled]));
    let save;
    if(operation==='charges'){
     h.api.editCharges(wand,{fromQuickAccess:true});
     h.get('#charges-unit').value='0';
     h.get('#charges-operation').value='set';
     h.get('#charges-amount').value='2';
     save=h.get('#charges-form').onsubmit({preventDefault(){}});
    }else if(operation==='remove'){
     save=h.api.spendInventoryOne(potion,h.api.snapshotKey());
    }else if(operation==='add'){
     h.api.addInventory(inventoryEntry);
     h.get('#inventory-quantity').value='1';
     save=h.get('#inventory-add-form').onsubmit({preventDefault(){}});
    }else{
     await h.api.inventory();
     save=h.get('#inventory-undo').onclick();
    }
    h.setPage(destination);
    h.document.body.dataset.page=destination;
    gate.resolve();
    await save;
    assert.equal(writes.length,1,label);
    assert.equal(writes[0].expectedRevision,0,label);
    assert.deepEqual(renders,retained?[['resources',true]]:[[undefined,undefined]],label);
   }
  });
 }
}

test('a live section form permits only a read of the in-page inventory during its save', async () => {
  for (const sectionForm of [true, false]) {
    const gate = Promise.withResolvers();
    let reads = 0;
    const h = harness(memory(), memory(), async (url, options) => {
      if (url === '/api/places' || options?.method === 'PUT') {
        await gate.promise;
        return response(payload(1));
      }
      if (url === '/api/inventory') {
        reads++;
        return response({ revision: 0, context: payload(0).context, entries: [], undo: null });
      }
      return response(payload(0));
    });
    await h.api.boot();
    let saving;
    if (sectionForm) {
      h.api.editPlace();
      h.get('#place-title').value = 'Берег маяка';
      saving = h.get('#place-form').onsubmit({ preventDefault() {} });
    } else {
      saving = h.api.commit(payload(0).state, 'Редактирование профиля');
    }

    h.setPage('inventory');
    await h.api.inventory({ preserveDialog: true });
    assert.equal(reads, sectionForm ? 1 : 0);
    assert.equal(h.api.can('character'), false);

    gate.resolve();
    await saving;
  }
});

test('stale manual class and level confirmations cannot write or displace a newer dialog',async()=>{
 const writes=[];
 const h=harness(memory(),memory(),async(url,options)=>{
  if(options.method)writes.push(url);
  return response(payload(writes.length));
 });
 const event={preventDefault(){}};
 await h.api.boot();
 for(const kind of ['focusClass','focusLevel']){
  h.setPage('hero');
  h.setRouteVersion(0);
  h.editSheet({[kind]:true});
  sheetFields(h);
  const oldSubmit=h.get('#sheet-form').onsubmit;
  oldSubmit(event);
  const oldConfirm=h.get('#sheet-confirm').onclick;
  const oldBack=h.get('#sheet-back').onclick;
  assert.match(h.dialog(),/id="sheet-confirm"/);

  h.setPage('play');
  h.setRouteVersion(1);
  h.api.settings();
  const newer=h.dialog();
  oldSubmit(event);
  oldBack();
  await oldConfirm();
  assert.equal(h.dialog(),newer);
  assert.deepEqual(writes,[]);
 }
});

test('advancement statistics draft and review remain bound to their original route',async()=>{
 const writes=[];
 const h=harness(memory(),memory(),async(url,options)=>{
  if(options.method)writes.push(url);
  return response(payload(writes.length));
 });
 const event={preventDefault(){}};
 await h.api.boot();
 h.setPage('hero');
 h.setRouteVersion(0);
 h.api.editStats({focusFirstAbility:true});
 assert.match(h.dialog(),/id="stats-form"[^>]*data-close-on-route-change/);
 statsValues(h,{dex:'32'});
 const draft=h.get('#stats-form').onsubmit;
 await draft(event);
 assert.match(h.dialog(),/class="stats-review"[^>]*data-close-on-route-change/);
 const revise=h.get('#stats-warning-back').onclick;
 const submit=h.get('#stats-warning-save').onclick;
 revise();
 assert.match(h.dialog(),/id="stats-form"[^>]*data-close-on-route-change/);
 await h.get('#stats-form').onsubmit(event);
 const closedReview=h.get('#stats-warning-save').onclick;

 h.setPage('play');
 h.setRouteVersion(1);
 h.api.settings();
 const newer=h.dialog();
 await draft(event);
 revise();
 await submit();
 await closedReview();
 assert.equal(h.dialog(),newer);
 assert.deepEqual(writes,[]);

 h.api.editStats();
 assert.doesNotMatch(h.dialog(),/data-close-on-route-change/);
});

test('campaign reads classify a mismatched response context as a conflict', async () => {
 const h=harness(memory(),memory(),url=>{
  if(url==='/api/workspace')return response(payload(5));
  assert.equal(url,'/api/campaign-people/person-test/history?beforePosition=7');
  return response({context:payload(5,'different').context,changes:[]});
 });
 h.document.body={dataset:{campaignPeople:'enabled'}};
 await h.api.boot();
 const scope=h.api.campaignApi.scope();
 await assert.rejects(h.api.campaignApi.history(scope,'person-test',7),{status:409,message:'Выбрана другая кампания.'});
 assert.equal(h.api.campaignApi.scope().key,scope.key);
});

test('ordinary spell save closes its dialog while the nested reader can keep it open',async()=>{
 for(const keepReader of [false,true]){
  const calls=[];
  const h=harness(memory(),memory(),async(path,options={})=>{
   if(path==='/api/workspace')return response(payload(2));
   assert.equal(path,'/api/spellbook');
   calls.push(JSON.parse(options.body));
   return response({...payload(3),spellbook:[]});
  });
  await h.api.boot();
  h.api.settings();
  const dialog=h.dialog();
  await h.api.setSpell({id:'test:spell',kind:'spell'},'known',h.api.snapshotKey(),{keepReader});
  assert.equal(h.dialog(),keepReader?dialog:'');
  assert.equal(calls.length,1);
  assert.equal(calls[0].catalogId,'test:spell');
  assert.equal(calls[0].expectedRevision,2);
  assert.equal(calls[0].status,'known');
  assert.ok(!Object.hasOwn(calls[0],'keepReader'));
 }
});

test('active import preview explains missing feat cards without counting duplicate or manual acquisitions',async()=>{
 const {openStore}=await import('../server/store.mjs');
 const {templateStats}=await import('../server/character-stats.mjs');
 const {reviewedFeatReferences}=await import('../server/catalog.mjs');
 const {advancementView}=await import('../server/class-advancement-view.mjs');
 const source=openStore(':memory:',{classAdvancement:true,featWrites:true});
 const grapplerId='legacy:2014:mechanic:feat-grappler',alertId='legacy:2014:mechanic:feat-alert';
 const command=extra=>({mutationId:randomUUID(),expectedRevision:source.read().revision,characterId:source.read().context.characterId,...extra});
 let file;
 try{
  source.saveCharacterStats(command({stats:templateStats}));
  source.saveCharacterSheet(command({sheet:{ruleset:'5e-2014',ancestry:'',className:'fighter',subclass:'',level:5,counters:[]}}));
  source.catalog.installBundled({version:source.catalog.previewBundled().version});
  source.catalog.importEntries({schemaVersion:1,entries:reviewedFeatReferences().filter(entry=>[grapplerId,alertId].includes(entry.id))},{apply:true,withBundledLinks:true});
  for(const [fromLevel,feat] of [[5,{catalogId:grapplerId}],[6,null],[7,{catalogId:grapplerId,agreedWithGm:true}],
   [8,null],[9,null],[10,null],[11,{catalogId:alertId}],[12,null],[13,{name:'Страж перевала',agreedWithGm:true}]]){
   const view=advancementView(source.read(),'fighter',id=>source.catalog.lookup(new URLSearchParams({id})).entry);
   source.advanceCharacter(command({classId:'fighter',fromLevel,hpMethod:'fixed',hpRoll:null,
    choices:feat?{[view.plan.choices.find(row=>row.kind==='ability-score-improvement-or-feat').id]:{feat}}:{},reviewedFeatures:view.plan.requiresFeatureReview}));
  }
  file=source.exportActive(16);
 }finally{source.close();}
 assert.equal(file.advancement.events.filter(row=>row.feat?.catalogId===grapplerId).length,2);
 const calls=[];
 const h=harness(memory(),memory(),async(url,options)=>{
  if(url==='/api/workspace')return response(payload(3));
  calls.push({url,body:JSON.parse(options.body)});
  return response(payload(4,'new'));
 });
 h.advancementEnabled();
 await h.api.boot();
 const choose=async chosen=>{
  h.api.settings();
  await h.get('#import-state').onchange({target:{files:[{size:1900,text:async()=>JSON.stringify(chosen)}]}});
 };
 for(const version of [13,14,15,16]){
  const missing={...file,schemaVersion:version,catalog:{schemaVersion:1,entries:file.catalog.entries.filter(row=>row.id===alertId)}};
  await choose(missing);
  assert.match(h.dialog(),/Черты без вложенных карточек: 1/);
  assert.match(h.dialog(),/Записи о них сохранятся/);
  assert.match(h.dialog(),/если проверенные карточки уже есть в справочнике/);
  assert.equal(calls.length,0);
 }
 await choose(file);
 assert.doesNotMatch(h.dialog(),/Черты без вложенных карточек/);
 const legacy={...file,catalog:{schemaVersion:1,entries:[]}};
 await choose(legacy);
 assert.match(h.dialog(),/Черты без вложенных карточек: 2/);
 assert.equal(calls.length,0);
 await h.get('#confirm-active-import').onclick();
 assert.equal(calls[0].url,'/api/import/active');
 assert.deepEqual(calls[0].body.file,legacy);
 assert.equal(calls.length,1);
});


test('multiclass data settings report a missing card from the legacy ledger',async()=>{
 const context=payload(4).context;
 const catalogId='legacy:2014:mechanic:feat-alert';
 const fixture={app:'skaz-multiclass-transfer-draft',schemaVersion:7,
  game:{app:'skaz-active',schemaVersion:16,ruleset:'5e-2014',scope:'active-game',source:{context,revision:4},
   state:structuredClone(seed),characterStats:null,characterSheet:null,advancement:null,
   inventory:[],spellbook:[],quests:[],places:[],proposals:[],catalog:{schemaVersion:1,entries:[]}},
  classGraph:{classes:[{classId:'fighter'},{classId:'bard'}],
   legacyLedger:{events:[{feat:{catalogId,agreedWithGm:true}}]}}};
 const h=harness(memory(),memory(),url=>{
  if(url==='/api/workspace')return response({...payload(4),multiclassProfile:{classes:fixture.classGraph.classes}});
  assert.equal(url,'/api/export/game-multiclass');
  return response(fixture);
 });
 h.advancementEnabled();
 h.get('#confirm-active-import').parentElement={before(){}};
 await h.api.boot();
 h.api.settings();
 await h.get('#export-active').onclick();
 assert.deepEqual(h.downloads,['skaz-game-multiclass.json']);
 assert.equal(h.messages.at(-1),'Черты в файле. Нет карточек: 1.');
 assert.equal(h.messageOptions.at(-1).inDialog,true);

 const input=h.get('#import-state');
 await input.onchange({target:{files:[new Blob([JSON.stringify(fixture)])]}});
 assert.match(h.dialog(),/Черты без вложенных карточек: 1/);
});

test('active download reports missing feat cards only after downloading and keeps unrelated dialogs silent',async()=>{
 const context=payload(4).context;
 const alertId='legacy:2014:mechanic:feat-alert';
 const fixture={app:'skaz-active',schemaVersion:13,source:{context,revision:4},
  characterSheet:null,characterStats:null,advancement:{events:[
   {feat:{catalogId:alertId,agreedWithGm:true}},
   {feat:{catalogId:alertId,agreedWithGm:false}},
   {feat:{name:'Страж дороги',agreedWithGm:false}},
  ]},catalog:{schemaVersion:1,entries:[]}};
 const current=structuredClone(fixture);
 const delayed=Promise.withResolvers();
 let pendingResponse=null;
 const h=harness(memory(),memory(),url=>url==='/api/workspace'?response(payload(4)):pendingResponse||response(current));
 h.advancementEnabled();
 await h.api.boot();
 h.api.settings();
 await h.get('#export-active').onclick();
 assert.deepEqual(h.downloads,['skaz-active-v13.json']);
 assert.equal(h.messages.at(-1),'Черты в файле. Нет карточек: 1.');
 assert.equal(h.messageOptions.at(-1).inDialog,true);
 assert.equal(h.messageOptions.at(-1).error,undefined);

 current.catalog.entries.push({id:alertId,kind:'mechanic',mechanic:{category:'feat'}});
 const notes=h.messages.length;
 await h.get('#export-active').onclick();
 assert.deepEqual(h.downloads,['skaz-active-v13.json','skaz-active-v13.json']);
 assert.equal(h.messages.length,notes);

 pendingResponse=delayed.promise;
 const download=h.get('#export-active').onclick();
 h.api.settings();
 delayed.resolve(response(fixture));
 await download;
 assert.equal(h.downloads.length,3);
 assert.equal(h.messages.at(-1),'Черты в файле. Нет карточек: 1.');
 assert.equal(h.messageOptions.at(-1).inDialog,false);
});

test('sheet review keeps limit and excess decisions independent by ID across a correction',async()=>{
 const linked={id:'feat-lucky-12345678',name:'Моя удача',current:2,max:3};
 const data={characterSheet:{...ownSheet(),counters:[linked]},featLimitWritesEnabled:true,
  classFeats:[{catalogId:'legacy:2014:mechanic:feat-lucky',name:'Везунчик',chargeCounterId:linked.id}],
  featCounterMaxima:[{counterId:linked.id,maximum:3}]};
 const calls=[];
 const h=harness(memory(),memory(),async(url,options)=>{
  if(!options.method)return response({...payload(0),...data});
  const body=JSON.parse(options.body);
  calls.push(body);
  return response({...payload(1),...data,characterSheet:body.sheet});
 });
 await h.api.boot();
 h.click('edit-sheet-resources');
 const review=current=>{
  sheetFields(h);
  h.get('#counter-name-0').value=linked.name;
  h.get('#counter-current-0').value=String(current);
  h.get('#counter-max-0').value='5';
  h.get('#sheet-form').onsubmit({preventDefault(){}});
 };
 review(6);
 assert.match(h.dialog(),/Остаток · Моя удача: 6/);
 assert.match(h.dialog(),/Максимум · Моя удача: 5/);
 assert.equal(h.dialog().split('Обычный максимум 3').length,2);
 for(const i of [0,1]){
  h.get('[data-rule-agree="'+i+'"]').checked=true;
  h.get('[data-rule-note="'+i+'"]').value=i?'Лимит по решению мастера':'Остаток';
 }
 h.get('#sheet-back').onclick();
 review(0);
 assert.doesNotMatch(h.dialog(),/Остаток · Моя удача/);
 assert.match(h.dialog(),/data-rule-agree="0" checked/);
 assert.match(h.dialog(),/Лимит по решению мастера/);
 assert.equal(calls.length,0);
 h.get('[data-rule-agree="0"]').checked=true;
 h.get('[data-rule-note="0"]').value='Лимит по решению мастера';
 await h.get('#sheet-confirm').onclick();
 assert.equal(calls.length,1);
 assert.deepEqual(calls[0].sheet.ruleAcknowledgements.map(row=>[row.key,row.note]),[['feat-limit:'+linked.id,'Лимит по решению мастера']]);
});

test('stats revision carries the note for the exact score and requires explicit confirmation again',async()=>{
 const calls=[];
 const h=harness(memory(),memory(),async(url,options)=>{
  if(options.method)calls.push(options.body);
  return response(payload(0));
 });
 await h.api.boot();
 h.click('edit-stats');
 const review=async dex=>{
  statsValues(h,{dex});
  await h.get('#stats-form').onsubmit({preventDefault(){}});
 };
 await review('31');
 h.get('[data-rule-agree="0"]').checked=true;
 h.get('[data-rule-note="0"]').value='На время похода';
 const focused=[];
 h.get('stats-dex').focus=()=>focused.push('dex');
 h.get('#stats-warning-back').onclick();
 assert.deepEqual(focused,['dex']);
 await review('31');
 assert.match(h.dialog(),/data-rule-agree="0" checked/);
 assert.match(h.dialog(),/На время похода/);
 h.get('#stats-warning-back').onclick();
 await review('32');
 assert.doesNotMatch(h.dialog(),/На время похода|data-rule-agree="0" checked/);
 assert.deepEqual(calls,[]);
});

test('counter review distinguishes an unknown proficiency maximum from a stored zero',async()=>{
 const id='synthetic-flexible-limit';
 const counter={id,name:'Особый запас',max:6,current:5};
 const calls=[];
 const data={characterSheet:{...ownSheet(),level:21,counters:[counter]},
  classFeats:[{name:'Дар цветного дракона',chargeCounterId:id}],
  featCounterMaxima:[{counterId:id,maximum:null}],proficiencyFeatCounterIds:[id],featLimitWritesEnabled:true};
 const h=harness(memory(),memory(),async(url,options)=>{
  if(!options.method)return response({...payload(0),...data});
  const body=JSON.parse(options.body);
  calls.push(body);
  return response({...payload(1),...data,characterSheet:body.sheet});
 });
 await h.api.boot();
 h.click('edit-sheet-resources');
 assert.match(h.dialog(),/Обычный максимум неизвестен/);
 assert.doesNotMatch(h.dialog(),/рассчитан по мастерству|Обычный максимум 0/);
 sheetFields(h);
 h.get('#sheet-level').value='21';
 h.get('#counter-name-0').value=counter.name;
 h.get('#counter-current-0').value='0';
 h.get('#counter-max-0').value='0';
 h.get('#sheet-form').onsubmit({preventDefault(){}});
 assert.match(h.dialog(),/Обычный максимум неизвестен/);
 assert.doesNotMatch(h.dialog(),/Максимум · Особый запас/);
 await h.get('#sheet-confirm').onclick();
 assert.deepEqual(calls[0].sheet.counters,[{...counter,max:0,current:0}]);
});

test('late resource conflict replaces only the visible resource notice outside play',async()=>{
 for(const [status,active,expected] of [[409,true,/Сверить очередь/],[403,true,/доступ/i],[409,false,null],[503,true,null]]){
  let finish;
  const h=harness(memory(),memory(),async url=>{
   if(url==='/api/workspace')return response(payload(0));
   if(url==='/api/resources/change')return new Promise(resolve=>{finish=resolve;});
   throw Error(url);
  },undefined,undefined,true);
  await h.api.boot();
  h.api.resourceDelta({kind:'slot',level:1},-1,h.api.snapshotKey());
  h.document.body={dataset:{page:'spells'}};
  h.get('#toast').matches=selector=>active&&selector==='.show[data-resource-notice="pending"]';
  const count=h.messages.length;
  finish({ok:false,status,json:async()=>({error:'Ошибка записи'})});
  await tick();
  assert.equal(h.api.pendingCount(),1);
  assert.equal(h.api.canResource(),status===503);
  assert.equal(h.messages.length,count+Number(Boolean(expected)));
  if(expected){
   assert.match(h.messages.at(-1),expected);
   assert.equal(h.messageOptions.at(-1).error,true);
   assert.equal(h.messageOptions.at(-1).resourceProblem,true);
  }
 }
});

test('a late sheet save keeps catalog input only for the next revision of the same workspace',async()=>{
 for(const [name,reply] of [
  ['single',payload(1)],['replay',{...payload(1),replayed:true}],
  ['other',payload(1,'second')],['gap',payload(2)]
 ]){
  const initial={...payload(0),characterSheet:{...ownSheet(),level:9,counters:[]}};
  const receipt=Promise.withResolvers();
  const h=harness(memory(),memory(),async(url,options)=>options.method?receipt.promise:response(initial));
  await h.api.boot();
  h.editSheet({focusLevel:true});
  sheetFields(h);
  h.get('#sheet-level').value='10';
  h.get('#sheet-form').onsubmit({preventDefault(){}});
  const sent=h.get('#sheet-confirm').onclick();
  h.document.body={dataset:{page:'library'}};
  const renders=[];
  h.setRender((change,options)=>renders.push([change,options?.resourceSettled]));
  receipt.resolve(response({...reply,characterSheet:{...initial.characterSheet,level:10}}));
  await sent;
  if(name==='other'){
   // The draft belongs to the original workspace. Reject a reply for another game.
   assert.equal(h.api.sheet().level,9);
   assert.equal(h.api.sheetSaveStatus(),'pending');
   assert.deepEqual(renders,[]);
   continue;
  }
  assert.equal(h.api.sheet().level,10,name);
  assert.deepEqual(renders,name==='single'?[['resources',true]]:[[undefined,undefined]],name);
 }
});

test('adding from a catalog card keeps the original dialog open through confirmation and retry',async()=>{
 for(const retry of [false,true]){
  const writes=[];
  const h=harness(memory(),memory(),async(url,options={})=>{
   if(url==='/api/workspace')return response(payload(3));
   if(url==='/api/inventory'&&!options.method)return response({revision:4,context:payload(4).context,entries:[]});
   writes.push(JSON.parse(options.body));
   if(retry&&writes.length===1)return {ok:false,status:503,json:async()=>({error:'Ответ потерян'})};
   return response(payload(4));
  });
  await h.api.boot();h.setPage('library');h.setRouteVersion(3);
  h.api.addInventory(inventoryEntry);
  const closed=h.dialogCloses();
  h.get('#inventory-quantity').value='2';
  const submit=()=>h.get('#inventory-add-form').onsubmit({preventDefault(){}});
  await submit();
  if(retry){
   assert.match(h.dialog(),/inventory-add-form/);
   await submit();
   assert.deepEqual(writes[1],writes[0]);
  }
  assert.equal(writes.length,retry?2:1);
  assert.equal(h.dialogCloses(),closed);
  assert.match(h.dialog(),/inventory-view/);
 }
});
