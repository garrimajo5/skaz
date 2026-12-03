import Health from '../client/health.js';
import Conditions from '../client/conditions.js';
import Casting from '../client/casting.js';
import PersonalNote from '../client/personal-note.js';
import CoinWallet from '../client/coin-wallet.js';
export const seed = {
  hp: 28, maxHp: 38, gold: 124, slots: { 1: 3, 2: 2, 3: 1 }, inspiration: 3,
  accepted: [], dismissed: [], journal: [], notes: [], mapNotes: [], checks: {},
  eventEdits: {}, concentration: null,
  profile: { name: 'Элиан Вейл', tagline: 'Тот, кто собирает чужие истории', campaign: 'Там, где гаснут маяки' },
};

export class AppError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const fail = message => { throw new AppError(422, message); };
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
function keys(value, allowed, label) {
  if (!object(value) || Object.keys(value).some(key => !allowed.includes(key))) fail(`Некорректные поля: ${label}`);
}
function text(value, max, label, empty = true) {
  if (typeof value !== 'string' || value.length > max || (!empty && !value.trim())) fail(`Некорректный текст: ${label}`);
}
function integer(value, min, max, label) {
  if (!Number.isSafeInteger(value) || value < min || value > max) fail(`Некорректное число: ${label}`);
}
function list(value, max, label) {
  if (!Array.isArray(value) || value.length > max) fail(`Слишком много записей или неверный формат: ${label}`);
}

export function validateState(input) {
  keys(input, [...Object.keys(seed),'tempHp','concentrationChecks','deathSaves','conditions','coins'], 'состояние');
  if(input.conditions!==undefined)try{Conditions.validate(input.conditions);}catch(error){fail(error.message);}
  if(input.deathSaves!==undefined)try{Health.deathState(input.hp,input.deathSaves);}catch(error){fail(error.message);}
  if(input.concentrationChecks!==undefined){
    list(input.concentrationChecks,100,'проверки концентрации');const ids=new Set();
    for(const c of input.concentrationChecks){keys(c,['id','spell','damage','dc'],'проверка концентрации');if(Object.keys(c).length!==4||typeof c.id!=='string'||!/^[a-zA-Z0-9-]{8,80}$/.test(c.id)||ids.has(c.id))fail('Неверный ID проверки');ids.add(c.id);text(c.spell,200,'заклинание',false);integer(c.damage,1,10000,'урон');if(c.dc!==Math.max(10,Math.floor(c.damage/2))||c.spell!==input.concentration)fail('Неверная проверка концентрации');}
  }
  if(input.tempHp!==undefined)integer(input.tempHp,0,9999,'временные хиты');
  for (const key of Object.keys(seed)) if (!(key in input)) fail(`Отсутствует поле: ${key}`);
  integer(input.maxHp, 1, 999, 'максимум хитов');
  integer(input.hp, 0, input.maxHp, 'хиты');
  integer(input.gold, 0, CoinWallet.maximum, 'золото');
  let coins;
  if(Object.hasOwn(input,'coins'))try{coins=CoinWallet.validateExtra(input.coins);}catch(error){fail(error.message);}
  integer(input.inspiration, 0, 4, 'вдохновение');
  keys(input.slots, ['1', '2', '3'], 'ячейки');
  for (const [level, max] of [[1, 4], [2, 3], [3, 2]]) integer(input.slots[level], 0, max, `ячейки ${level}`);
  for (const field of ['accepted', 'dismissed']) {
    list(input[field], 3, field);
    if (new Set(input[field]).size !== input[field].length || input[field].some(id => !['quest', 'gold', 'damage'].includes(id))) fail('Неверные идентификаторы событий');
  }
  if (input.accepted.some(id => input.dismissed.includes(id))) fail('Событие не может быть одновременно принято и пропущено');
  for (const field of ['journal', 'notes']) {
    list(input[field], field === 'notes' ? PersonalNote.maxCount : 2000, field);
    const manualIds = new Set();
    for (const entry of input[field]) {
      keys(entry, ['title', 'text', 'kind', 'at', 'time'], field);
      text(entry.title, 2000, 'заголовок', false);
      text(entry.text, 4000, 'запись');
      if (entry.kind !== undefined) text(entry.kind, 80, 'тип записи');
      integer(entry.at, 0, 8640000000000000, 'время записи');
      text(entry.time, 20, 'метка времени');
      let manual;
      try { manual = Casting.readManualNote(entry); } catch (error) { fail(error.message); }
      if (manual) {
        if(field!=='notes'||manualIds.has(manual.id))fail('Неверное место или повтор ручного сотворения');
        manualIds.add(manual.id);
      }
    }
  }
  list(input.mapNotes, 1000, 'заметки карты');
  for (const note of input.mapNotes) {
    keys(note, ['place', 'text'], 'заметка карты');
    if (!['lighthouse', 'town', 'forest'].includes(note.place)) fail('Неизвестное место');
    text(note.text, 2000, 'заметка карты', false);
  }
  keys(input.checks, ['q0', 'q1', 'q2'], 'этапы задания');
  if (Object.values(input.checks).some(value => typeof value !== 'boolean')) fail('Неверное состояние этапа');
  keys(input.eventEdits, ['quest', 'gold', 'damage'], 'уточнения событий');
  if (input.eventEdits.quest !== undefined) text(input.eventEdits.quest, 2000, 'зацепка', false);
  for (const field of ['gold', 'damage']) if (input.eventEdits[field] !== undefined) integer(input.eventEdits[field], 0, 9999, field);
  if (input.concentration !== null) text(input.concentration, 200, 'концентрация', false);
  keys(input.profile, ['name', 'tagline', 'campaign'], 'профиль');
  text(input.profile.name, 80, 'имя персонажа', false);
  text(input.profile.tagline, 160, 'описание');
  text(input.profile.campaign, 120, 'кампания', false);
  const state=structuredClone(input);
  if(CoinWallet.extraChanged(undefined,coins))state.coins=coins;
  else delete state.coins;
  return state;
}
