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
export const strixhavenFeatId=featId('strixhaven-initiate');
const strixhavenColleges=[
  {id:'lorehold',name:'Лорхолд',classIds:['cleric','wizard']},
  {id:'prismari',name:'Призмари',classIds:['bard','sorcerer']},
  {id:'quandrix',name:'Квандрикс',classIds:['druid','wizard']},
  {id:'silverquill',name:'Сильверквилл',classIds:['bard','cleric']},
  {id:'witherbloom',name:'Визерблум',classIds:['druid','wizard']},
];
export const dragonmarkFeatId=featId('aberrant-dragonmark');
const magicInitiateClasses=['bard','cleric','druid','sorcerer','warlock','wizard'];
const initiate={
  field:'initiateSpells',level:1,kind:'черты',classChoice:true,
  definitions:new Map([
    [featId('magic-initiate'),{resourceId:'magic-initiate-selected-spell'}],
    [featId('artificer-initiate'),{resourceId:'artificer-initiate-selected-spell',fixedClass:'artificer'}],
    [dragonmarkFeatId,{resourceId:'aberrant-dragonmark-selected-spell',fixedClass:'sorcerer',fixedAbility:'con'}],
    [strixhavenFeatId,{resourceId:'strixhaven-initiate-selected-spell',colleges:strixhavenColleges}],
  ]),
};
const initiateClasses=[...classList().map(({slug,name})=>({id:slug,name:name.ru,usual:magicInitiateClasses.includes(slug)})),
  {id:'artificer',name:recognizedSheetClass('artificer').name,usual:false}];
const spellId=value=>typeof value==='string'&&/^[a-z0-9][a-z0-9:._-]{2,119}$/.test(value);
function choiceFields(group,featId){
  const details=group.definitions.get(featId)?.colleges?['college','ability']:
    group.classChoice?['classId']:group.ability?['ability']:[];
  return ['featId','spellId','agreedWithGm',...details];
}
const hasKeys=(value,keys)=>value&&typeof value==='object'&&!Array.isArray(value)&&
  Object.keys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key));

function validateChoice(input,group,command=false) {
  const {featId,spellId:id,agreedWithGm,ability,classId,college}=input;
  const definition=group.definitions.get(featId);
  const colleges=definition?.colleges;
  const hasAbility=group.ability||colleges;
  const hasClass=group.classChoice&&!colleges;
  const preservedSetting=hasAbility&&ability!==null||colleges&&college!==null||
    hasClass&&classId!==null&&!definition?.fixedClass;
  const allowEmpty=id===null&&(command||preservedSetting)&&(!(hasAbility||hasClass)||agreedWithGm===false);
  const wrongClass=hasClass&&(definition?.fixedClass?classId!==definition.fixedClass:
    classId!==null&&!initiateClasses.some(option=>option.id===classId));
  const wrongCollege=colleges&&college!==null&&!colleges.some(option=>option.id===college);
  if(!definition||!spellId(id)&&!allowEmpty||typeof agreedWithGm!=='boolean'||wrongClass||wrongCollege||
     hasAbility&&![null,'int','wis','cha'].includes(ability))
    throw new AppError(422,'Неверный выбор заклинания '+group.kind);
  return Object.fromEntries(choiceFields(group,featId).map(key=>[key,input[key]]));
}
function validateRows(value,group) {
  if(!Array.isArray(value)||value.length<1||value.length>group.definitions.size||
    value.some(row=>!hasKeys(row,choiceFields(group,row?.featId)))||new Set(value.map(row=>row.featId)).size!==value.length)
    throw new AppError(422,'Неверные или повторные заклинания '+group.kind);
  return value.map(row=>validateChoice(row,group)).sort((a,b)=>a.featId.localeCompare(b.featId,'en'));
}
function validateCommand(input,group) {
  if(!hasKeys(input,['mutationId','expectedRevision','characterId',...choiceFields(group,input?.featId)])||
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
  const definition=group.definitions.get(payload.featId);
  if(payload.spellId||payload.ability||payload.college||payload.classId&&!definition.fixedClass)
    rows.push(Object.fromEntries(choiceFields(group,payload.featId).map(key=>[key,payload[key]])));
  return rows.length?{...rest,[group.field]:rows}:rest;
}
export function initiateSpellWarnings({featId,classId,college},entry){
  const warnings=ProfileRules.featSpellWarnings(initiate.level,null,entry?.spell);
  if(!entry)return warnings;
  const definition=initiate.definitions.get(featId);
  if(definition.colleges){
    const selected=definition.colleges.find(option=>option.id===college);
    if(!selected)return [...warnings,'unknown-college'];
    if(!selected.classIds.some(id=>isReviewedBaseClassSpell(id,entry.id)))warnings.push('college-list');
  }else{
    if(!classId)return [...warnings,'unknown-class'];
    if(!definition.fixedClass&&!magicInitiateClasses.includes(classId))warnings.push('class');
    if(!isReviewedBaseClassSpell(classId,entry.id))warnings.push('spell-list');
  }
  return warnings;
}
export function parseInitiateSpellPreview(params) {
  const featId=params.get('featId');
  const sourceField=initiate.definitions.get(featId)?.colleges?'college':'classId';
  const fields=['featId','spellId',sourceField];
  if([...params.keys()].length!==fields.length||!fields.every(key=>params.getAll(key).length===1))
    throw new AppError(422,'Неверные параметры выбора заклинания');
  return validateChoice({featId,spellId:params.get('spellId'),agreedWithGm:false,
    [sourceField]:params.get(sourceField)||null,...(sourceField==='college'?{ability:null}:{})},initiate);
}

function views(classFeats,sheet,writable,lookup,group) {
  const saved=new Map((sheet?.[group.field]??[]).map(row=>[row.featId,row]));
  return classFeats.filter(feat=>group.definitions.has(feat.catalogId)).map(feat=>{
    const {schools,resourceId,fixedId,fixedResourceId,fixedClass,fixedAbility,colleges}=group.definitions.get(feat.catalogId);
    const selected=saved.get(feat.catalogId),choice=selected?.spellId?selected:null;
    const entry=choice?lookup(choice.spellId):null;
    const fixed=fixedId?lookup(fixedId):null;
    const classId=fixedClass??selected?.classId??null;
    const ability=group.ability||colleges?selected?.ability??null:
      group.classChoice?(fixedAbility??classSpellcastingFacts({classId,level:1})?.ability??null):sheet?.highSorcery?.ability??null;
    const warnings=choice?(group.classChoice?initiateSpellWarnings(choice,entry):
      ProfileRules.featSpellWarnings(group.level,schools,entry?.spell)):[];
    return {
      featId:feat.catalogId,name:feat.name,schools,resourceId,
      counterId:feat.chargeCounterId??feat.chargeCounters?.[resourceId]??null,
      ability,writable:typeof writable==='function'?writable(feat.catalogId):writable,
      ...(group.classChoice?{initiate:colleges?{collegeId:selected?.college??null,colleges:colleges.map(({id,name,classIds})=>
          ({id,name,classes:classIds.map(classId=>recognizedSheetClass(classId).name)}))}:
        {classId,fixedClass:fixedClass??null,classes:initiateClasses}}:{}),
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
