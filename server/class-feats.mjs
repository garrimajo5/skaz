import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { reviewedFeatReferences } from './catalog.mjs';
import { AppError } from './state.mjs';

export const ASI_CHOICE = 'ability-score-improvement-or-feat';

const fail = (status, message) => { throw new AppError(status, message); };
const exact = (value, keys) => value && typeof value === 'object' && !Array.isArray(value) &&
  Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));

function manualName(value) {
  const name = typeof value === 'string' ? value.trim() : '';
  if (!name || name.length > 120 || /[\u0000-\u001f\u007f]/.test(value)) {
    fail(422, 'Введи название черты до 120 символов.');
  }
  return name;
}

function findReference(catalogId) {
  if (typeof catalogId === 'string') return reviewedFeatReferences().find(entry => entry.id === catalogId);
}

const referenceVersion = entry => createHash('sha256').update(JSON.stringify(entry)).digest('hex');

function hasCheckedEntry(reference, lookup) {
  if (!lookup) return false;
  try {
    return isDeepStrictEqual(lookup(reference.id), reference);
  } catch (error) {
    if (error.status !== 404) throw error;
    return false;
  }
}

// The ledger accepts only a reviewed stable identity or an explicit personal name.
// Conditions never determine whether either origin can be persisted.
export function validateFeatOrigin(origin) {
  if (typeof origin?.agreedWithGm !== 'boolean') fail(422, 'Неверная отметка согласования черты.');
  if (exact(origin, ['catalogId', 'agreedWithGm']) && findReference(origin.catalogId)) return origin;
  if (exact(origin, ['name', 'agreedWithGm']) && manualName(origin.name) === origin.name) return origin;
  fail(422, 'Неверный источник выбранной черты.');
}

export function featOriginFromChoice(choice, lookup) {
  if (!choice || typeof choice !== 'object' || Array.isArray(choice)) fail(422, 'Выбери черту.');
  const agreement = Object.hasOwn(choice, 'agreedWithGm') ? ['agreedWithGm'] : [];
  const agreedWithGm = choice.agreedWithGm ?? false;
  if (agreement.length && typeof choice.agreedWithGm !== 'boolean') fail(422, 'Неверная отметка согласования черты.');
  const versioned = Object.hasOwn(choice, 'referenceVersion');
  if (exact(choice, ['catalogId', ...agreement, ...(versioned ? ['referenceVersion'] : [])])) {
    const reference = findReference(choice.catalogId);
    if (!reference) fail(422, 'Черта отсутствует в проверенном справочнике 2014.');
    if (versioned && (typeof choice.referenceVersion !== 'string' || !/^[a-f0-9]{64}$/u.test(choice.referenceVersion))) {
      fail(422, 'Неверная версия проверенной черты.');
    }
    if (!hasCheckedEntry(reference, lookup) || (versioned && choice.referenceVersion !== referenceVersion(reference))) {
      fail(409, 'Проверенная карточка изменилась или недоступна. Обнови список либо введи название вручную.');
    }
    return { catalogId: reference.id, agreedWithGm };
  }
  if (exact(choice, ['name', ...agreement])) return { name: manualName(choice.name), agreedWithGm };
  fail(422, 'Укажи одну черту из справочника или введи её название.');
}

export function advancementFeats(ledger) {
  return (ledger?.events || []).filter(event => event.feat).map(({ level, feat }) => {
    const entry = findReference(feat.catalogId);
    return {
      classId: ledger.classId,
      classLevel: level,
      name: entry?.name.ru ?? feat.name,
      catalogId: entry?.id ?? null,
      agreedWithGm: feat.agreedWithGm,
    };
  });
}

const featId = name => 'legacy:2014:mechanic:feat-' + name;
const elementalAdeptId = featId('elemental-adept');
// Only warn where the sheet provides enough evidence. Other prerequisites stay in the card.
const abilityPrerequisites = new Map([
  [featId('grappler'), { abilities:['str'], label:'Сила', minimum:13 }],
  [featId('inspiring-leader'), { abilities:['cha'], label:'Харизма', minimum:13 }],
  [featId('defensive-duelist'), { abilities:['dex'], label:'Ловкость', minimum:13 }],
  [featId('skulker'), { abilities:['dex'], label:'Ловкость', minimum:13 }],
  [featId('ritual-caster'), { abilities:['int','wis'], label:'Интеллект или Мудрость', minimum:13 }],
]);

export function advancementFeatOptions(current, lookup) {
  const loggedIds = new Set(advancementFeats(current.advancement).map(feat => feat.catalogId));
  return reviewedFeatReferences().filter(reference => hasCheckedEntry(reference, lookup))
    .sort((left,right) => left.name.ru.localeCompare(right.name.ru,'ru')).map(entry => {
      // Only extract the authored condition for display. Adjacent benefits stay in the description.
      const requirement = entry.mechanic.effects[0]?.match(/^Требование: [^.]+\./u)?.[0];
      const warnings = [];
      const ability = abilityPrerequisites.get(entry.id);
      if (ability && ability.abilities.every(id => current.characterStats.abilities[id] < ability.minimum)) {
        warnings.push('Для этой черты обычно нужна характеристика '+ability.label+' '+ability.minimum+'. Значение персонажа ниже.');
      }
      if (loggedIds.has(entry.id)) {
        warnings.push(entry.id === elementalAdeptId
          ? 'Эту черту можно взять повторно для другого типа урона. Сверь уже выбранные типы с листом.'
          : 'Эта черта уже записана. Обычно её берут один раз. Проверь, согласовано ли взять её повторно.');
      }
      return { id: entry.id, name: entry.name, text: entry.text, source: entry.source, referenceVersion: referenceVersion(entry), warnings, ...(requirement ? { requirement } : {}) };
  });
}
