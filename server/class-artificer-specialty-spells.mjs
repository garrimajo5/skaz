import {isReviewedCatalogEntry} from './catalog.mjs';
import {AppError} from './state.mjs';

const artillerist='artificer-artillerist';
const srd=name=>'srd51:2014:spell:'+name;
const phb=name=>'phb:2014:spell:'+name;
const classLevels=[3,5,9,13,17];

// Tasha's Cauldron of Everything, pp. 14–19. The rows use Artificer class levels.
const spellTables=new Map([
 ['artificer-alchemist',[
  [srd('healing-word'),phb('ray-of-sickness')],
  [srd('flaming-sphere'),srd('acid-arrow')],
  [srd('gaseous-form'),srd('mass-healing-word')],
  [srd('blight'),srd('death-ward')],
  [srd('cloudkill'),srd('raise-dead')],
 ]],
 ['artificer-armorer',[
  [srd('magic-missile'),srd('thunderwave')],
  [srd('mirror-image'),srd('shatter')],
  [srd('hypnotic-pattern'),srd('lightning-bolt')],
  [srd('fire-shield'),srd('greater-invisibility')],
  [srd('passwall'),srd('wall-of-force')],
 ]],
 [artillerist,[
  [srd('shield'),srd('thunderwave')],
  [srd('scorching-ray'),srd('shatter')],
  [srd('fireball'),srd('wind-wall')],
  [srd('ice-storm'),srd('wall-of-fire')],
  [srd('cone-of-cold'),srd('wall-of-force')],
 ]],
 ['artificer-battle-smith',[
  [srd('shield'),srd('heroism')],
  [srd('branding-smite'),srd('warding-bond')],
  [phb('aura-of-vitality'),phb('conjure-barrage')],
  [phb('aura-of-purity'),srd('fire-shield')],
  [phb('banishing-smite'),srd('mass-cure-wounds')],
 ]],
].map(([subclassId,rows])=>[subclassId,rows.flatMap((spells,index)=>
 spells.map(catalogId=>({threshold:classLevels[index],level:index+1,catalogId})))]));
const keys=new Map([...spellTables.keys()].map(subclassId=>{
 const suffix=subclassId.slice('artificer-'.length);
 const baseline=subclassId===artillerist?'class-specialty-v12-artillerist':'class-specialty-v14-'+suffix;
 const step=subclassId===artillerist?'class-specialty-v13-artillerist-':baseline+'-';
 return [subclassId,{baseline,step,reconciled:'class-specialty-v14-confirmed-'+suffix}];
}));

export function specialtySourceIdentity(key){
 if(typeof key!=='string')return null;
 for(const [subclassId,{baseline,step,reconciled}] of keys){
  if(key===reconciled)return {subclassId,eventKey:null,reconciled:true};
  if(key===baseline)return {subclassId,eventKey:null};
  if(key.startsWith(step))return {subclassId,eventKey:key.slice(step.length)};
 }
 return null;
}

export function usesExpandedSpecialtySpells(graph){
 return graph.spells?.some(row=>{
  const origin=specialtySourceIdentity(row.sourceKey);
  return origin&&(origin.reconciled||origin.subclassId!==artillerist);
 })===true||graph.eventReviews?.some(({review})=>
  spellTables.has(review?.specialtySpells?.subclassId)&&review.specialtySpells.subclassId!==artillerist)===true;
}

export const reconciledSpecialtySourceKey=subclassId=>keys.get(subclassId).reconciled;

function specialtySourceKey(subclassId,eventKey){
 const {baseline,step}=keys.get(subclassId);
 return eventKey===null?baseline:step+eventKey;
}

const available=(subclassId,level)=>spellTables.get(subclassId)?.filter(row=>row.threshold<=level)??[];
export function specialtySpellThreshold(subclassId,catalogId){
 return spellTables.get(subclassId)?.find(row=>row.catalogId===catalogId)?.threshold??null;
}

function specialistClass(graph){
 const choice=graph?.subclasses?.find(row=>spellTables.has(row.subclassId)&&row.origin==='confirmed');
 const row=graph?.classes.find(row=>row.key===choice?.classKey&&row.classId==='artificer'&&row.confirmed===1);
 return row?{...row,subclassId:choice.subclassId}:null;
}

export function specialtySupportsSpell(graph,classKey,catalogId){
 const specialist=specialistClass(graph);
 return Boolean(specialist?.key===classKey&&available(specialist.subclassId,specialist.level)
  .some(rule=>rule.catalogId===catalogId));
}

export function isSpecialtySpellOrigin(row,graph){
 const specialist=specialistClass(graph),origin=specialtySourceIdentity(row?.sourceKey);
 return !!specialist&&origin?.subclassId===specialist.subclassId&&row.state==='always-prepared'&&specialist.key===row.classKey&&
  available(specialist.subclassId,specialist.level).some(rule=>rule.catalogId===row.catalogId);
}

function hasSpecialtySpell(graph,classKey,subclassId,catalogId){
 return graph.spells.some(row=>row.classKey===classKey&&row.catalogId===catalogId&&row.state==='always-prepared'&&
  specialtySourceIdentity(row.sourceKey)?.subclassId===subclassId);
}

function reviewedSpecialtyCard(rule,owned,lookup){
 const entry=owned.get(rule.catalogId)??lookup?.(rule.catalogId);
 return entry?.spell?.level===rule.level&&isReviewedCatalogEntry(entry)?entry:null;
}

