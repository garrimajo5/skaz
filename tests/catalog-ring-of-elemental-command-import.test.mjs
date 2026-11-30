import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {openStore} from '../server/store.mjs';
import {bundledCatalog} from '../server/bundled-catalog.mjs';

const read = suffix => JSON.parse(readFileSync(new URL('../catalog/srd51-ring-of-elemental-command'+suffix+'.json',import.meta.url),'utf8'));
const pack = read('');
const source = read('.coverage');
const [ring] = pack.entries;

test('the elemental command ring remains one 2014 card with four distinct planes',()=>{
  assert.equal(ring.ruleset,'5e-2014');
  assert.deepEqual(ring.item,{
    type:'ring',rarity:'legendary',attunement:true,
    charges:{max:5,recharge:'На рассвете восстанавливает 1к4 + 1 потраченных зарядов.'},
  });
  assert.equal(ring.source.usage,'cc-by-4.0');
  assert.equal(ring.source.url,source.sourceUrl+'#page=235');
  assert.deepEqual(source.entries,[{id:ring.id,nameEn:ring.name.en,pages:[235,236]}]);

  const paragraphs = ring.text.split('\n\n');
  const [general,air,earth,fire,water] = paragraphs;
  assert.match(general,/один из четырёх.*с преимуществом.*с помехой.*За 2 заряда.*элементаля соответствующей стихии.*— 17/u);
  for(const [paragraph,heading,language,condition] of [
    [air,'Воздух','ауранском','элементаля воздуха'],
    [earth,'Земля','терранском','элементаля земли'],
    [fire,'Огонь','игнанском','элементаля огня'],
    [water,'Вода','акванском','элементаля воды'],
  ]){
    assert.ok(paragraph.startsWith(heading+'. '));
    assert.ok(paragraph.includes(language));
    assert.ok(paragraph.includes('поможешь убить '+condition+', пока настроен на кольцо'));
  }
  assert.match(air,/60 футов за раунд без урона.*электричеством.*возможность зависать.*«Цепная молния» \(3 заряда\), «Порыв ветра» \(2\) и «Стена ветров» \(1\)/u);
  assert.match(earth,/из обломков, камней или земли.*кислотой.*сквозь твёрдую землю и камень.*которое ты занимал последним.*«Изменение формы камня» \(2 заряда\), «Каменная кожа» \(3\) и «Каменная стена» \(3\)/u);
  assert.match(fire,/сопротивление урону огнём.*иммунитет к урону огнём.*«Огненные ладони» \(1 заряд\), «Огненный шар» \(2\) и «Огненная стена» \(3\)/u);
  assert.match(water,/поверхности жидкости.*дышать под водой.*скорость плавания.*«Сотворение или уничтожение воды» \(1 заряд\), «Власть над водами» \(3\), «Град» \(2\) и «Ледяная стена» \(3\)/u);
});

test('inventory charges are unknown on add and remain explicit manual entries',()=>{
  const store = openStore(':memory:');
  try{
    const bundle = bundledCatalog().bundle;
    const prior = {...bundle,entries:bundle.entries.filter(entry=>entry.id!==ring.id)};
    store.catalog.importEntries(prior,{apply:true});
    const before = store.read();
    const lookup = id=>store.catalog.lookup(new URLSearchParams({id})).entry;
    const update = store.catalog.previewBundled();
    assert.equal(update.added,1);
    assert.equal(update.unchanged,prior.entries.length);
    assert.equal(store.catalog.importEntries(pack).added,1);
    assert.throws(()=>lookup(ring.id),{status:404});
    assert.equal(store.catalog.importEntries(pack,{apply:true}).added,1);
    assert.equal(store.catalog.importEntries(pack,{apply:true}).unchanged,1);
    assert.equal(store.catalog.installBundled({version:update.version}).added,0);
    assert.deepEqual(store.read(),before);
    const card = lookup(ring.id);
    const related = card.links.map(lookup);
    assert.equal(related.filter(entry=>entry.kind==='spell').length,14);
    assert.deepEqual(related.filter(entry=>entry.kind==='monster').map(entry=>entry.name.en),
      ['Air Elemental','Earth Elemental','Fire Elemental','Water Elemental']);
    for(const name of [card.name.ru,card.name.en]){
      const results = store.catalog.search(new URLSearchParams({q:name,kind:'item',rarity:'legendary',attunement:'true'}));
      assert.deepEqual(results.entries.map(entry=>entry.id),[card.id]);
    }

    const command = fields=>({
      mutationId:randomUUID(),expectedRevision:store.read().revision,
      characterId:before.context.characterId,catalogId:card.id,...fields,
    });
    const instance = ()=>store.inventory().entries.find(row=>row.catalogId===card.id);
    store.addInventory(command({quantity:1}));
    assert.equal(instance().chargeCounts,undefined);
    store.changeCharges(command({unit:0,operation:'set',amount:5}));
    store.changeCharges(command({unit:0,operation:'spend',amount:2}));
    assert.deepEqual(instance().chargeCounts,[3]);
    store.changeCharges(command({unit:0,operation:'set',amount:6}));
    assert.deepEqual(instance().chargeCounts,[6]);
    assert.deepEqual(store.read().state,before.state);
  }finally{
    store.close();
  }
});
