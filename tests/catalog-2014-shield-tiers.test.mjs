import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {bundledCatalog} from '../server/bundled-catalog.mjs';
import {openStore} from '../server/store.mjs';
import {withoutCatalogRecords} from './catalog-import-fixture.mjs';

const read = slug => JSON.parse(readFileSync(new URL('../catalog/' + slug + '.json', import.meta.url), 'utf8'));
const packs = [1,2,3].map(bonus=>read('srd51-shield-plus-'+bonus));

test('SRD 2014 shield variants preserve their separate rarity and manual bonus', () => {
  const {bundle} = bundledCatalog();
  const registry = read('srd51-armor-inventory').sections[0].entries;
  const expectedShields=registry.filter(row=>row.subtype==='shield').map(row=>row.id).sort();
  const actualShields=bundle.entries.filter(row=>row.item?.type==='armor'&&row.name.en.includes('Shield'));
  assert.deepEqual(actualShields.map(row=>row.id).sort(),expectedShields);
  assert.equal(actualShields.length,7);
  assert.equal(registry.length,21);
  const rarities=['uncommon','rare','very-rare'];
  for(const [index,{entries:[entry]}] of packs.entries()){
    const bonus=index+1;
    assert.equal(entry.name.en,'Shield, +'+bonus);
    assert.deepEqual(entry.item,{type:'armor',rarity:rarities[index],attunement:false});
    assert.match(entry.source.url,/#page=242$/u);
    assert.match(entry.text,/Держа щит/u);
    assert.ok(entry.text.includes('магический бонус +'+bonus+' к КД'));
    assert.match(entry.text,/Он прибавляется к обычному бонусу щита, когда тот применяется/u);
  }
});

test('each shield variant imports independently and keeps the existing game state', () => {
  const store = openStore(':memory:');
  try {
    const {bundle} = bundledCatalog();
    const {baseline,dependents} = withoutCatalogRecords(bundle,packs.map(pack=>pack.entries[0]));
    store.catalog.importEntries(baseline,{apply:true});
    const before = store.read();
    const history=store.history();
    const preview=store.catalog.previewBundled();
    assert.equal(preview.added,packs.length+dependents.length);
    for(const pack of packs){
      const [entry]=pack.entries;
      assert.equal(store.catalog.importEntries(pack).added,1);
      assert.equal(store.catalog.importEntries(pack,{apply:true}).added,1);
      assert.equal(store.catalog.importEntries(pack,{apply:true}).unchanged,1);
      assert.ok(store.catalog.search(new URLSearchParams({kind:'item',itemType:'armor',rarity:entry.item.rarity,attunement:'false'})).entries.some(row=>row.id===entry.id));
    }
    assert.equal(store.catalog.installBundled({version:preview.version}).added,dependents.length);
    assert.deepEqual(store.read(),before);
    assert.deepEqual(store.history(),history);
    for(const {entries:[entry]} of packs){
      const game = store.read();
      store.addInventory({mutationId:randomUUID(),expectedRevision:game.revision,characterId:game.context.characterId,catalogId:entry.id,quantity:1});
      const row = store.inventory().entries.find(item => item.catalogId===entry.id);
      assert.equal(row.quantity,1);
      assert.equal(row.chargeCounts,undefined);
    }
    assert.deepEqual(store.read().state,before.state);
  } finally {store.close();}
});
