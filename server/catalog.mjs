import {createSearchRank, reviewedSpellSearchIds} from './catalog-search.mjs';
import Casting from '../client/casting.js';
import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {readFileSync} from 'node:fs';
import { bundledCatalog, reviewedSupplementalReferences, reviewedSupplementalSrdItems, reviewedSupplementalUpgrades, validateBundledInstall } from './bundled-catalog.mjs';
import { AppError } from './state.mjs';

const spellIndex=JSON.parse(readFileSync(new URL('../catalog/srd51-spells.index.json',import.meta.url),'utf8'));
const creatureTypeIndex=JSON.parse(readFileSync(new URL('../catalog/srd51-fey-plant-inventory.json',import.meta.url),'utf8'));
const constructTypeIndex=JSON.parse(readFileSync(new URL('../catalog/srd51-constructs-inventory.json',import.meta.url),'utf8'));
const undeadIndex=JSON.parse(readFileSync(new URL('../catalog/srd51-undead-inventory.json',import.meta.url),'utf8'));
const celestialTypeIndex=JSON.parse(readFileSync(new URL('../catalog/srd51-celestial-inventory.json',import.meta.url),'utf8'));
const giantTypeIndex=JSON.parse(readFileSync(new URL('../catalog/srd51-giant-inventory.json',import.meta.url),'utf8'));
const aberrationTypeIndex=JSON.parse(readFileSync(new URL('../catalog/srd51-aberration-inventory.json',import.meta.url),'utf8'));
const fiendTypeIndex=JSON.parse(readFileSync(new URL('../catalog/srd51-fiend-inventory.json',import.meta.url),'utf8'));
const dragonTypeIndex=JSON.parse(readFileSync(new URL('../catalog/srd51-dragon-inventory.json',import.meta.url),'utf8'));
const sourceCreatureSections=[...creatureTypeIndex.sections,...constructTypeIndex.sections,{monsterType:'undead',expectedCount:undeadIndex.expectedCount,entries:undeadIndex.entries},...celestialTypeIndex.sections,...giantTypeIndex.sections,...aberrationTypeIndex.sections,...fiendTypeIndex.sections,...dragonTypeIndex.sections];
const sourceUsages = ['reference-only', 'personal', 'cc-by-4.0', 'original-summary'];
const monsterTypes = ['aberration', 'beast', 'celestial', 'construct', 'dragon', 'elemental', 'fey', 'fiend', 'giant', 'humanoid', 'monstrosity', 'ooze', 'plant', 'undead'];
const alignmentIndex = JSON.parse(readFileSync(new URL('../catalog/srd51-monster-alignments.json', import.meta.url), 'utf8'));
const namedMonsterIndex = JSON.parse(readFileSync(new URL('../catalog/named-monsters-2014.json', import.meta.url), 'utf8'));
const namedMonstersById = new Map(Object.entries(namedMonsterIndex.entries));
const frozenSickAlignmentIndex = JSON.parse(readFileSync(new URL('../catalog/legacy-2014-frozen-sick-monster-alignments.json', import.meta.url), 'utf8'));
const frozenSickAlignmentsById = new Map(Object.entries(frozenSickAlignmentIndex.entries));
const alignmentsById = new Map(Object.entries(alignmentIndex.entries));
const alignmentFilters = new Set([...alignmentsById.values()].flatMap(({alignment}) =>
  alignment.kind === 'fixed' ? alignment.values : [alignment.kind, ...alignment.values]));

function matchesReviewedPage(entry, sourceUrl, page) {
  return page !== undefined && entry.source.url === sourceUrl + '#page=' + page
    && isReviewedCatalogEntry(entry);
}

function matchesReviewedMonsterAlignment(entry, indexed, selection) {
  return Boolean(indexed
    && (selection === null || indexed.alignment === selection)
    && entry.source.url === indexed.sourceUrl
    && isReviewedCatalogEntry(entry));
}

function matchesNamedMonster(entry, selection) {
  return matchesReviewedMonsterAlignment(entry, namedMonstersById.get(entry.id), selection);
}

function matchesAlignment(entry, selection) {
  const supplemental = namedMonstersById.get(entry.id) ?? frozenSickAlignmentsById.get(entry.id);
  if (supplemental) return matchesReviewedMonsterAlignment(entry, supplemental, selection);
  const indexed = alignmentsById.get(entry.id);
  if (!indexed) return false;
  const {kind, values} = indexed.alignment;
  const matches = kind === selection || (kind === 'fixed' || kind === 'weighted') && values.includes(selection);
  return matches && matchesReviewedPage(entry, alignmentIndex.sourceUrl, indexed.page);
}

const habitatsById = new Map();
for (const type of ['giant', 'fey', 'plant', 'ooze', 'celestial', 'construct', 'aberration', 'undead', 'fiend', 'dragon', 'elemental', 'humanoid', 'monstrosity', 'beast', 'npc']) {
  const index = JSON.parse(readFileSync(new URL(`../catalog/srd51-${type}-habitats.json`, import.meta.url), 'utf8'));
  for (const [id, {page, habitats}] of Object.entries(index.entries)) {
    if (habitatsById.has(id)) throw new Error(`Duplicate habitat record: ${id}`);
    habitatsById.set(id, {page, habitats, sourceUrl: index.sourceUrl});
  }
}
const habitatFilters = new Set([...habitatsById.values()].flatMap(row => row.habitats));

function matchesHabitat(entry, selection) {
  const row = habitatsById.get(entry.id);
  return row?.habitats.includes(selection) && matchesReviewedPage(entry, row.sourceUrl, row.page);
}

const languageIndex = JSON.parse(readFileSync(new URL('../catalog/srd51-monster-languages.json', import.meta.url), 'utf8'));
const monstersByLanguage = new Map();

for (const [id, {page, languages}] of Object.entries(languageIndex.entries)) {
  const spokenMode = languages.cannotSpeakInForm ? 'form' : 'speaks';
  const selections = [
    ...(languages.spoken ?? []).map(code => spokenMode + ':' + code),
    ...(languages.understoodOnly ?? []).map(code => 'understands:' + code),
  ];
  if (languages.kind === 'none') selections.push('none');
  if (languages.speaksAll) selections.push('speaks-all');
  if (languages.choice) selections.push('choice');
  if (languages.telepathy) selections.push('telepathy');
  if (languages.understandsCommandsInAnyLanguage) selections.push('commands');
  if (languages.spokenDependsOn || languages.understandingDependsOn) selections.push('depends');

  for (const selection of selections) {
    if (!monstersByLanguage.has(selection)) monstersByLanguage.set(selection, new Map());
    monstersByLanguage.get(selection).set(id, page);
  }
}

const damageSources = [
  'srd51-cantrip-damage', 'srd51-level-one-spell-damage',
  'srd51-level-two-spell-damage', 'srd51-level-three-spell-damage',
  'srd51-level-four-spell-damage', 'srd51-level-five-spell-damage',
  'srd51-level-six-spell-damage', 'srd51-level-seven-spell-damage',
  'srd51-level-eight-spell-damage', 'srd51-level-nine-spell-damage',
  'eepc-2014-spell-damage',
  'wildemount-2014-spell-damage',
  'phb-2014-spell-damage',
  'xge-2014-spell-damage',
  'tce-2014-spell-damage',
  'supplemental-2014-spell-damage',
];
const spellsByDamageType = new Map();

for (const name of damageSources) {
  const {entries,sourceUrl} = JSON.parse(readFileSync(new URL('../catalog/' + name + '.json', import.meta.url), 'utf8'));
  for (const [id, {page,cardSourceUrl = sourceUrl + '#page=' + page,previousCardSourceUrl,damage}] of Object.entries(entries)) {
    if (damage.kind !== 'direct') continue;
    const reviewedSourceUrls = previousCardSourceUrl ? [cardSourceUrl, previousCardSourceUrl] : [cardSourceUrl];
    for (const type of damage.types) {
      if (!spellsByDamageType.has(type)) spellsByDamageType.set(type, new Map());
      spellsByDamageType.get(type).set(id, reviewedSourceUrls);
    }
  }
}

function matchesDamageType(entry, candidates) {
  return Boolean(candidates.get(entry.id)?.includes(entry.source.url) && isReviewedCatalogEntry(entry));
}

