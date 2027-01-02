import {AppError} from './state.mjs';
import {featOwnsCounter} from './class-feats.mjs';
import {resizeManagedResource} from './class-progression.mjs';
import {classSpellcastingFacts,independentPactPool,previewSpellcastingLevels} from './multiclass-spellcasting.mjs';
import {confirmedClassRows,hasCoherentMulticlassLevel} from './multiclass-preview.mjs';
import {dedicatedNaturalRecoveryCounter} from './multiclass-natural-recovery.mjs';

const fields=['version','mutationId','expectedRevision','characterId','pool','circle','counterId'];
const id=value=>typeof value==='string'&&/^[a-zA-Z0-9-]{8,80}$/u.test(value);

export function validateMulticlassSlotBinding(input) {
 const preserve=Object.hasOwn(input??{},'preserveSpent');
 const move=Object.hasOwn(input??{},'previousCircle');
 const keys=[...fields,...(preserve?['preserveSpent']:[]),...(move?['previousCircle']:[])];
 if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).length!==keys.length||
   !keys.every(field=>Object.hasOwn(input,field))||input.version!==1||!id(input.characterId)||!id(input.mutationId)||
   preserve&&(input.preserveSpent!==true||input.counterId===null)||
   move&&(!preserve||input.pool!=='pact'||!Number.isSafeInteger(input.previousCircle)||
    input.previousCircle<1||input.previousCircle>=input.circle)||
   !Number.isSafeInteger(input.expectedRevision)||input.expectedRevision<0||!['shared','pact'].includes(input.pool)||
   !Number.isSafeInteger(input.circle)||input.circle<1||input.circle>(input.pool==='pact'?5:9)||
   !(input.counterId===null||id(input.counterId))) {
  throw new AppError(422,'Выбери пул, круг и существующий счётчик или сними связь');
 }
 return Object.fromEntries(keys.map(field=>[field,input[field]]));
}

export function conflictsWithRecordedCounter(legacy,{counterId,pool,circle},graph) {
 if(dedicatedNaturalRecoveryCounter(graph,counterId)||graph.feats?.some(row=>featOwnsCounter(row.origin,counterId))||
  legacy?.events.some(row=>featOwnsCounter(row.feat,counterId)))return true;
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
 return (graph.slotBindings??[]).filter(binding=>!conflictsWithRecordedCounter(snapshot.advancement,binding,graph));
}

function slotPoolRules(snapshot,graph) {
 const classes=confirmedClassRows(snapshot,graph);
 const coherent=hasCoherentMulticlassLevel(snapshot,classes);
 const slots=coherent?previewSpellcastingLevels(classes):null;
 const pact=slots?slots.pact:coherent?independentPactPool(classes):null;
 return {slots,pact};
}

function slotMaximum({slots,pact},{pool,circle}) {
 return pool==='shared'?slots?.shared.slots[circle-1]:
  pact?.circle===circle?pact.count:slots||pact?0:undefined;
}

// A level change may expose a new maximum before the player has accepted it.
// Keep the original counter (including manual flags) untouched during preview.
function resizedSlot(counter,maximum) {
 if(!counter||!Number.isSafeInteger(maximum)||maximum<1||counter.current>counter.max||
    counter.max-counter.current>maximum)return null;
 return resizeManagedResource(counter,maximum);
}

function slotAdjustment(snapshot,graph,binding,maximum,pact) {
 const counter=snapshot.characterSheet?.counters.find(row=>row.id===binding.counterId);
 if(counter&&counter.max===maximum&&counter.current<=maximum&&maximum>0)return null;
 if(!counter||conflictsWithRecordedCounter(snapshot.advancement,binding,graph)||
    snapshot.advancement?.resources.some(row=>row.counterId===binding.counterId))return {mode:'manual'};
 // A stale Pact circle and a changed maximum are different operations.
 // Never guess between two existing Pact bindings or move a shared slot.
 const move=binding.pool==='pact'&&pact?.circle>binding.circle&&
  graph.slotBindings.filter(row=>row.pool==='pact').length===1;
 const next=resizedSlot(counter,move?pact.count:maximum);
 if(!next)return {mode:'manual'};
 const action=move?{mode:'move-pact',targetCircle:pact.circle}:{mode:'preserve-spent'};
 return {...action,spent:counter.max-counter.current,
  before:{current:counter.current,maximum:counter.max},after:{current:next.current,maximum:next.max}};
}

