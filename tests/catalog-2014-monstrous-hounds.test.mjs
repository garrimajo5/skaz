import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {bundledCatalog} from '../server/bundled-catalog.mjs';
import {openStore} from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file + '.json', import.meta.url), 'utf8'));
const records = [
  ["death-dog",[370],"medium",12,39,{"walk":40},[15,14,14,3,13,6],"1",200],
  ["winter-wolf",[392,393],"large",13,75,{"walk":50},[18,13,14,7,12,8],"3",700],
  ["worg",[393],"large",13,26,{"walk":50},[16,13,13,7,11,8],"1/2",100]
].map(([slug,pages,size,armorClass,hitPoints,speed,scores,challenge,xp]) => {
  const bundle = read('srd51-' + slug);
  assert.equal(bundle.entries.length, 1);
  const abilities = Object.fromEntries(['str','dex','con','int','wis','cha'].map((key,i) => [key,scores[i]]));
  return {slug,pages,bundle,entry:bundle.entries[0],stats:{size,type:'monstrosity',
    armorClass,hitPoints,speed,abilities,challenge,xp}};
});
test('the 2014 monstrous hounds preserve their specific source clauses', () => {
  assert.match(records.find(record => record.slug === "death-dog").entry.text, /Две головы.*Мудрости \(Внимательность\).*ослепления, очарования, глухоты, испуга, оглушения и потери сознания/u);
  assert.match(records.find(record => record.slug === "death-dog").entry.text, /Мультиатака.*кусает дважды/u);
  assert.match(records.find(record => record.slug === "death-dog").entry.text, /Укус.*\+4.*5 \(1к6 \+ 2\).*Телосложения СЛ 12.*отравлена до излечения/u);
  assert.match(records.find(record => record.slug === "death-dog").entry.text, /Каждые 24 часа.*повторяет спасбросок.*При провале максимум её хитов уменьшается на 5 \(1к10\).*до излечения.*болезнь снижает максимум хитов до 0/u);
  assert.match(records.find(record => record.slug === "winter-wolf").entry.text, /Иммунитет к урону холодом/u);
  assert.match(records.find(record => record.slug === "winter-wolf").entry.text, /Тактика стаи.*5 футов от цели.*дееспособный союзник волка/u);
  assert.match(records.find(record => record.slug === "winter-wolf").entry.text, /Укус.*\+6.*11 \(2к6 \+ 4\).*Силы СЛ 14.*сбита с ног/u);
  assert.match(records.find(record => record.slug === "winter-wolf").entry.text, /Ледяное дыхание \(перезарядка 5–6\).*15-футовым конусом.*Каждое существо.*Ловкости СЛ 12.*18 \(4к8\) урона холодом.*при успехе — половину/u);
  assert.match(records.find(record => record.slug === "worg").entry.text, /Гоблинский и язык воргов/u);
  assert.match(records.find(record => record.slug === "worg").entry.text, /Укус.*\+5.*10 \(2к6 \+ 3\).*Силы СЛ 13.*сбита с ног/u);
});
test('each 2014 monstrous hounds card installs separately with its own source and leaves the game untouched', () => {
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