const monsterSizes = ['tiny', 'small', 'medium', 'large', 'huge', 'gargantuan'];
const itemTypes = ['armor', 'potion', 'ring', 'rod', 'scroll', 'staff', 'wand', 'weapon', 'wondrous'];
const artifactTypes = ['armor', 'ring', 'rod', 'staff', 'wand', 'weapon', 'wondrous', 'other'];
const equipmentTypes = {item: [...itemTypes, 'tool', 'gear', 'vehicle'], artifact: artifactTypes};
const equipmentDetails = entry => entry.item ?? entry.artifact;
const mechanicCategories = ['condition', 'spellcasting', 'combat', 'rest', 'equipment', 'exploration', 'feat'];
const kinds = ['mechanic', 'spell', 'monster', 'item', 'artifact'];
const classListFiles = [
  'srd51-class-spells.json',
  'phb-2014-class-spells.json',
  'eepc-2014-class-spells.json',
  'pota-2014-class-spells.json',
  'xge-2014-class-spells.json',
  'tce-2014-class-spells.json',
  'artificer-2014-class-spells.json',
  'fizban-strixhaven-spelljammer-2014-class-spells.json',
  'additional-2014-class-spells.json',
];
const spellsByClass = new Map();
for (const file of classListFiles) {
  const {classes} = JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
  for (const [classId, spells] of Object.entries(classes)) {
    const ids = spellsByClass.get(classId) ?? new Set();
    for (const {spellId} of spells) ids.add(spellId);
    spellsByClass.set(classId, ids);
  }
}
const optionalSpellLists = JSON.parse(readFileSync(new URL('../catalog/tce-2014-optional-spell-lists.json', import.meta.url), 'utf8')).classes;
const spellClassVariants = optionalSpellLists.map(({classId, rows}) => {
  const id = classId + '-tce';
  spellsByClass.set(id, new Set([...spellsByClass.get(classId), ...rows.map(row => row.spellId)]));
  return {id, classId, source:'tce'};
});
const subclassFiles = ['srd51-subclass-reference.json', 'wildemount-2014-subclass-spells.json'];
const subclassReferences = subclassFiles.flatMap(file =>
  JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8')).subclasses);
const subclassLists = subclassReferences.flatMap(({id, classId, name, spellTables = []}) =>
  spellTables.map(table => ({
    id: spellTables.length === 1 ? id : id + ':' + table.sourceHeading.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
    classId, name: spellTables.length === 1 ? name : name + ' · ' + table.name,
    spells: new Set(table.rows.flatMap(row => row.spellIds)),
  })));
const artificerSubclassTables = [
  ['artificer-alchemist', 'Алхимик', 'legacy-2014-tasha-alchemist-foundation.json', 'alchemist-spell-table'],
  ['artificer-artillerist', 'Артиллерист', 'legacy-2014-tasha-artificer-start-and-progression.json', 'artillerist-spell-table'],
  ['artificer-battle-smith', 'Боевой кузнец', 'legacy-2014-tasha-battle-smith.json', 'battle-smith-spell-table'],
  ['artificer-armorer', 'Бронник', 'legacy-2014-tasha-armorer.json', 'armorer-spell-table'],
];
for (const [id, name, file, table] of artificerSubclassTables) {
  const {entries} = JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
  const card = entries.find(entry => entry.id === 'legacy:2014:mechanic:artificer-tasha-' + table);
  if (card?.kind !== 'mechanic' || card.ruleset !== '5e-2014' || card.source.usage !== 'original-summary')
    throw new Error('Unreviewed Artificer specialty table: ' + table);
  const spells = new Set(card.links.filter(link => link.split(':')[2] === 'spell'));
  subclassLists.push({id, classId: 'artificer', name, spells});
}
const spellsBySubclass = new Map(subclassLists.map(row => [row.id, row]));
const rarityOrder = {common:0, uncommon:1, rare:2, 'very-rare':3, legendary:4, unique:5};
const itemRarities = new Set([...Object.keys(rarityOrder), 'varies']);
const movementModes = ['walk','fly','swim','climb','burrow'];
const castingGroups = ['action','bonus','reaction','long'];
const challengeNumber = value => {
  const [whole, divisor = 1] = value.split('/').map(Number);
  return whole / divisor;
};
const compareNames = (a,b) => a.name.ru.localeCompare(b.name.ru, 'ru') || a.id.localeCompare(b.id);
const schoolNames = {
  abjuration:'Ограждение', conjuration:'Вызов', divination:'Прорицание', enchantment:'Очарование',
  evocation:'Воплощение', illusion:'Иллюзия', necromancy:'Некромантия', transmutation:'Преобразование',
};
const sortFields = {
  name: {value: entry => entry.name.ru},
  level: {kinds: ['spell'], value: entry => entry.spell?.level},
  school: {kinds: ['spell'], value: entry => schoolNames[entry.spell?.school]},
  challenge: {kinds: ['monster'], value: entry => entry.monster ? challengeNumber(entry.monster.challenge) : undefined},
  rarity: {kinds: ['item'], value: entry => rarityOrder[entry.item?.rarity]},
  'item-type': {kinds: Object.keys(equipmentTypes), value: entry => equipmentDetails(entry)?.type},
};

function catalogOrder(kind, sort) {
  if (sort === null) return null;
  const descending = sort.endsWith('-desc');
  const field = descending ? sort.slice(0, -5) : sort;
  const definition = Object.hasOwn(sortFields, field) ? sortFields[field] : null;
  if (!definition || definition.kinds && !definition.kinds.includes(kind))
    throw new AppError(400, 'Неверная сортировка для категории');
  const {value} = definition;
  return (a,b) => {
    const first = value(a), second = value(b);
    if (first === undefined || second === undefined) {
      return Number(first === undefined) - Number(second === undefined) || compareNames(a,b);
    }
    const compared = typeof first === 'number' ? first - second : first.localeCompare(second, 'ru');
    return (descending ? -compared : compared) || compareNames(a,b);
  };
}

const fingerprint=entry=>createHash('sha256').update(JSON.stringify(entry)).digest('hex');
export function isKnownBundledUpgrade(previous,next,upgrades=bundledCatalog().upgrades) {
  return previous?.id===next?.id && upgrades.some(rule=>rule.id===next.id&&rule.fromSha256===fingerprint(previous)&&rule.toSha256===fingerprint(next));
}
const reviewedLinkedSpellIds = new Set([
  'eepc:2014:spell:wall-of-water',
  'phb:2014:spell:ray-of-sickness',
  'phb:2014:spell:aura-of-vitality',
  'phb:2014:spell:conjure-barrage',
  'phb:2014:spell:aura-of-purity',
  'phb:2014:spell:banishing-smite',
]);
const reviewedFeatSpellLinks = new Map([
  ['legacy:2014:mechanic:feat-rune-shaper', ['phb:2014:spell:armor-of-agathys', 'phb:2014:spell:chromatic-orb']],
  ['legacy:2014:mechanic:feat-initiate-of-high-sorcery', ['phb:2014:spell:dissonant-whispers', 'phb:2014:spell:hex']],
]);
let reviewedBundle;
function reviewedCatalogBundle() {
  if (!reviewedBundle) {
    const {bundle, upgrades} = bundledCatalog();
    // Reviewed packages can be installed independently of the bundled library.
    // Reviewing a package only makes an exact installed card visible.
    const byId = new Map(validateCatalog(bundle).map(card => [card.id, card]));
    const packages = [
      'eepc-2014-spell-summaries.json',
      'eepc-2014-low-circle-summaries.json',
      'eepc-2014-spell-summaries-2-5.json',
      'phb-2014-low-circle-summaries.json',
      'phb-2014-spell-summaries-2-5.json',
      'legacy-2014-cantrip-summaries.json',
      'legacy-2014-first-circle-summaries.json',
      'legacy-2014-second-circle-summaries.json',
      'legacy-2014-third-circle-summaries.json',
      'legacy-2014-fourth-circle-summaries.json',
      'legacy-2014-fifth-circle-summaries.json',
      'legacy-2014-sixth-circle-summaries.json',
      'legacy-2014-seventh-circle-summaries.json',
      'legacy-2014-upper-circle-summaries.json',
    ];
    const supplements = packages.flatMap(file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8')).entries);
    supplements.push(...reviewedSupplementalReferences());
    // Only the explicit SRD item registry can supplement the reviewed summaries.
    const groups = [
      {entries: supplements, usage: 'original-summary'},
      {entries: reviewedSupplementalSrdItems(), usage: 'cc-by-4.0', kind: 'item'},
    ];
    for (const {entries, usage, kind} of groups) {
      for (const card of validateCatalogEntries(entries)) {
        if (card.source.usage !== usage || (kind && card.kind !== kind) || byId.has(card.id)) {
          throw new AppError(500, 'Пакет сводок содержит неподходящую или повторную запись');
        }
        byId.set(card.id, card);
      }
    }
    reviewedBundle = {byId, upgrades:[...upgrades, ...reviewedSupplementalUpgrades()]};
  }
  return reviewedBundle;
}

export function reviewedFeatReferences() {
  return [...reviewedCatalogBundle().byId.values()].filter(entry => entry.mechanic?.category === 'feat').map(entry => structuredClone(entry));
}

export function isReviewedCatalogEntry(entry) {
  const {byId, upgrades} = reviewedCatalogBundle();
  const current = byId.get(entry?.id);
  return Boolean(current && (isDeepStrictEqual(current, entry) || isKnownBundledUpgrade(entry, current, upgrades)));
}

export function isKnownFeatReferenceUpgrade(previous, installed) {
  if (previous.mechanic?.category !== 'feat') return false;
  const { byId, upgrades } = reviewedCatalogBundle();
  return isDeepStrictEqual(byId.get(installed.id), installed) && isKnownBundledUpgrade(previous, installed, upgrades);
}

export function reviewedCatalogClosure(root, lookup) {
  const entries = new Map();
  const pending = [root];
  while (pending.length) {
    const id = pending.pop();
    if (entries.has(id)) continue;
    const entry = lookup(id);
    if (!isReviewedCatalogEntry(entry)) return null;
    entries.set(id, entry);
    pending.push(...entry.links);
  }
  return entries;
}

const rabbitHopClarificationId = 'legacy:2014:mechanic:witchlight-rabbit-hop-sage-advice';
const creatureTypeClarificationId = 'legacy:2014:mechanic:creature-type-and-spell-targets';
const reviewedBacklinks = new Map([
  ['legacy:2014:mechanic:motm-harengon', rabbitHopClarificationId],
  ['srd51:2014:spell:jump', rabbitHopClarificationId],
  ['srd51:2014:mechanic:monster-stat-block', creatureTypeClarificationId],
  ['legacy:2014:mechanic:spell-targeting', creatureTypeClarificationId],
  ['legacy:2014:mechanic:spelljammer-wildspace-gravity', 'legacy:2014:mechanic:spelljammer-weightless-melee'],
  ['legacy:2014:mechanic:spelljammer-wildspace-air', 'legacy:2014:mechanic:spelljammer-astral-sea-travel'],
  ['srd51:2014:spell:astral-projection', 'legacy:2014:mechanic:planar-travel-methods'],
  ['srd51:2014:item:fishing-tackle', 'legacy:2014:mechanic:spelljammer-astral-fishing'],
  ['srd51:2014:spell:mending', 'legacy:2014:mechanic:spelljammer-ship-repairs'],
  ['legacy:2014:mechanic:spelljammer-helm-and-pilots', 'legacy:2014:mechanic:spelljammer-shipboard-weapons'],
  ['legacy:2014:mechanic:rise-dragon-mask-properties', 'legacy:2014:item:rise-mask-of-the-dragon-queen'],
  ['srd51:2014:item:bag-of-holding', 'srd51:2014:mechanic:extradimensional-container-gate'],
  ['srd51:2014:item:handy-haversack', 'srd51:2014:mechanic:extradimensional-container-gate'],
  ['srd51:2014:item:portable-hole', 'srd51:2014:mechanic:extradimensional-container-gate'],
  ['srd51:2014:mechanic:fantasy-diseases', 'legacy:2014:mechanic:wildemount-frozen-sick-frigid-woe']
]);

const whelmEntryId = 'srd51:2014:monster:water-elemental';
const reviewedWhelmEntrySha256 = '3b4cba2b1fef1afc0b87c0c594fe1b4acab465c8222eb667d4bb79a5b7a49212';
const whelmErrataUrl = 'https://media.wizards.com/2018/dnd/downloads/MM-Errata.pdf#page=2';

// Source for the adjacent creature’s DC 14 Strength check. The digest covers the normalized version and text.
export function withWhelmClarification(result) {
  const entry = result.entry ?? result.entries?.find(item => item.id === whelmEntryId);
  if (entry?.id !== whelmEntryId || fingerprint(entry) !== reviewedWhelmEntrySha256) return result;
  return {...result, whelmClarification: {catalogId: entry.id, url: whelmErrataUrl}};
}
const fail = message => { throw new AppError(422, message); };
function object(value, keys) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(key => !keys.includes(key))) fail('Неверная структура каталога');
}
function text(value, max = 200) {
  if (typeof value !== 'string' || !value.trim() || value.length > max) fail('Неверное текстовое поле каталога');
  return value.trim();
}
function id(value) {
  if (typeof value !== 'string' || !/^[a-z0-9][a-z0-9:._-]{2,119}$/.test(value)) fail('Неверный ID каталога');
  return value;
}
function url(value) {
  text(value, 2000);
  let parsed;
  try { parsed = new URL(value); } catch { fail('Неверная ссылка источника'); }
  if (!['https:', 'http:'].includes(parsed.protocol) || parsed.username || parsed.password) fail('Неверная ссылка источника');
  if (parsed.hostname === 'next.dnd.su') fail('Источник относится к редакции 2024');
  return parsed.href;
}
function spell(value) {
  object(value, ['level', 'school', 'castingTime', 'range', 'components', 'duration', 'concentration', 'ritual']);
  if (!Number.isInteger(value.level) || value.level < 0 || value.level > 9) fail('Уровень заклинания: целое 0–9');
  if (!['abjuration', 'conjuration', 'divination', 'enchantment', 'evocation', 'illusion', 'necromancy', 'transmutation'].includes(value.school)) fail('Неизвестная школа');
  object(value.range, ['type', 'feet']);
  if (!['self', 'touch', 'feet', 'sight', 'unlimited', 'special'].includes(value.range.type)) fail('Неизвестная дистанция');
  if (value.range.type === 'feet' ? (!Number.isSafeInteger(value.range.feet) || value.range.feet <= 0 || value.range.feet > 10000000) : value.range.feet !== undefined) fail('Неверная дистанция в футах');
  if (!Array.isArray(value.components) || !value.components.length || value.components.some(c => !['V', 'S', 'M'].includes(c)) || new Set(value.components).size !== value.components.length) fail('Неверные компоненты');
  if (typeof value.concentration !== 'boolean' || typeof value.ritual !== 'boolean') fail('Нужны логические признаки концентрации и ритуала');
  return { level: value.level, school: value.school, castingTime: text(value.castingTime), range: { type: value.range.type, ...(value.range.type === 'feet' ? { feet: value.range.feet } : {}) }, components: [...value.components].sort(), duration: text(value.duration), concentration: value.concentration, ritual: value.ritual };
}
function ordinaryArmor(armor) {
  object(armor, ['category', 'priceCp', 'weightLb', 'armorClass', 'strengthForUnreducedSpeed', 'stealthDisadvantage']);
  const {category, priceCp, weightLb, armorClass, strengthForUnreducedSpeed, stealthDisadvantage} = armor;
  const modeByCategory = new Map([['light-armor', 'full'], ['medium-armor', 'capped'], ['heavy-armor', 'ignored'], ['shield', 'not-applicable']]);
  if (!modeByCategory.has(category)) fail('Неизвестная категория обычного доспеха');
  if (!Number.isSafeInteger(priceCp) || priceCp < 0 || !Number.isFinite(weightLb) || weightLb < 0) fail('Неверные цена или вес доспеха');
  object(armorClass, ['kind', 'value', 'dexterityMode', 'dexterityCap']);
  const {kind, value, dexterityMode, dexterityCap} = armorClass;
  if (kind !== (category === 'shield' ? 'bonus' : 'base') || !Number.isSafeInteger(value) || value < 0 || dexterityMode !== modeByCategory.get(category)) fail('Неверная формула класса доспеха');
  if (dexterityMode === 'capped' ? (!Number.isSafeInteger(dexterityCap) || dexterityCap < 0) : dexterityCap !== null) fail('Неверный предел модификатора Ловкости');
  if (strengthForUnreducedSpeed !== null && (category !== 'heavy-armor' || !Number.isSafeInteger(strengthForUnreducedSpeed) || strengthForUnreducedSpeed < 1)) fail('Неверный порог Силы для доспеха');
  if (typeof stealthDisadvantage !== 'boolean') fail('Помеха Скрытности должна быть boolean');
  return {category, priceCp, weightLb, armorClass: {kind, value, dexterityMode, dexterityCap}, strengthForUnreducedSpeed, stealthDisadvantage};
}
const weaponCategories = ['simple-melee', 'simple-ranged', 'martial-melee', 'martial-ranged'];
const weaponProperties = ['ammunition', 'finesse', 'heavy', 'light', 'loading', 'reach', 'special', 'thrown', 'two-handed', 'versatile'];
const weaponDice = /^[1-9][0-9]?d(?:4|6|8|10|12|20)$/;

