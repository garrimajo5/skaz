import { AppError } from './state.mjs';
import { isReviewedCatalogEntry } from './catalog.mjs';
import { classProgression,spellChoiceOptions } from './class-progression.mjs';
import { previewMulticlassAdvancement } from './multiclass-plan.mjs';
import { classSpellcastingFacts } from './multiclass-spellcasting.mjs';

export function projectMulticlassPreview(snapshot,{characterId,expectedRevision,selection},loadGraph,{hpMethod,hpRoll,abilityIncreases,lookupSpell}={}) {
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
 const spellSources=graph.spells.every(row=>levels.has(row.catalogId))?
  graph.spells.map(row=>({...row,spellLevel:levels.get(row.catalogId)})):null;
 const classes=confirmedClassRows(snapshot,graph);
 const plan=previewMulticlassAdvancement({
  classes,characterLevel:snapshot.characterSheet?.level??null,
  baseAbilityScores:snapshot.characterStats?.abilities,selection,spellSources,hpMethod,hpRoll,abilityIncreases,
 });
 if(plan.spellChoices?.bookChoice&&lookupSpell) {
  plan.spellChoices.bookOptions=projectWizardBookOptions(snapshot,graph,plan,lookupSpell);
 }
 const notices=classes.filter(row=>row.confirmed===1&&['fighter','rogue'].includes(row.classId)&&row.subclassId&&
  Number.isSafeInteger(row.level)&&row.level<classProgression(row.classId,1).subclassLevel)
  .map(row=>({classKey:row.key,code:'subclass-before-class-milestone'}));
 return {characterId:snapshot.context.characterId,revision:snapshot.revision,plan,...(notices.length?{notices}:{})};
}

function projectWizardBookOptions(snapshot,graph,plan,lookupSpell) {
 const own=new Set(graph.spells.filter(row=>row.classKey===plan.classKey&&['book','known','prepared'].includes(row.state))
  .map(row=>row.catalogId));
 const legacy=snapshot.advancement;
 if(legacy?.classId==='wizard')for(const row of legacy.spells)own.add(row.catalogId);
 const saved=new Set(snapshot.spellbook.map(row=>row.catalogId));
 const options=[];
 let missing=0;
 for(const {spellId,level} of spellChoiceOptions('wizard',plan.classLevel.after,'spellbook-spells')){
  if(own.has(spellId))continue;
  const entry=lookupSpell(spellId);
  if(entry?.id!==spellId||entry.kind!=='spell'||entry.spell.level!==level||!isReviewedCatalogEntry(entry)) {
   missing++;
   continue;
  }
  options.push({catalogId:spellId,level,name:{ru:entry.name.ru,en:entry.name.en},alreadyInCabinet:saved.has(spellId)});
 }
 return {scope:'srd51',options,missing};
}

export function hasCoherentMulticlassLevel(snapshot,classes) {
 const allLevelsKnown=classes.every(row=>Number.isSafeInteger(row.level));
 const minimum=classes.reduce((sum,row)=>sum+(row.level??1),0);
 const total=snapshot.characterSheet?.level;
 return classes.length>0&&Number.isSafeInteger(total)&&total>=minimum&&(!allLevelsKnown||total===minimum);
}

export function confirmedClassRows(snapshot,graph) {
 const subclasses=new Map((graph.subclasses??[]).map(row=>[row.classKey,row.subclassId]));
 const legacy=snapshot.advancement;
 const legacyClass=graph.classes.find(row=>row.confirmed===1&&row.classId===legacy?.classId&&row.level===legacy.level);
 if(legacyClass&&legacy.subclass&&['fighter','rogue'].includes(legacyClass.classId)&&
   classSpellcastingFacts({...legacyClass,subclassId:legacy.subclass.id})) {
  subclasses.set(legacyClass.key,legacy.subclass.id);
 }
 return graph.classes.map(row=>({...row,subclassId:subclasses.get(row.key)??null}));
}

export function projectMulticlassProfile(graph) {
 if(!graph.classes.length)return null;
 const events=new Map(graph.events.map(event=>[event.key,event]));
 const entryTraining=(graph.eventReviews??[]).flatMap(({eventKey,review})=>{
  if(!review.entry)return [];
  const event=events.get(eventKey);
  return event?[{eventKey,classKey:event.classKey,heroLevel:event.heroAfter,...review.entry,agreedWithGm:review.agreedWithGm}]:[];
 }).sort((left,right)=>left.heroLevel-right.heroLevel);
 return {classes:graph.classes,firstClassKey:graph.firstClassKey,entryTraining,
  spellSources:graph.spells,slotBindings:graph.slotBindings??[]};
}
