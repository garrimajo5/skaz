import {AppError} from './state.mjs';
import {previewClassSpellCastCosts} from './multiclass-cast-slots.mjs';
import {previewClassSpellSourceStats} from './multiclass-spell-origin.mjs';
import {confirmedClassRows} from './multiclass-preview.mjs';
import {usableMulticlassSlotBindings} from './multiclass-slot-binding.mjs';
import {isChainRitualKey,projectPactRitualGrants} from './multiclass-pact-rituals.mjs';

export const validClassSpellSource=value=>typeof value==='string'&&value.length<=120&&Boolean(value.trim());

export function parseMulticlassCastQuery(params) {
 const ritual=params.get('mode')==='ritual';
 const fields=['version','characterId','expectedRevision','catalogId','sourceKey',...(ritual?['mode']:[])];
 const characterId=params.get('characterId'),revision=params.get('expectedRevision'),expectedRevision=Number(revision);
 const catalogId=params.get('catalogId'),sourceKey=params.get('sourceKey');
 if([...params.keys()].length!==fields.length||!fields.every(field=>params.has(field))||params.get('version')!=='1'||
   !/^[a-zA-Z0-9-]{8,80}$/u.test(characterId)||!/^(?:0|[1-9]\d*)$/u.test(revision)||!Number.isSafeInteger(expectedRevision)||
   !/^[a-z0-9][a-z0-9:._-]{2,119}$/u.test(catalogId)||!validClassSpellSource(sourceKey)) {
  throw new AppError(422,'Выбери заклинание и его классовый источник для текущей версии героя');
 }
 return {characterId,expectedRevision,catalogId,sourceKey,...(ritual?{ritual:true}:{})};
}

export function projectMulticlassCast(snapshot,graph,{catalogId,sourceKey,ritual=false}) {
 const classes=confirmedClassRows(snapshot,graph);
 const spellEntry=snapshot.spellbook.find(row=>row.catalogId===catalogId)?.entry;
 const selectedSources=ritual&&isChainRitualKey(catalogId,sourceKey)
  ? projectPactRitualGrants(snapshot,graph).map(row=>({...row,state:'ritual-grant'}))
  : graph.spells;
 const sources=selectedSources.map(row=>({...row,key:row.sourceKey,confirmed:1}));
 const characterLevel=snapshot.characterSheet?.level??null;
 const selection={classes,sources,characterLevel,sourceKey,ritual};
 const plan=previewClassSpellCastCosts({...selection,spellEntry,counters:snapshot.characterSheet?.counters,
  confirmedBindings:usableMulticlassSlotBindings(snapshot,graph)});
 const source=plan.classKey?previewClassSpellSourceStats({...selection,catalogId,
  abilityScores:snapshot.characterStats?.abilities}):null;
 return {plan,source};
}

export function verifyMulticlassCast(snapshot,graph,resource) {
 const {command,classSource}=resource;
 const cost=command?.cost;
 const {plan,source}=projectMulticlassCast(snapshot,graph,{catalogId:command?.spell?.catalogId,
  sourceKey:classSource,ritual:cost?.kind==='ritual'});
 if(plan.mode==='cantrip'&&cost===null)return {source,pool:null,circle:0};
 if(plan.mode==='ritual'&&cost?.level===plan.ritual.cost.level) {
  return {source,pool:null,circle:cost.level,mode:'ritual'};
 }
 const chosen=plan.options.find(option=>option.cost&&cost?.kind==='counter'&&
  option.cost.counterId===cost.counterId&&option.cost.level===cost.level);
 if(!chosen)throw new AppError(409,'Выбранная ячейка или классовый источник требуют сверки');
 return {source,pool:chosen.pool,circle:chosen.circle};
}
