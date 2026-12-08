import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { bundledCatalog } from '../server/bundled-catalog.mjs';
import { createCatalog, validateCatalog } from '../server/catalog.mjs';
import { updateReviewedSpellClarifications } from '../scripts/update-reviewed-spell-clarifications.mjs';

const spellId = 'srd51:2014:spell:conjure-minor-elementals';
const concentration = 'srd51:2014:mechanic:concentration';
const monsterId = slug => 'srd51:2014:monster:' + slug;
const examples = [
  ['azer', '2', 39],
  ['gargoyle', '2', 52],
  ['magmin', '1/2', 9],
  ['dust-mephit', '1/2', 17],
  ['ice-mephit', '1/2', 21],
  ['magma-mephit', '1/2', 22],
  ['steam-mephit', '1/4', 21],
];
const newIds = examples.slice(2).map(([slug]) => monsterId(slug));
const prior = JSON.parse(readFileSync(new URL('../catalog/history/2026-12-08/conjure-minor-elementals-prior.json', import.meta.url), 'utf8'));
const [previous] = validateCatalog(prior);
const { bundle } = bundledCatalog();
const stock = new Map(validateCatalog(bundle).map(card => [card.id, card]));

function fixture(t) {
  const database = new DatabaseSync(':memory:');
  t.after(() => database.close());
  const catalog = createCatalog(database);
  const entries = bundle.entries
    .filter(card => !newIds.includes(card.id))
    .map(card => card.id === spellId ? previous : card);
  catalog.importEntries({ schemaVersion: 1, entries }, { apply: true });
  const read = id => catalog.lookup(new URLSearchParams({ id }));
  const rows = () => database.prepare('SELECT * FROM catalog_entries ORDER BY id').all();
  const update = mode => updateReviewedSpellClarifications(database, mode, 'minor-elemental-forms');
  return { database, read, rows, update };
}

test('Conjure Minor Elementals keeps the 2014 choices, slot breakpoints, and sample stat blocks', () => {
  const spell = stock.get(spellId);
  assert.deepEqual(spell.spell, previous.spell);
  assert.match(spell.text, /один элементаль опасности до 2, два до 1, четыре до 1\/2 или восемь до 1\/4/);
  assert.match(spell.text, /Конкретных элементалей в рамках этого варианта определяет мастер/);
  assert.match(spell.text, /один раз за всю группу, у неё свои ходы/);
  assert.match(spell.text, /Ячейка 6-го круга удваивает.*ячейка 8-го — утраивает/);
  assert.doesNotMatch(spell.text, /6–7|8–9|не подготовлен/);
  assert.deepEqual(new Set(spell.links), new Set([concentration, ...examples.map(([slug]) => monsterId(slug))]));
  for (const [slug, challenge, hitPoints] of examples) {
    const { ruleset, text, monster } = stock.get(monsterId(slug));
    assert.equal(ruleset, '5e-2014', slug);
    assert.equal(monster.type, 'elemental', slug);
    assert.equal(monster.challenge, challenge, slug);
    assert.equal(monster.hitPoints, hitPoints, slug);
    assert.equal(Object.keys(monster.abilities).length, 6, slug);
    assert.match(text, /Когти|молот|Мультиатака|Прикосновение|Касание/i, slug);
  }
});

test('release inserts just the five missing samples and rolls the spell back to its exact Sage Advice version', t => {
  const { read, rows, update } = fixture(t);
  const before = rows();
  const preview = update('--preview');
  assert.deepEqual(preview.pending, [spellId]);
  assert.deepEqual(new Set(preview.pendingReferences), new Set(newIds));
  assert.deepEqual(rows(), before);
  const published = update('--apply');
  assert.equal(published.changed, 1);
  assert.equal(published.addedReferences, 5);
  assert.deepEqual(read(spellId).related.map(card => card.id).sort(), stock.get(spellId).links);
  for (const id of newIds) assert.deepEqual(read(id).entry, stock.get(id));
  assert.deepEqual(update('--apply'), { mode: '--apply', pending: [], changed: 0, pendingReferences: [], addedReferences: 0 });
  assert.equal(update('--rollback').changed, 1);
  assert.deepEqual(read(spellId).entry, previous);
  assert.deepEqual(rows().filter(row => !newIds.includes(row.id)), before);
  for (const id of newIds) assert.deepEqual(read(id).entry, stock.get(id));
  assert.equal(update('--rollback').changed, 0);
});

test('unreviewed or missing linked entries leave the card and the bestiary untouched', t => {
  const { database, rows, update } = fixture(t);
  const gargoyle = monsterId('gargoyle');
  const write = database.prepare('UPDATE catalog_entries SET entry_json = ? WHERE id = ?');
  write.run(JSON.stringify({ ...stock.get(gargoyle), text: 'Ручная трактовка игрока.' }), gargoyle);
  const personal = rows();
  assert.throws(() => update('--apply'), /Unreviewed linked catalog card.*gargoyle/);
  assert.deepEqual(rows(), personal);
  write.run(JSON.stringify(stock.get(gargoyle)), gargoyle);
  database.prepare('DELETE FROM catalog_entries WHERE id = ?').run('srd51:2014:spell:blur');
  const missing = rows();
  assert.throws(() => update('--apply'), /Missing linked catalog card.*blur/);
  assert.deepEqual(rows(), missing);
});

