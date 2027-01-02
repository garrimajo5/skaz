const SkazPlay = (()=>{
 const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 let key='',owner='',serial=0,searchSerial=0,status='idle',book=[],items=[],scrollPositions={},spellScope='combat';
 let castLevels={}, returnFocus=null;
 let bookState='pending', inventoryState='pending';
 const spellScopes=[
  ['combat','В бою'],['action','Действие'],['bonus','Бонусное'],
  ['reaction','Реакция'],['exploration','Вне боя'],['all','Все']
 ];
 const mode=()=>{try{return sessionStorage.getItem('skaz-play-mode-v1')==='play'?'play':'prepare';}catch{return 'prepare';}};
 function remember(page){if(page!=='play'){returnFocus=null;++serial;++searchSerial;if(status==='loading'||status==='retrying')status='idle';}try{sessionStorage.setItem('skaz-play-mode-v1',page==='play'?'play':'prepare');}catch{}}
 const active=()=>typeof page!=='undefined'&&page==='play';
 const actionFormVisible=(id,form,openedRoute)=>active()&&
  (openedRoute===null||openedRoute===routeVersion)&&document.getElementById('dialog')?.open&&document.getElementById(id)===form;

 // Combat notes track this tab's current game. Hero data stays in the shared store.
 let battleKey='', battle={round:0,summons:[],selected:null};
 const initialTurn={attack:1,action:1,bonus:1,reaction:1};
 const validTurnCount=value=>Number.isSafeInteger(value)&&value>=0&&value<=9999;
 function turnCounts(value){
  return Object.fromEntries(Object.entries(initialTurn).map(([kind,fallback])=>[kind,validTurnCount(value?.[kind])?value[kind]:fallback]));
 }
 let heroResourceScroll=null;
 const heroResourcePanels=()=>[
  document.querySelector?.('#quick-state .quick-resources')||document.getElementById('quick-state'),
  document.querySelector?.('.play-screen .play-resources'),
 ];
 /** @param {unknown} value */
 function validSummonEntry(value){
  if(!value||typeof value!=='object')return false;
  const entry=value,monster=entry.monster;
  return entry.kind==='monster'&&entry.ruleset==='5e-2014'&&typeof entry.id==='string'&&entry.id.length<=200&&
   typeof entry.name?.ru==='string'&&Boolean(entry.name.ru.trim())&&typeof entry.name?.en==='string'&&
   typeof entry.source?.url==='string'&&typeof entry.source?.title==='string'&&
   typeof entry.text==='string'&&Boolean(entry.text.trim())&&entry.text.length<=65536&&
   Array.isArray(entry.links)&&entry.links.every(link=>typeof link==='string')&&
   Number.isInteger(monster?.armorClass)&& Number.isInteger(monster?.hitPoints)&&monster.hitPoints>=1&&monster.hitPoints<=9999&&
   (monster.initialHitPoints===undefined||
    (Number.isSafeInteger(monster.initialHitPoints)&&monster.initialHitPoints>=0&&monster.initialHitPoints<=monster.hitPoints))&&
   monster.speed&&typeof monster.speed==='object'&&Object.values(monster.speed).every(Number.isFinite)&&
   ['str','dex','con','int','wis','cha'].every(key=>Number.isInteger(monster.abilities?.[key]));
 }
 const summonLimit=12;
 function battleState(){
  const context=SkazStorage.contextKey();
  const user=typeof SkazAccount==='undefined'?'local':SkazAccount.userId;
  const key='skaz-play-battle-v1:'+JSON.stringify([user,context]);
  if(key===battleKey)return battle;
  battleKey=key;
  battle={round:0,summons:[],selected:null};
  heroResourceScroll=null;
  try{
   const saved=JSON.parse(sessionStorage.getItem(key)||'null');
   if(!saved||!Number.isInteger(saved.round)||saved.round<0||saved.round>9999||!Array.isArray(saved.summons)||saved.summons.length>summonLimit)return battle;
   const summons=saved.summons.filter(summon=>summon&&typeof summon.id==='string'&&typeof summon.name==='string'&&summon.name.trim()&&summon.name.length<=80&&
    Number.isInteger(summon.hp)&&summon.hp>=0&&summon.hp<=9999&&Number.isInteger(summon.maxHp)&&summon.maxHp>=1&&summon.maxHp<=9999);
   for(const summon of summons)if(!validSummonEntry(summon.entry))delete summon.entry;
   battle={round:saved.round,summons,selected:summons.some(s=>s.id===saved.selected)?saved.selected:null};
   if(Array.isArray(saved.turns)){
    const turns=saved.turns.filter(turn=>turn&&(turn.id===null||summons.some(s=>s.id===turn.id)));
    if(turns.length)battle.turns=turns.slice(0,summons.length+1).map(turn=>({
     id:turn.id,remaining:turnCounts(turn.remaining),maximum:turnCounts(turn.maximum),
    }));
   }
  }catch{}
  return battle;
 }
 function saveBattle(){
  try{sessionStorage.setItem(battleKey,JSON.stringify(battle));}catch{}
 }
 function activeSummon(){
  const current=battleState();
  return current.summons.find(s=>s.id===current.selected)||null;
 }
 // Ordinals describe the current list only. Never save them in a name or use them as IDs.
 function summonNumber(current,summon){
  return current.summons.length>1?current.summons.indexOf(summon)+1:0;
 }
 function summonDetails(current,summon){
  const number=summonNumber(current,summon);
  return (number?'№'+number+' · ':'')+'«'+summon.name+'» · хиты '+summon.hp+'/'+summon.maxHp;
 }
 function captureResourceScroll(){
  if(activeSummon()&&page==='play')return null;
  const panels=heroResourcePanels();
  const positions=panels.map(panel=>({
   top:panel?.scrollTop||0,left:panel?.scrollLeft||0,
   width:panel?.clientWidth,height:panel?.clientHeight,
  }));
  const active=positions.findIndex(({top,left})=>top||left);
  const panel=panels[active];
  let resourceKey;
  if(panel?.getBoundingClientRect){
   const horizontal=Boolean(positions[active].left);
   const frame=panel.getBoundingClientRect();
   const start=horizontal?frame.left:frame.top;
   const end=horizontal?frame.right:frame.bottom;
   const first=[...panel.querySelectorAll('[data-resource-key]')].find(group=>{
    const box=group.getBoundingClientRect();
    return horizontal?box.right>start&&box.left<end:box.bottom>start&&box.top<end;
   });
   resourceKey=first?.dataset.resourceKey;
  }
  return {scope:battleKey,positions,active,resourceKey};
 }
 function restoreResourceScroll(position){
  if(!position||(activeSummon()&&page==='play')||position.scope!==battleKey)return;
  const panels=heroResourcePanels();
  const previous=position.positions[position.active],panel=panels[position.active];
  // Pixel offsets belong to the original layout. A narrow dock can scroll on a different axis.
  if(position.resourceKey&&(panel?.clientWidth!==previous.width||panel?.clientHeight!==previous.height)){
   for(const target of panels){
    if(!target?.clientWidth||!target.clientHeight)continue;
    const horizontal=target.scrollWidth>target.clientWidth;
    if(!horizontal&&target.scrollHeight<=target.clientHeight)continue;
    const group=[...target.querySelectorAll('[data-resource-key]')].find(node=>node.dataset.resourceKey===position.resourceKey);
    if(!group)continue;
    const frame=target.getBoundingClientRect(),box=group.getBoundingClientRect();
    if(horizontal)target.scrollLeft+=box.left-frame.left-target.clientLeft;
    else target.scrollTop+=box.top-frame.top-target.clientTop;
    return;
   }
  }
  panels.forEach((target,index)=>{
   if(!target)return;
   target.scrollTop=position.positions[index].top;
   target.scrollLeft=position.positions[index].left;
  });
 }
 function selectSummon(id,focusId='play-summons',focusDestination=null){
  const current=battleState();
  if(id!==null&&!current.summons.some(s=>s.id===id))return;
  const returning=id===null&&current.selected!==null;
  if(id!==null&&current.selected===null&&active()){
   heroResourceScroll=captureResourceScroll();
  }
  if(current.selected!==id&&typeof routeVersion==='number')routeVersion++;
  current.selected=id;
  saveBattle();
  closeModal();
  if(active())render();else go('play',null,{focusDestination});
  const control=focusId?document.getElementById(focusId):null;
  if(control){
   control.focus({preventScroll:true});
   // The workspace observer updates scroll padding after the hero dock returns.
   requestAnimationFrame(()=>{
    if(document.activeElement!==control)return;
    if(control.id==='workspace-health'||control.id==='play-summon-stat-block')revealReadingFocus(control);
    else{
     control.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'});
     // After closing the picker, reveal the round controls too if they fit.
     // Arrow taps must keep their screen coordinates across actor switches.
     if(control.id==='play-summons'){
      const tools=control.closest('.play-screen > .play-actor-tools');
      const battle=tools?.parentElement.querySelector('.play-battle-controls');
      if(!battle)return;
      const {top,bottom}=workspaceVerticalBounds(window.visualViewport);
      const shift=Math.floor(battle.getBoundingClientRect().top-top-4);
      if(shift<0&&tools.getBoundingClientRect().bottom-shift<=bottom-4){
       window.scrollBy({top:shift,behavior:'instant'});
      }
     }
    }
   });
  }
  if(returning&&heroResourceScroll){
   restoreResourceScroll(heroResourceScroll);
   heroResourceScroll=null;
  }
 }
 function canSummonEntry(entry){
  return SkazStorage.readyToDisplay?.()!==false&&validSummonEntry(entry)&&battleState().summons.length<summonLimit;
 }
 function returnToCasting(){
  selectSummon(null,null,'play-actions');
 }
 function addSummon({name,hp,maxHp,entry}){
  const current=battleState();
  if(current.summons.length>=summonLimit)return;
  const id=crypto.randomUUID();
  current.summons.push({id,name,hp,maxHp,...(entry?{entry}:{})});
  selectSummon(id,entry?'play-summon-stat-block':'play-summons');
 }
 function addCatalogSummon(entry){
  if(!canSummonEntry(entry))return;
  const snapshot={id:entry.id,ruleset:entry.ruleset,kind:entry.kind,name:entry.name,
   source:entry.source,monster:entry.monster,text:entry.text,links:entry.links};
  const {hitPoints:maxHp,initialHitPoints=maxHp}=snapshot.monster;
  addSummon({name:snapshot.name.ru.slice(0,80).trim(),hp:initialHitPoints,maxHp,entry:snapshot});
 }
 function readSummonStatBlock(){
  const summon=activeSummon(),captured=battleKey;
  if(!summon?.entry)return;
  const valid=()=>active()&&activeSummon()===summon&&battleKey===captured;
  const back=()=>{closeModal();document.getElementById('play-summon-stat-block')?.focus({preventScroll:true});};
  SkazCatalog.readSnapshot(summon.entry,back,valid,'К призыву');
 }
 function cycleSummon(focusId){
  const direction=focusId==='play-actor-next'?1:-1;
  const current=battleState();
  const members=[null,...current.summons.map(s=>s.id)];
  selectSummon(members[(members.indexOf(current.selected)+direction+members.length)%members.length],focusId);
 }
 function revealSummonSources(content,target){
  if(target.id!=='play-summon-bestiary'&&target.id!=='play-summon-new')return;
  const group=target.closest?.('.play-summon-list');
  if(!group)return;
  const viewport=content.getBoundingClientRect();
  const sources=group.getBoundingClientRect();
  const gap=6;
  if(sources.height+2*gap>viewport.height)return;
  // After rotation the old scroll offset can hide the other creation option.
  // Show as much of the selected participant as fits above both buttons.
  const selected=content.querySelector('[data-play-select-summon][aria-pressed="true"]')?.getBoundingClientRect();
  // When the selection is far above the commands, reveal the numbered
  // editor below them rather than unrelated participants.
  if(selected&&sources.bottom-selected.bottom+2*gap>=viewport.height){
   content.scrollTop+=Math.floor(sources.top-viewport.top-gap);
   return;
  }
  const top=Math.max(selected?.top??sources.top,sources.bottom+2*gap-viewport.height);
  const shift=top<viewport.top+gap?Math.floor(top-viewport.top-gap):Math.max(0,Math.ceil(sources.bottom+gap-viewport.bottom));
  if(shift)content.scrollTop+=shift;
 }
 function manageSummons(triggerId='play-summons',mode='manage',returnToDraft=null){
  const current=battleState(),captured=battleKey;
  const openedRoute=typeof routeVersion==='number'?routeVersion:null;
  const activeMember=activeSummon(),selected=mode==='create'?null:activeMember;
  const healthOnly=mode==='health';
  if(healthOnly&&!selected)return;
  const options=[null,...current.summons].map((member,index)=>{
   const pressed=current.selected===(member?.id??null);
   const title=member?summonDetails(current,member):'Герой · '+state.profile.name;
   return '<button type="button" id="play-summon-choice-'+index+'" data-play-select-summon="'+escape(member?.id??'')+'" aria-pressed="'+pressed+'">'+
    (pressed?'<span class="ui-inline-icon" data-ui-icon="saved" aria-hidden="true"></span> ':'')+escape(title)+'</button>';
  }).join('');
  const number=selected?summonNumber(current,selected):0;
  const suffix=number?' · №'+number:'';
  const heading=healthOnly?'Хиты призыва':mode==='create'?'Новый призыв':'Призывы';
  const full=current.summons.length>=summonLimit;
  const limitHint=full?'<p>В этой вкладке можно держать до '+summonLimit+' призывов. Чтобы добавить ещё один, выбери призыв и нажми «Убрать призыв».</p>':'';
  const sources=full||healthOnly?'':(
   (location.protocol==='file:'?'':'<button type="button" class="secondary" id="play-summon-bestiary">Выбрать в бестиарии</button>')+
   (selected?'<button type="button" class="secondary" id="play-summon-new">Добавить вручную</button>':''));
  const actions=healthOnly?'<p>'+escape(summonDetails(current,selected))+'</p>':
   limitHint+(mode==='create'?'':'<div class="play-summon-list" role="group" aria-label="Активный участник">'+options+'</div>')+
   (sources?'<div class="play-summon-list" role="group" aria-label="Добавить призыв">'+sources+'</div>':'');
  const cancelCreation=()=>{
   if(!returnToDraft||!valid())return false;
   returnToDraft();
   return true;
  };
  modal('<section id="play-summon-dialog" data-fit-dialog-viewport data-close-on-route-change'+(returnToDraft?' data-cancel-on-close':'')+'><h2 id="play-summon-title">'+heading+'</h2>'+actions+
   (full&&!selected?'':'<form id="play-summon-form" data-safe-entry>'+(healthOnly?'':'<label>Имя'+suffix+'<input name="name" maxlength="80" required value="'+escape(selected?.name)+'"></label>')+
   '<label>Текущие хиты'+suffix+'<input id="play-summon-hp" name="hp" type="text" inputmode="numeric" pattern="[0-9]{1,4}" maxlength="4" required value="'+(selected?.hp??'')+'"></label>'+
   '<label>Максимум хитов'+suffix+'<input name="maximum" type="text" inputmode="numeric" pattern="0*[1-9][0-9]*" maxlength="4" title="От 1 до 9999" required value="'+(selected?.maxHp??'')+'"></label>'+
   '<div class="dialog-actions"><button type="submit" class="primary">'+(selected?'Сохранить изменения':'Добавить призыв')+'</button>'+
   (selected&&!healthOnly?'<button type="button" id="play-remove-summon" aria-haspopup="dialog">Убрать призыв</button>':'')+
   (returnToDraft?'<button type="button" id="play-summon-back">Назад к призыву</button>':'')+
   '</div></form>')+'</section>',{onCancel:returnToDraft?cancelCreation:null,revealFocusOnResize:true});
  const dialog=document.getElementById('play-summon-dialog');
  const form=document.getElementById('play-summon-form');
  const sameSummon=()=>activeSummon()===activeMember&&captured===battleKey;
  const stillOpen=(id,node)=>active()&&sameSummon()&&(openedRoute===null||openedRoute===routeVersion)&&
   document.getElementById('dialog').open&&document.getElementById(id)===node;
  const valid=()=>stillOpen('play-summon-dialog',dialog);
  function confirmSwitch(next,resume){
   const target=current.summons.find(member=>member.id===next);
   const label=target?summonDetails(current,target):'Герой · '+state.profile.name;
   let confirmation;
   const pending=()=>stillOpen('play-switch-confirmation',confirmation);
   const cancel=()=>{
    if(!pending())return false;
    resume();
    return true;
   };
   modal('<section id="play-switch-confirmation" data-close-on-route-change data-fit-dialog-viewport data-cancel-on-close>'+
    '<h2 id="play-switch-title" tabindex="-1">Сбросить правки?</h2><p id="play-switch-description">Правки призыва пропадут. Перейти к участнику?<br>'+escape(label)+'</p>'+
    '<div class="dialog-actions"><button type="button" aria-describedby="play-switch-description" id="play-switch-back">Вернуться к правке</button>'+
    '<button type="button" aria-describedby="play-switch-description" id="play-switch-discard">Сбросить и перейти</button></div></section>',
    {onCancel:cancel,revealFocusOnResize:true});
   confirmation=document.getElementById('play-switch-confirmation');
   const back=document.getElementById('play-switch-back');
   back.onclick=cancel;
   document.getElementById('play-switch-title').focus({preventScroll:true});
   document.getElementById('dialog-content').scrollTop=0;
   document.getElementById('play-switch-discard').onclick=()=>{if(pending())selectSummon(next);};
  }
  const keepDraft=(focusId,fieldName)=>{
   const draft=['name','hp','maximum'].map(field=>{
    const {value,selectionStart,selectionEnd,selectionDirection}=form.elements[field];
    return {field,value,selectionStart,selectionEnd,selectionDirection};
   });
   const content=document.getElementById('dialog-content');
   const scrollTop=content.scrollTop;
   return ()=>{
    manageSummons(triggerId,mode,returnToDraft);
    const fields=document.getElementById('play-summon-form').elements;
    for(const {field,value,selectionStart,selectionEnd,selectionDirection} of draft){
     const input=fields[field];
     input.value=value;
     if(selectionStart!=null)input.setSelectionRange(selectionStart,selectionEnd,selectionDirection);
    }
    content.scrollTop=scrollTop;
    const target=fieldName?fields[fieldName]:document.getElementById(focusId);
    target.focus({preventScroll:true});
    target.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'});
    revealSummonSources(content,target);
   };
  };
  dialog.onclick=event=>{
   const button=event.target.closest('button');
   if(!button||!valid())return;
   if(button.id==='play-summon-bestiary'){
    const resume=keepDraft(button.id),scrollTop=window.scrollY;
    closeModal();
    SkazCatalog.openBestiary(()=>{
     if(!sameSummon())return;
     go('play',null,{scrollTop});
     document.getElementById(triggerId)?.focus({preventScroll:true});
     resume();
    });
    return;
   }
   if(button.id==='play-summon-new'){
    manageSummons(triggerId,'create',keepDraft(button.id));
    const input=document.getElementById('play-summon-form').elements.name;
    input.focus({preventScroll:true});
    input.scrollIntoView?.({block:'nearest',behavior:'instant'});
    return;
   }
   if(button.id==='play-summon-back')cancelCreation();
   if(button.dataset.playSelectSummon!==undefined){
    const next=button.dataset.playSelectSummon||null;
    const changed=form&&['name','hp','maximum'].map(key=>form.elements[key]).find(field=>field.value!==field.defaultValue);
    if(!changed)return selectSummon(next);
    if(next===current.selected){
     changed.focus();
     return;
    }
    return confirmSwitch(next,keepDraft(button.id,changed.name));
   }
   if(button.id==='play-remove-summon'&&selected)confirmRemoveSummon(selected,keepDraft(button.id));
  };
  if(mode==='manage'&&selected){
   const choice=dialog.querySelector?.('[aria-pressed="true"]');
   choice?.focus({preventScroll:true});
   choice?.scrollIntoView({block:choice.offsetHeight>document.getElementById('dialog-content').clientHeight?'start':'nearest',inline:'nearest',behavior:'instant'});
  }
  if(full&&!selected)return;
  form.onsubmit=event=>{
   event.preventDefault();
   const fields=event.target.elements;
   const name=healthOnly?selected.name:fields.name.value.trim(),hp=Number(fields.hp.value),maxHp=Number(fields.maximum.value);
   if(!name||!valid()||!/^\d{1,4}$/.test(fields.hp.value)||!/^\d{1,4}$/.test(fields.maximum.value)||
     !Number.isInteger(hp)||hp<0||hp>9999||!Number.isInteger(maxHp)||maxHp<1||maxHp>9999)return;
   if(selected){
    Object.assign(selected,{name,hp,maxHp});
    selectSummon(selected.id,triggerId);
   }else addSummon({name,hp,maxHp});
  };
  if(healthOnly)document.getElementById('play-summon-hp').focus({preventScroll:true});
 }
 function confirmRemoveSummon(summon,returnToManager){
  if(!summon)return;
  const captured=battleKey,openedRoute=typeof routeVersion==='number'?routeVersion:null;
  const confirmationId='play-remove-summon-confirmation';
  let confirmation;
  const valid=()=>active()&&activeSummon()===summon&&captured===battleKey&&(openedRoute===null||openedRoute===routeVersion)&&
   document.getElementById('dialog').open&&document.getElementById(confirmationId)===confirmation;
  const cancelRemoval=()=>{
   if(!valid())return false;
   if(returnToManager){
    returnToManager();
   }else{
    closeModal();
    document.getElementById('play-remove-active-summon')?.focus({preventScroll:true});
   }
   return true;
  };
  modal('<section id="'+confirmationId+'" data-close-on-route-change data-fit-dialog-viewport data-cancel-on-close>'+
   '<div class="play-remove-details" tabindex="0" role="group" aria-labelledby="play-remove-title">'+
   '<h2 id="play-remove-title">Убрать призыв из списка?</h2>'+
   '<p id="play-remove-member">'+escape(summonDetails(battleState(),summon))+'</p></div>'+
   '<div class="dialog-actions"><button type="button" id="play-cancel-remove-summon" aria-describedby="play-remove-member">Отмена</button>'+
   '<button type="button" id="play-confirm-remove-summon" aria-describedby="play-remove-member">Убрать призыв</button></div></section>',{onCancel:cancelRemoval,revealFocusOnResize:true});
  confirmation=document.getElementById(confirmationId);
  const cancel=document.getElementById('play-cancel-remove-summon');
  cancel.onclick=cancelRemoval;
  cancel.focus({preventScroll:true});
  cancel.scrollIntoView?.({block:'nearest',inline:'nearest',behavior:'instant'});
  document.getElementById('play-confirm-remove-summon').onclick=()=>{
   if(!valid())return;
   battle.summons=battle.summons.filter(s=>s!==summon);
   if(battle.turns)battle.turns=battle.turns.filter(turn=>turn.id!==summon.id);
   selectSummon(null);
  };
 }
 function selectedTurn(current){
  return current.turns?.find(turn=>turn.id===current.selected)||
   {id:current.selected,remaining:{...initialTurn},maximum:{...initialTurn}};
 }
 const bountifulLuckId='legacy:2014:mechanic:feat-bountiful-luck';
 function bindLuckReference(form,valid){
  const details=form.querySelector('.play-reaction-rule');
  const body=details.querySelector('[role="status"]');
  // The player can resume typing while the rule is still in flight.
  function showResult(text){
   const field=document.activeElement;
   const panel=field?.matches?.('#play-turn-form input, #play-turn-form button')&&field.closest('#dialog-content');
   const bounds=panel&&panel.getBoundingClientRect();
   const before=panel&&field.getBoundingClientRect();
   body.textContent=text;
   if(panel&&before.bottom>bounds.top&&before.top<bounds.bottom){
    panel.scrollTop+=field.getBoundingClientRect().top-before.top;
   }
  }
  let loading=false,loaded=false;
  details.ontoggle=async()=>{
   if(!details.open||loaded||loading||!valid())return;
   loading=true;
   body.textContent='Открываем правила…';
   try{
    const text=await SkazCatalog.reviewedFeatText(bountifulLuckId);
    if(!valid())return;
    showResult(text);
    loaded=true;
   }catch{
    if(valid())showResult('Не удалось загрузить правила. Сверни и открой описание ещё раз.');
   }finally{loading=false;}
  };
 }
 function editTurnCounter(kind,trigger){
  const current=battleState(),round=current.round,selected=current.selected;
  const openedRoute=typeof routeVersion==='number'?routeVersion:null;
  if(!round||!Object.hasOwn(initialTurn,kind))return;
  const labels=SkazPlayPresentation.turnLabels[kind];
  const turn=selectedTurn(current);
  const member=activeSummon();
  const actor=member?'Призыв '+SkazPlayPresentation.actorName(member.name,summonNumber(current,member)):'Герой · '+state.profile.name;
  const showLuck=kind==='reaction'&&selected===null&&
   SkazStorage.classFeats?.().some(feat=>feat.catalogId===bountifulLuckId);
  const reference=showLuck?'<details class="play-reaction-rule"><summary>Бездонная удача · правила</summary>'+
   '<p>Реакция возвращается в начале твоего следующего хода. Счётчик обновляется при смене раунда. При необходимости поправь остаток вручную.</p>'+
   '<div class="catalog-text" role="status"></div></details>':'';
  trigger.focus({preventScroll:true});
  modal('<form id="play-turn-form" data-safe-entry data-fit-dialog-viewport data-close-on-route-change><h2 id="play-turn-title">'+labels.editor+'</h2><p id="play-turn-actor">'+escape(actor)+' · ручной счётчик</p>'+reference+
   '<label>Осталось<input name="remaining" aria-describedby="play-turn-actor" type="number" min="0" max="9999" step="1" required value="'+turn.remaining[kind]+'"></label>'+
   '<label>На новый раунд<input name="maximum" aria-describedby="play-turn-actor" type="number" min="0" max="9999" step="1" required value="'+turn.maximum[kind]+'"></label>'+
   '<div class="dialog-actions"><button type="submit" class="primary">Сохранить</button></div></form>',{revealFocusOnResize:true});
  const form=document.getElementById('play-turn-form');
  const valid=()=>actionFormVisible('play-turn-form',form,openedRoute)&&battleState()===current&&
   current.round===round&&current.selected===selected;
  if(showLuck)bindLuckReference(form,valid);
  form.onsubmit=event=>{
   event.preventDefault();
   const same=valid();
   const {remaining,maximum}=event.target.elements;
   if(!same||remaining.value===''||maximum.value===''||!validTurnCount(Number(remaining.value))||!validTurnCount(Number(maximum.value)))return;
   turn.remaining[kind]=Number(remaining.value);
   turn.maximum[kind]=Number(maximum.value);
   current.turns??=[];
   if(!current.turns.includes(turn))current.turns.push(turn);
   saveBattle();
   closeModal();
   SkazPlayPresentation.refreshBattleControls(round,turn.remaining);
  };
 }
 function setBattleRound(current,round){
  const previous=current.round;
  current.round=round;
  for(const turn of current.turns||[])turn.remaining={...turn.maximum};
  saveBattle();
  SkazPlayPresentation.refreshBattleControls(round,selectedTurn(current).remaining);
  if(Boolean(previous)!==Boolean(round)){
   document.getElementById(round?'play-next-round':'play-battle-toggle')?.focus({preventScroll:true});
  }
 }

 function confirmInitiative(current,button){
  const route=typeof routeVersion==='number'?routeVersion:null,context=SkazStorage.contextKey();
  modal('<section id="play-initiative-dialog" data-close-on-route-change><h2>Бросок инициативы</h2>'+
   '<p>Если герой уже бросил инициативу для этого боя, отметь бросок. Это восстановит «Второй шанс».</p>'+
   '<div class="dialog-actions"><button type="button" id="play-start-without-initiative">Начать без отметки</button>'+
   '<button type="button" id="play-start-with-initiative" class="primary">Инициатива брошена</button></div></section>',
   {focusReturn:button,revealFocusOnResize:true});
  const dialog=document.getElementById('play-initiative-dialog');
  const start=async confirmed=>{
   if(!actionFormVisible('play-initiative-dialog',dialog,route)||battleState()!==current||current.round||
      context!==SkazStorage.contextKey()||current.selected)return;
   if(confirmed&&!canChange())return;
   closeModal();
   setBattleRound(current,1);
   if(!confirmed)return;
   try{await SkazStorage.confirmProfileInitiative();toast('Второй шанс восстановлен');}
   catch(error){toast('Инициатива не сохранена. '+error.message);}
  };
  document.getElementById('play-start-without-initiative').onclick=()=>start(false);
  document.getElementById('play-start-with-initiative').onclick=()=>start(true);
 }

 function battleClick(button){
  if(button.dataset.playTurnCounter){
   editTurnCounter(button.dataset.playTurnCounter,button);
   return true;
  }
  if(['play-battle-toggle','play-next-round','play-battle-end'].includes(button.id)){
   const current=battleState();
   const previous=current.round;
   if(button.id==='play-battle-toggle'&&!previous){
    if(!current.selected&&SkazStorage.featInitiativeRecoveryAvailable?.())confirmInitiative(current,button);
    else setBattleRound(current,1);
   }else if(button.id==='play-next-round'&&previous>0&&previous<9999)setBattleRound(current,previous+1);
   else if(button.id==='play-battle-end'&&previous>0)setBattleRound(current,0);
   return true;
  }
  if(button.id==='play-summons'){
   button.focus({preventScroll:true});
   manageSummons();
   return true;
  }
  if(button.id==='play-summon-stat-block'){
   button.focus({preventScroll:true});
   readSummonStatBlock();
   return true;
  }
  if(button.id==='play-remove-active-summon'){confirmRemoveSummon(activeSummon());return true;}
  if(button.id==='play-actor-prev'||button.id==='play-actor-next'){cycleSummon(button.id);return true;}
  return false;
 }

 function focusSelector(focused){
  const data=focused.dataset;
  let selector=focused.id?'#'+CSS.escape(focused.id):'';
  for(const name of ['playCast','playCastLevel','playCastSelect','playRead','playCharges','playSpend','playSpellScope']){
   if(!data[name])continue;
   const attribute=name.replace(/[A-Z]/g,c=>'-'+c.toLowerCase());
   selector='[data-'+attribute+'='+CSS.escape(data[name])+']';
   if(name==='playCastLevel')selector+='[data-level='+CSS.escape(data.level)+']';
   if(name==='playRead')selector+='[data-id='+CSS.escape(data.id)+']';
   break;
  }
  return selector;
 }
 // A loading list can be too short to restore the previous viewport position.
 const pendingCheckTops=new WeakMap();
 function captureFocus(){
  const focused=document.activeElement;
  if(!focused?.closest('.play-screen'))return;
  const selector=focusSelector(focused);
  if(!selector)return;
  const fallback=focused.closest('.play-spell-action')?()=>document.querySelector?.('.play-screen [data-play-list="spells"]'):
   focused.closest('.play-item')?consumablesTarget:null;
  const checks=focused.id==='play-checks-toggle'||focused.id==='play-checks';
  if(checks&&owner!==SkazStorage.contextKey())return;
  let top=checks&&typeof visibleSectionTop==='function'?visibleSectionTop(focused):null;
  const prior=pendingCheckTops.get(focused);
  if(prior&&top!=null&&Math.abs(top-prior.actual)<1&&prior.width===innerWidth&&prior.height===innerHeight)top=prior.wanted;
  pendingCheckTops.delete(focused);
  returnFocus={selector,context:SkazStorage.contextKey(),fallback,top};
 }
 function consumablesTarget(){
  return document.getElementById('play-consumables-title')||document.getElementById('play-prepare-inventory');
 }
 function focusConsumables(){
  const target=consumablesTarget();
  target?.focus({preventScroll:true});
  revealConsumablesFocus(target);
 }
 function restoreFocus(){
  if(!returnFocus||document.getElementById('dialog')?.open)return;
  if(returnFocus.context===SkazStorage.contextKey()&&(returnFocus.afterModal||document.activeElement===document.body)){
   let target=document.querySelector?.('.play-screen '+returnFocus.selector);
   if(!target&&['#play-consumables-title','#play-prepare-inventory'].includes(returnFocus.selector))target=consumablesTarget();
   if(!target&&(status==='loading'||status==='retrying'))return;
   if(!target)target=returnFocus.fallback?.();
   if(!target||target.disabled){
    const row=target?.closest('.play-spell-action,.play-item');
    target=row?.querySelector('[data-play-read]')||document.getElementById('play-content');
   }
   target?.focus({preventScroll:true});
   revealConsumablesFocus(target);
  }
  if(returnFocus.top!=null&&returnFocus.context===SkazStorage.contextKey()&&
     document.activeElement?.matches?.(returnFocus.selector)){
   const target=document.activeElement;
   restoreSectionTop(target,returnFocus.top);
   const actual=target.getBoundingClientRect().top;
   if((status==='loading'||status==='idle')&&actual<returnFocus.top-1&&window.scrollY===0){
    pendingCheckTops.set(target,{actual,wanted:returnFocus.top,width:innerWidth,height:innerHeight});
   }
  }
  returnFocus=null;
 }
 function actorLevel(sheet){return sheet?sheet.level:5;}
 function actorIdentity(sheet=SkazStorage.sheet?.()){
  return {heroName:state.profile.name,className:SkazStorage.characterClassLabel?.()||sheet?.className||'Бард',level:actorLevel(sheet),subclass:sheet?.subclass||''};
 }
 function actorView(sheet=SkazStorage.sheet?.(),stats=SkazStorage.stats()){
  const healthStatus=state.hp===0?SkazHealth.deathState(state.hp,state.deathSaves).status:
   state.hp<=state.maxHp/4?'wounded':undefined;
  return {
   ...actorIdentity(sheet),
   ...SkazPlayPresentation.sessionDetails(SkazStorage.currentSession?.(),SkazStorage.sessionTitle?.()||''),
   hp:state.hp,
   maxHp:state.maxHp,
   tempHp:state.tempHp,
   healthStatus,
   armorClass:stats.armorClass,
   concentration:state.concentration,
   conditions:typeof SkazConditions==='undefined'?[]:SkazConditions.names(state.conditions),
   gold:state.gold,
   wallet:state.coins?SkazCoinWallet.balance(state.gold,state.coins):undefined,
   walletOpensInventory:SkazStorage.walletOpensInventory?.(),
   coinEditing:document.body?.dataset?.coinWallet==='enabled',
   goldEditable:location.protocol!=='file:'&&SkazStorage.access?.()?.character!==false,
   historyAvailable:SkazStorage.historyAvailable(),
  };
 }
 function peakHits(member){return Math.max(member.hp,member.maxHp);}
 function highestHpMember(current){
  return current.summons.reduce((best,member)=>!best||peakHits(member)>peakHits(best)?member:best,null);
 }
 function summonView(current,summon,peak=summon&&peakHits(highestHpMember(current))){
  return summon&&{
   id:summon.id,name:summon.name,number:summonNumber(current,summon),hp:summon.hp,maxHp:summon.maxHp,
   rosterPeak:peak,
   hasStatBlock:Boolean(summon.entry),armorClass:summon.entry?.monster.armorClass
  };
 }
 function reserveActorHeight(screen,actionsFirst){
  const current=battleState();
  const largest=actionsFirst?null:highestHpMember(current);
  SkazPlayPresentation.reserveActorHeight(screen,actorView(),largest&&summonView(current,largest,peakHits(largest)));
 }
 function view(reload=false){
  const checksOpen=owner===SkazStorage.contextKey()&&
   Boolean(document.querySelector?.('.play-character-checks[open]:not([hidden])'));
  const next=SkazStorage.snapshotKey();if(reload||next!==key){key=next;const context=SkazStorage.contextKey();if(context!==owner){owner=context;scrollPositions={};castLevels={};}status='idle';book=[];items=[];++serial;}
  if(status==='idle'){
   status='loading';bookState=inventoryState='pending';book=[];items=[];
   const token=serial;queueMicrotask(()=>{if(token===serial&&active())load();});
  }
  renderChargeTracker();
  const stats=SkazStorage.stats(),sheet=SkazStorage.sheet?.();
  const actor=actorView(sheet,stats),currentBattle=battleState(),summon=activeSummon();
  return SkazPlayPresentation.screen({
   ...actor,
   initiative:stats.initiative,
   speed:stats.speed,
   checksOpen,
   checks:SkazCharacterSheet.abilityRow(stats,sheet),
   magicStats:SkazCharacterSheet.spellTiles(stats,sheet),
   content:summon?'':content(actor.level),
   battle:{round:currentBattle.round,turnCounts:selectedTurn(currentBattle).remaining,summonCount:currentBattle.summons.length,summon:summonView(currentBattle,summon)},
  });
 }
 const castingGroup=SkazCasting.castingGroup;
 function inSpellScope(spell,scope){
  const group=castingGroup(spell);
  if(scope==='all')return true;
  if(scope==='combat')return group!=='long';
  if(scope==='exploration')return group==='long'||spell?.ritual===true||/\d+\s+(?:минут|minute|час|hour)/i.test(String(spell?.castingTime||''));
  return group===scope;
 }
 function spellSummary(spell){if(!spell)return 'Время и дистанция не указаны';const range=spell.range,parts=[];if(range)parts.push(range.type==='feet'?range.feet+' фт':({self:'На себя',touch:'Касание',sight:'Видимость',unlimited:'Без ограничения',special:'Особая дистанция'}[range.type]||''));if(spell.concentration)parts.push('Концентрация');if(spell.ritual)parts.push('Ритуал');if(!parts.length)parts.push(spell.castingTime||'Время не указано');return parts.filter(Boolean).join(' · ');}

 const castingSnapshot=()=>({state,characterSheet:SkazStorage.sheet?.()});
 function availableLevels(spell){return SkazCasting.choices(castingSnapshot(),spell.level).levels;}
 function selectedLevel(item){const levels=item.entry.spell?availableLevels(item.entry.spell):[];return levels.includes(castLevels[item.catalogId])?castLevels[item.catalogId]:levels[0];}
 function changeCastLevel(id,level,control){
  const item=book.find(entry=>entry.catalogId===id);
  if(!item?.entry.spell||SkazStorage.sheet?.()||!availableLevels(item.entry.spell).includes(level))return false;
  castLevels[id]=level;
  const controls=control?.closest?.('.play-casting-controls');
  if(!controls){refresh();return true;}
  const draft=document.createElement('template');
  draft.innerHTML=castControls(item);
  if(!patchCastChoices(controls,draft.content)){refresh();return true;}
  replacePlayPart(controls,draft.content,'[data-play-cast]');
  return true;
 }
 const spellActionName=item=>SkazUI.spellControlName(item.entry,book.map(({entry})=>entry));
 function castLevelControls(item,circles,levels,circle,spellName){
  const id=escape(item.catalogId),name=escape('Круг ячейки для '+spellName);
  const label=level=>level+' круг · осталось '+state.slots[level];
  const disabled=level=>levels.includes(level)?'':' disabled';
  const buttons=circles.map(level=>'<button data-play-cast-level="'+id+'" data-level="'+level+'" aria-pressed="'+(level===circle)+'" aria-label="'+label(level)+'"'+disabled(level)+'>'+level+'</button>').join('');
  const options=levels.length?circles.map(level=>'<option value="'+level+'" aria-label="'+label(level)+'"'+disabled(level)+(level===circle?' selected':'')+'>Кр.'+level+'</option>').join(''):'<option value="" selected disabled>—</option>';
  return '<div class="play-cast-levels" role="group" aria-label="'+name+'">'+buttons+'</div>'+
   '<span class="play-cast-picker"><select class="play-cast-select" '+(levels.length?'':'disabled ')+'data-play-cast-select="'+id+'" aria-label="'+name+'">'+options+'</select><span class="play-cast-chevron" data-ui-icon="chevron-down" aria-hidden="true"></span></span>';
 }
 const queueReviewHint=()=>SkazStorage.resourceConflictInContext?.()?' · Сначала сверь очередь':'';
 function castControls(item,name=spellActionName(item)){
  const spell=item.entry.spell,level=spell?.level,snapshot=castingSnapshot(),sheet=snapshot.characterSheet;
  const {circles,levels,counters}=SkazCasting.choices(snapshot,level);
  const manual=level>0&&!levels.length&&!counters.length;
  const reviewHint=queueReviewHint();
  const canCast=Number.isInteger(level)&&(manual||state.hp>0&&(level===0||levels.length>0||counters.length>0));
  const enabled=SkazStorage.canResource?.()&&canCast;
  const circle=selectedLevel(item);
  const choices=circles.length>1?castLevelControls(item,circles,levels,circle,name):'';
  const agreement=manual&&SkazCasting.manualAgreement(snapshot,item.catalogId,level);
  const manualCopy=manual?SkazPlayPresentation.manualCastCopy(level,!!sheet,!!choices,!!agreement):null;
  const shared=state.hp>0&&sharedCastSources(item).length>0;
  const label=shared?'Выбрать класс':!Number.isInteger(level)?'круг не указан':manualCopy?manualCopy.label:state.hp===0?'0 HP':level===0?'Применить':'Сотворить';
  const showCost=enabled||Boolean(reviewHint)&&canCast;
  const cost=shared?'Источник':manualCopy?.cost??SkazPlayPresentation.castCost(showCost,level,!!sheet,circle);
  const visibleCost=choices&&!manual?SkazPlayPresentation.castCost(showCost,level,!!sheet,circle,true):cost;
  const reserveManual=level>0&&(sheet?sheet.counters.length>0:circles.length>0);
  const note=spell?.concentration?SkazPlayPresentation.concentrationNote({manual,reserveManual,current:state.concentration}):null;
  const detail=note?.description;
  const copy=(!shared&&manualCopy)?manualCopy.html:SkazPlayPresentation.commandCopy(label,visibleCost,level===0||!sheet,reserveManual,!!choices);
  return '<div class="play-casting-controls">'+choices+'<button class="play-cast play-action-command" data-play-cast="'+escape(item.catalogId)+'" '+(enabled?'':'disabled')+' aria-label="'+escape(label+': '+name+(cost?' · '+cost:'')+(detail?' · '+detail:'')+reviewHint)+'">'+copy+(note?.html??'')+'</button></div>';
 }
 function openManualCast(item,captured,snapshot,trigger){
  const {catalogId,entry}=item,level=entry.spell.level;
  const openedRoute=typeof routeVersion==='number'?routeVersion:null;
  const agreed=SkazCasting.manualAgreement(snapshot,catalogId,level);
  const shortage=snapshot.characterSheet?'У доступных счётчиков нет остатка. Обычно списывается 1 единица из выбранного счётчика.':'Доступно 0 ячеек для '+level+' круга и выше. Обычно нужна 1 ячейка.';
  const explanation=agreed
   ? '<p class="small">Согласовано с мастером для этого заклинания '+level+' круга.</p>'
   : '<p class="cast-warning">'+shortage+'</p>';
  modal('<h2 id="play-manual-cast-title">'+escape(entry.name.ru)+' · ручное сотворение</h2>'+explanation+
   '<form id="play-manual-cast-form" data-safe-entry data-fit-dialog-viewport data-close-on-route-change><p>Запись появится в истории и личных заметках. Ячейки, концентрация и эффекты остаются как есть.</p>'+
   '<label for="play-manual-cast-reason">Пояснение (необязательно)</label><textarea id="play-manual-cast-reason" maxlength="500">'+escape(agreed?.reason||'')+'</textarea>'+
   '<label class="manual-cast-agreement"><input id="play-manual-cast-agreed" type="checkbox" '+(agreed?'checked':'')+'> Согласовано с мастером (необязательно)</label>'+
   '<p id="play-manual-cast-error" class="red" role="alert" hidden></p>'+
   '<div class="dialog-actions"><button class="primary" type="submit">Записать без расхода</button></div></form>',{focusReturn:trigger,revealFocusOnResize:true});
  const form=document.getElementById('play-manual-cast-form');
  let submitted=false;
  form.onsubmit=event=>{
   event.preventDefault();
   if(submitted||!actionFormVisible('play-manual-cast-form',form,openedRoute))return;
   try{
    if(captured!==SkazStorage.snapshotKey())throw Error('Игра изменилась. Скопируй пояснение и открой сотворение заново');
    const reason=document.getElementById('play-manual-cast-reason').value.trim();
    const agreed=document.getElementById('play-manual-cast-agreed').checked;
    SkazStorage.castSpell(catalogId,{kind:'manual',level,id:crypto.randomUUID(),at:Date.now(),reason,agreed},captured);
    submitted=true;
    closeModal();
    returnFocus={selector:'[data-play-cast='+JSON.stringify(catalogId)+']',context:SkazStorage.contextKey(),afterModal:true};
    restoreFocus();
   }catch(error){
    const message=document.getElementById('play-manual-cast-error');
    message.textContent=error.message;
    message.hidden=false;
   }
  };
 }
 function sharedCastSources(item){
  const sources=SkazStorage.spellSources?.(item.catalogId)??[];
  return new Set(sources.map(row=>row.classKey)).size>1?sources:[];
 }
 function openSourceCast(item,trigger,sources,captured){
  const route=typeof routeVersion==='number'?routeVersion:null;
  const changing=item.entry.spell.concentration&&state.concentration;
  const checks=changing&&SkazPlayPresentation.checkPreview(state.concentrationChecks?.length??0);
  modal('<h2 id="play-cast-title">'+escape(item.entry.name.ru)+'</h2><form id="play-cast-form" data-source-cast data-close-on-route-change>'+
   '<fieldset class="cast-counters"><legend>'+(sources.length===1?'Источник заклинания':'От какого класса сотворить?')+'</legend>'+
   sources.map((row,i)=>'<button type="button" data-source-index="'+i+'" aria-pressed="false">'+
    escape(SkazCatalog.spellClassName(row.classId))+(row.state==='book'?' · в книге':'')+'</button>').join('')+
   '</fieldset><p role="status" id="source-preview"></p><div data-costs></div>'+
   (changing?'<p class="cast-warning">Сменит концентрацию «'+escape(state.concentration)+'» '+escape(checks||'')+'</p>':'')+
   '<button type="submit" class="primary" aria-describedby="source-preview" disabled>'+(item.entry.spell.level?'Сотворить':'Применить заговор')+'</button>'+
   '<button type="button" data-manual>Выбрать вручную</button></form>',{focusReturn:trigger,revealFocusOnResize:true});
  const form=document.getElementById('play-cast-form'),status=form.querySelector('[role=status]');
  const submit=form.querySelector('[type=submit]'),costs=form.querySelector('[data-costs]');
  let attempt=0,selection=null,submitted=false;
  const visible=()=>!submitted&&actionFormVisible(form.id,form,route);
  const buttons=form.querySelectorAll('[data-source-index]');
  async function selectSource(button,index){
   if(!visible())return;
   const ticket=++attempt,{sourceKey}=sources[index];
   selection=null;
   submit.disabled=true;
   costs.replaceChildren();
   buttons.forEach(node=>node.setAttribute('aria-pressed',String(node===button)));
   status.textContent='Проверяю доступные ячейки…';
   try{
    const result=await SkazStorage.castPreview(item.catalogId,sourceKey,captured);
    if(ticket!==attempt||!visible())return;
    const {plan}=result;
    const choices=plan.mode==='slots'?plan.options.filter(option=>option.cost):[];
    status.textContent=SkazPlayPresentation.sourcePreview(result,choices.length>0);
    if(plan.mode==='cantrip'){
     selection={sourceKey,cost:null};
     submit.disabled=false;
    }else if(choices.length){
     const group=document.createElement('fieldset');
     const legend=document.createElement('legend');
     legend.textContent='Ячейка для сотворения';
     group.append(legend);
     costs.append(group);
     for(const {pool,cost} of choices){
      const option=document.createElement('button');
      option.type='button';
      option.textContent=(pool==='pact'?'Договор':'Общая')+' · '+cost.level+' круг';
      option.setAttribute('aria-pressed','false');
      const selectCost=()=>{
       if(ticket!==attempt||!visible())return;
       for(const node of group.querySelectorAll('button'))node.setAttribute('aria-pressed',String(node===option));
       selection={sourceKey,cost};
       status.textContent=SkazPlayPresentation.sourcePreview(result,true,cost);
       submit.disabled=false;
      };
      option.onclick=selectCost;
      group.append(option);
      if(sources.length===1&&choices.length===1)selectCost();
     }
    }
   }catch(error){if(ticket===attempt&&visible())status.textContent=error.message;}
  }
  buttons.forEach((button,index)=>button.onclick=()=>selectSource(button,index));
  if(sources.length===1)void selectSource(buttons[0],0);
  form.querySelector('[data-manual]').onclick=()=>{
   if(!visible())return;
   if(captured!==SkazStorage.snapshotKey()){status.textContent='Игра изменилась. Открой заклинание заново';return;}
   openCast(item,trigger,true);
  };
  form.onsubmit=event=>{
   event.preventDefault();
   if(!selection||!visible())return;
   try{
    SkazStorage.castSpell(item.catalogId,selection.cost,captured,selection.sourceKey);
    submitted=true;
    closeModal();
   }catch(error){status.textContent=error.message;}
  };
 }
 function openCast(item,trigger,manualOnly=false){
  const captured=SkazStorage.snapshotKey(),spell=item.entry.spell,snapshot=castingSnapshot(),manual=!!snapshot.characterSheet;
  if(!Number.isInteger(spell?.level)||!SkazStorage.canResource?.())return;
  const sources=manualOnly?[]:sharedCastSources(item);
  if(state.hp>0&&sources.length)return openSourceCast(item,trigger,sources,captured);
  const {levels,counters}=SkazCasting.choices(snapshot,spell.level);
  if(!manualOnly&&state.hp>0&&spell.level>0&&counters.length){
   const single=SkazStorage.spellSources?.(item.catalogId)??[];
   if(single.length===1&&single[0].state==='prepared'&&SkazStorage.hasBoundSlotFor?.(counters)){
    return openSourceCast(item,trigger,single,captured);
   }
  }
  if(spell.level>0&&!levels.length&&!counters.length)return openManualCast(item,captured,snapshot,trigger);
  if(state.hp<=0)return;
  const changingFocus=spell.concentration&&state.concentration;
  const directCost=spell.level===0?null:{kind:'slot',level:selectedLevel(item)};
  if(!manualOnly&&!(manual&&spell.level>0)&&!changingFocus){try{SkazStorage.castSpell(item.catalogId,directCost,captured);}catch(error){toast(error.message);}return;}
  const openedRoute=typeof routeVersion==='number'?routeVersion:null;
  let counterId=counters[0]?.id,circle=manual?spell.level:selectedLevel(item),submitted=false;
  const warning=changingFocus?'<p class="cast-warning" id="cast-replacement">Сменит концентрацию «'+escape(state.concentration)+'»</p>':'';
  const chooseCounter=spell.level>0&&manual;
  const checks=changingFocus&&SkazPlayPresentation.checkPreview(state.concentrationChecks?.length??0);
  const descriptions=[changingFocus&&'cast-replacement',checks&&'cast-checks',chooseCounter?'cast-counter-price':'cast-slot-price'].filter(Boolean).join(' ');
  const choices=chooseCounter
   ?'<p>Выбери счётчик и круг. Правила класса не проверяются.</p>'+
    '<fieldset class="cast-counters"><legend>Счётчик ячеек</legend>'+counters.map(c=>
     '<button type="button" data-cast-counter="'+escape(c.id)+'" aria-pressed="'+(c.id===counterId)+'">'+
     '<span>'+escape(c.name)+'</span><span class="cast-balance">'+c.current+'/'+c.max+'</span></button>').join('')+'</fieldset>'+
    '<fieldset><legend>Круг ячейки</legend>'+Array.from({length:10-spell.level},(_,i)=>i+spell.level).map(n=>
     '<button type="button" data-cast-circle="'+n+'" aria-pressed="'+(n===circle)+'">'+n+'</button>').join('')+'</fieldset>'
   :'';
  // Overlap inaccessible sizing copies so a longer selection cannot move Submit.
  const price=chooseCounter?'<div class="cast-price">'+counters.map(c=>
   '<span aria-hidden="true">'+escape(SkazPlayPresentation.counterPrice(c.name,9))+'</span>').join('')+
   '<output id="cast-counter-price" aria-live="polite"></output></div>':
   '<p id="cast-slot-price">'+(spell.level===0?'Заговор — ячейка не требуется.':SkazPlayPresentation.slotPreview(circle,state.slots[circle],SkazCasting.balanceAfter(directCost,state.slots[circle])))+'</p>';
  modal('<h2 id="play-cast-title">'+escape(item.entry.name.ru)+'</h2><form id="play-cast-form" data-close-on-route-change>'+choices+
   '<p class="small">Эффект, компоненты и действие подтверждаются за столом.'+
   (checks?' <span id="cast-checks">'+escape(checks)+'</span>':'')+'</p>'+warning+price+
   '<button class="primary" type="submit" aria-describedby="'+descriptions+'">'+
   (spell.level?'Сотворить':'Применить заговор')+'</button></form>',{focusReturn:trigger,revealFocusOnResize:true});
  const form=document.getElementById('play-cast-form');
  const selectedCost=()=>spell.level===0?null:manual?{kind:'counter',counterId,level:circle}:{kind:'slot',level:circle};
  if(chooseCounter){
   const output=document.getElementById('cast-counter-price');
   const refreshPrice=()=>{
    const cost=selectedCost();
    const counter=counters.find(c=>c.id===cost.counterId);
    output.textContent=SkazPlayPresentation.counterPrice(counter.name,cost.level);
   };
   const bindGroup=(selector,select)=>{
    const buttons=document.querySelectorAll(selector);
    for(const button of buttons)button.onclick=()=>{
     select(button.dataset);
     for(const b of buttons)b.setAttribute('aria-pressed',String(b===button));
     refreshPrice();
    };
   };
   bindGroup('[data-cast-counter]',data=>{counterId=data.castCounter;});
   bindGroup('[data-cast-circle]',data=>{circle=Number(data.castCircle);});
   refreshPrice();
  }
  form.onsubmit=event=>{
   event.preventDefault();
   if(submitted||!actionFormVisible('play-cast-form',form,openedRoute))return;
   try{
    if(captured!==SkazStorage.snapshotKey())throw Error('Игра изменилась. Открой сотворение заново');
    SkazStorage.castSpell(item.catalogId,selectedCost(),captured);
    submitted=true;
    closeModal();
   }catch(error){toast(error.message);}
  };
 }
 function spellAction(item,group,label,level){
  const {entry,catalogId}=item,spell=entry.spell;
  const on=spell?.concentration&&state.concentration===entry.name.ru;
  const facts=typeof SkazSpellFacts!=='undefined'?SkazSpellFacts.summary(entry,level):null;
  const summary=[spellSummary(spell),facts].filter(Boolean).join(' · ');
  const name=spellActionName(item);
  const readLabel=name===entry.name.ru?'':' aria-label="'+escape([name,on?'действует':'',summary].filter(Boolean).join(' · '))+'"';
  const circle=spell?.level===0?'Заговор':spell?.level===undefined?'Круг не указан':spell.level+' круг';
  const art=typeof SkazArt!=='undefined'?SkazArt.markup(entry):'';
  const text=escape(summary);
  const active='<span data-ui-icon="focus"></span> действует · '+text;
  const detail=spell?.concentration
   ? '<span class="play-focus-summary"><span aria-hidden="'+Boolean(on)+'">'+text+'</span><span aria-hidden="'+!on+'">'+active+'</span></span>'
   : text;
  const marker=on?'<span class="play-concentration-marker" data-ui-icon="focus" aria-hidden="true"></span>':'';
  return '<div class="play-spell-action" data-play-action-kind="'+group+'">'+
   '<button class="play-row play-spell-row'+(on?' is-concentrating':'')+'" data-play-read="spell" data-id="'+escape(catalogId)+'"'+readLabel+'>'+
   '<span class="play-art"'+(spell?.concentration?' data-focus-capable':'')+'>'+art+marker+'<span class="play-spell-level" aria-label="'+circle+'">'+(spell?.level===0?'∅':spell?.level??'?')+'</span></span>'+
   '<span class="play-spell-copy"><small class="play-action-kind" aria-hidden="true">'+label+'</small><strong>'+escape(entry.name.ru)+'</strong>'+
   '<small title="'+escape(summary)+'">'+detail+'</small></span></button>'+
   castControls(item,name)+'</div>';
 }
 const noScopeResults='В этой группе нет заклинаний.';
 function spellPanel(spells,showConsumablesLink,level){
  if(!spells.length)return '<section class="panel play-empty" data-play-section="book"><button id="play-prepare-spells" data-play-prepare="spells">'+(SkazStorage.spellLearningMode?.()==='known'?'Добавить известные заклинания':'Подготовить заклинания')+' <span class="ui-inline-icon" data-ui-icon="arrow-right"></span></button></section>';
  const visible=spells.filter(x=>inSpellScope(x.entry.spell,spellScope));
  const groups=[['action','Действие'],['bonus','Бонусное действие'],['reaction','Реакция'],['long','Длительное сотворение'],['other','Прочее']];
  return '<section class="panel play-spells" data-play-section="book"><h3 class="visually-hidden">'+(SkazStorage.spellLearningMode?.()==='known'?'Заклинания и заговоры':'Подготовленные и заговоры')+'</h3>'+
   '<span class="visually-hidden" data-spell-results role="status" aria-atomic="true"></span>'+
   '<div class="play-spell-scopes" role="group" aria-label="Заклинания по ситуации"><div data-play-list="scopes">'+spellScopes.map(([id,label])=>'<button data-play-spell-scope="'+id+'" aria-pressed="'+(spellScope===id)+'">'+label+(id==='all'?' '+spells.length:'')+'</button>').join('')+'</div>'+(showConsumablesLink?'<button id="play-show-consumables" aria-label="Расходники" title="Расходники"><span class="consumables-label">Расходники</span><span class="consumables-potion" data-ui-icon="potion"></span> <span class="ui-inline-icon" data-ui-icon="arrow-down"></span></button>':'')+'</div><div class="play-list" tabindex="-1" role="region" aria-label="Заклинания персонажа" data-play-list="spells">'+(visible.length?groups.map(([id,label])=>{const rows=visible.filter(x=>castingGroup(x.entry.spell)===id);if(!rows.length)return '';return '<h3 class="play-action-heading" data-play-spell-group="'+id+'">'+label+'</h3>'+rows.map(item=>spellAction(item,id,label,level)).join('');}).join(''):'<p class="small">'+noScopeResults+'</p>')+'</div></section>';
 }

 function consumableRow(item){
  const {entry,catalogId,quantity}=item;
  const charges=(entry.item||entry.artifact)?.charges;
  const balance='×'+quantity;
  const counts=charges&&SkazItemCharges.formatSummary(SkazItemCharges.summary(item));
  const details=counts?`<span class="play-balance-full">${balance} · заряды ${escape(counts.full)}</span><span class="play-balance-short" aria-hidden="true">${balance} · ${escape(counts.compact)}</span>`:balance;
  const name=escape(entry.name.ru),id=escape(catalogId);
  const chargeAction=counts?.action;
  const reviewHint=queueReviewHint();
  const action=charges
   ?`<button class="play-action-command" data-play-charges="${id}" aria-label="${chargeAction}: ${name}${reviewHint}"${reviewHint?' disabled':''}>${SkazPlayPresentation.commandCopy(chargeAction)}</button>`
   :`<button class="play-action-command" data-play-spend="${id}" aria-label="Списать один: ${name}${reviewHint}" ${SkazStorage.editable()?'':'disabled'}>${SkazPlayPresentation.commandCopy('Списать','1 предмет',true)}</button>`;
  const art=typeof SkazArt!=='undefined'?SkazArt.markup(entry):'';
  return `<div class="play-item"><button class="play-row" data-play-read="item" data-id="${id}">${art}<span class="play-item-copy"><strong>${name}</strong><span class="play-item-balance">${details}</span></span></button>${action}</div>`;
 }
 function pendingWriteNotice(){
  const sheet=SkazStorage.sheetSaveStatus?.();
  if(sheet)return SkazUI.sheetSaveNotice(sheet,SkazStorage.sheetRefusalMessage?.(),'play');
  const state=SkazStorage.selectionStatus?.();
  if(state==='denied')return '<h2>Нет доступа к выбранному персонажу</h2><p>Проверь доступ к игре в меню СКАЗ.</p>';
  if(state==='conflict')return '<h2>Игра изменилась</h2><p>Сверь изменения в меню СКАЗ.</p>';
  if(state==='saving')return '<p>Переключаем игру…</p>';
  if(state==='pending'){
   const message='<h2>Выбор персонажа не подтверждён</h2><p>Чтобы увидеть заклинания и расходники, повтори выбор в меню СКАЗ.</p>';
   return message+'<button id="play-selection-menu" aria-controls="session-menu">Открыть меню СКАЗ</button>';
  }
  return '';
 }
 function updateSelectionNotice(){
  const panel=document.getElementById('play-selection-notice');
  if(!panel)return;
  const notice=pendingWriteNotice();
  if(notice&&panel.innerHTML!==notice)panel.innerHTML=notice;
 }
 function content(level){
  if(status==='loading'&&bookState!=='ready'&&inventoryState!=='ready')return '<p role="status">Открываем подготовленные заклинания и инвентарь…</p>';
  if(status==='waiting-resource')return '<p role="status">Заклинания и расходники появятся после подтверждения или сверки очереди.</p>';
  if(status==='error'||status==='waiting-sheet'){
   const notice=pendingWriteNotice();
   if(notice)return '<div class="panel" id="play-selection-notice" role="status">'+notice+'</div>';
  }
  if(status==='error')return '<div class="panel"><h2>Игровые списки недоступны</h2><p>Проверь соединение или заверши отправку очереди. Хиты и доступные ресурсы остаются в панели.</p><button id="play-retry">Повторить</button></div>';
  const spells=book.filter(x=>SkazStorage.spellLearningMode?.()==='known'||x.status==='prepared'||x.entry.spell?.level===0).sort((a,b)=>(a.entry.spell?.level??99)-(b.entry.spell?.level??99)||a.entry.name.ru.localeCompare(b.entry.name.ru,'ru'));
  const consumables=items.filter(x=>{const info=x.entry.item||x.entry.artifact;return info?.charges||['potion','scroll'].includes(info?.type);}).sort((a,b)=>a.entry.name.ru.localeCompare(b.entry.name.ru,'ru'));
  const latest=[...state.journal,...state.notes].sort((a,b)=>(b.at||0)-(a.at||0))[0];
  const recent=latest&&SkazPlayPresentation.note(latest,SkazCasting.readManualNote(latest));
  const inventoryUnavailable=inventoryState==='error'||(status==='retrying'&&inventoryState==='pending');
  const showConsumablesLink=inventoryState==='ready'||inventoryUnavailable;
  const spellContent=bookState==='ready'?spellPanel(spells,showConsumablesLink,level):listFeedback('book',bookState);
  const inventoryContent=inventoryState!=='ready'?listFeedback('items',inventoryState):consumables.length
   ?`<section class="panel play-consumables" data-play-section="items"><h2 id="play-consumables-title" tabindex="-1">Расходники и заряды</h2>
     <div class="play-list" tabindex="-1" role="region" aria-label="Расходники и заряды" data-play-list="items">${consumables.map(consumableRow).join('')}</div>
     <p class="small">−1 списывает предмет. Эффект подтверждается отдельно.</p></section>`
   :'<section class="panel play-empty" data-play-section="items"><button id="play-prepare-inventory" data-play-prepare="inventory">Добавить расходники <span class="ui-inline-icon" data-ui-icon="arrow-right"></span></button></section>';
  const itemsFirst=!spells.length&&consumables.length>0;
  const recentContent=recent
   ?`<section class="panel play-last" data-play-recent><h2>Последняя запись</h2><strong>${escape(recent.title)}</strong><p>${escape(recent.text)}</p><button id="play-note"><span class="ui-inline-icon" data-ui-icon="add"></span> Личная заметка</button></section>`
   :'<section class="panel play-empty" data-play-recent><button id="play-note"><span class="ui-inline-icon" data-ui-icon="add"></span> Первая личная заметка</button></section>';
  return `${itemsFirst?'':spellContent}<div class="play-side">${inventoryContent}${itemsFirst?spellContent:''}${recentContent}</div>`;
 }
 function listFeedback(kind,state){
  const book=kind==='book';
  const pending=state==='pending';
  const retrying=status==='retrying';
  const section=' data-play-section="'+kind+'"';
  if(pending&&!retrying)return '<p'+section+' role="status">'+(book?'Открываем книгу заклинаний…':'Открываем расходники…')+'</p>';
  const title=book?'Книга заклинаний недоступна.':'Расходники недоступны.';
  const retry='Повторить загрузку '+(book?'книги заклинаний':'расходников');
  const anchor=book?'':' id="play-consumables-title" tabindex="-1"';
  return '<section class="notice play-list-notice"'+section+anchor+'><span role="status">'+
   (retrying?'Повторяем загрузку…':title)+'</span><button id="play-retry" aria-label="'+retry+'"'+
   (status==='ready'?'':' disabled')+'>Повторить</button></section>';
 }
 const renderedCharges=new WeakMap();
 function renderChargeTracker(){
  const root=document.getElementById('play-quick-item-charges');
  if(!root)return;
  const markup=chargeTrackerMarkup();
  if(renderedCharges.get(root)===markup)return;
  root.innerHTML=markup;
  renderedCharges.set(root,markup);
 }
 function chargeTrackerMarkup(){
  if(status==='error'||inventoryState!=='ready'||typeof SkazItemCharges==='undefined')return '';
  const charged=items.filter(item=>SkazItemCharges.maximum(item.entry));
  if(charged.length!==1||charged[0].quantity!==1)return '';
  const item=charged[0],balance=SkazItemCharges.balance(item,0);
  if(!balance)return '';
  const {value,maximum}=balance;
  const numeric=value===null?'Не указаны':escape(value)+' <small>/ '+escape(maximum)+'</small>';
  const marks=value!==null&&maximum<=12?'<div class="play-charge-marks" aria-hidden="true">'+Array.from({length:maximum},(_,i)=>'<span'+(i<value?' class="filled"':'')+'></span>').join('')+'</div>':'';
  return '<div class="play-charge-heading"><div><strong class="tracker-name">'+escape(item.entry.name.ru)+'</strong><small>Заряды</small></div><span class="tracker-balance play-charge-balance">'+numeric+'</span></div>'+marks;
 }

 function replaceItemSection(root,fragment){
  const section='[data-play-section=items]';
  const bookSection='[data-play-section=book]';
  const current=root.querySelector(section),replacement=fragment.querySelector(section);
  const bookMoved=(root.querySelector(bookSection)?.parentElement===root)!==(fragment.querySelector(bookSection)?.parentNode===fragment);
  if(!current||!replacement||bookMoved)return false;
  const replaceFocus=current.contains(document.activeElement);
  SkazIcons.mount(replacement);
  current.replaceWith(replacement);
  if(replaceFocus)focusConsumables();
  return true;
 }

 function reconcilePlayRows(root,fragment,kind,{allowRemoval=false}={}){
  const selector='[data-play-list="'+kind+'s"]';
  const current=root.querySelector(selector),next=fragment.querySelector(selector);
  if(!current||!next)return false;
  const rowKey=row=>{
   if(row.dataset.playSpellGroup)return 'group:'+row.dataset.playSpellGroup;
   const id=row.querySelector('[data-play-read="'+kind+'"]')?.dataset.id;
   return id?kind+':'+id:undefined;
  };
  const mounted=[...current.children];
  if(!mounted.length)return false;
  const incoming=[...next.children];
  const known=new Map(mounted.map(row=>[rowKey(row),row]));
  const keys=incoming.map(rowKey);
  const incomingKeys=new Set(keys);
  if(known.has(undefined)||known.size!==mounted.length||
     keys.some(key=>!key)||incomingKeys.size!==keys.length)return false;
  const retained=keys.filter(key=>known.has(key));
  if(!allowRemoval&&(keys.length<=mounted.length||retained.length!==mounted.length))return false;
  const remaining=mounted.filter(row=>incomingKeys.has(rowKey(row)));
  if(retained.some((key,index)=>known.get(key)!==remaining[index]))return false;
  if(allowRemoval)for(const row of mounted){
   if(!incomingKeys.has(rowKey(row)))row.remove();
  }
  // Insert additions around the existing rows without moving their controls.
  let anchor=null;
  for(let index=incoming.length-1;index>=0;index--){
   const mountedRow=known.get(keys[index]);
   if(mountedRow)anchor=mountedRow;
   else{
    const added=incoming[index];
    SkazIcons.mount(added);
    current.insertBefore(added,anchor);
    anchor=added;
   }
  }
  return true;
 }

 // Resource commands change balances, casting controls and the recent note.
 // Keep the loaded rows and their hydrated artwork attached throughout the update.
 function updateResources(main,settled=false,removedItemId=''){
  if(owner!==SkazStorage.contextKey())return false;
  const screen=main.querySelector('.play-screen'),summon=activeSummon();
  if(summon)return screen?.dataset.playSummonId===summon.id;
  if(status==='idle'||(bookState!=='ready'&&inventoryState!=='ready'))return false;
  const root=document.getElementById('play-content');
  const lists=SkazStorage.playResourceLists({book:bookState==='ready',items:inventoryState==='ready'});
  if(!root||!screen||!lists)return false;

  key=SkazStorage.snapshotKey();
  if(bookState==='ready')book=lists.book;
  if(inventoryState==='ready')items=lists.items;
  const next=document.createElement('template');
  next.innerHTML=content(actorLevel(SkazStorage.sheet?.()));
  const fragment=next.content;
  const readRows=parent=>[...parent.querySelectorAll('[data-play-read]')];
  const currentRows=readRows(root),nextRows=readRows(fragment);
  const gone=removedItemId&&!nextRows.some(row=>row.dataset.playRead==='item'&&row.dataset.id===removedItemId)&&
   currentRows.find(row=>row.dataset.playRead==='item'&&row.dataset.id===removedItemId);
  const sameRows=(before,after)=>before.length===after.length&&before.every((row,index)=>
   row.dataset.playRead===after[index].dataset.playRead&&row.dataset.id===after[index].dataset.id);
  let sharedRows=gone?currentRows.filter(row=>row!==gone):currentRows;
  if(!sameRows(sharedRows,nextRows)){
   if(gone)return false;
   const byKind=(rows,kind)=>rows.filter(row=>row.dataset.playRead===kind);
   const currentItems=byKind(sharedRows,'item'),nextItems=byKind(nextRows,'item');
   if(sameRows(currentItems,nextItems)){
    if(!reconcilePlayRows(root,fragment,'spell'))return false;
   }else{
    // Undo may restore the last unit. Only the item list is allowed to grow here.
    if(nextItems.length!==currentItems.length+1||
       !sameRows(byKind(sharedRows,'spell'),byKind(nextRows,'spell')))return false;
    if(currentItems.length){
     if(!reconcilePlayRows(root,fragment,'item'))return false;
    }else if(!replaceItemSection(root,fragment))return false;
   }
   sharedRows=readRows(root);
   if(!sameRows(sharedRows,nextRows))return false;
  }

  if(gone){
   const item=gone.closest('.play-item');
   if(fragment.querySelector('[data-play-list=items]')){
    const replaceFocus=item?.contains(document.activeElement);
    item?.remove();
    if(replaceFocus)focusConsumables();
   }else if(!replaceItemSection(root,fragment))return false;
  }

  for(const [index,row] of sharedRows.entries()){
   const updated=nextRows[index];
   if(row.dataset.playRead==='spell'){
    patchActionName(row,updated);
    const concentrating=updated.classList.contains('is-concentrating');
    if(row.classList.contains('is-concentrating')!==concentrating){
     row.classList.toggle('is-concentrating',concentrating);
     row.querySelector('.play-concentration-marker')?.remove();
     if(concentrating)row.querySelector('.play-spell-level').before(updated.querySelector('.play-concentration-marker'));
    }
    replacePlayPart(row,updated,'.play-spell-copy');
    replacePlayPart(row.parentElement,updated.parentElement,'.play-casting-controls');
   }else{
    replacePlayPart(row,updated,'.play-item-copy');
    replacePlayPart(row.parentElement,updated.parentElement,'.play-action-command');
   }
  }
  replacePlayPart(root,fragment,'[data-play-spell-scope="all"]');
  replacePlayPart(root,fragment,'[data-play-recent]');
  SkazPlayPresentation.refreshActor(screen,actorView());
  renderChargeTracker();
  const pendingList=bookState==='pending'?'book':inventoryState==='pending'?'items':null;
  // Read missing entries after the write confirms their current revision.
  if(settled&&lists.status==='ready'&&
     ((pendingList&&readKey!==key)||bookState==='error'||inventoryState==='error')){
   void load(null,true);
  }else if(settled&&pendingList&&readKey!==key){
   if(pendingList==='book')bookState='error';
   else inventoryState='error';
   status='ready';
   refresh(pendingList);
  }
  return true;
 }
 function patchActionName(current,incoming){
  if(!current||!incoming)return;
  const name=incoming.getAttribute('aria-label');
  if(current.getAttribute('aria-label')===name)return;
  if(name===null)current.removeAttribute('aria-label');
  else current.setAttribute('aria-label',name);
 }
 function patchCastChoices(current,incoming){
  const picker=current.querySelector('[data-play-cast-select]');
  const nextPicker=incoming.querySelector('[data-play-cast-select]');
  if(!picker||!nextPicker)return false;
  const choices=[...current.querySelectorAll('[data-play-cast-level]')];
  const nextChoices=[...incoming.querySelectorAll('[data-play-cast-level]')];
  const options=[...picker.options],nextOptions=[...nextPicker.options];
  if(choices.length!==nextChoices.length||options.length!==nextOptions.length||
     choices.some((choice,index)=>choice.dataset.level!==nextChoices[index].dataset.level)||
     options.some((option,index)=>option.value!==nextOptions[index].value))return false;
  patchActionName(current.querySelector('.play-cast-levels'),incoming.querySelector('.play-cast-levels'));
  patchActionName(picker,nextPicker);
  if(picker.disabled!==nextPicker.disabled)picker.disabled=nextPicker.disabled;
  choices.forEach((choice,index)=>SkazUI.patchButton(choice,nextChoices[index]));
  options.forEach((option,index)=>{
   const updated=nextOptions[index],label=updated.getAttribute('aria-label');
   if(option.getAttribute('aria-label')!==label)option.setAttribute('aria-label',label);
   if(option.disabled!==updated.disabled)option.disabled=updated.disabled;
   if(option.defaultSelected!==updated.defaultSelected)option.defaultSelected=updated.defaultSelected;
  });
  if(picker.value!==nextPicker.value)picker.value=nextPicker.value;
  return true;
 }

 function replacePlayPart(current,updated,selector){
  const prior=current.querySelector(selector),next=updated.querySelector(selector);
  if(!prior||!next)return;
  // Compare the recent panel in the same decorated form as the mounted one.
  if(selector==='[data-play-recent]')SkazIcons.mount(next);
  if(prior.isEqualNode(next))return;
  if(prior.tagName==='BUTTON'&&next.tagName==='BUTTON'){SkazUI.patchButton(prior,next);return;}
  if(selector==='.play-casting-controls'){
   const command=prior.querySelector('[data-play-cast]'),nextCommand=next.querySelector('[data-play-cast]');
   if(command&&nextCommand){
    SkazUI.patchButton(command,nextCommand);
    if(patchCastChoices(prior,next))return;
    const choices=[...prior.children].filter(node=>node!==command);
    const nextChoices=[...next.children].filter(node=>node!==nextCommand);
    if(choices.length!==nextChoices.length||choices.some((choice,index)=>!choice.isEqualNode(nextChoices[index]))){
     for(const choice of choices)choice.remove();
     command.before(...nextChoices);
    }
    return;
   }
  }
  prior.replaceWith(next);
 }

 // A list response changes one section. Keep the already loaded peer and its artwork mounted.
 function patchPartialLoad(root,markup,changed){
  const side=root.querySelector('.play-side');
  if(!side)return false;
  const template=document.createElement('template');
  template.innerHTML=markup;
  const draft=template.content,draftSide=draft.querySelector('.play-side');
  const section=kind=>'[data-play-section="'+kind+'"]';
  const healthy=section(changed==='book'?'items':'book');
  const kept=root.querySelector(healthy),nextHealthy=draft.querySelector(healthy);
  const previous=root.querySelector(section(changed));
  const recent=side.querySelector('[data-play-recent]');
  if(!kept||!nextHealthy||!previous||!recent||!draftSide)return false;

  if(changed==='items'){
   const scopes=kept.querySelector('.play-spell-scopes');
   const link=scopes?.querySelector('#play-show-consumables');
   const nextLink=nextHealthy.querySelector('#play-show-consumables');
   if(link&&!nextLink)link.remove();
   else if(!link&&nextLink)scopes?.append(nextLink);
  }
  previous.remove();
  const top=draft.firstElementChild;
  if(top!==draftSide){
   const actual=top===nextHealthy?kept:top;
   if(actual.nextElementSibling!==side)root.insertBefore(actual,side);
  }
  let anchor=recent;
  for(const part of [...draftSide.children].slice(0,-1).reverse()){
   const actual=part===nextHealthy?kept:part;
   if(actual.nextElementSibling!==anchor)side.insertBefore(actual,anchor);
   anchor=actual;
  }
  return true;
 }

 function changeSpellScope(button){
  spellScope=button.dataset.playSpellScope;
  scrollPositions.spells=0;
  const section=button.closest?.('.play-spells');
  const list=section?.querySelector('[data-play-list="spells"]');
  if(list){
   const draft=document.createElement('template');
   draft.innerHTML=content(actorLevel(SkazStorage.sheet?.()));
   const updated=draft.content.querySelector('[data-play-list="spells"]');
   if(updated){
    if(!reconcilePlayRows(section,draft.content,'spell',{allowRemoval:true}))list.replaceChildren(...updated.childNodes);
    list.scrollTop=0;
    // Announce only a deliberate filter change, never background updates to cards.
    const feedback=section.querySelector('[data-spell-results]');
    if(feedback){
     const count=list.querySelectorAll('[data-play-read="spell"]').length;
     const label=spellScopes.find(([id])=>id===spellScope)?.[1];
     feedback.textContent=label+'. '+(count?'Показано заклинаний: '+count:noScopeResults);
    }
    for(const choice of section.querySelectorAll('[data-play-spell-scope]')){
     choice.setAttribute('aria-pressed',String(choice.dataset.playSpellScope===spellScope));
    }
    button.focus?.({preventScroll:true});
    return;
   }
  }
  refresh();
  document.querySelector?.('[data-play-spell-scope="'+spellScope+'"]')?.focus();
 }

 const spellScopesSelector='[data-play-list="scopes"]';
 const spellScopeViewports=new WeakMap();

 function measureSpellScopeViewport(list){
  const width=list.clientWidth;
  const overflowing=list.scrollWidth>width;
  const previous=spellScopeViewports.get(list);
  spellScopeViewports.set(list,{width,overflowing});
  return {width,overflowing,changed:previous?.width!==width||previous.overflowing!==overflowing};
 }

 function revealSpellScope(list,control=list.querySelector('[data-play-spell-scope][aria-pressed="true"]')){
  SkazUI.revealInlineControl(list,control,{includeOutline:true});
 }
 function rememberSpellScopeScroll(list){
  if(!list||list.scrollWidth<=list.clientWidth)return;
  scrollPositions.scopes={left:list.scrollLeft,width:list.clientWidth,scope:spellScope};
 }
 function captureSpellScopeScroll(root){
  if(owner===SkazStorage.contextKey())rememberSpellScopeScroll(root.querySelector(spellScopesSelector));
 }
 function restoreSpellScopeScroll(root){
  const list=root.querySelector(spellScopesSelector);
  if(!list)return;
  const {width,overflowing}=measureSpellScopeViewport(list);
  if(!overflowing)return;
  const saved=scrollPositions.scopes;
  list.scrollLeft=saved?.left||0;
  if(saved?.width===width&&saved.scope===spellScope)return;
  revealSpellScope(list);
 }

 function revealSpellScopeAfterResize(root){
  if(owner!==SkazStorage.contextKey())return;
  const list=root?.querySelector(spellScopesSelector);
  if(!list)return;
  const {changed,overflowing}=measureSpellScopeViewport(list);
  if(!changed||!overflowing)return;
  const focused=document.activeElement?.closest?.('button');
  revealSpellScope(list,focused&&list.contains(focused)?focused:undefined);
 }

 function refresh(changed=null){
  if(!active()||activeSummon()||key!==SkazStorage.snapshotKey())return;
  renderChargeTracker();
  const root=document.getElementById('play-content');
  if(!root)return;
  captureSpellScopeScroll(root);
  captureFocus();
  const markup=content(actorLevel(SkazStorage.sheet?.()));
  if(!changed||!patchPartialLoad(root,markup,changed))root.innerHTML=markup;
  restoreSpellScopeScroll(root);
  restoreFocus();
  document.querySelectorAll('[data-play-list]').forEach(list=>{
   const kind=list.dataset.playList;
   if(kind!=='scopes')list.scrollTop=scrollPositions[kind]||0;
  });
  // Inventory can add the consumables button after a review closed.
  if(typeof scheduleWorkspaceNotice==='function'&&document.querySelector('#toast.show[data-review-receipt="true"]'))scheduleWorkspaceNotice();
 }

 let readKey=null;
 async function load(retryButton=null,keepReady=false){
  if(retryButton&&(status==='loading'||status==='retrying'))return;
  const token=++serial,captured=key;
  readKey=captured;
  if(SkazStorage.sheetSaveStatus?.()&&bookState!=='ready'&&inventoryState!=='ready'){
   status='waiting-sheet';
   refresh();
   return;
  }
  const couldReadSnapshot=()=>SkazStorage.playResourceLists({book:true,items:false})||
    SkazStorage.playResourceLists({book:false,items:true});
  if(bookState!=='ready'&&inventoryState!=='ready'&&SkazStorage.resourceReadPending?.()&&!couldReadSnapshot()){
   status='waiting-resource';
   refresh();
   return;
  }
  const partial=keepReady||(status==='ready'&&(bookState==='error'||inventoryState==='error'));
  const retrying=keepReady?status==='retrying':partial;
  const contentRoot=document.getElementById('play-content');
  const focusAnchor=(retryButton&&document.activeElement===retryButton||keepReady&&retrying&&document.activeElement===contentRoot)?contentRoot:null;
  const requests=[];
  if(!partial||bookState!=='ready'){bookState='pending';book=[];requests.push(['book',()=>SkazStorage.spellbookData()]);}
  if(!partial||inventoryState!=='ready'){inventoryState='pending';items=[];requests.push(['items',()=>SkazStorage.inventoryData()]);}
  status=retrying?'retrying':'loading';
  if(!keepReady)refresh(partial?requests[0][0]:null);
  if(focusAnchor&&document.activeElement===document.body)focusAnchor.focus({preventScroll:true});

  const retryItems=retryButton&&focusAnchor&&partial&&bookState==='ready'&&inventoryState==='pending';
  const retryScroll=retryItems?globalThis.scrollY:undefined;
  await Promise.all(requests.map(async ([kind,read])=>{
   let entries=null,invalidSnapshot=false;
   try{
    const data=await read();
    if(Array.isArray(data?.entries))entries=data.entries;
   }catch(error){invalidSnapshot=[401,403,404,409].includes(error?.status);}
   if(token!==serial||captured!==SkazStorage.snapshotKey()||status==='error')return;
   if(!active()){status='idle';return;}
   const hasReadyPeer=kind==='book'?inventoryState==='ready':bookState==='ready';
   if(invalidSnapshot){
    book=[];items=[];bookState=inventoryState='error';
   }else if(kind==='book'){
    book=entries??[];bookState=entries?'ready':'error';
   }else{
    items=entries??[];inventoryState=entries?'ready':'error';
   }
   if(bookState!=='pending'&&inventoryState!=='pending'){
    status=bookState==='error'&&inventoryState==='error'?'error':'ready';
   }
   const returnToItems=retryItems&&entries&&document.activeElement===focusAnchor&&globalThis.scrollY===retryScroll;
   refresh(hasReadyPeer&&!invalidSnapshot?kind:null);
   if(returnToItems&&document.activeElement===focusAnchor&&!document.getElementById('dialog')?.open)focusConsumables();
   if(bookState==='ready'&&!retryButton&&!keepReady&&['play-content','play-actions-title'].includes(document.activeElement?.id)){
    revealLoadedCastingFilters(document.activeElement);
   }
   if(status!=='loading'&&status!=='retrying'&&(bookState==='error'||inventoryState==='error')&&
      focusAnchor&&document.activeElement===focusAnchor&&(!retryItems||globalThis.scrollY===retryScroll)){
    document.getElementById('play-retry')?.focus({preventScroll:true});
   }
  }));
 }


 function findSpell(chooseSpell,focusReturn,{title='Добавить заклинание'}={}){
  const captured=SkazStorage.snapshotKey(),openedPage=page,instance=++searchSerial;
  const openedRoute=typeof routeVersion==='number'?routeVersion:null;
  const searchHint='Введи название заклинания.';
  let request=0,results=[],submittedQuery='';
  const valid=()=>instance===searchSerial&&page===openedPage&&captured===SkazStorage.snapshotKey()&&
   (openedRoute===null||openedRoute===routeVersion);
  modal(`<section id="play-search-panel" class="catalog-picker" data-close-on-route-change><h2>${escape(title)}</h2><form id="play-search-form"><label for="play-search-query">Название RU / EN</label><input id="play-search-query" type="search" maxlength="200"><button type="submit">Найти</button></form><div id="play-search-feedback" class="play-search-feedback catalog-picker-results"><div id="play-search-status" role="status"></div><div id="play-search-results"></div></div></section>`,{focusReturn});
  const panel=document.getElementById('play-search-panel');
  const field=document.getElementById('play-search-query');
  field.focus({preventScroll:true});
  field.onkeydown=event=>{
   if(event.key!=='Escape'||event.isComposing||event.defaultPrevented)return;
   // The native search field consumes Escape to clear its text before the dialog can close.
   event.preventDefault();
   closeModal();
  };
  const list=document.getElementById('play-search-results');
  const status=document.getElementById('play-search-status');
  const feedback=document.getElementById('play-search-feedback');
  const clearResults=message=>{
   results=[];
   list.innerHTML='';
   feedback.scrollTop=0;
   status.className='';
   status.textContent=message;
  };
  field.oninput=()=>{
   const query=field.value.trim();
   if(!submittedQuery||query===submittedQuery)return;
   ++request;
   clearResults(query?'Запрос изменён. Нажми «Найти».':searchHint);
  };
  const paintResults=()=>{
   status.className='visually-hidden';
   status.textContent=`Показано результатов: ${results.length}.`;
   list.innerHTML=results.map((entry,index)=>`<button type="button" class="play-row play-spell-choice" data-play-search-result="${index}"><strong>${escape(entry.name.ru)}</strong> <small>${SkazUI.spellIdentityMarkup(entry)}</small></button>`).join('');
   const buttons=document.querySelectorAll('[data-play-search-result]');
   for(const button of buttons)button.onclick=()=>{
    const index=Number(button.dataset.playSearchResult);
    const entry=results[index];
    if(!entry||!valid()||field.value.trim()!==submittedQuery)return;
    ++request;
    const returnToSearch=SkazUI.dialogReturn(panel,button,valid,{scrollRegion:feedback});
    chooseSpell(entry,returnToSearch);
   };
  };
  status.textContent=searchHint;
  const form=document.getElementById('play-search-form');
  form.onsubmit=async event=>{
   event.preventDefault();
   const submitted=field.value.trim();
   if(!valid()||!submitted)return;
   // When only one row fits above the keyboard, close it before showing results.
   if(document.activeElement===field&&document.getElementById('dialog')?.getAttribute('data-catalog-picker-viewport')==='compact'){
    form.querySelector('button[type=submit]')?.focus({preventScroll:true});
   }
   const token=++request;
   submittedQuery=submitted;
   clearResults('Ищем…');
   let found;
   try{
    const params=new URLSearchParams({q:submitted,kind:'spell',limit:'8'});
    const response=await fetch('/api/catalog?'+params,{cache:'no-store',signal:AbortSignal.timeout(10000)});
    if(!response.ok)throw Error();
    const data=await response.json();
    if(Array.isArray(data.entries))found=data.entries.filter(entry=>entry.kind==='spell');
   }catch{
    found=undefined;
   }
   if(token!==request||!valid()||!document.getElementById('dialog')?.open||list!==document.getElementById('play-search-results'))return;
   if(field.value.trim()!==submitted){
    status.textContent='Запрос изменён. Нажми «Найти».';
    return;
   }
   if(!found){
    status.textContent='Поиск недоступен. Повтори запрос.';
    return;
   }
   results=found;
   if(results.length)paintResults();
   else status.textContent='Ничего не найдено. Измени название.';
  };
 }
 function previewConsumables(event){
  if(!event.target.closest?.('#play-show-consumables')||!active()||owner!==SkazStorage.contextKey())return;
  if(typeof SkazArt==='undefined'||navigator.connection?.saveData)return;
  const items=document.querySelectorAll('.play-consumables .play-item:nth-child(-n+2) [data-skaz-art]');
  for(const item of items)SkazArt.previewThumbnail(item);
 }
 document.addEventListener('pointerover',previewConsumables);
 document.addEventListener('focusin',previewConsumables);
 document.addEventListener('focusin',event=>{
  const button=event.target;
  if(button.matches?.('[data-play-spell-scope]:focus-visible')){
   SkazUI.revealInlineControl(button.closest(spellScopesSelector),button);
  }
  if(button.matches?.('.play-actions :is(button, select, summary):focus-visible')){
   requestAnimationFrame(()=>{
    if(active()&&document.activeElement===button)revealAboveWorkspaceDock(button);
   });
  }
 });
 document.addEventListener('scroll',event=>{
  const list=event.target,kind=list.dataset?.playList;
  if(!active()||owner!==SkazStorage.contextKey())return;
  if(kind==='scopes')rememberSpellScopeScroll(list);
  if(kind==='spells'||kind==='items')scrollPositions[kind]=list.scrollTop;
 },true);
 document.addEventListener('change',event=>{
  const input=event.target,id=input.dataset?.playCastSelect;
  if(id&&active()&&key===SkazStorage.snapshotKey())changeCastLevel(id,Number(input.value),input);
 });
 document.addEventListener('click',async event=>{const b=event.target.closest('button');if(!b)return;if(b.dataset.playMode){closeModal();go(b.dataset.playMode==='play'?'play':'hero');return;}if(!active())return;if(battleClick(b))return;if(activeSummon())return;if(b.id==='play-checks'){SkazCharacterSheet.checks();return;}if(key!==SkazStorage.snapshotKey())return;if(spellScopes.some(([id])=>id===b.dataset.playSpellScope)){changeSpellScope(b);return;}if(b.id==='play-retry'){void load(b);return;}
  if(b.id==='play-show-consumables'){
   consumablesTarget()?.focus();return;
  }
  if(['spells','inventory'].includes(b.dataset.playPrepare)){go(b.dataset.playPrepare,null,{focusDestination:'preparation'});return;}
  if(b.dataset.playCastLevel){if(changeCastLevel(b.dataset.playCastLevel,Number(b.dataset.level),b))b.focus?.({preventScroll:true});return;}
  if(b.dataset.playCast){const item=book.find(x=>x.catalogId===b.dataset.playCast);if(item&&SkazStorage.canResource?.())openCast(item,b);return;}
  if(b.dataset.playRead){
   const readingSpell=b.dataset.playRead==='spell';
   const item=(readingSpell?book:items).find(x=>x.catalogId===b.dataset.id),captured=key;
   const spellFactsLevel=readingSpell?actorLevel(SkazStorage.sheet?.()):undefined;
   if(item)SkazCatalog.readSnapshot(item.entry,closeModal,()=>active()&&captured===SkazStorage.snapshotKey(),'К игре',{focusReturn:b,spellFactsLevel});
  }
  if(b.dataset.playCharges){
   const item=items.find(x=>x.catalogId===b.dataset.playCharges);
   if(item){
    go('inventory');
    SkazStorage.editCharges(item,{focusReturn:document.getElementById('inventory-page')});
   }
   return;
  }
  if(b.dataset.playSpend){const item=items.find(x=>x.catalogId===b.dataset.playSpend);if(!item)return;try{await SkazStorage.spendInventoryOne(item,key);}catch(error){toast(error.message);}}
 });
 return {updateSelectionNotice,actorIdentity,actorView,reserveActorHeight,view,manageSummons,revealSummonSources,returnToCasting,canSummonEntry,addCatalogSummon,summonActive:()=>Boolean(activeSummon()),updateResources,mode,remember,castingGroup,inSpellScope,spellSummary,focusSelector,captureFocus,restoreFocus,captureResourceScroll,restoreResourceScroll,captureSpellScopeScroll,restoreSpellScopeScroll,revealSpellScopeAfterResize,findSpell};
})();
