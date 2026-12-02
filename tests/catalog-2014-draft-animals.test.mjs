import {withoutCatalogRecords} from './catalog-import-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {bundledCatalog} from '../server/bundled-catalog.mjs';
import {openStore} from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file + '.json', import.meta.url), 'utf8'));
const records = [
  ["deer",[370,371],"medium",13,4,{"walk":50},[11,16,11,2,14,5],"0",10],
  ["draft-horse",[371],"large",10,19,{"walk":40},[18,10,12,2,11,7],"1/4",50],
  ["goat",[381,382],"medium",10,4,{"walk":40},[12,10,11,2,10,5],"0",10],
  ["mule",[384],"medium",10,11,{"walk":40},[14,10,13,2,10,5],"1/8",25]
].map(([slug,pages,size,armorClass,hitPoints,speed,scores,challenge,xp]) => {
  const bundle = read('srd51-' + slug);
  assert.equal(bundle.entries.length, 1);
  const abilities = Object.fromEntries(['str','dex','con','int','wis','cha'].map((key,i) => [key,scores[i]]));
  return {slug,pages,bundle,entry:bundle.entries[0],stats:{size,type:'beast',
    armorClass,hitPoints,speed,abilities,challenge,xp}};
});
test('the 2014 draft animals preserve their specific source clauses', () => {
  assert.match(records.find(record => record.slug === "deer").entry.text, /Укус.*\+2.*5 футов.*2 \(1к4\) колющего/u);
  assert.match(records.find(record => record.slug === "draft-horse").entry.text, /Копыта.*\+6.*9 \(2к4 \+ 4\) дробящего/u);
  assert.match(records.find(record => record.slug === "goat").entry.text, /20 футов по прямой.*в тот же ход.*2 \(1к4\) дробящего.*Силы СЛ 10/u);
  assert.match(records.find(record => record.slug === "goat").entry.text, /Устойчивость.*Силы и Ловкости.*сбить его с ног/u);
  assert.match(records.find(record => record.slug === "goat").entry.text, /Таран.*\+3.*3 \(1к4 \+ 1\)/u);
  assert.match(records.find(record => record.slug === "mule").entry.text, /При расчёте грузоподъёмности мул считается Крупным/u);
  assert.match(records.find(record => record.slug === "mule").entry.text, /Копыта.*\+2.*4 \(1к4 \+ 2\) дробящего/u);
  assert.match(records.find(record => record.slug === "mule").entry.text, /Устойчивость.*Силы и Ловкости.*сбить его с ног/u);
});
test('each 2014 draft animals card installs separately with its own source and leaves the game untouched', () => {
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
