import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { bundledCatalog } from '../server/bundled-catalog.mjs';
import { createCatalog, validateCatalog } from '../server/catalog.mjs';
import { spellMaterialReferences } from '../server/spell-material-references.mjs';
import { updateReviewedSpellClarifications } from '../scripts/update-reviewed-spell-clarifications.mjs';

const ids = ['charm-person', 'calm-emotions', 'enthrall', 'fear'].map(slug => 'srd51:2014:spell:' + slug);
const [charm, calm, enthrall, fear] = ids;
const baseline = JSON.parse(readFileSync(new URL('../catalog/history/2026-11-28/bundled-catalog.json', import.meta.url), 'utf8'));
const previous = new Map(validateCatalog(baseline).filter(card => ids.includes(card.id)).map(card => [card.id, card]));
const { bundle } = bundledCatalog();
const priorCalmPack = JSON.parse(readFileSync(new URL('../catalog/history/2026-12-09/suggestion-charmed-prior.json', import.meta.url), 'utf8'));
const priorCalm = validateCatalog(priorCalmPack).find(card => card.id === calm);
const current = new Map(validateCatalog(bundle).filter(card => ids.includes(card.id)).map(card => [card.id, card.id === calm ? priorCalm : card]));

function fixture(t) {
  const database = new DatabaseSync(':memory:');
  t.after(() => database.close());
  const catalog = createCatalog(database);
  const entries = bundle.entries.map(card => previous.get(card.id) ?? card);
  catalog.importEntries({ schemaVersion: 1, entries }, { apply: true });
  const read = id => catalog.lookup(new URLSearchParams({ id }));
  const rows = () => database.prepare('SELECT * FROM catalog_entries ORDER BY id').all();
  const update = mode => updateReviewedSpellClarifications(database, mode, 'fear-charm-and-distraction');
  return { database, read, rows, update };
}

test('2014 charm, suppression and distraction keep different ending conditions', () => {
  assert.match(current.get(charm).text, /спасбросок Мудрости с преимуществом, если ты или твои спутники сражаетесь/);
  assert.match(current.get(charm).text, /После окончания он знает, кто его очаровал/);
  assert.match(current.get(calm).text, /может добровольно провалить спасбросок Харизмы/);
  assert.match(current.get(calm).text, /исходный эффект вернётся.*только если его длительность ещё не истекла/);
  assert.match(current.get(calm).text, /вред ей от заклинания/);
  assert.match(current.get(enthrall).text, /помеху к проверке Мудрости \(Восприятие\).*пока слышит тебя/);
  assert.match(current.get(enthrall).text, /не накладывает состояние «Очарованный»/);
  assert.match(current.get(fear).text, /совершить Рывок и уйти от тебя самым безопасным.*если есть куда отступить.*завершает/);
  assert.match(current.get(fear).text, /там, откуда тебя не видно/);
  assert.match(current.get(fear).text, /может повторить спасбросок Мудрости/);
  for (const id of ids) assert.deepEqual(current.get(id).spell, previous.get(id).spell);
  const materials = spellMaterialReferences([...current.values()]);
  assert.equal(materials.length, 1);
  assert.equal(materials[0].catalogId, fear);
  assert.match(materials[0].materials.description, /белое перо/i);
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

test('an unrelated same-ID variant prevents partial changes to the fear and charm pack', t => {
  const { database, rows, update } = fixture(t);
  database.prepare('UPDATE catalog_entries SET entry_json = ? WHERE id = ?')
    .run(JSON.stringify({ ...previous.get(fear), text: 'Условие мастера об испуге.' }), fear);
  const before = rows();
  assert.throws(() => update('--apply'), /Unreviewed version.*fear/);
  assert.deepEqual(rows(), before);
});
