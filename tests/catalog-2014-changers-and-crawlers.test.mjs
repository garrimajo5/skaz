import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {bundledCatalog} from '../server/bundled-catalog.mjs';
import {openStore} from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file + '.json', import.meta.url), 'utf8'));
const records = [
  ["behir",[265,266],"huge",17,168,{"walk":50,"climb":40},[23,16,18,7,14,12],"11",7200],
  ["doppelganger",[279,280],"medium",14,52,{"walk":30},[11,18,14,11,12,14],"3",700],
  ["drider",[304],"large",19,123,{"walk":30,"climb":30},[16,16,18,13,14,12],"6",2300]
].map(([slug,pages,size,armorClass,hitPoints,speed,scores,challenge,xp]) => {
  const bundle = read('srd51-' + slug);
  assert.equal(bundle.entries.length, 1);
  const abilities = Object.fromEntries(['str','dex','con','int','wis','cha'].map((key,i) => [key,scores[i]]));
  return {slug,pages,bundle,entry:bundle.entries[0],stats:{size,type:'monstrosity',
    armorClass,hitPoints,speed,abilities,challenge,xp}};
});
test('the 2014 behir, doppelganger and drider keep their special conditions and timing', () => {
  const [behir,doppelganger,drider] = records.map(record => record.entry.text);
  assert.match(behir, /Сдавливание.*Большое или меньшее.*дробящего и.*рубящего.*СЛ высвобождения 16/u);
  assert.match(behir, /Проглотить.*уже схваченную Среднюю или меньшую цель.*захват заканчивается.*начале каждого хода бехира.*только одно существо/u);
  assert.match(behir, /хотя бы 30 урона за один ход.*СЛ 14.*10 футов.*15 футов/u);
  assert.match(doppelganger, /Засада.*в первом раунде боя.*застал врасплох/ui);
  assert.match(doppelganger, /Чтение мыслей.*60 футов.*3 футах дерева или земли.*2 футах камня.*2 дюймах металла.*свинца.*концентрация сохраняется/u);
  assert.match(drider, /Мудрость, Сл 13, без материальных компонентов.*dancing lights; 1 раз в день каждое — darkness, faerie fire/u);
  assert.match(drider, /Мультиатака.*три атаки длинным мечом либо три атаки длинным луком.*одну из этих атак может заменить укусом/ui);
});
test('each 2014 behir, doppelganger and drider card installs separately with its own source and leaves the game untouched', () => {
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
