import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {bundledCatalog} from '../server/bundled-catalog.mjs';
import {openStore} from '../server/store.mjs';

const read = file => JSON.parse(readFileSync(new URL('../catalog/' + file + '.json', import.meta.url), 'utf8'));
const records = [
  ['merrow',[332],'large',13,45,{walk:10,swim:40},[18,10,15,8,10,9],'2',450],
  ['guardian-naga',[335],'large',18,127,{walk:40},[19,18,16,16,19,18],'10',5900],
  ['spirit-naga',[335,336],'large',15,75,{walk:40},[18,17,14,16,15,16],'8',3900]
].map(([slug,pages,size,armorClass,hitPoints,speed,scores,challenge,xp]) => {
  const bundle = read('srd51-' + slug);
  assert.equal(bundle.entries.length, 1);
  const abilities = Object.fromEntries(['str','dex','con','int','wis','cha'].map((key,i) => [key,scores[i]]));
  return {slug,pages,bundle,entry:bundle.entries[0],stats:{size,type:'monstrosity',
    armorClass,hitPoints,speed,abilities,challenge,xp}};
});
const checks = {
  'merrow': [
    /кусает один раз и делает одну атаку когтями или гарпуном/u,
    /Гарпун.*20\/60 футов.*Огромное или меньшее.*состязании Силы.*до 20 футов/u,
  ],
  'guardian-naga': [
    /через 1к6 дней.*полными хитами.*только «Желание»/u,
    /11-го уровня.*Мудрость.*СЛ спасброска 16.*\+8.*только вербальные/u,
    /Плевок ядом.*15\/30 футов.*Телосложения СЛ 15.*45 \(10к8\).*половину/u,
  ],
  'spirit-naga': [
    /через 1к6 дней.*полными хитами.*только «Желание»/u,
    /10-го уровня.*Интеллект.*СЛ спасброска 14.*\+6.*только вербальные/u,
    /Укус.*Телосложения СЛ 13.*31 \(7к8\).*половину/u,
  ],
};

test('merrow and nagas preserve the 2014 contest, rejuvenation and spell slots', () => {
  for (const {slug,entry} of records) {
    for (const pattern of checks[slug]) assert.match(entry.text,pattern);
  }

  for (const [slug,expectedSlots,spellCount] of [
    ['guardian-naga',[4,3,3,3,2,1],15],
    ['spirit-naga',[4,3,3,3,2],13]
  ]) {
    const {entry} = records.find(record => record.slug === slug);
    const [prepared] = read('srd51-' + slug + '.coverage').spellcastingChecks;
    assert.equal(prepared.levels[0].slots,null);
    assert.deepEqual(prepared.levels.slice(1).map(row => row.slots),expectedSlots);
    assert.equal(prepared.levels.flatMap(row => row.spellIds).length,spellCount);
    const displayedSlots = [...entry.text.matchAll(/^([1-6]) круг \(([1-4]) ячейк[аи]\)/gmu)];
    assert.deepEqual(displayedSlots.map(match => Number(match[1])),expectedSlots.map((_,index) => index+1));
    assert.deepEqual(displayedSlots.map(match => Number(match[2])),expectedSlots);
  }
});
test('each 2014 merrow, guardian naga and spirit naga card installs separately with its own source and leaves the game untouched', () => {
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
      const query = new URLSearchParams({kind:'monster',monsterType:'monstrosity',challenge:stats.challenge});
      assert.ok(store.catalog.search(query).entries.some(row => row.id === entry.id));
    }

    assert.equal(store.catalog.installBundled({version:preview.version}).added, 0);
    assert.deepEqual(store.read(), before);
    assert.deepEqual(store.history(), history);
  } finally {
    store.close();
  }
});
