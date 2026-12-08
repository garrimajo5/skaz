import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { bundledCatalog } from '../server/bundled-catalog.mjs';
import { createCatalog, isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { spellMaterialReferences } from '../server/spell-material-references.mjs';
import { spellIds, updateReviewedSpellClarifications } from '../scripts/update-reviewed-spell-clarifications.mjs';

const oldBundle = JSON.parse(readFileSync(new URL('../catalog/history/2026-11-28/bundled-catalog.json', import.meta.url), 'utf8'));
const allowlisted = entry => spellIds.includes(entry.id);
const bundledSpells = validateCatalog(bundledCatalog().bundle).filter(allowlisted);
const prerequisites = ['srd51:2014:mechanic:concentration', 'srd51:2014:mechanic:incapacitated'];
const priorEntries = validateCatalog(oldBundle).filter(entry => allowlisted(entry) || prerequisites.includes(entry.id));

function fixture(t, changes = entries => entries) {
  const database = new DatabaseSync(':memory:');
  t.after(() => database.close());
  const catalog = createCatalog(database);
  catalog.importEntries({ schemaVersion: 1, entries: changes(structuredClone(priorEntries)) }, { apply: true });
  const rows = () => database.prepare('SELECT * FROM catalog_entries ORDER BY id').all();
  return { database, catalog, rows };
}

test('the 2014 cards explain aura visibility and sensing through the scrying sensor', () => {
  const [detect, scrying] = spellIds.map(id => bundledSpells.find(entry => entry.id === id));
  assert.match(detect.text, /слабую ауру видимых в этой области существ и предметов, на которых есть магия/);
  assert.match(detect.text, /Присутствие магии можно почувствовать через большинство преград/);
  assert.match(scrying.text, /Через сенсор видишь и слышишь происходящее/);
  assert.match(scrying.text, /в пределах 10 футов от цели/);
  assert.match(scrying.text, /Сенсор появляется там и остаётся неподвижным/);
  const [material] = spellMaterialReferences([scrying]);
  assert.equal(material.catalogId, scrying.id);
  assert.match(material.materials.price.text, /1000 зм/);
  for (const card of bundledSpells) {
    const old = priorEntries.find(entry => entry.id === card.id);
    assert.deepEqual(card.spell, old.spell);
    assert.deepEqual(card.links, old.links);
    assert.equal(card.source.url, old.source.url);
    assert.notEqual(card.source.version, old.source.version);
    assert.ok(isReviewedCatalogEntry(old));
    assert.ok(isReviewedCatalogEntry(card));
  }
});

test('release update and rollback affect only the reviewed pair, including on retry', t => {
  const { database, catalog, rows } = fixture(t);
  const old = rows();
  assert.deepEqual(updateReviewedSpellClarifications(database, '--preview'), { mode: '--preview', pending: spellIds, changed: 0 });
  assert.deepEqual(rows(), old);
  assert.equal(updateReviewedSpellClarifications(database, '--apply').changed, 2);
  assert.equal(updateReviewedSpellClarifications(database, '--apply').changed, 0);
  assert.deepEqual(rows().filter(row => !allowlisted(row)), old.filter(row => !allowlisted(row)));
  assert.equal(rows().length, old.length);
  for (const card of bundledSpells) {
    assert.deepEqual(catalog.lookup(new URLSearchParams({ id: card.id })).entry, card);
  }
  assert.equal(updateReviewedSpellClarifications(database, '--rollback').changed, 2);
  assert.deepEqual(rows(), old);
  assert.equal(updateReviewedSpellClarifications(database, '--rollback').changed, 0);
});

test('an absent or edited card stops the complete update before any write', t => {
  for (const changes of [
    entries => entries.filter(entry => entry.id !== spellIds[1]),
    entries => entries.map(entry => entry.id === spellIds[1] ? { ...entry, text: 'Ручное описание.' } : entry),
  ]) {
    const { database, rows } = fixture(t, changes);
    const old = rows();
    assert.throws(() => updateReviewedSpellClarifications(database, '--apply'), /Missing installed spell|Unreviewed version/);
    assert.deepEqual(rows(), old);
  }
});
