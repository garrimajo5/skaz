import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { bundledCatalog } from '../server/bundled-catalog.mjs';
import { createCatalog, validateCatalog } from '../server/catalog.mjs';
import { spellMaterialReferences } from '../server/spell-material-references.mjs';
import { updateReviewedSpellClarifications } from '../scripts/update-reviewed-spell-clarifications.mjs';

const ids = ['flame-blade', 'flaming-sphere', 'magic-weapon'].map(slug => 'srd51:2014:spell:' + slug);
const [blade, sphere, weapon] = ids;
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
  const update = mode => updateReviewedSpellClarifications(database, mode, 'spell-attacks-and-weapon-enchantment');
  return { database, read, rows, update };
}

test('2014 blade, sphere and enchanted weapon use different damage and action rules', () => {
  assert.match(current.get(blade).text, /Рукопашная атака заклинанием.*требует действия.*бонусного действия/);
  assert.match(current.get(blade).text, /3-го круга по-прежнему даёт 3к6.*4-го и 5-го кругов дают 4к6/);
  assert.match(current.get(sphere).text, /заканчивает свой ход в пределах 5 футов.*направляешь сферу на него/);
  assert.match(current.get(sphere).text, /После столкновения сфера больше не перемещается/);
  assert.match(current.get(sphere).text, /3к6, 4к6 и 5к6 огнём при провале/);
  assert.match(current.get(weapon).text, /3-го круга даёт \+1.*4-го и 5-го кругов дают \+2/);
  for (const id of ids) assert.deepEqual(current.get(id).spell, previous.get(id).spell);
  const materials = new Map(spellMaterialReferences([...current.values()]).map(reference => [reference.catalogId, reference.materials]));
  assert.equal(materials.size, 2);
  assert.match(materials.get(blade).description, /лист сумаха/i);
  assert.match(materials.get(sphere).description, /железного порошка/i);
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

test('an unrelated same-ID variant prevents partial changes to the weapon pack', t => {
  const { database, rows, update } = fixture(t);
  database.prepare('UPDATE catalog_entries SET entry_json = ? WHERE id = ?')
    .run(JSON.stringify({ ...previous.get(blade), text: 'Условие мастера о клинке.' }), blade);
  const before = rows();
  assert.throws(() => update('--apply'), /Unreviewed version.*flame-blade/);
  assert.deepEqual(rows(), before);
});
