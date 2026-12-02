import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { bundledCatalog } from '../server/bundled-catalog.mjs';

const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const data = JSON.parse(read('catalog/d07-spelljammer-spell-source-2014.json'));
const scope = JSON.parse(read('catalog/scope-register-2014.json'));

test('two Spelljammer card IDs and their contents entry preserve the original source observations', () => {
  for (const [file, hash] of Object.entries(data.inputSha256)) {
    assert.equal(createHash('sha256').update(read(file)).digest('hex'), hash);
  }
  assert.equal(data.baseIndex.rowCount, 2);
  assert.deepEqual(data.spells.map(row => [
    new URL(row.cardUrl).pathname.match(/^\/spells\/(\d+)-/)[1], row.observationId, row.indexFields.level,
  ]), [
    ['1585025', 'dndsu:spells:4760', 2],
    ['1585026', 'dndsu:spells:4761', 5],
  ]);
  assert.equal(data.spells[1].name, 'Create Spelljamming Helm');
  assert.equal(data.spells[1].observationName, 'Creating spelljamming helm');
  assert.equal(data.spells[0].indexTiming.duration, '24 Hours');
  assert.equal(data.spells[1].indexTiming.range, 'Touch');
  assert.deepEqual(data.toc.routes.map(route => route.status), [301, 307, 301]);
  for (const spell of data.spells) {
    assert.ok(scope.records.some(row => row.id === spell.observationId && row.sourceIds.includes('160')));
    assert.equal(spell.access.requestedUrl, spell.cardUrl);
    assert.equal(spell.access.status, 303);
    assert.equal(spell.access.bodyRead, false);
  }
});

test('the scoped errata headings do not establish the full spell version or publication basis', () => {
  assert.ok(data.errata.scopedHeadings.includes('Backgrounds (p. 7)'));
  assert.ok(data.errata.scopedHeadings.includes('Speed (p. 17)'));
  assert.deepEqual(data.errata.directSpellHeadings, []);
  assert.equal(data.printedVersionEstablished, false);
  assert.equal(data.fullSpellTextReviewed, false);
  assert.equal(data.reusePermission, 'not-established');
  assert.equal(data.approvedDenominator, null);
  const names = new Set(data.spells.map(row => row.name));
  assert.equal(bundledCatalog().bundle.entries.some(row => names.has(row.name.en)), false);
});
