import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {bundledCatalog} from '../server/bundled-catalog.mjs';
import {openStore} from '../server/store.mjs';
import {withoutCatalogRecords} from './catalog-import-fixture.mjs';

const read = slug => JSON.parse(readFileSync(new URL('../catalog/' + slug + '.json', import.meta.url), 'utf8'));
const slugs=["mace-of-disruption","mace-of-smiting","mace-of-terror","nine-lives-stealer","sword-of-life-stealing","sword-of-sharpness","sword-of-wounding","trident-of-fish-command","vicious-weapon","vorpal-sword"];
const packs=slugs.map(slug=>read('srd51-'+slug));
const sourcePages=[[229],[229],[229],[231],[246],[246],[246,247],[247,248],[248],[248]];

test('SRD weapons distinguish rolled charges, recharging and separate wound timings',()=>{
  const entry=slug=>packs.find(pack=>pack.entries[0].id.endsWith(':'+slug)).entries[0];
  const nineLives=entry('nine-lives-stealer');
  assert.equal(nineLives.item.charges.max,9);
  assert.match(nineLives.item.charges.recharge,/1к8 \+ 1 зарядов изначально.*не восстанавливаются/u);
  assert.match(nineLives.text,/с менее чем 100 хитами.*Телосложения СЛ 15/u);
  assert.match(nineLives.text,/Если существо погибло от этого эффекта, меч теряет 1 заряд/u);
  for(const slug of ['mace-of-terror','trident-of-fish-command']){
    assert.deepEqual(entry(slug).item.charges,{max:3,recharge:'1к3 потраченных зарядов на рассвете'});
  }
  assert.ok(entry('trident-of-fish-command').links.includes('srd51:2014:spell:dominate-beast'));
  assert.match(entry('mace-of-terror').text,/цель может повторить спасбросок/u);
  assert.match(entry('vorpal-sword').text,/При натуральной 20 на атаке по такому существу.*6к8 рубящего урона/u);
  const wounding=entry('sword-of-wounding');
  assert.match(wounding.text,/Раз за ход.*В начале каждого своего хода/u);
  assert.match(wounding.text,/в пределах 5 футов.*Мудрости \(Медицина\) СЛ 15/u);
});

test('each added 2014 mace and sword imports once and survives the v15 inventory transfer',()=>{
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
      assert.deepEqual(read('srd51-'+slugs[index]+'.coverage').entries[0].pages,sourcePages[index]);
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
