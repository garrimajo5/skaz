const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
const initial={hp:28,maxHp:38,gold:124,slots:{1:3,2:2,3:1},inspiration:3,theme:'polar',accepted:[],dismissed:[],journal:[],notes:[],mapNotes:[],checks:{},eventEdits:{},concentration:null,profile:{name:'Элиан Вейл',tagline:'Тот, кто собирает чужие истории',campaign:'Там, где гаснут маяки'}};
let state;try{state={...structuredClone(initial),...JSON.parse(localStorage.getItem('skaz-v1')||'{}')}}catch{state=structuredClone(initial)}
if(location.protocol!=='file:')state=structuredClone(initial);
state.theme=SkazStorage.preference();
if(!['polar','coal','atlas'].includes(state.theme))state.theme='polar';
const tabSearches=new Map();
let tabSearchScope;
function rememberTabSearch(main){
 const scope=workspaceMemoryScope();
 if(scope!==tabSearchScope){
  tabSearches.clear();
  tabSearchScope=scope;
  return;
 }
 const previous=document.body.dataset.page;
 if(previous===page||!['library','quests'].includes(previous))return;
 const manual=previous==='quests';
 const form=main.querySelector(manual?'#personal-quest-search':'#catalog-search');
 tabSearches.set(previous,SkazUI.captureTabSearch(form,manual?{manual}:{onQuery:SkazCatalog.resumeQuery}));
}
function restoreTabSearch(main){
 const restore=tabSearches.get(page);
 tabSearches.delete(page);
 if(restore)restore(main.querySelector(page==='quests'?'#personal-quest-search':'#catalog-search'));
}
let campaignReturn=null, campaignEntry=null, summonCatalogReturn=null;
// Changes when the player selects a different workspace view, including within the same hash.
let routeVersion=0;
let page='hero',spellFilter='all',spellQuery='',spellLevel='all',place='lighthouse',paused=false;
const save=()=>SkazStorage.setTheme(state.theme);
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const spells=[
{id:'word',name:'Лечащее слово',en:'Healing Word',level:1,school:'Воплощение',time:'Бонусное действие',range:'60 футов',duration:'Мгновенно',dice:'1к4 + 4',known:true,conc:false,desc:'Короткое слово возвращает союзнику силы. Исцеление на расстоянии.',effect:'Выбранное существо восстанавливает 1к4 + модификатор заклинательной характеристики хитов. В этом демо лечение можно применить к себе; для союзника фиксируется только расход ячейки.'},
{id:'thunder',name:'Волна грома',en:'Thunderwave',level:1,school:'Воплощение',time:'Действие',range:'Куб 15 футов',duration:'Мгновенно',dice:'2к8',known:true,conc:false,desc:'Волна звука отбрасывает тех, кто подошёл слишком близко.',effect:'Спасбросок Телосложения Сл 15. При провале цель получает 2к8 урона звуком и отталкивается на 10 футов; при успехе — половину урона без отталкивания. Результаты целей определяет мастер.'},
{id:'faerie',name:'Огонь фей',en:'Faerie Fire',level:1,school:'Воплощение',time:'Действие',range:'60 футов',duration:'До 1 минуты',dice:null,known:true,conc:true,desc:'Мягкий свет выдаёт противников и помогает попасть по ним.',effect:'Подсвечивает объекты и существ, проваливших спасбросок Ловкости. Атаки по видимой подсвеченной цели получают преимущество. Требует концентрации.'},
{id:'mockery',name:'Злая насмешка',en:'Vicious Mockery',level:0,school:'Очарование',time:'Действие',range:'60 футов',duration:'Мгновенно',dice:'2к4',known:true,conc:false,desc:'Слова ранят — и сбивают следующую атаку врага.',effect:'На 5 уровне: 2к4 психического урона при провале спасброска Мудрости Сл 15. Цель получает помеху на следующую атаку до конца своего следующего хода.'},
{id:'invisibility',name:'Невидимость',en:'Invisibility',level:2,school:'Иллюзия',time:'Действие',range:'Касание',duration:'До 1 часа',dice:null,known:true,conc:true,desc:'Исчезнуть из поля зрения, чтобы пройти незамеченным.',effect:'Существо становится невидимым. Для этой цели эффект заканчивается, когда она атакует или накладывает заклинание. Требует концентрации.'},
{id:'hypnotic',name:'Гипнотический узор',en:'Hypnotic Pattern',level:3,school:'Иллюзия',time:'Действие',range:'120 футов',duration:'До 1 минуты',dice:null,known:true,conc:true,desc:'Узор из света на мгновение заставляет мир замереть.',effect:'Существа в кубе 30 футов совершают спасбросок Мудрости. При провале очарованы, недееспособны и имеют скорость 0. Урон или действие другого существа прекращают эффект для цели. Требует концентрации.'},
{id:'shield',name:'Щит',en:'Shield',level:1,school:'Ограждение',time:'Реакция',range:'На себя',duration:'1 раунд',dice:null,known:false,conc:false,desc:'Магическая защита в момент опасности.',effect:'До начала следующего хода КД увеличивается на 5, включая вызвавшую реакцию атаку. Защищает от волшебной стрелы. Не входит в известные заклинания этого демо-персонажа.'},
{id:'fireball',name:'Огненный шар',en:'Fireball',level:3,school:'Воплощение',time:'Действие',range:'150 футов',duration:'Мгновенно',dice:'8к6',known:false,conc:false,desc:'Взрыв пламени охватывает большую область.',effect:'8к6 урона огнём в сфере радиусом 20 футов, спасбросок Ловкости на половину урона. Не входит в известные заклинания этого демо-персонажа.'}
];
const events=[{id:'quest',type:'СЮЖЕТ · ЗАДАНИЕ',title:'Картограф не вернулся с маяка',desc:'Новая зацепка для задания «Свет на мысе». Мира рассказала, что картограф ушёл к старому маяку.',source:'Мастер: «Мира говорит, что картограф пошёл к старому маяку. С тех пор его никто не видел».',time:'01:42',action:'Добавить зацепку'}, {id:'gold',type:'ЛИЧНОЕ · НАГРАДА',title:'Элиан получает 25 зм',desc:'Предложенное изменение: личное золото +25. Награда не распределяется между участниками автоматически.',source:'Мастер: «Мира отдаёт Элиану двадцать пять золотых за доставленное письмо».',time:'01:46',action:'Добавить 25 зм'}, {id:'damage',type:'МЕХАНИКА · УРОН',title:'Элиан получает 7 урона',desc:'Проверь итог после сопротивлений и других эффектов. Изменение будет применено только после подтверждения.',source:'Мастер: «Элиан, стрела попадает. Семь колющего урона».',time:'01:51',action:'Применить урон'}];
const places={lighthouse:{title:'Старый маяк',type:'ЦЕЛЬ ПУТЕШЕСТВИЯ',text:'На северном мысе давно не горит огонь. Здесь в последний раз видели картографа.',x:66,y:25,status:'Известно со слов Миры'},town:{title:'Тихая гавань',type:'ВЫ ЗДЕСЬ',text:'Рыбацкий посёлок. В трактире «Соль и ветер» вас ждёт Мира.',x:38,y:66,status:'Посещено · сессия 11'},forest:{title:'Шепчущий лес',type:'НЕИССЛЕДОВАННОЕ',text:'Лес между гаванью и северным мысом. Пока известна только тропа вдоль побережья.',x:29,y:35,status:'Слух · требует проверки'}};
function heading(kicker,title,sub,action=''){return `<div class="page-top"><div><div class="overline">${kicker}</div><h1>${title}</h1><p>${sub}</p></div>${action}</div>`}
const demoResources = [
 ...[1,2,3].map((level,index)=>({
  key:'slot'+level, title:'Ячейки '+level+' круга', label:'Ячейка '+level+' круга',
  resource:{kind:'slot',level}, max:[4,3,2][index], shape:'circle', recovery:'long-rest'
 })),
 {key:'inspiration',title:'Вдохновение барда · к8',label:'Вдохновение барда',
  resource:{kind:'inspiration'},max:4,shape:'diamond',recovery:'short-rest'}
];
function restoreDemoResources(rest) {
 for(const {resource,max,recovery} of demoResources) {
  if(rest!==recovery&&rest!=='long-rest')continue;
  if(resource.kind==='slot')state.slots[resource.level]=max;
  else state.inspiration=max;
 }
}
function resourceControls(filter){
 if(SkazStorage.sheet?.())return typeof filter==='number'?'':'<section class="resource-controls" aria-label="Ресурсы">'+SkazCharacterSheet.controls({slotsOnly:filter===true})+'</section>';
 const groups=demoResources.filter(r=>filter===true?r.resource.kind==='slot':filter===undefined||r.key==='slot'+filter).map(r=>SkazCharacterSheet.tracker({
  key:r.key,name:r.title,label:r.label,current:r.resource.kind==='slot'?state.slots[r.resource.level]:state.inspiration,
  max:r.max,shape:r.shape,recoveryLabel:SkazPlayPresentation.resourceRecovery(r.recovery),
  allowed:SkazStorage.canResource?.()??SkazStorage.editable(),pending:SkazStorage.pendingResourceIndices?.(r.resource)||[],
  attributes:delta=>'data-resource="'+r.key+'" data-delta="'+delta+'"'
 })).join('');
 return '<section class="resource-controls" aria-label="Быстрые ресурсы">'+groups+'</section>';
}
const biographyDrafts=new Map();
let biographyScope=null,sheetDraftReturn=null;
// Cancelling the editor does not resolve a pending server conflict.
let dismissBiographyConflict=null;
function biographyForScope(){
 const scope=workspaceMemoryScope();
 if(scope!==biographyScope){
  biographyDrafts.clear();
  sheetEdit=null;
  sheetDraftReturn=null;
  biographyScope=scope;
 }
 return scope;
}
let sheetEdit=null;
function canEditBlocks(){
 return location.protocol!=='file:'&&SkazStorage.can('character')&&SkazStorage.profileEditorsAvailable?.()!==false;
}
const sheetDraftNotice='Есть новые правки. Сохрани их отдельно.';
function biographyLengthError(value){
 const limit=SkazCharacterBiography.limit;
 return value.length>limit?value.length+' из '+limit:'';
}
function syncBiographyLength(field){
 const hint=document.getElementById(field.id+'-error');
 if(!hint)return;
 const error=biographyLengthError(field.value);
 if(hint.textContent!==error)hint.textContent=error;
 if(error)field.setAttribute('aria-invalid','true');
 else field.removeAttribute('aria-invalid');
}
function changedSheetText(id,draft){
 if(draft.value===draft.base)return false;
 if(draft.value.length>SkazCharacterBiography.limit)return true;
 return SkazCharacterBiography.validate(id,draft.value)!==draft.base;
}
function sheetInteger(raw){
 return /^-?\d+$/.test(raw)?Number(raw):NaN;
}
const sheetStatsHint='Введи итоговые значения. Хиты, класс и данные героя сохраняются отдельно.';
const initialStatsHint='Сверь значения перед повышением. Общая кнопка «Сохранить» запишет характеристики и текст листа.';
function needsInitialStats(edit){
 return edit.confirmInitialStats&&!SkazStorage.manualStats();
}
function hasSheetNumberChanges(edit=sheetEdit){
 if(!edit)return false;
 for(const [key] of SkazStorage.statsFields){
  const raw=edit.values[key].trim();
  if(sheetInteger(raw)!==(edit.base.abilities[key]??edit.base[key]))return true;
 }
 return false;
}
function hasSheetChanges(edit){
 if(needsInitialStats(edit)||edit.reviewChoices?.size||hasSheetNumberChanges(edit))return true;
 for(const [id,draft] of biographyDrafts)if(changedSheetText(id,draft))return true;
 return false;
}
function syncSheetDraftMark(){
 const edit=sheetEdit,button=document.getElementById('sheet-save');
 if(!edit||!button)return;
 const hint=document.getElementById('sheet-stats-hint');
 if(hint){
  const text=needsInitialStats(edit)?initialStatsHint:sheetStatsHint;
  if(hint.textContent!==text)hint.textContent=text;
 }
 if(hasSheetChanges(edit)){
  if(button.hasAttribute('aria-description'))return;
  button.setAttribute('aria-description','Есть несохранённые изменения');
  button.title='Сохранить · есть несохранённые изменения';
 }else{
  button.removeAttribute('aria-description');
  button.title='Сохранить';
  edit.dismissNotice?.();
  delete edit.dismissNotice;
 }
}
function showSheetDraftNotice(edit){
 edit.noticeOnReturn=false;
 if(!hasSheetChanges(edit))return;
 if(document.querySelector('#toast.show:not([data-biography-status=saved])')||$('#dialog')?.open)return;
 edit.dismissNotice=toast(sheetDraftNotice,undefined,{biographyStatus:'unsent',dismissible:true});
}
function sheetEditButtons(){
 const edit=sheetEdit;
 function control(action,icon,label,disabled){
  return '<button type="button" class="sheet-action" id="sheet-'+action+'" data-sheet-action="'+action+'" aria-label="'+label+'" title="'+label+'"'+(disabled?' disabled':'')+'><span data-ui-icon="'+icon+'"></span><span>'+label+'</span></button>';
 }
 return edit?control('save','saved','Сохранить',edit.pending||!canEditBlocks())+control('cancel','close','Отменить',edit.pending)
  :control('edit','edit','Редактировать',!canEditBlocks());
}
function sheetFields(edit){
 return '<div class="sheet-numbers">'+SkazStorage.statsFields.map(([key,title,min,max])=>
  '<label>'+title+'<input type="number" min="'+min+'" max="'+max+'" required id="hero-number-'+key+'" data-sheet-number="'+key+'"'+(key==='str'?' aria-describedby="sheet-stats-hint"':'')+' value="'+esc(edit.values[key])+'"></label>'
 ).join('')+'</div><p id="sheet-stats-hint" class="small">'+(needsInitialStats(edit)?initialStatsHint:sheetStatsHint)+'</p>';
}
let releaseNumberNotice=null;
function showNumberError(field,text){
 const dismiss=toast(text,undefined,{error:true,dismissible:true});
 const notice=$('#toast');
 notice.dataset.numberError=field.dataset.sheetNumber;
 // Suppress the synthetic click at touchstart, even if the notice expires before lift.
 const consumeTap=event=>{
  event.preventDefault();
  dismiss();
 };
 notice.addEventListener('touchstart',consumeTap,{passive:false});
 field.addEventListener('input',dismiss);
 field.addEventListener('blur',dismiss);
 releaseNumberNotice=()=>{
  field.removeEventListener('input',dismiss);
  field.removeEventListener('blur',dismiss);
  notice.removeEventListener('touchstart',consumeTap);
  delete notice.dataset.numberError;
  releaseNumberNotice=null;
 };
}
function reconcileSheetStats(edit,current){
 // A retry can return a later snapshot. Keep the submitted values as the comparison base.
 if(!edit?.unconfirmedStats||!canEditBlocks())return;
 const submitted=edit.unconfirmedStats;
 delete edit.unconfirmedStats;
 if(edit.sheetReceipt?.confirmed){edit.base=submitted;delete edit.reviewChoices;}
 else if(JSON.stringify(current)===JSON.stringify(submitted))edit.base=current;
 delete edit.sheetReceipt;
}
function readSheetNumbers(edit){
 const stats=structuredClone(edit.base);
 for(const [key,title,min,max] of SkazStorage.statsFields){
  const raw=edit.values[key].trim(),value=sheetInteger(raw);
  if(!Number.isSafeInteger(value)||value<min||value>max){
   const range=max===Number.MAX_SAFE_INTEGER?'от '+min:min+'…'+max;
   const hint=Number(raw)>max&&max===Number.MAX_SAFE_INTEGER?'число слишком велико':'целое '+range;
   const field=document.querySelector('[data-sheet-number="'+key+'"]');
   field?.focus();
   throw Object.assign(new Error(title+': '+hint),{sheetField:field});
  }
  if(Object.hasOwn(stats.abilities,key))stats.abilities[key]=value;
  else stats[key]=value;
 }
 if(!needsInitialStats(edit)&&!edit.reviewChoices?.size&&JSON.stringify(stats)===JSON.stringify(edit.base))return;
 return SkazProfileRules.reconcile({stats}).stats;
}
function beginSheetEdit(){
 const base=SkazStorage.stats(),bio=SkazStorage.biography();
 const values={};
 for(const [key] of SkazStorage.statsFields)values[key]=String(base.abilities[key]??base[key]);
 sheetEdit={base,values,pending:false};
 for(const id of Object.keys(SkazCharacterBiography.fields)){
  const value=bio[id]??'';
  biographyDrafts.set(id,{base:value,value,saving:false});
 }
}
function focusSheetNumberAfterDialog(edit,key,{initial=false}={}){
 const scope=biographyForScope(),dialog=$('#dialog');
 if(sheetEdit!==edit||edit.pending||!canEditBlocks()||!dialog.open)return;
 closeModal();
 if(dialog.open)return;
 // The standard dialog close handler first restores the trigger.
 dialog.addEventListener('close',()=>{
  if(dialog.open||page!=='hero'||scope!==biographyForScope()||sheetEdit!==edit||edit.pending||!canEditBlocks())return;
  if(initial)edit.confirmInitialStats=true;
  syncSheetDraftMark();
  document.getElementById('hero-number-'+key)?.focus();
 },{once:true});
}
function resumeSheetStats(){
 if(page!=='hero'||!sheetEdit)return false;
 focusSheetNumberAfterDialog(sheetEdit,'str',{initial:true});
 return true;
}
function applyLevelToSheetDraft(edit,previous,current,{matchingOnly=false}={}){
 // Only values read before this level are safe to update. Leave other
 // versions and changes to agreements for the existing comparison dialog.
 if(!edit||edit.pending||edit.unconfirmedStats||edit.confirmInitialStats||edit.reviewChoices?.size||
    !sameSheetStats(edit.base,previous)||
    JSON.stringify(previous.ruleAcknowledgements??[])!==JSON.stringify(current.ruleAcknowledgements??[]))return;
 delete edit.levelConflict;
 const base=structuredClone(edit.base);
 for(const [key] of SkazStorage.statsFields){
  const old=previous.abilities[key]??previous[key],next=current.abilities[key]??current[key];
  if(old===next)continue;
  const local=sheetInteger(edit.values[key].trim());
  if(local!==next&&(matchingOnly||local!==old)){
   edit.levelConflict={base,result:current};
   continue;
  }
  if(local===old)edit.values[key]=String(next);
  if(Object.hasOwn(base.abilities,key))base.abilities[key]=next;
  else base[key]=next;
 }
 edit.base=base;
}
function acceptMatchingLevelInput(edit,latest){
 // A player may finish typing after the wizard closes. Only accept an
 // exact match against the same confirmed level, never a later snapshot.
 const conflict=edit.levelConflict;
 if(!conflict||edit.reviewChoices?.size||edit.base!==conflict.base||!sameSheetStats(conflict.result,latest))return;
 applyLevelToSheetDraft(edit,edit.base,latest,{matchingOnly:true});
}
function sameSheetStats(left,right){
 // A server snapshot can include an empty acknowledgement list and reorder object keys.
 return SkazStorage.statsFields.every(([key])=>
  (left.abilities[key]??left[key])===(right.abilities[key]??right[key]))&&
  JSON.stringify(left.ruleAcknowledgements??[])===JSON.stringify(right.ruleAcknowledgements??[]);
}
function sheetAgreementChanges(edit,stats,latest){
 const changes=new Map();
 const incomingWarnings=SkazProfileRules.warnings({stats:latest});
 for(const [ability,title] of SkazStorage.statsFields){
  const key='ability:'+ability;
  const before=edit.base.ruleAcknowledgements?.find(row=>row.key===key);
  const incoming=latest.ruleAcknowledgements?.find(row=>row.key===key);
  if(before?.facts===incoming?.facts&&before?.note===incoming?.note)continue;
  const draft=edit.reviewChoices?.get(key);
  const warning=incomingWarnings.find(item=>item.key===key);
  const compatible=Boolean(warning&&draft?.facts===warning.facts);
  // If the server changed only its note, accepting the update keeps our new score.
  const independent=latest.abilities[ability]===edit.base.abilities[ability]&&stats.abilities[ability]!==latest.abilities[ability];
  changes.set(key,{title,incoming,draft,compatible,independent,score:stats.abilities[ability],remote:latest.abilities[ability]});
 }
 return changes;
}
function sheetAgreementList(changes){
 if(!changes.size)return '';
 const describe=(checked,note)=>checked?'согласовано'+(note?' · '+esc(note):''):'без отметки';
 return '<div class="sheet-agreement-changes"><h3>Согласования с мастером</h3>'+Array.from(changes,([key,item])=>{
  const {title,incoming,draft,compatible}=item;
  const choice=!item.independent&&compatible&&(draft.checked!==Boolean(incoming)||draft.note!==(incoming?.note??''));
  return '<section><strong>'+esc(title)+'</strong><p>В игре — '+describe(incoming,incoming?.note)+'</p>'
   +(draft?'<p>У тебя — '+describe(draft.checked,draft.note)+'</p>':'')
   +(choice?'<label><input type="checkbox" data-keep-agreement="'+esc(key)+'">Оставить мой вариант для «'+esc(title)+'»</label>':'')
   +(item.independent?'<p>В игре '+item.remote+'. У тебя останется '+item.score+' со своей отметкой, если она есть.</p>':
    draft&&!compatible?'<p>Число изменилось. Прежняя отметка к нему не относится.</p>':'')+'</section>';
 }).join('')+'</div>';
}
function reviewSheetNumbers(edit,warnings,stats,scope){
 const choices=warnings.map(item=>{
  const prior=edit.reviewChoices?.get(item.key);
  return prior?.facts===item.facts?{...item,acknowledged:prior.checked,note:prior.note}:item;
 });
 modal('<h2 id="sheet-numbers-review-title">Проверить характеристики</h2><div class="stats-review" data-fit-dialog-viewport data-close-on-route-change>'+SkazProfileRules.render(choices,true,{stats})+'<div class="dialog-actions"><button id="sheet-confirm" class="primary">Сохранить всё</button><button id="sheet-correct">Исправить</button></div></div>',{revealFocusOnResize:true});
 const root=$('#dialog .stats-review');
 SkazProfileRules.bindAgreementNotes(root,warnings);
 const captureChoices=()=>{
  // Save only the dialog draft. The explicit confirmation below still owns the write.
  edit.reviewChoices=new Map();
  let first;
  warnings.forEach((item,index)=>{
   const checked=root.querySelector('[data-rule-agree="'+index+'"]').checked;
   const note=root.querySelector('[data-rule-note="'+index+'"]').value;
   if(!checked)first??=item;
   if(checked!==item.acknowledged||note!==item.note)edit.reviewChoices.set(item.key,{facts:item.facts,checked,note});
  });
  return first||warnings.find(item=>!item.acknowledged)||warnings[0];
 };
 // Closing the review keeps the sheet open. Its Cancel action owns the draft.
 root.addEventListener('input',()=>{
  if(sheetEdit!==edit||scope!==biographyForScope()||edit.pending)return;
  captureChoices();
  syncSheetDraftMark();
 });
 $('#sheet-correct').onclick=()=>{
  const target=captureChoices();
  focusSheetNumberAfterDialog(edit,target.key.slice('ability:'.length));
 };
 $('#sheet-confirm').onclick=()=>{
  captureChoices();
  const reviewed={...stats,ruleAcknowledgements:SkazProfileRules.readAcknowledgements(root,warnings)};
  closeModal();
  if(sheetEdit===edit&&scope===biographyForScope())void sheetAction('save',{source:JSON.stringify(stats),stats:reviewed});
 };
}
function redrawSheetEdit(){
 if(page!=='hero')return;
 const anchor=visibleBiographyAnchor($('#main'),document.activeElement);
 render();
 const block=anchor&&document.getElementById(anchor.id);
 if(block)restoreBiographyAnchor(block,anchor);
 document.getElementById(sheetEdit?'sheet-save':'sheet-edit')?.focus({preventScroll:true});
}
async function sheetAction(action,approved){
 const scope=biographyForScope(),edit=sheetEdit;
 if(page!=='hero'||edit?.pending||(!canEditBlocks()&&action!=='cancel'))return;
 if(action==='edit'&&!edit){beginSheetEdit();redrawSheetEdit();return;}
 if(!edit)return;
 if(action==='cancel'){edit.dismissNotice?.();sheetEdit=null;biographyDrafts.clear();redrawSheetEdit();return;}
 const current=SkazStorage.biography(),changes={};
 let stats;
 try{
  for(const [id,draft] of biographyDrafts){
   const value=current[id]??'';
   reconcileBiographyDraft(id,draft,value);
   const error=biographyLengthError(draft.value);
   if(error){
    revealHeroSectionButton(document.getElementById('hero-jump-'+id));
    const field=document.getElementById('hero-bio-input-'+id);
    field.focus();
    return;
   }
   const next=SkazCharacterBiography.validate(id,draft.value);
   if(next===draft.base||next===value)continue;
   if(draft.base!==value){
    draft.conflict=value;
    replaceBiographySection(id);
    document.getElementById('hero-compare-'+id)?.focus();
    return;
   }
   changes[id]=next;
  }
  const currentStats=SkazStorage.stats();
  reconcileSheetStats(edit,currentStats);
  acceptMatchingLevelInput(edit,currentStats);
  stats=readSheetNumbers(edit);
  if(stats){
   const latest=SkazStorage.stats();
   if(!sameSheetStats(edit.base,latest)){
    if(!sameSheetStats(stats,latest)){
     const updatedFields=SkazStorage.statsFields.filter(([key])=>
      (latest.abilities[key]??latest[key])!==(edit.base.abilities[key]??edit.base[key]));
     const differences=updatedFields.map(([key,title])=>{
      const value=latest.abilities[key]??latest[key];
      const local=sheetInteger(edit.values[key].trim());
      const conflict=local!==value&&local!==(edit.base.abilities[key]??edit.base[key]);
      return '<li>'+esc(title)+' · в игре '+value+(conflict?' · у тебя '+local:'')+'</li>';
     });
     const agreements=sheetAgreementChanges(edit,stats,latest);
     modal('<h2 id="sheet-conflict-title" data-fit-dialog-viewport>Характеристики изменились</h2>'+(differences.length?'<ul>'+differences.join('')+'</ul>':'')
      +sheetAgreementList(agreements)+'<p>Принять изменения из игры с учётом выбора? '
      +'Остальные числа и текст останутся в черновике.</p><div class="dialog-actions"><button id="sheet-refresh-stats" class="primary">Принять изменения из игры</button><button id="sheet-keep-draft">Вернуться к правкам</button></div>',{revealFocusOnResize:true});
     $('#sheet-keep-draft').onclick=closeModal;
     $('#sheet-refresh-stats').onclick=()=>{
      const keep=new Set(Array.from(document.querySelectorAll('#dialog [data-keep-agreement]:checked'),el=>el.dataset.keepAgreement));
      closeModal();
      if(sheetEdit!==edit||scope!==biographyForScope()||!canEditBlocks())return;
      if(JSON.stringify(latest)!==JSON.stringify(SkazStorage.stats())){
       toast('Характеристики снова изменились. Нажми «Сохранить», чтобы сверить их.',undefined,{error:true});
       return;
      }
      // Accept changed numbers and saved agreements, retaining independent drafts.
      for(const key of edit.reviewChoices?.keys()??[]){
       const ability=key.slice('ability:'.length);
       const changed=agreements.get(key);
       if(changed?.independent||(changed?.compatible&&keep.has(key)))continue;
       if(changed||(updatedFields.some(([id])=>id===ability)&&sheetInteger(edit.values[ability].trim())!==latest.abilities[ability]))
        edit.reviewChoices.delete(key);
      }
      edit.base=latest;
      for(const [key] of updatedFields)edit.values[key]=String(latest.abilities[key]??latest[key]);
      redrawSheetEdit();
     };
     return;
    }
    edit.base=latest;
    stats=edit.reviewChoices?.size?latest:undefined;
   }
   if(stats&&approved&&approved.source===JSON.stringify(stats))stats=approved.stats;
   else if(stats){
    const warnings=SkazProfileRules.warnings({stats});
    if(warnings.length&&(edit.reviewChoices?.size||warnings.some(item=>!item.acknowledged))){
     reviewSheetNumbers(edit,warnings,stats,scope);
     return;
    }
   }
  }
  edit.pending=true;
  for(const control of document.querySelectorAll('[data-sheet-action]'))control.setAttribute('aria-disabled','true');
  for(const draft of biographyDrafts.values())draft.saving=true;
  const before=JSON.stringify(edit.values);
  const sent=new Map([...biographyDrafts].map(([key,draft])=>[key,draft.value]));
  await SkazStorage.saveBiography(changes,stats);
  if(scope!==biographyForScope()||sheetEdit!==edit)return;
  delete edit.reviewChoices;
  // A provisional IME candidate can match the sent word before the player commits it.
  if(composingSheetFields.has(document.activeElement)||before!==JSON.stringify(edit.values)||[...sent].some(([key,value])=>biographyDrafts.get(key)?.value!==value)){
   if(stats)edit.base=SkazStorage.stats();
   for(const [id,draft] of biographyDrafts){
    if(Object.hasOwn(changes,id))draft.base=changes[id];
    draft.unsent=sent.get(id)!==draft.value&&changedSheetText(id,draft);
   }
   edit.pending=false;
   for(const draft of biographyDrafts.values())draft.saving=false;
   if(page==='hero'){
    render();
    showSheetDraftNotice(edit);
   }else edit.noticeOnReturn=true;
   return;
  }
  sheetEdit=null;
  biographyDrafts.clear();
  if(page==='hero'){
   redrawSheetEdit();
   toast('Изменения сохранены',undefined,{biographyStatus:'saved'});
  }
 }catch(error){
  if(scope!==biographyForScope()||sheetEdit!==edit)return;
  edit.pending=false;
  if(error.unconfirmedBiography&&stats){
   edit.unconfirmedStats=stats;
   edit.sheetReceipt=error.sheetReceipt;
  }
  for(const [id,draft] of biographyDrafts){
   draft.saving=false;
   if(error.unconfirmedBiography&&Object.hasOwn(changes,id)){
    draft.unconfirmed=changes[id];
    draft.sheetReceipt=error.sheetReceipt;
   }
  }
  if(page==='hero'){
   // Local number validation already focused the original input. Replacing
   // the sheet here would dismiss the keyboard before the player can type.
   if(error.sheetField?.isConnected){
    showNumberError(error.sheetField,error.message);
    return;
   }
   render();
   const dismiss=toast(error.message,undefined,{error:true,dismissible:true});
   if(error.status===409||error.unconfirmedBiography)dismissBiographyConflict=dismiss;
  }
 }
}
function heroSectionNavigation(){
 const sections=[['stats','Характеристики'],...Object.entries(SkazCharacterBiography.fields)];
 const short={stats:'Хар-ки',alignment:'Миров.',appearance:'Облик',allies:'Союзы',bonds:'Связи',flaws:'Слаб.',backstory:'Истоки'};
 return '<nav class="profile-sections" aria-label="Блоки персонажа">'+sections.map(([id,label])=>{
  const text=short[id]?'<span class="section-full">'+label+'</span><span class="section-short">'+short[id]+'<span class="visually-hidden"> — '+label+'</span></span>':label;
  return '<button type="button" id="hero-jump-'+id+'" aria-controls="hero-block-'+id+'" data-hero-section="'+id
   +'" title="'+label+'">'+text+'</button>';
 }).join('')+'</nav>';
}
function biographyButton(id,action,icon,label,disabled=false){
 return '<button type="button" id="hero-bio-'+action+'-'+id+'" data-biography-action="'+action+'" data-biography-field="'+id
  +'" aria-label="'+esc(label)+'" title="'+esc(label)+'"'+(disabled?' disabled':'')
  +'><span data-ui-icon="'+icon+'"></span></button>';
}
function reconcileBiographyDraft(id,draft,current){
 // The response may have been lost. Compare only the first available server value.
 if(!draft||draft.unconfirmed===undefined||!SkazStorage.can('character'))return;
 const submitted=draft.unconfirmed;
 delete draft.unconfirmed;
 const confirmed=draft.sheetReceipt?.confirmed;
 delete draft.sheetReceipt;
 if(!confirmed&&current!==submitted)return;
 draft.base=submitted;
 const next=draft.value.length>SkazCharacterBiography.limit?null:SkazCharacterBiography.validate(id,draft.value);
 draft.unsent=next!==submitted&&next!==current;
 delete draft.conflict;
}
function biographySection(id,label){
 biographyForScope();
 const draft=biographyDrafts.get(id);
 const value=SkazStorage.biography?.()?.[id]??'';
 const allowed=canEditBlocks();
 reconcileBiographyDraft(id,draft,value);
 const pending=draft?.saving===true;
 const changed=draft&&draft.base!==value;
 const overwrite=changed&&draft.conflict===value;
 const buttons=sheetEdit?(overwrite?''
  :changed?biographyButton(id,'compare','compare','Сравнить версии: '+label,!allowed||pending):''):
  draft?biographyButton(id,'save',changed?'compare':'saved',(changed?'Сравнить версии: ':'Сохранить: ')+label,!allowed||pending)
  +biographyButton(id,'cancel','close','Отменить изменения: '+label,pending)
  :'';
 // HTML drops the first LF after <textarea>. Supply our own so a blank first line survives.
 const error=draft&&sheetEdit?biographyLengthError(draft.value):'';
 const hintId='hero-bio-input-'+id+'-error';
 const body=draft?'<textarea id="hero-bio-input-'+id+'" aria-labelledby="hero-'+id+'-heading" rows="4" '
  +(sheetEdit?'aria-describedby="'+hintId+'"'+(error?' aria-invalid="true"':''):'maxlength="'+SkazCharacterBiography.limit+'"')
  +'>\n'+esc(draft.value)+'</textarea>'
  +(sheetEdit?'<div class="hero-text-limit small" aria-live="polite" id="'+hintId+'">'+error+'</div>':'')
  :'<p class="hero-biography-value'+(value?'':' small')+'">'+esc(value||'Пока не заполнено')+'</p>';
 return '<section id="hero-block-'+id+'" class="panel hero-biography-block" aria-labelledby="hero-'+id+'-heading">'
  +'<div class="panel-title hero-block-header"><h2 tabindex="-1" id="hero-'+id+'-heading">'+label+'</h2>'
  +'<div class="hero-block-actions">'+buttons+'</div></div>'+body
  +(draft?.unsent?'<p class="small" role="status">Есть новые правки. Сохрани их отдельно.</p>':'')
  +(overwrite?'<div class="hero-comparison"><p tabindex="-1" role="heading" aria-level="3" aria-label="Сохранённая версия" id="hero-compare-'+id+'">'
   +'<span>Сохранённая версия</span><span class="hero-compare-short">В игре</span></p>'
   +'<blockquote class="hero-biography-value">'+esc(value||'Поле очищено')+'</blockquote>'
   +'<details data-comparison-field="'+id+'"><summary id="hero-replace-'+id+'">Заменить моим текстом</summary>'
   +'<button type="button" id="hero-bio-overwrite-'+id+'" data-biography-action="overwrite" data-biography-field="'+id+'"'
   +(!allowed||pending?' disabled':'')+'>Подтвердить замену</button></details>'
   +(sheetEdit?'<button type="button" id="hero-bio-keep-'+id+'" data-biography-action="keep" data-biography-field="'+id+'"'
    +(pending?' disabled':'')+'>Оставить версию из игры</button>':'')
   +'</div>':'')+'</section>';
}
function refreshAroundBiography(root,field,markup){
 // A browser undo stack spans controls. Detaching even a blurred editor
 // can make Ctrl+Z undo an older edit in a different section.
 const template=document.createElement('template');
 template.innerHTML=markup;
 const freshRoot=root.matches('.hero-biography-block')?template.content.firstElementChild:template.content;
 if(!freshRoot||freshRoot!==template.content&&!root.cloneNode(false).isEqualNode(freshRoot.cloneNode(false)))return false;
 const editors=sheetEdit?root.querySelectorAll('input[data-sheet-number], textarea[id^=hero-bio-input-]'):[field];
 const retained=new Map([[root,freshRoot]]);
 for(const editor of editors){
  let next=template.content.getElementById(editor.id);
  if(!next||next.value!==editor.value)return false;
  let live=editor;
  for(;!retained.has(live);live=live.parentNode,next=next.parentNode){
   if(!live||!next)return false;
   const shell=live.cloneNode(false);
   if(live===editor){
    shell.style.removeProperty('--hero-editor-space');
    // Only the original HTML default may differ, never the constraints.
    if(editor.matches('input[data-sheet-number]'))shell.defaultValue=next.defaultValue;
   }
   if(live.matches('.hero-biography')){
    shell.style.removeProperty('padding-block-end');
    // Viewport-only state is recomputed by syncHeroKeyboardSpace.
    shell.classList.remove('compact-comparisons','has-sheet-keyboard');
   }
   if(shell.getAttribute('style')==='')shell.removeAttribute('style');
   if(!shell.isEqualNode(next.cloneNode(false)))return false;
   retained.set(live,next);
  }
  if(retained.get(live)!==next)return false;
 }
 if(!editors.length||field&&!retained.has(field))return false;
 // Validate the order of every shared ancestor before changing the DOM.
 const parents=new Set();
 for(const node of retained.keys())if(node!==root)parents.add(node.parentNode);
 const kept=new Set(retained.values());
 const groups=[];
 for(const parent of parents){
  const fresh=retained.get(parent);
  const anchors=Array.from(parent.childNodes).filter(node=>retained.has(node));
  const replacements=Array.from(fresh.childNodes).filter(node=>kept.has(node));
  if(anchors.length!==replacements.length||anchors.some((node,i)=>retained.get(node)!==replacements[i]))return false;
  groups.push({parent,children:Array.from(fresh.childNodes)});
 }
 for(const {parent,children} of groups){
  for(const node of Array.from(parent.childNodes))if(!retained.has(node))node.remove();
  let anchor=parent.firstChild;
  for(const child of children){
   if(kept.has(child))anchor=anchor.nextSibling;
   else parent.insertBefore(child,anchor);
  }
 }
 return true;
}
function replaceBiographySection(id){
 const current=document.getElementById('hero-block-'+id);
 if(current){
  const draft=biographyDrafts.get(id);
  if(draft)rememberBiographyPosition(draft,id);
  const markup=biographySection(id,SkazCharacterBiography.fields[id]);
  // Only an open, editable draft can carry a native editing session.
  const field=draft&&SkazStorage.can('character')&&current.querySelector('textarea');
  if(!field||!refreshAroundBiography(current,field,markup))current.outerHTML=markup;
  if(draft)restoreBiographyPosition(draft,id);
  syncHeroKeyboardSpace();
 }
}
function restoreBiographyButton(id,action){
 document.querySelector('#hero-block-'+id+' [data-biography-action="'+action+'"]')?.focus({preventScroll:true});
}
const heroSectionTarget='.hero-block-header h2[id],.hero-block-actions button[id],.hero-comparison [id]';
// Measure just before a refresh replaces the sheet. The player may have moved
// while the request was in flight. The open menu can obscure the entire draft.
function visibleBiographyAnchor(main,field){
 const {top:edge,bottom}=workspaceVerticalBounds(window.visualViewport);
 const top=Math.max(edge,main.querySelector('.hero-toolbar').getBoundingClientRect().bottom);
 if(top>=bottom)return null;
 let first=null,editor=null;
 for(const block of main.querySelectorAll('.hero-biography-block[id]')){
  const rect=block.getBoundingClientRect();
  if(rect.bottom<=top||rect.top>=bottom)continue;
  const anchor={id:block.id,top:rect.top,height:rect.height};
  const input=block.querySelector('textarea');
  if(input){
   const bounds=input.getBoundingClientRect();
   // A heading alone can peek out above the dock after a manual scroll.
   if(bounds.bottom<=top||bounds.top>=bottom){
    // A long comparison can fill the viewport with its editor above the toolbar.
    const quote=block.querySelector('blockquote.hero-biography-value');
    const box=quote?.getBoundingClientRect();
    if(box&&box.top<=top&&box.bottom>top+12)first??={...anchor,comparison:quote.textContent};
    continue;
   }
   if(input===field)return anchor;
   editor??=anchor;
   continue;
  }
  // A long passage may occupy most of the screen even when the next
  // heading peeks out below it. Keep the passage, not that next heading.
  const reading=rect.bottom>=(top+bottom)/2&&block.querySelector('.hero-biography-value');
  if(!first&&(rect.top>=top||rect.bottom>=bottom||reading))first=anchor;
 }
 return editor||first;
}
function restoreBiographyAnchor(block,anchor){
 const height=block.getBoundingClientRect().height;
 const edge=$('#main .hero-toolbar').getBoundingClientRect().bottom;
 // The same passage can be shortened elsewhere. Do not return above its end.
 const lost=height<anchor.height&&anchor.top+height<=edge+4;
 restoreSectionTop(block,lost?edge+4:anchor.top);
}
function visibleSectionTop(element){
 const rect=element?.getBoundingClientRect();
 return rect&&element.contains(document.elementFromPoint(rect.left+rect.width/2,rect.top+rect.height/2))?rect.top:null;
}
function restoreSectionTop(element,top){
 if(top==null||element.isConnected===false)return;
 const shift=Math.round(element.getBoundingClientRect().top-top);
 if(shift)window.scrollBy({top:shift,behavior:'instant'});
}
// Ctrl+End can leave part of the bottom padding below the visible area.
// With one extra line, a manual scroll to the start must not count as the end.
function textareaEndGap(field){
 const max=field.scrollHeight-field.clientHeight;
 if(max<=0)return 0;
 if(!field.scrollTop)return null;
 const gap=max-field.scrollTop;
 return gap<parseFloat(getComputedStyle(field).lineHeight)?gap:null;
}
// Measure wrapping only when the available space changes. The old width is needed to distinguish
// editing a visible line from intentionally reading another part of the draft.
function textareaLayout(field){
 const style=getComputedStyle(field);
 return {
  width:field.clientWidth-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight),
  height:field.clientHeight,scrollHeight:field.scrollHeight,scroll:field.scrollTop,padding:parseFloat(style.paddingTop),
  line:parseFloat(style.lineHeight),fontFamily:style.fontFamily,fontSize:style.fontSize,
  fontWeight:style.fontWeight,letterSpacing:style.letterSpacing,
 };
}
function textareaCaret(field){
 return field.selectionDirection==='backward'?field.selectionStart:field.selectionEnd;
}
function restoreTextareaLine(field,previous){
 if(!previous||!field.value||editingTextareaEnd(field))return;
 const current=textareaLayout(field);
 if(!(previous.width>0&&current.width>0&&previous.line>0&&current.line>0))return;
 if(Object.keys(current).every(key=>key==='scroll'||current[key]===previous[key]))return;
 const caret=textareaCaret(field);
 const mirror=document.createElement('div');
 Object.assign(mirror.style,{position:'fixed',visibility:'hidden',pointerEvents:'none',top:'0',left:'0',
  height:'0',overflow:'hidden',whiteSpace:'pre-wrap',overflowWrap:'break-word'});
 mirror.textContent=field.value;
 const range=document.createRange();
 // A forward selection ends just after the selected text. At a soft wrap
 // measure its last character, not the first character on the next line.
 const selected=field.selectionStart<caret;
 const index=selected?caret-1:caret;
 range.setStart(mirror.firstChild,index);
 if(field.value[index]!=='\n')range.setEnd(mirror.firstChild,index+1);
 else range.collapse(true);
 function lineTop(layout){
  const {fontFamily,fontSize,fontWeight,letterSpacing}=layout;
  Object.assign(mirror.style,{width:layout.width+'px',fontFamily,fontSize,fontWeight,letterSpacing,
   lineHeight:layout.line+'px'});
  const rect=range.getBoundingClientRect();
  if(!rect.height)return null;
  return layout.padding+Math.floor((rect.top+rect.height/2)/layout.line)*layout.line;
 }
 document.body.append(mirror);
 try{
  const oldTop=lineTop(previous);
  if(oldTop==null)return;
  const center=oldTop+previous.line/2-previous.scroll;
  // A wider layout may temporarily bring the caret back into view while reading.
  // Keep the reading position through subsequent keyboard and rotation changes.
  if(center<0||center>previous.height)return caret;
  const top=lineTop(current);
  if(top==null)return;
  if(top<current.scroll)field.scrollTop=Math.floor(top);
  else if(top+current.line>current.scroll+current.height)field.scrollTop=Math.ceil(top+current.line-current.height);
 }finally{mirror.remove();}
}
function editingTextareaEnd(field){
 const caret=textareaCaret(field);
 return caret>=field.value.length-1;
}
function revealTextareaLine(field,before){
 if(before.readingAt!=null&&before.readingAt===textareaCaret(field))return before.readingAt;
 if(before.nearEnd&&editingTextareaEnd(field))field.scrollTop=field.scrollHeight;
 else return restoreTextareaLine(field,before.layout);
}

// Keep only geometry for the live control. A re-opened editor never inherits it.
const dialogTextareaLayouts=new WeakMap();
function rememberDialogTextarea(event){
 const field=event.target;
 // Events are delegated by #dialog-content. New draft editors opt in without an ID list.
 if(field!==document.activeElement||field.tagName!=='TEXTAREA'||field.readOnly||field.disabled)return;
 const previous=dialogTextareaLayouts.get(field);
 const layout=textareaLayout(field);
 // Chrome can issue a layout scroll before the viewport notification.
 if(event.type==='scroll'&&previous&&(previous.layout.width!==layout.width||previous.layout.height!==layout.height))return;
 dialogTextareaLayouts.set(field,{layout,nearEnd:textareaEndGap(field)!=null});
}
function resizeDialogTextarea(){
 const field=document.activeElement;
 const previous=dialogTextareaLayouts.get(field);
 if(!previous||field.readOnly||field.disabled||(window.visualViewport?.scale??1)!==1)return;
 const layout=textareaLayout(field);
 if(previous.layout.width===layout.width&&previous.layout.height===layout.height)return;
 const readingAt=revealTextareaLine(field,previous);
 dialogTextareaLayouts.set(field,{layout:textareaLayout(field),nearEnd:textareaEndGap(field)!=null,readingAt});
}

// A wider sheet can briefly expose the caret while the player is reading
// another line. Keep that intent across rotations and remounts of this draft.
const biographyReading=new WeakMap();
function readingBiographyAt(field){
 const saved=biographyReading.get(field);
 if(!saved)return;
 if(saved.caret===textareaCaret(field)&&saved.scroll===field.scrollTop&&saved.value===field.value)return saved;
 biographyReading.delete(field);
}
function restoreBiographyLine(field,before){
 const {reading,layout}=before;
 const previous=reading&&reading.value===field.value&&reading.caret===textareaCaret(field)?reading:null;
 const awayFromEnd=layout&&!before.nearEnd&&before.endGap==null&&editingTextareaEnd(field);
 const caret=previous||awayFromEnd?textareaCaret(field):revealTextareaLine(field,before);
 if(caret==null){
  biographyReading.delete(field);
  return;
 }
 // Native scrollTop is clamped when a wider editor needs fewer lines.
 // Retain the original fraction even if the whole draft briefly fits.
 const range=layout?layout.scrollHeight-layout.height:0;
 const fraction=previous?.fraction??(range>0?layout.scroll/range:null);
 if(fraction!=null&&layout){
  field.scrollTop=layout.width===textareaLayout(field).width?layout.scroll:
   Math.round(fraction*(field.scrollHeight-field.clientHeight));
 }
 biographyReading.set(field,{caret,fraction,scroll:field.scrollTop,value:field.value});
}
function biographyCursor(field){
 if(!field)return null;
 const {selectionStart,selectionEnd,selectionDirection,scrollTop}=field;
 // Zero remaining space can mean the entire text fits. An existing reading
 // position takes precedence over following the caret at the end.
 const reading=readingBiographyAt(field);
 const endGap=!reading&&field.value&&editingTextareaEnd(field)?textareaEndGap(field):null;
 const layout=field.clientWidth&&field.value&&endGap==null?textareaLayout(field):null;
 return {selectionStart,selectionEnd,selectionDirection,scrollTop,endGap,layout,reading};
}
// Positions belong to the current in-memory draft, never to a field name alone.
function rememberBiographyPosition(draft,id){
 const field=document.getElementById('hero-bio-input-'+id);
 if(field&&field.value===draft.value)draft.cursor=biographyCursor(field);
}
function restoreBiographyPosition(draft,id){
 if(!draft.cursor)return;
 const field=document.getElementById('hero-bio-input-'+id);
 if(field&&field.value===draft.value){
  applyBiographyCursor(field,draft.cursor);
  rememberIdleBiography(field);
 }
}
// Keep the last layout of a blurred editor while focus is on another section
// or inside a dialog. A replacement field gets its own snapshot on remount.
const idleBiography=new WeakMap();
function rememberIdleBiography(field){
 if(!field?.id?.startsWith('hero-bio-input-'))return;
 const draft=biographyDrafts.get(field.id.slice('hero-bio-input-'.length));
 if(!draft||field.value!==draft.value)return;
 idleBiography.set(field,{draft,value:draft.value,width:field.clientWidth,height:field.clientHeight,
  cursor:biographyCursor(field)});
}
function resizeIdleBiography(draft,id){
 const field=document.getElementById('hero-bio-input-'+id);
 const saved=idleBiography.get(field);
 if(!saved||field===document.activeElement||saved.draft!==draft||
    saved.value!==draft.value||field.value!==draft.value)return;
 if(saved.width===field.clientWidth&&saved.height===field.clientHeight)return;
 applyBiographyCursor(field,saved.cursor);
 rememberIdleBiography(field);
}
function applyBiographyCursor(field,cursor){
 field.setSelectionRange(cursor.selectionStart,cursor.selectionEnd,cursor.selectionDirection);
 restoreBiographyScroll(field,cursor);
}
function restoreBiographyScroll(field,cursor){
 // Refocusing a restored draft must not scroll through its bottom padding.
 field.scrollTop=cursor.endGap==null?cursor.scrollTop:field.scrollHeight-field.clientHeight-cursor.endGap;
 restoreBiographyLine(field,cursor);
}
function focusBiographyField(field,cursor){
 if(!field||field.readOnly)return;
 field.focus({preventScroll:true});
 if(cursor)applyBiographyCursor(field,cursor);
}
function finishBiographyEdit(id,returnToEditor,restoreButton){
 const input=document.getElementById('hero-bio-input-'+id);
 const active=document.activeElement;
 const editing=biographyCursor(input===active?input:null);
 const ownButton=active?.dataset?.biographyField===id;
 const returnFocus=ownButton||editing||(restoreButton&&active===document.body);
 // Collapsing this editor must not move a different section chosen while saving.
 const anchor=active?.closest?.(heroSectionTarget+',.hero-biography-block textarea');
 const top=returnFocus?null:visibleSectionTop(anchor);
 replaceBiographySection(id);
 // A section jump made while the request was pending owns focus, even
 // when the response replaced that very heading with a new DOM node.
 if(active?.id==='hero-'+id+'-heading'){
  const heading=document.getElementById(active.id);
  heading?.focus({preventScroll:true});
  if(heading)restoreSectionTop(heading,top);
  return;
 }
 restoreSectionTop(anchor,top);
 if(!returnFocus)return;
 if(!returnToEditor)return restoreBiographyButton(id,'edit');
 const field=document.getElementById('hero-bio-input-'+id);
 focusBiographyField(field,editing);
}
async function biographyAction(button){
 const {biographyField:id,biographyAction:action}=button.dataset;
 if(page!=='hero'||!Object.hasOwn(SkazCharacterBiography.fields,id)||button.disabled)return;
 const scope=biographyForScope(),draft=biographyDrafts.get(id);
 if(sheetEdit){
  if(!draft||sheetEdit.pending)return;
  const value=SkazStorage.biography()[id]??'';
  if(action==='compare'){
   draft.conflict=value;
   replaceBiographySection(id);
   document.getElementById('hero-compare-'+id)?.focus();
   return;
  }
  if((action==='keep'||action==='overwrite')&&value===draft.conflict){
   if(action==='keep'){
    draft.value=value;
    draft.unsent=false;
    delete draft.cursor;
   }
   draft.base=value;
   delete draft.conflict;
   replaceBiographySection(id);
   // Native focus can scroll the selected line before focusin runs.
   // Restore only the retained draft, never apply its cursor to the server text.
   const field=document.getElementById('hero-bio-input-'+id);
   focusBiographyField(field,action==='overwrite'?draft.cursor:null);
   syncSheetDraftMark();
  }
  return;
 }
 if(action==='edit'){
  const value=SkazStorage.biography?.()?.[id]??'';
  biographyDrafts.set(id,{base:value,value,saving:false});
  replaceBiographySection(id);
  document.getElementById('hero-bio-input-'+id)?.focus({preventScroll:true});
  return;
 }
 if(!draft||draft.saving)return;
 if(action==='cancel'){
  biographyDrafts.delete(id);
  replaceBiographySection(id);
  restoreBiographyButton(id,'edit');
  return;
 }
 const current=SkazStorage.biography?.()?.[id]??'';
 reconcileBiographyDraft(id,draft,current);
 if(current!==draft.base&&(action!=='overwrite'||draft.conflict!==current)){
  draft.conflict=current;
  replaceBiographySection(id);
  document.getElementById('hero-compare-'+id)?.focus({preventScroll:true});
  return;
 }
 const sent=draft.value;
 const restoreButton=document.activeElement===button;
 draft.saving=true;
 for(const control of button.parentElement.querySelectorAll('button'))control.setAttribute('aria-disabled','true');
 try{
  await SkazStorage.saveBiography(id,sent);
 }catch(error){
  if(scope!==biographyForScope()||biographyDrafts.get(id)!==draft)return;
  draft.saving=false;
  if(error.unconfirmedBiography)draft.unconfirmed=SkazCharacterBiography.validate(id,sent);
  if(page==='hero')finishBiographyEdit(id,true,restoreButton);
  const conflict=error.status===409;
  const dismiss=toast(error.message,undefined,{error:true,dismissible:conflict});
  if(conflict)dismissBiographyConflict=dismiss;
  return;
 }
 if(scope!==biographyForScope()||biographyDrafts.get(id)!==draft)return;
 const unsent=draft.value!==sent;
 if(unsent){
  draft.base=SkazCharacterBiography.validate(id,sent);
  draft.saving=false;
  draft.unsent=true;
  delete draft.conflict;
 }else biographyDrafts.delete(id);
 if(page==='hero')finishBiographyEdit(id,unsent,restoreButton);
 if(unsent&&page==='hero'&&document.activeElement?.id==='hero-bio-input-'+id)return;
 toast(SkazCharacterBiography.fields[id]+(unsent?' · новые правки ещё не сохранены':' · сохранено'),undefined,{biographyStatus:unsent?'unsent':'saved'});
}
function hero(){return renderPreparation(heroView());}
function heroView(){
 biographyForScope();
 const sheet=SkazStorage.sheet?.(),stats=SkazStorage.stats();
 reconcileSheetStats(sheetEdit,stats);
 const canAdvance=Boolean(SkazStorage.advancementScope?.());
 const atCap=sheet?.level>=20;
 const advanceLabel=(canAdvance||SkazStorage.advancementAvailable?.())?(SkazStorage.requiresLevelReview?.()?'Сверить уровни':atCap?'Развитие и умения':'Повысить уровень'):null;
 const actions=advanceLabel?'<button id="advance-class"'+(canAdvance?'':' disabled')+' aria-label="'+advanceLabel+'" title="'+advanceLabel+'">'
  +'<span class="heading-action-icon" data-ui-icon="'+(atCap?'library':'arrow-up')+'" aria-hidden="true"></span>'
  +'<span class="heading-action-label">'+advanceLabel+'</span></button>':'';
 const recoveryNotice=SkazStorage.profileEditorsAvailable?.()===false?'<p class="notice" role="status">Режим восстановления: редактирование листа временно отключено. Сохранённый профиль, игра и экспорт доступны.</p>':'';
 const warnings=SkazProfileRules.render(SkazProfileRules.warnings({stats,sheet}),false,{stats,sheet});
 const statsNote=SkazStorage.manualStats?.()?'КД, инициатива и скорость заданы итоговыми значениями':
  sheet?'Характеристики шаблона можно изменить под свой класс':'Характеристики шаблона барда 5 уровня';
 const overview=SkazCharacterSheet.overview(stats,sheet,SkazStorage.classSaveBenefits?.(),statsNote,{showMagic:false});
 const feats=SkazStorage.classFeats?.()||[];
 const lineage=[sheet?.ancestry,sheet?.subclass,state.profile.tagline].filter(Boolean).map(esc).join(' · ');
 const featRows=feats.map(feat=>{
  const name=esc(feat.name);
  const meta=' · уровень класса '+Number(feat.classLevel)+(feat.agreedWithGm?' · согласовано с мастером':'');
  if(!feat.catalogId)return '<li><strong>'+name+'</strong>'+meta+'</li>';
  return '<li><button type="button" class="text-button" data-feat-reference="'+esc(feat.catalogId)+'" aria-label="Правила черты: '+name+'"><strong>'+name+'</strong><span>'+meta+'</span></button></li>';
 }).join('');

 const statsBlock=`<section id="hero-block-stats" class="panel hero-biography-block hero-stats-block" aria-labelledby="hero-stats-heading">
  <div class="panel-title hero-block-header"><h2 id="hero-stats-heading" tabindex="-1">Характеристики</h2>
   <div class="hero-block-actions">${sheetEdit?'':'<button type="button" id="edit-stats" title="Шаблон и согласования характеристик">Шаблон и согласования</button>'}
    <button type="button" id="edit-hero-health">Хиты <span id="hero-hp-value"></span></button>
    <button type="button" id="edit-sheet">Класс</button><button type="button" id="edit-profile">Данные героя</button></div>
  </div>
  ${lineage?`<p class="small">${lineage}</p>`:''}${sheetEdit?sheetFields(sheetEdit):overview}${featRows?`<section class="hero-feats"><h3>Черты</h3><ul>${featRows}</ul></section>`:''}
 </section>`;
 const content=`${recoveryNotice}${warnings}<div class="hero-biography">${statsBlock}${Object.entries(SkazCharacterBiography.fields).map(([id,label])=>biographySection(id,label)).join('')}</div>`;
 return {actor:SkazPlay.actorView(sheet,stats),title:'Персонаж',actions:actions+sheetEditButtons(),sectionNavigation:heroSectionNavigation(),content,canAdvance,advanceLabel};
}
function updateHeroResources(screen){
 if(!SkazStorage.canResource?.())return false;
 const advance=screen.querySelector('#advance-class');
 const view=heroView();
 if(view.advanceLabel!==(advance?.textContent??null)||view.content!==mountedPreparation.content)return false;
 if(advance)advance.disabled=!view.canAdvance;
 for(const action of screen.querySelectorAll('[data-sheet-action]')){
  action.disabled=Boolean(sheetEdit?.pending)||(action.dataset.sheetAction!=='cancel'&&!canEditBlocks());
 }
 if(SkazStorage.can('character')){
  for(const button of screen.querySelectorAll('#edit-sheet,#edit-profile,#edit-stats,#edit-resources,#edit-sheet-resources')){
   button.disabled=false;
   button.removeAttribute('aria-disabled');
   button.removeAttribute('title');
  }
 }
 return true;
}
function pending(){return events.filter(e=>!state.accepted.includes(e.id)&&!state.dismissed.includes(e.id))}
let mountedPreparation;
const shortCharacterLandscape=window.matchMedia?.('(max-height: 500px) and (orientation: landscape)');
function renderPreparation({title,content,actions,sectionNavigation,actor=SkazPlay.actorView(),mapOnly=false}){
 mountedPreparation={page,context:SkazStorage.contextKey(),actor,content,edit:page==='hero'?sheetEdit:null};
 return SkazPlayPresentation.prepare({actor,title,content,actions,sectionNavigation,mapOnly});
}
const spellAddLabel='Добавить заклинание';
const spellAddWait='Ждём сохранения';
function spellAddState(){
 if(SkazStorage.can?.('character')!==false)return {label:spellAddLabel,wait:spellAddWait};
 if(SkazStorage.resourceConflictInContext?.()){
  return {label:'Нужна сверка. '+spellAddLabel,wait:'Нужна сверка',reason:'В меню СКАЗ выбери «Сверить очередь».'};
 }
 if(SkazStorage.canResource?.()){
  return {label:spellAddWait+'. '+spellAddLabel,wait:spellAddWait,reason:'Дождись сохранения ячеек и зарядов.'};
 }
 return null;
}
function spellbookActions(state=spellAddState()){
 if(!state)return '<button data-page="library">Открыть справочник</button>';
 const disabled=state.reason?' aria-disabled="true" title="'+esc(state.reason)+'"':'';
 return '<button id="book-add-spell" class="primary" aria-label="'+esc(state.label)+'"'+disabled+'><span class="book-add-label" aria-hidden="true">'+spellAddLabel+'</span><span class="book-add-wait" aria-hidden="true">'+state.wait+'</span></button>';
}
function magicResourceContent(){
 const tiles=SkazCharacterSheet.spellTiles(SkazStorage.stats(),SkazStorage.sheet?.());
 return `${tiles?`<div class="spell-stats">${tiles}</div>`:''}<small class="tracker-hint">Нажми на заполненную ячейку, чтобы потратить её. На пустую — чтобы вернуть.</small>${resourceControls(true)}`;
}
function magicResources(){
 const content=magicResourceContent();
 const reviews=SkazStorage.slotReviewCount?.()??0;
 return `<section class="panel magic-resources" aria-labelledby="magic-slots-title">
  <div class="panel-title"><h2 id="magic-slots-title">Ячейки заклинаний</h2>
   ${SkazStorage.canBindSlots?.()?'<button type="button" id="bind-sheet-magic">'+(reviews?'Сверить ячейки · '+reviews:'Связи ячеек')+'</button>':''}
   <button type="button" id="edit-sheet-magic">Настроить</button></div>
  <div id="magic-slot-balances">${content}</div></section>`;
}
const featSpellAbilities={int:'Интеллект',wis:'Мудрость',cha:'Харизма'};
function featSpellAbilityOptions(selected) {
 return '<option value="">Не указана</option>'+Object.entries(featSpellAbilities).map(([id,name])=>
  `<option value="${id}" ${selected===id?'selected':''}>${name}</option>`).join('');
}
function bindFeatSpellSettings(form,onSave) {
 const error=form.querySelector('[role=alert]');
 form.addEventListener('submit',async event=>{
  event.preventDefault();
  const button=form.querySelector('button[type=submit]');
  if(button.disabled)return;
  const values=new FormData(form);
  button.disabled=true;
  error.textContent='';
  try {
   await onSave(values);
   if(form.isConnected)closeModal();
  } catch(failure) {
   error.textContent=failure.message;
   button.disabled=false;
  }
 });
}
function runeShaperPanel() {
 const runes=SkazStorage.runeShaper?.();
 if(!runes)return '';
 const selected=new Set(runes.known),inscribed=new Set(runes.inscribed);
 const known=runes.choices.filter(row=>selected.has(row.id));
 const count=runes.maximum===null?String(known.length):known.length+' / '+runes.maximum;
 const aboveLimit=runes.maximum!==null&&known.length>runes.maximum;
 return `<section class="panel magic-runes" aria-labelledby="magic-runes-title"><div class="panel-title">
  <h2 id="magic-runes-title">Ваятель рун</h2>
  ${runes.writable&&SkazStorage.can('character')?'<button type="button" id="edit-rune-shaper">Настроить руны</button>':''}</div>
  <p>Известные руны · ${count}${aboveLimit?' · <strong>сверх обычного предела</strong>':''}</p>
  ${known.length?'<ul>'+known.map(rune=>`<li><strong>${esc(rune.name)}</strong> ·
   <button type="button" class="rune-spell-reference" data-rune-spell="${esc(rune.id)}">${esc(rune.spellName)}</button>${inscribed.has(rune.id)?' · начертана':''}</li>`).join('')+'</ul>':'<p>Руны пока не выбраны.</p>'}
 </section>`;
}
function editRuneShaper(trigger) {
 const runes=SkazStorage.runeShaper?.(),key=SkazStorage.snapshotKey();
 if(!runes?.writable||!SkazStorage.can('character'))return;
 const known=new Set(runes.known),inscribed=new Set(runes.inscribed);
 const rows=runes.choices.map(({id,name,spellName})=>`<fieldset class="rune-choice" data-rune-choice="${esc(id)}">
  <legend>${esc(name)} · ${esc(spellName)}</legend>
  <label><input type="checkbox" name="known" value="${esc(id)}" ${known.has(id)?'checked':''}> Известна</label>
  <label><input type="checkbox" name="inscribed" value="${esc(id)}" ${inscribed.has(id)?'checked':''}
    ${known.has(id)?'':'disabled'}> Начертана</label></fieldset>`).join('');
 modal(`<h2>Настроить руны</h2><form id="rune-shaper-form">
  <label for="rune-shaper-ability">Характеристика заклинаний рун</label>
  <select id="rune-shaper-ability" name="ability">${featSpellAbilityOptions(runes.ability)}</select>
  <p>Отмечай «Начертана», когда руна нанесена на немагический предмет. Подтверждённый длительный отдых снимает начертания.</p>
  <p id="rune-shaper-count" role="status"></p><div class="rune-choices">${rows}</div>
  <p id="rune-shaper-error" role="alert"></p>
  <div class="dialog-actions"><button class="primary" type="submit">Сохранить руны</button></div>
 </form>`,{focusReturn:trigger});
 const form=$('#rune-shaper-form'),warning=$('#rune-shaper-count');
 const choices=()=>new FormData(form);
 function updateWarning() {
  const count=choices().getAll('known').length;
  warning.textContent=runes.maximum===null?`Выбрано рун: ${count}. Обычный предел неизвестен.`
   :`Выбрано рун: ${count} из ${runes.maximum}.`+(count>runes.maximum?' Сверх обычного предела.':'');
 }
 form.addEventListener('change',event=>{
  if(event.target.name!=='known')return;
  const mark=event.target.closest('[data-rune-choice]').querySelector('[name=inscribed]');
  mark.disabled=!event.target.checked;
  if(mark.disabled)mark.checked=false;
  updateWarning();
 });
 bindFeatSpellSettings(form,values=>SkazStorage.saveRuneShaper({
  ability:values.get('ability')||null,known:values.getAll('known'),inscribed:values.getAll('inscribed'),
 },key));
 updateWarning();
}
function highSorceryPanel() {
 const selection=SkazStorage.highSorcery?.();
 if(!selection)return '';
 const moon=selection.moons.find(row=>row.id===selection.moon);
 const outside=new Set(selection.outsideMoon),options=selection.moons.flatMap(row=>row.spells);
 const entries=selection.spells.map(id=>options.find(spell=>spell.id===id)).filter(Boolean);
 return `<section class="panel magic-high-sorcery" aria-labelledby="magic-high-sorcery-title">
  <div class="panel-title"><h2 id="magic-high-sorcery-title">Высшее волшебство</h2>
  ${selection.writable&&SkazStorage.can('character')?'<button type="button" id="edit-high-sorcery">Настроить заклинания</button>':''}</div>
  <p>${moon?esc(moon.name):'Луна не указана'} · применения после длительного отдыха</p>
  ${entries.length?'<ul>'+entries.map(spell=>`<li>
   <button type="button" class="feat-spell-reference" data-high-sorcery-spell="${esc(spell.id)}">${esc(spell.name)}</button>
   ${outside.has(spell.id)?'<strong>Вне списка луны'+(selection.agreedWithGm?' · согласовано с мастером':'')+'</strong>':''}</li>`).join('')+'</ul>':'<p>Заклинания пока не выбраны.</p>'}
 </section>`;
}
function editHighSorcery(trigger) {
 const selection=SkazStorage.highSorcery?.(),key=SkazStorage.snapshotKey();
 if(!selection?.writable||!SkazStorage.can('character'))return;
 const fields=['first','second'];
 const spellOptions=chosen=>'<option value="">Не выбрано</option>'+selection.moons.map(moon=>
  `<optgroup label="${esc(moon.name)}">${moon.spells.map(spell=>`<option value="${esc(spell.id)}"
  ${spell.id===chosen?'selected':''}>${esc(spell.name)}</option>`).join('')}</optgroup>`).join('');
 modal(`<h2>Заклинания Высшего волшебства</h2><form id="high-sorcery-form">
  <div class="entity-fields"><label>Луна<select name="moon"><option value="">Не указана</option>
   ${selection.moons.map(moon=>`<option value="${esc(moon.id)}" ${selection.moon===moon.id?'selected':''}>${esc(moon.name)}</option>`).join('')}
  </select></label>
  <label>Характеристика<select name="ability">${featSpellAbilityOptions(selection.ability)}</select></label>
  ${fields.map((name,index)=>`<label>${index===0?'Первое':'Второе'} заклинание<select name="${name}">${spellOptions(selection.spells[index])}</select></label>`).join('')}
  <label class="high-sorcery-agreement"><input type="checkbox" name="agreedWithGm" ${selection.agreedWithGm?'checked':''}> Согласовано с мастером</label></div>
  <p id="high-sorcery-warning" role="status"></p>
  <p role="alert"></p><div class="dialog-actions"><button class="primary" type="submit">Сохранить выбор</button></div>
 </form>`,{focusReturn:trigger});
 const form=$('#high-sorcery-form'),warning=$('#high-sorcery-warning');
 function updateWarning() {
  const {moon,first,second}=form.elements;
  const allowed=selection.moons.find(row=>row.id===moon.value)?.spells;
  const outside=allowed&&[first.value,second.value].some(id=>id&&!allowed.some(spell=>spell.id===id));
  warning.textContent=first.value&&first.value===second.value?'Выбери разные заклинания.':
   outside?'В выборе есть заклинания вне списка этой луны.':
   'Каждое выбранное заклинание даёт одно применение без ячейки до длительного отдыха.';
 }
 form.addEventListener('change',event=>{
  if(['moon',...fields].includes(event.target.name))form.elements.agreedWithGm.checked=false;
  updateWarning();
 });
 bindFeatSpellSettings(form,values=>SkazStorage.saveHighSorcery({
  moon:values.get('moon')||null,ability:values.get('ability')||null,
  spells:fields.map(name=>values.get(name)||null),agreedWithGm:values.has('agreedWithGm'),
 },key));
 updateWarning();
}
const featSpellWarningText={
 school:'Школа заклинания вне обычного списка этой черты.',
 'unknown-class':'Класс не указан. Нельзя проверить его список заклинаний.',
 'unknown-college':'Факультет не указан. Нельзя проверить его списки заклинаний.',
 'college-list':'Заклинания нет в проверенных списках выбранного факультета.',
 'unknown-alignment':'Мировоззрение не указано. Нельзя проверить доступный список заклинаний.',
 'alignment-list':'Заклинания нет в проверенном списке для выбранного мировоззрения.',
 class:'Этот класс обычно не выбирают для этой черты.',
 'spell-list':'Заклинания нет в проверенном списке выбранного класса.',
 unavailable:'Описание выбранного заклинания пока недоступно.',
};
const selectedFeatSpellLevel=row=>row.fixedSpell||row.initiate?1:2;
const selectedFeatSpellCircle=row=>selectedFeatSpellLevel(row)===1?'I круг':'II круг';
function groupedFeatSpellSource(initiate){
 if(initiate?.colleges)return {field:'college',label:'Факультет',id:initiate.collegeId,options:initiate.colleges,
  unknown:'Факультет не указан',loading:'Проверяем списки факультета…'};
 if(initiate?.alignments)return {field:'alignment',label:'Мировоззрение для черты',id:initiate.alignmentId,options:initiate.alignments,
  unknown:'Мировоззрение не указано',loading:'Проверяем список мировоззрения…'};
 return null;
}
function selectedFeatSpellSource(initiate,grouped){
 if(grouped)return grouped.options.find(option=>option.id===grouped.id)?.name??grouped.unknown;
 return initiate.classes.find(option=>option.id===initiate.classId)?.name??'Класс не указан';
}
const selectedFeatSpellAbility=row=>row.ability==='con'?'Телосложение':featSpellAbilities[row.ability];
const selectedFeatSpellWarnings=(row,codes)=>codes.map(code=>code==='level'?
 'Для этой черты обычно выбирают заклинание '+(selectedFeatSpellLevel(row)===1?'I круга.':'II круга.') :featSpellWarningText[code]);
const selectedFeatSpellRows=()=>[...(SkazStorage.adeptSpells?.()??[]),...(SkazStorage.touchedSpells?.()??[]),...(SkazStorage.initiateSpells?.()??[])];
const selectedFeatSpellButtonId=featId=>'choose-'+featId.replace(/[^a-z0-9-]/g,'-');
function selectedFeatSpellPanels() {
 return selectedFeatSpellRows().map(row=>{
  const {choice,fixedSpell,initiate}=row;
  const canEdit=row.writable&&SkazStorage.can('character');
  const buttonId=selectedFeatSpellButtonId(row.featId),heading='title-'+buttonId;
  const grouped=groupedFeatSpellSource(initiate);
  const sources=initiate?selectedFeatSpellSource(initiate,grouped):
   row.schools.map(id=>SkazUI.spellSchools[id]).join(' / ');
  const ability=row.ability?' · '+esc(selectedFeatSpellAbility(row)):fixedSpell||grouped?' · характеристика не указана':'';
  const warnings=selectedFeatSpellWarnings(row,choice?.warnings??[]);
  const reference=(spell,name,tracker)=>{
   const recovery=SkazClassAdvancement.featRecoveryLabel(tracker.recovery);
   const note=tracker.counterId?'Запас в «Быстром доступе»'+(recovery?' · восстановление после '+recovery:''):'Ручной учёт';
   return `<p><button class="feat-spell-reference" ${spell}="${esc(row.featId)}" type="button">${esc(name)}</button> · ${esc(note)}</p>`;
  };
  return `<section class="panel magic-high-sorcery" aria-labelledby="${heading}">
   <div class="panel-title"><h2 id="${heading}">${esc(row.name)}</h2>
   ${canEdit?`<button type="button" id="${buttonId}" data-choose-adept-spell="${esc(row.featId)}">${choice?'Заменить заклинание':'Выбрать заклинание'}</button>`:''}</div>
   ${fixedSpell?.name?reference('data-read-touched-fixed',fixedSpell.name,fixedSpell):''}
   <p>${selectedFeatSpellCircle(row)} · ${esc(sources)}${ability}</p>
   ${choice?.name?reference('data-read-adept-spell',choice.name,row):''}
   ${warnings.length?`<p>${esc(warnings.join(' '))}${choice.agreedWithGm?' Согласовано с мастером.':''}</p>`:''}
   ${choice&&canEdit?`<button type="button" data-clear-adept-spell="${esc(row.featId)}">Убрать выбор</button>`:''}
  </section>`;
 }).join('');
}
function saveSelectedFeatSpell(row,choice,key){
 if(row.initiate)return SkazStorage.saveInitiateSpell(choice,key);
 return row.fixedSpell?SkazStorage.saveTouchedSpell(choice,key):SkazStorage.saveAdeptSpell(choice,key);
}
function editSelectedFeatSpell(trigger,row) {
 const key=SkazStorage.snapshotKey();
 const {initiate}=row;
 const grouped=groupedFeatSpellSource(initiate),sourceField=grouped?.field??'classId';
 const editableAbility=Boolean(row.fixedSpell||grouped);
 const formId=initiate?'initiate-spell-form':editableAbility?'touched-spell-form':'adept-spell-form';
 const classOptions=usual=>initiate.classes.filter(option=>option.usual===usual).map(option=>
  `<option value="${esc(option.id)}" ${option.id===initiate.classId?'selected':''}>${esc(option.name)}</option>`).join('');
 SkazPlay.findSpell((entry,returnToSearch)=>{
  const warnings=initiate?[]:selectedFeatSpellWarnings(row,SkazProfileRules.featSpellWarnings(selectedFeatSpellLevel(row),row.schools,entry.spell));
  modal(`<h2>${esc(entry.name.ru)}</h2><form id="${formId}">
   <p>${SkazUI.spellIdentityMarkup(entry)}</p>
   ${editableAbility?`<label>Характеристика<select name="ability">${featSpellAbilityOptions(row.ability)}</select></label>`:''}
   ${grouped?`<label>${grouped.label}<select name="${sourceField}"><option value="">${grouped.unknown}</option>
    ${grouped.options.map(option=>`<option value="${esc(option.id)}" ${option.id===grouped.id?'selected':''}>${esc(option.name)}</option>`).join('')}
    </select></label><p data-feat-spell-sources></p>`:initiate?(initiate.fixedClass?`<p>${esc(selectedFeatSpellSource(initiate,grouped))} · ${esc(selectedFeatSpellAbility(row))}</p>`:`<label>Класс заклинания
    <select name="classId"><option value="">Не указан</option>
     <optgroup label="Обычный выбор">${classOptions(true)}</optgroup>
     <optgroup label="Другие классы">${classOptions(false)}</optgroup>
    </select></label>`):''}
   ${initiate||warnings.length?`<p data-feat-spell-warnings role="status">${esc(warnings.join(' '))}</p>
   <label class="high-sorcery-agreement"><input type="checkbox" name="agreedWithGm"
   ${row.choice?.spellId===entry.id&&row.choice.agreedWithGm?'checked':''}> Согласовано с мастером</label>`:''}
   <p role="alert"></p><div class="dialog-actions">
    <button type="button" id="adept-spell-back">К поиску</button>
    <button class="primary" type="submit">Подтвердить заклинание</button></div>
  </form>`,{focusReturn:trigger,onCancel:returnToSearch,revealFocusOnResize:true});
  $('#adept-spell-back').onclick=returnToSearch;
  const form=document.getElementById(formId);
  if(initiate){
   const select=form.elements.namedItem(sourceField),notice=form.querySelector('[data-feat-spell-warnings]');
   const sources=form.querySelector('[data-feat-spell-sources]');
   let serial=0;
   async function updateWarnings(){
    const request=++serial;
    notice.textContent=grouped?.loading??'Проверяем список класса…';
    const sourceId=initiate.fixedClass??(select.value||null);
    if(sources){
     const names=grouped.options.find(option=>option.id===sourceId)?.classes;
     sources.textContent=names?names.join(' / '):'';
    }
    try{
     const codes=await SkazStorage.initiateSpellPreview({featId:row.featId,
      [sourceField]:sourceId,spellId:entry.id},key);
     if(request===serial&&form.isConnected)notice.textContent=selectedFeatSpellWarnings(row,codes).join(' ');
    }catch{
     if(request===serial&&form.isConnected)notice.textContent='Проверка временно недоступна.';
    }
   }
   select?.addEventListener('change',()=>{
    form.elements.namedItem('agreedWithGm').checked=false;
    void updateWarnings();
   });
   void updateWarnings();
  }
  bindFeatSpellSettings(form,async values=>{
   await saveSelectedFeatSpell(row,{featId:row.featId,spellId:entry.id,agreedWithGm:values.has('agreedWithGm'),
    ...(editableAbility?{ability:values.get('ability')||null}:{}),
    ...(initiate?{[sourceField]:initiate.fixedClass??(values.get(sourceField)||null)}:{})},key);
   if(form.isConnected)closeModal();
   if(page==='spells')document.getElementById(selectedFeatSpellButtonId(row.featId))?.focus({preventScroll:true});
  });
 },trigger,{title:editableAbility||initiate?'Заклинание для черты':'Заклинание Адепта'});
}
async function clearSelectedFeatSpell(trigger,row) {
 const grouped=groupedFeatSpellSource(row.initiate);
 trigger.disabled=true;
 try {
  await saveSelectedFeatSpell(row,{featId:row.featId,spellId:null,agreedWithGm:false,
   ...(row.fixedSpell||grouped?{ability:row.ability}:{}),
   ...(grouped?{[grouped.field]:grouped.id}:row.initiate?{classId:row.initiate.classId}:{})},SkazStorage.snapshotKey());
  document.getElementById(selectedFeatSpellButtonId(row.featId))?.focus({preventScroll:true});
 } catch(error) {
  trigger.disabled=false;
  toast(error.message);
 }
}
function spellsPage(){
 if(location.protocol==='file:')return magicResources()+demoSpellsPage();
 const content=magicResources()+runeShaperPanel()+highSorceryPanel()+selectedFeatSpellPanels()+SkazSpellbook.view()+`<details class="demo-section"><summary>Демонстрационные заклинания и ячейки барда 5 уровня</summary>${demoSpellsPage({showHeading:false})}</details>`;
 return renderPreparation({title:'Магия',actions:spellbookActions(),content});
}
function syncSlotHint(container){
 const hint=container?.querySelector('.tracker-hint');
 if(hint)hint.hidden=!container.querySelector('.tracker-mark');
}
function updateSpellbookResources(screen,settled){
 const actions=screen.querySelector('.workspace-actions');
 if(!actions||!screen.querySelector('.personal-book')||!SkazSpellbook.updateResources(settled))return false;
 const slots=screen.querySelector('#magic-slot-balances');
 if(slots){
  const markup=magicResourceContent();
  if(slots._resourceMarkup!==markup){
   const template=document.createElement('template');
   template.innerHTML=markup;
   const draft=template.content;
   const stats=slots.querySelector('.spell-stats'),nextStats=draft.querySelector('.spell-stats');
   const sameStats=stats?stats.isEqualNode(nextStats):!nextStats;
   // A reply can arrive between pointerdown and pointerup on the next slot.
   const active=document.activeElement;
   const position=slots.contains(active)?trackerPosition(active.closest('.resource-dots :is(button, .tracker-empty)')):null;
   const preserveScroll=position&&visibleSectionTop(active)===null;
   if(!sameStats||!patchResourceTrackers(slots,draft))slots.replaceChildren(draft);
   syncSlotHint(slots);
   // A numeric restore disables itself at the maximum even without a rebuild.
   if(position)restoreQuickResourceFocus(slots,position,preserveScroll);
   slots._resourceMarkup=markup;
  }
 }
 const settings=screen.querySelector('#edit-sheet-magic');
 if(settings){
  settings.disabled=SkazStorage.can?.('character')===false||SkazStorage.profileEditorsAvailable?.()===false;
  if(!settings.disabled){settings.removeAttribute('aria-disabled');settings.removeAttribute('title');}
 }
 const add=actions.querySelector('#book-add-spell');
 const state=spellAddState();
 if(Boolean(add)!==Boolean(state)){
  actions.innerHTML=spellbookActions(state);
  return true;
 }
 if(!add)return true;
 add.setAttribute('aria-label',state.label);
 const wait=add.querySelector('.book-add-wait');
 if(wait.textContent!==state.wait)wait.textContent=state.wait;
 if(state.reason){
  add.setAttribute('aria-disabled','true');
  add.title=state.reason;
 }else{
  add.removeAttribute('aria-disabled');
  add.removeAttribute('title');
 }
 return true;
}
function demoSpellsPage({showHeading=true}={}){
 const stats='Харизма +4 · Атака заклинанием +7 · Сложность спасброска 15';
 return (showHeading?heading('КНИГА ЗАКЛИНАНИЙ','Слова обретают силу',stats):`<p class="small">${stats}</p>`)+`<div class="notice"><button id="open-spellbook" class="primary">Мои заклинания из каталога</button><p><b>Ниже — 8 демонстрационных заклинаний.</b> Сохранённые записи каталога доступны отдельной кнопкой.</p> Описания здесь сокращены для проверки UX.</div><div class="filters"><input id="spell-search" aria-label="Найти заклинание" placeholder="Название на русском или английском…" value="${esc(spellQuery)}"><select id="spell-scope" aria-label="Доступность"><option value="all" ${spellFilter==='all'?'selected':''}>Весь каталог</option><option value="known" ${spellFilter==='known'?'selected':''}>Мои заклинания</option></select><select id="spell-level" aria-label="Круг заклинания"><option value="all">Все круги</option>${[0,1,2,3].map(l=>`<option value="${l}" ${String(l)===spellLevel?'selected':''}>${l===0?'Заговоры':l+' круг'}</option>`).join('')}</select></div><div id="spell-results" class="spell-grid">${spellCards()}</div>`}
function spellCards(){const list=spells.filter(s=>(spellFilter!=='known'||s.known)&&(spellLevel==='all'||s.level===Number(spellLevel))&&(s.name+' '+s.en).toLowerCase().includes(spellQuery.toLowerCase()));return list.length?list.map(s=>`<button class="spell" data-spell="${s.id}"><div class="spell-top"><span class="spell-level">${s.level===0?'<span data-ui-icon="magic"></span>':String(s.level).padStart(2,'0')}</span><span class="tag ${s.known?'accent':''}">${s.known?'Известно':'В каталоге'}</span></div><h3>${s.name}</h3><p>${s.desc}</p><div class="spell-meta"><span>${s.time}</span><span>${s.range}</span>${s.conc?'<span><span data-ui-icon="focus"></span> Концентрация</span>':''}</div></button>`).join(''):'<div class="empty full">Ничего не найдено. Попробуй другое название или убери фильтры.</div>'}
const journalTimelines={
 journal:{title:"Записи сессии",empty:"Подтверждённых записей пока нет."},
 notes:{title:"Личные заметки",empty:"Личных заметок пока нет."},
};
function journalRecordMetadata({time,kind}){
 const clock=typeof time==='string'?time.trim():'';
 const type=esc(kind||'Заметка');
 return `<span class="timeline-meta">${clock?`<time>${esc(clock)}</time> · `:''}${type}</span>`;
}
function timelineRows(kind){
 const entries=state[kind];
 const {empty}=journalTimelines[kind];
 const rows=[...entries].sort((a,b)=>b.at-a.at).map(raw=>SkazPlayPresentation.note(raw,typeof SkazCasting==='undefined'?null:SkazCasting.readManualNote(raw))).map(entry=>`
  <article class="timeline-entry">
   ${journalRecordMetadata(entry)}
   <h3>${esc(entry.title)}</h3>
   <p class="session-text">${esc(entry.text||'')}</p>
  </article>`).join('');
 return rows||`<p>${empty}</p>`;
}
function updateJournalResources(screen,settled){
 const next={};
 for(const kind of Object.keys(journalTimelines)){
  const region=screen.querySelector(`[data-journal-timeline="${kind}"]`);
  if(!region)return false;
  next[kind]={region,rows:timelineRows(kind)};
 }
 if(!SkazEvents.updateResources(screen,settled))return false;
 for(const [kind,{region,rows}] of Object.entries(next)){
  if(rows!==mountedPreparation.timelineRows[kind])region.innerHTML=rows;
  mountedPreparation.timelineRows[kind]=rows;
 }
 if(SkazStorage.can?.('character'))for(const button of screen.querySelectorAll('#add-note, #new-proposal')){
  button.disabled=false;button.removeAttribute('aria-disabled');button.removeAttribute('title');
 }
 return true;
}
function journal(){
 if(location.protocol==='file:')return demoJournal();
 const actions=`
  <button class="secondary" id="add-note"><span class="ui-inline-icon" data-ui-icon="add"></span> Личная заметка</button>
  <button class="secondary" id="export-journal">Скачать журнал</button>
  <button type="button" class="primary" id="new-proposal">Событие из текста</button>`;
 const timelineRowsByKind=Object.fromEntries(Object.keys(journalTimelines).map(kind=>[kind,timelineRows(kind)]));
 const content=`<div class="workspace-narrative">
  ${SkazEvents.view()}
  ${Object.entries(journalTimelines).map(([kind,{title}])=>`<section class="panel"><h2>${title}</h2><div class="timeline" data-journal-timeline="${kind}">${timelineRowsByKind[kind]}</div></section>`).join('')}
 </div>`;
 const markup=renderPreparation({title:'Журнал',actions,content});
 mountedPreparation.timelineRows=timelineRowsByKind;
 return markup;
}
function demoJournal(){return heading(esc(SkazStorage.sessionTitle()),'Помнить главное','Сюжет, находки и решения — в одном месте.',`<button class="secondary" id="add-note"><span class="ui-inline-icon" data-ui-icon="add"></span> Заметка</button>`)+`<div class="notice"><b>Демо распознавания.</b> Показан заранее подготовленный разговор. Микрофон не включается, аудио не записывается.</div><div class="journal-grid"><section><div class="panel recording"><span class="live-dot"></span><div><strong>Общий микрофон</strong><div class="small" style="color:var(--muted)">${paused?'Демо приостановлено':'Пример обработки разговора'}</div></div><div class="wave">${[12,22,15,28,17,24,9].map(h=>`<i style="height:${paused?4:h}px"></i>`).join('')}</div><button id="pause" aria-label="${paused?'Продолжить':'Приостановить'} демо"><span data-ui-icon="${paused?'resume':'pause'}"></span></button></div><div class="panel-title"><h2>Разобрать события</h2><span class="tag">Новых: ${pending().length}</span></div>${pending().map(e=>`<article class="event"><span class="overline">${e.type}</span><h3>${e.title}</h3><p>${e.desc}</p><div class="source">${e.time} · ${e.source}</div><div class="toolbar"><button class="primary" data-accept="${e.id}">${e.action}</button><button data-edit-event="${e.id}" aria-label="Исправить событие ${e.title}">Изменить</button><button class="text-button" data-dismiss="${e.id}">Пропустить</button></div></article>`).join('')||'<div class="panel empty">Нет предложенных событий.<br>Сохранённые записи доступны в журнале и архиве сессий.</div>'}${state.dismissed.length?'<button class="text-button" id="restore-events">Вернуть демо-события</button>':''}</section><section class="panel"><div class="panel-title"><h2>Журнал и личные заметки</h2><span class="tag">Личное</span></div><p class="small">Личные заметки сохраняются между сессиями. В архив входит только журнал сессии.</p><div class="timeline">${[...state.journal,...state.notes].sort((a,b)=>b.at-a.at).map(e=>`<div class="timeline-entry">${journalRecordMetadata(e)}<h3>${esc(e.title)}</h3><p>${esc(e.text||'')}</p></div>`).join('')}</div><button class="secondary" id="export-journal" style="width:100%">Скачать журнал</button></section></div>`}
function quests(){
 if(location.protocol==='file:')return demoQuests();
 const content=`${SkazQuests.view()}<details class="demo-map-details"><summary>Посмотреть демонстрационный сюжет</summary>${demoQuests({showHeading:false})}</details>`;
 const actions='<button type="button" class="primary" id="create-personal-quest">Новое задание</button>';
 return renderPreparation({title:'Задания',content,actions});
}
function demoQuests({showHeading=true}={}){return (showHeading?heading('ЗАЦЕПКИ И ОБЕЩАНИЯ','Ни одна нить не потеряется','Здесь только то, что известно твоему персонажу.'):'')+`<div class="notice"><b>Демонстрационный сюжет.</b> Эти примеры не входят в сохранённые задания кампании.</div><div class="quest-list"><article class="panel quest"><div class="quest-icon"><span data-ui-icon="flag"></span></div><div><div class="overline">ОСНОВНАЯ НИТЬ · ${state.checks.q2?'ЗАВЕРШЕНО':'В ПРОЦЕССЕ'}</div><h2>Свет на мысе</h2><p>Выяснить, почему погас старый маяк и куда исчез картограф. Мира обещала помочь с лодкой, если вы вернётесь с новостями.</p>${[['q0','Расспросить Миру в трактире'],['q1','Добраться до старого маяка'],['q2','Найти картографа и узнать правду']].map(([id,t])=>`<label class="quest-check"><input type="checkbox" data-check="${id}" ${state.checks[id]??id==='q0'?'checked':''}>${t}</label>`).join('')}${state.accepted.includes('quest')?'<div class="notice" style="margin:15px 0 0"><b>Новая зацепка:</b> '+esc(state.eventEdits.quest||'Картограф ушёл к маяку. Источник: Мира, сессия 12.')+'</div>':''}</div><button class="secondary" data-place="lighthouse">На карте <span class="ui-inline-icon" data-ui-icon="arrow-right"></span></button></article><article class="panel quest"><div class="quest-icon"><span data-ui-icon="mail"></span></div><div><div class="overline">ЛИЧНОЕ · ${state.accepted.includes('gold')?'НАГРАДА ПОЛУЧЕНА':'ЗАБРАТЬ НАГРАДУ'}</div><h2>Письмо без подписи</h2><p>Письмо доставлено Мире. Она обещала Элиану 25 золотых. Отправитель попросил не называть его имени.</p><span class="tag accent">${state.accepted.includes('gold')?(state.eventEdits.gold??25)+' зм добавлено':'Награда: 25 зм'}</span></div><button data-page="journal">В журнал <span class="ui-inline-icon" data-ui-icon="arrow-right"></span></button></article></div>`}
function mapPage(){
 if(location.protocol==='file:')return demoMapPage();
 const content=SkazMap.view()+`<details class="demo-map-details"><summary>Посмотреть демонстрационную карту</summary>${demoMapPage()}</details>`;
 const actions='<button type="button" class="primary" id="new-place">Новое место</button>';
 return renderPreparation({title:'Карта',content,actions,mapOnly:true});
}
function demoMapPage(){return heading('ПОБЕРЕЖЬЕ ТУМАНОВ','Мир, который вы открыли','Карта знаний партии. Выбери место, чтобы увидеть зацепки.')+`<div class="map-layout"><div class="map"><svg viewBox="0 0 700 600" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><defs><pattern id="grid" width="40" height="40" patternUnits="userSpaceOnUse"><path d="M40 0H0V40" fill="none" stroke="var(--line)" stroke-width=".5"/></pattern><pattern id="trees" width="30" height="30" patternUnits="userSpaceOnUse"><path d="M15 5l-8 15h16z" fill="none" stroke="var(--wash)" opacity=".3"/></pattern></defs><rect width="700" height="600" fill="var(--panel)"/><rect width="700" height="600" fill="url(#grid)"/><path d="M-20 0H535Q480 60 520 115T470 220Q570 260 440 360T390 600H0Z" fill="var(--raised)" stroke="var(--wash)" stroke-width="2"/><path d="M540 0Q480 80 535 125T490 220Q590 260 460 375T415 600" fill="none" stroke="var(--line)" stroke-width="2"/><path d="M50 90Q180 40 300 130L320 310 100 370Z" fill="url(#trees)"/><path d="M270 400Q310 340 355 315T455 150" fill="none" stroke="var(--accent)" stroke-width="2" stroke-dasharray="5 8"/><g fill="none" stroke="var(--wash)" opacity=".4"><path d="M40 490l35-60 35 60-12-10-23-37-24 39zM95 495l40-80 40 80M140 515l38-65 38 65"/><path d="M590 410h45m-30-15h45m-70 30h40M560 300h45m-10-15h35"/></g><text x="550" y="355" fill="var(--muted)" opacity=".5" font-family="Georgia" font-size="18" transform="rotate(-65 550 355)">МОРЕ ТУМАНОВ</text><g transform="translate(620 85)" fill="none" stroke="var(--accent)" opacity=".7"><path d="M0-25V25M-25 0H25M0-25l-5 10h10Z"/><circle r="18"/></g></svg><div class="map-caption">Северное побережье</div>${Object.entries(places).map(([id,p])=>`<button class="map-point ${place===id?'selected':''}" data-map-place="${id}" style="left:${p.x}%;top:${p.y}%">${id==='town'?'<span data-ui-icon="focus"></span>':'<span data-ui-icon="map"></span>'} ${p.title}</button>`).join('')}<div class="map-legend"><span data-ui-icon="focus"></span> Вы здесь &nbsp; <span data-ui-icon="map"></span> Известное место · Схематическая демо-карта</div></div><aside class="panel" id="place-details">${placeDetails()}</aside></div>`}
function placeDetails(){let p=places[place];return `<div class="overline">${p.type}</div><h2>${p.title}</h2><span class="tag accent">${p.status}</span><p class="map-note" style="margin-top:23px">${p.text}</p>${place==='lighthouse'?'<button class="text-button" data-page="quests">Связано: Свет на мысе <span class="ui-inline-icon" data-ui-icon="arrow-right"></span></button>':''}<div class="map-notes">${state.mapNotes.filter(n=>n.place===place).map(n=>`<div class="notice">${esc(n.text)}</div>`).join('')}</div><button class="secondary" id="map-note" style="width:100%;margin-top:20px"><span class="ui-inline-icon" data-ui-icon="add"></span> Заметка о месте</button>`}
function updateInventoryPageResources(screen){
 if(!SkazStorage.updateInventoryResources(screen.querySelector('#inventory-page')))return false;
 const wallet=screen.querySelector('#inventory-wallet');
 if(wallet&&SkazStorage.can('character')){
  wallet.disabled=false;wallet.removeAttribute('aria-disabled');wallet.removeAttribute('title');
 }
 const add=screen.querySelector('#inventory-add-item');
 if(add){
  add.disabled=!SkazStorage.can('character');
  if(SkazStorage.resourceConflictInContext?.())add.title='В меню СКАЗ выбери «Сверить очередь».';
  else add.removeAttribute('title');
 }
 return true;
}
const preparationResourceUpdates={
 hero:updateHeroResources,
 spells:updateSpellbookResources,
 inventory:updateInventoryPageResources,
 library:(screen,resourceSettled,resourceQueueChanged)=>SkazCatalog.updateResources(screen.querySelector('.catalog'),{resourceQueueChanged,resourceSettled}),
 quests:(screen,settled)=>SkazQuests.updateResources(screen,settled),
 journal:updateJournalResources,
 map:(screen,settled)=>SkazMap.updateResources(screen,settled),
};
function updatePreparationResources(main,settled,resourceQueueChanged){
 const screen=main.querySelector('.workspace-prepare');
 if(!screen||mountedPreparation?.page!==page||mountedPreparation.context!==SkazStorage.contextKey())return false;
 const actor=SkazPlay.actorView();
 if(mountedPreparation.actor.historyAvailable!==actor.historyAvailable||!preparationResourceUpdates[page](screen,settled,resourceQueueChanged))return false;
 if(JSON.stringify(mountedPreparation.actor)!==JSON.stringify(actor))SkazPlayPresentation.refreshActor(screen,actor);
 mountedPreparation.actor=actor;
 return true;
}
function currentSummonCatalogReturn(){
 if(page!=='library'||!summonCatalogReturn||summonCatalogReturn.context!==SkazStorage.contextKey())return null;
 return summonCatalogReturn.resume;
}
function library(){
 return renderPreparation({
  title:'Справочник',
  actions:currentSummonCatalogReturn()?'<button type="button" id="catalog-return-to-summons" class="text-button"><span class="ui-inline-icon" data-ui-icon="arrow-left"></span> К призывам</button>':'',
  content:SkazCatalog.view({showTitle:false}),
 });
}
function inventoryPage(){
 const canAdd=SkazStorage.can('character');
 const showAdd=location.protocol!=='file:'&&(canAdd||SkazStorage.canResource?.()||SkazStorage.showPendingInventoryAdd?.());
 return renderPreparation({
  title:'Инвентарь',
  actions:`<button type="button" id="inventory-wallet"><span data-ui-icon="coin"></span> Кошелёк</button>${showAdd?`<button type="button" id="inventory-add-item" class="primary" ${canAdd?'':'disabled'}><span class="ui-inline-icon" data-ui-icon="add"></span> Добавить предмет</button>`:''}<button type="button" id="inventory-catalog" data-page="library">Открыть справочник</button>`,
  content:'<section id="inventory-page" tabindex="-1" aria-label="Сохранённые предметы"><p role="status">Загружаем предметы…</p></section>',
 });
}
function concentrationQuestion(){
  const checks=state.concentrationChecks;
  const check=checks?.[0];
  if(!check||!state.concentration||check.spell!==state.concentration)return '';
  const enabled=SkazStorage.canResource?.()??SkazStorage.editable();
  const snapshot=esc(SkazStorage.snapshotKey());
  const title=page==='play'&&SkazPlay.summonActive()?'Концентрация героя':'Проверка концентрации';
  const answers=[['pass','Прошёл'],['fail','Провалил']].map(([answer,label])=>
    `<button data-concentration-answer="${answer}" data-check-id="${esc(check.id)}" data-snapshot="${snapshot}" ${enabled?'':'disabled'}>${label}</button>`
  ).join('');
  return `<div class="concentration-question" role="status" data-check-id="${esc(check.id)}">
    <button type="button" class="concentration-fold" aria-expanded="true" aria-label="Свернуть проверку концентрации" title="Свернуть проверку концентрации"><span>СЛ ${check.dc}</span></button>
    <div class="concentration-copy" tabindex="-1" role="group" aria-label="${title} · СЛ ${check.dc} · Урон ${check.damage}">
      <strong><span>${title}</span> <span class="concentration-difficulty">СЛ ${check.dc}</span></strong>
      <span>Урон ${check.damage} · осталось ${checks.length}</span>
    </div>
    <div class="concentration-answers">${answers}</div>
  </div>`;
}
// Moving between the quick panel and the floating host rebuilds the question.
let foldedConcentration=null;
function restoreConcentrationFold(host){
 if(!foldedConcentration)return;
 const button=host.querySelector('.concentration-fold');
 const question=button?.closest('.concentration-question');
 const keep=question&&question.dataset.checkId===foldedConcentration.id&&
  SkazStorage.contextKey()===foldedConcentration.context&&button.getClientRects().length>0;
 if(!keep)foldedConcentration=null;
 if(button&&Boolean(keep)!==question.hasAttribute('data-folded'))setConcentrationFold(button,Boolean(keep));
}
function syncCheckClearance(){
 if(page==='play'){
  // The summon has no resource dock. Leave room to scroll its last action
  // above the hero's floating check without moving the actor strip.
  const screen=$('.play-screen[data-play-summon-id]');
  if(!screen?.style)return;
  const panel=$('#workspace-concentration-check .concentration-question');
  if(panel)screen.style.setProperty('--summon-check-height',Math.ceil(panel.getBoundingClientRect().height)+'px');
  else screen.style.removeProperty('--summon-check-height');
  return;
 }
 if(page!=='hero')return;
 const toolbar=$('.hero-toolbar');
 if(!toolbar?.style)return;
 const panel=$('.concentration-question');
 const compact=panel?.querySelector('.concentration-fold')?.getClientRects().length;
 if(compact)toolbar.style.setProperty('--check-clearance',Math.ceil(panel.getBoundingClientRect().bottom+4)+'px');
 else toolbar.style.removeProperty('--check-clearance');
}
function revealBelowCheck(target){
 if(document.activeElement!==target||target.closest('.concentration-question,.hero-toolbar'))return;
 const panel=$('.concentration-question');
 if(!panel)return;
 const fold=panel.querySelector('.concentration-fold');
 const foldable=fold?.getClientRects().length;
 const bookSearch=target.form?.id==='personal-spell-search';
 if(bookSearch&&(getComputedStyle(panel).position!=='fixed'||(window.visualViewport?.scale??1)!==1))return;
 if(!foldable&&!bookSearch&&!target.closest('.play-screen[data-play-summon-id]'))return;
 const box=target.getBoundingClientRect(),question=panel.getBoundingClientRect();
 if(!foldable){
  const limit=question.top-6;
  if(box.right>question.left&&box.left<question.right&&box.bottom>limit&&
     limit-box.height>=workspaceVerticalBounds(window.visualViewport,target).top){
   window.scrollBy({top:Math.ceil(box.bottom-limit),behavior:'instant'});
  }
  return;
 }
 const top=question.bottom+4;
 if(box.right<=question.left||box.left>=question.right||box.bottom<=question.top||box.top>=top)return;
 const fits=top+box.height<=workspaceVerticalBounds(window.visualViewport,target).bottom;
 // At the start of the page the actor switcher cannot scroll down any further.
 if((!fits||box.top+window.scrollY<top)&&!panel.hasAttribute('data-folded')&&
    target.closest('.play-actor-tools, .play-screen[data-play-summon-id]')){
  setConcentrationFold(fold,true);
  syncCheckClearance();
  scheduleWorkspaceNotice();
  return revealBelowCheck(target);
 }
 if(fits)window.scrollBy({top:Math.floor(box.top-top),behavior:'instant'});
}
function setConcentrationFold(button,folded){
 const question=button.closest('.concentration-question');
 foldedConcentration=folded?{id:question.dataset.checkId,context:SkazStorage.contextKey()}:null;
 question.toggleAttribute('data-folded',folded);
 const label=folded?'Развернуть проверку концентрации · '+button.textContent:'Свернуть проверку концентрации';
 button.setAttribute('aria-expanded',String(!folded));
 button.setAttribute('aria-label',label);
 button.title=label;
}
function concentrationFocus(){
 const control=document.activeElement;
 const question=control?.closest?.('.concentration-question');
 if(!question)return null;
 const answer=control.dataset.concentrationAnswer;
 if(!answer&&control!==question.querySelector('.concentration-copy')&&control!==question.querySelector('.concentration-fold'))return null;
 return {control,answer,checkId:question.dataset.checkId};
}
function restoreConcentrationFocus(previous,host){
 if(!previous)return;
 const active=document.activeElement;
 if(active!==document.body&&(active!==previous.control||!active.disabled))return;
 const question=host.querySelector('.concentration-question');
 const sameAnswer=previous.answer&&question?.dataset.checkId===previous.checkId
  ?[...question.querySelectorAll('[data-concentration-answer]')]
    .find(button=>button.dataset.concentrationAnswer===previous.answer&&!button.disabled)
  :null;
 // Keep the draft in view when the last question closes. The section
 // shortcut is a keyboard target that doesn't reopen the soft keyboard.
 if(!question&&previous.section&&previous.section.edit===sheetEdit){
  const jump=document.getElementById('hero-jump-'+previous.section.id);
  if(jump){
   // Losing concentration also changes the height of the status strip.
   resumeSheetDraft(previous.section.draft);
   jump.focus({preventScroll:true});
   revealHeroSectionButton(jump);
   return;
  }
 }
 const target=sameAnswer||question?.querySelector('.concentration-copy')||$('#workspace-health:not(:disabled)')||$('#main');
 target?.focus({preventScroll:true});
 revealQuickControl(target);
 if(target?.id==='workspace-health')revealBelowFixedCrest(target);
}
function focusConcentrationCoveringHealth(host){
 const health=document.activeElement;
 if(health?.id!=='workspace-health')return;
 const question=host.querySelector('.concentration-question');
 const copy=question?.querySelector('.concentration-copy');
 if(!copy)return;
 const box=health.getBoundingClientRect();
 const hit=document.elementFromPoint((box.left+box.right)/2,(box.top+box.bottom)/2);
 if(!question.contains(hit))return;
 copy.focus({preventScroll:true});
 revealQuickControl(copy);
}
function answerConcentration(answer,id,snapshot){if(!['pass','fail'].includes(answer)||snapshot!==SkazStorage.snapshotKey()||state.concentrationChecks?.[0]?.id!==id)return toast('Проверка изменилась. Открой текущую игру');return resourceAction({kind:'health',operation:answer,checkId:id,temporaryBefore:state.tempHp||0,concentrationBefore:state.concentration},1,answer==='pass'?'Концентрация сохранена':'Концентрация провалена');}
function deathDialog(){const d=SkazHealth.deathState(state.hp,state.deathSaves),key=SkazStorage.snapshotKey();if(state.hp!==0)return;modal(`<h2>Спасброски от смерти</h2><p>${SkazPlayPresentation.healthStatusLabel(d.status)}</p><p>Успехи: ${d.successes}/3 · Провалы: ${d.failures}/3</p><div class="death-actions">${[['death-success','Успех (итог ≥10)'],['death-failure','Провал (итог <10)'],['death-1','Натуральная 1 · два провала'],['death-20','Натуральная 20 · 1 хит'],['death-stabilize','Стабилизировать']].map(([op,label])=>`<button data-death-operation="${op}" ${d.status!=='dying'?'disabled':''}>${label}</button>`).join('')}<button id="death-damage" ${d.status==='dead'?'disabled':''}>Урон при 0 хитов</button><button id="death-critical" ${d.status==='dead'?'disabled':''}>Критический урон при 0 хитов</button><button id="death-heal" ${d.status==='dead'?'disabled':''}>Лечение — очнуться</button></div><p>Бросок выполняется вручную. При 0 хитов урон означает провал, критический — два. Натуральная 20 восстанавливает 1 хит. Обычное лечение не воскрешает погибшего.</p>`,{revealFocusOnResize:true});
 $$('[data-death-operation]').forEach(b=>b.onclick=()=>{if(key!==SkazStorage.snapshotKey())return toast('Игра изменилась. Открой спасброски заново');const r={kind:'health',operation:b.dataset.deathOperation,temporaryBefore:state.tempHp||0,concentrationBefore:state.concentration,deathBefore:SkazHealth.deathState(state.hp,state.deathSaves)},p=SkazHealth.project(state.hp,state.maxHp,state.tempHp||0,r,1);const apply=()=>{if(resourceAction(r,1,b.textContent)){closeModal();}};if(p.deathSaves.status==='dead')confirmDeath(apply,key);else apply();});$('#death-damage').onclick=()=>hpDialog(false,false);$('#death-critical').onclick=()=>hpDialog(false,true);$('#death-heal').onclick=()=>hpDialog(true);}
function confirmDeath(apply,key){modal('<h2>Подтвердить гибель?</h2><p>Это действие приведёт к состоянию «Погиб». Можно отменить его после применения.</p><button id="confirm-death" class="primary">Подтвердить гибель</button><button id="cancel-death">Отказаться</button>',{revealFocusOnResize:true});let used=false;$('#confirm-death').onclick=()=>{if(used)return;if(key!==SkazStorage.snapshotKey())return toast('Игра изменилась. Проверь действие заново');used=true;apply();};$('#cancel-death').onclick=closeModal;}
function conditionChips(){
 if(typeof SkazConditions==='undefined')return '';
 const markers=SkazConditions.markers(state.conditions);
 return markers.length?'<div class="quick-conditions" role="group" aria-label="Отмеченные состояния">'+markers.map(({id,label})=>
  '<button data-edit-conditions="'+id+'" aria-label="Изменить состояние: '+esc(label)+'" '+(SkazStorage.editable()?'':'disabled')+'>'+esc(label)+'</button>').join('')+'</div>':'';
}
function editConditions(trigger=null){
 if(!canChange())return;const key=SkazStorage.snapshotKey(),value=SkazConditions.validate(state.conditions);
 modal('<form id="conditions-form"><h2>Состояния персонажа</h2><p>Ручные отметки. Их эффекты, включая завершение концентрации и последствия истощения, проверь по правилам: здесь они не применяются автоматически.</p><fieldset class="condition-options"><legend>Отмеченные состояния</legend>'+Object.entries(SkazConditions.labels).map(([id,name])=>'<label><input type="checkbox" name="condition" value="'+id+'" '+(value.active.includes(id)?'checked':'')+'>'+name+'</label>').join('')+'</fieldset><label for="condition-exhaustion">Истощение</label><select id="condition-exhaustion">'+Array.from({length:7},(_,n)=>'<option value="'+n+'" '+(value.exhaustion===n?'selected':'')+'>'+(n?n+' уровень':'Нет')+'</option>').join('')+'</select><p id="conditions-error" role="alert"></p><div class="dialog-actions"><button type="submit" class="primary">Сохранить состояния</button></div></form>',{focusReturn:trigger,revealFocusOnResize:true});
 $('#conditions-form').onsubmit=event=>{event.preventDefault();try{if(key!==SkazStorage.snapshotKey())throw Error('Игра изменилась. Открой состояния заново.');if(!canChange())return;const next=SkazConditions.validate({active:[...document.querySelectorAll('#conditions-form input:checked')].map(input=>input.value),exhaustion:Number($('#condition-exhaustion').value)});closeModal();if(JSON.stringify(value)===JSON.stringify(next))return;change('Состояния обновлены',()=>{state.conditions=next;log('Состояния',SkazConditions.names(next).join(', ')||'Отметки сняты');});}catch(error){$('#conditions-error').textContent=error.message;}};
}
let quickResourceView;
function getQuickResourceView(){
 const context=SkazStorage.contextKey();
 if(!quickResourceView||quickResourceView.context!==context)quickResourceView={context,collapsed:false,showExhausted:false};
 return quickResourceView;
}
function syncResourceTabStop(list){
 if(!list||list.hidden)return;
 // Exhausted rows remain usable in the compact layout. The desktop filter
 // can hide them all without removing the scroll region from the DOM.
 const filter=$('#quick-filter-exhausted');
 const filtered=list.dataset.showExhausted==='false'&&!list.querySelector('.resource-group:not([data-resource-exhausted])')&&filter?.getClientRects().length;
 const index=filtered?-1:0;
 if(list.tabIndex!==index)list.tabIndex=index;
 if(filtered&&document.activeElement===list){
  filter.focus({preventScroll:true});
  revealQuickControl(filter);
 }
}
function syncQuickResourceView(slot=$('#play-quick-slot')){
 const list=slot?.querySelector('#quick-resource-list');
 if(!list)return;
 // A character sheet can have no counters. Do not tab into an empty region.
 list.hidden=!list.querySelector('.resource-group');
 const {collapsed,showExhausted}=getQuickResourceView();
 slot.dataset.collapsed=String(collapsed);
 slot.toggleAttribute('data-concentration-pending',Boolean(slot.querySelector('.concentration-pending')));
 slot.closest('.play-resources')?.toggleAttribute('data-resources-collapsed',collapsed);
 $('#play-resource-toggle').setAttribute('aria-expanded',String(!collapsed));
 list.dataset.showExhausted=String(showExhausted);
 const filter=$('#quick-filter-exhausted');
 filter.setAttribute('aria-pressed',String(showExhausted));
 const count=$('#quick-filter-exhausted-count');
 const nextCount=String(list.querySelectorAll('[data-resource-exhausted]').length);
 if(count.textContent!==nextCount)count.textContent=nextCount;
 syncResourceTabStop(list);
}
const cartomancerWarningText={
 'feat-level':'Обычно черта доступна с 4-го общего уровня.',
 class:'Выбран класс вне подтверждённого листа.', spellcasting:'У персонажа нет умения «Использование заклинаний».',
 'unknown-spellcasting':'Умение «Использование заклинаний» пока не подтверждено.',
 'spell-list':'Заклинание вне проверенного списка выбранного класса.',
 'casting-time':'Обычно для карты выбирают заклинание со временем накладывания «1 действие».',
 cantrip:'Обычно для карты выбирают заклинание I круга или выше.', slots:'В расчёте нет ячейки этого круга.',
 'unknown-slots':'Круги ячеек пока не подтверждены.',
 'own-circle':'Круг заклинания выше собственного круга выбранного класса. Проверь правило с мастером.',
 unavailable:'Описание выбранного заклинания пока недоступно.',
};
const cartomancerWarnings=codes=>codes.map(code=>cartomancerWarningText[code]).join(' ');
function cartomancerPanel(){
 const row=SkazStorage.cartomancer?.();
 if(!row||(row.writable===false&&!row.card))return '';
 const {card}=row,writable=row.writable&&SkazStorage.can('character');
 const status=card?.status==='ready'?'Готова · бонусное действие':card?.status==='used'?'Использована':
  card?.status==='expired'?'Срок истёк':row.restId?'Можно подготовить карту':'Подготовка после длительного отдыха';
 const control=(action,label,id)=>`<button type="button" ${id?'id="'+id+'"':''} data-cartomancer="${action}">${label}</button>`;
 const actions=writable?[
  ...(card?.status==='ready'?[control('use','Применить карту','cartomancer-action'),control('expire','Срок истёк')]:[]),
  ...(row.canPrepare?[control('prepare',card?.status==='ready'?'Заменить заклинание':'Подготовить карту',
    card?.status==='ready'?'cartomancer-prepare':'cartomancer-action')]:[]),
  ...(card&&card.status!=='ready'?[control('undo',card.status==='used'?'Отменить применение':'Отменить истечение',
    row.canPrepare?null:'cartomancer-action')]:[]),
 ].join(''):'';
 return `<section id="quick-cartomancer" class="quick-cartomancer" aria-labelledby="cartomancer-title">
  <h3 id="cartomancer-title" tabindex="-1">Карта Картоманта</h3>
  ${card?.name?`<button type="button" class="feat-spell-reference" id="cartomancer-spell" data-cartomancer="read">${esc(card.name)}</button>`:''}
  <p class="small">${status}${card?.status==='ready'?' · срок 8 игровых часов':''}</p>
  ${card?.warnings.length?`<p class="small">${esc(cartomancerWarnings(card.warnings))}${card.agreedWithGm?' Согласовано с мастером.':''}</p>`:''}
  ${actions?`<div class="quick-cartomancer-actions">${actions}</div>`:''}</section>`;
}
function focusCartomancer(){
 ($('#cartomancer-action')??$('#cartomancer-title'))?.focus({preventScroll:true});
}
function editCartomancer(trigger,row){
 const key=SkazStorage.snapshotKey();
 SkazPlay.findSpell((entry,returnToSearch)=>{
  const initial=row.card?.classId??row.options.find(option=>option.owned)?.classId;
  const options=owned=>row.options.filter(option=>option.owned===owned).map(({classId,name})=>
   `<option value="${esc(classId)}" ${classId===initial?'selected':''}>${esc(name)}</option>`).join('');
  const replaceActive=row.card?.status==='ready'&&row.card.restId!==row.restId;
  modal(`<h2>${esc(entry.name.ru)}</h2><form id="cartomancer-form">
    <p>${SkazUI.spellIdentityMarkup(entry)}</p>
    <label for="cartomancer-class">Класс заклинания</label>
    <select name="classId" id="cartomancer-class">
     ${options(true)?`<optgroup label="Классы персонажа">${options(true)}</optgroup>`:''}
     ${options(false)?`<optgroup label="Другие классы">${options(false)}</optgroup>`:''}</select>
    <p id="cartomancer-warnings" role="status"></p>
    <label class="high-sorcery-agreement"><input type="checkbox" name="agreedWithGm"
     ${row.card?.spellId===entry.id&&row.card.agreedWithGm?'checked':''}> Согласовано с мастером</label>
    ${replaceActive?'<p>Подготовка новой карты заменит прежнюю, которая ещё доступна.</p>':''}
    <p>Применение карты отмечается отдельно. Бонусное действие и ячейку проверь по правилам стола.</p>
    <p role="alert"></p><div class="dialog-actions"><button type="button" id="cartomancer-back">К поиску</button>
    <button type="submit" class="primary">${replaceActive?'Заменить действующую карту':'Подготовить карту'}</button></div>
   </form>`,{focusReturn:trigger,onCancel:returnToSearch,revealFocusOnResize:true});
  const form=$('#cartomancer-form'),select=form.elements.namedItem('classId'),warnings=$('#cartomancer-warnings');
  let serial=0;
  async function updateWarnings(){
   const request=++serial;
   warnings.textContent='Проверяем список класса и ячейки…';
   try{
    const result=await SkazStorage.cartomancerPreview({classId:select.value,spellId:entry.id},key);
    if(request===serial&&form.isConnected)warnings.textContent=cartomancerWarnings(result);
   }catch{
    if(request===serial&&form.isConnected)warnings.textContent='Проверка временно недоступна.';
   }
  }
  select.addEventListener('change',()=>{
   form.elements.namedItem('agreedWithGm').checked=false;
   void updateWarnings();
  });
  $('#cartomancer-back').onclick=returnToSearch;
  bindFeatSpellSettings(form,async values=>{
   await SkazStorage.saveCartomancer({action:'prepare',restId:row.restId,classId:values.get('classId'),
    spellId:entry.id,agreedWithGm:values.has('agreedWithGm'),replaceActive},key);
   if(form.isConnected)closeModal();
   if(page==='play')focusCartomancer();
  });
  void updateWarnings();
 },trigger,{title:'Заклинание для карты Картоманта'});
}
async function updateCartomancer(trigger,row,action){
 if(!canChange(row.writable&&SkazStorage.can('character'))||!row.card)return;
 trigger.disabled=true;
 try{
  await SkazStorage.saveCartomancer({action,restId:row.card.restId},SkazStorage.snapshotKey());
  const labels={use:'Применение карты отмечено',expire:'Срок карты отмечен как истёкший',undo:'Карта снова готова'};
  if(page==='play')focusCartomancer();
  toast(labels[action]);
 }catch(error){
  trigger.disabled=false;
  toast(error.message);
 }
}
function quickDragonbornBreath(){
 const counter=SkazProfileRules.dragonbornBreathCounter(SkazStorage.sheet?.());
 if(!counter)return '';
 const fear=SkazStorage.classFeats?.().some(feat=>feat.catalogId===SkazProfileRules.dragonbornBreathRule.featId);
 const available=SkazStorage.canResource?.()??false;
 const action=(id,label)=>`<button id="${id}" type="button" data-snapshot="${esc(SkazStorage.snapshotKey())}" aria-describedby="quick-breath-balance" ${available?'':'disabled'}${counter.current?'':' aria-disabled="true"'}>${label}</button>`;
 return `<section id="quick-dragonborn-breath" class="quick-breath" aria-label="Оружие дыхания">
  <span id="quick-breath-balance" class="tracker-balance" aria-live="polite">Дыхание ${counter.current} / ${counter.max}</span>
  ${action('quick-breath-weapon','Выдох')}${fear?action('quick-dragon-fear','Драконий страх'):''}
 </section>`;
}
function quickPanel(){
 const history=SkazPlay.actorView().historyAvailable
  ?SkazPlayPresentation.historyButton('play-health-history'):'';
 const question=concentrationQuestion();
 const concentration=`<div class="quick-concentration-row ${question?'concentration-pending':''}">${state.concentration?`<span class="quick-concentration" title="Концентрация: ${esc(state.concentration)}"><span data-ui-icon="focus"></span> ${esc(state.concentration)}</span><button id="quick-end-concentration" data-concentration="${esc(state.concentration)}" data-snapshot="${esc(SkazStorage.snapshotKey())}" aria-label="Завершить концентрацию: ${esc(state.concentration)}" ${SkazStorage.editable()?'':'disabled'}>Снять</button>`:'<span class="quick-concentration">Без концентрации</span>'}${question}</div>`;
 return `${question?concentration:''}<div class="quick-resource-actions">
  <button type="button" id="quick-filter-exhausted" aria-label="Показывать исчерпанные ресурсы" aria-describedby="quick-filter-exhausted-count" aria-pressed="false" aria-controls="quick-resource-list">
   <span>Показать пустые</span><span aria-hidden="true">·</span><span id="quick-filter-exhausted-count">0</span>
  </button>
  <button type="button" id="rest" aria-label="Отдых" title="Отдых"><span data-ui-icon="rest" aria-hidden="true"></span><span class="quick-rest-label">Отдых</span></button>
 </div>
 <details class="quick-tools"><summary id="quick-tools-toggle" aria-label="Другие действия с ресурсами" title="Другие действия с ресурсами"><span data-ui-icon="more" aria-hidden="true"></span></summary>
  <div class="quick-tools-panel">${history}${question?'':concentration}${conditionChips()}
   <button type="button" id="edit-sheet-resources" ${SkazStorage.editable()?'':'disabled'}><span data-ui-icon="add" aria-hidden="true"></span> Ручные счётчики</button>
   <div class="quick-extras">
    <button id="quick-conditions" aria-label="Изменить состояния персонажа" ${SkazStorage.editable()?'':'disabled'}>Состояния</button>
    <button id="quick-note" aria-label="Быстрая личная заметка"><span data-ui-icon="note"></span> Заметка</button>
   </div>
  </div>
 </details>
 ${cartomancerPanel()}${quickDragonbornBreath()}<div id="quick-resource-list" class="quick-resources" tabindex="0" role="region" aria-label="Ресурсы: нажми заполненную — потратить, пустую — вернуть">${resourceControls()}</div>
 <div id="play-quick-item-charges"></div>`;
}
// A breakpoint can restore focus with preventScroll. Move only the menu, not the sheet.
function revealSidebarControl(nav,button){
 if(!button||!nav.clientHeight||nav.scrollHeight<=nav.clientHeight||!button.getClientRects().length)return;
 const top=nav.getBoundingClientRect().top+nav.clientTop;
 const bottom=top+nav.clientHeight;
 const item=button.getBoundingClientRect();
 if(item.top<top)nav.scrollTop+=Math.floor(item.top-top);
 else if(item.bottom>bottom)nav.scrollTop+=Math.ceil(item.bottom-bottom);
}
function revealNavigationButton(nav,button){
 if(nav.classList.contains('bottomnav'))SkazUI.revealInlineControl(nav,button);
 else revealSidebarControl(nav,button);
}
let pressedWorkspaceControl=null;
const keyboardDock=$('.bottomnav');
for(const nav of [$('.sidebar nav'),keyboardDock]){
 nav?.addEventListener('focusin',event=>{
  const button=event.target.closest('button');
  // The click reveals the selected tab. Do not pan between press and release.
  if(button===pressedWorkspaceControl)return;
  if(nav===keyboardDock)syncKeyboardDock();
  revealNavigationButton(nav,button);
 });
}
// Some keyboards shrink the visual viewport before the layout viewport.
// Leave the dock in place while typing. Raise it only for keyboard navigation.
function syncKeyboardDock(){
 const viewport=window.visualViewport;
 const active=document.activeElement;
 if(!keyboardDock||!viewport)return;
 const focused=keyboardDock.contains(active)&&(active.matches(':focus-visible')||keyboardDock.style.bottom);
 // Keep keyboard focus in view through the last few pixels of a keyboard transition.
 const inset=focused&&viewport.scale===1
  ?Math.ceil(window.innerHeight-viewport.height-viewport.offsetTop):0;
 if(inset>0&&viewport.height>=keyboardDock.offsetHeight)keyboardDock.style.bottom=inset+'px';
 else keyboardDock.style.removeProperty('bottom');
}
keyboardDock?.addEventListener('focusout',event=>{
 if(!keyboardDock.contains(event.relatedTarget))keyboardDock.style.removeProperty('bottom');
});
window.visualViewport?.addEventListener('scroll',syncKeyboardDock);
const quickPartKey=node=>node.id||node.classList[0];
const quickPartMarkup=new WeakMap();
function rememberQuickPart(part,markup=part.outerHTML){
 quickPartMarkup.set(part,markup);
 if(quickPartKey(part)==='quick-tools'){
  for(const control of part.querySelector('.quick-tools-panel').children){
   if(!quickPartMarkup.has(control))quickPartMarkup.set(control,control.outerHTML);
  }
 }
}
function paintQuickPanel(quick,markup){
 const template=document.createElement('template');
 template.innerHTML=markup;
 patchQuickParts(quick,template.content.children);
}
function patchQuickParts(quick,drafts){
 const incoming=[...drafts];
 const mounted=[...quick.children];
 const byKey=new Map(mounted.map(part=>[quickPartKey(part),part]));
 let position=quick.firstElementChild;
 for(const draft of incoming){
  const key=quickPartKey(draft),current=byKey.get(key);
  const expected=draft.outerHTML;
  const updated=current&&(key==='play-quick-item-charges'||quickPartMarkup.get(current)===expected||
   key==='quick-resource-actions'||key==='quick-resource-list'&&patchResourceTrackers(current,draft)||
   key==='quick-concentration-row'&&patchQuickConcentration(current,draft)||
   key==='quick-tools'&&patchQuickTools(current,draft)||
   key==='quick-dragonborn-breath'&&patchQuickBreath(current,draft)||
   key==='quick-extras'&&patchQuickExtras(current,draft))?current:draft;
  if(updated!==position)quick.insertBefore(updated,position);
  if(current&&updated!==current)current.remove();
  byKey.delete(key);
  rememberQuickPart(updated,expected);
  position=updated.nextElementSibling;
 }
 for(const part of byKey.values())part.remove();
}
function patchQuickTools(current,draft){
 const panel=current.querySelector('.quick-tools-panel');
 const nextPanel=draft.querySelector('.quick-tools-panel');
 patchQuickParts(panel,nextPanel.children);
 return true;
}
function patchQuickBreath(current,draft){
 const buttons=[...current.querySelectorAll('button')],next=[...draft.querySelectorAll('button')];
 if(buttons.length!==next.length||buttons.some((button,index)=>button.id!==next[index].id))return false;
 const balance=current.querySelector('#quick-breath-balance');
 const value=draft.querySelector('#quick-breath-balance').textContent;
 if(balance.textContent!==value)balance.textContent=value;
 buttons.forEach((button,index)=>SkazUI.patchButton(button,next[index]));
 return true;
}
function patchQuickExtras(current,draft){
 SkazUI.patchButton(current.querySelector('#quick-conditions'),draft.querySelector('#quick-conditions'));
 return true;
}
function patchQuickConcentration(current,draft){
 const end=current.querySelector('#quick-end-concentration'),nextEnd=draft.querySelector('#quick-end-concentration');
 if(!end||!nextEnd||end.dataset.concentration!==nextEnd.dataset.concentration||current.className!==draft.className)return false;
 if(!patchConcentrationQuestion(current,draft))return false;
 SkazUI.patchButton(end,nextEnd);
 return true;
}
function patchConcentrationQuestion(current,draft){
 const answers=[...current.querySelectorAll('[data-concentration-answer]')];
 const nextAnswers=[...draft.querySelectorAll('[data-concentration-answer]')];
 if(answers.length!==nextAnswers.length||answers.some(({dataset},index)=>{
  const next=nextAnswers[index].dataset;
  return dataset.concentrationAnswer!==next.concentrationAnswer||dataset.checkId!==next.checkId;
 }))return false;
 const copy=current.querySelector('.concentration-copy'),nextCopy=draft.querySelector('.concentration-copy');
 if(Boolean(copy)!==Boolean(nextCopy)||copy?.getAttribute('aria-label')!==nextCopy?.getAttribute('aria-label'))return false;
 if(copy&&!copy.isEqualNode(nextCopy))copy.replaceChildren(...nextCopy.childNodes);
 answers.forEach((button,index)=>SkazUI.patchButton(button,nextAnswers[index]));
 return true;
}
function patchResourceTrackers(current,draft){
 const groups=node=>[...node.querySelectorAll('.resource-group')];
 const actions=group=>[...group.querySelectorAll('.resource-dots button')];
 const oldGroups=groups(current),newGroups=groups(draft);
 const identity=button=>[button.dataset.resource||'',button.dataset.counterId||''].join(':');
 if(oldGroups.length!==newGroups.length||oldGroups.some((group,index)=>{
  if(group.dataset.resourceKey!==newGroups[index].dataset.resourceKey)return true;
  const buttons=actions(group),next=actions(newGroups[index]);
  return buttons.length!==next.length||buttons.some((button,i)=>identity(button)!==identity(next[i]));
 }))return false;
 for(const [index,group] of oldGroups.entries()){
  const incoming=newGroups[index];
  group.toggleAttribute('data-resource-exhausted',incoming.hasAttribute('data-resource-exhausted'));
  group.toggleAttribute('data-resource-pending',incoming.hasAttribute('data-resource-pending'));
  const balance=group.querySelector('.tracker-balance');
  const nextBalance=incoming.querySelector('.tracker-balance');
  if(balance&&nextBalance&&balance.innerHTML!==nextBalance.innerHTML)balance.innerHTML=nextBalance.innerHTML;
  const spellName=group.querySelector('.tracker-spell'),nextSpellName=incoming.querySelector('.tracker-spell');
  if(spellName&&nextSpellName){
   if(spellName.textContent!==nextSpellName.textContent)spellName.textContent=nextSpellName.textContent;
  }else if(spellName)spellName.remove();
  else if(nextSpellName)group.querySelector('.tracker-heading')?.after(nextSpellName);
  const nextActions=actions(incoming);
  for(const [i,button] of actions(group).entries()){
   const next=nextActions[i];
   SkazUI.patchButton(button,next);
  }
 }
 return true;
}
function quickConditionFocus(control){
 if(control?.id==='quick-conditions')return {actionId:control.id};
 if(control?.dataset?.editConditions)return {conditionId:control.dataset.editConditions};
 return null;
}
function quickResourceFocus(){
 const condition=quickConditionFocus(document.activeElement);
 if(condition)return page==='play'&&quickResourceView?.context===SkazStorage.contextKey()?condition:null;
 const button=document.activeElement?.closest?.('#quick-state .resource-dots :is(button, .tracker-empty)');
 if(!button){
  const action=document.activeElement?.closest?.('#quick-state :is(button[id], summary[id])');
  if(action?.id==='quick-end-concentration'){
   if(page!=='play'||quickResourceView?.context!==SkazStorage.contextKey())return null;
   return {actionId:action.id,endInTools:Boolean(action.closest('.quick-tools'))};
  }
  return action?{actionId:action.id}:null;
 }
 return trackerPosition(button);
}
function trackerPosition(button){
 if(!button)return null;
 if(button.matches?.('.tracker-empty')){
  const id=button.closest('[data-resource-key]')?.dataset.resourceKey;
  return id?{empty:true,id}:null;
 }
 const field=button.dataset.counterId?'counterId':'resource';
 const id=button.dataset[field];
 if(!id)return null;
 const index=[...button.parentElement.querySelectorAll('button')].indexOf(button);
 return {field,id,index};
}
function resourceGroupByKey(quick,id){
  return [...quick.querySelectorAll('[data-resource-key]')].find(node=>node.dataset.resourceKey===id);
}
function quickResourceTarget(quick,position){
 if(!position||!quick||quick.hidden)return;
 if(position.conditionId){
  const marker=[...quick.querySelectorAll('[data-edit-conditions]')]
   .find(button=>button.dataset.editConditions===position.conditionId&&!button.disabled);
  if(marker)return marker;
 }
 const actionId=position.conditionId?'quick-conditions':position.actionId;
 if(actionId){
  const action=document.getElementById(actionId);
  if(action&&quick.contains(action)&&!action.disabled)return action;
  if(actionId==='edit-sheet-resources')return quick.querySelector('#quick-tools-toggle');
  if(actionId==='quick-end-concentration'){
   const fallback=position.endInTools?quick.querySelector('#quick-tools-toggle'):$('#workspace-health:not(:disabled)');
   return fallback||$('#main');
  }
  return;
 }
 if(position.empty){
  const group=resourceGroupByKey(quick,position.id);
  return group?.querySelector('.resource-dots button:not(:disabled), .tracker-empty');
 }
 const {field,id,index}=position;
 const buttons=[...quick.querySelectorAll('.resource-dots button')].filter(button=>button.dataset[field]===id);
 const replacement=buttons[index];
 const enabled=replacement&&!replacement.disabled?replacement:buttons.find(button=>!button.disabled);
 if(enabled)return enabled;
 if(SkazStorage.resourceConflictInContext?.())return $('#session-menu-trigger');
 if(!buttons.length){
  // Spending a manual 1/0 removes both buttons until undo restores the extra use.
  const group=resourceGroupByKey(quick,id);
  const empty=group?.querySelector('.tracker-empty');
  if(empty||quick.id==='magic-slot-balances')return empty;
 }
 return quick.querySelector('.quick-resources');
}
// preventScroll does not suppress our own synchronous focusin handler.
let preservingMagicScroll=null;
function focusTracker(target,preserveScroll){
 if(!target)return;
 if(!preserveScroll)return target.focus({preventScroll:true});
 preservingMagicScroll=target;
 try{target.focus({preventScroll:true});}finally{preservingMagicScroll=null;}
}
function restoreQuickResourceFocus(quick,position,preserveScroll=false){
 const active=document.activeElement;
 if(active===document.body||active?.disabled&&quick?.contains(active)){
  const target=quickResourceTarget(quick,position);
  const condition=quickConditionFocus(target);
  const ending=position?.actionId==='quick-end-concentration';
  const editor=target?.id==='edit-sheet-resources';
  const restoreMenu=condition||editor||(ending&&target?.id==='quick-end-concentration');
  const menu=restoreMenu&&target?.closest('.quick-tools');
  if(menu)menu.open=true;
  focusTracker(target,preserveScroll);
  if(condition||ending||position?.actionId==='edit-sheet-resources')revealQuickControl(target);
  if(ending&&target?.id==='workspace-health')revealBelowFixedCrest(target);
 }
}
function preparationFocusTarget(destination){
 if(destination==='inventory')return $('#inventory-add-item:enabled')||$('#inventory-catalog');
 return $$('#main .workspace-actions button:not(:disabled)').find(button=>button.getClientRects().length);
}
function focusPrivateRouteHeading(){
 const heading=$('#main h1')||$('#main');
 if(!heading)return null;
 heading.setAttribute('data-private-route-focus','');
 heading.tabIndex=-1;
 heading.focus({preventScroll:true});
 return heading;
}
function render(change,{resourceSettled=false,resourceQueueChanged=false,removedItemId,acknowledgedResources,levelFrom}={}){
 if(levelFrom&&sheetEdit){
  biographyForScope();
  if(canEditBlocks())applyLevelToSheetDraft(sheetEdit,levelFrom,SkazStorage.stats());
 }
 // A sheet retry can finish on any tab. A newer toast owns its own dismissal.
 if(dismissBiographyConflict&&canEditBlocks()){
  dismissBiographyConflict();
  dismissBiographyConflict=null;
 }
 if(acknowledgedResources?.size)confirmResourceNotice(acknowledgedResources);
 const main=$('#main'), quick=$('#quick-state'), home=$('#quick-state-home');
 const workspaceSummary=$('.workspace-summary');
 if(!main||!quick||!home)return;
 const enteringCharacterTabs=shortCharacterLandscape?.matches&&(page==='hero'||page==='spells')&&!main.querySelector('.profile-sections');
 rememberTabSearch(main);
 SkazSpellbook.captureFilters(main);
 SkazPlay.captureSpellScopeScroll(main);
 const sectionNav=mountedPreparation?.page===page&&mountedPreparation.context===SkazStorage.contextKey()
  ?main.querySelector('.hero-toolbar .profile-sections'):null;
 const sectionFocus=sectionNav?.contains(document.activeElement)?document.activeElement:null;
 const sectionScroll=sectionNav?.scrollLeft;
 const sectionTarget=sectionNav&&document.activeElement?.matches?.(heroSectionTarget)?document.activeElement:null;
 const targetTop=visibleSectionTop(sectionTarget);
 const openComparisons=new Map();
 if(sectionNav&&biographyDrafts.size){
  for(const details of main.querySelectorAll('details[data-comparison-field][open]')){
   const id=details.dataset.comparisonField;
   openComparisons.set(id,biographyDrafts.get(id));
  }
 }
 const biographyField=page==='hero'&&document.activeElement?.matches?.('textarea[id^=hero-bio-input-]')?document.activeElement:null;
 const previousEdit=sectionNav&&page==='hero'?mountedPreparation.edit:null;
 const activeEditor=biographyField||(sectionNav&&document.activeElement?.matches?.('input[data-sheet-number]')?document.activeElement:null);
 // A retained numeric field may move when Chromium reanchors after a receipt.
 const numberTop=activeEditor&&!biographyField?activeEditor.getBoundingClientRect().top:null;
 // A pending save can also remount a different editor while the player types.
 const readingAnchor=(change==='refresh'||biographyField)&&sectionNav&&!sectionTarget&&page==='hero'
  ?visibleBiographyAnchor(main,biographyField):null;
 if(biographyDrafts.size){
  biographyForScope();
  if(mountedPreparation?.page==='hero')biographyDrafts.forEach(rememberBiographyPosition);
 }
 const privateRouteFocus=document.body.dataset.page===page
  ?document.activeElement?.closest?.('#main [data-private-route-focus]'):null;
 const actorActionSelector='#workspace-health, #workspace-wallet';
 const actionFocus=mountedPreparation?.page===page&&mountedPreparation.context===SkazStorage.contextKey()
  ?document.activeElement?.closest?.('#main .workspace-actions button[id]')||
   document.activeElement?.closest?.('#main button[data-section-focus-return]')||
   document.activeElement?.closest?.(actorActionSelector)
  :null;
 // A new balance can add a line to the status strip after the dialog closes.
 const keepHeaderVisible=actionFocus?.matches?.(headerControlSelector)&&workspaceControlVisible(actionFocus,{fully:true});
 if(page==='play') SkazPlay.captureFocus();
 const updateResources=change==='resources'&&SkazStorage.readyToDisplay?.()!==false;
 const checkContext=page==='play'?quickResourceView?.context:mountedPreparation?.context;
 const sameCheckScope=document.body.dataset.page===page&&checkContext===SkazStorage.contextKey();
 // A replay can replace the full screen. Never transfer a draft to another game.
 const resumeSearch=!sameCheckScope?null:page==='library'?SkazCatalog.captureSearchFocus?.():
  page==='quests'?SkazUI.captureSearchForm('personal-quest-search',{manual:true}):null;
 const checkFocus=updateResources||sameCheckScope?concentrationFocus():null;
 if(checkFocus?.answer&&sectionNav&&sheetEdit&&page==='hero'){
  const draft=rememberSheetDraft();
  if(draft)checkFocus.section={edit:sheetEdit,draft,id:draft.number?'stats':draft.id};
 }
 const healthMayBeCovered=document.activeElement?.id==='workspace-health'&&!$('.concentration-question');
 const updatePlayResources=updateResources&&page==='play';
 const updatePreparedResources=updateResources&&location.protocol!=='file:'&&Object.hasOwn(preparationResourceUpdates,page);
 const retainQuickPanel=updatePlayResources;
 let retainedPreparation=false;
 const capturedResourceFocus=quickResourceFocus();
 const visibleTracker=updatePlayResources&&(capturedResourceFocus?.field||capturedResourceFocus?.empty)&&
  visibleSectionTop(document.activeElement)!==null?document.activeElement:null;
 const conditionFocus=capturedResourceFocus?.conditionId||capturedResourceFocus?.actionId==='quick-conditions';
 const concentrationEndFocus=capturedResourceFocus?.actionId==='quick-end-concentration';
 const counterEditorFocus=capturedResourceFocus?.actionId==='edit-sheet-resources';
 const resourceFocus=updateResources||conditionFocus||concentrationEndFocus||counterEditorFocus?capturedResourceFocus:null;
 const resourceViewport=quick.querySelector('.quick-resources')||quick;
 const resourceScroll=updateResources?{top:resourceViewport.scrollTop,left:resourceViewport.scrollLeft}:null;
 if(!retainQuickPanel&&quick.parentElement!==home) home.append(quick);
 quick.hidden=page!=='play'||SkazPlay.summonActive();
 document.body.dataset.page=page;
 const workspacePage=['play','hero','inventory','library','campaign'].includes(page)||
  (location.protocol!=='file:'&&['spells','journal','quests','map'].includes(page));
 document.body.dataset.workspaceShell=workspacePage?'shared':'';
 document.body.dataset.examples=SkazStorage.showExamples?.()?'show':'hide';
 document.body.dataset.theme=state.theme;
 SkazStorage.paint();
 const hasCampaign=SkazStorage.campaignPeopleAvailable?.()===true;
 $$('[data-campaign-entry]').forEach(button=>{button.hidden=!hasCampaign;});
 $$('[data-campaign-map]').forEach(button=>{button.hidden=hasCampaign;});
 const playMode=page==='campaign' ? (campaignReturn?.page==='play' || SkazPlay.mode()==='play') : page==='play';
 $$('[data-play-mode]').forEach(button=>button.setAttribute('aria-pressed',String((playMode?'play':'prepare')===button.dataset.playMode)));
 const ready=SkazStorage.readyToDisplay?.()!==false;
 const concentrationHost=$('#workspace-concentration-check');
 const floatingCheck=ready&&quick.hidden?concentrationQuestion():'';
 if(concentrationHost.innerHTML!==floatingCheck){
  // The expanded state belongs to this check, not the incoming server snapshot.
  if(floatingCheck&&concentrationHost.firstElementChild&&(sameCheckScope||updateResources)){
   const template=document.createElement('template');
   template.innerHTML=floatingCheck;
   if(!patchConcentrationQuestion(concentrationHost,template.content))concentrationHost.replaceChildren(template.content);
  }else concentrationHost.innerHTML=floatingCheck;
 }
 workspaceSummary.hidden=!ready;
 if(!ready){
  foldedConcentration=null;
  if(page==='campaign')SkazCampaign.unmount();
  quick.innerHTML='';
  main.innerHTML='<div class="panel workspace-loading" role="status"><h1>Открываем твою игру</h1><p>Загружаем сохранённый лист и проверяем доступ.</p></div>';
  return;
 }
 const sessionTitle=SkazStorage.sessionTitle(),sessionDate=SkazStorage.sessionDate();
 const workspaceSession=workspacePage?SkazStorage.currentSession?.():undefined;
 const {session:sessionName}=SkazPlayPresentation.sessionDetails(workspaceSession,sessionTitle);
 const sessionCardTitle=$('#workspace-session-name');
 sessionCardTitle.textContent=workspaceSession?.name||sessionName;
 sessionCardTitle.title=sessionCardTitle.textContent;
 const workspaceDate=$('#workspace-session-date');
 workspaceDate.textContent=sessionDate;
 workspaceDate.dateTime=sessionDate;
 workspaceDate.hidden=!sessionDate;
 const quickMarkup=quick.hidden?'':quickPanel();
 if(retainQuickPanel&&quick.firstElementChild)paintQuickPanel(quick,quickMarkup);
 else {
  quick.innerHTML=quickMarkup;
  for(const part of quick.children||[])rememberQuickPart(part);
 }
 if(page==='campaign'){
  const entry=campaignEntry;
  campaignEntry=null;
  const focused=document.activeElement;
  const returnLabel=campaignReturnTarget().page==='play'?'Вернуться в игру':'Назад';
  SkazCampaign.mount(main,entry&&{section:entry.section,fromHistory:entry.fromHistory,focus:focused===entry.trigger||focused===document.body},returnLabel,change==='refresh');
 }else if(page==='play'){
  if(!updatePlayResources||!SkazPlay.updateResources(main,resourceSettled,removedItemId)){
   if(quick.parentElement!==home) home.append(quick);
   main.innerHTML=SkazPlay.view(updatePlayResources);
   SkazPlay.restoreSpellScopeScroll(main);
  }
 }else{
  retainedPreparation=updatePreparedResources&&updatePreparationResources(main,resourceSettled,resourceQueueChanged);
  if(!retainedPreparation){
   if(quick.parentElement!==home) home.append(quick);
   const markup=({hero,spells:spellsPage,journal,quests,map:mapPage,library,inventory:inventoryPage}[page]||hero)();
   const sameEdit=sheetEdit&&sheetEdit===previousEdit;
   if(!(sameEdit||!sheetEdit&&activeEditor)||!sameCheckScope||!sectionNav||!SkazStorage.can('character')||
      !refreshAroundBiography(main,activeEditor,markup))main.innerHTML=markup;
   if(page==='spells'){
    SkazSpellbook.restoreFilters(main);
    syncSlotHint(main.querySelector('#magic-slot-balances'));
   }
   restoreTabSearch(main);
   if(page==='library')SkazCatalog.rememberResults?.(main.querySelector('#catalog-results'));
  }
 }
 if(page==='hero'){
  if(!retainedPreparation){
   biographyDrafts.forEach(restoreBiographyPosition);
   if(sheetEdit){
    syncSheetDraftMark();
    if(sheetEdit.noticeOnReturn&&canEditBlocks()){
     const edit=sheetEdit;
     requestAnimationFrame(()=>{
      if(page==='hero'&&sheetEdit===edit&&edit.noticeOnReturn&&canEditBlocks())showSheetDraftNotice(edit);
     });
    }
   }
   syncHeroKeyboardSpace();
   // A new server value hides the comparison. Never expand a different draft.
   for(const [id,draft] of openComparisons){
    if(draft&&biographyDrafts.get(id)===draft&&draft.conflict===(SkazStorage.biography?.()?.[id]??'')){
     const details=document.getElementById('hero-replace-'+id)?.closest('details');
     if(details)details.open=true;
    }
   }
  }
  const health=main.querySelector('#hero-hp-value'), value=state.hp+'/'+state.maxHp;
  if(health&&health.textContent!==value)health.textContent=value;
  if(biographyField&&!biographyField.isConnected&&mountedPreparation?.context===SkazStorage.contextKey()){
   const field=document.getElementById(biographyField.id);
   const draft=biographyDrafts.get(biographyField.id.slice('hero-bio-input-'.length));
   if(draft&&field?.value===draft.value)focusBiographyField(field,draft.cursor);
  }
 }
 syncPlayReadingOrder();
 const resourceSlot=$('#play-quick-slot');
 if(resourceSlot&&quick.parentElement!==resourceSlot)resourceSlot.append(quick);
 syncQuickResourceView(resourceSlot);
 if(resourceScroll){
  const viewport=quick.querySelector('.quick-resources')||quick;
  viewport.scrollTop=resourceScroll.top;
  viewport.scrollLeft=resourceScroll.left;
 }
 syncWorkspaceNavigation();
 $$('[data-theme-choice]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.themeChoice===state.theme)));
 const pendingCount=location.protocol==='file:'?pending().length:SkazEvents.pendingCount();
 SkazEvents.syncJournalBadge(pendingCount);
 SkazStorage.decorate?.();
 if(sectionNav&&!sectionNav.isConnected){
  const replacement=main.querySelector('.hero-toolbar .profile-sections');
  if(replacement){
   replacement.scrollLeft=sectionScroll;
   if(sectionFocus&&document.activeElement===document.body)document.getElementById(sectionFocus.id)?.focus({preventScroll:true});
  }
 }
 if(numberTop!=null&&activeEditor===document.activeElement)restoreSectionTop(activeEditor,numberTop);
 else if(readingAnchor){
  const block=document.getElementById(readingAnchor.id);
  if(block)restoreBiographyAnchor(block,readingAnchor);
 }
 if(sectionTarget&&!sectionTarget.isConnected&&document.activeElement===document.body){
  const comparisonId=sectionTarget.closest?.('details[data-comparison-field]')?.dataset.comparisonField;
  const current=document.getElementById(sectionTarget.id)||
   (comparisonId&&document.getElementById('hero-bio-save-'+comparisonId));
  if(current&&!current.disabled&&main.contains(current)){
   current.focus({preventScroll:true});
   // A new warning can change the height above the selected section.
   restoreSectionTop(current,targetTop);
   rememberHeroFocusView();
  }
 }
 if(privateRouteFocus&&!privateRouteFocus.isConnected&&document.activeElement===document.body)focusPrivateRouteHeading();
 if(actionFocus&&!actionFocus.isConnected&&document.activeElement===document.body){
  const action=document.getElementById(actionFocus.dataset?.sectionFocusReturn||actionFocus.id);
  if((action?.closest('#main .workspace-actions')||action?.matches?.(actorActionSelector))&&!action.disabled){
   action.focus({preventScroll:true});
  }
 }
 restoreQuickResourceFocus(quick,resourceFocus);
 resumeSearch?.();
 if(visibleTracker&&!visibleTracker.isConnected&&document.activeElement?.closest?.('#quick-resource-list .resource-dots')){
  revealWorkspaceResource(document.activeElement);
 }
 if(page==='play') SkazPlay.restoreFocus();
 const activeConcentrationHost=quick.hidden?concentrationHost:quick;
 restoreConcentrationFold(activeConcentrationHost);
 syncCheckClearance();
 restoreConcentrationFocus(checkFocus,activeConcentrationHost);
 if(healthMayBeCovered)focusConcentrationCoveringHealth(activeConcentrationHost);
 if(page==='inventory'&&!retainedPreparation) void SkazStorage.inventory({preserveDialog:true});
 if(keepHeaderVisible&&document.activeElement?.id===actionFocus.id&&!workspaceControlVisible(document.activeElement,{fully:true})){
  revealReadingFocus(document.activeElement);
 }
 if(enteringCharacterTabs)revealCharacterTabsAtTop();
 document.body.dataset.concentrationQuestion=String(Boolean($('.concentration-question')));
 scheduleWorkspaceNotice();
}
// Keep the player's keyboard target visible through a resize or late switch.
function navigationTarget(nav,selected){
 const focused=document.activeElement;
 if(nav.contains?.(focused)){
  const button=focused.closest('button');
  if(button)return button;
 }
 return selected || nav.querySelector('[aria-current="page"]');
}
let navigationContext;
let workspaceResizeFocus=null;
function syncWorkspaceNavigation(){
 // A confirmed switch can keep the same route. Otherwise respect a manual swipe.
 const context=SkazStorage.contextKey();
 const switched=navigationContext!==context;
 navigationContext=context;
 const section=page==='campaign'?SkazCampaign.currentSection():null;
 rememberCampaignSection(section);
 const peopleShortcut=section==='people'
  ?$('.sidebar nav [data-campaign-people-shortcut]'):null;
 const peopleNav=peopleShortcut?.closest('nav');
 const selectedPeople=Boolean(peopleShortcut&&!peopleShortcut.hidden&&peopleShortcut.getClientRects().length);
 const nestedMap=page==='map'&&SkazStorage.campaignPeopleAvailable?.()===true;
 $$('[data-page], [data-campaign-people-shortcut]').forEach(button=>{
  const nav=button.closest('nav');
  const compact=nav?.classList.contains('bottomnav');
  const target=compact&&nestedMap?'campaign':page;
  const sidebarPeople=selectedPeople&&nav===peopleNav;
  const selected=button===peopleShortcut?selectedPeople:
   !button.hidden&&button.dataset.page===target&&!(sidebarPeople&&target==='campaign');
  button.classList.toggle('active',selected);
  const current=selected?'page':'false';
  if(!nav)return;
  const changed=button.getAttribute('aria-current')!==current;
  if(changed)button.setAttribute('aria-current',current);
  if(!selected||(!changed&&!switched))return;
  const targetButton=changed?button:navigationTarget(nav,button);
  revealNavigationButton(nav,targetButton);
 });
 // A live navigation button is shared across heroes. Refresh its guard
 // in place so a compact Campaign button still remembers Map or People.
 const active=document.activeElement;
 if(switched&&workspaceResizeFocus&&workspaceResizeFocus.target===active&&workspaceResizeFocus.route===routeVersion
  &&active.matches(workspaceNavButtons)&&active.getClientRects().length){
  workspaceResizeFocus.context=context;
  workspaceResizeFocus.current=active.getAttribute('aria-current')==='page';
 }
}
let displayedWorkspaceEntry=null,seenWorkspaceEntry=null,seenWorkspaceHistoryLength=0;
// Keep only the subsection in this tab, never a search, person, or draft.
// Normal navigation replaces the current entry. A replaced entry must forget
// its old subsection, even when the new route later opens Campaign again.
const campaignSectionsByEntry=new Map();
let campaignHistoryScope;
function workspaceMemoryScope(){
 return JSON.stringify([SkazStorage.contextKey(),typeof SkazAccount==='undefined'?null:SkazAccount.userId]);
}
function campaignHistoryKey(entry){
 const scope=workspaceMemoryScope();
 if(campaignHistoryScope!==scope){
  campaignSectionsByEntry.clear();
  campaignHistoryScope=scope;
 }
 return JSON.stringify([entry.sequence,entry.index]);
}
function rememberCampaignSection(section){
 if(!displayedWorkspaceEntry)return;
 const key=campaignHistoryKey(displayedWorkspaceEntry);
 campaignSectionsByEntry.delete(key);
 if(!section||section==='overview')return;
 campaignSectionsByEntry.set(key,section);
 // Discard entries that aged out of browser history or were replaced by a branch.
 while(campaignSectionsByEntry.size>history.length)campaignSectionsByEntry.delete(campaignSectionsByEntry.keys().next().value);
}
function observeWorkspaceHistory(){
 const saved=history.state?.skazWorkspaceEntry;
 const length=history.length;
 let entry=saved;
 if(typeof entry?.sequence!=='string'||!Number.isSafeInteger(entry.index)){
  // Old entries can be unmarked. Only a growing history proves a native fragment was appended.
  entry=seenWorkspaceEntry&&length===seenWorkspaceHistoryLength+1
   ?{...seenWorkspaceEntry,index:seenWorkspaceEntry.index+1}
   :{sequence:Math.random().toString(36).slice(2),index:0};
  history.replaceState({...history.state,skazWorkspaceEntry:entry},'');
 }
 seenWorkspaceHistoryLength=length;
 return entry;
}
function pushWorkspaceHistory(hash){
 const current=observeWorkspaceHistory();
 const next={...current,index:current.index+1};
 history.pushState({...history.state,skazWorkspaceEntry:next},'',hash);
 seenWorkspaceHistoryLength=history.length;
 seenWorkspaceEntry=next;
 return next;
}
function sameWorkspaceEntry(a,b){
 return a?.sequence===b?.sequence&&a?.index===b?.index;
}
function restoreWorkspaceHistory(){
 const current=observeWorkspaceHistory();
 if(location.hash==='#'+page&&sameWorkspaceEntry(displayedWorkspaceEntry,current))return;
 if(displayedWorkspaceEntry?.sequence===current.sequence){
  const offset=displayedWorkspaceEntry.index-current.index;
  if(offset){
   history.go(offset);
   return;
  }
 }
 // If the old position is unknown, keep the destination and append the open screen.
 displayedWorkspaceEntry=pushWorkspaceHistory('#'+page);
}
let castingOrigin=null;
function revealBookOnBack(nav,origin){
 if(!origin||origin.scope!==workspaceMemoryScope()||!sameWorkspaceEntry(origin.entry,displayedWorkspaceEntry))return;
 if(origin.width===window.innerWidth&&origin.height===window.innerHeight)return;
 const link=$('.book-cast-link'),route=routeVersion;
 // Let the browser restore the old pixel offset first. Keep keyboard focus on the tab.
 requestAnimationFrame(()=>{
  if(!link?.isConnected||route!==routeVersion||document.activeElement!==nav||
     origin.scope!==workspaceMemoryScope()||$('#dialog')?.open)return;
  const {top,bottom}=workspaceVerticalBounds(window.visualViewport,link);
  const bounds=link.getBoundingClientRect();
  if(bounds.height>bottom-top)return;
  if(bounds.top<top||bounds.bottom>bottom){
   window.scrollBy({top:Math.round((bounds.top+bounds.bottom-top-bottom)/2),behavior:'instant'});
  }
  revealBelowFixedCrest(link);
 });
}
function followWorkspaceHash({focusDestination=null,type}={}){
 const previous=seenWorkspaceEntry;
 seenWorkspaceEntry=observeWorkspaceHistory();
 const destination=location.hash.slice(1);
 // The history menu can skip directly between two different #campaign entries.
 const revisit=destination==='campaign'&&page==='campaign'&&!sameWorkspaceEntry(displayedWorkspaceEntry,seenWorkspaceEntry);
 if(destination===page&&!revisit){
  displayedWorkspaceEntry=seenWorkspaceEntry;
  SkazPrivateExit.cancelNavigation();
  return;
 }
 if(page==='campaign'&&$('#dialog[open] #campaign-editor-title')){
  // popstate and hashchange can both arrive before history.go finishes.
  if(type==='hashchange'&&sameWorkspaceEntry(previous,seenWorkspaceEntry))return;
  if(!SkazCampaign.allowClose({restoreFocus:false})){
   restoreWorkspaceHistory();
   return;
  }
  $('#dialog').close();
 }
 const section=destination==='campaign'
  ?campaignSectionsByEntry.get(campaignHistoryKey(seenWorkspaceEntry))??(revisit?'overview':null):null;
 const origin=page==='play'&&destination==='spells'?castingOrigin:null;
 const reached=go(destination,section,{restoreHistory:restoreWorkspaceHistory,focusDestination});
 // The browser restores scroll after popstate. A heading may end up offscreen,
 // but the active navigation button stays visible without moving the document.
 if(type==='popstate'&&!focusDestination&&reached===page&&!$('#dialog')?.open){
  const target=$$(workspaceNavButtons+'[aria-current="page"]').find(button=>button.getClientRects().length);
  target?.focus({preventScroll:true});
  if(origin&&target)revealBookOnBack(target,origin);
  // A restored People entry may start on a narrow sidebar. Its Campaign
  // button stays mounted when the separate People shortcut becomes visible.
  if(section==='people'&&target?.dataset.page==='campaign'&&workspaceResizeFocus?.target===target){
   workspaceResizeFocus.shortcut=$('.sidebar nav [data-campaign-people-shortcut]');
  }
 }
}
function go(p, campaignSection=null, {scrollTop=0,returnToSummons=null,focusDestination=null,restoreHistory=null}={}){
 if(!['hero','spells','journal','quests','map','library','inventory','play','campaign'].includes(p) ||
    p==='campaign'&&!SkazStorage.campaignPeopleAvailable?.())p='hero';
 const dialog=page!==p?document.getElementById('dialog'):null;
 const closesDialog=dialog?.open&&dialog.querySelector('[data-close-on-route-change]');
 if(closesDialog){
  const resume=restoreHistory
   ?()=>followWorkspaceHash({focusDestination:'private-route'})
   :()=>go(p,campaignSection,{scrollTop,returnToSummons,focusDestination:focusDestination??'private-route'});
  if(SkazPrivateExit.confirmNavigation(dialog,resume,restoreHistory))return;
 }
 const entersCampaign=p==='campaign'&&page!=='campaign';
 const returnsToCharacterTop=scrollTop===0&&page===p&&(p==='hero'||p==='spells');
 const resourceScroll=entersCampaign?SkazPlay.captureResourceScroll():null;
 if(entersCampaign){
  const focus=document.activeElement;
  const target=focus?.closest?.('[data-campaign-entry]') ? focus : null;
  if(page==='play')SkazPlay.captureFocus();
  campaignReturn={page,context:SkazStorage.contextKey(),scroll:window.scrollY,resourceScroll,target,focusId:focus?.id,
   sheet:page==='hero'?captureSheetReturn():null};
 }else if(page==='campaign' && p!=='campaign') SkazCampaign.unmount({keepSearch:!restoreHistory});
 if(p!=='library')summonCatalogReturn=null;
 else if(returnToSummons)summonCatalogReturn={context:SkazStorage.contextKey(),resume:returnToSummons};
 if(page!==p){
  routeVersion++;
  sheetDraftReturn=null;
  castingOrigin=null;
  if(closesDialog)closeModal();
 }
 page=p;
 campaignEntry=p==='campaign'&&campaignSection?{section:campaignSection,trigger:document.activeElement,fromHistory:Boolean(restoreHistory)}:null;
 if(p!=='campaign')SkazPlay.remember(p);
 displayedWorkspaceEntry=seenWorkspaceEntry=observeWorkspaceHistory();
 history.replaceState(history.state,'','#'+p);
 render();
 window.scrollTo({top:scrollTop,behavior:'instant'});
 if(returnsToCharacterTop)revealCharacterTabsAtTop();
 if(focusDestination){
  const routeHeading=focusDestination==='private-route'||focusDestination==='heading';
  const target=routeHeading?focusPrivateRouteHeading():focusDestination==='inventory-wallet'?document.getElementById('inventory-wallet'):focusDestination==='preparation'
   ? preparationFocusTarget(p)
   : castingEntryTarget();
  if(!routeHeading)(target||$('#main')).focus({preventScroll:true});
  if(target){
   if(target.id==='play-content'||target.id==='play-actions-title')revealCastingEntry(target);
   else{
    revealAboveWorkspaceDock(target);
    revealBelowFixedCrest(target);
   }
  }
 }
 if(p==='campaign'&&!campaignSection)document.getElementById('campaign-title')?.focus({preventScroll:true});
 // A stale link can resolve to the hero sheet. A cancelled navigation returns nothing.
 return p;
}
// The sheet is unmounted in Campaign. Keep an offset into the visible text,
// never a second copy of the biography or a live Range into the old sheet.
const restoredPassages=new WeakMap();
function capturePassage(block){
 const text=block.querySelector('.hero-biography-value');
 if(!text?.firstChild)return null;
 const rect=text.getBoundingClientRect();
 const top=$('#main .hero-toolbar').getBoundingClientRect().bottom;
 const x=rect.left+2,y=top+12;
 if(y>=rect.bottom||y>=workspaceVerticalBounds(window.visualViewport).bottom)return null;
 // A wider line can start several words before the original bookmark.
 // Reuse it only while the same text is still at the restored position.
 const prior=restoredPassages.get(text.firstChild);
 if(prior&&prior.width===rect.width&&Math.abs(prior.top-(rect.top-top))<1)return prior.offset;
 if(rect.top>=top)return null;
 const caret=document.caretPositionFromPoint?.(x,y);
 if(caret?.offsetNode===text.firstChild)return caret.offset;
 const range=document.caretRangeFromPoint?.(x,y);
 return range?.startContainer===text.firstChild?range.startOffset:null;
}
function passageOffset(block,offset){
 const node=block.querySelector('.hero-biography-value')?.firstChild;
 if(!node||offset==null||offset>=node.length)return null;
 const range=document.createRange();
 range.setStart(node,offset);
 range.setEnd(node,offset+1);
 const rect=range.getBoundingClientRect();
 return rect.height?rect.top-block.getBoundingClientRect().top:null;
}
function sheetDraftOnReturn(nav,destination){
 // Changing the selected summon invalidates old combat actions, but stays
 // on the same tab. go() clears this bookmark on any intervening page.
 return nav&&destination==='hero'&&sheetDraftReturn?.from===page?sheetDraftReturn:null;
}
function rememberSheetDraft(){
 if(!biographyDrafts.size)return null;
 const number=lastSheetEditor();
 if(sheetEdit&&number?.matches('input[data-sheet-number]')){
  const {top,bottom}=workspaceVerticalBounds(window.visualViewport);
  const rect=number.getBoundingClientRect();
  if(rect.bottom>Math.max(top,$('.hero-toolbar').getBoundingClientRect().bottom)&&rect.top<bottom){
   return {number:number.id,top:rect.top,draft:sheetEdit,context:SkazStorage.contextKey()};
  }
 }
 const sheet=captureSheetReturn();
 const field=sheet?.anchor&&document.getElementById(sheet.anchor.id)?.querySelector('textarea');
 if(!field)return null;
 const id=field.id.slice('hero-bio-input-'.length),draft=biographyDrafts.get(id);
 return draft?{sheet,id,draft,context:SkazStorage.contextKey()}:null;
}

function resumeSheetDraft(saved){
 if(saved.context!==SkazStorage.contextKey())return;
 if(!saved.number){
  if(biographyDrafts.get(saved.id)===saved.draft)restoreSheetReturn(saved.sheet);
  return;
 }
 const field=document.getElementById(saved.number);
 if(!field||saved.draft!==sheetEdit)return;
 rememberSheetEditor(field);
 // A portrait offset can exceed the new landscape height. Bring the
 // toolbar into its sticky position before measuring the usable space.
 const bottom=workspaceVerticalBounds(window.visualViewport).bottom;
 restoreSectionTop(field,Math.min(saved.top,bottom-field.getBoundingClientRect().height));
 revealBelowHeroToolbar(field,true);
}
function captureSheetReturn(){
 const main=$('#main'),rail=main.querySelector('.hero-toolbar .profile-sections');
 if(!rail)return null;
 const anchor=window.scrollY>0?visibleBiographyAnchor(main,lastSheetEditor()):null;
 const block=anchor&&document.getElementById(anchor.id);
 return {scrollLeft:rail.scrollLeft,anchor,jumpId:block&&visibleHeroJump(block)?.id,
  passage:block&&capturePassage(block),width:window.innerWidth,height:window.innerHeight,
  toolbarTop:getComputedStyle($('#main .hero-toolbar')).top,keyboardHeight:sheetKeyboardHeight()};
}
function sameSheetComparison(block,anchor){
 return anchor.comparison===undefined||
  block.querySelector('blockquote.hero-biography-value')?.textContent===anchor.comparison;
}
function restoreSheetReturn(saved){
 const rail=$('#main .hero-toolbar .profile-sections');
 if(!rail||!saved)return;
 rail.scrollLeft=saved.scrollLeft;
 if(!saved.anchor)return;
 const block=document.getElementById(saved.anchor.id);
 if(!block)return;
 // A subsequent trip through History should follow the same visible draft
 // even when focus has returned to the navigation rather than the field.
 const unchanged=sameSheetComparison(block,saved.anchor);
 const field=unchanged&&saved.anchor.comparison!==undefined?null:block.querySelector('textarea');
 if(field)rememberSheetEditor(field);
 if(saved.jumpId)revealHeroSectionButton(document.getElementById(saved.jumpId));
 // Search can open the keyboard while the sheet is unmounted. Its resize
 // event never reached this editor, even though the layout size is unchanged.
 if(sheetKeyboardHeight()!=null)syncHeroKeyboardSpace();
 if(unchanged&&!sheetViewportChanged(saved)){
  restoreBiographyAnchor(block,saved.anchor);
  return;
 }
 if(field&&sheetKeyboardHeight()==null&&field.style.getPropertyValue('--hero-editor-space')){
  // A taller layout may fit the full editor again after a short landscape turn.
  field.style.removeProperty('--hero-editor-space');
  const id=field.id.slice('hero-bio-input-'.length);
  resizeIdleBiography(biographyDrafts.get(id),id);
 }
 // A rotation can put the previous reading position below the navigation.
 // The toolbar still follows the header on a remounted sheet. It will stick
 // to the top once we scroll to the draft, even if it starts below the fold.
 const bounds=workspaceVerticalBounds(window.visualViewport);
 const toolbar=$('#main .hero-toolbar');
 const inset=parseFloat(getComputedStyle(toolbar).top)||0;
 const start=Math.max(bounds.top,inset+toolbar.getBoundingClientRect().height);
 const end=bounds.bottom;
 const height=block.getBoundingClientRect().height;
 if(field&&height>end-start-8){
  // A wrapped concentration check can leave only one line. Spend the
  // spare space on the field first, then on its usual focus outline.
  const gap=Math.min(4,Math.max(0,Math.floor((end-start-44)/2)));
  revealHeroEditor({field,top:start+gap,bottom:end-gap});
  // The remounted editor now has its final height between the toolbar and the dock.
  const id=field.id.slice('hero-bio-input-'.length);
  resizeIdleBiography(biographyDrafts.get(id),id);
  return;
 }
 // An overwrite may finish while History is open. Never reuse its old quote offset.
 const line=unchanged?passageOffset(block,saved.passage):null;
 const top=line==null?Math.max(start+4,Math.min(saved.anchor.top,end-height-4)):start+4-line;
 restoreSectionTop(block,top);
 if(line!=null){
  const text=block.querySelector('.hero-biography-value');
  const rect=text.getBoundingClientRect();
  restoredPassages.set(text.firstChild,{offset:saved.passage,width:rect.width,top:rect.top-start});
 }
}
function campaignReturnTarget(){
 const previous=campaignReturn?.context===SkazStorage.contextKey()?campaignReturn:null;
 return {page:previous?.page??(SkazPlay.mode()==='play'?'play':'hero'),previous};
}
function returnFromCampaign(){
 const {page:destination,previous:back}=campaignReturnTarget();
 campaignReturn=null;
 go(destination);
 if(!back)return;
 window.scrollTo({top:back.scroll,behavior:'instant'});
 if(back.sheet)restoreSheetReturn(back.sheet);
 if(back.resourceScroll)SkazPlay.restoreResourceScroll(back.resourceScroll);
 let focus=back.target?.isConnected?back.target:back.focusId&&document.getElementById(back.focusId);
 if(back.target&&!focus?.getClientRects().length){
  focus=$$('[data-page="campaign"][data-campaign-entry]').find(button=>button.getClientRects().length);
 }
 // Focusing Campaign scrolls the bottom bar even when its original button
 // is still mounted. Keep the selected tab visible on every return path.
 const rail=focus?.closest('.bottomnav');
 const current=rail?.querySelector('[aria-current="page"]');
 if(current){
  const a=focus.getBoundingClientRect(),b=current.getBoundingClientRect();
  if(Math.max(a.right,b.right)-Math.min(a.left,b.left)>rail.clientWidth)focus=current;
 }
 if(focus)focus.focus({preventScroll:true});
 else if(back.page!=='play')document.getElementById('main').focus({preventScroll:true});
}
function wizardRecoveryPicker(root,key,onChange){
 const box=document.createElement('fieldset');
 box.innerHTML='<legend>Магическое восстановление</legend>'+
  '<label>Игровой день<input type="number" min="1" max="1000000" step="1" inputmode="numeric" required></label>'+
  '<button type="button">Проверить день</button><p aria-live="polite"></p><div></div>'+
  '<label class="rest-agreement" hidden><input type="checkbox">Согласовано с мастером</label>';
 root.querySelector('.actions').before(box);
 const day=box.querySelector('input'),check=box.querySelector('button'),message=box.querySelector('p');
 const options=box.querySelector('div'),agreement=box.querySelector('.rest-agreement'),gm=agreement.querySelector('input');
 let generation=0;
 function clear(){
  generation++;
  check.disabled=false;
  message.textContent='';
  options.replaceChildren();
  agreement.hidden=true;
  gm.checked=false;
  onChange(null);
 }
 day.oninput=clear;
 check.onclick=async()=>{
  clear();
  if(!day.reportValidity())return;
  const request=generation;
  const current=()=>request===generation&&box.isConnected&&!box.disabled&&$('#dialog').open;
  check.disabled=true;
  message.textContent='Проверяю ячейки…';
  try{
   const {arcaneRecovery:plan}=await SkazStorage.previewClassRest(key,day.valueAsNumber);
   if(!current())return;
   if(plan.mode!=='review'){
    message.textContent='Сверь уровень волшебника и привязку ячеек в «Магии».';
    return;
   }
   const picks=plan.options.filter(row=>row.recoverable>0).map(row=>{
    const label=document.createElement('label'),select=document.createElement('select');
    label.textContent=row.circle+' круг · потрачено '+row.recoverable+' · восстановить';
    for(let i=0;i<=row.recoverable;i++)select.add(new Option(String(i),String(i)));
    label.append(select);
    options.append(label);
    return {row,select};
   });
   function update(){
    if(!current())return;
    const slots=[],warnings=[];
    let cost=0;
    for(const {row,select} of picks){
     const count=Number(select.value);
     if(!count)continue;
     slots.push({counterId:row.counterId,count});
     cost+=row.circle*count;
     if(!row.standard)warnings.push('Выбран круг выше пятого.');
    }
    if(cost>plan.budget)warnings.push('Превышен лимит.');
    if(plan.previousUses)warnings.push('В этот день уже использовано: '+plan.previousUses+'.');
    if(plan.legacyCounter)warnings.push('Старый счётчик: '+(plan.legacyCounter.remaining??'неизвестно')+'. День не подтверждён.');
    message.textContent=['День '+plan.day+' · сумма кругов '+cost+' из '+plan.budget+'.',
     picks.length?'':'Нет потраченных связанных ячеек.',
     plan.unresolved.length?'Сверь круги в «Магии»: '+plan.unresolved.join(', ')+'.':'',...new Set(warnings)].filter(Boolean).join(' ');
    agreement.hidden=!slots.length;
    onChange(slots.length?{day:plan.day,slots,agreedWithGm:gm.checked}:null);
   }
   for(const {select} of picks)select.onchange=()=>{gm.checked=false;update();};
   gm.onchange=update;
   update();
   if(document.activeElement===check||document.activeElement===document.body)picks[0]?.select.focus();
  }catch(error){if(current())message.textContent=error.message;}
  finally{if(current())check.disabled=false;}
 };
 clear();
 return box;
}
async function classRestDialog(trigger,key){
 modal('<h2>Короткий отдых</h2><div id="pact-rest-preview">'+
  '<p role="status">Проверяю остатки…</p><ul hidden></ul>'+
  '<p class="small">Общие ячейки, хиты и концентрация не изменятся. Кости хитов учитывай вручную.</p>'+
  '<div class="actions"><button type="button" class="primary" hidden>Завершить короткий отдых</button>'+
  '<button type="button" data-back>Назад</button></div></div>',{focusReturn:trigger,revealFocusOnResize:true});
 const root=$('#pact-rest-preview'),status=root.querySelector('[role=status]'),list=root.querySelector('ul');
 const submit=root.querySelector('.primary'),back=root.querySelector('[data-back]');
 const visible=()=>root.isConnected&&$('#dialog').open;
 back.onclick=()=>{if(visible()&&!back.disabled)restDialog(trigger);};
 try{
  const result=await SkazStorage.previewClassRest(key);
  if(!visible())return;
  const {plan,featCharges=[],channelDivinity}=result;
  const changes=[...plan.changes,...featCharges,channelDivinity?.change].filter(Boolean);
  const counters=SkazStorage.sheet().counters;
  for(const change of changes){
   const item=document.createElement('li');
   const name=change.pool==='pact'?'Договор · '+change.circle+' круг':
    counters.find(row=>row.id===change.counterId)?.name||'Счётчик';
   item.textContent=name+' · '+change.before+' → '+change.after;
   list.append(item);
  }
  const review=plan.mode!=='review'||plan.unresolved.length>0;
  status.textContent=review?'Проверь связь Договора в «Магии». Неподтверждённые ячейки останутся без изменений.':
   changes.length?'После отдыха восстановятся':'Все доступные заряды уже восстановлены.';
  list.hidden=!changes.length;
  submit.hidden=!changes.length;
  let recovery=null;
  const picker=SkazStorage.wizardRestAvailable()?wizardRecoveryPicker(root,key,selection=>{
   recovery=selection;
   submit.hidden=!changes.length&&!selection;
   if(!review&&!changes.length)status.textContent=selection?'Выбрано восстановление волшебника.':'Автоматические заряды уже восстановлены. Для общих ячеек укажи игровой день.';
   root.querySelector('p.small').textContent=selection
    ?'Восстановятся выбранные общие ячейки. Хиты и концентрация не изменятся.'
    :'Общие ячейки, хиты и концентрация не изменятся. Кости хитов учитывай вручную.';
  }):null;
  submit.onclick=async()=>{
   if(!visible()||submit.disabled)return;
   submit.disabled=back.disabled=true;
   try{
    if(picker)picker.disabled=true;
    await SkazStorage.saveClassRest(key,recovery);
    if(visible()){closeModal();toast('Короткий отдых завершён');}
   }catch(error){if(visible())status.textContent=error.message+' Закрой окно и сверь состояние игры.';}
  };
 }catch(error){if(visible())status.textContent=error.message;}
}
function restDialog(trigger=null) {
 if(!SkazStorage.can('character')||trigger?.getAttribute?.('aria-disabled')==='true')return;
 const start=SkazHealth.longRestStart(state);
 const restKey=SkazStorage.snapshotKey();
 const current=()=>{
  if(restKey!==SkazStorage.snapshotKey()||start!==SkazHealth.longRestStart(state)){
   toast('Игра изменилась. Открой отдых заново');
   return false;
  }
  return canChange();
 };
 if(start==='dead'){
  modal('<h2 id="rest-title">Отдых</h2><p>Персонаж погиб. Отдых не воскрешает персонажа.</p>',{focusReturn:trigger,revealFocusOnResize:true});
  return;
 }
 const profile=Boolean(SkazStorage.sheet?.());
 const classRest=profile&&SkazStorage.classRestAvailable?.()===true;
 const shortFeatRest=profile&&SkazStorage.featShortRestAvailable?.()===true;
 const cartomancerRest=profile&&SkazStorage.cartomancer?.()?.writable===true;
 const confirmedProfileRest=profile&&(SkazStorage.hasBoundFeatCounters()||cartomancerRest);
 const resources=confirmedProfileRest
  ?'Привязанные ресурсы восстановятся по их правилам. Остальные счётчики и кости хитов проверь вручную.'
  :'Счётчики класса и кости хитов проверь вручную.';
 const inscriptions=profile&&SkazStorage.runeShaper?.()?.hasInscriptions?' Начертания рун закончатся.':'';
 const zeroHpRest=start==='zero';
 const details=profile
  ?'Длительный отдых восстановит хиты до максимума, снимет временные хиты и завершит концентрацию. '+resources+inscriptions+(cartomancerRest?' После отдыха можно подготовить карту Картоманта.':'')
  :'Долгий отдых восстановит хиты, ячейки и вдохновение. Короткий восстановит вдохновение барда 5-го уровня. Кости хитов не расходуются.';
 const action=zeroHpRest?'Длительный отдых при 0 хитов':profile?'Длительный отдых':'Долгий';
 const short=classRest?'<button id="short-rest">Короткий отдых</button>':shortFeatRest||!profile?'<button id="short-rest">'+(profile?'Завершить короткий отдых':zeroHpRest?'Короткий отдых':'Короткий')+'</button>':'';
 const actions=`<button id="long-rest" class="${zeroHpRest?'':'primary'}">${action}</button>`;
 const description=`${shortFeatRest?'<p class="rest-details">Короткий отдых восстанавливает привязанные ресурсы по их правилам.</p>':''}
  <p class="rest-details">${details}</p>`;
 const body=zeroHpRest?`
  <p><strong>Сейчас 0 хитов.</strong> Для длительного отдыха по правилам 2014 нужен хотя бы 1 хит в начале.</p>
  <button id="rest-heal" class="primary">Внести лечение</button>
  ${description}
  ${short}
  <p>Если играете с исключением, можно начать длительный отдых при 0 хитов. Спасброски от смерти сбросятся.</p>
  <label class="rest-agreement"><input type="checkbox" id="rest-agreed">Согласовано с мастером</label>
  ${actions}
 `:description+short+actions;
 modal(`<h2 id="rest-title">Отдых</h2>
  <div class="rest-choices" role="region" aria-label="Варианты отдыха" tabindex="0">${body}</div>`,{focusReturn:trigger,revealFocusOnResize:true});
 if(zeroHpRest)$('#rest-heal').onclick=()=>{
  if(!current())return;
  // Keep the original Rest trigger while replacing the contents of this dialog.
  hpDialog(true);
 };
 if(classRest||shortFeatRest||!profile)$('#short-rest').onclick=async()=>{
  if(!current())return;
  if(classRest)return classRestDialog(trigger,restKey);
  const undoControl=healthUndoControl();
  closeModal();
  if(shortFeatRest){
   try{await SkazStorage.shortRestProfile();toast('Короткий отдых завершён');}
   catch(error){toast('Не сохранено: '+error.message);}
   return;
  }
  return change('Короткий отдых завершён',()=>{
   restoreDemoResources('short-rest');
   log('Короткий отдых','Вдохновение восстановлено. Кости хитов не потрачены.');
  },{undoControl});
 };
 $('#long-rest').onclick=()=>{
  if(!current())return;
  const undoControl=healthUndoControl();
  const agreed=zeroHpRest&&$('#rest-agreed').checked;
  const note=zeroHpRest?' Начало при 0 хитов.'+(agreed?' Согласовано с мастером.':''):'';
  closeModal();
  return change(profile?'Хиты после длительного отдыха':'Долгий отдых завершён',()=>{
   state.hp=state.maxHp;
   state.tempHp=0;
   state.concentration=null;
   if(state.concentrationChecks)state.concentrationChecks=[];
   if(!profile)restoreDemoResources('long-rest');
   log(profile?'Длительный отдых':'Долгий отдых',(profile?'Хиты восстановлены, временные сняты.':'Хиты, ячейки и вдохновение восстановлены.')+note);
  },{undoable:!confirmedProfileRest,confirmedProfileRest,zeroHpRest,undoControl});
 };
}


let workspaceDialogTrigger = null;
let historySheetReturn=null,lastBiographyEditor=null;
function rememberSheetEditor(field){
 lastBiographyEditor=field?{route:routeVersion,id:field.id}:null;
}
function lastSheetEditor(){
 return lastBiographyEditor?.route===routeVersion?document.getElementById(lastBiographyEditor.id):null;
}
function sheetKeyboardHeight(){
 const view=window.visualViewport;
 return view&&SkazUI.keyboardReducesViewport(view,window.innerHeight)?view.height:null;
}
function sheetViewportPan(){
 const view=window.visualViewport;
 return view?.scale===1&&view.offsetTop>0?Math.ceil(view.offsetTop):0;
}
function sheetEditorConstrained(){
 return sheetKeyboardHeight()!=null||sheetViewportPan()>0;
}
function sheetViewportChanged(saved){
 // A concentration question can move the sticky toolbar without a resize.
 if(saved.toolbarTop!==undefined&&saved.toolbarTop!==getComputedStyle($('#main .hero-toolbar')).top)return true;
 if(saved.width!==window.innerWidth||saved.height!==window.innerHeight)return true;
 return window.visualViewport?.scale===1&&(saved.keyboardHeight??null)!==sheetKeyboardHeight();
}
function rememberHistorySheet(dialog,content){
 if(!content.querySelector('#history-view')||page!=='hero'){
  historySheetReturn=null;
 }else if(!dialog.open){
  const sheet=captureSheetReturn();
  historySheetReturn=sheet?.anchor?{sheet,route:routeVersion,context:SkazStorage.contextKey()}:null;
 }
}
function restoreHistorySheet(){
 const previous=historySheetReturn;
 historySheetReturn=null;
 if(!previous||page!=='hero'||previous.route!==routeVersion||previous.context!==SkazStorage.contextKey())return;
 const {sheet}=previous;
 // Rotation can clamp either scroll axis behind the modal. The window and
 // shortcut rail may both return to their old size while the draft moves.
 const anchor=document.getElementById(sheet.anchor.id);
 const shifted=anchor&&Math.abs(anchor.getBoundingClientRect().top-sheet.anchor.top)>1;
 const rail=$('#main .hero-toolbar .profile-sections');
 if(shifted||sheetViewportChanged(sheet)||
    (rail&&Math.abs(sheet.scrollLeft-rail.scrollLeft)>1))restoreSheetReturn(sheet);
}
let deferredCrestReveal = null;
let modalCancel = null;
let dialogReadingFocus = null;
let dialogNoticeAnchor = null;
function positionDialogNotice(){
 if(!dialogNoticeAnchor?.isConnected)return;
 const dialog=$('#dialog'),notice=$('#toast');
 if(!dialog.open||notice.parentElement!==dialog||!notice.classList.contains('show'))return;
 const frame=dialog.getBoundingClientRect(),action=dialogNoticeAnchor.getBoundingClientRect();
 // The notice starts 12 px from the dialog edge and leaves 8 px around the action.
 const above=action.top-frame.top-20;
 const below=frame.bottom-action.bottom-20;
 const useTop=above>=72||above>=below;
 notice.dataset.position=useTop?'top':'dialog-bottom';
 notice.style.setProperty('--dialog-notice-space',Math.max(0,Math.floor(useTop?above:below))+'px');
}
function resetDialogNoticePosition(notice){
 if(!dialogNoticeAnchor)return;
 dialogNoticeAnchor=null;
 notice.style.removeProperty('--dialog-notice-space');
}
function syncDialogViewport(){
 const viewport=globalThis.visualViewport;
 if(viewport){
  const dialog=$('#dialog');
  SkazUI.updateDialogViewport(dialog,viewport,globalThis.innerHeight);
  if(dialog?.getAttribute('data-dialog-viewport')==='form'){
   const resized=dialog.getAttribute('aria-labelledby')==='sheet-numbers-review-title';
   revealWorkspaceDialogControl({resized});
  }
 }
 positionDialogNotice();
}
function releaseDialogNotice(){
 const dialog=$('#dialog'),notification=$('#toast');
 if(notification.parentElement!==dialog)return;
 clearTimeout(toastTimer);
 toastVersion++;
 returnToastFocus=null;
 resetUndoTabFocus();
 toastFocusEntry=null;
 notification.classList.remove('show');
 resetDialogNoticePosition(notification);
 resetWorkspaceNoticeLayout(notification);
 dialog.after(notification);
}
function closeSessionMenuForAction(){
 const menu=document.getElementById('session-menu');
 if(!menu?.open)return;
 const focusInMenu=document.activeElement?.closest?.('#session-menu')===menu;
 menu.open=false;
 if(focusInMenu)menu.querySelector('summary')?.focus({preventScroll:true});
}
function modal(html,{retainView=false,onCancel=null,focusReturn=null,revealFocusOnResize=false}={}){
 closeSessionMenuForAction();
 modalCancel=onCancel;
 const dialog=$('#dialog'),content=$('#dialog-content');
 if (!dialog.open) {
  deferredCrestReveal=null;
  const active = document.activeElement;
  const action = focusReturn || active?.closest('#main .workspace-actions button[id], #play-checks') || active?.closest(catalogResultSelector);
  const trigger = action || active?.closest('#create-personal-quest-empty, [data-personal-edit]') || active?.closest(inventoryReadSelector) || active?.closest('#edit-stats, #workspace-health, #workspace-wallet, #quick-note, #play-note, [data-review-proposal], #advance-class, #play-summons, #play-summon-stat-block, #play-remove-active-summon, [data-play-turn-counter]');
  const returnEntry=trigger?.dataset?.catalogEntry!==undefined && typeof SkazCatalog!=='undefined'
    ? SkazCatalog.captureResultFocus?.(trigger,{fromDialog:true}) : null;
  workspaceDialogTrigger = trigger ? {trigger, returnEntry, workspaceAction:Boolean(action), route:routeVersion, context:SkazStorage.contextKey()} : null;
 }
 releaseDialogNotice();
 if(typeof html==='string')content.innerHTML=html;
 else content.replaceChildren(html);
 rememberHistorySheet(dialog,content);
 const picker=content.querySelector('.catalog-picker');
 if(content.querySelector('[data-catalog-save]'))dialog.setAttribute('data-catalog-write','');
 else dialog.removeAttribute('data-catalog-write');
 const advancement=Boolean(content.querySelector('#class-advancement-host'));
 if(advancement)dialog.setAttribute('data-class-advancement','');
 else dialog.removeAttribute('data-class-advancement');
 dialogReadingFocus=null;
 const keepReadingPosition=picker||revealFocusOnResize==='when-visible';
 if(advancement||picker||revealFocusOnResize)dialog.setAttribute('data-reveal-focus-on-resize',keepReadingPosition?'when-visible':'');
 else dialog.removeAttribute('data-reveal-focus-on-resize');
 if(picker)dialog.setAttribute('data-catalog-picker',picker.id);
 else dialog.removeAttribute('data-catalog-picker');
 const title=content.querySelector('h1,h2');
 if(title){
  title.id ||= 'workspace-dialog-title';
  dialog.setAttribute('aria-labelledby',title.id);
 }else dialog.removeAttribute('aria-labelledby');
 SkazStorage.decorate?.(content);
 if(!dialog.open)dialog.showModal();
 syncDialogViewport();
 if(!retainView){
  content.scrollTop=0;
  content.scrollLeft=0;
  content.focus({preventScroll:true});
 }
}
function restoreWorkspaceDialogFocus() {
 const dialog = $('#dialog');
 if (dialog.open) return;
 const previous = workspaceDialogTrigger;
 workspaceDialogTrigger = null;
 // The server can refresh the panel while this dialog is open.
 if (!previous || previous.route !== routeVersion || previous.context !== SkazStorage.contextKey()) return;
 const {trigger,workspaceAction}=previous;
 const focused = document.activeElement;
 const condition=quickConditionFocus(trigger)||(trigger.id==='edit-sheet-resources'?{actionId:trigger.id}:null);
 if(condition){
  if(trigger===focused)revealQuickControl(trigger);
  else restoreQuickResourceFocus($('#quick-state'),condition);
  return;
 }
 if(trigger.isConnected&&!trigger.disabled){
  if(workspaceAction&&(focused===document.body||dialog.contains(focused))){
   trigger.focus({preventScroll:true});
  }
  if(trigger===document.activeElement)revealWorkspaceDialogTrigger(trigger,workspaceAction);
  return;
 }
 // A save can replace and refocus the action before the dialog's close event.
 if(workspaceAction&&trigger.id&&focused?.id===trigger.id)return revealWorkspaceDialogTrigger(focused,true);
 if (focused !== document.body && !dialog.contains(focused)) return;
 if(previous.returnEntry)return previous.returnEntry();
 let replacement=document.getElementById(trigger.id);
 if(!replacement&&workspaceAction&&trigger.dataset){
  const selector=SkazPlay.focusSelector(trigger);
  if(selector)replacement=$('.play-screen '+selector);
 }
 if(replacement&&!replacement.disabled){
  replacement.focus({preventScroll:true});
  revealWorkspaceDialogTrigger(replacement,workspaceAction);
 }else if(trigger.id==='quick-note'){
  const menu=$('#quick-tools-toggle');
  menu?.focus({preventScroll:true});
  revealQuickControl(menu);
 }
}
function hasCardTitle(target){return target.dataset?.catalogEntry!==undefined||target.dataset?.personalSpell!==undefined;}
function catalogTitle(target){return target.querySelector('strong')||target;}
function revealCatalogTitle(target,{showCard=false}={}){
 const name=catalogTitle(target);
 const {top,bottom}=workspaceVerticalBounds(window.visualViewport);
 const card=target.getBoundingClientRect();
 // Keep the focused book result clear of bottom navigation when it fits.
 const clipped=showCard&&card.height<=bottom-top-12&&(card.top<top||card.bottom>bottom);
 if(clipped||!workspaceControlVisible(name,{fully:true})){
  // Show the start of the card, unless a tall illustration would hide its title.
  const title=name.getBoundingClientRect();
  const anchor=title.bottom-card.top<=bottom-top-12?card:title;
  window.scrollBy({top:Math.floor(anchor.top-top-6),behavior:'instant'});
 }
 revealBelowFixedCrest(name);
 // The book thumbnail sits left of the title. Keep the title visible on short screens.
 const art=target.querySelector('.book-spell-main [data-skaz-art]');
 if(art)revealBelowFixedCrest(art,name);
 scheduleWorkspaceNotice();
}
function revealCatalogBookAfterResize(button){
 // When the button moved above the viewport, include its spell name if both fit.
 const card=button.closest('.catalog-tile');
 const name=card?.querySelector('[data-catalog-entry] strong');
 const {top,bottom}=workspaceVerticalBounds(window.visualViewport);
 const action=button.getBoundingClientRect();
 if(name&&action.top<top){
  const title=name.getBoundingClientRect();
  if(action.bottom-title.top+12<=bottom-top){
   const start=card.getBoundingClientRect().top;
   const anchor=action.bottom-start+12<=bottom-top?start:title.top;
   window.scrollBy({top:Math.floor(anchor-top-6),behavior:'instant'});
   revealBelowFixedCrest(name,button);
  }
 }
 revealReadingFocus(button);
}
function revealWorkspaceDialogTrigger(target,workspaceAction){
 if(target.matches?.(inventoryAmountSelector))return revealWorkspaceResource(target);
 if(target.id==='quick-note')return revealQuickControl(target);
 if(target.dataset?.campaignEditor!==undefined||target.dataset?.campaignAction==='reference')return revealReadingFocus(target);
 if(target.id==='create-personal-quest-empty'||target.id==='create-personal-quest'||target.dataset?.personalEdit)return revealReadingFocus(target);
 if(target.id==='new-proposal'||target.id==='add-note'||target.dataset?.reviewProposal||target.matches?.(inventoryReadSelector))return revealReadingFocus(target);
 if(hasCardTitle(target))return revealCatalogTitle(target);
 if(target.id==='edit-stats'){
  revealBelowHeroToolbar(target);
  return;
 }
 if(target.matches?.(headerControlSelector)||target.dataset?.catalogBookId||target.dataset?.playCharges||target.id==='play-note'||
    target.id==='play-summon-stat-block'||target.id==='play-remove-active-summon'){
  revealReadingFocus(target);
  return;
 }
 if(target.id==='play-checks'||target.dataset?.playRead||target.dataset?.playCast)return revealReadingFocus(target);
 if(target.id==='rest')revealAboveWorkspaceDock(target);
 if(workspaceAction)revealBelowFixedCrest(target);
 if(target.id==='advance-class')revealAboveWorkspaceDock(target);
 else revealPlayDialogTrigger(target);
}
function revealBelowHeroToolbar(target,checkDock=target.matches?.('button')){
 const toolbar=$('#main .hero-toolbar');
 if(!toolbar)return;
 const bar=toolbar.getBoundingClientRect();
 const bounds=workspaceVerticalBounds(window.visualViewport);
 const label=target.matches?.('[data-sheet-number]')&&target.closest('label');
 // Native focus scrolling can leave the toolbar below the keyboard.
 // Measure the space it will occupy once it sticks during our scroll.
 let toolbarBottom=bar.bottom;
 if(label&&checkDock&&target.getBoundingClientRect().bottom>bounds.bottom&&bar.height){
  const edge=Math.max(bounds.top,parseFloat(getComputedStyle(toolbar).top)||0);
  toolbarBottom=Math.min(bar.bottom,edge+bar.height);
 }
 const available=bounds.bottom-toolbarBottom;
 // Keep the label with a focused number whenever the row fits.
 if(label&&label.getBoundingClientRect().height<=available)target=label;
 const {top,height}=target.getBoundingClientRect();
 // A wrapped heading can fill the entire gap between two native scrollbars.
 const spare=available-height;
 if(spare<12){
  const shift=Math.round(top-toolbarBottom-Math.max(0,spare/2));
  if(shift)window.scrollBy({top:shift,behavior:'instant'});
  return;
 }
 const edge=toolbarBottom+8;
 if(top<edge)window.scrollBy({top:Math.floor(top-edge),behavior:'instant'});
 else if(checkDock)revealAboveWorkspaceDock(target,toolbarBottom);
}
function syncHeroKeyboardSpace(){
 const viewport=window.visualViewport;
 if(page!=='hero'||!viewport)return;
 const blocks=$('#main .hero-biography');
 if(!blocks)return;
 // A keyboard can pan the visual viewport without moving the CSS sticky edge.
 const toolbar=$('#main .hero-toolbar');
 const keyboardHeight=sheetKeyboardHeight();
 const keyboardOpen=keyboardHeight!=null&&!!blocks.querySelector('textarea');
 // Small pans also move the visible edge before the keyboard threshold is met.
 const pan=sheetViewportPan();
 // The numeric error is fixed outside the toolbar, but shares its visible edge.
 for(const node of [toolbar,$('#toast'),$('#sync-status')]){
  if(pan>0)node?.style.setProperty('--hero-viewport-top',pan+'px');
  else node?.style.removeProperty('--hero-viewport-top');
 }
 // A software keyboard may leave the CSS layout viewport at its full height.
 if(viewport.scale===1){
  toolbar?.classList.toggle('short-keyboard',
   viewport.height<=260&&keyboardOpen);
 }
 const comparison=blocks.querySelector('.hero-comparison p');
 if(comparison&&viewport.scale===1){
  const bounds=workspaceVerticalBounds(viewport);
  const start=Math.max(bounds.top,(parseFloat(getComputedStyle(toolbar).top)||0)+toolbar.getBoundingClientRect().height);
  // Two heading lines, one quotation line, focus gap, row gap and quote padding.
  const needed=3*parseFloat(getComputedStyle(comparison).lineHeight)+44;
  blocks.classList.toggle('compact-comparisons',bounds.bottom-start<needed);
 }
 // A visual-only keyboard leaves the document at its original scroll limit.
 blocks.classList.toggle('has-sheet-keyboard',keyboardOpen);
 if(keyboardOpen){
  blocks.style.paddingBlockEnd=Math.ceil(window.innerHeight-viewport.height)+'px';
 }else blocks.style.removeProperty('padding-block-end');
}
let heroFocusView=null;
function heroFocusViewport(){
 const field=document.activeElement;
 if(page!=='hero'||!field?.matches?.('.hero-toolbar button,.hero-biography-block textarea,[data-sheet-number],'+heroSectionTarget)||$('#dialog')?.open)return null;
 const toolbar=$('#main .hero-toolbar');
 if(!toolbar)return null;
 const viewport=window.visualViewport;
 const bounds=workspaceVerticalBounds(viewport);
 const inToolbar=toolbar.contains(field);
 const style=getComputedStyle(toolbar);
 return {field,toolbar:inToolbar?toolbar:null,width:viewport?.width??window.innerWidth,height:viewport?.height??window.innerHeight,
  // A cutout can move the sticky edge without changing the viewport.
  sheetInsets:[style.top,style.paddingLeft,style.paddingRight].join('/'),
  editorWidth:field.matches('textarea')?field.clientWidth:null,
  keyboardTop:field.matches('textarea')&&sheetKeyboardHeight()!=null?viewport.offsetTop:0,
  top:(inToolbar?bounds.top:Math.max(bounds.top,toolbar.getBoundingClientRect().bottom))+4,bottom:bounds.bottom-4};
}
function visibleHeroJump(field){
 const block=field.closest?.('.hero-biography-block');
 if(!block?.id)return null;
 const button=document.querySelector('.hero-toolbar [aria-controls="'+block.id+'"]');
 if(!button)return null;
 const item=button.getBoundingClientRect(),rail=button.parentElement.getBoundingClientRect();
 return item.left>=rail.left-1&&item.right<=rail.right+1?button:null;
}
function sameHeroViewport(a,b){
 return a.width===b.width&&a.height===b.height&&a.keyboardTop===b.keyboardTop&&a.editorWidth===b.editorWidth&&a.sheetInsets===b.sheetInsets;
}
function rememberHeroFocusView(){
 const view=heroFocusViewport();
 if(!view){heroFocusView=null;return;}
 const last=heroFocusView;
 // Native scroll anchoring can run before the resize handler.
 if(last?.field===view.field&&!sameHeroViewport(last,view))return;
 const rect=view.field.getBoundingClientRect();
 const field=view.field;
 const nearEnd=field.matches('textarea')&&textareaEndGap(field)!=null;
 const visible=rect.top<view.bottom&&rect.bottom>view.top;
 const layout=visible&&field.matches('textarea')?textareaLayout(field):null;
 heroFocusView={...view,visible,nearEnd,layout,reading:readingBiographyAt(field),jump:visible&&!view.toolbar?visibleHeroJump(field):null};
}
// A blurred editor no longer receives the focused resize callback when
// the keyboard closes. Release only limits imposed by that keyboard.
const keyboardSizedEditors=new WeakMap();
function releaseHeroKeyboardSpace(draft,id){
 const field=document.getElementById('hero-bio-input-'+id);
 if(!keyboardSizedEditors.has(field)||field===document.activeElement)return;
 const prior=keyboardSizedEditors.get(field);
 keyboardSizedEditors.delete(field);
 if(prior.limit&&prior.width===window.innerWidth&&prior.height===window.innerHeight){
  field.style.setProperty('--hero-editor-space',prior.limit);
 }else field.style.removeProperty('--hero-editor-space');
}
function revealHeroEditor(view){
 // Leave pinch zoom to the browser. The stored keyboard limit must survive
 // even if focus leaves the editor before the player zooms out.
 if((window.visualViewport?.scale??1)!==1)return;
 const {field,top,bottom}=view;
 // Keep the correction hint above the workspace dock alongside one editable line.
 const hint=field.getAttribute('aria-invalid')==='true'?document.getElementById(field.id+'-error'):null;
 const reserve=hint?Math.ceil(hint.getBoundingClientRect().bottom-field.getBoundingClientRect().bottom):0;
 const editorBottom=bottom-(bottom-top>=reserve+32?reserve:0);
 const space=Math.floor(editorBottom-top);
 if(space<32)return;
 if(sheetEditorConstrained()){
  if(!keyboardSizedEditors.has(field))keyboardSizedEditors.set(field,{
   limit:field.style.getPropertyValue('--hero-editor-space'),width:window.innerWidth,height:window.innerHeight
  });
 }else keyboardSizedEditors.delete(field);
 field.style.setProperty('--hero-editor-space',space+'px');
 const bounds=field.getBoundingClientRect();
 const shift=bounds.top<top?Math.floor(bounds.top-top):Math.max(0,Math.ceil(bounds.bottom-editorBottom));
 if(shift)window.scrollBy({top:shift,behavior:'instant'});
}
function restoreHeroFocusAfterResize(){
 const before=heroFocusView;
 if(!before)return;
 requestAnimationFrame(()=>{
  if(heroFocusView!==before)return;
  const view=heroFocusViewport();
  if(view?.field!==before.field||sameHeroViewport(view,before))return;
  heroFocusView=null;
  if(before.visible){
   // Keep the section shortcut in reach unless the reader moved the row away.
   if(before.jump?.isConnected)revealHeroSectionButton(before.jump);
   if(view.field.matches('textarea')){
    const {field}=view;
    revealHeroEditor(view);
    // Wrapping changes the last line's offset. Keep it visible only while editing there.
    restoreBiographyLine(field,before);
   }else if(view.toolbar){
    revealHeroSectionButton(view.field);
    // Keep both rows together when they fit above the bottom navigation.
    const fits=view.toolbar.getBoundingClientRect().height<=view.bottom-view.top;
    revealAboveWorkspaceDock(fits?view.toolbar:view.field);
   }
   else{
    // After rotation the edit button can wrap below the focused heading.
    // In short viewports keep the focused control itself in view first.
    const header=view.field.closest('.hero-block-header');
    const fits=header&&header.getBoundingClientRect().height<=view.bottom-view.top;
    revealBelowHeroToolbar(fits?header:view.field,true);
   }
  }
  rememberHeroFocusView();
 });
}
function revealHeroEditorOnInput(event){
 const field=event.target;
 if(page!=='hero')return;
 if(event.type==='input'&&field.matches?.('[data-sheet-number]')){
  // The browser may scroll the caret after replacing a selection.
  requestAnimationFrame(()=>{
   if(document.activeElement!==field)return;
   revealBelowHeroToolbar(field,true);
   rememberHeroFocusView();
  });
  return;
 }
 if(!field.matches?.('.hero-biography-block textarea'))return;
 requestAnimationFrame(()=>{
  const view=heroFocusViewport();
  if(view?.field!==field)return;
  revealHeroEditor(view);
  rememberHeroFocusView();
 });
}
function fixedCrestBounds(){
 if(getComputedStyle($('#sync-status')).position!=='fixed')return null;
 const crest=$('#session-menu-trigger').getBoundingClientRect();
 return {left:crest.left,right:crest.right,top:crest.top,bottom:crest.bottom,clearTop:crest.bottom+8};
}
function revealBelowFixedCrest(target,keepVisible=null){
 const crest=fixedCrestBounds();
 if(!crest)return;
 const bounds=target.getBoundingClientRect();
 if(bounds.left>=crest.right||bounds.right<=crest.left||bounds.bottom<=crest.top||bounds.top>=crest.bottom)return;
 const {clearTop}=crest;
 const viewport=window.visualViewport;
 const {bottom}=workspaceVerticalBounds(viewport);
 const shift=Math.floor(bounds.top-clearTop);
 if(keepVisible&&keepVisible.getBoundingClientRect().bottom-shift>bottom-4)return;
 if(clearTop+bounds.height<=bottom){
  window.scrollBy({top:shift,behavior:'instant'});
 }else if(SkazUI.keyboardReducesViewport(viewport,window.innerHeight)){
  deferredCrestReveal={target,route:routeVersion,context:SkazStorage.contextKey()};
 }
}
function revealDeferredCrest(){
 const pending=deferredCrestReveal;
 deferredCrestReveal=null;
 if(!pending||pending.route!==routeVersion||pending.context!==SkazStorage.contextKey()||$('#dialog')?.open)return;
 if(pending.target===document.activeElement&&pending.target.isConnected)revealBelowFixedCrest(pending.target);
}
function closeModal(){if(typeof SkazCampaign==='undefined'||SkazCampaign.allowClose())$('#dialog').close()}
const campaignNoticeControls='.campaign-sections button, #campaign-content [data-campaign-action], #campaign-search :is(input, select, button, label > span)';
const characterNoticeControls='.profile-sections a, .hero-toolbar button, .workspace-actions button';
const consumablesFocusSelector='#play-consumables-title, #play-prepare-inventory, [data-play-charges]';
const bookToolbarControls='.book-toolbar :is(a, button, summary, input, select)';
const workspaceNoticeControls={
 play:'.play-hero-band .play-effects, #play-note:focus, .play-battle-controls button:not([hidden]), .play-combat-bar, .quick-tools[open] .quick-tools-panel, .play-actor-tools button:not([hidden]), .play-actions :is(button,select), :is('+consumablesFocusSelector+'):focus',
 quests:'.workspace-actions button, #personal-quest-search :is(input,select,button), #personal-quest-results :is(input,button,summary), .demo-map-details :is(input,button,summary)',
 journal:'.workspace-actions button, .events-filter select, #proposal-results :is(button,summary)',
 inventory:'#inventory-page :is(input, select, button, summary, .inventory-group, .inventory-grid [role="status"], .inventory-search + p, #inventory-results > p), .workspace-actions button',
 map:'.workspace-actions button, #campaign-map :is(input, select, button), .demo-map-details :is(summary, button)',
 // Reserve the entire rail including its scrollbar.
 hero:characterNoticeControls+', .hero-toolbar .profile-sections, .hero-biography :is(button,textarea,h2,.hero-text-limit:not(:empty)), .sheet-numbers label, .rule-warnings summary',
 spells:characterNoticeControls+
  ', .play-hero-band :is(.play-hero-name strong, .play-armor-summary strong, .play-effects > div > span, .play-gold strong)'+
  ', .magic-resources .panel-title, #magic-slot-balances :is(button, .tracker-empty, .spell-stat), '+bookToolbarControls+
  ', #personal-spell-results :is(button:not(.entry-primary), .entry-name), #spell-catalog-setup button, [data-book-empty], [data-book-empty] + p',
 // Keep the visible labels of full-card and full-row buttons clear.
 library:'.workspace-actions button, .catalog :is(input:not([type="hidden"]), select, button:not(.catalog-tile-open,.entry-primary), summary), .catalog-tile-open :is(.catalog-tile-heading,.catalog-tile-read), .catalog-row .entry-primary .entry-name',
};
const tightNoticePages=new Set(['map','quests','journal','library','spells','play']);
let workspaceNoticeFrame=0;
function isTransientWorkspaceNotice(message){
 return Boolean(message?.matches?.('.show:is([data-kind="success"],[data-resource-notice="problem"]):not([data-persistent="true"])'));
}
function workspaceNoticeVisible(){
 const message=$('#toast');
 return message?.parentElement!==$('#dialog') && Object.hasOwn(workspaceNoticeControls,page) &&
  isTransientWorkspaceNotice(message) &&
  (page!=='play'||message.dataset?.position==='top'||window.matchMedia?.('(max-width: 999px), (max-height: 599px), (orientation: portrait)').matches);
}
function resetWorkspaceNoticeLayout(message){
 message.style?.removeProperty('transform');
 message.classList.remove('summon-undo-stack','summon-undo','undo-receipt-narrow','undo-receipt-glyph','undo-receipt-tight','slot-notice-tight','slot-notice-short','workspace-notice-compact','workspace-notice-action-only','workspace-notice-icon-only','inventory-undo-compact','book-saved-check','biography-draft-mark','biography-compact');
}
function workspaceVerticalBounds(viewport,target){
 const start=viewport?.offsetTop??0;
 const end=start+(viewport?.height??window.innerHeight);
 const heading=$('#main .play-heading');
 // Sticky headings obscure the content below them, never their own controls.
 const header=heading&&!(target&&heading.contains?.(target))&&getComputedStyle(heading).position==='sticky'?heading.getBoundingClientRect():null;
 const bar=$('#quick-state');
 const nav=$('.bottomnav')?.getBoundingClientRect();
 const dock=bar&&getComputedStyle(bar).position==='fixed'?bar.getBoundingClientRect():null;
 return {top:Math.max(start,header?.bottom??start),bottom:Math.min(end,dock?.height?dock.top:end,nav?.height?nav.top:end)};
}
function revealCatalogSearch({layout=false,results=false}={}){
 const field=document.activeElement, viewport=window.visualViewport;
 if(page!=='library'||(viewport?.scale??1)!==1)return;
 const search=field?.matches?.('#catalog-search input[name=q]');
 const back=field?.id==='catalog-return-to-summons';
 if(!search&&!back)return;
 // Only entry and resize should bring a summon draft back into view.
 // Asynchronous results must not undo manual scrolling.
 const draft=currentSummonCatalogReturn();
 if(results&&draft)return;
 // Reading results with the keyboard open must not pull the query back on screen.
 if(search&&!draft&&workspaceResizeFocus?.target===field&&workspaceResizeFocus.view?.visible===false)return;
 const fromSummon=layout&&draft;
 if(!fromSummon&&!(search&&SkazUI.keyboardReducesViewport(viewport,window.innerHeight)))return;
 const {top,bottom}=workspaceVerticalBounds(viewport);
 const bounds=field.getBoundingClientRect();
 const margin=fromSummon?6:0;
 // On rotation keep the draft return button with the query if both fit.
 // Otherwise the focused control takes priority over its neighbour.
 const button=fromSummon&&search?$('#catalog-return-to-summons')?.getBoundingClientRect?.():null;
 // On keyboard resize, keep a wrapped search caption with the input when it fits.
 const caption=layout&&search&&!draft?field.closest?.('label')?.getBoundingClientRect():null;
 const group=button??caption;
 const start=group?.height&&group.top<bounds.top&&bounds.bottom-group.top<=bottom-top-2*margin
  ?group.top:bounds.top;
 if(bottom>top&&(start<top+margin||bounds.bottom>bottom-margin)){
  window.scrollBy({top:Math.round((start+bounds.bottom-top-bottom)/2),behavior:'instant'});
 }
 if(fromSummon){
  const label=field.closest?.('label');
  if(label)revealBelowFixedCrest(label);
  revealBelowFixedCrest(field);
 }
}
function revealPlayDialogTrigger(target){
 if(page!=='play'||document.activeElement!==target)return;
 const {top,bottom}=workspaceVerticalBounds(window.visualViewport);
 const bounds=target.getBoundingClientRect();
 const center=(bounds.top+bounds.bottom)/2;
 if(bottom>top&&(center<=top||center>=bottom)){
  target.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});
 }
}
function workspaceFocusMargin(target){
 // Form launchers and sheet comparisons can have a wider outline than 4px.
 if(target.id==='book-add-spell'||target.matches?.('#campaign-people-toolbar [data-campaign-action="create"]')||
    target.matches?.('.hero-comparison :is(button,summary)')){
  return Math.max(4,focusOutlineExtent(target));
 }
 return target.id==='play-summon-stat-block'?6:4;
}
function revealAboveWorkspaceDock(target,stickyBottom=0){
 if(!target)return;
 const bounds=target.getBoundingClientRect();
 const {top,bottom}=workspaceVerticalBounds(window.visualViewport);
 const focusMargin=workspaceFocusMargin(target);
 const shift=Math.ceil(bounds.bottom-bottom+focusMargin);
 if(shift>0&&bounds.height+2*focusMargin<=bottom-Math.max(top,stickyBottom))window.scrollBy({top:shift,behavior:'instant'});
}
const inventoryReadSelector='#inventory-page :is([data-inventory-read],#inventory-retry)';
const inventoryAmountSelector='#inventory-page :is([data-inventory-charges],[data-inventory-delta],.inventory-search button)';
const headerControlSelector='#workspace-hero-link, #workspace-health, #workspace-wallet, #inventory-wallet, #inventory-add-item, #inventory-catalog, #book-add-spell';
const magicTrackerSelector='#magic-slot-balances .resource-dots :is(button, .tracker-empty)';
function revealWorkspaceResource(target){
 if(target?.id==='workspace-health')return revealReadingFocus(target);
 if(page==='play'&&target?.id==='play-summon-stat-block')return revealReadingFocus(target);
 if(page==='inventory'&&target?.matches?.(inventoryAmountSelector)&&document.activeElement===target){
  const {top}=workspaceVerticalBounds(window.visualViewport);
  const gap=target.getBoundingClientRect().top-top-4;
  if(gap<0)window.scrollBy({top:Math.floor(gap),behavior:'instant'});
  else revealAboveWorkspaceDock(target);
  revealBelowFixedCrest(target);
  return;
 }
 if(page!=='play'&&!(page==='spells'&&target?.matches?.(magicTrackerSelector)))return;
 if(!target?.getClientRects?.().length||document.activeElement!==target)return;
 const {top,bottom}=workspaceVerticalBounds(window.visualViewport);
 const rect=target.getBoundingClientRect();
 // A long list is a reading surface. Centering it on every resize skips
 // several groups even when the viewport changes by just one pixel.
 if(target.id==='quick-resource-list'&&rect.height>bottom-top){
  const visible=Math.min(bottom,rect.bottom)-Math.max(top,rect.top);
  // Keep the current position if at least one touch target fits.
  if(visible>=44)return;
  target.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'});
  return;
 }
 // On compact layouts the fixed crest starts below the system cutout.
 // Its top inset can arrive after the viewport has already rotated.
 if(target.id==='quick-resource-list'){
  const safeTop=Math.max(top,fixedCrestBounds()?.top??top);
  if(rect.top<safeTop&&rect.height<=bottom-safeTop){
   window.scrollBy({top:Math.floor(rect.top-safeTop),behavior:'instant'});
   return;
  }
 }
 const strip=target.closest('.quick-resources')?.getBoundingClientRect();
 if(rect.top<top||rect.bottom>bottom||strip&&(rect.left<strip.left||rect.right>strip.right)){
  target.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});
  // Centering in the full viewport can still leave the button under the dock.
  revealAboveWorkspaceDock(target);
  if(page==='spells'){
   const heading=$('#magic-slots-title');
   if(heading)revealBelowFixedCrest(heading,target);
  }
 }
 revealBelowFixedCrest(target);
 // The marker can clear the crest while its spell level is still underneath.
 if(page==='spells'){
  const level=target.closest('.resource-group')?.querySelector('.tracker-heading');
  if(level){
   // After rotation the marker can stay visible while its level is clipped.
   // Reveal only the missing part and leave room for the focused marker.
   const gap=level.getBoundingClientRect().top-top;
   const shift=Math.floor(gap-4);
   if(gap<0&&target.getBoundingClientRect().bottom-shift<=bottom-4){
    window.scrollBy({top:shift,behavior:'instant'});
   }
   revealBelowFixedCrest(level,target);
  }
 }
}
function revealResourceGroup(target){
 const rail=target.closest('#quick-resource-list');
 if(rail&&rail!==target&&rail.scrollWidth>rail.clientWidth&&getComputedStyle(rail).overflowX==='auto'){
  revealChargeGroup(rail,target);
 }
}
function revealQuickControl(control){
 if(!control?.getClientRects().length)return;
 control.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'});
 revealAboveWorkspaceDock(control);
}
function revealConsumablesFocus(target){
 if(target?.matches?.(consumablesFocusSelector))revealReadingFocus(target);
}
function readingFocusGroup(target){
 if(target.id==='inventory-retry')return target.closest('[data-inventory-failure]');
 if(target.dataset?.playRead||target.dataset?.playCast||target.dataset?.playCastSelect||target.dataset?.playCastLevel||target.dataset?.playSpend||target.dataset?.playCharges)return target.closest?.('.play-spell-action, .play-item');
 if(target.matches?.('.play-actor-tools button'))return target.closest('.play-actor-tools');
 if(target.matches?.('[data-book-empty]'))return target.closest('.panel');
 if(target.id==='campaign-section-heading'||target.matches?.('#campaign-people-actions [data-campaign-action="create"]')){
  return target.closest('#campaign-people-toolbar');
 }
 if(target.dataset?.campaignAction==='reload')return target.closest('#campaign-notice');
 if(target.matches?.(catalogDisplayControls))return target.closest('.catalog-kinds, .catalog-display-controls');
 if(target.id==='campaign-query'||target.id==='campaign-transfer-file'||target.matches?.(':is(#personal-quest-search, #personal-spell-search, #inventory-page .inventory-search) :is(input,select), #catalog-search input[name=q], [data-personal-step]'))return target.closest('label');
 if(target.matches?.('#campaign-card-history-entries summary, #personal-quest-results summary'))return target.closest('details[open]');
 if(target.matches?.('#personal-quest-results h3[tabindex]'))return target.closest('.quest-card-heading');
 if(target.dataset?.campaignAction==='person-open')return target.closest('article');
 if(target.dataset?.campaignEditor!==undefined||target.dataset?.campaignAction==='people-back'||target.dataset?.campaignAction==='reference'){
  return target.closest('.campaign-controls');
 }
 return null;
}
function revealReadingFocus(target){
 if(target!==document.activeElement)return;
 const {top,bottom}=workspaceVerticalBounds(window.visualViewport,target);
 let margin=workspaceFocusMargin(target);
 // Keep the summon selector above HP when both fit below the fixed crest.
 if(target.id==='workspace-health'){
  const screen=target.closest('.play-screen[data-play-summon-id]');
  const tools=screen?.querySelector(':scope > .play-actor-tools');
  if(tools&&tools.getClientRects().length){
   const first=tools.getBoundingClientRect().top;
   const last=target.getBoundingClientRect().bottom;
   const start=Math.max(top+margin,fixedCrestBounds()?.clearTop??0);
   if(first<start&&last-first<=bottom-margin-start){
    window.scrollBy({top:Math.floor(first-start),behavior:'instant'});
    scheduleWorkspaceNotice();
    return;
   }
  }
 }
 const group=readingFocusGroup(target);
 const rect=group?.getBoundingClientRect();
 const fits=rect&&rect.height+margin*2<=bottom-top;
 const bounds=fits?rect:target.getBoundingClientRect();
 // At large type the button may fit above the dock without its full focus margin.
 if(target.dataset?.playCast&&!fits){
  const spare=bottom-top-bounds.height;
  if(spare>=0)margin=Math.min(margin,Math.floor(spare/2));
 }
 // With enlarged text a spell or item can exceed the space above the dock.
 if(bounds.height+margin*2>bottom-top){
  if(target.dataset?.playRead||target.dataset?.inventoryRead!==undefined)return revealCatalogTitle(target);
  if(target.dataset?.playCast)return revealPlayDialogTrigger(target);
 }
 if(!fits&&group?.matches?.('.quest-card-heading')){
  // Reserve two lines for the start of a title taller than the viewport.
  const style=getComputedStyle(target);
  const lines=2*(parseFloat(style.lineHeight)||parseFloat(style.fontSize)*1.5);
  const start=Math.max(top+margin,fixedCrestBounds()?.clearTop??0);
  const anchor=bounds.top-rect.top+lines<=bottom-start-margin?rect:bounds;
  window.scrollBy({top:Math.floor(anchor.top-start),behavior:'instant'});
  scheduleWorkspaceNotice();
  return;
 }
 let preview=0;
 if(target.id==='play-consumables-title'){
  const list=target.nextElementSibling;
  const first=list?.matches?.('[data-play-list="items"]')&&!list.scrollTop&&list.firstElementChild;
  if(first){
   const end=first.getBoundingClientRect().bottom;
   const safeTop=Math.max(top,fixedCrestBounds()?.clearTop??top);
   if(end-bounds.top+2*margin<=bottom-safeTop)preview=Math.max(0,end-bounds.bottom);
  }
 }
 // With a long disclosure, leave room for the first lines below the summary.
 if(!fits&&group?.matches?.('details[open]')){
  const style=getComputedStyle(group);
  const lineHeight=parseFloat(style.lineHeight)||parseFloat(style.fontSize);
  preview=Math.min(2*lineHeight,Math.max(0,bottom-top-bounds.height-2*margin));
 }
 const start=bounds.top-margin-top;
 const end=bounds.bottom+preview+margin-bottom;
 if(bounds.height+margin*2<=bottom-top){
  const shift=start<0?Math.floor(start):Math.max(0,Math.ceil(end));
  if(shift)window.scrollBy({top:shift,behavior:'instant'});
 }
 if(fits)revealBelowFixedCrest(group,target);
 // Protect the start of the focused row when an adaptive grid wraps.
 // Book labels align at the bottom, campaign buttons stretch to the row.
 const bookField=fits&&target.form?.id==='personal-spell-search';
 const sections=target.closest?.('.campaign-sections');
 if((bookField||sections)&&fixedCrestBounds()){
  const current=bookField?group:target;
  const edge=current.getBoundingClientRect().bottom;
  const peers=bookField?target.form.querySelectorAll('label'):sections.querySelectorAll('button');
  const first=[...peers].find(peer=>Math.abs(peer.getBoundingClientRect().bottom-edge)<1);
  if(first&&first!==current)revealBelowFixedCrest(first,target);
 }
 revealBelowFixedCrest(target);
 // A touch return from the bestiary also restores focus, without :focus-visible.
 const bookCheck=target.form?.id==='personal-spell-search'&&document.body.dataset.concentrationQuestion==='true';
 if(bookCheck||target.id==='play-summon-stat-block'||target.id==='play-remove-active-summon'||target.matches?.('.play-actor-tools button:focus-visible'))revealBelowCheck(target);
 scheduleWorkspaceNotice();
}
function revealCharacterTabsAtTop(){
 if(!shortCharacterLandscape?.matches||(page!=='hero'&&page!=='spells'))return;
 const route=routeVersion;
 requestAnimationFrame(()=>{
  if(route!==routeVersion||!shortCharacterLandscape.matches||window.scrollY!==0||$('#dialog')?.open)return;
  if(document.activeElement?.matches?.('input, textarea, select, [contenteditable]:not([contenteditable="false"])'))return;
  // Toolbar focus has its own resize handler that respects scrolling away.
  if(document.activeElement?.matches?.('.hero-toolbar button'))return;
  // A resize can put the focused status control under the dock. Revealing the
  // section row instead would scroll the same control above the viewport.
  if(document.activeElement?.matches?.(headerControlSelector)){
   revealAboveWorkspaceDock(document.activeElement);
   return;
  }
  revealAboveWorkspaceDock($('#main .profile-sections'));
  // Opening the sheet from the name link can scroll its focused heading out of view.
  const heading=document.activeElement;
  if(page==='hero'&&heading?.matches?.('#main .play-heading h1')&&heading.getBoundingClientRect().top<0){
   const first=document.getElementById('hero-jump-stats');
   first?.focus({preventScroll:true});
   // Respect the same scroll padding as the next Tab in this row.
   first?.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'});
  }
 });
}
// Prefer the space beside a title, then the space beside its actual lines.
// This path is only used after the compact Undo icon has failed to fit.
function spellUndoOffset(offset,controls,details,pickers,top,bottom){
 const commands=controls.filter(rect=>!details.has(rect));
 let visibleLines=[];
 if(details.size){
  const names=Array.from(details.values(),control=>control.querySelector('.play-spell-copy strong')).filter(Boolean);
  const labelled=commands.concat(names.map(name=>name.getBoundingClientRect()));
  const beside=offset(4,labelled)??offset(0,labelled);
  if(beside!==undefined)return beside;
  if(document.createRange){
   const range=document.createRange();
   const lines=names.flatMap(name=>{
    range.selectNodeContents(name);
    return Array.from(range.getClientRects());
   });
   const readable=commands.concat(lines);
   const clear=offset(4,readable)??offset(0,readable);
   if(clear!==undefined)return clear;
   visibleLines=lines.filter(rect=>rect.top>=top&&rect.bottom<=bottom);
  }
 }
 // At very low heights a 44px icon may be taller than the gap between
 // text and picker. Keep the centre clear and use the smallest inset.
 const fit=obstacles=>{
  const edge=offset(0,obstacles);
  if(edge!==undefined||!pickers.size)return edge;
  for(let inset=1;inset<=10;inset++){
   const reduced=obstacles.map(rect=>pickers.has(rect)
    ?{left:rect.left,right:rect.right,top:rect.top+inset,bottom:rect.bottom-inset}:rect);
   const shift=offset(0,reduced);
   if(shift!==undefined)return shift;
  }
 };
 if(visibleLines.length){
  const clear=fit(commands.concat(visibleLines));
  if(clear!==undefined)return clear;
 }
 return fit(commands);
}
// Resource changes belong to the hero even when Quick Access shows a summon.
// Keep the original Undo node and mutation while the player switches actors.
function syncResourceOwner(message){
 const owner=message.querySelector('[data-resource-owner]');
 if(!owner)return false;
 const summon=page==='play'&&Boolean($('.play-screen[data-play-summon-id]'));
 const label=summon?'Герой':'';
 if(owner.textContent!==label)owner.textContent=label;
 const undo=message.querySelector('#undo');
 if(undo){
  const item=undo.dataset?.itemReceipt;
  const action=item?(summon?'Отменить списание у героя: ':'Отменить списание: ')+item:
   summon?'Отменить изменение героя':'Отменить';
  if(undo.getAttribute('aria-label')!==action){
   undo.setAttribute('aria-label',action);
   undo.title=action;
  }
 }
 return summon;
}
function sheetNumberObstacles(controls,numberLabels){
 const range=document.createRange();
 return controls.flatMap(rect=>{
  const label=numberLabels.get(rect);
  if(!label)return [rect];
  range.selectNodeContents(label);
  range.setEndBefore(label.control);
  return [...range.getClientRects(),label.control.getBoundingClientRect()];
 });
}
function positionWorkspaceNotice(campaign=false){
 const message=$('#toast');
 resetWorkspaceNoticeLayout(message);
 const heroReceipt=syncResourceOwner(message);
 if(message.parentElement===$('#dialog')||(!campaign&&!workspaceNoticeVisible()))return false;
 const pending=$('.concentration-question');
 const pendingPrompt=pending&&(message.dataset.resourceNotice==='problem'||message.dataset.reviewReceipt==='true'||message.dataset.checkReceipt==='true'||message.dataset.itemReceipt==='true');
 if(pending&&!pendingPrompt){
  const foldable=pending.querySelector('.concentration-fold')?.getClientRects().length;
  const wide=window.matchMedia?.('(min-width:1000px) and (min-height:600px) and (orientation:landscape)').matches;
  if(!wide&&(!foldable||page==='play'&&!pending.hasAttribute('data-folded')))return false;
 }
 const viewport=window.visualViewport;
 const bounds=workspaceVerticalBounds(viewport);
 const topUndo=message.dataset?.position==='top';
 // Translation can move a notice beyond its original CSS safe area.
 const style=getComputedStyle(message);
 const inset=edge=>parseFloat(style.getPropertyValue?.('--notice-'+edge))||0;
 const top=Math.max(topUndo?0:bounds.top,(viewport?.offsetTop??0)+inset('top'));
 let bottom=topUndo?Math.min(bounds.bottom,top+(viewport?.height??window.innerHeight)/2):bounds.bottom;
 const balance=message.querySelector('.slot-notice-balance');
 const incomingSlot=topUndo&&balance&&page!=='play'&&page!=='spells';
 const slotHeading=topUndo&&balance&&page==='play'&&!heroReceipt;
 const itemCaption=heroReceipt&&message.dataset.itemReceipt==='true'?'.play-heading .play-session > span, ':'';
 const headingControls=topUndo?itemCaption+'.play-heading h1, .play-heading button, ':'';
 const bookHeadings=page==='spells'&&message.dataset.bookSaved==='true'?', #personal-spell-results .book-circle > h2':'';
 const pageControls=campaign?campaignNoticeControls:workspaceNoticeControls[page]+bookHeadings+
  (heroReceipt?', .play-hero-band, #play-actions-title, #play-content > p':slotHeading?', .play-screen:not([data-has-summons]) #play-actions-title':'');
 // A save can still be visible after switching between the sheet and Magic.
 // Place it against the destination's controls without changing its meaning.
 const sheetPage=page==='hero'||page==='spells';
 const biography=sheetPage&&message.dataset.biographyStatus;
 const sheetReceipt=biography||sheetPage&&message.dataset.bookSaved==='true';
 const chargeFocused=page==='play'&&document.activeElement?.dataset?.playCharges;
 let combatBar,summonBand,focusedBookCard;
 const numberLabels=new Map();
 const itemDetails=[],spellDetails=new Map(),pickers=new Set(),sheetHeadings=[],menuBounds=[];
 const controls=$$((biography==='unsent'?'.play-heading, .play-hero-band, ':'')+headingControls+'.concentration-question, .sidebar, #session-menu-trigger, #session-menu[open] .session-menu-panel, #workspace-health, #workspace-wallet, .play-hero-link, '+pageControls).flatMap(control=>{
  if(control.matches?.('details:not([open]) > :not(summary), details:not([open]) > :not(summary) *'))return [];
  const rect=control.getBoundingClientRect();
  const intersectsViewport=rect.width&&rect.bottom>top&&rect.top<bounds.bottom;
  if(!intersectsViewport||getComputedStyle(control).visibility!=='visible')return [];
  if((incomingSlot&&control.matches?.('.play-heading h1'))||(slotHeading&&control.id==='play-actions-title')){
   // The heading can span the whole row. Only the text needs clearance.
   const range=document.createRange();
   range.selectNodeContents(control);
   return Array.from(range.getClientRects()).filter(r=>r.width&&r.height);
  }
  if(control.matches?.('.sidebar, #session-menu-trigger, .session-menu-panel, .concentration-question'))menuBounds.push(rect);
  if(heroReceipt&&control.matches?.('.play-hero-band'))summonBand=rect;
  if(page==='play'&&control.matches?.('.play-combat-bar'))combatBar={control,rect};
  if(page==='spells'&&control===document.activeElement&&control.matches?.('[data-personal-spell]'))focusedBookCard=rect;
  if(page==='hero'&&control.matches?.('.hero-biography h2'))sheetHeadings.push(rect);
  if(page==='hero'&&control.matches?.('.sheet-numbers label')&&control.control)numberLabels.set(rect,control);
  if(chargeFocused&&control.matches?.('[data-play-read="item"]'))itemDetails.push(rect);
  if(page==='play'){
   if(control!==document.activeElement&&control.matches?.('[data-play-read="spell"]'))spellDetails.set(rect,control);
   if(control.matches?.('[data-play-cast-select]'))pickers.add(rect);
  }
  // Older Chromium rounds the centering transform to a pixel when read as a matrix.
  if(sheetReceipt){
   return [{left:rect.left-1,right:rect.right+1,top:rect.top,bottom:rect.bottom}];
  }
  return [rect];
 });
 // A stable scrollbar gutter can be included in visualViewport.width but cannot receive taps.
 const root=document.documentElement?.getBoundingClientRect?.();
 const start=viewport?.offsetLeft??0;
 const left=Math.max(start+inset('left'),root?.left??0);
 const right=Math.min(start+(viewport?.width??window.innerWidth)-inset('right'),root?.right??Infinity);
 const inventoryUndo=topUndo&&page==='inventory';
 // While filtering, use the same search area for Undo regardless of the
 // result count. The full viewport remains available as a last resort.
 const filter=inventoryUndo&&document.activeElement?.closest?.('#inventory-search');
 if(filter){
  const edge=filter.getBoundingClientRect().bottom;
  if(edge>top)bottom=Math.min(bottom,edge);
 }
 const passiveInventory=page==='inventory'&&!message.querySelector('button');
 // The paragraph spans the header. Reserve only the visible session text
 // when a slot receipt follows the player into another section.
 const captions=incomingSlot?$$('.play-heading .play-session > span, .play-hero-band, #catalog-search > label')
  .map(node=>node.getBoundingClientRect()).filter(r=>r.width&&r.height&&r.bottom>top&&r.top<bounds.bottom):[];
 const inventoryLabels=inventoryUndo||passiveInventory?$$('#inventory-page .inventory-search label'):[];
 const withLabels=inventoryLabels.length
  ?[...controls,...inventoryLabels.map(label=>label.getBoundingClientRect())]:controls;
 const preferred=captions.length?[...withLabels,...captions]:(inventoryUndo?withLabels:controls);
 const upper=filter?preferred.filter(rect=>rect.top<bottom):preferred;
 const offset=(gap,obstacles=upper,limit=bottom)=>SkazUI.noticeClearance(message.getBoundingClientRect(),{left,right,top,bottom:limit},obstacles,gap);
 // On crowded screens keep the existing priority for controls over labels.
 // The passive receipt follows the same header as the Undo action. Prefer
 // leaving the title visible, without taking space from interactive controls.
 const undoReceipt=(page==='play'||sheetPage)&&message.querySelector('.undo-status');
 const title=undoReceipt&&$('.play-heading h1')?.getBoundingClientRect();
 let withTitle=title?.width?[...withLabels,title]:(filter||captions.length?upper:withLabels);
 // A passive review receipt should also spare the session caption and hero
 // when possible. Keep interactive controls first if space runs out.
 if(message.dataset.reviewReceipt==='true'&&title?.width){
  for(const node of $$('.play-heading .play-session > span, .play-hero-band')){
   const rect=node.getBoundingClientRect();
   if(rect.width&&rect.height)withTitle.push(rect);
  }
 }
 // A passive slot receipt can fit above the fields but still cover their
 // captions. Prefer a gap outside the labels; keep controls first if tight.
 if(undoReceipt&&page==='spells'){
  withTitle=[...withTitle];
  for(const label of $$('.book-filters[open] #personal-spell-search label')){
   const rect=label.getBoundingClientRect();
   if(rect.width&&rect.bottom>top&&rect.top<bottom)withTitle.push(rect);
  }
 }
 let shift=offset(undefined,withTitle);
 if(shift===undefined&&withTitle!==withLabels)shift=offset(0,withTitle);
 // A summon has no hero resource panel. Use free space below its controls
 // before shortening a receipt or obscuring the actor and their hit points.
 if(shift===undefined&&heroReceipt)shift=offset(6,withTitle,bounds.bottom);
 if(shift===undefined&&passiveInventory)shift=offset(0,withLabels)??offset();
 const besideSummon=()=>{
  const safe=withTitle.filter(rect=>rect!==summonBand);
  for(const node of $$('.play-hero-band > *')){
   // The summon name reserves two lines. Only use blank space beside passive text.
   if(message.dataset.itemReceipt==='true'&&node.matches('.play-hero-name')&&!node.querySelector('button,a,[tabindex]')){
    const range=document.createRange();
    range.selectNodeContents(node);
    // Range includes lines hidden by the two-line clamp below the name.
    const box=node.getBoundingClientRect();
    for(const line of range.getClientRects()){
     if(line.top<box.bottom&&line.bottom>box.top)safe.push(line);
    }
    continue;
   }
   const rect=node.getBoundingClientRect();
   if(rect.width&&rect.height)safe.push(rect);
  }
  return offset(4,safe,bounds.bottom)??offset(0,safe,bounds.bottom);
 };
 // A menu can leave only the strip between the crest and combat controls.
 // Re-evaluate the full receipt on every resize, including when the menu closes.
 if(undoReceipt&&(shift===undefined||pendingPrompt)){
  message.classList.add('undo-receipt-tight');
  shift=offset(undefined,withTitle)??offset(0,withTitle)??offset(0,controls);
  // A raised keyboard can leave just the gutter beside the sheet editor.
  if(shift===undefined&&page==='hero'&&message.querySelector('.undo-glyph')){
   shift=offset(0,controls,bounds.bottom);
   let safe=controls;
   if(shift===undefined&&numberLabels.size&&document.createRange){
    safe=sheetNumberObstacles(controls,numberLabels);
    shift=offset(6,safe,bounds.bottom);
   }
   if(shift===undefined){
    message.classList.add('undo-receipt-glyph');
    shift=offset(8,safe,bounds.bottom)??offset(4,safe,bounds.bottom)??offset(0,safe,bounds.bottom);
    if(shift===undefined)message.classList.remove('undo-receipt-glyph');
   }
  }
  // A passive confirmation must leave the restored cast button readable too.
  if(shift===undefined&&page==='play'&&document.activeElement?.matches?.('[data-play-cast]')){
   bottom=bounds.bottom;
   shift=offset(0,controls)??spellUndoOffset(offset,controls,spellDetails,pickers,top,bottom);
   if(shift===undefined){
    message.classList.add('undo-receipt-narrow');
    shift=offset(0,controls)??spellUndoOffset(offset,controls,spellDetails,pickers,top,bottom)
     ??offset(0,[document.activeElement.getBoundingClientRect(),...menuBounds]);
    if(shift===undefined)message.classList.remove('undo-receipt-narrow');
   }
  }
  if(shift===undefined&&summonBand){
   // The band may fill the phone. Keep its children clear but allow the
   // passive receipt beside the stats, e.g. in the empty wallet column.
   shift=besideSummon();
   // An enlarged confirmation may only fit in the gap beside summon HP.
   if(shift===undefined){
    message.classList.add('undo-receipt-narrow');
    shift=besideSummon();
    if(shift===undefined)message.classList.remove('undo-receipt-narrow');
   }
  }
 }
 // A passive receipt cannot be scrolled. Measure the text as well as its box.
 const clipped=()=>{
  const text=message.firstElementChild;
  return text.scrollHeight>text.clientHeight+1||text.scrollWidth>text.clientWidth+1;
 };
 if(biography&&(shift===undefined||clipped())){
  message.classList.add('biography-compact');
  shift=offset();
 }
 if(sheetReceipt&&clipped())shift=undefined;
 if(shift===undefined&&!undoReceipt){
  message.classList.add('workspace-notice-compact');
  // A delayed spend can arrive on another page. Its passive label cannot scroll.
  if(message.querySelector('#undo[data-item-receipt]')&&clipped())message.classList.add('undo-receipt-tight');
  shift=offset();
  if(shift===undefined&&(page==='hero'||page==='spells'))shift=offset(0);
  // On very short screens, protect editing controls first.
  if(shift===undefined&&page==='library'&&document.activeElement?.dataset?.catalogBookId){
   // A tall card can fill all remaining space. Keep the active book action readable.
   const action=[document.activeElement.getBoundingClientRect(),...menuBounds];
   shift=offset(6,action)??offset(0,action);
  }
  if(sheetReceipt&&clipped())shift=undefined;
  if(shift===undefined&&sheetReceipt&&!$('#session-menu')?.open){
   // Keep the live message. On a crowded phone show its status inside the ready crest.
   const crest=fixedCrestBounds();
   if(crest&&$('#sync-status').dataset.state==='ready'){
    message.classList.add(biography==='unsent'?'biography-draft-mark':'book-saved-check');
    const box=message.getBoundingClientRect();
    shift=[crest.right-box.right,crest.bottom-box.bottom];
   }
  }
  if(shift===undefined&&page==='spells'&&document.activeElement?.matches?.('[data-book-empty]')){
   // With enlarged type the filters and result can fill the viewport.
   const result=document.activeElement.closest('.panel');
   const priority=[...menuBounds,result.getBoundingClientRect(),...$$('#personal-spell-search button').map(b=>b.getBoundingClientRect())];
   shift=offset(4,priority)??offset(0,priority);
  }
  if(shift===undefined&&sheetHeadings.length){
   const interactive=controls.filter(rect=>!sheetHeadings.includes(rect));
   shift=offset(4,interactive)??offset(0,interactive);
  }
  if(shift===undefined&&page==='play'&&document.activeElement?.matches?.(consumablesFocusSelector))shift=offset(0);
  // In a short viewport keep the focused charge command clear before the read-only row.
  if(shift===undefined&&itemDetails.length)shift=offset(0,controls.filter(rect=>!itemDetails.includes(rect)));
  // A passive confirmation can cover a read-only label before it covers the restored button.
  if(shift===undefined&&page==='inventory'&&message.dataset.kind==='success'&&!message.querySelector('button')&&document.activeElement?.matches?.(inventoryAmountSelector)){
   const active=[document.activeElement.getBoundingClientRect(),...menuBounds];
   const row=document.activeElement.closest('.inventory-item');
   const facts=row?.querySelector('.inventory-item-facts');
   shift=offset(0);
   if(shift===undefined&&row)shift=offset(4,[row.getBoundingClientRect(),...menuBounds]);
   if(shift===undefined&&facts)shift=offset(4,[facts.getBoundingClientRect(),...active]);
   shift=shift??offset(6,active)??offset(0,active);
  }
  if(shift===undefined)message.classList.remove('workspace-notice-compact');
 }
 // A pending slot change must stay readable without scrolling through a
 // pointer-transparent notice. Prefer the full label wherever it fits.
 if(balance){
  const detail=balance.parentElement;
  if(shift===undefined||detail.scrollHeight>detail.clientHeight+1||detail.scrollWidth>detail.clientWidth+1){
   message.classList.add('slot-notice-short','workspace-notice-icon-only');
   // A translated notice can round past the shared edge of a spell picker.
   // Keep horizontal clearance even when vertical space requires zero gap.
   const padded=preferred.map(({left,right,top,bottom})=>({left:left-1,right:right+1,top,bottom}));
   // On a rotated tablet the keyboard can push the inventory heading
   // just below mid-screen. Use the gap beside it before hiding the balance.
   const filterTop=filter?Math.min(filter.getBoundingClientRect().top,bounds.bottom):0;
   const byHeading=()=>{
    if(filterTop<=bottom||!document.createRange)return;
    const range=document.createRange();
    const text=$$('#inventory-view, #inventory-page .inventory-count-bar > p').flatMap(node=>{
     range.selectNodeContents(node);
     return Array.from(range.getClientRects());
    });
    return offset(4,[...padded,...text],filterTop);
   };
   const compactOffset=()=>offset()??offset(0,padded)??(incomingSlot?byHeading():offset(0,padded,bounds.bottom));
   let compact=compactOffset();
   if(compact===undefined&&combatBar){
    // A very short landscape viewport may show only the resource bar.
    // Use its empty space without covering a counter or a menu trigger.
    const buttons=Array.from(combatBar.control.querySelectorAll('button,summary,input,select,.resource-group'))
     .map(button=>button.getBoundingClientRect()).filter(r=>r.width&&r.height);
    compact=offset(0,[...controls.filter(r=>r!==combatBar.rect),...buttons],bounds.bottom);
   }
   // Preserve the numbers before falling back to Undo alone. The sync
   // indicator and the full accessible label still carry the status.
   const fits=()=>detail.scrollWidth<=detail.clientWidth+1&&detail.scrollHeight<=detail.clientHeight+1;
   if(compact===undefined||!fits()){
    message.classList.add('slot-notice-tight');
    compact=compactOffset();
   }
   if(heroReceipt&&(message.dataset.castReceipt||message.dataset.checkReceipt==='true')&&(compact===undefined||!fits())){
    message.classList.add('summon-undo');
    compact=compactOffset()??besideSummon();
    if(compact===undefined||!fits()){
     message.classList.add('summon-undo-stack');
     compact=compactOffset()??besideSummon();
    }
   }
   if(compact!==undefined&&fits())shift=compact;
   else{
    message.classList.remove('summon-undo-stack','summon-undo','slot-notice-tight','slot-notice-short','workspace-notice-icon-only');
    shift=undefined;
   }
  }
 }
 // Keep the hero visible beside Undo when the item and its action cannot fit together.
 if(shift===undefined&&heroReceipt&&message.querySelector('#undo[data-item-receipt]')){
  message.classList.add('workspace-notice-icon-only','summon-undo');
  shift=besideSummon();
  if(shift===undefined){
   message.classList.add('summon-undo-stack');
   shift=besideSummon();
  }
  if(shift===undefined)message.classList.remove('workspace-notice-icon-only','summon-undo','summon-undo-stack');
 }
 if(shift===undefined&&message.querySelector('#undo')){
  message.classList.add('workspace-notice-action-only');
  shift=offset();
  if(shift===undefined){
   message.classList.add('workspace-notice-icon-only');
   shift=offset();
   if(shift===undefined&&(tightNoticePages.has(page)||$('#session-menu')?.open))shift=offset(0);
   // Wrapped captions leave usable space beside their shorter lines.
   // Try it before expanding the search over inventory results.
   if(shift===undefined&&inventoryUndo&&document.createRange){
    const range=document.createRange();
    const lines=inventoryLabels.flatMap(label=>{
     range.selectNodeContents(label);
     if(label.control)range.setEndBefore(label.control);
     return Array.from(range.getClientRects());
    });
    const padded=lines.map(({left,right,top,bottom})=>({left:left-4,right:right+4,top,bottom}));
    shift=offset(0,[...controls,...padded])??offset(0,[...controls,...lines]);
   }
   if(shift===undefined&&topUndo){
    bottom=bounds.bottom;
    shift=offset(undefined,preferred);
    if(shift===undefined&&(page==='play'||campaign||pending))shift=offset(0,preferred);
   }
   // A check can leave only the empty wallet column beside the summon.
   if(shift===undefined&&summonBand&&pendingPrompt)shift=besideSummon();
   if(shift===undefined&&(inventoryUndo||captions.length))shift=offset(0,controls);
   if(shift===undefined&&(spellDetails.size||pickers.size)){
    shift=spellUndoOffset(offset,controls,spellDetails,pickers,top,bottom);
   }
   if(shift===undefined&&page==='play'&&document.activeElement?.matches?.('[data-play-read="spell"]')){
    // In an extremely short viewport only clipped rows may have room left.
    // Prefer the focused description and all fully visible commands.
    const focused=document.activeElement.getBoundingClientRect();
    shift=offset(0,[focused,...menuBounds,...controls.filter(rect=>rect.top>=top&&rect.bottom<=bottom)]);
   }
   // A tall book card may fill the viewport. Keep its text and central tap target clear.
   if(shift===undefined&&topUndo&&page==='spells'&&focusedBookCard){
    const card=document.activeElement,rect=focusedBookCard;
    const centre=(rect.top+rect.bottom)/2;
    const occupied=[...controls.filter(r=>r!==rect),{left:rect.left,right:rect.right,top:centre-22,bottom:centre+22}];
    const range=document.createRange(),text=document.createTreeWalker(card,NodeFilter.SHOW_TEXT);
    while(text.nextNode()){
     range.selectNodeContents(text.currentNode);
     occupied.push(...range.getClientRects());
    }
    for(const image of card.querySelectorAll('img,svg'))occupied.push(image.getBoundingClientRect());
    shift=offset(4,occupied)??offset(0,occupied);
   }
   // A check can leave just one numeric row. Try the empty gap between
   // the caption and its input only after the whole label failed to fit.
   if(shift===undefined&&numberLabels.size&&document.createRange){
    shift=offset(0,sheetNumberObstacles(controls,numberLabels),bounds.bottom);
   }
   // A narrow journal or a campaign under a pending check may have no full gap.
   // Keep the focused action, menu and the centre of other commands accessible.
   if(shift===undefined&&topUndo&&(page==='journal'||campaign&&pending)){
    const centres=controls.map(r=>{
     const inset=Math.max(0,(r.right-r.left-44)/2);
     return {left:r.left+inset,right:r.right-inset,top:r.top,bottom:r.bottom};
    });
    shift=offset(0,[...menuBounds,document.activeElement.getBoundingClientRect(),...centres]);
   }
   // On a full-height menu the only free space may be beside the logo.
   // Prefer the active menu and Undo over controls on the page behind it.
   if(shift===undefined&&topUndo&&$('#session-menu')?.open)shift=offset(0,menuBounds);
   if(shift===undefined&&page==='hero'&&document.activeElement?.matches?.('[data-sheet-number], .hero-biography textarea')&&$('.hero-toolbar .profile-sections')){
    const field=document.activeElement;
    // Buttons scrolled out of the rail must not occupy the gap under the fixed menu.
    const bar=$('.hero-toolbar').getBoundingClientRect();
    const rail=$('.hero-toolbar .profile-sections').getBoundingClientRect();
    const safe=[...menuBounds,(field.closest('label')||field).getBoundingClientRect(),
     {left:rail.left,right:bar.right,top:bar.top,bottom:bar.bottom}];
    shift=offset(0,controls,bounds.bottom)??offset(3,safe,bounds.bottom)??offset(0,safe,bounds.bottom);
   }
   if(shift===undefined)message.classList.remove('workspace-notice-action-only','workspace-notice-icon-only');
  }
 }
 // A conflict notice ignores taps but can still hide the focused book filter.
 if((!shift||shift[1]>0)&&page==='spells'&&message.dataset.resourceNotice==='problem'&&
    document.activeElement?.matches?.(bookToolbarControls)){
  const compact=message.classList.contains('workspace-notice-compact');
  message.classList.add('workspace-notice-compact');
  const active=[...menuBounds,document.activeElement.getBoundingClientRect()];
  const toolbar=document.activeElement.closest('.book-toolbar').getBoundingClientRect();
  const protectedArea=[...menuBounds,toolbar];
  const above=offset(0,protectedArea,Math.min(bounds.bottom,toolbar.top-4));
  if(above)shift=above;
  else if(!shift)shift=offset(6,protectedArea,bounds.bottom)??offset(6,active,bounds.bottom)??offset(0,active,bounds.bottom);
  else if(!compact)message.classList.remove('workspace-notice-compact');
 }
 // A fixed question can take the entire upper half in landscape.
 if(pendingPrompt&&shift===undefined){
  // If only the menu can be kept clear, do not restore a clipped balance.
  if(heroReceipt&&balance&&message.dataset.checkReceipt==='true'&&clipped()){
   message.classList.add('summon-undo','slot-notice-short','workspace-notice-icon-only');
  }
  shift=offset(0,controls,bounds.bottom)??offset(0,menuBounds,bounds.bottom);
 }
 // On a short screen a passive receipt can overlap a row, but not the focused menu.
 if(shift===undefined&&page==='play'&&document.activeElement?.id==='session-menu-trigger'&&
    !message.querySelector('button'))shift=offset(0,menuBounds);
 if(shift===undefined&&page==='inventory'&&message.querySelector('.undo-status')&&document.activeElement?.matches?.(inventoryAmountSelector)){
  // When the whole short viewport is occupied, keep the restored focus readable.
  message.classList.add('inventory-undo-compact');
  shift=offset(0,[document.activeElement.getBoundingClientRect(),...menuBounds]);
 }
 if(shift?.some(Boolean)){
  const base=getComputedStyle(message).transform;
  // Preserve CSS centering while applying clearance with the long-supported transform property.
  const offset='translate('+shift[0]+'px, '+shift[1]+'px)';
  message.style.setProperty('transform',base&&base!=='none'?offset+' '+base:offset);
 }
 return shift!==undefined;
}
function scheduleWorkspaceNotice(){
 if(workspaceNoticeFrame||page==='campaign')return;
 if(!workspaceNoticeVisible()){
  const message=$('#toast');
  if(message?.classList?.contains?.('show')){syncResourceOwner(message);resetWorkspaceNoticeLayout(message);}
  return;
 }
 workspaceNoticeFrame=requestAnimationFrame(()=>{
  workspaceNoticeFrame=0;
  if(page!=='campaign')positionWorkspaceNotice();
 });
}
let toastTimer,toastVersion=0,dismissBookNotice,returnToastFocus,toastFocusEntry,undoTabFocus;
function resetUndoTabFocus(){
 undoTabFocus=null;
 $('#quick-state [data-resource-undo-focus]')?.removeAttribute('data-resource-undo-focus');
}
function rememberToastFocus(event){
 const target=event.relatedTarget;
 if(target?.isConnected&&target!==document.body&&!$('#toast').contains(target)){
  toastFocusEntry={target,routeVersion,context:SkazStorage.contextKey()};
 }
}
$('#toast').addEventListener('focusin',rememberToastFocus);
// A cast confirmation closes immediately after the toast is created. Keep
// the original action, never the submit button inside the closing dialog.
function castUndoOrigin(id,dialog){
 if(!id||page!=='play')return null;
 let source=document.activeElement;
 if(dialog.open){
  const previous=workspaceDialogTrigger;
  if(!previous||previous.route!==routeVersion||previous.context!==SkazStorage.contextKey()||
     !dialog.querySelector?.('#play-cast-form'))return null;
  source=previous.trigger;
 }
 return source?.isConnected&&!source.disabled&&source.dataset?.playCast===id?source:null;
}
// Only update the matching live notice. Replacing the toast loses Undo focus and restarts its timer.
function confirmResourceNotice(acknowledged){
 const notice=$('#toast');
 if(!notice?.matches?.('.show')||notice.dataset.resourceNotice!=='pending'||!acknowledged.has(notice.dataset.resourceMutation))return;
 notice.dataset.resourceNotice='saved';
 for(const status of notice.querySelectorAll('[data-resource-status]')){
  const receipt=status.parentElement;
  const saved=receipt.dataset.alternate;
  receipt.dataset.alternate=status.textContent;
  status.textContent=saved;
 }
 const short=notice.querySelector('.undo-short');
 if(short){
  const narrow=notice.querySelector('[data-resource-owner]')?.textContent||document.activeElement?.matches?.('[data-play-cast]');
  short.textContent=narrow?'Отме\u00adнено':'Отменено';
 }
 const icon=notice.querySelector('.slot-notice-balance [data-ui-icon]');
 if(icon){
  icon.dataset.uiIcon='saved';
  icon.innerHTML=SkazIcons.markup('saved');
 }
 scheduleWorkspaceNotice();
}
function toast(text,undo,{resourceMutationId=null,error=false,dismissible=false,persistent=false,inDialog=false,dialogTop=false,workspaceTop=false,dialogAction=null,castUndoId=null,spentItemId=null,itemReceipt=null,undoControl=null,resourceUndo=false,resourceProblem=false,queuedUndo=false,checkReceipt=false,receiptLabel=null,slotBalance=null,bookSaved=false,biographyStatus=''}={}){
 const notification=$('#toast'),dialog=$('#dialog');
 releaseNumberNotice?.();
 dismissBookNotice=null;
 dismissBiographyConflict=null;
 clearTimeout(toastTimer);
 resetDialogNoticePosition(notification);
 returnToastFocus?.();
 resetUndoTabFocus();
 toastFocusEntry=null;
 if(inDialog&&dialog.open){
  if(notification.parentElement!==dialog)dialog.append(notification);
  if(dialogTop&&dialogAction&&dialog.contains(dialogAction))dialogNoticeAnchor=dialogAction;
 }else if(notification.parentElement===dialog)dialog.after(notification);
 const version=++toastVersion;
 const castOrigin=undo&&castUndoOrigin(castUndoId,dialog);
 const spentOrigin=undo&&spentItemId&&page==='play'&&!dialog.open&&
  (document.activeElement?.dataset?.playSpend===spentItemId||
   // A confirmed retry replaces its menu button and restores focus to the trigger.
   (document.activeElement?.id==='session-menu-trigger'&&$('#session-menu')?.open)||
   document.activeElement?.matches?.('#play-consumables-title, #play-prepare-inventory'));
 const quickOrigin=castOrigin||spentOrigin||undoControl;
 const trigger=castOrigin||document.activeElement,openedRoute=routeVersion,openedContext=SkazStorage.contextKey();
 const magicSlots=resourceUndo&&page==='spells';
 const editingBook=target=>magicSlots&&target?.isConnected&&target.form?.id==='personal-spell-search'&&
  target.matches('input,select');
 const resourceFocus=!undo?null:magicSlots
  ?trackerPosition(trigger?.closest?.('#magic-slot-balances .resource-dots button'))
  :quickResourceFocus();
 const resourceTarget=()=>quickResourceTarget($(magicSlots?'#magic-slot-balances':'#quick-state'),resourceFocus);
 const sameScope=()=>openedRoute===routeVersion&&openedContext===SkazStorage.contextKey();
 returnToastFocus=()=>{
  if(openedContext!==SkazStorage.contextKey()||!notification.contains(document.activeElement))return;
  const sameRoute=openedRoute===routeVersion;
  // A player can start editing the book filters before undoing a slot change.
  // Resume that edit instead of scrolling back to the original slot.
  const entry=toastFocusEntry;
  if(magicSlots&&sameRoute&&entry?.routeVersion===routeVersion&&entry.context===openedContext&&
    editingBook(entry.target)){
   entry.target.focus({preventScroll:true});
   if(document.activeElement===entry.target)return entry.target;
  }
  if(sameRoute&&trigger&&trigger!==document.body&&!notification.contains(trigger)){
   const target=undoControl?undoControl():trigger.isConnected?trigger:resourceTarget();
   target?.focus({preventScroll:true});
   if(target&&document.activeElement===target)return target;
  }
  // The submit button can remain connected inside a closed dialog.
  if(entry?.routeVersion===routeVersion&&entry.context===openedContext&&entry.target.isConnected){
   // Rotation can hide the original navigation rail while Undo has focus.
   let target=entry.target;
   if(target.matches?.(workspaceNavButtons)&&!target.getClientRects().length){
    target=visibleWorkspaceNavigation(target,target.getAttribute('aria-current')==='page')??target;
   }
   focusTracker(target,target.matches?.(magicTrackerSelector)&&visibleSectionTop(target)===null);
   if(document.activeElement===target)return target;
  }
  if(sameRoute)return;
  const main=$('#main');
  main?.focus({preventScroll:true});
  return main;
 };
 const hide=()=>{
  releaseNumberNotice?.();
  dismissBookNotice=null;
  dismissBiographyConflict=null;
  const target=returnToastFocus();
  returnToastFocus=null;
  resetUndoTabFocus();
  toastFocusEntry=null;
  notification.classList.remove('show');
  resetDialogNoticePosition(notification);
  resetWorkspaceNoticeLayout(notification);
  if(page==='campaign')SkazCampaign.scheduleNotice();
  return target;
 };
 let used=false;
 notification.dataset.kind=error?'error':'success';
 notification.dataset.biographyStatus=biographyStatus;
 notification.dataset.bookSaved=String(bookSaved&&!error&&!undo&&!persistent&&!dismissible);
 notification.dataset.persistent=String(persistent);
 notification.dataset.resourceMutation=resourceMutationId||'';
 notification.dataset.castReceipt=castUndoId?'true':'';
 notification.dataset.reviewReceipt=receiptLabel?'true':'';
 notification.dataset.itemReceipt=itemReceipt?'true':'';
 notification.dataset.checkReceipt=checkReceipt?'true':'';
 notification.dataset.resourceNotice=resourceMutationId?'pending':resourceProblem?'problem':'';
 notification.dataset.position=(workspaceTop||checkReceipt||resourceProblem||inDialog&&dialogTop||undo&&!error&&!persistent&&!inDialog)?'top':'default';
 const undoMarkup='<button id="undo" title="Отменить" aria-label="Отменить"><span class="toast-undo-label">Отменить</span><span class="toast-undo-icon" data-ui-icon="undo" aria-hidden="true"></span></button>';
 const detail=esc(text)+(resourceMutationId?' · <span class="resource-receipt" data-alternate="сохранено"><span data-resource-status>в очереди</span></span>':'');
 const shortReceipt=itemReceipt?(undo?'−1 шт.':'+1 шт.'):queuedUndo?'<span data-ui-icon="pending"></span>Отмена':esc(receiptLabel||'');
 const glyph=queuedUndo?'<span class="undo-glyph" aria-hidden="true"><span data-ui-icon="undo"></span><span data-ui-icon="pending"></span><span data-ui-icon="saved"></span></span>':'';
 const body=slotBalance?`<span class="slot-notice-detail">${detail}</span><span class="slot-notice-balance" aria-hidden="true"><span data-ui-icon="pending"></span>${esc(slotBalance)}</span>`:shortReceipt?`<span class="undo-detail">${detail}</span><span class="undo-short" aria-hidden="true">${shortReceipt}</span>${glyph}`:detail;
 const receipt=biographyStatus
  ?`<span class="biography-detail">${body}</span><span class="biography-short" aria-hidden="true">${biographyStatus==='saved'?'Сохранено':'Черновик'}</span>`
  :body;
 const owner=resourceUndo||itemReceipt?'<span data-resource-owner></span>':'';
 notification.innerHTML=`<span${shortReceipt?' class="undo-status"':''}${persistent||dialogTop?' tabindex="0"':''}>${owner}${receipt}</span>${undo?undoMarkup:''}`;
 if(itemReceipt&&undo)notification.querySelector('#undo').dataset.itemReceipt=itemReceipt;
 notification.classList.add('show');
 positionDialogNotice();
 if(workspaceNoticeVisible())positionWorkspaceNotice();
 else {if(resourceUndo||itemReceipt)syncResourceOwner(notification);resetWorkspaceNoticeLayout(notification);}
 if(page==='campaign')SkazCampaign.scheduleNotice();
 if(undo){
  const action=$('#undo');
  // The notice may expire or be replaced while the finger is still down.
  action.addEventListener('touchend',guardWorkspaceTouch,{passive:false});
  if((quickOrigin||resourceUndo&&resourceFocus)&&notification.dataset.position==='top'){
   let enteredFromResource=false,heldGroup;
   const releaseGroup=()=>{
    heldGroup?.removeAttribute('data-resource-undo-focus');
    heldGroup=null;
    enteredFromResource=false;
   };
   action.addEventListener('blur',()=>queueMicrotask(releaseGroup));
   undoTabFocus=event=>{
    if(event.defaultPrevented||event.ctrlKey||event.metaKey||event.altKey||dialog.open||
      version!==toastVersion||!sameScope())return;
    const origin=undoControl?undoControl():trigger.isConnected&&!trigger.disabled?trigger:quickOrigin?null:resourceTarget();
    if(!origin)return;
    const active=document.activeElement;
    if(active===origin&&!event.shiftKey){
     // An exhausted resource can become hidden as soon as focus leaves its group.
     heldGroup=magicSlots?null:origin.closest?.('.resource-group');
     heldGroup?.setAttribute('data-resource-undo-focus','');
     action.focus({preventScroll:true});
     enteredFromResource=document.activeElement===action;
     if(enteredFromResource)event.preventDefault();
     else releaseGroup();
    }else if(active===action&&enteredFromResource){
     // Continue normal tab order from the original resource after the floating action.
     enteredFromResource=false;
     origin.focus({preventScroll:true});
     if(event.shiftKey&&document.activeElement===origin){
      event.preventDefault();
      revealWorkspaceResource(origin);
     }
    }
   };
  }
  action.onclick=()=>{
   if(used||version!==toastVersion)return;
   used=true;
   clearTimeout(toastTimer);
   let target=hide();
   closeSessionMenuForAction();
   action.disabled=true;
   const result=undo();
   // Undo can bring back a numeric control that disappeared when the action settled.
   if((quickOrigin||resourceFocus)&&target&&sameScope()){
    if(resourceFocus&&!trigger.isConnected&&!editingBook(target)){
     const active=document.activeElement;
     const restored=resourceTarget();
     if(active===target||active===document.body)restored?.focus({preventScroll:true});
     target=restored;
    }
    revealWorkspaceResource(target);
   }
   return result;
  };
 }
 if(!persistent)toastTimer=setTimeout(()=>{
  if(version!==toastVersion)return;
  toastVersion++;
  const target=hide();
  // Undo can expire after rotation while its original button is off screen.
  if(target&&sameScope()&&(quickOrigin||resourceFocus))revealWorkspaceResource(target);
 },undo?12000:5000);
 const dismiss=()=>{
  if(version!==toastVersion)return;
  clearTimeout(toastTimer);
  toastVersion++;
  hide();
 };
 if(notification.dataset.bookSaved==='true')dismissBookNotice=dismiss;
 if(dialogTop||dismissible)return dismiss;
}
function canChange(allowed=SkazStorage.editable()){
 if(allowed)return true;
 const message='Сначала обнови игру или заверши сохранение. Введённые данные остаются в форме.';
 if($('#dialog').open){
  let warning=document.getElementById('blocked-form-message');
  if(!warning){warning=document.createElement('p');warning.id='blocked-form-message';warning.className='notice';warning.setAttribute('role','alert');$('#dialog-content').append(warning);}
  warning.textContent=message;warning.scrollIntoView({block:'nearest',behavior:'instant'});
 }else toast(message);
 return false;
}
async function change(label,fn,{undoable=true,confirmedProfileRest=false,zeroHpRest=false,undoControl=null}={}){
  if(!canChange()){render();return}
  const before=structuredClone(state);
  const contextBefore=SkazStorage.contextKey();
  try{
    fn();
    if(undoable&&before.concentration!==state.concentration&&state.concentrationChecks)state.concentrationChecks=[];
    if(state.deathSaves&&state.hp>0)state.deathSaves={successes:0,failures:0,status:'alive'};
    const next=structuredClone(state);
    state=before;
    const result=await SkazStorage.commit(next,label,undefined,{confirmedProfileRest,zeroHpRest});
    state={...(result?.state||next),theme:state.theme};
    if(!confirmedProfileRest||!result)render();
    const savedKey=SkazStorage.snapshotKey();
    const undo=undoable&&contextBefore===SkazStorage.contextKey()?()=>{if(contextBefore!==SkazStorage.contextKey())return toast('Эта отмена относится к другой игре');if(savedKey!==SkazStorage.snapshotKey())return toast('Игра изменилась. Эта отмена больше недоступна');return change('Отмена: '+label,()=>{state={...structuredClone(before),...(next.conditions!==undefined?{conditions:SkazConditions.validate(before.conditions)}:{}),theme:state.theme}},{undoable:false})}:undefined;
    toast(label,undo,{undoControl});
  }catch(error){state=before;render();toast('Не сохранено: '+error.message)}
}
function log(title,text='',kind='Изменение'){text=state.profile.name+': '+text;((SkazStorage.can?.('shared')??true)?state.journal:state.notes).push({title,text,kind,at:Date.now(),time:new Date().toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'})})}
function resourceNotice(kind,label,before,after,undo){
 const prefix=undo?'Отмена: ':'';
 if(kind==='health')return prefix+label;
 const separator=kind==='charges'?' · заряды ':': ';
 return prefix+label+separator+before+' → '+after;
}
// The strip or the rail can be replaced as the write settles. Use the same
// return path as item charges, but only for the hero who opened the dialog.
function healthUndoControl(){
 const origin=workspaceDialogTrigger;
 const id=origin?.trigger?.id;
 if((id!=='rest'&&id!=='workspace-health')||!$('#dialog').open)return null;
 return ()=>{
  if(origin.route!==routeVersion||origin.context!==SkazStorage.contextKey())return null;
  if(page==='play'&&SkazPlay.summonActive())return null;
  const control=document.getElementById(id);
  return control&&!control.disabled&&control.getClientRects().length?control:null;
 };
}
function resourceAction(resource,delta,label,undoable=true,targetMutationId,{chargeControl,oldAgreement}={}){
 const context=SkazStorage.contextKey();
 try{
  const command=SkazStorage.resourceDelta(resource,delta,SkazStorage.snapshotKey(),targetMutationId),generation=SkazStorage.resourceGeneration();
  const health=resource.kind==='health'?SkazHealth.project(command.before,command.maximum,command.resource.temporaryBefore,command.resource,delta,command.resource.concentrationBefore,command.resource.checksBefore,command.mutationId):null;
  const after=health?health.hp:resource.kind==='hp'?Math.max(0,Math.min(command.maximum,command.before+delta)):command.before+delta,actual=after-command.before;
  const inverse=health?{kind:'health',operation:'restore',temporaryBefore:health.tempHp,hpAfter:command.before,tempAfter:resource.temporaryBefore,concentrationBefore:health.concentration,concentrationAfter:command.resource.concentrationBefore,checksAfter:command.resource.checksBefore||[],deathAfter:command.resource.deathBefore}
   :resource.kind==='charges'&&oldAgreement?{...resource,agreement:oldAgreement}:resource;
  const undo=undoable&&(actual||health&&(health.tempHp!==resource.temporaryBefore||health.concentration!==resource.concentrationBefore||JSON.stringify(health.concentrationChecks||[])!==JSON.stringify(command.resource.checksBefore||[])||JSON.stringify(health.deathSaves)!==JSON.stringify(command.resource.deathBefore)))?()=>{if(context!==SkazStorage.contextKey()||generation!==SkazStorage.resourceGeneration())return toast('После этого были другие действия. Открой историю для сверки');resourceAction(inverse,health?1:-actual,label,false,command.mutationId);}:undefined;
  const notice=resourceNotice(resource.kind,label,command.before,after,Boolean(targetMutationId));
  // Passing one check can leave another question open. Undo restores the original queue.
  const absorbed=health&&['damage','critical-damage'].includes(resource.operation)&&health.tempHp<resource.temporaryBefore;
  const checkReceipt=Boolean(health?.concentrationChecks?.length&&(targetMutationId||resource.operation==='pass'||absorbed));
  let slotBalance=null;
  if(undo){
   if(absorbed&&actual===0)slotBalance='Врем. '+resource.temporaryBefore+' → '+health.tempHp;
   else if(checkReceipt&&resource.operation==='pass')slotBalance='Пройдена';
   else if(resource.kind==='slot'||resource.kind==='counter'&&SkazStorage.isSpellSlotCounter?.(resource.counterId))slotBalance=command.before+' → '+after;
   else if(resource.kind==='charges')slotBalance='Заряды '+command.before+' → '+after;
   else if(health?.concentrationChecks?.length&&actual<0)slotBalance='Хиты '+command.before+' → '+after;
  }
  const undoControl=undo&&resource.kind==='health'?healthUndoControl():chargeControl;
  toast(notice,undo,{resourceMutationId:command.mutationId,resourceUndo:true,queuedUndo:Boolean(targetMutationId),checkReceipt,undoControl,slotBalance});return true;
 }catch(error){toast(error.message,undefined,{error:true,persistent:true});return false;}
}
const healthRecent=new Map();
function hpDialog(heal=false,critical=false){
 if(state.deathSaves?.status==='dead')return toast('Обычное лечение не воскрешает погибшего');
 const openedKey=SkazStorage.snapshotKey(),context=(typeof SkazAccount==='undefined'?'local':SkazAccount.userId||'local')+':'+SkazStorage.contextKey(),old=state.hp;
 let temporary=false,resistance=false,vulnerability=false,submitted=false;const recent=healthRecent.get(context)||[];
 modal('<div class="hp-entry" data-fit-dialog-viewport><div class="overline" data-dialog-sticky="top"><span class="hp-caption">ЗДОРОВЬЕ · </span>'+old+'/'+state.maxHp+'</div><h2 id="hp-title">'+ (heal?'Восстановить хиты':'Получить урон')+'</h2><div class="hp-tabs" role="group" aria-label="Операция здоровья"><button id="hp-damage">Урон</button><button id="hp-heal">Лечение</button><button id="hp-temporary">Временные</button></div><label id="hp-label" for="hp-value">'+(heal?'Количество лечения':'Итоговый урон после всех эффектов')+'</label><input id="hp-value" type="number" inputmode="numeric" min="1" max="999" value="" autocomplete="off"><div id="hp-factors" class="hp-factors" role="group" aria-label="Модификатор урона"><button id="hp-half">Сопротивление ÷2</button><button id="hp-double">Уязвимость ×2</button></div><p id="hp-preview" aria-live="polite">Введи количество</p><div id="hp-bar" class="hp-preview-bar" aria-hidden="true"></div><p id="hp-concentration" class="hp-concentration" aria-live="polite"></p><div class="hp-keypad">'+['1','2','3','4','5','6','7','8','9','⌫','0','+5'].map(key=>'<button type="button" data-hp-key="'+key+'" aria-label="'+(key==='⌫'?'Удалить последнюю цифру':key)+'">'+(key==='⌫'?'<span data-ui-icon="backspace"></span>':key)+'</button>').join('')+'</div><div class="hp-recent" role="group" aria-label="Недавние значения">'+recent.map(n=>'<button type="button" data-hp-recent="'+n+'">'+n+'</button>').join('')+'</div><div class="dialog-actions" data-dialog-sticky="bottom"><button class="primary" id="apply-hp" disabled>Применить</button></div></div>',{revealFocusOnResize:true});
 const field=$('#hp-value'),apply=$('#apply-hp'),preview=$('#hp-preview');
 const value=()=>Number(field.value),valid=()=>Number.isInteger(value())&&value()>=(temporary?0:1)&&value()<=999&&field.value!=='';
 const amount=()=>heal||temporary?value():Math.floor(value()/(resistance?2:1))*(vulnerability?2:1);
 const result=()=>SkazHealth.project(old,state.maxHp,state.tempHp||0,{kind:'health',operation:temporary?'temporary':heal?'heal':critical?'critical-damage':'damage',temporaryBefore:state.tempHp||0,concentrationBefore:state.concentration,deathBefore:SkazHealth.deathState(state.hp,state.deathSaves)},amount());
 const update=()=>{
  const ok=valid(),n=amount(),projection=ok&&(n||temporary)?result():{hp:old,tempHp:state.tempHp||0},next=projection.hp,excess=temporary?0:heal?Math.max(0,old+n-state.maxHp):Math.max(0,n-old-(state.tempHp||0));
  apply.disabled=!ok||(!n&&!temporary)||submitted;
  preview.textContent=ok?(temporary?'Временные: '+(state.tempHp||0)+' → '+projection.tempHp+' · не складываются':old+' → '+next+' хитов'+((state.tempHp||0)?' · временные '+state.tempHp+' → '+projection.tempHp:''))+(projection.deathSaves?.status==='dead'?' · Погиб':next===0?' · Без сознания':'')+(excess?' · '+(heal?'Сверх максимума: ':'Урон сверх оставшихся хитов: ')+excess:''):'Введи целое число от '+(temporary?'0':'1')+' до 999';
  apply.textContent=ok?(temporary?'Заменить временные на '+n:'Применить '+(heal?'+':'−')+n):'Применить';
  field.min=temporary?'0':'1';$('#hp-title').textContent=temporary?'Временные хиты':heal?'Восстановить хиты':critical?'Критический урон':'Получить урон';$('#hp-label').textContent=temporary?'Новый запас (можно оставить прежний, закрыв окно)':heal?'Количество лечения':'Урон одного типа до сопротивления и уязвимости';
  $('#hp-damage').setAttribute('aria-pressed',String(!heal&&!temporary));$('#hp-heal').setAttribute('aria-pressed',String(heal&&!temporary));$('#hp-temporary').setAttribute('aria-pressed',String(temporary));$('#hp-factors').hidden=heal||temporary;
  $('#hp-half').setAttribute('aria-pressed',String(resistance));$('#hp-double').setAttribute('aria-pressed',String(vulnerability));
  const scale=state.maxHp+Math.max(state.tempHp||0,projection.tempHp);
  $('#hp-bar').innerHTML='<i style="width:'+100*Math.min(old,ok?next:old)/scale+'%"></i>'+(ok&&next!==old?'<i class="'+(heal?'hp-gained':'hp-lost')+'" style="width:'+100*Math.abs(next-old)/scale+'%"></i>':'')+(projection.tempHp?'<i class="hp-temporary" style="width:'+100*projection.tempHp/scale+'%"></i>':'');
  const stats=SkazStorage.stats?.(),sheet=SkazStorage.sheet?.();
  const bonus=stats?SkazCharacterSheet.abilityFacts(stats,sheet,SkazStorage.classSaveBenefits?.()).abilities.con.save:null;
  $('#hp-concentration').textContent=!heal&&!temporary&&state.concentration&&ok&&n?(next===0?'При 0 хитов концентрация «'+state.concentration+'» завершится.':'Концентрация «'+state.concentration+'»: Телосложение Сл '+SkazHealth.concentrationDC(n)+(bonus!==null?' · твой бонус '+(bonus>=0?'+':'')+bonus:'')+'. После урона проверь концентрацию.') :'';
 };
 for(const [id,mode] of [['#hp-damage',false],['#hp-heal',true]])$(id).onclick=()=>{heal=mode;temporary=false;resistance=false;vulnerability=false;update();};
 $('#hp-temporary').onclick=()=>{temporary=true;resistance=false;vulnerability=false;update();};
 $('#hp-half').onclick=()=>{resistance=!resistance;update();};$('#hp-double').onclick=()=>{vulnerability=!vulnerability;update();};
 field.oninput=update;
 $$('[data-hp-key]').forEach(button=>button.onclick=()=>{const key=button.dataset.hpKey;field.value=key==='⌫'?field.value.slice(0,-1):key==='+5'?String(Math.min(999,(Number(field.value)||0)+5)):(field.value+key).slice(0,3);update();});
 $$('[data-hp-recent]').forEach(button=>button.onclick=()=>{field.value=button.dataset.hpRecent;update();});
 field.onkeydown=event=>{if(event.key==='Enter'){event.preventDefault();if(!event.repeat)return apply.onclick();}};
 apply.onclick=()=>{
  if(submitted)return;
  if(!valid()||(!amount()&&!temporary)){update();return;}
  if(openedKey!==SkazStorage.snapshotKey()){toast('Игра изменилась. Открой ввод здоровья заново');return;}
  if(SkazStorage.resourceDelta&&location.protocol!=='file:'?!SkazStorage.canResource():!canChange())return;
  const n=amount(),projection=result(),next=projection.hp;
  const concentration=!heal&&!temporary&&state.concentration?(next===0?' · Концентрация завершена':' · Проверь концентрацию: Телосложение Сл '+SkazHealth.concentrationDC(n)):'';
  const shield=state.tempHp||0;
  const label=temporary?'Временные '+shield+' → '+projection.tempHp
   :!heal&&projection.tempHp<shield?'Урон '+n+' · временные '+shield+' → '+projection.tempHp+(old!==next?' · хиты '+old+' → '+next:'')
   :(heal?'+':'−')+n+' хитов · '+old+' → '+next;
  const remember=()=>{healthRecent.set(context,[value(),...recent.filter(x=>x!==value())].slice(0,3));if(healthRecent.size>50)healthRecent.delete(healthRecent.keys().next().value);submitted=true;apply.disabled=true;};
  if(SkazStorage.resourceDelta&&location.protocol!=='file:'){const applyHealth=()=>{if(resourceAction({kind:'health',operation:temporary?'temporary':heal?'heal':critical?'critical-damage':'damage',temporaryBefore:state.tempHp||0,concentrationBefore:state.concentration},n,label+concentration)){remember();closeModal();}};if(projection.deathSaves?.status==='dead')confirmDeath(applyHealth,openedKey);else applyHealth();return;}
  const applyDemo=()=>{remember();closeModal();return change(label+concentration,()=>{Object.assign(state,projection);log(temporary?'Временные хиты':heal?'Лечение':'Получен урон',old+' → '+next+' хитов');});};if(projection.deathSaves?.status==='dead')return confirmDeath(applyDemo,openedKey);return applyDemo();
 };
 update();
}

function openSpell(id){const s=spells.find(s=>s.id===id);if(!s)return;modal(`<div class="overline">${s.level?s.level+' КРУГ':'ЗАГОВОР'} · ${s.school}</div><h2>${s.name}</h2><p>${s.en} · D&D 5e 2014</p><div class="detail-grid"><div><small>ВРЕМЯ</small><strong>${s.time}</strong></div><div><small>ДИСТАНЦИЯ</small><strong>${s.range}</strong></div><div><small>ДЛИТЕЛЬНОСТЬ</small><strong>${s.duration}</strong></div><div><small>КОНЦЕНТРАЦИЯ</small><strong>${s.conc?'Да':'Нет'}</strong></div></div><p>${s.effect}</p>${(SkazStorage.manualStats?.()||SkazStorage.sheet?.())?'<p>Демо-применение отключено для ручного листа. Используй заклинания из каталога и внеси итоговый результат вручную.</p>':''}${s.known?`${s.level?`<label for="cast-level">Использовать ячейку</label><select id="cast-level">${[1,2,3].filter(l=>l>=s.level).map(l=>`<option value="${l}" ${state.slots[l]===0?'disabled':''}>${l} круг · осталось ${state.slots[l]}</option>`).join('')}</select>`:''}${id==='word'?`<label for="heal-target">Цель лечения</label><select id="heal-target"><option value="ally">Союзник — записать применение</option><option value="self">${esc(state.profile.name)} — применить лечение</option></select>`:''}${s.conc&&state.concentration?`<p class="red">Текущая концентрация «${esc(state.concentration)}» завершится при применении.</p>`:''}<div class="dialog-actions"><button class="primary" id="cast-spell" ${(SkazStorage.manualStats?.()||SkazStorage.sheet?.())||s.level&&![1,2,3].some(l=>l>=s.level&&state.slots[l]>0)?'disabled':''}>${s.level?'Применить заклинание':'Применить заговор'}</button></div>`:`<div class="notice">${esc(state.profile.name)} не знает это демонстрационное заклинание. Оно доступно для ознакомления.</div>`}`);if($('#cast-spell'))$('#cast-spell').onclick=()=>{if(SkazStorage.manualStats?.()||SkazStorage.sheet?.())return toast('Для ручного листа используй заклинания из каталога');const level=s.level?Number($('#cast-level').value):0;if(s.level&&(!level||!state.slots[level])){toast('Нет доступной ячейки');return}const self=id==='word'&&$('#heal-target').value==='self';if(!canChange())return;closeModal();let result='';change(s.name+' — применено',()=>{if(level)state.slots[level]--;if(s.conc)state.concentration=s.name;if(self){let total=4;for(let i=0;i<level;i++)total+=1+Math.floor(Math.random()*4);let old=state.hp;state.hp=Math.min(state.maxHp,state.hp+total);result=`Лечение ${total}: ${old} → ${state.hp} хитов. `}log(s.name,result+(level?`Потрачена ячейка ${level} круга.`:'Ячейка не требуется.')+(s.conc?' Концентрация активна.':''),'Магия')})}}
function acceptEvent(id,amount){const e=events.find(e=>e.id===id);if(!e||!pending().some(e=>e.id===id))return;change('Событие добавлено в журнал',()=>{state.accepted.push(id);state.eventEdits[id]=amount;if(id==='gold'){state.gold+=amount??25;log(`Награда: ${amount??25} зм`,e.source,'Из разговора')}else if(id==='damage'){let old=state.hp;Object.assign(state,SkazHealth.project(state.hp,state.maxHp,state.tempHp||0,{operation:'damage',temporaryBefore:state.tempHp||0,concentrationBefore:state.concentration},amount??7));log(`Получен урон: ${amount??7}`,`${old} → ${state.hp} хитов. ${e.source}`,'Из разговора')}else log(e.title,e.source,'Зацепка')})}
function endConcentration(expected,key){
 if(key!==SkazStorage.snapshotKey() || !expected || state.concentration!==expected)return toast('Концентрация или игра изменились. Проверь текущий лист.');
 return change('Концентрация завершена: '+expected,()=>{state.concentration=null;});
}
function quickNote(){
 const queued=location.protocol!=='file:'&&typeof SkazStorage.resourceDelta==='function';
 const noteContext=()=>queued
  ?workspaceMemoryScope()
  :SkazStorage.snapshotKey();
 const key=noteContext();
 let submitted=false;
 modal('<section class="quick-note-entry" data-fit-dialog-viewport data-safe-entry><h2 id="quick-note-title">Личная заметка</h2><label for="quick-note-body">Что запомнить</label><textarea id="quick-note-body" maxlength="2000" placeholder="Enter — сохранить, Shift+Enter — новая строка"></textarea><p class="small">Запись сохранится в личных заметках героя. Общий журнал не меняется.</p><button id="quick-note-save" class="primary">Сохранить заметку</button></section>',{revealFocusOnResize:true});
 const submit=()=>{
  if(submitted)return;
  if(key!==noteContext())return toast('Игра изменилась. Скопируй текст и открой заметку заново.');
  const text=$('#quick-note-body').value.trim();
  if(!text)return toast('Напиши текст заметки');
  if(!canChange(queued?SkazStorage.canResource():SkazStorage.editable()))return;
  const now=new Date();
  try{
   const note=SkazPersonalNote.entry({text,at:now.getTime(),time:now.toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit',hourCycle:'h23'})});
   const command=queued?SkazStorage.resourceDelta({kind:'note',text:note.text,at:note.at,time:note.time},1,SkazStorage.snapshotKey()):null;
   submitted=true;
   closeModal();
   if(queued)return toast('Личная заметка',undefined,{workspaceTop:true,resourceMutationId:command.mutationId});
   return change('Личная заметка сохранена',()=>state.notes.push(note));
  }catch(error){
   toast(error.message,undefined,{error:true,persistent:true});
  }
 };
 $('#quick-note-save').onclick=submit;
 const body=$('#quick-note-body');
 body.onkeydown=event=>{
  if(event.key!=='Enter'||event.shiftKey||event.isComposing)return;
  event.preventDefault();
  if(!event.repeat)return submit();
 };
 body.focus();
}
function addNote(map=false){
 const key=SkazStorage.snapshotKey();
 modal(`
  <section data-fit-dialog-viewport data-safe-entry>
  <div class="overline">${map?esc(places[place].title):'ЛИЧНЫЙ ЖУРНАЛ'}</div>
  <h2 id="journal-note-title">${map?'Заметка о месте':'Запомнить важное'}</h2>
  <label for="note-body">Текст заметки</label>
  <textarea id="note-body" maxlength="2000" placeholder="Что важно не забыть…"></textarea>
  <div class="dialog-actions"><button class="primary" id="save-note">Сохранить</button></div>
  </section>`,{revealFocusOnResize:true});
 $('#save-note').onclick=()=>{
  const text=$('#note-body').value.trim();
  if(!text)return toast('Напиши текст заметки');
  if(!map&&key!==SkazStorage.snapshotKey()){
   return toast('Игра изменилась. Скопируй текст и открой заметку заново.',undefined,{error:true,persistent:true});
  }
  if(!canChange())return;
  closeModal();
  change('Заметка сохранена',()=>{
   if(map)state.mapNotes.push({place,text});
   else state.notes.push({title:'Моя заметка',text,at:Date.now(),time:new Date().toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'})});
  });
 };
}
document.addEventListener('click',e=>{
 const link=e.target.closest('.profile-sections a, .book-cast-link[href="#play"]');
 if(!link||e.defaultPrevented||e.button!==0||e.ctrlKey||e.metaKey||e.shiftKey||e.altKey)return;
 e.preventDefault();
 const target=link.hash.slice(1);
 if(target===page)return;
 const scrollTop=window.scrollY;
 const entry=displayedWorkspaceEntry;
 pushWorkspaceHistory(link.hash);
 if(target==='play'){
  SkazPlay.returnToCasting();
  castingOrigin={entry,scope:workspaceMemoryScope(),width:window.innerWidth,height:window.innerHeight};
  return;
 }
 go(target,null,{scrollTop});
});
document.addEventListener('click',e=>{
 if(quickResourcePress)deferQuickResourceRelease(0);
 const b=e.target.closest('button,a');if(!b||b.disabled||SkazCharacterSheet.suppressTrackerClick(e))return;
 if(b.classList?.contains?.('concentration-fold')){
  setConcentrationFold(b,b.getAttribute('aria-expanded')==='true');
  syncCheckClearance();
  if(page==='campaign')SkazCampaign.scheduleNotice();
  else scheduleWorkspaceNotice();
  b.focus({preventScroll:true});
  return;
 }
 if(b.dataset.concentrationAnswer){answerConcentration(b.dataset.concentrationAnswer,b.dataset.checkId,b.dataset.snapshot);return}if(b.id==='workspace-health'){
  b.focus({preventScroll:true});
  if(page==='play'&&SkazPlay.summonActive())SkazPlay.manageSummons(b.id, 'health');
  else if(state.hp===0)deathDialog();
  else hpDialog();
  return;
 }if(b.dataset.resource){
 if(SkazStorage.sheet?.()||(SkazStorage.resourceDelta&&location.protocol!=='file:'?!SkazStorage.canResource():!canChange()))return;
 const key=b.dataset.resource,delta=Number(b.dataset.delta),level=Number(key.slice(4));
 if(![-1,1].includes(delta)||!(key==='inspiration'||[1,2,3].includes(level)&&key==='slot'+level))return;
 const before=key==='inspiration'?state.inspiration:state.slots[level],max=key==='inspiration'?4:[4,3,2][level-1],next=before+delta;
 if(next<0||next>max)return;
 const title=key==='inspiration'?'Вдохновение барда · к8':level+' круг';
 if(SkazStorage.resourceDelta&&location.protocol!=='file:'){resourceAction(key==='inspiration'?{kind:'inspiration'}:{kind:'slot',level},delta,title);return;}
 change(title+': '+before+' → '+next,()=>{if(key==='inspiration')state.inspiration=next;else state.slots[level]=next;log(title,before+' → '+next,'Ресурс')});return;
 }
 if(b.id==='catalog-return-to-summons'){
  currentSummonCatalogReturn()?.();
  return;
 }
 if(b.id==='skip-to-summons'){focusSummons();return;}
 if(b.id==='skip-to-resources'){
  const heading=$('#play-resource-toggle');
  if(heading?.getClientRects().length){
   heading.focus({preventScroll:true});
   revealQuickControl(heading);
   scheduleWorkspaceNotice();
  }
  return;
 }
 if(b.id==='play-resource-toggle'||b.id==='quick-filter-exhausted'){
  const view=getQuickResourceView();
  if(b.id==='play-resource-toggle')view.collapsed=!view.collapsed;
  else view.showExhausted=!view.showExhausted;
  syncQuickResourceView();
  if(e.detail===0&&b.id==='play-resource-toggle'&&!view.collapsed&&!b.getClientRects().length)focusQuickResourceList();
  scheduleWorkspaceNotice();
  return;
 }
 if(b.dataset.heroSection&&page==='hero'){
  const target=document.getElementById('hero-'+b.dataset.heroSection+'-heading');
  if(target){
   target.focus({preventScroll:true});
   target.scrollIntoView({block:'start',behavior:'instant'});
   revealBelowHeroToolbar(target,true);
   rememberHeroFocusView();
  }
  return;
 }
 if(b.dataset.sheetAction){void sheetAction(b.dataset.sheetAction);return;}
 if(b.dataset.biographyAction){
  void biographyAction(b);
  return;
 }
 if(b.dataset.featReference&&page==='hero'){
  const context=SkazStorage.contextKey();
  const valid=()=>page==='hero'&&b.isConnected&&context===SkazStorage.contextKey();
  void SkazCatalog.openReference(b.dataset.featReference,closeModal,valid,{feat:true,focusReturn:b});
  return;
 }
 if(b.id==='workspace-hero-link'){
  if(e.ctrlKey||e.metaKey||e.shiftKey||e.altKey)return;
  e.preventDefault();
  go('hero');
  const heading=$('#main .play-heading h1');
  if(heading){ heading.tabIndex=-1; heading.focus({preventScroll:true}); }
  return;
 }
 let destination=b.dataset.page, section=null;
 if(b.dataset.campaignPeopleShortcut!==undefined){
  destination='campaign';section='people';
 }else if(destination==='campaign'&&b.dataset.campaignEntry!==undefined)section='overview';
 if(destination){
  const nav=b.closest('nav');
  // The catalog footer names the book, below the spell slots. Keep main navigation at the top.
  if(page==='library'&&destination==='spells'&&b.closest('.catalog-footer')){
   if(go(destination)===destination){
    const scope=$('#personal-spell-scopes [aria-pressed="true"]');
    if(scope){
     scope.closest('.personal-book').classList.add('book-destination');
     scope.scrollIntoView({block:'start',inline:'nearest',behavior:'instant'});
     scope.focus({preventScroll:true});
     revealReadingFocus(scope);
     rememberPlayControlVisibility();
    }else focusPrivateRouteHeading();
   }
   return;
  }
  const returning=sheetDraftOnReturn(nav,destination);
  const leaving=nav&&page==='hero'&&(destination==='spells'||destination==='play')?rememberSheetDraft():null;
  // After a manual pan the active button may still have focus, so no focusin fires.
  if(nav?.matches('.bottomnav, .sidebar nav')&&b.getAttribute('aria-current')==='page'){
   revealNavigationButton(nav,b);
  }
  const opened=go(destination,section);
  if(opened==='campaign'&&section==='overview'&&nav?.matches('.bottomnav')){
   // On short screens the character strip can fill the space above the dock.
   const first=$('.campaign-sections [data-target="overview"]');
   const people=$('.campaign-sections [data-target="people"]');
   if(first&&people){
    const {top,bottom}=workspaceVerticalBounds(window.visualViewport);
    const end=people.getBoundingClientRect().bottom;
    const sections=first.closest('.campaign-sections');
    const space=bottom-top-2*workspaceFocusMargin(people);
    if(end>bottom){
     const row=end-first.getBoundingClientRect().top<=space?people:first;
     revealAboveWorkspaceDock(sections.getBoundingClientRect().height<=space?sections:row);
    }
   }
  }
  if(leaving&&opened===destination)sheetDraftReturn={...leaving,from:opened};
  if(returning&&page==='hero')resumeSheetDraft(returning);
  if(document.activeElement===b)rememberWorkspaceResizeFocus({target:b});
  return;
 }
 if(b.dataset.themeChoice){state.theme=b.dataset.themeChoice;save();render();return}if(b.dataset.spell){openSpell(b.dataset.spell);return}if(b.dataset.accept){acceptEvent(b.dataset.accept);return}if(b.dataset.dismiss){change('Событие пропущено',()=>state.dismissed.push(b.dataset.dismiss));return}if(b.dataset.editEvent){const id=b.dataset.editEvent;if(id==='quest'){modal('<div class="overline">РЕДАКТИРОВАНИЕ ЗАЦЕПКИ</div><h2>Уточнить услышанное</h2><label for="event-text">Текст зацепки</label><textarea id="event-text">Картограф не вернулся с маяка</textarea><div class="dialog-actions"><button class="primary" id="save-event">Сохранить в журнал</button></div>');$('#save-event').onclick=()=>{const text=$('#event-text').value.trim();if(!text)return;if(!canChange())return;closeModal();change('Уточнённая зацепка сохранена',()=>{state.accepted.push(id);state.eventEdits.quest=text;log(text,events.find(e=>e.id==='quest').source,'Зацепка')})}}else{modal(`<h2>Уточнить ${id==='gold'?'награду':'урон'}</h2><label for="event-value">Количество</label><input id="event-value" type="number" min="0" max="9999" value="${id==='gold'?25:7}"><div class="dialog-actions"><button class="primary" id="save-event">Подтвердить</button></div>`);$('#save-event').onclick=()=>{let n=Number($('#event-value').value);if(!Number.isInteger(n)||n<0||n>9999){toast('Укажи целое число от 0 до 9999');return}if(!canChange())return;closeModal();acceptEvent(id,n)}}return}if(b.dataset.place){place=b.dataset.place;go('map');return}if(b.dataset.mapPlace){place=b.dataset.mapPlace;render();return}if(b.classList.contains('dialog-close')){
  if($('#dialog-content [data-cancel-on-close]')&&modalCancel?.())return;
  closeModal();
  return;
 }if(b.dataset.roll){const r=1+Math.floor(Math.random()*20);modal(`<div class="overline">БРОСОК АТАКИ · РАПИРА</div><h2>${r+5} <span style="font-size:16px;color:var(--muted)">= ${r} + 5</span></h2><p>Демо-бросок к20. ${r===20?'Натуральная 20!':r===1?'Натуральная 1.':'Сравни результат с КД цели.'} Урон и попадание подтверждает мастер.</p>`);return}
if(b.dataset.cartomancer&&page==='play'){
 const row=SkazStorage.cartomancer?.(),action=b.dataset.cartomancer;
 if(!row)return;
 if(action==='read'&&row.card){
  const context=SkazStorage.contextKey();
  const valid=()=>page==='play'&&b.isConnected&&context===SkazStorage.contextKey();
  void SkazCatalog.openReference(row.card.spellId,closeModal,valid,{spellReference:{backLabel:'К карте Картоманта',
   error:'Не удалось открыть описание заклинания.'},focusReturn:b});
 }else if(action==='prepare'&&row.writable&&row.canPrepare)editCartomancer(b,row);
 else if(['use','expire','undo'].includes(action))void updateCartomancer(b,row,action);
 return;
}
if(b.id==='edit-rune-shaper'){editRuneShaper(b);return;}
if(b.id==='edit-high-sorcery'){editHighSorcery(b);return;}
if(page==='spells'){
 const {chooseAdeptSpell,readAdeptSpell,readTouchedFixed,clearAdeptSpell:removeAdeptSpell}=b.dataset;
 const featId=chooseAdeptSpell||readAdeptSpell||readTouchedFixed||removeAdeptSpell;
 if(featId){
  const row=selectedFeatSpellRows().find(item=>item.featId===featId);
  if(!row)return;
  if(chooseAdeptSpell&&row.writable)editSelectedFeatSpell(b,row);
  if(removeAdeptSpell&&row.writable)void clearSelectedFeatSpell(b,row);
  const spellId=readTouchedFixed?row.fixedSpell?.id:readAdeptSpell?row.choice?.spellId:null;
  if(spellId){
   const context=SkazStorage.contextKey();
   const valid=()=>page==='spells'&&b.isConnected&&context===SkazStorage.contextKey();
   void SkazCatalog.openReference(spellId,closeModal,valid,{spellReference:{backLabel:row.fixedSpell||row.initiate?'К черте':'К Адепту',
    error:'Не удалось открыть описание заклинания.'},focusReturn:b});
  }
  return;
 }
}
if(b.dataset.highSorcerySpell&&page==='spells'){
 const id=b.dataset.highSorcerySpell;
 if(!SkazStorage.highSorcery?.()?.spells.includes(id))return;
 const context=SkazStorage.contextKey();
 const valid=()=>page==='spells'&&b.isConnected&&context===SkazStorage.contextKey();
 void SkazCatalog.openReference(id,closeModal,valid,{spellReference:{backLabel:'К Высшему волшебству',
  error:'Не удалось открыть описание. Вернись к выбору заклинаний и попробуй ещё раз.'},focusReturn:b});
 return;
}
if(b.dataset.runeSpell&&page==='spells'){
 const runes=SkazStorage.runeShaper?.(),id=b.dataset.runeSpell;
 const rune=runes?.known.includes(id)?runes.choices.find(row=>row.id===id):null;
 if(!rune)return;
 const context=SkazStorage.contextKey();
 const valid=()=>page==='spells'&&b.isConnected&&context===SkazStorage.contextKey();
 void SkazCatalog.openReference(rune.spellId,closeModal,valid,{spellReference:{backLabel:'К рунам',
  error:'Не удалось открыть описание. Вернись к рунам и попробуй ещё раз.'},focusReturn:b});
 return;
}
if(b.dataset?.editConditions!==undefined){editConditions(b);return;}switch(b.id){case'quick-conditions':editConditions(b);break;case'hero-checks':SkazCharacterSheet.checks();break;case'play-note':case'quick-note':quickNote();break;case'quick-end-concentration':endConcentration(b.dataset.concentration,b.dataset.snapshot);break;case'edit-profile':editProfile();break;case'add-note':addNote();break;case'map-note':addNote(true);break;case'pause':paused=!paused;render();break;case'restore-events':change('Пропущенные события возвращены',()=>{state.dismissed=[]});break;case'inspire':if(SkazStorage.sheet?.()){toast('Счётчики своего класса изменяются вручную');break;}if(state.inspiration>0)change('Вдохновение передано союзнику',()=>{state.inspiration--;log('Бардовское вдохновение','Союзник получает к8; осталось '+state.inspiration+'/4','Способность')});break;case'rest':restDialog(b);break;case'export-journal':{const text=['СКАЗ · '+SkazStorage.sessionTitle(),SkazStorage.sessionDate(),state.profile.campaign,'',...state.journal.map(e=>`${e.time} · ${e.title}\n${e.text}`),'Личные заметки персонажа (между сессиями)',...state.notes.map(e=>`${e.time} · ${e.title}\n${e.text}`)].join('\n\n');const url=URL.createObjectURL(new Blob([text],{type:'text/plain;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download='skaz-journal.txt';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);toast('Журнал подготовлен для скачивания');break}case'about-library':case'about':SkazStorage.settings();break;}});
document.addEventListener('input',e=>{
 const key=e.target.dataset?.sheetNumber;
 if(key&&page==='hero'){
  biographyForScope();
  if(sheetEdit&&Object.hasOwn(sheetEdit.values,key)){
   sheetEdit.reviewChoices?.delete('ability:'+key);
   sheetEdit.values[key]=e.target.value;
   syncSheetDraftMark();
  }
 }
});
document.addEventListener('input',e=>{
 if(e.target.id?.startsWith('hero-bio-input-')){
  biographyForScope();
  const id=e.target.id.slice('hero-bio-input-'.length),draft=biographyDrafts.get(id);
  if(draft){
   draft.value=e.target.value;
   if(sheetEdit)syncBiographyLength(e.target);
   if(draft.unsent&&!changedSheetText(id,draft)){
    draft.unsent=false;
    e.target.closest('.hero-biography-block')?.querySelector('[role=status]')?.remove();
   }
   if(sheetEdit)syncSheetDraftMark();
  }
 }
 if(e.target.id==='spell-search'){spellQuery=e.target.value;$('#spell-results').innerHTML=spellCards()}
});
document.addEventListener('change',e=>{if(e.target.id==='spell-scope'){spellFilter=e.target.value;$('#spell-results').innerHTML=spellCards()}if(e.target.id==='spell-level'){spellLevel=e.target.value;$('#spell-results').innerHTML=spellCards()}if(e.target.dataset.check){const id=e.target.dataset.check,checked=e.target.checked;change('Обновлён этап задания',()=>{state.checks[id]=checked})}});
$('#dialog').addEventListener('click',e=>{if(e.target===$('#dialog')){const r=$('#dialog').getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)closeModal()}});
window.visualViewport?.addEventListener('resize',syncDialogViewport);
window.visualViewport?.addEventListener('scroll',syncDialogViewport);
window.addEventListener('resize',syncDialogViewport);
for(const type of ['focusin','input','scroll']){
 $('#dialog-content').addEventListener(type,rememberDialogTextarea,{capture:true,passive:true});
}
$('#dialog-content').addEventListener('focusin',event=>{
 const actions=event.target.closest?.('.catalog-reader-actions');
 if(actions)SkazUI.revealInlineControl(actions,event.target,{includeOutline:true});
 const field=event.target;
 // A keyboard resize may arrive before the first animation frame. Record the
 // revealed note, not the off-screen position from before focus navigation.
 if(field.matches('#dialog[aria-labelledby="sheet-numbers-review-title"] [data-rule-note]'))revealWorkspaceDialogControl();
 rememberDialogReadingFocus(event.currentTarget);
 // Native Tab scrolling can miss a collapsing hint or a sticky health action.
 const revealOnTab=(isEntryControl(field)&&field.matches(':focus-visible'))||field.matches('[data-play-select-summon]:focus-visible, .campaign-form :is(input,textarea,select,button):focus-visible, .catalog-write-controls :is(input,select,button):focus-visible');
 if(revealOnTab||field.matches('.advancement-class-choice input:focus-visible')||editorFieldLabel(field)||isNoteControl(field)||isAgreementControl(field)||isKeyboardAdvancementField(field)||questStepForDescription(field))requestAnimationFrame(()=>{
  if(document.activeElement===field)revealWorkspaceDialogControl({resized:revealOnTab});
 });
});
$('#dialog-content').addEventListener('scroll',event=>{
 rememberDialogReadingFocus(event.currentTarget,true);
 positionDialogNotice();
},{capture:true,passive:true});
$('#dialog').addEventListener('close', restoreWorkspaceDialogFocus);
$('#dialog').addEventListener('close', event=>{
 if(!event.currentTarget.open){
  modalCancel=null;
  dialogReadingFocus=null;
  event.currentTarget.removeAttribute('data-catalog-picker');
  event.currentTarget.removeAttribute('data-catalog-write');
  event.currentTarget.removeAttribute('data-class-advancement');
  event.currentTarget.removeAttribute('data-reveal-focus-on-resize');
  syncDialogViewport();
  releaseDialogNotice();
  restoreHistorySheet();
 }
});
function keepDialogOnCancel(){
 return (typeof SkazCampaign!=='undefined'&&!SkazCampaign.allowClose())||modalCancel?.();
}
// A native cancel can be non-cancelable even on the next visit. Handle a
// nested return or draft prompt while Escape itself is still cancelable.
document.addEventListener('keydown',event=>{
 if(event.key!=='Escape'||event.defaultPrevented||event.isComposing||!event.cancelable)return;
 const dialog=$('#dialog');
 if(!dialog.open)return;
 if(event.repeat){event.preventDefault();return;}
 if(!modalCancel&&!dialog.querySelector('.campaign-form'))return;
 event.preventDefault();
 if(!keepDialogOnCancel())dialog.close();
});
$('#dialog').addEventListener('cancel',event=>{
 if(!event.defaultPrevented&&keepDialogOnCancel())event.preventDefault();
});
$('#skip-to-content').addEventListener('click',()=>{
 const content=$('#main');
 content.focus({preventScroll:true});
 content.scrollIntoView({block:'start'});
});
document.addEventListener('toggle',event=>{
 const menu=event.target;
 if(menu.id==='session-menu')syncSessionMenuViewport();
 if(page==='spells'&&menu.matches?.('.book-filters[open]')){
  const summary=menu.querySelector('summary');
  if(summary&&document.activeElement===summary)revealReadingFocus(summary);
 }
 if(menu.matches?.('.quick-tools[open]')&&menu.querySelector('summary')===document.activeElement){
  revealQuickControl(menu.querySelector('.quick-tools-panel button:not([disabled])'));
 }
 if((page==='campaign'&&menu.matches?.('#campaign-card-history-entries details[open]'))||
    (page==='quests'&&menu.matches?.('#personal-quest-results details[open]'))){
  const summary=menu.querySelector('summary');
  if(summary&&document.activeElement===summary&&workspaceControlVisible(summary))revealReadingFocus(summary);
 }
 if(page==='campaign'&&menu.id==='session-menu')SkazCampaign.scheduleNotice();
 else if(event.target.matches?.('#session-menu, .book-filters, #catalog-about-panel details, .quick-tools, #inventory-page .entry-description, .demo-map-details, #personal-quest-results details, #proposal-results details'))scheduleWorkspaceNotice();
},true);
window.addEventListener('popstate',followWorkspaceHash);
window.addEventListener('hashchange',followWorkspaceHash);
const initialPage=location.hash.slice(1);
go(initialPage || (SkazPlay.mode()==='play' ? 'play' : 'hero'));

function editProfile(){
  modal(`<div class="profile-editor" data-fit-dialog-viewport data-safe-entry><div class="overline">ПЕРСОНАЖ И КАМПАНИЯ</div><h2 id="profile-editor-title">Твоя история</h2><label for="profile-name">Имя персонажа</label><input id="profile-name" maxlength="80" value="${esc(state.profile.name)}"><label for="profile-tagline">Короткое описание</label><input id="profile-tagline" maxlength="160" value="${esc(state.profile.tagline)}"><label for="profile-campaign">Название кампании</label><input id="profile-campaign" maxlength="120" value="${esc(state.profile.campaign)}"><div class="dialog-actions"><button class="primary" id="save-profile">Сохранить</button></div></div>`,{revealFocusOnResize:true});
  $('#save-profile').onclick=()=>{
    const profile={name:$('#profile-name').value.trim(),tagline:$('#profile-tagline').value.trim(),campaign:$('#profile-campaign').value.trim()};
    if(!profile.name||!profile.campaign){toast('Укажи имя персонажа и название кампании');return}
    if(!canChange())return;closeModal();change('Профиль персонажа сохранён',()=>{state.profile=profile;});
  };
}
SkazStorage.boot();

// Reserve the measured bars, including wrapping and safe-area padding.
$('#quick-state').addEventListener('focusin', event => {
 const button = event.target;
 if(button.closest?.('.quick-tools-panel')&&button.matches('button:focus-visible')){
  requestAnimationFrame(()=>{
   if(document.activeElement===button)revealQuickControl(button);
  });
  return;
 }
 const panel = button.closest?.('.quick-resources')||event.currentTarget;
 if (!button.matches('button:focus-visible') || panel.scrollWidth <= panel.clientWidth || getComputedStyle(panel).overflowX !== 'auto') return;
 requestAnimationFrame(() => {
  if (document.activeElement !== button) return;
  revealChargeGroup(panel,button);
 });
});
function revealChargeGroup(panel,button){
 const bounds = button.getBoundingClientRect();
 const start = panel.getBoundingClientRect().left + panel.clientLeft;
 const end = start + panel.clientWidth;
 // Keep the sticky label beside its focused charge. For a wide group
 // reveal only the nearest slice containing the button and the heading.
 const group = button.closest('.resource-group');
 const label = group?.querySelector('.tracker-heading');
 if (label && getComputedStyle(label).position === 'sticky') {
  const area = group.getBoundingClientRect();
  const near = area.left - start, far = area.right - end;
  // If one rectangle contains the other, only the button can need scrolling.
  const shift = near * far <= 0 ? 0 : Math.abs(near) < Math.abs(far) ? near : far;
  const offset = Math.max(bounds.right - end, Math.min(bounds.left - start, shift));
  if (offset) panel.scrollLeft += Math.round(offset);
  return;
 }
 if (bounds.left < start) panel.scrollLeft += bounds.left - start - 4;
 else if (bounds.right > end) panel.scrollLeft += bounds.right - end + 4;
}
function dialogControlRegion(content,field){
 const region=field.closest('.entity-fields,.proposal-fields,.charges-fields,.catalog-picker-results,.sheet-review');
 // An auto-overflow field group may expand to its entire height after a rotation.
 return region&&region.scrollHeight>region.clientHeight&&getComputedStyle(region).overflowY==='auto'?region:content;
}
function isEntryControl(field){
 return field?.matches?.(':is(.hp-entry,#wallet-operations,.wallet-editor,.profile-editor) :is(input,button)');
}
function focusOutlineExtent(target){
 if(!target)return 0;
 const style=getComputedStyle(target);
 return Math.max(0,(parseFloat(style.outlineWidth)||0)+(parseFloat(style.outlineOffset)||0));
}
function dialogControlViewport(content,region,field){
 const bounds=region.getBoundingClientRect();
 const viewport=window.visualViewport, start=viewport?.offsetTop??0;
 const dialog=content.parentElement, dialogBounds=dialog?.getBoundingClientRect();
 const dialogTop=dialogBounds?dialogBounds.top+dialog.clientTop:start;
 const dialogBottom=dialogBounds?dialogTop+dialog.clientHeight:Infinity;
 let top=Math.max(bounds.top,start,dialogTop);
 let bottom=Math.min(bounds.bottom,dialogBottom,start+(viewport?.height??window.innerHeight));
 let pinned=false;
 const bars=region===content?content.querySelectorAll?.('[data-dialog-sticky]'):null;
 for(const bar of bars??[]){
  if(bar.contains(field)||getComputedStyle(bar).position!=='sticky')continue;
  const edge=bar.getBoundingClientRect();
  if(bar.dataset.dialogSticky==='top')top=Math.max(top,edge.bottom);
  else bottom=Math.min(bottom,edge.top);
  pinned=true;
 }
 // On short screens the input may slide partly behind the fixed close button.
 // Keep the full field accessible without narrowing the keypad or moving the dialog.
 if(isEntryControl(field)){
  const close=dialog?.querySelector?.('.dialog-close')?.getBoundingClientRect();
  // The close button masks another 3px around its box (style.css).
  const mask=3; // Keep 4px on each side for the focus outline.
  const box=field.getBoundingClientRect();
  if(close&&box.right>close.left-mask&&box.left<close.right+mask&&bottom-close.bottom-mask>=box.height+8){
   top=Math.max(top,close.bottom+mask);
   pinned=true;
  }
 }
 return {top,bottom,pinned};
}
function isOpenAdvancementReading(field){
 return field?.matches?.('#class-advancement-host details[data-advancement-reading][open] > summary');
}
function isMulticlassStageHeading(field){
 return field?.matches?.('#dialog[data-class-advancement="multiclass"] #class-advancement-host h3[data-advancement-plan]');
}
function isAgreementControl(field){
 return field?.matches?.('#dialog[open] #dialog-content :is([data-rule-note],[data-rule-agree],#charges-agreed,#charges-agreement-note,#play-manual-cast-reason,#play-manual-cast-agreed)');
}
function preservesDialogReadingFocus(content,field){
 return content.parentElement?.getAttribute?.('data-reveal-focus-on-resize')==='when-visible'
  ||isAgreementControl(field)||isOpenAdvancementReading(field)||isMulticlassStageHeading(field);
}
function advancementReadingHeading(field){
 if(isOpenAdvancementReading(field)||isMulticlassStageHeading(field))return field;
 if(!field?.matches?.('select'))return null;
 return field.closest('[data-advancement-feat-picker]')?.querySelector('details[data-advancement-reading][open] > summary')??null;
}
function advancementReadingAnchor(heading,bounds,top,bottom){
 if(!heading||bounds.bottom>top)return null;
 for(let node=heading.nextElementSibling;node;node=node.nextElementSibling){
  const box=node.getBoundingClientRect();
  if(box.top>=bottom)break;
  if(box.height>0&&box.bottom>top)return {heading,node,fraction:(top-box.top)/box.height};
 }
 return null;
}
function isCampaignReference(content){
 return content.parentElement?.getAttribute('aria-labelledby')==='campaign-reference-title';
}
function referenceReadingAnchor(content,top,bottom){
 if(content.scrollTop<=0)return null;
 const center=(top+bottom)/2;
 const bounds=content.getBoundingClientRect();
 // Hit-test one step rather than measuring every row on each scroll.
 const step=document.elementFromPoint(bounds.left+content.clientWidth/2,center)?.closest('li');
 const node=step&&content.contains(step)?step:content.querySelector('#campaign-reference-title + .session-text');
 const box=node?.getBoundingClientRect();
 if(!box||box.top>center||box.bottom<=center)return null;
 return {node,fraction:(center-box.top)/box.height};
}
function rememberDialogReadingFocus(content,scrolled=false){
 const field=document.activeElement;
 if(!content.contains(field))return;
 const reference=isCampaignReference(content);
 if(field===content&&!reference)return;
 const keepPosition=preservesDialogReadingFocus(content,field);
 const readingHeading=advancementReadingHeading(field);
 if(!keepPosition&&!readingHeading){
  if(dialogReadingFocus?.field===field)dialogReadingFocus=null;
  return;
 }
 const width=window.visualViewport?.width??window.innerWidth;
 const height=window.visualViewport?.height??window.innerHeight;
 // A scroll caused by layout in the new size must not overwrite the old visibility.
 if(scrolled&&dialogReadingFocus?.field===field&&(dialogReadingFocus.width!==width||dialogReadingFocus.height!==height))return;
 const region=dialogControlRegion(content,field);
 const {top,bottom}=dialogControlViewport(content,region,field);
 const box=field.getBoundingClientRect();
 const navigationBounds=field.closest('.catalog-reader-actions')?.getBoundingClientRect();
 const horizontallyVisible=!navigationBounds||(box.left>=navigationBounds.left-1&&box.right<=navigationBounds.right+1);
 const advancementAnchor=advancementReadingAnchor(readingHeading,box,top,bottom);
 dialogReadingFocus=keepPosition||advancementAnchor
  ?{field,width,height,referenceAnchor:reference&&referenceReadingAnchor(content,top,bottom),visible:box.top>=top-1&&box.bottom<=bottom+1&&horizontallyVisible,advancementAnchor,scrollTop:region.scrollTop}
  :null;
}
function isKeyboardAdvancementField(field){
 return field?.matches?.('#dialog[data-class-advancement="multiclass"] #class-advancement-host .advancement-field :is(input,select):focus-visible')
  ||field?.matches?.('#dialog[data-class-advancement="single"] #class-advancement-host .advancement-spell-filters input[type=search]:focus-visible')
  ||field?.matches?.('#dialog[data-class-advancement="single"] #class-advancement-host .dialog-actions > button:focus-visible');
}
function questStepForDescription(field){
 return field?.id?.startsWith('quest-step-')?field.closest('.quest-step-editor'):null;
}
function isNoteControl(field){
 return field?.matches?.('#note-body, #save-note');
}
function editorFieldLabel(field){
 return field.closest('#play-summon-form label')||field.closest('#play-turn-form label')||field.closest('.charges-fields > label');
}
// The label sits outside the action group. Above the keyboard keep the
// input and its name together before trying to fit the buttons below it.
function catalogEntryCaption(field){
 const group=field?.closest?.('#dialog[data-dialog-viewport="form"] .catalog-write-controls');
 const label=group?.previousElementSibling;
 return label?.matches?.('label[for]')&&group.contains(label.control)?label:null;
}
function revealWorkspaceDialogControl({resized=false,advancementStep=false,saveFeedback=null}={}){
 const field=document.activeElement;
 const advancementField=isKeyboardAdvancementField(field);
 const classSelector=advancementStep?'.advancement-class-choice input':'.advancement-class-choice input:focus-visible';
 const classCard=field?.matches?.(classSelector)?field.nextElementSibling:null;
 const stageHeading=(advancementStep||resized)&&isMulticlassStageHeading(field);
 const resizeFocus=resized&&(field?.matches?.('#dialog[open][data-reveal-focus-on-resize] #dialog-content *')||
  (field?.id==='dialog-content'&&isCampaignReference(field)));
 const agreementField=isAgreementControl(field);
 const fitted=isNoteControl(field)||classCard||stageHeading||advancementField||agreementField||resizeFocus||field?.matches?.('#dialog[open][data-dialog-viewport="form"] [data-fit-dialog-viewport] *');
 if(!fitted&&!field?.matches?.('#dialog[open] #dialog-content :is(#place-form,#quest-form,#proposal-form,[data-fit-dialog-viewport]) :is(input,textarea,select)'))return;
 const content=field.closest('#dialog-content');
 const previous=(resizeFocus||resized&&stageHeading)&&dialogReadingFocus?.field===field?dialogReadingFocus:null;
 // Preserve the reading position in a description or step unless an action is visible.
 const reference=previous?.referenceAnchor;
 if(reference&&content.contains(reference.node)&&(field===content||!previous.visible)){
  const currentWidth=window.visualViewport?.width??window.innerWidth;
  if(previous.width!==currentWidth){
   const {top,bottom}=dialogControlViewport(content,content,field);
   const rect=reference.node.getBoundingClientRect();
   content.scrollTop+=Math.round(rect.top+reference.fraction*rect.height-(top+bottom)/2);
  }
  return;
 }
 if(field===content)return;
 const advancementAnchor=previous?.advancementAnchor;
 const activeAnchor=advancementAnchor&&advancementReadingHeading(field)===advancementAnchor.heading
  &&advancementAnchor.heading.parentElement.contains(advancementAnchor.node);
 if(previous&&!previous.visible&&(activeAnchor||preservesDialogReadingFocus(content,field))){
  const currentWidth=window.visualViewport?.width??window.innerWidth;
  const region=dialogControlRegion(content,field);
  if(activeAnchor&&previous.width!==currentWidth){
   const {top}=dialogControlViewport(content,region,field);
   const box=advancementAnchor.node.getBoundingClientRect();
   if(box.height>0)region.scrollTop+=Math.round(box.top+advancementAnchor.fraction*box.height-top);
  }else if(stageHeading&&Number.isFinite(previous.scrollTop)){
   region.scrollTop=previous.scrollTop;
  }
  return;
 }
 if(resizeFocus&&field.closest('#play-summon-dialog'))SkazPlay.revealSummonSources(content,field);
 const navigation=resizeFocus?field.closest('.catalog-reader-actions'):null;
 if(navigation)SkazUI.revealInlineControl(navigation,field,{includeOutline:true});
 const region=dialogControlRegion(content,field);
 const {top,bottom,pinned}=dialogControlViewport(content,region,field);
 const focused=field.getBoundingClientRect();
 const questStep=questStepForDescription(field);
 const outlineTarget=classCard||(isNoteControl(field)||questStep||stageHeading||advancementField||agreementField||resizeFocus&&field.matches(':focus-visible')?field:null);
 const outlineClearance=focusOutlineExtent(outlineTarget);
 // Prioritize the focused command and its feedback over the disabled input.
 const refusal=saveFeedback||(field.dataset?.catalogSave==='blocked'
  ?field.closest('.catalog-write-controls')?.nextElementSibling:null);
 const caption=catalogEntryCaption(field);
 if(caption&&(!refusal||field.dataset?.catalogSave==='retry')){
  const start=caption.getBoundingClientRect().top;
  const group=field.closest('.catalog-write-controls');
  const groupEnd=group.getBoundingClientRect().bottom;
  const room=bottom-top-outlineClearance;
  if(focused.bottom-start<=room){
   // A compact spell editor shows the reason inside Retry. Include the full
   // explanation from the start only when the label and controls still fit.
   const feedback=group.nextElementSibling;
   const reservedEnd=feedback?.dataset.retryText?feedback.getBoundingClientRect().bottom:groupEnd;
   const end=reservedEnd-start<=room?reservedEnd:groupEnd-start<=room?groupEnd:focused.bottom;
   // Leave one pixel of slack to avoid alternating rounded scroll offsets.
   const gap=Math.max(0,Math.min(outlineClearance,room-(end-start)-1));
   if(start<top+gap)region.scrollTop+=Math.floor(start-top-gap);
   else if(end>bottom-outlineClearance)region.scrollTop+=Math.ceil(end-bottom+outlineClearance);
   return;
  }
 }
 // Keep the reason for retrying with the focused action when both fit.
 // A short keyboard viewport must still prioritise the action itself.
 if(resizeFocus&&(field.id==='campaign-editor-submit'||field.id==='campaign-reconcile')&&(window.visualViewport?.scale??1)===1){
  const feedback=content.querySelector('#campaign-editor-message');
  if(feedback?.textContent){
   const start=feedback.getBoundingClientRect().top;
   const end=focused.bottom+outlineClearance;
   if(start<=focused.top&&end-start<=bottom-top){
    if(start<top)region.scrollTop+=Math.floor(start-top);
    else if(end>bottom)region.scrollTop+=Math.ceil(end-bottom);
    return;
   }
  }
 }
 // Keep a label above or beside its field visible when both fit,
 // giving quest steps an extra chance to include their number.
 const fieldLabel=field.matches('#hp-value,.campaign-form :is(textarea,select,input:not([type=radio],[type=checkbox]))')?field.labels?.[0]:null;
 if((questStep||fieldLabel)&&bottom>top){
  for(const anchor of [questStep?.querySelector('legend'),fieldLabel||field.labels?.[0],field]){
   if(!anchor)continue;
   const rect=anchor.getBoundingClientRect();
   const start=Math.min(rect.top,focused.top)-outlineClearance;
   const end=Math.max(rect.bottom,focused.bottom)+outlineClearance;
   if(end-start>bottom-top)continue;
   if(start<top)region.scrollTop+=Math.floor(start-top);
   else if(end>bottom)region.scrollTop+=Math.ceil(end-bottom);
   return;
  }
 }
 // Show both alternatives before the player chooses. With a short viewport
 // the focused option and its label still take precedence.
 const kind=field.closest('.campaign-kind');
 const kindGroup=kind&&kind.getBoundingClientRect().height+2*outlineClearance<=bottom-top?kind:null;
 // Native focus scrolling may reveal the input while leaving its label above the viewport.
 const label=classCard||(agreementField?field.closest('label'):null)||(advancementField?field.closest('.advancement-field'):null)
  ||editorFieldLabel(field)||kindGroup||field.closest('.campaign-kind label, .campaign-check')
  ||(resizeFocus?field.closest('#sheet-form .sheet-counter label, .catalog-write-controls'):null);
 const labelBounds=label?.getBoundingClientRect();
 const showLabel=labelBounds&&labelBounds.height+2*outlineClearance<=bottom-top;
 // Above a sticky footer, prefer the full card, then its title and requirements, then the title alone.
 const classTitle=classCard&&!showLabel?classCard.querySelector('strong'):null;
 const classText=classTitle?.parentElement;
 const classTextBounds=classText?.getBoundingClientRect();
 const showClassText=classTextBounds&&classTextBounds.height<=bottom-top;
 // An oversized history row can expose its last action while clipping the selected change.
 const historyTitle=resizeFocus&&field.matches('[data-history-entry]')&&focused.height+2*outlineClearance>bottom-top
  ?field.querySelector('strong'):null;
 const visibleTarget=refusal?field:showLabel?label:(showClassText?classText:classTitle)||historyTitle||field;
 const targetBounds=visibleTarget===field?focused:visibleTarget.getBoundingClientRect();
 const clearance=classTitle?0:outlineClearance;
 const description=resizeFocus&&isOpenAdvancementReading(field)
  ?field.nextElementSibling:null;
 let readingMargin=0;
 // When the keyboard shortens the viewport, keep the level and the
 // composition action together. A long roster still prioritizes the input.
 if(advancementField&&field.closest('.advancement-composition-row')&&field.type==='number'){
  const action=content.querySelector('[data-advancement-composition-actions] button.primary:not([hidden])');
  const end=action?.getBoundingClientRect().bottom;
  if(end>targetBounds.bottom&&end-targetBounds.top+2*clearance+1<=bottom-top){
   readingMargin=end-targetBounds.bottom;
  }
 }
 // Leave room for matching spells while the search keyboard is open.
 if(advancementField&&field.type==='search'){
  const results=field.closest('.advancement-spell-filters')?.parentElement?.querySelector(':scope > .advancement-spell-results');
  if(results&&!results.hidden){
   const space=bottom-top-targetBounds.height-2*clearance-1;
   readingMargin=Math.max(0,Math.min(space,results.getBoundingClientRect().bottom-targetBounds.bottom));
  }
 }
 // A tall class card cannot fit above Next. Keep its title and as many details as fit together.
 if(classTitle&&!showClassText){
  readingMargin=Math.max(0,bottom-top-targetBounds.height-2*clearance);
 }
 // Reserve the existing status area before a write. Keep the controls in
 // place when the label changes to Retry and the status gains text.
 const feedback=refusal||(showLabel?label.nextElementSibling:null);
 if(feedback?.classList?.contains('catalog-save-feedback')){
  const space=bottom-top-targetBounds.height-2*clearance;
  readingMargin=Math.max(0,Math.min(space,feedback.getBoundingClientRect().bottom-targetBounds.bottom));
 }
 // When the label is too tall, keep the input and as much of its feedback as fits together.
 if(advancementField&&!showLabel&&field.nextElementSibling?.id==='advancement-choice-problem'){
  const feedback=field.nextElementSibling.getBoundingClientRect();
  readingMargin=Math.max(0,Math.min(feedback.bottom-focused.bottom,bottom-top-focused.height-2*clearance));
 }
 if(description){
  const box=description.getBoundingClientRect();
  const lineHeight=parseFloat(getComputedStyle(description).lineHeight)||0;
  const firstLineEnd=Math.min(box.bottom,box.top+lineHeight);
  if(lineHeight&&firstLineEnd+2*clearance-targetBounds.top<=bottom-top){
   readingMargin=Math.max(0,firstLineEnd-targetBounds.bottom);
  }
 }
 const clipped=fitted
  ?targetBounds.top-clearance<top||targetBounds.bottom+readingMargin+clearance>bottom
  :targetBounds.bottom<=top||targetBounds.top>=bottom;
 if(bottom<=top||!clipped)return;
 // Tall roster rows start with the participant number. Native centering hides it.
 const tallChoice=resizeFocus&&field.matches('[data-play-select-summon]')&&focused.height+2*clearance>bottom-top;
 if(stageHeading||tallChoice||classTitle&&targetBounds.height>bottom-top){
  const focusGap=stageHeading||tallChoice?Math.max(4,clearance):0;
  region.scrollTop+=Math.floor(targetBounds.top-top-focusGap);
  // A viewport resize may precede the scroll event and restore the pre-focus position.
  if(stageHeading&&advancementStep)rememberDialogReadingFocus(content);
  return;
 }
 visibleTarget.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'});
 if((!clearance&&!pinned&&!readingMargin)||targetBounds.height+2*clearance>bottom-top)return;
 // Native scrolling can stop behind a sticky section bar or at the edge of the focus outline.
 const revealed=visibleTarget.getBoundingClientRect();
 const visible=pinned?dialogControlViewport(content,region,field):{top,bottom};
 const offset = revealed.top-clearance<visible.top
   ? Math.floor(revealed.top-clearance-visible.top)
   : Math.max(0,Math.ceil(revealed.bottom+readingMargin+clearance-visible.bottom));
 if(offset)region.scrollTop+=offset;
}
const workspaceNavButtons=':is(.sidebar nav, .bottomnav) button';
const workspacePressTargets='.hero-biography button, .hero-comparison summary, button[data-sheet-action], '+workspaceNavButtons;
// A layout change may put a different action under a finger before the browser
// synthesizes a click. In particular, Save and Cancel can trade places.
function touchTargetChanged(target,point){
 const hit=document.elementFromPoint(point.clientX,point.clientY);
 // A captured hold can restore a charge even when the finger ends in a gap.
 if(target.matches('button[data-tracker]'))return !target.contains(hit);
 const replacement=hit?.closest('button,a,input,select,textarea,summary,label');
 return !target.getClientRects().length||Boolean(replacement&&!target.contains(replacement));
}
// Back can detach a button or leave it live in an open dialog. Listen on
// the original node because detached touchend events no longer bubble.
const touchRoutes=new WeakMap();
function stopInterruptedTouch(event){
 const target=event.currentTarget;
 if(event.cancelable&&(!target.isConnected||touchRoutes.get(target)!==routeVersion))event.preventDefault();
}
function rememberTouchRoute(event){
 const target=event.target;
 touchRoutes.set(target,routeVersion);
 target.addEventListener('touchend',stopInterruptedTouch,{once:true,passive:false});
}
function guardWorkspaceTouch(event){
 if(!event.cancelable||event.touches.length)return;
 // A browser can snap a tap in the gap between controls to the nearest
 // command (including End combat). Require release on the original control.
 const command=event.target.closest('#undo, #session-menu :is(button,a,summary), :is(.play-screen,#dialog) :is(button:not([data-tracker]),select,summary), #dialog :is(input,textarea)');
 if(command){
  const point=event.changedTouches[0];
  if(!command.contains(document.elementFromPoint(point.clientX,point.clientY)))event.preventDefault();
  return;
 }
 const target=event.target.closest(workspacePressTargets+', button[data-tracker]');
 if(target&&touchTargetChanged(target,event.changedTouches[0]))event.preventDefault();
}
for(const area of [$('.sidebar nav'),$('.bottomnav'),$('#main'),$('#quick-state-home'),$('#dialog'),$('#session-menu')]){
 area?.addEventListener('touchstart',rememberTouchRoute,{passive:true});
 area?.addEventListener('touchend',guardWorkspaceTouch,{passive:false});
}

const catalogDisplayControls='#catalog-sort, [data-catalog-kind], [data-catalog-layout]';
const catalogResultSelector='#catalog-results [data-catalog-entry], #catalog-results [data-catalog-book], #personal-spell-results [data-personal-spell]';

function workspaceControlVisible(target,{fully=false}={}){
 const {top,bottom}=workspaceVerticalBounds(window.visualViewport,target);
 const box=target.getBoundingClientRect();
 if(target.id==='play-content')return box.top>=top-1&&box.top<bottom;
 return fully?box.top>=top&&box.bottom<=bottom:box.top<bottom&&box.bottom>top;
}
function rememberPlayControlVisibility(){
 const focus=workspaceResizeFocus;
 if(!(focus?.cast||focus?.resource||focus?.reading)||focus.target!==document.activeElement||!focus.target.getClientRects().length)return;
 // Ignore scroll anchoring during a resize. Keep the last intentional reading position.
 if(focus.view&&(focus.view.width!==window.innerWidth||focus.view.height!==window.innerHeight))return;
 // A tall result can still be on screen after the reader has scrolled past its name.
 const anchor=hasCardTitle(focus.target)?catalogTitle(focus.target):focus.target;
 const rail=focus.resource&&page==='play'&&anchor.closest('#quick-resource-list');
 // A scroll event from native anchoring may follow resize. A sliver above the dock
 // must not reactivate a circle that the reader deliberately scrolled away from.
 const returningChoice=focus.cast&&focus.view?.visible===false;
 let visible=workspaceControlVisible(anchor,{fully:returningChoice});
 if(visible&&rail&&rail!==anchor){
  const button=anchor.getBoundingClientRect(),strip=rail.getBoundingClientRect();
  visible=button.right>strip.left&&button.left<strip.right;
 }
 focus.view={width:window.innerWidth,height:window.innerHeight,visible};
}
window.addEventListener('scroll',rememberPlayControlVisibility,{passive:true});
$('#quick-state').addEventListener('scroll',event=>{
 if(event.target.id==='quick-resource-list')rememberPlayControlVisibility();
},{capture:true,passive:true});
function focusQuickResourceList(){
 const list=$('#quick-resource-list');
 const control=list?.hidden?$('#quick-tools-toggle'):list?.tabIndex===-1?$('#quick-filter-exhausted'):list;
 if(page==='play'&&control?.getClientRects().length){
  control.focus({preventScroll:true});
  revealQuickControl(control);
 }
}
function focusSummons(){
 const target=$('#play-summons');
 if(!target||target.disabled||!target.getClientRects().length)return;
 target.focus({preventScroll:true});
 revealReadingFocus(target);
}

const questReadingControls='#personal-quest-search :is(input,select,button), #personal-quest-results :is([data-personal-step],summary,[data-personal-edit],h3[tabindex])';
const campaignTransferControls='.campaign-transfer :is(summary, button, input)';
const campaignReadingControls=campaignTransferControls+', #campaign-notice [data-campaign-action="reload"], #campaign-card-history-entries summary, #campaign-card-history-actions, #campaign-card-history-actions button, [data-campaign-action="reference"]';
function revealCastingEntry(target){
 // The spell list can still be loading. Keep focus on the stable region.
 if(target.id==='play-actions-title')revealReadingFocus(target);
 // The same region can hold focus during a retry. Only track a book handoff here.
 const rect=target.getBoundingClientRect();
 const {top,bottom}=workspaceVerticalBounds(window.visualViewport);
 // Reserve room for the first row even if only the loading text is present.
 const content=$('#play-content');
 const row=content?.querySelector('.play-spell-scopes')?.getBoundingClientRect();
 const end=row?Math.min(row.bottom,rect.top+bottom-top-8):rect.top+64;
 const shift=rect.top<top+4?Math.floor(rect.top-top-4):Math.max(0,Math.ceil(end-bottom+4));
 if(shift)window.scrollBy({top:shift,behavior:'instant'});
 rememberWorkspaceResizeFocus({target},true);
 // The inventory response can append a consumables shortcut on another line.
 if(workspaceResizeFocus?.target===target&&(!row||content.querySelector('[data-play-section="items"][role="status"]'))){
  workspaceResizeFocus.pendingCastingY=window.scrollY;
  workspaceResizeFocus.pendingCastingTop=target.getBoundingClientRect().top;
 }
}
function revealLoadedCastingFilters(target){
 const focus=workspaceResizeFocus;
 if(focus?.target!==target||focus.pendingCastingY===undefined||document.activeElement!==target)return;
 if(focus.route!==routeVersion||focus.context!==SkazStorage.contextKey()||$('#dialog')?.open)return;
 // A late response must not undo the reader's scroll, even if the top is still visible.
 // Browser scroll anchoring can adjust scrollY while keeping the heading stationary.
 if(Math.abs(window.scrollY-focus.pendingCastingY)>1&&Math.abs(target.getBoundingClientRect().top-focus.pendingCastingTop)>1)return;
 if(!$('#play-content .play-spell-scopes'))return;
 revealCastingEntry(target);
}
function castingEntryTarget(){
 const heading=$('#play-actions-title');
 // In short portrait the heading is clipped to one pixel for screen readers.
 if(heading&&heading.getBoundingClientRect().height<=1){
  return $('#play-content')||heading;
 }
 return heading;
}
function rememberWorkspaceResizeFocus(event,castingEntry=false){
 if(deferredCrestReveal&&event.target!==deferredCrestReveal.target)deferredCrestReveal=null;
 const resourceControl=event.target.closest?.(inventoryAmountSelector)||event.target.closest?.(magicTrackerSelector)||
  event.target.closest?.('#play-summon-stat-block, #skip-to-resources, #play-resource-toggle, #quick-filter-exhausted, #rest, #quick-tools-toggle, #quick-resource-list:focus, #quick-resource-list :is(button, .tracker-empty), [data-play-turn-counter]');
 const castChoice=event.target.closest?.('[data-play-cast-select], [data-play-cast-level]');
 const reading=(castingEntry&&event.target)||event.target.closest?.('#play-remove-active-summon')||
  event.target.closest?.(headerControlSelector)||event.target.closest?.(inventoryReadSelector)||
  event.target.closest?.('#inventory-page :is(#inventory-query, #inventory-attunement, #inventory-search button, [data-inventory-group])')||
  event.target.closest?.('#play-actions-title, .play-spell-scopes button')||
  event.target.closest?.(consumablesFocusSelector+', [data-play-list="items"]:focus, [data-play-read], [data-play-cast], [data-play-spend]')||
  event.target.closest?.('#skip-to-summons, .play-actor-tools button, .play-battle-controls button, #main .workspace-actions button[id], .section-retry, #proposal-filter, #proposal-results :is(summary, [data-review-proposal])')||
  event.target.closest?.('#inventory-page .inventory-pages button, :is(#personal-quest-results, #personal-spell-results, #proposal-results) .map-pagination button')||
  event.target.closest?.(campaignReadingControls)||event.target.closest?.(questReadingControls)||event.target.closest?.(bookToolbarControls+', [data-book-empty]')||
  event.target.closest?.('.campaign-sections button, #campaign-section-heading, #campaign-people-actions button, #campaign-search :is(input, button), #campaign-people-results button, [data-campaign-action="people-back"], #campaign-content [data-campaign-editor]')||
  event.target.closest?.('#catalog-retry, #catalog-book-heading, #catalog-search input[name=q]')||
  event.target.closest?.(catalogDisplayControls)||event.target.closest?.(catalogResultSelector);
 const target=resourceControl||castChoice||reading||event.target.closest?.('.concentration-fold')||event.target.closest?.(workspaceNavButtons);
 workspaceResizeFocus=target?{
  target, reading:Boolean(reading), resource:Boolean(resourceControl), cast:Boolean(castChoice), current:target.getAttribute('aria-current')==='page',
  route:routeVersion, context:SkazStorage.contextKey(),
 }:null;
 if(castChoice||resourceControl||reading)rememberPlayControlVisibility();
}
function clearWorkspaceResizeFocus(event){
 // A breakpoint can blur a hidden button without providing another focus target.
 if(event.target===workspaceResizeFocus?.target&&!event.relatedTarget&&event.target.getClientRects().length){
  workspaceResizeFocus=null;
 }
}
function visibleWorkspaceNavigation(target,current,shortcut){
 const visible=$$(workspaceNavButtons).filter(button=>!button.disabled&&button.getClientRects().length);
 const matchingCurrent=!shortcut&&current&&visible.find(button=>button.getAttribute('aria-current')==='page');
 const destination=target.dataset.page??'campaign';
 const matchingDestination=visible.find(button=>button.dataset.page===destination);
 const compactMap=destination==='map'&&visible.find(button=>button.dataset.page==='campaign');
 return matchingCurrent||matchingDestination||compactMap;
}
function restoreWorkspaceResizeFocus(){
 const focus=workspaceResizeFocus;
 if(!focus||focus.route!==routeVersion||focus.context!==SkazStorage.contextKey()||$('#dialog')?.open)return;
 const {target,current,resource}=focus;
 if((window.visualViewport?.scale??1)!==1&&(target.matches?.(catalogDisplayControls)||target.matches?.(catalogResultSelector)))return;
 if(!target.isConnected||(document.activeElement!==target&&document.activeElement!==document.body))return;
 if(target.classList?.contains?.('concentration-fold')){
  if(!target.getClientRects().length){
   const copy=target.closest('.concentration-question').querySelector('.concentration-copy');
   copy.focus({preventScroll:true});
   revealQuickControl(copy);
  }
  return;
 }
 // A compact Campaign button may temporarily stand in for Map or People.
 // Check before the visible-target shortcut: both can now be in the same rail.
 const shortcut=focus.shortcut;
 if(shortcut?.isConnected&&!shortcut.disabled&&shortcut.getClientRects().length){
  shortcut.focus({preventScroll:true});
  return;
 }
 if(focus.cast){
  if(page!=='play')return;
  // Preserve a deliberate scroll across both window and visualViewport resize.
  // A newly exposed edge of the choice is not a request to centre it.
  if(focus.view?.visible===false){
   if(!target.getClientRects().length)workspaceResizeFocus=null;
   else focus.view={width:window.innerWidth,height:window.innerHeight,visible:false};
   return;
  }
  let choice=target;
  if(!target.getClientRects().length){
   const selector=target.hasAttribute('data-play-cast-select')
    ?'[data-play-cast-level][aria-pressed="true"]':'[data-play-cast-select]';
   choice=target.closest('.play-casting-controls')?.querySelector(selector);
   if(!choice||choice.disabled||!choice.getClientRects().length)return;
   choice.focus({preventScroll:true});
  }
  revealPlayDialogTrigger(choice);
  revealReadingFocus(choice);
  if(workspaceResizeFocus?.target===choice){
   workspaceResizeFocus.view=null;
   rememberPlayControlVisibility();
  }
  return;
 }
 if(target.getClientRects().length){
  if((focus.reading||resource&&(page==='play'||page==='inventory'||page==='spells'))&&document.activeElement===target){
   // window and visualViewport can report the same rotation. A previously
   // offscreen control peeking into the new view is not a request to scroll.
   if((focus.reading||resource&&page==='play'&&target.closest('#quick-resource-list'))&&focus.view?.visible===false){
    focus.view={width:window.innerWidth,height:window.innerHeight,visible:false};
    return;
   }
   if(focus.view?.visible){
    if(target.id==='play-actions-title'||target.id==='play-content'){
     const entry=castingEntryTarget();
     if(entry&&entry!==target)entry.focus({preventScroll:true});
     if(entry)revealCastingEntry(entry);
    }
    else if(hasCardTitle(target))revealCatalogTitle(target);
    else if(target.dataset?.catalogBook!==undefined)revealCatalogBookAfterResize(target);
    else if(focus.reading)revealReadingFocus(target);
    else {
     revealWorkspaceResource(target);
     revealResourceGroup(target);
    }
   }
   focus.view=null;
   rememberPlayControlVisibility();
  }
  return;
 }
 // The fixed skip button sits above the scrollable workspace while focused.
 if(target.id==='skip-to-resources'){focusQuickResourceList();return;}
 if(target.id==='skip-to-summons'&&focus.view?.visible){focusSummons();return;}
 if(focus.reading)return;
 if(resource){
  if(focus.view?.visible===false){workspaceResizeFocus=null;return;}
  focusQuickResourceList();
  return;
 }
 const replacement=visibleWorkspaceNavigation(target,current,shortcut);
 if(!replacement)return;
 replacement.focus({preventScroll:true});
 // focusin creates a fresh record. Carry the shortcut only through automatic
 // handoffs. Manual focus changes and activation discard it as usual.
 if(replacement.dataset.page==='campaign'&&workspaceResizeFocus?.target===replacement){
  // Only the current group itself follows the active section on expansion.
  const followSection=current&&target.dataset.page==='campaign';
  workspaceResizeFocus.shortcut=shortcut??(followSection?null:target);
 }
}
function revealHeroSectionButton(target){
 if(!target?.matches?.('[data-hero-section]'))return;
 const rail=target.closest('.profile-sections');
 if(rail)SkazUI.revealInlineControl(rail,target,{includeOutline:true});
}
document.addEventListener('focusin',rememberWorkspaceResizeFocus);
// A tap also generates mousedown → focus → mouseup. Moving the button
// during that sequence can send the click to the surrounding section.
document.addEventListener('mousedown',event=>{
 pressedWorkspaceControl=event.button===0
  ?event.target.closest?.(workspacePressTargets):null;
},true);
function clearWorkspacePress(){pressedWorkspaceControl=null;}
document.addEventListener('mouseup',clearWorkspacePress,true);
document.addEventListener('keydown',clearWorkspacePress,true);
window.addEventListener('blur',clearWorkspacePress);
$('#main')?.addEventListener('focusin',event=>{
 // A section jump focuses the heading. With all eight editors open,
 // remember its field instead of falling back to the first visible one.
 const section=page==='hero'&&event.target.matches('textarea,.hero-block-header h2')
  ?event.target.closest('.hero-biography-block'):null;
 rememberSheetEditor(event.target.matches('input[data-sheet-number]')?event.target:section?.querySelector('textarea'));
 if(document.body.dataset.concentrationQuestion==='true'&&event.target.matches?.(':is(button,a,summary):focus-visible')){
  requestAnimationFrame(()=>revealBelowCheck(event.target));
 }
 if(event.target.matches?.(workspaceSearchFields)&&SkazUI.keyboardReducesViewport(window.visualViewport,window.innerHeight)){
  syncSearchKeyboardSpace();
  revealReadingFocus(event.target);
 }
 if(page==='library'&&event.target.matches?.('#catalog-return-to-summons:focus-visible'))revealCatalogSearch({layout:true});
 // Tab can leave the fixed menu with the actor controls under the sticky page title.
 if(event.target.matches?.('.play-hero-band :is(a,button):focus-visible, .play-actor-tools button:focus-visible')){
  revealReadingFocus(event.target);
 }
 if(page==='campaign'&&(event.target.id==='campaign-section-heading'||
   event.target.matches?.(':is(.campaign-sections button, #campaign-query, #campaign-search-submit, '+campaignReadingControls+'):focus-visible'))){
  revealReadingFocus(event.target);
 }
 if(page==='journal'&&event.target.matches?.('#proposal-results :is(summary,[data-review-proposal]):focus-visible'))revealReadingFocus(event.target);
 if(page==='quests'&&event.target.matches?.(':is('+questReadingControls+'):focus-visible'))revealReadingFocus(event.target);
 if(page==='spells'&&event.target.matches?.(bookToolbarControls+':focus-visible'))revealReadingFocus(event.target);
 if(page==='inventory'&&event.target.matches?.('#inventory-retry:focus-visible'))revealReadingFocus(event.target);
 if(page==='inventory'&&event.target.matches?.(inventoryAmountSelector)){
  if(event.target.matches(':focus-visible'))revealWorkspaceResource(event.target);
  scheduleWorkspaceNotice();
 }
 // Tab should reveal the price with the name, even when they wrap onto separate lines.
 if(page==='play'&&event.target.matches?.(':is(.play-spell-action, .play-item) :focus-visible:not(:active)')){
  revealReadingFocus(event.target);
 }
 // Older browsers scroll focused slots behind the bottom menu. Pointer presses
 // must keep the row in place until the click has landed.
 if(event.target.matches?.(':is(#edit-sheet-magic, #inventory-undo, .play-combat-bar :is(button, #quick-resource-list)):focus-visible')){
  revealAboveWorkspaceDock(event.target);
  revealBelowFixedCrest(event.target);
 }
 if(page==='spells'&&event.target!==preservingMagicScroll&&event.target.matches?.(magicTrackerSelector+':focus-visible')){
  revealWorkspaceResource(event.target);
 }
 if(page!=='hero')return;
 const target=event.target;
 if(target.matches?.('.hero-toolbar button')){
  revealHeroSectionButton(target);
  rememberHeroFocusView();
 }else if(target.matches?.('.hero-biography-block textarea')){
  // Tab can shrink a previously blurred editor without a viewport resize.
  const before=biographyCursor(target);
  syncHeroKeyboardSpace();
  const view=heroFocusViewport();
  if(view){
   revealHeroEditor(view);
   restoreBiographyScroll(target,before);
  }
  rememberHeroFocusView();
 }else if(target.matches?.('.hero-comparison p')){
  // Read the server version first. A repeated Enter must never confirm it.
  const toolbar=$('#main .hero-toolbar');
  if(toolbar){
   const shift=target.getBoundingClientRect().top-toolbar.getBoundingClientRect().bottom-8;
   if(shift)window.scrollBy({top:Math.floor(shift),behavior:'instant'});
  }
  rememberHeroFocusView();
 }else if(target.matches?.('.hero-comparison summary, .hero-biography button, [data-sheet-number]')){
  if(target!==pressedWorkspaceControl)revealBelowHeroToolbar(target,true);
  rememberHeroFocusView();
 }
});
$('#main')?.addEventListener('focusout',event=>rememberIdleBiography(event.target));
$('#main')?.addEventListener('scroll',event=>{
 const field=event.target;
 const saved=idleBiography.get(field);
 // Ignore scrollbar clamping before the resize event, but keep manual reading positions.
 if(saved&&field!==document.activeElement&&saved.width===field.clientWidth&&saved.height===field.clientHeight){
  rememberIdleBiography(field);
 }
 if(!heroFocusView)return;
 if(event.target===heroFocusView.field||event.target.matches?.('.hero-toolbar .profile-sections'))rememberHeroFocusView();
},{capture:true,passive:true});
const composingSheetFields=new WeakSet();
$('#main')?.addEventListener('compositionstart',event=>{
 if(sheetEdit&&event.target.matches?.('textarea[id^="hero-bio-input-"],input[data-sheet-number]')){
  composingSheetFields.add(event.target);
 }
});
$('#main')?.addEventListener('compositionend',event=>composingSheetFields.delete(event.target));
$('#main')?.addEventListener('input',revealHeroEditorOnInput);
$('#main')?.addEventListener('keyup',revealHeroEditorOnInput);
document.addEventListener('focusout',clearWorkspaceResizeFocus);
// Chromium 94 ignores @container. Measure the stable parent so async spell
// list updates inherit the same layout before keyboard focus is restored.
function syncCastLayout(column){
 if(!column)return;
 const width=column.getBoundingClientRect().width;
 column.classList.toggle('cast-compact',width<=410);
}
function syncPlayReadingOrder(){
 if(page!=='play')return;
 if(typeof CSS!=='undefined'&&!CSS.supports?.('container-type: inline-size'))syncCastLayout($('#play-content'));
 const screen=$('#main > .play-screen');
 const actions=screen?.querySelector(':scope > .play-layout');
 const rail=screen?.querySelector(':scope > .play-combat-bar');
 if(!actions||!rail)return;
 const actionsFirst=getComputedStyle(screen).getPropertyValue('--play-actions-first').trim()==='1';
 if(screen.hasAttribute('data-has-summons')){
  if(actionsFirst&&!screen.hasAttribute('data-play-summon-id'))screen.style.removeProperty('--play-actor-floor');
  else SkazPlay.reserveActorHeight(screen,actionsFirst);
 }
 const focus=document.activeElement, remembered=workspaceResizeFocus;
 // Move existing controls so keyboard order follows the layout and actor changes
 // can't move the arrows by the height of the hero's wallet and resource dock.
 const switcher=screen.querySelector('.play-actor-tools');
 if(switcher){
  const parent=actionsFirst?actions.querySelector('.play-actions'):screen;
  const before=actionsFirst?parent?.firstElementChild:screen.querySelector(':scope > .play-actor-strip');
  if(parent&&before&&switcher!==before&&switcher.nextElementSibling!==before)parent.insertBefore(switcher,before);
 }
 if((actions.nextElementSibling===rail)!==actionsFirst){
  // Detaching a focused rail drops :focus-within. The desktop filter would
  // then hide the exhausted marker before we could give its focus back.
  if(rail.contains(focus))screen.insertBefore(actions,actionsFirst?rail:rail.nextSibling);
  else screen.insertBefore(rail,actionsFirst?actions.nextSibling:actions);
 }
 if((rail.contains(focus)||switcher?.contains(focus))&&focus.getClientRects().length&&document.activeElement===document.body){
  focus.focus({preventScroll:true});
  // Moving the rail fires focusin again after the layout has already changed.
  if(remembered?.target===focus&&workspaceResizeFocus?.target===focus)workspaceResizeFocus.view=remembered.view;
 }
}
function syncSessionMenuViewport(){
 SkazUI.updateSessionMenuViewport($('#session-menu'),window.visualViewport,window.innerHeight);
 if((window.visualViewport?.scale??1)===1)SkazStorage.revealMenuFocus();
}
const workspaceSearchFields='#inventory-page #inventory-query, #personal-spell-search input[name=q], #campaign-query, #catalog-search input[name=q], #personal-quest-search input[name=q]';
function syncSearchKeyboardSpace(){
 const viewport=window.visualViewport;
 // Campaign keeps the same section when navigating from People to Overview.
 const screen=page==='campaign'?$('#campaign-screen'):$(workspaceSearchFields)?.closest?.('section');
 if(!screen)return;
 // On a short list the visual keyboard leaves the document at its old scroll limit.
 if(!SkazUI.keyboardReducesViewport(viewport,window.innerHeight)){
  screen.style.removeProperty('padding-block-end');
 }else if(document.activeElement?.matches?.(workspaceSearchFields+', '+campaignTransferControls)||
   page==='spells'&&document.activeElement?.matches?.(catalogResultSelector)){
  screen.style.paddingBlockEnd=Math.ceil(window.innerHeight-viewport.height)+'px';
 }
}
function revealWorkspaceAfterResize(){
 syncKeyboardDock();
 const fold=$('.concentration-question[data-folded] .concentration-fold');
 if(fold&&!fold.getClientRects().length)setConcentrationFold(fold,false);
 syncCheckClearance();
 syncSearchKeyboardSpace();
 syncPlayReadingOrder();
 if(page==='play')syncResourceTabStop($('#quick-resource-list'));
 if(page==='campaign')syncWorkspaceNavigation();
 restoreWorkspaceResizeFocus();
 if(page==='hero'&&!$('#dialog')?.open)revealHeroSectionButton(document.activeElement);
 // Measure an open menu only after its fixed anchor has followed the sheet.
 syncHeroViewport(true);
 syncSessionMenuViewport();
 if(page==='play')SkazPlay.revealSpellScopeAfterResize($('#main'));
 revealDeferredCrest();
 if(page==='play'&&!$('#dialog')?.open){
  const focused=document.activeElement;
  if((focused?.id==='play-checks-toggle'||focused?.id==='play-checks')&&(window.visualViewport?.scale??1)===1)revealReadingFocus(focused);
  revealQuickControl(document.activeElement?.closest?.('.quick-tools[open] :is(button, summary)'));
 }
 const dialog=$('#dialog');
 if(dialog?.getAttribute('data-dialog-viewport')!=='form'||dialog.hasAttribute('data-reveal-focus-on-resize')){
  revealWorkspaceDialogControl({resized:(window.visualViewport?.scale??1)===1});
 }
 resizeDialogTextarea();
 rememberDialogReadingFocus($('#dialog-content'));
 revealCharacterTabsAtTop();
 revealCatalogSearch({layout:true});
}
function syncHeroViewport(resized){
 if(page!=='hero')return;
 // A small pan can end with scroll alone after the player left the editor.
 // Grow idle fields before shrinking the scrollable space below them.
 const released=window.visualViewport?.scale===1&&!sheetEditorConstrained();
 if(released)biographyDrafts.forEach(releaseHeroKeyboardSpace);
 syncHeroKeyboardSpace();
 if(resized||released)biographyDrafts.forEach(resizeIdleBiography);
 restoreHeroFocusAfterResize();
}
window.addEventListener('resize',revealWorkspaceAfterResize);
window.visualViewport?.addEventListener('resize',revealWorkspaceAfterResize);
window.visualViewport?.addEventListener('scroll',revealCatalogSearch);
window.visualViewport?.addEventListener('scroll',()=>{
 if(window.visualViewport.scale===1)syncHeroViewport(false);
});
window.visualViewport?.addEventListener('scroll',syncSessionMenuViewport);
window.addEventListener('scroll',rememberHeroFocusView,{passive:true});

if(typeof ResizeObserver!=='undefined'){
 // Safe-area changes can shrink an open panel after the viewport resize event.
 const dialogContent=$('#dialog-content');
 if(dialogContent)new ResizeObserver(()=>{
  const field=document.activeElement;
  // Insets can shrink the list after visualViewport.resize. Re-evaluate the
  // compact header before measuring the focused row against the new list.
  if(dialogContent.parentElement?.matches('[data-dialog-viewport="picker"]'))syncDialogViewport();
  // A late inset can clip a focused result even when the viewport hasn't resized.
  const caption=catalogEntryCaption(field);
  if(!(caption||isEntryControl(field)||field?.matches?.('#proposal-source,#review-text,.sheet-review [data-rule-note],.catalog-picker-results button'))||!dialogContent.contains(field)||(window.visualViewport?.scale??1)!==1)return;
  // Leave a deliberately scrolled-away field alone, but restore a clipped input.
  const box=field.getBoundingClientRect(),area=dialogContent.getBoundingClientRect();
  const {top,bottom}=dialogControlViewport(dialogContent,dialogControlRegion(dialogContent,field),field);
  if(box.bottom>area.top&&box.top<area.bottom&&box.height<=bottom-top&&(caption||box.top<top||box.bottom>bottom)){
   revealWorkspaceDialogControl({resized:true});
  }
 }).observe(dialogContent);
 const sessionPanel = $('#session-menu .session-menu-panel');
 if(sessionPanel)new ResizeObserver(()=>{
  if(sessionPanel.contains(document.activeElement)&&(window.visualViewport?.scale??1)===1){
   SkazStorage.revealMenuFocus();
  }
 }).observe(sessionPanel);
 const bar = $('#quick-state');
 const nav = $('.bottomnav');
 const main = $('#main');
 const rootStyle = document.documentElement.style;
 let heading = null;
 let content = null;
 let navWidth = 0;
 let navScrollWidth = 0;
 const campaignEntry=nav?.querySelector('[data-campaign-entry]');
 let lastDockLayout='';
 const sidebarNav=$('.sidebar nav');
 let sidebarHeight=0,sidebarContent=0;
 // A rotation and the subsequent system bars can cause separate reflows.
 const keepResourceVisible = () => {
  const focus=workspaceResizeFocus;
  if(page!=='play'||!focus?.resource||!focus.view?.visible||focus.target!==document.activeElement||
     !bar?.contains(focus.target)||$('#dialog')?.open||(window.visualViewport?.scale??1)!==1)return;
  if(focus.route!==routeVersion||focus.context!==SkazStorage.contextKey())return;
  if(focus.target.id==='quick-resource-list')return revealWorkspaceResource(focus.target);
  revealQuickControl(focus.target);
  revealResourceGroup(focus.target);
 };
 const measureDock = () => {
  // Measure full captions once per layout, never on a manual scroll or a page switch.
  if(nav?.clientWidth){
   const layout=[nav.clientWidth,campaignEntry?.hidden,getComputedStyle(nav.firstElementChild).fontSize].join('/');
   if(layout!==lastDockLayout){
    lastDockLayout=layout;
    nav.removeAttribute('data-short-labels');
    if(nav.scrollWidth>nav.clientWidth)nav.setAttribute('data-short-labels','');
   }
  }
  if(nav && (nav.clientWidth !== navWidth || nav.scrollWidth !== navScrollWidth)){
   navWidth = nav.clientWidth;
   navScrollWidth = nav.scrollWidth;
   SkazUI.revealInlineControl(nav,navigationTarget(nav));
  }
 };
 const measure = () => {
  if(sidebarNav&&(sidebarNav.clientHeight!==sidebarHeight||sidebarNav.scrollHeight!==sidebarContent)){
   sidebarHeight=sidebarNav.clientHeight;
   sidebarContent=sidebarNav.scrollHeight;
   revealSidebarControl(sidebarNav,navigationTarget(sidebarNav));
  }
  measureDock();
  const navHeight = nav && getComputedStyle(nav).display !== 'none' ? nav.getBoundingClientRect().height : 0;
  const bottomBarHeight = bar && getComputedStyle(bar).position === 'fixed' ? bar.getBoundingClientRect().height : 0;
  const titleHeight = heading && getComputedStyle(heading).position === 'sticky' ? heading.getBoundingClientRect().height : 0;
  rootStyle.setProperty('--workspace-header-height', titleHeight + 'px');
  rootStyle.setProperty('--nav-height', navHeight + 'px');
  rootStyle.setProperty('--bottom-reserve', (bottomBarHeight + navHeight + 24) + 'px');
  scheduleWorkspaceNotice();
 };
 const observer = new ResizeObserver(()=>{
  measure();
  if(page==='hero'&&heroFocusView)restoreHeroFocusAfterResize();
  keepResourceVisible();
 });
 for(const element of [bar, nav, campaignEntry, sidebarNav]) if(element) observer.observe(element,{box:'border-box'});
 // Safe-area borders on the dock and padding on the heading can change
 // without resizing either border box or the visual viewport.
 // A late side inset can rewrap the sheet without a viewport resize.
 let biography=null;
 const contentObserver = new ResizeObserver(entries=>{
  if(biography&&heroFocusView)restoreHeroFocusAfterResize();
  if(entries.some(entry=>entry.target===nav))measureDock();
  if(page!=='campaign')scheduleWorkspaceNotice();
  else if(entries.some(entry=>entry.target===nav||entry.target===heading))SkazCampaign.scheduleNotice();
 });
 if(nav)contentObserver.observe(nav);
 // Sheet edits retain the screen wrapper and replace its heading in place.
 // Watch just that child list as well as main, never the editor subtree.
 const changes = main && typeof MutationObserver!=='undefined' ? new MutationObserver(()=>observeWorkspace()) : null;
 const observeWorkspace = () => {
  const nextBiography=main?.querySelector('.hero-biography')||null;
  if(nextBiography!==biography){
   if(biography)contentObserver.unobserve(biography);
   biography=nextBiography;
   if(biography)contentObserver.observe(biography);
  }
  const nextContent = main?.querySelector('.workspace-content') || null;
  if(nextContent!==content){
   if(content)contentObserver.unobserve(content);
   content=nextContent;
   if(content)contentObserver.observe(content,{box:'border-box'});
  }
  const next = main?.querySelector('.play-heading') || null;
  if(next===heading)return;
  if(changes){
   changes.disconnect();
   changes.observe(main,{childList:true});
   if(next?.parentElement && next.parentElement!==main)changes.observe(next.parentElement,{childList:true});
  }
  if(heading){
   observer.unobserve(heading);
   contentObserver.unobserve(heading);
  }
  heading=next;
  if(heading){
   observer.observe(heading,{box:'border-box'});
   contentObserver.observe(heading);
  }
  measure();
 };
 changes?.observe(main,{childList:true});
 window.addEventListener('resize',measure);
 window.addEventListener('scroll',scheduleWorkspaceNotice,{capture:true,passive:true});
 window.visualViewport?.addEventListener('resize',scheduleWorkspaceNotice);
 window.visualViewport?.addEventListener('scroll',scheduleWorkspaceNotice);
 observeWorkspace();
 measure();
}

// A dialog transition can move focus or turn Save into Retry before keyup.
// Guard repeats from the original command, leaving fresh textarea input alone.
let enterFromTransition=false;
document.addEventListener('keydown',event=>{
 if(event.key==='Enter'&&!event.repeat){
  enterFromTransition=Boolean(event.target.closest?.(
   '#dialog .dialog-close, button[data-biography-action], button[data-sheet-action], '+
   '.catalog-picker form, button[data-pick-add], #inventory-add-form, '+
   '#catalog-known, #catalog-prepared, #spellbook-form button, #spellbook-search-back, #spellbook-reader-back'
  ));
 }
 // Focus can move to a new command while the same Enter is still down.
 // Guard the native activation, not individual clicks, taps or fresh key presses.
 if(event.key==='Enter'&&event.repeat&&(enterFromTransition||event.target.closest?.(
  'summary, button[aria-expanded], button[aria-pressed], '+
  '#workspace-health, #play-summon-form input, .hp-entry button, button[data-death-operation], #confirm-death, #cancel-death, '+
  '#workspace-wallet, #inventory-wallet, #wallet-operations button, #wallet-operation-amount, '+
  '.play-actor-tools button, #play-summon-dialog button, #play-remove-active-summon, '+
  '#play-remove-summon-confirmation button, #play-switch-confirmation button, '+
  'button[data-play-turn-counter], #play-turn-form button, #play-turn-form input, '+
  '.play-battle-controls button, #play-initiative-dialog button, button[data-resource][data-delta], button[data-counter-delta], '+
  'button[data-play-cast], button[data-play-spend], button[data-play-charges], button[data-play-prepare], '+
  'button[data-inventory-remove], button[data-inventory-charges], button[data-inventory-delta], '+
  'button[data-inventory-read], button[data-personal-spell], #personal-spell-retry, #spellbook-save, '+
  '#play-note, #quick-note, #quick-note-save, #add-note, #save-note, '+
  ':is(#play-cast-form,#play-manual-cast-form,#inventory-remove-form,#charges-form) :is(button,input[type="number"])'
 ))){
  event.preventDefault();
  return;
 }
 if(event.key==='Tab')undoTabFocus?.(event);
 // Programmatic refocus after a late book response must preserve manual scroll.
 if(event.key==='Tab'&&!event.defaultPrevented&&(page==='library'||page==='spells')&&!$('#dialog')?.open){
  const route=routeVersion,previous=document.activeElement;
  requestAnimationFrame(()=>{
   const target=document.activeElement;
   if(route!==routeVersion||target===previous||!target?.matches?.(catalogResultSelector))return;
   if(hasCardTitle(target)&&target.matches(':focus-visible'))revealCatalogTitle(target);
  });
 }
 if(event.key==='Escape'&&!event.defaultPrevented&&!event.isComposing&&!$('#dialog')?.open){
  const quickMenu=event.target.closest?.('.quick-tools[open]');
  const menu=quickMenu||$('#session-menu');
  if(!menu?.open)return;
  menu.open=false;
  const summary=menu.querySelector('summary');
  if(quickMenu){
   event.preventDefault();
   summary?.focus({preventScroll:true});
   revealQuickControl(summary);
  }else summary?.focus();
 }
});
function dismissOutsideSessionMenu({target}){
 const menu=$('#session-menu');
 // Keep Undo stationary through pointerdown and focus until its click is handled.
 if(menu?.open&&!target.closest?.('#session-menu, #toast #undo'))menu.open=false;
}
document.addEventListener('focusin',dismissOutsideSessionMenu);
document.addEventListener('pointerdown',dismissOutsideSessionMenu);
// Keep spent rows in place across consecutive presses, including the Tab
// detour through Undo. Otherwise the next circle moves under the finger.
document.addEventListener('focusout',event=>{
 const list=event.target.closest?.('#quick-resource-list');
 if(!list&&event.target.id!=='undo')return;
 const next=event.relatedTarget;
 if(next?.closest?.('#quick-resource-list, #undo')){
  if(list)event.target.closest('[data-resource-exhausted]')?.setAttribute('data-resource-held','');
  return;
 }
 document.querySelectorAll('#quick-resource-list [data-resource-held]').forEach(group=>group.removeAttribute('data-resource-held'));
});
let quickResourcePress=null,quickResourceReleaseTimer;
function releaseQuickResourcePress(){
 clearTimeout(quickResourceReleaseTimer);
 quickResourcePress?.group.removeAttribute('data-resource-press-focus');
 quickResourcePress=null;
}
function deferQuickResourceRelease(delay){
 clearTimeout(quickResourceReleaseTimer);
 quickResourceReleaseTimer=setTimeout(releaseQuickResourcePress,delay);
}
document.addEventListener('pointerdown',event=>{
 if(event.isPrimary!==false){
  releaseQuickResourcePress();
  const target=event.target.closest?.('#quick-resource-list button');
  const focused=document.activeElement?.closest?.('#quick-resource-list [data-resource-exhausted]');
  // A touch click can follow focus changing on pointer release. Keep the old row in place until it lands.
  if(event.button===0&&target&&focused&&!focused.contains(target)){
   focused.setAttribute('data-resource-press-focus','');
   quickResourcePress={group:focused,pointerId:event.pointerId};
  }
 }
});
document.addEventListener('pointerup',event=>{
 if(quickResourcePress?.pointerId===event.pointerId)deferQuickResourceRelease(400);
});
document.addEventListener('pointercancel',event=>{
 if(quickResourcePress?.pointerId===event.pointerId)releaseQuickResourcePress();
});

SkazCharacterSheet.bindTrackerGestures(touchTargetChanged);
