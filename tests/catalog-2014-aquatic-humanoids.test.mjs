import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {bundledCatalog} from '../server/bundled-catalog.mjs';
import {openStore} from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file + '.json', import.meta.url), 'utf8'));
const records = [
  ['grimlock',[318,319],11,11,{walk:30},[16,12,12,9,8,6],'1/4',50],
  ['merfolk',[332],11,11,{walk:10,swim:40},[10,13,12,11,11,12],'1/8',25],
  ['sahuagin',[343],12,22,{walk:30,swim:40},[13,11,12,12,13,9],'1/2',100],
].map(([slug,pages,armorClass,hitPoints,speed,scores,challenge,xp]) => {
  const bundle = read('srd51-' + slug);
  assert.equal(bundle.entries.length, 1);
  const abilities = Object.fromEntries(['str','dex','con','int','wis','cha'].map((key,i) => [key,scores[i]]));
  return {slug,pages,bundle,entry:bundle.entries[0],stats:{size:'medium',type:'humanoid',
    armorClass,hitPoints,speed,abilities,challenge,xp}};
});

test('2014 grimlock and aquatic humanoids preserve attack, sense and breathing conditions', () => {
  const [grimlock,merfolk,sahuagin] = records.map(record => record.entry);
  assert.match(grimlock.text,/30 футов, при глухоте — в пределах 10 футов.*За этим радиусом слеп.*одновременной потере слуха и обоняния/u);
  assert.match(grimlock.text,/Мудрости \(Внимательность\) со слухом или обонянием.*с преимуществом/u);
  assert.match(grimlock.text,/каменистой местности.*Ловкости \(Скрытность\).*с преимуществом/u);
  assert.match(grimlock.text,/дубина.*\+5.*5 \(1к4 \+ 3\) дробящего и 2 \(1к4\) колющего/u);
  assert.deepEqual(grimlock.links,['srd51:2014:mechanic:blinded','srd51:2014:mechanic:deafened']);
  assert.match(merfolk.text,/Амфибия.*на суше, и в воде/u);
  assert.match(merfolk.text,/Копьё.*\+2.*20\/60 футов.*3 \(1к6\).*Рукопашная атака двумя руками наносит 4 \(1к8\)/u);
  assert.match(sahuagin.text,/с преимуществом рукопашные атаки по существам.*меньше максимума хитов/u);
  assert.match(sahuagin.text,/погружаться в воду минимум один раз каждые 4 часа/u);
  assert.match(sahuagin.text,/командовать акулами в радиусе 120 футов/u);
  assert.match(sahuagin.text,/две рукопашные атаки: одну укусом и одну когтями или копьём/u);
  assert.match(sahuagin.text,/Копьё.*\+3.*4 \(1к6 \+ 1\).*Рукопашная атака двумя руками наносит 5 \(1к8 \+ 1\)/u);
});

test('grimlock, merfolk and sahuagin import separately with their source and preserve game and history', () => {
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
      const query = new URLSearchParams({kind:'monster',monsterType:'humanoid',challenge:stats.challenge});
      assert.ok(store.catalog.search(query).entries.some(row => row.id === entry.id));
    }
    assert.equal(store.catalog.installBundled({version:preview.version}).added, 0);
    assert.deepEqual(store.read(), before);
    assert.deepEqual(store.history(), history);
  } finally {
    store.close();
  }
});
