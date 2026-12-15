import {AppError} from './state.mjs';
import {projectMulticlassPreview} from './multiclass-preview.mjs';
import {recognizedSheetClass} from './class-progression.mjs';
import {readEntrySelections,recordEntryTraining} from './multiclass-entry.mjs';
import {multiclassLevelHitPoints,validateMulticlassHitPoints} from './multiclass-raise.mjs';
import {confirmedSingleClassKey} from './multiclass-legacy-link.mjs';
import {firstReviewedEntry} from './multiclass-legacy-evidence.mjs';
import {prepareClassLearning,readClassSpellSelections} from './multiclass-class-learning.mjs';

const fields=['version','mutationId','expectedRevision','characterId','classId',
 'hitPoints','selections','reviewedManually','agreedWithGm'];
const id=value=>typeof value==='string'&&/^[a-zA-Z0-9-]{8,80}$/u.test(value);

export function validateMulticlassEnter(value) {
 const {version,mutationId,expectedRevision,characterId,classId,reviewedManually,agreedWithGm=false}=value??{};
 const withSpells=Object.hasOwn(value??{},'spellSelections');
 const accepted=[...(Object.hasOwn(value??{},'agreedWithGm')?fields:fields.slice(0,-1)),...(withSpells?['spellSelections']:[])];
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length!==accepted.length||
   !accepted.every(field=>Object.hasOwn(value,field))||version!==1||!id(mutationId)||!id(characterId)||
   !Number.isSafeInteger(expectedRevision)||expectedRevision<0||
   typeof classId!=='string'||recognizedSheetClass(classId)?.slug!==classId||
   reviewedManually!==true||typeof agreedWithGm!=='boolean') {
  throw new AppError(422,'Подтверди новый класс, хиты и ручную сверку классовых эффектов');
 }
 let selections;
 try { selections=readEntrySelections(value.selections); }
 catch(error){throw new AppError(422,error.message);}
 return {version,mutationId,expectedRevision,characterId,classId,hitPoints:validateMulticlassHitPoints(value.hitPoints),
  selections,reviewedManually,agreedWithGm,...(withSpells?{spellSelections:readClassSpellSelections(value.spellSelections)}:{})};
}

export function buildMulticlassEnter(current,request,graph,lookup) {
 const splitLegacy=!!current.advancement&&!firstReviewedEntry(graph);
 if(splitLegacy)confirmedSingleClassKey(current,graph,current.advancement.classId);
 const {classId,hitPoints}=request;
 const {plan}=projectMulticlassPreview(current,{
  characterId:request.characterId,expectedRevision:request.expectedRevision,selection:{kind:'enter',classId},
 },()=>graph,{hpMethod:hitPoints.kind==='roll'?'roll':'fixed',hpRoll:hitPoints.value});
 const manualMaximum=plan.mode==='manual'&&plan.entry&&hitPoints.kind==='manual';
 if(plan.mode!=='review'&&!manualMaximum)throw new AppError(409,'Сверь состав классов и общий уровень или введи максимум хитов вручную');
 const classKey=(splitLegacy?'entry-split-':'entry-')+request.mutationId;
 if(graph.classes.some(row=>row.key===classKey||row.classId===classId))throw new AppError(409,'Класс уже есть в истории');
 const heroBefore=current.characterSheet.level;
 const state=multiclassLevelHitPoints(current.state,hitPoints,plan);
 const event={key:request.mutationId,classKey,classBefore:0,classAfter:1,heroBefore,heroAfter:heroBefore+1};
 const classLearning=request.spellSelections?prepareClassLearning({current,graph,classId,event,
  selection:request.spellSelections,lookup}):null;
 const review={hitPointMethod:hitPoints.kind,choice:'manual',agreedWithGm:request.agreedWithGm,
  maximumBefore:current.state.maxHp,maximumAfter:state.maxHp,abilityChanges:[],
  warnings:manualMaximum?[plan.reason]:[],
  entry:{training:recordEntryTraining(classId,request.selections),
   requirements:[...plan.entry.warnings].sort((a,b)=>a.classId<b.classId?-1:1)},
  ...(classLearning?{classLearning:classLearning.review}:{})};
 return {state,characterSheet:{...current.characterSheet,level:event.heroAfter},event,review,classLearning,
  newClass:{key:classKey,classId,manualName:null,level:1,confirmed:1}};
}
