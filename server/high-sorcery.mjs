import {createHash} from 'node:crypto';
import ProfileRules from '../client/profile-rules.js';
import {AppError} from './state.mjs';
import {uniqueFeatCounterName} from './selected-feat-counters.mjs';

export const highSorceryFeatId='legacy:2014:mechanic:feat-initiate-of-high-sorcery';
const prefix='feat-high-sorcery-';
const slots=['first','second'];
const moonRows=[
  ['nuitari','Нуитари',[
    ['phb','dissonant-whispers','Диссонирующий шёпот'],['srd51','false-life','Псевдожизнь'],
    ['phb','hex','Сглаз'],['phb','ray-of-sickness','Луч болезни'],
  ]],
  ['lunitari','Лунитари',[
    ['srd51','color-spray','Сверкающие брызги'],['srd51','disguise-self','Маскировка'],
    ['srd51','feather-fall','Падение пёрышком'],['srd51','longstrider','Скороход'],
  ]],
  ['solinari','Солинари',[
    ['srd51','comprehend-languages','Понимание языков'],['srd51','detect-evil-and-good','Обнаружение добра и зла'],
    ['srd51','protection-from-evil-and-good','Защита от добра и зла'],['srd51','shield','Щит'],
  ]],
];
const moons=Object.freeze(moonRows.map(([id,name,spells])=>Object.freeze({id,name,
  spells:Object.freeze(spells.map(([source,slug,name])=>Object.freeze({id:source+':2014:spell:'+slug,name}))),
})));
const moonById=new Map(moons.map(moon=>[moon.id,moon]));
const spellById=new Map(moons.flatMap(moon=>moon.spells.map(spell=>[spell.id,spell])));
const adeptMoons=new Map([
  ['legacy:2014:mechanic:feat-adept-of-the-black-robes','nuitari'],
  ['legacy:2014:mechanic:feat-adept-of-the-red-robes','lunitari'],
  ['legacy:2014:mechanic:feat-adept-of-the-white-robes','solinari'],
]);
const spellCounterName=spellId=>spellById.get(spellId).name+' · Высшее волшебство';
const defaultNames=[...spellById.keys()].map(spellCounterName);
const isDefaultName=name=>typeof name==='string'&&defaultNames.some(label=>name===label||
  name.startsWith(label+' · ')&&/^\d{1,2}$/u.test(name.slice(label.length+3)));
export const isHighSorceryCounter=row=>row.id.startsWith(prefix);

function hasKeys(value,keys) {
  return value&&typeof value==='object'&&!Array.isArray(value)&&
    Object.keys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key));
}

function readChoices({moon,ability,spells,agreedWithGm}) {
  if((moon!==null&&!moonById.has(moon))||![null,'int','wis','cha'].includes(ability)||
    !Array.isArray(spells)||spells.length!==slots.length||spells.some(id=>id!==null&&!spellById.has(id))||
    (spells[0]!==null&&spells[0]===spells[1])||typeof agreedWithGm!=='boolean'){
    throw new AppError(422,'Укажи луну, характеристику и разные заклинания из списка');
  }
  return {moon,ability,spells:[...spells],agreedWithGm};
}

export function validateHighSorcery(value,validateCounters) {
  if(!hasKeys(value,['moon','ability','spells','agreedWithGm','inactive','generatedNames'])||
    !Array.isArray(value.inactive)||value.inactive.length>slots.length||
    !Array.isArray(value.generatedNames)||value.generatedNames.length!==slots.length||
    value.generatedNames.some(name=>name!==null&&!isDefaultName(name)))
    throw new AppError(422,'Неверные поля Высшего волшебства');
  return {...readChoices(value),generatedNames:[...value.generatedNames],
    inactive:validateCounters(value.inactive,{uniqueNames:false})};
}

export function validateHighSorceryCommand(input) {
  if(!hasKeys(input,['mutationId','expectedRevision','characterId','moon','ability','spells','agreedWithGm'])||
    typeof input.characterId!=='string'||!/^[a-zA-Z0-9-]{8,80}$/.test(input.characterId))
    throw new AppError(422,'Неверные поля команды Высшего волшебства');
  return {mutationId:input.mutationId,expectedRevision:input.expectedRevision,
    characterId:input.characterId,...readChoices(input)};
}

function counterId(sourceEventId,index) {
  const source=createHash('sha256').update(sourceEventId).digest('hex').slice(0,20);
  return prefix+slots[index]+'-'+source;
}

