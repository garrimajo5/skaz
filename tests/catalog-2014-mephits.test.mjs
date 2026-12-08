import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {bundledCatalog} from '../server/bundled-catalog.mjs';
import {openStore} from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file + '.json', import.meta.url), 'utf8'));
const records = [
  ['dust-mephit', [330,331], 12, 17, [5,14,10,9,11,10], '1/2', 100, 'sleep'],
  ['ice-mephit', [331], 11, 21, [7,13,10,9,11,12], '1/2', 100, 'fog-cloud'],
  ['magma-mephit', [331], 11, 22, [8,12,12,7,10,10], '1/2', 100, 'heat-metal'],
  ['steam-mephit', [331,332], 10, 21, [5,11,10,11,10,12], '1/4', 50, 'blur']
].map(([slug, pages, armorClass, hitPoints, scores, challenge, xp, spell]) => {
  const bundle = read('srd51-' + slug);
  assert.equal(bundle.entries.length, 1);
  const abilities = Object.fromEntries(['str','dex','con','int','wis','cha'].map((key,i) => [key,scores[i]]));
  return {slug, pages, spell, bundle, entry:bundle.entries[0], stats:{size:'small',type:'elemental',
    armorClass,hitPoints,speed:{walk:30,fly:30},abilities,challenge,xp}};
});
const [dust, ice, magma, steam] = records.map(record => record.entry);

test('dust mephit distinguishes the save and repeat timing of each way it blinds a creature', () => {
  assert.match(dust.text,/в пределах 5 футов.*спасбросок Телосложения СЛ 10.*ослеплено на 1 минуту.*в каждый свой ход/u);
  assert.match(dust.text,/Ослепляющее дыхание \(перезарядка 6\).*15 футов.*спасбросок Ловкости СЛ 10.*ослеплено на 1 минуту.*в конце каждого своего хода/u);
});

test('ice and magma mephits keep their own vulnerabilities, disguise and damage types', () => {
  assert.match(ice.text,/Уязвимость к дробящему урону и огню.*Иммунитет к холоду/u);
  assert.match(ice.text,/5 футов.*СЛ 10.*4 \(1к8\) рубящего урона, при успехе — половину/u);
  assert.match(ice.text,/обычного осколка льда/u);
  assert.match(ice.text,/Морозное дыхание \(перезарядка 6\).*15 футов.*СЛ 10.*5 \(2к4\) урона холодом, при успехе — половину/u);
  assert.match(magma.text,/Уязвимость к холоду.*Иммунитет к огню/u);
  assert.match(magma.text,/5 футов.*СЛ 11.*7 \(2к6\) урона огнём, при успехе — половину/u);
  assert.match(magma.text,/обычной груды магмы/u);
  assert.match(magma.text,/«Раскалённый металл», СЛ спасброска 10/u);
  assert.match(magma.text,/Огненное дыхание \(перезарядка 6\).*15 футов.*СЛ 11.*7 \(2к6\) урона огнём, при успехе — половину/u);
});

test('only the steam mephit breath deals half damage on a successful save', () => {
  assert.match(steam.text,/5 футов.*СЛ 10.*4 \(1к8\) урона огнём, при успехе урона нет/u);
  assert.match(steam.text,/Паровое дыхание \(перезарядка 6\).*15 футов.*СЛ 10.*4 \(1к8\) урона огнём, при успехе — половину/u);
});

test('all four 2014 mephits import separately with their own spell and source without changing the game', () => {
  const store = openStore(':memory:');
  try {
    const {bundle} = bundledCatalog();
    const ids = new Set(records.map(({entry}) => entry.id));
    const [priorSummoning] = read('history/2026-12-08/conjure-minor-elementals-prior').entries;
    const entries = bundle.entries.filter(entry => !ids.has(entry.id))
      .map(entry => entry.id === priorSummoning.id ? priorSummoning : entry);
    const baseline = {...bundle, entries};
    store.catalog.importEntries(baseline, {apply:true});
    const before = store.read();
    const history = store.history();
    const preview = store.catalog.previewBundled();
    assert.equal(preview.added, 4);
    assert.equal(preview.updated, 1);

    for (const {slug, pages, spell, stats, bundle:single, entry} of records) {
      const coverage = read('srd51-' + slug + '.coverage');
      assert.deepEqual(coverage.entries, [{id:entry.id,nameEn:entry.name.en,pages}]);
      assert.equal(entry.source.url, coverage.sourceUrl + '#page=' + pages[0]);
      assert.equal(entry.source.usage, 'cc-by-4.0');
      assert.deepEqual(entry.monster, stats);
      assert.match(entry.text,/Когда мефит погибает, каждое существо в пределах 5 футов от него совершает спасбросок/u);
      assert.match(entry.text,/Харизма, без материальных компонентов\. Один раз в день/u);
      assert.equal(store.catalog.importEntries(single).added, 1);
      assert.equal(store.catalog.importEntries(single, {apply:true}).added, 1);
      assert.equal(store.catalog.importEntries(single, {apply:true}).unchanged, 1);
      const card = store.catalog.lookup(new URLSearchParams({id:entry.id}));
      assert.deepEqual(card.related.map(row => row.id).sort(), entry.links.toSorted());
      assert.ok(card.related.some(row => row.id === 'srd51:2014:spell:' + spell));
      const query = new URLSearchParams({kind:'monster',monsterType:'elemental',challenge:stats.challenge});
      assert.ok(store.catalog.search(query).entries.some(row => row.id === entry.id));
    }

    const installed = store.catalog.installBundled({version:preview.version});
    assert.equal(installed.added, 0);
    assert.equal(installed.updated, 1);
    const summons = store.catalog.lookup(new URLSearchParams({id:priorSummoning.id}));
    for (const id of ids) {
      assert.ok(summons.related.some(card => card.id === id));
    }
    assert.deepEqual(store.read(), before);
    assert.deepEqual(store.history(), history);
  } finally {
    store.close();
  }
});
