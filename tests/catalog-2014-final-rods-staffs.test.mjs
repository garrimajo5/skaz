import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {bundledCatalog} from '../server/bundled-catalog.mjs';
import {openStore} from '../server/store.mjs';

const read = slug => JSON.parse(readFileSync(new URL('../catalog/srd51-' + slug + '.json', import.meta.url), 'utf8'));
const records = [
  ['staff-of-power', [243,244], 'staff', 'very-rare', 20],
  ['staff-of-the-magi', [244,245], 'staff', 'legendary', 50],
  ['staff-of-thunder-and-lightning', [245,246], 'staff', 'very-rare', undefined],
  ['rod-of-lordly-might', [240], 'rod', 'legendary', undefined],
];
const packs = records.map(([slug]) => read(slug));

test('SRD 2014 final staffs distinguish the charges, spell versions and independent daily uses', () => {
  const [power,magi,thunder,rod] = packs.map(pack => pack.entries[0]);
  assert.match(power.text,/20 зарядов.*2к8 \+ 4.*На 1 остаётся только бонус \+2.*На 20.*1к8 \+ 2/u);
  assert.match(power.text,/Попав рукопашной атакой.*1 заряд.*1к6 урона силовым полем/u);
  assert.match(power.text,/Держа посох.*действием.*свою СЛ и бонус атаки заклинанием.*«Огненный шар» — 5 \(5-й круг\).*«Молния» — 5 \(5-й круг\)/u);
  assert.match(magi.text,/50 зарядов.*4к6 \+ 2.*На 20.*1к12 \+ 1/u);
  assert.match(magi.text,/с преимуществом.*заклинание, нацеленное только на тебя.*реакцией.*превышает 50.*карающем ударе/u);
  assert.match(magi.text,/«Огненный шар» — 7 \(7-й круг\).*«Молния» — 7 \(7-й круг\)/u);
  assert.match(magi.text,/Действием без расхода зарядов.*«Волшебный замок».*«Защита от добра и зла»/u);
  for(const entry of [power,magi]){
    assert.match(entry.text,/Действием сломай/u);
    assert.match(entry.text,/сферу радиусом 30 футов.*50%.*16 × оставшиеся заряды/u);
    assert.match(entry.text,/Ловкости СЛ 17.*8 × заряды.*6 × заряды.*4 × заряды.*При успехе урон сокращается вдвое/u);
  }
  assert.match(thunder.text,/пяти свойств.*раз до следующего рассвета/u);
  assert.match(thunder.text,/120 футов в длину и 5 футов в ширину.*Ловкости СЛ 17.*9к6.*половину при успехе/u);
  assert.match(thunder.text,/600 футов.*другие существа в пределах 60 футов.*Телосложения СЛ 17.*2к6.*1 минуту/u);
  assert.match(thunder.text,/Одним действием.*«Удар молнии» и «Раскат грома» вместе.*только применение «Грома и молнии»/u);
  assert.match(rod.text,/«Язык пламени». Вид меча выбираешь ты/u);
  assert.match(rod.text,/Шесть кнопок.*Бонусным действием.*Повторное нажатие той же кнопки возвращает обычную форму/u);
  assert.match(rod.text,/50 футов.*один шип.*три крюка.*3 дюйма.*шагом в 1 фут.*4 000 фунтов/u);
  assert.match(rod.text,/Ручной таран даёт \+10.*других преград/u);
  assert.match(rod.text,/Телосложения СЛ 17.*4к6 некротического урона.*половину нанесённого/u);
  assert.match(rod.text,/Силы СЛ 17.*на 1 минуту.*в конце каждого своего хода/u);
  assert.match(rod.text,/Мудрости СЛ 17.*в пределах 30 футов.*1 минуту.*в конце каждого своего хода/u);
  assert.equal(rod.item.charges,undefined);
  assert.equal(thunder.item.charges,undefined);
});

test('the SRD 2014 item indexes match the bundle and the four records stay separately importable', () => {
  const store = openStore(':memory:');
  try {
    const {bundle} = bundledCatalog();
    for(const name of ['rod-staff-inventory','ring-wand-inventory']){
      for(const {itemType,entries} of read(name).sections){
        const actual = bundle.entries.filter(entry => entry.item?.type===itemType);
        assert.deepEqual(actual.map(entry=>entry.id).sort(),entries.map(row=>row.id).sort(),itemType);
      }
    }
    const ids = new Set(packs.map(pack => pack.entries[0].id));
    store.catalog.importEntries({...bundle,entries:bundle.entries.filter(entry=>!ids.has(entry.id))},{apply:true});
    const before = store.read();
    const history = store.history();
    const preview = store.catalog.previewBundled();
    assert.equal(preview.added,packs.length);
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
      assert.deepEqual(store.catalog.lookup(query).related.map(row=>row.id).sort(),entry.links.toSorted());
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
