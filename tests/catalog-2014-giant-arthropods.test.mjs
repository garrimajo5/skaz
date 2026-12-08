import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {bundledCatalog} from '../server/bundled-catalog.mjs';
import {openStore} from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file + '.json', import.meta.url), 'utf8'));
const records = [
  ['giant-centipede',[374],'small',13,4,{walk:30,climb:30},[5,14,12,1,7,3],'1/4',50],
  ['giant-fire-beetle',[375,376],'small',13,4,{walk:30},[8,10,12,1,7,3],'0',10],
  ['giant-wasp',[380,381],'medium',12,13,{walk:10,fly:50},[10,14,10,1,10,3],'1/2',100],
  ['giant-wolf-spider',[381],'medium',13,11,{walk:40,climb:40},[12,16,13,3,12,4],'1/4',50]
].map(([slug,pages,size,armorClass,hitPoints,speed,scores,challenge,xp]) => {
  const bundle = read('srd51-' + slug);
  assert.equal(bundle.entries.length, 1);
  const abilities = Object.fromEntries(['str','dex','con','int','wis','cha'].map((key,i) => [key,scores[i]]));
  return {slug,pages,bundle,entry:bundle.entries[0],stats:{size,type:'beast',
    armorClass,hitPoints,speed,abilities,challenge,xp}};
});
const [centipede,beetle,wasp,spider] = records.map(record => record.entry);

test('the 2014 giant arthropods distinguish poison outcomes and illumination', () => {
  for(const entry of [centipede,wasp,spider]) {
    assert.match(entry.text,/именно урон ядом снижает хиты цели до 0.*стабилизирована и отравлена на 1 час, даже если восстановит хиты.*Пока действует это отравление, она парализована/u);
  }
  assert.match(centipede.text,/Укус.*\+4.*Телосложения СЛ 11.*10 \(3к6\) урона ядом/u);
  assert.doesNotMatch(centipede.text,/при успехе половину/u);
  assert.match(beetle.text,/яркий свет в радиусе 10 футов и тусклый свет ещё на 10 футов.*1к6 дней после его гибели.*\+1.*2 \(1к6 − 1\) рубящего урона/su);
  assert.match(wasp.text,/Жало.*\+4.*Телосложения СЛ 11.*10 \(3к6\) урона ядом, при успехе половину/u);
  assert.match(spider.text,/потолку вниз головой без проверки характеристики.*той же паутиной.*Паутина не ограничивает перемещение.*Телосложения СЛ 11.*7 \(2к6\) урона ядом, при успехе половину/su);
});
test('each 2014 giant arthropod installs separately with its own source and leaves the game untouched', () => {
  const store = openStore(':memory:');
  try {
    const {bundle} = bundledCatalog();
    const ids = new Set(records.map(({entry}) => entry.id));
    const priorSpell = read('history/2026-11-28/bundled-catalog').entries.find(entry => entry.id === 'srd51:2014:spell:giant-insect');
    const baseline = {...bundle,entries:bundle.entries
      .filter(entry => !ids.has(entry.id))
      .map(entry => entry.id === priorSpell.id ? priorSpell : entry)};
    store.catalog.importEntries(baseline, {apply:true});
    const before = store.read();
    const history = store.history();
    const preview = store.catalog.previewBundled();
    assert.equal(preview.added, 4);
    assert.equal(preview.updated, 1);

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

    const installed = store.catalog.installBundled({version:preview.version});
    assert.equal(installed.added, 0);
    assert.equal(installed.updated, 1);
    const forms = store.catalog.lookup(new URLSearchParams({id:priorSpell.id})).related;
    for (const form of [centipede, wasp]) assert.ok(forms.some(entry => entry.id === form.id));
    assert.deepEqual(store.read(), before);
    assert.deepEqual(store.history(), history);
  } finally {
    store.close();
  }
});
