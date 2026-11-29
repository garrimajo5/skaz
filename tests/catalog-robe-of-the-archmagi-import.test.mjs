import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { bundledCatalog } from '../server/bundled-catalog.mjs';
import { openStore } from '../server/store.mjs';

const read = name => JSON.parse(readFileSync(new URL('../catalog/'+name,import.meta.url),'utf8'));
const pack = read('srd51-robe-of-the-archmagi.json');
const coverage = read('srd51-robe-of-the-archmagi.coverage.json');
const [archmagi] = pack.entries;
const eyesId = 'srd51:2014:item:robe-of-eyes';

test('the Archmagi import keeps the 2014 attunement and effects under its own stable ID', () => {
  const store = openStore(':memory:');
  try {
    const lookup = id => store.catalog.lookup(new URLSearchParams({id})).entry;
    const bundle = bundledCatalog().bundle;
    store.catalog.importEntries({...bundle,entries:bundle.entries.filter(entry=>entry.id!==archmagi.id)},{apply:true});
    const update = store.catalog.previewBundled();
    assert.equal(update.added,1);
    const before = store.read();
    const beforeEyes = lookup(eyesId);
    assert.throws(() => lookup(archmagi.id),{status:404});
    assert.equal(store.catalog.importEntries(pack).added,1);
    assert.throws(() => lookup(archmagi.id),{status:404});
    assert.equal(store.catalog.importEntries(pack,{apply:true}).added,1);
    assert.equal(store.catalog.importEntries(pack,{apply:true}).unchanged,1);
    assert.equal(store.catalog.installBundled({version:update.version}).added,0);
    const robe = lookup(archmagi.id);
    assert.notEqual(robe.id,beforeEyes.id);
    assert.deepEqual(lookup(eyesId),beforeEyes);
    assert.equal(robe.source.url,coverage.sourceUrl+'#page=239');
    assert.equal(robe.source.usage,'cc-by-4.0');
    assert.match(robe.source.attribution,/System Reference Document 5\.1.*Wizards of the Coast LLC.*Creative Commons Attribution 4\.0/u);
    assert.match(coverage.sourceSha256,/^[0-9a-f]{64}$/u);
    assert.deepEqual(coverage.entries,[{id:robe.id,nameEn:robe.name.en,pages:[239]}]);
    assert.deepEqual(robe.item,{
      type:'wondrous',rarity:'legendary',attunement:true,
      attunementRequirement:'Чародей, колдун или волшебник. Цвет мантии соответствует мировоззрению.',
    });
    assert.match(robe.text,/белая мантия для добрых, серая для нейтральных, чёрная для злых/u);
    assert.match(robe.text,/без доспеха.*15 \+ модификатор Ловкости/u);
    assert.match(robe.text,/Спасброски против заклинаний и других магических эффектов совершаются с преимуществом/u);
    assert.match(robe.text,/СЛ спасброска.*бонус к атакам заклинаниями увеличиваются на 2/u);
    assert.deepEqual(robe.links.map(id=>lookup(id).name.en),['Attunement','Wearing and Wielding Items']);
    for(const q of [robe.name.ru,robe.name.en]){
      const result = store.catalog.search(new URLSearchParams({q,kind:'item',rarity:'legendary',attunement:'true'}));
      assert.deepEqual(result.entries.map(row=>row.id),[robe.id]);
    }
    assert.deepEqual(store.read(),before);
    store.addInventory({mutationId:randomUUID(),expectedRevision:before.revision,
      characterId:before.context.characterId,catalogId:robe.id,quantity:1});
    const instance = store.inventory().entries.find(row=>row.catalogId===robe.id);
    assert.equal(instance.quantity,1);
    assert.equal(instance.chargeCounts,undefined);
    assert.equal(store.read().revision,before.revision+1);
    assert.deepEqual(store.read().state,before.state);
  } finally {
    store.close();
  }
});
