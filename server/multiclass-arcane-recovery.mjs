import {AppError} from './state.mjs';
import {previewMulticlassSlotRecovery} from './multiclass-cast-slots.mjs';
import {classSpellcastingFacts} from './multiclass-spellcasting.mjs';

export const arcaneRecoveryHistoryLimit=1000;
const integer=(value,min,max)=>Number.isSafeInteger(value)&&value>=min&&value<=max;
const exact=(value,fields)=>value&&typeof value==='object'&&!Array.isArray(value)&&
 Object.keys(value).length===fields.length&&fields.every(key=>Object.hasOwn(value,key));
const id=value=>typeof value==='string'&&/^[a-zA-Z0-9-]{8,80}$/u.test(value);
const byId=(a,b)=>a.counterId===b.counterId?0:a.counterId<b.counterId?-1:1;
const budgetFor=level=>Math.ceil(level/2);
const maximumPossibleSlots=classSpellcastingFacts({classId:'wizard',level:20}).slots;
const distinct=(rows,key)=>new Set(rows.map(row=>row[key])).size===rows.length;
export const validRecoveryDay=value=>integer(value,1,1000000);
const legacyWarning='legacy-counter-day-unconfirmed';

function legacyRecoveryCounterId(advancement){
 return advancement?.classId==='wizard'
  ? advancement.resources?.find(resource=>resource.resourceId==='class-wizard-arcane-recovery')?.counterId
  : undefined;
}

export function readArcaneRecoverySelection(value){
 const fields=['day','slots',...(Object.hasOwn(value??{},'agreedWithGm')?['agreedWithGm']:[])];
 if(!exact(value,fields)||!validRecoveryDay(value.day)||
   Object.hasOwn(value,'agreedWithGm')&&typeof value.agreedWithGm!=='boolean'||
   !Array.isArray(value.slots)||!integer(value.slots.length,1,9)||
   value.slots.some(row=>!exact(row,['counterId','count'])||!id(row.counterId)||!integer(row.count,1,4))||
   !distinct(value.slots,'counterId')) {
  throw new AppError(422,'Выбери фактический игровой день и разные счётчики потраченных ячеек');
 }
 return {day:value.day,slots:[...value.slots].sort(byId),agreedWithGm:value.agreedWithGm??false};
}

export function previewArcaneRecovery({classes,counters,confirmedBindings,records=[],day,advancement}){
 const wizard=classes.find(row=>row.classId==='wizard'&&row.confirmed===1);
 const manual=notice=>({mode:'manual',notice,day,options:[],unresolved:[]});
 if(!wizard||!integer(wizard.level,1,20))return manual('wizard-level-unconfirmed');
 const pool=previewMulticlassSlotRecovery({classes,counters,confirmedBindings,rest:'long-rest'});
 if(pool.mode!=='review'||pool.notice==='shared-pool-unconfirmed')return manual('shared-pool-unconfirmed');
 const previousUses=records.filter(row=>row.classKey===wizard.key&&row.day===day).length;
 const counterId=legacyRecoveryCounterId(advancement);
 const counter=counterId&&counters?.find(row=>row.id===counterId);
 const legacyCounter=counterId?{counterId,remaining:counter?.max===1&&integer(counter.current,0,1)?counter.current:null}:null;
 return {mode:'review',notice:pool.notice,day,classKey:wizard.key,classLevel:wizard.level,
  budget:budgetFor(wizard.level),previousUses,options:pool.changes.filter(row=>row.pool==='shared')
   .map(({circle,counterId,before,after})=>({circle,counterId,remaining:before,recoverable:after-before,standard:circle<=5})),
  unresolved:pool.unresolved.filter(row=>row.pool==='shared').map(row=>row.circle),
  ...(legacyCounter?{legacyCounter,warnings:[legacyWarning]}:{})};
}

function recoveryWarnings({classLevel,ordinal,slots,legacyCounter}){
 const cost=slots.reduce((total,row)=>total+row.circle*(row.after-row.before),0);
 return [
  ...(legacyCounter?[legacyWarning]:[]),
  ...(ordinal>1?['already-used-on-game-day']:[]),
  ...(cost>budgetFor(classLevel)?['above-wizard-recovery-budget']:[]),
  ...(slots.some(row=>row.circle>5)?['circle-above-five']:[]),
 ];
}

