import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {bundledCatalog} from '../server/bundled-catalog.mjs';
import {openStore} from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file + '.json', import.meta.url), 'utf8'));
const records = [
  ['androsphinx',[347,348],'large',17,199,{walk:40,fly:60},[22,10,20,16,18,23],'17',18000],
  ['gynosphinx',[348],'large',17,136,{walk:40,fly:60},[18,15,16,18,18,18],'11',7200],
  ['tarrasque',[350,351],'gargantuan',25,676,{walk:40},[30,11,30,3,11,11],'30',155000]
].map(([slug,pages,size,armorClass,hitPoints,speed,scores,challenge,xp]) => {
  const bundle = read('srd51-' + slug);
  assert.equal(bundle.entries.length, 1);
  const abilities = Object.fromEntries(['str','dex','con','int','wis','cha'].map((key,i) => [key,scores[i]]));
  return {slug,pages,bundle,entry:bundle.entries[0],stats:{size,type:'monstrosity',
    armorClass,hitPoints,speed,abilities,challenge,xp}};
});
const checks = {
  'androsphinx': [
    /12-го уровня.*Мудрость.*СЛ спасброска 18.*\+10.*не требуют материальных/u,
    /Рык \(3 раза в день\).*продолжительного отдыха.*500 футов.*слышать рык/u,
    /Второй рык.*Мудрости СЛ 18.*оглохло и испугано.*парализовано.*в конце каждого/u,
    /Третий рык.*Телосложения СЛ 18.*44 \(8к10\).*падает ничком.*половину/u,
  ],
  'gynosphinx': [
    /Сопротивление дробящему, колющему и рубящему урону немагических атак/u,
    /9-го уровня.*Интеллект.*СЛ спасброска 16.*\+8.*не требуют материальных/u,
    /Телепортация \(2 действия\).*видимое свободное.*120 футов/u,
    /Заклинание \(3 действия\).*подготовленное заклинание.*тратит ячейку/u,
  ],
  'tarrasque': [
    /Отражающий панцирь.*«Волшебной стрелы».*виде линии.*броском дальнобойной атаки.*На 1–5 эффекта на тараске нет.*На 6.*отражается в заклинателя/u,
    /Ужасающее присутствие.*120 футов.*Мудрости СЛ 17.*помехой.*прямой видимости.*24 часа/u,
    /30 футов перемещения для выхода.*снаружи ничком/u,
    /одно проглоченное существо.*60 или более урона за один ход.*Телосложения СЛ 20/u,
    /Атака \(1 действие\)[\s\S]*Движение \(1 действие\)[\s\S]*Укус или проглатывание \(2 действия\)/u,
  ],
};

test('sphinxes and tarrasque retain 2014 traits, legendary actions and prepared slots', () => {
  for (const {slug,entry} of records) {
    for (const pattern of checks[slug]) assert.match(entry.text,pattern);
  }

  for (const [slug,expectedSlots] of [
    ['androsphinx',[4,3,3,3,2,1]],
    ['gynosphinx',[4,3,3,3,1]]
  ]) {
    const {entry} = records.find(record => record.slug === slug);
    const [prepared] = read('srd51-' + slug + '.coverage').spellcastingChecks;
    assert.equal(prepared.levels[0].slots,null);
    assert.deepEqual(prepared.levels.slice(1).map(row => row.slots),expectedSlots);
    assert.equal(prepared.levels.flatMap(row => row.spellIds).length,15);
    const displayedSlots = [...entry.text.matchAll(/^([1-6]) круг \(([1-4]) ячейк[аи]\)/gmu)];
    assert.deepEqual(displayedSlots.map(match => Number(match[1])),expectedSlots.map((_,index) => index+1));
    assert.deepEqual(displayedSlots.map(match => Number(match[2])),expectedSlots);
  }

  const androsphinx = records[0].entry;
  assert.ok(androsphinx.links.includes('srd51:2014:spell:heroes-feast'));
  assert.match(androsphinx.text,/heroes’ feast/u);
});

test('each 2014 androsphinx, gynosphinx and tarrasque card installs separately with its own source and leaves the game untouched', () => {
  const store = openStore(':memory:');
  try {
    const {bundle} = bundledCatalog();
    const ids = new Set(records.map(({entry}) => entry.id));
    const baseline = {...bundle,entries:bundle.entries.filter(entry => !ids.has(entry.id))};
    store.catalog.importEntries(baseline, {apply:true});
    const before = store.read();
    const history = store.history();
    const preview = store.catalog.previewBundled();
    assert.equal(preview.added, 3);
    assert.equal(preview.updated, 0);

    for (const {slug,pages,bundle:single,entry,stats} of records) {
      const coverage = read('srd51-' + slug + '.coverage');
      assert.deepEqual(coverage.entries, [{id:entry.id,nameEn:entry.name.en,pages}]);
      assert.equal(entry.source.url, coverage.sourceUrl + '#page=' + pages[0]);
      assert.equal(entry.source.usage, 'cc-by-4.0');
      assert.deepEqual(entry.monster, stats);
      assert.equal(store.catalog.importEntries(single).added, 1);
      assert.equal(store.catalog.importEntries(single, {apply:true}).added, 1);
      assert.equal(store.catalog.importEntries(single, {apply:true}).unchanged, 1);
      const card = store.catalog.lookup(new URLSearchParams({id:entry.id}));
      assert.deepEqual(card.related.map(row => row.id).sort(), entry.links.toSorted());
      const query = new URLSearchParams({kind:'monster',monsterType:'monstrosity',challenge:stats.challenge});
      assert.ok(store.catalog.search(query).entries.some(row => row.id === entry.id));
    }

    assert.equal(store.catalog.installBundled({version:preview.version}).added, 0);
    assert.deepEqual(store.read(), before);
    assert.deepEqual(store.history(), history);
  } finally {
    store.close();
  }
});
