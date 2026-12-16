import { AppError } from './state.mjs';
import {isArtificerSpecialtyId} from './multiclass-subclasses.mjs';
import {isNativeSubclassId} from './multiclass-native-subclass.mjs';
import {landSelectionFields,readNativeLandChoice} from './multiclass-native-land.mjs';

const selectionTargets = new Map([
 ['raise','classKey'],
 ['enter','classId'],
 ['manual',null],
]);
const characterIdPattern = /^[a-zA-Z0-9-]{8,80}$/u;
const classIdPattern = /^[a-z][a-z-]{1,39}$/u;

export function parseMulticlassPreviewQuery(params) {
 const kind = params.get('kind');
 if (!selectionTargets.has(kind)) throw new AppError(422,'Выбери действие повышения');
 const target = selectionTargets.get(kind);
 const hasIncreases=params.has('abilityIncreases'),hasSubclass=params.has('subclassId'),hasRoll=params.has('hpRoll');
 const landFields=kind==='raise'?landSelectionFields.filter(field=>params.has(field)):[];
 const fields = ['version','characterId','expectedRevision','kind',...(target?[target]:[]),...landFields,
  ...(kind==='raise'&&hasIncreases?['abilityIncreases']:[]),...(kind!=='manual'&&hasSubclass?['subclassId']:[]),
  ...(kind!=='manual'&&hasRoll?['hpRoll']:[])];
 const keys = [...params.keys()];
 if (keys.length!==fields.length || fields.some(name=>!params.has(name))) {
  throw new AppError(422,'Нужны версия, герой, ревизия и один вариант повышения');
 }
 if (params.get('version')!=='1') throw new AppError(422,'Версия предпросмотра не поддерживается');

 const characterId = params.get('characterId');
 const rawRevision = params.get('expectedRevision');
 const expectedRevision = Number(rawRevision);
 if (!characterIdPattern.test(characterId) || !/^(?:0|[1-9]\d*)$/u.test(rawRevision) || !Number.isSafeInteger(expectedRevision)) {
  throw new AppError(422,'Нужны идентификатор героя и ожидаемая ревизия');
 }
 const value = target?params.get(target):null;
 if (kind==='raise' && (!value.trim() || value.length>120 || value!==value.trim()) ||
     kind==='enter' && !classIdPattern.test(value)) throw new AppError(422,'Нужен ключ выбранного класса');
 let abilityIncreases;
 if(hasIncreases){
  const raw=params.get('abilityIncreases');
  try{
   if(raw.length>160)throw new Error('Invalid size');
   abilityIncreases=JSON.parse(raw);
   if(!abilityIncreases||typeof abilityIncreases!=='object'||Array.isArray(abilityIncreases)){
    throw new Error('Invalid object');
   }
  }catch{throw new AppError(422,'Нужен выбор прибавок характеристик');}
 }
 const rawRoll=params.get('hpRoll');
 if(hasRoll&&!/^(?:[1-9]|1[0-2])$/u.test(rawRoll))throw new AppError(422,'Укажи результат броска кости хитов');
 const subclassId=params.get('subclassId');
 if(hasSubclass&&!isNativeSubclassId(subclassId)&&!(kind==='raise'&&isArtificerSpecialtyId(subclassId))){
  throw new AppError(422,'Выбери поддержанный подкласс 2014');
 }
 const land=readNativeLandChoice(Object.fromEntries(landFields.map(field=>[field,params.get(field)])));
 return {characterId,expectedRevision,selection:{kind,...(target?{[target]:value}:{}),...(hasSubclass?{subclassId}:{}),...land},
  ...(hasIncreases?{abilityIncreases}:{}),...(hasRoll?{hpRoll:Number(rawRoll)}:{})};
}
