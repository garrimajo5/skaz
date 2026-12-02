import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {bundledCatalog} from '../server/bundled-catalog.mjs';
import {openStore} from '../server/store.mjs';
import {withoutCatalogRecords} from './catalog-import-fixture.mjs';

const read = slug => JSON.parse(readFileSync(new URL('../catalog/srd51-' + slug + '.json', import.meta.url), 'utf8'));
const records = [
  ['animated-shield', 208, 'very-rare'],
  ['arrow-catching-shield', 209, 'rare'],
  ['shield-of-missile-attraction', 242, 'rare'],
  ['spellguard-shield', 242, 'very-rare'],
];
const packs = records.map(([slug]) => read(slug));

test('SRD 2014 shields retain distinct activation, reaction and curse conditions', () => {
  const [animated,catching,attraction,spellguard] = packs.map(pack => pack.entries[0]);
  assert.match(animated.text,/Держа щит, бонусным действием произнеси командное слово.*парить в твоём пространстве.*оставляя руки свободными/u);
  assert.match(animated.text,/до 1 минуты.*бонусным действием.*недееспособным или умираешь.*в свободную руку.*либо на землю/u);
  assert.match(catching.text,/\+2 к КД против дальнобойных атак сверх обычного бонуса/u);
  assert.match(catching.text,/дальнобойная атака.*в пределах 5 футов.*можешь реакцией стать целью/u);
  assert.match(attraction.text,/Пока держишь щит.*сопротивление урону от дальнобойных атак оружием/u);
  assert.match(attraction.text,/Настройка накладывает проклятие.*сохраняется после снятия щита.*«Снятие проклятия» или подобная магия/u);
  assert.match(attraction.text,/дальнобойная атака оружием.*пределах 10 футов.*проклятие перенаправляет её на тебя/u);
  assert.match(spellguard.text,/Пока держишь щит.*с преимуществом спасброски против заклинаний и других магических эффектов/u);
  assert.match(spellguard.text,/Броски атаки заклинаниями против тебя совершаются с помехой/u);
  assert.ok(attraction.links.includes('srd51:2014:spell:remove-curse'));
});

test('each shield imports once as armor and inventory addition does not apply the shield rule', () => {
  const store = openStore(':memory:');
  try {
    const {bundle} = bundledCatalog();
    const {baseline,dependents} = withoutCatalogRecords(bundle,packs.map(pack=>pack.entries[0]));
    store.catalog.importEntries(baseline,{apply:true});
    const before = store.read();
    const history = store.history();
    const preview = store.catalog.previewBundled();
    assert.equal(preview.added,packs.length+dependents.length);
    for(const [index,[slug,page,rarity]] of records.entries()){
      const pack = packs[index], entry = pack.entries[0];
      assert.equal(entry.id,'srd51:2014:item:'+slug);
      assert.ok(entry.source.url.endsWith('#page='+page));
      assert.deepEqual(read(slug+'.coverage').entries[0].pages,[page]);
      assert.equal(entry.source.usage,'cc-by-4.0');
      assert.deepEqual(entry.item,{type:'armor',rarity,attunement:true});
      assert.equal(store.catalog.importEntries(pack).added,1);
      assert.equal(store.catalog.importEntries(pack,{apply:true}).added,1);
      assert.equal(store.catalog.importEntries(pack,{apply:true}).unchanged,1);
      const query = new URLSearchParams({kind:'item',itemType:'armor',attunement:'true'});
      assert.ok(store.catalog.search(query).entries.some(row=>row.id===entry.id));
    }
    assert.equal(store.catalog.installBundled({version:preview.version}).added,dependents.length);
    assert.deepEqual(store.read(),before);
    assert.deepEqual(store.history(),history);
    for(const {entries:[entry]} of packs){
      const game = store.read();
      store.addInventory({mutationId:randomUUID(),expectedRevision:game.revision,characterId:game.context.characterId,catalogId:entry.id,quantity:1});
      const row = store.inventory().entries.find(item => item.catalogId===entry.id);
      assert.equal(row.quantity,1);
      assert.equal(row.chargeCounts,undefined);
    }
    assert.deepEqual(store.read().state,before.state);
  } finally {store.close();}
});
