import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { openStore } from '../server/store.mjs';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file, import.meta.url), 'utf8'));
const pack = read('legacy-2014-frozen-sick-frigid-woe.json');
const [rule] = validateCatalog(pack);
const diseases = 'srd51:2014:mechanic:fantasy-diseases';
const savingThrows = 'srd51:2014:mechanic:saving-throws';
const restoration = 'srd51:2014:spell:lesser-restoration';
const load = (catalog, id) => catalog.lookup(new URLSearchParams({id}));
const find = (catalog, q) => catalog.search(new URLSearchParams({kind:'mechanic', q}));

function fixture(t) {
  const store = openStore(':memory:');
  t.after(() => store.close());
  store.catalog.installBundled({version:store.catalog.previewBundled().version});
  const references = ['srd51-ability-rolls.json', 'srd51-passive-and-group-checks.json',
    'srd51-movement-rules.json', 'srd51-fantasy-afflictions.json'];
  const entries = references.flatMap(file => read(file).entries);
  store.catalog.importEntries({schemaVersion:1, entries}, {apply:true, withBundledLinks:true});
  return store;
}

test('Frozen Sick keeps its adventure scope, save, timing, outcome and specific cure', () => {
  assert.ok(isReviewedCatalogEntry(rule));
  assert.equal(rule.kind, 'mechanic');
  assert.equal(rule.mechanic.category, 'exploration');
  assert.equal(rule.item, undefined);
  assert.equal(rule.source.usage, 'original-summary');
  assert.equal(rule.source.url, 'https://www.dndbeyond.com/sources/dnd/wa/frozen-sick#FrigidWoe');
  assert.deepEqual(rule.links, [diseases, savingThrows, restoration]);
  assert.match(rule.text, /вдыхание синих спор.*при контакте с ними.*Телосложения СЛ 11.*при провале заражается/iu);
  assert.match(rule.mechanic.effects[1], /спасброска Телосложения СЛ 11/);
  assert.match(rule.text, /через 1к4 суток.*скорость снижена на 5 футов/);
  assert.match(rule.text, /после появления симптомов каждые 10 суток.*СЛ 11.*провале скорость снижается ещё на 5 футов/iu);
  assert.match(rule.text, /из-за этой болезни скорость упала до 0.*погибает.*ледяную статую/);
  assert.match(rule.text, /«Малое восстановление», не снимают.*действием выпить специальное противоядие.*сразу/s);
});

test('the official adventure rule can be found from Diseases without changing its saved entry', t => {
  const store = fixture(t);
  const old = load(store.catalog, diseases);
  const before = store.read();
  assert.ok(!old.related.some(link => link.id === rule.id));
  assert.equal(find(store.catalog, old.entry.name.ru).relatedHints, undefined);

  assert.equal(store.catalog.importEntries(pack).added, 1);
  assert.equal(store.catalog.importEntries(pack, {apply:true}).added, 1);
  assert.equal(store.catalog.importEntries(pack, {apply:true}).unchanged, 1);
  assert.deepEqual(store.read(), before);

  const actual = load(store.catalog, diseases);
  assert.deepEqual(actual.entry, old.entry);
  assert.deepEqual(actual.related, [...old.related, {id:rule.id, kind:rule.kind, name:rule.name}]);
  assert.deepEqual(find(store.catalog, old.entry.name.ru).relatedHints, [diseases]);
  for (const q of Object.values(rule.name)) assert.deepEqual(find(store.catalog, q).entries, [rule]);
  assert.deepEqual(load(store.catalog, rule.id).related.map(({id}) => id), rule.links);
  assert.ok(!load(store.catalog, restoration).related.some(link => link.id === rule.id));
});

test('ordinary protected transfer preserves inventory and keeps the optional reference out of the save', t => {
  const store = fixture(t);
  store.catalog.importEntries(pack, {apply:true});
  const {campaignId, characterId} = store.read().context;
  const userId = 'frozen-sick-transfer-fixture';
  store.access.apply({action:'bootstrap-owner', userId, displayName:'Fixture owner', campaignId, characterId});
  const owner = store.forUser(userId, 'frozen-sick-transfer-view', {write:true});
  assert.equal(load(owner.catalog, rule.id).entry.id, rule.id);
  owner.addInventory({mutationId:randomUUID(), expectedRevision:owner.read().revision, characterId,
    catalogId:'srd51:2014:item:potion-of-healing', quantity:2});
  const inventory = owner.inventory().entries;
  const state = owner.read().state;
  for (const version of [15, 16]) {
    const file = owner.exportActive(version);
    assert.ok(!file.catalog.entries.some(entry => entry.id === rule.id));
    const request = {mutationId:randomUUID(), expectedRevision:owner.read().revision, destination:'new-campaign', file};
    owner.importActive(request);
    assert.equal(owner.importActive(request).replayed, true);
    assert.deepEqual(owner.inventory().entries, inventory);
    assert.deepEqual(owner.read().state.hp, state.hp);
  }
});

test('a same-ID personal draft cannot attach itself as an official follow-up', t => {
  const store = fixture(t);
  const edited = structuredClone(pack);
  edited.entries[0].text += '\nЛичное правило кампании.';
  const old = load(store.catalog, diseases);
  store.catalog.importEntries(edited, {apply:true});
  assert.equal(isReviewedCatalogEntry(load(store.catalog, rule.id).entry), false);
  assert.deepEqual(load(store.catalog, diseases), old);
  assert.equal(find(store.catalog, old.entry.name.ru).relatedHints, undefined);
});
