import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { bundledCatalog } from '../server/bundled-catalog.mjs';
import { createCatalog, validateCatalog } from '../server/catalog.mjs';
import { updateReviewedSpellClarifications } from '../scripts/update-reviewed-spell-clarifications.mjs';
import { withoutCatalogRecords } from './catalog-import-fixture.mjs';

const findFamiliar = 'srd51:2014:spell:find-familiar';
const chain = 'srd51:2014:mechanic:pact-of-the-chain';
const forms = ['imp', 'pseudodragon', 'quasit', 'sprite'].map(name => 'srd51:2014:monster:' + name);
const priorFile = JSON.parse(readFileSync(new URL('../catalog/history/2026-12-09/chain-familiar-references-prior.json', import.meta.url), 'utf8'));
const [prior] = validateCatalog(priorFile);
const stock = validateCatalog(bundledCatalog().bundle);

function setup(t, unavailable = []) {
  const database = new DatabaseSync(':memory:');
  t.after(() => database.close());
  const catalog = createCatalog(database);
  const old = { schemaVersion: 1, entries: stock.filter(card => card.id !== chain).map(card => card.id === findFamiliar ? prior : card) };
  const omit = old.entries.filter(card => unavailable.includes(card.id));
  const baseline = omit.length ? withoutCatalogRecords(old, omit).baseline : old;
  catalog.importEntries(baseline, { apply: true });
  const rows = () => database.prepare('SELECT * FROM catalog_entries ORDER BY id').all();
  const lookup = id => catalog.lookup(new URLSearchParams({ id }));
  const update = mode => updateReviewedSpellClarifications(database, mode, 'chain-familiar-references');
  return { database, rows, lookup, update };
}

test('Find Familiar keeps its fifteen base forms and opens the four separate forms of the 2014 pact', t => {
  const { rows, lookup, update } = setup(t);
  const before = rows();
  assert.deepEqual(update('--preview').pendingReferences, [chain]);
  assert.deepEqual(rows(), before);
  const applied = update('--apply');
  assert.equal(applied.changed, 1);
  assert.equal(applied.addedReferences, 1);

  const familiar = lookup(findFamiliar);
  assert.deepEqual({ ...familiar.entry, links: familiar.entry.links.filter(link => link !== chain) }, prior);
  assert.equal(familiar.related.filter(card => card.kind === 'monster').length, 15);
  assert.equal(familiar.related.some(card => forms.includes(card.id)), false);

  const pact = lookup(chain);
  assert.equal(pact.entry.source.url, 'https://media.wizards.com/2023/downloads/dnd/SRD_CC_v5.1.pdf#page=47');
  assert.match(pact.entry.text, /На 3-м уровне колдун/);
  assert.match(pact.entry.text, /ритуалом.*обычном списке известных/);
  assert.match(pact.entry.text, /действие «Атака».*одну из своих атак.*свою реакцию/);
  assert.deepEqual(pact.related.map(card => card.id).sort(), [...forms].sort());
  const statBlocks = forms.map(id => lookup(id).entry);
  assert.ok(statBlocks.every(card => card.ruleset === '5e-2014'));
  assert.deepEqual(statBlocks.map(card => card.monster.hitPoints), [10, 7, 7, 2]);
  assert.equal(update('--apply').changed, 0);
  assert.equal(update('--apply').addedReferences, 0);
  assert.equal(update('--rollback').changed, 1);
  assert.equal(update('--rollback').changed, 0);
  assert.deepEqual(lookup(findFamiliar).entry, prior);
  assert.deepEqual(lookup(chain).entry, pact.entry);
});

test('release can install a missing reviewed form and keeps an edited form out of a partial relink', t => {
  const sprite = forms.at(-1);
  const { database, rows, lookup, update } = setup(t, [sprite]);
  assert.deepEqual(update('--preview').pendingReferences, [chain, sprite]);
  assert.equal(update('--apply').addedReferences, 2);
  assert.equal(lookup(sprite).entry.name.en, 'Sprite');
  assert.equal(update('--rollback').changed, 1);

  const write = database.prepare('UPDATE catalog_entries SET entry_json = ? WHERE id = ?');
  const personal = lookup(sprite).entry;
  personal.text += ' Личное правило мастера.';
  write.run(JSON.stringify(personal), personal.id);
  const changed = rows();
  assert.throws(() => update('--apply'), /Unreviewed linked catalog card/);
  assert.deepEqual(rows(), changed);
});
