import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {bundledCatalog} from '../server/bundled-catalog.mjs';
import {openStore} from '../server/store.mjs';
import {withoutCatalogRecords} from './catalog-import-fixture.mjs';

const read = slug => JSON.parse(readFileSync(new URL('../catalog/' + slug + '.json', import.meta.url), 'utf8'));
const slugs=["weapon-plus-1","weapon-plus-2","weapon-plus-3","berserker-axe","dagger-of-venom","dancing-sword","defender","dragon-slayer","dwarven-thrower","hammer-of-thunderbolts","scimitar-of-speed","sun-blade"];
const packs=slugs.map(slug=>read('srd51-'+slug));
const sourcePages=[[250],[250],[250],[211,212],[215],[215,216],[218],[219],[220],[224],[241],[246]];

test('SRD 2014 magic weapons retain their stable variants and item conditions',()=>{
  const tierEntries=packs.slice(0,3).map(pack=>pack.entries[0]);
  for(const [index,entry] of tierEntries.entries()){
    const bonus=index+1;
    assert.equal(entry.name.en,'Weapon, +'+bonus);
    assert.deepEqual(entry.item,{type:'weapon',rarity:['uncommon','rare','very-rare'][index],attunement:false});
    assert.ok(entry.text.includes('+'+bonus+' к броскам атаки и урона'));
    assert.doesNotMatch(entry.text,/становится немагическим/u);
    assert.match(entry.source.url,/#page=250$/u);
  }
  const hammer=packs.find(pack=>pack.entries[0].id.endsWith(':hammer-of-thunderbolts')).entries[0];
  assert.deepEqual(hammer.item.charges,{max:5,recharge:'1к4 + 1 потраченных зарядов на рассвете'});
  assert.equal(hammer.item.attunement,false);
  assert.match(hammer.text,/Для настройки нужно надеть пояс силы великанов.*рукавицы силы огра/u);
  assert.match(hammer.text,/Пока настроен, при натуральной 20 на броске атаки этим молотом/u);
  assert.match(hammer.text,/При попадании.*Телосложения СЛ 17.*ошеломлено до конца твоего следующего хода/u);
  const defender=packs.find(pack=>pack.entries[0].id.endsWith(':defender')).entries[0];
  assert.match(defender.text,/Оба перераспределённых бонуса действуют до начала твоего следующего хода/u);
  const dwarf=packs.find(pack=>pack.entries[0].id.endsWith(':dwarven-thrower')).entries[0];
  assert.equal(dwarf.item.attunementRequirement,'Дварф');
  assert.match(dwarf.text,/1к8 урона, а великану — 2к8 вместо этого/u);
});
test('each 2014 magic weapon imports once and survives the v15 inventory transfer',()=>{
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
