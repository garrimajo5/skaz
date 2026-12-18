import { AppError, validateState } from './state.mjs';
import { featOriginFromChoice, validateFeatOrigin, isFeatAbilityBelowPrerequisite, resizeFeatCounters } from './class-feats.mjs';
import { projectMulticlassPreview } from './multiclass-preview.mjs';
import { normalizeAbilityIncreases } from './class-progression.mjs';
import { firstReviewedEntry } from './multiclass-legacy-evidence.mjs';
import { prepareWizardLearning } from './multiclass-wizard-learning.mjs';
import { prepareClassLearning,readLevelSpellSelections } from './multiclass-class-learning.mjs';
import {chooseArtificerSpecialty,isArtificerSpecialtyId} from './multiclass-subclasses.mjs';
import {chooseNativeSubclass,isNativeSubclassId} from './multiclass-native-subclass.mjs';
import {landCantripAlreadyKnown,landSelectionFields,readNativeLandChoice} from './multiclass-native-land.mjs';

const exact=(value,fields)=>value&&typeof value==='object'&&!Array.isArray(value)&&
 Object.keys(value).length===fields.length&&fields.every(field=>Object.hasOwn(value,field));
const id=value=>typeof value==='string'&&/^[a-zA-Z0-9-]{8,80}$/u.test(value);
const bounded=(value,min,max)=>Number.isSafeInteger(value)&&value>=min&&value<=max;
const fields=['version','mutationId','expectedRevision','characterId','classKey','hitPoints','choice','reviewedManually'];

export function validateMulticlassHitPoints(value) {
 if(exact(value,['kind'])&&value.kind==='fixed')return {kind:'fixed'};
 if(exact(value,['kind','value'])&&value.kind==='roll'&&bounded(value.value,1,12))return {kind:'roll',value:value.value};
 if(exact(value,['kind','maximum'])&&value.kind==='manual'&&bounded(value.maximum,1,999))return {kind:'manual',maximum:value.maximum};
 throw new AppError(422,'Выбери фиксированные хиты, результат броска или свой максимум');
}

function validateChoice(value) {
 if(value?.kind==='manual'&&(exact(value,['kind'])||exact(value,['kind','agreedWithGm'])&&typeof value.agreedWithGm==='boolean')) {
  return {kind:'manual',agreedWithGm:value.agreedWithGm??false};
 }
 if(exact(value,['kind','feat'])&&value.kind==='feat') {
  const submitted=value.feat;
  const source=(Object.hasOwn(submitted??{},'catalogId'))?'catalogId':'name';
  const fields=[source,...(Object.hasOwn(submitted??{},'agreedWithGm')?['agreedWithGm']:[])];
  if(!exact(submitted,fields)||fields.includes('agreedWithGm')&&typeof submitted.agreedWithGm!=='boolean') {
   throw new AppError(422,'Выбери один источник черты и укажи отметку согласования при необходимости');
  }
  const id=submitted[source],label=source==='name'&&typeof id==='string'?id.trim():id;
  return {kind:'feat',feat:validateFeatOrigin({[source]:label,agreedWithGm:submitted.agreedWithGm??false})};
 }
 if(exact(value,['kind','increases'])&&value.kind==='abilities') {
  const increases=normalizeAbilityIncreases(value.increases);
  if(increases)return {kind:'abilities',increases};
 }
 throw new AppError(422,'Подтверди ручной шаг, выбери черту или внеси улучшение характеристик');
}

export function validateMulticlassRaise(value) {
 const withBook=Object.hasOwn(value??{},'bookSelections'),withSpells=Object.hasOwn(value??{},'spellSelections');
 const withReplacement=Object.hasOwn(value??{},'spellReplacement'),withSpecialty=Object.hasOwn(value??{},'subclassId');
 const accepted=[...fields,...(withBook?['bookSelections']:[]),...(withSpells?['spellSelections']:[]),
  ...(withReplacement?['spellReplacement']:[]),...(withSpecialty?['subclassId']:[]),
  ...landSelectionFields.filter(field=>Object.hasOwn(value??{},field))];
 if(!exact(value,accepted)||value.version!==1||!id(value.mutationId)||!id(value.characterId)||
   !Number.isSafeInteger(value.expectedRevision)||value.expectedRevision<0||
   typeof value.classKey!=='string'||value.classKey.trim()!==value.classKey||
   !bounded(value.classKey.length,1,120)||value.reviewedManually!==true||
   withSpecialty&&!isArtificerSpecialtyId(value.subclassId)&&!isNativeSubclassId(value.subclassId)) {
  throw new AppError(422,'Подтверди выбранную ступень и ручную сверку остальных классовых эффектов');
 }
 const {version,mutationId,expectedRevision,characterId,classKey,reviewedManually}=value;
 return {version,mutationId,expectedRevision,characterId,classKey,
  hitPoints:validateMulticlassHitPoints(value.hitPoints),choice:validateChoice(value.choice),reviewedManually,
  ...readLevelSpellSelections(value),...(withSpecialty?{subclassId:value.subclassId}:{}),...readNativeLandChoice(value)};
}

export function multiclassLevelHitPoints(state,hitPoints,plan) {
 const maxHp=hitPoints.kind==='manual'?hitPoints.maximum:state.maxHp+plan.hitPoints.maximumDelta;
 return validateState({...state,maxHp});
}

