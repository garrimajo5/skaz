import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { bundledCatalog } from '../server/bundled-catalog.mjs';
import { createCatalog, validateCatalog } from '../server/catalog.mjs';
import { spellMaterialReferences } from '../server/spell-material-references.mjs';
import { updateReviewedSpellClarifications } from '../scripts/update-reviewed-spell-clarifications.mjs';

const ids = ['compulsion', 'confusion', 'dominate-beast']
  .map(slug => 'srd51:2014:spell:' + slug);
const [compulsion, confusion, beast] = ids;
const baseline = JSON.parse(readFileSync(new URL('../catalog/history/2026-11-28/bundled-catalog.json', import.meta.url), 'utf8'));
const previous = new Map(validateCatalog(baseline).filter(card => ids.includes(card.id)).map(card => [card.id, card]));
const { bundle } = bundledCatalog();
const current = new Map(validateCatalog(bundle).filter(card => ids.includes(card.id)).map(card => [card.id, card]));

function fixture(t) {
  const database = new DatabaseSync(':memory:');
  t.after(() => database.close());
  const catalog = createCatalog(database);
  const entries = bundle.entries.map(card => previous.get(card.id) ?? card);
  catalog.importEntries({ schemaVersion: 1, entries }, { apply: true });
  const read = id => catalog.lookup(new URLSearchParams({ id }));
  const rows = () => database.prepare('SELECT * FROM catalog_entries ORDER BY id').all();
  const update = mode => updateReviewedSpellClarifications(database, mode, 'compulsion-confusion-and-beast-control');
  return { database, read, rows, update };
}

test('the 2014 spell control paths distinguish optional saves and retained action choices', () => {
  assert.match(current.get(compulsion).text, /После движения могут повторить спасбросок/);
  assert.match(current.get(compulsion).text, /следующем ходу цель может сначала действовать/);
  assert.match(current.get(confusion).text, /В конце своего хода цель может повторить спасбросок/);
  assert.match(current.get(confusion).text, /не может совершать реакции даже при результате 9–10/);
  assert.match(current.get(beast).text, /расходует реакцию и зверя, и твою/);
  assert.match(current.get(beast).text, /При каждом получении урона зверь делает новый спасбросок/);
  for (const id of ids) assert.deepEqual(current.get(id).spell, previous.get(id).spell);
  const materials = spellMaterialReferences([...current.values()]);
  assert.deepEqual(materials.map(reference => reference.catalogId), [confusion]);
  assert.match(materials[0].materials.description, /ореховые скорлупки/i);
});
test('three exact cards update together, expose in-app links and restore the previous rows', t => {
  const { read, rows, update } = fixture(t);
  const before = rows();
  assert.deepEqual(new Set(update('--preview').pending), new Set(ids));
  assert.deepEqual(rows(), before);
  assert.equal(update('--apply').changed, ids.length);
  assert.equal(update('--apply').changed, 0);
  for (const id of ids) assert.deepEqual(new Set(read(id).related.map(card => card.id)), new Set(current.get(id).links));
  assert.equal(update('--rollback').changed, ids.length);
  assert.equal(update('--rollback').changed, 0);
  assert.deepEqual(rows(), before);
});

test('an unrelated same-ID variant prevents partial changes to the control pack', t => {
  const { database, rows, update } = fixture(t);
  database.prepare('UPDATE catalog_entries SET entry_json = ? WHERE id = ?')
    .run(JSON.stringify({ ...previous.get(beast), text: 'Условие мастера об управлении зверем.' }), beast);
  const before = rows();
  assert.throws(() => update('--apply'), /Unreviewed version.*dominate-beast/);
  assert.deepEqual(rows(), before);
});
