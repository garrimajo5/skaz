import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {bundledCatalog} from '../server/bundled-catalog.mjs';
import {openStore} from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file + '.json', import.meta.url), 'utf8'));
const records = [
  ['swarm-of-bats',[389],'medium',12,22,{walk:0,fly:30},[5,15,10,2,12,4],'1/4',50],
  ['swarm-of-quippers',[390],'medium',13,28,{walk:0,swim:40},[13,16,9,1,7,2],'1',200]
].map(([slug,pages,size,armorClass,hitPoints,speed,scores,challenge,xp]) => {
  const bundle = read('srd51-' + slug);
  assert.equal(bundle.entries.length, 1);
  const abilities = Object.fromEntries(['str','dex','con','int','wis','cha'].map((key,i) => [key,scores[i]]));
  return {slug,pages,bundle,entry:bundle.entries[0],stats:{size,type:'beast',
    armorClass,hitPoints,speed,abilities,challenge,xp}};
});
const [bats,quippers] = records.map(record => record.entry);

test('the 2014 swarms use their own hit point threshold and attack in their space', () => {
  for (const card of [bats,quippers]) {
    assert.match(card.text,/Средний рой Крошечных зверей/u);
    assert.match(card.text,/Сопротивление дробящему, колющему и рубящему.*«Очарование», «Испуг», «Захват», «Паралич», «Окаменение», «Ничком», «Опутывание» и «Ошеломление»/u);
    assert.match(card.text,/занимать пространство другого существа, и наоборот.*не восстанавливает хиты и не получает временные хиты/u);
    assert.match(card.text,/досягаемость 0 футов, одно существо в пространстве роя.*не больше половины максимума хитов/u);
  }
  assert.match(bats.text,/При глухоте рой не может пользоваться слепым зрением/u);
  assert.match(bats.text,/Укусы.*\+4.*5 \(2к4\) колющего урона или 2 \(1к4\)/u);
  assert.match(quippers.text,/Кровавое неистовство.*рукопашных атак против существ, у которых меньше максимума хитов/u);
  assert.match(quippers.text,/дышит только под водой.*Укусы.*\+5.*14 \(4к6\) колющего урона или 7 \(2к6\)/su);
});
test('each 2014 swarm installs separately with its own source and leaves the game untouched', () => {
  const store = openStore(':memory:');
  try {
    const {bundle} = bundledCatalog();
    const ids = new Set(records.map(({entry}) => entry.id));
    const baseline = {...bundle,entries:bundle.entries.filter(entry => !ids.has(entry.id))};
    store.catalog.importEntries(baseline, {apply:true});
    const before = store.read();
    const history = store.history();
    const preview = store.catalog.previewBundled();
    assert.equal(preview.added, 2);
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
