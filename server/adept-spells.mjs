import {AppError} from './state.mjs';
import ProfileRules from '../client/profile-rules.js';

const definitions=new Map([
  ['legacy:2014:mechanic:feat-adept-of-the-black-robes',
    {schools:['enchantment','necromancy'],resourceId:'black-robes-selected-spell'}],
  ['legacy:2014:mechanic:feat-adept-of-the-red-robes',
    {schools:['illusion','transmutation'],resourceId:'red-robes-selected-spell'}],
  ['legacy:2014:mechanic:feat-adept-of-the-white-robes',
    {schools:['abjuration','divination'],resourceId:'white-robes-selected-spell'}],
]);
const spellId=value=>typeof value==='string'&&/^[a-z0-9][a-z0-9:._-]{2,119}$/.test(value);
const fields=['featId','spellId','agreedWithGm'];

function hasKeys(value,keys) {
  return value&&typeof value==='object'&&!Array.isArray(value)&&
    Object.keys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key));
}

function validateChoice({featId,spellId:id,agreedWithGm},{canClear=false}={}) {
  if(!definitions.has(featId)||!spellId(id)&&!(canClear&&id===null)||typeof agreedWithGm!=='boolean')
    throw new AppError(422,'Неверный выбор заклинания Адепта');
  return {featId,spellId:id,agreedWithGm};
}

export function validateAdeptSpells(value) {
  if(!Array.isArray(value)||value.length<1||value.length>definitions.size||
    value.some(row=>!hasKeys(row,fields))||new Set(value.map(row=>row.featId)).size!==value.length)
    throw new AppError(422,'Неверные или повторные заклинания Адептов');
  return value.map(row=>validateChoice(row)).sort((a,b)=>a.featId.localeCompare(b.featId,'en'));
}

export function validateAdeptSpellCommand(input) {
  if(!hasKeys(input,['mutationId','expectedRevision','characterId',...fields])||
    typeof input.characterId!=='string'||!/^[a-zA-Z0-9-]{8,80}$/.test(input.characterId))
    throw new AppError(422,'Неверные поля команды Адепта');
  return {...validateChoice(input,{canClear:true}),mutationId:input.mutationId,
    expectedRevision:input.expectedRevision,characterId:input.characterId};
}

export function verifyAdeptSpellOwners(sheet,ownsFeat,status) {
  if(sheet?.adeptSpells?.some(row=>!ownsFeat(row.featId)))
    throw new AppError(status,'Заклинание должно принадлежать подтверждённой черте Адепта этого героя');
}

export function configureAdeptSpell(sheet,{featId,spellId,agreedWithGm}) {
  const {adeptSpells,...rest}=sheet;
  const rows=(adeptSpells??[]).filter(row=>row.featId!==featId);
  if(spellId)rows.push({featId,spellId,agreedWithGm});
  return rows.length?{...rest,adeptSpells:rows}:rest;
}

export function adeptSpellViews(classFeats,sheet,writable,lookup) {
  const saved=new Map((sheet?.adeptSpells??[]).map(row=>[row.featId,row]));
  return classFeats.filter(feat=>definitions.has(feat.catalogId)).map(feat=>{
    const {schools,resourceId}=definitions.get(feat.catalogId),choice=saved.get(feat.catalogId);
    const entry=choice?lookup(choice.spellId):null,spell=entry?.spell;
    return {
      featId:feat.catalogId,name:feat.name,schools,resourceId,
      counterId:feat.chargeCounterId??feat.chargeCounters?.[resourceId]??null,
      ability:sheet?.highSorcery?.ability??null,writable,
      ...(choice?{choice:{...choice,name:entry?.name.ru??null,
        warnings:ProfileRules.adeptSpellWarnings(schools,spell)}}:{}),
    };
  });
}
