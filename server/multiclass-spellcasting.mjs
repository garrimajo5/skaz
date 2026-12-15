import { classProgression, preparedSpellLimit, recognizedSheetClass, spellChoiceOptions, wizardBookProgression } from '../server/class-progression.mjs';

const fullCasters={bard:'cha',cleric:'wis',druid:'wis',sorcerer:'cha',wizard:'int'};
const halfCasters={paladin:'cha',ranger:'wis'};
const nonCasters = new Set(['barbarian','monk']);
const preparedClasses=new Set(['wizard','cleric','druid','paladin','artificer']);
const wizardSpellList=new Set(spellChoiceOptions('wizard',20,'spellbook-spells').map(row=>row.spellId));

export const classPreparesSpells=classId=>preparedClasses.has(classId);
export const isOrdinaryClassSpellState=state=>['known','prepared','always-prepared'].includes(state);
export const isSrdWizardBookSpell=catalogId=>wizardSpellList.has(catalogId);
const subclassRules = {
 fighter:{thirdCaster:'fighter-eldritch-knight',nonCasters:['fighter-champion','fighter-battle-master']},
 rogue:{thirdCaster:'rogue-arcane-trickster',nonCasters:['rogue-thief','rogue-assassin']},
};

export function spellcastingSubclassOptions(classId){
 if(!Object.hasOwn(subclassRules,classId))return [];
 const {thirdCaster,nonCasters}=subclassRules[classId];
 return [thirdCaster,...nonCasters];
}

export function isThirdCastingSubclass(classId,subclassId){
 return Object.hasOwn(subclassRules,classId)&&subclassRules[classId].thirdCaster===subclassId;
}

function fullCasterSlots(level) {
 return classProgression('wizard',level).progression.spellSlots;
}

function maximumCircle(slots) {
 return slots.findLastIndex(count=>count>0)+1;
}

export function classSpellcastingFacts({classId,level,subclassId,reviewedSubclass=false}) {
 if(typeof classId!=='string'||!Number.isSafeInteger(level)||level<1||level>20)return null;
 if(Object.hasOwn(fullCasters,classId)){
  return {contribution:level,slots:classProgression(classId,level).progression.spellSlots,ability:fullCasters[classId]};
 }
 if(Object.hasOwn(halfCasters,classId)){
  return {contribution:Math.floor(level/2),slots:classProgression(classId,level).progression.spellSlots,
   ability:level>=2?halfCasters[classId]:null};
 }
 if(classId==='artificer'){
  // Tasha p. 10. The own class table matches these first five slot columns.
  const contribution=Math.ceil(level/2);
  return {contribution,slots:fullCasterSlots(contribution).slice(0,5),ability:'int'};
 }
 if(classId==='warlock'){
  const {pactSlotLevel,pactSlots}=classProgression(classId,level).progression;
  return {contribution:0,pact:{circle:pactSlotLevel,count:pactSlots},ability:'cha'};
 }
 if(nonCasters.has(classId))return {contribution:0};
 if(!Object.hasOwn(subclassRules,classId))return null;
 const subclassRule=subclassRules[classId];
 if(level<3)return subclassId==null||reviewedSubclass&&spellcastingSubclassOptions(classId).includes(subclassId)
  ?{contribution:0}:null;
 if(subclassRule.nonCasters.includes(subclassId))return {contribution:0};
 if(subclassId!==subclassRule.thirdCaster)return null;
 // PHB p. 75 and p. 98: own spellcasting tables advance at levels 3, 4, 7, 10, 13, 16, 19.
 return {contribution:Math.floor(level/3),slots:fullCasterSlots(Math.ceil(level/3)).slice(0,4),ability:'int'};
}

export function independentPactPool(classes) {
 const warlocks=Array.isArray(classes)?classes.filter(row=>row?.classId==='warlock'):[];
 return warlocks.length===1&&warlocks[0].confirmed===1?classSpellcastingFacts(warlocks[0])?.pact??null:null;
}

export function classSpellcastingCircle(rules){
 return rules?.pact?.circle??(rules?.slots?maximumCircle(rules.slots):null);
}

