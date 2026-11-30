
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {openStore} from '../server/store.mjs';
import {bundledCatalog} from '../server/bundled-catalog.mjs';

const read=name=>JSON.parse(readFileSync(new URL('../catalog/'+name+'.json',import.meta.url),'utf8'));
const slugs=['eyes-of-minute-seeing','eyes-of-the-eagle'];
const packs=slugs.map(slug=>read('srd51-'+slug));
const [minute,eagle]=packs.map(pack=>pack.entries[0]);

test('the 2014 lenses distinguish near visual Investigation from visual Perception',()=>{
  for(const [i,pack] of packs.entries()){
    const source=read('srd51-'+slugs[i]+'.coverage');
    const [entry]=pack.entries;
    assert.equal(source.expectedSubsetCount,pack.entries.length);
    assert.deepEqual(source.entries,[{id:entry.id,nameEn:entry.name.en,pages:[221]}]);
    assert.deepEqual(entry.item,{type:'wondrous',rarity:'uncommon',attunement:i===1});
    assert.equal(entry.source.usage,'cc-by-4.0');
    assert.equal(entry.source.url,source.sourceUrl+'#page=221');
    assert.deepEqual(entry.links,['srd51:2014:mechanic:vision-light']);
  }
  assert.match(minute.text,/до 1 фута.*обыскиваешь пространство или изучаешь предмет.*Интеллекта \(Расследование\).*опираются на зрение.*с преимуществом/u);
  assert.doesNotMatch(minute.text,/Мудрости \(Восприятие\)/u);
  assert.match(eagle.text,/Мудрости \(Восприятие\).*опираются на зрение.*с преимуществом/u);
  assert.match(eagle.text,/При хорошей видимости.*очень далёких существ и предметов размером от 2 футов поперёк/u);
  assert.doesNotMatch(eagle.text,/Интеллекта \(Расследование\)/u);
});

test('both individual imports install once, preserve attunement filters and leave the hero unchanged',()=>{
  const store=openStore(':memory:'),restored=openStore(':memory:');
  try{
    const ids=new Set([minute.id,eagle.id]);
    const {bundle}=bundledCatalog();
    const original={...bundle,entries:bundle.entries.filter(entry=>!ids.has(entry.id))};
    store.catalog.importEntries(original,{apply:true});
    const before=store.read();
    const preview=store.catalog.previewBundled();
    assert.equal(preview.added,2);
    assert.equal(preview.unchanged,original.entries.length);
    for(const pack of packs){
      const [entry]=pack.entries;
      const filters=new URLSearchParams({q:entry.name.en,attunement:String(entry.item.attunement),kind:'item'});
      assert.equal(store.catalog.importEntries(pack).added,1);
      assert.equal(store.catalog.importEntries(pack,{apply:true}).added,1);
      assert.equal(store.catalog.importEntries(pack,{apply:true}).unchanged,1);
      assert.deepEqual(store.catalog.search(filters).entries.map(e=>e.id),[entry.id]);
      filters.set('attunement',String(!entry.item.attunement));
      assert.deepEqual(store.catalog.search(filters).entries,[]);
      store.addInventory({mutationId:randomUUID(),expectedRevision:store.read().revision,
        characterId:before.context.characterId,catalogId:entry.id,quantity:1});
    }
    assert.equal(store.catalog.installBundled({version:preview.version}).added,0);
    const selected=s=>s.inventory().entries.filter(row=>ids.has(row.catalogId))
      .map(row=>[row.catalogId,row.quantity,row.chargeCounts]).sort();
    assert.deepEqual(selected(store),[[minute.id,1,undefined],[eagle.id,1,undefined]]);
    assert.deepEqual(store.read().state,before.state);
    restored.importActive({mutationId:randomUUID(),expectedRevision:restored.read().revision,
      destination:'new-campaign',file:store.exportActive(15)});
    assert.deepEqual(selected(restored),selected(store));
  }finally{
    store.close();
    restored.close();
  }
});
