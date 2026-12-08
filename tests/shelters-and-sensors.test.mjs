import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { bundledCatalog } from '../server/bundled-catalog.mjs';
import { createCatalog, validateCatalog } from '../server/catalog.mjs';
import { spellMaterialReferences } from '../server/spell-material-references.mjs';
import { updateReviewedSpellClarifications } from '../scripts/update-reviewed-spell-clarifications.mjs';

const ids = ['rope-trick', 'tiny-hut', 'arcane-eye', 'clairvoyance']
  .map(slug => 'srd51:2014:spell:' + slug);
const [rope, hut, eye, sensor] = ids;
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
  const update = mode => updateReviewedSpellClarifications(database, mode, 'shelters-and-sensors');
  return { database, read, rows, update };
}

test('shelter boundaries distinguish looking, going through, and ending the effect', () => {
  assert.match(current.get(rope).text, /окно показывает происходящее.*через вход нельзя направить атаку или заклинание/);
  assert.match(current.get(rope).text, /существа и предметы выпадают наружу/);
  assert.match(current.get(hut).text, /союзник.*может выйти и вернуться/);
  assert.match(current.get(hut).text, /Если выйдет сам заклинатель, купол исчезнет/);
  assert.equal(current.get(hut).spell.ritual, true);
});

test('2014 arcane eye moves while clairvoyance switches the sense at one location', () => {
  assert.match(current.get(eye).text, /глаз в пределах 30 футов.*до 30 футов за действие/);
  assert.match(current.get(eye).text, /отверстие диаметром 1 дюйм.*сплошную дверь/);
  assert.match(current.get(sensor).text, /местоположение остаётся прежним.*действие, чтобы переключаться/);
  for (const id of ids) assert.deepEqual(current.get(id).spell, previous.get(id).spell);
  const materials = new Map(spellMaterialReferences([...current.values()]).map(reference => [reference.catalogId, reference.materials]));
  assert.equal(materials.size, 4);
  assert.match(materials.get(sensor).price.text, /100 зм/i);
  assert.equal(materials.get(sensor).consumption.kind, 'retained');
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

test('an unrelated same-ID variant prevents partial changes to the shelter and sensor pack', t => {
  const { database, rows, update } = fixture(t);
  database.prepare('UPDATE catalog_entries SET entry_json = ? WHERE id = ?')
    .run(JSON.stringify({ ...previous.get(eye), text: 'Условие мастера о сенсоре.' }), eye);
  const before = rows();
  assert.throws(() => update('--apply'), /Unreviewed version.*arcane-eye/);
  assert.deepEqual(rows(), before);
});
