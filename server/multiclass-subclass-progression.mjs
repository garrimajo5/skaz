import {isDeepStrictEqual} from 'node:util';
import {subclassPreparedOrigins,subclassPreparedSource} from './class-subclass-prepared.mjs';
import {firstReviewedEntry} from './multiclass-legacy-evidence.mjs';
import {planPreparedSubclassGrants,validatePreparedSubclassGrants} from './multiclass-prepared-grants.mjs';

const keyPrefix='class-legacy-subclass-v16-';
export const isLegacySubclassStepKey=key=>typeof key==='string'&&key.startsWith(keyPrefix);
const stepKey=(classId,level)=>keyPrefix+classId+'-'+level;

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
  review.legacySubclassSpells?.grants.some(grant=>grant.catalogId===row.catalogId&&grant.sourceKey===row.sourceKey))??false;
}
