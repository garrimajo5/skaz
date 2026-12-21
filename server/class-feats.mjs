import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { reviewedFeatReferences } from './catalog.mjs';
import {cartomancerFeatId,verifyCartomancer} from './cartomancer.mjs';
import {verifyFeatSpellOwners} from './feat-spell-choices.mjs';
import {describeHighSorceryAdeptWarning,highSorceryAdeptWarnings,highSorceryFeatId,isHighSorceryCounter,verifyHighSorcery} from './high-sorcery.mjs';
import {runeShaperId,verifyRuneShaper} from './rune-shaper.mjs';
import { AppError } from './state.mjs';
import ProfileRules from '../client/profile-rules.js';
import { resizeManagedResource } from './class-progression.mjs';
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
const secondChanceFeatId = featId('second-chance');
const fadeAwayFeatId = featId('fade-away');
const woodElfMagicFeatId = featId('wood-elf-magic');
const drowHighMagicFeatId = featId('drow-high-magic');
const svirfneblinMagicFeatId = featId('svirfneblin-magic');
const feyTeleportationFeatId = featId('fey-teleportation');
const telepathicFeatId = featId('telepathic');
const chromaticDragonFeatId = featId('gift-of-chromatic-dragon');
const gemDragonFeatId = featId('gift-of-gem-dragon');
const metallicDragonFeatId = featId('gift-of-metallic-dragon');
const agentOfOrderId = featId('agent-of-order');
const balefulScionId = featId('baleful-scion');
const righteousHeritorId = featId('righteous-heritor');
const squireOfSolamniaId = featId('squire-of-solamnia');
const knightOfTheCrownId = featId('knight-of-the-crown');
const knightOfTheRoseId = featId('knight-of-the-rose');
const knightOfTheSwordId = featId('knight-of-the-sword');
const outlandsEnvoyId = featId('outlands-envoy');
const planarWandererId = featId('planar-wanderer');
const bigbyFeatCounters = [
  [featId('strike-of-the-giants'),'giant-strike','Удар великанов · при попадании'],
  [featId('guile-of-the-cloud-giant'),'giant-cloud-escape','Облачный побег'],
  [featId('ember-of-the-fire-giant'),'giant-searing-ignition','Пылающее воспламенение'],
  [featId('fury-of-the-frost-giant'),'giant-frigid-retaliation','Холодное возмездие'],
  [featId('keenness-of-the-stone-giant'),'giant-stone-throw','Бросок камня'],
  [featId('soul-of-the-storm-giant'),'giant-maelstrom-aura','Аура водоворота'],
];
const proficiencyBasis = 'proficiency-bonus';
const dragonlanceMagicCounters = [
  [featId('divinely-favored'),[
    {resourceId:'divinely-favored-augury',name:'Гадание · Любимец богов',maximum:1,spellId:'srd51:2014:spell:augury'},
    {resourceId:'divinely-favored-selected-spell',name:'Выбранное заклинание I круга · Любимец богов',maximum:1},
  ]],
  [featId('adept-of-the-black-robes'),[
    {resourceId:'black-robes-selected-spell',name:'Выбранное заклинание II круга · Чёрные одежды',maximum:1},
  ]],
  [featId('adept-of-the-red-robes'),[
    {resourceId:'red-robes-selected-spell',name:'Выбранное заклинание II круга · Красные одежды',maximum:1},
    {resourceId:'red-robes-magical-balance',name:'Магический баланс',maximum:proficiencyBasis},
  ]],
  [featId('adept-of-the-white-robes'),[
    {resourceId:'white-robes-selected-spell',name:'Выбранное заклинание II круга · Белые одежды',maximum:1},
  ]],
];
const spellFeatCounters = [
  [featId('magic-initiate'),[
    {resourceId:'magic-initiate-selected-spell',name:'Выбранное заклинание I круга · Посвящённый в магию',maximum:1},
  ]],
  [featId('artificer-initiate'),[
    {resourceId:'artificer-initiate-selected-spell',name:'Выбранное заклинание I круга · Посвящённый в изобретательство',maximum:1},
  ]],
  [featId('strixhaven-initiate'),[
    {resourceId:'strixhaven-initiate-selected-spell',name:'Выбранное заклинание I круга · Стриксхейвен',maximum:1},
  ]],
  [featId('aberrant-dragonmark'),[
    {resourceId:'aberrant-dragonmark-selected-spell',name:'Выбранное заклинание I круга · Искажённая метка',maximum:1,
      recovery:['short-rest','long-rest']},
  ]],
  [featId('fey-touched'),[
    {resourceId:'fey-touched-misty-step',name:'Туманный шаг · Затронутый феями',maximum:1,spellId:'srd51:2014:spell:misty-step'},
    {resourceId:'fey-touched-selected-spell',name:'Выбранное заклинание I круга · Затронутый феями',maximum:1},
  ]],
  [featId('shadow-touched'),[
    {resourceId:'shadow-touched-invisibility',name:'Невидимость · Затронутый тенью',maximum:1,spellId:'srd51:2014:spell:invisibility'},
    {resourceId:'shadow-touched-selected-spell',name:'Выбранное заклинание I круга · Затронутый тенью',maximum:1},
  ]],
];
const abilityFeatCounters = [
  [featId('martial-adept'),[
    {resourceId:'martial-adept-superiority-die',name:'Кость превосходства к6 · Воинский адепт',maximum:1,
      recovery:['short-rest','long-rest']},
  ]],
  [featId('metamagic-adept'),[
    {resourceId:'metamagic-adept-points',name:'Единицы чародейства · только Метамагия',maximum:2},
  ]],
  [featId('orcish-fury'),[
    {resourceId:'orcish-fury-hit',name:'Орочье буйство · при попадании',maximum:1,
      recovery:['short-rest','long-rest']},
  ]],
  [featId('strixhaven-mascot'),[
    {resourceId:'strixhaven-mascot-swap',name:'Обмен местами с талисманом · без ячейки',maximum:1},
  ]],
];
const runeShaperCounters = [[runeShaperId,[
  {resourceId:'rune-shaper-comprehend-languages',name:'Понимание языков · Ваятель рун',
    maximum:1,spellId:'srd51:2014:spell:comprehend-languages'},
]]];
const featCounterDefinitions = [
  ['advancementRuneShaperCounterWritesEnabled',runeShaperCounters],
  ['advancementDragonlanceMagicCounterWritesEnabled',dragonlanceMagicCounters],
  ['advancementSpellFeatCounterWritesEnabled',spellFeatCounters],
  ['advancementAbilityFeatCounterWritesEnabled',abilityFeatCounters],
].flatMap(([writeFlag,feats])=>feats.map(([catalogId,counters])=>({catalogId,counters,writeFlag})));
const featMaximum = (maximum,level) => maximum===proficiencyBasis ? ProfileRules.proficiency(level) : maximum;
const featChargeRules = new Map([
  ...featCounterDefinitions.map(({catalogId,counters})=>[
    catalogId,counters.map(({resourceId,maximum,spellId,recovery=['long-rest']})=>({resourceId,maximum,spellId,recovery})),
  ]),
  [outlandsEnvoyId,[
    {resourceId:'outlands-envoy-misty-step',spellId:'srd51:2014:spell:misty-step',maximum:1,recovery:['long-rest']},
    {resourceId:'outlands-envoy-tongues',spellId:'srd51:2014:spell:tongues',maximum:1,recovery:['long-rest']},
  ]],
  [planarWandererId,[
    {resourceId:'planar-portal-sense',maximum:1,recovery:['long-rest']},
  ]],
  ...bigbyFeatCounters.map(([catalogId,resourceId])=>[
    catalogId,[{resourceId,maximum:proficiencyBasis,recovery:['long-rest']}],
  ]),
  [squireOfSolamniaId, [
    {resourceId:'solamnia-precise-strike', maximum:proficiencyBasis, recovery:['long-rest']},
  ]],
  [knightOfTheCrownId, [
    {resourceId:'solamnia-commanding-rally', maximum:proficiencyBasis, recovery:['long-rest']},
  ]],
  [knightOfTheRoseId, [
    {resourceId:'solamnia-bolstering-rally', maximum:proficiencyBasis, recovery:['long-rest']},
  ]],
  [knightOfTheSwordId, [
    {resourceId:'solamnia-demoralizing-strike', maximum:proficiencyBasis, recovery:['long-rest']},
  ]],
  [agentOfOrderId, [
    {resourceId:'stasis-strike', maximum:proficiencyBasis, recovery:['long-rest']},
  ]],
  [balefulScionId, [
    {resourceId:'grasp-of-avarice', maximum:proficiencyBasis, recovery:['long-rest']},
  ]],
  [righteousHeritorId, [
    {resourceId:'soothe-pain', maximum:proficiencyBasis, recovery:['long-rest']},
  ]],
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
  [secondChanceFeatId, [
    {resourceId:'second-chance-reroll', maximum:1, recovery:['short-rest','long-rest','initiative']},
  ]],
  [chromaticDragonFeatId, [
    {resourceId:'chromatic-dragon-infusion', maximum:1, recovery:['long-rest']},
    {resourceId:'chromatic-dragon-resistance', maximum:proficiencyBasis, recovery:['long-rest']},
  ]],
  [gemDragonFeatId, [
    {resourceId:'gem-dragon-retaliation', maximum:proficiencyBasis, recovery:['long-rest']},
  ]],
  [metallicDragonFeatId, [
    {resourceId:'metallic-dragon-healing', spellId:'srd51:2014:spell:cure-wounds', maximum:1, recovery:['long-rest']},
    {resourceId:'metallic-dragon-wings', maximum:proficiencyBasis, recovery:['long-rest']},
  ]],
  [drowHighMagicFeatId, [
    {resourceId:'drow-levitate', spellId:'srd51:2014:spell:levitate', maximum:1, recovery:['long-rest']},
    {resourceId:'drow-dispel-magic', spellId:'srd51:2014:spell:dispel-magic', maximum:1, recovery:['long-rest']},
  ]],
  [svirfneblinMagicFeatId, [
    {resourceId:'svirfneblin-blindness-deafness', spellId:'srd51:2014:spell:blindness-deafness', maximum:1, recovery:['long-rest']},
    {resourceId:'svirfneblin-blur', spellId:'srd51:2014:spell:blur', maximum:1, recovery:['long-rest']},
    {resourceId:'svirfneblin-disguise-self', spellId:'srd51:2014:spell:disguise-self', maximum:1, recovery:['long-rest']},
  ]],
  [feyTeleportationFeatId, [
    {resourceId:'fey-teleportation-misty-step', spellId:'srd51:2014:spell:misty-step', maximum:1, recovery:['short-rest','long-rest']},
  ]],
]);
const managedFeatCounters = new Map([
  ...featCounterDefinitions.map(({catalogId,counters,writeFlag})=>[
    catalogId,{writeFlag,counters:Object.fromEntries(counters.map(({resourceId,name})=>[resourceId,{prefix:'feat-'+resourceId+'-',name}]))},
  ]),
  [outlandsEnvoyId,{writeFlag:'advancementPlanarUtilityCounterWritesEnabled',counters:{
    'outlands-envoy-misty-step':{prefix:'feat-outlands-envoy-misty-step-',name:'Туманный шаг · Посол Внешних земель'},
    'outlands-envoy-tongues':{prefix:'feat-outlands-envoy-tongues-',name:'Языки · Посол Внешних земель'},
  }}],
  [planarWandererId,{writeFlag:'advancementPlanarUtilityCounterWritesEnabled',counters:{
    'planar-portal-sense':{prefix:'feat-planar-portal-sense-',name:'Чувство порталов · при обнаружении'},
  }}],
  ...bigbyFeatCounters.map(([catalogId,resourceId,name])=>[
    catalogId,{writeFlag:'advancementBigbyCounterWritesEnabled',counters:{
      [resourceId]:{prefix:'feat-'+resourceId+'-',name},
    }},
  ]),
  [squireOfSolamniaId, {writeFlag:'advancementSolamniaCounterWritesEnabled',counters:{
    'solamnia-precise-strike':{prefix:'feat-solamnia-precise-strike-',name:'Точный удар · при попадании'},
  }}],
  [knightOfTheCrownId, {writeFlag:'advancementSolamniaCounterWritesEnabled',counters:{
    'solamnia-commanding-rally':{prefix:'feat-solamnia-commanding-rally-',name:'Командный клич'},
  }}],
  [knightOfTheRoseId, {writeFlag:'advancementSolamniaCounterWritesEnabled',counters:{
    'solamnia-bolstering-rally':{prefix:'feat-solamnia-bolstering-rally-',name:'Поддерживающий клич'},
  }}],
  [knightOfTheSwordId, {writeFlag:'advancementSolamniaCounterWritesEnabled',counters:{
    'solamnia-demoralizing-strike':{prefix:'feat-solamnia-demoralizing-strike-',name:'Деморализующий удар'},
  }}],
  [agentOfOrderId, {writeFlag:'advancementPlanarFeatCounterWritesEnabled',counters:{
    'stasis-strike':{prefix:'feat-stasis-strike-',name:'Стазисный удар'},
  }}],
  [balefulScionId, {writeFlag:'advancementPlanarFeatCounterWritesEnabled',counters:{
    'grasp-of-avarice':{prefix:'feat-grasp-of-avarice-',name:'Хватка Алчности'},
  }}],
  [righteousHeritorId, {writeFlag:'advancementPlanarFeatCounterWritesEnabled',counters:{
    'soothe-pain':{prefix:'feat-soothe-pain-',name:'Успокоить боль'},
  }}],
  [drowHighMagicFeatId, {writeFlag:'advancementAncestryMagicCounterWritesEnabled',counters:{
    'drow-levitate':{prefix:'feat-drow-levitate-',name:'Левитация · без ячейки'},
    'drow-dispel-magic':{prefix:'feat-drow-dispel-magic-',name:'Рассеивание магии · без ячейки'},
  }}],
  [svirfneblinMagicFeatId, {writeFlag:'advancementAncestryMagicCounterWritesEnabled',counters:{
    'svirfneblin-blindness-deafness':{prefix:'feat-svirfneblin-blindness-deafness-',name:'Слепота/Глухота · без ячейки'},
    'svirfneblin-blur':{prefix:'feat-svirfneblin-blur-',name:'Размытый образ · без ячейки'},
    'svirfneblin-disguise-self':{prefix:'feat-svirfneblin-disguise-self-',name:'Маскировка · без ячейки'},
  }}],
  [feyTeleportationFeatId, {writeFlag:'advancementAncestryMagicCounterWritesEnabled',counters:{
    'fey-teleportation-misty-step':{prefix:'feat-fey-teleportation-misty-step-',name:'Туманный шаг · без ячейки'},
  }}],
  [gemDragonFeatId, {writeFlag:'advancementDragonGiftCounterWritesEnabled',counters:{
    'gem-dragon-retaliation':{prefix:'feat-gem-dragon-retaliation-',name:'Телекинетическое возмездие'},
  }}],
  [metallicDragonFeatId, {writeFlag:'advancementDragonGiftCounterWritesEnabled',counters:{
    'metallic-dragon-healing':{prefix:'feat-metallic-dragon-healing-',name:'Лечение ран · без ячейки'},
    'metallic-dragon-wings':{prefix:'feat-metallic-dragon-wings-',name:'Защитные крылья'},
  }}],
  [secondChanceFeatId, {writeFlag:'advancementSecondChanceCounterWritesEnabled',counters:{
    'second-chance-reroll':{prefix:'feat-second-chance-',name:'Второй шанс'},
  }}],
  [chromaticDragonFeatId, {writeFlag:'advancementChromaticDragonCounterWritesEnabled',counters:{
    'chromatic-dragon-infusion':{prefix:'feat-chromatic-dragon-infusion-',name:'Цветная инфузия'},
    'chromatic-dragon-resistance':{prefix:'feat-chromatic-dragon-resistance-',name:'Мгновенное сопротивление'},
  }}],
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
export function allocateFeatCounters(snapshot,feat,counters,eventId,characterLevelAfter) {
  const catalogId=feat?.catalogId;
  if(!featCounterWriteEnabled(snapshot,catalogId)||
     (snapshot.classFeats??advancementFeats(snapshot.advancement)).some(row=>row.catalogId===catalogId))return null;
  const definition=managedFeatCounters.get(catalogId);
  const grants=featChargeRules.get(catalogId).map(({resourceId,maximum})=>({
    resourceId,max:featMaximum(maximum,characterLevelAfter),
  }));
  if(grants.some(({max})=>max===null))return {unavailable:'unknown-maximum'};
  if(counters.length+grants.length>counterCapacity)return {unavailable:'sheet-counter-limit'};
  const hash=eventHash(eventId);
  const names=new Set(counters.map(row=>row.name.toLocaleLowerCase('ru')));
  const ids=new Set(counters.map(row=>row.id));
  const bindings={};
  const additions=[];
  for(const {resourceId,max} of grants){
    const {prefix,name:baseName}=definition.counters[resourceId];
    const id=prefix+hash;
    if(ids.has(id))return {unavailable:'counter-id-conflict'};
    let name=baseName;
    for(let index=2;names.has(name.toLocaleLowerCase('ru'));index++)name=baseName+' · '+index;
    names.add(name.toLocaleLowerCase('ru'));
    bindings[resourceId]=id;
    additions.push({id,name,current:max,max});
  }
  const provenance=grants.length===1?{chargeCounterId:additions[0].id}:{chargeCounters:bindings};
  return {feat:{...feat,...provenance},counters:additions};
}

// Project the rule separately from the player's editable maximum.
export function featCounterMaxima(classFeats,level) {
  return classFeats.flatMap(feat=>resourceBindings(feat)
    .map(({counterId,rule})=>({counterId,maximum:featMaximum(rule.maximum,level)})));
}

export function proficiencyCounterIds(classFeats=[]) {
  return new Set(classFeats.flatMap(feat=>resourceBindings(feat)
    .filter(({rule})=>rule.maximum===proficiencyBasis).map(({counterId})=>counterId)));
}

export function resizeFeatCounters(counters,classFeats,levelBefore,levelAfter) {
  const before=featMaximum(proficiencyBasis,levelBefore),after=featMaximum(proficiencyBasis,levelAfter);
  if(before===after||before===null||after===null)return counters;
  const ids=proficiencyCounterIds(classFeats);
  if(!ids.size)return counters;
  return counters.map(counter=>{
    if(!ids.has(counter.id)||counter.maximumOverridden||counter.max!==before)return counter;
    return counter.current>before?{...counter,max:after}:resizeManagedResource(counter,after);
  });
}

export function recordFeatCounterMaximumOverrides(current,sheet) {
  if(!sheet)return sheet;
  const ids=proficiencyCounterIds(current.classFeats);
  if(!ids.size)return sheet;
  const previous=new Map(current.characterSheet.counters.map(counter=>[counter.id,counter]));
  const counters=sheet.counters.map(counter=>{
    const before=previous.get(counter.id);
    if(!ids.has(counter.id)||!before||(!before.maximumOverridden&&before.max===counter.max))return counter;
    return {...counter,maximumOverridden:true};
  });
  return {...sheet,counters};
}

export function featCounterRecoveryById(classFeats) {
  return new Map(classFeats.flatMap(feat=>resourceBindings(feat)
    .map(({rule,counterId})=>[counterId,rule.recovery])));
}

export function featRecoveryCounterIds(classFeats,rest) {
  return [...featCounterRecoveryById(classFeats)]
    .filter(([,events])=>events.includes(rest)).map(([counterId])=>counterId);
}

export function hasFeatCounterRest(classFeats,rest) {
  return featRecoveryCounterIds(classFeats,rest).length>0;
}

export function featCounterRecovery(snapshot,rest) {
  const counters=new Map(snapshot.characterSheet?.counters.map(row=>[row.id,row]));
  const ids=featRecoveryCounterIds(snapshot.classFeats??[],rest);
  const breath=ProfileRules.dragonbornBreathCounter(snapshot.characterSheet);
  if(breath&&ProfileRules.dragonbornBreathRule.recovery.includes(rest))ids.push(breath.id);
  if(rest==='long-rest')ids.push(...(snapshot.characterSheet?.counters.filter(isHighSorceryCounter).map(row=>row.id)??[]));
  return ids.flatMap(counterId=>{
    const counter=counters.get(counterId);
    // Preserve the player's maximum, and skip unknown or above-limit balances.
    if(!ProfileRules.counterNeedsRecovery(counter))return [];
    return [{counterId,before:counter.current,after:counter.max}];
  });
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

export function featSourceEvent(ledger,graph,catalogId) {
  const legacy=ledger?.events.find(row=>row.feat?.catalogId===catalogId);
  if(legacy)return legacy.mutationId;
  return graph?.feats.find(row=>row.origin.catalogId===catalogId)?.eventKey??null;
}

export function verifyFeatCounters(ledger,graph,sheet,status=422,{legacyOnly=false}={}) {
  const linked=boundFeatOrigins(ledger,graph);
  if(!legacyOnly && ProfileRules.limitAgreements(sheet).length){
    const keys=new Set(linked.flatMap(({feat})=>resourceBindings(feat).map(({counterId})=>'feat-limit:'+counterId)));
    if(ProfileRules.limitAgreements(sheet).some(row=>!keys.has(row.key)))
      fail(status,'Согласование лимита требует счётчика приобретённой черты.');
  }
  const manualMaxima=new Set(legacyOnly?[]:sheet?.counters.filter(row=>row.maximumOverridden).map(row=>row.id));
  const ownedIds=new Set([...(ledger?.resources??[]),...(graph?.slotBindings??[])].map(row=>row.counterId));
  const sheetIds=new Set(sheet?.counters.map(row=>row.id));
  const sourceIds=new Set();
  const conflicting=()=>fail(status,'Счётчик способности должен принадлежать своему герою и одному источнику.');
  const breathCounterId=sheet?.dragonbornBreath?.counterId;
  if(breathCounterId){
    if(ownedIds.has(breathCounterId))conflicting();
    ownedIds.add(breathCounterId);
  }
  for(const {eventId,feat} of linked){
    const origin=validateFeatOrigin(feat);
    const {catalogId}=origin;
    if(sourceIds.has(catalogId))conflicting();
    sourceIds.add(catalogId);
    const hash=eventHash(eventId);
    for(const {counterId,prefix,rule} of resourceBindings(origin)){
      if(counterId!==prefix+hash||ownedIds.has(counterId)||!sheetIds.has(counterId))conflicting();
      ownedIds.add(counterId);
      if(rule.maximum===proficiencyBasis)manualMaxima.delete(counterId);
    }
  }
  if(!legacyOnly){
    verifyRuneShaper(sheet,featSourceEvent(ledger,graph,runeShaperId),ownedIds,status);
    verifyHighSorcery(sheet,featSourceEvent(ledger,graph,highSorceryFeatId),ownedIds,status);
    verifyCartomancer(sheet,featSourceEvent(ledger,graph,cartomancerFeatId),status);
    verifyFeatSpellOwners(sheet,id=>Boolean(featSourceEvent(ledger,graph,id)),status);
  }
  if(manualMaxima.size)fail(status,'Ручной максимум должен принадлежать счётчику черты с расчётом по мастерству.');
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

export function runeKnowledgeMaximum(level) {
  const proficiency=ProfileRules.proficiency(level);
  return proficiency===null?null:Math.floor(proficiency/2);
}

function projectFeatOptions(current, lookup, characterLevelAfter) {
  const loggedIds = new Set((current.classFeats??advancementFeats(current.advancement)).map(feat => feat.catalogId));
  return reviewedFeatReferences().filter(reference => hasCheckedEntry(reference, lookup))
    .sort((left,right) => left.name.ru.localeCompare(right.name.ru,'ru')).map(entry => {
      // Only extract the authored condition for display. Adjacent benefits stay in the description.
      const requirement = entry.mechanic.effects[0]?.match(/^Требование: [^.]+\./u)?.[0];
      const warnings=highSorceryAdeptWarnings(entry.id,{characterLevelAfter,
        initiateRecorded:loggedIds.has(highSorceryFeatId),moon:current.characterSheet?.highSorcery?.moon});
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
        maximum:featMaximum(maximum,characterLevelAfter),
        ...(maximum===proficiencyBasis?{maximumBasis:maximum}:{}),
        recovery:[...recovery],
      }));
      if(featCounterWriteEnabled(current,entry.id)&&!loggedIds.has(entry.id)&&chargeRules?.some(({maximum})=>maximum===null)) {
        warnings.push({code:'feat-counter-unknown-maximum'});
      }
      return { id: entry.id, name: entry.name, text: entry.text, source: entry.source,
        referenceVersion: referenceVersion(entry), warnings, ...(requirement ? { requirement } : {}),
        ...(chargeRules ? { chargeRules } : {}),
        ...(entry.id===runeShaperId?{runeKnowledgeMaximum:runeKnowledgeMaximum(characterLevelAfter)}:{}) };
  });
}

function formatFeatWarning(id,warning,scores,requirement) {
  const adeptWarning=describeHighSorceryAdeptWarning(warning);
  if(adeptWarning)return adeptWarning;
  const {code,minimum}=warning;
  if(code==='feat-ability-prerequisite'){
    const {label}=abilityPrerequisites.get(id);
    const actual=warning.abilities.map(ability=>scores[ability]).join(' и ');
    const condition=requirement||('Для черты требуется '+label+' '+minimum+'.');
    return condition+' У героя '+actual+'. Выбор доступен.';
  }
  if(code==='feat-counter-sheet-limit')return 'Лимит листа — 20 счётчиков. Остатки можно учитывать вручную.';
  if(code==='feat-counter-unknown-maximum')return 'Максимум не рассчитан. Запасы черты можно учитывать вручную.';
  return code==='feat-repeat-damage-type'
    ? 'Эту черту можно взять повторно для другого типа урона. Сверь уже выбранные типы с листом.'
    : 'Эта черта уже записана. Обычно её берут один раз. Проверь, согласовано ли взять её повторно.';
}

export function advancementFeatOptions(current,lookup,characterLevelAfter) {
  return projectFeatOptions(current,lookup,characterLevelAfter).map(({warnings,...entry})=>
    ({...entry,warnings:warnings.map(warning=>formatFeatWarning(entry.id,warning,current.characterStats?.abilities,entry.requirement))}));
}

export function multiclassFeatOptions(current,lookup,characterLevelAfter) {
  return projectFeatOptions(current,lookup,characterLevelAfter).map(({id,name,requirement,warnings,chargeRules,runeKnowledgeMaximum})=>
    ({id,name,warnings:warnings.map(warning=>({
        ...warning,message:formatFeatWarning(id,warning,current.characterStats?.abilities,requirement),
      })),...(requirement?{requirement}:{}),...(chargeRules?{chargeRules}:{}),
      ...(runeKnowledgeMaximum!==undefined?{runeKnowledgeMaximum}:{})}));
}
