import ProfileRules from '../client/profile-rules.js';
import {initiateSpellReferences} from './feat-spell-choices.mjs';
import {writeAdvancementOrigin} from './class-advancement-store.mjs';
import {validateAdvancementSnapshot} from './class-advancement.mjs';
import {advancementFeats,boundFeatOrigins} from './class-feats.mjs';
import {validateCharacterSheet,writeCharacterSheet} from './character-sheet.mjs';
import {validateCharacterStats,writeCharacterStats} from './character-stats.mjs';
import { validateChargeCounts, validateChargeAgreements, writeChargeState } from './inventory.mjs';
import { validateTransferredProposal } from './proposals.mjs';
import { validatePlace } from './places.mjs';
import { randomUUID } from 'node:crypto';
import { validateQuestCommand } from './quests.mjs';
import { AppError, validateState } from './state.mjs';
import { validateBiography } from './character-biography.mjs';
import { validateCatalog, isKnownBundledUpgrade, reviewedCatalogClosure } from './catalog.mjs';
import { validateSession } from './sessions.mjs';
import { createGame } from './entities.mjs';

const fail = message => { throw new AppError(422, message); };
function exact(value, keys) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length !== keys.length || keys.some(key => !Object.hasOwn(value, key))) fail('Неверные поля файла переноса');
}
export function validateTransferredFeatCards(ledger, byId) {
  for (const {catalogId} of advancementFeats(ledger)) {
    if (byId.has(catalogId) && !reviewedCatalogClosure(catalogId, id => byId.get(id))) {
      fail('Проверенная карточка черты или её связанный материал изменены: ' + catalogId);
    }
  }
}

