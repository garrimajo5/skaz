import {classProgression} from './class-progression.mjs';
import {classSpellcastingFacts} from './multiclass-spellcasting.mjs';
import {AppError} from './state.mjs';
import {nativeSubclassLevel} from './multiclass-native-subclass.mjs';

const artificerSpecialties=new Set([
 'artificer-alchemist','artificer-armorer','artificer-artillerist','artificer-battle-smith',
]);

export const usesArtificerSpecialty=graph=>graph.subclasses?.some(row=>artificerSpecialties.has(row.subclassId))===true;
export const usesArtificerSpecialtyStep=graph=>graph.subclasses?.some(row=>row.eventKey!==undefined&&isArtificerSpecialtyId(row.subclassId))===true||
 graph.eventReviews?.some(({review})=>
  review?.specialtyChoice||review?.warnings?.includes('artificer-specialty-unconfirmed'))===true;

export function confirmedSubclassLevel(classId,subclassId){
 if(classId==='artificer')return isArtificerSpecialtyId(subclassId)?artificerMinimumLevel:null;
 if(!['fighter','rogue'].includes(classId))return nativeSubclassLevel(classId,subclassId);
 const level=classProgression(classId,1).subclassLevel;
 return classSpellcastingFacts({classId,level,subclassId})?level:null;
}

export const isArtificerSpecialtyId=id=>artificerSpecialties.has(id);
const artificerMinimumLevel=3;
const earlyArtificerSelection=level=>level<artificerMinimumLevel?['subclass-before-class-milestone']:[];

export function chooseArtificerSpecialty(graph,row,requested){
 if(row?.classId!=='artificer'||!Number.isSafeInteger(row?.level)){
  if(requested!==undefined)throw new AppError(422,'Выбери специализацию подтверждённого Изобретателя');
  return null;
 }
 const currentId=graph.subclasses?.find(origin=>origin.classKey===row.key)?.subclassId??null;
 if(requested!==undefined&&!isArtificerSpecialtyId(requested))throw new AppError(422,'Выбери специализацию Изобретателя 2014');
 if(currentId&&requested!==undefined&&requested!==currentId){
  throw new AppError(409,'Специализация уже записана. Сверь исходное подтверждение класса');
 }
 const selectedId=requested??currentId;
 const warnings=selectedId?earlyArtificerSelection(row.level+1):
  row.level+1===artificerMinimumLevel?['artificer-specialty-unconfirmed']:[];
 const newlyConfirmed=!!selectedId&&!currentId;
 const origin=newlyConfirmed?{classKey:row.key,subclassId:selectedId,origin:'confirmed'}:null;
 const choice=requested===undefined?null:{subclassId:selectedId,newlyConfirmed,warnings};
 return {origin,choice,plan:{minimumLevel:artificerMinimumLevel,currentId,selectedId,
  options:[...artificerSpecialties],warnings}};
}

export function validateArtificerSpecialtyChoice(choice,{event,newClass,subclasses}={}){
 if(!choice||Object.keys(choice).length!==3||!event||newClass?.classId!=='artificer'||event.classBefore<1||
   newClass.key!==event.classKey||newClass.level<event.classAfter||!isArtificerSpecialtyId(choice.subclassId)||
   typeof choice.newlyConfirmed!=='boolean'||!Array.isArray(choice.warnings)||
   choice.warnings.length!==earlyArtificerSelection(event.classAfter).length||
   choice.warnings.some(warning=>warning!=='subclass-before-class-milestone')||
   !subclasses?.some(row=>row.classKey===event.classKey&&row.subclassId===choice.subclassId&&row.origin==='confirmed'&&
    (choice.newlyConfirmed?row.eventKey===event.key:row.eventKey!==event.key))){
  throw new Error('Invalid Artificer specialty choice');
 }
}

export function earlySubclassNotices(classes){
 return classes.flatMap(({key,classId,level,confirmed,subclassId})=>{
  const minimum=confirmedSubclassLevel(classId,subclassId);
  return confirmed===1&&minimum!==null&&Number.isSafeInteger(level)&&level<minimum
   ? [{classKey:key,code:'subclass-before-class-milestone'}]:[];
 });
}
