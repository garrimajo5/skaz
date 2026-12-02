import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { bundledCatalog } from '../server/bundled-catalog.mjs';

const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const data = JSON.parse(read('catalog/d07-wildemount-dunamancy-locators-2014.json'));
const scope = JSON.parse(read('catalog/scope-register-2014.json'));

test('Wildemount public search results do not replace the 15 spell observations', () => {
  for (const [file, hash] of Object.entries(data.inputSha256)) {
    assert.equal(createHash('sha256').update(read(file)).digest('hex'), hash);
  }
  assert.equal(data.baseIndex.visibleCards, 1);
  assert.equal(data.baseIndex.onlyCard.observationId, 'dndsu:spells:414');
  assert.equal(data.baseIndex.onlyCard.cardUrl, 'https://www.dndbeyond.com/spells/2397-shape-water');
  assert.deepEqual(data.baseIndex.onlyCard.originalSourceIds, ['107', '109']);
  assert.equal(data.nameSearch.visibleCards, 0);
  assert.equal(data.nameSearch.query, 'Gift of Alacrity');
  assert.equal(data.editorial.describedSpellCount, 15);
  assert.equal(data.editorial.linkedSpells, 10);
  assert.deepEqual(data.spells.map(spell => spell.observationId),
    scope.records.filter(row => row.section === 'spells' && row.sourceIds.includes('116')).map(row => row.id));
  assert.deepEqual(data.toc.routes.map(route => route.status), [301, 307, 301]);
});

test('direct publisher links and admitted gaps preserve scope without deciding access per spell', () => {
  assert.deepEqual(data.spells.filter(spell => !spell.editorialCardUrl).map(spell => spell.observationId),
    ['dndsu:spells:2445', 'dndsu:spells:2446', 'dndsu:spells:2447', 'dndsu:spells:2449', 'dndsu:spells:2456']);
  const gift = data.spells.find(spell => spell.observationId === 'dndsu:spells:2442');
  assert.equal(gift.editorialCardUrl, 'https://www.dndbeyond.com/spells/176233-gift-of-alacrity');
  for (const spell of data.spells.filter(spell => spell.editorialCardUrl)) {
    assert.equal(spell.access.requestedUrl, spell.editorialCardUrl);
    assert.equal(spell.access.status, 303);
    assert.equal(spell.access.bodyRead, false);
  }
  assert.deepEqual(data.editorial.defaultWizardTraditions, ['graviturgy', 'chronurgy']);
  assert.equal(data.editorial.dmMayAllowOtherCasters, true);
  assert.equal(data.editorial.perSpellEligibilityVerified, false);
  assert.equal(data.fullPublishedTextReviewed, false);
  assert.equal(data.characterBuilderChecked, false);
  assert.equal(data.reusePermission, 'not-established');
  assert.equal(data.approvedDenominator, null);
  const names = new Set(data.spells.map(row => row.name.toLowerCase()));
  assert.equal(bundledCatalog().bundle.entries.some(row => names.has(row.name.en.toLowerCase())), false);
});
