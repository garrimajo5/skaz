import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import Facts from '../client/spell-facts.js';
import { updateReviewedSpellClarifications } from '../scripts/update-reviewed-spell-clarifications.mjs';
import { bundledCatalog } from '../server/bundled-catalog.mjs';
import { createCatalog, validateCatalog } from '../server/catalog.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file + '.json', import.meta.url), 'utf8'));
const witnesses = read('pinebrook-spell-evidence-2014').witnesses;
const [prior] = validateCatalog(read('history/2026-12-09/magic-missile-shield-link-prior'));
const { bundle } = bundledCatalog();
const shieldId = 'srd51:2014:spell:shield';

function fixture(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const catalog = createCatalog(db);
  const oldBundle = { ...bundle, entries: bundle.entries.map(card => card.id === prior.id ? prior : card) };
  catalog.importEntries(oldBundle, { apply: true });
  const update = mode => updateReviewedSpellClarifications(db, mode, 'magic-missile-shield-link');
  const lookup = id => catalog.lookup(new URLSearchParams({ id }));
  return { db, catalog, update, lookup };
}

test('the 2023 tutorial references three 2014 cards with standard dice', t => {
  const { catalog } = fixture(t);
  const summaries = [
    'дальн. атака · 1к10 огонь',
    '3×(1к4+1) силовое поле (база)',
    'лечение 1к8+мод. (база)',
  ];
  for (const [index, witness] of witnesses.entries()) {
    const { entries } = catalog.search(new URLSearchParams({
      kind: 'spell', q: witness.en, level: String(witness.level),
    }));
    assert.equal(entries.length, 1, witness.en);
    const [card] = entries;
    assert.equal(card.id, witness.id);
    assert.equal(card.ruleset, '5e-2014');
    assert.equal(Facts.summary(card, 1), summaries[index]);
  }
});

test('the safe link update connects both cards and can restore the exact prior row', t => {
  const { db, catalog, lookup, update } = fixture(t);
  assert.deepEqual(lookup(prior.id).entry, prior);
  assert.deepEqual(update('--preview').pending, [prior.id]);
  assert.deepEqual(lookup(prior.id).entry, prior);
  assert.equal(update('--apply').changed, 1);
  const linked = lookup(prior.id);
  assert.deepEqual(linked.entry, { ...prior, links: [shieldId] });
  assert.equal(Facts.summary(linked.entry, 1), Facts.summary(prior, 1));
  assert.deepEqual(linked.related.map(card => card.id), [shieldId]);
  assert.deepEqual(lookup(shieldId).related.map(card => card.id), [prior.id]);
  assert.equal(update('--apply').changed, 0);
  assert.equal(update('--rollback').changed, 1);
  assert.equal(update('--rollback').changed, 0);
  assert.deepEqual(lookup(prior.id).entry, prior);

  const baseline = validateCatalog(read('history/2026-11-28/bundled-catalog'))
    .find(card => card.id === prior.id);
  const replace = db.prepare('UPDATE catalog_entries SET entry_json = ? WHERE id = ?');
  for (const previous of [prior, baseline]) {
    replace.run(JSON.stringify(previous), prior.id);
    const preview = catalog.previewBundled();
    assert.equal(preview.updated, 1);
    catalog.installBundled({ version: preview.version });
    assert.deepEqual(lookup(prior.id).entry, linked.entry);
  }
});

test('an unrelated same-ID variant is never changed by the link update', t => {
  const { db, lookup, update } = fixture(t);
  const personal = { ...prior, text: prior.text + ' Личное условие мастера.' };
  db.prepare('UPDATE catalog_entries SET entry_json = ? WHERE id = ?').run(JSON.stringify(personal), personal.id);
  assert.throws(() => update('--apply'), /Unreviewed version/);
  assert.deepEqual(lookup(prior.id).entry, personal);
});
