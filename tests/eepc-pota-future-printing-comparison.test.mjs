import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = file => readFileSync(new URL('../' + file, import.meta.url));
const json = file => JSON.parse(read('catalog/' + file + '.json'));
const report = json('eepc-pota-future-printing-comparison-2014');
const pota = json('pota-spell-errata-locators-2014');
const fifth = json('eepc-pota-fifth-printing-comparison-2014');

test('18 future-printing descriptions remain separate from the six fifth-printing clauses', () => {
  for (const [file, hash] of Object.entries(report.inputSha256)) {
    assert.equal(createHash('sha256').update(read(file)).digest('hex'), hash);
  }
  assert.equal(report.targetPrinting, 'future');
  assert.equal(report.records.length, 18);
  assert.deepEqual(report.records.map(row => [row.observationId, row.potaPrintedPage]),
    pota.descriptionErrata.filter(row => row.printings.includes('future')).map(row => [row.observationId, row.printedPage]));
  const futureIds = new Set(report.records.map(row => row.observationId));
  assert.deepEqual(fifth.descriptionChecks.filter(row => futureIds.has(row.observationId)).map(row => row.observedName),
    ['Catapult', 'Create bonfire']);
  assert.ok(report.records.every(row => row.digitalLocator.cardUrl && row.digitalLocator.xgeIndexPage
    && row.digitalLocator.eepcIndexPage && row.eepcPageRanges.ee2015 && row.eepcPageRanges.ee2016));
  assert.equal(report.directPotaAppendixRead, false);
  assert.equal(report.directXgePrintRead, false);
  assert.equal(report.automaticRulesPatch, false);
  assert.equal(report.textReusePermission, 'not-established');
  assert.equal(report.approvedDenominator, null);
});

test('31 checks agree between the two EEPC texts and isolate a single Watery Sphere prefix', () => {
  const checks = report.records.flatMap(row => row.checks.map(check => ({name: row.observedName, ...check})));
  assert.equal(checks.length, 31);
  assert.ok(checks.every(check => check.matches.ee2015 === check.matches.ee2016));
  assert.deepEqual(checks.filter(check => check.matches.ee2016).map(check => [check.name, check.change]),
    [['Watery sphere', 'over-capacity-prefix']]);
});
