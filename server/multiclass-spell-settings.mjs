import {isDeepStrictEqual} from 'node:util';
import {AppError} from './state.mjs';
import {isReviewedCatalogEntry} from './catalog.mjs';
import {classPreparationFacts,classPreparesSpells,isOrdinaryClassSpellState,isThirdCastingSubclass} from './multiclass-spellcasting.mjs';
import {archetypeSchoolWarning,classLearningListWarning,classListWarning,isThirdCaster,projectSpellKnowledge,thirdCasterOriginScope} from './multiclass-class-learning.mjs';
import {confirmedClassRows} from './multiclass-preview.mjs';
import {isArtificerSpecialtyId} from './multiclass-subclasses.mjs';
import {reconciledSpecialtySourceKey,specialtySupportsSpell} from './class-artificer-specialty-spells.mjs';
import {legacySubclassSupportsSpell,multiclassSpellSources} from './multiclass-spell-sources.mjs';
import {reconciledLegacySubclassKey} from './multiclass-subclass-progression.mjs';

const fields=['version','mutationId','characterId','expectedRevision','catalogId','classKey','sourceKey','state'];
const id=value=>typeof value==='string'&&/^[a-zA-Z0-9-]{8,80}$/u.test(value);
const key=value=>typeof value==='string'&&value.length<=120&&value.trim().length>0;
const states=['known','prepared','always-prepared','book'];
const schoolWarnings=['outside-archetype-schools','archetype-school-origin-unconfirmed'];
const warningCodes=['spell-card-unconfirmed','class-spellcasting-unconfirmed','book-requires-manual-review',
 'above-own-class-circle','prepared-limit-exceeded',classListWarning,...schoolWarnings];
const exact=(value,fields)=>value&&typeof value==='object'&&!Array.isArray(value)&&
 Object.keys(value).length===fields.length&&fields.every(field=>Object.hasOwn(value,field));
const decisionKey=(catalogId,sourceKey)=>JSON.stringify([catalogId,sourceKey]);
const validNote=note=>typeof note==='string'&&note.length<=200&&!/[\u0000-\u001f\u007f]/u.test(note);

export const usesSpellListAgreements=rows=>rows?.some(({agreement:{scope}})=>
 !Object.hasOwn(scope,'archetypeClassId')&&scope.codes.includes(classListWarning))===true;
export function usesWarlockListAgreements(rows,classes){
 const warlock=classes.find(row=>row.confirmed===1&&row.classId==='warlock');
 return Boolean(warlock&&rows?.some(({agreement:{scope}})=>
  scope.classKey===warlock.key&&scope.codes.includes(classListWarning)));
}
export const usesArchetypeSourceAgreements=rows=>rows?.some(({agreement:{scope}})=>
 Object.hasOwn(scope,'archetypeClassId'))===true;
export const usesArchetypeSchoolAgreements=rows=>rows?.some(row=>row.agreement.scope.codes.some(code=>schoolWarnings.includes(code)))===true;

function validSchoolScope(scope,classId){
 const codes=scope.codes.filter(code=>schoolWarnings.includes(code));
 if(!codes.length)return !Object.hasOwn(scope,'school');
 const school=scope.school;
 return codes.length===1&&(scope.state==='known'||Object.hasOwn(scope,'archetypeClassId'))&&scope.spellLevel>0&&
  exact(school,['classId','spellSchool','origin'])&&school.classId===classId&&
  ['restricted','unconfirmed'].includes(school.origin)&&
  archetypeSchoolWarning(school.classId,school.spellSchool,school.origin)===codes[0];
}

