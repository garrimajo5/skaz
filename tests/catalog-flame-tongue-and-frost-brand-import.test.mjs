import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {openStore} from '../server/store.mjs';
import {bundledCatalog} from '../server/bundled-catalog.mjs';
import {withoutCatalogRecords} from './catalog-import-fixture.mjs';

const read=name=>JSON.parse(readFileSync(new URL('../catalog/'+name+'.json',import.meta.url),'utf8'));
const slugs=['flame-tongue','frost-brand'];
const packs=slugs.map(slug=>read('srd51-'+slug));
const [flame,frost]=packs.map(pack=>pack.entries[0]);
const swords=[flame,frost];

test('2014 sword families keep their distinct action, damage and illumination rules',()=>{
  for(const [index,slug] of slugs.entries()){
    const [entry]=packs[index].entries;
    const coverage=read('srd51-'+slug+'.coverage');
    assert.equal(coverage.expectedSubsetCount,1);
    assert.deepEqual(coverage.entries,[{id:entry.id,nameEn:entry.name.en,pages:[223]}]);
    assert.equal(entry.source.url,coverage.sourceUrl+'#page=223');
    assert.equal(entry.source.usage,'cc-by-4.0');
    assert.equal(entry.ruleset,'5e-2014');
    assert.equal(entry.item.type,'weapon');
    assert.equal(entry.item.attunement,true);
    assert.equal(entry.item.charges,undefined);
    assert.match(entry.text,/Подходит любой меч/u);
  }
  assert.equal(flame.item.rarity,'rare');
  assert.match(flame.text,/Бонусным действием произнеси командное слово.*40 футов.*тусклый ещё на 40 футов.*попадании.*2к6 урона огнём/u);
  assert.match(flame.text,/повторить командное слово бонусным действием, уронить меч или убрать его в ножны/u);
  assert.equal(frost.item.rarity,'very-rare');
  assert.match(frost.text,/1к6 урона холодом.*держишь меч.*сопротивление урону огнём/u);
  assert.match(frost.text,/При морозе.*10 футов.*тусклый ещё на 10 футов/u);
  assert.match(frost.text,/Вынимая меч из ножен.*всё немагическое пламя.*30 футов.*Не чаще одного раза в час/u);
});

test('each sword imports once and goes into inventory without changing hero rules or charges',()=>{
  const store=openStore(':memory:');
  const restored=openStore(':memory:');
  try{
    const {bundle}=bundledCatalog();
    const {baseline,dependents}=withoutCatalogRecords(bundle,swords);
    store.catalog.importEntries(baseline,{apply:true});
    const before=store.read();
    const update=store.catalog.previewBundled();
    assert.equal(update.added,swords.length+dependents.length);
    for(const [index,pack] of packs.entries()){
      const entry=swords[index];
      assert.equal(store.catalog.importEntries(pack).added,1);
      assert.equal(store.catalog.importEntries(pack,{apply:true}).added,1);
      assert.equal(store.catalog.importEntries(pack,{apply:true}).unchanged,1);
      for(const q of [entry.name.ru,entry.name.en]){
        const params=new URLSearchParams({q,kind:'item',attunement:'true',rarity:entry.item.rarity});
        assert.deepEqual(store.catalog.search(params).entries.map(row=>row.id),[entry.id]);
      }
      const request={mutationId:randomUUID(),expectedRevision:store.read().revision,
        characterId:before.context.characterId,catalogId:entry.id,quantity:1};
      store.addInventory(request);
      assert.equal(store.addInventory(request).replayed,true);
    }
    assert.equal(store.catalog.installBundled({version:update.version}).added,dependents.length);
    const rod=store.catalog.lookup(new URLSearchParams({id:'srd51:2014:item:rod-of-lordly-might'}));
    assert.ok(rod.related.some(entry=>entry.id===flame.id));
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
