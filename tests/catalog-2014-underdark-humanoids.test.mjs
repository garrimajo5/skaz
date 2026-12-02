import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {bundledCatalog} from '../server/bundled-catalog.mjs';
import {openStore} from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file + '.json', import.meta.url), 'utf8'));
const records = [
  ['duergar',[305],'medium',16,26,{walk:25},[14,11,14,11,10,9],'1',200],
  ['drow',[307,308],'medium',15,13,{walk:30},[10,14,10,11,11,12],'1/4',50],
  ['deep-gnome',[315],'small',15,16,{walk:20},[15,14,14,12,10,9],'1/2',100]
].map(([slug,pages,size,armorClass,hitPoints,speed,scores,challenge,xp]) => {
  const bundle = read('srd51-' + slug);
  assert.equal(bundle.entries.length, 1);
  const abilities = Object.fromEntries(['str','dex','con','int','wis','cha'].map((key,i) => [key,scores[i]]));
  return {slug,pages,bundle,entry:bundle.entries[0],stats:{size,type:'humanoid',
    armorClass,hitPoints,speed,abilities,challenge,xp}};
});
const checks = {
  'duergar': [
    /Увеличение.*короткого или продолжительного отдыха.*1 минуту.*удваивает кости урона.*максимально возможного размера/u,
    /Невидимость.*короткого или продолжительного отдыха.*1 часа.*атакует.*накладывает заклинание.*использует «Увеличение».*теряет концентрацию/u,
  ],
  'drow': [
    /Харизма, Сл 11.*Без ограничений — dancing lights; 1 раз в день каждое — darkness, faerie fire/u,
    /Ручной арбалет.*СЛ 13.*отравлена на 1 час.*провале на 5 и более.*без сознания.*получает урон.*действием расталкивает/u,
  ],
  'deep-gnome': [
    /каменистой местности.*преимуществом.*проверки Ловкости.*спрятаться/u,
    /Интеллект, Сл 11.*nondetection только на себя.*blindness\/deafness, blur, disguise self/u,
    /Отравленный дротик.*СЛ 12.*отравлена на 1 минуту.*в конце каждого своего хода/u,
  ],
};

test('duergar, drow and deep gnome retain their 2014 traits and poison boundaries', () => {
  for (const {slug,entry} of records) {
    for (const pattern of checks[slug]) assert.match(entry.text,pattern);
  }

  const drow = records[1].entry;
  const gnome = records[2].entry;
  assert.ok(drow.links.includes('srd51:2014:mechanic:unconscious'));
  assert.ok(gnome.links.includes('srd51:2014:spell:blindness-deafness'));
  assert.match(gnome.name.en,/Svirfneblin/u);
});

test('each 2014 duergar, drow and deep gnome card installs separately with its own source and leaves the game untouched', () => {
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
