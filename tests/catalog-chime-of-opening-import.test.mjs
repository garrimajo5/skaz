
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {openStore} from '../server/store.mjs';
import {bundledCatalog} from '../server/bundled-catalog.mjs';

const read=name=>JSON.parse(readFileSync(new URL('../catalog/'+name,import.meta.url),'utf8'));
const pack=read('srd51-chime-of-opening.json');
const source=read('srd51-chime-of-opening.coverage.json');
const [chime]=pack.entries;

test('the 2014 chime opens one catch, depends on sound, and exhausts after ten uses',()=>{
  assert.equal(chime.ruleset,'5e-2014');
  assert.equal(chime.source.usage,'cc-by-4.0');
  assert.equal(chime.source.url,source.sourceUrl+'#page=213');
  assert.equal(source.expectedSubsetCount,pack.entries.length);
  assert.deepEqual(source.entries,[{id:chime.id,nameEn:chime.name.en,pages:[213,214]}]);
  assert.equal(chime.item.attunement,false);
  assert.equal(chime.item.charges.max,10);
  assert.match(chime.text,/1 фута и весом 1 фунт/u);
  assert.match(chime.text,/Действием.*до 120 футов/u);
  assert.match(chime.text,/Если звук достигает цели.*один замок или одну защёлку.*Если замков и защёлок больше нет, открывается сам предмет/u);
  assert.match(chime.text,/десять раз.*трескается и больше не действует.*Применения не восстанавливаются/u);
});

test('a chime imported once can be exhausted and retained without changing the hero',()=>{
  const store=openStore(':memory:');
  try{
    const {bundle}=bundledCatalog();
    // The later fortress links to the chime and did not exist in this snapshot.
    const fortressId='srd51:2014:item:instant-fortress';
    const later=new Set([chime.id,fortressId]);
    const previous={...bundle,entries:bundle.entries.filter(entry=>!later.has(entry.id))};
    store.catalog.importEntries(previous,{apply:true});
    const before=store.read();
    const upgrade=store.catalog.previewBundled();
    assert.equal(upgrade.added,2);
    assert.equal(upgrade.unchanged,previous.entries.length);
    assert.equal(store.catalog.importEntries(pack,{apply:true}).added,1);
    assert.equal(store.catalog.importEntries(pack,{apply:true}).unchanged,1);
    assert.equal(store.catalog.installBundled({version:upgrade.version}).added,1);
    const fortress=store.catalog.lookup(new URLSearchParams({id:fortressId}));
    assert.ok(fortress.related.some(entry=>entry.id===chime.id));
    for(const q of [chime.name.ru,chime.name.en]){
      const results=store.catalog.search(new URLSearchParams({q,kind:'item',rarity:'rare'}));
      assert.deepEqual(results.entries.map(row=>row.id),[chime.id]);
    }
    const command=fields=>({mutationId:randomUUID(),expectedRevision:store.read().revision,
      characterId:before.context.characterId,catalogId:chime.id,...fields});
    const item=()=>store.inventory().entries.find(row=>row.catalogId===chime.id);
    store.addInventory(command({quantity:1}));
    assert.equal(item().chargeCounts,undefined);
    store.changeCharges(command({unit:0,operation:'set',amount:1}));
    const spent=command({unit:0,operation:'spend',amount:1});
    store.changeCharges(spent);
    assert.equal(store.changeCharges(spent).replayed,true);
    assert.deepEqual(item().chargeCounts,[0]);
    assert.equal(item().quantity,1);
    assert.deepEqual(store.read().state,before.state);
  }finally{
    store.close();
  }
});
