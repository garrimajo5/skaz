import {FIND_FAMILIAR_ID} from './class-pacts.mjs';
import {isReviewedCatalogEntry} from './catalog.mjs';
import {firstReviewedEntry} from './multiclass-legacy-evidence.mjs';

const chainGrant='pact-of-the-chain';
const sourceKey='legacy-pact-of-the-chain';

export function projectPactRitualGrants(snapshot,graph){
 const legacy=snapshot.advancement;
 if(legacy?.classId!=='warlock'||![4,14].includes(legacy.version)||legacy.pact?.id!=='chain'||
   !legacy.pact.spells.includes(FIND_FAMILIAR_ID))return [];
 const origin=graph.classes.find(row=>row.confirmed===1&&row.classId==='warlock'&&
  (row.level===legacy.level||row.level>=legacy.level&&firstReviewedEntry(graph)));
 const card=snapshot.spellbook.find(row=>row.catalogId===FIND_FAMILIAR_ID)?.entry;
 if(!origin||!isReviewedCatalogEntry(card))return [];
 return [{catalogId:FIND_FAMILIAR_ID,sourceKey,classKey:origin.key,grant:chainGrant}];
}

export function isChainRitualKey(catalogId,key){
 return catalogId===FIND_FAMILIAR_ID&&key===sourceKey;
}

export function isChainRitualOrigin(origin,classId){
 return classId==='warlock'&&origin?.state==='ritual-grant'&&origin.grant===chainGrant&&
  isChainRitualKey(origin.catalogId,origin.key);
}
