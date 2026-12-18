import {AppError} from './state.mjs';
import ProfileRules from '../client/profile-rules.js';
import {isReviewedBaseClassSpell} from './catalog.mjs';
import {classList,recognizedSheetClass} from './class-progression.mjs';
import {classSpellcastingFacts} from './multiclass-spellcasting.mjs';

const featId=slug=>'legacy:2014:mechanic:feat-'+slug;
const adept={
  field:'adeptSpells',level:2,kind:'Адепта',
  definitions:new Map([
    [featId('adept-of-the-black-robes'),{schools:['enchantment','necromancy'],resourceId:'black-robes-selected-spell'}],
    [featId('adept-of-the-red-robes'),{schools:['illusion','transmutation'],resourceId:'red-robes-selected-spell'}],
    [featId('adept-of-the-white-robes'),{schools:['abjuration','divination'],resourceId:'white-robes-selected-spell'}],
  ]),
};
const touched={
  field:'touchedSpells',level:1,kind:'черты Таши',ability:true,
  definitions:new Map([
    [featId('fey-touched'),{schools:['divination','enchantment'],resourceId:'fey-touched-selected-spell',
      fixedId:'srd51:2014:spell:misty-step',fixedResourceId:'fey-touched-misty-step'}],
    [featId('shadow-touched'),{schools:['illusion','necromancy'],resourceId:'shadow-touched-selected-spell',
      fixedId:'srd51:2014:spell:invisibility',fixedResourceId:'shadow-touched-invisibility'}],
  ]),
};
export const dragonmarkFeatId=featId('aberrant-dragonmark');
const magicInitiateClasses=['bard','cleric','druid','sorcerer','warlock','wizard'];
const initiate={
  field:'initiateSpells',level:1,kind:'черты',classChoice:true,
  definitions:new Map([
    [featId('magic-initiate'),{resourceId:'magic-initiate-selected-spell'}],
    [featId('artificer-initiate'),{resourceId:'artificer-initiate-selected-spell',fixedClass:'artificer'}],
    [dragonmarkFeatId,{resourceId:'aberrant-dragonmark-selected-spell',fixedClass:'sorcerer',fixedAbility:'con'}],
  ]),
};
const initiateClasses=[...classList().map(({slug,name})=>({id:slug,name:name.ru,usual:magicInitiateClasses.includes(slug)})),
  {id:'artificer',name:recognizedSheetClass('artificer').name,usual:false}];
const spellId=value=>typeof value==='string'&&/^[a-z0-9][a-z0-9:._-]{2,119}$/.test(value);
const choiceFields=group=>['featId','spellId','agreedWithGm',...(group.ability?['ability']:[]),...(group.classChoice?['classId']:[])];
const hasKeys=(value,keys)=>value&&typeof value==='object'&&!Array.isArray(value)&&
  Object.keys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key));

function validateChoice({featId,spellId:id,agreedWithGm,ability,classId},group,command=false) {
  const definition=group.definitions.get(featId);
  const preservedSetting=group.ability&&ability!==null||
    group.classChoice&&classId!==null&&!definition?.fixedClass;
  const allowEmpty=id===null&&(command||preservedSetting)&&(!(group.ability||group.classChoice)||agreedWithGm===false);
  const wrongClass=group.classChoice&&(definition?.fixedClass?classId!==definition.fixedClass:
    classId!==null&&!initiateClasses.some(option=>option.id===classId));
  if(!definition||!spellId(id)&&!allowEmpty||typeof agreedWithGm!=='boolean'||wrongClass||
     group.ability&&![null,'int','wis','cha'].includes(ability))
    throw new AppError(422,'Неверный выбор заклинания '+group.kind);
  return {featId,spellId:id,agreedWithGm,...(group.ability?{ability}:{}),...(group.classChoice?{classId}:{})};
}
function validateRows(value,group) {
  if(!Array.isArray(value)||value.length<1||value.length>group.definitions.size||
    value.some(row=>!hasKeys(row,choiceFields(group)))||new Set(value.map(row=>row.featId)).size!==value.length)
    throw new AppError(422,'Неверные или повторные заклинания '+group.kind);
  return value.map(row=>validateChoice(row,group)).sort((a,b)=>a.featId.localeCompare(b.featId,'en'));
}
function validateCommand(input,group) {
  if(!hasKeys(input,['mutationId','expectedRevision','characterId',...choiceFields(group)])||
    typeof input.characterId!=='string'||!/^[a-zA-Z0-9-]{8,80}$/.test(input.characterId))
    throw new AppError(422,'Неверные поля выбора заклинания '+group.kind);
  return {...validateChoice(input,group,true),mutationId:input.mutationId,
    expectedRevision:input.expectedRevision,characterId:input.characterId};
}
function verifyOwners(sheet,ownsFeat,status,group) {
  if(sheet?.[group.field]?.some(row=>!ownsFeat(row.featId)))
    throw new AppError(status,'Заклинание должно принадлежать подтверждённой черте этого героя');
}
function configure(sheet,payload,group) {
  const {[group.field]:previous,...rest}=sheet;
  const rows=(previous??[]).filter(row=>row.featId!==payload.featId);
  if(payload.spellId||group.ability&&payload.ability||
    group.classChoice&&payload.classId&&!group.definitions.get(payload.featId).fixedClass){
    const choice=Object.fromEntries(choiceFields(group).map(key=>[key,payload[key]]));
    rows.push(choice);
  }
  return rows.length?{...rest,[group.field]:rows}:rest;
}
function initiateWarnings(featId,classId,entry){
  const warnings=ProfileRules.featSpellWarnings(initiate.level,null,entry?.spell);
  if(!entry)return warnings;
  if(!classId)return [...warnings,'unknown-class'];
  if(!initiate.definitions.get(featId).fixedClass&&!magicInitiateClasses.includes(classId))warnings.push('class');
  if(!isReviewedBaseClassSpell(classId,entry.id))warnings.push('spell-list');
  return warnings;
}
export function parseInitiateSpellPreview(params) {
  const fields=['featId','spellId','classId'];
  if([...params.keys()].length!==fields.length||!fields.every(key=>params.getAll(key).length===1))
    throw new AppError(422,'Неверные параметры выбора заклинания');
  return validateChoice({featId:params.get('featId'),spellId:params.get('spellId'),
    agreedWithGm:false,classId:params.get('classId')||null},initiate);
}
export const initiateSpellWarnings=(choice,entry)=>initiateWarnings(choice.featId,choice.classId,entry);

