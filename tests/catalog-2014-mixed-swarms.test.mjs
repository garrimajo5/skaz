import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {bundledCatalog} from '../server/bundled-catalog.mjs';
import {openStore} from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file + '.json', import.meta.url), 'utf8'));
const records = [
  ['swarm-of-rats',[390,391],'medium',10,24,{walk:30},[9,11,9,2,10,3],'1/4',50],
  ['swarm-of-poisonous-snakes',[390],'medium',14,36,{walk:30,swim:30},[8,18,11,1,10,3],'2',450],
  ['swarm-of-insects',[389,390],'medium',12,22,{walk:20,climb:20},[3,13,10,1,7,1],'1/2',100],
  ['swarm-of-ravens',[391],'medium',12,24,{walk:10,fly:50},[6,14,8,3,12,6],'1/4',50]
].map(([slug,pages,size,armorClass,hitPoints,speed,scores,challenge,xp]) => {
  const bundle = read('srd51-' + slug);
  assert.equal(bundle.entries.length, 1);
  const abilities = Object.fromEntries(['str','dex','con','int','wis','cha'].map((key,i) => [key,scores[i]]));
  return {slug,pages,bundle,entry:bundle.entries[0],stats:{size,type:'beast',
    armorClass,hitPoints,speed,abilities,challenge,xp}};
});
const [rats,snakes,insects,ravens] = records.map(record => record.entry);

test('the 2014 swarms keep each attack scope and the separate poison save', () => {
  for (const card of [rats,snakes,insects,ravens]) {
    assert.match(card.text,/Средний рой Крошечных зверей/u);
    assert.match(card.text,/Сопротивление дробящему, колющему и рубящему.*«Очарование», «Испуг», «Захват», «Паралич», «Окаменение», «Ничком», «Опутывание» и «Ошеломление»/u);
    assert.match(card.text,/занимать пространство другого существа, и наоборот.*не восстанавливает хиты и не получает временные хиты/u);
    assert.match(card.text,/в пространстве роя.*не больше половины максимума хитов/u);
    assert.equal(card.links.length, 8);
  }
  assert.match(rats.text,/Острый нюх.*Внимательность.*полагающиеся на обоняние.*Укусы.*\+2.*0 футов.*7 \(2к6\).*3 \(1к6\)/su);
  assert.match(snakes.text,/Укусы.*\+6.*0 футов.*одно существо.*7 \(2к6\).*3 \(1к6\).*половины максимума хитов\. Цель совершает спасбросок Телосложения СЛ 10.*14 \(4к6\).*половину при успехе/u);
  assert.match(insects.text,/Укусы.*\+3.*0 футов.*10 \(4к4\).*5 \(2к4\)/u);
  assert.match(ravens.text,/Клювы.*\+4.*5 футов.*одна цель в пространстве роя.*7 \(2к6\).*3 \(1к6\)/u);
});
test('each of the four 2014 swarms installs separately with its own source and leaves the game untouched', () => {
  const store = openStore(':memory:');
  try {
    const {bundle} = bundledCatalog();
    const ids = new Set(records.map(({entry}) => entry.id));
    const dependents = bundle.entries.filter(entry => entry.links?.some(id => ids.has(id)));
    const omittedIds = new Set([...ids,...dependents.map(entry => entry.id)]);
    const baseline = {...bundle,entries:bundle.entries.filter(entry => !omittedIds.has(entry.id))};
    store.catalog.importEntries(baseline, {apply:true});
    const before = store.read();
    const history = store.history();
    const preview = store.catalog.previewBundled();
    assert.equal(preview.added, ids.size + dependents.length);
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
