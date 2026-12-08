import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { bundledCatalog } from '../server/bundled-catalog.mjs';
import { createCatalog, isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { spellMaterialReferences } from '../server/spell-material-references.mjs';
import {
  sageAdviceAreaEntrySpellIds,
  updateReviewedSpellClarifications,
} from '../scripts/update-reviewed-spell-clarifications.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const prior = validateCatalog(read('history/2026-12-08/spell-area-entry-prior.json'));
const current = validateCatalog({
  schemaVersion: 1,
  entries: [
    ...bundledCatalog().bundle.entries,
    ...read('phb-2014-spell-summaries-2-5.json').entries,
  ].filter(entry => sageAdviceAreaEntrySpellIds.includes(entry.id)),
});
const byId = new Map(current.map(card => [card.id, card]));
const [moonbeam, daggers, guardians] = sageAdviceAreaEntrySpellIds.map(id => byId.get(id));
const batch = 'sage-advice-area-entry';

test('area spells distinguish the creature moving into a hazard from an area moving over it', () => {
  assert.match(moonbeam.text, /Появление луча или его перемещение на существо само по себе не вызывает спасбросок/);
  assert.match(moonbeam.text, /к началу своего хода.*Вход можно вызвать толчком.*Второй вход за тот же ход повторно не срабатывает/);
  assert.match(daggers.text, /Создание облака.*не наносит урон.*Первый вход за текущий ход может быть принудительным.*Повторный вход в тот же ход не наносит урон снова/);
  assert.match(daggers.text, /Спасброска нет/);
  assert.match(daggers.text, /прибавляет 2к4 к урону/);
  assert.match(guardians.text, /аура появилась или сместилась на существо, оно не совершает спасбросок за вход/);
  assert.match(guardians.text, /в том числе принудительное.*Начало своего хода внутри.*Замедление затронутых существ действует, пока они находятся в ауре/);
  for (const old of prior) {
    const card = byId.get(old.id);
    assert.ok(card.text.startsWith(old.text + '\nРазъяснение Sage Advice для правил 2014. '));
    assert.deepEqual({ ...card, text: old.text, source: { ...card.source, version: old.source.version } }, old);
    assert.ok(isReviewedCatalogEntry(old), old.id);
    assert.ok(isReviewedCatalogEntry(card), card.id);
  }
  const materials = new Map(spellMaterialReferences(current).map(row => [row.catalogId, row.materials.description]));
  assert.match(materials.get(moonbeam.id), /семян/i);
  assert.match(materials.get(daggers.id), /осколок стекла/i);
  assert.match(materials.get(guardians.id), /священный символ/i);
});

function installedCatalog(t, entries = prior) {
  const database = new DatabaseSync(':memory:');
  t.after(() => database.close());
  const catalog = createCatalog(database);
  const baseEntries = bundledCatalog().bundle.entries.filter(entry => !sageAdviceAreaEntrySpellIds.includes(entry.id));
  catalog.importEntries({ schemaVersion: 1, entries: [...baseEntries, ...entries] }, { apply: true });
  const rows = () => database.prepare('SELECT * FROM catalog_entries ORDER BY id').all();
  const update = mode => updateReviewedSpellClarifications(database, mode, batch);
  return { catalog, rows, update };
}

test('the exact publication and rollback update the PHB package and both bundled cards together', t => {
  const { catalog, rows, update } = installedCatalog(t);
  const original = rows();
  assert.deepEqual(new Set(update('--preview').pending), new Set(sageAdviceAreaEntrySpellIds));
  assert.deepEqual(rows(), original);
  assert.equal(update('--apply').changed, 3);
  assert.equal(update('--apply').changed, 0);
  for (const card of current) {
    assert.deepEqual(catalog.lookup(new URLSearchParams({ id: card.id })).entry, card);
  }
  assert.equal(update('--rollback').changed, 3);
  assert.equal(update('--rollback').changed, 0);
  assert.deepEqual(rows(), original);
});

test('one personal PHB edit or missing bundled card prevents the whole batch from changing', t => {
  const edited = prior.map(card => card.id === daggers.id
    ? { ...card, text: card.text + '\nМастер переносит облако.' } : card);
  const cases = [
    { entries: edited, error: /Unreviewed version/ },
    { entries: prior.filter(card => card.id !== moonbeam.id), error: /Missing installed catalog card/ },
  ];
  for (const { entries, error } of cases) {
    const { rows, update } = installedCatalog(t, entries);
    const original = rows();
    assert.throws(() => update('--apply'), error);
    assert.deepEqual(rows(), original);
  }
});
