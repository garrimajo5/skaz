import assert from 'node:assert/strict';
import { test } from 'node:test';
import { previewMulticlassCastSlots } from '../server/multiclass-cast-slots.mjs';

import {slotBindingChoices,reconcileSlotCounter} from '../server/multiclass-slot-binding.mjs';

const confirmed = (classId, level, subclassId) => ({classId, level, confirmed: 1, subclassId});
test('a fourth circle linked before Wizard 7 preserves expenditure only with an explicit repair',()=>{
  const binding={pool:'shared',circle:4,counterId:'slot-four'};
  const graph={classes:[confirmed('artificer',3),confirmed('wizard',7)],slotBindings:[binding]};
  const counter=Object.freeze({id:'slot-four',name:'Четвёртый круг',current:0,max:2,maximumOverridden:true});
  const snapshot={characterSheet:{level:10,counters:[counter]}};
  const adjustment=slotBindingChoices(snapshot,graph).find(row=>row.counterId===counter.id).adjustment;
  assert.deepEqual(adjustment,{mode:'preserve-spent',spent:2,before:{current:0,maximum:2},after:{current:1,maximum:3}});
  const updated=reconcileSlotCounter(snapshot,graph,{...binding,preserveSpent:true});
  assert.deepEqual(updated,{...counter,current:1,max:3});
  assert.equal(snapshot.characterSheet.counters[0],counter);
  const repaired={characterSheet:{level:10,counters:[updated]}};
  assert.equal(slotBindingChoices(repaired,graph).find(row=>row.counterId===counter.id).adjustment,undefined);
});

test('excess, impossible expenditure and obsolete pools retain manual review without a guessed balance',()=>{
  const binding={pool:'shared',circle:4,counterId:'slot-four'};
  const graph={classes:[confirmed('artificer',3),confirmed('wizard',7)],slotBindings:[binding]};
  for(const [current,max] of [[3,2],[0,4],[4,3]]){
    const snapshot={characterSheet:{level:10,counters:[{id:'slot-four',current,max}]}};
    const row=slotBindingChoices(snapshot,graph).find(row=>row.counterId==='slot-four');
    assert.deepEqual(row.adjustment,{mode:'manual'});
    assert.throws(()=>reconcileSlotCounter(snapshot,graph,{...binding,preserveSpent:true}),{status:409});
  }
  const gone={...graph,slotBindings:[{...binding,pool:'pact'}]};
  const sheet={characterSheet:{level:10,counters:[{id:'slot-four',current:0,max:2}]}};
  assert.deepEqual(slotBindingChoices(sheet,gone).find(row=>row.counterId==='slot-four').adjustment,{mode:'manual'});
});

test('only an unambiguous earlier Pact binding offers a move, independent of shared slots',()=>{
 const pact={pool:'pact',circle:2,counterId:'pact-second'};
 const shared={pool:'shared',circle:2,counterId:'shared-second'};
 const classes=[confirmed('wizard',3),confirmed('warlock',5)];
 const counter=Object.freeze({id:pact.counterId,current:0,max:2,maximumOverridden:true});
 const sheet={level:8,counters:[counter,{id:shared.counterId,current:2,max:2}]};
 const options=(slotBindings,characterSheet=sheet)=>slotBindingChoices({characterSheet},{classes,slotBindings});
 const from=rows=>rows.find(row=>row.counterId===pact.counterId).adjustment;
 const only=options([pact,shared]);
 assert.deepEqual(from(only),{mode:'move-pact',targetCircle:3,spent:2,
  before:{current:0,maximum:2},after:{current:0,maximum:2}});
 assert.equal(only.find(row=>row.counterId===shared.counterId).adjustment,undefined);
 for(const rows of [
  options([pact,{...pact,circle:1,counterId:'other-slot'}]),
  options([{...pact,circle:4}]),
  options([pact],{...sheet,level:7}),
  options([pact],{...sheet,counters:[{...counter,max:3}]})
 ])assert.deepEqual(from(rows),{mode:'manual'});
});

const both = [confirmed('wizard', 3), confirmed('warlock', 3)];
const balances = {shared: [3, 1], pact: {circle: 2, count: 2}};
const prepared = {classId: 'wizard', circle: 2, state: 'prepared'};
const known = {classId: 'warlock', circle: 2, state: 'known'};
const forecast = (spell, classes = both, remaining = balances) => previewMulticlassCastSlots({classes, spell, remaining});

test('both directions offer independently named same-circle pools and the original spell level', () => {
  const expected = [
    {pool: 'shared', circle: 2, maximum: 2, remaining: 1, availability: 'available', rest: 'long-rest'},
    {pool: 'pact', circle: 2, maximum: 2, remaining: 2, availability: 'available', rest: 'short-or-long-rest'},
  ];
  for (const spell of [prepared, known]) {
    const frozen = Object.freeze({...spell});
    assert.deepEqual(forecast(frozen), {mode: 'slots', notice: null, options: expected});
    assert.deepEqual(balances, {shared: [3, 1], pact: {circle: 2, count: 2}});
    assert.deepEqual(frozen, spell);
  }
  assert.deepEqual(forecast({...prepared, circle: 1}).options.map(({pool, circle}) => [pool, circle]), [
    ['shared', 1], ['shared', 2], ['pact', 2],
  ]);
});

