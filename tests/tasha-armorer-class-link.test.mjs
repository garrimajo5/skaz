
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bundledCatalog, reviewedSupplementalReferences } from '../server/bundled-catalog.mjs';
import { createCatalog, isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { updateReviewedSpellClarifications } from '../scripts/update-reviewed-spell-clarifications.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const batch = 'tasha-armorer-class-link';
const past = ['tasha-battle-smith-class-link', 'tasha-alchemist-class-link'];
const prefix = 'legacy:2014:mechanic:artificer-tasha-';
const classId = prefix + 'class';
const related = prefix + 'armorer-specialty';
const starter = read('legacy-2014-tasha-artificer-start-and-progression.json');
const pack = read('legacy-2014-tasha-armorer.json');
const previous = [batch, ...past].map(name => validateCatalog(read('history/2026-12-12/' + name + '-prior.json'))[0]);
const [before] = previous;
const current = reviewedSupplementalReferences().find(entry => entry.id === classId);

function fixture(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const writer = createCatalog(db);
  const reader = createCatalog(db, { visible: isReviewedCatalogEntry });
  writer.installBundled({ version: bundledCatalog().version });
  const oldBundle = { ...starter, entries: starter.entries.map(entry => entry.id === classId ? before : entry) };
  writer.importEntries(oldBundle, { apply: true, withBundledLinks: true });
  const rows = () => db.prepare('SELECT * FROM catalog_entries ORDER BY id').all();
  const lookup = (id = classId) => reader.lookup(new URLSearchParams({ id }));
  const update = (mode, name = batch) => updateReviewedSpellClarifications(db, mode, name);
  return { db, writer, rows, lookup, update };
}

test('adding the Armorer changes only the links of the exact reviewed class and retains three earlier versions', () => {
  assert.deepEqual(current, { ...before, links: [...before.links, related].sort() });
  assert.ok(current.links.includes(prefix + 'battle-smith-specialty'));
  assert.ok(current.links.includes(prefix + 'alchemist-specialty'));
  for (const card of [...previous, current]) {
    assert.ok(isReviewedCatalogEntry(card));
    assert.equal(isReviewedCatalogEntry({ ...card, text: card.text + ' Ручная заметка.' }), false);
  }
});

test('one class row changes only after the Armorer link and every dependency are present and reviewed', t => {
  const { db, writer, rows, lookup, update } = fixture(t);
  const missing = rows();
  for (const mode of ['--preview', '--apply']) assert.throws(() => update(mode), /Missing linked catalog card/);
  assert.deepEqual(rows(), missing);
  writer.importEntries(pack, { apply: true, withBundledLinks: true });
  const modelId = prefix + 'armorer-guardian';
  const exact = lookup(modelId).entry;
  const set = db.prepare('UPDATE catalog_entries SET entry_json = ? WHERE id = ?');
  set.run(JSON.stringify({ ...exact, text: exact.text + ' Ручная заметка.' }), modelId);
  const forged = rows();
  for (const mode of ['--preview', '--apply']) assert.throws(() => update(mode), /Unreviewed linked catalog card.*armorer-guardian/);
  assert.deepEqual(rows(), forged);
  set.run(JSON.stringify(exact), modelId);
  const ready = rows();
  assert.deepEqual(update('--preview').pending, [classId]);
  assert.deepEqual(rows(), ready);
  assert.equal(update('--apply').changed, 1);
  assert.equal(update('--apply').changed, 0);
  assert.deepEqual(rows().filter(row => row.id !== classId), ready.filter(row => row.id !== classId));
  assert.deepEqual(lookup().entry, current);
  assert.ok(lookup().related.some(entry => entry.id === related));
  const models = lookup(prefix + 'armorer-arcane-armor').related;
  assert.ok(models.some(entry => entry.id === modelId));
  assert.ok(models.some(entry => entry.id === prefix + 'armorer-infiltrator'));
  assert.equal(update('--rollback').changed, 1);
  assert.equal(update('--rollback').changed, 0);
  assert.deepEqual(rows(), ready);
});

test('the three class releases roll back in order and reapply without losing any other row', t => {
  const { writer, rows, lookup, update } = fixture(t);
  writer.importEntries(pack, { apply: true, withBundledLinks: true });
  assert.equal(update('--apply').changed, 1);
  const installed = rows();
  for (const name of past) {
    assert.throws(() => update('--rollback', name), /Unreviewed version/);
    assert.deepEqual(rows(), installed);
  }

  const batches = [batch, ...past];
  for (const [i, name] of batches.entries()) {
    assert.equal(update('--rollback', name).changed, 1);
    assert.equal(update('--rollback', name).changed, 0);
    assert.deepEqual(lookup().entry, previous[i]);
  }
  for (const name of [...batches].reverse()) {
    assert.equal(update('--apply', name).changed, 1);
    assert.equal(update('--apply', name).changed, 0);
  }
  assert.deepEqual(lookup().entry, current);
  assert.deepEqual(rows(), installed);
});
