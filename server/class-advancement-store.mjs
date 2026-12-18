import {validateUnlimitedSheet} from './class-unlimited.mjs';
import {validateLandCantripBook,validateNaturalRecovery} from './class-divine-land.mjs';
import {validateSignatureCounters} from './class-wizard-signature.mjs';
import {alwaysPreparedOrigins,validateSubclassPreparedBook} from './class-subclass-prepared.mjs';
import {validateCatalog} from './catalog.mjs';
import {isDeepStrictEqual} from 'node:util';
import {bundledCatalog} from './bundled-catalog.mjs';
let sharedSpells;
import {AppError} from './state.mjs';
import {validateAdvancementLedger,validateAdvancementSnapshot} from './class-advancement.mjs';
import {verifyFeatCounters} from './class-feats.mjs';
import {saveCharacterSheet,readCharacterSheet} from './character-sheet.mjs';
import {saveCharacterStats,readCharacterStats} from './character-stats.mjs';
import {readSpellbook} from './spellbook.mjs';
import {hasMulticlassSchema,hasMulticlassEventSchema,hasMulticlassSpellAgreementSchema,hasArcaneRecoverySchema,hasMulticlassSpecialtySchema,hasNaturalRecoverySchema,readMulticlassGraph} from './multiclass-profile-store.mjs';
import {sheetForLegacyEvidence} from './multiclass-legacy-evidence.mjs';

export const multiclassStorageVersion=18;
export const multiclassReviewStorageVersion=19;
export const multiclassEntryStorageVersion=20;
export const multiclassSplitStorageVersion=21;
export const multiclassSpellAgreementStorageVersion=22;
export const multiclassWizardLearningStorageVersion=23;
export const multiclassArcaneRecoveryStorageVersion=24;
export const multiclassClassLearningStorageVersion=25;
export const multiclassSpecialtyStorageVersion=26;
export const multiclassSpecialtyStepStorageVersion=27;
export const multiclassSpecialtySpellsStorageVersion=28;
export const multiclassSpellListAgreementStorageVersion=29;
export const multiclassLegacySubclassStepStorageVersion=30;
export const multiclassNativeSubclassStepStorageVersion=31;
export const multiclassNativeLandStepStorageVersion=32;
export const multiclassUnderdarkStorageVersion=33;
export const multiclassNaturalRecoveryStorageVersion=34;
export const multiclassFighterRogueChoicesStorageVersion=35;
export const multiclassThirdCasterCantripsStorageVersion=36;
export const multiclassThirdCasterSpellsStorageVersion=37;
export const multiclassArchetypeSchoolAgreementStorageVersion=38;
export const multiclassArchetypeSourceAgreementStorageVersion=39;
export const multiclassExpandedWizardBookStorageVersion=40;
export const multiclassWarlockListAgreementStorageVersion=41;
export const multiclassFeatCounterStorageVersion=42;
export const multiclassMultipleFeatCountersStorageVersion=43;
export function markMulticlassStorage(db,{withReviews=false,withEntry=false,splitLegacy=false,
 withSpellAgreements=false,withWizardLearning=false,withArcaneRecovery=false,withClassLearning=false,
 withArtificerSpecialty=false,withArtificerStep=false,withExpandedSpecialtySpells=false,withSpellListAgreements=false,
 withLegacySubclassSteps=false,withNativeSubclassSteps=false,withNativeLandSteps=false,withUnderdark=false,withNaturalRecovery=false,
 withFighterRogueChoices=false,withThirdCasterCantrips=false,withThirdCasterSpells=false,
 withArchetypeSchoolAgreements=false,withArchetypeSourceAgreements=false,withExpandedWizardBook=false,
 withWarlockListAgreements=false,withFeatCounters=false,withMultipleFeatCounters=false}={}) {
 const version=withMultipleFeatCounters?multiclassMultipleFeatCountersStorageVersion:
  withFeatCounters?multiclassFeatCounterStorageVersion:
  withWarlockListAgreements?multiclassWarlockListAgreementStorageVersion:
  withExpandedWizardBook?multiclassExpandedWizardBookStorageVersion:
  withArchetypeSourceAgreements?multiclassArchetypeSourceAgreementStorageVersion:
  withArchetypeSchoolAgreements?multiclassArchetypeSchoolAgreementStorageVersion:
  withThirdCasterSpells?multiclassThirdCasterSpellsStorageVersion:
  withThirdCasterCantrips?multiclassThirdCasterCantripsStorageVersion:
  withFighterRogueChoices?multiclassFighterRogueChoicesStorageVersion:
  withNaturalRecovery?multiclassNaturalRecoveryStorageVersion:
  withUnderdark?multiclassUnderdarkStorageVersion:
  withNativeLandSteps?multiclassNativeLandStepStorageVersion:
  withNativeSubclassSteps?multiclassNativeSubclassStepStorageVersion:
  withLegacySubclassSteps?multiclassLegacySubclassStepStorageVersion:
  withSpellListAgreements?multiclassSpellListAgreementStorageVersion:
  withExpandedSpecialtySpells?multiclassSpecialtySpellsStorageVersion:withArtificerStep?multiclassSpecialtyStepStorageVersion:
  withArtificerSpecialty?multiclassSpecialtyStorageVersion:withClassLearning?multiclassClassLearningStorageVersion:
  withArcaneRecovery?multiclassArcaneRecoveryStorageVersion:
  withWizardLearning?multiclassWizardLearningStorageVersion:withSpellAgreements?multiclassSpellAgreementStorageVersion:
  splitLegacy?multiclassSplitStorageVersion:withEntry?multiclassEntryStorageVersion:
  withReviews?multiclassReviewStorageVersion:multiclassStorageVersion;
 db.prepare('UPDATE class_advancement_schema SET version=? WHERE id=1 AND version<?').run(version,version);
}