function validClassListScope(scope,classId){
 const hasListWarning=scope.codes.includes(classListWarning);
 if(Object.hasOwn(scope,'archetypeClassId')){
  return scope.archetypeClassId===classId&&isThirdCaster(classId)&&isOrdinaryClassSpellState(scope.state)&&
   scope.spellLevel!==null&&(hasListWarning||scope.state!=='known'&&scope.codes.some(code=>schoolWarnings.includes(code)));
 }
 if(!hasListWarning)return true;
 if(classId==='warlock')return scope.spellLevel!==null&&isOrdinaryClassSpellState(scope.state);
 return scope.state==='prepared'&&scope.spellLevel>0&&classPreparesSpells(classId);
}

export function normalizeMulticlassSpellAgreements(rows,{spells,classes}) {
 if(!Array.isArray(rows)||!rows.length||rows.length>3000)throw new Error('Invalid spell agreements');
 const byKey=new Map(spells.map(row=>[decisionKey(row.catalogId,row.sourceKey),row]));
 const classIds=new Map(classes.filter(row=>row.confirmed===1).map(row=>[row.key,row.classId]));
 const seen=new Set();
 return rows.map(({catalogId,sourceKey,agreement,...extra})=>{
  const key=decisionKey(catalogId,sourceKey),row=byKey.get(key);
  const scope=agreement?.scope;
  if(Object.keys(extra).length||!row||seen.has(key)||!exact(agreement,['note','scope'])||!validNote(agreement.note)||
    !exact(scope,['classKey','state','spellLevel','circle','prepared','codes',
     ...['school','archetypeClassId'].filter(field=>Object.hasOwn(scope??{},field))])||
    scope.classKey!==row.classKey||!states.includes(scope.state)||
    ![scope.spellLevel,scope.circle].every(level=>level===null||Number.isSafeInteger(level)&&level>=0&&level<=9)||
    !(scope.prepared===null||exact(scope.prepared,['limit','count'])&&
      [scope.prepared.limit,scope.prepared.count].every(number=>Number.isSafeInteger(number)&&number>=0&&number<=3000))||
    !Array.isArray(scope.codes)||new Set(scope.codes).size!==scope.codes.length||
    scope.codes.some(code=>!warningCodes.includes(code)))throw new Error('Invalid spell agreement scope');
  const classId=classIds.get(row.classKey);
  const above=scope.codes.includes('above-own-class-circle');
  const exceeds=scope.codes.includes('prepared-limit-exceeded');
  if((above?!(scope.spellLevel>scope.circle&&scope.circle!==null):scope.circle!==null)||
    (exceeds?!(scope.prepared?.limit>=1&&scope.prepared.count>scope.prepared.limit):scope.prepared!==null)||
    scope.codes.includes('spell-card-unconfirmed')!==(scope.spellLevel===null)||
    scope.codes.includes('book-requires-manual-review')&&scope.state!=='book'||!validSchoolScope(scope,classId)||
    !validClassListScope(scope,classId)){
   throw new Error('Invalid spell agreement conditions');
  }
  seen.add(key);
  return {catalogId,sourceKey,agreement:{note:agreement.note,
   scope:{...scope,prepared:scope.prepared?{limit:scope.prepared.limit,count:scope.prepared.count}:null,
    codes:warningCodes.filter(code=>scope.codes.includes(code))}}};
 }).sort((a,b)=>{
  const left=decisionKey(a.catalogId,a.sourceKey),right=decisionKey(b.catalogId,b.sourceKey);
  return left<right?-1:left>right?1:0;
 });
}

