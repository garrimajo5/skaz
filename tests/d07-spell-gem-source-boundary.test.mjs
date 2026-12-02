import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { bundledCatalog } from '../server/bundled-catalog.mjs';

const read = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const gem = JSON.parse(read('catalog/d07-spell-gem-source-boundary-2014.json'));
const scope = JSON.parse(read('catalog/scope-register-2014.json'));

test('Spell Gem matches the same 11 digital rows in IMR and Out of the Abyss', () => {
  const basis = 'catalog/d07-adventure-item-index-boundary-2014.json';
  const imr = JSON.parse(read(basis)).sources['161'].rows.filter(row => row.relationship === 'spell-gem-family');
  assert.equal(gem.inputSha256[basis], createHash('sha256').update(read(basis)).digest('hex'));
  assert.equal(gem.sourceId, '129');
  assert.deepEqual(scope.records.find(row => row.id === gem.referenceObservation).sourceIds, ['129']);
  assert.equal(gem.index.rowCount, 19);
  assert.equal(gem.index.nextPage, null);
  assert.equal(gem.rows.length, 11);
  assert.equal(new Set(gem.rows.map(row => row.itemId)).size, 11);
  assert.deepEqual(gem.rows.map(row => row.itemId), imr.map(row => row.itemId));
  assert.deepEqual(gem.rows.filter(row => row.name === 'Spell Gem').map(row => row.itemId), ['5536']);
  assert.ok(gem.rows.every(row => row.indexAttunement === 'Required'));

  for (const row of gem.rows) {
    const earlier = imr.find(item => item.itemId === row.itemId);
    for (const field of ['cardUrl', 'name', 'rarity', 'indexAttunement', 'type']) assert.equal(row[field], earlier[field]);
    assert.deepEqual(row.access, { status: 303, redirectUrl: 'https://marketplace.dndbeyond.com/category/SRC-00009', bodyRead: false });
  }
});

test('public errata and marketplace hops do not establish an appendix body or publication approval', () => {
  const chain = gem.toc.appendixRedirects;
  assert.deepEqual(chain.map(row => row.status), [301, 301, 307, 301, 302]);
  assert.ok(chain.every(row => row.bodyRead === false));
  assert.equal(chain.at(-1).redirectUrl, 'https://marketplace.dndbeyond.com/adventures/SRC-00009');
  assert.ok(chain.slice(1).every((row, i) => row.requestedUrl === chain[i].redirectUrl));
  assert.equal(gem.errata.version, '1.1');
  assert.equal(gem.errata.pages, 1);
  assert.deepEqual(gem.errata.spellGemOrAppendixBPages, []);
  assert.equal(gem.fullAppendixReviewed, false);
  assert.equal(gem.exactPrintVersion, 'unverified');
  assert.equal(gem.reusePermission, 'not-established');
  assert.equal(gem.catalogId, null);
  assert.equal(gem.approvedDenominator, null);
  assert.equal(bundledCatalog().bundle.entries.some(row => /(^|, )Spell Gem\b/.test(row.name.en ?? '')), false);
});

test('other Out of the Abyss rows keep their own marketplace routes and the unlocated observation', () => {
  const sources = ['129', '101'];
  assert.equal(gem.otherIndexRows.length, 8);
  assert.deepEqual(sources.map(source => gem.otherIndexRows.filter(row => row.exactNameObservation.sourceIds.includes(source)).length), [5, 3]);
  assert.equal(new Set([...gem.rows, ...gem.otherIndexRows].map(row => row.itemId)).size, 19);
  for (const row of gem.otherIndexRows) {
    const observation = scope.records.find(item => item.id === row.exactNameObservation.id);
    assert.deepEqual(observation.sourceIds, row.exactNameObservation.sourceIds);
    assert.equal(row.access.bodyRead, false);
    assert.match(row.access.redirectUrl, observation.sourceIds.includes('129') ? /SRC-00009$/ : /dungeon-masters-guide$/);
  }
  assert.deepEqual(gem.unlocatedReferenceNames, [{ id: 'dndsu:items:2374', name: 'Gravenhollow Compass Ring' }]);
  assert.equal(scope.records.find(row => row.id === 'dndsu:items:2374').sourceIds[0], '129');
});
