import {classFeatureDetails} from './class-features.mjs';
import {AppError} from './state.mjs';
import {readFileSync} from 'node:fs';
import ProfileRules from '../client/profile-rules.js';
const data=JSON.parse(readFileSync(new URL('../catalog/srd51-class-progression.json',import.meta.url),'utf8'));
const classes=new Map(data.classes.map(c=>[c.slug,c]));
const normalizeClassName=name=>name.normalize('NFC').trim().toLowerCase().replaceAll('ё','е');
const classAliases=new Map(data.classes.flatMap(({slug,name})=>[slug,name.ru,name.en].map(alias=>[normalizeClassName(alias),slug])));
classAliases.set('изобретатель','artificer');
classAliases.set('artificer','artificer');

export function recognizedSheetClass(className){
 if(typeof className!=='string')return null;
 const slug=classAliases.get(normalizeClassName(className));
 if(slug==='artificer')return {slug,name:'Изобретатель'};
 const match=classes.get(slug);
 return match?{slug:match.slug,name:match.name.ru}:null;
}

const classAnnotations=/\([^()[\]]*\)|\[[^()[\]]*\]/gu;
const classSeparators=/\s+(?:и|and)\s+|[/,+;&·•\r\n]/iu;
const classLevelSuffix=/\s*(?:[-–—:]\s*)?(?:(?:уровень|ур\.?|level|lvl\.?)\s+)?\d+(?:-(?:й|го))?(?:\s*(?:ур\.?|уров(?:ень|ня)|levels?|lvl\.?))?$/iu;

function withoutClassAnnotations(label){
 // Remove innermost complete groups first so their separators cannot split the label.
 let previous;
 do{
  previous=label;
  label=label.replace(classAnnotations,' ');
 }while(label!==previous);
 return label;
}


// A free-form label can show that a single-class calculation is inapplicable.
// Never derive a class level or establish advancement history from that label.
export function automaticAdvancementRestriction(className){
 if(typeof className!=='string')return null;
 const namedClasses=withoutClassAnnotations(className).split(classSeparators).map(part=>{
  const label=normalizeClassName(part);
  return classAliases.get(label.replace(classLevelSuffix,'').trim());
 }).filter(Boolean);
 return new Set(namedClasses).size>1?'В листе указано несколько классов. Внеси новые уровни вручную: автоматическое повышение пока использует уровень одного класса.':null;
}

export class AdvancementHitRollError extends AppError {
 constructor(message){super(422,message);}
}

const integer=(n,min,max,label,ErrorType=Error)=>{if(!Number.isSafeInteger(n)||n<min||n>max)throw new ErrorType(label);return n;};
export function classProgression(slug,level){
 integer(level,1,20,'Уровень должен быть от 1 до 20');
 const c=classes.get(slug);if(!c)throw new Error('Класс пока не поддерживается: '+slug);
 return structuredClone({...c,levels:undefined,progression:c.levels[level-1]});
}
export function classFeatureReference(classId,level){
 classProgression(classId,level); // Validate both class and level before collecting help.
 const keys=classes.get(classId).levels.slice(0,level).flatMap(row=>row.featuresEn);
 const latest=new Map();
 for(const detail of classFeatureDetails(classId,keys))if(detail.id)latest.set(detail.id,detail);
 return [...latest.values()];
}
export function classList(){return data.classes.map(c=>({id:c.id,slug:c.slug,name:{...c.name}}));}

/** Hit points gained after character level 1, including the first level in a new class. */
export function previewAdvancementHitPoints({
 hitDie, characterLevel, constitution, previousConstitution=constitution, hpMethod='fixed', hpRoll=null,
}){
 integer(characterLevel,1,19,'Текущий уровень персонажа должен быть от 1 до 19');
 if(![6,8,10,12].includes(hitDie))throw new Error('Неизвестная кость хитов');
 integer(constitution,1,30,'Телосложение должно быть от 1 до 30');
 integer(previousConstitution,1,30,'Прежнее Телосложение должно быть от 1 до 30');
 if(!['fixed','roll'].includes(hpMethod))throw new Error('Выбери фиксированные хиты или бросок');
 if(hpMethod==='roll')integer(hpRoll,1,hitDie,'Введи целый результат броска от 1 до '+hitDie+'.',AdvancementHitRollError);
 else if(hpRoll!==null)throw new Error('При фиксированных хитах бросок не нужен');
 const con=Math.floor((constitution-10)/2),oldCon=Math.floor((previousConstitution-10)/2);
 const hpBase=hpMethod==='roll'?hpRoll:hitDie/2+1;
 const hpFromLevel=Math.max(1,hpBase+con),hpRetroactive=(con-oldCon)*characterLevel;
 return {method:hpMethod,base:hpBase,constitutionModifier:con,fromLevel:hpFromLevel,retroactive:hpRetroactive,maximumDelta:hpFromLevel+hpRetroactive};
}


