import { classChannelDivinityMaximum } from '../server/class-progression.mjs';

/**
 * Combine PHB Channel Divinity uses while retaining each confirmed effect's class.
 * Null means the ledger does not supply enough trustworthy class levels.
 * An explicit zero denotes an absent class.
 * @param {{clericLevel:number|null,paladinLevel:number|null}} input
 */
export function previewSharedChannelDivinity({clericLevel,paladinLevel}){
 const levels=[clericLevel,paladinLevel];
 if(levels.some(level=>!Number.isSafeInteger(level)||level<0||level>20)||clericLevel+paladinLevel>20)return null;
 const cleric=classChannelDivinityMaximum('cleric',clericLevel);
 const paladin=classChannelDivinityMaximum('paladin',paladinLevel);
 return {
  maximum:Math.max(cleric,paladin),
  effectClassIds:[...(cleric?['cleric']:[]),...(paladin?['paladin']:[])],
 };
}

/**
 * The Barbarian and Monk abilities begin at class level 1. If both classes
 * exist, only a confirmed acquisition order can identify the first source.
 * @param {{hasBarbarian:boolean,hasMonk:boolean,firstSource?:'barbarian'|'monk'|null}} input
 */
export function previewUnarmoredDefenseSource({hasBarbarian,hasMonk,firstSource=null}){
 if(hasBarbarian&&hasMonk)return firstSource==='barbarian'||firstSource==='monk'
  ?{state:'known',classId:firstSource}:{state:'unknown',classId:null};
 if(hasBarbarian||hasMonk)return {state:'known',classId:hasBarbarian?'barbarian':'monk'};
 return {state:'absent',classId:null};
}
