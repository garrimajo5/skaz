import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const report = read('spelljammer-astral-adventuring-crosswalk-2014.json');
const previous = read('spelljammer-source-units-2014.json');

test('Astral Adventuring preserves the thirty source headings and counts the sixteen vessels only once', () => {
  const { chapterUrl, ...snapshot } = report.source;
  assert.deepEqual(snapshot, previous.sources.aag);
  assert.equal(chapterUrl, 'https://www.dndbeyond.com/sources/sais/aag/astral-adventuring');
  const anchors = report.sections.map(({ anchor }) => anchor);
  assert.deepEqual([anchors[0], anchors.at(-1)], ['HowSpelljammingWorks', 'SpelljammerVessels']);
  assert.deepEqual(report.vessels.anchors, previous.additionalSections.vessels.entries.map(({ url }) => new URL(url).hash.slice(1)));
  assert.equal(new Set([...anchors, ...report.vessels.anchors]).size, 46);
  assert.deepEqual([report.observed.sections, report.observed.previouslyCountedVessels], [30, 16]);
  const actual = Object.fromEntries(Object.keys(report.observed.counts)
    .map(coverage => [coverage, report.sections.filter(row => row.coverage === coverage).length]));
  assert.deepEqual(actual, { 'partial-reference': 17, 'contents-only': 9, 'general-rules-only': 1, 'public-inventory': 3, 'public-preview': 0 });
  assert.deepEqual(actual, report.observed.counts);
  assert.equal(report.bodyCoverage, 'not-verified');
  assert.equal(report.runtimeEntriesAdded, 0);
});

test('partial Wildspace references point to reviewed cards without claiming full sections', () => {
  const files = [
    'legacy-2014-spelljammer-action-speed-errata.json',
    'legacy-2014-spelljammer-wildspace.json',
    'legacy-2014-spelljammer-weightlessness.json',
    'legacy-2014-planar-and-astral-travel.json',
    'legacy-2014-spelljammer-wildspace-operations.json',
    'legacy-2014-spelljammer-wildspace-temperature.json',
    'srd51-exploration.json'
  ];
  const entries = new Map(files.flatMap(file => validateCatalog(read(file))).map(card => [card.id, card]));
  for (const { catalogId } of report.sections.filter(row => row.catalogId)) {
    assert.ok(isReviewedCatalogEntry(entries.get(catalogId)), catalogId);
  }
  const get = anchor => report.sections.find(row => row.anchor === anchor);
  assert.equal(get('Falling').coverage, 'general-rules-only');
  assert.equal(get('Weightlessness').catalogId, 'legacy:2014:mechanic:spelljammer-weightless-melee');
  assert.equal(new Set(report.sections.filter(row => row.coverage === 'partial-reference').map(row => row.catalogId)).size, 10);
  assert.equal(get('Temperature').catalogId, 'legacy:2014:mechanic:spelljammer-wildspace-temperature');
  assert.equal(get('Temperature').locator, 'Is It Hot or Cold in Space?');
  assert.match(get('Temperature').url, /dndbeyond\.com\/posts\/1285-/);
  assert.equal(get('SpelljammingShips').catalogId, 'legacy:2014:mechanic:spelljammer-helm-and-pilots');
  assert.equal(get('AstralFishing').catalogId, 'legacy:2014:mechanic:spelljammer-astral-fishing');
  assert.equal(get('ShipRepairs').catalogId, 'legacy:2014:mechanic:spelljammer-ship-repairs');
  assert.equal(get('ShiptoShipCombat').catalogId, get('ShipboardWeapons').catalogId);
  assert.equal(get('MagicItems').inventoryScope, 'boxed-set');
  assert.equal(get('Spells').report, 'catalog/d07-spelljammer-spell-source-2014.json');
  assert.equal(get('SpelljammerVessels').report, report.vessels.inventory);
});
