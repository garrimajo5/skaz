import {isDeepStrictEqual} from 'node:util';
import {AppError} from './state.mjs';
import {subclassPreparedOrigins,subclassPreparedSource} from './class-subclass-prepared.mjs';
import {firstReviewedEntry} from './multiclass-legacy-evidence.mjs';
import {planPreparedSubclassGrants,validatePreparedSubclassGrants} from './multiclass-prepared-grants.mjs';

const keyPrefix='class-legacy-subclass-v16-';
export const isLegacySubclassStepKey=key=>typeof key==='string'&&key.startsWith(keyPrefix);
const stepKey=(classId,level)=>keyPrefix+classId+'-'+level;
export const reconciledLegacySubclassKey=eventKey=>keyPrefix+'reconciled-'+eventKey;

export function usesLegacySubclassSteps(graph) {
 return graph?.eventReviews?.some(row=>Object.hasOwn(row?.review??{},'legacySubclassSpells'))||
  graph?.spells?.some(row=>isLegacySubclassStepKey(row?.sourceKey))||false;
}

function rulesForStep(ledger,graph,event,newClass) {
 if(!ledger?.subclassSpells?.length||!event||newClass?.confirmed!==1||
   newClass.key!==event.classKey||newClass.classId!==ledger.classId||
   event.classBefore<ledger.level||event.classAfter!==event.classBefore+1||event.classAfter>20||event.heroAfter>20){
  return [];
 }
 const entry=firstReviewedEntry(graph);
 if(!entry||entry.classKey===event.classKey||event.heroAfter<=entry.heroAfter)return [];

 const {classId,subclass}=ledger;
 return subclassPreparedOrigins(classId,subclass.id,event.classAfter,{tableId:subclass.terrain?.id??null})
  .filter(row=>row.threshold===event.classAfter)
  .map(({catalogId,threshold})=>({catalogId,threshold,level:subclassPreparedSource(catalogId).spell.level}))
  .sort((left,right)=>left.catalogId<right.catalogId?-1:left.catalogId>right.catalogId?1:0);
}

export function planLegacySubclassStep(snapshot,graph,event,lookup) {
 if(!Number.isSafeInteger(event?.heroAfter)||graph.classes.some(row=>row.confirmed!==1||!Number.isSafeInteger(row.level))||
   graph.classes.reduce((sum,row)=>sum+row.level,0)!==event.heroAfter)return null;
 const ledger=snapshot.advancement;
 const owner=graph.classes.find(row=>row.key===event.classKey);
 const rules=rulesForStep(ledger,graph,event,owner);
 if(!rules.length)return null;
 return planPreparedSubclassGrants({subclassId:ledger.subclass.id,classKey:owner.key,
  sourceKey:stepKey(owner.classId,event.classAfter),rules,spellbook:snapshot.spellbook,spells:graph.spells,
  reviewCard:({catalogId},owned)=>{
   const card=owned.get(catalogId)??lookup?.(catalogId);
   return isReviewedLegacySubclassCard(catalogId,card)?card:null;
  }});
}

export function validateLegacySubclassStep(review,context) {
 const {legacyLedger,event,newClass}=context??{};
 if(!legacyLedger||!event||!newClass)throw new Error('Missing legacy subclass evidence');
 const rules=rulesForStep(legacyLedger,context,event,newClass);
 validatePreparedSubclassGrants(review,{subclassId:legacyLedger.subclass?.id,sourceKey:stepKey(newClass.classId,event.classAfter),rules});
}

export function isReviewedLegacySubclassCard(catalogId,card){
 return Boolean(card&&isDeepStrictEqual(card,subclassPreparedSource(catalogId)));
}

/** A matching id or a source key alone does not grant class access. */
export function recordedSubclassGrant(graph,row) {
 if(!isLegacySubclassStepKey(row.sourceKey)||row.state!=='always-prepared')return false;
 const relevant=new Set(graph.events.filter(event=>event.classKey===row.classKey).map(event=>event.key));
 return graph.eventReviews?.some(({eventKey,review})=>relevant.has(eventKey)&&
  (review.legacySubclassSpells?.grants.some(grant=>grant.catalogId===row.catalogId&&grant.sourceKey===row.sourceKey)||
   row.sourceKey===reconciledLegacySubclassKey(eventKey)&&
   review.legacySubclassSpells?.unavailable.some(missing=>missing.catalogId===row.catalogId)))??false;
}

function pendingSubclassSpells(snapshot,graph) {
 const ledger=snapshot.advancement;
 if(!ledger?.subclassSpells?.length)return [];
 const events=new Map(graph.events.map(event=>[event.key,event]));
 const classes=new Map(graph.classes.map(row=>[row.key,row]));
 const saved=new Set(graph.spells.filter(row=>recordedSubclassGrant(graph,row)).map(row=>row.catalogId));
 return (graph.eventReviews??[]).flatMap(({eventKey,review})=>{
  const event=events.get(eventKey),owner=classes.get(event?.classKey);
  const missing=review.legacySubclassSpells?.unavailable;
  if(!missing?.length)return [];
  const rules=new Map(rulesForStep(ledger,graph,event,owner).map(row=>[row.catalogId,row]));
  return missing.filter(row=>!saved.has(row.catalogId)&&rules.get(row.catalogId)?.threshold===row.threshold&&
   rules.get(row.catalogId)?.level===row.level)
   .map(row=>({...row,classKey:event.classKey,eventKey,subclassId:ledger.subclass.id}));
 });
}

function availableLegacyCard(catalogId,owned,lookup) {
 const entry=owned.get(catalogId)??lookup?.(catalogId);
 return isReviewedLegacySubclassCard(catalogId,entry);
}

export function projectLegacySubclassReconciliation(snapshot,graph,lookup) {
 const pending=pendingSubclassSpells(snapshot,graph);
 if(!pending.length)return null;
 const owned=new Map(snapshot.spellbook.map(row=>[row.catalogId,row.entry]));
 return {missing:pending.map(row=>({...row,name:subclassPreparedSource(row.catalogId).name,
  available:availableLegacyCard(row.catalogId,owned,lookup)}))};
}

export function confirmLegacySubclassSpell(snapshot,graph,{classKey,catalogId,legacySubclassEventKey},lookup) {
 if(!pendingSubclassSpells(snapshot,graph).some(row=>row.classKey===classKey&&
   row.catalogId===catalogId&&row.eventKey===legacySubclassEventKey)){
  throw new AppError(409,'Не найдена несохранённая карточка из этой ступени подкласса');
 }
 const owned=new Map(snapshot.spellbook.map(row=>[row.catalogId,row.entry]));
 if(!availableLegacyCard(catalogId,owned,lookup))throw new AppError(409,'Сначала сверь карточку заклинания 2014');
}
