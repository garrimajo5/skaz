import {isDeepStrictEqual} from 'node:util';
import { AppError } from './state.mjs';
import { isReviewedCatalogEntry } from './catalog.mjs';
import { validateTransfer, validateTransferredFeatCards } from './transfer.mjs';
import { recognizedSheetClass } from './class-progression.mjs';
import { validateFeatOrigin, verifyFeatCounters } from './class-feats.mjs';
import {confirmedSubclassLevel,usesArtificerSpecialty,usesArtificerSpecialtyStep,validateArtificerSpecialtyChoice} from './multiclass-subclasses.mjs';
import {isSpecialtySpellOrigin,specialtySourceIdentity,specialtySpellThreshold,usesExpandedSpecialtySpells,
 validateSpecialtySpellReview} from './class-artificer-specialty-spells.mjs';
import { validateSlotBindings } from './multiclass-profile-store.mjs';
import { validateAdvancementSnapshot } from './class-advancement.mjs';
import { firstReviewedEntry,isLegacyClassSplit,mirroredLegacyFeatEvents,sheetForLegacyEvidence,validateLegacyEvidence } from './multiclass-legacy-evidence.mjs';
import { readEntrySelections,recordEntryTraining } from './multiclass-entry.mjs';
import { normalizeMulticlassSpellAgreements,usesArchetypeSchoolAgreements,usesArchetypeSourceAgreements,usesSpellListAgreements,usesWarlockListAgreements } from './multiclass-spell-settings.mjs';
import { normalizeArcaneRecoveryHistory } from './multiclass-arcane-recovery.mjs';
import { expandedWizardBookScope,isExpandedWizardBookCard,usesExpandedWizardBooks,validateWizardLearningReview,
 wizardLearningWarnings,wizardLevelSourceKey } from './multiclass-wizard-learning.mjs';
import { classLearnedSourceKey,usesThirdCasterCantripLearning,usesThirdCasterSpellLearning,validateClassLearningReview } from './multiclass-class-learning.mjs';
import {validateLegacyLearnedReplacements} from './multiclass-spell-sources.mjs';
import {isLegacySubclassStepKey,isReviewedLegacySubclassCard,recordedSubclassGrant,usesLegacySubclassSteps,
 validateLegacySubclassStep} from './multiclass-subclass-progression.mjs';
import {isNativeSubclassId,isNativeSubclassSourceKey,recordedNativeSubclassGrant,requiresNativeSubclassSpells,usesNativeSubclassSteps,
 requiresNativeSubclassEvent,usesReviewedFighterRogueChoices,validateNativeSubclassChoice,
 validateNativeSubclassSpells} from './multiclass-native-subclass.mjs';
import {isNativeLandCantripKey,recordedNativeLandCantrip,requiresNativeLandCantrip,usesNativeLandSteps,usesNativeUnderdark,
 readNativeLandChoice,validateNativeLandCantrip,validateNativeLandChoice} from './multiclass-native-land.mjs';
import {dedicatedNaturalRecoveryCounter,normalizeNaturalRecoveryHistory,usesNativeNaturalRecovery,
 validateNativeNaturalRecovery} from './multiclass-natural-recovery.mjs';

export const multiclassTransferApp='skaz-multiclass-transfer-draft';
export const multiclassTransferMaxBytes=8*1024*1024;

function hasExactFields(value,fields) {
 return value&&typeof value==='object'&&!Array.isArray(value)
   &&Object.keys(value).length===fields.length&&fields.every(key=>Object.hasOwn(value,key));
}

const isText=value=>typeof value==='string'&&value.trim().length>0&&value.length<=120;
const isLevel=(value,minimum)=>Number.isSafeInteger(value)&&value>=minimum;

function uniqueKeys(rows,keyFor,label) {
 const keys=new Set(rows.map(keyFor));
 if(keys.size!==rows.length)throw new Error('Duplicate '+label+' in class graph');
 return keys;
}

export function validateDraftGraph(graph) {
 const {classes,firstClassKey,events,feats,spells,subclasses=[]}=graph;
 for(const row of classes){
  const canonical=isText(row.classId)&&recognizedSheetClass(row.classId)?.slug===row.classId;
  const titled=row.classId===null&&isText(row.manualName);
  if(!isText(row.key)||!(canonical&&row.manualName===null||titled)
    ||!(row.level===null||isLevel(row.level,1))||![0,1].includes(row.confirmed))throw new Error('Invalid class row');
 }
 const classKeys=uniqueKeys(classes,row=>row.key,'class key');
 uniqueKeys(classes.filter(row=>row.confirmed===1&&row.classId!==null),row=>row.classId,'confirmed class');
 for(const {classKey,subclassId,origin} of subclasses){
  const row=classes.find(candidate=>candidate.key===classKey);
  if(origin!=='confirmed'||!isText(subclassId)||row?.confirmed!==1||
    confirmedSubclassLevel(row.classId,subclassId)===null)throw new Error('Invalid confirmed subclass origin');
 }
 uniqueKeys(subclasses,row=>row.classKey,'subclass origin class key');
 if(firstClassKey!==null&&!classKeys.has(firstClassKey))throw new Error('Unknown first class key');
 for(const row of events){
  if(!isText(row.key)||!classKeys.has(row.classKey))throw new Error('Invalid class event key');
  if(!isLevel(row.classBefore,0)||!isLevel(row.classAfter,1)||row.classAfter!==row.classBefore+1
    ||!isLevel(row.heroBefore,1)||!isLevel(row.heroAfter,2)||row.heroAfter!==row.heroBefore+1)throw new Error('Invalid class event transition');
 }
 const eventKeys=uniqueKeys(events,row=>row.key,'event key');
 for(const {classKey,subclassId,eventKey} of subclasses){
  const native=isNativeSubclassId(subclassId);
  if(requiresNativeSubclassEvent(subclassId)&&eventKey===undefined||eventKey!==undefined&&(!isText(eventKey)||
    !events.some(row=>row.key===eventKey&&row.classKey===classKey)||
    !native&&classes.find(row=>row.key===classKey)?.classId!=='artificer')){
   throw new Error(native?'Invalid confirmed subclass event':'Invalid Artificer specialty event');
  }
 }
 uniqueKeys(events,row=>row.heroAfter,'hero level transition');
 uniqueKeys(events,row=>JSON.stringify([row.classKey,row.classAfter]),'class level transition');
 for(const row of feats){
  if(!eventKeys.has(row.eventKey))throw new Error('Invalid feat event reference');
  validateFeatOrigin(row.origin);
 }
 uniqueKeys(feats,row=>row.eventKey,'feat event');
 for(const row of spells){
  if(!isText(row.catalogId)||!isText(row.sourceKey)||!classKeys.has(row.classKey)
    ||!['known','prepared','always-prepared','book'].includes(row.state))throw new Error('Invalid spell source');
 }
 uniqueKeys(spells,row=>JSON.stringify([row.catalogId,row.sourceKey]),'spell source');
 return graph;
}