export function buildMulticlassRaise(current,request,graph,lookup,previewLookup) {
 if(current.advancement&&!firstReviewedEntry(graph))throw new AppError(409,'Сначала перенеси наследуемую историю класса в совместимый режим повышения');
 const {classKey,hitPoints,choice,subclassId}=request;
 const land=readNativeLandChoice(request);
 const row=graph.classes.find(candidate=>candidate.key===classKey&&candidate.confirmed===1);
 if(!row||!Number.isSafeInteger(row.level))throw new AppError(409,'Выбранная строка класса требует сверки');
 const specialty=chooseArtificerSpecialty(graph,row,isArtificerSpecialtyId(subclassId)?subclassId:undefined);
 const native=chooseNativeSubclass(current,graph,{...row,level:row.level+1},isNativeSubclassId(subclassId)?subclassId:undefined);
 const plan=projectMulticlassPreview(current,{characterId:request.characterId,expectedRevision:request.expectedRevision,
  selection:{kind:'raise',classKey,...(subclassId!==undefined?{subclassId}:{}),...land}},()=>graph,{
   hpMethod:hitPoints.kind==='roll'?'roll':'fixed',
   hpRoll:hitPoints.kind==='roll'?hitPoints.value:null,
   abilityIncreases:choice.kind==='abilities'?choice.increases:null,lookupSpell:previewLookup,
  }).plan;

 const canRecordManual=plan.mode==='manual'&&hitPoints.kind==='manual'&&
  ['manual','feat'].includes(choice.kind)&&['character-at-maximum','constitution-unconfirmed'].includes(plan.reason);
 if(plan.mode!=='review'&&!canRecordManual) {
  const message={
   'ability-improvement-unverified':'Поправки к характеристикам требуют сверки. Доступен ручной путь.',
   'step-has-no-ability-improvement':'На этой ступени нет автоматического улучшения. Доступен ручной путь.',
  }[plan.reason]??'Уровни или хиты требуют ручной сверки';
  throw new AppError(409,message);
 }

 const feat=choice.kind==='feat'?featOriginFromChoice(choice.feat,lookup):null;
 const oldMax=current.state.maxHp;
 const state=multiclassLevelHitPoints(current.state,hitPoints,plan);
 const maximum=state.maxHp;
 const heroBefore=current.characterSheet.level;
 const event={key:request.mutationId,classKey,classBefore:row.level,classAfter:row.level+1,
  heroBefore,heroAfter:heroBefore+1};
 const learning=request.bookSelections?prepareWizardLearning({current,graph,row,event,
  selection:request.bookSelections,bookChoice:plan.spellChoices?.bookChoice,lookup}):null;
 const learningGraph=native?.choice?{...graph,
  subclasses:native.origin?[...(graph.subclasses??[]),{...native.origin,eventKey:event.key}]:graph.subclasses,
  events:[...graph.events,event],
  eventReviews:[...(graph.eventReviews??[]),{eventKey:event.key,review:{nativeSubclassChoice:native.choice}}],
 }:graph;
 const classLearning=request.spellSelections||request.spellReplacement?prepareClassLearning({current,graph:learningGraph,classId:row.classId,event,
  selection:request.spellSelections,replacement:request.spellReplacement,lookup}):null;
 const abilities=plan.updatedAbilities??null;
 const changes=abilities?Object.keys(abilities).flatMap(ability=>{
  const before=current.characterStats.abilities[ability],after=abilities[ability];
  return before===after?[]:[{ability,before,after}];
 }):[];
 const warnings=[];
 if(canRecordManual)warnings.push(plan.reason);
 if(choice.kind==='feat'&&!plan.featChoice)warnings.push('feat-outside-class-step');
 if(isFeatAbilityBelowPrerequisite(feat?.catalogId,current.characterStats?.abilities))warnings.push('feat-ability-prerequisite');
 if(choice.kind==='manual'&&plan.featChoice)warnings.push('ability-choice-manual');
 if(specialty&&!specialty.plan.selectedId)warnings.push(...specialty.plan.warnings);
 if(land.landCantripId!==undefined&&
   landCantripAlreadyKnown([...graph.spells,...(classLearning?.addSources??[])],classKey,land.landCantripId)){
  warnings.push('land-cantrip-already-known');
 }
 const review={hitPointMethod:hitPoints.kind,choice:choice.kind,
  agreedWithGm:choice.kind==='manual'?choice.agreedWithGm:choice.feat?.agreedWithGm??false,
  maximumBefore:oldMax,maximumAfter:maximum,abilityChanges:changes,warnings,
  ...(learning?{book:learning.review}:{}),...(classLearning?{classLearning:classLearning.review}:{}),
  ...(specialty?.choice?{specialtyChoice:specialty.choice}:{}),
  ...(native?.choice?{nativeSubclassChoice:native.choice}:{}),
  ...(Object.keys(land).length?{nativeLandChoice:land}:{})};
 const origin=specialty?.origin??native?.origin;
 return {state,characterSheet:{...current.characterSheet,level:event.heroAfter,
  counters:resizeFeatCounters(current.characterSheet.counters,current.classFeats,event.heroBefore,event.heroAfter)},
  characterStats:abilities?{...current.characterStats,abilities}:null,event,review,feat,learning,classLearning,
  newSubclass:origin?{...origin,eventKey:event.key}:null};
}
