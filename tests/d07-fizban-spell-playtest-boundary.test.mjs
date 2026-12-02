import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { bundledCatalog } from '../server/bundled-catalog.mjs';

const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const data = JSON.parse(read('catalog/d07-fizban-spell-playtest-boundary-2014.json'));
const scope = JSON.parse(read('catalog/scope-register-2014.json'));
const byName = name => data.spells.find(spell => spell.name === name);

test('seven published Fizban cards and chapter routes do not admit the playtest to catalog scope', () => {
  for (const [file, hash] of Object.entries(data.inputSha256)) {
    assert.equal(createHash('sha256').update(read(file)).digest('hex'), hash);
  }
  assert.equal(data.baseIndex.rowCount, 7);
  assert.deepEqual(data.spells.map(spell => [
    new URL(spell.cardUrl).pathname.match(/^\/spells\/(\d+)-/)[1], spell.observationId,
  ]), [
    ['1183862', 'dndsu:spells:3813'],
    ['1183863', 'dndsu:spells:3814'],
    ['1183864', 'dndsu:spells:3815'],
    ['1183865', 'dndsu:spells:3816'],
    ['1183866', 'dndsu:spells:3817'],
    ['1183867', 'dndsu:spells:3818'],
    ['1183868', 'dndsu:spells:3819'],
  ]);
  assert.equal(data.toc.locator, 'https://www.dndbeyond.com/sources/ftod/dragon-magic#Spells');
  assert.deepEqual(data.toc.routes.map(route => route.status), [301, 307, 301]);
  for (const spell of data.spells) {
    const row = scope.records.find(entry => entry.id === spell.observationId);
    assert.deepEqual(row.sourceIds, [data.sourceId]);
    assert.equal(spell.access.requestedUrl, spell.cardUrl);
    assert.equal(spell.access.bodyRead, false);
    assert.equal(spell.access.status, 303);
    assert.equal(spell.identityEstablished, false);
  }
  assert.equal(data.playtest.inApprovedScope, false);
  assert.equal(data.fullPublishedTextReviewed, false);
  assert.equal(data.rulesetRevisionEstablished, false);
  assert.equal(data.reusePermission, 'not-established');
  assert.equal(data.approvedDenominator, null);
  const names = new Set(data.spells.flatMap(spell => [spell.name, spell.playtestCandidate.title]));
  assert.equal(bundledCatalog().bundle.entries.some(row => names.has(row.name.en)), false);
});

test('casting speed, both frost cone observations and the Nathair projection retain their differences', () => {
  const ice = byName("Rime's Binding Ice");
  assert.equal(ice.playtestCandidate.title, "Icingdeath's Frost");
  assert.equal(ice.playtestCandidate.headingConeFeet, 15);
  assert.equal(ice.playtestCandidate.effectConeFeet, 30);
  assert.deepEqual(ice.indexArea, {shape: 'cone', feet: 30});
  const transformation = byName('Draconic Transformation');
  assert.equal(transformation.playtestCandidate.effectConeFeet, 30);
  assert.deepEqual(transformation.indexArea, {shape: 'cone', feet: 60});
  assert.equal(byName('Summon Draconic Spirit').playtestCandidate.effectConeFeet, null);
  const shield = byName("Fizban's Platinum Shield");
  assert.equal(shield.playtestCandidate.castingTime, '1 action');
  assert.equal(shield.indexTiming.castingTime, '1 Bonus Action');
  assert.equal(byName("Ashardalon's Stride").playtestCandidate.title, 'Flame Stride');
  const mischief = byName("Nathair's Mischief");
  assert.deepEqual(mischief.indexFields.components, ['M', 'S']);
  assert.deepEqual(mischief.playtestCandidate.fields.components, ['M', 'S']);
  assert.deepEqual(mischief.savedProjectionComponents, ['M', 'V']);
});
