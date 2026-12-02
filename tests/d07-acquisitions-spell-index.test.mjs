import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { bundledCatalog } from '../server/bundled-catalog.mjs';

const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const data = JSON.parse(read('catalog/d07-acquisitions-spell-index-2014.json'));
const scope = JSON.parse(read('catalog/scope-register-2014.json'));

test('Acquisitions observations keep seven exact publisher IDs alongside their local names', () => {
  for (const [file, hash] of Object.entries(data.inputSha256)) {
    assert.equal(createHash('sha256').update(read(file)).digest('hex'), hash);
  }
  assert.equal(data.baseIndex.rowCount, 7);
  assert.deepEqual(data.spells.map(spell => [
    new URL(spell.cardUrl).pathname.match(/^\/spells\/(\d+)-/)[1], spell.observationId,
  ]), [
    ['188092', 'dndsu:spells:2018'],
    ['188104', 'dndsu:spells:1921'],
    ['188118', 'dndsu:spells:1922'],
    ['188121', 'dndsu:spells:1923'],
    ['188126', 'dndsu:spells:2340'],
    ['188129', 'dndsu:spells:2341'],
    ['188142', 'dndsu:spells:2344'],
  ]);
  assert.equal(data.toc.newSpellsUrl, 'https://www.dndbeyond.com/sources/ai/player-options#NewSpells');
  for (const spell of data.spells) {
    const row = scope.records.find(entry => entry.id === spell.observationId);
    assert.deepEqual(row.sourceIds, [data.sourceId]);
    assert.equal(row.names.en, spell.observationName);
    assert.equal(spell.access.requestedUrl, spell.cardUrl);
    assert.equal(spell.access.status, 303);
    assert.equal(spell.access.bodyRead, false);
    assert.equal(spell.access.redirectUrl, 'https://marketplace.dndbeyond.com/category/acquisitions-incorporated');
  }
  const missile = data.spells.find(spell => spell.observationId === 'dndsu:spells:2341');
  assert.equal(missile.name, "Jim's Magic Missile");
  assert.equal(missile.observationName, 'Jims Magic Missile');
});

test('both visible R markers are documented as index evidence and leave current runtime spell IDs alone', () => {
  const withMarker = data.spells.filter(spell => spell.indexFields.components.includes('R'));
  assert.deepEqual(withMarker.map(spell => spell.name), ['Gift of Gab', "Jim's Glowing Coin"]);
  for (const spell of data.spells) {
    assert.deepEqual(spell.indexFields.components.filter(code => code !== 'R'), spell.projectionComponents);
  }
  assert.equal(withMarker[0].indexTiming.castingTime, '1 Reaction *');
  assert.equal(data.fullSpellTextReviewed, false);
  assert.equal(data.rulesetRevisionEstablished, false);
  assert.equal(data.reusePermission, 'not-established');
  assert.equal(data.approvedDenominator, null);
  const names = new Set(data.spells.map(row => row.name));
  const { entries } = bundledCatalog().bundle;
  assert.ok(entries.some(row => row.id === 'srd51:2014:spell:magic-missile'));
  assert.equal(entries.some(row => names.has(row.name.en)), false);
});
