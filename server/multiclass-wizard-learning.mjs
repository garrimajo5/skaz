import {AppError} from './state.mjs';
import {isReviewedBaseClassSpell,isReviewedCatalogEntry} from './catalog.mjs';
import {isSrdWizardBookSpell,wizardBookChoice} from './multiclass-spellcasting.mjs';

const catalogId=value=>typeof value==='string'&&/^[a-z0-9][a-z0-9:._-]{2,119}$/u.test(value);
const exact=(value,fields)=>value&&typeof value==='object'&&!Array.isArray(value)&&
 Object.keys(value).length===fields.length&&fields.every(field=>Object.hasOwn(value,field));
const bookStates=['book','known','prepared'];
const warningCodes=['already-in-book','spell-card-unconfirmed','class-list-unconfirmed','above-own-class-circle'];

export const wizardLevelSourceKey=eventKey=>'level-book-'+eventKey;
// Only a unique, earned Wizard book entry can be prepared from the general
// book editor. Never infer a class from the spell name or a key prefix.
export function wizardBookMarks(graph){
 const wizard=graph.classes.find(row=>row.classId==='wizard');
 if(!wizard)return [];
 const reviews=new Map((graph.eventReviews??[]).filter(row=>row.review.book)
  .map(({eventKey,review})=>[wizardLevelSourceKey(eventKey),review.book.choices]));
 const excluded=new Set((graph.spellAgreements??[]).map(row=>row.catalogId));
 const seen=new Set();
 for(const {catalogId} of graph.spells){
  if(seen.has(catalogId))excluded.add(catalogId);
  seen.add(catalogId);
 }
 return graph.spells.filter(({classKey,catalogId,sourceKey,state})=>
  classKey===wizard.key&&!excluded.has(catalogId)&&(state==='book'||state==='prepared')&&
  reviews.get(sourceKey)?.some(choice=>choice.catalogId===catalogId&&choice.sourceKey===sourceKey));
}
export const expandedWizardBookScope='wizard-2014';
export const usesExpandedWizardBooks=graph=>graph.eventReviews?.some(({review})=>review.book?.scope===expandedWizardBookScope)===true;

export function isExpandedWizardBookCard(card){
 return card?.kind==='spell'&&card.spell?.level>0&&isReviewedBaseClassSpell('wizard',card.id)&&
  !isSrdWizardBookSpell(card.id)&&isReviewedCatalogEntry(card);
}

export function wizardLearningWarnings(card,maximumCircle,scope) {
 if(!isReviewedCatalogEntry(card))return ['spell-card-unconfirmed'];
 const warnings=[];
 const inList=scope===expandedWizardBookScope
  ? card.spell.level>0&&isReviewedBaseClassSpell('wizard',card.id)
  : isSrdWizardBookSpell(card.id);
 if(!inList)warnings.push('class-list-unconfirmed');
 if(maximumCircle!==null&&card.spell.level>maximumCircle)warnings.push('above-own-class-circle');
 return warnings;
}

export function readWizardBookSelections(value) {
 if(!Array.isArray(value)||value.length>8||new Set(value).size!==value.length||!value.every(catalogId)) {
  throw new AppError(422,'Выбери разные заклинания для книги Волшебника');
 }
 return [...value].sort();
}

export function prepareWizardLearning({current,graph,row,event,selection,bookChoice,lookup}) {
 if(row.classId!=='wizard')throw new AppError(409,'Выбор книги относится к уровню Волшебника');
 const saved=new Map(current.spellbook.map(row=>[row.catalogId,row.entry]));
 const legacySpells=new Set(current.advancement?.classId==='wizard'?current.advancement.spells.map(row=>row.catalogId):[]);
 const addCards=[],addSources=[];
 const maximumCircle=bookChoice?.maximumCircle??null;
 let expanded=false;
 const choices=selection.map(catalogId=>{
  const existing=graph.spells.find(source=>source.catalogId===catalogId&&source.classKey===event.classKey&&bookStates.includes(source.state));
  const card=saved.get(catalogId)??lookup(catalogId);
  if(card?.id!==catalogId||card.kind!=='spell'||card.ruleset!=='5e-2014'||
    !Number.isSafeInteger(card.spell?.level)||card.spell.level<0||card.spell.level>9) {
   throw new AppError(422,'Для книги нужна карточка заклинания редакции 2014');
  }
  const trusted=isReviewedCatalogEntry(card);
  if(!saved.has(catalogId)&&!trusted)throw new AppError(404,'Проверенное заклинание не найдено');
  const fromSupplement=isExpandedWizardBookCard(card);
  if(fromSupplement)expanded=true;
  const warnings=[
   ...(existing||legacySpells.has(catalogId)?['already-in-book']:[]),
   ...wizardLearningWarnings(card,maximumCircle,fromSupplement?expandedWizardBookScope:undefined),
  ];
  const sourceKey=existing?.sourceKey??wizardLevelSourceKey(event.key);
  if(!existing){
   if(graph.spells.some(source=>source.catalogId===catalogId&&source.sourceKey===sourceKey)) {
    throw new AppError(409,'Выбранный ключ уже связан с другим источником заклинания');
   }
   addSources.push({catalogId,sourceKey,classKey:event.classKey,state:'book'});
  }
  if(!saved.has(catalogId))addCards.push(card);
  return {catalogId,sourceKey,warnings};
 });
 if(graph.spells.length+addSources.length>3000)throw new AppError(409,'В истории уже 3000 источников заклинаний');
 const warnings=[];
 if(!bookChoice)warnings.push('book-choice-unverified');
 else if(selection.length!==bookChoice.count)warnings.push('book-choice-count');
 const review={maximumCircle,choices,warnings,...(expanded?{scope:expandedWizardBookScope}:{})};
 return {review,addCards,addSources};
}

export function validateWizardLearningReview(review,event,newClass,sources) {
 const choices=review?.choices;
 const rule=event&&wizardBookChoice({before:event.classBefore,after:event.classAfter},event.heroBefore);
 if(!event||newClass?.classId!=='wizard'||newClass.confirmed!==1||newClass.level<event.classAfter||
   !exact(review,['maximumCircle','choices','warnings',...(Object.hasOwn(review??{},'scope')?['scope']:[])])||
   (Object.hasOwn(review,'scope')&&review.scope!==expandedWizardBookScope)||
   review.maximumCircle!==(rule?.maximumCircle??null)||
   !Array.isArray(choices)||choices.length>8||new Set(choices.map(choice=>choice?.catalogId)).size!==choices.length||
   !Array.isArray(review.warnings)||review.warnings.length>1||
   !isCorrectBookWarning(review,rule)||choices.some(choice=>
    !exact(choice,['catalogId','sourceKey','warnings'])||!catalogId(choice.catalogId)||
    !Array.isArray(choice.warnings)||new Set(choice.warnings).size!==choice.warnings.length||
    choice.warnings.some(warning=>!warningCodes.includes(warning))||
    !sources.some(source=>source.catalogId===choice.catalogId&&source.sourceKey===choice.sourceKey&&
     source.classKey===event.classKey&&bookStates.includes(source.state))))throw new Error('Invalid Wizard learning review');
}

function isCorrectBookWarning({choices,warnings},rule) {
 const expected=!rule?'book-choice-unverified':choices.length!==rule.count?'book-choice-count':undefined;
 return warnings[0]===expected;
}
