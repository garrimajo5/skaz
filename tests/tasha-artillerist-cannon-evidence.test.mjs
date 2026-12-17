import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';

const read = path => JSON.parse(readFileSync(new URL('../catalog/'+path, import.meta.url), 'utf8'));
const proof = read('artillerist-cannon-evidence-2014.json');
const entries = read('legacy-2014-tasha-artillerist.json').entries;
const examples = new Map(proof.cases.map(entry => [entry.id, entry]));

test('the public level-three evidence points to the stable Legacy Artillerist cards and errata', () => {
  assert.deepEqual(proof.scope, {
    classId: 'artificer',
    subclassId: 'artillerist',
    classLevel: 3,
    audience: 'synthetic-specification',
  });
  for (const key of ['training','creation','modes']) {
    const entry = entries.find(item => item.id === proof.catalogue[key]);
    assert.equal(entry?.ruleset, '5e-2014');
  }
  const training = entries.find(entry => entry.id === proof.catalogue.training);
  assert.deepEqual([...training.links].sort(), [...proof.catalogue.preparedSpells].sort());
  assert.equal(new URL(proof.sources.eberronErrata.url).hostname, 'media.wizards.com');
  assert.equal(proof.verified.errata.slotExpense, 'for-the-creation');
  assert.equal(proof.verified.errata.universalConditionImmunityStated, false);
  assert.deepEqual(proof.verified.errata.damageImmunities, ['poison','psychic']);
});

test('cannon object stats use class level while Artificer casting uses total proficiency', () => {
  const f = proof.fixture;
  assert.equal(f.totalLevel, f.artificerLevel+f.wizardLevel);
  assert.equal(f.proficiency, 4);
  assert.equal(f.maxCannonHp, f.artificerLevel*proof.verified.object.hpPerArtificerLevel);
  assert.equal(f.spellSaveDc, 8+f.proficiency+f.intelligenceModifier);
  assert.equal(f.spellAttackBonus, f.proficiency+f.intelligenceModifier);
  assert.equal(proof.verified.object.armorClass, 18);
  assert.equal(proof.verified.object.abilityScoreWhenRequired, 10);
});

test('creation, activation, and repair evidence keep their action and resource boundaries', () => {
  assert.equal(examples.size,9);
  assert.equal(examples.get('first-create').expect.slotsSpent,0);
  assert.equal(examples.get('active-cannon').expect.automaticReplacement,false);
  assert.equal(examples.get('unrelated-slot').expect.requiresExplicitCreationSlot,true);
  assert.equal(examples.get('paid-repeat').expect.spellCast,false);
  assert.equal(examples.get('activation-and-movement').given.ownerRangeFeet,proof.verified.activation.ownerRangeFeet);
  assert.ok(examples.get('activation-outside-range').given.ownerRangeFeet>proof.verified.activation.ownerRangeFeet);
  const repair = examples.get('repair-and-end');
  assert.equal(repair.expect.hpAfterRepair,repair.given.cannonHp+repair.given.repairDice.reduce((sum,die)=>sum+die,0));
  assert.equal(repair.expect.endsAtMinutes,proof.verified.object.durationMinutes);
  assert.equal(repair.expect.elapsedTimeReset,false);
});

test('mode scenarios distinguish origin, targets, and temporary hit point replacement', () => {
  const modes = proof.verified.modes;
  const attack = examples.get('ballista-two-target-kinds');
  assert.equal(attack.given.from,modes.forceBallista.from);
  assert.equal(attack.given.targetRangeFeet,modes.forceBallista.rangeFeet);
  assert.equal(attack.expect.objectPushed,false);
  assert.equal(attack.expect.maxCreaturePushFeet,modes.forceBallista.creaturePushFeet);
  assert.equal(modes.flamethrower.save,'dexterity');
  assert.equal(modes.flamethrower.onSave,'half');
  const protector = examples.get('protector-keeps-higher-pool');
  assert.equal(protector.given.selectedDistanceFeet,modes.protector.rangeFeet);
  assert.equal(protector.expect.proposedTemporaryHp,protector.given.roll+proof.fixture.intelligenceModifier);
  assert.equal(protector.expect.canKeep,protector.given.existingTemporaryHp);
  assert.equal(protector.expect.canReplaceWith,protector.expect.proposedTemporaryHp);
  assert.equal(protector.expect.ordinaryHealing,0);
  assert.equal(modes.protector.stacks,false);
});
