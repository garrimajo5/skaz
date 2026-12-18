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
export const divinelyFavoredFeatId=featId('divinely-favored');
const alignmentSources=[
  {id:'good',name:'Доброе',classIds:['cleric']},
  {id:'neutral',name:'Нейтральное',classIds:['druid']},
  {id:'evil',name:'Злое',classIds:['warlock']},
];
const magicInitiateClasses=['bard','cleric','druid','sorcerer','warlock','wizard'];
const initiate={
  field:'initiateSpells',level:1,kind:'черты',classChoice:true,
  definitions:new Map([
    [featId('magic-initiate'),{resourceId:'magic-initiate-selected-spell'}],
    [featId('artificer-initiate'),{resourceId:'artificer-initiate-selected-spell',fixedClass:'artificer'}],
    [dragonmarkFeatId,{resourceId:'aberrant-dragonmark-selected-spell',fixedClass:'sorcerer',fixedAbility:'con'}],
    [strixhavenFeatId,{resourceId:'strixhaven-initiate-selected-spell',source:{field:'college',options:strixhavenColleges}}],
    [divinelyFavoredFeatId,{resourceId:'divinely-favored-selected-spell',source:{field:'alignment',options:alignmentSources},
      fixedId:'srd51:2014:spell:augury',fixedResourceId:'divinely-favored-augury'}],
  ]),
};
const initiateClasses=[...classList().map(({slug,name})=>({id:slug,name:name.ru,usual:magicInitiateClasses.includes(slug)})),
  {id:'artificer',name:recognizedSheetClass('artificer').name,usual:false}];
const spellId=value=>typeof value==='string'&&/^[a-z0-9][a-z0-9:._-]{2,119}$/.test(value);
function choiceFields(group,featId){
  const source=group.definitions.get(featId)?.source;
  const details=source?[source.field,'ability']:
    group.classChoice?['classId']:group.ability?['ability']:[];
  return ['featId','spellId','agreedWithGm',...details];
}
const hasKeys=(value,keys)=>value&&typeof value==='object'&&!Array.isArray(value)&&
  Object.keys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key));