export function validateMulticlassSpellSettings(input) {
 const withAgreement=Object.hasOwn(input??{},'agreement'),withSpecialty=Object.hasOwn(input??{},'specialtyId');
 const withLegacyStep=Object.hasOwn(input??{},'legacySubclassEventKey');
 const keys=[...fields,...(withAgreement?['agreement']:[]),...(withSpecialty?['specialtyId']:[]),
  ...(withLegacyStep?['legacySubclassEventKey']:[])];
 if(!exact(input,keys)||input.version!==1||!id(input.characterId)||!id(input.mutationId)||
   !Number.isSafeInteger(input.expectedRevision)||input.expectedRevision<0||
   typeof input.catalogId!=='string'||!/^[a-z0-9][a-z0-9:._-]{2,119}$/u.test(input.catalogId)||!key(input.classKey)||
   !(input.sourceKey===null||key(input.sourceKey))||!(states.includes(input.state)||input.state===null&&input.sourceKey!==null)||
   withSpecialty&&(input.state!=='always-prepared'||input.sourceKey!==null||!isArtificerSpecialtyId(input.specialtyId))||
   withLegacyStep&&(withSpecialty||input.state!=='always-prepared'||input.sourceKey!==null||!id(input.legacySubclassEventKey))) {
  throw new AppError(422,'Выбери класс, заклинание и его статус');
 }
 if(withAgreement&&input.agreement!==null&&
   (input.state===null||!exact(input.agreement,['note'])||!validNote(input.agreement.note))) {
  throw new AppError(422,'Запиши согласование мастера и пояснение до 200 символов');
 }
 return {...Object.fromEntries(fields.map(field=>[field,input[field]])),...(withSpecialty?{specialtyId:input.specialtyId}:{}),
  ...(withLegacyStep?{legacySubclassEventKey:input.legacySubclassEventKey}:{}),
  ...(withAgreement?{agreement:input.agreement===null?null:{note:input.agreement.note.trim()}}:{})};
}

export function classSpellSourceKey(settings) {
 if(settings.sourceKey!==null)return settings.sourceKey;
 if(settings.specialtyId)return reconciledSpecialtySourceKey(settings.specialtyId);
 if(settings.legacySubclassEventKey)return reconciledLegacySubclassKey(settings.legacySubclassEventKey);
 return 'source-'+settings.mutationId;
}

export function checkMulticlassSpellSettings(snapshot,graph,settings) {
 if(!snapshot.characterSheet||!graph.classes.some(row=>row.key===settings.classKey)) {
  throw new AppError(409,'Выбранный класс отсутствует на листе героя');
 }
 const sourceKey=classSpellSourceKey(settings);
 const existing=graph.spells.find(row=>row.catalogId===settings.catalogId&&row.sourceKey===sourceKey);
 if(settings.sourceKey!==null&&existing?.classKey!==settings.classKey||settings.sourceKey===null&&existing) {
  throw new AppError(409,'Источник заклинания изменился или принадлежит другому классу');
 }
 if(existing&&(settings.state===null||settings.state==='always-prepared')&&
   graph.eventReviews?.some(({review})=>review.book?.choices.some(choice=>
    choice.catalogId===existing.catalogId&&choice.sourceKey===existing.sourceKey))) {
  throw new AppError(409,'Этот источник сохранён в ступени Волшебника. Можно изменить подготовку книги');
 }
 if(!existing&&graph.spells.length>=3000)throw new AppError(409,'В истории уже 3000 источников заклинаний');
}

function classPreparationListWarning(snapshot,graph,{catalogId,classKey,state},classId,spellLevel){
 if(state!=='prepared'||!Number.isSafeInteger(spellLevel)||spellLevel<1||!classPreparesSpells(classId)||
   !classLearningListWarning(classId,catalogId)||specialtySupportsSpell(graph,classKey,catalogId))return null;

 return legacySubclassSupportsSpell(snapshot,graph,classKey,catalogId)?null:classListWarning;
}

export function classSpellSourceListReview(snapshot,graph,source,owner,card){
 if(!owner||!card)return null;
 const {classId,subclassId,level}=owner;
 const spellLevel=card.spell.level;
 const preparation=classPreparationListWarning(snapshot,graph,source,classId,spellLevel);
 if(preparation)return {codes:[preparation]};
 if(!isOrdinaryClassSpellState(source.state))return null;
 if(classId==='warlock'){
  const list=classLearningListWarning(classId,source.catalogId,{snapshot,graph,classKey:source.classKey});
  return list?{codes:[list]}:null;
 }
 if(level<3||!isThirdCastingSubclass(classId,subclassId))return null;

 const list=classLearningListWarning(classId,source.catalogId);
 const codes=list?[list]:[];
 const origin=spellLevel>0?thirdCasterOriginScope(graph,source.classKey,snapshot.characterSheet.level,source):null;
 const spellSchool=card.spell.school;
 const school=origin&&archetypeSchoolWarning(classId,spellSchool,origin);
 if(school)codes.push(school);
 if(!codes.length)return null;
 return {codes,...(school?{school:{classId,spellSchool,origin}}:{}),
  ...(list||source.state!=='known'?{archetypeClassId:classId}:{})};
}

