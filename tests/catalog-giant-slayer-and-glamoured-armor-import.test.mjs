import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {openStore} from '../server/store.mjs';
import {bundledCatalog} from '../server/bundled-catalog.mjs';

const read=name=>JSON.parse(readFileSync(new URL('../catalog/'+name+'.json',import.meta.url),'utf8'));
const slugs=['giant-slayer','glamoured-studded-leather'];
const packs=slugs.map(slug=>read('srd51-'+slug));
const [axe,armor]=packs.map(pack=>pack.entries[0]);
const gear=[axe,armor];

test('2014 equipment distinguishes giant creature type and illusory appearance',()=>{
  for(const [index,slug] of slugs.entries()){
    const [entry]=packs[index].entries;
    const coverage=read('srd51-'+slug+'.coverage');
    assert.equal(coverage.expectedSubsetCount,1);
    assert.deepEqual(coverage.entries,[{id:entry.id,nameEn:entry.name.en,pages:[224]}]);
    assert.equal(entry.source.url,coverage.sourceUrl+'#page=224');
    assert.equal(entry.source.usage,'cc-by-4.0');
    assert.equal(entry.ruleset,'5e-2014');
    assert.equal(entry.item.type,index===0?'weapon':'armor');
    assert.equal(entry.item.attunement,false);
    assert.equal(entry.item.charges,undefined);

  }
  assert.equal(axe.item.rarity,'rare');
  assert.equal(armor.item.rarity,'rare');
  assert.match(axe.text,/любой топор или меч.*\+1 к броскам атаки и урона/u);
  assert.match(axe.text,/2к6 урона того же типа.*спасбросок Силы СЛ 15.*падает ничком/u);
  assert.match(axe.text,/существ типа «великан», включая эттинов и троллей.*Размер/u);
  assert.deepEqual(axe.links,['srd51:2014:mechanic:prone','srd51:2014:monster:ettin','srd51:2014:monster:troll']);
  assert.match(armor.text,/Пока носишь его, получаешь \+1 к КД/u);
  assert.match(armor.text,/Бонусным действием.*командное слово.*вид обычной одежды или другого доспеха.*цвет, фасон и аксессуары/iu);
  assert.match(armor.text,/Габариты и вес сохраняются.*при повторном использовании свойства или снятии доспеха/u);
});

test('each entry imports once and goes into inventory without changing hero rules or charges',()=>{
  const store=openStore(':memory:');
  const restored=openStore(':memory:');
  try{
    const {bundle}=bundledCatalog();
    const ids=new Set(gear.map(entry=>entry.id));
    const previous={...bundle,entries:bundle.entries.filter(entry=>!ids.has(entry.id))};
    store.catalog.importEntries(previous,{apply:true});
    const before=store.read();
    const update=store.catalog.previewBundled();
    assert.equal(update.added,2);
    for(const [index,pack] of packs.entries()){
      const entry=gear[index];
      assert.equal(store.catalog.importEntries(pack).added,1);
      assert.equal(store.catalog.importEntries(pack,{apply:true}).added,1);
      assert.equal(store.catalog.importEntries(pack,{apply:true}).unchanged,1);
      for(const q of [entry.name.ru,entry.name.en]){
        const params=new URLSearchParams({q,kind:'item',attunement:'false',rarity:entry.item.rarity});
        assert.deepEqual(store.catalog.search(params).entries.map(row=>row.id),[entry.id]);
      }
      const request={mutationId:randomUUID(),expectedRevision:store.read().revision,
        characterId:before.context.characterId,catalogId:entry.id,quantity:1};
      store.addInventory(request);
      assert.equal(store.addInventory(request).replayed,true);
    }
    assert.equal(store.catalog.installBundled({version:update.version}).added,0);
    assert.deepEqual(store.read().state,before.state);
    assert.ok(store.inventory().entries.every(row=>row.chargeCounts===undefined));
    restored.importActive({mutationId:randomUUID(),expectedRevision:restored.read().revision,
      destination:'new-campaign',file:store.exportActive(15)});
    assert.deepEqual(restored.inventory().entries,store.inventory().entries);
  }finally{
    store.close();
    restored.close();
  }
});
