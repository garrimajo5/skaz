import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { bundledCatalog, reviewedSupplementalReferences } from '../server/bundled-catalog.mjs';
import { createCatalog, isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';
import { updateReviewedSpellClarifications } from '../scripts/update-reviewed-spell-clarifications.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file + '.json', import.meta.url), 'utf8'));
const packageWith = entries => ({ schemaVersion: 1, entries });
const stock = bundledCatalog().bundle.entries;
const mounts = validateCatalog(packageWith(reviewedSupplementalReferences()));
const ids = mounts.map(card => card.id);
const [peryton, dragonnel] = mounts;
const [prior] = validateCatalog(read('history/2026-12-09/greater-steed-forms-prior'));
const withForms = validateCatalog(read('history/2026-12-09/mounted-combat-references-prior'))
  .find(card => card.id === prior.id);
const current = validateCatalog(packageWith(read('legacy-2014-fourth-circle-summaries').entries))
  .find(card => card.id === prior.id);
const query = id => new URLSearchParams({ id });

test('reviewed steed forms preserve the 2014 statistics and the Master permission distinction', () => {
  assert.deepEqual(peryton.monster, {
    size: 'medium', type: 'monstrosity', armorClass: 13, hitPoints: 33, speed: { walk: 20, fly: 60 },
    abilities: { str: 16, dex: 12, con: 13, int: 9, wis: 12, cha: 10 }, challenge: '2', xp: 450,
  });
  assert.deepEqual(dragonnel.monster, {
    size: 'large', type: 'dragon', armorClass: 13, hitPoints: 58, speed: { walk: 30, fly: 60 },
    abilities: { str: 16, dex: 15, con: 12, int: 8, wis: 13, cha: 10 }, challenge: '2', xp: 450,
  });
  assert.match(peryton.text, /30 фт.*2к8/);
  assert.match(peryton.text, /немагических атак/);
  assert.match(peryton.text, /рога.*1к8 \+ 3.*когти.*2к4 \+ 3/i);
  assert.match(dragonnel.text, /Слепое зрение 30 фт, тёмное зрение 120 фт/);
  assert.match(dragonnel.text, /двух атак «Разрыв».*2к6 \+ 3/);
  assert.match(dragonnel.text, /с разрешения мастера/);
  assert.match(current.text, /С разрешения мастера можно выбрать драконнеля/);
  assert.deepEqual({ ...withForms, links: withForms.links.filter(id => !ids.includes(id)) }, prior);
  for (const mount of mounts) {
    assert.equal(isReviewedCatalogEntry(mount), true);
    assert.equal(isReviewedCatalogEntry({ ...mount, text: mount.text + ' Изменение.' }), false);
    assert.throws(() => validateCatalog(packageWith([{ ...mount, monster: undefined }])), /характеристики существа/);
  }
  assert.ok(ids.every(id => !stock.some(card => card.id === id)));
});

test('fresh import includes the reviewed steed dependencies and protected lookup opens all seven monsters', t => {
  const store = openStore(':memory:');
  t.after(() => store.close());
  const options = { withBundledLinks: true };
  store.catalog.installBundled({ version: store.catalog.previewBundled().version });
  const initialCount = store.catalog.coverage().total;
  const bundle = packageWith([current]);
  assert.throws(() => store.catalog.importEntries(bundle, { apply: true }), { status: 422 });
  assert.equal(store.catalog.coverage().total, initialCount);
  assert.throws(() => store.catalog.importEntries(packageWith([{ ...current, text: current.text + ' Изменение.' }]), options), { status: 422 });
  assert.deepEqual(new Set(store.catalog.importEntries(bundle, options).bundledLinks), new Set(ids));
  assert.equal(store.catalog.coverage().total, initialCount);
  assert.equal(store.catalog.importEntries(bundle, { ...options, apply: true }).added, 3);
  assert.equal(store.catalog.importEntries(bundle, { ...options, apply: true }).added, 0);

  const { campaignId, characterId } = store.read().context;
  store.access.apply({ action: 'bootstrap-owner', userId: 'steed-owner', displayName: 'Учебный всадник', campaignId, characterId });
  const reader = store.forUser('steed-owner', 'steed-view', { write: true }).catalog;
  const { related } = reader.lookup(query(current.id));
  assert.equal(related.filter(card => card.kind === 'monster').length, 7);
  for (const mount of mounts) {
    assert.deepEqual(reader.lookup(query(mount.id)).entry, mount);
    const search = new URLSearchParams({ kind: 'monster', q: mount.name.en, movement: 'fly' });
    assert.deepEqual(reader.search(search).entries, [mount]);
  }
});

test('protected steed update is atomic, retryable and reversible without removing newly referenced monsters', t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const catalog = createCatalog(db);
  catalog.importEntries(packageWith([...stock, prior]), { apply: true });
  const rows = () => db.prepare('SELECT * FROM catalog_entries ORDER BY id').all();
  const update = mode => updateReviewedSpellClarifications(db, mode, 'greater-steed-forms');
  const before = rows();
  assert.deepEqual(update('--preview').pendingReferences, [...ids].sort());
  assert.deepEqual(rows(), before);
  const applied = update('--apply');
  assert.equal(applied.changed, 1);
  assert.equal(applied.addedReferences, 2);
  assert.equal(update('--apply').addedReferences, 0);
  assert.deepEqual(catalog.lookup(query(prior.id)).entry, withForms);
  assert.equal(update('--rollback').changed, 1);
  assert.equal(update('--rollback').changed, 0);
  assert.deepEqual(catalog.lookup(query(prior.id)).entry, prior);
  for (const card of mounts) assert.deepEqual(catalog.lookup(query(card.id)).entry, card);

  const edit = { ...peryton, text: 'Другие правила вымышленного мастера.' };
  db.prepare('UPDATE catalog_entries SET entry_json = ? WHERE id = ?').run(JSON.stringify(edit), edit.id);
  const edited = rows();
  assert.throws(() => update('--apply'), /Unreviewed linked catalog card/);
  assert.deepEqual(rows(), edited);
});
