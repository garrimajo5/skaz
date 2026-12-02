import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const data = JSON.parse(read('catalog/d07-phb2014-first-circle-sources.json'));
const gap = JSON.parse(read('catalog/d07-phb2014-srd-spell-gap.json'));

test('all 13 open PHB 2014 first-circle observations retain their own publisher addresses', () => {
  for (const [file, hash] of Object.entries(data.inputSha256)) {
    assert.equal(createHash('sha256').update(read(file)).digest('hex'), hash);
  }
  assert.deepEqual(data.levels, [1]);
  assert.equal(data.spells.length, 13);
  assert.deepEqual(data.spells.map(spell => [spell.observationId, spell.phb2014.cardUrl]),
    gap.open.filter(row => row.level === 1).map(row => [row.observationId, row.cardUrl]));
  assert.ok(data.spells.every(spell => spell.phb2014.access.status === 303 && spell.phb2014.access.bodyRead === false));
  assert.ok(data.spells.every(spell => spell.basicRules2014.exactCardUrl === null));
  assert.ok(data.spells.every(spell => spell.comparison2024.exactCard.cardUrl !== spell.phb2014.cardUrl));
  assert.ok(data.spells.every(spell => spell.comparison2024.inApprovedScope === false));
});

test('2014 and 2024 display changes remain separate from PHB errata mentions and rights', () => {
  const spell = name => data.spells.find(row => row.name === name);
  const old = name => spell(name).phb2014;
  const modern = name => spell(name).comparison2024.exactCard;
  assert.equal(old('Armor of Agathys').timing.castingTime, '1 Action');
  assert.equal(modern('Armor of Agathys').timing.castingTime, '1 Bonus Action');
  assert.equal(old('Witch Bolt').timing.range, '30 ft.');
  assert.equal(modern('Witch Bolt').timing.range, '60 ft.');
  assert.equal(old('Wrathful Smite').fields.school, 'evocation');
  assert.equal(modern('Wrathful Smite').fields.school, 'necromancy');
  for (const name of ['Hail of Thorns', 'Searing Smite', 'Thunderous Smite', 'Wrathful Smite']) {
    assert.equal(old(name).fields.concentration, true);
    assert.equal(modern(name).fields.concentration, false);
  }
  assert.deepEqual(data.errata.directSpellHeadings, {});
  assert.deepEqual(data.errata.mentionsInOtherHeadings, {
    'Chromatic Orb': ['Twinned Spell (p. 102)'],
    'Ray of Sickness': ['Quick Build (p. 106)'],
    'Witch Bolt': ['Spell Slots (p. 107)'],
  });
  assert.equal(data.fullCardTextReviewed, false);
  assert.equal(data.printedVersionsEquivalent, null);
  assert.equal(data.reusePermissionForPhb2014Text, 'not-established');
  assert.equal(data.approvedDenominator, null);
});
