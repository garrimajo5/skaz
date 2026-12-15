import {classProgression,previewClassLevel,spellChoiceOptions} from './class-progression.mjs';
import {isReviewedBaseClassSpell,isReviewedCatalogEntry,reviewedBaseClassCantripIds} from './catalog.mjs';
import {classSpellcastingFacts,isThirdCastingSubclass} from './multiclass-spellcasting.mjs';
import {AppError} from './state.mjs';
import {readWizardBookSelections} from './multiclass-wizard-learning.mjs';
import {retiredLegacySpellIds} from './multiclass-legacy-evidence.mjs';
import {multiclassSpellSources} from './multiclass-spell-sources.mjs';

const supportedClasses=new Set(['artificer','bard','cleric','druid','fighter','ranger','rogue','sorcerer','warlock','wizard']);
const thirdCasterClasses=new Set(['fighter','rogue']);
const mageHand='srd51:2014:spell:mage-hand';
const thirdCasterCantripLevels=new Set([3,10]);
const spellListClass=classId=>thirdCasterClasses.has(classId)?'wizard':classId;
const learningKinds=new Set(['cantrips','known-spells']);
const replacementClasses=new Set(['bard','ranger','sorcerer','warlock']);
const spellReplacementKind='replace-known-spell';
const cantripReplacementKind='replace-cantrip';
const isReplacement=kind=>kind===spellReplacementKind||kind===cantripReplacementKind;
const isCantripChoice=kind=>kind==='cantrips'||kind===cantripReplacementKind;

// Tasha's Artificer table, p. 10. Level 0 represents a class not yet taken.
const artificerCantrips=level=>level===0?0:2+Number(level>=10)+Number(level>=14);
const validSourceKey=value=>typeof value==='string'&&value.trim().length>0&&value.length<=120;
const validId=value=>typeof value==='string'&&/^[a-z0-9][a-z0-9:._-]{2,119}$/u.test(value);
const record=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const fields=(value,keys)=>record(value)&&Object.keys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key));
const groupWarnings=new Set(['class-choice-unconfirmed','choice-count','required-cantrip-missing']);
const cardWarnings=new Set(['already-known','spell-card-unconfirmed','different-spell-kind','class-list-unconfirmed','above-own-class-circle']);
export const classLearnedSourceKey=eventKey=>'class-learned-v11-'+eventKey;

function ownLearningCircle(classId,level){
 const {pact,slots}=classSpellcastingFacts({classId,level});
 return pact?pact.circle:slots.findLastIndex(count=>count>0)+1;
}

export function reviewedThirdCasterSubclass(graph,classId,classKey,throughHeroLevel=Infinity){
 const origin=graph.subclasses?.find(row=>row.classKey===classKey&&
  row.origin==='confirmed'&&isThirdCastingSubclass(classId,row.subclassId));
 if(!origin)return null;
 const events=new Set((graph.events??[]).filter(step=>step.classKey===classKey&&step.heroAfter<=throughHeroLevel)
  .map(step=>step.key));
 const confirmed=events.has(origin.eventKey)||graph.eventReviews?.some(({eventKey,review})=>
  events.has(eventKey)&&review.nativeSubclassChoice?.subclassId===origin.subclassId);
 return confirmed?origin.subclassId:null;
}

export function usesThirdCasterCantripLearning(graph){
 const classes=new Set(graph.classes?.filter(row=>thirdCasterClasses.has(row.classId)).map(row=>row.key));
 const events=new Set(graph.events?.filter(event=>classes.has(event.classKey)).map(event=>event.key));
 return graph.eventReviews?.some(row=>events.has(row.eventKey)&&Boolean(row.review?.classLearning))??false;
}

export function classLearningRules(classId,{before,after},subclassId=null){
 if(!supportedClasses.has(classId)||!Number.isSafeInteger(before)||before<0||before>=20||after!==before+1)return [];
 if(thirdCasterClasses.has(classId)){
  if(!isThirdCastingSubclass(classId,subclassId)||!thirdCasterCantripLevels.has(after))return [];
  const requiresMageHand=classId==='rogue'&&after===3;
  return [{id:classId+':'+after+':cantrips',kind:'cantrips',count:after===10?1:requiresMageHand?3:2,
   required:true,maximumCircle:0,...(requiresMageHand?{requiredSpellId:mageHand}:{})}];
 }
 if(classId==='artificer'){
  const count=artificerCantrips(after)-artificerCantrips(before);
  return count?[{id:'artificer:'+after+':cantrips',kind:'cantrips',count,required:true,maximumCircle:0}]:[];
 }
 const step=classProgression(classId,after).progression;
 const circle=ownLearningCircle(classId,after);
 const choices=before>0?previewClassLevel({classId,fromLevel:before,toLevel:after,constitution:10}).choices:
  [['cantrips',step.cantrips],['known-spells',step.spellsKnown]].filter(([,count])=>count>0).map(([kind,count])=>
   ({id:classId+':1:'+kind,kind,count,required:true}));
 return choices.filter(choice=>learningKinds.has(choice.kind)).map(choice=>({
  ...choice,maximumCircle:choice.kind==='cantrips'?0:circle,
 }));
}

