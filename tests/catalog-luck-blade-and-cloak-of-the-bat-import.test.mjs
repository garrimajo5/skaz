import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {openStore} from '../server/store.mjs';
import {bundledCatalog} from '../server/bundled-catalog.mjs';

const read=suffix=>JSON.parse(readFileSync(new URL('../catalog/srd51-luck-blade-and-cloak-of-the-bat'+suffix+'.json',import.meta.url),'utf8'));
const bundle=read('');
const source=read('.coverage');
const [blade,cloak]=bundle.entries;
const command=(store,fields)=>({mutationId:randomUUID(),expectedRevision:store.read().revision,...fields});

test('the 2014 cards preserve the blade’s daily limits and both cloak powers',()=>{
  assert.equal(source.expectedSubsetCount,bundle.entries.length);
  assert.deepEqual(source.entries,[{id:blade.id,nameEn:blade.name.en,pages:[229]},{id:cloak.id,nameEn:cloak.name.en,pages:[214]}]);
  for(const [entry,page] of [[blade,229],[cloak,214]]){
    assert.equal(entry.ruleset,'5e-2014');
    assert.equal(entry.source.usage,'cc-by-4.0');
    assert.equal(entry.source.url,source.sourceUrl+'#page='+page);
  }
  assert.equal(blade.item.attunement,true);
  assert.equal(blade.item.charges.max,3);
  assert.match(blade.text,/любой меч.*Броски атаки и урона этим мечом получают \+1.*пока меч при тебе.*\+1 к спасброскам/iu);
  const [, ,luck,wish]=blade.text.split('\n');
  assert.match(luck,/без действия перебросить.*бросок атаки, проверку характеристики или спасбросок.*Используй новый результат.*до следующего рассвета/u);
  assert.match(wish,/1к4 − 1 заряда.*держишь меч, действием потрать 1 заряд.*«Желание».*очередного рассвета.*теряет свойство.*Рассвет не восполняет/u);
  assert.deepEqual(blade.links,['srd51:2014:mechanic:attunement','srd51:2014:spell:wish']);
  assert.deepEqual(cloak.item,{type:'wondrous',rarity:'rare',attunement:true});
  assert.match(cloak.text,/проверки Ловкости \(Скрытность\) с преимуществом/u);
  assert.match(cloak.text,/держась обеими руками за края плаща.*40 футов.*отпустишь край или покинешь область тусклого света или темноты.*скорость полёта пропадает/u);
  assert.match(cloak.text,/действием можешь наложить на себя «Превращение».*летучей мыши.*Интеллекта, Мудрости и Харизмы.*следующего рассвета/u);
  assert.deepEqual(cloak.links,['srd51:2014:mechanic:attunement','srd51:2014:spell:polymorph','srd51:2014:monster:bat']);
});

test('the new package adds two unique cards and leaves a blade with zero charges after transfer',()=>{
  const store=openStore(':memory:'),restored=openStore(':memory:');
  try{
    const full=bundledCatalog().bundle;
    const ids=new Set(bundle.entries.map(entry=>entry.id));
    const prior={...full,entries:full.entries.filter(entry=>!ids.has(entry.id))};
    store.catalog.importEntries(prior,{apply:true});
    const before=store.read();
    const update=store.catalog.previewBundled();
    assert.equal(update.added,2);
    assert.equal(update.unchanged,prior.entries.length);
    assert.equal(store.catalog.importEntries(bundle).added,2);
    assert.throws(()=>store.catalog.lookup(new URLSearchParams({id:blade.id})),{status:404});
    assert.equal(store.catalog.importEntries(bundle,{apply:true}).added,2);
    assert.equal(store.catalog.importEntries(bundle,{apply:true}).unchanged,2);
    assert.equal(store.catalog.installBundled({version:update.version}).added,0);
    assert.deepEqual(store.read(),before);
    const inventory=(source,id)=>source.inventory().entries.find(row=>row.catalogId===id);
    const target=(entry,extra={})=>command(store,{characterId:before.context.characterId,catalogId:entry.id,...extra});
    for(const entry of bundle.entries){
      for(const q of [entry.name.ru,entry.name.en]){
        const results=store.catalog.search(new URLSearchParams({q,kind:'item',attunement:String(entry.item.attunement)}));
        assert.deepEqual(results.entries.map(row=>row.id),[entry.id]);
      }
      store.addInventory(target(entry,{quantity:1}));
      assert.equal(inventory(store,entry.id).chargeCounts,undefined);
    }
    const preCharges=store.read();
    assert.throws(()=>store.changeCharges(target(cloak,{unit:0,operation:'set',amount:1})),{status:422});
    assert.throws(()=>store.changeCharges(target(blade,{unit:0,operation:'spend',amount:1})),{status:422});
    assert.deepEqual(store.read(),preCharges);
    store.changeCharges(target(blade,{unit:0,operation:'set',amount:1}));
    const spend=target(blade,{unit:0,operation:'spend',amount:1});
    store.changeCharges(spend);
    assert.equal(store.changeCharges(spend).replayed,true);
    assert.deepEqual(inventory(store,blade.id).chargeCounts,[0]);
    assert.equal(inventory(store,cloak.id).chargeCounts,undefined);
    assert.deepEqual(store.read().state,before.state);
    const file=store.exportActive(15);
    restored.importActive(command(restored,{destination:'new-campaign',file}));
    assert.deepEqual(inventory(restored,blade.id).chargeCounts,[0]);
    assert.equal(inventory(restored,cloak.id).chargeCounts,undefined);
  }finally{
    store.close();
    restored.close();
  }
});