const reviewFields=['hitPointMethod','choice','agreedWithGm','maximumBefore','maximumAfter','abilityChanges','warnings'];
const reviewWarnings=['character-at-maximum','constitution-unconfirmed','feat-outside-class-step','ability-choice-manual',
 'feat-ability-prerequisite','artificer-specialty-unconfirmed','land-cantrip-already-known'];
const abilities=['str','dex','con','int','wis','cha'];
const hitMaximum=value=>Number.isSafeInteger(value)&&value>=1&&value<=999;

export function validateMulticlassEventReview(review,feat,entryContext=null) {
 const withEntry=Object.hasOwn(review??{},'entry');
 const withBook=Object.hasOwn(review??{},'book'),withClassLearning=Object.hasOwn(review??{},'classLearning');
 const withPreparedSpecialtySpells=Object.hasOwn(review??{},'specialtySpells');
 const withSpecialtyChoice=Object.hasOwn(review??{},'specialtyChoice');
 const withLegacySubclassSpells=Object.hasOwn(review??{},'legacySubclassSpells');
 const withNativeSubclassChoice=Object.hasOwn(review??{},'nativeSubclassChoice');
 const withNativeSubclassSpells=Object.hasOwn(review??{},'nativeSubclassSpells');
 const withNativeLandChoice=Object.hasOwn(review??{},'nativeLandChoice'),withNativeLandCantrip=Object.hasOwn(review??{},'nativeLandCantrip');
 const withNaturalRecovery=Object.hasOwn(review??{},'nativeNaturalRecovery');
 const fields=[...reviewFields,...(withEntry?['entry']:[]),...(withBook?['book']:[]),
  ...(withClassLearning?['classLearning']:[]),...(withPreparedSpecialtySpells?['specialtySpells']:[]),
  ...(withSpecialtyChoice?['specialtyChoice']:[]),...(withLegacySubclassSpells?['legacySubclassSpells']:[]),
  ...(withNativeSubclassChoice?['nativeSubclassChoice']:[]),...(withNativeSubclassSpells?['nativeSubclassSpells']:[]),
  ...(withNativeLandChoice?['nativeLandChoice']:[]),...(withNativeLandCantrip?['nativeLandCantrip']:[]),
  ...(withNaturalRecovery?['nativeNaturalRecovery']:[])];
 if(!hasExactFields(review,fields)||
  !['fixed','roll','manual'].includes(review.hitPointMethod)||
  !['manual','abilities','feat'].includes(review.choice)||typeof review.agreedWithGm!=='boolean'||
  !hitMaximum(review.maximumBefore)||!hitMaximum(review.maximumAfter)||
  !Array.isArray(review.abilityChanges)||!Array.isArray(review.warnings)||
  new Set(review.warnings).size!==review.warnings.length||review.warnings.some(warning=>!reviewWarnings.includes(warning))||
  !!feat!==(review.choice==='feat')||
  review.choice==='feat'&&review.agreedWithGm!==feat?.agreedWithGm||
  review.choice==='abilities'&&review.agreedWithGm)throw new Error('Invalid event review');
 const changes=review.abilityChanges;
 if(review.choice==='abilities'){
  if(!changes.length||changes.length>2||changes.some(change=>
   !hasExactFields(change,['ability','before','after'])||!abilities.includes(change.ability)||
   !isLevel(change.before,1)||!isLevel(change.after,2)||change.after>20||change.after<=change.before)||
   new Set(changes.map(change=>change.ability)).size!==changes.length||
   changes.reduce((sum,change)=>sum+change.after-change.before,0)!==2)throw new Error('Invalid recorded ability increases');
 }else if(changes.length)throw new Error('Unexpected ability increase in event review');
 if(withEntry){
  const {event,newClass,classes,events,firstClassKey}=entryContext??{};
  const {training,requirements}=review.entry??{};
  if(event?.classBefore!==0||event.classAfter!==1||newClass?.confirmed!==1||
    !newClass.classId||newClass.key!==event.classKey||!(newClass.key==='entry-'+event.key||isLegacyClassSplit(event))||
    newClass.key===firstClassKey||
    newClass.level<1||review.choice!=='manual'||
    !hasExactFields(review.entry,['training','requirements'])||
    !Array.isArray(requirements)||requirements.length>classes.length||
    requirements.some(item=>!hasExactFields(item,['classId','code'])||
      !classes.some(row=>row.confirmed===1&&row.classId===item.classId&&
        !events.some(step=>step.classKey===row.key&&step.classBefore===0&&step.heroAfter>event.heroAfter))||
      !['unknown','below-minimum'].includes(item.code))||
    new Set(requirements.map(item=>item.classId)).size!==requirements.length)throw new Error('Invalid entry review');
  const selections=readEntrySelections(training?.selections);
  if(!isDeepStrictEqual(training,recordEntryTraining(newClass.classId,selections)))throw new Error('Invalid entry training');
 }
 if(withBook){
  if(!entryContext?.spells||entryContext.event?.classBefore===0&&!withEntry)throw new Error('Unexpected Wizard learning review');
  if(entryContext.event.classBefore===0&&entryContext.event.heroBefore<20&&!withClassLearning){
   throw new Error('Missing starting cantrip choices');
  }
  validateWizardLearningReview(review.book,entryContext.event,entryContext.newClass,entryContext.spells);
 }
 if(withClassLearning){
  if(!entryContext?.spells)throw new Error('Unexpected class learning review');
  validateClassLearningReview(review.classLearning,entryContext.event,entryContext.newClass,entryContext.spells,entryContext);
 }
 if(review.warnings.includes('artificer-specialty-unconfirmed')&&
   (withSpecialtyChoice||entryContext?.newClass?.classId!=='artificer'||entryContext.event?.classAfter!==3)){
  throw new Error('Invalid missing Artificer specialty warning');
 }
 if(withSpecialtyChoice)validateArtificerSpecialtyChoice(review.specialtyChoice,entryContext);
 if(withPreparedSpecialtySpells)validateSpecialtySpellReview(review.specialtySpells,{...entryContext,specialtyChoice:review.specialtyChoice});
 if(withLegacySubclassSpells)validateLegacySubclassStep(review.legacySubclassSpells,entryContext);
 if(withNativeSubclassChoice)validateNativeSubclassChoice(review.nativeSubclassChoice,entryContext);
 if(withNativeLandChoice)validateNativeLandChoice(review.nativeLandChoice,entryContext);
 if(review.warnings.includes('land-cantrip-already-known')&&!review.nativeLandChoice?.landCantripId){
  throw new Error('Cantrip warning requires a recorded Circle of the Land choice');
 }
 const nativeContext={...entryContext,nativeLandChoice:review.nativeLandChoice};
 if(!withNativeSubclassSpells&&requiresNativeSubclassSpells(nativeContext))throw new Error('Missing recorded new subclass spell review');
 if(withNativeSubclassSpells)validateNativeSubclassSpells(review.nativeSubclassSpells,nativeContext);
 if(!withNativeLandCantrip&&requiresNativeLandCantrip(nativeContext))throw new Error('Missing recorded Circle of the Land cantrip review');
 if(withNativeLandCantrip)validateNativeLandCantrip(review.nativeLandCantrip,nativeContext);
 if(withNaturalRecovery)validateNativeNaturalRecovery(review.nativeNaturalRecovery,entryContext);
}

