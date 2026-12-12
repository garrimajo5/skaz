
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bundledCatalog, reviewedSupplementalReferences } from '../server/bundled-catalog.mjs';
import { createCatalog, isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { updateReviewedSpellClarifications } from '../scripts/update-reviewed-spell-clarifications.mjs';

const batch = 'srd51-class-reference-links';
const previous = validateCatalog(JSON.parse(readFileSync(
  new URL('../catalog/history/2026-12-12/' + batch + '-prior.json', import.meta.url), 'utf8',
)));
const prefix = 'srd51:2014:mechanic:';
const links = new Map([
  ['sorcerer-class', 'sorcerer-draconic-bloodline'],
  ['warlock-class', 'warlock-fiend-patron'],
  ['druid-class', 'druid-land-circle'],
  ['wizard-class', 'wizard-level-progression'],
].map(([parent, related]) => [prefix + parent, prefix + related]));

test('class reference update adds only its reviewed link to each existing card', () => {
  const available = new Map(reviewedSupplementalReferences().map(entry => [entry.id, entry]));
  assert.equal(previous.length, links.size);
  for (const before of previous) {
    const after = available.get(before.id);
    assert.ok(isReviewedCatalogEntry(after));
    assert.deepEqual(after, { ...before, links: [...before.links, links.get(before.id)].sort() });
    assert.ok(!before.links.includes(links.get(before.id)));
  }
});

test('class reference updates require existing targets, are repeatable and roll back exactly', t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const writer = createCatalog(db);
  const reader = createCatalog(db, { visible: isReviewedCatalogEntry });
  const { bundle, version } = bundledCatalog();
  writer.installBundled({ version });
  const rows = () => db.prepare('SELECT * FROM catalog_entries ORDER BY id').all();
  const update = mode => updateReviewedSpellClarifications(db, mode, batch);
  const refs = new Map(reviewedSupplementalReferences().map(card => [card.id, card]));
  const supplied = new Set([...bundle.entries, ...previous].map(card => card.id));
  const dependencies = [];
  const pending = previous.flatMap(card => card.links);
  for (const id of pending) {
    if (supplied.has(id)) continue;
    const card = refs.get(id);
    assert.ok(card, id);
    supplied.add(id);
    dependencies.push(card);
    pending.push(...card.links);
  }
  writer.importEntries({ schemaVersion: 1, entries: [...dependencies, ...previous] }, { apply: true });
  const missing = rows();
  assert.throws(() => update('--apply'), /Missing linked catalog card/);
  assert.deepEqual(rows(), missing);
  const targets = [...links.values()].map(id => refs.get(id));
  writer.importEntries({ schemaVersion: 1, entries: targets }, { apply: true, withBundledLinks: true });
  const before = rows();
  assert.equal(update('--preview').pending.length, links.size);
  assert.deepEqual(rows(), before);
  assert.equal(update('--apply').changed, links.size);
  assert.equal(update('--apply').changed, 0);
  for (const [id, target] of links) {
    const { entry, related } = reader.lookup(new URLSearchParams({ id }));
    assert.ok(entry.links.includes(target));
    assert.ok(related.some(card => card.id === target));
  }
  assert.equal(update('--rollback').changed, links.size);
  assert.equal(update('--rollback').changed, 0);
  assert.deepEqual(rows(), before);
  const manual = { ...previous[0], text: previous[0].text + ' Ручная правка.' };
  db.prepare('UPDATE catalog_entries SET entry_json = ? WHERE id = ?').run(JSON.stringify(manual), manual.id);
  const edited = rows();
  assert.throws(() => update('--apply'), /Unreviewed version/);
  assert.deepEqual(rows(), edited);
});
