import Health from '../client/health.js';
import Charges from '../client/item-charges.js';
import PersonalNote from '../client/personal-note.js';
import {castingBalance,applyCasting} from './casting.mjs';
import {AppError} from './state.mjs';
import {readCharacterSheet,saveCharacterSheet} from './character-sheet.mjs';
import {readInventory,changeCharges} from './inventory.mjs';
import {validClassSpellSource} from './multiclass-casting.mjs';
import {BOOK_RITUAL_GRANT} from './multiclass-pact-rituals.mjs';

const exact=(value,keys)=>value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key));
const fail=message=>{throw new AppError(422,message);};
const id=value=>typeof value==='string'&&/^[a-zA-Z0-9-]{1,80}$/.test(value);
export function validateResourceCommand(input){
 if(!exact(input,['mutationId','expectedRevision','context','resource','delta','before','maximum',...(Object.hasOwn(input||{},'targetMutationId')?['targetMutationId']:[])]))fail('Неверные поля операции ресурса');
 if(!exact(input.context,['campaignId','characterId','sessionId'])||!Object.values(input.context).every(id))fail('Нужен контекст операции');
 if(Object.hasOwn(input,'targetMutationId')&&(!id(input.targetMutationId)||input.targetMutationId===input.mutationId))fail('Неверная цель отмены');
 const r=input.resource;
 if(!r||!['cast','health','hp','slot','inspiration','counter','charges','note'].includes(r.kind))fail('Неизвестный ресурс');
 const keys=r.kind==='note'?['kind','text','at','time']:r.kind==='cast'?['kind','operation',r.operation==='restore'?'receipt':'command',...(r.operation==='cast'&&Object.hasOwn(r,'classSource')?['classSource']:[]),...(r.operation==='cast'&&Object.hasOwn(r,'ritualGrant')?['ritualGrant']:[]),...(r.operation==='cast'&&Object.hasOwn(r,'bookInHand')?['bookInHand']:[]),...(r.operation==='cast'&&Object.hasOwn(r,'arcanum')?['arcanum']:[]),...(r.operation==='cast'&&Object.hasOwn(r,'arcanumException')?['arcanumException']:[])]:r.kind==='health'?['kind','operation','temporaryBefore','concentrationBefore',...(Object.hasOwn(r,'checksBefore')?['checksBefore']:[]),...(Object.hasOwn(r,'deathBefore')?['deathBefore']:[]),...(['pass','fail'].includes(r.operation)?['checkId']:[]),...(r.operation==='restore'?['hpAfter','tempAfter','concentrationAfter',...(Object.hasOwn(r,'checksBefore')?['checksAfter']:[]),...(Object.hasOwn(r,'deathBefore')?['deathAfter']:[])]:[])]:r.kind==='slot'?['kind','level']:r.kind==='counter'?['kind','counterId']:r.kind==='charges'?['kind','catalogId','unit',...(Object.hasOwn(r,'agreement')?['agreement']:[])]:['kind'];
 if(!exact(r,keys))fail('Неверные поля ресурса');
 if(r.kind==='note'){
  if(input.delta!==1||input.maximum!==PersonalNote.maxCount||input.targetMutationId)fail('Неверная команда личной заметки');
  try{PersonalNote.entry(r);}catch(error){fail(error.message);}
 }
 if(r.kind==='cast'&&(!['cast','restore'].includes(r.operation)||input.delta!==1||r.operation==='restore'&&!input.targetMutationId||r.operation==='cast'&&input.targetMutationId))fail('Неверная команда сотворения');
 if(r.kind==='cast'&&(Object.hasOwn(r,'classSource')||r.command?.cost?.kind==='ritual')&&!validClassSpellSource(r.classSource)) {
  fail('Нужен подтверждённый классовый источник');
 }
 if(r.kind==='cast'&&Object.hasOwn(r,'arcanum')&&
   (r.arcanum!==true||r.command?.cost?.kind!=='counter'||!validClassSpellSource(r.classSource)))fail('Укажи подтверждённый источник Таинственного арканума');
 if(r.kind==='cast'&&Object.hasOwn(r,'arcanumException')&&
   (r.arcanumException!==true||r.command?.cost?.kind!=='counter'||Object.hasOwn(r,'classSource')))fail('Подтверди ручной расход этого счётчика');
 if(r.kind==='cast'&&Object.hasOwn(r,'ritualGrant')&&
   (r.command?.cost?.kind!=='ritual'||r.ritualGrant!==BOOK_RITUAL_GRANT))fail('Неизвестный источник ритуала');
 if(r.kind==='cast'&&Object.hasOwn(r,'bookInHand')&&
   (r.ritualGrant!==BOOK_RITUAL_GRANT||typeof r.bookInHand!=='boolean'))fail('Укажи наличие Книги теней для ритуала');
 if(r.kind==='health'&&([r.concentrationBefore,...(r.operation==='restore'?[r.concentrationAfter]:[])].some(c=>c!==null&&(typeof c!=='string'||!c.trim()||c.length>200))||!['damage','heal','temporary','restore','pass','fail','critical-damage','death-success','death-failure','death-1','death-20','death-stabilize'].includes(r.operation)||!Number.isSafeInteger(r.temporaryBefore)||r.temporaryBefore<0||r.temporaryBefore>9999||input.delta<0||r.operation==='restore'&&!input.targetMutationId))fail('Неверная операция здоровья');
 if(r.kind==='health'&&Object.hasOwn(r,'checksBefore'))for(const entries of [r.checksBefore,...(r.operation==='restore'?[r.checksAfter]:[])])if(!Array.isArray(entries)||entries.length>100)fail('Неверный список проверок');
 if(r.kind==='health'&&['pass','fail'].includes(r.operation)&&(!id(r.checkId)||input.delta!==1||!Object.hasOwn(r,'checksBefore')))fail('Неверное решение проверки');
 if(r.kind==='slot'&&![1,2,3].includes(r.level))fail('Неверный круг шаблона');
 if(r.kind==='counter'&&!id(r.counterId))fail('Неверный счётчик');
 if(r.kind==='charges'&&(typeof r.catalogId!=='string'||!/^[a-z0-9][a-z0-9:._-]{2,119}$/.test(r.catalogId)||!Number.isSafeInteger(r.unit)||r.unit<0||r.unit>998))fail('Неверный экземпляр предмета');
 if(r.kind==='charges'&&Object.hasOwn(r,'agreement')&&(!input.targetMutationId||!Charges.validAgreement(r.agreement)||r.agreement.unit!==r.unit))fail('Неверное согласование отмены зарядов');
 if(!Number.isSafeInteger(input.delta)||(!input.delta&&!(r.kind==='health'&&r.operation==='temporary'))||Math.abs(input.delta)>10000)fail('Нужно ненулевое целое приращение до 10000');
 if(!Number.isSafeInteger(input.maximum)||input.maximum<0||input.maximum>10000||!Number.isSafeInteger(input.before)||input.before<0||input.before>(r.kind==='charges'?Charges.technicalMaximum:(r.kind==='counter'||r.kind==='cast'&&(r.operation==='restore'?r.receipt?.cost:r.command?.cost)?.kind==='counter')?9999:input.maximum))fail('Неверный ожидаемый остаток');
 return {context:{campaignId:input.context.campaignId,characterId:input.context.characterId,sessionId:input.context.sessionId},resource:Object.fromEntries(keys.map(k=>[k,r[k]])),delta:input.delta,before:input.before,maximum:input.maximum,...(input.targetMutationId?{targetMutationId:input.targetMutationId}:{})};
}
export function resourceBalance(db,current,resource){
 if(resource.kind==='note')return {value:current.state.notes.length,maximum:PersonalNote.maxCount,title:'Личная заметка'};
 const sheet=current.characterSheet;
 if(resource.kind==='cast')return castingBalance(current,resource);
 if(['hp','health'].includes(resource.kind))return {value:current.state.hp,maximum:current.state.maxHp,title:'Хиты'};
 if(resource.kind==='slot'||resource.kind==='inspiration'){
  if(sheet)throw new AppError(409,'Ресурсы шаблона недоступны для собственного класса');
  return resource.kind==='slot'?{value:current.state.slots[resource.level],maximum:[4,3,2][resource.level-1],title:resource.level+' круг'}:{value:current.state.inspiration,maximum:4,title:'Вдохновение'};
 }
 if(resource.kind==='counter'){
  const counter=readCharacterSheet(db,current.context.characterId)?.counters.find(c=>c.id===resource.counterId);
  if(!counter)throw new AppError(409,'Счётчик больше не существует');
  return {value:counter.current,maximum:counter.max,title:counter.name};
 }
 const item=readInventory(db,current.context.characterId).find(item=>item.catalogId===resource.catalogId);
 const balance=Charges.balance(item,resource.unit);
 if(!balance||!Charges.validCount(balance.value))throw new AppError(409,'Экземпляр или известный остаток зарядов недоступен');
 return {...balance,title:'Заряды: '+item.entry.name.ru};
}
// Caller owns the transaction and durable mutation receipt. Never reorder or sum
// operations: clamped HP changes do not commute, and absolute edits must conflict.
export function applyResourceCommand(db,current,payload,mutationId,writeState,{ritualEntry}={}){
 if(Object.keys(payload.context).some(k=>payload.context[k]!==current.context[k]))throw new AppError(409,'Активная игра изменилась');
 const balance=resourceBalance(db,current,payload.resource);
 if(balance.value!==payload.before||balance.maximum!==payload.maximum)throw new AppError(409,'Остаток или максимум ресурса изменился. Нужна сверка очереди');
 if(payload.resource.kind==='note'){
  let notes;
  try{notes=PersonalNote.append(current.state.notes,payload.resource);}catch(error){throw new AppError(409,error.message);}
  const next={...current.state,notes};
  writeState(next);
  return {state:next,after:notes.length,title:balance.title,label:balance.title};
 }
 if(payload.resource.kind==='cast')return applyCasting(db,current,payload,mutationId,writeState,ritualEntry);
 if(payload.resource.kind==='charges'){
  const {catalogId,unit,agreement}=payload.resource;
  try{
   const result=changeCharges(db,{characterId:current.context.characterId,catalogId,unit,
    operation:payload.delta<0?'spend':'recover',amount:Math.abs(payload.delta)},mutationId,current.context.characterId,
    {restore:Boolean(payload.targetMutationId),expectedAgreement:agreement});
   return {...result,state:current.state,title:balance.title,label:balance.title+': '+balance.value+' → '+result.after};
  }catch(error){if(error instanceof AppError&&error.status===422)throw new AppError(409,error.message);throw error;}
 }
 if(payload.resource.kind==='hp'&&payload.delta<0&&(current.state.tempHp||0)>0)throw new AppError(409,'Обнови страницу: урон должен учитывать временные хиты');
 if(['health','hp'].includes(payload.resource.kind)&&current.state.concentrationChecks?.length&&!Object.hasOwn(payload.resource,'checksBefore'))throw new AppError(409,'Обнови страницу: есть вопросы концентрации');
 if(['health','hp'].includes(payload.resource.kind)&&current.state.deathSaves!==undefined&&!Object.hasOwn(payload.resource,'deathBefore'))throw new AppError(409,'Обнови страницу: сохранены спасброски от смерти');
 let after=balance.value+payload.delta,health;
 if(payload.resource.kind==='health'){try{health=Health.project(current.state.hp,current.state.maxHp,current.state.tempHp||0,payload.resource,payload.delta,current.state.concentration,current.state.concentrationChecks||[],mutationId,Health.deathState(current.state.hp,current.state.deathSaves));}catch(error){throw new AppError(409,error.message);}after=health.hp;}
 if(payload.resource.kind==='hp')after=Math.max(0,Math.min(balance.maximum,after));
 else if(!health&&(!Number.isSafeInteger(after)||after<0||after>(payload.resource.kind==='counter'?9999:balance.maximum)))throw new AppError(409,'Приращение выходит за пределы ресурса');
 const next=structuredClone(current.state),r=payload.resource;
 if(r.kind==='counter'){
  const sheet=readCharacterSheet(db,current.context.characterId);sheet.counters.find(c=>c.id===r.counterId).current=after;
  saveCharacterSheet(db,{characterId:current.context.characterId,sheet},mutationId,current.context.characterId);
 }else{
  if(health)Object.assign(next,health);else if(r.kind==='hp')next.hp=after;else if(r.kind==='slot')next.slots[r.level]=after;else next.inspiration=after;
  writeState(next);
 }
 return {state:next,after,health,title:balance.title,label:balance.title+': '+balance.value+' → '+after};
}
