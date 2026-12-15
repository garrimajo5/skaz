import { AppError } from './state.mjs';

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
 const fields = ['version','characterId','expectedRevision','kind',...(target?[target]:[])];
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
 return {characterId,expectedRevision,selection:{kind,...(target?{[target]:value}:{})}};
}
