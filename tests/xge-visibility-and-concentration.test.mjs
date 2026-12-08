import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { bundledCatalog } from '../server/bundled-catalog.mjs';
import { createCatalog, validateCatalog } from '../server/catalog.mjs';
import { updateReviewedSpellClarifications } from '../scripts/update-reviewed-spell-clarifications.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file + '.json', import.meta.url), 'utf8'));
const previous = validateCatalog(read('history/2026-12-09/xge-visibility-and-concentration-prior'));
const ids = previous.map(card => card.id);
const stock = bundledCatalog().bundle.entries;
const cards = ['second-circle', 'fourth-circle', 'fifth-circle']
  .flatMap(part => read('legacy-2014-' + part + '-summaries').entries)
  .filter(card => ids.includes(card.id));
const current = validateCatalog({ schemaVersion: 1, entries: cards });

test('linked Xanathar spells retain their original effects and open the applicable 2014 rules', () => {
  const conditions = [
    ['mind-spike', ['concentration', 'invisible'], /пока действует заклинание и вы на одном плане/],
    ['sickening-radiance', ['exhaustion', 'invisible'], /степени истощения от заклинания исчезают/],
    ['synaptic-static', ['concentration'], /спасбросков Телосложения для сохранения концентрации/],
  ];
  for (const [slug, related, clause] of conditions) {
    const id = 'legacy:2014:spell:' + slug;
    const card = current.find(entry => entry.id === id);
    const original = previous.find(entry => entry.id === id);
    assert.deepEqual({ ...card, links: [] }, original);
    assert.match(card.text, clause);
    assert.deepEqual(card.links, related.map(rule => 'srd51:2014:mechanic:' + rule));
    for (const link of card.links) {
      const rule = stock.find(entry => entry.id === link);
      assert.equal(rule.ruleset, '5e-2014');
      assert.ok(rule.text.length > 50);
    }
  }
});

test('Xanathar rule links update atomically, roll back and require the checked local dependencies', t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const catalog = createCatalog(db);
  const rows = () => db.prepare('SELECT * FROM catalog_entries ORDER BY id').all();
  const update = mode => updateReviewedSpellClarifications(db, mode, 'xge-visibility-and-concentration');
  catalog.importEntries({ schemaVersion: 1, entries: previous }, { apply: true });
  const sparse = rows();
  assert.throws(() => update('--apply'), /Missing linked catalog card/);
  assert.deepEqual(rows(), sparse);
  catalog.importEntries({ schemaVersion: 1, entries: stock }, { apply: true });
  const before = rows();
  assert.deepEqual(update('--preview').pending, ids);
  assert.deepEqual(rows(), before);
  assert.equal(update('--apply').changed, ids.length);
  assert.equal(update('--apply').changed, 0);
  for (const card of current) {
    const { entry, related } = catalog.lookup(new URLSearchParams({ id: card.id }));
    assert.deepEqual(entry, card);
    assert.deepEqual(related.map(rule => rule.id), card.links);
  }
  assert.equal(update('--rollback').changed, ids.length);
  assert.equal(update('--rollback').changed, 0);
  assert.deepEqual(rows(), before);
  const [sample] = previous;
  db.prepare('UPDATE catalog_entries SET entry_json = ? WHERE id = ?')
    .run(JSON.stringify({ ...sample, text: sample.text + ' Ручная договорённость.' }), sample.id);
  const edited = rows();
  assert.throws(() => update('--apply'), /Unreviewed version/);
  assert.deepEqual(rows(), edited);
});
