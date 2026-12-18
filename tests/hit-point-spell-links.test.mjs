import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { bundledCatalog } from '../server/bundled-catalog.mjs';
import { createCatalog, isKnownBundledUpgrade, validateCatalog } from '../server/catalog.mjs';
import { updateReviewedSpellClarifications } from '../scripts/update-reviewed-spell-clarifications.mjs';

const spell = slug => 'srd51:2014:spell:' + slug;
const combining = 'legacy:2014:mechanic:combining-magical-effects';
const shield = 'srd51:2014:mechanic:temporary-hit-points';
const rules = new Map([[spell('aid'), combining], [spell('false-life'), shield], [spell('heroes-feast'), combining]]);
const readCatalog = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const previous = new Map(validateCatalog(readCatalog('history/2026-12-18/hit-point-spell-links-prior.json'))
  .map(card => [card.id, card]));
const { bundle } = bundledCatalog();
const current = new Map(validateCatalog(bundle).filter(card => rules.has(card.id)).map(card => [card.id, card]));

function fixture(t) {
  const database = new DatabaseSync(':memory:');
  t.after(() => database.close());
  const catalog = createCatalog(database);
  const entries = bundle.entries.map(card => previous.get(card.id) ?? card);
  catalog.importEntries({ schemaVersion: 1, entries }, { apply: true });
  return {
    catalog,
    rows: () => database.prepare('SELECT * FROM catalog_entries ORDER BY id').all(),
    lookup: id => catalog.lookup(new URLSearchParams({ id, reviewed: '1' })),
    write: card => database.prepare('UPDATE catalog_entries SET entry_json = ? WHERE id = ?')
      .run(JSON.stringify(card), card.id),
    update: mode => updateReviewedSpellClarifications(database, mode, 'hit-point-spell-links'),
  };
}

test('the spell cards add verified rule links without changing the texts, sources or statistics', () => {
  const older = [...validateCatalog(readCatalog('history/2026-11-28/bundled-catalog.json')),
    ...validateCatalog(readCatalog('history/2026-12-10/heroes-feast-phb-errata-prior.json'))];
  for (const [id, rule] of rules) {
    const before = previous.get(id);
    const after = current.get(id);
    assert.deepEqual(after, { ...before, links: [...before.links, rule].sort() });
    assert.ok(isKnownBundledUpgrade(before, after));
    assert.ok(older.some(card => card.id === id && isKnownBundledUpgrade(card, after)), id);
  }
});

test('existing and newly installed catalogs expose the correct rules and exact rollback', t => {
  const { catalog, rows, lookup, update } = fixture(t);
  const original = rows();
  assert.deepEqual(new Set(update('--preview').pending), new Set(rules.keys()));
  assert.deepEqual(rows(), original);
  assert.equal(update('--apply').changed, rules.size);
  assert.equal(update('--apply').changed, 0);

  for (const [id, rule] of rules) {
    assert.deepEqual(lookup(id).related.map(card => card.id), current.get(id).links);
    assert.equal(lookup(rule).entry.kind, 'mechanic');
  }
  assert.equal(update('--rollback').changed, rules.size);
  assert.equal(update('--rollback').changed, 0);
  assert.deepEqual(rows(), original);

  const preview = catalog.previewBundled();
  catalog.installBundled({ version: preview.version });
  for (const [id, rule] of rules) assert.ok(lookup(id).related.some(card => card.id === rule));
});

test('a personal spell or rule with the same ID leaves every existing row intact', t => {
  const { lookup, rows, write, update } = fixture(t);
  const id = spell('false-life');
  write({ ...previous.get(id), text: 'Решение мастера о временных хитах.' });
  const withOwnSpell = rows();
  assert.throws(() => update('--apply'), /Unreviewed version.*false-life/);
  assert.deepEqual(rows(), withOwnSpell);

  write(previous.get(id));
  write({ ...lookup(combining).entry, text: 'Наше правило совмещения.' });
  const withOwnRule = rows();
  assert.throws(() => update('--apply'), /Unreviewed linked catalog card.*combining-magical-effects/);
  assert.deepEqual(rows(), withOwnRule);
});
