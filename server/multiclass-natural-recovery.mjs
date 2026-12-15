import {isDeepStrictEqual} from 'node:util';
import {AppError} from './state.mjs';
import {naturalRecoveryOrigin} from './class-divine-land.mjs';
import {landSubclassId,verifiedCircle} from './multiclass-native-land.mjs';
import {legacyClassRow} from './multiclass-legacy-evidence.mjs';
import {previewMulticlassSlotRecovery} from './multiclass-cast-slots.mjs';
import {classSpellcastingFacts} from './multiclass-spellcasting.mjs';

export const naturalRecoveryHistoryLimit=1000;
const origin=naturalRecoveryOrigin();
const counterName='Естественное восстановление';
const maximumStandardCircle=5;
const maximumSlots=classSpellcastingFacts({classId:'druid',level:20}).slots;
const integer=(value,min,max)=>Number.isSafeInteger(value)&&value>=min&&value<=max;
const exact=(value,fields)=>value&&typeof value==='object'&&!Array.isArray(value)&&
 Object.keys(value).length===fields.length&&fields.every(field=>Object.hasOwn(value,field));
const id=value=>typeof value==='string'&&/^[a-zA-Z0-9-]{8,80}$/u.test(value);
const byCounter=(a,b)=>a.counterId===b.counterId?0:a.counterId<b.counterId?-1:1;
const distinct=(rows,key)=>new Set(rows.map(row=>row[key])).size===rows.length;
const budgetFor=level=>Math.ceil(level/2);

function nativeRecoveryEvents(graph,classKey){
 const marked=new Set((graph.eventReviews??[]).filter(row=>row.review?.nativeNaturalRecovery).map(row=>row.eventKey));
 return graph.events.filter(event=>event.classKey===classKey&&marked.has(event.key));
}

export function usesNativeNaturalRecovery(graph){
 return graph?.eventReviews?.some(row=>Object.hasOwn(row?.review??{},'nativeNaturalRecovery'))??false;
}

export function dedicatedNaturalRecoveryCounter(graph,counterId){
 return counterId===origin.counterId&&usesNativeNaturalRecovery(graph);
}

export function prepareNativeNaturalRecovery(sheet,graph,event){
 if(event.classAfter<2||event.heroAfter>20||!verifiedCircle(graph,event)||nativeRecoveryEvents(graph,event.classKey).length)return null;
 if(sheet.counters.length>=20||graph.slotBindings?.some(row=>row.counterId===origin.counterId)||
   sheet.counters.some(row=>row.id===origin.counterId||row.name.toLocaleLowerCase('ru')===counterName.toLocaleLowerCase('ru')))return null;
 return {origin:{...origin},counter:{id:origin.counterId,name:counterName,current:1,max:1}};
}

export function validateNativeNaturalRecovery(value,context){
 const {event,newClass}=context??{};
 if(!event||newClass?.classId!=='druid'||newClass.confirmed!==1||event.classAfter<2||event.heroAfter>20||
   !verifiedCircle(context,event)||nativeRecoveryEvents(context,event.classKey).some(row=>row.key!==event.key)||
   !isDeepStrictEqual(value,origin)){
  throw new Error('Invalid Natural Recovery origin');
 }
}

function boundRecoveryOrigin(advancement,graph,druid){
 if(advancement?.subclass?.id===landSubclassId&&legacyClassRow(advancement,graph)?.key===druid.key&&
   isDeepStrictEqual(advancement.subclass.naturalRecovery,origin))return origin;
 return nativeRecoveryEvents(graph,druid.key).length?origin:null;
}

export function previewNaturalRecovery(snapshot,graph,classes,confirmedBindings,rest,coherent){
 const druid=classes.find(row=>row.classId==='druid'&&row.confirmed===1);
 if(!druid||!integer(druid.level,2,20))return null;
 const recorded=boundRecoveryOrigin(snapshot.advancement,graph,druid);
 if(!recorded&&druid.subclassId!==landSubclassId)return null;
 const {counters}=snapshot.characterSheet;
 const counter=recorded&&counters.find(row=>row.id===recorded.counterId);
 const remaining=counter?.max===1&&integer(counter.current,0,1)?counter.current:null;
 const facts={classKey:druid.key,classLevel:druid.level,budget:budgetFor(druid.level),
  maximumStandardCircle,counterId:recorded?.counterId??null,remaining};
 const manual=notice=>({mode:'manual',notice,...facts,options:[],unresolved:[],change:null});
 if(remaining===null)return manual('natural-recovery-counter-unconfirmed');
 if(rest==='long-rest')return {...facts,mode:'review',options:[],unresolved:[],
  change:remaining===0?{counterId:recorded.counterId,before:0,after:1}:null};
 if(!coherent)return manual('class-levels-unconfirmed');
 const pool=previewMulticlassSlotRecovery({classes,counters,confirmedBindings,rest:'long-rest'});
 if(pool.mode!=='review'||pool.notice==='shared-pool-unconfirmed')return manual('shared-pool-unconfirmed');
 return {...facts,mode:'review',notice:pool.notice,change:null,
  options:pool.changes.filter(row=>row.pool==='shared').map(({circle,counterId,before,after})=>({
   circle,counterId,remaining:before,recoverable:after-before,standard:circle<=maximumStandardCircle,
  })),unresolved:pool.unresolved.filter(row=>row.pool==='shared').map(row=>row.circle)};
}

