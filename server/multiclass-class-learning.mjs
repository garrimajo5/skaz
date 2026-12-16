import {classProgression,previewClassLevel,spellChoiceOptions} from './class-progression.mjs';
import {isReviewedBaseClassSpell,isReviewedCatalogEntry,reviewedBaseClassCantripIds,reviewedBaseClassSpellOptions} from './catalog.mjs';
import {classSpellcastingFacts,isOrdinaryClassSpellState,isThirdCastingSubclass} from './multiclass-spellcasting.mjs';
import {AppError} from './state.mjs';
import {readWizardBookSelections} from './multiclass-wizard-learning.mjs';
import {legacyClassRow,retiredLegacySpellIds} from './multiclass-legacy-evidence.mjs';
import {multiclassSpellSources} from './multiclass-spell-sources.mjs';
import {bardMagicalSecretOrigin} from './class-bard-lore.mjs';
import {currentBookInvocation} from './multiclass-pact-rituals.mjs';
import {currentArcanumChoices} from './multiclass-arcanum.mjs';
import {fiendSpellOptions} from './class-fiend.mjs';

const supportedClasses=new Set(['artificer','bard','cleric','druid','fighter','ranger','rogue','sorcerer','warlock','wizard']);
const thirdCasterSchools={
 fighter:['abjuration','evocation'],
 rogue:['enchantment','illusion'],
};
export const isThirdCaster=classId=>Object.hasOwn(thirdCasterSchools,classId);
const schoolNames=new Set(['abjuration','conjuration','divination','enchantment','evocation','illusion','necromancy','transmutation']);
const mageHand='srd51:2014:spell:mage-hand';
const thirdCasterCantripLevels=new Set([3,10]);
const thirdCasterRestrictedLevels=new Set([3,4,7,10,11,13,16,19]);
const thirdCasterUnrestrictedLevels=new Set([3,8,14,20]);
const spellListClass=classId=>isThirdCaster(classId)?'wizard':classId;
export const classListWarning='class-list-unconfirmed';
export function classLearningListWarning(classId,catalogId,{snapshot,graph,classKey}={}){
 if(isReviewedBaseClassSpell(spellListClass(classId),catalogId))return null;
 return snapshot&&confirmedFiendList(snapshot,graph,{classId,classKey}).some(option=>option.spellId===catalogId)
  ?null:classListWarning;
}
const unrestrictedKind='unrestricted-spells';
const learningKinds=new Set(['cantrips','known-spells',unrestrictedKind]);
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
const cardWarnings=new Set(['already-known','spell-card-unconfirmed','different-spell-kind',classListWarning,
 'above-own-class-circle','outside-archetype-schools','archetype-school-origin-unconfirmed']);
export const classLearnedSourceKey=eventKey=>'class-learned-v11-'+eventKey;

