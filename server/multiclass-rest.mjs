import {AppError} from './state.mjs';
import {previewMulticlassSlotRecovery} from './multiclass-cast-slots.mjs';
import {confirmedClassRows} from './multiclass-preview.mjs';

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
 const revision=params.get('expectedRevision');
 if([...params.keys()].length!==scopeFields.length||!scopeFields.every(field=>params.has(field))||
   !/^(?:0|[1-9]\d*)$/u.test(revision)||params.get('version')!=='1') {
  throw new AppError(422,'Нужен один план отдыха для текущей версии героя');
 }
 return validateScope({version:1,characterId:params.get('characterId'),expectedRevision:Number(revision),rest:params.get('rest')});
}

export function validateMulticlassRest(input) {
 const fields=[...scopeFields,'mutationId'];
 if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).length!==fields.length||
   !fields.every(field=>Object.hasOwn(input,field))||!id(input.mutationId)) {
  throw new AppError(422,'Подтверди план отдыха и его идентификатор');
 }
 return {...validateScope(input),mutationId:input.mutationId};
}

export function projectMulticlassRest(snapshot,graph,request) {
 const {characterId,expectedRevision,rest}=request;
 if(snapshot.context.characterId!==characterId||snapshot.revision!==expectedRevision) {
  throw new AppError(409,'Герой или ревизия изменились');
 }
 const classes=confirmedClassRows(snapshot,graph);
 const allLevelsKnown=classes.every(row=>Number.isSafeInteger(row.level));
 const minimum=classes.reduce((sum,row)=>sum+(row.level??1),0);
 const total=snapshot.characterSheet?.level;
 const coherent=classes.length>0&&Number.isSafeInteger(total)&&total>=minimum&&(!allLevelsKnown||total===minimum);
 const plan=!coherent?
  {mode:'manual',notice:'class-levels-unconfirmed',changes:[],unresolved:[]}:
  previewMulticlassSlotRecovery({classes,rest,counters:snapshot.characterSheet?.counters,
   confirmedBindings:graph.slotBindings??[]});
 return {version:1,characterId,revision:snapshot.revision,rest,plan};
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
