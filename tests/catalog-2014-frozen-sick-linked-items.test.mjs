import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {bundledCatalog} from '../server/bundled-catalog.mjs';
import {openStore} from '../server/store.mjs';
import {isReviewedCatalogEntry} from '../server/catalog.mjs';


const read = name => JSON.parse(readFileSync(new URL('../catalog/' + name + '.json', import.meta.url), 'utf8'));
const pack = {schemaVersion:1, entries:[
  ...read('legacy-2014-frozen-sick-linked-items').entries,
  ...read('srd51-frozen-sick-linked-weapons').entries,
]};
const [eye, dagger, arrow] = pack.entries;
const sourcePacks = ['srd51-ordinary-weapons', 'srd51-ordinary-adventuring-gear', 'srd51-weapon-plus-1', 'srd51-ammunition-plus-1'];

function installDependencies(store) {
  store.catalog.importEntries(bundledCatalog().bundle, {apply:true});
  for (const name of sourcePacks) {
    store.catalog.importEntries(read(name), {apply:true});
  }
}

function ownerView(store, key) {
  const {campaignId, characterId} = store.read().context;
  const userId = 'synthetic-frozen-sick-' + key;
  store.access.apply({action:'bootstrap-owner', userId, displayName:'Synthetic fixture', campaignId, characterId});
  return store.forUser(userId, key, {write:true});
}

test('Frozen Sick items use specific 2014 rules and keep the digital eye separate from print', () => {
  assert.equal(eye.id, 'legacy:2014:item:xgte-ersatz-eye-ddb-legacy');
  assert.match(eye.source.url, /27048-ersatz-eye$/);
  assert.deepEqual(eye.item, {type:'wondrous', rarity:'common', attunement:false});
  assert.match(eye.text, /Другие существа не могут вынуть глаз/u);
  assert.match(eye.text, /раннее печатное издание/u);
  assert.equal(dagger.id, 'srd51:2014:item:dagger-plus-1');
  assert.match(dagger.source.url, /SRD_CC_v5\.1\.pdf#page=250$/);
  assert.match(dagger.text, /\+1 к броскам атаки и урона.*1к4 колющего урона.*20\/60 футов/u);
  assert.doesNotMatch(dagger.text, /Nick|Быстрая атака/i);
  assert.equal(arrow.id, 'srd51:2014:item:arrows-plus-1');
  assert.match(arrow.source.url, /SRD_CC_v5\.1\.pdf#page=207$/);
  assert.match(arrow.text, /Если стрела попала в цель, она становится немагической/u);
  assert.match(arrow.text, /Одна единица в инвентаре — одна стрела.*их шесть/u);
  for (const weapon of [dagger, arrow]) {
    assert.equal(weapon.source.usage, 'cc-by-4.0');
    assert.match(weapon.source.attribution, /Creative Commons Attribution 4\.0/);
    assert.deepEqual(weapon.item, {type:'weapon', rarity:'uncommon', attunement:false});
  }
});

test('Frozen Sick items install with five real links and leave the synthetic game intact', () => {
  const store = openStore(':memory:');
  try {
    installDependencies(store);
    const view = ownerView(store, 'catalogue');
    const before = view.read();
    const history = view.history();
    assert.equal(store.catalog.importEntries(pack, {apply:true}).added, 3);
    assert.equal(store.catalog.importEntries(pack, {apply:true}).unchanged, 3);
    for (const entry of pack.entries) {
      assert.equal(isReviewedCatalogEntry(entry), true);
      assert.equal(isReviewedCatalogEntry({...entry, text:entry.text + ' Изменено.'}), false);
      const detail = view.catalog.lookup(new URLSearchParams({id:entry.id}));
      assert.deepEqual(detail.entry.links, entry.links);
      assert.deepEqual(detail.related.map(link => link.id), entry.links);
      for (const query of Object.values(entry.name)) {
        assert.ok(view.catalog.search(new URLSearchParams({q:query, kind:'item'})).entries.some(row => row.id === entry.id));
      }
    }
    assert.equal(new Set(pack.entries.flatMap(entry => entry.links)).size, 5);
    assert.deepEqual(view.read(), before);
    assert.deepEqual(view.history(), history);
  } finally { store.close(); }
});

test('Frozen Sick items preserve inventory counts and snapshots through both transfers', () => {
  const store = openStore(':memory:');
  try {
    installDependencies(store);
    store.catalog.importEntries(pack, {apply:true});
    const view = ownerView(store, 'inventory');
    const before = view.read();
    for (const [entry,quantity] of [[eye,1], [dagger,1], [arrow,6]]) {
      const current = view.read();
      const request = {mutationId:randomUUID(), expectedRevision:current.revision, characterId:current.context.characterId, catalogId:entry.id, quantity};
      view.addInventory(request);
      assert.equal(view.addInventory(request).replayed, true);
      assert.equal(view.inventory().entries.find(row => row.catalogId === entry.id).quantity, quantity);
    }
    assert.deepEqual(view.read().state, before.state);
    for (const version of [15,16]) {
      const restored = openStore(':memory:');
      try {
        const destination = ownerView(restored, 'transfer-' + version);
        const request = {mutationId:randomUUID(), expectedRevision:destination.read().revision, destination:'new-campaign', file:view.exportActive(version)};
        destination.importActive(request);
        assert.equal(destination.importActive(request).replayed, true);
        assert.deepEqual(destination.inventory().entries, view.inventory().entries);
      } finally { restored.close(); }
    }
  } finally { store.close(); }
});
