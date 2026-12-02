import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {bundledCatalog} from '../server/bundled-catalog.mjs';
import {openStore} from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file + '.json', import.meta.url), 'utf8'));
const records = [
  ['lamia',[325],'large',13,97,{walk:30},[16,13,15,14,15,16],'4',1100],
  ['manticore',[329,330],'large',14,68,{walk:30,fly:50},[17,16,17,7,12,8],'3',700],
  ['medusa',[330],'medium',15,127,{walk:30},[10,15,16,12,13,15],'6',2300]
].map(([slug,pages,size,armorClass,hitPoints,speed,scores,challenge,xp]) => {
  const bundle = read('srd51-' + slug);
  assert.equal(bundle.entries.length, 1);
  const abilities = Object.fromEntries(['str','dex','con','int','wis','cha'].map((key,i) => [key,scores[i]]));
  return {slug,pages,bundle,entry:bundle.entries[0],stats:{size,type:'monstrosity',
    armorClass,hitPoints,speed,abilities,challenge,xp}};
});
const checks = {
  lamia: [
    /disguise self \(любой облик гуманоида\), major image; 3 раза в день каждое — charm person, mirror image, scrying, suggestion; 1 раз в день — geas/u,
    /атакует когтями один раз.*кинжал.*Одурманивающее касание/u,
    /проклинает цель на 1 час.*спасброски Мудрости и все проверки характеристик с помехой/u,
  ],
  manticore: [
    /24 шипа.*потраченные шипы отрастают после завершения продолжительного отдыха/ui,
    /один укус и две атаки когтями либо три атаки хвостовыми шипами/u,
    /Хвостовой шип.*100\/200 футов/u,
  ],
  medusa: [
    /начинает ход в пределах 30 футов.*Телосложения СЛ 14.*Провал на 5 и более сразу.*конце своего следующего хода.*Высшее восстановление/u,
    /не застигнуто врасплох.*в начале своего хода.*до начала следующего собственного хода.*посмотрит на медузу раньше, сразу совершает спасбросок/u,
    /своё отражение.*не дальше 30 футов.*при ярком свете.*собственный взгляд/u,
  ],
};

test('lamia, manticore and medusa preserve the 2014 timings and restrictions', () => {
  for (const {slug,entry} of records) {
    for (const pattern of checks[slug]) assert.match(entry.text,pattern);
  }
});
test('each 2014 lamia, manticore and medusa card installs separately with its own source and leaves the game untouched', () => {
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
