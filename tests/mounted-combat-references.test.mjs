import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { bundledCatalog } from '../server/bundled-catalog.mjs';
import { createCatalog, validateCatalog } from '../server/catalog.mjs';
import { updateReviewedSpellClarifications } from '../scripts/update-reviewed-spell-clarifications.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file + '.json', import.meta.url), 'utf8'));
const packageWith = entries => ({ schemaVersion: 1, entries });
const stock = bundledCatalog().bundle.entries;
const prior = validateCatalog(read('history/2026-12-09/mounted-combat-references-prior'));
const mountedCombat = 'srd51:2014:mechanic:mounted-combat';
const greater = 'legacy:2014:spell:find-greater-steed';
const normal = 'srd51:2014:spell:find-steed';
const [beforeMounts] = validateCatalog(read('history/2026-12-09/greater-steed-forms-prior'));
const mounts = validateCatalog(read('legacy-2014-greater-steed-forms'));

test('both steed spell links can be released and rolled back after the earlier forms without discarding playable data', t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const catalog = createCatalog(db);
  catalog.importEntries(packageWith([
    ...stock.filter(entry => ![normal, mountedCombat].includes(entry.id)),
    prior.find(card => card.id === normal), beforeMounts,
  ]), { apply: true });
  const readEntry = id => catalog.lookup(new URLSearchParams({ id }));
  const rows = () => db.prepare('SELECT * FROM catalog_entries ORDER BY id').all();
  const update = (batch, mode) => updateReviewedSpellClarifications(db, mode, batch);
  const old = 'greater-steed-forms', next = 'mounted-combat-references';
  assert.equal(update(old, '--apply').addedReferences, 2);
  assert.deepEqual(readEntry(greater).entry, prior.find(card => card.id === greater));
  const before = rows();
  assert.deepEqual(update(next, '--preview').pendingReferences, [mountedCombat]);
  assert.deepEqual(rows(), before);
  const applied = update(next, '--apply');
  assert.equal(applied.changed, 2);
  assert.equal(applied.addedReferences, 1);
  assert.equal(update(next, '--apply').changed, 0);
  assert.equal(update(next, '--apply').addedReferences, 0);
  for (const card of prior) {
    const { entry, related } = readEntry(card.id);
    assert.deepEqual({ ...entry, links: entry.links.filter(link => link !== mountedCombat) }, card);
    assert.ok(related.some(rule => rule.id === mountedCombat));
    assert.match(readEntry(mountedCombat).entry.text, /половине твоей скорости/);
  }

  assert.equal(update(next, '--rollback').changed, 2);
  assert.equal(update(next, '--rollback').changed, 0);
  for (const card of prior) assert.deepEqual(readEntry(card.id).entry, card);
  assert.equal(update(old, '--rollback').changed, 1);
  assert.deepEqual(readEntry(greater).entry, beforeMounts);
  for (const mount of mounts) assert.deepEqual(readEntry(mount.id).entry, mount);
  const rule = readEntry(mountedCombat);
  assert.ok(rule.related.some(card => card.id === 'srd51:2014:mechanic:opportunity-attacks'));
});
