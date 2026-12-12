
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bundledCatalog, reviewedSupplementalReferences } from '../server/bundled-catalog.mjs';
import { createCatalog, isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { updateReviewedSpellClarifications } from '../scripts/update-reviewed-spell-clarifications.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const battleBatch = 'tasha-battle-smith-class-link';
const alchemistBatch = 'tasha-alchemist-class-link';
const currentBundle = read('legacy-2014-tasha-artificer-start-and-progression.json');
const battleSmith = read('legacy-2014-tasha-battle-smith.json');
const prefix = 'legacy:2014:mechanic:artificer-tasha-';
const classId = prefix + 'class';
const related = prefix + 'battle-smith-specialty';
const [before] = validateCatalog(read('history/2026-12-12/' + battleBatch + '-prior.json'));
const [original] = validateCatalog(read('history/2026-12-12/' + alchemistBatch + '-prior.json'));
const current = reviewedSupplementalReferences().find(entry => entry.id === classId);

function fixture(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const writer = createCatalog(db);
  const reader = createCatalog(db, { visible: isReviewedCatalogEntry });
  writer.installBundled({ version: bundledCatalog().version });
  const oldBundle = { ...currentBundle, entries: currentBundle.entries.map(entry => entry.id === classId ? before : entry) };
  writer.importEntries(oldBundle, { apply: true, withBundledLinks: true });
  const readAll = () => db.prepare('SELECT * FROM catalog_entries ORDER BY id').all();
  const lookup = (id = classId) => reader.lookup(new URLSearchParams({ id }));
  const update = (mode, batch = battleBatch) => updateReviewedSpellClarifications(db, mode, batch);
  return { db, writer, readAll, lookup, update };
}

test('the Battle Smith adds one reviewed class link and preserves both older exact class versions', () => {
  assert.deepEqual(current, { ...before, links: [...before.links, related].sort() });
  assert.ok(current.links.includes(prefix + 'alchemist-specialty'));
  assert.ok(isReviewedCatalogEntry(original));
  assert.ok(isReviewedCatalogEntry(before));
  assert.ok(isReviewedCatalogEntry(current));
  assert.equal(isReviewedCatalogEntry({ ...original, text: original.text + ' Ручная заметка.' }), false);
});

test('preview and update require the complete verified link graph and do not overwrite a manual dependency', t => {
  const { db, writer, readAll, lookup, update } = fixture(t);
  const missing = readAll();
  for (const mode of ['--preview', '--apply']) assert.throws(() => update(mode), /Missing linked catalog card/);
  assert.deepEqual(readAll(), missing);
  writer.importEntries(battleSmith, { apply: true, withBundledLinks: true });
  const spellId = 'phb:2014:spell:aura-of-vitality';
  const exact = lookup(spellId).entry;
  const set = db.prepare('UPDATE catalog_entries SET entry_json = ? WHERE id = ?');
  set.run(JSON.stringify({ ...exact, text: exact.text + ' Ручная заметка.' }), spellId);
  const changed = readAll();
  for (const mode of ['--preview', '--apply']) assert.throws(() => update(mode), /Unreviewed linked catalog card.*aura-of-vitality/);
  assert.deepEqual(readAll(), changed);
  set.run(JSON.stringify(exact), spellId);
  const ready = readAll();
  assert.deepEqual(update('--preview').pending, [classId]);
  assert.deepEqual(readAll(), ready);
  assert.equal(update('--apply').changed, 1);
  assert.equal(update('--apply').changed, 0);
  assert.deepEqual(lookup().entry, current);
  assert.ok(lookup().related.some(entry => entry.id === related));
  assert.ok(lookup(prefix + 'battle-smith-spell-table').related.some(entry => entry.id === spellId));
  assert.equal(update('--rollback').changed, 1);
  assert.equal(update('--rollback').changed, 0);
  assert.deepEqual(readAll(), ready);
});

test('both deployed class additions can be reverted and reapplied in their release order', t => {
  const { writer, readAll, lookup, update } = fixture(t);
  writer.importEntries(battleSmith, { apply: true, withBundledLinks: true });
  assert.equal(update('--apply').changed, 1);
  const latest = readAll();
  assert.throws(() => update('--rollback', alchemistBatch), /Unreviewed version/);
  assert.deepEqual(readAll(), latest);
  assert.equal(update('--rollback').changed, 1);
  assert.deepEqual(lookup().entry, before);
  assert.equal(update('--rollback', alchemistBatch).changed, 1);
  assert.deepEqual(lookup().entry, original);
  assert.equal(update('--apply', alchemistBatch).changed, 1);
  assert.deepEqual(lookup().entry, before);
  assert.equal(update('--apply').changed, 1);
  assert.deepEqual(readAll(), latest);
});
