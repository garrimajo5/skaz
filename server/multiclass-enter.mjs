import {AppError} from './state.mjs';
import {resizeFeatCounters} from './class-feats.mjs';
import {projectMulticlassPreview} from './multiclass-preview.mjs';
import {recognizedSheetClass} from './class-progression.mjs';
import {readEntrySelections,recordEntryTraining} from './multiclass-entry.mjs';
import {multiclassLevelHitPoints,validateMulticlassHitPoints} from './multiclass-raise.mjs';
import {confirmedSingleClassKey} from './multiclass-legacy-link.mjs';
import {firstReviewedEntry} from './multiclass-legacy-evidence.mjs';
import {prepareClassLearning,readLevelSpellSelections} from './multiclass-class-learning.mjs';
import {prepareWizardLearning} from './multiclass-wizard-learning.mjs';
import {chooseNativeSubclass,nativeSubclassLevel} from './multiclass-native-subclass.mjs';

const fields=['version','mutationId','expectedRevision','characterId','classId',
 'hitPoints','selections','reviewedManually','agreedWithGm'];
const id=value=>typeof value==='string'&&/^[a-zA-Z0-9-]{8,80}$/u.test(value);

export function validateMulticlassEnter(value) {
 const {version,mutationId,expectedRevision,characterId,classId,reviewedManually,agreedWithGm=false,subclassId}=value??{};
 const accepted=[...(Object.hasOwn(value??{},'agreedWithGm')?fields:fields.slice(0,-1)),
  ...['spellSelections','bookSelections','subclassId'].filter(field=>Object.hasOwn(value??{},field))];
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length!==accepted.length||
   !accepted.every(field=>Object.hasOwn(value,field))||version!==1||!id(mutationId)||!id(characterId)||
   !Number.isSafeInteger(expectedRevision)||expectedRevision<0||
   typeof classId!=='string'||recognizedSheetClass(classId)?.slug!==classId||
   reviewedManually!==true||typeof agreedWithGm!=='boolean'||
   Object.hasOwn(value,'subclassId')&&nativeSubclassLevel(classId,subclassId)===null) {
  throw new AppError(422,'Подтверди новый класс, хиты и ручную сверку классовых эффектов');
 }
 let selections;
 try { selections=readEntrySelections(value.selections); }
 catch(error){throw new AppError(422,error.message);}
 return {version,mutationId,expectedRevision,characterId,classId,hitPoints:validateMulticlassHitPoints(value.hitPoints),
  selections,reviewedManually,agreedWithGm,...(subclassId!==undefined?{subclassId}:{}),...readLevelSpellSelections(value)};
}

export function buildMulticlassEnter(current,request,graph,lookup,previewLookup) {
 const splitLegacy=!!current.advancement&&!firstReviewedEntry(graph);
 if(splitLegacy)confirmedSingleClassKey(current,graph,current.advancement.classId);
 const {classId,hitPoints,subclassId}=request;
 const {plan}=projectMulticlassPreview(current,{
  characterId:request.characterId,expectedRevision:request.expectedRevision,
  selection:{kind:'enter',classId,...(subclassId!==undefined?{subclassId}:{})},
 },()=>graph,{hpMethod:hitPoints.kind==='roll'?'roll':'fixed',hpRoll:hitPoints.value,lookupSpell:previewLookup});
 const manualMaximum=plan.mode==='manual'&&plan.entry&&hitPoints.kind==='manual';
 if(plan.mode!=='review'&&!manualMaximum)throw new AppError(409,'Сверь состав классов и общий уровень или введи максимум хитов вручную');
 const classKey=(splitLegacy?'entry-split-':'entry-')+request.mutationId;
 if(graph.classes.some(row=>row.key===classKey||row.classId===classId))throw new AppError(409,'Класс уже есть в истории');
 const heroBefore=current.characterSheet.level;
 const state=multiclassLevelHitPoints(current.state,hitPoints,plan);
 const event={key:request.mutationId,classKey,classBefore:0,classAfter:1,heroBefore,heroAfter:heroBefore+1};
 const native=chooseNativeSubclass(current,graph,{classId,key:classKey,level:1},subclassId);
 const learning=request.bookSelections?prepareWizardLearning({current,graph,row:{classId},event,
  selection:request.bookSelections,bookChoice:plan.spellChoices?.bookChoice,lookup}):null;
 const reviewCantrips=learning&&plan.spellChoices?.learning?.length>0;
 const classLearning=request.spellSelections||reviewCantrips?prepareClassLearning({current,graph,classId,event,
  selection:request.spellSelections,lookup}):null;
 const review={hitPointMethod:hitPoints.kind,choice:'manual',agreedWithGm:request.agreedWithGm,
  maximumBefore:current.state.maxHp,maximumAfter:state.maxHp,abilityChanges:[],
  warnings:manualMaximum?[plan.reason]:[],
  entry:{training:recordEntryTraining(classId,request.selections),
   requirements:[...plan.entry.warnings].sort((a,b)=>a.classId<b.classId?-1:1)},
  ...(classLearning?{classLearning:classLearning.review}:{}),...(learning?{book:learning.review}:{}),
  ...(native?.choice?{nativeSubclassChoice:native.choice}:{})};
 return {state,characterSheet:{...current.characterSheet,level:event.heroAfter,
  counters:resizeFeatCounters(current.characterSheet.counters,current.classFeats,event.heroBefore,event.heroAfter)},event,review,classLearning,learning,
  newClass:{key:classKey,classId,manualName:null,level:1,confirmed:1},
  newSubclass:native?.origin?{...native.origin,eventKey:event.key}:null};
}
