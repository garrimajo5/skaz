import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { reviewedSupplementalReferences } from '../server/bundled-catalog.mjs';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file + '.json', import.meta.url), 'utf8'));
const pack = read('legacy-2014-frozen-sick-morgo');
const [morgo] = validateCatalog(pack);
const [werebear] = validateCatalog(read('srd51-werebear'));
const registry = read('named-monsters-2014').entries;
const search = (store, params) => store.catalog.search(new URLSearchParams(params));

test('Morgo keeps the assigned werebear stats in the dwarf form and describes the two alternate forms', () => {
  assert.ok(isReviewedCatalogEntry(morgo));
  assert.deepEqual(morgo.links, [werebear.id]);
  assert.deepEqual(morgo.monster, werebear.monster);
  assert.equal(morgo.monster.armorClass, 10);
  assert.equal(morgo.monster.size, 'medium');
  assert.deepEqual(morgo.monster.speed, {walk: 30});
  assert.match(morgo.text, /КД обеих звериных форм — 11, ходьба — 40 футов, лазание — 30 футов/);
  assert.match(morgo.text, /В облике медведя Морго не может говорить/);
  assert.match(morgo.text, /два удара секирой.*две атаки когтями.*гибридном/);
  assert.equal(registry[morgo.id].alignment, 'neutral-good');
});

test('the protected reference finds Morgo by both names and keeps the general werebear outside the named list', t => {
  const store = openStore(':memory:');
  t.after(() => store.close());
  store.catalog.installBundled({version: store.catalog.previewBundled().version});
  const entries = reviewedSupplementalReferences().filter(card => card.id === morgo.id);
  const supplemental = {schemaVersion: 1, entries};
  assert.equal(store.catalog.importEntries(supplemental).added, 1);
  assert.equal(store.catalog.importEntries(supplemental, {apply:true}).added, 1);
  assert.equal(store.catalog.importEntries(supplemental, {apply:true}).unchanged, 1);
  const {campaignId, characterId} = store.read().context;
  const userId = 'synthetic-morgo-reader';
  store.access.apply({action:'bootstrap-owner', userId, displayName:'Synthetic reader', campaignId, characterId});
  const scoped = store.forUser(userId, 'synthetic-morgo-window');
  const before = scoped.read();
  const filters = {kind:'monster', namedNpc:'verified', alignment:'neutral-good', movement:'walk', challengeMin:'5'};
  for (const q of Object.values(morgo.name)) {
    assert.deepEqual(search(scoped, {...filters, q}).entries.map(card => card.id), [morgo.id]);
  }
  assert.equal(search(scoped, {...filters, movement:'climb'}).total, 0);
  assert.equal(search(scoped, {...filters, q:werebear.name.en}).total, 0);
  const opened = scoped.catalog.lookup(new URLSearchParams({id:morgo.id}));
  assert.deepEqual(opened.related.map(({id})=>id), [werebear.id]);
  assert.deepEqual(scoped.read(), before);
});
