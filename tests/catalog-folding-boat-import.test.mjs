import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {openStore} from '../server/store.mjs';
import {bundledCatalog} from '../server/bundled-catalog.mjs';

const fromCatalog = name => JSON.parse(readFileSync(new URL('../catalog/'+name,import.meta.url),'utf8'));
const pack = fromCatalog('srd51-folding-boat.json');
const source = fromCatalog('srd51-folding-boat.coverage.json');
const [boat] = pack.entries;

test('the 2014 folding boat preserves its three commands, both vessel sizes and cargo rules',()=>{
  assert.equal(boat.ruleset,'5e-2014');
  assert.equal(boat.source.usage,'cc-by-4.0');
  assert.equal(boat.source.url,source.sourceUrl+'#page=223');
  assert.equal(source.expectedSubsetCount,pack.entries.length);
  assert.deepEqual(source.entries,[{id:boat.id,nameEn:boat.name.en,pages:[223]}]);
  assert.deepEqual(boat.item,{type:'wondrous',rarity:'rare',attunement:false});
  assert.match(boat.text,/плавучая деревянная коробка 12 × 6 × 6 дюймов весом 4 фунта/u);
  assert.match(boat.text,/три командных слова\. Произнесение каждого требует действия/u);
  assert.match(boat.text,/Первое слово.*10 × 4 × 2 фута.*4 существа Среднего размера.*косым парусом/u);
  assert.match(boat.text,/Второе слово.*24 × 8 × 6 футов.*15 существ Среднего размера.*прямым парусом/u);
  assert.match(boat.text,/весит как обычное судно своего размера\. Содержимое коробки остаётся на борту/u);
  assert.match(boat.text,/Третье слово.*если на борту нет существ\. Вещи, которые помещаются в коробку, остаются внутри\. Остальные остаются снаружи/u);
});

test('an older catalog imports the Folding Boat once and adds a manual item to inventory',()=>{
  const store=openStore(':memory:');
  try{
    const {bundle} = bundledCatalog();
    const previous = {...bundle,entries:bundle.entries.filter(entry=>entry.id!==boat.id)};
    store.catalog.importEntries(previous,{apply:true});
    const before = store.read();
    const update = store.catalog.previewBundled();
    assert.equal(update.added,1);
    assert.equal(update.unchanged,previous.entries.length);
    assert.equal(store.catalog.importEntries(pack).added,1);
    const lookup = () => store.catalog.lookup(new URLSearchParams({id:boat.id})).entry;
    assert.throws(lookup,{status:404});
    assert.equal(store.catalog.importEntries(pack,{apply:true}).added,1);
    assert.equal(store.catalog.importEntries(pack,{apply:true}).unchanged,1);
    assert.equal(store.catalog.installBundled({version:update.version}).added,0);
    assert.deepEqual(lookup(),boat);
    assert.deepEqual(store.read(),before);
    for(const q of [boat.name.ru,boat.name.en]){
      const results = store.catalog.search(new URLSearchParams({q,kind:'item',rarity:'rare',attunement:'false'}));
      assert.deepEqual(results.entries.map(entry=>entry.id),[boat.id]);
    }
    store.addInventory({
      mutationId:randomUUID(),expectedRevision:before.revision,
      characterId:before.context.characterId,catalogId:boat.id,quantity:1
    });
    const item = store.inventory().entries.find(row=>row.catalogId===boat.id);
    assert.equal(item.quantity,1);
    assert.equal(item.chargeCounts,undefined);
    assert.deepEqual(store.read().state,before.state);
  }finally{
    store.close();
  }
});
