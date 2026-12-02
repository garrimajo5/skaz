import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {bundledCatalog} from '../server/bundled-catalog.mjs';
import {openStore} from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file + '.json', import.meta.url), 'utf8'));
const records = [
  ['half-red-dragon-veteran',[321],18,65,{walk:30},[16,13,14,10,11,10],'5',1800],
  ['werebear',[326,327],10,135,{walk:30},[19,10,17,11,12,12],'5',1800],
  ['wereboar',[327],10,78,{walk:30},[17,10,15,10,11,8],'4',1100],
  ['wererat',[327,328],12,33,{walk:30},[10,15,12,11,10,8],'2',450],
  ['weretiger',[328],12,120,{walk:30},[17,15,16,10,13,11],'4',1100],
  ['werewolf',[328,329],11,58,{walk:30},[15,13,14,10,11,10],'3',700],
].map(([slug,pages,armorClass,hitPoints,speed,scores,challenge,xp]) => {
  const bundle = read('srd51-' + slug);
  assert.equal(bundle.entries.length, 1);
  const abilities = Object.fromEntries(['str','dex','con','int','wis','cha'].map((key,i) => [key,scores[i]]));
  return {slug,pages,bundle,entry:bundle.entries[0],stats:{size:'medium',type:'humanoid',
    armorClass,hitPoints,speed,abilities,challenge,xp}};
});

test('2014 lycanthropes distinguish forms, attacks and curse DCs, including werewolf errata', () => {
  const [veteran,bear,boar,rat,tiger,wolf] = records.map(record => record.entry);
  assert.match(veteran.text,/Дважды атакует длинным мечом.*Если короткий меч уже обнажён/u);
  assert.match(veteran.text,/Тяжёлый арбалет.*\+3.*100\/400.*1к10 \+ 1/u);
  assert.match(veteran.text,/перезарядка 5–6.*15-футовом конусе.*Ловкости СЛ 15.*7к6.*успех — половина/u);
  const lycanthropes=[bear,boar,rat,tiger,wolf];
  for (const [index,entry] of lycanthropes.entries()) {
    assert.match(entry.text,/Смена облика\. Действием/u);
    assert.match(entry.text,/Снаряжение, которое он носит или несёт, сохраняет форму.*После смерти возвращается в человеческий облик/u);
    assert.match(entry.text,/Иммунитет к дробящему, колющему и рубящему урону от немагических атак, при которых не применялось посеребрённое оружие/u);
    assert.match(entry.text,new RegExp('гуманоид.*Телосложения СЛ '+[14,12,11,13,12][index]+' получает проклятие|Телосложения СЛ '+[14,12,11,13,12][index]+' гуманоид получает проклятие','iu'));
  }
  assert.match(bear.text,/Большого медведя, Большого гибрида.*КД 10 у человека.*КД 11.*40 и лазания 30 футов/u);
  assert.match(bear.text,/Мультиатака\. Медведь атакует двумя когтями, человек дважды атакует секирой. Гибрид может выбрать/u);
  assert.match(boar.text,/Разбег \(вепрь или гибрид\).*15 футов.*в тот же ход.*7 \(2к6\).*существо.*Силы СЛ 13/u);
  assert.match(boar.text,/14 урона или меньше.*до 0.*1 хит.*короткого или продолжительного отдыха/u);
  assert.match(boar.text,/Мультиатака \(человек или гибрид\).*клыками можно атаковать только один раз/u);
  assert.match(rat.text,/гигантской крысы.*Только в облике крысы получает тёмное зрение 60 футов/u);
  assert.match(rat.text,/Мультиатака \(человек или гибрид\).*не больше одного укуса/u);
  assert.match(rat.text,/Ручной арбалет \(человек или гибрид\).*\+4.*30\/120/u);
  assert.match(tiger.text,/Скорость 40 футов только в облике тигра/u);
  assert.match(tiger.text,/Прыжок \(тигр или гибрид\).*15 футов.*когтем.*Силы СЛ 14.*лежит ничком.*бонусным действием укусить/u);
  assert.match(tiger.text,/Мультиатака \(человек или гибрид\).*дважды атакует скимитаром или дважды стреляет.*Гибрид также может сделать две атаки когтями/u);
  assert.match(wolf.text,/КД 11 у человека и 12.*волка и гибрида.*Скорость 40 футов только в облике волка/u);
  assert.match(wolf.text,/Мультиатака \(эррата Monster Manual 2014, человеческая или гибридная форма\).*В человеческой форме совершает две атаки копьём.*В гибридной форме атакует один раз укусом и один раз когтями/u);
  assert.match(wolf.source.changes,/MM-Errata\.pdf#page=2/u);
  assert.match(wolf.text,/Когти \(только гибрид\)/u);
  assert.match(wolf.text,/Копьё \(только человек\)/u);
});

test('lycanthropes and the half-red dragon veteran import separately with their source and preserve game and history', () => {
  const store = openStore(':memory:');
  try {
    const {bundle} = bundledCatalog();
    const ids = new Set(records.map(({entry}) => entry.id));
    const baseline = {...bundle,entries:bundle.entries.filter(entry => !ids.has(entry.id))};
    store.catalog.importEntries(baseline, {apply:true});
    const before = store.read();
    const history = store.history();
    const preview = store.catalog.previewBundled();
    assert.equal(preview.added, 6);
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
