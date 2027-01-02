import { AppError } from './state.mjs';
import { isReviewedCatalogEntry, reviewedBaseClassSpellOptions } from './catalog.mjs';
import { expandedWizardBookScope } from './multiclass-wizard-learning.mjs';
import { recognizedSheetClass, spellChoiceOptions } from './class-progression.mjs';
import { multiclassFeatOptions } from './class-feats.mjs';
import { previewMulticlassAdvancement } from './multiclass-plan.mjs';
import { classSpellcastingFacts, isThirdCastingSubclass } from './multiclass-spellcasting.mjs';
import {chooseArtificerSpecialty,confirmedSubclassLevel,earlySubclassNotices,isArtificerSpecialtyId} from './multiclass-subclasses.mjs';
import {chooseNativeSubclass,isNativeSubclassId,manualSubclassSpellWarning,planNativeSubclassSpells,projectNativeSubclassProficiencies} from './multiclass-native-subclass.mjs';
import {planNativeLandCantrip,projectNativeLandChoice,readNativeLandChoice,verifiedCircle} from './multiclass-native-land.mjs';
import {applyDraconicResilience} from './class-draconic.mjs';
import {planSpecialtyPreparation,projectSpecialtyReconciliation} from './class-artificer-specialty-spells.mjs';
import { activeInvocationOrigins } from './class-invocations.mjs';
import { archetypeSchoolWarning,projectSpellKnowledge,projectClassLearningOptions,projectClassReplacementOptions,reviewedThirdCasterSubclass } from './multiclass-class-learning.mjs';
import { projectPactRitualGrants } from './multiclass-pact-rituals.mjs';
import { projectArcanumGrants } from './multiclass-arcanum.mjs';
import { firstReviewedEntry } from './multiclass-legacy-evidence.mjs';
import { multiclassSpellSources } from './multiclass-spell-sources.mjs';
import { planLegacySubclassStep,projectLegacySubclassReconciliation } from './multiclass-subclass-progression.mjs';
import { boundChannelDivinity,previewAttackAction2014,previewChannelDivinityClasses,previewUnarmoredDefenseSource } from './multiclass-combat-rules.mjs';

