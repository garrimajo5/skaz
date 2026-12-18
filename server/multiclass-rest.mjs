import {AppError} from './state.mjs';
import {featCounterRecovery} from './class-feats.mjs';
import {previewMulticlassSlotRecovery} from './multiclass-cast-slots.mjs';
import {confirmedClassRows,hasCoherentMulticlassLevel} from './multiclass-preview.mjs';
import {usableMulticlassSlotBindings} from './multiclass-slot-binding.mjs';
import {projectArcanumGrants} from './multiclass-arcanum.mjs';
import {boundChannelDivinity} from './multiclass-combat-rules.mjs';
import {previewArcaneRecovery,readArcaneRecoverySelection,validRecoveryDay} from './multiclass-arcane-recovery.mjs';
import {previewNaturalRecovery,readNaturalRecoverySelection} from './multiclass-natural-recovery.mjs';

const rests=['short-rest','long-rest'];
const id=value=>typeof value==='string'&&/^[a-zA-Z0-9-]{8,80}$/u.test(value);
const scopeFields=['version','characterId','expectedRevision','rest'];

function validateScope({version,characterId,expectedRevision,rest}) {
 if(version!==1||!id(characterId)||!Number.isSafeInteger(expectedRevision)||expectedRevision<0||!rests.includes(rest)) {
  throw new AppError(422,'Выбери короткий или продолжительный отдых для текущей версии героя');
 }
 return {version,characterId,expectedRevision,rest};
}

export function parseMulticlassRestQuery(params) {
 const revision=params.get('expectedRevision'),rawDay=params.get('arcaneRecoveryDay');
 const fields=rawDay===null?scopeFields:[...scopeFields,'arcaneRecoveryDay'];
 if([...params.keys()].length!==fields.length||!fields.every(field=>params.has(field))||
   !/^(?:0|[1-9]\d*)$/u.test(revision)||params.get('version')!=='1') {
  throw new AppError(422,'Нужен один план отдыха для текущей версии героя');
 }
 const scope=validateScope({version:1,characterId:params.get('characterId'),expectedRevision:Number(revision),rest:params.get('rest')});
 if(rawDay===null)return scope;
 const day=Number(rawDay);
 if(scope.rest!=='short-rest'||!/^[1-9]\d*$/u.test(rawDay)||!validRecoveryDay(day)){
  throw new AppError(422,'Магическое восстановление требует короткого отдыха и игрового дня');
 }
 return {...scope,arcaneRecoveryDay:day};
}

export function validateMulticlassRest(input) {
 const withRecovery=Object.hasOwn(input??{},'arcaneRecovery'),withNature=Object.hasOwn(input??{},'naturalRecovery');
 const fields=[...scopeFields,'mutationId',...(withRecovery?['arcaneRecovery']:[]),...(withNature?['naturalRecovery']:[])];
 if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).length!==fields.length||
   !fields.every(field=>Object.hasOwn(input,field))||!id(input.mutationId)) {
  throw new AppError(422,'Подтверди план отдыха и его идентификатор');
 }
 const scope=validateScope(input);
 if((withRecovery||withNature)&&scope.rest!=='short-rest')throw new AppError(422,'Восстановление отдельных ячеек требует короткого отдыха');
 return {...scope,mutationId:input.mutationId,
  ...(withRecovery?{arcaneRecovery:readArcaneRecoverySelection(input.arcaneRecovery)}:{}),
  ...(withNature?{naturalRecovery:readNaturalRecoverySelection(input.naturalRecovery)}:{})};
}

export function projectMulticlassRest(snapshot,graph,request) {
 const {characterId,expectedRevision,rest}=request;
 if(snapshot.context.characterId!==characterId||snapshot.revision!==expectedRevision) {
  throw new AppError(409,'Герой или ревизия изменились');
 }
 const classes=confirmedClassRows(snapshot,graph);
 const coherent=hasCoherentMulticlassLevel(snapshot,classes);
 const counters=snapshot.characterSheet?.counters,confirmedBindings=usableMulticlassSlotBindings(snapshot,graph);
 const plan=coherent?previewMulticlassSlotRecovery({classes,rest,counters,confirmedBindings}):
  {mode:'manual',notice:'class-levels-unconfirmed',changes:[],unresolved:[]};
 if(plan.mode==='review'&&rest==='long-rest'){
  for(const {circle,counterId,remaining} of projectArcanumGrants(snapshot,classes)){
   if(remaining===null)plan.unresolved.push({pool:'arcanum',circle});
   else if(remaining===0)plan.changes.push({pool:'arcanum',circle,counterId,before:0,after:1});
  }
 }
 const day=request.arcaneRecovery?.day??request.arcaneRecoveryDay;
 const arcaneRecovery=day===undefined?null:coherent
  ? previewArcaneRecovery({classes,counters,confirmedBindings,records:graph.arcaneRecoveries,day,advancement:snapshot.advancement})
  : {mode:'manual',notice:'class-levels-unconfirmed',day,options:[],unresolved:[]};
 const nature=snapshot.characterSheet?previewNaturalRecovery(snapshot,graph,classes,confirmedBindings,rest,coherent):null;
 const channel=coherent?boundChannelDivinity(snapshot,classes):null;
 const channelChange=channel?.remaining!=null&&channel.remaining<channel.maximum
  ? {counterId:channel.counterId,before:channel.remaining,after:channel.maximum}:null;
 const featCharges=featCounterRecovery(snapshot,rest);
 return {version:1,characterId,revision:snapshot.revision,rest,plan,
  ...(featCharges.length?{featCharges}:{}),
  ...(arcaneRecovery?{arcaneRecovery}:{}),...(nature?{naturalRecovery:nature}:{}),
  ...(channel?{channelDivinity:{...channel,change:channelChange}}:{})};
}

export function restCharacterSheet(sheet,changes) {
 const counters=new Map(changes.map(change=>[change.counterId,change.after]));
 return {...sheet,counters:sheet.counters.map(row=>counters.has(row.id)?{...row,current:counters.get(row.id)}:row)};
}

export function multiclassRestReceipt(db,request) {
 const row=db.prepare('SELECT before_json,after_json FROM character_sheet_changes WHERE character_id=? AND mutation_id=?')
  .get(request.characterId,request.mutationId);
 if(!row)return null;
 const previous=new Map(JSON.parse(row.before_json).counters.map(({id,current})=>[id,current]));
 const changes=JSON.parse(row.after_json).counters.flatMap(({id,current})=>
  previous.get(id)===current?[]:[{counterId:id,before:previous.get(id),after:current}]);
 return {mutationId:request.mutationId,rest:request.rest,changes};
}
