import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { bundledCatalog } from '../server/bundled-catalog.mjs';
import { createCatalog, validateCatalog } from '../server/catalog.mjs';
import { spellMaterialReferences } from '../server/spell-material-references.mjs';
import { updateReviewedSpellClarifications } from '../scripts/update-reviewed-spell-clarifications.mjs';

const ids = ['expeditious-retreat', 'longstrider', 'floating-disk', 'phantom-steed']
  .map(slug => 'srd51:2014:spell:' + slug);
const [retreat, strider, disk, steed] = ids;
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
  const update = mode => updateReviewedSpellClarifications(database, mode, 'travel-and-dash');
  return { database, read, rows, update };
}

test('travel cards distinguish a bonus Dash, current speed, and the number of targets', () => {
  assert.match(current.get(retreat).text, /входит в то же бонусное действие.*Показатель скорости остаётся 30 футов/);
  assert.match(current.get(strider).text, /Скорость 30 футов становится 40 футами.*Рывок.*добавит 40 футов/);
  assert.match(current.get(strider).text, /две цели с ячейкой 2-го круга или три с ячейкой 3-го/);
});

test('both rituals show travel limits while keeping materials and existing horse reference', () => {
  assert.match(current.get(disk).text, /не пересечёт яму глубиной 10 футов.*больше чем на 100 футов/);
  assert.match(current.get(steed).text, /на земле в свободном месте в пределах 30 футов/);
  assert.match(current.get(steed).text, /скорость 100 футов.*10 миль или 13 миль.*минута спешиться/);
  assert.ok(current.get(steed).links.includes('srd51:2014:monster:riding-horse'));
  for (const id of ids) assert.deepEqual(current.get(id).spell, previous.get(id).spell);
  const materials = new Map(spellMaterialReferences([...current.values()]).map(reference => [reference.catalogId, reference.materials]));
  assert.equal(materials.size, 2);
  assert.match(materials.get(disk).description, /капля ртути/i);
  assert.match(materials.get(strider).description, /щепотка земли/i);
});

test('four exact cards update together, expose in-app links and restore the previous rows', t => {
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

test('an unrelated same-ID variant prevents partial changes to the travel pack', t => {
  const { database, rows, update } = fixture(t);
  database.prepare('UPDATE catalog_entries SET entry_json = ? WHERE id = ?')
    .run(JSON.stringify({ ...previous.get(disk), text: 'Условие мастера о диске.' }), disk);
  const before = rows();
  assert.throws(() => update('--apply'), /Unreviewed version.*floating-disk/);
  assert.deepEqual(rows(), before);
});
