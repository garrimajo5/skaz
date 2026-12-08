import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { bundledCatalog } from '../server/bundled-catalog.mjs';
import { createCatalog, validateCatalog } from '../server/catalog.mjs';
import { spellMaterialReferences } from '../server/spell-material-references.mjs';
import { updateReviewedSpellClarifications } from '../scripts/update-reviewed-spell-clarifications.mjs';

const id = 'srd51:2014:spell:reincarnate';
const raise = 'srd51:2014:spell:raise-dead';
const repose = 'srd51:2014:spell:gentle-repose';
const longer = 'srd51:2014:mechanic:longer-casting';
const prior = JSON.parse(readFileSync(new URL('../catalog/history/2026-11-28/bundled-catalog.json', import.meta.url), 'utf8'));
const previous = validateCatalog(prior).find(card => card.id === id);
const { bundle } = bundledCatalog();
const card = validateCatalog(bundle).find(entry => entry.id === id);

test('the 2014 Reincarnate table has all fourteen distinct ranges and preserves prescribed material', () => {
  const ranges = [...card.text.matchAll(/^(\d{2})–(\d{2,3}) — (.+)$/gm)];
  assert.deepEqual(ranges.map(([, start, end]) => [Number(start),Number(end)]), [
    [1,4],[5,13],[14,21],[22,25],[26,34],[35,42],[43,46],
    [47,52],[53,56],[57,60],[61,68],[69,76],[77,96],[97,100],
  ]);
  assert.deepEqual(ranges.map(([, , , race]) => race), [
    'драконорождённый','холмовой дварф','горный дварф','тёмный эльф',
    'высший эльф','лесной эльф','лесной гном','скальный гном','полуэльф',
    'полуорк','легконогий полурослик','коренастый полурослик','человек','тифлинг',
  ]);
  assert.match(card.text, /не более 10 дней назад.*создаёт новое взрослое тело.*свободную согласную душу/);
  assert.match(card.text, /Мастер сам выбирает тело или определяет его броском к100/);
  assert.match(card.text, /Воспоминания, опыт и прежние возможности сохраняются/);
  assert.deepEqual(card.spell, previous.spell);
  const [material] = spellMaterialReferences([card]);
  assert.match(material.materials.price.text, /не менее 1000 зм/);
  assert.equal(material.materials.consumption.kind, 'consumed');
});

test('the reviewed Reincarnate card updates atomically and rolls back exactly', t => {
  const database = new DatabaseSync(':memory:');
  t.after(() => database.close());
  const catalog = createCatalog(database);
  const entries = bundle.entries.map(entry => entry.id === id ? previous : entry);
  catalog.importEntries({ schemaVersion: 1, entries }, { apply: true });
  const read = () => catalog.lookup(new URLSearchParams({ id }));
  const rows = () => database.prepare('SELECT * FROM catalog_entries ORDER BY id').all();
  const update = mode => updateReviewedSpellClarifications(database, mode, 'reincarnation-reference');
  const before = rows();
  assert.deepEqual(update('--preview').pending, [id]);
  assert.deepEqual(rows(), before);
  assert.equal(update('--apply').changed, 1);
  assert.equal(update('--apply').changed, 0);
  assert.deepEqual(new Set(read().related.map(entry => entry.id)), new Set([raise,repose,longer]));
  assert.equal(update('--rollback').changed, 1);
  assert.deepEqual(rows(), before);
});
