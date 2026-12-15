import ProfileRules from '../client/profile-rules.js';
import {
 applyAbilityScoreIncreases, classProgression, normalizeAbilityIncreases, previewAdvancementHitPoints, previewClassLevel, recognizedSheetClass,
} from './class-progression.mjs';
import { previewMulticlassEntry } from './multiclass-entry.mjs';
import { classLearningRules,classReplacementRule } from './multiclass-class-learning.mjs';
import { previewPreparationChange, previewSpellcastingLevels, wizardBookChoice } from './multiclass-spellcasting.mjs';

const artificerAsiLevels=new Set([4,8,12,16,19]); // Tasha's, Artificer class table.
const asiKind='ability-score-improvement-or-feat';
const canonicalClass=id=>typeof id==='string'&&recognizedSheetClass(id)?.slug===id;
const confirmedRow=row=>row?.confirmed===1&&typeof row.key==='string'&&Boolean(row.key.trim())&&
 canonicalClass(row.classId)&&Number.isSafeInteger(row.level)&&row.level>=1;
const knownAbility=value=>Number.isSafeInteger(value)&&value>=1&&value<=30;
const manual=reason=>({mode:'manual',reason});

function featAtStep(classId,classLevel,characterLevel,constitution){
 if(classId==='artificer'){
  return artificerAsiLevels.has(classLevel.after)?
   {id:classId+':'+classLevel.after+':'+asiKind,kind:asiKind,count:1,required:true}:null;
 }
 if(classLevel.before===0)return null;
 const plan=previewClassLevel({classId,fromLevel:classLevel.before,toLevel:classLevel.after,characterLevel,constitution});
 return plan.choices.find(choice=>choice.kind===asiKind)??null;
}


/**
 * Compose review facts from one confirmed snapshot. An entry does not allocate
 * a class key or mutate the supplied snapshot. Full feature grants and writes
 * still need the validated server command.
 * @param {{
 *  classes: readonly {key:string,classId:string,level:number|null,confirmed:number,subclassId?:string|null}[],
 *  characterLevel:number|null,
 *  entryClassKey?:string|null,
 *  selection:{kind:'raise',classKey:string}|{kind:'enter',classId:string}|{kind:'manual'},
 *  baseAbilityScores?:Partial<Record<'str'|'dex'|'con'|'int'|'wis'|'cha',number|null>>,
 *  abilityIncreases?:Record<'str'|'dex'|'con'|'int'|'wis'|'cha',number>|null,
 *  hpMethod?:'fixed'|'roll', hpRoll?:number|null,
 *  spellSources?: {classKey:string|null,catalogId:string,spellLevel:number|null,state:string}[]|null,
 *  nextSpellSources?: {classKey:string|null,catalogId:string,spellLevel:number|null,state:string}[]|null,
 * }} input
 */
export function previewMulticlassAdvancement({
 classes,characterLevel,selection,baseAbilityScores={},abilityIncreases=null,
 hpMethod='fixed',hpRoll=null,spellSources=null,nextSpellSources=spellSources,entryClassKey=null,nextSubclassId,reviewedNextSubclass=false,
}){
 if(selection?.kind==='manual')return manual('player-selected-manual');
 if(!Array.isArray(classes)||!classes.length||classes.length>13||[...classes].some(row=>!confirmedRow(row))){
  return manual('class-levels-unconfirmed');
 }
 if(new Set(classes.map(row=>row.key)).size!==classes.length||
    new Set(classes.map(row=>row.classId)).size!==classes.length){
  return manual('class-identities-ambiguous');
 }
 const total=classes.reduce((sum,row)=>sum+row.level,0);
 if(!Number.isSafeInteger(characterLevel)||characterLevel!==total)return manual('character-level-unconfirmed');
 const entering=selection?.kind==='enter';
 const existing=selection?.kind==='raise'?classes.find(row=>row.key===selection.classKey):null;
 if(!entering&&!existing)return manual('selected-class-unconfirmed');

 const classId=entering?selection.classId:existing.classId;
 const entry=entering?previewMulticlassEntry({
  classIds:classes.map(row=>row.classId),targetClassId:classId,baseAbilityScores,
 }):null;
 if(entering&&!entry)return manual('unsupported-entry');

 const classLevel={before:existing?.level??0,after:(existing?.level??0)+1};
 const bookChoice=classId==='wizard'?wizardBookChoice(classLevel,characterLevel):null;
 const reviewedSubclassId=reviewedNextSubclass?nextSubclassId:null;
 const learning=characterLevel<20?classLearningRules(classId,classLevel,reviewedSubclassId):[];
 const replacement=existing&&characterLevel<20?classReplacementRule(classId,classLevel,reviewedSubclassId):null;
 const options={bookChoice,...(learning.length?{learning}:{}),...(replacement?{replacement}:{})};
 const hasChoices=bookChoice||learning.length||replacement;
 const unableToCalculate=total>=20?'character-at-maximum':
  !knownAbility(baseAbilityScores?.con)?'constitution-unconfirmed':null;
 if(unableToCalculate)return {...manual(unableToCalculate),...(entry?{entry}:{}),
  ...(hasChoices?{classId,classKey:existing?.key??null,classLevel,spellChoices:{preparation:null,...options}}:{})};

 const nextSubclass=nextSubclassId===undefined?{}:{subclassId:nextSubclassId,
  ...(reviewedNextSubclass?{reviewedSubclass:true}:{})};
 const nextClasses=entering?[...classes,{key:entryClassKey,classId,level:1,confirmed:1,...nextSubclass}]:
  classes.map(row=>row===existing?{...row,level:classLevel.after,...nextSubclass}:row);
 const featChoice=featAtStep(classId,classLevel,characterLevel,baseAbilityScores.con);
 let abilities=baseAbilityScores;
 if(abilityIncreases!==null){
  if(!featChoice)return manual('step-has-no-ability-improvement');
  try{abilities=applyAbilityScoreIncreases(baseAbilityScores,normalizeAbilityIncreases(abilityIncreases));}
  catch{return manual('ability-improvement-unverified');}
 }
 const hitDie=classId==='artificer'?8:classProgression(classId,classLevel.after).hitDie;
 const hitPoints=previewAdvancementHitPoints({
  hitDie,characterLevel,constitution:abilities.con,previousConstitution:baseAbilityScores.con,hpMethod,hpRoll,
 });
 const preparation=previewPreparationChange(classes,nextClasses,spellSources,baseAbilityScores,abilities,nextSpellSources);
 const spellChoices=preparation||hasChoices?{preparation,...options}:null;
 return {
  mode:'review',classId,classKey:existing?.key??null,classLevel,
  characterLevel:{before:characterLevel,after:characterLevel+1},
  proficiency:{before:ProfileRules.proficiency(characterLevel),after:ProfileRules.proficiency(characterLevel+1)},
  entry,hitPoints,featChoice,
  ...(abilityIncreases!==null?{updatedAbilities:abilities}:{}),
  spellcasting:{before:previewSpellcastingLevels(classes),after:previewSpellcastingLevels(nextClasses)},
  spellChoices,
 };
}
