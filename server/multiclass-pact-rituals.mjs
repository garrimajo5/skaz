import {FIND_FAMILIAR_ID} from './class-pacts.mjs';
import {isReviewedCatalogEntry,reviewedCatalogRitual} from './catalog.mjs';
import {activeInvocationOrigins} from './class-invocations.mjs';
import {firstReviewedEntry} from './multiclass-legacy-evidence.mjs';

const chainGrant='pact-of-the-chain';
const chainKey='legacy-pact-of-the-chain';
export const BOOK_RITUAL_GRANT='book-of-ancient-secrets';
const bookKey='legacy-book-of-ancient-secrets';

export function pactRitualEntry(snapshot,catalogId){
 const owned=snapshot.spellbook.find(row=>row.catalogId===catalogId);
 return owned ? owned.entry : reviewedCatalogRitual(catalogId);
}

export function currentBookInvocation(legacy,origin){
 // A later Warlock level may replace an invocation without changing the pact boon.
 if(legacy?.classId!=='warlock'||![4,14].includes(legacy.version)||legacy.pact?.id!=='tome'||
   origin?.level!==legacy.level)return null;
 return activeInvocationOrigins(legacy.invocations,legacy).find(row=>row.id===BOOK_RITUAL_GRANT)??null;
}

export function projectPactRitualGrants(snapshot,graph){
 const legacy=snapshot.advancement;
 if(legacy?.classId!=='warlock'||![4,14].includes(legacy.version)||!legacy.pact)return [];
 const origin=graph.classes.find(row=>row.confirmed===1&&row.classId==='warlock'&&
  (row.level===legacy.level||row.level>=legacy.level&&firstReviewedEntry(graph)));
 if(!origin)return [];
 const classKey=origin.key;
 if(legacy.pact.id==='chain'){
  const card=snapshot.spellbook.find(row=>row.catalogId===FIND_FAMILIAR_ID)?.entry;
  return legacy.pact.spells.includes(FIND_FAMILIAR_ID)&&isReviewedCatalogEntry(card)
   ? [{catalogId:FIND_FAMILIAR_ID,sourceKey:chainKey,classKey,grant:chainGrant}] : [];
 }
 const book=currentBookInvocation(legacy,origin);
 return (book?.rituals??[]).filter(id=>isReviewedCatalogEntry(pactRitualEntry(snapshot,id)))
  .map(catalogId=>({catalogId,sourceKey:bookKey,classKey,grant:BOOK_RITUAL_GRANT,requiresBook:true}));
}

export function isChainRitualKey(catalogId,key){
 return catalogId===FIND_FAMILIAR_ID&&key===chainKey;
}

export function isPactRitualOrigin(origin,classId){
 return classId==='warlock'&&origin?.state==='ritual-grant'&&
  (origin.grant===BOOK_RITUAL_GRANT&&origin.key===bookKey&&origin.requiresBook===true||
   origin.grant===chainGrant&&origin.key===chainKey&&origin.catalogId===FIND_FAMILIAR_ID);
}
