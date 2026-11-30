import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {openStore} from '../server/store.mjs';
import {bundledCatalog} from '../server/bundled-catalog.mjs';

const read=name=>JSON.parse(readFileSync(new URL('../catalog/'+name+'.json',import.meta.url),'utf8'));
const slugs=['gem-of-brightness','gem-of-seeing'];
const packs=slugs.map(slug=>read('srd51-'+slug));
const [brightness,seeing]=packs.map(pack=>pack.entries[0]);
const gems=[brightness,seeing];

test('both gems retain their 2014 charge, targeting, duration and recovery rules',()=>{
  for(const [index,slug] of slugs.entries()){
    const entry=gems[index],coverage=read('srd51-'+slug+'.coverage');
    assert.equal(packs[index].entries.length,1);
    assert.deepEqual(coverage.entries,[{id:entry.id,nameEn:entry.name.en,pages:[223]}]);
    assert.equal(entry.source.url,coverage.sourceUrl+'#page=223');
    assert.equal(entry.source.usage,'cc-by-4.0');
    assert.equal(entry.ruleset,'5e-2014');
  }
  assert.equal(brightness.item.attunement,false);
  assert.equal(brightness.item.charges.max,50);
  assert.match(brightness.text,/держишь её, действием.*трёх командных слов/u);
  assert.match(brightness.text,/30 футов.*ещё на 30 футов.*Заряд не расходуется.*бонусным действием.*другую функцию/u);
  assert.match(brightness.text,/1 заряд.*луч.*одно видимое существо.*60 футов.*Телосложения СЛ 15.*минуту.*В конце каждого своего хода.*При успехе эффект на этой цели заканчивается/u);
  assert.match(brightness.text,/5 зарядов.*30-футовый конус.*Каждое существо.*такой же спасбросок/u);
  assert.match(brightness.text,/последнего заряда остаётся немагический самоцвет стоимостью 50 зм/u);
  assert.equal(seeing.item.attunement,true);
  assert.equal(seeing.item.charges.max,3);
  assert.match(seeing.text,/Действием.*потрать 1 заряд/u);
  assert.match(seeing.text,/10 минут.*смотришь сквозь камень.*истинное зрение.*120 футов/u);
  assert.match(seeing.item.charges.recharge,/На рассвете восстанавливаются 1к3 потраченных зарядов/u);
});

test('separate imports and v15 preserve zero without removing the gem and manual recovery for seeing',()=>{
  const store=openStore(':memory:'),restored=openStore(':memory:');
  try{
    const {bundle}=bundledCatalog();
    const ids=new Set(gems.map(entry=>entry.id));
    store.catalog.importEntries({...bundle,entries:bundle.entries.filter(entry=>!ids.has(entry.id))},{apply:true});
    const before=store.read(),update=store.catalog.previewBundled();
    assert.equal(update.added,2);
    const command=fields=>({mutationId:randomUUID(),expectedRevision:store.read().revision,
      characterId:before.context.characterId,...fields});
    const row=(target,gem)=>target.inventory().entries.find(entry=>entry.catalogId===gem.id);
    for(const [index,pack] of packs.entries()){
      const gem=gems[index];
      assert.equal(store.catalog.importEntries(pack,{apply:true}).added,1);
      assert.equal(store.catalog.importEntries(pack,{apply:true}).unchanged,1);
      store.addInventory(command({catalogId:gem.id,quantity:1}));
      assert.equal(row(store,gem).chargeCounts,undefined);
      store.changeCharges(command({catalogId:gem.id,unit:0,operation:'set',amount:1}));
      const spend=command({catalogId:gem.id,unit:0,operation:'spend',amount:1});
      store.changeCharges(spend);
      assert.equal(store.changeCharges(spend).replayed,true);
      assert.deepEqual(row(store,gem).chargeCounts,[0]);
    }
    store.changeCharges(command({catalogId:seeing.id,unit:0,operation:'recover',amount:2}));
    assert.equal(store.catalog.installBundled({version:update.version}).added,0);
    assert.deepEqual(store.read().state,before.state);
    restored.importActive({mutationId:randomUUID(),expectedRevision:restored.read().revision,
      destination:'new-campaign',file:store.exportActive(15)});
    assert.deepEqual(row(restored,brightness).chargeCounts,[0]);
    assert.equal(row(restored,brightness).quantity,1);
    assert.deepEqual(row(restored,seeing).chargeCounts,[2]);
  }finally{
    store.close();
    restored.close();
  }
});
