import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bundledCatalog, reviewedSupplementalReferences } from '../server/bundled-catalog.mjs';
import { createCatalog, isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { updateReviewedSpellClarifications } from '../scripts/update-reviewed-spell-clarifications.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const batch = 'tasha-alchemist-class-link';
const prefix = 'legacy:2014:mechanic:artificer-tasha-';
const id = prefix + 'class';
const related = prefix + 'alchemist-specialty';
const [before] = validateCatalog(read('history/2026-12-12/' + batch + '-prior.json'));
const available = new Map(reviewedSupplementalReferences().map(entry => [entry.id, entry]));
const [after] = validateCatalog(read('history/2026-12-12/tasha-battle-smith-class-link-prior.json'));
const starter = read('legacy-2014-tasha-artificer-start-and-progression.json');
const ray = read('phb-2014-low-circle-summaries.json').entries.find(card => card.id === 'phb:2014:spell:ray-of-sickness');

test('the class keeps its reviewed data and gains the single Alchemist specialty link', () => {
  assert.deepEqual(after, { ...before, links: [...before.links, related].sort() });
  assert.ok(isReviewedCatalogEntry(before));
  assert.ok(isReviewedCatalogEntry(after));
  assert.ok(available.get(related).links.includes(id));
});

function installedPrevious(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const writer = createCatalog(db);
  writer.installBundled({ version: bundledCatalog().version });
  writer.importEntries({ ...starter, entries: starter.entries.map(entry => entry.id === id ? before : entry) }, {
    apply: true, withBundledLinks: true,
  });
  return { db, writer };
}

test('the class link is previewed without writes, requires a valid target and rolls back exactly', t => {
  const { db, writer } = installedPrevious(t);
  const reader = createCatalog(db, { visible: isReviewedCatalogEntry });
  const rows = () => db.prepare('SELECT * FROM catalog_entries ORDER BY id').all();
  const update = mode => updateReviewedSpellClarifications(db, mode, batch);
  const missing = rows();
  assert.throws(() => update('--apply'), /Missing linked catalog card/);
  assert.deepEqual(rows(), missing);

  writer.importEntries({ schemaVersion: 1, entries: [ray] }, { apply: true });
  writer.importEntries({ schemaVersion: 1, entries: [available.get(related)] }, { apply: true, withBundledLinks: true });
  const write = db.prepare('UPDATE catalog_entries SET entry_json = ? WHERE id = ?');
  const [verifiedRay] = validateCatalog({ schemaVersion: 1, entries: [ray] });
  write.run(JSON.stringify({ ...verifiedRay, text: verifiedRay.text + ' Ручная заметка.' }), ray.id);
  const conflicting = rows();
  assert.throws(() => update('--apply'), /Unreviewed linked catalog card.*ray-of-sickness/);
  assert.deepEqual(rows(), conflicting);
  write.run(JSON.stringify(verifiedRay), ray.id);
  const initial = rows();
  assert.deepEqual(update('--preview').pending, [id]);
  assert.deepEqual(rows(), initial);
  assert.equal(update('--apply').changed, 1);
  assert.equal(update('--apply').changed, 0);
  const result = reader.lookup(new URLSearchParams({ id }));
  assert.deepEqual(result.entry, after);
  const specialty = result.related.find(card => card.id === related);
  assert.ok(specialty);
  const table = reader.lookup(new URLSearchParams({ id: prefix + 'alchemist-spell-table' }));
  assert.ok(table.related.some(card => card.id === ray.id));
  assert.equal(update('--rollback').changed, 1);
  assert.equal(update('--rollback').changed, 0);
  assert.deepEqual(rows(), initial);
});

test('the class link preserves a same-ID unreviewed manual edit', t => {
  const { db } = installedPrevious(t);
  const edited = { ...before, text: before.text + ' Ручная заметка.' };
  db.prepare('UPDATE catalog_entries SET entry_json = ? WHERE id = ?').run(JSON.stringify(edited), id);
  const rows = () => db.prepare('SELECT * FROM catalog_entries ORDER BY id').all();
  const initial = rows();
  assert.throws(() => updateReviewedSpellClarifications(db, '--apply', batch), /Unreviewed version/);
  assert.deepEqual(rows(), initial);
  assert.equal(isReviewedCatalogEntry(edited), false);
});
