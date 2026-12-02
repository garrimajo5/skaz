import {withoutCatalogRecords} from './catalog-import-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {bundledCatalog} from '../server/bundled-catalog.mjs';
import {openStore} from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file + '.json', import.meta.url), 'utf8'));
const records = [
  ['black-bear',[367,368],'medium',11,19,{walk:40,climb:30},[15,10,14,2,12,7],'1/2',100],
  ['polar-bear',[386],'large',12,42,{walk:40,swim:30},[20,10,16,2,13,7],'2',450],
  ['giant-badger',[373],'medium',10,13,{walk:30,burrow:10},[13,10,15,2,12,5],'1/4',50],
  ['giant-weasel',[381],'medium',13,9,{walk:40},[11,16,10,4,12,5],'1/8',25]
].map(([slug,pages,size,armorClass,hitPoints,speed,scores,challenge,xp]) => {
  const bundle = read('srd51-' + slug);
  assert.equal(bundle.entries.length, 1);
  const abilities = Object.fromEntries(['str','dex','con','int','wis','cha'].map((key,i) => [key,scores[i]]));
  return {slug,pages,bundle,entry:bundle.entries[0],stats:{size,type:'beast',
    armorClass,hitPoints,speed,abilities,challenge,xp}};
});
const [black,polar,badger,weasel] = records.map(record => record.entry);

test('the 2014 bears have distinct movement and separate bite and claws', () => {
  assert.match(black.text,/Официальная эррата Monster Manual \(2014\), с\. 318, повышает бонус попадания укуса и когтей с \+3 до \+4/u);
  for (const bear of [black,polar]) {
    assert.match(bear.text,/Острый нюх.*проверки Мудрости \(Внимательность\).*зависят от обоняния/u);
    assert.match(bear.text,/По одной атаке укусом и когтями/u);
  }
  assert.match(black.text,/Укус.*\+4.*5 футов.*5 \(1к6 \+ 2\) колющего урона/u);
  assert.match(black.text,/Когти.*\+4.*5 футов.*7 \(2к4 \+ 2\) рубящего урона/u);
  assert.match(polar.text,/Укус.*\+7.*5 футов.*9 \(1к8 \+ 5\) колющего урона/u);
  assert.match(polar.text,/Когти.*\+7.*5 футов.*12 \(2к6 \+ 5\) рубящего урона/u);
});

test('the 2014 giant badger and giant weasel retain their own senses and attacks', () => {
  assert.match(badger.text,/Тёмное зрение 30 футов.*пассивная Внимательность 11/u);
  assert.match(badger.text,/Острый нюх.*обоняния/u);
  assert.match(badger.text,/По одной атаке укусом и когтями/u);
  assert.match(badger.text,/Укус.*\+3.*4 \(1к6 \+ 1\) колющего урона/u);
  assert.match(badger.text,/Когти.*\+3.*6 \(2к4 \+ 1\) рубящего урона/u);
  assert.match(weasel.text,/Внимательность \+3, Скрытность \+5\. Тёмное зрение 60 футов/u);
  assert.match(weasel.text,/Острые слух и нюх.*если они зависят от слуха или обоняния/u);
  assert.match(weasel.text,/Укус.*\+5.*5 \(1к4 \+ 3\) колющего урона/u);
  assert.doesNotMatch(weasel.text,/Мультиатака/u);
});
test('each 2014 beast installs separately with its own source and leaves the game untouched', () => {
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
