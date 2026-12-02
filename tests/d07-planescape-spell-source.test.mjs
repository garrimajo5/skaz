import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { bundledCatalog } from '../server/bundled-catalog.mjs';

const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const data = JSON.parse(read('catalog/d07-planescape-spell-source-2014.json'));
const scope = JSON.parse(read('catalog/scope-register-2014.json'));

test('both Planescape listings connect separate digital records and named chapter anchors', () => {
  for (const [file, hash] of Object.entries(data.inputSha256)) {
    assert.equal(createHash('sha256').update(read(file)).digest('hex'), hash);
  }
  assert.equal(data.baseIndex.rowCount, 2);
  assert.deepEqual(data.spells.map(spell => [
    new URL(spell.cardUrl).pathname.match(/^\/spells\/(\d+)-/)[1],
    spell.observationId, spell.indexFields.level, new URL(spell.tocLocator).hash,
  ]), [
    ['2119578', 'dndsu:spells:6578', 4, '#GateSeal'],
    ['2119579', 'dndsu:spells:6579', 2, '#WarpSense'],
  ]);
  assert.deepEqual(data.spells[0].indexArea, {shape: 'cube', feet: 30});
  assert.equal(data.spells[0].indexTiming.range, '60 ft. (30 ft. )');
  assert.equal(data.spells[1].indexFields.concentration, true);
  assert.match(data.toc.locator, /character-options#Spells$/);
  assert.deepEqual(data.toc.routes.map(route => route.status), [301, 307, 301]);
  for (const spell of data.spells) {
    assert.ok(scope.records.some(row => row.id === spell.observationId && row.sourceIds.includes('205')));
    assert.equal(spell.access.requestedUrl, spell.cardUrl);
    assert.equal(spell.access.status, 303);
    assert.equal(spell.access.bodyRead, false);
  }
});

test('the SRD Gate control stays separate from the two Planescape listings', () => {
  assert.equal(data.srd.pages, 403);
  assert.equal(data.srd.gateHeadingPage, 148);
  assert.deepEqual(data.srd.exactNamePages, {'Gate Seal': [], 'Warp Sense': []});
  assert.equal(data.printedVersionEstablished, false);
  assert.equal(data.fullSpellTextReviewed, false);
  assert.equal(data.reusePermission, 'not-established');
  assert.equal(data.approvedDenominator, null);
  const names = new Set(data.spells.map(row => row.name));
  const { entries } = bundledCatalog().bundle;
  assert.ok(entries.some(row => row.id === 'srd51:2014:spell:gate'));
  assert.equal(entries.some(row => names.has(row.name.en)), false);
});
