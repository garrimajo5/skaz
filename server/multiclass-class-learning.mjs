import {classProgression,previewClassLevel,spellChoiceOptions} from './class-progression.mjs';
import {isReviewedBaseClassSpell,isReviewedCatalogEntry} from './catalog.mjs';
import {classSpellcastingFacts} from './multiclass-spellcasting.mjs';
import {AppError} from './state.mjs';

const supportedClasses=new Set(['bard','cleric','druid','ranger','sorcerer','warlock','wizard']);
const learningKinds=new Set(['cantrips','known-spells']);
const validId=value=>typeof value==='string'&&/^[a-z0-9][a-z0-9:._-]{2,119}$/u.test(value);
const record=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const fields=(value,keys)=>record(value)&&Object.keys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key));
const groupWarnings=new Set(['class-choice-unconfirmed','choice-count']);
const cardWarnings=new Set(['already-known','spell-card-unconfirmed','different-spell-kind','class-list-unconfirmed','above-own-class-circle']);
export const classLearnedSourceKey=eventKey=>'class-learned-v11-'+eventKey;

function ownLearningCircle(classId,level){
 const {pact,slots}=classSpellcastingFacts({classId,level});
 return pact?pact.circle:slots.findLastIndex(count=>count>0)+1;
}

export function classLearningRules(classId,{before,after}){
 if(!supportedClasses.has(classId)||!Number.isSafeInteger(before)||before<0||before>=20||after!==before+1)return [];
 const step=classProgression(classId,after).progression;
 const circle=ownLearningCircle(classId,after);
 const choices=before>0?previewClassLevel({classId,fromLevel:before,toLevel:after,constitution:10}).choices:
  [['cantrips',step.cantrips],['known-spells',step.spellsKnown]].filter(([,count])=>count>0).map(([kind,count])=>
   ({id:classId+':1:'+kind,kind,count,required:true}));
 return choices.filter(choice=>learningKinds.has(choice.kind)).map(choice=>({
  ...choice,maximumCircle:choice.kind==='cantrips'?0:circle,
 }));
}

function classSpellIds(snapshot,graph,classId,classKey){
 if(classKey===null)return new Set();
 const ids=new Set(graph.spells.filter(row=>row.classKey===classKey&&row.state==='known').map(row=>row.catalogId));
 const legacy=snapshot.advancement;
 if(legacy?.classId===classId){
  for(const row of legacy.spells)ids.add(row.catalogId);
  for(const id of legacy.pact?.spells??[])ids.add(id);
  for(const id of legacy.lore?.secrets?.spellIds??[])ids.add(id);
 }
 return ids;
}

/** Verified list and character ownership are independent: another class may already own the card. */
export function projectClassLearningOptions(snapshot,graph,plan,lookup){
 const {classId,classKey,classLevel,spellChoices}=plan;
 const own=classSpellIds(snapshot,graph,classId,classKey);
 const saved=new Map(snapshot.spellbook.map(row=>[row.catalogId,row.entry]));
 return spellChoices.learning.map(rule=>{
  const options=[];
  let missing=0;
  for(const {spellId,level} of spellChoiceOptions(classId,classLevel.after,rule.kind)){
   if(own.has(spellId))continue;
   const source=saved.get(spellId)??lookup(spellId);
   if(source?.id!==spellId||source.kind!=='spell'||source.spell?.level!==level||!isReviewedCatalogEntry(source)){
    missing++;
    continue;
   }
   options.push({catalogId:spellId,level,name:{ru:source.name.ru,en:source.name.en},alreadyInCabinet:saved.has(spellId)});
  }
  return {...rule,scope:'srd51',options,missing};
 });
}

export function readClassSpellSelections(value){
 const kinds=record(value)?Object.keys(value).sort():[];
 const ids=kinds.flatMap(kind=>Array.isArray(value[kind])?value[kind]:[]);
 if(!kinds.length||kinds.some(kind=>!learningKinds.has(kind)||!Array.isArray(value[kind])||value[kind].length>8)||
   new Set(ids).size!==ids.length||!ids.every(validId))throw new AppError(422,'Выбери разные известные заклинания и заговоры');
 return Object.fromEntries(kinds.map(kind=>[kind,[...value[kind]].sort()]));
}

const rulesForEvent=(classId,event)=>event.heroBefore<20
 ? classLearningRules(classId,{before:event.classBefore,after:event.classAfter}):[];

function studyWarning(rule,count){
 return !rule?'class-choice-unconfirmed':rule.count!==count?'choice-count':null;
}

