import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {bundledCatalog} from '../server/bundled-catalog.mjs';
import {openStore} from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file + '.json', import.meta.url), 'utf8'));
const records = [
  ['giant-eagle', 375, 13, 26, 10, 80, [16,17,13,8,14,10], '1', 200],
  ['giant-owl', 377, 12, 19, 5, 60, [13,15,12,8,13,10], '1/4', 50],
  ['giant-vulture', 380, 10, 22, 10, 60, [15,10,15,6,12,7], '1', 200]
].map(([slug, page, armorClass, hitPoints, walk, fly, scores, challenge, xp]) => {
  const bundle = read('srd51-' + slug);
  assert.equal(bundle.entries.length, 1);
  const abilities = Object.fromEntries(['str','dex','con','int','wis','cha'].map((key,i) => [key,scores[i]]));
  return {slug,page,bundle,entry:bundle.entries[0],stats:{size:'large',type:'beast',
    armorClass,hitPoints,speed:{walk,fly},abilities,challenge,xp}};
});
const [eagle,owl,vulture] = records.map(record => record.entry);

test('the 2014 giant eagle separates spoken and understood languages, sight and its two attacks', () => {
  assert.match(eagle.text,/говорит на языке гигантских орлов\. Понимает Общий и Ауран, но не говорит на них/iu);
  assert.match(eagle.text,/Острое зрение.*проверки Мудрости \(Внимательность\).*зависят от зрения/u);
  assert.match(eagle.text,/По одной атаке клювом и когтями/u);
  assert.match(eagle.text,/Клюв.*\+5.*5 футов.*6 \(1к6 \+ 3\) колющего урона/u);
  assert.match(eagle.text,/Когти.*\+5.*5 футов.*10 \(2к6 \+ 3\) рубящего урона/u);
});

test('the 2014 giant owl only avoids opportunity attacks when flying out of enemy reach', () => {
  assert.match(owl.text,/Тёмное зрение 120 футов.*Общий, Эльфийский и Сильван, но не говорит на них/u);
  assert.match(owl.text,/Облёт\. Сова не вызывает провоцированных атак, когда вылетает из досягаемости противника/u);
  assert.match(owl.text,/Острые слух и зрение.*проверки Мудрости \(Внимательность\).*слуха или зрения/u);
  assert.match(owl.text,/Когти.*\+3.*5 футов.*8 \(2к6 \+ 1\) рубящего урона/u);
});

test('the 2014 giant vulture checks the ally distance from the target and incapacity', () => {
  assert.match(vulture.text,/Острые зрение и нюх.*зависят от зрения или обоняния/u);
  assert.match(vulture.text,/преимущество на бросок атаки против существа, если в пределах 5 футов от него есть хотя бы один союзник грифа, который не находится в состоянии «Недееспособность»/iu);
  assert.match(vulture.text,/По одной атаке клювом и когтями/u);
  assert.match(vulture.text,/Клюв.*\+4.*5 футов.*7 \(2к4 \+ 2\) колющего урона/u);
  assert.match(vulture.text,/Когти.*\+4.*5 футов.*9 \(2к6 \+ 2\) рубящего урона/u);
});

test('the 2014 giant birds import separately, keep source and related cards, and leave the game untouched', () => {
  const store = openStore(':memory:');
  try {
    const {bundle} = bundledCatalog();
    const ids = new Set(records.map(({entry}) => entry.id));
    // These two ordinary birds were added later and link to giants omitted from this fixture.
    const laterPairs = [['srd51:2014:monster:eagle',eagle.id], ['srd51:2014:monster:vulture',vulture.id]];
    const excluded = new Set([...ids, ...laterPairs.map(([id]) => id)]);
    const baseline = {...bundle,entries:bundle.entries.filter(entry => !excluded.has(entry.id))};
    store.catalog.importEntries(baseline, {apply:true});
    const before = store.read();
    const history = store.history();
    const preview = store.catalog.previewBundled();
    assert.equal(preview.added, 5);
    assert.equal(preview.updated, 0);

    for (const {slug,page,bundle:single,entry,stats} of records) {
      const coverage = read('srd51-' + slug + '.coverage');
      assert.deepEqual(coverage.entries, [{id:entry.id,nameEn:entry.name.en,pages:[page]}]);
      assert.equal(entry.source.url, coverage.sourceUrl + '#page=' + page);
      assert.equal(entry.source.usage, 'cc-by-4.0');
      assert.deepEqual(entry.monster, stats);
      assert.equal(store.catalog.importEntries(single).added, 1);
      assert.equal(store.catalog.importEntries(single, {apply:true}).added, 1);
      assert.equal(store.catalog.importEntries(single, {apply:true}).unchanged, 1);
      const card = store.catalog.lookup(new URLSearchParams({id:entry.id}));
      assert.deepEqual(card.related.map(row => row.id).sort(), entry.links.toSorted());
      const query = new URLSearchParams({kind:'monster',monsterType:'beast',size:'large',challenge:stats.challenge});
      assert.ok(store.catalog.search(query).entries.some(row => row.id === entry.id));
    }

    assert.equal(store.catalog.installBundled({version:preview.version}).added, 2);
    for (const [id,giantId] of laterPairs) {
      const related = store.catalog.lookup(new URLSearchParams({id})).related;
      assert.ok(related.some(entry => entry.id === giantId));
    }
    assert.deepEqual(store.read(), before);
    assert.deepEqual(store.history(), history);
  } finally {
    store.close();
  }
});