export function projectMulticlassPreview(snapshot,{characterId,expectedRevision,selection},loadGraph,{hpMethod,hpRoll,abilityIncreases,lookupSpell,lookupFeat,
 expandedArchetypeCatalog=false,expandedWizardBookCatalog=false,expandedBaseClassCatalog=false}={}) {
 if(snapshot.context.characterId!==characterId||snapshot.revision!==expectedRevision){
  throw new AppError(409,'Герой или ревизия изменились');
 }
 if(selection.kind==='manual')return {characterId,revision:snapshot.revision,plan:{mode:'manual',reason:'player-selected-manual'}};
 const graph=loadGraph(snapshot.context.characterId);
 if(!graph?.classes.length)return {characterId:snapshot.context.characterId,revision:snapshot.revision,plan:{mode:'manual',reason:'class-levels-unconfirmed'}};
 const levels=new Map(snapshot.spellbook
  .filter(row=>row.entry?.id===row.catalogId&&row.entry.kind==='spell'&&row.entry.ruleset==='5e-2014'&&
   Number.isSafeInteger(row.entry.spell?.level)&&row.entry.spell.level>=0&&row.entry.spell.level<=9&&isReviewedCatalogEntry(row.entry))
  .map(row=>[row.catalogId,row.entry.spell.level]));
 const spellSources=multiclassSpellSources(snapshot,graph).map(row=>({...row,spellLevel:levels.get(row.catalogId)??null}));
 const classes=confirmedClassRows(snapshot,graph);
 const selected=selection.kind==='raise'?classes.find(row=>row.key===selection.classKey&&row.confirmed===1):null;
 const entering=selection.kind==='enter'?{key:'preview-entry-'+selection.classId,classId:selection.classId,level:1,confirmed:1}:null;
 const next=entering??(Number.isSafeInteger(selected?.level)?{...selected,level:selected.level+1}:null);
 const requested=selection.subclassId;
 if(requested!==undefined&&!isArtificerSpecialtyId(requested)&&!isNativeSubclassId(requested)){
  throw new AppError(422,'Выбери поддержанный подкласс 2014');
 }
 const chosen=chooseArtificerSpecialty(graph,selected,isArtificerSpecialtyId(requested)?requested:undefined);
 const native=chooseNativeSubclass(snapshot,graph,next,isNativeSubclassId(requested)?requested:undefined);
 if(next&&(native||chosen))next.subclassId=(native??chosen).plan.selectedId;
 const baselineLearningId=baselineArchetypeLearningId(graph,selected,native?.plan);
 const nextClasses=entering?[...classes,next]:next?classes.map(row=>row===selected?next:row):classes;
 const eventKey=Symbol('multiclass-preview');
 const origin=chosen?.origin??(native?.origin?{...native.origin,eventKey}:null);
 if(next&&(origin||native?.choice))next.reviewedSubclass=true;
 const subclasses=origin?[...(graph.subclasses??[]),origin]:graph.subclasses;
 const nextGraph={...graph,classes:nextClasses,subclasses};
 const heroAfter=(snapshot.characterSheet?.level??0)+1;
 const specialty=selected&&planSpecialtyPreparation(snapshot,graph,nextGraph,heroAfter,lookupSpell);
 const event=next?{key:eventKey,classKey:next.key,classBefore:next.level-1,classAfter:next.level,heroAfter}:null;
 const land=readNativeLandChoice(selection);
 const hasLandChoice=Object.keys(land).length>0;
 const landStep=projectNativeLandChoice(graph,event,event&&verifiedCircle(nextGraph,event)?native?.plan.selectedId:null,land);
 const legacyStep=selected&&planLegacySubclassStep(snapshot,nextGraph,event,lookupSpell);
 const nativeSpells=next&&planNativeSubclassSpells(snapshot,nextGraph,event,lookupSpell,landStep?.choice);
 const nativeCantrip=next&&planNativeLandCantrip(snapshot,nextGraph,event,landStep?.choice,lookupSpell);
 const granted=[specialty,legacyStep,nativeSpells,nativeCantrip].filter(Boolean);
 const nextSpellSources=[...spellSources,...granted.flatMap(({review,addSources})=>{
  const levelsGranted=new Map(review.grants.map(({catalogId,level})=>[catalogId,level]));
  return addSources.map(row=>({...row,spellLevel:levelsGranted.get(row.catalogId)}));
 })];
 const plan=previewMulticlassAdvancement({
  classes,characterLevel:snapshot.characterSheet?.level??null,
  baseAbilityScores:snapshot.characterStats?.abilities,selection,spellSources,nextSpellSources,hpMethod,hpRoll,abilityIncreases,
  entryClassKey:entering?.key??null,nextSubclassId:next?.subclassId,reviewedNextSubclass:next?.reviewedSubclass||baselineLearningId!==null,
 });
 if(chosen&&(plan.mode==='review'||plan.reason==='constitution-unconfirmed'||
   selection.subclassId!==undefined&&plan.reason==='character-at-maximum')){
  plan.classId??=selected.classId;
  plan.artificerSpecialty=chosen.plan;
 }
 if(specialty&&(plan.mode==='review'||plan.reason==='constitution-unconfirmed')){
  const specialtySpells=chosen?.origin?{...specialty.review,
   grants:specialty.review.grants.map(({sourceKey,...grant})=>grant)}:specialty.review;
  plan.spellChoices={preparation:null,bookChoice:null,...plan.spellChoices,specialtySpells};
 }
 if(legacyStep&&(plan.mode==='review'||plan.reason==='constitution-unconfirmed')){
  if(plan.mode==='manual')Object.assign(plan,{classId:selected.classId,classKey:selected.key,
   classLevel:{before:selected.level,after:selected.level+1}});
  plan.spellChoices={preparation:null,bookChoice:null,...plan.spellChoices,legacySubclassSpells:legacyStep.review};
 }
 if(native&&(plan.mode==='review'||plan.reason==='constitution-unconfirmed'||
   (requested!==undefined||hasLandChoice)&&plan.reason==='character-at-maximum')){
  plan.nativeSubclass={...native.plan,...(landStep?{land:landStep.plan}:{})};
  if(plan.mode==='manual')Object.assign(plan,{classId:next.classId,classKey:entering?null:next.key,
   classLevel:{before:next.level-1,after:next.level}});
  if(nativeSpells||nativeCantrip)plan.spellChoices={preparation:null,bookChoice:null,...plan.spellChoices,
   ...(nativeSpells?{nativeSubclassSpells:nativeSpells.review}:{}),...(nativeCantrip?{nativeLandCantrip:nativeCantrip.review}:{})};
 }
 if(plan.spellChoices){
  const {specialtySpells,legacySubclassSpells,nativeSubclassSpells,nativeLandCantrip}=plan.spellChoices;
  const visibleGrants=[specialtySpells,legacySubclassSpells,nativeSubclassSpells,nativeLandCantrip]
   .flatMap(review=>review?.grants??[]);
  if(visibleGrants.length){
   // These cards already passed the corresponding subclass planner. The names are for the preview only.
   const cards=new Map(snapshot.spellbook.map(({catalogId,entry})=>[catalogId,entry]));
   for(const step of granted)for(const entry of step.addCards)cards.set(entry.id,entry);
   plan.spellChoices.grantedSpellNames=Object.fromEntries(visibleGrants.map(({catalogId})=>[catalogId,cards.get(catalogId).name.ru]));
  }
 }
 if(plan.spellChoices&&lookupSpell){
  const checked=new Map();
  const lookupOnce=id=>{
   if(!checked.has(id))checked.set(id,lookupSpell(id));
   return checked.get(id);
  };
  const catalog={expandedArchetypeCatalog,expandedBaseClassCatalog};
  if(plan.spellChoices.bookChoice){
   plan.spellChoices.bookOptions=projectWizardBookOptions(snapshot,graph,plan,lookupOnce,expandedWizardBookCatalog);
  }
  if(plan.spellChoices.learning){
   plan.spellChoices.learning=projectClassLearningOptions(snapshot,graph,plan,lookupOnce,catalog);
  }
  if(plan.spellChoices.replacement){
   plan.spellChoices.replacement=projectClassReplacementOptions(snapshot,graph,plan,lookupOnce,catalog);
  }
 }
 if(plan.nativeSubclass?.warnings.includes(manualSubclassSpellWarning)){
  const {learning,replacement}=plan.spellChoices??{};
  const canLearn=learning?.some(group=>group.options?.length);
  const canReplace=replacement?.fromOptions?.some(source=>replacement.options.some(option=>
   !archetypeSchoolWarning(plan.classId,option.school,source.schoolScope)));
  if((learning?.length||replacement)&&baselineLearningId&&requested===undefined){
   plan.nativeSubclass.learningSubclassId=baselineLearningId;
  }
  if(canLearn||canReplace){
   plan.nativeSubclass.warnings=plan.nativeSubclass.warnings.filter(code=>code!==manualSubclassSpellWarning);
  }
 }
 if(plan.featChoice&&lookupFeat)plan.featOptions=multiclassFeatOptions(snapshot,lookupFeat,plan.characterLevel?.after);
 if(plan.mode==='review'||plan.reason==='constitution-unconfirmed'&&plan.spellChoices){
  const knowledgeBefore=projectSpellKnowledge(classes,spellSources,graph,snapshot);
  const knowledgeAfter=projectSpellKnowledge(nextClasses,nextSpellSources,graph,snapshot);
  if(knowledgeBefore.length||knowledgeAfter.length){
   // Proposed spells still have to be chosen and saved. Reevaluate existing sources at the proposed limits and class levels.
   plan.spellChoices={preparation:null,bookChoice:null,...plan.spellChoices,knowledge:{before:knowledgeBefore,after:knowledgeAfter}};
  }
 }
 if(plan.mode==='review'){
  const legacy=snapshot.advancement,legacyClassKey=legacyFeatureKey(classes,graph,legacy);
  if(selected&&selected.key===legacyClassKey)plan.hitPoints=applyDraconicResilience(plan.hitPoints,legacy.subclass);
  const enteringClassId=selection.kind==='enter'?plan.classId:null;
  const after=nextClasses;
  plan.features={
   before:projectCombatFacts(classes,graph,plan.characterLevel.before,legacy,{legacyClassKey}),
   after:projectCombatFacts(after,graph,plan.characterLevel.after,legacy,{legacyClassKey,enteringClassId}),
  };
 }
 const notices=earlySubclassNotices(classes);
 return {characterId:snapshot.context.characterId,revision:snapshot.revision,plan,...(notices.length?{notices}:{})};
}

