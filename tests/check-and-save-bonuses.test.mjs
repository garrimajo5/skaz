import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { bundledCatalog } from '../server/bundled-catalog.mjs';
import { createCatalog, validateCatalog } from '../server/catalog.mjs';
import { spellMaterialReferences } from '../server/spell-material-references.mjs';
import { updateReviewedSpellClarifications } from '../scripts/update-reviewed-spell-clarifications.mjs';

const ids = ['guidance', 'resistance', 'bless', 'bane'].map(slug => 'srd51:2014:spell:' + slug);
const [guidance, resistance, bless, bane] = ids;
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
  const update = mode => updateReviewedSpellClarifications(database, mode, 'check-and-save-bonuses');
  return { database, read, rows, update };
}

test('single use of a cantrip differs from a new die per attack or save', () => {
  assert.match(current.get(guidance).text, /применить к4 один раз.*проверке Мудрости/);
  assert.match(current.get(resistance).text, /один раз для одного спасброска.*когда цель использует этот бонус/);
  assert.match(current.get(bless).text, /новый к4 для каждого своего броска атаки или спасброска/);
  assert.match(current.get(bane).text, /Спасбросок Харизмы решает.*вычитает новый к4 из каждого броска атаки или спасброска/);
  assert.match(current.get(bless).text, /У ячейки 2-го круга до четырёх целей/);
  assert.match(current.get(bane).text, /У ячейки 2-го круга до четырёх видимых целей/);
  for (const id of ids) assert.deepEqual(current.get(id).spell, previous.get(id).spell);
  const materials = new Map(spellMaterialReferences([...current.values()]).map(reference => [reference.catalogId, reference.materials]));
  assert.equal(materials.size, 3);
  assert.match(materials.get(resistance).description, /миниатюрный плащ/i);
  assert.match(materials.get(bless).description, /святой воды/i);
  assert.match(materials.get(bane).description, /капля крови/i);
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

test('an unrelated same-ID variant prevents partial changes to the bonus pack', t => {
  const { database, rows, update } = fixture(t);
  database.prepare('UPDATE catalog_entries SET entry_json = ? WHERE id = ?')
    .run(JSON.stringify({ ...previous.get(bless), text: 'Условие мастера о благословении.' }), bless);
  const before = rows();
  assert.throws(() => update('--apply'), /Unreviewed version.*bless/);
  assert.deepEqual(rows(), before);
});
