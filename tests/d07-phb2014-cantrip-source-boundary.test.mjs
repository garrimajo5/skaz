import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const data = JSON.parse(read('catalog/d07-phb2014-cantrip-source-boundary.json'));
const id = url => new URL(url).pathname.match(/^\/spells\/(\d+)-/)[1];

test('the three 2014 cantrip addresses stay distinct from newer records and fuzzy search', () => {
  for (const [file, hash] of Object.entries(data.inputSha256)) {
    assert.equal(createHash('sha256').update(read(file)).digest('hex'), hash);
  }
  assert.deepEqual(data.cantrips.map(row => [
    row.name, row.observationId, id(row.phb2014.cardUrl), id(row.comparison2024.cardUrl), row.phb2014.indexPage,
  ]), [
    ['Blade Ward', 'dndsu:spells:101', '2307', '2618931', 2],
    ['Friends', 'dndsu:spells:71', '2308', '2618924', 8],
    ['Thorn Whip', 'dndsu:spells:348', '2309', '2619176', 18],
  ]);
  assert.ok(data.cantrips.every(row => row.phb2014.access.status === 303 && row.phb2014.access.bodyRead === false));
  assert.ok(data.cantrips.every(row => row.basicRules2014.exactTitleFound === false));
  assert.deepEqual(data.cantrips[1].basicRules2014.otherTitles, ['Animal Friendship']);
  assert.ok(data.cantrips.every(row => row.comparison2024.inApprovedScope === false));
});

test('2014 Blade Ward and Friends display differences survive the shared names', () => {
  const [ward, friends, whip] = data.cantrips;
  assert.equal(ward.phb2014.fields.concentration, false);
  assert.equal(ward.phb2014.timing.duration, '1 Round');
  assert.equal(ward.comparison2024.fields.concentration, true);
  assert.equal(ward.comparison2024.timing.duration, '1 Minute');
  assert.equal(friends.phb2014.timing.range, 'Self');
  assert.equal(friends.comparison2024.timing.range, '10 ft.');
  assert.deepEqual(whip.phb2014.fields, whip.comparison2024.fields);
  assert.deepEqual(data.errata.controls, ['Wizard Spells (p. 211)', 'Moonbeam (p. 261)']);
  assert.deepEqual(data.errata.directCantripHeadings, []);
  assert.equal(data.fullCardTextReviewed, false);
  assert.equal(data.printedVersionsEquivalent, null);
  assert.equal(data.reusePermissionForPhb2014Text, 'not-established');
  assert.equal(data.approvedDenominator, null);
});
