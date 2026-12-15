import ProfileRules from '../client/profile-rules.js';
import { classSpellcastingFacts } from './rehearse-multiclass-spellcasting-2014.mjs';

const castableStates=new Set(['known','prepared','always-prepared']);
const isKey=value=>typeof value==='string'&&Boolean(value.trim());
const uniqueKeys=rows=>new Set(rows.map(row=>row.key)).size===rows.length;
const validOverride=(value,min,max)=>value==null||Number.isSafeInteger(value)&&value>=min&&value<=max;

/**
 * Project one confirmed class spell source. Source identity, never the chosen
 * slot, determines the ability and any source-specific manual value.
 * The upstream caller verifies catalog provenance and authorizes casting.
 * @param {{
 *  classes: readonly {key:string,classId:string,level:number|null,confirmed:number,subclassId?:string|null}[],
 *  characterLevel:number|null,
 *  abilityScores:Partial<Record<'int'|'wis'|'cha',number|null>>,
 *  sources:readonly {key:string,classKey:string|null,catalogId:string,state:string,confirmed:number,
 *   dcOverride?:number|null,attackOverride?:number|null}[],
 *  catalogId:string, sourceKey:string,
 * }} input
 */
export function previewClassSpellSourceStats({classes,characterLevel,abilityScores,sources,catalogId,sourceKey}){
 if(!isKey(sourceKey)||!isKey(catalogId)||!Array.isArray(classes)||!Array.isArray(sources)||
    [...classes].some(row=>!isKey(row?.key)||row.confirmed!==1||!Number.isSafeInteger(row.level)||row.level<1||row.level>20)||
    [...sources].some(row=>!isKey(row?.key))||!uniqueKeys(classes)||!uniqueKeys(sources)||
    new Set(classes.map(row=>row.classId)).size!==classes.length||
    ProfileRules.proficiency(characterLevel)===null||
    classes.reduce((sum,row)=>sum+row.level,0)!==characterLevel)return null;

 const origin=sources.find(row=>row.key===sourceKey);
 if(!origin||origin.catalogId!==catalogId||origin.confirmed!==1||!castableStates.has(origin.state)||
    !validOverride(origin.dcOverride,0,100)||!validOverride(origin.attackOverride,-20,40))return null;
 const chosen=classes.find(row=>row.key===origin.classKey);
 const ability=chosen&&classSpellcastingFacts(chosen)?.ability;
 if(!ability)return null;

 const score=abilityScores?.[ability]??null;
 const facts=ProfileRules.spellcastingFacts({level:characterLevel,ability,score,
  dcOverride:origin.dcOverride,attackOverride:origin.attackOverride});
 return {sourceKey,classKey:chosen.key,...facts};
}