function studyCardWarnings(classId,to,kind,catalogId,level,reviewed){
 if(!reviewed)return ['spell-card-unconfirmed'];
 const warnings=[];
 if((level===0)!==(kind==='cantrips'))warnings.push('different-spell-kind');
 if(!isReviewedBaseClassSpell(classId,catalogId))warnings.push('class-list-unconfirmed');
 if(kind==='known-spells'&&level>ownLearningCircle(classId,to))warnings.push('above-own-class-circle');
 return warnings;
}

export function prepareClassLearning({current,graph,classId,event,selection,lookup}){
 if(!supportedClasses.has(classId))throw new AppError(409,'Для этого класса используй ручной список заклинаний');
 const saved=new Map(current.spellbook.map(row=>[row.catalogId,row.entry]));
 const own=classSpellIds(current,graph,classId,event.classBefore>0?event.classKey:null);
 const rules=rulesForEvent(classId,event);
 const addCards=[],addSources=[];
 const review=Object.entries(selection).map(([kind,ids])=>{
  const rule=rules.find(rule=>rule.kind===kind);
  const warning=studyWarning(rule,ids.length);
  const choices=ids.map(catalogId=>{
   const existing=graph.spells.find(row=>row.catalogId===catalogId&&row.classKey===event.classKey&&row.state==='known');
   const card=saved.get(catalogId)??lookup(catalogId);
   if(card?.id!==catalogId||card.kind!=='spell'||card.ruleset!=='5e-2014'||
     !Number.isSafeInteger(card.spell?.level)||card.spell.level<0||card.spell.level>9){
    throw new AppError(422,'Для изучения нужна карточка заклинания редакции 2014');
   }
   const reviewed=isReviewedCatalogEntry(card);
   if(!saved.has(catalogId)&&!reviewed)throw new AppError(404,'Проверенное заклинание не найдено');
   const level=card.spell.level;
   const warnings=[...(own.has(catalogId)?['already-known']:[]),
    ...studyCardWarnings(classId,event.classAfter,kind,catalogId,level,reviewed)];
   const sourceKey=existing?.sourceKey??classLearnedSourceKey(event.key);
   if(!existing){
    if(graph.spells.some(source=>source.catalogId===catalogId&&source.sourceKey===sourceKey)){
     throw new AppError(409,'Выбранный ключ уже связан с другим источником заклинания');
    }
    addSources.push({catalogId,sourceKey,classKey:event.classKey,state:'known'});
   }
   if(!saved.has(catalogId))addCards.push(card);
   return {catalogId,sourceKey,level,reviewed,warnings};
  });
  return {kind,choices,warnings:warning?[warning]:[]};
 });
 return {review,addCards,addSources};
}

export function validateClassLearningReview(review,event,newClass,sources){
 if(!Array.isArray(review)||!review.length||review.length>learningKinds.size||
   !event||!supportedClasses.has(newClass?.classId)||newClass.confirmed!==1||
   newClass.key!==event.classKey||newClass.level<event.classAfter)throw new Error('Invalid class learning review');
 const rules=rulesForEvent(newClass.classId,event);
 const seenKinds=new Set(),seenIds=new Set();
 for(const group of review){
  if(!fields(group,['kind','choices','warnings'])||!learningKinds.has(group.kind)||seenKinds.has(group.kind)||
    !Array.isArray(group.choices)||group.choices.length>8||!Array.isArray(group.warnings)||group.warnings.length>1||
    group.warnings.some(warning=>!groupWarnings.has(warning)))throw new Error('Invalid class spell choices');
  const rule=rules.find(rule=>rule.kind===group.kind);
  if((group.warnings[0]??null)!==studyWarning(rule,group.choices.length))throw new Error('Invalid class spell choice warning');
  seenKinds.add(group.kind);
  for(const choice of group.choices){
   if(!fields(choice,['catalogId','sourceKey','level','reviewed','warnings'])||!validId(choice.catalogId)||
     typeof choice.sourceKey!=='string'||!choice.sourceKey.trim()||choice.sourceKey.length>120||
     seenIds.has(choice.catalogId)||!Number.isSafeInteger(choice.level)||choice.level<0||choice.level>9||
     typeof choice.reviewed!=='boolean'||!Array.isArray(choice.warnings)||
     new Set(choice.warnings).size!==choice.warnings.length||choice.warnings.some(warning=>!cardWarnings.has(warning))||
     sources.some(source=>source.catalogId===choice.catalogId&&source.sourceKey===choice.sourceKey&&
       source.classKey!==event.classKey))throw new Error('Invalid class spell origin');
   const computed=studyCardWarnings(newClass.classId,event.classAfter,group.kind,choice.catalogId,choice.level,choice.reviewed);
   const historical=choice.warnings.filter(warning=>warning!=='already-known');
   if(computed.length!==historical.length||computed.some(warning=>!historical.includes(warning))){
    throw new Error('Invalid recorded spell warnings');
   }
   seenIds.add(choice.catalogId);
  }
 }
}
