import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {openStore} from '../server/store.mjs';
import {bundledCatalog} from '../server/bundled-catalog.mjs';

const read=name=>JSON.parse(readFileSync(new URL('../catalog/'+name+'.json',import.meta.url),'utf8'));
const slugs=['gloves-of-missile-snaring','gloves-of-swimming-and-climbing'];
const packs=slugs.map(slug=>read('srd51-'+slug));
const [snare,climb]=packs.map(pack=>pack.entries[0]);
const gear=[snare,climb];

test('2014 gloves retain reaction and ability check conditions',()=>{
  for(const [index,slug] of slugs.entries()){
    const [entry]=packs[index].entries;
    const coverage=read('srd51-'+slug+'.coverage');
    assert.equal(coverage.expectedSubsetCount,1);
    assert.deepEqual(coverage.entries,[{id:entry.id,nameEn:entry.name.en,pages:[224]}]);
    assert.equal(entry.source.url,coverage.sourceUrl+'#page=224');
    assert.equal(entry.source.usage,'cc-by-4.0');
    assert.equal(entry.ruleset,'5e-2014');
    assert.equal(entry.item.type,'wondrous');
    assert.equal(entry.item.attunement,true);
    assert.equal(entry.item.charges,undefined);

  }
  assert.equal(snare.item.rarity,'uncommon');
  assert.equal(climb.item.rarity,'uncommon');
  assert.match(snare.text,/дальнобойная атака оружием попадает.*перчатки надеты.*реакцией.*1к10 \+ модификатор Ловкости.*свободная рука/u);
  assert.match(snare.text,/урон уменьшен до нуля.*поймать снаряд, если он помещается в этой руке/u);
  assert.match(climb.text,/перчатки надеты, плавание и лазание не требуют дополнительного перемещения/u);
  assert.match(climb.text,/\+5 к проверкам Силы \(Атлетика\).*плыть или карабкаться/u);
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
        const params=new URLSearchParams({q,kind:'item',attunement:'true',rarity:entry.item.rarity});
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