// Pure preview: no campaign writes, no guessing from a free-form class name.
// A future commit command must validate this result again against the current revision.
/**
 * fromLevel and toLevel select the class table. characterLevel is the total before the step.
 * @param {{classId:string,fromLevel:number,toLevel:number,characterLevel?:number,constitution:number,previousConstitution?:number,hpMethod?:'fixed'|'roll',hpRoll?:number|null}} step
 */
export function wizardBookProgression(level){
 return Number.isSafeInteger(level)&&level>=1&&level<=20
  ? {id:'wizard:'+level+':spellbook-spells',kind:'spellbook-spells',count:level===1?6:2,required:true}
  : null;
}

const artificerAbilityImprovementLevels=new Set([4,8,12,16,19]); // Tasha's, Artificer class table.

export function classAbilityImprovementChoice(classId,level){
 if(!Number.isSafeInteger(level)||level<2||level>20)return null;
 const available=classId==='artificer'?artificerAbilityImprovementLevels.has(level):
  classes.get(classId)?.levels[level-1].featuresEn.includes('Ability Score Improvement');
 const kind='ability-score-improvement-or-feat';
 return available?{id:classId+':'+level+':'+kind,kind,count:1,required:true}:null;
}

export function previewClassLevel(step){
 const {classId,fromLevel,toLevel,constitution,previousConstitution=constitution,hpMethod='fixed',hpRoll=null}=step;
 const characterLevel=Object.hasOwn(step,'characterLevel')?step.characterLevel:fromLevel;
 integer(fromLevel,1,19,'Текущий уровень должен быть от 1 до 19');
 integer(characterLevel,fromLevel,19,'Уровень персонажа до повышения должен быть не ниже уровня класса и не выше 19');
 if(toLevel!==fromLevel+1)throw new Error('Повышай уровень по одному, чтобы не пропустить выбор');
 const before=classProgression(classId,fromLevel),after=classProgression(classId,toLevel),a=before.progression,b=after.progression;
 const hitPoints=previewAdvancementHitPoints({hitDie:after.hitDie,characterLevel,constitution,previousConstitution,hpMethod,hpRoll});
 const choices=[];
 const add=(id,count,required=true)=>choices.push({id:classId+':'+toLevel+':'+id,kind:id,count,required});
 if(toLevel===after.subclassLevel)add('subclass',1);
 const abilityChoice=classAbilityImprovementChoice(classId,toLevel);
 if(abilityChoice)choices.push(abilityChoice);
 const cantrips=Math.max(0,(b.cantrips||0)-(a.cantrips||0));if(cantrips)add('cantrips',cantrips);
 let known=Math.max(0,(b.spellsKnown||0)-(a.spellsKnown||0));
 if(classId==='bard'&&b.featuresEn.includes('Magical Secrets')){add('magical-secrets',2);known-=2;}
 if(known)add('known-spells',known);
 if(['bard','ranger','sorcerer','warlock'].includes(classId)&&a.spellsKnown>0)add('replace-known-spell',1,false);
 if(classId==='wizard')choices.push(wizardBookProgression(toLevel));
 if(b.featuresEn.includes('Expertise'))add('expertise',2);
 if(b.featuresEn.includes('Fighting Style'))add('fighting-style',1);
 if(b.featuresEn.includes('Metamagic'))add('metamagic',toLevel===3?2:1);
 if(classId==='warlock'){
  const invocations=b.invocationsKnown-a.invocationsKnown;if(invocations)add('invocations',invocations);
  if(toLevel>=3)add('replace-invocation',1,false);
  if(toLevel===3)add('pact-boon',1);
  if([11,13,15,17].includes(toLevel))add('mystic-arcanum',1);
 }
 if(classId==='ranger'){
  if([6,14].includes(toLevel))add('favored-enemy-and-language',1);
  if([6,10].includes(toLevel))add('favored-terrain',1);
 }
 if(classId==='wizard'&&toLevel===18)add('spell-mastery',2);
 if(classId==='wizard'&&toLevel===20)add('signature-spells',2);
 return {ruleset:'5e-2014',classId,fromLevel,toLevel,sourcePage:after.sourcePage,
  hitPoints,
  proficiency:{before:ProfileRules.proficiency(characterLevel),after:ProfileRules.proficiency(characterLevel+1)},
  automaticTableValues:{before:a,after:b},
  choices,
  featureDetails:classFeatureDetails(classId,b.featuresEn),
  priorFeatureDetails:classFeatureReference(classId,fromLevel),
  requiresFeatureReview:b.featuresEn.filter(f=>f!=='Ability Score Improvement'),
  limitations:['Только один класс; без мультикласса и дополнительных правил.','Полные подклассы и описания всех классов ещё не подключены. Пояснение или табличное значение не означает применение умения.','Этот модуль строит предпросмотр и не изменяет игру, текущие хиты или ресурсы.']};
}

