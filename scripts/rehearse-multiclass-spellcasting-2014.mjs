import { classProgression } from '../server/class-progression.mjs';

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
