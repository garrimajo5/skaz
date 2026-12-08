import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { bundledCatalog } from '../server/bundled-catalog.mjs';
import { createCatalog, isKnownBundledUpgrade, validateCatalog } from '../server/catalog.mjs';
import { spellMaterialReferences } from '../server/spell-material-references.mjs';
import { updateReviewedSpellClarifications } from '../scripts/update-reviewed-spell-clarifications.mjs';

const read = file => JSON.parse(readFileSync(new URL(file, import.meta.url), 'utf8'));
const id = 'srd51:2014:spell:wall-of-force';
const batch = 'wall-of-force-escape-limits';
const earliest = validateCatalog(read('./fixtures/rule-clauses-before-2026-11-15.json')).find(card => card.id === id);
const previous = validateCatalog(read('../catalog/history/2026-11-28/bundled-catalog.json')).find(card => card.id === id);
const { bundle, upgrades } = bundledCatalog();
const current = validateCatalog(bundle).find(card => card.id === id);

function installedCatalog(t, card) {
  const database = new DatabaseSync(':memory:');
  t.after(() => database.close());
  const catalog = createCatalog(database);
  const entries = bundle.entries.map(entry => entry.id === id ? card : entry);
  catalog.importEntries({ schemaVersion: 1, entries }, { apply: true });
  const update = mode => updateReviewedSpellClarifications(database, mode, batch);
  const lookup = () => catalog.lookup(new URLSearchParams({ id })).entry;
  const rows = () => database.prepare('SELECT * FROM catalog_entries ORDER BY id').all();
  return { catalog, update, lookup, rows };
}

test('the 2014 wall separates displacement on creation from blocked travel and preserves material identity', () => {
  assert.match(current.text, /выбери, на какую сторону его вытолкнуть/);
  assert.match(current.text, /переход на Эфирный план через «Мерцание» не позволяет пройти/);
  assert.match(current.text, /«Рассеивание магии» её не убирает.*«Распада», заклинание разрушает её сразу/);
  assert.deepEqual(current.spell, previous.spell);
  assert.equal(current.source.url, previous.source.url);
  assert.match(spellMaterialReferences([current])[0].materials.description, /прозрачного драгоценного камня/i);
  assert.ok(isKnownBundledUpgrade(earliest, current, upgrades));
  assert.ok(isKnownBundledUpgrade(previous, current, upgrades));
});

test('release rollback restores the installed update and full bundled install still upgrades the earlier card', t => {
  const deployed = installedCatalog(t, previous);
  const start = deployed.rows();
  assert.deepEqual(deployed.update('--preview').pending, [id]);
  assert.deepEqual(deployed.rows(), start);
  assert.equal(deployed.update('--apply').changed, 1);
  assert.equal(deployed.update('--apply').changed, 0);
  assert.deepEqual(deployed.lookup(), current);
  assert.equal(deployed.update('--rollback').changed, 1);
  assert.equal(deployed.update('--rollback').changed, 0);
  assert.deepEqual(deployed.rows(), start);
  assert.deepEqual(deployed.lookup(), previous);

  const old = installedCatalog(t, earliest);
  assert.throws(() => old.update('--apply'), /Unreviewed version/);
  const preview = old.catalog.previewBundled();
  assert.equal(old.catalog.installBundled({ version: preview.version }).updated, 1);
  assert.deepEqual(old.lookup(), current);

  const personal = installedCatalog(t, { ...previous, text: previous.text + ' Личное условие мастера.' });
  const ownRows = personal.rows();
  assert.throws(() => personal.update('--apply'), /Unreviewed version/);
  assert.deepEqual(personal.rows(), ownRows);
});