const requiredCapability=ledger=>{
 if(ledger.events.some(event=>event.feat))return 17;
 return ledger.version <= 3 ? Math.min(ledger.version,2) : ledger.version - 1;
};
const tables=['class_advancement_schema','character_advancement','advancement_changes'];
export function checkAdvancementCompatibility(db,{enabled,multiclassRead=false}){
 const present=tables.filter(name=>db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name));
 if(!present.length)return;
 if(present.length!==tables.length)throw new AppError(409,'Неполная схема повышения уровня; нужна совместимая резервная копия');
 const rows=db.prepare('SELECT id,version FROM class_advancement_schema').all();
 if(rows.length!==1||rows[0].id!==1||![1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,multiclassStorageVersion,multiclassReviewStorageVersion,multiclassEntryStorageVersion,multiclassSplitStorageVersion,multiclassSpellAgreementStorageVersion,multiclassWizardLearningStorageVersion,multiclassArcaneRecoveryStorageVersion,multiclassClassLearningStorageVersion,multiclassSpecialtyStorageVersion,multiclassSpecialtyStepStorageVersion,multiclassSpecialtySpellsStorageVersion,multiclassSpellListAgreementStorageVersion,multiclassLegacySubclassStepStorageVersion,multiclassNativeSubclassStepStorageVersion,multiclassNativeLandStepStorageVersion,multiclassUnderdarkStorageVersion,multiclassNaturalRecoveryStorageVersion,multiclassFighterRogueChoicesStorageVersion,multiclassThirdCasterCantripsStorageVersion,multiclassThirdCasterSpellsStorageVersion,multiclassArchetypeSchoolAgreementStorageVersion,multiclassArchetypeSourceAgreementStorageVersion,multiclassExpandedWizardBookStorageVersion,multiclassWarlockListAgreementStorageVersion,multiclassFeatCounterStorageVersion,multiclassMultipleFeatCountersStorageVersion].includes(rows[0].version))throw new AppError(409,'Версия повышения уровня не поддерживается');
 if(rows[0].version>=multiclassStorageVersion&&(!multiclassRead||!hasMulticlassSchema(db)||
  rows[0].version>=multiclassReviewStorageVersion&&!hasMulticlassEventSchema(db)||
  rows[0].version>=multiclassSpellAgreementStorageVersion&&!hasMulticlassSpellAgreementSchema(db)||
  rows[0].version>=multiclassArcaneRecoveryStorageVersion&&!hasArcaneRecoverySchema(db)||
  rows[0].version>=multiclassSpecialtyStepStorageVersion&&!hasMulticlassSpecialtySchema(db)||
  rows[0].version>=multiclassNaturalRecoveryStorageVersion&&!hasNaturalRecoverySchema(db))) {
  throw new AppError(409,'В базе есть мультиклассовая история. Нужен совместимый режим чтения и полная схема');
 }
 for(const row of db.prepare('SELECT character_id,ledger_json FROM character_advancement').iterate()){
  try{
   const ledger=validateAdvancementLedger(JSON.parse(row.ledger_json));
   if(!ledger||rows[0].version<requiredCapability(ledger))throw new Error('mismatched capability');
   const sheet=readCharacterSheet(db,row.character_id);
   const split=rows[0].version>=multiclassSplitStorageVersion?readMulticlassGraph(db,row.character_id):null;
   verifyFeatCounters(ledger,split,sheet);
   const evidenceSheet=sheetForLegacyEvidence(ledger,sheet,split);
   if([13,14,15,16,17].includes(ledger.version)||evidenceSheet!==sheet||split?.classes.length>1) {
    validateAdvancementSnapshot(ledger,evidenceSheet,readCharacterStats(db,row.character_id),readSpellbook(db,row.character_id));
   }
   if([8,9,10,11,12].includes(ledger.version)) {
    validateSubclassPreparedBook(alwaysPreparedOrigins(ledger),readSpellbook(db,row.character_id));
   }
   if([11,12].includes(ledger.version)){
    validateLandCantripBook(ledger.subclass,readSpellbook(db,row.character_id));
    validateNaturalRecovery(ledger.subclass.naturalRecovery,sheet?.counters||[]);
   }
   if(ledger.version===12)validateUnlimitedSheet(ledger,sheet);
   if(ledger.version===9)validateSignatureCounters(ledger.signatureCounters,ledger.wizardChoices[1],sheet?.counters||[]);
  }
  catch{throw new AppError(409,'История повышения повреждена или требует совместимой версии приложения; база не изменена');}
 }
 if(rows[0].version>=multiclassFeatCounterStorageVersion){
  try{
   const owners=db.prepare("SELECT DISTINCT character_id FROM multiclass_feats WHERE json_type(origin_json,'$.chargeCounterId') IS NOT NULL OR json_type(origin_json,'$.chargeCounters') IS NOT NULL");
   for(const {character_id:id} of owners.iterate()){
    verifyFeatCounters(readAdvancement(db,id),readMulticlassGraph(db,id),readCharacterSheet(db,id));
   }
  }catch{throw new AppError(409,'Связь счётчика черты повреждена; нужна совместимая резервная копия');}
 }
 if(!enabled&&db.prepare('SELECT 1 FROM character_advancement LIMIT 1').get())throw new AppError(409,'База содержит повышение уровня: нужен совместимый режим или резервная копия до включения');
}
export function setupAdvancement(db,{multiclassRead=false}={}){
 checkAdvancementCompatibility(db,{enabled:true,multiclassRead});
 if(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='class_advancement_schema'").get())return;
 db.exec('BEGIN IMMEDIATE');
 try{
  db.exec(`CREATE TABLE class_advancement_schema(id INTEGER PRIMARY KEY CHECK(id=1),version INTEGER NOT NULL);
   CREATE TABLE character_advancement(character_id TEXT PRIMARY KEY REFERENCES characters(id),ledger_json TEXT NOT NULL);
   CREATE TABLE advancement_changes(mutation_id TEXT PRIMARY KEY REFERENCES changes(mutation_id) DEFERRABLE INITIALLY DEFERRED,character_id TEXT NOT NULL REFERENCES characters(id),before_json TEXT NOT NULL,after_json TEXT NOT NULL);
   INSERT INTO class_advancement_schema VALUES(1,1)`);
  db.exec('COMMIT');
 }catch(error){db.exec('ROLLBACK');throw error;}
}
export function readAdvancement(db,characterId){
 const row=db.prepare('SELECT ledger_json FROM character_advancement WHERE character_id=?').get(characterId);
 return row?validateAdvancementLedger(JSON.parse(row.ledger_json)):null;
}
// Caller owns BEGIN IMMEDIATE, authorization, global revision and the receipt.
// Any failure (including a late audit/FK failure) must roll back this entire call.
export function persistAdvancement(db,change,mutationId,characterId){
 const before=readAdvancement(db,characterId),ledger=validateAdvancementLedger(change.advancement);
 if((ledger.events.at(-1)?.mutationId??ledger.binding?.mutationId)!==mutationId)throw new AppError(422,'Происхождение не соответствует команде');
 saveCharacterSheet(db,{characterId,sheet:change.characterSheet},mutationId,characterId);
 saveCharacterStats(db,{characterId,stats:change.characterStats},mutationId,characterId);
 const beforeSpells=readSpellbook(db,characterId);
 if(change.addSpells.length){
  if(beforeSpells.length+change.addSpells.length>1000)throw new AppError(422,'Не более 1000 заклинаний');
  for(const catalogId of change.addSpells){
   const row=db.prepare('SELECT entry_json FROM catalog_entries WHERE id=?').get(catalogId);
   const entry=row&&JSON.parse(row.entry_json);
   sharedSpells??=new Map(validateCatalog(bundledCatalog().bundle).filter(e=>e.kind==='spell').map(e=>[e.id,e]));
   if(!entry||!isDeepStrictEqual(sharedSpells.get(catalogId),entry))throw new AppError(409,'Заклинание отсутствует в проверенном каталоге 2014 либо его источник изменён');
   db.prepare('INSERT INTO character_spells VALUES (?,?,?,?)').run(characterId,catalogId,'known',row.entry_json);
  }
 }
 const preparedChanges=change.preparedSpells?[...change.preparedSpells.additions,...change.preparedSpells.promotions]:[];
 if(beforeSpells.length+change.addSpells.length+(change.preparedSpells?.additions.length||0)>1000)throw new AppError(422,'Не более1000 заклинаний');
 for(const {catalogId} of preparedChanges){
  const row=db.prepare('SELECT entry_json FROM catalog_entries WHERE id=?').get(catalogId),entry=row&&JSON.parse(row.entry_json);sharedSpells??=new Map(validateCatalog(bundledCatalog().bundle).filter(e=>e.kind==='spell').map(e=>[e.id,e]));
  if(!entry||!isDeepStrictEqual(entry,sharedSpells.get(catalogId)))throw new AppError(409,'Установи проверенный источник заклинаний подкласса');
  db.prepare("INSERT INTO character_spells VALUES (?,?,'prepared',?) ON CONFLICT(character_id,catalog_id) DO UPDATE SET status='prepared'").run(characterId,catalogId,row.entry_json);
 }
 if(change.addSpells.length||preparedChanges.length)db.prepare('INSERT INTO spell_changes VALUES (?,?,?,?)').run(mutationId,characterId,JSON.stringify(beforeSpells),JSON.stringify(readSpellbook(db,characterId)));
 validateAdvancementSnapshot(ledger,change.characterSheet,change.characterStats,readSpellbook(db,characterId));
 writeAdvancementOrigin(db,characterId,ledger);
 db.prepare('INSERT INTO advancement_changes VALUES (?,?,?,?)').run(mutationId,characterId,JSON.stringify(before),JSON.stringify(ledger));
}

// Called inside the same transaction as the complete advancement or import.
// Capability markers prevent older servers from touching unsupported nested histories.
export function writeAdvancementOrigin(db,characterId,value){
 const ledger=validateAdvancementLedger(value);if(!ledger)throw new AppError(422,'Нужна история повышения');
 const marker=requiredCapability(ledger);
 db.prepare('UPDATE class_advancement_schema SET version=? WHERE id=1 AND version<?').run(marker,marker);
 db.prepare('INSERT INTO character_advancement VALUES (?,?) ON CONFLICT(character_id) DO UPDATE SET ledger_json=excluded.ledger_json').run(characterId,JSON.stringify(ledger));
}
