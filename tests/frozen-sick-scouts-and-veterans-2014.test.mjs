import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { reviewedSupplementalReferences } from '../server/bundled-catalog.mjs';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';
import { openStore } from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('legacy-2014-frozen-sick-scouts-and-veterans.json');
const names = read('named-monsters-2014.json').entries;
const chapter = 'https://www.dndbeyond.com/sources/dnd/wa/frozen-sick';
const prefix = 'legacy:2014:monster:wildemount-';
const expected = new Map([
  [prefix + 'elro-aldataur', ['veteran', 'Mystery in Palebank Village']],
  [prefix + 'mila-teno', ['scout', 'Urgon’s Cabin']],
  [prefix + 'orvo-mustave', ['scout', 'Orvo Mustave']],
  [prefix + 'arl-bortock', ['veteran', 'Jolly Dwarf']],
]);
const filters = {kind: 'monster', namedNpc: 'verified'};
const search = (store, params) => store.catalog.search(new URLSearchParams(params));
const lookup = (store, id) => store.catalog.lookup(new URLSearchParams({id}));

test('Frozen Sick names carry only the explicitly assigned Scout or Veteran stat block', () => {
  const bases = new Map(validateCatalog(read('srd51-common-npcs.json')).map(card => [card.id, card]));
  const cards = validateCatalog(pack);
  assert.deepEqual(cards.map(card => card.id).sort(), [...expected.keys()].sort());

  for (const card of cards) {
    const [role, scene] = expected.get(card.id);
    const baseId = 'srd51:2014:monster:' + role;
    const base = bases.get(baseId);
    assert.deepEqual(card.links, [baseId]);
    assert.deepEqual(card.monster, base.monster);
    assert.equal(card.source.url, chapter);
    assert.equal(names[card.id].sourceUrl, chapter);
    assert.equal(card.source.usage, 'original-summary');
    assert.ok(card.source.version.includes(scene));
    assert.ok(card.text.includes(base.name.ru));
    assert.ok(isReviewedCatalogEntry(card));
    assert.equal(base.source.usage, 'cc-by-4.0');
    assert.ok(base.source.attribution);
  }
  for (const id of ['srd51:2014:monster:scout', 'srd51:2014:monster:veteran']) {
    assert.equal(names[id], undefined);
  }
});

test('the protected reference finds all four names in both languages and opens their generic stat blocks', t => {
  const store = openStore(':memory:');
  t.after(() => store.close());
  store.catalog.installBundled({version: store.catalog.previewBundled().version});
  const entries = reviewedSupplementalReferences().filter(card => expected.has(card.id));
  const source = entries[0].source.title;
  const supplemental = {schemaVersion: 1, entries};
  const before = store.read();
  assert.equal(store.catalog.importEntries(supplemental).added, 4);
  assert.equal(store.catalog.importEntries(supplemental, {apply: true}).added, 4);
  assert.equal(store.catalog.importEntries(supplemental, {apply: true}).unchanged, 4);
  assert.deepEqual(store.read(), before);

  const {campaignId, characterId} = before.context;
  const userId = 'synthetic-frozen-sick-scouts';
  store.access.apply({action: 'bootstrap-owner', userId, displayName: 'Synthetic reader', campaignId, characterId});
  const scoped = store.forUser(userId, 'synthetic-frozen-sick-scouts-session');
  const beforeReading = scoped.read();

  for (const card of validateCatalog(pack)) {
    for (const q of Object.values(card.name)) {
      assert.deepEqual(search(scoped, {...filters, q}).entries.map(row => row.id), [card.id]);
    }
    const result = lookup(scoped, card.id);
    assert.equal(result.entry.id, card.id);
    assert.deepEqual(result.related.map(({id}) => id), card.links);
    assert.deepEqual(lookup(scoped, card.links[0]).entry.monster, card.monster);
  }
  const low = search(scoped, {...filters, source, challengeMax: '1/2'});
  const high = search(scoped, {...filters, source, challengeMin: '3'});
  assert.deepEqual(low.entries.map(row => row.name.en).sort(), ['Mila Teno', 'Orvo Mustave']);
  assert.deepEqual(high.entries.map(row => row.name.en).sort(), ['Arl Bortock', 'Elro Aldataur']);
  assert.deepEqual(scoped.read(), beforeReading);
});