export function classReplacementRule(classId,{before,after}){
 if(!Number.isSafeInteger(before)||before<1||before>=20||after!==before+1)return null;
 if(classId==='artificer')return {id:classId+':'+after+':'+cantripReplacementKind,
  kind:cantripReplacementKind,count:1,required:false,maximumCircle:0};
 if(!replacementClasses.has(classId)||!classProgression(classId,before).progression.spellsKnown)return null;
 return {id:classId+':'+after+':'+spellReplacementKind,kind:spellReplacementKind,count:1,required:false,
  maximumCircle:ownLearningCircle(classId,after)};
}

function classSpellIds(snapshot,graph,classId,classKey){
 if(classKey===null)return new Set();
 const ids=new Set(graph.spells.filter(row=>row.classKey===classKey&&row.state==='known').map(row=>row.catalogId));
 const legacy=snapshot.advancement;
 if(legacy?.classId===classId){
  const forgotten=retiredLegacySpellIds(graph,classKey);
  for(const row of legacy.spells)if(!forgotten.has(row.catalogId))ids.add(row.catalogId);
  for(const id of legacy.pact?.spells??[])ids.add(id);
  for(const id of legacy.lore?.secrets?.spellIds??[])if(!forgotten.has(id))ids.add(id);
 }
 return ids;
}

/** Verified list and character ownership are independent: another class may already own the card. */
export function projectClassLearningOptions(snapshot,graph,plan,lookup){
 const {classId,classKey,classLevel,spellChoices}=plan;
 const own=classSpellIds(snapshot,graph,classId,classKey);
 const saved=new Map(snapshot.spellbook.map(row=>[row.catalogId,row.entry]));
 return spellChoices.learning.map(rule=>projectOptions(classId,classLevel.after,rule,own,saved,lookup));
}

function projectOptions(classId,levelAfter,rule,own,saved,lookup){
 const options=[];
 let missing=0;
 const list=classId==='artificer'
  ? reviewedBaseClassCantripIds(classId).map(spellId=>({spellId,level:0}))
  : spellChoiceOptions(spellListClass(classId),levelAfter,rule.kind);
 for(const {spellId,level} of list){
  if(own.has(spellId)&&spellId!==rule.requiredSpellId)continue;
  const source=saved.get(spellId)??lookup(spellId);
  if(source?.id!==spellId||source.kind!=='spell'||source.spell?.level!==level||!isReviewedCatalogEntry(source)){
   missing++;
   continue;
  }
  options.push({catalogId:spellId,level,name:{ru:source.name.ru,en:source.name.en},alreadyInCabinet:saved.has(spellId)});
 }
 return {...rule,scope:classId==='artificer'?'artificer-2014':'srd51',options,missing};
}

function replacementSources(snapshot,graph,classId,classKey,saved,kind){
 const cantrip=isCantripChoice(kind);
 const legacy=snapshot.advancement;
 const fixed=new Set(legacy?.classId===classId
  ? [...(legacy.pact?.spells??[]),...legacy.spells.filter(row=>row.choiceId.endsWith(':mystic-arcanum')).map(row=>row.catalogId)]
  : []);
 const byId=new Map();
 for(const source of multiclassSpellSources(snapshot,graph)){
  if(source.classKey!==classKey||source.state!=='known'||fixed.has(source.catalogId))continue;
  const card=saved.get(source.catalogId);
  if((cantrip?card?.spell?.level===0:card?.spell?.level>0)&&isReviewedCatalogEntry(card)){
   byId.set(source.catalogId,byId.has(source.catalogId)?null:source);
  }
 }
 return [...byId.values()].filter(Boolean);
}

export function projectClassReplacementOptions(snapshot,graph,plan,lookup){
 const {classId,classKey,classLevel,spellChoices}=plan;
 const own=classSpellIds(snapshot,graph,classId,classKey);
 const saved=new Map(snapshot.spellbook.map(row=>[row.catalogId,row.entry]));
 const fromOptions=replacementSources(snapshot,graph,classId,classKey,saved,spellChoices.replacement.kind).map(({catalogId,sourceKey})=>{
  const card=saved.get(catalogId);
  return {catalogId,sourceKey,level:card.spell.level,name:{ru:card.name.ru,en:card.name.en}};
 });
 return {...projectOptions(classId,classLevel.after,spellChoices.replacement,own,saved,lookup),fromOptions};
}

