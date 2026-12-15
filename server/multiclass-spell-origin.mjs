import ProfileRules from '../client/profile-rules.js';
import { classSpellcastingFacts } from './multiclass-spellcasting.mjs';
import { BOOK_RITUAL_GRANT, isPactRitualOrigin } from './multiclass-pact-rituals.mjs';

const castableStates=new Set(['known','prepared','always-prepared']);
const preparedRitualStates=new Set(['prepared','always-prepared']);
const ritualStates=new Map([
 ['wizard',new Set(['book','known','prepared'])],
 ['bard',new Set(['known'])],
 ['artificer',preparedRitualStates],
 ['cleric',preparedRitualStates],
 ['druid',preparedRitualStates],
]);
const isKey=value=>typeof value==='string'&&Boolean(value.trim());
const uniqueKeys=rows=>new Set(rows.map(row=>row.key)).size===rows.length;
const validOverride=(value,min,max)=>value==null||Number.isSafeInteger(value)&&value>=min&&value<=max;

/**
 * Resolve an explicitly chosen class origin within one confirmed character snapshot.
 * The caller verifies catalog provenance before supplying the spell ID.
 * @param {{
 *  classes: readonly {key:string,classId:string,level:number|null,confirmed:number,subclassId?:string|null}[],
 *  characterLevel:number|null,
 *  sources:readonly {key:string,classKey:string|null,catalogId:string,state:string,confirmed:number,
 *   dcOverride?:number|null,attackOverride?:number|null,grant?:string,requiresBook?:boolean,legacySubclassPrepared?:boolean,legacySubclassStepPrepared?:boolean,nativeSubclassPrepared?:boolean,
 *   secret?:{acquiredLevel:number,countsAgainstKnown:boolean}}[],
 *  catalogId:string, sourceKey:string, ritual?:boolean, bookInvocation?:string,
 * }} input
 */
export function resolveClassSpellOrigin({classes,characterLevel,sources,catalogId,sourceKey,ritual=false,bookInvocation}){
 if(!isKey(sourceKey)||!isKey(catalogId)||!Array.isArray(classes)||!Array.isArray(sources)||
    [...classes].some(row=>!isKey(row?.key)||row.confirmed!==1||!Number.isSafeInteger(row.level)||row.level<1||row.level>20)||
    !uniqueKeys(classes)||
    new Set(classes.map(row=>row.classId)).size!==classes.length||
    ProfileRules.proficiency(characterLevel)===null||
    classes.reduce((sum,row)=>sum+row.level,0)!==characterLevel)return null;

 const cardSources=sources.filter(row=>row?.catalogId===catalogId);
 if(cardSources.some(row=>!isKey(row.key))||!uniqueKeys(cardSources))return null;
 const origin=cardSources.find(row=>row.key===sourceKey);
 if(!origin||origin.confirmed!==1||
    !validOverride(origin.dcOverride,0,100)||!validOverride(origin.attackOverride,-20,40))return null;
 const chosen=classes.find(row=>row.key===origin.classKey);
 const knownWarlockRitual=ritual&&chosen?.classId==='warlock'&&origin.state==='known'&&
  bookInvocation===BOOK_RITUAL_GRANT;
 const allowed=ritual
  ? knownWarlockRitual||ritualStates.get(chosen?.classId)?.has(origin.state)||isPactRitualOrigin(origin,chosen?.classId)
  : castableStates.has(origin.state);
 const ability=allowed&&chosen&&classSpellcastingFacts(chosen)?.ability;
 if(!ability)return null;
 return {origin:knownWarlockRitual?{...origin,grant:bookInvocation}:origin,chosen,ability};
}

/**
 * Source identity, never the chosen slot, determines the spellcasting ability
 * and source-specific manual values.
 */
export function previewClassSpellSourceStats({abilityScores,...selection}){
 const result=resolveClassSpellOrigin(selection);
 if(!result)return null;
 const {origin,chosen,ability}=result;
 const {characterLevel,sourceKey}=selection;

 const score=abilityScores?.[ability]??null;
 const facts=ProfileRules.spellcastingFacts({level:characterLevel,ability,score,
  dcOverride:origin.dcOverride,attackOverride:origin.attackOverride});
 return {sourceKey,classKey:chosen.key,...facts,...(origin.grant?{grant:origin.grant}:{}),
  ...(origin.secret?{secret:origin.secret}:{})};
}