function ordinaryWeapon(weapon) {
  object(weapon, ['category', 'priceCp', 'weightLb', 'damage', 'properties']);
  const {category, priceCp, weightLb, damage, properties} = weapon;
  if (!weaponCategories.includes(category)) fail('Неизвестная категория обычного оружия');
  if (!Number.isSafeInteger(priceCp) || priceCp < 0 ||
      (weightLb !== null && (!Number.isFinite(weightLb) || weightLb < 0))) fail('Неверные цена или вес оружия');
  if (damage !== null) {
    object(damage, ['kind', 'value', 'type']);
    const {kind, value, type} = damage;
    if (!['bludgeoning', 'piercing', 'slashing'].includes(type)) fail('Неизвестный тип урона оружия');
    if (kind === 'dice' ? typeof value !== 'string' || !weaponDice.test(value)
      : kind !== 'fixed' || !Number.isSafeInteger(value) || value < 0) fail('Неверный урон оружия');
  }
  if (!Array.isArray(properties) || properties.length > weaponProperties.length) fail('Неверный список свойств оружия');
  const seen = new Set();
  for (const property of properties) {
    object(property, ['key', 'rangeFeet', 'twoHandedMeleeDamage']);
    const {key, rangeFeet, twoHandedMeleeDamage} = property;
    if (!weaponProperties.includes(key) || seen.has(key)) fail('Неизвестное или повторное свойство оружия');
    seen.add(key);
    if (key === 'ammunition' || key === 'thrown') {
      object(rangeFeet, ['normal', 'long']);
      const {normal, long} = rangeFeet;
      if (!Number.isSafeInteger(normal) || !Number.isSafeInteger(long) || normal <= 0 || long < normal) fail('Неверная дальность оружия');
    } else if (rangeFeet !== undefined) fail('Дальность допустима для боеприпасов и метательного оружия');
    if (key === 'versatile' ? typeof twoHandedMeleeDamage !== 'string' || !weaponDice.test(twoHandedMeleeDamage)
      : twoHandedMeleeDamage !== undefined) fail('Неверный двуручный урон универсального оружия');
  }
  return {category, priceCp, weightLb, damage, properties};
}
function ordinaryTool(tool) {
  object(tool, ['category', 'priceCp', 'weightLb']);
  const {category, priceCp, weightLb} = tool;
  if (!['artisan', 'gaming', 'musical', 'kit'].includes(category)) fail('Неизвестная категория инструментов');
  if (!Number.isSafeInteger(priceCp) || priceCp < 0 ||
      (weightLb !== null && (!Number.isFinite(weightLb) || weightLb < 0))) fail('Неверные цена или вес инструментов');
  return {category, priceCp, weightLb};
}
const containerDimensionKeys = {
  single: ['gallon:liquid', 'pint:liquid', 'fluid-ounce:liquid'],
  'paired-volume-and-weight': ['cubic-foot:gear', 'pound:gear'],
  'alternative-content': ['gallon:liquid', 'cubic-foot:solid'],
};