// A confirmed baseline identifies the active rules. The first recorded study still needs the existing subclass evidence in its command.
function baselineArchetypeLearningId(graph,selected,nativePlan){
 if(!selected||!nativePlan||selected.reviewedSubclass||selected.level<nativePlan.minimumLevel||
    !isThirdCastingSubclass(selected.classId,nativePlan.currentId))return null;
 const origin=graph.subclasses?.find(row=>row.classKey===selected.key&&row.subclassId===nativePlan.currentId&&
  row.origin==='confirmed'&&row.eventKey===undefined);
 return origin?.subclassId??null;
}

function projectWizardBookOptions(snapshot,graph,plan,lookupSpell,expanded) {
 const own=new Set(graph.spells.filter(row=>plan.classKey!==null&&row.classKey===plan.classKey&&['book','known','prepared'].includes(row.state))
  .map(row=>row.catalogId));
 const legacy=snapshot.advancement;
 if(legacy?.classId==='wizard')for(const row of legacy.spells)own.add(row.catalogId);
 const saved=new Map(snapshot.spellbook.map(row=>[row.catalogId,row.entry]));
 const options=[];
 let missing=0;
 const list=expanded?reviewedBaseClassSpellOptions('wizard'):spellChoiceOptions('wizard',plan.classLevel.after,'spellbook-spells');
 const {maximumCircle}=plan.spellChoices.bookChoice;
 for(const {spellId,level} of list){
  if(level<1||level>maximumCircle||own.has(spellId))continue;
  const entry=saved.get(spellId)??lookupSpell(spellId);
  if(entry?.id!==spellId||entry.kind!=='spell'||entry.spell.level!==level||!isReviewedCatalogEntry(entry)) {
   missing++;
   continue;
  }
  options.push({catalogId:spellId,level,name:{ru:entry.name.ru,en:entry.name.en},alreadyInCabinet:saved.has(spellId)});
 }
 return {scope:expanded?expandedWizardBookScope:'srd51',options,missing};
}

