import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {bundledCatalog} from '../server/bundled-catalog.mjs';
import {openStore} from '../server/store.mjs';
import {withoutCatalogRecords} from './catalog-import-fixture.mjs';

const read = slug => JSON.parse(readFileSync(new URL('../catalog/' + slug + '.json', import.meta.url), 'utf8'));
const slugs=['ammunition-plus-1','ammunition-plus-2','ammunition-plus-3','arrow-of-slaying'];
const packs=slugs.map(slug=>read('srd51-'+slug));

test('2014 ammunition bonuses and the slaying arrow retain separate magic-loss triggers',()=>{
  const [one,two,three,arrow]=packs.map(pack=>pack.entries[0]);
  for(const [index,entry] of [one,two,three].entries()){
    assert.equal(entry.name.en,'Ammunition, +'+(index+1));
    assert.deepEqual(entry.item,{type:'weapon',rarity:['uncommon','rare','very-rare'][index],attunement:false});
    assert.ok(entry.text.includes('+'+(index+1)+' к броскам атаки и урона'));
    assert.match(entry.text,/После попадания в цель боеприпас становится немагическим/u);
    assert.match(entry.source.url,/#page=207$/u);
  }
  assert.match(arrow.text,/подходящей группы получает урон от стрелы.*Телосложения СЛ 17.*6к10 колющего урона.*при успехе половину/u);
  assert.match(arrow.text,/немагической после нанесения дополнительного урона/u);
  assert.match(arrow.source.url,/#page=209$/u);
  assert.deepEqual(arrow.item,{type:'weapon',rarity:'very-rare',attunement:false});
});

test('each 2014 ammunition entry imports once and survives the v15 inventory transfer',()=>{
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
      assert.deepEqual(read('srd51-'+slugs[index]+'.coverage').entries[0].pages,[index===3?209:207]);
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