function containerCapacity(capacity) {
  object(capacity, ['relationship', 'dimensions']);
  const {relationship, dimensions} = capacity;
  const allowed = typeof relationship === 'string' && Object.hasOwn(containerDimensionKeys, relationship)
    ? containerDimensionKeys[relationship] : [];
  const count = relationship === 'single' ? 1 : 2;
  if (!allowed.length || !Array.isArray(dimensions) || dimensions.length !== count) fail('Неверная вместимость снаряжения');
  const seen = new Set();
  for (const dimension of dimensions) {
    object(dimension, ['amount', 'unit', 'content']);
    const {amount, unit, content} = dimension;
    if (typeof unit !== 'string' || typeof content !== 'string') fail('Неверная мера вместимости');
    const key = unit + ':' + content;
    if (!Number.isFinite(amount) || amount <= 0 || !allowed.includes(key) || seen.has(key)) fail('Неверная мера вместимости');
    seen.add(key);
  }
  return {relationship, dimensions};
}

function ordinaryGear(gear) {
  object(gear, ['priceCp', 'weightLb', 'fillState', 'capacity']);
  const {priceCp, weightLb, fillState, capacity} = gear;
  if (!Number.isSafeInteger(priceCp) || priceCp < 0 ||
      (weightLb !== null && (!Number.isFinite(weightLb) || weightLb < 0))) fail('Неверные цена или вес снаряжения');
  if (!['not-specified', 'full'].includes(fillState) ||
      (fillState === 'full' && weightLb === null)) fail('Неверное состояние снаряжения при взвешивании');
  return {priceCp, weightLb, fillState, ...(capacity === undefined ? {} : {capacity: containerCapacity(capacity)})};
}

function ordinaryVehicle(vehicle) {
  object(vehicle, ['category', 'priceCp', 'weightLb', 'speedMph']);
  const {category, priceCp, weightLb, speedMph} = vehicle;
  if (!['land', 'water'].includes(category)) fail('Неизвестный вид транспорта');
  if (!Number.isSafeInteger(priceCp) || priceCp < 0 ||
      (weightLb !== null && (!Number.isFinite(weightLb) || weightLb < 0)) ||
      (speedMph !== null && (!Number.isFinite(speedMph) || speedMph < 0))) fail('Неверные цена, вес или скорость транспорта');
  return {category, priceCp, weightLb, speedMph};
}

