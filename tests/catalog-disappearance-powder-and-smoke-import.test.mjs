
import test from 'node:test';
import assert from 'node:assert/strict';
import {withoutCatalogRecords} from './catalog-import-fixture.mjs';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {openStore} from '../server/store.mjs';
import {bundledCatalog} from '../server/bundled-catalog.mjs';

const read=name=>JSON.parse(readFileSync(new URL('../catalog/'+name+'.json',import.meta.url),'utf8'));
const slugs=['dust-of-disappearance','eversmoking-bottle'];
const packs=slugs.map(slug=>read('srd51-'+slug));
const [dust,bottle]=packs.map(pack=>pack.entries[0]);

test('the 2014 invisibility powder and smoke bottle preserve scope, endpoints and references',()=>{
  for(const [i,page] of [219,220].entries()){
    const pack=packs[i],source=read('srd51-'+slugs[i]+'.coverage');
    const [entry]=pack.entries;
    assert.equal(source.expectedSubsetCount,pack.entries.length);
    assert.deepEqual(source.entries,[{id:entry.id,nameEn:entry.name.en,pages:[page]}]);
    assert.deepEqual(entry.item,{type:'wondrous',rarity:'uncommon',attunement:false});
    assert.equal(entry.ruleset,'5e-2014');
    assert.equal(entry.source.usage,'cc-by-4.0');
    assert.equal(entry.source.url,source.sourceUrl+'#page='+page);
  }
  assert.match(dust.text,/одно применение/u);
  assert.match(dust.text,/Действием.*ты и все существа и предметы в пределах 10 футов.*2к4 минуты.*Один бросок длительности действует для всех/iu);
  assert.match(dust.text,/порошок расходуется, когда срабатывает магия/u);
  assert.match(dust.text,/атакует или накладывает заклинание.*только для этого существа/u);
  assert.deepEqual(dust.links,['srd51:2014:mechanic:invisible']);
  assert.match(bottle.text,/Латунная бутылка со свинцовой пробкой весит 1 фунт/u);
  assert.match(bottle.text,/Действием вынь пробку.*60 футов.*Область сильно заслонена/u);
  assert.match(bottle.text,/каждую минуту, пока бутылка открыта и находится внутри облака.*10 футов до предела 120 футов/u);
  assert.match(bottle.text,/командное слово действием.*дым рассеивается за 10 минут/u);
  assert.match(bottle.text,/11–20 миль в час.*1 минуту, сильный \(от 21 мили в час\).*1 раунд/u);
  assert.deepEqual(bottle.links,['srd51:2014:mechanic:vision-light']);
});

test('each 2014 card imports once and only the chosen package of powder is removed',()=>{
  const store=openStore(':memory:'),restored=openStore(':memory:');
  try{
    const ids=new Set([dust.id,bottle.id]);
    const {bundle}=bundledCatalog();
    const {baseline, dependents} = withoutCatalogRecords(bundle, [dust, bottle]);
    store.catalog.importEntries(baseline,{apply:true});
    const before=store.read();
    const candidate=store.catalog.previewBundled();
    assert.equal(candidate.added, ids.size + dependents.length);
    assert.equal(candidate.unchanged, baseline.entries.length);
    for(const pack of packs){
      assert.equal(store.catalog.importEntries(pack).added,1);
      assert.equal(store.catalog.importEntries(pack,{apply:true}).added,1);
      assert.equal(store.catalog.importEntries(pack,{apply:true}).unchanged,1);
    }
    assert.equal(store.catalog.installBundled({version:candidate.version}).added, dependents.length);
    assert.deepEqual(store.read(),before);
    const command=(entry,quantity)=>({mutationId:randomUUID(),expectedRevision:store.read().revision,
      characterId:before.context.characterId,catalogId:entry.id,quantity});
    for(const entry of [dust,bottle]){
      for(const q of [entry.name.ru,entry.name.en]){
        const result=store.catalog.search(new URLSearchParams({q,kind:'item',rarity:'uncommon'}));
        assert.deepEqual(result.entries.map(row=>row.id),[entry.id]);
      }
      const detail=store.catalog.lookup(new URLSearchParams({id:entry.id}));
      assert.equal(detail.related[0].id,entry.links[0]);
      store.addInventory(command(entry,entry===dust?2:1));
    }
    const spend=command(dust,1);
    store.removeInventory(spend);
    assert.equal(store.removeInventory(spend).replayed,true);
    const quantities=s=>s.inventory().entries.filter(row=>ids.has(row.catalogId))
      .map(row=>[row.catalogId,row.quantity,row.chargeCounts]).sort();
    assert.deepEqual(quantities(store),[[dust.id,1,undefined],[bottle.id,1,undefined]]);
    assert.deepEqual(store.read().state,before.state);
    restored.importActive({mutationId:randomUUID(),expectedRevision:restored.read().revision,
      destination:'new-campaign',file:store.exportActive(15)});
    assert.deepEqual(quantities(restored),quantities(store));
  }finally{
    store.close();
    restored.close();
  }
});