export function haveConfirmedSpellcastingLevels(classes){
 return Array.isArray(classes)&&classes.length>0&&classes.length<=13&&
  [...classes].every(row=>row?.confirmed===1&&typeof row.classId==='string'&&
    recognizedSheetClass(row.classId)?.slug===row.classId&&
    Number.isSafeInteger(row.level)&&row.level>=1&&row.level<=20)&&
  new Set(classes.map(row=>row.classId)).size===classes.length&&
  classes.reduce((sum,row)=>sum+row.level,0)<=20;
}

/**
 * Shared and pact pool maxima, with separate own spell circles. Null means
 * the composition or one of its relevant subclasses has unverified data.
 * @param {readonly {classId:string,level:number|null,confirmed:number,subclassId?:string|null,reviewedSubclass?:boolean}[]} classes
 */
export function previewSpellcastingLevels(classes) {
 if(!haveConfirmedSpellcastingLevels(classes))return null;

 const classCircles={};
 let effectiveCasterLevel=0;
 let soleCasterSlots=null;
 let spellcastingClasses=0;
 let pact=null;
 for(const row of classes){
  const rules=classSpellcastingFacts(row);
  if(!rules)return null;
  if(rules.pact)pact=rules.pact;
  if(!rules.slots)continue;
  const circle=maximumCircle(rules.slots);
  classCircles[row.classId]=circle;
  if(circle===0)continue;
  spellcastingClasses++;
  effectiveCasterLevel+=rules.contribution;
  soleCasterSlots=rules.slots;
 }

 const combined=spellcastingClasses>1;
 const slots=combined?fullCasterSlots(effectiveCasterLevel):
  Array.from({length:9},(_,index)=>soleCasterSlots?.[index]??0);
 return {shared:{effectiveCasterLevel:combined?effectiveCasterLevel:null,slots},classCircles,pact};
}


export function multiclassPreparationLimit(classId,level,score) {
 if(!Number.isSafeInteger(score)||score<1||score>30)return null;
 if(classId==='artificer')return Math.max(1,Math.floor((score-10)/2)+Math.floor(level/2));
 if(!classPreparesSpells(classId))return null;
 return preparedSpellLimit(classId,level,score);
}

export function countClassPreparation(spellSources,classKey,ownCircle,limit) {
 const ordinary=new Set(),granted=new Set(),outside=new Set();
 for(const row of spellSources){
  if(row.classKey!==classKey||!Number.isSafeInteger(row.spellLevel)||row.spellLevel<1||
    !['prepared','always-prepared'].includes(row.state))continue;
  (row.state==='always-prepared'?granted:ordinary).add(row.catalogId);
  if(ownCircle!==null&&row.spellLevel>ownCircle)outside.add(row.catalogId);
 }
 for(const id of granted)ordinary.delete(id);
 return {limit,ordinaryPrepared:ordinary.size,alwaysPrepared:granted.size,
  overLimit:limit===null?null:Math.max(0,ordinary.size-limit),aboveOwnCircle:outside.size};
}

export function classPreparationFacts(row,spellSources,abilities){
 const rules=row.confirmed===1?classSpellcastingFacts(row):null;
 if(!rules?.ability)return null;
 const circle=classSpellcastingCircle(rules);
 const limit=multiclassPreparationLimit(row.classId,row.level,abilities?.[rules.ability]);
 const incomplete=spellSources.some(source=>source.classKey===row.key&&source.spellLevel==null&&
  ['prepared','always-prepared'].includes(source.state));
 const totals=incomplete
  ? {limit,ordinaryPrepared:null,alwaysPrepared:null,overLimit:null,aboveOwnCircle:null}
  : countClassPreparation(spellSources,row.key,circle,limit);
 return {circle,totals};
}

function preparationByClass(classes,spellSources,abilities){
 return Object.fromEntries(classes.flatMap(row=>{
  if(!classPreparesSpells(row.classId))return [];
  const facts=classPreparationFacts(row,spellSources,abilities);
  return facts?[[row.classId,facts.totals]]:[];
 }));
}

