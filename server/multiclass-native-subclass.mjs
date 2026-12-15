import {isDeepStrictEqual} from 'node:util';
import {AppError} from './state.mjs';
import {classProgression} from './class-progression.mjs';
import {legacyClassRow} from './multiclass-legacy-evidence.mjs';
import {subclassPreparedOrigins,subclassPreparedSource} from './class-subclass-prepared.mjs';
import {isReviewedLegacySubclassCard} from './multiclass-subclass-progression.mjs';
import {planPreparedSubclassGrants,validatePreparedSubclassGrants} from './multiclass-prepared-grants.mjs';
import {landSelectionBefore,landSubclassId} from './multiclass-native-land.mjs';
import {isThirdCastingSubclass,spellcastingSubclassOptions} from './multiclass-spellcasting.mjs';

const subclasses=new Map([
 ['cleric-life',{classId:'cleric',proficiencies:['heavy-armor']}],
 [landSubclassId,{classId:'druid',proficiencies:[]}],
 ['paladin-devotion',{classId:'paladin',proficiencies:[]}],
 ...['fighter','rogue'].flatMap(classId=>spellcastingSubclassOptions(classId)
  .map(id=>[id,{classId,proficiencies:[],baseline:true}])),
]);
const prefix='class-subclass-v17-';
export const isNativeSubclassId=id=>subclasses.has(id);
export const requiresNativeSubclassEvent=id=>isNativeSubclassId(id)&&!subclasses.get(id).baseline;
const usesBaselineSubclass=id=>subclasses.get(id)?.baseline===true;
export const isNativeSubclassSourceKey=key=>typeof key==='string'&&key.startsWith(prefix);
const sourceKey=(classId,level)=>prefix+classId+'-'+level;
const ownStep=classId=>classProgression(classId,1).subclassLevel;
const early=(level,minimum)=>level<minimum?['subclass-before-class-milestone']:[];

export function nativeSubclassLevel(classId,subclassId) {
 return subclasses.get(subclassId)?.classId===classId?ownStep(classId):null;
}

export function usesNativeSubclassSteps(graph) {
 return graph?.subclasses?.some(row=>requiresNativeSubclassEvent(row?.subclassId)||
  row?.eventKey!==undefined&&isNativeSubclassId(row?.subclassId))||
  graph?.spells?.some(row=>isNativeSubclassSourceKey(row?.sourceKey))||
  graph?.eventReviews?.some(row=>Object.hasOwn(row?.review??{},'nativeSubclassChoice')||
   Object.hasOwn(row?.review??{},'nativeSubclassSpells'))||false;
}

export function usesReviewedFighterRogueChoices(graph){
 return graph?.subclasses?.some(row=>row?.eventKey!==undefined&&usesBaselineSubclass(row.subclassId))||
  graph?.eventReviews?.some(row=>usesBaselineSubclass(row?.review?.nativeSubclassChoice?.subclassId))||false;
}

function subclassOptions(classId){
 return [...subclasses].filter(([,rule])=>rule.classId===classId).map(([id])=>id);
}

export const manualSubclassSpellWarning='subclass-spell-choices-manual';

function nativeChoiceWarnings(classId,id,level){
 const minimum=ownStep(classId);
 if(!id)return ['subclass-unconfirmed'];
 if(level<minimum)return early(level,minimum);
 return isThirdCastingSubclass(classId,id)?[manualSubclassSpellWarning]:[];
}

export function chooseNativeSubclass(snapshot,graph,step,requested) {
 const classId=step?.classId,options=subclassOptions(classId);
 if(!options.length){
  if(requested!==undefined)throw new AppError(422,'Выбери проверенный подкласс подтверждённого класса');
  return null;
 }
 if(requested!==undefined&&!options.includes(requested))throw new AppError(422,'Подкласс не относится к выбранному классу');
 const existing=graph.subclasses?.find(row=>row.classKey===step.key);
 const legacy=legacyClassRow(snapshot.advancement,graph);
 const previous=existing?.subclassId??(legacy?.key===step.key?snapshot.advancement.subclass?.id:null)??null;
 if(requested!==undefined&&previous&&previous!==requested)throw new AppError(409,'Подкласс уже подтверждён');
 if(requested!==undefined&&previous&&!existing)throw new AppError(409,'Выбор уже сохранён в прежней истории');
 const minimumLevel=ownStep(classId);
 if(!previous&&requested===undefined&&step.level<minimumLevel)return null;
 const selectedId=requested??previous;
 const warnings=nativeChoiceWarnings(classId,selectedId,step.level);
 const proficiencies=selectedId&&step.level>=minimumLevel?[...subclasses.get(selectedId).proficiencies]:[];
 const newlyConfirmed=!!selectedId&&!previous;
 return {
  origin:newlyConfirmed?{classKey:step.key,subclassId:selectedId,origin:'confirmed'}:null,
  choice:requested===undefined?null:{subclassId:requested,newlyConfirmed,warnings},
  plan:{minimumLevel,currentId:previous,selectedId,options,warnings,proficiencies},
 };
}

