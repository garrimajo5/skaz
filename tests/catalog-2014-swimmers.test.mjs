import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {bundledCatalog} from '../server/bundled-catalog.mjs';
import {openStore} from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file + '.json', import.meta.url), 'utf8'));
const records = [
  ['giant-sea-horse',[378,379],'large',13,16,{walk:0,swim:40},[12,15,11,2,12,5],'1/2',100],
  ['killer-whale',[383],'huge',12,90,{walk:0,swim:60},[19,10,13,3,12,7],'3',700],
  ['giant-poisonous-snake',[378],'medium',14,11,{walk:30,swim:30},[10,18,13,2,10,3],'1/4',50],
  ['giant-constrictor-snake',[374],'huge',12,60,{walk:30,swim:30},[19,14,12,1,10,3],'2',450]
].map(([slug,pages,size,armorClass,hitPoints,speed,scores,challenge,xp]) => {
  const bundle = read('srd51-' + slug);
  assert.equal(bundle.entries.length, 1);
  const abilities = Object.fromEntries(['str','dex','con','int','wis','cha'].map((key,i) => [key,scores[i]]));
  return {slug,pages,bundle,entry:bundle.entries[0],stats:{size,type:'beast',
    armorClass,hitPoints,speed,abilities,challenge,xp}};
});
const [seahorse,whale,viper,constrictor] = records.map(record => record.entry);

test('the 2014 swimmers preserve the charge, senses, poison and constriction triggers', () => {
  assert.match(seahorse.text,/Разбег.*20 футов по прямой.*в тот же ход.*7 \(2к6\).*Силы СЛ 11.*сбито с ног/u);
  assert.match(seahorse.text,/дышит только под водой.*Таран.*\+3.*5 футов.*4 \(1к6 \+ 1\)/su);
  assert.match(whale.text,/Слепое зрение 120 футов.*Эхолокация.*пока оглохла.*30 минут.*Внимательность.*полагающиеся на слух/su);
  assert.match(whale.text,/Укус.*\+6.*5 футов.*21 \(5к6 \+ 4\)/u);
  assert.match(viper.text,/Укус.*10 футов.*6 \(1к4 \+ 4\).*Телосложения СЛ 11.*10 \(3к6\).*при провале или половину при успехе/u);
  assert.match(constrictor.text,/Укус.*10 футов.*11 \(2к6 \+ 4\)/u);
  assert.match(constrictor.text,/Сжатие.*5 футов.*13 \(2к8 \+ 4\).*СЛ высвобождения 16.*цель опутана.*не может сжать другую цель/u);
});
test('each 2014 swimmer installs separately with its own source and leaves the game untouched', () => {
  const store = openStore(':memory:');
  try {
    const {bundle} = bundledCatalog();
    const ids = new Set(records.map(({entry}) => entry.id));
    const dependents = bundle.entries.filter(entry => !ids.has(entry.id) &&
      entry.links.some(link => ids.has(link)));
    const omitted = new Set([...ids, ...dependents.map(entry => entry.id)]);
    const baseline = {...bundle,entries:bundle.entries.filter(entry => !omitted.has(entry.id))};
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
