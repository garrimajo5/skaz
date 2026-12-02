import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { bundledCatalog } from '../server/bundled-catalog.mjs';

const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const data = JSON.parse(read('catalog/d07-pixie-dust-version-boundary-2014.json'));
const scope = JSON.parse(read('catalog/scope-register-2014.json'));

test('the Pixie Dust evidence keeps the 132 and 151 observations independent', () => {
  for (const [file, hash] of Object.entries(data.inputSha256)) {
    assert.equal(createHash('sha256').update(read(file)).digest('hex'), hash);
  }
  const { stormKingsThunder: skt, witchlight } = data;
  assert.deepEqual(skt.observation, { id: 'dndsu:items:2415', sourceIds: ['132'] });
  assert.deepEqual(witchlight.observation, { id: 'dndsu:items:2839', sourceIds: ['151'] });
  for (const entry of [skt, witchlight]) {
    const row = scope.records.find(item => item.id === entry.observation.id);
    assert.deepEqual(row.sourceIds, entry.observation.sourceIds);
  }
  assert.equal(skt.index.rowCount, 20);
  assert.equal(skt.index.nextPage, null);
  assert.equal(skt.exactDustCardFoundInFilter, false);
  assert.deepEqual(witchlight.indexPages.map(page => page.rowCount), [20, 6]);
  assert.equal(witchlight.card.itemId, '3895572');
  assert.equal(witchlight.card.name, 'Pixie Dust');
  assert.equal(witchlight.card.rarity, 'Uncommon');
  assert.match(witchlight.access.redirectUrl, /wild-beyond-the-witchlight$/);
  assert.equal(witchlight.access.bodyRead, false);
});

test('the era-specific erratum stays scoped to two printed sections', () => {
  const errata = data.stormKingsThunder.errata;
  assert.equal(errata.version, '2.0');
  assert.equal(errata.pdfPage, 1);
  assert.equal(errata.oldName, 'pixie dust');
  assert.equal(errata.replacementName, 'faerie dust');
  assert.deepEqual(errata.scope.map(row => [row.chapter, row.printedPage, row.section]), [
    [1, 35, 'Treasure'],
    [1, 35, 'Development'],
  ]);
  assert.equal(data.printedEffectsCompared, false);
  assert.equal(data.universalAliasAccepted, false);
  assert.equal(data.canonicalId, null);
  assert.equal(data.reusePermission, 'not-established');
  assert.equal(data.approvedDenominator, null);
  assert.equal(bundledCatalog().bundle.entries.some(row => /^(Pixie|Faerie) Dust$/.test(row.name.en ?? '')), false);
});
