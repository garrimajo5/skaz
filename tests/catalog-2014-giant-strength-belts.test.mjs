import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {bundledCatalog} from '../server/bundled-catalog.mjs';
import {openStore} from '../server/store.mjs';
import {withoutCatalogRecords} from './catalog-import-fixture.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file + '.json', import.meta.url), 'utf8'));
const records = [
  ['hill', 21, 'rare'], ['stone', 23, 'very-rare'], ['frost', 23, 'very-rare'],
  ['fire', 25, 'very-rare'], ['cloud', 27, 'legendary'], ['storm', 29, 'legendary']
].map(([giant, strength, rarity]) => {
  const file = 'srd51-belt-of-' + giant + '-giant-strength';
  const single = read(file);
  return {giant, strength, rarity, single, entry:single.entries[0], coverage:read(file + '.coverage')};
});

test('2014 Giant Strength belts retain six distinct IDs, exact scores and the existing higher Strength exception', () => {
  const pinned = read('srd51-wondrous-variants').groups.find(group => group.heading === 'Belt of Giant Strength');
  assert.deepEqual(pinned.pages, [211]);
  assert.deepEqual(records.map(({entry,strength,rarity})=>({id:entry.id,nameEn:entry.name.en,strength,rarity})),
    pinned.variants);
  for (const {entry,strength,rarity,coverage} of records) {
    assert.equal(entry.source.url, coverage.sourceUrl + '#page=211');
    assert.equal(entry.source.usage,'cc-by-4.0');
    assert.deepEqual(coverage.entries,[{id:entry.id,nameEn:entry.name.en,pages:[211]}]);
    assert.deepEqual(entry.item, {type:'wondrous',rarity,attunement:true});
    assert.match(entry.text, new RegExp('Пока ты носишь настроенный пояс, значение Силы становится '+strength+'\\.', 'u'));
    assert.match(entry.text, /Сила без пояса уже равна этому значению или выше, пояс на тебя не действует/u);
  }
  assert.notEqual(records[1].entry.id,records[2].entry.id);
});

test('each belt imports independently without applying Strength and transfers exactly once through v15', () => {
  const store = openStore(':memory:');
  const restore = openStore(':memory:');
  try {
    const {bundle} = bundledCatalog();
    const {baseline, dependents} = withoutCatalogRecords(bundle, records.map(({entry})=>entry));
    store.catalog.importEntries(baseline, {apply:true});
    const before = store.read();
    const preview = store.catalog.previewBundled();
    assert.equal(preview.added, records.length + dependents.length);
    for(const {single,entry,rarity} of records) {
      assert.equal(store.catalog.importEntries(single,{apply:true}).added,1);
      assert.equal(store.catalog.importEntries(single,{apply:true}).unchanged,1);
      const params = new URLSearchParams({kind:'item',q:entry.name.en,rarity,attunement:'true'});
      assert.deepEqual(store.catalog.search(params).entries.map(row=>row.id),[entry.id]);

      const add = {mutationId:randomUUID(),expectedRevision:store.read().revision,
        characterId:before.context.characterId,catalogId:entry.id,quantity:1};
      store.addInventory(add);
      assert.equal(store.addInventory(add).replayed,true);
    }
    assert.equal(store.catalog.installBundled({version:preview.version}).added,dependents.length);
    assert.deepEqual(store.read().state,before.state);
    assert.equal(store.inventory().entries.length,records.length);
    restore.importActive({mutationId:randomUUID(),expectedRevision:restore.read().revision,
      destination:'new-campaign',file:store.exportActive(15)});
    assert.deepEqual(restore.inventory().entries,store.inventory().entries);
  } finally {
    store.close();
    restore.close();
  }
});
