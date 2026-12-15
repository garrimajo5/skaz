import {isDeepStrictEqual} from 'node:util';
import {AppError} from './state.mjs';
import {isReviewedCatalogEntry} from './catalog.mjs';
import {classSpellcastingFacts,countClassPreparation,multiclassPreparationLimit} from './multiclass-spellcasting.mjs';
import {confirmedClassRows} from './multiclass-preview.mjs';

const fields=['version','mutationId','characterId','expectedRevision','catalogId','classKey','sourceKey','state'];
const id=value=>typeof value==='string'&&/^[a-zA-Z0-9-]{8,80}$/u.test(value);
const key=value=>typeof value==='string'&&value.length<=120&&value.trim().length>0;
const states=['known','prepared','always-prepared','book'];
const warningCodes=['spell-card-unconfirmed','class-spellcasting-unconfirmed','book-requires-manual-review',
 'above-own-class-circle','prepared-limit-exceeded'];
const exact=(value,fields)=>value&&typeof value==='object'&&!Array.isArray(value)&&
 Object.keys(value).length===fields.length&&fields.every(field=>Object.hasOwn(value,field));
const decisionKey=(catalogId,sourceKey)=>JSON.stringify([catalogId,sourceKey]);
const validNote=note=>typeof note==='string'&&note.length<=200&&!/[\u0000-\u001f\u007f]/u.test(note);

