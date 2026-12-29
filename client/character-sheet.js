const SkazCharacterSheet=(()=>{
 const abilityNames={str:'СИЛ',dex:'ЛОВ',con:'ТЕЛ',int:'ИНТ',wis:'МДР',cha:'ХАР'};
 const abilityLabels={str:'Сила',dex:'Ловкость',con:'Телосложение',int:'Интеллект',wis:'Мудрость',cha:'Харизма'};
 const exact=(value,keys)=>value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).length===keys.length&&keys.every(k=>Object.hasOwn(value,k));
function validateLearning(value){if(![null,'known','prepared','spellbook'].includes(value))(()=>{throw new Error('Неверная модель изучения заклинаний');})();return value;}
function validateSaves(value){if(!Array.isArray(value)||value.length>6||new Set(value).size!==value.length||value.some(id=>!['str','dex','con','int','wis','cha'].includes(id)))throw new Error('Неверные владения спасбросками');return [...value];}
function validateCasting(value){
 if(value===null)return null;
 const bad=()=>{const message='Заклинания: характеристика int/wis/cha, СЛ 0–100, атака −20…40 или пустая поправка';(()=>{throw new Error(message);})();};
 if(!exact(value,['ability','dcOverride','attackOverride'])||!['int','wis','cha'].includes(value.ability))bad();
 for(const [key,min,max] of [['dcOverride',0,100],['attackOverride',-20,40]])if(value[key]!==null&&(!Number.isSafeInteger(value[key])||value[key]<min||value[key]>max))bad();
 return {ability:value.ability,dcOverride:value.dcOverride,attackOverride:value.attackOverride};
}
 function validate(value){
  if(!exact(value,['ruleset','ancestry','className','subclass','level','counters',...(Object.hasOwn(value||{},'dragonbornBreath')?['dragonbornBreath']:[]),...(Object.hasOwn(value||{},'spellLearning')?['spellLearning']:[]),...(Object.hasOwn(value||{},'spellcasting')?['spellcasting']:[]),...(Object.hasOwn(value||{},'saveProficiencies')?['saveProficiencies']:[]),...(Object.hasOwn(value||{},'ruleAcknowledgements')?['ruleAcknowledgements']:[])])||value.ruleset!=='5e-2014')throw new Error('Нужен ручной лист D&D 2014');
  const text=(v,empty=false)=>{if(typeof v!=='string'||v.length>80||(!empty&&!v.trim()))throw new Error('Название: до 80 символов');return v.trim();};
  if(!Number.isSafeInteger(value.level)||value.level<1)throw new Error('Уровень: положительное безопасное целое число');
  if(!Array.isArray(value.counters)||value.counters.length>20)throw new Error('Не более 20 счётчиков');
  const ids=new Set(),names=new Set();const counters=value.counters.map(c=>{
   if(!exact(c,['id','name','current','max',...(c?.maximumOverridden===true?['maximumOverridden']:[])])||typeof c.id!=='string'||!/^[a-zA-Z0-9-]{8,80}$/.test(c.id)||ids.has(c.id))throw new Error('Неверный или повторный ID счётчика');
   const name=text(c.name),key=name.toLocaleLowerCase('ru');if(names.has(key))throw new Error('Названия счётчиков должны различаться');ids.add(c.id);names.add(key);
   if(!Number.isSafeInteger(c.max)||c.max<0||c.max>9999||!Number.isSafeInteger(c.current)||c.current<0||c.current>9999)throw new Error('Остаток и максимум: целые числа от 0 до 9999');return {id:c.id,name,current:c.current,max:c.max,...(c.maximumOverridden?{maximumOverridden:true}:{})};
  });const reviewed=SkazProfileRules.reconcile({sheet:{...value,counters}}).sheet;return {...(Object.hasOwn(value,'ruleAcknowledgements')?{ruleAcknowledgements:reviewed.ruleAcknowledgements}:{}),ruleset:'5e-2014',ancestry:text(value.ancestry,true),className:text(value.className),subclass:text(value.subclass,true),level:value.level,counters,...(Object.hasOwn(value,'dragonbornBreath')?{dragonbornBreath:value.dragonbornBreath===null?null:SkazProfileRules.validateDragonbornBreath(value.dragonbornBreath,counters)}:{}),...(Object.hasOwn(value,'spellLearning')?{spellLearning:validateLearning(value.spellLearning)}:{}),...(Object.hasOwn(value,'spellcasting')?{spellcasting:validateCasting(value.spellcasting)}:{}),...(Object.hasOwn(value,'saveProficiencies')?{saveProficiencies:validateSaves(value.saveProficiencies)}:{})};
 }
 function validDraft(value){
  const text=(v,max)=>typeof v==='string'&&v.length<=max;
  if(!exact(value,['ruleset','ancestry','className','subclass','level','counters',...(Object.hasOwn(value||{},'dragonbornBreath')?['dragonbornBreath']:[]),...(Object.hasOwn(value||{},'spellLearning')?['spellLearning']:[]),...(Object.hasOwn(value||{},'spellcasting')?['spellcasting']:[]),...(Object.hasOwn(value||{},'saveProficiencies')?['saveProficiencies']:[]),...(Object.hasOwn(value||{},'ruleAcknowledgements')?['ruleAcknowledgements']:[])])||value.ruleset!=='5e-2014'||!['ancestry','className','subclass'].every(k=>text(value[k],80))||!text(value.level,16)||!Array.isArray(value.counters)||value.counters.length>20)return false;
  try{if(Object.hasOwn(value,'ruleAcknowledgements'))SkazProfileRules.validateAcknowledgements(value.ruleAcknowledgements);if(Object.hasOwn(value,'spellLearning'))validateLearning(value.spellLearning);if(Object.hasOwn(value,'saveProficiencies'))validateSaves(value.saveProficiencies);if(value.dragonbornBreath!==undefined&&value.dragonbornBreath!==null)SkazProfileRules.validateDragonbornBreath(value.dragonbornBreath,value.counters);}catch{return false;}
  if(Object.hasOwn(value,'spellcasting')&&value.spellcasting!==null){const c=value.spellcasting;if(!exact(c,['ability','dcOverride','attackOverride'])||!['int','wis','cha'].includes(c.ability)||!text(c.dcOverride,16)||!text(c.attackOverride,16))return false;}
  const ids=new Set();return value.counters.every(c=>{if(!exact(c,['id','name','current','max',...(c?.maximumOverridden===true?['maximumOverridden']:[])])||!text(c.id,80)||!/^[a-zA-Z0-9-]{8,80}$/.test(c.id)||ids.has(c.id)||!text(c.name,80)||!text(c.current,16)||!text(c.max,16))return false;ids.add(c.id);return true;});
 }

 const abilityModifier=score=>Math.floor((score-10)/2);
 const signed=value=>value>=0?'+'+value:String(value);
 const castingAbilities={int:'Интеллект',wis:'Мудрость',cha:'Харизма'};

 function spellStats(stats,sheet){
  const casting=sheet?sheet.spellcasting:{ability:'cha',dcOverride:null,attackOverride:null};
  if(!casting)return null;
  return SkazProfileRules.spellcastingFacts({level:sheet?.level??5,score:stats.abilities[casting.ability],...casting});
 }
 function renderSpellTiles(c){
  if(!c)return '';
  return [['СЛ заклинаний',c.dc??'Укажи вручную',c.manualDc],['Атака заклинанием',c.attack===null?'Укажи вручную':signed(c.attack),c.manualAttack]].map(([label,value,manual])=>'<div class="spell-stat"><span>'+label+'</span><strong>'+value+'</strong>'+(manual?'<small>изменено вручную</small>':'')+'</div>').join('');
 }
 function spellTiles(stats,sheet){return renderSpellTiles(spellStats(stats,sheet));}

 function abilityFacts(stats,sheet,granted){
  const proficiency=SkazProfileRules.proficiency(sheet?.level??5);
  const manual=sheet?sheet.saveProficiencies??[]:['dex','cha'];
  const inherited=granted&&sheet&&granted.level===sheet.level?granted.saveProficiencies??[]:[];
  const proficiencies=new Set([...manual,...inherited]);
  const abilities=Object.fromEntries(Object.keys(abilityNames).map(id=>{
   const score=stats.abilities[id];
   const modifier=abilityModifier(score);
   const proficient=proficiencies.has(id);
   const saveBonus=proficient?proficiency:0;
   const save=saveBonus===null?null:modifier+saveBonus;
   return [id,{score,modifier,proficient,save}];
  }));
  return {proficiency,abilities};
 }
 function saveMark(proficient){
  return proficient?' <span class="save-proficient" data-ui-icon="saved" aria-hidden="true"></span><span class="visually-hidden"> · Владение спасброском</span>':'';
 }
 function abilityRow(stats,sheet){
  const granted=typeof SkazStorage==='undefined'?null:SkazStorage.classSaveBenefits?.();
  const {abilities}=abilityFacts(stats,sheet,granted);
  return '<button id="play-checks" class="play-abilities" aria-label="Открыть проверки и навыки">'+Object.entries(abilities).map(([id,fact])=>'<span>'+abilityNames[id]+' <b>'+signed(fact.modifier)+'</b>'+saveMark(fact.proficient)+'</span>').join('')+'</button>';
 }

 function overview(stats,sheet,granted,note,{showMagic=true}={}){
  const {proficiency,abilities}=abilityFacts(stats,sheet,granted);
  const cast=showMagic?spellStats(stats,sheet):null;
  const vitals=[
   ['КД',stats.armorClass],['Инициатива',signed(stats.initiative)],['Скорость',stats.speed+' <small>фт</small>'],
   ['Мастерство',proficiency===null?'—':signed(proficiency)]
  ];
  return `<div class="hero-metrics"${cast?'' : ' data-no-magic'}>
   <section class="panel hero-vitals-panel" aria-label="Боевые показатели">
    <h2>Бой и подвижность</h2>
    <dl class="hero-vitals-list">${vitals.map(([label,value])=>`<div><dt>${label}</dt><dd>${value}</dd></div>`).join('')}</dl>
    <p class="small">${esc(note)}</p>
   </section>
   ${cast?`<section class="panel hero-magic-panel" aria-label="Магические показатели">
    <div class="hero-magic-heading"><h2>Магия</h2><span>${castingAbilities[cast.ability]}</span></div>
    <div class="spell-stats">${renderSpellTiles(cast)}</div>
   </section>`:''}
  </div>
  <section class="hero-abilities-section" aria-labelledby="hero-abilities-heading">
   <div class="panel-title"><h2 id="hero-abilities-heading">Характеристики и спасброски</h2><button type="button" class="secondary" id="hero-checks">Проверки и навыки</button></div>
   <div class="hero-ability-list">${Object.entries(abilities).map(([id,fact])=>`<div class="hero-ability-card" data-ability="${id}">
    <abbr class="hero-ability-code" title="${abilityLabels[id]}">${abilityNames[id]}</abbr><strong>${signed(fact.modifier)}</strong><span class="hero-ability-score">${fact.score}</span>
    <span class="hero-ability-save"><abbr title="Спасбросок">Спас</abbr> <span>${fact.save===null?'—':signed(fact.save)}</span>${saveMark(fact.proficient)}</span>
   </div>`).join('')}</div>
  </section>`;
 }
 function checks(){
  const heading='<h2 data-close-on-route-change>Проверки и навыки</h2>';
  const stats=SkazStorage.stats(),sheet=SkazStorage.sheet(),saveOrigin=SkazStorage.classSaveBenefits?.();
  const {abilities,proficiency:bonus}=abilityFacts(stats,sheet,saveOrigin);
  if(bonus===null)return modal(heading+'<p>Для уровня вне таблицы 2014 бонус мастерства нужно определить вручную. Сохранённый уровень не изменён.</p>');
  const skills={str:'Атлетика',dex:'Акробатика, Ловкость рук, Скрытность',con:'Навыков нет',int:'Анализ, История, Магия, Природа, Религия',wis:'Внимательность, Выживание, Медицина, Проницательность, Уход за животными',cha:'Выступление, Запугивание, Обман, Убеждение'};
  const saveNote=saveOrigin&&sheet&&saveOrigin.level===sheet.level?'<p>'+esc(saveOrigin.origin?.name||'Классовое владение')+': бонус мастерства учтён в спасбросках.'+(saveOrigin.deathSaveProficiency?' В спасбросках от смерти также добавь мастерство +'+bonus+'.':'')+'</p>':'';
  const candidate=SkazStorage.classCheckBenefits?.(),checkBenefit=candidate&&sheet&&candidate.level===sheet.level?candidate:null;
  const checkNote=checkBenefit?'<p>'+esc(checkBenefit.origin.name)+': ниже отдельно показаны проверки без владения. Если к проверке уже добавляется мастерство, этот бонус не применяется. Инициатива на листе остаётся ручным итогом; не прибавляй бонус повторно.</p>':'';
  const saveLine=fact=>'<p>Спасбросок '+signed(fact.save)+saveMark(fact.proficient)+'</p>';
  const trained=SkazStorage.classSkills?.();
  if(trained){
   modal(heading+saveNote+'<p>Мастерство +'+bonus+'. В навыках учтены подтверждённые владения, Компетентность'+(trained.jackOfAllTrades?' и половина мастерства от Мастера на все руки.':'.')+' Ситуативные поправки учитывай вручную.</p>'+Object.entries(abilities).map(([id,fact])=>{
    const check=fact.modifier+(trained.jackOfAllTrades?Math.floor(bonus/2):0);
    return '<section><h3>'+abilityNames[id]+' · проверка без владения '+signed(check)+'</h3>'+saveLine(fact)+trained.skills.filter(o=>o.ability===id).map(o=>'<p>'+esc(o.name)+' <strong>'+esc(signed(o.modifier))+'</strong> · '+({expertise:'Компетентность',proficient:'владение',untrained:trained.jackOfAllTrades?'Мастер на все руки':'без владения'}[o.rank])+(o.minimumD20===10?' · Надёжный талант: к20 не ниже10, итог от '+signed(10+o.modifier):'')+'</p>').join('')+'</section>';
   }).join('')+(trained.tools?'<section><h3>Воровские инструменты</h3><p>Бонус владения '+signed(trained.tools.proficiencyBonus)+'. Добавь модификатор характеристики, выбранной для этой проверки.'+(trained.tools.minimumD20===10?' Надёжный талант: результат к20 от1 до9 считается10.':'')+'</p></section>':''));
   return;
  }
  modal(heading+saveNote+checkNote+'<p>Мастерство +'+bonus+'. <span class="ui-inline-icon" data-ui-icon="saved"></span> Владение спасброском. Модификатор проверки не включает владение навыком, компетентность и ситуативные поправки: добавь их по своему листу.</p>'+Object.entries(abilities).map(([id,fact])=>{
   const benefit=checkBenefit?.untrainedAbilities.includes(id)?'<p>Без владения · '+esc(checkBenefit.origin.name)+': <strong>'+signed(fact.modifier+checkBenefit.bonus)+'</strong></p>':'';
   return '<section><h3>'+abilityNames[id]+' · проверка '+signed(fact.modifier)+'</h3>'+benefit+saveLine(fact)+'<p>'+skills[id]+'</p></section>';
  }).join(''));
 }
 function tracker({key,name,label,current,max,attributes,shape='diamond',allowed=true,pending=[],recoveryLabel='',spellName=''}){
  const attr=delta=>attributes(delta)+' data-tracker="true"';
  const pendingMark='<i class="tracker-pending" data-ui-icon="pending" aria-hidden="true"></i>';
  const pendingLabel=waiting=>waiting?'. Ждёт подтверждения сервера':'';
  // Keep the numeric control until an optimistic spend has cleared the excess.
  const numeric=max>10||current>max||pending.some(index=>index>=max);
  const restore=numeric?'<button '+attributes(1)+' aria-label="Вернуть одно: '+esc(name)+'" '+(!allowed||current===max?'disabled':'')+'>+</button>':'';
  const dots=numeric
   ?'<button '+attr(-1)+' aria-label="Потратить одно: '+esc(name)+pendingLabel(pending.length>0)+'" '+(!allowed?'disabled':'')+'>−'+(pending.length?pendingMark:'')+'</button>'
   :Array.from({length:max},(_,i)=>{
    const available=i<current,waiting=pending.includes(i);
    const status=available?'доступна. Нажми — потратить':'потрачена. Нажми — вернуть';
    return '<button '+attr(available?-1:1)+' aria-label="'+esc(label)+', '+status+pendingLabel(waiting)+'" title="Нажми — потратить или вернуть" '+(!allowed?'disabled':'')+'><i aria-hidden="true" class="tracker-mark '+shape+(available?' available':'')+'"></i>'+(waiting?pendingMark:'')+'</button>';
   }).join('');
  const title='<span class="tracker-name">'+esc(name)+'</span>';
  const copy=recoveryLabel?'<span class="tracker-copy">'+title+'<small class="tracker-recovery">'+esc(recoveryLabel)+'</small></span>':title;
  const groupKey=key?' data-resource-key="'+esc(key)+'"':'';
  const exhausted=current===0&&max>0?' data-resource-exhausted':'';
  const awaitingConfirmation=pending.length?' data-resource-pending':'';
  return '<div class="resource-group"'+groupKey+exhausted+awaitingConfirmation+'><strong class="tracker-heading">'+copy+' <span class="tracker-balance"><span class="tracker-current" style="--tracker-digits:'+String(max).length+'">'+current+'</span> <small class="tracker-maximum">/ '+max+'</small></span></strong>'+ (spellName?'<small class="tracker-spell">'+esc(spellName)+'</small>':'') +'<div class="resource-dots">'+(max||current||numeric?dots:'<small class="small tracker-empty" tabindex="-1" role="group" aria-label="'+esc(name)+', максимум 0">Максимум 0</small>')+restore+'</div></div>';
 }
 function controls({slotsOnly=false}={}){
  const sheet=SkazStorage.sheet();
  if(!sheet)return '';
  const context=esc(SkazStorage.snapshotKey()),allowed=SkazStorage.canResource?.()??SkazStorage.editable();
  const counters=slotsOnly?sheet.counters.filter(c=>SkazStorage.isSpellSlotCounter?.(c.id)):sheet.counters;
  const unlimited=slotsOnly?[]:SkazStorage.unlimitedResources?.()||[];
  const spellNames=new Map([...(SkazStorage.touchedSpells?.()??[]),...(SkazStorage.initiateSpells?.()??[])].filter(row=>row.counterId&&row.choice?.name)
    .map(row=>[row.counterId,row.choice.name]));
  return unlimited.map(r=>'<div class="resource-group" data-resource-key="unlimited:'+esc(r.resourceId)+'"><strong>'+esc(r.name)+' <span aria-label="Неограниченно">∞</span></strong><small>Число применений не ограничено. Эффекты учитываются вручную.</small></div>').join('')
   +counters.map(c=>tracker({key:c.id,name:c.name,label:'Ресурс '+(spellNames.get(c.id)??c.name),spellName:spellNames.get(c.id),current:c.current,max:c.max,
    shape:SkazStorage.isSpellSlotCounter?.(c.id)?'circle':'diamond',allowed,
    pending:SkazStorage.pendingResourceIndices?.({kind:'counter',counterId:c.id})||[],
    attributes:delta=>'data-sheet-context="'+context+'" data-counter-id="'+esc(c.id)+'" data-counter-delta="'+delta+'"'})).join('');
 }
 let gesture=null,suppressed=null,bound=false;
 function suppressTrackerClick(event){const b=event.target.closest('button');return Boolean(event.isTrusted&&event.detail!==0&&suppressed&&Date.now()<suppressed.until&&b&&(b===suppressed.button||b.dataset.tracker&&(b.dataset.resource||b.dataset.counterId)===suppressed.resource));}
 function bindTrackerGestures(touchTargetChanged){if(bound)return;bound=true;
  document.addEventListener('pointerdown',event=>{gesture=null;suppressed=null;const button=event.target.closest('button[data-tracker]');if(!button||button.disabled||event.button!==0||event.isPrimary===false)return;gesture={button,id:event.pointerId,x:event.clientX,y:event.clientY,at:Date.now(),context:SkazStorage.snapshotKey()};});
  document.addEventListener('pointermove',event=>{if(gesture&&event.pointerId===gesture.id&&Math.hypot(event.clientX-gesture.x,event.clientY-gesture.y)>10)gesture=null;});
  document.addEventListener('pointercancel',()=>{gesture=null;});
  document.addEventListener('pointerup',event=>{const g=gesture;gesture=null;if(!g||g.id!==event.pointerId||Date.now()-g.at<500||g.context!==SkazStorage.snapshotKey()||!g.button.isConnected||event.target.closest('button')!==g.button)return;
   // Implicit pointer capture still reports the original button after a reflow.
   if(event.pointerType==='touch'&&touchTargetChanged(g.button,event))return;
   event.preventDefault();suppressed={button:g.button,resource:g.button.dataset.resource||g.button.dataset.counterId,until:Date.now()+1000};const key=g.button.dataset.counterId?'counterDelta':'delta',before=g.button.dataset[key];g.button.dataset[key]='1';try{g.button.click();}finally{
   // A synchronous resource update may have already set the next press to spend.
   if(g.button.dataset[key]==='1')g.button.dataset[key]=before;
  }});
 }
 // Match by stable ID. A removed row changes the indices used by the editor.
 function counterChanges(before,after,section){
  const changes=[];
  for(const [index,next] of after.entries()){
   const previous=before.find(row=>row.id===next.id);
   const field=['name','current','max'].find(key=>previous?.[key]!==next[key]);
   if(!field)continue;
   const slot=SkazStorage.isSpellSlotCounter(next.id,next.name);
   const moved=slot!==Boolean(previous&&SkazStorage.isSpellSlotCounter(next.id));
   if(section==='magic'||moved)changes.push({previous,next,index,field,destination:moved?(slot?'magic':'counters'):null});
  }
  if(section!=='magic')return changes;
  for(const previous of before){
   if(!after.some(row=>row.id===previous.id))changes.push({previous});
  }
  return changes;
 }
 function counterChangeSummary(changes){
  if(!changes.length)return '';
  const count=row=>row.current+' / '+row.max;
  return '<section class="sheet-counter-changes" aria-labelledby="counter-changes-title"><h3 id="counter-changes-title">Изменения ячеек</h3>'+
   changes.map(({previous,next,destination})=>{
    if(!next)return `<p><strong>${esc(previous.name)}</strong> · Удаление счётчика (${count(previous)})</p>`;
    const name=previous&&previous.name!==next.name?esc(previous.name)+' → '+esc(next.name):esc(next.name);
    const values=previous&&count(previous)!==count(next)?count(previous)+' → '+count(next):count(next);
    const path=destination==='magic'?'«Магия» → «Настроить»':'«Быстрый доступ» → «Другие действия с ресурсами» (…) → «Ручные счётчики»';
    const hint=destination?'<br>После сохранения редактируй в разделе '+path+'.':'';
    return `<p><strong>${name}</strong> · ${values}${hint}</p>`;
   }).join('')+'</section>';
 }
 function edit({focusLevel=false,focusClass=false,section=null,focusReturn=null}={}){
  if(SkazStorage.profileEditorsAvailable?.()===false)return toast('Редакторы профиля временно отключены для восстановления.');
  if(!SkazStorage.editable()||location.protocol==='file:')return toast('Ручной класс доступен после подключения с правом изменения листа');
  const original=SkazStorage.sheet(),key=SkazStorage.snapshotKey();let busy=false;
  if(!original&&section==='counters')section=null;
  const canRestoreDemo=Boolean(original)&&!focusLevel&&(!section||section==='class');
  const editIdentity=!section||section==='class';
  const editMagic=!section||section==='magic';
  const editCounters=section!=='class';
  const titles={class:'Класс персонажа',magic:'Настройки магии',counters:'Ручные счётчики'};
  const proficiencyFeatCounter=counter=>SkazStorage.isProficiencyFeatCounter?.(counter.id);
  const featRule=counter=>SkazStorage.featCounterRule?.(counter.id);
  const linkedFeat=counter=>proficiencyFeatCounter(counter)||Boolean(featRule(counter));
  function featHint(counter,review=false){
   if(!linkedFeat(counter))return '';
   const {maximum,name}=featRule(counter)??{};
   const source=name?'Черта «'+esc(name)+'». ':'';
   if(!Number.isSafeInteger(maximum)){
    return '<p class="small">'+source+'Обычный максимум неизвестен. Используется значение из листа.</p>';
   }
   if(review){
    if(maximum===counter.max||SkazStorage.canAgreeFeatLimits?.())return '';
    return '<p class="small">'+source+'Обычный максимум '+maximum+'. Твой максимум '+counter.max+' сохранится.</p>';
   }
   const basis=proficiencyFeatCounter(counter)
    ?(counter.maximumOverridden?'Максимум задан вручную и сохраняется при повышении.':'Максимум рассчитан по мастерству. Изменённое значение сохранится при повышении.')
    :'';
   return '<p class="small">'+source+'Обычный максимум '+maximum+'. '+basis+'</p>';
  }
  function counterEditable(counter){
   if(!section||section==='counters'&&linkedFeat(counter))return true;
   if(SkazStorage.isBoundClassCounter?.(counter.id))return false;
   const slot=SkazStorage.isSpellSlotCounter?.(counter.id);
   return section==='magic'?slot:section==='counters'&&!slot;
  }
  const routeScope=focusLevel||focusClass||section==='magic'?' data-close-on-route-change':'';
  const openedRoute=typeof routeVersion==='number'?routeVersion:null;
  const viewCurrent=(selector,element)=>!routeScope||((openedRoute===null||openedRoute===routeVersion)&&
   document.getElementById('dialog')?.open&&$(selector)===element);
  const current=()=>key===SkazStorage.snapshotKey()&&SkazStorage.editable();
  const changed=()=>toast('Игра или права изменились. Открой ручной лист заново.');
  const integer=raw=>{if(typeof raw!=='string'||!/^\d+$/.test(raw.trim()))throw new Error('Нужны целые неотрицательные числа');return Number(raw);};
  function show(values,{restore=true,persist=false,focusSelector=null,focusRemoved=false}={}){
   if(!current())return changed();
   const fieldsSelector='#sheet-form .entity-fields';
   const previousScroll=focusSelector?$(fieldsSelector)?.scrollTop:null;
   const currentBreath=Object.hasOwn(values,'dragonbornBreath')?values.dragonbornBreath:original?.dragonbornBreath;
   const breathCandidates=values.counters.filter(counter=>
    !SkazStorage.isBoundClassCounter?.(counter.id)&&!SkazStorage.isSpellSlotCounter?.(counter.id));
   const editBreath=section==='counters'||!section;
   const breathSelector=editBreath&&(breathCandidates.length||currentBreath)?
    '<label for="sheet-breath-counter">Оружие дыхания драконорождённого из Книги игрока 2014<select id="sheet-breath-counter" aria-describedby="sheet-breath-note">'+
    '<option value="">Без привязки · ручной учёт</option>'+breathCandidates.map(counter=>
     '<option value="'+esc(counter.id)+'" '+(currentBreath?.counterId===counter.id?'selected':'')+'>'+esc(counter.name||'Новый счётчик')+'</option>').join('')+
    '</select></label><p class="small" id="sheet-breath-note">Выбери существующий счётчик, если выдох восстанавливается после короткого или длительного отдыха. Обычный выдох и «Драконий страх» будут расходовать один остаток.</p>':'';
   const addBreath=editBreath&&!currentBreath&&values.counters.length<20?'<button type="button" id="counter-add-dragonborn-breath">Добавить счётчик дыхания 2014</button>':'';
   // In Magic a removed manual slot cannot be recreated with "Add counter".
   // Leave a restore button in its original place, including in a reopened draft.
   const saved=original?.counters??[];
   const missing=[];
   if(section==='magic')saved.forEach((counter,position)=>{
    if(!counterEditable(counter)||linkedFeat(counter)||values.counters.some(row=>row.id===counter.id))return;
    const later=saved.slice(position+1);
    const following=values.counters.findIndex(row=>later.some(item=>item.id===row.id));
    missing.push({counter,position,index:following<0?values.counters.length:following});
   });
   const restoreSlotsAt=index=>missing.filter(item=>item.index===index).map(({counter:c,position})=>
    `<button type="button" class="restore-sheet-slot" id="restore-slot-${position}">Вернуть «${esc(c.name)}» · ${c.current} / ${c.max}</button>`
   ).join('');
   modal(`<h2 id="sheet-editor-title">${titles[section]||'Свой класс и ресурсы'}</h2><p>${esc(state.profile.name)} · D&D 2014. Названия и значения задаются вручную.</p><p id="sheet-draft-status" class="small" role="status">Ввод формы сохраняется только в этом браузере.</p><form id="sheet-form" data-fit-dialog-viewport data-safe-entry${routeScope}><div class="entity-fields"><div ${editIdentity?'' : 'hidden'}><label for="sheet-ancestry">Происхождение<input id="sheet-ancestry" maxlength="80" value="${esc(values.ancestry)}"></label><label for="sheet-class">Класс или сочетание классов<input id="sheet-class" maxlength="80" required value="${esc(values.className)}"></label><label for="sheet-subclass">Подкласс или уточнение<input id="sheet-subclass" maxlength="80" value="${esc(values.subclass)}"></label><label for="sheet-level">Общий уровень<input id="sheet-level" type="number" min="1" max="9007199254740991" step="1" required value="${esc(values.level)}"></label><fieldset><legend>Владение спасбросками</legend>${Object.entries(abilityNames).map(([id,name])=>`<label class="save-choice"><input type="checkbox" data-save-prof="${id}" ${values.saveProficiencies?.includes(id)?'checked':''}>${name}</label>`).join('')}</fieldset></div><div ${editMagic?'' : 'hidden'}><h3>Заклинания</h3><label for="sheet-learning">Как выбираются заклинания<select id="sheet-learning" aria-label="Как выбираются заклинания">${[['','Не задано'],['known','Известные'],['prepared','Подготавливаемые'],['spellbook','Книга волшебника']].map(([id,label])=>`<option value="${id}" ${(values.spellLearning||'')===id?'selected':''}>${label}</option>`).join('')}</select></label><p>Выбор меняет список и подписи, не назначает лимиты и не переписывает старые отметки.</p><label for="sheet-casting">Заклинательная характеристика<select id="sheet-casting">${[['','Нет / не задана'],['int','Интеллект'],['wis','Мудрость'],['cha','Харизма']].map(([id,name])=>`<option value="${id}" ${(values.spellcasting?.ability||'')===id?'selected':''}>${name}</option>`).join('')}</select></label><p>Мастерство считается от общего уровня. Для разных заклинательных классов выбери характеристику нужного набора заклинаний. Пустая поправка возвращает расчёт по формуле.</p><label for="sheet-dc">Итоговая СЛ вручную<input id="sheet-dc" type="number" min="0" max="100" step="1" value="${esc(values.spellcasting?.dcOverride??'')}"></label><label for="sheet-attack">Итоговая атака заклинанием вручную<input id="sheet-attack" type="number" min="-20" max="40" step="1" value="${esc(values.spellcasting?.attackOverride??'')}"></label></div><div ${editCounters?'' : 'hidden'}><h3>Счётчики</h3><p>${section==='counters'?'Добавь свой счётчик или поправь запас черты. Заряды класса показаны отдельно в Быстром доступе.':section==='magic'?'Максимум связанных ячеек определяется классом. Остаток меняется кнопками в Магии.':'Максимумы и восстановление определяй по правилам своего класса.'}</p>${values.counters.map((c,i)=>`${restoreSlotsAt(i)}<fieldset class="sheet-counter" ${counterEditable(c)?'' : 'hidden'}><legend>${section==='magic'&&counterEditable(c)?esc(saved.find(row=>row.id===c.id)?.name||c.name):'Счётчик '+(i+1)}</legend>${featHint(c)}<label for="counter-name-${i}">Название<input id="counter-name-${i}" maxlength="80" required value="${esc(c.name)}"></label><div class="resource-fields"><label for="counter-current-${i}">Осталось<input id="counter-current-${i}" type="number" min="0" max="9999" step="1" required value="${esc(c.current)}"></label><label for="counter-max-${i}">Максимум<input id="counter-max-${i}" type="number" min="0" max="9999" step="1" required value="${esc(c.max)}"></label></div><button type="button" id="counter-remove-${i}"${linkedFeat(c)?' hidden':''}>Убрать счётчик</button></fieldset>`).join('')}${restoreSlotsAt(values.counters.length)}<button type="button" id="counter-add" ${section==='magic'?'hidden ':''}${values.counters.length>=20?'disabled':''}>Добавить счётчик</button>${addBreath}${breathSelector}<p>Хиты и характеристики можно изменить в «Характеристиках», монеты и предметы — в «Инвентаре».${canRestoreDemo?' При возврате к барду 5 уровня вернутся его прежние ячейки и вдохновение.':''}${focusLevel?'':' Демо-действия барда и его автоматический отдых отключаются.'} Черновик не отправляется на сервер до подтверждения.</p></div><div class="dialog-actions"><button type="submit" class="primary">Проверить лист</button>${canRestoreDemo?'<button type="button" id="sheet-template">Вернуть барда 5 уровня</button>':''}</div></form>`,{retainView:Boolean(focusSelector),focusReturn,revealFocusOnResize:true});
   const form=$('#sheet-form');
   const formCurrent=()=>viewCurrent('#sheet-form',form);
   const castingFields=()=>{for(const id of ['#sheet-dc','#sheet-attack'])$(id).disabled=!$('#sheet-casting').value;};$('#sheet-casting').onchange=()=>{if(formCurrent())castingFields();};castingFields();
   const breathField=$('#sheet-breath-counter');
   const breathSelection=()=>breathField?.value
    ?{source:SkazProfileRules.dragonbornBreathRule.source,counterId:breathField.value}
    :breathField&&(original?.dragonbornBreath||Object.hasOwn(values,'dragonbornBreath'))?null:currentBreath;
   // Hidden checkboxes cannot distinguish an absent list from an explicit empty one.
   const saveFields=()=>{
    if(editIdentity)return {saveProficiencies:Object.keys(abilityNames).filter(id=>$('[data-save-prof="'+id+'"]').checked)};
    return Object.hasOwn(values,'saveProficiencies')?{saveProficiencies:values.saveProficiencies}:{};
   };
   const readRaw=()=>{const breath=breathSelection();return {...(breath!==undefined?{dragonbornBreath:breath}:{}),...('ruleAcknowledgements' in values?{ruleAcknowledgements:values.ruleAcknowledgements}:{}),ruleset:'5e-2014',spellLearning:$('#sheet-learning').value||null,ancestry:$('#sheet-ancestry').value,className:$('#sheet-class').value,subclass:$('#sheet-subclass').value,level:$('#sheet-level').value,...saveFields(),spellcasting:$('#sheet-casting').value?{ability:$('#sheet-casting').value,dcOverride:$('#sheet-dc').value,attackOverride:$('#sheet-attack').value}:null,counters:values.counters.map((c,i)=>({id:c.id,name:$('#counter-name-'+i).value,current:$('#counter-current-'+i).value,max:$('#counter-max-'+i).value,...(c.maximumOverridden?{maximumOverridden:true}:{})}))};};
   if(breathField)for(const [index,counter] of values.counters.entries()){
    const name=$('#counter-name-'+index);
    const option=[...breathField.options].find(item=>item.value===counter.id);
    if(option)name.addEventListener('input',()=>{option.textContent=name.value.trim()||'Новый счётчик';});
   }
   let restored=null;const draft=SkazStorage.sheetDraft(readRaw,raw=>{restored=raw;},section??undefined);if(restore&&restored)return show(restored,{restore:false});if(persist)draft.save();
   for(const {counter:c,position,index} of missing){
    $('#restore-slot-'+position).onclick=()=>{
     if(!formCurrent())return;
     if(!current())return changed();
     const next=readRaw();
     if(next.counters.length>=20||next.counters.some(row=>row.id===c.id))return;
     next.counters.splice(index,0,{...c,current:String(c.current),max:String(c.max)});
     if(!next.dragonbornBreath&&original.dragonbornBreath?.counterId===c.id){
      next.dragonbornBreath={...original.dragonbornBreath};
     }
     show(next,{restore:false,persist:true,focusSelector:'#counter-current-'+index});
    };
   }
   $('#counter-add').onclick=()=>{
    if(!formCurrent())return;
    if(!current())return changed();
    if(values.counters.length>=20||section==='magic')return;
    const next=readRaw();
    next.counters.push({id:crypto.randomUUID(),name:'',current:'0',max:'0'});
    show(next,{restore:false,persist:true,focusSelector:'#counter-name-'+(next.counters.length-1)});
   };
   const addBreathButton=$('#counter-add-dragonborn-breath');
   if(addBreathButton)addBreathButton.onclick=()=>{
    if(!formCurrent())return;
    if(!current())return changed();
    const next=readRaw(), index=next.counters.length;
    if(index>=20||next.dragonbornBreath)return;
    const rule=SkazProfileRules.dragonbornBreathRule;
    const id=crypto.randomUUID(), base='Оружие дыхания';
    const names=new Set(next.counters.map(row=>row.name.trim().toLocaleLowerCase('ru')));
    let name=base;
    for(let suffix=2;names.has(name.toLocaleLowerCase('ru'));suffix++)name=base+' · '+suffix;
    next.counters.push({id,name,current:'',max:String(rule.maximum)});
    next.dragonbornBreath={source:rule.source,counterId:id};
    show(next,{restore:false,persist:true,focusSelector:'#counter-current-'+index});
   };
   values.counters.forEach((c,i)=>{
    $('#counter-remove-'+i).onclick=()=>{
     if(!formCurrent())return;
     if(!current())return changed();
     if(!counterEditable(c)||linkedFeat(c))return;
     const next=readRaw();
     next.counters.splice(i,1);
     if(next.dragonbornBreath?.counterId===c.id)next.dragonbornBreath=null;
     const visibleIndex=next.counters.findIndex((counter,index)=>index>=i&&counterEditable(counter));
     const restoreIndex=section==='magic'?saved.findIndex(row=>row.id===c.id):-1;
     const focusSelector=restoreIndex>=0?'#restore-slot-'+restoreIndex:visibleIndex>=0?(linkedFeat(next.counters[visibleIndex])?'#counter-max-':'#counter-remove-')+visibleIndex:section==='magic'?'#sheet-learning':'#counter-add';
     show(next,{restore:false,persist:true,focusSelector});
    };
   });
   form.onsubmit=event=>{event.preventDefault();if(!formCurrent())return;if(!current())return changed();try{const raw=readRaw();draft.save();review(validate({...raw,level:integer(raw.level),spellcasting:raw.spellcasting?{...raw.spellcasting,dcOverride:raw.spellcasting.dcOverride.trim()===''?null:Number(raw.spellcasting.dcOverride),attackOverride:raw.spellcasting.attackOverride.trim()===''?null:Number(raw.spellcasting.attackOverride)}:null,counters:raw.counters.map(c=>({...c,current:integer(c.current),max:integer(c.max)}))}),raw,draft);}catch(error){toast(error.message);}};
   if(canRestoreDemo)$('#sheet-template').onclick=()=>{if(!formCurrent())return;const raw=readRaw();draft.save();review(null,raw,draft);};
   if(focusRemoved&&missing.length)focusSelector='#restore-slot-'+missing[0].position;
   if(focusSelector){
    const scroller=$(fieldsSelector);
    if(scroller&&Number.isFinite(previousScroll))scroller.scrollTop=previousScroll;
    const target=$(focusSelector);
    target?.focus({preventScroll:true});
    (target?.closest?.('label')??target)?.scrollIntoView?.({block:'nearest',inline:'nearest',behavior:'instant'});
   }
  }
  function review(sheet,raw,draft){
   const featCounterMaxima=SkazStorage.canAgreeFeatLimits?.()?(sheet?.counters??[]).flatMap(counter=>{
    const rule=featRule(counter);
    if(!rule)return [];
    const maximum=proficiencyFeatCounter(counter)?SkazProfileRules.proficiency(sheet.level):rule.maximum;
    return [{counterId:counter.id,name:rule.name,maximum}];
   }):[];
   const warnings=SkazProfileRules.warnings({sheet,featCounterMaxima});
   const readAgreements=()=>{
    const chosen=SkazProfileRules.readAcknowledgements(document,warnings);
    // A changed proficiency or a missing projection must not silently erase a prior note.
    const retained=SkazProfileRules.limitAgreements(sheet).filter(row=>
     !chosen.some(item=>item.key===row.key)&&!warnings.some(item=>item.key===row.key&&item.acknowledged));
    return [...chosen,...retained];
   };
   if(!current())return changed();
   if(!warnings.length&&JSON.stringify(sheet)===JSON.stringify(original))return toast('Ручной лист не изменился');
   const reviewTitle=sheet?(section==='magic'?'Проверить магию':'Проверить ручной лист'):'Вернуть барда 5 уровня?';
   const levelChanged=Boolean(focusLevel&&sheet&&original&&sheet.level!==original.level);
   const details=sheet?[sheet.ancestry,sheet.className,levelChanged?'':`${sheet.level} уровень`,sheet.subclass].filter(Boolean).join(' · '):'';
   const levelSummary=levelChanged?`<p>Общий уровень: ${original.level} → ${sheet.level}</p>`:'';
   const changedClass=sheet&&original&&(sheet.level!==original.level||sheet.className!==original.className);
   const historyNote=changedClass&&SkazStorage.hasMulticlassProfile?.()
    ?'<p>Подтверждённые уровни классов останутся прежними. Мастер повышения использует их для расчётов.</p>':'';
   const manualNote=changedClass?'<p>Хиты, ячейки и заклинания в книге не обновятся автоматически. Проверь хиты в «Характеристиках», ячейки и книгу — в «Магии».</p>':'';
   const breath=SkazProfileRules.dragonbornBreathCounter(sheet);
   const breathDetails=breath?`<p>Оружие дыхания использует счётчик «${esc(breath.name)}». ${breath.current} / ${breath.max}.${breath.max!==SkazProfileRules.dragonbornBreathRule.maximum?' Обычный максимум 1. Твоё значение сохранится.':''}</p>`:
    original?.dragonbornBreath?'<p>Оружие дыхания перейдёт на ручной учёт.</p>':'';
   const changes=sheet&&(section==='magic'||section==='counters')?counterChanges(original?.counters??[],sheet.counters,section):[];
   const counters=sheet?.counters.map(c=>`<div class="action-row"><strong>${esc(c.name)}</strong><span>${c.current} / ${c.max}</span></div>${featHint(c,true)}`).join('');
   const sheetDetails=sheet?`<p>${esc(details)}</p>${levelSummary}${historyNote}${manualNote}
    <p>Заклинания: ${esc(({known:'Известные',prepared:'Подготавливаемые',spellbook:'Книга волшебника'})[sheet.spellLearning]||'Модель не задана')}</p>
    <p>Спасброски с владением: ${sheet.saveProficiencies?.map(id=>abilityNames[id]).join(' · ')||'не заданы'}</p>
    ${spellTiles(SkazStorage.stats(),sheet)}${breathDetails}
    ${section==='magic'&&changes.length&&counters?`<details class="sheet-all-counters"><summary>Все счётчики · ${sheet.counters.length}</summary>${counters}</details>`:counters}`
    :'<p>Класс и ручные счётчики будут убраны. Вернутся прежние ячейки и вдохновение барда. Хиты, золото, инвентарь и ручные характеристики сохранятся. Чтобы сохранить копию ручного листа, сначала выбери «Экспортировать игру» в меню.</p>';
   const correction=changes.find(change=>change.next&&counterEditable(change.next));
   const rules=SkazProfileRules.render(warnings,true,{sheet,featCounterMaxima});
   const reviewContent=changes.length?counterChangeSummary(changes)+rules+sheetDetails:sheetDetails+rules;
   const keepReview=Boolean((focusLevel||section==='magic')&&sheet);
   const waitingStatus=keepReview?'<p id="sheet-review-status" role="status" class="visually-hidden" tabindex="-1"></p><span id="sheet-review-announcement" role="status" class="visually-hidden"></span>':'';
   modal(`<h2 id="sheet-review-title" tabindex="-1">${reviewTitle}</h2>
    <div class="sheet-review" data-fit-dialog-viewport data-safe-entry${routeScope}>${reviewContent}</div>
    <div class="dialog-actions"><button id="sheet-confirm" class="primary"${keepReview?' aria-label="Подтвердить"':''}>Подтвердить</button><button id="sheet-back">Исправить</button></div>${waitingStatus}`,{revealFocusOnResize:true});
   SkazProfileRules.bindAgreementNotes(document,warnings);
   const back=$('#sheet-back'),confirm=$('#sheet-confirm');
   const confirmationCurrent=()=>viewCurrent('#sheet-confirm',confirm);
   if(focusLevel)$('#sheet-review-title')?.focus();
   back.onclick=()=>{
    if(busy||!confirmationCurrent())return;
    if(sheet&&warnings.length)raw.ruleAcknowledgements=readAgreements();
    const focusSelector=correction?'#counter-'+correction.field+'-'+correction.index:null;
    show(raw,{restore:false,focusSelector,focusRemoved:section==='magic'&&!correction});
    if(focusLevel)$('#sheet-level')?.focus();
   };
   const status=$('#sheet-review-status'),announcement=$('#sheet-review-announcement');
   const reviewOpen=()=>keepReview&&confirmationCurrent();
   let attempt=null,needsReview=false;
   confirm.onclick=async()=>{
    if(busy||!confirmationCurrent())return;
    if(needsReview){
     if(!attempt?.reviewCurrent?.())closeModal();
     return;
    }
    if(!attempt){
     if(!current())return changed();
     if(sheet&&(warnings.length||sheet.ruleAcknowledgements))sheet.ruleAcknowledgements=readAgreements();
    }
    busy=true;
    if(keepReview){
     back.disabled=true;
     for(const field of $$('#dialog-content .sheet-review :is(input,textarea,select)'))field.disabled=true;
     SkazClassAdvancement.setButtonWaiting(confirm,'Сохраняю…');
     announcement.textContent='Сохраняю изменения листа…';
    }else closeModal();
    try{
     if(!keepReview)await SkazStorage.saveSheet(sheet,key,draft.key);
     else if(attempt)await attempt.retry();
     else{
      attempt=SkazStorage.startSheetSave(sheet,key,draft.key);
      await attempt.result;
     }
     if(reviewOpen())closeModal();
     const levelReview=SkazStorage.requiresLevelReview?.();
     toast(levelReview?'Лист сохранён. Нажми «Сверить уровни» для расчётов классов.':'Ручной лист сохранён',
       undefined,{bookSaved:section==='magic'&&!levelReview});
    }catch(error){
     if(!reviewOpen()){
      // The play panel already announces this result and offers recovery.
      const notice=SkazStorage.sheetSaveStatus?.()&&(document.getElementById('play-selection-notice')||document.getElementById('inventory-sheet-notice'));
      if(!notice?.getClientRects?.().length)toast(error.message);
      return;
     }
     needsReview=!attempt?.canRetry();
     const canReview=needsReview&&attempt?.canReviewCurrent?.();
     confirm.dataset.sheetReviewAction=canReview?'Сверить':needsReview?'Закрыть':'Повторить';
     confirm.setAttribute('aria-label',canReview?'Сверить с актуальным листом':needsReview?'Закрыть сверку':'Повторить сохранение');
     confirm.setAttribute('aria-describedby',status.id);
     status.classList.remove('visually-hidden');
     status.tabIndex=0;
     const reason=error.status===409?'Лист уже изменился.':error.message;
     status.textContent=canReview?reason+' В сверке можно скачать черновик или загрузить актуальный лист.':
      needsReview?reason+' Открой лист заново.':'Подтверждение не получено. Повтори сохранение.';
     if(document.activeElement===confirm){
      const scroller=status.closest('#dialog-content');
      const viewportTop=scroller.getBoundingClientRect().top+scroller.clientTop;
      const overflow=status.getBoundingClientRect().bottom-(viewportTop+scroller.clientHeight);
      const clearance=confirm.getBoundingClientRect().top-viewportTop;
      scroller.scrollTop+=Math.max(0,Math.min(Math.ceil(overflow),Math.floor(clearance)));
     }
    }finally{
     busy=false;
     if(keepReview){
      SkazClassAdvancement.setButtonWaiting(confirm);
      announcement.textContent='';
     }
    }
   };
  }
  show(original||{ruleset:'5e-2014',ancestry:'',className:'',subclass:'',level:'1',counters:[]});
  if(focusClass)document.getElementById('sheet-class')?.focus();
  else if(focusLevel)$('#sheet-level')?.focus();
 }
 return {validate,validDraft,edit,controls,spellStats,spellTiles,abilityFacts,abilityRow,overview,checks,tracker,bindTrackerGestures,suppressTrackerClick};
})();