export const reviewNeedsClassLearningFormat=review=>!!(review?.classLearning||review?.entry&&review.book);

function validateEventReviews(graph,withEntry,withLearning,withClassLearning) {
 const events=new Map(graph.events.map(row=>[row.key,row]));
 const feats=new Map(graph.feats.map(({eventKey,origin})=>[eventKey,origin]));
 const rows=graph.eventReviews??[];
 uniqueKeys(rows,row=>row.eventKey,'reviewed event');
 const reviews=new Map(rows.map(({eventKey,review})=>[eventKey,review]));
 for(const {eventKey,subclassId,classKey} of graph.subclasses??[]){
  if(eventKey===undefined)continue;
  const review=reviews.get(eventKey);
  const native=isNativeSubclassId(subclassId);
  const choice=native?review?.nativeSubclassChoice:review?.specialtyChoice;
  if(choice?.newlyConfirmed!==true||choice.subclassId!==subclassId){
   throw new Error(native?'Missing recorded choice for subclass':'Missing recorded choice for Artificer specialty');
  }
  if(native){
   const first=events.get(eventKey);
   const owner=graph.classes.find(row=>row.key===classKey);
   const steps=graph.events.filter(event=>event.classKey===classKey&&event.classAfter>=first.classAfter)
    .sort((left,right)=>left.classAfter-right.classAfter);
   if(steps.length!==owner.level-first.classAfter+1||steps.some((event,index)=>
     event.classAfter!==first.classAfter+index||!reviews.has(event.key))){
    throw new Error('Missing reviewed advancement after subclass confirmation');
   }
  }
 }
 for(const event of graph.events){
  const generated=event.classBefore===0&&(event.classKey==='entry-'+event.key||isLegacyClassSplit(event));
  if(generated&&!reviews.get(event.key)?.entry) {
   throw new Error('Missing recorded review for class entry');
  }
 }
 for(const source of graph.spells) {
  const event=graph.events.find(row=>wizardLevelSourceKey(row.key)===source.sourceKey);
  if(event&&(!withLearning||!reviews.get(event.key)?.book?.choices?.some(choice=>choice.catalogId===source.catalogId&&
    choice.sourceKey===source.sourceKey)))throw new Error('Missing recorded review for Wizard learning');
 }
 for(const source of graph.spells){
  const event=graph.events.find(row=>classLearnedSourceKey(row.key)===source.sourceKey);
  if(event&&(!withClassLearning||!reviews.get(event.key)?.classLearning?.some(group=>group.choices.some(choice=>
    choice.catalogId===source.catalogId&&choice.sourceKey===source.sourceKey)))){
   throw new Error('Missing recorded review for class learning');
  }
 }
 const confirmations=new Map();
 for(const {eventKey,review} of rows){
  if(!review?.specialtyChoice?.newlyConfirmed)continue;
  const event=events.get(eventKey);
  if(!event||confirmations.has(event.classKey))throw new Error('Duplicate Artificer specialty confirmation');
  confirmations.set(event.classKey,event);
 }
 for(const source of graph.spells){
  const origin=specialtySourceIdentity(source.sourceKey);
  if(!origin||origin.reconciled)continue;
  const eventRequired=origin.eventKey!==null;
  const event=eventRequired?confirmations.get(source.classKey):
   graph.events.find(row=>row.classKey===source.classKey&&row.classAfter===specialtySpellThreshold(origin.subclassId,source.catalogId));
  if(eventRequired&&(!event||event.key!==origin.eventKey)){
   throw new Error('Missing recorded choice for specialty spell');
  }
  if(event&&!reviews.get(event.key)?.specialtySpells?.grants?.some(row=>row.catalogId===source.catalogId&&row.sourceKey===source.sourceKey)){
   throw new Error('Missing recorded review for specialty spell');
  }
 }
 for(const {eventKey,review} of rows) {
  const event=events.get(eventKey);
  if(!event)throw new Error('Invalid event review key');
  const newClass=graph.classes.find(row=>row.key===event.classKey);
  if(Object.hasOwn(review??{},'entry')&&!withEntry||Object.hasOwn(review??{},'book')&&!withLearning||
    reviewNeedsClassLearningFormat(review)&&!withClassLearning) {
   throw new Error('Class review requires a newer transfer version');
  }
  validateMulticlassEventReview(review,feats.get(eventKey),{...graph,event,newClass});
 }
}

