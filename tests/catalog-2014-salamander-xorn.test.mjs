import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {bundledCatalog} from '../server/bundled-catalog.mjs';
import {openStore} from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file + '.json', import.meta.url), 'utf8'));
const records = [
  ['salamander',344,{size:'large',type:'elemental',armorClass:15,hitPoints:90,
    speed:{walk:30},abilities:{str:18,dex:14,con:15,int:11,wis:10,cha:12},challenge:'5',xp:1800}],
  ['xorn',356,{size:'medium',type:'elemental',armorClass:19,hitPoints:73,
    speed:{walk:20,burrow:20},abilities:{str:17,dex:10,con:22,int:11,wis:10,cha:11},challenge:'5',xp:1800}]
].map(([slug,page,stats]) => {
  const bundle = read('srd51-' + slug);
  assert.equal(bundle.entries.length, 1);
  return {slug,page,stats,bundle,entry:bundle.entries[0]};
});
const [salamander,xorn] = records.map(record => record.entry);

test('the 2014 salamander separates proximity heat, weapon heat and the tail grapple', () => {
  assert.match(salamander.text,/Уязвимость к холоду.*Иммунитет к огню/u);
  assert.match(salamander.text,/7 \(2к6\) урона огнём.*касается саламандры или попадает по ней рукопашной атакой с расстояния до 5 футов включительно/u);
  assert.match(salamander.text,/металлическим рукопашным оружием.*3 \(1к6\) урона огнём.*уже включён/u);
  assert.match(salamander.text,/По одной атаке копьём и хвостом/u);
  assert.match(salamander.text,/Копьё.*\+7.*20\/60 футов.*11 \(2к6 \+ 4\).*двумя руками в ближнем бою — 13 \(2к8 \+ 4\).*3 \(1к6\) урона огнём/u);
  assert.match(salamander.text,/Хвост.*10 футов.*СЛ освобождения 14.*цель опутана.*автоматически попадает.*не может атаковать хвостом другие цели/u);
});

test('the 2014 xorn retains the adamantine exception, precise treasure sense and all four attacks', () => {
  assert.match(xorn.text,/Сопротивление колющему и рубящему урону от немагических атак, кроме атак адамантиновым оружием/u);
  assert.match(xorn.text,/немагические, необработанные землю и камень, не нарушая материал/u);
  assert.match(xorn.text,/преимущество на проверки Ловкости \(Скрытность\).*каменистой местности/u);
  assert.match(xorn.text,/По запаху определяет точное местоположение драгоценных металлов и камней.*в пределах 60 футов/u);
  assert.match(xorn.text,/Три атаки когтями и один укус/u);
  assert.match(xorn.text,/Коготь.*\+6.*6 \(1к6 \+ 3\) рубящего урона/u);
  assert.match(xorn.text,/Укус.*\+6.*13 \(3к6 \+ 3\) колющего урона/u);
});

test('both 2014 elemental cards install separately, expose exact links and preserve game state', () => {
  const store = openStore(':memory:');
  try {
    const {bundle} = bundledCatalog();
    const ids = new Set(records.map(({entry}) => entry.id));
    const baseline = {...bundle,entries:bundle.entries.filter(entry => !ids.has(entry.id))};
    store.catalog.importEntries(baseline, {apply:true});
    const before = store.read();
    const history = store.history();
    const preview = store.catalog.previewBundled();
    assert.equal(preview.added, 2);
    assert.equal(preview.updated, 0);

    for (const {slug,page,stats,bundle:single,entry} of records) {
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
      const query = new URLSearchParams({kind:'monster',monsterType:'elemental',challenge:'5'});
      assert.ok(store.catalog.search(query).entries.some(row => row.id === entry.id));
    }

    assert.equal(store.catalog.installBundled({version:preview.version}).added, 0);
    assert.deepEqual(store.read(), before);
    assert.deepEqual(store.history(), history);
  } finally {
    store.close();
  }
});
