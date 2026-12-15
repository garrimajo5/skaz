import {isReviewedCatalogEntry} from './catalog.mjs';
import {alwaysPreparedOrigins} from './class-subclass-prepared.mjs';
import {firstReviewedEntry,legacyClassRow,retiredLegacySpellIds} from './multiclass-legacy-evidence.mjs';
import {isReviewedLegacySubclassCard,recordedSubclassGrant} from './multiclass-subclass-progression.mjs';
import {recordedNativeSubclassGrant} from './multiclass-native-subclass.mjs';
import {isNativeLandCantripKey,recordedNativeLandCantrip} from './multiclass-native-land.mjs';

const preparedSourceKey='legacy-subclass-prepared';
const learnedSourceKey='legacy-class-learned';
const derivedLearnedKey=/^legacy-class-learned(?:-[1-9]\d*)?$/u;
const learnedKinds=new Set(['cantrips','known-spells','magical-secrets','spellbook-spells']);

function learnedOrigins(ledger) {
 const origins=ledger.spells.flatMap(({catalogId,choiceId,acquiredLevel})=>{
  const kind=choiceId.split(':').at(-1);
  return learnedKinds.has(kind)?[{catalogId,kind,acquiredLevel,state:kind==='spellbook-spells'?'book':'known'}]:[];
 });
 const landCantrip=ledger.subclass?.id==='druid-land'?ledger.subclass.bonusCantrip:null;
 if(landCantrip)origins.push({catalogId:landCantrip.catalogId,kind:'land-cantrip',acquiredLevel:landCantrip.acquiredLevel,state:'known'});
 if(ledger.version===15&&ledger.lore.secrets){
  const {spellIds,acquiredLevel}=ledger.lore.secrets;
  for(const catalogId of spellIds)origins.push({catalogId,kind:'additional-magical-secrets',acquiredLevel,state:'known'});
 }
 return origins;
}

function unusedSourceKey(occupied,catalogId,key) {
 let sourceKey=key;
 for(let suffix=1;occupied.has(JSON.stringify([catalogId,sourceKey]));suffix++)sourceKey=key+'-'+suffix;
 return sourceKey;
}

export function validateLegacyLearnedReplacements(graph,entries) {
 const replacements=(graph.eventReviews??[]).flatMap(({eventKey,review})=>(review.classLearning??[])
  .filter(({replaces})=>replaces)
  .map(({kind,replaces})=>({eventKey,kind,...replaces})));
 if(!replacements.length)return;
 const ledger=graph.legacyLedger;
 const owner=legacyClassRow(ledger,graph);
 const entry=firstReviewedEntry(graph);
 const events=new Map(graph.events.map(event=>[event.key,event]));
 const cards=new Map(entries.map(card=>[card.id,card]));
 const learned=new Map(ledger?learnedOrigins(ledger).map(origin=>[origin.catalogId,origin]):[]);

 for(const {eventKey,kind,catalogId,sourceKey} of replacements){
  const event=events.get(eventKey),spell=learned.get(catalogId),card=cards.get(catalogId);
  const usesDerivedKey=derivedLearnedKey.test(sourceKey);
  const retiresLegacySpell=owner&&event?.classKey===owner.key&&spell?.state==='known';
  if(!usesDerivedKey&&!retiresLegacySpell)continue;
  if(!retiresLegacySpell||!entry||event.heroAfter<=entry.heroAfter||
    event.classBefore<ledger.level||spell.acquiredLevel>event.classBefore||
    card?.kind!=='spell'||!isReviewedCatalogEntry(card)||(card.spell.level===0)!==(kind==='replace-cantrip')||
    usesDerivedKey&&retiredLegacySpellIds(graph,owner.key,event.heroAfter).has(catalogId)){
   throw new Error('Legacy replacement does not match the recorded known spell');
  }
 }
}

export function legacySubclassSupportsSpell(snapshot,graph,classKey,catalogId) {
 if(graph.spells.some(row=>row.classKey===classKey&&row.catalogId===catalogId&&recordedNativeSubclassGrant(graph,row)))return true;
 const ledger=snapshot.advancement;
 const bound=legacyClassRow(ledger,graph);
 if(!ledger?.subclassSpells?.length||!bound||bound.key!==classKey)return false;
 return alwaysPreparedOrigins(snapshot.advancement).some(row=>row.catalogId===catalogId)||
  graph.spells.some(row=>row.classKey===classKey&&row.catalogId===catalogId&&recordedSubclassGrant(graph,row));
}

/** Project class sources from validated saved cards and the retained single-class history. */
export function multiclassSpellSources(snapshot,graph) {
 const ledger=snapshot.advancement;
 const bound=legacyClassRow(ledger,graph),classKey=bound?.key;
 const cards=new Map(snapshot.spellbook.filter(row=>row.catalogId===row.entry?.id).map(row=>[row.catalogId,row]));
 const saved=graph.spells.flatMap(row=>{
  const card=cards.get(row.catalogId)?.entry;
  if(isNativeLandCantripKey(row.sourceKey)){
   return recordedNativeLandCantrip(graph,row)&&isReviewedLegacySubclassCard(row.catalogId,card)
    ?[{...row,nativeLandCantrip:true}]:[];
  }
  if(recordedNativeSubclassGrant(graph,row)&&isReviewedLegacySubclassCard(row.catalogId,card)){
   return [{...row,nativeSubclassPrepared:true}];
  }
  if(row.classKey===classKey&&recordedSubclassGrant(graph,row)&&isReviewedLegacySubclassCard(row.catalogId,card)){
   return [{...row,legacySubclassStepPrepared:true}];
  }
  return [row];
 });
 if(!bound)return saved;
 const occupied=new Set(graph.spells.map(row=>JSON.stringify([row.catalogId,row.sourceKey])));
 const prepared=ledger.subclassSpells?.length?alwaysPreparedOrigins(ledger).flatMap(({catalogId})=>{
  const card=cards.get(catalogId);
  if(card?.status!=='prepared'||!isReviewedCatalogEntry(card.entry))return [];
  return [{catalogId,sourceKey:unusedSourceKey(occupied,catalogId,preparedSourceKey),
   classKey,state:'always-prepared',legacySubclassPrepared:true}];
 }):[];

 const retired=retiredLegacySpellIds(graph,classKey);
 const resolved=new Set(graph.spells.filter(row=>row.classKey===classKey).map(row=>JSON.stringify([row.catalogId,row.state])));
 const learned=learnedOrigins(ledger).flatMap(({catalogId,kind,acquiredLevel,state})=>{
  const entry=cards.get(catalogId)?.entry;
  const reviewed=kind==='land-cantrip'?isReviewedLegacySubclassCard(catalogId,entry):isReviewedCatalogEntry(entry);
  if(!reviewed||retired.has(catalogId)||resolved.has(JSON.stringify([catalogId,state])))return [];
  return [{catalogId,sourceKey:unusedSourceKey(occupied,catalogId,learnedSourceKey),
   classKey,state,legacyLearned:{kind,acquiredLevel}}];
 });
 return [...saved,...prepared,...learned];
}
