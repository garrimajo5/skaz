import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { bundledCatalog } from '../server/bundled-catalog.mjs';

const read = name => readFileSync(new URL('../catalog/' + name, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const evidence = JSON.parse(read('d07-adventure-item-index-boundary-2014.json'));
const scope = JSON.parse(read('scope-register-2014.json'));
const ioun = JSON.parse(read('d07-ioun-source-boundary-2014.json'));
const { '153': kwalish, '161': machine } = evidence.sources;
const rows = [...kwalish.rows, ...machine.rows];
const byRelation = (source, relation) => source.rows.filter(row => row.relationship === relation);

test('two adventure filters retain their selected input, pagination and specific observations', () => {
  for (const [file, hash] of Object.entries(evidence.inputSha256)) {
    assert.equal(createHash('sha256').update(read(file.slice('catalog/'.length))).digest('hex'), hash);
  }
  assert.equal(kwalish.filterId, '40');
  assert.equal(machine.filterId, '56');
  assert.deepEqual(kwalish.pages.map(page => [page.page, page.rowCount, page.nextPage]), [[1, 14, null]]);
  assert.deepEqual(machine.pages.map(page => [page.page, page.rowCount, page.nextPage]), [[1, 20, 2], [2, 5, null]]);
  assert.equal(new Set(rows.map(row => row.itemId)).size, 39);
  assert.equal(new Set(rows.map(row => row.cardUrl)).size, 39);

  const references = new Map(scope.records.map(row => [row.id, row]));
  for (const [sourceId, source] of Object.entries(evidence.sources)) {
    for (const row of source.rows) {
      assert.match(row.indexAttunement, /^(Required|——)$/u);
      for (const observation of row.exactNameObservations ?? []) {
        assert.deepEqual(references.get(observation.id).sourceIds, observation.sourceIds);
      }
      if (row.relationship === 'exact-name-same-source-observation') {
        assert.ok(row.exactNameObservations.some(observation => observation.sourceIds.includes(sourceId)));
      }
    }
  }

  const powered = kwalish.rows.find(row => row.itemId === '351921');
  assert.deepEqual(powered.exactNameObservations, [
    { id: 'dndsu:items:10778', sourceIds: ['218'] },
    { id: 'dndsu:items:10841', sourceIds: ['153'] },
  ]);
  assert.match(powered.cardAccess.redirectUrl, /SRC-00040$/);
});

test('the 25 IMR results distinguish eight item routes and the reused material', () => {
  const market = 'https://marketplace.dndbeyond.com/category/';
  assert.deepEqual(machine.countsByRelationship, {
    'exact-name-other-source-observation': 6,
    'exact-name-same-source-observation': 6,
    'name-absent-from-reference': 1,
    'ioun-stone-family': 1,
    'spell-gem-family': 11,
  });
  const supplement = machine.rows.filter(row => row.cardAccess?.redirectUrl === market + 'SRC-00056');
  assert.equal(supplement.length, 8);
  assert.ok(supplement.every(row => row.cardAccess.bodyRead === false));
  const [crown] = byRelation(machine, 'name-absent-from-reference');
  assert.equal(crown.name, 'Crown of the Forest');
  assert.equal(crown.itemId, '1146257');
  assert.equal(crown.cardAccess.redirectUrl, market + 'SRC-00056');
  assert.equal(crown.exactNameObservations, undefined);

  const other = byRelation(machine, 'exact-name-other-source-observation');
  assert.equal(other.length, 6);
  assert.ok(other.every(row => row.cardAccess.redirectUrl !== market + 'SRC-00056'));
  const spellGems = byRelation(machine, 'spell-gem-family');
  assert.equal(spellGems.length, 11);
  assert.equal(spellGems.filter(row => row.cardAccess?.redirectUrl === market + 'SRC-00009').length, 3);
  assert.ok(spellGems.every(row => row.familyObservation === 'dndsu:items:2373'));
});

test('seven Ioun subentries keep their prior evidence and neither source gains runtime items', () => {
  const iounRows = rows.filter(row => row.relationship === 'ioun-stone-family');
  assert.deepEqual(iounRows.map(row => row.itemId).sort(), ioun.variants.map(row => row.itemId).sort());
  assert.ok(iounRows.every(row => row.familyObservation === ioun.referenceObservation));
  assert.equal(evidence.fullAppendicesReviewed, false);
  assert.equal(evidence.approvedDenominator, null);
  assert.equal(evidence.acceptedCanonicalUnits, 0);
  assert.equal(evidence.reusePermission, 'not-established-for-these-source-claims');

  const { entries } = bundledCatalog().bundle;
  assert.ok(entries.some(row => row.id === 'srd51:2014:item:apparatus-of-the-crab'));
  assert.ok(entries.some(row => row.id === 'srd51:2014:item:ioun-stone-intellect'));
  assert.equal(entries.some(row => row.name.en === 'Crown of the Forest'), false);
});
