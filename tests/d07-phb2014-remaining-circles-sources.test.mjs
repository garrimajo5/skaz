import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const report = name => JSON.parse(read('catalog/d07-phb2014-' + name + '.json'));
const fourthFifth = report('fourth-fifth-circles-sources');
const sixthNinth = report('sixth-ninth-circles-sources');
const gap = report('srd-spell-gap');
const id = url => new URL(url).pathname.match(/^\/spells\/(\d+)-/)[1];

test('the higher-circle reports preserve source boundaries and their pinned inputs', () => {
  for (const [data, levels, counts] of [
    [fourthFifth, [4, 5], [4, 5]],
    [sixthNinth, [6, 8, 9], [1, 2, 1]],
  ]) {
    for (const [file, hash] of Object.entries(data.inputSha256)) {
      assert.equal(createHash('sha256').update(read(file)).digest('hex'), hash);
    }
    assert.deepEqual(data.levels, levels);
    assert.deepEqual(levels.map(level => data.spells.filter(row => row.level === level).length), counts);
    for (const row of data.spells) {
      assert.equal(row.phb2014.access.status, 303);
      assert.equal(row.phb2014.access.bodyRead, false);
      assert.equal(row.basicRules2014.exactCardUrl, null);
      assert.equal(row.comparison2024.inApprovedScope, false);
    }
    assert.deepEqual(data.errata.directSpellHeadings, {});
    assert.equal(data.fullCardTextReviewed, false);
    assert.equal(data.printedVersionsEquivalent, null);
    assert.equal(data.reusePermissionForPhb2014Text, 'not-established');
    assert.equal(data.approvedDenominator, null);
  }
  assert.deepEqual(fourthFifth.errata.mentionsInOtherHeadings, {
    'Destructive Wave': ['Paladin Spells (p. 209)'],
  });
  assert.deepEqual(sixthNinth.errata.mentionsInOtherHeadings, {});
});

test('2014 higher-circle fields are not replaced by the newer same-title print', () => {
  const compared = [...fourthFifth.spells, ...sixthNinth.spells];
  const differences = compared.filter(row => {
    const {fields, timing} = row.phb2014;
    return JSON.stringify({fields, timing}) !== JSON.stringify({
      fields: row.comparison2024.exactCard.fields,
      timing: row.comparison2024.exactCard.timing,
    });
  });
  assert.deepEqual(differences.map(row => row.name), [
    'Grasping Vine', 'Staggering Smite', 'Banishing Smite', 'Swift Quiver',
    'Telepathy', 'Tsunami', 'Power Word Heal',
  ]);
  const compare = (name, section, field) => {
    const row = compared.find(spell => spell.name === name);
    return [row.phb2014[section][field], row.comparison2024.exactCard[section][field]];
  };
  assert.deepEqual(compare('Staggering Smite', 'fields', 'concentration'), [true, false]);
  assert.deepEqual(compare('Swift Quiver', 'timing', 'range'), ['Touch', 'Self']);
  assert.deepEqual(compare('Telepathy', 'fields', 'school'), ['evocation', 'divination']);
  assert.deepEqual(compare('Tsunami', 'timing', 'range'), ['Sight', '1 mile']);
  assert.deepEqual(compare('Power Word Heal', 'timing', 'range'), ['Touch', '60 ft.']);
});

test('the five reports account for each of the 42 open PHB observations once', () => {
  const rows = [
    ...report('cantrip-source-boundary').cantrips,
    ...report('first-circle-sources').spells,
    ...report('second-third-circles-sources').spells,
    ...fourthFifth.spells,
    ...sixthNinth.spells,
  ];
  const addresses = rows.map(row => [row.observationId, row.phb2014.cardUrl]).sort();
  assert.equal(addresses.length, 42);
  assert.deepEqual(addresses, gap.open.map(row => [row.observationId, row.cardUrl]).sort());
  assert.equal(new Set(rows.flatMap(row => [
    id(row.phb2014.cardUrl),
    id(row.comparison2024.exactCard?.cardUrl ?? row.comparison2024.cardUrl),
  ])).size, 84);
});