export function projectClassSpellSettings(snapshot,graph) {
 const sources=multiclassSpellSources(snapshot,graph);
 const savedIds=new Set(sources.map(row=>row.catalogId));
 const checked=new Map(snapshot.spellbook.filter(row=>savedIds.has(row.catalogId)&&isReviewedCatalogEntry(row.entry))
  .map(row=>[row.catalogId,row.entry]));
 const leveled=sources.map(row=>({...row,spellLevel:checked.get(row.catalogId)?.spell.level}));
 const classes=confirmedClassRows(snapshot,graph);
 const knowledge=projectSpellKnowledge(classes,leveled,graph,snapshot);
 const facts=new Map(),preparation=[];
 for(const row of classes) {
  const prepared=classPreparationFacts(row,leveled,snapshot.characterStats?.abilities);
  if(!prepared)continue;
  facts.set(row.key,{owner:row,...prepared});
  const {totals}=prepared;
  if(classPreparesSpells(row.classId)||totals.ordinaryPrepared||totals.alwaysPrepared)preparation.push({classKey:row.key,...totals});
 }
 const scopes=new Map();
 const warnings=leveled.flatMap(({catalogId,classKey,sourceKey,state,spellLevel})=>{
  const own=facts.get(classKey),codes=[];
  if(spellLevel===undefined)codes.push('spell-card-unconfirmed');
  if(!own)codes.push('class-spellcasting-unconfirmed');
  if(state==='book'&&own&&own.owner.classId!=='wizard')codes.push('book-requires-manual-review');
  if(own&&spellLevel>own.circle)codes.push('above-own-class-circle');
  if(state==='prepared'&&spellLevel>0&&own?.totals.overLimit>0)codes.push('prepared-limit-exceeded');
  const listReview=classSpellSourceListReview(snapshot,graph,{catalogId,classKey,sourceKey,state},own?.owner,checked.get(catalogId));
  if(listReview)codes.push(...listReview.codes);
  const prepared=codes.includes('prepared-limit-exceeded')?{limit:own.totals.limit,count:own.totals.ordinaryPrepared}:null;
  const circle=codes.includes('above-own-class-circle')?own.circle:null;
  scopes.set(decisionKey(catalogId,sourceKey),{classKey,state,spellLevel:spellLevel??null,circle,prepared,codes,
   ...(listReview?.school?{school:listReview.school}:{}),
   ...(listReview?.archetypeClassId?{archetypeClassId:listReview.archetypeClassId}:{})});
  return codes.length?[{catalogId,sourceKey,codes}]:[];
 });
 const agreements=(graph.spellAgreements??[]).map(({catalogId,sourceKey,agreement})=>({
  catalogId,sourceKey,...agreement,applies:isDeepStrictEqual(agreement.scope,scopes.get(decisionKey(catalogId,sourceKey))),
 }));
 return {warnings,preparation,knowledge,agreements,scopes};
}

export function prepareMulticlassSpellAgreement(snapshot,graph,settings) {
 if(settings.agreement===null)return null;
 const {scopes}=projectClassSpellSettings(snapshot,graph);
 const scope=scopes.get(decisionKey(settings.catalogId,classSpellSourceKey(settings)));
 if(!scope)throw new AppError(409,'Источник заклинания изменился');
 return {note:settings.agreement.note,scope};
}
