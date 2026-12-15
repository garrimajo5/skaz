import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { validateCatalog } from '../server/catalog.mjs';
import { previewBaseArmorClass } from '../scripts/rehearse-multiclass-ac-2014.mjs';

const armorCards = validateCatalog(JSON.parse(readFileSync(new URL('../catalog/srd51-ordinary-armor.json', import.meta.url), 'utf8')));
const card = name => armorCards.find(({id}) => id === 'srd51:2014:item:' + name);
const abilities = {dex: 18, con: 14, wis: 20};
const unarmored = {armor: null, shield: null, abilities};
const singleClass = {hasBarbarian: false, hasMonk: false};
const multiclass = {hasBarbarian: true, hasMonk: true};

test('uses reviewed light, medium and heavy armor formulas with only one shield', () => {
  const total = (armor, dex) => previewBaseArmorClass({
    abilities: {dex}, armor: card(armor), shield: card('shield'), classHistory: multiclass,
  }).effectiveValue;
  assert.equal(total('leather-armor', 18), 17);
  assert.equal(total('hide-armor', 18), 16);
  assert.equal(total('hide-armor', 8), 13);
  assert.equal(total('chain-mail', 8), 18);
  assert.equal(total('chain-mail', undefined), 18);
  assert.equal(total('leather-armor', undefined), null);
  assert.equal(previewBaseArmorClass({...unarmored, shield: card('shield'), classHistory: singleClass}).effectiveValue, 16);
});

test('first class source controls the unarmored alternative and respects the equipped shield', () => {
  const check = (firstSource, shield = null) => previewBaseArmorClass({
    ...unarmored, shield, classHistory: {...multiclass, firstSource},
  });
  assert.deepEqual(check('barbarian').options, [{method: 'standard', value: 14}, {method: 'barbarian', value: 16}]);
  assert.deepEqual(check('barbarian', card('shield')).options, [{method: 'standard', value: 16}, {method: 'barbarian', value: 18}]);
  assert.deepEqual(check('monk').options, [{method: 'standard', value: 14}, {method: 'monk', value: 19}]);
  assert.deepEqual(check('monk', card('shield')).options, [{method: 'standard', value: 16}]);
  assert.equal(check('barbarian').effectiveValue, null);
  assert.equal(check(null).reason, 'unarmored-source-unconfirmed');
  assert.equal(check(null).effectiveValue, null);
  assert.equal(previewBaseArmorClass({...unarmored, classHistory: {hasBarbarian: false}}).reason, 'unarmored-source-unconfirmed');
  assert.equal(previewBaseArmorClass({
    ...unarmored, classHistory: {hasBarbarian: true, hasMonk: false}, selectedMethod: 'barbarian',
  }).effectiveValue, 16);
});

test('unknown gear or abilities cannot fill in numbers or override the manual value', () => {
  const personal = structuredClone(card('chain-mail'));
  personal.text += ' Личная редакция.';
  const wrongKind = card('shield');
  for (const armor of [undefined, personal, wrongKind]) {
    const preview = previewBaseArmorClass({...unarmored, armor, manualArmorClass: 0});
    assert.deepEqual(preview.options, []);
    assert.equal(preview.reason, 'equipment-unconfirmed');
    assert.equal(preview.effectiveValue, 0);
  }
  const input = {
    ...unarmored, classHistory: {...multiclass, firstSource: 'monk'}, selectedMethod: 'monk',
  };
  assert.equal(previewBaseArmorClass({...input, abilities: {dex: 18}}).calculatedValue, null);
  assert.equal(previewBaseArmorClass({...input, shield: card('shield')}).calculatedValue, null);
  const manuallyOverridden = previewBaseArmorClass({...input, manualArmorClass: 22});
  assert.equal(manuallyOverridden.calculatedValue, 19);
  assert.equal(manuallyOverridden.effectiveValue, 22);
});

test('an explicitly missing stats record preserves zero AC and fixed heavy armor', () => {
  const unknown = previewBaseArmorClass({...unarmored, abilities: null, manualArmorClass: 0});
  assert.equal(unknown.calculatedValue, null);
  assert.equal(unknown.effectiveValue, 0);
  assert.equal(previewBaseArmorClass({...unarmored, abilities: null, armor: card('chain-mail')}).effectiveValue, 16);
});