test('zero, unknown, and a pact balance tied to the previous circle remain distinguishable', () => {
  const depleted = forecast(prepared, both, {shared: [3, 0], pact: {circle: 1, count: 2}});
  assert.deepEqual(depleted.options.map(({pool, remaining, availability}) => [pool, remaining, availability]), [
    ['shared', 0, 'spent'], ['pact', null, 'unknown'],
  ]);
  const invalidCounts = forecast(known, both, {shared: [3, 9], pact: {circle: 2, count: -1}});
  assert.deepEqual(invalidCounts.options.map(({availability}) => availability), ['unknown', 'unknown']);
  const onlyPact = forecast(prepared, both, {shared: [0, 0], pact: {circle: 2, count: 1}});
  assert.deepEqual(onlyPact.options.map(({availability}) => availability), ['spent', 'available']);
});

test('common slots allow upcasting without granting a higher own circle or using a smaller pact slot', () => {
  const split = [confirmed('wizard', 5), confirmed('warlock', 2)];
  const aboveOwnClass = forecast({...known, circle: 3}, split);
  assert.equal(aboveOwnClass.notice, 'above-own-class-circle');
  assert.deepEqual(aboveOwnClass.options.map(({pool, circle}) => [pool, circle]), [['shared', 3]]);
  assert.deepEqual(forecast(prepared, split).options.map(({pool, circle}) => [pool, circle]), [['shared', 2], ['shared', 3]]);
  assert.deepEqual(forecast({...prepared, circle: 1}, [confirmed('wizard', 1), confirmed('warlock', 5)])
    .options.map(({pool, circle}) => [pool, circle]), [['shared', 1], ['pact', 3]]);
});

test('cantrips, book-only entries, missing origin and undefined slot math stay distinct', () => {
  assert.deepEqual(forecast({...prepared, circle: 0}), {mode: 'cantrip', notice: null, options: []});
  assert.equal(forecast({...prepared, state: 'book'}).notice, 'castable-class-source-unconfirmed');
  assert.equal(forecast({...known, classId: 'wizard'}, [confirmed('warlock', 3)]).notice, 'castable-class-source-unconfirmed');
  assert.equal(forecast({...known, classId: 'wizard'}).notice, 'class-spell-not-prepared');
  assert.equal(forecast({...prepared, classId: 'constructor'}).notice, 'castable-class-source-unconfirmed');
  assert.equal(forecast({...known, circle: null}).notice, 'spell-circle-unconfirmed');
  assert.equal(forecast({...known, circle: 6}).notice, 'no-matching-class-slot');
  assert.equal(forecast(prepared, [confirmed('wizard',3),confirmed('fighter',3)]).notice,'class-pools-unconfirmed');
});

test('confirmed Pact slots survive an unknown archetype only with a verified class composition', () => {
  const unknownArchetype=[...both,confirmed('fighter',3)];
  const offered=forecast(known,unknownArchetype);
  assert.equal(offered.mode,'slots');
  assert.equal(offered.poolNotice,'shared-pool-unconfirmed');
  assert.equal(offered.notice,null);
  assert.deepEqual(offered.options.map(({pool,circle})=>[pool,circle]),[['pact',2]]);
  for(const rows of [
    [...both,{confirmed:1,level:3}],[...both,confirmed(null,3)],[...both,confirmed('',3)],
    [...both,confirmed('custom-class',3)],[...both,confirmed('Воин',3)],
    [...both,{...confirmed('fighter',3),confirmed:0}],[...both,confirmed('fighter',null)],
    [...both,confirmed('wizard',1)],[...both,confirmed('fighter',16)],
  ]){
    assert.deepEqual(forecast(known,rows),{mode:'manual',notice:'class-pools-unconfirmed',options:[]});
  }
  assert.equal(forecast({...prepared,circle:3},unknownArchetype).notice,'class-pools-unconfirmed');
  const manualException=forecast({...prepared,circle:3},[confirmed('wizard',1),confirmed('warlock',5),confirmed('rogue',3)]);
  assert.equal(manualException.mode,'slots');
  assert.equal(manualException.notice,'above-own-class-circle');
  assert.equal(manualException.poolNotice,'shared-pool-unconfirmed');
});

test('cantrips need only their own confirmed casting origin and reject ambiguous or non-string origins', () => {
  const unknownFighter = confirmed('fighter', 3);
  const cantrip = {...prepared, circle: 0};
  assert.deepEqual(forecast(cantrip, [...both, unknownFighter]), {mode: 'cantrip', notice: null, options: []});
  assert.equal(forecast({...cantrip, classId: 'fighter'}, [...both, unknownFighter]).notice, 'castable-class-source-unconfirmed');
  assert.equal(forecast(cantrip, [...both, {...both[0], confirmed: 0}]).notice, 'castable-class-source-unconfirmed');
  assert.equal(forecast({...cantrip, classId: ['wizard']}).notice, 'castable-class-source-unconfirmed');
  assert.equal(forecast({...prepared, classId: ['wizard']}).notice, 'castable-class-source-unconfirmed');
});
