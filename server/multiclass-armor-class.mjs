import { isReviewedCatalogEntry } from './catalog.mjs';
import { previewUnarmoredDefenseSource } from './multiclass-combat-rules.mjs';

import { AppError } from './state.mjs';

const methods=['standard','monk','barbarian'];
const catalogId=value=>/^[a-z0-9][a-z0-9:._-]{2,119}$/u.test(value);
const characterKey=value=>/^[a-zA-Z0-9-]{8,80}$/u.test(value);

function confirmedEquipment(entry, kind) {
  if (entry === null) return null;
  const armor = entry?.item?.ordinaryArmor;
  if (armor?.armorClass?.kind !== kind || !isReviewedCatalogEntry(entry)) return undefined;
  return armor.armorClass;
}

function modifier(score) {
  return Number.isSafeInteger(score) && score >= 1 && score <= 30
    ? Math.floor((score - 10) / 2)
    : null;
}

/**
 * Preview base 2014 Armor Class from explicit equipment and class evidence.
 * Omitted equipment is unknown, while null explicitly means unequipped.
 * Other alternate formulas, situational bonuses and custom gear stay manual.
 */
export function previewBaseArmorClass({
  abilities = {}, armor, shield, classHistory, confirmedDefense, selectedMethod, manualArmorClass = null,
}) {
  const manualValue = Number.isSafeInteger(manualArmorClass) && manualArmorClass >= 0 && manualArmorClass <= 100
    ? manualArmorClass
    : null;
  const baseArmor = confirmedEquipment(armor, 'base');
  const heldShield = confirmedEquipment(shield, 'bonus');
  const defense = confirmedDefense ?? (typeof classHistory?.hasBarbarian === 'boolean' && typeof classHistory?.hasMonk === 'boolean'
    ? previewUnarmoredDefenseSource(classHistory)
    : {state: 'unknown', classId: null});
  const options = [];
  let reason = null;

  if (baseArmor === undefined || heldShield === undefined) {
    reason = 'equipment-unconfirmed';
  } else {
    const shieldBonus = heldShield?.value ?? 0;
    const dexterity = modifier(abilities?.dex);
    let armorDexterity = dexterity;
    if (baseArmor?.dexterityMode === 'ignored') armorDexterity = 0;
    if (baseArmor?.dexterityMode === 'capped' && dexterity !== null) {
      armorDexterity = Math.min(dexterity, baseArmor.dexterityCap);
    }
    options.push({
      method: 'standard',
      value: armorDexterity === null ? null : (baseArmor?.value ?? 10) + armorDexterity + shieldBonus,
    });

    if (baseArmor === null && defense.state === 'unknown') {
      reason = 'unarmored-source-unconfirmed';
    }
    if (baseArmor === null && defense.state === 'known' && (defense.classId === 'barbarian' || heldShield === null)) {
      const classModifier = modifier(abilities?.[defense.classId === 'barbarian' ? 'con' : 'wis']);
      options.push({
        method: defense.classId,
        value: dexterity === null || classModifier === null ? null : 10 + dexterity + classModifier + shieldBonus,
      });
    }
  }

  const method = selectedMethod ?? (options.length === 1 && reason === null ? 'standard' : null);
  const chosen=options.find(option=>option.method===method);
  const calculatedValue=chosen?.value??null;
  if(!reason&&selectedMethod&&!chosen)reason='armor-method-unavailable';
  return {options, reason, manualValue, calculatedValue, effectiveValue: manualValue ?? calculatedValue};
}

export function parseMulticlassArmorQuery(params){
 const supported=['version','characterId','expectedRevision','armorId','shieldId','method'];
 const keys=[...params.keys()],characterId=params.get('characterId'),revision=params.get('expectedRevision');
 const expectedRevision=Number(revision),method=params.get('method');
 if(keys.some(key=>!supported.includes(key))||new Set(keys).size!==keys.length||
   params.get('version')!=='1'||!characterKey(characterId)||!/^(?:0|[1-9]\d*)$/u.test(revision)||
   !Number.isSafeInteger(expectedRevision)||method!==null&&!methods.includes(method)) {
  throw new AppError(422,'Выбери экипировку для текущей версии героя');
 }
 const selections={};
 for(const key of ['armorId','shieldId']){
  if(!params.has(key))continue;
  const value=params.get(key);
  if(value!==''&&!catalogId(value))throw new AppError(422,'Нужен корректный материал инвентаря');
  selections[key]=value===''?null:value;
 }
 return {characterId,expectedRevision,method,...selections};
}

export function projectMulticlassArmorClass(snapshot,request,loadInventory){
 const {characterId,expectedRevision,method,armorId,shieldId}=request;
 if(snapshot.context.characterId!==characterId||snapshot.revision!==expectedRevision) {
  throw new AppError(409,'Герой или ревизия изменились');
 }
 if(!snapshot.multiclassProfile)throw new AppError(409,'Нужен подтверждённый профиль мультикласса');
 const inventory=armorId||shieldId?loadInventory():[];
 const select=id=>{
  if(id==null)return id;
  const item=inventory.find(row=>row.catalogId===id&&row.quantity>0);
  if(!item)throw new AppError(409,'Выбранная экипировка отсутствует на листе героя');
  return item.entry;
 };
 const plan=previewBaseArmorClass({
  abilities:snapshot.characterStats?.abilities,manualArmorClass:snapshot.characterStats?.armorClass,
  confirmedDefense:snapshot.multiclassProfile.features?.unarmoredDefense,
  armor:select(armorId),shield:select(shieldId),selectedMethod:method,
 });
 return {version:1,characterId,revision:snapshot.revision,equipment:{
  ...(armorId!==undefined?{armorId}:{}),...(shieldId!==undefined?{shieldId}:{}),
 },method,plan};
}
