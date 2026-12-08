import {withoutCatalogRecords} from './catalog-import-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {bundledCatalog} from '../server/bundled-catalog.mjs';
import {openStore} from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file + '.json', import.meta.url), 'utf8'));
const records = [
  ["giant-ape",[373],"huge",12,157,{"walk":40,"climb":40},[23,14,18,7,12,7],"7",2900],
  ["mammoth",[384],"huge",13,126,{"walk":40},[24,9,21,3,11,6],"6",2300],
  ["saber-toothed-tiger",[388],"large",12,52,{"walk":40},[18,14,15,3,12,8],"2",450],
  ["tiger",[391,392],"large",12,37,{"walk":40},[17,15,14,3,12,8],"1",200],
  ["stirge",[349],"tiny",14,2,{"walk":10,"fly":40},[4,16,11,2,8,6],"1/8",25]
].map(([slug,pages,size,armorClass,hitPoints,speed,scores,challenge,xp]) => {
  const bundle = read('srd51-' + slug);
  assert.equal(bundle.entries.length, 1);
  const abilities = Object.fromEntries(['str','dex','con','int','wis','cha'].map((key,i) => [key,scores[i]]));
  return {slug,pages,bundle,entry:bundle.entries[0],stats:{size,type:'beast',
    armorClass,hitPoints,speed,abilities,challenge,xp}};
});
test('the 2014 final base beasts preserve their specific source clauses', () => {
  assert.match(records.find(record => record.slug === "giant-ape").entry.text, /Мультиатака.*две атаки кулаком/u);
  assert.match(records.find(record => record.slug === "giant-ape").entry.text, /Кулак.*\+9.*10 футов.*22 \(3к10 \+ 6\)/u);
  assert.match(records.find(record => record.slug === "giant-ape").entry.text, /Камень.*\+9.*50\/100 футов.*30 \(7к6 \+ 6\)/u);
  assert.match(records.find(record => record.slug === "mammoth").entry.text, /20 футов по прямой.*в тот же ход.*Силы СЛ 18.*цель ничком.*бонусным действием/iu);
  assert.match(records.find(record => record.slug === "mammoth").entry.text, /Топот.*5 футов, одно сбитое с ног существо.*29 \(4к10 \+ 7\)/u);
  assert.match(records.find(record => record.slug === "saber-toothed-tiger").entry.text, /Силы СЛ 14.*цель ничком.*бонусным действием/iu);
  assert.match(records.find(record => record.slug === "saber-toothed-tiger").entry.text, /10 \(1к10 \+ 5\)/u);
  assert.match(records.find(record => record.slug === "saber-toothed-tiger").entry.text, /12 \(2к6 \+ 5\)/u);
  assert.match(records.find(record => record.slug === "tiger").entry.text, /Силы СЛ 13.*цель ничком.*бонусным действием/iu);
  assert.match(records.find(record => record.slug === "tiger").entry.text, /8 \(1к10 \+ 3\)/u);
  assert.match(records.find(record => record.slug === "tiger").entry.text, /7 \(1к8 \+ 3\)/u);
  assert.match(records.find(record => record.slug === "stirge").entry.text, /При попадании 5 \(1к4 \+ 3\) колющего урона.*прикрепляется/u);
  assert.match(records.find(record => record.slug === "stirge").entry.text, /Пока кровопийца прикреплён, он не атакует.*в начале каждого хода кровопийцы цель теряет 5 \(1к4 \+ 3\) хитов/u);
  assert.match(records.find(record => record.slug === "stirge").entry.text, /5 футов своего перемещения.*10 хитов или она погибла.*в том числе цель.*действием отсоединить/u);
});
test('each 2014 final base beasts card installs separately with its own source and leaves the game untouched', () => {
  const store = openStore(':memory:');
  try {
    const {bundle} = bundledCatalog();
    const {entries: prior} = read('history/2026-12-08/woodland-and-animal-forms-prior');
    const animals = prior.find(entry => entry.id === 'srd51:2014:spell:conjure-animals');
    const historicalBundle = {...bundle, entries:bundle.entries.map(entry => entry.id === animals.id ? animals : entry)};
    const {baseline, dependents} = withoutCatalogRecords(historicalBundle, records.map(({entry}) => entry));
    store.catalog.importEntries(baseline, {apply:true});
    const before = store.read();
    const history = store.history();
    const preview = store.catalog.previewBundled();
    assert.equal(preview.added, records.length + dependents.length);
    assert.equal(preview.updated, 1);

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

    const installed = store.catalog.installBundled({version:preview.version});
    assert.equal(installed.added, dependents.length);
    assert.equal(installed.updated, 1);
    const updated = store.catalog.lookup(new URLSearchParams({id:animals.id}));
    assert.ok(updated.related.some(card => card.id === 'srd51:2014:monster:saber-toothed-tiger'));
    assert.deepEqual(store.read(), before);
    assert.deepEqual(store.history(), history);
  } finally {
    store.close();
  }
});
