import {createHash} from 'node:crypto';
import {AppError} from './state.mjs';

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

export function validateRuneShaper(value) {
  if(!hasKeys(value,['ability','known','inscribed','spent']))throw new AppError(422,'Неверные поля Ваятеля рун');
  const choices=readChoices(value),spent=readRunes(value.spent);
  if(spent.some(id=>choices.inscribed.includes(id)))throw new AppError(422,'Остаток начертанной руны хранится в счётчике');
  return {...choices,spent};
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
  const old=new Map(sheet.counters.filter(isRuneCounter).map(row=>[row.id,row]));
  const spent=new Set(sheet.runeShaper?.spent);
  for(const id of sheet.runeShaper?.inscribed??[]){
    if(old.get(runeCounterId(sourceEventId,id)).current===0)spent.add(id);
  }
  const counters=sheet.counters.filter(row=>!isRuneCounter(row));
  const names=new Set(sheet.counters.map(row=>row.name.toLowerCase()));
  for(const id of inscribed){
    const counterId=runeCounterId(sourceEventId,id),rune=runeById.get(id);
    const label=rune.spellName+' · Руна '+rune.name;
    let name=label;
    for(let suffix=2;names.has(name.toLowerCase());suffix++)name=label+' · '+suffix;
    names.add(name.toLowerCase());
    counters.push(old.get(counterId)??{id:counterId,name,current:spent.has(id)?0:1,max:1});
    spent.delete(id);
  }
  return {...sheet,counters,runeShaper:{ability,known,inscribed,spent:[...spent].sort()}};
}

export function verifyRuneShaper(sheet,sourceEventId,otherCounterIds,status) {
  const rows=sheet?.counters.filter(isRuneCounter)??[],choices=sheet?.runeShaper;
  if(!choices&&!rows.length)return;
  const invalid=()=>{throw new AppError(status,'Руны должны принадлежать подтверждённому Ваятелю рун этого героя');};
  if(!sourceEventId||!choices||rows.length!==choices.inscribed.length)invalid();
  const expected=new Set(choices.inscribed.map(id=>runeCounterId(sourceEventId,id)));
  if(rows.some(row=>!expected.has(row.id)||otherCounterIds.has(row.id)))invalid();
}

export function endRuneInscriptions(sheet,rest) {
  const choices=sheet?.runeShaper;
  if(rest!=='long-rest'||!choices||(!choices.inscribed.length&&!choices.spent.length))return sheet;
  return {...sheet,counters:sheet.counters.filter(row=>!isRuneCounter(row)),
    runeShaper:{...choices,inscribed:[],spent:[]}};
}
