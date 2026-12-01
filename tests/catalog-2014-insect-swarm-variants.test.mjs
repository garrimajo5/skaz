import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {bundledCatalog} from '../server/bundled-catalog.mjs';
import {openStore} from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file + '.json', import.meta.url), 'utf8'));
const records = [
  ['swarm-of-insects-beetles',[391],'medium',12,22,{walk:20,climb:20,burrow:5},[3,13,10,1,7,1],'1/2',100],
  ['swarm-of-insects-centipedes',[391],'medium',12,22,{walk:20,climb:20},[3,13,10,1,7,1],'1/2',100],
  ['swarm-of-insects-spiders',[391],'medium',12,22,{walk:20,climb:20},[3,13,10,1,7,1],'1/2',100],
  ['swarm-of-insects-wasps',[391],'medium',12,22,{walk:5,fly:30},[3,13,10,1,7,1],'1/2',100]
].map(([slug,pages,size,armorClass,hitPoints,speed,scores,challenge,xp]) => {
  const bundle = read('srd51-' + slug);
  assert.equal(bundle.entries.length, 1);
  const abilities = Object.fromEntries(['str','dex','con','int','wis','cha'].map((key,i) => [key,scores[i]]));
  return {slug,pages,bundle,entry:bundle.entries[0],stats:{size,type:'beast',
    armorClass,hitPoints,speed,abilities,challenge,xp}};
});
const base = read('srd51-swarm-of-insects').entries[0];
const [beetles,centipedes,spiders,wasps] = records.map(record => record.entry);

test('the 2014 insect swarm variants retain the base rules and their own changes', () => {
  for (const card of [beetles,centipedes,spiders,wasps]) {
    const {speed,...stats} = card.monster;
    const {speed:baseSpeed,...baseStats} = base.monster;
    assert.deepEqual(stats,baseStats);
    assert.ok(card.links.includes(base.id));
    assert.match(card.text,/Укусы.*\+3.*0 футов.*10 \(4к4\).*5 \(2к4\).*половины максимума хитов/u);
    assert.match(card.text,/не восстанавливает хиты и не получает временные хиты/u);
  }
  assert.match(beetles.text,/рыть со скоростью 5 футов/u);
  assert.match(centipedes.text,/опустились до 0 из-за роя многоножек.*стабилизировано и отравлено на 1 час, даже если восстановит хиты.*парализовано/u);
  assert.match(spiders.text,/по потолку вниз головой, без проверки характеристики.*Чувство паутины.*той же паутиной.*Паутина не ограничивает перемещение/su);
  assert.match(wasps.text,/ходит 5 футов и летает 30 футов. Скорости лазания у него нет/u);
  assert.ok(!('climb' in wasps.monster.speed));
});

test('a variant import requires the validated base link before writing', () => {
  const store = openStore(':memory:');
  try {
    const {bundle} = bundledCatalog();
    const ids = new Set([base.id,...records.map(({entry}) => entry.id)]);
    store.catalog.importEntries({...bundle,entries:bundle.entries.filter(entry => !ids.has(entry.id))},{apply:true});
    const before = store.read();
    assert.throws(() => store.catalog.importEntries(records[0].bundle,{apply:true}),{status:422});
    assert.throws(() => store.catalog.lookup(new URLSearchParams({id:beetles.id})),{status:404});
    assert.deepEqual(store.read(),before);
    store.catalog.importEntries({schemaVersion:1,entries:[base]},{apply:true});
    assert.equal(store.catalog.importEntries(records[0].bundle,{apply:true}).added,1);
  } finally {
    store.close();
  }
});
test('each insect swarm variant installs separately with its own source and leaves the game untouched', () => {
  const store = openStore(':memory:');
  try {
    const {bundle} = bundledCatalog();
    const ids = new Set(records.map(({entry}) => entry.id));
    const baseline = {...bundle,entries:bundle.entries.filter(entry => !ids.has(entry.id))};
    store.catalog.importEntries(baseline, {apply:true});
    const before = store.read();
    const history = store.history();
    const preview = store.catalog.previewBundled();
    assert.equal(preview.added, 4);
    assert.equal(preview.updated, 0);

    for (const {slug,pages,bundle:single,entry,stats} of records) {
      const coverage = read('srd51-' + slug + '.coverage');
      assert.deepEqual(coverage.entries, [{id:entry.id,nameEn:entry.name.en,pages}]);
      assert.equal(entry.source.url, coverage.sourceUrl + '#page=' + pages[0]);
      assert.equal(entry.source.usage, 'cc-by-4.0');
      assert.deepEqual(coverage.baseSource,{id:base.id,pages:[389,390]});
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