function item(value) {
  object(value, ['type', 'rarity', 'attunement', 'attunementRequirement', 'healing', 'charges', 'ordinaryArmor', 'ordinaryWeapon', 'ordinaryTool', 'ordinaryGear', 'ordinaryVehicle']);
  if (value.ordinaryVehicle !== undefined) {
    if (value.type !== 'vehicle' || value.attunement !== false ||
        ['rarity', 'attunementRequirement', 'healing', 'charges', 'ordinaryArmor', 'ordinaryWeapon', 'ordinaryTool', 'ordinaryGear'].some(key => value[key] !== undefined)) {
      fail('Обычный транспорт должен иметь тип vehicle и собственные свойства');
    }
    return {type: 'vehicle', attunement: false, ordinaryVehicle: ordinaryVehicle(value.ordinaryVehicle)};
  }
  if (value.ordinaryGear !== undefined) {
    if (value.type !== 'gear' || value.attunement !== false ||
        ['rarity', 'attunementRequirement', 'healing', 'charges', 'ordinaryArmor', 'ordinaryWeapon', 'ordinaryTool'].some(key => value[key] !== undefined)) {
      fail('Обычное снаряжение должно иметь тип gear и собственные свойства');
    }
    return {type: 'gear', attunement: false, ordinaryGear: ordinaryGear(value.ordinaryGear)};
  }
  if (value.ordinaryTool !== undefined) {
    if (value.type !== 'tool' || value.attunement !== false ||
        ['rarity', 'attunementRequirement', 'healing', 'charges', 'ordinaryArmor', 'ordinaryWeapon'].some(key => value[key] !== undefined)) {
      fail('Обычные инструменты должны иметь тип tool и собственные свойства');
    }
    return {type: 'tool', attunement: false, ordinaryTool: ordinaryTool(value.ordinaryTool)};
  }
  if (value.ordinaryWeapon !== undefined) {
    if (value.type !== 'weapon' || value.attunement !== false ||
        ['rarity', 'attunementRequirement', 'healing', 'charges', 'ordinaryArmor'].some(key => value[key] !== undefined)) {
      fail('Обычное оружие должно иметь тип weapon и собственные свойства');
    }
    return {type: 'weapon', attunement: false, ordinaryWeapon: ordinaryWeapon(value.ordinaryWeapon)};
  }
  if (value.ordinaryArmor !== undefined) {
    if (value.type !== 'armor' || value.attunement !== false || ['rarity', 'attunementRequirement', 'healing', 'charges'].some(key => value[key] !== undefined)) {
      fail('Обычный доспех должен иметь тип armor и не может содержать магические свойства');
    }
    return {type: 'armor', attunement: false, ordinaryArmor: ordinaryArmor(value.ordinaryArmor)};
  }
  if (!itemTypes.includes(value.type)) fail('Неизвестный тип магического предмета');
  if (!itemRarities.has(value.rarity)) fail('Неизвестная редкость предмета');
  if (typeof value.attunement !== 'boolean') fail('Настройка предмета должна быть boolean');
  if (value.attunementRequirement !== undefined && !value.attunement) fail('Условие настройки требует attunement=true');
  let healing;
  if (value.healing !== undefined) {
    if (value.type !== 'potion') fail('Структурированное лечение пока поддерживается только для зелий');
    object(value.healing, ['diceCount', 'diceSides', 'bonus']);
    const { diceCount, diceSides, bonus } = value.healing;
    if (!Number.isSafeInteger(diceCount) || diceCount < 1 || diceCount > 100 || ![4, 6, 8, 10, 12, 20].includes(diceSides) || !Number.isSafeInteger(bonus) || bonus < 0 || bonus > 10000) fail('Неверная формула лечения');
    healing = { diceCount, diceSides, bonus };
  }
  return { type: value.type, rarity: value.rarity, attunement: value.attunement,
    ...(value.attunementRequirement === undefined ? {} : { attunementRequirement: text(value.attunementRequirement) }),
    ...(healing === undefined ? {} : { healing }),
    ...(value.charges === undefined ? {} : { charges: chargeDefinition(value.charges) }) };
}
function monster(value) {
  object(value, ['size', 'type', 'armorClass', 'hitPoints', 'initialHitPoints', 'speed', 'abilities', 'challenge', 'xp']);
  const integer = (n, min, max) => { if (!Number.isSafeInteger(n) || n < min || n > max) fail('Неверное числовое поле существа'); return n; };
  if (!monsterSizes.includes(value.size)) fail('Неизвестный размер существа');
  if (!monsterTypes.includes(value.type)) fail('Неизвестный тип существа');
  if (!['0', '1/8', '1/4', '1/2', ...Array.from({ length: 30 }, (_, i) => String(i + 1))].includes(value.challenge)) fail('Неверный показатель опасности');
  object(value.speed, ['walk', 'burrow', 'climb', 'fly', 'swim']);
  if (!Object.keys(value.speed).length) fail('Нужна скорость существа');
  const speed = Object.fromEntries(['walk', 'burrow', 'climb', 'fly', 'swim'].filter(key => value.speed[key] !== undefined).map(key => [key, integer(value.speed[key], 0, 10000)]));
  object(value.abilities, ['str', 'dex', 'con', 'int', 'wis', 'cha']);
  const abilities = Object.fromEntries(['str', 'dex', 'con', 'int', 'wis', 'cha'].map(key => [key, integer(value.abilities[key], 1, 30)]));
  const hitPoints = integer(value.hitPoints, 1, 1000000);
  const initialHitPoints = value.initialHitPoints === undefined ? {} : {initialHitPoints: integer(value.initialHitPoints, 0, hitPoints)};
  return { size: value.size, type: value.type, armorClass: integer(value.armorClass, 0, 100), hitPoints, ...initialHitPoints, speed, abilities, challenge: value.challenge, xp: integer(value.xp, 0, 10000000) };
}
function mechanic(value) {
  object(value, ['category', 'effects']);
  if (!mechanicCategories.includes(value.category)) fail('Неизвестный раздел механик');
  if (!Array.isArray(value.effects) || value.effects.length < 1 || value.effects.length > 30) fail('Нужно от 1 до 30 пунктов механики');
  const effects = value.effects.map(effect => text(effect, 2000));
  if (new Set(effects).size !== effects.length) fail('Повтор пункта механики');
  return { category: value.category, effects };
}
function chargeDefinition(value) {
  object(value, ['max', 'recharge']);
  if (!Number.isSafeInteger(value.max) || value.max < 1 || value.max > 10000) fail('Неверный максимум зарядов');
  return { max: value.max, recharge: text(value.recharge, 2000) };
}
function artifact(value) {
  object(value, ['type', 'attunement', 'charges']);
  if (!artifactTypes.includes(value.type)) fail('Неизвестный тип артефакта');
  if (typeof value.attunement !== 'boolean') fail('Настройка артефакта должна быть boolean');
  let charges;
  if (value.charges !== undefined) {
    charges = chargeDefinition(value.charges);
  }
  return { type: value.type, attunement: value.attunement, ...(charges === undefined ? {} : { charges }) };
}
export function validateCatalog(bundle) {
  object(bundle, ['schemaVersion', 'entries']);
  if (bundle.schemaVersion !== 1 || !Array.isArray(bundle.entries) || bundle.entries.length > 1000 || !bundle.entries.length) fail('Ожидается пакет версии 1: от 1 до 1000 записей');
  return validateCatalogEntries(bundle.entries);
}

function validateCatalogEntries(entries) {
  const ids = new Set();
  return entries.map(entry => {
    object(entry, ['id', 'ruleset', 'kind', 'name', 'source', 'text', 'links', 'spell', 'item', 'monster', 'mechanic', 'artifact']);
    const entryId = id(entry.id);
    if (ids.has(entryId)) fail(`Повтор ID: ${entryId}`);
    ids.add(entryId);
    if (entry.ruleset !== '5e-2014' || !kinds.includes(entry.kind)) fail('Нужны категория и редакция 5e-2014');
    object(entry.name, ['ru', 'en']);
    object(entry.source, ['url', 'title', 'version', 'usage', 'terms', 'attribution', 'changes']);
    if (!sourceUsages.includes(entry.source.usage)) fail('Неизвестный режим использования');
    if (entry.source.usage === 'reference-only' && (entry.text !== undefined || entry.spell !== undefined || entry.item !== undefined || entry.monster !== undefined || entry.mechanic !== undefined || entry.artifact !== undefined)) fail('Справочная ссылка не должна содержать копию текста или характеристики');
    if (entry.source.usage === 'original-summary') {
      if (entry.kind === 'monster') {
        if (entry.text === undefined || entry.monster === undefined) fail('Авторской сводке нужны описание и характеристики существа');
      } else if (entry.kind === 'item') {
        if (entry.text === undefined || entry.item === undefined) fail('Авторской сводке нужны описание и характеристики предмета');
      } else if (entry.kind === 'mechanic') {
        if (entry.text === undefined || entry.mechanic === undefined) fail('Авторской сводке нужны описание и эффекты правила');
      } else if (entry.kind !== 'spell' || entry.text === undefined || entry.spell === undefined) {
        fail('Авторской сводке нужны описание и характеристики заклинания');
      }
    }
    if (entry.spell !== undefined && entry.kind !== 'spell') fail('Характеристики заклинания допустимы только для spell');
    if (entry.item !== undefined && entry.kind !== 'item') fail('Характеристики предмета допустимы только для item');
    if (entry.monster !== undefined && entry.kind !== 'monster') fail('Характеристики существа допустимы только для monster');
    if (entry.mechanic !== undefined && entry.kind !== 'mechanic') fail('Структура механики допустима только для mechanic');
    if (entry.artifact !== undefined && entry.kind !== 'artifact') fail('Структура артефакта допустима только для artifact');
    const license = entry.source.usage === 'cc-by-4.0' ? { attribution: text(entry.source.attribution, 2000), changes: text(entry.source.changes, 2000) } : {};
    if (entry.source.usage !== 'cc-by-4.0' && (entry.source.attribution !== undefined || entry.source.changes !== undefined)) fail('Атрибуция CC допускается только для cc-by-4.0');
    if (!Array.isArray(entry.links) || entry.links.length > 100) fail('Неверный список связей');
    const links = entry.links.map(id).sort();
    if (new Set(links).size !== links.length || links.includes(entryId)) fail('Повторная связь или ссылка на себя');
    return {
      id: entryId, ruleset: '5e-2014', kind: entry.kind,
      name: { ru: text(entry.name.ru), en: text(entry.name.en) },
      source: { url: url(entry.source.url), title: text(entry.source.title), version: text(entry.source.version), usage: entry.source.usage, terms: text(entry.source.terms, 2000), ...license },
      ...(entry.text === undefined ? {} : { text: text(entry.text, 20000) }), links,
      ...(entry.spell === undefined ? {} : { spell: spell(entry.spell) }),
      ...(entry.item === undefined ? {} : { item: item(entry.item) }),
      ...(entry.monster === undefined ? {} : { monster: monster(entry.monster) }),
      ...(entry.mechanic === undefined ? {} : { mechanic: mechanic(entry.mechanic) }),
      ...(entry.artifact === undefined ? {} : { artifact: artifact(entry.artifact) }),
    };
  });
}

