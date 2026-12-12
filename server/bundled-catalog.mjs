import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {AppError} from './state.mjs';

// Explicit allowlist: personal files and coverage manifests are never imported.
const files=['references.json','srd51-spells.json','srd51-utility-spells.json','srd51-cantrips.json','srd51-level-one-support.json','srd51-level-one-combat.json','srd51-level-one-exploration.json','srd51-level-two.json','srd51-level-three.json','srd51-level-four.json','srd51-level-five-support.json','srd51-level-five.json','srd51-level-six.json','srd51-level-seven.json','srd51-level-eight.json','srd51-level-nine.json','srd51-elementals.json','srd51-created-undead.json','srd51-humanoid-encounters.json','srd51-encounter-threats.json','srd51-stone-encounters.json','srd51-dungeon-encounters.json','srd51-dungeon-crawlers.json','srd51-oozes.json','srd51-forest.json','srd51-animated-objects.json','srd51-utility-constructs.json','srd51-golems.json','srd51-shadow-undead.json','srd51-spirits.json','srd51-undead-variants.json','srd51-undead-elites.json','srd51-undead-rulers.json','srd51-common-npcs.json','srd51-npc-roles.json','srd51-npc-leaders.json','srd51-npc-casters.json','srd51-npc-specialists.json','srd51-celestials.json','srd51-angels.json','srd51-giants.json','srd51-giant-kin.json','srd51-aberrations.json','srd51-night-fiends.json','srd51-lesser-fiends.json','srd51-devil-guards.json','srd51-metallic-ancients.json','srd51-chromatic-ancients.json','srd51-metallic-adults.json','srd51-chromatic-adults.json','srd51-metallic-young.json','srd51-chromatic-young.json','srd51-dragon-kin.json','srd51-fiend-intrigues.json','srd51-pit-fiend.json','srd51-devil-warriors.json','srd51-devil-enforcers.json','srd51-demon-commanders.json','srd51-demon-horrors.json','srd51-demon-casters.json','srd51-equipment-rules.json','srd51-protective-items.json','srd51-wands.json','srd51-wonder.json','srd51-fire-staff.json','srd51-robe-of-eyes.json','srd51-robe-of-the-archmagi.json','srd51-stone-of-good-luck.json','srd51-stone-of-controlling-earth-elementals.json','srd51-brazier-of-commanding-fire-elementals.json','srd51-censer-of-controlling-air-elementals.json','srd51-bowl-of-commanding-water-elementals.json','srd51-ring-of-elemental-command.json','srd51-lantern-of-revealing.json','srd51-luck-blade-and-cloak-of-the-bat.json','srd51-folding-boat.json','srd51-dust-of-dryness.json','srd51-chime-of-opening.json','srd51-dust-of-disappearance.json','srd51-eversmoking-bottle.json','srd51-eyes-of-minute-seeing.json','srd51-eyes-of-the-eagle.json','srd51-eyes-of-charming.json','srd51-feather-token.json','srd51-flame-tongue.json','srd51-frost-brand.json','srd51-gem-of-brightness.json','srd51-gem-of-seeing.json','srd51-giant-slayer.json','srd51-glamoured-studded-leather.json','srd51-gloves-of-missile-snaring.json','srd51-gloves-of-swimming-and-climbing.json','srd51-handy-haversack.json','srd51-helm-of-brilliance.json','srd51-helm-of-telepathy.json','srd51-helm-of-teleportation.json','srd51-holy-avenger.json','srd51-horn-of-blasting.json','srd51-horn-of-valhalla.json','srd51-horseshoes-of-a-zephyr.json','srd51-horseshoes-of-speed.json','srd51-immovable-rod.json','srd51-staff-of-striking.json','srd51-staff-of-withering.json','srd51-rod-of-rulership.json','srd51-staff-of-charming.json','srd51-staff-of-frost.json','srd51-rod-of-alertness.json','srd51-staff-of-healing.json','srd51-staff-of-the-python.json','srd51-rod-of-security.json','srd51-staff-of-swarming-insects.json','srd51-staff-of-the-woodlands.json','srd51-rod-of-absorption.json','srd51-staff-of-power.json','srd51-staff-of-the-magi.json','srd51-staff-of-thunder-and-lightning.json','srd51-rod-of-lordly-might.json','srd51-animated-shield.json','srd51-arrow-catching-shield.json','srd51-shield-of-missile-attraction.json','srd51-spellguard-shield.json','srd51-shield-plus-1.json','srd51-shield-plus-2.json','srd51-shield-plus-3.json','srd51-armor-plus-1.json','srd51-armor-plus-2.json','srd51-armor-plus-3.json','srd51-armor-of-invulnerability.json','srd51-armor-of-resistance.json','srd51-armor-of-vulnerability.json','srd51-demon-armor.json','srd51-dragon-scale-mail.json','srd51-dwarven-plate.json','srd51-elven-chain.json','srd51-plate-armor-of-etherealness.json','srd51-ammunition-plus-1.json','srd51-ammunition-plus-2.json','srd51-ammunition-plus-3.json','srd51-arrow-of-slaying.json','srd51-weapon-plus-1.json','srd51-weapon-plus-2.json','srd51-weapon-plus-3.json','srd51-berserker-axe.json','srd51-dagger-of-venom.json','srd51-dancing-sword.json','srd51-defender.json','srd51-dragon-slayer.json','srd51-dwarven-thrower.json','srd51-hammer-of-thunderbolts.json','srd51-scimitar-of-speed.json','srd51-sun-blade.json','srd51-mace-of-disruption.json','srd51-mace-of-smiting.json','srd51-mace-of-terror.json','srd51-nine-lives-stealer.json','srd51-sword-of-life-stealing.json','srd51-sword-of-sharpness.json','srd51-sword-of-wounding.json','srd51-trident-of-fish-command.json','srd51-vicious-weapon.json','srd51-vorpal-sword.json','srd51-potion-of-animal-friendship.json','srd51-potion-of-clairvoyance.json','srd51-potion-of-climbing.json','srd51-potion-of-diminution.json','srd51-potion-of-flying.json','srd51-potion-of-gaseous-form.json','srd51-oil-of-sharpness.json','srd51-philter-of-love.json','srd51-potion-of-growth.json','srd51-potion-of-heroism.json','srd51-potion-of-invisibility.json','srd51-potion-of-mind-reading.json','srd51-potion-of-poison.json','srd51-potion-of-resistance.json','srd51-potion-of-speed.json','srd51-potion-of-water-breathing.json','srd51-potion-of-hill-giant-strength.json','srd51-potion-of-frost-giant-strength.json','srd51-potion-of-stone-giant-strength.json','srd51-potion-of-fire-giant-strength.json','srd51-potion-of-cloud-giant-strength.json','srd51-potion-of-storm-giant-strength.json','srd51-spell-scroll.json','srd51-amulet-of-the-planes.json','srd51-bead-of-force.json','srd51-belt-of-dwarvenkind.json','srd51-boots-of-the-winterlands.json','srd51-brooch-of-shielding.json','srd51-cape-of-the-mountebank.json','srd51-carpet-of-flying.json','srd51-cloak-of-arachnida.json','srd51-dimensional-shackles.json','srd51-dust-of-sneezing-and-choking.json','srd51-efficient-quiver.json','srd51-efreeti-bottle.json','srd51-necklace-of-fireballs.json','srd51-periapt-of-health.json','srd51-periapt-of-proof-against-poison.json','srd51-wind-fan.json','srd51-winged-boots.json','srd51-robe-of-scintillating-colors.json','srd51-bag-of-devouring.json','srd51-candle-of-invocation.json','srd51-deck-of-illusions.json','srd51-pipes-of-haunting.json','srd51-pipes-of-the-sewers.json','srd51-robe-of-stars.json','srd51-sphere-of-annihilation.json','srd51-talisman-of-pure-good.json','srd51-talisman-of-the-sphere.json','srd51-talisman-of-ultimate-evil.json','srd51-apparatus-of-the-crab.json','srd51-bag-of-beans.json','srd51-deck-of-many-things.json','srd51-gray-bag-of-tricks.json','srd51-rust-bag-of-tricks.json','srd51-tan-bag-of-tricks.json','srd51-elemental-gem-blue-sapphire.json','srd51-elemental-gem-yellow-diamond.json','srd51-elemental-gem-red-corundum.json','srd51-elemental-gem-emerald.json','srd51-belt-of-hill-giant-strength.json','srd51-belt-of-stone-giant-strength.json','srd51-belt-of-frost-giant-strength.json','srd51-belt-of-fire-giant-strength.json','srd51-belt-of-cloud-giant-strength.json','srd51-belt-of-storm-giant-strength.json','srd51-crystal-ball.json','srd51-crystal-ball-of-mind-reading.json','srd51-crystal-ball-of-telepathy.json','srd51-crystal-ball-of-true-seeing.json','srd51-ioun-stone-absorption.json','srd51-ioun-stone-agility.json','srd51-ioun-stone-awareness.json','srd51-ioun-stone-fortitude.json','srd51-ioun-stone-greater-absorption.json','srd51-ioun-stone-insight.json','srd51-ioun-stone-intellect.json','srd51-ioun-stone-leadership.json','srd51-ioun-stone-mastery.json','srd51-ioun-stone-protection.json','srd51-ioun-stone-regeneration.json','srd51-ioun-stone-reserve.json','srd51-ioun-stone-strength.json','srd51-ioun-stone-sustenance.json','srd51-oathbow.json','srd51-instant-fortress.json','srd51-iron-bands-of-binding.json','srd51-javelin-of-lightning.json','srd51-iron-flask.json','srd51-restorative-ointment.json','srd51-manual-of-bodily-health.json','srd51-manual-of-gainful-exercise.json','srd51-manual-of-quickness-of-action.json','srd51-tome-of-clear-thought.json','srd51-tome-of-leadership-and-influence.json','srd51-tome-of-understanding.json','srd51-mantle-of-spell-resistance.json','srd51-medallion-of-thoughts.json','srd51-necklace-of-prayer-beads.json','srd51-manual-of-golems.json','srd51-marvelous-pigments.json','srd51-mirror-of-life-trapping.json','srd51-portable-hole.json','srd51-robe-of-useful-items.json','srd51-ring-of-spell-storing.json','srd51-well-of-many-worlds.json','srd51-wings-of-flying.json','srd51-decanter-of-endless-water.json','srd51-cube-of-force.json','srd51-cubic-gate.json','srd51-ring-of-evasion.json','srd51-ring-of-feather-falling.json','srd51-ring-of-free-action.json','srd51-ring-of-mind-shielding.json','srd51-ring-of-regeneration.json','srd51-ring-of-resistance.json','srd51-ring-of-spell-turning.json','srd51-ring-of-telekinesis.json','srd51-ring-of-animal-influence.json','srd51-ring-of-djinni-summoning.json','srd51-ring-of-invisibility.json','srd51-ring-of-jumping.json','srd51-ring-of-shooting-stars.json','srd51-ring-of-the-ram.json','srd51-ring-of-three-wishes.json','srd51-ring-of-x-ray-vision.json','srd51-djinni.json','srd51-efreeti.json','srd51-magmin.json','srd51-invisible-stalker.json','srd51-dust-mephit.json','srd51-ice-mephit.json','srd51-magma-mephit.json','srd51-steam-mephit.json','srd51-salamander.json','srd51-xorn.json','srd51-plesiosaurus.json','srd51-triceratops.json','srd51-tyrannosaurus-rex.json','srd51-giant-eagle.json','srd51-giant-owl.json','srd51-giant-vulture.json','srd51-axe-beak.json','srd51-blood-hawk.json','srd51-eagle.json','srd51-vulture.json','srd51-black-bear.json','srd51-polar-bear.json','srd51-giant-badger.json','srd51-giant-weasel.json','srd51-giant-shark.json','srd51-hunter-shark.json','srd51-reef-shark.json','srd51-crocodile.json','srd51-giant-crocodile.json','srd51-giant-crab.json','srd51-giant-octopus.json','srd51-giant-sea-horse.json','srd51-killer-whale.json','srd51-giant-poisonous-snake.json','srd51-giant-constrictor-snake.json','srd51-giant-bat.json','srd51-giant-frog.json','srd51-giant-lizard.json','srd51-giant-toad.json','srd51-swarm-of-bats.json','srd51-swarm-of-quippers.json','srd51-swarm-of-rats.json','srd51-swarm-of-poisonous-snakes.json','srd51-swarm-of-insects.json','srd51-swarm-of-ravens.json','srd51-swarm-of-insects-beetles.json','srd51-swarm-of-insects-centipedes.json','srd51-swarm-of-insects-spiders.json','srd51-swarm-of-insects-wasps.json','srd51-giant-centipede.json','srd51-giant-fire-beetle.json','srd51-giant-wasp.json','srd51-giant-wolf-spider.json','srd51-boar.json','srd51-giant-boar.json','srd51-giant-elk.json','srd51-giant-goat.json','srd51-deer.json','srd51-draft-horse.json','srd51-goat.json','srd51-mule.json','srd51-constrictor-snake.json','srd51-flying-snake.json','srd51-giant-rat.json','srd51-diseased-giant-rat.json','srd51-cockatrice.json','srd51-darkmantle.json','srd51-grick.json','srd51-death-dog.json','srd51-winter-wolf.json','srd51-worg.json','srd51-griffon.json','srd51-hippogriff.json','srd51-owlbear.json','srd51-bulette.json','srd51-centaur.json','srd51-chimera.json','srd51-behir.json','srd51-doppelganger.json','srd51-drider.json','srd51-gorgon.json','srd51-hydra.json','srd51-kraken.json','srd51-lamia.json','srd51-manticore.json','srd51-medusa.json','srd51-merrow.json','srd51-guardian-naga.json','srd51-spirit-naga.json','srd51-purple-worm.json','srd51-remorhaz.json','srd51-androsphinx.json','srd51-gynosphinx.json','srd51-tarrasque.json','srd51-duergar.json','srd51-drow.json','srd51-deep-gnome.json','srd51-grimlock.json','srd51-merfolk.json','srd51-sahuagin.json','srd51-half-red-dragon-veteran.json','srd51-werebear.json','srd51-wereboar.json','srd51-wererat.json','srd51-weretiger.json','srd51-werewolf.json','srd51-jackal.json','srd51-scorpion.json','srd51-giant-hyena.json','srd51-hyena.json','srd51-lion.json','srd51-panther.json','srd51-giant-ape.json','srd51-mammoth.json','srd51-saber-toothed-tiger.json','srd51-tiger.json','srd51-stirge.json','srd51-exploration.json','srd51-items.json','srd51-travel-items.json','srd51-ropes.json','srd51-small-beasts.json','srd51-legendary-utilities.json','srd51-oils.json','srd51-monsters.json','srd51-encounter-monsters.json','srd51-familiar-forms.json','srd51-steeds.json','srd51-summoned-forms.json','srd51-conditions.json','srd51-core-rules.json','srd51-combat-rules.json','srd51-artifacts.json'];
function readUpgrades(file) {
  const upgrades=JSON.parse(readFileSync(new URL('../catalog/'+file,import.meta.url),'utf8'));
  if(!Array.isArray(upgrades)||upgrades.some(rule=>!rule||Object.keys(rule).sort().join(',')!=='fromSha256,id,reason,toSha256'||typeof rule.id!=='string'||typeof rule.reason!=='string'||!rule.reason.trim()||rule.reason.length>1000||![rule.fromSha256,rule.toSha256].every(hash=>typeof hash==='string'&&/^[a-f0-9]{64}$/.test(hash))||rule.fromSha256===rule.toSha256))throw new AppError(500,'Неверный список обновлений подборки');
  return upgrades;
}
export function reviewedSupplementalReferences() {
  return [
    'legacy-2014-greater-steed-forms.json',
    'legacy-2014-pixie.json',
    'legacy-2014-flameskull.json',
    'legacy-2014-tressym.json',
    'legacy-2014-six-faces-items.json',
    'legacy-2014-six-faces-utility-items.json',
    'legacy-2014-vampiric-mist.json',
    'legacy-2014-six-faces-guards.json',
    'legacy-2014-six-faces-constructs.json',
    'legacy-2014-six-faces-surface.json',
    'legacy-2014-six-faces-temple.json',
    'legacy-2014-six-faces-yugoloths.json',
    'legacy-2014-six-faces-last-threats.json',
    'legacy-2014-six-faces-lair-hazards.json',
    'legacy-2014-six-faces-final-six.json',
    'legacy-2014-basic-beasts.json',
    'legacy-2014-basic-rules-creatures.json',
    'legacy-2014-potion-of-vitality.json',
    'legacy-2014-combining-magical-effects.json',
    'legacy-2014-spell-targeting-and-areas.json',
    'legacy-2014-spell-resolution.json',
    'legacy-2014-spell-range-duration-slots.json',
    'legacy-2014-wizard-spellbook-preparation.json',
    'legacy-2014-class-spell-recovery.json',
    'legacy-2014-artificer-published-corrections.json',
    'legacy-2014-artificer-eberron-errata.json',
    'legacy-2014-phb-wizard-feat-ammunition.json',
    'legacy-2014-phb-feats-first.json',
    'legacy-2014-phb-feats-remaining.json',
    'legacy-2014-tasha-feats.json',
    'legacy-2014-xgte-feats.json',
    'legacy-2014-setting-feats.json',
    'legacy-2014-bigby-feats.json',
    'legacy-2014-planar-feats.json',
    'legacy-2014-dragonlance-feats.json',
    'legacy-2014-wizard-conjuration.json',
    'legacy-2014-tasha-artillerist.json',
    'legacy-2014-tasha-artificer-basics.json',
    'legacy-2014-tasha-artificer-start-and-progression.json',
    'legacy-2014-tasha-artificer-low-level-infusions.json',
    'legacy-2014-tasha-infusion-references.json',
    'legacy-2014-tasha-replication-tiers.json',
    'legacy-2014-tasha-level-six-infusions.json',
    'legacy-2014-tasha-tools-and-genius.json',
    'legacy-2014-tasha-artificer-later-core.json',
    'legacy-2014-tasha-later-infusions-and-lifetime.json',
    'legacy-2014-tasha-alchemist-foundation.json',
    'legacy-2014-tasha-alchemist-later-features.json',
    'legacy-2014-tasha-armor-of-magical-strength.json',
    'legacy-2014-tasha-infusion-index.json',
    'legacy-2014-tasha-battle-smith.json',
    'legacy-2014-tasha-armorer.json',
    'legacy-2014-tasha-artillerist-later-features.json',
    'legacy-2014-spelljammer-compendium-low.json',
    'legacy-2014-spelljammer-compendium-remaining.json',
    'legacy-2014-minecraft-creatures-first.json',
    'legacy-2014-minecraft-creatures-battle.json',
    'legacy-2014-minecraft-ender-dragon.json',
    'legacy-2014-redbrand-ruffians.json',
    'legacy-2014-eepc-genasi.json',
    'legacy-2014-eepc-other-ancestries.json',
    'legacy-2014-motm-ancestry-versions.json',
    'legacy-2014-motm-genasi.json',
    'legacy-2014-motm-four-ancestries.json',
    'srd51-figurines-of-wondrous-power.json',
    'srd51-ordinary-armor.json',
    'srd51-ordinary-weapons.json',
    'srd51-ordinary-weapon-rules.json',
    'srd51-ordinary-tools.json',
    'srd51-ordinary-adventuring-gear.json',
    'srd51-ordinary-equipment-packs.json',
    'srd51-transport-rules.json',
    'srd51-trade-and-services-rules.json',
    'srd51-ordinary-tack.json',
    'srd51-ordinary-vehicles.json',
    'basic-rules-2014-gaming-sets.json',
    'srd51-wealth-rules.json',
    'srd51-carrying-and-travel-rules.json',
    'srd51-weapon-combat-rules.json',
    'srd51-damage-and-hits-rules.json',
    'srd51-attack-rules.json',
    'srd51-combat-order.json',
    'srd51-turn-rules.json',
    'srd51-movement-rules.json',
    'srd51-combat-space.json',
    'srd51-combat-action-choices.json',
    'srd51-damage-healing.json',
    'srd51-attack-modes.json',
    'srd51-contests-and-hit-points.json',
    'srd51-ability-rolls.json',
    'srd51-passive-and-group-checks.json',
    'srd51-character-abilities-and-adventuring.json',
    'srd51-spellcasting-guide.json',
    'srd51-monster-stat-basics.json',
    'srd51-monster-actions-and-lairs.json',
    'srd51-traps-and-objects.json',
    'srd51-fantasy-afflictions.json',
    'srd51-poisons-and-game-items.json',
    'srd51-character-backgrounds.json',
    'srd51-levels-and-multiclass.json',
    'srd51-races-and-subraces.json',
    'srd51-wizard-class-and-evocation.json',
    'srd51-wizard-level-progression.json',
    'srd51-warlock-pact-boons.json',
    'srd51-warlock-fiend-patron.json',
    'srd51-warlock-invocation-spells.json',
    'srd51-warlock-invocation-effects.json',
    'srd51-sorcerer-core-and-metamagic.json',
    'srd51-sorcerer-draconic-bloodline.json',
    'srd51-rogue-class-and-thief.json',
    'srd51-druid-core-and-wild-shape.json',
    'srd51-druid-circle-of-land.json',
    'srd51-bard-class-and-lore.json',
    'srd51-cleric-class-and-life.json',
    'srd51-fighter-class-and-champion.json',
    'srd51-monk-class-and-open-hand.json',
    'srd51-paladin-class-and-devotion.json',
    'srd51-ranger-class-and-hunter.json',
    'srd51-barbarian-class-and-berserker.json',
    'srd51-ordinary-armor-rules.json',
  ].flatMap(file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8')).entries);
}
export function reviewedSupplementalUpgrades() {
  return readUpgrades('reviewed-supplemental-upgrades.json');
}
export function bundledCatalog() {
  const bundle={schemaVersion:1,entries:files.flatMap(file=>JSON.parse(readFileSync(new URL('../catalog/'+file,import.meta.url),'utf8')).entries)};
  const upgrades=readUpgrades('bundled-upgrades.json');
  const version=createHash('sha256').update(JSON.stringify({bundle,upgrades})).digest('hex');
  const categories=Object.fromEntries(['mechanic','spell','monster','item','artifact'].map(kind=>[kind,bundle.entries.filter(e=>e.kind===kind).length]));
  return {bundle,version,categories,upgrades};
}
export function validateBundledInstall(request,version) {
  if(!request || typeof request!=='object' || Array.isArray(request) || Object.keys(request).length!==1 || typeof request.version!=='string')throw new AppError(422,'Нужна версия просмотренной подборки');
  if(request.version!==version)throw new AppError(409,'Подборка обновилась. Открой предпросмотр заново.');
}
