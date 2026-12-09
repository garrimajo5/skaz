import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { updateReviewedSpellClarifications } from '../scripts/update-reviewed-spell-clarifications.mjs';
import { bundledCatalog } from '../server/bundled-catalog.mjs';
import { createCatalog, validateCatalog } from '../server/catalog.mjs';
import { spellMaterialReferences } from '../server/spell-material-references.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file + '.json', import.meta.url), 'utf8'));
const id = slug => 'srd51:2014:spell:' + slug;
const [suggestion, calm, dominate] = ['suggestion', 'calm-emotions', 'dominate-person'].map(id);
const charmed = 'srd51:2014:mechanic:charmed';
const earlier = new Map(validateCatalog(read('history/2026-12-09/suggestion-charmed-prior')).map(entry => [entry.id, entry]));
const { bundle } = bundledCatalog();

function fixture(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const catalog = createCatalog(db);
  catalog.importEntries({ ...bundle, entries: bundle.entries.map(card => earlier.get(card.id) ?? card) }, { apply: true });
  const lookup = id => catalog.lookup(new URLSearchParams({ id }));
  const rows = () => db.prepare('SELECT * FROM catalog_entries ORDER BY id').all();
  const update = mode => updateReviewedSpellClarifications(db, mode, 'suggestion-and-charmed');
  return { db, catalog, lookup, rows, update };
}

test('2014 suggestion distinguishes immunity from the charmed condition and suppression', t => {
  const { lookup, rows, update } = fixture(t);
  const old = rows();
  const oldMaterial = spellMaterialReferences([lookup(suggestion).entry])[0];
  assert.deepEqual(new Set(update('--preview').pending), new Set([suggestion, calm]));
  assert.deepEqual(rows(), old);
  assert.equal(update('--apply').changed, 2);
  assert.equal(update('--apply').changed, 0);

  const suggested = lookup(suggestion);
  const pacified = lookup(calm);
  assert.match(suggested.entry.text, /Невосприимчивость к очарованию защищает/);
  assert.match(suggested.entry.text, /не получает состояние «Очарованный»/);
  assert.match(suggested.entry.text, /Вначале произнеси словесный компонент.*Само внушение произнеси отдельно следом/);
  assert.match(pacified.entry.text, /«Умиротворение» может подавить эффект при провале спасброска Харизмы/);
  assert.match(pacified.entry.text, /поэтому это подавление на него не действует/);
  assert.match(pacified.entry.text, /только если его длительность ещё не истекла/);
  assert.match(lookup(dominate).entry.text, /При провале он очарован/);
  assert.deepEqual(new Set(suggested.related.map(entry => entry.id)), new Set([charmed, dominate, calm]));
  assert.deepEqual(new Set(pacified.related.map(entry => entry.id)), new Set(pacified.entry.links));
  for (const { entry } of [suggested,pacified]) {
    const { text, links, ...other } = entry;
    const { text: oldText, links: oldLinks, ...otherOld } = earlier.get(entry.id);
    assert.deepEqual(other, otherOld);
    assert.ok(text.startsWith(oldText + '\n'));
    assert.ok(oldLinks.every(link => links.includes(link)), 'all previously available links remain');
  }
  const material = spellMaterialReferences([suggested.entry])[0];
  assert.match(material.materials.description, /язык змеи/i);
  assert.deepEqual({ ...material, entrySha256: oldMaterial.entrySha256 }, oldMaterial);
  assert.equal(update('--rollback').changed, 2);
  assert.equal(update('--rollback').changed, 0);
  assert.deepEqual(rows(), old);
});

test('both prior spell versions upgrade normally without changing other bundled entries', t => {
  const { db, catalog, lookup } = fixture(t);
  const oldBundle = validateCatalog(read('history/2026-11-28/bundled-catalog'));
  const replace = db.prepare('UPDATE catalog_entries SET entry_json = ? WHERE id = ?');
  for (const old of [earlier, new Map(oldBundle.map(entry => [entry.id, entry]))]) {
    for (const id of [suggestion,calm]) replace.run(JSON.stringify(old.get(id)), id);
    const preview = catalog.previewBundled();
    assert.equal(preview.updated, 2);
    catalog.installBundled({ version: preview.version });
    assert.match(lookup(suggestion).entry.text, /не получает состояние «Очарованный»/);
    assert.match(lookup(calm).entry.text, /поэтому это подавление на него не действует/);
  }
});

test('a personal spell or absent reviewed target prevents any partial update', async t => {
  await t.test('personal same-ID text', t => {
    const { db, rows, update } = fixture(t);
    const personal = { ...earlier.get(suggestion), text: 'Условие мастера о внушении.' };
    db.prepare('UPDATE catalog_entries SET entry_json = ? WHERE id = ?')
      .run(JSON.stringify(personal), personal.id);
    const before = rows();
    assert.throws(() => update('--apply'), /Unreviewed version.*suggestion/);
    assert.deepEqual(rows(), before);
  });
  await t.test('missing linked spell', t => {
    const { db, rows, update } = fixture(t);
    db.prepare('DELETE FROM catalog_entries WHERE id = ?').run(dominate);
    const before = rows();
    assert.throws(() => update('--apply'), /Missing linked catalog card.*dominate-person/);
    assert.deepEqual(rows(), before);
  });
});
