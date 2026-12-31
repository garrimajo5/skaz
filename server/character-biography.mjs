import {validateStatsCommand} from './character-stats.mjs';
import Biography from '../client/character-biography.js';
import {AppError} from './state.mjs';

export function setupCharacterBiography(db){
  db.exec(`CREATE TABLE IF NOT EXISTS character_biography (
    character_id TEXT NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
    field TEXT NOT NULL,
    value TEXT NOT NULL,
    PRIMARY KEY(character_id,field)
  )`);
}

export function validateBiography(data){
  if(!data||typeof data!=='object'||Array.isArray(data))throw new AppError(422,'Нужны текстовые блоки персонажа');
  const fields=Object.entries(data);
  try {
    return Object.fromEntries(fields.map(([field,value])=>[field,Biography.validate(field,value)]).filter(([,value])=>value));
  } catch(error) {
    throw new AppError(422,error.message);
  }
}

export function validateBiographyCommand(data){
  const batch=Object.hasOwn(data??{},'changes');
  const keys=['mutationId','expectedRevision','characterId',...(batch?['changes']:['field','value'])];
  if(batch&&Object.hasOwn(data,'stats'))keys.push('stats');
  if(!data||typeof data!=='object'||Array.isArray(data)||Object.keys(data).length!==keys.length||
     !keys.every(key=>Object.hasOwn(data,key))||typeof data.characterId!=='string'||!/^[A-Za-z0-9-]{1,80}$/.test(data.characterId)){
    throw new AppError(422,'Неверная команда редактирования листа');
  }
  if(batch){
    const {characterId,changes,mutationId,expectedRevision}=data;
    // Unlike import, an explicit empty string clears that field. Omitted fields survive.
    if(!changes||typeof changes!=='object'||Array.isArray(changes)||(!Object.keys(changes).length&&!data.stats))
      throw new AppError(422,'Нет изменений листа');
    const payload={characterId,changes:{}};
    if(Object.hasOwn(data,'stats')){
      if(!data.stats)throw new AppError(422,'Нужны характеристики');
      payload.stats=validateStatsCommand({mutationId,expectedRevision,characterId,stats:data.stats}).stats;
    }
    try{
      for(const field of Object.keys(changes).sort())payload.changes[field]=Biography.validate(field,changes[field]);
    }catch(error){throw new AppError(422,error.message);}
    return payload;
  }
  try {
    return {characterId:data.characterId,field:data.field,value:Biography.validate(data.field,data.value)};
  } catch(error) {
    throw new AppError(422,error.message);
  }
}

export function readCharacterBiography(db,characterId){
  return Object.fromEntries(db.prepare('SELECT field,value FROM character_biography WHERE character_id=? ORDER BY field')
    .all(characterId).map(({field,value})=>[field,value]));
}

export function writeBiographyField(db,characterId,field,value){
  if(value===''){
    db.prepare('DELETE FROM character_biography WHERE character_id=? AND field=?').run(characterId,field);
    return;
  }
  db.prepare(`INSERT INTO character_biography(character_id,field,value) VALUES(?,?,?)
    ON CONFLICT(character_id,field) DO UPDATE SET value=excluded.value`).run(characterId,field,value);
}
