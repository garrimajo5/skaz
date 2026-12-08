import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { bundledCatalog } from '../server/bundled-catalog.mjs';
import { createCatalog, validateCatalog } from '../server/catalog.mjs';
import { spellMaterialReferences } from '../server/spell-material-references.mjs';
import { updateReviewedSpellClarifications } from '../scripts/update-reviewed-spell-clarifications.mjs';

const ids = ['find-traps', 'locate-object', 'locate-creature'].map(slug => 'srd51:2014:spell:' + slug);
const [traps, object, creature] = ids;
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
  const update = mode => updateReviewedSpellClarifications(database, mode, 'finding-and-detection-boundaries');
  return { database, read, rows, update };
}

test('2014 searching distinguishes presence, direction and physical barriers', () => {
  assert.match(current.get(traps).text, /ловушка на линии обзора.*в пределах 120 футов/);
  assert.match(current.get(traps).text, /Точное место ловушки придётся выяснить другими способами/);
  assert.match(current.get(object).text, /предмет нужно хотя бы раз видеть с расстояния до 30 футов/);
  assert.match(current.get(object).text, /тонкий лист свинца на прямом пути блокирует поиск/);
  assert.match(current.get(creature).text, /проточная вода шириной 10 футов уже мешает поиску/);
  assert.match(current.get(creature).text, /в другой форме.*поиск её не находит/);
  for (const id of ids) assert.deepEqual(current.get(id).spell, previous.get(id).spell);
  const materials = new Map(spellMaterialReferences([...current.values()]).map(reference => [reference.catalogId, reference.materials]));
  assert.equal(materials.size, 2);
  assert.match(materials.get(object).description, /веточка/i);
  assert.match(materials.get(creature).description, /шерсти ищейки/i);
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

test('an unrelated same-ID variant prevents partial changes to the search pack', t => {
  const { database, rows, update } = fixture(t);
  database.prepare('UPDATE catalog_entries SET entry_json = ? WHERE id = ?')
    .run(JSON.stringify({ ...previous.get(creature), text: 'Условие мастера о поиске.' }), creature);
  const before = rows();
  assert.throws(() => update('--apply'), /Unreviewed version.*locate-creature/);
  assert.deepEqual(rows(), before);
});
