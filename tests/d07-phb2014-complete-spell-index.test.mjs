import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { bundledCatalog } from '../server/bundled-catalog.mjs';

const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const data = JSON.parse(read('catalog/d07-phb2014-complete-spell-index.json'));
const scope = JSON.parse(read('catalog/scope-register-2014.json'));
const normalize = name => name.replaceAll('’', "'").toLowerCase();

test('the 19 PHB 2014 pages retain all 361 observations and 15 extra digital URLs', () => {
  for (const [file, hash] of Object.entries(data.inputSha256)) {
    assert.equal(createHash('sha256').update(read(file)).digest('hex'), hash);
  }
  assert.equal(data.publisherIndex.rowCount, 376);
  assert.deepEqual(data.publisherIndex.pages.map(page => page.rowCount), [...Array(18).fill(20), 16]);
  assert.equal(new Set(data.publisherIndex.pages.map(page => page.sha256)).size, 19);
  const old = scope.records.filter(row => row.section === 'spells' && row.sourceIds.includes('102'));
  const digital = data.matchedObservationCards;
  assert.equal(old.length, 361);
  assert.deepEqual(Object.keys(digital).sort(), old.map(row => row.id).sort());
  assert.equal(data.additionalDigitalRows.length, 15);
  const all = [...Object.values(digital), ...data.additionalDigitalRows.map(pair => pair.genericCard.cardUrl)];
  assert.equal(new Set(all).size, 376);
  assert.ok(all.every(url => /^https:\/\/www\.dndbeyond\.com\/spells\/\d+-/.test(url)));
});

test('the SRD headings and card routes keep the 15 generic cards distinct from named PHB URLs', () => {
  const { entries } = bundledCatalog().bundle;
  const acceptedNames = new Set(entries.filter(row => row.id.startsWith('srd51:2014:spell:')).map(row => normalize(row.name.en)));
  for (const pair of data.additionalDigitalRows) {
    const { genericCard, namedCard, namedObservationId } = pair;
    assert.equal(data.matchedObservationCards[namedObservationId], namedCard.cardUrl);
    assert.deepEqual(genericCard.indexFields, namedCard.indexFields);
    assert.equal(genericCard.access.status, 200);
    assert.equal(namedCard.access.status, 303);
    assert.ok(namedCard.access.redirectUrl.endsWith('/players-handbook'));
    assert.equal(genericCard.access.bodyRead, false);
    assert.equal(namedCard.access.bodyRead, false);
    assert.equal(pair.srdGenericHeadingPage, data.srd.genericHeadingPages[genericCard.name]);
    assert.ok(acceptedNames.has(normalize(genericCard.name)));
    assert.equal(pair.rulesIdentityEstablished, false);
  }
  assert.equal(data.srd.pages, 403);
  const diff = data.additionalDigitalRows.filter(pair => pair.genericCard.indexTiming.range !== pair.namedCard.indexTiming.range);
  assert.deepEqual(diff.map(pair => pair.genericCard.name), ['Magnificent Mansion', 'Resilient Sphere']);
  assert.ok(diff.every(pair => pair.genericCard.indexTiming.range.endsWith(' ( *)')));
});

test('PHB 2024 shows distinct same-titled cards and its different Sphere school remains outside scope', () => {
  const [sphere, mansion] = data.comparison2024;
  assert.equal(sphere.name, "Otiluke's Resilient Sphere");
  assert.match(sphere.cardUrl2014, /2349-otilukes-resilient-sphere$/);
  assert.match(sphere.cardUrl2024, /2619128-otilukes-resilient-sphere$/);
  assert.equal(sphere.indexFields2014.school, 'evocation');
  assert.equal(sphere.indexFields2024.school, 'abjuration');
  assert.match(mansion.cardUrl2014, /2362-mordenkainens-magnificent-mansion$/);
  assert.match(mansion.cardUrl2024, /2619112-mordenkainens-magnificent-mansion$/);
  assert.ok(data.comparison2024.every(row => row.inApprovedScope === false));
  assert.equal(data.fullCardTextReviewed, false);
  assert.equal(data.printedVersionsEquivalent, null);
  assert.equal(data.reusePermissionForNamedPublisherText, 'not-established');
  assert.equal(data.approvedDenominator, null);
});