export function validateTransfer(file) {
  exact(file, ['app','schemaVersion','ruleset','scope','exportedAt','source','state','session','inventory','catalog', ...(file?.schemaVersion>=3 ? ['spellbook'] : []), ...(file?.schemaVersion>=4 ? ['quests'] : []), ...(file?.schemaVersion>=5 ? ['places'] : []), ...(file?.schemaVersion >= 6 ? ['proposals'] : []), ...(file?.schemaVersion >=8 ? ['characterStats'] : []), ...(file?.schemaVersion>=9 ? ['characterSheet']:[]),...(file?.schemaVersion>=13 ? ['advancement']:[]),...(file?.schemaVersion>=17 ? ['characterBiography']:[])]);
  if (file.app !== 'skaz-active' || ![2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17].includes(file.schemaVersion) || file.ruleset !== '5e-2014' || file.scope !== 'active-game') fail('Нужен экспорт активной игры СКАЗ v2–v17, D&D 2014');
  if (typeof file.exportedAt !== 'string' || file.exportedAt.length > 40 || !Number.isFinite(Date.parse(file.exportedAt))) fail('Неверная дата экспорта');
  exact(file.source, ['revision','context']); exact(file.source.context, ['campaignId','characterId','sessionId']);
  if (!Number.isSafeInteger(file.source.revision) || file.source.revision < 0 || Object.values(file.source.context).some(id => typeof id !== 'string' || !/^[a-zA-Z0-9-]{1,80}$/.test(id))) fail('Неверные сведения об исходной игре');
  if(file.schemaVersion<10&&file.characterSheet&&['spellcasting','saveProficiencies','spellLearning'].some(key=>Object.hasOwn(file.characterSheet,key)))fail('Настройки заклинаний требуют формат v10');
  const characterSheet=file.schemaVersion>=9?(file.characterSheet===null?null:validateCharacterSheet(file.characterSheet)):undefined;
  if((characterSheet?.runeShaper||characterSheet?.highSorcery||characterSheet?.adeptSpells||characterSheet?.touchedSpells||characterSheet?.initiateSpells||characterSheet?.cartomancer)&&file.schemaVersion<17)fail('Выборы черт требуют формат v17');
  if(characterSheet?.dragonbornBreath&&file.schemaVersion<17)fail('Привязка оружия дыхания требует формат v17');
  const characterStats=file.schemaVersion>=8?(file.characterStats===null?null:validateCharacterStats(file.characterStats)):undefined;
  if(file.schemaVersion<15&&ProfileRules.requiresV15({stats:characterStats,sheet:characterSheet}))fail('Ручные отклонения и согласования требуют формат v15');
  if(file.schemaVersion<14&&file.state?.conditions!==undefined)fail('Состояния требуют формат v14');
  if(file.schemaVersion<12&&(file.state?.concentrationChecks!==undefined||file.state?.deathSaves!==undefined))fail('Проверки концентрации требуют формат v12');
  if(file.schemaVersion<11&&file.state?.tempHp!==undefined)fail('Временные хиты требуют формат v11');
  if(file.schemaVersion<16&&file.state&&Object.hasOwn(file.state,'coins'))fail('Остатки монет требуют формат v16');
  const state = validateState(file.state);
  exact(file.session, ['name','playedOn']);
  const session = validateSession({ name: file.session.name === null ? 'Импорт' : file.session.name, playedOn: file.session.playedOn === null ? '2000-01-01' : file.session.playedOn });
  if (file.session.name === null) session.name = null;
  if (file.session.playedOn === null) session.playedOn = null;
  exact(file.catalog, ['schemaVersion','entries']);
  if (file.catalog.schemaVersion !== 1 || !Array.isArray(file.catalog.entries)) fail('Неверный каталог');
  const entries = file.catalog.entries.length ? validateCatalog(file.catalog) : [];
  const byId = new Map(entries.map(entry => [entry.id, entry]));
  for (const entry of entries) for (const link of entry.links) if (!byId.has(link)) fail('В файле отсутствует связь: ' + link);
  if (!Array.isArray(file.inventory) || file.inventory.length > 1000) fail('Не более 1000 видов предметов');
  const seen = new Set();
  const inventory = file.inventory.map(item => {
    exact(item, ['catalogId','quantity', ...(file.schemaVersion >= 7 && Object.hasOwn(item || {}, 'chargeCounts') ? ['chargeCounts'] : []), ...(file.schemaVersion>=15&&Object.hasOwn(item||{},'chargeAgreements')?['chargeAgreements']:[])]);
    const entry = byId.get(item.catalogId);
    if (!entry || !['item','artifact'].includes(entry.kind) || seen.has(item.catalogId)) fail('Неверный или повторный предмет');
    if (!Number.isSafeInteger(item.quantity) || item.quantity < 1 || item.quantity > 999) fail('Количество: целое 1–999');
    const chargeCounts = Object.hasOwn(item, 'chargeCounts') ? validateChargeCounts(item.chargeCounts, item.quantity, entry,{allowOverage:file.schemaVersion>=15}) : undefined;
    const chargeAgreements=Object.hasOwn(item,'chargeAgreements')?validateChargeAgreements(item.chargeAgreements,{entry,quantity:item.quantity,chargeCounts}):[];
    seen.add(item.catalogId); return {catalogId:item.catalogId,quantity:item.quantity,...(chargeCounts?.some(n=>n!==null)?{chargeCounts}:{}),...(chargeAgreements.length?{chargeAgreements}:{})};
  }).sort((a,b) => a.catalogId.localeCompare(b.catalogId, 'en'));
  let spellbook;
  if (file.schemaVersion >= 3) {
    if (!Array.isArray(file.spellbook) || file.spellbook.length > 1000) fail('Не более 1000 заклинаний');
    const selected = new Set();
    spellbook = file.spellbook.map(item => {
      exact(item, ['catalogId','status']);
      if (byId.get(item.catalogId)?.kind !== 'spell' || selected.has(item.catalogId) || !['known','prepared'].includes(item.status)) fail('Неверное или повторное заклинание');
      selected.add(item.catalogId); return { catalogId: item.catalogId, status: item.status };
    }).sort((a,b) => a.catalogId.localeCompare(b.catalogId, 'en'));
  }
  let quests;
  if (file.schemaVersion >= 4) {
    if (!Array.isArray(file.quests) || file.quests.length > 1000) fail('Не более 1000 заданий');
    const origins = new Set();
    quests = file.quests.map(item => {
      exact(item, ['origin','quest']); exact(item.origin, ['campaignId','questId','sessionId']);
      if (Object.values(item.origin).some(value => typeof value !== 'string' || !/^[a-zA-Z0-9-]{8,80}$/.test(value))) fail('Неверное происхождение задания');
      const origin = { campaignId: item.origin.campaignId, questId: item.origin.questId, sessionId: item.origin.sessionId };
      const key = JSON.stringify([origin.campaignId, origin.questId]);
      if (origins.has(key)) fail('Повторное задание');
      origins.add(key);
      const { quest } = validateQuestCommand({ mutationId: 'transfer', expectedRevision: 0, campaignId: origin.campaignId, questId: origin.questId, operation: 'create', quest: item.quest });
      return { origin, quest };
    });
  }
  let places;
  if (file.schemaVersion >= 5) {
    if (!Array.isArray(file.places) || file.places.length > 1000) fail('Не более 1000 мест');
    const origins = new Set();
    places = file.places.map(item => {
      exact(item, ['origin','place']); exact(item.origin, ['campaignId','placeId','sessionId']);
      if (Object.values(item.origin).some(value => typeof value !== 'string' || !/^[a-zA-Z0-9-]{8,80}$/.test(value))) fail('Неверное происхождение места');
      const origin = { campaignId: item.origin.campaignId, placeId: item.origin.placeId, sessionId: item.origin.sessionId };
      const key = JSON.stringify([origin.campaignId, origin.placeId]);
      if (origins.has(key)) fail('Повторное место');
      origins.add(key);
      return { origin, place: validatePlace(item.place) };
    });
  }
  let proposals;
  if (file.schemaVersion >= 6) {
    if (!Array.isArray(file.proposals) || file.proposals.length > 1000) fail('Не более 1000 предложений');
    const origins = new Set();
    proposals = file.proposals.map(item => {
      const normalized = validateTransferredProposal(item);
      const key = JSON.stringify([normalized.origin.campaignId,normalized.origin.proposalId]);
      if (origins.has(key)) fail('Повторное предложение');
      origins.add(key); return normalized;
    });
  }
  const advancement=file.schemaVersion>=13?validateAdvancementSnapshot(file.advancement,characterSheet,characterStats,spellbook,id=>byId.get(id)):undefined;
  if(file.schemaVersion<17&&boundFeatOrigins(advancement,null).length)fail('Счётчики черт требуют экспорт v17');
  validateTransferredFeatCards(advancement, byId);
  for(const {spellId} of characterSheet?.adeptSpells??[]){
    if(byId.get(spellId)?.kind!=='spell'||!reviewedCatalogClosure(spellId,id=>byId.get(id)))
      fail('Нет проверенной карточки заклинания Адепта: '+spellId);
  }
  const featSpells=[...(characterSheet?.touchedSpells??[]).map(choice=>choice.spellId),
    ...initiateSpellReferences(characterSheet?.initiateSpells)];
  for(const spellId of new Set(featSpells)){
    if(spellId&&(byId.get(spellId)?.kind!=='spell'||!reviewedCatalogClosure(spellId,id=>byId.get(id))))
      fail('Нет проверенной карточки заклинания черты: '+spellId);
  }
  const card=characterSheet?.cartomancer?.card;
  if(card&&(byId.get(card.spellId)?.kind!=='spell'||!reviewedCatalogClosure(card.spellId,id=>byId.get(id))))
    fail('Нет проверенной карточки заклинания Картоманта: '+card.spellId);
  // Preserve the normalized v2 payload and its existing mutation hashes.
  return { state, session, inventory, ...(file.schemaVersion>=17?{characterBiography:validateBiography(file.characterBiography)}:{}), ...(advancement!==undefined?{advancement}:{}), ...(characterSheet!==undefined?{characterSheet}:{}), ...(characterStats!==undefined?{characterStats}:{}), ...(proposals ? { proposals } : {}), ...(places ? { places } : {}), ...(quests ? { quests } : {}), ...(spellbook ? { spellbook } : {}), entries: entries.sort((a,b) => a.id.localeCompare(b.id, 'en')) };
}
// Caller owns one transaction for catalog, new game, inventory and mutation receipt.
export function importTransfer(db, data, mutationId, viewId, previousSessions) {
  for (const entry of data.entries) {
    const existing = db.prepare('SELECT entry_json FROM catalog_entries WHERE id=?').get(entry.id);
    if (existing && existing.entry_json !== JSON.stringify(entry) && !isKnownBundledUpgrade(entry,JSON.parse(existing.entry_json))) throw new AppError(409, 'Конфликт источника каталога: ' + entry.id);
  }
  for (const entry of data.entries) db.prepare('INSERT OR IGNORE INTO catalog_entries VALUES (?, ?)').run(entry.id, JSON.stringify(entry));
  const ids = createGame(db, data.state, viewId, previousSessions);
  if(data.characterSheet!==undefined)writeCharacterSheet(db,ids.characterId,data.characterSheet);
  if(data.characterStats!==undefined)writeCharacterStats(db,ids.characterId,data.characterStats);
  if(data.advancement){
    writeAdvancementOrigin(db,ids.characterId,data.advancement);
    db.prepare('INSERT INTO advancement_changes VALUES (?,?,?,?)').run(mutationId,ids.characterId,'null',JSON.stringify(data.advancement));
  }
  db.prepare('INSERT INTO session_details VALUES (?, ?, ?, 0)').run(ids.sessionId, data.session.name, data.session.playedOn);
  const questIds = [], placeIds = [];
  for (const item of data.quests || []) {
    const questId = randomUUID();
    questIds.push(questId);
    db.prepare('INSERT INTO quests VALUES (?, ?, ?, ?)').run(questId, ids.campaignId, ids.sessionId, JSON.stringify(item.quest));
    db.prepare('INSERT INTO quest_origins VALUES (?, ?)').run(questId, JSON.stringify(item.origin));
  }
  for (const item of data.places || []) {
    const placeId = randomUUID();
    placeIds.push(placeId);
    db.prepare('INSERT INTO campaign_places VALUES (?, ?, ?, ?)').run(placeId, ids.campaignId, ids.sessionId, JSON.stringify(item.place));
    db.prepare('INSERT INTO place_origins VALUES (?, ?)').run(placeId, JSON.stringify(item.origin));
  }
  for (const item of data.proposals || []) {
    const proposalId = randomUUID();
    db.prepare('INSERT INTO event_proposals VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(proposalId,ids.campaignId,ids.sessionId,ids.characterId,JSON.stringify(item.source),JSON.stringify(item.suggestion),item.status,item.appliedEntry ? JSON.stringify(item.appliedEntry) : null);
    db.prepare('INSERT INTO proposal_origins VALUES (?, ?)').run(proposalId,JSON.stringify(item.origin));
  }
  const entries = new Map(data.entries.map(entry => [entry.id, entry]));
  const snapshot = data.inventory.map(item => ({ ...item, entry: entries.get(item.catalogId) }));
  for (const item of snapshot) db.prepare('INSERT INTO inventory VALUES (?, ?, ?, ?)').run(ids.characterId, item.catalogId, item.quantity, JSON.stringify(item.entry));
  for (const item of snapshot) writeChargeState(db, ids.characterId, item.catalogId, item.chargeCounts,item.chargeAgreements);
  db.prepare('INSERT INTO inventory_changes VALUES (?, ?, ?, ?)').run(mutationId, ids.characterId, '[]', JSON.stringify(snapshot));
  if (data.spellbook) {
    const spells = data.spellbook.map(item => ({ ...item, entry: entries.get(item.catalogId) }));
    for (const item of spells) db.prepare('INSERT INTO character_spells VALUES (?, ?, ?, ?)').run(ids.characterId, item.catalogId, item.status, JSON.stringify(item.entry));
    db.prepare('INSERT INTO spell_changes VALUES (?, ?, ?, ?)').run(mutationId, ids.characterId, '[]', JSON.stringify(spells));
  }
  return {...ids,questIds,placeIds};
}