export function applyArcaneRecovery(plan,{day,slots,agreedWithGm},mutationId){
 if(plan.mode!=='review'||plan.day!==day)throw new AppError(409,'Пул ячеек или уровень Волшебника требуют сверки');
 const choices=slots.map(({counterId,count})=>{
  const option=plan.options.find(row=>row.counterId===counterId);
  if(!option||count>option.recoverable){
   throw new AppError(409,'Выбранная ячейка или её подтверждённый остаток изменились');
  }
  return {counterId,circle:option.circle,before:option.remaining,after:option.remaining+count,
   maximum:option.remaining+option.recoverable};
 });
 const record={mutationId,classKey:plan.classKey,day,ordinal:plan.previousUses+1,classLevel:plan.classLevel,
  slots:choices,agreedWithGm,...(plan.legacyCounter?{legacyCounter:plan.legacyCounter}:{})};
 return {...record,warnings:recoveryWarnings(record)};
}

export function normalizeArcaneRecoveryHistory(rows,graph,sheet,advancement){
 const priorCounterId=legacyRecoveryCounterId(advancement);
 const classes=graph.classes;
 const total=classes.reduce((sum,row)=>sum+(row.confirmed===1&&row.classId&&row.level!==null?row.level:NaN),0);
 if(!Number.isSafeInteger(total)||total!==sheet?.level||!Array.isArray(rows)||
   !integer(rows.length,1,arcaneRecoveryHistoryLimit))throw new Error('Invalid Wizard recovery history');
 const normalized=rows.map(row=>{
  const withLegacy=Object.hasOwn(row??{},'legacyCounter');
  if(!exact(row,['mutationId','classKey','day','ordinal','classLevel','slots','agreedWithGm','warnings',
     ...(withLegacy?['legacyCounter']:[])])||!id(row.mutationId)||withLegacy!==!!priorCounterId||
    withLegacy&&(!exact(row.legacyCounter,['counterId','remaining'])||!priorCounterId||row.legacyCounter.counterId!==priorCounterId||
     !(row.legacyCounter.remaining===null||integer(row.legacyCounter.remaining,0,1)))||
    !validRecoveryDay(row.day)||!integer(row.ordinal,1,arcaneRecoveryHistoryLimit)||!integer(row.classLevel,1,20)||
    !classes.some(origin=>origin.key===row.classKey&&origin.classId==='wizard'&&origin.level>=row.classLevel)||
    typeof row.agreedWithGm!=='boolean'||!Array.isArray(row.slots)||!integer(row.slots.length,1,9)||
    row.slots.some(slot=>!exact(slot,['counterId','circle','before','after','maximum'])||!id(slot.counterId)||
     !integer(slot.circle,1,9)||!integer(slot.maximum,1,maximumPossibleSlots[slot.circle-1])||
     !integer(slot.before,0,slot.maximum-1)||!integer(slot.after,slot.before+1,slot.maximum))||
    !distinct(row.slots,'counterId')||!distinct(row.slots,'circle'))throw new Error('Invalid Wizard recovery record');
  const warnings=recoveryWarnings(row);
  if(!Array.isArray(row.warnings)||row.warnings.length!==warnings.length||
    warnings.some((warning,index)=>warning!==row.warnings[index]))throw new Error('Invalid Wizard recovery warnings');
  const {mutationId,classKey,day,ordinal,classLevel,agreedWithGm}=row;
  const slots=[...row.slots].sort(byId).map(({counterId,circle,before,after,maximum})=>({counterId,circle,before,after,maximum}));
  return {mutationId,classKey,day,ordinal,classLevel,slots,agreedWithGm,
   ...(withLegacy?{legacyCounter:{counterId:priorCounterId,remaining:row.legacyCounter.remaining}}:{}),warnings};
 }).sort((a,b)=>a.day-b.day||a.ordinal-b.ordinal);
 if(!distinct(normalized,'mutationId')||normalized.some((row,index)=>
  row.ordinal!==(normalized[index-1]?.day===row.day?normalized[index-1].ordinal+1:1))) {
  throw new Error('Invalid Wizard recovery chronology');
 }
 return normalized;
}
