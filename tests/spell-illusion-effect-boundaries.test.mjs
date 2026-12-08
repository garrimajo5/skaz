import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { bundledCatalog } from '../server/bundled-catalog.mjs';
import { createCatalog, validateCatalog } from '../server/catalog.mjs';
import { spellMaterialReferences } from '../server/spell-material-references.mjs';
import { illusionEffectSpellIds, updateReviewedSpellClarifications } from '../scripts/update-reviewed-spell-clarifications.mjs';

const [mirror, major] = illusionEffectSpellIds;
const missile = 'srd51:2014:spell:magic-missile';
const silent = 'srd51:2014:spell:silent-image';
const prior = JSON.parse(readFileSync(new URL('../catalog/history/2026-11-28/bundled-catalog.json', import.meta.url), 'utf8'));
const previous = new Map(validateCatalog(prior).filter(card => illusionEffectSpellIds.includes(card.id)).map(card => [card.id, card]));
const { bundle } = bundledCatalog();
const stock = new Map(validateCatalog(bundle).map(card => [card.id, card]));

function fixture(t) {
  const database = new DatabaseSync(':memory:');
  t.after(() => database.close());
  const catalog = createCatalog(database);
  const entries = bundle.entries.map(card => previous.get(card.id) ?? card);
  catalog.importEntries({ schemaVersion: 1, entries }, { apply: true });
  const read = id => catalog.lookup(new URLSearchParams({ id }));
  const rows = () => database.prepare('SELECT * FROM catalog_entries ORDER BY id').all();
  const update = mode => updateReviewedSpellClarifications(database, mode, 'illusion-effect-boundaries');
  return { database, read, rows, update };
}

test('2014 illusion limits distinguish attacks, sounds and recognition', () => {
  const reflections = stock.get(mirror);
  const image = stock.get(major);
  assert.match(reflections.text, /при трёх копиях 6\+, при двух 8\+, при одной 11\+/);
  assert.match(reflections.text, /«Волшебная стрела» попадает без броска атаки.*не перенаправляют её на копию и не расходуют копию/);
  assert.match(image.text, /Образ появляется в видимой тебе точке в пределах дистанции/);
  assert.match(image.text, /Пока образ находится в пределах дистанции заклинания от тебя, действием можно перенести его/);
  assert.match(image.text, /Образ может менять звуки.*может вести разговор/);
  assert.match(image.text, /Интеллекта \(Расследование\) против Сл заклинаний/);
  assert.match(image.text, /Ячейка 6-го и выше: пока не рассеяно, без концентрации/);
  for (const id of illusionEffectSpellIds) assert.deepEqual(stock.get(id).spell, previous.get(id).spell);
  assert.match(spellMaterialReferences([image])[0].materials.description, /шерст/i);
});

test('both illusion cards update together and link the official comparisons', t => {
  const { read, rows, update } = fixture(t);
  const before = rows();
  assert.deepEqual(new Set(update('--preview').pending), new Set(illusionEffectSpellIds));
  assert.deepEqual(rows(), before);
  assert.equal(update('--apply').changed, 2);
  assert.equal(update('--apply').changed, 0);
  assert.ok(read(mirror).related.some(card => card.id === missile));
  assert.ok(read(major).related.some(card => card.id === silent));
  assert.equal(update('--rollback').changed, 2);
  assert.equal(update('--rollback').changed, 0);
  assert.deepEqual(rows(), before);
});

test('missing reference rejects the illusion update without editing the remaining cards', t => {
  const { database, rows, update } = fixture(t);
  database.prepare('DELETE FROM catalog_entries WHERE id = ?').run(silent);
  const before = rows();
  assert.throws(() => update('--apply'), /Missing linked catalog card.*silent-image/);
  assert.deepEqual(rows(), before);
});
