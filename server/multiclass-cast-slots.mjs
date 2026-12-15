import { isReviewedBaseClassSpell, isReviewedCatalogEntry } from './catalog.mjs';
import { resolveClassSpellOrigin } from './multiclass-spell-origin.mjs';
import { isPactRitualOrigin } from './multiclass-pact-rituals.mjs';
import { classPreparesSpells, classSpellcastingCircle, classSpellcastingFacts, haveConfirmedSpellcastingLevels, independentPactPool, isOrdinaryClassSpellState, previewSpellcastingLevels } from './multiclass-spellcasting.mjs';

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
  if (typeof spell.classId !== 'string' || !isOrdinaryClassSpellState(spell.state)) {
    return manual('castable-class-source-unconfirmed');
  }
  if (spell.circle === 0) {
    const origins = Array.isArray(classes) ? classes.filter(row => row?.classId === spell.classId) : [];
    const origin = origins.length === 1 && origins[0].confirmed === 1 ? classSpellcastingFacts(origins[0]) : null;
    return origin?.ability ? {mode: 'cantrip', notice: null, options: []}
      : manual('castable-class-source-unconfirmed');
  }

  const pools = previewSpellcastingLevels(classes);
  const independentPact = !pools && haveConfirmedSpellcastingLevels(classes) ? independentPactPool(classes) : null;
  if (!pools && !independentPact) return manual('class-pools-unconfirmed');

  const origin = classes.find(row => row.classId === spell.classId);
  const ownMaximum = origin && classSpellcastingCircle(classSpellcastingFacts(origin));
  if (!ownMaximum) return manual('castable-class-source-unconfirmed');
  if (spell.state==='known'&&classPreparesSpells(spell.classId)) return manual('class-spell-not-prepared');

  const options = poolOptions(pools ?? {shared: null, pact: independentPact}, spell.circle, remaining);
  if (!options.length) return manual(pools ? 'no-matching-class-slot' : 'class-pools-unconfirmed');
  return {mode: 'slots', notice: spell.circle > ownMaximum ? 'above-own-class-circle' : null, options,
    ...(independentPact ? {poolNotice: 'shared-pool-unconfirmed'} : {})};
}

function poolOptions(pools, minimumCircle, remaining) {
  const options = [];
  for (const [index, maximum] of (pools.shared?.slots ?? []).entries()) {
    const circle = index + 1;
    if (circle >= minimumCircle && maximum > 0) {
      options.push(slot('shared', circle, maximum, 'long-rest', remaining?.shared?.[index]));
    }
  }
  if (pools.pact && pools.pact.circle >= minimumCircle) {
    const {circle, count} = pools.pact;
    const confirmedRemaining = remaining?.pact?.circle === circle ? remaining.pact.count : null;
    options.push(slot('pact', circle, count, 'short-or-long-rest', confirmedRemaining));
  }
  return options;
}

const counterIdPattern = /^[a-zA-Z0-9-]{8,80}$/u;
const poolKey = (pool, circle) => pool + ':' + circle;

/**
 * Attach the existing casting cost only when the current snapshot explicitly
 * binds this pool and circle to a unique saved counter with the expected max.
 * This quotes a cost; the existing cast command owns the debit and receipt.
 */
export function previewBoundMulticlassCastSlots({classes, spell, counters, confirmedBindings}) {
  const preview = previewMulticlassCastSlots({classes, spell});
  if (preview.mode !== 'slots') return preview;
  return {...preview, ...bindPoolOptions(preview.options, counters, confirmedBindings)};
}

function bindPoolOptions(options, counters, confirmedBindings) {
  const byPool = new Map(), counterIds = new Set(), byCounter = new Map();
  const valid = Array.isArray(confirmedBindings) && Array.isArray(counters) &&
    confirmedBindings.every(binding => {
      const {pool, circle, counterId} = binding ?? {};
      if (!['shared', 'pact'].includes(pool) || !Number.isSafeInteger(circle) || circle < 1 ||
          circle > (pool === 'pact' ? 5 : 9) || typeof counterId !== 'string' || !counterIdPattern.test(counterId)) return false;
      const key = poolKey(pool, circle);
      if (byPool.has(key) || counterIds.has(counterId)) return false;
      byPool.set(key, counterId);
      counterIds.add(counterId);
      return true;
    }) &&
    counters.every(counter => {
      if (typeof counter?.id !== 'string' || !counterIdPattern.test(counter.id) || byCounter.has(counter.id)) return false;
      byCounter.set(counter.id, counter);
      return true;
    });

  return {bindingNotice: valid ? null : 'counter-bindings-unconfirmed',
    options: options.map(candidate => {
      const counterId = valid ? byPool.get(poolKey(candidate.pool, candidate.circle)) : undefined;
      const counter = byCounter.get(counterId);
      if (counter?.max !== candidate.maximum) return {...candidate, counterId: null, cost: null};
      const bound = slot(candidate.pool, candidate.circle, candidate.maximum, candidate.rest, counter.current);
      return {...bound, counterId, cost: bound.availability === 'available' ? {kind: 'counter', counterId, level: candidate.circle} : null};
    }),
  };
}