export function hasCoherentMulticlassLevel(snapshot,classes) {
 const allLevelsKnown=classes.every(row=>Number.isSafeInteger(row.level));
 const minimum=classes.reduce((sum,row)=>sum+(row.level??1),0);
 const total=snapshot.characterSheet?.level;
 return classes.length>0&&Number.isSafeInteger(total)&&total>=minimum&&(!allLevelsKnown||total===minimum);
}

// Display only. Never reorder stored rows, transfer data or inputs to calculations.
export function displayClassRows(profile,label) {
 const rows=[...(profile?.classes??[])];
 const order=new Map((profile?.entryTraining??[]).map(({classKey,heroLevel})=>[classKey,heroLevel]));
 if(profile?.firstClassKey)order.set(profile.firstClassKey,-1);
 // When the starting class is unknown, keep the relative order of the
 // original sheet. The suffixes can be stale and never supply levels.
 if(!profile?.firstClassKey&&typeof label==='string'){
  const initial=rows.filter(row=>!order.has(row.key));
  const parts=label.split('/');
  if(initial.length>1&&parts.length===initial.length){
   const ids=parts.map(part=>recognizedSheetClass(part.trim().replace(/\s+[1-9]\d?$/u,''))?.slug);
   if(new Set(ids).size===ids.length&&initial.every(row=>ids.includes(row.classId))){
    for(const row of initial)order.set(row.key,ids.indexOf(row.classId)-ids.length);
   }
  }
 }
 return rows.sort((a,b)=>(order.get(a.key)??0)-(order.get(b.key)??0));
}

export function confirmedClassRows(snapshot,graph) {
 const subclasses=new Map((graph.subclasses??[]).map(row=>[row.classKey,row]));
 const legacy=snapshot.advancement;
 const legacyClass=graph.classes.find(row=>row.confirmed===1&&row.classId===legacy?.classId&&row.level===legacy.level);
 if(legacyClass&&legacy.subclass&&!subclasses.has(legacyClass.key)&&
   confirmedSubclassLevel(legacyClass.classId,legacy.subclass.id)!==null&&
   classSpellcastingFacts({...legacyClass,subclassId:legacy.subclass.id})) {
  subclasses.set(legacyClass.key,{subclassId:legacy.subclass.id});
 }
 return graph.classes.map(row=>{
  const origin=subclasses.get(row.key);
  const reviewed=origin?.eventKey!==undefined||reviewedThirdCasterSubclass(graph,row.classId,row.key)!==null;
  return {...row,subclassId:origin?.subclassId??null,...(reviewed?{reviewedSubclass:true}:{})};
 });
}

const defensiveClasses=new Set(['barbarian','monk']);

function firstUnarmoredDefenseClass(classes,graph,enteringClassId){
 const candidates=classes.filter(row=>defensiveClasses.has(row.classId));
 if(candidates.length!==2)return null;
 if(defensiveClasses.has(enteringClassId))return candidates.find(row=>row.classId!==enteringClassId).classId;
 const candidateKeys=new Set(candidates.map(row=>row.key));
 const entries=graph.events.filter(event=>event.classBefore===0&&candidateKeys.has(event.classKey));
 const initial=candidates.find(row=>row.key===graph.firstClassKey);
 if(initial)return entries.some(event=>event.classKey===initial.key)?null:initial.classId;
 const reviewedEntries=new Set((graph.eventReviews??[]).filter(row=>row.review.entry).map(row=>row.eventKey));
 if(!entries.length||entries.some(event=>!reviewedEntries.has(event.key)))return null;
 const acquisitions=new Map(entries.map(event=>[event.classKey,event.heroAfter]));
 const [left,right]=candidates;
 // With reviewed entries only, a class without an entry was already part of the preceding baseline.
 return (acquisitions.get(left.key)??0)<(acquisitions.get(right.key)??0)?left.classId:right.classId;
}

