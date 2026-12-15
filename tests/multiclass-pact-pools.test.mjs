import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import Casting from '../client/casting.js';
import { ASI_CHOICE } from '../server/class-feats.mjs';
import { classProgression, classResourceMaximums, previewClassLevel } from '../server/class-progression.mjs';
import { templateStats } from '../server/character-stats.mjs';
import { openStore } from '../server/store.mjs';

const abilities = {...templateStats.abilities, int: 16, cha: 14};
const wizardSecond = 'class-wizard-slot-2';
const pact = 'class-warlock-pact-slots';
const wizardSpell = 'srd51:2014:spell:mirror-image';
const warlockSpell = 'srd51:2014:spell:shatter';
const envelope = (store, fields) => ({
  mutationId: randomUUID(),
  expectedRevision: store.read().revision,
  ...fields,
});

test('M05 uses separate resource schedules and class-level feat gates for Wizard and Warlock', () => {
  const ordinarySlots = level => classResourceMaximums('wizard', level, abilities)
    .filter(resource => resource.id.startsWith('class-wizard-slot-'));
  const pactSlots = level => classResourceMaximums('warlock', level, abilities)
    .find(resource => resource.id === pact);
  const pactCircle = level => classProgression('warlock', level).progression.pactSlotLevel;
  assert.deepEqual(ordinarySlots(3).map(({id, max, recovery}) => [id, max, recovery]), [
    ['class-wizard-slot-1',4,'long-rest'],
    [wizardSecond,2,'long-rest'],
  ]);
  assert.equal(pactSlots(3).max, 2);
  assert.equal(pactSlots(3).recovery, 'short-rest');
  assert.equal(pactCircle(3), 2);
  assert.equal(classProgression('warlock', 3).progression.spellSlots, undefined);

  assert.deepEqual(ordinarySlots(5).map(resource => resource.max), [4,3,2]);
  assert.equal(pactCircle(5), 3);
  assert.equal(pactSlots(17).max, 4);
  assert.equal(pactCircle(17), 5);
  assert.equal(ordinarySlots(17).at(-1).id, 'class-wizard-slot-9');

  for (const classId of ['wizard', 'warlock']) {
    const next = previewClassLevel({classId, fromLevel:3, toLevel:4, constitution:14});
    assert.equal(next.choices.find(choice => choice.kind === ASI_CHOICE)?.id, classId + ':4:' + ASI_CHOICE);
    const later = previewClassLevel({classId, fromLevel:4, toLevel:5, constitution:14});
    assert.equal(later.choices.some(choice => choice.kind === ASI_CHOICE), false);
  }
});

test('M05 manual cross-pool casting spends one explicit counter, replays once and survives v16', t => {
  const store = openStore(':memory:', {classAdvancement:true, featWrites:true});
  const receiver = openStore(':memory:', {classAdvancement:true, featWrites:true});
  t.after(() => {store.close(); receiver.close();});
  store.catalog.installBundled({version: store.catalog.previewBundled().version});
  receiver.catalog.installBundled({version: receiver.catalog.previewBundled().version});
  const setup = store.read();
  const sheet = {
    ruleset: '5e-2014',
    ancestry: '',
    className: 'Волшебник 3 / Колдун 3',
    subclass: '',
    level: 6,
    counters: [
      {id:'class-wizard-slot-1', name:'Ячейки волшебника 1-го круга', current:4, max:4},
      {id:wizardSecond, name:'Ячейки волшебника 2-го круга', current:2, max:2},
      {id:pact, name:'Ячейки магии договора 2-го круга', current:2, max:2},
    ],
  };
  store.saveCharacterSheet(envelope(store, {characterId:setup.context.characterId, sheet}));
  store.saveCharacterStats(envelope(store, {characterId:setup.context.characterId, stats:{...templateStats, abilities}}));

  const {campaignId, characterId} = setup.context;
  const userId = 'synthetic-m05-owner';
  store.access.apply({action:'bootstrap-owner', userId, displayName:'Synthetic owner', campaignId, characterId});
  const writer = store.forUser(userId, 'm05-writer', {write:true});
  const reader = store.forUser(userId, 'm05-reader');
  writer.setSpell(envelope(writer, {characterId, catalogId:wizardSpell, status:'prepared'}));
  writer.setSpell(envelope(writer, {characterId, catalogId:warlockSpell, status:'known'}));
  const before = writer.read();
  assert.deepEqual(before.spellSlotCounterIds, []);
  const castFrom = (spell, counterId, level=2) => {
    const snapshot = {...writer.read(), spellbook:writer.spellbook().entries};
    const command = Casting.prepare(snapshot, spell, {kind:'counter', counterId, level});
    return envelope(writer, {
      context:snapshot.context, resource:{kind:'cast', operation:'cast', command},
      delta:1, before:command.before, maximum:command.maximum,
    });
  };
  const balances = view => view.read().characterSheet.counters.map(row => row.current);
  assert.throws(() => castFrom(warlockSpell, 'class-wizard-slot-1', 1), /Круг ячейки не подходит/);
  const withPact = castFrom(wizardSpell, pact);
  const withWizardTooSoon = castFrom(warlockSpell, wizardSecond);
  assert.throws(() => reader.changeResource(withPact), {status:403});
  writer.changeResource(withPact);
  assert.equal(writer.changeResource(withPact).replayed,true);
  assert.deepEqual(balances(writer), [4,2,1]);
  assert.equal(writer.read().revision, before.revision+1);
  assert.throws(() => writer.changeResource({...withWizardTooSoon, mutationId:withPact.mutationId}), {status:409});
  assert.throws(() => writer.changeResource(withWizardTooSoon), {status:409});
  assert.deepEqual(balances(writer), [4,2,1]);

  const withWizard = castFrom(warlockSpell, wizardSecond);
  writer.changeResource(withWizard);
  assert.equal(writer.changeResource(withWizard).replayed,true);
  assert.deepEqual(balances(writer), [4,1,1]);
  assert.deepEqual(writer.read().state.slots, before.state.slots);
  const file = writer.exportActive(16);
  receiver.importActive(envelope(receiver, {destination:'new-campaign', file}));
  assert.deepEqual(balances(receiver), [4,1,1]);
  assert.deepEqual(receiver.read().spellSlotCounterIds, []);
  assert.deepEqual(receiver.spellbook().entries.map(({catalogId,status})=>[catalogId,status]).sort(), [
    [wizardSpell,'prepared'], [warlockSpell,'known'],
  ].sort());

  writer.undoResource(envelope(writer, {characterId, targetMutationId:withWizard.mutationId}));
  assert.deepEqual(balances(writer), [4,2,1]);
  const afterUndo = writer.read();
  assert.throws(() => writer.undoResource(envelope(writer, {characterId, targetMutationId:withPact.mutationId})), {status:409});
  assert.deepEqual(writer.read(), afterUndo);
  writer.changeCharacterCounter(envelope(writer, {characterId, counterId:pact, delta:1}));
  assert.deepEqual(balances(writer), [4,2,2]);
  assert.deepEqual(writer.read().characterSheet, before.characterSheet);
});
