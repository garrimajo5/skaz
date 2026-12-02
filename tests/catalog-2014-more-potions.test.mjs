import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {bundledCatalog} from '../server/bundled-catalog.mjs';
import {openStore} from '../server/store.mjs';
import {withoutCatalogRecords} from './catalog-import-fixture.mjs';

const read = slug => JSON.parse(readFileSync(new URL('../catalog/' + slug + '.json', import.meta.url), 'utf8'));
const slugs=["oil-of-sharpness","philter-of-love","potion-of-growth","potion-of-heroism","potion-of-invisibility","potion-of-mind-reading","potion-of-poison","potion-of-resistance","potion-of-speed","potion-of-water-breathing"];
const packs=slugs.map(slug=>read('srd51-'+slug));

test('SRD 2014 oils and potions keep target limits, timing and poison checks as reference rules',()=>{
  const entry=slug=>packs.find(pack=>pack.entries[0].id.endsWith(':'+slug)).entries[0];
  const oil=entry('oil-of-sharpness');
  assert.match(oil.text,/За 1 минуту.*одно оружие.*до пяти.*В течение 1 часа.*\+3/u);
  const heroism=entry('potion-of-heroism');
  assert.match(heroism.text,/10 временных хитов на 1 час.*«Благословение»/u);
  assert.equal(heroism.item.healing,undefined);
  const poison=entry('potion-of-poison');
  assert.match(poison.text,/3к6 урона ядом.*Телосложения СЛ 13/u);
  assert.match(poison.text,/можешь повторить спасбросок.*последующих ходах уменьшается на 1к6.*снижается до 0/u);
  const resistance=entry('potion-of-resistance');
  assert.deepEqual([...resistance.text.matchAll(/(\d+) — /gu)].map(match=>Number(match[1])),[1,2,3,4,5,6,7,8,9,10]);
  assert.match(resistance.text,/одному типу урона на 1 час/u);
});

test('each additional 2014 oil and potion imports once and survives the v15 inventory transfer',()=>{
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
      assert.deepEqual(read('srd51-'+slugs[index]+'.coverage').entries[0].pages,[index<2?232:index<7?234:235]);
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