/** Project cost and class identity from the same authorized spell evidence. */
export function previewClassSpellCastCosts({
  classes, characterLevel, sources, sourceKey, spellEntry, counters, confirmedBindings, ritual=false, bookInHand=false, bookInvocation,
}) {
  if (spellEntry?.kind !== 'spell' || spellEntry.ruleset !== '5e-2014' || !isReviewedCatalogEntry(spellEntry)) {
    return {mode: 'manual', notice: 'spell-card-unconfirmed', options: []};
  }
  const resolved = resolveClassSpellOrigin({classes, characterLevel, sources, sourceKey, catalogId: spellEntry.id, ritual, bookInvocation});
  if (!resolved) return {mode: 'manual', notice: 'castable-class-source-unconfirmed', options: []};
  const {chosen, origin} = resolved;
  if (ritual) {
    const classRitual=isPactRitualOrigin(origin,chosen.classId)||chosen.classId==='bard'&&Boolean(origin.secret)||
      origin.legacySubclassPrepared===true||origin.legacySubclassStepPrepared===true||origin.nativeSubclassPrepared===true||
      isReviewedBaseClassSpell(chosen.classId,spellEntry.id);
    if (spellEntry.spell.ritual!==true||!classRitual) {
      return {mode:'manual',notice:'class-ritual-unconfirmed',options:[]};
    }
    if(origin.requiresBook===true&&!bookInHand){
      return {mode:'manual',notice:'book-in-hand-unconfirmed',options:[],sourceKey,classKey:chosen.key};
    }
    const circle=spellEntry.spell.level;
    const maximum=classSpellcastingCircle(classSpellcastingFacts(chosen));
    return {mode:'ritual',notice:circle>maximum?'above-own-class-circle':null,options:[],sourceKey,classKey:chosen.key,
      ritual:{extraMinutes:10,cost:{kind:'ritual',level:circle}}};
  }
  const preview = previewBoundMulticlassCastSlots({classes, counters, confirmedBindings,
    spell: {classId: chosen.classId, state: origin.state, circle: spellEntry.spell.level}});
  return {...preview, sourceKey, classKey: chosen.key};
}

/** Prepare an explicit rest review using only verified base class-slot rules. */
export function previewMulticlassSlotRecovery({classes, counters, confirmedBindings, rest}) {
  if (rest !== 'short-rest' && rest !== 'long-rest') {
    return {mode: 'manual', notice: 'rest-kind-unconfirmed', changes: [], unresolved: []};
  }
  const pools = previewSpellcastingLevels(classes);
  let available = pools ? poolOptions(pools, 1) : [];
  if (!pools) {
    const pact=independentPactPool(classes);
    if (!pact) return {mode: 'manual', notice: 'class-pools-unconfirmed', changes: [], unresolved: []};
    const {circle,count} = pact;
    available = [slot('pact', circle, count, 'short-or-long-rest')];
  }

  const eligible = available.filter(option => rest === 'long-rest' || option.rest === 'short-or-long-rest');
  const bound = bindPoolOptions(eligible, counters, confirmedBindings);
  const changes = [], unresolved = [];
  for (const option of bound.options) {
    const {pool, circle, counterId, remaining, maximum} = option;
    if (remaining === null) unresolved.push({pool,circle});
    else if (remaining < maximum) changes.push({pool,circle,counterId,before:remaining,after:maximum});
  }
  const notice = !pools && rest === 'long-rest' ? 'shared-pool-unconfirmed' : eligible.length ? bound.bindingNotice : null;
  return {mode: 'review', notice, changes, unresolved};
}
