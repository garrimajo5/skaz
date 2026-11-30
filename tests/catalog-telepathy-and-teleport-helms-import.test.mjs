import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {openStore} from '../server/store.mjs';
import {bundledCatalog} from '../server/bundled-catalog.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file + '.json', import.meta.url), 'utf8'));
const records = ['helm-of-telepathy', 'helm-of-teleportation'].map(slug => {
  const bundle = read('srd51-' + slug);
  return {slug, bundle, entry: bundle.entries[0]};
});
const [telepathy, teleportation] = records.map(({entry}) => entry);

test('the 2014 helms distinguish a conditional daily ability from a pool of charges', () => {
  for (const {slug, bundle, entry} of records) {
    const coverage = read('srd51-' + slug + '.coverage');
    assert.equal(bundle.entries.length, 1);
    assert.deepEqual(coverage.entries, [{id: entry.id, nameEn: entry.name.en, pages: [225]}]);
    assert.equal(entry.source.url, coverage.sourceUrl + '#page=225');
    assert.equal(entry.source.usage, 'cc-by-4.0');
    assert.equal(entry.ruleset, '5e-2014');
    assert.equal(entry.item.type, 'wondrous');
    assert.equal(entry.item.attunement, true);
  }
  assert.equal(telepathy.item.rarity, 'uncommon');
  assert.equal(telepathy.item.charges, undefined);
  assert.match(telepathy.text, /Пока шлем надет.*действием.*Обнаружение мыслей.*СЛ спасброска — 13/u);
  assert.match(telepathy.text, /поддерживаешь концентрацию.*бонусным действием.*существу, на котором сосредоточен.*ответить бонусным действием/u);
  assert.match(telepathy.text, /Действием.*Внушение.*сосредоточен с помощью «Обнаружения мыслей».*СЛ спасброска — 13.*до следующего рассвета/u);
  assert.deepEqual(telepathy.links, ['srd51:2014:spell:detect-thoughts', 'srd51:2014:spell:suggestion']);

  assert.equal(teleportation.item.rarity, 'rare');
  assert.equal(teleportation.item.charges.max, 3);
  assert.match(teleportation.text, /3 заряда.*надет.*действием потратить 1 заряд.*Телепортацию/u);
  assert.match(teleportation.item.charges.recharge, /На рассвете восстанавливаются 1к3 потраченных зарядов.*вручную/u);
  assert.deepEqual(teleportation.links, ['srd51:2014:spell:teleport']);
});

test('both helms install separately and v15 preserves explicitly tracked teleportation charges', () => {
  const store = openStore(':memory:');
  const restored = openStore(':memory:');
  try {
    const {bundle} = bundledCatalog();
    const ids = new Set([telepathy.id, teleportation.id]);
    store.catalog.importEntries({...bundle, entries: bundle.entries.filter(entry => !ids.has(entry.id))}, {apply: true});
    const before = store.read();
    const preview = store.catalog.previewBundled();
    assert.equal(preview.added, 2);

    const change = fields => ({mutationId: randomUUID(), expectedRevision: store.read().revision,
      characterId: before.context.characterId, ...fields});
    const inventoryRow = (target, item) => target.inventory().entries.find(entry => entry.catalogId === item.id);
    for (const {bundle: single, entry} of records) {
      assert.equal(store.catalog.importEntries(single).added, 1);
      assert.equal(store.catalog.importEntries(single, {apply: true}).added, 1);
      assert.equal(store.catalog.importEntries(single, {apply: true}).unchanged, 1);
      assert.deepEqual(store.catalog.lookup(new URLSearchParams({id: entry.id})).related.map(row => row.id).sort(), entry.links.toSorted());

      const request = change({catalogId: entry.id, quantity: 1});
      store.addInventory(request);
      assert.equal(store.addInventory(request).replayed, true);
      assert.equal(inventoryRow(store, entry).chargeCounts, undefined);
    }
    const charge = (operation, amount) => change({catalogId: teleportation.id, unit: 0, operation, amount});
    store.changeCharges(charge('set', 1));
    const spend = charge('spend', 1);
    store.changeCharges(spend);
    assert.equal(store.changeCharges(spend).replayed, true);
    assert.equal(inventoryRow(store, teleportation).quantity, 1);
    assert.deepEqual(inventoryRow(store, teleportation).chargeCounts, [0]);
    store.changeCharges(charge('recover', 2));

    assert.equal(store.catalog.installBundled({version: preview.version}).added, 0);
    assert.deepEqual(store.read().state, before.state);
    restored.importActive({mutationId: randomUUID(), expectedRevision: restored.read().revision,
      destination: 'new-campaign', file: store.exportActive(15)});
    assert.equal(inventoryRow(restored, telepathy).chargeCounts, undefined);
    assert.deepEqual(inventoryRow(restored, teleportation).chargeCounts, [2]);
  } finally {
    store.close();
    restored.close();
  }
});