function validateDraftCatalog(graph, entries, spellbook, legacyLedger) {
 const byId=new Map(entries.map(entry=>[entry.id,entry]));
 const optionalFeatEvents=mirroredLegacyFeatEvents(graph,legacyLedger);
 const owned=new Set(spellbook.map(row=>row.catalogId));
 for(const {review} of graph.eventReviews??[]){
  for(const {choices} of review.classLearning??[]){
   for(const choice of choices){
    const card=byId.get(choice.catalogId);
    if(choice.school&&card&&isReviewedCatalogEntry(card)&&
      (card.spell?.school!==choice.school||card.spell?.level!==choice.level)){
     throw new Error('Recorded archetype spell school does not match the reviewed card');
    }
   }
  }
 }
 for(const {eventKey,origin:{catalogId}} of graph.feats){
  if(catalogId===undefined)continue;
  const entry=byId.get(catalogId);
  if(!entry&&optionalFeatEvents.has(eventKey))continue;
  if(entry?.mechanic?.category!=='feat'||!isReviewedCatalogEntry(entry))throw new Error('Missing or changed reviewed feat card');
 }
 for(const row of graph.spells){
  const entry=byId.get(row.catalogId);
  if(entry?.kind!=='spell')throw new Error('Missing or invalid spell source card');
  if(isSpecialtySpellOrigin(row,graph)&&(!owned.has(row.catalogId)||!isReviewedCatalogEntry(entry))){
   throw new Error('Missing or changed specialty spell card');
  }
  if(isLegacySubclassStepKey(row.sourceKey)&&(!recordedSubclassGrant(graph,row)||
    !owned.has(row.catalogId)||!isReviewedLegacySubclassCard(row.catalogId,entry))){
   throw new Error('Missing or changed recorded subclass spell source');
  }
  if(isNativeSubclassSourceKey(row.sourceKey)&&(!recordedNativeSubclassGrant(graph,row)||
    !owned.has(row.catalogId)||!isReviewedLegacySubclassCard(row.catalogId,entry))){
   throw new Error('Missing or changed new subclass spell source');
  }
  if(isNativeLandCantripKey(row.sourceKey)&&(!recordedNativeLandCantrip(graph,row)||
    !owned.has(row.catalogId)||!isReviewedLegacySubclassCard(row.catalogId,entry))){
   throw new Error('Missing or changed Circle of the Land cantrip source');
  }
 }
}

export { validateLegacyEvidence } from './multiclass-legacy-evidence.mjs';

const rowFields={
 classes:['key','classId','manualName','level','confirmed'],
 events:['key','classKey','classBefore','classAfter','heroBefore','heroAfter'],
 feats:['eventKey','origin'],
 spells:['catalogId','sourceKey','classKey','state'],
};
const subclassFields=['classKey','subclassId','origin'];
const slotBindingFields=['pool','circle','counterId'];
const eventReviewFields=['eventKey','review'];
export const compareKey=(left,right)=>left<right?-1:left>right?1:0;

const normalizePreparedReview=review=>({
 subclassId:review.subclassId,
 grants:review.grants.map(row=>({...row})).sort((a,b)=>compareKey(a.catalogId,b.catalogId)),
 unavailable:review.unavailable.map(row=>({...row})).sort((a,b)=>compareKey(a.catalogId,b.catalogId)),
});

