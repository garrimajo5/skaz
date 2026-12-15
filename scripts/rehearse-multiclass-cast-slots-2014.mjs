import { classSpellcastingFacts, previewSpellcastingLevels } from './rehearse-multiclass-spellcasting-2014.mjs';

function slot(pool, circle, maximum, rest, knownRemaining) {
  const valid = Number.isSafeInteger(knownRemaining) && knownRemaining >= 0 && knownRemaining <= maximum;
  const remaining = valid ? knownRemaining : null;
  return {pool, circle, maximum, remaining, rest,
    availability: remaining === null ? 'unknown' : remaining === 0 ? 'spent' : 'available'};
}

/**
 * Compare independent casting pools without debiting or selecting a counter.
 * The spell comes from one resolved class source. Inventory, rituals and
 * Mystic Arcanum have their own rules and can use the manual path.
 */
export function previewMulticlassCastSlots({classes, spell, remaining}) {
  const manual = notice => ({mode: 'manual', notice, options: []});
  if (!Number.isSafeInteger(spell?.circle) || spell.circle < 0 || spell.circle > 9) {
    return manual('spell-circle-unconfirmed');
  }
  if (typeof spell.classId !== 'string' || !['known', 'prepared', 'always-prepared'].includes(spell.state)) {
    return manual('castable-class-source-unconfirmed');
  }
  if (spell.circle === 0) {
    const origins = Array.isArray(classes) ? classes.filter(row => row?.classId === spell.classId) : [];
    const origin = origins.length === 1 && origins[0].confirmed === 1 ? classSpellcastingFacts(origins[0]) : null;
    return origin?.ability ? {mode: 'cantrip', notice: null, options: []}
      : manual('castable-class-source-unconfirmed');
  }

  const pools = previewSpellcastingLevels(classes);
  if (!pools) return manual('class-pools-unconfirmed');

  const ownMaximum = spell.classId === 'warlock'
    ? pools.pact?.circle
    : Object.hasOwn(pools.classCircles, spell.classId) ? pools.classCircles[spell.classId] : undefined;
  if (!ownMaximum) return manual('castable-class-source-unconfirmed');

  const options = [];
  for (const [index, maximum] of pools.shared.slots.entries()) {
    const circle = index + 1;
    if (circle >= spell.circle && maximum > 0) {
      options.push(slot('shared', circle, maximum, 'long-rest', remaining?.shared?.[index]));
    }
  }
  if (pools.pact && pools.pact.circle >= spell.circle) {
    const {circle, count} = pools.pact;
    const confirmedRemaining = remaining?.pact?.circle === circle ? remaining.pact.count : null;
    options.push(slot('pact', circle, count, 'short-or-long-rest', confirmedRemaining));
  }
  if (!options.length) return manual('no-matching-class-slot');
  return {mode: 'slots', notice: spell.circle > ownMaximum ? 'above-own-class-circle' : null, options};
}