function projectCombatFacts(classes,graph,level,legacy,{enteringClassId=null,legacyClassKey=null}={}){
 if(classes.some(row=>row.confirmed!==1||!row.classId||!Number.isSafeInteger(row.level))||
   classes.reduce((sum,row)=>sum+row.level,0)!==level||level>20) {
  return {mode:'manual',notice:'class-levels-unconfirmed'};
 }
 const featureRows=classes.map(row=>row.key===legacyClassKey&&legacy?.subclass?.id
  ? {...row,subclassId:legacy.subclass.id} : row);
 const byClass=new Map(featureRows.map(row=>[row.classId,row]));
 const invocationHistoryAtLevel=legacyClassKey&&legacy?.classId==='warlock'&&
  legacy.level===byClass.get('warlock')?.level&&[4,14].includes(legacy.version);
 const hasThirstingBlade=invocationHistoryAtLevel
  ? activeInvocationOrigins(legacy.invocations,legacy).some(row=>row.id==='thirsting-blade') : null;
 const firstSource=firstUnarmoredDefenseClass(classes,graph,enteringClassId);
 return {mode:'review',
  channelDivinity:previewChannelDivinityClasses(featureRows),
  unarmoredDefense:previewUnarmoredDefenseSource({hasBarbarian:byClass.has('barbarian'),hasMonk:byClass.has('monk'),firstSource}),
  attackAction:{
   standard:previewAttackAction2014({classes:featureRows,scope:'normal',hasThirstingBlade}),
   oneWeapon:previewAttackAction2014({classes:featureRows,scope:'one-weapon',hasThirstingBlade}),
  },
 };
}

function legacyFeatureKey(classes,graph,legacy){
 const known=firstReviewedEntry(graph);
 return classes.find(row=>row.confirmed===1&&row.classId===legacy?.classId&&
  (row.level===legacy.level||known&&row.level>=legacy.level))?.key??null;
}

export function projectMulticlassProfile(graph,snapshot,lookupSpell) {
 if(!graph.classes.length)return null;
 const events=new Map(graph.events.map(event=>[event.key,event]));
 const entryTraining=(graph.eventReviews??[]).flatMap(({eventKey,review})=>{
  if(!review.entry)return [];
  const event=events.get(eventKey);
  return event?[{eventKey,classKey:event.classKey,heroLevel:event.heroAfter,...review.entry,agreedWithGm:review.agreedWithGm}]:[];
 }).sort((left,right)=>left.heroLevel-right.heroLevel);
 const classes=confirmedClassRows(snapshot,graph),legacy=snapshot.advancement;
 const features=projectCombatFacts(classes,graph,snapshot.characterSheet?.level,legacy,
  {legacyClassKey:legacyFeatureKey(classes,graph,legacy)});
 const channel=boundChannelDivinity(snapshot,classes,features.channelDivinity??null);
 if(channel)features.channelDivinity.counter=channel;
 const ritualGrants=projectPactRitualGrants(snapshot,graph);
 const arcanumGrants=projectArcanumGrants(snapshot,classes);
 const subclassNotices=earlySubclassNotices(classes);
 const specialtyPreparation=projectSpecialtyReconciliation(snapshot,graph,lookupSpell);
 const legacySubclassPreparation=projectLegacySubclassReconciliation(snapshot,graph,lookupSpell);
 const subclassProficiencies=projectNativeSubclassProficiencies(graph);
 return {classes:graph.classes,firstClassKey:graph.firstClassKey,entryTraining,
  spellSources:multiclassSpellSources(snapshot,graph),slotBindings:graph.slotBindings??[],features,
  ...(graph.subclasses?.length?{subclassOrigins:graph.subclasses}:{}),
  ...(subclassProficiencies.length?{subclassProficiencies}:{}),
  ...(subclassNotices.length?{subclassNotices}:{}),
  ...(specialtyPreparation?{specialtyPreparation}:{}),...(legacySubclassPreparation?{legacySubclassPreparation}:{}),
  ...(ritualGrants.length?{ritualGrants}:{}),...(arcanumGrants.length?{arcanumGrants}:{})};
}
