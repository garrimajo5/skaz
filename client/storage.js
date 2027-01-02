// Transport is separate from the UI. A failed request never looks like a saved change.
const SkazStorage = (() => {
  const demo = location.protocol === 'file:';
  const draftPrefix = kind => typeof SkazAccount === 'undefined' ? (kind==='pending'?'skaz-pending-v1:':kind==='entity-form'?'skaz-entity-form-v1:':'skaz-proposal-form-v1:') : SkazAccount.prefix(kind);
  let tabId;
  try {
    tabId = sessionStorage.getItem('skaz-tab-id') || crypto.randomUUID();
    sessionStorage.setItem('skaz-tab-id', tabId);
  } catch { tabId = crypto.randomUUID(); }
  let pendingKey = draftPrefix('pending') + tabId;
  let tabClaim;
  function claimTab() {
    if (tabClaim) return tabClaim;
    if (typeof navigator === 'undefined' || !navigator.locks?.request) return Promise.resolve();
    // Duplicating a browser tab copies sessionStorage. Keep its queue with the
    // original tab and assign the duplicate a fresh identity before any request.
    tabClaim = new Promise(resolve => {
      const claim = () => navigator.locks.request('skaz-window:' + tabId, { ifAvailable: true }, lock => {
        if (!lock) {
          tabId = crypto.randomUUID(); pendingKey = draftPrefix('pending') + tabId;
          try { sessionStorage.setItem('skaz-tab-id', tabId); } catch {}
          claim(); return;
        }
        resolve();
        // The browser releases this lock when the document is destroyed.
        return new Promise(() => {});
      }).catch(() => resolve());
      claim();
    });
    return tabClaim;
  }
  let status = demo ? 'demo' : 'loading';
  let revision = 0;
  let privateServer = false, permissions = null, characterStats=null,characterSheet=null;
  const baseStats={abilities:{str:8,dex:14,con:14,int:12,wis:10,cha:18},armorClass:14,initiative:2,speed:30};
  function normalizedSheet(value){if(value===undefined||value===null)return null;if(typeof SkazCharacterSheet==='undefined')throw new Error('Редактор ручного листа не загрузился');const {runeShaper,highSorcery,adeptSpells,touchedSpells,initiateSpells,cartomancer,...sheet}=value;return SkazCharacterSheet.validate(sheet);}
  const retryableWriteFailure=code=>!code||code===429||code>=500;
  // Persist only the refusal code. Keep the server explanation in this tab.
  const sheetRefusals=new WeakMap();
  function startSheetSave(sheet,key,formDraftKey){
    if(key!==snapshotKey()||!can('character'))throw new Error('Игра или права изменились');
    const command={operation:'character-sheet',mutationId:crypto.randomUUID(),expectedRevision:revision,characterId:activeContext.characterId,sheet:normalizedSheet(sheet),...(formDraftKey?{formDraftKey}:{})};
    pending=command;
    rememberDraft();
    let lastFailure;
    async function send(){
      try{return await sendPending();}
      catch(error){lastFailure=error;throw error;}
    }
    const sameAttempt=()=>pending===command&&key===snapshotKey();
    const canRetry=()=>lastFailure&&sameAttempt()&&status==='pending'&&!command.permissionDenied&&
      retryableWriteFailure(lastFailure.status);
    const canReviewCurrent=()=>Boolean(lastFailure)&&sameAttempt()&&['conflict','denied','pending'].includes(status)&&!canRetry();
    return {result:send(),canRetry,canReviewCurrent,
      reviewCurrent:()=>canReviewCurrent()&&reviewCurrentData(command),
      async retry(){
      if(!canRetry())throw new Error('Эта запись больше не ожидает повтора.');
      return send();
    }};
  }
  async function saveSheet(sheet,key,formDraftKey){return startSheetSave(sheet,key,formDraftKey).result;}
  async function changeCounter(counterId,delta,key){if(resourceQueue&&!demo)return resourceDelta({kind:'counter',counterId},delta,key);if(key!==snapshotKey()||!can('character')||!characterSheet)throw new Error('Игра или права изменились');pending={operation:'character-sheet-counter',mutationId:crypto.randomUUID(),expectedRevision:revision,characterId:activeContext.characterId,counterId,delta};rememberDraft();return sendPending();}
  function normalizedStats(value){
    if(value===undefined||value===null)return null;
    if(!value||Array.isArray(value)||Object.keys(value).sort().join()!==["abilities","armorClass","initiative","speed",...(Object.hasOwn(value,"ruleAcknowledgements")?["ruleAcknowledgements"]:[])].sort().join()||!value.abilities||Object.keys(value.abilities).sort().join()!==["str","dex","con","int","wis","cha"].sort().join()||Object.values(value.abilities).some(n=>!Number.isSafeInteger(n)||n<1)||![["armorClass",0,100],["initiative",-20,40],["speed",0,1000]].every(([k,min,max])=>Number.isSafeInteger(value[k])&&value[k]>=min&&value[k]<=max))throw new Error("Сервер вернул неверные характеристики");
    return SkazProfileRules.reconcile({stats:value}).stats;
  }
  const permissionKeys=['character','shared','manageCampaign','catalog','newCampaign','select','import','history','export','members'];
  const individual=()=>typeof SkazAccount!=='undefined' && Boolean(SkazAccount.userId);
  let spellLearning=null,alwaysPreparedIds=new Set(),classGrantedIds=new Set(),unlimitedResources=[],classSkills=null,classSaveBenefits=null,classCheckBenefits=null,classFeats=[];
  let spellSlotCounterIds=new Set(),boundClassCounterIds=new Set(),characterBiography={};
  let runeShaper=null,highSorcery=null,adeptSpells=[],touchedSpells=[],initiateSpells=[],cartomancer=null;
  let featCounterRules=new Map(),featLimitWrites=false;
  let featShortRestAvailable=false,initiativeFeatCounterIds=new Set(),featCounterIds=[],proficiencyFeatCounterIds=new Set();
  let wizardBookMarks=new Map(),castSources=[],slotChoices=[],hasWizard=false;
  function spellSources(catalogId){
    return advancementEnabled()?castSources.filter(row=>row.catalogId===catalogId):[];
  }
  async function castPreview(catalogId,sourceKey,key){
    const characterId=activeContext?.characterId;
    const valid=()=>key===snapshotKey()&&canResource()&&resourceContextMatches()&&!resourceQueue.length&&
      spellSources(catalogId).some(row=>row.sourceKey===sourceKey);
    if(!valid())throw Error('Дождись сохранения и открой заклинание заново');
    const query=new URLSearchParams({version:'1',characterId,expectedRevision:String(revision),catalogId,sourceKey});
    const result=await request('/api/resources/multiclass-cast?'+query);
    if(!valid()||result.version!==1||result.characterId!==characterId||result.revision!==revision||
       result.catalogId!==catalogId||result.sourceKey!==sourceKey)throw Error('Игра изменилась. Открой заклинание заново');
    return result;
  }
  let multiclassClassLabel=null,multiclassHistory=false,requiresLevelReview=false;
  const multiclassTransferApp='skaz-multiclass-transfer-draft';
  const isMulticlassTransfer=file=>file?.app===multiclassTransferApp;
  function adoptPermissions(payload){
    if(payload.state)characterBiography=payload.characterBiography??{};
    multiclassClassLabel=typeof payload.multiclassClassLabel==='string'?payload.multiclassClassLabel:null;
    requiresLevelReview=payload.multiclassProfile?.requiresLevelReview===true;
    multiclassHistory=Array.isArray(payload.multiclassProfile?.classes)&&payload.multiclassProfile.classes.length>0;
    classCheckBenefits=payload.classCheckBenefits?structuredClone(payload.classCheckBenefits):null;
    classSaveBenefits=payload.classSaveBenefits?structuredClone(payload.classSaveBenefits):null;
    classFeats=Array.isArray(payload.classFeats)?structuredClone(payload.classFeats):[];
    runeShaper=payload.runeShaper??null;
    highSorcery=payload.highSorcery??null;
    adeptSpells=Array.isArray(payload.adeptSpells)?payload.adeptSpells:[];
    touchedSpells=Array.isArray(payload.touchedSpells)?payload.touchedSpells:[];
    initiateSpells=Array.isArray(payload.initiateSpells)?payload.initiateSpells:[];
    cartomancer=payload.cartomancer??null;
    featShortRestAvailable=payload.featShortRestAvailable===true;
    initiativeFeatCounterIds=new Set(payload.initiativeFeatCounterIds??[]);
    proficiencyFeatCounterIds=new Set(payload.proficiencyFeatCounterIds??[]);
    const featNames=new Map(classFeats.flatMap(feat=>{
      const ids=feat.chargeCounterId?[feat.chargeCounterId]:Object.values(feat.chargeCounters??{});
      return ids.map(id=>[id,feat.name]);
    }));
    featCounterIds=[...featNames.keys()];
    featLimitWrites=payload.featLimitWritesEnabled===true;
    featCounterRules=new Map((payload.featCounterMaxima??[])
      .filter(row=>featNames.has(row.counterId))
      .map(({counterId,maximum})=>[counterId,{name:featNames.get(counterId),maximum}]));
    classSkills=payload.classSkills?structuredClone(payload.classSkills):null;
    unlimitedResources=Array.isArray(payload.unlimitedResources)?structuredClone(payload.unlimitedResources):[];
    classGrantedIds=new Set(payload.classGrantedSpellIds||[]);
    hasWizard=payload.multiclassProfile?.classes?.some(row=>row.classId==='wizard')===true;
    slotChoices=payload.multiclassProfile?.slotChoices??[];
    const sourceClasses=new Map((payload.multiclassProfile?.classes??[]).map(row=>[row.key,row.classId]));
    castSources=(payload.multiclassProfile?.spellSources??[]).filter(row=>sourceClasses.has(row.classKey))
      .map(row=>({...row,classId:sourceClasses.get(row.classKey)}));
    wizardBookMarks=new Map((payload.multiclassProfile?.wizardBookMarks??[]).map(row=>[row.catalogId,row]));
    const boundSlots=Array.isArray(payload.multiclassProfile?.slotBindings)?payload.multiclassProfile.slotBindings:[];
    const spellSlots=[...(payload.spellSlotCounterIds??[]),...boundSlots.map(item=>item.counterId)];
    spellSlotCounterIds=new Set(spellSlots);
    boundClassCounterIds=new Set([...spellSlots,...(payload.advancement?.resources??[]).map(item=>item.counterId),
      ...featCounterIds,...(runeShaper?.counterIds??[]),...(highSorcery?.counterIds??[])]);
    alwaysPreparedIds=new Set(payload.alwaysPreparedSpellIds||(payload.advancement?.subclassSpells||[]).map(o=>o.catalogId));
    spellLearning=["known","prepared","spellbook"].includes(payload.spellLearning)?payload.spellLearning:null;
    const p=payload.permissions;
    if(p===undefined){if(individual())throw new Error('Сервер не подтвердил права доступа');permissions=null;return;}
    if(!p||p.mode!=='individual'||!['owner','gm','player'].includes(p.role)||permissionKeys.some(k=>typeof p[k]!=='boolean'))throw new Error('Неверные права доступа');
    permissions={...p};
  }
  function can(action='character'){return ['ready','demo'].includes(status) && !resourceQueue?.length && permissionKeys.includes(action) && (permissions?permissions[action]:action!=='members'&&!individual());}
  function requirePermission(action){if(!can(action))throw new Error('Это действие недоступно с текущими правами. Обнови игру или обратись к мастеру.');}
  const profileEditorsAvailable=()=>document.body?.dataset?.profileEditors!=='disabled';
  const coinWalletEnabled=()=>document.body?.dataset?.coinWallet==='enabled';
  const transferVersionLimit=()=>document.body?.dataset?.profileWriteFormat==='14'?14:17;
  const activeTransferVersion=()=>Object.keys(characterBiography).length||featCounterIds.length||characterSheet?.dragonbornBreath?17:state.coins?16:SkazProfileRules.requiresV15({stats:characterStats,sheet:characterSheet})?15:state.conditions!==undefined?14:document.body?.dataset?.classAdvancement==='enabled'?13:12;
  const coinNames=Object.freeze({cp:'Медные монеты',sp:'Серебряные монеты',ep:'Электрумовые монеты',gp:'Золотые монеты',pp:'Платиновые монеты'});
  function updateRestControl(rest){
    if(!rest)return;
    const unavailable=!can('character');
    // Keep a keyboard return target while a permitted write is being confirmed.
    const waiting=status==='saving'&&characterPermission()||resourceQueue?.length&&canResource();
    rest.disabled=unavailable&&!waiting;
    rest.setAttribute('aria-disabled',String(unavailable));
    rest.title=unavailable?'Отдых доступен после сохранения, если у тебя есть права на персонажа':'Отдых';
  }
  function decorate(root=document){
    if(!root.querySelectorAll)return;
    if(!profileEditorsAvailable())for(const control of root.querySelectorAll('#edit-sheet,#edit-sheet-resources,#edit-stats')){control.disabled=true;control.setAttribute('aria-disabled','true');control.title='Редакторы профиля временно отключены для восстановления. Игра и экспорт доступны.';}
    const selectors={shared:'[data-check],[data-accept],[data-dismiss],[data-edit-event],#restore-events,[data-personal-step],[data-personal-edit],[data-map-edit],#new-place,#new-place-empty,#create-personal-quest,#create-personal-quest-empty,#map-note,#profile-campaign',manageCampaign:'#new-session,#new-session-form button,#new-character',catalog:'#catalog-bundled,#catalog-help',newCampaign:'#new-campaign',select:'[data-select-character]',import:'#import-state,#import-old',history:'#change-history',character:'#edit-sheet,#edit-sheet-resources,#edit-stats,#edit-resources,#edit-hero-health,#edit-sheet-magic,#inventory-wallet,#spellbook-status,#edit-profile,#inspire,#add-note,#new-proposal,#cast-spell,#catalog-add-inventory,#catalog-add-spell,[data-spell-edit],[data-inventory-remove],#inventory-undo'};
    for(const control of root.querySelectorAll('[data-resource],[data-sheet-context],[data-inventory-charges],#inventory-charges,#damage,#heal,[data-health]')){
      const disabledByState=control.dataset?.resourceUnavailable==='true'||Boolean(control.dataset?.counterId&&control.disabled);
      control.disabled=disabledByState||(demo?!can('character'):!canResource());
      control.setAttribute('aria-disabled',String(control.disabled));
    }
    for(const control of root.querySelectorAll('#quick-note,#play-note')){
      control.disabled=demo?!can('character'):!canResource();
      control.setAttribute('aria-disabled',String(control.disabled));
    }
    updateRestControl(root.querySelector?.('#rest'));
    const catalogSave=root.querySelector?.('[data-catalog-save="edit"]');
    catalogSave?.setAttribute('aria-disabled',String(!can('character')));
    for(const [action,selector]of Object.entries(selectors))for(const control of root.querySelectorAll(selector))if(!can(action)){control.disabled=true;control.setAttribute('aria-disabled','true');control.title=action==='shared'||action==='manageCampaign'?'Доступно мастеру или владельцу':'Недоступно с текущими правами';}
  }
  let activeContext = null;
  let sessionInfo = null, loaded = false;
  const historyAvailable = () => !demo && loaded && status !== 'loading' && status !== 'denied' &&
    (permissions ? permissions.history : !individual());
  let pending = null;
  // A successful workspace read confirms connectivity, not a queued write.
  // Keep this distinction out of the persisted command and its retry body.
  const restoredCommands=new WeakSet();
  let inventoryCache=null,inventoryReadSerial=0;
  const inventoryReadAccess=new Map();
  let resourceQueue=null,resourceFailure='',resourceSending=false,resourceGeneration=0;
  const resourceContextMatches=()=>!resourceQueue?.length||activeContext&&['campaignId','characterId','sessionId'].every(k=>resourceQueue.head.context[k]===activeContext[k]);
  const resourceConflictInContext = () => status === 'resource-conflict' && Boolean(resourceQueue?.length) && resourceContextMatches();
  const characterPermission=()=>permissions?permissions.character:!individual();
  // Reserve the action's position while the sheet write owns the queue.
  // This is a display hint only. The button and command still require can('character').
  function showPendingInventoryAdd(){
    return !demo&&loaded&&characterPermission()&&['saving','pending'].includes(sheetSaveStatus());
  }
  function canResource(){return !demo&&loaded&&!pending&&resourceQueue&&!resourceFailure.startsWith('Повреждена')&&resourceContextMatches()&&['ready','resource-pending','stale'].includes(status)&&characterPermission();}
  const resourceReadPending=()=>Boolean(resourceQueue?.length)&&(canResource()||resourceConflictInContext());
  function projectResources(){if(resourceQueue?.length&&resourceContextMatches()){const value=resourceQueue.snapshot;state={...value.state,theme:state.theme};characterSheet=value.characterSheet??null;}}
  function hydrateResources(payload){
    if(typeof SkazResourceQueue==='undefined'||demo)return;
    try{
      if(!resourceQueue)resourceQueue=new SkazResourceQueue(localStorage,'skaz-resource-v1:'+(typeof SkazAccount!=='undefined'?SkazAccount.userId||'local':'local')+':'+tabId);
      if(!resourceQueue.length){resourceQueue.resetBaseline(payload);resourceFailure='';}
      else{if(status!=='denied')status='resource-pending';resourceFailure=resourceContextMatches()?'':'Очередь относится к другой игре; скачай её для сверки';projectResources();}
    }catch(error){resourceFailure='Повреждена или недоступна очередь: '+error.message;status='resource-conflict';}
  }
  function recoverResources(){
    if(typeof SkazResourceQueue==='undefined'||demo)return false;
    try{
      if(!resourceQueue)resourceQueue=new SkazResourceQueue(localStorage,'skaz-resource-v1:'+(typeof SkazAccount!=='undefined'?SkazAccount.userId||'local':'local')+':'+tabId);
      if(!resourceQueue.length)return false;
      const base=resourceQueue.data.baseline;adoptPermissions(base);activeContext=base.context;revision=base.revision;characterStats=normalizedStats(base.characterStats);characterSheet=normalizedSheet(base.characterSheet);sessionInfo=base.session||null;loaded=true;status='resource-pending';projectResources();resourceFailure='Нет связи. Показана сохранённая очередь этого персонажа';render();return true;
    }catch(error){resourceFailure='Повреждена или недоступна очередь: '+error.message;return false;}
  }
  function castSpell(catalogId,cost,key,classSource){
    if(key!==snapshotKey()||!canResource()||!resourceContextMatches())throw Error('Игра или доступ изменились');
    const before=resourceQueue.snapshot,prepared=SkazCasting.prepare(before,catalogId,cost),receipt=SkazCasting.project(before,prepared).receipt;
    const command=resourceDelta(classSource?{kind:'cast',operation:'cast',command:prepared,classSource}:{kind:'cast',catalogId,cost},1,key),generation=resourceGeneration,context=JSON.stringify(activeContext);
    const label=cost?.kind==='manual'?prepared.spell.name+' · записано без расхода':prepared.spell.name+(cost?' · потрачена ячейка '+cost.level+' круга':' · без ячейки')+(prepared.spell.concentration?' · концентрация'+(prepared.focusBefore.concentration?' сменила «'+prepared.focusBefore.concentration+'»':' активна'):'');
    const undo=cost||prepared.spell.concentration?()=>{
      try{
        if(context!==JSON.stringify(activeContext)||generation!==resourceGeneration)throw Error('После сотворения были действия. Открой историю');
        const restore=resourceDelta({kind:'cast',operation:'restore',receipt},1,snapshotKey(),command.mutationId);
        toast('Сотворение отменено',undefined,{resourceMutationId:restore.mutationId,resourceUndo:true,queuedUndo:true,workspaceTop:true});
      }catch(error){toast(error.message);}
    }:undefined;
    const slotBalance=cost?.kind==='slot'||cost?.kind==='counter'
      ?cost.level+' круг · '+receipt.before+' → '+receipt.after
      :cost?.kind==='manual'?'Без расхода':prepared.spell.concentration?'Концентрация':null;
    toast(label,undo,{castUndoId:catalogId,resourceMutationId:command.mutationId,resourceUndo:true,slotBalance});
    return command;
  }
  function resourceDelta(resource,delta,key,targetMutationId){
    if(key!==snapshotKey()||!canResource())throw new Error('Игра или доступ изменились. Открой действие заново');
    if(!resourceQueue.length)resourceQueue.resetBaseline({schemaVersion:1,revision,context:activeContext,state:clean(state),characterSheet,characterStats,characterBiography,spellLearning,unlimitedResources,classSkills,classSaveBenefits,classCheckBenefits,classFeats,runeShaper,highSorcery,adeptSpells,touchedSpells,initiateSpells,cartomancer,spellSlotCounterIds:[...spellSlotCounterIds],alwaysPreparedSpellIds:[...alwaysPreparedIds],classGrantedSpellIds:[...classGrantedIds],session:sessionInfo,...(resourceQueue.data?.baseline?.revision===revision&&resourceContextMatches()&&resourceQueue.snapshot?.spellbook?{spellbook:resourceQueue.snapshot.spellbook}:{}),...(resourceQueue.data?.baseline?.revision===revision&&resourceContextMatches()&&resourceQueue.snapshot?.inventory?{inventory:resourceQueue.snapshot.inventory}:inventoryCache?.revision===revision&&JSON.stringify(inventoryCache.context)===JSON.stringify(activeContext)?{inventory:inventoryCache.entries}:{}),...(permissions?{permissions}:{})});
    const command=resourceQueue.enqueue(resource,delta,crypto.randomUUID(),targetMutationId);resourceGeneration++;status='resource-pending';projectResources();render('resources',{resourceQueueChanged:true});
    void flushResources();return command;
  }
  function resourceSendAvailable(){
    return !resourceSending&&!!resourceQueue?.length&&!pending&&resourceContextMatches()&&status!=='denied';
  }
  async function flushResources(){
    if(!resourceSendAvailable())return;
    const acknowledgedResources=new Set();
    resourceSending=true;resourceFailure='';paint();
    try{
      while(resourceQueue.length){
        const command=resourceQueue.head;
        const payload=await request('/api/resources/change',{method:'POST',headers:{'Content-Type':'application/json','X-Skaz-Client':'local-v1'},body:JSON.stringify(command)});
        resourceQueue.acknowledge(command,payload);
        acknowledgedResources.add(command.mutationId);
        adoptPermissions(payload);revision=payload.revision;sessionInfo=payload.session?{...payload.session,number:payload.sessionNumber}:null;characterStats=normalizedStats(payload.characterStats);characterSheet=normalizedSheet(payload.characterSheet);state={...payload.state,theme:state.theme};projectResources();
        message='Последнее подтверждение: '+new Date(payload.updatedAt).toLocaleTimeString('ru-RU');
      }
      status='ready';
    }catch(error){
      const conflict=error.status===409||error.code==='BALANCE_CHANGED';
      status=[401,403,404].includes(error.status)?'denied':conflict?'resource-conflict':'resource-pending';
      // A retry can lose access without advancing the revision or sending a new command.
      if(status==='denied')resourceGeneration++;
      resourceFailure=(error.message||'Нет связи с сервером.')+(!conflict&&!error.status&&resourceQueue?.length?' Очередь сохранена в браузере. Можно повторить отправку.':'');
      const pendingNotice=$('#toast')?.matches?.('.show[data-resource-notice="pending"]');
      if(resourceConflictInContext()&&(pendingNotice||document.body?.dataset.page==='play')){
        toast('СКАЗ → Сверить очередь',undefined,{error:true,resourceProblem:true});
      }else if(status==='denied'&&pendingNotice&&resourceContextMatches()){
        toast('Нет доступа. Проверь вход.',undefined,{error:true,resourceProblem:true});
      }
    }finally{resourceSending=false;render('resources',{resourceSettled:true,resourceQueueChanged:true,acknowledgedResources});}
  }
  function requireWorkspaceSnapshot(payload) {
    if(!payload||payload.schemaVersion!==1||!payload.state||Array.isArray(payload.state)||typeof payload.state!=='object'||!Number.isSafeInteger(payload.revision)||payload.revision<0||!payload.context||['campaignId','characterId','sessionId'].some(k=>typeof payload.context[k]!=='string'||!payload.context[k]))throw new Error('Сервер не подтвердил сохранённую игру');
  }
  function validateReviewSnapshot(payload) {
    requireWorkspaceSnapshot(payload);
    normalizedStats(payload.characterStats);
    normalizedSheet(payload.characterSheet);
    adoptPermissions(payload);
  }
  const resourceReviewAvailable=()=>Boolean(resourceQueue?.length)&&!resourceSending&&!pending;
  function queueBalanceSummary(rows){
    if(!rows.length)return '';
    const value=(row,side)=>{
      const current=row[side];
      if(current===null)return 'Нет данных';
      if(row.kind==='health'){
        const {hp,max,temporary,death}=current;
        let text=hp+'/'+max+'<small>Временные · '+(temporary??'Нет данных')+'</small>';
        if(hp===0&&!death)text+='<small>Спасброски от смерти · нет данных</small>';
        if(death){
          text+='<small>'+esc(SkazPlayPresentation.healthStatusLabel(death.status))+'</small>';
          if(death.status==='dying')text+='<small>Успехи · '+death.successes+' / Провалы · '+death.failures+'</small>';
        }
        return text;
      }
      if(row.kind!=='concentration')return esc(String(current));
      const checks=current.checks===null?'Нет данных':current.checks;
      let text=esc(current.name??'Нет концентрации')+'<small>Ожидающих проверок · '+checks+'</small>';
      if(row.difference){
        const check=row.difference[side];
        const prefix=current.checks>1?'№'+row.difference.number+' · ':'';
        text+='<small>'+prefix+(check?'Урон\u00a0'+check.damage+' · СЛ\u00a0'+check.dc:'Нет данных')+'</small>';
      }
      return text;
    };
    return '<div class="queue-balances">'+rows.map(row=>{
      let title,style='';
      switch(row.kind){
        case 'health':title='Хиты';style=' class="queue-health"';break;
        case 'concentration':title=row.differentEvents?'Концентрация · разные события урона':'Концентрация';style=' class="queue-focus"';break;
        case 'charges':title=(row.name||'Предмет')+' · заряды · экземпляр №'+(row.unit+1);break;
        default:title=row.level===null?row.name||'Счётчик':'Ячейки '+row.level+'-го круга';
      }
      const renamed=row.serverName!==undefined;
      const label=name=>renamed?' · '+esc(name):'';
      return '<section'+style+'><strong>'+esc(renamed?'Счётчик переименован':title)+'</strong>'+
        '<dl><div><dt>В браузере'+label(row.name)+'</dt><dd>'+value(row,'local')+'</dd></div>'+
        '<div><dt>На сервере'+label(row.serverName)+'</dt><dd>'+value(row,'server')+'</dd></div></dl></section>';
    }).join('')+'</div>';
  }
  let reviewSerial=0;
  // A workspace read belongs to the exact view that requested it. Escape may
  // leave the old DOM mounted, and a different editor can reuse the dialog.
  function reviewView(serial){
    const dialog=document.getElementById('dialog'),content=document.getElementById('dialog-content');
    const before=content.firstElementChild,open=dialog.open,context=contextKey();
    const route=typeof routeVersion==='number'?routeVersion:null;
    return ()=>serial===reviewSerial&&context===contextKey()&&(route===null||route===routeVersion)&&
      dialog.open===open&&content.firstElementChild===before;
  }
  async function openResourceReview(retry=null){
    if(retry?.getAttribute('aria-busy')==='true')return;
    retry?.setAttribute('aria-busy','true');
    try{
      if(retry&&!resourceReviewAvailable())throw new Error('Очередь изменилась. Открой сверку заново');
      await reviewResourceQueue();
    }catch(error){
      if(retry){
        $('#resource-review-error').textContent=error.message;
      }else if($('#session-menu')?.open&&document.activeElement?.id==='resource-review'){
        // A workspace toast would be hidden behind the menu that requested this read.
        modal(`<h2 id="resource-queue-review-title">Сверить очередь</h2><p id="resource-review-error" role="alert">${esc(error.message)}</p><div class="dialog-actions"><button id="resource-review-retry">Повторить</button></div>`,
          {focusReturn:$('#session-menu-trigger'),revealFocusOnResize:'when-visible'});
        const button=$('#resource-review-retry');
        button.onclick=()=>openResourceReview(button);
      }else toast(error.message,undefined,{error:true,persistent:true});
    }finally{
      retry?.removeAttribute('aria-busy');
    }
  }
  async function reviewResourceQueue({serial,fromMenu=false}={}){
    if(!resourceReviewAvailable())return;
    serial??=++reviewSerial;
    const origin=reviewView(serial);
    const captured=JSON.stringify(resourceQueue.data);
    const withItems=resourceQueue.needsInventoryForReview;
    const url=withItems?'/api/workspace?include=inventory':'/api/workspace';
    let remote;
    try{remote=await request(url);}catch(error){
      if(origin())throw error;
      return;
    }
    if(!origin())return;
    if(resourceSending||captured!==JSON.stringify(resourceQueue.data))throw new Error('Очередь изменилась. Открой сверку заново');
    validateReviewSnapshot(remote);
    const focusContext=contextKey(),restoreMenuFocus=fromMenu||document.activeElement?.id==='resource-review';
    const unit={one:'действие',few:'действия',many:'действий'}[new Intl.PluralRules('ru').select(resourceQueue.length)];
    const rows=resourceContextMatches()?resourceQueue.reviewBalances(remote):[];
    const balances=queueBalanceSummary(rows);
    const hp=rows.some(row=>row.kind==='health')?'':', хиты '+remote.state.hp+'/'+remote.state.maxHp;
    modal(`<h2 id="resource-queue-review-title">Сверить очередь</h2><p>В очереди браузера ${resourceQueue.length} ${unit}. На сервере: ${esc(remote.state.profile.name)}${esc(hp)}. Версия ${remote.revision}.</p>${balances}<p>Часть действий уже могла сохраниться. Скачай очередь и сверь с историей. Автоматического объединения нет.</p><p>«Принять сервер» оставит очередь в архиве браузера без отправки.</p><div class="dialog-actions"><button id="resource-review-download">Скачать очередь</button><button id="resource-review-accept"><span>Принять сервер и архивировать очередь</span></button></div>`,{revealFocusOnResize:'when-visible'});
    $('#resource-review-download').onclick=()=>download(JSON.parse(captured),'skaz-resource-queue.json');
    const accept=$('#resource-review-accept');
    if(restoreMenuFocus){
      const dialog=$('#dialog');
      dialog.addEventListener('close',()=>{
        const focused=document.activeElement;
        if(dialog.open||!accept.isConnected||focusContext!==contextKey())return;
        if(focused===document.body||dialog.contains(focused)){
          $('#session-menu > summary')?.focus({preventScroll:true});
        }
      },{once:true});
    }
    const reviewing=reviewView(serial);
    let checking=false,refresh=false;
    accept.onclick=async()=>{
      if(checking||!reviewing())return;
      checking=true;
      accept.setAttribute('aria-busy','true');
      try{
        if(resourceSending||captured!==JSON.stringify(resourceQueue.data))throw new Error('Очередь изменилась. Открой сверку заново');
        if(refresh){
          // Re-read in this view. A failed read must leave this retry usable.
          await reviewResourceQueue({serial,fromMenu:restoreMenuFocus});
          return;
        }
        const fresh=await request(url);
        if(!reviewing())return;
        if(resourceSending||captured!==JSON.stringify(resourceQueue.data)||fresh.revision!==remote.revision||
          JSON.stringify(fresh.context)!==JSON.stringify(remote.context)||JSON.stringify(fresh.state)!==JSON.stringify(remote.state)||
          (withItems&&JSON.stringify(fresh.inventory)!==JSON.stringify(remote.inventory))){
          if(Number.isSafeInteger(fresh.revision)&&fresh.revision!==remote.revision){
            refresh=true;
            accept.setAttribute('data-original-label',accept.textContent);
            accept.innerHTML='<span>Сверить заново</span>';
            throw new Error('Игра изменилась.');
          }
          throw new Error('Игра изменилась. Открой сверку заново');
        }
        validateReviewSnapshot(fresh);
        resourceQueue.archiveAndReset(fresh,resourceQueue.key+':archive:'+crypto.randomUUID());
        const beforeRead=inventorySerial;
        apply(fresh,{retainPages:['library','inventory']});
        closeModal();
        const text='Принята серверная версия. Очередь сохранена в архиве браузера';
        const dismiss=toast(text,undefined,{dismissible:true,workspaceTop:true,receiptLabel:'Сверено'});
        const root=inventorySerial!==beforeRead&&document.getElementById('inventory-page');
        if(root)inventoryReceipt={token:inventorySerial,dismiss};
      }catch(error){
        if(reviewing())toast(error.message,undefined,{error:true,persistent:true,inDialog:true,dialogTop:true,dialogAction:accept});
      }finally{
        checking=false;
        accept.removeAttribute('aria-busy');
      }
    };
  }
  let message = '';
  let draftStored = true;
  let checkingRemote = false, remoteCheckSerial = 0;
  const clean = value => { const copy = JSON.parse(JSON.stringify(value)); delete copy.theme; return copy; };
  const preference = () => { try { return localStorage.getItem('skaz-theme') || 'polar'; } catch { return 'polar'; } };
  function showExamples(){try{return localStorage.getItem('skaz-show-examples')==='true'||demo;}catch{return demo;}}
  function setTheme(theme) { try { localStorage.setItem('skaz-theme', theme); } catch {} }
  // A command may fit in localStorage while its later refusal does not.
  // Keep only the decision in this tab, never a second copy of the input.
  let decisionInTab=false;
  function catalogDecisionKey(){return pendingKey+':decision';}
  function matchesRejectedCommand(key,raw){
    if(key!==pendingKey||!isCatalogDraft()||!pending.mutationId)return false;
    const {catalogRefusal:code,permissionDenied,...original}=pending;
    return Boolean(permissionDenied||catalogRefusal(code))&&raw===JSON.stringify(original);
  }
  function rememberCatalogDecision(){
    try{
      if(!matchesRejectedCommand(pendingKey,localStorage.getItem(pendingKey)))return false;
      const {mutationId,operation,permissionDenied,catalogRefusal:code}=pending;
      sessionStorage.setItem(catalogDecisionKey(),JSON.stringify({
        mutationId,operation,code:permissionDenied?'denied':code
      }));
      return true;
    }catch{return false;}
  }
  function restoreCatalogDecision(){
    if(!pending?.mutationId||!isCatalogDraft()||
       pending.permissionDenied||catalogRefusal())return;
    try{
      const saved=JSON.parse(sessionStorage.getItem(catalogDecisionKey()));
      if(saved?.mutationId!==pending.mutationId||saved.operation!==pending.operation)return;
      if(saved.code==='denied')pending.permissionDenied=true;
      else if(catalogRefusal(saved.code))pending.catalogRefusal=saved.code;
      else return;
      rememberDraft();
    }catch{/* Ignore unrelated or malformed tab data. */}
  }
  function rememberDraft() {
    try {
      // Keep package contents in memory. The durable receipt metadata lets
      // the original command be resumed with the same file after reload.
      let stored=pending;
      if(pending?.operation==='campaign-import'){
        const {file,...receipt}=pending;
        stored=receipt;
      }
      stored ? localStorage.setItem(pendingKey, JSON.stringify(stored)) : localStorage.removeItem(pendingKey);
      draftStored = true;
      decisionInTab=false;
      try{sessionStorage.removeItem(catalogDecisionKey());}catch{}
    }catch{
      decisionInTab=rememberCatalogDecision();
      draftStored=decisionInTab;
      if(!draftStored)message='Черновик остался только в этой вкладке. Скачай его перед закрытием.';
    }
  }
  function responseFailure(response,serverMessage){
    const fallback=response.ok?'Не удалось прочитать ответ сервера.':
      [400,422].includes(response.status)?'Сервер отклонил запрос. Проверь введённые данные.':
      ({401:'Войди в приложение заново.',403:'Недостаточно прав для этого действия.',404:'Запись не найдена или доступ к ней изменился.',409:'Данные изменились. Сверь изменения с сервером.'}[response.status]||'Сервер не смог выполнить запрос. Повтори попытку позже.');
    const error=new Error(typeof serverMessage==='string'&&serverMessage.trim()?serverMessage:fallback);
    if(!response.ok)error.status=response.status;
    return error;
  }
  async function request(url, options = {}, timeout = 10000) {
    let response;
    try{response=await fetch(url, { cache: 'no-store', ...options, headers: { ...options.headers, 'X-Skaz-View': tabId }, signal: AbortSignal.timeout(timeout) });}
    catch{throw new Error('Не удалось связаться с сервером.');}
    if(response.headers?.get('x-skaz-mode') === 'private-server')privateServer=true;
    let payload;
    try{payload=await response.json();}catch{throw responseFailure(response);}
    if(!response.ok)throw responseFailure(response,payload?.error);
    if(!payload||typeof payload!=='object')throw responseFailure(response);
    return payload;
  }
  function pendingResourceIndices(resource){if(!resourceContextMatches())return [];return [...new Set((resourceQueue?.data?.commands||[]).filter(c=>JSON.stringify(c.resource)===JSON.stringify(resource)).map(c=>c.delta<0?c.before-1:c.before+c.delta-1).filter(i=>i>=0))];}
  const pendingCount=()=> (resourceQueue?.length||0)+Number(Boolean(pending));
  const remoteCheckWarning='Не удалось проверить обновления. При сохранении сервер снова проверит версию.';
  let badgeSavingSince=null;
  let lastMenuMarkup;
  function compactStatus(){
    const count=pendingCount(),number=count>999?'999+':String(count);
    const busy=status==='saving'||status==='resource-pending'&&resourceSending;
    if(busy){if(badgeSavingSince===null){badgeSavingSince=Date.now();const started=badgeSavingSince;setTimeout(()=>{if(badgeSavingSince===started)paint();},1000);}return {text:Date.now()-badgeSavingSince>=1000?'Сохраняю…':'В очереди · '+number,kind:'saving',icon:'pending'};}
    badgeSavingSince=null;
    if(['conflict','resource-conflict','denied'].includes(status))return {text:status==='denied'?'Нет доступа':'Нужен выбор · '+(number==='0'?'1':number),kind:'conflict',icon:'warning'};
    if(status==='resource-pending')return {text:'Ждём ответа · '+number,kind:'pending',icon:'offline'};
    if(status==='error'&&pending)return {text:'Сбой чтения · '+number,kind:'pending',icon:'warning'};
    if(sheetSaveStatus()==='rejected')return {text:'Лист отклонён',kind:'pending',icon:'warning'};
    if(status==='pending'&&catalogRefusal())return {text:'Запись отклонена',kind:'pending',icon:'warning'};
    if(status==='pending'&&restoredCommands.has(pending))return {text:'Нет ответа · '+number,kind:'pending',icon:'warning'};
    if(['error','pending'].includes(status))return {text:'Без сети · ждут '+number,kind:'pending',icon:'offline'};
    if(status==='ready'&&message===remoteCheckWarning)return {text:'Сбой проверки связи',kind:'pending',icon:'offline'};
    if(status==='stale')return {text:'Есть обновления',kind:'pending',icon:'refresh'};
    return {text:status==='demo'?'Демо':status==='loading'?'Подключение…':'Сохранено',kind:status==='ready'?'saved':'pending',icon:status==='ready'?'saved':'pending'};
  }
  function personalArtReadScope(){if(demo||document.body.dataset.personalArt!=='enabled'||!individual()||!loaded||!['ready','stale'].includes(status)||!permissions||!activeContext)return null;return {identity:SkazAccount.userId,characterId:activeContext.characterId,viewId:tabId,name:state.profile.name};}
  const advancementEnabled=()=>!demo&&document.body?.dataset?.classAdvancement==='enabled'&&Boolean(activeContext);
  function advancementAvailable(){return advancementEnabled()&&(can('character')||canResource());}
  function advancementScope(){if(!advancementEnabled()||!can('character'))return null;return {identity:individual()?SkazAccount.userId:null,viewId:tabId,characterId:activeContext.characterId,sessionId:activeContext.sessionId};}
  function personalTransferScope(){const s=personalArtReadScope();return s&&can('export')?{...s,allowImport:can('import')&&can('newCampaign'),coinWalletEnabled:coinWalletEnabled()}:null;}
  async function reloadAfterArtTransfer(){closeModal();await load();}
  function personalArtScope(){if(demo||document.body.dataset.personalArt!=='enabled'||!individual()||!can('character')||!activeContext)return null;return {identity:SkazAccount.userId,characterId:activeContext.characterId,viewId:tabId,name:state.profile.name};}
  function menuControlViewport(control){
    const panel=control?.closest?.('#session-menu[open] .session-menu-panel');
    if(!panel)return null;
    const rect=control.getBoundingClientRect();
    const panelTop=panel.getBoundingClientRect().top+panel.clientTop;
    const viewport=window.visualViewport;
    const viewTop=viewport?.offsetTop??0;
    return {
      panel,rect,top:Math.max(panelTop,viewTop),
      bottom:Math.min(panelTop+panel.clientHeight,viewTop+(viewport?.height??window.innerHeight)),
    };
  }
  function revealMenuFocus(){
    const control=document.activeElement, viewport=menuControlViewport(control);
    if(!viewport||viewport.bottom<=viewport.top)return;
    const {panel,rect,top,bottom}=viewport;
    const outline=control.matches(':focus-visible')?getComputedStyle(control):null;
    const clearance=outline?Math.max(0,(parseFloat(outline.outlineWidth)||0)+(parseFloat(outline.outlineOffset)||0)):0;
    const start=rect.top-clearance-top, end=rect.bottom+clearance-bottom;
    if(start<0)panel.scrollTop+=Math.floor(start);
    else if(end>0)panel.scrollTop+=Math.ceil(end);
  }
  // UI-only reference. Never persist retry state in a pending command.
  let retryingMenuCommand=null;
  // Refresh, sheet saves and character selection remove their trigger on success.
  // Leave the menu alone if the player has moved on while waiting.
  async function runMenuRequest(request){
    const menu=document.getElementById('session-menu');
    let dismiss=menu?.open;
    const keepOpen=event=>{
      // A details toggle is delivered asynchronously. The opening that made
      // the command available can still be queued when the command starts.
      if(event?.type==='toggle'&&event.oldState==='closed'&&event.newState==='open')return;
      if(event?.target?.id==='sync-retry'&&retryingMenuCommand&&
         (event.type!=='keydown'||event.key==='Enter'||event.key===' '))return;
      dismiss=false;
    };
    const events=dismiss?['toggle','pointerdown','keydown','click']:[];
    for(const type of events)menu.addEventListener(type,keepOpen);
    try{
      await request();
      if(dismiss&&menu.open&&status==='ready')menu.open=false;
    }finally{
      for(const type of events)menu.removeEventListener(type,keepOpen);
    }
  }

  function sheetSaveStatus(){
    if(pending?.operation!=='character-sheet')return null;
    if(status==='pending'&&pending.sheetRefusal)return pending.sheetRefusal===409?'conflict':'rejected';
    return ['saving','pending','conflict','denied'].includes(status)?status:null;
  }
  function isCatalogDraft(){return ['spell-set','inventory-add'].includes(pending?.operation);}
  function catalogRefusal(code=pending?.catalogRefusal){
    return isCatalogDraft()&&[400,422].includes(code)?code:null;
  }
  function spellSaveState(){
    if(!loaded||!activeContext||pending?.operation!=='spell-set'||pending.characterId!==activeContext.characterId||
       !['saving','pending','conflict','denied'].includes(status))return null;
    const rejected=status==='pending'&&catalogRefusal();
    return {catalogId:pending.catalogId,status:pending.permissionDenied?'denied':rejected?'rejected':status};
  }
  function openSaveMenu(){
    const menu=document.getElementById('session-menu'),retry=document.getElementById('sync-retry');
    if(retryBlocker()||!menu||!retry)return;
    menu.open=true;
    retry.focus({preventScroll:true});
    revealMenuFocus();
  }
  function reviewSpellSave(catalogId){
    const save=spellSaveState();
    if(save?.status==='pending'&&save.catalogId===catalogId)openSaveMenu();
  }
  function selectionStatus(){
    return pending?.operation==='select'?status:null;
  }
  function retryLabel(){
    if(!pending)return 'Подключиться';
    return pending.operation==='select'?'Повторить выбор':'Повторить сохранение';
  }

  function paint() {
    updateRestControl(document.querySelector?.('#rest'));
    if(typeof SkazPersonalArtView!=='undefined')SkazPersonalArtView.sync();
    if(typeof SkazPersonalArtCards!=='undefined')SkazPersonalArtCards.sweep();
    if(typeof SkazGameArtTransferShell!=='undefined')SkazGameArtTransferShell.sweep();
    const box = document.getElementById('sync-status');
    if (!box) return;
    const modeLabel=document.getElementById('app-mode');if(modeLabel)modeLabel.textContent=privateServer?'0.2 / Закрытый сервер':'0.2 / Локальная версия';
    const labels = {
      demo: 'Автономное демо · данные в этом браузере', loading: 'Подключаемся…',
      ready: privateServer?'Сохранено на сервере':'Сохранено на этом компьютере', saving: 'Сохраняем…',
      error: 'Нет связи с сервером', pending: 'Изменение ещё не подтверждено сервером',
      conflict: 'Другая вкладка уже изменила данные',
      stale: 'В другом окне есть изменения', denied: 'Сервер отклонил изменение по правам доступа',
    };
    if(sheetSaveStatus()==='rejected')labels.pending='Сервер отклонил изменения листа';
    if(status==='pending'&&catalogRefusal())labels.pending=pending.operation==='spell-set'?'Сервер отклонил отметку заклинания':'Сервер отклонил добавление предмета';
    if(status==='denied'&&pending&&!pending.permissionDenied)labels.denied='Нет доступа к игре';
    if(status==='error'&&pending)labels.error='Не удалось загрузить игру';
    if(pending?.operation==='select'){
      labels.saving='Переключаем игру…';
      labels.pending='Сервер не подтвердил выбор персонажа';
    }
    if(status==='pending'&&pending?.operation==='character-biography'&&pending.characterId===activeContext?.characterId){
      if(pending.changes)labels.pending='Блоки персонажа · сохранение не подтверждено';
      else if(typeof pending.field==='string'&&Object.hasOwn(SkazCharacterBiography.fields,pending.field))
        labels.pending='«'+SkazCharacterBiography.fields[pending.field]+'» · сохранение не подтверждено';
    }
    box.dataset.status = status;
    const inventoryNotice=document.getElementById('inventory-sheet-notice');
    if(inventoryNotice){
      const notice=inventorySheetNotice();
      if(notice&&inventoryNotice.innerHTML!==notice)inventoryNotice.innerHTML=notice;
    }
    if(typeof SkazPlay!=='undefined')SkazPlay.updateSelectionNotice?.();
    if(typeof SkazCatalog!=='undefined')SkazCatalog.updateSheetReaderStatus?.();
    const queueLength=resourceQueue?.length||0;
    labels['resource-pending']=resourceSending?`Отправляем · ${queueLength} · сверка после ответа`:`В очереди · ${queueLength}`;
    labels['resource-conflict']='Очередь требует сверки';
    const chip=compactStatus();
    const previousState=box.dataset.state;
    box.dataset.state = status==='loading'||chip.kind==='saving' ? 'busy' :
      chip.kind==='saved' ? 'ready' : ['offline','warning'].includes(chip.icon) ? 'problem' : 'neutral';
    if(previousState!==box.dataset.state&&typeof scheduleWorkspaceNotice==='function'){
      const notice=document.getElementById('toast')?.dataset;
      if(notice?.bookSaved==='true'||notice?.biographyStatus)scheduleWorkspaceNotice();
    }
    const menuTrigger = document.getElementById('session-menu-trigger');
    if(menuTrigger) menuTrigger.title = 'Меню СКАЗ. ' + chip.text;
    const historyButton = document.getElementById('sync-history-chip');
    const caption = document.getElementById('sync-status-caption');
    const icon = document.getElementById('sync-history-icon');
    const showHistory = historyAvailable();
    const label = showHistory ? chip.text + '. История изменений' : chip.text;
    if(caption.textContent !== chip.text) caption.textContent = chip.text;
    if(historyButton.dataset.kind !== chip.kind) historyButton.dataset.kind = chip.kind;
    historyButton.disabled = !showHistory;
    historyButton.setAttribute('aria-label', label);
    historyButton.title = label;
    if(icon.dataset.icon !== chip.icon){
      icon.dataset.icon = chip.icon;
      icon.innerHTML = SkazIcons.markup(chip.icon);
    }
    const menuContent = document.getElementById('session-menu-content');
    const queueActions=resourceQueue?.length?
      `<button id="resource-send"${resourceSendAvailable()?'':' aria-disabled="true" aria-describedby="session-menu-state"'}>Отправить очередь</button><button id="resource-download">Скачать очередь</button><button id="resource-review"${resourceReviewAvailable()?'':' aria-disabled="true" aria-describedby="session-menu-state"'}>Сверить очередь</button>`:'';
    const blocked=demo || status!=='ready';
    const pickerAttrs=blocked?' aria-disabled="true" aria-describedby="picker-hint"':'';
    const hint=blocked?`<small id="picker-hint" tabindex="-1">${pickerUnavailable()}</small>`:'';
    const switching=status==='saving'&&pending&&pending===retryingMenuCommand;
    const showRetry=switching||(['error','pending','conflict'].includes(status)&&!retryBlocker());
    const retryAttrs=switching?' aria-disabled="true" aria-describedby="session-menu-state"':'';
    const retry=showRetry?`<button id="sync-retry"${retryAttrs}>${retryLabel()}</button>`:'';
    const menuMarkup = `<span id="session-menu-state"${status==='resource-conflict'?' data-review-needed':''}>${labels[status]}${queueLength&&pending&&!resourceSending?' · сверка после сохранения':''}${permissions?` · ${permissions.role==='player'?'Игрок':permissions.role==='gm'?'Мастер':'Владелец'}${permissions.character?'':' · Только чтение'}`:''}${resourceFailure?`<small>${esc(resourceFailure)}</small>`:''}${message ? `<small>${esc(message)}</small>` : ''}${permissions?`<small>${!permissions.character?'Доступно чтение назначенных игр.':permissions.shared?'Личный лист и общие записи кампании доступны для изменения.':'Личные ресурсы и заметки доступны для изменения. Общий сюжет, задания и карту ведёт мастер.'}</small>`:''}${hint}</span><div>${queueActions}${status==='ready'?'<button id="sync-check" aria-label="Проверить обновления" title="Проверить обновления"><span data-ui-icon="refresh"></span></button>':''}${status==='stale'?'<button id="sync-refresh">Обновить игру</button>':''}${retry}${pending ? '<button id="sync-draft">Скачать черновик</button><button id="sync-current">Загрузить актуальное</button>' : ''}<button id="session-settings"${pickerAttrs}>Сессии</button><button id="campaign-settings"${pickerAttrs}>Кампании</button>${permissions?.members?'<button id="campaign-members">Участники</button>':''}${typeof SkazAccount!=='undefined' && SkazAccount.userId?'<button id="account-code">Мой код</button><button id="account-logout">Выйти</button>':''}<button id="data-settings" aria-label="Данные и настройки">Данные и настройки</button></div>`;
    if(lastMenuMarkup !== menuMarkup){
      lastMenuMarkup = menuMarkup;
      const focused = document.activeElement;
      const focusedId = focused && menuContent.contains(focused) ? focused.id : '';
      const previous=focusedId?menuControlViewport(focused):null;
      const wasVisible=previous&&previous.rect.top>=previous.top-1&&previous.rect.bottom<=previous.bottom+1;
      // During a retry the error details disappear. Reserve their previous
      // space until the response replaces this caption, including on touch.
      const captionHeight=(resourceSending||switching)&&menuContent.closest?.('#session-menu[open]')
        ?menuContent.querySelector('#session-menu-state')?.getBoundingClientRect().height:0;
      menuContent.innerHTML = menuMarkup;
      if(captionHeight)menuContent.querySelector('#session-menu-state').style.minBlockSize=captionHeight+'px';
      if(focusedId){
        const returnId=focusedId==='picker-hint' ? focused.dataset.returnId : '';
        const target = document.getElementById(returnId || focusedId) || document.querySelector('#session-menu > summary');
        target?.focus({preventScroll:true});
        // A shorter sending caption must not move the focused retry button.
        if(wasVisible&&(focusedId==='resource-send'||focusedId==='sync-retry')&&target?.id===focusedId){
          const next=menuControlViewport(target);
          if(next?.panel===previous.panel){
            next.panel.scrollTop+=Math.round(next.rect.top-previous.rect.top);
          }
        }
        if(focusedId==='resource-send'&&status==='ready'&&previous&&
           previous.rect.bottom>previous.top&&previous.rect.top<previous.bottom){
          previous.panel.scrollTop=0;
        }
        if(wasVisible || returnId)revealMenuFocus();
      }
    }
  }
  async function checkRemote() {
    if(demo||status!=='ready'||pending||checkingRemote)return;
    const key=snapshotKey(),token=++remoteCheckSerial;checkingRemote=true;
    try{
      const remote=await request('/api/workspace');
      if(token!==remoteCheckSerial||status!=='ready'||pending||key!==snapshotKey())return;
      if(remote.schemaVersion!==1||!Number.isSafeInteger(remote.revision)||remote.revision<0||!remote.context)throw new Error('Неверная версия');
      if(remote.revision!==revision||JSON.stringify(remote.context)!==JSON.stringify(activeContext)||JSON.stringify(remote.permissions??null)!==JSON.stringify(permissions)){
        status='stale';message='Экран и открытая форма остались без изменений. Скопируй нужный текст из формы, закрой её и обнови игру.';paint();
      }else if(message===remoteCheckWarning){message='';paint();}
    }catch{
      if(token===remoteCheckSerial&&status==='ready'&&key===snapshotKey()){message=remoteCheckWarning;paint();}
    }finally{if(token===remoteCheckSerial)checkingRemote=false;}
  }
  function isSectionFormWrite(command) {
    return Boolean(command?.formDraftKey) &&
      ['place-create','place-update','quest-create','quest-update','proposal-create'].includes(command.operation);
  }
  const sameWorkspaceContext=context=>Boolean(activeContext&&['campaignId','characterId','sessionId'].every(key=>activeContext[key]===context?.[key]));
  const advancementPages=['library','play','spells','inventory'];
  const advancementCampaignPages=['map','quests','journal'];
  // Only an acknowledged POST confirms the old draft, never a refresh or discard.
  const sheetReceipts=new WeakMap();
  function apply(payload,{retainPages=[],submitted,levelFrom}={}) {
    requireWorkspaceSnapshot(payload);
    ++remoteCheckSerial;checkingRemote=false;if(resourceQueue)resourceGeneration++;
    if((pending?.operation==='character-stats'||pending?.operation==='import-active'&&pending.file?.schemaVersion>=8)&&!Object.hasOwn(payload,'characterStats'))throw new Error('Сервер не подтвердил характеристики');
    if(pending?.operation==='character-stats'&&payload.revision<=pending.expectedRevision)throw new Error('Сервер не подтвердил новую версию характеристик');
    if((pending?.operation?.startsWith('character-sheet')||pending?.operation==='import-active'&&pending.file?.schemaVersion>=9)&&!Object.hasOwn(payload,'characterSheet'))throw new Error('Сервер не подтвердил ручной лист');
    if(pending?.operation?.startsWith('character-sheet')&&payload.revision<=pending.expectedRevision)throw new Error('Сервер не подтвердил новую версию ручного листа');
    if(pending?.formDraftKey&&payload.revision<=pending.expectedRevision)throw new Error('Сервер не подтвердил новую версию формы');
    if(pending?.formDraftKey&&['campaignId','characterId','sessionId'].some(k=>payload.context[k]!==activeContext?.[k]))throw new Error('Сервер подтвердил другую игру. Черновик сохранён.');
    const operation=pending?.operation,removedItemId=operation==='inventory-remove'?pending.catalogId:undefined;
    const destination=document.body?.dataset.page;
    const inventoryWrite=['inventory-add','inventory-remove','inventory-undo','inventory-charges'].includes(operation);
    const playInventory=inventoryWrite&&destination==='play';
    const inventoryPageWrite=inventoryWrite&&destination==='inventory';
    const sectionForm=isSectionFormWrite(pending);
    const browseAfterForm=sectionForm&&['library','inventory'].includes(destination);
    // Keep the live search field. The catalog reloads its results for the new snapshot.
    const catalogAfterWrite=(operation==='spell-set'||operation==='character-sheet'||inventoryWrite)&&destination==='library';
    const bookSpellWrite=operation==='spell-set'&&destination==='spells'&&Array.isArray(payload.spellbook)&&payload.revision>=revision;
    const bookAfterWrite=(sectionForm||inventoryWrite)&&destination==='spells'&&Array.isArray(payload.spellbook);
    const sameContext=sameWorkspaceContext(payload.context);
    // A replay can include unrelated changes. Patch only the single confirmed spend or undo.
    const replayedQuickInventory=payload.replayed&&playInventory&&matchesQuickInventoryWrite(pending,payload)&&
      Array.isArray(payload.spellbook)&&payload.permissions?.character!==false;
    const refreshAfterWrite=(browseAfterForm||bookAfterWrite||catalogAfterWrite||pending?.walletOnly||
      (operation==='resource-undo'||playInventory)&&Array.isArray(payload.inventory))&&
      (!payload.replayed||pending?.walletOnly||replayedQuickInventory)&&payload.revision===revision+1;
    const questWrite=destination==='quests'&&(operation==='quest-update'||operation==='quest-create');
    const refreshResources=sameContext&&(refreshAfterWrite||inventoryPageWrite||bookSpellWrite||questWrite||retainPages.includes(destination));
    const nextSheet=normalizedSheet(payload.characterSheet);
    const nextStats=normalizedStats(payload.characterStats);
    const receipt=sheetReceipts.get(submitted);
    if(receipt&&sameContext&&submitted===pending&&payload.revision>submitted.expectedRevision&&(!submitted.stats||nextStats)){
      receipt.confirmed=true;
    }
    adoptPermissions(payload);characterStats=nextStats;characterSheet=nextSheet;loaded=true;
    sessionInfo = payload.session ? {...payload.session,number:payload.sessionNumber} : null;
    adoptContext(payload.context);
    revision = payload.revision;
    state = { ...payload.state, theme: state.theme };
    pending = null; message = confirmedTime(payload); status = 'ready'; rememberDraft(); hydrateResources(payload);
    const levelUpdate=levelFrom&&nextStats?{levelFrom}:undefined;
    if(refreshResources)render('resources',{resourceSettled:true,removedItemId,...levelUpdate});
    else if(levelUpdate)render(undefined,levelUpdate);
    else render();
  }
  function acceptAdvancement(payload) {
    if(!advancementScope()||pending||resourceSending)return false;
    requireWorkspaceSnapshot(payload);
    if(!sameWorkspaceContext(payload.context))return false;
    if(payload.revision>revision){
      // A fresh consecutive advancement leaves campaign records at their known values.
      // Reconciliation or a later revision can also include unrelated campaign writes.
      const retainPages=payload.revision===revision+1&&!payload.replayed
        ?[...advancementPages,...advancementCampaignPages]:advancementPages;
      // A retry can carry a newer snapshot with unrelated edits. Only pass
      // the old stats when the next revision is exactly one level up.
      const levelFrom=payload.revision===revision+1&&payload.characterSheet?.level===characterSheet?.level+1
        ?characterStats:null;
      apply(payload,{retainPages,levelFrom});
    }
    return true;
  }
  function confirmedTime(payload){return payload.updatedAt&&Number.isFinite(Date.parse(payload.updatedAt))?'Последнее подтверждение: '+new Date(payload.updatedAt).toLocaleString('ru-RU'):'';}
  async function load({focusAnchor=null,retainPages=[],refresh=false,discard=null}={}) {
    await claimTab();
    if(discard&&(pending!==discard||status==='loading'||status==='saving'))return;
    ++remoteCheckSerial;checkingRemote=false;if(resourceQueue)resourceGeneration++;
    status = 'loading'; message = ''; paint();
    try {
      const destination=document.body?.dataset?.page;
      const includeInventory=retainPages.includes(destination)&&['play','inventory'].includes(destination);
      const payload = await request(includeInventory?'/api/workspace?include=inventory':'/api/workspace');
      if(discard&&pending!==discard)return;
      if(discard)requireWorkspaceSnapshot(payload);
      if (payload.schemaVersion !== 1 || !payload.state) throw new Error('Неподдерживаемая версия сервера');
      const reuseScreen=loaded&&retainPages.includes(document.body?.dataset?.page)&&sameWorkspaceContext(payload.context);
      adoptPermissions(payload);
      const nextStats=normalizedStats(payload.characterStats);
      const nextSheet=normalizedSheet(payload.characterSheet);
      loaded = true;
      revision = payload.revision;
      characterStats=nextStats;characterSheet=nextSheet;
      sessionInfo = payload.session ? {...payload.session,number:payload.sessionNumber} : null;
      adoptContext(payload.context);
      state = { ...payload.state, theme: state.theme };
      message=confirmedTime(payload);
      // Keep the durable command until the replacement workspace renders.
      if(discard)pending=null;
      else try { pending = JSON.parse(localStorage.getItem(pendingKey) || 'null'); } catch { pending = null; }
      restoreCatalogDecision();
      status = pending ? pending.permissionDenied ? 'denied' : pending.personConflict ? 'conflict' : 'pending' : 'ready';
      if(sheetSaveStatus()==='conflict')status='conflict';
      if(status==='pending'&&typeof pending==='object'){
        restoredCommands.add(pending);
        if(pending.operation==='character-biography')message='Игра загружена. Повторное сохранение не применит изменение дважды.';
      }
      const restoreFocus=focusAnchor&&document.activeElement===focusAnchor;
      hydrateResources(payload);
      if(reuseScreen)render('resources',{resourceSettled:true});
      else render(refresh?'refresh':undefined);
      if(restoreFocus&&document.activeElement===document.body){
        document.getElementById(focusAnchor.id)?.focus({preventScroll:true});
      }
      if(discard&&!pending)rememberDraft();
      if(resourceQueue?.length&&!pending)void flushResources();
    } catch(error) {
      if(discard&&!pending)pending=discard;
      const denied=[401,403,404].includes(error.status);
      if(!denied&&recoverResources())return;
      status=denied?'denied':'error';
      message=discard?(denied?'Черновик можно скачать. Проверь доступ к игре.':'Черновик остался в очереди. Повтори «Загрузить актуальное».'):
        location.protocol==='https:'?'Не удалось подключиться. Проверь соединение и повтори попытку.':'Запусти приложение командой node scripts/dev.mjs и повтори подключение.';
      paint();
    }
  }
  const profileRecoveryOperations=new Set(['profile-short-rest','profile-long-rest','profile-initiative','multiclass-rest']);
  function retryBlocker() {
    if (pending?.permissionDenied) return 'denied';
    if (pending?.personConflict) return 'person';
    if (catalogRefusal()) return 'catalog';
    if (pending?.operation==='character-sheet'&&pending.sheetRefusal)return 'sheet';
    if (pending?.operation==='campaign-import' && !pending.file) return 'file';
    return null;
  }

  const canResumeImport=()=>retryBlocker()==='file' && permissions?.import!==false;

  // UI intent belongs to this tab. Never put it in an API request or a saved draft.
  const inventoryUndoneMessage='Операция инвентаря отменена';
  const quickInventoryOrigins=new WeakMap();
  function matchesQuickInventoryWrite(command,payload){
    const origin=quickInventoryOrigins.get(command);
    return origin!==undefined&&origin.context===contextKey()&&command.characterId===activeContext?.characterId&&
      payload.revision===command.expectedRevision+1&&sameWorkspaceContext(payload.context)&&
      (!payload.affectedContext||sameWorkspaceContext(payload.affectedContext));
  }
  async function sendPending() {
    const command=pending;
    const retryUndo=command?.operation==='inventory-undo'&&document.activeElement?.id==='sync-retry';
    const payload=await submitPending();
    if(quickInventoryOrigins.has(command)){
      const current=matchesQuickInventoryWrite(command,payload);
      const {itemName}=quickInventoryOrigins.get(command);
      quickInventoryOrigins.delete(command);
      if(command.operation==='inventory-undo'){
        // A successful retry removes its button. Leave a newly focused menu action alone.
        if(retryUndo&&document.activeElement?.id==='session-menu-trigger')closeSessionMenuForAction();
        if(current)toast(itemName?'Возвращено: '+itemName:inventoryUndoneMessage,undefined,{workspaceTop:true,itemReceipt:itemName});
        else toast('Сервер подтвердил отмену. Данные игры обновлены.',undefined,{workspaceTop:true});
      }
      else if(current&&can('character'))offerSpendUndo(command,itemName);
    }
    return payload;
  }

  function offerSpendUndo(command,itemName){
    const key=snapshotKey();
    const undo=async()=>{
      if(key!==snapshotKey()||command.characterId!==activeContext?.characterId){
        toast('Игра изменилась. Проверь инвентарь перед отменой.',undefined,{error:true});
        return;
      }
      try{
        await campaignCommand('inventory-undo',{characterId:command.characterId,targetMutationId:command.mutationId},undefined,{quickInventory:{itemName}});
      }catch(error){toast(error.message,undefined,{error:true,persistent:true});}
    };
    toast(itemName?'−1 · '+itemName:'Списан 1 предмет',undo,{spentItemId:command.catalogId,itemReceipt:itemName});
  }

  async function submitPending() {
    const blocker=retryBlocker();
    if(blocker==='file'){
      message='Открой «Кампания → Перенос кампании» и выбери тот же файл, чтобы повторить запрос.';
      paint();throw new Error(message);
    }
    if(blocker==='catalog')throw new Error('Сначала сверь черновик с актуальными данными.');
    if(blocker==='sheet')throw new Error('Сначала сверь черновик с актуальным листом.');
    if(blocker==='person')throw new Error('Сначала сверь черновик с актуальной карточкой кампании.');
    if(blocker==='denied')throw new Error('Сервер отклонил этот черновик по правам. Скачай его и загрузи актуальную игру.');
    restoredCommands.delete(pending);
    if(pending.operation==='spell-set'&&typeof dismissBookNotice==='function')dismissBookNotice();
    status = 'saving'; message = ''; paint();
    const command=pending;
    try {
      const { operation, formDraftKey, permissionDenied, personConflict, sheetRefusal, catalogRefusal, campaignFileHash, walletOnly, ...body } = pending;
      if(operation==='campaign-person'){body.operation=body.personOperation;delete body.personOperation;}
      if(operation === 'inventory-charges'){body.operation=body.chargeAction;delete body.chargeAction;}
      if (operation === 'place-create' || operation === 'place-update') body.operation = operation === 'place-create' ? 'create' : 'update';
      if (operation === 'quest-create' || operation === 'quest-update') body.operation = operation === 'quest-create' ? 'create' : 'update';
      const url = operation==='multiclass-slot-binding'?'/api/class-advancement/multiclass-slot-binding':profileRecoveryOperations.has(operation) ? '/api/resources/'+operation : operation === 'campaign-person' ? '/api/campaign-people' : operation === 'campaign-import' ? '/api/import/campaign-memory' : operation === 'resource-undo' ? '/api/resources/undo' : operation === 'character-sheet-cartomancer' ? '/api/character-sheet/cartomancer' : operation === 'character-sheet-counter' ? '/api/character-sheet/counter' : operation === 'character-sheet-rune-shaper' ? '/api/character-sheet/rune-shaper' : operation === 'character-sheet-initiate-spell' ? '/api/character-sheet/initiate-spell' : operation === 'character-sheet-touched-spell' ? '/api/character-sheet/touched-spell' : operation === 'character-sheet-adept-spell' ? '/api/character-sheet/adept-spell' : operation === 'character-sheet-high-sorcery' ? '/api/character-sheet/high-sorcery' : operation === 'character-sheet' ? '/api/character-sheet' : operation === 'character-biography' ? '/api/character-biography' : operation === 'character-stats' ? '/api/character-stats' : operation === 'character-create' ? '/api/characters' : operation === 'proposal-create' ? '/api/proposals' : operation === 'proposal-decide' ? '/api/proposals/decide' : operation?.startsWith('place-') ? '/api/places' : operation?.startsWith('quest-') ? '/api/quests' : operation === 'spell-set' ? '/api/spellbook' : operation === 'import-active' ? (isMulticlassTransfer(body.file)?'/api/import/game-multiclass':'/api/import/active') : operation === 'inventory-charges' ? '/api/inventory/charges' : operation === 'inventory-remove' ? '/api/inventory/remove' : operation === 'inventory-undo' ? '/api/inventory/undo' : operation === 'inventory-add' ? '/api/inventory' : operation === 'session' ? '/api/sessions' : operation === 'create' ? '/api/campaigns' : operation === 'select' ? '/api/context/select' : '/api/workspace';
      const payload = await request(url, { method: operation ? 'POST' : 'PUT', headers: { 'Content-Type': 'application/json', 'X-Skaz-Client': 'local-v1' }, body: JSON.stringify(body) }, operation==='campaign-import'||isMulticlassTransfer(body.file)?60000:10000);
      // Replaying a rest from the sync menu also needs to refresh the menu and game lists.
      const retainPlay=operation==='multiclass-rest'?!payload.replayed&&payload.revision===revision+1:
        profileRecoveryOperations.has(operation)||operation==='character-sheet-cartomancer';
      apply(payload,{submitted:command,retainPages:retainPlay?['play']:[]});
      if (typeof formDraftKey === 'string' && [draftPrefix('proposal-form'),draftPrefix('entity-form')].some(prefix=>formDraftKey.startsWith(prefix))) { try { localStorage.removeItem(formDraftKey); } catch {} }
      return payload;
    } catch (error) {
      if([403,404].includes(error.status)&&pending){pending.permissionDenied=true;rememberDraft();}
      if(catalogRefusal(error.status)){
        pending.catalogRefusal=error.status;
        rememberDraft();
      }
      if(pending?.operation==='character-sheet'&&!pending.permissionDenied&&!retryableWriteFailure(error.status)){
        pending.sheetRefusal=error.status;
        sheetRefusals.set(pending,error.message);
        rememberDraft();
      }
      if(error.status===409&&pending?.operation==='campaign-person'){pending.personConflict=true;rememberDraft();}
      status = [403,404].includes(error.status) ? 'denied' : error.status === 409 ? 'conflict' : 'pending';
      if(status==='pending'&&error.status&&pending&&typeof pending==='object')restoredCommands.add(pending);
      if(!draftStored)message=isCatalogDraft()?'Не удалось обновить черновик в браузере.':'Черновик только в памяти вкладки. Скачай его перед закрытием.';
      else message=error.status?error.message:'Черновик сохранён в браузере. Повторный запрос не применит изменение дважды.';
      if (!error.status) error.message = 'Нет связи с сервером. Черновик можно отправить повторно.';
      paint();
      throw error;
    }
  }
  const canBindSlots=()=>advancementEnabled()&&profileEditorsAvailable()&&characterPermission()&&slotChoices.length>0;
  const hasBoundSlotFor=counters=>slotChoices.some(row=>row.counterId&&!row.adjustment&&counters.some(c=>c.id===row.counterId));
  const slotReviewCount=()=>slotChoices.filter(row=>row.adjustment).length;
  function editSlotBinding(trigger){
    if(!canBindSlots()||status!=='ready'||pending||resourceQueue?.length)return toast('Дождись сохранения игры');
    const key=snapshotKey(),rows=slotChoices;
    const counters=new Map(characterSheet.counters.map(row=>[row.id,row]));
    const title=row=>(row.pool==='pact'?'Договор':'Общие')+' · '+row.circle+' круг';
    const label=id=>{
      const counter=counters.get(id);
      return counter?counter.name+' · '+counter.current+'/'+counter.max:'Нет счётчика';
    };
    modal('<h2>Связать ячейки со счётчиками</h2><form id="magic-binding" data-close-on-route-change>'+
      '<p>Выбери запас и счётчик. Привязка и снятие связи сохраняют остаток.</p>'+
      '<label>Запас ячеек<select name="slot" required><option value="">Выбери запас</option></select></label>'+
      '<label>Счётчик<select name="counter" required></select></label>'+
      '<p role="status" id="magic-binding-preview"></p><div class="actions">'+
      '<button class="primary" type="submit" aria-describedby="magic-binding-preview">Связать</button></div></form>',{focusReturn:trigger});
    const form=document.getElementById('magic-binding'),slot=form.elements.namedItem('slot');
    const counter=form.elements.namedItem('counter'),button=form.querySelector('button'),note=form.querySelector('[role=status]');
    const unlink=document.createElement('button');
    unlink.type='submit';
    unlink.textContent='Снять связь';
    const balance=value=>value.current+'/'+value.maximum;
    rows.forEach((row,i)=>slot.add(new Option(title(row)+(row.adjustment?' · сверить':row.counterId?' · связан':''),String(i))));
    const canUpdate=row=>row.adjustment?.mode==='preserve-spent'||row.adjustment?.mode==='move-pact';
    const suggested=rows.findIndex(canUpdate);
    if(suggested>=0&&slotReviewCount()===1)slot.value=String(suggested);
    function refresh(){
      const row=rows[slot.value];
      unlink.remove();
      counter.replaceChildren();
      button.disabled=!row;
      if(!row){
        counter.disabled=true;
        button.textContent='Связать';
        note.textContent='Выбери круг и запас, чтобы настроить связь.';
        return;
      }
      counter.disabled=!!row.counterId;
      if(row.counterId)counter.add(new Option(label(row.counterId),''));
      else{
        counter.add(new Option('Выбери счётчик',''));
        for(const id of row.counterIds)counter.add(new Option(label(id),id));
      }
      const adjustment=row.adjustment;
      if(canUpdate(row)){
        const move=adjustment.mode==='move-pact';
        const change=move?'Договор: '+row.circle+' → '+adjustment.targetCircle+' круг. ':'';
        note.textContent=change+'Ячейки '+balance(adjustment.before)+' → '+balance(adjustment.after)+
          '. Потрачено: '+adjustment.spent+(move?'. Общие ячейки не изменятся.':'. Связь сохранится.');
        button.textContent=move?'Перенести на '+adjustment.targetCircle+' круг':'Обновить максимум';
        button.after(unlink);
      }else{
        button.textContent=row.counterId?'Снять связь':'Связать';
        note.textContent=adjustment?'Нужна ручная сверка. Сними связь и проверь остаток в «Магия → Настроить». Сам счётчик останется у героя.':
          row.counterId?'Сам счётчик останется у героя.':'Показаны свободные счётчики с максимумом '+row.maximum+'.';
      }
    }
    slot.onchange=refresh;
    refresh();
    form.onsubmit=async event=>{
      event.preventDefault();
      if(button.disabled||document.getElementById('magic-binding')!==form||!document.getElementById('dialog').open)return;
      const row=rows[slot.value];
      if(!row)return;
      const canAdjust=canUpdate(row);
      const preserveSpent=canAdjust&&event.submitter===button;
      if(canAdjust&&!preserveSpent&&event.submitter!==unlink)return;
      const move=preserveSpent&&row.adjustment.mode==='move-pact';
      const circle=move?row.adjustment.targetCircle:row.circle;
      const counterId=row.counterId?(preserveSpent?row.counterId:null):counter.value;
      if(!row.counterId&&!row.counterIds.includes(counterId))return;
      button.disabled=unlink.disabled=slot.disabled=counter.disabled=true;
      try{
        const result=await saveCharacterSetting('multiclass-slot-binding',canBindSlots()&&status==='ready',
          {version:1,pool:row.pool,circle,counterId,...(preserveSpent?{preserveSpent:true}:{}),
           ...(move?{previousCircle:row.circle}:{})},key);
        if(document.getElementById('magic-binding')===form)closeModal();
        if(sameWorkspaceContext(result.context)){
          const saved=result.multiclassSlotBinding?.balance;
          const text=saved?balance(saved.before)+' → '+balance(saved.after):counterId?'связан счётчик '+label(counterId):'связь снята';
          toast(title({pool:row.pool,circle})+' · '+text);
        }
      }catch(error){note.textContent=error.message+' Закрой окно и сверь состояние игры.';}
    };
  }
  function saveCharacterSetting(operation,writable,choices,key) {
    requirePermission('character');
    if(demo||!writable||key!==snapshotKey())throw new Error('Игра или права изменились');
    if(pending||resourceQueue?.length)throw new Error('Сначала дождись сохранения предыдущих действий');
    pending={operation,mutationId:crypto.randomUUID(),expectedRevision:revision,
      characterId:activeContext.characterId,...choices};
    rememberDraft();
    return sendPending();
  }
  const saveRuneShaper=(choices,key)=>saveCharacterSetting('character-sheet-rune-shaper',runeShaper?.writable,choices,key);
  const saveHighSorcery=(choices,key)=>saveCharacterSetting('character-sheet-high-sorcery',highSorcery?.writable,choices,key);
  const saveAdeptSpell=(choice,key)=>saveCharacterSetting('character-sheet-adept-spell',
    adeptSpells.find(row=>row.featId===choice.featId)?.writable,choice,key);
  const saveTouchedSpell=(choice,key)=>saveCharacterSetting('character-sheet-touched-spell',
    touchedSpells.find(row=>row.featId===choice.featId)?.writable,choice,key);
  const saveInitiateSpell=(choice,key)=>saveCharacterSetting('character-sheet-initiate-spell',
    initiateSpells.find(row=>row.featId===choice.featId)?.writable,choice,key);
  const saveCartomancer=(choice,key)=>saveCharacterSetting('character-sheet-cartomancer',cartomancer?.writable,choice,key);
  async function featSpellPreview(path,fields,key){
    const preview=await request(path+'?'+new URLSearchParams(fields));
    if(!sameWorkspaceContext(preview.context)||preview.revision!==revision||key!==snapshotKey())
      throw new Error('Игра изменилась. Открой выбор заново');
    return preview.warnings;
  }
  const cartomancerPreview=({classId,spellId},key)=>featSpellPreview('/api/character-sheet/cartomancer',{classId,spellId},key);
  const initiateSpellPreview=({featId,spellId,...source},key)=>
    featSpellPreview('/api/character-sheet/initiate-spell',{featId,spellId,
      ...Object.fromEntries(Object.entries(source).map(([field,value])=>[field,value??'']))},key);
  const wizardRestAvailable=()=>canBindSlots()&&hasWizard&&slotChoices.some(row=>row.pool==='shared'&&row.counterId);
  const classRestAvailable=()=>wizardRestAvailable()||canBindSlots()&&slotChoices.some(row=>row.pool==='pact'&&row.counterId);
  async function previewClassRest(key,day){
    const ready=()=>classRestAvailable()&&status==='ready'&&!pending&&!resourceQueue?.length&&key===snapshotKey();
    if(!ready())throw Error('Дождись сохранения и открой отдых заново');
    const characterId=activeContext.characterId;
    const query=new URLSearchParams({version:'1',characterId,expectedRevision:String(revision),rest:'short-rest'});
    if(day!==undefined)query.set('arcaneRecoveryDay',String(day));
    const result=await request('/api/resources/multiclass-rest?'+query);
    if(day!==undefined&&result.arcaneRecovery?.day!==day)throw Error('Проверь игровой день и повтори запрос');
    if(!ready()||result.characterId!==characterId||result.revision!==revision||result.version!==1||result.rest!=='short-rest'){
      throw Error('Игра изменилась. Открой отдых заново');
    }
    return result;
  }
  function saveClassRest(key,arcaneRecovery){
    return saveCharacterSetting('multiclass-rest',classRestAvailable()&&status==='ready',{version:1,rest:'short-rest',...(arcaneRecovery?{arcaneRecovery}:{})},key);
  }
  async function shortRestProfile(){
    requirePermission('character');
    if(demo||!activeContext||!featShortRestAvailable)throw new Error('Короткий отдых сейчас недоступен');
    pending={operation:'profile-short-rest',mutationId:crypto.randomUUID(),expectedRevision:revision,
      characterId:activeContext.characterId};
    rememberDraft();
    return sendPending();
  }
  function featInitiativeRecoveryAvailable(){
    return permissions?.character!==false&&Boolean(characterSheet?.counters.some(counter=>
      initiativeFeatCounterIds.has(counter.id)&&SkazProfileRules.counterNeedsRecovery(counter)));
  }
  async function confirmProfileInitiative(){
    requirePermission('character');
    if(demo||pending||!activeContext||!featInitiativeRecoveryAvailable())throw new Error('Отметка инициативы сейчас недоступна');
    pending={operation:'profile-initiative',mutationId:crypto.randomUUID(),expectedRevision:revision,
      characterId:activeContext.characterId,sessionId:activeContext.sessionId};
    rememberDraft();
    return sendPending();
  }
  const statsFields=[['str','Сила',1,Number.MAX_SAFE_INTEGER],['dex','Ловкость',1,Number.MAX_SAFE_INTEGER],['con','Телосложение',1,Number.MAX_SAFE_INTEGER],['int','Интеллект',1,Number.MAX_SAFE_INTEGER],['wis','Мудрость',1,Number.MAX_SAFE_INTEGER],['cha','Харизма',1,Number.MAX_SAFE_INTEGER],['armorClass','Класс доспеха',0,100],['initiative','Инициатива',-20,40],['speed','Скорость, футы',0,1000]];
  async function saveBiography(field,value){
    const batch=typeof field==='object'&&field!==null;
    const patch=batch?{changes:Object.fromEntries(Object.entries(field).map(([id,text])=>[id,SkazCharacterBiography.validate(id,text)])),...(value?{stats:value}:{})}
      :{field,value:SkazCharacterBiography.validate(field,value)};
    if(demo)throw new Error('Для сохранения листа нужен индивидуальный вход');
    if(!profileEditorsAvailable()||!activeContext)throw new Error('Редактирование листа временно недоступно');
    if(status!=='ready'||pending)throw new Error('Сначала заверши сохранение или восстанови соединение');
    requirePermission('character');
    if(batch?!value&&!Object.keys(patch.changes).length:patch.value===(characterBiography[field]??''))return;
    pending={operation:'character-biography',mutationId:crypto.randomUUID(),expectedRevision:revision,
      characterId:activeContext.characterId,...patch};
    const command=pending;
    rememberDraft();
    try{return await sendPending();}
    catch(error){
      if(pending===command&&status==='pending'&&!error.status){
        error.unconfirmedBiography=true;
        if(batch){
          error.sheetReceipt={confirmed:false};
          sheetReceipts.set(command,error.sheetReceipt);
        }
      }
      throw error;
    }
  }
  async function commit(next, label, formDraftKey, {walletOnly=false,confirmedProfileRest=false,zeroHpRest=false}={}) {
    if (demo) {
      localStorage.setItem('skaz-v1', JSON.stringify(next));
      return;
    }
    if (status !== 'ready') throw new Error('Сначала заверши сохранение или восстанови соединение');
    requirePermission('character');
    pending = { mutationId: crypto.randomUUID(), expectedRevision: revision, label, state: clean(next),
      ...(confirmedProfileRest?{operation:'profile-long-rest',characterId:activeContext.characterId,...(zeroHpRest?{zeroHpRest:true}:{})}:{}),
      ...(formDraftKey?{formDraftKey}:{}), ...(walletOnly?{walletOnly}:{}) };
    rememberDraft();
    return sendPending();
  }
  function download(value, filename) {
    const url = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)], { type: 'application/json;charset=utf-8' }));
    const link = document.createElement('a'); link.href = url; link.download = filename; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  function downloadDraft(draft) {
    if(draft.kind==='resource-queue')return download({schemaVersion:draft.schemaVersion,baseline:draft.baseline,commands:draft.commands},'skaz-resource-queue.json');
    if (draft.kind === 'entity-form') return download({ app: 'skaz-form-draft', ...draft, note: 'Локальный ввод формы. Это не запись сервера и не файл импорта игры.' }, 'skaz-'+draft.entityKind+'-draft.json');
    if (draft.kind === 'proposal-form') download({ app: 'skaz-form-draft', ...draft, note: 'Локальный текст формы. Это не запись сервера и не файл импорта игры.' }, 'skaz-event-draft.json');
    else if (draft.operation) download({ app: 'skaz-command', command: draft, note: 'Копия команды для сверки. Доступные действия указаны в меню СКАЗ исходной вкладки. Это не файл импорта прогресса.' }, 'skaz-pending-command.json');
    else download({ app: 'skaz', schemaVersion: 1, state: draft.state }, 'skaz-unsaved-draft.json');
  }
  function historyFocusPoint(control){
    const row=control?.closest?.('[data-history-entry]');
    if(row)return {entry:row.dataset.historyEntry,action:control!==row};
    if(control?.id==='history-scope'||control?.id==='history-refresh')return {id:control.id};
    return null;
  }
  function historyControlVisible(content,control){
    if(!control)return false;
    const box=control.getBoundingClientRect(), panel=content.getBoundingClientRect();
    const dialog=content.parentElement, dialogBounds=dialog.getBoundingClientRect();
    const viewport=window.visualViewport;
    const top=Math.max(panel.top,dialogBounds.top+dialog.clientTop,viewport?.offsetTop??0);
    const bottom=Math.min(panel.bottom,dialogBounds.top+dialog.clientTop+dialog.clientHeight,(viewport?.offsetTop??0)+(viewport?.height??window.innerHeight));
    return box.bottom>top&&box.top<bottom;
  }
  function historyViewPosition(content,focus,keepScroll,revealFocus){
    const top=keepScroll?content.scrollTop:0;
    const left=keepScroll?content.scrollLeft:0;
    const anchors=[];
    if(top>0){
      const panel=content.getBoundingClientRect();
      for(const entry of content.querySelectorAll('[data-history-entry]')){
        const rect=entry.getBoundingClientRect();
        if(rect.top>=panel.bottom)break;
        if(rect.bottom>panel.top)anchors.push({key:entry.dataset.historyEntry,y:rect.top});
      }
    }
    return {top,left,anchors,focus,revealFocus};
  }
  function restoreHistoryView(content,position){
    const entries=[...content.querySelectorAll('[data-history-entry]')];
    const find=key=>entries.find(entry=>entry.dataset.historyEntry===key)||
      (key?.startsWith('queued:')?entries.find(entry=>entry.dataset.historyEntry==='saved:'+key.slice('queued:'.length)):null);
    let firstVisible;
    content.scrollTop=position.top;
    content.scrollLeft=position.left;
    for(const {key,y} of position.anchors){
      firstVisible=find(key);
      if(firstVisible){
        content.scrollTop+=firstVisible.getBoundingClientRect().top-y;
        break;
      }
    }
    const focus=position.focus;
    if(!focus)return;
    if(focus.id){
      document.getElementById(focus.id)?.focus({preventScroll:true});
    }else{
      // A replay can save both rows. Show the result of the user's undo first.
      const inverse=focus.inverse?find(focus.inverse):null;
      if(inverse){
        inverse.focus({preventScroll:true});
        if(position.revealFocus)inverse.scrollIntoView({block:'start',inline:'nearest'});
        return;
      }
      const row=find(focus.entry);
      const action=focus.action&&row?.querySelector('button:not([disabled])');
      (action||row||firstVisible||content).focus({preventScroll:true});
    }
    if(position.revealFocus)revealWorkspaceDialogControl({resized:true});
  }
  function bindHistoryReading(view){
    // One entry point for reading, even if the latest change has no action.
    const rows=[...view.querySelectorAll('[data-history-entry]')];
    if(!rows.length)return;
    const first=rows[0];
    if(!first.querySelector('button')){
      first.tabIndex=0;
      first.onfocus=()=>{
        if(first.matches(':focus-visible')&&first.getBoundingClientRect().top<view.parentElement.getBoundingClientRect().top)
          first.scrollIntoView({block:'start',inline:'nearest'});
      };
    }
    view.onkeydown=event=>{
      if(event.defaultPrevented||event.altKey||event.ctrlKey||event.metaKey||event.shiftKey)return;
      const step=event.key==='ArrowDown'?1:event.key==='ArrowUp'?-1:0;
      if(!step)return;
      const index=rows.indexOf(event.target.closest('[data-history-entry]'));
      const next=rows[index+step];
      if(index<0||!next)return;
      event.preventDefault();
      next.focus({preventScroll:true});
      next.scrollIntoView({block:'start',inline:'nearest'});
    };
  }
  let historyRequestSerial=0;
  async function showResourceHistory(scope='session', previousView=null){
    const pageAtOpen=document.body?.dataset?.page;
    const routeAtOpen=typeof routeVersion==='number'?routeVersion:0;
    const dialog=document.getElementById('dialog');
    const content=document.getElementById('dialog-content');
    const wasOpen=dialog.open, before=content.firstElementChild;
    const stillShowingHistory=()=>document.body?.dataset?.page===pageAtOpen&&
      (typeof routeVersion!=='number'||routeVersion===routeAtOpen)&&(previousView
      ?dialog.open&&content.firstElementChild===previousView.element
      :dialog.open===wasOpen&&content.firstElementChild===before);
    if(!stillShowingHistory())return;
    if(!historyAvailable())return toast('История сейчас недоступна');
    const requestSerial=++historyRequestSerial;
    const key=snapshotKey(),queued=structuredClone(resourceContextMatches()?resourceQueue?.data?.commands||[]:[]);let changes=[],unavailable=false;
    if(can('history')){try{({changes}=await request('/api/history?scope='+scope));}catch{unavailable=true;}}
    else unavailable=true;
    if(requestSerial!==historyRequestSerial||!stillShowingHistory()||previousView&&status==='saving')return;
    if(key!==snapshotKey())throw new Error('Игра изменилась. Открой историю заново');
    const chargeInstance=r=>Number.isSafeInteger(r.unit)&&r.unit>=0?' · экземпляр №\u00a0'+(r.unit+1):'';
    const title=r=>{
      if(r.kind==='charges')return (r.name||'Заряды')+chargeInstance(r);
      if(r.kind==='coin')return (Object.hasOwn(coinNames,r.coin)?coinNames[r.coin]:'Монеты');
      return r.name||({deathSaves:'Спасброски от смерти',concentrationChecks:'Проверки концентрации',concentration:'Концентрация',health:'Здоровье',tempHp:'Временные хиты',hp:'Хиты',maxHp:'Максимум хитов',gold:'Золото',inspiration:'Вдохновение',slot:r.level+' круг',counter:'Счётчик '+r.counterId,quantity:'Количество предметов',note:'Личная заметка'}[r.kind]||'Ресурс');
    };
    const chargeTarget=r=>r?.kind==='charges'&&chargeInstance(r)
      ?(r.name||'Заряды').replace(/^Заряды: /,'')+' №\u00a0'+(r.unit+1):'';
    const undoButton=(attribute,id,resource)=>{
      const target=chargeTarget(resource);
      const label=target?'Отменить · '+target:'Отменить';
      return `<button ${attribute}="${esc(String(id))}"${target?' data-charge-undo':''}>${esc(label)}</button>`;
    };
    const formatChange=change=>{
      if(change.resource.kind==='note')return '';
      if(change.resource.kind==='manualCast'){
        const note=SkazPlayPresentation.note(change.record,SkazCasting.readManualNote(change.record));
        return '<p>'+esc(change.undone?'Ручная запись отменена.':note.text)+'</p>';
      }
      return '<p>'+esc(title(change.resource))+': '+esc(change.before??'неизвестно')+' → '+esc(change.after??'неизвестно')+'</p>';
    };
    const items=queued.some(c=>c.resource.kind==='charges')?queuedInventory()?.entries:null;
    const localRows=queued.map(command=>{
      // Enrich only the history view. Replay must keep the original resource payload.
      if(command.resource.kind==='charges'){
        const name=items?.find(item=>item.catalogId===command.resource.catalogId)?.entry?.name?.ru;
        if(name)command.resource.name=name;
      }
      let reason='';try{resourceQueue.undoInfo(command.mutationId);}catch(error){reason=error.message;}
      if(!reason&&status==='resource-conflict')reason='Сначала сверь очередь с сервером; отмена при конфликте недоступна';
      if(!reason&&resourceSending)reason='Дождись завершения отправки очереди';
      if(!reason&&pending)reason='Сначала разреши несохранённую правку листа';
      const casting=command.resource.kind==='cast',castReceipt=casting?(command.resource.receipt||{before:command.before,after:command.resource.command.cost===null||command.resource.command.cost.kind==='manual'?0:command.before-1}):null;
      const health=command.resource.kind==='health'?SkazHealth.project(command.before,command.maximum,command.resource.temporaryBefore,command.resource,command.delta,command.resource.concentrationBefore,command.resource.checksBefore,command.mutationId):null;
      const allowed=!reason&&canResource()&&!resourceSending;
      const manual=casting&&(command.resource.command?.cost?.kind==='manual'||castReceipt.cost?.kind==='manual');
      const label=manual?'Ручное сотворение · без расхода':casting?'Сотворение '+(command.resource.command?.spell?.name||''):title(command.resource);
      const next=casting?(command.resource.operation==='restore'?castReceipt.before:castReceipt.after):health?health.hp:command.resource.kind==='counter'?command.before+command.delta:Math.max(0,Math.min(command.maximum,command.before+command.delta));
      return `<div class="list-row history-pending" data-history-entry="queued:${esc(command.mutationId)}" tabindex="-1"><div><strong>${command.targetMutationId?'Отмена · ':''}${esc(label)}${manual||command.resource.kind==='note'?'':': '+command.before+' → '+next}${health?' · временные '+command.resource.temporaryBefore+' → '+health.tempHp:''}</strong><small>${esc(resourceQueue?.data?.createdAt?.[command.mutationId]?new Date(resourceQueue.data.createdAt[command.mutationId]).toLocaleString('ru-RU'):'Время не записано')} · Ждёт подтверждения сервера</small>${!allowed?'<small>'+esc(reason||'Отмена недоступна с текущими правами')+'</small>':''}</div>${allowed?undoButton('data-queued-undo',command.mutationId,command.resource):''}</div>`;
    }).join('')+(pending?'<div class="list-row history-pending"><strong>Правка листа · ждёт подтверждения сервера</strong></div>':'');
    const controls=`<div class="history-controls">
      <button type="button" id="history-scope">${scope==='session'?'Показать все сессии':'Только текущая сессия'}</button>
      <button type="button" id="history-refresh">Обновить историю</button>
    </div>`;
    const markup=`<section id="history-view" data-fit-dialog-viewport data-safe-entry><h2 id="history-title">История изменений</h2>${controls}${queued.length+changes.length>1?'<small>↑ и ↓ — по записям · Tab — к действиям</small>':''}${localRows}${unavailable?'<p>Серверная история сейчас недоступна. Операции со статусом ожидания ещё не подтверждены сервером.</p>':''}<p>${scope==='session'?'Последние 50 сохранений текущей сессии. Старые записи без привязки доступны во всех сессиях.':'Последние 50 доступных сохранений всех сессий.'} Отмена здоровья восстанавливает связанные хиты и концентрацию, если после него здоровье не менялось. Отмена других ресурсов добавляет обратное изменение к текущему остатку; она не перематывает последующие действия. После ручных правок или при выходе за границы нужна сверка.</p>${changes.map((item,i)=>`<div class="list-row" data-history-entry="saved:${esc(item.mutationId)}" tabindex="-1"><div><strong>${esc(item.label)}</strong><small>${esc(new Date(item.createdAt).toLocaleString('ru-RU'))} · Сохранено</small>${(item.changes||[]).map(formatChange).join('')}${!item.canUndo?`<small>${esc(item.undoReason||'Отмена недоступна')}</small>`:''}</div>${item.canUndo?undoButton('data-resource-undo',i,item.changes?.length===1?item.changes[0].resource:null):''}</div>`).join('')||(unavailable?'':'<p>Подтверждённых сохранений нет.</p>')}</section>`;
    if(previousView){
      const active=document.activeElement;
      const lostFocus=!active||active===document.body||active===content||active===dialog;
      const focus=historyFocusPoint(active)||(lostFocus?previousView.focus:null);
      const previousRow=lostFocus&&focus?.entry
        ?[...content.querySelectorAll('[data-history-entry]')].find(row=>row.dataset.historyEntry===focus.entry)
        :null;
      const previousControl=lostFocus
        ?focus?.id?document.getElementById(focus.id):(focus?.action&&previousRow?.querySelector('button'))||previousRow
        :active;
      if(focus?.entry&&focus.entry===previousView.focus?.entry&&previousView.focus.inverse)focus.inverse=previousView.focus.inverse;
      const position=historyViewPosition(content,focus,scope===previousView.scope,historyControlVisible(content,previousControl));
      modal(markup,{retainView:true,revealFocusOnResize:true});
      restoreHistoryView(content,position);
    }else modal(markup,{revealFocusOnResize:true});
    const historyView=content.firstElementChild;
    bindHistoryReading(historyView);
    const refreshHistory=(nextScope=scope,focus=null)=>showResourceHistory(nextScope,{element:historyView,scope,focus});
    $$('[data-queued-undo]').forEach(button=>button.onclick=async()=>{
      try{
        if(key!==snapshotKey()||!canResource()||resourceSending)throw new Error('Игра или очередь изменилась. Обнови историю');
        const focus=document.activeElement===button?historyFocusPoint(button):null;
        const inverse=resourceQueue.enqueueUndo(button.dataset.queuedUndo,crypto.randomUUID());
        if(focus)focus.inverse='queued:'+inverse.mutationId;
        resourceGeneration++;status='resource-pending';projectResources();render('resources',{resourceQueueChanged:true});
        // A replay can confirm the original command before its inverse loses the reply.
        // Read the remaining queue only after the send attempt settles.
        const context=contextKey(),serial=++historyRequestSerial;
        const enabled=historyControls.filter(control=>!control.disabled);
        for(const control of enabled)control.disabled=true;
        try{
          await flushResources();
          if(context===contextKey()&&serial===historyRequestSerial)await refreshHistory(scope,focus);
        }finally{
          for(const control of enabled)control.disabled=false;
        }
      }catch(error){toast(error.message);}
    });
    const scopeButton=$('#history-scope'), refreshButton=$('#history-refresh');
    scopeButton.onclick=()=>refreshHistory(scope==='session'?'all':'session',historyFocusPoint(scopeButton)).catch(error=>toast(error.message));
    refreshButton.onclick=()=>refreshHistory(scope,historyFocusPoint(refreshButton)).catch(error=>toast(error.message));
    const undoButtons=$$('[data-resource-undo]');
    const historyControls=[scopeButton,refreshButton,...undoButtons];
    for(const button of undoButtons){
      let retryCommand=null;
      const canReplay=()=>retryCommand&&status==='pending'&&pending===retryCommand;
      button.onclick=async()=>{
        if(button.disabled)return;
        const retrying=canReplay();
        if(key!==snapshotKey()||(!retrying&&!can('character')))return toast('Игра изменилась. Открой историю заново',undefined,{error:true,persistent:true});
        const item=changes[Number(button.dataset.resourceUndo)];
        const operation=item.undoKind==='inventory'?'inventory-undo':'resource-undo';
        const focus=document.activeElement===button?historyFocusPoint(button):null;
        historyControls.forEach(control=>control.disabled=true);
        try{
          const inverseId=retrying?retryCommand.mutationId:crypto.randomUUID();
          if(focus)focus.inverse='saved:'+inverseId;
          if(retrying){
            await sendPending();
            toast('Отмена сохранена');
          }else{
            await campaignCommand(operation,{characterId:activeContext.characterId,targetMutationId:item.mutationId},undefined,{closeDialog:false,mutationId:inverseId});
          }
          await refreshHistory(scope,focus);
        }catch(error){
          const temporary=!error.status||error.status===408||error.status===429||error.status>=500;
          retryCommand=temporary&&status==='pending'&&pending?.operation===operation&&
            pending.targetMutationId===item.mutationId&&key===snapshotKey()?pending:null;
          if(retryCommand){
            const resource=item.changes?.length===1?item.changes[0].resource:null;
            const name=chargeTarget(resource);
            button.textContent=name?'Повторить отмену · '+name:'Повторить';
            button.setAttribute('aria-label',name?button.textContent:'Повторить сохранение отмены');
          }
          const visibleHistory=dialog.open&&content.firstElementChild===historyView&&document.body?.dataset?.page===pageAtOpen;
          toast(error.message,undefined,{error:true,persistent:true,inDialog:visibleHistory&&!retryCommand});
        }finally{
          const retryAvailable=canReplay(),canUndo=can('character');
          for(const control of historyControls){
            control.disabled=retryAvailable?control!==button:!canUndo&&undoButtons.includes(control);
          }
          if(focus&&dialog.open&&content.firstElementChild===historyView&&document.activeElement===document.body){
            const target=button.disabled?button.closest('[data-history-entry]'):button;
            const revealFocus=historyControlVisible(content,target);
            target?.focus({preventScroll:true});
            if(revealFocus)revealWorkspaceDialogControl({resized:true});
          }
        }
      };
    }
  }
  let dismissReadFailure;
  document.addEventListener('toggle',event=>{
    if(event.target.id==='session-menu'&&event.target.open){
      dismissReadFailure?.();
      dismissReadFailure=null;
    }
  },true);
  function reviewCurrentData(command=pending){
    if(!command||pending!==command||status==='loading'||status==='saving')return false;
    modal('<h2>Загрузить актуальное?</h2><p class="pending-data-explanation">Черновик исчезнет из очереди после успешной загрузки. Чтобы оставить копию, скачай его.</p><div class="dialog-actions pending-data-actions"><button id="keep-draft">Скачать черновик</button><button id="discard-draft">Загрузить актуальное</button></div>');
    $('#keep-draft').onclick=()=>{if(pending===command)downloadDraft(command);};
    $('#discard-draft').onclick=async()=>{
      if(pending!==command)return;
      closeModal();
      const route=typeof routeVersion==='number'?routeVersion:null;
      await load({discard:command});
      // Don't cover a different task if the player moved on while waiting.
      if(pending!==command||!['error','denied'].includes(status)||
         (route!==null&&route!==routeVersion)||document.getElementById('dialog')?.open||
         document.getElementById('session-menu')?.open)return;
      const explanation=status==='denied'?'Нет доступа к игре.':'Не удалось загрузить игру.';
      dismissReadFailure=toast(explanation+' Черновик в меню СКАЗ.',undefined,
        {error:true,workspaceTop:true,dismissible:true});
    };
    return true;
  }
  function entityDraftLabel(draft){
    const names={quest:'Задание',place:'Место',sheet:'Свой класс',stats:'Характеристики',resource:'Ресурсы'};
    const title=draft.entityKind==='sheet'?draft.values?.className:['stats','resource'].includes(draft.entityKind)?'Ручной ввод':draft.values?.title;
    return [names[draft.entityKind]||'Форма',typeof title==='string'&&title.trim()?title.trim():'Без названия',draft.campaignName,draft.characterName,draft.sessionName,Number.isSafeInteger(draft.revision)?'версия '+draft.revision:''].filter(value=>typeof value==='string'&&value.trim()).join(' · ');
  }
  async function exportState() {
    if(Object.keys(characterBiography).length)return toast('Полная копия текстовых блоков требует экспорт игры v17');
    if(state.coins)return toast('Остатки монет требуют активную игру v16');
    if(state.conditions!==undefined)return toast('Состояния требуют активную игру v14');
    if(state.deathSaves!==undefined)return toast('Спасброски от смерти требуют активную игру v12');
    if(state.concentrationChecks!==undefined)return toast('Проверки концентрации требуют активную игру v12');
    if(state.tempHp!==undefined)return toast('Временные хиты требуют активную игру v11');
    if(characterStats||characterSheet)return toast('Ручные характеристики требуют активную игру v9 или SQLite backup');
    const filename='skaz-backup.json';
    const file=state=>({app:'skaz',schemaVersion:1,exportedAt:new Date().toISOString(),state:clean(state)});
    if(demo)return download(file(state),filename);
    try{
      requirePermission('export');
      const key=snapshotKey(),revisionAtStart=revision,contextAtStart=contextKey();
      const snapshot=await request('/api/export');
      requireWorkspaceSnapshot(snapshot);
      if(snapshot.app!=='skaz'||key!==snapshotKey()||snapshot.revision!==revisionAtStart||
         JSON.stringify(snapshot.context)!==contextAtStart)return toast('Игра изменилась. Обнови страницу перед экспортом.');
      download(file(snapshot.state),filename);
    }catch(error){toast(error.message||'Не удалось скачать игру');}
  }
  function missingFeatCardCount(file,ledger=file.advancement) {
    const events=file.schemaVersion>=13?ledger?.events:null;
    if(!Array.isArray(events)||!Array.isArray(file.catalog?.entries))return 0;
    const missing=new Set(events.map(event=>event?.feat?.catalogId).filter(id=>typeof id==='string'&&id));
    for(const entry of file.catalog.entries){
      if(entry?.kind==='mechanic'&&entry.mechanic?.category==='feat')missing.delete(entry.id);
    }
    return missing.size;
  }
  async function exportActive() {
    if (demo || status !== 'ready') return toast('Сначала сохрани черновик или загрузи актуальные данные');
    const key = JSON.stringify(activeContext), version = revision;
    const dialog=document.getElementById('dialog'),content=document.getElementById('dialog-content'),view=content.firstElementChild;
    function reportMissingCards(file,ledger) {
      const missing=missingFeatCardCount(file,ledger);
      if(missing)toast('Черты в файле. Нет карточек: '+missing+'.',undefined,
        {inDialog:dialog.open&&content.firstElementChild===view});
    }
    try {
      const fileVersion=activeTransferVersion();
      if(multiclassHistory){
        const packageFile=await request('/api/export/game-multiclass');
        const game=packageFile.game;
        if(!isMulticlassTransfer(packageFile)||!Array.isArray(packageFile.classGraph?.classes)||
         !packageFile.classGraph.classes.length||![16,17].includes(game?.schemaVersion))throw new Error('Сервер не подтвердил перенос мультикласса');
        if(key!==JSON.stringify(activeContext)||version!==revision||JSON.stringify(game.source?.context)!==key||
         game.source?.revision!==version)return toast('Игра изменилась. Обнови страницу перед экспортом.');
        if(fileVersion>=17&&(game.schemaVersion!==17||!Object.hasOwn(game,'characterBiography')))throw new Error('Сервер не подтвердил перенос текстовых блоков');
        normalizedSheet(game.characterSheet);
        normalizedStats(game.characterStats);
        download(packageFile,'skaz-game-multiclass.json');
        reportMissingCards(game,packageFile.classGraph.legacyLedger);
        return;
      }
      const file = await request('/api/export/active-v'+fileVersion);
      if (key !== JSON.stringify(activeContext) || version !== revision || JSON.stringify(file.source?.context) !== key || file.source?.revision !== version) return toast('Игра изменилась. Обнови страницу перед экспортом.');
      if(file.app!=='skaz-active'||file.schemaVersion!==fileVersion||!Object.hasOwn(file,'characterStats'))throw new Error('Сервер не подтвердил перенос листа v'+fileVersion);
      if(fileVersion>=17&&!Object.hasOwn(file,'characterBiography'))throw new Error('В экспорте отсутствуют текстовые блоки');
      if(fileVersion>=13&&!Object.hasOwn(file,'advancement'))throw new Error('В экспорте отсутствует история повышения');
      if(!Object.hasOwn(file,'characterSheet'))throw new Error('В экспорте отсутствует ручной лист');normalizedSheet(file.characterSheet);
      normalizedStats(file.characterStats);
      download(file, 'skaz-active-v'+fileVersion+'.json');
      reportMissingCards(file);
    } catch (error) { toast(error.message || 'Не удалось скачать игру'); }
  }
  function previewActive(file,returnTo,packageFile=file) {
    let walletPreview='';
    if(file.state&&Object.hasOwn(file.state,'coins')){
      if(file.schemaVersion<16)throw new Error('Остатки монет требуют формат v16');
      const coins=SkazCoinWallet.requireImportEnabled(file.state.coins,coinWalletEnabled());
      if(!Number.isSafeInteger(file.state.gold)||file.state.gold<0||file.state.gold>SkazCoinWallet.maximum)throw new Error('Некорректный остаток золота');
      const {counts,present}=SkazCoinWallet.balance(file.state.gold,coins);
      walletPreview='<p>Кошелёк: '+esc(present.map(kind=>coinNames[kind]+' '+counts[kind]).join(' · ')||'пусто')+'.</p>';
    }
    if(file.schemaVersion>=13&&((file.advancement&&document.body?.dataset?.classAdvancement!=='enabled')||!Object.hasOwn(file,'advancement')))throw new Error('Для этого файла нужен включённый режим повышения и история происхождения.');
    if(file.schemaVersion<17&&file.characterSheet?.dragonbornBreath)throw new Error('Привязка оружия дыхания требует формат v17');
    if(file.schemaVersion<15&&SkazProfileRules.requiresV15({stats:file.characterStats,sheet:file.characterSheet}))throw new Error('Ручные отклонения требуют формат v15');
    if(file.schemaVersion<14&&file.state?.conditions!==undefined)throw new Error('Состояния требуют формат v14');
    if(file.state?.conditions!==undefined)SkazConditions.validate(file.state.conditions);
    if(file.schemaVersion<12&&(file.state?.concentrationChecks!==undefined||file.state?.deathSaves!==undefined))throw new Error('Проверки концентрации требуют формат v12');
    if(file.schemaVersion<11&&file.state?.tempHp!==undefined)throw new Error('Временные хиты требуют формат v11');
    if (demo || status !== 'ready') return toast('Импорт доступен после подключения и сохранения черновика');
    if (file.ruleset !== '5e-2014' || file.scope !== 'active-game' || typeof file.state?.profile?.name !== 'string' || typeof file.state?.profile?.campaign !== 'string' || !Array.isArray(file.inventory) || !Array.isArray(file.catalog?.entries)) throw new Error('Неверный файл игры v2–v17');
    if (file.schemaVersion >= 3 && !Array.isArray(file.spellbook)) throw new Error('В файле отсутствует список заклинаний');
    if (file.schemaVersion >= 4 && !Array.isArray(file.quests)) throw new Error('В файле отсутствует список заданий');
    if (file.schemaVersion >= 5 && !Array.isArray(file.places)) throw new Error('В файле отсутствует список мест');
    if (file.schemaVersion >= 6 && !Array.isArray(file.proposals)) throw new Error('В файле отсутствует список предложений событий');
    if(file.schemaVersion>=9){if(!Object.hasOwn(file,'characterSheet'))throw new Error('В файле отсутствует ручной лист');normalizedSheet(file.characterSheet);}
    if(file.schemaVersion>=8){if(!Object.hasOwn(file,'characterStats'))throw new Error('В файле отсутствуют характеристики');normalizedStats(file.characterStats);}
    const key = JSON.stringify(activeContext), version = revision;
    const missing=missingFeatCardCount(file,packageFile.classGraph?.legacyLedger);
    const featPreview=missing?'<p>Черты без вложенных карточек: '+missing+'. Записи о них сохранятся. Правила откроются, если проверенные карточки уже есть в справочнике.</p>':'';
    modal(`<section class="active-import-preview" data-fit-dialog-viewport><div class="overline">ПЕРЕНОС D&D 2014 · НОВАЯ КАМПАНИЯ</div><h2 id="active-import-preview-title">${esc(file.state.profile.campaign)}</h2><p>Персонаж: ${esc(file.state.profile.name)}. Видов предметов: ${file.inventory.length}. Материалов каталога: ${file.catalog.entries.length}. Заклинаний: ${file.schemaVersion >= 3 ? file.spellbook.length : 'не включены в v2'}. Заданий: ${file.schemaVersion >= 4 ? file.quests.length : 'не включены в v' + file.schemaVersion}. Мест на карте: ${file.schemaVersion >= 5 ? file.places.length : 'не включены в этот формат'}. Предложений событий: ${file.schemaVersion >= 6 ? file.proposals.length : 'не включены в этот формат'}.</p>${walletPreview}${featPreview}<p>${file.schemaVersion>=8&&file.characterStats?'Ручные характеристики: '+[...['str','dex','con','int','wis','cha'].map((id,i)=>['СИЛ','ЛОВ','ТЕЛ','ИНТ','МДР','ХАР'][i]+' '+file.characterStats.abilities[id]),'КД '+file.characterStats.armorClass,'Инициатива '+file.characterStats.initiative,'Скорость '+file.characterStats.speed+' футов'].join(' · '):'Характеристики шаблона барда 5 уровня.'}</p>${file.schemaVersion >= 4 ? '<p>Задания и места появятся в новой кампании. Сведения об исходной сессии сохранятся, даже если её архив отсутствует в файле.</p>' : ''}${file.state.conditions!==undefined?'<p>Ручные состояния: '+esc(SkazConditions.names(file.state.conditions).join(', ')||'нет отметок')+'. Механические эффекты не применяются автоматически.</p>':''}${file.schemaVersion>=9&&file.characterSheet?`<p>Свой класс: ${esc(file.characterSheet.className)}, уровень ${file.characterSheet.level}. Счётчиков: ${file.characterSheet.counters.length}.</p>`:''}<p>Будет создана и открыта новая кампания. Существующие игры сохранятся. В файле только выбранный персонаж и текущая сессия: другие персонажи и архивы не переносятся. ${file.schemaVersion>=13?'Происхождение повышения сохранится; общий журнал изменений не переносится.':'История изменений не переносится.'} Сервер проверит данные и источники; конфликт отменит весь импорт.</p><div class="dialog-actions"><button id="confirm-active-import" class="primary">Создать новую кампанию из файла</button>${importPreviewBack}</div></section>`,{revealFocusOnResize:true});
    if(isMulticlassTransfer(packageFile)){
      const message=document.createElement('p');
      message.textContent='В файле есть уровни классов и история мультиклассового повышения.';
      $('#confirm-active-import').parentElement.before(message);
    }
    $('#import-preview-back').onclick=returnTo;
    $('#confirm-active-import').onclick = async () => {
      if (key !== JSON.stringify(activeContext) || version !== revision) return toast('Игра изменилась. Выбери файл заново.');
      try { await campaignCommand('import-active', { destination: 'new-campaign', file:packageFile }); }
      catch (error) { toast(error.message); }
    };
  }
  function adoptContext(context) {
    if (activeContext && JSON.stringify(activeContext) !== JSON.stringify(context)) toast('Активная игра изменена');
    activeContext = context || null;
  }
  const spellSavedMessage='Список заклинаний сохранён';
  const inventoryAddedMessage='Предмет добавлен в инвентарь';
  async function campaignCommand(operation, data, formDraftKey, {closeDialog=true,quickInventory=false,mutationId}={}) {
    if (demo || status !== 'ready') throw new Error('Сначала сохрани черновик или загрузи актуальные данные');
    const action=operation==='select'?'select':operation==='create'?'newCampaign':['import-active','campaign-import'].includes(operation)?'import':['quest-create','quest-update','place-create','place-update','session','character-create'].includes(operation)?'shared':operation==='proposal-create'&&data.suggestion?.kind==='journal'?'shared':'character';
    requirePermission(action);
    const command = { mutationId: mutationId??crypto.randomUUID(), expectedRevision: revision, ...data };
    const largePackage=operation==='campaign-import'||isMulticlassTransfer(data?.file);
    const limit=largePackage?8*1024*1024+4096:512*1024;
    if(new Blob([JSON.stringify(command)]).size>limit)throw new Error(largePackage?'Пакет больше 8 МиБ. Для переноса используй резервную копию SQLite.':'Команда больше 512 КиБ. Для переноса используй резервную копию SQLite.');
    pending = { ...command, operation, ...(formDraftKey ? { formDraftKey } : {}) };
    if(quickInventory)quickInventoryOrigins.set(pending,{context:contextKey(),itemName:quickInventory.itemName});
    rememberDraft();
    if(closeDialog)closeModal();
    const payload = await sendPending();
    if(quickInventory)return payload;
    if(operation==='spell-set'){
      toast(spellSavedMessage,undefined,{bookSaved:true});
      return payload;
    }
    toast(operation === 'resource-undo' ? 'Изменение ресурса отменено' : operation === 'character-create' ? 'Создан персонаж: ' + payload.state.profile.name : operation === 'select' ? 'Выбран персонаж: ' + payload.state.profile.name : operation === 'proposal-create' ? 'Предложение ждёт подтверждения' : operation === 'proposal-decide' ? 'Решение по событию сохранено' : operation.startsWith('place-') ? 'Место сохранено' : operation.startsWith('quest-') ? 'Задание сохранено' : ['import-active','campaign-import'].includes(operation) ? 'Игра импортирована в новую кампанию' : operation === 'inventory-charges' ? 'Остаток зарядов сохранён' : operation === 'inventory-remove' ? `Списано ${data.quantity}` : operation === 'inventory-undo' ? inventoryUndoneMessage : operation === 'inventory-add' ? inventoryAddedMessage : operation === 'session' ? 'Активная сессия: ' + sessionTitle() : 'Активна кампания: ' + payload.state.profile.campaign);
    return payload;
  }
  const campaignPeopleAvailable=()=>!demo&&document.body.dataset.campaignPeople==='enabled';
  function campaignScope() {
    if(!campaignPeopleAvailable()||!loaded||!activeContext||status==='denied')return null;
    return {context:{...activeContext},revision,key:contextKey()};
  }
  function requireCampaignScope(scope) {
    if(!scope||campaignScope()?.key!==scope.key)throw new Error('Выбрана другая кампания или изменился доступ.');
  }
  async function campaignRead(path,scope,timeout) {
    requireCampaignScope(scope);
    const value=await request(path,{},timeout);
    requireCampaignScope(scope);
    if(value.context && JSON.stringify(value.context)!==scope.key)throw Object.assign(new Error('Выбрана другая кампания.'),{status:409});
    return value;
  }
  async function saveCampaignPerson(command,scope,formDraftKey) {
    requireCampaignScope(scope);
    if(command.campaignId!==scope.context.campaignId)throw new Error('Выбрана другая кампания.');
    if(pending?.operation==='campaign-person'&&pending.mutationId===command.mutationId){
      if(status==='saving')throw new Error('Запрос ещё выполняется.');
      return sendPending();
    }
    requirePermission('shared');
    const {operation,...data}=command;
    pending={...data,operation:'campaign-person',personOperation:operation,formDraftKey};
    rememberDraft();
    try{return await sendPending();}
    catch(error){
      if(pending?.mutationId===command.mutationId&&[400,422].includes(error.status)){
        pending=null;status='ready';message=error.message;rememberDraft();paint();
      }
      throw error;
    }
  }
  async function reconcileCampaignPerson(mutationId,scope) {
    const conflicted=pending?.operation==='campaign-person'&&pending.mutationId===mutationId&&pending.personConflict;
    if(!conflicted)throw new Error('Активный черновик изменился.');
    const current=await campaignRead('/api/workspace',scope);
    if(pending?.mutationId!==mutationId)throw new Error('Активный черновик изменился.');
    // A definitive 409 was received. The form keeps its own draft, while the
    // global queue resumes from the new snapshot chosen by the user.
    pending=null;
    apply(current);
  }
  async function importCampaignPackage(scope,file) {
    requireCampaignScope(scope);
    const bytes=new TextEncoder().encode(JSON.stringify(file));
    if(bytes.byteLength>8*1024*1024)throw new Error('Пакет больше 8 МиБ.');
    const digest=await crypto.subtle.digest('SHA-256',bytes);
    const campaignFileHash=Array.from(new Uint8Array(digest),value=>value.toString(16).padStart(2,'0')).join('');
    requireCampaignScope(scope);
    if(pending?.operation==='campaign-import'){
      if(status==='saving')throw new Error('Импорт ещё выполняется.');
      if(pending.campaignFileHash!==campaignFileHash)throw new Error('Выбери тот же файл, чтобы повторить незавершённый импорт.');
      pending.file=file;
      const applied=await sendPending();
      closeModal();
      toast('Импорт кампании подтверждён.');
      return applied;
    }
    return campaignCommand('campaign-import',{destination:'new-campaign',file,campaignFileHash});
  }
  function pendingCampaignPerson(scope) {
    if(!scope||campaignScope()?.key!==scope.key||permissions?.shared===false||
       pending?.operation!=='campaign-person'||pending.permissionDenied||
       pending.campaignId!==scope.context.campaignId)return null;
    const {mutationId,expectedRevision,campaignId,personId,personOperation,data,personConflict}=pending;
    return {command:{mutationId,expectedRevision,campaignId,personId,operation:personOperation,data:structuredClone(data)},
      conflicted:personConflict===true};
  }
  const campaignApi={
    scope:campaignScope,
    list:(scope,query='')=>campaignRead('/api/campaign-people?q='+encodeURIComponent(query),scope),
    person:(scope,id)=>campaignRead('/api/campaign-people/'+encodeURIComponent(id),scope),
    history:(scope,id,before)=>campaignRead('/api/campaign-people/'+encodeURIComponent(id)+'/history'+
      (before?'?beforePosition='+encodeURIComponent(before):''),scope),
    sessions:scope=>campaignRead('/api/campaigns/'+encodeURIComponent(scope.context.campaignId)+'/sessions',scope),
    quests:scope=>campaignRead('/api/quests',scope),
    places:scope=>campaignRead('/api/places',scope),
    save:saveCampaignPerson,
    pendingPerson:pendingCampaignPerson,
    reconcile:reconcileCampaignPerson,
    draft:entityFormDraft,
    savePackage:async scope=>{requirePermission('export');download(await campaignRead('/api/export/campaign-memory',scope,60000),'skaz-campaign-memory.json');},
    checkImport:file=>{
      const coins=file?.game?.state?.coins;
      if(coins!==undefined&&pending?.operation!=='campaign-import')SkazCoinWallet.requireImportEnabled(coins,coinWalletEnabled());
    },
    importPackage:importCampaignPackage,
    needsTransferFile:canResumeImport,
    historyScreen:showResourceHistory,
  };
  const campaignListBack='<button type="button" id="back-to-campaign-list">К списку кампаний</button>';
  function newCharacter() {
    if (demo || status !== 'ready' || !activeContext) return toast('Сначала сохрани черновик или загрузи актуальные данные');
    const key=snapshotKey(),campaignId=activeContext.campaignId,characterId=crypto.randomUUID();
    modal(`<div class="overline">ДЕМО-ШАБЛОН · БАРД 5 УРОВНЯ</div><h2 id="new-campaign-character-title">Новый персонаж</h2><p>Кампания: ${esc(state.profile.campaign)}. Отдельные ресурсы, заметки, инвентарь и список заклинаний. Журнал сессии, задания и карта общие. Новый персонаж начнёт с ресурсов примера: 28/38 хитов и 124 зм; имущество и личные записи не копируются. Это ещё не конструктор классов.</p><form id="character-form" class="campaign-setup-form" data-fit-dialog-viewport><label for="character-name">Имя</label><input id="character-name" required maxlength="80"><label for="character-tagline">Краткое описание</label><input id="character-tagline" maxlength="160"><div class="dialog-actions"><button type="submit" class="primary">Создать и выбрать</button>${campaignListBack}</div></form>`,{revealFocusOnResize:true});
    $('#back-to-campaign-list').onclick=()=>campaigns('#new-character');
    $('#character-form').onsubmit=async event=>{
      event.preventDefault();if(key!==snapshotKey())return toast('Игра изменилась. Открой форму заново.');
      const profile={name:$('#character-name').value.trim(),tagline:$('#character-tagline').value.trim()};
      if(!profile.name)return toast('Введи имя персонажа');
      try{await campaignCommand('character-create',{campaignId,characterId,template:'bard5-demo',profile});}catch(error){toast(error.message);}
    };
  }
  // Keep the explanation in the open menu without replacing an active Undo.
  function explainPicker(id) {
    const hint=document.getElementById('picker-hint');
    if (!hint?.closest?.('#session-menu[open]')) return toast(pickerUnavailable());
    hint.dataset.returnId=id;
    hint.focus({preventScroll:true});
    revealMenuFocus();
  }

  function pickerUnavailable() {
    if (demo) return 'Кампании и сессии недоступны в демо.';
    if (status === 'saving' || resourceSending) return 'Дождись подтверждения.';
    if (status === 'loading') return 'Дождись загрузки игры и попробуй снова.';
    if (pending) {
      if (!draftStored&&isCatalogDraft())return 'Скачай черновик до перезагрузки.';
      if (decisionInTab&&isCatalogDraft())return 'Отказ сохранён только в этой вкладке. Скачай черновик перед закрытием.';
      if (status === 'denied') return 'Нет доступа. Выбери «Скачать черновик».';
      const blocker=retryBlocker();
      if (blocker==='catalog') return 'Скачай черновик перед тем, как выбрать «Загрузить актуальное».';
      if (blocker==='person' && pendingCampaignPerson(campaignScope())) {
        return '«Кампания» → «Сверить черновик карточки».';
      }
      if (canResumeImport() && campaignScope()) return '«Кампания» → «Перенос кампании». Выбери тот же файл.';
      if (blocker==='file') return '«Скачать черновик» сохранит только данные запроса.';
      if (blocker || status==='conflict' || status==='error') return 'Сначала выбери «Скачать черновик».';
      const reason=pending.operation==='select'?'':'Черновик ждёт. ';
      return reason+'Выбери «'+retryLabel()+'».';
    }
    if (status === 'denied') return 'Нет доступа к игре. Проверь вход.';
    if (status === 'resource-conflict') {
      return resourceReviewAvailable()
        ? 'Данные изменились. Выбери «Сверить очередь».'
        : 'Локальная очередь недоступна. Не очищай данные браузера.';
    }
    if (status === 'resource-pending') {
      if (resourceSendAvailable()) return 'Нет подтверждения. Выбери «Отправить очередь».';
      if (resourceReviewAvailable()) return 'Выбери «Сверить очередь».';
    }
    if (status === 'stale') return 'В меню СКАЗ выбери «Обновить игру».';
    if (status === 'error') return 'Не удалось загрузить игру. Выбери «Подключиться» в меню СКАЗ.';
    return 'Дождись загрузки игры и попробуй снова.';
  }

  async function campaigns(returnFocus=null) {
    if (demo || status !== 'ready') return explainPicker('campaign-settings');
    const key=snapshotKey();
    modal('<section data-fit-dialog-viewport><h2 id="campaigns-list-loading-title">Твои кампании</h2><p role="status">Загружаем список…</p></section>',{revealFocusOnResize:true});
    const dialog=document.getElementById('dialog'), content=document.getElementById('dialog-content');
    const loading=content.firstElementChild;
    const stillLoading=()=>document.getElementById('dialog')===dialog&&dialog.open&&
      content.firstElementChild===loading&&key===snapshotKey();
    try {
      const data = await request('/api/campaigns');
      if(!stillLoading())return;
      const keepCloseFocus=document.activeElement?.matches?.('.dialog-close');
      modal(`<section class="campaign-picker" data-fit-dialog-viewport><div class="overline">D&D 2014 · КАМПАНИИ</div><h2 id="campaigns-list-title">Кампании и персонажи</h2><p>Выбран: ${esc(state.profile.name)}. Выбор героя сохраняется в этой вкладке и не переключает другие окна. Ресурсы и личные записи у каждого персонажа свои, журнал сессии, задания и карта — общие.</p><div class="settings-actions">${data.campaigns.map((game,index)=>`<section class="panel"><h3>${esc(game.name)}</h3><div class="character-choices">${game.characters.map((character,ci)=>`<button data-select-character="${index}:${ci}" ${character.id===activeContext?.characterId?'disabled':''}>${esc(character.name)}${character.id===activeContext?.characterId?' · Выбран':' <span class="ui-inline-icon" data-ui-icon="arrow-right"></span>'}</button>`).join('')}</div>${game.id===activeContext?.campaignId?'<button id="new-character"><span class="ui-inline-icon" data-ui-icon="add"></span> Персонаж из демо-шаблона</button>':''}</section>`).join('')}<button id="new-campaign" class="primary">Новая кампания из демо-шаблона</button></div></section>`,{retainView:keepCloseFocus,revealFocusOnResize:true});
      if(returnFocus&&!keepCloseFocus){
        $(returnFocus).focus({preventScroll:true});
        revealWorkspaceDialogControl({resized:true});
      }
      $$('[data-select-character]').forEach(button=>button.onclick=async()=>{
        if(key!==snapshotKey())return toast('Игра изменилась. Открой список заново.');
        const [gi,ci]=button.dataset.selectCharacter.split(':').map(Number),game=data.campaigns[gi],character=game.characters[ci];
        if(game.sessions.length!==1)return toast('Нужна одна текущая сессия кампании');
        try{
          await campaignCommand('select',{context:{campaignId:game.id,characterId:character.id,sessionId:game.sessions[0].id}});
        }catch(error){
          const retryable=selectionStatus()==='pending'&&!retryBlocker()&&draftStored&&(!error.status||error.status>=500);
          toast(retryable?'Выбор не подтверждён. В меню СКАЗ нажми «'+retryLabel()+'».':error.message);
        }
      });
      if($('#new-character'))$('#new-character').onclick=newCharacter;
      $('#new-campaign').onclick = () => {
        modal('<div class="overline">ДЕМО-ШАБЛОН · БАРД 5 УРОВНЯ</div><h2 id="new-campaign-title">Новое приключение</h2><p>Новая игра начнётся с ресурсов демо-барда, восьми примеров заклинаний и демонстрационных сюжета, заданий и карты. Твои записи из текущей кампании не копируются.</p><form id="create-campaign-form" class="campaign-setup-form" data-fit-dialog-viewport><label for="new-campaign-name">Название кампании</label><input id="new-campaign-name" maxlength="120" required><label for="new-hero-name">Имя персонажа</label><input id="new-hero-name" maxlength="80" required><div class="dialog-actions"><button type="submit" class="primary">Создать и открыть</button>'+campaignListBack+'</div></form>',{revealFocusOnResize:true});
        $('#back-to-campaign-list').onclick=()=>campaigns('#new-campaign');
        $('#create-campaign-form').onsubmit = async event => {
          event.preventDefault();
          const campaign = $('#new-campaign-name').value.trim(), name = $('#new-hero-name').value.trim();
          if (!campaign || !name) return toast('Заполни название и имя');
          const next = clean(structuredClone(initial)); next.profile = { name, campaign, tagline: '' };
          try { await campaignCommand('create', { state: next }); } catch (error) { toast(error.message); }
        };
      };
    } catch {
      if(!stillLoading())return;
      const keepCloseFocus=document.activeElement?.matches?.('.dialog-close');
      modal('<section data-fit-dialog-viewport><h2 id="campaigns-list-error-title">Не удалось загрузить кампании</h2><p role="alert">Проверь соединение.</p><button type="button" id="retry-campaign-list">Повторить</button></section>',{retainView:keepCloseFocus,revealFocusOnResize:true});
      $('#retry-campaign-list').onclick=()=>campaigns(returnFocus);
    }
  }
  const inventoryAccessDenied=status=>[401,403,404].includes(status);
  const knownInventoryDenial=key=>inventoryReadAccess.get(key)?.denied===true;
  // Compare completed access decisions, since a pending or failed read proves nothing.
  function recordInventoryAccess(key,token,denied){
    if(token<=(inventoryReadAccess.get(key)?.token??0))return;
    inventoryReadAccess.set(key,{token,denied});
    if(denied&&mountedInventory?.key===key)mountedInventory.showDenial();
  }
  async function readInventorySnapshot(key,version){
    const token=++inventoryReadSerial;
    let data;
    try{data=await request('/api/inventory');}
    catch(error){
      if(key===contextKey()&&inventoryAccessDenied(error.status))recordInventoryAccess(key,token,true);
      throw error;
    }
    if(!Array.isArray(data.entries)||data.entries.some(item=>
      typeof item?.catalogId!=='string'||!Number.isSafeInteger(item.quantity)||item.quantity<1||item.quantity>999||
      typeof item.entry?.name?.ru!=='string'||(item.entry.name.en!=null&&typeof item.entry.name.en!=='string'))){
      throw new Error('Сервер не подтвердил список предметов');
    }
    if(key===contextKey()&&version===revision&&JSON.stringify(data.context)===key&&data.revision===version){
      recordInventoryAccess(key,token,false);
    }
    if(knownInventoryDenial(key))throw Object.assign(new Error('Доступ к инвентарю не подтверждён'),{status:403});
    return data;
  }
  function inventoryFromResources(includeConflict=false){
    if(knownInventoryDenial(contextKey()))return null;
    const snapshot=resourceReadSnapshot(includeConflict);
    return Array.isArray(snapshot?.inventory)?{revision,context:activeContext,entries:snapshot.inventory,undo:null}:null;
  }
  function queuedInventory({includeConflict=false}={}){
    return resourceQueue?.length?inventoryFromResources(includeConflict):null;
  }
  let inventorySerial=0,mountedInventory=null;
  const pendingChargeReturns=new WeakMap();
  let inventoryReceipt=null;
  // Unit numbers are positions within one stack, not persistent item IDs.
  const chargeSelections=new WeakMap();
  function inventoryItemControl(root,catalogId,control){
    if(!root||root!==mountedInventory?.root)return null;
    const index=mountedInventory.entries.findIndex(entry=>entry.catalogId===catalogId);
    return index<0?null:root.querySelector('[data-inventory-'+control+'="'+index+'"]');
  }
  function returnToChargeControl(root,catalogId){
    if(document.activeElement!==root||root!==document.getElementById('inventory-page'))return;
    if(root!==mountedInventory?.root){
      // The inventory request may finish after Escape. Never follow focus to another control.
      pendingChargeReturns.set(root,catalogId);
      root.addEventListener('blur',()=>pendingChargeReturns.delete(root),{once:true});
      return;
    }
    const visible=mountedInventory.showChargePage(catalogId);
    const target=visible?inventoryItemControl(root,catalogId,'charges'):root.querySelector('#inventory-reset');
    if(!target||target.disabled)return;
    target.focus();
    revealAboveWorkspaceDock(target);
    revealBelowFixedCrest(target);
  }
  function updateInventoryResources(root){
    if(!root||root!==mountedInventory?.root||(!canResource()&&!queuedInventory({includeConflict:true})))return false;
    void inventory({preserveDialog:true,retain:true});
    return true;
  }
  const inventoryUndoMarkup=(undo,inPage)=>`<button id="inventory-undo" aria-label="Отменить: ${esc(undo.label)}">${inPage?'Отменить':'Отменить: '+esc(undo.label)}</button>`;
  function updateInventoryTools(root,undo){
    const current=root.querySelector('#inventory-undo');
    if(current&&!undo){
      // Its previous action is invalid after a resource write. Keep its space until the next page render.
      current.style.visibility='hidden';
      current.disabled=true;
      current.onclick=null;
    }else if(current){
      current.style.removeProperty('visibility');
      current.setAttribute('aria-label','Отменить: '+undo.label);
    }else if(undo){
      root.querySelector('.inventory-tools').insertAdjacentHTML('beforeend',inventoryUndoMarkup(undo,true));
    }
    for(const button of root.querySelectorAll('[data-inventory-charges],[data-inventory-remove],#inventory-undo')){
      if(button===current&&!undo)continue;
      button.disabled=false;
      button.removeAttribute('aria-disabled');
      button.removeAttribute('title');
    }
  }
  const inventoryGroups = [
    {id:'all', label:'Все'},
    {id:'quick', label:'Под рукой'},
    {id:'other', label:'Снаряжение и прочее'},
  ];
  let inventoryFilter={owner:null,q:'',attunement:'',group:'all',offset:0};
  function inventoryGroup(item){
    const info=item.entry.item||item.entry.artifact;
    return info?.charges||['potion','scroll'].includes(info?.type)?'quick':'other';
  }
  function inventoryCategories(items){
    const counts={all:items.length,quick:0,other:0};
    for(const item of items)++counts[inventoryGroup(item)];
    return `<div class="inventory-quick-filters" role="group" aria-label="Категории инвентаря">
      ${inventoryGroups.map(({id,label})=>`<button type="button" data-inventory-group="${id}" aria-pressed="${inventoryFilter.group===id}">${label} <small>${counts[id]}</small></button>`).join('')}
    </div>`;
  }
  function inventoryRowMetadata(item){
    const info=item.entry.item||item.entry.artifact;
    const equipment=SkazUI.ordinaryEquipmentFacts(info);
    if(equipment)return esc(equipment.category+' · '+equipment.primary);
    const parts=[info?.attunement===true?'Требует настройки':info?.attunement===false?'Без настройки':'Требование настройки не указано'];
    if(info?.charges)parts.push('Заряды: '+SkazItemCharges.formatSummary(SkazItemCharges.summary(item)).inventory);
    return esc(parts.join(' · '));
  }
  function inventoryChargeAction(item){
    const info=item.entry.item||item.entry.artifact;
    if(!info?.charges)return '';
    return SkazItemCharges.formatSummary(SkazItemCharges.summary(item)).action;
  }
  function inventoryCanRetainRows(before,after){
    return before.length===after.length&&after.every((item,index)=>
      item.catalogId===before[index].catalogId&&JSON.stringify(item.entry)===JSON.stringify(before[index].entry));
  }
  function updateInventoryRow(row,item){
    const facts=row.querySelector('.inventory-item-facts'),amount=row.querySelector('.inventory-item-quantity');
    const metadata=inventoryRowMetadata(item),quantity=item.quantity+' шт.';
    if(facts.innerHTML!==metadata)facts.innerHTML=metadata;
    if(amount.textContent!==quantity)amount.textContent=quantity;
    const charges=row.querySelector('[data-inventory-charges]');
    if(charges){
      if(chargeSelections.get(charges)?.quantity!==item.quantity)chargeSelections.delete(charges);
      const label=inventoryChargeAction(item);
      if(charges.textContent!==label){charges.textContent=label;charges.setAttribute('aria-label',label+': '+item.entry.name.ru);}
    }
    const writable=can('character');
    row.querySelector('[data-inventory-delta="-1"]')?.setAttribute('aria-disabled',String(!writable));
    row.querySelector('[data-inventory-delta="1"]')?.setAttribute('aria-disabled',String(!writable||item.quantity>=999));
  }
  function inventoryPageRow(item,index,name,chargeAction){
    const art=typeof SkazArt==='undefined'?'':SkazArt.markup(item.entry,'thumbnail');
    const writable=can('character');
    const showItemActions=writable||canResource()||resourceConflictInContext();
    const english=item.entry.name.en||'';
    return `<article class="inventory-item" data-inventory-index="${index}">
      <button type="button" class="inventory-item-main" data-inventory-read="${index}" aria-label="Описание: ${name}" aria-describedby="${english?'inventory-item-name-'+index+' ':''}inventory-item-facts-${index} inventory-item-amount-${index}">
        ${art}<span class="inventory-item-copy">
          <strong>${name}</strong>${english?`<small id="inventory-item-name-${index}">${esc(english)}</small>`:''}
          <small class="inventory-item-facts" id="inventory-item-facts-${index}">${inventoryRowMetadata(item)}</small>
        </span>
      </button>
      <span class="inventory-item-quantity" id="inventory-item-amount-${index}">${item.quantity} шт.</span>
      ${showItemActions?`<div class="inventory-item-actions">${chargeAction?`<button type="button" data-inventory-charges="${index}" aria-label="${chargeAction}: ${name}">${chargeAction}</button>`:''}
        <div class="inventory-item-stepper" role="group" aria-label="Количество: ${name}">
          <button type="button" data-inventory-delta="-1" aria-label="Убрать один: ${name}" aria-disabled="${!writable}">−</button>
          <button type="button" data-inventory-delta="1" aria-label="Добавить один: ${name}" aria-disabled="${!writable||item.quantity>=999}">+</button>
        </div>
        <button type="button" data-inventory-remove="${index}" aria-label="Списать: ${name}">Списать…</button>
      </div>`:''}
    </article>`;
  }
  function inventorySheetNotice(){
    const state=sheetSaveStatus();
    return state?SkazUI.sheetSaveNotice(state,sheetRefusals.get(pending),'inventory'):'';
  }
  async function inventory({preserveDialog=false,retain=false,returnToRead,retryDraft,retryReceipt=false}={}) {
    const inPage=typeof page!=='undefined' && page==='inventory';
    const root=inPage?document.getElementById('inventory-page'):null;
    const previous=retain&&root===mountedInventory?.root?mountedInventory:null;
    const layoutChanged=()=>{
      if(root&&root===document.getElementById('inventory-page')&&typeof scheduleWorkspaceNotice==='function')scheduleWorkspaceNotice();
    };
    const paintInventory=html=>{
      if(inPage){
        if(root!==document.getElementById('inventory-page')||!root)return;
        mountedInventory=null;
        root.innerHTML=html;
        layoutChanged();
      }else modal(html);
    };
    if(inPage&&!preserveDialog)closeModal();
    const readDuringFormSave=inPage&&status==='saving'&&isSectionFormWrite(pending);
    const projected=queuedInventory({includeConflict:Boolean(previous)});
    if(demo||(status!=='ready'&&!readDuringFormSave&&!projected)||!activeContext){
      const notice=inPage&&inventorySheetNotice();
      if(notice)return paintInventory('<div id="inventory-sheet-notice" class="panel" role="status">'+notice+'</div>');
      const message=resourceReadPending()?'Предметы появятся после подтверждения или сверки очереди.':'Инвентарь доступен после подключения и сохранения черновика';
      if(inPage)paintInventory('<p role="status">'+message+'</p>');
      else toast(message);
      return;
    }
    const key = JSON.stringify(activeContext), version = revision;
    const token=++inventorySerial;
    inventoryReceipt=null;
    const currentPage=()=>inPage&&page==='inventory'&&root&&root===document.getElementById('inventory-page');
    const visible=()=>token===inventorySerial && (inPage ? currentPage() && (preserveDialog || !document.getElementById('dialog')?.open) : document.getElementById('dialog')?.open!==false) && document.getElementById('inventory-view') && key===JSON.stringify(activeContext) && version===revision;
    // Keep only form values for this retry. Never carry item data through an error.
    function filterSnapshot(keepNodes=true){
      if(!previous||previous.key!==key)return retryDraft;
      return ['#inventory-query','#inventory-attunement'].map(selector=>{
        const field=root.querySelector(selector);
        return {
          selector,oldField:keepNodes?field:null,value:field?.value,
          start:field?.selectionStart,end:field?.selectionEnd,direction:field?.selectionDirection
        };
      });
    }
    function showReadFailure(denied,transient=false){
      // A receipt belongs to the read started by acceptance, never to a later refresh.
      const receipt=inPage&&inventoryReceipt;
      const confirmation=receipt?.token===token||retryReceipt;
      if(receipt?.token===token)receipt.dismiss?.();
      const draft=inPage&&transient&&!denied
        ?filterSnapshot(false)
        :undefined;
      const focusRetry=inPage&&root?.contains(document.activeElement);
      const message=denied?'Проверь вход и доступ к выбранной игре.':'Проверь соединение.';
      const note=confirmation?'<p class="small" data-inventory-receipt>Версия принята. Очередь в архиве.</p>':'';
      paintInventory('<div data-inventory-failure><h2>Не удалось открыть инвентарь</h2><p role="alert">'+message+'</p><button id="inventory-retry">Повторить</button></div>'+note);
      const retry=$('#inventory-retry');
      retry.onclick=()=>{
        if(inPage)document.getElementById('inventory-page')?.focus({preventScroll:true});
        const same=currentPage()&&key===contextKey()&&version===revision&&token===inventorySerial;
        return inventory({returnToRead,retryReceipt:same&&confirmation,retryDraft:same&&!knownInventoryDenial(key)?draft:undefined});
      };
      if(focusRetry){
        retry.focus();
        if(typeof revealReadingFocus==='function')revealReadingFocus(retry);
      }
    }
    function showDenial(){
      if(currentPage()&&key===contextKey())showReadFailure(true);
    }
    // Access can be revoked while the old rows are still mounted. Report it
    // through this read, before recordInventoryAccess replaces those rows.
    if(previous&&previous.key===key)previous.showDenial=showDenial;
    if(!previous)paintInventory(`<h2 id="inventory-view">${inPage?'Предметы':'Инвентарь'}</h2><p role="status">Загружаем предметы…</p>`);
    try {
      const data = projected || await readInventorySnapshot(key,version).catch(error=>{
        if(error.status&&error.status<500||knownInventoryDenial(key)||!canResource()||version!==revision||key!==contextKey())throw error;
        const confirmed=inventoryFromResources();
        if(confirmed)return confirmed;
        if(inventoryCache?.revision===version&&JSON.stringify(inventoryCache.context)===key)return {...inventoryCache,undo:null};
        throw error;
      });
      if (!visible()) return;
      if (JSON.stringify(data.context) !== key || data.revision !== revision) {
        paintInventory('<h2>Игра изменилась в другой вкладке</h2><p role="alert">Обнови данные перед просмотром инвентаря.</p><button id="inventory-reload">Обновить данные</button>');
        const reload=$('#inventory-reload');
        reload.onclick=async()=>{
          const focusAnchor=inPage&&document.activeElement===reload?root:null;
          focusAnchor?.focus({preventScroll:true});
          closeModal();
          await load({focusAnchor});
        };
        return;
      }
      inventoryCache=structuredClone(data);
      let reuse=previous&&inventoryCanRetainRows(previous.entries,data.entries);
      const oldControl=previous&&document.activeElement?.closest?.('[data-inventory-delta],[data-inventory-remove],[data-inventory-read]');
      const oldRow=oldControl?.closest('[data-inventory-index]');
      const oldId=oldRow?previous.entries[Number(oldRow.dataset.inventoryIndex)]?.catalogId:null;
      const oldPosition=oldRow?inventoryFilter.offset+[...root.querySelectorAll('[data-inventory-index]')].indexOf(oldRow):-1;
      const filterDraft=filterSnapshot()??[];
      const activeFilter=document.activeElement;
      const focusedWriteAction=previous&&resourceConflictInContext()&&
        activeFilter?.closest?.('[data-inventory-charges],[data-inventory-remove],#inventory-undo');
      const owner=JSON.stringify([activeContext.campaignId,activeContext.characterId]);
      if(inventoryFilter.owner!==owner)inventoryFilter={owner,q:'',attunement:'',group:'all',offset:0};
      const pageSize=10;
      function drawInventory(refocus,{keepSearch=false}={}) {
        if(!visible())return;
        const query=inventoryFilter.q.trim().toLocaleLowerCase('ru');
        const matching=data.entries.map((item,index)=>({item,index})).filter(({item})=>{
          const info=item.entry.item||item.entry.artifact;
          return `${item.entry.name.ru} ${item.entry.name.en||''}`.toLocaleLowerCase('ru').includes(query) &&
            (!inventoryFilter.attunement || info?.attunement===(inventoryFilter.attunement==='required')) &&
            (!inPage||inventoryFilter.group==='all'||inventoryGroup(item)===inventoryFilter.group);
        }).sort((a,b)=>Number(inventoryGroup(a.item)==='other')-Number(inventoryGroup(b.item)==='other') || a.item.entry.name.ru.localeCompare(b.item.entry.name.ru,'ru',{numeric:true}) || a.index-b.index);
        const last=Math.max(0,Math.floor((matching.length-1)/pageSize)*pageSize);
        inventoryFilter.offset=Math.min(inventoryFilter.offset,last);
        const start=inventoryFilter.offset,shown=matching.slice(start,start+pageSize);
        const showSearch=inPage||data.entries.length>pageSize||Boolean(inventoryFilter.q||inventoryFilter.attunement);
        const pages=suffix=>`<nav class="inventory-pages" ${matching.length<=pageSize?'hidden':''} aria-label="Страницы инвентаря${suffix?' внизу':''}"><button id="inventory-prev${suffix}" ${start===0?'disabled':''}><span class="ui-inline-icon" data-ui-icon="arrow-left"></span> Назад</button><span>${matching.length?start+1:0}–${Math.min(start+pageSize,matching.length)} из ${matching.length}</span><button id="inventory-next${suffix}" ${start+pageSize>=matching.length?'disabled':''}>Далее <span class="ui-inline-icon" data-ui-icon="arrow-right"></span></button></nav>`;
        if(reuse){
          reuse=false;
          updateInventoryTools(root,data.undo);
          for(const row of root.querySelectorAll('[data-inventory-index]'))updateInventoryRow(row,data.entries[Number(row.dataset.inventoryIndex)]);
          layoutChanged();
        }else{
          const results=`${pages('')}<div class="inventory-grid">${shown.map(({item,index},position)=>{
          const name=esc(item.entry.name.ru),charges=(item.entry.item||item.entry.artifact)?.charges;
          const chargeAction=inventoryChargeAction(item);
          const group=inventoryGroup(item);
          const title=position===0||inventoryGroup(shown[position-1].item)!==group
            ?`<h3 class="inventory-group">${group==='quick'?'Под рукой · расходники и заряды':inPage?'Снаряжение и прочее':'Остальные предметы'}</h3>`:'';
          if(inPage)return title+inventoryPageRow(item,index,name,chargeAction);
          return title+SkazUI.entryRow({entry:item.entry,name:item.entry.name,badge:`× ${item.quantity}`,metadata:inventoryRowMetadata(item),description:item.entry.text,extra:`${charges?`<p class="small">Заряды: ${esc(SkazItemCharges.formatSummary(SkazItemCharges.summary(item)).inventory)}.</p>`:''}`,actions:`${chargeAction?`<button data-inventory-charges="${index}" aria-label="${chargeAction}: ${name}">${chargeAction}</button>`:''}<button data-inventory-read="${index}" aria-label="Читать: ${name}">Читать</button><button data-inventory-remove="${index}" aria-label="Списать: ${name}">Списать</button>`});
        }).join('') || `<p role="status">${data.entries.length?'По этим условиям ничего не найдено. Сбрось фильтры или измени название.':'Пока пусто. Найди предмет в справочнике и добавь его в инвентарь.'}</p>`}</div>${matching.length>pageSize?pages('-bottom'):''}<p>Здесь только сохранённые предметы. Списание меняет только количество. Настройка, лечение и бонусы не применяются автоматически. Отменить можно последнюю операцию, пока не было других изменений игры.</p>`;
          // Keep the native search field, selection and IME when applying a query on this page.
          const list=keepSearch&&root?.querySelector('#inventory-results');
          if(list){
            const queryField=root.querySelector('#inventory-query');
            const anchor=queryField.getBoundingClientRect().top;
            list.style.removeProperty('min-height');
            list.innerHTML=results;
            // Short results can clamp the document scroll position while typing.
            const shift=queryField.getBoundingClientRect().top-anchor;
            if(shift>0&&anchor>=0&&anchor<window.innerHeight){
              const targetTop=list.getBoundingClientRect().top-shift;
              list.style.minHeight='min(100vh, '+Math.ceil(window.innerHeight-targetTop)+'px)';
              // Restoring room for the list can also restore the browser's
              // own scroll anchor. Compensate only for the remaining shift.
              const remaining=queryField.getBoundingClientRect().top-anchor;
              if(remaining>0)window.scrollBy({top:remaining,behavior:'instant'});
            }
            layoutChanged();
          }else{
            paintInventory(`${inPage?'':`<div class="overline">${esc(state.profile.name)} · ${esc(state.profile.campaign)}</div>`}<h2 id="inventory-view" tabindex="-1" ${inPage?'':'autofocus'}>${inPage?'Предметы':'Инвентарь'}</h2><div class="inventory-count-bar"><p>${inPage?'':state.gold+' зм · '}Видов предметов: ${data.entries.length}</p><div class="inventory-tools">${inPage?'':'<button id="inventory-catalog" class="primary">Найти предмет в справочнике</button>'}${data.undo?inventoryUndoMarkup(data.undo,inPage):''}</div></div><div id="inventory-catalog-setup"></div>${inPage?inventoryCategories(data.entries):''}<form id="inventory-search" class="inventory-search" ${showSearch?'':'hidden'}><label for="inventory-query">Название RU / EN<input id="inventory-query" type="search" maxlength="200" value="${esc(inventoryFilter.q)}" placeholder="Например, кольцо или ring"></label><label for="inventory-attunement">Требование настройки<select id="inventory-attunement"><option value="">Все предметы</option><option value="required" ${inventoryFilter.attunement==='required'?'selected':''}>Требует настройки</option><option value="none" ${inventoryFilter.attunement==='none'?'selected':''}>Без настройки</option></select></label><div class="dialog-actions"><button type="submit">Найти в инвентаре</button><button type="button" id="inventory-reset">Сбросить</button></div></form><p class="small" ${showSearch?'':'hidden'}>Фильтр показывает требование предмета, а не выполненную настройку персонажа.</p>${inPage?`<div id="inventory-results">${results}</div>`:results}`);
            if(typeof SkazCatalog!=='undefined')void SkazCatalog.offerSetup?.('inventory-catalog-setup')?.then(layoutChanged);
          }
        }
        if(root){
          const chargePosition=catalogId=>matching.findIndex(({item})=>item.catalogId===catalogId);
          const showChargePage=catalogId=>{
            const position=chargePosition(catalogId);
            if(position<0)return false;
            const offset=Math.floor(position/pageSize)*pageSize;
            if(offset!==start){
              inventoryFilter.offset=offset;
              drawInventory();
            }
            return true;
          };
          mountedInventory={root,key,entries:data.entries,showDenial,showChargePage,chargePosition};
          decorate(root);
        }
        const current=()=>{
          if(!visible() || (inPage&&document.getElementById('dialog')?.open)){toast('Игра изменилась. Открой инвентарь заново.');return false;}
          return true;
        };
        $('#inventory-search').onsubmit=event=>{
          event.preventDefault();if(!current())return;
          const attunement=$('#inventory-attunement').value;
          if(!['','required','none'].includes(attunement))return;
          inventoryFilter={...inventoryFilter,q:$('#inventory-query').value.slice(0,200),attunement,offset:0};
          drawInventory('search',{keepSearch:inPage});
        };
        $('#inventory-reset').onclick=()=>{
          if(!current())return;
          inventoryFilter={owner,q:'',attunement:'',group:'all',offset:0};
          drawInventory('search');
        };
        if(inPage)for(const button of root.querySelectorAll('[data-inventory-group]')){
          button.onclick=()=>{
            const group=button.dataset.inventoryGroup;
            if(!current()||group===inventoryFilter.group)return;
            const attunement=$('#inventory-attunement').value;
            if(!['','required','none'].includes(attunement))return;
            inventoryFilter={owner,q:$('#inventory-query').value.slice(0,200),attunement,group,offset:0};
            drawInventory(group);
          };
        }
        for(const suffix of ['',...(matching.length>pageSize?['-bottom']:[])]){
          const prev='#inventory-prev'+suffix,next='#inventory-next'+suffix;
          function turnPage(forward){
            if(!current())return;
            const offset=inventoryFilter.offset+(forward?pageSize:-pageSize);
            if(offset<0||offset>=matching.length)return;
            // Page through the applied results without submitting the draft.
            const query=$('#inventory-query').value;
            const attunement=$('#inventory-attunement').value;
            inventoryFilter.offset=offset;
            drawInventory();
            $('#inventory-query').value=query;
            $('#inventory-attunement').value=attunement;
            SkazUI.focusPager($(forward?next:prev),$(forward?prev:next));
          }
          $(prev).onclick=()=>turnPage(false);
          $(next).onclick=()=>turnPage(true);
        }
        $$('[data-inventory-charges]').forEach(button=>button.onclick=()=>{if(current())editCharges(data.entries[Number(button.dataset.inventoryCharges)],{focusReturn:button});});
        $$('[data-inventory-read]').forEach(button=>button.onclick=()=>{
          if(!current())return;
          const item=data.entries[Number(button.dataset.inventoryRead)];
          readInventoryItem(item,inPage?undefined:{catalogId:item?.catalogId,context:snapshotKey(),scrollTop:$('#dialog-content').scrollTop});
        });
        $$('[data-inventory-remove]').forEach(button=>button.onclick=()=>{if(current())removeInventory(data.entries[Number(button.dataset.inventoryRemove)]);});
        if(inPage)for(const button of root.querySelectorAll('[data-inventory-delta]')){
          button.onclick=async()=>{
            if(button.getAttribute('aria-disabled')==='true'||!can('character')||!current())return;
            const row=button.closest('[data-inventory-index]');
            const item=data.entries[Number(row.dataset.inventoryIndex)];
            const delta=Number(button.dataset.inventoryDelta);
            button.setAttribute('aria-disabled','true');
            try{
              await campaignCommand(delta>0?'inventory-add':'inventory-remove',
                {characterId:activeContext.characterId,catalogId:item.catalogId,quantity:1},undefined,{closeDialog:false});
            }catch(error){toast(error.message,undefined,{error:true,persistent:true});}
          };
        }
        if(data.undo)$('#inventory-undo').onclick=async()=>{
          if(!current())return;
          try{await campaignCommand('inventory-undo',{characterId:activeContext.characterId,targetMutationId:data.undo.mutationId});if(!inPage)await inventory();}
          catch(error){toast(error.message);}
        };
        if(!inPage)$('#inventory-catalog').onclick=()=>{if(!current())return;closeModal();location.hash='library';};
        if(inPage&&refocus){
          const field=$(refocus==='search'?'#inventory-query':`[data-inventory-group="${refocus}"]`);
          field?.focus({preventScroll:true});
          if(field&&typeof revealReadingFocus==='function')revealReadingFocus(field);
        }
      }
      drawInventory();
      if(root&&pendingChargeReturns.has(root)){
        const id=pendingChargeReturns.get(root);
        pendingChargeReturns.delete(root);
        returnToChargeControl(root,id);
      }
      if(previous&&activeFilter?.id==='inventory-undo'&&(!activeFilter.isConnected||activeFilter.disabled)&&
        (document.activeElement===document.body||document.activeElement===activeFilter)){
        const undo=root.querySelector('#inventory-undo:not(:disabled)');
        const target=undo||root.querySelector('#inventory-query');
        target?.focus();
        if(target&&typeof revealReadingFocus==='function')revealReadingFocus(target);
      }
      if(focusedWriteAction?.disabled&&(document.activeElement===focusedWriteAction||document.activeElement===document.body)){
        const read=focusedWriteAction.closest('[data-inventory-index]')?.querySelector('[data-inventory-read]');
        ((read?.isConnected&&read)||root).focus({preventScroll:true});
      }
      for(const {selector,oldField,value,start,end,direction} of filterDraft){
        if(value===undefined||oldField?.isConnected)continue;
        const field=root.querySelector(selector);
        if(!field)continue;
        field.value=value;
        if(oldField&&oldField===activeFilter)field.focus({preventScroll:true});
        if(field.type==='search'&&start!=null){
          field.setSelectionRange(start,end,direction);
        }
      }
      if(oldId&&!oldControl.isConnected){
        const index=data.entries.findIndex(item=>item.catalogId===oldId);
        const row=root.querySelector('[data-inventory-index="'+index+'"]');
        const rows=root.querySelectorAll('[data-inventory-index]');
        const nearby=rows[Math.min(oldPosition-inventoryFilter.offset,rows.length-1)];
        // A repeated Enter must never spend a different item when a row disappears.
        const delta=oldControl.dataset.inventoryDelta;
        const same=delta&&row?.querySelector('[data-inventory-delta="'+delta+'"]');
        const target=same||(row||nearby)?.querySelector('button[data-inventory-read]')||root.querySelector('#inventory-query');
        target?.focus({preventScroll:true});
        if(!same&&target&&typeof revealReadingFocus==='function')revealReadingFocus(target);
      }
      if(!inPage&&returnToRead?.catalogId&&returnToRead.context===snapshotKey()){
        const index=data.entries.findIndex(item=>item.catalogId===returnToRead.catalogId);
        const button=$('[data-inventory-read="'+index+'"]');
        if(button){
          $('#dialog-content').scrollTop=returnToRead.scrollTop;
          button.focus();
        }
      }
    } catch(error) {
      if(visible())showReadFailure(inventoryAccessDenied(error.status)||knownInventoryDenial(key),!error.status||error.status>=500);
    } finally {
      if(inventoryReceipt?.token===token)inventoryReceipt=null;
    }
  }
  function readInventoryItem(item, returnToRead) {
    if(!item?.entry)return;
    const entry=item.entry,info=entry.item||entry.artifact;
    const equipment=SkazUI.ordinaryEquipmentFacts(info);
    const key=snapshotKey(),openedContext=contextKey();
    const inInventory=()=>typeof page!=='undefined'&&page==='inventory';
    const openedInInventory=inInventory();
    const origin=openedInInventory?document.activeElement?.closest?.('[data-inventory-read]'):null;
    let sourceLink='';
    try{const source=new URL(entry.source.url);if(['https:','http:'].includes(source.protocol)&&!source.username&&!source.password)sourceLink=`<p><a href="${esc(source.href)}" target="_blank" rel="noopener noreferrer">Открыть первоисточник <span class="ui-inline-icon" data-ui-icon="external"></span></a></p>`;}catch{}
    modal(`<button id="inventory-read-back"><span class="ui-inline-icon" data-ui-icon="arrow-left"></span> К инвентарю</button><div class="overline">${esc(state.profile.name)} · В наличии: ${item.quantity}</div><h2>${esc(entry.name.ru)}</h2>${typeof SkazArt!=='undefined'?SkazArt.markup(entry,'card'):''}<p>${esc(entry.name.en)}</p>${equipment?`<section class="catalog-facts"><h3>${esc(equipment.category)}</h3><dl>${equipment.facts.map(([label,value])=>`<div><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>`).join('')}</dl></section>`:info?`<p>Настройка: ${info.attunement?'требуется':'не требуется'}${info.attunementRequirement?' · '+esc(info.attunementRequirement):''}.</p>`:''}<p>Сохранённая карточка предмета. Чтение не меняет количество и не применяет эффекты.</p>${info?.charges?`<p>Максимум зарядов: ${esc(info.charges.max)}. Восстановление: ${esc(info.charges.recharge)} Это справочные значения, не текущий остаток.</p><button id="inventory-charges" class="primary">Учёт зарядов · ${item.chargeCounts?.filter(n=>n!==null).length||0} из ${item.quantity} указано</button>`:''}${entry.id&&typeof SkazCatalog!=='undefined'?'<button id="inventory-reference">Правила и связи в справочнике <span class="ui-inline-icon" data-ui-icon="arrow-right"></span></button>':''}<div class="catalog-text">${esc(entry.text||'Текст не импортирован; используй ссылку на источник.')}</div><p>${esc(entry.source.title)} · ${esc(entry.source.version)}</p><p>${esc(entry.source.terms)}</p>${sourceLink}${entry.source.attribution?`<p>${esc(entry.source.attribution)}</p>`:''}${entry.source.changes?`<p>${esc(entry.source.changes)}</p>`:''}`,{revealFocusOnResize:'when-visible'});
    if(typeof SkazPersonalArtCards!=='undefined')SkazPersonalArtCards.mount($('#dialog-content'),entry);
    $('#inventory-read-back').onclick=()=>{
      if(openedInInventory&&inInventory()&&openedContext===contextKey()){
        closeModal();
        if(origin&&!origin.isConnected){
          const root=document.getElementById('inventory-page');
          (inventoryItemControl(root,item.catalogId,'read')||root)?.focus({preventScroll:true});
        }
        return;
      }
      if(key!==snapshotKey())return inventory();
      if(inInventory())return closeModal();
      return inventory({returnToRead});
    };
    const returnToAction=selector=>{
      const content=$('#dialog-content');
      const scrollTop=content.scrollTop;
      return ()=>{
        readInventoryItem(item,returnToRead);
        content.scrollTop=scrollTop;
        $(selector).focus();
      };
    };
    if(info?.charges)$('#inventory-charges').onclick=()=>{
      if(key!==snapshotKey())return toast('Игра изменилась. Открой инвентарь заново.',undefined,{error:true,persistent:true});
      editCharges(item,{returnToItem:returnToAction('#inventory-charges')});
    };
    if(entry.id&&typeof SkazCatalog!=='undefined')$('#inventory-reference').onclick=()=>{
      if(key!==snapshotKey())return toast('Игра изменилась. Открой инвентарь заново.',undefined,{error:true,persistent:true});
      SkazCatalog.openReference(entry.id,returnToAction('#inventory-reference'),()=>key===snapshotKey());
    };
  }
  function editCharges(item, {fromQuickAccess=false,returnToItem=()=>readInventoryItem(item),focusReturn=null} = {}) {
    if(demo||(!canResource()&&status!=='ready')||!activeContext)return toast('Сначала сохрани черновик или загрузи актуальные данные');
    const key=snapshotKey(),characterId=activeContext.characterId,info=item.entry.item||item.entry.artifact,maximum=SkazItemCharges.maximum(item.entry);
    const counts=item.chargeCounts||Array(item.quantity).fill(null);
    modal(`<button id="charges-back"><span class="ui-inline-icon" data-ui-icon="arrow-left"></span> К предмету</button><div class="overline">${esc(state.profile.name)} · ИНВЕНТАРЬ</div><h2 id="charges-title" tabindex="-1" autofocus>Заряды: ${esc(item.entry.name.ru)}</h2><p>Максимум: ${maximum}. Восстановление: ${esc(info.charges.recharge)}</p><form id="charges-form" data-safe-entry data-fit-dialog-viewport data-close-on-route-change><div class="charges-fields"><label for="charges-unit">Экземпляр<select id="charges-unit"${counts.includes(null)?' aria-describedby="charges-help"':''}>${counts.map((n,i)=>`<option value="${i}">№ ${i+1} · ${n??'?'} / ${maximum}</option>`).join('')}</select></label>${counts.includes(null)?'<p class="small" id="charges-help">? — остаток неизвестен</p>':''}<label for="charges-operation">Действие<select id="charges-operation"><option value="set" ${!can('character')?'disabled':''}>Задать</option><option value="spend" ${!can('character')?'selected':''}>Списать</option><option value="recover">Вернуть</option><option value="unknown" ${!can('character')?'disabled':''}>Не знаю</option></select></label><label for="charges-amount">Количество<input id="charges-amount" type="number" aria-describedby="charges-preview charges-warning" min="0" max="${SkazItemCharges.technicalMaximum}" step="1" inputmode="numeric" required placeholder="Введи число"></label><p id="charges-preview" role="status" aria-live="polite"></p><p id="charges-warning" hidden></p><div id="charges-agreement-fields" hidden><label class="charge-agreement-check"><input type="checkbox" id="charges-agreed"> Согласовано с мастером (необязательно)</label><label id="charges-agreement-note-label" for="charges-agreement-note" hidden>Пояснение к согласованию<textarea id="charges-agreement-note" maxlength="500"></textarea></label></div><p class="small">Броски и восстановление подтверждаешь ты. Ноль зарядов не уничтожает предмет автоматически. Номера различают одинаковые предметы внутри этого списка.</p></div><div class="dialog-actions"><button type="submit" class="primary">Сохранить заряды</button></div></form>`,{focusReturn,revealFocusOnResize:true});
    const form=$('#charges-form'),dialog=document.getElementById('dialog');
    const openedPage=typeof page==='undefined'?null:page;
    const openedRoute=typeof routeVersion==='number'?routeVersion:null;
    const openedContext=contextKey();
    const sameRoute=()=>(typeof page==='undefined'||openedPage===page)&&
      (openedRoute===null||openedRoute===routeVersion);
    const showingForm=()=>sameRoute()&&dialog.open&&$('#charges-form')===form;
    if(focusReturn?.id==='inventory-page'){
      dialog.addEventListener('close',()=>{
        if(!dialog.open&&sameRoute()&&openedContext===contextKey())returnToChargeControl(focusReturn,item.catalogId);
      },{once:true});
    }
    const restoreInventory=()=>{
      // The Inventory page refreshes its own rows when the write is applied.
      if(!fromQuickAccess&&openedPage!=='inventory'&&sameRoute()&&!dialog.open&&openedContext===contextKey())return inventory();
    };
    $('#charges-back').onclick=()=>{
      if(!showingForm())return;
      if(key===snapshotKey())returnToItem();else inventory();
    };
    const amountInput=$('#charges-amount'),unitInput=$('#charges-unit'),operationInput=$('#charges-operation');
    const rowControl=()=>inventoryItemControl(document.getElementById('inventory-page'),item.catalogId,'charges');
    const rememberUnit=unit=>{
      if(counts.length<2||!sameRoute()||openedContext!==contextKey())return;
      const control=rowControl();
      if(control)chargeSelections.set(control,{context:openedContext,quantity:item.quantity,unit});
    };
    const selected=chargeSelections.get(rowControl());
    if(selected&&selected.context===openedContext&&selected.quantity===item.quantity&&selected.unit<counts.length){
      unitInput.value=String(selected.unit);
    }
    const warningBox=$('#charges-warning'),agreementFields=$('#charges-agreement-fields'),agreement=$('#charges-agreed'),note=$('#charges-agreement-note'),noteLabel=$('#charges-agreement-note-label');
    let warningKey='';
    function value(){
      const unit=Number(unitInput.value),operation=operationInput.value,raw=amountInput.value;
      const current=SkazItemCharges.balance(item,unit);
      if(!current)throw Error('Выбери экземпляр');
      const amount=operation==='unknown'?null:raw.trim()===''?NaN:Number(raw);
      const projected=SkazItemCharges.project(current,operation,amount);
      if(projected.error){
        const reason={unknown:'Сначала укажи текущий остаток этого экземпляра',manual:'Для превышения выбери «Задать»',bounds:'Остаток должен быть от 0 до '+SkazItemCharges.technicalMaximum};
        throw Error(reason[projected.error]||'Укажи целое количество в допустимых границах');
      }
      return {unit,operation,amount,...projected};
    }
    function displayWarning(v){
      const showAgreement=Boolean(v?.operation==='set'&&v.warning);
      const active=showAgreement?SkazItemCharges.agreementFor(item,v.unit,v.next):null;
      const key=showAgreement?v.unit+':'+v.next:'';
      if(key!==warningKey){agreement.checked=Boolean(active);note.value=active?.note||'';warningKey=key;}
      agreementFields.hidden=!showAgreement;
      noteLabel.hidden=!agreement.checked;
      warningBox.hidden=!v?.warning;
      warningBox.classList.toggle('cast-warning',Boolean(v?.warning&&!(active&&agreement.checked)));
      warningBox.textContent=!v?.warning?'':active&&agreement.checked?'Согласовано с мастером для этого остатка.':
        'Остаток '+v.warning.actual+' выше справочного максимума '+v.warning.maximum+'. '+(showAgreement?'Можно сохранить вручную.':'При изменении остатка прежнее согласование перестанет действовать.');
    }
    function preview(){
      const operation=operationInput.value,unknown=operation==='unknown';
      amountInput.disabled=unknown;
      amountInput.required=!unknown;
      amountInput.min=operation==='set'?'0':'1';
      try{
        const v=value();
        $('#charges-preview').textContent=`После сохранения: № ${v.unit+1} · ${v.next===null?'остаток неизвестен':v.next+' / '+maximum}`;
        displayWarning(v);
      }catch(error){$('#charges-preview').textContent=error.message;displayWarning(null);}
    }
    function loadUnit(){
      const current=SkazItemCharges.balance(item,Number(unitInput.value));
      amountInput.value=operationInput.value==='set'&&current?.value!==null?current?.value??'':'';
      warningKey='';
      preview();
    }
    unitInput.onchange=loadUnit;operationInput.onchange=loadUnit;amountInput.oninput=preview;agreement.onchange=preview;loadUnit();
    form.onsubmit=async event=>{
      event.preventDefault();
      if(!showingForm())return;
      if(key!==snapshotKey())return toast('Игра изменилась. Открой инвентарь заново.',undefined,{error:true,persistent:true});
      try{
        const {unit,operation:chargeAction,amount,next,warning}=value();
        const agreementNote=chargeAction==='set'&&warning?(agreement.checked?note.value.trim():null):undefined;
        const oldAgreement=SkazItemCharges.agreementFor(item,unit);
        const previous=SkazItemCharges.balance(item,unit).value;
        if(previous===next&&(agreementNote===undefined||agreementNote===(oldAgreement?.note??null)))throw Error('Остаток и согласование не изменились');
        if(resourceQueue&&['spend','recover'].includes(chargeAction)){
          const resource={kind:'charges',catalogId:item.catalogId,unit};
          const delta=chargeAction==='spend'?-amount:amount;
          const label=item.entry.name.ru+' № '+(unit+1);
          const origin=focusReturn?.id==='inventory-page'?focusReturn:focusReturn?.closest?.('#inventory-page');
          const chargeControl=()=>{
            const root=document.getElementById('inventory-page');
            const control=inventoryItemControl(root,item.catalogId,'charges');
            if(control||!root||root!==origin||root!==mountedInventory?.root)return control;
            // Reset is the keyboard route to Undo only when this filter hides an existing item.
            if(mountedInventory.chargePosition(item.catalogId)>=0||
              !mountedInventory.entries.some(entry=>entry.catalogId===item.catalogId))return null;
            return root.querySelector('#inventory-reset');
          };
          if(!resourceAction(resource,delta,label,true,undefined,{chargeControl,oldAgreement}))return;
          rememberUnit(unit);
          closeModal();
          await restoreInventory();
          return;
        }
        await campaignCommand('inventory-charges',{characterId,catalogId:item.catalogId,unit,chargeAction,amount,...(agreementNote===undefined?{}:{agreement:agreementNote})});
        rememberUnit(unit);
        await restoreInventory();
      }catch(error){toast(error.message,undefined,{error:true,persistent:true});}
    };
  }
  function catalogSaveButton(id,label,removeLabel){
    return `<button type="submit" class="primary" id="${id}" data-catalog-save="edit"><span class="catalog-save-edit">${esc(label)}</span>${removeLabel?`<span class="catalog-save-remove">${esc(removeLabel)}</span>`:''}<span class="catalog-save-busy">Сохраняем…</span><span class="catalog-save-retry"><small id="${id}-reason">Нет ответа</small>Повторить</span></button>`;
  }
  function catalogSaveFeedback(id){return `<p id="${id}-feedback" class="catalog-save-feedback" role="status"></p>`;}
  function bindCatalogSave({formId,fieldId,saveId,back,operation,catalogId,readData,staleMessage,retryMessage,savedMessage,afterSave,returnAfterSave}){
    const form=$('#'+formId),field=$('#'+fieldId),save=$('#'+saveId),feedback=$('#'+saveId+'-feedback');
    if(operation==='spell-set')feedback.dataset.retryText=retryMessage;
    const key=contextKey(),version=revision,characterId=activeContext.characterId;
    const openedPage=typeof page==='undefined'?null:page;
    const openedRoute=returnAfterSave&&typeof routeVersion==='number'?routeVersion:null;
    let command=null;
    const visible=()=>document.getElementById('dialog')?.open&&$('#'+formId)===form&&
      key===contextKey()&&(typeof page==='undefined'||openedPage===page)&&
      (openedRoute===null||openedRoute===routeVersion);
    const setMode=mode=>{
      save.dataset.catalogSave=mode;
      save.setAttribute('aria-disabled',String(mode!=='retry'));
    };
    form.onsubmit=async event=>{
      event.preventDefault();
      if(!visible()||save.getAttribute('aria-disabled')==='true')return;
      const retrying=save.dataset.catalogSave==='retry';
      const allowed=retrying?pending===command&&status==='pending':version===revision&&can('character');
      if(!allowed){feedback.textContent=staleMessage;return;}
      const data=retrying?null:readData(field.value);
      if(!retrying&&!data)return;
      if(document.activeElement===field)save.focus();
      field.disabled=true;
      if(back)back.disabled=true;
      setMode('busy');
      feedback.textContent='';
      let payload;
      try{
        if(retrying)payload=await sendPending();
        else{
          const write=campaignCommand(operation,{characterId,catalogId,...data},undefined,{closeDialog:false});
          command=pending?.operation===operation&&pending.characterId===characterId&&pending.catalogId===catalogId?pending:null;
          payload=await write;
        }
      }catch(error){
        if(!visible())return;
        const replay=command&&pending===command&&status==='pending'&&retryableWriteFailure(error.status);
        if(replay)$('#'+saveId+'-reason').textContent=error.status===429?'Лимит':error.status?'Сбой сервера':'Нет ответа';
        setMode(replay?'retry':'blocked');
        feedback.textContent=replay?retryMessage:error.message;
        if(document.activeElement===save){
          // Keep the touch target still. A keyboard retry in the book also reveals the full explanation.
          const showFeedback=!replay||(operation==='spell-set'&&save.matches?.(':focus-visible'));
          if(showFeedback)revealWorkspaceDialogControl({resized:true,saveFeedback:feedback});
          else save.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'});
        }
        return;
      }
      if(!visible())return;
      const returned=returnAfterSave?.(payload);
      if(!returned)closeModal();
      if(retrying)toast(savedMessage,undefined,{bookSaved:operation==='spell-set'});
      if(!returned)await afterSave?.();
    };
  }
  function addInventory(entry,{returnToPicker=null}={}) {
    if (demo || status !== 'ready' || !activeContext) return toast('Сначала сохрани черновик или загрузи актуальные данные');
    if (!['item', 'artifact'].includes(entry.kind)) return;
    const backToPicker=returnToPicker?()=>$('#inventory-add-save')?.dataset.catalogSave==='edit'&&returnToPicker():null;
    modal(`<div class="overline">${esc(state.profile.name)} · ${esc(state.profile.campaign)}</div><h2 id="inventory-add-title" tabindex="-1" autofocus>${esc(entry.name.ru)}</h2>
      <form id="inventory-add-form" data-fit-dialog-viewport data-safe-entry data-close-on-route-change><label for="inventory-quantity">Сколько добавить</label><div class="catalog-write-controls"><input id="inventory-quantity" aria-describedby="inventory-add-note" type="number" min="1" max="999" step="1" value="1" required inputmode="numeric"><div class="dialog-actions">${catalogSaveButton('inventory-add-save','Добавить в инвентарь')}${backToPicker?'<button type="button" class="secondary" id="inventory-add-back">К выбору предмета</button>':''}</div></div>${catalogSaveFeedback('inventory-add-save')}</form>
      <p id="inventory-add-note">Золото не списывается, бонусы и лечение не применяются. Отменить добавление можно в инвентаре до следующего изменения игры.</p>`,{onCancel:backToPicker,revealFocusOnResize:true});
    const back=backToPicker?$('#inventory-add-back'):null;
    if(back)back.onclick=()=>{if(!backToPicker())closeModal();};
    const inPage=typeof page!=='undefined'&&page==='inventory';
    bindCatalogSave({
      formId:'inventory-add-form',fieldId:'inventory-quantity',saveId:'inventory-add-save',back,
      operation:'inventory-add',catalogId:entry.id,
      readData:value=>{
        const quantity=Number(value);
        if(Number.isSafeInteger(quantity)&&quantity>=1&&quantity<=999)return {quantity};
        toast('Количество: целое от 1 до 999',undefined,{error:true,inDialog:true});
        return null;
      },
      staleMessage:'Игра изменилась. Открой карточку заново.',
      retryMessage:'Подтверждение не получено. Повтори добавление того же количества.',
      savedMessage:inventoryAddedMessage,
      // Keep the original result as the dialog trigger, even if a refresh replaced its DOM node.
      returnAfterSave:inPage?null:()=>{void inventory();return true;},
    });
  }
  function removeInventory(item) {
    if (demo || status !== 'ready' || !activeContext) return toast('Сначала сохрани черновик или загрузи актуальные данные');
    const key = JSON.stringify(activeContext), version = revision, characterId = activeContext.characterId;
    modal(`<div class="overline">${esc(state.profile.name)} · ${esc(state.profile.campaign)}</div><h2 tabindex="-1" autofocus>Списать: ${esc(item.entry.name.ru)}</h2><p>В наличии: ${item.quantity}. ${item.quantity>1&&(item.entry.item||item.entry.artifact)?.charges?'Будут списаны последние экземпляры в списке вместе с их остатками зарядов. ' : ''}Это учёт расхода, потери или передачи. Лечение и другие эффекты не применяются.</p><form id="inventory-remove-form" data-fit-dialog-viewport data-safe-entry><label for="inventory-remove-quantity">Сколько списать</label><input id="inventory-remove-quantity" type="number" min="1" max="${item.quantity}" step="1" value="1" required inputmode="numeric"><div class="dialog-actions"><button type="submit" class="primary">Списать количество</button></div></form>`,{revealFocusOnResize:true});
    $('#inventory-remove-form').onsubmit = async event => {
      event.preventDefault();
      if (key !== JSON.stringify(activeContext) || version !== revision) return toast('Игра изменилась. Открой инвентарь заново.');
      const quantity = Number($('#inventory-remove-quantity').value);
      if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > item.quantity) return toast('Укажи целое количество в пределах остатка');
      const inPage=typeof page!=='undefined'&&page==='inventory';
      try { await campaignCommand('inventory-remove', { characterId, catalogId: item.catalogId, quantity }); if(!inPage)await inventory(); }
      catch (error) { toast(error.message); }
    };
  }
  async function inventoryData(){
    const projected=queuedInventory();
    if(projected)return {revision,context:activeContext,entries:structuredClone(projected.entries)};
    if(demo || status!=='ready')throw new Error('Сначала сохрани черновик или подключись к серверу');
    const key=snapshotKey(),data=await readInventorySnapshot(contextKey(),revision);
    if(key!==snapshotKey()||JSON.stringify(data.context)!==JSON.stringify(activeContext)||data.revision!==revision)throw Object.assign(new Error('Игра изменилась. Открой инвентарь заново.'),{status:409});
    inventoryCache=structuredClone(data);return data;
  }
  async function spendInventoryOne(item,key){
    if(key!==snapshotKey()||!can('character')||!item?.catalogId||item.quantity<1)throw new Error('Игра или права изменились');
    const info=item.entry?.item||item.entry?.artifact;if(info?.charges||!['potion','scroll'].includes(info?.type))throw new Error('Это не расходник');
    return campaignCommand('inventory-remove',{characterId:activeContext.characterId,catalogId:item.catalogId,quantity:1},undefined,{quickInventory:{itemName:item.entry.name?.ru}});
  }
  function spellbookWithPreparation(entries){
    return entries.map(({alwaysPrepared,...entry})=>alwaysPreparedIds.has(entry.catalogId)?{...entry,alwaysPrepared:true}:entry);
  }
  function resourceReadSnapshot(includeConflict=false){
    // Only the matching revision and game may retain their projected reads during a conflict.
    if((!canResource()&&!(includeConflict&&resourceConflictInContext()))||resourceQueue.data?.baseline?.revision!==revision)return null;
    const snapshot=resourceQueue.snapshot;
    return snapshot&&JSON.stringify(snapshot.context)===contextKey()?snapshot:null;
  }
  /** @param {{book?: boolean, items?: boolean}} [required] */
  function playResourceLists({book=true,items=true}={}){
    if(!book&&!items||items&&knownInventoryDenial(contextKey()))return null;
    const snapshot=resourceReadSnapshot(true);
    if(!snapshot||(book&&!Array.isArray(snapshot.spellbook))||(items&&!Array.isArray(snapshot.inventory)))return null;
    return {book:book?spellbookWithPreparation(snapshot.spellbook):null,items:items?snapshot.inventory:null,status};
  }
  function queuedSpellbook({includeConflict=false}={}){
    const snapshot=resourceReadSnapshot(includeConflict);
    return Array.isArray(snapshot?.spellbook)?{revision,context:activeContext,spellLearning:snapshot.spellLearning??null,entries:spellbookWithPreparation(snapshot.spellbook)}:null;
  }
  async function spellbookData() {
    const projected=queuedSpellbook();
    if(projected)return projected;
    if(demo || status!=='ready')throw new Error('Сначала сохрани черновик или подключись к серверу');
    const key=snapshotKey(),data=await request('/api/spellbook');
    if(key!==snapshotKey() || JSON.stringify(data.context)!==JSON.stringify(activeContext) || data.revision!==revision)throw Object.assign(new Error('Игра изменилась. Обнови страницу и открой книгу снова.'),{status:409});
    return data;
  }
  async function spellbook() {
    if(demo || status!=='ready' || !activeContext)return toast('Список доступен после подключения и сохранения черновика');
    closeModal();location.hash='spells';
  }
  async function setSpell(entry,mark,key,{keepReader=false}={}){
    if(key!==snapshotKey()||!can('character')||entry.kind!=='spell'||!['known','prepared'].includes(mark))throw new Error('Игра или права изменились. Открой карточку заново.');
    const payload=await campaignCommand('spell-set',{characterId:activeContext.characterId,catalogId:entry.id,status:mark},undefined,{closeDialog:!keepReader});
    if(keepReader)return confirmedSpellbook(payload);
  }
  function confirmedSpellbook(payload){
    if(payload.revision===revision&&sameWorkspaceContext(payload.context)&&Array.isArray(payload.spellbook)){
      return spellbookWithPreparation(payload.spellbook);
    }
  }
  function editSpell(entry, selected = null, afterSave = null, {returnToSearch = null,returnToCard = null} = {}) {
    if (demo || status !== 'ready' || !activeContext) return toast('Сначала сохрани черновик или загрузи актуальные данные');
    if (entry.kind !== 'spell') return;
    let sourceLink='';
    try{const source=new URL(entry.source.url);if(['https:','http:'].includes(source.protocol)&&!source.username&&!source.password)sourceLink=`<p><a href="${esc(source.href)}" target="_blank" rel="noopener noreferrer">Открыть первоисточник <span class="ui-inline-icon" data-ui-icon="external"></span></a></p>`;}catch{}
    const alwaysPrepared=alwaysPreparedIds.has(entry.id);
    const editable=!alwaysPrepared&&can('character');
    const returnToPrevious=returnToCard?.cancel||returnToSearch;
    const openedRoute=typeof routeVersion==='number'?routeVersion:null;
    const goBack=returnToPrevious?()=>($('#spellbook-save')?.dataset.catalogSave??'edit')==='edit'&&
      (openedRoute===null||openedRoute===routeVersion)&&returnToPrevious():null;
    const backId=returnToCard?'spellbook-reader-back':'spellbook-search-back';
    const backLabel=returnToCard?'К карточке заклинания':'К поиску';
    const alwaysNote='<p>Постоянно подготовлено умением класса. Не входит в обычный предел подготовки; снять подготовку или удалить нельзя. Применение учитывай по правилам своего умения.</p>';
    const wizard=selected&&advancementEnabled()&&spellLearning!=='known'?wizardBookMarks.get(entry.id):null;
    const removable=selected&&!wizard&&!classGrantedIds.has(entry.id);
    const wizardStatus=wizard?.state==='prepared'?'prepared':'known';
    const currentMark=wizard&&selected!==wizardStatus?'manual-'+selected:selected;
    const options=wizard?[
      ['known','В книге · Волшебник'],['prepared','Подготовлено · Волшебник'],
      ['manual-known','Изучено · только отметка'],['manual-prepared','Подготовлено · только отметка']
    ]:spellLearning==='known'?[['known','Известно']]:[['known','Изучено'],['prepared','Подготовлено']];
    const marks=options.map(([value,label])=>`<option value="${value}" ${currentMark===value?'selected':''}>${label}</option>`).join('');
    const editForm=editable?`<p>Отметка не меняет ячейки и эффекты.${wizard?' Волшебник сейчас: '+(wizardStatus==='prepared'?'подготовлено':'в книге')+'. «Только отметка» не меняет подготовку класса.':classGrantedIds.has(entry.id)?" Заклинание связано с историей класса; удалить его нельзя.":selected?" Удаление убирает запись только из списка персонажа.":""}</p>
      <form id="spellbook-form" data-fit-dialog-viewport data-safe-entry><label for="spellbook-status">Отметка</label><div class="catalog-write-controls"><select id="spellbook-status">${marks}${removable?'<option value="remove">Убрать</option>':''}</select>${catalogSaveButton('spellbook-save',selected?'Сохранить отметку':'Добавить в книгу',removable?'Убрать из книги':null)}</div>${catalogSaveFeedback('spellbook-save')}</form>`:'';
    modal(`${editable?`<div class="overline">${esc(state.profile.name)}</div>`:''}<h2 data-close-on-route-change tabindex="-1" autofocus>${esc(entry.name.ru)}</h2>${returnToSearch?`<p class="small" id="spellbook-search-identity">${SkazUI.spellIdentityMarkup(entry)}</p>`:''}<div class="spellbook-context">${goBack?`<button type="button" class="text-button" id="${backId}">${backLabel}</button>`:''}${typeof SkazArt==='undefined'?'':SkazArt.markup(entry,'card')}</div>${alwaysPrepared?alwaysNote:editForm}<p class="session-text">${esc(entry.text||(alwaysPrepared?'':'Сохранена только справочная ссылка; текста нет.'))}</p><p>${esc(entry.source.title)} · ${esc(entry.source.version)}</p><p>${esc(entry.source.terms)}</p>${sourceLink}${entry.source.attribution?`<p>${esc(entry.source.attribution)}</p><p>${esc(entry.source.changes)}</p>`:''}`,{onCancel:goBack,revealFocusOnResize:editable});
    const back=goBack?$('#'+backId):null;
    if(back)back.onclick=()=>{if(!goBack())closeModal();};
    if(typeof SkazPersonalArtCards!=='undefined')SkazPersonalArtCards.mount($('#dialog-content'),entry);
    if(!editable)return;
    if(removable){
      const status=$('#spellbook-status'),save=$('#spellbook-save');
      status.onchange=()=>save.toggleAttribute('data-removing',status.value==='remove');
    }
    bindCatalogSave({
      formId:'spellbook-form',fieldId:'spellbook-status',saveId:'spellbook-save',back,
      operation:'spell-set',catalogId:entry.id,readData:value=>{
        if(wizard&&(value==='known'||value==='prepared'))return {status:value,wizardBookSource:wizard.sourceKey};
        return {status:value.replace(/^manual-/,'')};
      },
      staleMessage:'Игра изменилась. Открой список заново.',
      retryMessage:'Подтверждение не получено. Повтори отправку той же отметки.',
      savedMessage:spellSavedMessage,afterSave:afterSave||(returnToCard?null:spellbook),
      returnAfterSave:returnToCard?payload=>returnToCard.saved(confirmedSpellbook(payload)):null,
    });
  }
  function editStats({focusFirstAbility=false,reviewAgreements=null,correction=null}={}){
    if(!profileEditorsAvailable())return toast('Редакторы профиля временно отключены для восстановления.');
    if(demo||!can('character')||!activeContext)return toast('Характеристики доступны после подключения с правом изменения листа');
    const key=snapshotKey(),original=characterStats,values=structuredClone(characterStats||baseStats);
    const routeScope=focusFirstAbility?' data-close-on-route-change':'';
    const openedRoute=typeof routeVersion==='number'?routeVersion:null;
    const viewCurrent=(selector,element)=>!routeScope||((openedRoute===null||openedRoute===routeVersion)&&
      document.getElementById('dialog')?.open&&$(selector)===element);
    const fields=statsFields;
    modal(`<h2 id="stats-editor-title">Характеристики листа</h2><p>${esc(state.profile.name)}. Введи итоговые значения после расчёта за столом.</p><p id="stats-draft-status" class="small" role="status">Ввод формы сохраняется только в этом браузере.</p><form id="stats-form" data-fit-dialog-viewport data-safe-entry${routeScope}><div class="entity-fields"><div class="resource-fields">${fields.map(([id,title,min,max])=>`<label for="stats-${id}">${title}<input id="stats-${id}" type="number" min="${min}" max="${max}" step="1" required value="${values.abilities[id]??values[id]}"></label>`).join('')}</div><p>Модификаторы шести характеристик вычисляются как округление вниз (значение − 10) / 2. КД, инициатива и скорость заданы вручную и не пересчитываются от предметов или Ловкости. ${characterSheet?'Класс и уровень заданы в ручном листе':'Класс и уровень остаются шаблоном барда 5 уровня'}; применение демонстрационных атак и заклинаний отключается. Заклинания из каталога доступны с ручным расчётом. Ресурсы не меняются. Черновик не отправляется на сервер до сохранения.</p></div><div class="dialog-actions"><button type="submit" class="primary">Сохранить характеристики</button>${original?'<button type="button" id="stats-template">Вернуть значения шаблона</button>':''}${original?.ruleAcknowledgements?.length?'<button type="button" id="stats-agreements">Согласования с мастером</button>':''}</div></form>`,{revealFocusOnResize:true});
    const draft=entityFormDraft('stats',{id:activeContext.characterId},activeContext.characterId,()=>Object.fromEntries(fields.map(([id])=>[id,$('#stats-'+id).value])),raw=>{for(const [id]of fields)$('#stats-'+id).value=raw[id];},raw=>validEditorDraft(raw,fields.map(([id])=>[id,16])));
    async function submit(stats){
      if(key!==snapshotKey()||!can('character'))return toast('Игра или права изменились. Открой характеристики заново.');
      const sameValues=stats&&original&&fields.every(([id])=>
        (stats.abilities[id]??stats[id])===(original.abilities[id]??original[id]));
      const sameAgreements=JSON.stringify(stats?.ruleAcknowledgements)===JSON.stringify(original?.ruleAcknowledgements);
      if(stats===original||(sameValues&&sameAgreements))return toast('Характеристики уже сохранены');
      pending={operation:'character-stats',mutationId:crypto.randomUUID(),expectedRevision:revision,characterId:activeContext.characterId,stats,formDraftKey:draft.key};rememberDraft();closeModal();
      try{await sendPending();toast('Характеристики сохранены');}catch(error){toast(error.message);}
    }
    const form=$('#stats-form');
    const formCurrent=()=>viewCurrent('#stats-form',form);
    form.onsubmit=(event,forceReview=false)=>{
      event.preventDefault();if(!formCurrent())return;
      if(key!==snapshotKey()||!can('character'))return toast('Игра или права изменились. Открой характеристики заново.');draft.save();const stats={abilities:{}};
      for(const [id,title,min,max]of fields){const raw=$('#stats-'+id).value.trim(),value=Number(raw);if(!/^-?\d+$/.test(raw)||!Number.isSafeInteger(value)||value<min||value>max)return toast(title+': целое число от '+min+' до '+max);if(id in baseStats.abilities)stats.abilities[id]=value;else stats[id]=value;}
      const agreements=reviewAgreements??original?.ruleAcknowledgements;
      if(agreements)stats.ruleAcknowledgements=structuredClone(agreements);
      const reviewed=SkazProfileRules.reconcile({stats}).stats,warnings=SkazProfileRules.warnings({stats:reviewed});
      if(!warnings.length)return forceReview?toast('Нет отклонений для согласования'):submit(reviewed);
      if(!forceReview&&!reviewAgreements&&warnings.every(item=>item.acknowledged))return submit(reviewed);
      modal('<h2 id="stats-review-title">Проверить характеристики</h2><div class="stats-review" data-fit-dialog-viewport data-safe-entry'+routeScope+'>'+SkazProfileRules.render(warnings,true,{stats:reviewed})+'<div class="dialog-actions"><button id="stats-warning-save" class="primary">Сохранить значения</button><button id="stats-warning-back">Исправить</button></div></div>',{revealFocusOnResize:true});
      SkazProfileRules.bindAgreementNotes(document,warnings);
      const save=$('#stats-warning-save');
      const reviewCurrent=()=>viewCurrent('#stats-warning-save',save);
      $('#stats-warning-back').onclick=()=>{
        if(!reviewCurrent())return;
        if(key!==snapshotKey()||!can('character'))return toast('Игра или права изменились. Открой характеристики заново.');
        const correction=fields.find(([id])=>warnings.some(item=>item.key==='ability:'+id))?.[0];
        editStats({focusFirstAbility,correction,reviewAgreements:SkazProfileRules.readAcknowledgements(document,warnings)});
      };
      save.onclick=()=>{
        if(!reviewCurrent())return;
        try{reviewed.ruleAcknowledgements=SkazProfileRules.readAcknowledgements(document,warnings);return submit(reviewed);}catch(error){toast(error.message);}
      };
    };
    if(original?.ruleAcknowledgements?.length)$('#stats-agreements').onclick=()=>form.onsubmit({preventDefault(){}},true);
    if(original)$('#stats-template').onclick=()=>{
      if(!formCurrent())return;
      draft.save();
      modal('<h2'+routeScope+'>Вернуть шаблон?</h2><p>Ручные характеристики будут заменены исходными значениями барда 5 уровня. Ресурсы, предметы и записи сохранятся.</p><button id="stats-reset-confirm" class="primary">Подтвердить возврат</button>');
      const confirm=$('#stats-reset-confirm');
      confirm.onclick=()=>{if(viewCurrent('#stats-reset-confirm',confirm))return submit(null);};
    };
    if(correction||focusFirstAbility)document.getElementById('stats-'+(correction||'str'))?.focus();
  }
  function openWallet(){
    if(demo||!can('character')||!activeContext)return toast('Кошелёк доступен после подключения с правом изменения персонажа');
    const order=['pp','gp','ep','sp','cp'];
    const names={pp:'Платина',gp:'Золото',ep:'Электрум',sp:'Серебро',cp:'Медь'};
    const units={pp:'пм',gp:'зм',ep:'эм',sp:'см',cp:'мм'};
    const context=JSON.stringify(activeContext);
    let base=clean(state),key=snapshotKey(),coin='gp',kind='receive',busy=false,mutationId=null;

    modal(`<section id="wallet-operations" data-safe-entry data-fit-dialog-viewport aria-labelledby="wallet-operations-title">
      <div class="overline">Кошелёк · D&amp;D 5e</div>
      <h2 id="wallet-operations-title">Монеты</h2>
      <div class="wallet-operation-total">Всего в золоте <strong id="wallet-operation-total"></strong></div>
      <div class="wallet-coin-tiles" role="group" aria-label="Монеты в кошельке. Выбери валюту для операции">
        ${order.map(value=>`<button type="button" data-wallet-coin="${value}" aria-pressed="false">
          <strong></strong><span>${units[value]}</span></button>`).join('')}
      </div>
      <div class="wallet-operation-actions" role="group" aria-label="Операция">
        <button type="button" data-wallet-kind="receive" aria-pressed="true">+ Получить</button>
        <button type="button" data-wallet-kind="spend" aria-pressed="false">− Потратить</button>
      </div>
      <form id="wallet-operation-form">
        <label for="wallet-operation-amount">Количество монет</label>
        <div class="wallet-amount-controls">
          <input id="wallet-operation-amount" type="number" inputmode="numeric" min="1" max="${SkazCoinWallet.maximum}" step="1" value="10" required aria-describedby="wallet-operation-preview">
          <button type="submit" class="primary" id="wallet-operation-submit">Получить</button>
        </div>
      </form>
      <button type="button" id="wallet-operation-retry" aria-describedby="wallet-operation-status" hidden>Повторить сохранение</button>
      <div class="wallet-operation-actions" role="group" aria-label="Быстро выбрать количество">
        ${[1,5,10,50,100].map(value=>`<button type="button" data-wallet-amount="${value}">${value}</button>`).join('')}
      </div>
      <p class="wallet-operation-feedback" id="wallet-operation-preview"></p>
      <p class="wallet-operation-feedback" id="wallet-operation-status" role="status" tabindex="-1"></p>

      <p class="small">Курс: 1 пм = 10 зм · 1 зм = 2 эм = 10 см = 100 мм</p>
      <button type="button" class="secondary" id="wallet-operation-manual">Указать остатки вручную</button>
    </section>`,{revealFocusOnResize:true});

    const root=$('#wallet-operations'),dialog=$('#dialog'),field=$('#wallet-operation-amount');
    const submit=$('#wallet-operation-submit'),retry=$('#wallet-operation-retry');
    const feedback=$('#wallet-operation-preview'),statusLine=$('#wallet-operation-status');
    const controls=root.querySelectorAll('[data-wallet-coin],[data-wallet-kind],[data-wallet-amount],#wallet-operation-manual');
    const tiles=root.querySelectorAll('[data-wallet-coin]');
    const modes=root.querySelectorAll('[data-wallet-kind]');
    const visible=()=>root.isConnected&&dialog.open;
    const sameContext=()=>context===JSON.stringify(activeContext);
    const available=()=>sameContext()&&key===snapshotKey()&&can('character');
    const allowRetry=()=>sameContext()&&mutationId!==null&&status==='pending'&&mutationId===pending?.mutationId;

    function preview(){
      const raw=field.value.trim();
      if(!/^\d+$/.test(raw))throw new Error('Введи целое количество монет');
      return SkazCoinWallet.operation(base.gold,base.coins,{coin,kind,amount:Number(raw)});
    }
    function refresh(){
      const ready=available()&&!busy;
      const wallet=SkazCoinWallet.balance(base.gold,base.coins);
      $('#wallet-operation-total').textContent=SkazPlayPresentation.coinGold(wallet.totalCopper);
      for(const button of tiles){
        const id=button.dataset.walletCoin,count=wallet.counts[id];
        button.querySelector('strong').textContent=SkazPlayPresentation.coinCount(count);
        button.setAttribute('aria-label',names[id]+': '+count);
        button.setAttribute('aria-pressed',String(id===coin));
      }
      for(const button of modes)button.setAttribute('aria-pressed',String(button.dataset.walletKind===kind));
      for(const button of controls)button.setAttribute('aria-disabled',String(!ready));
      field.readOnly=!ready;
      retry.hidden=!(allowRetry()||busy&&mutationId!==null);
      retry.setAttribute('aria-disabled',String(busy));
      submit.textContent=kind==='receive'?'Получить':'Потратить';
      submit.setAttribute('aria-disabled','true');
      if(!ready)return;
      try{
        const result=preview();
        const changes=order.filter(value=>wallet.counts[value]!==result.counts[value])
          .map(value=>`${SkazPlayPresentation.coinCount(wallet.counts[value])} → ${SkazPlayPresentation.coinCount(result.counts[value])} ${units[value]}`);
        const change=result.changeCopper?'Сдача: '+SkazPlayPresentation.coinGold(result.changeCopper)+'. ':'';
        feedback.textContent=change+changes.join(' · ')+'. После операции '+SkazPlayPresentation.coinGold(result.totalCopper)+'.';
        submit.setAttribute('aria-disabled','false');
      }catch(error){feedback.textContent=error.message;}
    }
    async function save(send){
      const retryWasFocused=document.activeElement===retry;
      busy=true;statusLine.textContent='Сохраняем…';refresh();
      try{
        const result=send();
        mutationId=pending?.mutationId??null;
        await result;
        mutationId=null;
        if(!visible()||!sameContext())return;
        base=clean(state);key=snapshotKey();
        statusLine.textContent='Кошелёк сохранён';
      }catch(error){
        if(visible())statusLine.textContent=error.message;
      }finally{
        busy=false;
        if(visible()){
          const restoreRetryFocus=document.activeElement===retry||retryWasFocused&&document.activeElement===document.body;
          refresh();
          if(restoreRetryFocus&&retry.hidden&&sameContext()){
            const target=available()?submit:statusLine;
            target.focus({preventScroll:true});
            target.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'});
          }
        }
      }
    }

    for(const button of tiles)button.onclick=()=>{
      if(!available()||busy)return;
      coin=button.dataset.walletCoin;refresh();
    };
    for(const button of modes)button.onclick=()=>{
      if(!available()||busy)return;
      kind=button.dataset.walletKind;refresh();
    };
    for(const button of root.querySelectorAll('[data-wallet-amount]'))button.onclick=()=>{
      if(!available()||busy)return;
      field.value=button.dataset.walletAmount;refresh();
    };
    field.oninput=refresh;
    $('#wallet-operation-manual').onclick=()=>{if(available()&&!busy)editResources(true);};
    retry.onclick=()=>{if(allowRetry()&&!busy)void save(sendPending);};
    $('#wallet-operation-form').onsubmit=event=>{
      event.preventDefault();
      if(!available()||busy)return;
      let result;
      try{result=preview();}catch(error){statusLine.textContent=error.message;return;}
      const next={...base,gold:result.counts.gp,coins:Object.fromEntries(SkazCoinWallet.extraKinds.map(value=>[value,result.counts[value]]))};
      const amount=Number(field.value),total=SkazPlayPresentation.coinGold(result.totalCopper);
      const label=`Кошелёк: ${kind==='receive'?'+':'−'}${amount} ${units[coin]} · итого ${total}`;
      void save(()=>commit(next,label,undefined,{walletOnly:true}));
    };
    refresh();
  }
  function walletOpensInventory(){
    return typeof page!=='undefined'&&page!=='inventory'&&location.protocol!=='file:';
  }

  function editResources(scope=false){
    const walletOnly=scope===true,healthOnly=scope==='health',slotsOnly=scope==='slots';
    if(demo||!can('character')||!activeContext)return toast('Ресурсы доступны после подключения с правом изменения персонажа');
    const key=snapshotKey(),before=clean(state);
    const allCoins=walletOnly&&document.body?.dataset?.coinWallet==='enabled';
    const fields=[['hp','Текущие хиты',0,999],['maxHp','Максимум хитов',1,999],['gold','Золото, зм',0,1000000000],['inspiration','Бардовское вдохновение',0,4],['slot1','Ячейки 1 круга',0,4],['slot2','Ячейки 2 круга',0,3],['slot3','Ячейки 3 круга',0,2]].filter(([id])=>walletOnly?id==='gold':healthOnly?['hp','maxHp'].includes(id):slotsOnly?id.startsWith('slot'):!characterSheet||['hp','maxHp','gold'].includes(id));
    if(allCoins)for(const kind of ['sp','cp','pp','ep'])fields.push([kind,coinNames[kind],0,SkazCoinWallet.maximum]);
    const original={hp:before.hp,maxHp:before.maxHp,gold:before.gold,inspiration:before.inspiration,slot1:before.slots[1],slot2:before.slots[2],slot3:before.slots[3]};
    if(allCoins)for(const kind of SkazCoinWallet.extraKinds)original[kind]=before.coins?.[kind]??0;
    const extraCoins=values=>Object.fromEntries(SkazCoinWallet.extraKinds.map(kind=>[kind,values[kind]]));
    const walletTotal=values=>SkazPlayPresentation.coinGold(SkazCoinWallet.balance(values.gold,extraCoins(values)).totalCopper);
    const current=()=>key===snapshotKey()&&can('character');let busy=false;
    const changed=()=>toast(walletOnly?'Игра или права изменились. Открой кошелёк заново.':'Игра или права изменились. Открой ресурсы заново.');
    const editorTitle=walletOnly?'Кошелёк':healthOnly?'Хиты персонажа':slotsOnly?'Ячейки заклинаний':'Ресурсы персонажа';
    const description=allCoins?'Укажи остатки по номиналам после расчёта за столом.':walletOnly?'Укажи новый остаток золота после расчёта за столом.':'Укажи новые остатки после расчёта за столом. Это полные значения, не прибавка или списание.';
    const resourceHint=walletOnly||healthOnly||slotsOnly?'':characterSheet?'Счётчики собственного класса доступны в редакторе «Свой класс».':'Ячейки и вдохновение ограничены шаблоном барда 5 уровня: 4/3/2 ячейки и 4 вдохновения.';
    const content=$('#dialog-content');
    function form(values=original,reason='',returnView=null){
      if(!current()){changed();return false;}
      const field=([id,title,min,max])=>`<label for="resource-${id}">${title}<input id="resource-${id}" type="number" inputmode="numeric" min="${min}" max="${max}" step="1" required value="${esc(values[id])}"></label>`;
      const fieldsMarkup=fields.map(spec=>spec[0]==='ep'?`<details id="resource-electrum" ${Number(values.ep)>0?'open':''}><summary>Электрум</summary>${field(spec)}</details>`:field(spec)).join('');
      const totalMarkup=allCoins?`<p class="wallet-total">В пересчёте на золото <output id="wallet-total">${esc(walletTotal(values))}</output></p>`:'';
      modal(`<h2>${editorTitle}</h2><p>${esc(before.profile.name)} · ${esc(before.profile.campaign)}. ${description}</p><p id="resource-draft-status" class="small" role="status">Ввод формы сохраняется только в этом браузере.</p><form id="resource-form" data-fit-dialog-viewport${walletOnly?' class="wallet-editor" data-safe-entry':''}><div class="entity-fields"><div class="resource-fields${allCoins?' wallet-fields':''}">${fieldsMarkup}</div>${totalMarkup}<label for="resource-reason">Причина (необязательно)</label><input id="resource-reason" maxlength="100" value="${esc(reason)}">${allCoins?'':`<p>${resourceHint?resourceHint+' ':''}Инвентарь, концентрация и журнал не изменяются. Черновик этой формы остаётся в браузере до подтверждённого сохранения.</p>`}</div><div class="dialog-actions"><button id="resource-check" class="primary" type="submit">Проверить изменения</button></div></form>`,{revealFocusOnResize:true});
      const readDraft=()=>Object.fromEntries([...fields.map(([id])=>[id,$('#resource-'+id).value]),['reason',$('#resource-reason').value]]);
      const draft=entityFormDraft('resource',{id:activeContext.characterId},activeContext.characterId,readDraft,raw=>{
        for(const [id]of fields)if(Object.hasOwn(raw,id))$('#resource-'+id).value=raw[id];
        $('#resource-reason').value=raw.reason;
        if(allCoins&&Object.hasOwn(raw,'ep')&&raw.ep!=='0')$('#resource-electrum').open=true;
      },raw=>validEditorDraft(raw,[...fields.map(([id])=>[id,16]),['reason',100]])||
        allCoins&&validEditorDraft(raw,[['gold',16],['reason',100]]),
        allCoins?'wallet-denominations':walletOnly?'wallet':healthOnly?'health':slotsOnly?'spell-slots':undefined,allCoins?'wallet':undefined);
      const editor=$('#resource-form');
      const electrum=allCoins?$('#resource-electrum'):null;
      if(electrum&&returnView)electrum.open=returnView.electrumOpen;
      const parseFields=()=>{
        const values={};
        for(const [id,title,min,max]of fields){
          const input=$('#resource-'+id), raw=input.value.trim(), value=Number(raw);
          if(!/^\d+$/.test(raw)||!Number.isSafeInteger(value)||value<min||value>max)return {invalid:{id,title,min,max,input}};
          values[id]=value;
        }
        return {values};
      };
      if(allCoins){
        const refreshTotal=()=>{
          const {values}=parseFields();
          $('#wallet-total').textContent=values?walletTotal(values):'—';
        };
        editor.addEventListener('input',refreshTotal);
        editor.addEventListener('invalid',event=>{
          if(event.target.id==='resource-ep')electrum.open=true;
        },true);
        refreshTotal();
      }
      editor.onsubmit=event=>{
        event.preventDefault();if(!current())return changed();draft.save();
        const {values,invalid}=parseFields();
        if(invalid){
          if(electrum&&invalid.id==='ep')electrum.open=true;
          if(allCoins)invalid.input.focus();
          return toast(invalid.title+': целое число от '+invalid.min+' до '+invalid.max);
        }
        if(!walletOnly&&!slotsOnly&&values.hp>values.maxHp)return toast('Текущие хиты не могут превышать максимум. Укажи оба значения явно.');
        const reason=$('#resource-reason').value.trim();if(reason.length>100)return toast('Причина: не более 100 символов');
        const returnView=walletOnly?{scrollTop:content.scrollTop,electrumOpen:electrum?.open??false}:null;
        review(values,reason,draft.key,returnView);
      };
      if(returnView){
        content.scrollTop=returnView.scrollTop;
        const check=$('#resource-check');
        check.focus({preventScroll:true});
        check.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'});
      }
      return true;
    }
    function review(values,reason,formDraftKey,returnView){
      const differences=fields.filter(([id])=>values[id]!==original[id]);
      if(!differences.length)return toast(walletOnly?'Остатки кошелька уже имеют эти значения':'Ресурсы уже имеют эти значения');
      const reviewTitle=allCoins?'Проверить кошелёк':walletOnly?'Проверить остаток золота':'Проверить ресурсы';
      const displayValue=walletOnly?SkazPlayPresentation.coinCount:String;
      const columnLabels={current:'Сейчас',next:'Будет'};
      const cell=(id,column,value)=>`<td role="cell" headers="review-name-${id} review-${column}">${walletOnly?`<span class="wallet-review-label" aria-hidden="true">${columnLabels[column]}</span>`:''}${displayValue(value)}</td>`;
      const rows=differences.map(([id,title])=>`<tr role="row">
        <th id="review-name-${id}" role="rowheader" scope="row">${title}</th>
        ${cell(id,'current',original[id])}${cell(id,'next',values[id])}
      </tr>`).join('');
      const back=()=>form(values,reason,returnView);
      modal(`<h2>${reviewTitle}</h2><p>${esc(before.profile.name)} · ${esc(before.profile.campaign)}</p><div class="resource-review${walletOnly?' wallet-review':''}" ${walletOnly?'data-safe-entry ':''}role="region" aria-label="Сравнение ресурсов" tabindex="0">
        <table role="table">
          <thead role="rowgroup"><tr role="row">
            <th role="columnheader" scope="col">Ресурс</th>
            <th id="review-current" role="columnheader" scope="col">${columnLabels.current}</th>
            <th id="review-next" role="columnheader" scope="col">${columnLabels.next}</th>
          </tr></thead>
          <tbody role="rowgroup">${rows}</tbody>
        </table>
      </div>${allCoins?`<p>В пересчёте на золото ${esc(walletTotal(values))}</p>`:''}${reason?`<p>Причина: ${esc(reason)}</p>`:''}<p>Будет сохранена одна ручная корректировка. Проверь остатки; сервер повторно проверит версию и права.</p><div class="dialog-actions"><button id="resource-confirm" class="primary">Подтвердить</button><button id="resource-back">Исправить</button></div>`,{onCancel:walletOnly?back:null,revealFocusOnResize:true});
      $('#resource-back').onclick=back;
      $('#resource-confirm').onclick=async()=>{
        if(busy)return;if(!current())return changed();busy=true;
        const next={...before};
        if(!healthOnly&&!slotsOnly)next.gold=values.gold;
        if(allCoins)next.coins=extraCoins(values);
        if(!walletOnly&&!slotsOnly){
          next.hp=values.hp;
          next.maxHp=values.maxHp;
        }
        if(!walletOnly&&!healthOnly&&!characterSheet){
          if(!slotsOnly)next.inspiration=values.inspiration;
          next.slots={1:values.slot1,2:values.slot2,3:values.slot3};
        }
        const label=allCoins?'Ручная корректировка кошелька':walletOnly?'Ручная корректировка золота':'Ручная корректировка ресурсов';
        closeModal();try{await commit(next,label+(reason?' · '+reason:''),formDraftKey,{walletOnly});toast(walletOnly?'Кошелёк сохранён':'Ресурсы сохранены');}catch(error){toast(error.message);}finally{busy=false;}
      };
    }
    form();
  }
  function validEditorDraft(value,fields){return value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).length===fields.length&&fields.every(([id,max])=>typeof value[id]==='string'&&value[id].length<=max);}
  // Drafts include the base revision: old text is downloadable, never silently
  // placed over a newer quest/place or another user's current game.
  function validateSectionText(field, message) {
    if (field.value.trim()) return true;
    field.setCustomValidity(message);
    field.addEventListener('input', () => field.setCustomValidity(''), { once: true });
    field.reportValidity();
    return false;
  }

  function entityFormDraft(kind,selected,entityId,readValues,restoreValues,validateValues,variant,fallbackVariant) {
    const target={...activeContext},version=revision,form=$('#'+kind+'-form');
    const savedMessage='Черновик сохранён в этом браузере. На сервер он ещё не отправлен.';
    const note=form.matches?.('.campaign-form')?form.querySelector('.campaign-save-note'):null;
    if(note)note.dataset.savedMessage=savedMessage;
    const keyFor=variant=>draftPrefix('entity-form')+tabId+':'+encodeURIComponent(JSON.stringify({context:target,revision:version,kind,id:selected?.id||'new',...(variant?{variant}:{})}));
    const draftKey=keyFor(variant);
    const show=(text,localSave=false,failed=false)=>{
      const region=$('#'+kind+'-draft-status');
      // Keep errors and recovery notices above the fields. Routine saves
      // belong next to the submit button, outside the typing area.
      const saved=note&&localSave;
      const warning=note&&failed;
      const message=warning?'Черновик не сохранён.':saved?'':text;
      if(region.textContent!==message){
        const update=()=>{
          if(warning)region.dataset.dialogSticky='top';
          else if(note)delete region.dataset.dialogSticky;
          region.textContent=message;
        };
        if(note)SkazUI.updateFormHint(form,update);
        else update();
      }
      const detail=saved||warning?text:'';
      if(note&&note.textContent!==detail)note.textContent=detail;
    };
    const validString=(value,max)=>typeof value==='string'&&value.length<=max;
    const valid=validateValues||((values)=>values&&validString(values.title,200)&&validString(values.description,12000)&&(kind==='quest'
      ? ['active','completed','failed'].includes(values.status)&&Array.isArray(values.steps)&&values.steps.length<=50&&new Set(values.steps.map(s=>s?.id)).size===values.steps.length&&values.steps.every(s=>s&&validString(s.id,80)&&/^[a-zA-Z0-9-]{8,80}$/.test(s.id)&&validString(s.title,500)&&typeof s.done==='boolean')
      : typeof values.visited==='boolean'&&['x','y'].every(k=>validString(values[k],32)&&values[k].trim()!==''&&Number.isFinite(Number(values[k]))&&Number(values[k])>=0&&Number(values[k])<=100)));
    const current=()=>JSON.stringify(activeContext)===JSON.stringify(target)&&revision===version&&$('#'+kind+'-form')===form;
    try {
      const saved=localStorage.getItem(draftKey)??(fallbackVariant?localStorage.getItem(keyFor(fallbackVariant)):null);
      const record=JSON.parse(saved||'null');
      if(record&&record.schemaVersion===1&&record.kind==='entity-form'&&record.entityKind===kind&&record.revision===version&&JSON.stringify(record.context)===JSON.stringify(target)&&record.creating===!selected&&typeof record.entityId==='string'&&/^[a-zA-Z0-9-]{8,80}$/.test(record.entityId)&&(!selected||record.entityId===selected.id)&&valid(record.values)){
        entityId=record.entityId;restoreValues(record.values);show('Восстановлен черновик этой вкладки и версии игры. На сервер он ещё не отправлен.');
      }else if(record)show('Черновик повреждён или относится к другой форме. Он не подставлен.');
    }catch{show('Хранилище черновика недоступно. Скопируй текст перед закрытием.');}
    const save=()=>{
      if(!current())return false;
      try {const values=readValues();if(!valid(values)){show('Ввод пока не сохранён как черновик. Проверь длину полей и значения.',false,true);return false;}
        localStorage.setItem(draftKey,JSON.stringify({schemaVersion:1,kind:'entity-form',entityKind:kind,creating:!selected,entityId,context:target,revision:version,campaignName:state.profile.campaign,characterName:state.profile.name,sessionName:sessionTitle(),savedAt:new Date().toISOString(),values}));
        show(savedMessage,true);
        return true;
      }catch{show('Черновик не сохранён. Скопируй текст перед закрытием или перезагрузкой.',false,true);return false;}
    };
    form.oninput=save;form.onchange=save;
    const discard=()=>{try{localStorage.removeItem(draftKey);}catch{}};
    return {key:draftKey,entityId,save,discard};
  }
  const questStatus = { active: 'В процессе', completed: 'Завершено', failed: 'Не выполнено' };
  async function questList() {
    if (demo || status !== 'ready') return toast('Задания доступны в локальном приложении после сохранения черновика');
    const key = JSON.stringify(activeContext), version = revision;
    const route = typeof routeVersion === 'number' ? routeVersion : 0;
    const dialog = $('#dialog'), wasOpen = dialog.open;
    const content = $('#dialog-content'), initialView = content.firstElementChild;
    try {
      const data = await request('/api/quests');
      if ((typeof routeVersion === 'number' && routeVersion !== route) || dialog.open !== wasOpen || content.firstElementChild !== initialView) return;
      if (key !== JSON.stringify(activeContext) || version !== revision || JSON.stringify(data.context) !== key || data.revision !== version) return toast('Игра изменилась. Обнови страницу и открой задания снова.');
      modal(`<div class="overline">${esc(state.profile.campaign)}</div><h2>Задания кампании</h2><button id="new-quest" class="primary">Новое задание</button><div class="settings-actions">${data.quests.map((q,i) => `<article class="panel"><h3>${esc(q.title)}</h3><p>${questStatus[q.status]} · Этапы: ${q.steps.filter(s => s.done).length}/${q.steps.length}</p><p class="session-text">${esc(q.description)}</p>${q.importedFrom ? '<p>Перенесено из другой игры; исходная сессия сохранена в файле переноса.</p>' : ''}<button data-quest-edit="${i}">Изменить задание</button></article>`).join('') || '<p>Заданий пока нет. Запиши первую зацепку или обещание.</p>'}</div><p>Награды и ресурсы меняются отдельно. Демо-сюжет не включён в этот список.</p>`);
      const open = q => {
        if (key !== JSON.stringify(activeContext) || version !== revision) return toast('Игра изменилась. Открой задания заново.');
        editQuest(q, async () => {
          if ((typeof routeVersion === 'number' && routeVersion !== route) || $('#dialog').open) return;
          await questList();
        });
      };
      $('#new-quest').onclick = () => open(null);
      $$('[data-quest-edit]').forEach(button => button.onclick = () => open(data.quests[Number(button.dataset.questEdit)]));
    } catch (error) { toast(error.message || 'Не удалось загрузить задания'); }
  }
  function editQuest(selected = null, returnToList) {
    if(!can('shared'))return toast('Изменение заданий доступно мастеру или владельцу');
    if (demo || status !== 'ready' || !activeContext) return toast('Сначала сохрани черновик или загрузи актуальные данные');
    const key = JSON.stringify(activeContext), version = revision, campaignId = activeContext.campaignId;
    let questId = selected?.id || crypto.randomUUID();
    let steps = structuredClone(selected?.steps || []);
    modal(`<h2 id="quest-editor-title">${selected ? 'Изменить задание' : 'Новое задание'}</h2><p id="quest-draft-status" class="small" role="status">Черновик остаётся в браузере для этой версии игры. Старые версии доступны в «Несохранённых черновиках».</p><form id="quest-form" data-fit-dialog-viewport data-safe-entry><div class="entity-fields"><label for="quest-title">Название</label><input id="quest-title" maxlength="200" required value="${esc(selected?.title || '')}"><label for="quest-description">Что известно</label><textarea id="quest-description" maxlength="12000" rows="3">${esc(selected?.description || '')}</textarea><label for="quest-status">Статус</label><select id="quest-status">${Object.entries(questStatus).map(([value,label]) => `<option value="${value}" ${value === (selected?.status || 'active') ? 'selected' : ''}>${label}</option>`).join('')}</select><h3>Этапы</h3><div id="quest-steps"></div><button type="button" id="add-quest-step">Добавить этап</button><p>Статус выбираешь ты; отметки этапов не начисляют награды.</p></div><div class="dialog-actions"><button type="submit" class="primary">Сохранить задание</button></div></form>`,{revealFocusOnResize:true});
    const readSteps = () => steps.map((step,i) => ({ id: step.id, title: $('#quest-step-' + i).value, done: $('#quest-done-' + i).checked }));
    const drawSteps = () => {
      $('#quest-steps').innerHTML = steps.map((step,i) => `<fieldset class="quest-step-editor"><legend>Этап ${i+1}</legend><label for="quest-step-${i}">Описание этапа</label><input id="quest-step-${i}" maxlength="500" required value="${esc(step.title)}"><label class="quest-check"><input id="quest-done-${i}" type="checkbox" ${step.done ? 'checked' : ''}>Выполнен</label><button type="button" data-remove-step="${i}">Убрать этап ${i+1}</button></fieldset>`).join('');
      $('#add-quest-step').disabled = steps.length >= 50;
      $$('[data-remove-step]').forEach(button => button.onclick = () => {
        const index = Number(button.dataset.removeStep);
        steps = readSteps();
        steps.splice(index, 1);
        drawSteps();
        draft.save();
        const next = Math.min(index, steps.length - 1);
        $(next < 0 ? '#add-quest-step' : '#quest-step-' + next).focus();
      });
    };
    drawSteps();
    const draft=entityFormDraft('quest',selected,questId,
      ()=>({title:$('#quest-title').value,description:$('#quest-description').value,status:$('#quest-status').value,steps:readSteps()}),
      values=>{$('#quest-title').value=values.title;$('#quest-description').value=values.description;$('#quest-status').value=values.status;steps=structuredClone(values.steps);drawSteps();});
    questId=draft.entityId;
    $('#add-quest-step').onclick = () => { if (steps.length >= 50) return; steps = readSteps(); steps.push({ id: crypto.randomUUID(), title: '', done: false }); drawSteps(); draft.save(); $('#quest-step-' + (steps.length-1)).focus(); };
    const editorView = $('#dialog-content').firstElementChild;
    $('#quest-form').onsubmit = async event => {
      event.preventDefault();
      if (key !== JSON.stringify(activeContext) || version !== revision) return toast('Игра изменилась. Открой задания заново.');
      const title = $('#quest-title');
      if (!validateSectionText(title, 'Введи название задания')) return;
      const steps = readSteps().map(step => ({ ...step, title: step.title.trim() }));
      const blankStep = steps.findIndex(step => !step.title);
      if (blankStep !== -1) {
        validateSectionText($('#quest-step-' + blankStep), 'Введи название этапа');
        return;
      }
      const quest = { title: title.value.trim(), description: $('#quest-description').value, status: $('#quest-status').value, steps };
      try {
        await campaignCommand(selected ? 'quest-update' : 'quest-create', { campaignId, questId, quest }, draft.key);
        if (returnToList && $('#dialog-content').firstElementChild === editorView &&
            key === JSON.stringify(activeContext)) await returnToList();
      }
      catch (error) { toast(error.message); }
    };
  }
  const snapshotKey = () => JSON.stringify({ context: activeContext, revision, ...(resourceGeneration?{resourceGeneration}:{}) });
  async function proposalsData() {
    if (demo || status !== 'ready') throw new Error('Сначала сохрани черновик или подключись к серверу');
    const key = snapshotKey(), data = await request('/api/proposals');
    if (key !== snapshotKey() || JSON.stringify(data.context) !== JSON.stringify(activeContext) || data.revision !== revision) throw new Error('Игра изменилась. Обнови страницу и открой события снова.');
    return data;
  }
  function newProposal() {
    if (demo || status !== 'ready' || !activeContext) return toast('Сначала сохрани черновик или загрузи актуальные данные');
    const key = snapshotKey(), target = { ...activeContext }, proposalId = crypto.randomUUID();
    const draftKey = draftPrefix('proposal-form') + tabId + ':' + encodeURIComponent(JSON.stringify(target));
    modal(`<h2 id="proposal-editor-title">Событие из текста</h2><p>Подготовка распознавания: пока фрагмент и краткую запись вводишь ты. Микрофон и AI не используются. Сначала создаётся предложение, затем ты подтверждаешь запись.</p>${can('shared')?'':'<p>Общий сюжет записывает мастер. Здесь можно подготовить личную заметку своего персонажа.</p>'}<p id="proposal-draft-status" class="small" role="status">Текст формы сохраняется только в этом браузере.</p><form id="proposal-form" data-fit-dialog-viewport data-safe-entry><div class="proposal-fields"><label for="proposal-source">Фрагмент разговора</label><textarea id="proposal-source" required maxlength="4000" rows="4" placeholder="Что рассказал мастер или игрок?"></textarea><label for="proposal-speaker">Кто сказал (необязательно)</label><input id="proposal-speaker" maxlength="120" placeholder="Например, мастер"><label for="proposal-minute">Минута с начала сессии</label><input id="proposal-minute" type="number" min="0" max="1440" step="1" required value="0"><label for="proposal-title">Краткий заголовок события</label><input id="proposal-title" required maxlength="2000"><label for="proposal-target">Куда записать после подтверждения</label><select id="proposal-target"><option value="journal" ${can('shared')?'':'disabled'}>В журнал текущей сессии</option><option value="personal-note" ${can('shared')?'':'selected'}>В личные заметки персонажа</option></select></div><div class="dialog-actions"><button type="submit" class="primary">Создать предложение</button></div></form>`,{revealFocusOnResize:true});
    const fields = ['source', 'speaker', 'minute', 'title', 'target'];
    const showDraftStatus = text => { if ($('#proposal-draft-status').textContent !== text) $('#proposal-draft-status').textContent = text; };
    try {
      const draft = JSON.parse(localStorage.getItem(draftKey) || 'null');
      const limits = { source: 4000, speaker: 120, minute: 12, title: 2000, target: 20 };
      if (draft?.kind === 'proposal-form' && draft.schemaVersion === 1 && fields.every(field => typeof draft.values?.[field] === 'string' && draft.values[field].length <= limits[field]) && ['journal', 'personal-note'].includes(draft.values.target)) {
        for (const field of fields) $('#proposal-' + field).value = draft.values[field];
        showDraftStatus('Восстановлен черновик этой вкладки. На сервер он ещё не отправлен.');
      }
    } catch { showDraftStatus('Хранилище черновика недоступно. Скопируй текст перед закрытием.'); }
    const rememberForm = () => {
      const values = Object.fromEntries(fields.map(field => [field, $('#proposal-' + field).value]));
      try {
        if (!values.source && !values.title && !values.speaker) localStorage.removeItem(draftKey);
        else localStorage.setItem(draftKey, JSON.stringify({ schemaVersion: 1, kind: 'proposal-form', context: target, characterName: state.profile.name, sessionName: sessionTitle(), savedAt: new Date().toISOString(), values }));
        showDraftStatus('Черновик сохранён в этом браузере. На сервер он ещё не отправлен.');
      } catch { showDraftStatus('Черновик не сохранён. Скопируй текст перед закрытием или перезагрузкой.'); }
    };
    $('#proposal-form').oninput = rememberForm;
    $('#proposal-form').onchange = rememberForm;
    $('#proposal-form').onsubmit = async event => {
      event.preventDefault(); if (key !== snapshotKey()) return toast('Игра изменилась. Открой форму заново.');
      const sourceField = $('#proposal-source'), titleField = $('#proposal-title');
      if (!validateSectionText(sourceField, 'Введи текст события') || !validateSectionText(titleField, 'Введи заголовок события')) return;
      const text = sourceField.value.trim(), title = titleField.value.trim(), minutes = Number($('#proposal-minute').value);
      if (!Number.isSafeInteger(minutes) || minutes < 0 || minutes > 1440) return toast('Укажи минуту от 0 до 1440');
      try { await campaignCommand('proposal-create', { ...target, proposalId, source: { kind: 'manual-text', speaker: $('#proposal-speaker').value, text, offsetMs: minutes*60000 }, suggestion: { kind: $('#proposal-target').value, title, text } }, draftKey); }
      catch (error) { toast(error.message); }
    };
  }
  function reviewProposal(item) {
    if (demo || status !== 'ready' || !activeContext || item.status !== 'pending') return toast('Это событие сейчас нельзя изменить');
    const key = snapshotKey();
    modal(`<h2 id="proposal-review-title">Проверить событие</h2><p>Будет добавлена одна запись ${item.suggestion.kind === 'journal' ? 'в журнал текущей сессии' : 'в личные заметки персонажа'}. Хиты, золото и другие ресурсы не изменятся.</p><blockquote class="source session-text">${esc(item.source.text)}</blockquote><p>${esc(item.source.speaker || 'Говорящий не указан')} · ${Math.floor(item.source.offsetMs/60000)} мин. с начала сессии</p><form id="proposal-review" data-fit-dialog-viewport data-safe-entry><label for="review-title">Заголовок</label><input id="review-title" required maxlength="2000" value="${esc(item.suggestion.title)}"><label for="review-text">Текст записи — можно исправить</label><textarea id="review-text" required maxlength="4000" rows="4">${esc(item.suggestion.text)}</textarea><div class="dialog-actions"><button type="submit" class="primary">Подтвердить запись</button><button type="button" id="dismiss-proposal">Пропустить событие</button></div></form>`,{revealFocusOnResize:true});
    const decide = async decision => {
      if (key !== snapshotKey()) return toast('Игра изменилась. Открой событие заново.');
      const content = decision === 'accept' ? { title: $('#review-title').value.trim(), text: $('#review-text').value.trim() } : null;
      if (content && (!content.title || !content.text)) return toast('Заполни заголовок и текст');
      try { await campaignCommand('proposal-decide', { proposalId: item.id, decision, content }); }
      catch (error) { toast(error.message); }
    };
    $('#proposal-review').onsubmit = event => { event.preventDefault(); return decide('accept'); };
    $('#dismiss-proposal').onclick = () => decide('dismiss');
  }
  async function questsData() {
    if (demo || status !== 'ready') throw new Error('Сначала сохрани черновик или подключись к серверу');
    const key = snapshotKey();
    const data = await request('/api/quests');
    if (key !== snapshotKey() || JSON.stringify(data.context) !== JSON.stringify(activeContext) || data.revision !== revision) throw new Error('Игра изменилась. Обнови страницу и открой задания снова.');
    return data;
  }
  async function setQuestStep(selected, stepId, done, expectedKey) {
    if (expectedKey !== snapshotKey()) throw new Error('Игра изменилась. Открой задания заново.');
    if (!selected.steps.some(step => step.id === stepId) || typeof done !== 'boolean') throw new Error('Этап не найден');
    const { title, description, status, steps } = selected;
    return campaignCommand('quest-update', { campaignId: activeContext.campaignId, questId: selected.id,
      quest: { title, description, status, steps: steps.map(step => ({ ...step, done: step.id === stepId ? done : step.done })) } });
  }
  async function placesData() {
    if (demo || status !== 'ready') throw new Error('Сначала сохрани черновик или подключись к серверу');
    const key = snapshotKey();
    const data = await request('/api/places');
    if (key !== snapshotKey() || JSON.stringify(data.context) !== JSON.stringify(activeContext) || data.revision !== revision) throw new Error('Игра изменилась. Обнови страницу и открой карту снова.');
    return data;
  }
  function editPlace(selected = null) {
    if(!can('shared'))return toast('Изменение карты доступно мастеру или владельцу');
    if (demo || status !== 'ready' || !activeContext) return toast('Сначала сохрани черновик или загрузи актуальные данные');
    const key = snapshotKey(), campaignId = activeContext.campaignId; let placeId = selected?.id || crypto.randomUUID();
    modal(`<h2>${selected ? 'Изменить место' : 'Новое место'}</h2><p id="place-draft-status" class="small" role="status">Черновик остаётся в браузере для этой версии игры. Старые версии доступны в «Несохранённых черновиках».</p><form id="place-form"><div class="entity-fields"><label for="place-title">Название</label><input id="place-title" maxlength="200" required value="${esc(selected?.title || '')}"><label for="place-description">Что мы знаем</label><textarea id="place-description" rows="3" maxlength="12000">${esc(selected?.description || '')}</textarea><label class="quest-check"><input type="checkbox" id="place-visited" ${selected?.visited ? 'checked' : ''}>Мы здесь побывали</label><p id="position-help">Коснись схемы, чтобы поставить отметку. Ползунки позволяют уточнить положение.</p><div id="place-position" class="place-position" aria-hidden="true"><span id="place-preview" data-ui-icon="pin"></span></div><label for="place-x">Запад — восток</label><input id="place-x" type="range" min="0" max="100" step="0.1" value="${selected?.x ?? 50}"><label for="place-y">Север — юг</label><input id="place-y" type="range" min="0" max="100" step="0.1" value="${selected?.y ?? 50}"></div><div class="dialog-actions"><button type="submit" class="primary">Сохранить место</button></div></form>`);
    const preview = () => { $('#place-preview').style.left = $('#place-x').value + '%'; $('#place-preview').style.top = $('#place-y').value + '%'; };
    $('#place-x').oninput = preview; $('#place-y').oninput = preview;
    const draft=entityFormDraft('place',selected,placeId,
      ()=>({title:$('#place-title').value,description:$('#place-description').value,x:$('#place-x').value,y:$('#place-y').value,visited:Boolean($('#place-visited').checked)}),
      values=>{for(const field of ['title','description','x','y'])$('#place-'+field).value=values[field];$('#place-visited').checked=values.visited;});
    placeId=draft.entityId;
    $('#place-position').onclick = event => {
      const box = event.currentTarget.getBoundingClientRect();
      $('#place-x').value = Math.max(0,Math.min(100,100*(event.clientX-box.left)/box.width)).toFixed(1);
      $('#place-y').value = Math.max(0,Math.min(100,100*(event.clientY-box.top)/box.height)).toFixed(1); preview(); draft.save();
    };
    preview();
    $('#place-form').onsubmit = async event => {
      event.preventDefault();
      if (key !== snapshotKey()) return toast('Игра изменилась. Открой место заново.');
      const title = $('#place-title');
      if (!validateSectionText(title, 'Введи название места')) return;
      const place = { title: title.value.trim(), description: $('#place-description').value, x: Number($('#place-x').value), y: Number($('#place-y').value), visited: $('#place-visited').checked };
      try { await campaignCommand(selected ? 'place-update' : 'place-create', { campaignId, placeId, place }, draft.key); }
      catch (error) { toast(error.message); }
    };
  }
  async function sessionReviewData(id) {
    if (demo || status !== 'ready' || !activeContext) throw new Error('Сначала сохрани черновик или подключись к серверу');
    const key = snapshotKey(), data = await request('/api/sessions/' + encodeURIComponent(id) + '/review');
    if (key !== snapshotKey() || data.revision !== revision || JSON.stringify(data.context) !== JSON.stringify(activeContext)) throw new Error('Игра изменилась. Открой архив заново.');
    return data;
  }
  function currentSession() {
    return { name: sessionInfo?.name ?? '', number: sessionInfo?.number ?? null };
  }
  function sessionTitle() { return sessionInfo?.name || (demo ? 'Демонстрационная сессия' : Number.isSafeInteger(sessionInfo?.number)&&sessionInfo.number>0?'Сессия '+sessionInfo.number:sessionInfo?.playedOn?'Сессия · '+sessionInfo.playedOn:'Текущая сессия'); }
  async function sessions(returnToSession=null) {
    if (demo || status !== 'ready' || !activeContext) return explainPicker('session-settings');
    const key = contextKey(), route = typeof routeVersion === 'number' ? routeVersion : 0;
    const dialog = document.getElementById('dialog'), content = document.getElementById('dialog-content');
    modal('<h2>Сессии кампании</h2><p role="status">Загружаем журнал…</p>');
    const loading = content.firstElementChild;
    const current = () => {
      if (!dialog.open || content.firstElementChild !== loading) return false;
      if (key === contextKey() && (typeof routeVersion !== 'number' || routeVersion === route)) return true;
      closeModal();
      return false;
    };
    try {
      const { sessions: list } = await request('/api/campaigns/' + activeContext.campaignId + '/sessions');
      if (!current()) return;
      const keepCloseFocus=document.activeElement?.matches?.('.dialog-close');
      const latestFirst=list.slice().reverse();
      modal(`<section data-fit-dialog-viewport>
        <div class="overline">${esc(state.profile.campaign)}</div><h2 id="session-list-title">Сессии кампании</h2>
        <div class="settings-actions">${latestFirst.map((item,index)=>`<section class="panel">
          <h3>${esc(item.name || 'Сессия '+(list.length-index))}</h3>
          <p>${esc(item.playedOn || 'Дата не указана')} · ${item.archived ? 'Архив' : 'Текущая'}</p>
          <button type="button" data-session-view="${index}">Журнал и события</button>
        </section>`).join('')}<button type="button" id="new-session" class="primary">Начать следующую сессию</button></div>
      </section>`,{retainView:keepCloseFocus,revealFocusOnResize:true});
      const sessionButtons=$$('[data-session-view]');
      latestFirst.forEach(({id},index)=>{
        const button=sessionButtons[index];
        button.onclick=()=>SkazArchive.open(id,()=>sessions(id));
        if(returnToSession===id&&!keepCloseFocus){
          button.focus();
          revealWorkspaceDialogControl({resized:true});
        }
      });
      $('#new-session').onclick = () => {
        modal(`<h2 id="session-start-title">Следующая сессия</h2>
          <p><strong>Проверь ожидающие события.</strong> После перехода их нельзя подтвердить.</p>
          <p>Новый журнал будет пустым для всей кампании. Нынешний журнал с предложениями и решениями останется в архиве только для чтения.</p>
          <p>Выбранные герои, ресурсы, карта, задания и личные заметки сохранятся. Отдыха не будет.</p>
          <form id="new-session-form" data-fit-dialog-viewport data-safe-entry><label for="session-name">Название</label><input id="session-name" maxlength="120" required><label for="session-date">Дата игры</label><input id="session-date" type="date" required><div class="dialog-actions"><button type="submit" class="primary">Завершить текущую и начать</button></div></form>`,{revealFocusOnResize:true});
        $('#new-session-form').onsubmit = async event => {
          event.preventDefault();
          const name = $('#session-name').value.trim(), playedOn = $('#session-date').value;
          if (!name || !playedOn) return toast('Укажи название и дату');
          const formView = content.firstElementChild;
          const submittedRoute = typeof routeVersion === 'number' ? routeVersion : 0;
          try {
            const result = await campaignCommand('session', { session: { name, playedOn } });
            if (typeof SkazPlay === 'undefined' || dialog.open || content.firstElementChild !== formView ||
                (typeof routeVersion === 'number' && routeVersion !== submittedRoute) ||
                contextKey() !== JSON.stringify(result.context)) return;
            modal('<section data-fit-dialog-viewport><h2 id="session-started-title">Сессия началась</h2><p>В других окнах скопируй правки и закрой формы. В меню СКАЗ проверь обновления и выбери «Обновить игру».</p><p>Перейти к подготовленным заклинаниям и расходникам?</p><div class="dialog-actions session-start-actions"><button type="button" data-play-mode="play">Перейти в игру</button><button type="button" data-play-mode="prepare">Остаться в подготовке</button></div></section>',{revealFocusOnResize:true});
          } catch (error) { toast(error.message); }
        };
      };
    } catch {
      if (!current()) return;
      const keepCloseFocus=document.activeElement?.matches?.('.dialog-close');
      modal('<section data-fit-dialog-viewport><h2 id="session-list-error-title">Сессии кампании</h2><p role="alert">Не удалось загрузить сессии. Проверь соединение.</p><button type="button" id="retry-session-list">Повторить</button></section>',{retainView:keepCloseFocus,revealFocusOnResize:true});
      $('#retry-session-list').onclick = ()=>sessions(returnToSession);
    }
  }
  function settings(returnFocus=null) {
    const activeFormat=activeTransferVersion();
    modal(`<section id="data-settings-view" data-fit-dialog-viewport><div class="overline">СКАЗ · ${privateServer?'ЗАКРЫТЫЙ СЕРВЕР':'ЛОКАЛЬНАЯ ВЕРСИЯ'} 0.2</div><h2 id="data-settings-title">Данные приключения</h2><label><input type="checkbox" id="show-examples" ${showExamples()?'checked':''}> Показывать примеры</label><p>Примеры явно отмечены. Их действия могут менять ресурсы выбранного персонажа.</p><fieldset><legend>Тема оформления</legend><div class="themes"><button data-theme-choice="polar" aria-pressed="${state.theme==='polar'}">Полярис</button><button data-theme-choice="coal" aria-pressed="${state.theme==='coal'}">Уголь</button><button data-theme-choice="atlas" aria-pressed="${state.theme==='atlas'}">Атлас</button></div></fieldset><p>${demo ? 'Этот HTML-файл работает в демонстрационном режиме. Для сохранения в базе открой локальное приложение.' : privateServer?(permissions?'Прогресс хранится на сервере. Доступ ограничен твоими назначениями. Общие записи меняет мастер или владелец.':'Прогресс хранится на сервере. Вход общий для приглашённых: выбранная игра и изменения общие для подключённых устройств. Тема выбирается отдельно в браузере.'):'Прогресс хранится в SQLite на этом компьютере. Тема выбирается отдельно для каждого браузера.'}</p><div class="settings-actions"><button id="export-state">Скачать прогресс без инвентаря (v1)</button>${!demo ? '<button id="export-active" class="primary">Скачать активную игру '+(multiclassHistory?'с уровнями классов':'(v'+activeFormat+')')+'</button>' : ''}<label class="file-label">Импортировать JSON v1–v${transferVersionLimit()}<input id="import-state" type="file" accept=".json,application/json"></label><button id="import-old">Перенести данные раннего прототипа</button>${!demo ? '<button id="change-history">История сохранений</button><button id="saved-drafts">Несохранённые черновики</button>' : ''}</div><p>${activeFormat>=16?'v16 сохраняет остатки монет по номиналам. ':''}${activeFormat>=15?'v15 сохраняет ручные отклонения и согласования. ':''}${activeFormat>=14?'v14 сохраняет ручные состояния и истощение. ':''}${activeFormat>=13?'v13 также сохраняет происхождение повышения уровня. ':''}v12 также переносит ожидающие проверки концентрации и спасброски от смерти. v11 переносит временные хиты. v10 переносит заклинательную характеристику и ручные СЛ/атаку. v9 также переносит свой класс, уровень и ручные счётчики. v8 переносит ручные характеристики. v7 переносит остатки зарядов, предложения событий, активного персонажа, текущую сессию, задания, места кампании, инвентарь и заклинания с источниками в новую кампанию. Другие персонажи, архивы сессий и история не входят. v2–v6 не содержат текущих зарядов. v2–v5 не содержат предложений событий. v2–v4 не содержат собственных мест кампании. v2/v3 не содержат сохранённых заданий; в v2 также нет списка заклинаний. v1 заменяет текущий прогресс без инвентаря, списка заклинаний и сохранённых заданий. Обычная игра занимает до 512 КиБ, пакет игры с классами — до 8 МиБ. Для полной копии нужна резервная копия SQLite.</p><p>Новый персонаж начинает с шаблона барда 5 уровня. В «Своём классе» можно вручную задать другой класс, уровень и счётчики. В магии доступны 8 демонстрационных заклинаний. События из текста вводятся и подтверждаются вручную. Распознавание речи не подключено.</p><button class="text-button" id="reset-workspace">Начать демо заново</button></section>`,{revealFocusOnResize:true});
    const settingsView=$('#data-settings-view');
    if(typeof SkazGameArtTransferShell!=='undefined'&&personalTransferScope()){const host=document.createElement('section');settingsView.append(host);SkazGameArtTransferShell.mount(host);}
    $('#export-state').onclick = exportState;
    if(typeof SkazArt!=='undefined'){
      const box=document.createElement('section');box.className='panel';
      box.innerHTML='<h3>Кэш иллюстраций</h3><p>Просмотренные миниатюры доступны при обрыве связи в уже открытой игре. До 2 МиБ и 128 файлов. Полная загрузка приложения без сети пока не поддерживается. Крупные карточки и данные игры сюда не входят.</p><p role="status">Проверяем хранилище…</p><button type="button">Очистить кэш иллюстраций</button>';
      settingsView.append(box);
      const label=box.querySelector('[role="status"]'),button=box.querySelector('button');
      const show=async()=>{const stats=await SkazArt.cacheStats();if(box.isConnected){label.textContent=stats?`${stats.files} файлов · ${Math.ceil(stats.bytes/1024)} КиБ из ${stats.limit/1024} КиБ`:'Кэш недоступен в этом браузере; иллюстрации загружаются по сети.';button.disabled=!stats;}};
      button.onclick=async()=>{button.disabled=true;const cleared=await SkazArt.clearCache();if(box.isConnected){await show();if(!cleared)label.textContent='Не удалось очистить хранилище браузера.';}};void show();
    }
    if (!demo) $('#export-active').onclick = exportActive;
    if ($('#saved-drafts')) $('#saved-drafts').onclick = () => {
      const drafts = [];
      let currentCommand=null;
      try {
        for (let i = 0; i < localStorage.length; i++) {
          const key = localStorage.key(i);
          const resourcePrefix='skaz-resource-v1:'+(typeof SkazAccount!=='undefined'?SkazAccount.userId||'local':'local')+':';
          if(key.startsWith(resourcePrefix)){
            try{const value=JSON.parse(localStorage.getItem(key));if(value?.schemaVersion===1&&Array.isArray(value.commands)&&value.commands.length)drafts.push({...value,kind:'resource-queue',label:(key.includes(':archive:')?'Архив очереди':'Очередь ресурсов')+' · '+(value.baseline?.state?.profile?.name||'')+' · '+value.commands.length+' действий'});}catch{}
          }
          if (key.startsWith(draftPrefix('proposal-form'))) {
            try { const value = JSON.parse(localStorage.getItem(key)); if (value?.kind === 'proposal-form' && typeof value.values?.source === 'string') drafts.push(value); } catch {}
          }
          if (key.startsWith(draftPrefix('entity-form'))) {
            try { const value=JSON.parse(localStorage.getItem(key));if(value?.kind==='entity-form'&&(['quest','place'].includes(value.entityKind)&&typeof value.values?.title==='string'||['sheet','stats','resource'].includes(value.entityKind)&&value.values&&typeof value.values==='object'&&!Array.isArray(value.values)))drafts.push(value); } catch {}
          }
          if (key.startsWith(draftPrefix('pending'))) {
            try {
              const raw=localStorage.getItem(key);
              const value=matchesRejectedCommand(key,raw)?pending:JSON.parse(raw);
              if(value?.state||value?.operation){
                if(key===pendingKey)currentCommand=value;
                drafts.push(value);
              }
            } catch {}
          }
        }
      } catch { toast('Хранилище браузера недоступно'); return; }
      modal(`<section id="saved-drafts-view" data-fit-dialog-viewport data-close-on-route-change><h2 id="saved-drafts-title">Несохранённые черновики</h2><button type="button" id="drafts-back">К настройкам</button><p>Здесь остаются черновики закрытых вкладок. Ввод события, задания, места, класса, характеристик или ресурсов можно скачать для чтения и копирования; это ещё не запись сервера и не файл импорта игры. Прогресс можно скачать и восстановить импортом. Копии команд создания и переключения — только для сохранности; повтор доступен в исходной вкладке.</p>${drafts.map((draft, i) => `<div class="list-row">
        <strong id="draft-label-${i}">${drafts.length>1?'№ '+(i+1)+' · ':''}${esc((draft.kind === 'entity-form' ? entityDraftLabel(draft) : draft.kind === 'proposal-form' ? 'Текст события · ' + (draft.characterName || '') + ' · ' + (draft.sessionName || '') : draft.label) || (draft.operation?.startsWith('proposal-') ? 'Решение по событию' : draft.operation?.startsWith('place-') ? 'Сохранение места' : draft.operation?.startsWith('quest-') ? 'Сохранение задания' : draft.operation === 'spell-set' ? 'Изменение списка заклинаний' : draft.operation === 'import-active' ? 'Импорт игры в новую кампанию' : draft.operation === 'inventory-charges' ? 'Изменение зарядов' : draft.operation === 'inventory-remove' ? 'Списание предмета' : draft.operation === 'inventory-undo' ? 'Отмена операции инвентаря' : draft.operation === 'inventory-add' ? 'Добавление предмета' : draft.operation === 'session' ? 'Начало сессии' : draft.operation === 'select' ? 'Переключение кампании' : 'Создание кампании'))}${drafts.length>1&&draft===currentCommand?' · Эта вкладка':''}</strong>
        <button id="draft-download-${i}" data-draft-index="${i}" aria-labelledby="draft-download-${i} draft-label-${i}">Скачать</button>
      </div>`).join('') || '<p>Несохранённых черновиков нет.</p>'}</section>`,{revealFocusOnResize:true});
      $('#drafts-back').onclick=()=>settings('#saved-drafts');
      $$('[data-draft-index]').forEach(button => button.onclick = () => downloadDraft(drafts[Number(button.dataset.draftIndex)]));
    };
    if(returnFocus){
      $(returnFocus).focus({preventScroll:true});
      revealWorkspaceDialogControl({resized:true});
    }
    const dialog=document.getElementById('dialog'), content=document.getElementById('dialog-content');
    const openedSettings=content.firstElementChild;
    let importSelection=0;
    $('#import-state').onchange = async event => {
      const input=event.target, file=input.files[0];
      if(!file)return;
      input.value='';
      const selection=++importSelection, game=snapshotKey();
      const stillReading=()=>dialog.open&&content.firstElementChild===openedSettings&&selection===importSelection;
      try {
        if (file.size > 8 * 1024 * 1024) throw new Error('Максимальный размер пакета — 8 МиБ');
        const text=await file.text();
        if(!stillReading())return;
        if(game!==snapshotKey())return toast('Игра изменилась. Выбери файл заново.');
        const imported=JSON.parse(text);
        if(file.size>512*1024&&!isMulticlassTransfer(imported))throw new Error('Обычная игра должна занимать не больше 512 КиБ');
        previewImport(imported,()=>settings('#import-state'));
      } catch (error) {
        if(stillReading())toast(error.message || 'Не удалось прочитать файл');
      }
    };
    $('#import-old').onclick = () => {
      try {
        const previous = JSON.parse(localStorage.getItem('skaz-v1') || 'null');
        if (!previous) return toast('В этом браузере нет сохранения раннего прототипа');
        previewImport({ app: 'skaz', schemaVersion: 1, state: clean({ ...initial, ...previous }) },()=>settings('#import-old'));
      } catch { toast('Не удалось прочитать старое сохранение'); }
    };
    if ($('#change-history')) $('#change-history').onclick = async () => {
      try {await showResourceHistory();} catch(error) {toast(error.message);}
    };
    $('#reset-workspace').onclick = () => {
      if(characterStats||characterSheet)return toast('Сначала верни значения шаблона в редакторах класса и характеристик. Полную копию листа скачай в v9.');
      modal('<h2>Начать демо заново?</h2><p>Текущий прогресс будет заменён исходным примером. Сначала можно скачать копию. Сброс сохраняется в истории.</p><div class="dialog-actions"><button id="backup-first">Скачать копию</button><button id="confirm-reset" class="primary">Сбросить</button></div>');
      $('#backup-first').onclick = exportState;
      $('#confirm-reset').onclick = () => { closeModal(); change('Демонстрация начата заново', () => { state = { ...structuredClone(initial), theme: state.theme }; }); };
    };
  }
  const importPreviewBack='<button type="button" id="import-preview-back">К настройкам</button>';
  function previewImport(data,returnTo) {
    if(isMulticlassTransfer(data)){
      if(data.game?.app!=='skaz-active'||![16,17].includes(data.game.schemaVersion)||!Array.isArray(data.classGraph?.classes)||
       !data.classGraph.classes.length)throw new Error('Неверный пакет активной игры с классами');
      if(transferVersionLimit()<16)throw new Error('Импорт мультикласса требует формата хранения v15.');
      return previewActive(data.game,returnTo,data);
    }
    if (data?.app === 'skaz-active' && data.schemaVersion >= 15 && transferVersionLimit() === 14) {
      return toast('Импорт этой версии станет доступен после обновления формата профилей.');
    }
    if (data?.app === 'skaz-active' && [2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17].includes(data.schemaVersion)) return previewActive(data,returnTo);
    if(data?.state&&Object.hasOwn(data.state,'coins'))throw new Error('Остатки монет требуют активную игру v16');
    if (data?.app !== 'skaz' || data.schemaVersion !== 1 || !data.state?.profile || typeof data.state.profile.name !== 'string') throw new Error('Это не файл сохранения СКАЗ версии 1');
    const game=snapshotKey();
    modal(`<section class="active-import-preview" data-fit-dialog-viewport><div class="overline">ВОССТАНОВЛЕНИЕ ПРОГРЕССА</div><h2 id="active-import-preview-title">${esc(data.state.profile.name)}</h2><p>Файл заменит данные активной кампании «${esc(state.profile.campaign)}»: персонажа, журнал, этапы заданий и заметки карты. Тема останется прежней. Сервер проверит данные перед записью.</p><div class="dialog-actions"><button id="import-backup-first">Скачать текущие</button><button class="primary" id="confirm-import">Восстановить</button>${importPreviewBack}</div></section>`,{revealFocusOnResize:true});
    $('#import-preview-back').onclick=returnTo;
    $('#import-backup-first').onclick = exportState;
    $('#confirm-import').onclick = () => {
      if (demo) return toast('Восстановление доступно в локальном приложении с сервером');
      if(game!==snapshotKey())return toast('Игра изменилась. Выбери файл заново.');
      closeModal(); change('Прогресс восстановлен', () => { state = { ...data.state, theme: state.theme }; });
    };
  }
  document.addEventListener('click', async event => {
    if(typeof SkazCharacterSheet!=='undefined'&&SkazCharacterSheet.suppressTrackerClick?.(event))return;
    const id = event.target.closest('button')?.id;
    if((id==='play-review-sheet'||id==='inventory-review-sheet')&&sheetSaveStatus()==='rejected'){
      reviewCurrentData();
      return;
    }
    if(id==='play-selection-menu'||id==='inventory-selection-menu'){
      if(selectionStatus()==='pending'||sheetSaveStatus()==='pending')openSaveMenu();
      return;
    }
    if(id==='quick-breath-weapon'||id==='quick-dragon-fear'){
      const button=event.target.closest('button');
      if(button.disabled)return;
      const counter=SkazProfileRules.dragonbornBreathCounter(characterSheet);
      if(!counter||snapshotKey()!==button.dataset.snapshot)return toast('Игра изменилась. Выбери действие заново.');
      if(id==='quick-dragon-fear'&&!classFeats.some(feat=>feat.catalogId===SkazProfileRules.dragonbornBreathRule.featId))return;
      if(counter.current===0)return toast('Оружие дыхания израсходовано. Остаток можно поправить вручную.');
      try{
        const name=id==='quick-dragon-fear'?'Драконий страх':'Оружие дыхания';
        resourceAction({kind:'counter',counterId:counter.id},-1,name);
      }catch(error){toast(error.message);}
      return;
    }
    if(event.target.closest('button')?.dataset?.counterId){const button=event.target.closest('button');if(button.disabled)return;try{if(button.dataset.sheetContext!==snapshotKey())throw new Error('Игра или права изменились. Открой ресурс заново');if(resourceQueue&&!demo){const counter=characterSheet?.counters.find(c=>c.id===button.dataset.counterId),delta=Number(button.dataset.counterDelta);if(!counter||![-1,1].includes(delta)||counter.current+delta<0||counter.current+delta>counter.max)return;resourceAction({kind:'counter',counterId:counter.id},delta,counter.name);}else await changeCounter(button.dataset.counterId,Number(button.dataset.counterDelta),button.dataset.sheetContext);}catch(error){toast(error.message);}}
    if (id === 'open-quests') questList();
    if (id === 'open-spellbook') spellbook();
    if (['open-inventory','nav-inventory','catalog-inventory-open'].includes(id)) {if(typeof go==='function' && location.protocol!=='file:'){closeModal();if(!event.target.closest('button')?.dataset?.page)go('inventory');}else inventory();}
    if (id === 'edit-sheet') SkazCharacterSheet.edit({section:'class'});
    if (id === 'edit-sheet-resources') SkazCharacterSheet.edit({section:'counters',focusReturn:event.target.closest('button')});
    if (id === 'bind-sheet-magic') editSlotBinding(event.target.closest('button'));
    if (id === 'edit-sheet-magic') {if(characterSheet)SkazCharacterSheet.edit({section:'magic',focusReturn:event.target.closest('button')});else editResources('slots');}
    if (id === 'edit-hero-health') editResources('health');
    if (id === 'edit-stats') editStats();
    if (id === 'edit-resources') editResources();
    if (id === 'workspace-wallet'&&walletOpensInventory()){go('inventory',null,{focusDestination:'inventory-wallet'});return;}
    if (id === 'workspace-wallet'||id==='inventory-wallet') {
      event.target.closest('button').focus({preventScroll:true});
      if(document.body?.dataset?.coinWallet==='enabled')openWallet();
      else editResources(true);
    }
    if (id === 'session-settings') sessions();
    if (id === 'campaign-settings') campaigns();
    if(id==='sync-history-chip'||id==='play-history'||id==='play-health-history')try{await showResourceHistory();}catch(error){toast(error.message);}
    if (id === 'data-settings') settings();
    if(id==='resource-send')await flushResources();
    if(id==='resource-review')await openResourceReview();
    if(id==='resource-download'&&resourceQueue)download(resourceQueue.data,'skaz-resource-queue.json');
    const reconnect=id==='sync-retry'&&!pending&&loaded&&status==='error';
    if(id==='sync-retry'&&!reconnect){
      if(status==='saving')return;
      const dismissOnSuccess=selectionStatus()||sheetSaveStatus();
      // Keep the shared sheet retry in place too, without changing how its menu closes.
      const retryCommand=dismissOnSuccess||pending?.operation==='character-biography'?pending:null;
      if(retryCommand)retryingMenuCommand=retryCommand;
      try{
        if(dismissOnSuccess)await runMenuRequest(sendPending);
        else if(pending)await sendPending();
        else await load();
      }catch{}
      finally{if(retryCommand&&retryingMenuCommand===retryCommand)retryingMenuCommand=null;}
      return;
    }
    if(id==='sync-check')await checkRemote();
    if(reconnect||(id==='sync-refresh'&&status==='stale')){
      if(document.getElementById('dialog')?.open)return toast('Открытая форма не сохранена. Скопируй нужный текст и закрой её перед обновлением игры.');
      await runMenuRequest(()=>load({refresh:true}));
    }
    if (id === 'sync-draft' && pending) downloadDraft(pending);
    if (id === 'sync-current') reviewCurrentData();
  });
  window.addEventListener('beforeunload', event => { if (status === 'saving') { event.preventDefault(); event.returnValue = ''; } });
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')void checkRemote();});
  async function membersData(){
    requirePermission('members');const key=contextKey();const value=await request('/api/members');
    if(key!==contextKey()||value.campaignId!==activeContext?.campaignId)throw new Error('Выбрана другая кампания');return value;
  }
  async function changeMembers(command){
    requirePermission('members');const key=contextKey();if(command.campaignId!==activeContext?.campaignId)throw new Error('Выбрана другая кампания');
    const value=await request('/api/members',{method:'POST',headers:{'Content-Type':'application/json','X-Skaz-Client':'local-v1'},body:JSON.stringify(command)});
    if(key!==contextKey()||value.campaignId!==activeContext?.campaignId)throw new Error('Выбрана другая кампания');return value;
  }
  function contextKey(){return JSON.stringify(activeContext);}
  document.addEventListener('change',event=>{if(event.target.id!=='show-examples')return;try{localStorage.setItem('skaz-show-examples',String(event.target.checked));render();}catch{toast('Не удалось сохранить настройку браузера');}});
  window.addEventListener('online',()=>{if(resourceQueue?.length)void flushResources();});
  function isSpellSlotCounter(id,proposedName){
    return spellSlotCounterIds.has(id)||/^(?:ячейки|ячейка)\s+[1-9](?:\s*[-‑]?(?:го|й))?\s+круга$/iu.test((proposedName??characterSheet?.counters.find(c=>c.id===id)?.name??'').trim());
  }
  return { showPendingInventoryAdd, walletOpensInventory, runeShaper:()=>structuredClone(runeShaper),saveRuneShaper,highSorcery:()=>structuredClone(highSorcery),saveHighSorcery,adeptSpells:()=>structuredClone(adeptSpells),saveAdeptSpell,touchedSpells:()=>structuredClone(touchedSpells),saveTouchedSpell,initiateSpells:()=>structuredClone(initiateSpells),saveInitiateSpell,initiateSpellPreview,cartomancer:()=>structuredClone(cartomancer),cartomancerPreview,saveCartomancer,biography:()=>({...characterBiography}), statsFields,saveBiography, shortRestProfile, confirmProfileInitiative, featInitiativeRecoveryAvailable, featShortRestAvailable:()=>featShortRestAvailable, hasBoundFeatCounters:()=>featCounterIds.length>0||Boolean(characterSheet?.dragonbornBreath||runeShaper?.hasInscriptions||highSorcery?.counterIds.length||highSorcery?.needsRest), historyAvailable, revealMenuFocus, resourceWriteInFlight:()=>resourceSending, campaignPeopleAvailable, campaignApi, classCheckBenefits:()=>classCheckBenefits?structuredClone(classCheckBenefits):null,classSaveBenefits:()=>classSaveBenefits?structuredClone(classSaveBenefits):null,classFeats:()=>structuredClone(classFeats),classSkills:()=>classSkills?structuredClone(classSkills):null,unlimitedResources:()=>structuredClone(unlimitedResources),isSpellSlotCounter,isBoundClassCounter:id=>boundClassCounterIds.has(id),featCounterRule:id=>featCounterRules.get(id),canAgreeFeatLimits:()=>featLimitWrites,isProficiencyFeatCounter:id=>proficiencyFeatCounterIds.has(id),spellLearningMode:()=>spellLearning, editCharges, playResourceLists, selectionStatus, sheetSaveStatus, spellSaveState, reviewSpellSave, sheetRefusalMessage:()=>sheetRefusals.get(pending), refreshAfterAdvancement:()=>load({retainPages:advancementPages}), acceptAdvancement, hasMulticlassProfile:()=>multiclassHistory, requiresLevelReview:()=>requiresLevelReview, characterClassLabel:()=>multiclassClassLabel||characterSheet?.className||'', editStats, advancementAvailable, advancementScope, personalTransferScope, reloadAfterArtTransfer, personalArtReadScope, personalArtScope, canBindSlots,slotReviewCount,hasBoundSlotFor,classRestAvailable,wizardRestAvailable,previewClassRest,saveClassRest,spellSources,castPreview,castSpell,pendingResourceIndices,inventoryData,spendInventoryOne,pendingCount,canResource,resourceConflictInContext,resourceReadPending,resourceDelta,resourceGeneration:()=>resourceGeneration,flushResources, showExamples, sheetDraft:(read,restore,variant)=>entityFormDraft('sheet',{id:activeContext.characterId},activeContext.characterId,read,restore,SkazCharacterSheet.validDraft,variant),sheet:()=>structuredClone(characterSheet),saveSheet,startSheetSave,changeCounter,stats:()=>structuredClone(characterStats||baseStats),manualStats:()=>characterStats!==null,membersData, changeMembers, readyToDisplay:()=>demo||loaded, can, profileEditorsAvailable, decorate, access:()=>permissions?{...permissions}:null, commit, paint, settings, sessionReviewData, newCharacter, inventory, updateInventoryResources, addInventory, removeInventory, spellbook, spellbookData, editSpell, setSpell, queuedSpellbook, questList, editQuest, proposalsData, newProposal, reviewProposal, questsData, setQuestStep, placesData, editPlace, snapshotKey, preference, setTheme, currentSession, sessionTitle, sessionDate: () => sessionInfo?.playedOn || '', contextKey: () => JSON.stringify(activeContext), editable: () => can('character'), boot: () => demo ? paint() : load() };
})();
