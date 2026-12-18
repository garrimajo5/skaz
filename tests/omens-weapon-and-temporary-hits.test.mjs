import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { bundledCatalog } from '../server/bundled-catalog.mjs';
import { createCatalog, validateCatalog } from '../server/catalog.mjs';
import { spellMaterialReferences } from '../server/spell-material-references.mjs';
import { updateReviewedSpellClarifications } from '../scripts/update-reviewed-spell-clarifications.mjs';

const ids = ['augury', 'false-life', 'divine-favor']
  .map(slug => 'srd51:2014:spell:' + slug);
const [active, second, third] = ids;
const baseline = JSON.parse(readFileSync(new URL('../catalog/history/2026-11-28/bundled-catalog.json', import.meta.url), 'utf8'));
const previous = new Map(validateCatalog(baseline).filter(card => ids.includes(card.id)).map(card => [card.id, card]));
const { bundle } = bundledCatalog();
const current = new Map(validateCatalog(bundle).filter(card => ids.includes(card.id)).map(card => [card.id, card]));
// This historical release still applies and rolls back its original reviewed version.
current.set(second, validateCatalog(JSON.parse(readFileSync(new URL('../catalog/history/2026-12-18/hit-point-spell-links-prior.json', import.meta.url), 'utf8'))).find(card => card.id === second));

function fixture(t) {
  const database = new DatabaseSync(':memory:');
  t.after(() => database.close());
  const catalog = createCatalog(database);
  const entries = bundle.entries.map(card => previous.get(card.id) ?? card);
  catalog.importEntries({ schemaVersion: 1, entries }, { apply: true });
  const read = id => catalog.lookup(new URLSearchParams({ id }));
  const rows = () => database.prepare('SELECT * FROM catalog_entries ORDER BY id').all();
  const update = mode => updateReviewedSpellClarifications(database, mode, 'omens-weapon-and-temporary-hits');
  return { database, read, rows, update };
}

test('the reviewed 2014 cards retain the checked limits and materials', () => {
  assert.match(current.get(active).text, /ближайшие 30 минут/);
  assert.match(current.get(active).text, /«Благо и беда» — оба вида/);
  assert.match(current.get(active).text, /25%, в третий — 50%/);
  assert.match(current.get(second).text, /выбери старый или новый запас/);
  assert.match(current.get(second).text, /1к4 \+ 9 временных хитов/);
  assert.match(current.get(third).text, /попадание из лука тоже получает дополнительный урон/);
  assert.match(current.get(third).text, /Промах и атака заклинанием этот урон не дают/);
  const materials = new Map(spellMaterialReferences([...current.values()]).map(reference => [reference.catalogId, reference.materials]));
  assert.equal(materials.size, 2);
  assert.match(materials.get(active).price.text, /25 зм/);
  assert.equal(materials.get(active).consumption.kind, 'retained');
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
  assert.throws(() => update('--apply'), /Unreviewed version.*divine-favor/);
  assert.deepEqual(rows(), before);
});
