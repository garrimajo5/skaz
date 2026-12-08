import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { bundledCatalog } from '../server/bundled-catalog.mjs';
import { createCatalog, validateCatalog } from '../server/catalog.mjs';
import { spellMaterialReferences } from '../server/spell-material-references.mjs';
import { coverAndAttackSpellIds, updateReviewedSpellClarifications } from '../scripts/update-reviewed-spell-clarifications.mjs';

const [sphereId, telekinesisId, shillelaghId] = coverAndAttackSpellIds;
const coverId = 'srd51:2014:mechanic:cover';
const disintegrateId = 'srd51:2014:spell:disintegrate';
const prior = JSON.parse(readFileSync(new URL('../catalog/history/2026-11-28/bundled-catalog.json', import.meta.url), 'utf8'));
const previous = new Map(validateCatalog(prior).filter(card => coverAndAttackSpellIds.includes(card.id)).map(card => [card.id, card]));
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
  const update = mode => updateReviewedSpellClarifications(database, mode, 'sage-advice-cover-and-attacks');
  return { database, read, rows, update };
}

test('2014 cover and weapon notes preserve the exact conditions in both contexts', () => {
  const sphere = stock.get(sphereId);
  const telekinesis = stock.get(telekinesisId);
  const shillelagh = stock.get(shillelaghId);
  assert.match(sphere.text, /«Распада» становится сфера, она исчезает без вреда для содержимого/);
  assert.doesNotMatch(sphere.text, /не подготовлено в каталоге/);
  assert.match(sphere.text, /полное укрытие.*уже захватил.*не может выбрать новую цель снаружи/);
  assert.match(telekinesis.text, /можешь сохранять захват по обычным правилам заклинания.*новую цель снаружи.*нельзя/);
  assert.match(shillelagh.text, /бонусную атаку другим концом зачарованного боевого посоха, кость урона этой атаки остаётся к4.*к8/);
  for (const id of coverAndAttackSpellIds) {
    assert.deepEqual(stock.get(id).spell, previous.get(id).spell);
  }
  assert.equal(spellMaterialReferences([shillelagh, sphere]).length, 2);
});

test('the three exact cards update together, expose reviewed links and reverse without changes elsewhere', t => {
  const { read, rows, update } = fixture(t);
  const before = rows();
  assert.deepEqual(new Set(update('--preview').pending), new Set(coverAndAttackSpellIds));
  assert.deepEqual(rows(), before);
  assert.equal(update('--apply').changed, 3);
  assert.equal(update('--apply').changed, 0);
  assert.deepEqual(new Set(read(sphereId).related.map(card => card.id)), new Set(['srd51:2014:mechanic:concentration', coverId, disintegrateId]));
  assert.ok(read(telekinesisId).related.some(card => card.id === sphereId));
  assert.equal(update('--rollback').changed, 3);
  assert.equal(update('--rollback').changed, 0);
  assert.deepEqual(rows(), before);
});

test('no card is changed if a newly referenced 2014 spell lacks its reviewed content', t => {
  const { database, rows, update } = fixture(t);
  const unreviewed = { ...stock.get(disintegrateId), text: 'Текст игрока' };
  database.prepare('UPDATE catalog_entries SET entry_json = ? WHERE id = ?').run(JSON.stringify(unreviewed), disintegrateId);
  const before = rows();
  assert.throws(() => update('--apply'), /Unreviewed linked catalog card.*disintegrate/);
  assert.deepEqual(rows(), before);
});
