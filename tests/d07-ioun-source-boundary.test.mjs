import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { bundledCatalog } from '../server/bundled-catalog.mjs';

const read = name => JSON.parse(readFileSync(new URL('../catalog/' + name, import.meta.url), 'utf8'));
const evidence = read('d07-ioun-source-boundary-2014.json');

test('Ioun Stone observations keep the publisher links and evidence boundaries of each edition', () => {
  const sources = read('dndsu-source-register.json').sources;
  const observation = read('scope-register-2014.json').records.find(row => row.id === evidence.referenceObservation);
  assert.deepEqual(observation.sourceIds, evidence.observedSourceIds);
  assert.deepEqual(evidence.observedSourceIds, ['101', '161', '153']);
  assert.equal(evidence.srd.pages, 403);
  assert.deepEqual(evidence.srd.familyPages, [227, 228]);
  assert.deepEqual(evidence.srd.intellectHeadingPages, [227]);
  assert.match(evidence.parents['2014'].sourceLabel, /Basic Rules \(2014\)/);
  assert.equal(evidence.parents['2014'].namedSupplementInBody, 'Lost Laboratory of Kwalish');
  assert.equal(evidence.parents['2014'].itemId, '5415');
  assert.equal(evidence.parents['2024'].itemId, '9228804');
  assert.match(evidence.parents['2024'].sourceLabel, /273$/);

  for (const publication of Object.values(evidence.publications)) {
    assert.equal(sources.find(source => source.sourceId === publication.sourceId).title, publication.title);
    assert.equal(publication.appendixAccess.finalUrl, 'https://marketplace.dndbeyond.com/adventures/' + publication.productCode);
    assert.equal(publication.appendixAccess.bodyRead, false);
    assert.equal(publication.preview.appendixBodyReviewed, false);
    assert.match(publication.preview.sha256, /^[a-f0-9]{64}$/);
  }

  assert.deepEqual(evidence.variants.map(item => [item.itemId, item.sourceId, item.rarity]), [
    ['354050', '153', 'Rare'],
    ['354061', '153', 'Rare'],
    ['354054', '153', 'Rare'],
    ['354058', '153', 'Rare'],
    ['354066', '153', 'Rare'],
    ['354047', '153', 'Rare'],
    ['1145872', '161', 'Very Rare'],
  ]);
  assert.equal(new Set(evidence.variants.map(item => item.cardAccess.requestedUrl)).size, 7);
  for (const item of evidence.variants) {
    const source = Object.values(evidence.publications).find(publication => publication.sourceId === item.sourceId);
    assert.equal(item.cardAccess.finalUrl, 'https://marketplace.dndbeyond.com/category/' + source.productCode);
    assert.equal(item.cardAccess.bodyRead, false);
    assert.equal(item.officialRulesWitness, item.sourceId === '153' ? '2014-parent-card' : null);
    assert.equal(item.originalAppendixReviewed, false);
    assert.equal(item.attunement, 'Required');
    assert.deepEqual(item.srdExactNamePages, []);
    assert.equal(item.reusePermission, 'not-established');
    assert.equal(item.catalogId, null);
  }
  assert.equal(evidence.acceptedCanonicalVariants, 0);
  assert.equal(evidence.approvedDenominator, null);
});

test('the official variant locators do not add items or replace the licensed SRD variants', () => {
  const { entries } = bundledCatalog().bundle;
  const family = entries.filter(row => row.id.startsWith('srd51:2014:item:ioun-stone-'));
  assert.equal(family.length, 14);
  assert.equal(family.find(row => row.id.endsWith('-intellect')).name.en, 'Ioun Stone, Intellect');
  for (const entry of family) {
    assert.match(entry.source.url, /SRD_CC_v5\.1\.pdf#page=22[78]$/);
  }
  const names = new Set(evidence.variants.map(item => item.name.replace(' of ', ', ')));
  assert.equal(entries.some(item => names.has(item.name.en?.replace(' of ', ', '))), false);
});
