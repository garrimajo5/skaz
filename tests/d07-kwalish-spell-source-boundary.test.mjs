import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { bundledCatalog } from '../server/bundled-catalog.mjs';

const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const data = JSON.parse(read('catalog/d07-kwalish-spell-source-boundary-2014.json'));
const scope = JSON.parse(read('catalog/scope-register-2014.json'));

test('three published Kwalish spell cards match the old metadata and exact source IDs', () => {
  for (const [file, hash] of Object.entries(data.inputSha256)) {
    assert.equal(createHash('sha256').update(read(file)).digest('hex'), hash);
  }
  assert.equal(data.baseIndex.rowCount, 3);
  assert.deepEqual(data.spells.map(spell => spell.observationId), ['dndsu:spells:3847', 'dndsu:spells:3848', 'dndsu:spells:3849']);
  assert.deepEqual(data.spells.map(spell => spell.indexFields.level), [2, 4, 3]);
  assert.deepEqual(data.spells.map(spell => spell.indexFields.concentration), [true, false, false]);
  for (const spell of data.spells) {
    const row = scope.records.find(entry => entry.id === spell.observationId);
    assert.deepEqual(row.sourceIds, [data.sourceId]);
    assert.equal(spell.name, row.names.en);
    assert.equal(spell.access.bodyRead, false);
    assert.match(spell.access.redirectUrl, /SRC-00040$/);
    assert.deepEqual(spell.srdExactNamePages, []);
  }
  assert.equal(data.srd.pages, 403);
  assert.equal(data.srd.findFamiliarHeadingPage, 143);
});

test('both edition filter spell results agree without approving rules or character-builder support', () => {
  const cases = data.classFilters.map(row => [row.editionGroup, row.className, row.visibleCards.length]);
  assert.deepEqual(cases, [
    ['5e Core Rules', 'Warlock', 2],
    ['5e Core Rules', 'Wizard', 3],
    ['5.5e Core Rules', 'Warlock', 2],
    ['5.5e Core Rules', 'Wizard', 3],
  ]);
  assert.deepEqual(data.classFilters[0].visibleCards, data.classFilters[2].visibleCards);
  assert.deepEqual(data.classFilters[1].visibleCards, data.classFilters[3].visibleCards);
  assert.deepEqual(data.toc.appendixRedirects.map(hop => hop.status), [301, 301, 307, 301, 302]);
  assert.equal(data.toc.appendixRedirects.at(-1).redirectUrl, 'https://marketplace.dndbeyond.com/adventures/SRC-00040');
  assert.equal(data.fullSpellTextReviewed, false);
  assert.equal(data.characterBuilderChecked, false);
  assert.equal(data.rulesetRevisionEstablished, false);
  assert.equal(data.reusePermission, 'not-established');
  assert.equal(data.approvedDenominator, null);
  const names = new Set(data.spells.map(row => row.name));
  const { entries } = bundledCatalog().bundle;
  assert.ok(entries.some(row => row.id === 'srd51:2014:spell:find-familiar'));
  assert.equal(entries.some(row => names.has(row.name.en)), false);
});
