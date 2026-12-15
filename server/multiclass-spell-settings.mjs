import {AppError} from './state.mjs';
import {isReviewedCatalogEntry} from './catalog.mjs';
import {classSpellcastingFacts,countClassPreparation,multiclassPreparationLimit} from './multiclass-spellcasting.mjs';
import {confirmedClassRows} from './multiclass-preview.mjs';

const fields=['version','mutationId','characterId','expectedRevision','catalogId','classKey','sourceKey','state'];
const id=value=>typeof value==='string'&&/^[a-zA-Z0-9-]{8,80}$/u.test(value);
const key=value=>typeof value==='string'&&value.length<=120&&value.trim().length>0;
const states=['known','prepared','always-prepared','book'];

export function validateMulticlassSpellSettings(input) {
 if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).length!==fields.length||
   !fields.every(field=>Object.hasOwn(input,field))||input.version!==1||!id(input.characterId)||!id(input.mutationId)||
   !Number.isSafeInteger(input.expectedRevision)||input.expectedRevision<0||
   typeof input.catalogId!=='string'||!/^[a-z0-9][a-z0-9:._-]{2,119}$/u.test(input.catalogId)||!key(input.classKey)||
   !(input.sourceKey===null||key(input.sourceKey))||!(states.includes(input.state)||input.state===null&&input.sourceKey!==null)) {
  throw new AppError(422,'Выбери класс, заклинание и его статус');
 }
 return Object.fromEntries(fields.map(field=>[field,input[field]]));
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
 if(!existing&&graph.spells.length>=3000)throw new AppError(409,'В истории уже 3000 источников заклинаний');
}

export function projectClassSpellSettings(snapshot,graph) {
 const sources=graph.spells;
 if(!sources.length)return {warnings:[],preparation:[]};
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
 const warnings=leveled.flatMap(({catalogId,classKey,sourceKey,state,spellLevel})=>{
  const own=facts.get(classKey),codes=[];
  if(spellLevel===undefined)codes.push('spell-card-unconfirmed');
  if(!own)codes.push('class-spellcasting-unconfirmed');
  if(state==='book'&&own&&own.classId!=='wizard')codes.push('book-requires-manual-review');
  if(own&&spellLevel>own.circle)codes.push('above-own-class-circle');
  if(state==='prepared'&&spellLevel>0&&own?.totals.overLimit>0)codes.push('prepared-limit-exceeded');
  return codes.length?[{catalogId,sourceKey,codes}]:[];
 });
 return {warnings,preparation};
}
