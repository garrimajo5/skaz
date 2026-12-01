import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {bundledCatalog} from '../server/bundled-catalog.mjs';
import {openStore} from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file + '.json', import.meta.url), 'utf8'));
const records = [
  ['giant-shark',[379],'huge',13,126,{walk:0,swim:50},[23,11,21,1,10,5],'5',1800],
  ['hunter-shark',[382],'large',12,45,{walk:0,swim:40},[18,13,15,1,10,4],'2',450],
  ['reef-shark',[387,388],'medium',12,22,{walk:0,swim:40},[14,13,13,1,10,4],'1/2',100]
].map(([slug,pages,size,armorClass,hitPoints,speed,scores,challenge,xp]) => {
  const bundle = read('srd51-' + slug);
  assert.equal(bundle.entries.length, 1);
  const abilities = Object.fromEntries(['str','dex','con','int','wis','cha'].map((key,i) => [key,scores[i]]));
  return {slug,pages,bundle,entry:bundle.entries[0],stats:{size,type:'beast',
    armorClass,hitPoints,speed,abilities,challenge,xp}};
});
const [giant,hunter,reef] = records.map(record => record.entry);

test('the 2014 shark cards distinguish Blood Frenzy from Pack Tactics and use exact bites', () => {
  for (const card of [giant,hunter,reef]) {
    assert.match(card.text,/Акула дышит только под водой/u);
    assert.equal(card.monster.speed.walk, 0);
  }
  for (const card of [giant,hunter]) {
    assert.match(card.text,/преимущество на броски рукопашных атак против существ, у которых меньше максимума хитов/u);
    assert.doesNotMatch(card.text,/Тактика стаи/u);
  }
  assert.match(reef.text,/в пределах 5 футов от цели есть хотя бы один союзник акулы и у этого союзника нет состояния «Недееспособность»/u);
  assert.doesNotMatch(reef.text,/Кровавое неистовство/u);
  assert.match(giant.text,/Укус.*\+9.*5 футов.*22 \(3к10 \+ 6\) колющего урона/u);
  assert.match(hunter.text,/Укус.*\+6.*5 футов.*13 \(2к8 \+ 4\) колющего урона/u);
  assert.match(reef.text,/Укус.*\+4.*5 футов.*6 \(1к8 \+ 2\) колющего урона/u);
});
test('each 2014 shark installs separately with its own source and leaves the game untouched', () => {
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
