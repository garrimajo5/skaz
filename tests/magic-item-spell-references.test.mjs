import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { bundledCatalog } from '../server/bundled-catalog.mjs';
import { createCatalog, validateCatalog } from '../server/catalog.mjs';
import { spellMaterialReferences } from '../server/spell-material-references.mjs';
import { magicItemSpellReferenceIds, updateReviewedSpellClarifications } from '../scripts/update-reviewed-spell-clarifications.mjs';

const prior = JSON.parse(readFileSync(new URL('../catalog/history/2026-11-28/bundled-catalog.json', import.meta.url), 'utf8'));
const previous = new Map(prior.entries.filter(card => magicItemSpellReferenceIds.includes(card.id)).map(card => [card.id, card]));
const { bundle } = bundledCatalog();
const stockById = new Map(validateCatalog(bundle).map(card => [card.id, card]));

function fixture(t) {
  const database = new DatabaseSync(':memory:');
  t.after(() => database.close());
  const catalog = createCatalog(database);
  const entries = bundle.entries.map(card => previous.get(card.id) ?? card);
  catalog.importEntries({ schemaVersion: 1, entries }, { apply: true });
  const rows = () => database.prepare('SELECT * FROM catalog_entries ORDER BY id').all();
  return { database, catalog, rows };
}

test('Identify and Silence expose the relevant 2014 magic item rules inside the catalog', t => {
  const [identify, silence] = magicItemSpellReferenceIds.map(id => stockById.get(id));
  const charges = 'srd51:2014:mechanic:magic-item-charges';
  const cursedArmor = 'srd51:2014:item:armor-of-vulnerability';
  const commandWord = 'srd51:2014:mechanic:magic-item-command-word';
  assert.match(identify.text, /При доступном ритуальном сотворении требуется 11 минут/);
  assert.match(identify.text, /Заклинание обычно не раскрывает проклятие.*Доспеха уязвимости/);
  assert.match(silence.text, /В этой области нельзя произнести командное слово для активации предмета/);
  assert.deepEqual(new Set(identify.links), new Set([charges, cursedArmor]));
  assert.deepEqual(new Set(silence.links), new Set(['srd51:2014:mechanic:deafened', commandWord]));
  assert.equal(identify.spell.ritual, true);
  assert.equal(silence.spell.concentration, true);
  const materials = spellMaterialReferences([identify, silence]);
  assert.equal(materials.length, 1);
  assert.match(materials[0].materials.price.text, /100 зм/);
  assert.equal(materials[0].materials.consumption.kind, 'retained');

  const { database, catalog, rows } = fixture(t);
  const original = rows();
  const update = mode => updateReviewedSpellClarifications(database, mode, 'magic-item-spell-references');
  assert.deepEqual(new Set(update('--preview').pending), new Set(magicItemSpellReferenceIds));
  assert.deepEqual(rows(), original);
  assert.equal(update('--apply').changed, 2);
  assert.equal(update('--apply').changed, 0);
  for (const card of [identify, silence]) {
    const official = catalog.lookup(new URLSearchParams({ id: card.id }));
    assert.deepEqual(official.entry, card);
    assert.deepEqual(new Set(official.related.map(entry => entry.id)), new Set(card.links));
  }
  assert.equal(update('--rollback').changed, 2);
  assert.equal(update('--rollback').changed, 0);
  assert.deepEqual(rows(), original);
});

test('missing item rules prevent publication of both spell updates atomically', t => {
  const { database, rows } = fixture(t);
  database.prepare('DELETE FROM catalog_entries WHERE id = ?').run('srd51:2014:mechanic:magic-item-command-word');
  const before = rows();
  assert.throws(() => updateReviewedSpellClarifications(database, '--apply', 'magic-item-spell-references'), /Missing linked catalog card/);
  assert.deepEqual(rows(), before);
});


test('the published armor can be added in the same transaction and survives a spell rollback', t => {
  const { database, catalog, rows } = fixture(t);
  const armorId = 'srd51:2014:item:armor-of-vulnerability';
  const update = mode => updateReviewedSpellClarifications(database, mode, 'magic-item-spell-references');
  const complete = rows();
  database.prepare('DELETE FROM catalog_entries WHERE id = ?').run(armorId);
  const original = rows();
  const preview = update('--preview');
  assert.equal(preview.addedReferences, 0);
  assert.deepEqual(preview.pendingReferences, [armorId]);
  assert.deepEqual(rows(), original);
  const applied = update('--apply');
  assert.equal(applied.changed, 2);
  assert.equal(applied.addedReferences, 1);
  assert.deepEqual(catalog.lookup(new URLSearchParams({ id: armorId })).entry, stockById.get(armorId));
  assert.equal(update('--apply').addedReferences, 0);
  assert.equal(update('--rollback').changed, 2);
  assert.deepEqual(rows(), complete);
});
