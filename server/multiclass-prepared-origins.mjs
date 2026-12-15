import {isReviewedCatalogEntry} from './catalog.mjs';
import {alwaysPreparedOrigins} from './class-subclass-prepared.mjs';
import {firstReviewedEntry} from './multiclass-legacy-evidence.mjs';

const legacySourceKey='legacy-subclass-prepared';

function legacyPreparedClass(snapshot,graph) {
 const ledger=snapshot.advancement;
 if(!ledger?.subclassSpells?.length)return null;
 return graph.classes.find(row=>row.classId===ledger.classId&&row.confirmed===1&&
  (row.level===ledger.level||row.level>ledger.level&&firstReviewedEntry(graph)))??null;
}

export function legacySubclassSupportsSpell(snapshot,graph,classKey,catalogId) {
 const bound=legacyPreparedClass(snapshot,graph);
 return !!bound&&bound.key===classKey&&alwaysPreparedOrigins(snapshot.advancement).some(row=>row.catalogId===catalogId);
}

/** The validated legacy ledger retains these grants through a class split and a game transfer. */
export function multiclassSpellSources(snapshot,graph) {
 const bound=legacyPreparedClass(snapshot,graph);
 if(!bound)return graph.spells;
 const occupied=new Set(graph.spells.map(row=>JSON.stringify([row.catalogId,row.sourceKey])));
 const prepared=new Set(snapshot.spellbook.filter(row=>row.status==='prepared'&&
  row.catalogId===row.entry?.id&&isReviewedCatalogEntry(row.entry)).map(row=>row.catalogId));
 const fromLedger=alwaysPreparedOrigins(snapshot.advancement).filter(row=>prepared.has(row.catalogId));
 return [...graph.spells,...fromLedger.map(({catalogId})=>{
  let sourceKey=legacySourceKey;
  for(let suffix=1;occupied.has(JSON.stringify([catalogId,sourceKey]));suffix++)sourceKey=legacySourceKey+'-'+suffix;
  return {catalogId,sourceKey,classKey:bound.key,state:'always-prepared',legacySubclassPrepared:true};
 })];
}
