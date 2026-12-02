import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { bundledCatalog } from '../server/bundled-catalog.mjs';

const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const data = JSON.parse(read('catalog/d07-ravnica-encode-thoughts-boundary-2014.json'));
const scope = JSON.parse(read('catalog/scope-register-2014.json'));

test('Encode Thoughts and cross-indexed Chaos Bolt keep separate original sources and routes', () => {
  for (const [file, hash] of Object.entries(data.inputSha256)) {
    assert.equal(createHash('sha256').update(read(file)).digest('hex'), hash);
  }
  assert.equal(data.baseIndex.rowCount, 2);
  assert.equal(data.spell.observationId, 'dndsu:spells:741');
  assert.equal(data.spell.cardUrl, 'https://www.dndbeyond.com/spells/83532-encode-thoughts');
  assert.equal(data.spell.indexFields.level, 0);
  assert.deepEqual(data.spell.indexFields.components, ['S']);
  assert.ok(scope.records.some(row => row.id === data.spell.observationId && row.sourceIds.includes('112')));
  assert.equal(data.crossIndexedChaosBolt.observationId, 'dndsu:spells:464');
  assert.deepEqual(data.crossIndexedChaosBolt.originalSourceIds, ['109']);
  assert.equal(data.crossIndexedChaosBolt.cardUrl, 'https://www.dndbeyond.com/spells/14761-chaos-bolt');
  assert.match(data.crossIndexedChaosBolt.access.redirectUrl, /xanathars-guide-to-everything$/);
  assert.deepEqual(data.toc.routes.map(route => route.status), [301, 301, 307, 301]);
});

test('both Wizard index results remain separate from the historical explicit learning choice', () => {
  assert.deepEqual(data.wizardFilters.map(row => [row.classId, row.editionGroup]), [
    ['8', '5e Core Rules'], ['2190886', '5.5e Core Rules'],
  ]);
  assert.ok(data.wizardFilters.every(row => row.visibleCard === data.spell.cardUrl));
  assert.equal(data.historicStaffNote.staffAuthor, 'Halfwing');
  assert.equal(data.historicStaffNote.reportedBackground, 'Dimir Operative');
  assert.equal(data.historicStaffNote.reportedSeparateLearningChoice, true);
  assert.equal(data.historicStaffNote.currentCharacterBuilderChecked, false);
  assert.equal(data.fullSpellOrBackgroundTextReviewed, false);
  assert.equal(data.printedVersionEstablished, false);
  assert.equal(data.reusePermission, 'not-established');
  assert.equal(data.approvedDenominator, null);
  assert.equal(bundledCatalog().bundle.entries.some(row => row.name.en === 'Encode Thoughts'), false);
});