export function projectSpecialtyReconciliation(snapshot,graph,lookup){
 const specialist=specialistClass(graph);
 if(!specialist)return null;
 const {key:classKey,subclassId,level}=specialist;
 const owned=new Map(snapshot.spellbook.map(row=>[row.catalogId,row.entry]));
 const missing=available(subclassId,level).filter(rule=>!hasSpecialtySpell(graph,classKey,subclassId,rule.catalogId))
  .map(rule=>{
   const card=reviewedSpecialtyCard(rule,owned,lookup);
   return {...rule,available:!!card,...(card?{name:{ru:card.name.ru,en:card.name.en}}:{})};
  });
 return missing.length?{classKey,subclassId,missing}:null;
}

export function confirmSpecialtySpell(snapshot,graph,{classKey,specialtyId,catalogId},lookup){
 const specialist=specialistClass(graph);
 const rule=available(specialtyId,specialist?.level).find(row=>row.catalogId===catalogId);
 if(!rule||specialist.key!==classKey||specialist.subclassId!==specialtyId){
  throw new AppError(422,'Заклинание пока недоступно из подтверждённой специальности. Можно сохранить отдельную ручную отметку');
 }
 if(hasSpecialtySpell(graph,classKey,specialtyId,catalogId))throw new AppError(409,'Источник специальности уже сохранён');
 const owned=new Map(snapshot.spellbook.map(row=>[row.catalogId,row.entry]));
 if(!reviewedSpecialtyCard(rule,owned,lookup))throw new AppError(409,'Сначала сверь карточку заклинания 2014');
}

export function planSpecialtyPreparation(snapshot,previous,next,characterLevel,lookup,eventKey=null){
 // An initial confirmation needs only the independently confirmed Artificer level.
 if(characterLevel!==null&&(!Number.isSafeInteger(characterLevel)||characterLevel<1||characterLevel>20||
   next.classes.some(row=>row.confirmed!==1||!Number.isSafeInteger(row.level))||
   next.classes.reduce((sum,row)=>sum+row.level,0)!==characterLevel))return null;
 const specialist=specialistClass(next);
 if(!specialist)return null;
 const {key:classKey,level,subclassId}=specialist;
 const old=specialistClass(previous);
 const before=old?.key===classKey&&old.subclassId===subclassId?old.level:0;
 const gained=available(subclassId,level).filter(rule=>rule.threshold>before);
 if(!gained.length)return null;

 const sourceKey=specialtySourceKey(subclassId,eventKey);
 const owned=new Map(snapshot.spellbook.map(row=>[row.catalogId,row.entry]));
 const addCards=[],addSources=[],grants=[],unavailable=[];
 for(const rule of gained){
  const key=rule.catalogId;
  const entry=reviewedSpecialtyCard(rule,owned,lookup);
  const existing=next.spells.find(row=>row.catalogId===key&&row.sourceKey===sourceKey);
  const reason=existing?'spell-origin-conflict':
   !entry?'spell-card-unconfirmed':
   !owned.has(key)&&owned.size+addCards.length>=1000?'spellbook-capacity':
   next.spells.length+addSources.length>=3000?'spell-source-capacity':null;
  if(reason){
   unavailable.push({...rule,reason});
   continue;
  }
  if(!owned.has(key))addCards.push(entry);
  addSources.push({catalogId:key,sourceKey,classKey,state:'always-prepared'});
  grants.push({...rule,sourceKey});
 }
 return {addCards,addSources,review:{subclassId,grants,unavailable}};
}

const unavailableReasons=new Set(['spell-origin-conflict','spell-card-unconfirmed','spellbook-capacity','spell-source-capacity']);
const fields=(value,keys)=>value!==null&&typeof value==='object'&&!Array.isArray(value)&&
 Object.keys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key));

export function validateSpecialtySpellReview(review,{event,newClass,subclasses,specialtyChoice}={}){
 const subclassId=review?.subclassId;
 if(!event||event.heroAfter>20||newClass?.classId!=='artificer'||newClass.key!==event.classKey||
   !spellTables.has(subclassId)||
   !subclasses?.some(row=>row.classKey===event.classKey&&row.subclassId===subclassId&&row.origin==='confirmed')||
   !fields(review,['subclassId','grants','unavailable'])||
   !Array.isArray(review.grants)||!Array.isArray(review.unavailable))throw new Error('Invalid specialty spell review');
 const before=specialtyChoice?.newlyConfirmed?0:event.classBefore;
 const sourceKey=specialtySourceKey(subclassId,specialtyChoice?.newlyConfirmed?event.key:null);
 const eligible=available(subclassId,event.classAfter).filter(rule=>rule.threshold>before);
 const rules=new Map(eligible.map(rule=>[rule.catalogId,rule]));
 const validate=(row,isGrant)=>{
  const rule=rules.get(row?.catalogId);
  if(!rule||!fields(row,['catalogId','threshold','level',isGrant?'sourceKey':'reason'])||
    row.threshold!==rule.threshold||row.level!==rule.level||
    (isGrant?row.sourceKey!==sourceKey:!unavailableReasons.has(row.reason))){
   throw new Error('Invalid specialty spell eligibility');
  }
  rules.delete(row.catalogId);
 };
 for(const row of review.grants)validate(row,true);
 for(const row of review.unavailable)validate(row,false);
 if(!eligible.length||rules.size)throw new Error('Missing specialty spell eligibility');
}
