import {loreSkillOptions} from './class-bard-lore.mjs';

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

const skills = loreSkillOptions().map(({id})=>id);
const classSkills = {
 ranger:['animal-handling','athletics','insight','investigation','nature','perception','stealth','survival'],
 rogue:['acrobatics','athletics','deception','insight','intimidation','investigation','perception',
  'performance','persuasion','sleight-of-hand','stealth'],
};
const instruments = ['bagpipes','drum','dulcimer','flute','horn','lute','lyre','pan-flute','shawm','viol'];

export function entryTrainingOptions(classId) {
 return (choices[classId]??[]).map(choice=>({
  ...choice, ids:[...(choice.kind==='instrument'?instruments:choice.scope==='any'?skills:classSkills[classId])],
 }));
}

const hasKeys=(object,keys)=>object&&typeof object==='object'&&!Array.isArray(object)&&
 Object.keys(object).length===keys.length&&keys.every(key=>Object.hasOwn(object,key));

export function readEntrySelections(selections) {
 if(!Array.isArray(selections)||selections.length>2)throw new Error('Неверные поля выбора владений');
 const kinds=new Set();
 return selections.map(selection=>{
  const {kind,id,name}=selection??{};
  const pool=kind==='skill'?skills:kind==='instrument'?instruments:null;
  if(!pool||kinds.has(kind))throw new Error('Укажи одно владение каждого вида');
  kinds.add(kind);
  if(hasKeys(selection,['kind','id'])&&pool.includes(id))return {kind,id};
  if(hasKeys(selection,['kind','name'])&&typeof name==='string'&&name.trim()&&name.length<=80&&
    !/[\u0000-\u001f\u007f]/u.test(name))return {kind,name:name.trim()};
  throw new Error('Выбери владение из списка или запиши своё');
 }).sort((left,right)=>left.kind<right.kind?-1:1);
}

export function recordEntryTraining(classId,selections) {
 const options=entryTrainingOptions(classId);
 const warnings=[];
 for(const option of options){
  if(!selections.some(selection=>selection.kind===option.kind))warnings.push('choice-unrecorded:'+option.kind);
 }
 for(const selection of selections){
  const option=options.find(row=>row.kind===selection.kind);
  if(!option?.ids.includes(selection.id))warnings.push('choice-manual:'+selection.kind);
 }
 return {fixed:[...grants[classId]],selections,warnings,
  ...(classId==='druid'?{notices:['druid-metal-armor-and-shields']}:{})};
}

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
  choiceOptions:entryTrainingOptions(targetClassId),
  warnings:prerequisites.filter(row=>row.state!=='met').map(({classId,state})=>({classId,code:state})),
  training:{
   fixed:[...grants[targetClassId]],
   choices:(choices[targetClassId]??[]).map(choice=>({...choice})),
   notices:targetClassId==='druid'?['druid-metal-armor-and-shields']:[],
  },
 };
}

export function multiclassEntryRequirements(classes,characterLevel,baseAbilityScores,classIds){
 if(!classes.length||classes.some(row=>row.confirmed!==1||!Number.isSafeInteger(row.level)||row.level<1)||
  classes.reduce((sum,row)=>sum+row.level,0)!==characterLevel)return {};
 const current=classes.map(row=>row.classId);
 return Object.fromEntries(classIds.flatMap(targetClassId=>{
  const preview=previewMulticlassEntry({classIds:current,targetClassId,baseAbilityScores});
  return preview?[[targetClassId,preview.prerequisites]]:[];
 }));
}
