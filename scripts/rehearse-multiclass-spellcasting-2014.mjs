import { classProgression, preparedSpellLimit, previewClassLevel } from '../server/class-progression.mjs';

const companionRules={
 ranger(level) {
  return {
   contribution:Math.floor(level/2),
   circle:maximumCircle(classProgression('ranger',level).progression.spellSlots),
  };
 },
 artificer(level) {
  // Tasha p. 10. The class table matches these first five slot columns.
  const contribution=Math.ceil(level/2);
  return {contribution,circle:maximumCircle(fullCasterSlots(contribution).slice(0,5))};
 },
 warlock(level) {
  const {pactSlotLevel,pactSlots}=classProgression('warlock',level).progression;
  return {contribution:0,pact:{circle:pactSlotLevel,count:pactSlots}};
 },
};

function fullCasterSlots(level) {
 return classProgression('wizard',level).progression.spellSlots;
}

function maximumCircle(slots) {
 return slots.findLastIndex(count=>count>0)+1;
}

/**
 * Rehearsal for Wizard paired with one verified companion. Null leaves manual values in place.
 * @param {readonly {classId:string,level:number|null,confirmed:number}[]} classes
 */
export function previewSpellcastingLevels(classes) {
 if(!Array.isArray(classes)||classes.length!==2)return null;
 const [first,second]=classes;
 if(![first,second].every(row=>row?.confirmed===1&&Number.isSafeInteger(row.level)&&row.level>0)||
    first.level+second.level>20)return null;
 const wizard=classes.find(row=>row.classId==='wizard');
 const companion=classes.find(row=>row.classId!=='wizard');
 if(!wizard||!companion||!Object.hasOwn(companionRules,companion.classId))return null;

 const ownWizardSlots=fullCasterSlots(wizard.level);
 const {contribution,circle,pact=null}=companionRules[companion.classId](companion.level);
 const effectiveCasterLevel=contribution>0?wizard.level+contribution:null;
 const classCircles={wizard:maximumCircle(ownWizardSlots)};
 if(pact===null)classCircles[companion.classId]=circle;
 return {
  shared:{effectiveCasterLevel,slots:effectiveCasterLevel===null?ownWizardSlots:fullCasterSlots(effectiveCasterLevel)},
  classCircles,
  pact,
 };
}


/**
 * @param {{key:string,classId:string,level:number,confirmed:number}[]} classes
 * @param {{classKey:string|null,catalogId:string,spellLevel:number|null,state:string}[]} spellSources
 */
function preparationByClass(classes, spellSources, classCircles, intelligence) {
 return Object.fromEntries(classes.map(({key,classId,level})=>{
  const ordinary=new Set(),granted=new Set(),outside=new Set();
  for(const {classKey,catalogId,spellLevel,state} of spellSources){
   if(classKey!==key||spellLevel===0||state==='book')continue;
   (state==='always-prepared'?granted:ordinary).add(catalogId);
   if(spellLevel>classCircles[classId])outside.add(catalogId);
  }
  for(const id of granted)ordinary.delete(id);
  const limit=classId==='wizard'?preparedSpellLimit(classId,level,intelligence):
   Math.max(1,Math.floor((intelligence-10)/2)+Math.floor(level/2));
  return [classId,{limit,ordinaryPrepared:ordinary.size,alwaysPrepared:granted.size,
   overLimit:Math.max(0,ordinary.size-limit),aboveOwnCircle:outside.size}];
 }));
}

/**
 * M01/M02 rehearsal for a verified Wizard and Artificer. Spell levels come from
 * checked cards. Only the selected class advances. Source records stay intact.
 * @param {{classes:{key:string,classId:string,level:number,confirmed:number}[],
 *  selectedKey:string,intelligence:number,constitution:number|null,
 *  spellSources:{classKey:string|null,catalogId:string,spellLevel:number|null,state:string}[]}} input
 */
export function previewArtificerWizardStep({classes,selectedKey,intelligence,constitution,spellSources}) {
 const before=previewSpellcastingLevels(classes);
 if(!before||!Object.hasOwn(before.classCircles,'artificer'))return null;
 const keys=new Set(classes.map(row=>row.key));
 if(keys.size!==2||classes.some(row=>typeof row.key!=='string'||!row.key.trim())||!keys.has(selectedKey))return null;
 const selected=classes.find(row=>row.key===selectedKey);
 const validScore=score=>Number.isSafeInteger(score)&&score>=1&&score<=30;
 if(!validScore(intelligence)||(selected.classId==='wizard'&&!validScore(constitution)))return null;
 if(!Array.isArray(spellSources))return null;
 const wizardKey=classes.find(row=>row.classId==='wizard').key;
 const levelsById=new Map();
 for(const row of spellSources){
  if(!row)return null;
  if(row.classKey===null)continue;
  const {classKey,catalogId,spellLevel,state}=row;
  if(!keys.has(classKey)||typeof catalogId!=='string'||!catalogId.trim()||
     !Number.isSafeInteger(spellLevel)||spellLevel<0||spellLevel>9||
     !['book','prepared','always-prepared'].includes(state)||(state==='book'&&classKey!==wizardKey))return null;
  if(levelsById.has(catalogId)&&levelsById.get(catalogId)!==spellLevel)return null;
  levelsById.set(catalogId,spellLevel);
 }

 const raised=classes.map(row=>row===selected?{...row,level:row.level+1}:row);
 const after=previewSpellcastingLevels(raised);
 if(!after)return null;
 const classLevel={before:selected.level,after:selected.level+1};
 const levelSum=classes.reduce((sum,row)=>sum+row.level,0);
 const wizardPlan=selected.classId==='wizard'?previewClassLevel({
  classId:selected.classId,fromLevel:classLevel.before,toLevel:classLevel.after,constitution,
 }):null;
 const choice=wizardPlan?.choices.find(item=>item.kind==='spellbook-spells');
 return {
  classId:selected.classId,classLevel,characterLevel:{before:levelSum,after:levelSum+1},
  before:{...before,preparation:preparationByClass(classes,spellSources,before.classCircles,intelligence)},
  after:{...after,preparation:preparationByClass(raised,spellSources,after.classCircles,intelligence)},
  bookChoice:choice?{...choice,maximumCircle:after.classCircles.wizard}:null,
 };
}
