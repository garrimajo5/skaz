import {AppError} from './state.mjs';
import ProfileRules from '../client/profile-rules.js';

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
const spellId=value=>typeof value==='string'&&/^[a-z0-9][a-z0-9:._-]{2,119}$/.test(value);
const choiceFields=group=>['featId','spellId','agreedWithGm',...(group.ability?['ability']:[])];
const hasKeys=(value,keys)=>value&&typeof value==='object'&&!Array.isArray(value)&&
  Object.keys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key));

function validateChoice({featId,spellId:id,agreedWithGm,ability},group,command=false) {
  const preservedAbility=group.ability&&ability!==null;
  const allowEmpty=id===null&&(command||preservedAbility)&&(!group.ability||agreedWithGm===false);
  if(!group.definitions.has(featId)||!spellId(id)&&!allowEmpty||typeof agreedWithGm!=='boolean'||
     group.ability&&![null,'int','wis','cha'].includes(ability))
    throw new AppError(422,'Неверный выбор заклинания '+group.kind);
  return {featId,spellId:id,agreedWithGm,...(group.ability?{ability}:{})};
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
  if(payload.spellId||group.ability&&payload.ability){
    const {featId,spellId,agreedWithGm,ability}=payload;
    rows.push({featId,spellId,agreedWithGm,...(group.ability?{ability}:{})});
  }
  return rows.length?{...rest,[group.field]:rows}:rest;
}
function views(classFeats,sheet,writable,lookup,group) {
  const saved=new Map((sheet?.[group.field]??[]).map(row=>[row.featId,row]));
  return classFeats.filter(feat=>group.definitions.has(feat.catalogId)).map(feat=>{
    const {schools,resourceId,fixedId,fixedResourceId}=group.definitions.get(feat.catalogId);
    const selected=saved.get(feat.catalogId),choice=selected?.spellId?selected:null;
    const entry=choice?lookup(choice.spellId):null;
    const fixed=fixedId?lookup(fixedId):null;
    return {
      featId:feat.catalogId,name:feat.name,schools,resourceId,
      counterId:feat.chargeCounterId??feat.chargeCounters?.[resourceId]??null,
      ability:group.ability?selected?.ability??null:sheet?.highSorcery?.ability??null,writable,
      ...(fixedId?{fixedSpell:{id:fixedId,name:fixed?.name.ru??null,counterId:feat.chargeCounters?.[fixedResourceId]??null}}:{}),
      ...(choice?{choice:{...choice,name:entry?.name.ru??null,
        warnings:ProfileRules.featSpellWarnings(group.level,schools,entry?.spell)}}:{}),
    };
  });
}

export const validateAdeptSpells=value=>validateRows(value,adept);
export const validateTouchedSpells=value=>validateRows(value,touched);
export const validateAdeptSpellCommand=value=>validateCommand(value,adept);
export const validateTouchedSpellCommand=value=>validateCommand(value,touched);
export const configureAdeptSpell=(sheet,payload)=>configure(sheet,payload,adept);
export const configureTouchedSpell=(sheet,payload)=>configure(sheet,payload,touched);
export const adeptSpellViews=(feats,sheet,writable,lookup)=>views(feats,sheet,writable,lookup,adept);
export const touchedSpellViews=(feats,sheet,writable,lookup)=>views(feats,sheet,writable,lookup,touched);
export function verifyFeatSpellOwners(sheet,ownsFeat,status) {
  verifyOwners(sheet,ownsFeat,status,adept);
  verifyOwners(sheet,ownsFeat,status,touched);
}