function validPreparationSources(keys,spellSources,{allowUnknownCircle=false}={}){
 if(!Array.isArray(spellSources))return false;
 const levelsById=new Map();
 for(const row of spellSources){
  if(!row)return false;
  if(row.classKey===null)continue;
  const {classKey,catalogId,spellLevel,state}=row;
  if(!keys.has(classKey)||typeof catalogId!=='string'||!catalogId.trim()||
     !(allowUnknownCircle&&spellLevel===null||Number.isSafeInteger(spellLevel)&&spellLevel>=0&&spellLevel<=9)||
     !['book','known','prepared','always-prepared'].includes(state))return false;
  if(levelsById.has(catalogId)&&levelsById.get(catalogId)!==spellLevel)return false;
  levelsById.set(catalogId,spellLevel);
 }
 return true;
}

export function previewPreparationChange(classes,nextClasses,spellSources,abilities,nextAbilities,nextSpellSources=spellSources){
 const options={allowUnknownCircle:true};
 if(!validPreparationSources(new Set(classes.map(row=>row.key)),spellSources,options)||
   !validPreparationSources(new Set(nextClasses.map(row=>row.key)),nextSpellSources,options))return null;
 const before=preparationByClass(classes,spellSources,abilities);
 const after=preparationByClass(nextClasses,nextSpellSources,nextAbilities);
 return Object.keys(before).length||Object.keys(after).length?{before,after}:null;
}

export function wizardBookChoice(classLevel,characterLevel) {
 const choice=classLevel.after===classLevel.before+1&&characterLevel>=classLevel.before&&characterLevel<20
  ? wizardBookProgression(classLevel.after) : null;
 if(!choice)return null;
 const ownSlots=classSpellcastingFacts({classId:'wizard',level:classLevel.after}).slots;
 return {...choice,maximumCircle:maximumCircle(ownSlots)};
}

/**
 * M01/M02 rehearsal for a verified Wizard and Artificer. Spell levels come from
 * checked cards. Only the selected class advances. Source records stay intact.
 * @param {{classes:{key:string,classId:string,level:number,confirmed:number}[],
 *  selectedKey:string,intelligence:number,nextIntelligence?:number,constitution:number|null,
 *  spellSources:{classKey:string|null,catalogId:string,spellLevel:number|null,state:string}[]}} input
 */
export function previewArtificerWizardStep({classes,selectedKey,intelligence,nextIntelligence=intelligence,constitution,spellSources}) {
 const before=previewSpellcastingLevels(classes);
 if(!before||classes.length!==2||!Object.hasOwn(before.classCircles,'artificer')||
    !Object.hasOwn(before.classCircles,'wizard'))return null;
 const keys=new Set(classes.map(row=>row.key));
 if(keys.size!==2||classes.some(row=>typeof row.key!=='string'||!row.key.trim())||!keys.has(selectedKey))return null;
 const selected=classes.find(row=>row.key===selectedKey);
 const validScore=score=>Number.isSafeInteger(score)&&score>=1&&score<=30;
 if(!validScore(intelligence)||!validScore(nextIntelligence)||(selected.classId==='wizard'&&!validScore(constitution)))return null;
 if(!validPreparationSources(keys,spellSources))return null;

 const raised=classes.map(row=>row===selected?{...row,level:row.level+1}:row);
 const after=previewSpellcastingLevels(raised);
 if(!after)return null;
 const classLevel={before:selected.level,after:selected.level+1};
 const levelSum=classes.reduce((sum,row)=>sum+row.level,0);
 const bookChoice=selected.classId==='wizard'?wizardBookChoice(classLevel,levelSum):null;
 return {
  classId:selected.classId,classLevel,characterLevel:{before:levelSum,after:levelSum+1},
  before:{...before,preparation:preparationByClass(classes,spellSources,{int:intelligence})},
  after:{...after,preparation:preparationByClass(raised,spellSources,{int:nextIntelligence})},
  bookChoice,
 };
}
