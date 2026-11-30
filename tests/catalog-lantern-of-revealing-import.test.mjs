import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {openStore} from '../server/store.mjs';
import {bundledCatalog} from '../server/bundled-catalog.mjs';

const read = suffix => JSON.parse(readFileSync(new URL('../catalog/srd51-lantern-of-revealing'+suffix+'.json',import.meta.url),'utf8'));
const pack = read('');
const source = read('.coverage');
const [lantern] = pack.entries;

test('the 2014 lantern reveals invisibility only within its bright light',()=>{
  assert.equal(lantern.ruleset,'5e-2014');
  assert.deepEqual(lantern.item,{type:'wondrous',rarity:'uncommon',attunement:false});
  assert.equal(lantern.source.usage,'cc-by-4.0');
  assert.equal(lantern.source.url,source.sourceUrl+'#page=228');
  assert.deepEqual(source.entries,[{id:lantern.id,nameEn:lantern.name.en,pages:[228]}]);
  assert.match(lantern.text,/6 часов на 1 пинте масла/u);
  assert.match(lantern.text,/ярким светом область в радиусе 30 футов, затем даёт ещё 30 футов тусклого света/u);
  assert.match(lantern.text,/Невидимые существа и предметы становятся видимыми, пока находятся в области яркого света/u);
  assert.match(lantern.text,/Действием можно опустить заслонку\. Тогда от фонаря остаётся только тусклый свет в радиусе 5 футов/u);
});

test('separate import and bundled install share the lantern ID without inventing charges',()=>{
  const store=openStore(':memory:');
  try{
    const bundle=bundledCatalog().bundle;
    const prior={...bundle,entries:bundle.entries.filter(entry=>entry.id!==lantern.id)};
    store.catalog.importEntries(prior,{apply:true});
    const before=store.read();
    const update=store.catalog.previewBundled();
    const lookup=()=>store.catalog.lookup(new URLSearchParams({id:lantern.id})).entry;
    assert.equal(update.added,1);
    assert.equal(update.unchanged,prior.entries.length);
    assert.equal(store.catalog.importEntries(pack).added,1);
    assert.throws(lookup,{status:404});
    assert.equal(store.catalog.importEntries(pack,{apply:true}).added,1);
    assert.equal(store.catalog.importEntries(pack,{apply:true}).unchanged,1);
    assert.equal(store.catalog.installBundled({version:update.version}).added,0);
    assert.deepEqual(lookup(),lantern);
    assert.deepEqual(store.read(),before);
    for(const name of [lantern.name.ru,lantern.name.en]){
      const results=store.catalog.search(new URLSearchParams({q:name,kind:'item',rarity:'uncommon',attunement:'false'}));
      assert.deepEqual(results.entries.map(entry=>entry.id),[lantern.id]);
    }
    store.addInventory({mutationId:randomUUID(),expectedRevision:before.revision,characterId:before.context.characterId,catalogId:lantern.id,quantity:1});
    const item=store.inventory().entries.find(row=>row.catalogId===lantern.id);
    assert.equal(item.quantity,1);
    assert.equal(item.chargeCounts,undefined);
    assert.deepEqual(store.read().state,before.state);
  }finally{
    store.close();
  }
});
