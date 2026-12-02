import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {bundledCatalog} from '../server/bundled-catalog.mjs';
import {openStore} from '../server/store.mjs';
import {withoutCatalogRecords} from './catalog-import-fixture.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file + '.json', import.meta.url), 'utf8'));
const spells = (...slugs) => slugs.map(slug=>'srd51:2014:spell:'+slug);
const records = [
  ['crystal-ball','very-rare',spells('scrying')],
  ['crystal-ball-of-mind-reading','legendary',spells('scrying','detect-thoughts')],
  ['crystal-ball-of-telepathy','legendary',spells('scrying','suggestion')],
  ['crystal-ball-of-true-seeing','legendary',spells('scrying')]
].map(([slug,rarity,links]) => {
  const name='srd51-'+slug, single=read(name);
  return {rarity,links,single,entry:single.entries[0],coverage:read(name+'.coverage')};
});
const [ordinary,mind,telepathy,sight]=records.map(record=>record.entry);

test('the 2014 crystal balls preserve touch-casting, identities and the separate timed benefits', () => {
  const family=read('srd51-wondrous-variants').groups.find(group=>group.heading==='Crystal Ball');
  assert.deepEqual(family.pages,[214,215]);
  assert.deepEqual(records.map(({entry,rarity})=>({id:entry.id,nameEn:entry.name.en,rarity})),family.variants);
  for(const {entry,rarity,coverage,links} of records) {
    assert.equal(entry.source.url,coverage.sourceUrl+'#page=214');
    assert.deepEqual(coverage.entries,[{id:entry.id,nameEn:entry.name.en,pages:[214,215]}]);
    assert.deepEqual(entry.links,links);
    assert.deepEqual(
      {type:entry.item.type,rarity:entry.item.rarity,attunement:entry.item.attunement},
      {type:'wondrous',rarity,attunement:true});
    assert.match(entry.text,/Касаясь его, можешь при его помощи наложить «Наблюдение» со СЛ 17/u);
    assert.doesNotMatch(entry.text,/действием наложить «Наблюдение»/ui);
  }
  assert.equal(ordinary.item.charges,undefined);
  assert.match(mind.text,/действием наложить «Обнаружение мыслей» со СЛ 17.*в пределах 30 футов от сенсора/u);
  assert.match(mind.text,/Концентрация.*не нужна.*заканчивается, если наблюдение прекращается/u);
  assert.match(telepathy.text,/телепатически.*в пределах 30 футов от сенсора.*«Внушение» со СЛ 17 на одно из них/u);
  assert.match(telepathy.text,/Концентрация.*не нужна.*заканчивается, если наблюдение прекращается/u);
  assert.match(telepathy.text,/«Внушение» через шар снова доступно на следующем рассвете/u);
  assert.deepEqual(telepathy.item.charges,{max:1,recharge:'«Внушение» через шар снова доступно на следующем рассвете.'});
  assert.match(sight.text,/истинное зрение в радиусе 120 футов с центром на сенсоре заклинания/u);
  assert.equal(mind.item.charges,undefined);
  assert.equal(sight.item.charges,undefined);
});

test('each ball imports once and transfers a manual Suggestion balance without applying a spell', () => {
  const store=openStore(':memory:');
  const restore=openStore(':memory:');
  try {
    const {bundle}=bundledCatalog();
    const {baseline,dependents}=withoutCatalogRecords(bundle,records.map(record=>record.entry));
    store.catalog.importEntries(baseline,{apply:true});
    const before=store.read(), preview=store.catalog.previewBundled();
    assert.equal(preview.added,records.length+dependents.length);
    const command=(id,change)=>({mutationId:randomUUID(),expectedRevision:store.read().revision,
      characterId:before.context.characterId,catalogId:id,...change});
    for(const {single,entry} of records) {
      assert.equal(store.catalog.importEntries(single,{apply:true}).added,1);
      assert.equal(store.catalog.importEntries(single,{apply:true}).unchanged,1);
      assert.deepEqual(store.catalog.lookup(new URLSearchParams({id:entry.id})).related.map(row=>row.id).sort(),
        entry.links.toSorted());
      store.addInventory(command(entry.id,{quantity:1}));
    }
    const charge=operation=>command(telepathy.id,{unit:0,operation,amount:1});
    assert.throws(()=>store.changeCharges(charge('spend')),{status:422});
    store.changeCharges(charge('set'));
    const spend=charge('spend');
    store.changeCharges(spend);
    assert.equal(store.changeCharges(spend).replayed,true);
    assert.deepEqual(store.inventory().entries.find(row=>row.catalogId===telepathy.id).chargeCounts,[0]);
    assert.deepEqual(store.read().state,before.state);
    assert.equal(store.catalog.installBundled({version:preview.version}).added,dependents.length);

    restore.importActive({mutationId:randomUUID(),expectedRevision:restore.read().revision,
      destination:'new-campaign',file:store.exportActive(15)});
    assert.deepEqual(restore.inventory().entries,store.inventory().entries);
  } finally {
    store.close();
    restore.close();
  }
});