export function normalizeMulticlassSpellAgreements(rows,sources) {
 if(!Array.isArray(rows)||!rows.length||rows.length>3000)throw new Error('Invalid spell agreements');
 const byKey=new Map(sources.map(row=>[decisionKey(row.catalogId,row.sourceKey),row]));
 const seen=new Set();
 return rows.map(({catalogId,sourceKey,agreement,...extra})=>{
  const key=decisionKey(catalogId,sourceKey),row=byKey.get(key);
  const scope=agreement?.scope;
  if(Object.keys(extra).length||!row||seen.has(key)||!exact(agreement,['note','scope'])||!validNote(agreement.note)||
    !exact(scope,['classKey','state','spellLevel','circle','prepared','codes'])||
    scope.classKey!==row.classKey||!states.includes(scope.state)||
    ![scope.spellLevel,scope.circle].every(level=>level===null||Number.isSafeInteger(level)&&level>=0&&level<=9)||
    !(scope.prepared===null||exact(scope.prepared,['limit','count'])&&
      [scope.prepared.limit,scope.prepared.count].every(number=>Number.isSafeInteger(number)&&number>=0&&number<=3000))||
    !Array.isArray(scope.codes)||new Set(scope.codes).size!==scope.codes.length||
    scope.codes.some(code=>!warningCodes.includes(code)))throw new Error('Invalid spell agreement scope');
  const above=scope.codes.includes('above-own-class-circle');
  const exceeds=scope.codes.includes('prepared-limit-exceeded');
  if((above?!(scope.spellLevel>scope.circle&&scope.circle!==null):scope.circle!==null)||
    (exceeds?!(scope.prepared?.limit>=1&&scope.prepared.count>scope.prepared.limit):scope.prepared!==null)||
    scope.codes.includes('spell-card-unconfirmed')!==(scope.spellLevel===null)||
    scope.codes.includes('book-requires-manual-review')&&scope.state!=='book')throw new Error('Invalid spell agreement conditions');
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
 const withAgreement=Object.hasOwn(input??{},'agreement');
 const keys=withAgreement?[...fields,'agreement']:fields;
 if(!exact(input,keys)||input.version!==1||!id(input.characterId)||!id(input.mutationId)||
   !Number.isSafeInteger(input.expectedRevision)||input.expectedRevision<0||
   typeof input.catalogId!=='string'||!/^[a-z0-9][a-z0-9:._-]{2,119}$/u.test(input.catalogId)||!key(input.classKey)||
   !(input.sourceKey===null||key(input.sourceKey))||!(states.includes(input.state)||input.state===null&&input.sourceKey!==null)) {
  throw new AppError(422,'Выбери класс, заклинание и его статус');
 }
 if(withAgreement&&input.agreement!==null&&
   (input.state===null||!exact(input.agreement,['note'])||!validNote(input.agreement.note))) {
  throw new AppError(422,'Запиши согласование мастера и пояснение до 200 символов');
 }
 return {...Object.fromEntries(fields.map(field=>[field,input[field]])),
  ...(withAgreement?{agreement:input.agreement===null?null:{note:input.agreement.note.trim()}}:{})};
}

export function classSpellSourceKey(settings) {
 return settings.sourceKey??'source-'+settings.mutationId;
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

export function projectClassSpellSettings(snapshot,graph) {
 const sources=graph.spells;
 if(!sources.length)return {warnings:[],preparation:[],agreements:[],scopes:new Map()};
 const savedIds=new Set(sources.map(row=>row.catalogId));
 const checked=new Map(snapshot.spellbook.filter(row=>savedIds.has(row.catalogId)&&isReviewedCatalogEntry(row.entry))
  .map(row=>[row.catalogId,row.entry.spell.level]));
 const leveled=sources.map(row=>({...row,spellLevel:checked.get(row.catalogId)}));
 const facts=new Map(),preparation=[];
 for(const row of confirmedClassRows(snapshot,graph)) {
  const rules=row.confirmed===1?classSpellcastingFacts(row):null;
  if(!rules?.ability)continue;
  const circle=rules.pact?.circle??rules.slots?.findLastIndex(count=>count>0)+1;
  const score=snapshot.characterStats?.abilities[rules.ability];
  const limit=multiclassPreparationLimit(row.classId,row.level,score);
  const totals=countClassPreparation(leveled,row.key,circle,limit);
  facts.set(row.key,{classId:row.classId,circle,totals});
  if(limit!==null||totals.ordinaryPrepared||totals.alwaysPrepared)preparation.push({classKey:row.key,...totals});
 }
 const scopes=new Map();
 const warnings=leveled.flatMap(({catalogId,classKey,sourceKey,state,spellLevel})=>{
  const own=facts.get(classKey),codes=[];
  if(spellLevel===undefined)codes.push('spell-card-unconfirmed');
  if(!own)codes.push('class-spellcasting-unconfirmed');
  if(state==='book'&&own&&own.classId!=='wizard')codes.push('book-requires-manual-review');
  if(own&&spellLevel>own.circle)codes.push('above-own-class-circle');
  if(state==='prepared'&&spellLevel>0&&own?.totals.overLimit>0)codes.push('prepared-limit-exceeded');
  const prepared=codes.includes('prepared-limit-exceeded')?{limit:own.totals.limit,count:own.totals.ordinaryPrepared}:null;
  const circle=codes.includes('above-own-class-circle')?own.circle:null;
  scopes.set(decisionKey(catalogId,sourceKey),{classKey,state,spellLevel:spellLevel??null,circle,prepared,codes});
  return codes.length?[{catalogId,sourceKey,codes}]:[];
 });
 const agreements=(graph.spellAgreements??[]).map(({catalogId,sourceKey,agreement})=>({
  catalogId,sourceKey,...agreement,applies:isDeepStrictEqual(agreement.scope,scopes.get(decisionKey(catalogId,sourceKey))),
 }));
 return {warnings,preparation,agreements,scopes};
}

export function prepareMulticlassSpellAgreement(snapshot,graph,settings) {
 if(settings.agreement===null)return null;
 const {scopes}=projectClassSpellSettings(snapshot,graph);
 const scope=scopes.get(decisionKey(settings.catalogId,classSpellSourceKey(settings)));
 if(!scope)throw new AppError(409,'Источник заклинания изменился');
 return {note:settings.agreement.note,scope};
}
