import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { bundledCatalog } from '../server/bundled-catalog.mjs';
import { createCatalog, validateCatalog } from '../server/catalog.mjs';
import { spellMaterialReferences } from '../server/spell-material-references.mjs';
import { updateReviewedSpellClarifications } from '../scripts/update-reviewed-spell-clarifications.mjs';

const ids = ['teleportation-circle', 'tree-stride', 'meld-into-stone']
  .map(slug => 'srd51:2014:spell:' + slug);
const [active, second, third] = ids;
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
  const update = mode => updateReviewedSpellClarifications(database, mode, 'tree-stone-and-circle-travel');
  return { database, read, rows, update };
}

test('the reviewed 2014 cards retain the checked limits and materials', () => {
  assert.match(current.get(active).text, /портал действует до конца твоего следующего хода/);
  assert.match(current.get(active).text, /Материалы стоимостью 50 зм расходуются при каждом наложении/);
  assert.match(current.get(second).text, /Дерево назначения тоже должно быть живым и не меньше тебя/);
  assert.match(current.get(second).text, /Чтобы выйти у дерева назначения, нужны ещё 5 футов/);
  assert.match(current.get(third).text, /Мелкий скол камня не причинит тебе вреда/);
  assert.match(current.get(third).text, /полном разрушении камня.*50 дробящего урона/);
  const materials = new Map(spellMaterialReferences([...current.values()]).map(reference => [reference.catalogId, reference.materials]));
  assert.equal(materials.size, 1);
  assert.match(materials.get(active).price.text, /50 зм/);
  assert.equal(materials.get(active).consumption.kind, 'consumed');
  for (const id of ids) assert.deepEqual(current.get(id).spell, previous.get(id).spell);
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

test('an unrelated same-ID variant prevents partial changes to the reviewed update', t => {
  const { database, rows, update } = fixture(t);
  database.prepare('UPDATE catalog_entries SET entry_json = ? WHERE id = ?')
    .run(JSON.stringify({ ...previous.get(third), text: 'Личное условие мастера.' }), third);
  const before = rows();
  assert.throws(() => update('--apply'), /Unreviewed version.*meld-into-stone/);
  assert.deepEqual(rows(), before);
});
