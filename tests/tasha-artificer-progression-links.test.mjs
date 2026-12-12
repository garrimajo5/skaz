import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bundledCatalog, reviewedSupplementalReferences } from '../server/bundled-catalog.mjs';
import { createCatalog, isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { updateReviewedSpellClarifications } from '../scripts/update-reviewed-spell-clarifications.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const batch = 'tasha-artificer-progression-links';
const prefix = 'legacy:2014:mechanic:artificer-tasha-';
const id = prefix + 'level-progression';
const [before] = validateCatalog(read('history/2026-12-12/' + batch + '-prior.json'));
const available = new Map(reviewedSupplementalReferences().map(entry => [entry.id, entry]));
const after = available.get(id);
const links = [
  'tool-expertise', 'flash-of-genius', 'magic-item-adept', 'spell-storing-item',
  'magic-item-savant', 'magic-item-master', 'soul-of-artifice',
].map(suffix => prefix + suffix);
const starter = read('legacy-2014-tasha-artificer-start-and-progression.json');
const [previousClass] = validateCatalog(read('history/2026-12-12/tasha-alchemist-class-link-prior.json'));
const previousRows = new Map([before, previousClass].map(card => [card.id, card]));

test('the exact progression keeps all old fields and opens seven reviewed class features', () => {
  assert.deepEqual(after, { ...before, links: [...before.links, ...links].sort() });
  assert.ok(isReviewedCatalogEntry(before));
  assert.ok(isReviewedCatalogEntry(after));
  for (const link of links) assert.ok(available.get(link).links.includes(id));
});

function installedPrevious(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const writer = createCatalog(db);
  writer.installBundled({ version: bundledCatalog().version });
  writer.importEntries({ ...starter, entries: starter.entries.map(entry => previousRows.get(entry.id) ?? entry) }, {
    apply: true, withBundledLinks: true,
  });
  return { db, writer };
}

test('the progression upgrade is read-only in preview, needs installed targets, and rolls back exactly', t => {
  const { db, writer } = installedPrevious(t);
  const reader = createCatalog(db, { visible: isReviewedCatalogEntry });
  const rows = () => db.prepare('SELECT * FROM catalog_entries ORDER BY id').all();
  const update = mode => updateReviewedSpellClarifications(db, mode, batch);
  const missing = rows();
  assert.throws(() => update('--apply'), /Missing linked catalog card/);
  assert.deepEqual(rows(), missing);

  writer.importEntries({ schemaVersion: 1, entries: links.map(link => available.get(link)) }, {
    apply: true, withBundledLinks: true,
  });
  const initial = rows();
  assert.deepEqual(update('--preview').pending, [id]);
  assert.deepEqual(rows(), initial);
  assert.equal(update('--apply').changed, 1);
  assert.equal(update('--apply').changed, 0);
  const result = reader.lookup(new URLSearchParams({ id }));
  assert.deepEqual(result.entry, after);
  for (const link of links) assert.ok(result.related.some(entry => entry.id === link));
  assert.equal(update('--rollback').changed, 1);
  assert.equal(update('--rollback').changed, 0);
  assert.deepEqual(rows(), initial);
});

test('the progression upgrade preserves an unreviewed same-ID edit', t => {
  const { db } = installedPrevious(t);
  const edited = { ...before, text: before.text + ' Ручная заметка.' };
  db.prepare('UPDATE catalog_entries SET entry_json = ? WHERE id = ?').run(JSON.stringify(edited), id);
  const rows = () => db.prepare('SELECT * FROM catalog_entries ORDER BY id').all();
  const initial = rows();
  assert.throws(() => updateReviewedSpellClarifications(db, '--apply', batch), /Unreviewed version/);
  assert.deepEqual(rows(), initial);
  assert.equal(isReviewedCatalogEntry(edited), false);
});
