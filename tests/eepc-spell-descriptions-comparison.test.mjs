import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = file => readFileSync(new URL('../' + file, import.meta.url));
const report = JSON.parse(read('catalog/eepc-spell-descriptions-comparison-2014.json'));
const inventory = JSON.parse(read('catalog/eepc-spell-inventory-2014.json'));

test('both exact PDFs cover every spell in the pinned EEPC inventory', () => {
  for (const [file, hash] of Object.entries(report.inputSha256)) {
    assert.equal(createHash('sha256').update(read(file)).digest('hex'), hash);
  }
  assert.deepEqual(report.publisherSources, inventory.publisherSources);
  assert.deepEqual(report.pdfDescriptionPages, [15, 24]);
  assert.equal(report.records.length, 43);
  assert.equal(new Set(report.records.map(row => row.observationId)).size, 43);
  assert.deepEqual(report.records.map(row => row.observationId), inventory.records.map(row => row.observationId));
  report.records.forEach((row, i) => {
    for (const id of ['ee2015', 'ee2016']) {
      const evidence = row[id];
      assert.deepEqual(Object.keys(evidence), [
        'pageRange', 'collapsedWhitespaceSha256', 'withoutWhitespaceSha256',
      ]);
      assert.equal(evidence.pageRange[0], inventory.records[i].pdfPages[id]);
      assert.ok(evidence.pageRange[1] >= evidence.pageRange[0] && evidence.pageRange[1] <= 24);
      assert.match(evidence.withoutWhitespaceSha256, /^[a-f0-9]{64}$/);
    }
  });
});

test('only Erupting Earth and Whirlwind differ beyond extraction whitespace', () => {
  const count = relation => report.records.filter(row => row.relation === relation).length;
  assert.equal(count('same-after-whitespace-collapse'), 7);
  assert.equal(count('differs-only-in-whitespace'), 34);
  assert.deepEqual(report.records.filter(row => row.relation === 'differs-beyond-whitespace')
    .map(row => [row.observationId, row.ee2015.pageRange, row.ee2016.pageRange]), [
    ['dndsu:spells:384', [17, 17], [17, 17]],
    ['dndsu:spells:408', [24, 24], [24, 24]],
  ]);
  for (const {relation, ee2015, ee2016} of report.records) {
    assert.equal(ee2015.collapsedWhitespaceSha256 === ee2016.collapsedWhitespaceSha256,
      relation === 'same-after-whitespace-collapse');
    assert.equal(ee2015.withoutWhitespaceSha256 === ee2016.withoutWhitespaceSha256,
      relation !== 'differs-beyond-whitespace');
  }
  assert.equal(report.directPotaAppendixRead, false);
  assert.equal(report.directXgePrintRead, false);
  assert.equal(report.textReusePermission, 'not-established');
  assert.equal(report.approvedDenominator, null);
});