// Reuse the same class pools and ownership checks as the cast and write paths.
// Unlinking must remain possible when a later level changed the required maximum.
export function slotBindingChoices(snapshot,graph) {
 const counters=snapshot.characterSheet?.counters??[],bindings=graph.slotBindings??[];
 if(!counters.length&&!bindings.length)return [];
 const rules=slotPoolRules(snapshot,graph),choices=[];
 for(const pool of ['shared','pact'])for(let circle=1;circle<=9;circle++){
  const maximum=slotMaximum(rules,{pool,circle})??0;
  const bound=bindings.find(row=>row.pool===pool&&row.circle===circle);
  if(!maximum&&!bound)continue;
  const counterIds=bound?[]:counters.filter(row=>row.max===maximum&&row.current<=maximum&&
   !bindings.some(item=>item.counterId===row.id)&&
   !conflictsWithRecordedCounter(snapshot.advancement,{pool,circle,counterId:row.id},graph)).map(row=>row.id);
  const adjustment=bound&&slotAdjustment(snapshot,graph,bound,maximum,rules.pact);
  if(bound||counterIds.length)choices.push({pool,circle,maximum,counterId:bound?.counterId??null,counterIds,
   ...(adjustment?{adjustment}:{})});
 }
 return choices;
}

export function multiclassSlotWarnings(snapshot,graph) {
 if(!graph.slotBindings?.length)return [];
 const rules=slotPoolRules(snapshot,graph);
 const counters=new Map((snapshot.characterSheet?.counters??[]).map(row=>[row.id,row]));
 return graph.slotBindings.flatMap(binding=>{
  const {pool,circle,counterId}=binding;
  const maximum=slotMaximum(rules,binding);
  const counter=counters.get(counterId);
  let code;
  if(conflictsWithRecordedCounter(snapshot.advancement,binding,graph))code='counter-already-has-purpose';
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
 const priorCircle=payload.previousCircle??payload.circle;
 if(payload.previousCircle!==undefined&&graph.slotBindings?.some(row=>row.pool===payload.pool&&row.circle===payload.circle)){
  throw new AppError(409,'У нового круга Договора уже есть счётчик. Сначала сверь эту связь');
 }
 if(conflictsWithRecordedCounter(snapshot.advancement,payload,graph)||
   graph.slotBindings?.some(row=>row.counterId===payload.counterId&&(row.pool!==payload.pool||row.circle!==priorCircle))) {
  throw new AppError(409,'Этот счётчик связан с другим ресурсом. Сначала сверь или сними прежнюю связь');
 }
}

export function reconcileSlotCounter(snapshot,graph,request) {
 const {pool,circle,counterId}=request;
 const previousCircle=request.previousCircle??circle;
 const matches=graph.slotBindings?.some(row=>row.pool===pool&&row.circle===previousCircle&&row.counterId===counterId);
 if(!matches||snapshot.advancement?.resources.some(row=>row.counterId===counterId)) {
  throw new AppError(409,'Подтверди ранее привязанный счётчик. Для ресурса прежней истории требуется ручная сверка');
 }
 const counter=snapshot.characterSheet.counters.find(row=>row.id===counterId);
 const maximum=slotMaximum(slotPoolRules(snapshot,graph),request);
 const resized=resizedSlot(counter,maximum);
 if(!resized) {
  throw new AppError(409,'Нельзя обновить максимум с сохранением уже потраченных ячеек. Укажи остаток вручную');
 }
 return resized;
}

export function readSlotCounterReconciliation(db,request) {
 const row=db.prepare('SELECT before_json,after_json FROM character_sheet_changes WHERE character_id=? AND mutation_id=?')
  .get(request.characterId,request.mutationId);
 if(!row)return null;
 const balance=raw=>{
  const {current,max}=JSON.parse(raw).counters.find(counter=>counter.id===request.counterId);
  return {current,maximum:max};
 };
 return {before:balance(row.before_json),after:balance(row.after_json)};
}
