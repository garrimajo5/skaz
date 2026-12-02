import {withoutCatalogRecords} from './catalog-import-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {bundledCatalog} from '../server/bundled-catalog.mjs';
import {openStore} from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file + '.json', import.meta.url), 'utf8'));
const records = [
  ["giant-hyena",[376,377],"large",12,45,{"walk":50},[16,14,14,2,12,7],"1",200],
  ["hyena",[382],"medium",11,5,{"walk":50},[11,13,12,2,12,5],"0",10],
  ["lion",[383],"large",12,26,{"walk":50},[17,15,13,3,12,8],"1",200],
  ["panther",[385],"medium",12,13,{"walk":50,"climb":40},[14,15,10,3,14,7],"1/4",50]
].map(([slug,pages,size,armorClass,hitPoints,speed,scores,challenge,xp]) => {
  const bundle = read('srd51-' + slug);
  assert.equal(bundle.entries.length, 1);
  const abilities = Object.fromEntries(['str','dex','con','int','wis','cha'].map((key,i) => [key,scores[i]]));
  return {slug,pages,bundle,entry:bundle.entries[0],stats:{size,type:'beast',
    armorClass,hitPoints,speed,abilities,challenge,xp}};
});
test('the 2014 predators preserve their specific source clauses', () => {
  assert.match(records.find(record => record.slug === "giant-hyena").entry.text, /в свой ход рукопашной атакой снижает хиты существа до 0.*бонусным действием.*до половины своей скорости и совершить укус/u);
  assert.match(records.find(record => record.slug === "giant-hyena").entry.text, /Укус.*\+5.*10 \(2к6 \+ 3\)/u);
  assert.match(records.find(record => record.slug === "hyena").entry.text, /5 футов от цели.*союзник гиены.*союзник дееспособен/u);
  assert.match(records.find(record => record.slug === "hyena").entry.text, /Укус.*\+2.*3 \(1к6\) колющего/u);
  assert.match(records.find(record => record.slug === "lion").entry.text, /5 футов от цели.*союзник льва.*союзник дееспособен/u);
  assert.match(records.find(record => record.slug === "lion").entry.text, /20 футов по прямой.*в тот же ход.*Силы СЛ 13.*цель ничком.*бонусным действием/u);
  assert.match(records.find(record => record.slug === "lion").entry.text, /С разбега в 10 футов.*до 25 футов/u);
  assert.match(records.find(record => record.slug === "panther").entry.text, /20 футов по прямой.*в тот же ход.*Силы СЛ 12.*цель ничком.*бонусным действием/u);
  assert.match(records.find(record => record.slug === "panther").entry.text, /Когти.*\+4.*4 \(1к4 \+ 2\) рубящего/u);
});
test('each 2014 predators card installs separately with its own source and leaves the game untouched', () => {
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
