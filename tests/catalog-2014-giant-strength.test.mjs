import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {bundledCatalog} from '../server/bundled-catalog.mjs';
import {openStore} from '../server/store.mjs';
import {withoutCatalogRecords} from './catalog-import-fixture.mjs';

const read = slug => JSON.parse(readFileSync(new URL('../catalog/' + slug + '.json', import.meta.url), 'utf8'));
const slugs=["potion-of-hill-giant-strength","potion-of-frost-giant-strength","potion-of-stone-giant-strength","potion-of-fire-giant-strength","potion-of-cloud-giant-strength","potion-of-storm-giant-strength"];
const packs=slugs.map(slug=>read('srd51-'+slug));

test('SRD giant strength potions retain six distinct IDs and compare the current value',()=>{
  const values=[21,23,23,25,27,29];
  const rarities=['uncommon','rare','rare','rare','very-rare','legendary'];
  const ids=packs.map(pack=>pack.entries[0].id);
  assert.equal(new Set(ids).size,6);
  for(const [index,pack] of packs.entries()){
    const entry=pack.entries[0];
    assert.deepEqual(entry.item,{type:'potion',rarity:rarities[index],attunement:false});
    assert.ok(entry.text.includes('Силы становится '+values[index]+' на 1 час'));
    assert.ok(entry.text.includes('Сила уже '+values[index]+' или выше'));
    assert.match(entry.source.url,/#page=234$/u);
  }
  assert.equal(packs[1].entries[0].text,packs[2].entries[0].text);
});

test('each 2014 giant strength potion imports once and survives the v15 inventory transfer',()=>{
  const store=openStore(':memory:');
  const restored=openStore(':memory:');
  try{
    const {bundle}=bundledCatalog();
    const entries=packs.map(pack=>pack.entries[0]);
    const {baseline,dependents}=withoutCatalogRecords(bundle,entries);
    store.catalog.importEntries(baseline,{apply:true});
    const before=store.read(),history=store.history();
    const preview=store.catalog.previewBundled();
    assert.equal(preview.added,packs.length+dependents.length);
    for(const [index,pack] of packs.entries()){
      const [entry]=pack.entries;
      assert.deepEqual(read('srd51-'+slugs[index]+'.coverage').entries[0].pages,[234]);
      assert.equal(entry.source.usage,'cc-by-4.0');
      assert.equal(store.catalog.importEntries(pack).added,1);
      assert.equal(store.catalog.importEntries(pack,{apply:true}).added,1);
      assert.equal(store.catalog.importEntries(pack,{apply:true}).unchanged,1);
    }
    assert.equal(store.catalog.installBundled({version:preview.version}).added,dependents.length);
    assert.deepEqual(store.read(),before);
    assert.deepEqual(store.history(),history);
    for(const entry of entries){
      const game=store.read();
      const request={mutationId:randomUUID(),expectedRevision:game.revision,characterId:game.context.characterId,catalogId:entry.id,quantity:1};
      store.addInventory(request);
      assert.equal(store.addInventory(request).replayed,true);
    }
    assert.deepEqual(store.read().state,before.state);
    restored.importActive({mutationId:randomUUID(),expectedRevision:restored.read().revision,destination:'new-campaign',file:store.exportActive(15)});
    assert.deepEqual(restored.inventory().entries,store.inventory().entries);
  }finally{store.close();restored.close();}
});
