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
  function profileAction(label,openEditor){
   const button=document.createElement('button');
   button.type='button';
   button.textContent=label;
   button.onclick=()=>{
    if(!closed&&!loading&&same(captured,scope())&&manualAvailable())openEditor();
   };
   return button;
  }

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
  function showMulticlass(info,focusInitialStep=true){
   if(editor?.pending||closed)return;
   editor?.destroy();
   const host=document.createElement('div');
   host.className='advancement-wizard';
   const title=document.getElementById('class-advancement-title');
   const overline=document.getElementById('class-advancement-overline');
   const dialog=document.getElementById('dialog');
   title.textContent='Следующая глава твоей истории';
   overline.hidden=false;
   dialog.setAttribute('data-class-advancement','multiclass');
   setSteps(multiclassSteps);
   const summary=document.createElement('div');
   summary.className='advancement-wizard-summary';
   const hero=document.createElement('span');
   hero.textContent=state.profile.name;
   const level=document.createElement('span');
   summary.append(hero,level);
   root.replaceChildren(summary,steps,host);
   steps.hidden=false;
   editor=SkazMulticlassAdvancement.mount(host,{
    info,transport:{classes:()=>transport.classes(),multiclassPlan:(...args)=>transport.multiclassPlan(...args),
     sendMulticlass:(...args)=>sendReceipt(()=>transport.sendMulticlass(...args))},
    onStep:(step,currentLevel)=>{
     showStep(step);
     level.textContent=Number.isInteger(currentLevel)?'Уровень '+currentLevel+' → '+(currentLevel+1):'';
    },isCurrent:()=>!closed&&currentScope(),
    onManual:manualAvailable()?()=>SkazCharacterSheet.edit({focusLevel:true}):null,
    onPlanError:(message,dialogAction)=>toast(message,undefined,{error:true,inDialog:true,dialogTop:true,dialogAction}),
    onSingle:()=>{
     editor?.destroy();
     editor=null;
     title.textContent='Повышение уровня · 2014';
     overline.hidden=true;
     dialog.setAttribute('data-class-advancement','');
     setSteps(ordinarySteps);
     root.replaceChildren(status,pendingStatus,steps);
     void loadClasses(true);
    },
    focusInitialStep,
    onStepFocus:()=>revealWorkspaceDialogControl({advancementStep:true}),
    onWriteSettled:SkazPrivateExit.dismissSettled,
    onAccepted:(result,kind)=>{
     if(!currentScope()||!SkazStorage.acceptAdvancement(result))throw Error('Не удалось обновить сохранённый лист.');
     refreshOnClose=false;
     if(kind==='raise'||kind==='enter'){
      closeModal();
      if(!document.getElementById('dialog')?.open)toast('Уровень '+result.characterSheet.level+' сохранён');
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
      if(needsStats)buttons.push(profileAction('Заполнить характеристики',()=>SkazStorage.editStats({focusFirstAbility:true})));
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
    steps.hidden=info.level>=20;
    showStep('class');
    if(info.level>=20){
     const title=document.getElementById('class-advancement-title');
     if(title)title.textContent='Умения класса · 2014';
    }
    status.textContent='';
    const label=document.createElement('label');
    label.className='advancement-field';
    label.textContent=info.level>=20?'Класс для просмотра':'Класс для повышения';
    const select=document.createElement('select');
    label.append(select);
    root.append(label);
    const empty=document.createElement('option');
    empty.value='';
    empty.textContent='Выбери свой класс';
    select.append(empty);
    for(const entry of info.classes){
     const option=document.createElement('option');
     option.value=entry.slug;
     option.textContent=entry.name.ru;
     select.append(option);
    }
    const knownClass=info.sheetClass;
    const listed=info.classes.some(entry=>entry.slug===knownClass?.slug);
    const unsupported=!!knownClass&&!listed&&!info.classId;
    const preferManual=unsupported&&info.level<20&&!manual.hidden;
    select.value=info.classId||(listed?knownClass.slug:'');
    select.disabled=!!info.classId;
    const confirm=document.createElement('button');
    confirm.type='button';
    confirm.className='primary';
    confirm.textContent=info.level>=20?'Показать умения':'Продолжить с этим классом';
    confirm.setAttribute('aria-label',confirm.textContent);
    if(knownClass&&!info.classId){
     const choiceNotice=document.createElement('p');
     choiceNotice.className='muted advancement-picker-status';
     choiceNotice.setAttribute('role','status');
     const unavailable=unsupported
      ? (info.level>=20?'Справка класса «'+knownClass.name+'» пока недоступна.'
         : preferManual?'Повышение класса «'+knownClass.name+'» доступно вручную.'
         : 'Автоматическое повышение класса «'+knownClass.name+'» пока недоступно.')
      : '';
     const showChoice=()=>{
      const name=info.classes.find(entry=>entry.slug===select.value)?.name.ru;
      const mismatch=SkazClassAdvancement.classMismatchNotice(knownClass,select.value,name);
      choiceNotice.textContent=select.value?(mismatch||'Класс из листа.'):unavailable;
      manual.className=preferManual&&!select.value?'primary':'';
      confirm.className=preferManual&&!select.value?'':'primary';
     };
     showChoice();
     select.addEventListener('change',showChoice);
     root.append(choiceNotice);
    }
    const actions=document.createElement('div');
    actions.className='dialog-actions';
    actions.append(confirm,manual);
    if(info.multiclass&&!singleOnly)actions.append(profileAction('Добавить класс',()=>showMulticlass(info)));
    root.append(actions);
    const picker=[...root.children];
    let planHost,planClass;
    const showPicker=()=>{
     if(closed||loading||editor?.pending||!same(captured,scope()))return;
     root.replaceChildren(...picker);
     showStep('class');
     status.textContent='Черновик сохранится при возврате к тому же классу. Открытие другого класса сбросит черновик.';
     select.focus?.();
    };
    if(wantsFocus(origin))(preferManual?manual:select.disabled?confirm:select).focus?.();
    confirm.onclick=async()=>{
     if(loading||closed||!same(captured,scope()))return;
     if(!select.value){
      status.textContent='Выбери класс перед продолжением.';
      select.focus?.();
      return;
     }
     const originalFocus=document.activeElement;
     const classId=select.value;
     if(editor&&classId===planClass){
      root.replaceChildren(steps,planHost);
      showStep(editor.step??'changes');
      if(wantsFocus(originalFocus))root.querySelector('[data-advancement-plan]')?.focus();
      return;
     }
     loading=true;
     announceWaiting(confirm,'Загружаю план…');
     const classWasLocked=select.disabled;
     select.disabled=true;
     manual.disabled=true;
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
      root.replaceChildren(steps,planHost);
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
       select.disabled=classWasLocked;
       manual.disabled=false;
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