function views(classFeats,sheet,writable,lookup,group) {
  const saved=new Map((sheet?.[group.field]??[]).map(row=>[row.featId,row]));
  return classFeats.filter(feat=>group.definitions.has(feat.catalogId)).map(feat=>{
    const {schools,resourceId,fixedId,fixedResourceId,fixedClass,fixedAbility}=group.definitions.get(feat.catalogId);
    const selected=saved.get(feat.catalogId),choice=selected?.spellId?selected:null;
    const entry=choice?lookup(choice.spellId):null;
    const fixed=fixedId?lookup(fixedId):null;
    const classId=fixedClass??selected?.classId??null;
    const ability=group.classChoice?(fixedAbility??classSpellcastingFacts({classId,level:1})?.ability??null):
      group.ability?selected?.ability??null:sheet?.highSorcery?.ability??null;
    const warnings=choice?(group.classChoice?initiateSpellWarnings(choice,entry):
      ProfileRules.featSpellWarnings(group.level,schools,entry?.spell)):[];
    return {
      featId:feat.catalogId,name:feat.name,schools,resourceId,
      counterId:feat.chargeCounterId??feat.chargeCounters?.[resourceId]??null,
      ability,writable:typeof writable==='function'?writable(feat.catalogId):writable,
      ...(group.classChoice?{initiate:{classId,fixedClass:fixedClass??null,classes:initiateClasses}}:{}),
      ...(fixedId?{fixedSpell:{id:fixedId,name:fixed?.name.ru??null,counterId:feat.chargeCounters?.[fixedResourceId]??null}}:{}),
      ...(choice?{choice:{...choice,name:entry?.name.ru??null,
        warnings}}:{}),
    };
  });
}

export const validateAdeptSpells=value=>validateRows(value,adept);
export const validateTouchedSpells=value=>validateRows(value,touched);
export const validateInitiateSpells=value=>validateRows(value,initiate);
export const validateAdeptSpellCommand=value=>validateCommand(value,adept);
export const validateTouchedSpellCommand=value=>validateCommand(value,touched);
export const validateInitiateSpellCommand=value=>validateCommand(value,initiate);
export const configureAdeptSpell=(sheet,payload)=>configure(sheet,payload,adept);
export const configureTouchedSpell=(sheet,payload)=>configure(sheet,payload,touched);
export const configureInitiateSpell=(sheet,payload)=>configure(sheet,payload,initiate);
export const adeptSpellViews=(feats,sheet,writable,lookup)=>views(feats,sheet,writable,lookup,adept);
export const touchedSpellViews=(feats,sheet,writable,lookup)=>views(feats,sheet,writable,lookup,touched);
export const initiateSpellViews=(feats,sheet,writable,lookup)=>views(feats,sheet,writable,lookup,initiate);
export function verifyFeatSpellOwners(sheet,ownsFeat,status) {
  verifyOwners(sheet,ownsFeat,status,adept);
  verifyOwners(sheet,ownsFeat,status,touched);
  verifyOwners(sheet,ownsFeat,status,initiate);
}
