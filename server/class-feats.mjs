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
  if (validCounterOrigin(origin)) return origin;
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
    ...featCounterBinding(feat)};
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
const fadeAwayFeatId = featId('fade-away');
const woodElfMagicFeatId = featId('wood-elf-magic');
const telepathicFeatId = featId('telepathic');
const featChargeRules = new Map([
  [luckyFeatId, [
    {resourceId:'luck-points', maximum:3, recovery:['long-rest']},
  ]],
  [telepathicFeatId, [
    {resourceId:'telepathic-detect-thoughts', spellId:'srd51:2014:spell:detect-thoughts', maximum:1, recovery:['long-rest']},
  ]],
  [woodElfMagicFeatId, [
    {resourceId:'wood-elf-longstrider', spellId:'srd51:2014:spell:longstrider', maximum:1, recovery:['long-rest']},
    {resourceId:'wood-elf-pass-without-trace', spellId:'srd51:2014:spell:pass-without-trace', maximum:1, recovery:['long-rest']},
  ]],
  [fadeAwayFeatId, [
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
const managedFeatCounters = new Map([
  [luckyFeatId, {counters:{
    'luck-points':{prefix:'feat-lucky-',name:'Очки удачи'},
  }}],
  [fadeAwayFeatId, {writeFlag:'advancementFadeAwayCounterWritesEnabled',counters:{
    'fade-away-invisibility':{prefix:'feat-fade-away-',name:'Исчезновение'},
  }}],
  [telepathicFeatId, {writeFlag:'advancementTelepathicCounterWritesEnabled',counters:{
    'telepathic-detect-thoughts':{prefix:'feat-telepathic-detect-thoughts-',name:'Обнаружение мыслей · без ячейки'},
  }}],
  [woodElfMagicFeatId, {writeFlag:'advancementWoodElfCountersWriteEnabled',counters:{
    'wood-elf-longstrider':{prefix:'feat-wood-elf-longstrider-',name:'Скороход · без ячейки'},
    'wood-elf-pass-without-trace':{prefix:'feat-wood-elf-pass-without-trace-',name:'Бесследное передвижение · без ячейки'},
  }}],
]);

export function featCounterBinding(feat) {
  if(feat?.chargeCounterId)return {chargeCounterId:feat.chargeCounterId};
  if(feat?.chargeCounters)return {
    chargeCounters:Object.fromEntries(resourceBindings(feat).map(({rule,counterId})=>[rule.resourceId,counterId])),
  };
  return {};
}

export const hasFeatCounterBinding=feat=>Boolean(feat?.chargeCounterId||feat?.chargeCounters);

function resourceBindings(feat) {
  if(!hasFeatCounterBinding(feat))return [];
  const definition=managedFeatCounters.get(feat.catalogId);
  if(!definition)return [];
  return featChargeRules.get(feat.catalogId).map(rule=>({
    rule,
    ...definition.counters[rule.resourceId],
    counterId:feat.chargeCounterId??feat.chargeCounters[rule.resourceId],
  }));
}

export function featOwnsCounter(feat,counterId) {
  return resourceBindings(feat).some(row=>row.counterId===counterId);
}

function validCounterOrigin(origin) {
  const definition=managedFeatCounters.get(origin.catalogId);
  if(!definition)return false;
  const keys=Object.keys(definition.counters);
  const expected=['catalogId','agreedWithGm',keys.length===1?'chargeCounterId':'chargeCounters'];
  if(!exact(origin,expected)||keys.length>1&&!exact(origin.chargeCounters,keys))return false;
  const bindings=resourceBindings(origin);
  return bindings.length===keys.length&&bindings.every(({counterId,prefix})=>typeof counterId==='string'&&
    counterId.startsWith(prefix)&&/^[a-f0-9]{32}$/u.test(counterId.slice(prefix.length)));
}

const eventHash=id=>createHash('sha256').update(id).digest('hex').slice(0,32);

export function featCounterWriteEnabled(snapshot,catalogId) {
  const definition=managedFeatCounters.get(catalogId);
  return !!definition&&snapshot.advancementFeatCounterWritesEnabled===true&&
    (!definition.writeFlag||snapshot[definition.writeFlag]===true);
}

const counterCapacity=20;

// Allocate all independently limited uses on the acquisition step. An older
// record or a namesake does not establish any of their remaining balances.
export function allocateFeatCounters(snapshot,feat,counters,eventId) {
  const catalogId=feat?.catalogId;
  if(!featCounterWriteEnabled(snapshot,catalogId)||
     (snapshot.classFeats??advancementFeats(snapshot.advancement)).some(row=>row.catalogId===catalogId))return null;
  const definition=managedFeatCounters.get(catalogId);
  const rules=featChargeRules.get(catalogId);
  if(counters.length+rules.length>counterCapacity)return {unavailable:'sheet-counter-limit'};
  const hash=eventHash(eventId);
  const names=new Set(counters.map(row=>row.name.toLocaleLowerCase('ru')));
  const ids=new Set(counters.map(row=>row.id));
  const bindings={};
  const additions=[];
  for(const {resourceId,maximum} of rules){
    const {prefix,name:baseName}=definition.counters[resourceId];
    const id=prefix+hash;
    if(ids.has(id))return {unavailable:'counter-id-conflict'};
    let name=baseName;
    for(let index=2;names.has(name.toLocaleLowerCase('ru'));index++)name=baseName+' · '+index;
    names.add(name.toLocaleLowerCase('ru'));
    bindings[resourceId]=id;
    additions.push({id,name,current:maximum,max:maximum});
  }
  const provenance=rules.length===1?{chargeCounterId:additions[0].id}:{chargeCounters:bindings};
  return {feat:{...feat,...provenance},counters:additions};
}

export function hasFeatCounterRest(classFeats,rest) {
  return classFeats.some(feat=>resourceBindings(feat).some(({rule})=>rule.recovery.includes(rest)));
}

export function featCounterRecovery(snapshot,rest) {
  const counters=new Map(snapshot.characterSheet?.counters.map(row=>[row.id,row]));
  return (snapshot.classFeats??[]).flatMap(feat=>resourceBindings(feat).flatMap(({rule,counterId})=>{
    if(!rule.recovery.includes(rest))return [];
    const counter=counters.get(counterId);
    // Preserve the player's maximum, and skip unknown or above-limit balances.
    if(counter?.current==null||counter.max==null||counter.current>=counter.max)return [];
    return [{counterId:counter.id,before:counter.current,after:counter.max}];
  }));
}

export function boundFeatOrigins(ledger,graph) {
  const nativeWithCounter=(graph?.feats??[]).filter(row=>hasFeatCounterBinding(row.origin));
  const mirrored=nativeWithCounter.length&&ledger?mirroredLegacyFeatEvents(graph,ledger):new Set();
  return [
    ...(ledger?.events??[]).filter(row=>hasFeatCounterBinding(row.feat))
      .map(row=>({eventId:row.mutationId,feat:row.feat})),
    ...nativeWithCounter.filter(row=>!mirrored.has(row.eventKey))
      .map(row=>({eventId:row.eventKey,feat:row.origin})),
  ];
}

export function verifyFeatCounters(ledger,graph,sheet,status=422) {
  const linked=boundFeatOrigins(ledger,graph);
  if(!linked.length)return;
  const ownedIds=new Set([...(ledger?.resources??[]),...(graph?.slotBindings??[])].map(row=>row.counterId));
  const sheetIds=new Set(sheet?.counters.map(row=>row.id));
  const sourceIds=new Set();
  const conflicting=()=>fail(status,'Счётчик черты должен принадлежать своему герою и одному источнику.');
  for(const {eventId,feat} of linked){
    const origin=validateFeatOrigin(feat);
    const {catalogId}=origin;
    if(sourceIds.has(catalogId))conflicting();
    sourceIds.add(catalogId);
    const hash=eventHash(eventId);
    for(const {counterId,prefix} of resourceBindings(origin)){
      if(counterId!==prefix+hash||ownedIds.has(counterId)||!sheetIds.has(counterId))conflicting();
      ownedIds.add(counterId);
    }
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
      if(featCounterWriteEnabled(current,entry.id)&&!loggedIds.has(entry.id)&&(current.characterSheet?.counters?.length??0)+featChargeRules.get(entry.id).length>counterCapacity) {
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
  if(code==='feat-counter-sheet-limit')return 'Лимит листа — 20 счётчиков. Остатки можно учитывать вручную.';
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
