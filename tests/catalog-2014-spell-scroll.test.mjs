import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {bundledCatalog} from '../server/bundled-catalog.mjs';
import {openStore} from '../server/store.mjs';
import {withoutCatalogRecords} from './catalog-import-fixture.mjs';

const read = slug => JSON.parse(readFileSync(new URL('../catalog/' + slug + '.json', import.meta.url), 'utf8'));
const slugs=["spell-scroll"];
const packs=slugs.map(slug=>read('srd51-'+slug));

test('the 2014 spell scroll distinguishes use, interrupted casting and copying',()=>{
  const entry=packs[0].entries[0];
  assert.deepEqual(entry.item,{type:'scroll',rarity:'varies',attunement:false});
  assert.match(entry.text,/в списке твоего класса.*обычное время без материальных компонентов/u);
  assert.match(entry.text,/Если накладывание прервано, свиток сохраняется/u);
  assert.match(entry.text,/круг выше тех, которые ты обычно можешь накладывать.*проверку своей заклинательной характеристики.*10 \+ круг заклинания.*При провале заклинание исчезает/u);
  assert.match(entry.text,/проверку Интеллекта \(Магия\).*10 \+ круг заклинания.*при любом результате проверки/u);
  assert.match(entry.text,/^Заговор — обычный · СЛ 13 · атака \+5$/mu);
  assert.match(entry.text,/^9 круг — легендарный · СЛ 19 · атака \+11$/mu);
});

test('the 2014 spell scroll imports once and survives the v15 inventory transfer',()=>{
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
      assert.deepEqual(read('srd51-'+slugs[index]+'.coverage').entries[0].pages,[242]);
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
