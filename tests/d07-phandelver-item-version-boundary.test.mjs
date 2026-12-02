import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { bundledCatalog } from '../server/bundled-catalog.mjs';

const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const data = JSON.parse(read('catalog/d07-phandelver-item-version-boundary-2014.json'));
const { '110': legacy, '202': later } = data.sources;

test('five Phandelver names retain distinct publisher IDs and distinct access routes', () => {
  for (const [file, hash] of Object.entries(data.inputSha256)) {
    assert.equal(createHash('sha256').update(read(file)).digest('hex'), hash);
  }
  assert.deepEqual(legacy.pages.map(row => row.rowCount), [5]);
  assert.deepEqual(later.pages.map(row => row.rowCount), [20, 1]);
  assert.deepEqual(data.pairs.map(row => [row.name, row.legacyId, row.laterId]), [
    ['Dragonguard', '12467', '7247069'],
    ['Hew', '12482', '7247071'],
    ['Lightbringer', '12465', '7247072'],
    ['Spider Staff', '9088', '7247088'],
    ['Staff of Defense', '9090', '7247089'],
  ]);
  assert.equal(new Set([...legacy.rows, ...later.rows].map(row => row.itemId)).size, 26);
  assert.deepEqual(data.launchNote.legacyItemLinks, legacy.rows.map(row => row.cardUrl).sort());
  assert.equal(data.launchNote.publishedOn, '2023-09-05');
  for (const pair of data.pairs) {
    const old = legacy.rows.find(row => row.itemId === pair.legacyId);
    const current = later.rows.find(row => row.itemId === pair.laterId);
    assert.equal(old.legacyBadge, true);
    assert.equal(current.legacyBadge, false);
    assert.match(old.cardAccess.redirectUrl, /claim\/source\/lost-mine-of-phandelver$/);
    assert.match(current.cardAccess.redirectUrl, /category\/phandelver-and-below$/);
    assert.equal(old.cardAccess.bodyRead, false);
    assert.equal(current.cardAccess.bodyRead, false);
    assert.equal(pair.fullRulesCompared, false);
    assert.equal(pair.canonicalAliasAccepted, false);
  }
});

test('both staffs show class tags only on the later index row', () => {
  const cases = data.pairs.filter(row => row.name.includes('Staff'));
  assert.equal(cases.length, 2);
  for (const pair of cases) {
    const old = legacy.rows.find(row => row.itemId === pair.legacyId);
    const current = later.rows.find(row => row.itemId === pair.laterId);
    assert.equal(old.casterClassNoteDisplayed, false);
    assert.equal(current.casterClassNoteDisplayed, true);
    assert.equal(old.indexAttunement, 'Required');
    assert.equal(current.indexAttunement, 'Required');
  }
  assert.equal(data.adventurersLeague.page, 43);
  assert.equal(data.adventurersLeague.starterSetYear, 2014);
  assert.equal(data.fullRulesReviewed, false);
  assert.equal(data.acceptedCanonicalUnits, 0);
  assert.equal(data.approvedDenominator, null);
});

test('later filter preserves DMG references and two unobserved exact names', () => {
  const rowsFrom = id => later.rows.filter(row => row.exactNameObservations.some(reference => reference.sourceIds.includes(id)));
  assert.equal(rowsFrom('202').length, 12);
  assert.deepEqual(rowsFrom('101').map(row => row.itemId), ['5346', '5353', '5355', '5358']);
  assert.ok(rowsFrom('101').every(row => row.cardAccess || row.otherSourceWitness));
  assert.deepEqual(later.rows.filter(row => !row.exactNameObservations.length).map(row => row.itemId), ['7247085', '7247090']);
  assert.equal(bundledCatalog().bundle.entries.some(row => row.name.en === 'Netherese Ring of Protection'), false);
});