// Used only for resources already explicitly managed by class progression.
// Manual counters must not be silently adopted by a matching display name.
export function resizeManagedResource(resource,nextMaximum){
 integer(resource.max,0,9999,'Неверный прежний максимум');integer(resource.current,0,resource.max,'Неверный остаток');integer(nextMaximum,0,9999,'Неверный новый максимум');
 const spent=resource.max-resource.current;
 return {...resource,max:nextMaximum,current:Math.max(0,nextMaximum-spent)};
}
const spellLists=JSON.parse(readFileSync(new URL('../catalog/srd51-class-spells.json',import.meta.url),'utf8')).classes;
const allSpells=new Map(Object.values(spellLists).flat().map(s=>[s.spellId,s.level]));
const spellChoiceKinds=new Set(['cantrips','known-spells','replace-known-spell','spellbook-spells','magical-secrets','mystic-arcanum']);
export function spellChoiceOptions(classId,level,kind,{knownIds=[]}={}){
 const c=classProgression(classId,level),row=c.progression;
 if(!spellChoiceKinds.has(kind))throw new Error('Выбор заклинаний пока не поддерживается: '+kind);
 if(!Array.isArray(knownIds)||new Set(knownIds).size!==knownIds.length||knownIds.some(id=>!allSpells.has(id)))throw new Error('Неверный список известных заклинаний');
 const known=new Set(knownIds);
 const maximum=row.pactSlotLevel||row.spellSlots?.reduce((max,n,i)=>n?i+1:max,0)||0;
 const list=kind==='magical-secrets'?[...allSpells].map(([spellId,level])=>({spellId,level})):spellLists[classId]||[];
 return list.filter(s=>!known.has(s.spellId)&&(
  kind==='cantrips'?s.level===0:
  kind==='mystic-arcanum'?classId==='warlock'&&[11,13,15,17].includes(level)&&s.level===(level+1)/2:
  s.level>= (kind==='magical-secrets'?0:1)&&s.level<=maximum
 )).map(s=>({spellId:s.spellId,level:s.level}));
}
export function validateSpellChoice(plan,choiceId,selectedIds,{knownIds=[]}={}){
 // Recompute the permitted choice rather than trusting client-supplied counts.
 const authoritative=previewClassLevel({classId:plan.classId,fromLevel:plan.fromLevel,toLevel:plan.toLevel,constitution:10});
 const choice=authoritative.choices.find(c=>c.id===choiceId);
 if(!choice||!spellChoiceKinds.has(choice.kind))throw new Error('Неизвестный выбор заклинаний');
 if(!Array.isArray(selectedIds)||new Set(selectedIds).size!==selectedIds.length||selectedIds.length!==choice.count)throw new Error('Нужно выбрать '+choice.count+' разных заклинаний');
 const allowed=new Set(spellChoiceOptions(plan.classId,plan.toLevel,choice.kind,{knownIds}).map(s=>s.spellId));
 if(selectedIds.some(id=>!allowed.has(id)))throw new Error('Заклинание недоступно этому классу или уровню либо уже известно');
 return [...selectedIds];
}

const resourceId = (classId, key) => 'class-' + classId + '-' + key;
const spellSlotKey = circle => 'slot-' + circle;
const pactSlotKey = 'pact-slots';
const spellSlotKeys = [pactSlotKey, ...Array.from({length: 9}, (_, index) => spellSlotKey(index + 1))];

/** @param {{classId: string, resources: Array<{resourceId: string, counterId: string}>} | null} ledger */
export function boundSpellSlotCounterIds(ledger) {
 if (!ledger) return [];
 const slotIds = new Set(spellSlotKeys.map(key => resourceId(ledger.classId, key)));
 return ledger.resources.filter(resource => slotIds.has(resource.resourceId)).map(resource => resource.counterId);
}

const extraAttackMaximums=new Map([
 ['Extra Attack',2],
 ['Extra Attack (2)',3],
 ['Extra Attack (3)',4],
]);

/** Number of attacks per normal Attack action granted by the base class. */
export function baseClassAttackActionMaximum(classId,level){
 classProgression(classId,level);
 let maximum=1;
 for(const row of classes.get(classId).levels.slice(0,level)){
  for(const name of row.featuresEn){
   maximum=Math.max(maximum,extraAttackMaximums.get(name)??1);
  }
 }
 return maximum;
}

export function classChannelDivinityMaximum(classId,level){
 if(classId==='cleric'&&level>=2)return level>=18?3:level>=6?2:1;
 return classId==='paladin'&&level>=3?1:0;
}