function validateChoice(input,group,command=false) {
  const {featId,spellId:id,agreedWithGm,ability,classId}=input;
  const definition=group.definitions.get(featId);
  const source=definition?.source;
  const sourceId=source?input[source.field]:null;
  const hasAbility=group.ability||Boolean(source);
  const hasClass=group.classChoice&&!source;
  const preservedSetting=hasAbility&&ability!==null||sourceId!==null||
    hasClass&&classId!==null&&!definition?.fixedClass;
  const allowEmpty=id===null&&(command||preservedSetting)&&(!(hasAbility||hasClass)||agreedWithGm===false);
  const wrongClass=hasClass&&(definition?.fixedClass?classId!==definition.fixedClass:
    classId!==null&&!initiateClasses.some(option=>option.id===classId));
  const wrongSource=sourceId!==null&&!source.options.some(option=>option.id===sourceId);
  if(!definition||!spellId(id)&&!allowEmpty||typeof agreedWithGm!=='boolean'||wrongClass||wrongSource||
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
  if(payload.spellId||payload.ability||payload[definition.source?.field]||payload.classId&&!definition.fixedClass)
    rows.push(Object.fromEntries(choiceFields(group,payload.featId).map(key=>[key,payload[key]])));
  return rows.length?{...rest,[group.field]:rows}:rest;
}
export function initiateSpellWarnings(choice,entry){
  const {featId,classId}=choice;
  const warnings=ProfileRules.featSpellWarnings(initiate.level,null,entry?.spell);
  if(!entry)return warnings;
  const definition=initiate.definitions.get(featId);
  const source=definition.source;
  if(source){
    const selected=source.options.find(option=>option.id===choice[source.field]);
    if(!selected)return [...warnings,'unknown-'+source.field];
    if(!selected.classIds.some(id=>isReviewedBaseClassSpell(id,entry.id)))warnings.push(source.field+'-list');
  }else{
    if(!classId)return [...warnings,'unknown-class'];
    if(!definition.fixedClass&&!magicInitiateClasses.includes(classId))warnings.push('class');
    if(!isReviewedBaseClassSpell(classId,entry.id))warnings.push('spell-list');
  }
  return warnings;
}
export function parseInitiateSpellPreview(params) {
  const featId=params.get('featId');
  const sourceField=initiate.definitions.get(featId)?.source?.field??'classId';
  const fields=['featId','spellId',sourceField];
  if([...params.keys()].length!==fields.length||!fields.every(key=>params.getAll(key).length===1))
    throw new AppError(422,'Неверные параметры выбора заклинания');
  return validateChoice({featId,spellId:params.get('spellId'),agreedWithGm:false,
    [sourceField]:params.get(sourceField)||null,...(sourceField!=='classId'?{ability:null}:{})},initiate);
}

function views(classFeats,sheet,writable,lookup,group,recoveryById=new Map()) {
  const saved=new Map((sheet?.[group.field]??[]).map(row=>[row.featId,row]));
  return classFeats.filter(feat=>group.definitions.has(feat.catalogId)).map(feat=>{
    const {schools,resourceId,fixedId,fixedResourceId,fixedClass,fixedAbility,source}=group.definitions.get(feat.catalogId);
    const selected=saved.get(feat.catalogId),choice=selected?.spellId?selected:null;
    const entry=choice?lookup(choice.spellId):null;
    const fixed=fixedId?lookup(fixedId):null;
    const counterId=feat.chargeCounterId??feat.chargeCounters?.[resourceId]??null;
    const fixedCounterId=feat.chargeCounters?.[fixedResourceId]??null;
    const classId=fixedClass??selected?.classId??null;
    const ability=group.ability||source?selected?.ability??null:
      group.classChoice?(fixedAbility??classSpellcastingFacts({classId,level:1})?.ability??null):sheet?.highSorcery?.ability??null;
    const warnings=choice?(group.classChoice?initiateSpellWarnings(choice,entry):
      ProfileRules.featSpellWarnings(group.level,schools,entry?.spell)):[];
    return {
      featId:feat.catalogId,name:feat.name,schools,resourceId,
      counterId,recovery:[...(recoveryById.get(counterId)??[])],
      ability,writable:typeof writable==='function'?writable(feat.catalogId):writable,
      ...(group.classChoice?{initiate:source?{classId:null,classes:[],
        [source.field+'Id']:selected?.[source.field]??null,
        [source.field+'s']:source.options.map(({id,name,classIds})=>({id,name,
          classes:classIds.map(classId=>recognizedSheetClass(classId).name)}))}:
        {classId,fixedClass:fixedClass??null,classes:initiateClasses}}:{}),
      ...(fixedId?{fixedSpell:{id:fixedId,name:fixed?.name.ru??null,counterId:fixedCounterId,
        recovery:[...(recoveryById.get(fixedCounterId)??[])]}}:{}),
      ...(choice?{choice:{...choice,name:entry?.name.ru??null,
        warnings}}:{}),
    };
  });
}

export const validateAdeptSpells=value=>validateRows(value,adept);
export const validateTouchedSpells=value=>validateRows(value,touched);
export const validateInitiateSpells=value=>validateRows(value,initiate);
export function initiateSpellReferences(choices=[]){
  return choices.flatMap(choice=>{
    const definition=initiate.definitions.get(choice.featId);
    const source=definition?.source;
    const configured=choice.spellId||choice.ability||source&&choice[source.field];
    return [choice.spellId,configured?definition?.fixedId:null].filter(Boolean);
  });
}
export const validateAdeptSpellCommand=value=>validateCommand(value,adept);
export const validateTouchedSpellCommand=value=>validateCommand(value,touched);
export const validateInitiateSpellCommand=value=>validateCommand(value,initiate);
export const configureAdeptSpell=(sheet,payload)=>configure(sheet,payload,adept);
export const configureTouchedSpell=(sheet,payload)=>configure(sheet,payload,touched);
export const configureInitiateSpell=(sheet,payload)=>configure(sheet,payload,initiate);
export const adeptSpellViews=(feats,sheet,writable,lookup,recovery)=>views(feats,sheet,writable,lookup,adept,recovery);
export const touchedSpellViews=(feats,sheet,writable,lookup,recovery)=>views(feats,sheet,writable,lookup,touched,recovery);
export const initiateSpellViews=(feats,sheet,writable,lookup,recovery)=>views(feats,sheet,writable,lookup,initiate,recovery);
export function verifyFeatSpellOwners(sheet,ownsFeat,status) {
  verifyOwners(sheet,ownsFeat,status,adept);
  verifyOwners(sheet,ownsFeat,status,touched);
  verifyOwners(sheet,ownsFeat,status,initiate);
}
