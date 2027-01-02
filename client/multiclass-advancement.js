const SkazMulticlassAdvancement=(()=>{
 const abilities={str:'Сила',dex:'Ловкость',con:'Телосложение',int:'Интеллект',wis:'Мудрость',cha:'Харизма'};
 const shortAbilities={str:'СИЛ',dex:'ЛОВ',con:'ТЕЛ',int:'ИНТ',wis:'МДР',cha:'ХАР'};
 const prerequisiteStates={met:'выполнено',unknown:'требует сверки','below-minimum':'ниже требования'};
 const formatAlternatives=(alternatives,label,withScores=false)=>alternatives.map(group=>group.map(({ability,minimum,score})=>
  label[ability]+' '+minimum+(withScores?' (сейчас '+(score??'не указано')+')':'')).join(' и ')).join(' или ');
 const subclasses={'artificer-alchemist':'Алхимик','artificer-armorer':'Бронник','artificer-artillerist':'Артиллерист',
  'artificer-battle-smith':'Боевой кузнец','cleric-life':'Домен Жизни','paladin-devotion':'Клятва Преданности',
  'druid-land':'Круг Земли','fighter-eldritch-knight':'Мистический рыцарь','rogue-arcane-trickster':'Мистический ловкач'};
 const warnings={'class-levels-unconfirmed':'Сверь сохранённые уровни классов.',
  'character-level-unconfirmed':'Сумма уровней классов должна совпадать с общим уровнем листа.',
  'constitution-unconfirmed':'Телосложение не подтверждено. Укажи итоговый максимум хитов вручную.',
  'character-at-maximum':'Персонаж достиг 20-го уровня. Дальнейшее развитие можно записать вручную.',
  'ability-improvement-unverified':'Сверь прибавки характеристик для этой ступени.',
  'subclass-spell-choices-manual':'Заклинания этого подкласса требуют ручной сверки.',
  'subclass-not-yet-eligible':'Подкласс выбран раньше обычной ступени. Его автоматические эффекты появятся по прогрессии класса.',
  'subclass-choices-unconfirmed':'Выбор подкласса остаётся для ручной сверки.'};
 const proficiencies={
  'animal-handling':'Уход за животными',athletics:'Атлетика',insight:'Проницательность',investigation:'Расследование',
  nature:'Природа',perception:'Внимательность',stealth:'Скрытность',survival:'Выживание',acrobatics:'Акробатика',
  deception:'Обман',intimidation:'Запугивание',performance:'Выступление',persuasion:'Убеждение',
  'sleight-of-hand':'Ловкость рук',arcana:'Магия',history:'История',medicine:'Медицина',religion:'Религия',
  bagpipes:'Волынка',drum:'Барабан',dulcimer:'Цимбалы',flute:'Флейта',horn:'Рог',lute:'Лютня',lyre:'Лира',
  'pan-flute':'Свирель',shawm:'Шалмей',viol:'Виола',
 };
 const newClassOrder=['fighter','rogue','bard','cleric','druid','barbarian','monk','paladin','ranger','sorcerer','warlock','artificer','wizard'];
 const choices={cantrips:'Заговоры','known-spells':'Известные заклинания','unrestricted-spells':'Заклинания без ограничения школы'};
 const training={'light-armor':'Лёгкие доспехи','medium-armor':'Средние доспехи','heavy-armor':'Тяжёлые доспехи',
  shields:'Щиты','simple-weapons':'Простое оружие','martial-weapons':'Воинское оружие',shortswords:'Короткие мечи',
  'thieves-tools':'Воровские инструменты','tinkers-tools':'Инструменты ремонтника'};
 function el(parent,tag,text){
  const node=document.createElement(tag);
  if(text!==undefined)node.textContent=text;
  parent.append(node);
  return node;
 }
 const featCounterWarning={
  'feat-counter-sheet-limit':'Лимит листа — 20 счётчиков. Остатки можно учитывать вручную.',
  'feat-counter-unknown-maximum':'Максимум не рассчитан. Запасы черты можно учитывать вручную.',
 };
 function showFeatRules(parent,reference){
  if(!reference)return;
  for(const line of SkazClassAdvancement.featChargeSummaries(reference.chargeRules))el(parent,'p',line).className='small';
  const knowledge=SkazClassAdvancement.runeKnowledgeSummary(reference.runeKnowledgeMaximum);
  if(knowledge)el(parent,'p',knowledge).className='small';
  if(SkazClassAdvancement.separateFeatRequirement(reference.requirement,reference.warnings))el(parent,'p',reference.requirement);
  let needsReview=false;
  for(const {code,message} of reference.warnings??[]){
   const text=typeof message==='string'?message:Object.hasOwn(featCounterWarning,code)?featCounterWarning[code]:null;
   if(text)el(parent,'p',text).className='notice';
   else needsReview=true;
  }
  if(needsReview)el(parent,'p','Требования черты нужно сверить. Выбор доступен.');
 }
 function action(parent,label,run,primary=false){
  const node=el(parent,'button',label);
  node.type='button';
  if(primary)node.className='primary';
  node.onclick=run;
  return node;
 }
 function field(parent,label,type,value,change){
  const wrapper=el(parent,'label',label);
  wrapper.className='advancement-field';
  const node=el(wrapper,'input');
  node.type=type;
  node.setAttribute('aria-label',label);
  if(type==='checkbox'){
   node.checked=Boolean(value);
   wrapper.setAttribute('data-advancement-check','');
  }else node.value=value??'';
  node.addEventListener('input',()=>change(type==='checkbox'?node.checked:node.value));
  return node;
 }
 function setOptions(node,options,selected){
  node.replaceChildren();
  for(const [id,title] of options)el(node,'option',title).value=id;
  node.value=selected??'';
 }
 function select(parent,label,options,selected,change){
  const wrapper=el(parent,'label',label);
  wrapper.className='advancement-field';
  const node=el(wrapper,'select');
  node.setAttribute('aria-label',label);
  setOptions(node,options,selected);
  node.addEventListener('change',()=>change(node.value));
  return node;
 }
 const list=(parent,items)=>{if(items.length){const node=el(parent,'ul');for(const item of items)el(node,'li',item);}};
 const hint=(code)=>warnings[code]||'Уточни это классовое изменение вручную.';
 const sign=n=>n>0?'+'+n:String(n);
 function section(parent,title){
  const group=el(parent,'fieldset');
  el(group,'legend',title);
  return group;
 }
 function describeSpellCount(selected,expected){
  if(!Number.isSafeInteger(expected))return {text:'Выбрано '+selected,warning:''};
  const delta=selected-expected;
  const usual='Выбрано '+selected+' · обычно '+expected;
  const warning=delta>0?'Больше обычного на '+delta+'.':delta<0?'Меньше обычного на '+Math.abs(delta)+'.':'';
  return {text:usual,warning};
 }
 const spellLevel=level=>level?level+' круг':'заговор';
 function spellPicker(parent,title,group,current,change,searchState){
  const {options,count,missing}=group;
  if(!Array.isArray(options))return;
  const container=section(parent,title);
  const marker=el(container,'p');
  marker.className='advancement-spell-picker-status';
  const selectionNote=el(marker,'span');
  const warningNote=el(marker,'span');
  warningNote.className='advancement-choice-warning advancement-spell-count-warning';
  warningNote.hidden=!Number.isSafeInteger(count);
  const search=SkazClassAdvancement.createSpellFilters(container,options,searchState,()=>{
   results.list.scrollTop=0;
   filter();
  });
  const results=SkazClassAdvancement.createSpellResults(container,search);
  const selected=new Set(current??[]);
  const rows=options.map(option=>{
   const name={ru:option.name.ru,en:option.name.en??''};
   const title=name.ru+(name.en?' / '+name.en:'');
   const box=field(results.list,title+' · '+spellLevel(option.level),'checkbox',selected.has(option.catalogId),checked=>{
    if(checked)selected.add(option.catalogId);else selected.delete(option.catalogId);
    change([...selected]);
    filter();
   });
   const label=box.parentElement;
   return {name,label,box,level:option.level,note:null};
  });
  function filter(){
   results.filter(rows,searchState.circle);
   const selection=describeSpellCount(selected.size,count);
   for(const [node,message] of [[selectionNote,selection.text],[warningNote,selection.warning]]){
    if(node.textContent!==message)node.textContent=message;
   }
  }
  marker.setAttribute('role','status');
  if(missing)el(container,'p','Часть подтверждённых карточек отсутствует в справочнике: '+missing+'.');
  if(!rows.length)el(container,'p','Выбор можно записать вручную на листе после повышения.');
  search.disabled=!rows.length;
  filter();
 }
 const maximumHitPoints=999,abilityImprovementPoints=2;
 const abilityRangeMessage='Целое число от 0 до '+abilityImprovementPoints+'.';
 function describeAbilityIncreases(draft){
  const increases=Object.fromEntries(Object.keys(abilities).map(id=>[id,Number(draft[id]??0)]));
  const values=Object.values(increases);
  const invalid=Object.keys(increases).find(id=>{
   const value=increases[id];
   return !Number.isInteger(value)||value<0||value>abilityImprovementPoints;
  });
  return {increases,invalid,bounded:!invalid,total:values.reduce((sum,value)=>sum+value,0)};
 }
 const sourceIdentity=({catalogId,sourceKey})=>JSON.stringify([catalogId,sourceKey]);
 function hitPointForecast(sheet,plan,choice){
  const before=sheet.maxHp;
  const after=choice.kind==='manual'?choice.maximum:before+plan.hitPoints.maximumDelta;
  return {before,after,current:sheet.hp};
 }
 function hitPointSummary({before,after,current}){
  return 'Максимум хитов: '+before+' → '+after+'. Текущие: '+current+'.';
 }
 const manualHitPoints=plan=>['constitution-unconfirmed','character-at-maximum'].includes(plan.reason);
 const retryableRead=error=>!error.status||error.status>=500||error.status===429;
 function suggestClassRows({level,multiclass}){
  const parts=multiclass.classLabel?.split('/');
  if(!Number.isSafeInteger(level)||level>20||!parts||parts.length<2||parts.length>multiclass.classes.length)return null;
  const normalize=value=>value.normalize('NFC').trim().toLowerCase().replaceAll('ё','е');
  const aliases=new Map(multiclass.classes.flatMap(({slug,name})=>
   [slug,name.ru,name.en].filter(Boolean).map(label=>[normalize(label),slug])));
  const suggested=[];
  let total=0;
  for(const part of parts){
   const match=part.trim().match(/^(.+?)\s+([1-9]\d?)$/u);
   const classId=match&&aliases.get(normalize(match[1]));
   if(!classId||suggested.some(row=>row.classId===classId))return null;
   suggested.push({classId,level:match[2]});
   total+=Number(match[2]);
  }
  return total===level?suggested:null;
 }
 function navigationRow(parent,stepNumber,total,back,next,label){
  const row=el(parent,'div');
  row.className='advancement-wizard-nav';
  row.setAttribute('data-dialog-sticky','bottom');
  if(stepNumber>=4)row.setAttribute('data-wizard-review-action','');
  const previous=action(row,'Назад',back);
  previous.disabled=!back;
  el(row,'span','Шаг '+stepNumber+' из '+total);
  return action(row,label,next,true);
 }
 function entryOptions(data,existing){
  const names=new Map(data.classes.map(row=>[row.slug,row.name.ru]));
  const options=[];
  for(const id of new Set([...newClassOrder,...names.keys()])){
   if(!names.has(id)||existing.includes(id))continue;
   options.push({value:'enter:'+id,label:names.get(id),description:'Новый класс · 0 → 1',target:{kind:'enter',classId:id},
    requirements:data.entryRequirements?.[id]});
  }
  return options;
 }
 function classOption(grid,option,checked,selectOption){
  const label=el(grid,'label');
  label.className='advancement-class-choice';
  const radio=el(label,'input');
  radio.type='radio';
  radio.name='advancement-class';
  radio.value=option.value;
  radio.checked=checked;
  const requirement=option.requirements?.find(row=>row.classId===option.target.classId);
  const criteria=requirement?formatAlternatives(requirement.alternatives,shortAbilities):'';
  const aria=[option.label,option.description,...(requirement?[criteria,prerequisiteStates[requirement.state]]:[])];
  radio.setAttribute('aria-label',aria.join(' · '));
  radio.addEventListener('change',()=>{if(radio.checked)selectOption(option);});
  const card=el(label,'span');
  card.className='advancement-class-card';
  const initial=el(card,'span',option.label[0]);
  initial.className='advancement-class-initial';
  initial.setAttribute('aria-hidden','true');
  const text=el(card,'span');
  el(text,'strong',option.label);
  const subtitle=el(text,'small',option.description.replace(' → ','\u00a0→\u00a0'));
  if(requirement){
   const readableCriteria=criteria.replace(/ (?=\d)/g,'\u00a0');
   const detail=el(subtitle,'span',' · '+readableCriteria+(requirement.state==='unknown'?'\u00a0?':requirement.state==='below-minimum'?'\u00a0!':''));
   detail.setAttribute('data-class-requirement',requirement.state);
  }
  const marker=el(card,'span');
  marker.className='advancement-class-marker';
  for(const name of ['add','saved'])el(marker,'span').setAttribute('data-ui-icon',name);
  marker.setAttribute('aria-hidden','true');
  return radio;
 }
 function mount(root,{info,preferredEntry=null,draftNotice=null,transport,onStep,onManual,onSingle,onAccepted,onPlanError,onSheetStale=()=>{},onWriteSettled=()=>{},onStepFocus=()=>{},focusInitialStep=true,isCurrent}){
  const wizardViewport=root.closest('#dialog-content');
  let current=info,step=null,closed=false,busy=false,pending=null,unconfirmed=false;
  let target=null,plan=null,draft=null,checked=null,reviewedSelection=null,clearPlanError=null,recoveryNote=null;
  let suggested,baseline,firstClassId,intendedRaise,previousInput='';
  function resetComposition(sheet){
   suggested=sheet.multiclass.rows.length?null:suggestClassRows(sheet);
   baseline=sheet.sheetClass?[{classId:sheet.sheetClass.slug,level:String(sheet.level)}]:
    suggested?.map(row=>({...row}))??[{classId:'',level:''},{classId:'',level:''}];
   firstClassId=null;
   intendedRaise=null;
  }
  resetComposition(current);
  const status=el(root,'p');
  status.className='advancement-wizard-status';
  status.setAttribute('role','status');
  const body=el(root,'div');
  const waitingStatus=el(root,'p');
  waitingStatus.className='visually-hidden';
  waitingStatus.setAttribute('role','status');
  const names=new Map(info.multiclass.classes.map(row=>[row.slug,row.name.ru]));
  const name=id=>names.get(id)||'Класс';
  const minimumHitPoints=()=>Math.max(1,current.multiclass.hp);
  const maximumHitRoll=()=>plan.hitDie??12;
  // Only an untouched manual field follows the sheet when a conflict reloads the same step.
  const hitPointValue=()=>draft.hitValues[draft.hpKind]??String(current.multiclass.maxHp);
  const alive=()=>!closed&&isCurrent();
  const ownsFocus=()=>document.activeElement===document.body||body.contains(document.activeElement);
  const updateStatusVisibility=()=>{
   status.className=recoveryNote?'advancement-wizard-status visually-hidden':'advancement-wizard-status';
  };
  const report=text=>{
   status.textContent=text;
   if(recoveryNote)recoveryNote.textContent=text;
  };
  function clearBody(){
   wizardViewport?.removeAttribute('data-advancement-navigation');
   recoveryNote=null;
   updateStatusVisibility();
   body.replaceChildren();
  }
  function dismissPlanError(){
   clearPlanError?.();
   clearPlanError=null;
  }
  function showPlanError(message,button,actionLabel){
   clearPlanError=onPlanError(message+' Нажми «'+actionLabel+'», чтобы повторить.',button);
  }
  function reportRecoveryReadError(error,reason,button){
   if(!retryableRead(error)){
    report(error.message);
    return;
   }
   status.textContent=error.message+' Нажми «Обновить план», чтобы повторить.';
   recoveryNote.textContent=reason+' '+error.message;
   if(document.activeElement===button){
    const options={block:'nearest',inline:'nearest',behavior:'instant'};
    recoveryNote.scrollIntoView?.(options);
    button.scrollIntoView?.(options);
   }
  }
  function announceWaiting(button,label,message=label){
   SkazClassAdvancement.setButtonWaiting(button,label);
   waitingStatus.textContent=message??'';
  }
  const heading=(text,parent=body)=>{
   const node=el(parent,'h3',text);
   node.tabIndex=-1;
   node.setAttribute('data-advancement-plan','');
   return node;
  };
  function render(next,refreshFocus=null,classUpdate=null){
   const initialStep=step===null;
   const samePage=step===next;
   const returningToClass=step==='changes'&&next==='class'&&target;
   if(!samePage)dismissPlanError();
   const active=document.activeElement,activeHere=body.contains(active);
   const restoring=refreshFocus&&(active===document.body||active===refreshFocus.node);
   const previous=samePage?(restoring?refreshFocus.node:activeHere?active:null)?.getAttribute('aria-label'):null;
   const scroller=root.closest('#dialog-content');
   const scrollTop=scroller?.scrollTop;
   step=next;
   onStep(step,current.multiclass.requiresLevelReview===true?null:current.level);
   clearBody();
   const title={class:()=>renderClass(classUpdate),changes:renderChanges,spells:renderSpells,abilities:renderAbilities,review:renderReview}[next]();
   if(!alive()||initialStep&&!focusInitialStep||refreshFocus&&!restoring&&!activeHere)return;
   const requested=refreshFocus?.raiseKey;
   const selected=(returningToClass||requested)&&body.querySelector('.advancement-class-choice input:checked:not(:disabled)');
   if(selected&&(returningToClass||selected.value==='raise:'+requested)){
    selected.focus({preventScroll:true});
    onStepFocus();
    return;
   }
   const control=previous&&Array.from(body.querySelectorAll('[aria-label]')).find(node=>!node.disabled&&node.getAttribute('aria-label')===previous);
   if(control){
    if(scroller){
     scroller.scrollTop=scrollTop;
     if(restoring&&Number.isFinite(refreshFocus.top))scroller.scrollTop+=control.getBoundingClientRect().top-refreshFocus.top;
    }
    control.focus({preventScroll:true});
   }else{
    if(scroller)scroller.scrollTop=0;
    title?.focus({preventScroll:true});
    // Confirming the composition replaces the heading within the same class step.
    if(title)onStepFocus();
   }
  }
  function controls(parent=body){
   const row=el(parent,'div');
   row.className='dialog-actions advancement-actions';
   return row;
  }
  function navigation(stepNumber,back,next,label='Далее →'){
   wizardViewport?.setAttribute('data-advancement-navigation',String(stepNumber));
   return navigationRow(body,stepNumber,5,back,next,label);
  }
  function reserveMessages(container,messages){
   for(const message of new Set(messages)){
    if(!message)continue;
    const measure=el(container,'p',message);
    measure.className='advancement-entry-notice-measure';
    measure.setAttribute('aria-hidden','true');
   }
  }
  function renderClass(classUpdate){
   const data=current.multiclass;
   const reconcile=data.requiresLevelReview===true;
   const title=heading(reconcile?'Сверка уровней классов':data.rows.length?'В каком классе получить уровень?':'Сверка классов персонажа');
   // On short screens the dialog scrolls directly to this heading.
   if(classUpdate){
    const warning=el(body,'p',classUpdate);
    warning.className='notice';
    warning.setAttribute('role','alert');
   }
   if(draftNotice)body.append(draftNotice);
   if(!data.rows.length||reconcile){
    if(preferredEntry)el(body,'p','Новый класс — '+name(preferredEntry)+'. Сначала подтверди только текущие уровни. Требования появятся после сверки.');
    if(data.classLabel)el(body,'p','Сейчас в листе: '+data.classLabel);
    if(previousInput)el(body,'p',previousInput).className='notice';
    if(reconcile&&(current.level<data.rows.length||current.level>20*data.rows.length)){
     el(body,'p','Общий уровень '+current.level+' нельзя распределить между текущими классами ('+
      data.rows.map(row=>name(row.classId)).join(', ')+'). Для сверки нужен итог от '+data.rows.length+
      ' до '+20*data.rows.length+'. Измени общий уровень вручную или оставь лист как есть.');
    }else if(current.classId&&!reconcile){
     el(body,'p','Подтверди сохранённую историю класса '+name(current.classId)+' перед добавлением нового класса.');
     const link=action(controls(),'Подтвердить текущий класс',()=>{
      if(!busy&&alive())return send('link',{classId:current.classId,confirmed:true},link);
     },true);
    }else{
     if(reconcile){
      baseline.splice(0,baseline.length,...data.rows.map(row=>({classId:row.classId,level:String(row.level)})));
      firstClassId=data.rows.find(row=>row.key===data.firstClassKey)?.classId??null;
     }
     const canSuggestRaise=Boolean(!reconcile&&suggested&&current.level<20);
     const note=reconcile?'Сумма уровней классов отличается от уровня в листе. Исправь числа для расчётов. Хиты, ячейки и книга останутся без изменений.':canSuggestRaise?'Подтверди состав или прибавь 1 к уровню нужного класса.':
      'Укажи существующие классы и их текущие уровни.';
     const instruction=canSuggestRaise?note:note+' Уровень в листе: '+(current.level??'не указан')+'.';
     const offerHint='Сохраним текущий состав из листа. Новый уровень — на шаге «Итог».';
     const hintSlot=canSuggestRaise?el(body,'div'):body;
     if(canSuggestRaise){
      hintSlot.className='advancement-entry-notices';
      reserveMessages(hintSlot,[instruction,offerHint]);
     }
     const hint=el(hintSlot,'p',instruction);
     hint.setAttribute('aria-live','polite');
     const classes=[['','Выбери класс'],...names];
     const fields=[];
     let shownProblem=null,fieldNotice=null;
     function firstClassOptions(){
      const ids=new Set(baseline.map(row=>row.classId));
      return [['','Не указан'],...Array.from(ids).filter(id=>names.has(id)).map(id=>[id,name(id)])];
     }
     const first=reconcile?null:select(body,'Первый класс, если известен',firstClassOptions(),firstClassId,value=>{
      firstClassId=value||null;
      // The starting class does not change which row the player corrected.
      clearResolvedProblem({rowsChanged:false});
     });
     // Keep the editable levels next to the confirmation, including when
     // the wizard is the first row and the keyboard reduces the viewport.
     const rowContainer=el(body,'div');
     const sumNotice=el(body,'p');
     sumNotice.setAttribute('role','alert');
     sumNotice.tabIndex=-1;
     sumNotice.className='notice';
     sumNotice.hidden=true;
     const correction=el(body,'div');
     correction.className='advancement-level-correction';
     correction.hidden=true;
     // Keep the explicit choice across refreshes of the same unconfirmed sheet.
     function manualHint(){
      const selected=!suggested&&baseline.find(row=>row.classId===intendedRaise);
      return selected?'Сейчас '+name(selected.classId)+' '+selected.level+'. Подтверди состав, чтобы выбрать повышение до '+(Number(selected.level)+1)+'.':instruction;
     }
     // Only offer the original sheet if a single existing class gained one level.
     // Never infer a baseline from edited classes or a reconciliation.
     function nextClass(){
      if(!canSuggestRaise||baseline.length!==suggested.length)return null;
      const changed=baseline.filter((row,i)=>row.classId!==suggested[i].classId||Number(row.level)!==Number(suggested[i].level));
      if(changed.length!==1)return null;
      const row=changed[0],source=suggested[baseline.indexOf(row)];
      return row.classId===source.classId&&Number(row.level)===Number(source.level)+1?source:null;
     }
     function confirmRows(rows,button){
      const classes=rows.map(row=>({classId:row.classId,level:Number(row.level)}));
      void send('confirm',{classes,firstClassId},button);
     }
     function showSum(problem){
      sumNotice.hidden=false;
      sumNotice.textContent=problem.message;
      correction.replaceChildren();
      correction.hidden=true;
      if(!problem.canCorrect)return;
      const candidates=baseline.filter(row=>Number(row.level)>1);
      if(!candidates.length)return;
      correction.hidden=false;
      el(correction,'p','Уже прибавил уровень? Выбери класс, чтобы исправить черновик до подтверждения.');
      for(const row of candidates){
       const to=Number(row.level),from=to-1;
       const choice=name(row.classId)+' '+from+' → '+to;
       action(correction,choice,()=>{
        if(busy||!alive()||correction.hidden||shownProblem!==problem)return;
        const field=fields[baseline.indexOf(row)].level;
        row.level=String(from);
        field.value=row.level;
        clearResolvedProblem();
        intendedRaise=row.classId;
        updateChoice();
        confirm.focus();
       });
      }
     }
     const actions=controls();
     actions.setAttribute('data-advancement-composition-actions','');
     const add=reconcile?null:action(actions,'Добавить строку',()=>{
      if(baseline.length>=names.size)return;
      const row={classId:'',level:''};
      baseline.push(row);
      addBaselineRow(row).focus();
      updateBaselineControls();
      clearResolvedProblem();
     });
     function updateBaselineControls(){
      if(reconcile)return;
      add.disabled=baseline.length>=names.size;
      for(const [index,{group,remove}] of fields.entries()){
       group.children[0].textContent='Класс '+(index+1);
       remove.setAttribute('aria-label','Убрать класс '+(index+1));
       remove.title='Убрать строку '+(index+1);
       remove.hidden=baseline.length===1;
      }
     }
     function updateBaselineClass(previous){
      const firstRemoved=previous===firstClassId&&!baseline.some(row=>row.classId===firstClassId);
      if(firstRemoved){
       firstClassId=null;
       first.removeAttribute('aria-invalid');
      }
      setOptions(first,firstClassOptions(),firstClassId);
      clearResolvedProblem();
      if(firstRemoved&&!shownProblem)report('Первый класс снят. Можно указать другой, если он известен.');
     }
     function addBaselineRow(row){
      const label=reconcile?name(row.classId)+(firstClassId===row.classId?' · первый класс':''):'Класс '+(fields.length+1);
      const group=section(rowContainer,label);
      if(!reconcile)group.className='advancement-composition-row';
      const classPicker=reconcile?null:select(group,'Класс',classes,row.classId,value=>{
       const previous=row.classId;
       row.classId=value;
       updateBaselineClass(previous);
      });
      const level=field(group,'Уровень','number',row.level,value=>{
       row.level=value;
       clearResolvedProblem();
      });
      level.min='1';
      level.max='20';
      level.setAttribute('enterkeyhint','next');
      // Move only after key release so holding Enter cannot confirm a write.
      const enter=event=>event.key==='Enter'&&!event.isComposing&&!event.altKey&&!event.ctrlKey&&!event.metaKey&&!event.shiftKey;
      level.addEventListener('keydown',event=>{if(enter(event))event.preventDefault();});
      level.addEventListener('keyup',event=>{
       if(!enter(event)||busy||!alive()||document.activeElement!==level)return;
       const next=fields[fields.findIndex(field=>field.level===level)+1];
       if(recover.hidden&&next?.classPicker&&!next.classPicker.value)next.classPicker.focus();
       else if(recover.hidden&&next&&!next.level.value)next.level.focus();
       else (recover.hidden?confirm:recover).focus();
      });
      const remove=reconcile?null:action(group,'×',()=>{
       if(baseline.length<=1)return;
       const index=baseline.indexOf(row);
       baseline.splice(index,1);
       fields.splice(index,1);
       group.remove();
       updateBaselineControls();
       updateBaselineClass(row.classId);
       (fields[index]??fields.at(-1)).classPicker.focus();
      });
      fields.push({group,classPicker,level,remove});
      return classPicker;
     }
     baseline.forEach(addBaselineRow);
     updateBaselineControls();
     function baselineProblem(){
      const seen=new Set();
      let total=0;
      for(const [index,row] of baseline.entries()){
       const {classPicker,level}=fields[index],classLevel=Number(row.level);
       if(!row.classId)return {control:classPicker,message:'Выбери класс в строке '+(index+1)+'.'};
       if(seen.has(row.classId))return {control:classPicker,message:name(row.classId)+' уже указан. Выбери другой класс или убери строку.'};
       if(!Number.isInteger(classLevel)||classLevel<1||classLevel>20)return {control:level,message:'Укажи целый уровень от 1 до 20.'};
       total+=classLevel;
       seen.add(row.classId);
      }
      if(firstClassId&&!seen.has(firstClassId))return {control:first,message:'Первый класс должен быть в списке. Выбери его заново или оставь пустым.'};
      if(total!==current.level){
       const advice=!reconcile&&total===current.level+1
        ?'Укажи уровни до повышения. Новый уровень выберешь после подтверждения состава.'
        :'Проверь уровни классов.';
       const canCorrect=!suggested&&!reconcile&&!preferredEntry&&!current.sheetClass&&
        Number.isSafeInteger(current.level)&&current.level<20&&total===current.level+1;
       return {control:sumNotice,canCorrect,message:'Сумма уровней: '+total+' из '+current.level+'. '+advice};
      }
      return null;
     }
     function clearBaselineProblem(){
      if(!shownProblem)return;
      if(shownProblem.control===sumNotice){
       sumNotice.hidden=true;
       sumNotice.textContent='';
       correction.hidden=true;
       correction.replaceChildren();
      }else{
       shownProblem.control.removeAttribute('aria-invalid');
       shownProblem.control.removeAttribute('aria-describedby');
       fieldNotice.remove();
       fieldNotice=null;
      }
      shownProblem=null;
     }
     function updateChoice(){
      const source=nextClass();
      const offer=source&&baselineProblem()?.control===sumNotice;
      confirm.hidden=Boolean(offer);
      recover.hidden=!offer;
      const text=offer?offerHint:manualHint();
      if(hint.textContent!==text)hint.textContent=text;
      if(offer){
       const choice=name(source.classId)+' '+source.level+' → '+(Number(source.level)+1);
       recover.textContent=choice.replace(' → ','\u00a0→\u00a0');
       recover.setAttribute('aria-label',choice+' — подтвердить текущий состав и выбрать повышение');
      }
     }
     function clearResolvedProblem({rowsChanged=true}={}){
      if(rowsChanged)intendedRaise=null;
      updateChoice();
      if(!recover.hidden){
       clearBaselineProblem();
       return;
      }
      if(!shownProblem)return;
      const latest=baselineProblem();
      if(!latest||latest.control!==shownProblem.control){
       clearBaselineProblem();
       return;
      }
      if(fieldNotice)fieldNotice.textContent=latest.message;
      else showSum(latest);
      shownProblem=latest;
     }
     const recover=action(actions,'',()=>{
      const source=nextClass();
      if(!source||busy||recover.hidden||baselineProblem()?.control!==sumNotice)return;
      intendedRaise=source.classId;
      confirmRows(suggested,recover);
     },true);
     const confirm=action(actions,reconcile?'Подтвердить уровни':'Подтвердить состав',()=>{
      if(busy||confirm.hidden)return;
      clearBaselineProblem();
      shownProblem=baselineProblem();
      if(shownProblem){
       if(shownProblem.control===sumNotice){
        showSum(shownProblem);
        sumNotice.focus({preventScroll:true});
        sumNotice.scrollIntoView?.({block:'start'});
        return;
       }
       const {control,message}=shownProblem;
       fieldNotice=el(control.parentElement,'span',message);
       fieldNotice.id='advancement-baseline-error';
       fieldNotice.className='small';
       control.setAttribute('aria-invalid','true');
       control.setAttribute('aria-describedby',fieldNotice.id);
       control.focus({preventScroll:true});
       control.parentElement.scrollIntoView?.({block:'center'});
       return;
      }
      confirmRows(baseline,confirm);
     },true);
     updateChoice();
    }
    const actions=controls();
    if(onSingle&&!current.automaticRestriction)action(actions,'К обычному повышению',()=>onSingle({restorePicker:!data.rows.length}));
    if(onManual)action(actions,'Изменить уровни вручную',onManual);
    return title;
   }
   if(!draftNotice)el(body,'p','Общий уровень и уровень класса — разные значения. Мультикласс не сбрасывает прежние уровни.');
   const options=[];
   for(const row of data.rows){
    if(!row.confirmed||!row.classId||!Number.isInteger(row.level))continue;
    const legacy=!data.canRaise;
    if(legacy&&(!onSingle||current.automaticRestriction))continue;
    options.push({value:'raise:'+row.key,label:name(row.classId),description:'Текущий класс · '+row.level+' → '+(row.level+1),
     target:{kind:'raise',classKey:row.key},legacy});
   }
   options.push(...entryOptions(data,data.rows.map(row=>row.classId)));
   const intendedKey=intendedRaise&&data.rows.find(row=>row.classId===intendedRaise)?.key;
   const retained=target&&target.kind+':'+(target.classKey??target.classId);
   let selected=classUpdate?null:options.find(option=>option.value===retained)??
    options.find(option=>intendedKey&&option.target.classKey===intendedKey)??
    options.find(option=>option.value==='enter:'+preferredEntry)??options[0];
   intendedRaise=null;
   preferredEntry=null;
   const messages=new Map(options.map(option=>{
    const warnings=option.requirements?.filter(row=>row.state!=='met')??[];
    const message=warnings.length
     ?warnings.map(describeRequirement).join('. ')+
      '. Можно продолжить.':'';
    return [option.value,message];
   }));
   if(onManual)action(body,'Изменить уровни вручную',onManual).className='text-button advancement-manual-link';
   const selection=el(body,'div');
   selection.className='advancement-class-selection';
   const grid=el(selection,'div');
   grid.className='advancement-class-grid';
   grid.setAttribute('role','radiogroup');
   grid.setAttribute('aria-label','Выбрать класс для повышения');
   const requirements=el(selection,'div');
   requirements.className='advancement-entry-notices';
   // The tallest wrapped notice sets the row height before the player changes class.
   reserveMessages(requirements,messages.values());
   const notice=el(requirements,'p');
   notice.className='advancement-entry-requirements';
   notice.setAttribute('role','status');
   notice.tabIndex=-1;
   const radios=new Map();
   for(const option of options){
    radios.set(option.value,classOption(grid,option,option===selected,choice=>{
     selected=choice;
     next.disabled=false;
     showRequirements();
    }));
   }
   const next=navigation(1,null,()=>{
    if(!selected)return;
    if(selected.legacy){onSingle();return;}
    void loadPlan(next,{switchTo:selected.value===retained?null:selected.target});
   });
   next.disabled=!selected;
   const nav=next.parentElement;
   nav.setAttribute('data-advancement-class-navigation','');
   // The first step has no previous page. Use that space for the advisory notice.
   const jump=nav.children[0];
   let reading=false;
   function labelJump(label,symbol){
    jump.textContent='';
    jump.setAttribute('aria-label',label);
    jump.title=label;
    const icon=el(jump,'span',symbol);
    icon.className='advancement-jump-icon';
    icon.setAttribute('aria-hidden','true');
    el(jump,'span',label).className='advancement-jump-label';
   }
   function showRequirements(){
    reading=false;
    notice.textContent=messages.get(selected?.value)??'';
    const available=Boolean(notice.textContent);
    nav.setAttribute('data-entry-link',String(available));
    jump.disabled=!available;
    if(available)labelJump('Условия','?');
    else{
     jump.textContent='Назад';
     jump.setAttribute('aria-label','Назад');
     jump.title='';
    }
   }
   grid.addEventListener('focusin',()=>{
    dismissPlanError();
    if(reading)showRequirements();
   });
   jump.onclick=()=>{
    if(busy||!alive()||!notice.textContent)return;
    dismissPlanError();
    reading=!reading;
    if(reading)labelJump('К классу','↑');
    else labelJump('Условия','?');
    if(reading){
     notice.focus({preventScroll:true});
     notice.scrollIntoView?.({block:'start',inline:'nearest',behavior:'instant'});
    }else{
     radios.get(selected.value).focus({preventScroll:true});
     onStepFocus();
    }
   };
   showRequirements();
   return title;
  }
  const trainingLabel=kind=>kind==='skill'?'Навык':'Музыкальный инструмент';
  function describeRequirement(row){
   return name(row.classId)+' · '+formatAlternatives(row.alternatives,abilities,true)+' · '+prerequisiteStates[row.state];
  }
  function checkPrerequisites(entry,{editable=false,agreed=false}={}){
   if(!entry)return;
   el(body,'h4','Требования к классам');
   for(const row of entry.prerequisites)el(body,'p',describeRequirement(row));
   if(entry.warnings.length){
    if(editable){
     const group=el(body,'div');
     group.className='advancement-entry-agreement';
     field(group,'Согласовано с мастером (необязательно)','checkbox',draft.agreed,value=>{draft.agreed=value;});
    }else{
     el(body,'p',agreed?'Вступление в класс согласовано с мастером.':'Можно продолжить по решению мастера. Отметка согласования необязательна.');
    }
   }
   if(entry.training.fixed.length)el(body,'p','Владения при входе: '+entry.training.fixed.map(id=>training[id]||id).join(', ')+'.');
   if(entry.training.notices?.includes('druid-metal-armor-and-shields')){
    el(body,'p','Друиды обычно не носят металлические доспехи и не используют металлические щиты.');
   }
  }
  const planSelection=()=>({...target,...(draft.subclassId?{subclassId:draft.subclassId}:{}),
   ...Object.fromEntries(['landCantripId','landTerrainId'].filter(key=>draft[key]).map(key=>[key,draft[key]]))});
  async function loadPlan(waitingButton,{recoveryReason=null,switchTo=null}={}){
   if(busy||!alive())return;
   // A failed preview leaves the picker open. Retain the last working draft
   // until the replacement loads or a conflict takes over its recovery.
   function adoptChoice(){
    if(!switchTo)return;
    target=switchTo;
    checked=null;
    draft={hpKind:'fixed',hitValues:{roll:'',manual:null},reviewed:false,choiceKind:'manual',abilities:{},spells:{},book:[],spellSearch:Object.create(null),
     training:{},subclassId:'',replacementFrom:'',replacementTo:'',agreed:false};
   }
   const refreshing=step==='changes'&&plan;
   const selection=switchTo??planSelection();
   const active=document.activeElement;
   const fromField=refreshing&&body.contains(active)?active:null;
   const refreshFocus=refreshing?{node:fromField,top:fromField?.getBoundingClientRect?.().top}:null;
   busy=true;
   lock(true,waitingButton);
   if(waitingButton){
    dismissPlanError();
    announceWaiting(waitingButton,'План…','Загружаю план повышения…');
   }else{
    if(refreshing)status.className+=' visually-hidden';
    report('Загружаю план повышения…');
   }
   try{
    const reply=await transport.multiclassPlan(current.multiclass.revision,selection);
    if(!alive())return;
    adoptChoice();
    plan=reply.plan;
    reviewedSelection=JSON.stringify(selection);
    if(manualHitPoints(plan)&&draft.hpKind!=='manual'){
     draft.hpKind='manual';
    }
    const missingFeat=reconcileFeatDraft(plan),missingSpells=reconcileSpellDraft(plan.spellChoices);
    report([missingFeat?missingFeatMessage:'',missingSpells?missingSpellMessage:''].filter(Boolean).join(' '));
    render('changes',refreshFocus??(waitingButton?{node:waitingButton}:null));
   }catch(error){
    if(alive()){
     if(error.status===409)adoptChoice();
     const preserveFocus=!ownsFocus();
     if(recoveryReason!==null&&error.status!==409){
      reportRecoveryReadError(error,recoveryReason,waitingButton);
     }else if(waitingButton&&onPlanError&&error.status!==409){
      showPlanError(error.message,waitingButton,'Далее');
     }else{
      fail(error,false,{preserveFocus});
      if(refreshing&&error.status!==409)report(error.message+' Нажми «Далее», чтобы перечитать план.');
     }
    }
   }
   finally{
    busy=false;
    if(waitingButton)announceWaiting(waitingButton);
    if(alive()){
     updateStatusVisibility();
     lock(false);
     if(refreshFocus?.node&&body.contains(refreshFocus.node)&&document.activeElement===document.body){
      refreshFocus.node.focus({preventScroll:true});
     }
    }
   }
  }
  const missingFeatMessage='Выбранная черта больше недоступна. Выбери другую или введи название вручную.';
  const missingSpellMessage='Варианты заклинаний изменились. Сверь список ещё раз.';
  function reconcileSpellDraft(spellChoices){
   let changed=false;
   const retain=(selected,options)=>{
    if(!selected.length)return selected;
    const available=new Set(options?.map(row=>row.catalogId));
    const remaining=selected.filter(id=>available.has(id));
    if(remaining.length!==selected.length)changed=true;
    return remaining;
   };
   draft.book=retain(draft.book,spellChoices?.bookOptions?.options);
   for(const [kind,selected] of Object.entries(draft.spells)){
    const group=spellChoices?.learning?.find(row=>row.kind===kind);
    const remaining=retain(selected,group?.options);
    if(group)draft.spells[kind]=remaining;
    else{
     delete draft.spells[kind];
     changed=true;
    }
   }
   if(draft.replacementFrom){
    const replacement=spellChoices?.replacement;
    if(!replacement?.fromOptions?.some(row=>sourceIdentity(row)===draft.replacementFrom)){
     draft.replacementFrom='';
     draft.replacementTo='';
     delete draft.spellSearch.replacementTo;
     changed=true;
    }else if(draft.replacementTo&&!replacement.options?.some(row=>row.catalogId===draft.replacementTo)){
     draft.replacementTo='';
     changed=true;
    }
   }
   return changed;
  }
  function reconcileFeatDraft(nextPlan){
   const missing=Boolean(draft.featId&&!nextPlan.featOptions?.some(option=>option.id===draft.featId));
   if(missing){
    draft.featId='';
    draft.featAgreed=false;
   }
   if(!nextPlan.featChoice)draft.choiceKind='manual';
   else if(draft.choiceKind==='feat'&&!nextPlan.featOptions?.length)draft.choiceKind='manual-feat';
   return missing;
  }
  function renderChanges(){
   const selectedRow=current.multiclass.rows.find(row=>row.key===target.classKey);
   const label=name(plan.classId??target.classId??selectedRow?.classId);
   const classBefore=plan.classLevel?.before??(target.kind==='enter'?0:selectedRow?.level);
   const title=heading('Хиты и умения');
   if(Number.isInteger(classBefore))el(body,'p',label+' · '+classBefore+' → '+(classBefore+1));
   const manualOnly=plan.mode==='manual'&&!manualHitPoints(plan);
   checkPrerequisites(plan.entry,{editable:!manualOnly});
   if(plan.mode==='manual')el(body,'p',hint(plan.reason));
   if(manualOnly){
    const row=controls();
    action(row,'К выбору класса',()=>render('class'));
    if(onManual)action(row,'Изменить уровни вручную',onManual,true);
    return title;
   }
   const form=el(body,'section');
   form.className='class-advancement';
   const hp=section(form,'Хиты за новую ступень');
   hp.className='advancement-hit-choice';
   const fields=el(hp,'div');
   const rollLabel=plan.hitDie===undefined?'Результат броска':'Результат броска (к'+plan.hitDie+')';
   select(fields,'Способ',[
    ...(plan.mode==='review'?[['fixed','Фиксированная прибавка'],['roll',rollLabel]]:[]),
    ['manual','Вручную']
   ],draft.hpKind,value=>{draft.hpKind=value;showHitPointMethod();});
   const valueField=el(fields,'div');
   const hpProblem=el(hp,'div');
   const hpHelp=el(hp,'p');
   hpHelp.id='advancement-hit-points-help';
   hpHelp.setAttribute('role','status');
   hpProblem.id='advancement-hit-points-problem';
   hpProblem.className='advancement-action-error';
   hpProblem.setAttribute('role','alert');
   const preview=el(hp,'p');
   preview.className='advancement-hit-preview';
   preview.setAttribute('role','status');
   let hpInput;
   function updateHitPreview(){
    // The server resolves rolls and subsequent Constitution changes at review.
    let summary='';
    if(draft.hpKind!=='roll'&&(draft.hpKind==='manual'||plan.hitPoints)){
     let choice;
     try{choice=readHitPoints();}catch{ /* Invalid input has no preview. */ }
     if(choice){
      const forecast=hitPointForecast(current.multiclass,plan,choice);
      if(forecast.after<=maximumHitPoints)summary='Предварительно. '+hitPointSummary(forecast);
     }
    }
    preview.hidden=!summary;
    preview.textContent=summary;
   }
   function showHitPointMethod(){
    updateHitPreview();
    valueField.replaceChildren();
    hpProblem.hidden=true;
    hpProblem.textContent='';
    const kind=draft.hpKind;
    valueField.hidden=kind==='fixed';
    if(kind==='fixed'){
     hpInput=null;
     hpHelp.textContent=plan.hitPoints?'Фиксированная прибавка: '+sign(plan.hitPoints.maximumDelta)+' к максимуму.':'';
     return;
    }
    const roll=kind==='roll';
    hpHelp.textContent=roll?'Введи число на кости без модификаторов.':
     'Введи итоговое значение. Сейчас максимум — '+current.multiclass.maxHp+'.';
    hpInput=field(valueField,roll?'Результат броска':'Новый максимум','number',hitPointValue(),value=>{
     draft.hitValues[kind]=value;
     updateHitPreview();
     if(hpProblem.hidden)return;
     hpInput.removeAttribute('aria-invalid');
     hpInput.setAttribute('aria-describedby',hpHelp.id);
     hpProblem.hidden=true;
     hpProblem.textContent='';
    });
    hpInput.setAttribute('aria-describedby',hpHelp.id);
    hpInput.min=String(roll?1:minimumHitPoints());
    hpInput.max=String(roll?maximumHitRoll():maximumHitPoints);
   }
   showHitPointMethod();
   if(plan.proficiency&&plan.proficiency.before!==plan.proficiency.after){
    el(form,'p','Бонус мастерства: '+sign(plan.proficiency.before)+' → '+sign(plan.proficiency.after)+'.');
   }
   renderCombatChanges(form,plan.features);
   if(plan.entry?.choiceOptions?.length){
    const group=section(form,'Владения на выбор');
    for(const option of plan.entry.choiceOptions){
     select(group,trainingLabel(option.kind),[['','Выбрать вручную позже'],
      ...option.ids.map(id=>[id,proficiencies[id]||id])],draft.training[option.kind],value=>{draft.training[option.kind]=value;});
    }
   }
   const subclass=plan.artificerSpecialty??plan.nativeSubclass;
   if(subclass?.options?.length){
    const group=section(form,'Подкласс');
    const chosen=select(group,'Подкласс',[['','Оставить текущий или выбрать позже'],...subclass.options.map(id=>[id,subclasses[id]||id])],
     draft.subclassId||subclass.currentId,value=>{draft.subclassId=value;draft.landCantripId='';draft.landTerrainId='';void loadPlan();});
    if(subclass.currentId)chosen.disabled=true;
    list(group,subclass.warnings.map(hint));
    if(subclass.land){
     for(const [key,items,title] of [['landCantripId',subclass.land.cantrips,'Заговор Круга Земли'],
      ['landTerrainId',subclass.land.terrains,'Местность']]){
      if(!items.length)continue;
      const choice=select(group,title,[['','Выбрать позже'],...items.map(item=>[item.id,item.name?.ru??item.name??item.id])],
       draft[key]||subclass.land[key],value=>{draft[key]=value;void loadPlan();});
      if(!draft[key]&&subclass.land[key])choice.disabled=true;
     }
    }
   }
   navigation(2,()=>render('class'),()=>{
    if(reviewedSelection!==JSON.stringify(planSelection())){
     void loadPlan();
     return;
    }
    try{readHitPoints();}catch(error){
     report('');
     hpProblem.hidden=false;
     hpProblem.textContent=error.message;
     hpInput.setAttribute('aria-invalid','true');
     hpInput.setAttribute('aria-describedby',hpProblem.id);
     hpInput.focus({preventScroll:true});
     hpProblem.scrollIntoView?.({block:'start',inline:'nearest',behavior:'instant'});
     hpInput.scrollIntoView?.({block:'nearest',inline:'nearest',behavior:'instant'});
     return;
    }
    report('');
    render('spells');
   });
   return title;
  }
  function renderSpells(){
   const title=heading('Заклинания');
   const form=el(body,'section');
   form.className='class-advancement advancement-spell-step';
   const spells=plan.spellChoices;
   renderOwnSpellCircle(form,plan);
   renderSpellPools(form,plan.spellcasting,{compact:true});
   renderPreparation(form,spells?.preparation);
   const hasChoices=spells?.bookOptions||spells?.learning?.length||spells?.replacement?.fromOptions?.length;
   if(!hasChoices)el(form,'p','На этой ступени нет выбора заклинаний.');
   renderSpellGrants(form,spells);
   const groups=el(form,'div');
   groups.className='advancement-spell-groups';
   if(spells?.bookOptions)spellPicker(groups,'Записи в книгу',{...spells.bookOptions,count:spells.bookChoice.count},
    draft.book,value=>{draft.book=value;replacement?.refresh();},draft.spellSearch.book??={query:''});
   for(const group of spells?.learning??[]){
    if(draft.spells[group.kind]===undefined&&group.options?.some(row=>row.catalogId===group.requiredSpellId)){
     draft.spells[group.kind]=[group.requiredSpellId];
    }
    spellPicker(groups,choices[group.kind]||'Заклинания',group,draft.spells[group.kind],value=>{draft.spells[group.kind]=value;replacement?.refresh();},
     draft.spellSearch[group.kind]??={query:''});
   }
   const replacement=spells?.replacement?.fromOptions?.length?renderReplacement(form,spells.replacement):null;
   const next=navigation(3,()=>render('changes'),()=>{
    try{readReplacement();}catch(error){
     if(!replacement?.showProblem(error,next.parentElement))reportError(error.message);
     return;
    }
    report('');
    render('abilities');
   });
   return title;
  }
  function renderAbilities(){
   const title=heading('Характеристики и черты');
   const form=el(body,'section');
   form.className='class-advancement advancement-ability-step';
   const controls=new Map();
   if(plan.featChoice)renderAbilityChoices(form,controls);
   else el(form,'p','На этой ступени нет выбора характеристик или черты.');
   const review=field(form,'Остальные классовые эффекты сверены вручную','checkbox',draft.reviewed,value=>{draft.reviewed=value;});
   const problem=el(body,'p');
   problem.id='advancement-review-problem';
   problem.className='advancement-action-error';
   problem.tabIndex=-1;
   problem.hidden=true;
   problem.setAttribute('role','alert');
   controls.set('review',review);
   let clearFieldProblem=null;
   const clearProblem=()=>{
    clearFieldProblem?.();
    clearFieldProblem=null;
    problem.hidden=true;
    problem.textContent='';
   };
   form.addEventListener('input',clearProblem);
   form.addEventListener('change',clearProblem);
   const reviewButton=navigation(4,()=>render('spells'),()=>{
    clearProblem();
    return verify(reviewButton,(message,key)=>{
     report('');
     const control=controls.get(key);
     if(key==='feat'&&control?.type==='search')message='Черт не найдено. Измени запрос или очисти поиск.';
     const inline=control&&control!==review;
     const notice=inline?el(control.parentElement,'span'):problem;
     if(inline){
      notice.id='advancement-choice-problem';
      notice.className='advancement-action-error';
      notice.setAttribute('role','alert');
     }
     notice.hidden=false;
     notice.textContent=message;
     if(control){
      const description=control.getAttribute('aria-describedby');
      control.setAttribute('aria-invalid','true');
      control.setAttribute('aria-describedby',[description,notice.id].filter(Boolean).join(' '));
      clearFieldProblem=()=>{
       if(inline)notice.remove();
       control.removeAttribute('aria-invalid');
       if(description)control.setAttribute('aria-describedby',description);
       else control.removeAttribute('aria-describedby');
      };
     }
     if(ownsFocus()){
      (control??notice).focus({preventScroll:true});
      notice.scrollIntoView?.({block:'center',inline:'nearest',behavior:'instant'});
      control?.parentElement.scrollIntoView?.({block:'nearest',inline:'nearest',behavior:'instant'});
     }
    });
   },'Проверить повышение');
   return title;
  }
  function renderAbilityChoices(parent,controls){
   const group=section(parent,'Характеристики или черта');
   const modes=[['manual','Учесть вручную']];
   if(plan.mode==='review')modes.push(['abilities','Повысить характеристики']);
   if(plan.featOptions?.length)modes.push(['feat','Выбрать черту']);
   modes.push(['manual-feat','Ввести название черты']);
   select(group,'Что получить',modes,draft.choiceKind,value=>{draft.choiceKind=value;render('abilities');});
   if(draft.choiceKind==='abilities'){
    const points=el(group,'p');
    points.id='advancement-ability-points';
    points.setAttribute('role','status');
    const updatePoints=()=>{
     const {bounded,total}=describeAbilityIncreases(draft.abilities);
     const message=bounded?'Распределено '+total+' из '+abilityImprovementPoints+'.':
      abilityRangeMessage;
     if(points.textContent!==message)points.textContent=message;
    };
    for(const [id,label] of Object.entries(abilities)){
     const input=field(group,label,'number',draft.abilities[id]??'0',value=>{
      draft.abilities[id]=value;
      updatePoints();
     });
     controls.set(id,input);
     input.min='0';
     input.max=String(abilityImprovementPoints);
     input.setAttribute('aria-describedby',points.id);
     input.addEventListener('focus',()=>{
      const scroller=root.closest('#dialog-content');
      const actions=body.querySelector('[data-wizard-review-action]');
      if(!scroller||!actions)return;
      const frame=scroller.getBoundingClientRect();
      const rect=input.getBoundingClientRect();
      if(rect.top<frame.top||rect.bottom>Math.min(frame.bottom,actions.getBoundingClientRect().top)){
       input.scrollIntoView?.({block:'center',inline:'nearest',behavior:'instant'});
      }
     });
    }
    updatePoints();
   }else if(draft.choiceKind==='feat'){
    const feats=plan.featOptions??[];
    const search=field(group,'Поиск черты на русском или английском','search',draft.featQuery,value=>{
     draft.featQuery=value;
     updateList();
    });
    search.maxLength=120;
    search.addEventListener('focus',()=>search.scrollIntoView?.({block:'nearest'}));
    const searchStatus=el(group,'p');
    searchStatus.className='small';
    searchStatus.setAttribute('role','status');
    const picker=select(group,'Черта',[],draft.featId,value=>{
     if(draft.featId===value)return;
     draft.featId=value;
     draft.featAgreed=false;
     agreement.checked=false;
     updateList();
     showSelection();
    });
    const updateList=()=>{
     SkazClassAdvancement.refreshFeatOptions(picker,searchStatus,feats,search.value,draft.featId??'');
     controls.set('feat',SkazClassAdvancement.featCorrectionTarget(picker,search));
    };
    updateList();
    const details=el(group,'div');
    details.className='advancement-feat-details';
    details.setAttribute('role','status');
    function showSelection(){
     details.replaceChildren();
     const selected=feats.find(row=>row.id===draft.featId);
     if(!selected)return;
     el(details,'p',selected.name.ru).className='advancement-selected-feat';
     showFeatRules(details,selected);
    }
    showSelection();
   }else if(draft.choiceKind==='manual-feat'){
    const name=field(group,'Название черты','text',draft.featName,value=>{
     if((draft.featName??'').trim()!==value.trim()){
      draft.manualFeatAgreed=false;
      agreement.checked=false;
     }
     draft.featName=value;
    });
    name.maxLength=120;
    controls.set('manual-feat',name);
   }
   const agreementKey=draft.choiceKind==='manual-feat'?'manualFeatAgreed':'featAgreed';
   const agreement=['feat','manual-feat'].includes(draft.choiceKind)
    ?field(group,'Согласовано с мастером (необязательно)','checkbox',draft[agreementKey],value=>{draft[agreementKey]=value;})
    :null;
  }
  function renderReplacement(parent,options){
   const group=section(parent,'Замена известного заклинания');
   let destination=null,invalidField=null;
   const pair=el(group,'div');
   pair.className='advancement-replacement-pair';
   const source=spellSelect(el(pair,'div'),{
    label:'Какое заменить',searchLabel:'Поиск среди известных',queryKey:'replacementFrom',
    rows:options.fromOptions.map(row=>({...row,id:sourceIdentity(row)})),
    value:draft.replacementFrom,placeholder:'Без замены',change:value=>{
     clearProblem();
     draft.replacementFrom=value;
     draft.replacementTo='';
     delete draft.spellSearch.replacementTo;
     renderDestination();
    },
   });
   const destinationGroup=el(pair,'div');
   const feedback=el(group,'div');
   feedback.className='advancement-replacement-feedback';
   const summary=el(feedback,'span');
   summary.setAttribute('role','status');
   const problem=el(feedback,'span');
   problem.id='advancement-replacement-problem';
   problem.className='advancement-action-error';
   problem.hidden=true;
   problem.setAttribute('role','alert');
   renderDestination();
   return {showProblem,refresh(){
    if(invalidField&&draft.replacementTo&&!replacementConflict())clearProblem();
    if(!invalidField)showSummary();
   }};
   function showProblem(error,actions){
    const field=error.replacementField==='destination'?destination:source;
    if(!field)return false;
    report('');
    clearProblem();
    invalidField=field;
    field.setAttribute('aria-invalid','true');
    field.setAttribute('aria-describedby',problem.id);
    feedback.hidden=false;
    summary.textContent='';
    problem.hidden=false;
    problem.textContent=error.message;
    field.focus({preventScroll:true});
    field.scrollIntoView?.({block:'center',inline:'nearest',behavior:'instant'});
    if(wizardViewport){
     const frame=wizardViewport.getBoundingClientRect();
     const bottom=Math.min(frame.bottom,actions.getBoundingClientRect().top);
     const overlap=Math.ceil(problem.getBoundingClientRect().bottom+6-bottom);
     const room=Math.floor(field.getBoundingClientRect().top-frame.top-6);
     if(overlap>0&&room>0)wizardViewport.scrollTop+=Math.min(overlap,room);
    }
    return true;
   }
   function renderDestination(){
    destinationGroup.replaceChildren();
    feedback.hidden=!draft.replacementFrom;
    destination=draft.replacementFrom?spellSelect(destinationGroup,{
     label:'Какое изучить',searchLabel:'Поиск нового заклинания',queryKey:'replacementTo',
     rows:options.options.map(row=>({...row,id:row.catalogId})),
     value:draft.replacementTo,placeholder:'Выбери…',
     change:value=>{draft.replacementTo=value;clearProblem();showSummary();},
    }):null;
    showSummary();
   }
   function spellSelect(parent,{label,searchLabel,queryKey,rows,value,placeholder,change}){
    if(rows.length<=1)return select(parent,label,[['',placeholder],...rows.map(row=>[row.id,spellTitle(row)])],value,change);
    const query=field(parent,searchLabel,'search',draft.spellSearch[queryKey]??'',text=>{
     draft.spellSearch[queryKey]=text;
     update();
    });
    query.maxLength=120;
    const status=el(parent,'div');
    status.className='small';
    status.setAttribute('role','status');
    const picker=select(parent,label,[],value,selected=>{
     if(value===selected)return;
     value=selected;
     update();
     change(selected);
    });
    const update=()=>SkazClassAdvancement.refreshNamedOptions(picker,status,rows,query.value,value,
     {placeholder,title:spellTitle});
    update();
    return picker;
   }
   function spellTitle(row){
    return row.name.ru+' · '+spellLevel(row.level);
   }
   function showSummary(){
    const prior=options.fromOptions.find(row=>sourceIdentity(row)===draft.replacementFrom);
    const learned=options.options.find(row=>row.catalogId===draft.replacementTo);
    const conflict=replacementConflict();
    summary.textContent=conflict||(prior&&learned?'«'+prior.name.ru+'» → «'+spellTitle(learned)+'»':'');
   }
   function clearProblem(){
    invalidField?.removeAttribute('aria-invalid');
    invalidField?.removeAttribute('aria-describedby');
    invalidField=null;
    problem.hidden=true;
    problem.textContent='';
   }
  }
  function reportError(message){
   report(message);
   status.scrollIntoView?.({block:'nearest'});
  }
  function readHitPoints(){
   if(draft.hpKind==='fixed')return {kind:'fixed'};
   const point=Number(hitPointValue());
   if(draft.hpKind==='roll'){
    const maximum=maximumHitRoll();
    if(!Number.isInteger(point)||point<1||point>maximum)throw Error('Введи целый результат броска от 1 до '+maximum+'.');
    return {kind:'roll',value:point};
   }
   if(!Number.isInteger(point)||point<1||point>maximumHitPoints)throw Error('Целое от '+minimumHitPoints()+' до '+maximumHitPoints+'.');
   if(point<minimumHitPoints())throw Error('Максимум не может быть меньше текущих хитов ('+current.multiclass.hp+').');
   return {kind:'manual',maximum:point};
  }
  function requestChanges(){
   const hitPoints=readHitPoints();
   let choice={kind:'manual'};
   if(draft.choiceKind==='abilities'){
    const {increases,invalid,total}=describeAbilityIncreases(draft.abilities);
    if(invalid||total!==abilityImprovementPoints){
     const ids=Object.keys(increases);
     const choiceField=invalid??ids.find(id=>increases[id])??ids[0];
     const message=invalid?abilityRangeMessage:abilityImprovementPoints+' очка или «Учесть вручную».';
     throw Object.assign(Error(message),{choiceField});
    }
    choice={kind:'abilities',increases};
   }
   if(draft.choiceKind==='feat'||draft.choiceKind==='manual-feat'){
    const value=draft.choiceKind==='feat'?{catalogId:draft.featId}:{name:draft.featName?.trim()};
    if(!Object.values(value)[0]){
     const message=draft.choiceKind==='feat'?'Выбери черту из списка.':'Введи название.';
     throw Object.assign(Error(message),{choiceField:draft.choiceKind});
    }
    const agreement=draft.choiceKind==='feat'?draft.featAgreed:draft.manualFeatAgreed;
    choice={kind:'feat',feat:{...value,agreedWithGm:!!agreement}};
   }
   const selected=planSelection();
   const {kind,...targets}=selected;
   const subclassId=selected.subclassId??plan.nativeSubclass?.learningSubclassId;
   const payload={...targets,...(subclassId?{subclassId}:{}),hitPoints,reviewedManually:true,
    ...(target.kind==='raise'?{choice}:{selections:Object.entries(draft.training).filter(([,id])=>id).map(([kind,id])=>({kind,id})),agreedWithGm:draft.agreed}),
    ...(draft.book.length?{bookSelections:draft.book}:{}),
    ...(Object.keys(draft.spells).length?{spellSelections:draft.spells}:{})};
   const replacement=readReplacement();
   if(replacement)payload.spellReplacement=replacement;
   return {payload,selection:selected,increases:choice.increases??null};
  }
  function replacementConflict(){
   const id=draft.replacementTo;
   return id&&(draft.book.includes(id)||Object.values(draft.spells).some(ids=>ids.includes(id)))
    ?'Уже выбрано выше.':'';
  }
  function readReplacement(){
   if(!draft.replacementFrom)return null;
   const replaced=plan.spellChoices?.replacement?.fromOptions?.find(row=>sourceIdentity(row)===draft.replacementFrom);
   if(!replaced)throw Object.assign(Error('Источник замены изменился. Выбери его снова.'),{replacementField:'source'});
   if(!draft.replacementTo)throw Object.assign(Error('Выбери замену.'),{replacementField:'destination'});
   const conflict=replacementConflict();
   if(conflict)throw Object.assign(Error(conflict),{replacementField:'destination'});
   return {catalogId:replaced.catalogId,sourceKey:replaced.sourceKey,newCatalogId:draft.replacementTo};
  }
  async function verify(waitingButton,showProblem){
   if(busy||!alive())return;
   dismissPlanError();
   if(!draft.reviewed)return showProblem('Отметь, что остальные эффекты сверены вручную.','review');
   let changes;
   try{changes=requestChanges();}catch(error){showProblem(error.message,error.choiceField);return;}
   const origin={node:document.activeElement};
   busy=true;
   lock(true,waitingButton);
   announceWaiting(waitingButton,'Сверка…','Проверяю итог…');
   try{
    const hp=changes.payload.hitPoints;
    const reply=await transport.multiclassPlan(current.multiclass.revision,changes.selection,changes.increases,hp.kind==='roll'?hp.value:null);
    if(!alive())return;
    if(reply.plan.mode!=='review'&&!(hp.kind==='manual'&&manualHitPoints(reply.plan))){
     showProblem(hint(reply.plan.reason));return;
    }
    if(hp.kind!=='manual'&&hitPointForecast(current.multiclass,reply.plan,hp).after>maximumHitPoints){
     render('changes',origin);
     const message='Расчётный максимум выше '+maximumHitPoints+'. Укажи итоговый максимум вручную.';
     if(ownsFocus())reportError(message);else report(message);
     return;
    }
    const previousMode=draft.choiceKind;
    const missing=reconcileFeatDraft(reply.plan);
    const featChanged=draft.choiceKind!==previousMode||missing&&previousMode==='feat';
    const spells=reply.plan.spellChoices;
    const missingSpells=reconcileSpellDraft(spells);
    // Keep the preparatory view based on current abilities, even after reviewing their proposed increases.
    const spellChoices=spells&&{...spells,preparation:plan.spellChoices?.preparation??null};
    plan={...plan,featOptions:reply.plan.featOptions,featChoice:reply.plan.featChoice,spellChoices};
    if(featChanged||missingSpells){
     checked=null;
     const featNotice=featChanged?(missing?missingFeatMessage:'Варианты на этой ступени изменились. Сверь выбор снова.'):'';
     report([featNotice,missingSpells?missingSpellMessage:''].filter(Boolean).join(' '));
     render(missingSpells?'spells':'abilities',origin);
     return;
    }
    checked={...changes,plan:reply.plan};
    report('');
    render('review',origin);
   }catch(error){
    if(alive()){
     if(error.status===409)fail(error,false,{preserveFocus:!ownsFocus()});
     else if(onPlanError&&retryableRead(error)){
      showPlanError(error.message,waitingButton,'Проверить повышение');
     }else showProblem(error.message);
    }
   }finally{
    busy=false;
    announceWaiting(waitingButton);
    if(alive())lock(false);
   }
  }
  function renderReview(){
   const title=heading('Итог повышения');
   const next=checked.plan,payload=checked.payload;
   const selectedRow=current.multiclass.rows.find(row=>row.key===target.classKey);
   const level=next.classLevel?.after??(target.kind==='enter'?1:(selectedRow?.level??0)+1);
   if(level)el(body,'p',name(next.classId??target.classId??selectedRow?.classId)+' · '+(level-1)+' → '+level);
   el(body,'p','Общий уровень: '+current.level+' → '+(current.level+1)+'.');
   el(body,'p',hitPointSummary(hitPointForecast(current.multiclass,next,payload.hitPoints)));
   if(payload.hitPoints.kind==='manual'){
    el(body,'p','Максимум задан вручную. Прибавки за уровень и Телосложение отдельно не начисляются.');
   }else if(payload.hitPoints.kind==='roll'){
    const die=next.hitDie===undefined?'':' к'+next.hitDie;
    el(body,'p','Результат броска'+die+': '+payload.hitPoints.value+'.');
   }
   const retroactive=next.hitPoints?.retroactive;
   if(payload.hitPoints.kind!=='manual'&&Number.isSafeInteger(retroactive)&&retroactive!==0){
    el(body,'p','За новую ступень: '+sign(next.hitPoints.fromLevel)+'; за прежние уровни от Телосложения: '+sign(retroactive)+'.');
   }
   if(next.proficiency)el(body,'p','Бонус мастерства: '+sign(next.proficiency.before)+' → '+sign(next.proficiency.after)+'.');
   renderCombatChanges(body,next.features);
   if(payload.choice?.increases){
    el(body,'h4','Характеристики');
    list(body,Object.entries(payload.choice.increases).filter(([,v])=>v).map(([id,increase])=>{
     const updated=next.updatedAbilities?.[id];
     return Number.isSafeInteger(updated)?abilities[id]+': '+updated+' ('+sign(increase)+')':abilities[id]+' '+sign(increase);
    }));
   }
   if(payload.choice?.feat){
    const reference=next.featOptions?.find(row=>row.id===payload.choice.feat.catalogId);
    el(body,'p',SkazClassAdvancement.featSummaryLabel(payload.choice.feat.name??reference?.name.ru,payload.choice.feat.agreedWithGm));
    showFeatRules(body,reference);
   }
   renderOwnSpellCircle(body,next);
   renderSpellPools(body,next.spellcasting);
   renderPreparation(body,next.spellChoices?.preparation);
   renderChosenSpells(body,next.spellChoices,payload);
   if(payload.subclassId)el(body,'p','Подкласс: '+(subclasses[payload.subclassId]||payload.subclassId)+'.');
   renderSpellGrants(body,next.spellChoices);
   checkPrerequisites(next.entry,{agreed:payload.agreedWithGm===true});
   if(next.entry?.choiceOptions?.length){
    for(const {kind} of next.entry.choiceOptions){
     const choice=payload.selections?.find(row=>row.kind===kind);
     el(body,'p',trainingLabel(kind)+': '+(choice?(proficiencies[choice.id]||choice.id):'выбрать позже')+'.');
    }
   }else if(payload.selections?.length){
    el(body,'p','Выбранные владения: '+payload.selections.map(({id})=>proficiencies[id]||id).join(', ')+'.');
   }
   const confirm=navigation(5,()=>{checked=null;report('');render('abilities');},
    event=>send(target.kind,payload,event?.currentTarget),'Подтвердить повышение');
   confirm.setAttribute('aria-label',confirm.textContent);
   return title;
  }
  function renderCombatChanges(parent,features){
   if(!features)return;
   const {before,after}=features;
   const rows=[
    ['Атаки за действие «Атака»',before?.attackAction?.standard?.extraAttackLimit,after?.attackAction?.standard?.extraAttackLimit],
    ['Божественный канал',before?.channelDivinity?.maximum,after?.channelDivinity?.maximum],
   ];
   for(const [label,from,to] of rows){
    if(Number.isInteger(from)&&Number.isInteger(to)&&from!==to)el(parent,'p',label+': '+from+' → '+to+'.');
   }
  }
  function selectedSpellGroups(spellChoices,payload){
   const groups=[];
   if(!spellChoices)return groups;
   const add=(caption,options,expected,selected=[])=>{
    if(!Array.isArray(options))return;
    const names=selected.map(id=>options.find(row=>row.catalogId===id)?.name.ru).filter(Boolean);
    groups.push({caption,names,selection:describeSpellCount(selected.length,expected)});
   };
   add('Записи в книгу',spellChoices.bookOptions?.options,spellChoices.bookChoice?.count,payload.bookSelections);
   for(const group of spellChoices.learning??[]){
    add(choices[group.kind]||'Заклинания',group.options,group.count,payload.spellSelections?.[group.kind]);
   }
   const replacement=payload.spellReplacement;
   if(replacement){
    const prior=spellChoices.replacement?.fromOptions?.find(row=>sourceIdentity(row)===sourceIdentity(replacement));
    const learned=spellChoices.replacement?.options?.find(row=>row.catalogId===replacement.newCatalogId);
    if(prior&&learned){
     groups.push({caption:'Замена известного заклинания',names:['«'+prior.name.ru+'» → «'+learned.name.ru+'»'],replacement:true});
    }
   }
   return groups;
  }
  function renderChosenSpells(parent,spellChoices,payload){
   for(const {caption,names,selection,replacement} of selectedSpellGroups(spellChoices,payload)){
    if(!names.length&&!selection?.warning)continue;
    el(parent,'h4',caption);
    if(selection?.warning)el(parent,'p',selection.text+'. '+selection.warning).className='advancement-choice-warning';
    if(replacement)el(parent,'p',names[0]);
    else list(parent,names);
   }
  }
  function renderOwnSpellCircle(parent,data){
   const circle=data.spellcasting?.after?.classCircles?.[data.classId];
   if(Number.isSafeInteger(circle)&&circle>0){
    el(parent,'p',name(data.classId)+' · собственный круг: '+circle+'.');
    if(data.spellcasting.after.shared?.slots?.some((count,index)=>index+1>circle&&count>0)){
     el(parent,'p','Общие ячейки выше '+circle+'-го круга позволяют усилить подходящие заклинания, но не открывают новые круги этому классу.');
    }
   }
  }
  function renderSpellPools(parent,pools,{compact=false}={}){
   if(!pools)return;
   if(pools.after?.shared?.slots?.some(count=>count>0)||pools.after?.pact?.count){
    el(parent,'p','По правилам указаны максимумы ячеек. Ручные счётчики ячеек и их остатки сохранятся.');
   }
   const slots=pool=>pool?pool.shared?.slots??[]:null;
   const before=slots(pools.before),after=slots(pools.after);
   const count=(values,index)=>values===null?null:values[index]??0;
   let rows;
   for(let i=0;i<Math.max(before?.length??0,after?.length??0);i++){
    const from=count(before,i),to=count(after,i);
    if(!from&&!to)continue;
    if(!rows){
     const container=compact?el(parent,'details'):parent;
     if(compact){
      container.className='advancement-slot-details';
      el(container,'summary','Сравнить ячейки по кругам');
     }
     const table=el(container,'table');
     table.className='advancement-slot-limits';
     el(table,'caption','Общие ячейки · максимум');
     const header=el(el(table,'thead'),'tr');
     for(const label of ['Круг','Сейчас','После'])el(header,'th',label).setAttribute('scope','col');
     rows=el(table,'tbody');
    }
    const row=el(rows,'tr');
    el(row,'th',String(i+1)).setAttribute('scope','row');
    el(row,'td',String(from??'неизвестно'));
    const result=el(row,'td');
    const changed=from!==null&&to!==null&&from!==to;
    if(changed)el(result,'strong',String(to));
    else result.textContent=String(to??'неизвестно');
   }
   const pact=pool=>!pool?'неизвестно':pool.pact?.count?pool.pact.count+' яч. '+pool.pact.circle+' круга':'—';
   if(pools.before?.pact?.count||pools.after?.pact?.count){
    const from=pact(pools.before),to=pact(pools.after);
    el(parent,'p','Магия договора: '+(from===to?to:from+' → '+to)+'.');
   }
  }
  function renderPreparation(parent,preparation){
   const rows=Object.entries(preparation?.after??{}).filter(([id,totals])=>names.has(id)&&totals&&Object.hasOwn(totals,'limit'));
   if(!rows.length)return;
   el(parent,'h4','Подготовка заклинаний по классам');
   const limit=value=>Number.isSafeInteger(value)&&value>=1?String(value):'неизвестен';
   list(parent,rows.map(([classId,totals])=>{
    const current=preparation.before?.[classId];
    const before=current?limit(current.limit):null,after=limit(totals.limit);
    const maximum=before!==null&&before!==after?before+' → '+after:after;
    const prepared=Number.isSafeInteger(totals.ordinaryPrepared)
     ?'Подготовлено: '+totals.ordinaryPrepared:'Число подготовленных неизвестно';
    const alwaysBefore=current?.alwaysPrepared,alwaysAfter=totals.alwaysPrepared;
    const hasAlways=Number.isSafeInteger(alwaysAfter)&&(alwaysAfter>0||alwaysBefore>0);
    const always=hasAlways?' · всегда подготовлено: '+
     (Number.isSafeInteger(alwaysBefore)&&alwaysBefore!==alwaysAfter?alwaysBefore+' → '+alwaysAfter:alwaysAfter):'';
    const excess=Number.isSafeInteger(totals.overLimit)&&totals.overLimit>0?' · сверх предела: '+totals.overLimit:'';
    return name(classId)+' · предел: '+maximum+'. '+prepared+always+excess+'.';
   }));
  }
  function renderSpellGrants(parent,spells){
   const groups=['specialtySpells','legacySubclassSpells','nativeSubclassSpells','nativeLandCantrip']
    .map(key=>({group:spells?.[key],kind:key==='nativeLandCantrip'?'Дополнительный заговор':'Всегда подготовлены'}))
    .filter(({group})=>group?.grants?.length||group?.unavailable?.length);
   if(!groups.length)return;
   el(parent,'h4','Новые заклинания от подкласса');
   for(const {group,kind} of groups){
    const subclass=Object.hasOwn(subclasses,group.subclassId)?subclasses[group.subclassId]:'Подкласс';
    el(parent,'p',subclass+' · '+kind);
    const names=group.grants.map(row=>spells.grantedSpellNames?.[row.catalogId]??row.name?.ru)
     .filter(name=>typeof name==='string'&&name.trim());
    list(parent,names);
    if(names.length<group.grants.length)el(parent,'p','Часть названий недоступна.');
    if(group.unavailable.length)el(parent,'p','Требуют ручной сверки: '+group.unavailable.length+'.');
   }
  }
  const beforeLock=new WeakMap();
  function lock(value=true,waitingButton=null){
   for(const node of body.querySelectorAll('button,input,select')){
    if(value){
     if(!beforeLock.has(node))beforeLock.set(node,node.disabled);
     node.disabled=node!==waitingButton;
    }else if(beforeLock.has(node)){
     node.disabled=beforeLock.get(node);
     beforeLock.delete(node);
    }
   }
  }
  function compositionLabel(rows){
   return rows.map(row=>(row.classId?name(row.classId):'—')+' '+(row.level||'—')).join(' / ');
  }
  function sameComposition(expected,rows){
   // A new confirmation has no keys yet. Existing plans also depend on stable class identities.
   return expected.length===rows.length&&expected.every(saved=>rows.some(row=>
    row.classId===saved.classId&&row.level===saved.level&&(saved.key===undefined||row.key===saved.key)));
  }
  function fail(error,writeRejected=false,{preserveFocus=false,confirmedRows=null}={}){
   if(!writeRejected&&error.status!==409){
    report(error.message);
    return;
   }
   // Even unchanged class levels can hide a newer sheet (e.g. HP in another tab).
   if(error.status===409)onSheetStale();
   const uncertain=unconfirmed;
   const priorChoices=checked?selectedSpellGroups(checked.plan.spellChoices,checked.payload).flatMap(group=>group.names):[];
   checked=null;
   report('');
   clearBody();
   const recovery=el(body,'section');
   const title=heading(uncertain?'Сверь сохранённый уровень':error.status===409?'Герой изменился':'Сохранение отклонено',recovery);
   recoveryNote=el(recovery,'p');
   recoveryNote.id='multiclass-recovery-description';
   title.setAttribute('aria-describedby',recoveryNote.id);
   updateStatusVisibility();
   const reason=error.message+(uncertain?' Результат первой записи пока неизвестен.':'');
   report(reason);
   const refresh=action(controls(recovery),'Обновить план',async()=>{
    if(busy||!alive())return;
    dismissPlanError();
    busy=true;
    lock(true,refresh);
    announceWaiting(refresh,'Обновляю…','Загружаю героя…');
    let fresh;
    try{
     fresh=await transport.classes();
     if(!fresh.multiclass)throw Error('Мультиклассовое повышение сейчас недоступно.');
    }catch(error){
     if(alive()){
      reportRecoveryReadError(error,reason,refresh);
     }
    }finally{
     busy=false;
     announceWaiting(refresh);
     if(alive())lock(false);
    }
    if(!fresh?.multiclass||!alive())return;
    const previous=current.multiclass.rows.find(row=>row.key===target?.classKey);
    const unchanged=current.level===fresh.level&&!fresh.multiclass.requiresLevelReview&&
     current.multiclass.firstClassKey===fresh.multiclass.firstClassKey&&
     sameComposition(current.multiclass.rows,fresh.multiclass.rows);
    const sameStep=unchanged&&(target?.kind==='enter'?!fresh.multiclass.rows.some(row=>row.classId===target.classId):Boolean(previous));
    // Keep edits across unrelated revisions, but never offer an outdated split
    // under the new revision after the class source itself changed.
    if(!fresh.multiclass.rows.length&&(current.level!==fresh.level||
       current.multiclass.classLabel!==fresh.multiclass.classLabel||
       current.sheetClass?.slug!==fresh.sheetClass?.slug||current.multiclass.rows.length)){
     const typed=compositionLabel(baseline);
     previousInput='Состав в листе изменился. До обновления ты ввёл: '+typed+
      (firstClassId?' (первый класс — '+name(firstClassId)+')':'')+'. Проверь новые уровни перед подтверждением.';
     resetComposition(fresh);
    }
    unconfirmed=false;
    onWriteSettled();
    if(confirmedRows&&fresh.multiclass.rows.length){
     showSavedClasses(fresh,confirmedRows,refresh,'Уровни сверены. Выбери следующий шаг.');
     return;
    }
    if(target&&!unchanged&&fresh.multiclass.rows.length){
     const choice=previous?.classId??target.classId;
     showSavedClasses(fresh,current.multiclass.rows,refresh,'',{changedPlan:true,choice,priorChoices});
     return;
    }
    current=fresh;
    if(!uncertain&&sameStep){await loadPlan(refresh,{recoveryReason:reason});return;}
    target=null;
    draft=null;
    plan=null;
    report('Уровни сверены. Выбери следующий шаг.');
    render('class',{node:refresh});
   },true);
   refresh.setAttribute('aria-describedby',recoveryNote.id);
   refresh.setAttribute('data-advancement-recovery-action','');
   if(!uncertain&&onManual)action(controls(recovery),'Изменить уровни вручную',onManual);
   if(!preserveFocus){
    recovery.scrollIntoView?.({block:'nearest',inline:'nearest',behavior:'instant'});
    title.focus({preventScroll:true});
   }
  }
  function showSavedClasses(fresh,confirmedRows,origin,message,{changedPlan=false,choice=intendedRaise,priorChoices=[],savedRevision=null}={}){
   // A confirmation and its refresh can straddle another
   // device's level-up. Never carry a 6 → 7 selection over to 7 → 8.
   const {rows,requiresLevelReview}=fresh.multiclass;
   const changed=confirmedRows&&!sameComposition(confirmedRows,rows);
   const savedFirst=rows.find(row=>row.key===fresh.multiclass.firstClassKey)?.classId??null;
   const originChanged=confirmedRows&&!changedPlan&&rows.length&&savedFirst!==firstClassId;
   let update=null;
   if(changedPlan||changed||requiresLevelReview||originChanged){
    onSheetStale();
    const chosen=choice&&rows.find(row=>row.classId===choice);
    const detail=Number.isInteger(chosen?.level)?name(chosen.classId)+' · текущий уровень '+chosen.level+'. ':'';
    const originNotice=originChanged?'Первый класс в листе — '+(savedFirst?name(savedFirst):'не указан')+
     '. В твоём варианте — '+(firstClassId?name(firstClassId):'не указан')+'. ':'';
    const levelNotice=changedPlan?'Состав классов изменился. ':changed||requiresLevelReview?'После сверки уровни изменились. ':'';
    update=levelNotice+originNotice+detail+
     (rows.length&&!requiresLevelReview?'Выбери класс для нового повышения.':'Проверь текущий состав.');
    if(priorChoices.length)update+=' Сверь во вкладке «Магия» выбор из прежнего плана — '+priorChoices.join(', ')+'.';
    resetComposition(fresh);
    target=null;
    draft=null;
    plan=null;
    preferredEntry=null;
   }
   current=fresh;
   // A concurrent edit can leave the class picker valid but the accepted sheet stale.
   if(!update&&Number.isInteger(savedRevision)&&fresh.multiclass.revision>savedRevision)onSheetStale();
   const raiseKey=!update&&intendedRaise&&rows.find(row=>row.classId===intendedRaise)?.key;
   report(update?'':raiseKey?'В листе — '+compositionLabel(rows)+'. Для повышения нажми «Далее».':message);
   render('class',{node:origin,raiseKey},update);
  }
  async function readSavedClasses(message,confirmedRows,savedRevision){
   const origin=body.contains(document.activeElement)?document.activeElement:null;
   clearBody();
   heading(message);
   const retry=action(controls(),'Перечитать классы',()=>{
    if(!busy&&alive())return read();
   },true);
   retry.hidden=true;
   return read();
   async function read(){
    busy=true;
    const retrying=!retry.hidden;
    if(retrying)announceWaiting(retry,'Загружаю…','Загружаю список классов…');
    else report('Загружаю список классов…');
    try{
     const fresh=await transport.classes();
     if(!alive())return;
     if(!fresh.multiclass)throw Error('Мультиклассовый план сейчас недоступен.');
     showSavedClasses(fresh,confirmedRows,retry.hidden?origin:retry,message,{savedRevision});
    }catch(error){
     if(!alive())return;
     report(error.message);
     retry.hidden=false;
    }finally{
     busy=false;
     if(retrying)announceWaiting(retry);
     if(alive()&&!retry.hidden){
      if(document.activeElement===document.body||document.activeElement===origin||body.contains(document.activeElement))retry.focus();
     }
    }
   }
  }
  async function send(kind,payload,waitingButton){
   if(busy||!alive()||(unconfirmed&&!pending))return;
   pending??={kind,body:JSON.stringify({version:1,mutationId:crypto.randomUUID(),expectedRevision:current.multiclass.revision,
    characterId:current.multiclass.characterId,...payload})};
   busy=true;
   lock(true,waitingButton);
   if(waitingButton)announceWaiting(waitingButton,'Сохраняю…');
   else report('Сохраняю…');
   const composition=kind==='link'||kind==='confirm';
   const confirmedRows=kind==='link'?[{classId:payload.classId,level:current.level}]:payload.classes;
   const savedMessage=composition?'Состав классов сохранён.':'Повышение сохранено.';
   try{
    let result;
    try{result=await transport.sendMulticlass(pending.body,pending.kind);}
    finally{
     if(waitingButton)announceWaiting(waitingButton);
    }
    unconfirmed=false;
    pending=null;
    if(!alive())return;
    onWriteSettled();
    onAccepted(result,kind);
    if(composition)await readSavedClasses(savedMessage,confirmedRows,result?.revision);
   }catch(error){
    if(!alive())return;
    if(!pending)await readSavedClasses(savedMessage,confirmedRows);
    else if(error.notApplied===true){
     pending=null;
     if(!unconfirmed)onWriteSettled();
     fail(error,true,{preserveFocus:!ownsFocus(),confirmedRows});
    }
    else{
     unconfirmed=true;
     const focusRetry=ownsFocus();
     clearBody();
     heading('Результат сохранения неизвестен');
     report(error.message);
     const retry=action(controls(),'Повторить сохранение',event=>send(kind,payload,event?.currentTarget),true);
     retry.setAttribute('aria-label',retry.textContent);
     if(focusRetry)retry.focus();
    }
   }finally{busy=false;if(alive())lock(false);}
  }
  render('class');
  return {get pending(){return Boolean(pending)||busy;},get writeUnconfirmed(){return unconfirmed||Boolean(pending);},
   destroy(){
    closed=true;
    dismissPlanError();
    wizardViewport?.removeAttribute('data-advancement-navigation');
    root.replaceChildren();
   }};
 }
 return {mount,classOption,entryOptions,navigationRow};
})();