function ownLearningCircle(classId,level,subclassId){
 const rules=classSpellcastingFacts({classId,level,subclassId});
 return rules?.pact?.circle??((rules?.slots?.findLastIndex(count=>count>0)??-1)+1);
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

function thirdCasterLearningReviews(graph){
 const classes=new Set(graph.classes?.filter(row=>isThirdCaster(row.classId)).map(row=>row.key));
 const events=new Set(graph.events?.filter(event=>classes.has(event.classKey)).map(event=>event.key));
 return (graph.eventReviews??[]).filter(row=>events.has(row.eventKey)&&Array.isArray(row.review?.classLearning));
}
export const usesThirdCasterCantripLearning=graph=>thirdCasterLearningReviews(graph).length>0;
export const usesThirdCasterSpellLearning=graph=>thirdCasterLearningReviews(graph).some(
 row=>row.review.classLearning.some(group=>group?.kind!=='cantrips'));

// Read the original choice for this source. A spell from an allowed school can still occupy a free choice.
export function thirdCasterOriginScope(graph,classKey,throughHeroLevel,{catalogId,sourceKey}){
 const event=graph.events.find(step=>step.classKey===classKey&&step.heroAfter<=throughHeroLevel&&
  classLearnedSourceKey(step.key)===sourceKey);
 const review=event&&graph.eventReviews?.find(row=>row.eventKey===event.key)?.review;
 const group=review?.classLearning?.find(group=>group.choices.some(choice=>
  choice.catalogId===catalogId&&choice.sourceKey===sourceKey&&choice.level>0));
 if(group?.kind===spellReplacementKind)return group.schoolScope??'unconfirmed';
 if(group?.warnings.length===0&&group.kind===unrestrictedKind)return 'unrestricted';
 if(group?.kind==='known-spells')return 'restricted';
 return 'unconfirmed';
}

export function classLearningRules(classId,{before,after},subclassId=null){
 if(!supportedClasses.has(classId)||!Number.isSafeInteger(before)||before<0||before>=20||after!==before+1)return [];
 if(isThirdCaster(classId)){
  if(!isThirdCastingSubclass(classId,subclassId))return [];
  const requiresMageHand=classId==='rogue'&&after===3;
  const circle=ownLearningCircle(classId,after,subclassId);
  const choices=[];
  if(thirdCasterCantripLevels.has(after))choices.push({kind:'cantrips',count:after===10?1:requiresMageHand?3:2,
   maximumCircle:0,...(requiresMageHand?{requiredSpellId:mageHand}:{})});
  if(thirdCasterRestrictedLevels.has(after))choices.push({kind:'known-spells',count:after===3?2:1,maximumCircle:circle,
   allowedSchools:[...thirdCasterSchools[classId]]});
  if(thirdCasterUnrestrictedLevels.has(after))choices.push({kind:unrestrictedKind,count:1,maximumCircle:circle});
  return choices.map(choice=>({id:classId+':'+after+':'+choice.kind,required:true,...choice}));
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

// The only overlaps with the checked ordinary Ranger list are Primal Awareness (TCE p. 57)
// and Fey Reinforcements (TCE p. 59). A matching manual source needs separate provenance.
const feyReinforcementsSpell='legacy:2014:spell:summon-fey';
const rangerBonusOverlap=new Map([
 ['srd51:2014:spell:speak-with-animals',3],
 ['phb:2014:spell:beast-sense',5],
 ['srd51:2014:spell:speak-with-plants',9],
 ['srd51:2014:spell:locate-creature',13],
 ['srd51:2014:spell:commune-with-nature',17],
 [feyReinforcementsSpell,11],
]);

const knowledgeTotals=(count,limit,unconfirmed)=>({
 count,limit,overLimit:count>limit?count-limit:count+unconfirmed>limit?null:0,
});

const sourceIdentity=(catalogId,sourceKey)=>JSON.stringify([catalogId,sourceKey]);

function ordinaryStudySources(graph,classKey){
 const events=new Set(graph.events.filter(event=>event.classKey===classKey).map(event=>event.key));
 const known=new Set();
 for(const {eventKey,review} of graph.eventReviews??[]){
  if(!events.has(eventKey))continue;
  for(const group of review.classLearning??[]){
   if(!['cantrips','known-spells',spellReplacementKind].includes(group.kind))continue;
   for(const choice of group.choices){
    if(choice.reviewed&&(choice.level===0)===(group.kind==='cantrips')&&choice.sourceKey===classLearnedSourceKey(eventKey)&&
      !choice.warnings.includes('already-known')){
     known.add(sourceIdentity(choice.catalogId,choice.sourceKey));
    }
   }
  }
 }
 return known;
}

function projectClassStudyKnowledge(row,spellSources,graph,legacy,spellbook){
 const {key:classKey,classId,level}=row;
 const bard=classId==='bard',warlock=classId==='warlock';
 const fixedWarlockGrants=new Set(warlock?[
  ...(legacy?.pact?.spells??[]),
  ...currentArcanumChoices(legacy,row).map(entry=>entry.catalogId),
  ...(currentBookInvocation(legacy,row)?.rituals??[]),
 ]:[]);
 const learned=ordinaryStudySources(graph,classKey);
 const retired=legacy?retiredLegacySpellIds(graph,classKey):new Set();
 const recorded=new Set((legacy?.spells??[]).filter(row=>!retired.has(row.catalogId)&&
  [':known-spells',':cantrips'].some(suffix=>row.choiceId.endsWith(suffix))).map(row=>row.catalogId));
 const cards=new Map(),explicit=new Set();
 for(const {catalogId,sourceKey,spellLevel,classKey:owner,state} of spellSources){
  if(owner!==classKey||!isOrdinaryClassSpellState(state))continue;
  cards.set(catalogId,spellLevel);
  if(learned.has(sourceIdentity(catalogId,sourceKey)))explicit.add(catalogId);
 }
 for(const {catalogId} of spellbook){
  if(!cards.has(catalogId)&&(recorded.has(catalogId)||
    !retired.has(catalogId)&&bardMagicalSecretOrigin(legacy,catalogId)?.secret.countsAgainstKnown)){
   cards.set(catalogId,null);
  }
 }

 // A manual record may be an extra spell from a subclass whose grants are unconfirmed.
 const possibleSubclassGrant=bard
  ?level>=6&&(!legacy?.subclass||legacy.subclass.id==='bard-lore'&&!legacy.lore?.secrets)
  :classId==='sorcerer'&&legacy?.subclass?.id!=='sorcerer-draconic';
 let spells=0,cantrips=0,unconfirmed=0,pendingSpells=0,pendingCantrips=0;
 for(const [catalogId,circle] of cards){
  const secret=retired.has(catalogId)?null:bardMagicalSecretOrigin(legacy,catalogId)?.secret;
  if(secret?.countsAgainstKnown===false)continue;
  const ordinary=explicit.has(catalogId)||recorded.has(catalogId);
  if(!ordinary&&circle!=null&&fixedWarlockGrants.has(catalogId))continue;
  const couldBeSecret=bard&&circle===0&&level>=10&&!ordinary;
  // From second level a manual spell may describe an invocation. A cantrip may come from an unknown pact.
  const possiblePactGrant=warlock&&(circle===0?level>=3&&!legacy?.pact:level>=2);
  const listProven=isReviewedBaseClassSpell(classId,catalogId);
  if(circle==null||!secret&&!ordinary&&(!listProven||possibleSubclassGrant||possiblePactGrant||couldBeSecret)){
   unconfirmed++;
   if(circle!==0||couldBeSecret)pendingSpells++;
   if(!secret&&(circle===0||circle==null))pendingCantrips++;
  }else if(secret||circle>0){
   spells++;
  }else{
   cantrips++;
  }
 }
 const progression=classProgression(classId,level).progression;
 return {classKey,spells:knowledgeTotals(spells,progression.spellsKnown,pendingSpells),
  cantrips:knowledgeTotals(cantrips,progression.cantrips,pendingCantrips),unconfirmed};
}

export function projectSpellKnowledge(classes,spellSources,graph,{advancement:legacy,spellbook}){
 const knowledge=projectArchetypeKnowledge(classes,spellSources);
 const legacyKey=legacyClassRow(legacy,graph)?.key;
 for(const row of classes){
  const {key:classKey,classId,level,confirmed}=row;
  if(confirmed!==1||!Number.isSafeInteger(level)||level<1||level>20)continue;
  const linkedLegacy=legacyKey===classKey;
  if(classId==='bard'||classId==='sorcerer'||classId==='warlock'){
   knowledge.push(projectClassStudyKnowledge(row,spellSources,graph,linkedLegacy?legacy:null,spellbook));
   continue;
  }
  if(classId!=='ranger')continue;

  const learned=ordinaryStudySources(graph,classKey);
  // A manual row can hide the equivalent projected source. The original study receipt still applies.
  const retired=linkedLegacy?retiredLegacySpellIds(graph,classKey):new Set();
  const legacyKnown=new Set(linkedLegacy?legacy.spells.filter(row=>
   row.choiceId.endsWith(':known-spells')&&!retired.has(row.catalogId)).map(row=>row.catalogId):[]);
  const hasLegacyHunter=linkedLegacy&&legacy.subclass?.id==='ranger-hunter';
  const known=new Set(),pending=new Set();
  for(const source of spellSources){
   const {catalogId,sourceKey,spellLevel}=source;
   if(source.classKey!==classKey||!isOrdinaryClassSpellState(source.state)||spellLevel===0||
     source.nativeSubclassPrepared||source.legacySubclassPrepared||source.legacySubclassStepPrepared)continue;

   const ordinarySource=source.legacyLearned?.kind==='known-spells'||legacyKnown.has(catalogId)||
    learned.has(sourceIdentity(catalogId,sourceKey));
   const possibleBonus=(rangerBonusOverlap.get(catalogId)??Infinity)<=level&&
    !(hasLegacyHunter&&catalogId===feyReinforcementsSpell);
   if(spellLevel==null||!ordinarySource&&(!isReviewedBaseClassSpell(classId,catalogId)||possibleBonus))pending.add(catalogId);
   else known.add(catalogId);
  }
  // A local edit can hide a retained ledger source. Keep its saved card visible as unconfirmed.
  for(const {catalogId} of spellbook){
   if(legacyKnown.has(catalogId))pending.add(catalogId);
  }
  for(const id of known)pending.delete(id);
  const limit=classProgression(classId,level).progression.spellsKnown;
  knowledge.push({classKey,spells:knowledgeTotals(known.size,limit,pending.size),cantrips:null,unconfirmed:pending.size});
 }
 return knowledge;
}

/** Counts per class, with an explicit lower bound if a saved card has an unverified circle. */
export function projectArchetypeKnowledge(classes,spellSources){
 return classes.flatMap(({key:classKey,classId,subclassId,level,confirmed})=>{
  if(confirmed!==1||!isThirdCastingSubclass(classId,subclassId)||
     !Number.isSafeInteger(level)||level<3||level>20)return [];

  let spellLimit=0,cantripLimit=0;
  for(let after=3;after<=level;after++){
   for(const rule of classLearningRules(classId,{before:after-1,after},subclassId)){
    if(rule.kind==='cantrips')cantripLimit+=rule.count;
    else spellLimit+=rule.count;
   }
  }

  const spells=new Set(),cantrips=new Set(),unconfirmed=new Set();
  for(const row of spellSources){
   if(row.classKey!==classKey||!isOrdinaryClassSpellState(row.state))continue;
   if(row.spellLevel==null)unconfirmed.add(row.catalogId);
   else (row.spellLevel===0?cantrips:spells).add(row.catalogId);
  }
  return [{
   classKey,spells:knowledgeTotals(spells.size,spellLimit,unconfirmed.size),
   cantrips:knowledgeTotals(cantrips.size,cantripLimit,unconfirmed.size),
   unconfirmed:unconfirmed.size,
  }];
 });
}

export function classReplacementRule(classId,{before,after},subclassId=null){
 if(!Number.isSafeInteger(before)||before<1||before>=20||after!==before+1)return null;
 if(isThirdCastingSubclass(classId,subclassId)&&before>=3)return {
  id:classId+':'+after+':'+spellReplacementKind,kind:spellReplacementKind,count:1,required:false,
  maximumCircle:ownLearningCircle(classId,after,subclassId),allowedSchools:[...thirdCasterSchools[classId]],
 };
 if(classId==='artificer')return {id:classId+':'+after+':'+cantripReplacementKind,
  kind:cantripReplacementKind,count:1,required:false,maximumCircle:0};
 if(!replacementClasses.has(classId)||!classProgression(classId,before).progression.spellsKnown)return null;
 return {id:classId+':'+after+':'+spellReplacementKind,kind:spellReplacementKind,count:1,required:false,
  maximumCircle:ownLearningCircle(classId,after)};
}

function isActiveLearningSource(row,classId,classKey){
 return row.classKey===classKey&&(isThirdCaster(classId)?isOrdinaryClassSpellState(row.state):row.state==='known');
}

function classSpellIds(snapshot,graph,classId,classKey){
 if(classKey===null)return new Set();
 const ids=new Set(graph.spells.filter(row=>isActiveLearningSource(row,classId,classKey)).map(row=>row.catalogId));
 const legacy=snapshot.advancement;
 if(legacy?.classId===classId){
  const forgotten=retiredLegacySpellIds(graph,classKey);
  for(const row of legacy.spells)if(!forgotten.has(row.catalogId))ids.add(row.catalogId);
  for(const id of legacy.pact?.spells??[])ids.add(id);
  for(const id of legacy.lore?.secrets?.spellIds??[])if(!forgotten.has(id))ids.add(id);
 }
 return ids;
}

let fiendList;
function confirmedFiendList(snapshot,graph,{classId,classKey}){
 const legacy=snapshot.advancement;
 if(classId!=='warlock'||!classKey||legacy?.subclass?.id!=='warlock-fiend'||
   legacyClassRow(legacy,graph)?.key!==classKey)return [];
 // List membership is independent of the currently available Pact Magic circle.
 return fiendList??=fiendSpellOptions(20,'known-spells').filter(option=>option.expandedSource);
}

/** Verified list and character ownership are independent: another class may already own the card. */
export function projectClassLearningOptions(snapshot,graph,plan,lookup,catalog){
 const {classId,classKey,classLevel,spellChoices}=plan;
 const own=classSpellIds(snapshot,graph,classId,classKey);
 const saved=new Map(snapshot.spellbook.map(row=>[row.catalogId,row.entry]));
 const fiendOptions=confirmedFiendList(snapshot,graph,{classId,classKey});
 return spellChoices.learning.map(rule=>projectOptions(classId,classLevel.after,rule,own,saved,lookup,catalog,fiendOptions));
}

function projectOptions(classId,levelAfter,rule,own,saved,lookup,{expandedArchetypeCatalog,expandedBaseClassCatalog}={},fiendOptions=[]){
 const options=[];
 let missing=0;
 const archetype=isThirdCaster(classId);
 const cantrip=isCantripChoice(rule.kind);
 const expanded=archetype?expandedArchetypeCatalog:classId!=='artificer'&&expandedBaseClassCatalog;
 const list=expanded
  ? reviewedBaseClassSpellOptions(spellListClass(classId))
  : classId==='artificer'
   ? reviewedBaseClassCantripIds(classId).map(spellId=>({spellId,level:0}))
   : spellChoiceOptions(spellListClass(classId),levelAfter,rule.kind===unrestrictedKind?'known-spells':rule.kind);
 const restrictSchool=archetype&&rule.kind==='known-spells';
 const available=new Map(list.map(row=>[row.spellId,row]));
 if(!cantrip)for(const option of fiendOptions){
  if(!available.has(option.spellId))available.set(option.spellId,option);
 }
 for(const {spellId,level,school,expandedSource} of available.values()){
  if((level===0)!==cantrip||level>rule.maximumCircle||own.has(spellId)&&spellId!==rule.requiredSpellId||
    restrictSchool&&expanded&&archetypeSchoolWarning(classId,school,'restricted'))continue;
  const source=saved.get(spellId)??lookup(spellId);
  if(source?.id!==spellId||source.kind!=='spell'||source.spell?.level!==level||
    expanded&&!expandedSource&&source.spell.school!==school||!isReviewedCatalogEntry(source)){
   missing++;
   continue;
  }
  if(restrictSchool&&!expanded&&archetypeSchoolWarning(classId,source.spell.school,'restricted'))continue;
  options.push({catalogId:spellId,level,name:{ru:source.name.ru,en:source.name.en},alreadyInCabinet:saved.has(spellId),
   ...(archetype&&!cantrip?{school:source.spell.school}:{})});
 }
 const scope=expanded?(archetype?'wizard-2014':'class-2014'):classId==='artificer'?'artificer-2014':'srd51';
 return {...rule,scope,options,missing};
}

function replacementSources(snapshot,graph,classId,classKey,saved,kind){
 const cantrip=isCantripChoice(kind);
 const legacy=snapshot.advancement;
 const fixed=new Set(legacy?.classId===classId
  ? [...(legacy.pact?.spells??[]),...legacy.spells.filter(row=>row.choiceId.endsWith(':mystic-arcanum')).map(row=>row.catalogId)]
  : []);
 const byId=new Map();
 for(const source of multiclassSpellSources(snapshot,graph)){
  if(!isActiveLearningSource(source,classId,classKey)||fixed.has(source.catalogId))continue;
  const card=saved.get(source.catalogId);
  if((cantrip?card?.spell?.level===0:card?.spell?.level>0)&&isReviewedCatalogEntry(card)){
   byId.set(source.catalogId,byId.has(source.catalogId)?null:source);
  }
 }
 return [...byId.values()].filter(Boolean);
}

export function projectClassReplacementOptions(snapshot,graph,plan,lookup,catalog){
 const {classId,classKey,classLevel,spellChoices}=plan;
 const own=classSpellIds(snapshot,graph,classId,classKey);
 const saved=new Map(snapshot.spellbook.map(row=>[row.catalogId,row.entry]));
 const fromOptions=replacementSources(snapshot,graph,classId,classKey,saved,spellChoices.replacement.kind).map(({catalogId,sourceKey})=>{
  const card=saved.get(catalogId);
  return {catalogId,sourceKey,level:card.spell.level,name:{ru:card.name.ru,en:card.name.en},
   ...(isThirdCaster(classId)?{schoolScope:thirdCasterOriginScope(graph,classKey,snapshot.characterSheet.level,{catalogId,sourceKey})}:{})};
 });
 const fiendOptions=confirmedFiendList(snapshot,graph,{classId,classKey});
 return {...projectOptions(classId,classLevel.after,spellChoices.replacement,own,saved,lookup,catalog,fiendOptions),fromOptions};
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

function rulesForEvent(classId,event,subclassId,withSchoolLearning){
 if(event.heroBefore>=20)return [];
 const rules=classLearningRules(classId,{before:event.classBefore,after:event.classAfter},subclassId);
 return isThirdCaster(classId)&&!withSchoolLearning?rules.filter(rule=>rule.kind==='cantrips'):rules;
}
const replacementRuleForEvent=(classId,event,subclassId)=>event.heroBefore<20
 ? classReplacementRule(classId,{before:event.classBefore,after:event.classAfter},subclassId):null;

function studyWarnings(rule,ids){
 if(!rule)return ['class-choice-unconfirmed'];
 const warnings=[];
 if(rule.count!==ids.length)warnings.push('choice-count');
 if(rule.requiredSpellId&&!ids.includes(rule.requiredSpellId))warnings.push('required-cantrip-missing');
 return warnings;
}

export function archetypeSchoolWarning(classId,school,origin){
 if(!isThirdCaster(classId)||!schoolNames.has(school)||origin==='unrestricted'||
   thirdCasterSchools[classId].includes(school))return null;
 return origin==='unconfirmed'?'archetype-school-origin-unconfirmed':'outside-archetype-schools';
}

function studyCardWarnings(classId,to,kind,{catalogId,level,reviewed,school},subclassId,schoolScope,listContext){
 if(!reviewed)return ['spell-card-unconfirmed'];
 const warnings=[];
 if((level===0)!==isCantripChoice(kind))warnings.push('different-spell-kind');
 const listWarning=classLearningListWarning(classId,catalogId,listContext);
 if(listWarning)warnings.push(listWarning);
 if(!isCantripChoice(kind)&&level>ownLearningCircle(classId,to,subclassId))warnings.push('above-own-class-circle');
 if(level>0&&!isCantripChoice(kind)&&kind!==unrestrictedKind){
  const warning=archetypeSchoolWarning(classId,school,schoolScope??'restricted');
  if(warning)warnings.push(warning);
 }
 return warnings;
}

export function prepareClassLearning({current,graph,classId,event,selection={},replacement,lookup}){
 if(!supportedClasses.has(classId))throw new AppError(409,'Для этого класса используй ручной список заклинаний');
 const saved=new Map(current.spellbook.map(row=>[row.catalogId,row.entry]));
 const own=classSpellIds(current,graph,classId,event.classBefore>0?event.classKey:null);
 const thirdCaster=isThirdCaster(classId);
 const subclassId=reviewedThirdCasterSubclass(graph,classId,event.classKey,event.heroAfter);
 // The v22 cantrip-only command remains valid. The leveled spell groups are recorded when requested.
 const withSchoolLearning=Object.hasOwn(selection,'known-spells')||Object.hasOwn(selection,unrestrictedKind);
 const rules=rulesForEvent(classId,event,subclassId,withSchoolLearning);
 const listContext={snapshot:current,graph,classKey:event.classKey};
 if(!thirdCaster&&Object.hasOwn(selection,unrestrictedKind)){
  throw new AppError(422,'Выбор без ограничения школы относится к этим архетипам');
 }
 if(thirdCaster&&(!subclassId||event.classAfter<3||(!rules.length&&!withSchoolLearning&&!replacement))){
  throw new AppError(409,'На этой ступени используй ручной список заклинаний архетипа');
 }
 const selected=Object.entries(selection);
 for(const rule of rules)if(!Object.hasOwn(selection,rule.kind))selected.push([rule.kind,[]]);
 let removeSource=null;
 if(replacement){
  const rule=replacementRuleForEvent(classId,event,subclassId);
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
  const schoolScope=thirdCaster&&isReplacement(kind)
   ?thirdCasterOriginScope(graph,event.classKey,event.heroBefore,removeSource):null;
  const choices=ids.map(catalogId=>{
   const sources=graph.spells.filter(row=>row.catalogId===catalogId&&isActiveLearningSource(row,classId,event.classKey));
   const existing=sources.find(row=>row.state==='known')??sources[0];
   const card=saved.get(catalogId)??lookup(catalogId);
   if(card?.id!==catalogId||card.kind!=='spell'||card.ruleset!=='5e-2014'||
     !Number.isSafeInteger(card.spell?.level)||card.spell.level<0||card.spell.level>9){
    throw new AppError(422,'Для изучения нужна карточка заклинания редакции 2014');
   }
   const reviewed=isReviewedCatalogEntry(card);
   if(!saved.has(catalogId)&&!reviewed)throw new AppError(404,'Проверенное заклинание не найдено');
   const level=card.spell.level;
   const school=reviewed?card.spell.school:null;
   const facts={catalogId,level,reviewed,...(thirdCaster&&!isCantripChoice(kind)?{school}:{})};
   const warnings=[...(own.has(catalogId)&&catalogId!==rule?.requiredSpellId?['already-known']:[]),
    ...studyCardWarnings(classId,event.classAfter,kind,facts,subclassId,schoolScope,listContext)];
   const sourceKey=existing?.sourceKey??classLearnedSourceKey(event.key);
   if(!existing){
    if(graph.spells.some(source=>source.catalogId===catalogId&&source.sourceKey===sourceKey)){
     throw new AppError(409,'Выбранный ключ уже связан с другим источником заклинания');
    }
    addSources.push({catalogId,sourceKey,classKey:event.classKey,state:'known'});
   }
   if(!saved.has(catalogId))addCards.push(card);
   return {...facts,sourceKey,warnings};
  });
  return {kind,choices,warnings,...(isReplacement(kind)?
   {replaces:{catalogId:removeSource.catalogId,sourceKey:removeSource.sourceKey}}:{}),
   ...(schoolScope?{schoolScope}:{})};
 });
 return {review,addCards,addSources,removeSource:removeSource?.legacyLearned?null:removeSource};
}

export function validateClassLearningReview(review,event,newClass,sources,graph){
 if(!Array.isArray(review)||!review.length||review.length>learningKinds.size+1||
   !event||!supportedClasses.has(newClass?.classId)||newClass.confirmed!==1||
   newClass.key!==event.classKey||newClass.level<event.classAfter)throw new Error('Invalid class learning review');
 const classId=newClass.classId,thirdCaster=isThirdCaster(classId);
 const subclassId=reviewedThirdCasterSubclass(graph,classId,event.classKey,event.heroAfter);
 const withSchoolLearning=review.some(group=>group?.kind==='known-spells'||group?.kind===unrestrictedKind);
 const rules=rulesForEvent(classId,event,subclassId,withSchoolLearning);
 if(thirdCaster&&(!subclassId||event.classAfter<3||
   (!rules.length&&!withSchoolLearning&&!review.some(group=>isReplacement(group?.kind))))){
  throw new Error('Spell learning requires an already reviewed casting archetype');
 }
 if(!thirdCaster&&review.some(group=>group?.kind===unrestrictedKind))throw new Error('Unexpected unrestricted choice');
 const seenKinds=new Set(),seenIds=new Set();
 for(const group of review){
  const replacing=isReplacement(group?.kind);
  const withSchool=thirdCaster&&!isCantripChoice(group?.kind);
  const accepted=['kind','choices','warnings',...(replacing?['replaces']:[]),...(thirdCaster&&replacing?['schoolScope']:[])];
  if(!fields(group,accepted)||!(replacing||learningKinds.has(group.kind))||seenKinds.has(group.kind)||
    !Array.isArray(group.choices)||group.choices.length>8||!Array.isArray(group.warnings)||group.warnings.length>2||
    group.warnings.some(warning=>!groupWarnings.has(warning)))throw new Error('Invalid class spell choices');
  const rule=replacing?replacementRuleForEvent(classId,event,subclassId):rules.find(rule=>rule.kind===group.kind);
  if(replacing){
   const old=group.replaces;
   if(rule?.kind!==group.kind||!fields(old,['catalogId','sourceKey'])||!validId(old.catalogId)||!validSourceKey(old.sourceKey)||
     group.choices.length!==1||group.choices[0]?.catalogId===old.catalogId||seenIds.has(old.catalogId)||
     sources.some(source=>source.catalogId===old.catalogId&&source.sourceKey===old.sourceKey)){
    throw new Error('Invalid replaced spell origin');
   }
   if(thirdCaster&&group.schoolScope!==thirdCasterOriginScope(graph,event.classKey,event.heroBefore,old)){
    throw new Error('Invalid origin of the replacement school choice');
   }
   seenIds.add(old.catalogId);
  }
  const expectedWarnings=studyWarnings(rule,group.choices.map(choice=>choice?.catalogId));
  if(group.warnings.length!==expectedWarnings.length||
    expectedWarnings.some((warning,index)=>warning!==group.warnings[index]))throw new Error('Invalid class spell choice warning');
  seenKinds.add(group.kind);
  for(const choice of group.choices){
   if(!fields(choice,['catalogId','sourceKey','level','reviewed','warnings',...(withSchool?['school']:[])])||
     withSchool&&(choice.reviewed?!schoolNames.has(choice.school):choice.school!==null)||!validId(choice.catalogId)||
     typeof choice.sourceKey!=='string'||!choice.sourceKey.trim()||choice.sourceKey.length>120||
     seenIds.has(choice.catalogId)||!Number.isSafeInteger(choice.level)||choice.level<0||choice.level>9||
     typeof choice.reviewed!=='boolean'||!Array.isArray(choice.warnings)||
     new Set(choice.warnings).size!==choice.warnings.length||choice.warnings.some(warning=>!cardWarnings.has(warning))||
     sources.some(source=>source.catalogId===choice.catalogId&&source.sourceKey===choice.sourceKey&&
       source.classKey!==event.classKey))throw new Error('Invalid class spell origin');
   // Availability and ownership can change after the event. Spell kind and class circle come from the recorded step.
   const isStableWarning=warning=>warning!=='already-known'&&warning!==classListWarning;
   const computed=studyCardWarnings(classId,event.classAfter,group.kind,choice,subclassId,group.schoolScope)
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
