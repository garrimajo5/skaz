import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { reviewedFeatReferences } from './catalog.mjs';
import { AppError } from './state.mjs';
import ProfileRules from '../client/profile-rules.js';
import { mirroredLegacyFeatEvents } from './multiclass-legacy-evidence.mjs';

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
  if (exact(origin, ['catalogId', 'agreedWithGm', 'chargeCounterId']) && origin.catalogId===luckyFeatId &&
      typeof origin.chargeCounterId==='string' && /^feat-lucky-[a-f0-9]{32}$/u.test(origin.chargeCounterId)) return origin;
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

function featView(classId, classLevel, feat) {
  const entry=findReference(feat.catalogId);
  return {classId,classLevel,name:entry?.name.ru??feat.name,catalogId:entry?.id??null,agreedWithGm:feat.agreedWithGm,
    ...(feat.chargeCounterId?{chargeCounterId:feat.chargeCounterId}:{})};
}

export function advancementFeats(ledger,graph) {
  const legacy=(ledger?.events??[]).filter(event=>event.feat).map(({level,feat})=>featView(ledger.classId,level,feat));
  if(!graph?.feats.length)return legacy;

  const events=new Map(graph.events.map(event=>[event.key,event]));
  const classes=new Map(graph.classes.map(row=>[row.key,row.classId]));
  const recorded=graph.feats.map(({eventKey,origin})=>({event:events.get(eventKey),origin}))
    .sort((left,right)=>left.event.heroAfter-right.event.heroAfter)
    .map(({event,origin})=>featView(classes.get(event.classKey),event.classAfter,origin));
  // A linked single-class level is also present in the graph and should appear once in the sheet.
  const key=({classId,classLevel})=>classId+':'+classLevel;
  const represented=new Set(recorded.map(key));
  return [...legacy.filter(row=>!represented.has(key(row))),...recorded];
}

const featId = name => 'legacy:2014:mechanic:feat-' + name;
const elementalAdeptId = featId('elemental-adept');
const luckyFeatId = featId('lucky');
const featChargeRules = new Map([
  [luckyFeatId, [
    {resourceId:'luck-points', maximum:3, recovery:['long-rest']},
  ]],
  [featId('telepathic'), [
    {resourceId:'telepathic-detect-thoughts', spellId:'srd51:2014:spell:detect-thoughts', maximum:1, recovery:['long-rest']},
  ]],
  [featId('wood-elf-magic'), [
    {resourceId:'wood-elf-longstrider', spellId:'srd51:2014:spell:longstrider', maximum:1, recovery:['long-rest']},
    {resourceId:'wood-elf-pass-without-trace', spellId:'srd51:2014:spell:pass-without-trace', maximum:1, recovery:['long-rest']},
  ]],
  [featId('fade-away'), [
    {resourceId:'fade-away-invisibility', maximum:1, recovery:['short-rest','long-rest']},
  ]],
  [featId('second-chance'), [
    {resourceId:'second-chance-reroll', maximum:1, recovery:['short-rest','long-rest','initiative']},
  ]],
  [featId('gift-of-chromatic-dragon'), [
    {resourceId:'chromatic-dragon-infusion', maximum:1, recovery:['long-rest']},
    {resourceId:'chromatic-dragon-resistance', maximum:'proficiency-bonus', recovery:['long-rest']},
  ]],
]);
// Allocate only on the acquisition step. Neither an old feat nor a manual counter
// with the same label is evidence that its remaining points are known.
const luckyCounterId=eventId=>'feat-lucky-'+createHash('sha256').update(eventId).digest('hex').slice(0,32);
export function allocateFeatCounter(feat,recorded,counters,eventId) {
  if(feat?.catalogId!==luckyFeatId||recorded.some(row=>row.catalogId===luckyFeatId))return null;
  if(counters.length>=20)return {unavailable:'sheet-counter-limit'};
  const id=luckyCounterId(eventId);
  if(counters.some(row=>row.id===id))return {unavailable:'counter-id-conflict'};
  const names=new Set(counters.map(row=>row.name.toLocaleLowerCase('ru')));
  const baseName='Очки удачи';
  let name=baseName;
  for(let index=2;names.has(name.toLocaleLowerCase('ru'));index++)name=baseName+' · '+index;
  const {maximum}=featChargeRules.get(luckyFeatId)[0];
  return {feat:{...feat,chargeCounterId:id},counter:{id,name,current:maximum,max:maximum}};
}

export function featCounterRecovery(snapshot,rest) {
  const feat=snapshot.classFeats?.find(row=>row.catalogId===luckyFeatId&&row.chargeCounterId);
  const rule=featChargeRules.get(luckyFeatId)[0];
  if(!feat||!rule.recovery.includes(rest))return [];
  const counter=snapshot.characterSheet?.counters.find(row=>row.id===feat.chargeCounterId);
  // Use the recorded maximum, including a manual GM exception. Keep
  // an unknown maximum or above-limit balance as the player recorded it.
  if(counter?.current==null||counter.max==null||counter.current>=counter.max)return [];
  return [{counterId:counter.id,before:counter.current,after:counter.max}];
}

