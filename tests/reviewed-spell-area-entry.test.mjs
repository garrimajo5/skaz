import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { bundledCatalog } from '../server/bundled-catalog.mjs';
import { createCatalog, isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { spellMaterialReferences } from '../server/spell-material-references.mjs';
import {
  sageAdviceAreaEntrySpellIds,
  sageAdviceAreaEffectSpellIds,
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

function installedCatalog(t, { entries = prior, group = batch, ids = sageAdviceAreaEntrySpellIds } = {}) {
  const database = new DatabaseSync(':memory:');
  t.after(() => database.close());
  const catalog = createCatalog(database);
  const baseEntries = bundledCatalog().bundle.entries.filter(entry => !ids.includes(entry.id));
  catalog.importEntries({ schemaVersion: 1, entries: [...baseEntries, ...entries] }, { apply: true });
  const rows = () => database.prepare('SELECT * FROM catalog_entries ORDER BY id').all();
  const update = (mode, groupOverride = group) => updateReviewedSpellClarifications(database, mode, groupOverride);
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
    const { rows, update } = installedCatalog(t, { entries });
    const original = rows();
    assert.throws(() => update('--apply'), error);
    assert.deepEqual(rows(), original);
  }
});


const effectGroup = 'sage-advice-area-effects';
const effectsBefore = validateCatalog(read('history/2026-12-08/spell-area-effects-prior.json'));
const tentaclesBeforeLimits = validateCatalog(read('history/2026-12-10/named-spell-limits-prior.json'))
  .find(card => card.id === 'srd51:2014:spell:black-tentacles');
const sleetBeforeMainRules = validateCatalog(read('history/2026-12-10/phb-errata-targets-and-timing-prior.json'))
  .find(card => card.id === 'srd51:2014:spell:sleet-storm');
const effectsAfter = validateCatalog(bundledCatalog().bundle).filter(card => sageAdviceAreaEffectSpellIds.includes(card.id))
  .map(card => card.id === tentaclesBeforeLimits.id ? tentaclesBeforeLimits : card.id === sleetBeforeMainRules.id ? sleetBeforeMainRules : card);
const effectsById = new Map(effectsAfter.map(card => [card.id, card]));
const [sleet, tentacles, cloud, blades, ward] = sageAdviceAreaEffectSpellIds.map(id => effectsById.get(id));

test('five area cards retain their own damage, target and concentration rules', () => {
  assert.match(sleet.text, /Появление «Метели» на существе само по себе не вызывает спасбросок Ловкости против падения/);
  assert.match(sleet.text, /кто начинает свой ход в области и уже концентрируется/);
  assert.match(sleet.text, /Спасбросок при входе относится к первому движению.*включая принудительное/);
  assert.match(tentacles.text, /Уже опутанная щупальцами цель.*3d6/);
  assert.match(tentacles.text, /Повторный вход в тот же ход не вызывает новый спасбросок за вход/);
  assert.match(cloud.text, /В начале каждого твоего хода туман удаляется от тебя на 10 футов/);
  assert.match(cloud.text, /Появление облака вокруг существа или перемещение облака на него само по себе не вызывает спасбросок/);
  assert.match(blades.text, /укрытие на три четверти/);
  assert.match(blades.text, /даже если его туда толкнули/);
  assert.match(ward.text, /Для существа выбранного вида появление защищённой области вокруг него само по себе не наносит урон/);
  assert.match(ward.text, /Урон в начале своего хода и защита паролем действуют по условиям заклинания/);
  for (const old of effectsBefore) {
    const card = effectsById.get(old.id);
    assert.ok(card.text.startsWith(old.text + '\nРазъяснение Sage Advice для правил 2014. '));
    assert.deepEqual({ ...card, text: old.text, source: { ...card.source, version: old.source.version } }, old);
    assert.ok(isReviewedCatalogEntry(old), old.id);
  }
  const materials = new Map(spellMaterialReferences(effectsAfter).map(row => [row.catalogId, row.materials]));
  assert.match(materials.get(sleet.id).description, /пыли/);
  assert.match(materials.get(tentacles.id).description, /щупальц/);
  assert.match(materials.get(ward.id).description, /порош/);
});

test('the later area batch rolls Sleet Storm back to its corrected PHB version', t => {
  const { catalog, rows, update } = installedCatalog(t, {
    entries: effectsBefore,
    group: effectGroup,
    ids: sageAdviceAreaEffectSpellIds,
  });
  const original = rows();
  assert.deepEqual(new Set(update('--preview').pending), new Set(sageAdviceAreaEffectSpellIds));
  assert.deepEqual(rows(), original);
  assert.equal(update('--apply').changed, 5);
  assert.equal(update('--apply').changed, 0);
  for (const card of effectsAfter) assert.deepEqual(catalog.lookup(new URLSearchParams({ id: card.id })).entry, card);
  const upgraded = rows();
  assert.throws(() => update('--apply', 'phb-errata-notes'), /Unreviewed version/);
  assert.deepEqual(rows(), upgraded);
  assert.equal(update('--rollback').changed, 5);
  assert.equal(update('--rollback').changed, 0);
  assert.deepEqual(rows(), original);
  assert.match(catalog.lookup(new URLSearchParams({ id: sleet.id })).entry.text, /Исправление Книги игрока 2014/);
});

test('the bundled installer upgrades Sleet Storm from all three reviewed earlier versions', t => {
  const oldest = read('history/2026-11-28/bundled-catalog.json').entries.find(card => card.id === sleet.id);
  const corrected = effectsBefore.find(card => card.id === sleet.id);
  const latest = validateCatalog(bundledCatalog().bundle).find(card => card.id === sleet.id);
  for (const previous of [oldest, corrected, sleet]) {
    const { catalog } = installedCatalog(t, { entries: [previous], ids: [sleet.id] });
    const preview = catalog.previewBundled();
    catalog.installBundled({ version: preview.version });
    assert.deepEqual(catalog.lookup(new URLSearchParams({ id: sleet.id })).entry, latest);
  }
});
