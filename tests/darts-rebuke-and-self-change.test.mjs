import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import Facts from '../client/spell-facts.js';
import { bundledCatalog } from '../server/bundled-catalog.mjs';
import { createCatalog, validateCatalog } from '../server/catalog.mjs';
import { spellMaterialReferences } from '../server/spell-material-references.mjs';
import { updateReviewedSpellClarifications } from '../scripts/update-reviewed-spell-clarifications.mjs';

const ids = ['magic-missile', 'hellish-rebuke', 'alter-self']
  .map(slug => 'srd51:2014:spell:' + slug);
const [active, second, third] = ids;
const baseline = JSON.parse(readFileSync(new URL('../catalog/history/2026-11-28/bundled-catalog.json', import.meta.url), 'utf8'));
const previous = new Map(validateCatalog(baseline).filter(card => ids.includes(card.id)).map(card => [card.id, card]));
const { bundle } = bundledCatalog();
const retainedMagicMissile = JSON.parse(readFileSync(new URL('../catalog/history/2026-12-09/magic-missile-shield-link-prior.json', import.meta.url), 'utf8')).entries[0];
const reviewedBatch = { ...bundle, entries: bundle.entries.map(card => card.id === active ? retainedMagicMissile : card) };
const current = new Map(validateCatalog(reviewedBatch).filter(card => ids.includes(card.id)).map(card => [card.id, card]));

function fixture(t) {
  const database = new DatabaseSync(':memory:');
  t.after(() => database.close());
  const catalog = createCatalog(database);
  const entries = bundle.entries.map(card => previous.get(card.id) ?? card);
  catalog.importEntries({ schemaVersion: 1, entries }, { apply: true });
  const read = id => catalog.lookup(new URLSearchParams({ id }));
  const rows = () => database.prepare('SELECT * FROM catalog_entries ORDER BY id').all();
  const update = mode => updateReviewedSpellClarifications(database, mode, 'darts-rebuke-and-self-change');
  return { database, read, rows, update };
}

test('the reviewed 2014 cards retain the checked limits and materials', () => {
  assert.match(current.get(active).text, /Дротики попадают без бросков атаки и одновременно/);
  assert.match(current.get(active).text, /два дротика в одну видимую цель и по одному в ещё две/);
  assert.match(current.get(active).text, /«Щит» защищает свою цель/);
  assert.match(current.get(second).text, /видимое в пределах 60 футов существо уже нанесло тебе урон/);
  assert.match(current.get(second).text, /3к10 урона огнём/);
  assert.match(current.get(third).text, /В каждый момент действует один вариант.*сменить его, потрать действие/);
  assert.equal(spellMaterialReferences([...current.values()]).length, 0);
  assert.equal(Facts.summary(current.get(active), 9), '3×(1к4+1) силовое поле (база)');
  assert.deepEqual(Facts.calculate(current.get(active), 9), Facts.calculate(previous.get(active), 9));
  assert.equal(Facts.summary({ ...current.get(active), text: 'Личное правило мастера.' }, 9), null);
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
  assert.throws(() => update('--apply'), /Unreviewed version.*alter-self/);
  assert.deepEqual(rows(), before);
});
