import {isDeepStrictEqual} from 'node:util';

export const isLegacyClassSplit=event=>event?.classBefore===0&&event.classKey==='entry-split-'+event.key;

export function firstReviewedEntry(graph) {
 let first=null;
 const keys=new Set((graph?.eventReviews??[]).filter(({review})=>review.entry).map(({eventKey})=>eventKey));
 for(const event of graph?.events??[]){
  if(keys.has(event.key)&&(!first||event.heroAfter<first.heroAfter))first=event;
 }
 return first;
}

export function legacyClassRow(ledger,graph) {
 if(!ledger)return null;
 return graph.classes.find(row=>row.confirmed===1&&row.classId===ledger.classId&&
  (row.level===ledger.level||row.level>ledger.level&&firstReviewedEntry(graph)))??null;
}

export function retiredLegacySpellIds(graph,classKey,beforeHeroLevel=Infinity) {
 const events=new Set(graph.events.filter(event=>event.classKey===classKey&&event.heroAfter<beforeHeroLevel).map(event=>event.key));
 return new Set((graph.eventReviews??[]).filter(row=>events.has(row.eventKey))
  .flatMap(row=>(row.review.classLearning??[]).flatMap(group=>group.replaces?[group.replaces.catalogId]:[])));
}

function recordedLegacyEvent(graph,classKey,level) {
 return graph.events.find(event=>event.classKey===classKey&&event.classBefore===level-1&&
  event.classAfter===level&&event.heroBefore===level-1&&event.heroAfter===level);
}

export function mirroredLegacyFeatEvents(graph,ledger) {
 const result=new Set();
 const row=ledger&&graph.classes.find(candidate=>candidate.classId===ledger.classId&&candidate.confirmed===1);
 if(!row)return result;
 const feats=new Map(graph.feats.map(event=>[event.eventKey,event.origin]));
 for(const {level,feat} of ledger.events) {
  if(!feat?.catalogId)continue;
  const event=recordedLegacyEvent(graph,row.key,level);
  if(event&&isDeepStrictEqual(feats.get(event.key),feat))result.add(event.key);
 }
 return result;
}

export function validateLegacyEvidence(graph,ledger,{prefix=false}={}) {
 if(!ledger)return;
 const row=graph.classes.find(candidate=>candidate.classId===ledger.classId&&candidate.confirmed===1);
 if(!row||(prefix?!(row.level>=ledger.level):row.level!==ledger.level))throw new Error('Class graph does not preserve the recorded legacy class');
 const transferredSubclass=graph.subclasses?.find(candidate=>candidate.classKey===row.key);
 if(ledger.subclass&&transferredSubclass&&transferredSubclass.subclassId!==ledger.subclass.id) {
  throw new Error('Class graph conflicts with the confirmed legacy subclass');
 }
 const feats=new Map(graph.feats.map(event=>[event.eventKey,event.origin]));
 for(const {level,feat} of ledger.events) {
  const match=recordedLegacyEvent(graph,row.key,level);
  if(!match||!isDeepStrictEqual(feats.get(match.key)??null,feat??null)) {
   throw new Error('Class graph does not preserve a recorded legacy step');
  }
 }
}

/** A single-class ledger after entry proves past settings at its last recorded class level. */
export function sheetForLegacyEvidence(ledger,sheet,graph) {
 const entry=firstReviewedEntry(graph);
 if(!ledger||!entry)return sheet;
 validateLegacyEvidence(graph,ledger,{prefix:true});
 const legacy=graph.classes.find(row=>row.confirmed===1&&row.classId===ledger.classId);
 const total=graph.classes.reduce((sum,row)=>sum+(row.confirmed===1&&Number.isSafeInteger(row.level)?row.level:NaN),0);
 const legacySteps=graph.events.filter(event=>event.classKey===legacy.key);
 const oldSteps=legacySteps.filter(event=>event.heroAfter<=ledger.level);
 if(oldSteps.length!==ledger.events.length||legacySteps.length-oldSteps.length!==legacy.level-ledger.level) {
  throw new Error('Legacy history omits a recorded step');
 }
 if(!sheet||graph.classes.length<2||graph.classes.some(row=>!row.classId)||
   entry.heroBefore!==ledger.level||entry.classKey===legacy.key||sheet.level!==total) {
  throw new Error('Class graph does not preserve the split from the recorded legacy levels');
 }
 return {...sheet,level:ledger.level};
}
