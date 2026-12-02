import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { bundledCatalog } from '../server/bundled-catalog.mjs';

const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const data = JSON.parse(read('catalog/d07-strixhaven-spell-index-2014.json'));
const scope = JSON.parse(read('catalog/scope-register-2014.json'));

test('five Strixhaven spell addresses match the original observations and three chapter redirects', () => {
  for (const [file, hash] of Object.entries(data.inputSha256)) {
    assert.equal(createHash('sha256').update(read(file)).digest('hex'), hash);
  }
  assert.equal(data.baseIndex.rowCount, 5);
  assert.deepEqual(data.spells.map(spell => [
    new URL(spell.cardUrl).pathname.match(/^\/spells\/(\d+)-/)[1], spell.observationId,
  ]), [
    ['1239802', 'dndsu:spells:3938'],
    ['1239803', 'dndsu:spells:3939'],
    ['1239804', 'dndsu:spells:3946'],
    ['1239805', 'dndsu:spells:3947'],
    ['1239806', 'dndsu:spells:3948'],
  ]);
  assert.equal(data.toc.locator, 'https://www.dndbeyond.com/sources/sacoc/character-options#Spells');
  assert.deepEqual(data.toc.routes.map(route => route.status), [301, 307, 301]);
  for (const spell of data.spells) {
    const row = scope.records.find(entry => entry.id === spell.observationId);
    assert.deepEqual(row.sourceIds, [data.sourceId]);
    assert.equal(row.names.en.toLowerCase(), spell.name.toLowerCase());
    assert.equal(spell.access.requestedUrl, spell.cardUrl);
    assert.equal(spell.access.status, 303);
    assert.equal(spell.access.bodyRead, false);
  }
  assert.equal(data.spells[2].indexTiming.castingTime, '1 Reaction *');
  assert.equal(data.spells[4].indexTiming.range, '60 ft. (10 ft. *)');
});

test('open editorials keep the checked conditions distinct from licensed rules and runtime', () => {
  const [barbs, bloom] = data.editorials;
  assert.equal(barbs.observationId, 'dndsu:spells:3946');
  assert.deepEqual(barbs.supportedDetails, [
    'reaction-after-success', 'keep-lower-d20', 'different-recipient-including-caster',
    'advantage-on-next-roll-within-one-minute',
  ]);
  assert.equal(bloom.observationId, 'dndsu:spells:3948');
  assert.deepEqual(bloom.supportedDetails, [
    'ten-foot-area', 'constitution-save', 'base-2d6-necrotic',
    'healing-spends-hit-die', 'damage-and-hit-dice-scale-above-second-level',
  ]);
  assert.ok(data.editorials.every(item => item.evidenceKind === 'publisher-editorial-summary'));
  assert.equal(data.fullSpellTextReviewed, false);
  assert.equal(data.rulesetRevisionEstablished, false);
  assert.equal(data.reusePermission, 'not-established');
  assert.equal(data.approvedDenominator, null);
  const names = new Set(data.spells.map(row => row.name));
  assert.equal(bundledCatalog().bundle.entries.some(row => names.has(row.name.en)), false);
});
