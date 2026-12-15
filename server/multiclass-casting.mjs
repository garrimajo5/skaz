import {AppError} from './state.mjs';
import {isReviewedCatalogEntry} from './catalog.mjs';
import {classSpellcastingFacts} from './multiclass-spellcasting.mjs';
import {previewClassSpellCastCosts} from './multiclass-cast-slots.mjs';
import {previewClassSpellSourceStats} from './multiclass-spell-origin.mjs';
import {confirmedClassRows} from './multiclass-preview.mjs';
import {usableMulticlassSlotBindings} from './multiclass-slot-binding.mjs';
import {bardMagicalSecretOrigin} from './class-bard-lore.mjs';
import {previewArcanumCast,projectArcanumGrants} from './multiclass-arcanum.mjs';
import {firstReviewedEntry} from './multiclass-legacy-evidence.mjs';
import {classPreparationListWarning} from './multiclass-spell-settings.mjs';
import {multiclassSpellSources} from './multiclass-prepared-origins.mjs';
import {BOOK_RITUAL_GRANT,currentBookInvocation,isChainRitualKey,pactRitualEntry,projectPactRitualGrants} from './multiclass-pact-rituals.mjs';

export const validClassSpellSource=value=>typeof value==='string'&&value.length<=120&&Boolean(value.trim());

export function parseMulticlassCastQuery(params) {
 const mode=params.get('mode'),ritual=mode==='ritual',arcanum=mode==='arcanum';
 const ritualGrant=params.get('ritualGrant');
 const hasBook=params.has('bookInHand');
 const fields=['version','characterId','expectedRevision','catalogId','sourceKey',...(ritual||arcanum?['mode']:[]),
  ...(ritual&&ritualGrant!==null?['ritualGrant']:[]),...(ritual&&hasBook?['bookInHand']:[])];
 const characterId=params.get('characterId'),revision=params.get('expectedRevision'),expectedRevision=Number(revision);
 const catalogId=params.get('catalogId'),sourceKey=params.get('sourceKey');
 if([...params.keys()].length!==fields.length||!fields.every(field=>params.has(field))||params.get('version')!=='1'||
   !/^[a-zA-Z0-9-]{8,80}$/u.test(characterId)||!/^(?:0|[1-9]\d*)$/u.test(revision)||!Number.isSafeInteger(expectedRevision)||
   !/^[a-z0-9][a-z0-9:._-]{2,119}$/u.test(catalogId)||!validClassSpellSource(sourceKey)||
   ritualGrant!==null&&ritualGrant!==BOOK_RITUAL_GRANT||
   hasBook&&(ritualGrant!==BOOK_RITUAL_GRANT||!['true','false'].includes(params.get('bookInHand')))) {
  throw new AppError(422,'Выбери заклинание и его классовый источник для текущей версии героя');
 }
 return {characterId,expectedRevision,catalogId,sourceKey,...(ritual?{ritual:true}:{}),...(arcanum?{arcanum:true}:{}),
  ...(ritualGrant!==null?{ritualGrant}:{}),...(hasBook?{bookInHand:params.get('bookInHand')==='true'}:{})};
}

