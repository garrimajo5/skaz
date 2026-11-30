import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {openStore} from '../server/store.mjs';
import {bundledCatalog} from '../server/bundled-catalog.mjs';

const read = name => JSON.parse(readFileSync(new URL('../catalog/'+name,import.meta.url),'utf8'));
const pack = read('srd51-dust-of-dryness.json');
const source = read('srd51-dust-of-dryness.coverage.json');
const [dust] = pack.entries;

test('2014 dust separates the pellet, its release and the saving throw for an exposed elemental',()=>{
  assert.equal(dust.ruleset,'5e-2014');
  assert.equal(dust.source.usage,'cc-by-4.0');
  assert.equal(dust.source.url,source.sourceUrl+'#page=219');
  assert.equal(source.expectedSubsetCount,pack.entries.length);
  assert.deepEqual(source.entries,[{id:dust.id,nameEn:dust.name.en,pages:[219]}]);
  assert.equal(dust.item.type,'wondrous');
  assert.equal(dust.item.rarity,'uncommon');
  assert.equal(dust.item.attunement,false);
  assert.equal(dust.item.charges.max,10);
  assert.match(dust.text,/1к6 \+ 4 щепотки/u);
  assert.match(dust.text,/Действием.*одной щепоткой.*куб воды с ребром 15 футов.*одну почти невесомую гранулу/u);
  assert.match(dust.text,/действием разбить о твёрдую поверхность.*выпускает поглощённую воду и теряет магию/u);
  assert.match(dust.text,/элементаля, состоящего преимущественно из воды.*Телосложения СЛ 13.*10к6 некротического урона, успех — половину/u);
});

test('powder imports once and keeps unknown, manually overridden and exhausted quantities distinct',()=>{
  const store=openStore(':memory:'),transfer=openStore(':memory:');
  try{
    const {bundle} = bundledCatalog();
    const previous = {...bundle,entries:bundle.entries.filter(entry=>entry.id!==dust.id)};
    store.catalog.importEntries(previous,{apply:true});
    const before=store.read();
    const update=store.catalog.previewBundled();
    assert.equal(update.added,1);
    assert.equal(update.unchanged,previous.entries.length);
    assert.equal(store.catalog.importEntries(pack).added,1);
    assert.equal(store.catalog.importEntries(pack,{apply:true}).added,1);
    assert.equal(store.catalog.importEntries(pack,{apply:true}).unchanged,1);
    assert.equal(store.catalog.installBundled({version:update.version}).added,0);
    for(const q of [dust.name.ru,dust.name.en]){
      const result=store.catalog.search(new URLSearchParams({q,kind:'item',rarity:'uncommon'}));
      assert.deepEqual(result.entries.map(entry=>entry.id),[dust.id]);
    }
    const itemFrom=s=>s.inventory().entries.find(row=>row.catalogId===dust.id);
    const payload=fields=>({mutationId:randomUUID(),expectedRevision:store.read().revision,
      characterId:before.context.characterId,catalogId:dust.id,...fields});
    store.addInventory(payload({quantity:1}));
    assert.equal(itemFrom(store).chargeCounts,undefined);
    assert.throws(()=>store.changeCharges(payload({unit:0,operation:'spend',amount:1})),{status:422});
    store.changeCharges(payload({unit:0,operation:'set',amount:11}));
    assert.deepEqual(itemFrom(store).chargeCounts,[11]);
    store.changeCharges(payload({unit:0,operation:'set',amount:1}));
    const spend=payload({unit:0,operation:'spend',amount:1});
    store.changeCharges(spend);
    assert.equal(store.changeCharges(spend).replayed,true);
    assert.deepEqual(itemFrom(store).chargeCounts,[0]);
    assert.deepEqual(store.read().state,before.state);
    transfer.importActive({mutationId:randomUUID(),expectedRevision:transfer.read().revision,
      destination:'new-campaign',file:store.exportActive(15)});
    assert.deepEqual(itemFrom(transfer).chargeCounts,[0]);
  }finally{
    store.close();
    transfer.close();
  }
});
