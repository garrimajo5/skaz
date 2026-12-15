import { baseClassAttackActionMaximum, classList } from '../server/class-progression.mjs';
import { invocationDescription } from '../server/class-invocations.mjs';

const baseClassIds=new Set(classList().map(({slug})=>slug));
const blade=invocationDescription('thirsting-blade');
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
   options.push({source:subclassId,attacks:2,
    ...(subclassId==='wizard-bladesinging'?{replaceOneWithCantrip:true,sourceEdition:'TCE-2020-5e-2014'}:{})});
  }else if(!progression.knownWithoutGrant.includes(subclassId)){
   unknown.push({classId,code:'subclass-unverified'});
  }
 }

 const warlock=rows.find(row=>row.classId==='warlock');
 if(hasThirstingBlade===true&&(!warlock||warlock.level<blade.minLevel))return null;
 if(!options.length&&warlock&&warlock.level>=blade.minLevel&&pactWeapon!==false&&hasThirstingBlade!==false){
  if(pactWeapon===true&&hasThirstingBlade===true){
   options.push({source:blade.id,attacks:2,requiresPactWeapon:true});
  }else{
   unknown.push({classId:'warlock',code:pactWeapon===null?'pact-weapon-unverified':'invocation-unverified'});
  }
 }

 options.sort((a,b)=>a.source.localeCompare(b.source,'en'));
 unknown.sort((a,b)=>a.classId.localeCompare(b.classId,'en'));
 const extraAttackLimit=unknown.length?null:Math.max(1,...options.map(row=>row.attacks));
 return {scope,extraAttackLimit,options,unknown};
}
