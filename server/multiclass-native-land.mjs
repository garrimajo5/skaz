import {AppError} from './state.mjs';
import {landCantripOptions,landTerrainOptions} from './class-divine-land.mjs';
import {underdarkTerrainId} from './class-subclass-spells.mjs';
import {isReviewedLegacySubclassCard} from './multiclass-subclass-progression.mjs';
import {planPreparedSubclassGrants,validatePreparedSubclassGrants} from './multiclass-prepared-grants.mjs';

export const landSubclassId='druid-land';
export const landSelectionFields=['landCantripId','landTerrainId'];
const cantripPrefix='class-subclass-v18-land-cantrip-';
const sourceKey=level=>cantripPrefix+level;
export const isNativeLandCantripKey=key=>typeof key==='string'&&key.startsWith(cantripPrefix);

export function usesNativeLandSteps(graph) {
 return graph?.subclasses?.some(row=>row?.subclassId===landSubclassId)||
  graph?.spells?.some(row=>isNativeLandCantripKey(row?.sourceKey))||
  graph?.eventReviews?.some(row=>Object.hasOwn(row?.review??{},'nativeLandChoice')||
   Object.hasOwn(row?.review??{},'nativeLandCantrip'))||false;
}

export function usesNativeUnderdark(graph){
 return graph?.eventReviews?.some(row=>row?.review?.nativeLandChoice?.landTerrainId===underdarkTerrainId)??false;
}

export function readNativeLandChoice(values){
 const choice=Object.fromEntries(landSelectionFields.filter(field=>Object.hasOwn(values??{},field)).map(field=>[field,values[field]]));
 if(Object.hasOwn(choice,'landCantripId')&&!landCantripOptions().some(row=>row.id===choice.landCantripId)||
   Object.hasOwn(choice,'landTerrainId')&&!landTerrainOptions({includeUnderdark:true}).some(row=>row.id===choice.landTerrainId)){
  throw new AppError(422,'Выбери проверенный заговор Друида или местность Круга Земли');
 }
 return choice;
}

function reviewsBefore(graph,event){
 const steps=new Map(graph.events.filter(row=>row.classKey===event.classKey&&row.heroAfter<event.heroAfter)
  .map(row=>[row.key,row.heroAfter]));
 return (graph.eventReviews??[]).filter(row=>steps.has(row.eventKey))
  .sort((left,right)=>steps.get(left.eventKey)-steps.get(right.eventKey)).map(row=>row.review);
}

export function landSelectionBefore(graph,event){
 return Object.assign({},...reviewsBefore(graph,event).map(review=>review.nativeLandChoice??{}));
}

export function verifiedCircle(graph,event){
 return graph.subclasses?.some(row=>row.classKey===event.classKey&&row.origin==='confirmed'&&row.subclassId===landSubclassId&&
  (row.eventKey===event.key||graph.events.some(step=>step.key===row.eventKey&&
   step.classKey===event.classKey&&step.heroAfter<event.heroAfter)))??false;
}

export function landCantripAlreadyKnown(spells,classKey,catalogId){
 return catalogId!==undefined&&spells.some(row=>row.classKey===classKey&&row.catalogId===catalogId&&
  row.state==='known'&&!isNativeLandCantripKey(row.sourceKey));
}

export function projectNativeLandChoice(graph,event,subclassId,choice){
 const explicit=Object.keys(choice).length>0;
 if(subclassId!==landSubclassId){
  if(explicit)throw new AppError(422,'Сначала выбери Круг Земли для Друида');
  return null;
 }
 const previous=landSelectionBefore(graph,event);
 if(landSelectionFields.some(field=>choice[field]!==undefined&&previous[field]!==undefined&&choice[field]!==previous[field])){
  throw new AppError(409,'Выбор Круга Земли уже записан в истории героя');
 }
 const {landCantripId=null,landTerrainId=null}={...previous,...choice};
 const warnings=[
  ...(event.classAfter>=2&&!landCantripId?['land-cantrip-unconfirmed']:[]),
  ...(event.classAfter>=3&&!landTerrainId?['land-terrain-unconfirmed']:[]),
  ...(event.classAfter<2&&landCantripId?['land-cantrip-before-class-milestone']:[]),
  ...(event.classAfter<3&&landTerrainId?['land-terrain-before-class-milestone']:[]),
  ...(landCantripAlreadyKnown(graph.spells,event.classKey,choice.landCantripId)?['land-cantrip-already-known']:[]),
 ];
 return {choice:explicit?choice:null,plan:{landCantripId,landTerrainId,warnings,
  cantrips:landCantripOptions(),terrains:landTerrainOptions({includeUnderdark:true})}};
}

export function validateNativeLandChoice(choice,context={}){
 const {event,newClass}=context;
 if(!event||event.classBefore<1||newClass?.classId!=='druid'||!verifiedCircle(context,event)||
  !choice||Array.isArray(choice)||!Object.keys(choice).length||Object.keys(choice).some(field=>!landSelectionFields.includes(field))){
  throw new Error('Invalid recorded Circle of the Land choice');
 }
 projectNativeLandChoice(context,event,landSubclassId,readNativeLandChoice(choice));
}

function cantripRule(graph,event,choice){
 if(!event||event.classAfter<2||event.classAfter>20||event.heroAfter>20||!verifiedCircle(graph,event))return null;
 const {landCantripId}={...landSelectionBefore(graph,event),...choice};
 if(!landCantripId)return null;
 const earlier=reviewsBefore(graph,event).filter(review=>review.nativeLandCantrip);
 if(earlier.some(review=>review.nativeLandCantrip.grants.length)||earlier.length&&!choice?.landCantripId)return null;
 return {catalogId:landCantripId,threshold:2,level:0};
}

export function planNativeLandCantrip(snapshot,graph,event,choice,lookup){
 const rule=cantripRule(graph,event,choice);
 if(!rule||graph.classes.some(row=>row.confirmed!==1||!Number.isSafeInteger(row.level))||
   graph.classes.reduce((sum,row)=>sum+row.level,0)!==event.heroAfter)return null;
 return planPreparedSubclassGrants({subclassId:landSubclassId,classKey:event.classKey,
  sourceKey:sourceKey(event.classAfter),rules:[rule],spellbook:snapshot.spellbook,spells:graph.spells,state:'known',
  reviewCard:({catalogId},owned)=>{
   const card=owned.get(catalogId)??lookup?.(catalogId);
   return isReviewedLegacySubclassCard(catalogId,card)?card:null;
  }});
}

export function requiresNativeLandCantrip(context){
 return Boolean(cantripRule(context,context?.event,context?.nativeLandChoice));
}

export function validateNativeLandCantrip(review,context){
 const rule=cantripRule(context,context?.event,context?.nativeLandChoice);
 if(!rule)throw new Error('Invalid confirmed Circle of the Land cantrip');
 validatePreparedSubclassGrants(review,{subclassId:landSubclassId,sourceKey:sourceKey(context.event.classAfter),rules:[rule]});
}

export function recordedNativeLandCantrip(graph,row){
 if(!isNativeLandCantripKey(row.sourceKey)||row.state!=='known')return false;
 const relevant=new Set(graph.events.filter(event=>event.classKey===row.classKey).map(event=>event.key));
 return graph.eventReviews?.some(({eventKey,review})=>relevant.has(eventKey)&&
  review.nativeLandCantrip?.grants.some(grant=>grant.catalogId===row.catalogId&&grant.sourceKey===row.sourceKey))??false;
}
