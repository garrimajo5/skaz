import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { phbSpellOverlap } from '../scripts/audit-phb2014-srd-spell-gap.mjs';

const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const data = JSON.parse(read('catalog/d07-phb2014-srd-spell-gap.json'));
const index = JSON.parse(read('catalog/d07-phb2014-complete-spell-index.json'));

test('the PHB 2014 snapshot keeps 302 title matches, 17 references and 42 separately locatable observations', () => {
  for (const [file, hash] of Object.entries(data.inputSha256)) {
    assert.equal(createHash('sha256').update(read(file)).digest('hex'), hash);
  }
  assert.deepEqual(data.counts, {
    phbObservations: 361, bundledSrdSpells: 319, normalizedTitleMatches: 302,
    checkedNameReferences: 17, distinctSrdCardsReferenced: 319, needsReview: 42,
  });
  assert.deepEqual(data.openByLevel, [3, 13, 5, 8, 4, 5, 1, 0, 2, 1]);
  assert.deepEqual(data.open.filter(row => row.level === 0).map(row => row.name), ['Blade ward', 'Friends', 'Thorn whip']);
  assert.ok(data.open.every(row => row.cardUrl === index.matchedObservationCards[row.observationId]));
  assert.ok(data.open.every(row => row.status === 'no-bundled-srd-name-reference'));
  assert.deepEqual(data.aliasCandidates.filter(row => row.nameEvidence === 'catalog-reference-only')
    .map(row => [row.observationId, row.srdId]), [
    ['dndsu:spells:166', 'srd51:2014:spell:arcane-sword'],
    ['dndsu:spells:187', 'srd51:2014:spell:irresistible-dance'],
  ]);
  assert.equal(data.fullRulesCompared, false);
  assert.equal(data.approvedDenominator, null);
  assert.equal(data.namedPublisherTextReusePermission, 'not-established');
});

test('fresh matches and collisions update the review state without granting rules identity', () => {
  const observation = {
    id: 'dndsu:spells:1', section: 'spells', sourceIds: ['102'], names: {en: 'Example Veil'},
    url: 'https://dnd.su/spells/1-example-veil/',
  };
  const makeSpell = suffix => ({
    id: 'srd51:2014:spell:' + suffix, kind: 'spell', ruleset: '5e-2014', name: {en: 'Example Veil'},
    source: {usage: 'cc-by-4.0', url: 'https://example.test'},
  });
  const fixtures = {
    scope: {records: [observation]},
    metadata: {records: [{pageId: observation.id, sourceIds: ['102'], fields: {level: 0}}]},
    phb: {sourceId: '102', matchedObservationCards: {[observation.id]: 'https://www.dndbeyond.com/spells/1-example-veil'},
      additionalDigitalRows: []},
    aliases: [],
  };
  assert.equal(phbSpellOverlap({...fixtures, entries: []}).open[0].status, 'no-bundled-srd-name-reference');
  const matched = phbSpellOverlap({...fixtures, entries: [makeSpell('veil')]});
  assert.equal(matched.counts.normalizedTitleMatches, 1);
  assert.equal(matched.open.length, 0);
  assert.equal(matched.fullRulesCompared, false);
  const collided = phbSpellOverlap({...fixtures, entries: [makeSpell('veil-a'), makeSpell('veil-b')]});
  assert.equal(collided.open[0].status, 'needs-name-disambiguation');
  assert.equal(collided.open[0].candidateIds.length, 2);
  assert.throws(() => phbSpellOverlap({...fixtures, entries: [], phb: {...fixtures.phb, matchedObservationCards: {}}}),
    /same set/);
});