export function normalizeDraftGraph(graph) {
 const ordered=(kind,compare)=>graph[kind]
   .map(row=>Object.fromEntries(rowFields[kind].map(field=>[field,row[field]]))).sort(compare);
 const byKey=(left,right)=>compareKey(left.key,right.key);
 return {
  classes:ordered('classes',byKey),
  ...(graph.subclasses?.length?{subclasses:graph.subclasses.map(({classKey,subclassId,origin,eventKey})=>({classKey,subclassId,origin,
   ...(eventKey!==undefined?{eventKey}:{})}))
   .sort((left,right)=>compareKey(left.classKey,right.classKey))}:{}),
  firstClassKey:graph.firstClassKey,
  ...(graph.legacyLedger?{legacyLedger:structuredClone(graph.legacyLedger)}:{}),
  events:ordered('events',byKey),
  feats:ordered('feats',(left,right)=>compareKey(left.eventKey,right.eventKey)).map(({eventKey,origin})=>({
   eventKey,
   origin:origin.catalogId===undefined
    ? {name:origin.name,agreedWithGm:origin.agreedWithGm}
        : {catalogId:origin.catalogId,agreedWithGm:origin.agreedWithGm,
       ...(origin.chargeCounterId?{chargeCounterId:origin.chargeCounterId}:{})},
  })),
  spells:ordered('spells',(left,right)=>compareKey(left.catalogId,right.catalogId)||compareKey(left.sourceKey,right.sourceKey)),
  ...(graph.slotBindings?.length?{slotBindings:graph.slotBindings.map(({pool,circle,counterId})=>({pool,circle,counterId}))
   .sort((left,right)=>compareKey(left.pool,right.pool)||left.circle-right.circle)}:{}),
  ...(graph.eventReviews?.length?{eventReviews:graph.eventReviews.map(({eventKey,review})=>({eventKey,
   review:{...Object.fromEntries(reviewFields.map(field=>[field,review[field]])),
    abilityChanges:review.abilityChanges.map(({ability,before,after})=>({ability,before,after}))
     .sort((left,right)=>abilities.indexOf(left.ability)-abilities.indexOf(right.ability)),
    warnings:[...review.warnings].sort(),
    ...(review.entry?{entry:{training:structuredClone(review.entry.training),
     requirements:[...review.entry.requirements].sort((a,b)=>compareKey(a.classId,b.classId))}}:{}),
    ...(review.book?{book:{maximumCircle:review.book.maximumCircle,
     ...(review.book.scope?{scope:review.book.scope}:{}),
     choices:review.book.choices.map(({catalogId,sourceKey,warnings})=>({catalogId,sourceKey,warnings:[...warnings].sort()}))
      .sort((a,b)=>compareKey(a.catalogId,b.catalogId)),warnings:[...review.book.warnings]}}:{}),
    ...(review.specialtyChoice?{specialtyChoice:{...review.specialtyChoice,warnings:[...review.specialtyChoice.warnings]}}:{}),
    ...(review.specialtySpells?{specialtySpells:normalizePreparedReview(review.specialtySpells)}:{}),
    ...(review.legacySubclassSpells?{legacySubclassSpells:normalizePreparedReview(review.legacySubclassSpells)}:{}),
    ...(review.nativeSubclassChoice?{nativeSubclassChoice:{...review.nativeSubclassChoice,warnings:[...review.nativeSubclassChoice.warnings]}}:{}),
    ...(review.nativeSubclassSpells?{nativeSubclassSpells:normalizePreparedReview(review.nativeSubclassSpells)}:{}),
    ...(review.nativeLandChoice?{nativeLandChoice:readNativeLandChoice(review.nativeLandChoice)}:{}),
    ...(review.nativeLandCantrip?{nativeLandCantrip:normalizePreparedReview(review.nativeLandCantrip)}:{}),
    ...(review.nativeNaturalRecovery?{nativeNaturalRecovery:{...review.nativeNaturalRecovery}}:{}),
    ...(review.classLearning?{classLearning:review.classLearning.map(({kind,choices,warnings,replaces,schoolScope})=>({kind,
     choices:choices.map(choice=>({...choice,warnings:[...choice.warnings].sort()}))
      .sort((a,b)=>compareKey(a.catalogId,b.catalogId)),warnings:[...warnings],...(replaces?{replaces:{...replaces}}:{}),
     ...(schoolScope?{schoolScope}:{})}))
     .sort((a,b)=>compareKey(a.kind,b.kind))}:{})},
  })).sort((left,right)=>compareKey(left.eventKey,right.eventKey))}:{}),
 };
}