export function verifyFeatCounters(ledger,graph,sheet,status=422) {
  const nativeWithCounter=(graph?.feats??[]).filter(row=>row.origin.chargeCounterId);
  if(!nativeWithCounter.length&&!ledger?.events.some(row=>row.feat?.chargeCounterId))return;
  for(const {origin} of nativeWithCounter)validateFeatOrigin(origin);
  const mirrored=nativeWithCounter.length&&ledger?mirroredLegacyFeatEvents(graph,ledger):new Set();
  const linked=[
    ...(ledger?.events??[]).filter(row=>row.feat?.chargeCounterId)
      .map(row=>({eventId:row.mutationId,counterId:row.feat.chargeCounterId})),
    ...nativeWithCounter.filter(row=>!mirrored.has(row.eventKey))
      .map(row=>({eventId:row.eventKey,counterId:row.origin.chargeCounterId})),
  ];
  if(!linked.length)return;
  const otherIds=new Set([...(ledger?.resources??[]),...(graph?.slotBindings??[])].map(row=>row.counterId));
  if(linked.length!==1||linked.some(({counterId,eventId})=>
     counterId!==luckyCounterId(eventId)||otherIds.has(counterId)||!sheet?.counters.some(row=>row.id===counterId))){
    fail(status,'Счётчик черты должен принадлежать своему герою и одному источнику.');
  }
}

// Only warn where the sheet provides enough evidence. Other prerequisites stay in the card.
const abilityPrerequisites = new Map([
  [featId('grappler'), { abilities:['str'], label:'Сила', minimum:13 }],
  [featId('inspiring-leader'), { abilities:['cha'], label:'Харизма', minimum:13 }],
  [featId('defensive-duelist'), { abilities:['dex'], label:'Ловкость', minimum:13 }],
  [featId('skulker'), { abilities:['dex'], label:'Ловкость', minimum:13 }],
  [featId('ritual-caster'), { abilities:['int','wis'], label:'Интеллект или Мудрость', minimum:13 }],
]);

export function isFeatAbilityBelowPrerequisite(catalogId,abilities) {
  const prerequisite=abilityPrerequisites.get(catalogId);
  return !!prerequisite&&prerequisite.abilities.every(id=>
    Number.isSafeInteger(abilities?.[id])&&abilities[id]<prerequisite.minimum);
}

function projectFeatOptions(current, lookup, characterLevelAfter) {
  const loggedIds = new Set((current.classFeats??advancementFeats(current.advancement)).map(feat => feat.catalogId));
  return reviewedFeatReferences().filter(reference => hasCheckedEntry(reference, lookup))
    .sort((left,right) => left.name.ru.localeCompare(right.name.ru,'ru')).map(entry => {
      // Only extract the authored condition for display. Adjacent benefits stay in the description.
      const requirement = entry.mechanic.effects[0]?.match(/^Требование: [^.]+\./u)?.[0];
      const warnings = [];
      const ability = abilityPrerequisites.get(entry.id);
      if (isFeatAbilityBelowPrerequisite(entry.id,current.characterStats?.abilities)) {
        warnings.push({code:'feat-ability-prerequisite',abilities:ability.abilities,minimum:ability.minimum});
      }
      if(current.advancementFeatCounterWritesEnabled&&entry.id===luckyFeatId&&!loggedIds.has(entry.id)&&current.characterSheet?.counters?.length>=20) {
        warnings.push({code:'feat-counter-sheet-limit'});
      }
      if (loggedIds.has(entry.id)) {
        warnings.push({code:entry.id===elementalAdeptId?'feat-repeat-damage-type':'feat-already-recorded'});
      }
      const chargeRules = featChargeRules.get(entry.id)?.map(({resourceId,spellId,maximum,recovery})=>({
        resourceId,
        ...(spellId?{spellId}:{}),
        maximum:maximum==='proficiency-bonus'?ProfileRules.proficiency(characterLevelAfter):maximum,
        ...(maximum==='proficiency-bonus'?{maximumBasis:maximum}:{}),
        recovery:[...recovery],
      }));
      return { id: entry.id, name: entry.name, text: entry.text, source: entry.source,
        referenceVersion: referenceVersion(entry), warnings, ...(requirement ? { requirement } : {}),
        ...(chargeRules ? { chargeRules } : {}) };
  });
}

function formatFeatWarning(id,{code,minimum}) {
  if(code==='feat-ability-prerequisite'){
    const {label}=abilityPrerequisites.get(id);
    return 'Для этой черты обычно нужна характеристика '+label+' '+minimum+'. Значение персонажа ниже.';
  }
  if(code==='feat-counter-sheet-limit')return 'В листе уже 20 счётчиков. Очки удачи можно учитывать вручную.';
  return code==='feat-repeat-damage-type'
    ? 'Эту черту можно взять повторно для другого типа урона. Сверь уже выбранные типы с листом.'
    : 'Эта черта уже записана. Обычно её берут один раз. Проверь, согласовано ли взять её повторно.';
}

export function advancementFeatOptions(current,lookup,characterLevelAfter) {
  return projectFeatOptions(current,lookup,characterLevelAfter).map(({warnings,...entry})=>
    ({...entry,warnings:warnings.map(warning=>formatFeatWarning(entry.id,warning))}));
}

export function multiclassFeatOptions(current,lookup,characterLevelAfter) {
  return projectFeatOptions(current,lookup,characterLevelAfter).map(({id,name,requirement,warnings,chargeRules})=>
    ({id,name,warnings,...(requirement?{requirement}:{}),...(chargeRules?{chargeRules}:{})}));
}
