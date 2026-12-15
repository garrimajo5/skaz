import {createHash} from 'node:crypto';
import {AppError} from './state.mjs';
import {recognizedSheetClass} from './class-progression.mjs';
import {confirmedSubclassLevel} from './multiclass-subclasses.mjs';
import {requiresNativeSubclassEvent} from './multiclass-native-subclass.mjs';
import {isSpecialtySpellOrigin} from './class-artificer-specialty-spells.mjs';

const exact=(value,keys)=>value&&typeof value==='object'&&!Array.isArray(value)&&
 Object.keys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key));
const id=value=>typeof value==='string'&&/^[a-zA-Z0-9-]{8,80}$/u.test(value);
const canonical=value=>typeof value==='string'&&recognizedSheetClass(value)?.slug===value;
const level=value=>value===null||Number.isSafeInteger(value)&&value>=1;
const manualKey=name=>'profile-manual-'+createHash('sha256').update(name.toLocaleLowerCase('ru')).digest('hex').slice(0,20);
const classKey=classId=>'profile-'+classId;
const rowKey=row=>row.classId?classKey(row.classId):manualKey(row.manualName);

function confirmClass(input) {
 const explicit=Object.hasOwn(input??{},'subclassId');
 if(exact(input,['classId','level',...(explicit?['subclassId']:[])])&&canonical(input.classId)&&level(input.level)) {
  if(explicit&&requiresNativeSubclassEvent(input.subclassId)){
   throw new AppError(422,'Выбери домен, круг или клятву при входе или повышении этого класса');
  }
  if(explicit&&input.subclassId!==null&&
    (input.level===null||confirmedSubclassLevel(input.classId,input.subclassId)===null)){
   throw new AppError(422,'Выбери подтверждённую специализацию этого класса и укажи уровень');
  }
  return {key:classKey(input.classId),classId:input.classId,manualName:null,level:input.level,confirmed:input.level===null?0:1,
   ...(explicit?{subclassId:input.subclassId}:{})};
 }
 if(exact(input,['manualName','level'])&&typeof input.manualName==='string'&&input.manualName.trim()&&
   input.manualName.length<=80&&!/[\u0000-\u001f\u007f]/u.test(input.manualName)&&level(input.level)) {
  const name=input.manualName.trim();
  return {key:manualKey(name),classId:null,manualName:name,level:input.level,confirmed:0};
 }
 throw new AppError(422,'Выбери класс и укажи уровень либо сохрани своё название');
}

export function validateMulticlassBaseline(input) {
 const fields=['version','mutationId','expectedRevision','characterId','classes','firstClassId'];
 if(!exact(input,fields)||input.version!==1||!id(input.characterId)||!id(input.mutationId)||
   !Number.isSafeInteger(input.expectedRevision)||input.expectedRevision<0||
   !Array.isArray(input.classes)||!input.classes.length||input.classes.length>40||
   !(input.firstClassId===null||canonical(input.firstClassId))) {
  throw new AppError(422,'Подтверди состав классов для текущей версии героя');
 }
 const {version,mutationId,expectedRevision,characterId,firstClassId}=input;
 const rows=input.classes.map(confirmClass).sort((a,b)=>a.key<b.key?-1:1);
 const classes=rows.map(({subclassId,...row})=>row);
 const specialtyChoices=rows.filter(row=>Object.hasOwn(row,'subclassId'))
  .map(({key,classId,subclassId})=>({classKey:key,classId,subclassId}));
 if(new Set(classes.map(row=>row.key)).size!==classes.length)throw new AppError(422,'Один класс должен быть указан одной строкой');
 if(firstClassId!==null&&!classes.some(row=>row.classId===firstClassId)) {
  throw new AppError(422,'Начальный класс должен присутствовать в составленном списке');
 }
 return {version,mutationId,expectedRevision,characterId,classes,firstClassKey:firstClassId===null?null:classKey(firstClassId),
  ...(specialtyChoices.length?{specialtyChoices}:{})};
}

export function isEditableMulticlassBaseline(graph) {
 return graph.classes.length>0&&graph.classes.every(row=>row.key===rowKey(row))&&
  !graph.events.length&&graph.spells.every(row=>isSpecialtySpellOrigin(row,graph))&&
  !graph.slotBindings?.length&&!graph.spellAgreements?.length&&!graph.arcaneRecoveries?.length;
}

export function baselineGraph(request,previous=null) {
 const choices=new Map(previous?.subclasses?.map(({classKey,subclassId})=>[classKey,subclassId]));
 for(const {classKey,subclassId} of request.specialtyChoices??[])choices.set(classKey,subclassId);
 const subclasses=request.classes.flatMap(row=>{
  const subclassId=choices.get(row.key);
  if(!subclassId)return [];
  if(row.confirmed!==1)throw new AppError(409,'Сначала сверь подтверждённую специализацию для этого класса');
  return [{classKey:row.key,subclassId,origin:'confirmed'}];
 });
 const graph={classes:request.classes,firstClassKey:request.firstClassKey,events:[],feats:[],
  ...(subclasses.length?{subclasses}:{})};
 return {...graph,spells:previous?.spells.filter(row=>isSpecialtySpellOrigin(row,graph))??[]};
}
