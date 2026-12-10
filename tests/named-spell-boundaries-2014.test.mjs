import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { bundledCatalog } from '../server/bundled-catalog.mjs';
import { createCatalog, isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { spellMaterialReferences } from '../server/spell-material-references.mjs';
import { updateReviewedSpellClarifications } from '../scripts/update-reviewed-spell-clarifications.mjs';

const load = name => validateCatalog(JSON.parse(readFileSync(new URL('../catalog/' + name, import.meta.url), 'utf8')));
const before = load('history/2026-12-10/named-spell-boundaries-prior.json');
const { bundle } = bundledCatalog();
const current = validateCatalog(bundle).filter(entry => before.some(card => card.id === entry.id));
const [hut, chest, sphere] = ['tiny-hut', 'secret-chest', 'resilient-sphere'].map(slug => current.find(entry => entry.id.endsWith(':'+slug)));
const lookup = (catalog, id) => catalog.lookup(new URLSearchParams({ id }));
const batch = 'named-spell-boundaries';

test('named and SRD spell versions share the new printed details without changing structured rules', () => {
  assert.match(hut.text, /снаружи купол непрозрачен и окрашен в выбранный тобой цвет/);
  assert.match(chest.text, /свободное место на земле в 5 футах/);
  assert.match(sphere.text, /существо или предмет Большого размера или меньше/);
  assert.match(sphere.text, /Невесомая сфера вмещает цель впритык/);
  const materials = cards => spellMaterialReferences(cards).map(({ catalogId, materials }) => ({ catalogId, materials })).sort((a,b) => a.catalogId.localeCompare(b.catalogId));
  assert.equal(materials(current).length, 3);
  assert.deepEqual(materials(current), materials(before));
  assert.equal(spellMaterialReferences([{ ...chest, text:'Личный вариант.' }]).length, 0);
  for (const prior of before) {
    const next = current.find(entry => entry.id === prior.id);
    assert.deepEqual({ ...next, text: prior.text }, prior);
    assert.ok(isReviewedCatalogEntry(prior));
    assert.ok(isReviewedCatalogEntry(next));
  }
});

test('the three 2014 texts update and roll back exactly without replacing a personal variant', t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const writer = createCatalog(db);
  assert.equal(writer.previewBundled().added, bundle.entries.length);
  const reader = createCatalog(db, { visible: isReviewedCatalogEntry });
  writer.importEntries({ schemaVersion:1, entries:bundle.entries.map(card => before.find(prior => prior.id === card.id) ?? card) }, { apply:true });
  const apply = mode => updateReviewedSpellClarifications(db, mode, batch);
  const row = db.prepare('SELECT entry_json FROM catalog_entries WHERE id=?');
  const snapshot = () => before.map(({ id }) => row.get(id).entry_json);
  const expected = snapshot();
  const priorChest = before.find(card => card.id === chest.id);
  db.prepare('UPDATE catalog_entries SET entry_json=? WHERE id=?').run(JSON.stringify({ ...priorChest, text:'Личное условие мастера.' }), chest.id);
  const custom = snapshot();
  assert.throws(() => apply('--apply'), /Unreviewed version.*secret-chest/);
  assert.deepEqual(snapshot(), custom);
  db.prepare('UPDATE catalog_entries SET entry_json=? WHERE id=?').run(JSON.stringify(priorChest), chest.id);
  assert.deepEqual(snapshot(), expected);
  assert.equal(apply('--preview').pending.length, 3);
  assert.deepEqual(snapshot(), expected);
  assert.equal(apply('--apply').changed, 3);
  assert.equal(apply('--apply').changed, 0);
  for (const card of current) assert.deepEqual(lookup(reader, card.id).entry, card);
  for (const [q, card] of [['Leomund’s Tiny Hut',hut],['Leomund’s Secret Chest',chest],['Otiluke’s Resilient Sphere',sphere]]) {
    assert.equal(reader.search(new URLSearchParams({ q,kind:'spell' })).entries[0].id, card.id);
  }
  assert.equal(apply('--rollback').changed, 3);
  assert.deepEqual(snapshot(), expected);
  assert.equal(apply('--rollback').changed, 0);
});
