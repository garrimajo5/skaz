import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { bundledCatalog } from '../server/bundled-catalog.mjs';
import { createCatalog, validateCatalog } from '../server/catalog.mjs';
import { spellMaterialReferences } from '../server/spell-material-references.mjs';
import { updateReviewedSpellClarifications } from '../scripts/update-reviewed-spell-clarifications.mjs';

const ids = ['pass-without-trace', 'nondetection', 'private-sanctum', 'illusory-script']
  .map(slug => 'srd51:2014:spell:' + slug);
const [trace, nondetection, sanctum, script] = ids;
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
  const update = mode => updateReviewedSpellClarifications(database, mode, 'concealment-and-divination-boundaries');
  return { database, read, rows, update };
}

test('2014 concealment distinguishes stealth, one protected target and choices for an area', () => {
  assert.match(current.get(trace).text, /бонус \+10 относится к проверке Ловкости \(Скрытность\)/);
  assert.match(current.get(trace).text, /магическое выслеживание остаётся возможным/);
  assert.match(current.get(nondetection).text, /нельзя выбрать целью прорицания или воспринять через магический сенсор/);
  assert.match(current.get(sanctum).text, /запретить телепортацию через границу.*не менять прохождение звука/);
  assert.match(current.get(sanctum).text, /со стороной до 200 футов.*ежедневно целый год/);
});

test('2014 illusory writing retains true sight, dispelling and both costs', () => {
  assert.match(current.get(script).text, /Истинное зрение позволяет прочесть исходное сообщение/);
  assert.match(current.get(script).text, /после рассеивания исчезнет и видимая подмена, и исходная надпись/);
  for (const id of ids) assert.deepEqual(current.get(id).spell, previous.get(id).spell);
  const materials = new Map(spellMaterialReferences([...current.values()]).map(reference => [reference.catalogId, reference.materials]));
  assert.equal(materials.size, 4);
  for (const [id, price] of [[script, '10 зм'], [nondetection, '25 зм']]) {
   assert.ok(materials.get(id).price.text.includes(price));
   assert.equal(materials.get(id).consumption.kind, 'consumed');
  }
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

test('an unrelated same-ID variant prevents partial changes to the concealment pack', t => {
  const { database, rows, update } = fixture(t);
  database.prepare('UPDATE catalog_entries SET entry_json = ? WHERE id = ?')
    .run(JSON.stringify({ ...previous.get(script), text: 'Условие мастера о записи.' }), script);
  const before = rows();
  assert.throws(() => update('--apply'), /Unreviewed version.*illusory-script/);
  assert.deepEqual(rows(), before);
});