export function projectNativeSubclassProficiencies(graph) {
 return (graph.subclasses??[]).flatMap(({classKey,subclassId})=>{
  const owner=graph.classes.find(row=>row.key===classKey&&row.confirmed===1);
  const rule=subclasses.get(subclassId),minimum=owner?nativeSubclassLevel(owner.classId,subclassId):null;
  if(minimum===null||owner.level<minimum||!rule.proficiencies.length)return [];
  return [{classKey,subclassId,proficiencies:[...rule.proficiencies]}];
 });
}

function contextOrigin(graph,event,newClass) {
 return graph.subclasses?.find(row=>row.classKey===event?.classKey&&row.eventKey!==undefined&&
  nativeSubclassLevel(newClass?.classId,row.subclassId)!==null&&row.origin==='confirmed'&&
  (row.eventKey===event.key||graph.events.some(step=>step.key===row.eventKey&&
   step.classKey===event.classKey&&step.heroAfter<event.heroAfter)));
}

export function validateNativeSubclassChoice(review,context={}) {
 const {event,newClass}=context;
 const recorded=contextOrigin(context,event,newClass);
 const baseline=event&&context.subclasses?.find(row=>row.classKey===event.classKey&&row.eventKey===undefined&&
  usesBaselineSubclass(row.subclassId)&&nativeSubclassLevel(newClass?.classId,row.subclassId)!==null&&row.origin==='confirmed');
 const origin=recorded??baseline;
 if(!origin||!newClass||newClass.confirmed!==1||event.classAfter>newClass.level||
   !isDeepStrictEqual(review,{subclassId:origin.subclassId,newlyConfirmed:origin.eventKey===event.key,
    warnings:nativeChoiceWarnings(newClass.classId,origin.subclassId,event.classAfter)})){
  throw new Error('Invalid confirmed multiclass subclass choice');
 }
}

function eligibleRules(origin,event,newClass,graph,landChoice){
 if(!origin||usesBaselineSubclass(origin.subclassId)||!event||newClass?.confirmed!==1||event.classAfter>20||event.heroAfter>20||
   nativeSubclassLevel(newClass.classId,origin.subclassId)>event.classAfter)return [];
 const land=origin.subclassId===landSubclassId;
 const priorTerrain=land?landSelectionBefore(graph,event).landTerrainId:null;
 const tableId=land?(landChoice?.landTerrainId??priorTerrain):null;
 if(land&&(!tableId||event.classAfter<3))return [];
 const before=origin.eventKey===event.key||land&&!priorTerrain?0:event.classBefore;
 return subclassPreparedOrigins(newClass.classId,origin.subclassId,event.classAfter,{tableId,includeUnderdark:land})
  .filter(row=>row.threshold>before)
  .map(({catalogId,threshold})=>({catalogId,threshold,level:subclassPreparedSource(catalogId).spell.level}))
  .sort((left,right)=>left.catalogId<right.catalogId?-1:1);
}

export function planNativeSubclassSpells(snapshot,graph,event,lookup,landChoice) {
 if(!Number.isSafeInteger(event?.heroAfter)||graph.classes.some(row=>row.confirmed!==1||!Number.isSafeInteger(row.level))||
   graph.classes.reduce((sum,row)=>sum+row.level,0)!==event.heroAfter)return null;
 const owner=graph.classes.find(row=>row.key===event.classKey);
 const origin=contextOrigin(graph,event,owner);
 const rules=eligibleRules(origin,event,owner,graph,landChoice);
 if(!rules.length)return null;
 return planPreparedSubclassGrants({subclassId:origin.subclassId,classKey:owner.key,sourceKey:sourceKey(owner.classId,event.classAfter),
  rules,spellbook:snapshot.spellbook,spells:graph.spells,reviewCard:({catalogId},owned)=>{
   const card=owned.get(catalogId)??lookup?.(catalogId);
   return isReviewedLegacySubclassCard(catalogId,card)?card:null;
  }});
}

export function requiresNativeSubclassSpells(context) {
 const {event,newClass}=context??{};
 if(!event||!newClass)return false;
 return eligibleRules(contextOrigin(context,event,newClass),event,newClass,context,context.nativeLandChoice).length>0;
}

export function validateNativeSubclassSpells(review,context={}) {
 const {event,newClass}=context,origin=contextOrigin(context,event,newClass);
 if(!event||!origin||!newClass)throw new Error('Missing multiclass subclass spell origin');
 const rules=eligibleRules(origin,event,newClass,context,context.nativeLandChoice);
 validatePreparedSubclassGrants(review,{subclassId:origin.subclassId,sourceKey:sourceKey(newClass.classId,event.classAfter),rules});
}

export function recordedNativeSubclassGrant(graph,row) {
 if(!isNativeSubclassSourceKey(row.sourceKey)||row.state!=='always-prepared')return false;
 const relevant=new Set(graph.events.filter(event=>event.classKey===row.classKey).map(event=>event.key));
 return graph.eventReviews?.some(({eventKey,review})=>relevant.has(eventKey)&&
  review.nativeSubclassSpells?.grants.some(grant=>grant.catalogId===row.catalogId&&grant.sourceKey===row.sourceKey))??false;
}
