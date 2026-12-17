
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bundledCatalog, reviewedSupplementalReferences } from '../server/bundled-catalog.mjs';
import { createCatalog, isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';
import { updateReviewedSpellClarifications } from '../scripts/update-reviewed-spell-clarifications.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const prefix = 'legacy:2014:mechanic:artificer-tasha-';
const pack = read('legacy-2014-tasha-infusion-index.json');
const [index] = validateCatalog(pack);
const basics = read('legacy-2014-tasha-artificer-basics.json');
const batch = 'tasha-infusion-index-link';
const [before] = validateCatalog(read('history/2026-12-12/' + batch + '-prior.json'));
const [after] = validateCatalog(read('history/2026-12-17/tasha-infusion-lifecycle-prior.json'));
const targets = new Map(reviewedSupplementalReferences().map(entry => [entry.id, entry]));
const tiers = [
  [2, 'returning-weapon', 'armor-of-magical-strength', 'replicate-magic-item-level-two', 'repeating-shot',
    'homunculus-servant', 'enhanced-defense', 'enhanced-arcane-focus', 'enhanced-weapon', 'mind-sharpener'],
  [6, 'resistant-armor', 'radiant-weapon', 'spell-refueling-ring', 'repulsion-shield', 'boots-of-the-winding-path'],
  [10, 'helm-of-awareness'],
  [14, 'arcane-propulsion-armor'],
];
const additionalTables = ['six','ten','fourteen'].map(level => prefix + 'replicate-magic-item-level-' + level);
const lookup = (store, id) => store.lookup(new URLSearchParams({ id }));

test('the 2014 Tasha index reaches 16 named infusions and four distinct replication tables', () => {
  const links = tiers.flatMap(([, ...ids]) => ids.map(id => prefix + id));
  assert.equal(links.length, 16);
  assert.deepEqual(index.links, [...links, ...additionalTables, before.id].sort());
  assert.equal(index.links.filter(id => id.includes('replicate-magic-item')).length, 4);
  const rows = index.text.split('\n').filter(line => /^\d+ \//.test(line));
  for (const [i, [threshold, ...ids]] of tiers.entries()) {
    assert.ok(rows[i].startsWith(threshold + ' / '));
    for (const id of ids) {
      const match = targets.get(prefix + id);
      assert.equal(match.ruleset, '5e-2014');
      const name = match.name.ru.split(': ').at(-1).replace(/ на 2-м уровне$/, '');
      assert.ok(rows[i].includes(name), name);
    }
  }
  assert.match(index.text, /одна именная инфузия, которую можно изучить несколько раз.*четыре таблицы/);
  assert.deepEqual(after, { ...before, links: [...before.links, index.id].sort() });
  assert.ok(isReviewedCatalogEntry(before) && isReviewedCatalogEntry(after));
});

test('both search names and all links open after an ordinary atomic install without changing the game', t => {
  const state = openStore(':memory:');
  t.after(() => state.close());
  const snapshot = state.read();
  const catalog = state.catalog;
  const preview = catalog.importEntries(pack, { withBundledLinks: true });
  assert.equal(preview.applied, false);
  assert.equal(catalog.importEntries(pack, { apply: true, withBundledLinks: true }).added, preview.added);
  assert.equal(catalog.importEntries(pack, { apply: true, withBundledLinks: true }).added, 0);
  for (const q of Object.values(index.name)) {
    const { entries } = catalog.search(new URLSearchParams({ kind: 'mechanic', q }));
    assert.ok(entries.some(entry => entry.id === index.id));
  }
  const result = lookup(catalog, index.id);
  assert.deepEqual(result.entry, index);
  assert.deepEqual(result.related.map(({ id }) => id).sort(), index.links);
  assert.ok(lookup(catalog, before.id).related.some(card => card.id === index.id));
  assert.deepEqual(state.read(), snapshot);
});

test('the new infusion link previews without writes, rejects stale dependencies and rolls back only its row', t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const writer = createCatalog(db);
  const reader = createCatalog(db, { visible: isReviewedCatalogEntry });
  writer.installBundled({ version: bundledCatalog().version });
  const oldBundle = { ...basics, entries: basics.entries.map(card => card.id === before.id ? before : card) };
  writer.importEntries(oldBundle, { apply: true, withBundledLinks: true });
  const rows = () => db.prepare('SELECT * FROM catalog_entries ORDER BY id').all();
  const update = mode => updateReviewedSpellClarifications(db, mode, batch);
  const missing = rows();
  for (const mode of ['--preview','--apply']) assert.throws(() => update(mode), /Missing linked catalog card/);
  assert.deepEqual(rows(), missing);

  writer.importEntries(pack, { apply: true, withBundledLinks: true });
  const armor = lookup(reader, prefix + 'armor-of-magical-strength').entry;
  const set = db.prepare('UPDATE catalog_entries SET entry_json = ? WHERE id = ?');
  set.run(JSON.stringify({ ...armor, text: armor.text + ' Ручная заметка.' }), armor.id);
  const forged = rows();
  for (const mode of ['--preview','--apply']) assert.throws(() => update(mode), /Unreviewed linked catalog card.*armor-of-magical-strength/);
  assert.deepEqual(rows(), forged);
  set.run(JSON.stringify(armor), armor.id);

  const ready = rows();
  assert.deepEqual(update('--preview').pending, [before.id]);
  assert.deepEqual(rows(), ready);
  assert.equal(update('--apply').changed, 1);
  assert.equal(update('--apply').changed, 0);
  assert.deepEqual(lookup(reader, before.id).entry, after);
  assert.deepEqual(rows().filter(card => card.id !== after.id), ready.filter(card => card.id !== after.id));
  assert.equal(update('--rollback').changed, 1);
  assert.equal(update('--rollback').changed, 0);
  assert.deepEqual(rows(), ready);
});
