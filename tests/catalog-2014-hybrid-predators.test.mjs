import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {bundledCatalog} from '../server/bundled-catalog.mjs';
import {openStore} from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file + '.json', import.meta.url), 'utf8'));
const records = [
  ["griffon",[318],"large",12,59,{"walk":30,"fly":80},[18,15,16,2,13,8],"2",450],
  ["hippogriff",[322],"large",11,19,{"walk":40,"fly":60},[17,13,13,2,12,8],"1",200],
  ["owlbear",[339,340],"large",13,59,{"walk":40},[20,12,17,3,12,7],"3",700]
].map(([slug,pages,size,armorClass,hitPoints,speed,scores,challenge,xp]) => {
  const bundle = read('srd51-' + slug);
  assert.equal(bundle.entries.length, 1);
  const abilities = Object.fromEntries(['str','dex','con','int','wis','cha'].map((key,i) => [key,scores[i]]));
  return {slug,pages,bundle,entry:bundle.entries[0],stats:{size,type:'monstrosity',
    armorClass,hitPoints,speed,abilities,challenge,xp}};
});
test('the 2014 hybrid predators preserve their specific source clauses', () => {
  const griffon = records.find(record => record.slug === 'griffon').entry;
  const hippogriff = records.find(record => record.slug === 'hippogriff').entry;
  const owlbear = records.find(record => record.slug === 'owlbear').entry;
  for (const entry of [griffon, hippogriff, owlbear]) {
    assert.match(entry.text, /Мультиатака.*одну атаку клювом и одну атаку когтями/u);
  }
  assert.match(griffon.text, /Тёмное зрение 60 футов.*пассивная Внимательность 15/u);
  assert.match(griffon.text, /Острое зрение.*Клюв.*\+6.*8 \(1к8 \+ 4\).*Когти.*\+6.*11 \(2к6 \+ 4\)/su);
  assert.match(hippogriff.text, /Острое зрение.*Клюв.*\+5.*8 \(1к10 \+ 3\).*Когти.*\+5.*10 \(2к6 \+ 3\)/su);
  assert.match(owlbear.text, /Острое зрение и нюх.*зрение или обоняние.*Клюв.*\+7.*одно существо.*10 \(1к10 \+ 5\).*Когти.*\+7.*одна цель.*14 \(2к8 \+ 5\)/su);
});
test('each 2014 hybrid predators card installs separately with its own source and leaves the game untouched', () => {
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
