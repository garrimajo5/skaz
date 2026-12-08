import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { bundledCatalog } from '../server/bundled-catalog.mjs';
import { createCatalog, validateCatalog } from '../server/catalog.mjs';
import { spellMaterialReferences } from '../server/spell-material-references.mjs';
import { updateReviewedSpellClarifications } from '../scripts/update-reviewed-spell-clarifications.mjs';

const ids = ['fog-cloud', 'gust-of-wind', 'blur'].map(slug => 'srd51:2014:spell:' + slug);
const [fog, wind, blur] = ids;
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
  const update = mode => updateReviewedSpellClarifications(database, mode, 'visibility-and-wind-lines');
  return { database, read, rows, update };
}

test('2014 visibility and wind examples keep attack, turn and sight boundaries distinct', () => {
  assert.match(current.get(fog).text, /Туман закрывает обзор и при ярком свете/);
  assert.match(current.get(fog).text, /20 футов при ячейке 1-го круга, 40 футов при ячейке 2-го и 60 футов при ячейке 3-го/);
  assert.match(current.get(wind).text, /начале хода существа.*Вход в линию в свой ход сам по себе не отталкивает/);
  assert.match(current.get(wind).text, /в сторону заклинателя стоит вдвое дороже/);
  assert.match(current.get(blur).text, /со слепым зрением в пределах его радиуса.*если он воспринимает тебя этим чувством/);
  assert.match(current.get(blur).text, /не меняет спасброски или КД/);
  for (const id of ids) assert.deepEqual(current.get(id).spell, previous.get(id).spell);
  const materials = spellMaterialReferences([...current.values()]);
  assert.equal(materials.length, 1);
  assert.equal(materials[0].catalogId, wind);
  assert.match(materials[0].materials.description, /семя бобового растения/i);
  assert.equal(materials[0].materials.consumption.kind, 'retained');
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

test('an unrelated same-ID variant prevents partial changes to the visibility pack', t => {
  const { database, rows, update } = fixture(t);
  database.prepare('UPDATE catalog_entries SET entry_json = ? WHERE id = ?')
    .run(JSON.stringify({ ...previous.get(fog), text: 'Условие мастера о тумане.' }), fog);
  const before = rows();
  assert.throws(() => update('--apply'), /Unreviewed version.*fog-cloud/);
  assert.deepEqual(rows(), before);
});
