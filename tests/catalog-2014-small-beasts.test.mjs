import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {bundledCatalog} from '../server/bundled-catalog.mjs';
import {openStore} from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file + '.json', import.meta.url), 'utf8'));
const records = [
  ["constrictor-snake",[369,370],"large",12,13,{"walk":30,"swim":30},[15,14,12,1,10,3],"1/4",50],
  ["flying-snake",[372],"tiny",14,5,{"walk":30,"fly":60,"swim":30},[4,18,11,2,12,5],"1/8",25],
  ["giant-rat",[378],"small",12,7,{"walk":30},[7,15,11,2,10,4],"1/8",25],
  ["jackal",[382,383],"small",12,3,{"walk":40},[8,15,11,3,12,6],"0",10],
  ["scorpion",[388,389],"tiny",11,1,{"walk":10},[2,11,8,1,8,2],"0",10]
].map(([slug,pages,size,armorClass,hitPoints,speed,scores,challenge,xp]) => {
  const bundle = read('srd51-' + slug);
  assert.equal(bundle.entries.length, 1);
  const abilities = Object.fromEntries(['str','dex','con','int','wis','cha'].map((key,i) => [key,scores[i]]));
  return {slug,pages,bundle,entry:bundle.entries[0],stats:{size,type:'beast',
    armorClass,hitPoints,speed,abilities,challenge,xp}};
});
test('the 2014 small beasts preserve their specific source clauses', () => {
  assert.match(records.find(record => record.slug === "constrictor-snake").entry.text, /Сжатие.*\+4.*6 \(1к8 \+ 2\).*СЛ высвобождения 14.*опутана.*не может сжать другую цель/u);
  assert.match(records.find(record => record.slug === "flying-snake").entry.text, /не вызывает провоцированных атак, когда вылетает из досягаемости врага.*\+6.*1 колющего урона и 7 \(3к4\) урона ядом/su);
  assert.match(records.find(record => record.slug === "giant-rat").entry.text, /Острый нюх.*в пределах 5 футов от цели.*союзник крысы.*союзник дееспособен.*4 \(1к4 \+ 2\)/su);
  assert.match(records.find(record => record.slug === "jackal").entry.text, /Острый слух и нюх.*в пределах 5 футов от цели.*союзник шакала.*союзник дееспособен.*1 \(1к4 − 1\)/su);
  assert.match(records.find(record => record.slug === "scorpion").entry.text, /Жало.*\+2.*одно существо.*1 колющего урона.*Телосложения СЛ 9.*4 \(1к8\).*при успехе половину/u);
});
test('each 2014 small beasts card installs separately with its own source and leaves the game untouched', () => {
  const store = openStore(':memory:');
  try {
    const {bundle} = bundledCatalog();
    const ids = new Set(records.map(({entry}) => entry.id));
    const dependents = bundle.entries.filter(entry => entry.links?.some(id => ids.has(id)));
    const omittedIds = new Set([...ids, ...dependents.map(entry => entry.id)]);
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
