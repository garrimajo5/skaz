// Run against an explicit database during the protected release procedure.
import { readFileSync, statSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import { bundledCatalog, reviewedSupplementalReferences, reviewedSupplementalUpgrades } from '../server/bundled-catalog.mjs';
import { isKnownBundledUpgrade, isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';

export const spellIds = [
  'srd51:2014:spell:detect-magic',
  'srd51:2014:spell:scrying',
];
export const teleportationAndControlSpellIds = [
  'srd51:2014:spell:magic-circle',
  'srd51:2014:spell:dimension-door',
  'srd51:2014:spell:dominate-person',
];
export const animalFriendshipSpellId = 'srd51:2014:spell:animal-friendship';
export const wardAndSlowSpellIds = ['srd51:2014:spell:glyph-of-warding', 'srd51:2014:spell:slow'];
export const phbErrataNoteSpellIds = [
  'srd51:2014:spell:call-lightning',
  'srd51:2014:spell:color-spray',
  'srd51:2014:spell:sleet-storm',
];
export const phbTargetsAndSummonsSpellIds = [
  'srd51:2014:spell:acid-splash',
  'srd51:2014:spell:find-familiar',
  'srd51:2014:spell:find-steed',
  'srd51:2014:spell:unseen-servant',
];
export const phbSpellBoundaryIds = [
  'srd51:2014:spell:contagion',
  'srd51:2014:spell:levitate',
  'srd51:2014:spell:sanctuary',
];
export const darkvisionReferenceIds = [
  'srd51:2014:spell:darkvision',
  'srd51:2014:mechanic:darkvision',
];
export const sageAdviceSpellIds = [
  'srd51:2014:spell:dispel-magic',
  'srd51:2014:spell:heroism',
];
export const sageAdviceSpellDetailIds = [
  'srd51:2014:spell:misty-step',
  'srd51:2014:spell:polymorph',
  'srd51:2014:spell:minor-illusion',
  'srd51:2014:spell:suggestion',
  'srd51:2014:spell:hideous-laughter',
];
export const sageAdviceConjurationSpellIds = [
  'srd51:2014:spell:conjure-animals',
  'srd51:2014:spell:conjure-minor-elementals',
  'srd51:2014:spell:conjure-woodland-beings',
  'srd51:2014:spell:animate-dead',
];
export const sageAdviceDamageAndActionSpellIds = [
  'srd51:2014:spell:chill-touch',
  'srd51:2014:spell:guardian-of-faith',
  'srd51:2014:spell:stinking-cloud',
];
export const sageAdviceAreaEntrySpellIds = [
  'srd51:2014:spell:moonbeam',
  'phb:2014:spell:cloud-of-daggers',
  'srd51:2014:spell:spirit-guardians',
];
export const sageAdviceAreaEffectSpellIds = [
  'srd51:2014:spell:sleet-storm',
  'srd51:2014:spell:black-tentacles',
  'srd51:2014:spell:cloudkill',
  'srd51:2014:spell:blade-barrier',
  'srd51:2014:spell:forbiddance',
];
export const sageAdviceSpellOptionIds = [
  'srd51:2014:spell:jump',
  'srd51:2014:spell:mage-armor',
  'srd51:2014:spell:goodberry',
  'srd51:2014:spell:haste',
  'srd51:2014:spell:planar-binding',
];
export const sageAdviceSpellCastingIds = [
  'srd51:2014:spell:fireball',
  'srd51:2014:spell:spiritual-weapon',
  'srd51:2014:spell:counterspell',
];
export const magicItemSpellReferenceIds = [
  'srd51:2014:spell:identify',
  'srd51:2014:spell:silence',
];
export const coverAndAttackSpellIds = [
  'srd51:2014:spell:resilient-sphere',
  'srd51:2014:spell:telekinesis',
  'srd51:2014:spell:shillelagh',
];
export const hitPointSpellIds = [
  'srd51:2014:spell:polymorph',
  'srd51:2014:spell:disintegrate',
];
export const stabilizationSpellIds = [
  'srd51:2014:spell:spare-the-dying',
  'srd51:2014:spell:gentle-repose',
  'srd51:2014:spell:death-ward',
];
export const waterOptionSpellIds = [
  'srd51:2014:spell:control-water',
  'srd51:2014:spell:freedom-of-movement',
];
export const illusionEffectSpellIds = [
  'srd51:2014:spell:mirror-image',
  'srd51:2014:spell:major-image',
];
const magicItemBatch = 'magic-item-spell-references';
const giantInsectBatch = 'giant-insect-forms';
const conjurationBatch = 'sage-advice-conjuration';
const minorElementalsBatch = 'minor-elemental-forms';
const woodlandFormsBatch = 'woodland-and-animal-forms';
const woodlandFormIds = ['srd51:2014:spell:conjure-animals', 'srd51:2014:spell:conjure-woodland-beings'];
const spellOptionsBatch = 'sage-advice-spell-options';
const planarBindingTimingBatch = 'planar-binding-timing';
const planarBindingId = 'srd51:2014:spell:planar-binding';
const minorElementalsId = 'srd51:2014:spell:conjure-minor-elementals';
const restorationAndCursesIds = ['srd51:2014:spell:greater-restoration', 'srd51:2014:spell:remove-curse'];
const curseOptionsAndMemoryIds = ['srd51:2014:spell:bestow-curse', 'srd51:2014:spell:modify-memory'];
const invisibilityReferencesBatch = 'invisibility-and-sight';
const greaterSteedBatch = "greater-steed-forms";
const mountedCombatBatch = 'mounted-combat-references';
const chainFamiliarBatch = 'chain-familiar-references';
const suggestionCharmedBatch = 'suggestion-and-charmed';
const suggestionId = 'srd51:2014:spell:suggestion';
const calmEmotionsId = 'srd51:2014:spell:calm-emotions';
const magicMissileShieldBatch = 'magic-missile-shield-link';
const magicMissileId = 'srd51:2014:spell:magic-missile';
const hitPointSpellLinksBatch = 'hit-point-spell-links';
const previousHitPointSpellBatches = {
  'healing-and-hit-point-limits': 'srd51:2014:spell:aid',
  'omens-weapon-and-temporary-hits': 'srd51:2014:spell:false-life',
  'heroes-feast-phb-errata': 'srd51:2014:spell:heroes-feast',
};
const installableReferenceIds = {
  'six-faces-censer': ['legacy:2014:monster:vampiric-mist'],
  [chainFamiliarBatch]: [
    'srd51:2014:mechanic:pact-of-the-chain',
    'srd51:2014:monster:imp',
    'srd51:2014:monster:pseudodragon',
    'srd51:2014:monster:quasit',
    'srd51:2014:monster:sprite',
  ],
  [mountedCombatBatch]: ['srd51:2014:mechanic:mounted-combat'],
  [greaterSteedBatch]: ['legacy:2014:monster:peryton', 'legacy:2014:monster:dragonnel'],
  [invisibilityReferencesBatch]: ['srd51:2014:item:robe-of-eyes'],
  [minorElementalsBatch]: [
    'srd51:2014:monster:magmin',
    'srd51:2014:monster:dust-mephit',
    'srd51:2014:monster:ice-mephit',
    'srd51:2014:monster:magma-mephit',
    'srd51:2014:monster:steam-mephit',
  ],
  [magicItemBatch]: ['srd51:2014:item:armor-of-vulnerability'],
  [giantInsectBatch]: ['srd51:2014:monster:giant-centipede', 'srd51:2014:monster:giant-wasp'],
};
const castingBatch = 'sage-advice-spell-casting';
const hitPointBatch = 'sage-advice-hit-point-boundaries';
const areaEntryBatch = 'sage-advice-area-entry';
const areaEffectsBatch = 'sage-advice-area-effects';
const eepcEffectsBatch = 'eepc-effect-boundaries';
const featSpellLinkBatches = ['setting-feat-spell-links', 'xgte-feat-spell-links', 'tasha-feat-spell-links', 'strixhaven-feat-links'];
const featSpellLinkRelease = 'reviewed-feat-spell-links';
const supplementalFiles = {
  [featSpellLinkRelease]: ['legacy-2014-setting-feats.json', 'legacy-2014-tasha-feats.json', 'legacy-2014-xgte-feats.json'],
  'setting-feat-spell-links': ['legacy-2014-setting-feats.json'],
  'xgte-feat-spell-links': ['legacy-2014-xgte-feats.json'],
  'tasha-feat-spell-links': ['legacy-2014-tasha-feats.json'],
  'strixhaven-feat-links': ['legacy-2014-setting-feats.json'],
  'feat-usage': ['legacy-2014-phb-feats-first.json', 'legacy-2014-phb-feats-remaining.json'],
  'tasha-artillerist-cannon': ['legacy-2014-tasha-artillerist.json'],
  'tasha-artificer-tool-features': ['legacy-2014-tasha-artificer-start-and-progression.json'],
  'tasha-infusion-lifecycle': ['legacy-2014-tasha-artificer-basics.json'],
  'tasha-infusion-index-link': ['history/2026-12-17/tasha-infusion-lifecycle-prior.json'],
  "tasha-alchemist-boldness": ["legacy-2014-tasha-alchemist-foundation.json"],
  "tasha-armorer-class-link": ["legacy-2014-tasha-artificer-start-and-progression.json"],
  "tasha-battle-smith-class-link": ["history/2026-12-12/tasha-armorer-class-link-prior.json"],
  "tasha-alchemist-class-link": ["history/2026-12-12/tasha-battle-smith-class-link-prior.json"],
  "tasha-artificer-progression-links": ["legacy-2014-tasha-artificer-start-and-progression.json"],
  'srd51-class-reference-links': ['srd51-sorcerer-core-and-metamagic.json','srd51-warlock-pact-boons.json','srd51-druid-core-and-wild-shape.json','srd51-wizard-class-and-evocation.json'],
  'six-faces-censer': ['legacy-2014-six-faces-utility-items.json'],
  [mountedCombatBatch]: ['legacy-2014-fourth-circle-summaries.json'],
  [greaterSteedBatch]: ['legacy-2014-fourth-circle-summaries.json'],
  [areaEntryBatch]: ['phb-2014-spell-summaries-2-5.json'],
  [eepcEffectsBatch]: ['eepc-2014-spell-summaries.json'],
  'demon-summon-references': ['legacy-2014-third-circle-summaries.json', 'legacy-2014-fourth-circle-summaries.json'],
  'dawn-sunlight': ['legacy-2014-fifth-circle-summaries.json'],
  'xge-visibility-and-concentration': ['legacy-2014-second-circle-summaries.json', 'legacy-2014-fourth-circle-summaries.json', 'legacy-2014-fifth-circle-summaries.json'],
};
const areaHistory = 'history/2026-12-08/';
const priorFiles = {
  [hitPointSpellLinksBatch]: 'history/2026-12-18/hit-point-spell-links-prior.json',
  [featSpellLinkRelease]: featSpellLinkBatches.map(name => 'history/2026-12-14/' + name + '-prior.json'),
  'setting-feat-spell-links': 'history/2026-12-14/setting-feat-spell-links-prior.json',
  'xgte-feat-spell-links': 'history/2026-12-14/xgte-feat-spell-links-prior.json',
  'tasha-feat-spell-links': 'history/2026-12-14/tasha-feat-spell-links-prior.json',
  'strixhaven-feat-links': 'history/2026-12-14/strixhaven-feat-links-prior.json',
  'feat-usage': 'history/2026-12-13/feat-usage-prior.json',
  'suffocation-dying': 'history/2026-12-13/suffocation-dying-prior.json',
  'tasha-artillerist-cannon': 'history/2026-12-17/tasha-artillerist-cannon-prior.json',
  'tasha-artificer-tool-features': 'history/2026-12-17/tasha-artificer-tool-features-prior.json',
  'tasha-infusion-lifecycle': 'history/2026-12-17/tasha-infusion-lifecycle-prior.json',
  'tasha-infusion-index-link': 'history/2026-12-12/tasha-infusion-index-link-prior.json',
  "tasha-alchemist-boldness": "history/2026-12-12/tasha-alchemist-boldness-prior.json",
  "tasha-armorer-class-link": "history/2026-12-12/tasha-armorer-class-link-prior.json",
  "tasha-battle-smith-class-link": "history/2026-12-12/tasha-battle-smith-class-link-prior.json",
  "tasha-alchemist-class-link": "history/2026-12-12/tasha-alchemist-class-link-prior.json",
  "tasha-artificer-progression-links": "history/2026-12-12/tasha-artificer-progression-links-prior.json",
  'srd51-class-reference-links': 'history/2026-12-12/srd51-class-reference-links-prior.json',
  'grapple-shove-incapacitated': 'history/2026-12-11/grapple-shove-incapacitated-prior.json',
  'item-spell-context': 'history/2026-12-10/item-spell-context-prior.json',
  'components-and-concentration': 'history/2026-12-10/components-and-concentration-prior.json',
  'ritual-and-casting': 'history/2026-12-10/ritual-and-casting-prior.json',
  'ready-and-reactions': 'history/2026-12-10/ready-and-reactions-prior.json',
  'phb-errata-targets-and-timing': 'history/2026-12-10/phb-errata-targets-and-timing-prior.json',
  'phb-errata-main-rules': 'history/2026-12-10/phb-errata-main-rules-prior.json',
  'heroes-feast-phb-errata': 'history/2026-12-10/heroes-feast-phb-errata-prior.json',
  'named-spell-limits': 'history/2026-12-10/named-spell-limits-prior.json',
  'named-spell-choices': 'history/2026-12-10/named-spell-choices-prior.json',
  'named-spell-boundaries': 'history/2026-12-10/named-spell-boundaries-prior.json',
  'six-faces-censer': 'history/2026-12-10/six-faces-censer.json',
  'spell-scroll-copying': 'history/2026-12-09/spell-scroll-copying-prior.json',
  'shield-guardian-concentration': 'history/2026-12-09/shield-guardian-concentration-prior.json',
  'goggles-darkvision': 'history/2026-12-09/goggles-darkvision-prior.json',
  'thaumaturgy-own-voice': 'history/2026-12-09/srd51-cantrips-before-thaumaturgy.json',
  'continual-flame-magical-darkness': 'history/2026-12-09/srd51-level-two-before-continual-flame.json',
  [suggestionCharmedBatch]: 'history/2026-12-09/suggestion-charmed-prior.json',
  [magicMissileShieldBatch]: 'history/2026-12-09/magic-missile-shield-link-prior.json',
  [chainFamiliarBatch]: 'history/2026-12-09/chain-familiar-references-prior.json',
  [mountedCombatBatch]: 'history/2026-12-09/mounted-combat-references-prior.json',
  [greaterSteedBatch]: 'history/2026-12-09/greater-steed-forms-prior.json',
  'demon-summon-references': 'history/2026-12-09/demon-summon-references-prior.json',
  'dawn-sunlight': 'history/2026-12-09/dawn-sunlight-prior.json',
  'xge-visibility-and-concentration': 'history/2026-12-09/xge-visibility-and-concentration-prior.json',
  [woodlandFormsBatch]: areaHistory + 'woodland-and-animal-forms-prior.json',
  [planarBindingTimingBatch]: areaHistory + 'planar-binding-timing-prior.json',
  [minorElementalsBatch]: areaHistory + 'conjure-minor-elementals-prior.json',
  [areaEntryBatch]: areaHistory + 'spell-area-entry-prior.json',
  [eepcEffectsBatch]: areaHistory + 'eepc-effect-boundaries-prior.json',
  [areaEffectsBatch]: areaHistory + 'spell-area-effects-prior.json',
  [castingBatch]: areaHistory + 'spell-casting-boundaries-prior.json',
  [hitPointBatch]: areaHistory + 'spell-hit-point-boundaries-prior.json',
};
const intermediateVersions = {
  ...Object.fromEntries(Object.entries(previousHitPointSpellBatches).map(([batch, id]) => [batch, [{
      ids: [id],
      snapshot: priorFiles[hitPointSpellLinksBatch],
      upgrades: 'history/2026-12-18/hit-point-spell-links-historic-upgrades.json',
    }]])),
  'phb-spell-boundaries': [{
    ids: ["srd51:2014:spell:sanctuary","srd51:2014:spell:levitate"], snapshot: priorFiles['phb-errata-targets-and-timing'],
    upgrades: 'history/2026-12-10/phb-errata-targets-and-timing-historic-upgrades.json',
  }, {
    ids: ["srd51:2014:spell:contagion"], snapshot: priorFiles['phb-errata-main-rules'],
    upgrades: 'history/2026-12-10/phb-errata-main-rules-historic-upgrades.json',
  }],
  [areaEffectsBatch]: [{
    ids: ["srd51:2014:spell:sleet-storm"], snapshot: priorFiles['phb-errata-targets-and-timing'],
    upgrades: 'history/2026-12-10/phb-errata-targets-and-timing-historic-upgrades.json',
  }, { ids: ['srd51:2014:spell:black-tentacles'], snapshot: priorFiles['named-spell-limits'], upgrades: 'history/2026-12-10/named-spell-limits-historic-upgrades.json' }],
  'named-spell-choices': [{ ids: ['srd51:2014:spell:magnificent-mansion'], snapshot: priorFiles['named-spell-limits'], upgrades: 'history/2026-12-10/named-spell-limits-historic-upgrades.json' }],
  'false-aura-and-physical-illusions': [{ ids: ['srd51:2014:spell:arcanists-magic-aura'], snapshot: priorFiles['named-spell-choices'], upgrades: 'history/2026-12-10/named-spell-choices-historic-upgrades.json' }],
  'arcane-hand-and-strength-effects': [{ ids: ['srd51:2014:spell:arcane-hand'], snapshot: priorFiles['named-spell-choices'], upgrades: 'history/2026-12-10/named-spell-choices-historic-upgrades.json' }],
  'shelters-and-sensors': [{ ids: ['srd51:2014:spell:tiny-hut'], snapshot: priorFiles['named-spell-boundaries'], upgrades: 'history/2026-12-10/named-spell-boundaries-historic-upgrades.json' }],
  'ethereal-and-temporary-objects': [{ ids: ['srd51:2014:spell:secret-chest'], snapshot: priorFiles['named-spell-boundaries'], upgrades: 'history/2026-12-10/named-spell-boundaries-historic-upgrades.json' }],
  'sage-advice-cover-and-attacks': [{ ids: ['srd51:2014:spell:resilient-sphere'], snapshot: priorFiles['named-spell-boundaries'], upgrades: 'history/2026-12-10/named-spell-boundaries-historic-upgrades.json' }],
  'lighting-and-magical-darkness': [{ids: ['srd51:2014:spell:continual-flame'], snapshot: priorFiles['continual-flame-magical-darkness'],
    upgrades: 'history/2026-12-09/continual-flame-historic-upgrades.json'}],
  'everyday-cantrip-options': [{ids: ['srd51:2014:spell:thaumaturgy'], snapshot: priorFiles['thaumaturgy-own-voice'],
    upgrades: 'history/2026-12-09/thaumaturgy-historic-upgrades.json'}],
  'fear-charm-and-distraction': [{
    ids: [calmEmotionsId], snapshot: priorFiles[suggestionCharmedBatch],
    upgrades: 'history/2026-12-09/suggestion-charmed-historic-upgrades.json',
  }],
  'darts-rebuke-and-self-change': [{
    ids: [magicMissileId], snapshot: priorFiles[magicMissileShieldBatch],
    upgrades: 'history/2026-12-09/magic-missile-shield-link-historic-upgrades.json',
  }],
  [greaterSteedBatch]: [{ ids: ['legacy:2014:spell:find-greater-steed'], snapshot: priorFiles[mountedCombatBatch] }],
  'phb-targets-and-summons': [{
    ids: ["srd51:2014:spell:unseen-servant"], snapshot: priorFiles['phb-errata-targets-and-timing'],
    upgrades: 'history/2026-12-10/phb-errata-targets-and-timing-historic-upgrades.json',
  }, {
    ids: ["srd51:2014:spell:acid-splash"], snapshot: priorFiles['phb-errata-main-rules'],
    upgrades: 'history/2026-12-10/phb-errata-main-rules-historic-upgrades.json',
  }, {
    ids: ['srd51:2014:spell:find-steed'], snapshot: priorFiles[mountedCombatBatch],
    upgrades: 'history/2026-12-09/mounted-combat-historic-upgrades.json',
  }, {
    ids: ['srd51:2014:spell:find-familiar'], snapshot: priorFiles[chainFamiliarBatch],
    upgrades: 'history/2026-12-09/chain-familiar-references-historic-upgrades.json',
  }],
  [spellOptionsBatch]: [{
    ids: [planarBindingId],
    snapshot: priorFiles[planarBindingTimingBatch],
    upgrades: areaHistory + 'planar-binding-timing-historic-upgrades.json',
  }],
  [conjurationBatch]: [{
    ids: [minorElementalsId],
    snapshot: priorFiles[minorElementalsBatch],
    upgrades: areaHistory + 'conjure-minor-elementals-historic-upgrades.json',
  }, {
    ids: woodlandFormIds,
    snapshot: priorFiles[woodlandFormsBatch],
    upgrades: areaHistory + 'woodland-and-animal-forms-historic-upgrades.json',
  }],
  'phb-errata-notes': [{
    ids: ["srd51:2014:spell:color-spray","srd51:2014:spell:call-lightning"], snapshot: priorFiles['phb-errata-main-rules'],
    upgrades: 'history/2026-12-10/phb-errata-main-rules-historic-upgrades.json',
  }, {
    ids: ['srd51:2014:spell:sleet-storm'],
    snapshot: priorFiles[areaEffectsBatch],
    upgrades: areaHistory + 'spell-area-effects-historic-upgrades.json',
  }],
  'sage-advice-spell-details': [{
    ids: ['srd51:2014:spell:polymorph'],
    snapshot: priorFiles[hitPointBatch],
    upgrades: areaHistory + 'spell-hit-point-boundaries-historic-upgrades.json',
  }, {
    ids: [suggestionId], snapshot: priorFiles[suggestionCharmedBatch],
    upgrades: 'history/2026-12-09/suggestion-charmed-historic-upgrades.json',
  }],
};
const batches = {
  [hitPointSpellLinksBatch]: Object.values(previousHitPointSpellBatches),
  'setting-feat-spell-links': [
    'legacy:2014:mechanic:feat-gift-of-metallic-dragon',
    'legacy:2014:mechanic:feat-svirfneblin-magic',
    'legacy:2014:mechanic:feat-cartomancer',
  ],
  'xgte-feat-spell-links': [
    'legacy:2014:mechanic:feat-drow-high-magic',
    'legacy:2014:mechanic:feat-wood-elf-magic',
    'legacy:2014:mechanic:feat-fey-teleportation',
  ],
  'tasha-feat-spell-links': [
    'legacy:2014:mechanic:feat-fey-touched',
    'legacy:2014:mechanic:feat-shadow-touched',
    'legacy:2014:mechanic:feat-telekinetic',
    'legacy:2014:mechanic:feat-telepathic',
  ],
  'strixhaven-feat-links': ['legacy:2014:mechanic:feat-strixhaven-initiate', 'legacy:2014:mechanic:feat-strixhaven-mascot'],
  'feat-usage': ['legacy:2014:mechanic:feat-grappler', 'legacy:2014:mechanic:feat-magic-initiate'],
  'suffocation-dying': ['srd51:2014:mechanic:suffocating'],
  'tasha-artillerist-cannon': ["legacy:2014:mechanic:artificer-tasha-eldritch-cannon-creation","legacy:2014:mechanic:artificer-tasha-eldritch-cannon-modes"],
  'tasha-artificer-tool-features': ['legacy:2014:mechanic:artificer-tasha-magical-tinkering', 'legacy:2014:mechanic:artificer-tasha-right-tool-for-the-job'],
  'tasha-infusion-lifecycle': ['legacy:2014:mechanic:artificer-tasha-known-and-active-infusions'],
  'tasha-infusion-index-link': ['legacy:2014:mechanic:artificer-tasha-known-and-active-infusions'],
  "tasha-alchemist-boldness": ["legacy:2014:mechanic:artificer-tasha-alchemist-elixir-effects"],
  "tasha-armorer-class-link": ["legacy:2014:mechanic:artificer-tasha-class"],
  "tasha-battle-smith-class-link": ["legacy:2014:mechanic:artificer-tasha-class"],
  "tasha-alchemist-class-link": ["legacy:2014:mechanic:artificer-tasha-class"],
  "tasha-artificer-progression-links": ["legacy:2014:mechanic:artificer-tasha-level-progression"],
  'srd51-class-reference-links': ['srd51:2014:mechanic:sorcerer-class','srd51:2014:mechanic:warlock-class','srd51:2014:mechanic:druid-class','srd51:2014:mechanic:wizard-class'],
  'grapple-shove-incapacitated': ['srd51:2014:mechanic:grappling','srd51:2014:mechanic:shoving'],
  'item-spell-context': ['srd51:2014:mechanic:spells-from-items', 'srd51:2014:item:staff-of-fire'],
  'components-and-concentration': ['srd51:2014:mechanic:concentration', 'srd51:2014:mechanic:spell-components'],
  'ritual-and-casting': ['srd51:2014:mechanic:ritual-casting', 'srd51:2014:mechanic:longer-casting'],
  'ready-and-reactions': ['srd51:2014:mechanic:reactions', 'srd51:2014:mechanic:ready'],
  'phb-errata-targets-and-timing': [
    'srd51:2014:spell:sanctuary',
    'srd51:2014:spell:unseen-servant',
    'srd51:2014:spell:levitate',
    'srd51:2014:spell:sleet-storm',
  ],
  'phb-errata-main-rules': [
    'srd51:2014:spell:acid-splash',
    'srd51:2014:spell:color-spray',
    'srd51:2014:spell:call-lightning',
    'srd51:2014:spell:contagion',
  ],
  'heroes-feast-phb-errata': ['srd51:2014:spell:heroes-feast'],
  'named-spell-limits': [
    'srd51:2014:spell:black-tentacles',
    'srd51:2014:spell:freezing-sphere',
    'srd51:2014:spell:arcane-sword',
    'srd51:2014:spell:magnificent-mansion',
  ],
  'named-spell-choices': [
    'srd51:2014:spell:arcanists-magic-aura',
    'srd51:2014:spell:arcane-hand',
    'srd51:2014:spell:instant-summons',
    'srd51:2014:spell:magnificent-mansion',
  ],
  'named-spell-boundaries': [
    'srd51:2014:spell:tiny-hut',
    'srd51:2014:spell:secret-chest',
    'srd51:2014:spell:resilient-sphere',
  ],
  'six-faces-censer': ['legacy:2014:item:censer-of-blood'],
  'spell-scroll-copying': ['srd51:2014:item:spell-scroll'],
  'shield-guardian-concentration': ['srd51:2014:monster:shield-guardian'],
  'goggles-darkvision': ['srd51:2014:item:goggles-of-night'],
  'thaumaturgy-own-voice': ['srd51:2014:spell:thaumaturgy'],
  'continual-flame-magical-darkness': ['srd51:2014:spell:continual-flame'],
  [suggestionCharmedBatch]: [suggestionId, calmEmotionsId],
  [magicMissileShieldBatch]: [magicMissileId],
  [chainFamiliarBatch]: ['srd51:2014:spell:find-familiar'],
  [mountedCombatBatch]: ['srd51:2014:spell:find-steed', 'legacy:2014:spell:find-greater-steed'],
  [greaterSteedBatch]: ['legacy:2014:spell:find-greater-steed'],
  [eepcEffectsBatch]: [
    'eepc:2014:spell:catapult',
    'eepc:2014:spell:ice-knife',
    'eepc:2014:spell:storm-sphere',
  ],
  divination: spellIds,
  'teleportation-and-control': teleportationAndControlSpellIds,
  'animal-friendship': [animalFriendshipSpellId],
  'ward-and-slow': wardAndSlowSpellIds,
  'phb-errata-notes': phbErrataNoteSpellIds,
  'phb-targets-and-summons': phbTargetsAndSummonsSpellIds,
  'phb-spell-boundaries': phbSpellBoundaryIds,
  'darkvision-reference': darkvisionReferenceIds,
  'sage-advice-dispel-and-heroism': sageAdviceSpellIds,
  'sage-advice-spell-details': sageAdviceSpellDetailIds,
  [conjurationBatch]: sageAdviceConjurationSpellIds,
  [minorElementalsBatch]: [minorElementalsId],
  [woodlandFormsBatch]: woodlandFormIds,
  'sage-advice-damage-and-actions': sageAdviceDamageAndActionSpellIds,
  [areaEntryBatch]: sageAdviceAreaEntrySpellIds,
  [areaEffectsBatch]: sageAdviceAreaEffectSpellIds,
  [spellOptionsBatch]: sageAdviceSpellOptionIds,
  [planarBindingTimingBatch]: ['srd51:2014:spell:conjure-elemental', planarBindingId],
  [castingBatch]: sageAdviceSpellCastingIds,
  [magicItemBatch]: magicItemSpellReferenceIds,
  [giantInsectBatch]: ['srd51:2014:spell:giant-insect'],
  'sage-advice-cover-and-attacks': coverAndAttackSpellIds,
  [hitPointBatch]: hitPointSpellIds,
  'stabilization-and-death-ward': stabilizationSpellIds,
  'revival-deadlines': ['srd51:2014:spell:revivify', 'srd51:2014:spell:raise-dead'],
  'reincarnation-reference': ['srd51:2014:spell:reincarnate'],
  'restoration-and-curses': restorationAndCursesIds,
  'curse-options-and-memory': curseOptionsAndMemoryIds,
  [invisibilityReferencesBatch]: [
    'srd51:2014:spell:faerie-fire',
    'srd51:2014:spell:invisibility',
    'srd51:2014:spell:greater-invisibility',
    'srd51:2014:spell:see-invisibility',
  ],
  'restoration-curses-and-memory': [...restorationAndCursesIds, ...curseOptionsAndMemoryIds],
  'poison-detection-and-treatment': [
    'srd51:2014:spell:detect-poison-and-disease',
    'srd51:2014:spell:purify-food-and-drink',
    'srd51:2014:spell:protection-from-poison',
    'srd51:2014:spell:lesser-restoration',
  ],
  'water-options-and-movement': waterOptionSpellIds,
  'damage-resistance-boundaries': [
    'srd51:2014:spell:protection-from-energy',
    'srd51:2014:spell:stoneskin',
    'srd51:2014:spell:warding-bond',
  ],
  'healing-and-hit-point-limits': [
    'srd51:2014:spell:cure-wounds',
    'srd51:2014:spell:healing-word',
    'srd51:2014:spell:mass-healing-word',
    'srd51:2014:spell:mass-cure-wounds',
    'srd51:2014:spell:aid',
  ],
  'armor-class-protection': [
    'srd51:2014:spell:shield',
    'srd51:2014:spell:shield-of-faith',
    'srd51:2014:spell:barkskin',
  ],
  'creature-protection-and-banishment': [
    'srd51:2014:spell:protection-from-evil-and-good',
    'srd51:2014:spell:dispel-evil-and-good',
    'srd51:2014:spell:banishment',
  ],
  'air-movement-and-falling': [
    'srd51:2014:spell:fly',
    'srd51:2014:spell:feather-fall',
    'srd51:2014:spell:spider-climb',
    'srd51:2014:spell:gaseous-form',
  ],
  'alarm-and-lock-boundaries': [
    'srd51:2014:spell:alarm',
    'srd51:2014:spell:arcane-lock',
    'srd51:2014:spell:knock',
  ],
  'disguises-and-silent-image': [
    'srd51:2014:spell:disguise-self',
    'srd51:2014:spell:seeming',
    'srd51:2014:spell:silent-image',
  ],
  'lighting-and-magical-darkness': [
    'srd51:2014:spell:light',
    'srd51:2014:spell:darkness',
    'srd51:2014:spell:daylight',
    'srd51:2014:spell:dancing-lights',
    'srd51:2014:spell:continual-flame',
  ],
  'visibility-and-wind-lines': [
    'srd51:2014:spell:fog-cloud',
    'srd51:2014:spell:gust-of-wind',
    'srd51:2014:spell:blur',
  ],
  'travel-and-dash': [
    'srd51:2014:spell:expeditious-retreat',
    'srd51:2014:spell:longstrider',
    'srd51:2014:spell:floating-disk',
    'srd51:2014:spell:phantom-steed',
  ],
  'shelters-and-sensors': [
    'srd51:2014:spell:rope-trick',
    'srd51:2014:spell:tiny-hut',
    'srd51:2014:spell:arcane-eye',
    'srd51:2014:spell:clairvoyance',
  ],
  'spoken-and-sent-messages': [
    'srd51:2014:spell:message',
    'srd51:2014:spell:sending',
    'srd51:2014:spell:comprehend-languages',
    'srd51:2014:spell:tongues',
    'srd51:2014:spell:magic-mouth',
  ],
  'spell-attacks-and-weapon-enchantment': [
    'srd51:2014:spell:flame-blade',
    'srd51:2014:spell:flaming-sphere',
    'srd51:2014:spell:magic-weapon',
  ],
  'everyday-cantrip-options': [
    'srd51:2014:spell:mage-hand',
    'srd51:2014:spell:mending',
    'srd51:2014:spell:prestidigitation',
    'srd51:2014:spell:druidcraft',
    'srd51:2014:spell:thaumaturgy',
  ],
  'check-and-save-bonuses': [
    'srd51:2014:spell:guidance',
    'srd51:2014:spell:resistance',
    'srd51:2014:spell:bless',
    'srd51:2014:spell:bane',
  ],
  'conditions-and-repeated-saves': [
    'srd51:2014:spell:hold-person',
    'srd51:2014:spell:hold-monster',
    'srd51:2014:spell:blindness-deafness',
    'srd51:2014:spell:hypnotic-pattern',
  ],
  'terrain-and-restraint-boundaries': [
    'srd51:2014:spell:entangle',
    'srd51:2014:spell:grease',
    'srd51:2014:spell:web',
    'srd51:2014:spell:spike-growth',
    'srd51:2014:spell:plant-growth',
  ],
  'fear-charm-and-distraction': [
    'srd51:2014:spell:charm-person',
    'srd51:2014:spell:calm-emotions',
    'srd51:2014:spell:enthrall',
    'srd51:2014:spell:fear',
  ],
  'questions-thoughts-and-truth': [
    'srd51:2014:spell:detect-thoughts',
    'srd51:2014:spell:zone-of-truth',
    'srd51:2014:spell:speak-with-dead',
    'srd51:2014:spell:speak-with-animals',
    'srd51:2014:spell:speak-with-plants',
  ],
  'concealment-and-divination-boundaries': [
    'srd51:2014:spell:pass-without-trace',
    'srd51:2014:spell:nondetection',
    'srd51:2014:spell:private-sanctum',
    'srd51:2014:spell:illusory-script',
  ],
  'finding-and-detection-boundaries': [
    'srd51:2014:spell:find-traps',
    'srd51:2014:spell:locate-object',
    'srd51:2014:spell:locate-creature',
  ],
  'divination-and-outside-answers': [
    'srd51:2014:spell:divination',
    'srd51:2014:spell:commune',
    'srd51:2014:spell:commune-with-nature',
    'srd51:2014:spell:contact-other-plane',
  ],
  'spell-area-and-object-effects': [
    'srd51:2014:spell:thunderwave',
    'srd51:2014:spell:shatter',
    'srd51:2014:spell:burning-hands',
    'srd51:2014:spell:lightning-bolt',
  ],
  'compulsion-confusion-and-beast-control': [
    'srd51:2014:spell:compulsion',
    'srd51:2014:spell:confusion',
    'srd51:2014:spell:dominate-beast',
  ],
  'spoken-orders-and-sleep-thresholds': [
    'srd51:2014:spell:command',
    'srd51:2014:spell:sleep',
    'srd51:2014:spell:geas',
  ],
  'dreams-and-illusory-double': [
    'srd51:2014:spell:dream',
    'srd51:2014:spell:phantasmal-killer',
    'srd51:2014:spell:mislead',
  ],
  'consecration-and-living-barriers': [
    'srd51:2014:spell:detect-evil-and-good',
    'srd51:2014:spell:hallow',
    'srd51:2014:spell:antilife-shell',
  ],
  'animal-messenger-and-awakening': [
    'srd51:2014:spell:animal-messenger',
    'srd51:2014:spell:locate-animals-or-plants',
    'srd51:2014:spell:awaken',
  ],
  'mixed-damage-and-cold-areas': [
    'srd51:2014:spell:ice-storm',
    'srd51:2014:spell:flame-strike',
    'srd51:2014:spell:cone-of-cold',
  ],
  'wall-triggers-and-panel-limits': [
    'srd51:2014:spell:wind-wall',
    'srd51:2014:spell:wall-of-fire',
    'srd51:2014:spell:wall-of-stone',
  ],
  'false-aura-and-physical-illusions': [
    'srd51:2014:spell:arcanists-magic-aura',
    'srd51:2014:spell:hallucinatory-terrain',
    'srd51:2014:spell:passwall',
  ],
  'contact-damage-and-recurring-effects': [
    'srd51:2014:spell:heat-metal',
    'srd51:2014:spell:ray-of-enfeeblement',
    'srd51:2014:spell:insect-plague',
  ],
  'necrotic-damage-and-healing': [
    'srd51:2014:spell:inflict-wounds',
    'srd51:2014:spell:vampiric-touch',
    'srd51:2014:spell:blight',
  ],
  'arcane-hand-and-strength-effects': [
    'srd51:2014:spell:arcane-hand',
    'srd51:2014:spell:enlarge-reduce',
    'srd51:2014:spell:enhance-ability',
  ],
  'animated-and-shaped-objects': [
    'srd51:2014:spell:animate-objects',
    'srd51:2014:spell:fabricate',
    'srd51:2014:spell:stone-shape',
  ],
  'ethereal-and-temporary-objects': [
    'srd51:2014:spell:blink',
    'srd51:2014:spell:secret-chest',
    'srd51:2014:spell:creation',
  ],
  'watch-and-legend-knowledge': [
    'srd51:2014:spell:faithful-hound',
    'srd51:2014:spell:telepathic-bond',
    'srd51:2014:spell:legend-lore',
  ],
  'spell-hits-and-retaliation': [
    'srd51:2014:spell:acid-arrow',
    'srd51:2014:spell:scorching-ray',
    'srd51:2014:spell:fire-shield',
  ],
  'water-creation-and-surface-movement': [
    'srd51:2014:spell:create-or-destroy-water',
    'srd51:2014:spell:water-breathing',
    'srd51:2014:spell:water-walk',
  ],
  'tree-stone-and-circle-travel': [
    'srd51:2014:spell:teleportation-circle',
    'srd51:2014:spell:tree-stride',
    'srd51:2014:spell:meld-into-stone',
  ],
  'omens-weapon-and-temporary-hits': [
    'srd51:2014:spell:augury',
    'srd51:2014:spell:false-life',
    'srd51:2014:spell:divine-favor',
  ],
  'aimed-cantrips-and-timing': [
    'srd51:2014:spell:fire-bolt',
    'srd51:2014:spell:ray-of-frost',
    'srd51:2014:spell:true-strike',
  ],
  'cantrip-rays-flame-and-reactions': [
    'srd51:2014:spell:eldritch-blast',
    'srd51:2014:spell:produce-flame',
    'srd51:2014:spell:shocking-grasp',
  ],
  'saving-throw-cantrip-conditions': [
    'srd51:2014:spell:poison-spray',
    'srd51:2014:spell:sacred-flame',
    'srd51:2014:spell:vicious-mockery',
  ],
  'group-healing-and-supplies': [
    'srd51:2014:spell:prayer-of-healing',
    'srd51:2014:spell:beacon-of-hope',
    'srd51:2014:spell:create-food-and-water',
  ],
  'marks-smite-and-guiding-attack': [
    'srd51:2014:spell:hunters-mark',
    'srd51:2014:spell:branding-smite',
    'srd51:2014:spell:guiding-bolt',
  ],
  'darts-rebuke-and-self-change': [
    'srd51:2014:spell:magic-missile',
    'srd51:2014:spell:hellish-rebuke',
    'srd51:2014:spell:alter-self',
  ],
  'wall-of-force-escape-limits': [
    'srd51:2014:spell:wall-of-force',
  ],
  'demon-summon-references': ['legacy:2014:spell:summon-lesser-demons', 'legacy:2014:spell:summon-greater-demon'],
  'dawn-sunlight': ['legacy:2014:spell:dawn'],
  'xge-visibility-and-concentration': ['legacy:2014:spell:mind-spike', 'legacy:2014:spell:sickening-radiance', 'legacy:2014:spell:synaptic-static'],
  'illusion-effect-boundaries': illusionEffectSpellIds,
  'sage-advice-spell-casting-from-original': sageAdviceSpellCastingIds,
};

batches[featSpellLinkRelease] = featSpellLinkBatches.flatMap(name => batches[name]);

export function updateReviewedSpellClarifications(database, mode, batch = 'divination') {
  if (!['--preview', '--apply', '--rollback'].includes(mode)) throw new Error('Invalid update mode');
  if (!Object.hasOwn(batches, batch)) throw new Error('Unknown reviewed spell batch');
  const ids = batches[batch];

  const { bundle, upgrades } = bundledCatalog();
  const readCatalog = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
  const prior = [priorFiles[batch] ?? 'history/2026-11-28/bundled-catalog.json'].flat().flatMap(file => readCatalog(file).entries);
  let currentEntries = bundle.entries;
  let knownUpgrades = upgrades;
  const files = supplementalFiles[batch];
  if (files) {
    currentEntries = [...currentEntries, ...files.flatMap(file => readCatalog(file).entries)];
    knownUpgrades = [...upgrades, ...reviewedSupplementalUpgrades()];
  }
  for (const { ids: intermediateIds, snapshot, upgrades: upgradePath } of intermediateVersions[batch] ?? []) {
    // Keep earlier releases reversible with their exact intermediate cards.
    const cards = new Map(readCatalog(snapshot).entries
      .filter(entry => intermediateIds.includes(entry.id)).map(entry => [entry.id, entry]));
    if (cards.size !== intermediateIds.length) throw new Error('Missing intermediate spell cards for ' + batch);
    currentEntries = currentEntries.map(entry => cards.get(entry.id) ?? entry);
    if (upgradePath) knownUpgrades = [...knownUpgrades, ...readCatalog(upgradePath)];
  }
  const selected = entries => validateCatalog({ schemaVersion: 1, entries: entries.filter(entry => ids.includes(entry.id)) });
  const previousCards = selected(prior);
  const targets = selected(currentEntries).map(next => {
    const previous = previousCards.find(entry => entry.id === next.id);
    if (!isKnownBundledUpgrade(previous, next, knownUpgrades)) throw new Error('Missing reviewed version pair for ' + next.id);
    return mode === '--rollback' ? { from: next, to: previous } : { from: previous, to: next };
  });
  if (targets.length !== ids.length) throw new Error('Missing bundled catalog card');
  const proposed = new Map(targets.map(({to}) => [to.id, to]));
  const allowedReferences = mode === '--rollback' ? [] : installableReferenceIds[batch] ?? [];
  const referenceEntries = allowedReferences.length ? validateCatalog({
    schemaVersion: 1, entries: [...bundle.entries, ...reviewedSupplementalReferences()].filter(entry => allowedReferences.includes(entry.id)),
  }) : [];
  const publishedReferences = new Map(referenceEntries.map(entry => [entry.id, entry]));

  database.exec('BEGIN IMMEDIATE');
  try {
    const read = database.prepare('SELECT entry_json FROM catalog_entries WHERE id = ?');
    const write = database.prepare('UPDATE catalog_entries SET entry_json = ? WHERE id = ?');
    const pending = targets.filter(({from, to}) => {
      const row = read.get(to.id);
      if (!row) throw new Error('Missing installed catalog card ' + to.id);
      if (row.entry_json === JSON.stringify(to)) return false;
      if (row.entry_json !== JSON.stringify(from)) throw new Error('Unreviewed version of ' + to.id);
      return true;
    });
    const newLinks = new Set(targets.flatMap(({from, to}) => to.links.filter(link => !from.links.includes(link))));
    // Only traverse paths introduced by this batch, so rollback can remove a broken link.
    // Install only explicitly approved bundled references. Existing records survive rollback.
    const pendingReferences = [];
    for (const link of newLinks) {
      const row = read.get(link);
      const entry = row
        ? proposed.get(link) ?? JSON.parse(row.entry_json)
        : publishedReferences.get(link);
      if (!entry) throw new Error('Missing linked catalog card ' + link);
      if (entry.id !== link || !isReviewedCatalogEntry(entry)) throw new Error('Unreviewed linked catalog card ' + link);
      if (!row) pendingReferences.push(entry);
      for (const next of entry.links) newLinks.add(next);
    }
    if (mode !== '--preview') {
      const insert = database.prepare('INSERT INTO catalog_entries (id, entry_json) VALUES (?, ?)');
      for (const entry of pendingReferences) insert.run(entry.id, JSON.stringify(entry));
      for (const {to} of pending) {
        if (write.run(JSON.stringify(to), to.id).changes !== 1) throw new Error('Unable to update ' + to.id);
      }
    }
    database.exec('COMMIT');
    const result = {mode, pending: pending.map(({to}) => to.id), changed: mode === '--preview' ? 0 : pending.length};
    if (Object.hasOwn(installableReferenceIds, batch)) {
      result.pendingReferences = pendingReferences.map(entry => entry.id);
      result.addedReferences = mode === '--preview' ? 0 : pendingReferences.length;
    }
    return result;
  } catch (error) {
    database.exec('ROLLBACK');
    throw error;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [filename, mode, batch, ...rest] = process.argv.slice(2);
  if (!filename || rest.length || !['--preview', '--apply', '--rollback'].includes(mode)) {
    throw new Error('Usage: node scripts/update-reviewed-spell-clarifications.mjs DATABASE --preview|--apply|--rollback [' + Object.keys(batches).join('|') + ']');
  }
  if (!statSync(filename).isFile()) throw new Error('Use an existing SQLite file');
  const database = new DatabaseSync(filename);
  try {
    console.log(JSON.stringify(updateReviewedSpellClarifications(database, mode, batch)));
  } finally {
    database.close();
  }
}
