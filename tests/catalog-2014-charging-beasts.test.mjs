import {withoutCatalogRecords} from './catalog-import-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {bundledCatalog} from '../server/bundled-catalog.mjs';
import {openStore} from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file + '.json', import.meta.url), 'utf8'));
const records = [
  ['boar',[368,369],'medium',11,11,{walk:40},[13,11,12,2,9,5],'1/4',50],
  ['giant-boar',[373,374],'large',12,42,{walk:40},[17,10,16,2,7,5],'2',450],
  ['giant-elk',[375],'huge',14,42,{walk:60},[19,16,14,7,14,10],'2',450],
  ['giant-goat',[376],'large',11,19,{walk:40},[17,11,12,3,12,6],'1/2',100]
].map(([slug,pages,size,armorClass,hitPoints,speed,scores,challenge,xp]) => {
  const bundle = read('srd51-' + slug);
  assert.equal(bundle.entries.length, 1);
  const abilities = Object.fromEntries(['str','dex','con','int','wis','cha'].map((key,i) => [key,scores[i]]));
  return {slug,pages,bundle,entry:bundle.entries[0],stats:{size,type:'beast',
    armorClass,hitPoints,speed,abilities,challenge,xp}};
});
const [boar,giantBoar,elk,goat] = records.map(record => record.entry);

test('the 2014 charging beasts keep same-turn hits, thresholds and target restrictions', () => {
  for(const entry of [boar,giantBoar,elk,goat]) {
    assert.match(entry.text,/20 футов по прямой к цели и в тот же ход попал.*Существо при этом совершает спасбросок Силы.*При провале оно сбито с ног/u);
  }
  assert.match(boar.text,/3 \(1к6\) рубящего урона.*СЛ 11.*Неукротимость.*короткого или продолжительного отдыха.*7 или меньше.*до 0.*1 хит/su);
  assert.match(giantBoar.text,/7 \(2к6\) рубящего урона.*СЛ 13.*Неукротимость.*10 или меньше.*до 0.*1 хит/su);
  assert.match(elk.text,/7 \(2к6\) урона.*СЛ 14.*Таран.*10 футов.*Копыта.*5 футов, одно сбитое с ног существо.*22 \(4к8 \+ 4\)/su);
  assert.match(goat.text,/5 \(2к4\) дробящего урона.*СЛ 13.*Устойчивость.*спасброски Силы и Ловкости против эффектов, которые могут сбить его с ног/su);
});
test('each 2014 charging beast installs separately with its own source and leaves the game untouched', () => {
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
      const query = new URLSearchParams({kind:'monster',monsterType:'beast',challenge:stats.challenge});
      assert.ok(store.catalog.search(query).entries.some(row => row.id === entry.id));
    }

    assert.equal(store.catalog.installBundled({version:preview.version}).added, dependents.length);
    assert.deepEqual(store.read(), before);
    assert.deepEqual(store.history(), history);
  } finally {
    store.close();
  }
});
