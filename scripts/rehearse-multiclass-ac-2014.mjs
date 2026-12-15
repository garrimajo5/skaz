import { isReviewedCatalogEntry } from '../server/catalog.mjs';
import { previewUnarmoredDefenseSource } from './rehearse-multiclass-features-2014.mjs';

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
  abilities = {}, armor, shield, classHistory, selectedMethod, manualArmorClass = null,
}) {
  const manualValue = Number.isSafeInteger(manualArmorClass) && manualArmorClass >= 0 && manualArmorClass <= 100
    ? manualArmorClass
    : null;
  const baseArmor = confirmedEquipment(armor, 'base');
  const heldShield = confirmedEquipment(shield, 'bonus');
  const defense = typeof classHistory?.hasBarbarian === 'boolean' && typeof classHistory?.hasMonk === 'boolean'
    ? previewUnarmoredDefenseSource(classHistory)
    : {state: 'unknown', classId: null};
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
  const calculatedValue = options.find(option => option.method === method)?.value ?? null;
  return {options, reason, manualValue, calculatedValue, effectiveValue: manualValue ?? calculatedValue};
}
