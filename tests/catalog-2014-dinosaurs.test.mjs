import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {bundledCatalog} from '../server/bundled-catalog.mjs';
import {openStore} from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file + '.json', import.meta.url), 'utf8'));
const records = [
  ['plesiosaurus', 'large', 68, {walk:20,swim:40}, [18,15,16,2,12,5], '2', 450],
  ['triceratops', 'huge', 95, {walk:50}, [22,9,17,2,11,5], '5', 1800],
  ['tyrannosaurus-rex', 'huge', 136, {walk:50}, [25,10,19,2,12,9], '8', 3900]
].map(([slug, size, hitPoints, speed, scores, challenge, xp]) => {
  const bundle = read('srd51-' + slug);
  assert.equal(bundle.entries.length, 1);
  const abilities = Object.fromEntries(['str','dex','con','int','wis','cha'].map((key,i) => [key,scores[i]]));
  return {slug,bundle,entry:bundle.entries[0],stats:{size,type:'beast',
    armorClass:13,hitPoints,speed,abilities,challenge,xp}};
});
const [plesiosaurus,triceratops,tyrannosaurus] = records.map(record => record.entry);

test('the 2014 plesiosaurus retains an hour of held breath and its long-reach bite', () => {
  assert.match(plesiosaurus.text,/задерживать дыхание до 1 часа/u);
  assert.match(plesiosaurus.text,/Укус.*\+6 к попаданию, досягаемость 10 футов.*14 \(3к6 \+ 4\) колющего урона/u);
});

test('the 2014 triceratops keeps a straight run, its same-turn hit and the prone-only stomp', () => {
  assert.match(triceratops.text,/движется прямо к существу не менее чем на 20 футов и в тот же ход попадает по нему рогами.*спасбросок Силы СЛ 13.*падает ничком.*«Топот» бонусным действием/u);
  assert.match(triceratops.text,/Рога.*\+9.*5 футов, одна цель.*24 \(4к8 \+ 6\) колющего урона/u);
  assert.match(triceratops.text,/Топот.*\+9.*5 футов, одно лежащее ничком существо.*22 \(3к10 \+ 6\) дробящего урона/u);
});

test('the 2014 tyrannosaurus uses different targets and limits bite grapples to Medium or smaller', () => {
  assert.match(tyrannosaurus.text,/одной атаке укусом и хвостом по разным целям/u);
  assert.match(tyrannosaurus.text,/Укус.*\+10.*10 футов.*33 \(4к12 \+ 7\).*среднего размера или меньше схвачено, СЛ освобождения 17.*цель опутана.*не может кусать другие цели/u);
  assert.match(tyrannosaurus.text,/Хвост.*\+10.*10 футов.*20 \(3к8 \+ 7\) дробящего урона/u);
});

test('the three 2014 dinosaur entries import separately, keep exact related cards, and leave the game untouched', () => {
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

    for (const {slug,bundle:single,entry,stats} of records) {
      const coverage = read('srd51-' + slug + '.coverage');
      assert.deepEqual(coverage.entries, [{id:entry.id,nameEn:entry.name.en,pages:[279]}]);
      assert.equal(entry.source.url, coverage.sourceUrl + '#page=279');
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
