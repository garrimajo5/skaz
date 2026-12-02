import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {bundledCatalog} from '../server/bundled-catalog.mjs';
import {openStore} from '../server/store.mjs';

const read = slug => JSON.parse(readFileSync(new URL('../catalog/srd51-' + slug + '.json', import.meta.url), 'utf8'));
const records = [
  ['staff-of-charming',243,'staff','rare',10,'Бард, жрец, друид, чародей, колдун или волшебник',true],
  ['staff-of-frost',243,'staff','very-rare',10,'Друид, чародей, колдун или волшебник',true],
  ['rod-of-alertness',240,'rod','very-rare',undefined,undefined,true],
  ['staff-of-healing',243,'staff','rare',10,'Бард, жрец или друид',true],
  ['staff-of-the-python',245,'staff','uncommon',undefined,'Жрец, друид или колдун',true],
  ['rod-of-security',241,'rod','very-rare',undefined,undefined,false],
];
const bundles = records.map(([slug]) => read(slug));

test('2014 staffs and rods retain distinct spell costs, activation, return and reaction conditions', () => {
  const [charming,frost,alertness,healing,python,security] = bundles.map(file => file.entries[0]);
  assert.match(charming.text,/действием потратить 1 заряд.*«Очарование личности».*«Приказ».*«Понимание языков».*свою СЛ/u);
  assert.match(charming.text,/провале спасброска.*нацеленного только на тебя.*заменить провал успехом.*со следующего рассвета/u);
  assert.match(charming.text,/При успехе такого спасброска, в том числе с помощью посоха.*реакцией потратить 1 заряд.*против исходного заклинателя/u);
  assert.match(charming.text,/1к8 \+ 2.*последнего заряда.*На 1 посох становится немагическим/u);
  assert.match(frost.text,/Пока держишь посох, имеешь сопротивление урону холодом/u);
  assert.match(frost.text,/Держа посох, можешь действием потратить.*«Конус холода» — 5.*«Туманное облако» — 1.*«Град» — 4.*«Ледяная стена» — 4/u);
  assert.match(frost.text,/1к6 \+ 4.*На 1 посох превращается в воду и уничтожается/u);
  assert.match(alertness.text,/держишь его, бросаешь инициативу и проверки Мудрости.*с преимуществом/u);
  assert.match(alertness.text,/яркий свет на 60 футов и тусклый ещё на 60.*дружественные тебе существа.*\+1 к КД и спасброскам.*невидимых враждебных существ, тоже находящихся в ярком свете/u);
  assert.match(alertness.text,/10 минут.*действием вынимает жезл.*со следующего рассвета/u);
  assert.match(healing.text,/действием потратить заряды.*своей СЛ и модификатором.*1 заряд за круг заклинания, максимум 4-й круг.*восстановление» — 2.*ран» — 5/u);
  assert.match(healing.text,/1к6 \+ 4.*На 1 посох навсегда исчезает/u);
  assert.match(python.text,/Действием произнеси командное слово.*на землю в пределах 10 футов.*ходит по собственной инициативе/u);
  assert.match(python.text,/в пределах 60 футов и ты не недееспособен, в свой ход можешь мысленно приказать/u);
  assert.match(python.text,/Бонусным действием.*в пространстве, которое занимала змея.*восстанавливает их полностью.*При 0 хитов.*уничтожается/u);
  assert.ok(python.links.includes('srd51:2014:monster:giant-constrictor-snake'));
  assert.match(security.text,/действием перенеси себя и до 199 других согласных существ, которых видишь/u);
  assert.match(security.text,/За каждый час каждый посетитель восстанавливает хиты так, как если бы потратил одну Кость Хитов.*Посетители не стареют/u);
  assert.match(security.text,/200 дней, разделённые на число присутствующих существ с округлением вниз.*действием все возвращаются.*при активации.*ближайшие свободные места.*через 10 дней/u);
});

test('six more 2014 items import separately and inventory starts with unknown charge counts', () => {
  const store = openStore(':memory:');
  try {
    const {bundle} = bundledCatalog();
    const ids = new Set(bundles.map(file => file.entries[0].id));
    const baseline = {...bundle,entries:bundle.entries.filter(entry => !ids.has(entry.id))};
    store.catalog.importEntries(baseline, {apply:true});
    const before = store.read();
    const history = store.history();
    const preview = store.catalog.previewBundled();
    assert.equal(preview.added, 6);
    for(const [index,[slug,page,type,rarity,max,requirement,attunement]] of records.entries()){
      const card = bundles[index], entry = card.entries[0];
      assert.equal(entry.id,'srd51:2014:item:'+slug);
      assert.match(entry.source.url,new RegExp('#page='+page+'$'));
      const pages=read(slug+'.coverage').entries[0].pages;
      assert.deepEqual(pages,[page]);
      assert.equal(entry.source.usage,'cc-by-4.0');
      assert.deepEqual([entry.item.type,entry.item.rarity,entry.item.attunement,entry.item.charges?.max,entry.item.attunementRequirement],
        [type,rarity,attunement,max,requirement]);
      assert.equal(store.catalog.importEntries(card).added,1);
      assert.equal(store.catalog.importEntries(card,{apply:true}).added,1);
      assert.equal(store.catalog.importEntries(card,{apply:true}).unchanged,1);
      const query=new URLSearchParams({kind:'item',itemType:type,attunement:String(attunement)});
      assert.ok(store.catalog.search(query).entries.some(row=>row.id===entry.id));
    }
    assert.equal(store.catalog.installBundled({version:preview.version}).added,0);
    assert.deepEqual(store.read(),before);
    assert.deepEqual(store.history(),history);
    for(const {entries:[entry]} of bundles){
      const game = store.read();
      store.addInventory({mutationId:randomUUID(),expectedRevision:game.revision,characterId:game.context.characterId,catalogId:entry.id,quantity:1});
      const row = store.inventory().entries.find(item => item.catalogId===entry.id);
      assert.equal(row.quantity,1);
      assert.equal(row.chargeCounts,undefined);
    }
    const after=store.read();
    assert.equal(after.state.hp,before.state.hp);
    assert.deepEqual(after.state.slots,before.state.slots);
  } finally {store.close();}
});
