import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {bundledCatalog} from '../server/bundled-catalog.mjs';
import {openStore} from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file + '.json', import.meta.url), 'utf8'));
const records = [
  ['crocodile',[370],'large',12,19,{walk:20,swim:30},[15,10,13,2,10,5],'1/2',100],
  ['giant-crocodile',[374,375],'huge',14,85,{walk:30,swim:50},[21,9,17,2,10,7],'5',1800],
  ['giant-crab',[374],'medium',15,13,{walk:30,swim:30},[13,15,11,1,9,3],'1/8',25],
  ['giant-octopus',[377],'large',11,52,{walk:10,swim:60},[17,13,13,4,10,4],'1',200]
].map(([slug,pages,size,armorClass,hitPoints,speed,scores,challenge,xp]) => {
  const bundle = read('srd51-' + slug);
  assert.equal(bundle.entries.length, 1);
  const abilities = Object.fromEntries(['str','dex','con','int','wis','cha'].map((key,i) => [key,scores[i]]));
  return {slug,pages,bundle,entry:bundle.entries[0],stats:{size,type:'beast',
    armorClass,hitPoints,speed,abilities,challenge,xp}};
});
const [crocodile,giant,crab,octopus] = records.map(record => record.entry);

test('the 2014 aquatic beasts preserve the target, save and recovery differences', () => {
  assert.match(crocodile.text,/15 минут.*Укус.*\+4.*одно существо.*7 \(1к10 \+ 2\).*СЛ высвобождения 12.*цель опутана/su);
  assert.match(giant.text,/30 минут.*одну атаку укусом и одну хвостом.*Укус.*\+8.*21 \(3к10 \+ 5\).*СЛ высвобождения 16.*цель опутана/su);
  assert.match(giant.text,/Хвост.*10 футов.*не держит в захвате.*14 \(2к8 \+ 5\).*спасбросок Силы СЛ 16.*сбито с ног/u);
  assert.match(crab.text,/воздухом и под водой.*Клешня.*\+3.*4 \(1к6 \+ 1\).*СЛ высвобождения 11.*каждая может держать только одну цель/su);
  assert.doesNotMatch(crab.text,/цель опутана/u);
  assert.match(octopus.text,/Вне воды.*1 час.*Под водой.*преимущество.*дышит только под водой/su);
  assert.match(octopus.text,/Щупальца.*15 футов.*10 \(2к6 \+ 3\).*Если цель — существо.*СЛ высвобождения 16/u);
  assert.match(octopus.text,/Облако чернил.*короткого или продолжительного отдыха.*20 футов.*1 минуту.*течение.*Рывок бонусным действием/u);
});
test('each 2014 aquatic beast installs separately with its own source and leaves the game untouched', () => {
  const store = openStore(':memory:');
  try {
    const {bundle} = bundledCatalog();
    const ids = new Set(records.map(({entry}) => entry.id));
    const baseline = {...bundle,entries:bundle.entries.filter(entry => !ids.has(entry.id))};
    store.catalog.importEntries(baseline, {apply:true});
    const before = store.read();
    const history = store.history();
    const preview = store.catalog.previewBundled();
    assert.equal(preview.added, 4);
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

    assert.equal(store.catalog.installBundled({version:preview.version}).added, 0);
    assert.deepEqual(store.read(), before);
    assert.deepEqual(store.history(), history);
  } finally {
    store.close();
  }
});
