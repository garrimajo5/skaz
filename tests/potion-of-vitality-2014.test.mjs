import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {isReviewedCatalogEntry,validateCatalog} from '../server/catalog.mjs';
import {openStore} from '../server/store.mjs';

const pack=JSON.parse(readFileSync(new URL('../catalog/legacy-2014-potion-of-vitality.json',import.meta.url),'utf8'));
const [card]=pack.entries;
const poison='srd51:2014:mechanic:poisoned';
const filters={kind:'item',itemType:'potion',rarity:'very-rare',attunement:'false'};

function fixture(t) {
  const store=openStore(':memory:');
  t.after(()=>store.close());
  store.catalog.installBundled({version:store.catalog.previewBundled().version});
  return store;
}

test('the 2014 Potion of Vitality is a separate reviewed card with in-app rules',t=>{
  const {catalog}=fixture(t);
  const [clean]=validateCatalog(pack);
  assert.equal(isReviewedCatalogEntry(clean),true);
  assert.equal(clean.source.usage,'original-summary');
  assert.match(clean.source.url,/DnD_BasicRules_2018\.pdf#page=169$/);
  for(const field of ['text','item']){
    const missing=structuredClone(pack);
    delete missing.entries[0][field];
    assert.throws(()=>validateCatalog(missing),{status:422});
  }
  assert.deepEqual(clean.item,{type:'potion',rarity:'very-rare',attunement:false});
  assert.match(clean.text,/истощения, а болезни и яды/);
  assert.match(clean.text,/В следующие 24 часа/);
  assert.match(clean.text,/к8 с модификатором \+2 восстанавливает 10 хитов при расходе кости/);
  assert.match(clean.text,/Само выпивание зелья хиты не восстанавливает/);
  const before=catalog.coverage().total;
  assert.equal(catalog.importEntries(pack,{withBundledLinks:true}).added,1);
  assert.equal(catalog.coverage().total,before);
  assert.equal(catalog.importEntries(pack,{withBundledLinks:true,apply:true}).added,1);
  assert.equal(catalog.importEntries(pack,{withBundledLinks:true,apply:true}).unchanged,1);
  assert.equal(catalog.coverage().total,before+1);
  for(const q of Object.values(card.name)){
    const {entries}=catalog.search(new URLSearchParams({...filters,q}));
    assert.deepEqual(entries,[clean]);
  }
  const {entry,related}=catalog.lookup(new URLSearchParams({id:card.id}));
  assert.deepEqual(entry,clean);
  assert.deepEqual(related.map(link=>link.id),card.links);
  for(const {id} of related)assert.ok(catalog.lookup(new URLSearchParams({id})).entry.text);
  const personal={...clean,source:{...clean.source,usage:'personal'},text:'Ручной вариант.'};
  assert.equal(isReviewedCatalogEntry(personal),false);
  assert.throws(()=>catalog.importEntries({schemaVersion:1,entries:[personal]},{apply:true}),{status:409});
  assert.deepEqual(catalog.lookup(new URLSearchParams({id:card.id})).entry,clean);
});

test('inventory spending a Potion of Vitality is manual and preserves combat state',t=>{
  const store=fixture(t);
  store.catalog.importEntries(pack,{withBundledLinks:true,apply:true});
  const initial=store.read(), characterId=initial.context.characterId;
  store.update({mutationId:randomUUID(),expectedRevision:initial.revision,characterId,label:'Контрольный лист',
    state:{...initial.state,tempHp:4,concentration:'Проверочный эффект',conditions:{active:['poisoned'],exhaustion:2}}});
  const before=store.read();
  assert.ok(store.catalog.lookup(new URLSearchParams({id:poison})).entry.text);
  const command=(expectedRevision,quantity)=>({mutationId:randomUUID(),expectedRevision,characterId,catalogId:card.id,quantity});
  store.addInventory(command(before.revision,2));
  assert.equal(store.inventory().entries.find(row=>row.catalogId===card.id).quantity,2);
  const use=command(before.revision+1,1);
  store.removeInventory(use);
  store.removeInventory(use);
  const after=store.read();
  assert.equal(after.revision,before.revision+2);
  assert.equal(store.inventory().entries.find(row=>row.catalogId===card.id).quantity,1);
  assert.deepEqual(after.state,before.state);
});
