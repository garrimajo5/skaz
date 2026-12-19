import {AppError} from './state.mjs';
import {validateCartomancer} from './cartomancer.mjs';
import {validateAdeptSpells,validateInitiateSpells,validateTouchedSpells} from './feat-spell-choices.mjs';
import {validateHighSorcery} from './high-sorcery.mjs';
import {validateRuneShaper} from './rune-shaper.mjs';
import Rules from '../client/profile-rules.js';
const exact=(value,keys)=>value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).length===keys.length&&keys.every(k=>Object.hasOwn(value,k));
const fail=message=>{throw new AppError(422,message);};
const label=(value,empty=false)=>{if(typeof value!=='string'||value.length>80||(!empty&&!value.trim()))fail('Нужно название до 80 символов');return value.trim();};
function validateLearning(value){if(![null,'known','prepared','spellbook'].includes(value))fail('Неверная модель изучения заклинаний');return value;}
function validateSaves(value){if(!Array.isArray(value)||value.length>6||new Set(value).size!==value.length||value.some(id=>!['str','dex','con','int','wis','cha'].includes(id)))fail('Неверные владения спасбросками');return [...value];}
function validateCasting(value){
 if(value===null)return null;
 const bad=()=>{const message='Заклинания: характеристика int/wis/cha, СЛ 0–100, атака −20…40 или пустая поправка';fail(message);};
 if(!exact(value,['ability','dcOverride','attackOverride'])||!['int','wis','cha'].includes(value.ability))bad();
 for(const [key,min,max] of [['dcOverride',0,100],['attackOverride',-20,40]])if(value[key]!==null&&(!Number.isSafeInteger(value[key])||value[key]<min||value[key]>max))bad();
 return {ability:value.ability,dcOverride:value.dcOverride,attackOverride:value.attackOverride};
}
export function validateCharacterSheet(value){
 if(!exact(value,['ruleset','ancestry','className','subclass','level','counters',...(Object.hasOwn(value||{},'dragonbornBreath')?['dragonbornBreath']:[]),...(Object.hasOwn(value||{},'spellLearning')?['spellLearning']:[]),...(Object.hasOwn(value||{},'spellcasting')?['spellcasting']:[]),...(Object.hasOwn(value||{},'saveProficiencies')?['saveProficiencies']:[]),...(Object.hasOwn(value||{},'ruleAcknowledgements')?['ruleAcknowledgements']:[]),...(Object.hasOwn(value||{},'runeShaper')?['runeShaper']:[]),...(Object.hasOwn(value||{},'highSorcery')?['highSorcery']:[]),...(Object.hasOwn(value||{},'adeptSpells')?['adeptSpells']:[]),...(Object.hasOwn(value||{},'touchedSpells')?['touchedSpells']:[]),...(Object.hasOwn(value||{},'initiateSpells')?['initiateSpells']:[]),...(Object.hasOwn(value||{},'cartomancer')?['cartomancer']:[])])||value.ruleset!=='5e-2014')fail('Нужен ручной лист D&D 2014');
 if(!Number.isSafeInteger(value.level)||value.level<1)fail('Уровень: положительное безопасное целое число');
 const counters=validateCounters(value.counters);
 let dragonbornBreath;
 if(Object.hasOwn(value,'dragonbornBreath')){
  try{dragonbornBreath=Rules.validateDragonbornBreath(value.dragonbornBreath,counters);}
  catch(error){fail(error.message);}
 }
 let ruleAcknowledgements;try{ruleAcknowledgements=Rules.validateAcknowledgements(Object.hasOwn(value,'ruleAcknowledgements')?value.ruleAcknowledgements:[], 'sheet');}catch{fail('Неверное согласование правил');}
 const reviewed=Rules.reconcile({sheet:{...value,counters,ruleAcknowledgements}}).sheet;
 return {...(Object.hasOwn(value,'initiateSpells')?{initiateSpells:validateInitiateSpells(value.initiateSpells)}:{}),...(Object.hasOwn(value,'touchedSpells')?{touchedSpells:validateTouchedSpells(value.touchedSpells)}:{}),...(Object.hasOwn(value,'cartomancer')?{cartomancer:validateCartomancer(value.cartomancer)}:{}),...(Object.hasOwn(value,'adeptSpells')?{adeptSpells:validateAdeptSpells(value.adeptSpells)}:{}),...(Object.hasOwn(value,'highSorcery')?{highSorcery:validateHighSorcery(value.highSorcery,validateCounters)}:{}),...(Object.hasOwn(value,'runeShaper')?{runeShaper:validateRuneShaper(value.runeShaper,validateCounters)}:{}),...(Object.hasOwn(value,'ruleAcknowledgements')?{ruleAcknowledgements:reviewed.ruleAcknowledgements}:{}),ruleset:'5e-2014',ancestry:label(value.ancestry,true),className:label(value.className),subclass:label(value.subclass,true),level:value.level,counters,...(dragonbornBreath?{dragonbornBreath}:{}),...(Object.hasOwn(value,'spellLearning')?{spellLearning:validateLearning(value.spellLearning)}:{}),...(Object.hasOwn(value,'spellcasting')?{spellcasting:validateCasting(value.spellcasting)}:{}),...(Object.hasOwn(value,'saveProficiencies')?{saveProficiencies:validateSaves(value.saveProficiencies)}:{})};
}
function validateCounters(value,{uniqueNames=true}={}){
 if(!Array.isArray(value)||value.length>20)fail('Не более 20 счётчиков');
 const ids=new Set(),names=new Set();
 return value.map(counter=>{
  if(!exact(counter,['id','name','current','max',...(counter?.maximumOverridden===true?['maximumOverridden']:[])])||typeof counter.id!=='string'||!/^[a-zA-Z0-9-]{8,80}$/.test(counter.id)||ids.has(counter.id))fail('Неверный или повторный ID счётчика');
  const name=label(counter.name),key=name.toLocaleLowerCase('ru');if(uniqueNames&&names.has(key))fail('Названия счётчиков должны различаться');ids.add(counter.id);names.add(key);
  if(!Number.isSafeInteger(counter.max)||counter.max<0||counter.max>9999||!Number.isSafeInteger(counter.current)||counter.current<0||counter.current>9999)fail('Остаток и максимум счётчика: целые числа от 0 до 9999');
  return {id:counter.id,name,current:counter.current,max:counter.max,...(counter.maximumOverridden?{maximumOverridden:true}:{})};
 });
}
export function setupCharacterSheets(db){db.exec(`CREATE TABLE IF NOT EXISTS character_sheets(character_id TEXT PRIMARY KEY REFERENCES characters(id),sheet_json TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS character_sheet_changes(mutation_id TEXT PRIMARY KEY REFERENCES changes(mutation_id) DEFERRABLE INITIALLY DEFERRED,character_id TEXT NOT NULL REFERENCES characters(id),before_json TEXT NOT NULL,after_json TEXT NOT NULL)`);}
export function readCharacterSheet(db,characterId){const row=db.prepare('SELECT sheet_json FROM character_sheets WHERE character_id=?').get(characterId);return row?validateCharacterSheet(JSON.parse(row.sheet_json)):null;}
export function validateSheetCommand(input){
 if(!exact(input,['mutationId','expectedRevision','characterId','sheet'])||typeof input.characterId!=='string'||
    !/^[a-zA-Z0-9-]{8,80}$/.test(input.characterId))fail('Неверные поля команды ручного листа');
 const clearDragonbornBreath=input.sheet?.dragonbornBreath===null;
 let sheet=input.sheet;
 if(clearDragonbornBreath){
  const {dragonbornBreath,...unbound}=sheet;
  sheet=unbound;
 }
 return {characterId:input.characterId,sheet:sheet===null?null:validateCharacterSheet(sheet),
  ...(clearDragonbornBreath?{clearDragonbornBreath:true}:{})};
}
export function writeCharacterSheet(db,characterId,sheet){if(sheet===null)db.prepare('DELETE FROM character_sheets WHERE character_id=?').run(characterId);else db.prepare('INSERT INTO character_sheets VALUES (?,?) ON CONFLICT(character_id) DO UPDATE SET sheet_json=excluded.sheet_json').run(characterId,JSON.stringify(validateCharacterSheet(sheet)));}
export function saveCharacterSheet(db,payload,mutationId,activeId){if(payload.characterId!==activeId)throw new AppError(409,'Активный персонаж изменился');const before=readCharacterSheet(db,activeId);writeCharacterSheet(db,activeId,payload.sheet);db.prepare('INSERT INTO character_sheet_changes VALUES (?,?,?,?)').run(mutationId,activeId,JSON.stringify(before),JSON.stringify(payload.sheet));}
export function validateCounterCommand(input){if(!exact(input,['mutationId','expectedRevision','characterId','counterId','delta'])||![input.characterId,input.counterId].every(id=>typeof id==='string'&&/^[a-zA-Z0-9-]{8,80}$/.test(id))||![1,-1].includes(input.delta))fail('Нужны ID героя, счётчика и изменение −1 или +1');return {characterId:input.characterId,counterId:input.counterId,delta:input.delta};}
export function changeCharacterCounter(db,payload,mutationId,activeId){
 if(payload.characterId!==activeId)throw new AppError(409,'Активный персонаж изменился');
 const sheet=readCharacterSheet(db,activeId),counter=sheet?.counters.find(c=>c.id===payload.counterId);if(!counter)throw new AppError(404,'Счётчик не найден');
 const next=counter.current+payload.delta;if(!Number.isSafeInteger(next)||next<0||next>9999)throw new AppError(409,'Остаток выйдет за пределы счётчика');counter.current=next;
 saveCharacterSheet(db,{characterId:activeId,sheet},mutationId,activeId);
}
