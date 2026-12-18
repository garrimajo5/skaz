import {createHash} from 'node:crypto';
import {AppError} from './state.mjs';
import ProfileRules from '../client/profile-rules.js';

export const runeShaperId='legacy:2014:mechanic:feat-rune-shaper';
const counterPrefix='rune-shaper-inscribed-';
const runeRows=[
  ['cloud','Облако','fog-cloud','Туманное облако'],
  ['death','Смерть','inflict-wounds','Нанесение ран'],
  ['dragon','Дракон','chromatic-orb','Цветной шарик','phb'],
  ['enemy','Враг','disguise-self','Маскировка'],
  ['fire','Огонь','burning-hands','Огненные ладони'],
  ['friend','Друг','speak-with-animals','Разговор с животными'],
  ['frost','Холод','armor-of-agathys','Доспех Агатиса','phb'],
  ['hill','Холм','goodberry','Чудо-ягоды'],
  ['journey','Путешествие','longstrider','Скороход'],
  ['king','Король','command','Приказ'],
  ['mountain','Гора','entangle','Опутывание'],
  ['stone','Камень','sanctuary','Убежище'],
  ['storm','Шторм','thunderwave','Волна грома'],
];
export const runeChoices=Object.freeze(runeRows.map(([id,name,slug,spellName,source='srd51'])=>
  Object.freeze({id,name,spellName,spellId:source+':2014:spell:'+slug})));
const runeById=new Map(runeChoices.map(rune=>[rune.id,rune]));
export const isRuneCounter=counter=>counter.id.startsWith(counterPrefix);

function hasKeys(value,keys) {
  return value&&typeof value==='object'&&!Array.isArray(value)&&
    Object.keys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key));
}

function readRunes(ids) {
  if(!Array.isArray(ids)||ids.length>runeChoices.length||new Set(ids).size!==ids.length||
    ids.some(id=>!runeById.has(id)))throw new AppError(422,'Выбери руны из списка без повторов');
  return [...ids].sort();
}

function readChoices(value) {
  if(!['int','wis','cha',null].includes(value.ability))throw new AppError(422,'Выбери характеристику Ваятеля рун');
  const known=readRunes(value.known),inscribed=readRunes(value.inscribed);
  if(inscribed.some(id=>!known.includes(id)))throw new AppError(422,'Можно начертить только известную руну');
  return {ability:value.ability,known,inscribed};
}

export function validateRuneShaper(value,validateCounters) {
  if(!hasKeys(value,['ability','known','inscribed','inactive'])||
    !Array.isArray(value.inactive)||value.inactive.length>runeChoices.length)
    throw new AppError(422,'Неверные поля Ваятеля рун');
  return {...readChoices(value),inactive:validateCounters(value.inactive,{uniqueNames:false})};
}

export function validateRuneShaperCommand(input) {
  if(!hasKeys(input,['mutationId','expectedRevision','characterId','ability','known','inscribed'])||
    typeof input.characterId!=='string'||!/^[a-zA-Z0-9-]{8,80}$/.test(input.characterId))
    throw new AppError(422,'Неверные поля команды Ваятеля рун');
  return {mutationId:input.mutationId,expectedRevision:input.expectedRevision,
    characterId:input.characterId,...readChoices(input)};
}

function runeCounterId(sourceEventId,runeId) {
  const source=createHash('sha256').update(sourceEventId).digest('hex').slice(0,20);
  return counterPrefix+runeId+'-'+source;
}

export function configureRuneShaper(sheet,sourceEventId,{ability,known,inscribed}) {
  const active=sheet.counters.filter(isRuneCounter);
  const saved=new Map([...(sheet.runeShaper?.inactive??[]),...active].map(row=>[row.id,row]));
  // Reserve the names of all counters that stay visible before restoring inactive ones.
  const selected=new Set(inscribed.map(id=>runeCounterId(sourceEventId,id)));
  const counters=sheet.counters.filter(row=>!isRuneCounter(row)||selected.has(row.id));
  const names=new Set(counters.map(row=>row.name.toLowerCase()));
  const visible=new Set(counters.map(row=>row.id));
  for(const id of inscribed){
    const counterId=runeCounterId(sourceEventId,id),rune=runeById.get(id);
    const previous=saved.get(counterId);
    saved.delete(counterId);
    if(visible.has(counterId))continue;
    const label=previous?.name??rune.spellName+' · Руна '+rune.name;
    let name=label;
    for(let suffix=2;names.has(name.toLowerCase());suffix++){
      const ending=' · '+suffix;
      name=label.slice(0,80-ending.length).trimEnd()+ending;
    }
    names.add(name.toLowerCase());
    counters.push(previous?{...previous,name}:{id:counterId,name,current:1,max:1});
  }
  const inactive=[...saved.values()].sort((a,b)=>a.id.localeCompare(b.id,'en'));
  return {...sheet,counters,runeShaper:{ability,known,inscribed,inactive}};
}

export function verifyRuneShaper(sheet,sourceEventId,otherCounterIds,status) {
  const rows=sheet?.counters.filter(isRuneCounter)??[],choices=sheet?.runeShaper;
  if(!choices&&!rows.length)return;
  const invalid=()=>{throw new AppError(status,'Руны должны принадлежать подтверждённому Ваятелю рун этого героя');};
  if(!sourceEventId||!choices||rows.length!==choices.inscribed.length)invalid();
  const expected=new Set(choices.inscribed.map(id=>runeCounterId(sourceEventId,id)));
  if(rows.some(row=>!expected.has(row.id)||otherCounterIds.has(row.id)))invalid();
  const permitted=new Set(runeChoices.filter(row=>!choices.inscribed.includes(row.id))
    .map(row=>runeCounterId(sourceEventId,row.id)));
  if(choices.inactive.some(row=>!permitted.has(row.id)||otherCounterIds.has(row.id)||row.maximumOverridden))invalid();
}

export function runeInscriptionsNeedRest(choices) {
  return Boolean(choices&&(choices.inscribed.length||choices.inactive.some(ProfileRules.counterNeedsRecovery)));
}

export function endRuneInscriptions(sheet,rest) {
  const choices=sheet?.runeShaper;
  if(rest!=='long-rest'||!runeInscriptionsNeedRest(choices))return sheet;
  const inactive=[...choices.inactive,...sheet.counters.filter(isRuneCounter)]
    .map(row=>ProfileRules.counterNeedsRecovery(row)?{...row,current:row.max}:row)
    .sort((a,b)=>a.id.localeCompare(b.id,'en'));
  return {...sheet,counters:sheet.counters.filter(row=>!isRuneCounter(row)),
    runeShaper:{...choices,inscribed:[],inactive}};
}
