import {cartomancerAfterRest,cartomancerClasses,cartomancerFeatId,cartomancerSpellListClass,cartomancerSpellWarnings,cartomancerView,changeCartomancer,parseCartomancerPreview,validateCartomancerCommand} from './cartomancer.mjs';
import Casting from '../client/casting.js';
import Health from '../client/health.js';
import {adeptSpellViews,configureAdeptSpell,configureInitiateSpell,configureTouchedSpell,divinelyFavoredFeatId,dragonmarkFeatId,initiateSpellViews,
  initiateSpellReferences,initiateSpellWarnings,parseInitiateSpellPreview,strixhavenFeatId,touchedSpellViews,validateAdeptSpellCommand,
  validateInitiateSpellCommand,validateTouchedSpellCommand} from './feat-spell-choices.mjs';
import {configureHighSorcery,highSorceryFeatId,highSorceryView,restoreInactiveHighSorcery,validateHighSorceryCommand} from './high-sorcery.mjs';
import {configureRuneShaper,endRuneInscriptions,isRuneCounter,runeChoices,runeInscriptionsNeedRest,runeShaperId,validateRuneShaperCommand} from './rune-shaper.mjs';
import {advancementFeats,allocateFeatCounters,boundFeatOrigins,featCounterRecovery,featCounterRecoveryById,featRecoveryCounterIds,featCounterWriteEnabled,hasFeatCounterBinding,hasFeatCounterRest,featCounterMaxima,proficiencyCounterIds,recordFeatCounterMaximumOverrides,runeKnowledgeMaximum,featSourceEvent,verifyFeatCounters} from './class-feats.mjs';
import {classCheckBenefits} from './class-check-benefits.mjs';
import {classSaveBenefits} from './class-save-benefits.mjs';
import {rogueSkillView} from './class-rogue-expertise.mjs';
import {loreSkillView} from './class-bard-lore.mjs';
import {invocationRequiredSpellIds} from './class-invocation-sources.mjs';
import {unlimitedResourceViews} from './class-unlimited.mjs';
import {alwaysPreparedOrigins} from './class-subclass-prepared.mjs';
import {spellLearningMode} from './spell-learning.mjs';
import {boundSpellSlotCounterIds,recognizedSheetClass} from './class-progression.mjs';
import {buildAdvancementChange,validateAdvancementCommand,validateAdvancementSnapshot,buildResourceBinding,validateResourceBindingCommand} from './class-advancement.mjs';
import {checkAdvancementCompatibility,setupAdvancement,readAdvancement,persistAdvancement,markMulticlassStorage,writeAdvancementOrigin} from './class-advancement-store.mjs';
import {usesArtificerSpecialty,usesArtificerSpecialtyStep} from './multiclass-subclasses.mjs';
import {confirmSpecialtySpell,planSpecialtyPreparation,specialtySourceIdentity,usesExpandedSpecialtySpells} from './class-artificer-specialty-spells.mjs';
import {confirmLegacySubclassSpell,isLegacySubclassStepKey,planLegacySubclassStep,usesLegacySubclassSteps} from './multiclass-subclass-progression.mjs';
import {isNativeSubclassSourceKey,planNativeSubclassSpells,usesNativeSubclassSteps,usesReviewedFighterRogueChoices} from './multiclass-native-subclass.mjs';
import {usesThirdCasterCantripLearning,usesThirdCasterSpellLearning} from './multiclass-class-learning.mjs';
import {expandedWizardBookScope,usesExpandedWizardBooks,wizardBookMarks} from './multiclass-wizard-learning.mjs';
import {isNativeLandCantripKey,planNativeLandCantrip,usesNativeLandSteps,usesNativeUnderdark} from './multiclass-native-land.mjs';
import {setupMulticlassProfiles,readMulticlassGraph,hasMulticlassProfile,writeMulticlassGraph,writeMulticlassSpellSource,writeMulticlassSpellAgreement,writeMulticlassSlotBinding,replaceMulticlassBaseline,writeMulticlassRaise,readMulticlassRaiseReceipt,writeArcaneRecovery,readArcaneRecoveryReceipt,writeNaturalRecovery,readNaturalRecoveryReceipt} from './multiclass-profile-store.mjs';
import {confirmedClassRows,displayClassRows,projectMulticlassPreview,projectMulticlassProfile} from './multiclass-preview.mjs';
import {validateMulticlassLegacyLink,buildLegacyMulticlassGraph,legacyMulticlassClassKey,confirmedSingleClassKey,evidenceForLinkedLegacyRaise} from './multiclass-legacy-link.mjs';
import {validateMulticlassRaise,buildMulticlassRaise} from './multiclass-raise.mjs';
import {validateMulticlassEnter,buildMulticlassEnter} from './multiclass-enter.mjs';
import {firstReviewedEntry,sheetForLegacyEvidence} from './multiclass-legacy-evidence.mjs';
import {projectMulticlassCast,verifyArcanumCounterChoice,verifyMulticlassCast} from './multiclass-casting.mjs';
import {projectMulticlassArmorClass} from './multiclass-armor-class.mjs';
import {projectMulticlassRest,validateMulticlassRest,restCharacterSheet,multiclassRestReceipt} from './multiclass-rest.mjs';
import {applyArcaneRecovery,arcaneRecoveryHistoryLimit} from './multiclass-arcane-recovery.mjs';
import {applyNaturalRecovery,naturalRecoveryHistoryLimit,prepareNativeNaturalRecovery,usesNativeNaturalRecovery} from './multiclass-natural-recovery.mjs';
import {baselineGraph,isEditableMulticlassBaseline,validateMulticlassBaseline} from './multiclass-baseline.mjs';
import {confirmSlotBinding,slotBindingChoices,multiclassSlotWarnings,readSlotCounterReconciliation,reconcileSlotCounter,validateMulticlassSlotBinding} from './multiclass-slot-binding.mjs';
import {classSpellSourceKey,checkMulticlassSpellSettings,prepareMulticlassSpellAgreement,projectClassSpellSettings,
 usesArchetypeSchoolAgreements,usesArchetypeSourceAgreements,usesSpellListAgreements,usesWarlockListAgreements,validateMulticlassSpellSettings} from './multiclass-spell-settings.mjs';
import {multiclassTransferApp,multiclassCatalogRoots,multiclassTransferPackage,parseMulticlassTransfer,reviewNeedsClassLearningFormat,validateMulticlassEventReview} from './multiclass-transfer.mjs';
import {validateResourceCommand,applyResourceCommand} from './resource-operations.mjs';
import {setupResourceHistory,recordResource,inverseResource,historyDetail,independentResourcesSince,resourceReceipt} from './resource-history.mjs';
import {setupCharacterSheets,readCharacterSheet,validateSheetCommand,saveCharacterSheet,validateCounterCommand,changeCharacterCounter} from './character-sheet.mjs';
import {setupCharacterStats,readCharacterStats,validateStatsCommand,saveCharacterStats} from './character-stats.mjs';
import {setupCharacterBiography,readCharacterBiography,validateBiographyCommand,writeBiographyField} from './character-biography.mjs';
import { setupViews, ensureView } from './views.mjs';
import { createAccess, createUserReader, createUserWriter } from './access.mjs';
import { createAuthentication } from './authentication.mjs';
import {createPersonalArtAccess} from './personal-art-access.mjs';
import {gameArtPackage,validateGameArtPackage} from './game-art-package.mjs';
import { validateCharacterCreate, createCharacter } from './characters.mjs';
import ProfileRules from '../client/profile-rules.js';
import { setupProposals, readProposals, validateProposalCreate, validateProposalDecision, createProposal, decideProposal } from './proposals.mjs';
import { setupPlaces, readPlaces, validatePlaceCommand, savePlace } from './places.mjs';
import {
  setupCampaignPeople, listCampaignPeople, readCampaignPerson, readCampaignPersonHistory,
  validateCampaignPersonCommand, saveCampaignPerson, assertCampaignPeopleExportable,
} from './campaign-people.mjs';
import { setupQuests, readQuests, validateQuestCommand, saveQuest } from './quests.mjs';
import { setupSpellbook, readSpellbook, validateSpellCommand, setSpell, addLevelLearningCards } from './spellbook.mjs';
import { validateTransfer, importTransfer } from './transfer.mjs';
import {
  campaignMemoryApp, campaignMemoryPackage, validateCampaignMemoryPackage, prepareCampaignArchives, importCampaignMemory,
} from './campaign-memory-transfer.mjs';
import { DatabaseSync, backup } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { AppError, seed, validateState } from './state.mjs';
import CoinWallet from '../client/coin-wallet.js';
import { createCatalog, isKnownBundledUpgrade, isReviewedBaseClassSpell, isReviewedCatalogEntry, reviewedCatalogClosure } from './catalog.mjs';
import { validateChargeCommand, changeCharges, setupInventory, validateInventoryQuantity, readInventory, addInventory, removeInventory, validateInventoryUndo, undoInventory, requiresChargeV15, hasChargeV15Data } from './inventory.mjs';
import { setupSessions, validateSession, startSession, listSessions, readSession } from './sessions.mjs';
import { migrateEntities, readEntities, writeEntities, joinState, contextIds, createGame, selectGame, listGames } from './entities.mjs';

const profileUpgradePending = () => new AppError(409, 'Эта операция станет доступна после завершения обновления формата профилей.');

function checkProfileWriteCompatibility(db) {
  if(hasChargeV15Data(db))throw new Error('В базе есть заряды формата v15. Режим записи v14 не может её открыть.');
  const tables = [
    ['character_stats', 'stats', readCharacterStats],
    ['character_sheets', 'sheet', readCharacterSheet],
  ];
  const tableExists = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?");
  if(tableExists.get('characters')&&db.prepare("SELECT 1 FROM characters WHERE json_type(data_json,'$.coins') IS NOT NULL LIMIT 1").get()){
    throw new Error('В базе есть остатки монет. Режим записи v14 не может её открыть.');
  }
  for (const [table, field, readProfile] of tables) {
    if (!tableExists.get(table)) continue;
    for (const {character_id} of db.prepare(`SELECT character_id FROM ${table}`).iterate()) {
      if (ProfileRules.requiresV15({[field]: readProfile(db, character_id)})) {
        throw new Error('В базе есть профили формата v15. Режим записи v14 не может её открыть.');
      }
    }
  }
}

