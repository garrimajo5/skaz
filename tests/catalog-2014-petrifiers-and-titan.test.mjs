import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {bundledCatalog} from '../server/bundled-catalog.mjs';
import {openStore} from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file + '.json', import.meta.url), 'utf8'));
const records = [
  ['gorgon',[317,318],'large',19,114,{walk:40},[20,11,18,2,12,7],'5',1800],
  ['hydra',[323],'huge',15,172,{walk:30,swim:30},[20,12,20,2,10,7],'8',3900],
  ['kraken',[324,325],'gargantuan',18,472,{walk:20,swim:60},[30,11,25,22,18,20],'23',50000]
].map(([slug,pages,size,armorClass,hitPoints,speed,scores,challenge,xp]) => {
  const bundle = read('srd51-' + slug);
  assert.equal(bundle.entries.length, 1);
  const abilities = Object.fromEntries(['str','dex','con','int','wis','cha'].map((key,i) => [key,scores[i]]));
  return {slug,pages,bundle,entry:bundle.entries[0],stats:{size,type:'monstrosity',
    armorClass,hitPoints,speed,abilities,challenge,xp}};
});
const checks = {
  gorgon: [
    /Разбег с растаптыванием.*20 футов.*рогами в тот же ход.*Силы СЛ 16.*бонусным действием.*копытами/u,
    /Окаменяющее дыхание.*30-футовым.*Телосложения СЛ 13.*конце своего следующего хода.*Высшее восстановление/u,
  ],
  hydra: [
    /Изначально их пять/u,
    /25 урона за один ход.*В конце своего хода.*по две головы.*урон огнём.*10 хитов/u,
    /Каждая голова сверх одной.*только для провоцированной атаки/u,
    /Количество укусов равно текущему числу голов/u,
  ],
  kraken: [
    /одно проглоченное существо.*не менее 50 урона за один ход.*Телосложения СЛ 25.*всех проглоченных существ/u,
    /Десять щупалец могут удерживать по одной цели каждое/u,
    /три магические молнии.*120 футов.*Ловкости СЛ 23.*половину/u,
    /три действия.*в конце хода другого существа.*в начале хода кракена/u,
    /Щупальце или бросок \(1 действие\)[\s\S]*Гроза \(2 действия\)[\s\S]*Чернильное облако \(3 действия\).*60 футов.*Телосложения СЛ 23.*половину.*в конце следующего хода кракена/u,
  ],
};

test('gorgon, hydra and kraken preserve the 2014 triggers and costs', () => {
  for (const {slug,entry} of records) {
    for (const pattern of checks[slug]) assert.match(entry.text,pattern);
  }
});
test('each 2014 gorgon, hydra and kraken card installs separately with its own source and leaves the game untouched', () => {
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
