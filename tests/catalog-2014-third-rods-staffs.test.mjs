import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {bundledCatalog} from '../server/bundled-catalog.mjs';
import {openStore} from '../server/store.mjs';

const read = slug => JSON.parse(readFileSync(new URL('../catalog/srd51-' + slug + '.json', import.meta.url), 'utf8'));
const records = [
  ['staff-of-swarming-insects', [244], 'staff', 'rare', 10],
  ['staff-of-the-woodlands', [245], 'staff', 'rare', 10],
  ['rod-of-absorption', [239, 240], 'rod', 'very-rare', undefined],
];
const packs = records.map(([slug]) => read(slug));

test('SRD 2014 cloud, tree form and absorption retain costs, limits and conditions', () => {
  const [swarm, woodland, rod] = packs.map(pack => pack.entries[0]);
  assert.match(swarm.text,/Держа посох.*4 заряда.*«Гигантское насекомое».*5.*«Нашествие насекомых».*своей СЛ/u);
  assert.match(swarm.text,/1 заряд.*30 футов.*10 минут.*движется вместе с тобой.*для других существ.*Ветер от 10 миль в час/u);
  assert.match(swarm.text,/последнего заряда брось к20.*На 1.*уничтожают посох/u);
  assert.match(woodland.text,/\+2 к броскам атаки и урона им.*Пока держишь посох.*\+2 к броскам атак заклинаниями/u);
  assert.match(woodland.text,/«Дружба с животными» — 1.*«Пробуждение разума» — 5.*«Дубовая кора» — 2.*«Поиск животных или растений» — 2.*«Разговор с животными» — 1.*«Разговор с растениями» — 3.*«Стена шипов» — 6.*«Бесследное передвижение».*без расхода зарядов/u);
  assert.match(woodland.text,/плодородную землю.*1 заряд.*60 футов.*диаметром 5 футов.*радиусом 20 футов.*командное слово действием.*Существа на дереве падают/u);
  assert.match(woodland.text,/На 1 он теряет свойства и становится обычным боевым посохом/u);
  assert.match(rod.text,/Держа жезл.*реакцией.*без области действия, нацеленное только на тебя/u);
  assert.match(rod.text,/до 50 уровней энергии.*Расход сохранённой энергии этот предел не восстанавливает.*оно действует как обычно/u);
  assert.match(rod.text,/общий объём поглощения за всё время и текущий запас.*вновь найденном жезле уже хранится 1к10/u);
  assert.match(rod.text,/известных или подготовленных заклинаний.*не выше максимального круга собственных ячеек заклинателя и не выше 5-го/u);
  assert.match(rod.text,/немагическим, когда больше не может поглощать энергию и оставшаяся энергия закончилась/u);
  assert.equal(rod.item.charges,undefined);
});

test('three rod and staff cards import independently and introduce no initial inventory charges', () => {
  const store = openStore(':memory:');
  try {
    const {bundle} = bundledCatalog();
    const ids = new Set(packs.map(pack => pack.entries[0].id));
    store.catalog.importEntries({...bundle,entries:bundle.entries.filter(entry => !ids.has(entry.id))}, {apply:true});
    const before = store.read();
    const history = store.history();
    const preview = store.catalog.previewBundled();
    assert.equal(preview.added, packs.length);
    for(const [index,[slug,pages,type,rarity,max]] of records.entries()){
      const pack = packs[index], entry = pack.entries[0];
      assert.equal(entry.id,'srd51:2014:item:'+slug);
      assert.ok(entry.source.url.endsWith('#page='+pages[0]));
      assert.deepEqual(read(slug+'.coverage').entries[0].pages,pages);
      assert.equal(entry.source.usage,'cc-by-4.0');
      assert.deepEqual([entry.item.type,entry.item.rarity,entry.item.attunement,entry.item.charges?.max],
        [type,rarity,true,max]);
      assert.equal(store.catalog.importEntries(pack).added,1);
      assert.equal(store.catalog.importEntries(pack,{apply:true}).added,1);
      assert.equal(store.catalog.importEntries(pack,{apply:true}).unchanged,1);
      const query = new URLSearchParams({id:entry.id});
      assert.deepEqual(store.catalog.lookup(query).related.map(row => row.id).sort(),entry.links.toSorted());
    }
    assert.equal(store.catalog.installBundled({version:preview.version}).added,0);
    assert.deepEqual(store.read(),before);
    assert.deepEqual(store.history(),history);
    for(const {entries:[entry]} of packs){
      const game = store.read();
      store.addInventory({mutationId:randomUUID(),expectedRevision:game.revision,characterId:game.context.characterId,catalogId:entry.id,quantity:1});
      const row = store.inventory().entries.find(item => item.catalogId===entry.id);
      assert.equal(row.quantity,1);
      assert.equal(row.chargeCounts,undefined);
    }
    const after = store.read();
    assert.equal(after.state.hp,before.state.hp);
    assert.deepEqual(after.state.slots,before.state.slots);
  } finally {store.close();}
});
