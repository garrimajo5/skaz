import {AppError} from './state.mjs';
import {classSpellcastingFacts,independentPactPool,previewSpellcastingLevels} from './multiclass-spellcasting.mjs';
import {confirmedClassRows,hasCoherentMulticlassLevel} from './multiclass-preview.mjs';

const fields=['version','mutationId','expectedRevision','characterId','pool','circle','counterId'];
const id=value=>typeof value==='string'&&/^[a-zA-Z0-9-]{8,80}$/u.test(value);

export function validateMulticlassSlotBinding(input) {
 if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).length!==fields.length||
   !fields.every(field=>Object.hasOwn(input,field))||input.version!==1||!id(input.characterId)||!id(input.mutationId)||
   !Number.isSafeInteger(input.expectedRevision)||input.expectedRevision<0||!['shared','pact'].includes(input.pool)||
   !Number.isSafeInteger(input.circle)||input.circle<1||input.circle>(input.pool==='pact'?5:9)||
   !(input.counterId===null||id(input.counterId))) {
  throw new AppError(422,'Выбери пул, круг и существующий счётчик или сними связь');
 }
 return Object.fromEntries(fields.map(field=>[field,input[field]]));
}

export function conflictsWithRecordedCounter(legacy,{counterId,pool,circle}) {
 if(!legacy)return false;
 const dedicated=[...(legacy.signatureCounters??[]),...(legacy.fiendResources??[]),legacy.subclass?.naturalRecovery];
 if(dedicated.some(row=>row?.counterId===counterId))return true;
 const previous=legacy.resources.find(row=>row.counterId===counterId);
 if(!previous)return false;
 const prefix='class-'+legacy.classId+'-';
 if(pool==='shared')return previous.resourceId!==prefix+'slot-'+circle;
 const pact=classSpellcastingFacts(legacy)?.pact;
 return previous.resourceId!==prefix+'pact-slots'||pact?.circle!==circle;
}

export function usableMulticlassSlotBindings(snapshot,graph) {
 return (graph.slotBindings??[]).filter(binding=>!conflictsWithRecordedCounter(snapshot.advancement,binding));
}

export function multiclassSlotWarnings(snapshot,graph) {
 if(!graph.slotBindings?.length)return [];
 const classes=confirmedClassRows(snapshot,graph);
 const coherent=hasCoherentMulticlassLevel(snapshot,classes);
 const slots=coherent?previewSpellcastingLevels(classes):null;
 const pact=slots?slots.pact:coherent?independentPactPool(classes):null;
 const counters=new Map((snapshot.characterSheet?.counters??[]).map(row=>[row.id,row]));
 return graph.slotBindings.flatMap(binding=>{
  const {pool,circle,counterId}=binding;
  const maximum=pool==='shared'?slots?.shared.slots[circle-1]:
   pact?.circle===circle?pact.count:slots||pact?0:undefined;
  const counter=counters.get(counterId);
  let code;
  if(conflictsWithRecordedCounter(snapshot.advancement,binding))code='counter-already-has-purpose';
  else if(maximum===undefined)code='slot-rules-unconfirmed';
  else if(!maximum)code='slot-not-in-current-pool';
  else if(counter?.max!==maximum||counter.current>maximum)code='slot-balance-requires-review';
  return code?[{pool,circle,counterId,code}]:[];
 });
}

export function confirmSlotBinding(snapshot,graph,payload) {
 if(!snapshot.characterSheet||!graph.classes.length)throw new AppError(409,'Сначала сохрани состав классов и счётчики героя');
 if(payload.counterId===null)return;
 if(!snapshot.characterSheet.counters.some(row=>row.id===payload.counterId)) {
  throw new AppError(409,'Счётчик отсутствует на листе героя');
 }
 if(conflictsWithRecordedCounter(snapshot.advancement,payload)||
   graph.slotBindings?.some(row=>row.counterId===payload.counterId&&(row.pool!==payload.pool||row.circle!==payload.circle))) {
  throw new AppError(409,'Этот счётчик связан с другим ресурсом. Сначала сверь или сними прежнюю связь');
 }
}