function readClassSpellSelections(value){
 const kinds=record(value)?Object.keys(value).sort():[];
 const ids=kinds.flatMap(kind=>Array.isArray(value[kind])?value[kind]:[]);
 if(!kinds.length||kinds.some(kind=>!learningKinds.has(kind)||!Array.isArray(value[kind])||value[kind].length>8)||
   new Set(ids).size!==ids.length||!ids.every(validId))throw new AppError(422,'Выбери разные известные заклинания и заговоры');
 return Object.fromEntries(kinds.map(kind=>[kind,[...value[kind]].sort()]));
}

function readClassSpellReplacement(value){
 if(!fields(value,['catalogId','sourceKey','newCatalogId'])||!validId(value.catalogId)||
   !validSourceKey(value.sourceKey)||!validId(value.newCatalogId)||value.newCatalogId===value.catalogId){
  throw new AppError(422,'Выбери другое заклинание и прежний подтверждённый источник');
 }
 return {catalogId:value.catalogId,sourceKey:value.sourceKey,newCatalogId:value.newCatalogId};
}

export function readLevelSpellSelections(value){
 const bookSelections=Object.hasOwn(value,'bookSelections')?readWizardBookSelections(value.bookSelections):null;
 const spellSelections=Object.hasOwn(value,'spellSelections')?readClassSpellSelections(value.spellSelections):null;
 const spellReplacement=Object.hasOwn(value,'spellReplacement')?readClassSpellReplacement(value.spellReplacement):null;
 const ids=[...(bookSelections??[]),...Object.values(spellSelections??{}).flat(),
  ...(spellReplacement?[spellReplacement.catalogId,spellReplacement.newCatalogId]:[])];
 if(new Set(ids).size!==ids.length)throw new AppError(422,'Выбери один способ изучения или замены для каждой карточки');
 return {...(bookSelections?{bookSelections}:{}),...(spellSelections?{spellSelections}:{}),
  ...(spellReplacement?{spellReplacement}:{})};
}

const replacementRuleForEvent=(classId,event)=>event.heroBefore<20
 ? classReplacementRule(classId,{before:event.classBefore,after:event.classAfter}):null;
const rulesForEvent=(classId,event,graph)=>event.heroBefore<20
 ? classLearningRules(classId,{before:event.classBefore,after:event.classAfter},
  reviewedThirdCasterSubclass(graph,classId,event.classKey,event.heroAfter)):[];

function studyWarnings(rule,ids){
 if(!rule)return ['class-choice-unconfirmed'];
 const warnings=[];
 if(rule.count!==ids.length)warnings.push('choice-count');
 if(rule.requiredSpellId&&!ids.includes(rule.requiredSpellId))warnings.push('required-cantrip-missing');
 return warnings;
}

function studyCardWarnings(classId,to,kind,catalogId,level,reviewed){
 if(!reviewed)return ['spell-card-unconfirmed'];
 const warnings=[];
 if((level===0)!==isCantripChoice(kind))warnings.push('different-spell-kind');
 if(!isReviewedBaseClassSpell(spellListClass(classId),catalogId))warnings.push('class-list-unconfirmed');
 if(!isCantripChoice(kind)&&level>ownLearningCircle(classId,to))warnings.push('above-own-class-circle');
 return warnings;
}

