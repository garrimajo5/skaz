import assert from 'node:assert/strict';
import { test } from 'node:test';
import { previewMulticlassSlotRecovery } from '../scripts/rehearse-multiclass-cast-slots-2014.mjs';

const userData = {
  classes: [{classId: 'wizard', level: 3, confirmed: 1}, {classId: 'warlock', level: 3, confirmed: 1}],
  counters: [
    {id: 'shared-one', current: 4, max: 4},
    {id: 'shared-two', current: 1, max: 2},
    {id: 'pact-second', current: 0, max: 2},
    {id: 'manual-over', current: 8, max: 5},
  ],
  confirmedBindings: [
    {pool: 'shared', circle: 1, counterId: 'shared-one'},
    {pool: 'shared', circle: 2, counterId: 'shared-two'},
    {pool: 'pact', circle: 2, counterId: 'pact-second'},
  ],
};
const pact = {pool: 'pact', circle: 2, counterId: 'pact-second', before: 0, after: 2};
const shared = {pool: 'shared', circle: 2, counterId: 'shared-two', before: 1, after: 2};

test('a short rest restores only Pact Magic and a long rest restores both without touching manual resources', () => {
  const initial = structuredClone(userData);
  const short = previewMulticlassSlotRecovery({...userData, rest: 'short-rest'});
  const long = previewMulticlassSlotRecovery({...userData, rest: 'long-rest'});
  assert.deepEqual(short, {mode: 'review', notice: null, changes: [pact], unresolved: []});
  assert.deepEqual(long, {mode: 'review', notice: null, changes: [shared, pact], unresolved: []});
  assert.deepEqual(userData, initial);
});

test('missing, old or incompatible counters remain unsettled while other confirmed pools can recover', () => {
  const oldCircle = userData.confirmedBindings.map(row => row.pool === 'pact' ? {...row, circle: 1} : row);
  const forecast = previewMulticlassSlotRecovery({...userData, confirmedBindings: oldCircle, rest: 'long-rest'});
  assert.deepEqual(forecast.changes, [shared]);
  assert.deepEqual(forecast.unresolved, [{pool: 'pact', circle: 2}]);
  for (const balance of [{current: 3}, {max: 3}, {current: null}]) {
    const counters = userData.counters.map(row => row.id === 'pact-second' ? {...row,...balance} : row);
    const plan = previewMulticlassSlotRecovery({...userData, counters, rest: 'short-rest'});
    assert.deepEqual(plan.changes, []);
    assert.deepEqual(plan.unresolved, [{pool: 'pact', circle: 2}]);
  }
});

test('unknown ownership or unconfirmed recovery never grants automatic resources', () => {
  const ambiguous = userData.confirmedBindings.map(row => row.pool === 'pact' ? {...row, counterId: 'shared-two'} : row);
  assert.deepEqual(previewMulticlassSlotRecovery({...userData, confirmedBindings: ambiguous, rest: 'short-rest'}), {
    mode: 'review', notice: 'counter-bindings-unconfirmed', changes: [], unresolved: [{pool: 'pact', circle: 2}],
  });
  assert.equal(previewMulticlassSlotRecovery({...userData, rest: 'unknown'}).mode, 'manual');
  const otherUnknown = {...userData,classes:[...userData.classes,{classId:'rogue',level:3,confirmed:1}]};
  assert.deepEqual(previewMulticlassSlotRecovery({...otherUnknown,rest:'short-rest'}),
    {mode:'review',notice:null,changes:[pact],unresolved:[]});
  assert.deepEqual(previewMulticlassSlotRecovery({...otherUnknown,rest:'long-rest'}),
    {mode:'review',notice:'shared-pool-unconfirmed',changes:[pact],unresolved:[]});
  const unknownWarlock = {...otherUnknown,classes:[...otherUnknown.classes,{classId:'warlock',level:null,confirmed:0}]};
  assert.equal(previewMulticlassSlotRecovery({...unknownWarlock,rest:'short-rest'}).notice,'class-pools-unconfirmed');
  assert.deepEqual(previewMulticlassSlotRecovery({classes: [userData.classes[0]], rest: 'short-rest'}), {
    mode: 'review', notice: null, changes: [], unresolved: [],
  });
});
