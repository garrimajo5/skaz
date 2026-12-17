import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';

const readCatalog = name => JSON.parse(readFileSync(new URL('../catalog/' + name, import.meta.url), 'utf8'));
const evidence = readCatalog('artificer-infusion-lifecycle-evidence-2014.json');
const cases = new Map(evidence.cases.map(entry => [entry.id, entry]));

test('published infusion limits apply to the artificer level and keep learned and active counts separate', () => {
  const progression = new Map(evidence.progression.flatMap(row =>
    row.artificerLevels.map(level => [level, [row.ordinaryKnown, row.ordinarySimultaneouslyActive]])));
  assert.deepEqual([...progression], [[1, [0, 0]], [2, [4, 2]], [3, [4, 2]], [4, [4, 2]], [5, [4, 2]], [6, [6, 3]]]);

  const {branches} = cases.get('class-gain-versus-other-class');
  assert.deepEqual(branches.map(branch => branch.totalLevel), [6, 6]);
  assert.deepEqual(branches.map(branch => branch.replacementOptions), [1, 0]);
  for (const branch of branches) {
    assert.deepEqual([branch.ordinaryKnown, branch.ordinarySimultaneouslyActive], progression.get(branch.artificerLevel));
  }
  assert.equal(evidence.sourceVersions.excludedPlaytest.usedForOrdinaryRule, false);
});

test('the Eberron erratum and the Tasha printing independently witness the same narrow container result', () => {
  const {eberronErrata, tasha, eberron} = evidence.sourceVersions;
  const {records} = readCatalog('artificer-errata-scopes-2014.json');
  const record = records.find(entry => entry.key === eberronErrata.recordKey);
  assert.equal(eberronErrata.historicalBookSourceId, record.historicalBookSourceId);
  assert.equal(tasha.historicalBookSourceId, '117');
  assert.equal(tasha.containerOutcome, 'present-in-book');
  assert.equal(eberron.containerOutcome, 'added-by-errata');
  assert.equal(record.appliesToCandidatePublicationVerified, false);
  assert.equal(record.ordinaryFacts.itemDestroyedOrOtherExtradimensionalEventsCovered, false);
  assert.equal(evidence.ordinary.containers.outcome, record.ordinaryFacts.ordinaryOutcome);
});

test('replication uses existing catalog IDs and expiry identifies the infused instance', () => {
  const {bagOfHolding, wandOfSecrets} = readCatalog('wand-bag-rule-evidence-2014.json');
  const {checkedVariants} = evidence.ordinary.replication;
  assert.deepEqual(new Set(checkedVariants.map(variant => variant.catalogId)), new Set([bagOfHolding.id, wandOfSecrets.id]));
  assert.ok(checkedVariants.every(variant => variant.minimumArtificerLevel === 2 && !variant.attunement));

  const {given, expect} = cases.get('same-item-id-different-instances');
  assert.equal(given.catalogId, wandOfSecrets.id);
  assert.equal(expect.changesOnlyInstance, given.endedInfusedInstance);
  assert.notEqual(expect.changesOnlyInstance, given.nonInfusedInstance);
  assert.equal(expect.chargesAtA, given.chargesAtA);
});

test('manual excess, unknown chronology and the Oracle campaign remain separate fixtures', () => {
  const {expect: manual} = cases.get('manual-extra-known');
  assert.ok(manual.preservedKnown > manual.ordinaryKnown);
  assert.equal(manual.ordinarySimultaneouslyActive, 2);
  assert.equal(manual.warning, true);
  assert.equal(manual.gmAgreementRequired, false);
  assert.equal(cases.get('unknown-chronology').expect.automaticEnd, null);
  const {expect: boundary} = cases.get('campaign-boundary');
  assert.equal(boundary.oracleDefaultEndsInfusions, true);
  assert.equal(boundary.ordinaryEndsInfusions, false);
  assert.deepEqual(evidence.sourceVersions.oracle.continuationMayBeAllowedWith, ['same-characters', 'same-gm', 'consecutive-adventures']);
  assert.equal(evidence.acceptedForRuntime, false);
  assert.equal(evidence.implementationLimits.appliesToPersonalSheet, false);
});