function verifyEnvelope(file,{withLearning=false,withClassLearning=false,withArtificerSpecialty=false,
 withArtificerStep=false,withExpandedSpecialtySpells=false,withLegacySubclassSteps=false,withNativeSubclassSteps=false,
 withNativeLandSteps=false,withUnderdark=false,withNaturalRecovery=false,withFighterRogueChoices=false,
 withThirdCasterCantrips=false,withThirdCasterSpells=false}={}) {
 if([8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26,27].includes(file?.schemaVersion)) {
  const rawGraph=file.classGraph??{};
  const schoolAgreements=file.schemaVersion===24;
  const archetypeSourceAgreements=file.schemaVersion===25;
  const expandedWizardBooks=file.schemaVersion===26;
  const warlockListAgreements=file.schemaVersion===27;
  const extendedHistory=schoolAgreements||archetypeSourceAgreements||expandedWizardBooks||warlockListAgreements;
  const thirdCasterSpells=file.schemaVersion===23||extendedHistory&&usesThirdCasterSpellLearning(rawGraph);
  const thirdCasterCantrips=file.schemaVersion===22||thirdCasterSpells||extendedHistory&&usesThirdCasterCantripLearning(rawGraph);
  const fighterRogueChoices=file.schemaVersion===21||thirdCasterCantrips||extendedHistory&&usesReviewedFighterRogueChoices(rawGraph);
  const laterHistory=fighterRogueChoices||extendedHistory;
  const naturalRecovery=file.schemaVersion===20||laterHistory&&
   (Object.hasOwn(file,'naturalRecoveries')||usesNativeNaturalRecovery(rawGraph));
  const underdark=file.schemaVersion===19||(naturalRecovery||laterHistory)&&usesNativeUnderdark(rawGraph);
  const nativeLandSteps=file.schemaVersion===18||underdark||(naturalRecovery||laterHistory)&&usesNativeLandSteps(rawGraph);
  const spellListAgreements=file.schemaVersion===15;
  const nativeSubclassSteps=file.schemaVersion===17||
   (nativeLandSteps||naturalRecovery||laterHistory)&&usesNativeSubclassSteps(rawGraph);
  const legacySubclassSteps=file.schemaVersion===16||(nativeSubclassSteps||naturalRecovery||extendedHistory)&&usesLegacySubclassSteps(rawGraph);
  const canIncludeEarlierSpellHistory=spellListAgreements||legacySubclassSteps||nativeSubclassSteps||naturalRecovery||extendedHistory;
  const expandedSpecialtySpells=file.schemaVersion===14||canIncludeEarlierSpellHistory&&usesExpandedSpecialtySpells(rawGraph);
  const artificerStep=file.schemaVersion===13||(expandedSpecialtySpells||canIncludeEarlierSpellHistory)&&usesArtificerSpecialtyStep(rawGraph);
  const artificerSpecialty=file.schemaVersion===12||artificerStep||expandedSpecialtySpells||
   canIncludeEarlierSpellHistory&&usesArtificerSpecialty(rawGraph);
  const reviews=rawGraph.eventReviews;
  const classLearning=file.schemaVersion===11||(artificerSpecialty||canIncludeEarlierSpellHistory)&&
   Array.isArray(reviews)&&reviews.some(row=>reviewNeedsClassLearningFormat(row?.review));
  const hasAgreements=Object.hasOwn(file,'spellAgreements');
  const hasRecovery=file.schemaVersion===10||(classLearning||artificerSpecialty||canIncludeEarlierSpellHistory)&&Object.hasOwn(file,'arcaneRecoveries');
  const hasNatural=naturalRecovery&&Object.hasOwn(file,'naturalRecoveries');
  const fields=['app','schemaVersion','classSchemaVersion','game','classGraph',
   ...(hasAgreements?['spellAgreements']:[]),...(hasRecovery?['arcaneRecoveries']:[]),...(hasNatural?['naturalRecoveries']:[])];
  if(!hasExactFields(file,fields)||file.schemaVersion===8&&!hasAgreements||
    legacySubclassSteps&&file.classSchemaVersion!==7||
    ![1,2,3,4,5,6,7].includes(file.classSchemaVersion))throw new Error('Unsupported multiclass spell transfer');
  const {app,classSchemaVersion,game,classGraph}=file;
  const learning=file.schemaVersion===9||(hasRecovery||classLearning||artificerSpecialty||canIncludeEarlierSpellHistory)&&Array.isArray(reviews)&&
   reviews.some(row=>Object.hasOwn(row?.review??{},'book'));
  const parsed=verifyEnvelope({app,schemaVersion:classSchemaVersion,game,classGraph},{
   withLearning:learning,withClassLearning:classLearning,withArtificerSpecialty:artificerSpecialty,
   withArtificerStep:artificerStep,withExpandedSpecialtySpells:expandedSpecialtySpells,
   withLegacySubclassSteps:legacySubclassSteps,withNativeSubclassSteps:nativeSubclassSteps,withNativeLandSteps:nativeLandSteps,
   withUnderdark:underdark,withNaturalRecovery:naturalRecovery,withFighterRogueChoices:fighterRogueChoices,
   withThirdCasterCantrips:thirdCasterCantrips,withThirdCasterSpells:thirdCasterSpells,
  });
  const graph={...parsed.graph};
  if(hasAgreements)graph.spellAgreements=normalizeMulticlassSpellAgreements(file.spellAgreements,graph);
  if(usesWarlockListAgreements(graph.spellAgreements,graph.classes)!==warlockListAgreements){
   throw new Error('Warlock class-list agreements require draft v27');
  }
  if(!warlockListAgreements&&usesExpandedWizardBooks(graph)!==expandedWizardBooks){
   throw new Error('Expanded Wizard book records require draft v26');
  }
  if(!warlockListAgreements&&!expandedWizardBooks&&usesArchetypeSourceAgreements(graph.spellAgreements)!==archetypeSourceAgreements){
   throw new Error('Extended archetype source agreements require draft v25');
  }
  if(!warlockListAgreements&&!expandedWizardBooks&&!archetypeSourceAgreements&&usesArchetypeSchoolAgreements(graph.spellAgreements)!==schoolAgreements){
   throw new Error('Archetype school agreements require draft v24');
  }
  if(!legacySubclassSteps&&!nativeSubclassSteps&&!naturalRecovery&&!extendedHistory&&
    usesSpellListAgreements(graph.spellAgreements)!==spellListAgreements){
   throw new Error('Prepared class-list agreements require draft v15');
  }
  if(hasRecovery)graph.arcaneRecoveries=normalizeArcaneRecoveryHistory(file.arcaneRecoveries,graph,parsed.game.characterSheet,
   graph.legacyLedger??parsed.game.advancement);
  if(hasNatural)graph.naturalRecoveries=normalizeNaturalRecoveryHistory(file.naturalRecoveries,graph,
   graph.legacyLedger??parsed.game.advancement);
  if(naturalRecovery&&!hasNatural&&!usesNativeNaturalRecovery(graph))throw new Error('No Natural Recovery in draft v20');
  return {...parsed,graph};
 }
 if(!hasExactFields(file,['app','schemaVersion','game','classGraph'])
   ||file.app!==multiclassTransferApp
   ||![1,2,3,4,5,6,7].includes(file.schemaVersion)||![16,17].includes(file.game?.schemaVersion))throw new Error('Unsupported multiclass transfer draft');
 const {classGraph}=file;
 const includesSubclasses=file.schemaVersion===2||file.schemaVersion>=3&&Object.hasOwn(classGraph??{},'subclasses');
 const includesBindings=file.schemaVersion===4||file.schemaVersion>=5&&Object.hasOwn(classGraph??{},'slotBindings');
 const fieldsByKind={...rowFields,...(includesSubclasses?{subclasses:subclassFields}:{}),
  ...(includesBindings?{slotBindings:slotBindingFields}:{}),
  ...(file.schemaVersion>=5?{eventReviews:eventReviewFields}:{})};
 const withLegacyLedger=file.schemaVersion===7;
 if(!hasExactFields(classGraph,['firstClassKey',...Object.keys(fieldsByKind),...(withLegacyLedger?['legacyLedger']:[])])
   ||!(classGraph.firstClassKey===null||typeof classGraph.firstClassKey==='string')
   ||Object.entries(fieldsByKind).some(([key,fields])=>
      !Array.isArray(classGraph[key])||classGraph[key].some(row=>{
       const eventLink=key==='subclasses'&&(withArtificerStep||withNativeSubclassSteps)&&Object.hasOwn(row??{},'eventKey');
       return !hasExactFields(row,eventLink?[...fields,'eventKey']:fields);
      })))
   throw new Error('Invalid class graph shape');
 if(classGraph.classes.length>40||classGraph.events.length>200||classGraph.feats.length>200||
   classGraph.spells.length>3000||(classGraph.subclasses?.length??0)>40||(classGraph.slotBindings?.length??0)>14||(classGraph.eventReviews?.length??0)>200) {
  throw new Error('Too many records in class graph');
 }
 const game=validateTransfer(file.game);
 const graph=validateDraftGraph(classGraph);
 if(!withArtificerStep&&usesArtificerSpecialty(graph)!==withArtificerSpecialty)throw new Error('Artificer specialties require draft v12');
 if(usesArtificerSpecialtyStep(graph)!==withArtificerStep)throw new Error('Artificer specialty steps require draft v13');
 if(usesExpandedSpecialtySpells(graph)!==withExpandedSpecialtySpells)throw new Error('Expanded specialty spells require draft v14');
 if(usesLegacySubclassSteps(graph)!==withLegacySubclassSteps)throw new Error('Legacy subclass spell steps require draft v16');
 if(usesNativeSubclassSteps(graph)!==withNativeSubclassSteps)throw new Error('Confirmed new subclass steps require draft v17');
 if(usesNativeLandSteps(graph)!==withNativeLandSteps)throw new Error('Confirmed Circle of the Land steps require draft v18');
 if(usesNativeUnderdark(graph)!==withUnderdark)throw new Error('Confirmed Underdark choice requires draft v19');
 if(usesNativeNaturalRecovery(graph)&&!withNaturalRecovery)throw new Error('Confirmed Natural Recovery requires draft v20');
 if(usesReviewedFighterRogueChoices(graph)!==withFighterRogueChoices){
  throw new Error('Reviewed Fighter and Rogue subclass choices require draft v21 or later');
 }
 if(usesThirdCasterCantripLearning(graph)!==withThirdCasterCantrips){
  throw new Error('Recorded archetype learning requires draft v22 or later');
 }
 if(usesThirdCasterSpellLearning(graph)!==withThirdCasterSpells){
  throw new Error('Recorded archetype spell schools require draft v23');
 }
 const specialtySources=graph.spells.filter(row=>specialtySourceIdentity(row.sourceKey));
 if(specialtySources.some(row=>!withArtificerSpecialty||!isSpecialtySpellOrigin(row,graph))){
  throw new Error('Invalid specialty spell source');
 }
 uniqueKeys(specialtySources,row=>JSON.stringify([row.classKey,row.catalogId]),'specialty spell source');
 if(file.schemaVersion<3&&graph.spells.some(row=>row.state==='known'))
  throw new Error('Known spell sources require draft v3');
 if(file.schemaVersion===4&&!graph.slotBindings.length)throw new Error('No slot bindings in draft v4');
 if(file.schemaVersion>=5&&!graph.eventReviews.length)throw new Error('No reviewed steps in draft');
 const withEntry=file.schemaVersion>=6;
 if(withEntry) {
  if(!graph.eventReviews.some(({review})=>Object.hasOwn(review??{},'entry')))throw new Error('No entry reviews in draft v6');
  const currentLevels=new Map(graph.classes.map(row=>[row.key,row.confirmed===1&&row.classId?row.level:null]));
  const total=graph.classes.reduce((sum,row)=>sum+(currentLevels.get(row.key)??NaN),0);
  if(!Number.isSafeInteger(total)||game.characterSheet?.level!==total||
    graph.events.some(event=>event.classAfter>currentLevels.get(event.classKey)||event.heroAfter>total)) {
   throw new Error('Class entry history does not match the character sheet and confirmed levels');
  }
  const firstEntry=firstReviewedEntry(graph);
  const reviewed=new Set(graph.eventReviews.map(row=>row.eventKey));
  const recent=graph.events.filter(event=>firstEntry&&event.heroAfter>=firstEntry.heroAfter)
   .sort((a,b)=>a.heroAfter-b.heroAfter);
  if(!firstEntry||recent.length!==total-firstEntry.heroAfter+1||
    recent.some((event,index)=>event.heroAfter!==firstEntry.heroAfter+index||!reviewed.has(event.key))) {
   throw new Error('Class entry history omits a reviewed character level');
  }
  for(const [classKey,level] of currentLevels){
   const steps=graph.events.filter(event=>event.classKey===classKey).sort((a,b)=>a.classAfter-b.classAfter);
   if(steps.some((step,index)=>index>0&&step.heroAfter<=steps[index-1].heroAfter)) {
    throw new Error('Class history has out-of-order levels');
   }
   const first=steps[0];
   if(first?.classBefore===0&&(first.classKey==='entry-'+first.key||isLegacyClassSplit(first))&&steps.length!==level) {
    throw new Error('Class entry history omits an earned level');
   }
  }
 }
 if(withLearning&&!graph.eventReviews?.some(({review})=>Object.hasOwn(review??{},'book'))) {
  throw new Error('No Wizard learning reviews in draft v9');
 }
 if(withClassLearning&&!graph.eventReviews?.some(({review})=>reviewNeedsClassLearningFormat(review))){
  throw new Error('No class learning reviews in draft v11');
 }
 validateEventReviews(graph,withEntry,withLearning,withClassLearning);
 if(withLearning||withClassLearning||withNativeSubclassSteps||graph.eventReviews?.some(row=>row.review.specialtySpells||row.review.specialtyChoice)){
  const levels=new Map(graph.classes.map(row=>[row.key,row.confirmed===1&&row.classId?row.level:null]));
  const total=[...levels.values()].reduce((sum,level)=>sum+(level??NaN),0);
  if(!Number.isSafeInteger(total)||total!==game.characterSheet?.level||
    graph.events.some(event=>event.classAfter>levels.get(event.classKey)||event.heroAfter>total)) {
   throw new Error('Class learning does not match the character sheet level');
  }
  for(const key of levels.keys()){
   const steps=graph.events.filter(event=>event.classKey===key).sort((a,b)=>a.classAfter-b.classAfter);
   if(steps.some((event,index)=>index>0&&event.heroAfter<=steps[index-1].heroAfter)) {
    throw new Error('Class learning has out-of-order class levels');
   }
  }
  const bookIds=new Set(game.spellbook.map(row=>row.catalogId));
  const entries=new Map(game.entries.map(entry=>[entry.id,entry]));
  for(const {review:{book,classLearning}} of graph.eventReviews){
   for(const {choices} of classLearning??[]){
    for(const choice of choices){
     const retained=graph.spells.some(source=>source.catalogId===choice.catalogId&&source.sourceKey===choice.sourceKey);
     const entry=entries.get(choice.catalogId);
     if(retained&&(!bookIds.has(choice.catalogId)||entry?.spell?.level!==choice.level||
       choice.reviewed&&!isReviewedCatalogEntry(entry)))throw new Error('Class learning does not match its saved spell card');
    }
   }
   if(book?.scope===expandedWizardBookScope&&!book.choices.some(choice=>isExpandedWizardBookCard(entries.get(choice.catalogId)))){
    throw new Error('No expanded Wizard book card in scoped learning');
   }
   for(const choice of book?.choices??[]){
    if(!bookIds.has(choice.catalogId))throw new Error('Missing spellbook card for Wizard learning');
    const warnings=choice.warnings.filter(warning=>warning!=='already-in-book').sort();
    if(!isDeepStrictEqual(warnings,wizardLearningWarnings(entries.get(choice.catalogId),book.maximumCircle,book.scope).sort())) {
     throw new Error('Wizard learning warnings do not match the spell card');
    }
   }
  }
 }
 validateSlotBindings(graph.slotBindings??[],game.characterSheet);
 if(graph.slotBindings?.some(row=>dedicatedNaturalRecoveryCounter(graph,row.counterId))){
  throw new Error('Natural Recovery counter cannot represent a spell slot');
 }
 if(!graph.classes.length&&graph.firstClassKey===null&&!graph.slotBindings?.length)
  throw new Error('No structured class history to transfer');
 const splits=graph.events.filter(isLegacyClassSplit);
 if(withLegacyLedger) {
  if(game.advancement||!graph.legacyLedger||splits.length!==1||firstReviewedEntry(graph)!==splits[0]) {
   throw new Error('Ambiguous legacy class history');
  }
  const sheet=sheetForLegacyEvidence(graph.legacyLedger,game.characterSheet,graph);
  const entries=new Map(game.entries.map(entry=>[entry.id,entry]));
  graph.legacyLedger=validateAdvancementSnapshot(graph.legacyLedger,sheet,game.characterStats,game.spellbook,id=>entries.get(id));
  validateTransferredFeatCards(graph.legacyLedger,entries);
 }else{
  if(splits.length||game.advancement&&firstReviewedEntry(graph))throw new Error('Split legacy history requires its portable version');
  validateLegacyEvidence(graph,game.advancement);
 }
 if(file.game.schemaVersion<17&&(graph.feats.some(row=>row.origin.chargeCounterId)||
   graph.legacyLedger?.events.some(row=>row.feat?.chargeCounterId)))throw new Error('Счётчики черт требуют экспорт v17');
 verifyFeatCounters(graph.legacyLedger??game.advancement,graph,game.characterSheet);
 validateDraftCatalog(graph,game.entries,game.spellbook,graph.legacyLedger??game.advancement);
 validateLegacyLearnedReplacements(graph,game.entries);
 return {game,graph:normalizeDraftGraph(graph)};
}