export function classResourceMaximums(classId,level,abilities){
 const c=classProgression(classId,level),r=c.progression;
 for(const key of ['str','dex','con','int','wis','cha'])integer(abilities?.[key],1,30,'Нужны все шесть характеристик 1–30');
 const mod=key=>Math.floor((abilities[key]-10)/2),resources=[];
 const add=(key,name,max,recovery)=>resources.push({id:resourceId(classId,key),name,max,recovery});
 for(const [i,max] of (r.spellSlots||[]).entries())if(max)add(spellSlotKey(i+1),'Ячейки '+(i+1)+' круга',max,'long-rest');
 if(classId==='barbarian')add('rage','Ярость',r.rages,'long-rest');
 if(classId==='bard')add('inspiration','Вдохновение барда',Math.max(1,mod('cha')),level>=5?'short-rest':'long-rest');
 const channel=classChannelDivinityMaximum(classId,level);
 if(classId==='cleric'&&channel)add('channel','Божественный канал',channel,'short-rest');
 if(classId==='druid'&&level>=2)add('wild-shape','Дикий облик',level===20?null:2,'short-rest');
 if(classId==='fighter'){
  add('second-wind','Второе дыхание',1,'short-rest');
  if(level>=2)add('action-surge','Всплеск действий',level>=17?2:1,'short-rest');
  if(level>=9)add('indomitable','Упорный',level>=17?3:level>=13?2:1,'long-rest');
 }
 if(classId==='monk'&&level>=2)add('ki','Ци',r.kiPoints,'short-rest-with-meditation');
 if(classId==='paladin'){
  add('divine-sense','Божественное чувство',Math.max(0,1+mod('cha')),'long-rest');
  add('lay-on-hands','Наложение рук',5*level,'long-rest');
  if(channel)add('channel','Божественный канал',channel,'short-rest');
  if(level>=14)add('cleansing-touch','Очищающее касание',Math.max(1,mod('cha')),'long-rest');
 }
 if(classId==='rogue'&&level===20)add('stroke-of-luck','Удача',1,'short-rest');
 if(classId==='sorcerer'&&level>=2)add('sorcery','Единицы чародейства',r.sorceryPoints,'long-rest');
 if(classId==='warlock'){
  if(level===20)add('eldritch-master','Таинственный мастер',1,'long-rest');
  add(pactSlotKey,'Ячейки магии договора '+r.pactSlotLevel+' круга',r.pactSlots,'short-rest');
  for(const [at,circle] of [[11,6],[13,7],[15,8],[17,9]])if(level>=at)add('arcanum-'+circle,'Таинственный арканум '+circle+' круга',1,'long-rest');
 }
 if(classId==='wizard')add('arcane-recovery','Магическое восстановление',1,'day');
 return resources;
}

export function applyAbilityScoreChoice(plan,abilities,increases){
 const p=previewClassLevel({classId:plan.classId,fromLevel:plan.fromLevel,toLevel:plan.toLevel,constitution:10});
 if(!p.choices.some(c=>c.kind==='ability-score-improvement-or-feat'))throw new Error('На этом уровне нет повышения характеристик');
 return applyAbilityScoreIncreases(abilities,increases);
}

const abilityScoreIds=['str','dex','con','int','wis','cha'];

export function normalizeAbilityIncreases(increases){
 if(!increases||typeof increases!=='object'||Array.isArray(increases)||
   Object.keys(increases).some(key=>!abilityScoreIds.includes(key)||!Number.isSafeInteger(increases[key])||
    increases[key]<0||increases[key]>2))return null;
 return Object.fromEntries(abilityScoreIds.map(key=>[key,increases[key]??0]));
}

export function applyAbilityScoreIncreases(abilities,increases){
 const keys=abilityScoreIds;
 if(!increases||typeof increases!=='object'||Array.isArray(increases)||Object.keys(increases).length!==6||Object.keys(increases).some(k=>!keys.includes(k)))throw new Error('Нужны шесть прибавок характеристик');
 const result={};let sum=0;
 for(const key of keys){
  integer(abilities?.[key],1,30,'Неверная характеристика');integer(increases[key],0,2,'Прибавка должна быть от 0 до 2');
  sum+=increases[key];result[key]=abilities[key]+increases[key];
  if(increases[key]>0&&result[key]>20)throw new Error('Обычное повышение не может поднять характеристику выше 20');
 }
 if(sum!==2)throw new Error('Распредели ровно два пункта');
 return result;
}

export function preparedSpellLimit(classId,level,abilityScore){
 const c=classProgression(classId,level);
 integer(abilityScore,1,30,'Неверная заклинательная характеристика');
 if(!['cleric','druid','paladin','wizard'].includes(classId)||!c.progression.spellSlots.some(n=>n>0))return null;
 return Math.max(1,Math.floor((abilityScore-10)/2)+(classId==='paladin'?Math.floor(level/2):level));
}
