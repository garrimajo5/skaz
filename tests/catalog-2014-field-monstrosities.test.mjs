import {withoutCatalogRecords} from './catalog-import-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {bundledCatalog} from '../server/bundled-catalog.mjs';
import {openStore} from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file + '.json', import.meta.url), 'utf8'));
const records = [
  ["bulette",[266,267],"large",17,94,{"walk":40,"burrow":40},[19,11,21,2,10,5],"5",1800],
  ["centaur",[267],"large",12,45,{"walk":50},[18,14,14,9,13,11],"2",450],
  ["chimera",[267],"large",14,114,{"walk":30,"fly":60},[19,11,19,3,14,10],"6",2300]
].map(([slug,pages,size,armorClass,hitPoints,speed,scores,challenge,xp]) => {
  const bundle = read('srd51-' + slug);
  assert.equal(bundle.entries.length, 1);
  const abilities = Object.fromEntries(['str','dex','con','int','wis','cha'].map((key,i) => [key,scores[i]]));
  return {slug,pages,bundle,entry:bundle.entries[0],stats:{size,type:'monstrosity',
    armorClass,hitPoints,speed,abilities,challenge,xp}};
});
test('the 2014 field monstrosities keep their different action conditions', () => {
  const [bulette,centaur,chimera] = records.map(record => record.entry.text);
  assert.match(bulette, /Смертоносный прыжок.*15 футов.*Силы или Ловкости СЛ 16 по выбору цели.*14 \(3к6 \+ 4\) дробящего и 14 \(3к6 \+ 4\) рубящего.*половину урона.*5 футов.*Если свободного пространства.*падает ничком/u);
  assert.match(centaur, /Разбег.*30 футов прямо к цели.*в тот же ход.*пикой.*10 \(3к6\) колющего/u);
  assert.match(centaur, /Мультиатака.*один раз пикой и один раз копытами либо два раза длинным луком/u);
  assert.match(chimera, /Мультиатака.*укусом, рогами и когтями.*заменить им укус или атаку рогами/u);
  assert.match(chimera, /Огненное дыхание \(перезарядка 5–6\).*15-футовым конусом.*Ловкости СЛ 15.*31 \(7к8\).*половину/u);
});
test('each 2014 field monstrosity installs separately with its own source and leaves the game untouched', () => {
  const store = openStore(':memory:');
  try {
    const {bundle} = bundledCatalog();
    const {baseline, dependents} = withoutCatalogRecords(bundle, records.map(({entry}) => entry));
    store.catalog.importEntries(baseline, {apply:true});
    const before = store.read();
    const history = store.history();
    const preview = store.catalog.previewBundled();
    assert.equal(preview.added, records.length + dependents.length);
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

    assert.equal(store.catalog.installBundled({version:preview.version}).added, dependents.length);
    assert.deepEqual(store.read(), before);
    assert.deepEqual(store.history(), history);
  } finally {
    store.close();
  }
});
