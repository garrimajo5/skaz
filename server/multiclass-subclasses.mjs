import {classProgression} from './class-progression.mjs';
import {classSpellcastingFacts} from './multiclass-spellcasting.mjs';

const artificerSpecialties=new Set([
 'artificer-alchemist','artificer-armorer','artificer-artillerist','artificer-battle-smith',
]);

export const usesArtificerSpecialty=graph=>graph.subclasses?.some(row=>artificerSpecialties.has(row.subclassId))===true;

export function confirmedSubclassLevel(classId,subclassId){
 if(classId==='artificer')return artificerSpecialties.has(subclassId)?3:null;
 if(!['fighter','rogue'].includes(classId))return null;
 const level=classProgression(classId,1).subclassLevel;
 return classSpellcastingFacts({classId,level,subclassId})?level:null;
}

export function earlySubclassNotices(classes){
 return classes.flatMap(({key,classId,level,confirmed,subclassId})=>{
  const minimum=confirmedSubclassLevel(classId,subclassId);
  return confirmed===1&&minimum!==null&&Number.isSafeInteger(level)&&level<minimum
   ? [{classKey:key,code:'subclass-before-class-milestone'}]:[];
 });
}
