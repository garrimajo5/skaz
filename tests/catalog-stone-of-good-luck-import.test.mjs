import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { openStore } from '../server/store.mjs';
import { bundledCatalog } from '../server/bundled-catalog.mjs';

const read = name => JSON.parse(readFileSync(new URL('../catalog/'+name,import.meta.url),'utf8'));
const pack = read('srd51-stone-of-good-luck.json');
const coverage = read('srd51-stone-of-good-luck.coverage.json');
const [stone] = pack.entries;

test('the 2014 luckstone requires attunement and keeps its bonus as a reference', () => {
 const store = openStore(':memory:');
 try {
  const lookup = () => store.catalog.lookup(new URLSearchParams({id:stone.id})).entry;
  assert.throws(() => store.catalog.importEntries(pack),{status:422});
  const bundle = bundledCatalog().bundle;
  const prior = {...bundle,entries:bundle.entries.filter(entry=>entry.id!==stone.id)};
  store.catalog.importEntries(prior,{apply:true});
  const update = store.catalog.previewBundled();
  assert.equal(update.added,1);
  assert.equal(update.unchanged,prior.entries.length);
  const before = store.read();
  assert.equal(store.catalog.importEntries(pack).added,1);
  assert.throws(lookup,{status:404});
  assert.equal(store.catalog.importEntries(pack,{apply:true}).added,1);
  assert.equal(store.catalog.importEntries(pack,{apply:true}).unchanged,1);
  assert.equal(store.catalog.installBundled({version:update.version}).added,0);
  const entry = lookup();
  assert.deepEqual(entry.item,{type:'wondrous',rarity:'uncommon',attunement:true});
  assert.equal(entry.source.url,coverage.sourceUrl+'#page=246');
  assert.equal(entry.source.usage,'cc-by-4.0');
  assert.match(entry.source.attribution,/Wizards of the Coast LLC.*Creative Commons Attribution 4\.0/u);
  assert.deepEqual(coverage.entries,[{id:entry.id,nameEn:entry.name.en,pages:[246]}]);
  assert.match(entry.text,/\+1 к проверкам характеристик и спасброскам.*камень при себе/u);
  assert.match(entry.text,/Инициатива получает этот бонус один раз.*броскам атаки камень не даёт/u);
  for(const q of ['Камень удачи','Luckstone']){
   const result=store.catalog.search(new URLSearchParams({q,kind:'item',rarity:'uncommon',attunement:'true'}));
   assert.deepEqual(result.entries.map(row=>row.id),[entry.id]);
  }
  assert.deepEqual(store.read(),before);
  store.addInventory({mutationId:randomUUID(),expectedRevision:before.revision,
   characterId:before.context.characterId,catalogId:entry.id,quantity:1});
  const instance=store.inventory().entries.find(row=>row.catalogId===entry.id);
  assert.equal(instance.quantity,1);
  assert.equal(instance.chargeCounts,undefined);
  assert.deepEqual(store.read().state,before.state);
 } finally {
  store.close();
 }
});