export function configureHighSorcery(sheet,sourceEventId,{moon,ability,spells,agreedWithGm}) {
  const active=sheet.counters.filter(isHighSorceryCounter);
  const saved=new Map([...(sheet.highSorcery?.inactive??[]),...active].map(row=>[row.id,row]));
  const original=new Map(active.map(row=>[row.id,row]));
  const counters=sheet.counters.filter(row=>!isHighSorceryCounter(row));
  const selections=spells.flatMap((spellId,index)=>spellId?[{index,spellId,id:counterId(sourceEventId,index)}]:[]);
  const retained=new Set(selections.filter(({id,index,spellId})=>original.has(id)&&sheet.highSorcery?.spells[index]===spellId)
    .map(row=>row.id));
  const names=new Set([...counters,...active.filter(row=>retained.has(row.id))].map(row=>row.name.toLocaleLowerCase('ru')));
  const generatedNames=[...(sheet.highSorcery?.generatedNames??[null,null])];
  for(const {spellId,id,index} of selections){
    const previous=saved.get(id);
    saved.delete(id);
    if(retained.has(id)){
      counters.push(previous);
      continue;
    }
    const useGeneratedName=!previous||previous.name===generatedNames[index];
    const label=useGeneratedName?spellCounterName(spellId):previous.name;
    const name=uniqueFeatCounterName(label,names);
    if(useGeneratedName)generatedNames[index]=name;
    counters.push(previous?{...previous,name}:{id,name,current:1,max:1});
  }
  const inactive=[...saved.values()].sort((a,b)=>a.id.localeCompare(b.id,'en'));
  return {...sheet,counters,highSorcery:{moon,ability,spells,agreedWithGm,generatedNames,inactive}};
}

export function verifyHighSorcery(sheet,sourceEventId,otherCounterIds,status) {
  const rows=sheet?.counters.filter(isHighSorceryCounter)??[],choices=sheet?.highSorcery;
  if(!choices&&!rows.length)return;
  const invalid=()=>{throw new AppError(status,'Запасы должны принадлежать подтверждённой черте «Посвящённый в Высшее волшебство» этого героя');};
  if(!sourceEventId||!choices)invalid();
  const expected=new Set(),inactiveIds=new Set();
  choices.spells.forEach((spellId,index)=>(spellId?expected:inactiveIds).add(counterId(sourceEventId,index)));
  if(rows.length!==expected.size||rows.some(row=>!expected.has(row.id)||otherCounterIds.has(row.id)))invalid();
  if(choices.inactive.some(row=>!inactiveIds.has(row.id)||otherCounterIds.has(row.id)||row.maximumOverridden))invalid();
}

export function highSorceryView(sheet,writable) {
  const {moon=null,ability=null,spells=[null,null],agreedWithGm=false}=sheet?.highSorcery??{};
  const moonSpells=moonById.get(moon)?.spells;
  const outsideMoon=moonSpells?spells.filter(id=>id!==null&&!moonSpells.some(spell=>spell.id===id)):[];
  return {writable,moon,ability,spells,agreedWithGm,outsideMoon,moons,
    counterIds:sheet?.counters.filter(isHighSorceryCounter).map(row=>row.id)??[],
    needsRest:sheet?.highSorcery?.inactive.some(ProfileRules.counterNeedsRecovery)??false};
}

export function highSorceryAdeptWarnings(catalogId,{characterLevelAfter,initiateRecorded,moon}) {
  const requiredMoon=adeptMoons.get(catalogId);
  if(!requiredMoon)return [];
  const warnings=[];
  if(Number.isSafeInteger(characterLevelAfter)&&characterLevelAfter<4)
    warnings.push({code:'high-sorcery-adept-level',minimum:4,level:characterLevelAfter});
  if(!initiateRecorded)warnings.push({code:'high-sorcery-adept-initiate'});
  else if(!moonById.has(moon))warnings.push({code:'high-sorcery-adept-moon-unknown',requiredMoon});
  else if(moon!==requiredMoon)warnings.push({code:'high-sorcery-adept-moon-mismatch',requiredMoon,moon});
  return warnings;
}

export function describeHighSorceryAdeptWarning({code,minimum,level,requiredMoon,moon}) {
  if(code==='high-sorcery-adept-level')
    return 'Обычно эту черту берут с '+minimum+'-го общего уровня. После повышения общий уровень '+level+'.';
  if(code==='high-sorcery-adept-initiate')
    return 'Для этой черты обычно нужен «Посвящённый в Высшее волшебство». Сверь предысторию и лист.';
  if(code==='high-sorcery-adept-moon-unknown')
    return 'Луна Высшего волшебства пока неизвестна. Для этой черты обычно нужна '+moonById.get(requiredMoon).name+'.';
  if(code==='high-sorcery-adept-moon-mismatch')
    return 'Подтверждена луна '+moonById.get(moon).name+'. Для этой черты обычно нужна '+moonById.get(requiredMoon).name+'.';
  return null;
}

export function restoreInactiveHighSorcery(sheet,rest) {
  const choices=sheet?.highSorcery;
  if(rest!=='long-rest'||!choices?.inactive.some(ProfileRules.counterNeedsRecovery))return sheet;
  const inactive=choices.inactive.map(row=>ProfileRules.counterNeedsRecovery(row)?{...row,current:row.max}:row);
  return {...sheet,highSorcery:{...choices,inactive}};
}