export function createCatalog(db, { visible, preferred } = {}) {
  db.exec('CREATE TABLE IF NOT EXISTS catalog_entries (id TEXT PRIMARY KEY, entry_json TEXT NOT NULL)');
  const canRead = visible ?? (() => true);
  const all = () => db.prepare('SELECT entry_json FROM catalog_entries ORDER BY id').all().map(row => JSON.parse(row.entry_json)).filter(canRead);
  function importEntries(bundle, { apply = false, withBundledLinks = false } = {}) {
    // Personal imports never receive permission to replace an existing ID.
    return importRecords(bundle,{apply,withBundledLinks});
  }
  function importRecords(bundle, { apply = false, upgrades = [], withBundledLinks = false } = {}) {
    if (visible) throw new AppError(403,'Изменение ограниченного каталога запрещено');
    const entries = validateCatalog(bundle);
    if (withBundledLinks && entries.some(entry => entry.source.usage !== 'original-summary' || !isReviewedCatalogEntry(entry))) {
      fail('Автоматическое добавление связей доступно только для проверенного пакета');
    }
    const targets=new Map(entries.map(entry=>[entry.id,entry]));
    for(const rule of upgrades)if(!targets.has(rule.id)||fingerprint(targets.get(rule.id))!==rule.toSha256)throw new AppError(500,'Обновление не соответствует проверенной карточке');
    db.exec('BEGIN IMMEDIATE');
    try {
      const existing = new Map(all().map(entry => [entry.id, entry]));
      const available = new Set([...existing.keys(), ...entries.map(entry => entry.id)]);
      const bundledLinks = [];
      if (withBundledLinks) {
        const { bundle: stock } = bundledCatalog();
        const licensed = stock.entries.filter(entry => entry.source.usage === 'cc-by-4.0');
        // Validate the contents of both local sources; only the resulting import has a size limit.
        const linkedCards = [
          ...validateCatalog({schemaVersion:1,entries:licensed}),
          ...validateCatalogEntries(reviewedSupplementalReferences()),
        ];
        const stockById = new Map(linkedCards.map(entry => [entry.id, entry]));
        // Resolve links with the same trust check as the protected catalogue.
        const queue = [...entries];
        const scheduled = new Set(entries.map(entry => entry.id));
        for (const entry of queue) {
          for (const link of entry.links) {
            if (scheduled.has(link)) continue;
            scheduled.add(link);
            const installed = existing.get(link);
            if (installed) {
              if (!isReviewedCatalogEntry(installed)) throw new AppError(409, `Связь ${link} указывает на непроверенную карточку; замена не выполнена`);
              queue.push(installed);
              continue;
            }
            const reviewedSpell = reviewedLinkedSpellIds.has(link) || reviewedFeatSpellLinks.get(entry.id)?.includes(link);
            const dependency = stockById.get(link) ?? (reviewedSpell ? reviewedCatalogBundle().byId.get(link) : undefined);
            if (!dependency || !isReviewedCatalogEntry(dependency)) fail(`Не найдена проверенная связь ${entry.id} → ${link}`);
            if (entries.length >= 1000) fail('Пакет со связанными материалами превышает 1000 записей');
            entries.push(dependency);
            queue.push(dependency);
            available.add(link);
            bundledLinks.push(link);
          }
        }
      }
      let added = 0, unchanged = 0;
      const updates=[];
      for (const entry of entries) {
        for (const link of entry.links) if (!available.has(link)) fail(`Не найдена связь ${entry.id} → ${link}`);
        if (existing.has(entry.id)) {
          const previous=existing.get(entry.id);
          if (JSON.stringify(previous) !== JSON.stringify(entry)) {
            const rule=upgrades.find(rule=>rule.id===entry.id&&rule.fromSha256===fingerprint(previous));
            if(!rule)throw new AppError(409, `ID ${entry.id} уже занят другим содержимым; замена не выполнена`);
            updates.push({id:entry.id,name:entry.name,fromVersion:previous.source.version,toVersion:entry.source.version,reason:rule.reason});
          } else unchanged++;
        } else added++;
      }
      if (apply) {
        const updatedIds=new Set(updates.map(update=>update.id));
        for (const entry of entries) {
          if(updatedIds.has(entry.id))db.prepare('UPDATE catalog_entries SET entry_json=? WHERE id=?').run(JSON.stringify(entry),entry.id);
          else db.prepare('INSERT OR IGNORE INTO catalog_entries VALUES (?, ?)').run(entry.id, JSON.stringify(entry));
        }
      }
      db.exec('COMMIT');
      return { applied: apply, added, unchanged, total: existing.size + (apply ? added : 0),
        ...(upgrades.length?{updated:updates.length,updates}:{}), ...(withBundledLinks ? { bundledLinks } : {}) };
    } catch (error) { db.exec('ROLLBACK'); throw error; }
  }
  function search(params = new URLSearchParams(), preferredIds) {
    for (const key of params.keys()) if (!['q', 'scope', 'kind', 'level', 'school', 'ritual', 'concentration', 'challenge', 'challengeMin', 'challengeMax', 'monsterType', 'size', 'rarity', 'itemType', 'attunement', 'mechanicCategory', 'source', 'spellClass', 'spellSubclass', 'component', 'castingGroup', 'movement', 'alignment', 'language', 'habitat', 'namedNpc', 'damageType', 'sort', 'limit', 'offset'].includes(key) || params.getAll(key).length !== 1) throw new AppError(400, 'Неизвестный или повторный фильтр');
    const q = (params.get('q') || '').trim().toLocaleLowerCase('ru');
    const kind = params.get('kind');
    const scope=params.get('scope')??'name';
    if(!['name','text'].includes(scope))throw new AppError(400,'Неверная область поиска');
    if (q.length > 200 || (kind !== null && kind !== 'inventory' && !kinds.includes(kind))) throw new AppError(400, 'Неверный поиск');
    const level=params.get('level'), challenge=params.get('challenge'), rarity=params.get('rarity');
    if (level!==null && (kind!=='spell' || !/^[0-9]$/.test(level))) throw new AppError(400,'Уровень 0–9 допустим только для заклинаний');
    const school=params.get('school'), ritual=params.get('ritual'), concentration=params.get('concentration');
    if(school!==null && (kind!=='spell' || !['abjuration','conjuration','divination','enchantment','evocation','illusion','necromancy','transmutation'].includes(school)))throw new AppError(400,'Неверная школа или категория');
    for(const flag of [ritual,concentration])if(flag!==null && (kind!=='spell' || !['true','false'].includes(flag)))throw new AppError(400,'Признаки заклинаний принимают true или false');
    if (challenge!==null && (kind!=='monster' || !['0','1/8','1/4','1/2',...Array.from({length:30},(_,i)=>String(i+1))].includes(challenge))) throw new AppError(400,'Неверный показатель опасности или категория');
    const challengeMin=params.get('challengeMin'),challengeMax=params.get('challengeMax');
    const challenges=['0','1/8','1/4','1/2',...Array.from({length:30},(_,i)=>String(i+1))];
    for(const bound of [challengeMin,challengeMax])if(bound!==null&&(kind!=='monster'||!challenges.includes(bound)))throw new AppError(400,'Неверная граница опасности или категория');
    if(challenge!==null&&(challengeMin!==null||challengeMax!==null))throw new AppError(400,'Выбери точную опасность или диапазон');
    if(challengeMin!==null&&challengeMax!==null&&challengeNumber(challengeMin)>challengeNumber(challengeMax))throw new AppError(400,'Минимальная опасность больше максимальной');
    const monsterType=params.get('monsterType'),size=params.get('size');
    if(monsterType!==null && (kind!=='monster' || !monsterTypes.includes(monsterType)))throw new AppError(400,'Неверный тип существа или категория');
    if(size!==null && (kind!=='monster' || !monsterSizes.includes(size)))throw new AppError(400,'Неверный размер существа или категория');
    if (rarity!==null && (kind!=='item' || !itemRarities.has(rarity))) throw new AppError(400,'Неверная редкость или категория');
    const itemType=params.get('itemType'),attunement=params.get('attunement');
    const typeChoices = Object.hasOwn(equipmentTypes, kind) ? equipmentTypes[kind] : null;
    if(itemType!==null && !typeChoices?.includes(itemType))throw new AppError(400,'Неверный тип предмета или категория');
    if(attunement!==null && (!typeChoices || !['true','false'].includes(attunement)))throw new AppError(400,'Настройка предметов принимает true или false');
    const mechanicCategory=params.get('mechanicCategory');
    if(mechanicCategory!==null && (kind!=='mechanic' || !mechanicCategories.includes(mechanicCategory)))throw new AppError(400,'Неверный раздел механик или категория');
    const source = params.has('source') ? params.get('source').trim() : null;
    const spellClass = params.get('spellClass'), spellSubclass = params.get('spellSubclass');
    const component = params.get('component'), castingGroup = params.get('castingGroup'), movement = params.get('movement');
    const alignment = params.get('alignment');
    if (alignment !== null && (kind !== 'monster' || !alignmentFilters.has(alignment)))
      throw new AppError(400, 'Неверное мировоззрение или категория');
    const habitat = params.get('habitat');
    if (habitat !== null && (kind !== 'monster' || !habitatFilters.has(habitat)))
      throw new AppError(400, 'Неверная местность или категория');
    const namedNpc = params.get('namedNpc');
    if (namedNpc !== null && (kind !== 'monster' || namedNpc !== 'verified'))
      throw new AppError(400, 'Неверный фильтр именных НИП или категория');
    const language = params.get('language');
    const languageCandidates = monstersByLanguage.get(language);
    if (language !== null && (kind !== 'monster' || !languageCandidates))
      throw new AppError(400, 'Неверный язык или категория');
    const damageType = params.get('damageType');
    const damageCandidates = spellsByDamageType.get(damageType);
    if (damageType !== null && (kind !== 'spell' || !damageCandidates))
      throw new AppError(400, 'Неверный тип прямого урона или категория');
    const order = catalogOrder(kind, params.get('sort'));
    if (source !== null && (!source || source.length > 500)) throw new AppError(400, 'Неверный источник');
    if (spellClass !== null && (kind !== 'spell' || !spellsByClass.has(spellClass))) throw new AppError(400, 'Неверный класс или категория');
    const subclass = spellsBySubclass.get(spellSubclass);
    if (spellSubclass !== null && (kind !== 'spell' || !subclass || spellClass !== null && subclass.classId !== spellClass))
      throw new AppError(400, 'Неверный подкласс или класс');
    const components = component?.split(',') ?? [];
    if (component !== null && (kind !== 'spell' || components.some(part => !['V','S','M'].includes(part)) ||
      new Set(components).size !== components.length)) throw new AppError(400, 'Неверные компоненты или категория');
    if (castingGroup !== null && (kind !== 'spell' || !castingGroups.includes(castingGroup)))
      throw new AppError(400, 'Неверное время накладывания или категория');
    if (movement !== null && (kind !== 'monster' || !movementModes.includes(movement)))
      throw new AppError(400, 'Неверный способ передвижения или категория');
    const classSpells = subclass?.spells ?? spellsByClass.get(spellClass);
    const number = (key, fallback, max) => {
      const value = params.get(key);
      if (value === null) return fallback;
      if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value)) || Number(value) > max) throw new AppError(400, 'Неверная пагинация');
      return Number(value);
    };
    const limit = number('limit', 50, 100), offset = number('offset', 0, Number.MAX_SAFE_INTEGER);
    if (!limit) throw new AppError(400, 'Лимит должен быть больше нуля');
    const matchesKind = entry => kind === 'inventory' ? ['item','artifact'].includes(entry.kind) : !kind || entry.kind === kind;
    const eligible = all().filter(entry => matchesKind(entry)
      && (level === null || entry.spell?.level === Number(level))
      && (school === null || entry.spell?.school === school)
      && (ritual === null || entry.spell?.ritual === (ritual === 'true'))
      && (concentration === null || entry.spell?.concentration === (concentration === 'true'))
      && (challenge === null || entry.monster?.challenge === challenge)
      && (challengeMin === null || entry.monster && challengeNumber(entry.monster.challenge) >= challengeNumber(challengeMin))
      && (challengeMax === null || entry.monster && challengeNumber(entry.monster.challenge) <= challengeNumber(challengeMax))
      && (monsterType === null || entry.monster?.type === monsterType)
      && (size === null || entry.monster?.size === size)
      && (rarity === null || entry.item?.rarity === rarity)
      && (itemType === null || equipmentDetails(entry)?.type === itemType)
      && (attunement === null || equipmentDetails(entry)?.attunement === (attunement === 'true'))
      && (mechanicCategory === null || entry.mechanic?.category === mechanicCategory)
      && (source === null || entry.source.title === source)
      && (!classSpells || classSpells.has(entry.id) && isReviewedCatalogEntry(entry))
      && components.every(part => entry.spell?.components.includes(part))
      && (castingGroup === null || Casting.castingGroup(entry.spell) === castingGroup)
      && (movement === null || entry.monster?.speed[movement] > 0)
      && (namedNpc === null ? alignment === null || matchesAlignment(entry, alignment) : matchesNamedMonster(entry, alignment))
      && (habitat === null || matchesHabitat(entry, habitat))
      && (!languageCandidates || matchesReviewedPage(entry, languageIndex.sourceUrl, languageCandidates.get(entry.id)))
      && (!damageCandidates || matchesDamageType(entry, damageCandidates)));
    if (!q) {
      if (order) eligible.sort(order);
      return withRelatedHints({ entries: eligible.slice(offset, offset + limit), total: eligible.length, limit, offset });
    }

    const personal = preferredIds ?? preferred?.() ?? new Set();
    const rank = createSearchRank(q, scope === 'text');
    const aliasIds = kind === null || kind === 'spell' ? reviewedSpellSearchIds(q) : undefined;
    const matches = eligible.map(entry => ({
      entry,
      rank: aliasIds?.has(entry.id) && isReviewedCatalogEntry(entry) ? 0 : rank(entry),
    }))
      .filter(match => Number.isFinite(match.rank));
    matches.sort(({entry:a,rank:rankA},{entry:b,rank:rankB}) => order ? order(a,b) : rankA - rankB
      || Number(personal.has(b.id)) - Number(personal.has(a.id))
      || (a.spell?.level ?? 99) - (b.spell?.level ?? 99)
      || a.name.ru.localeCompare(b.name.ru, 'ru') || a.id.localeCompare(b.id));
    return withRelatedHints({ entries: matches.slice(offset, offset + limit).map(({entry}) => entry), total: matches.length, limit, offset });
  }
  function reviewedImport(request,apply=false) {
    const keys=apply?['bundle','version']:['bundle'];
    if(!request || typeof request!=='object' || Array.isArray(request) || Object.keys(request).length!==keys.length || keys.some(key=>!Object.hasOwn(request,key)))throw new AppError(422,'Неверные поля импорта');
    const entries=validateCatalog(request.bundle).sort((a,b)=>a.id.localeCompare(b.id,'en'));
    const bundle={schemaVersion:1,entries};
    const version=createHash('sha256').update(JSON.stringify(bundle)).digest('hex');
    if(apply&&request.version!==version)throw new AppError(409,'Состав файла отличается от предпросмотра');
    const report=importEntries(bundle,{apply});
    return {...report,version,records:entries.length,categories:Object.fromEntries(kinds.map(kind=>[kind,entries.filter(e=>e.kind===kind).length])),usage:Object.fromEntries(sourceUsages.map(usage=>[usage,entries.filter(e=>e.source.usage===usage).length])),sample:entries.slice(0,10).map(e=>({id:e.id,name:e.name,source:e.source}))};
  }
  function previewBundled() {
    const {bundle,version,categories,upgrades}=bundledCatalog();
    const report=importRecords(bundle,{upgrades});
    return {version,categories,total:bundle.entries.length,added:report.added,unchanged:report.unchanged,updated:report.updated||0,updates:report.updates||[],ruleset:'5e-2014',complete:false};
  }
  function installBundled(request) {
    const {bundle,version,upgrades}=bundledCatalog();validateBundledInstall(request,version);
    return {...importRecords(bundle,{apply:true,upgrades}),version};
  }
  function reviewedRelated(entry) {
    const referenceId=reviewedBacklinks.get(entry.id);
    if (!referenceId || entry.links.includes(referenceId) || !isReviewedCatalogEntry(entry)) return null;
    const row=db.prepare('SELECT entry_json FROM catalog_entries WHERE id=?').get(referenceId);
    if (!row) return null;
    const clarification=JSON.parse(row.entry_json);
    return canRead(clarification) && isReviewedCatalogEntry(clarification) && clarification.links.includes(entry.id) ? clarification : null;
  }
  function withRelatedHints(result) {
    const relatedHints=result.entries.filter(reviewedRelated).map(({id})=>id);
    return relatedHints.length ? {...result,relatedHints} : result;
  }
  function lookup(params) {
    if ([...params.keys()].some(key=>key!=='id' && key!=='reviewed') || params.getAll('id').length!==1) throw new AppError(400,'Нужен один ID материала');
    const reviewedOnly=params.has('reviewed');
    if (reviewedOnly && (params.getAll('reviewed').length!==1 || params.get('reviewed')!=='1')) throw new AppError(400,'reviewed должен быть единственным значением 1');
    const entryId=id(params.get('id'));
    const findEntry=db.prepare('SELECT entry_json FROM catalog_entries WHERE id=?');
    const row=findEntry.get(entryId);
    if(!row)throw new AppError(404,'Материал не найден');
    const entry=JSON.parse(row.entry_json);
    if (!canRead(entry) || (reviewedOnly && !isReviewedCatalogEntry(entry))) throw new AppError(404,'Материал не найден');
    const related=[];
    for (const link of entry.links) {
      const linked=findEntry.get(link);
      if (!linked) {
        if (reviewedOnly) continue;
        throw new AppError(409,'В каталоге отсутствует связанный материал');
      }
      const item=JSON.parse(linked.entry_json);
      if (!canRead(item) || (reviewedOnly && !isReviewedCatalogEntry(item))) {
        if (reviewedOnly) continue;
        throw new AppError(404,'Материал не найден');
      }
      related.push({id:item.id,kind:item.kind,name:item.name});
    }
    const clarification=reviewedRelated(entry);
    if (clarification) related.push({id:clarification.id,kind:clarification.kind,name:clarification.name});
    return {entry,related};
  }
  function spellInventory() {
    const {bundle,upgrades}=bundledCatalog();
    const prepared=new Map(validateCatalog(bundle).filter(e=>e.kind==='spell').map(e=>[e.id,e]));
    const installed=new Map(all().map(e=>[e.id,e]));
    return {ruleset:'5e-2014',scope:'SRD 5.1',sourceUrl:spellIndex.sourceUrl,entries:spellIndex.entries.map(e=>{
      const card=prepared.get(e.id), local=installed.get(e.id);
      return {...e,nameRu:card?.name.ru||null,status:!card?'missing':!local?'prepared':JSON.stringify(card)===JSON.stringify(local)?'installed':isKnownBundledUpgrade(local,card,upgrades)?'update-available':'conflict'};
    })};
  }
  function creatureInventory() {
    const {bundle,upgrades}=bundledCatalog();
    const prepared=new Map(validateCatalog(bundle).filter(e=>e.kind==='monster').map(e=>[e.id,e]));
    const installed=new Map(all().map(e=>[e.id,e]));
    return {ruleset:'5e-2014',scope:'Selected SRD 5.1 creature types',completeGameCatalog:false,sourceUrl:creatureTypeIndex.sourceUrl,entries:sourceCreatureSections.flatMap(section=>section.entries.map(row=>{
      const card=prepared.get(row.id),local=installed.get(row.id);
      return {...row,monsterType:section.monsterType,nameRu:card?.name.ru||null,status:!card?'missing':!local?'prepared':JSON.stringify(card)===JSON.stringify(local)?'installed':isKnownBundledUpgrade(local,card,upgrades)?'update-available':'conflict'};
    }))};
  }
  function coverage() {
    const entries = all();
    const indexed=new Set(spellIndex.entries.map(e=>e.id));
    const {bundle,upgrades}=bundledCatalog();
    const validated=validateCatalog(bundle);
    const prepared=validated.filter(e=>e.kind==='spell' && indexed.has(e.id));
    const installed=new Map(entries.map(e=>[e.id,e]));
    const exact=prepared.filter(e=>JSON.stringify(installed.get(e.id))===JSON.stringify(e));
    const byLevel=Array.from({length:10},(_,level)=>({level,expected:spellIndex.entries.filter(e=>e.level===level).length,prepared:prepared.filter(e=>e.spell.level===level).length,installed:exact.filter(e=>e.spell.level===level).length}));
    const upgradable=prepared.filter(e=>installed.has(e.id)&&isKnownBundledUpgrade(installed.get(e.id),e,upgrades)).length;
    const srd51Spells={expected:spellIndex.count,prepared:prepared.length,installed:exact.length,upgradable,sourceUrl:spellIndex.sourceUrl,byLevel};
    const srd51CreatureTypes=Object.fromEntries(sourceCreatureSections.map(section=>{
      const ids=new Set(section.entries.map(row=>row.id));
      const ready=validated.filter(e=>e.kind==='monster'&&e.monster?.type===section.monsterType&&ids.has(e.id));
      return [section.monsterType,{expected:section.expectedCount,prepared:ready.length,installed:ready.filter(e=>JSON.stringify(installed.get(e.id))===JSON.stringify(e)).length,sourceUrl:creatureTypeIndex.sourceUrl}];
    }));
    const filters = {
      sources: Object.fromEntries(['spell','monster','item','artifact'].map(kind => [kind,
        [...new Set(entries.filter(entry => entry.kind === kind).map(entry => entry.source.title))]
          .sort((a,b) => a.localeCompare(b, 'ru'))])),
      spellClassVariants,
      spellSubclasses: subclassLists.map(({id,classId,name}) => ({id,classId,name})),
      monsterLanguages: [...monstersByLanguage.keys()].sort(),
      monsterHabitats: [...habitatFilters].sort(),
      spellDamageTypes: [...spellsByDamageType.keys()].sort(),
    };
    return { ruleset: '5e-2014', complete: false, expectedTotal: null, total: entries.length, scopes:{srd51Spells,srd51CreatureTypes}, filters,
      categories: Object.fromEntries(kinds.map(kind => [kind, entries.filter(entry => entry.kind === kind).length])),
      referenceOnly: entries.filter(entry => entry.source.usage === 'reference-only').length,
      personal: entries.filter(entry => entry.source.usage === 'personal').length,
      openlyLicensed: entries.filter(entry => entry.source.usage === 'cc-by-4.0').length,
      structuredSpells: entries.filter(entry => entry.spell !== undefined).length,
      structuredItems: entries.filter(entry => entry.item !== undefined).length,
      structuredMonsters: entries.filter(entry => entry.monster !== undefined).length,
      structuredMechanics: entries.filter(entry => entry.mechanic !== undefined).length,
      structuredArtifacts: entries.filter(entry => entry.artifact !== undefined).length,
      gaps: ['Полная база не загружена; общее количество материалов не установлено.', 'Структуры заклинаний, предметов и существ частичные; действия и особенности остаются в тексте. Структура артефактов содержит только основные поля. Инвентарь и личный список заклинаний подключены; автоматические эффекты и применение состояний не реализованы.'] };
  }
  return { importEntries, search, coverage, spellInventory, creatureInventory, lookup, previewBundled, installBundled, reviewedImport };
}
