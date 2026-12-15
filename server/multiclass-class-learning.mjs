import {classProgression,previewClassLevel,spellChoiceOptions} from './class-progression.mjs';
import {isReviewedCatalogEntry} from './catalog.mjs';
import {classSpellcastingFacts} from './multiclass-spellcasting.mjs';

const supportedClasses=new Set(['bard','cleric','druid','ranger','sorcerer','warlock','wizard']);
const learningKinds=new Set(['cantrips','known-spells']);

export function classLearningRules(classId,{before,after}){
 if(!supportedClasses.has(classId)||!Number.isSafeInteger(before)||before<0||before>=20||after!==before+1)return [];
 const step=classProgression(classId,after).progression;
 const {pact,slots}=classSpellcastingFacts({classId,level:after});
 const circle=pact?.circle??slots?.findLastIndex(count=>count>0)+1;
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
   if(source?.id!==spellId||source.kind!=='spell'||source.spell.level!==level||!isReviewedCatalogEntry(source)){
    missing++;
    continue;
   }
   options.push({catalogId:spellId,level,name:{ru:source.name.ru,en:source.name.en},alreadyInCabinet:saved.has(spellId)});
  }
  return {...rule,scope:'srd51',options,missing};
 });
}
