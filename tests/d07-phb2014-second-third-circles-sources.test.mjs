import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const data = JSON.parse(read('catalog/d07-phb2014-second-third-circles-sources.json'));
const gap = JSON.parse(read('catalog/d07-phb2014-srd-spell-gap.json'));

test('five second-circle and eight third-circle observations keep their PHB 2014 addresses', () => {
  for (const [file, hash] of Object.entries(data.inputSha256)) {
    assert.equal(createHash('sha256').update(read(file)).digest('hex'), hash);
  }
  assert.deepEqual(data.levels, [2, 3]);
  assert.equal(data.spells.filter(row => row.level === 2).length, 5);
  assert.equal(data.spells.filter(row => row.level === 3).length, 8);
  assert.deepEqual(data.spells.map(row => [row.observationId, row.phb2014.cardUrl]),
    gap.open.filter(row => row.level === 2 || row.level === 3).map(row => [row.observationId, row.cardUrl]));
  for (const row of data.spells) {
    assert.equal(row.phb2014.access.status, 303);
    assert.equal(row.phb2014.access.bodyRead, false);
    assert.equal(row.basicRules2014.exactCardUrl, null);
    assert.notEqual(row.comparison2024.exactCard.cardUrl, row.phb2014.cardUrl);
    assert.equal(row.comparison2024.inApprovedScope, false);
  }
});

test('2014 range, school and concentration survive comparison with newer published cards', () => {
  const spell = name => data.spells.find(row => row.name === name);
  const old = name => spell(name).phb2014;
  const modern = name => spell(name).comparison2024.exactCard;
  assert.equal(old('Cordon of Arrows').timing.range, '5 ft.');
  assert.equal(modern('Cordon of Arrows').timing.range, 'Touch');
  assert.equal(old('Aura of Vitality').fields.school, 'evocation');
  assert.equal(modern('Aura of Vitality').fields.school, 'abjuration');
  assert.equal(old('Hunger of Hadar').timing.range, '150 ft. (20 ft. )');
  assert.equal(modern('Hunger of Hadar').timing.range, '150 ft. (20 ft. *)');
  for (const name of ['Blinding Smite', 'Lightning Arrow']) {
    assert.equal(old(name).fields.concentration, true);
    assert.equal(modern(name).fields.concentration, false);
  }
  assert.deepEqual(data.errata.directSpellHeadings, {});
  assert.deepEqual(data.errata.mentionsInOtherHeadings, {});
  assert.equal(data.fullCardTextReviewed, false);
  assert.equal(data.printedVersionsEquivalent, null);
  assert.equal(data.reusePermissionForPhb2014Text, 'not-established');
  assert.equal(data.approvedDenominator, null);
});