export function readNaturalRecoverySelection(value){
 const fields=['slots',...(Object.hasOwn(value??{},'agreedWithGm')?['agreedWithGm']:[])];
 if(!exact(value,fields)||Object.hasOwn(value,'agreedWithGm')&&typeof value.agreedWithGm!=='boolean'||
   !Array.isArray(value.slots)||!integer(value.slots.length,1,9)||
   value.slots.some(row=>!exact(row,['counterId','count'])||!id(row.counterId)||!integer(row.count,1,4))||
   !distinct(value.slots,'counterId')){
  throw new AppError(422,'Выбери разные счётчики потраченных ячеек для Естественного восстановления');
 }
 return {slots:[...value.slots].sort(byCounter),agreedWithGm:value.agreedWithGm??false};
}

function recoveryWarnings({classLevel,remainingBefore,slots}){
 const cost=slots.reduce((total,row)=>total+row.circle*(row.after-row.before),0);
 return [
  ...(remainingBefore===0?['natural-recovery-already-used']:[]),
  ...(cost>budgetFor(classLevel)?['above-druid-recovery-budget']:[]),
  ...(slots.some(row=>row.circle>maximumStandardCircle)?['circle-above-five']:[]),
 ];
}

export function applyNaturalRecovery(plan,{slots,agreedWithGm},mutationId,previousRestoration=[]){
 if(plan?.mode!=='review'||plan.remaining===null)throw new AppError(409,'Нужен подтверждённый счётчик Естественного восстановления и пул ячеек');
 const restored=slots.map(({counterId,count})=>{
  const option=plan.options.find(row=>row.counterId===counterId);
  if(!option)throw new AppError(409,'Выбранная ячейка или её подтверждённый остаток изменились');
  const {circle,remaining,recoverable}=option;
  const before=previousRestoration.find(row=>row.counterId===counterId)?.after??remaining;
  const maximum=remaining+recoverable;
  if(before+count>maximum)throw new AppError(409,'Восстановление превышает число потраченных ячеек');
  return {counterId,circle,before,after:before+count,maximum};
 });
 const record={mutationId,classKey:plan.classKey,classLevel:plan.classLevel,counterId:plan.counterId,
  remainingBefore:plan.remaining,remainingAfter:0,slots:restored,agreedWithGm};
 return {...record,warnings:recoveryWarnings(record)};
}

export function normalizeNaturalRecoveryHistory(records,graph,advancement){
 if(!Array.isArray(records)||!integer(records.length,1,naturalRecoveryHistoryLimit)){
  throw new Error('Invalid Natural Recovery history');
 }
 const normalized=records.map(record=>{
  const druid=graph.classes.find(row=>row.classId==='druid'&&row.confirmed===1&&row.key===record?.classKey);
  const fields=['mutationId','classKey','classLevel','counterId','remainingBefore','remainingAfter','slots','agreedWithGm','warnings'];
  const earlier=graph.arcaneRecoveries?.find(item=>item.mutationId===record?.mutationId)?.slots??[];
  if(!exact(record,fields)||!druid||!integer(record.classLevel,2,Math.min(druid.level,20))||!id(record.mutationId)||
    record.counterId!==boundRecoveryOrigin(advancement,graph,druid)?.counterId||
    nativeRecoveryEvents(graph,druid.key).some(event=>event.classAfter>record.classLevel)||!integer(record.remainingBefore,0,1)||
    record.remainingAfter!==0||typeof record.agreedWithGm!=='boolean'||!Array.isArray(record.slots)||
    !integer(record.slots.length,1,9)||record.slots.some(slot=>
     !exact(slot,['counterId','circle','before','after','maximum'])||!id(slot.counterId)||slot.counterId===record.counterId||
     !integer(slot.circle,1,9)||!integer(slot.maximum,1,maximumSlots[slot.circle-1])||
     !integer(slot.before,0,slot.maximum-1)||!integer(slot.after,slot.before+1,slot.maximum))||
    !distinct(record.slots,'counterId')||!distinct(record.slots,'circle')||
    record.slots.some(slot=>earlier.some(prior=>(prior.counterId===slot.counterId||prior.circle===slot.circle)&&
     (prior.counterId!==slot.counterId||prior.after!==slot.before||prior.circle!==slot.circle||prior.maximum!==slot.maximum)))||
    !isDeepStrictEqual(record.warnings,recoveryWarnings(record))){
   throw new Error('Invalid Natural Recovery record');
  }
  return {...record,slots:[...record.slots].sort(byCounter)};
 }).sort((a,b)=>a.mutationId===b.mutationId?0:a.mutationId<b.mutationId?-1:1);
 if(!distinct(normalized,'mutationId'))throw new Error('Duplicate Natural Recovery receipt');
 return normalized;
}
