import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { openStore } from '../server/store.mjs';
import { isReviewedCatalogEntry, validateCatalog } from '../server/catalog.mjs';

const pack = JSON.parse(readFileSync(new URL('../catalog/srd51-extradimensional-container-gate.json', import.meta.url), 'utf8'));
const [rule] = validateCatalog(pack);
const bagId = 'srd51:2014:item:bag-of-holding';
const haversackId = 'srd51:2014:item:handy-haversack';
const holeId = 'srd51:2014:item:portable-hole';
const ids = [bagId, haversackId, holeId];
const lookup = (catalog, id) => catalog.lookup(new URLSearchParams({id}));
const search = (catalog, kind, q) => catalog.search(new URLSearchParams({kind, q}));

function fixture(t) {
  const store = openStore(':memory:');
  t.after(() => store.close());
  store.catalog.installBundled({version:store.catalog.previewBundled().version});
  return store;
}

test('the common gate rule keeps the three specific sources and exact limits', () => {
  assert.ok(isReviewedCatalogEntry(rule));
  assert.equal(rule.source.url, 'https://media.wizards.com/2023/downloads/dnd/SRD_CC_v5.1.pdf#page=210');
  assert.match(rule.source.version, /210, 224–225 и 233/);
  assert.equal(rule.mechanic.category, 'equipment');
  assert.deepEqual(rule.links, ids);
  assert.match(rule.text, /оба предмета сразу уничтожаются/);
  assert.match(rule.text, /В месте вложения открываются врата/);
  assert.match(rule.text, /в пределах 10 футов от врат затягивает в случайное место/);
  assert.match(rule.text, /односторонние.*закрываются и больше не открываются/s);
  assert.match(rule.text, /10 футах от врат затягивает, существо в 11 футах находится вне их действия/);
});

test('three official item cards gain navigable hints while stored cards and game state are preserved', t => {
  const store = fixture(t);
  const old = ids.map(id => lookup(store.catalog, id));
  const workspace = store.read();
  assert.ok(old.every(card => !card.related.some(link => link.id === rule.id)));
  for (const {entry} of old) assert.equal(search(store.catalog, 'item', entry.name.en).relatedHints, undefined);

  assert.equal(store.catalog.importEntries(pack).added, 1);
  assert.equal(store.catalog.importEntries(pack, {apply:true}).added, 1);
  assert.equal(store.catalog.importEntries(pack, {apply:true}).unchanged, 1);
  assert.deepEqual(store.read(), workspace);

  assert.deepEqual(lookup(store.catalog, rule.id).related.map(({id}) => id), ids);
  for (const query of Object.values(rule.name)) {
    assert.deepEqual(search(store.catalog, 'mechanic', query).entries, [rule]);
  }
  for (const before of old) {
    const after = lookup(store.catalog, before.entry.id);
    assert.deepEqual(after.entry, before.entry);
    assert.deepEqual(after.related, [...before.related, {id:rule.id, kind:rule.kind, name:rule.name}]);
    for (const query of Object.values(before.entry.name)) {
      assert.ok(search(store.catalog, 'item', query).relatedHints.includes(before.entry.id));
    }
  }
});

test('ordinary protected transfer carries the three saved items without the derived reference', t => {
  const store = fixture(t);
  store.catalog.importEntries(pack, {apply:true});
  const {campaignId, characterId} = store.read().context;
  const userId = 'hoard-storage-fixture';
  store.access.apply({action:'bootstrap-owner', userId, displayName:'Fixture owner', campaignId, characterId});
  const owner = store.forUser(userId, 'hoard-storage-view', {write:true});
  for (const catalogId of ids) {
    owner.addInventory({mutationId:randomUUID(), expectedRevision:owner.read().revision, characterId, catalogId, quantity:2});
  }
  const snapshots = owner.inventory().entries;
  assert.equal(snapshots.length, 3);

  for (const version of [15, 16]) {
    const file = owner.exportActive(version);
    assert.ok(ids.every(id => file.catalog.entries.some(entry => entry.id === id)));
    assert.ok(!file.catalog.entries.some(entry => entry.id === rule.id));
    const request = {mutationId:randomUUID(), expectedRevision:owner.read().revision, destination:'new-campaign', file};
    owner.importActive(request);
    assert.equal(owner.importActive(request).replayed, true);
    assert.deepEqual(owner.inventory().entries, snapshots);
  }
});

test('an edited same-ID reference does not create official hints', t => {
  const store = fixture(t);
  const edited = structuredClone(pack);
  edited.entries[0].text += '\nЛичное правило о вратах.';
  store.catalog.importEntries(edited, {apply:true});
  assert.equal(isReviewedCatalogEntry(lookup(store.catalog, rule.id).entry), false);
  assert.ok(ids.every(id => !lookup(store.catalog, id).related.some(link => link.id === rule.id)));
  for (const id of ids) {
    const {entry} = lookup(store.catalog, id);
    assert.equal(search(store.catalog, 'item', entry.name.en).relatedHints, undefined);
  }
});
