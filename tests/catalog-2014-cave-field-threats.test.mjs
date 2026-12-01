import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {bundledCatalog} from '../server/bundled-catalog.mjs';
import {openStore} from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file + '.json', import.meta.url), 'utf8'));
const records = [
  ["cockatrice",[268,269],"small",11,27,{"walk":20,"fly":40},[6,12,12,2,13,5],"1/2",100],
  ["darkmantle",[269,270],"small",11,22,{"walk":10,"fly":30},[16,12,13,2,10,5],"1/2",100],
  ["grick",[318],"medium",14,27,{"walk":30,"climb":30},[14,14,11,3,14,5],"2",450]
].map(([slug,pages,size,armorClass,hitPoints,speed,scores,challenge,xp]) => {
  const bundle = read('srd51-' + slug);
  assert.equal(bundle.entries.length, 1);
  const abilities = Object.fromEntries(['str','dex','con','int','wis','cha'].map((key,i) => [key,scores[i]]));
  return {slug,pages,bundle,entry:bundle.entries[0],stats:{size,type:'monstrosity',
    armorClass,hitPoints,speed,abilities,challenge,xp}};
});
test('the 2014 cave field threats preserve their specific source clauses', () => {
  assert.match(records.find(record => record.slug === "cockatrice").entry.text, /Укус.*\+3.*5 футов.*3 \(1к4 \+ 1\).*Телосложения СЛ 11/u);
  assert.match(records.find(record => record.slug === "cockatrice").entry.text, /первом провале.*становится опутанной.*В конце своего следующего хода.*При успехе эффект заканчивается.*при провале цель окаменевает на 24 часа/u);
  assert.match(records.find(record => record.slug === "darkmantle").entry.text, /Оглохнув, мантия не может использовать слепое зрение/u);
  assert.match(records.find(record => record.slug === "darkmantle").entry.text, /Сдавливание.*\+5.*6 \(1к6 \+ 3\).*цель не крупнее Средней.*с преимуществом.*охватывает её голову.*цель ослеплена и не может дышать/u);
  assert.match(records.find(record => record.slug === "darkmantle").entry.text, /атакует только эту цель.*скорость равна 0.*проверке Силы СЛ 13.*потратив 5 футов перемещения/u);
  assert.match(records.find(record => record.slug === "darkmantle").entry.text, /Аура тьмы \(1\/день\).*15 футов.*огибает углы.*концентрацию, до 10 минут.*2-го круга или ниже.*рассеивается/u);
  assert.match(records.find(record => record.slug === "grick").entry.text, /Сопротивление дробящему, колющему и рубящему урону от немагических атак/u);
  assert.match(records.find(record => record.slug === "grick").entry.text, /Каменный камуфляж.*Ловкости \(Скрытность\).*на каменистой местности/u);
  assert.match(records.find(record => record.slug === "grick").entry.text, /Мультиатака.*щупальцами один раз.*Если атака попала.*клювом по той же цели/u);
  assert.match(records.find(record => record.slug === "grick").entry.text, /Щупальца.*9 \(2к6 \+ 2\) рубящего/u);
  assert.match(records.find(record => record.slug === "grick").entry.text, /Клюв.*5 \(1к6 \+ 2\) колющего/u);
});
test('each 2014 cave field threats card installs separately with its own source and leaves the game untouched', () => {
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
