import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {bundledCatalog} from '../server/bundled-catalog.mjs';
import {openStore} from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file + '.json', import.meta.url), 'utf8'));
const records = [
  ['giant-bat',[373],'large',13,22,{walk:10,fly:60},[15,16,11,2,12,6],'1/4',50],
  ['giant-frog',[376],'medium',11,18,{walk:30,swim:30},[12,13,11,2,10,3],'1/4',50],
  ['giant-lizard',[377],'large',12,19,{walk:30,climb:30},[15,12,13,2,10,5],'1/4',50],
  ['giant-toad',[380],'large',11,39,{walk:20,swim:40},[15,13,13,2,10,3],'1',200]
].map(([slug,pages,size,armorClass,hitPoints,speed,scores,challenge,xp]) => {
  const bundle = read('srd51-' + slug);
  assert.equal(bundle.entries.length, 1);
  const abilities = Object.fromEntries(['str','dex','con','int','wis','cha'].map((key,i) => [key,scores[i]]));
  return {slug,pages,bundle,entry:bundle.entries[0],stats:{size,type:'beast',
    armorClass,hitPoints,speed,abilities,challenge,xp}};
});
const [bat,frog,lizard,toad] = records.map(record => record.entry);

test('the 2014 giant beasts distinguish swallow thresholds, damage and senses', () => {
  assert.match(bat.text,/Слепое зрение 60 футов.*Эхолокация.*пока оглохла.*полагающиеся на слух.*Укус.*одно существо/su);
  assert.match(frog.text,/Укус.*\+3.*4 \(1к6 \+ 1\).*СЛ высвобождения 11/u);
  assert.match(frog.text,/Проглатывание.*Маленького размера или меньше.*5 \(2к4\) урона кислотой/u);
  assert.match(lizard.text,/Укус.*\+4.*6 \(1к8 \+ 2\) колющего урона/u);
  assert.match(toad.text,/Укус.*7 \(1к10 \+ 2\).*5 \(1к10\) урона ядом.*СЛ высвобождения 13/u);
  assert.match(toad.text,/Проглатывание.*Среднего размера или меньше.*10 \(3к6\) урона кислотой/u);
  for (const card of [frog,toad]) {
    assert.match(card.text,/20 футов в длину и до 10 футов в высоту с разбегом или без него/u);
    assert.match(card.text,/захват заканчивается.*ослеплена, опутана, полностью укрыта.*В начале каждого хода.*только одна цель/u);
    assert.match(card.text,/больше не опутано ею.*5 футов перемещения.*сбитым с ног/u);
  }
});
test('each 2014 giant beast installs separately with its own source and leaves the game untouched', () => {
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
