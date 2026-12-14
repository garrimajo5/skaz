import Health from '../client/health.js';
import Casting from '../client/casting.js';
import Charges from '../client/item-charges.js';
import CoinWallet from '../client/coin-wallet.js';
import {AppError} from './state.mjs';
import {resourceBalance} from './resource-operations.mjs';
import {inventoryInverse} from './inventory.mjs';

export function setupResourceHistory(db){
 db.exec(`CREATE TABLE IF NOT EXISTS resource_changes (
 mutation_id TEXT PRIMARY KEY REFERENCES changes(mutation_id) DEFERRABLE INITIALLY DEFERRED,
 data_json TEXT NOT NULL, undo_target TEXT UNIQUE REFERENCES resource_changes(mutation_id))`);
}
export function recordResource(db,id,payload,after,undoTarget=null){
 // Undo readers also inspect the original command before applying the inverse.
 const resource=payload.castingOrigin?.mode==='ritual'
  ? {...payload.resource,command:{...payload.resource.command,cost:null}}
  : payload.resource;
 db.prepare('INSERT INTO resource_changes VALUES (?,?,?)').run(id,JSON.stringify({...payload,resource,after}),undoTarget);
}
export function independentResourcesSince(db,revision,payload){
 const rows=db.prepare('SELECT r.data_json FROM changes c LEFT JOIN resource_changes r ON r.mutation_id=c.mutation_id WHERE c.revision>? ORDER BY c.revision').all(revision);
 return rows.length>0&&rows.every(row=>{
  if(!row.data_json)return false;
  const other=JSON.parse(row.data_json);
  return other.context.characterId!==payload.context.characterId||!Health.overlaps(other.resource,payload.resource);
 });
}
export function resourceReceipt(db,id){
 const row=db.prepare('SELECT r.data_json,c.revision FROM resource_changes r JOIN changes c ON c.mutation_id=r.mutation_id WHERE r.mutation_id=?').get(id);
 if(!row)return null;
 const payload=JSON.parse(row.data_json);
 if(payload.castingOrigin?.mode==='ritual'){
  payload.resource.command.cost={kind:'ritual',level:payload.castingOrigin.circle};
 }
 return {mutationId:id,revision:row.revision,...payload};
}
export function inverseResource(db,current,target){
 const row=db.prepare('SELECT r.*,c.revision FROM resource_changes r JOIN changes c ON c.mutation_id=r.mutation_id WHERE r.mutation_id=?').get(target);
 if(!row)throw new AppError(404,'Операция ресурса не найдена');
 const value=JSON.parse(row.data_json);
 if(value.resource.kind==='note')throw new AppError(409,'Личная заметка не отменяется из истории ресурсов');
 if(Object.keys(current.context).some(k=>current.context[k]!==value.context[k]))throw new AppError(409,'Отмена относится к другой игре или сессии');
 if(row.undo_target||db.prepare('SELECT 1 FROM resource_changes WHERE undo_target=?').get(target))throw new AppError(409,'Эта операция уже отменена или сама является отменой');
 // Unknown/absolute operations are a barrier. Never reinterpret an older balance
 // through an absolute edit, even when it happens to have the same final value.
 if(db.prepare('SELECT 1 FROM changes c LEFT JOIN resource_changes r ON r.mutation_id=c.mutation_id WHERE c.revision>? AND r.mutation_id IS NULL LIMIT 1').get(row.revision))throw new AppError(409,'После действия были другие правки. Нужна ручная сверка');
 const balance=resourceBalance(db,current,value.resource),delta=value.before-value.after;
 const later=db.prepare('SELECT r.data_json FROM changes c JOIN resource_changes r ON r.mutation_id=c.mutation_id WHERE c.revision>?').all(row.revision).map(r=>JSON.parse(r.data_json));
 const conflict=later.find(r=>r.context.characterId===current.context.characterId&&Health.overlaps(r.resource,value.resource)&&(['health','cast'].includes(r.resource.kind)||['health','cast'].includes(value.resource.kind)));
 if(conflict){
  const messages={
   health:'После этого действия менялось здоровье. Проверь его состояние.',
   hp:'После этого действия менялось здоровье. Проверь его состояние.',
   cast:'Позже появилась другая запись о сотворении. Проверь историю и остаток ресурсов.',
  };
  throw new AppError(409,messages[conflict.resource.kind]??'После этого действия менялся связанный ресурс. Проверь его остаток.');
 }
 if(value.resource.kind==='cast'){
  try{Casting.restore(current,value.casting);}catch(error){throw new AppError(409,error.message);}
  if(value.casting.cost===null&&!value.casting.changesFocus)throw new AppError(409,'Заговор не изменил ресурсы');
  return {context:current.context,resource:{kind:'cast',operation:'restore',receipt:value.casting},delta:1,before:balance.value,maximum:balance.maximum};
 }
 if(value.resource.kind==='health'){
  if(Object.hasOwn(value.resource,'deathBefore')&&JSON.stringify(current.state.deathSaves)!==JSON.stringify(value.deathAfter))throw new AppError(409,'Спасброски от смерти изменились');
  if(Object.hasOwn(value.resource,'checksBefore')&&JSON.stringify(current.state.concentrationChecks||[])!==JSON.stringify(value.checksAfter))throw new AppError(409,'Вопросы концентрации изменились');
  if(balance.maximum!==value.maximum||balance.value!==value.after||(current.state.tempHp||0)!==value.tempAfter||current.state.concentration!==value.concentrationAfter||(value.before===value.after&&value.resource.temporaryBefore===value.tempAfter&&value.resource.concentrationBefore===value.concentrationAfter&&JSON.stringify(value.resource.checksBefore||[])===JSON.stringify(value.checksAfter||[])&&JSON.stringify(value.resource.deathBefore)===JSON.stringify(value.deathAfter)))throw new AppError(409,'Здоровье изменилось или операция ничего не изменила');
  return {context:current.context,resource:{kind:'health',operation:'restore',temporaryBefore:current.state.tempHp||0,concentrationBefore:current.state.concentration,...(Object.hasOwn(value.resource,'checksBefore')?{checksBefore:current.state.concentrationChecks||[]}:{}),...(Object.hasOwn(value.resource,'deathBefore')?{deathBefore:current.state.deathSaves}:{}),hpAfter:value.before,tempAfter:value.resource.temporaryBefore,concentrationAfter:value.resource.concentrationBefore,...(Object.hasOwn(value.resource,'checksBefore')?{checksAfter:value.resource.checksBefore}:{}),...(Object.hasOwn(value.resource,'deathBefore')?{deathAfter:value.resource.deathBefore}:{})},delta:1,before:balance.value,maximum:balance.maximum};
 }
 if(value.resource.kind==='charges'){
  const {catalogId,unit}=value.resource,after=Charges.project(balance,delta<0?'spend':'recover',Math.abs(delta),{restore:true});
  if(after.error||balance.maximum!==value.maximum)throw new AppError(409,'Обратное изменение не укладывается в текущие границы зарядов');
  const snapshot=db.prepare('SELECT before_json FROM inventory_changes WHERE mutation_id=?').get(target);
  const prior=snapshot&&JSON.parse(snapshot.before_json).find(item=>item.catalogId===catalogId);
  const agreement=Charges.agreementFor(prior,unit,after.next);
  return {context:current.context,resource:{kind:'charges',catalogId,unit,...(agreement?{agreement}:{})},delta,before:balance.value,maximum:balance.maximum};
 }
 if(!delta||balance.maximum!==value.maximum||balance.value+delta<0||balance.value+delta>(value.resource.kind==='counter'?9999:balance.maximum))throw new AppError(409,'Обратное изменение не укладывается в текущие границы ресурса');
 return {context:current.context,resource:value.resource,delta,before:balance.value,maximum:balance.maximum};
}
export function historyDetail(db,row,current){
 const resource=db.prepare('SELECT * FROM resource_changes WHERE mutation_id=?').get(row.mutation_id);
 const changes=[];
 if(resource){
  const r=JSON.parse(resource.data_json);
  if(r.resource.kind==='note'){changes.push({resource:{kind:'note'},before:r.before,after:r.after});}
  else if(r.resource.kind==='cast'){
   const c=r.casting||r.resource.receipt,undo=r.resource.operation==='restore';
   if(c.record)changes.push({resource:{kind:'manualCast'},record:c.record,undone:undo});
   else if(c.cost)changes.push({resource:c.cost,before:undo?c.after:c.before,after:undo?c.before:c.after});
   if(c.changesFocus){
    const [before,after]=undo?[c.focusAfter,c.focusBefore]:[c.focusBefore,c.focusAfter];
    changes.push({resource:{kind:'concentration'},before:before.concentration,after:after.concentration});
    if(before.checks.length||after.checks.length)changes.push({resource:{kind:'concentrationChecks'},before:before.checks.length,after:after.checks.length});
   }
  }else if(r.resource.kind==='health'){changes.push({resource:{kind:'hp'},before:r.before,after:r.after},{resource:{kind:'tempHp'},before:r.resource.temporaryBefore,after:r.tempAfter});if(r.deathAfter&&JSON.stringify(r.resource.deathBefore)!==JSON.stringify(r.deathAfter))changes.push({resource:{kind:'deathSaves'},before:JSON.stringify(r.resource.deathBefore),after:JSON.stringify(r.deathAfter)});if(Object.hasOwn(r.resource,'checksBefore')&&JSON.stringify(r.resource.checksBefore)!==JSON.stringify(r.checksAfter))changes.push({resource:{kind:'concentrationChecks'},before:r.resource.checksBefore.length,after:r.checksAfter.length});if(r.resource.concentrationBefore!==r.concentrationAfter)changes.push({resource:{kind:'concentration'},before:r.resource.concentrationBefore,after:r.concentrationAfter});}else changes.push({resource:{...r.resource,...(['counter','charges'].includes(r.resource.kind)&&r.title?{name:r.title}:{})},before:r.before,after:r.after});
 }else{
  const before=JSON.parse(row.before_json),after=JSON.parse(row.after_json);
  for(const key of ['hp','tempHp','maxHp','gold','inspiration'])if(before[key]!==after[key])changes.push({resource:{kind:key},before:before[key],after:after[key]});
  for(const coin of CoinWallet.extraKinds){
   const old=before.coins?.[coin]??0, next=after.coins?.[coin]??0;
   if(old!==next)changes.push({resource:{kind:'coin',coin},before:old,after:next});
  }
  for(const level of [1,2,3])if(before.slots?.[level]!==after.slots?.[level])changes.push({resource:{kind:'slot',level},before:before.slots?.[level],after:after.slots?.[level]});
  const sheet=db.prepare('SELECT before_json,after_json FROM character_sheet_changes WHERE mutation_id=?').get(row.mutation_id);
  if(sheet){const a=JSON.parse(sheet.before_json)?.counters||[],b=JSON.parse(sheet.after_json)?.counters||[];for(const id of new Set([...a,...b].map(c=>c.id))){const x=a.find(c=>c.id===id),y=b.find(c=>c.id===id);if(x?.current!==y?.current||x?.max!==y?.max)changes.push({resource:{kind:'counter',counterId:id,name:y?.name||x?.name},before:x?.current??null,after:y?.current??null,beforeMax:x?.max??null,afterMax:y?.max??null});}}
  const inventory=db.prepare('SELECT before_json,after_json FROM inventory_changes WHERE mutation_id=?').get(row.mutation_id);
  if(inventory){const a=JSON.parse(inventory.before_json),b=JSON.parse(inventory.after_json);for(const id of new Set([...a,...b].map(i=>i.catalogId))){const x=a.find(i=>i.catalogId===id),y=b.find(i=>i.catalogId===id),name=(y||x).entry.name.ru;if((x?.quantity||0)!==(y?.quantity||0))changes.push({resource:{kind:'quantity',catalogId:id,name},before:x?.quantity||0,after:y?.quantity||0});for(let unit=0;unit<Math.max(x?.quantity||0,y?.quantity||0);unit++){const old=x?.chargeCounts?.[unit]??null,next=y?.chargeCounts?.[unit]??null;if(old!==next)changes.push({resource:{kind:'charges',catalogId:id,unit,name},before:old,after:next});}}}
 }
 let undoReason='Для этой записи доступна ручная сверка',canUndo=false,undoKind='resource';
 if(resource)try{inverseResource(db,current,row.mutation_id);canUndo=true;undoReason='';}catch(error){if(!(error instanceof AppError))throw error;undoReason=error.message;}
 else if(db.prepare('SELECT 1 FROM inventory_changes WHERE mutation_id=?').get(row.mutation_id))try{inventoryInverse(db,{characterId:current.context.characterId,targetMutationId:row.mutation_id},current);canUndo=true;undoReason='';undoKind='inventory';}catch(error){if(!(error instanceof AppError))throw error;undoReason=error.message;}
 return {mutationId:row.mutation_id,revision:row.revision,label:row.label,createdAt:row.created_at,changes,canUndo,undoReason,undoKind};
}
