const minimum = 13;
const abilities = ['str','dex','con','int','wis','cha'];
const required = {
 artificer:[['int']],
 barbarian:[['str']],
 bard:[['cha']],
 cleric:[['wis']],
 druid:[['wis']],
 fighter:[['str'],['dex']],
 monk:[['dex','wis']],
 paladin:[['str','cha']],
 ranger:[['dex','wis']],
 rogue:[['dex']],
 sorcerer:[['cha']],
 warlock:[['cha']],
 wizard:[['int']],
};

const warriorTraining = ['light-armor','medium-armor','shields','simple-weapons','martial-weapons'];
const faithTraining = ['light-armor','medium-armor','shields'];
const grants = {
 artificer:[...faithTraining,'thieves-tools','tinkers-tools'],
 barbarian:['shields','simple-weapons','martial-weapons'],
 bard:['light-armor'],
 cleric:faithTraining,
 druid:faithTraining,
 fighter:warriorTraining,
 monk:['simple-weapons','shortswords'],
 paladin:warriorTraining,
 ranger:warriorTraining,
 rogue:['light-armor','thieves-tools'],
 sorcerer:[],
 warlock:['light-armor','simple-weapons'],
 wizard:[],
};
const choices = {
 bard:[{kind:'skill',scope:'any'},{kind:'instrument',scope:'musical'}],
 ranger:[{kind:'skill',scope:'class'}],
 rogue:[{kind:'skill',scope:'class'}],
};

function prerequisite(classId, scores) {
 const alternatives = required[classId].map(group=>group.map(ability=>({
  ability,minimum,score:scores[ability],
 })));
 const meets = alternatives.some(group=>group.every(({score})=>score!==null&&score>=minimum));
 const possible = alternatives.some(group=>group.every(({score})=>score===null||score>=minimum));
 return {classId,state:meets?'met':possible?'unknown':'below-minimum',alternatives};
}

/**
 * Preview a first level in a new class using confirmed class IDs and permanent ability scores.
 * Each inner prerequisite group is AND. The outer array is OR.
 * A null result means the input could not describe a supported transition.
 * A game-rule warning still returns a preview for the manual path.
 *
 * @param {{classIds: readonly string[], targetClassId: string,
 *  baseAbilityScores?: Partial<Record<'str'|'dex'|'con'|'int'|'wis'|'cha', number|null>>}} input
 */
export function previewMulticlassEntry({classIds,targetClassId,baseAbilityScores={}}) {
 if(!Array.isArray(classIds)||classIds.length===0||new Set(classIds).size!==classIds.length||
    typeof targetClassId!=='string'||!Object.hasOwn(required,targetClassId)||classIds.includes(targetClassId)||
    [...classIds].some(classId=>typeof classId!=='string'||!Object.hasOwn(required,classId)))return null;
 if(!baseAbilityScores||typeof baseAbilityScores!=='object'||Array.isArray(baseAbilityScores))return null;

 const scores={};
 for(const ability of abilities){
  const score=Object.hasOwn(baseAbilityScores,ability)?baseAbilityScores[ability]??null:null;
  if(score!==null&&(!Number.isSafeInteger(score)||score<1||score>30))return null;
  scores[ability]=score;
 }

 const prerequisites=[...classIds,targetClassId].map(classId=>prerequisite(classId,scores));
 return {
  targetClassId,
  prerequisites,
  warnings:prerequisites.filter(row=>row.state!=='met').map(({classId,state})=>({classId,code:state})),
  training:{
   fixed:[...grants[targetClassId]],
   choices:(choices[targetClassId]??[]).map(choice=>({...choice})),
   notices:targetClassId==='druid'?['druid-metal-armor-and-shields']:[],
  },
 };
}
