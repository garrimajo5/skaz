// Server-gated integration. Commands and selections exist only in this dialog.
const SkazClassAdvancementShell=(()=>{
 const mounted=new Set(),scope=()=>SkazStorage.advancementScope?.();
 const same=(a,b)=>a&&b&&a.identity===b.identity&&a.viewId===b.viewId&&a.characterId===b.characterId&&a.sessionId===b.sessionId;
 function sweep(){
  const current=scope(),dialogOpen=document.getElementById('dialog')?.open;
  for(const item of mounted){
   const sameScope=same(item.scope,current);
   if(!sameScope||!item.root.isConnected||!dialogOpen)item.destroy({finishWrite:sameScope});
  }
 }
 async function open(){
  const captured=scope();
  if(!captured)return toast('Повышение сейчас недоступно. Сначала сохрани изменения героя.');
  modal('<p id="class-advancement-overline" class="overline" hidden>Развитие персонажа · D&D 2014</p><h2 id="class-advancement-title">Повышение уровня · 2014</h2><div id="class-advancement-host" data-fit-dialog-viewport data-close-on-route-change></div>');
  const root=document.getElementById('class-advancement-host');
  let draftNotice;
  if(typeof hasSheetNumberChanges==='function'&&hasSheetNumberChanges()){
   draftNotice=document.createElement('p');
   draftNotice.id='advancement-sheet-draft';
   draftNotice.className='small';
   draftNotice.setAttribute('role','status');
   draftNotice.textContent='Расчёт по сохранённым характеристикам. Чтобы учесть черновик, закрой окно и сохрани лист.';
   root.before(draftNotice);
  }
  const status=document.createElement('p');
  status.setAttribute('role','status');
  status.className='advancement-picker-status';
  const pendingStatus=document.createElement('span');
  pendingStatus.className='visually-hidden';
  pendingStatus.setAttribute('role','status');
  const steps=document.createElement('ol');
  steps.className='advancement-steps';
  steps.setAttribute('aria-label','Этапы повышения');
  steps.setAttribute('role','list');
  steps.hidden=true;
  const ordinarySteps=[['class','Класс'],['changes','Изменения'],['review','Итог']];
  const multiclassSteps=[['class','Класс'],['changes','Хиты и умения'],['spells','Заклинания'],
   ['abilities','Характеристики и черты'],['review','Итог']];
  let stepItems;
  function setSteps(labels){
   stepItems=new Map(labels.map(([key,label])=>{
    const entry=document.createElement('li');
    entry.textContent=label;
    return [key,entry];
   }));
   steps.replaceChildren(...stepItems.values());
  }
  function showStep(step){
   for(const [key,entry] of stepItems){
    if(key===step)entry.setAttribute('aria-current','step');
    else entry.removeAttribute('aria-current');
   }
  }
  setSteps(ordinarySteps);
  root.append(status,pendingStatus,steps);
  function announceWaiting(button,label){
   SkazClassAdvancement.setButtonWaiting(button,label);
   pendingStatus.textContent=label||'';
  }
  let closed=false,editor=null,loading=false,writing=false,detachedReceipt=false,refreshOnClose=false,releaseSession;
  const currentScope=()=>same(captured,scope());
  const transport=SkazClassAdvancementTransport.create({scope:captured,isCurrent:currentScope});
  function refreshClosedSheet(){
   if(!refreshOnClose||!currentScope())return;
   refreshOnClose=false;
   void SkazStorage.refreshAfterAdvancement();
  }
  const item={root,scope:captured,destroy({finishWrite=false}={}){
   if(closed)return;
   closed=true;
   detachedReceipt=finishWrite&&writing;
   if(!finishWrite)refreshOnClose=false;
   transport.destroy({keepReceipt:detachedReceipt});
   editor?.destroy();
   releaseExit();
   mounted.delete(item);
   root.replaceChildren();
   if(!detachedReceipt){
    releaseSession?.();
    refreshClosedSheet();
   }
  }};
  const releaseExit=SkazPrivateExit.register(root,()=>editor?.writeUnconfirmed===true,
   ()=>root.querySelector('button[data-advancement-recovery-action]:not([hidden]):not([disabled])')?.focus());
  mounted.add(item);
  releaseSession=SkazPersonalArtSession.register(()=>{
   detachedReceipt=false;
   refreshOnClose=false;
   if(closed)transport.destroy();
   else item.destroy();
  });
  const wantsFocus=origin=>document.activeElement===origin||document.activeElement===document.body;
  const manualAvailable=()=>SkazStorage.profileEditorsAvailable?.()!==false;
  function pickerAction(label,openEditor,requiresProfile=false){
   const button=document.createElement('button');
   button.type='button';
   button.textContent=label;
   button.onclick=()=>{
    if(!closed&&!loading&&same(captured,scope())&&(!requiresProfile||manualAvailable()))openEditor();
   };
   return button;
  }

  const profileAction=(label,openEditor)=>pickerAction(label,openEditor,true);
  async function sendReceipt(write){
   refreshOnClose=true;
   writing=true;
   try{
    const result=await write();
    if(detachedReceipt&&currentScope()&&SkazStorage.acceptAdvancement(result))refreshOnClose=false;
    return result;
   }finally{
    writing=false;
    if(closed){releaseSession?.();refreshClosedSheet();}
   }
  }
  function wizardHeader(mode,labels){
   const title=document.getElementById('class-advancement-title');
   const overline=document.getElementById('class-advancement-overline');
   const dialog=document.getElementById('dialog');
   title.textContent='Следующая глава твоей истории';
   overline.hidden=false;
   dialog.setAttribute('data-class-advancement',mode);
   setSteps(labels);
   const summary=document.createElement('div');
   summary.className='advancement-wizard-summary';
   const hero=document.createElement('span');
   hero.textContent=state.profile.name;
   const level=document.createElement('span');
   summary.append(hero,level);
   return {summary,level,title,overline,dialog};
  }
  function showMulticlass(info,focusInitialStep=true,preferredEntry=null){
   if(editor?.pending||closed)return;
   editor?.destroy();
   const host=document.createElement('div');
   host.className='advancement-wizard';
   const {summary,level,title,overline,dialog}=wizardHeader('multiclass',multiclassSteps);
   root.replaceChildren(summary,steps,host);
   steps.hidden=false;
   editor=SkazMulticlassAdvancement.mount(host,{
    info,preferredEntry,draftNotice,transport:{classes:()=>transport.classes(),multiclassPlan:(...args)=>transport.multiclassPlan(...args),
     sendMulticlass:(...args)=>sendReceipt(()=>transport.sendMulticlass(...args))},
    onStep:(step,currentLevel)=>{
     if(draftNotice&&step!=='class'&&root.contains(draftNotice))root.before(draftNotice);
     showStep(step);
     level.textContent=Number.isInteger(currentLevel)?'Уровень '+currentLevel+' → '+(currentLevel+1):'';
    },isCurrent:()=>!closed&&currentScope(),
    onManual:manualAvailable()?()=>SkazCharacterSheet.edit({focusLevel:true}):null,
    onPlanError:(message,dialogAction)=>toast(message,undefined,{error:true,inDialog:true,dialogTop:true,dialogAction}),
    onSingle:({restorePicker=false}={})=>{
     if(draftNotice)root.before(draftNotice);
     editor?.destroy();
     editor=null;
     title.textContent='Повышение уровня · 2014';
     overline.hidden=true;
     dialog.setAttribute('data-class-advancement','');
     setSteps(ordinarySteps);
     root.replaceChildren(status,pendingStatus,steps);
     void loadClasses(!restorePicker);
    },
    focusInitialStep,
    onStepFocus:()=>revealWorkspaceDialogControl({advancementStep:true}),
    onWriteSettled:SkazPrivateExit.dismissSettled,
    onLevelsChanged:()=>{refreshOnClose=true;},
    onAccepted:(result,kind)=>{
     if(!currentScope()||!SkazStorage.acceptAdvancement(result))throw Error('Не удалось обновить сохранённый лист.');
     refreshOnClose=false;
     if(kind==='raise'||kind==='enter'){
      closeModal();
      const review=SkazStorage.slotReviewCount?.()&&SkazStorage.canBindSlots?.();
      if(!document.getElementById('dialog')?.open)toast('Уровень '+result.characterSheet.level+' сохранён'+
       (review?'. Проверь остаток в «Магия → Сверить ячейки».':''));
     }
    },
   });
  }
  let retryClasses;
  async function loadClasses(singleOnly=false){
   if(closed||loading||!same(captured,scope()))return;
   const origin=document.activeElement;
   loading=true;
   const retry=retryClasses;
   if(retry)announceWaiting(retry,'Загружаю классы…');
   else status.textContent='Загружаю список классов…';
   try{
    const info=await transport.classes();
    if(closed||!same(captured,scope()))return;
    retryClasses?.remove();
    retryClasses=null;
    if(!singleOnly&&info.multiclass&&(info.automaticRestriction||info.multiclass.rows.length)){
     showMulticlass(info,wantsFocus(origin));
     return;
    }
    const manual=profileAction('Изменить уровни вручную',()=>SkazCharacterSheet.edit({focusLevel:true}));
    manual.hidden=!manualAvailable();
    if(info.automaticRestriction||!info.ready){
     const missing=info.missingProfileParts;
     const needsSheet=missing.includes('sheet');
     const needsStats=missing.includes('stats');
     const fields=needsSheet?(needsStats?'класс, уровень и характеристики':'класс и уровень'):'характеристики';
     status.textContent=info.automaticRestriction||'Перед повышением сохрани '+fields+'.';
     if(manual.hidden){
      status.textContent+=' Редактор листа сейчас недоступен.';
      status.tabIndex=-1;
      if(wantsFocus(origin))status.focus?.();
      return;
     }
     const buttons=info.automaticRestriction?[manual]:[];
     if(!info.automaticRestriction){
      if(needsSheet)buttons.push(profileAction('Заполнить класс и уровень',()=>SkazCharacterSheet.edit({focusClass:true})));
      if(needsStats)buttons.push(profileAction('Заполнить характеристики',()=>{
       if(typeof resumeSheetStats==='function'&&resumeSheetStats())return;
       SkazStorage.editStats({focusFirstAbility:true});
      }));
     }
     if(buttons.length){
      const actions=document.createElement('div');
      actions.className='dialog-actions';
      buttons[0].className='primary';
      actions.append(...buttons);
      root.append(actions);
      if(wantsFocus(origin))buttons[0].focus?.();
     }
     return;
    }
    const capped=info.level>=20;
    const knownClass=info.sheetClass;
    const listed=info.classes.some(entry=>entry.slug===knownClass?.slug);
    const unsupported=!!knownClass&&!listed&&!info.classId;
    const preferManual=unsupported&&!capped&&!manual.hidden;
    const {summary,level,title}=wizardHeader('single',ordinarySteps);
    if(capped)title.textContent='Умения класса · 2014';
    level.textContent='Уровень '+info.level+(capped?'':' → '+(info.level+1));
    steps.hidden=capped;
    showStep('class');
    status.textContent='';
    const question=document.createElement('h3');
    question.className='advancement-class-question';
    const grid=document.createElement('div');
    grid.className='advancement-class-grid';
    grid.setAttribute('role','radiogroup');
    root.replaceChildren(status,pendingStatus,summary,steps,question);
    const suggested=info.classId||(listed?knownClass.slug:'');
    const canAdd=!capped&&info.multiclass&&!singleOnly;
    const offerEntry=canAdd&&suggested&&info.multiclass.classes.some(entry=>entry.slug===suggested);
    const hint=document.createElement('p');
    hint.className='muted';
    root.append(hint,grid);
    const choices=info.classes.filter(entry=>!info.classId||entry.slug===info.classId);
    choices.sort((a,b)=>Number(b.slug===suggested)-Number(a.slug===suggested));
    const ordinary=choices.map(entry=>({
     value:entry.slug,label:entry.name.ru,
     description:(entry.slug===suggested?'Текущий класс':capped?'Справка':'Класс листа')+' · '+info.level+(capped?'':' → '+(info.level+1))
    }));
    let radios=[],showChoice=()=>{},correcting=false;
    const selection=()=>radios.find(radio=>radio.checked);
    function focusChoice(){
     const radio=selection()??radios[0];
     if(!radio||radio.disabled)confirm.focus();
     else{
      radio.focus();
      revealWorkspaceDialogControl({advancementStep:true});
     }
    }
    function drawChoices(){
     const withEntry=offerEntry&&!correcting;
     const options=withEntry?[ordinary[0],...SkazMulticlassAdvancement.entryOptions(info.multiclass,[suggested])]:ordinary;
     question.textContent=correcting?'Какой класс указан в листе?':capped?'Класс для просмотра':'В каком классе получить уровень?';
     grid.setAttribute('aria-label',question.textContent);
     hint.textContent=withEntry?'Новый класс начнётся с первого уровня. Сначала сверим текущий класс и его уровень.':
      correcting?'Исправление относится ко всем текущим уровням. Второй класс не добавится.':
      canAdd?'Для мультикласса выбери «Добавить класс».':'';
     hint.hidden=!hint.textContent;
     grid.replaceChildren();
     radios=options.map(option=>{
      const radio=SkazMulticlassAdvancement.classOption(grid,option,option.value===suggested,()=>showChoice());
      radio.disabled=!!info.classId&&!withEntry;
      return radio;
     });
     showChoice();
    }
    let confirm;
    if(knownClass&&!info.classId){
     const choiceNotice=document.createElement('p');
     choiceNotice.className='muted advancement-picker-status';
     choiceNotice.setAttribute('role','status');
     const unavailable=unsupported
      ? (info.level>=20?'Справка класса «'+knownClass.name+'» пока недоступна.'
         : preferManual?'Повышение класса «'+knownClass.name+'» доступно вручную.'
         : 'Автоматическое повышение класса «'+knownClass.name+'» пока недоступно.')
      : '';
     showChoice=()=>{
      const value=selection()?.value??'';
      if(value.startsWith('enter:')){choiceNotice.textContent='Требования к классам появятся после сверки.';return;}
      const name=info.classes.find(entry=>entry.slug===value)?.name.ru;
      const mismatch=SkazClassAdvancement.classMismatchNotice(knownClass,value,name);
      choiceNotice.textContent=value?(mismatch||'Класс из листа.'):unavailable;
      manual.className=preferManual&&!value?'primary':'';
      confirm.className=preferManual&&!value?'':'primary';
     };
     root.append(choiceNotice);
    }
    const actions=document.createElement('div');
    actions.className='dialog-actions';
    actions.append(manual);
    if(offerEntry&&!info.classId){
     const toggle=pickerAction('Исправить класс листа',()=>{
      correcting=!correcting;
      toggle.textContent=correcting?'Вернуться к повышению':'Исправить класс листа';
      drawChoices();
      focusChoice();
     });
     actions.append(toggle);
    }else if(canAdd&&!offerEntry)actions.append(pickerAction('Добавить класс',()=>showMulticlass(info)));
    root.append(actions);
    if(capped){
     confirm=document.createElement('button');
     confirm.type='button';
     confirm.className='primary';
     confirm.textContent='Показать умения';
     actions.append(confirm);
    }else{
     confirm=SkazMulticlassAdvancement.navigationRow(root,1,ordinarySteps.length,null,null,'Далее →');
     confirm.parentElement.setAttribute('data-advancement-class-navigation','');
    }
    confirm.setAttribute('aria-label',confirm.textContent);
    drawChoices();
    const picker=[...root.children];
    let planHost,planClass;
    const showPicker=()=>{
     if(closed||loading||editor?.pending||!same(captured,scope()))return;
     root.replaceChildren(...picker);
     showStep('class');
     status.textContent='Черновик сохранится при возврате к тому же классу. Открытие другого класса сбросит черновик.';
     focusChoice();
    };
    if(wantsFocus(origin))preferManual?manual.focus():focusChoice();
    confirm.onclick=async()=>{
     if(loading||closed||!same(captured,scope()))return;
     const classId=selection()?.value;
     if(!classId){
      status.textContent='Выбери класс перед продолжением.';
      focusChoice();
      return;
     }
     if(classId.startsWith('enter:')){
      showMulticlass(info,true,classId.slice('enter:'.length));
      return;
     }
     const originalFocus=document.activeElement;
     if(editor&&classId===planClass){
      root.replaceChildren(summary,steps,planHost);
      showStep(editor.step??'changes');
      if(wantsFocus(originalFocus))root.querySelector('[data-advancement-plan]')?.focus();
      return;
     }
     loading=true;
     announceWaiting(confirm,'Загружаю план…');
     const controls=[...radios,...actions.children].filter(button=>button!==confirm&&!button.disabled);
     for(const control of controls)control.disabled=true;
     try{
      const first=await transport.plan(classId);
      if(closed||!same(captured,scope()))return;
      const nextHost=document.createElement('div');
      nextHost.setAttribute('data-advancement-editor','');
      let initial=first;
      const nextEditor=await SkazClassAdvancement.mount(nextHost,{
       onStep:step=>{if(planHost===nextHost&&!closed)showStep(step);},
       load:()=>{
        if(initial){const value=initial;initial=null;return Promise.resolve(value);}
        return transport.plan(classId);
       },
       preview:command=>transport.preview(command),
       onBack:!info.classId?showPicker:undefined,
       onManual:!info.classId&&manualAvailable()?manual.onclick:undefined,
       send:(body,kind)=>sendReceipt(()=>transport.send(body,kind)),
       onWriteSettled:SkazPrivateExit.dismissSettled,
       onSaved:result=>{
        if(!same(captured,scope()))return;
        if(!SkazStorage.acceptAdvancement(result))throw Error('Не удалось обновить сохранённый лист.');
        refreshOnClose=false;
        closeModal();
        if(!document.getElementById('dialog')?.open)toast('Уровень '+result.characterSheet.level+' сохранён');
       }
      });
      if(closed||!same(captured,scope())){
       nextEditor.destroy();
       return;
      }
      if(nextEditor.initialError){
       nextEditor.destroy();
       throw Error(SkazClassAdvancementTransport.incompletePlanMessage);
      }
      editor?.destroy();
      editor=nextEditor;
      planHost=nextHost;
      planClass=classId;
      root.replaceChildren(summary,steps,planHost);
      showStep(editor.step??'changes');
      if(wantsFocus(originalFocus))root.querySelector('[data-advancement-plan]')?.focus();
     }catch(error){
      if(!closed&&same(captured,scope())){
       status.textContent=error.message;
      }
     }finally{
      loading=false;
      announceWaiting(confirm);
      if(!closed&&same(captured,scope())){
       for(const control of controls)control.disabled=false;
      }
     }
    };
   }catch(error){
    if(closed||!same(captured,scope()))return;
    if(!status.isConnected)root.prepend(status);
    status.textContent=error.message;
    if(!retryClasses){
     retryClasses=document.createElement('button');
     retryClasses.type='button';
     retryClasses.textContent='Повторить загрузку классов';
     retryClasses.setAttribute('aria-label',retryClasses.textContent);
     retryClasses.onclick=()=>loadClasses(singleOnly);
     root.append(retryClasses);
    }
    if(wantsFocus(origin))retryClasses.focus?.();
   }finally{
    loading=false;
    if(retry)announceWaiting(retry);
   }
  }
  await loadClasses();
 }
 if(typeof MutationObserver!=='undefined')new MutationObserver(sweep).observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['open']});
 document.addEventListener('click',e=>{if(e.target.closest?.('#advance-class'))void open();});
 return {open,sweep};
})();