export function prepareClassLearning({current,graph,classId,event,selection={},replacement,lookup}){
 if(!supportedClasses.has(classId))throw new AppError(409,'Для этого класса используй ручной список заклинаний');
 const saved=new Map(current.spellbook.map(row=>[row.catalogId,row.entry]));
 const own=classSpellIds(current,graph,classId,event.classBefore>0?event.classKey:null);
 const rules=rulesForEvent(classId,event,graph);
 if(thirdCasterClasses.has(classId)&&(!rules.length||replacement||Object.hasOwn(selection,'known-spells'))){
  throw new AppError(409,'На этой ступени используй ручной список заклинаний архетипа');
 }
 const selected=Object.entries(selection);
 for(const rule of rules)if(!Object.hasOwn(selection,rule.kind))selected.push([rule.kind,[]]);
 let removeSource=null;
 if(replacement){
  const rule=replacementRuleForEvent(classId,event);
  removeSource=rule&&replacementSources(current,graph,classId,event.classKey,saved,rule.kind).find(row=>
   row.catalogId===replacement.catalogId&&row.sourceKey===replacement.sourceKey);
  if(!removeSource)throw new AppError(409,'Прежний источник заклинания изменился. Сверь замену в выбранном классе');
  rules.push(rule);
  selected.push([rule.kind,[replacement.newCatalogId]]);
 }
 const addCards=[],addSources=[];
 selected.sort(([a],[b])=>a<b?-1:a>b?1:0);
 const review=selected.map(([kind,ids])=>{
  const rule=rules.find(rule=>rule.kind===kind);
  const warnings=studyWarnings(rule,ids);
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
   const warnings=[...(own.has(catalogId)&&catalogId!==rule?.requiredSpellId?['already-known']:[]),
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
  return {kind,choices,warnings,...(isReplacement(kind)?
   {replaces:{catalogId:removeSource.catalogId,sourceKey:removeSource.sourceKey}}:{})};
 });
 return {review,addCards,addSources,removeSource:removeSource?.legacyLearned?null:removeSource};
}

export function validateClassLearningReview(review,event,newClass,sources,graph){
 if(!Array.isArray(review)||!review.length||review.length>learningKinds.size+1||
   !event||!supportedClasses.has(newClass?.classId)||newClass.confirmed!==1||
   newClass.key!==event.classKey||newClass.level<event.classAfter)throw new Error('Invalid class learning review');
 const rules=rulesForEvent(newClass.classId,event,graph);
 if(thirdCasterClasses.has(newClass.classId)&&(!rules.length||review.some(group=>group?.kind!=='cantrips'))){
  throw new Error('Cantrip learning requires an already reviewed casting archetype');
 }
 const seenKinds=new Set(),seenIds=new Set();
 for(const group of review){
  const replacing=isReplacement(group?.kind);
  const accepted=['kind','choices','warnings',...(replacing?['replaces']:[])];
  if(!fields(group,accepted)||!(replacing||learningKinds.has(group.kind))||seenKinds.has(group.kind)||
    !Array.isArray(group.choices)||group.choices.length>8||!Array.isArray(group.warnings)||group.warnings.length>2||
    group.warnings.some(warning=>!groupWarnings.has(warning)))throw new Error('Invalid class spell choices');
  const rule=replacing?replacementRuleForEvent(newClass.classId,event):rules.find(rule=>rule.kind===group.kind);
  if(replacing){
   const old=group.replaces;
   if(rule?.kind!==group.kind||!fields(old,['catalogId','sourceKey'])||!validId(old.catalogId)||!validSourceKey(old.sourceKey)||
     group.choices.length!==1||group.choices[0]?.catalogId===old.catalogId||seenIds.has(old.catalogId)||
     sources.some(source=>source.catalogId===old.catalogId&&source.sourceKey===old.sourceKey)){
    throw new Error('Invalid replaced spell origin');
   }
   seenIds.add(old.catalogId);
  }
  const expectedWarnings=studyWarnings(rule,group.choices.map(choice=>choice?.catalogId));
  if(group.warnings.length!==expectedWarnings.length||
    expectedWarnings.some((warning,index)=>warning!==group.warnings[index]))throw new Error('Invalid class spell choice warning');
  seenKinds.add(group.kind);
  for(const choice of group.choices){
   if(!fields(choice,['catalogId','sourceKey','level','reviewed','warnings'])||!validId(choice.catalogId)||
     typeof choice.sourceKey!=='string'||!choice.sourceKey.trim()||choice.sourceKey.length>120||
     seenIds.has(choice.catalogId)||!Number.isSafeInteger(choice.level)||choice.level<0||choice.level>9||
     typeof choice.reviewed!=='boolean'||!Array.isArray(choice.warnings)||
     new Set(choice.warnings).size!==choice.warnings.length||choice.warnings.some(warning=>!cardWarnings.has(warning))||
     sources.some(source=>source.catalogId===choice.catalogId&&source.sourceKey===choice.sourceKey&&
       source.classKey!==event.classKey))throw new Error('Invalid class spell origin');
   // Availability and ownership can change after the event. Spell kind and class circle come from the recorded step.
   const isStableWarning=warning=>warning!=='already-known'&&warning!=='class-list-unconfirmed';
   const computed=studyCardWarnings(newClass.classId,event.classAfter,group.kind,choice.catalogId,choice.level,choice.reviewed)
    .filter(isStableWarning);
   const historical=choice.warnings.filter(isStableWarning);
   if(computed.length!==historical.length||computed.some(warning=>!historical.includes(warning))){
    throw new Error('Invalid recorded spell warnings');
   }
   seenIds.add(choice.catalogId);
  }
 }
 if(rules.some(rule=>rule.required&&!seenKinds.has(rule.kind)))throw new Error('Missing class learning choice group');
}
