import { baseClassAttackActionMaximum, classChannelDivinityMaximum, classList } from './class-progression.mjs';
import { invocationDescription } from './class-invocations.mjs';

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

export function previewChannelDivinityClasses(classes){
 const levelOf=classId=>{
  const row=classes.find(candidate=>candidate.classId===classId);
  return row?row.confirmed===1?row.level:null:0;
 };
 return previewSharedChannelDivinity({clericLevel:levelOf('cleric'),paladinLevel:levelOf('paladin')});
}

export function boundChannelDivinity(snapshot,classes,shared=previewChannelDivinityClasses(classes)){
 const legacy=snapshot.advancement;
 if(!legacy||!shared?.maximum||!shared.effectClassIds.includes(legacy.classId)||
   !classes.some(row=>row.classId===legacy.classId&&row.confirmed===1&&row.level>=legacy.level))return null;
 const binding=legacy.resources.find(row=>row.resourceId==='class-'+legacy.classId+'-channel');
 const counter=snapshot.characterSheet?.counters.find(row=>row.id===binding?.counterId);
 if(!counter)return null;
 const {maximum}=shared;
 const remaining=counter.max===maximum&&Number.isSafeInteger(counter.current)&&counter.current>=0&&counter.current<=maximum
  ? counter.current : null;
 return {counterId:counter.id,remaining,maximum};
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


const baseClassIds=new Set(classList().map(({slug})=>slug));
const blade=invocationDescription('thirsting-blade');
const standardExtraAttackCount=2;
const subclassProgression={
 bard:{level:6,grants:['bard-valor','bard-swords'],knownWithoutGrant:['bard-lore']},
 wizard:{level:6,grants:['wizard-bladesinging'],knownWithoutGrant:['wizard-evocation']},
 artificer:{level:5,grants:['artificer-armorer','artificer-battle-smith'],
  knownWithoutGrant:['artificer-alchemist','artificer-artillerist']},
};

/**
 * The limit includes the ordinary attack and only the stated features.
 * Other contextual attacks require their own calculation.
 * The current manual turn budget is independent of these facts.
 * @param {{classes:readonly {classId:string,level:number,confirmed:number,subclassId?:string|null}[],
 *  scope:'normal'|'one-weapon', pactWeapon?:boolean|null, hasThirstingBlade?:boolean|null}} input
 */
export function previewAttackAction2014({classes,scope,pactWeapon=null,hasThirstingBlade=null}){
 if(!Array.isArray(classes)||!classes.length||classes.length>13||!['normal','one-weapon'].includes(scope)||
    ![true,false,null].includes(pactWeapon)||![true,false,null].includes(hasThirstingBlade))return null;
 const rows=[...classes];
 if(rows.some(row=>row?.confirmed!==1||!Number.isSafeInteger(row.level)||row.level<1||row.level>20||
    (!baseClassIds.has(row.classId)&&row.classId!=='artificer'))||
    new Set(rows.map(row=>row.classId)).size!==rows.length||
    rows.reduce((total,row)=>total+row.level,0)>20)return null;

 const options=[];
 const unknown=[];
 if(scope==='one-weapon')return {scope,extraAttackLimit:1,options,unknown};
 for(const {classId,level,subclassId} of rows){
  const count=classId==='artificer'?1:baseClassAttackActionMaximum(classId,level);
  if(count>1)options.push({source:classId,attacks:count});
  const progression=Object.hasOwn(subclassProgression,classId)?subclassProgression[classId]:null;
  if(!progression||level<progression.level)continue;
  if(progression.grants.includes(subclassId)){
   options.push({source:subclassId,attacks:standardExtraAttackCount,
    ...(subclassId==='wizard-bladesinging'?{replaceOneWithCantrip:true,sourceEdition:'TCE-2020-5e-2014'}:{})});
  }else if(!progression.knownWithoutGrant.includes(subclassId)){
   unknown.push({classId,code:'subclass-unverified'});
  }
 }

 const warlock=rows.find(row=>row.classId==='warlock');
 if(hasThirstingBlade===true&&(!warlock||warlock.level<blade.minLevel))return null;
 if(!options.length&&warlock&&warlock.level>=blade.minLevel&&pactWeapon!==false&&hasThirstingBlade!==false){
  if(pactWeapon===true&&hasThirstingBlade===true){
   options.push({source:blade.id,attacks:standardExtraAttackCount,requiresPactWeapon:true});
  }else{
   unknown.push({classId:'warlock',code:pactWeapon===null?'pact-weapon-unverified':'invocation-unverified'});
  }
 }

 options.sort((a,b)=>a.source.localeCompare(b.source,'en'));
 unknown.sort((a,b)=>a.classId.localeCompare(b.classId,'en'));
 const confirmedLimit=Math.max(1,...options.map(row=>row.attacks));
 // Every unresolved alternative here can grant up to two, without stacking.
 const extraAttackLimit=unknown.length&&confirmedLimit<standardExtraAttackCount?null:confirmedLimit;
 return {scope,extraAttackLimit,options,unknown};
}