export function multiclassCatalogRoots(graph,legacyLedger) {
 const optionalFeatEvents=mirroredLegacyFeatEvents(graph,legacyLedger);
 const requiredFeats=graph.feats.filter(row=>!optionalFeatEvents.has(row.eventKey));
 return [...requiredFeats.map(row=>row.origin.catalogId).filter(Boolean),...graph.spells.map(row=>row.catalogId)];
}

export function parseMulticlassTransfer(file) {
 try { return verifyEnvelope(file); }
 catch(error) {
  if(error instanceof AppError)throw error;
  throw new AppError(422,error.message);
 }
}

export function multiclassTransferPackage(game,graph) {
 const schemaVersion=graph.legacyLedger?7:graph.eventReviews?.some(({review})=>review.entry)?6:graph.eventReviews?.length?5:graph.slotBindings?.length?4:
  graph.spells.some(row=>row.state==='known')?3:graph.subclasses?.length?2:1;
 const {spellAgreements,arcaneRecoveries,naturalRecoveries,...classGraph}=graph;
 const withLearning=graph.eventReviews?.some(({review})=>review.book);
 const withClassLearning=graph.eventReviews?.some(({review})=>reviewNeedsClassLearningFormat(review));
 const extendedVersion=usesWarlockListAgreements(spellAgreements,graph.classes)?27:usesExpandedWizardBooks(graph)?26:usesArchetypeSourceAgreements(spellAgreements)?25:usesArchetypeSchoolAgreements(spellAgreements)?24:
  usesThirdCasterSpellLearning(graph)?23:usesThirdCasterCantripLearning(graph)?22:usesReviewedFighterRogueChoices(graph)?21:
  usesNativeNaturalRecovery(graph)||naturalRecoveries?.length?20:
  usesNativeUnderdark(graph)?19:usesNativeLandSteps(graph)?18:usesNativeSubclassSteps(graph)?17:usesLegacySubclassSteps(graph)?16:usesSpellListAgreements(spellAgreements)?15:usesExpandedSpecialtySpells(graph)?14:
  usesArtificerSpecialtyStep(graph)?13:usesArtificerSpecialty(graph)?12:
  withClassLearning?11:arcaneRecoveries?.length?10:withLearning?9:spellAgreements?.length?8:null;
 const file=extendedVersion?
  {app:multiclassTransferApp,schemaVersion:extendedVersion,classSchemaVersion:schemaVersion,game,classGraph,
   ...(spellAgreements?.length?{spellAgreements}:{}),...(arcaneRecoveries?.length?{arcaneRecoveries}:{}),
   ...(naturalRecoveries?.length?{naturalRecoveries}:{})}:
  {app:multiclassTransferApp,schemaVersion,game,classGraph};
 const {spellAgreements:normalizedAgreements,arcaneRecoveries:normalizedRecoveries,
  naturalRecoveries:normalizedNatural,...normalizedGraph}=parseMulticlassTransfer(file).graph;
 const normalized={...file,classGraph:normalizedGraph,
  ...(normalizedAgreements?{spellAgreements:normalizedAgreements}:{}),
  ...(normalizedRecoveries?{arcaneRecoveries:normalizedRecoveries}:{}),
  ...(normalizedNatural?{naturalRecoveries:normalizedNatural}:{})};
 if(Buffer.byteLength(JSON.stringify(normalized))>multiclassTransferMaxBytes) {
  throw new AppError(409,'Пакет мультиклассов превышает размер совместимого импорта');
 }
 return normalized;
}
