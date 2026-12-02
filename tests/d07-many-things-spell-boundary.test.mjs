import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { bundledCatalog } from '../server/bundled-catalog.mjs';

const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const data = JSON.parse(read('catalog/d07-many-things-spell-boundary-2014.json'));
const scope = JSON.parse(read('catalog/scope-register-2014.json'));
const digitalId = row => new URL(row.cardUrl).pathname.match(/^\/spells\/(\d+)-/)[1];

test('the six filtered cards contain three source observations and three separately indexed PHB cards', () => {
  for (const [file, hash] of Object.entries(data.inputSha256)) {
    assert.equal(createHash('sha256').update(read(file)).digest('hex'), hash);
  }
  assert.equal(data.baseIndex.rowCount, 6);
  assert.deepEqual(data.spells.map(row => [digitalId(row), row.observationId]), [
    ['2158656', 'dndsu:spells:4660'], ['2158657', 'dndsu:spells:4663'], ['2158658', 'dndsu:spells:4664'],
  ]);
  assert.deepEqual(data.sharedPhbSpells.map(row => [digitalId(row), row.phb2014Index.observationId]), [
    ['2362', 'dndsu:spells:16'], ['2349', 'dndsu:spells:216'], ['2320', 'dndsu:spells:79'],
  ]);
  assert.deepEqual(data.toc.routes.map(route => route.status), [301, 307]);
  for (const spell of [...data.spells, ...data.sharedPhbSpells]) {
    assert.equal(spell.access.requestedUrl, spell.cardUrl);
    assert.equal(spell.access.status, 303);
    assert.equal(spell.access.bodyRead, false);
  }
  for (const shared of data.sharedPhbSpells) {
    const row = scope.records.find(entry => entry.id === shared.phb2014Index.observationId);
    assert.deepEqual(row.sourceIds, ['102']);
    assert.match(shared.access.redirectUrl, /players-handbook$/);
  }
});

test('the Spirit of Death duration gap and two unmatched UA names remain source evidence only', () => {
  const spirit = data.spells.find(row => row.name === 'Spirit of Death');
  assert.equal(spirit.playtestCandidate.duration, 'Concentration, up to 1 minute');
  assert.equal(spirit.indexTiming.duration, '1 Hour');
  assert.equal(spirit.indexFields.concentration, true);
  assert.deepEqual(data.playtest.absentFromObservedPublishedFilter.map(row => row.name),
    ['House of Cards', 'Summon Warrior Spirit']);
  assert.equal(data.playtest.inApprovedScope, false);
  assert.ok(data.spells.every(row => row.identityEstablished === false));
  assert.equal(data.printedVersionEstablished, false);
  assert.equal(data.fullSpellTextReviewed, false);
  assert.equal(data.reusePermission, 'not-established');
  assert.equal(data.approvedDenominator, null);
  const names = new Set(data.spells.map(row => row.name));
  assert.equal(bundledCatalog().bundle.entries.some(row => names.has(row.name.en)), false);
});