export function openStore(filename, {classAdvancement=false, profileWriteFormat=15, campaignPeople=false, coinWalletWrites=false,featWrites=false,featCounterWrites=false,featLimitWrites=featCounterWrites&&profileWriteFormat===15,fadeAwayCounterWrites=false,woodElfCounterWrites=false,telepathicCounterWrites=false,chromaticDragonCounterWrites=false,secondChanceCounterWrites=false,dragonGiftCounterWrites=false,ancestryMagicCounterWrites=false,planarFeatCounterWrites=false,solamniaCounterWrites=false,bigbyCounterWrites=false,planarUtilityCounterWrites=false,dragonlanceMagicCounterWrites=false,spellFeatCounterWrites=false,abilityFeatCounterWrites=false,runeShaperCounterWrites=false,runeLoadoutWrites=false,highSorceryWrites=false,adeptSpellWrites=false,cartomancerWrites=false,touchedSpellWrites=false,initiateSpellWrites=false,dragonmarkSpellWrites=false,strixhavenSpellWrites=false,divinelyFavoredSpellWrites=false,multiclassRead=false,multiclassWrites=false}={}) {
  if(typeof featLimitWrites!=='boolean'||featLimitWrites&&(!featCounterWrites||profileWriteFormat!==15))
    throw new AppError(422,'Согласования лимитов требуют счётчиков черт и профиль v15');
  if(typeof coinWalletWrites!=='boolean')throw new AppError(422,'Неверный режим записи номиналов');
  if(typeof campaignPeople!=='boolean')throw new AppError(422,'Неверный режим картотеки кампании');
  if(typeof featWrites!=='boolean'||featWrites&&!classAdvancement)throw new AppError(422,'Выбор черт требует включённого повышения уровня');
  if(typeof featCounterWrites!=='boolean'||featCounterWrites&&!featWrites)throw new AppError(422,'Запись счётчиков черт требует включённого выбора черт');
  if(typeof fadeAwayCounterWrites!=='boolean'||fadeAwayCounterWrites&&!featCounterWrites)throw new AppError(422,'Запись «Исчезновения» требует включённых счётчиков черт');
  if(typeof woodElfCounterWrites!=='boolean'||woodElfCounterWrites&&!featCounterWrites)throw new AppError(422,'Запись «Магии лесных эльфов» требует включённых счётчиков черт');
  if(typeof telepathicCounterWrites!=='boolean'||telepathicCounterWrites&&!featCounterWrites)throw new AppError(422,'Запись запаса «Телепата» требует включённых счётчиков черт');
  if(typeof chromaticDragonCounterWrites!=='boolean'||chromaticDragonCounterWrites&&!featCounterWrites)throw new AppError(422,'Запись «Дара цветного дракона» требует включённых счётчиков черт');
  if(typeof secondChanceCounterWrites!=='boolean'||secondChanceCounterWrites&&!featCounterWrites)throw new AppError(422,'Запись «Второго шанса» требует включённых счётчиков черт');
  if(typeof dragonGiftCounterWrites!=='boolean'||dragonGiftCounterWrites&&!featCounterWrites)throw new AppError(422,'Запись запасов самоцветного и металлического даров требует включённых счётчиков черт');
  if(typeof ancestryMagicCounterWrites!=='boolean'||ancestryMagicCounterWrites&&!featCounterWrites)throw new AppError(422,'Запись запасов расовых магических черт требует включённых счётчиков черт');
  if(typeof solamniaCounterWrites!=='boolean'||solamniaCounterWrites&&!featCounterWrites)throw new AppError(422,'Запись запасов черт Соламнии требует включённых счётчиков черт');
  if(typeof bigbyCounterWrites!=='boolean'||bigbyCounterWrites&&!featCounterWrites)throw new AppError(422,'Запись запасов черт Bigby требует включённых счётчиков черт');
  if(typeof planarUtilityCounterWrites!=='boolean'||planarUtilityCounterWrites&&!featCounterWrites)throw new AppError(422,'Запись запасов планарных применений требует включённых счётчиков черт');
  if(typeof dragonlanceMagicCounterWrites!=='boolean'||dragonlanceMagicCounterWrites&&!featCounterWrites)throw new AppError(422,'Запись запасов магических черт Dragonlance требует включённых счётчиков черт');
  if(typeof spellFeatCounterWrites!=='boolean'||spellFeatCounterWrites&&!featCounterWrites)throw new AppError(422,'Запись запасов применений заклинательных черт требует включённых счётчиков черт');
  if(typeof abilityFeatCounterWrites!=='boolean'||abilityFeatCounterWrites&&!featCounterWrites)throw new AppError(422,'Запись запасов умений черт требует включённых счётчиков черт');
  if(typeof dragonmarkSpellWrites!=='boolean'||dragonmarkSpellWrites&&(!spellFeatCounterWrites||profileWriteFormat!==15))
    throw new AppError(422,'Выбор заклинания метки требует запасы заклинательных черт и формат записи 15');
  if(typeof strixhavenSpellWrites!=='boolean'||strixhavenSpellWrites&&(!spellFeatCounterWrites||profileWriteFormat!==15))
    throw new AppError(422,'Выбор заклинания Стриксхейвена требует запасы заклинательных черт и формат записи 15');
  if(typeof divinelyFavoredSpellWrites!=='boolean'||divinelyFavoredSpellWrites&&(!dragonlanceMagicCounterWrites||profileWriteFormat!==15))
    throw new AppError(422,'Выбор заклинания Любимца богов требует запасы магии Саги о Копье и формат записи 15');
  const initiateWriteFlags=new Map([
    [dragonmarkFeatId,dragonmarkSpellWrites],[strixhavenFeatId,strixhavenSpellWrites],[divinelyFavoredFeatId,divinelyFavoredSpellWrites],
  ]);
  const canWriteInitiateSpell=featId=>initiateWriteFlags.get(featId)??initiateSpellWrites;
  if(typeof initiateSpellWrites!=='boolean'||initiateSpellWrites&&(!spellFeatCounterWrites||profileWriteFormat!==15))
    throw new AppError(422,'Выбор заклинаний Посвящённого требует формата записи 15 и запасов заклинательных черт');
  if(typeof touchedSpellWrites!=='boolean'||touchedSpellWrites&&(!spellFeatCounterWrites||profileWriteFormat!==15))
    throw new AppError(422,'Выбор заклинаний черт Таши требует формата записи 15 и запасов заклинательных черт');
  if(typeof cartomancerWrites!=='boolean'||cartomancerWrites&&(!featWrites||profileWriteFormat!==15))
    throw new AppError(422,'Запись карт Картоманта требует выбора черт и формата записи 15');
  if(typeof adeptSpellWrites!=='boolean'||adeptSpellWrites&&(!dragonlanceMagicCounterWrites||profileWriteFormat!==15))
    throw new AppError(422,'Выбор заклинаний Адепта требует формата записи 15 и счётчиков Dragonlance');
  if(typeof highSorceryWrites!=='boolean'||highSorceryWrites&&(!featCounterWrites||profileWriteFormat!==15))
    throw new AppError(422,'Запись Высшего волшебства требует счётчиков черт и формата записи 15');
  if(typeof runeLoadoutWrites!=='boolean'||runeLoadoutWrites&&(!runeShaperCounterWrites||profileWriteFormat!==15))throw new AppError(422,'Запись рун требует счётчиков Ваятеля рун и формата записи 15');
  if(typeof runeShaperCounterWrites!=='boolean'||runeShaperCounterWrites&&!featCounterWrites)throw new AppError(422,'Запись запасов применений Ваятеля рун требует включённых счётчиков черт');
  if(typeof planarFeatCounterWrites!=='boolean'||planarFeatCounterWrites&&!featCounterWrites)throw new AppError(422,'Запись запасов планарных черт требует включённых счётчиков черт');
  if(typeof classAdvancement!=='boolean')throw new AppError(422,'Неверный режим повышения уровня');
  if(typeof multiclassRead!=='boolean'||multiclassRead&&(!classAdvancement||profileWriteFormat!==15)) {
    throw new AppError(422,'Мультиклассовое чтение требует повышения уровня и формата v15');
  }
  if(typeof multiclassWrites!=='boolean'||multiclassWrites&&!multiclassRead) {
    throw new AppError(422,'Запись мультиклассов требует включённого чтения');
  }
  if (![14, 15].includes(profileWriteFormat)) throw new AppError(422, 'Формат записи профилей: 14 или 15');
  if (campaignPeople && profileWriteFormat!==15) throw new AppError(422,'Перенос картотеки требует формат v15');
  if (filename !== ':memory:') mkdirSync(path.dirname(filename), { recursive: true });
  const db = new DatabaseSync(filename);
  try {
    checkAdvancementCompatibility(db, {enabled:classAdvancement,multiclassRead});
    if (profileWriteFormat === 14) checkProfileWriteCompatibility(db);
  } catch (error) {
    db.close();
    throw error;
  }
  db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');
  db.exec(`
    CREATE TABLE IF NOT EXISTS workspace (
      id INTEGER PRIMARY KEY CHECK(id=1), schema_version INTEGER NOT NULL,
      revision INTEGER NOT NULL, state_json TEXT NOT NULL, updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS changes (
      mutation_id TEXT PRIMARY KEY, revision INTEGER NOT NULL UNIQUE,
      request_hash TEXT NOT NULL, label TEXT NOT NULL,
      before_json TEXT NOT NULL, after_json TEXT NOT NULL, created_at TEXT NOT NULL
    );
  `);
  db.prepare('INSERT OR IGNORE INTO workspace VALUES (1, 1, 0, ?, ?)').run(JSON.stringify(seed), new Date().toISOString());
  if (![1, 2].includes(db.prepare('SELECT schema_version FROM workspace').get().schema_version)) {
    db.close(); throw new Error('Версия базы не поддерживается. Нужна миграция; база не изменена.');
  }
  try { migrateEntities(db); } catch (error) { db.close(); throw error; }
  setupSessions(db);
  setupViews(db);
  let access;
  try { access = createAccess(db); } catch(error) { db.close(); throw error; }
  const catalog = createCatalog(db);
  setupInventory(db);
  setupSpellbook(db);
  setupCharacterStats(db);
  setupCharacterBiography(db);
  setupCharacterSheets(db);
  if(classAdvancement)try{setupAdvancement(db,{multiclassRead});}catch(error){db.close();throw error;}
  if(multiclassRead)try{setupMulticlassProfiles(db);}catch(error){db.close();throw error;}
  setupResourceHistory(db);
  setupQuests(db);
  setupPlaces(db);
  if(campaignPeople)try{setupCampaignPeople(db);}catch(error){db.close();throw error;}
  setupProposals(db);
  db.exec(`CREATE TABLE IF NOT EXISTS context_changes (
    mutation_id TEXT PRIMARY KEY REFERENCES changes(mutation_id),
    operation TEXT NOT NULL, before_json TEXT NOT NULL, after_json TEXT NOT NULL
  )`);
  function createView(viewId, authorize = () => {}, authorizeMutation = () => {}, personalArt, userId) {
  function projectSnapshot(project) {
    db.exec('BEGIN');
    try {
      const value = project(read());
      db.exec('COMMIT');
      return value;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }
  function projectCampaignPeople(project) {
    if (!campaignPeople) throw new AppError(403, 'Картотека кампании ещё не включена');
    return projectSnapshot(project);
  }
  // During rollout the rollback reader may carry existing notes through edits.
  // Do not introduce a key the preceding release cannot read, even by import.
  function checkLimitWrite(sheet, previous=null, classFeats=[]) {
    const rows=ProfileRules.limitAgreements(sheet);
    const saved=ProfileRules.limitAgreements(previous);
    if(!rows.length&&!saved.length)return;
    const additions=rows.filter(row=>!saved.some(old=>isDeepStrictEqual(row,old)));
    if(!featLimitWrites){
      const retained=ProfileRules.limitAgreements(ProfileRules.reconcile({
        sheet:{...sheet,counters:sheet?.counters??[],ruleAcknowledgements:saved},
      }).sheet);
      if(additions.length||rows.length!==retained.length)throw profileUpgradePending();
    }else if(previous&&additions.length){
      const active=ProfileRules.warnings({sheet,featCounterMaxima:featCounterMaxima(classFeats,sheet.level)});
      if(additions.some(row=>!active.some(item=>item.key===row.key&&item.acknowledged)))
        throw new AppError(409,'Обычный максимум изменился. Проверь согласование ещё раз.');
    }
  }
  function requireCompatibleBiographyExport(current) {
    if(current.characterSheet?.runeShaper||current.characterSheet?.highSorcery||current.characterSheet?.adeptSpells||current.characterSheet?.touchedSpells||current.characterSheet?.initiateSpells||current.characterSheet?.cartomancer)
      throw new AppError(409,'Выборы черт требуют экспорт игры v17.');
    if(current.characterSheet?.dragonbornBreath)throw new AppError(409,'Привязка оружия дыхания требует экспорт v17.');
    if(Object.keys(current.characterBiography).length)throw new AppError(409,'Текстовые блоки сохранены. Полная копия требует экспорт игры v17.');
  }
  function read() {
    authorize();
    const context = readEntities(db, viewId);
    const session = readSession(db, context.session.id);
    const characterSheet = readCharacterSheet(db, context.character.id);
    const characterStats=readCharacterStats(db,context.character.id);
    const spellbook=readSpellbook(db,context.character.id);
    const advancement = classAdvancement ? readAdvancement(db, context.character.id) : null;
    const storedClassGraph=multiclassRead&&hasMulticlassProfile(db,context.character.id)?
      readMulticlassGraph(db,context.character.id):null;
    // The root view also checks stored feat ownership, but only a user view projects the class graph.
    verifyFeatCounters(advancement,storedClassGraph,characterSheet,409);
    const classGraph=userId?storedClassGraph:null;
    const classFeats=advancementFeats(advancement,classGraph);
    const cartomancer=featSourceEvent(advancement,classGraph,cartomancerFeatId)?
      cartomancerView(characterSheet,cartomancerClassEvidence({advancement,characterSheet},classGraph),
        cartomancerWrites,lookupReviewedSpell,cartomancerSpellFacts):null;
    const recoveryById=featCounterRecoveryById(classFeats);
    const adeptSpells=adeptSpellViews(classFeats,characterSheet,adeptSpellWrites,lookupReviewedSpell,recoveryById);
    const touchedSpells=touchedSpellViews(classFeats,characterSheet,touchedSpellWrites,lookupReviewedSpell,recoveryById);
    const initiateSpells=initiateSpellViews(classFeats,characterSheet,canWriteInitiateSpell,lookupReviewedSpell,recoveryById);
    const highSorcery=featSourceEvent(advancement,classGraph,highSorceryFeatId)?
      highSorceryView(characterSheet,highSorceryWrites):null;
    const runeSource=featSourceEvent(advancement,classGraph,runeShaperId);
    const {ability=null,known=[],inscribed=[]}=characterSheet?.runeShaper??{};
    const runeShaper=runeSource?{writable:runeLoadoutWrites,maximum:runeKnowledgeMaximum(characterSheet?.level),
      ability,known,inscribed,hasInscriptions:runeInscriptionsNeedRest(characterSheet?.runeShaper),choices:runeChoices,counterIds:characterSheet?.counters.filter(isRuneCounter).map(row=>row.id)??[]}:null;
    const maxima=featCounterMaxima(classFeats,characterSheet?.level);
    const proficiencyFeatCounterIds=[...proficiencyCounterIds(classFeats)];
    const initiativeFeatCounterIds=featRecoveryCounterIds(classFeats,'initiative');
    const evidence={advancement,characterSheet,characterStats,spellbook};
    const multiclassProfile=classGraph&&projectMulticlassProfile(classGraph,evidence,lookupSpellForAdvancement);
    const confirmedRows=multiclassProfile?.classes.every(row=>row.confirmed===1&&row.classId);
    const levelsMatch=confirmedRows&&multiclassProfile.classes.reduce((sum,row)=>sum+row.level,0)===characterSheet?.level;
    const requiresLevelReview=confirmedRows&&!levelsMatch&&characterSheet&&!advancement&&
      classGraph.classes.length>1&&!classGraph.subclasses?.length&&isEditableMulticlassBaseline(classGraph);
    const slotWarnings=multiclassProfile?multiclassSlotWarnings(evidence,classGraph):[];
    const slotChoices=multiclassWrites&&userId&&levelsMatch&&classGraph.classes.length>1?slotBindingChoices(evidence,classGraph):[];
    const bookMarks=multiclassWrites&&userId&&levelsMatch?wizardBookMarks(classGraph):[];
    const spellSettings=multiclassProfile?projectClassSpellSettings(evidence,classGraph):null;
    const skillLevel=multiclassProfile?.entryTraining.length?characterSheet?.level:advancement?.level;
    const spellLearning = advancement ? spellLearningMode({classId:advancement.classId}) : characterSheet ? spellLearningMode({manual:true,selectedMode:characterSheet.spellLearning}) : spellLearningMode({classId:"bard"});
    return { schemaVersion: 1, revision: context.revision, updatedAt: context.updatedAt, context: contextIds(context),
      session: { name: session.name, playedOn: session.playedOn }, sessionNumber: session.number,
      spellbook,
      characterStats,
      characterBiography:readCharacterBiography(db,context.character.id),
      profileRuleWarnings:ProfileRules.warnings({stats:characterStats,sheet:characterSheet,featCounterMaxima:maxima}),
      characterSheet, spellLearning, classSaveBenefits:classSaveBenefits(advancement),classCheckBenefits:classCheckBenefits(advancement),classSkills:advancement?.version===17?rogueSkillView(advancement.rogueSkills,{classId:advancement.classId,level:advancement.level,characterLevel:skillLevel,abilities:characterStats.abilities}):loreSkillView(advancement,characterStats,skillLevel),alwaysPreparedSpellIds:alwaysPreparedOrigins(advancement).map(o=>o.catalogId),unlimitedResources:unlimitedResourceViews(advancement),classGrantedSpellIds:[13,14,15].includes(advancement?.version)?[...new Set([...advancement.spells.map(o=>o.catalogId),...(advancement.version===14?invocationRequiredSpellIds(advancement):[]),...(advancement.version===15?advancement.lore.secrets?.spellIds||[]:[])])]:[11,12].includes(advancement?.version)?[advancement.subclass.bonusCantrip.catalogId]:[],
      ...(classFeats.length?{classFeats}:{}),
      ...(runeShaper?{runeShaper}:{}),
      ...(highSorcery?{highSorcery}:{}),
      ...(cartomancer?{cartomancer}:{}),
      ...(adeptSpells.length?{adeptSpells}:{}),
      ...(touchedSpells.length?{touchedSpells}:{}),
      ...(initiateSpells.length?{initiateSpells}:{}),
      ...(maxima.length?{featCounterMaxima:maxima,...(featLimitWrites?{featLimitWritesEnabled:true}:{})}:{}),
      ...(proficiencyFeatCounterIds.length?{proficiencyFeatCounterIds}:{}),
      ...(multiclassProfile?{multiclassClassLabel:levelsMatch
        ?displayClassRows(multiclassProfile,characterSheet?.className).map(row=>recognizedSheetClass(row.classId).name+' '+row.level).join(' / '):null,
        multiclassProfile:{...multiclassProfile,...(requiresLevelReview?{requiresLevelReview:true}:{}),...(slotWarnings.length?{slotWarnings}:{}),
        ...(slotChoices.length?{slotChoices}:{}),
        ...(bookMarks.length?{wizardBookMarks:bookMarks}:{}),
        ...(spellSettings.warnings.length?{spellWarnings:spellSettings.warnings}:{}),
        ...(spellSettings.preparation.length?{spellPreparation:spellSettings.preparation}:{}),
        ...(spellSettings.knowledge.length?{spellKnowledge:spellSettings.knowledge}:{}),
        ...(spellSettings.agreements.length?{spellAgreements:spellSettings.agreements}:{})}}:{}),
      ...(featWrites?{advancementFeatsEnabled:true}:{}),
      ...(featCounterWrites?{advancementFeatCounterWritesEnabled:true}:{}),
      ...(fadeAwayCounterWrites?{advancementFadeAwayCounterWritesEnabled:true}:{}),
      ...(woodElfCounterWrites?{advancementWoodElfCountersWriteEnabled:true}:{}),
      ...(telepathicCounterWrites?{advancementTelepathicCounterWritesEnabled:true}:{}),
      ...(chromaticDragonCounterWrites?{advancementChromaticDragonCounterWritesEnabled:true}:{}),
      ...(secondChanceCounterWrites?{advancementSecondChanceCounterWritesEnabled:true}:{}),
      ...(dragonGiftCounterWrites?{advancementDragonGiftCounterWritesEnabled:true}:{}),
      ...(ancestryMagicCounterWrites?{advancementAncestryMagicCounterWritesEnabled:true}:{}),
      ...(solamniaCounterWrites?{advancementSolamniaCounterWritesEnabled:true}:{}),
      ...(bigbyCounterWrites?{advancementBigbyCounterWritesEnabled:true}:{}),
      ...(planarUtilityCounterWrites?{advancementPlanarUtilityCounterWritesEnabled:true}:{}),
      ...(dragonlanceMagicCounterWrites?{advancementDragonlanceMagicCounterWritesEnabled:true}:{}),
      ...(spellFeatCounterWrites?{advancementSpellFeatCounterWritesEnabled:true}:{}),
      ...(abilityFeatCounterWrites?{advancementAbilityFeatCounterWritesEnabled:true}:{}),
      ...(runeShaperCounterWrites?{advancementRuneShaperCounterWritesEnabled:true}:{}),
      ...(planarFeatCounterWrites?{advancementPlanarFeatCounterWritesEnabled:true}:{}),
      ...((hasFeatCounterRest(classFeats,'short-rest')||ProfileRules.dragonbornBreathCounter(characterSheet))?{featShortRestAvailable:true}:{}),
      ...(initiativeFeatCounterIds.length?{initiativeFeatCounterIds}:{}),
      ...(classAdvancement?{advancement,spellSlotCounterIds:boundSpellSlotCounterIds(advancement)}:{}),
      state: joinState({ campaign: context.campaign.data, character: context.character.data, session: context.session.data }) };
  }
  function cartomancerClassEvidence(snapshot,graph){
    return cartomancerClasses(snapshot.advancement,graph?confirmedClassRows(snapshot,graph):[]);
  }
  function lookupReviewedSpell(id){
    const entry=lookupSpellForAdvancement(id);
    return entry?.kind==='spell'&&isReviewedCatalogEntry(entry)?entry:null;
  }
  function cartomancerSpellFacts(entry,classId){
    return {circle:entry.spell.level,action:Casting.castingGroup(entry.spell)==='action',
      inClass:isReviewedBaseClassSpell(classId,entry.id)};
  }
  function lookupSpellForAdvancement(key){
    try{return catalog.lookup(new URLSearchParams({id:key})).entry;}
    catch(error){
      // A linked card can be incomplete even when its own catalog row exists.
      if(error.status!==404&&error.status!==409)throw error;
      return null;
    }
  }
  function saveLearningCards(id,mutationId,learning){
    addLevelLearningCards(db,id,learning.flatMap(step=>step.addCards),mutationId);
    for(const step of learning){
      if(step.removeSource){
        const source=step.removeSource;
        writeMulticlassSpellAgreement(db,id,source,null);
        writeMulticlassSpellSource(db,id,{...source,state:null});
      }
      for(const source of step.addSources)writeMulticlassSpellSource(db,id,source);
    }
  }
  function learningSnapshot(current,learning){
    return {...current,spellbook:[...current.spellbook,...learning.flatMap(step=>step.addCards)
      .map(entry=>({catalogId:entry.id,entry}))]};
  }
  function recordNativeSubclassLearning(current,graph,change,learning){
    const landChoice=change.review.nativeLandChoice;
    const steps=[
      ['nativeSubclassSpells',snapshot=>planNativeSubclassSpells(snapshot,graph,change.event,lookupSpellForAdvancement,landChoice)],
      ['nativeLandCantrip',snapshot=>planNativeLandCantrip(snapshot,graph,change.event,landChoice,lookupSpellForAdvancement)],
    ];
    for(const [field,plan] of steps){
      const step=plan(learningSnapshot(current,learning));
      if(!step)continue;
      graph.spells.push(...step.addSources);
      change.review[field]=step.review;
      learning.push(step);
    }
  }
  function verifyStoredClass(current,{sheet=current.characterSheet,stats=current.characterStats,
    spellbook=current.spellbook,graph}={}) {
    if(!current.advancement)return;
    const id=current.context.characterId;
    const evidenceGraph=graph??(hasMulticlassProfile(db,id)&&readMulticlassGraph(db,id));
    const evidenceSheet=sheetForLegacyEvidence(current.advancement,sheet,evidenceGraph);
    return validateAdvancementSnapshot(current.advancement,evidenceSheet,stats,spellbook);
  }
  function exportActive(version = 2) {
    const withArt=version==='with-art';
    const withMemory=version==='campaign-memory';
    const withMulticlass=version==='with-multiclass';
    if(withMulticlass&&(!multiclassRead||!userId))throw new AppError(403,'Перенос мультиклассов не включён');
    if(withMulticlass)version=16;
    if(withMemory&&!campaignPeople)throw new AppError(403,'Перенос картотеки не включён');
    if(withMemory)version=15;
    if(withArt&&!personalArt)throw new AppError(403,'Перенос личных изображений не включён');
    if(withArt)version=classAdvancement?13:12;
    db.exec('BEGIN');
    try {
      const current = read();
      const structured=hasMulticlassProfile(db,current.context.characterId);
      if(structured&&!withMulticlass)throw new AppError(409,'Структурированные уровни требуют совместимый экспорт игры');
      if(withMulticlass&&!structured)throw new AppError(409,'У героя нет структурированной истории для переноса');
      const classGraph=withMulticlass?readMulticlassGraph(db,current.context.characterId):null;
      if(!withMemory)assertCampaignPeopleExportable(db, current.context.campaignId);
      if(withArt&&current.state.conditions!==undefined)version=14;
      const inventory=readInventory(db,current.context.characterId);
      const advisory=ProfileRules.requiresV15({stats:current.characterStats,sheet:current.characterSheet}),chargeAdvisory=inventory.some(requiresChargeV15);
      if(withArt&&(advisory||chargeAdvisory))version=15;
      if((withArt||withMemory)&&current.state.coins)version=16;
      const featCounters=current.characterSheet?.runeShaper||current.characterSheet?.highSorcery||
        current.characterSheet?.adeptSpells||current.characterSheet?.touchedSpells||current.characterSheet?.initiateSpells||current.characterSheet?.cartomancer||current.classFeats?.some(hasFeatCounterBinding);
      const breathBinding=current.characterSheet?.dragonbornBreath;
      if((withArt||withMemory||withMulticlass)&&(Object.keys(current.characterBiography).length||featCounters||breathBinding))version=17;
      if(version<17&&breathBinding)throw new AppError(409,'Привязка оружия дыхания требует экспорт v17');
      if(version<17&&featCounters)throw new AppError(409,'Счётчики черт требуют экспорт v17');
      verifyFeatCounters(current.advancement,classGraph,current.characterSheet,409);
      if(version<17&&Object.keys(current.characterBiography).length)throw new AppError(409,'Текстовые блоки персонажа требуют экспорт v17');
      if(current.state.coins&&version<16)throw new AppError(409,'Остатки монет требуют экспорт v16');
      if (version >= 15 && profileWriteFormat === 14) throw profileUpgradePending();
      if(advisory&&version<15)throw new AppError(409,'Ручные отклонения и согласования требуют экспорт v15');
      if(current.state.conditions!==undefined&&version<14)throw new AppError(409,'Состояния требуют экспорт v14');
      if(current.advancement&&version<13)throw new AppError(409,'Повышение уровня требует экспорт v13 или полную SQLite-копию');
      verifyStoredClass(current,{graph:classGraph});
      const splitLegacy=current.advancement&&firstReviewedEntry(classGraph);
      if(!personalArt&&db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='personal_art_versions'").get()){
        const hasArt=db.prepare(`SELECT 1 FROM personal_art_versions v WHERE character_id=? ${userId?'AND user_id=?':''} AND master IS NOT NULL AND revision=(SELECT max(n.revision) FROM personal_art_versions n WHERE n.user_id=v.user_id AND n.character_id=v.character_id AND n.catalog_id=v.catalog_id) LIMIT 1`).get(current.context.characterId,...(userId?[userId]:[]));
        if(hasArt)throw new AppError(409,'Личные изображения требуют экспорт игры с изображениями');
      }
      const art=personalArt?.exportCharacter(current.context.characterId);
      if(art?.entries.length&&!withArt)throw new AppError(409,'Личные изображения требуют экспорт игры с изображениями');
      const spellbook = readSpellbook(db, current.context.characterId);
      const quests = readQuests(db, current.context.campaignId);
      const places = readPlaces(db, current.context.campaignId);
      const proposals = readProposals(db, current.context);
      if (![2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17].includes(version)) throw new AppError(422, 'Неверная версия экспорта');
      if(version<12&&(current.state.concentrationChecks!==undefined||current.state.deathSaves!==undefined))throw new AppError(409,'Здоровье и проверки требуют экспорт v12');
      if(version<11&&current.state.tempHp!==undefined)throw new AppError(409,'Временные хиты требуют экспорт v11');
      if(version<10&&current.characterSheet&&['spellcasting','saveProficiencies','spellLearning'].some(key=>Object.hasOwn(current.characterSheet,key)))throw new AppError(409,'Настройки заклинаний требуют экспорт v10 или SQLite backup');
      if(version<9&&current.characterSheet!==null)throw new AppError(409,'Собственный класс и счётчики требуют экспорт v9 или SQLite backup');
      if (version < 8 && current.characterStats!==null) throw new AppError(409,'Ручные характеристики требуют экспорт v8 или SQLite backup');
      if (version < 15 && chargeAdvisory) throw new AppError(409,'Ручные остатки и согласования зарядов требуют экспорт v15');
      if (version < 7 && inventory.some(item => item.chargeCounts)) throw new AppError(409, 'Остатки зарядов требуют экспорт v7 или SQLite backup');
      if (version < 6 && proposals.length) throw new AppError(409, 'Предложения событий требуют экспорт v6 или SQLite backup');
      if (version < 5 && places.length) throw new AppError(409, 'Места кампании требуют экспорт v5 или SQLite backup');
      if (version < 4 && quests.length) throw new AppError(409, 'Задания требуют экспорт v4 или SQLite backup');
      if (version === 2 && spellbook.length) throw new AppError(409, 'Список заклинаний требует экспорт v3 или SQLite backup');
      const entries = new Map();
      const snapshots=new Map([...inventory,...spellbook].map(item=>[item.catalogId,item.entry]));
      const lookup = db.prepare('SELECT entry_json FROM catalog_entries WHERE id=?');
      const pending = [...snapshots.keys(), ...(classGraph?multiclassCatalogRoots(classGraph,current.advancement):[])];
      while (pending.length) {
        const id = pending.pop();
        if (entries.has(id)) continue;
        const row = lookup.get(id);
        if (!row) throw new AppError(409, 'В каталоге отсутствует связанная запись: ' + id);
        const installed = JSON.parse(row.entry_json),snapshot=snapshots.get(id);
        if(snapshot&&JSON.stringify(installed)!==JSON.stringify(snapshot)&&!isKnownBundledUpgrade(snapshot,installed))throw new AppError(409,'Сохранённая карточка отличается от каталога: '+id);
        // Export the saved edition, including its original dependency closure.
        const entry=snapshot||installed;
        entries.set(id, entry);
        pending.push(...(entry.links || []));
      }
      const featRoots = new Set((current.classFeats ?? []).map(feat => feat.catalogId).filter(Boolean));
      function lookupExportCard(id) {
        if (entries.has(id)) return entries.get(id);
        const row = lookup.get(id);
        return row ? JSON.parse(row.entry_json) : null;
      }
      for (const id of featRoots) {
        const bundle = reviewedCatalogClosure(id, lookupExportCard);
        if (!bundle) {
          if (entries.has(id)) throw new AppError(409, 'Связанная карточка приобретённой черты не прошла проверку: ' + id);
          continue;
        }
        for (const [entryId, entry] of bundle) entries.set(entryId, entry);
      }
      const featSpellIds=[...(current.characterSheet?.adeptSpells??[]).map(choice=>choice.spellId),
        ...(current.characterSheet?.touchedSpells??[]).map(choice=>choice.spellId),
        ...initiateSpellReferences(current.characterSheet?.initiateSpells)];
      for(const spellId of new Set(featSpellIds)){
        if(!spellId)continue;
        const bundle=reviewedCatalogClosure(spellId,lookupExportCard);
        if(!bundle||bundle.get(spellId)?.kind!=='spell')
          throw new AppError(409,'Проверенное выбранное заклинание черты отсутствует: '+spellId);
        for(const [entryId,entry] of bundle)entries.set(entryId,entry);
      }
      const card=current.characterSheet?.cartomancer?.card;
      if(card){
        const bundle=reviewedCatalogClosure(card.spellId,lookupExportCard);
        if(!bundle||bundle.get(card.spellId)?.kind!=='spell')
          throw new AppError(409,'Проверенное заклинание карты Картоманта отсутствует: '+card.spellId);
        for(const [entryId,entry] of bundle)entries.set(entryId,entry);
      }
      const result = {
        app: 'skaz-active', schemaVersion: version, ruleset: '5e-2014', scope: 'active-game',
        exportedAt: new Date().toISOString(), source: { revision: current.revision, context: current.context },
        state: current.state, session: current.session,
        ...(version>=8?{characterStats:current.characterStats}:{}),
        ...(version>=17?{characterBiography:current.characterBiography}:{}),
        ...(version>=9?{characterSheet:current.characterSheet}:{}),
        ...(version>=13?{advancement:splitLegacy?null:current.advancement??null}:{}),
        inventory: inventory.map(({catalogId,quantity,chargeCounts,chargeAgreements})=>({catalogId,quantity,
          ...(version>=7&&chargeCounts?{chargeCounts}:{}),...(version>=15&&chargeAgreements?.length?{chargeAgreements}:{})})),
        ...(version >= 3 ? { spellbook: spellbook.map(({ catalogId, status }) => ({ catalogId, status })) } : {}),
        ...(version >= 4 ? { quests: quests.map(({ id, campaignId, createdSessionId, importedFrom, title, description, status, steps }) => ({ origin: importedFrom || { campaignId, questId: id, sessionId: createdSessionId }, quest: { title, description, status, steps } })) } : {}),
        ...(version >= 5 ? { places: places.map(({ id, campaignId, createdSessionId, importedFrom, title, description, x, y, visited }) => ({ origin: importedFrom || { campaignId, placeId: id, sessionId: createdSessionId }, place: { title, description, x, y, visited } })) } : {}),
        ...(version >= 6 ? { proposals: proposals.map(({ id, campaignId, sessionId, characterId, importedFrom, source, suggestion, status, appliedEntry }) => ({ origin: importedFrom || { campaignId, sessionId, characterId, proposalId: id }, source, suggestion, status, appliedEntry })) } : {}),
        catalog: { schemaVersion: 1, entries: [...entries.values()].sort((a, b) => a.id.localeCompare(b.id, 'en')) },
      };
      let exported=result;
      if(withArt)exported=gameArtPackage(result,art,{lookup:id=>{const row=lookup.get(id);return row?JSON.parse(row.entry_json):null;}});
      if(withMemory)exported=campaignMemoryPackage(db,result,{places,quests});
      if(withMulticlass)exported=multiclassTransferPackage(result,
        splitLegacy?{...classGraph,legacyLedger:current.advancement}:classGraph);
      db.exec('COMMIT');
      return exported;
    } catch (error) { db.exec('ROLLBACK'); throw error; }
  }
  function requireCoinWrite() {
    if(!coinWalletWrites||profileWriteFormat===14)throw new AppError(409,'Редактирование номиналов временно недоступно');
  }
  function restFeatChoices(current,rest,mutationId,graph=null) {
    const sheet=restoreInactiveHighSorcery(endRuneInscriptions(current.characterSheet,rest),rest);
    const origin=sheet&&cartomancerWrites&&rest==='long-rest'&&
      featSourceEvent(current.advancement,graph,cartomancerFeatId);
    return origin?cartomancerAfterRest(sheet,origin,mutationId):sheet;
  }
  function restoreProfileFeatCounters(current,rest,mutationId) {
    const changes=featCounterRecovery(current,rest);
    const old=current.characterSheet;
    const graph=cartomancerWrites&&rest==='long-rest'&&multiclassRead&&hasMulticlassProfile(db,current.context.characterId)?
      readMulticlassGraph(db,current.context.characterId):null;
    const choices=restFeatChoices(current,rest,mutationId,graph);
    if(!changes.length&&old===choices)return;
    const {characterId}=current.context;
    const sheet=restCharacterSheet(choices,changes);
    saveCharacterSheet(db,{characterId,sheet},mutationId,characterId);
  }
  function update(request,confirmedProfileRest=false) {
    const next = validateState(request.state);
    const { expectedRevision, label } = request;
    const operation=confirmedProfileRest?'profile-long-rest':undefined;
    const scope=confirmedProfileRest?{operation,characterId:request.characterId,...(request.zeroHpRest?{zeroHpRest:true}:{})}:{};
    const hash = createHash('sha256').update(JSON.stringify({ expectedRevision, label, state: next, ...scope })).digest('hex');
    return mutate(request, hash, label, () => {
      const current=read();
      if(current.state.coins&&!Object.hasOwn(request.state,'coins'))throw new AppError(409,'Обнови страницу: отсутствуют остатки монет');
      if(CoinWallet.extraChanged(current.state.coins,next.coins))requireCoinWrite();
      if(current.state.conditions!==undefined&&next.conditions===undefined)throw new AppError(409,'Обнови страницу: отсутствуют состояния персонажа');
      if(current.state.deathSaves!==undefined&&next.deathSaves===undefined)throw new AppError(409,'Обнови страницу: отсутствуют спасброски от смерти');
      if(current.state.concentrationChecks!==undefined&&next.concentrationChecks===undefined)throw new AppError(409,'Обнови страницу: отсутствуют проверки концентрации');
      if(current.state.tempHp!==undefined&&next.tempHp===undefined)throw new AppError(409,'Обнови страницу: отсутствуют временные хиты');
      if(current.characterSheet&&(JSON.stringify(current.state.slots)!==JSON.stringify(next.slots)||current.state.inspiration!==next.inspiration)){
        throw new AppError(409,'Счётчики собственного класса изменяются в ручном листе');
      }
      if(confirmedProfileRest){
        const start=Health.longRestStart(current.state);
        if(request.characterId!==current.context.characterId||!current.characterSheet||
           start==='dead'||(start==='zero')!==(request.zeroHpRest===true)||
           next.hp!==current.state.maxHp||next.maxHp!==current.state.maxHp||
           next.tempHp!==0||next.concentration!==null){
          throw new AppError(409,'Проверь персонажа и хиты перед длительным отдыхом');
        }
        restoreProfileFeatCounters(current,'long-rest',request.mutationId);
      }
      writeEntities(db, next, viewId);
      return next;
    },operation);
  }
  function restProfile(request) {
    const fields=['mutationId','expectedRevision','characterId','label','state'];
    if(request?.zeroHpRest===true)fields.push('zeroHpRest');
    if(!request||Object.keys(request).length!==fields.length||!fields.every(field=>Object.hasOwn(request,field))||
       typeof request.characterId!=='string')throw new AppError(422,'Подтверди длительный отдых выбранного персонажа');
    return update(request,true);
  }
  function saveSelectedFeatSpell(payload,{operation,enabled,kind,configure}){
    const hash=createHash('sha256').update(JSON.stringify({operation,payload})).digest('hex');
    return mutate(payload,hash,'Выбор заклинания '+kind,()=>{
      if(!enabled)throw new AppError(403,'Выбор заклинаний '+kind+' временно недоступен');
      const current=read(),id=current.context.characterId;
      if(id!==payload.characterId)throw new AppError(409,'Выбран другой персонаж');
      const graph=hasMulticlassProfile(db,id)?readMulticlassGraph(db,id):null;
      if(!current.characterSheet||!featSourceEvent(current.advancement,graph,payload.featId))
        throw new AppError(409,'Нужна подтверждённая черта '+kind);
      const spellIds=operation==='initiate-spell'?initiateSpellReferences([payload]):[payload.spellId].filter(Boolean);
      for(const spellId of new Set(spellIds)){
        const bundle=reviewedCatalogClosure(spellId,lookupSpellForAdvancement);
        if(!bundle||bundle.get(spellId)?.kind!=='spell')
          throw new AppError(404,'Проверенное заклинание не найдено');
      }
      const sheet=configure(current.characterSheet,payload);
      verifyFeatCounters(current.advancement,graph,sheet,409);
      saveCharacterSheet(db,{characterId:id,sheet},payload.mutationId,id);
      return current.state;
    },operation);
  }
  function shortRestProfile(request) {
    const fields=['mutationId','expectedRevision','characterId'];
    if(!request||Object.keys(request).length!==fields.length||!fields.every(field=>Object.hasOwn(request,field))||
       typeof request.characterId!=='string')throw new AppError(422,'Подтверди короткий отдых выбранного персонажа');
    const operation='profile-short-rest';
    const payload={operation,...Object.fromEntries(fields.map(field=>[field,request[field]]))};
    const hash=createHash('sha256').update(JSON.stringify(payload)).digest('hex');
    return mutate(request,hash,'Короткий отдых',()=>{
      const current=read();
      if(current.context.characterId!==request.characterId||!current.featShortRestAvailable)
        throw new AppError(409,'У выбранного персонажа нет привязанного запаса для короткого отдыха');
      restoreProfileFeatCounters(current,'short-rest',request.mutationId);
      return current.state;
    },operation);
  }
  function confirmProfileInitiative(request) {
    const fields=['mutationId','expectedRevision','characterId','sessionId'];
    if(!request||Object.keys(request).length!==fields.length||!fields.every(field=>Object.hasOwn(request,field))||
       ![request.characterId,request.sessionId].every(value=>typeof value==='string')) {
      throw new AppError(422,'Подтверди бросок инициативы выбранного персонажа и сессии');
    }
    const operation='profile-initiative';
    const payload={operation,...Object.fromEntries(fields.map(field=>[field,request[field]]))};
    const hash=createHash('sha256').update(JSON.stringify(payload)).digest('hex');
    return mutate(request,hash,'Бросок инициативы',()=>{
      const current=read();
      if(current.context.characterId!==request.characterId||current.context.sessionId!==request.sessionId||
         !featCounterRecovery(current,'initiative').length) {
        throw new AppError(409,'Проверь персонажа, сессию и запас черты перед отметкой инициативы');
      }
      restoreProfileFeatCounters(current,'initiative',request.mutationId);
      return current.state;
    },operation);
  }
  const withInventory=snapshot=>({...snapshot,inventory:readInventory(db,snapshot.context.characterId)});
  function applyCharacterStats(payload,mutationId){
    if(payload.stats&&read().characterStats?.ruleAcknowledgements&&!Object.hasOwn(payload.stats,'ruleAcknowledgements'))throw new AppError(409,'Обнови страницу: отсутствуют сохранённые согласования');
    saveCharacterStats(db,payload,mutationId,read().context.characterId);
    const current=read();
    if([13,14,15,16,17].includes(current.advancement?.version)||current.multiclassProfile?.entryTraining.length)verifyStoredClass(current);
    return current.state;
  }

  function mutate(request, hash, label, apply, operation, allowStale, afterAuthorization) {
    const { mutationId, expectedRevision } = request;
    // Receipts belong to the originating window; another window cannot replay them.
    if (viewId !== undefined) hash = createHash('sha256').update(JSON.stringify({ viewId, hash })).digest('hex');
    if (typeof mutationId !== 'string' || !/^[a-zA-Z0-9-]{8,80}$/.test(mutationId)) throw new AppError(400, 'Нужен идентификатор изменения');
    if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0) throw new AppError(400, 'Нужна версия состояния');
    if (typeof label !== 'string' || !label.trim() || label.length > 200) throw new AppError(400, 'Нужно описание изменения');
    const responseSnapshot=()=>{
      const snapshot=read();
      return ['class-advancement','class-resource-binding','inventory-charges','inventory-remove','inventory-undo','resource-undo'].includes(operation)
        ? withInventory(snapshot) : snapshot;
    };
    db.exec('BEGIN IMMEDIATE');
    try {
      const previous = db.prepare('SELECT * FROM changes WHERE mutation_id=?').get(mutationId);
      authorizeMutation({ phase: previous ? 'replay' : 'before', previous, mutationId });
      if (previous) {
        if (previous.request_hash !== hash) throw new AppError(409, 'Идентификатор уже использован для другого изменения');
        const receipt = db.prepare("SELECT after_json FROM context_changes WHERE mutation_id=? AND operation!='state'").get(mutationId);
        const response = { ...responseSnapshot(), replayed: true, ...(receipt ? { affectedContext: JSON.parse(receipt.after_json) } : {}) };
        db.exec('COMMIT');
        return response;
      }
      const current = read();
      if (current.revision !== expectedRevision && !(expectedRevision<current.revision&&allowStale?.())) throw new AppError(409, 'Данные изменились в другой вкладке. Загрузи актуальную версию.');
      const now = new Date().toISOString();
      const revision = current.revision + 1;
      const next = apply();
      db.prepare('INSERT INTO changes VALUES (?, ?, ?, ?, ?, ?, ?)').run(mutationId, revision, hash, label, JSON.stringify(current.state), JSON.stringify(next), now);
      const defaultContext = readEntities(db);
      const defaultState = joinState({ campaign: defaultContext.campaign.data, character: defaultContext.character.data, session: defaultContext.session.data });
      db.prepare('UPDATE workspace SET revision=?, state_json=?, updated_at=? WHERE id=1').run(revision, JSON.stringify(defaultState), now);
      const affectedContext = contextIds(readEntities(db, viewId));
      db.prepare('INSERT INTO context_changes VALUES (?, ?, ?, ?)').run(mutationId, operation || 'state', JSON.stringify(current.context), JSON.stringify(affectedContext));
      authorizeMutation({ phase: 'after', mutationId, beforeContext: current.context, context: affectedContext });
      afterAuthorization?.(affectedContext);
      const response = { ...responseSnapshot(), ...(operation ? { affectedContext } : {}) };
      // Keep writes readable by the previous release during the initial rollout.
      const chargeWrite=operation?.startsWith('inventory-')||['resource','resource-undo'].includes(operation);
      if (profileWriteFormat === 14 &&
          (ProfileRules.requiresV15({stats:response.characterStats,sheet:response.characterSheet})||
           chargeWrite&&readInventory(db,response.context.characterId).some(requiresChargeV15))) {
        throw profileUpgradePending();
      }
      db.exec('COMMIT');
      return response;
    } catch (error) { db.exec('ROLLBACK'); throw error; }
  }
  function gameCommand(operation, request) {
    const allowed = operation === 'session' ? ['mutationId', 'expectedRevision', 'session'] : operation === 'create' ? ['mutationId', 'expectedRevision', 'state'] : ['mutationId', 'expectedRevision', 'context'];
    if (!request || typeof request !== 'object' || Array.isArray(request) || Object.keys(request).some(key => !allowed.includes(key))) throw new AppError(400, 'Неверные поля команды');
    let payload;
    if (operation === 'session') payload = validateSession(request.session);
    else if (operation === 'create') payload = validateState(request.state);
    else {
      const ids = request.context;
      const keys = ['campaignId', 'characterId', 'sessionId'];
      if (!ids || typeof ids !== 'object' || Array.isArray(ids) || Object.keys(ids).length !== 3 || keys.some(key => typeof ids[key] !== 'string' || !/^[a-zA-Z0-9-]{1,80}$/.test(ids[key]))) throw new AppError(400, 'Нужны ID кампании, персонажа и сессии');
      payload = Object.fromEntries(keys.map(key => [key, ids[key]]));
    }
    const hash = createHash('sha256').update(JSON.stringify({ operation, expectedRevision: request.expectedRevision, payload })).digest('hex');
    return mutate(request, hash, operation === 'session' ? 'Начало сессии' : operation === 'create' ? 'Создание кампании' : 'Переключение игры', () => {
      if (operation === 'session') startSession(db, payload, viewId);
      else if (operation === 'create') {
        if(payload.coins)requireCoinWrite();
        createGame(db, payload, viewId);
      } else selectGame(db, payload, viewId);
      return read().state;
    }, operation);
  }
  return {
    restProfile,
    shortRestProfile,
    confirmProfileInitiative,
    catalog: {...catalog, search: params => catalog.search(params, new Set(readSpellbook(db, read().context.characterId).map(item => item.catalogId)))},
    changeResource: request => {
      const payload=validateResourceCommand(request),hash=createHash('sha256').update(JSON.stringify({operation:'resource',expectedRevision:request.expectedRevision,payload})).digest('hex');
      // Preserve the established revision/identity receipt checks for replay.
      const manualCast=payload.resource.kind==='cast'&&(payload.resource.command?.cost?.kind==='manual'||payload.resource.receipt?.cost?.kind==='manual');
      const ritualCast=payload.resource.kind==='cast'&&payload.resource.command?.cost?.kind==='ritual';
      const label=payload.resource.kind==='note'?'Личная заметка':payload.resource.kind==='cast'?(manualCast?'Ручное сотворение: ':ritualCast?'Ритуал: ':'Сотворение: ')+(payload.resource.command?.spell?.name||'отмена'):payload.resource.kind==='health'?'Здоровье: '+({damage:'урон',heal:'лечение',temporary:'временные хиты',restore:'отмена',pass:'концентрация пройдена',fail:'концентрация провалена','critical-damage':'критический урон','death-success':'успех от смерти','death-failure':'провал от смерти','death-1':'натуральная 1','death-20':'натуральная 20','death-stabilize':'стабилизация'}[payload.resource.operation])+' '+payload.delta:(payload.resource.kind==='hp'?'Хиты':payload.resource.kind==='slot'?payload.resource.level+' круг':payload.resource.kind==='inspiration'?'Вдохновение':payload.resource.kind==='counter'?'Счётчик':'Заряды')+': '+payload.before+' → '+(payload.resource.kind==='hp'?Math.max(0,Math.min(payload.maximum,payload.before+payload.delta)):payload.before+payload.delta);
      const saved=mutate(request,hash,payload.targetMutationId?'Отмена изменения ресурса':label,()=>{
        if(payload.targetMutationId){const inverse=inverseResource(db,read(),payload.targetMutationId);if(['delta','before','maximum'].some(k=>payload[k]!==inverse[k])||JSON.stringify(payload.resource)!==JSON.stringify(inverse.resource))throw new AppError(409,'Отмена не соответствует исходной операции');}
        const current=read(),resource=payload.resource;
        let verified;
        if(resource.kind==='cast'&&Object.hasOwn(resource,'classSource')) {
          if(!multiclassWrites||!userId)throw new AppError(403,'Подтверждённое сотворение мультикласса недоступно');
          verified=verifyMulticlassCast(current,readMulticlassGraph(db,current.context.characterId),resource);
        }else if(resource.kind==='cast'&&resource.command?.cost?.kind==='counter'&&
          (resource.arcanumException||current.advancement?.classId==='warlock'&&multiclassWrites&&userId)){
          if(!multiclassWrites||!userId)throw new AppError(403,'Подтверждённое сотворение мультикласса недоступно');
          verifyArcanumCounterChoice(current,readMulticlassGraph(db,current.context.characterId),resource);
        }
        const castingOrigin=verified?.origin;
        const result=applyResourceCommand(db,current,payload,request.mutationId,next=>writeEntities(db,next,viewId),verified);
        recordResource(db,request.mutationId,{...payload,title:result.title,...(castingOrigin?{castingOrigin}:{}),...(Object.hasOwn(result,'chargeAgreementAfter')?{chargeAgreementAfter:result.chargeAgreementAfter}:{}),...(result.casting?{casting:result.casting}:{}),...(result.health?{tempAfter:result.health.tempHp,concentrationAfter:result.health.concentration,...(result.health.deathSaves?{deathAfter:result.health.deathSaves}:{}),...(result.health.concentrationChecks?{checksAfter:result.health.concentrationChecks}:{})}:{})},result.after,payload.targetMutationId||null);
        return result.state;
      },'resource',()=>payload.resource.kind!=='note'&&independentResourcesSince(db,request.expectedRevision,payload));
      return {...saved,resourceReceipt:resourceReceipt(db,request.mutationId)};
    },
    undoResource: request=>{
      const payload=validateInventoryUndo(request),hash=createHash('sha256').update(JSON.stringify({operation:'resource-undo',expectedRevision:request.expectedRevision,payload})).digest('hex');
      return mutate(request,hash,'Отмена изменения ресурса',()=>{
        const current=read();if(payload.characterId!==current.context.characterId)throw new AppError(409,'Выбран другой персонаж');
        const inverse=inverseResource(db,current,payload.targetMutationId);
        const result=applyResourceCommand(db,current,{...inverse,targetMutationId:payload.targetMutationId},request.mutationId,next=>writeEntities(db,next,viewId));
        recordResource(db,request.mutationId,{...inverse,title:result.title,...(Object.hasOwn(result,'chargeAgreementAfter')?{chargeAgreementAfter:result.chargeAgreementAfter}:{}),...(result.casting?{casting:result.casting}:{}),...(result.health?{tempAfter:result.health.tempHp,concentrationAfter:result.health.concentration,...(result.health.deathSaves?{deathAfter:result.health.deathSaves}:{}),...(result.health.concentrationChecks?{checksAfter:result.health.concentrationChecks}:{})}:{})},result.after,payload.targetMutationId);
        return result.state;
      },'resource-undo');
    },
    createCharacter: request => {
      const payload = validateCharacterCreate(request);
      const hash = createHash('sha256').update(JSON.stringify({operation:'character-create',expectedRevision:request.expectedRevision,payload})).digest('hex');
      return mutate(request, hash, 'Создание персонажа', () => {
        if (profileWriteFormat === 14 && payload.template === 'manual-2014') throw profileUpgradePending();
        if(ProfileRules.limitAgreements(payload.manual?.sheet).length)
          throw new AppError(422,'Согласование лимита требует приобретённой черты');
        createCharacter(db, payload, read().context, viewId);
        return read().state;
      }, 'character-create');
    },
    proposals: () => { const current = read(); return { revision: current.revision, context: current.context, proposals: readProposals(db,current.context) }; },
    createProposal: request => {
      const payload = validateProposalCreate(request);
      const hash = createHash('sha256').update(JSON.stringify({ operation: 'proposal-create', expectedRevision: request.expectedRevision, payload })).digest('hex');
      return mutate(request, hash, 'Предложение события', () => { createProposal(db,payload,request.mutationId,read().context); return read().state; }, 'proposal-create');
    },
    decideProposal: request => {
      const payload = validateProposalDecision(request);
      const hash = createHash('sha256').update(JSON.stringify({ operation: 'proposal-decide', expectedRevision: request.expectedRevision, payload })).digest('hex');
      return mutate(request, hash, payload.decision === 'accept' ? 'Подтверждение события' : 'Пропуск события', () => {
        const current = read(); const next = decideProposal(db,payload,request.mutationId,current.context,current.state); writeEntities(db,next,viewId); return next;
      }, 'proposal-decide');
    },
    campaignPeople: query => projectCampaignPeople(({revision, context}) => ({
      revision, context, people:listCampaignPeople(db, context.campaignId, query),
    })),
    campaignPerson: personId => projectCampaignPeople(({revision, context}) => ({
      revision, context, person:readCampaignPerson(db, context.campaignId, personId),
    })),
    campaignPersonHistory: (personId, beforePosition) => projectCampaignPeople(({revision, context}) => ({
      revision, context, ...readCampaignPersonHistory(db, context.campaignId, personId, beforePosition),
    })),
    legacyExport: () => projectSnapshot(current => {
      requireCompatibleBiographyExport(current);
      if(current.state.conditions!==undefined)throw new AppError(409,'Состояния требуют экспорт v14');
      if(current.state.deathSaves!==undefined||current.state.concentrationChecks!==undefined)throw new AppError(409,'Спасброски и проверки требуют экспорт v12');
      if(current.state.tempHp!==undefined)throw new AppError(409,'Временные хиты требуют экспорт v11');
      assertCampaignPeopleExportable(db, current.context.campaignId);
      if(current.state.coins)throw new AppError(409,'Остатки монет требуют экспорт v16');
      if (current.characterStats || current.characterSheet) throw new AppError(409, 'Ручные характеристики требуют экспорт v9 или SQLite backup');
      return {app:'skaz', ...current};
    }),
    saveCampaignPerson: request => {
      if (!campaignPeople) throw new AppError(403, 'Картотека кампании ещё не включена');
      const payload = validateCampaignPersonCommand(request);
      const hash = createHash('sha256').update(JSON.stringify({operation:'campaign-person-save', expectedRevision:request.expectedRevision, payload})).digest('hex');
      return mutate(request, hash, 'Изменение картотеки кампании', () => {
        const current = read();
        saveCampaignPerson(db, payload, request.mutationId, current.context);
        return current.state;
      }, 'campaign-person-save');
    },
    places: () => { const current = read(); return { revision: current.revision, context: current.context, places: readPlaces(db, current.context.campaignId) }; },
    savePlace: request => {
      const payload = validatePlaceCommand(request);
      const hash = createHash('sha256').update(JSON.stringify({ operation: 'place-save', expectedRevision: request.expectedRevision, payload })).digest('hex');
      return mutate(request, hash, payload.operation === 'create' ? 'Новое место на карте' : 'Изменение места', () => {
        savePlace(db, payload, request.mutationId, read().context);
        return read().state;
      }, 'place-save');
    },
    quests: () => { const current = read(); return { revision: current.revision, context: current.context, quests: readQuests(db, current.context.campaignId) }; },
    saveQuest: request => {
      const payload = validateQuestCommand(request);
      const hash = createHash('sha256').update(JSON.stringify({ operation: 'quest-save', expectedRevision: request.expectedRevision, payload })).digest('hex');
      return mutate(request, hash, payload.operation === 'create' ? 'Создание задания' : 'Изменение задания', () => {
        saveQuest(db, payload, request.mutationId, read().context);
        return read().state;
      }, 'quest-save');
    },
    changeCharacterCounter:request=>{const payload=validateCounterCommand(request),hash=createHash('sha256').update(JSON.stringify({operation:'character-sheet-counter',expectedRevision:request.expectedRevision,payload})).digest('hex');return mutate(request,hash,'Изменение счётчика класса',()=>{changeCharacterCounter(db,payload,request.mutationId,read().context.characterId);return read().state;},'character-sheet-counter');},
    ...(multiclassWrites&&userId?{
      linkMulticlass: request => {
        const payload=validateMulticlassLegacyLink(request);
        const hash=createHash('sha256').update(JSON.stringify({operation:'multiclass-legacy-link',payload})).digest('hex');
        const result=mutate(payload,hash,'Подтверждение истории класса',()=>{
          const current=read(),id=current.context.characterId;
          if(id!==payload.characterId)throw new AppError(409,'Выбран другой персонаж');
          if(hasMulticlassProfile(db,id))throw new AppError(409,'Структурированная история уже сохранена');
          const graph=buildLegacyMulticlassGraph(current,payload.classId);
          if(!graph)throw new AppError(409,'Для подтверждения нужна записанная история класса');
          writeMulticlassGraph(db,id,graph);
          markMulticlassStorage(db,{withMultipleFeatCounters:graph.feats.some(row=>row.origin.chargeCounters)});
          return current.state;
        },'multiclass-legacy-link');
        return {...result,multiclassLink:{version:1,mutationId:payload.mutationId,
          classKey:legacyMulticlassClassKey(payload.classId),classId:payload.classId}};
      },
      confirmMulticlass: request => {
        const payload=validateMulticlassBaseline(request);
        const hash=createHash('sha256').update(JSON.stringify({operation:'multiclass-confirm',payload})).digest('hex');
        const result=mutate(payload,hash,'Подтверждение состава классов',()=>{
          const current=read(),id=current.context.characterId;
          if(id!==payload.characterId)throw new AppError(409,'Выбран другой персонаж');
          if(!current.characterSheet)throw new AppError(409,'Сначала сохрани лист персонажа');
          if(current.advancement)throw new AppError(409,'Используй подтверждение уже записанной истории класса');
          const previous=hasMulticlassProfile(db,id)?readMulticlassGraph(db,id):null;
          if(previous&&!isEditableMulticlassBaseline(previous)){
            throw new AppError(409,'У классов уже есть связанные решения. Открой сохранённую историю');
          }
          const graph=baselineGraph(payload,previous);
          const specialty=planSpecialtyPreparation(current,previous,graph,null,lookupSpellForAdvancement);
          if(specialty)graph.spells.push(...specialty.addSources);
          if(previous)replaceMulticlassBaseline(db,id,graph);
          else writeMulticlassGraph(db,id,graph);
          if(specialty)addLevelLearningCards(db,id,specialty.addCards,payload.mutationId);
          markMulticlassStorage(db,{withArtificerSpecialty:usesArtificerSpecialty(graph),
            withExpandedSpecialtySpells:usesExpandedSpecialtySpells(graph)});
          return current.state;
        },'multiclass-confirm');
        const first=payload.classes.find(row=>row.key===payload.firstClassKey);
        return {...result,multiclassConfirmation:{version:1,mutationId:payload.mutationId,
          firstClassId:first?.classId??null,firstClassKey:payload.firstClassKey,
          ...(payload.specialtyChoices?{specialtyChoices:payload.specialtyChoices}:{})}};
      },
      saveMulticlassSpellSource: request => {
        const payload=validateMulticlassSpellSettings(request);
        const hash=createHash('sha256').update(JSON.stringify({operation:'multiclass-spell-source',payload})).digest('hex');
        const sourceKey=classSpellSourceKey(payload);
        const result=mutate(payload,hash,'Классовый источник заклинания',()=>{
          const current=read(),id=current.context.characterId;
          if(id!==payload.characterId)throw new AppError(409,'Выбран другой персонаж');
          const graph=readMulticlassGraph(db,id);
          checkMulticlassSpellSettings(current,graph,payload);
          if(payload.specialtyId)confirmSpecialtySpell(current,graph,payload,lookupSpellForAdvancement);
          if(payload.legacySubclassEventKey)confirmLegacySubclassSpell(current,graph,payload,lookupSpellForAdvancement);
          if(usesArtificerSpecialty(graph)&&specialtySourceIdentity(sourceKey)&&
            payload.state!==null&&payload.state!=='always-prepared'){
            throw new AppError(409,'Сними источник специальности и добавь отдельную ручную отметку');
          }
          if((isLegacySubclassStepKey(sourceKey)||isNativeSubclassSourceKey(sourceKey))&&
            payload.state!==null&&payload.state!=='always-prepared'||
            isNativeLandCantripKey(sourceKey)&&payload.state!==null&&payload.state!=='known'){
            throw new AppError(409,'Сними источник подкласса и добавь отдельную ручную отметку');
          }
          if(payload.state!==null&&!current.spellbook.some(row=>row.catalogId===payload.catalogId)) {
            const entry=catalog.lookup(new URLSearchParams({id:payload.catalogId})).entry;
            if(entry.kind!=='spell'||!isReviewedCatalogEntry(entry))throw new AppError(404,'Проверенное заклинание не найдено');
            const status=['prepared','always-prepared'].includes(payload.state)?'prepared':'known';
            setSpell(db,{characterId:id,catalogId:payload.catalogId,status},payload.mutationId,id);
          }
          writeMulticlassSpellSource(db,id,{...payload,sourceKey});
          let agreement=null;
          if(Object.hasOwn(payload,'agreement')) {
            const next={...current,spellbook:readSpellbook(db,id)};
            agreement=prepareMulticlassSpellAgreement(next,readMulticlassGraph(db,id),payload);
            writeMulticlassSpellAgreement(db,id,{catalogId:payload.catalogId,sourceKey},agreement);
          }
          markMulticlassStorage(db,{withSpellAgreements:!!agreement,withExpandedSpecialtySpells:!!payload.specialtyId,
            withSpellListAgreements:!!agreement&&usesSpellListAgreements([{agreement}]),
            withArchetypeSchoolAgreements:!!agreement&&usesArchetypeSchoolAgreements([{agreement}]),
            withArchetypeSourceAgreements:!!agreement&&usesArchetypeSourceAgreements([{agreement}]),
            withWarlockListAgreements:!!agreement&&usesWarlockListAgreements([{agreement}],graph.classes)});
          return current.state;
        },'multiclass-spell-source');
        const {mutationId,catalogId,classKey,state}=payload;
        return {...result,multiclassSpellSource:{version:1,mutationId,catalogId,sourceKey,classKey,state,
          ...(payload.specialtyId?{specialtyId:payload.specialtyId}:{}),
          ...(payload.legacySubclassEventKey?{legacySubclassEventKey:payload.legacySubclassEventKey}:{}),
          ...(Object.hasOwn(payload,'agreement')?{agreement:payload.agreement}:{})}};
      },
      bindMulticlassSlot: request => {
        const payload=validateMulticlassSlotBinding(request);
        const hash=createHash('sha256').update(JSON.stringify({operation:'multiclass-slot-binding',payload})).digest('hex');
        const result=mutate(payload,hash,'Связь счётчика с ячейками мультикласса',()=>{
          const current=read(),id=current.context.characterId;
          if(id!==payload.characterId)throw new AppError(409,'Выбран другой персонаж');
          const graph=readMulticlassGraph(db,id);
          confirmSlotBinding(current,graph,payload);
          if(payload.preserveSpent){
            const counter=reconcileSlotCounter(current,graph,payload);
            const sheet={...current.characterSheet,counters:current.characterSheet.counters.map(row=>row.id===counter.id?counter:row)};
            verifyStoredClass(current,{sheet,graph});
            saveCharacterSheet(db,{characterId:id,sheet},payload.mutationId,id);
          }
          if(payload.previousCircle!==undefined){
            writeMulticlassSlotBinding(db,id,{pool:payload.pool,circle:payload.previousCircle,counterId:null});
          }
          writeMulticlassSlotBinding(db,id,payload);
          markMulticlassStorage(db);
          return current.state;
        },'multiclass-slot-binding');
        const {mutationId,pool,circle,counterId,previousCircle}=payload;
        const balance=payload.preserveSpent?readSlotCounterReconciliation(db,payload):null;
        return {...result,multiclassSlotBinding:{version:1,mutationId,pool,circle,counterId,
          ...(previousCircle!==undefined?{previousCircle}:{}),...(balance?{balance}:{})}};
      },
      restMulticlass: request => {
        const payload=validateMulticlassRest(request);
        const hash=createHash('sha256').update(JSON.stringify({operation:'multiclass-rest',payload})).digest('hex');
        const result=mutate(payload,hash,payload.rest==='short-rest'?'Ячейки после короткого отдыха':'Ячейки после продолжительного отдыха',()=>{
          const current=read(),id=current.context.characterId;
          const graph=readMulticlassGraph(db,id);
          const {plan,arcaneRecovery,naturalRecovery,channelDivinity,featCharges=[]}=projectMulticlassRest(current,graph,payload);
          if(!current.characterSheet||!graph.classes.length)throw new AppError(409,'Нужен подтверждённый лист мультикласса');
          if(payload.arcaneRecovery&&(graph.arcaneRecoveries?.length??0)>=arcaneRecoveryHistoryLimit) {
            throw new AppError(409,'Достигнут предел записей Магического восстановления');
          }
          if(payload.arcaneRecovery&&graph.arcaneRecoveries?.some(row=>row.mutationId===payload.mutationId)) {
            throw new AppError(409,'Идентификатор уже принадлежит записи восстановления');
          }
          if(payload.naturalRecovery&&(graph.naturalRecoveries?.length??0)>=naturalRecoveryHistoryLimit){
            throw new AppError(409,'Достигнут предел записей Естественного восстановления');
          }
          if(payload.naturalRecovery&&graph.naturalRecoveries?.some(row=>row.mutationId===payload.mutationId)){
            throw new AppError(409,'Идентификатор уже принадлежит записи восстановления');
          }
          const recovery=payload.arcaneRecovery?applyArcaneRecovery(arcaneRecovery,payload.arcaneRecovery,payload.mutationId):null;
          const nature=payload.naturalRecovery
            ?applyNaturalRecovery(naturalRecovery,payload.naturalRecovery,payload.mutationId,recovery?.slots):null;
          const used=nature?{counterId:nature.counterId,after:nature.remainingAfter}:null;
          const featureChanges=[channelDivinity?.change,naturalRecovery?.change,used].filter(Boolean);
          const sheet=restCharacterSheet(restFeatChoices(current,payload.rest,payload.mutationId,graph),[...plan.changes,...(recovery?.slots??[]),
            ...(nature?.slots??[]),...featureChanges,...featCharges]);
          saveCharacterSheet(db,{characterId:id,sheet},payload.mutationId,id);
          if(recovery)writeArcaneRecovery(db,id,recovery);
          if(nature)writeNaturalRecovery(db,id,nature);
          if(recovery||nature)markMulticlassStorage(db,{withArcaneRecovery:!!recovery,withNaturalRecovery:!!nature});
          return current.state;
        },'multiclass-rest');
        const receipt=multiclassRestReceipt(db,payload);
        if(payload.arcaneRecovery)receipt.arcaneRecovery=readArcaneRecoveryReceipt(db,payload.characterId,payload.mutationId);
        if(payload.naturalRecovery)receipt.naturalRecovery=readNaturalRecoveryReceipt(db,payload.characterId,payload.mutationId);
        return {...result,multiclassRest:receipt};
      },
      enterMulticlass: request => {
        const payload=validateMulticlassEnter(request);
        const hash=createHash('sha256').update(JSON.stringify({operation:'multiclass-enter',payload})).digest('hex');
        const result=mutate(payload,hash,'Первый уровень нового класса',()=>{
          const current=read(),id=current.context.characterId;
          if(id!==payload.characterId)throw new AppError(409,'Выбран другой персонаж');
          const graph=readMulticlassGraph(db,id);
          const change=buildMulticlassEnter(current,payload,graph,key=>catalog.lookup(new URLSearchParams({id:key})).entry,
            lookupSpellForAdvancement);
          const {event,review,newClass,newSubclass}=change;
          const learning=[change.learning,change.classLearning].filter(Boolean);
          const nextGraph={...graph,classes:[...graph.classes,newClass],events:[...graph.events,event],
            subclasses:newSubclass?[...(graph.subclasses??[]),newSubclass]:graph.subclasses,
            spells:[...graph.spells,...learning.flatMap(step=>step.addSources)],
            eventReviews:[...(graph.eventReviews??[]),{eventKey:event.key,review}]};
          recordNativeSubclassLearning(current,nextGraph,change,learning);
          if(nextGraph.spells.length>3000)throw new AppError(409,'В истории уже 3000 источников заклинаний');
          validateMulticlassEventReview(review,null,{...nextGraph,event,newClass});
          verifyStoredClass(current,{sheet:change.characterSheet,graph:nextGraph});
          if(!writeMulticlassRaise(db,id,event,review,null,newClass,newSubclass))throw new AppError(409,'Состав классов изменился');
          if(learning.length)saveLearningCards(id,payload.mutationId,learning);
          saveCharacterSheet(db,{characterId:id,sheet:change.characterSheet},payload.mutationId,id);
          writeEntities(db,change.state,viewId);
          markMulticlassStorage(db,{withEntry:true,splitLegacy:!!current.advancement,
            withClassLearning:!!change.classLearning||!!change.learning,withNativeSubclassSteps:usesNativeSubclassSteps(nextGraph),
            withExpandedWizardBook:review.book?.scope===expandedWizardBookScope,
            withNativeLandSteps:usesNativeLandSteps(nextGraph),withFighterRogueChoices:usesReviewedFighterRogueChoices(nextGraph)});
          return change.state;
        },'multiclass-enter');
        return {...result,multiclassEntry:readMulticlassRaiseReceipt(db,payload.characterId,payload.mutationId)};
      },
      raiseMulticlass: request => {
        const payload=validateMulticlassRaise(request);
        const hash=createHash('sha256').update(JSON.stringify({operation:'multiclass-raise',payload})).digest('hex');
        const result=mutate(payload,hash,'Уровень мультиклассового персонажа',()=>{
          const current=read(),id=current.context.characterId;
          if(id!==payload.characterId)throw new AppError(409,'Выбран другой персонаж');
          const graph=readMulticlassGraph(db,id);
          const change=buildMulticlassRaise(current,payload,graph,key=>catalog.lookup(new URLSearchParams({id:key})).entry,
            lookupSpellForAdvancement);
          const classes=graph.classes.map(row=>row.key===change.event.classKey?{...row,level:change.event.classAfter}:row);
          const learning=[change.learning,change.classLearning].filter(Boolean);
          const removed=change.classLearning?.removeSource;
          const previous=removed?graph.spells.filter(row=>row.catalogId!==removed.catalogId||row.sourceKey!==removed.sourceKey):graph.spells;
          const spells=[...previous,...learning.flatMap(step=>step.addSources)];
          const subclasses=change.newSubclass?[...(graph.subclasses??[]),change.newSubclass]:graph.subclasses;
          const nextGraph={...graph,classes,spells,subclasses,events:[...graph.events,change.event]};
          const natural=prepareNativeNaturalRecovery(change.characterSheet,nextGraph,change.event);
          if(natural){
            change.review.nativeNaturalRecovery=natural.origin;
            change.characterSheet={...change.characterSheet,counters:[...change.characterSheet.counters,natural.counter]};
          }
          const featCounter=allocateFeatCounters(current,change.feat,change.characterSheet.counters,payload.mutationId,change.event.heroAfter);
          if(featCounter?.counters){
            change.feat=featCounter.feat;
            change.characterSheet={...change.characterSheet,counters:[...change.characterSheet.counters,...featCounter.counters]};
          }
          if(change.feat)nextGraph.feats=[...graph.feats,{eventKey:change.event.key,origin:change.feat}];
          verifyFeatCounters(current.advancement,nextGraph,change.characterSheet);
          const candidate=learningSnapshot(current,learning);
          const specialty=planSpecialtyPreparation(candidate,graph,nextGraph,change.event.heroAfter,
            lookupSpellForAdvancement,change.newSubclass?change.event.key:null);
          if(specialty){
            spells.push(...specialty.addSources);
            change.review.specialtySpells=specialty.review;
            learning.push(specialty);
          }
          const legacyStep=planLegacySubclassStep(candidate,nextGraph,change.event,lookupSpellForAdvancement);
          if(legacyStep){
            spells.push(...legacyStep.addSources);
            change.review.legacySubclassSpells=legacyStep.review;
            learning.push(legacyStep);
          }
          recordNativeSubclassLearning(current,nextGraph,change,learning);
          if(spells.length>3000)throw new AppError(409,'В истории уже 3000 источников заклинаний');
          const reviewedGraph={...nextGraph,eventReviews:[...(graph.eventReviews??[]),{eventKey:change.event.key,review:change.review}]};
          validateMulticlassEventReview(change.review,change.feat,
            {...reviewedGraph,legacyLedger:current.advancement,event:change.event,newClass:classes.find(row=>row.key===change.event.classKey)});
          verifyStoredClass(current,{sheet:change.characterSheet,stats:change.characterStats??current.characterStats,
            graph:nextGraph});
          if(learning.length)saveLearningCards(id,payload.mutationId,learning);
          if(!writeMulticlassRaise(db,id,change.event,change.review,change.feat,null,change.newSubclass)){
            throw new AppError(409,'Уровень класса изменился');
          }
          saveCharacterSheet(db,{characterId:id,sheet:change.characterSheet},payload.mutationId,id);
          if(change.characterStats)saveCharacterStats(db,{characterId:id,stats:change.characterStats},payload.mutationId,id);
          writeEntities(db,change.state,viewId);
          markMulticlassStorage(db,{withReviews:true,withWizardLearning:!!change.learning,withFeatCounters:hasFeatCounterBinding(change.feat),
            withMultipleFeatCounters:!!change.feat?.chargeCounters,
            withExpandedWizardBook:change.review.book?.scope===expandedWizardBookScope,
            withClassLearning:!!change.classLearning,withArtificerSpecialty:usesArtificerSpecialty(nextGraph),
            withArtificerStep:usesArtificerSpecialtyStep({eventReviews:[{review:change.review}]}),
            withExpandedSpecialtySpells:usesExpandedSpecialtySpells({...nextGraph,eventReviews:[{review:change.review}]}),
            withLegacySubclassSteps:!!legacyStep,withNativeSubclassSteps:usesNativeSubclassSteps(nextGraph),
            withNativeLandSteps:usesNativeLandSteps(nextGraph),
            withUnderdark:usesNativeUnderdark({eventReviews:[{review:change.review}]}),withNaturalRecovery:!!natural,
            withFighterRogueChoices:usesReviewedFighterRogueChoices({eventReviews:[{review:change.review}]}),
            withThirdCasterCantrips:usesThirdCasterCantripLearning(reviewedGraph),
            withThirdCasterSpells:usesThirdCasterSpellLearning(reviewedGraph)});
          return change.state;
        },'multiclass-raise');
        return {...result,multiclassRaise:readMulticlassRaiseReceipt(db,payload.characterId,payload.mutationId)};
      },
    }:{}),
    bindClassResources:request=>{
      if(!classAdvancement)throw new AppError(403,'Повышение уровня ещё не включено');
      const payload=validateResourceBindingCommand(request);
      const hash=createHash('sha256').update(JSON.stringify({operation:'class-resource-binding',payload})).digest('hex');
      return mutate(request,hash,'Подключение ресурсов класса',()=>{
        const current=read();
        if(hasMulticlassProfile(db,current.context.characterId))throw new AppError(409,'Используй совместимую команду мультикласса');
        const change=buildResourceBinding(current,payload);
        persistAdvancement(db,change,request.mutationId,payload.characterId);
        return change.state;
      },'class-resource-binding');
    },
    advanceCharacter:request=>{
      if(!classAdvancement)throw new AppError(403,'Повышение уровня ещё не включено');
      const payload=validateAdvancementCommand(request);
      const hash=createHash('sha256').update(JSON.stringify({operation:'class-advancement',payload})).digest('hex');
      return mutate(request,hash,'Повышение уровня персонажа',()=>{
        const current=read();
        const id=current.context.characterId;
        const linked=hasMulticlassProfile(db,id);
        if(linked&&(!multiclassWrites||!userId))throw new AppError(409,'Используй совместимую команду мультикласса');
        const graph=linked?readMulticlassGraph(db,id):null;
        const classKey=graph?confirmedSingleClassKey(current,graph,payload.classId):null;
        const change=buildAdvancementChange(current,payload,key=>catalog.lookup(new URLSearchParams({id:key})).entry);
        const recordedSubclass=graph?.subclasses?.find(row=>row.classKey===classKey);
        const selectedSubclass=change.advancement.subclass?.id;
        if(recordedSubclass&&selectedSubclass&&recordedSubclass.subclassId!==selectedSubclass) {
          throw new AppError(409,'Выбранный подкласс расходится с сохранённым. Сначала сверь подтверждённое происхождение.');
        }
        const evidence=graph?evidenceForLinkedLegacyRaise(current,change,payload,classKey):null;
        if(evidence)validateMulticlassEventReview(evidence.review,evidence.feat);
        persistAdvancement(db,change,request.mutationId,payload.characterId);
        if(evidence) {
          if(!writeMulticlassRaise(db,id,evidence.event,evidence.review,evidence.feat))throw new AppError(409,'Уровень класса изменился');
          if(evidence.subclass&&!recordedSubclass) {
            db.prepare('INSERT INTO multiclass_subclasses VALUES (?,?,?,?)')
              .run(id,classKey,evidence.subclass.subclassId,evidence.subclass.origin);
          }
          markMulticlassStorage(db,{withReviews:true,withMultipleFeatCounters:!!evidence.feat?.chargeCounters});
        }
        writeEntities(db,change.state,viewId);
        return change.state;
      },'class-advancement');
    },
    configureRuneShaper:request=>{
      const payload=validateRuneShaperCommand(request);
      const hash=createHash('sha256').update(JSON.stringify({operation:'rune-shaper',payload})).digest('hex');
      return mutate(payload,hash,'Выбор и начертание рун',()=>{
        if(!runeLoadoutWrites)throw new AppError(403,'Запись рун временно недоступна');
        const current=read(),id=current.context.characterId;
        if(id!==payload.characterId)throw new AppError(409,'Выбран другой персонаж');
        const graph=hasMulticlassProfile(db,id)?readMulticlassGraph(db,id):null;
        const source=featSourceEvent(current.advancement,graph,runeShaperId);
        if(!current.characterSheet||!source)throw new AppError(409,'Нужна подтверждённая черта «Ваятель рун»');
        const sheet=configureRuneShaper(current.characterSheet,source,payload);
        verifyFeatCounters(current.advancement,graph,sheet,409);
        saveCharacterSheet(db,{characterId:id,sheet},payload.mutationId,id);
        return current.state;
      },'rune-shaper');
    },
    configureHighSorcery:request=>{
      const payload=validateHighSorceryCommand(request);
      const hash=createHash('sha256').update(JSON.stringify({operation:'high-sorcery',payload})).digest('hex');
      return mutate(payload,hash,'Выбор заклинаний Высшего волшебства',()=>{
        if(!highSorceryWrites)throw new AppError(403,'Запись Высшего волшебства временно недоступна');
        const current=read(),id=current.context.characterId;
        if(id!==payload.characterId)throw new AppError(409,'Выбран другой персонаж');
        const graph=hasMulticlassProfile(db,id)?readMulticlassGraph(db,id):null;
        const source=featSourceEvent(current.advancement,graph,highSorceryFeatId);
        if(!current.characterSheet||!source)throw new AppError(409,'Нужна подтверждённая черта «Посвящённый в Высшее волшебство»');
        const sheet=configureHighSorcery(current.characterSheet,source,payload);
        verifyFeatCounters(current.advancement,graph,sheet,409);
        saveCharacterSheet(db,{characterId:id,sheet},payload.mutationId,id);
        return current.state;
      },'high-sorcery');
    },
    cartomancerPreview:params=>{
      const {classId,spellId}=parseCartomancerPreview(params);
      const current=read();
      if(!current.cartomancer)throw new AppError(404,'Карта Картоманта недоступна');
      const entry=lookupReviewedSpell(spellId);
      if(!entry)throw new AppError(404,'Проверенное заклинание не найдено');
      const id=current.context.characterId;
      const graph=userId&&multiclassRead&&hasMulticlassProfile(db,id)?readMulticlassGraph(db,id):null;
      const classes=cartomancerClassEvidence(current,graph);
      return {context:current.context,revision:current.revision,warnings:cartomancerSpellWarnings(classes,
        classId,cartomancerSpellFacts(entry,cartomancerSpellListClass(classes,classId)),current.characterSheet?.level)};
    },
    changeCartomancer:request=>{
      const payload=validateCartomancerCommand(request);
      const labels={prepare:'Подготовка карты Картоманта',use:'Использование карты Картоманта',
        expire:'Истечение карты Картоманта',undo:'Исправление состояния карты Картоманта'};
      const hash=createHash('sha256').update(JSON.stringify({operation:'cartomancer',payload})).digest('hex');
      return mutate(payload,hash,labels[payload.action],()=>{
        if(!cartomancerWrites)throw new AppError(403,'Запись карты Картоманта временно недоступна');
        const current=read(),id=current.context.characterId;
        if(id!==payload.characterId)throw new AppError(409,'Выбран другой персонаж');
        const graph=hasMulticlassProfile(db,id)?readMulticlassGraph(db,id):null;
        if(!current.characterSheet||!featSourceEvent(current.advancement,graph,cartomancerFeatId))
          throw new AppError(409,'Нужна приобретённая черта Картоманта');
        if(payload.action==='prepare'){
          const bundle=reviewedCatalogClosure(payload.spellId,lookupSpellForAdvancement);
          if(!bundle||bundle.get(payload.spellId)?.kind!=='spell')
            throw new AppError(404,'Проверенное заклинание не найдено');
        }
        const sheet=changeCartomancer(current.characterSheet,payload);
        verifyFeatCounters(current.advancement,graph,sheet,409);
        saveCharacterSheet(db,{characterId:id,sheet},payload.mutationId,id);
        return current.state;
      },'cartomancer');
    },
    configureAdeptSpell:request=>saveSelectedFeatSpell(validateAdeptSpellCommand(request),{
      operation:'adept-spell',enabled:adeptSpellWrites,kind:'Адепта',configure:configureAdeptSpell,
    }),
    initiateSpellPreview:params=>{
      const payload=parseInitiateSpellPreview(params);
      const current=read();
      if(!current.initiateSpells?.some(row=>row.featId===payload.featId))
        throw new AppError(404,'Черта Посвящённого недоступна');
      const entry=lookupReviewedSpell(payload.spellId);
      if(!entry)throw new AppError(404,'Проверенное заклинание не найдено');
      return {context:current.context,revision:current.revision,warnings:initiateSpellWarnings(payload,entry)};
    },
    configureInitiateSpell:request=>{
      const payload=validateInitiateSpellCommand(request);
      return saveSelectedFeatSpell(payload,{operation:'initiate-spell',
        enabled:canWriteInitiateSpell(payload.featId),kind:'черты',
        configure:configureInitiateSpell});
    },
    configureTouchedSpell:request=>saveSelectedFeatSpell(validateTouchedSpellCommand(request),{
      operation:'touched-spell',enabled:touchedSpellWrites,kind:'черты Таши',configure:configureTouchedSpell,
    }),
    saveCharacterSheet:request=>{
      const payload=validateSheetCommand(request),hash=createHash('sha256').update(JSON.stringify({operation:'character-sheet',expectedRevision:request.expectedRevision,payload})).digest('hex');
      return mutate(request,hash,'Ручной класс и счётчики',()=>{
        const current=read(),id=current.context.characterId;
        const previousRunes=current.characterSheet?.runeShaper;
        if(payload.sheet?.runeShaper&&!isDeepStrictEqual(payload.sheet.runeShaper,previousRunes))
          throw new AppError(409,'Изменяй руны в разделе «Ваятель рун»');
        const previousSorcery=current.characterSheet?.highSorcery;
        if(payload.sheet?.highSorcery&&!isDeepStrictEqual(payload.sheet.highSorcery,previousSorcery))
          throw new AppError(409,'Изменяй выбор в разделе «Высшее волшебство»');
        const previousAdeptSpells=current.characterSheet?.adeptSpells;
        if(payload.sheet?.adeptSpells&&!isDeepStrictEqual(payload.sheet.adeptSpells,previousAdeptSpells))
          throw new AppError(409,'Изменяй выбранные заклинания в разделе Адептов');
        const previousInitiateSpells=current.characterSheet?.initiateSpells;
        if(payload.sheet?.initiateSpells&&!isDeepStrictEqual(payload.sheet.initiateSpells,previousInitiateSpells)||
           previousInitiateSpells&&!payload.sheet)
          throw new AppError(409,'Изменяй выбранное заклинание Посвящённого в разделе «Магия»');
        const previousTouchedSpells=current.characterSheet?.touchedSpells;
        if(payload.sheet?.touchedSpells&&!isDeepStrictEqual(payload.sheet.touchedSpells,previousTouchedSpells)||
           previousTouchedSpells&&!payload.sheet)
          throw new AppError(409,'Изменяй выбранное заклинание черты Таши в разделе «Магия»');
        const previousCartomancer=current.characterSheet?.cartomancer;
        if(payload.sheet?.cartomancer&&!isDeepStrictEqual(payload.sheet.cartomancer,previousCartomancer)||
          previousCartomancer&&!payload.sheet)
          throw new AppError(409,'Изменяй карту в разделе Картоманта');
        const previousBreath=current.characterSheet?.dragonbornBreath;
        const nextBreath=payload.clearDragonbornBreath?null:payload.sheet?.dragonbornBreath??previousBreath;
        if(nextBreath&&!payload.sheet?.counters.some(counter=>counter.id===nextBreath.counterId))
          throw new AppError(409,'Сначала сними привязку оружия дыхания');
        const edited=payload.sheet?{...payload.sheet,...(nextBreath?{dragonbornBreath:nextBreath}:{}),
          ...(previousRunes?{runeShaper:previousRunes}:{}),
          ...(previousSorcery?{highSorcery:previousSorcery}:{}),...(previousAdeptSpells?{adeptSpells:previousAdeptSpells}:{}),
          ...(previousTouchedSpells?{touchedSpells:previousTouchedSpells}:{}),
          ...(previousInitiateSpells?{initiateSpells:previousInitiateSpells}:{}),
          ...(previousCartomancer?{cartomancer:previousCartomancer}:{})}:null;
        const sheet=recordFeatCounterMaximumOverrides(current,edited);
        checkLimitWrite(sheet,current.characterSheet,current.classFeats);
        const graph=hasMulticlassProfile(db,id)?readMulticlassGraph(db,id):null;
        verifyFeatCounters(current.advancement,graph,sheet,409);
        if(graph&&(!sheet||sheet.level!==current.characterSheet?.level&&!isEditableMulticlassBaseline(graph))) {
          throw new AppError(409,'Общий уровень связан с историей классов');
        }
        if(sheet&&graph?.slotBindings?.some(binding=>
          !sheet.counters.some(counter=>counter.id===binding.counterId))) {
          throw new AppError(409,'Сначала сними связь удаляемого счётчика с пулом ячеек');
        }
        if(sheet&&current.characterSheet?.ruleAcknowledgements&&!Object.hasOwn(sheet,'ruleAcknowledgements')) {
          throw new AppError(409,'Обнови страницу: отсутствуют сохранённые согласования');
        }
        if(sheet&&current.characterSheet?.spellLearning!=null&&!Object.hasOwn(sheet,'spellLearning')) {
          throw new AppError(409,'Обнови страницу: отсутствует выбор модели заклинаний');
        }
        if(current.advancement&&(!sheet||sheet.level!==current.characterSheet.level||
          sheet.className!==current.characterSheet.className||current.advancement.version>=5&&sheet.subclass!==current.characterSheet.subclass)) {
          throw new AppError(409,'Класс и уровень связаны с историей повышения');
        }
        if([9,11,12,13,14,15,16,17].includes(current.advancement?.version)||current.multiclassProfile?.entryTraining.length) {
          verifyStoredClass(current,{sheet});
        }
        saveCharacterSheet(db,{...payload,sheet},request.mutationId,id);
        return read().state;
      },'character-sheet');
    },
    saveCharacterBiography: request => {
      if(profileWriteFormat===14)throw profileUpgradePending();
      const payload=validateBiographyCommand(request);
      const hash=createHash('sha256').update(JSON.stringify({operation:'character-biography',expectedRevision:request.expectedRevision,payload})).digest('hex');
      return mutate(request,hash,payload.changes?'Редактирование блоков персонажа':'Текстовый блок персонажа',()=>{
        const current=read();
        if(current.context.characterId!==payload.characterId)throw new AppError(409,'Выбран другой персонаж');
        for(const [field,value] of Object.entries(payload.changes??{[payload.field]:payload.value}))
          writeBiographyField(db,payload.characterId,field,value);
        if(payload.stats)return applyCharacterStats(payload,request.mutationId);
        return current.state;
      },'character-biography');
    },
    saveCharacterStats: request => {
      const payload=validateStatsCommand(request);
      const hash=createHash('sha256').update(JSON.stringify({operation:'character-stats',expectedRevision:request.expectedRevision,payload})).digest('hex');
      return mutate(request,hash,'Ручные характеристики персонажа',()=>applyCharacterStats(payload,request.mutationId),'character-stats');
    },
    spellbook: () => { const current = read(); return { revision: current.revision, context: current.context, spellLearning:current.spellLearning, entries: readSpellbook(db,current.context.characterId).map(row=>alwaysPreparedOrigins(current.advancement).some(o=>o.catalogId===row.catalogId)?{...row,alwaysPrepared:true}:row) }; },
    setSpell: request => {
      const payload = validateSpellCommand(request);
      const hash = createHash('sha256').update(JSON.stringify({ operation: 'spell-set', expectedRevision: request.expectedRevision, payload })).digest('hex');
      return mutate(request, hash, 'Изменение списка заклинаний', () => {
        const current=read(),protectedSpell=alwaysPreparedOrigins(current.advancement).some(o=>o.catalogId===payload.catalogId);
        if(payload.status==='remove'&&hasMulticlassProfile(db,current.context.characterId)&&
          readMulticlassGraph(db,current.context.characterId).spells.some(row=>row.catalogId===payload.catalogId)) {
          throw new AppError(409,'Сначала сними классовые источники заклинания');
        }
        if([13,14,15].includes(current.advancement?.version)&&payload.status==='remove'&&current.classGrantedSpellIds.includes(payload.catalogId))throw new AppError(409,'Заклинание связано с историей повышения; удаление требует отдельной замены');
        if([11,12].includes(current.advancement?.version)&&current.advancement.subclass.bonusCantrip.catalogId===payload.catalogId&&payload.status==='remove')throw new AppError(409,'Дополнительный заговор Круга Земли связан с историей выбора; удалить его нельзя');
        if(protectedSpell&&payload.status!=='prepared')throw new AppError(409,'Заклинание постоянно подготовлено умением класса; снять подготовку или удалить его нельзя');
        if(payload.wizardBookSource){
          if(!multiclassWrites||!userId)throw new AppError(403,'Подготовка по классу недоступна');
          const source=current.multiclassProfile?.wizardBookMarks?.find(row=>
            row.catalogId===payload.catalogId&&row.sourceKey===payload.wizardBookSource);
          if(!source||current.context.characterId!==payload.characterId)
            throw new AppError(409,'Источник книги изменился. Открой заклинание заново.');
          writeMulticlassSpellSource(db,payload.characterId,{...source,state:payload.status==='prepared'?'prepared':'book'});
        }
        setSpell(db, payload, request.mutationId,current.context.characterId);
        if(protectedSpell||current.advancement&&current.multiclassProfile?.entryTraining.length) {
          verifyStoredClass(current,{spellbook:readSpellbook(db,current.context.characterId)});
        }
        return read().state;
      }, 'spell-set');
    },
    inventory: () => {
      const current = read();
      const last = db.prepare(`SELECT c.mutation_id AS mutationId, c.label FROM changes c
        JOIN inventory_changes i ON i.mutation_id=c.mutation_id
        JOIN context_changes x ON x.mutation_id=c.mutation_id
        WHERE c.revision=? AND i.character_id=? AND x.operation IN ('inventory-add','inventory-remove','inventory-charges')`).get(current.revision, current.context.characterId);
      return { revision: current.revision, context: current.context, entries: readInventory(db, current.context.characterId), undo: last ? { ...last } : null };
    },
    changeCharges: request => {
      const payload = validateChargeCommand(request);
      const hash = createHash('sha256').update(JSON.stringify({ operation: 'inventory-charges', expectedRevision: request.expectedRevision, payload })).digest('hex');
      return mutate(request, hash, 'Изменение зарядов предмета', () => {
        changeCharges(db, payload, request.mutationId, read().context.characterId);
        return read().state;
      }, 'inventory-charges');
    },
    addInventory: request => {
      const payload = validateInventoryQuantity(request);
      const hash = createHash('sha256').update(JSON.stringify({ operation: 'inventory-add', expectedRevision: request.expectedRevision, payload })).digest('hex');
      return mutate(request, hash, 'Добавление предмета', () => {
        addInventory(db, payload, request.mutationId, read().context.characterId);
        return read().state;
      }, 'inventory-add');
    },
    removeInventory: request => {
      const payload = validateInventoryQuantity(request);
      const hash = createHash('sha256').update(JSON.stringify({ operation: 'inventory-remove', expectedRevision: request.expectedRevision, payload })).digest('hex');
      return mutate(request, hash, 'Списание предмета', () => {
        removeInventory(db, payload, request.mutationId, read().context.characterId);
        return read().state;
      }, 'inventory-remove');
    },
    undoInventory: request => {
      const payload = validateInventoryUndo(request);
      const hash = createHash('sha256').update(JSON.stringify({ operation: 'inventory-undo', expectedRevision: request.expectedRevision, payload })).digest('hex');
      return mutate(request, hash, 'Отмена операции инвентаря', () => {
        undoInventory(db, payload, request.mutationId, read());
        return read().state;
      }, 'inventory-undo');
    },
    context: () => readEntities(db, viewId),
    campaigns: () => listGames(db),
    createCampaign: request => gameCommand('create', request),
    selectContext: request => gameCommand('select', request),
    startSession: request => gameCommand('session', request),
    sessions: campaignId => listSessions(db, campaignId),
    session: id => readSession(db, id),
    sessionReview: id => {
      db.exec('BEGIN');
      try {
        const current = read(), session = readSession(db,id);
        if (session.campaignId !== current.context.campaignId) throw new AppError(404, 'Сессия не найдена в активной кампании');
        const proposals = readProposals(db,{ ...current.context,sessionId:id });
        const result = { revision: current.revision, context: current.context, characterName: current.state.profile.name, session, proposals };
        db.exec('COMMIT'); return result;
      } catch(error) { db.exec('ROLLBACK'); throw error; }
    },
    importActive: request => {
      if (!request || typeof request !== 'object' || Array.isArray(request) || Object.keys(request).some(key => !['mutationId','expectedRevision','destination','file'].includes(key)) || request.destination !== 'new-campaign') throw new AppError(400, 'Импорт требует новую кампанию');
      const withArt=request.file?.app==='skaz-game-with-art';
      const withMemory=request.file?.app===campaignMemoryApp;
      const withMulticlass=request.file?.app===multiclassTransferApp;
      if(withMulticlass&&(!multiclassWrites||!userId))throw new AppError(403,'Импорт мультиклассов не включён');
      if(withMemory&&!campaignPeople)throw new AppError(403,'Перенос картотеки не включён');
      if(withArt&&!personalArt)throw new AppError(403,'Перенос личных изображений не включён');
      const parsed=withArt?validateGameArtPackage(request.file):withMemory?validateCampaignMemoryPackage(request.file):
        withMulticlass?parseMulticlassTransfer(request.file):null;
      const classGraph=withMulticlass?parsed.graph:null;
      const memory=parsed?.memory;
      const payload = parsed?.game??validateTransfer(request.file);
      if(payload.advancement&&!classAdvancement)throw new AppError(403,'Перенос повышения уровня ещё не включён');
      const hash = createHash('sha256').update(JSON.stringify({ operation: 'import-active', expectedRevision: request.expectedRevision, payload,...(withArt?{personalArt:request.file.personalArt}:{}),...(withMemory?{memory}:{}),...(classGraph?{classGraph}:{}) })).digest('hex');
      return mutate(request, hash, withMemory?'Импорт игры с картотекой':'Импорт игры с инвентарём', () => {
        if(!featWrites&&(payload.advancement?.events.some(event=>event.feat)||classGraph?.feats.length))throw new AppError(403,'Перенос черт пока не включён');
        if(payload.characterSheet?.runeShaper&&!runeLoadoutWrites)throw new AppError(403,'Перенос рун временно недоступен');
        if(payload.characterSheet?.highSorcery&&!highSorceryWrites)throw new AppError(403,'Перенос Высшего волшебства временно недоступен');
        if(payload.characterSheet?.cartomancer&&!cartomancerWrites)
          throw new AppError(403,'Перенос карты Картоманта временно недоступен');
        if(payload.characterSheet?.initiateSpells?.some(row=>!canWriteInitiateSpell(row.featId)))
          throw new AppError(403,'Перенос выбранных заклинаний черт временно недоступен');
        if(payload.characterSheet?.touchedSpells&&!touchedSpellWrites)
          throw new AppError(403,'Перенос выбранных заклинаний черт Таши временно недоступен');
        if(payload.characterSheet?.adeptSpells&&!adeptSpellWrites)throw new AppError(403,'Перенос заклинаний Адепта временно недоступен');
        const ledger=classGraph?.legacyLedger??payload.advancement;
        verifyFeatCounters(ledger,classGraph,payload.characterSheet);
        checkLimitWrite(payload.characterSheet);
        const bindings=boundFeatOrigins(ledger,classGraph);
        if(bindings.length){
          const capability=read();
          if(bindings.some(({feat})=>!featCounterWriteEnabled(capability,feat.catalogId)))
            throw new AppError(403,'Импорт привязанных счётчиков черт временно недоступен');
        }
        const transferVersion = (withArt || withMemory || withMulticlass ? request.file.game : request.file).schemaVersion;
        if (profileWriteFormat === 14 && transferVersion >= 15) throw profileUpgradePending();
        if (payload.state.coins)requireCoinWrite();
        const archives=memory ? prepareCampaignArchives(memory) : undefined;
        const ids=importTransfer(db, payload, request.mutationId, viewId, archives);
        for(const [field,value] of Object.entries(payload.characterBiography??{}))writeBiographyField(db,ids.characterId,field,value);
        if(memory)importCampaignMemory(db,memory,ids,archives);
        if(classGraph) {
          writeMulticlassGraph(db,ids.characterId,classGraph);
          if(classGraph.legacyLedger) {
            writeAdvancementOrigin(db,ids.characterId,classGraph.legacyLedger);
            db.prepare('INSERT INTO advancement_changes VALUES (?,?,?,?)')
              .run(request.mutationId,ids.characterId,'null',JSON.stringify(classGraph.legacyLedger));
          }
          markMulticlassStorage(db,{withReviews:!!classGraph.eventReviews?.length,
            withFeatCounters:classGraph.feats.some(row=>hasFeatCounterBinding(row.origin)),
            withMultipleFeatCounters:classGraph.feats.some(row=>row.origin.chargeCounters),
            withEntry:classGraph.eventReviews?.some(({review})=>review.entry),splitLegacy:!!classGraph.legacyLedger,
            withSpellAgreements:!!classGraph.spellAgreements?.length,
            withWizardLearning:classGraph.eventReviews?.some(({review})=>review.book),
            withExpandedWizardBook:usesExpandedWizardBooks(classGraph),
            withArcaneRecovery:!!classGraph.arcaneRecoveries?.length,
            withClassLearning:classGraph.eventReviews?.some(({review})=>reviewNeedsClassLearningFormat(review)),
            withArtificerSpecialty:usesArtificerSpecialty(classGraph),withArtificerStep:usesArtificerSpecialtyStep(classGraph),
            withExpandedSpecialtySpells:usesExpandedSpecialtySpells(classGraph),
            withSpellListAgreements:usesSpellListAgreements(classGraph.spellAgreements),
            withArchetypeSchoolAgreements:usesArchetypeSchoolAgreements(classGraph.spellAgreements),
            withArchetypeSourceAgreements:usesArchetypeSourceAgreements(classGraph.spellAgreements),
            withWarlockListAgreements:usesWarlockListAgreements(classGraph.spellAgreements,classGraph.classes),
            withLegacySubclassSteps:usesLegacySubclassSteps(classGraph),withNativeSubclassSteps:usesNativeSubclassSteps(classGraph),
            withNativeLandSteps:usesNativeLandSteps(classGraph),withUnderdark:usesNativeUnderdark(classGraph),
            withNaturalRecovery:usesNativeNaturalRecovery(classGraph)||!!classGraph.naturalRecoveries?.length,
            withFighterRogueChoices:usesReviewedFighterRogueChoices(classGraph),
            withThirdCasterCantrips:usesThirdCasterCantripLearning(classGraph),
            withThirdCasterSpells:usesThirdCasterSpellLearning(classGraph)});
        }
        return read().state;
      }, 'import-active',undefined,withArt?context=>personalArt.importCharacter({characterId:context.characterId,mutationId:request.mutationId,expectedRevisions:Object.fromEntries(parsed.art.map(entry=>[entry.catalogId,0])),bundle:request.file.personalArt}):undefined);
    },
    read, readWithInventory:()=>projectSnapshot(withInventory), update, exportActive,
    ...(multiclassRead&&userId?{
      multiclassPlan: request => projectMulticlassPreview(read(),request,id=>readMulticlassGraph(db,id),{
        abilityIncreases:request.abilityIncreases,
        ...(request.hpRoll===undefined?{}:{hpMethod:'roll',hpRoll:request.hpRoll}),
        lookupSpell:lookupSpellForAdvancement,expandedArchetypeCatalog:request.expandedArchetypeCatalog===true,
        expandedWizardBookCatalog:request.expandedWizardBookCatalog===true,
        expandedBaseClassCatalog:request.expandedBaseClassCatalog===true,
        lookupFeat:lookupSpellForAdvancement,
      }),
      multiclassRestPlan: request => {
        const snapshot=read();
        return projectMulticlassRest(snapshot,readMulticlassGraph(db,snapshot.context.characterId),request);
      },
      multiclassArmorPlan: request => {
        const snapshot=read();
        return projectMulticlassArmorClass(snapshot,request,()=>readInventory(db,snapshot.context.characterId));
      },
      multiclassCastPlan: request => {
        const snapshot=read(),{characterId,expectedRevision,catalogId,sourceKey}=request;
        if(snapshot.context.characterId!==characterId||snapshot.revision!==expectedRevision) {
          throw new AppError(409,'Герой или ревизия изменились');
        }
        return {version:1,characterId,revision:snapshot.revision,catalogId,sourceKey,
          ...projectMulticlassCast(snapshot,readMulticlassGraph(db,characterId),request)};
      },
    }:{}),
    history: (scope='all') => {const current=read();const rows=scope==='session'?db.prepare(`SELECT c.* FROM changes c JOIN context_changes x ON x.mutation_id=c.mutation_id WHERE json_extract(x.after_json,'$.campaignId')=? AND json_extract(x.after_json,'$.characterId')=? AND json_extract(x.after_json,'$.sessionId')=? ORDER BY c.revision DESC LIMIT 50`).all(current.context.campaignId,current.context.characterId,current.context.sessionId):db.prepare('SELECT * FROM changes ORDER BY revision DESC LIMIT 50').all();return rows.map(row=>historyDetail(db,row,current));},
    backup: destination => backup(db, destination),
    close: () => db.close(),
  };
  }
  const root = createView();
  let authentication,personalArtAccess;
  return { ...root, profileWriteFormat, coinWalletEnabled:coinWalletWrites&&profileWriteFormat===15, campaignPeopleEnabled:campaignPeople, access, authentication: () => authentication ??= createAuthentication(db), forUser: (userId, viewId, { write = false, guard = () => {}, personalArt=false } = {}) => {
    if (typeof write !== 'boolean') throw new AppError(422, 'Режим записи должен быть логическим значением');
    if (typeof guard !== 'function') throw new AppError(422,'Нужна доверенная проверка сессии');
    if(typeof personalArt!=='boolean')throw new AppError(422,'Неверный режим личных изображений');
    // Trusted opt-in only; production HTTP does not enable this capability yet.
    const art=personalArt?(personalArtAccess??=createPersonalArtAccess(db,access))(userId,{write,guard}):undefined;
    const scopedView=(id,authorize,mutation)=>createView(id,authorize,mutation,art,userId);
    const scoped=write?createUserWriter(db,access,userId,viewId,scopedView,guard):createUserReader(db,access,userId,viewId,scopedView,guard);
    return art?Object.freeze({...scoped,personalArt:art}):scoped;
  },
    forView: viewId => { ensureView(db, viewId); return createView(viewId); } };
}
