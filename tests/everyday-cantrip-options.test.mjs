import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { bundledCatalog } from '../server/bundled-catalog.mjs';
import { createCatalog, validateCatalog } from '../server/catalog.mjs';
import { spellMaterialReferences } from '../server/spell-material-references.mjs';
import { updateReviewedSpellClarifications } from '../scripts/update-reviewed-spell-clarifications.mjs';

const ids = ['mage-hand', 'mending', 'prestidigitation', 'druidcraft', 'thaumaturgy']
  .map(slug => 'srd51:2014:spell:' + slug);
const [hand, mending, tricks, nature, wonder] = ids;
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
  const update = mode => updateReviewedSpellClarifications(database, mode, 'everyday-cantrip-options');
  return { database, read, rows, update };
}

test('2014 object cantrips keep separate limits for handling, repairing and cleaning', () => {
  assert.match(current.get(hand).text, /Предел нагрузки — 10 фунтов, а предел удаления от тебя — 30 футов/);
  assert.match(current.get(mending).text, /одно повреждение.*1 фут по каждому измерению/);
  assert.match(current.get(mending).text, /ремонт её не вернёт/);
  assert.match(current.get(tricks).text, /За одно накладывание выбираешь один эффект/);
  assert.match(current.get(tricks).text, /одновременно остаются до трёх немгновенных эффектов/);
});

test('short effects preserve components and distinguish duration from their subject', () => {
  assert.match(current.get(nature).text, /на ближайшие 24 часа, но сам проявляется только на один раунд/);
  assert.match(current.get(wonder).text, /Мгновенный звук и изменение голоса на минуту — отдельные варианты/);
  assert.match(current.get(wonder).text, /Для запертого замка у этого заговора нет такого эффекта/);
  for (const id of ids) assert.deepEqual(current.get(id).spell, previous.get(id).spell);
  const materials = spellMaterialReferences([...current.values()]);
  assert.equal(materials.length, 1);
  assert.equal(materials[0].catalogId, mending);
  assert.match(materials[0].materials.description, /магнитных камня/i);
});

test('five exact cards update together, expose in-app links and restore the previous rows', t => {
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

test('an unrelated same-ID variant prevents partial changes to the cantrip pack', t => {
  const { database, rows, update } = fixture(t);
  database.prepare('UPDATE catalog_entries SET entry_json = ? WHERE id = ?')
    .run(JSON.stringify({ ...previous.get(hand), text: 'Условие мастера о волшебной руке.' }), hand);
  const before = rows();
  assert.throws(() => update('--apply'), /Unreviewed version.*mage-hand/);
  assert.deepEqual(rows(), before);
});
