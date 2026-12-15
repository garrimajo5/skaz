import { AppError } from './state.mjs';
import { classProgression, recognizedSheetClass } from './class-progression.mjs';
import { classSpellcastingFacts } from './multiclass-spellcasting.mjs';

const idPattern=/^[a-zA-Z0-9-]{8,80}$/u;
const linkFields=['version','mutationId','expectedRevision','characterId','classId','confirmed'];
const validId=value=>typeof value==='string'&&idPattern.test(value);
const canonicalId=value=>typeof value==='string'&&recognizedSheetClass(value)?.slug===value;

export const legacyMulticlassClassKey=classId=>'legacy-'+classId;

export function validateMulticlassLegacyLink(value) {
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length!==linkFields.length||
   linkFields.some(field=>!Object.hasOwn(value,field))||value.version!==1||value.confirmed!==true||
   !validId(value.mutationId)||!validId(value.characterId)||!canonicalId(value.classId)||
   !Number.isSafeInteger(value.expectedRevision)||value.expectedRevision<0) {
  throw new AppError(422,'Подтверди один записанный класс для текущей версии героя');
 }
 return Object.fromEntries(linkFields.map(field=>[field,value[field]]));
}

/**
 * After ledger validation, copy only recorded level steps and their origins.
 * The old single-class ledger says nothing about character creation order.
 */
export function buildLegacyMulticlassGraph({advancement,characterSheet},classId,classKey=legacyMulticlassClassKey(classId)) {
 if(!advancement)return null;
 if(advancement.classId!==classId||recognizedSheetClass(characterSheet?.className)?.slug!==classId||
   characterSheet.level!==advancement.level) {
  throw new AppError(409,'Подтверждённый класс не совпадает с историей повышения');
 }
 const events=[],feats=[];
 for(const {level,feat} of advancement.events) {
  const key='legacy-level-'+level;
  events.push({key,classKey,classBefore:level-1,classAfter:level,heroBefore:level-1,heroAfter:level});
  if(feat)feats.push({eventKey:key,origin:structuredClone(feat)});
 }

 const subclassId=advancement.subclass?.id;
 const canCarrySubclass=subclassId&&['fighter','rogue'].includes(classId)&&
  classSpellcastingFacts({classId,level:classProgression(classId,1).subclassLevel,subclassId});
 return {
  classes:[{key:classKey,classId,manualName:null,level:advancement.level,confirmed:1}],
  ...(canCarrySubclass?{subclasses:[{classKey,subclassId,origin:'confirmed'}]}:{}),
  firstClassKey:null,events,feats,spells:[],
 };
}
