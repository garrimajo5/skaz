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
  const keys=['mutationId','expectedRevision','characterId','field','value'];
  if(!data||typeof data!=='object'||Array.isArray(data)||Object.keys(data).length!==keys.length||
     !keys.every(key=>Object.hasOwn(data,key))||typeof data.characterId!=='string'||!/^[A-Za-z0-9-]{1,80}$/.test(data.characterId)){
    throw new AppError(422,'Неверная команда редактирования листа');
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
