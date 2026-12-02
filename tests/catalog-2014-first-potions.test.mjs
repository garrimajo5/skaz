import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {bundledCatalog} from '../server/bundled-catalog.mjs';
import {openStore} from '../server/store.mjs';
import {withoutCatalogRecords} from './catalog-import-fixture.mjs';

const read = slug => JSON.parse(readFileSync(new URL('../catalog/' + slug + '.json', import.meta.url), 'utf8'));
const slugs=["potion-of-animal-friendship","potion-of-clairvoyance","potion-of-climbing","potion-of-diminution","potion-of-flying","potion-of-gaseous-form"];
const packs=slugs.map(slug=>read('srd51-'+slug));

test('SRD 2014 potions retain distinct durations and never use charge or healing machinery',()=>{
  const entry=slug=>packs.find(pack=>pack.entries[0].id.endsWith(':'+slug)).entries[0];
  const animal=entry('potion-of-animal-friendship');
  assert.match(animal.text,/1 часа.*сколько угодно раз/u);
  assert.match(animal.text,/СЛ спасброска 13/u);
  assert.match(entry('potion-of-climbing').text,/скорость лазания равна скорости ходьбы.*с преимуществом/u);
  assert.match(entry('potion-of-diminution').text,/1к4 часа.*Концентрация не нужна/u);
  assert.match(entry('potion-of-flying').text,/1 час.*можешь зависать.*падаешь/u);
  assert.match(entry('potion-of-gaseous-form').text,/на 1 час.*Концентрация не нужна.*бонусным действием/u);
  for(const pack of packs){
    assert.equal(pack.entries[0].item.type,'potion');
    assert.equal(pack.entries[0].item.charges,undefined);
    assert.equal(pack.entries[0].item.healing,undefined);
  }
});

test('each 2014 potion imports once and survives the v15 inventory transfer',()=>{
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
      assert.deepEqual(read('srd51-'+slugs[index]+'.coverage').entries[0].pages,[index<4?233:234]);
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
