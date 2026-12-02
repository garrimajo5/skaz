import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {bundledCatalog} from '../server/bundled-catalog.mjs';
import {openStore} from '../server/store.mjs';

const read = slug => JSON.parse(readFileSync(new URL('../catalog/srd51-' + slug + '.json', import.meta.url), 'utf8'));
const records = [
  ['staff-of-striking',244,'staff','very-rare',10,undefined],
  ['staff-of-withering',246,'staff','rare',3,'Жрец, друид или колдун'],
  ['rod-of-rulership',240,'rod','rare',undefined,undefined],
];
const bundles = records.map(([slug]) => read(slug));

test('2014 striking, withering and rulership preserve their separate activations', () => {
  const [striking,withering,rulership] = bundles.map(file => file.entries[0]);
  assert.match(striking.text,/бонусом \+3 к броскам атаки и урона/u);
  assert.match(striking.text,/попадаешь рукопашной атакой этим посохом.*до 3 зарядов.*каждый потраченный заряд.*1к6 урона силовым полем/u);
  assert.match(striking.text,/1к6 \+ 4.*последнего заряда брось к20.*На 1 посох становится немагическим/u);
  assert.match(withering.text,/3 заряда, восстанавливает 1к3.*на рассвете/u);
  assert.match(withering.text,/потратить 1 заряд.*2к10.*Телосложения СЛ 15.*на 1 час.*проверкам и спасброскам.*Силу или Телосложение/u);
  assert.doesNotMatch(withering.text,/немагическим|уничтож/u);
  assert.match(rulership.text,/выбранных существ, которых видишь в пределах 120 футов/u);
  assert.match(rulership.text,/Мудрости СЛ 15.*на 8 часов.*доверенным лидером/u);
  assert.match(rulership.text,/ты или твои спутники.*вред.*ей приказывают.*против её природы.*со следующего рассвета/u);
});

test('three new 2014 items import separately and inventory starts with unknown charge counts', () => {
  const store = openStore(':memory:');
  try {
    const {bundle} = bundledCatalog();
    const ids = new Set(bundles.map(file => file.entries[0].id));
    const baseline = {...bundle,entries:bundle.entries.filter(entry => !ids.has(entry.id))};
    store.catalog.importEntries(baseline, {apply:true});
    const before = store.read();
    const history = store.history();
    const preview = store.catalog.previewBundled();
    assert.equal(preview.added, 3);
    for(const [index,[slug,page,type,rarity,max,requirement]] of records.entries()){
      const card = bundles[index], entry = card.entries[0];
      assert.equal(entry.id,'srd51:2014:item:'+slug);
      assert.match(entry.source.url,new RegExp('#page='+page+'$'));
      const pages=read(slug+'.coverage').entries[0].pages;
      assert.deepEqual(pages,slug==='rod-of-rulership'?[240,241]:[page]);
      assert.equal(entry.source.usage,'cc-by-4.0');
      assert.deepEqual([entry.item.type,entry.item.rarity,entry.item.attunement,entry.item.charges?.max,entry.item.attunementRequirement],
        [type,rarity,true,max,requirement]);
      assert.equal(store.catalog.importEntries(card).added,1);
      assert.equal(store.catalog.importEntries(card,{apply:true}).added,1);
      assert.equal(store.catalog.importEntries(card,{apply:true}).unchanged,1);
      const query=new URLSearchParams({kind:'item',itemType:type,attunement:'true'});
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