export function projectMulticlassCast(snapshot,graph,{catalogId,sourceKey,ritual=false,ritualGrant,bookInHand=false,arcanum=false}) {
 const classes=confirmedClassRows(snapshot,graph);
 if(arcanum)return previewArcanumCast(snapshot,classes,{catalogId,sourceKey});
 const owned=snapshot.spellbook.find(row=>row.catalogId===catalogId)?.entry;
 // A portable graph can contain arbitrary source keys. Select Book evidence
 // only through an explicit grant, never through an imported key alone.
 const bookSource=ritualGrant===BOOK_RITUAL_GRANT;
 const pactSource=ritual&&(bookSource||isChainRitualKey(catalogId,sourceKey));
 const grants=pactSource ? projectPactRitualGrants(snapshot,graph)
  .filter(row=>row.catalogId===catalogId&&row.sourceKey===sourceKey&&
   (row.grant===BOOK_RITUAL_GRANT)===bookSource) : [];
 const spellEntry=owned??(grants.length?pactRitualEntry(snapshot,catalogId):null);
 const selectedSources=pactSource ? grants.map(row=>({...row,state:'ritual-grant'})) : multiclassSpellSources(snapshot,graph);
 const legacy=snapshot.advancement;
 const bard=legacy?.classId==='bard'?classes.find(row=>row.classId==='bard'&&row.confirmed===1&&
  (row.level===legacy.level||row.level>=legacy.level&&firstReviewedEntry(graph))):null;
 const secret=bard?bardMagicalSecretOrigin(legacy,catalogId):null;
 const sources=selectedSources.map(row=>({...row,key:row.sourceKey,confirmed:1,
  ...(secret&&row.classKey===bard.key&&row.catalogId===catalogId&&row.state==='known'?secret:{})}));
 const characterLevel=snapshot.characterSheet?.level??null;
 const warlock=ritual&&!pactSource?classes.find(row=>row.classId==='warlock'):null;
 const bookInvocation=warlock?currentBookInvocation(snapshot.advancement,warlock)?.id:undefined;
 const selection={classes,sources,characterLevel,sourceKey,ritual,bookInHand,bookInvocation};
 const plan=previewClassSpellCastCosts({...selection,spellEntry,counters:snapshot.characterSheet?.counters,
  confirmedBindings:usableMulticlassSlotBindings(snapshot,graph)});
 const source=plan.classKey?previewClassSpellSourceStats({...selection,catalogId,
  abilityScores:snapshot.characterStats?.abilities}):null;
 const selected=selectedSources.find(row=>row.sourceKey===sourceKey&&row.catalogId===catalogId);
 const chosen=classes.find(row=>row.key===selected?.classKey&&row.confirmed===1);
 const warning=chosen&&classSpellcastingFacts(chosen)?.ability&&isReviewedCatalogEntry(spellEntry)&&
  classPreparationListWarning(snapshot,graph,selected,chosen.classId,spellEntry.spell.level);
 const agreed=warning&&snapshot.multiclassProfile?.spellAgreements?.some(row=>
  row.catalogId===catalogId&&row.sourceKey===sourceKey&&row.applies&&row.scope.codes.includes(warning));
 return {plan,source,...(warning?{sourceWarnings:[warning],sourceWarningAccepted:!!agreed}:{}),
  ...(plan.mode==='ritual'&&!owned?{ritualEntry:spellEntry}:{})};
}

export function verifyArcanumCounterChoice(snapshot,graph,resource){
 const classes=confirmedClassRows(snapshot,graph);
 const requiresReview=projectArcanumGrants(snapshot,classes).some(rule=>rule.catalogId===resource.command.spell?.catalogId);
 if(requiresReview&&resource.arcanumException!==true){
  throw new AppError(409,'Выбери расход Таинственного арканума или подтверди ручное отклонение');
 }
 if(!requiresReview&&resource.arcanumException===true){
  throw new AppError(409,'Происхождение Арканума изменилось. Нужна повторная сверка');
 }
}

export function verifyMulticlassCast(snapshot,graph,resource) {
 const {command,classSource}=resource;
 const cost=command?.cost;
 const {plan,source,ritualEntry}=projectMulticlassCast(snapshot,graph,{catalogId:command?.spell?.catalogId,
  sourceKey:classSource,ritual:cost?.kind==='ritual',ritualGrant:resource.ritualGrant,bookInHand:resource.bookInHand===true,
  arcanum:resource.arcanum===true});
 if(plan.mode==='cantrip'&&cost===null)return {origin:{source,pool:null,circle:0}};
 if(plan.mode==='ritual'&&cost?.level===plan.ritual.cost.level) {
  return {origin:{source,pool:null,circle:cost.level,mode:'ritual'},ritualEntry};
 }
 const chosen=plan.options.find(option=>option.cost&&cost?.kind==='counter'&&
  option.cost.counterId===cost.counterId&&option.cost.level===cost.level);
 if(!chosen)throw new AppError(409,'Выбранная ячейка или классовый источник требуют сверки');
 return {origin:{source,pool:chosen.pool,circle:chosen.circle,...(plan.mode==='arcanum'?{mode:'arcanum'}:{})}};
}
