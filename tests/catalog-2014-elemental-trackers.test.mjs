import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {bundledCatalog} from '../server/bundled-catalog.mjs';
import {openStore} from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file + '.json', import.meta.url), 'utf8'));
const records = [
  ['magmin', 329, {size:'small', type:'elemental', armorClass:14, hitPoints:9, speed:{walk:30},
    abilities:{str:7,dex:15,con:12,int:8,wis:11,cha:10}, challenge:'1/2', xp:100}],
  ['invisible-stalker', 323, {size:'medium', type:'elemental', armorClass:14, hitPoints:104, speed:{walk:50,fly:50},
    abilities:{str:16,dex:19,con:14,int:10,wis:15,cha:11}, challenge:'6', xp:2300}]
].map(([slug, page, stats]) => {
  const bundle = read('srd51-' + slug);
  assert.equal(bundle.entries.length, 1);
  return {slug, page, stats, bundle, entry:bundle.entries[0]};
});
const [magmin, stalker] = records.map(record => record.entry);

test('the 2014 magmin separates explosion, illumination and the target burning after Touch', () => {
  assert.match(magmin.text,/Иммунитет к огню.*Тёмное зрение 60 футов/u);
  assert.match(magmin.text,/При гибели каждое существо в пределах 10 футов.*спасбросок Ловкости СЛ 11.*7 \(2к6\).*при успехе — половину.*предметы, которые никто не носит и не несёт/u);
  assert.match(magmin.text,/Бонусным действием магмин зажигает себя или гасит.*яркий в радиусе 10 футов и тусклый ещё на 10 футов/u);
  assert.match(magmin.text,/Касание.*\+4 к попаданию.*5 футов, одна цель.*7 \(2к6\).*Существо или горючий предмет загорается.*3 \(1к6\).*в конце каждого своего хода.*действие на тушение/u);
});

test('the 2014 stalker remains invisible and only knows its quarry while on the same plane', () => {
  assert.match(stalker.text,/Полёт 50 футов с парением.*Внимательность \+8, Скрытность \+10.*Иммунитет к урону ядом.*пассивная Внимательность 18/u);
  assert.match(stalker.text,/Невидимость\. Охотник невидим/u);
  assert.match(stalker.text,/Цель назначает призыватель.*направление и расстояние до цели, пока оба на одном плане существования.*также знает местоположение призывателя/u);
  assert.match(stalker.text,/два удара.*\+6 к попаданию.*5 футов, одна цель.*10 \(2к6 \+ 3\) дробящего урона/u);
});

test('both 2014 elemental cards import separately, keep distinct links and leave the game untouched', () => {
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
    assert.equal(preview.added, 2);
    assert.equal(preview.updated, 1);

    for (const {slug, page, stats, bundle:single, entry} of records) {
      const coverage = read('srd51-' + slug + '.coverage');
      assert.deepEqual(coverage.entries, [{id:entry.id,nameEn:entry.name.en,pages:[page]}]);
      assert.equal(entry.source.url, coverage.sourceUrl + '#page=' + page);
      assert.equal(entry.source.usage, 'cc-by-4.0');
      assert.equal(entry.ruleset, '5e-2014');
      assert.deepEqual(entry.monster, stats);
      assert.equal(store.catalog.importEntries(single).added, 1);
      assert.equal(store.catalog.importEntries(single, {apply:true}).added, 1);
      assert.equal(store.catalog.importEntries(single, {apply:true}).unchanged, 1);
      const query = new URLSearchParams({kind:'monster',monsterType:'elemental',challenge:stats.challenge});
      assert.ok(store.catalog.search(query).entries.some(row => row.id === entry.id));
      const card = store.catalog.lookup(new URLSearchParams({id:entry.id}));
      assert.deepEqual(card.related.map(row => row.id).sort(), entry.links.toSorted());
    }

    const installed = store.catalog.installBundled({version:preview.version});
    assert.equal(installed.added, 0);
    assert.equal(installed.updated, 1);
    const summons = store.catalog.lookup(new URLSearchParams({id:priorSummoning.id}));
    assert.ok(summons.related.some(card => card.id === magmin.id));
    assert.ok(!summons.related.some(card => card.id === stalker.id));
    assert.deepEqual(store.read(), before);
    assert.deepEqual(store.history(), history);
  } finally {
    store.close();
  }
});
