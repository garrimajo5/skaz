import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {bundledCatalog} from '../server/bundled-catalog.mjs';
import {openStore} from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file + '.json', import.meta.url), 'utf8'));
const records = [
  ['purple-worm',[340,341],'gargantuan',18,247,{walk:50,burrow:30},[28,7,22,1,8,4],'15',13000],
  ['remorhaz',[341,342],'huge',17,195,{walk:30,burrow:20},[24,13,21,4,10,5],'11',7200]
].map(([slug,pages,size,armorClass,hitPoints,speed,scores,challenge,xp]) => {
  const bundle = read('srd51-' + slug);
  assert.equal(bundle.entries.length, 1);
  const abilities = Object.fromEntries(['str','dex','con','int','wis','cha'].map((key,i) => [key,scores[i]]));
  return {slug,pages,bundle,entry:bundle.entries[0],stats:{size,type:'monstrosity',
    armorClass,hitPoints,speed,abilities,challenge,xp}};
});
const checks = {
  'purple-worm': [
    /половиной скорости копания.*диаметром 10 футов/u,
    /Укус.*\+14 к попаданию.*Большое или меньшее.*Ловкости СЛ 19/u,
    /30 или более урона за один ход.*в конце этого хода.*Телосложения СЛ 21.*всех проглоченных.*20 футов перемещения/u,
    /Жало.*\+14 к попаданию.*Телосложения СЛ 19.*42 \(12к6\).*половину/u,
  ],
  'remorhaz': [
    /Нагретое тело.*касается ремораза или попадает по нему рукопашной атакой с расстояния не более 5 футов/u,
    /Укус.*СЛ высвобождения 17.*не может укусить другую цель/u,
    /Проглотить.*схваченное им Среднее или меньшее.*При попадании.*захват заканчивается/u,
    /30 или более урона за один ход.*в конце этого хода.*Телосложения СЛ 15.*всех проглоченных.*15 футов перемещения/u,
  ],
};

test('purple worm and remorhaz keep distinct 2014 swallow conditions and the worm erratum', () => {
  for (const {slug,entry} of records) {
    for (const pattern of checks[slug]) assert.match(entry.text,pattern);
  }

  const worm = records[0].entry;
  assert.equal((worm.text.match(/\+14 к попаданию/gu) ?? []).length,2);
  assert.match(worm.text,/эррата Monster Manual редакции 2014.*прежнее значение \+9/u);
});
test('each 2014 purple worm and remorhaz card installs separately with its own source and leaves the game untouched', () => {
  const store = openStore(':memory:');
  try {
    const {bundle} = bundledCatalog();
    const ids = new Set(records.map(({entry}) => entry.id));
    const baseline = {...bundle,entries:bundle.entries.filter(entry => !ids.has(entry.id))};
    store.catalog.importEntries(baseline, {apply:true});
    const before = store.read();
    const history = store.history();
    const preview = store.catalog.previewBundled();
    assert.equal(preview.added, 2);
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
