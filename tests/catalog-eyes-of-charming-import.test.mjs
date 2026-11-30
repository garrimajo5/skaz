
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {openStore} from '../server/store.mjs';
import {bundledCatalog} from '../server/bundled-catalog.mjs';

const read=name=>JSON.parse(readFileSync(new URL('../catalog/'+name+'.json',import.meta.url),'utf8'));
const pack=read('srd51-eyes-of-charming');
const evidence=read('srd51-eyes-of-charming.coverage');
const [item]=pack.entries;
test('Eyes of Charming distinguish mutual visibility, the fixed save, and dawn recharge',()=>{
  assert.equal(evidence.expectedSubsetCount,pack.entries.length);
  assert.deepEqual(evidence.entries,[{id:item.id,nameEn:item.name.en,pages:[220,221]}]);
  assert.equal(item.source.url,evidence.sourceUrl+'#page=220');
  assert.equal(item.source.usage,'cc-by-4.0');
  assert.equal(item.item.attunement,true);
  assert.equal(item.item.charges.max,3);
  assert.match(item.text,/действием потрать 1 заряд.*на гуманоида в пределах 30 футов/u);
  assert.match(item.text,/должны видеть друг друга.*СЛ спасброска от заклинания 13/u);
  assert.match(item.text,/на рассвете восстанавливаются все потраченные заряды/u);
  assert.deepEqual(item.links,['srd51:2014:mechanic:charmed','srd51:2014:spell:charm-person']);
});

test('the package imports once and manual dawn recovery does not change the hero',()=>{
  const store=openStore(':memory:'),restored=openStore(':memory:');
  try{
    const {bundle}=bundledCatalog();
    const previous={...bundle,entries:bundle.entries.filter(entry=>entry.id!==item.id)};
    store.catalog.importEntries(previous,{apply:true});
    const before=store.read();
    const update=store.catalog.previewBundled();
    assert.equal(update.added,1);
    assert.equal(store.catalog.importEntries(pack).added,1);
    assert.equal(store.catalog.importEntries(pack,{apply:true}).added,1);
    assert.equal(store.catalog.importEntries(pack,{apply:true}).unchanged,1);
    assert.equal(store.catalog.installBundled({version:update.version}).added,0);
    assert.deepEqual(store.read(),before);
    for(const q of [item.name.ru,item.name.en]){
      const rows=store.catalog.search(new URLSearchParams({q,kind:'item',attunement:'true'}));
      assert.deepEqual(rows.entries.map(e=>e.id),[item.id]);
    }
    const command=fields=>({mutationId:randomUUID(),expectedRevision:store.read().revision,
      characterId:before.context.characterId,catalogId:item.id,...fields});
    const balance=s=>s.inventory().entries.find(row=>row.catalogId===item.id).chargeCounts;
    store.addInventory(command({quantity:1}));
    assert.equal(balance(store),undefined);
    store.changeCharges(command({unit:0,operation:'set',amount:1}));
    const spend=command({unit:0,operation:'spend',amount:1});
    store.changeCharges(spend);
    assert.equal(store.changeCharges(spend).replayed,true);
    assert.deepEqual(balance(store),[0]);
    store.changeCharges(command({unit:0,operation:'recover',amount:3}));
    assert.deepEqual(balance(store),[3]);
    assert.deepEqual(store.read().state,before.state);
    restored.importActive({mutationId:randomUUID(),expectedRevision:restored.read().revision,
      destination:'new-campaign',file:store.exportActive(15)});
    assert.deepEqual(balance(restored),[3]);
  }finally{
    store.close();
    restored.close();
  }
});
